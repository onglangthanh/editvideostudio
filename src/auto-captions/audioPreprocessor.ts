import { AudioChunkSlice, AutoCaptionError } from './types';

export const TARGET_SAMPLE_RATE = 16000;
const CHUNK_DURATION_SEC = 26;
const CHUNK_OVERLAP_SEC = 4;
const SINGLE_PASS_LIMIT_SEC = 28;

export interface AudioValidationStats {
  sampleCount: number;
  durationSec: number;
  rms: number;
  peak: number;
}

/**
 * Downmixes any multi-channel PCM data to mono Float32Array.
 */
export function downmixChannelsToMono(channels: Float32Array[]): Float32Array {
  if (channels.length === 0) return new Float32Array(0);
  if (channels.length === 1) return new Float32Array(channels[0]);

  const len = channels[0].length;
  const mono = new Float32Array(len);
  const invCount = 1 / channels.length;

  for (let i = 0; i < len; i++) {
    let sum = 0;
    for (let c = 0; c < channels.length; c++) {
      sum += channels[c][i] || 0;
    }
    mono[i] = sum * invCount;
  }
  return mono;
}

/**
 * Resamples a mono Float32Array from sourceRate to targetRate (16kHz)
 * using OfflineAudioContext when available (high-quality anti-aliased sinc filter)
 * with linear interpolation fallback.
 */
export async function resampleMonoTo16kHz(
  mono: Float32Array,
  sourceRate: number
): Promise<Float32Array> {
  if (mono.length === 0) return new Float32Array(0);
  if (sourceRate === TARGET_SAMPLE_RATE) {
    return mono;
  }

  const targetLength = Math.max(
    1,
    Math.round((mono.length * TARGET_SAMPLE_RATE) / sourceRate)
  );

  if (typeof OfflineAudioContext !== 'undefined') {
    try {
      const offline = new OfflineAudioContext(1, targetLength, TARGET_SAMPLE_RATE);
      const buffer = offline.createBuffer(1, mono.length, sourceRate);
      buffer.getChannelData(0).set(mono);
      const src = offline.createBufferSource();
      src.buffer = buffer;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      return rendered.getChannelData(0).slice();
    } catch {
      // Fallback to linear interpolation below if OfflineAudioContext rejects very long/short rates
    }
  }

  const out = new Float32Array(targetLength);
  const ratio = (mono.length - 1) / Math.max(1, targetLength - 1);
  for (let i = 0; i < targetLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = mono[idx] ?? 0;
    const s1 = mono[Math.min(mono.length - 1, idx + 1)] ?? s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

/**
 * Validates that normalized 16kHz Float32Array audio is non-empty, finite, and contains audible signal.
 */
export function validateAndNormalizeAudio16k(samples: Float32Array): {
  normalized: Float32Array;
  stats: AudioValidationStats;
} {
  const sampleCount = samples.length;
  const durationSec = sampleCount / TARGET_SAMPLE_RATE;

  if (sampleCount < TARGET_SAMPLE_RATE * 0.15) {
    throw new AutoCaptionError(
      'empty_audio',
      'Âm thanh quá ngắn hoặc rỗng (dưới 0.15 giây). Không thể nhận diện lời nói.'
    );
  }

  let sumSq = 0;
  let peak = 0;
  let validCount = 0;

  for (let i = 0; i < sampleCount; i++) {
    const v = samples[i];
    if (!Number.isFinite(v)) continue;
    validCount++;
    const abs = v < 0 ? -v : v;
    if (abs > peak) peak = abs;
    sumSq += v * v;
  }

  if (validCount === 0) {
    throw new AutoCaptionError(
      'empty_audio',
      'Dữ liệu âm thanh không hợp lệ (chứa giá trị NaN hoặc trống).'
    );
  }

  const rms = Math.sqrt(sumSq / validCount);
  if (peak < 0.00015 || rms < 0.00003) {
    throw new AutoCaptionError(
      'empty_audio',
      'Không phát hiện tín hiệu âm thanh hoặc track âm thanh đang bị tắt tiếng / im lặng hoàn toàn.'
    );
  }

  const normalized = new Float32Array(sampleCount);
  // Gentle normalization: prevent clipping (>0.98) and boost ultra-quiet dialogue (<0.12 peak) safely
  let gain = 1;
  if (peak > 0.98) {
    gain = 0.95 / peak;
  } else if (peak < 0.12 && peak > 0.0002) {
    gain = Math.min(8, 0.5 / peak);
  }

  for (let i = 0; i < sampleCount; i++) {
    const v = samples[i];
    const scaled = Number.isFinite(v) ? v * gain : 0;
    normalized[i] = scaled > 1 ? 1 : scaled < -1 ? -1 : scaled;
  }

  return {
    normalized,
    stats: { sampleCount, durationSec, rms, peak },
  };
}

/**
 * Splits long 16kHz mono Float32Array audio into overlapping chunks suitable for Whisper's 30s window.
 */
export function chunkAudio16kForWhisper(
  samples: Float32Array,
  chunkDurationSec = CHUNK_DURATION_SEC,
  overlapSec = CHUNK_OVERLAP_SEC
): AudioChunkSlice[] {
  const totalSec = samples.length / TARGET_SAMPLE_RATE;
  if (totalSec <= SINGLE_PASS_LIMIT_SEC) {
    return [
      {
        chunkIndex: 0,
        totalChunks: 1,
        startTimeSec: 0,
        endTimeSec: totalSec,
        samples,
      },
    ];
  }

  const stepSec = Math.max(8, chunkDurationSec - overlapSec);
  const windows: Array<{ startSec: number; endSec: number }> = [];
  let cursor = 0;

  while (cursor < totalSec - 0.1) {
    const startSec = cursor;
    const endSec = Math.min(totalSec, startSec + chunkDurationSec);
    windows.push({ startSec, endSec });
    if (endSec >= totalSec - 0.05) break;
    cursor += stepSec;
  }

  return windows.map((win, idx) => {
    const startIdx = Math.max(0, Math.floor(win.startSec * TARGET_SAMPLE_RATE));
    const endIdx = Math.min(samples.length, Math.ceil(win.endSec * TARGET_SAMPLE_RATE));
    return {
      chunkIndex: idx,
      totalChunks: windows.length,
      startTimeSec: win.startSec,
      endTimeSec: win.endSec,
      samples: samples.subarray(startIdx, endIdx).slice(),
    };
  });
}
