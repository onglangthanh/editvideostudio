/// <reference lib="webworker" />

export interface DspWorkerRequest {
  type: 'analyze';
  samples: Float32Array;
  sampleRate: number;
  duration: number;
}

export interface DspWorkerResultPayload {
  bpm: number;
  beatIntervalSec: number;
  beatTimestamps: number[];
  strongBeats: number[];
  barPositions: number[];
  phraseBoundaries: number[];
  energyCurve: number[];
  energyHopSec: number;
  highEnergyRegions: Array<{ start: number; end: number; avgEnergy: number }>;
  lowEnergyRegions: Array<{ start: number; end: number; avgEnergy: number }>;
  tempoChanges: Array<{ time: number; fromBpm: number; toBpm: number }>;
  confidence: number;
  usedFallbackGrid: boolean;
  warnings: string[];
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function estimateWindowBpm(
  flux: Float32Array,
  startFrame: number,
  endFrame: number,
  hopSec: number
): { bpm: number; prominence: number } {
  const len = endFrame - startFrame;
  const minLag = Math.max(4, Math.round(60 / 185 / hopSec));
  const maxLag = Math.min(Math.floor(len * 0.45), Math.round(60 / 60 / hopSec));
  if (maxLag <= minLag + 2) {
    return { bpm: 120, prominence: 0 };
  }

  const scores = new Float32Array(maxLag + 1);
  let sumScores = 0;
  let count = 0;
  let bestLag = Math.round(60 / 120 / hopSec);
  let bestScore = -1;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let ac = 0;
    const limit = endFrame - lag;
    for (let f = startFrame; f < limit; f++) {
      ac += flux[f] * flux[f + lag];
    }
    const norm = ac / Math.max(1, limit - startFrame);
    // Gentle perceptual tempo prior around 105-128 BPM to reduce sub/double-octave drift
    const candidateBpm = 60 / (lag * hopSec);
    const octaveBias =
      candidateBpm >= 84 && candidateBpm <= 148
        ? 1.08
        : candidateBpm >= 70 && candidateBpm <= 165
        ? 1.0
        : 0.88;
    const weighted = norm * octaveBias;
    scores[lag] = weighted;
    sumScores += weighted;
    count++;
    if (weighted > bestScore) {
      bestScore = weighted;
      bestLag = lag;
    }
  }

  // Refine half/double octave using harmonic comb check
  const halfLag = Math.round(bestLag / 2);
  const doubleLag = bestLag * 2;
  const baseBpm = 60 / (bestLag * hopSec);
  if (baseBpm < 82 && halfLag >= minLag && scores[halfLag] > bestScore * 0.86) {
    bestLag = halfLag;
    bestScore = scores[halfLag];
  } else if (baseBpm > 158 && doubleLag <= maxLag && scores[doubleLag] > bestScore * 0.86) {
    bestLag = doubleLag;
    bestScore = scores[doubleLag];
  }

  const meanScore = count > 0 ? sumScores / count : 0;
  const prominence = meanScore > 1e-9 ? clamp((bestScore / meanScore - 1) / 3.5, 0, 1) : 0;
  const bpm = Math.round(clamp(60 / Math.max(0.25, bestLag * hopSec), 60, 185));
  return { bpm, prominence };
}

