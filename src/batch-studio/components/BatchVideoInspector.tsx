import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  Film,
  Image as ImageIcon,
  Lock,
  Mic,
  Music,
  Palette,
  RefreshCw,
  Scissors,
  Shuffle,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../../music-sync/batchRhythmEngine';
import { subscribeMotionTemplates } from '../../motion-studio/motionTemplateRepository';
import { subscribeMotionTitleRepository } from '../../motion-title-studio/motionTitleRepository';
import type {
  MediaAsset,
  OverlayBlendMode,
  TitleAnimationPresetId,
  TransitionType,
} from '../../types/studio';
import {
  buildEditableMotionTitleClipFromUniversal,
  buildEditableTitleClipFromTemplate,
} from '../../studio-shell/clipBuilderHelpers';
import type { BrandLogoAsset, CubeLutAsset, TitleDesignTemplate } from '../../types/template';
import { LiveUniversalPreviewCanvas } from '../../unified-motion/editor/UnifiedTemplateBrowserModal';
import { ensureUniversalSlotGovernance } from '../../unified-motion/universalAdapter';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../../unified-motion/universalRepository';
import type { UniversalMotionTemplate } from '../../unified-motion/universalTypes';
import { generateId, roundTime } from '../../utils/timecode';
import { computeBatchVideoDurations } from '../batchCompiler';
import {
  buildOverlayLayerItemFromUniversalTemplate,
  createMotionTemplateInstance,
  mapVideoAspectToMotionPreset,
} from '../motionOverlayInstance';
import {
  BatchOverlayLayerItem,
  BatchSceneClip,
  BatchShortMusicPolicy,
  BatchVideoItem,
  FOOTAGE_GROUP_LABELS,
  FootageGroupTag,
} from '../types';
import { MiniTitleTemplateCanvas } from '../../template-studio/simple-editor/MiniTitleTemplateCanvas';
import {
  FloatingPlacementResult,
  FloatingPlacementSceneSegment,
  FloatingTimelinePlacementBar,
  MediaAssetThumb,
  VisualAudioTrackList,
  VisualIntroOutroMediaGrid,
  VisualLutGrid,
  VisualSceneReplacementGrid,
  VisualTitleTemplateGrid,
  mapMusicPoolToPickerItems,
  mapVoiceAssetsToPickerItems,
} from './BatchInspectorVisualPickers';
import {
  BatchLibraryImageOption,
  BatchMotionOverlayCard,
} from './BatchMotionOverlayCard';
import type { SelectedBatchTrackTarget } from './BatchVideoTimeline';

export type BatchInspectorTab =
  | 'scenes'
  | 'intro_outro'
  | 'title'
  | 'overlay'
  | 'voice'
  | 'music'
  | 'lut';

interface BatchVideoInspectorProps {
  video: BatchVideoItem;
  activeTab: BatchInspectorTab;
  onChangeTab: (tab: BatchInspectorTab) => void;
  selectedTarget: SelectedBatchTrackTarget | null;
  playheadTime?: number;
  getPlayheadTime?: () => number;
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
  titleTemplates: TitleDesignTemplate[];
  brandLogos?: BrandLogoAsset[];
  mediaById?: Map<string, MediaAsset>;
  onChangeVideo: (
    updater: (prev: BatchVideoItem) => BatchVideoItem,
    options?: { recordUndo?: boolean }
  ) => void;
  onTriggerUploadForSlot: (
    kind: 'footage_replace' | 'intro' | 'outro' | 'overlay' | 'voice' | 'music' | 'lut',
    extraSceneId?: string
  ) => void;
  onOpenDriveForSlot: (
    kind: 'footage_replace' | 'intro' | 'outro' | 'overlay' | 'voice' | 'music' | 'lut',
    extraSceneId?: string
  ) => void;
  replaceSceneRequest?: { sceneId: string; nonce: number } | null;
  onSeekToTime?: (timeSec: number) => void;
  onSelectOverlay?: (overlayId: string) => void;
  onSelectTitle?: (clipId?: string) => void;
  onRequestReplaceOverlay?: (overlayId: string) => void;
}

type PendingTitlePlacement =
  | {
      libraryKind: 'title';
      tpl: TitleDesignTemplate;
    }
  | {
      libraryKind: 'motion_title' | 'opening_title' | 'motion_studio';
      uTpl: UniversalMotionTemplate;
    };

type PendingOverlayPlacement =
  | {
      kind: 'universal';
      uTpl: UniversalMotionTemplate;
    }
  | {
      kind: 'static_title';
      tpl: TitleDesignTemplate;
    }
  | {
      kind: 'media';
      opt: BatchOverlayOption;
    };

