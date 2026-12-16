import { roundTime } from '../utils/timecode';

export interface BeatAnalysisResult {
  bpm: number;
  beatIntervalSec: number;
  beatMarkers: number[];
  duration: number;
}

/**
 * Analyzes an audio Blob using Web Audio API `decodeAudioData` to detect energy-flux onsets,
 * estimate BPM (60-180), and generate clean beat timestamps for timeline beat-sync.
 */
export async function analyzeAudioBeats(blob: Blob): Promise<BeatAnalysisResult> {
  const arrayBuf = await blob.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Trình duyệt không hỗ trợ Web Audio API để phân tích nhịp BPM.');
  }

  const ctx = new AudioCtx();
  try {
    const audioBuffer = await ctx.decodeAudioData(arrayBuf);
    const sampleRate = audioBuffer.sampleRate;
    const duration = audioBuffer.duration;
    const channelData = audioBuffer.getChannelData(0);

    // 1. Compute 20ms window RMS energy envelope (50 Hz)
    const hopSec = 0.02;
    const hopSamples = Math.max(1, Math.floor(sampleRate * hopSec));
    const numFrames = Math.floor(channelData.length / hopSamples);
    const energies = new Float32Array(numFrames);

    for (let f = 0; f < numFrames; f++) {
      const start = f * hopSamples;
      let sum = 0;
      for (let i = 0; i < hopSamples; i++) {
        const v = channelData[start + i];
        sum += v * v;
      }
      energies[f] = Math.sqrt(sum / hopSamples);
    }

    // 2. Positive energy flux (onset curve)
    const flux = new Float32Array(numFrames);
    for (let f = 1; f < numFrames; f++) {
      const diff = energies[f] - energies[f - 1];
      flux[f] = diff > 0 ? diff : 0;
    }

    // 3. Peak pick onsets above adaptive local threshold
    const onsetTimes: number[] = [];
    const windowRadius = 10; // +/- 200ms
    for (let f = 2; f < numFrames - 2; f++) {
      if (flux[f] < flux[f - 1] || flux[f] < flux[f + 1]) continue;
      let localSum = 0;
      let count = 0;
      const from = Math.max(0, f - windowRadius);
      const to = Math.min(numFrames - 1, f + windowRadius);
      for (let k = from; k <= to; k++) {
        localSum += flux[k];
        count++;
      }
      const localAvg = localSum / Math.max(1, count);
      if (flux[f] > localAvg * 1.65 && flux[f] > 0.015) {
        const t = f * hopSec;
        if (onsetTimes.length === 0 || t - onsetTimes[onsetTimes.length - 1] >= 0.24) {
          onsetTimes.push(roundTime(t));
        }
      }
    }

    // 4. Autocorrelate flux for BPM in [70..165] range
    const minLag = Math.round(60 / 165 / hopSec);
    const maxLag = Math.round(60 / 70 / hopSec);
    let bestLag = Math.round(60 / 120 / hopSec);
    let bestScore = -1;

    for (let lag = minLag; lag <= maxLag; lag++) {
      let score = 0;
      for (let f = 0; f < numFrames - lag; f++) {
        score += flux[f] * flux[f + lag];
      }
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    const estimatedInterval = bestLag * hopSec;
    const rawBpm = 60 / Math.max(0.25, estimatedInterval);
    const bpm = Math.round(Math.max(60, Math.min(180, rawBpm)));
    const beatIntervalSec = Number((60 / bpm).toFixed(4));

    // Align beat grid to strongest early onset or detected onsets
    const anchor = onsetTimes.find((t) => t < 2.0) ?? 0;
    const gridMarkers: number[] = [];
    for (let t = anchor; t < duration; t += beatIntervalSec) {
      gridMarkers.push(roundTime(t));
    }

    // Prefer detected onsets if plenty, otherwise steady beat grid
    const beatMarkers =
      onsetTimes.length >= 6 ? onsetTimes.slice(0, 240) : gridMarkers.slice(0, 240);

    return {
      bpm,
      beatIntervalSec,
      beatMarkers,
      duration: roundTime(duration),
    };
  } finally {
    await ctx.close().catch(() => {});
  }
}
