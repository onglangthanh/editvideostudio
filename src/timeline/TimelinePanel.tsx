import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AArrowDown,
  AArrowUp,
  AlignLeft,
  Award,
  Captions,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  FolderPlus,
  Gauge,
  Layers,
  LayoutTemplate,
  Lock,
  Magnet,
  Merge,
  Music,
  Palette,
  PenLine,
  Plus,
  Redo2,
  RefreshCw,
  Scan,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AdjustmentClip,
  AudioClip,
  MediaAsset,
  ProjectSequence,
  TextClip,
  TimelineClip,
  TimelineTrack,
  VideoClip,
} from '../types/studio';
import {
  clamp,
  formatTimecode,
  roundTime,
  snapToGridOrClips,
} from '../utils/timecode';
import { clampVideoSpeed } from '../utils/videoSpeedMath';
import { MusicWaveformCanvas } from './MusicWaveformCanvas';

interface TimelinePanelProps {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  selectedClipIds: string[];
  playheadTime: number;
  totalDuration: number;
  zoom: number; // px per second
  snapEnabled: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onOpenMobileProperties?: () => void;
  onOpenMobileMedia?: () => void;
  onSelectClips: (ids: string[]) => void;
  onSetPlayheadTime: (t: number) => void;
  onSetIsPlaying: (playing: boolean) => void;
  onSetZoom: (z: number) => void;
  onToggleSnap: () => void;
  onToggleTrackMute?: (trackId: string) => void;
  onToggleTrackVisible?: (trackId: string) => void;
  onToggleTrackLocked?: (trackId: string) => void;
  onPushHistorySnapshot?: () => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onSetVideoSpeed?: (clipId: string, speed: number) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onPackVideos: () => void;
  onAddQuickText: () => void;
  onOpenMotionTitleStudio?: () => void;
  onAddAdjustmentLayer?: () => void;
  onOpenAutoCaptions?: () => void;
  onMergeSelectedSubtitles?: () => void;
  onImportTrack?: (trackId: string) => void;
  onOpenOverlayInsert?: () => void;
  onOpenOverlayLocalDevice?: () => void;
  onOpenOverlayDrive?: () => void;
  onReplaceCurrentVideo?: () => void;
  onEditTextClip?: (clip: TextClip) => void;
  onReplaceClip?: (clip: TimelineClip) => void;
  onDeleteClip?: (clipId: string) => void;
  onDropMediaToTimeline: (mediaId: string, startTime: number, targetTrackId?: string) => void;
  onCommitHistorySnapshot?: () => void;
  sequences?: ProjectSequence[];
  activeSequenceId?: string;
  onSwitchSequence?: (sequenceId: string) => void;
  onOpenMusicSync?: () => void;
}

type DragMode = 'move' | 'trim-start' | 'trim-end' | 'fade-in' | 'fade-out' | 'scrub';

