import { MediaAsset } from '../types/studio';
import {
  getCachedMusicAnalysis,
  saveCachedMusicAnalysis,
} from './cacheStorage';
import { DspWorkerResultPayload, runMusicDspAnalysis } from './musicDspWorker';
import {
  MUSIC_SYNC_ALGORITHM_VERSION,
  MUSIC_SYNC_ANALYSIS_VERSION,
  MusicAnalysisResult,
  buildAssetFingerprint,
} from './types';

export interface AnalyzeMusicOptions {
  signal?: AbortSignal;
  onProgress?: (percent: number, stageLabel: string) => void;
  bypassCache?: boolean;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Đã hủy phân tích nhạc.', 'AbortError');
  }
}

async function runDspInWorkerOrMain(
  monoSamples: Float32Array,
  sampleRate: number,
  duration: number,
  signal?: AbortSignal
): Promise<DspWorkerResultPayload> {
  if (typeof Worker === 'undefined') {
    return runMusicDspAnalysis(monoSamples, sampleRate, duration);
  }

  return new Promise<DspWorkerResultPayload>((resolve, reject) => {
    let settled = false;
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./musicDspWorker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve(runMusicDspAnalysis(monoSamples, sampleRate, duration));
      return;
    }

    const cleanup = () => {
      if (signal) {
        signal.removeEventListener('abort', onAbort);
      }
      try {
        worker?.terminate();
      } catch {
        // ignore
      }
      worker = null;
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new DOMException('Đã hủy phân tích nhạc.', 'AbortError'));
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    worker.onmessage = (ev: MessageEvent<{ type: string; result: DspWorkerResultPayload }>) => {
      if (settled) return;
      if (ev.data?.type === 'result') {
        settled = true;
        cleanup();
        resolve(ev.data.result);
      }
    };

    worker.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      // Graceful fallback to main thread if worker fails to load
      try {
        resolve(runMusicDspAnalysis(monoSamples, sampleRate, duration));
      } catch (err) {
        reject(err);
      }
    };

    const copyForTransfer = new Float32Array(monoSamples);
    worker.postMessage(
      {
        type: 'analyze',
        samples: copyForTransfer,
        sampleRate,
        duration,
      },
      [copyForTransfer.buffer]
    );
  });
}

export async function analyzeMusicAssetForSync(
  asset: MediaAsset,
  options: AnalyzeMusicOptions = {}
): Promise<{ result: MusicAnalysisResult; fromCache: boolean }> {
  const { signal, onProgress, bypassCache = false } = options;
  throwIfAborted(signal);

  const fingerprint = buildAssetFingerprint(asset);
  if (!bypassCache) {
    onProgress?.(10, 'Đang kiểm tra bộ nhớ đệm phân tích nhạc...');
    const cached = await getCachedMusicAnalysis(fingerprint);
    if (cached && cached.duration > 0) {
      onProgress?.(100, 'Tái sử dụng kết quả phân tích nhạc từ bộ nhớ đệm.');
      return {
        result: { ...cached, musicAssetId: asset.id },
        fromCache: true,
      };
    }
  }

  throwIfAborted(signal);
  onProgress?.(20, `Đang giải mã âm thanh "${asset.name}" bằng Web Audio API...`);

  let arrayBuffer: ArrayBuffer;
  if (asset.blob) {
    arrayBuffer = await asset.blob.arrayBuffer();
  } else if (asset.objectUrl) {
    const res = await fetch(asset.objectUrl, { signal });
    if (!res.ok) {
      throw new Error(`Không thể đọc dữ liệu tệp nhạc "${asset.name}".`);
    }
    arrayBuffer = await res.arrayBuffer();
  } else {
    throw new Error(`Tệp nhạc "${asset.name}" bị thiếu dữ liệu nguồn.`);
  }

  throwIfAborted(signal);

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Trình duyệt không hỗ trợ Web Audio API để phân tích nhạc.');
  }

  const ctx = new AudioCtx();
  let monoSamples: Float32Array;
  let sampleRate = 44100;
  let actualDuration = asset.duration;

  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    throwIfAborted(signal);
    sampleRate = audioBuffer.sampleRate;
    actualDuration = audioBuffer.duration;
    const chCount = Math.max(1, audioBuffer.numberOfChannels);
    const len = audioBuffer.length;
    monoSamples = new Float32Array(len);
    for (let ch = 0; ch < chCount; ch++) {
      const chData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        monoSamples[i] += chData[i] / chCount;
      }
    }
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      `Không thể giải mã tệp nhạc "${asset.name}". Định dạng audio có thể bị lỗi hoặc không được trình duyệt hỗ trợ.`
    );
  } finally {
    await ctx.close().catch(() => {});
  }

  throwIfAborted(signal);
  onProgress?.(60, 'Đang phân tích BPM, Beat, Strong Beat & năng lượng nhạc...');

  const dsp = await runDspInWorkerOrMain(monoSamples, sampleRate, actualDuration, signal);
  throwIfAborted(signal);

  const result: MusicAnalysisResult = {
    musicAssetId: asset.id,
    fingerprint,
    duration: actualDuration,
    bpm: dsp.bpm,
    beatIntervalSec: dsp.beatIntervalSec,
    beatTimestamps: dsp.beatTimestamps,
    strongBeats: dsp.strongBeats,
    barPositions: dsp.barPositions,
    phraseBoundaries: dsp.phraseBoundaries,
    energyCurve: dsp.energyCurve,
    energyHopSec: dsp.energyHopSec,
    highEnergyRegions: dsp.highEnergyRegions,
    lowEnergyRegions: dsp.lowEnergyRegions,
    tempoChanges: dsp.tempoChanges,
    confidence: dsp.confidence,
    usedFallbackGrid: dsp.usedFallbackGrid,
    warnings: dsp.warnings,
    algorithmVersion: MUSIC_SYNC_ALGORITHM_VERSION,
    analysisVersion: MUSIC_SYNC_ANALYSIS_VERSION,
    createdAt: Date.now(),
  };

  await saveCachedMusicAnalysis(result);
  onProgress?.(100, 'Hoàn tất phân tích nhịp nhạc.');

  return { result, fromCache: false };
}
