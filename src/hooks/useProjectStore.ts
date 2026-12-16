import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdjustmentClip,
  AspectRatio,
  AudioClip,
  MediaAsset,
  OverlayClip,
  ProjectSequence,
  ProjectState,
  ShapeGraphicConfig,
  SlowMotionMode,
  TextClip,
  TextPresetId,
  TimelineClip,
  TimelineTrack,
  VideoClip,
} from '../types/studio';
import {
  generateId,
  getProjectDuration,
  getResolutionForAspectRatio,
  roundTime,
} from '../utils/timecode';
import {
  saveProjectToDb,
} from '../project-manager/indexedDbStorage';

import {
  mergeSubtitleClipsList,
  shiftSubtitleClipWords,
  splitSubtitleClipAtTime,
} from '../auto-captions/subtitleGenerator';
import { CaptionClipPayload } from '../types/studio';
import { MotionTitleClipPayload } from '../motion-title-studio/types';
import {
  clampVideoPosition,
  normalizeVideoClipTransformForAspect,
  resolveVideoSourceDimensions,
} from '../utils/videoFrameMath';
import {
  applyVideoSpeedChangeToClips,
  clampVideoSpeed,
} from '../utils/videoSpeedMath';

export const DEFAULT_TRACKS: TimelineTrack[] = [
  { id: 'track_effects', type: 'adjustment', kind: 'effects', label: 'Adjustment' },
  { id: 'track_subtitle', type: 'text', kind: 'text', label: 'Phụ đề' },
  { id: 'track_text', type: 'text', kind: 'text', label: 'Tiêu đề' },
  { id: 'track_overlay', type: 'overlay', kind: 'overlay', label: 'Logo' },
  { id: 'track_overlay_fx', type: 'overlay', kind: 'overlay', label: 'Overlay' },
  { id: 'track_video', type: 'video', kind: 'video', label: 'Video' },
  { id: 'track_sound', type: 'audio', kind: 'audio', label: 'Sound' },
  { id: 'track_audio', type: 'audio', kind: 'music', label: 'Music' },
];

const CORE_TRACK_ORDER = new Map<string, number>([
  ['track_effects', 0],
  ['track_subtitle', 1],
  ['track_text', 2],
  ['track_overlay', 3],
  ['track_overlay_fx', 4],
  ['track_video', 5],
  ['track_sound', 6],
  ['track_audio', 7],
]);

export function normalizeProjectTracks(rawTracks?: TimelineTrack[]): TimelineTrack[] {
  if (!rawTracks || rawTracks.length === 0) {
    return DEFAULT_TRACKS.map((t) => ({ ...t }));
  }

  const defaultsById = new Map(DEFAULT_TRACKS.map((t) => [t.id, t]));
  const mergedById = new Map<string, TimelineTrack>();

  for (const t of rawTracks) {
    // Keep track_effects only if explicitly included in a template; otherwise keep all tracks
    const def = defaultsById.get(t.id);
    if (def) {
      mergedById.set(t.id, {
        ...t,
        type: def.type,
        kind: def.kind,
        label: def.label,
      });
    } else {
      mergedById.set(t.id, { ...t });
    }
  }

  for (const def of DEFAULT_TRACKS) {
    if (!mergedById.has(def.id)) {
      mergedById.set(def.id, { ...def });
    }
  }

  const getTrackOrder = (id: string): number => {
    const core = CORE_TRACK_ORDER.get(id);
    if (core !== undefined) return core;
    if (id.startsWith('track_overlay_fx_')) {
      const idxNum = Number(id.slice('track_overlay_fx_'.length)) || 2;
      return 4 - Math.min(0.9, idxNum * 0.01);
    }
    return 99;
  };

  return Array.from(mergedById.values()).sort(
    (a, b) => getTrackOrder(a.id) - getTrackOrder(b.id)
  );
}

export function createEmptyProject(name = 'Dự án Thiện Linh Mới'): ProjectState {
  const now = Date.now();
  return {
    id: generateId('proj'),
    name,
    aspectRatio: '16:9',
    fps: 30,
    resolution: getResolutionForAspectRatio('16:9'),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips: [],
    media: [],
    createdAt: now,
    updatedAt: now,
  };
}

interface HistorySnapshot {
  clips: TimelineClip[];
  tracks: TimelineTrack[];
  media: MediaAsset[];
  sequences?: ProjectSequence[];
  activeSequenceId?: string;
  aspectRatio: AspectRatio;
  resolution: { width: number; height: number };
  name: string;
  globalColor?: ProjectState['globalColor'];
}

