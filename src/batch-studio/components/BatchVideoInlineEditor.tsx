import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookmarkPlus,
  CheckCircle2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../../audio-engine/AudioPlaybackEngine';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchMusicTimelineMode,
  BatchOverlayOption,
  BatchTitleStartMode,
} from '../../music-sync/batchRhythmEngine';
import { autoPreviewScheduler } from '../../motion-studio/engine/autoPreviewScheduler';
import { subscribeMotionTemplates } from '../../motion-studio/motionTemplateRepository';
import { subscribeMotionTitleRepository } from '../../motion-title-studio/motionTitleRepository';
import { PreviewCanvas } from '../../preview/PreviewCanvas';
import type { AspectRatio, AudioClip, MediaAsset, TimelineClip } from '../../types/studio';
import type { ExportResolutionPreset } from '../../render-engine/types';
import type {
  BrandLogoAsset,
  CubeLutAsset,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../../types/template';
import { ensureUniversalSlotGovernance } from '../../unified-motion/universalAdapter';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../../unified-motion/universalRepository';
import { formatTimecode, generateId, roundTime } from '../../utils/timecode';
import { compileBatchVideoToProject } from '../batchCompiler';
import type { BatchOverlayLayerItem, BatchVideoItem, FootageGroupTag } from '../types';
import type { BatchLibraryImageOption } from './BatchMotionOverlayCard';
import {
  BatchOverlayQuickEditModal,
  BatchOverlayReplaceModal,
} from './BatchOverlayQuickEditModal';
import { BatchInspectorTab, BatchVideoInspector } from './BatchVideoInspector';
import { BatchVideoTimeline, SelectedBatchTrackTarget } from './BatchVideoTimeline';

interface BatchVideoInlineEditorProps {
  video: BatchVideoItem;
  mediaById: Map<string, MediaAsset>;
  sourceVideos: MediaAsset[];
  audioAssets: MediaAsset[];
  footageGroupMap: Record<string, FootageGroupTag>;
  onSetFootageGroup: (assetId: string, group: FootageGroupTag) => void;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allLuts: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  onChangeVideo: (
    updater: (prev: BatchVideoItem) => BatchVideoItem,
    options?: { recordUndo?: boolean }
  ) => void;
  onSaveAsTemplate: (video: BatchVideoItem) => void;
  onOpenApplyTemplate: (video: BatchVideoItem) => void;
  onCollapse: () => void;
  onTriggerUploadForSlot: (
    kind: 'footage_replace' | 'intro' | 'outro' | 'overlay' | 'voice' | 'music' | 'lut',
    extraSceneId?: string,
    replaceOverlayId?: string
  ) => void;
  onOpenDriveForSlot: (
    kind: 'footage_replace' | 'intro' | 'outro' | 'overlay' | 'voice' | 'music' | 'lut',
    extraSceneId?: string,
    replaceOverlayId?: string
  ) => void;
}

export const BatchVideoInlineEditor: React.FC<BatchVideoInlineEditorProps> = ({
  video,
  mediaById,
  sourceVideos,
  audioAssets,
  footageGroupMap,
  onSetFootageGroup,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  allLuts,
  sharedConfig,
  brandLogos,
  titleTemplates,
  onChangeVideo,
  onSaveAsTemplate,
  onOpenApplyTemplate,
  onCollapse,
  onTriggerUploadForSlot,
  onOpenDriveForSlot,
}) => {
  const [playheadTime, setPlayheadTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPreviewFull, setIsPreviewFull] = useState(false);
  const [inspectorTab, setInspectorTab] = useState<BatchInspectorTab>('scenes');
  const [selectedTarget, setSelectedTarget] = useState<SelectedBatchTrackTarget | null>(
    video.scenes[0] ? { kind: 'scene', sceneId: video.scenes[0].sceneId } : null
  );
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [replaceSceneRequest, setReplaceSceneRequest] = useState<{
    sceneId: string;
    nonce: number;
  } | null>(null);
  const [quickEditOverlayId, setQuickEditOverlayId] = useState<string | null>(null);
  const [replaceOverlayId, setReplaceOverlayId] = useState<string | null>(null);
  const [motionRepoTick, setMotionRepoTick] = useState(0);
  const playheadTimeRef = useRef(playheadTime);
  playheadTimeRef.current = playheadTime;

  const getPlayheadTime = useCallback(() => playheadTimeRef.current, []);

  useEffect(() => {
    autoPreviewScheduler.setPaused(isPlaying);
    return () => {
      autoPreviewScheduler.setPaused(false);
    };
  }, [isPlaying]);

  useEffect(() => {
    const bump = () => setMotionRepoTick((v) => v + 1);
    const u1 = subscribeUniversalMotionRepo(bump);
    const u2 = subscribeMotionTemplates(bump);
    const u3 = subscribeMotionTitleRepository(bump);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const universalTemplates = useMemo(() => {
    void motionRepoTick;
    return listAllUniversalTemplates(true).map(ensureUniversalSlotGovernance);
  }, [motionRepoTick]);

  const libraryImageOptions = useMemo<BatchLibraryImageOption[]>(() => {
    const out: BatchLibraryImageOption[] = [];
    const seen = new Set<string>();
    for (const logo of brandLogos) {
      if (logo.objectUrl && !seen.has(logo.id)) {
        seen.add(logo.id);
        out.push({
          id: logo.id,
          label: `Logo · ${logo.name}`,
          src: logo.objectUrl,
          kind: 'brand',
        });
      }
    }
    for (const asset of sourceVideos) {
      if (asset.type === 'image' && (asset.objectUrl || asset.thumbnailUrl) && !seen.has(asset.id)) {
        seen.add(asset.id);
        out.push({
          id: asset.id,
          label: `Ảnh · ${asset.name}`,
          src: asset.objectUrl || asset.thumbnailUrl || '',
          kind: 'media',
        });
      }
    }
    return out;
  }, [sourceVideos, brandLogos]);

  const compiled = useMemo(
    () =>
      compileBatchVideoToProject({
        video,
        mediaById,
        introPool,
        outroPool,
        musicPool,
        overlayPool,
        lutPool,
        allLuts,
        sharedConfig,
        brandLogos,
        titleTemplates,
      }),
    [
      video,
      mediaById,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      allLuts,
      sharedConfig,
      brandLogos,
      titleTemplates,
    ]
  );

  const audioClips = useMemo(
    () =>
      compiled.project.clips.filter((c): c is AudioClip => c.type === 'audio'),
    [compiled.project.clips]
  );

  const handleSelectTarget = useCallback((target: SelectedBatchTrackTarget) => {
    setSelectedTarget(target);
    if (target.kind === 'scene') setInspectorTab('scenes');
    else if (target.kind === 'intro' || target.kind === 'outro')
      setInspectorTab('intro_outro');
    else if (target.kind === 'title') setInspectorTab('title');
    else if (target.kind === 'overlay') setInspectorTab('overlay');
    else if (target.kind === 'voice') setInspectorTab('voice');
    else if (target.kind === 'music') setInspectorTab('music');
    else if (target.kind === 'lut') setInspectorTab('lut');
  }, []);

  const handleCutAtPlayhead = useCallback(
    (sceneId: string, offsetSec: number) => {
      onChangeVideo((prev) => {
        const sorted = [...prev.scenes].sort((a, b) => a.order - b.order);
        const idx = sorted.findIndex((s) => s.sceneId === sceneId);
        if (idx < 0) return prev;
        const target = sorted[idx];
        if (offsetSec < 0.25 || target.duration - offsetSec < 0.25) return prev;
        const firstDur = roundTime(offsetSec);
        const secondDur = roundTime(target.duration - firstDur);
        const sourceSplit = roundTime(
          Math.min(target.outPoint - 0.1, target.inPoint + firstDur * (target.speed || 1))
        );
        const partA = {
          ...target,
          duration: firstDur,
          outPoint: Math.max(roundTime(target.inPoint + 0.2), sourceSplit),
          trimmedByUser: true,
        };
        const partB = {
          ...target,
          sceneId: `sc_cut_${Date.now().toString(36)}`,
          duration: secondDur,
          inPoint: Math.max(0, sourceSplit),
          transitionIn: 'none' as const,
          transitionDuration: 0,
          trimmedByUser: true,
        };
        const next = [...sorted.slice(0, idx), partA, partB, ...sorted.slice(idx + 1)].map(
          (s, i) => ({ ...s, order: i + 1 })
        );
        return { ...prev, editStatus: 'editing', scenes: next, updatedAt: Date.now() };
      });
    },
    [onChangeVideo]
  );

  const extractOverlayIdFromClipId = (clipId: string): string | null => {
    if (clipId.includes('_ov_')) return clipId.split('_ov_')[1] || null;
    if (clipId.includes('_ins_')) return clipId.split('_ins_')[1] || null;
    if (clipId.startsWith('bmt_')) return clipId.slice('bmt_'.length) || null;
    return null;
  };

  const handleUpdateClipPositionFromCanvas = (
    clipId: string,
    x: number,
    y: number
  ) => {
    if (clipId.includes('_title')) {
      onChangeVideo((prev) => ({
        ...prev,
        editStatus: 'editing',
        title: { ...prev.title, x: Math.round(x), y: Math.round(y) },
        updatedAt: Date.now(),
      }));
    } else {
      const ovId = extractOverlayIdFromClipId(clipId);
      if (ovId) {
        onChangeVideo((prev) => ({
          ...prev,
          editStatus: 'editing',
          overlays: prev.overlays.map((o) =>
            o.id === ovId ? { ...o, x: Math.round(x), y: Math.round(y) } : o
          ),
          updatedAt: Date.now(),
        }));
      } else {
        onChangeVideo((prev) => {
          if (!(prev.extraCustomClips || []).some((c) => c.id === clipId)) return prev;
          return {
            ...prev,
            editStatus: 'editing',
            extraCustomClips: (prev.extraCustomClips || []).map((c) =>
              c.id === clipId ? { ...c, x: Math.round(x), y: Math.round(y) } : c
            ),
            updatedAt: Date.now(),
          };
        });
      }
    }
  };

  const handleUpdateClipPatchFromCanvas = (
    clipId: string,
    patch: Partial<TimelineClip>
  ) => {
    const anyPatch = patch as {
      x?: number;
      y?: number;
      scale?: number;
      rotation?: number;
      opacity?: number;
    };
    const ovId = extractOverlayIdFromClipId(clipId);
    if (ovId) {
      onChangeVideo((prev) => ({
        ...prev,
        editStatus: 'editing',
        overlays: prev.overlays.map((o) =>
          o.id === ovId
            ? {
                ...o,
                ...(typeof anyPatch.x === 'number' ? { x: Math.round(anyPatch.x) } : {}),
                ...(typeof anyPatch.y === 'number' ? { y: Math.round(anyPatch.y) } : {}),
                ...(typeof anyPatch.scale === 'number'
                  ? { scale: Math.max(10, Math.min(250, Math.round(anyPatch.scale))) }
                  : {}),
                ...(typeof anyPatch.rotation === 'number'
                  ? { rotation: Math.round(anyPatch.rotation) }
                  : {}),
                ...(typeof anyPatch.opacity === 'number'
                  ? { opacity: Math.max(0.05, Math.min(1, anyPatch.opacity)) }
                  : {}),
              }
            : o
        ),
        updatedAt: Date.now(),
      }));
      return;
    }
    if (typeof anyPatch.x === 'number' || typeof anyPatch.y === 'number') {
      handleUpdateClipPositionFromCanvas(
        clipId,
        anyPatch.x ?? 50,
        anyPatch.y ?? 50
      );
    }
  };

  const sortedOverlays = useMemo(
    () =>
      [...video.overlays]
        .map((ov, idx) => ({ ov, idx }))
        .sort((a, b) => (a.ov.layerOrder ?? a.idx) - (b.ov.layerOrder ?? b.idx))
        .map(({ ov }) => ov),
    [video.overlays]
  );

  const handleDeleteOverlay = useCallback(
    (overlayId: string) => {
      onChangeVideo((prev) => ({
        ...prev,
        editStatus: 'editing',
        overlays: prev.overlays.filter((item) => item.id !== overlayId),
        updatedAt: Date.now(),
      }));
      setSelectedTarget((cur) =>
        cur?.kind === 'overlay' && cur.overlayId === overlayId ? null : cur
      );
      setQuickEditOverlayId((cur) => (cur === overlayId ? null : cur));
      setReplaceOverlayId((cur) => (cur === overlayId ? null : cur));
    },
    [onChangeVideo]
  );

  const handleDuplicateOverlay = useCallback(
    (overlayId: string) => {
      const idx = sortedOverlays.findIndex((o) => o.id === overlayId);
      if (idx < 0) return;
      const ov = sortedOverlays[idx];
      const cloned = JSON.parse(JSON.stringify(ov)) as BatchOverlayLayerItem;
      cloned.id = generateId('ovl');
      cloned.label = `${ov.label} (Bản sao)`;
      cloned.startTime = roundTime(ov.startTime + 0.5);
      const maxOrder = video.overlays.reduce(
        (m, o, i) => Math.max(m, o.layerOrder ?? i + 1),
        0
      );
      cloned.layerOrder = maxOrder + 1;
      cloned.displayMode = 'overlay';
      if (cloned.templateInstance) {
        cloned.templateInstance.instanceId = generateId('mti');
      }
      onChangeVideo((prev) => ({
        ...prev,
        editStatus: 'editing',
        overlays: [...prev.overlays, cloned],
        updatedAt: Date.now(),
      }));
      setSelectedTarget({ kind: 'overlay', overlayId: cloned.id });
      setInspectorTab('overlay');
      setSelectedClipIds([`bv_${video.index}_ov_${cloned.id}`]);
    },
    [sortedOverlays, video.overlays, video.index, onChangeVideo]
  );

  const handleUpdateOverlay = (
    overlayId: string,
    patch: Partial<BatchOverlayLayerItem>
  ) => {
    onChangeVideo((prev) => ({
      ...prev,
      editStatus: 'editing',
      overlays: prev.overlays.map((it) =>
        it.id === overlayId ? { ...it, ...patch } : it
      ),
      updatedAt: Date.now(),
    }));
  };

  const handleMoveOverlayOrder = (overlayId: string, dir: -1 | 1) => {
    const idx = sortedOverlays.findIndex((o) => o.id === overlayId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sortedOverlays.length) return;
    const reordered = [...sortedOverlays];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(targetIdx, 0, moved);
    onChangeVideo((prev) => ({
      ...prev,
      editStatus: 'editing',
      overlays: reordered.map((it, orderIdx) => ({
        ...it,
        layerOrder: orderIdx + 1,
      })),
      updatedAt: Date.now(),
    }));
  };

  const quickEditOverlayIndex = quickEditOverlayId
    ? sortedOverlays.findIndex((o) => o.id === quickEditOverlayId)
    : -1;
  const quickEditOverlay =
    quickEditOverlayIndex >= 0 ? sortedOverlays[quickEditOverlayIndex] : null;
  const replaceOverlayTarget = replaceOverlayId
    ? video.overlays.find((o) => o.id === replaceOverlayId) ?? null
    : null;

  const handleSeekFromChild = useCallback((t: number) => {
    playheadTimeRef.current = t;
    setIsPlaying(false);
    setPlayheadTime(t);
  }, []);

  const handleSelectOverlayFromInspector = useCallback(
    (overlayId: string) => {
      setSelectedTarget({ kind: 'overlay', overlayId });
      setSelectedClipIds([`bv_${video.index}_ov_${overlayId}`]);
    },
    [video.index]
  );

  const handleSelectTitleFromInspector = useCallback(
    (clipId?: string) => {
      setSelectedTarget(clipId ? { kind: 'title', clipId } : { kind: 'title' });
      setSelectedClipIds([clipId || `bv_${video.index}_title`]);
    },
    [video.index]
  );

  const handleRequestReplaceOverlay = useCallback((ovId: string) => {
    setReplaceOverlayId(ovId);
  }, []);

  const handleUpdateIntroDuration = useCallback(
    (durationSec: number, options?: { recordUndo?: boolean }) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          intro: { ...prev.intro, durationSec },
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateOutroDuration = useCallback(
    (durationSec: number, options?: { recordUndo?: boolean }) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          outro: { ...prev.outro, durationSec },
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateSceneTiming = useCallback(
    (
      sceneId: string,
      patch: { duration: number; inPoint: number; outPoint: number; loop: boolean },
      options?: { recordUndo?: boolean }
    ) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          scenes: prev.scenes.map((sc) =>
            sc.sceneId === sceneId
              ? {
                  ...sc,
                  duration: patch.duration,
                  inPoint: patch.inPoint,
                  outPoint: patch.outPoint,
                  loop: patch.loop,
                  trimmedByUser: true,
                  shortFootageWarning: undefined,
                }
              : sc
          ),
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateTitleTiming = useCallback(
    (
      patch: {
        startMode?: BatchTitleStartMode;
        startTime?: number;
        offsetSec?: number;
        durationSec?: number;
      },
      options?: { recordUndo?: boolean }
    ) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          title: {
            ...prev.title,
            ...(patch.startMode !== undefined ? { startMode: patch.startMode } : {}),
            ...(typeof patch.startTime === 'number' ? { startTime: patch.startTime } : {}),
            ...(typeof patch.offsetSec === 'number' ? { offsetSec: patch.offsetSec } : {}),
            ...(typeof patch.durationSec === 'number'
              ? { durationSec: patch.durationSec }
              : {}),
          },
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateExtraClipTiming = useCallback(
    (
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
    ) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          extraCustomClips: (prev.extraCustomClips || []).map((c) => {
            if (c.id !== clipId) return c;
            const nextDur =
              typeof patch.duration === 'number' ? patch.duration : c.duration;
            return {
              ...c,
              ...(typeof patch.startTime === 'number'
                ? { startTime: patch.startTime }
                : {}),
              ...(patch.batchAnchor !== undefined
                ? { batchAnchor: patch.batchAnchor }
                : {}),
              ...(typeof patch.duration === 'number'
                ? {
                    duration: nextDur,
                    outPoint: roundTime((c.inPoint || 0) + nextDur),
                  }
                : {}),
            };
          }),
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateOverlayTiming = useCallback(
    (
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
    ) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          overlays: prev.overlays.map((o) =>
            o.id === overlayId
              ? {
                  ...o,
                  ...(typeof patch.startTime === 'number' ? { startTime: patch.startTime } : {}),
                  ...(typeof patch.durationSec === 'number'
                    ? { durationSec: patch.durationSec }
                    : {}),
                  ...(patch.endHandling !== undefined
                    ? { endHandling: patch.endHandling }
                    : {}),
                  ...(patch.insertPlacement !== undefined
                    ? { insertPlacement: patch.insertPlacement }
                    : {}),
                  ...(patch.startAnchor !== undefined
                    ? { startAnchor: patch.startAnchor }
                    : {}),
                  ...(typeof patch.anchorOffsetSec === 'number'
                    ? { anchorOffsetSec: patch.anchorOffsetSec }
                    : {}),
                }
              : o
          ),
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateVoiceTiming = useCallback(
    (
      patch: { startTime?: number; inPoint?: number; outPoint?: number },
      options?: { recordUndo?: boolean }
    ) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          voice: {
            ...prev.voice,
            ...(typeof patch.startTime === 'number' ? { startTime: patch.startTime } : {}),
            ...(typeof patch.inPoint === 'number' ? { inPoint: patch.inPoint } : {}),
            ...(typeof patch.outPoint === 'number' ? { outPoint: patch.outPoint } : {}),
          },
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleUpdateMusicTiming = useCallback(
    (
      patch: { timelineMode?: BatchMusicTimelineMode; startTime?: number; endTime?: number },
      options?: { recordUndo?: boolean }
    ) =>
      onChangeVideo(
        (prev) => ({
          ...prev,
          editStatus: 'editing',
          music: {
            ...prev.music,
            ...(patch.timelineMode !== undefined ? { timelineMode: patch.timelineMode } : {}),
            ...(typeof patch.startTime === 'number' ? { startTime: patch.startTime } : {}),
            ...(typeof patch.endTime === 'number' ? { endTime: patch.endTime } : {}),
          },
          updatedAt: Date.now(),
        }),
        options
      ),
    [onChangeVideo]
  );

  const handleReplaceOverlayFromTimeline = useCallback((ovId: string) => {
    setSelectedTarget({ kind: 'overlay', overlayId: ovId });
    setInspectorTab('overlay');
    setReplaceOverlayId(ovId);
  }, []);

  const handleQuickEditOverlayFromTimeline = useCallback((ovId: string) => {
    setSelectedTarget({ kind: 'overlay', overlayId: ovId });
    setInspectorTab('overlay');
    setQuickEditOverlayId(ovId);
  }, []);

  const handleReplaceSceneRequestFromTimeline = useCallback((scId: string) => {
    setSelectedTarget({ kind: 'scene', sceneId: scId });
    setInspectorTab('scenes');
    setReplaceSceneRequest({ sceneId: scId, nonce: Date.now() });
  }, []);

  const handleDeleteSceneFromTimeline = useCallback(
    (scId: string) => {
      onChangeVideo((prev) => {
        if (prev.scenes.length <= 1) return prev;
        const next = prev.scenes
          .filter((s) => s.sceneId !== scId)
          .sort((a, b) => a.order - b.order)
          .map((s, i) => ({ ...s, order: i + 1 }));
        return { ...prev, editStatus: 'editing', scenes: next, updatedAt: Date.now() };
      });
    },
    [onChangeVideo]
  );

  const handleReorderSceneFromTimeline = useCallback(
    (scId: string, dir: -1 | 1) => {
      onChangeVideo((prev) => {
        const sorted = [...prev.scenes].sort((a, b) => a.order - b.order);
        const idx = sorted.findIndex((s) => s.sceneId === scId);
        const targetIdx = idx + dir;
        if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return prev;
        const copy = [...sorted];
        const [item] = copy.splice(idx, 1);
        copy.splice(targetIdx, 0, item);
        return {
          ...prev,
          editStatus: 'editing',
          scenes: copy.map((s, i) => ({ ...s, order: i + 1 })),
          updatedAt: Date.now(),
        };
      });
    },
    [onChangeVideo]
  );

  return (
    <div className="bg-[#0B0C10] border-t border-[#D4A359]/35 p-3 space-y-3">
      {/* Inline Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="px-2 py-0.5 rounded bg-[#D4A359]/20 text-[#E4B872] font-mono-tabular font-semibold">
            {video.code}
          </span>
          <input
            type="text"
            value={video.name}
            onChange={(e) =>
              onChangeVideo((prev) => ({
                ...prev,
                editStatus: 'editing',
                name: e.target.value,
                updatedAt: Date.now(),
              }))
            }
            className="h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100 font-medium w-48"
          />
          <select
            value={video.aspectRatio}
            onChange={(e) =>
              onChangeVideo((prev) => ({
                ...prev,
                editStatus: 'editing',
                aspectRatio: e.target.value as AspectRatio,
                updatedAt: Date.now(),
              }))
            }
            className="h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-[11px] text-zinc-200"
          >
            <option value="9:16">9:16</option>
            <option value="16:9">16:9</option>
            <option value="4:5">4:5</option>
            <option value="1:1">1:1</option>
          </select>
          <select
            value={video.exportResolution}
            onChange={(e) =>
              onChangeVideo((prev) => ({
                ...prev,
                editStatus: 'editing',
                exportResolution: e.target.value as ExportResolutionPreset,
                updatedAt: Date.now(),
              }))
            }
            className="h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-[11px] text-zinc-200"
          >
            <option value="720p">720p</option>
            <option value="1080p">1080p</option>
            <option value="4k">4K</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => onOpenApplyTemplate(video)}
            className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer"
          >
            Áp dụng Mẫu
          </button>
          <button
            type="button"
            onClick={() => onSaveAsTemplate(video)}
            className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span>Lưu thành Video Template</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeVideo((prev) => {
                const nextMark = !prev.isCompletedMarked;
                return {
                  ...prev,
                  isCompletedMarked: nextMark,
                  editStatus: nextMark ? 'ready' : 'edited',
                  updatedAt: Date.now(),
                };
              })
            }
            className={`h-7 px-2.5 rounded border font-semibold inline-flex items-center gap-1 cursor-pointer ${
              video.isCompletedMarked
                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-200'
                : 'bg-[#1B1E28] hover:bg-[#242836] border-white/[0.12] text-zinc-100'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>{video.isCompletedMarked ? 'Đã hoàn tất Video này' : 'Đánh dấu Hoàn tất'}</span>
          </button>
          <button
            type="button"
            onClick={onCollapse}
            className="h-7 px-2.5 rounded bg-white/[0.05] hover:bg-white/[0.1] text-zinc-300 cursor-pointer"
          >
            Thu gọn
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Left Preview Canvas + Right Inspector */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Preview Stage */}
        <div className="lg:col-span-5 flex flex-col rounded-xl bg-[#07080B] border border-white/[0.08] overflow-hidden">
          <div className="h-[344px] relative flex flex-col">
            <PreviewCanvas
              clips={compiled.project.clips}
              media={compiled.project.media}
              tracks={compiled.project.tracks}
              globalColor={compiled.project.globalColor}
              luts={allLuts}
              aspectRatio={compiled.project.aspectRatio}
              playheadTime={playheadTime}
              totalDuration={Math.max(1, compiled.durations.totalDuration)}
              isPlaying={isPlaying}
              selectedClipIds={selectedClipIds}
              onSetPlayheadTime={setPlayheadTime}
              onSetIsPlaying={setIsPlaying}
              onSetAspectRatio={(r) =>
                onChangeVideo((prev) => ({
                  ...prev,
                  editStatus: 'editing',
                  aspectRatio: r,
                  updatedAt: Date.now(),
                }))
              }
              onSelectClip={(id) => {
                setSelectedClipIds(id ? [id] : []);
                if (id) {
                  const ovId = extractOverlayIdFromClipId(id);
                  if (ovId) {
                    setSelectedTarget({ kind: 'overlay', overlayId: ovId });
                    setInspectorTab('overlay');
                  } else if (id.includes('_title')) {
                    setSelectedTarget({ kind: 'title' });
                    setInspectorTab('title');
                  }
                }
              }}
              onUpdateClipPosition={(id, x, y) =>
                handleUpdateClipPositionFromCanvas(id, x, y)
              }
              onUpdateClipPatch={(id, patch) =>
                handleUpdateClipPatchFromCanvas(id, patch)
              }
              onDoubleClickClip={(clip) => {
                const ovId = extractOverlayIdFromClipId(clip.id);
                if (!ovId) return false;
                setSelectedTarget({ kind: 'overlay', overlayId: ovId });
                setInspectorTab('overlay');
                setQuickEditOverlayId(ovId);
                return true;
              }}
              previewFullOpen={isPreviewFull}
              onPreviewFullChange={setIsPreviewFull}
              hideHeader
              hideTopRatioControls
            />
            <AudioPlaybackEngine
              audioClips={audioClips}
              media={compiled.project.media}
              tracks={compiled.project.tracks}
              playheadTime={playheadTime}
              isPlaying={isPlaying}
            />
          </div>

          {/* Transport Bar */}
          <div className="h-9 px-3 bg-[#12151E] border-t border-white/[0.08] flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadTime(0);
                }}
                title="Về đầu"
                className="w-6 h-6 rounded hover:bg-white/[0.08] text-zinc-300 flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!isPlaying && playheadTime >= compiled.durations.totalDuration - 0.05) {
                    setPlayheadTime(0);
                  }
                  setIsPlaying((p) => !p);
                }}
                className="h-6 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                {isPlaying ? (
                  <Pause className="w-3 h-3 fill-current" />
                ) : (
                  <Play className="w-3 h-3 fill-current" />
                )}
                <span>{isPlaying ? 'Tạm dừng' : 'Phát Preview'}</span>
              </button>
              <span className="font-mono-tabular text-zinc-300 ml-1">
                {formatTimecode(playheadTime)} / {formatTimecode(compiled.durations.totalDuration)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setIsPreviewFull(true)}
              title="Phóng to khung xem trước"
              className="w-6 h-6 rounded hover:bg-white/[0.08] text-zinc-300 flex items-center justify-center cursor-pointer"
            >
              <Maximize2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Right: Modular Track Inspector */}
        <div className="lg:col-span-7 h-[380px]">
          <BatchVideoInspector
            video={video}
            activeTab={inspectorTab}
            onChangeTab={setInspectorTab}
            selectedTarget={selectedTarget}
            getPlayheadTime={getPlayheadTime}
            sourceVideos={sourceVideos}
            audioAssets={audioAssets}
            footageGroupMap={footageGroupMap}
            onSetFootageGroup={onSetFootageGroup}
            introPool={introPool}
            outroPool={outroPool}
            musicPool={musicPool}
            overlayPool={overlayPool}
            lutPool={lutPool}
            allLuts={allLuts}
            titleTemplates={titleTemplates}
            brandLogos={brandLogos}
            mediaById={mediaById}
            onChangeVideo={onChangeVideo}
            onTriggerUploadForSlot={onTriggerUploadForSlot}
            onOpenDriveForSlot={onOpenDriveForSlot}
            replaceSceneRequest={replaceSceneRequest}
            onSeekToTime={handleSeekFromChild}
            onSelectOverlay={handleSelectOverlayFromInspector}
            onSelectTitle={handleSelectTitleFromInspector}
            onRequestReplaceOverlay={handleRequestReplaceOverlay}
          />
        </div>
      </div>

      {/* Bottom: 7-Track Independent Timeline */}
      <BatchVideoTimeline
        video={video}
        playheadTime={playheadTime}
        selectedTarget={selectedTarget}
        onSeek={handleSeekFromChild}
        onSelectTarget={handleSelectTarget}
        onCutSceneAtPlayhead={handleCutAtPlayhead}
        onUpdateIntroDuration={handleUpdateIntroDuration}
        onUpdateOutroDuration={handleUpdateOutroDuration}
        onUpdateSceneTiming={handleUpdateSceneTiming}
        onUpdateTitleTiming={handleUpdateTitleTiming}
        onUpdateExtraClipTiming={handleUpdateExtraClipTiming}
        onUpdateOverlayTiming={handleUpdateOverlayTiming}
        onUpdateVoiceTiming={handleUpdateVoiceTiming}
        onUpdateMusicTiming={handleUpdateMusicTiming}
        onDeleteOverlay={handleDeleteOverlay}
        onDuplicateOverlay={handleDuplicateOverlay}
        onReplaceOverlay={handleReplaceOverlayFromTimeline}
        onQuickEditOverlay={handleQuickEditOverlayFromTimeline}
        onReplaceSceneRequest={handleReplaceSceneRequestFromTimeline}
        onDeleteScene={handleDeleteSceneFromTimeline}
        onReorderScene={handleReorderSceneFromTimeline}
      />

      {/* Quick Edit Overlay Modal (double-click on timeline or preview) */}
      {quickEditOverlay && (
        <BatchOverlayQuickEditModal
          overlay={quickEditOverlay}
          overlayIndex={quickEditOverlayIndex}
          totalCount={sortedOverlays.length}
          video={video}
          libraryImages={libraryImageOptions}
          universalTemplates={universalTemplates}
          mediaById={mediaById}
          onUpdateOverlay={(patch) => handleUpdateOverlay(quickEditOverlay.id, patch)}
          onDuplicate={() => handleDuplicateOverlay(quickEditOverlay.id)}
          onMoveOrder={(dir) => handleMoveOverlayOrder(quickEditOverlay.id, dir)}
          onRemove={() => handleDeleteOverlay(quickEditOverlay.id)}
          onOpenReplace={() => setReplaceOverlayId(quickEditOverlay.id)}
          onSeekToTime={(t) => {
            setIsPlaying(false);
            setPlayheadTime(t);
          }}
          onClose={() => setQuickEditOverlayId(null)}
        />
      )}

      {/* Replace Overlay Modal */}
      {replaceOverlayTarget && (
        <BatchOverlayReplaceModal
          targetOverlay={replaceOverlayTarget}
          video={video}
          universalTemplates={universalTemplates}
          overlayPool={overlayPool}
          titleTemplates={titleTemplates}
          onReplaceWithOverlayItem={(replacement) => {
            onChangeVideo((prev) => ({
              ...prev,
              editStatus: 'editing',
              overlays: prev.overlays.map((o) =>
                o.id === replaceOverlayTarget.id ? replacement : o
              ),
              updatedAt: Date.now(),
            }));
            setSelectedTarget({ kind: 'overlay', overlayId: replacement.id });
            setInspectorTab('overlay');
            setSelectedClipIds([`bv_${video.index}_ov_${replacement.id}`]);
          }}
          onTriggerUploadReplace={() =>
            onTriggerUploadForSlot('overlay', undefined, replaceOverlayTarget.id)
          }
          onOpenDriveReplace={() =>
            onOpenDriveForSlot('overlay', undefined, replaceOverlayTarget.id)
          }
          onClose={() => setReplaceOverlayId(null)}
        />
      )}
    </div>
  );
};
