import {
  RhythmConfig,
  RippleBehavior,
  TemplateComponent,
  VideoTemplateDefinition,
} from '../types/template';
import { roundTime } from '../utils/timecode';

export interface DurationChangeOptions {
  sourceDuration?: number;
  ignoreMinMax?: boolean;
}

export interface DurationChangeImpact {
  targetId: string;
  oldDuration: number;
  requestedDuration: number;
  effectiveDuration: number;
  delta: number;
  behavior: RippleBehavior;
  clampedByMinMax: boolean;
  clampedBySource: boolean;
  maxSourceDuration?: number;
  oldTotalDuration: number;
  newTotalDuration: number;
  shiftedCount: number;
  shiftedNames: string[];
  stretchedCount: number;
  stretchedNames: string[];
  overlappingCount: number;
  overlappingNames: string[];
  syncedSpanNames: string[];
  error?: string;
  warning?: string;
}

export function generateBeatMarkersFromBpm(
  bpm: number,
  totalDuration: number,
  offsetSec = 0
): number[] {
  const safeBpm = Math.max(40, Math.min(220, bpm || 120));
  const interval = 60 / safeBpm;
  const markers: number[] = [];
  for (let t = Math.max(0, offsetSec); t <= totalDuration + 0.01; t += interval) {
    markers.push(roundTime(t));
  }
  return markers;
}

export function snapTimeToBeatMarkers(
  timeSec: number,
  beatMarkers: number[],
  toleranceSec = 0.22
): { snappedTime: number; didSnap: boolean } {
  if (!beatMarkers || beatMarkers.length === 0) {
    return { snappedTime: roundTime(timeSec), didSnap: false };
  }
  let closest = timeSec;
  let minDiff = toleranceSec;
  for (const m of beatMarkers) {
    const diff = Math.abs(m - timeSec);
    if (diff <= minDiff) {
      minDiff = diff;
      closest = m;
    }
  }
  return {
    snappedTime: roundTime(closest),
    didSnap: closest !== timeSec,
  };
}

export function computeTemplateTotalDuration(components: TemplateComponent[]): number {
  const end = components.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0);
  return Math.max(0.5, roundTime(end));
}

/**
 * Keeps template-level metadata (totalDuration, introOutro durations, replaceableRules bounds)
 * synchronized with the current component array after any timeline or inspector edit.
 */
export function syncTemplateMetadataWithComponents(
  tpl: VideoTemplateDefinition
): VideoTemplateDefinition {
  const introComp = tpl.components.find((c) => c.kind === 'intro');
  const outroComp = tpl.components.find((c) => c.kind === 'outro');

  const syncedComponents = tpl.components.map((c) => {
    if (c.replaceableRules) {
      const nextRuleMin = Math.min(c.replaceableRules.minDuration, c.duration);
      const nextRuleMax = Math.max(c.replaceableRules.maxDuration, c.duration);
      if (
        nextRuleMin !== c.replaceableRules.minDuration ||
        nextRuleMax !== c.replaceableRules.maxDuration
      ) {
        return {
          ...c,
          replaceableRules: {
            ...c.replaceableRules,
            minDuration: roundTime(Math.max(0.3, nextRuleMin)),
            maxDuration: roundTime(nextRuleMax),
          },
        };
      }
    }
    return c;
  });

  const totalDuration = computeTemplateTotalDuration(syncedComponents);

  return {
    ...tpl,
    components: syncedComponents,
    totalDuration,
    introOutro: {
      ...tpl.introOutro,
      introDuration: introComp ? introComp.duration : tpl.introOutro.introDuration,
      outroDuration: outroComp ? outroComp.duration : tpl.introOutro.outroDuration,
    },
    updatedAt: Date.now(),
  };
}

function findOverlappingSameTrackClips(
  components: TemplateComponent[],
  targetId: string
): TemplateComponent[] {
  const target = components.find((c) => c.id === targetId);
  if (!target) return [];
  const tStart = target.startTime;
  const tEnd = target.startTime + target.duration;
  return components.filter((c) => {
    if (c.id === targetId || c.trackId !== target.trackId) return false;
    const cStart = c.startTime;
    const cEnd = c.startTime + c.duration;
    return Math.min(tEnd, cEnd) - Math.max(tStart, cStart) > 0.05;
  });
}