export function replaceClipMediaInProject(
  prev: ProjectState,
  clipId: string,
  asset: MediaAsset
): ProjectState {
  const target = prev.clips.find((c) => c.id === clipId);
  if (!target || target.locked || target.type === 'text' || target.type === 'adjustment') {
    return prev;
  }

  const hasAsset = prev.media.some((m) => m.id === asset.id);
  const nextMedia = hasAsset ? prev.media : [...prev.media, asset];
  const resolution = prev.resolution || getResolutionForAspectRatio(prev.aspectRatio);

  if (target.type === 'video') {
    if (asset.type !== 'video' && asset.type !== 'image') return prev;
    const speed = clampVideoSpeed(target.speed);
    const rawSourceDur =
      asset.type === 'image'
        ? Math.max(0.25, target.duration || asset.duration || 4)
        : Math.max(0.25, asset.duration || target.duration);

    const sameTrackFollowing = prev.clips
      .filter(
        (c) =>
          c.id !== target.id &&
          c.trackId === target.trackId &&
          c.startTime >= target.startTime + target.duration - 0.05
      )
      .sort((a, b) => a.startTime - b.startTime);

    const hasLockedAfter = sameTrackFollowing.some((c) => Boolean(c.locked));
    let nextDuration = target.duration;
    let deltaAfter = 0;

    if (target.templateSlotId) {
      nextDuration =
        asset.type === 'video' && !target.loop
          ? roundTime(Math.min(target.duration, Math.max(0.25, rawSourceDur / speed)))
          : target.duration;
    } else if (asset.type === 'video') {
      const naturalDur = roundTime(Math.max(0.25, rawSourceDur / speed));
      if (!hasLockedAfter) {
        nextDuration = naturalDur;
        deltaAfter = roundTime(nextDuration - target.duration);
      } else {
        const nextClipStart = sameTrackFollowing[0]?.startTime ?? Infinity;
        const maxRoom = Math.max(0.25, roundTime(nextClipStart - target.startTime));
        nextDuration = Math.min(naturalDur, maxRoom);
      }
    }

    const nextOutPoint =
      asset.type === 'image'
        ? nextDuration
        : roundTime(Math.min(rawSourceDur, Math.max(0.25, nextDuration * speed)));

    const prevAsset = target.mediaId
      ? prev.media.find((m) => m.id === target.mediaId)
      : undefined;
    const nextMuted =
      asset.type === 'image'
        ? true
        : !target.mediaId || prevAsset?.type === 'image'
        ? asset.hasAudio === false
        : target.muted;
    const nextVolume =
      asset.type === 'image' ? 0 : target.volume > 0 ? target.volume : 1;

    const updatedBase: VideoClip = {
      ...target,
      name: asset.name,
      mediaId: asset.id,
      inPoint: 0,
      outPoint: nextOutPoint,
      duration: nextDuration,
      volume: nextVolume,
      muted: nextMuted,
      fit: 'cover',
      x: 50,
      y: 50,
      scale: 1,
      widthPercent: 100,
      heightPercent: 100,
      crop: undefined,
      backgroundColor: undefined,
      sourceWidth: asset.width,
      sourceHeight: asset.height,
      projectAspectRatio: prev.aspectRatio,
    };

    const { srcW, srcH } = resolveVideoSourceDimensions(
      updatedBase,
      asset.width ?? 0,
      asset.height ?? 0
    );
    const clamped = clampVideoPosition(
      updatedBase.x ?? 50,
      updatedBase.y ?? 50,
      updatedBase,
      srcW,
      srcH,
      resolution.width,
      resolution.height
    );
    const finalClip: VideoClip = {
      ...updatedBase,
      x: clamped.x,
      y: clamped.y,
    };

    const followingIds = new Set(sameTrackFollowing.map((c) => c.id));
    return {
      ...prev,
      media: nextMedia,
      clips: prev.clips.map((c) => {
        if (c.id === clipId) return finalClip;
        if (deltaAfter !== 0 && followingIds.has(c.id)) {
          return {
            ...c,
            startTime: Math.max(0, roundTime(c.startTime + deltaAfter)),
          };
        }
        return c;
      }),
    };
  }

  if (target.type === 'overlay') {
    if (asset.type !== 'image' && asset.type !== 'video') return prev;
    const sourceDur =
      asset.type === 'video' ? Math.max(0.25, roundTime(asset.duration || target.duration)) : target.duration;
    const nextDuration =
      asset.type === 'video' && !target.templateSlotId ? sourceDur : target.duration;
    const nextOutPoint =
      asset.type === 'video' ? roundTime(Math.min(sourceDur, nextDuration)) : nextDuration;

    return {
      ...prev,
      media: nextMedia,
      clips: prev.clips.map((c) =>
        c.id === clipId
          ? {
              ...target,
              name: asset.name,
              mediaId: asset.id,
              inPoint: 0,
              outPoint: nextOutPoint,
              duration: nextDuration,
            }
          : c
      ),
    };
  }

  if (target.type === 'audio') {
    if (asset.type !== 'audio') return prev;
    const sourceDur = Math.max(0.25, roundTime(asset.duration || target.duration));
    const nextDuration = target.loop
      ? target.duration
      : target.templateSlotId
      ? roundTime(Math.min(target.duration, sourceDur))
      : sourceDur;
    const nextOutPoint = target.loop ? sourceDur : roundTime(Math.min(sourceDur, nextDuration));
    let fIn = Math.max(0, Math.min(nextDuration, target.fadeIn));
    let fOut = Math.max(0, Math.min(nextDuration, target.fadeOut));
    if (fIn + fOut > nextDuration) {
      const ratio = nextDuration / (fIn + fOut);
      fIn = roundTime(fIn * ratio);
      fOut = Math.max(0, roundTime(nextDuration - fIn));
    }

    return {
      ...prev,
      media: nextMedia,
      clips: prev.clips.map((c) =>
        c.id === clipId
          ? {
              ...target,
              name: asset.name,
              mediaId: asset.id,
              inPoint: 0,
              outPoint: nextOutPoint,
              duration: nextDuration,
              fadeIn: roundTime(fIn),
              fadeOut: roundTime(fOut),
            }
          : c
      ),
    };
  }

  return prev;
}

function normalizeLoadedProjectState(loaded: ProjectState): ProjectState {
  const resolution = loaded.resolution || getResolutionForAspectRatio(loaded.aspectRatio);
  const mediaMap = new Map(loaded.media.map((m) => [m.id, m]));
  const clips = loaded.clips.map((c) => {
    if (c.type !== 'video') return c;
    const asset = c.mediaId ? mediaMap.get(c.mediaId) : undefined;
    const upgradedClip: VideoClip =
      !c.fit ||
      (!c.mediaId && Boolean(c.backgroundColor)) ||
      (!c.projectAspectRatio && c.fit === 'fit_width')
        ? { ...c, fit: 'cover' }
        : c;
    return normalizeVideoClipTransformForAspect(
      upgradedClip,
      asset?.width,
      asset?.height,
      resolution.width,
      resolution.height,
      loaded.aspectRatio
    );
  });
  return {
    ...loaded,
    resolution,
    tracks: normalizeProjectTracks(loaded.tracks),
    clips,
  };
}

