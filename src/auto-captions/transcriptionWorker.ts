/// <reference lib="webworker" />

import {
  AutomaticSpeechRecognitionPipeline,
  LogLevel,
  ProgressInfo,
  env,
  pipeline,
} from '@huggingface/transformers';
import {
  AutoCaptionErrorCode,
  CAPTION_LANGUAGES,
  ChunkTranscriptionResult,
  ExecutionBackend,
  STAGE_LABELS_VI,
  TranscriptionWorkerInbound,
  TranscriptionWorkerOutbound,
  WHISPER_MODELS,
  WhisperRawWordChunk,
  WorkerTranscribePayload,
} from './types';

// Configure Transformers.js browser caching & runtime safety inside Web Worker
env.allowLocalModels = false;
env.allowRemoteModels = true;
env.useBrowserCache = true;
env.useWasmCache = true;
env.cacheKey = 'transformers-cache';
env.logLevel = LogLevel.ERROR;

if (env.backends?.onnx?.wasm) {
  // Without COOP/COEP headers, multi-threaded SharedArrayBuffer WASM fails in browsers
  if (!self.crossOriginIsolated) {
    env.backends.onnx.wasm.numThreads = 1;
  }
}

let activePipeline: AutomaticSpeechRecognitionPipeline | null = null;
let activePipelineKey = '';
let cancelledRunId: string | null = null;
let currentRunId: string | null = null;

function postMsg(msg: TranscriptionWorkerOutbound): void {
  self.postMessage(msg);
}

