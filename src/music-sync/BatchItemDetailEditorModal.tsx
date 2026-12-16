import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Crosshair,
  Film,
  Grid,
  Layers,
  Loader2,
  Music,
  Palette,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  Sparkles,
  Type,
  Video,
  X,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../audio-engine/AudioPlaybackEngine';
import { PreviewCanvas } from '../preview/PreviewCanvas';
import {
  LutThumbnailSelector,
  type ColorLutGroupConfig,
} from '../profile-system/ui/LutThumbnailSelector';
import {
  AdjustmentClip,
  AudioClip,
  MediaAsset,
  OverlayBlendMode,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
} from '../types/studio';
import {
  BrandLogoAsset,
  CubeLutAsset,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import { formatTimecode, getProjectDuration } from '../utils/timecode';
import {
  BatchIntroOutroOption,
  BatchLutApplyScope,
  BatchLutOption,
  BatchMusicEndMode,
  BatchMusicOption,
  BatchMusicStartAnchor,
  BatchMusicTimelineMode,
  BatchOverlayEndMode,
  BatchOverlayOption,
  BatchOverlayTimingMode,
  BatchPerVideoLutOverride,
  BatchPerVideoMetaOverride,
  BatchPerVideoMusicOverride,
  BatchPerVideoOverlayOverride,
  BatchPerVideoSlotOverride,
  BatchPerVideoTitleOverride,
  BatchPlanItem,
  BatchRhythmConfig,
  BatchTitleStartMode,
  buildBatchItemInstantPreviewProject,
  compileBatchItemToProject,
  ParsedBatchProfile,
} from './batchRhythmEngine';
import type { MusicAnalysisResult, SourceVideoAnalysis } from './types';

type DetailSectionFilter =
  | 'all'
  | 'general'
  | 'intro_outro'
  | 'music'
  | 'title'
  | 'overlay'
  | 'lut';

const OVERLAY_BLEND_MODES: Array<{ value: OverlayBlendMode; label: string }> = [
  { value: 'source-over', label: 'Alpha (Trong suốt)' },
  { value: 'screen', label: 'Screen (Lọc nền đen)' },
  { value: 'lighten', label: 'Lighten (Sáng nhẹ)' },
  { value: 'overlay', label: 'Overlay (Tương phản)' },
  { value: 'soft-light', label: 'Soft Light (Dịu)' },
  { value: 'multiply', label: 'Multiply (Khử trắng)' },
];

const INSPECTOR_TABS: Array<{ id: DetailSectionFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'general', label: 'Chung & Nhịp' },
  { id: 'intro_outro', label: 'Intro / Outro' },
  { id: 'music', label: 'Nhạc nền' },
  { id: 'title', label: 'Title & Chữ' },
  { id: 'overlay', label: 'Overlay (.MOV)' },
  { id: 'lut', label: 'LUT màu' },
];

interface BatchItemDetailEditorModalProps {
  item: BatchPlanItem;
  allPlanItems?: BatchPlanItem[];
  config: BatchRhythmConfig;
  allParsedProfiles: ParsedBatchProfile[];
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  titleTemplates: TitleDesignTemplate[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  sourceVideoAssets: MediaAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  allAvailableLuts: CubeLutAsset[];
  isRunningBatch: boolean;
  usableVideoCount: number;
  ensureSelectedVideosAnalyzed?: () => Promise<Record<string, SourceVideoAnalysis>>;
  musicAnalysisCache?: Map<string, MusicAnalysisResult>;
  onSelectItemIndex?: (index: number) => void;
  onOpenInMainTimeline?: (item: BatchPlanItem) => void;
  onResetAllForVideo: (videoIndex: number) => void;
  onUploadedCustomLut?: (lut: CubeLutAsset) => void;
  onNotify?: (kind: 'ok' | 'err', text: string) => void;
  onClose: () => void;
  updateVideoMetaOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoMetaOverride> | null
  ) => void;
  updateVideoSlotOverride: (
    kind: 'intro' | 'outro',
    videoIndex: number,
    patch: Partial<BatchPerVideoSlotOverride> | null
  ) => void;
  updateVideoMusicOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoMusicOverride> | null
  ) => void;
  updateVideoTitleOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoTitleOverride> | null
  ) => void;
  updateVideoOverlayOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoOverlayOverride> | null
  ) => void;
  updateVideoLutOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoLutOverride> | null
  ) => void;
}