export function useProjectStore(options?: { disableAutoSave?: boolean }) {
  const disableAutoSave = Boolean(options?.disableAutoSave);
  const [project, setProject] = useState<ProjectState>(() => createEmptyProject());
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [timelineZoom, setTimelineZoom] = useState<number>(48); // pixels per second
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [isLoadedFromDb] = useState<boolean>(true);

  const pastRef = useRef<HistorySnapshot[]>([]);
  const futureRef = useRef<HistorySnapshot[]>([]);
  const pendingRevokeUrlsRef = useRef<Set<string>>(new Set());
  const dirtyRef = useRef<boolean>(false);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });

  const syncHistoryFlags = useCallback(() => {
    setHistoryMeta({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    });
  }, []);

  const flushUnreferencedObjectUrls = useCallback((activeMedia: MediaAsset[]) => {
    if (pendingRevokeUrlsRef.current.size === 0) return;
    const stillReferenced = new Set<string>();
    for (const m of activeMedia) {
      if (m.objectUrl) stillReferenced.add(m.objectUrl);
    }
    for (const snap of pastRef.current) {
      for (const m of snap.media) {
        if (m.objectUrl) stillReferenced.add(m.objectUrl);
      }
    }
    for (const snap of futureRef.current) {
      for (const m of snap.media) {
        if (m.objectUrl) stillReferenced.add(m.objectUrl);
      }
    }
    for (const url of Array.from(pendingRevokeUrlsRef.current)) {
      if (!stillReferenced.has(url)) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
        pendingRevokeUrlsRef.current.delete(url);
      }
    }
  }, []);

  const commitChange = useCallback(
    (updater: (prev: ProjectState) => ProjectState, recordHistory = true) => {
      dirtyRef.current = true;
      setProject((prev) => {
        if (recordHistory) {
          pastRef.current = [
            ...pastRef.current.slice(-49),
            {
              clips: prev.clips,
              tracks: prev.tracks,
              media: prev.media,
              sequences: prev.sequences,
              activeSequenceId: prev.activeSequenceId,
              aspectRatio: prev.aspectRatio,
              resolution: prev.resolution,
              name: prev.name,
              globalColor: prev.globalColor,
            },
          ];
          futureRef.current = [];
          syncHistoryFlags();
        }
        const next = updater(prev);
        return { ...next, updatedAt: Date.now() };
      });
    },
    [syncHistoryFlags]
  );

  const pushHistorySnapshot = useCallback(() => {
    setProject((prev) => {
      pastRef.current = [
        ...pastRef.current.slice(-49),
        {
          clips: prev.clips,
          tracks: prev.tracks,
          media: prev.media,
          sequences: prev.sequences,
          activeSequenceId: prev.activeSequenceId,
          aspectRatio: prev.aspectRatio,
          resolution: prev.resolution,
          name: prev.name,
          globalColor: prev.globalColor,
        },
      ];
      futureRef.current = [];
      syncHistoryFlags();
      return prev;
    });
  }, [syncHistoryFlags]);

  // Start fresh on every app open; previously saved projects can be opened intentionally from StartHub / ProjectModal.

  // Debounced autosave to IndexedDB (only when modified)
  useEffect(() => {
    if (disableAutoSave || !isLoadedFromDb || !dirtyRef.current) return;
    const timer = window.setTimeout(async () => {
      try {
        setIsSaving(true);
        await saveProjectToDb(project);
        dirtyRef.current = false;
        setLastSavedAt(Date.now());
      } catch {
        // Silent autosave failure if quota exceeded
      } finally {
        setIsSaving(false);
      }
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [project, isLoadedFromDb, disableAutoSave]);

  // Revoke deleted media blob URLs only once no snapshot in history retains them
  useEffect(() => {
    flushUnreferencedObjectUrls(project.media);
  }, [project.media, flushUnreferencedObjectUrls]);

  const undo = useCallback(() => {
    const prevSnap = pastRef.current[pastRef.current.length - 1];
    if (!prevSnap) return;
    dirtyRef.current = true;

    setProject((curr) => {
      futureRef.current = [
        ...futureRef.current,
        {
          clips: curr.clips,
          tracks: curr.tracks,
          media: curr.media,
          sequences: curr.sequences,
          activeSequenceId: curr.activeSequenceId,
          aspectRatio: curr.aspectRatio,
          resolution: curr.resolution,
          name: curr.name,
          globalColor: curr.globalColor,
        },
      ];
      pastRef.current = pastRef.current.slice(0, -1);
      syncHistoryFlags();
      return {
        ...curr,
        clips: prevSnap.clips,
        tracks: prevSnap.tracks ?? curr.tracks,
        media: prevSnap.media ?? curr.media,
        sequences: prevSnap.sequences,
        activeSequenceId: prevSnap.activeSequenceId,
        aspectRatio: prevSnap.aspectRatio,
        resolution: prevSnap.resolution,
        name: prevSnap.name,
        globalColor: prevSnap.globalColor,
        updatedAt: Date.now(),
      };
    });
  }, [syncHistoryFlags]);

  const redo = useCallback(() => {
    const nextSnap = futureRef.current[futureRef.current.length - 1];
    if (!nextSnap) return;
    dirtyRef.current = true;

    setProject((curr) => {
      pastRef.current = [
        ...pastRef.current,
        {
          clips: curr.clips,
          tracks: curr.tracks,
          media: curr.media,
          sequences: curr.sequences,
          activeSequenceId: curr.activeSequenceId,
          aspectRatio: curr.aspectRatio,
          resolution: curr.resolution,
          name: curr.name,
          globalColor: curr.globalColor,
        },
      ];
      futureRef.current = futureRef.current.slice(0, -1);
      syncHistoryFlags();
      return {
        ...curr,
        clips: nextSnap.clips,
        tracks: nextSnap.tracks ?? curr.tracks,
        media: nextSnap.media ?? curr.media,
        sequences: nextSnap.sequences,
        activeSequenceId: nextSnap.activeSequenceId,
        aspectRatio: nextSnap.aspectRatio,
        resolution: nextSnap.resolution,
        name: nextSnap.name,
        globalColor: nextSnap.globalColor,
        updatedAt: Date.now(),
      };
    });
  }, [syncHistoryFlags]);

  const saveProjectNow = useCallback(async () => {
    setIsSaving(true);
    try {
      await saveProjectToDb(project);
      dirtyRef.current = false;
      setLastSavedAt(Date.now());
    } finally {
      setIsSaving(false);
    }
  }, [project]);

  const loadProjectState = useCallback(
    (loaded: ProjectState) => {
      pastRef.current = [];
      futureRef.current = [];
      dirtyRef.current = false;
      syncHistoryFlags();
      setSelectedClipIds([]);
      setPlayheadTime(0);
      setIsPlaying(false);
      const normalized = normalizeLoadedProjectState(loaded);
      flushUnreferencedObjectUrls(normalized.media);
      setProject(normalized);
    },
    [syncHistoryFlags, flushUnreferencedObjectUrls]
  );

  const setProjectName = useCallback(
    (name: string) => {
      commitChange((prev) => ({ ...prev, name }), true);
    },
    [commitChange]
  );

  const setGlobalColor = useCallback(
    (globalColor: ProjectState['globalColor']) => {
      commitChange((prev) => ({ ...prev, globalColor }), true);
    },
    [commitChange]
  );

  const setAspectRatio = useCallback(
    (aspectRatio: AspectRatio) => {
      commitChange((prev) => {
        const resolution = getResolutionForAspectRatio(aspectRatio);
        const mediaMap = new Map(prev.media.map((m) => [m.id, m]));
        // Adapt video/overlay/text coordinates gracefully so items stay inside visible bounds
        const adaptedClips = prev.clips.map((c) => {
          if (c.type === 'video') {
            const asset = c.mediaId ? mediaMap.get(c.mediaId) : undefined;
            return normalizeVideoClipTransformForAspect(
              c,
              asset?.width,
              asset?.height,
              resolution.width,
              resolution.height,
              aspectRatio
            );
          }
          if (c.type === 'overlay') {
            return {
              ...c,
              x: Math.max(8, Math.min(92, c.x)),
              y: Math.max(8, Math.min(92, c.y)),
              scale:
                aspectRatio === '9:16' || aspectRatio === '4:5'
                  ? Math.min(45, Math.max(c.scale, 18))
                  : c.scale,
            };
          }
          if (c.type === 'text') {
            return {
              ...c,
              x: Math.max(15, Math.min(85, c.x)),
              y: Math.max(10, Math.min(90, c.y)),
              maxWidthPercent:
                aspectRatio === '9:16' || aspectRatio === '4:5'
                  ? Math.max(c.maxWidthPercent, 84)
                  : c.maxWidthPercent,
            };
          }
          return c;
        });
        return { ...prev, aspectRatio, resolution, clips: adaptedClips };
      }, true);
    },
    [commitChange]
  );

  const addMediaAssets = useCallback((assets: MediaAsset[]) => {
    setProject((prev) => {
      const existingIds = new Set(prev.media.map((m) => m.id));
      const uniqueNew = assets.filter((a) => !existingIds.has(a.id));
      if (uniqueNew.length === 0) return prev;
      dirtyRef.current = true;
      return {
        ...prev,
        media: [...prev.media, ...uniqueNew],
        updatedAt: Date.now(),
      };
    });
  }, []);

  const removeMediaAsset = useCallback((mediaId: string) => {
    commitChange((prev) => {
      const target = prev.media.find((m) => m.id === mediaId);
      if (target?.objectUrl) {
        pendingRevokeUrlsRef.current.add(target.objectUrl);
      }
      return {
        ...prev,
        media: prev.media.filter((m) => m.id !== mediaId),
        clips: prev.clips.filter((c) => c.mediaId !== mediaId),
      };
    }, true);
  }, [commitChange]);

  const addMediaToTimeline = useCallback(
    (media: MediaAsset, startTimeOverride?: number, targetTrackId?: string) => {
      let newClipId = '';
      commitChange((prev) => {
        if (
          media.type === 'video' &&
          (targetTrackId === 'track_overlay_fx' || targetTrackId === 'track_overlay')
        ) {
          const defaultDur = roundTime(Math.max(0.5, media.duration || 5));
          const start = roundTime(startTimeOverride ?? playheadTime);
          const isLogoTrack = targetTrackId === 'track_overlay';
          const clip: OverlayClip = {
            id: generateId('oclip'),
            trackId: targetTrackId,
            type: 'overlay',
            name: media.name,
            mediaId: media.id,
            startTime: start,
            inPoint: 0,
            outPoint: defaultDur,
            duration: defaultDur,
            x: 50,
            y: 50,
            scale: isLogoTrack ? 28 : 100,
            opacity: 1,
            fadeIn: 0,
            fadeOut: 0,
          };
          newClipId = clip.id;
          return { ...prev, clips: [...prev.clips, clip] };
        }

        if (media.type === 'video' || (media.type === 'image' && targetTrackId === 'track_video')) {
          const videoClips = prev.clips.filter((c) => c.type === 'video');
          const lastEnd = videoClips.reduce(
            (max, c) => Math.max(max, c.startTime + c.duration),
            0
          );
          const defaultDur = roundTime(
            media.type === 'image' ? Math.max(3, Math.min(8, media.duration || 5)) : media.duration
          );
          const clip: VideoClip = {
            id: generateId('vclip'),
            trackId: 'track_video',
            type: 'video',
            name: media.name,
            mediaId: media.id,
            startTime: roundTime(startTimeOverride ?? lastEnd),
            inPoint: 0,
            outPoint: defaultDur,
            duration: defaultDur,
            volume: media.type === 'image' ? 0 : 1,
            muted: media.type === 'image',
            fit: 'cover',
            x: 50,
            y: 50,
            scale: 1,
            widthPercent: 100,
            heightPercent: 100,
            sourceWidth: media.width,
            sourceHeight: media.height,
            projectAspectRatio: prev.aspectRatio,
            transitionIn: 'none',
            transitionDuration: 0.5,
            fadeIn: 0,
            fadeOut: 0,
          };
          newClipId = clip.id;
          return { ...prev, clips: [...prev.clips, clip] };
        }

        if (media.type === 'image') {
          const totalProjDur = getProjectDuration(prev.clips);
          const defaultDur = Math.max(3, Math.min(8, totalProjDur > 0 ? totalProjDur : 5));
          const start = roundTime(startTimeOverride ?? playheadTime);
          const resolvedOverlayTrackId =
            targetTrackId === 'track_overlay' || targetTrackId === 'track_overlay_fx'
              ? targetTrackId
              : media.isBrandAsset
              ? 'track_overlay'
              : 'track_overlay_fx';
          const isLogoTrack = resolvedOverlayTrackId === 'track_overlay';
          const clip: OverlayClip = {
            id: generateId('oclip'),
            trackId: resolvedOverlayTrackId,
            type: 'overlay',
            name: media.name,
            mediaId: media.id,
            startTime: start,
            inPoint: 0,
            outPoint: defaultDur,
            duration: defaultDur,
            x: isLogoTrack ? 86 : 50,
            y: isLogoTrack ? 12 : 50,
            scale: isLogoTrack ? 18 : 34,
            opacity: isLogoTrack ? 0.95 : 1,
            fadeIn: 0.25,
            fadeOut: 0.25,
          };
          newClipId = clip.id;
          return { ...prev, clips: [...prev.clips, clip] };
        }

        // Audio -> Sound (track_sound) or Music (track_audio)
        const resolvedAudioTrackId =
          targetTrackId === 'track_sound' ? 'track_sound' : 'track_audio';
        const sameTrackAudio = prev.clips.filter(
          (c) => c.type === 'audio' && c.trackId === resolvedAudioTrackId
        );
        const lastAudioEnd = sameTrackAudio.reduce(
          (max, c) => Math.max(max, c.startTime + c.duration),
          0
        );
        const isSound = resolvedAudioTrackId === 'track_sound';
        const clip: AudioClip = {
          id: generateId('aclip'),
          trackId: resolvedAudioTrackId,
          type: 'audio',
          name: media.name,
          mediaId: media.id,
          startTime: roundTime(startTimeOverride ?? (isSound ? playheadTime : lastAudioEnd)),
          inPoint: 0,
          outPoint: roundTime(media.duration),
          duration: roundTime(media.duration),
          volume: isSound ? 0.85 : 0.65,
          muted: false,
          fadeIn: isSound ? 0.1 : 0.5,
          fadeOut: isSound ? 0.15 : 0.8,
          audioRole: isSound ? 'sfx' : 'bgm',
        };
        newClipId = clip.id;
        return { ...prev, clips: [...prev.clips, clip] };
      }, true);

      if (newClipId) {
        setSelectedClipIds([newClipId]);
      }
      return newClipId;
    },
    [commitChange, playheadTime]
  );

  const addTextClip = useCallback(
    (preset?: Partial<TextClip> & { presetId?: TextPresetId }): string => {
      const id = generateId('tclip');
      commitChange((prev) => {
        const clip: TextClip = {
          id,
          trackId: preset?.trackId ?? 'track_text',
          type: 'text',
          name: preset?.name || 'Chữ tiêu đề',
          startTime: roundTime(preset?.startTime ?? playheadTime),
          duration: preset?.duration ?? 4,
          inPoint: 0,
          outPoint: preset?.duration ?? 4,
          text: preset?.text ?? 'VÁN ÉP CÔNG NGHIỆP THIỆN LINH',
          presetId: preset?.presetId ?? 'main_title',
          textRole: preset?.textRole,
          fontFamily: preset?.fontFamily ?? 'Plus Jakarta Sans',
          fontSize: preset?.fontSize ?? 52,
          fontWeight: preset?.fontWeight ?? '700',
          color: preset?.color ?? '#F5F5F7',
          textAlign: preset?.textAlign ?? 'center',
          x: preset?.x ?? 50,
          y: preset?.y ?? 80,
          maxWidthPercent: preset?.maxWidthPercent ?? 80,
          backgroundColor: preset?.backgroundColor ?? '#0B0C0E',
          backgroundOpacity: preset?.backgroundOpacity ?? 0,
          opacity: preset?.opacity ?? 1,
          fadeIn: preset?.fadeIn ?? (preset?.titleAnimation && preset.titleAnimation.preset !== 'none' ? 0 : 0),
          fadeOut: preset?.fadeOut ?? (preset?.titleAnimation && preset.titleAnimation.preset !== 'none' ? 0 : 0.3),
          rotation: preset?.rotation,
          strokes: preset?.strokes ? preset.strokes.map((s) => ({ ...s })) : undefined,
          textShadow: preset?.textShadow ? { ...preset.textShadow } : undefined,
          lowerThird: preset?.lowerThird,
          titleAnimation: preset?.titleAnimation ? { ...preset.titleAnimation } : undefined,
        };
        return { ...prev, clips: [...prev.clips, clip] };
      }, true);
      setSelectedClipIds([id]);
      return id;
    },
    [commitChange, playheadTime]
  );

  const addMotionTitleClip = useCallback(
    (
      payload: MotionTitleClipPayload,
      placement: 'playhead' | 'intro' | 'outro' = 'playhead',
      targetTrackId = 'track_text'
    ): { clipId: string; startTime: number; duration: number } => {
      const id = generateId('mtclip');
      const dur = roundTime(Math.max(0.5, payload.templateSnapshot.duration || 4));
      let computedStart = roundTime(playheadTime);
      commitChange((prev) => {
        if (placement === 'intro') {
          computedStart = 0;
        } else if (placement === 'outro') {
          computedStart = roundTime(getProjectDuration(prev.clips));
        } else {
          computedStart = roundTime(playheadTime);
        }
        const firstText =
          Object.values(payload.userValues || {}).find((v) => v && v.trim().length > 0) ||
          payload.templateSnapshot.name;
        const clip: TextClip = {
          id,
          trackId: targetTrackId,
          type: 'text',
          name: payload.templateSnapshot.name,
          startTime: computedStart,
          duration: dur,
          inPoint: 0,
          outPoint: dur,
          text: firstText,
          presetId: 'main_title',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 48,
          fontWeight: '700',
          color: '#F5F5F7',
          textAlign: 'center',
          x: 50,
          y: 50,
          maxWidthPercent: 90,
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0,
          opacity: 1,
          fadeIn: 0,
          fadeOut: 0,
          motionTitle: payload,
        };
        return { ...prev, clips: [...prev.clips, clip] };
      }, true);
      setSelectedClipIds([id]);
      return { clipId: id, startTime: computedStart, duration: dur };
    },
    [commitChange, playheadTime]
  );

  const updateMotionTitleClip = useCallback(
    (clipId: string, nextPayload: MotionTitleClipPayload, recordHistory = true) => {
      const firstText =
        Object.values(nextPayload.userValues || {}).find((v) => v && v.trim().length > 0) ||
        nextPayload.templateSnapshot.name;
      commitChange(
        (prev) => ({
          ...prev,
          clips: prev.clips.map((c) =>
            c.id === clipId && c.type === 'text'
              ? ({
                  ...c,
                  name: nextPayload.templateSnapshot.name,
                  text: firstText,
                  motionTitle: nextPayload,
                } as TextClip)
              : c
          ),
        }),
        recordHistory
      );
    },
    [commitChange]
  );

  const addAdjustmentClip = useCallback(
    (preset?: Partial<Omit<AdjustmentClip, 'id' | 'type'>>) => {
      const id = generateId('aclip');
      commitChange((prev) => {
        const startAt = roundTime(preset?.startTime ?? playheadTime);
        const dur = roundTime(Math.max(0.5, preset?.duration ?? 4));
        const clip: AdjustmentClip = {
          id,
          trackId: preset?.trackId ?? 'track_effects',
          type: 'adjustment',
          name: preset?.name || 'Adjustment Layer',
          startTime: startAt,
          duration: dur,
          inPoint: 0,
          outPoint: dur,
          opacity: preset?.opacity ?? 1,
          fadeIn: preset?.fadeIn ?? 0,
          fadeOut: preset?.fadeOut ?? 0,
          gaussianBlur: preset?.gaussianBlur ?? 0,
          colorAdjustments: preset?.colorAdjustments,
          lut: preset?.lut,
          effectPreset: preset?.effectPreset,
          effectConfig: preset?.effectConfig,
          affectText: preset?.affectText ?? true,
        };
        return {
          ...prev,
          tracks: normalizeProjectTracks(prev.tracks),
          clips: [...prev.clips, clip],
        };
      }, true);
      setSelectedClipIds([id]);
      return id;
    },
    [commitChange, playheadTime]
  );

  const addShapeOverlay = useCallback(
    (
      asset: MediaAsset,
      shapeConfig: ShapeGraphicConfig,
      options?: { scale?: number; name?: string; startTime?: number }
    ): string => {
      const id = generateId('oclip');
      commitChange((prev) => {
        const totalProjDur = getProjectDuration(prev.clips);
        const dur = Math.max(3, Math.min(8, totalProjDur > 0 ? totalProjDur : 5));
        const start = roundTime(options?.startTime ?? playheadTime);
        const clip: OverlayClip = {
          id,
          trackId: 'track_overlay_fx',
          type: 'overlay',
          name: options?.name || asset.name,
          mediaId: asset.id,
          startTime: start,
          inPoint: 0,
          outPoint: dur,
          duration: dur,
          x: 50,
          y: 50,
          scale: options?.scale ?? 36,
          opacity: 1,
          fadeIn: 0.2,
          fadeOut: 0.2,
          shapeConfig: { ...shapeConfig },
        };
        const hasAsset = prev.media.some((m) => m.id === asset.id);
        return {
          ...prev,
          media: hasAsset ? prev.media : [...prev.media, asset],
          clips: [...prev.clips, clip],
        };
      }, true);
      setSelectedClipIds([id]);
      return id;
    },
    [commitChange, playheadTime]
  );

  const updateShapeOverlayAsset = useCallback(
    (
      clipId: string,
      shapeConfig: ShapeGraphicConfig,
      updatedAsset: MediaAsset,
      recordHistory = true
    ) => {
      commitChange((prev) => {
        const target = prev.clips.find((c) => c.id === clipId);
        if (!target || target.type !== 'overlay' || target.locked) return prev;
        const oldAsset = prev.media.find((m) => m.id === target.mediaId);
        if (oldAsset?.objectUrl && oldAsset.objectUrl !== updatedAsset.objectUrl) {
          pendingRevokeUrlsRef.current.add(oldAsset.objectUrl);
        }
        const mediaExists = prev.media.some((m) => m.id === updatedAsset.id);
        return {
          ...prev,
          media: mediaExists
            ? prev.media.map((m) => (m.id === updatedAsset.id ? updatedAsset : m))
            : [...prev.media, updatedAsset],
          clips: prev.clips.map((c) =>
            c.id === clipId && c.type === 'overlay'
              ? { ...c, mediaId: updatedAsset.id, shapeConfig: { ...shapeConfig } }
              : c
          ),
        };
      }, recordHistory);
    },
    [commitChange]
  );

  const updateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, recordHistory = true) => {
      commitChange((prev) => {
        const target = prev.clips.find((c) => c.id === clipId);
        if (!target) return prev;
        // Enforce Template Lock unless explicitly toggling locked state to false
        if (target.locked && patch.locked !== false) {
          return prev;
        }
        const resolution = prev.resolution || getResolutionForAspectRatio(prev.aspectRatio);
        return {
          ...prev,
          clips: prev.clips.map((c) => {
            if (c.id !== clipId) return c;
            if (
              c.type === 'text' &&
              c.captionData &&
              patch.startTime !== undefined &&
              !(patch as Partial<TextClip>).captionData
            ) {
              const shifted = shiftSubtitleClipWords(c, patch.startTime);
              return { ...shifted, ...patch, captionData: shifted.captionData } as TimelineClip;
            }
            if (c.type === 'video') {
              const vPatch = patch as Partial<VideoClip>;
              const merged: VideoClip = { ...c, ...vPatch };
              if (vPatch.scale !== undefined && vPatch.widthPercent === undefined) {
                merged.widthPercent = Math.round(vPatch.scale * 100);
                merged.heightPercent = Math.round(vPatch.scale * 100);
              } else if (vPatch.widthPercent !== undefined && vPatch.scale === undefined) {
                merged.scale = Math.round((vPatch.widthPercent / 100) * 100) / 100;
              }
              const asset = merged.mediaId
                ? prev.media.find((m) => m.id === merged.mediaId)
                : undefined;
              const { srcW, srcH } = resolveVideoSourceDimensions(
                merged,
                asset?.width ?? 0,
                asset?.height ?? 0
              );
              const clamped = clampVideoPosition(
                merged.x ?? 50,
                merged.y ?? 50,
                merged,
                srcW,
                srcH,
                resolution.width,
                resolution.height
              );
              merged.x = clamped.x;
              merged.y = clamped.y;
              merged.sourceWidth = merged.sourceWidth ?? asset?.width;
              merged.sourceHeight = merged.sourceHeight ?? asset?.height;
              merged.projectAspectRatio = prev.aspectRatio;
              return merged;
            }
            if (c.type === 'audio') {
              const aPatch = patch as Partial<AudioClip>;
              const merged: AudioClip = { ...c, ...aPatch };
              merged.volume = Math.max(0, Math.min(2, merged.volume));
              const dur = Math.max(0.25, merged.duration);
              let fIn = Math.max(0, Math.min(dur, merged.fadeIn));
              let fOut = Math.max(0, Math.min(dur, merged.fadeOut));
              if (fIn + fOut > dur) {
                if (aPatch.fadeIn !== undefined && aPatch.fadeOut === undefined) {
                  fIn = Math.min(fIn, Math.max(0, roundTime(dur - fOut)));
                } else if (aPatch.fadeOut !== undefined && aPatch.fadeIn === undefined) {
                  fOut = Math.min(fOut, Math.max(0, roundTime(dur - fIn)));
                } else {
                  const ratio = dur / (fIn + fOut);
                  fIn = roundTime(fIn * ratio);
                  fOut = Math.max(0, roundTime(dur - fIn));
                }
              }
              merged.fadeIn = roundTime(fIn);
              merged.fadeOut = roundTime(fOut);
              return merged;
            }
            return { ...c, ...patch } as TimelineClip;
          }),
        };
      }, recordHistory);
    },
    [commitChange]
  );

  const setVideoClipSpeed = useCallback(
    (
      clipId: string,
      speed: number,
      options?: { slowMotionMode?: SlowMotionMode; preserveMode?: boolean }
    ) => {
      commitChange((prev) => {
        const target = prev.clips.find((c): c is VideoClip => c.id === clipId && c.type === 'video');
        if (!target || target.locked) return prev;
        const asset = target.mediaId
          ? prev.media.find((m) => m.id === target.mediaId)
          : undefined;
        const maxSourceDuration =
          asset && asset.type === 'video' && !target.loop ? asset.duration : undefined;
        return {
          ...prev,
          clips: applyVideoSpeedChangeToClips(
            prev.clips,
            clipId,
            speed,
            maxSourceDuration,
            options
          ),
        };
      }, true);
    },
    [commitChange]
  );

  const replaceClipMedia = useCallback(
    (clipId: string, asset: MediaAsset): boolean => {
      let didReplace = false;
      commitChange((prev) => {
        const next = replaceClipMediaInProject(prev, clipId, asset);
        if (next !== prev) didReplace = true;
        return next;
      }, true);
      if (didReplace) {
        setSelectedClipIds([clipId]);
      }
      return didReplace;
    },
    [commitChange]
  );

  const toggleTrackMute = useCallback(
    (trackId: string) => {
      commitChange((prev) => {
        const targetTrack = prev.tracks.find((t) => t.id === trackId);
        if (!targetTrack) return prev;
        const nextMuted = !targetTrack.muted;
        return {
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.id === trackId ? { ...t, muted: nextMuted } : t
          ),
          // When explicitly unmuting a track, also clear individual clip mute on that track
          clips: nextMuted
            ? prev.clips
            : prev.clips.map((c) =>
                c.trackId === trackId && c.type === 'audio' && !c.locked
                  ? { ...c, muted: false }
                  : c
              ),
        };
      }, true);
    },
    [commitChange]
  );

  const toggleTrackVisible = useCallback(
    (trackId: string) => {
      commitChange((prev) => {
        const targetTrack = prev.tracks.find((t) => t.id === trackId);
        if (!targetTrack) return prev;
        const nextVisible = targetTrack.visible === false;
        return {
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.id === trackId ? { ...t, visible: nextVisible } : t
          ),
        };
      }, true);
    },
    [commitChange]
  );

  const toggleTrackLocked = useCallback(
    (trackId: string) => {
      commitChange((prev) => {
        const targetTrack = prev.tracks.find((t) => t.id === trackId);
        if (!targetTrack) return prev;
        const trackClips = prev.clips.filter((c) => c.trackId === trackId);
        const currentlyLocked =
          Boolean(targetTrack.locked) ||
          (trackClips.length > 0 && trackClips.every((c) => Boolean(c.locked)));
        const nextLocked = !currentlyLocked;
        return {
          ...prev,
          tracks: prev.tracks.map((t) =>
            t.id === trackId ? { ...t, locked: nextLocked } : t
          ),
          clips: prev.clips.map((c) =>
            c.trackId === trackId ? { ...c, locked: nextLocked } : c
          ),
        };
      }, true);
    },
    [commitChange]
  );

  const updateClipsBatch = useCallback(
    (newClips: TimelineClip[], recordHistory = true) => {
      commitChange((prev) => ({ ...prev, clips: newClips }), recordHistory);
    },
    [commitChange]
  );

  const splitClipAtPlayhead = useCallback(
    (targetClipId?: string) => {
      const t = roundTime(playheadTime);
      let createdSecondId = '';

      commitChange((prev) => {
        const candidates = targetClipId
          ? prev.clips.filter((c) => c.id === targetClipId && !c.locked)
          : prev.clips.filter((c) => selectedClipIds.includes(c.id) && !c.locked);

        const activePool =
          candidates.length > 0
            ? candidates
            : prev.clips.filter(
                (c) => !c.locked && t > c.startTime + 0.08 && t < c.startTime + c.duration - 0.08
              );

        const target = activePool.find(
          (c) => !c.locked && t > c.startTime + 0.08 && t < c.startTime + c.duration - 0.08
        );
        if (!target) return prev;

        const offset = roundTime(t - target.startTime);
        const firstDuration = offset;
        const secondDuration = roundTime(target.duration - offset);
        const secondId = generateId(target.type.slice(0, 1) + 'clip');
        createdSecondId = secondId;

        let firstClip: TimelineClip;
        let secondClip: TimelineClip;

        if (target.type === 'text' && target.captionData) {
          [firstClip, secondClip] = splitSubtitleClipAtTime(target, t, secondId);
        } else {
          const speedMult = target.type === 'video' ? clampVideoSpeed(target.speed) : 1;
          firstClip = {
            ...target,
            duration: firstDuration,
            outPoint: roundTime(target.inPoint + firstDuration * speedMult),
            ...(target.type === 'audio' || target.type === 'adjustment'
              ? {
                  fadeIn: Math.min(target.fadeIn, firstDuration),
                  fadeOut: 0,
                }
              : {}),
          };
          secondClip = {
            ...target,
            id: secondId,
            startTime: t,
            duration: secondDuration,
            inPoint: roundTime(target.inPoint + offset * speedMult),
            outPoint: target.outPoint,
            ...(target.type === 'video' ? { transitionIn: 'none' as const } : {}),
            ...(target.type === 'audio' || target.type === 'adjustment'
              ? {
                  fadeIn: 0,
                  fadeOut: Math.min(target.fadeOut, secondDuration),
                }
              : {}),
          };
        }

        const nextClips = prev.clips.flatMap((c) =>
          c.id === target.id ? [firstClip, secondClip] : [c]
        );
        return { ...prev, clips: nextClips };
      }, true);

      if (createdSecondId) {
        setSelectedClipIds([createdSecondId]);
      }
    },
    [commitChange, playheadTime, selectedClipIds]
  );

  const duplicateClip = useCallback(
    (clipId: string) => {
      const dupId = generateId('dup');
      commitChange((prev) => {
        const target = prev.clips.find((c) => c.id === clipId);
        if (!target) return prev;

        const sameTrack = prev.clips.filter((c) => c.trackId === target.trackId);
        const endOfTarget = roundTime(target.startTime + target.duration);
        const hasOverlap = sameTrack.some(
          (c) => c.id !== target.id && c.startTime < endOfTarget + target.duration && c.startTime + c.duration > endOfTarget
        );

        const maxEnd = sameTrack.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
        const dupStart = hasOverlap ? roundTime(maxEnd) : endOfTarget;

        const copy: TimelineClip = {
          ...target,
          id: dupId,
          locked: false,
          name: `${target.name} (bản sao)`,
          startTime: dupStart,
        };
        return { ...prev, clips: [...prev.clips, copy] };
      }, true);
      setSelectedClipIds([dupId]);
    },
    [commitChange]
  );

  const deleteSelectedClips = useCallback(
    (explicitIds?: string[]) => {
      const idsToDelete = explicitIds ?? selectedClipIds;
      if (idsToDelete.length === 0) return;

      commitChange((prev) => ({
        ...prev,
        // Never accidentally delete locked template clips
        clips: prev.clips.filter((c) => c.locked || !idsToDelete.includes(c.id)),
      }), true);
      setSelectedClipIds((prev) => prev.filter((id) => !idsToDelete.includes(id)));
    },
    [commitChange, selectedClipIds]
  );

  const reorderVideoClip = useCallback(
    (clipId: string, direction: 'left' | 'right') => {
      commitChange((prev) => {
        const videoClips = prev.clips
          .filter((c): c is VideoClip => c.type === 'video')
          .sort((a, b) => a.startTime - b.startTime);
        const idx = videoClips.findIndex((c) => c.id === clipId);
        if (idx === -1) return prev;
        const swapIdx = direction === 'left' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= videoClips.length) return prev;
        if (videoClips[idx].locked || videoClips[swapIdx].locked) return prev;

        const reordered = [...videoClips];
        const [item] = reordered.splice(idx, 1);
        reordered.splice(swapIdx, 0, item);

        // Keep locked clips (Intro/Outro) anchored; swap startTimes cleanly when locked segments exist
        const hasLocked = reordered.some((vc) => vc.locked);
        let updatedVideos: VideoClip[];
        if (hasLocked) {
          const origStarts = videoClips.map((v) => v.startTime);
          updatedVideos = reordered.map((vc, i) => ({
            ...vc,
            startTime: origStarts[i],
          }));
        } else {
          let cursor = 0;
          updatedVideos = reordered.map((vc) => {
            const updated = { ...vc, startTime: roundTime(cursor) };
            cursor += vc.duration;
            return updated;
          });
        }

        const others = prev.clips.filter((c) => c.type !== 'video');
        return { ...prev, clips: [...others, ...updatedVideos] };
      }, true);
    },
    [commitChange]
  );

  const reorderLayerClip = useCallback(
    (clipId: string, direction: 'forward' | 'backward') => {
      commitChange((prev) => {
        const target = prev.clips.find((c) => c.id === clipId);
        if (!target || target.locked || (target.type !== 'overlay' && target.type !== 'text')) {
          return prev;
        }
        const siblingIndices: number[] = [];
        prev.clips.forEach((c, index) => {
          if (c.trackId === target.trackId && c.type === target.type) {
            siblingIndices.push(index);
          }
        });
        const pos = siblingIndices.findIndex((i) => prev.clips[i].id === clipId);
        if (pos === -1) return prev;
        const swapPos = direction === 'forward' ? pos + 1 : pos - 1;
        if (swapPos < 0 || swapPos >= siblingIndices.length) return prev;
        const idxA = siblingIndices[pos];
        const idxB = siblingIndices[swapPos];
        if (prev.clips[idxB].locked) return prev;

        const nextClips = [...prev.clips];
        nextClips[idxA] = prev.clips[idxB];
        nextClips[idxB] = prev.clips[idxA];
        return { ...prev, clips: nextClips };
      }, true);
    },
    [commitChange]
  );

  const packVideoClipsSequentially = useCallback(() => {
    commitChange((prev) => {
      const videoClips = prev.clips
        .filter((c): c is VideoClip => c.type === 'video')
        .sort((a, b) => a.startTime - b.startTime);
      // Do not shift locked Intro/Outro anchors
      if (videoClips.some((vc) => vc.locked)) {
        return prev;
      }
      let cursor = 0;
      const packed = videoClips.map((vc) => {
        const next = { ...vc, startTime: roundTime(cursor) };
        cursor += vc.duration;
        return next;
      });
      const others = prev.clips.filter((c) => c.type !== 'video');
      return { ...prev, clips: [...others, ...packed] };
    }, true);
  }, [commitChange]);

  const applyTemplateToProject = useCallback(
    (newClips: TimelineClip[], extraMedia: MediaAsset[] = []) => {
      commitChange((prev) => {
        const existingIds = new Set(prev.media.map((m) => m.id));
        const mergedMedia = [
          ...prev.media,
          ...extraMedia.filter((m) => !existingIds.has(m.id)),
        ];
        return {
          ...prev,
          media: mergedMedia,
          clips: [...prev.clips, ...newClips],
        };
      }, true);
    },
    [commitChange]
  );

  const replaceSubtitleClips = useCallback(
    (newSubtitleClips: TextClip[], replaceExisting = true) => {
      commitChange((prev) => {
        const baseClips = replaceExisting
          ? prev.clips.filter(
              (c) =>
                !(
                  c.trackId === 'track_subtitle' ||
                  (c.type === 'text' && Boolean(c.captionData))
                ) || Boolean(c.locked)
            )
          : prev.clips;
        return {
          ...prev,
          tracks: normalizeProjectTracks(prev.tracks),
          clips: [...baseClips, ...newSubtitleClips],
        };
      }, true);
      if (newSubtitleClips.length > 0) {
        setSelectedClipIds([newSubtitleClips[0].id]);
      }
    },
    [commitChange]
  );

  const mergeSubtitleClips = useCallback(
    (clipIds: string[]) => {
      let mergedId = '';
      commitChange((prev) => {
        const candidates = prev.clips.filter(
          (c): c is TextClip =>
            c.type === 'text' &&
            Boolean(c.captionData) &&
            !c.locked &&
            clipIds.includes(c.id)
        );
        const merged = mergeSubtitleClipsList(candidates);
        if (!merged) return prev;
        mergedId = merged.id;
        const remaining = prev.clips.filter(
          (c) => !candidates.some((cand) => cand.id === c.id)
        );
        return {
          ...prev,
          clips: [...remaining, merged],
        };
      }, true);
      if (mergedId) {
        setSelectedClipIds([mergedId]);
      }
    },
    [commitChange]
  );

  const applySubtitleStyleToAll = useCallback(
    (
      textPatch: Partial<
        Pick<
          TextClip,
          | 'fontFamily'
          | 'fontSize'
          | 'fontWeight'
          | 'color'
          | 'textAlign'
          | 'x'
          | 'y'
          | 'maxWidthPercent'
          | 'backgroundColor'
          | 'backgroundOpacity'
          | 'opacity'
          | 'fadeIn'
          | 'fadeOut'
          | 'strokes'
          | 'textShadow'
        >
      >,
      captionPatch?: Partial<Omit<CaptionClipPayload, 'words'>>
    ) => {
      commitChange(
        (prev) => ({
          ...prev,
          clips: prev.clips.map((c) => {
            if (c.type !== 'text' || !c.captionData || c.locked) return c;
            return {
              ...c,
              ...textPatch,
              captionData: captionPatch
                ? { ...c.captionData, ...captionPatch }
                : c.captionData,
            };
          }),
        }),
        true
      );
    },
    [commitChange]
  );

  const applyMusicSyncSequence = useCallback(
    (params: {
      name: string;
      aspectRatio: AspectRatio;
      clips: TimelineClip[];
      extraMedia?: MediaAsset[];
      source?: ProjectSequence['source'];
    }) => {
      const { name, aspectRatio, clips, extraMedia = [], source = 'music_sync' } = params;
      setSelectedClipIds([]);
      setPlayheadTime(0);
      setIsPlaying(false);

      commitChange((prev) => {
        const now = Date.now();
        const existingIds = new Set(prev.media.map((m) => m.id));
        const mergedMedia = [
          ...prev.media,
          ...extraMedia.filter((m) => !existingIds.has(m.id)),
        ];
        const prevSeqId = prev.activeSequenceId || 'seq_main';
        const baseSeqs: ProjectSequence[] =
          prev.sequences && prev.sequences.length > 0
            ? prev.sequences.map((s) =>
                s.id === prevSeqId
                  ? {
                      ...s,
                      aspectRatio: prev.aspectRatio,
                      resolution: prev.resolution,
                      tracks: prev.tracks,
                      clips: prev.clips,
                      updatedAt: now,
                    }
                  : s
              )
            : [
                {
                  id: prevSeqId,
                  name: 'Sequence chính',
                  aspectRatio: prev.aspectRatio,
                  fps: prev.fps,
                  resolution: prev.resolution,
                  tracks: prev.tracks,
                  clips: prev.clips,
                  source: 'manual',
                  createdAt: prev.createdAt,
                  updatedAt: now,
                },
              ];

        const newSeqId = generateId(source === 'rhythm_sequence' ? 'seq_rs' : 'seq_ms');
        const nextResolution = getResolutionForAspectRatio(aspectRatio);
        const nextTracks = normalizeProjectTracks(prev.tracks);
        const newSeq: ProjectSequence = {
          id: newSeqId,
          name,
          aspectRatio,
          fps: prev.fps,
          resolution: nextResolution,
          tracks: nextTracks,
          clips,
          source,
          createdAt: now,
          updatedAt: now,
        };

        return {
          ...prev,
          media: mergedMedia,
          aspectRatio,
          resolution: nextResolution,
          tracks: nextTracks,
          clips,
          sequences: [...baseSeqs, newSeq],
          activeSequenceId: newSeqId,
        };
      }, true);
    },
    [commitChange]
  );

  const switchProjectSequence = useCallback(
    (targetSeqId: string) => {
      setSelectedClipIds([]);
      setPlayheadTime(0);
      setIsPlaying(false);

      commitChange((prev) => {
        const seqs = prev.sequences;
        if (!seqs || seqs.length === 0) return prev;
        const currSeqId = prev.activeSequenceId || seqs[0].id;
        if (currSeqId === targetSeqId) return prev;
        const target = seqs.find((s) => s.id === targetSeqId);
        if (!target) return prev;
        const now = Date.now();
        const updatedSeqs = seqs.map((s) =>
          s.id === currSeqId
            ? {
                ...s,
                aspectRatio: prev.aspectRatio,
                resolution: prev.resolution,
                tracks: prev.tracks,
                clips: prev.clips,
                updatedAt: now,
              }
            : s
        );
        return {
          ...prev,
          aspectRatio: target.aspectRatio,
          resolution:
            target.resolution || getResolutionForAspectRatio(target.aspectRatio),
          tracks: normalizeProjectTracks(target.tracks),
          clips: target.clips,
          sequences: updatedSeqs,
          activeSequenceId: target.id,
        };
      }, true);
    },
    [commitChange]
  );

  const totalDuration = getProjectDuration(project.clips);

  return {
    project,
    selectedClipIds,
    setSelectedClipIds,
    playheadTime,
    setPlayheadTime,
    isPlaying,
    setIsPlaying,
    timelineZoom,
    setTimelineZoom,
    snapEnabled,
    setSnapEnabled,
    totalDuration,
    isSaving,
    lastSavedAt,
    canUndo: historyMeta.canUndo,
    canRedo: historyMeta.canRedo,
    undo,
    redo,
    saveProjectNow,
    loadProjectState,
    setProjectName,
    setGlobalColor,
    setAspectRatio,
    addMediaAssets,
    removeMediaAsset,
    addMediaToTimeline,
    addTextClip,
    addMotionTitleClip,
    updateMotionTitleClip,
    addAdjustmentClip,
    addShapeOverlay,
    updateShapeOverlayAsset,
    updateClip,
    setVideoClipSpeed,
    replaceClipMedia,
    updateClipsBatch,
    splitClipAtPlayhead,
    duplicateClip,
    deleteSelectedClips,
    reorderVideoClip,
    reorderLayerClip,
    packVideoClipsSequentially,
    applyTemplateToProject,
    applyMusicSyncSequence,
    switchProjectSequence,
    replaceSubtitleClips,
    mergeSubtitleClips,
    applySubtitleStyleToAll,
    commitChange,
    pushHistorySnapshot,
    toggleTrackMute,
    toggleTrackVisible,
    toggleTrackLocked,
  };
}
