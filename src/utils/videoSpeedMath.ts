import {
  MediaAsset,
  ProjectState,
  SlowMotionMode,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import { clamp, roundTime } from './timecode';

export const MIN_VIDEO_SPEED = 0.25;
export const MAX_VIDEO_SPEED = 4;

export function clampVideoSpeed(rawSpeed: number | undefined): number {
  if (rawSpeed === undefined || !Number.isFinite(rawSpeed)) return 1;
  return Math.round(clamp(rawSpeed, MIN_VIDEO_SPEED, MAX_VIDEO_SPEED) * 100) / 100;
}

/**
 * Normalizes a measured clip frame rate onto common video cadence standards when within tolerance,
 * avoiding hardcoded 30fps assumptions while staying safe when metadata is missing.
 */
export function normalizeSourceFps(rawFps?: number): number {
  if (typeof rawFps !== 'number' || !Number.isFinite(rawFps) || rawFps < 8 || rawFps > 240) {
    return 30;
  }
  const standardRates = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60, 96, 100, 120];
  for (const rate of standardRates) {
    if (Math.abs(rawFps - rate) <= 0.35) {
      return rate;
    }
  }
  return Math.round(rawFps * 100) / 100;
}

/**
 * Computes the dynamic target export FPS from a clip's actual source FPS and slow-motion speed:
 * - 50% speed (0.5x) on 30fps -> 60fps; on 24fps -> 48fps; on 25fps -> 50fps
 * - 25% speed (0.25x) on 30fps -> 120fps; on 24fps -> 96fps; on 25fps -> 100fps
 * - 60fps source at 50% keeps native 60fps ceiling (already 2x30 smooth)
 * - Standard mode or >=1x keeps base source cadence capped at [24..60]
 */
export function computeDynamicSlowMotionTargetFps(
  sourceFps: number | undefined,
  speed: number | undefined,
  mode: SlowMotionMode = 'optical_flow'
): number {
  const src = normalizeSourceFps(sourceFps);
  const effectiveSpeed = clampVideoSpeed(speed);

  if (effectiveSpeed >= 0.98 || mode === 'standard') {
    if (src <= 24.5) return 24;
    if (src >= 55) return 60;
    return Math.round(src);
  }

  // Native 60fps footage slowed to 50% still carries 30 real unique frames/sec cleanly
  if (src >= 55 && effectiveSpeed >= 0.45) {
    return 60;
  }

  const scaled = Math.round(src / effectiveSpeed);
  return Math.max(24, Math.min(120, scaled));
}

/**
 * Resolves the optimal export FPS across all clips in the project without hardcoding 30fps.
 */
export function resolveProjectExportFps(
  project: Pick<ProjectState, 'fps' | 'clips' | 'media' | 'tracks'>
): number {
  const hiddenTrackIds = new Set(
    project.tracks.filter((t) => t.visible === false).map((t) => t.id)
  );
  const mediaMap = new Map<string, MediaAsset>(
    project.media.map((m) => [m.id, m])
  );

  let maxDesiredFps = project.fps && Number.isFinite(project.fps) ? clamp(Math.round(project.fps), 24, 120) : 30;
  let foundOpticalFlowSlowMo = false;

  for (const clip of project.clips) {
    if (clip.type !== 'video' || hiddenTrackIds.has(clip.trackId)) continue;
    const speed = clampVideoSpeed(clip.speed);
    if (speed >= 0.98) continue;
    const mode: SlowMotionMode = clip.slowMotionMode ?? 'optical_flow';
    if (mode !== 'optical_flow') continue;

    const asset = clip.mediaId ? mediaMap.get(clip.mediaId) : undefined;
    const desired = computeDynamicSlowMotionTargetFps(asset?.fps, speed, mode);
    if (!foundOpticalFlowSlowMo || desired > maxDesiredFps) {
      maxDesiredFps = desired;
    }
    foundOpticalFlowSlowMo = true;
  }

  return clamp(Math.round(maxDesiredFps), 24, 120);
}

export interface SlowMotionDurationResult {
  speed: number;
  srcSpan: number;
  duration: number;
  outPoint: number;
}

/**
 * Computes timeline duration & outPoint when changing a video clip's playback speed
 * while keeping the trimmed source span (inPoint..outPoint) intact.
 */