function runDurationComputation(
  components: TemplateComponent[],
  targetId: string,
  requestedDuration: number,
  rhythm: RhythmConfig,
  options?: DurationChangeOptions
): {
  components: TemplateComponent[];
  impact: DurationChangeImpact;
} {
  const oldTotalDuration = computeTemplateTotalDuration(components);
  const target = components.find((c) => c.id === targetId);
  const fallbackImpact: DurationChangeImpact = {
    targetId,
    oldDuration: 0,
    requestedDuration,
    effectiveDuration: requestedDuration,
    delta: 0,
    behavior: rhythm.rippleBehavior,
    clampedByMinMax: false,
    clampedBySource: false,
    oldTotalDuration,
    newTotalDuration: oldTotalDuration,
    shiftedCount: 0,
    shiftedNames: [],
    stretchedCount: 0,
    stretchedNames: [],
    overlappingCount: 0,
    overlappingNames: [],
    syncedSpanNames: [],
  };
  if (!target) {
    return { components, impact: fallbackImpact };
  }

  const speed = Math.max(0.25, target.speed ?? 1);
  const inPoint = Math.max(0, target.inPoint ?? 0);
  const maxSourceDuration =
    options?.sourceDuration && options.sourceDuration > 0
      ? roundTime(Math.max(0.3, (options.sourceDuration - inPoint) / speed))
      : undefined;

  const minD = options?.ignoreMinMax ? 0.3 : Math.max(0.3, target.minDuration ?? 0.3);
  const maxD = options?.ignoreMinMax ? 600 : Math.max(minD, target.maxDuration ?? 600);

  const sanitizedReq = Number.isFinite(requestedDuration)
    ? Math.max(0.3, requestedDuration)
    : target.duration;

  let clampedDuration = roundTime(Math.max(minD, Math.min(maxD, sanitizedReq)));
  const clampedByMinMax = !options?.ignoreMinMax && Math.abs(clampedDuration - roundTime(sanitizedReq)) > 0.01;

  // Enforce source duration cap only for non-looping fixed audio/video clips when requested
  const isLoopingAudio = target.kind === 'audio' && (target.audioConfig?.loop || target.audioConfig?.useAmbientPreset);
  const canExceedSource =
    target.kind === 'video_slot' ||
    target.kind === 'image_slot' ||
    target.kind === 'text' ||
    target.kind === 'overlay' ||
    target.kind === 'effect' ||
    isLoopingAudio;

  let clampedBySource = false;
  if (!canExceedSource && maxSourceDuration !== undefined && clampedDuration > maxSourceDuration + 0.01) {
    clampedDuration = roundTime(Math.max(minD, maxSourceDuration));
    clampedBySource = true;
  }

  const delta = roundTime(clampedDuration - target.duration);
  const behavior: RippleBehavior =
    rhythm.timingMode === 'fixed' && rhythm.rippleBehavior === 'disallow'
      ? 'disallow'
      : rhythm.rippleBehavior;

  const baseImpact: DurationChangeImpact = {
    targetId,
    oldDuration: target.duration,
    requestedDuration: roundTime(sanitizedReq),
    effectiveDuration: clampedDuration,
    delta,
    behavior,
    clampedByMinMax,
    clampedBySource,
    maxSourceDuration,
    oldTotalDuration,
    newTotalDuration: oldTotalDuration,
    shiftedCount: 0,
    shiftedNames: [],
    stretchedCount: 0,
    stretchedNames: [],
    overlappingCount: 0,
    overlappingNames: [],
    syncedSpanNames: [],
  };

  if (behavior === 'disallow') {
    const error =
      'Chế độ Fixed Timing (Disallow) đang khóa thời lượng. Chuyển hành vi sang Shift / Keep / Stretch để chỉnh độ dài.';
    return {
      components,
      impact: { ...baseImpact, effectiveDuration: target.duration, delta: 0, error },
    };
  }

  if (Math.abs(delta) < 0.01) {
    return { components, impact: baseImpact };
  }

  const patchTarget = (c: TemplateComponent): TemplateComponent => {
    const nextIn = Math.max(0, c.inPoint ?? 0);
    const nextOutRaw = roundTime(nextIn + clampedDuration * (c.speed ?? 1));
    const nextOut =
      options?.sourceDuration && options.sourceDuration > 0
        ? Math.min(options.sourceDuration, nextOutRaw)
        : nextOutRaw;

    return {
      ...c,
      duration: clampedDuration,
      ...(c.inPoint !== undefined || c.outPoint !== undefined ? { outPoint: nextOut } : {}),
      ...(c.minDuration !== undefined && clampedDuration < c.minDuration
        ? { minDuration: clampedDuration }
        : {}),
      ...(c.maxDuration !== undefined && clampedDuration > c.maxDuration
        ? { maxDuration: clampedDuration }
        : {}),
      ...(c.replaceableRules
        ? {
            replaceableRules: {
              ...c.replaceableRules,
              minDuration: roundTime(Math.min(c.replaceableRules.minDuration, clampedDuration)),
              maxDuration: roundTime(Math.max(c.replaceableRules.maxDuration, clampedDuration)),
            },
          }
        : {}),
    };
  };

  const warnings: string[] = [];
  if (clampedByMinMax) {
    warnings.push(
      `Giá trị ${sanitizedReq.toFixed(1)}s vượt giới hạn Min/Max (${minD.toFixed(1)}s – ${maxD.toFixed(1)}s), đã tự điều chỉnh về ${clampedDuration.toFixed(1)}s.`
    );
  }
  if (clampedBySource && maxSourceDuration !== undefined) {
    warnings.push(
      `Clip bị giới hạn tối đa ${maxSourceDuration.toFixed(1)}s theo độ dài tệp gốc (In ${inPoint.toFixed(1)}s, ${speed}x).`
    );
  } else if (
    maxSourceDuration !== undefined &&
    clampedDuration > maxSourceDuration + 0.05 &&
    (target.kind === 'video_slot' || target.kind === 'intro' || target.kind === 'outro')
  ) {
    warnings.push(
      `Thời lượng ${clampedDuration.toFixed(1)}s dài hơn tệp mặc định (${maxSourceDuration.toFixed(1)}s) — khi phát sẽ lặp lại hoặc dùng clip thay thế dài hơn.`
    );
  }

  if (behavior === 'keep') {
    const nextComponents = components.map((c) => (c.id === targetId ? patchTarget(c) : c));
    const overlapping = findOverlappingSameTrackClips(nextComponents, targetId);
    const newTotalDuration = computeTemplateTotalDuration(nextComponents);
    if (overlapping.length > 0) {
      warnings.push(
        `Chế độ Keep: sẽ chồng lấn ${overlapping.length} đoạn cùng track (${overlapping.map((o) => o.name).join(', ')}).`
      );
    }
    return {
      components: nextComponents,
      impact: {
        ...baseImpact,
        newTotalDuration,
        overlappingCount: overlapping.length,
        overlappingNames: overlapping.map((o) => o.name),
        warning: warnings.length > 0 ? warnings.join(' ') : undefined,
      },
    };
  }

  if (behavior === 'shift') {
    const targetOldEnd = roundTime(target.startTime + target.duration);
    const nonOutroVideoEnds = components
      .filter(
        (c) =>
          (c.trackId === 'track_video' || c.kind === 'video_slot' || c.kind === 'image_slot' || c.kind === 'intro') &&
          c.kind !== 'outro'
      )
      .map((c) => c.startTime + c.duration);
    const oldBodyEnd =
      nonOutroVideoEnds.length > 0 ? roundTime(Math.max(...nonOutroVideoEnds)) : oldTotalDuration;

    const shiftedNames: string[] = [];
    const syncedSpanNames: string[] = [];

    const nextComponents = components.map((c) => {
      if (c.id === targetId) {
        return patchTarget(c);
      }

      // 1. Full-span BGM audio clip stretching from timeline start to oldTotalDuration
      const cEnd = roundTime(c.startTime + c.duration);
      const isFullSpanBgm =
        c.kind === 'audio' &&
        c.startTime <= 0.15 &&
        Math.abs(cEnd - oldTotalDuration) <= 0.4;

      if (isFullSpanBgm) {
        const nextDur = Math.max(0.5, roundTime(c.duration + delta));
        syncedSpanNames.push(c.name);
        return {
          ...c,
          duration: nextDur,
          ...(c.audioConfig?.useAmbientPreset || c.audioConfig?.loop
            ? { outPoint: nextDur }
            : {}),
        };
      }

      // 2. Full-span locked watermark / brand badge ending at bodyEnd or oldTotalDuration
      const spansToBodyEnd =
        target.kind !== 'outro' && Math.abs(cEnd - oldBodyEnd) <= 0.35;
      const spansToTotalEnd = Math.abs(cEnd - oldTotalDuration) <= 0.35;
      const isFullBodyLockedSpan =
        c.locked &&
        (c.kind === 'overlay' || c.kind === 'text' || c.kind === 'effect') &&
        c.startTime < targetOldEnd - 0.05 &&
        (spansToBodyEnd || spansToTotalEnd);

      if (isFullBodyLockedSpan) {
        const nextDur = Math.max(0.5, roundTime(c.duration + delta));
        syncedSpanNames.push(c.name);
        return {
          ...c,
          duration: nextDur,
        };
      }

      // 3. Subsequent clips (including video/image slots, captions, outro, post-slot overlays & outro SFX)
      if (c.startTime >= targetOldEnd - 0.05) {
        shiftedNames.push(c.name);
        return {
          ...c,
          startTime: Math.max(0, roundTime(c.startTime + delta)),
        };
      }

      return c;
    });

    const newTotalDuration = computeTemplateTotalDuration(nextComponents);
    return {
      components: nextComponents,
      impact: {
        ...baseImpact,
        newTotalDuration,
        shiftedCount: shiftedNames.length,
        shiftedNames,
        syncedSpanNames,
        warning: warnings.length > 0 ? warnings.join(' ') : undefined,
      },
    };
  }

  // 'stretch': keep total end position fixed by absorbing delta across following unlocked clips on the same track
  const targetOldEnd = roundTime(target.startTime + target.duration);
  const sameTrackAfter = components
    .filter(
      (c) =>
        c.id !== targetId &&
        c.trackId === target.trackId &&
        c.startTime >= targetOldEnd - 0.05 &&
        !c.locked
    )
    .sort((a, b) => a.startTime - b.startTime);

  if (sameTrackAfter.length === 0) {
    const nextComponents = components.map((c) => {
      if (c.id === targetId) return patchTarget(c);
      const cEnd = roundTime(c.startTime + c.duration);
      if (
        c.kind === 'audio' &&
        c.startTime <= 0.15 &&
        Math.abs(cEnd - oldTotalDuration) <= 0.4
      ) {
        const nextDur = Math.max(0.5, roundTime(c.duration + delta));
        return { ...c, duration: nextDur };
      }
      if (c.startTime >= targetOldEnd - 0.05 && c.kind !== 'audio') {
        return { ...c, startTime: Math.max(0, roundTime(c.startTime + delta)) };
      }
      return c;
    });
    const newTotalDuration = computeTemplateTotalDuration(nextComponents);
    return {
      components: nextComponents,
      impact: {
        ...baseImpact,
        newTotalDuration,
        warning: [
          ...warnings,
          'Không có đoạn mở khóa phía sau cùng track để co giãn bù trừ — chỉ cập nhật đoạn này.',
        ]
          .filter(Boolean)
          .join(' '),
      },
    };
  }

  const sumFollowing = sameTrackAfter.reduce((acc, c) => acc + c.duration, 0);
  const nextFollowingTotal = sumFollowing - delta;
  if (nextFollowingTotal < sameTrackAfter.length * 0.4) {
    const maxAllowedDelta = roundTime(sumFollowing - sameTrackAfter.length * 0.4);
    const maxPossibleDur = roundTime(target.duration + maxAllowedDelta);
    const error = `Không đủ khoảng thời lượng ở ${sameTrackAfter.length} đoạn sau để co giãn (Stretch) giữ nguyên tổng ${oldTotalDuration.toFixed(1)}s. Tối đa có thể đặt: ${maxPossibleDur.toFixed(1)}s.`;
    return {
      components,
      impact: {
        ...baseImpact,
        effectiveDuration: target.duration,
        delta: 0,
        error,
      },
    };
  }

  const scaleRatio = nextFollowingTotal / sumFollowing;
  let cursor = roundTime(target.startTime + clampedDuration);
  const adjustedMap = new Map<string, { startTime: number; duration: number }>();

  sameTrackAfter.forEach((fc, idx) => {
    const isLast = idx === sameTrackAfter.length - 1;
    const rawTargetEnd = roundTime(sameTrackAfter[sameTrackAfter.length - 1].startTime + sameTrackAfter[sameTrackAfter.length - 1].duration);
    const newDur = isLast
      ? roundTime(Math.max(0.4, rawTargetEnd - cursor))
      : roundTime(Math.max(0.4, fc.duration * scaleRatio));
    adjustedMap.set(fc.id, { startTime: cursor, duration: newDur });
    cursor = roundTime(cursor + newDur);
  });

  const nextComponents = components.map((c) => {
    if (c.id === targetId) return patchTarget(c);
    const adj = adjustedMap.get(c.id);
    if (!adj) return c;
    return {
      ...c,
      startTime: adj.startTime,
      duration: adj.duration,
      ...(c.replaceableRules
        ? {
            replaceableRules: {
              ...c.replaceableRules,
              minDuration: roundTime(Math.min(c.replaceableRules.minDuration, adj.duration)),
              maxDuration: roundTime(Math.max(c.replaceableRules.maxDuration, adj.duration)),
            },
          }
        : {}),
    };
  });

  const newTotalDuration = computeTemplateTotalDuration(nextComponents);
  return {
    components: nextComponents,
    impact: {
      ...baseImpact,
      newTotalDuration,
      stretchedCount: sameTrackAfter.length,
      stretchedNames: sameTrackAfter.map((c) => c.name),
      warning: warnings.length > 0 ? warnings.join(' ') : undefined,
    },
  };
}

