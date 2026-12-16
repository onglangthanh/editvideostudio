import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Copy,
  Film,
  Image as ImageIcon,
  Lock,
  Mic,
  Music,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import type { BatchMusicTimelineMode, BatchTitleStartMode } from '../../music-sync/batchRhythmEngine';
import { formatTimecode, roundTime } from '../../utils/timecode';
import {
  computeBatchVideoDurations,
  resolveExtraClipStartTime,
  resolveOverlayStartTime,
} from '../batchCompiler';
import { buildMainTrackSequence } from '../batchMainTrackLayout';
import type { BatchOverlayLayerItem, BatchSceneClip, BatchVideoItem } from '../types';

export type SelectedBatchTrackTarget =
  | { kind: 'intro' }
  | { kind: 'scene'; sceneId: string }
  | { kind: 'title'; clipId?: string }
  | { kind: 'overlay'; overlayId: string }
  | { kind: 'voice' }
  | { kind: 'music' }
  | { kind: 'outro' }
  | { kind: 'lut' };

interface DragFeedbackState {
  label: string;
  start: number;
  end: number;
  dur: number;
}

interface BatchVideoTimelineProps {
  video: BatchVideoItem;
  playheadTime: number;
  selectedTarget: SelectedBatchTrackTarget | null;
  onSeek: (timeSec: number) => void;
  onSelectTarget: (target: SelectedBatchTrackTarget) => void;
  onCutSceneAtPlayhead?: (sceneId: string, splitOffsetSec: number) => void;
  onReplaceSceneRequest?: (sceneId: string) => void;
  onDeleteScene?: (sceneId: string) => void;
  onReorderScene?: (sceneId: string, dir: -1 | 1) => void;
  onUpdateIntroDuration?: (durationSec: number, options?: { recordUndo?: boolean }) => void;
  onUpdateOutroDuration?: (durationSec: number, options?: { recordUndo?: boolean }) => void;
  onUpdateSceneTiming?: (
    sceneId: string,
    patch: { duration: number; inPoint: number; outPoint: number; loop: boolean },
    options?: { recordUndo?: boolean }
  ) => void;
  onUpdateTitleTiming?: (
    patch: {
      startMode?: BatchTitleStartMode;
      startTime?: number;
      offsetSec?: number;
      durationSec?: number;
    },
    options?: { recordUndo?: boolean }
  ) => void;
  onUpdateExtraClipTiming?: (
    clipId: string,
    patch: {
      startTime?: number;
      duration?: number;
      batchAnchor?: {
        mode: 'after_intro' | 'before_outro' | 'absolute';
        offsetSec: number;
      };
    },
    options?: { recordUndo?: boolean }
  ) => void;
  onUpdateOverlayTiming?: (
    overlayId: string,
    patch: {
      startTime?: number;
      durationSec?: number;
      endHandling?: BatchOverlayLayerItem['endHandling'];
      insertPlacement?: BatchOverlayLayerItem['insertPlacement'];
      startAnchor?: BatchOverlayLayerItem['startAnchor'];
      anchorOffsetSec?: number;
    },
    options?: { recordUndo?: boolean }
  ) => void;
  onUpdateVoiceTiming?: (
    patch: {
      startTime?: number;
      inPoint?: number;
      outPoint?: number;
    },
    options?: { recordUndo?: boolean }
  ) => void;
  onUpdateMusicTiming?: (
    patch: {
      timelineMode?: BatchMusicTimelineMode;
      startTime?: number;
      endTime?: number;
    },
    options?: { recordUndo?: boolean }
  ) => void;
  onDeleteOverlay?: (overlayId: string) => void;
  onDuplicateOverlay?: (overlayId: string) => void;
  onReplaceOverlay?: (overlayId: string) => void;
  onQuickEditOverlay?: (overlayId: string) => void;
}