export function calculateSlowMotionDuration(
  clip: Pick<VideoClip, 'duration' | 'inPoint' | 'outPoint' | 'speed'>,
  nextSpeed: number,
  maxSourceDuration?: number
): SlowMotionDurationResult {
  const prevSpeed = clampVideoSpeed(clip.speed);
  const targetSpeed = clampVideoSpeed(nextSpeed);

  const rawSpan =
    clip.outPoint > clip.inPoint + 0.05
      ? clip.outPoint - clip.inPoint
      : clip.duration * prevSpeed;

  const boundedSpan =
    maxSourceDuration !== undefined && Number.isFinite(maxSourceDuration) && maxSourceDuration > 0
      ? Math.min(rawSpan, Math.max(0.1, maxSourceDuration - clip.inPoint))
      : rawSpan;

  const srcSpan = roundTime(Math.max(0.1, boundedSpan));
  const outPoint = roundTime(clip.inPoint + srcSpan);
  const duration = roundTime(Math.max(0.25, srcSpan / targetSpeed));

  return {
    speed: targetSpeed,
    srcSpan,
    duration,
    outPoint,
  };
}

export interface ApplyVideoSpeedOptions {
  slowMotionMode?: SlowMotionMode;
  preserveMode?: boolean;
}

/**
 * Updates a video clip's speed + duration and ripples subsequent unlocked clips on the same track
 * so toggling slow motion (e.g. 1x -> 0.5x -> 0.25x -> 1x) never creates overlaps, stray gaps,
 * or shifts background audio / other tracks.
 */
export function applyVideoSpeedChangeToClips(
  clips: TimelineClip[],
  clipId: string,
  newSpeed: number,
  maxSourceDuration?: number,
  options?: ApplyVideoSpeedOptions
): TimelineClip[] {
  const target = clips.find((c): c is VideoClip => c.id === clipId && c.type === 'video');
  if (!target || target.locked) return clips;

  const oldDuration = target.duration;
  const oldEnd = roundTime(target.startTime + oldDuration);
  const calc = calculateSlowMotionDuration(target, newSpeed, maxSourceDuration);

  let effectiveDuration = calc.duration;
  let effectiveOutPoint = calc.outPoint;
  const rawDelta = roundTime(effectiveDuration - oldDuration);

  const sameTrackSubsequent = clips
    .filter(
      (c) =>
        c.trackId === target.trackId &&
        c.id !== target.id &&
        c.startTime >= oldEnd - 0.05
    )
    .sort((a, b) => a.startTime - b.startTime);

  const firstLocked = sameTrackSubsequent.find((c) => c.locked);
  const shiftMap = new Map<string, number>();

  if (!firstLocked) {
    for (const c of sameTrackSubsequent) {
      shiftMap.set(c.id, Math.max(0, roundTime(c.startTime + rawDelta)));
    }
  } else {
    const between = sameTrackSubsequent.filter(
      (c) => !c.locked && c.startTime < firstLocked.startTime
    );
    const tailEnd =
      between.length > 0
        ? between[between.length - 1].startTime + between[between.length - 1].duration
        : oldEnd;
    const availableGap = Math.max(0, roundTime(firstLocked.startTime - tailEnd));

    if (rawDelta > 0 && rawDelta > availableGap) {
      effectiveDuration = Math.max(0.25, roundTime(oldDuration + availableGap));
      effectiveOutPoint = roundTime(target.inPoint + effectiveDuration * calc.speed);
      const clampedShift = availableGap;
      for (const c of between) {
        shiftMap.set(c.id, Math.max(0, roundTime(c.startTime + clampedShift)));
      }
    } else {
      for (const c of between) {
        shiftMap.set(c.id, Math.max(0, roundTime(c.startTime + rawDelta)));
      }
    }
  }

  const nextSlowMotionMode: SlowMotionMode | undefined =
    calc.speed >= 0.98
      ? undefined
      : options?.slowMotionMode
      ? options.slowMotionMode
      : options?.preserveMode && target.slowMotionMode
      ? target.slowMotionMode
      : target.slowMotionMode ?? 'optical_flow';

  return clips.map((c) => {
    if (c.id === target.id && c.type === 'video') {
      return {
        ...c,
        speed: calc.speed,
        duration: effectiveDuration,
        outPoint: effectiveOutPoint,
        slowMotionMode: nextSlowMotionMode,
        slowMotionQuality: calc.speed >= 0.98 ? undefined : c.slowMotionQuality,
      };
    }
    const nextStart = shiftMap.get(c.id);
    if (nextStart !== undefined) {
      return { ...c, startTime: nextStart };
    }
    return c;
  });
}

/**
 * Computes normalized [0..1] blend factor between two consecutive source video frames
 * during slow-motion playback or export.
 */
export function computeSlowMotionBlendAlpha(
  prevTs: number,
  nextTs: number,
  targetTs: number
): number {
  if (!Number.isFinite(prevTs) || !Number.isFinite(nextTs) || nextTs <= prevTs + 0.0005) {
    return 0;
  }
  const raw = (targetTs - prevTs) / (nextTs - prevTs);
  return Math.max(0, Math.min(1, raw));
}
