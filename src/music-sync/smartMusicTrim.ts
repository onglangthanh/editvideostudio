import {
  MusicAnalysisResult,
  MusicDurationPreset,
  MusicTrimRegion,
} from './types';

export interface DurationRangeSpec {
  preset: MusicDurationPreset;
  target: number;
  minAllowed: number;
  maxAllowed: number;
}

export interface DurationFeasibilityResult {
  feasible: boolean;
  range: DurationRangeSpec;
  reason?: string;
  suggestedPresets: Array<{ preset: MusicDurationPreset; label: string }>;
}

export function formatDurationMMSS(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function getPresetDurationRange(
  preset: MusicDurationPreset,
  customTargetSec = 30,
  originalDuration = 0
): DurationRangeSpec {
  switch (preset) {
    case '30s':
      return { preset, target: 30, minAllowed: 25, maxAllowed: 35 };
    case '45s':
      return { preset, target: 45, minAllowed: 40, maxAllowed: 50 };
    case '60s':
      return { preset, target: 60, minAllowed: 55, maxAllowed: 65 };
    case '90s':
      return { preset, target: 90, minAllowed: 85, maxAllowed: 95 };
    case 'custom': {
      const target = Math.max(4, Number(customTargetSec) || 30);
      return {
        preset,
        target,
        minAllowed: Math.max(4, Number((target - 5).toFixed(2))),
        maxAllowed: Number((target + 5).toFixed(2)),
      };
    }
    case 'full':
    default: {
      const dur = Math.max(1, Number(originalDuration.toFixed(3)));
      return { preset: 'full', target: dur, minAllowed: dur, maxAllowed: dur };
    }
  }
}

export function evaluateDurationFeasibility(
  originalDuration: number,
  preset: MusicDurationPreset,
  customTargetSec = 30
): DurationFeasibilityResult {
  const range = getPresetDurationRange(preset, customTargetSec, originalDuration);

  const suggestedPresets: Array<{ preset: MusicDurationPreset; label: string }> = [];
  if (originalDuration >= 25) suggestedPresets.push({ preset: '30s', label: '30 giây (25–35s)' });
  if (originalDuration >= 40) suggestedPresets.push({ preset: '45s', label: '45 giây (40–50s)' });
  if (originalDuration >= 55) suggestedPresets.push({ preset: '60s', label: '60 giây (55–65s)' });
  if (originalDuration >= 85) suggestedPresets.push({ preset: '90s', label: '90 giây (85–95s)' });
  suggestedPresets.push({
    preset: 'full',
    label: `Toàn bộ nhạc gốc (${formatDurationMMSS(originalDuration)})`,
  });

  if (preset === 'full') {
    if (originalDuration < 2.5) {
      return {
        feasible: false,
        range,
        reason: `File nhạc gốc quá ngắn (${originalDuration.toFixed(1)}s). Cần tối thiểu 2.5 giây.`,
        suggestedPresets,
      };
    }
    return { feasible: true, range, suggestedPresets };
  }

  // Strictly block if original file is shorter than minAllowed (never stretch or loop music)
  if (originalDuration + 0.05 < range.minAllowed) {
    return {
      feasible: false,
      range,
      reason: `File nhạc gốc chỉ dài ${formatDurationMMSS(originalDuration)} (${originalDuration.toFixed(
        1
      )}s), ngắn hơn khoảng thời lượng yêu cầu (${formatDurationMMSS(
        range.minAllowed
      )}–${formatDurationMMSS(range.maxAllowed)}). Không thể kéo giãn hoặc lặp nhạc để bù thời lượng.`,
      suggestedPresets,
    };
  }

  return { feasible: true, range, suggestedPresets };
}

function getEnergyAt(music: MusicAnalysisResult, timeSec: number): number {
  const curve = music.energyCurve;
  if (!curve || curve.length === 0) return 0.5;
  const hop = Math.max(0.05, music.energyHopSec || 0.25);
  const idx = Math.max(0, Math.min(curve.length - 1, Math.round(timeSec / hop)));
  return curve[idx] ?? 0.5;
}

function getWindowEnergyStats(
  music: MusicAnalysisResult,
  startSec: number,
  endSec: number
): { mean: number; min: number; max: number; variance: number } {
  const curve = music.energyCurve;
  if (!curve || curve.length === 0) {
    return { mean: 0.5, min: 0.4, max: 0.6, variance: 0.1 };
  }
  const hop = Math.max(0.05, music.energyHopSec || 0.25);
  const i0 = Math.max(0, Math.floor(startSec / hop));
  const i1 = Math.min(curve.length - 1, Math.ceil(endSec / hop));
  let sum = 0;
  let min = 1;
  let max = 0;
  let count = 0;
  for (let i = i0; i <= i1; i++) {
    const v = curve[i] ?? 0.5;
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
    count++;
  }
  const mean = count > 0 ? sum / count : 0.5;
  return { mean, min, max, variance: Math.max(0, max - min) };
}

function isNearMarker(t: number, markers: number[], tolSec = 0.16): boolean {
  for (const m of markers) {
    if (Math.abs(m - t) <= tolSec) return true;
  }
  return false;
}

export function findBestSmartMusicTrim(
  music: MusicAnalysisResult,
  preset: MusicDurationPreset,
  customTargetSec = 30
): MusicTrimRegion {
  const origDur = Number(music.duration.toFixed(3));
  const feasibility = evaluateDurationFeasibility(origDur, preset, customTargetSec);
  if (!feasibility.feasible) {
    throw new Error(feasibility.reason || 'Thời lượng mục tiêu không khả thi với file nhạc hiện tại.');
  }

  const range = feasibility.range;

  // Full song preset -> exact [0, origDur]
  if (preset === 'full') {
    const warnings: string[] = [...music.warnings];
    if (music.tempoChanges.length > 0) {
      warnings.push(
        `File nhạc có ${music.tempoChanges.length} điểm chuyển nhịp độ (Tempo Change).`
      );
    }
    return {
      originalDuration: origDur,
      targetPreset: 'full',
      targetDuration: origDur,
      musicStart: 0,
      musicEnd: origDur,
      selectedDuration: origDur,
      autoRecommendedStart: 0,
      autoRecommendedEnd: origDur,
      qualityScore: 0.92,
      startAnchorType: 'phrase_start',
      endAnchorType: 'track_end',
      isManualOverride: false,
      warnings,
    };
  }

  const effectiveMax = Math.min(origDur, range.maxAllowed);
  const effectiveMin = Math.min(effectiveMax, range.minAllowed);

  // If song fits within [minAllowed, maxAllowed] right as a whole (Case 2: "File nhạc vừa đủ thời lượng mục tiêu")
  // still evaluate whole file vs slight bar-aligned outro/intro so natural ending is compared fairly!
  const phraseList = music.phraseBoundaries || [];

  interface BoundaryPoint {
    time: number;
    anchor:
      | MusicTrimRegion['startAnchorType']
      | MusicTrimRegion['endAnchorType'];
    priority: number;
  }

  const startCandidatesMap = new Map<number, BoundaryPoint>();
  const addStart = (
    t: number,
    anchor: MusicTrimRegion['startAnchorType'],
    priority: number
  ) => {
    const safeT = Number(Math.max(0, Math.min(origDur - effectiveMin, t)).toFixed(3));
    if (origDur - safeT + 0.02 < effectiveMin) return;
    const bucket = Math.round(safeT * 10);
    const prev = startCandidatesMap.get(bucket);
    if (!prev || priority > prev.priority) {
      startCandidatesMap.set(bucket, { time: safeT, anchor, priority });
    }
  };

  addStart(0, 'phrase_start', 0.72);
  for (const p of phraseList) addStart(p, 'phrase_start', 1.0);
  for (const b of music.barPositions) addStart(b, 'bar', 0.9);
  for (const r of music.highEnergyRegions) addStart(r.start, 'energy_rise', 0.86);
  for (const sb of music.strongBeats) addStart(sb, 'strong_beat', 0.68);

  // Dense fallback starts if markers are scarce
  if (startCandidatesMap.size < 4) {
    const maxS = Math.max(0, origDur - effectiveMin);
    const step = Math.max(1.5, maxS / 10);
    for (let t = 0; t <= maxS; t += step) {
      addStart(t, 'adaptive', 0.35);
    }
  }

  const endCandidatesMap = new Map<number, BoundaryPoint>();
  const addEnd = (
    t: number,
    anchor: MusicTrimRegion['endAnchorType'],
    priority: number
  ) => {
    const safeT = Number(Math.max(effectiveMin, Math.min(origDur, t)).toFixed(3));
    const bucket = Math.round(safeT * 10);
    const prev = endCandidatesMap.get(bucket);
    if (!prev || priority > prev.priority) {
      endCandidatesMap.set(bucket, { time: safeT, anchor, priority });
    }
  };

  addEnd(origDur, 'track_end', 0.84);
  for (const p of phraseList) addEnd(p, 'phrase_end', 0.96);
  for (const r of music.highEnergyRegions) addEnd(r.end, 'energy_resolve', 0.92);
  for (const r of music.lowEnergyRegions) addEnd(r.start, 'energy_resolve', 0.88);
  for (const b of music.barPositions) addEnd(b, 'bar', 0.85);
  for (const sb of music.strongBeats) addEnd(sb, 'strong_beat', 0.66);

  const startList = Array.from(startCandidatesMap.values()).sort((a, b) => a.time - b.time);
  const endList = Array.from(endCandidatesMap.values()).sort((a, b) => a.time - b.time);

  interface ScoredCandidate {
    sc: BoundaryPoint;
    ec: BoundaryPoint;
    dur: number;
    totalScore: number;
    endScore: number;
  }

  const allScored: ScoredCandidate[] = [];

  for (const sc of startList) {
    for (const ec of endList) {
      const dur = ec.time - sc.time;
      if (dur + 0.02 < effectiveMin || dur - 0.02 > effectiveMax) continue;

      const energyAtStart = getEnergyAt(music, sc.time);
      const energyBeforeStart =
        sc.time > 0.4 ? getEnergyAt(music, sc.time - 0.35) : energyAtStart;
      const energyAfterStart = getEnergyAt(music, Math.min(origDur, sc.time + 1.2));
      const isRisingEntry = energyAfterStart >= energyBeforeStart + 0.08;
      const openingEnergy = getWindowEnergyStats(
        music,
        sc.time,
        Math.min(origDur, sc.time + 2.5)
      ).mean;
      const isSilentStart = openingEnergy < 0.08;
      const isQuietIntro =
        origDur > range.maxAllowed * 1.1 && openingEnergy < 0.24 && !isRisingEntry;

      const startScore =
        sc.priority * 0.45 +
        (isRisingEntry ? 0.22 : 0.05) +
        Math.min(0.2, openingEnergy * 0.24) +
        (isNearMarker(sc.time, phraseList) ? 0.14 : 0) -
        (isSilentStart ? 0.3 : isQuietIntro ? 0.12 : 0);

      const stats = getWindowEnergyStats(music, sc.time, ec.time);
      const beatsInside = music.beatTimestamps.filter(
        (b) => b >= sc.time && b <= ec.time
      );
      const beatCoverage = Math.min(
        1,
        beatsInside.length / Math.max(4, dur / Math.max(0.35, music.beatIntervalSec || 0.5))
      );

      const progressionScore =
        stats.mean * 0.38 +
        Math.min(1, stats.variance * 1.45) * 0.36 +
        beatCoverage * 0.26;

      const energyRightBeforeEnd = getEnergyAt(music, Math.max(0, ec.time - 0.45));
      const energyJustAfterEnd =
        ec.time < origDur - 0.3 ? getEnergyAt(music, ec.time + 0.35) : 0;
      const isEnergyDrop =
        ec.anchor === 'track_end' ||
        energyJustAfterEnd <= energyRightBeforeEnd - 0.05 ||
        energyRightBeforeEnd < 0.42;
      const isAbruptPeakChop =
        ec.anchor !== 'track_end' &&
        energyRightBeforeEnd > 0.72 &&
        energyJustAfterEnd > 0.68 &&
        !isNearMarker(ec.time, phraseList, 0.22);

      const endScore =
        ec.priority * 0.55 +
        (isEnergyDrop ? 0.22 : 0.05) +
        (isNearMarker(ec.time, phraseList) ? 0.18 : 0) -
        (isAbruptPeakChop ? 0.32 : 0);

      const targetCloseness =
        1 -
        Math.min(
          1,
          Math.abs(dur - range.target) / Math.max(1, range.maxAllowed - range.minAllowed)
        );

      const wholeTrackBonus =
        origDur <= range.maxAllowed && sc.time === 0 && ec.time === origDur ? 0.12 : 0;

      const totalScore =
        startScore * 0.28 +
        progressionScore * 0.35 +
        endScore * 0.31 +
        targetCloseness * 0.06 +
        wholeTrackBonus;

      allScored.push({ sc, ec, dur, totalScore, endScore });
    }
  }

  const buildRegionFromCandidate = (cand: ScoredCandidate): MusicTrimRegion => {
    const finalStart = Number(cand.sc.time.toFixed(3));
    const finalEnd = Number(cand.ec.time.toFixed(3));
    const selectedDur = Number((finalEnd - finalStart).toFixed(3));

    const warnings: string[] = [...music.warnings];
    if (cand.endScore < 0.44 && cand.ec.anchor !== 'track_end') {
      warnings.push(
        'Không tìm thấy điểm kết thúc phrase lý tưởng trong khoảng thời lượng này; hệ thống đã chọn điểm dừng gần nhịp Bar/Strong Beat tự nhiên nhất.'
      );
    }
    const innerTempos = music.tempoChanges.filter(
      (tc) => tc.time > finalStart + 0.5 && tc.time < finalEnd - 0.5
    );
    if (innerTempos.length > 0) {
      warnings.push(
        `Đoạn nhạc được chọn có ${innerTempos.length} thay đổi nhịp độ (Tempo Change) — các điểm cắt sẽ tự thích ứng theo nhịp thực tế.`
      );
    }

    return {
      originalDuration: origDur,
      targetPreset: preset,
      targetDuration: range.target,
      musicStart: finalStart,
      musicEnd: finalEnd,
      selectedDuration: selectedDur,
      autoRecommendedStart: finalStart,
      autoRecommendedEnd: finalEnd,
      qualityScore: Number(Math.max(0, Math.min(1, cand.totalScore)).toFixed(3)),
      startAnchorType: cand.sc.anchor as MusicTrimRegion['startAnchorType'],
      endAnchorType: cand.ec.anchor as MusicTrimRegion['endAnchorType'],
      isManualOverride: false,
      warnings,
    };
  };

  if (allScored.length === 0) {
    const startT = startList[0]?.time ?? 0;
    const endT = Number(Math.min(origDur, startT + range.target).toFixed(3));
    return buildRegionFromCandidate({
      sc: { time: startT, anchor: startList[0]?.anchor ?? 'adaptive', priority: 0.4 },
      ec: { time: endT, anchor: 'adaptive', priority: 0.3 },
      dur: endT - startT,
      totalScore: 0.45,
      endScore: 0.25,
    });
  }

  allScored.sort((a, b) => b.totalScore - a.totalScore);
  const peakScore = allScored[0].totalScore;
  // Pick the earliest high-quality candidate (within 10% of peak score) instead of defaulting to the track end
  const strongEarly = [...allScored]
    .filter((c) => c.totalScore >= peakScore - 0.1)
    .sort((a, b) => a.sc.time - b.sc.time);
  return buildRegionFromCandidate(strongEarly[0] ?? allScored[0]);
}

/**
 * Returns chronologically ordered distinct high-quality candidate segments across the full song
 * so the user can step sequentially through Intro / Verse / Chorus / Bridge / Outro instead of
 * being stuck on a single end-of-track segment.
 */
export function findSmartMusicTrimCandidates(
  music: MusicAnalysisResult,
  preset: MusicDurationPreset,
  customTargetSec = 30
): MusicTrimRegion[] {
  const origDur = Number(music.duration.toFixed(3));
  const feasibility = evaluateDurationFeasibility(origDur, preset, customTargetSec);
  if (!feasibility.feasible) return [];

  if (preset === 'full') {
    return [findBestSmartMusicTrim(music, 'full', customTargetSec)];
  }

  const range = feasibility.range;
  const effectiveMax = Math.min(origDur, range.maxAllowed);
  const effectiveMin = Math.min(effectiveMax, range.minAllowed);

  const phraseList = music.phraseBoundaries || [];
  interface BoundaryPoint {
    time: number;
    anchor: MusicTrimRegion['startAnchorType'] | MusicTrimRegion['endAnchorType'];
    priority: number;
  }

  const startCandidatesMap = new Map<number, BoundaryPoint>();
  const addStart = (
    t: number,
    anchor: MusicTrimRegion['startAnchorType'],
    priority: number
  ) => {
    const safeT = Number(Math.max(0, Math.min(origDur - effectiveMin, t)).toFixed(3));
    if (origDur - safeT + 0.02 < effectiveMin) return;
    const bucket = Math.round(safeT * 10);
    const prev = startCandidatesMap.get(bucket);
    if (!prev || priority > prev.priority) {
      startCandidatesMap.set(bucket, { time: safeT, anchor, priority });
    }
  };

  addStart(0, 'phrase_start', 0.85);
  for (const p of phraseList) addStart(p, 'phrase_start', 0.96);
  for (const r of music.highEnergyRegions) addStart(r.start, 'energy_rise', 0.9);
  for (const b of music.barPositions) addStart(b, 'bar', 0.82);
  for (const sb of music.strongBeats) addStart(sb, 'strong_beat', 0.65);

  const endCandidatesMap = new Map<number, BoundaryPoint>();
  const addEnd = (
    t: number,
    anchor: MusicTrimRegion['endAnchorType'],
    priority: number
  ) => {
    const safeT = Number(Math.max(effectiveMin, Math.min(origDur, t)).toFixed(3));
    if (safeT + 0.02 < effectiveMin) return;
    const bucket = Math.round(safeT * 10);
    const prev = endCandidatesMap.get(bucket);
    if (!prev || priority > prev.priority) {
      endCandidatesMap.set(bucket, { time: safeT, anchor, priority });
    }
  };

  addEnd(origDur, 'track_end', 0.84);
  for (const p of phraseList) addEnd(p, 'phrase_end', 0.96);
  for (const r of music.highEnergyRegions) addEnd(r.end, 'energy_resolve', 0.92);
  for (const r of music.lowEnergyRegions) addEnd(r.start, 'energy_resolve', 0.88);
  for (const b of music.barPositions) addEnd(b, 'bar', 0.85);
  for (const sb of music.strongBeats) addEnd(sb, 'strong_beat', 0.66);

  const startList = Array.from(startCandidatesMap.values()).sort((a, b) => a.time - b.time);
  const endList = Array.from(endCandidatesMap.values()).sort((a, b) => a.time - b.time);

  // Split available start span into time zones across the track so every section is fairly represented
  const maxStart = Math.max(0, origDur - effectiveMin);
  const zoneCount = Math.max(1, Math.min(7, Math.floor(maxStart / Math.max(5, effectiveMin * 0.42)) + 1));
  const minSpacing = Math.max(4, effectiveMin * 0.42);

  interface CandEval {
    start: BoundaryPoint;
    end: BoundaryPoint;
    score: number;
    endScore: number;
  }

  const allCands: CandEval[] = [];
  for (const sc of startList) {
    for (const ec of endList) {
      const dur = ec.time - sc.time;
      if (dur + 0.02 < effectiveMin || dur - 0.02 > effectiveMax) continue;

      const openingEnergy = getWindowEnergyStats(
        music,
        sc.time,
        Math.min(origDur, sc.time + 2.5)
      ).mean;
      const energyBeforeStart = sc.time > 0.4 ? getEnergyAt(music, sc.time - 0.35) : openingEnergy;
      const energyAfterStart = getEnergyAt(music, Math.min(origDur, sc.time + 1.2));
      const isRisingEntry = energyAfterStart >= energyBeforeStart + 0.08;
      const isSilentStart = openingEnergy < 0.08;

      const startScore =
        sc.priority * 0.45 +
        (isRisingEntry ? 0.22 : 0.05) +
        Math.min(0.2, openingEnergy * 0.24) +
        (isNearMarker(sc.time, phraseList) ? 0.14 : 0) -
        (isSilentStart ? 0.28 : 0);

      const stats = getWindowEnergyStats(music, sc.time, ec.time);
      const beatsInside = music.beatTimestamps.filter((b) => b >= sc.time && b <= ec.time);
      const beatCoverage = Math.min(
        1,
        beatsInside.length / Math.max(4, dur / Math.max(0.35, music.beatIntervalSec || 0.5))
      );
      const progressionScore =
        stats.mean * 0.38 + Math.min(1, stats.variance * 1.45) * 0.36 + beatCoverage * 0.26;

      const energyRightBeforeEnd = getEnergyAt(music, Math.max(0, ec.time - 0.45));
      const energyJustAfterEnd =
        ec.time < origDur - 0.3 ? getEnergyAt(music, ec.time + 0.35) : 0;
      const isEnergyDrop =
        ec.anchor === 'track_end' ||
        energyJustAfterEnd <= energyRightBeforeEnd - 0.05 ||
        energyRightBeforeEnd < 0.42;
      const isAbruptPeakChop =
        ec.anchor !== 'track_end' &&
        energyRightBeforeEnd > 0.72 &&
        energyJustAfterEnd > 0.68 &&
        !isNearMarker(ec.time, phraseList, 0.22);

      const endScore =
        ec.priority * 0.55 +
        (isEnergyDrop ? 0.22 : 0.05) +
        (isNearMarker(ec.time, phraseList) ? 0.18 : 0) -
        (isAbruptPeakChop ? 0.32 : 0);

      const targetCloseness =
        1 -
        Math.min(
          1,
          Math.abs(dur - range.target) / Math.max(1, range.maxAllowed - range.minAllowed)
        );

      const score =
        startScore * 0.28 + progressionScore * 0.35 + endScore * 0.31 + targetCloseness * 0.06;

      allCands.push({ start: sc, end: ec, score, endScore });
    }
  }

  if (allCands.length === 0) {
    return [findBestSmartMusicTrim(music, preset, customTargetSec)];
  }

  // Pick best candidate in each time zone first, then greedily add top remaining spaced candidates
  const picked: CandEval[] = [];
  if (zoneCount > 1 && maxStart > 2) {
    const zoneWidth = maxStart / zoneCount;
    for (let z = 0; z < zoneCount; z++) {
      const zMin = z * zoneWidth;
      const zMax = z === zoneCount - 1 ? maxStart + 0.01 : (z + 1) * zoneWidth;
      const inZone = allCands
        .filter((c) => c.start.time >= zMin && c.start.time < zMax)
        .sort((a, b) => b.score - a.score);
      if (inZone[0] && !picked.some((p) => Math.abs(p.start.time - inZone[0].start.time) < minSpacing)) {
        picked.push(inZone[0]);
      }
    }
  }

  allCands.sort((a, b) => b.score - a.score);
  for (const c of allCands) {
    if (picked.length >= 8) break;
    if (!picked.some((p) => Math.abs(p.start.time - c.start.time) < minSpacing)) {
      picked.push(c);
    }
  }

  // Sort strictly chronologically (start -> middle -> end) so user steps sequentially across the song
  picked.sort((a, b) => a.start.time - b.start.time);

  return picked.map((c) => {
    const finalStart = Number(c.start.time.toFixed(3));
    const finalEnd = Number(c.end.time.toFixed(3));
    const selectedDur = Number((finalEnd - finalStart).toFixed(3));
    const warnings: string[] = [...music.warnings];
    if (c.endScore < 0.44 && c.end.anchor !== 'track_end') {
      warnings.push(
        'Không tìm thấy điểm kết thúc phrase lý tưởng trong khoảng thời lượng này; hệ thống đã chọn điểm dừng gần nhịp Bar/Strong Beat tự nhiên nhất.'
      );
    }
    const innerTempos = music.tempoChanges.filter(
      (tc) => tc.time > finalStart + 0.5 && tc.time < finalEnd - 0.5
    );
    if (innerTempos.length > 0) {
      warnings.push(
        `Đoạn nhạc được chọn có ${innerTempos.length} thay đổi nhịp độ (Tempo Change).`
      );
    }
    return {
      originalDuration: origDur,
      targetPreset: preset,
      targetDuration: range.target,
      musicStart: finalStart,
      musicEnd: finalEnd,
      selectedDuration: selectedDur,
      autoRecommendedStart: finalStart,
      autoRecommendedEnd: finalEnd,
      qualityScore: Number(Math.max(0, Math.min(1, c.score)).toFixed(3)),
      startAnchorType: c.start.anchor as MusicTrimRegion['startAnchorType'],
      endAnchorType: c.end.anchor as MusicTrimRegion['endAnchorType'],
      isManualOverride: false,
      warnings,
    };
  });
}

export function validateManualMusicTrim(
  music: MusicAnalysisResult,
  trimStartSec: number,
  trimEndSec: number,
  preset: MusicDurationPreset,
  customTargetSec = 30,
  autoBase?: { start: number; end: number; qualityScore: number }
): MusicTrimRegion {
  const origDur = Number(music.duration.toFixed(3));
  const minPractical = 4;
  const clampedStart = Number(
    Math.max(0, Math.min(Math.max(0, origDur - minPractical), trimStartSec)).toFixed(3)
  );
  const clampedEnd = Number(
    Math.max(
      Math.min(origDur, clampedStart + minPractical),
      Math.min(origDur, trimEndSec)
    ).toFixed(3)
  );
  const selectedDuration = Number((clampedEnd - clampedStart).toFixed(3));
  const range = getPresetDurationRange(preset, customTargetSec, origDur);

  const warnings: string[] = [];
  if (
    preset !== 'full' &&
    (selectedDuration < range.minAllowed - 0.05 || selectedDuration > range.maxAllowed + 0.05)
  ) {
    warnings.push(
      `Thời lượng chỉnh tay (${selectedDuration.toFixed(
        1
      )}s) nằm ngoài khoảng đề xuất ±5s (${range.minAllowed}–${range.maxAllowed}s).`
    );
  }

  const phraseOrBar = [...(music.phraseBoundaries || []), ...music.barPositions];
  const startOnPhrase = isNearMarker(clampedStart, phraseOrBar, 0.25) || clampedStart <= 0.1;
  const endOnPhrase =
    isNearMarker(clampedEnd, phraseOrBar, 0.25) || clampedEnd >= origDur - 0.15;

  if (!startOnPhrase && !isNearMarker(clampedStart, music.strongBeats, 0.2)) {
    warnings.push(
      'Điểm bắt đầu thủ công đang nằm giữa một musical phrase (không trùng đầu nhịp/phrase).'
    );
  }
  if (!endOnPhrase && !isNearMarker(clampedEnd, music.strongBeats, 0.2)) {
    warnings.push(
      'Điểm kết thúc thủ công đang cắt giữa phrase — hệ thống giữ nguyên vùng chọn của bạn.'
    );
  }

  return {
    originalDuration: origDur,
    targetPreset: preset,
    targetDuration: range.target,
    musicStart: clampedStart,
    musicEnd: clampedEnd,
    selectedDuration,
    autoRecommendedStart: autoBase?.start ?? clampedStart,
    autoRecommendedEnd: autoBase?.end ?? clampedEnd,
    qualityScore: autoBase?.qualityScore ?? 0.65,
    startAnchorType: startOnPhrase ? 'phrase_start' : 'adaptive',
    endAnchorType: clampedEnd >= origDur - 0.15 ? 'track_end' : endOnPhrase ? 'phrase_end' : 'adaptive',
    isManualOverride: true,
    warnings,
  };
}

/**
 * Projects full-track MusicAnalysisResult strictly onto [trim.musicStart, trim.musicEnd]
 * shifted to 0 .. trim.selectedDuration. Beats outside the trimmed window are excluded.
 */
export function sliceMusicAnalysisToTrim(
  music: MusicAnalysisResult,
  trim: MusicTrimRegion
): MusicAnalysisResult {
  const start = Math.max(0, trim.musicStart);
  const end = Math.min(music.duration, trim.musicEnd);
  const dur = Math.max(0.5, Number((end - start).toFixed(6)));

  const shiftTimestamps = (arr: number[]) =>
    arr
      .filter((t) => t >= start - 0.015 && t <= end + 0.015)
      .map((t) => Number(Math.max(0, Math.min(dur, t - start)).toFixed(3)));

  const shiftRegions = (regs: MusicAnalysisResult['highEnergyRegions']) =>
    regs
      .map((r) => ({
        start: Number(Math.max(0, r.start - start).toFixed(3)),
        end: Number(Math.min(dur, r.end - start).toFixed(3)),
        avgEnergy: r.avgEnergy,
      }))
      .filter((r) => r.end - r.start >= 0.4);

  const hop = Math.max(0.05, music.energyHopSec || 0.25);
  const i0 = Math.max(0, Math.floor(start / hop));
  const i1 = Math.min(music.energyCurve.length, Math.ceil(end / hop));
  const slicedEnergy = music.energyCurve.slice(i0, Math.max(i0 + 1, i1));

  const shiftedBeats = shiftTimestamps(music.beatTimestamps);
  const shiftedStrong = shiftTimestamps(music.strongBeats);
  const shiftedBars = shiftTimestamps(music.barPositions);
  const shiftedPhrases = shiftTimestamps(music.phraseBoundaries || []);

  // Recompute effective BPM if there are multiple beats inside trimmed slice
  let effectiveBeatInterval = music.beatIntervalSec;
  if (shiftedBeats.length >= 4) {
    const diffs: number[] = [];
    for (let i = 1; i < shiftedBeats.length; i++) {
      const d = shiftedBeats[i] - shiftedBeats[i - 1];
      if (d >= 0.28 && d <= 1.2) diffs.push(d);
    }
    if (diffs.length >= 3) {
      diffs.sort((a, b) => a - b);
      effectiveBeatInterval = Number(diffs[Math.floor(diffs.length / 2)].toFixed(4));
    }
  }
  const effectiveBpm = Math.round(60 / Math.max(0.28, effectiveBeatInterval));

  const shiftedTempos = music.tempoChanges
    .filter((tc) => tc.time > start + 0.25 && tc.time < end - 0.25)
    .map((tc) => ({
      ...tc,
      time: Number((tc.time - start).toFixed(3)),
    }));

  return {
    ...music,
    duration: dur,
    bpm: effectiveBpm,
    beatIntervalSec: effectiveBeatInterval,
    beatTimestamps: shiftedBeats,
    strongBeats: shiftedStrong,
    barPositions: shiftedBars,
    phraseBoundaries: shiftedPhrases,
    energyCurve: slicedEnergy,
    highEnergyRegions: shiftRegions(music.highEnergyRegions),
    lowEnergyRegions: shiftRegions(music.lowEnergyRegions),
    tempoChanges: shiftedTempos,
    warnings: Array.from(new Set([...music.warnings, ...trim.warnings])),
  };
}