/**
 * Inspects a proposed clip duration change before committing it, returning
 * exact ripple/stretch/overlap counts and total template duration prediction.
 */
export function inspectDurationChangeImpact(
  components: TemplateComponent[],
  targetId: string,
  requestedDuration: number,
  rhythm: RhythmConfig,
  options?: DurationChangeOptions
): DurationChangeImpact {
  return runDurationComputation(components, targetId, requestedDuration, rhythm, options).impact;
}

/**
 * Applies a duration change to a component on the template timeline according to RhythmConfig:
 * - 'disallow': rejects duration changes if fixed mode locks editing
 * - 'keep': updates target duration only, leaving subsequent clips stationary
 * - 'shift': shifts subsequent clips cleanly by delta and stretches/shrinks full-span BGM/watermark layers
 * - 'stretch': proportionally scales unlocked subsequent clips on same track to preserve total template duration
 */
export function applyClipDurationWithRhythm(
  components: TemplateComponent[],
  targetId: string,
  requestedDuration: number,
  rhythm: RhythmConfig,
  options?: DurationChangeOptions
): { components: TemplateComponent[]; error?: string; warning?: string; impact: DurationChangeImpact } {
  const { components: nextComponents, impact } = runDurationComputation(
    components,
    targetId,
    requestedDuration,
    rhythm,
    options
  );
  return {
    components: nextComponents,
    error: impact.error,
    warning: impact.warning,
    impact,
  };
}

