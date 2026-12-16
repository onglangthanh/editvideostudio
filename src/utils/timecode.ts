import { AspectRatio, TimelineClip } from '../types/studio';

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function roundTime(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

export function formatTimecode(seconds: number, includeMs = true): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.floor((safe % 1) * 100);
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (!includeMs) {
    const hrs = Math.floor(mins / 60);
    if (hrs > 0) {
      return `${String(hrs).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}:${ss}`;
    }
    return `${mm}:${ss}`;
  }
  return `${mm}:${ss}.${String(cs).padStart(2, '0')}`;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function getResolutionForAspectRatio(aspectRatio: AspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

export function getProjectDuration(clips: TimelineClip[]): number {
  if (clips.length === 0) return 0;
  let maxEnd = 0;
  for (const clip of clips) {
    const end = clip.startTime + clip.duration;
    if (end > maxEnd) maxEnd = end;
  }
  return roundTime(maxEnd);
}

export function generateId(prefix = 'id'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function snapToGridOrClips(
  targetTime: number,
  otherClips: TimelineClip[],
  playheadTime: number,
  thresholdSeconds: number,
  enabled: boolean
): { snappedTime: number; snapLineTime: number | null } {
  if (!enabled) {
    return { snappedTime: Math.max(0, roundTime(targetTime)), snapLineTime: null };
  }

  const candidates: number[] = [0, playheadTime];
  for (const c of otherClips) {
    candidates.push(c.startTime, c.startTime + c.duration);
  }

  let best = targetTime;
  let minDiff = thresholdSeconds;
  let snapLine: number | null = null;

  for (const point of candidates) {
    const diff = Math.abs(targetTime - point);
    if (diff < minDiff) {
      minDiff = diff;
      best = point;
      snapLine = point;
    }
  }

  return {
    snappedTime: Math.max(0, roundTime(best)),
    snapLineTime: snapLine,
  };
}