const BatchVideoTimelineInner: React.FC<BatchVideoTimelineProps> = ({
  video,
  playheadTime,
  selectedTarget,
  onSeek,
  onSelectTarget,
  onCutSceneAtPlayhead,
  onReplaceSceneRequest,
  onDeleteScene,
  onReorderScene,
  onUpdateIntroDuration,
  onUpdateOutroDuration,
  onUpdateSceneTiming,
  onUpdateTitleTiming,
  onUpdateExtraClipTiming,
  onUpdateOverlayTiming,
  onUpdateVoiceTiming,
  onUpdateMusicTiming,
  onDeleteOverlay,
  onDuplicateOverlay,
  onReplaceOverlay,
  onQuickEditOverlay,
}) => {
  const tracksContainerRef = useRef<HTMLDivElement | null>(null);
  const overlayMenuRef = useRef<HTMLDivElement | null>(null);
  const justDraggedRef = useRef(false);
  const [dragFeedback, setDragFeedback] = useState<DragFeedbackState | null>(null);
  const [overlayMenu, setOverlayMenu] = useState<{
    overlayId: string;
    left: number;
    top: number;
  } | null>(null);

  useEffect(() => {
    if (!overlayMenu) return;
    const onPointerDown = (ev: PointerEvent) => {
      if (overlayMenuRef.current?.contains(ev.target as Node)) return;
      setOverlayMenu(null);
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOverlayMenu(null);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [overlayMenu]);

  const durations = useMemo(() => computeBatchVideoDurations(video), [video]);
  const mainLayout = useMemo(() => buildMainTrackSequence(video), [video]);
  const totalSec = Math.max(1, durations.totalDuration);

  const sortedScenes = useMemo(
    () => [...video.scenes].sort((a, b) => a.order - b.order),
    [video.scenes]
  );

  const introSegment = useMemo(
    () => mainLayout.segments.find((s) => s.kind === 'intro') ?? null,
    [mainLayout]
  );

  const outroSegment = useMemo(
    () => mainLayout.segments.find((s) => s.kind === 'outro') ?? null,
    [mainLayout]
  );

  const scenePositions = useMemo(
    () =>
      mainLayout.segments
        .filter((s): s is Extract<typeof s, { kind: 'scene' }> => s.kind === 'scene')
        .map((s) => ({ scene: s.scene, start: s.start, end: s.end, idx: s.sceneIndex })),
    [mainLayout]
  );

  const insertSegments = useMemo(
    () =>
      mainLayout.segments.filter(
        (s): s is Extract<typeof s, { kind: 'insert' }> => s.kind === 'insert'
      ),
    [mainLayout]
  );

  const extraTitleClips = useMemo(
    () => (video.extraCustomClips || []).filter((c) => c.trackId === 'track_text'),
    [video.extraCustomClips]
  );

  const overlayTrackItems = useMemo(
    () =>
      [...video.overlays]
        .map((ov, idx) => ({ ov, idx }))
        .filter(({ ov }) => ov.enabled && ov.displayMode !== 'insert')
        .sort((a, b) => (a.ov.layerOrder ?? a.idx) - (b.ov.layerOrder ?? b.idx))
        .map(({ ov }) => ov),
    [video.overlays]
  );

  const activeSceneAtPlayhead = useMemo(() => {
    return (
      scenePositions.find(
        (sp) => playheadTime >= sp.start - 0.02 && playheadTime < sp.end + 0.02
      ) ?? null
    );
  }, [scenePositions, playheadTime]);

  const ticks = useMemo(() => {
    const step = totalSec > 60 ? 10 : totalSec > 24 ? 5 : 2;
    const list: number[] = [];
    for (let t = 0; t <= totalSec + 0.01; t += step) {
      list.push(Math.min(totalSec, Number(t.toFixed(1))));
    }
    return list;
  }, [totalSec]);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = tracksContainerRef.current;
    if (!el) return;
    const updateSeek = (clientX: number) => {
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
      onSeek(roundTime(ratio * totalSec));
    };
    updateSeek(e.clientX);

    let rafId = 0;
    let latestClientX = e.clientX;
    const onMove = (ev: PointerEvent) => {
      latestClientX = ev.clientX;
      if (rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        updateSeek(latestClientX);
      });
    };
    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        updateSeek(latestClientX);
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const pct = (sec: number) => `${Math.max(0, Math.min(100, (sec / totalSec) * 100))}%`;

  const selectedSceneObj: BatchSceneClip | null =
    selectedTarget?.kind === 'scene'
      ? sortedScenes.find((s) => s.sceneId === selectedTarget.sceneId) ?? null
      : null;

  const selectedScenePos = selectedSceneObj
    ? scenePositions.find((p) => p.scene.sceneId === selectedSceneObj.sceneId) ?? null
    : null;

  const canSplitAtPlayhead = Boolean(
    activeSceneAtPlayhead &&
      playheadTime - activeSceneAtPlayhead.start >= 0.25 &&
      activeSceneAtPlayhead.end - playheadTime >= 0.25 &&
      onCutSceneAtPlayhead
  );

  const outroStart = outroSegment
    ? outroSegment.start
    : roundTime(durations.introDuration + durations.bodyDuration);
  const introStart = introSegment ? introSegment.start : 0;
  const playheadLeftPct = pct(playheadTime);

  // Effective Track 3 Primary Title range (aligned with batchCompiler.ts)
  const rawTitleStart =
    video.title.startMode === 'after_intro'
      ? durations.introDuration + (video.title.offsetSec || 0)
      : video.title.startTime || 0;
  const titleStart = roundTime(
    Math.max(0, Math.min(Math.max(0, totalSec - 0.4), rawTitleStart))
  );
  const titleDur = roundTime(
    Math.max(0.4, Math.min(video.title.durationSec || 3, Math.max(0.4, totalSec - titleStart)))
  );

  // Effective Track 5 Voice range (aligned with batchCompiler.ts)
  const voiceStart = roundTime(
    Math.max(0, Math.min(Math.max(0, totalSec - 0.3), video.voice.startTime || 0))
  );
  const voiceRawDur = Math.max(
    0.3,
    (video.voice.outPoint || 0) - (video.voice.inPoint || 0)
  );
  const voiceDur = roundTime(
    Math.max(0.3, Math.min(voiceRawDur, Math.max(0.3, totalSec - voiceStart)))
  );

  // Effective Track 6 Music range (aligned with batchCompiler.ts)
  const bodyEndTimestamp = roundTime(durations.introDuration + durations.bodyDuration);
  const musicStart = roundTime(
    Math.max(0, Math.min(Math.max(0, totalSec - 0.4), video.music.startTime || 0))
  );
  const musicRawEnd =
    video.music.timelineMode === 'body_only'
      ? bodyEndTimestamp
      : video.music.timelineMode === 'full_video'
      ? totalSec
      : video.music.endTime;
  const musicEnd = roundTime(
    Math.min(totalSec, Math.max(musicStart + 0.4, musicRawEnd || totalSec))
  );
  const musicDur = roundTime(Math.max(0.4, musicEnd - musicStart));

  const selectedOverlayObj =
    selectedTarget?.kind === 'overlay'
      ? video.overlays.find((o) => o.id === selectedTarget.overlayId) ?? null
      : null;

  const menuOverlayObj = overlayMenu
    ? video.overlays.find((o) => o.id === overlayMenu.overlayId) ?? null
    : null;

  const seekAtClientX = (clientX: number) => {
    const el = tracksContainerRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const t = roundTime(ratio * totalSec);
    onSeek(t);
    return t;
  };

  const openOverlayMenuAtRect = (overlayId: string, rect: DOMRect) => {
    const menuWidth = 224;
    const menuHeight = 196;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 720;
    const left = Math.max(12, Math.min(vw - menuWidth - 12, rect.left));
    const preferBelow = rect.bottom + 6;
    const top =
      preferBelow + menuHeight <= vh - 12
        ? preferBelow
        : Math.max(12, rect.top - menuHeight - 6);
    setOverlayMenu({ overlayId, left, top });
  };

  // Generic pointer-drag harness capturing initial container metrics & guarding post-drag click
  const beginHorizontalDrag = (
    e: React.PointerEvent<HTMLElement>,
    onDeltaSec: (dxSec: number, origTotalSec: number, recordUndo: boolean) => void
  ) => {
    const container = tracksContainerRef.current;
    if (!container) return;
    const startX = e.clientX;
    const widthPx = Math.max(120, container.getBoundingClientRect().width);
    const origTotal = totalSec;
    let moved = false;
    let undoRecorded = false;
    let rafId = 0;
    let latestClientX = e.clientX;

    const flushDelta = (clientX: number) => {
      const dxSec = ((clientX - startX) / widthPx) * origTotal;
      const shouldRecordUndo = !undoRecorded;
      undoRecorded = true;
      onDeltaSec(dxSec, origTotal, shouldRecordUndo);
    };

    const onMove = (ev: PointerEvent) => {
      latestClientX = ev.clientX;
      if (!moved && Math.abs(ev.clientX - startX) >= 4) {
        moved = true;
        setOverlayMenu(null);
      }
      if (!moved || rafId) return;
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        flushDelta(latestClientX);
      });
    };

    const onUp = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
        if (moved) flushDelta(latestClientX);
      }
      justDraggedRef.current = moved;
      setDragFeedback(null);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      if (moved) {
        setTimeout(() => {
          justDraggedRef.current = false;
        }, 80);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Track 1: Intro trim_end
  const startIntroTrim = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'intro' });
    if (!onUpdateIntroDuration) return;
    const origDur = durations.introDuration;
    const origStart = introStart;
    beginHorizontalDrag(e, (dxSec, _origTotal, recordUndo) => {
      const nextDur = roundTime(Math.max(0.5, Math.min(20, origDur + dxSec)));
      onUpdateIntroDuration(nextDur, { recordUndo });
      setDragFeedback({
        label: 'Intro',
        start: origStart,
        end: roundTime(origStart + nextDur),
        dur: nextDur,
      });
    });
  };

  // Track 7: Outro trim_start
  const startOutroTrim = (e: React.PointerEvent<HTMLElement>) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'outro' });
    if (!onUpdateOutroDuration) return;
    const origDur = durations.outroDuration;
    const origEnd = roundTime(outroStart + origDur);
    beginHorizontalDrag(e, (dxSec, _origTotal, recordUndo) => {
      const nextDur = roundTime(Math.max(0.5, Math.min(20, origDur - dxSec)));
      onUpdateOutroDuration(nextDur, { recordUndo });
      setDragFeedback({
        label: 'Outro',
        start: roundTime(Math.max(0, origEnd - nextDur)),
        end: origEnd,
        dur: nextDur,
      });
    });
  };

  // Track 2: Scene trim_start / trim_end
  const startSceneTrim = (
    e: React.PointerEvent<HTMLElement>,
    sc: BatchSceneClip,
    sceneIdx: number,
    segStart: number,
    mode: 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'scene', sceneId: sc.sceneId });
    if (!onUpdateSceneTiming) return;
    const origIn = sc.inPoint;
    const origOut = sc.outPoint;
    const origDur = sc.duration;
    const speed = sc.speed || 1;
    const srcDur = Math.max(0.3, sc.sourceTotalDuration || origOut || origDur);

    beginHorizontalDrag(e, (dxSec, _origTotal, recordUndo) => {
      if (mode === 'trim_end') {
        const nextDur = roundTime(Math.max(0.25, Math.min(60, origDur + dxSec)));
        const spanNeeded = nextDur * speed;
        const avail = Math.max(0.25, srcDur - origIn);
        const needsLoop = sc.sourceType !== 'image' && spanNeeded > avail + 0.06;
        const nextOut =
          sc.sourceType === 'image'
            ? roundTime(origIn + spanNeeded)
            : needsLoop
            ? srcDur
            : roundTime(origIn + spanNeeded);
        onUpdateSceneTiming(
          sc.sceneId,
          {
            duration: nextDur,
            inPoint: origIn,
            outPoint: nextOut,
            loop: needsLoop,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: `Cảnh #${sceneIdx + 1}`,
          start: segStart,
          end: roundTime(segStart + nextDur),
          dur: nextDur,
        });
      } else {
        if (sc.sourceType === 'image' || sc.loop) return;
        const minDx = -origIn / speed;
        const maxDx = origDur - 0.25;
        const clampedDx = Math.max(minDx, Math.min(maxDx, dxSec));
        const nextIn = roundTime(Math.max(0, origIn + clampedDx * speed));
        const nextDur = roundTime(Math.max(0.25, (origOut - nextIn) / speed));
        onUpdateSceneTiming(
          sc.sceneId,
          {
            duration: nextDur,
            inPoint: nextIn,
            outPoint: origOut,
            loop: false,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: `Cảnh #${sceneIdx + 1}`,
          start: segStart,
          end: roundTime(segStart + nextDur),
          dur: nextDur,
        });
      }
    });
  };

  // Track 2: INSERT segment move / trim_end
  const startInsertDrag = (
    e: React.PointerEvent<HTMLElement>,
    ov: BatchOverlayLayerItem,
    segStart: number,
    segDur: number,
    mode: 'move' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'overlay', overlayId: ov.id });
    if (!onUpdateOverlayTiming) return;

    beginHorizontalDrag(e, (dxSec, origTotal, recordUndo) => {
      if (mode === 'move') {
        const nextStart = roundTime(
          Math.max(0, Math.min(Math.max(0, origTotal - 0.3), segStart + dxSec))
        );
        onUpdateOverlayTiming(
          ov.id,
          {
            insertPlacement: 'at_time',
            startTime: nextStart,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: `INSERT · ${ov.label}`,
          start: nextStart,
          end: roundTime(nextStart + segDur),
          dur: segDur,
        });
      } else {
        const nextDur = roundTime(Math.max(0.3, Math.min(30, segDur + dxSec)));
        onUpdateOverlayTiming(ov.id, { durationSec: nextDur }, { recordUndo });
        setDragFeedback({
          label: `INSERT · ${ov.label}`,
          start: segStart,
          end: roundTime(segStart + nextDur),
          dur: nextDur,
        });
      }
    });
  };

  // Track 3: Primary Title move / trim_start / trim_end (auto-reconciles after_intro <-> absolute)
  const buildTitleTimingPatch = (
    nextAbsStart: number,
    origMode: BatchTitleStartMode,
    introDur: number
  ) => {
    if (origMode === 'after_intro') {
      if (nextAbsStart >= introDur - 0.02) {
        return {
          startMode: 'after_intro' as const,
          offsetSec: roundTime(Math.max(0, nextAbsStart - introDur)),
          startTime: nextAbsStart,
        };
      }
      // Dragged into the Intro window: switch automatically to 'absolute'
      return {
        startMode: 'absolute' as const,
        startTime: nextAbsStart,
        offsetSec: 0,
      };
    }
    return {
      startMode: 'absolute' as const,
      startTime: nextAbsStart,
      offsetSec: roundTime(Math.max(0, nextAbsStart - introDur)),
    };
  };

  const startTitleDrag = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'title' });
    if (!onUpdateTitleTiming) return;
    const origStart = titleStart;
    const origDur = titleDur;
    const origMode = video.title.startMode;
    const introDur = durations.introDuration;

    beginHorizontalDrag(e, (dxSec, origTotal, recordUndo) => {
      if (mode === 'move') {
        const maxStart = Math.max(0, origTotal - Math.min(origDur, origTotal));
        const nextStart = roundTime(Math.max(0, Math.min(maxStart, origStart + dxSec)));
        onUpdateTitleTiming(buildTitleTimingPatch(nextStart, origMode, introDur), { recordUndo });
        setDragFeedback({
          label: 'Title',
          start: nextStart,
          end: roundTime(nextStart + origDur),
          dur: origDur,
        });
      } else if (mode === 'trim_end') {
        const maxDur = Math.max(0.4, origTotal - origStart);
        const nextDur = roundTime(Math.max(0.4, Math.min(maxDur, origDur + dxSec)));
        onUpdateTitleTiming({ durationSec: nextDur }, { recordUndo });
        setDragFeedback({
          label: 'Title',
          start: origStart,
          end: roundTime(origStart + nextDur),
          dur: nextDur,
        });
      } else {
        const maxShift = origDur - 0.4;
        const clampedDx = Math.max(-origStart, Math.min(maxShift, dxSec));
        const nextStart = roundTime(origStart + clampedDx);
        const nextDur = roundTime(origDur - clampedDx);
        onUpdateTitleTiming(
          {
            ...buildTitleTimingPatch(nextStart, origMode, introDur),
            durationSec: nextDur,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: 'Title',
          start: nextStart,
          end: roundTime(nextStart + nextDur),
          dur: nextDur,
        });
      }
    });
  };

  const buildAnchorPatch = (
    nextAbsStart: number,
    origMode: 'after_intro' | 'before_outro' | 'absolute' | undefined,
    introDur: number,
    bodyEnd: number
  ) => {
    if (origMode === 'before_outro') {
      if (nextAbsStart <= bodyEnd + 0.02) {
        return {
          mode: 'before_outro' as const,
          offsetSec: roundTime(Math.max(0, bodyEnd - nextAbsStart)),
        };
      }
      return { mode: 'absolute' as const, offsetSec: 0 };
    }
    if (origMode === 'after_intro' || origMode === undefined) {
      if (nextAbsStart >= introDur - 0.02) {
        return {
          mode: 'after_intro' as const,
          offsetSec: roundTime(Math.max(0, nextAbsStart - introDur)),
        };
      }
      return { mode: 'absolute' as const, offsetSec: 0 };
    }
    return {
      mode: 'absolute' as const,
      offsetSec: roundTime(Math.max(0, nextAbsStart - introDur)),
    };
  };

  // Track 3: Extra Title clips (extraCustomClips on track_text) move / trim_start / trim_end
  const startExtraTitleDrag = (
    e: React.PointerEvent<HTMLElement>,
    clipId: string,
    clipLabel: string,
    origStart: number,
    origDur: number,
    origAnchorMode: 'after_intro' | 'before_outro' | 'absolute' | undefined,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'title', clipId });
    if (!onUpdateExtraClipTiming) return;
    const introDur = durations.introDuration;
    const bodyEnd = roundTime(durations.introDuration + durations.bodyDuration);

    beginHorizontalDrag(e, (dxSec, origTotal, recordUndo) => {
      if (mode === 'move') {
        const maxStart = Math.max(0, origTotal - Math.min(origDur, origTotal));
        const nextStart = roundTime(Math.max(0, Math.min(maxStart, origStart + dxSec)));
        onUpdateExtraClipTiming(
          clipId,
          {
            startTime: nextStart,
            batchAnchor: buildAnchorPatch(nextStart, origAnchorMode, introDur, bodyEnd),
          },
          { recordUndo }
        );
        setDragFeedback({
          label: clipLabel,
          start: nextStart,
          end: roundTime(nextStart + origDur),
          dur: origDur,
        });
      } else if (mode === 'trim_end') {
        const maxDur = Math.max(0.4, origTotal - origStart);
        const nextDur = roundTime(Math.max(0.4, Math.min(maxDur, origDur + dxSec)));
        onUpdateExtraClipTiming(clipId, { duration: nextDur }, { recordUndo });
        setDragFeedback({
          label: clipLabel,
          start: origStart,
          end: roundTime(origStart + nextDur),
          dur: nextDur,
        });
      } else {
        const maxShift = origDur - 0.4;
        const clampedDx = Math.max(-origStart, Math.min(maxShift, dxSec));
        const nextStart = roundTime(origStart + clampedDx);
        const nextDur = roundTime(origDur - clampedDx);
        onUpdateExtraClipTiming(
          clipId,
          {
            startTime: nextStart,
            duration: nextDur,
            batchAnchor: buildAnchorPatch(nextStart, origAnchorMode, introDur, bodyEnd),
          },
          { recordUndo }
        );
        setDragFeedback({
          label: clipLabel,
          start: nextStart,
          end: roundTime(nextStart + nextDur),
          dur: nextDur,
        });
      }
    });
  };

  // Track 4: Overlay move / trim_start / trim_end
  const startOverlayDrag = (
    e: React.PointerEvent<HTMLElement>,
    ov: BatchOverlayLayerItem,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'overlay', overlayId: ov.id });
    if (!onUpdateOverlayTiming) return;
    const introDur = durations.introDuration;
    const bodyEnd = roundTime(durations.introDuration + durations.bodyDuration);
    const origStart = resolveOverlayStartTime(
      ov,
      durations.introDuration,
      durations.bodyDuration,
      totalSec,
      video.outro.enabled
    );
    const origDur = ov.durationSec;
    const origAnchor = ov.startAnchor;

    beginHorizontalDrag(e, (dxSec, origTotal, recordUndo) => {
      if (mode === 'move') {
        const maxStart = Math.max(0, origTotal - Math.min(origDur, origTotal));
        const nextStart = roundTime(Math.max(0, Math.min(maxStart, origStart + dxSec)));
        const exceedsBody =
          ov.endHandling === 'stop_before_outro' &&
          video.outro.enabled &&
          nextStart + origDur > outroStart + 0.02;
        const anchor = buildAnchorPatch(nextStart, origAnchor, introDur, bodyEnd);
        onUpdateOverlayTiming(
          ov.id,
          {
            startTime: nextStart,
            startAnchor: anchor.mode,
            anchorOffsetSec: anchor.offsetSec,
            ...(exceedsBody ? { endHandling: 'duration' as const } : {}),
          },
          { recordUndo }
        );
        setDragFeedback({
          label: ov.label,
          start: nextStart,
          end: roundTime(nextStart + origDur),
          dur: origDur,
        });
      } else if (mode === 'trim_end') {
        const maxDur = Math.max(0.3, origTotal - origStart);
        const nextDur = roundTime(Math.max(0.3, Math.min(maxDur, origDur + dxSec)));
        const exceedsBody =
          ov.endHandling === 'stop_before_outro' &&
          video.outro.enabled &&
          origStart + nextDur > outroStart + 0.02;
        onUpdateOverlayTiming(
          ov.id,
          {
            durationSec: nextDur,
            ...(exceedsBody ? { endHandling: 'duration' as const } : {}),
          },
          { recordUndo }
        );
        setDragFeedback({
          label: ov.label,
          start: origStart,
          end: roundTime(origStart + nextDur),
          dur: nextDur,
        });
      } else {
        const maxShift = origDur - 0.3;
        const clampedDx = Math.max(-origStart, Math.min(maxShift, dxSec));
        const nextStart = roundTime(origStart + clampedDx);
        const nextDur = roundTime(origDur - clampedDx);
        const exceedsBody =
          ov.endHandling === 'stop_before_outro' &&
          video.outro.enabled &&
          nextStart + nextDur > outroStart + 0.02;
        const anchor = buildAnchorPatch(nextStart, origAnchor, introDur, bodyEnd);
        onUpdateOverlayTiming(
          ov.id,
          {
            startTime: nextStart,
            durationSec: nextDur,
            startAnchor: anchor.mode,
            anchorOffsetSec: anchor.offsetSec,
            ...(exceedsBody ? { endHandling: 'duration' as const } : {}),
          },
          { recordUndo }
        );
        setDragFeedback({
          label: ov.label,
          start: nextStart,
          end: roundTime(nextStart + nextDur),
          dur: nextDur,
        });
      }
    });
  };

  // Track 5: Voice move / trim_start / trim_end
  const startVoiceDrag = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'voice' });
    if (!onUpdateVoiceTiming) return;
    const origStart = voiceStart;
    const origDur = voiceDur;
    const origIn = Math.max(0, video.voice.inPoint || 0);
    const origOut = Math.max(origIn + 0.3, video.voice.outPoint || origIn + origDur);
    const assetMax = Math.max(origOut, video.voice.assetDurationSec || origOut);

    beginHorizontalDrag(e, (dxSec, origTotal, recordUndo) => {
      if (mode === 'move') {
        const maxStart = Math.max(0, origTotal - Math.min(origDur, origTotal));
        const nextStart = roundTime(Math.max(0, Math.min(maxStart, origStart + dxSec)));
        onUpdateVoiceTiming({ startTime: nextStart }, { recordUndo });
        setDragFeedback({
          label: 'Voice',
          start: nextStart,
          end: roundTime(nextStart + origDur),
          dur: origDur,
        });
      } else if (mode === 'trim_start') {
        const minDx = Math.max(-origStart, -origIn);
        const maxDx = origDur - 0.3;
        const clampedDx = Math.max(minDx, Math.min(maxDx, dxSec));
        const nextStart = roundTime(origStart + clampedDx);
        const nextIn = roundTime(Math.max(0, origIn + clampedDx));
        const nextDur = roundTime(Math.max(0.3, origDur - clampedDx));
        onUpdateVoiceTiming({ startTime: nextStart, inPoint: nextIn }, { recordUndo });
        setDragFeedback({
          label: 'Voice',
          start: nextStart,
          end: roundTime(nextStart + nextDur),
          dur: nextDur,
        });
      } else {
        const maxSpanFromAsset = video.voice.loop
          ? origTotal - origStart
          : Math.max(0.3, assetMax - origIn);
        const maxDur = Math.min(Math.max(0.3, origTotal - origStart), maxSpanFromAsset);
        const nextDur = roundTime(Math.max(0.3, Math.min(maxDur, origDur + dxSec)));
        const nextOut = roundTime(origIn + nextDur);
        onUpdateVoiceTiming({ outPoint: nextOut }, { recordUndo });
        setDragFeedback({
          label: 'Voice',
          start: origStart,
          end: roundTime(origStart + nextDur),
          dur: nextDur,
        });
      }
    });
  };

  // Track 6: Music move / trim_start / trim_end (auto-switches timelineMode -> 'custom')
  const startMusicDrag = (
    e: React.PointerEvent<HTMLElement>,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectTarget({ kind: 'music' });
    if (!onUpdateMusicTiming) return;
    const origStart = musicStart;
    const origEnd = musicEnd;
    const origDur = musicDur;

    beginHorizontalDrag(e, (dxSec, origTotal, recordUndo) => {
      if (mode === 'move') {
        const maxStart = Math.max(0, origTotal - Math.min(origDur, origTotal));
        const nextStart = roundTime(Math.max(0, Math.min(maxStart, origStart + dxSec)));
        const nextEnd = roundTime(Math.min(origTotal, nextStart + origDur));
        onUpdateMusicTiming(
          {
            timelineMode: 'custom',
            startTime: nextStart,
            endTime: nextEnd,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: 'Nhạc nền',
          start: nextStart,
          end: nextEnd,
          dur: roundTime(nextEnd - nextStart),
        });
      } else if (mode === 'trim_start') {
        const maxDx = origDur - 0.4;
        const clampedDx = Math.max(-origStart, Math.min(maxDx, dxSec));
        const nextStart = roundTime(origStart + clampedDx);
        onUpdateMusicTiming(
          {
            timelineMode: 'custom',
            startTime: nextStart,
            endTime: origEnd,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: 'Nhạc nền',
          start: nextStart,
          end: origEnd,
          dur: roundTime(origEnd - nextStart),
        });
      } else {
        const nextEnd = roundTime(Math.max(origStart + 0.4, Math.min(origTotal, origEnd + dxSec)));
        onUpdateMusicTiming(
          {
            timelineMode: 'custom',
            startTime: origStart,
            endTime: nextEnd,
          },
          { recordUndo }
        );
        setDragFeedback({
          label: 'Nhạc nền',
          start: origStart,
          end: nextEnd,
          dur: roundTime(nextEnd - origStart),
        });
      }
    });
  };

  const titleHasMultiRows = extraTitleClips.length > 0;

  return (
    <div className="rounded-xl bg-[#0D0F15] border border-white/[0.08] overflow-hidden select-none">
      {/* Timeline Action Strip */}
      <div className="h-9 px-3 bg-[#131620] border-b border-white/[0.08] flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono-tabular font-semibold text-[#E4B872]">
            {formatTimecode(playheadTime)}
          </span>
          <span className="text-zinc-500">/</span>
          <span className="font-mono-tabular text-zinc-300">
            {formatTimecode(totalSec)}
          </span>
          {durations.musicCutClamped && (
            <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200 text-[10px]">
              Đã cắt theo nhạc
            </span>
          )}
          {dragFeedback && (
            <span className="px-2 py-0.5 rounded bg-[#D4A359]/20 border border-[#D4A359]/50 text-[#F5DFB0] font-mono-tabular text-[10px] truncate">
              {dragFeedback.label}: {dragFeedback.start.toFixed(2)}s → {dragFeedback.end.toFixed(2)}s ({dragFeedback.dur.toFixed(2)}s)
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            disabled={!canSplitAtPlayhead}
            onClick={() => {
              if (!activeSceneAtPlayhead || !onCutSceneAtPlayhead) return;
              onCutSceneAtPlayhead(
                activeSceneAtPlayhead.scene.sceneId,
                roundTime(playheadTime - activeSceneAtPlayhead.start)
              );
            }}
            title="Cắt cảnh tại vị trí đầu đọc (tối thiểu 0.25s mỗi phần)"
            className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 disabled:cursor-not-allowed text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
          >
            <Scissors className="w-3 h-3 text-[#E4B872]" />
            <span>Cắt tại Playhead</span>
          </button>

          {selectedSceneObj && onReplaceSceneRequest && (
            <button
              type="button"
              onClick={() => onReplaceSceneRequest(selectedSceneObj.sceneId)}
              title="Thay thế clip của cảnh đang chọn"
              className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[#F5DFB0] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3 text-[#E4B872]" />
              <span>Thay Clip</span>
            </button>
          )}

          {selectedSceneObj && onReorderScene && (
            <>
              <button
                type="button"
                disabled={sortedScenes.findIndex((s) => s.sceneId === selectedSceneObj.sceneId) <= 0}
                onClick={() => onReorderScene(selectedSceneObj.sceneId, -1)}
                title="Đẩy cảnh sang trái"
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3" />
                <span>←</span>
              </button>
              <button
                type="button"
                disabled={
                  sortedScenes.findIndex((s) => s.sceneId === selectedSceneObj.sceneId) >=
                  sortedScenes.length - 1
                }
                onClick={() => onReorderScene(selectedSceneObj.sceneId, 1)}
                title="Đẩy cảnh sang phải"
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-35 text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <span>→</span>
              </button>
            </>
          )}

          {selectedSceneObj && onDeleteScene && sortedScenes.length > 1 && (
            <button
              type="button"
              onClick={() => onDeleteScene(selectedSceneObj.sceneId)}
              title="Xóa cảnh đang chọn"
              className="h-6 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Xóa cảnh</span>
            </button>
          )}

          {selectedOverlayObj && (
            <>
              {onQuickEditOverlay && (
                <button
                  type="button"
                  onClick={() => onQuickEditOverlay(selectedOverlayObj.id)}
                  title="Mở bảng chỉnh sửa nhanh Overlay"
                  className="h-6 px-2 rounded bg-purple-500/20 hover:bg-purple-500/35 border border-purple-400/45 text-purple-100 font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3" />
                  <span>Chỉnh nhanh OVL</span>
                </button>
              )}
              {onReplaceOverlay && (
                <button
                  type="button"
                  onClick={() => onReplaceOverlay(selectedOverlayObj.id)}
                  title="Thay thế overlay khác"
                  className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[#F5DFB0] font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                  <span>Thay thế</span>
                </button>
              )}
              {onDeleteOverlay && (
                <button
                  type="button"
                  onClick={() => onDeleteOverlay(selectedOverlayObj.id)}
                  title="Xóa overlay đang chọn"
                  className="h-6 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Xóa OVL</span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Multi-Track Grid */}
      <div className="flex">
        {/* Track Labels Column */}
        <div className="w-28 shrink-0 bg-[#11131B] border-r border-white/[0.08] text-[10.5px] font-medium">
          <div className="h-6 px-2.5 border-b border-white/[0.08] flex items-center text-zinc-500">
            Mốc giây
          </div>
          <button
            type="button"
            onClick={() => onSelectTarget({ kind: 'intro' })}
            className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
              selectedTarget?.kind === 'intro' ? 'bg-white/[0.07] text-[#E4B872]' : 'text-zinc-300 hover:bg-white/[0.03]'
            }`}
          >
            <ImageIcon className="w-3 h-3 text-sky-400 shrink-0" />
            <span className="truncate">1. Intro</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onSelectTarget({
                kind: 'scene',
                sceneId: activeSceneAtPlayhead?.scene.sceneId || sortedScenes[0]?.sceneId || '',
              })
            }
            className={`w-full h-10 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
              selectedTarget?.kind === 'scene'
                ? 'bg-white/[0.07] text-[#E4B872]'
                : 'text-[#E4B872]/85 hover:bg-white/[0.03]'
            }`}
          >
            <Film className="w-3 h-3 shrink-0" />
            <span className="truncate">2. Main Video</span>
          </button>
          {!titleHasMultiRows ? (
            <button
              type="button"
              onClick={() => onSelectTarget({ kind: 'title' })}
              className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
                selectedTarget?.kind === 'title' ? 'bg-white/[0.07] text-amber-300' : 'text-zinc-300 hover:bg-white/[0.03]'
              }`}
            >
              <Type className="w-3 h-3 text-amber-400 shrink-0" />
              <span className="truncate">3. Title</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={() => onSelectTarget({ kind: 'title' })}
                className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
                  selectedTarget?.kind === 'title' && !selectedTarget.clipId
                    ? 'bg-white/[0.07] text-amber-300'
                    : 'text-zinc-300 hover:bg-white/[0.03]'
                }`}
              >
                <Type className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="truncate">3.1 Title chính</span>
              </button>
              {extraTitleClips.map((clip, cIdx) => {
                const isSel =
                  selectedTarget?.kind === 'title' && selectedTarget.clipId === clip.id;
                return (
                  <button
                    key={`t_lbl_${clip.id}`}
                    type="button"
                    onClick={() => onSelectTarget({ kind: 'title', clipId: clip.id })}
                    title={clip.name}
                    className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
                      isSel
                        ? 'bg-white/[0.07] text-amber-300'
                        : 'text-zinc-300 hover:bg-white/[0.03]'
                    }`}
                  >
                    <Type className="w-3 h-3 text-amber-400 shrink-0" />
                    <span className="truncate">
                      3.{cIdx + 2} {clip.name.replace(/^Title:\s*/i, '')}
                    </span>
                  </button>
                );
              })}
            </>
          )}
          {overlayTrackItems.length <= 1 ? (
            <button
              type="button"
              onClick={() =>
                onSelectTarget({
                  kind: 'overlay',
                  overlayId: overlayTrackItems[0]?.id || video.overlays[0]?.id || '',
                })
              }
              className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
                selectedTarget?.kind === 'overlay' ? 'bg-white/[0.07] text-purple-300' : 'text-zinc-300 hover:bg-white/[0.03]'
              }`}
            >
              <Sparkles className="w-3 h-3 text-purple-400 shrink-0" />
              <span className="truncate">4. Overlay</span>
            </button>
          ) : (
            overlayTrackItems.map((ov, ovIdx) => {
              const isSelected =
                selectedTarget?.kind === 'overlay' &&
                selectedTarget.overlayId === ov.id;
              return (
                <button
                  key={`ov_lbl_${ov.id}`}
                  type="button"
                  onClick={() =>
                    onSelectTarget({
                      kind: 'overlay',
                      overlayId: ov.id,
                    })
                  }
                  title={`Overlay ${ovIdx + 1}: ${ov.label}`}
                  className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
                    isSelected
                      ? 'bg-white/[0.07] text-purple-300'
                      : 'text-zinc-300 hover:bg-white/[0.03]'
                  }`}
                >
                  <Sparkles className="w-3 h-3 text-purple-400 shrink-0" />
                  <span className="truncate">
                    4.{ovIdx + 1} {ov.label}
                  </span>
                </button>
              );
            })
          )}
          <button
            type="button"
            onClick={() => onSelectTarget({ kind: 'voice' })}
            className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
              selectedTarget?.kind === 'voice' ? 'bg-white/[0.07] text-teal-300' : 'text-zinc-300 hover:bg-white/[0.03]'
            }`}
          >
            <Mic className="w-3 h-3 text-teal-400 shrink-0" />
            <span className="truncate">5. Voice</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectTarget({ kind: 'music' })}
            className={`w-full h-8 px-2.5 border-b border-white/[0.05] flex items-center gap-1.5 text-left cursor-pointer ${
              selectedTarget?.kind === 'music' ? 'bg-white/[0.07] text-emerald-300' : 'text-zinc-300 hover:bg-white/[0.03]'
            }`}
          >
            <Music className="w-3 h-3 text-emerald-400 shrink-0" />
            <span className="truncate">6. Nhạc nền</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectTarget({ kind: 'outro' })}
            className={`w-full h-8 px-2.5 flex items-center gap-1.5 text-left cursor-pointer ${
              selectedTarget?.kind === 'outro' ? 'bg-white/[0.07] text-sky-300' : 'text-zinc-300 hover:bg-white/[0.03]'
            }`}
          >
            <Lock className="w-3 h-3 text-sky-400 shrink-0" />
            <span className="truncate">7. Outro</span>
          </button>
        </div>

        {/* Interactive Track Canvas */}
        <div ref={tracksContainerRef} className="flex-1 min-w-0 relative">
          {/* Time Ruler */}
          <div
            onPointerDown={handleRulerPointerDown}
            className="h-6 border-b border-white/[0.08] bg-[#141722] relative cursor-ew-resize"
          >
            {ticks.map((t) => (
              <div
                key={t}
                style={{ left: pct(t) }}
                className="absolute top-0 bottom-0 flex items-center"
              >
                <div className="w-px h-2 bg-zinc-600 self-end" />
                <span className="ml-1 text-[9.5px] font-mono-tabular text-zinc-400 -translate-x-1/2">
                  {t}s
                </span>
              </div>
            ))}
          </div>

          {/* 1. Intro Track */}
          <div
            onClick={(e) => {
              onSelectTarget({ kind: 'intro' });
              seekAtClientX(e.clientX);
            }}
            className={`h-8 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
              selectedTarget?.kind === 'intro' ? 'bg-sky-500/[0.06]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
            }`}
          >
            {video.intro.enabled && durations.introDuration > 0 && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (justDraggedRef.current) return;
                  onSelectTarget({ kind: 'intro' });
                  onSeek(roundTime(introStart + 0.1));
                }}
                style={{ left: pct(introStart), width: pct(durations.introDuration) }}
                title={`Intro: ${video.intro.label} (${durations.introDuration.toFixed(1)}s) · Kéo mép phải để chỉnh thời lượng`}
                className={`group absolute top-1 bottom-1 rounded border text-[10px] px-1.5 flex items-center truncate cursor-pointer ${
                  selectedTarget?.kind === 'intro'
                    ? 'bg-sky-500/35 border-sky-300 text-white'
                    : 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                }`}
              >
                <span className="truncate">
                  Intro: {video.intro.label} ({durations.introDuration.toFixed(1)}s)
                </span>
                {onUpdateIntroDuration && (
                  <div
                    onPointerDown={startIntroTrim}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                  />
                )}
              </div>
            )}
          </div>

          {/* 2. Main Video Scenes Track (+ INSERT segments) */}
          <div
            onClick={(e) => {
              const t = seekAtClientX(e.clientX);
              const hitSc =
                scenePositions.find((sp) => t >= sp.start && t <= sp.end)?.scene ||
                sortedScenes[0];
              onSelectTarget({
                kind: 'scene',
                sceneId: hitSc?.sceneId || '',
              });
            }}
            className={`h-10 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
              selectedTarget?.kind === 'scene' ? 'bg-[#D4A359]/[0.05]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
            }`}
          >
            {scenePositions.map(({ scene, start, idx }) => {
              const isSelected =
                selectedTarget?.kind === 'scene' &&
                selectedTarget.sceneId === scene.sceneId;
              const isMissing = !scene.sourceAssetId;
              const hasWarn = Boolean(scene.shortFootageWarning);
              const canTrimStart = Boolean(
                onUpdateSceneTiming && scene.sourceType !== 'image' && !scene.loop
              );
              return (
                <div
                  key={scene.sceneId}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (justDraggedRef.current) return;
                    onSelectTarget({ kind: 'scene', sceneId: scene.sceneId });
                    onSeek(roundTime(start + 0.05));
                  }}
                  style={{
                    left: pct(start),
                    width: pct(scene.duration),
                  }}
                  title={`Cảnh #${idx + 1}: ${scene.sourceName} (${scene.duration.toFixed(
                    1
                  )}s · In ${scene.inPoint.toFixed(1)}s–Out ${scene.outPoint.toFixed(1)}s) · Kéo 2 mép để cắt In/Out`}
                  className={`group absolute top-1 bottom-1 rounded border text-[10px] px-1.5 flex items-center gap-1 overflow-hidden cursor-pointer transition-colors ${
                    isMissing
                      ? 'bg-rose-500/25 border-rose-400 text-rose-100'
                      : isSelected
                      ? 'bg-[#D4A359]/40 border-[#F5DFB0] text-white ring-1 ring-[#D4A359]'
                      : hasWarn
                      ? 'bg-amber-500/25 border-amber-400/70 text-amber-100'
                      : 'bg-[#D4A359]/20 border-[#D4A359]/55 text-[#F5DFB0] hover:bg-[#D4A359]/30'
                  }`}
                >
                  {canTrimStart && (
                    <div
                      onPointerDown={(e) => startSceneTrim(e, scene, idx, start, 'trim_start')}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                    />
                  )}
                  {hasWarn && <AlertTriangle className="w-2.5 h-2.5 text-amber-300 shrink-0" />}
                  <span className="font-mono-tabular font-bold shrink-0">#{idx + 1}</span>
                  <span className="truncate">{scene.sourceName}</span>
                  <span className="ml-auto font-mono-tabular opacity-80 shrink-0">
                    {scene.duration.toFixed(1)}s
                  </span>
                  {onUpdateSceneTiming && (
                    <div
                      onPointerDown={(e) => startSceneTrim(e, scene, idx, start, 'trim_end')}
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                    />
                  )}
                </div>
              );
            })}

            {insertSegments.map((seg) => {
              const isSelected =
                selectedTarget?.kind === 'overlay' &&
                selectedTarget.overlayId === seg.overlay.id;
              return (
                <div
                  key={`ins_${seg.overlay.id}`}
                  onPointerDown={(e) =>
                    startInsertDrag(e, seg.overlay, seg.start, seg.duration, 'move')
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (justDraggedRef.current) return;
                    onSelectTarget({ kind: 'overlay', overlayId: seg.overlay.id });
                    onSeek(roundTime(seg.start + 0.05));
                    openOverlayMenuAtRect(
                      seg.overlay.id,
                      e.currentTarget.getBoundingClientRect()
                    );
                  }}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setOverlayMenu(null);
                    onSelectTarget({ kind: 'overlay', overlayId: seg.overlay.id });
                    onQuickEditOverlay?.(seg.overlay.id);
                  }}
                  style={{
                    left: pct(seg.start),
                    width: pct(seg.duration),
                  }}
                  title={`[INSERT] ${seg.overlay.label} (${seg.duration.toFixed(1)}s) · Kéo để dời vị trí chèn hoặc chỉnh mép phải, bấm để mở menu`}
                  className={`group absolute top-1 bottom-1 rounded border text-[10px] px-1.5 flex items-center gap-1 overflow-hidden cursor-grab active:cursor-grabbing ${
                    isSelected
                      ? 'bg-emerald-500/45 border-emerald-200 text-white ring-1 ring-emerald-300'
                      : 'bg-emerald-500/25 border-emerald-400/70 text-emerald-100 hover:bg-emerald-500/35'
                  }`}
                >
                  <span className="px-1 rounded bg-emerald-950/70 text-[8.5px] font-mono font-bold shrink-0">
                    INSERT
                  </span>
                  <span className="truncate">{seg.overlay.label}</span>
                  <span className="ml-auto font-mono-tabular opacity-80 shrink-0">
                    {seg.duration.toFixed(1)}s
                  </span>
                  {onUpdateOverlayTiming && (
                    <div
                      onPointerDown={(e) =>
                        startInsertDrag(e, seg.overlay, seg.start, seg.duration, 'trim_end')
                      }
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* 3. Title Track(s) - Draggable & Trimmable, auto-syncs after_intro <-> absolute */}
          <div
            onClick={(e) => {
              onSelectTarget({ kind: 'title' });
              seekAtClientX(e.clientX);
            }}
            className={`h-8 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
              selectedTarget?.kind === 'title' && !selectedTarget.clipId
                ? 'bg-amber-500/[0.06]'
                : 'bg-[#0B0C11] hover:bg-white/[0.02]'
            }`}
          >
            {video.title.enabled && (
              <div
                onPointerDown={(e) => startTitleDrag(e, 'move')}
                onClick={(e) => {
                  e.stopPropagation();
                  if (justDraggedRef.current) return;
                  onSelectTarget({ kind: 'title' });
                  onSeek(roundTime(Math.max(0, titleStart + 0.1)));
                }}
                style={{
                  left: pct(titleStart),
                  width: pct(titleDur),
                }}
                title={`Title: ${video.title.line1 || video.title.templateName} (${titleStart.toFixed(2)}s → ${(titleStart + titleDur).toFixed(2)}s) · Kéo để di chuyển vị trí hoặc kéo 2 mép để đổi thời lượng`}
                className={`group absolute top-1 bottom-1 rounded border text-[10px] px-2 flex items-center gap-1 truncate cursor-grab active:cursor-grabbing ${
                  selectedTarget?.kind === 'title' && !selectedTarget.clipId
                    ? 'bg-amber-500/40 border-amber-300 text-white ring-1 ring-amber-300/70'
                    : 'bg-amber-500/20 border-amber-400/50 text-amber-100 hover:bg-amber-500/30'
                }`}
              >
                {onUpdateTitleTiming && (
                  <div
                    onPointerDown={(e) => startTitleDrag(e, 'trim_start')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                  />
                )}
                <span className="truncate">
                  {video.title.line1 || video.title.templateName}
                </span>
                <span className="ml-auto font-mono-tabular text-[9px] opacity-75 shrink-0">
                  {titleDur.toFixed(1)}s
                </span>
                {onUpdateTitleTiming && (
                  <div
                    onPointerDown={(e) => startTitleDrag(e, 'trim_end')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                  />
                )}
              </div>
            )}
          </div>

          {extraTitleClips.map((clip, cIdx) => {
            const clipStart = clip.batchAnchor
              ? resolveExtraClipStartTime(
                  clip,
                  durations.introDuration,
                  durations.bodyDuration,
                  totalSec
                )
              : roundTime(
                  Math.max(0, Math.min(Math.max(0, totalSec - 0.4), clip.startTime || 0))
                );
            const clipDur = roundTime(
              Math.max(0.4, Math.min(clip.duration || 3, Math.max(0.4, totalSec - clipStart)))
            );
            const isSel =
              selectedTarget?.kind === 'title' && selectedTarget.clipId === clip.id;
            const clipLabel = `T${cIdx + 2}: ${clip.name.replace(/^Title:\s*/i, '')}`;
            return (
              <div
                key={`t_row_${clip.id}`}
                onClick={(e) => {
                  onSelectTarget({ kind: 'title', clipId: clip.id });
                  seekAtClientX(e.clientX);
                }}
                className={`h-8 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
                  isSel ? 'bg-amber-500/[0.06]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
                }`}
              >
                <div
                  onPointerDown={(e) =>
                    startExtraTitleDrag(
                      e,
                      clip.id,
                      clipLabel,
                      clipStart,
                      clipDur,
                      clip.batchAnchor?.mode,
                      'move'
                    )
                  }
                  onClick={(e) => {
                    e.stopPropagation();
                    if (justDraggedRef.current) return;
                    onSelectTarget({ kind: 'title', clipId: clip.id });
                    onSeek(roundTime(Math.max(0, clipStart + 0.1)));
                  }}
                  style={{
                    left: pct(clipStart),
                    width: pct(clipDur),
                  }}
                  title={`${clip.name} (${clipStart.toFixed(2)}s → ${(clipStart + clipDur).toFixed(2)}s) · Kéo để di chuyển hoặc đổi thời lượng`}
                  className={`group absolute top-1 bottom-1 rounded border text-[10px] px-2 flex items-center gap-1 truncate cursor-grab active:cursor-grabbing ${
                    isSel
                      ? 'bg-amber-500/40 border-amber-300 text-white ring-1 ring-amber-300/70'
                      : 'bg-amber-500/20 border-amber-400/50 text-amber-100 hover:bg-amber-500/35'
                  }`}
                >
                  {onUpdateExtraClipTiming && (
                    <div
                      onPointerDown={(e) =>
                        startExtraTitleDrag(
                          e,
                          clip.id,
                          clipLabel,
                          clipStart,
                          clipDur,
                          clip.batchAnchor?.mode,
                          'trim_start'
                        )
                      }
                      onClick={(e) => e.stopPropagation()}
                      className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                    />
                  )}
                  <span className="truncate">{clipLabel}</span>
                  <span className="ml-auto font-mono-tabular text-[9px] opacity-75 shrink-0">
                    {clipDur.toFixed(1)}s
                  </span>
                  {onUpdateExtraClipTiming && (
                    <div
                      onPointerDown={(e) =>
                        startExtraTitleDrag(
                          e,
                          clip.id,
                          clipLabel,
                          clipStart,
                          clipDur,
                          clip.batchAnchor?.mode,
                          'trim_end'
                        )
                      }
                      onClick={(e) => e.stopPropagation()}
                      className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                    />
                  )}
                </div>
              </div>
            );
          })}

          {/* 4. Overlay Tracks (dedicated non-overlapping layer row per overlay; click anywhere on row to open, click overlay for menu, double-click for quick edit) */}
          {(overlayTrackItems.length <= 1 ? [overlayTrackItems[0] ?? null] : overlayTrackItems).map(
            (ov, idx) => {
              const isRowSelected =
                selectedTarget?.kind === 'overlay' &&
                (!ov || selectedTarget.overlayId === ov.id);
              return (
                <div
                  key={ov ? `ov_row_${ov.id}` : 'ov_row_empty'}
                  onClick={(e) => {
                    onSelectTarget({
                      kind: 'overlay',
                      overlayId: ov?.id || overlayTrackItems[0]?.id || video.overlays[0]?.id || '',
                    });
                    seekAtClientX(e.clientX);
                  }}
                  className={`h-8 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
                    isRowSelected ? 'bg-purple-500/[0.06]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
                  }`}
                >
                  {ov && (() => {
                    const isSelected =
                      selectedTarget?.kind === 'overlay' &&
                      selectedTarget.overlayId === ov.id;
                    const ovStart = resolveOverlayStartTime(
                      ov,
                      durations.introDuration,
                      durations.bodyDuration,
                      totalSec,
                      video.outro.enabled
                    );
                    return (
                      <div
                        onPointerDown={(e) => startOverlayDrag(e, ov, 'move')}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (justDraggedRef.current) return;
                          onSelectTarget({ kind: 'overlay', overlayId: ov.id });
                          if (playheadTime < ovStart || playheadTime > ovStart + ov.durationSec) {
                            onSeek(roundTime(ovStart + 0.05));
                          }
                          openOverlayMenuAtRect(ov.id, e.currentTarget.getBoundingClientRect());
                        }}
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setOverlayMenu(null);
                          onSelectTarget({ kind: 'overlay', overlayId: ov.id });
                          onQuickEditOverlay?.(ov.id);
                        }}
                        style={{
                          left: pct(ovStart),
                          width: pct(ov.durationSec),
                          zIndex: isSelected ? 15 : 5 + idx,
                        }}
                        title={`Lớp #${idx + 1}: ${ov.label} (${ovStart.toFixed(2)}s → ${(ovStart + ov.durationSec).toFixed(2)}s) · Bấm để mở menu, nháy đúp để sửa nhanh, kéo để di chuyển`}
                        className={`group absolute top-1 bottom-1 rounded border text-[10px] px-2 flex items-center gap-1 truncate cursor-grab active:cursor-grabbing ${
                          isSelected
                            ? 'bg-purple-500/45 border-purple-200 text-white ring-1 ring-purple-300'
                            : 'bg-purple-500/20 border-purple-400/50 text-purple-100 hover:bg-purple-500/30'
                        }`}
                      >
                        {onUpdateOverlayTiming && (
                          <div
                            onPointerDown={(e) => startOverlayDrag(e, ov, 'trim_start')}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                          />
                        )}
                        <span className="font-mono text-[9px] opacity-75 shrink-0">L{idx + 1}</span>
                        <span className="truncate">{ov.label}</span>
                        {onUpdateOverlayTiming && (
                          <div
                            onPointerDown={(e) => startOverlayDrag(e, ov, 'trim_end')}
                            onClick={(e) => e.stopPropagation()}
                            className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                          />
                        )}
                      </div>
                    );
                  })()}
                </div>
              );
            }
          )}

          {/* 5. Voice Track (Draggable & Trimmable) */}
          <div
            onClick={(e) => {
              onSelectTarget({ kind: 'voice' });
              seekAtClientX(e.clientX);
            }}
            className={`h-8 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
              selectedTarget?.kind === 'voice' ? 'bg-teal-500/[0.06]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
            }`}
          >
            {video.voice.enabled && video.voice.mediaId && (
              <div
                onPointerDown={(e) => startVoiceDrag(e, 'move')}
                onClick={(e) => {
                  e.stopPropagation();
                  if (justDraggedRef.current) return;
                  onSelectTarget({ kind: 'voice' });
                  onSeek(roundTime(voiceStart + 0.1));
                }}
                style={{
                  left: pct(voiceStart),
                  width: pct(voiceDur),
                }}
                title={`Voice: ${video.voice.assetName || 'Ghi âm'} (${voiceStart.toFixed(2)}s → ${(voiceStart + voiceDur).toFixed(2)}s) · Kéo để dời vị trí hoặc kéo 2 mép để cắt In/Out`}
                className={`group absolute top-1 bottom-1 rounded border text-[10px] px-2 flex items-center gap-1 truncate cursor-grab active:cursor-grabbing ${
                  selectedTarget?.kind === 'voice'
                    ? 'bg-teal-500/40 border-teal-300 text-white ring-1 ring-teal-300/70'
                    : 'bg-teal-500/20 border-teal-400/50 text-teal-100 hover:bg-teal-500/30'
                }`}
              >
                {onUpdateVoiceTiming && (
                  <div
                    onPointerDown={(e) => startVoiceDrag(e, 'trim_start')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                  />
                )}
                <span className="truncate">
                  Voice: {video.voice.assetName || 'Ghi âm'}
                </span>
                <span className="ml-auto font-mono-tabular text-[9px] opacity-75 shrink-0">
                  {voiceDur.toFixed(1)}s
                </span>
                {onUpdateVoiceTiming && (
                  <div
                    onPointerDown={(e) => startVoiceDrag(e, 'trim_end')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                  />
                )}
              </div>
            )}
          </div>

          {/* 6. Music Track (Draggable & Trimmable, auto-switches timelineMode -> 'custom') */}
          <div
            onClick={(e) => {
              onSelectTarget({ kind: 'music' });
              seekAtClientX(e.clientX);
            }}
            className={`h-8 border-b border-white/[0.05] relative cursor-pointer transition-colors ${
              selectedTarget?.kind === 'music' ? 'bg-emerald-500/[0.06]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
            }`}
          >
            {video.music.enabled && (
              <div
                onPointerDown={(e) => startMusicDrag(e, 'move')}
                onClick={(e) => {
                  e.stopPropagation();
                  if (justDraggedRef.current) return;
                  onSelectTarget({ kind: 'music' });
                  onSeek(roundTime(musicStart + 0.1));
                }}
                style={{
                  left: pct(musicStart),
                  width: pct(musicDur),
                }}
                title={`Nhạc nền: ${video.music.label} (${musicStart.toFixed(2)}s → ${musicEnd.toFixed(2)}s) · Kéo để dời vùng phát hoặc chỉnh 2 mép`}
                className={`group absolute top-1 bottom-1 rounded border text-[10px] px-2 flex items-center gap-1 truncate cursor-grab active:cursor-grabbing ${
                  selectedTarget?.kind === 'music'
                    ? 'bg-emerald-500/40 border-emerald-300 text-white ring-1 ring-emerald-300/70'
                    : 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100 hover:bg-emerald-500/30'
                }`}
              >
                {onUpdateMusicTiming && (
                  <div
                    onPointerDown={(e) => startMusicDrag(e, 'trim_start')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                  />
                )}
                <span className="truncate">{video.music.label}</span>
                <span className="ml-auto font-mono-tabular text-[9px] opacity-75 shrink-0">
                  {musicDur.toFixed(1)}s
                </span>
                {onUpdateMusicTiming && (
                  <div
                    onPointerDown={(e) => startMusicDrag(e, 'trim_end')}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute right-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-r"
                  />
                )}
              </div>
            )}
          </div>

          {/* 7. Outro Track */}
          <div
            onClick={(e) => {
              onSelectTarget({ kind: 'outro' });
              seekAtClientX(e.clientX);
            }}
            className={`h-8 relative cursor-pointer transition-colors ${
              selectedTarget?.kind === 'outro' ? 'bg-sky-500/[0.06]' : 'bg-[#0B0C11] hover:bg-white/[0.02]'
            }`}
          >
            {video.outro.enabled && durations.outroDuration > 0 && (
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (justDraggedRef.current) return;
                  onSelectTarget({ kind: 'outro' });
                  onSeek(roundTime(outroStart + 0.1));
                }}
                style={{
                  left: pct(outroStart),
                  width: pct(durations.outroDuration),
                }}
                title={`Outro: ${video.outro.label} (${durations.outroDuration.toFixed(1)}s) · Kéo mép trái để chỉnh thời lượng`}
                className={`group absolute top-1 bottom-1 rounded border text-[10px] px-2 flex items-center truncate cursor-pointer ${
                  selectedTarget?.kind === 'outro'
                    ? 'bg-sky-500/35 border-sky-300 text-white'
                    : 'bg-sky-500/20 border-sky-400/50 text-sky-100'
                }`}
              >
                {onUpdateOutroDuration && (
                  <div
                    onPointerDown={startOutroTrim}
                    onClick={(e) => e.stopPropagation()}
                    className="absolute left-0 top-0 bottom-0 w-1.5 cursor-ew-resize hover:bg-white/40 rounded-l"
                  />
                )}
                <span className="truncate">
                  Outro: {video.outro.label} ({durations.outroDuration.toFixed(1)}s)
                  {video.outro.mode === 'locked_random' ? ' [Khóa]' : ''}
                </span>
              </div>
            )}
          </div>

          {/* Playhead Needle */}
          <div
            style={{ left: playheadLeftPct }}
            className="absolute top-0 bottom-0 w-px bg-[#F5DFB0] pointer-events-none z-20"
          >
            <div className="w-2.5 h-2.5 -ml-[4.5px] bg-[#D4A359] rotate-45 -mt-0.5 rounded-[1px]" />
          </div>
        </div>
      </div>

      {/* Floating Overlay Object Customization Menu */}
      {overlayMenu && menuOverlayObj && (
        <div
          ref={overlayMenuRef}
          style={{ left: overlayMenu.left, top: overlayMenu.top }}
          className="fixed z-[95] w-56 rounded-xl bg-[#151824] border border-[#D4A359]/50 shadow-2xl p-1.5 text-xs space-y-0.5"
        >
          <div className="px-2 py-1 border-b border-white/[0.08] flex items-center gap-1.5 text-[10.5px] text-zinc-400">
            <Sparkles className="w-3 h-3 text-purple-300 shrink-0" />
            <span className="font-medium text-zinc-200 truncate">{menuOverlayObj.label}</span>
          </div>

          {onQuickEditOverlay && (
            <button
              type="button"
              onClick={() => {
                const targetId = menuOverlayObj.id;
                setOverlayMenu(null);
                onQuickEditOverlay(targetId);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-100 flex items-center gap-2 text-left cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-purple-300 shrink-0" />
              <span>Chỉnh sửa nhanh</span>
              <span className="ml-auto text-[9.5px] text-zinc-500">Nháy đúp</span>
            </button>
          )}

          {onReplaceOverlay && (
            <button
              type="button"
              onClick={() => {
                const targetId = menuOverlayObj.id;
                setOverlayMenu(null);
                onReplaceOverlay(targetId);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-[#F5DFB0] flex items-center gap-2 text-left cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#E4B872] shrink-0" />
              <span>Thay thế overlay khác</span>
            </button>
          )}

          {onDuplicateOverlay && (
            <button
              type="button"
              onClick={() => {
                const targetId = menuOverlayObj.id;
                setOverlayMenu(null);
                onDuplicateOverlay(targetId);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-white/[0.08] text-zinc-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5 text-sky-300 shrink-0" />
              <span>Nhân bản thành lớp mới</span>
            </button>
          )}

          {onDeleteOverlay && (
            <button
              type="button"
              onClick={() => {
                const targetId = menuOverlayObj.id;
                setOverlayMenu(null);
                onDeleteOverlay(targetId);
              }}
              className="w-full px-2.5 py-1.5 rounded-lg hover:bg-rose-500/20 text-rose-200 flex items-center gap-2 text-left cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-300 shrink-0" />
              <span>Xóa overlay này</span>
            </button>
          )}
        </div>
      )}

      {/* Selected Layer Quick Summary Footer */}
      {selectedScenePos && (
        <div className="px-3 py-1.5 bg-[#12151E] border-t border-white/[0.07] text-[10.5px] text-zinc-300 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Đang chọn:{' '}
            <strong className="text-[#E4B872]">{selectedScenePos.scene.sourceName}</strong>
          </span>
          <span className="font-mono-tabular">
            Timeline: {selectedScenePos.start.toFixed(2)}s → {selectedScenePos.end.toFixed(2)}s
          </span>
          <span className="font-mono-tabular">
            In/Out gốc: {selectedScenePos.scene.inPoint.toFixed(2)}s →{' '}
            {selectedScenePos.scene.outPoint.toFixed(2)}s ({selectedScenePos.scene.duration.toFixed(2)}s)
          </span>
        </div>
      )}

      {selectedTarget?.kind === 'title' && !selectedTarget.clipId && video.title.enabled && (
        <div className="px-3 py-1.5 bg-[#12151E] border-t border-white/[0.07] text-[10.5px] text-zinc-300 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Đang chọn:{' '}
            <strong className="text-amber-300">
              {video.title.line1 || video.title.templateName}
            </strong>
          </span>
          <span className="font-mono-tabular">
            Timeline: {titleStart.toFixed(2)}s → {(titleStart + titleDur).toFixed(2)}s ({titleDur.toFixed(2)}s)
          </span>
          <span>
            Chế độ:{' '}
            <strong className="text-zinc-100">
              {video.title.startMode === 'after_intro'
                ? `Sau Intro (+${(video.title.offsetSec || 0).toFixed(2)}s)`
                : `Giây cố định (${(video.title.startTime || 0).toFixed(2)}s)`}
            </strong>
          </span>
        </div>
      )}

      {selectedTarget?.kind === 'title' && selectedTarget.clipId && (() => {
        const extraClip = extraTitleClips.find((c) => c.id === selectedTarget.clipId);
        if (!extraClip) return null;
        return (
          <div className="px-3 py-1.5 bg-[#12151E] border-t border-white/[0.07] text-[10.5px] text-zinc-300 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span>
              Đang chọn: <strong className="text-amber-300">{extraClip.name}</strong>
            </span>
            <span className="font-mono-tabular">
              Timeline: {extraClip.startTime.toFixed(2)}s →{' '}
              {(extraClip.startTime + extraClip.duration).toFixed(2)}s ({extraClip.duration.toFixed(2)}s)
            </span>
          </div>
        );
      })()}

      {selectedTarget?.kind === 'voice' && video.voice.enabled && video.voice.mediaId && (
        <div className="px-3 py-1.5 bg-[#12151E] border-t border-white/[0.07] text-[10.5px] text-zinc-300 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Đang chọn:{' '}
            <strong className="text-teal-300">{video.voice.assetName || 'Voice'}</strong>
          </span>
          <span className="font-mono-tabular">
            Timeline: {voiceStart.toFixed(2)}s → {(voiceStart + voiceDur).toFixed(2)}s ({voiceDur.toFixed(2)}s)
          </span>
          <span className="font-mono-tabular">
            In/Out gốc: {(video.voice.inPoint || 0).toFixed(2)}s →{' '}
            {(video.voice.outPoint || 0).toFixed(2)}s
          </span>
        </div>
      )}

      {selectedTarget?.kind === 'music' && video.music.enabled && (
        <div className="px-3 py-1.5 bg-[#12151E] border-t border-white/[0.07] text-[10.5px] text-zinc-300 flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Đang chọn: <strong className="text-emerald-300">{video.music.label}</strong>
          </span>
          <span className="font-mono-tabular">
            Timeline: {musicStart.toFixed(2)}s → {musicEnd.toFixed(2)}s ({musicDur.toFixed(2)}s)
          </span>
          <span>
            Phạm vi:{' '}
            <strong className="text-zinc-100">
              {video.music.timelineMode === 'full_video'
                ? 'Toàn bộ video'
                : video.music.timelineMode === 'body_only'
                ? 'Sau Intro'
                : 'Tùy chỉnh'}
            </strong>
          </span>
        </div>
      )}
    </div>
  );
};

export const BatchVideoTimeline = React.memo(BatchVideoTimelineInner);