interface ActiveDragState {
  mode: DragMode;
  clipId?: string;
  hasDragged?: boolean;
  startClientX: number;
  origStartTime: number;
  origDuration: number;
  origInPoint: number;
  origOutPoint: number;
  origFadeIn: number;
  origFadeOut: number;
  sourceMaxDuration: number;
  isMediaBounded: boolean;
  speed: number;
  currentStartTime: number;
  currentDuration: number;
  currentInPoint: number;
  currentOutPoint: number;
  currentFadeIn: number;
  currentFadeOut: number;
}

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  tracks,
  clips,
  media,
  selectedClipIds,
  playheadTime,
  totalDuration,
  zoom,
  snapEnabled,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onOpenMobileProperties,
  onOpenMobileMedia,
  onSelectClips,
  onSetPlayheadTime,
  onSetIsPlaying,
  onSetZoom,
  onToggleSnap,
  onToggleTrackMute,
  onToggleTrackVisible,
  onToggleTrackLocked,
  onPushHistorySnapshot,
  onUpdateClip,
  onSetVideoSpeed,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onPackVideos,
  onAddQuickText,
  onOpenMotionTitleStudio,
  onAddAdjustmentLayer,
  onOpenAutoCaptions,
  onMergeSelectedSubtitles,
  onImportTrack,
  onOpenOverlayInsert,
  onOpenOverlayLocalDevice,
  onOpenOverlayDrive,
  onReplaceCurrentVideo,
  onEditTextClip,
  onReplaceClip,
  onDeleteClip,
  onDropMediaToTimeline,
  sequences,
  activeSequenceId,
  onSwitchSequence,
  onOpenMusicSync,
}) => {
  const scrollAreaRef = useRef<HTMLDivElement>(null);
  const lanesRef = useRef<HTMLDivElement>(null);
  const musicLaneRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<ActiveDragState | null>(null);
  const volDragActiveRef = useRef<boolean>(false);

  const [isMusicExpanded, setIsMusicExpanded] = useState<boolean>(false);
  const [focusedTrackId, setFocusedTrackId] = useState<string | null>(null);
  const [isMoreToolsOpen, setIsMoreToolsOpen] = useState<boolean>(false);
  const moreToolsRef = useRef<HTMLDivElement | null>(null);
  const [snapLineTime, setSnapLineTime] = useState<number | null>(null);
  const [activeFadeDrag, setActiveFadeDrag] = useState<{
    clipId: string;
    kind: 'fade-in' | 'fade-out';
    value: number;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    clipId: string;
    mode: DragMode;
    startTime: number;
    duration: number;
    inPoint: number;
    outPoint: number;
  } | null>(null);
  const dragRafRef = useRef<number>(0);
  const pendingDragPreviewRef = useRef<{
    clipId: string;
    mode: DragMode;
    startTime: number;
    duration: number;
    inPoint: number;
    outPoint: number;
  } | null>(null);
  const scrubRafRef = useRef<number>(0);
  const pendingScrubTimeRef = useRef<number>(0);

  useEffect(() => {
    return () => {
      if (dragRafRef.current) cancelAnimationFrame(dragRafRef.current);
      if (scrubRafRef.current) cancelAnimationFrame(scrubRafRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isMoreToolsOpen) return;
    const handleOutside = (ev: MouseEvent) => {
      if (moreToolsRef.current && !moreToolsRef.current.contains(ev.target as Node)) {
        setIsMoreToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isMoreToolsOpen]);

  // Scroll vertically so newly expanded Music track is immediately visible
  useEffect(() => {
    if (!isMusicExpanded) return;
    const timer = window.setTimeout(() => {
      const container = scrollAreaRef.current;
      const lane = musicLaneRef.current;
      if (!container || !lane) return;
      const laneBottom = lane.offsetTop + lane.offsetHeight;
      const viewBottom = container.scrollTop + container.clientHeight;
      if (laneBottom > viewBottom) {
        container.scrollTo({
          top: Math.max(0, laneBottom - container.clientHeight + 8),
          behavior: 'smooth',
        });
      }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [isMusicExpanded]);

  const timelineWidthSeconds = Math.max(24, totalDuration + 10);
  const timelineWidthPx = Math.ceil(timelineWidthSeconds * zoom);

  const primarySelectedClip = useMemo(
    () => clips.find((c) => c.id === selectedClipIds[0]) ?? null,
    [clips, selectedClipIds]
  );

  const activeTrackId = useMemo(() => {
    if (primarySelectedClip) return primarySelectedClip.trackId;
    if (focusedTrackId && tracks.some((t) => t.id === focusedTrackId)) {
      return focusedTrackId;
    }
    return tracks.find((t) => t.id === 'track_video')?.id ?? tracks[0]?.id ?? null;
  }, [primarySelectedClip, focusedTrackId, tracks]);

  const isTrackLockedById = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const t of tracks) {
      const tClips = clips.filter((c) => c.trackId === t.id);
      map.set(
        t.id,
        Boolean(t.locked) || (tClips.length > 0 && tClips.every((c) => Boolean(c.locked)))
      );
    }
    return map;
  }, [tracks, clips]);

  const activeTrack = useMemo(
    () => tracks.find((t) => t.id === activeTrackId) ?? null,
    [tracks, activeTrackId]
  );
  const isActiveTrackLocked = activeTrackId
    ? Boolean(isTrackLockedById.get(activeTrackId))
    : false;

  const targetSlowMoVideoClip = useMemo(() => {
    if (primarySelectedClip?.type === 'video' && !primarySelectedClip.locked) {
      const asset = media.find((m) => m.id === primarySelectedClip.mediaId);
      if (!asset || asset.type === 'video') return primarySelectedClip;
    }
    const atPlayhead = clips.find(
      (c): c is VideoClip =>
        c.type === 'video' &&
        !c.locked &&
        playheadTime >= c.startTime - 0.001 &&
        playheadTime < c.startTime + c.duration - 0.001 &&
        (!c.mediaId || media.find((m) => m.id === c.mediaId)?.type !== 'image')
    );
    return atPlayhead ?? null;
  }, [primarySelectedClip, clips, media, playheadTime]);

  const targetSlowMoSpeed = targetSlowMoVideoClip
    ? clampVideoSpeed(targetSlowMoVideoClip.speed)
    : 1;
  const isSlowMoActive = Boolean(targetSlowMoVideoClip && targetSlowMoSpeed < 0.98);

  const musicClips = useMemo(
    () =>
      clips
        .filter((c): c is AudioClip => c.type === 'audio' && c.trackId === 'track_audio')
        .sort((a, b) => a.startTime - b.startTime),
    [clips]
  );

  const activeMusicClip = useMemo(() => {
    const selectedMusic = musicClips.find((c) => selectedClipIds.includes(c.id));
    return selectedMusic ?? musicClips[0] ?? null;
  }, [musicClips, selectedClipIds]);

  const selectedSubtitleCount = useMemo(
    () =>
      clips.filter(
        (c) =>
          selectedClipIds.includes(c.id) &&
          !c.locked &&
          c.type === 'text' &&
          Boolean(c.captionData)
      ).length,
    [clips, selectedClipIds]
  );

  // Ruler ticks adaptive to zoom
  const tickInterval = useMemo(() => {
    if (zoom >= 140) return 0.5;
    if (zoom >= 90) return 1;
    if (zoom >= 45) return 2;
    if (zoom >= 22) return 5;
    if (zoom >= 12) return 10;
    return 15;
  }, [zoom]);

  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let t = 0; t <= timelineWidthSeconds; t = roundTime(t + tickInterval)) {
      arr.push(t);
    }
    return arr;
  }, [timelineWidthSeconds, tickInterval]);

  const timeFromClientX = (clientX: number): number => {
    const el = lanesRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const offsetX = clientX - rect.left;
    return Math.max(0, roundTime(offsetX / zoom));
  };

  const handleFitZoom = () => {
    const el = scrollAreaRef.current;
    const sidebarW = typeof window !== 'undefined' && window.innerWidth < 640 ? 90 : 108;
    const availW = Math.max(200, (el?.clientWidth ?? 800) - sidebarW);
    const span = Math.max(6, totalDuration + 2);
    const fitted = clamp(Math.floor(availW / span), 8, 240);
    onSetZoom(fitted);
  };

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    onSetIsPlaying(false);
    const t = timeFromClientX(e.clientX);
    onSetPlayheadTime(t);
    dragRef.current = {
      mode: 'scrub',
      startClientX: e.clientX,
      origStartTime: t,
      origDuration: 0,
      origInPoint: 0,
      origOutPoint: 0,
      origFadeIn: 0,
      origFadeOut: 0,
      sourceMaxDuration: 0,
      isMediaBounded: false,
      speed: 1,
      currentStartTime: t,
      currentDuration: 0,
      currentInPoint: 0,
      currentOutPoint: 0,
      currentFadeIn: 0,
      currentFadeOut: 0,
    };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handleClipPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    clip: TimelineClip,
    mode: DragMode
  ) => {
    e.stopPropagation();
    if (mode !== 'move') {
      e.preventDefault();
    }
    onSetIsPlaying(false);

    const wasAlreadySelected = selectedClipIds.includes(clip.id);

    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      if (wasAlreadySelected) {
        onSelectClips(selectedClipIds.filter((id) => id !== clip.id));
      } else {
        onSelectClips([...selectedClipIds, clip.id]);
      }
    } else if (!wasAlreadySelected) {
      onSelectClips([clip.id]);
    }

    // On touchscreens, tapping an unselected clip selects it first so horizontal
    // scrolling never accidentally drags random clips.
    if (e.pointerType === 'touch' && mode === 'move' && !wasAlreadySelected) {
      return;
    }

    // Locked template clips can be selected for inspection, never dragged or trimmed
    if (clip.locked) {
      return;
    }

    const asset = media.find((m) => m.id === clip.mediaId);
    const isLooping =
      (clip.type === 'video' && Boolean((clip as VideoClip).loop)) ||
      (clip.type === 'audio' && Boolean((clip as AudioClip).loop));
    const isMediaBounded =
      Boolean(asset && (clip.type === 'video' || clip.type === 'audio')) && !isLooping;
    const sourceMaxDuration = asset ? asset.duration : 600;
    const clipSpeed = clip.type === 'video' ? clampVideoSpeed((clip as VideoClip).speed) : 1;

    const fadeInVal =
      clip.type === 'audio' || clip.type === 'adjustment' ? clip.fadeIn : 0;
    const fadeOutVal =
      clip.type === 'audio' || clip.type === 'adjustment' ? clip.fadeOut : 0;

    if (mode === 'fade-in' || mode === 'fade-out') {
      onPushHistorySnapshot?.();
      setActiveFadeDrag({
        clipId: clip.id,
        kind: mode,
        value: mode === 'fade-in' ? fadeInVal : fadeOutVal,
      });
    }

    dragRef.current = {
      mode,
      clipId: clip.id,
      startClientX: e.clientX,
      origStartTime: clip.startTime,
      origDuration: clip.duration,
      origInPoint: clip.inPoint,
      origOutPoint: clip.outPoint,
      origFadeIn: fadeInVal,
      origFadeOut: fadeOutVal,
      sourceMaxDuration,
      isMediaBounded,
      speed: clipSpeed,
      currentStartTime: clip.startTime,
      currentDuration: clip.duration,
      currentInPoint: clip.inPoint,
      currentOutPoint: clip.outPoint,
      currentFadeIn: fadeInVal,
      currentFadeOut: fadeOutVal,
    };

    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const scheduleDragPreview = (preview: {
    clipId: string;
    mode: DragMode;
    startTime: number;
    duration: number;
    inPoint: number;
    outPoint: number;
  }) => {
    pendingDragPreviewRef.current = preview;
    if (!dragRafRef.current) {
      dragRafRef.current = requestAnimationFrame(() => {
        dragRafRef.current = 0;
        if (pendingDragPreviewRef.current) {
          setDragPreview(pendingDragPreviewRef.current);
        }
      });
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;

    if (drag.mode === 'scrub') {
      pendingScrubTimeRef.current = timeFromClientX(e.clientX);
      if (!scrubRafRef.current) {
        scrubRafRef.current = requestAnimationFrame(() => {
          scrubRafRef.current = 0;
          onSetPlayheadTime(pendingScrubTimeRef.current);
        });
      }
      return;
    }

    if (!drag.clipId) return;

    if (drag.mode === 'fade-in') {
      const dxSec = (e.clientX - drag.startClientX) / zoom;
      const maxFadeIn = Math.max(0, roundTime(drag.origDuration - drag.origFadeOut));
      const nextFadeIn = clamp(Math.round((drag.origFadeIn + dxSec) * 100) / 100, 0, maxFadeIn);
      if (Math.abs(nextFadeIn - drag.currentFadeIn) >= 0.005) {
        drag.hasDragged = true;
        drag.currentFadeIn = nextFadeIn;
        setActiveFadeDrag({ clipId: drag.clipId, kind: 'fade-in', value: nextFadeIn });
        onUpdateClip(drag.clipId, { fadeIn: nextFadeIn }, false);
      }
      return;
    }

    if (drag.mode === 'fade-out') {
      const dxSec = (e.clientX - drag.startClientX) / zoom;
      const maxFadeOut = Math.max(0, roundTime(drag.origDuration - drag.origFadeIn));
      const nextFadeOut = clamp(Math.round((drag.origFadeOut - dxSec) * 100) / 100, 0, maxFadeOut);
      if (Math.abs(nextFadeOut - drag.currentFadeOut) >= 0.005) {
        drag.hasDragged = true;
        drag.currentFadeOut = nextFadeOut;
        setActiveFadeDrag({ clipId: drag.clipId, kind: 'fade-out', value: nextFadeOut });
        onUpdateClip(drag.clipId, { fadeOut: nextFadeOut }, false);
      }
      return;
    }

    if (!drag.hasDragged) {
      if (Math.abs(e.clientX - drag.startClientX) < 3) return;
      drag.hasDragged = true;
    }

    const dxSec = (e.clientX - drag.startClientX) / zoom;
    const otherClips = clips.filter((c) => c.id !== drag.clipId);
    const snapThreshold = 10 / zoom; // 10px tolerance

    if (drag.mode === 'move') {
      const rawStart = Math.max(0, drag.origStartTime + dxSec);
      const snapStart = snapToGridOrClips(
        rawStart,
        otherClips,
        playheadTime,
        snapThreshold,
        snapEnabled
      );
      const snapEnd = snapToGridOrClips(
        rawStart + drag.origDuration,
        otherClips,
        playheadTime,
        snapThreshold,
        snapEnabled
      );

      let finalStart = snapStart.snappedTime;
      let line = snapStart.snapLineTime;
      if (snapEnd.snapLineTime !== null && snapStart.snapLineTime === null) {
        finalStart = Math.max(0, roundTime(snapEnd.snappedTime - drag.origDuration));
        line = snapEnd.snapLineTime;
      }

      setSnapLineTime(line);
      drag.currentStartTime = finalStart;
      scheduleDragPreview({
        clipId: drag.clipId,
        mode: drag.mode,
        startTime: finalStart,
        duration: drag.currentDuration,
        inPoint: drag.currentInPoint,
        outPoint: drag.currentOutPoint,
      });
      return;
    }

    if (drag.mode === 'trim-start') {
      const spd = drag.speed || 1;
      const maxDelta = drag.origDuration - 0.25;
      const minDelta = drag.isMediaBounded
        ? Math.max(-drag.origStartTime, -drag.origInPoint / spd)
        : -drag.origStartTime;
      const delta = clamp(dxSec, minDelta, maxDelta);
      const rawNewStart = roundTime(drag.origStartTime + delta);
      const snap = snapToGridOrClips(
        rawNewStart,
        otherClips,
        playheadTime,
        snapThreshold,
        snapEnabled
      );
      const clampedStart = clamp(
        snap.snappedTime,
        drag.origStartTime + minDelta,
        drag.origStartTime + maxDelta
      );
      const actualDelta = roundTime(clampedStart - drag.origStartTime);
      const newDuration = roundTime(drag.origDuration - actualDelta);
      const newInPoint = drag.isMediaBounded
        ? roundTime(Math.max(0, drag.origInPoint + actualDelta * spd))
        : 0;

      const snappedMatched =
        snap.snapLineTime !== null && Math.abs(clampedStart - snap.snappedTime) < 0.002;
      setSnapLineTime(snappedMatched ? snap.snapLineTime : null);
      drag.currentStartTime = clampedStart;
      drag.currentDuration = newDuration;
      drag.currentInPoint = newInPoint;

      scheduleDragPreview({
        clipId: drag.clipId,
        mode: drag.mode,
        startTime: clampedStart,
        duration: newDuration,
        inPoint: newInPoint,
        outPoint: drag.currentOutPoint,
      });
      return;
    }

    if (drag.mode === 'trim-end') {
      const spd = drag.speed || 1;
      const maxDuration = drag.isMediaBounded
        ? Math.max(0.25, (drag.sourceMaxDuration - drag.origInPoint) / spd)
        : 600;
      const rawNewDuration = clamp(drag.origDuration + dxSec, 0.25, maxDuration);
      const rawEnd = drag.origStartTime + rawNewDuration;
      const snap = snapToGridOrClips(
        rawEnd,
        otherClips,
        playheadTime,
        snapThreshold,
        snapEnabled
      );
      const finalDuration = clamp(
        roundTime(snap.snappedTime - drag.origStartTime),
        0.25,
        maxDuration
      );
      const finalOut = roundTime(drag.origInPoint + finalDuration * spd);

      const snappedMatched =
        snap.snapLineTime !== null &&
        Math.abs(drag.origStartTime + finalDuration - snap.snappedTime) < 0.002;
      setSnapLineTime(snappedMatched ? snap.snapLineTime : null);
      drag.currentDuration = finalDuration;
      drag.currentOutPoint = finalOut;

      scheduleDragPreview({
        clipId: drag.clipId,
        mode: drag.mode,
        startTime: drag.currentStartTime,
        duration: finalDuration,
        inPoint: drag.currentInPoint,
        outPoint: finalOut,
      });
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setSnapLineTime(null);
    setActiveFadeDrag(null);
    if (dragRafRef.current) {
      cancelAnimationFrame(dragRafRef.current);
      dragRafRef.current = 0;
    }
    pendingDragPreviewRef.current = null;
    setDragPreview(null);

    if (drag.mode === 'scrub') {
      if (scrubRafRef.current) {
        cancelAnimationFrame(scrubRafRef.current);
        scrubRafRef.current = 0;
        onSetPlayheadTime(pendingScrubTimeRef.current);
      }
    } else if (drag.mode === 'fade-in' || drag.mode === 'fade-out') {
      // Live updates already applied and history snapshot pushed on pointerDown
    } else if (drag.clipId && drag.hasDragged) {
      const changed =
        drag.currentStartTime !== drag.origStartTime ||
        drag.currentDuration !== drag.origDuration ||
        drag.currentInPoint !== drag.origInPoint ||
        drag.currentOutPoint !== drag.origOutPoint;
      if (changed) {
        onUpdateClip(
          drag.clipId,
          {
            startTime: drag.currentStartTime,
            duration: drag.currentDuration,
            inPoint: drag.currentInPoint,
            outPoint: drag.currentOutPoint,
          },
          true
        );
      }
    }
    dragRef.current = null;
    try {
      (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const canSplitNow = useMemo(() => {
    const target = primarySelectedClip ? [primarySelectedClip] : clips;
    return target.some(
      (c) =>
        !c.locked &&
        playheadTime > c.startTime + 0.08 &&
        playheadTime < c.startTime + c.duration - 0.08
    );
  }, [primarySelectedClip, clips, playheadTime]);

  const trackIcon = (track: TimelineTrack) => {
    if (track.id === 'track_effects' || track.type === 'adjustment') {
      return <Sparkles className="w-3.5 h-3.5 text-violet-300 shrink-0" />;
    }
    if (track.id === 'track_subtitle') {
      return <Captions className="w-3.5 h-3.5 text-[#E8C587] shrink-0" />;
    }
    if (track.id === 'track_overlay') {
      return <Award className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />;
    }
    if (track.id === 'track_overlay_fx' || track.id.startsWith('track_overlay_fx_')) {
      return <Layers className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
    }
    if (track.id === 'track_sound') {
      return <Volume2 className="w-3.5 h-3.5 text-teal-300 shrink-0" />;
    }
    switch (track.type) {
      case 'video':
        return <Film className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />;
      case 'overlay':
        return <Layers className="w-3.5 h-3.5 text-amber-300 shrink-0" />;
      case 'text':
        return <Type className="w-3.5 h-3.5 text-sky-300 shrink-0" />;
      case 'audio':
        return <Music className="w-3.5 h-3.5 text-emerald-300 shrink-0" />;
    }
  };

  const getTrackImportButtonMeta = (track: TimelineTrack) => {
    if (track.id === 'track_effects' || track.type === 'adjustment') {
      return {
        label: 'Thêm Adjustment Layer (Gaussian Blur & LUT màu)',
        kind: 'adjustment' as const,
      };
    }
    if (track.id === 'track_subtitle') {
      return {
        label: 'Mở AI Auto Captions để tạo phụ đề tự động',
        kind: 'subtitle' as const,
      };
    }
    if (track.id === 'track_video') {
      const hasVideo = clips.some(
        (c) => c.trackId === 'track_video' && c.type === 'video'
      );
      return {
        label:
          hasVideo && onReplaceCurrentVideo
            ? 'Thay thế Video hiện tại'
            : 'Nhập Video từ thiết bị',
        kind: 'device' as const,
      };
    }
    if (track.id === 'track_text') {
      return {
        label: 'Chèn thanh Text & nhập nội dung',
        kind: 'text' as const,
      };
    }
    if (track.id === 'track_overlay') {
      return {
        label: 'Chọn PNG / Logo từ Assets ứng dụng',
        kind: 'assets' as const,
      };
    }
    if (track.id === 'track_overlay_fx') {
      return {
        label: 'Chọn Overlay (MP4, MOV, PNG, JPG) từ Assets',
        kind: 'assets' as const,
      };
    }
    if (track.id === 'track_sound') {
      return {
        label: 'Chọn SFX từ Assets ứng dụng',
        kind: 'assets' as const,
      };
    }
    if (track.id === 'track_audio') {
      return {
        label: 'Chọn MP3 từ Assets ứng dụng',
        kind: 'assets' as const,
      };
    }
    return null;
  };

  const cyclePrimaryFade = (kind: 'fadeIn' | 'fadeOut') => {
    if (!primarySelectedClip || primarySelectedClip.locked) return;
    const otherFade =
      kind === 'fadeIn'
        ? primarySelectedClip.fadeOut ?? 0
        : primarySelectedClip.fadeIn ?? 0;
    const maxFade = Math.max(
      0,
      roundTime(Math.min(2, primarySelectedClip.duration - otherFade))
    );
    if (maxFade < 0.05) return;
    const curr =
      kind === 'fadeIn'
        ? primarySelectedClip.fadeIn ?? 0
        : primarySelectedClip.fadeOut ?? 0;
    let next = 0;
    if (curr <= 0.01) {
      next = Math.min(0.5, maxFade);
    } else if (curr < 0.95 && maxFade >= 0.95) {
      next = 1.0;
    } else if (curr < 1.45 && maxFade >= 1.45) {
      next = 1.5;
    } else {
      next = 0;
    }
    onUpdateClip(primarySelectedClip.id, { [kind]: roundTime(next) }, true);
  };

  const updatePrimaryTextColor = (nextColor: string) => {
    if (
      !primarySelectedClip ||
      primarySelectedClip.locked ||
      primarySelectedClip.type !== 'text'
    ) {
      return;
    }
    const tc = primarySelectedClip as TextClip;
    if (tc.lowerThird && tc.lowerThird.lines.length > 0) {
      onUpdateClip(
        tc.id,
        {
          color: nextColor,
          lowerThird: {
            ...tc.lowerThird,
            lines: tc.lowerThird.lines.map((ln) => ({ ...ln, color: nextColor })),
          },
        },
        true
      );
    } else {
      onUpdateClip(tc.id, { color: nextColor }, true);
    }
  };

  const stepPrimaryTextFontSize = (delta: number) => {
    if (
      !primarySelectedClip ||
      primarySelectedClip.locked ||
      primarySelectedClip.type !== 'text'
    ) {
      return;
    }
    const tc = primarySelectedClip as TextClip;
    if (tc.lowerThird && tc.lowerThird.lines.length > 0) {
      const baseSize = tc.lowerThird.lines[0]?.fontSize || tc.fontSize || 36;
      const nextBase = clamp(Math.round(baseSize + delta), 12, 140);
      const ratio = nextBase / Math.max(12, baseSize);
      onUpdateClip(
        tc.id,
        {
          fontSize: clamp(Math.round((tc.fontSize || baseSize) * ratio), 12, 140),
          lowerThird: {
            ...tc.lowerThird,
            lines: tc.lowerThird.lines.map((ln) => ({
              ...ln,
              fontSize: clamp(Math.round(ln.fontSize * ratio), 12, 140),
            })),
          },
        },
        true
      );
    } else {
      const nextSize = clamp(Math.round((tc.fontSize || 48) + delta), 14, 140);
      onUpdateClip(tc.id, { fontSize: nextSize }, true);
    }
  };

  const getClipMenuMeta = (clip: TimelineClip) => {
    if (clip.type === 'video') {
      return {
        badge: 'Video',
        badgeClass: 'bg-[#D4A359]/18 text-[#E8C587] border-[#D4A359]/40',
        label: clip.name,
      };
    }
    if (clip.type === 'text') {
      if (clip.motionTitle) {
        return {
          badge: 'Motion Title',
          badgeClass: 'bg-[#D4A359]/20 text-[#E8C587] border-[#D4A359]/45',
          label: clip.text || clip.name,
        };
      }
      if (clip.captionData) {
        return {
          badge: 'Phụ đề',
          badgeClass: 'bg-cyan-500/15 text-cyan-200 border-cyan-400/35',
          label: clip.text || clip.name,
        };
      }
      return {
        badge: 'Text',
        badgeClass: 'bg-sky-500/15 text-sky-200 border-sky-400/35',
        label: clip.text || clip.name,
      };
    }
    if (clip.type === 'overlay') {
      return clip.trackId === 'track_overlay'
        ? {
            badge: 'Logo',
            badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
            label: clip.name,
          }
        : {
            badge: 'Overlay',
            badgeClass: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
            label: clip.name,
          };
    }
    if (clip.type === 'adjustment') {
      return {
        badge: 'Adjustment',
        badgeClass: 'bg-violet-500/20 text-violet-200 border-violet-400/40',
        label: clip.name,
      };
    }
    return clip.trackId === 'track_sound'
      ? {
          badge: 'Sound',
          badgeClass: 'bg-teal-500/15 text-teal-200 border-teal-400/35',
          label: clip.name,
        }
      : {
          badge: 'Music',
          badgeClass: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
          label: clip.name,
        };
  };

  return (
    <div className="flex flex-col h-full bg-[#111317] border-t border-white/10 select-none overflow-hidden">
      {/* Sequence Switcher Bar (shown when project has multiple sequences) */}
      {sequences && sequences.length > 1 && onSwitchSequence && (
        <div className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1 border-b border-white/8 bg-[#0E1014] overflow-x-auto shrink-0">
          <span className="text-[10px] uppercase tracking-wider text-zinc-500 mr-1 whitespace-nowrap shrink-0">
            Sequence:
          </span>
          {sequences.map((seq) => {
            const active = (activeSequenceId || sequences[0].id) === seq.id;
            return (
              <button
                key={seq.id}
                type="button"
                onClick={() => onSwitchSequence(seq.id)}
                className={`min-h-[26px] px-2.5 py-0.5 rounded-md text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#D4A359] text-black font-semibold'
                    : 'bg-white/6 hover:bg-white/12 text-zinc-300'
                }`}
              >
                {seq.name}
              </button>
            );
          })}
        </div>
      )}

      {/* Mobile Top Timeline Bar: Pure Icon-Only Quick Edit + History + Zoom */}
      <div className="flex sm:hidden items-center justify-between gap-1 px-2 py-1 border-b border-white/8 bg-[#14161B] shrink-0">
        <div className="flex items-center gap-1 min-w-0">
          {onUndo && (
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Hoàn tác"
              aria-label="Hoàn tác"
              className="min-w-[32px] min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-white/10 disabled:opacity-30 text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onRedo && (
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Làm lại"
              aria-label="Làm lại"
              className="min-w-[32px] min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-white/10 disabled:opacity-30 text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={!canSplitNow}
            onClick={onSplitAtPlayhead}
            title="Chia clip tại Playhead"
            aria-label="Chia clip"
            className="min-w-[32px] min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-white/10 disabled:opacity-30 disabled:cursor-not-allowed text-[#D4A359] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Scissors className="w-3.5 h-3.5" />
          </button>
          {onReplaceClip && (
            <button
              type="button"
              disabled={
                !primarySelectedClip ||
                Boolean(primarySelectedClip.locked) ||
                primarySelectedClip.type === 'adjustment'
              }
              onClick={() => {
                if (
                  primarySelectedClip &&
                  !primarySelectedClip.locked &&
                  primarySelectedClip.type !== 'adjustment'
                ) {
                  onReplaceClip(primarySelectedClip);
                }
              }}
              title="Thay thế video / nội dung clip đang chọn"
              aria-label="Thay thế"
              className="min-w-[32px] min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-[#D4A359]/35 disabled:border-white/10 disabled:opacity-30 disabled:cursor-not-allowed text-[#FDE68A] flex items-center justify-center cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={selectedClipIds.length === 0 || Boolean(primarySelectedClip?.locked)}
            onClick={() => {
              if (primarySelectedClip && !primarySelectedClip.locked && onDeleteClip) {
                onDeleteClip(primarySelectedClip.id);
              } else {
                onDeleteSelected();
              }
            }}
            title="Xóa clip đang chọn"
            aria-label="Xóa clip"
            className="min-w-[32px] min-h-[34px] rounded-lg bg-red-500/12 hover:bg-red-500/22 border border-red-400/35 disabled:border-white/10 disabled:bg-[#1E222B] disabled:opacity-30 disabled:cursor-not-allowed text-red-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {onToggleTrackLocked && (
            <button
              type="button"
              disabled={!activeTrackId}
              onClick={() => {
                if (activeTrackId) onToggleTrackLocked(activeTrackId);
              }}
              aria-pressed={isActiveTrackLocked}
              aria-label={
                activeTrack
                  ? isActiveTrackLocked
                    ? `Mở khóa layer ${activeTrack.label}`
                    : `Khóa layer ${activeTrack.label}`
                  : 'Khóa / Mở khóa layer'
              }
              title={
                activeTrack
                  ? isActiveTrackLocked
                    ? `Mở khóa layer ${activeTrack.label}`
                    : `Khóa layer ${activeTrack.label}`
                  : 'Khóa / Mở khóa layer'
              }
              className={`min-w-[32px] min-h-[34px] rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                isActiveTrackLocked
                  ? 'bg-amber-400/25 hover:bg-amber-400/35 border-amber-400/65 text-amber-300'
                  : 'bg-[#1E222B] hover:bg-[#282D38] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              {isActiveTrackLocked ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleFitZoom}
            aria-label="Vừa khung timeline"
            title="Thu vừa toàn bộ Timeline"
            className="min-w-[32px] min-h-[34px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-white/10 text-[#D4A359] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Scan className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSetZoom(Math.max(8, Math.round(zoom * 0.8)))}
            aria-label="Thu nhỏ timeline"
            title="Thu nhỏ Timeline"
            className="min-w-[30px] min-h-[34px] flex items-center justify-center rounded-lg bg-[#1E222B] border border-white/10 text-[#D1D5DB] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onSetZoom(Math.min(240, Math.round(zoom * 1.25)))}
            aria-label="Phóng to timeline"
            title="Phóng to Timeline"
            className="min-w-[30px] min-h-[34px] flex items-center justify-center rounded-lg bg-[#1E222B] border border-white/10 text-[#D1D5DB] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Desktop Timeline Action Bar */}
      <div className="hidden sm:flex relative items-center justify-between gap-2 px-3 py-1.5 border-b border-white/8 bg-[#14161B] shrink-0">
        <div className="flex items-center gap-1 min-w-0">

          <button
            type="button"
            disabled={!canSplitNow}
            onClick={onSplitAtPlayhead}
            title="Chia clip tại vị trí Playhead (S)"
            aria-label="Chia clip"
            className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#1E222B] hover:bg-[#282D38] disabled:opacity-35 disabled:cursor-not-allowed text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5 text-[#D4A359]" />
            <span className="hidden md:inline">Chia</span>
          </button>

          <button
            type="button"
            disabled={!primarySelectedClip}
            onClick={onDuplicateSelected}
            title="Nhân bản clip đang chọn"
            aria-label="Nhân bản clip"
            className="min-h-[38px] px-2 py-1 rounded-lg bg-[#1E222B] hover:bg-[#282D38] disabled:opacity-35 disabled:cursor-not-allowed text-xs text-[#E5E7EB] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Nhân bản</span>
          </button>

          <button
            type="button"
            disabled={selectedClipIds.length === 0}
            onClick={onDeleteSelected}
            title="Xóa clip đang chọn (Delete)"
            aria-label="Xóa clip"
            className="min-h-[38px] px-2 py-1 rounded-lg bg-[#1E222B] hover:bg-red-500/20 disabled:opacity-35 disabled:cursor-not-allowed text-xs text-red-300 flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span className="hidden lg:inline">Xóa</span>
          </button>

          {selectedSubtitleCount >= 2 && onMergeSelectedSubtitles && (
            <button
              type="button"
              onClick={onMergeSelectedSubtitles}
              title="Gộp các đoạn phụ đề đang chọn"
              className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-[#D4A359]/45 text-xs font-semibold text-[#E8C587] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Merge className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Gộp ({selectedSubtitleCount})</span>
            </button>
          )}

          <button
            type="button"
            disabled={!targetSlowMoVideoClip || !onSetVideoSpeed}
            onClick={() => {
              if (!targetSlowMoVideoClip || !onSetVideoSpeed) return;
              const nextSpeed = isSlowMoActive ? 1 : 0.5;
              onSetVideoSpeed(targetSlowMoVideoClip.id, nextSpeed);
              if (!selectedClipIds.includes(targetSlowMoVideoClip.id)) {
                onSelectClips([targetSlowMoVideoClip.id]);
              }
            }}
            title={
              targetSlowMoVideoClip
                ? isSlowMoActive
                  ? `Đang bật Slow Motion (${Math.round(targetSlowMoSpeed * 100)}%) — Nhấn để về 100%`
                  : 'Slow Motion 50% (0.5x) cho video'
                : 'Chọn hoặc đặt Playhead lên video để bật Slow Motion 50%'
            }
            aria-label="Slow Motion 50%"
            aria-pressed={isSlowMoActive}
            className={`hidden sm:flex min-h-[38px] px-2.5 py-1 rounded-lg text-xs font-medium items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-35 disabled:cursor-not-allowed ${
              isSlowMoActive
                ? 'bg-[#D4A359]/25 text-[#E8C587] border border-[#D4A359]/60'
                : 'bg-[#1E222B] hover:bg-[#282D38] text-[#E5E7EB] border border-white/10'
            }`}
          >
            <Gauge
              className={`w-3.5 h-3.5 shrink-0 ${
                isSlowMoActive ? 'text-[#E8C587]' : 'text-[#D4A359]'
              }`}
            />
            <span className="hidden md:inline">Slow</span>
            <span className="font-mono-tabular">
              {isSlowMoActive ? `${Math.round(targetSlowMoSpeed * 100)}%` : '50%'}
            </span>
          </button>

          {/* Progressive Disclosure Overflow Menu for secondary timeline utilities */}
          <div ref={moreToolsRef} className="relative shrink-0">
            <button
              type="button"
              onClick={() => setIsMoreToolsOpen((v) => !v)}
              aria-expanded={isMoreToolsOpen}
              className={`min-h-[38px] px-2.5 py-1 rounded-lg border text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                isMoreToolsOpen
                  ? 'bg-[#D4A359]/20 border-[#D4A359]/50 text-[#E8C587]'
                  : 'bg-[#1E222B] hover:bg-[#282D38] border-white/10 text-[#E5E7EB]'
              }`}
            >
              <span>Công cụ</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>

            {isMoreToolsOpen && (
              <div className="absolute left-0 top-full mt-1.5 w-60 rounded-xl bg-[#181B22] border border-white/12 shadow-2xl p-1.5 z-40 space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    onPackVideos();
                    setIsMoreToolsOpen(false);
                  }}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-white/8 text-left text-xs text-[#E5E7EB] flex items-center gap-2 cursor-pointer"
                >
                  <AlignLeft className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                  <span>Nối liền Video (xóa khoảng trống)</span>
                </button>

                {onSetVideoSpeed && (
                  <button
                    type="button"
                    disabled={!targetSlowMoVideoClip}
                    onClick={() => {
                      if (!targetSlowMoVideoClip) return;
                      const nextSpeed = isSlowMoActive ? 1 : 0.5;
                      onSetVideoSpeed(targetSlowMoVideoClip.id, nextSpeed);
                      if (!selectedClipIds.includes(targetSlowMoVideoClip.id)) {
                        onSelectClips([targetSlowMoVideoClip.id]);
                      }
                      setIsMoreToolsOpen(false);
                    }}
                    className="sm:hidden w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-white/8 disabled:opacity-40 text-left text-xs text-[#E5E7EB] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Gauge className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                      <span>Slow Motion 50%</span>
                    </span>
                    <span className="text-[10px] font-mono-tabular text-[#E8C587]">
                      {isSlowMoActive ? 'Đang bật' : 'Tắt'}
                    </span>
                  </button>
                )}

                {onAddAdjustmentLayer && (
                  <button
                    type="button"
                    onClick={() => {
                      onAddAdjustmentLayer();
                      setIsMoreToolsOpen(false);
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-white/8 text-left text-xs text-violet-200 flex items-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-violet-300 shrink-0" />
                    <span>+ Lớp Adjustment (Blur &amp; LUT)</span>
                  </button>
                )}

                {onOpenMusicSync && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenMusicSync();
                      setIsMoreToolsOpen(false);
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-white/8 text-left text-xs text-[#E8C587] flex items-center gap-2 cursor-pointer"
                  >
                    <Music className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                    <span>Mở Auto Beat (Super Editor)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onToggleSnap();
                    setIsMoreToolsOpen(false);
                  }}
                  className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg hover:bg-white/8 text-left text-xs text-[#E5E7EB] flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Magnet
                      className={`w-3.5 h-3.5 shrink-0 ${
                        snapEnabled ? 'text-[#D4A359]' : 'text-[#9CA3AF]'
                      }`}
                    />
                    <span>Hít mốc thời gian (Snap)</span>
                  </span>
                  <span
                    className={`text-[10px] font-semibold ${
                      snapEnabled ? 'text-emerald-400' : 'text-[#9CA3AF]'
                    }`}
                  >
                    {snapEnabled ? 'Bật' : 'Tắt'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Timeline Zoom & Fit Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {onToggleTrackLocked && (
            <button
              type="button"
              disabled={!activeTrackId}
              onClick={() => {
                if (activeTrackId) onToggleTrackLocked(activeTrackId);
              }}
              aria-pressed={isActiveTrackLocked}
              aria-label={
                activeTrack
                  ? isActiveTrackLocked
                    ? `Mở khóa layer ${activeTrack.label}`
                    : `Khóa layer ${activeTrack.label}`
                  : 'Khóa / Mở khóa layer'
              }
              title={
                activeTrack
                  ? isActiveTrackLocked
                    ? `Mở khóa layer ${activeTrack.label}`
                    : `Khóa layer ${activeTrack.label}`
                  : 'Khóa / Mở khóa layer'
              }
              className={`min-w-[36px] min-h-[36px] rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                isActiveTrackLocked
                  ? 'bg-amber-400/25 hover:bg-amber-400/35 border-amber-400/65 text-amber-300'
                  : 'bg-[#1E222B] hover:bg-[#282D38] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              {isActiveTrackLocked ? (
                <Lock className="w-3.5 h-3.5" />
              ) : (
                <Unlock className="w-3.5 h-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={handleFitZoom}
            title="Thu vừa toàn bộ Timeline vào màn hình"
            aria-label="Vừa khung timeline"
            className="min-h-[36px] px-2 rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-white/10 text-[11px] text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Scan className="w-3.5 h-3.5 text-[#D4A359]" />
            <span className="hidden md:inline">Vừa khung</span>
          </button>
          <button
            type="button"
            onClick={() => onSetZoom(Math.max(8, Math.round(zoom * 0.8)))}
            title="Thu nhỏ Timeline"
            aria-label="Thu nhỏ timeline"
            className="min-w-[30px] min-h-[34px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-[#1E222B] cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <input
            type="range"
            min={8}
            max={240}
            step={2}
            value={zoom}
            onChange={(e) => onSetZoom(Number(e.target.value))}
            className="hidden sm:block studio-slider w-16 md:w-20"
            aria-label="Phóng to thu nhỏ timeline"
          />
          <button
            type="button"
            onClick={() => onSetZoom(Math.min(240, Math.round(zoom * 1.25)))}
            title="Phóng to Timeline"
            aria-label="Phóng to timeline"
            className="min-w-[30px] min-h-[34px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-[#1E222B] cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Non-overlapping Contextual Menu for Selected Timeline Clip */}
      {primarySelectedClip &&
        (() => {
          const clipMeta = getClipMenuMeta(primarySelectedClip);
          const isLocked = Boolean(primarySelectedClip.locked);
          const isVideoClip = primarySelectedClip.type === 'video';
          const isVideoMuted = isVideoClip
            ? (primarySelectedClip as VideoClip).muted
            : false;
          const isTextClip = primarySelectedClip.type === 'text';

          const selectedTextClip = isTextClip ? (primarySelectedClip as TextClip) : null;
          const currentFadeIn = primarySelectedClip.fadeIn ?? 0;
          const currentFadeOut = primarySelectedClip.fadeOut ?? 0;
          const isFadeInActive = currentFadeIn > 0.01;
          const isFadeOutActive = currentFadeOut > 0.01;
          const currentTextColor =
            selectedTextClip?.lowerThird?.lines?.[0]?.color ||
            selectedTextClip?.color ||
            '#F5F5F7';
          const currentFontSize =
            selectedTextClip?.lowerThird?.lines?.[0]?.fontSize ||
            selectedTextClip?.fontSize ||
            48;

          return (
            <div
              role="region"
              aria-label="Menu thao tác nhanh cho đối tượng trên Timeline"
              className="hidden sm:flex px-3 py-2 border-b border-white/10 bg-[#171A21] flex-wrap items-center justify-between gap-2.5 shrink-0"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span
                  className={`px-2 py-0.5 rounded-md border text-[10px] font-semibold uppercase tracking-wide shrink-0 ${clipMeta.badgeClass}`}
                >
                  {clipMeta.badge}
                </span>
                <span className="text-xs font-semibold text-[#F5F5F7] truncate max-w-[140px] sm:max-w-[230px]">
                  {clipMeta.label}
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-[#0D0E12] border border-white/10 text-[11px] font-mono-tabular text-[#D1D5DB] shrink-0">
                  {primarySelectedClip.duration.toFixed(1)}s
                </span>

                {!isLocked ? (
                  <div className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0">
                    {/* Fade In */}
                    <button
                      type="button"
                      onClick={() => cyclePrimaryFade('fadeIn')}
                      aria-label="Fade In"
                      aria-pressed={isFadeInActive}
                      title={
                        isFadeInActive
                          ? `Fade In: ${currentFadeIn.toFixed(1)}s (Nhấn để đổi)`
                          : 'Fade In (Nhấn để bật)'
                      }
                      className={`min-w-[32px] min-h-[32px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                        isFadeInActive
                          ? 'bg-[#D4A359]/22 border-[#D4A359]/60 text-[#E8C587]'
                          : 'bg-[#1E222B] hover:bg-[#282D38] border-white/10 text-[#E5E7EB]'
                      }`}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      >
                        <path d="M3 19h18" />
                        <path
                          d="M3 19C9 19 14 11 21 5v14H3Z"
                          fill="currentColor"
                          fillOpacity={0.22}
                          stroke="none"
                        />
                        <path d="M3 19C9 19 14 11 21 5" />
                        <path d="M21 5v14" />
                      </svg>
                    </button>

                    {/* Fade Out */}
                    <button
                      type="button"
                      onClick={() => cyclePrimaryFade('fadeOut')}
                      aria-label="Fade Out"
                      aria-pressed={isFadeOutActive}
                      title={
                        isFadeOutActive
                          ? `Fade Out: ${currentFadeOut.toFixed(1)}s (Nhấn để đổi)`
                          : 'Fade Out (Nhấn để bật)'
                      }
                      className={`min-w-[32px] min-h-[32px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                        isFadeOutActive
                          ? 'bg-[#D4A359]/22 border-[#D4A359]/60 text-[#E8C587]'
                          : 'bg-[#1E222B] hover:bg-[#282D38] border-white/10 text-[#E5E7EB]'
                      }`}
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={2}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      >
                        <path d="M3 19h18" />
                        <path
                          d="M3 5c7 6 12 14 18 14H3V5Z"
                          fill="currentColor"
                          fillOpacity={0.22}
                          stroke="none"
                        />
                        <path d="M3 5c7 6 12 14 18 14" />
                        <path d="M3 5v14" />
                      </svg>
                    </button>

                    {/* Text Color Picker */}
                    <label
                      title={
                        isTextClip
                          ? `Chọn màu chữ (${currentTextColor})`
                          : 'Chọn đối tượng chữ để đổi màu'
                      }
                      aria-label="Chọn màu chữ"
                      className={`relative min-w-[32px] min-h-[32px] rounded-lg border flex flex-col items-center justify-center gap-0.5 transition-colors ${
                        isTextClip
                          ? 'bg-[#1E222B] hover:bg-[#282D38] border-white/10 text-[#E5E7EB] cursor-pointer'
                          : 'bg-[#1E222B] border-white/10 text-[#E5E7EB] opacity-35 cursor-not-allowed'
                      }`}
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span
                        className="w-3.5 h-[2.5px] rounded-full border border-white/20"
                        style={{ backgroundColor: currentTextColor }}
                      />
                      <input
                        type="color"
                        disabled={!isTextClip}
                        value={currentTextColor}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => updatePrimaryTextColor(e.target.value)}
                        aria-label="Chọn màu chữ"
                        className="sr-only"
                      />
                    </label>

                    {/* Decrease Font Size */}
                    <button
                      type="button"
                      disabled={!isTextClip}
                      onClick={() => stepPrimaryTextFontSize(-4)}
                      aria-label="Giảm cỡ chữ"
                      title={
                        isTextClip
                          ? `Giảm cỡ chữ (${currentFontSize}px)`
                          : 'Chọn đối tượng chữ để chỉnh cỡ chữ'
                      }
                      className="min-w-[32px] min-h-[32px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] disabled:opacity-35 disabled:cursor-not-allowed border border-white/10 text-[#E5E7EB] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <AArrowDown className="w-3.5 h-3.5" />
                    </button>

                    {/* Increase Font Size */}
                    <button
                      type="button"
                      disabled={!isTextClip}
                      onClick={() => stepPrimaryTextFontSize(4)}
                      aria-label="Tăng cỡ chữ"
                      title={
                        isTextClip
                          ? `Tăng cỡ chữ (${currentFontSize}px)`
                          : 'Chọn đối tượng chữ để chỉnh cỡ chữ'
                      }
                      className="min-w-[32px] min-h-[32px] rounded-lg bg-[#1E222B] hover:bg-[#282D38] disabled:opacity-35 disabled:cursor-not-allowed border border-white/10 text-[#E5E7EB] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <AArrowUp className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <span className="px-2 py-0.5 rounded-md bg-[#1E222B] border border-white/10 text-[11px] text-[#9CA3AF] flex items-center gap-1 shrink-0">
                    <Lock className="w-3 h-3 text-[#D4A359]" />
                    <span>Đã khóa</span>
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {isTextClip && onEditTextClip && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => onEditTextClip(primarySelectedClip)}
                    title="Chỉnh sửa nội dung & kiểu chữ"
                    aria-label="Chỉnh sửa nội dung & kiểu chữ"
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-sky-500/15 hover:bg-sky-500/25 disabled:opacity-40 disabled:cursor-not-allowed border border-sky-400/40 text-sky-200 flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <PenLine className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}

                {isVideoClip && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() =>
                      onUpdateClip(
                        primarySelectedClip.id,
                        { muted: !isVideoMuted },
                        true
                      )
                    }
                    aria-pressed={isVideoMuted}
                    aria-label={isVideoMuted ? 'Bật lại âm thanh gốc của Video' : 'Tắt tiếng âm thanh gốc của Video'}
                    title={
                      isVideoMuted
                        ? 'Bật lại âm thanh gốc của Video'
                        : 'Tắt tiếng âm thanh gốc của Video'
                    }
                    className={`min-w-[36px] min-h-[36px] rounded-xl border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isVideoMuted
                        ? 'bg-amber-500/22 hover:bg-amber-500/30 border-amber-400/50 text-amber-200'
                        : 'bg-[#1E222B] hover:bg-[#282D38] border-white/15 text-[#F5F5F7]'
                    }`}
                  >
                    {isVideoMuted ? (
                      <Volume2 className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                    )}
                  </button>
                )}

                {onReplaceClip && primarySelectedClip.type !== 'adjustment' && (
                  <button
                    type="button"
                    disabled={isLocked}
                    onClick={() => onReplaceClip(primarySelectedClip)}
                    title="Thay thế đối tượng bằng tệp hoặc mẫu khác"
                    aria-label="Thay thế đối tượng"
                    className="min-w-[36px] min-h-[36px] rounded-xl bg-[#D4A359]/15 hover:bg-[#D4A359]/25 disabled:opacity-40 disabled:cursor-not-allowed border border-[#D4A359]/45 text-[#FDE68A] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  disabled={isLocked}
                  onClick={() =>
                    onDeleteClip
                      ? onDeleteClip(primarySelectedClip.id)
                      : onDeleteSelected()
                  }
                  title="Xóa bỏ đối tượng này khỏi Timeline"
                  aria-label="Xóa bỏ đối tượng"
                  className="min-w-[36px] min-h-[36px] rounded-xl bg-red-500/12 hover:bg-red-500/24 disabled:opacity-40 disabled:cursor-not-allowed border border-red-400/35 text-red-200 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                </button>

                {onOpenMobileProperties && (
                  <button
                    type="button"
                    onClick={onOpenMobileProperties}
                    title="Thuộc tính"
                    aria-label="Thuộc tính"
                    className="lg:hidden min-w-[36px] min-h-[36px] rounded-xl bg-[#1E222B] hover:bg-[#282D38] border border-white/12 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <Sliders className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onSelectClips([])}
                  aria-label="Đóng menu đối tượng"
                  title="Bỏ chọn đối tượng"
                  className="min-w-[34px] min-h-[34px] rounded-xl hover:bg-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          );
        })()}

      {/* Tracks + Unified Scrollable Timeline Canvas (sticky left headers + sticky top ruler) */}
      <div
        ref={scrollAreaRef}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.15 : 0.87;
            onSetZoom(clamp(Math.round(zoom * factor), 8, 240));
          }
        }}
        className="flex-1 min-h-0 overflow-auto relative bg-[#0D0E12]"
      >
        <div className="min-w-full w-max flex flex-col">
          {/* Sticky Top Row: Playhead Timecode + Time Ruler */}
          <div className="sticky top-0 z-30 flex bg-[#14161B] border-b border-white/10 shrink-0">
            <div className="sticky left-0 z-40 w-[122px] sm:w-[148px] shrink-0 h-7 border-r border-white/10 bg-[#14161B] px-1.5 sm:px-2 flex items-center text-[10.5px] sm:text-[11px] font-mono-tabular text-[#D4A359]">
              {formatTimecode(playheadTime)}
            </div>
            <div
              ref={lanesRef}
              onPointerDown={handleRulerPointerDown}
              style={{ width: `${timelineWidthPx}px` }}
              className="h-7 relative cursor-ew-resize touch-none bg-[#14161B] shrink-0"
            >
              {ticks.map((t) => (
                <div
                  key={t}
                  style={{ left: `${t * zoom}px` }}
                  className="absolute top-0 bottom-0 border-l border-white/15 pl-1 flex items-center"
                >
                  <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                    {tickInterval < 1 ? formatTimecode(t, true) : formatTimecode(t, false)}
                  </span>
                </div>
              ))}

              {/* Ruler Playhead Head */}
              <div
                style={{ left: `${playheadTime * zoom}px` }}
                className="absolute top-0 bottom-0 w-[2px] bg-[#D4A359] pointer-events-none z-20"
              >
                <div className="w-3 h-3 -ml-[5px] bg-[#D4A359] rotate-45 -mt-1 rounded-[1px]" />
              </div>
            </div>
          </div>

          {/* Body Row: Sticky Left Track Headers + Right Track Lanes */}
          <div className="flex relative">
            {/* Sticky Left Track Headers */}
            <div className="sticky left-0 z-20 w-[122px] sm:w-[148px] shrink-0 border-r border-white/10 bg-[#14161B] py-1">
              {tracks.map((track) => {
                const importMeta = onImportTrack ? getTrackImportButtonMeta(track) : null;
                const isMusicTrack = track.id === 'track_audio';
                const isOverlayFxTrack =
                  track.id === 'track_overlay_fx' || track.id.startsWith('track_overlay_fx_');
                const expandedMusic = isMusicTrack && isMusicExpanded;
                const isMusicTrackMuted = Boolean(track.muted);
                const isTrackVisible = track.visible !== false;
                const isTrackLocked = Boolean(isTrackLockedById.get(track.id));
                const isFocusedTrack = activeTrackId === track.id;
                const musicVolumePct = activeMusicClip
                  ? Math.round(activeMusicClip.volume * 100)
                  : 65;

                const btnSizeClass =
                  isMusicTrack || isOverlayFxTrack
                    ? 'w-[21px] h-6 sm:w-[25px] sm:h-7'
                    : 'w-6 h-6 sm:w-7 sm:h-7';

                const renderVisibilityBtn = () =>
                  onToggleTrackVisible ? (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleTrackVisible(track.id);
                      }}
                      aria-pressed={!isTrackVisible}
                      title={
                        isTrackVisible
                          ? `Ẩn tác dụng của track ${track.label} lên video`
                          : `Bật hiển thị track ${track.label} lên video`
                      }
                      aria-label={
                        isTrackVisible
                          ? `Ẩn track ${track.label}`
                          : `Hiện track ${track.label}`
                      }
                      className={`${btnSizeClass} rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        !isTrackVisible
                          ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-400/45 text-rose-300'
                          : 'bg-white/5 hover:bg-white/12 border-white/10 text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      {isTrackVisible ? (
                        <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      ) : (
                        <EyeOff className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      )}
                    </button>
                  ) : null;

                const renderMusicExpandBtn = () =>
                  isMusicTrack ? (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setIsMusicExpanded((prev) => !prev);
                      }}
                      aria-expanded={isMusicExpanded}
                      title={
                        isMusicExpanded
                          ? 'Thu gọn track Music'
                          : isMusicTrackMuted
                          ? 'Mở rộng track Music (Đang tắt tiếng)'
                          : 'Mở rộng trình chỉnh sửa Music (Sóng âm, Fade, Âm lượng)'
                      }
                      aria-label={
                        isMusicExpanded ? 'Thu gọn track Music' : 'Mở rộng track Music'
                      }
                      className={`${btnSizeClass} rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                        isMusicExpanded
                          ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                          : isMusicTrackMuted
                          ? 'bg-red-500/20 hover:bg-red-500/30 border-red-400/45 text-red-300'
                          : 'bg-emerald-500/15 hover:bg-emerald-500/30 border-emerald-400/35 text-emerald-300'
                      }`}
                    >
                      {isMusicExpanded ? (
                        <ChevronUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      ) : (
                        <ChevronDown className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      )}
                    </button>
                  ) : null;

                const renderImportBtn = () =>
                  importMeta && (onImportTrack || (track.id === 'track_video' && onReplaceCurrentVideo)) ? (
                    <button
                      type="button"
                      disabled={isTrackLocked}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (isTrackLocked) return;
                        if (track.id === 'track_video' && onReplaceCurrentVideo) {
                          onReplaceCurrentVideo();
                          return;
                        }
                        onImportTrack?.(track.id);
                      }}
                      title={
                        isTrackLocked
                          ? `Track ${track.label} đang khóa — mở khóa để thêm`
                          : importMeta.label
                      }
                      aria-label={importMeta.label}
                      className={`${btnSizeClass} rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                        importMeta.kind === 'device' || importMeta.kind === 'subtitle'
                          ? 'bg-[#D4A359]/15 hover:bg-[#D4A359] border-[#D4A359]/40 text-[#E8C587] hover:text-[#0B0C0E]'
                          : importMeta.kind === 'text'
                          ? 'bg-sky-500/15 hover:bg-sky-400 border-sky-400/35 text-sky-300 hover:text-[#0B0C0E]'
                          : importMeta.kind === 'adjustment'
                          ? 'bg-violet-500/15 hover:bg-violet-400 border-violet-400/35 text-violet-200 hover:text-[#0B0C0E]'
                          : 'bg-white/5 hover:bg-[#D4A359] border-white/10 text-[#E5E7EB] hover:text-[#0B0C0E]'
                      }`}
                    >
                      {importMeta.kind === 'device' ? (
                        <Upload className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      ) : importMeta.kind === 'subtitle' ? (
                        <Sparkles className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      ) : importMeta.kind === 'text' || importMeta.kind === 'adjustment' ? (
                        <Plus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      ) : (
                        <FolderPlus className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      )}
                    </button>
                  ) : null;

                return (
                  <div
                    key={track.id}
                    onClick={() => {
                      setFocusedTrackId(track.id);
                      if (primarySelectedClip && primarySelectedClip.trackId !== track.id) {
                        onSelectClips([]);
                      }
                    }}
                    className={`${
                      isMusicTrack ? 'px-1.5 sm:px-2' : 'px-1.5 sm:px-2'
                    } border-b border-white/5 last:border-b-0 transition-[height,background-color] duration-200 ease-out overflow-hidden cursor-pointer ${
                      expandedMusic
                        ? 'h-[136px] sm:h-[148px] py-1.5 sm:py-2 flex flex-col justify-between'
                        : 'h-10 flex items-center'
                    } ${
                      isTrackLocked
                        ? 'bg-amber-400/25 border-l-2 border-l-amber-400'
                        : !isTrackVisible
                        ? 'bg-[#0F1115]'
                        : expandedMusic
                        ? 'bg-[#151A19]'
                        : isFocusedTrack
                        ? 'bg-white/[0.04] border-l-2 border-l-[#D4A359]/60'
                        : ''
                    }`}
                  >
                    {/* Icon-Only Single-Row Layer Header (Mobile & Desktop) */}
                    <div
                      className={`flex items-center justify-between w-full min-w-0 ${
                        isMusicTrack ? 'gap-[2px] sm:gap-[3px]' : 'gap-1'
                      }`}
                    >
                      <span
                        title={`${track.label}${isTrackLocked ? ' (Đang khóa)' : ''}`}
                        aria-label={track.label}
                        className={`flex items-center justify-center shrink-0 transition-opacity ${
                          isTrackVisible ? 'opacity-100' : 'opacity-45'
                        }`}
                      >
                        {trackIcon(track)}
                      </span>

                      <div
                        className={`flex items-center shrink-0 ${
                          isMusicTrack || isOverlayFxTrack ? 'gap-[2px] sm:gap-[3px]' : 'gap-1'
                        }`}
                      >
                        {renderVisibilityBtn()}
                        {renderMusicExpandBtn()}
                        {isOverlayFxTrack &&
                        (onOpenOverlayInsert || onOpenOverlayLocalDevice || onOpenOverlayDrive) ? (
                          <>
                            {onOpenOverlayInsert && (
                              <button
                                type="button"
                                disabled={isTrackLocked}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isTrackLocked) onOpenOverlayInsert();
                                }}
                                title="Insert: Mở kho mẫu Title, Lower-Third & Motion Title"
                                aria-label="Insert mẫu Overlay"
                                className={`${btnSizeClass} rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-[#D4A359]/15 hover:bg-[#D4A359] border-[#D4A359]/45 text-[#E8C587] hover:text-[#0B0C0E]`}
                              >
                                <LayoutTemplate className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                              </button>
                            )}
                            {onOpenOverlayLocalDevice && (
                              <button
                                type="button"
                                disabled={isTrackLocked}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isTrackLocked) onOpenOverlayLocalDevice();
                                }}
                                title="Open: Lấy MP4, MOV, JPG, PNG trực tiếp từ máy"
                                aria-label="Open file từ máy vào Overlay"
                                className={`${btnSizeClass} rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-sky-500/15 hover:bg-sky-400 border-sky-400/40 text-sky-200 hover:text-[#0B0C0E]`}
                              >
                                <FolderOpen className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                              </button>
                            )}
                            {onOpenOverlayDrive && (
                              <button
                                type="button"
                                disabled={isTrackLocked}
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (!isTrackLocked) onOpenOverlayDrive();
                                }}
                                title="G-Drive: Lấy file trực tiếp từ Google Drive"
                                aria-label="G-Drive Overlay"
                                className={`${btnSizeClass} rounded-md border flex items-center justify-center shrink-0 transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed bg-emerald-500/15 hover:bg-emerald-400 border-emerald-400/40 text-emerald-200 hover:text-[#0B0C0E]`}
                              >
                                <Cloud className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                              </button>
                            )}
                          </>
                        ) : (
                          renderImportBtn()
                        )}
                      </div>
                    </div>

                    {/* Expanded Music Track Controls (Mute/Unmute + Volume 0-200% + Readout) */}
                    {expandedMusic && (
                      <div
                        className="space-y-1.5 pt-1 border-t border-white/8"
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <button
                            type="button"
                            onClick={() => onToggleTrackMute?.(track.id)}
                            title={isMusicTrackMuted ? 'Bật tiếng track Music' : 'Tắt tiếng track Music'}
                            aria-label={isMusicTrackMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                            className={`px-1 py-0.5 rounded-md border text-[9px] sm:text-[10px] font-semibold flex items-center gap-0.5 transition-colors cursor-pointer ${
                              isMusicTrackMuted
                                ? 'bg-red-500/20 border-red-400/45 text-red-300'
                                : 'bg-[#1B2320] hover:bg-[#222D28] border-emerald-500/35 text-emerald-300'
                            }`}
                          >
                            {isMusicTrackMuted ? (
                              <>
                                <VolumeX className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
                                <span>Tắt</span>
                              </>
                            ) : (
                              <>
                                <Volume2 className="w-2.5 h-2.5 sm:w-3 sm:h-3 shrink-0" />
                                <span>Bật</span>
                              </>
                            )}
                          </button>

                          <span
                            className={`text-[9.5px] sm:text-[10px] font-mono-tabular font-semibold ${
                              isMusicTrackMuted || activeMusicClip?.muted
                                ? 'text-red-300'
                                : musicVolumePct > 100
                                ? 'text-[#E8C587]'
                                : 'text-emerald-300'
                            }`}
                          >
                            {isMusicTrackMuted || activeMusicClip?.muted
                              ? 'Mute'
                              : `${musicVolumePct}%`}
                          </span>
                        </div>

                        <div className="space-y-0.5">
                          <input
                            type="range"
                            min={0}
                            max={200}
                            step={1}
                            disabled={!activeMusicClip || activeMusicClip.locked}
                            value={musicVolumePct}
                            aria-label="Âm lượng nhạc nền (%)"
                            onPointerDown={() => {
                              if (!activeMusicClip || activeMusicClip.locked) return;
                              volDragActiveRef.current = true;
                              onPushHistorySnapshot?.();
                            }}
                            onPointerUp={() => {
                              volDragActiveRef.current = false;
                            }}
                            onPointerCancel={() => {
                              volDragActiveRef.current = false;
                            }}
                            onBlur={() => {
                              volDragActiveRef.current = false;
                            }}
                            onChange={(e) => {
                              if (!activeMusicClip || activeMusicClip.locked) return;
                              const nextVol = clamp(Number(e.target.value) / 100, 0, 2);
                              onUpdateClip(
                                activeMusicClip.id,
                                { volume: nextVol },
                                !volDragActiveRef.current
                              );
                            }}
                            className="studio-slider w-full disabled:opacity-40 cursor-pointer"
                          />
                          <div className="flex items-center justify-between text-[8.5px] sm:text-[9px] font-mono-tabular text-[#9CA3AF]">
                            <span>0%</span>
                            <span>
                              {activeMusicClip
                                ? `${activeMusicClip.duration.toFixed(1)}s`
                                : 'Trống'}
                            </span>
                            <span>200%</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Right Track Lanes */}
            <div
              style={{ width: `${timelineWidthPx}px` }}
              onDragOver={(e) => {
                e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                const mediaId = e.dataTransfer.getData('application/x-tlvs-media');
                if (mediaId) {
                  const t = timeFromClientX(e.clientX);
                  onDropMediaToTimeline(mediaId, t);
                }
              }}
              className="py-1 relative bg-[#0D0E12] shrink-0"
            >
              {tracks.map((track) => {
                const trackClips = clips
                  .filter((c) => c.trackId === track.id)
                  .sort((a, b) => a.startTime - b.startTime);

                const isMusicTrack = track.id === 'track_audio';
                const expandedMusic = isMusicTrack && isMusicExpanded;
                const isTrackMuted = Boolean(track.muted);
                const isTrackVisible = track.visible !== false;
                const isTrackLocked = Boolean(isTrackLockedById.get(track.id));

                return (
                  <div
                    key={track.id}
                    ref={isMusicTrack ? musicLaneRef : undefined}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) {
                        setFocusedTrackId(track.id);
                        onSelectClips([]);
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (isTrackLocked) return;
                      const mediaId = e.dataTransfer.getData('application/x-tlvs-media');
                      if (mediaId) {
                        const t = timeFromClientX(e.clientX);
                        onDropMediaToTimeline(mediaId, t, track.id);
                      }
                    }}
                    className={`relative border-b border-white/5 last:border-b-0 transition-[height,opacity,background-color] duration-200 ease-out ${
                      expandedMusic
                        ? 'h-[136px] sm:h-[148px]'
                        : 'h-10'
                    } ${
                      isTrackLocked
                        ? 'bg-amber-400/15'
                        : expandedMusic
                        ? 'bg-[#0F1714]/80'
                        : 'bg-[#101217]/60'
                    } ${isTrackVisible ? 'opacity-100' : 'opacity-40'}`}
                  >
                    {expandedMusic && trackClips.length === 0 && (
                      <div className="absolute inset-0 flex items-center justify-start px-4 pointer-events-none">
                        <span className="text-[11px] text-emerald-200/55">
                          Chưa có nhạc nền — Nhấn + ở đầu track Music hoặc kéo tệp MP3/WAV vào đây
                        </span>
                      </div>
                    )}

                    {trackClips.map((clip) => {
                      const isSelected = selectedClipIds.includes(clip.id);
                      const isDraggingThis =
                        dragPreview !== null && dragPreview.clipId === clip.id;
                      const effectiveStart = isDraggingThis
                        ? dragPreview.startTime
                        : clip.startTime;
                      const effectiveDuration = isDraggingThis
                        ? dragPreview.duration
                        : clip.duration;
                      const effectiveInPoint = isDraggingThis
                        ? dragPreview.inPoint
                        : clip.inPoint;
                      const effectiveOutPoint = isDraggingThis
                        ? dragPreview.outPoint
                        : clip.outPoint;

                      const leftPx = effectiveStart * zoom;
                      const widthPx = Math.max(24, effectiveDuration * zoom);
                      const asset = media.find((m) => m.id === clip.mediaId);

                      const isExpandedMusicClip =
                        expandedMusic && clip.type === 'audio' && clip.trackId === 'track_audio';

                      let colorClasses =
                        'bg-[#252B36] border-[#3B4354] text-[#F5F5F7]';
                      if (clip.type === 'video') {
                        colorClasses =
                          'bg-[#2A2419] border-[#8B6A37] text-[#F5F5F7]';
                      } else if (clip.type === 'adjustment' || clip.trackId === 'track_effects') {
                        colorClasses =
                          'bg-[#231934] border-violet-400/75 text-violet-100';
                      } else if (clip.trackId === 'track_overlay') {
                        colorClasses =
                          'bg-[#2B2214] border-[#D4A359]/75 text-[#FDE68A]';
                      } else if (clip.type === 'overlay') {
                        colorClasses =
                          'bg-[#2C1F2B] border-amber-400/65 text-amber-100';
                      } else if (clip.trackId === 'track_subtitle' || (clip.type === 'text' && clip.captionData)) {
                        colorClasses =
                          'bg-[#221F16] border-[#C99B4F] text-[#FEF3C7]';
                      } else if (clip.type === 'text') {
                        colorClasses =
                          'bg-[#172432] border-[#3B74A8] text-[#E0F2FE]';
                      } else if (clip.trackId === 'track_sound') {
                        colorClasses =
                          'bg-[#122B30] border-teal-500/65 text-teal-100';
                      } else if (clip.type === 'audio') {
                        colorClasses =
                          'bg-[#132920] border-[#2B7A57] text-[#D1FAE5]';
                      }

                      const audioClip = clip.type === 'audio' ? (clip as AudioClip) : null;
                      const adjClip = clip.type === 'adjustment' ? (clip as AdjustmentClip) : null;
                      const safeFadeIn = audioClip
                        ? clamp(audioClip.fadeIn, 0, effectiveDuration)
                        : 0;
                      const safeFadeOut = audioClip
                        ? clamp(
                            audioClip.fadeOut,
                            0,
                            Math.max(0, effectiveDuration - safeFadeIn)
                          )
                        : 0;
                      const fadeInHandleLeftPx = clamp(
                        safeFadeIn * zoom,
                        12,
                        Math.max(12, widthPx - 14)
                      );
                      const fadeOutHandleLeftPx = clamp(
                        widthPx - safeFadeOut * zoom,
                        14,
                        Math.max(14, widthPx - 12)
                      );
                      const thisFadeDrag =
                        activeFadeDrag && activeFadeDrag.clipId === clip.id
                          ? activeFadeDrag
                          : null;

                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => handleClipPointerDown(e, clip, 'move')}
                          onDoubleClick={(e) => {
                            if (clip.type === 'audio' && clip.trackId === 'track_audio') {
                              e.stopPropagation();
                              onSelectClips([clip.id]);
                              setIsMusicExpanded(true);
                            } else if (clip.type === 'text' && clip.motionTitle) {
                              e.stopPropagation();
                              onSelectClips([clip.id]);
                              onOpenMobileProperties?.();
                            } else if (clip.type === 'text' && clip.captionData && onOpenAutoCaptions) {
                              e.stopPropagation();
                              onOpenAutoCaptions();
                            } else if (clip.type === 'text' && onEditTextClip) {
                              e.stopPropagation();
                              onEditTextClip(clip);
                            } else if (clip.type === 'adjustment') {
                              e.stopPropagation();
                              onSelectClips([clip.id]);
                              onOpenMobileProperties?.();
                            }
                          }}
                          className={`absolute top-1 bottom-1 rounded-md border flex items-center transition-shadow ${
                            track.id === 'track_text' ? "font-['Be_Vietnam_Pro',sans-serif]" : ''
                          } ${
                            isSelected || isExpandedMusicClip ? 'overflow-visible' : 'overflow-hidden'
                          } ${
                            clip.locked ? 'cursor-default' : 'cursor-grab active:cursor-grabbing'
                          } ${colorClasses} ${
                            isSelected
                              ? 'ring-2 ring-[#D4A359] border-[#D4A359] z-10 shadow-lg touch-none'
                              : 'hover:brightness-110'
                          }`}
                        >
                          <div
                            className={`absolute inset-0 rounded-md overflow-hidden pointer-events-none ${
                              isExpandedMusicClip ? 'flex flex-col justify-between' : 'flex items-center'
                            }`}
                          >
                            {/* Video Thumbnail Accent */}
                            {clip.type === 'video' && asset?.thumbnailUrl && widthPx > 50 && (
                              <img
                                src={asset.thumbnailUrl}
                                alt=""
                                draggable={false}
                                className="h-full w-10 object-cover shrink-0 opacity-85 border-r border-white/10"
                              />
                            )}

                            {/* Real Decoded Audio Waveform + Volume/Fade Envelope */}
                            {audioClip && (
                              <MusicWaveformCanvas
                                clip={audioClip}
                                asset={asset}
                                effectiveStart={effectiveStart}
                                effectiveDuration={effectiveDuration}
                                effectiveInPoint={effectiveInPoint}
                                effectiveOutPoint={effectiveOutPoint}
                                zoom={zoom}
                                isExpanded={isExpandedMusicClip}
                                isTrackMuted={isTrackMuted}
                                scrollContainerRef={scrollAreaRef}
                              />
                            )}

                            {/* Clip Label */}
                            <div
                              className={`px-2 min-w-0 flex items-center justify-between gap-1 relative z-[2] ${
                                isExpandedMusicClip
                                  ? 'pt-1.5 pb-1 bg-gradient-to-b from-[#0B0C0E]/75 to-transparent'
                                  : 'flex-1'
                              }`}
                            >
                              <span className="text-[11px] font-medium truncate">
                                {clip.type === 'text'
                                  ? clip.text
                                  : adjClip
                                  ? `${adjClip.name}${
                                      adjClip.gaussianBlur > 0.2 || adjClip.lut?.enabled
                                        ? ` (${[
                                            adjClip.gaussianBlur > 0.2
                                              ? `Blur ${adjClip.gaussianBlur.toFixed(0)}px`
                                              : '',
                                            adjClip.lut?.enabled ? 'LUT' : '',
                                          ]
                                            .filter(Boolean)
                                            .join(' · ')})`
                                        : ''
                                    }`
                                  : clip.name}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isExpandedMusicClip && audioClip && (
                                  <>
                                    <span className="px-1.5 py-0.5 rounded bg-black/55 border border-white/10 text-[10px] font-mono-tabular text-emerald-200">
                                      {effectiveDuration.toFixed(1)}s
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-black/55 border border-white/10 text-[10px] font-mono-tabular text-[#E8C587]">
                                      {isTrackMuted || audioClip.muted
                                        ? 'Muted'
                                        : `${Math.round(audioClip.volume * 100)}%`}
                                    </span>
                                  </>
                                )}
                                {clip.locked && (
                                  <Lock className="w-3 h-3 text-[#D4A359]" />
                                )}
                                {((clip.type === 'video' && (clip as VideoClip).muted) ||
                                  (clip.type === 'audio' && (clip.muted || isTrackMuted))) && (
                                  <VolumeX className="w-3 h-3 text-red-300" />
                                )}
                              </div>
                            </div>

                            {isExpandedMusicClip && audioClip && widthPx > 140 && (
                              <div className="px-2 pb-1 flex items-center justify-between text-[9.5px] font-mono-tabular text-emerald-100/80 relative z-[2]">
                                <span>
                                  {safeFadeIn > 0.02 ? `Fade In ${safeFadeIn.toFixed(2)}s` : ''}
                                </span>
                                <span>
                                  {safeFadeOut > 0.02 ? `Fade Out ${safeFadeOut.toFixed(2)}s` : ''}
                                </span>
                              </div>
                            )}

                            {/* Transition indicator on Video clip */}
                            {clip.type === 'video' && (clip as VideoClip).transitionIn !== 'none' && (
                              <div className="absolute left-0 top-0 bottom-0 w-2 bg-[#D4A359]/60" />
                            )}
                          </div>

                          {/* Live Trim / Move Dragging Feedback Tooltip */}
                          {isDraggingThis && dragPreview && (
                            <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#0B0C0E]/95 border border-[#D4A359]/60 text-[10px] font-mono-tabular text-[#E8C587] shadow-lg whitespace-nowrap pointer-events-none z-40">
                              {dragPreview.mode === 'trim-start'
                                ? `In: ${formatTimecode(effectiveInPoint, true)} · ${effectiveDuration.toFixed(2)}s`
                                : dragPreview.mode === 'trim-end'
                                ? `Out: ${formatTimecode(effectiveOutPoint, true)} · ${effectiveDuration.toFixed(2)}s`
                                : `${formatTimecode(effectiveStart, true)} · ${effectiveDuration.toFixed(2)}s`}
                            </div>
                          )}

                          {/* Live Fade Dragging Feedback Tooltip */}
                          {thisFadeDrag && (
                            <div
                              style={{
                                left: `${
                                  thisFadeDrag.kind === 'fade-in'
                                    ? fadeInHandleLeftPx
                                    : fadeOutHandleLeftPx
                                }px`,
                              }}
                              className="absolute -top-7 -translate-x-1/2 px-2 py-0.5 rounded bg-[#0B0C0E]/95 border border-[#E8C587]/70 text-[10px] font-mono-tabular text-[#E8C587] shadow-lg whitespace-nowrap pointer-events-none z-40"
                            >
                              {thisFadeDrag.kind === 'fade-in'
                                ? `Fade In: ${thisFadeDrag.value.toFixed(2)}s`
                                : `Fade Out: ${thisFadeDrag.value.toFixed(2)}s`}
                            </div>
                          )}

                          {/* Interactive Fade In & Fade Out Handles (Upper-Left & Upper-Right Corners in Expanded Mode) */}
                          {isExpandedMusicClip && audioClip && !clip.locked && (
                            <>
                              {/* Fade In Handle (Upper-Left) */}
                              <div
                                role="slider"
                                aria-label="Điều chỉnh Fade In"
                                aria-valuemin={0}
                                aria-valuemax={Math.max(0, roundTime(effectiveDuration - safeFadeOut))}
                                aria-valuenow={safeFadeIn}
                                title={`Fade In: ${safeFadeIn.toFixed(2)}s (Kéo sang phải để tăng)`}
                                style={{ left: `${fadeInHandleLeftPx}px` }}
                                onPointerDown={(e) => handleClipPointerDown(e, clip, 'fade-in')}
                                className="absolute top-0.5 -translate-x-1/2 w-6 h-6 flex items-start justify-center cursor-ew-resize touch-none z-30 group"
                              >
                                <div
                                  className={`w-3.5 h-3.5 rounded-full border-2 shadow-md transition-transform group-hover:scale-125 ${
                                    thisFadeDrag?.kind === 'fade-in'
                                      ? 'bg-[#D4A359] border-[#0B0C0E] scale-125'
                                      : 'bg-[#F5F5F7] border-[#D4A359]'
                                  }`}
                                />
                              </div>

                              {/* Fade Out Handle (Upper-Right) */}
                              <div
                                role="slider"
                                aria-label="Điều chỉnh Fade Out"
                                aria-valuemin={0}
                                aria-valuemax={Math.max(0, roundTime(effectiveDuration - safeFadeIn))}
                                aria-valuenow={safeFadeOut}
                                title={`Fade Out: ${safeFadeOut.toFixed(2)}s (Kéo sang trái để tăng)`}
                                style={{ left: `${fadeOutHandleLeftPx}px` }}
                                onPointerDown={(e) => handleClipPointerDown(e, clip, 'fade-out')}
                                className="absolute top-0.5 -translate-x-1/2 w-6 h-6 flex items-start justify-center cursor-ew-resize touch-none z-30 group"
                              >
                                <div
                                  className={`w-3.5 h-3.5 rounded-full border-2 shadow-md transition-transform group-hover:scale-125 ${
                                    thisFadeDrag?.kind === 'fade-out'
                                      ? 'bg-[#D4A359] border-[#0B0C0E] scale-125'
                                      : 'bg-[#F5F5F7] border-[#D4A359]'
                                  }`}
                                />
                              </div>
                            </>
                          )}

                          {/* Left & Right Trim Handles */}
                          {!clip.locked && (
                            <>
                              <div
                                onPointerDown={(e) => handleClipPointerDown(e, clip, 'trim-start')}
                                title="Kéo để cắt đầu clip (kéo sang trái để khôi phục)"
                                className={`absolute top-0 bottom-0 cursor-ew-resize touch-none flex items-center z-20 ${
                                  isSelected || isExpandedMusicClip
                                    ? '-left-2 w-6 justify-center'
                                    : 'left-0 w-2.5 justify-center'
                                }`}
                              >
                                <div
                                  className={`h-full flex items-center justify-center rounded-l transition-colors ${
                                    isSelected || isExpandedMusicClip
                                      ? 'w-2.5 bg-[#D4A359] hover:bg-[#E8C587]'
                                      : 'w-2.5 bg-white/10 hover:bg-[#D4A359]/75'
                                  }`}
                                >
                                  <div
                                    className={`w-[2px] bg-[#0B0C0E]/75 rounded-full ${
                                      isExpandedMusicClip ? 'h-8' : 'h-3.5'
                                    }`}
                                  />
                                </div>
                              </div>

                              <div
                                onPointerDown={(e) => handleClipPointerDown(e, clip, 'trim-end')}
                                title="Kéo để cắt cuối clip (kéo sang phải để khôi phục)"
                                className={`absolute top-0 bottom-0 cursor-ew-resize touch-none flex items-center z-20 ${
                                  isSelected || isExpandedMusicClip
                                    ? '-right-2 w-6 justify-center'
                                    : 'right-0 w-2.5 justify-center'
                                }`}
                              >
                                <div
                                  className={`h-full flex items-center justify-center rounded-r transition-colors ${
                                    isSelected || isExpandedMusicClip
                                      ? 'w-2.5 bg-[#D4A359] hover:bg-[#E8C587]'
                                      : 'w-2.5 bg-white/10 hover:bg-[#D4A359]/75'
                                  }`}
                                >
                                  <div
                                    className={`w-[2px] bg-[#0B0C0E]/75 rounded-full ${
                                      isExpandedMusicClip ? 'h-8' : 'h-3.5'
                                    }`}
                                  />
                                </div>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Snap Indicator Line */}
              {snapLineTime !== null && (
                <div
                  style={{ left: `${snapLineTime * zoom}px` }}
                  className="absolute top-0 bottom-0 w-[1px] bg-sky-400 pointer-events-none z-20"
                />
              )}

              {/* Playhead Needle */}
              <div
                style={{ left: `${playheadTime * zoom}px` }}
                className="absolute top-0 bottom-0 w-[2px] bg-[#D4A359] pointer-events-none z-15"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Bottom Thumb-Zone Edit Dock (stationary height, single horizontal row, zero layer jump) */}
      <div className="sm:hidden shrink-0 pb-safe bg-[#14161B] border-t border-white/10">
        {!primarySelectedClip ? (
          <div className="h-[54px] px-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            {onOpenMobileMedia && (
              <button
                type="button"
                onClick={onOpenMobileMedia}
                className="h-10 px-3 rounded-xl bg-[#D4A359]/18 border border-[#D4A359]/45 text-xs font-semibold text-[#FDE68A] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Thư Viện</span>
              </button>
            )}

            {onImportTrack && (
              <button
                type="button"
                onClick={() => onImportTrack('track_video')}
                className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>+ Video</span>
              </button>
            )}

            <button
              type="button"
              onClick={onAddQuickText}
              className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-sky-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
            >
              <Type className="w-3.5 h-3.5 text-sky-300" />
              <span>+ Chữ</span>
            </button>

            {onOpenMotionTitleStudio && (
              <button
                type="button"
                onClick={onOpenMotionTitleStudio}
                className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-[#D4A359]/35 text-xs font-medium text-[#E8C587] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>+ Motion Title</span>
              </button>
            )}

            {onOpenAutoCaptions && (
              <button
                type="button"
                onClick={onOpenAutoCaptions}
                className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-[#E8C587] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <Captions className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Phụ đề</span>
              </button>
            )}

            {onImportTrack && (
              <button
                type="button"
                onClick={() => onImportTrack('track_audio')}
                className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-emerald-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <Music className="w-3.5 h-3.5 text-emerald-300" />
                <span>+ Nhạc</span>
              </button>
            )}

            {onAddAdjustmentLayer && (
              <button
                type="button"
                onClick={onAddAdjustmentLayer}
                className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-violet-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                <span>Hiệu ứng</span>
              </button>
            )}

            <button
              type="button"
              onClick={onPackVideos}
              className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
            >
              <AlignLeft className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Nối liền</span>
            </button>

            {onOpenMusicSync && (
              <button
                type="button"
                onClick={onOpenMusicSync}
                className="h-10 px-2.5 rounded-xl bg-[#1E222B] border border-white/10 text-xs font-medium text-[#E8C587] flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97]"
              >
                <Music className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Auto Beat</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleSnap}
              aria-pressed={snapEnabled}
              className={`h-10 px-2.5 rounded-xl border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer active:scale-[0.97] ${
                snapEnabled
                  ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                  : 'bg-[#1E222B] border-white/10 text-[#9CA3AF]'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
              <span>{snapEnabled ? 'Snap: Bật' : 'Snap: Tắt'}</span>
            </button>
          </div>
        ) : (
          (() => {
            const clipMeta = getClipMenuMeta(primarySelectedClip);
            const isLocked = Boolean(primarySelectedClip.locked);
            const isVideoClip = primarySelectedClip.type === 'video';
            const isVideoMuted = isVideoClip ? (primarySelectedClip as VideoClip).muted : false;
            const isTextClip = primarySelectedClip.type === 'text';
            const isMusicClip =
              primarySelectedClip.type === 'audio' &&
              primarySelectedClip.trackId === 'track_audio';
            const selectedTextClip = isTextClip ? (primarySelectedClip as TextClip) : null;
            const currentTextColor =
              selectedTextClip?.lowerThird?.lines?.[0]?.color ||
              selectedTextClip?.color ||
              '#F5F5F7';
            const currentFontSize =
              selectedTextClip?.lowerThird?.lines?.[0]?.fontSize ||
              selectedTextClip?.fontSize ||
              48;

            return (
              <div
                role="region"
                aria-label="Thanh chỉnh sửa đối tượng"
                className="h-[54px] px-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
              >
                <button
                  type="button"
                  onClick={() => onSelectClips([])}
                  aria-label="Bỏ chọn đối tượng"
                  className="min-w-[38px] h-10 rounded-xl bg-white/[0.06] border border-white/10 text-[#AEAEB2] hover:text-white flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                >
                  <X className="w-4 h-4" />
                </button>

                <div className="h-10 px-2.5 rounded-xl bg-[#0D0E12] border border-white/8 flex items-center gap-1.5 shrink-0">
                  <span className="text-[11px] font-semibold text-[#E8C587] whitespace-nowrap">
                    {clipMeta.badge}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                    {primarySelectedClip.duration.toFixed(1)}s
                  </span>
                  {isLocked && <Lock className="w-3 h-3 text-[#D4A359]" />}
                </div>

                {selectedSubtitleCount >= 2 && onMergeSelectedSubtitles && (
                  <button
                    type="button"
                    onClick={onMergeSelectedSubtitles}
                    title={`Gộp ${selectedSubtitleCount} phụ đề đang chọn`}
                    aria-label={`Gộp ${selectedSubtitleCount} phụ đề đang chọn`}
                    className="min-w-[40px] h-10 rounded-xl bg-[#1E222B] border border-[#D4A359]/45 text-[#E8C587] flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                  >
                    <Merge className="w-4 h-4 text-[#D4A359]" />
                  </button>
                )}

                {isTextClip && onEditTextClip && !isLocked && (
                  <button
                    type="button"
                    onClick={() => onEditTextClip(primarySelectedClip)}
                    title="Sửa chữ"
                    aria-label="Sửa chữ"
                    className="min-w-[40px] h-10 rounded-xl bg-sky-500/15 border border-sky-400/40 text-sky-200 flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                  >
                    <PenLine className="w-4 h-4" />
                  </button>
                )}

                {isTextClip && !isLocked && (
                  <>
                    <label
                      title={`Chọn màu chữ (${currentTextColor})`}
                      aria-label="Chọn màu chữ"
                      className="min-w-[40px] h-10 rounded-xl bg-[#1E222B] border border-white/10 text-[#E5E7EB] flex flex-col items-center justify-center gap-0.5 shrink-0 cursor-pointer"
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span
                        className="w-3.5 h-[3px] rounded-full border border-white/25 shrink-0"
                        style={{ backgroundColor: currentTextColor }}
                      />
                      <input
                        type="color"
                        value={currentTextColor}
                        onPointerDown={(e) => e.stopPropagation()}
                        onChange={(e) => updatePrimaryTextColor(e.target.value)}
                        aria-label="Chọn màu chữ"
                        className="sr-only"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => stepPrimaryTextFontSize(-4)}
                      title={`Giảm cỡ chữ (${currentFontSize}px)`}
                      aria-label={`Giảm cỡ chữ (${currentFontSize}px)`}
                      className="min-w-[40px] h-10 rounded-xl bg-[#1E222B] border border-white/10 text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                    >
                      <AArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => stepPrimaryTextFontSize(4)}
                      title={`Tăng cỡ chữ (${currentFontSize}px)`}
                      aria-label={`Tăng cỡ chữ (${currentFontSize}px)`}
                      className="min-w-[40px] h-10 rounded-xl bg-[#1E222B] border border-white/10 text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                    >
                      <AArrowUp className="w-4 h-4" />
                    </button>
                  </>
                )}

                {isVideoClip && !isLocked && (
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(
                        primarySelectedClip.id,
                        { muted: !isVideoMuted },
                        true
                      )
                    }
                    aria-pressed={isVideoMuted}
                    title={isVideoMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                    aria-label={isVideoMuted ? 'Bật tiếng' : 'Tắt tiếng'}
                    className={`min-w-[40px] h-10 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97] ${
                      isVideoMuted
                        ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                        : 'bg-[#1E222B] border-white/10 text-[#F5F5F7]'
                    }`}
                  >
                    {isVideoMuted ? (
                      <Volume2 className="w-4 h-4 text-amber-300" />
                    ) : (
                      <VolumeX className="w-4 h-4 text-[#D4A359]" />
                    )}
                  </button>
                )}

                {isMusicClip && (
                  <button
                    type="button"
                    onClick={() => setIsMusicExpanded((v) => !v)}
                    aria-pressed={isMusicExpanded}
                    title={isMusicExpanded ? 'Thu sóng âm' : 'Mở sóng âm'}
                    aria-label={isMusicExpanded ? 'Thu sóng âm' : 'Mở sóng âm'}
                    className={`min-w-[40px] h-10 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97] ${
                      isMusicExpanded
                        ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                        : 'bg-[#1E222B] border-white/10 text-emerald-200'
                    }`}
                  >
                    <Music className="w-4 h-4" />
                  </button>
                )}

                {!isLocked && (
                  <button
                    type="button"
                    onClick={onDuplicateSelected}
                    title="Nhân bản"
                    aria-label="Nhân bản"
                    className="min-w-[40px] h-10 rounded-xl bg-[#1E222B] border border-white/10 text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                  >
                    <Copy className="w-4 h-4" />
                  </button>
                )}

                {onOpenMobileProperties && (
                  <button
                    type="button"
                    onClick={onOpenMobileProperties}
                    title="Thuộc tính"
                    aria-label="Thuộc tính"
                    className="min-w-[40px] h-10 rounded-xl bg-[#1E222B] border border-white/12 text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer active:scale-[0.97]"
                  >
                    <Sliders className="w-4 h-4 text-[#D4A359]" />
                  </button>
                )}
              </div>
            );
          })()
        )}
      </div>
    </div>
  );
};