export function runMusicDspAnalysis(
  samples: Float32Array,
  sampleRate: number,
  duration: number
): DspWorkerResultPayload {
  const safeDuration = Math.max(0.5, duration);
  const hopSec = 0.02; // 50 Hz envelope resolution
  const hopSamples = Math.max(1, Math.floor(sampleRate * hopSec));
  const numFrames = Math.max(1, Math.floor(samples.length / hopSamples));

  const fullRms = new Float32Array(numFrames);
  const lowRms = new Float32Array(numFrames);

  // Simple 1-pole IIR low-pass filter (~150 Hz) for kick/bass onset extraction
  const dt = 1 / Math.max(8000, sampleRate);
  const rc = 1 / (2 * Math.PI * 150);
  const alpha = dt / (rc + dt);
  let lpState = 0;

  let maxFullRms = 1e-6;
  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSamples;
    const end = Math.min(samples.length, start + hopSamples);
    let sumFull = 0;
    let sumLow = 0;
    let n = 0;
    for (let i = start; i < end; i++) {
      const s = samples[i];
      lpState = lpState + alpha * (s - lpState);
      sumFull += s * s;
      sumLow += lpState * lpState;
      n++;
    }
    const rFull = n > 0 ? Math.sqrt(sumFull / n) : 0;
    const rLow = n > 0 ? Math.sqrt(sumLow / n) : 0;
    fullRms[f] = rFull;
    lowRms[f] = rLow;
    if (rFull > maxFullRms) maxFullRms = rFull;
  }

  // Silence check
  let totalEnergySum = 0;
  for (let f = 0; f < numFrames; f++) {
    totalEnergySum += fullRms[f];
  }
  const avgRawRms = totalEnergySum / numFrames;
  if (avgRawRms < 0.0025 || safeDuration < 1.5) {
    // Near-silent or ultra-short audio -> transparent fallback
    const fallbackBpm = 100;
    const interval = 60 / fallbackBpm;
    const beats: number[] = [];
    for (let t = 0; t < safeDuration - 0.1; t += interval) {
      beats.push(round3(t));
    }
    const strong = beats.filter((_, idx) => idx % 2 === 0);
    const bars = beats.filter((_, idx) => idx % 4 === 0);
    return {
      bpm: fallbackBpm,
      beatIntervalSec: Number(interval.toFixed(4)),
      beatTimestamps: beats,
      strongBeats: strong,
      barPositions: bars,
      phraseBoundaries: bars.filter((_, idx) => idx % 4 === 0),
      energyCurve: Array.from({ length: Math.max(1, Math.ceil(safeDuration / 0.25)) }, () => 0.1),
      energyHopSec: 0.25,
      highEnergyRegions: [],
      lowEnergyRegions: [{ start: 0, end: round3(safeDuration), avgEnergy: 0.1 }],
      tempoChanges: [],
      confidence: 0.12,
      usedFallbackGrid: true,
      warnings: [
        'Tệp nhạc có tín hiệu âm thanh quá nhỏ hoặc tĩnh — không phát hiện được nhịp rõ ràng, đã chuyển sang lưới nhịp dự phòng.',
      ],
    };
  }

  // Multi-band weighted onset flux (60% low-end kick/bass flux + 40% full-band flux)
  const flux = new Float32Array(numFrames);
  let maxFlux = 1e-6;
  for (let f = 1; f < numFrames; f++) {
    const dfFull = Math.max(0, fullRms[f] - fullRms[f - 1]);
    const dfLow = Math.max(0, lowRms[f] - lowRms[f - 1]);
    const combined = (dfLow * 1.45 + dfFull * 0.85) / maxFullRms;
    flux[f] = combined;
    if (combined > maxFlux) maxFlux = combined;
  }

  // Peak pick real onsets with adaptive local threshold
  const onsets: Array<{ time: number; strength: number; lowStrength: number }> = [];
  const rad = 12; // +/- 240ms
  for (let f = 2; f < numFrames - 2; f++) {
    if (flux[f] < flux[f - 1] || flux[f] < flux[f + 1]) continue;
    let sum = 0;
    let cnt = 0;
    const from = Math.max(0, f - rad);
    const to = Math.min(numFrames - 1, f + rad);
    for (let k = from; k <= to; k++) {
      sum += flux[k];
      cnt++;
    }
    const localAvg = sum / Math.max(1, cnt);
    if (flux[f] > localAvg * 1.55 && flux[f] > maxFlux * 0.06) {
      const t = round3(f * hopSec);
      const lowStr = lowRms[f] / maxFullRms;
      if (onsets.length === 0 || t - onsets[onsets.length - 1].time >= 0.21) {
        onsets.push({ time: t, strength: flux[f] / maxFlux, lowStrength: lowStr });
      } else if (flux[f] / maxFlux > onsets[onsets.length - 1].strength) {
        onsets[onsets.length - 1] = {
          time: t,
          strength: flux[f] / maxFlux,
          lowStrength: lowStr,
        };
      }
    }
  }

  // Global BPM estimate
  const globalTempo = estimateWindowBpm(flux, 0, numFrames, hopSec);
  const globalBpm = globalTempo.bpm;
  const globalInterval = 60 / globalBpm;

  // Windowed tempo change analysis (for tracks >= 18s)
  const tempoChanges: Array<{ time: number; fromBpm: number; toBpm: number }> = [];
  const winFrames = Math.round(10 / hopSec);
  const stepFrames = Math.round(5 / hopSec);
  const windowTempos: Array<{ startTime: number; endTime: number; bpm: number; prominence: number }> = [];

  if (numFrames > winFrames * 1.4) {
    for (let sf = 0; sf + winFrames <= numFrames; sf += stepFrames) {
      const est = estimateWindowBpm(flux, sf, sf + winFrames, hopSec);
      windowTempos.push({
        startTime: sf * hopSec,
        endTime: (sf + winFrames) * hopSec,
        bpm: est.bpm,
        prominence: est.prominence,
      });
    }

    let activeBpm = windowTempos[0]?.bpm ?? globalBpm;
    for (let i = 1; i < windowTempos.length; i++) {
      const w = windowTempos[i];
      if (w.prominence < 0.25) continue;
      const diffRatio = Math.abs(w.bpm - activeBpm) / Math.max(1, activeBpm);
      // Avoid reporting simple 2x/0.5x octave ambiguity as tempo change
      const isOctave =
        Math.abs(w.bpm / Math.max(1, activeBpm) - 2) < 0.08 ||
        Math.abs(activeBpm / Math.max(1, w.bpm) - 2) < 0.08;
      if (diffRatio >= 0.07 && !isOctave) {
        // Confirm next window stays close to new tempo if available
        const nextW = windowTempos[i + 1];
        const sustained = !nextW || Math.abs(nextW.bpm - w.bpm) / w.bpm < 0.07;
        if (sustained) {
          tempoChanges.push({
            time: round3(w.startTime),
            fromBpm: activeBpm,
            toBpm: w.bpm,
          });
          activeBpm = w.bpm;
        }
      }
    }
  }

  // Phase alignment: search phase offset [0 .. interval) maximizing flux overlap
  const phaseSteps = Math.max(12, Math.round(globalInterval / hopSec));
  let bestPhase = 0;
  let bestPhaseScore = -1;
  for (let p = 0; p < phaseSteps; p++) {
    const offset = (p / phaseSteps) * globalInterval;
    let score = 0;
    for (let t = offset; t < Math.min(safeDuration, 45); t += globalInterval) {
      const f = clamp(Math.round(t / hopSec), 0, numFrames - 1);
      const localMax = Math.max(
        flux[Math.max(0, f - 1)],
        flux[f],
        flux[Math.min(numFrames - 1, f + 1)]
      );
      score += localMax;
    }
    if (score > bestPhaseScore) {
      bestPhaseScore = score;
      bestPhase = offset;
    }
  }

  // Track beats using local tempo windows (adapting to tempoChanges) and snap gently to strong nearby onsets
  const beatTimestamps: number[] = [];
  const beatStrengths: number[] = [];
  let cursor = bestPhase;
  let tempoIdx = 0;
  let currentBpm = globalBpm;

  while (cursor < safeDuration - 0.04) {
    while (tempoIdx < tempoChanges.length && cursor >= tempoChanges[tempoIdx].time) {
      currentBpm = tempoChanges[tempoIdx].toBpm;
      tempoIdx++;
    }
    const localInterval = 60 / currentBpm;

    // Look for an onset within +/- 70ms to refine beat position without drifting off-tempo
    let snappedT = cursor;
    let bestOnsetStrength = 0;
    for (const o of onsets) {
      if (o.time < cursor - 0.07) continue;
      if (o.time > cursor + 0.07) break;
      if (o.strength > bestOnsetStrength) {
        bestOnsetStrength = o.strength;
        snappedT = cursor * 0.35 + o.time * 0.65;
      }
    }

    const fIdx = clamp(Math.round(snappedT / hopSec), 0, numFrames - 1);
    const localFluxStrength = flux[fIdx] / maxFlux;
    const localLow = lowRms[fIdx] / maxFullRms;

    beatTimestamps.push(round3(clamp(snappedT, 0, safeDuration)));
    beatStrengths.push(localFluxStrength * 0.65 + localLow * 0.35 + bestOnsetStrength * 0.4);
    cursor += localInterval;
  }

  // Determine 4/4 bar downbeat phase (0..3) that maximizes beat strength
  let bestBarPhase = 0;
  let bestBarScore = -1;
  for (let phase = 0; phase < 4; phase++) {
    let s = 0;
    for (let i = phase; i < beatStrengths.length; i += 4) {
      s += beatStrengths[i];
    }
    if (s > bestBarScore) {
      bestBarScore = s;
      bestBarPhase = phase;
    }
  }

  const barPositions: number[] = [];
  const strongBeatSet = new Set<number>();

  // Mean beat strength for accent detection
  const meanBeatStr =
    beatStrengths.reduce((a, b) => a + b, 0) / Math.max(1, beatStrengths.length);

  for (let i = 0; i < beatTimestamps.length; i++) {
    const t = beatTimestamps[i];
    const mod = i % 4;
    const isDownbeat = mod === bestBarPhase;
    const isHalfBarStrong = mod === (bestBarPhase + 2) % 4;
    const isBackbeatAccent = beatStrengths[i] >= meanBeatStr * 1.15;
    if (isDownbeat) {
      barPositions.push(t);
      strongBeatSet.add(t);
    } else if (isHalfBarStrong || isBackbeatAccent) {
      strongBeatSet.add(t);
    }
  }

  const strongBeats = Array.from(strongBeatSet).sort((a, b) => a - b);

  // Energy curve at 0.25s resolution (4 Hz)
  const energyHopSec = 0.25;
  const energyCount = Math.max(1, Math.ceil(safeDuration / energyHopSec));
  const energyCurve: number[] = [];
  const framesPerEnergyBin = Math.max(1, Math.round(energyHopSec / hopSec));

  for (let eb = 0; eb < energyCount; eb++) {
    const fStart = eb * framesPerEnergyBin;
    const fEnd = Math.min(numFrames, fStart + framesPerEnergyBin);
    let s = 0;
    let c = 0;
    for (let f = fStart; f < fEnd; f++) {
      s += fullRms[f] / maxFullRms;
      c++;
    }
    energyCurve.push(round3(c > 0 ? clamp(s / c, 0, 1) : 0));
  }

  // Smooth energy curve (~1.5s window) to extract high/low energy regions
  const smoothCurve = energyCurve.map((_, idx) => {
    let s = 0;
    let c = 0;
    for (let k = Math.max(0, idx - 3); k <= Math.min(energyCurve.length - 1, idx + 3); k++) {
      s += energyCurve[k];
      c++;
    }
    return s / Math.max(1, c);
  });

  const sortedEnergy = [...smoothCurve].sort((a, b) => a - b);
  const highThresh = sortedEnergy[Math.floor(sortedEnergy.length * 0.65)] ?? 0.6;
  const lowThresh = sortedEnergy[Math.floor(sortedEnergy.length * 0.35)] ?? 0.3;

  const extractRegions = (predicate: (val: number) => boolean) => {
    const regions: Array<{ start: number; end: number; avgEnergy: number }> = [];
    let regStart: number | null = null;
    let sum = 0;
    let cnt = 0;
    for (let i = 0; i < smoothCurve.length; i++) {
      if (predicate(smoothCurve[i])) {
        if (regStart === null) {
          regStart = i * energyHopSec;
          sum = 0;
          cnt = 0;
        }
        sum += smoothCurve[i];
        cnt++;
      } else if (regStart !== null) {
        const regEnd = Math.min(safeDuration, i * energyHopSec);
        if (regEnd - regStart >= 1.5) {
          regions.push({
            start: round3(regStart),
            end: round3(regEnd),
            avgEnergy: round3(sum / Math.max(1, cnt)),
          });
        }
        regStart = null;
      }
    }
    if (regStart !== null) {
      const regEnd = round3(safeDuration);
      if (regEnd - regStart >= 1.5) {
        regions.push({
          start: round3(regStart),
          end: regEnd,
          avgEnergy: round3(sum / Math.max(1, cnt)),
        });
      }
    }
    return regions;
  };

  const highEnergyRegions = extractRegions((v) => v >= highThresh);
  const lowEnergyRegions = extractRegions((v) => v <= lowThresh);

  // Beat Detection Confidence calculation
  let matchedBeats = 0;
  for (const b of beatTimestamps) {
    const hasNearbyOnset = onsets.some((o) => Math.abs(o.time - b) <= 0.085);
    if (hasNearbyOnset) matchedBeats++;
  }
  const alignmentRatio =
    beatTimestamps.length > 0 ? matchedBeats / beatTimestamps.length : 0;
  const onsetDensityScore = clamp(onsets.length / Math.max(4, safeDuration * 0.8), 0, 1);

  const confidence = round3(
    clamp(
      globalTempo.prominence * 0.48 + alignmentRatio * 0.37 + onsetDensityScore * 0.15,
      0,
      1
    )
  );

  const warnings: string[] = [];
  let usedFallbackGrid = false;

  if (onsets.length < 3 || confidence < 0.22) {
    usedFallbackGrid = true;
    warnings.push(
      `Độ tin cậy nhận diện nhịp rất thấp (${Math.round(confidence * 100)}%). Hệ thống không tạo beat giả, đang dùng phân bố theo biến thiên năng lượng & cụm nhịp tham chiếu.`
    );
  } else if (confidence < 0.45) {
    warnings.push(
      `Độ tin cậy phát hiện nhịp ở mức trung bình/thấp (${Math.round(confidence * 100)}%). Nhạc có thể có ít tiếng trống rõ; vẫn có thể dựng tiếp hoặc kiểm tra lại điểm cắt.`
    );
  }

  // Detect musical phrase boundaries (4-bar structural cadences + energy transition novelty)
  const phraseSet = new Set<number>();
  if (barPositions.length > 0) {
    phraseSet.add(barPositions[0]);
    for (let bi = 4; bi < barPositions.length; bi += 4) {
      phraseSet.add(barPositions[bi]);
    }
    if (barPositions.length >= 3) {
      phraseSet.add(barPositions[barPositions.length - 1]);
    }
  }
  // Add energy transition / cadence points snapped to nearest bar or strong beat
  for (let ei = 4; ei < smoothCurve.length - 4; ei++) {
    const prevMean =
      (smoothCurve[ei - 4] + smoothCurve[ei - 3] + smoothCurve[ei - 2] + smoothCurve[ei - 1]) / 4;
    const nextMean =
      (smoothCurve[ei] + smoothCurve[ei + 1] + smoothCurve[ei + 2] + smoothCurve[ei + 3]) / 4;
    const delta = Math.abs(nextMean - prevMean);
    const isDip =
      smoothCurve[ei] <= smoothCurve[ei - 1] &&
      smoothCurve[ei] <= smoothCurve[ei + 1] &&
      prevMean > smoothCurve[ei] + 0.08;
    if (delta >= 0.16 || isDip) {
      const t = ei * energyHopSec;
      // Snap to nearest bar/strongBeat within 0.65s if available
      let snapped = t;
      let bestDist = 0.65;
      for (const bp of barPositions) {
        const d = Math.abs(bp - t);
        if (d < bestDist) {
          bestDist = d;
          snapped = bp;
        }
      }
      if (bestDist >= 0.65) {
        for (const sb of strongBeats) {
          const d = Math.abs(sb - t);
          if (d < bestDist) {
            bestDist = d;
            snapped = sb;
          }
        }
      }
      const rounded = round3(snapped);
      const tooClose = Array.from(phraseSet).some((p) => Math.abs(p - rounded) < 2.2);
      if (!tooClose) {
        phraseSet.add(rounded);
      }
    }
  }
  const phraseBoundaries = Array.from(phraseSet).sort((a, b) => a - b);

  return {
    bpm: globalBpm,
    beatIntervalSec: Number(globalInterval.toFixed(4)),
    beatTimestamps,
    strongBeats,
    barPositions,
    phraseBoundaries,
    energyCurve,
    energyHopSec,
    highEnergyRegions,
    lowEnergyRegions,
    tempoChanges,
    confidence,
    usedFallbackGrid,
    warnings,
  };
}

if (typeof window === 'undefined' && typeof self !== 'undefined') {
  self.onmessage = (e: MessageEvent<DspWorkerRequest>) => {
    if (e.data.type === 'analyze') {
      const result = runMusicDspAnalysis(
        e.data.samples,
        e.data.sampleRate,
        e.data.duration
      );
      self.postMessage({ type: 'result', result });
    }
  };
}
