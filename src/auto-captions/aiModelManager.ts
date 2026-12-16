import { CaptionWord, ProjectState } from '../types/studio';
import { generateId } from '../utils/timecode';
import { AudioSourceTarget, extractAudio16kFromProject } from './audioExtractor';
import { chunkAudio16kForWhisper } from './audioPreprocessor';
import { generateSubtitleSegmentsFromWords } from './subtitleGenerator';
import { mergeOverlappingChunkWords } from './timestampAlignment';
import {
  AutoCaptionError,
  ExecutionBackend,
  STAGE_LABELS_VI,
  SubtitleSegment,
  TranscriptionProgressUpdate,
  TranscriptionWorkerInbound,
  TranscriptionWorkerOutbound,
  WHISPER_MODELS,
  WhisperModelPreset,
} from './types';

export interface RunAutoCaptionOptions {
  project: ProjectState;
  sourceTarget: AudioSourceTarget;
  modelPreset: WhisperModelPreset;
  languageCode: string;
  onProgress: (update: TranscriptionProgressUpdate) => void;
  onBackendFallback?: (from: ExecutionBackend, to: ExecutionBackend, reason: string) => void;
}

export interface RunAutoCaptionResult {
  segments: SubtitleSegment[];
  words: CaptionWord[];
  backend: ExecutionBackend;
  modelId: string;
  durationSec: number;
  hasMissingWordTimestamps: boolean;
}