export const BatchItemDetailEditorModal: React.FC<BatchItemDetailEditorModalProps> = ({
  item,
  allPlanItems = [],
  config,
  allParsedProfiles,
  introPool,
  outroPool,
  musicPool,
  titleTemplates,
  overlayPool,
  lutPool,
  sourceVideoAssets,
  sharedConfig,
  brandLogos,
  allAvailableLuts,
  isRunningBatch,
  usableVideoCount,
  ensureSelectedVideosAnalyzed,
  musicAnalysisCache,
  onSelectItemIndex,
  onOpenInMainTimeline,
  onResetAllForVideo,
  onUploadedCustomLut,
  onNotify,
  onClose,
  updateVideoMetaOverride,
  updateVideoSlotOverride,
  updateVideoMusicOverride,
  updateVideoTitleOverride,
  updateVideoOverlayOverride,
  updateVideoLutOverride,
}) => {
  const [sectionFilter, setSectionFilter] = useState<DetailSectionFilter>('all');
  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [showSafeArea, setShowSafeArea] = useState<boolean>(true);
  const [showGrid, setShowGrid] = useState<boolean>(false);
  const [isCompilingReal, setIsCompilingReal] = useState<boolean>(false);
  const [compiledEntry, setCompiledEntry] = useState<{
    structKey: string;
    project: ProjectState;
  } | null>(null);

  const compileSeqRef = useRef(0);
  const localMusicCacheRef = useRef<Map<string, MusicAnalysisResult>>(
    musicAnalysisCache ?? new Map()
  );
  const scrubberTrackRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);

  const idx = item.index;
  const aspectRatio = item.aspectRatio || config.aspectRatio;

  // Structural signature for deciding when background real-scene recompile is needed
  const structuralKey = useMemo(
    () =>
      [
        item.index,
        item.seedVariant,
        aspectRatio,
        item.profile.profile.id,
        item.introOption?.choiceId ?? 'none',
        item.outroOption?.choiceId ?? 'none',
        item.musicOption?.choiceId ?? 'none',
        item.musicTimelineMode,
        item.musicTimelineStart.toFixed(2),
        item.musicTimelineEnd.toFixed(2),
        item.titleEnabledResolved ? item.titleTemplateId : 'no_title',
        item.titleStartTime?.toFixed(2) ?? 'na',
        item.titleDuration.toFixed(2),
        item.overlayEnabledResolved ? item.overlayOption?.choiceId ?? 'none' : 'no_ov',
        item.overlayStartTime?.toFixed(2) ?? 'na',
        item.overlayDuration.toFixed(2),
        item.lutEnabledResolved ? item.lutOption?.choiceId ?? 'none' : 'no_lut',
        item.lutApplyScope,
        item.lutStartTime.toFixed(2),
        item.lutEndTime.toFixed(2),
        item.muteOriginalAudioResolved ?? config.muteOriginalAudio ? '1' : '0',
        config.selectedSourceIds.join(','),
        config.smartOrder ? '1' : '0',
        config.autoSmartTrimMusic ? '1' : '0',
      ].join('|'),
    [item, aspectRatio, config.muteOriginalAudio, config.selectedSourceIds, config.smartOrder, config.autoSmartTrimMusic]
  );

  // Instant synchronous fallback preview (0ms latency)
  const instantProject = useMemo(
    () =>
      buildBatchItemInstantPreviewProject({
        item,
        config,
        sourceVideos: sourceVideoAssets,
        sharedConfig,
        brandLogos,
        titleTemplates,
        overlayPool,
      }),
    [item, config, sourceVideoAssets, sharedConfig, brandLogos, titleTemplates, overlayPool]
  );

  // Reset playhead when switching between videos inside the modal
  useEffect(() => {
    setIsPlaying(false);
    setPlayheadTime(0);
    setSelectedClipIds([]);
  }, [idx]);

  // Automatic background real-scene compilation (zero manual "Nạp" required)
  const itemRef = useRef(item);
  itemRef.current = item;
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    if (usableVideoCount === 0 || sourceVideoAssets.length === 0) {
      setCompiledEntry(null);
      setIsCompilingReal(false);
      return;
    }

    const reqSeq = ++compileSeqRef.current;
    const isInitialForItem =
      !compiledEntry || !compiledEntry.structKey.startsWith(`${item.index}|`);

    const timer = window.setTimeout(
      () => {
        void (async () => {
          setIsCompilingReal(true);
          try {
            const analyses = ensureSelectedVideosAnalyzed
              ? await ensureSelectedVideosAnalyzed()
              : {};
            if (compileSeqRef.current !== reqSeq) return;

            const compiled = await compileBatchItemToProject({
              item: itemRef.current,
              config: configRef.current,
              sourceVideos: sourceVideoAssets,
              videoAnalyses: analyses,
              sharedConfig,
              brandLogos,
              titleTemplates,
              musicAnalysisCache: musicAnalysisCache ?? localMusicCacheRef.current,
              fps: itemRef.current.fpsOverride || 30,
              overlayPool,
            });
            if (compileSeqRef.current !== reqSeq) return;
            setCompiledEntry({ structKey: structuralKey, project: compiled.project });
          } catch {
            // Instant preview remains active silently if background analysis fails
          } finally {
            if (compileSeqRef.current === reqSeq) {
              setIsCompilingReal(false);
            }
          }
        })();
      },
      isInitialForItem ? 20 : 160
    );

    return () => {
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    structuralKey,
    usableVideoCount,
    sourceVideoAssets,
    sharedConfig,
    brandLogos,
    titleTemplates,
    overlayPool,
  ]);

  // Combine real compiled scenes (when ready) with 0ms live slider/text/LUT/overlay patches
  const previewProject = useMemo<ProjectState>(() => {
    const useCompiled =
      compiledEntry && compiledEntry.structKey === structuralKey
        ? compiledEntry.project
        : null;
    const base = useCompiled ?? instantProject;
    if (!useCompiled) return base;

    const patchedClips = base.clips.map((clip) => {
      if (clip.type === 'text' && clip.id.endsWith('_title')) {
        const tClip = clip as TextClip;
        const lines = [item.titleLine1, item.titleLine2].filter((s) => s.trim().length > 0);
        const nextLt = tClip.lowerThird
          ? {
              ...tClip.lowerThird,
              lines: tClip.lowerThird.lines.map((l, i) => {
                if (i === 0 && item.titleLine1.trim().length > 0) {
                  return { ...l, text: item.titleLine1 };
                }
                if (i === 1 && item.titleLine2.trim().length > 0) {
                  return { ...l, text: item.titleLine2 };
                }
                return l;
              }),
            }
          : undefined;
        return {
          ...tClip,
          x: item.titleX,
          y: item.titleY,
          text: lines.length > 0 ? lines.join('\n') : tClip.text,
          lowerThird: nextLt,
        };
      }
      if (clip.type === 'overlay' && clip.id.includes('_overlay')) {
        const oClip = clip as OverlayClip;
        return {
          ...oClip,
          x: item.overlayX,
          y: item.overlayY,
          scale: item.overlayScale,
          opacity: item.overlayOpacity,
          blendMode: item.overlayBlendMode || 'source-over',
        };
      }
      if (clip.type === 'audio' && clip.id.endsWith('_bgm')) {
        const aClip = clip as AudioClip;
        return {
          ...aClip,
          volume: Math.max(0, Math.min(1, item.musicVolumeResolved ?? 0.85)),
        };
      }
      if (clip.type === 'adjustment' && clip.id.includes('_lut_adj') && item.lutOption) {
        const adj = clip as AdjustmentClip;
        return {
          ...adj,
          lut: {
            lutId: item.lutOption.lut.id,
            enabled: item.lutEnabledResolved,
            intensity: item.lutIntensity,
          },
        };
      }
      if (
        item.lutApplyScope === 'body_only' &&
        clip.type === 'video' &&
        clip.id.includes('_body_v_')
      ) {
        return {
          ...clip,
          lut:
            item.lutEnabledResolved && item.lutOption
              ? {
                  lutId: item.lutOption.lut.id,
                  enabled: true,
                  intensity: item.lutIntensity,
                }
              : undefined,
        };
      }
      return clip;
    });

    const nextGlobalColor =
      item.lutApplyScope === 'all_video'
        ? {
            ...(base.globalColor || {}),
            lut:
              item.lutEnabledResolved && item.lutOption
                ? {
                    lutId: item.lutOption.lut.id,
                    enabled: true,
                    intensity: item.lutIntensity,
                  }
                : undefined,
          }
        : base.globalColor;

    return {
      ...base,
      clips: patchedClips,
      globalColor: nextGlobalColor,
    };
  }, [compiledEntry, structuralKey, instantProject, item]);

  const totalPreviewDuration = useMemo(
    () => Math.max(1, item.totalDuration, getProjectDuration(previewProject.clips)),
    [item.totalDuration, previewProject.clips]
  );

  const previewAudioClips = useMemo(
    () => previewProject.clips.filter((c): c is AudioClip => c.type === 'audio'),
    [previewProject.clips]
  );

  // Keyboard shortcuts: Esc to close, Space to toggle Play/Pause when not typing
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.code === 'Space') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        setIsPlaying((prev) => {
          if (!prev && playheadTime >= totalPreviewDuration - 0.05) {
            setPlayheadTime(0);
          }
          return !prev;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, playheadTime, totalPreviewDuration]);

  // Direct Canvas dragging & scaling sync
  const handleCanvasClipPosition = useCallback(
    (clipId: string, x: number, y: number) => {
      if (clipId.includes('_title')) {
        updateVideoTitleOverride(idx, { x: Math.round(x), y: Math.round(y) });
      } else if (clipId.includes('_overlay')) {
        updateVideoOverlayOverride(idx, { x: Math.round(x), y: Math.round(y) });
      }
    },
    [idx, updateVideoTitleOverride, updateVideoOverlayOverride]
  );

  const handleCanvasClipPatch = useCallback(
    (clipId: string, patch: Partial<TimelineClip>) => {
      if (clipId.includes('_overlay')) {
        const op = patch as Partial<OverlayClip>;
        const next: Partial<BatchPerVideoOverlayOverride> = {};
        if (typeof op.x === 'number') next.x = Math.round(op.x);
        if (typeof op.y === 'number') next.y = Math.round(op.y);
        if (typeof op.scale === 'number') next.scale = Math.round(op.scale);
        if (typeof op.rotation === 'number') next.rotation = Math.round(op.rotation);
        if (Object.keys(next).length > 0) updateVideoOverlayOverride(idx, next);
      } else if (clipId.includes('_title')) {
        const tp = patch as Partial<TextClip>;
        const next: Partial<BatchPerVideoTitleOverride> = {};
        if (typeof tp.x === 'number') next.x = Math.round(tp.x);
        if (typeof tp.y === 'number') next.y = Math.round(tp.y);
        if (Object.keys(next).length > 0) updateVideoTitleOverride(idx, next);
      }
    },
    [idx, updateVideoOverlayOverride, updateVideoTitleOverride]
  );

  // Mini timeline pointer scrubbing
  const seekByPointerClientX = useCallback(
    (clientX: number) => {
      const el = scrubberTrackRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      setIsPlaying(false);
      setPlayheadTime(Number((ratio * totalPreviewDuration).toFixed(2)));
    },
    [totalPreviewDuration]
  );

  const jumpToTarget = useCallback(
    (timeSec: number, selectClipType?: 'title' | 'overlay') => {
      setIsPlaying(false);
      const clamped = Math.max(0, Math.min(totalPreviewDuration - 0.1, timeSec));
      setPlayheadTime(clamped);
      if (selectClipType === 'title') {
        const tClip = previewProject.clips.find(
          (c) => c.type === 'text' && c.id.endsWith('_title')
        );
        setSelectedClipIds(tClip ? [tClip.id] : []);
      } else if (selectClipType === 'overlay') {
        const oClip = previewProject.clips.find(
          (c) => c.type === 'overlay' && c.id.includes('_overlay')
        );
        setSelectedClipIds(oClip ? [oClip.id] : []);
      } else {
        setSelectedClipIds([]);
      }
    },
    [totalPreviewDuration, previewProject.clips]
  );

  const metaOv = config.videoMetaOverridesByIndex?.[idx];
  const musicOv = config.musicOverridesByIndex?.[idx];
  const ovOv = config.overlayOverridesByIndex?.[idx];
  const lutOv = config.lutOverridesByIndex?.[idx];

  const resolvedMusicAnchor: BatchMusicStartAnchor =
    musicOv?.customStartAnchor ?? config.musicCustomStartAnchor ?? 'from_0';
  const resolvedMusicStartSec = musicOv?.startSec ?? config.musicStartSec ?? 0;
  const resolvedMusicEndMode: BatchMusicEndMode =
    musicOv?.endMode ?? config.musicEndMode ?? 'to_end';
  const resolvedMusicEndSec =
    musicOv?.endSec ?? config.musicEndSec ?? item.totalDuration;

  const resolvedLutStartSec = lutOv?.startSec ?? config.lutStartSec ?? 0;
  const resolvedLutEndMode: BatchMusicEndMode =
    lutOv?.endMode ?? config.lutEndMode ?? 'to_end';
  const resolvedLutEndSec =
    lutOv?.endSec ?? config.lutEndSec ?? item.totalDuration;

  const hasAnyOverride = Boolean(
    item.metaHasOverride ||
      item.introHasOverride ||
      item.outroHasOverride ||
      item.musicHasOverride ||
      item.titleHasOverride ||
      item.overlayHasOverride ||
      item.lutHasOverride
  );

  // Adapter config for LutThumbnailSelector visual grid
  const lutSelectorGroupConfig = useMemo<ColorLutGroupConfig>(
    () => ({
      enabled: item.lutEnabledResolved,
      pickMode: 'single',
      sourceScope: config.lutSourceScope,
      choiceId: item.lutOption?.choiceId || lutPool[0]?.choiceId || '',
      allowedLutChoiceIds: item.lutOption ? [item.lutOption.choiceId] : [],
      applyScope:
        item.lutApplyScope === 'all_video'
          ? 'all_video'
          : item.lutApplyScope === 'custom_window'
          ? 'custom_window'
          : 'body_only',
      intensity: item.lutIntensity,
      customStartSec: resolvedLutStartSec,
      customEndMode:
        resolvedLutEndMode === 'custom_end' ? 'duration' : resolvedLutEndMode,
      customEndSec: resolvedLutEndSec,
      adjustments: {
        exposure: config.lutAdjustments?.exposure || 0,
        contrast: config.lutAdjustments?.contrast || 0,
        saturation: config.lutAdjustments?.saturation || 0,
        temperature: config.lutAdjustments?.temperature || 0,
      },
      duotone: item.colorDuotone ?? {
        enabled: false,
        shadowColor: '#0E1A2B',
        highlightColor: '#D4A359',
        intensity: 0.75,
      },
    }),
    [
      item.lutEnabledResolved,
      item.lutOption,
      item.lutApplyScope,
      item.lutIntensity,
      item.colorDuotone,
      config.lutSourceScope,
      lutPool,
      resolvedLutStartSec,
      resolvedLutEndMode,
      resolvedLutEndSec,
      config.lutAdjustments,
    ]
  );

  const showSection = (key: Exclude<DetailSectionFilter, 'all'>) =>
    sectionFilter === 'all' || sectionFilter === key;

  // Prev / Next item navigation in Batch queue
  const currentPosInQueue = useMemo(
    () => allPlanItems.findIndex((p) => p.index === idx),
    [allPlanItems, idx]
  );
  const prevQueueItem =
    currentPosInQueue > 0 ? allPlanItems[currentPosInQueue - 1] : null;
  const nextQueueItem =
    currentPosInQueue >= 0 && currentPosInQueue < allPlanItems.length - 1
      ? allPlanItems[currentPosInQueue + 1]
      : null;

  const pct = (t: number) =>
    `${Math.max(0, Math.min(100, (t / Math.max(0.5, totalPreviewDuration)) * 100)).toFixed(2)}%`;
  const pctWidth = (d: number) =>
    `${Math.max(1.5, Math.min(100, (d / Math.max(0.5, totalPreviewDuration)) * 100)).toFixed(2)}%`;

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/82 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Biên tập Video #${item.index}`}
        className="w-full max-w-[1460px] h-[93vh] rounded-xl bg-[#0E1015] border border-white/[0.12] shadow-2xl flex flex-col overflow-hidden text-xs text-zinc-100"
        onClick={(e) => e.stopPropagation()}
      >
        {/* TOP NLE COMMAND BAR */}
        <header className="h-12 px-4 border-b border-white/[0.08] bg-[#12151C] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {onSelectItemIndex && allPlanItems.length > 1 && (
              <div className="flex items-center border border-white/[0.1] rounded-lg overflow-hidden bg-[#0B0C0E] shrink-0">
                <button
                  type="button"
                  disabled={!prevQueueItem}
                  onClick={() => prevQueueItem && onSelectItemIndex(prevQueueItem.index)}
                  title="Video trước trong Batch"
                  className="w-7 h-7 flex items-center justify-center text-zinc-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="px-2 font-mono-tabular text-[11px] font-semibold text-[#E4B872] border-x border-white/[0.08] whitespace-nowrap">
                  #{item.index} / {allPlanItems.length}
                </span>
                <button
                  type="button"
                  disabled={!nextQueueItem}
                  onClick={() => nextQueueItem && onSelectItemIndex(nextQueueItem.index)}
                  title="Video tiếp theo trong Batch"
                  className="w-7 h-7 flex items-center justify-center text-zinc-300 hover:bg-white/[0.08] hover:text-white disabled:opacity-30 cursor-pointer"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="min-w-0">
              <div className="flex items-center gap-2 min-w-0">
                <h2 className="text-[13px] font-semibold text-white truncate">
                  {item.outputName}
                </h2>
                {hasAnyOverride && (
                  <span className="text-[11px] font-medium text-[#E4B872] whitespace-nowrap shrink-0">
                    · Đã tùy chỉnh riêng
                  </span>
                )}
              </div>
              <div className="text-[11px] text-zinc-400 font-mono-tabular flex items-center gap-1.5 truncate">
                <span className="text-zinc-200 font-sans truncate">
                  {item.profile.profile.name}
                </span>
                <span>·</span>
                <span>{aspectRatio}</span>
                <span>·</span>
                <span>{totalPreviewDuration.toFixed(1)}s</span>
                <span>·</span>
                <span>{item.profile.sceneCount} cảnh</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {hasAnyOverride && (
              <button
                type="button"
                disabled={isRunningBatch}
                onClick={() => onResetAllForVideo(idx)}
                className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-zinc-200 hover:text-rose-200 text-[11px] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Khôi phục mặc định</span>
              </button>
            )}
            {onOpenInMainTimeline && (
              <button
                type="button"
                disabled={isRunningBatch || usableVideoCount === 0}
                onClick={() => {
                  onOpenInMainTimeline(item);
                  onClose();
                }}
                className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 text-black text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Mở Timeline chính</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="Đóng (Esc)"
              className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-zinc-200 hover:text-white inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer whitespace-nowrap"
            >
              <X className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Đóng</span>
            </button>
          </div>
        </header>

        {/* SPLIT WORKSPACE BODY: LEFT MONITOR (43%) | RIGHT INSPECTOR (57%) */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* LEFT PANE: LIVE PREVIEW MONITOR + TRANSPORT + MINI TIMELINE */}
          <aside className="lg:w-[44%] xl:w-[43%] min-h-[300px] lg:min-h-0 bg-[#090B0E] border-b lg:border-b-0 lg:border-r border-white/[0.08] flex flex-col shrink-0 lg:shrink">
            {/* Monitor Sub-header */}
            <div className="h-9 px-3 border-b border-white/[0.06] bg-[#0D1016] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-[10.5px] font-semibold tracking-wider uppercase text-zinc-400 whitespace-nowrap">
                  Preview trực tiếp
                </span>
                <span className="text-[11px] font-mono-tabular text-[#E4B872] whitespace-nowrap">
                  {aspectRatio}
                </span>
                {isCompilingReal && (
                  <span className="inline-flex items-center gap-1 text-[10.5px] text-zinc-400 whitespace-nowrap">
                    <Loader2 className="w-3 h-3 animate-spin text-[#E4B872]" />
                    <span className="hidden xl:inline">Đang khớp cảnh...</span>
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowSafeArea((v) => !v)}
                  title="Bật/tắt khung an toàn (Safe Area)"
                  className={`h-6 px-2 rounded border text-[10.5px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    showSafeArea
                      ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#F5DFB0]'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'
                  }`}
                >
                  <Crosshair className="w-3 h-3" />
                  <span>Safe</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowGrid((v) => !v)}
                  title="Bật/tắt lưới căn chỉnh"
                  className={`h-6 px-2 rounded border text-[10.5px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    showGrid
                      ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#F5DFB0]'
                      : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-white'
                  }`}
                >
                  <Grid className="w-3 h-3" />
                  <span>Lưới</span>
                </button>
              </div>
            </div>

            {/* Live Canvas Viewport */}
            <div className="flex-1 min-h-0 flex flex-col bg-[#060709] relative">
              <PreviewCanvas
                clips={previewProject.clips}
                media={previewProject.media}
                tracks={previewProject.tracks}
                globalColor={previewProject.globalColor}
                luts={allAvailableLuts}
                aspectRatio={aspectRatio}
                playheadTime={playheadTime}
                totalDuration={totalPreviewDuration}
                isPlaying={isPlaying}
                selectedClipIds={selectedClipIds}
                hideHeader={true}
                ultraCompactBar={true}
                lockAspectRatio={true}
                showSafeArea={showSafeArea}
                showAlignmentGrid={showGrid}
                onSetPlayheadTime={setPlayheadTime}
                onSetIsPlaying={setIsPlaying}
                onSetAspectRatio={() => {}}
                onSelectClip={(id) => setSelectedClipIds(id ? [id] : [])}
                onUpdateClipPosition={(clipId, x, y) => handleCanvasClipPosition(clipId, x, y)}
                onUpdateClipPatch={(clipId, patch) => handleCanvasClipPatch(clipId, patch)}
              />
              <AudioPlaybackEngine
                audioClips={previewAudioClips}
                media={previewProject.media}
                tracks={previewProject.tracks}
                playheadTime={playheadTime}
                isPlaying={isPlaying}
              />
            </div>

            {/* DaVinci-style Transport + Quick Component Jump Strip */}
            <div className="px-3 py-2 border-t border-white/[0.08] bg-[#11141B] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setIsPlaying(false);
                    setPlayheadTime(0);
                  }}
                  title="Về đầu (00:00)"
                  className="w-7 h-7 rounded bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 flex items-center justify-center cursor-pointer"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isPlaying && playheadTime >= totalPreviewDuration - 0.05) {
                      setPlayheadTime(0);
                    }
                    setIsPlaying((p) => !p);
                  }}
                  title={isPlaying ? 'Tạm dừng (Space)' : 'Phát thử (Space)'}
                  className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current" />
                  )}
                  <span>{isPlaying ? 'Dừng' : 'Phát'}</span>
                </button>
                <span className="font-mono-tabular text-[11px] pl-1 text-zinc-300 whitespace-nowrap">
                  <span className="text-[#E4B872]">{formatTimecode(playheadTime)}</span>
                  <span className="text-zinc-500"> / {formatTimecode(totalPreviewDuration)}</span>
                </span>
              </div>

              <div className="flex items-center gap-1 overflow-x-auto">
                <span className="text-[10px] text-zinc-500 mr-0.5 whitespace-nowrap">Nhảy tới:</span>
                {item.introDuration > 0 && (
                  <button
                    type="button"
                    onClick={() => jumpToTarget(0.15)}
                    className="h-6 px-2 rounded bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/30 text-sky-200 text-[10.5px] cursor-pointer whitespace-nowrap"
                  >
                    Intro
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => jumpToTarget(item.introDuration + 0.25)}
                  className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 text-[10.5px] cursor-pointer whitespace-nowrap"
                >
                  Thân
                </button>
                {item.titleEnabledResolved && item.titleStartTime !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      jumpToTarget((item.titleStartTime ?? 0) + 0.25, 'title');
                      setSectionFilter('title');
                    }}
                    className="h-6 px-2 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/30 border border-[#D4A359]/40 text-[#F5DFB0] text-[10.5px] cursor-pointer whitespace-nowrap"
                  >
                    Title
                  </button>
                )}
                {item.overlayEnabledResolved && item.overlayStartTime !== null && (
                  <button
                    type="button"
                    onClick={() => {
                      jumpToTarget((item.overlayStartTime ?? 0) + 0.25, 'overlay');
                      setSectionFilter('overlay');
                    }}
                    className="h-6 px-2 rounded bg-purple-500/18 hover:bg-purple-500/30 border border-purple-500/35 text-purple-200 text-[10.5px] cursor-pointer whitespace-nowrap"
                  >
                    Overlay
                  </button>
                )}
                {item.lutEnabledResolved && item.lutOption && (
                  <button
                    type="button"
                    onClick={() => {
                      jumpToTarget(Math.max(0.2, item.lutStartTime + 0.2));
                      setSectionFilter('lut');
                    }}
                    className="h-6 px-2 rounded bg-rose-500/18 hover:bg-rose-500/30 border border-rose-500/35 text-rose-200 text-[10.5px] cursor-pointer whitespace-nowrap"
                  >
                    LUT
                  </button>
                )}
                {item.outroDuration > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      jumpToTarget(Math.max(0, totalPreviewDuration - item.outroDuration + 0.2))
                    }
                    className="h-6 px-2 rounded bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-200 text-[10.5px] cursor-pointer whitespace-nowrap"
                  >
                    Outro
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Multi-Track Mini Scrubber Timeline */}
            <div className="px-3 py-2 border-t border-white/[0.06] bg-[#0B0D11] shrink-0">
              <div
                ref={scrubberTrackRef}
                onPointerDown={(e) => {
                  isScrubbingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  seekByPointerClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (isScrubbingRef.current) seekByPointerClientX(e.clientX);
                }}
                onPointerUp={(e) => {
                  if (isScrubbingRef.current) {
                    isScrubbingRef.current = false;
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                onPointerCancel={() => {
                  isScrubbingRef.current = false;
                }}
                title="Bấm hoặc kéo để tua nhanh trên các lớp Video / Title / Overlay / LUT / Nhạc"
                className="relative space-y-1 py-1 select-none cursor-ew-resize"
              >
                {/* V1: Intro / Body / Outro */}
                <div className="relative h-4 rounded bg-[#14171F] overflow-hidden flex items-stretch divide-x divide-black/60 font-mono-tabular text-[9.5px]">
                  {item.introDuration > 0 && (
                    <div
                      style={{ width: pctWidth(item.introDuration) }}
                      className="bg-sky-500/25 px-1.5 flex items-center text-sky-200 truncate"
                    >
                      Intro
                    </div>
                  )}
                  <div
                    style={{ width: pctWidth(item.bodyDuration) }}
                    className="bg-[#D4A359]/22 px-1.5 flex items-center justify-between text-[#F5DFB0] truncate flex-1"
                  >
                    <span className="truncate">
                      Thân ({item.profile.sceneCount} cảnh)
                    </span>
                    <span className="text-[#E4B872]/80 ml-1 shrink-0">
                      {item.bodyDuration.toFixed(1)}s
                    </span>
                  </div>
                  {item.outroDuration > 0 && (
                    <div
                      style={{ width: pctWidth(item.outroDuration) }}
                      className="bg-emerald-500/25 px-1.5 flex items-center text-emerald-200 truncate"
                    >
                      Outro
                    </div>
                  )}
                </div>

                {/* T & OV: Title & Overlay spans */}
                <div className="relative h-3 rounded bg-[#11131A] overflow-hidden">
                  {item.titleEnabledResolved && item.titleStartTime !== null && (
                    <div
                      style={{
                        left: pct(item.titleStartTime),
                        width: pctWidth(item.titleDuration),
                      }}
                      className="absolute top-0 bottom-0 rounded-sm bg-[#D4A359]/45 border border-[#D4A359]/70 px-1 text-[8.5px] leading-3 text-[#FFF4DC] truncate"
                    >
                      Title
                    </div>
                  )}
                  {item.overlayEnabledResolved && item.overlayStartTime !== null && (
                    <div
                      style={{
                        left: pct(item.overlayStartTime),
                        width: pctWidth(item.overlayDuration),
                      }}
                      className="absolute top-0 bottom-0 rounded-sm bg-purple-500/35 border border-purple-400/60 px-1 text-[8.5px] leading-3 text-purple-100 truncate"
                    >
                      Overlay
                    </div>
                  )}
                </div>

                {/* FX & A1: LUT + Music spans */}
                <div className="relative h-3 rounded bg-[#11131A] overflow-hidden">
                  {item.lutEnabledResolved && item.lutOption && (
                    <div
                      style={{
                        left: pct(item.lutStartTime),
                        width: pctWidth(Math.max(0.4, item.lutEndTime - item.lutStartTime)),
                      }}
                      className="absolute top-0 bottom-0 rounded-sm bg-rose-500/30 border border-rose-400/50 px-1 text-[8.5px] leading-3 text-rose-100 truncate"
                    >
                      LUT
                    </div>
                  )}
                  {item.musicOption && (
                    <div
                      style={{
                        left: pct(item.musicTimelineStart),
                        width: pctWidth(
                          Math.max(0.4, item.musicTimelineEnd - item.musicTimelineStart)
                        ),
                      }}
                      className="absolute top-0 bottom-0 rounded-sm bg-teal-500/25 border border-teal-400/50 px-1 text-[8.5px] leading-3 text-teal-100 truncate"
                    >
                      Nhạc
                    </div>
                  )}
                </div>

                {/* Playhead Needle */}
                <div
                  style={{ left: pct(playheadTime) }}
                  className="pointer-events-none absolute top-0 bottom-0 w-[2px] -ml-[1px] bg-[#D4A359] shadow-[0_0_8px_rgba(212,163,89,0.85)]"
                >
                  <div className="w-2.5 h-2.5 -ml-[4px] -mt-0.5 rotate-45 bg-[#D4A359] rounded-[1px]" />
                </div>
              </div>
            </div>
          </aside>

          {/* RIGHT PANE: DAVINCI / FCP INSPECTOR */}
          <main className="flex-1 min-w-0 min-h-0 flex flex-col bg-[#10131A]">
            {/* Inspector Tab Navigation Bar */}
            <nav className="px-4 border-b border-white/[0.08] bg-[#141720] flex items-center gap-1 overflow-x-auto shrink-0">
              {INSPECTOR_TABS.map((tab) => {
                const active = sectionFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSectionFilter(tab.id)}
                    className={`h-10 px-3 text-[11.5px] font-medium border-b-2 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'border-[#D4A359] text-[#F5DFB0] font-semibold bg-white/[0.03]'
                        : 'border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.02]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </nav>

            {/* Scrollable Inspector Controls */}
            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3.5">
              {/* 1. CHUNG & NHỊP CẮT */}
              {showSection('general') && (
                <section className="p-3.5 rounded-xl bg-[#151922] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <Film className="w-4 h-4 text-[#E4B872]" />
                      <h3 className="font-semibold text-white">Chung &amp; Nhịp cắt</h3>
                    </div>
                    {item.metaHasOverride && (
                      <button
                        type="button"
                        disabled={isRunningBatch}
                        onClick={() => updateVideoMetaOverride(idx, null)}
                        className="text-[11px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        Đặt lại mặc định
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Tên file đầu ra (MP4)
                      </label>
                      <input
                        type="text"
                        disabled={isRunningBatch}
                        value={metaOv?.outputName ?? item.outputName}
                        onChange={(e) =>
                          updateVideoMetaOverride(idx, { outputName: e.target.value })
                        }
                        placeholder={`${config.batchNamePrefix || 'ThienLinh_Batch'}_${String(idx).padStart(2, '0')}`}
                        className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Profile nhịp cắt riêng cho video #{idx}
                      </label>
                      <select
                        disabled={isRunningBatch || Boolean(item.variantId)}
                        value={metaOv?.profileId ?? item.profile.profile.id}
                        onChange={(e) =>
                          updateVideoMetaOverride(idx, { profileId: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-50"
                      >
                        {allParsedProfiles.map((p) => (
                          <option key={p.profile.id} value={p.profile.id}>
                            {p.profile.name} ({p.sceneCount} cảnh · {p.totalDuration}s)
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="text-[11px] text-zinc-400 font-mono-tabular">
                      Chuỗi nhịp:{' '}
                      <span className="text-zinc-200">
                        {item.profile.parsed.effectiveDurations.join('s → ')}s
                      </span>
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={isRunningBatch}
                        checked={item.muteOriginalAudioResolved ?? config.muteOriginalAudio}
                        onChange={(e) =>
                          updateVideoMetaOverride(idx, {
                            muteOriginalAudio: e.target.checked,
                          })
                        }
                        className="w-4 h-4 accent-[#D4A359] cursor-pointer"
                      />
                      <span className="text-[11px] text-zinc-300">
                        Tắt âm thanh gốc của video nguồn
                      </span>
                    </label>
                  </div>
                </section>
              )}

              {/* 2. INTRO & OUTRO */}
              {showSection('intro_outro') && (
                <section className="p-3.5 rounded-xl bg-[#151922] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <Video className="w-4 h-4 text-sky-400" />
                      <h3 className="font-semibold text-white">Intro &amp; Outro</h3>
                    </div>
                    {(item.introHasOverride || item.outroHasOverride) && (
                      <button
                        type="button"
                        disabled={isRunningBatch}
                        onClick={() => {
                          updateVideoSlotOverride('intro', idx, null);
                          updateVideoSlotOverride('outro', idx, null);
                        }}
                        className="text-[11px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                      >
                        Đặt lại mặc định
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {(() => {
                      const introMeta = item.introResolvedMeta;
                      const isCreativeIntro =
                        Boolean(introMeta?.enabled) &&
                        (introMeta?.sourceMode === 'title_template' ||
                          introMeta?.sourceMode === 'motion_title' ||
                          introMeta?.sourceMode === 'hybrid');
                      const introIsActive = Boolean(item.introOption) || isCreativeIntro;
                      const introCanToggle = introPool.length > 0 || isCreativeIntro;
                      return (
                        <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.07] space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-medium text-sky-200 font-mono-tabular">
                              Intro {introIsActive ? `(${item.introDuration.toFixed(1)}s)` : ''}
                            </span>
                            <button
                              type="button"
                              disabled={isRunningBatch || !introCanToggle}
                              onClick={() =>
                                updateVideoSlotOverride('intro', idx, {
                                  enabled: !introIsActive,
                                })
                              }
                              className={`h-6 px-2.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                                introIsActive
                                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                                  : 'bg-white/[0.06] text-zinc-400'
                              }`}
                            >
                              {introIsActive ? 'Đang bật' : 'Đang tắt'}
                            </button>
                          </div>
                          {isCreativeIntro && introMeta ? (
                            <div className="px-2.5 py-2 rounded bg-[#14171F] border border-[#D4A359]/30 space-y-0.5">
                              <div className="text-[11px] font-medium text-[#E4B872] truncate">
                                {introMeta.label}
                              </div>
                              <div className="text-[10px] text-zinc-400 truncate">
                                Creative Intro từ {introMeta.sourceTag === 'variant' ? 'Variant' : 'Profile'}
                                {introMeta.headlineText ? ` · "${introMeta.headlineText}"` : ''}
                              </div>
                            </div>
                          ) : (
                            <select
                              disabled={isRunningBatch || !item.introOption}
                              value={item.introOption?.choiceId || ''}
                              onChange={(e) =>
                                updateVideoSlotOverride('intro', idx, {
                                  enabled: true,
                                  choiceId: e.target.value,
                                })
                              }
                              className="w-full h-8 px-2 rounded bg-[#14171F] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                            >
                              {introPool.map((o) => (
                                <option key={o.choiceId} value={o.choiceId}>
                                  {o.label} ({o.duration.toFixed(1)}s)
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })()}

                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.07] space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-emerald-200 font-mono-tabular">
                          Outro {item.outroOption ? `(${item.outroDuration.toFixed(1)}s)` : ''}
                        </span>
                        <button
                          type="button"
                          disabled={isRunningBatch || outroPool.length === 0}
                          onClick={() =>
                            updateVideoSlotOverride('outro', idx, {
                              enabled: !item.outroOption,
                            })
                          }
                          className={`h-6 px-2.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                            item.outroOption
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                              : 'bg-white/[0.06] text-zinc-400'
                          }`}
                        >
                          {item.outroOption ? 'Đang bật' : 'Đang tắt'}
                        </button>
                      </div>
                      <select
                        disabled={isRunningBatch || !item.outroOption}
                        value={item.outroOption?.choiceId || ''}
                        onChange={(e) =>
                          updateVideoSlotOverride('outro', idx, {
                            enabled: true,
                            choiceId: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2 rounded bg-[#14171F] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        {outroPool.map((o) => (
                          <option key={o.choiceId} value={o.choiceId}>
                            {o.label} ({o.duration.toFixed(1)}s)
                          </option>
                        ))}
                      </select>
                      {item.outroResolvedMeta?.ctaText && (
                        <div className="text-[10px] text-zinc-400 truncate">
                          CTA: {item.outroResolvedMeta.ctaText}
                        </div>
                      )}
                    </div>
                  </div>
                </section>
              )}

              {/* 3. NHẠC NỀN */}
              {showSection('music') && (
                <section className="p-3.5 rounded-xl bg-[#151922] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <Music className="w-4 h-4 text-amber-300" />
                      <h3 className="font-semibold text-white">Nhạc nền</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.musicHasOverride && (
                        <button
                          type="button"
                          disabled={isRunningBatch}
                          onClick={() => updateVideoMusicOverride(idx, null)}
                          className="text-[11px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Đặt lại
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isRunningBatch || musicPool.length === 0}
                        onClick={() =>
                          updateVideoMusicOverride(idx, { enabled: !item.musicOption })
                        }
                        className={`h-6 px-2.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                          item.musicOption
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {item.musicOption ? 'Đang bật' : 'Đang tắt'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 items-end">
                    <div className="md:col-span-1">
                      <label className="block text-[11px] text-zinc-400 mb-1">Bài nhạc</label>
                      <select
                        disabled={isRunningBatch || !item.musicOption || musicPool.length === 0}
                        value={item.musicOption?.choiceId || ''}
                        onChange={(e) =>
                          updateVideoMusicOverride(idx, {
                            enabled: true,
                            choiceId: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        {musicPool.map((m) => (
                          <option key={m.choiceId} value={m.choiceId}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Phạm vi phát nhạc
                      </label>
                      <select
                        disabled={isRunningBatch || !item.musicOption}
                        value={item.musicTimelineMode}
                        onChange={(e) =>
                          updateVideoMusicOverride(idx, {
                            timelineMode: e.target.value as BatchMusicTimelineMode,
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        <option value="full_video">Toàn bộ video</option>
                        <option value="body_only">Chỉ phần thân</option>
                        <option value="custom">Tùy chỉnh mốc thời gian</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Âm lượng</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.musicVolumeResolved * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        disabled={isRunningBatch || !item.musicOption}
                        value={item.musicVolumeResolved}
                        onChange={(e) =>
                          updateVideoMusicOverride(idx, {
                            volume: Number(e.target.value),
                          })
                        }
                        className="w-full h-8 accent-[#D4A359]"
                      />
                    </div>
                  </div>

                  {item.musicTimelineMode === 'custom' && (
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] grid grid-cols-2 md:grid-cols-4 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Mốc bắt đầu</label>
                        <select
                          disabled={isRunningBatch || !item.musicOption}
                          value={resolvedMusicAnchor}
                          onChange={(e) =>
                            updateVideoMusicOverride(idx, {
                              customStartAnchor: e.target.value as BatchMusicStartAnchor,
                            })
                          }
                          className="w-full h-7 px-1.5 rounded bg-[#14171F] border border-white/[0.1] text-[11px]"
                        >
                          <option value="from_0">Từ 0s+</option>
                          <option value="after_intro">Sau Intro+</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Trễ bắt đầu (s)</label>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          disabled={isRunningBatch || !item.musicOption}
                          value={resolvedMusicStartSec}
                          onChange={(e) =>
                            updateVideoMusicOverride(idx, {
                              startSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Kết thúc</label>
                        <select
                          disabled={isRunningBatch || !item.musicOption}
                          value={resolvedMusicEndMode}
                          onChange={(e) =>
                            updateVideoMusicOverride(idx, {
                              endMode: e.target.value as BatchMusicEndMode,
                            })
                          }
                          className="w-full h-7 px-1.5 rounded bg-[#14171F] border border-white/[0.1] text-[11px]"
                        >
                          <option value="to_end">Đến hết video</option>
                          <option value="before_outro">Trước Outro</option>
                          <option value="custom_end">Mốc giây cụ thể</option>
                        </select>
                      </div>
                      {resolvedMusicEndMode === 'custom_end' && (
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">Dừng (s)</label>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            disabled={isRunningBatch || !item.musicOption}
                            value={resolvedMusicEndSec}
                            onChange={(e) =>
                              updateVideoMusicOverride(idx, {
                                endSec: Math.max(0.5, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] font-mono-tabular"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {item.musicOption && (
                    <div className="flex items-center gap-1.5 text-[10.5px] text-zinc-400 font-mono-tabular">
                      <Clock className="w-3 h-3 text-[#E4B872]" />
                      <span>
                        Khoảng phát: {item.musicTimelineStart.toFixed(1)}s →{' '}
                        {item.musicTimelineEnd.toFixed(1)}s
                      </span>
                    </div>
                  )}
                </section>
              )}

              {/* 4. TITLE & CHỮ */}
              {showSection('title') && (
                <section className="p-3.5 rounded-xl bg-[#151922] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <Type className="w-4 h-4 text-[#E4B872]" />
                      <h3 className="font-semibold text-white">Title &amp; Chữ</h3>
                      <span className="hidden sm:inline text-[10.5px] text-zinc-400">
                        · Kéo trực tiếp chữ trên khung Preview
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.titleEnabledResolved && item.titleStartTime !== null && (
                        <button
                          type="button"
                          onClick={() => jumpToTarget((item.titleStartTime ?? 0) + 0.25, 'title')}
                          className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 cursor-pointer whitespace-nowrap"
                        >
                          Xem mốc Title
                        </button>
                      )}
                      {item.titleHasOverride && (
                        <button
                          type="button"
                          disabled={isRunningBatch}
                          onClick={() => updateVideoTitleOverride(idx, null)}
                          className="text-[11px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Đặt lại
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isRunningBatch}
                        onClick={() =>
                          updateVideoTitleOverride(idx, {
                            enabled: !item.titleEnabledResolved,
                          })
                        }
                        className={`h-6 px-2.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                          item.titleEnabledResolved
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {item.titleEnabledResolved ? 'Đang bật' : 'Đang tắt'}
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Mẫu Title</label>
                      <select
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleTemplateId}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, { templateId: e.target.value })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        {titleTemplates.map((tpl) => (
                          <option key={tpl.id} value={tpl.id}>
                            {tpl.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Dòng 1 (Chính)
                      </label>
                      <input
                        type="text"
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleLine1}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, { line1: e.target.value })
                        }
                        placeholder="Nhập tiêu đề chính..."
                        className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white disabled:opacity-45"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Dòng 2 (Phụ)</label>
                      <input
                        type="text"
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleLine2}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, { line2: e.target.value })
                        }
                        placeholder="Nhập dòng phụ..."
                        className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-200 disabled:opacity-45"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 md:grid-cols-5 gap-2 items-end">
                    <div>
                      <label className="block text-[10.5px] text-zinc-400 mb-1">
                        Mốc xuất hiện
                      </label>
                      <select
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleStartMode}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, {
                            startMode: e.target.value as BatchTitleStartMode,
                          })
                        }
                        className="w-full h-8 px-1.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-200 disabled:opacity-45"
                      >
                        <option value="after_intro">Sau Intro+</option>
                        <option value="absolute">Từ 0s+</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-zinc-400 mb-1">Trễ (s)</label>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleOffsetSec}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, {
                            offsetSec: Math.max(0, Number(e.target.value) || 0),
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
                      />
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-zinc-400 mb-1">
                        Thời lượng (s)
                      </label>
                      <input
                        type="number"
                        min={0.5}
                        max={30}
                        step={0.5}
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleDuration}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, {
                            durationSec: Math.max(0.5, Number(e.target.value) || 3),
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-zinc-400 mb-1">
                        <span>Vị trí X</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.titleX)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleX}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, { x: Number(e.target.value) })
                        }
                        className="w-full h-8 accent-[#D4A359]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-zinc-400 mb-1">
                        <span>Vị trí Y</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.titleY)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        disabled={isRunningBatch || !item.titleEnabledResolved}
                        value={item.titleY}
                        onChange={(e) =>
                          updateVideoTitleOverride(idx, { y: Number(e.target.value) })
                        }
                        className="w-full h-8 accent-[#D4A359]"
                      />
                    </div>
                  </div>
                </section>
              )}

              {/* 5. OVERLAY (.MOV / PNG) */}
              {showSection('overlay') && (
                <section className="p-3.5 rounded-xl bg-[#151922] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-purple-300" />
                      <h3 className="font-semibold text-white">Overlay (.MOV / PNG)</h3>
                      <span className="hidden sm:inline text-[10.5px] text-zinc-400">
                        · Kéo hoặc thu phóng ngay trên Preview
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      {item.overlayEnabledResolved && item.overlayStartTime !== null && (
                        <button
                          type="button"
                          onClick={() =>
                            jumpToTarget((item.overlayStartTime ?? 0) + 0.25, 'overlay')
                          }
                          className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 cursor-pointer whitespace-nowrap"
                        >
                          Xem Overlay
                        </button>
                      )}
                      {item.overlayHasOverride && (
                        <button
                          type="button"
                          disabled={isRunningBatch}
                          onClick={() => updateVideoOverlayOverride(idx, null)}
                          className="text-[11px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Đặt lại
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={
                          isRunningBatch ||
                          (overlayPool.length === 0 &&
                            !(item.overlayResolvedMeta?.items?.length))
                        }
                        onClick={() =>
                          updateVideoOverlayOverride(idx, {
                            enabled: !item.overlayEnabledResolved,
                          })
                        }
                        className={`h-6 px-2.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                          item.overlayEnabledResolved
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {item.overlayEnabledResolved ? 'Đang bật' : 'Đang tắt'}
                      </button>
                    </div>
                  </div>

                  {item.overlayResolvedMeta && item.overlayResolvedMeta.items.length > 0 && (
                    <div className="p-2 rounded-lg bg-[#0B0C0E] border border-[#D4A359]/25 space-y-1">
                      <div className="text-[10.5px] font-medium text-[#E4B872]">
                        Lớp Overlay từ Profile ({item.overlayResolvedMeta.items.length})
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {item.overlayResolvedMeta.items.map((layer) => (
                          <span
                            key={layer.id}
                            className="px-2 py-0.5 rounded bg-[#14171F] border border-white/[0.08] text-[10px] text-zinc-200 font-mono-tabular"
                          >
                            {layer.label} ({Math.round(layer.scale)}%)
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">Tệp Overlay</label>
                      <select
                        disabled={
                          isRunningBatch || !item.overlayEnabledResolved || overlayPool.length === 0
                        }
                        value={item.overlayOption?.choiceId || ''}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, {
                            enabled: true,
                            choiceId: e.target.value,
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        {overlayPool.map((ov) => (
                          <option key={ov.choiceId} value={ov.choiceId}>
                            {ov.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Thời điểm hiển thị
                      </label>
                      <select
                        disabled={isRunningBatch || !item.overlayEnabledResolved}
                        value={item.overlayTimingMode}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, {
                            timingMode: e.target.value as BatchOverlayTimingMode,
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        <option value="whole_video">Toàn bộ video</option>
                        <option value="body_only">Chỉ phần thân</option>
                        <option value="after_intro">Sau Intro + trễ</option>
                        <option value="absolute">Từ 0s + trễ</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Chế độ hòa trộn
                      </label>
                      <select
                        disabled={isRunningBatch || !item.overlayEnabledResolved}
                        value={item.overlayBlendMode}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, {
                            blendMode: e.target.value as OverlayBlendMode,
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        {OVERLAY_BLEND_MODES.map((bm) => (
                          <option key={bm.value} value={bm.value}>
                            {bm.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {(item.overlayTimingMode === 'after_intro' ||
                    item.overlayTimingMode === 'absolute') && (
                    <div className="grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Trễ (s)</label>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          disabled={isRunningBatch || !item.overlayEnabledResolved}
                          value={item.overlayOffsetSec}
                          onChange={(e) =>
                            updateVideoOverlayOverride(idx, {
                              offsetSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Kết thúc</label>
                        <select
                          disabled={isRunningBatch || !item.overlayEnabledResolved}
                          value={item.overlayEndMode}
                          onChange={(e) =>
                            updateVideoOverlayOverride(idx, {
                              endMode: e.target.value as BatchOverlayEndMode,
                            })
                          }
                          className="w-full h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1]"
                        >
                          <option value="to_end">Đến cuối</option>
                          <option value="before_outro">Trước Outro</option>
                          <option value="duration">Theo thời lượng</option>
                        </select>
                      </div>
                      {item.overlayEndMode === 'duration' && (
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">Độ dài (s)</label>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            disabled={isRunningBatch || !item.overlayEnabledResolved}
                            value={ovOv?.durationSec ?? config.overlayDurationSec ?? 5}
                            onChange={(e) =>
                              updateVideoOverlayOverride(idx, {
                                durationSec: Math.max(0.5, Number(e.target.value) || 5),
                              })
                            }
                            className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <div className="flex justify-between text-[10.5px] text-zinc-400 mb-0.5">
                        <span>Độ mờ</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.overlayOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        disabled={isRunningBatch || !item.overlayEnabledResolved}
                        value={item.overlayOpacity}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, { opacity: Number(e.target.value) })
                        }
                        className="w-full accent-[#D4A359]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-zinc-400 mb-0.5">
                        <span>Tỉ lệ</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.overlayScale)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={160}
                        disabled={isRunningBatch || !item.overlayEnabledResolved}
                        value={item.overlayScale}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, { scale: Number(e.target.value) })
                        }
                        className="w-full accent-[#D4A359]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-zinc-400 mb-0.5">
                        <span>Vị trí X</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.overlayX)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        disabled={isRunningBatch || !item.overlayEnabledResolved}
                        value={item.overlayX}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, { x: Number(e.target.value) })
                        }
                        className="w-full accent-[#D4A359]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10.5px] text-zinc-400 mb-0.5">
                        <span>Vị trí Y</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.overlayY)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        disabled={isRunningBatch || !item.overlayEnabledResolved}
                        value={item.overlayY}
                        onChange={(e) =>
                          updateVideoOverlayOverride(idx, { y: Number(e.target.value) })
                        }
                        className="w-full accent-[#D4A359]"
                      />
                    </div>
                  </div>
                </section>
              )}

              {/* 6. LUT MÀU (TRỰC QUAN BẰNG THUMBNAIL) */}
              {showSection('lut') && (
                <section className="p-3.5 rounded-xl bg-[#151922] border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
                    <div className="flex items-center gap-2">
                      <Palette className="w-4 h-4 text-rose-300" />
                      <h3 className="font-semibold text-white">LUT màu (.cube)</h3>
                      {item.lutEnabledResolved && item.lutOption && (
                        <span className="text-[10.5px] text-zinc-400 font-mono-tabular">
                          · {item.lutStartTime.toFixed(1)}s → {item.lutEndTime.toFixed(1)}s
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      {item.lutHasOverride && (
                        <button
                          type="button"
                          disabled={isRunningBatch}
                          onClick={() => updateVideoLutOverride(idx, null)}
                          className="text-[11px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                        >
                          Đặt lại
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isRunningBatch || lutPool.length === 0}
                        onClick={() =>
                          updateVideoLutOverride(idx, { enabled: !item.lutEnabledResolved })
                        }
                        className={`h-6 px-2.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                          item.lutEnabledResolved
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/35'
                            : 'bg-white/[0.06] text-zinc-400'
                        }`}
                      >
                        {item.lutEnabledResolved ? 'Đang bật' : 'Đang tắt'}
                      </button>
                    </div>
                  </div>

                  <LutThumbnailSelector
                    lutPool={lutPool}
                    colorLut={lutSelectorGroupConfig}
                    sourceVideos={sourceVideoAssets}
                    disabled={isRunningBatch || lutPool.length === 0}
                    onSelectChoice={(choiceId) =>
                      updateVideoLutOverride(idx, { enabled: true, choiceId })
                    }
                    onUploadedCustomLut={onUploadedCustomLut}
                    onNotify={onNotify}
                  />

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] text-zinc-400 mb-1">
                        Phạm vi áp màu
                      </label>
                      <select
                        disabled={isRunningBatch || !item.lutEnabledResolved}
                        value={item.lutApplyScope}
                        onChange={(e) =>
                          updateVideoLutOverride(idx, {
                            applyScope: e.target.value as BatchLutApplyScope,
                          })
                        }
                        className="w-full h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-zinc-100 disabled:opacity-45"
                      >
                        <option value="body_only">Chỉ phần thân</option>
                        <option value="all_video">Toàn bộ video</option>
                        <option value="custom_window">Khoảng thời gian riêng</option>
                      </select>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-zinc-400 mb-1">
                        <span>Cường độ LUT</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {Math.round(item.lutIntensity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        disabled={isRunningBatch || !item.lutEnabledResolved}
                        value={item.lutIntensity}
                        onChange={(e) =>
                          updateVideoLutOverride(idx, {
                            intensity: Number(e.target.value),
                          })
                        }
                        className="w-full h-8 accent-[#D4A359]"
                      />
                    </div>
                  </div>

                  {item.lutApplyScope === 'custom_window' && (
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] grid grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Bắt đầu (s)</label>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          disabled={isRunningBatch || !item.lutEnabledResolved}
                          value={resolvedLutStartSec}
                          onChange={(e) =>
                            updateVideoLutOverride(idx, {
                              startSec: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] font-mono-tabular"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-400 mb-1">Kết thúc</label>
                        <select
                          disabled={isRunningBatch || !item.lutEnabledResolved}
                          value={resolvedLutEndMode}
                          onChange={(e) =>
                            updateVideoLutOverride(idx, {
                              endMode: e.target.value as BatchMusicEndMode,
                            })
                          }
                          className="w-full h-7 px-1.5 rounded bg-[#14171F] border border-white/[0.1]"
                        >
                          <option value="to_end">Đến cuối</option>
                          <option value="before_outro">Trước Outro</option>
                          <option value="custom_end">Mốc giây</option>
                        </select>
                      </div>
                      {resolvedLutEndMode === 'custom_end' && (
                        <div>
                          <label className="block text-[10px] text-zinc-400 mb-1">Dừng (s)</label>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            disabled={isRunningBatch || !item.lutEnabledResolved}
                            value={resolvedLutEndSec}
                            onChange={(e) =>
                              updateVideoLutOverride(idx, {
                                endSec: Math.max(0.5, Number(e.target.value) || 1),
                              })
                            }
                            className="w-full h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] font-mono-tabular"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}
            </div>
          </main>
        </div>
      </div>
    </div>
  );
};