const BatchVideoInspectorInner: React.FC<BatchVideoInspectorProps> = ({
  video,
  activeTab,
  onChangeTab,
  selectedTarget,
  playheadTime,
  getPlayheadTime,
  sourceVideos,
  audioAssets,
  footageGroupMap,
  onSetFootageGroup,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  titleTemplates,
  brandLogos = [],
  mediaById,
  onChangeVideo,
  onTriggerUploadForSlot,
  onOpenDriveForSlot,
  replaceSceneRequest,
  onSeekToTime,
  onSelectOverlay,
  onSelectTitle,
  onRequestReplaceOverlay,
}) => {
  const [replacingSceneId, setReplacingSceneId] = useState<string | null>(null);
  const [groupFilter, setGroupFilter] = useState<FootageGroupTag | 'all'>('all');
  const [repoTick, setRepoTick] = useState(0);
  const [motionBrowserOpen, setMotionBrowserOpen] = useState(true);
  const [motionSearch, setMotionSearch] = useState('');
  const [motionFilter, setMotionFilter] = useState<
    'all' | 'title_static' | 'title_animation' | 'motion_graphic' | 'media'
  >('all');
  const [pendingTitlePlacement, setPendingTitlePlacement] =
    useState<PendingTitlePlacement | null>(null);
  const [pendingOverlayPlacement, setPendingOverlayPlacement] =
    useState<PendingOverlayPlacement | null>(null);
  const sceneCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const overlayCardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const rangeUndoRecordedRef = useRef(false);

  useEffect(() => {
    setPendingTitlePlacement(null);
    setPendingOverlayPlacement(null);
  }, [activeTab, video.id]);

  useEffect(() => {
    const bump = () => setRepoTick((t) => t + 1);
    const u1 = subscribeUniversalMotionRepo(bump);
    const u2 = subscribeMotionTitleRepository(bump);
    const u3 = subscribeMotionTemplates(bump);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  useEffect(() => {
    if (!replaceSceneRequest?.sceneId) return;
    setReplacingSceneId(replaceSceneRequest.sceneId);
    const timer = window.setTimeout(() => {
      const node = sceneCardRefs.current[replaceSceneRequest.sceneId];
      node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 40);
    return () => window.clearTimeout(timer);
  }, [replaceSceneRequest]);

  useEffect(() => {
    if (activeTab === 'scenes' && selectedTarget?.kind === 'scene') {
      const node = sceneCardRefs.current[selectedTarget.sceneId];
      node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else if (activeTab === 'overlay' && selectedTarget?.kind === 'overlay' && selectedTarget.overlayId) {
      const node = overlayCardRefs.current[selectedTarget.overlayId];
      node?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeTab, selectedTarget]);

  const durations = useMemo(() => computeBatchVideoDurations(video), [video]);
  const universalTemplates = useMemo(
    () =>
      listAllUniversalTemplates(true).map((t) =>
        ensureUniversalSlotGovernance(t)
      ),
    [repoTick]
  );
  const batchMotionAssets = useMemo(
    () =>
      universalTemplates.filter((t) => t.batchGovernance?.allowInBatch !== false),
    [universalTemplates]
  );
  const filteredMotionAssets = useMemo(() => {
    if (motionFilter === 'media' || motionFilter === 'title_static') return [];
    const q = motionSearch.trim().toLowerCase();
    return batchMotionAssets.filter((t) => {
      const typeMatch =
        motionFilter === 'all' ||
        (motionFilter === 'motion_graphic'
          ? t.kind === 'motion_graphic'
          : t.kind === 'motion_title');
      if (!typeMatch) return false;
      if (!q) return true;
      return (
        t.metadata.name.toLowerCase().includes(q) ||
        String(t.metadata.category || '').toLowerCase().includes(q) ||
        String(t.metadata.subCategory || '').toLowerCase().includes(q)
      );
    });
  }, [batchMotionAssets, motionFilter, motionSearch]);
  const filteredStaticTitleOverlays = useMemo(() => {
    if (motionFilter !== 'all' && motionFilter !== 'title_static') return [];
    const q = motionSearch.trim().toLowerCase();
    return titleTemplates.filter((t) => !q || t.name.toLowerCase().includes(q));
  }, [titleTemplates, motionFilter, motionSearch]);
  const filteredMediaOverlays = useMemo(() => {
    if (motionFilter !== 'all' && motionFilter !== 'media') return [];
    const q = motionSearch.trim().toLowerCase();
    return overlayPool.filter((o) => !q || o.label.toLowerCase().includes(q));
  }, [overlayPool, motionFilter, motionSearch]);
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
    const mediaList: MediaAsset[] = mediaById
      ? Array.from(mediaById.values())
      : sourceVideos;
    for (const m of mediaList) {
      if (m.type === 'image' && (m.objectUrl || m.thumbnailUrl) && !seen.has(m.id)) {
        seen.add(m.id);
        out.push({
          id: m.id,
          label: `Ảnh · ${m.name}`,
          src: m.objectUrl || m.thumbnailUrl || '',
          kind: 'media',
        });
      }
    }
    return out;
  }, [brandLogos, mediaById, sourceVideos]);
  const motionTitleTemplates = useMemo(
    () =>
      universalTemplates.filter(
        (t) =>
          t.kind === 'motion_title' &&
          t.metadata.category !== 'intro_outro'
      ),
    [universalTemplates]
  );
  const openingTitleTemplates = useMemo(
    () =>
      universalTemplates.filter((t) => t.metadata.category === 'intro_outro'),
    [universalTemplates]
  );
  const motionStudioTemplates = useMemo(
    () => universalTemplates.filter((t) => t.kind === 'motion_graphic'),
    [universalTemplates]
  );
  const allUniversalMotionTitleTemplates = useMemo(
    () => universalTemplates.filter((t) => t.kind === 'motion_title'),
    [universalTemplates]
  );

  const sortedScenes = useMemo(
    () => [...video.scenes].sort((a, b) => a.order - b.order),
    [video.scenes]
  );

  const sceneTimelineBounds = useMemo(() => {
    const map = new Map<string, { start: number; end: number }>();
    let cursor = durations.introDuration;
    for (const sc of sortedScenes) {
      const start = roundTime(cursor);
      const end = roundTime(cursor + Math.max(0.2, sc.duration || 0));
      map.set(sc.sceneId, { start, end });
      cursor = end;
    }
    return map;
  }, [durations.introDuration, sortedScenes]);

  const floatingSceneSegments = useMemo<FloatingPlacementSceneSegment[]>(() => {
    return sortedScenes.map((sc, idx) => {
      const b = sceneTimelineBounds.get(sc.sceneId);
      const start = b?.start ?? durations.introDuration;
      const dur = roundTime(Math.max(0.2, sc.duration || 0));
      return {
        sceneId: sc.sceneId,
        label: sc.sourceName || `Cảnh #${idx + 1}`,
        start,
        end: b?.end ?? roundTime(start + dur),
        duration: dur,
      };
    });
  }, [sortedScenes, sceneTimelineBounds, durations.introDuration]);

  const sampleSceneThumbUrl = useMemo(
    () =>
      video.thumbnailUrl ||
      sortedScenes
        .map(
          (s) =>
            mediaById?.get(s.sourceAssetId)?.thumbnailUrl ||
            sourceVideos.find((v) => v.id === s.sourceAssetId)?.thumbnailUrl
        )
        .find(Boolean),
    [video.thumbnailUrl, sortedScenes, mediaById, sourceVideos]
  );

  const voicePickerItems = useMemo(
    () => mapVoiceAssetsToPickerItems(audioAssets),
    [audioAssets]
  );
  const musicPickerItems = useMemo(
    () => mapMusicPoolToPickerItems(musicPool),
    [musicPool]
  );

  const selectedScene =
    (selectedTarget?.kind === 'scene'
      ? sortedScenes.find((s) => s.sceneId === selectedTarget.sceneId)
      : undefined) ?? sortedScenes[0] ?? null;

  const filteredReplacementVideos = useMemo(() => {
    if (groupFilter === 'all') return sourceVideos;
    return sourceVideos.filter(
      (v) => (footageGroupMap[v.id] ?? 'untagged') === groupFilter
    );
  }, [sourceVideos, groupFilter, footageGroupMap]);

  const handleUpdateScene = (
    sceneId: string,
    patch: Partial<BatchSceneClip>,
    options?: { recordUndo?: boolean }
  ) => {
    onChangeVideo(
      (prev) => ({
        ...prev,
        editStatus: 'editing',
        scenes: prev.scenes.map((sc) =>
          sc.sceneId === sceneId ? { ...sc, ...patch } : sc
        ),
        updatedAt: Date.now(),
      }),
      options
    );
  };

  const seekPlayheadIntoScene = (sceneId: string) => {
    if (!onSeekToTime) return;
    const bounds = sceneTimelineBounds.get(sceneId);
    if (!bounds) return;
    const currentPlayhead = getPlayheadTime ? getPlayheadTime() : (playheadTime ?? 0);
    if (currentPlayhead < bounds.start || currentPlayhead > bounds.end - 0.04) {
      onSeekToTime(roundTime(Math.min(bounds.end - 0.04, bounds.start + 0.05)));
    }
  };

  const getSceneWindowMetrics = (sc: BatchSceneClip, matchedAsset?: MediaAsset) => {
    const totalSrcDur = Math.max(
      0.25,
      sc.sourceTotalDuration || matchedAsset?.duration || sc.outPoint || sc.duration || 4
    );
    const speed = Math.max(0.25, Math.min(4, sc.speed || 1));
    const spanNeeded = Math.min(totalSrcDur, roundTime(Math.max(0.2, sc.duration * speed)));
    const maxInPoint = Math.max(0, roundTime(totalSrcDur - spanNeeded));
    const safeIn = roundTime(Math.min(maxInPoint, Math.max(0, sc.inPoint)));
    const safeOut = roundTime(Math.min(totalSrcDur, safeIn + spanNeeded));
    return { totalSrcDur, spanNeeded, maxInPoint, safeIn, safeOut };
  };

  const handleSlideSceneWindow = (
    sc: BatchSceneClip,
    nextInRaw: number,
    matchedAsset?: MediaAsset,
    options?: { recordUndo?: boolean }
  ) => {
    const { totalSrcDur, spanNeeded, maxInPoint } = getSceneWindowMetrics(sc, matchedAsset);
    const nextIn = roundTime(Math.max(0, Math.min(maxInPoint, nextInRaw)));
    const nextOut = roundTime(Math.min(totalSrcDur, nextIn + spanNeeded));
    handleUpdateScene(
      sc.sceneId,
      {
        inPoint: nextIn,
        outPoint: nextOut,
        trimmedByUser: true,
      },
      options
    );
    seekPlayheadIntoScene(sc.sceneId);
  };

  const handleRandomizeSceneCut = (sc: BatchSceneClip, matchedAsset?: MediaAsset) => {
    const { totalSrcDur, spanNeeded, maxInPoint, safeIn } = getSceneWindowMetrics(
      sc,
      matchedAsset
    );
    if (sc.sourceType === 'image' || maxInPoint <= 0.05) return;

    const headPad = maxInPoint > 0.5 ? 0.14 : maxInPoint > 0.24 ? 0.08 : 0;
    const tailPad = maxInPoint > 0.5 ? 0.12 : 0;
    const minRand = Math.min(maxInPoint, headPad);
    const maxRand = Math.max(minRand, maxInPoint - tailPad);
    const randSpan = Math.max(0.01, maxRand - minRand);

    const minAvoidGap = randSpan >= 0.5 ? Math.min(0.45, randSpan * 0.28) : 0;
    let nextIn = safeIn;
    for (let attempt = 0; attempt < 12; attempt += 1) {
      const candidate = roundTime(minRand + Math.random() * randSpan);
      if (Math.abs(candidate - safeIn) >= minAvoidGap) {
        nextIn = candidate;
        break;
      }
      nextIn = candidate;
    }
    if (Math.abs(nextIn - safeIn) < 0.05) {
      nextIn = roundTime(
        safeIn + randSpan * 0.5 > maxRand
          ? Math.max(minRand, safeIn - randSpan * 0.45)
          : Math.min(maxRand, safeIn + randSpan * 0.45)
      );
    }

    const nextOut = roundTime(Math.min(totalSrcDur, nextIn + spanNeeded));
    handleUpdateScene(sc.sceneId, {
      inPoint: nextIn,
      outPoint: nextOut,
      trimmedByUser: true,
    });
    seekPlayheadIntoScene(sc.sceneId);
  };

  const handleReplaceSceneWithAsset = (sceneId: string, asset: MediaAsset) => {
    onChangeVideo((prev) => {
      const nextScenes = prev.scenes.map((sc) => {
        if (sc.sceneId !== sceneId) return sc;
        const assetDur = Math.max(0.4, asset.duration || (asset.type === 'image' ? 10 : 1));
        const isShorter = asset.type === 'video' && assetDur < sc.duration - 0.08;
        const safeIn =
          asset.type === 'video' && !isShorter && assetDur - sc.duration > 0.45 ? 0.14 : 0;
        const nextOut = isShorter
          ? roundTime(assetDur)
          : roundTime(Math.min(assetDur, safeIn + sc.duration));
        return {
          ...sc,
          sourceAssetId: asset.id,
          sourceName: asset.name,
          sourceType: asset.type === 'image' ? ('image' as const) : ('video' as const),
          sourceOrigin: 'project' as const,
          footageGroup: footageGroupMap[asset.id] ?? sc.footageGroup ?? 'untagged',
          sourceTotalDuration: assetDur,
          inPoint: safeIn,
          outPoint: Math.max(0.25, nextOut),
          loop: isShorter,
          replacedByUser: true,
          shortFootageWarning: isShorter
            ? `Clip thay thế (${assetDur.toFixed(1)}s) ngắn hơn cảnh gốc (${sc.duration.toFixed(
                1
              )}s). Hãy chọn Lặp clip hoặc Rút ngắn cảnh.`
            : undefined,
        };
      });
      const firstThumb = nextScenes
        .map((s) => sourceVideos.find((v) => v.id === s.sourceAssetId)?.thumbnailUrl)
        .find(Boolean);
      return {
        ...prev,
        editStatus: 'editing',
        thumbnailUrl: firstThumb || prev.thumbnailUrl,
        scenes: nextScenes,
        updatedAt: Date.now(),
      };
    });
    setReplacingSceneId(null);
  };

  const handleSplitScene = (sceneId: string, splitOffset?: number) => {
    onChangeVideo((prev) => {
      const sorted = [...prev.scenes].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((s) => s.sceneId === sceneId);
      if (idx < 0) return prev;
      const target = sorted[idx];
      if (target.duration < 0.5) return prev;
      const firstDur = roundTime(
        splitOffset && splitOffset >= 0.25 && target.duration - splitOffset >= 0.25
          ? splitOffset
          : target.duration / 2
      );
      const secondDur = roundTime(target.duration - firstDur);
      const sourceSplit = roundTime(
        Math.min(target.outPoint - 0.1, target.inPoint + firstDur * target.speed)
      );

      const partA: BatchSceneClip = {
        ...target,
        duration: firstDur,
        outPoint: Math.max(roundTime(target.inPoint + 0.2), sourceSplit),
        trimmedByUser: true,
      };
      const partB: BatchSceneClip = {
        ...target,
        sceneId: generateId('sc'),
        duration: secondDur,
        inPoint: Math.max(0, sourceSplit),
        outPoint: target.outPoint,
        transitionIn: 'none',
        transitionDuration: 0,
        trimmedByUser: true,
      };

      const nextList = [
        ...sorted.slice(0, idx),
        partA,
        partB,
        ...sorted.slice(idx + 1),
      ].map((sc, i) => ({ ...sc, order: i + 1 }));

      return {
        ...prev,
        editStatus: 'editing',
        scenes: nextList,
        updatedAt: Date.now(),
      };
    });
  };

  const handleReorderScene = (sceneId: string, dir: -1 | 1) => {
    onChangeVideo((prev) => {
      const sorted = [...prev.scenes].sort((a, b) => a.order - b.order);
      const idx = sorted.findIndex((s) => s.sceneId === sceneId);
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
  };

  const handleDeleteScene = (sceneId: string) => {
    onChangeVideo((prev) => {
      if (prev.scenes.length <= 1) return prev;
      const next = prev.scenes
        .filter((s) => s.sceneId !== sceneId)
        .sort((a, b) => a.order - b.order)
        .map((s, i) => ({ ...s, order: i + 1 }));
      return {
        ...prev,
        editStatus: 'editing',
        scenes: next,
        updatedAt: Date.now(),
      };
    });
  };

  const handleLockRandomOutro = (shuffleNew: boolean) => {
    if (outroPool.length === 0) return;
    onChangeVideo((prev) => {
      const idx = shuffleNew
        ? (outroPool.findIndex((o) => o.choiceId === prev.outro.choiceId) + 1) %
          outroPool.length
        : Math.max(
            0,
            outroPool.findIndex((o) => o.choiceId === prev.outro.choiceId)
          );
      const picked = outroPool[idx] ?? outroPool[0];
      return {
        ...prev,
        editStatus: 'editing',
        outro: {
          ...prev.outro,
          enabled: true,
          mode: 'locked_random',
          choiceId: picked.choiceId,
          label: picked.label,
          durationSec: roundTime(Math.max(0.5, picked.duration || prev.outro.durationSec || 4)),
          lockedRandomSeed: (prev.outro.lockedRandomSeed || prev.seedVariant) + (shuffleNew ? 1 : 0),
          lockedAt: Date.now(),
        },
        updatedAt: Date.now(),
      };
    });
  };

  const handleCommitTitlePlacement = (result: FloatingPlacementResult) => {
    if (!pendingTitlePlacement) return;
    const staged = pendingTitlePlacement;
    const isAfterIntro = result.anchorMode === 'after_intro';
    const nextStartMode = isAfterIntro ? ('after_intro' as const) : ('absolute' as const);
    const nextOffsetSec = isAfterIntro
      ? result.offsetSec
      : roundTime(Math.max(0, result.startTime - durations.introDuration));

    if (result.targetMode === 'add_extra' && video.title.enabled) {
      const extraId = generateId('txt');
      const builtClip =
        staged.libraryKind === 'title'
          ? buildEditableTitleClipFromTemplate(
              staged.tpl,
              result.startTime,
              video.aspectRatio,
              {
                line1: video.title.line1 || staged.tpl.textConfig.text || 'Tiêu đề chính',
                line2: video.title.line2,
                duration: result.durationSec,
              }
            )
          : buildEditableMotionTitleClipFromUniversal(
              staged.uTpl,
              result.startTime,
              video.aspectRatio,
              {
                line1: video.title.line1,
                line2: video.title.line2,
                duration: result.durationSec,
                forceTransparentBg: true,
              }
            );
      const newExtraClip = {
        ...builtClip,
        id: extraId,
        name: `Title: ${
          staged.libraryKind === 'title' ? staged.tpl.name : staged.uTpl.metadata.name
        }`,
        batchAnchor: {
          mode: result.anchorMode,
          offsetSec: result.offsetSec,
        },
      };
      onChangeVideo((prev) => ({
        ...prev,
        editStatus: 'editing',
        extraCustomClips: [...(prev.extraCustomClips || []), newExtraClip],
        updatedAt: Date.now(),
      }));
      setPendingTitlePlacement(null);
      onSelectTitle?.(extraId);
      onSeekToTime?.(roundTime(result.startTime + Math.min(0.2, result.durationSec * 0.15)));
      return;
    }

    onChangeVideo((prev) => ({
      ...prev,
      editStatus: 'editing',
      title:
        staged.libraryKind === 'title'
          ? {
              ...prev.title,
              enabled: true,
              libraryKind: 'title',
              templateId: staged.tpl.id,
              templateName: staged.tpl.name,
              fontFamily: staged.tpl.textConfig.fontFamily || prev.title.fontFamily,
              color: staged.tpl.textConfig.color || prev.title.color,
              backgroundColor:
                staged.tpl.textConfig.backgroundColor ?? prev.title.backgroundColor,
              backgroundOpacity:
                staged.tpl.textConfig.backgroundOpacity ?? prev.title.backgroundOpacity,
              startMode: nextStartMode,
              offsetSec: nextOffsetSec,
              startTime: result.startTime,
              durationSec: result.durationSec,
            }
          : {
              ...prev.title,
              enabled: true,
              libraryKind: staged.libraryKind,
              templateId: staged.uTpl.metadata.id,
              templateName: staged.uTpl.metadata.name,
              startMode: nextStartMode,
              offsetSec: nextOffsetSec,
              startTime: result.startTime,
              durationSec: result.durationSec,
            },
      updatedAt: Date.now(),
    }));
    setPendingTitlePlacement(null);
    onSelectTitle?.();
    onSeekToTime?.(roundTime(result.startTime + Math.min(0.2, result.durationSec * 0.15)));
  };

  const handleCommitOverlayPlacement = (result: FloatingPlacementResult) => {
    if (!pendingOverlayPlacement) return;
    const staged = pendingOverlayPlacement;
    const bodyEnd = durations.introDuration + durations.bodyDuration;
    const exceedsBody =
      video.outro.enabled && result.startTime + result.durationSec > bodyEnd + 0.02;
    const endHandling: BatchOverlayLayerItem['endHandling'] = exceedsBody
      ? 'duration'
      : 'stop_before_outro';

    let createdId = '';
    onChangeVideo((prev) => {
      const maxOrder = prev.overlays.reduce(
        (m, o, i) => Math.max(m, o.layerOrder ?? i + 1),
        0
      );
      let newLayer: BatchOverlayLayerItem;

      if (staged.kind === 'universal') {
        const base = buildOverlayLayerItemFromUniversalTemplate(staged.uTpl, {
          startTime: result.startTime,
          maxDurationHint: Math.max(0.5, result.durationSec),
          layerOrder: maxOrder + 1,
          displayModeOverride: 'overlay',
        });
        newLayer = {
          ...base,
          startTime: result.startTime,
          durationSec: result.durationSec,
          endHandling,
          startAnchor: result.anchorMode,
          anchorOffsetSec: result.offsetSec,
        };
      } else if (staged.kind === 'static_title') {
        const newId = generateId('ovl');
        newLayer = {
          id: newId,
          choiceId: `tpl_title:${staged.tpl.id}`,
          label: `${staged.tpl.name} (Title tĩnh)`,
          sourceType: 'template',
          startTime: result.startTime,
          durationSec: result.durationSec,
          x: 50,
          y: 50,
          scale: 100,
          opacity: 1,
          blendMode: 'source-over',
          rotation: 0,
          fadeInSec: 0.2,
          fadeOutSec: 0.2,
          endHandling,
          startAnchor: result.anchorMode,
          anchorOffsetSec: result.offsetSec,
          displayMode: 'overlay',
          layerOrder: maxOrder + 1,
          enabled: true,
        };
      } else {
        const newId = generateId('ovl');
        newLayer = {
          id: newId,
          choiceId: staged.opt.choiceId,
          label: staged.opt.label,
          sourceType: staged.opt.sourceType,
          mediaId: staged.opt.mediaAsset.id,
          startTime: result.startTime,
          durationSec: result.durationSec,
          x: 50,
          y: 50,
          scale: 100,
          opacity: 0.88,
          blendMode: 'screen',
          rotation: 0,
          fadeInSec: 0.25,
          fadeOutSec: 0.25,
          endHandling,
          startAnchor: result.anchorMode,
          anchorOffsetSec: result.offsetSec,
          displayMode: 'overlay',
          layerOrder: maxOrder + 1,
          enabled: true,
        };
      }

      createdId = newLayer.id;
      return {
        ...prev,
        editStatus: 'editing',
        overlays: [...prev.overlays, newLayer],
        updatedAt: Date.now(),
      };
    });

    setPendingOverlayPlacement(null);
    if (createdId) {
      onSelectOverlay?.(createdId);
    }
    onSeekToTime?.(roundTime(result.startTime + Math.min(0.2, result.durationSec * 0.15)));
  };

  const TABS: Array<{ id: BatchInspectorTab; label: string; icon: React.ReactNode }> = [
    { id: 'scenes', label: 'Cảnh chính', icon: <Film className="w-3 h-3" /> },
    { id: 'intro_outro', label: 'Intro/Outro', icon: <ImageIcon className="w-3 h-3" /> },
    { id: 'title', label: 'Title', icon: <Type className="w-3 h-3" /> },
    { id: 'overlay', label: 'Overlay', icon: <Sparkles className="w-3 h-3" /> },
    { id: 'voice', label: 'Voice', icon: <Mic className="w-3 h-3" /> },
    { id: 'music', label: 'Nhạc nền', icon: <Music className="w-3 h-3" /> },
    { id: 'lut', label: 'LUT màu', icon: <Palette className="w-3 h-3" /> },
  ];

  return (
    <div className="flex flex-col h-full bg-[#101219] border border-white/[0.08] rounded-xl overflow-hidden">
      {/* Inspector Tab Navigation */}
      <div className="flex items-center gap-0.5 p-1 bg-[#141720] border-b border-white/[0.08] overflow-x-auto shrink-0">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onChangeTab(t.id)}
            className={`h-7 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer transition-colors ${
              activeTab === t.id
                ? 'bg-[#D4A359] text-black font-semibold'
                : 'text-zinc-300 hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            {t.icon}
            <span>{t.label}</span>
          </button>
        ))}
      </div>

      {/* Relative Inspector Body + Floating Placement Overlay */}
      <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 text-xs">
        {activeTab === 'scenes' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="font-semibold text-zinc-100">
                Danh sách cảnh Main Video ({sortedScenes.length} cảnh ·{' '}
                <span className="font-mono-tabular text-[#E4B872]">
                  {durations.bodyDuration.toFixed(1)}s
                </span>
                )
              </div>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={video.muteOriginalAudio}
                  onChange={(e) => {
                    const mute = e.target.checked;
                    onChangeVideo((prev) => ({
                      ...prev,
                      editStatus: 'editing',
                      muteOriginalAudio: mute,
                      scenes: prev.scenes.map((s) => ({
                        ...s,
                        muteOriginalAudio: mute,
                        volume: mute ? 0 : 1,
                      })),
                      updatedAt: Date.now(),
                    }));
                  }}
                />
                <span>Tắt tiếng video gốc</span>
              </label>
            </div>

            {/* Scene Sequence List */}
            <div className="space-y-2.5">
              {sortedScenes.map((sc, idx) => {
                const isActive = selectedScene?.sceneId === sc.sceneId;
                const isReplacing = replacingSceneId === sc.sceneId;
                const matchedAsset =
                  mediaById?.get(sc.sourceAssetId) ||
                  sourceVideos.find((v) => v.id === sc.sourceAssetId);
                return (
                  <div
                    key={sc.sceneId}
                    ref={(el) => {
                      sceneCardRefs.current[sc.sceneId] = el;
                    }}
                    className={`p-2.5 rounded-lg border space-y-2 transition-colors ${
                      sc.shortFootageWarning
                        ? 'bg-amber-950/20 border-amber-500/40'
                        : isActive
                        ? 'bg-[#171B26] border-[#D4A359]/55'
                        : 'bg-[#0B0C10] border-white/[0.08]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="relative w-14 h-9 rounded-md overflow-hidden bg-[#07080B] border border-white/[0.1] shrink-0">
                          <MediaAssetThumb asset={matchedAsset} kind="video" />
                          <span className="absolute top-0.5 left-0.5 px-1 rounded bg-black/75 text-[#E4B872] font-mono tabular-nums text-[9px] font-bold leading-tight">
                            #{idx + 1}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <div className="font-medium text-zinc-100 truncate text-[11.5px]">
                            {sc.sourceName}
                          </div>
                          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400">
                            <span>{FOOTAGE_GROUP_LABELS[sc.footageGroup]}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-zinc-300">
                              {sc.duration.toFixed(1)}s
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleReorderScene(sc.sceneId, -1)}
                          title="Chuyển cảnh lên"
                          className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === sortedScenes.length - 1}
                          onClick={() => handleReorderScene(sc.sceneId, 1)}
                          title="Chuyển cảnh xuống"
                          className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={sc.duration < 0.5}
                          onClick={() => handleSplitScene(sc.sceneId)}
                          title="Cắt đôi cảnh này"
                          className="w-6 h-6 rounded bg-white/[0.05] hover:bg-white/[0.12] disabled:opacity-30 flex items-center justify-center cursor-pointer"
                        >
                          <Scissors className="w-3 h-3 text-[#E4B872]" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setReplacingSceneId(isReplacing ? null : sc.sceneId)
                          }
                          title="Thay thế clip cảnh này"
                          className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/40 text-[#F5DFB0] text-[10.5px] font-medium cursor-pointer"
                        >
                          Thay clip
                        </button>
                        {sortedScenes.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteScene(sc.sceneId)}
                            title="Xóa cảnh"
                            className="w-6 h-6 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Short footage warning resolution controls */}
                    {sc.shortFootageWarning && (
                      <div className="p-2 rounded bg-amber-500/10 border border-amber-400/35 text-[11px] text-amber-200 space-y-1.5">
                        <div className="flex items-start gap-1.5">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-300 shrink-0 mt-0.5" />
                          <span>{sc.shortFootageWarning}</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScene(sc.sceneId, {
                                loop: true,
                                shortFootageWarning: undefined,
                              })
                            }
                            className="h-6 px-2 rounded bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-medium cursor-pointer"
                          >
                            Lặp clip để đủ {sc.duration.toFixed(1)}s
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateScene(sc.sceneId, {
                                loop: false,
                                duration: roundTime(Math.max(0.3, sc.sourceTotalDuration)),
                                outPoint: roundTime(Math.max(0.3, sc.sourceTotalDuration)),
                                inPoint: 0,
                                shortFootageWarning: undefined,
                              })
                            }
                            className="h-6 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] text-zinc-100 cursor-pointer"
                          >
                            Rút ngắn cảnh còn {sc.sourceTotalDuration.toFixed(1)}s
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Visual Cut-Window Slider & Random Cut Shuffle */}
                    {(() => {
                      const { totalSrcDur, maxInPoint, safeIn, safeOut } =
                        getSceneWindowMetrics(sc, matchedAsset);
                      const isWindowMovable = sc.sourceType !== 'image' && maxInPoint > 0.05;
                      const winLeftPct = (safeIn / totalSrcDur) * 100;
                      const winWidthPct = Math.max(
                        5,
                        ((safeOut - safeIn) / totalSrcDur) * 100
                      );

                      const updateFromTrackPointer = (
                        clientX: number,
                        trackEl: HTMLDivElement,
                        anchorRatio: number,
                        recordUndo: boolean
                      ) => {
                        if (!isWindowMovable) return;
                        const rect = trackEl.getBoundingClientRect();
                        if (rect.width <= 0) return;
                        const pointerRatio = Math.max(
                          0,
                          Math.min(1, (clientX - rect.left) / rect.width)
                        );
                        const pointerTime = pointerRatio * totalSrcDur;
                        const span = safeOut - safeIn;
                        const nextIn = pointerTime - span * anchorRatio;
                        handleSlideSceneWindow(sc, nextIn, matchedAsset, { recordUndo });
                      };

                      return (
                        <div className="p-2 rounded-lg bg-[#11141D] border border-white/[0.07] space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-zinc-400">Đoạn cắt trong gốc:</span>
                              <span className="font-mono-tabular font-semibold text-[#E4B872]">
                                {safeIn.toFixed(2)}s → {safeOut.toFixed(2)}s
                              </span>
                              <span className="font-mono-tabular text-zinc-500">
                                / {totalSrcDur.toFixed(1)}s
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={!isWindowMovable}
                              onClick={() => handleRandomizeSceneCut(sc, matchedAsset)}
                              title={
                                isWindowMovable
                                  ? `Chọn ngẫu nhiên đoạn khác dài ${sc.duration.toFixed(1)}s trong clip gốc`
                                  : 'Clip gốc có thời lượng bằng hoặc ngắn hơn đoạn cần lấy'
                              }
                              className="h-6 px-2 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/30 disabled:opacity-35 disabled:cursor-not-allowed border border-[#D4A359]/40 text-[#F6DFB0] text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                            >
                              <Shuffle className="w-3 h-3" />
                              <span>Đổi cảnh</span>
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-[1fr_88px] gap-2.5 items-center">
                            <div className="space-y-1.5">
                              {/* Interactive Draggable Window Bar over Source Clip Duration */}
                              <div
                                onPointerDown={(e) => {
                                  if (!isWindowMovable) return;
                                  const trackEl = e.currentTarget;
                                  const rect = trackEl.getBoundingClientRect();
                                  const clickRatio =
                                    rect.width > 0
                                      ? Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width))
                                      : 0.5;
                                  const clickTime = clickRatio * totalSrcDur;
                                  const clickedInsideWindow =
                                    clickTime >= safeIn && clickTime <= safeOut;
                                  const span = Math.max(0.1, safeOut - safeIn);
                                  const anchorRatio = clickedInsideWindow
                                    ? (clickTime - safeIn) / span
                                    : 0.5;

                                  trackEl.setPointerCapture(e.pointerId);
                                  updateFromTrackPointer(e.clientX, trackEl, anchorRatio, true);

                                  let rafId = 0;
                                  let latestX = e.clientX;
                                  let hasPendingMove = false;

                                  const flushMove = () => {
                                    rafId = 0;
                                    if (!hasPendingMove) return;
                                    hasPendingMove = false;
                                    updateFromTrackPointer(latestX, trackEl, anchorRatio, false);
                                  };

                                  const handleMove = (ev: PointerEvent) => {
                                    latestX = ev.clientX;
                                    hasPendingMove = true;
                                    if (!rafId) {
                                      rafId = window.requestAnimationFrame(flushMove);
                                    }
                                  };
                                  const handleUp = () => {
                                    if (rafId) {
                                      window.cancelAnimationFrame(rafId);
                                      rafId = 0;
                                    }
                                    if (hasPendingMove) {
                                      hasPendingMove = false;
                                      updateFromTrackPointer(latestX, trackEl, anchorRatio, false);
                                    }
                                    window.removeEventListener('pointermove', handleMove);
                                    window.removeEventListener('pointerup', handleUp);
                                    window.removeEventListener('pointercancel', handleUp);
                                  };
                                  window.addEventListener('pointermove', handleMove);
                                  window.addEventListener('pointerup', handleUp);
                                  window.addEventListener('pointercancel', handleUp);
                                }}
                                title={
                                  isWindowMovable
                                    ? 'Kéo thanh vàng hoặc nhấp để chọn đoạn video muốn lấy'
                                    : 'Đang lấy toàn bộ thời lượng clip gốc'
                                }
                                className={`relative h-6 rounded bg-[#080A0F] border border-white/[0.1] overflow-hidden select-none touch-none ${
                                  isWindowMovable ? 'cursor-grab active:cursor-grabbing' : 'opacity-70'
                                }`}
                              >
                                <div className="absolute inset-y-0 left-1/4 w-px bg-white/[0.06]" />
                                <div className="absolute inset-y-0 left-1/2 w-px bg-white/[0.08]" />
                                <div className="absolute inset-y-0 left-3/4 w-px bg-white/[0.06]" />
                                <div
                                  style={{
                                    left: `${Math.min(100 - winWidthPct, Math.max(0, winLeftPct))}%`,
                                    width: `${Math.min(100, winWidthPct)}%`,
                                  }}
                                  className="absolute inset-y-0.5 rounded-sm bg-[#D4A359]/35 border border-[#E4B872] flex items-center justify-between px-1 pointer-events-none"
                                >
                                  <span className="w-0.5 h-3 rounded-full bg-[#F6DFB0]" />
                                  {winWidthPct >= 22 && (
                                    <span className="text-[9.5px] font-mono-tabular font-semibold text-[#FFF4DC] truncate px-1">
                                      {sc.duration.toFixed(1)}s
                                    </span>
                                  )}
                                  <span className="w-0.5 h-3 rounded-full bg-[#F6DFB0]" />
                                </div>
                              </div>

                              {/* Precision Range Slider */}
                              <input
                                type="range"
                                min={0}
                                max={maxInPoint > 0 ? maxInPoint : 0.01}
                                step={0.05}
                                disabled={!isWindowMovable}
                                value={safeIn}
                                onPointerDown={() => {
                                  rangeUndoRecordedRef.current = false;
                                }}
                                onPointerUp={() => {
                                  rangeUndoRecordedRef.current = false;
                                }}
                                onChange={(e) => {
                                  const recordUndo = !rangeUndoRecordedRef.current;
                                  rangeUndoRecordedRef.current = true;
                                  handleSlideSceneWindow(
                                    sc,
                                    Number(e.target.value) || 0,
                                    matchedAsset,
                                    { recordUndo }
                                  );
                                }}
                                aria-label={`Vị trí bắt đầu đoạn cắt cảnh ${idx + 1}`}
                                className="w-full h-1.5 accent-[#D4A359] cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                              />
                            </div>

                            <label className="space-y-1">
                              <span className="text-[10px] text-zinc-400 block">
                                Thời lượng (s)
                              </span>
                              <input
                                type="number"
                                min={0.25}
                                max={60}
                                step={0.1}
                                value={sc.duration}
                                onChange={(e) => {
                                  const nextDur = roundTime(
                                    Math.max(0.25, Number(e.target.value) || 0.25)
                                  );
                                  const spanNeeded = nextDur * (sc.speed || 1);
                                  const avail = Math.max(0.25, totalSrcDur - safeIn);
                                  const needsLoop = spanNeeded > avail + 0.06;
                                  handleUpdateScene(sc.sceneId, {
                                    duration: nextDur,
                                    inPoint: safeIn,
                                    outPoint: needsLoop
                                      ? totalSrcDur
                                      : roundTime(safeIn + spanNeeded),
                                    loop: needsLoop,
                                    trimmedByUser: true,
                                  });
                                }}
                                className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-[11px] text-[#E4B872]"
                              />
                            </label>
                          </div>
                        </div>
                      );
                    })()}

                    {/* Footage Group Tag & Transition */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06] text-[10.5px]">
                      <div className="flex items-center gap-1.5">
                        <span className="text-zinc-400">Nhóm Footage:</span>
                        <select
                          value={matchedAsset ? footageGroupMap[matchedAsset.id] ?? sc.footageGroup : sc.footageGroup}
                          onChange={(e) => {
                            const grp = e.target.value as FootageGroupTag;
                            if (matchedAsset) onSetFootageGroup(matchedAsset.id, grp);
                            handleUpdateScene(sc.sceneId, { footageGroup: grp });
                          }}
                          className="h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                        >
                          <option value="brand">Brand</option>
                          <option value="product">Product</option>
                          <option value="production">Production</option>
                          <option value="broll">B-roll</option>
                          <option value="untagged">Chưa phân nhóm</option>
                        </select>
                      </div>

                      {idx > 0 && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-400">Chuyển cảnh:</span>
                          <select
                            value={sc.transitionIn}
                            onChange={(e) =>
                              handleUpdateScene(sc.sceneId, {
                                transitionIn: e.target.value as TransitionType,
                                transitionDuration:
                                  e.target.value === 'none' ? 0 : sc.transitionDuration || 0.35,
                              })
                            }
                            className="h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                          >
                            <option value="none">Cắt thẳng (Cut)</option>
                            <option value="fade">Fade</option>
                            <option value="dissolve">Dissolve</option>
                            <option value="slide_left">Slide Left</option>
                            <option value="wipe_left">Wipe Left</option>
                            <option value="zoom_in">Zoom In</option>
                          </select>
                        </div>
                      )}
                    </div>

                    {/* Inline Replace Clip Drawer */}
                    {isReplacing && (
                      <div className="p-2.5 rounded-lg bg-[#141824] border border-[#D4A359]/45 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-[#F5DFB0]">
                            Thay clip cho Cảnh #{idx + 1} (cần {sc.duration.toFixed(1)}s)
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                onTriggerUploadForSlot('footage_replace', sc.sceneId)
                              }
                              className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Upload className="w-3 h-3" />
                              <span>Từ máy</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onOpenDriveForSlot('footage_replace', sc.sceneId)
                              }
                              className="h-6 px-2 rounded bg-white/[0.08] hover:bg-white/[0.14] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Cloud className="w-3 h-3 text-sky-300" />
                              <span>Drive</span>
                            </button>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {(['all', 'brand', 'product', 'production', 'broll'] as const).map(
                            (g) => (
                              <button
                                key={g}
                                type="button"
                                onClick={() => setGroupFilter(g)}
                                className={`h-5 px-2 rounded text-[10px] cursor-pointer ${
                                  groupFilter === g
                                    ? 'bg-[#D4A359]/25 text-[#F5DFB0] border border-[#D4A359]/50'
                                    : 'bg-white/[0.05] text-zinc-400 hover:text-white'
                                }`}
                              >
                                {g === 'all' ? 'Tất cả' : FOOTAGE_GROUP_LABELS[g]}
                              </button>
                            )
                          )}
                        </div>

                        <VisualSceneReplacementGrid
                          videos={filteredReplacementVideos}
                          footageGroupMap={footageGroupMap}
                          requiredDuration={sc.duration}
                          currentAssetId={sc.sourceAssetId}
                          onPick={(vid) => handleReplaceSceneWithAsset(sc.sceneId, vid)}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {activeTab === 'intro_outro' && (
          <div className="space-y-4">
            {/* INTRO */}
            <div className="p-2.5 rounded-lg bg-[#0B0C10] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 font-semibold text-zinc-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={video.intro.enabled}
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        intro: { ...prev.intro, enabled: e.target.checked },
                        updatedAt: Date.now(),
                      }))
                    }
                  />
                  <span>Intro mở đầu</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onTriggerUploadForSlot('intro')}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Upload</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDriveForSlot('intro')}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Cloud className="w-3 h-3 text-sky-300" />
                    <span>Drive</span>
                  </button>
                </div>
              </div>

              {video.intro.enabled && (() => {
                const activeIntroSource =
                  video.intro.mode === 'creative' &&
                  video.intro.sourceMode === 'title_template'
                    ? 'title_template'
                    : video.intro.mode === 'creative' &&
                      video.intro.sourceMode === 'motion_title'
                    ? motionStudioTemplates.some(
                        (m) => m.metadata.id === video.intro.motionTitleId
                      )
                      ? 'motion_studio'
                      : 'motion_title'
                    : 'media';

                return (
                  <div className="space-y-2">
                    <div className="grid grid-cols-4 gap-1">
                      {(
                        [
                          { id: 'media', label: 'Kho Media' },
                          { id: 'title_template', label: 'Kho Title mẫu' },
                          { id: 'motion_title', label: 'Motion Title' },
                          { id: 'motion_studio', label: 'Motion Studio' },
                        ] as const
                      ).map((src) => (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => {
                            if (src.id === 'media') {
                              const firstOpt = introPool[0];
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                intro: {
                                  ...prev.intro,
                                  mode: firstOpt?.sourceType === 'drive_media' ? 'drive' : 'library',
                                  sourceMode: 'media',
                                  choiceId: firstOpt?.choiceId || prev.intro.choiceId,
                                  label: firstOpt?.label || prev.intro.label,
                                  durationSec: roundTime(
                                    Math.max(0.5, firstOpt?.duration || prev.intro.durationSec || 3.5)
                                  ),
                                },
                                updatedAt: Date.now(),
                              }));
                            } else if (src.id === 'title_template') {
                              const tpl =
                                titleTemplates.find((t) => t.id === video.intro.titleTemplateId) ??
                                titleTemplates[0];
                              if (!tpl) return;
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                intro: {
                                  ...prev.intro,
                                  mode: 'creative',
                                  sourceMode: 'title_template',
                                  titleTemplateId: tpl.id,
                                  choiceId: `tpl_title:${tpl.id}`,
                                  label: `${tpl.name} (Kho Title mẫu)`,
                                  durationSec: roundTime(Math.max(0.5, prev.intro.durationSec || 3.5)),
                                  headlineText:
                                    prev.intro.headlineText ||
                                    tpl.textConfig.text.split('\n')[0] ||
                                    '',
                                  subText:
                                    prev.intro.subText ||
                                    tpl.textConfig.text.split('\n')[1] ||
                                    '',
                                },
                                updatedAt: Date.now(),
                              }));
                            } else {
                              const pool =
                                src.id === 'motion_studio'
                                  ? motionStudioTemplates
                                  : allUniversalMotionTitleTemplates;
                              const uTpl =
                                pool.find((t) => t.metadata.id === video.intro.motionTitleId) ??
                                pool[0];
                              if (!uTpl) return;
                              const textFields = uTpl.editableFields.filter(
                                (f) => f.type === 'text' || f.type === 'textarea'
                              );
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                intro: {
                                  ...prev.intro,
                                  mode: 'creative',
                                  sourceMode: 'motion_title',
                                  motionTitleId: uTpl.metadata.id,
                                  choiceId: `tpl_motion:${uTpl.metadata.id}`,
                                  label: `${uTpl.metadata.name} (${src.id === 'motion_studio' ? 'Motion Studio' : 'Motion Title'})`,
                                  durationSec: roundTime(
                                    Math.max(0.5, uTpl.composition.durationSec || prev.intro.durationSec || 3.5)
                                  ),
                                  headlineText: prev.intro.headlineText || textFields[0]?.defaultValue || '',
                                  subText: prev.intro.subText || textFields[1]?.defaultValue || '',
                                },
                                updatedAt: Date.now(),
                              }));
                            }
                          }}
                          className={`h-6 px-1 rounded text-[10px] font-medium cursor-pointer border truncate ${
                            activeIntroSource === src.id
                              ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#F5DFB0]'
                              : 'bg-[#141720] border-white/[0.08] text-zinc-300'
                          }`}
                        >
                          {src.label}
                        </button>
                      ))}
                    </div>

                    {activeIntroSource === 'media' && (
                      <div className="space-y-1.5">
                        <span className="text-[10.5px] text-zinc-400 block">
                          Chọn Intro ({introPool.length})
                        </span>
                        <VisualIntroOutroMediaGrid
                          options={introPool}
                          selectedChoiceId={video.intro.choiceId}
                          kind="intro"
                          onSelect={(opt) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              intro: {
                                ...prev.intro,
                                mode: opt.sourceType === 'drive_media' ? 'drive' : 'library',
                                sourceMode: 'media',
                                choiceId: opt.choiceId,
                                label: opt.label,
                                durationSec: roundTime(
                                  Math.max(0.5, opt.duration || prev.intro.durationSec || 3.5)
                                ),
                                localAssetId: undefined,
                              },
                              updatedAt: Date.now(),
                            }))
                          }
                        />
                      </div>
                    )}

                    {activeIntroSource === 'title_template' && (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] text-zinc-400 flex items-center justify-between">
                          <span>Chọn mẫu từ Kho Title ({titleTemplates.length})</span>
                          <button
                            type="button"
                            onClick={() => {
                              const tpl = titleTemplates.find((t) => t.id === video.intro.titleTemplateId);
                              if (!tpl) return;
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                intro: {
                                  ...prev.intro,
                                  label: `${tpl.name} (Kho Title mẫu)`,
                                },
                                updatedAt: Date.now(),
                              }));
                            }}
                            title="Cập nhật mới nhất từ Kho Title mẫu"
                            className="text-[10px] text-[#E4B872] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            <span>Cập nhật</span>
                          </button>
                        </div>
                        <VisualTitleTemplateGrid
                          mode="title"
                          titleTemplates={titleTemplates}
                          selectedId={video.intro.titleTemplateId || ''}
                          videoAspectRatio={video.aspectRatio}
                          lineTextsOverride={[video.intro.headlineText || '', video.intro.subText || ''].filter(Boolean)}
                          onSelectTitle={(tpl) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              intro: {
                                ...prev.intro,
                                mode: 'creative',
                                sourceMode: 'title_template',
                                titleTemplateId: tpl.id,
                                choiceId: `tpl_title:${tpl.id}`,
                                label: `${tpl.name} (Kho Title mẫu)`,
                              },
                              updatedAt: Date.now(),
                            }))
                          }
                        />
                      </div>
                    )}

                    {(activeIntroSource === 'motion_title' || activeIntroSource === 'motion_studio') && (
                      <div className="space-y-1.5">
                        <div className="text-[10.5px] text-zinc-400 flex items-center justify-between">
                          <span>
                            {activeIntroSource === 'motion_studio'
                              ? `Mẫu Motion Studio (${motionStudioTemplates.length})`
                              : `Mẫu Motion Title (${allUniversalMotionTitleTemplates.length})`}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              const pool =
                                activeIntroSource === 'motion_studio'
                                  ? motionStudioTemplates
                                  : allUniversalMotionTitleTemplates;
                              const uTpl = pool.find((t) => t.metadata.id === video.intro.motionTitleId);
                              if (!uTpl) return;
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                intro: {
                                  ...prev.intro,
                                  label: `${uTpl.metadata.name} (${activeIntroSource === 'motion_studio' ? 'Motion Studio' : 'Motion Title'})`,
                                  durationSec: roundTime(
                                    Math.max(0.5, uTpl.composition.durationSec || prev.intro.durationSec)
                                  ),
                                },
                                updatedAt: Date.now(),
                              }));
                            }}
                            title="Cập nhật mới nhất từ kho"
                            className="text-[10px] text-[#E4B872] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            <span>Cập nhật</span>
                          </button>
                        </div>
                        <VisualTitleTemplateGrid
                          mode="universal"
                          universalTemplates={
                            activeIntroSource === 'motion_studio'
                              ? motionStudioTemplates
                              : allUniversalMotionTitleTemplates
                          }
                          selectedId={video.intro.motionTitleId || ''}
                          videoAspectRatio={video.aspectRatio}
                          onSelectUniversal={(uTpl) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              intro: {
                                ...prev.intro,
                                mode: 'creative',
                                sourceMode: 'motion_title',
                                motionTitleId: uTpl.metadata.id,
                                choiceId: `tpl_motion:${uTpl.metadata.id}`,
                                label: `${uTpl.metadata.name} (${activeIntroSource === 'motion_studio' ? 'Motion Studio' : 'Motion Title'})`,
                                durationSec: roundTime(
                                  Math.max(0.5, uTpl.composition.durationSec || prev.intro.durationSec)
                                ),
                              },
                              updatedAt: Date.now(),
                            }))
                          }
                        />
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                      <span className="text-[10.5px] text-zinc-400">Thời lượng Intro (giây)</span>
                      <input
                        type="number"
                        min={0.5}
                        max={20}
                        step={0.5}
                        value={video.intro.durationSec}
                        onChange={(e) =>
                          onChangeVideo((prev) => ({
                            ...prev,
                            editStatus: 'editing',
                            intro: {
                              ...prev.intro,
                              durationSec: roundTime(Math.max(0.5, Number(e.target.value) || 3)),
                            },
                            updatedAt: Date.now(),
                          }))
                        }
                        className="w-24 h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono tabular-nums text-zinc-100"
                      />
                    </div>

                    {activeIntroSource !== 'media' && (
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={video.intro.headlineText || ''}
                          placeholder="Tiêu đề chính Intro..."
                          onChange={(e) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              intro: { ...prev.intro, headlineText: e.target.value },
                              updatedAt: Date.now(),
                            }))
                          }
                          className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                        />
                        <input
                          type="text"
                          value={video.intro.subText || ''}
                          placeholder="Dòng phụ Intro..."
                          onChange={(e) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              intro: { ...prev.intro, subText: e.target.value },
                              updatedAt: Date.now(),
                            }))
                          }
                          className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                        />
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* OUTRO (Manual & Locked Random) */}
            <div className="p-2.5 rounded-lg bg-[#0B0C10] border border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 font-semibold text-zinc-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={video.outro.enabled}
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        outro: { ...prev.outro, enabled: e.target.checked },
                        updatedAt: Date.now(),
                      }))
                    }
                  />
                  <span>Outro kết thúc</span>
                </label>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onTriggerUploadForSlot('outro')}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Upload</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenDriveForSlot('outro')}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Cloud className="w-3 h-3 text-sky-300" />
                    <span>Drive</span>
                  </button>
                </div>
              </div>

              {video.outro.enabled && (
                <div className="space-y-2.5">
                  <div className="space-y-1.5">
                    <span className="text-[10.5px] text-zinc-400 block">
                      Chọn Outro ({outroPool.length})
                    </span>
                    <VisualIntroOutroMediaGrid
                      options={outroPool}
                      selectedChoiceId={video.outro.choiceId}
                      kind="outro"
                      onSelect={(opt) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          outro: {
                            ...prev.outro,
                            mode: 'manual',
                            choiceId: opt.choiceId,
                            label: opt.label,
                            durationSec: roundTime(
                              Math.max(0.5, opt.duration || prev.outro.durationSec || 4)
                            ),
                            localAssetId: undefined,
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
                    <span className="text-[10.5px] text-zinc-400">Thời lượng Outro (giây)</span>
                    <input
                      type="number"
                      min={0.5}
                      max={20}
                      step={0.5}
                      value={video.outro.durationSec}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          outro: {
                            ...prev.outro,
                            durationSec: roundTime(Math.max(0.5, Number(e.target.value) || 4)),
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-24 h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono tabular-nums text-zinc-100"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-white/[0.06]">
                    <span className="text-[10.5px] text-zinc-400 inline-flex items-center gap-1">
                      <Lock className="w-3 h-3 text-[#D4A359]" />
                      {video.outro.mode === 'locked_random'
                        ? `Đã khóa Random (${video.outro.label})`
                        : 'Đang chọn thủ công'}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => handleLockRandomOutro(true)}
                        className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[#F5DFB0] text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Shuffle className="w-3 h-3" />
                        <span>Random &amp; Khóa</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleLockRandomOutro(false)}
                        className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Khóa lựa chọn này</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'title' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-semibold text-zinc-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={video.title.enabled}
                  onChange={(e) =>
                    onChangeVideo((prev) => ({
                      ...prev,
                      editStatus: 'editing',
                      title: { ...prev.title, enabled: e.target.checked },
                      updatedAt: Date.now(),
                    }))
                  }
                />
                <span>Hiển thị Title chính trên video</span>
              </label>
              <span className="text-[10.5px] text-zinc-400">
                Bấm chọn mẫu để đặt vị trí lên Timeline
              </span>
            </div>

            {/* Title Template Library — always open immediately on Title tab */}
            <div className="p-2.5 rounded-lg bg-[#0B0C10] border border-[#D4A359]/30 space-y-2">
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    { id: 'title', label: 'Kho Title' },
                    { id: 'motion_title', label: 'Motion Title' },
                    { id: 'opening_title', label: 'Opening Title' },
                    { id: 'motion_studio', label: 'Motion Studio' },
                  ] as const
                ).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => {
                      const nextPool =
                        k.id === 'title'
                          ? titleTemplates
                          : k.id === 'motion_studio'
                          ? motionStudioTemplates
                          : k.id === 'opening_title'
                          ? openingTitleTemplates
                          : motionTitleTemplates;
                      onChangeVideo((prev) => {
                        let nextTplId = prev.title.templateId;
                        let nextTplName = prev.title.templateName;
                        if (k.id === 'title') {
                          const matched =
                            titleTemplates.find((t) => t.id === prev.title.templateId) ??
                            titleTemplates[0];
                          if (matched) {
                            nextTplId = matched.id;
                            nextTplName = matched.name;
                          }
                        } else {
                          const matched =
                            nextPool.find(
                              (t) => 'metadata' in t && t.metadata.id === prev.title.templateId
                            ) ?? nextPool[0];
                          if (matched && 'metadata' in matched) {
                            nextTplId = matched.metadata.id;
                            nextTplName = matched.metadata.name;
                          }
                        }
                        return {
                          ...prev,
                          editStatus: 'editing',
                          title: {
                            ...prev.title,
                            libraryKind: k.id,
                            templateId: nextTplId,
                            templateName: nextTplName,
                          },
                          updatedAt: Date.now(),
                        };
                      });
                    }}
                    className={`h-7 px-1 rounded text-[10px] font-medium cursor-pointer border truncate ${
                      video.title.libraryKind === k.id
                        ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#F5DFB0]'
                        : 'bg-[#141720] border-white/[0.08] text-zinc-300'
                    }`}
                  >
                    {k.label}
                  </button>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="text-[10.5px] text-zinc-400 flex items-center justify-between">
                  <span>Chọn mẫu Title từ kho</span>
                  {video.title.enabled && (
                    <button
                      type="button"
                      onClick={() => {
                        if (video.title.libraryKind === 'title') {
                          const tpl = titleTemplates.find((t) => t.id === video.title.templateId);
                          if (!tpl) return;
                          onChangeVideo((prev) => ({
                            ...prev,
                            editStatus: 'editing',
                            title: {
                              ...prev.title,
                              templateName: tpl.name,
                              fontFamily: tpl.textConfig.fontFamily,
                              color: tpl.textConfig.color,
                              backgroundColor: tpl.textConfig.backgroundColor,
                              backgroundOpacity: tpl.textConfig.backgroundOpacity,
                            },
                            updatedAt: Date.now(),
                          }));
                        } else {
                          const uTpl = universalTemplates.find(
                            (t) => t.metadata.id === video.title.templateId
                          );
                          if (!uTpl) return;
                          onChangeVideo((prev) => ({
                            ...prev,
                            editStatus: 'editing',
                            title: {
                              ...prev.title,
                              templateName: uTpl.metadata.name,
                              durationSec: uTpl.composition.durationSec || prev.title.durationSec,
                            },
                            updatedAt: Date.now(),
                          }));
                        }
                      }}
                      className="text-[10px] text-[#E4B872] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                    >
                      <RefreshCw className="w-2.5 h-2.5" />
                      <span>Cập nhật từ kho</span>
                    </button>
                  )}
                </div>

                {video.title.libraryKind === 'title' ? (
                  <VisualTitleTemplateGrid
                    mode="title"
                    titleTemplates={titleTemplates}
                    selectedId={video.title.enabled ? video.title.templateId : ''}
                    videoAspectRatio={video.aspectRatio}
                    lineTextsOverride={[video.title.line1, video.title.line2].filter(Boolean)}
                    onSelectTitle={(tpl) =>
                      setPendingTitlePlacement({ libraryKind: 'title', tpl })
                    }
                  />
                ) : (
                  <VisualTitleTemplateGrid
                    mode="universal"
                    universalTemplates={
                      video.title.libraryKind === 'motion_studio'
                        ? motionStudioTemplates
                        : video.title.libraryKind === 'opening_title' &&
                          openingTitleTemplates.length > 0
                        ? openingTitleTemplates
                        : motionTitleTemplates
                    }
                    selectedId={video.title.enabled ? video.title.templateId : ''}
                    videoAspectRatio={video.aspectRatio}
                    onSelectUniversal={(uTpl) =>
                      setPendingTitlePlacement({
                        libraryKind: video.title.libraryKind as
                          | 'motion_title'
                          | 'opening_title'
                          | 'motion_studio',
                        uTpl,
                      })
                    }
                  />
                )}
              </div>
            </div>

            {video.title.enabled && (
              <div className="space-y-2.5">

                <div className="grid grid-cols-1 gap-2">
                  <input
                    type="text"
                    value={video.title.line1}
                    placeholder="Dòng tiêu đề chính (Line 1)"
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        title: { ...prev.title, line1: e.target.value },
                        updatedAt: Date.now(),
                      }))
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                  />
                  <input
                    type="text"
                    value={video.title.line2}
                    placeholder="Dòng phụ / CTA (Line 2)"
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        title: { ...prev.title, line2: e.target.value },
                        updatedAt: Date.now(),
                      }))
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-zinc-400 block">Bắt đầu</span>
                    <select
                      value={video.title.startMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as 'after_intro' | 'absolute';
                        const introDur = durations.introDuration;
                        onChangeVideo((prev) => {
                          const curAbs =
                            prev.title.startMode === 'after_intro'
                              ? introDur + (prev.title.offsetSec || 0)
                              : prev.title.startTime || 0;
                          return {
                            ...prev,
                            editStatus: 'editing',
                            title: {
                              ...prev.title,
                              startMode: nextMode,
                              startTime: roundTime(Math.max(0, curAbs)),
                              offsetSec: roundTime(Math.max(0, curAbs - introDur)),
                            },
                            updatedAt: Date.now(),
                          };
                        });
                      }}
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                    >
                      <option value="after_intro">Sau Intro (+offset)</option>
                      <option value="absolute">Tại giây cụ thể</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-[10.5px] text-zinc-400 block">
                      {video.title.startMode === 'after_intro' ? 'Offset (s)' : 'Giây bắt đầu'}
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={60}
                      step={0.1}
                      value={
                        video.title.startMode === 'after_intro'
                          ? video.title.offsetSec
                          : video.title.startTime
                      }
                      onChange={(e) => {
                        const v = roundTime(Math.max(0, Number(e.target.value) || 0));
                        const introDur = durations.introDuration;
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          title:
                            prev.title.startMode === 'after_intro'
                              ? {
                                  ...prev.title,
                                  offsetSec: v,
                                  startTime: roundTime(introDur + v),
                                }
                              : {
                                  ...prev.title,
                                  startTime: v,
                                  offsetSec: roundTime(Math.max(0, v - introDur)),
                                },
                          updatedAt: Date.now(),
                        }));
                      }}
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-4 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-zinc-400 block">Dài (s)</span>
                    <input
                      type="number"
                      min={0.5}
                      max={30}
                      step={0.5}
                      value={video.title.durationSec}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          title: {
                            ...prev.title,
                            durationSec: Math.max(0.5, Number(e.target.value) || 3),
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-zinc-400 block">X (%)</span>
                    <input
                      type="number"
                      min={5}
                      max={95}
                      value={Math.round(video.title.x)}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          title: { ...prev.title, x: Number(e.target.value) || 50 },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-zinc-400 block">Y (%)</span>
                    <input
                      type="number"
                      min={5}
                      max={95}
                      value={Math.round(video.title.y)}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          title: { ...prev.title, y: Number(e.target.value) || 80 },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10.5px] text-zinc-400 block">Cỡ (%)</span>
                    <input
                      type="number"
                      min={50}
                      max={200}
                      value={Math.round(video.title.scale)}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          title: { ...prev.title, scale: Number(e.target.value) || 100 },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                    />
                  </label>
                </div>

                <label className="space-y-1 block">
                  <span className="text-[10.5px] text-zinc-400 block">Hiệu ứng chuyển động</span>
                  <select
                    value={video.title.animationPreset}
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        title: {
                          ...prev.title,
                          animationPreset: e.target.value as TitleAnimationPresetId,
                        },
                        updatedAt: Date.now(),
                      }))
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                  >
                    <option value="slide_up">Trượt lên mượt</option>
                    <option value="fade_clean">Hiện mờ nhẹ</option>
                    <option value="pop_zoom">Phóng nhẹ</option>
                    <option value="typewriter">Gõ chữ</option>
                    <option value="none">Không hiệu ứng</option>
                  </select>
                </label>
              </div>
            )}

            {(video.extraCustomClips || []).some((c) => c.trackId === 'track_text') && (
              <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
                <span className="text-[10.5px] text-zinc-400 block font-medium">
                  Các đoạn Title bổ sung ({(video.extraCustomClips || []).filter((c) => c.trackId === 'track_text').length})
                </span>
                {(video.extraCustomClips || [])
                  .filter((c) => c.trackId === 'track_text')
                  .map((clip, cIdx) => {
                    const isSel =
                      selectedTarget?.kind === 'title' && selectedTarget.clipId === clip.id;
                    return (
                      <div
                        key={clip.id}
                        className={`p-2 rounded-lg border text-[10.5px] space-y-1.5 ${
                          isSel
                            ? 'bg-[#141720] border-amber-400/70'
                            : 'bg-[#0B0C10] border-white/[0.08]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-amber-200 truncate">
                            T{cIdx + 2}: {clip.name.replace(/^Title:\s*/i, '')}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                extraCustomClips: (prev.extraCustomClips || []).filter(
                                  (c) => c.id !== clip.id
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                            className="h-5 px-1.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[10px] cursor-pointer"
                          >
                            Gỡ
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="space-y-0.5">
                            <span className="text-zinc-400 text-[10px] block">Bắt đầu (s)</span>
                            <input
                              type="number"
                              min={0}
                              step={0.1}
                              value={clip.startTime}
                              onChange={(e) => {
                                const v = roundTime(Math.max(0, Number(e.target.value) || 0));
                                onChangeVideo((prev) => ({
                                  ...prev,
                                  editStatus: 'editing',
                                  extraCustomClips: (prev.extraCustomClips || []).map((c) =>
                                    c.id === clip.id ? { ...c, startTime: v } : c
                                  ),
                                  updatedAt: Date.now(),
                                }));
                              }}
                              className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-zinc-400 text-[10px] block">Dài (s)</span>
                            <input
                              type="number"
                              min={0.4}
                              step={0.1}
                              value={clip.duration}
                              onChange={(e) => {
                                const d = roundTime(Math.max(0.4, Number(e.target.value) || 1));
                                onChangeVideo((prev) => ({
                                  ...prev,
                                  editStatus: 'editing',
                                  extraCustomClips: (prev.extraCustomClips || []).map((c) =>
                                    c.id === clip.id
                                      ? { ...c, duration: d, outPoint: roundTime((c.inPoint || 0) + d) }
                                      : c
                                  ),
                                  updatedAt: Date.now(),
                                }));
                              }}
                              className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                            />
                          </label>
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'overlay' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="font-semibold text-zinc-100">
                Overlay & Motion Assets ({video.overlays.length})
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setMotionBrowserOpen((v) => !v)}
                  className={`h-6 px-2 rounded border text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                    motionBrowserOpen
                      ? 'bg-[#D4A359]/20 border-[#D4A359]/50 text-[#F5DFB0]'
                      : 'bg-white/[0.06] border-white/10 text-zinc-200'
                  }`}
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{motionBrowserOpen ? 'Ẩn Kho Motion Assets' : '+ Kho Motion Assets'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTriggerUploadForSlot('overlay')}
                  className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload MOV/PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDriveForSlot('overlay')}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Cloud className="w-3 h-3 text-sky-300" />
                  <span>Drive</span>
                </button>
              </div>
            </div>

            {/* Inline Motion Assets & Media Overlay Visual Thumbnail Browser */}
            {motionBrowserOpen && (
              <div className="p-2.5 rounded-lg bg-[#0B0C10] border border-[#D4A359]/30 space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={motionSearch}
                    onChange={(e) => setMotionSearch(e.target.value)}
                    placeholder="Tìm Overlay / Motion Asset..."
                    className="flex-1 min-w-[130px] h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-white text-[11px]"
                  />
                  <div className="flex flex-wrap items-center gap-1 text-[10px]">
                    {(
                      [
                        { id: 'all', label: 'Tất cả' },
                        { id: 'title_static', label: 'Title tĩnh' },
                        { id: 'title_animation', label: 'Title động' },
                        { id: 'motion_graphic', label: 'Graphic' },
                        { id: 'media', label: 'Media/MOV' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setMotionFilter(f.id)}
                        className={`h-7 px-2 rounded border cursor-pointer ${
                          motionFilter === f.id
                            ? 'bg-[#D4A359] border-[#D4A359] text-black font-semibold'
                            : 'bg-[#141720] border-white/10 text-zinc-300 hover:bg-white/5'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2 max-h-56 overflow-y-auto pr-0.5">
                  {filteredMotionAssets.slice(0, 40).map((tpl) => {
                    const shortName = tpl.metadata.name
                      .replace(/\s*\((Title|Motion Graphic|Motion Title|Overlay)\)\s*$/i, '')
                      .trim();
                    return (
                      <button
                        key={tpl.metadata.id}
                        type="button"
                        title={tpl.metadata.name}
                        onClick={() =>
                          setPendingOverlayPlacement({ kind: 'universal', uTpl: tpl })
                        }
                        className="group rounded-lg bg-[#141720] hover:bg-[#1B2030] border border-white/[0.08] hover:border-[#D4A359]/60 overflow-hidden text-left cursor-pointer transition-colors flex flex-col"
                      >
                        <div className="relative aspect-video w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06]">
                          <LiveUniversalPreviewCanvas
                            template={tpl}
                            aspectRatio={mapVideoAspectToMotionPreset(video.aspectRatio)}
                          />
                          <span
                            className={`absolute top-1 left-1 px-1 py-0.5 rounded text-[8.5px] font-semibold leading-none ${
                              tpl.kind === 'motion_graphic'
                                ? 'bg-sky-500/25 text-sky-200'
                                : 'bg-[#D4A359]/25 text-[#F5DFB0]'
                            }`}
                          >
                            {tpl.kind === 'motion_graphic' ? 'Graphic' : 'Title'}
                          </span>
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[8.5px] font-mono tabular-nums text-zinc-200 leading-none">
                            {tpl.composition.durationSec.toFixed(1)}s
                          </span>
                        </div>
                        <div className="px-1.5 py-1 min-w-0">
                          <div className="font-medium text-zinc-100 group-hover:text-[#F5DFB0] text-[10.5px] truncate">
                            {shortName}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {filteredStaticTitleOverlays.map((tpl) => (
                    <button
                      key={`ov_tpl_title_${tpl.id}`}
                      type="button"
                      title={tpl.name}
                      onClick={() =>
                        setPendingOverlayPlacement({ kind: 'static_title', tpl })
                      }
                      className="group rounded-lg bg-[#141720] hover:bg-[#1B2030] border border-white/[0.08] hover:border-[#D4A359]/60 overflow-hidden text-left cursor-pointer transition-colors flex flex-col"
                    >
                      <div className="relative aspect-video w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06] flex items-center justify-center p-1">
                        <MiniTitleTemplateCanvas tpl={tpl} heightClass="h-full" />
                        <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-emerald-500/25 text-emerald-200 text-[8.5px] font-semibold leading-none">
                          Title tĩnh
                        </span>
                      </div>
                      <div className="px-1.5 py-1 min-w-0">
                        <div className="font-medium text-zinc-100 group-hover:text-[#F5DFB0] text-[10.5px] truncate">
                          {tpl.name}
                        </div>
                      </div>
                    </button>
                  ))}

                  {filteredMediaOverlays.map((opt) => {
                    const thumb =
                      opt.mediaAsset.thumbnailUrl ||
                      (opt.mediaAsset.type === 'image' ? opt.mediaAsset.objectUrl : '');
                    const shortLabel = opt.label.replace(/\.[^/.]+$/, '');
                    return (
                      <button
                        key={opt.choiceId}
                        type="button"
                        title={opt.label}
                        onClick={() =>
                          setPendingOverlayPlacement({ kind: 'media', opt })
                        }
                        className="group rounded-lg bg-[#141720] hover:bg-[#1B2030] border border-white/[0.08] hover:border-[#D4A359]/60 overflow-hidden text-left cursor-pointer transition-colors flex flex-col"
                      >
                        <div className="relative aspect-video w-full bg-[#07080B] overflow-hidden border-b border-white/[0.06] flex items-center justify-center">
                          {thumb ? (
                            <img
                              src={thumb}
                              alt={shortLabel}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <MediaAssetThumb asset={opt.mediaAsset} kind="overlay" />
                          )}
                          <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-purple-500/25 text-purple-200 text-[8.5px] font-semibold leading-none">
                            MOV/PNG
                          </span>
                          <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[8.5px] font-mono tabular-nums text-zinc-200 leading-none">
                            {opt.duration.toFixed(1)}s
                          </span>
                        </div>
                        <div className="px-1.5 py-1 min-w-0">
                          <div className="font-medium text-zinc-100 group-hover:text-[#F5DFB0] text-[10.5px] truncate">
                            {shortLabel}
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {filteredMotionAssets.length === 0 &&
                    filteredStaticTitleOverlays.length === 0 &&
                    filteredMediaOverlays.length === 0 && (
                    <div className="col-span-full py-3 text-center text-zinc-500 text-[11px]">
                      Không tìm thấy Overlay / Motion Asset phù hợp.
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {[...video.overlays]
                .map((ov, idx) => ({ ov, idx }))
                .sort((a, b) => (a.ov.layerOrder ?? a.idx) - (b.ov.layerOrder ?? b.idx))
                .map(({ ov }, sortedIdx, sortedArr) => {
                  const isSelected =
                    selectedTarget?.kind === 'overlay' && selectedTarget.overlayId === ov.id;

                  if (ov.templateInstance) {
                    const ovEnd = ov.startTime + ov.durationSec;
                    const overlapping = video.overlays
                      .filter(
                        (other) =>
                          other.id !== ov.id &&
                          other.enabled &&
                          other.displayMode !== 'insert' &&
                          ov.startTime < other.startTime + other.durationSec &&
                          ovEnd > other.startTime
                      )
                      .map((o) => o.label);

                    return (
                      <div
                        key={ov.id}
                        ref={(el) => {
                          overlayCardRefs.current[ov.id] = el;
                        }}
                      >
                        <BatchMotionOverlayCard
                          ov={ov}
                          index={sortedIdx}
                          totalCount={sortedArr.length}
                          video={video}
                          libraryImages={libraryImageOptions}
                          isSelected={isSelected}
                          overlappingWithLabels={overlapping}
                          onSelect={() => onSelectOverlay?.(ov.id)}
                          onSeekToTime={onSeekToTime}
                          onReplaceOverlay={
                            onRequestReplaceOverlay
                              ? () => onRequestReplaceOverlay(ov.id)
                              : undefined
                          }
                          onUpdateOverlay={(patch) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              overlays: prev.overlays.map((it) =>
                                it.id === ov.id ? { ...it, ...patch } : it
                              ),
                              updatedAt: Date.now(),
                            }))
                          }
                          onDuplicate={() => {
                            const cloned = JSON.parse(JSON.stringify(ov)) as BatchOverlayLayerItem;
                            cloned.id = generateId('ovl');
                            cloned.label = `${ov.label} (Bản sao)`;
                            cloned.startTime = roundTime(ov.startTime + 0.5);
                            cloned.layerOrder = (ov.layerOrder ?? sortedIdx + 1) + 1;
                            if (cloned.templateInstance) {
                              cloned.templateInstance.instanceId = generateId('mti');
                            }
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              overlays: [...prev.overlays, cloned],
                              updatedAt: Date.now(),
                            }));
                            onSelectOverlay?.(cloned.id);
                          }}
                          onMoveOrder={(dir) => {
                            const targetIdx = sortedIdx + dir;
                            if (targetIdx < 0 || targetIdx >= sortedArr.length) return;
                            const reordered = sortedArr.map((s) => s.ov);
                            const [moved] = reordered.splice(sortedIdx, 1);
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
                          }}
                          onRemove={() =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              overlays: prev.overlays.filter((item) => item.id !== ov.id),
                              updatedAt: Date.now(),
                            }))
                          }
                        />
                      </div>
                    );
                  }

                  const ovAsset = ov.mediaId ? mediaById?.get(ov.mediaId) : undefined;
                  const ovThumb =
                    ovAsset?.thumbnailUrl ||
                    (ovAsset?.type === 'image' ? ovAsset.objectUrl : '');

                  return (
                    <div
                      key={ov.id}
                      ref={(el) => {
                        overlayCardRefs.current[ov.id] = el;
                      }}
                      onClick={() => onSelectOverlay?.(ov.id)}
                      className={`p-2.5 rounded-lg border space-y-2 ${
                        isSelected
                          ? 'bg-[#131620] border-[#D4A359]'
                          : 'bg-[#0B0C10] border-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <label className="inline-flex items-center gap-2 font-medium text-zinc-100 truncate cursor-pointer min-w-0">
                          <input
                            type="checkbox"
                            checked={ov.enabled}
                            onChange={(e) =>
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                overlays: prev.overlays.map((item) =>
                                  item.id === ov.id ? { ...item, enabled: e.target.checked } : item
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                          />
                          <div className="w-9 h-6 rounded overflow-hidden bg-[#07080B] border border-white/10 shrink-0 flex items-center justify-center">
                            {ovThumb ? (
                              <img
                                src={ovThumb}
                                alt={ov.label}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Sparkles className="w-3 h-3 text-purple-300/75" />
                            )}
                          </div>
                          <span className="truncate">{ov.label}</span>
                        </label>
                        <div className="flex items-center gap-1 shrink-0">
                          {ov.choiceId.startsWith('tpl_motion:') && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const rawId = ov.choiceId.slice('tpl_motion:'.length);
                                const uTpl = universalTemplates.find(
                                  (t) => t.metadata.id === rawId
                                );
                                if (!uTpl) return;
                                onChangeVideo((prev) => ({
                                  ...prev,
                                  editStatus: 'editing',
                                  overlays: prev.overlays.map((it) =>
                                    it.id === ov.id
                                      ? {
                                          ...it,
                                          templateInstance: createMotionTemplateInstance(uTpl),
                                        }
                                      : it
                                  ),
                                  updatedAt: Date.now(),
                                }));
                              }}
                              className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 text-[#F5DFB0] text-[10px] cursor-pointer"
                            >
                              Mở Slot Editor
                            </button>
                          )}
                          {onRequestReplaceOverlay && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRequestReplaceOverlay(ov.id);
                              }}
                              title="Thay thế overlay khác"
                              className="h-6 px-2 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/30 border border-[#D4A359]/40 text-[#F5DFB0] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Thay thế</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                overlays: prev.overlays.filter((item) => item.id !== ov.id),
                                updatedAt: Date.now(),
                              }));
                            }}
                            title="Gỡ overlay khỏi video này (không xóa file gốc trong kho)"
                            className="h-6 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[10px] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>Gỡ</span>
                          </button>
                        </div>
                      </div>

                      <div className="grid grid-cols-4 gap-1.5 text-[10.5px]">
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Vào (s)</span>
                          <input
                            type="number"
                            min={0}
                            step={0.1}
                            value={ov.startTime}
                            onChange={(e) =>
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                overlays: prev.overlays.map((it) =>
                                  it.id === ov.id
                                    ? { ...it, startTime: Math.max(0, Number(e.target.value) || 0) }
                                    : it
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                            className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Dài (s)</span>
                          <input
                            type="number"
                            min={0.3}
                            step={0.5}
                            value={ov.durationSec}
                            onChange={(e) =>
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                overlays: prev.overlays.map((it) =>
                                  it.id === ov.id
                                    ? { ...it, durationSec: Math.max(0.3, Number(e.target.value) || 1) }
                                    : it
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                            className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Tỉ lệ (%)</span>
                          <input
                            type="number"
                            min={10}
                            max={180}
                            value={Math.round(ov.scale)}
                            onChange={(e) =>
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                overlays: prev.overlays.map((it) =>
                                  it.id === ov.id
                                    ? { ...it, scale: Math.max(10, Number(e.target.value) || 100) }
                                    : it
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                            className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-zinc-400">Độ mờ</span>
                          <input
                            type="number"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={ov.opacity}
                            onChange={(e) =>
                              onChangeVideo((prev) => ({
                                ...prev,
                                editStatus: 'editing',
                                overlays: prev.overlays.map((it) =>
                                  it.id === ov.id
                                    ? {
                                        ...it,
                                        opacity: Math.max(
                                          0.05,
                                          Math.min(1, Number(e.target.value) || 0.85)
                                        ),
                                      }
                                    : it
                                ),
                                updatedAt: Date.now(),
                              }))
                            }
                            className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                        <select
                          value={ov.blendMode}
                          onChange={(e) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              overlays: prev.overlays.map((it) =>
                                it.id === ov.id
                                  ? { ...it, blendMode: e.target.value as OverlayBlendMode }
                                  : it
                              ),
                              updatedAt: Date.now(),
                            }))
                          }
                          className="h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                        >
                          <option value="source-over">Thường (Normal)</option>
                          <option value="screen">Sáng trong (Screen)</option>
                          <option value="lighten">Lighten</option>
                          <option value="overlay">Overlay</option>
                          <option value="soft-light">Soft Light</option>
                          <option value="multiply">Multiply</option>
                        </select>
                        <select
                          value={ov.endHandling}
                          onChange={(e) =>
                            onChangeVideo((prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              overlays: prev.overlays.map((it) =>
                                it.id === ov.id
                                  ? {
                                      ...it,
                                      endHandling: e.target.value as BatchOverlayLayerItem['endHandling'],
                                    }
                                  : it
                              ),
                              updatedAt: Date.now(),
                            }))
                          }
                          className="h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                        >
                          <option value="stop_before_outro">Dừng trước Outro</option>
                          <option value="keep_to_end">Hết video</option>
                          <option value="duration">Theo thời lượng</option>
                        </select>
                      </div>
                    </div>
                  );
                })}
              {video.overlays.length === 0 && (
                <div className="py-5 text-center text-zinc-400 border border-dashed border-white/[0.08] rounded-lg">
                  Chưa có Overlay hoặc Motion Asset trên video này. Hãy chọn từ Kho Motion Assets hoặc tải lên (.MOV / PNG).
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'voice' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-semibold text-zinc-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={video.voice.enabled}
                  onChange={(e) =>
                    onChangeVideo((prev) => ({
                      ...prev,
                      editStatus: 'editing',
                      voice: { ...prev.voice, enabled: e.target.checked },
                      updatedAt: Date.now(),
                    }))
                  }
                />
                <span>Bật track Voice đọc</span>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onTriggerUploadForSlot('voice')}
                  className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload Voice</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDriveForSlot('voice')}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                >
                  <Cloud className="w-3 h-3 text-sky-300" />
                  <span>Drive</span>
                </button>
              </div>
            </div>

            {video.voice.enabled && (
              <div className="space-y-2.5 p-2.5 rounded-lg bg-[#0B0C10] border border-white/[0.08]">
                <div className="space-y-1.5">
                  <span className="text-[10.5px] text-zinc-400 block">
                    Chọn file Voice trong dự án ({voicePickerItems.length})
                  </span>
                  <VisualAudioTrackList
                    items={voicePickerItems}
                    selectedId={video.voice.mediaId || ''}
                    emptyText="Chưa có tệp âm thanh Voice nào. Hãy bấm Upload Voice hoặc Drive."
                    accent="teal"
                    onSelect={(assetId) => {
                      const asset = audioAssets.find((a) => a.id === assetId);
                      if (!asset) return;
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        voice: {
                          ...prev.voice,
                          enabled: true,
                          sourceOrigin: 'project',
                          mediaId: asset.id,
                          assetName: asset.name,
                          assetDurationSec: Math.max(0.5, asset.duration || 5),
                          inPoint: 0,
                          outPoint: Math.max(0.5, asset.duration || 5),
                        },
                        updatedAt: Date.now(),
                      }));
                    }}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 text-[10.5px]">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Bắt đầu (s)</span>
                    <input
                      type="number"
                      min={0}
                      step={0.1}
                      value={video.voice.startTime}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          voice: {
                            ...prev.voice,
                            startTime: Math.max(0, Number(e.target.value) || 0),
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Cắt đầu (In)</span>
                    <input
                      type="number"
                      min={0}
                      max={Math.max(0, video.voice.outPoint - 0.3)}
                      step={0.1}
                      value={video.voice.inPoint}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          voice: {
                            ...prev.voice,
                            inPoint: Math.max(0, Number(e.target.value) || 0),
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Cắt cuối (Out)</span>
                    <input
                      type="number"
                      min={0.3}
                      max={Math.max(0.5, video.voice.assetDurationSec || 60)}
                      step={0.1}
                      value={video.voice.outPoint}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          voice: {
                            ...prev.voice,
                            outPoint: Math.max(0.3, Number(e.target.value) || 1),
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <div className="flex items-center gap-2 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          voice: { ...prev.voice, muted: !prev.voice.muted },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="p-1 rounded bg-white/[0.06] text-zinc-200 cursor-pointer"
                    >
                      {video.voice.muted ? (
                        <VolumeX className="w-3.5 h-3.5 text-rose-300" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5 text-teal-300" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={2}
                      step={0.05}
                      value={video.voice.volume}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          voice: { ...prev.voice, volume: Number(e.target.value) },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="flex-1 accent-[#D4A359]"
                    />
                    <span className="font-mono-tabular text-[11px] w-10 text-right">
                      {Math.round(video.voice.volume * 100)}%
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'music' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-semibold text-zinc-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={video.music.enabled}
                  onChange={(e) =>
                    onChangeVideo((prev) => ({
                      ...prev,
                      editStatus: 'editing',
                      music: { ...prev.music, enabled: e.target.checked },
                      updatedAt: Date.now(),
                    }))
                  }
                />
                <span>Nhạc nền cho video này</span>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onTriggerUploadForSlot('music')}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Upload</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDriveForSlot('music')}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Cloud className="w-3 h-3 text-sky-300" />
                  <span>Drive</span>
                </button>
              </div>
            </div>

            {video.music.enabled && (
              <div className="space-y-2.5 p-2.5 rounded-lg bg-[#0B0C10] border border-white/[0.08]">
                <div className="space-y-1.5">
                  <span className="text-[10.5px] text-zinc-400 block">
                    Chọn bài nhạc nền ({musicPickerItems.length})
                  </span>
                  <VisualAudioTrackList
                    items={musicPickerItems}
                    selectedId={video.music.choiceId}
                    emptyText="Chưa có nhạc nền trong kho. Hãy bấm Upload hoặc Drive."
                    accent="amber"
                    onSelect={(choiceId) => {
                      const opt = musicPool.find((m) => m.choiceId === choiceId);
                      if (!opt) return;
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        music: {
                          ...prev.music,
                          enabled: true,
                          choiceId: opt.choiceId,
                          label: opt.label,
                          mediaId: opt.mediaAsset.id,
                          assetDurationSec: Math.max(0.5, opt.mediaAsset.duration || 30),
                          sourceOrigin:
                            opt.sourceType === 'drive_media'
                              ? 'drive'
                              : opt.sourceType === 'brand_asset'
                              ? 'brand'
                              : 'project',
                        },
                        updatedAt: Date.now(),
                      }));
                    }}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Phạm vi phát</span>
                    <select
                      value={video.music.timelineMode}
                      onChange={(e) => {
                        const mode = e.target.value as BatchVideoItem['music']['timelineMode'];
                        const nextStart =
                          mode === 'body_only' ? durations.introDuration : 0;
                        const nextEnd =
                          mode === 'body_only'
                            ? roundTime(durations.introDuration + durations.bodyDuration)
                            : durations.rawTotalDuration;
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          music: {
                            ...prev.music,
                            timelineMode: mode,
                            startTime: nextStart,
                            endTime: Math.max(nextStart + 0.5, nextEnd),
                          },
                          updatedAt: Date.now(),
                        }));
                      }}
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                    >
                      <option value="full_video">Toàn bộ video</option>
                      <option value="body_only">Chỉ phần thân (sau Intro)</option>
                      <option value="custom">Tùy chỉnh</option>
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-zinc-400 block">Khi nhạc ngắn hơn video</span>
                    <select
                      value={video.music.shortPolicy}
                      onChange={(e) =>
                        onChangeVideo((prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          music: {
                            ...prev.music,
                            shortPolicy: e.target.value as BatchShortMusicPolicy,
                          },
                          updatedAt: Date.now(),
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                    >
                      <option value="loop">Tự lặp nhạc (Loop)</option>
                      <option value="hold_end">Kết thúc nhạc trước</option>
                      <option value="cut_video">Cắt video theo độ dài nhạc</option>
                    </select>
                  </label>
                </div>

                {video.music.timelineMode === 'custom' && (
                  <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                    <label className="space-y-1">
                      <span className="text-zinc-400 block">Bắt đầu (s)</span>
                      <input
                        type="number"
                        min={0}
                        max={Math.max(0, video.music.endTime - 0.4)}
                        step={0.1}
                        value={video.music.startTime}
                        onChange={(e) => {
                          const s = roundTime(
                            Math.max(
                              0,
                              Math.min(Math.max(0, video.music.endTime - 0.4), Number(e.target.value) || 0)
                            )
                          );
                          onChangeVideo((prev) => ({
                            ...prev,
                            editStatus: 'editing',
                            music: { ...prev.music, startTime: s },
                            updatedAt: Date.now(),
                          }));
                        }}
                        className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="text-zinc-400 block">Kết thúc (s)</span>
                      <input
                        type="number"
                        min={video.music.startTime + 0.4}
                        max={Math.max(video.music.startTime + 0.4, durations.totalDuration)}
                        step={0.1}
                        value={video.music.endTime}
                        onChange={(e) => {
                          const end = roundTime(
                            Math.max(
                              video.music.startTime + 0.4,
                              Math.min(durations.totalDuration, Number(e.target.value) || durations.totalDuration)
                            )
                          );
                          onChangeVideo((prev) => ({
                            ...prev,
                            editStatus: 'editing',
                            music: { ...prev.music, endTime: end },
                            updatedAt: Date.now(),
                          }));
                        }}
                        className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-zinc-100"
                      />
                    </label>
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <span className="text-[10.5px] text-zinc-400">Âm lượng:</span>
                  <input
                    type="range"
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={video.music.volume}
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        music: { ...prev.music, volume: Number(e.target.value) },
                        updatedAt: Date.now(),
                      }))
                    }
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="font-mono-tabular text-[11px] w-10 text-right">
                    {Math.round(video.music.volume * 100)}%
                  </span>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'lut' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-semibold text-zinc-100 cursor-pointer">
                <input
                  type="checkbox"
                  checked={video.lut.enabled}
                  onChange={(e) =>
                    onChangeVideo((prev) => ({
                      ...prev,
                      editStatus: 'editing',
                      lut: { ...prev.lut, enabled: e.target.checked },
                      updatedAt: Date.now(),
                    }))
                  }
                />
                <span>Áp dụng LUT / Chỉnh màu</span>
              </label>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onTriggerUploadForSlot('lut')}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>.cube</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenDriveForSlot('lut')}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Cloud className="w-3 h-3 text-sky-300" />
                  <span>Drive</span>
                </button>
              </div>
            </div>

            {video.lut.enabled && (
              <div className="space-y-2.5 p-2.5 rounded-lg bg-[#0B0C10] border border-white/[0.08]">
                <div className="space-y-1.5">
                  <span className="text-[10.5px] text-zinc-400 block">
                    Chọn LUT màu xem trước ({lutPool.length})
                  </span>
                  <VisualLutGrid
                    lutPool={lutPool}
                    selectedChoiceId={video.lut.choiceId}
                    intensity={video.lut.intensity}
                    sampleThumbUrl={sampleSceneThumbUrl}
                    onSelect={(opt) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        lut: {
                          ...prev.lut,
                          enabled: true,
                          choiceId: opt.choiceId,
                          label: opt.label,
                          lutId: opt.lut.id,
                          sourceType: opt.sourceType,
                        },
                        updatedAt: Date.now(),
                      }))
                    }
                  />
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10.5px] text-zinc-400 w-16">Cường độ</span>
                  <input
                    type="range"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={video.lut.intensity}
                    onPointerDown={() => {
                      rangeUndoRecordedRef.current = false;
                    }}
                    onPointerUp={() => {
                      rangeUndoRecordedRef.current = false;
                    }}
                    onChange={(e) => {
                      const recordUndo = !rangeUndoRecordedRef.current;
                      rangeUndoRecordedRef.current = true;
                      onChangeVideo(
                        (prev) => ({
                          ...prev,
                          editStatus: 'editing',
                          lut: { ...prev.lut, intensity: Number(e.target.value) },
                          updatedAt: Date.now(),
                        }),
                        { recordUndo }
                      );
                    }}
                    className="flex-1 accent-[#D4A359]"
                  />
                  <span className="font-mono-tabular text-[11px] w-10 text-right">
                    {Math.round(video.lut.intensity * 100)}%
                  </span>
                </div>

                <label className="space-y-1 block">
                  <span className="text-[10.5px] text-zinc-400 block">Phạm vi áp LUT</span>
                  <select
                    value={video.lut.applyScope}
                    onChange={(e) =>
                      onChangeVideo((prev) => ({
                        ...prev,
                        editStatus: 'editing',
                        lut: {
                          ...prev.lut,
                          applyScope: e.target.value as BatchVideoItem['lut']['applyScope'],
                        },
                        updatedAt: Date.now(),
                      }))
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-100"
                  >
                    <option value="body_only">Chỉ phần thân video</option>
                    <option value="all_video">Toàn bộ (gồm Intro/Outro)</option>
                    <option value="custom_window">Theo khoảng thời gian</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2 text-[10.5px] pt-1">
                  {(
                    [
                      ['exposure', 'Phơi sáng', -1, 1],
                      ['contrast', 'Tương phản', -0.5, 0.5],
                      ['saturation', 'Độ bão hòa', -0.5, 0.5],
                      ['temperature', 'Nhiệt độ màu', -0.5, 0.5],
                    ] as const
                  ).map(([key, label, min, max]) => (
                    <label key={key} className="space-y-0.5">
                      <div className="flex justify-between text-zinc-400">
                        <span>{label}</span>
                        <span className="font-mono-tabular">
                          {(video.lut.adjustments[key] ?? 0).toFixed(2)}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={min}
                        max={max}
                        step={0.05}
                        value={video.lut.adjustments[key] ?? 0}
                        onPointerDown={() => {
                          rangeUndoRecordedRef.current = false;
                        }}
                        onPointerUp={() => {
                          rangeUndoRecordedRef.current = false;
                        }}
                        onChange={(e) => {
                          const recordUndo = !rangeUndoRecordedRef.current;
                          rangeUndoRecordedRef.current = true;
                          onChangeVideo(
                            (prev) => ({
                              ...prev,
                              editStatus: 'editing',
                              lut: {
                                ...prev.lut,
                                adjustments: {
                                  ...prev.lut.adjustments,
                                  [key]: Number(e.target.value),
                                },
                              },
                              updatedAt: Date.now(),
                            }),
                            { recordUndo }
                          );
                        }}
                        className="w-full accent-[#D4A359]"
                      />
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
        </div>

        {/* Floating Interactive Timeline Placement Bar for Title */}
        {activeTab === 'title' && pendingTitlePlacement && (() => {
          const placementPlayhead = getPlayheadTime ? getPlayheadTime() : (playheadTime ?? 0);
          return (
            <FloatingTimelinePlacementBar
              kind="title"
              itemLabel={
                pendingTitlePlacement.libraryKind === 'title'
                  ? pendingTitlePlacement.tpl.name
                  : pendingTitlePlacement.uTpl.metadata.name
                      .replace(/\s*\((Title|Motion Graphic|Motion Title|Overlay)\)\s*$/i, '')
                      .trim()
              }
              typeTag={
                pendingTitlePlacement.libraryKind === 'title'
                  ? 'Kho Title'
                  : pendingTitlePlacement.libraryKind === 'motion_studio'
                  ? 'Motion Studio'
                  : pendingTitlePlacement.libraryKind === 'opening_title'
                  ? 'Opening Title'
                  : 'Motion Title'
              }
              previewNode={
                pendingTitlePlacement.libraryKind === 'title' ? (
                  <MiniTitleTemplateCanvas
                    tpl={pendingTitlePlacement.tpl}
                    lineTextsOverride={[video.title.line1, video.title.line2].filter(Boolean)}
                    heightClass="h-full"
                  />
                ) : (
                  <LiveUniversalPreviewCanvas
                    template={pendingTitlePlacement.uTpl}
                    aspectRatio={mapVideoAspectToMotionPreset(video.aspectRatio)}
                  />
                )
              }
              introDuration={durations.introDuration}
              bodyDuration={durations.bodyDuration}
              outroDuration={durations.outroDuration}
              totalDuration={durations.totalDuration}
              sceneSegments={floatingSceneSegments}
              initialStartSec={roundTime(
                video.title.enabled
                  ? video.title.startMode === 'after_intro'
                    ? durations.introDuration + (video.title.offsetSec || 0)
                    : video.title.startTime
                  : placementPlayhead > 0.15 && placementPlayhead < durations.totalDuration - 0.5
                  ? placementPlayhead
                  : durations.introDuration
              )}
              initialDurationSec={roundTime(
                pendingTitlePlacement.libraryKind === 'title'
                  ? video.title.durationSec || 3.5
                  : pendingTitlePlacement.uTpl.composition.durationSec ||
                    video.title.durationSec ||
                    3.5
              )}
              initialAnchorMode={
                video.title.enabled
                  ? video.title.startMode
                  : placementPlayhead > 0.15 && placementPlayhead < durations.introDuration - 0.02
                  ? 'absolute'
                  : 'after_intro'
              }
              allowBeforeOutro
              allowTargetSwitch={video.title.enabled}
              initialTargetMode="replace_primary"
              onLivePreviewTime={onSeekToTime}
              onCancel={() => setPendingTitlePlacement(null)}
              onAccept={handleCommitTitlePlacement}
            />
          );
        })()}

        {/* Floating Interactive Timeline Placement Bar for Overlay */}
        {activeTab === 'overlay' && pendingOverlayPlacement && (() => {
          const placementPlayhead = getPlayheadTime ? getPlayheadTime() : (playheadTime ?? 0);
          return (
            <FloatingTimelinePlacementBar
              kind="overlay"
              itemLabel={
                pendingOverlayPlacement.kind === 'universal'
                  ? pendingOverlayPlacement.uTpl.metadata.name
                      .replace(/\s*\((Title|Motion Graphic|Motion Title|Overlay)\)\s*$/i, '')
                      .trim()
                  : pendingOverlayPlacement.kind === 'static_title'
                  ? pendingOverlayPlacement.tpl.name
                  : pendingOverlayPlacement.opt.label.replace(/\.[^/.]+$/, '')
              }
              typeTag={
                pendingOverlayPlacement.kind === 'universal'
                  ? pendingOverlayPlacement.uTpl.kind === 'motion_graphic'
                    ? 'Motion Graphic'
                    : 'Title động'
                  : pendingOverlayPlacement.kind === 'static_title'
                  ? 'Title tĩnh'
                  : 'Media / MOV / PNG'
              }
              previewNode={
                pendingOverlayPlacement.kind === 'universal' ? (
                  <LiveUniversalPreviewCanvas
                    template={pendingOverlayPlacement.uTpl}
                    aspectRatio={mapVideoAspectToMotionPreset(video.aspectRatio)}
                  />
                ) : pendingOverlayPlacement.kind === 'static_title' ? (
                  <MiniTitleTemplateCanvas
                    tpl={pendingOverlayPlacement.tpl}
                    heightClass="h-full"
                  />
                ) : (
                  <MediaAssetThumb
                    asset={pendingOverlayPlacement.opt.mediaAsset}
                    kind="overlay"
                  />
                )
              }
              introDuration={durations.introDuration}
              bodyDuration={durations.bodyDuration}
              outroDuration={durations.outroDuration}
              totalDuration={durations.totalDuration}
              sceneSegments={floatingSceneSegments}
              initialStartSec={roundTime(
                placementPlayhead > 0.15 && placementPlayhead < durations.totalDuration - 0.5
                  ? placementPlayhead
                  : durations.introDuration
              )}
              initialDurationSec={roundTime(
                pendingOverlayPlacement.kind === 'universal'
                  ? Math.max(
                      0.8,
                      Math.min(
                        durations.bodyDuration || 6,
                        pendingOverlayPlacement.uTpl.composition.durationSec || 4
                      )
                    )
                  : pendingOverlayPlacement.kind === 'static_title'
                  ? Math.max(0.8, Math.min(durations.bodyDuration || 4, 4))
                  : Math.max(
                      1,
                      Math.min(
                        durations.bodyDuration || 5,
                        pendingOverlayPlacement.opt.duration || 5
                      )
                    )
              )}
              initialAnchorMode={
                placementPlayhead > 0.15 && placementPlayhead < durations.introDuration - 0.02
                  ? 'absolute'
                  : 'after_intro'
              }
              allowBeforeOutro
              onLivePreviewTime={onSeekToTime}
              onCancel={() => setPendingOverlayPlacement(null)}
              onAccept={handleCommitOverlayPlacement}
            />
          );
        })()}
      </div>
    </div>
  );
};

export const BatchVideoInspector = React.memo(BatchVideoInspectorInner);