class AiCaptionModelManager {
  private worker: Worker | null = null;
  private activeRunId: string | null = null;
  private activeAbortController: AbortController | null = null;
  private loadedPreset: WhisperModelPreset | null = null;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(
        new URL('./transcriptionWorker.ts', import.meta.url),
        { type: 'module' }
      );
    }
    return this.worker;
  }

  async checkHardwareCapabilities(): Promise<{
    webgpuAvailable: boolean;
    crossOriginIsolated: boolean;
    deviceMemoryGb: number | null;
  }> {
    let webgpuAvailable = false;
    try {
      const navGpu = (
        navigator as Navigator & {
          gpu?: { requestAdapter?: () => Promise<unknown | null> };
        }
      )?.gpu;
      if (navGpu && typeof navGpu.requestAdapter === 'function') {
        const adapter = await navGpu.requestAdapter();
        webgpuAvailable = Boolean(adapter);
      }
    } catch {
      webgpuAvailable = false;
    }
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    return {
      webgpuAvailable,
      crossOriginIsolated: Boolean(self.crossOriginIsolated),
      deviceMemoryGb: typeof mem === 'number' ? mem : null,
    };
  }

  /**
   * Inspects Cache API ('transformers-cache') to see if Whisper ONNX weights
   * for the given preset have already been cached in the browser.
   */
  async isModelCached(preset: WhisperModelPreset): Promise<boolean> {
    if (typeof caches === 'undefined') return false;
    try {
      const cache = await caches.open('transformers-cache');
      const keys = await cache.keys();
      const modelId = WHISPER_MODELS[preset].modelId;
      let onnxCount = 0;
      for (const req of keys) {
        if (req.url.includes(modelId) && req.url.includes('.onnx')) {
          onnxCount++;
        }
      }
      // Whisper encoder + decoder ONNX files (>=2 files)
      return onnxCount >= 2;
    } catch {
      return false;
    }
  }

  getLoadedPreset(): WhisperModelPreset | null {
    return this.loadedPreset;
  }

  cancelCurrentRun(): void {
    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }
    if (this.worker && this.activeRunId) {
      const msg: TranscriptionWorkerInbound = {
        type: 'cancel',
        runId: this.activeRunId,
      };
      try {
        this.worker.postMessage(msg);
      } catch {
        // ignore
      }
    }
  }

  async disposeModel(): Promise<void> {
    this.cancelCurrentRun();
    this.loadedPreset = null;
    if (!this.worker) return;
    const w = this.worker;
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => {
        try {
          w.terminate();
        } catch {
          // ignore
        }
        if (this.worker === w) this.worker = null;
        resolve();
      }, 600);

      const onMsg = (ev: MessageEvent<TranscriptionWorkerOutbound>) => {
        if (ev.data?.type === 'disposed') {
          window.clearTimeout(timer);
          w.removeEventListener('message', onMsg);
          resolve();
        }
      };
      w.addEventListener('message', onMsg);
      try {
        const disposeMsg: TranscriptionWorkerInbound = { type: 'dispose' };
        w.postMessage(disposeMsg);
      } catch {
        window.clearTimeout(timer);
        resolve();
      }
    });
  }

  async runTranscription(opts: RunAutoCaptionOptions): Promise<RunAutoCaptionResult> {
    const runId = generateId('caprun');
    this.activeRunId = runId;
    const abortCtrl = new AbortController();
    this.activeAbortController = abortCtrl;

    try {
      // Step 1-3: Extract & normalize audio on-device
      opts.onProgress({
        stage: 'extracting_audio',
        stageLabel: STAGE_LABELS_VI.extracting_audio,
        percent: 0,
        detailText: 'Đang đọc luồng âm thanh trên trình duyệt...',
      });

      const extracted = await extractAudio16kFromProject(
        opts.project,
        opts.sourceTarget,
        (pct, detailText) => {
          opts.onProgress({
            stage: 'extracting_audio',
            stageLabel: STAGE_LABELS_VI.extracting_audio,
            percent: pct,
            detailText,
          });
        },
        abortCtrl.signal
      );

      if (abortCtrl.signal.aborted) {
        throw new AutoCaptionError('cancelled', 'Đã hủy quá trình nhận diện.');
      }

      // Step 4: Chunk long audio into overlapping windows
      const chunks = chunkAudio16kForWhisper(extracted.samples16k);
      const worker = this.ensureWorker();

      const workerOutput = await new Promise<{
        backend: ExecutionBackend;
        modelId: string;
        chunkResults: Awaited<
          Extract<TranscriptionWorkerOutbound, { type: 'completed' }>
        >['chunkResults'];
      }>((resolve, reject) => {
        const cleanup = () => {
          worker.removeEventListener('message', handleMessage);
          worker.removeEventListener('error', handleError);
          abortCtrl.signal.removeEventListener('abort', handleAbort);
        };

        const handleAbort = () => {
          try {
            const msg: TranscriptionWorkerInbound = { type: 'cancel', runId };
            worker.postMessage(msg);
          } catch {
            // ignore
          }
          cleanup();
          reject(new AutoCaptionError('cancelled', 'Đã hủy quá trình nhận diện.'));
        };

        const handleMessage = (event: MessageEvent<TranscriptionWorkerOutbound>) => {
          const data = event.data;
          if (!data || ('runId' in data && data.runId !== runId)) return;

          if (data.type === 'progress') {
            opts.onProgress(data.update);
          } else if (data.type === 'backend_fallback') {
            opts.onBackendFallback?.(data.from, data.to, data.reason);
          } else if (data.type === 'completed') {
            cleanup();
            resolve({
              backend: data.backend,
              modelId: data.modelId,
              chunkResults: data.chunkResults,
            });
          } else if (data.type === 'cancelled') {
            cleanup();
            reject(new AutoCaptionError('cancelled', 'Đã hủy quá trình nhận diện.'));
          } else if (data.type === 'error') {
            cleanup();
            reject(new AutoCaptionError(data.code, data.message));
          }
        };

        const handleError = (ev: ErrorEvent) => {
          cleanup();
          // Terminate broken worker so next attempt starts fresh
          try {
            worker.terminate();
          } catch {
            // ignore
          }
          if (this.worker === worker) this.worker = null;
          reject(
            new AutoCaptionError(
              'unknown',
              ev.message || 'Web Worker gặp sự cố khi chạy mô hình Whisper.'
            )
          );
        };

        abortCtrl.signal.addEventListener('abort', handleAbort, { once: true });
        worker.addEventListener('message', handleMessage);
        worker.addEventListener('error', handleError);

        const transferBuffers = chunks.map((c) => c.samples.buffer);
        const startPayload: TranscriptionWorkerInbound = {
          type: 'transcribe',
          runId,
          modelPreset: opts.modelPreset,
          languageCode: opts.languageCode,
          chunks,
        };
        worker.postMessage(startPayload, transferBuffers);
      });

      this.loadedPreset = opts.modelPreset;

      // Step 6-7: Merge overlap windows & align word timestamps
      opts.onProgress({
        stage: 'aligning',
        stageLabel: STAGE_LABELS_VI.aligning,
        percent: null,
        backend: workerOutput.backend,
        detailText: 'Đang ghép nối vùng giao thoa và kiểm tra timestamp từ...',
      });

      const mergedWords = mergeOverlappingChunkWords(workerOutput.chunkResults);
      if (mergedWords.length === 0) {
        throw new AutoCaptionError(
          'empty_audio',
          'Không nhận diện được lời thoại nào trong đoạn âm thanh đã chọn.'
        );
      }

      // Step 8: Build subtitle segments
      opts.onProgress({
        stage: 'generating',
        stageLabel: STAGE_LABELS_VI.generating,
        percent: null,
        backend: workerOutput.backend,
        detailText: `Đang phân đoạn ${mergedWords.length} đơn vị từ...`,
      });

      const segments = generateSubtitleSegmentsFromWords(
        mergedWords,
        opts.project.aspectRatio,
        opts.languageCode !== 'auto' ? opts.languageCode : undefined
      );

      opts.onProgress({
        stage: 'completed',
        stageLabel: STAGE_LABELS_VI.completed,
        percent: 100,
        backend: workerOutput.backend,
        detailText: `Đã tạo ${segments.length} đoạn phụ đề (${mergedWords.length} từ).`,
      });

      return {
        segments,
        words: mergedWords,
        backend: workerOutput.backend,
        modelId: workerOutput.modelId,
        durationSec: extracted.durationSec,
        hasMissingWordTimestamps: mergedWords.some((w) => Boolean(w.timestampMissing)),
      };
    } finally {
      if (this.activeRunId === runId) {
        this.activeRunId = null;
        this.activeAbortController = null;
      }
    }
  }
}

export const aiCaptionModelManager = new AiCaptionModelManager();