async function detectWebGpuSupport(): Promise<boolean> {
  try {
    const navGpu = (
      self.navigator as Navigator & {
        gpu?: { requestAdapter?: () => Promise<unknown | null> };
      }
    )?.gpu;
    if (!navGpu || typeof navGpu.requestAdapter !== 'function') {
      return false;
    }
    const adapter = await navGpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function disposeActivePipeline(): Promise<void> {
  if (activePipeline) {
    try {
      await activePipeline.dispose();
    } catch {
      // ignore disposal errors
    }
    activePipeline = null;
    activePipelineKey = '';
  }
}

function classifyError(err: unknown): { code: AutoCaptionErrorCode; message: string } {
  const raw = err instanceof Error ? err.message : String(err ?? 'Unknown error');
  const lower = raw.toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('enotfound') ||
    lower.includes('404') ||
    lower.includes('err_internet')
  ) {
    return {
      code: 'network',
      message:
        'Không thể tải mô hình AI từ Hugging Face Hub. Vui lòng kiểm tra kết nối mạng (lần đầu cần internet để tải và lưu cache vào trình duyệt).',
    };
  }
  if (
    lower.includes('out of memory') ||
    lower.includes('oom') ||
    lower.includes('allocation failed') ||
    lower.includes('rangeerror')
  ) {
    return {
      code: 'oom',
      message:
        'Thiết bị không đủ RAM/VRAM cho mô hình này. Hãy thử chuyển sang chế độ Nhanh (Fast · Tiny) hoặc nhấn "Giải phóng RAM AI".',
    };
  }
  if (lower.includes('webgpu') || lower.includes('adapter') || lower.includes('shader')) {
    return {
      code: 'webgpu',
      message: `Lỗi WebGPU: ${raw}`,
    };
  }
  if (lower.includes('wasm') || lower.includes('onnx')) {
    return {
      code: 'wasm',
      message: `Lỗi khởi chạy ONNX Runtime Web: ${raw}`,
    };
  }
  return {
    code: 'unknown',
    message: raw || 'Lỗi không xác định khi chạy Whisper AI.',
  };
}

async function loadWhisperPipeline(
  runId: string,
  modelId: string,
  backend: ExecutionBackend
): Promise<AutomaticSpeechRecognitionPipeline> {
  const cacheKey = `${modelId}|${backend}`;
  if (activePipeline && activePipelineKey === cacheKey) {
    return activePipeline;
  }

  // Keep max 1 model loaded in memory at any time
  await disposeActivePipeline();

  if (cancelledRunId === runId) {
    throw new Error('__CANCELLED__');
  }

  const fileTotals = new Map<string, { loaded: number; total: number }>();
  let announcedLoading = false;

  const onProgress = (info: ProgressInfo) => {
    if (cancelledRunId === runId) return;

    if (info.status === 'initiate' || info.status === 'download') {
      const fileKey = info.file || info.name || 'model';
      if (!fileTotals.has(fileKey)) {
        fileTotals.set(fileKey, { loaded: 0, total: 0 });
      }
      postMsg({
        type: 'progress',
        runId,
        update: {
          stage: 'downloading_model',
          stageLabel: STAGE_LABELS_VI.downloading_model,
          percent: null,
          backend,
          detailText: `Đang kiểm tra / tải tệp: ${info.file || modelId}`,
        },
      });
    } else if (info.status === 'progress') {
      const fileKey = info.file || info.name || 'model';
      fileTotals.set(fileKey, {
        loaded: info.loaded || 0,
        total: info.total || 0,
      });

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileTotals.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total;
      }

      const pct =
        sumTotal > 0 ? Math.min(99, Math.max(0, Math.round((sumLoaded / sumTotal) * 100))) : null;

      postMsg({
        type: 'progress',
        runId,
        update: {
          stage: 'downloading_model',
          stageLabel: STAGE_LABELS_VI.downloading_model,
          percent: pct,
          backend,
          downloadedBytes: sumLoaded,
          totalBytes: sumTotal > 0 ? sumTotal : undefined,
          detailText: info.file ? `Tệp: ${info.file}` : undefined,
        },
      });
    } else if (info.status === 'done' && !announcedLoading) {
      let allDone = true;
      for (const entry of fileTotals.values()) {
        if (entry.total > 0 && entry.loaded < entry.total) {
          allDone = false;
          break;
        }
      }
      if (allDone) {
        announcedLoading = true;
        postMsg({
          type: 'progress',
          runId,
          update: {
            stage: 'loading_model',
            stageLabel: STAGE_LABELS_VI.loading_model,
            percent: null,
            backend,
            detailText:
              backend === 'webgpu'
                ? 'Đang biên dịch phiên ONNX trên WebGPU...'
                : 'Đang nạp phiên ONNX vào WebAssembly...',
          },
        });
      }
    }
  };

  postMsg({
    type: 'progress',
    runId,
    update: {
      stage: 'loading_model',
      stageLabel: STAGE_LABELS_VI.loading_model,
      percent: null,
      backend,
      detailText: `Mô hình: ${modelId} (${backend.toUpperCase()})`,
    },
  });

  const dtype =
    backend === 'webgpu'
      ? {
          encoder_model: 'fp32' as const,
          decoder_model_merged: 'q4' as const,
        }
      : {
          encoder_model: 'q8' as const,
          decoder_model_merged: 'q8' as const,
        };

  const pipe = (await (pipeline as unknown as (
    task: 'automatic-speech-recognition',
    model: string,
    options: Record<string, unknown>
  ) => Promise<AutomaticSpeechRecognitionPipeline>)(
    'automatic-speech-recognition',
    modelId,
    {
      device: backend,
      dtype,
      progress_callback: onProgress,
    }
  )) as AutomaticSpeechRecognitionPipeline;

  if (cancelledRunId === runId) {
    try {
      await pipe.dispose();
    } catch {
      // ignore
    }
    throw new Error('__CANCELLED__');
  }

  activePipeline = pipe;
  activePipelineKey = cacheKey;
  return pipe;
}

