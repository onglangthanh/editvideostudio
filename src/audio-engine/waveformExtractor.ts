import { MediaAsset } from '../types/studio';

export interface DecodedWaveformData {
  mediaId: string;
  sampleRateHz: number;
  duration: number;
  minPeaks: Float32Array;
  maxPeaks: Float32Array;
  rmsPeaks: Float32Array;
}

const waveformCache = new Map<string, DecodedWaveformData>();
const audioBufferCache = new Map<string, AudioBuffer>();
const pendingDecodes = new Map<string, Promise<DecodedWaveformData | null>>();
const pendingBufferDecodes = new Map<string, Promise<AudioBuffer | null>>();

function getCacheKey(asset: MediaAsset): string {
  return `${asset.id}_${asset.size}_${Math.round((asset.duration || 0) * 100)}`;
}

function storeAudioBufferCapped(key: string, buf: AudioBuffer): void {
  if (audioBufferCache.has(key)) {
    audioBufferCache.delete(key);
  } else if (audioBufferCache.size >= 2) {
    const oldestKey = audioBufferCache.keys().next().value;
    if (oldestKey) audioBufferCache.delete(oldestKey);
  }
  audioBufferCache.set(key, buf);
}

export function getCachedWaveformData(asset?: MediaAsset): DecodedWaveformData | null {
  if (!asset) return null;
  return waveformCache.get(getCacheKey(asset)) ?? null;
}

export function getCachedAudioBuffer(asset?: MediaAsset): AudioBuffer | null {
  if (!asset) return null;
  return audioBufferCache.get(getCacheKey(asset)) ?? null;
}

async function readAssetArrayBuffer(asset: MediaAsset): Promise<ArrayBuffer | null> {
  try {
    if (asset.blob && asset.blob.size > 0) {
      return await asset.blob.arrayBuffer();
    }
    if (asset.objectUrl) {
      const res = await fetch(asset.objectUrl);
      if (res.ok) {
        return await res.arrayBuffer();
      }
    }
  } catch {
    return null;
  }
  return null;
}

function computeWaveformFromBuffer(assetId: string, audioBuffer: AudioBuffer): DecodedWaveformData {
  const duration = Math.max(0.05, audioBuffer.duration || 0.05);
  const totalSamples = audioBuffer.length;
  const numChannels = Math.max(1, audioBuffer.numberOfChannels);

  const maxBins = 120_000;
  const sampleRateHz = Math.max(10, Math.min(100, Math.floor(maxBins / duration)));
  const binCount = Math.max(1, Math.ceil(duration * sampleRateHz));

  const minPeaks = new Float32Array(binCount);
  const maxPeaks = new Float32Array(binCount);
  const rmsPeaks = new Float32Array(binCount);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(audioBuffer.getChannelData(ch));
  }

  const samplesPerBin = totalSamples / binCount;
  const maxChecksPerBin = 48;

  for (let b = 0; b < binCount; b++) {
    const startIdx = Math.floor(b * samplesPerBin);
    const endIdx = Math.min(totalSamples, Math.max(startIdx + 1, Math.floor((b + 1) * samplesPerBin)));
    const span = endIdx - startIdx;
    const step = Math.max(1, Math.floor(span / maxChecksPerBin));

    let minVal = 0;
    let maxVal = 0;
    let sqSum = 0;
    let count = 0;

    for (let s = startIdx; s < endIdx; s += step) {
      let merged = 0;
      for (let ch = 0; ch < channels.length; ch++) {
        merged += channels[ch][s] ?? 0;
      }
      merged /= channels.length;

      if (merged < minVal) minVal = merged;
      if (merged > maxVal) maxVal = merged;
      sqSum += merged * merged;
      count++;
    }

    minPeaks[b] = Math.max(-1, minVal);
    maxPeaks[b] = Math.min(1, maxVal);
    rmsPeaks[b] = count > 0 ? Math.min(1, Math.sqrt(sqSum / count)) : 0;
  }

  return {
    mediaId: assetId,
    sampleRateHz,
    duration,
    minPeaks,
    maxPeaks,
    rmsPeaks,
  };
}

export async function getOrDecodeAudioBuffer(asset: MediaAsset): Promise<AudioBuffer | null> {
  if (asset.type !== 'audio' && !asset.hasAudio) {
    return null;
  }

  const key = getCacheKey(asset);
  const cachedBuf = audioBufferCache.get(key);
  if (cachedBuf) return cachedBuf;

  const pending = pendingBufferDecodes.get(key);
  if (pending) return pending;

  const task = (async (): Promise<AudioBuffer | null> => {
    const arrayBuffer = await readAssetArrayBuffer(asset);
    if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;

    const ctx = new AudioCtx();
    try {
      const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
      storeAudioBufferCapped(key, audioBuffer);
      if (!waveformCache.has(key)) {
        waveformCache.set(key, computeWaveformFromBuffer(asset.id, audioBuffer));
      }
      return audioBuffer;
    } catch {
      return null;
    } finally {
      await ctx.close().catch(() => {});
    }
  })().finally(() => {
    pendingBufferDecodes.delete(key);
  });

  pendingBufferDecodes.set(key, task);
  return task;
}

/**
 * Decodes real audio samples from a MediaAsset using Web Audio API `decodeAudioData`
 * and computes a multi-channel merged min/max/RMS peak envelope (up to 100 Hz)
 * for accurate, fast, zoom-synchronized timeline waveform rendering.
 */
export async function getOrDecodeAudioWaveform(
  asset: MediaAsset
): Promise<DecodedWaveformData | null> {
  if (asset.type !== 'audio' && !asset.hasAudio) {
    return null;
  }

  const key = getCacheKey(asset);
  const cached = waveformCache.get(key);
  if (cached) return cached;

  const existingPromise = pendingDecodes.get(key);
  if (existingPromise) return existingPromise;

  const task = (async (): Promise<DecodedWaveformData | null> => {
    const audioBuffer = await getOrDecodeAudioBuffer(asset);
    if (!audioBuffer) return null;
    const existingWaveform = waveformCache.get(key);
    if (existingWaveform) return existingWaveform;
    const computed = computeWaveformFromBuffer(asset.id, audioBuffer);
    waveformCache.set(key, computed);
    return computed;
  })().finally(() => {
    pendingDecodes.delete(key);
  });

  pendingDecodes.set(key, task);
  return task;
}