/**
 * Aligns main video-track clip boundaries cleanly to nearest beat markers within tolerance.
 */
export function snapVideoCutsToBeats(
  components: TemplateComponent[],
  beatMarkers: number[]
): TemplateComponent[] {
  if (beatMarkers.length === 0) return components;
  const videoComps = components
    .filter((c) => c.trackId === 'track_video' && !c.locked)
    .sort((a, b) => a.startTime - b.startTime);

  if (videoComps.length === 0) return components;
  const updatedMap = new Map<string, TemplateComponent>();

  for (let i = 0; i < videoComps.length; i++) {
    const curr = { ...videoComps[i] };
    const endTime = curr.startTime + curr.duration;
    const { snappedTime, didSnap } = snapTimeToBeatMarkers(endTime, beatMarkers, 0.35);
    if (didSnap && snappedTime > curr.startTime + 0.5) {
      const oldEnd = curr.startTime + curr.duration;
      curr.duration = roundTime(snappedTime - curr.startTime);
      const shift = roundTime(snappedTime - oldEnd);
      updatedMap.set(curr.id, curr);
      if (i + 1 < videoComps.length) {
        videoComps[i + 1] = {
          ...videoComps[i + 1],
          startTime: roundTime(Math.max(0, videoComps[i + 1].startTime + shift)),
        };
      }
    } else {
      updatedMap.set(curr.id, curr);
    }
  }

  return components.map((c) => updatedMap.get(c.id) ?? c);
}