async function runTranscriptionOnBackend(
  payload: WorkerTranscribePayload,
  modelId: string,
  backend: ExecutionBackend
): Promise<ChunkTranscriptionResult[]> {
  const { runId, languageCode, chunks } = payload;
  const transcriber = await loadWhisperPipeline(runId, modelId, backend);

  const langOption = CAPTION_LANGUAGES.find((l) => l.code === languageCode);
  const whisperLang = langOption?.whisperName;

  const results: ChunkTranscriptionResult[] = [];

  for (let i = 0; i < chunks.length; i++) {
    if (cancelledRunId === runId) {
      throw new Error('__CANCELLED__');
    }

    const ch = chunks[i];
    const startPct = Math.round((i / chunks.length) * 100);
    postMsg({
      type: 'progress',
      runId,
      update: {
        stage: 'transcribing',
        stageLabel: STAGE_LABELS_VI.transcribing,
        percent: chunks.length > 1 ? startPct : null,
        backend,
        chunkIndex: i + 1,
        totalChunks: chunks.length,
        detailText:
          chunks.length > 1
            ? `Đang xử lý đoạn ${i + 1}/${chunks.length} (${ch.startTimeSec.toFixed(1)}s – ${ch.endTimeSec.toFixed(1)}s)`
            : `Đang chạy Whisper (${backend.toUpperCase()})...`,
      },
    });

    const options: Record<string, unknown> = {
      return_timestamps: 'word',
      task: 'transcribe',
      chunk_length_s: 30,
      stride_length_s: 5,
    };
    if (whisperLang) {
      options.language = whisperLang;
    }

    const rawOut = (await transcriber(ch.samples, options)) as {
      text?: string;
      chunks?: Array<{
        text?: string;
        timestamp?: [number | null, number | null] | null;
        confidence?: number | null;
      }>;
    };

    if (cancelledRunId === runId) {
      throw new Error('__CANCELLED__');
    }

    const words: WhisperRawWordChunk[] = (rawOut.chunks ?? []).map((item) => ({
      text: item.text ?? '',
      timestamp: item.timestamp ?? null,
      confidence: typeof item.confidence === 'number' ? item.confidence : null,
    }));

    results.push({
      chunkIndex: ch.chunkIndex,
      startTimeSec: ch.startTimeSec,
      endTimeSec: ch.endTimeSec,
      text: (rawOut.text ?? '').trim(),
      words,
      detectedLanguage: whisperLang || undefined,
    });

    const donePct = Math.round(((i + 1) / chunks.length) * 100);
    postMsg({
      type: 'progress',
      runId,
      update: {
        stage: 'transcribing',
        stageLabel: STAGE_LABELS_VI.transcribing,
        percent: donePct,
        backend,
        chunkIndex: i + 1,
        totalChunks: chunks.length,
        detailText: `Đã hoàn thành đoạn ${i + 1}/${chunks.length}`,
      },
    });
  }

  return results;
}

async function handleTranscribe(payload: WorkerTranscribePayload): Promise<void> {
  const { runId, modelPreset } = payload;
  currentRunId = runId;

  const modelInfo = WHISPER_MODELS[modelPreset] ?? WHISPER_MODELS.balanced;
  const hasWebGpu = await detectWebGpuSupport();
  let chosenBackend: ExecutionBackend = hasWebGpu ? 'webgpu' : 'wasm';

  try {
    let chunkResults: ChunkTranscriptionResult[];
    try {
      chunkResults = await runTranscriptionOnBackend(
        payload,
        modelInfo.modelId,
        chosenBackend
      );
    } catch (err) {
      if (cancelledRunId === runId || (err instanceof Error && err.message === '__CANCELLED__')) {
        postMsg({ type: 'cancelled', runId });
        return;
      }

      if (chosenBackend === 'webgpu') {
        const reason = err instanceof Error ? err.message : 'WebGPU initialization failed';
        await disposeActivePipeline();
        chosenBackend = 'wasm';
        postMsg({
          type: 'backend_fallback',
          runId,
          from: 'webgpu',
          to: 'wasm',
          reason,
        });
        chunkResults = await runTranscriptionOnBackend(
          payload,
          modelInfo.modelId,
          'wasm'
        );
      } else {
        throw err;
      }
    }

    if (cancelledRunId === runId) {
      postMsg({ type: 'cancelled', runId });
      return;
    }

    postMsg({
      type: 'completed',
      runId,
      backend: chosenBackend,
      modelId: modelInfo.modelId,
      chunkResults,
    });
  } catch (err) {
    if (cancelledRunId === runId || (err instanceof Error && err.message === '__CANCELLED__')) {
      postMsg({ type: 'cancelled', runId });
      return;
    }
    const { code, message } = classifyError(err);
    postMsg({
      type: 'error',
      runId,
      code,
      message,
    });
  } finally {
    if (currentRunId === runId) {
      currentRunId = null;
    }
  }
}

self.onmessage = async (event: MessageEvent<TranscriptionWorkerInbound>) => {
  const msg = event.data;
  if (msg.type === 'cancel') {
    cancelledRunId = msg.runId ?? currentRunId ?? '__ALL__';
    return;
  }
  if (msg.type === 'dispose') {
    cancelledRunId = currentRunId;
    await disposeActivePipeline();
    postMsg({ type: 'disposed' });
    return;
  }
  if (msg.type === 'transcribe') {
    cancelledRunId = null;
    await handleTranscribe(msg);
  }
};
