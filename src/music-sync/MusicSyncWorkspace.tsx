import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeftRight,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Film,
  Layers,
  Loader2,
  Music,
  RefreshCw,
  Scissors,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { getEnabledAspectRatiosForProfile } from '../profile-system/profileEngine';
import { ProfileStudioWorkspace } from '../profile-system/ui/ProfileStudioWorkspace';
import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import {
  listBrandLogosFromDb,
  listCubeLutsFromDb,
  subscribeBrandAssetsChange,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import { resolveExportDimensions } from '../render-engine/timelineManager';
import { ExportResolutionPreset } from '../render-engine/types';
import {
  AssetBrowserTabId,
  CanvasCenterStage,
  StudioDragAssetPayload,
  StudioPropertiesInspector,
  StudioTimelineLayersDock,
  StudioTopBar,
  StudioWorkspaceShell,
  UnifiedAssetBrowser,
  UnifiedMediaBrowserItem,
  STUDIO_BACKGROUND_PRESETS,
  buildBackgroundOverlayClip,
  buildEditableMotionTitleClipFromUniversal,
  buildEditableTitleClipFromTemplate,
  buildOverlayClipFromMediaAsset,
  buildShapeOverlayClip,
  brandLogoToMediaAsset,
} from '../studio-shell';
import { saveClipBackToCanonicalTemplateRepo } from '../studio-shell/templateSaveHelpers';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  repoListBrandAssets,
  repoListTitleTemplates,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
  subscribeTitleTemplates,
} from '../template-studio/templateRepository';
import {
  AdjustmentClip,
  AspectRatio,
  MediaAsset,
  ProjectState,
  TextClip,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_RHYTHM_PROFILES,
  RhythmProfileItem,
  TitleDesignTemplate,
} from '../types/template';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { SHAPE_PRESETS } from '../utils/shapeGenerator';
import { generateId, getResolutionForAspectRatio, roundTime } from '../utils/timecode';
import { BatchLutOption, BatchMusicOption, BatchOverlayOption } from './batchRhythmEngine';
import { BatchRhythmStudio } from './BatchRhythmStudio';
import {
  clearMusicSyncAnalysisCache,
  clearMusicSyncPreviewDraft,
  getMusicSyncCacheStats,
} from './cacheStorage';
import { analyzeMusicAssetForSync } from './musicAnalyzer';
import { MusicSyncDockSceneInspector } from './MusicSyncDockSceneInspector';
import { MusicTrimPreviewPanel } from './MusicTrimPreviewPanel';
import {
  evaluateDurationFeasibility,
  findBestSmartMusicTrim,
  formatDurationMMSS,
  sliceMusicAnalysisToTrim,
  validateManualMusicTrim,
} from './smartMusicTrim';
import {
  compileSequenceToTimelineClips,
  computeHybridShotBounds,
  evaluatePreCheckFeasibility,
  generateMusicSyncSequence,
  getCleanVideoIntervals,
  getMaxUsableVideoDuration,
  getRecommendedSceneCount,
  pickBestCleanWindowInIntervals,
  regenerateSelectedScenes,
  regenerateSingleScene,
  shuffleSequenceAgain,
  subtractUsedInterval,
  validateSyncFeasibility,
} from './syncPlanner';
import {
  EditingStyle,
  GeneratedMusicSyncSequence,
  MusicAnalysisResult,
  MusicDurationPreset,
  MusicSyncConfig,
  MusicSyncHistoryEntry,
  MusicSyncStatus,
  MusicTrimRegion,
  SelectionMode,
  SourceVideoAnalysis,
  buildAssetFingerprint,
} from './types';
import { analyzeVideoAssetsBatch } from './videoAnalyzer';

interface MusicSyncWorkspaceProps {
  project: ProjectState;
  onImportMediaAssets: (files: FileList | File[]) => Promise<MediaAsset[]>;
  onRemoveMediaAsset?: (mediaId: string) => void;
  onApplySequence: (
    sequence: GeneratedMusicSyncSequence,
    compiled: {
      clips: TimelineClip[];
      videoTrackId: string;
      audioTrackId: string;
    },
    extraAssetsToEnsure: MediaAsset[]
  ) => void;
  onExportPreview?: (
    compiledProject: ProjectState,
    resolution?: ExportResolutionPreset
  ) => void;
  onOpenManageRhythmProfiles?: () => void;
  onOpenProjectInTimeline?: (compiledProject: ProjectState) => void;
  onBackToEditor: () => void;
  backLabel?: string;
  initialProCutMode?: 'batch' | 'auto_beat';
  hideBatchModeSwitcher?: boolean;
  onNotify?: (msg: string) => void;
}

const STYLE_OPTIONS: Array<{
  id: EditingStyle;
  label: string;
  tagline: string;
  detail: string;
}> = [
  {
    id: 'dynamic',
    label: 'Dynamic',
    tagline: 'Nhịp nhanh • Shot ngắn',
    detail: 'Ưu tiên chuyển động mạnh và điểm nhấn cao trào.',
  },
  {
    id: 'cinematic',
    label: 'Cinematic',
    tagline: 'Shot dài • Nhịp có chủ đích',
    detail: 'Cắt theo đầu nhịp (Bar) & Strong Beat rõ ràng.',
  },
  {
    id: 'social_media',
    label: 'Social Media',
    tagline: 'Mở đầu hút mắt • Linh hoạt',
    detail: 'Hook nhanh đầu video, bắt nhịp thay đổi năng lượng.',
  },
  {
    id: 'minimal',
    label: 'Minimal',
    tagline: 'Tinh gọn • Nhịp đều ổn định',
    detail: 'Giảm cắt giật, giữ chuyển cảnh tối giản tự nhiên.',
  },
];

const STATUS_LABELS: Record<MusicSyncStatus, string> = {
  idle: 'Sẵn sàng thiết lập',
  validating: 'Đang kiểm tra tính khả thi...',
  analyzing_music: 'Đang phân tích nhịp nhạc (Web Audio DSP)...',
  analyzing_videos: 'Đang kiểm tra codec & phân tích video...',
  generating: 'Đang lập phương án dựng theo nhịp...',
  preview_ready: 'Preview sẵn sàng',
  applying: 'Đang áp dụng thành Sequence mới...',
  completed: 'Đã tạo Sequence mới trên Timeline',
  failed: 'Không thể dựng — kiểm tra cảnh báo bên dưới',
  cancelled: 'Đã hủy quá trình phân tích',
};

export const MusicSyncWorkspace: React.FC<MusicSyncWorkspaceProps> = ({
  project,
  onImportMediaAssets,
  onRemoveMediaAsset,
  onApplySequence,
  onExportPreview,
  onOpenManageRhythmProfiles,
  onOpenProjectInTimeline,
  onBackToEditor,
  backLabel,
  initialProCutMode = 'batch',
  hideBatchModeSwitcher = false,
  onNotify,
}) => {
  const audioInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const replaceVideoInputRef = useRef<HTMLInputElement>(null);
  const replacingVideoIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const seedCounterRef = useRef<number>(0);
  const userEditedSceneCountRef = useRef<boolean>(false);

  const [replacingVideoId, setReplacingVideoId] = useState<string | null>(null);
  const [hiddenReplacedVideoIds, setHiddenReplacedVideoIds] = useState<Set<string>>(
    () => new Set()
  );

  const combinedMedia = useMemo(() => project.media, [project.media]);

  const mediaMap = useMemo(
    () => new Map(combinedMedia.map((m) => [m.id, m])),
    [combinedMedia]
  );

  const audioAssets = useMemo(
    () => combinedMedia.filter((m) => m.type === 'audio'),
    [combinedMedia]
  );
  const videoAssets = useMemo(
    () =>
      combinedMedia.filter(
        (m) => m.type === 'video' && !hiddenReplacedVideoIds.has(m.id)
      ),
    [combinedMedia, hiddenReplacedVideoIds]
  );

  const [config, setConfig] = useState<MusicSyncConfig>(() => {
    const initialAudio = project.media.find((m) => m.type === 'audio');
    const initialVideos = project.media.filter((m) => m.type === 'video').slice(0, 30);
    return {
      pacingMode: 'music_beat',
      musicAssetId: initialAudio?.id ?? null,
      selectedSourceIds: initialVideos.map((m) => m.id),
      aspectRatio: project.aspectRatio || '16:9',
      editingStyle: 'dynamic',
      selectionMode: 'auto',
      sceneCount: getRecommendedSceneCount(
        initialAudio?.duration || 30,
        'dynamic',
        initialVideos.length
      ),
      smartOrder: true,
      adaptiveBeatDistribution: true,
      strongBeatPriority: true,
      hardCut: true,
      muteOriginalAudio: true,
      shotDurationMode: 'auto',
      minShotDuration: 0.5,
      maxShotDuration: 5.5,
      musicDurationPreset: 'full',
      customTargetDuration: 30,
      rhythmTotalDuration: 25,
      rhythmSequenceInput: '1-1-1-1-1-3-4-1-1-1-5-2-1-1-1',
      rhythmOptionalMusicAssetId: null,
    };
  });

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [selectedExportResolution, setSelectedExportResolution] =
    useState<ExportResolutionPreset>('1080p');
  const [status, setStatus] = useState<MusicSyncStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [confirmRegenAllOpen, setConfirmRegenAllOpen] = useState(false);
  const [showTrimPanelWithSequence, setShowTrimPanelWithSequence] = useState(false);
  const [stopAuditionSignal, setStopAuditionSignal] = useState(0);

  // Analysis caches in state (synced with IndexedDB)
  const [musicAnalysis, setMusicAnalysis] = useState<MusicAnalysisResult | null>(null);
  const [musicTrim, setMusicTrim] = useState<MusicTrimRegion | null>(null);
  const [videoAnalyses, setVideoAnalyses] = useState<Record<string, SourceVideoAnalysis>>({});
  const [cacheStats, setCacheStats] = useState<{ musicCount: number; videoCount: number }>({
    musicCount: 0,
    videoCount: 0,
  });

  // Separate Progress states
  const [musicProgress, setMusicProgress] = useState<{ percent: number; label: string }>({
    percent: 0,
    label: '',
  });
  const [videoProgress, setVideoProgress] = useState<{
    completed: number;
    total: number;
    label: string;
  }>({ completed: 0, total: 0, label: '' });

  // Live timing telemetry for inline progress bar + ETA countdown on the main CTA button
  const genTimingRef = useRef<{
    startedAt: number;
    musicNeeded: boolean;
    musicEstimatedMs: number;
    videoTotalCount: number;
    videoCompletedCount: number;
    videoEstimatedTotalMs: number;
    lastProgressChangeAt: number;
  } | null>(null);
  const [progressTick, setProgressTick] = useState(0);

  // Preview state (100% isolated from main timeline)
  const [sequence, setSequence] = useState<GeneratedMusicSyncSequence | null>(null);
  const [history, setHistory] = useState<MusicSyncHistoryEntry[]>([]);
  const [activeSceneId, setActiveSceneId] = useState<string | null>(null);
  const [selectedForRegenIds, setSelectedForRegenIds] = useState<Set<string>>(new Set());
  const [playheadTime, setPlayheadTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [rhythmProfiles, setRhythmProfiles] = useState<RhythmProfileItem[]>(
    DEFAULT_RHYTHM_PROFILES
  );
  const [proCutMode, setProCutMode] = useState<'batch' | 'auto_beat'>(initialProCutMode);
  const [profileVariantsOpen, setProfileVariantsOpen] = useState<boolean>(false);

  // 5-Zone Studio Shell & Canonical Asset Libraries
  const [workspaceTitle, setWorkspaceTitle] = useState<string>(
    () => `${project.name || 'Dự án'} · Pro Cut`
  );
  const [isAdmin, setIsAdmin] = useState<boolean>(
    () => getStudioSessionInfo().role === 'admin'
  );
  const [leftTab, setLeftTab] = useState<AssetBrowserTabId>('project');
  const [canvasZoom, setCanvasZoom] = useState<'fit' | number>('fit');
  const [isPreviewFull, setIsPreviewFull] = useState<boolean>(false);
  const [selectedClipIds, setSelectedClipIds] = useState<string[]>([]);
  const [activeDockTab, setActiveDockTab] = useState<string>('timeline');

  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>([]);
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [brandLogos, setBrandLogos] = useState<BrandLogoAsset[]>([]);
  const [customDbLuts, setCustomDbLuts] = useState<CubeLutAsset[]>([]);

  const [customOverlayClips, setCustomOverlayClips] = useState<TimelineClip[]>([]);
  const [extraMediaAssets, setExtraMediaAssets] = useState<MediaAsset[]>([]);
  const [appliedLutClip, setAppliedLutClip] = useState<AdjustmentClip | null>(null);
  const [studioTracks, setStudioTracks] = useState<TimelineTrack[]>([
    { id: 'track_text', type: 'text', label: 'Title / Motion', locked: false, muted: false, visible: true },
    { id: 'track_overlay_fx', type: 'overlay', label: 'MOV / Overlay', locked: false, muted: false, visible: true },
    { id: 'track_overlay', type: 'overlay', label: 'Logo / Hình khối', locked: false, muted: false, visible: true },
    { id: 'track_effects', type: 'adjustment', label: 'LUT / Hiệu ứng', locked: false, muted: false, visible: true },
    { id: 'track_video', type: 'video', label: 'Video chính', locked: false, muted: false, visible: true },
    { id: 'track_audio', type: 'audio', label: 'Nhạc nền', locked: false, muted: false, visible: true },
  ]);

  interface StudioSnapshot {
    sequence: GeneratedMusicSyncSequence | null;
    customOverlayClips: TimelineClip[];
    appliedLutClip: AdjustmentClip | null;
    aspectRatio: AspectRatio;
  }
  const [undoPast, setUndoPast] = useState<StudioSnapshot[]>([]);
  const [undoFuture, setUndoFuture] = useState<StudioSnapshot[]>([]);

  const refreshCacheStats = useCallback(async () => {
    const stats = await getMusicSyncCacheStats();
    setCacheStats(stats);
  }, []);

  // Always start a clean session on workspace mount without restoring old preview drafts
  useEffect(() => {
    void clearMusicSyncPreviewDraft();
    void refreshCacheStats();
  }, [refreshCacheStats]);

  // Load & subscribe to Admin-configured numeric Rhythm Profiles
  useEffect(() => {
    let active = true;
    void repoGetTitleTemplateAccessConfig()
      .then((cfg) => {
        if (active && cfg.rhythmProfiles) {
          setRhythmProfiles(cfg.rhythmProfiles);
        }
      })
      .catch(() => {});
    const unsub = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active && cfg.rhythmProfiles) {
        setRhythmProfiles(cfg.rhythmProfiles);
      }
    });
    return () => {
      active = false;
      unsub();
    };
  }, []);

  // Subscribe to canonical Admin session & shared repositories
  useEffect(() => {
    let active = true;
    const syncRepos = async () => {
      try {
        const [tpls, assets, logos, luts] = await Promise.all([
          repoListTitleTemplates(),
          repoListBrandAssets(),
          listBrandLogosFromDb(),
          listCubeLutsFromDb(),
        ]);
        if (!active) return;
        setTitleTemplates(tpls);
        setBrandAssets(assets);
        setBrandLogos(logos);
        setCustomDbLuts(luts);
      } catch {
        // ignore repository load errors
      }
    };
    void syncRepos();
    const unsubSession = subscribeStudioSession((info) => {
      if (active) setIsAdmin(info.role === 'admin');
    });
    const unsubTpls = subscribeTitleTemplates((next) => {
      if (active) setTitleTemplates(next);
    });
    const unsubBrand = subscribeBrandAssetsChange(() => {
      if (active) {
        void repoListBrandAssets().then((a) => active && setBrandAssets(a)).catch(() => {});
        void listBrandLogosFromDb().then((l) => active && setBrandLogos(l)).catch(() => {});
      }
    });
    const unsubLuts = subscribeCubeLutsChange(() => {
      if (active) {
        void listCubeLutsFromDb().then((l) => active && setCustomDbLuts(l)).catch(() => {});
      }
    });
    return () => {
      active = false;
      unsubSession();
      unsubTpls();
      unsubBrand();
      unsubLuts();
    };
  }, []);

  const selectedMusicAsset = useMemo(
    () => (config.musicAssetId ? mediaMap.get(config.musicAssetId) : undefined),
    [config.musicAssetId, mediaMap]
  );

  const musicAnalysisMatchesSelected = useMemo(() => {
    if (!selectedMusicAsset || !musicAnalysis) return false;
    return musicAnalysis.fingerprint === buildAssetFingerprint(selectedMusicAsset);
  }, [selectedMusicAsset, musicAnalysis]);

  const activeMusicAnalysis = musicAnalysisMatchesSelected ? musicAnalysis : null;

  const activeDurationPreset: MusicDurationPreset = config.musicDurationPreset ?? 'full';
  const activeCustomTargetSec = config.customTargetDuration ?? 30;

  const slicedMusicAnalysis = useMemo(() => {
    if (!activeMusicAnalysis) return null;
    if (!musicTrim) return activeMusicAnalysis;
    return sliceMusicAnalysisToTrim(activeMusicAnalysis, musicTrim);
  }, [activeMusicAnalysis, musicTrim]);

  // Detect if user changed duration or trim range AFTER generating current preview sequence
  const isTrimOutOfSyncWithSequence = useMemo(() => {
    if (!sequence || !musicTrim) {
      return false;
    }
    if (sequence.musicAssetId !== selectedMusicAsset?.id) return true;
    const seqStart = sequence.musicStart ?? 0;
    const seqEnd = sequence.musicEnd ?? sequence.musicDuration;
    return (
      Math.abs(seqStart - musicTrim.musicStart) > 0.04 ||
      Math.abs(seqEnd - musicTrim.musicEnd) > 0.04
    );
  }, [sequence, musicTrim, selectedMusicAsset?.id]);

  // Live preview of Hybrid Shot Bounds based on trimmed music duration
  const resolvedBounds = useMemo(() => {
    const dur =
      slicedMusicAnalysis?.duration ||
      musicTrim?.selectedDuration ||
      selectedMusicAsset?.duration ||
      20;
    const mockMusic: MusicAnalysisResult = slicedMusicAnalysis || {
      musicAssetId: config.musicAssetId || '',
      fingerprint: '',
      duration: dur,
      bpm: 120,
      beatIntervalSec: 0.5,
      beatTimestamps: [],
      strongBeats: [],
      barPositions: [],
      phraseBoundaries: [],
      energyCurve: [],
      energyHopSec: 0.25,
      highEnergyRegions: [],
      lowEnergyRegions: [],
      tempoChanges: [],
      confidence: 0,
      usedFallbackGrid: false,
      warnings: [],
      algorithmVersion: '',
      analysisVersion: 2,
      createdAt: 0,
    };
    return computeHybridShotBounds(config, mockMusic);
  }, [config, slicedMusicAnalysis, musicTrim, selectedMusicAsset]);

  const selectedSourceVideos = useMemo(
    () =>
      config.selectedSourceIds
        .map((id) => mediaMap.get(id))
        .filter((a): a is MediaAsset => Boolean(a && a.type === 'video')),
    [config.selectedSourceIds, mediaMap]
  );

  const preCheckReport = useMemo(() => {
    const targetMusicDur =
      musicTrim?.selectedDuration ??
      activeMusicAnalysis?.duration ??
      selectedMusicAsset?.duration ??
      0;
    const beatInt =
      slicedMusicAnalysis?.beatIntervalSec ??
      activeMusicAnalysis?.beatIntervalSec ??
      0.5;
    return evaluatePreCheckFeasibility(
      config,
      targetMusicDur,
      beatInt,
      selectedSourceVideos,
      videoAnalyses,
      project.fps || 30
    );
  }, [
    config,
    musicTrim?.selectedDuration,
    activeMusicAnalysis,
    slicedMusicAnalysis,
    selectedMusicAsset,
    selectedSourceVideos,
    videoAnalyses,
    project.fps,
  ]);

  const musicDurationFeasible = useMemo(() => {
    if (!activeMusicAnalysis) return true;
    return evaluateDurationFeasibility(
      activeMusicAnalysis.duration,
      activeDurationPreset,
      activeCustomTargetSec
    ).feasible;
  }, [activeMusicAnalysis, activeDurationPreset, activeCustomTargetSec]);

  const isReadyToGenerate = preCheckReport.feasible && musicDurationFeasible;

  // Toggle source video freely (supports 1..30 videos with 5..60 scenes cut across disjoint intervals)
  const handleToggleSourceVideo = (assetId: string) => {
    setConfig((prev) => {
      const exists = prev.selectedSourceIds.includes(assetId);
      let nextIds: string[];
      if (exists) {
        nextIds = prev.selectedSourceIds.filter((id) => id !== assetId);
      } else {
        if (prev.selectedSourceIds.length >= 30) {
          onNotify?.('Mỗi lần dựng cho phép tối đa 30 video nguồn.');
          return prev;
        }
        nextIds = [...prev.selectedSourceIds, assetId];
      }
      const nextSceneCount = !userEditedSceneCountRef.current
        ? getRecommendedSceneCount(
            musicTrim?.selectedDuration ??
              activeMusicAnalysis?.duration ??
              selectedMusicAsset?.duration ??
              30,
            prev.editingStyle,
            nextIds.length
          )
        : prev.sceneCount;
      return {
        ...prev,
        selectedSourceIds: nextIds,
        sceneCount: nextSceneCount,
      };
    });
  };

  const handleMoveSourceVideo = (assetId: string, dir: -1 | 1) => {
    setConfig((prev) => {
      const idx = prev.selectedSourceIds.indexOf(assetId);
      if (idx === -1) return prev;
      const target = idx + dir;
      if (target < 0 || target >= prev.selectedSourceIds.length) return prev;
      const copy = [...prev.selectedSourceIds];
      const tmp = copy[idx];
      copy[idx] = copy[target];
      copy[target] = tmp;
      return { ...prev, selectedSourceIds: copy };
    });
  };

  const handleChangeSelectionMode = (mode: SelectionMode) => {
    setConfig((prev) => ({
      ...prev,
      selectionMode: mode,
      selectedSourceIds: prev.selectedSourceIds.slice(0, 30),
    }));
  };

  const handleImportAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const added = await onImportMediaAssets(files);
      const firstAudio = added.find((a) => a.type === 'audio');
      if (firstAudio) {
        setConfig((prev) => ({ ...prev, musicAssetId: firstAudio.id }));
        setMusicTrim(null);
        setErrorMessage(null);
        onNotify?.(
          `Đã thêm nhạc nền "${firstAudio.name}". Hãy nhấn Phân tích nhạc để mở Smart Music Trim.`
        );
      } else if (added.length > 0) {
        onNotify?.('Tệp vừa nhập không phải định dạng âm thanh.');
      }
    } finally {
      e.target.value = '';
    }
  };

  const handleSwitchProCutMode = (nextMode: 'batch' | 'auto_beat') => {
    if (nextMode === proCutMode) return;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsPlaying(false);
    setStopAuditionSignal((s) => s + 1);
    setConfirmRegenAllOpen(false);
    setErrorMessage(null);
    setWarnings([]);
    setSequence(null);
    setActiveSceneId(null);
    setSelectedForRegenIds(new Set());
    setPlayheadTime(0);
    setStatus('idle');
    setProCutMode(nextMode);
    if (nextMode === 'auto_beat') {
      setConfig((prev) => ({ ...prev, pacingMode: 'music_beat' }));
    }
  };

  // Explicit Analyze Music action (decodes full track once & caches by fingerprint)
  const handleAnalyzeMusicOnly = async () => {
    if (!selectedMusicAsset || selectedMusicAsset.type !== 'audio') {
      setStatus('failed');
      setErrorMessage('Vui lòng chọn hoặc tải lên một file nhạc trước khi nhấn Analyze.');
      return;
    }

    setErrorMessage(null);
    setWarnings([]);
    setIsPlaying(false);
    setStopAuditionSignal((s) => s + 1);

    const fp = buildAssetFingerprint(selectedMusicAsset);
    if (musicAnalysis && musicAnalysis.fingerprint === fp) {
      // Reuse cached analysis without re-decoding
      const feasibility = evaluateDurationFeasibility(
        musicAnalysis.duration,
        activeDurationPreset,
        activeCustomTargetSec
      );
      if (feasibility.feasible && !musicTrim) {
        setMusicTrim(
          findBestSmartMusicTrim(musicAnalysis, activeDurationPreset, activeCustomTargetSec)
        );
      }
      setMusicProgress({
        percent: 100,
        label: 'Đã tái sử dụng kết quả phân tích nhạc từ bộ nhớ đệm.',
      });
      void refreshCacheStats();
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      genTimingRef.current = {
        startedAt: performance.now(),
        musicNeeded: true,
        musicEstimatedMs: Math.max(
          1800,
          Math.min(12000, Math.round((selectedMusicAsset.duration || 60) * 45))
        ),
        videoTotalCount: 0,
        videoCompletedCount: 0,
        videoEstimatedTotalMs: 0,
        lastProgressChangeAt: performance.now(),
      };
      setStatus('analyzing_music');
      setMusicProgress({ percent: 5, label: 'Đang giải mã và phân tích cấu trúc nhạc...' });
      const { result, fromCache } = await analyzeMusicAssetForSync(selectedMusicAsset, {
        signal: controller.signal,
        onProgress: (percent, label) => {
          if (genTimingRef.current) {
            genTimingRef.current.lastProgressChangeAt = performance.now();
          }
          setMusicProgress({ percent, label });
        },
      });

      setMusicAnalysis(result);
      const feasibility = evaluateDurationFeasibility(
        result.duration,
        activeDurationPreset,
        activeCustomTargetSec
      );
      if (feasibility.feasible) {
        const bestTrim = findBestSmartMusicTrim(
          result,
          activeDurationPreset,
          activeCustomTargetSec
        );
        setMusicTrim(bestTrim);
        if (!userEditedSceneCountRef.current) {
          setConfig((prev) => ({
            ...prev,
            sceneCount: getRecommendedSceneCount(
              bestTrim.selectedDuration,
              prev.editingStyle,
              prev.selectedSourceIds.length
            ),
          }));
        }
      } else {
        setMusicTrim(null);
      }
      setMusicProgress({
        percent: 100,
        label: fromCache
          ? 'Đã tải phân tích nhạc từ bộ nhớ đệm.'
          : `Phân tích hoàn tất (${formatDurationMMSS(result.duration)} · ${result.bpm} BPM)`,
      });
      setStatus(sequence ? 'preview_ready' : 'idle');
      void refreshCacheStats();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('cancelled');
        return;
      }
      setStatus('failed');
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể phân tích file nhạc này.'
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  // Duration selection handlers (never silently override user selection, reuse cached musicAnalysis)
  const applyDurationChoiceToTrim = (
    preset: MusicDurationPreset,
    customSec: number
  ) => {
    setErrorMessage(null);
    if (!activeMusicAnalysis) {
      setConfig((prev) => ({
        ...prev,
        musicDurationPreset: preset,
        customTargetDuration: customSec,
      }));
      return;
    }
    const feasibility = evaluateDurationFeasibility(
      activeMusicAnalysis.duration,
      preset,
      customSec
    );
    if (!feasibility.feasible) {
      setConfig((prev) => ({
        ...prev,
        musicDurationPreset: preset,
        customTargetDuration: customSec,
      }));
      setMusicTrim(null);
      return;
    }
    const nextTrim = findBestSmartMusicTrim(activeMusicAnalysis, preset, customSec);
    setMusicTrim(nextTrim);
    setConfig((prev) => ({
      ...prev,
      musicDurationPreset: preset,
      customTargetDuration: customSec,
      sceneCount: !userEditedSceneCountRef.current
        ? getRecommendedSceneCount(
            nextTrim.selectedDuration,
            prev.editingStyle,
            prev.selectedSourceIds.length
          )
        : prev.sceneCount,
    }));
  };

  const handleManualTrimChange = (startSec: number, endSec: number) => {
    if (!activeMusicAnalysis) return;
    const base = musicTrim
      ? {
          start: musicTrim.autoRecommendedStart,
          end: musicTrim.autoRecommendedEnd,
          qualityScore: musicTrim.qualityScore,
        }
      : undefined;
    const nextTrim = validateManualMusicTrim(
      activeMusicAnalysis,
      startSec,
      endSec,
      activeDurationPreset,
      activeCustomTargetSec,
      base
    );
    setMusicTrim(nextTrim);
  };

  const handleResetToSmartTrim = () => {
    if (!activeMusicAnalysis) return;
    const feasibility = evaluateDurationFeasibility(
      activeMusicAnalysis.duration,
      activeDurationPreset,
      activeCustomTargetSec
    );
    if (!feasibility.feasible) return;
    setMusicTrim(
      findBestSmartMusicTrim(
        activeMusicAnalysis,
        activeDurationPreset,
        activeCustomTargetSec
      )
    );
  };

  const handleImportVideos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const added = await onImportMediaAssets(files);
      const addedVideos = added.filter((a) => a.type === 'video');
      if (addedVideos.length > 0) {
        setConfig((prev) => {
          const merged = Array.from(
            new Set([...prev.selectedSourceIds, ...addedVideos.map((v) => v.id)])
          ).slice(0, 30);
          const nextSceneCount = !userEditedSceneCountRef.current
            ? getRecommendedSceneCount(
                musicTrim?.selectedDuration ??
                  activeMusicAnalysis?.duration ??
                  selectedMusicAsset?.duration ??
                  30,
                prev.editingStyle,
                merged.length
              )
            : prev.sceneCount;
          return {
            ...prev,
            selectedSourceIds: merged,
            sceneCount: nextSceneCount,
          };
        });
        const totalDur = addedVideos.reduce((s, v) => s + (v.duration || 0), 0);
        onNotify?.(
          `Đã nhận ${addedVideos.length} video (tổng thời lượng ${totalDur.toFixed(1)}s).`
        );
      }
    } finally {
      e.target.value = '';
    }
  };

  const handleTriggerReplaceVideo = (
    assetId: string,
    e: React.MouseEvent<HTMLButtonElement>
  ) => {
    e.stopPropagation();
    if (isBusy || replacingVideoId) return;
    replacingVideoIdRef.current = assetId;
    replaceVideoInputRef.current?.click();
  };

  const handleReplaceVideoFileChange = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    const targetId = replacingVideoIdRef.current;
    replacingVideoIdRef.current = null;
    if (!files || files.length === 0 || !targetId) {
      e.target.value = '';
      return;
    }

    const oldName = mediaMap.get(targetId)?.name || 'video cũ';
    setReplacingVideoId(targetId);

    try {
      const added = await onImportMediaAssets([files[0]]);
      const newVideo = added.find((a) => a.type === 'video');
      if (!newVideo) {
        onNotify?.('Tệp vừa chọn không phải định dạng video hợp lệ.');
        return;
      }

      setConfig((prev) => {
        const idx = prev.selectedSourceIds.indexOf(targetId);
        let nextIds: string[];
        if (idx !== -1) {
          const replaced = prev.selectedSourceIds.map((id) =>
            id === targetId ? newVideo.id : id
          );
          nextIds = Array.from(new Set(replaced));
        } else {
          nextIds = Array.from(
            new Set([...prev.selectedSourceIds, newVideo.id])
          ).slice(0, 30);
        }
        return {
          ...prev,
          selectedSourceIds: nextIds,
        };
      });

      setVideoAnalyses((prev) => {
        if (!prev[targetId]) return prev;
        const next = { ...prev };
        delete next[targetId];
        return next;
      });

      setSequence((prev) => {
        if (!prev || !prev.scenes.some((sc) => sc.sourceAssetId === targetId)) {
          return prev;
        }
        const newDur = Math.max(0.1, newVideo.duration || 0.1);
        return {
          ...prev,
          previewVersion: prev.previewVersion + 1,
          scenes: prev.scenes.map((sc) => {
            if (sc.sourceAssetId !== targetId) return sc;
            if (sc.duration <= newDur + 0.02) {
              return {
                ...sc,
                sourceAssetId: newVideo.id,
                sourceIn: 0,
                sourceOut: Number(sc.duration.toFixed(3)),
                loop: false,
                trimRegionLabel: 'Đầu',
                manuallyEdited: false,
              };
            }
            return {
              ...sc,
              sourceAssetId: newVideo.id,
              sourceIn: 0,
              sourceOut: Number(Math.max(0.1, newDur - 0.05).toFixed(3)),
              loop: true,
              trimRegionLabel: 'Tự lặp',
              manuallyEdited: false,
            };
          }),
        };
      });

      const isUsedInSavedProject =
        project.clips.some((c) => c.mediaId === targetId) ||
        (project.sequences || []).some((seq) =>
          seq.clips.some((c) => c.mediaId === targetId)
        );

      if (onRemoveMediaAsset && !isUsedInSavedProject) {
        onRemoveMediaAsset(targetId);
      } else {
        setHiddenReplacedVideoIds((prev) => {
          const next = new Set(prev);
          next.add(targetId);
          return next;
        });
      }

      onNotify?.(`Đã thay thế "${oldName}" bằng "${newVideo.name}".`);
    } finally {
      setReplacingVideoId(null);
      e.target.value = '';
    }
  };

  const handleCancelAnalysis = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setStatus('cancelled');
  };

  // Run Music/Rhythm + Video analysis (reusing valid caches) + Generate Sequence
  const handleGenerate = async () => {
    setErrorMessage(null);
    setWarnings([]);
    setConfirmRegenAllOpen(false);
    setIsPlaying(false);
    setStopAuditionSignal((s) => s + 1);

    const selectedVideos = config.selectedSourceIds
      .map((id) => mediaMap.get(id))
      .filter((a): a is MediaAsset => Boolean(a && a.type === 'video'));

    if (selectedVideos.length < 1) {
      setStatus('failed');
      setErrorMessage('Vui lòng chọn tối thiểu 1 video nguồn để bắt đầu dựng.');
      return;
    }

    if (selectedVideos.length > 30) {
      setStatus('failed');
      setErrorMessage('Mỗi lần dựng chỉ được sử dụng tối đa 30 video nguồn.');
      return;
    }

    if (!selectedMusicAsset || selectedMusicAsset.type !== 'audio') {
      setStatus('failed');
      setErrorMessage('Vui lòng chọn một tệp nhạc nền hợp lệ trước khi tạo phương án dựng.');
      return;
    }

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const preNeededVideos = selectedVideos.filter((vid) => {
        const existing = videoAnalyses[vid.id];
        return !existing || existing.fingerprint !== buildAssetFingerprint(vid);
      });
      const estPerVideoSumMs = preNeededVideos.reduce((acc, vid) => {
        const sizeMb = (vid.size || vid.blob?.size || 0) / (1024 * 1024);
        const durSec = vid.duration || 5;
        const clipMs = Math.max(1600, Math.min(6000, 1400 + sizeMb * 16 + durSec * 45));
        return acc + clipMs;
      }, 0);
      const estVideosTotalMs =
        preNeededVideos.length > 0
          ? Math.max(1800, Math.round(estPerVideoSumMs / Math.min(2, preNeededVideos.length)))
          : 0;

      // Auto Beat Editing flow
      const musicFp = buildAssetFingerprint(selectedMusicAsset!);
      let resolvedMusic =
        musicAnalysis && musicAnalysis.fingerprint === musicFp
          ? { ...musicAnalysis, musicAssetId: selectedMusicAsset!.id }
          : null;

      const estMusicMs = !resolvedMusic
        ? Math.max(1800, Math.min(12000, Math.round((selectedMusicAsset!.duration || 60) * 45)))
        : 0;

      genTimingRef.current = {
        startedAt: performance.now(),
        musicNeeded: !resolvedMusic,
        musicEstimatedMs: estMusicMs,
        videoTotalCount: preNeededVideos.length,
        videoCompletedCount: 0,
        videoEstimatedTotalMs: estVideosTotalMs,
        lastProgressChangeAt: performance.now(),
      };

      // 1. Music Analysis (cache-aware)
      setStatus('analyzing_music');

      if (!resolvedMusic) {
        setMusicProgress({ percent: 5, label: 'Đang khởi tạo phân tích nhạc...' });
        const { result } = await analyzeMusicAssetForSync(selectedMusicAsset!, {
          signal: controller.signal,
          onProgress: (percent, label) => {
            if (genTimingRef.current) {
              genTimingRef.current.lastProgressChangeAt = performance.now();
            }
            setMusicProgress({ percent, label });
          },
        });
        resolvedMusic = result;
        setMusicAnalysis(result);
      } else {
        setMusicProgress({
          percent: 100,
          label: 'Đã tái sử dụng phân tích nhịp nhạc từ bộ nhớ đệm.',
        });
      }

      // 1b. Resolve & Validate Smart Music Trim (never stretch/loop/override)
      const durFeasibility = evaluateDurationFeasibility(
        resolvedMusic.duration,
        activeDurationPreset,
        activeCustomTargetSec
      );
      if (!durFeasibility.feasible) {
        throw new Error(durFeasibility.reason || 'Thời lượng mục tiêu không khả thi.');
      }

      const resolvedTrim =
        musicTrim &&
        Math.abs(musicTrim.originalDuration - resolvedMusic.duration) < 0.1 &&
        musicTrim.targetPreset === activeDurationPreset &&
        (activeDurationPreset !== 'custom' ||
          Math.abs(musicTrim.targetDuration - activeCustomTargetSec) < 0.05)
          ? musicTrim
          : findBestSmartMusicTrim(
              resolvedMusic,
              activeDurationPreset,
              activeCustomTargetSec
            );
      setMusicTrim(resolvedTrim);

      const slicedMusic = sliceMusicAnalysisToTrim(resolvedMusic, resolvedTrim);

      // 2. Video Codec & Frame Analysis (cache-aware, concurrency bounded)
      setStatus('analyzing_videos');
      const neededVideos: MediaAsset[] = [];
      const cachedVideosMap: Record<string, SourceVideoAnalysis> = { ...videoAnalyses };
      for (const vid of selectedVideos) {
        const fp = buildAssetFingerprint(vid);
        const existing = cachedVideosMap[vid.id];
        if (!existing || existing.fingerprint !== fp) {
          neededVideos.push(vid);
        }
      }

      if (genTimingRef.current) {
        genTimingRef.current.videoTotalCount = neededVideos.length;
        genTimingRef.current.lastProgressChangeAt = performance.now();
      }

      if (neededVideos.length > 0) {
        setVideoProgress({
          completed: 0,
          total: neededVideos.length,
          label: 'Đang kiểm tra khả năng giải mã & khung hình...',
        });
        const analyzed = await analyzeVideoAssetsBatch(neededVideos, {
          signal: controller.signal,
          onProgress: (completed, total, name) => {
            if (genTimingRef.current) {
              genTimingRef.current.videoTotalCount = total;
              genTimingRef.current.videoCompletedCount = completed;
              genTimingRef.current.lastProgressChangeAt = performance.now();
            }
            setVideoProgress({
              completed,
              total,
              label: `${completed}/${total}: ${name}`,
            });
          },
        });
        Object.assign(cachedVideosMap, analyzed);
        setVideoAnalyses(cachedVideosMap);
      } else {
        setVideoProgress({
          completed: selectedVideos.length,
          total: selectedVideos.length,
          label: 'Đã tái sử dụng toàn bộ phân tích video từ bộ nhớ đệm.',
        });
      }

      // 3. Feasibility Validation + Plan Sequence strictly on trimmed audio slice
      setStatus('generating');
      if (genTimingRef.current) {
        genTimingRef.current.lastProgressChangeAt = performance.now();
      }
      const report = validateSyncFeasibility(
        config,
        slicedMusic,
        selectedVideos,
        cachedVideosMap,
        project.fps || 30
      );

      if (!report.feasible) {
        const invalidSummary =
          report.invalidVideoErrors.length > 0
            ? `\nChi tiết video lỗi: ${report.invalidVideoErrors
                .map((e) => `${e.name} (${e.reason})`)
                .join('; ')}`
            : '';
        throw new Error(report.errors.join(' ') + invalidSummary);
      }

      const nextSeed = sequence ? seedCounterRef.current + 1 : 0;
      seedCounterRef.current = nextSeed;
      const generated = generateMusicSyncSequence(
        config,
        resolvedMusic,
        selectedVideos,
        cachedVideosMap,
        project.fps || 30,
        {
          previewVersion: (sequence?.previewVersion ?? 0) + 1,
          seedVariant: nextSeed,
          musicTrim: resolvedTrim,
        }
      );

      setWarnings(Array.from(new Set([...resolvedTrim.warnings, ...report.warnings])));
      setSequence(generated);
      setActiveSceneId(generated.scenes[0]?.sceneId ?? null);
      setSelectedForRegenIds(new Set());
      setPlayheadTime(0);
      setShowTrimPanelWithSequence(false);
      setHistory((prev) => [
        ...prev,
        {
          version: generated.previewVersion,
          action: 'generate',
          timestamp: Date.now(),
          summary: `Tạo ${generated.scenes.length} cảnh (${generated.editingStyle}) · ${generated.musicDuration.toFixed(1)}s`,
        },
      ]);
      setStatus('preview_ready');
      void refreshCacheStats();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStatus('cancelled');
        return;
      }
      setStatus('failed');
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Đã xảy ra lỗi khi phân tích và dựng video theo nhịp nhạc.'
      );
    } finally {
      abortControllerRef.current = null;
    }
  };

  // Re-plan Preview sequence immediately when user alters trim/duration after Generate (reuses cached analyses)
  const handleUpdateSequenceForNewTrim = () => {
    if (!activeMusicAnalysis || !musicTrim) return;
    const selectedVideos = config.selectedSourceIds
      .map((id) => mediaMap.get(id))
      .filter((a): a is MediaAsset => Boolean(a && a.type === 'video'));
    const allVideosAnalyzed = selectedVideos.every((v) => {
      const va = videoAnalyses[v.id];
      return va && va.fingerprint === buildAssetFingerprint(v);
    });
    if (!allVideosAnalyzed) {
      void handleGenerate();
      return;
    }

    setErrorMessage(null);
    setIsPlaying(false);
    setStopAuditionSignal((s) => s + 1);

    const sliced = sliceMusicAnalysisToTrim(activeMusicAnalysis, musicTrim);
    const report = validateSyncFeasibility(
      config,
      sliced,
      selectedVideos,
      videoAnalyses,
      project.fps || 30
    );
    if (!report.feasible) {
      setStatus('failed');
      setErrorMessage(report.errors.join(' '));
      return;
    }

    seedCounterRef.current += 1;
    const nextSeq = generateMusicSyncSequence(
      config,
      activeMusicAnalysis,
      selectedVideos,
      videoAnalyses,
      sequence?.fps || project.fps || 30,
      {
        previewVersion: (sequence?.previewVersion ?? 0) + 1,
        seedVariant: seedCounterRef.current,
        musicTrim,
      }
    );

    setWarnings(Array.from(new Set([...musicTrim.warnings, ...report.warnings])));
    setSequence(nextSeq);
    setActiveSceneId(nextSeq.scenes[0]?.sceneId ?? null);
    setSelectedForRegenIds(new Set());
    setPlayheadTime(0);
    setHistory((prev) => [
      ...prev,
      {
        version: nextSeq.previewVersion,
        action: 'generate',
        timestamp: Date.now(),
        summary: `Cập nhật theo đoạn nhạc ${musicTrim.musicStart.toFixed(1)}s–${musicTrim.musicEnd.toFixed(1)}s`,
      },
    ]);
    setStatus('preview_ready');
  };

  // Helper to ensure music & videos are ready before Regenerate / Shuffle
  const runQuickRegenerate = (
    action: 'regenerate_all' | 'regenerate_scene' | 'regenerate_selected' | 'shuffle',
    targetSceneId?: string
  ) => {
    if (!sequence || !activeMusicAnalysis) return;

    setIsPlaying(false);
    setStopAuditionSignal((s) => s + 1);
    setErrorMessage(null);
    seedCounterRef.current += 1;
    const seed = seedCounterRef.current;
    const selectedVideos = config.selectedSourceIds
      .map((id) => mediaMap.get(id))
      .filter((a): a is MediaAsset => Boolean(a && a.type === 'video'));

    // If any newly selected video has not been analyzed yet, run full analysis pipeline with progress bar
    if (action === 'regenerate_all' || action === 'shuffle') {
      const missingAnalysis = selectedVideos.some((v) => {
        const va = videoAnalyses[v.id];
        return !va || va.fingerprint !== buildAssetFingerprint(v);
      });
      if (missingAnalysis) {
        void handleGenerate();
        return;
      }
    }

    const validPoolIds = selectedVideos
      .filter((v) => videoAnalyses[v.id]?.canDecode)
      .map((v) => v.id);

    try {
      let nextSeq: GeneratedMusicSyncSequence;
      if (action === 'regenerate_all') {
        setConfirmRegenAllOpen(false);
        nextSeq = generateMusicSyncSequence(
          config,
          activeMusicAnalysis,
          selectedVideos,
          videoAnalyses,
          sequence.fps,
          {
            previewVersion: sequence.previewVersion + 1,
            seedVariant: seed,
            musicTrim,
          }
        );
        // Preserve per-scene mute flags by scene order
        nextSeq.scenes = nextSeq.scenes.map((sc, i) => ({
          ...sc,
          muteOriginalAudio:
            sequence.scenes[i]?.muteOriginalAudio ?? config.muteOriginalAudio,
        }));
      } else if (action === 'regenerate_scene' && targetSceneId) {
        nextSeq = regenerateSingleScene(
          sequence,
          targetSceneId,
          config,
          videoAnalyses,
          validPoolIds,
          seed
        );
      } else if (action === 'regenerate_selected') {
        nextSeq = regenerateSelectedScenes(
          sequence,
          Array.from(selectedForRegenIds),
          config,
          videoAnalyses,
          validPoolIds,
          seed
        );
      } else {
        nextSeq = shuffleSequenceAgain(
          config,
          activeMusicAnalysis,
          selectedVideos,
          videoAnalyses,
          sequence.fps,
          seed,
          sequence,
          musicTrim,
          null
        );
      }

      setSequence(nextSeq);
      if (action === 'regenerate_all' || action === 'shuffle') {
        setActiveSceneId(nextSeq.scenes[0]?.sceneId ?? null);
        setPlayheadTime(0);
        onNotify?.(
          action === 'shuffle'
            ? `Đã xáo trộn thứ tự & đoạn trích (Preview v${nextSeq.previewVersion}).`
            : `Đã tạo phương án dựng mới v${nextSeq.previewVersion}.`
        );
      } else if (action === 'regenerate_scene' && targetSceneId) {
        const oldSc = sequence.scenes.find((s) => s.sceneId === targetSceneId);
        const newSc = nextSeq.scenes.find((s) => s.sceneId === targetSceneId);
        if (newSc) {
          setPlayheadTime(
            Number((newSc.timelineIn + Math.min(0.08, newSc.duration * 0.15)).toFixed(3))
          );
          const videoChanged = oldSc && oldSc.sourceAssetId !== newSc.sourceAssetId;
          const trimChanged =
            oldSc && Math.abs(oldSc.sourceIn - newSc.sourceIn) >= 0.05;
          const assetName = mediaMap.get(newSc.sourceAssetId)?.name || 'video';
          const loopNote = newSc.loop ? ' · tự lặp' : '';
          if (videoChanged) {
            onNotify?.(
              `Cảnh #${newSc.sceneOrder + 1}: đổi sang "${assetName}" (${newSc.sourceIn.toFixed(
                1
              )}s–${newSc.sourceOut.toFixed(1)}s${loopNote}).`
            );
          } else if (trimChanged) {
            onNotify?.(
              `Cảnh #${newSc.sceneOrder + 1}: đổi đoạn trích sang ${newSc.sourceIn.toFixed(
                2
              )}s–${newSc.sourceOut.toFixed(2)}s${loopNote}.`
            );
          } else {
            onNotify?.(
              `Cảnh #${newSc.sceneOrder + 1} đang khớp sát toàn bộ thời lượng video gốc nên không còn đoạn trích khác.`
            );
          }
        }
      } else if (action === 'regenerate_selected') {
        const firstSel = nextSeq.scenes.find((s) => selectedForRegenIds.has(s.sceneId));
        if (firstSel) {
          setActiveSceneId(firstSel.sceneId);
          setPlayheadTime(
            Number(
              (firstSel.timelineIn + Math.min(0.08, firstSel.duration * 0.15)).toFixed(3)
            )
          );
        }
        onNotify?.(
          `Đã làm mới ${selectedForRegenIds.size} cảnh đã chọn (Preview v${nextSeq.previewVersion}).`
        );
      }

      setHistory((prev) => [
        ...prev,
        {
          version: nextSeq.previewVersion,
          action,
          timestamp: Date.now(),
          summary: `Cập nhật preview v${nextSeq.previewVersion}`,
        },
      ]);
      setStatus('preview_ready');
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Không thể tạo lại phương án dựng.'
      );
    }
  };

  const handleAuditionPlayChange = useCallback((playing: boolean) => {
    if (playing) setIsPlaying(false);
  }, []);

  const allAvailableLuts = useMemo(
    () => [...getBuiltInLutAssets(), ...customDbLuts],
    [customDbLuts]
  );

  const mergedMedia = useMemo(() => {
    const map = new Map<string, MediaAsset>();
    for (const m of combinedMedia) map.set(m.id, m);
    for (const m of extraMediaAssets) {
      if (!map.has(m.id)) map.set(m.id, m);
    }
    return Array.from(map.values());
  }, [combinedMedia, extraMediaAssets]);

  // Independent Preview Compiled Clips + Studio Overlay/Title/LUT Layers
  const previewCompiled = useMemo(() => {
    if (!sequence) return null;
    return compileSequenceToTimelineClips(sequence, project, mediaMap);
  }, [sequence, project, mediaMap]);

  const mergedClips = useMemo(() => {
    const base = previewCompiled?.clips ?? [];
    return [
      ...base,
      ...customOverlayClips,
      ...(appliedLutClip ? [appliedLutClip] : []),
    ];
  }, [previewCompiled, customOverlayClips, appliedLutClip]);

  const effectiveTotalDuration = useMemo(() => {
    const maxClipEnd = mergedClips.reduce(
      (max, c) => Math.max(max, c.startTime + c.duration),
      0
    );
    return Math.max(5, sequence?.totalDuration ?? 0, maxClipEnd);
  }, [sequence?.totalDuration, mergedClips]);

  // Real-time Preview playback clock (supports both compiled sequence and empty canvas + overlays)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const totalDur = Math.max(0.5, effectiveTotalDuration);

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;
      setPlayheadTime((prev) => {
        const next = prev + dt;
        if (next >= totalDur) {
          setIsPlaying(false);
          return totalDur;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, effectiveTotalDuration]);

  // Active scene inspector helpers
  const activeScene = useMemo(() => {
    if (!sequence) return null;
    return (
      sequence.scenes.find((s) => s.sceneId === activeSceneId) ??
      sequence.scenes[0] ??
      null
    );
  }, [sequence, activeSceneId]);

  const activeSceneAsset = activeScene
    ? mediaMap.get(activeScene.sourceAssetId)
    : undefined;

  const updateSceneInPreview = (
    sceneId: string,
    updater: (scene: GeneratedMusicSyncSequence['scenes'][number]) => GeneratedMusicSyncSequence['scenes'][number]
  ) => {
    setSequence((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        previewVersion: prev.previewVersion + 1,
        scenes: prev.scenes.map((s) => (s.sceneId === sceneId ? updater(s) : s)),
      };
    });
  };

  const handleSwapSceneVideo = (sceneId: string, newSourceAssetId: string) => {
    if (!sequence) return;
    const target = sequence.scenes.find((s) => s.sceneId === sceneId);
    const nextAsset = mediaMap.get(newSourceAssetId);
    const nextAnalysis = videoAnalyses[newSourceAssetId];
    if (!target || !nextAsset) return;

    const fullCleanIvs = nextAnalysis
      ? getCleanVideoIntervals(nextAnalysis)
      : [{ start: 0, end: Math.max(0.1, nextAsset.duration) }];

    // Collect remaining free disjoint intervals on nextSourceAssetId (respecting all OTHER scenes)
    const otherSameVideo = sequence.scenes.filter(
      (s) => s.sceneId !== sceneId && s.sourceAssetId === newSourceAssetId
    );
    let freeIvs = fullCleanIvs.map((iv) => ({ ...iv }));
    for (const sc of otherSameVideo) {
      freeIvs = subtractUsedInterval(freeIvs, sc.sourceIn, sc.sourceOut);
    }

    const targetSpeed = Math.max(0.25, Math.min(4, target.speed ?? 1));
    const neededSpan = Number((target.duration * targetSpeed).toFixed(3));

    let pickedLoop = false;
    let picked = nextAnalysis
      ? pickBestCleanWindowInIntervals(
          nextAnalysis,
          freeIvs,
          neededSpan,
          sequence.editingStyle,
          target.sceneOrder,
          seedCounterRef.current + 1,
          newSourceAssetId === target.sourceAssetId ? target.sourceIn : undefined,
          true
        )
      : (() => {
          const fit = freeIvs.find((iv) => iv.end - iv.start >= neededSpan - 0.02);
          if (!fit) return null;
          return {
            sourceIn: fit.start,
            sourceOut: Number(Math.min(fit.end, fit.start + neededSpan).toFixed(3)),
            trimRegionLabel: 'Thủ công' as const,
          };
        })();

    // In Rhythm Sequencer mode, fall back cleanly to reusing clean intervals or auto-looping
    if (!picked && sequence.pacingMode === 'rhythm_sequence') {
      picked = nextAnalysis
        ? pickBestCleanWindowInIntervals(
            nextAnalysis,
            fullCleanIvs,
            neededSpan,
            sequence.editingStyle,
            target.sceneOrder,
            seedCounterRef.current + 2,
            undefined,
            false
          )
        : (() => {
            const fit = fullCleanIvs.find((iv) => iv.end - iv.start >= neededSpan - 0.02);
            if (!fit) return null;
            return {
              sourceIn: fit.start,
              sourceOut: Number(Math.min(fit.end, fit.start + neededSpan).toFixed(3)),
              trimRegionLabel: 'Thủ công' as const,
            };
          })();

      if (!picked && fullCleanIvs.length > 0) {
        const bestIv = [...fullCleanIvs].sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
        picked = {
          sourceIn: Number(bestIv.start.toFixed(3)),
          sourceOut: Number(bestIv.end.toFixed(3)),
          trimRegionLabel: 'Tự lặp',
        };
        pickedLoop = true;
      }
    }

    if (!picked) {
      setErrorMessage(
        `Video "${nextAsset.name}" không còn đoạn trống đủ ${neededSpan.toFixed(
          2
        )}s (do các cảnh khác đã dùng phần còn lại). Hãy chọn video khác hoặc chỉnh sửa độ dài trích.`
      );
      return;
    }

    setErrorMessage(null);
    updateSceneInPreview(sceneId, (sc) => ({
      ...sc,
      sourceAssetId: newSourceAssetId,
      sourceIn: picked!.sourceIn,
      sourceOut: picked!.sourceOut,
      loop: pickedLoop,
      trimRegionLabel: pickedLoop ? 'Tự lặp' : 'Thủ công',
      manuallyEdited: true,
    }));
  };

  const handleChangeSceneSourceIn = (sceneId: string, newSourceIn: number) => {
    if (!sequence) return;
    const sc = sequence.scenes.find((s) => s.sceneId === sceneId);
    const asset = sc ? mediaMap.get(sc.sourceAssetId) : undefined;
    if (!sc || !asset) return;
    const clipSpeed = Math.max(0.25, Math.min(4, sc.speed ?? 1));
    const neededSpan = Number((sc.duration * clipSpeed).toFixed(3));
    if (sc.loop || neededSpan > asset.duration + 0.02) {
      return;
    }
    const maxIn = Math.max(0, asset.duration - neededSpan);
    const clampedIn = Number(Math.max(0, Math.min(maxIn, newSourceIn)).toFixed(2));
    updateSceneInPreview(sceneId, (curr) => ({
      ...curr,
      sourceIn: clampedIn,
      sourceOut: Number(Math.min(asset.duration, clampedIn + neededSpan).toFixed(3)),
      loop: false,
      trimRegionLabel: 'Thủ công',
      manuallyEdited: true,
    }));
  };

  const handleChangeSceneSpeed = (sceneId: string, newSpeed: number) => {
    if (!sequence) return;
    const sc = sequence.scenes.find((s) => s.sceneId === sceneId);
    if (!sc) return;
    const asset = mediaMap.get(sc.sourceAssetId);
    const cleanSpeed = Number(Math.max(0.25, Math.min(2.5, newSpeed)).toFixed(2));
    const neededSpan = Number((sc.duration * cleanSpeed).toFixed(3));

    updateSceneInPreview(sceneId, (curr) => {
      if (!asset || asset.duration <= 0.1) {
        return {
          ...curr,
          speed: cleanSpeed,
          manuallyEdited: true,
        };
      }

      if (neededSpan <= asset.duration + 0.02) {
        const maxIn = Math.max(0, asset.duration - neededSpan);
        const nextIn = Number(Math.max(0, Math.min(maxIn, curr.sourceIn)).toFixed(3));
        const nextOut = Number(Math.min(asset.duration, nextIn + neededSpan).toFixed(3));
        return {
          ...curr,
          speed: cleanSpeed,
          sourceIn: nextIn,
          sourceOut: nextOut,
          loop: false,
          trimRegionLabel:
            curr.trimRegionLabel === 'Tự lặp' ? 'Thủ công' : curr.trimRegionLabel,
          manuallyEdited: true,
        };
      }

      return {
        ...curr,
        speed: cleanSpeed,
        sourceIn: 0,
        sourceOut: Number(Math.max(0.1, asset.duration).toFixed(3)),
        loop: true,
        trimRegionLabel: 'Tự lặp',
        manuallyEdited: true,
      };
    });
  };

  const pushUndoSnapshot = useCallback(() => {
    setUndoPast((prev) => [
      ...prev.slice(-24),
      {
        sequence,
        customOverlayClips,
        appliedLutClip,
        aspectRatio: config.aspectRatio,
      },
    ]);
    setUndoFuture([]);
  }, [sequence, customOverlayClips, appliedLutClip, config.aspectRatio]);

  const handleUndo = useCallback(() => {
    if (undoPast.length === 0) return;
    const prevSnap = undoPast[undoPast.length - 1];
    setUndoFuture((f) => [
      {
        sequence,
        customOverlayClips,
        appliedLutClip,
        aspectRatio: config.aspectRatio,
      },
      ...f.slice(0, 24),
    ]);
    setUndoPast((p) => p.slice(0, -1));
    setSequence(prevSnap.sequence);
    setCustomOverlayClips(prevSnap.customOverlayClips);
    setAppliedLutClip(prevSnap.appliedLutClip);
    setConfig((c) => ({ ...c, aspectRatio: prevSnap.aspectRatio }));
  }, [undoPast, sequence, customOverlayClips, appliedLutClip, config.aspectRatio]);

  const handleRedo = useCallback(() => {
    if (undoFuture.length === 0) return;
    const nextSnap = undoFuture[0];
    setUndoPast((p) => [
      ...p.slice(-24),
      {
        sequence,
        customOverlayClips,
        appliedLutClip,
        aspectRatio: config.aspectRatio,
      },
    ]);
    setUndoFuture((f) => f.slice(1));
    setSequence(nextSnap.sequence);
    setCustomOverlayClips(nextSnap.customOverlayClips);
    setAppliedLutClip(nextSnap.appliedLutClip);
    setConfig((c) => ({ ...c, aspectRatio: nextSnap.aspectRatio }));
  }, [undoFuture, sequence, customOverlayClips, appliedLutClip, config.aspectRatio]);

  const handleUpdateClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, recordHistory = true) => {
      if (recordHistory) pushUndoSnapshot();
      if (appliedLutClip && appliedLutClip.id === clipId) {
        setAppliedLutClip((prev) =>
          prev ? ({ ...prev, ...patch } as AdjustmentClip) : prev
        );
        return;
      }
      const inCustom = customOverlayClips.some((c) => c.id === clipId);
      if (inCustom) {
        setCustomOverlayClips((prev) =>
          prev.map((c) => (c.id === clipId ? ({ ...c, ...patch } as TimelineClip) : c))
        );
        return;
      }
      // If clip belongs to compiled sequence video scene (e.g. muted, speed, sourceAssetId)
      if (sequence && previewCompiled) {
        const compiledClip = previewCompiled.clips.find((c) => c.id === clipId);
        if (compiledClip?.type === 'video') {
          const sceneMatch = sequence.scenes.find(
            (s) => Math.abs(s.timelineIn - compiledClip.startTime) < 0.04
          );
          if (sceneMatch) {
            if (typeof (patch as { muted?: boolean }).muted === 'boolean') {
              updateSceneInPreview(sceneMatch.sceneId, (sc) => ({
                ...sc,
                muteOriginalAudio: Boolean((patch as { muted?: boolean }).muted),
                manuallyEdited: true,
              }));
            }
            if (typeof (patch as { speed?: number }).speed === 'number') {
              handleChangeSceneSpeed(sceneMatch.sceneId, (patch as { speed: number }).speed);
            }
            if (typeof (patch as { mediaId?: string }).mediaId === 'string') {
              handleSwapSceneVideo(sceneMatch.sceneId, (patch as { mediaId: string }).mediaId);
            }
          }
        }
      }
    },
    [
      pushUndoSnapshot,
      appliedLutClip,
      customOverlayClips,
      sequence,
      previewCompiled,
    ]
  );

  const handleDuplicateClip = useCallback(
    (clipId: string) => {
      const src = customOverlayClips.find((c) => c.id === clipId);
      if (!src) return;
      pushUndoSnapshot();
      const copy: TimelineClip = {
        ...src,
        id: generateId(src.type),
        name: `${src.name} (Bản sao)`,
        startTime: roundTime(src.startTime + 0.4),
      };
      setCustomOverlayClips((prev) => [...prev, copy]);
      setSelectedClipIds([copy.id]);
    },
    [customOverlayClips, pushUndoSnapshot]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      if (appliedLutClip?.id === clipId) {
        pushUndoSnapshot();
        setAppliedLutClip(null);
        setSelectedClipIds([]);
        return;
      }
      if (customOverlayClips.some((c) => c.id === clipId)) {
        pushUndoSnapshot();
        setCustomOverlayClips((prev) => prev.filter((c) => c.id !== clipId));
        setSelectedClipIds([]);
      }
    },
    [appliedLutClip, customOverlayClips, pushUndoSnapshot]
  );

  const handleMoveClipOrder = useCallback(
    (clipId: string, dir: 'up' | 'down') => {
      const idx = customOverlayClips.findIndex((c) => c.id === clipId);
      if (idx < 0) return;
      const target = dir === 'up' ? idx - 1 : idx + 1;
      if (target < 0 || target >= customOverlayClips.length) return;
      pushUndoSnapshot();
      setCustomOverlayClips((prev) => {
        const next = [...prev];
        const [item] = next.splice(idx, 1);
        next.splice(target, 0, item);
        return next;
      });
    },
    [customOverlayClips, pushUndoSnapshot]
  );

  const ensureExtraAsset = useCallback((asset: MediaAsset) => {
    setExtraMediaAssets((prev) =>
      prev.some((m) => m.id === asset.id) ? prev : [...prev, asset]
    );
  }, []);

  const overlayPool = useMemo<BatchOverlayOption[]>(
    () =>
      brandAssets
        .filter((b) => b.mediaType === 'video' || b.mediaType === 'image')
        .map((b) => {
          const isVid = b.mediaType === 'video';
          const dur = b.duration || 5;
          return {
            choiceId: b.id,
            sourceType: 'brand_asset' as const,
            label: b.name,
            duration: dur,
            isVideo: isVid,
            mediaAsset: {
              id: b.id,
              name: b.name,
              type: isVid ? 'video' : 'image',
              mimeType: b.mimeType || (isVid ? 'video/mp4' : 'image/png'),
              size: b.size || 0,
              duration: dur,
              width: b.width,
              height: b.height,
              thumbnailUrl: b.objectUrl,
              objectUrl: b.objectUrl,
              blob: b.blob,
              createdAt: b.createdAt || Date.now(),
              isBrandAsset: true,
            },
          };
        }),
    [brandAssets]
  );

  const musicPool = useMemo<BatchMusicOption[]>(
    () =>
      audioAssets.map((a) => ({
        choiceId: a.id,
        sourceType: 'project_media' as const,
        label: a.name,
        mediaAsset: a,
      })),
    [audioAssets]
  );

  const lutPool = useMemo<BatchLutOption[]>(
    () =>
      allAvailableLuts.map((l) => {
        const isBuiltin = l.id.startsWith('lut_preset_');
        return {
          choiceId: l.id,
          sourceType: isBuiltin ? ('builtin' as const) : ('custom_db' as const),
          label: l.name,
          description: l.title || l.name,
          lut: l,
        };
      }),
    [allAvailableLuts]
  );

  const handleInsertTitleTemplate = useCallback(
    (tpl: TitleDesignTemplate, atTime?: number) => {
      pushUndoSnapshot();
      const clip = buildEditableTitleClipFromTemplate(
        tpl,
        atTime ?? playheadTime,
        config.aspectRatio
      );
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn Title "${tpl.name}" lên Canvas & Timeline.`);
    },
    [pushUndoSnapshot, playheadTime, config.aspectRatio, onNotify]
  );

  const handleInsertMotionTemplate = useCallback(
    (tpl: UniversalMotionTemplate, atTime?: number) => {
      pushUndoSnapshot();
      const clip = buildEditableMotionTitleClipFromUniversal(
        tpl,
        atTime ?? playheadTime,
        config.aspectRatio
      );
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn Motion Title "${tpl.metadata.name}" lên Canvas & Timeline.`);
    },
    [pushUndoSnapshot, playheadTime, config.aspectRatio, onNotify]
  );

  const handleInsertOverlayOption = useCallback(
    (opt: BatchOverlayOption, atTime?: number) => {
      pushUndoSnapshot();
      ensureExtraAsset(opt.mediaAsset);
      const clip = buildOverlayClipFromMediaAsset(opt.mediaAsset, atTime ?? playheadTime, {
        trackId: 'track_overlay_fx',
        blendMode: 'screen',
        scale: 100,
        namePrefix: 'MOV',
      });
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn Overlay "${opt.label}" lên Canvas.`);
    },
    [pushUndoSnapshot, ensureExtraAsset, playheadTime, onNotify]
  );

  const handleInsertLogo = useCallback(
    (logo: BrandLogoAsset, atTime?: number) => {
      pushUndoSnapshot();
      const asset = brandLogoToMediaAsset(logo);
      ensureExtraAsset(asset);
      const clip = buildOverlayClipFromMediaAsset(asset, atTime ?? playheadTime, {
        trackId: 'track_overlay',
        x: 84,
        y: 14,
        scale: 28,
        namePrefix: 'Logo',
      });
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn Logo "${logo.name}" lên Canvas.`);
    },
    [pushUndoSnapshot, ensureExtraAsset, playheadTime, onNotify]
  );

  const handleInsertBrandAssetItem = useCallback(
    (item: BrandAssetItem, atTime?: number) => {
      pushUndoSnapshot();
      const isVid = item.mediaType === 'video';
      const asset: MediaAsset = {
        id: `brand_${item.id}`,
        name: item.name,
        type: isVid ? 'video' : 'image',
        mimeType: item.mimeType || 'image/png',
        size: item.size || 0,
        duration: item.duration || 5,
        width: item.width,
        height: item.height,
        thumbnailUrl: item.objectUrl,
        objectUrl: item.objectUrl,
        blob: item.blob,
        createdAt: item.createdAt || Date.now(),
        isBrandAsset: true,
      };
      ensureExtraAsset(asset);
      const clip = buildOverlayClipFromMediaAsset(asset, atTime ?? playheadTime, {
        trackId: isVid ? 'track_overlay_fx' : 'track_overlay',
        scale: isVid ? 100 : 42,
      });
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn "${item.name}" lên Canvas.`);
    },
    [pushUndoSnapshot, ensureExtraAsset, playheadTime, onNotify]
  );

  const handleSelectLutOption = useCallback(
    (opt: BatchLutOption) => {
      pushUndoSnapshot();
      const adj: AdjustmentClip = {
        id: appliedLutClip?.id || generateId('lut'),
        trackId: 'track_effects',
        type: 'adjustment',
        name: `LUT: ${opt.label}`,
        startTime: 0,
        duration: effectiveTotalDuration,
        inPoint: 0,
        outPoint: effectiveTotalDuration,
        opacity: 1,
        fadeIn: 0,
        fadeOut: 0,
        gaussianBlur: 0,
        colorAdjustments: appliedLutClip?.colorAdjustments ?? {
          ...DEFAULT_COLOR_ADJUSTMENTS,
        },
        lut: {
          lutId: opt.lut.id,
          enabled: true,
          intensity: appliedLutClip?.lut?.intensity ?? 0.78,
        },
      };
      setAppliedLutClip(adj);
      setSelectedClipIds([adj.id]);
      onNotify?.(`Đã áp dụng LUT "${opt.label}".`);
    },
    [pushUndoSnapshot, appliedLutClip, effectiveTotalDuration, onNotify]
  );

  const handleInsertShape = useCallback(
    async (presetKind: string, atTime?: number) => {
      const preset = SHAPE_PRESETS.find((s) => s.kind === presetKind);
      if (!preset) return;
      pushUndoSnapshot();
      const { clip, asset } = await buildShapeOverlayClip(preset, atTime ?? playheadTime);
      ensureExtraAsset(asset);
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn hình khối "${preset.label}".`);
    },
    [pushUndoSnapshot, playheadTime, ensureExtraAsset, onNotify]
  );

  const handleInsertBackground = useCallback(
    async (bgId: string, atTime?: number) => {
      const bg = STUDIO_BACKGROUND_PRESETS.find((b) => b.id === bgId);
      if (!bg) return;
      pushUndoSnapshot();
      const { clip, asset } = await buildBackgroundOverlayClip(
        bg,
        atTime ?? playheadTime,
        Math.min(10, effectiveTotalDuration)
      );
      ensureExtraAsset(asset);
      setCustomOverlayClips((prev) => [...prev, clip]);
      setSelectedClipIds([clip.id]);
      onNotify?.(`Đã chèn nền "${bg.label}".`);
    },
    [pushUndoSnapshot, playheadTime, effectiveTotalDuration, ensureExtraAsset, onNotify]
  );

  const handleDropAssetPayload = useCallback(
    (payload: StudioDragAssetPayload, atTime?: number) => {
      const time = atTime ?? playheadTime;
      if (payload.kind === 'title_template') {
        const tpl = titleTemplates.find((t) => t.id === payload.id);
        if (tpl) handleInsertTitleTemplate(tpl, time);
      } else if (payload.kind === 'motion_title') {
        const tpl = listAllUniversalTemplates(true).find((t) => t.metadata.id === payload.id);
        if (tpl) handleInsertMotionTemplate(tpl, time);
      } else if (payload.kind === 'mov') {
        const ov = overlayPool.find((o) => o.choiceId === payload.id);
        if (ov) handleInsertOverlayOption(ov, time);
      } else if (payload.kind === 'logo') {
        const lg = brandLogos.find((l) => l.id === payload.id);
        if (lg) handleInsertLogo(lg, time);
      } else if (payload.kind === 'music') {
        setConfig((prev) => ({ ...prev, musicAssetId: payload.id }));
        setMusicTrim(null);
        onNotify?.(`Đã chọn nhạc nền "${payload.label || 'Audio'}".`);
      } else if (payload.kind === 'lut') {
        const lut = lutPool.find((l) => l.choiceId === payload.id);
        if (lut) handleSelectLutOption(lut);
      } else if (payload.kind === 'shape') {
        void handleInsertShape(payload.id, time);
      } else if (payload.kind === 'background') {
        void handleInsertBackground(payload.id, time);
      } else if (payload.kind === 'media') {
        handleToggleSourceVideo(payload.id);
      }
    },
    [
      playheadTime,
      titleTemplates,
      overlayPool,
      brandLogos,
      lutPool,
      handleInsertTitleTemplate,
      handleInsertMotionTemplate,
      handleInsertOverlayOption,
      handleInsertLogo,
      handleSelectLutOption,
      handleInsertShape,
      handleInsertBackground,
      onNotify,
    ]
  );

  const handleSaveClipAsTemplate = useCallback(
    async (clip: TimelineClip) => {
      if (clip.type !== 'text') return;
      try {
        const res = await saveClipBackToCanonicalTemplateRepo(clip);
        onNotify?.(
          res.kind === 'motion_title'
            ? `Đã lưu Motion Title "${res.name}" vào kho mẫu chính.`
            : `Đã lưu Title "${res.name}" vào kho mẫu chính.`
        );
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Không thể lưu vào kho mẫu.');
      }
    },
    [onNotify]
  );

  const handleDownloadSyncedVideo = () => {
    if (!onExportPreview || mergedClips.length === 0) return;
    setIsPlaying(false);
    setStopAuditionSignal((s) => s + 1);

    const usedMediaIds = new Set(
      mergedClips.map((c) => c.mediaId).filter((id): id is string => Boolean(id))
    );
    const usedMedia = mergedMedia.filter((m) => usedMediaIds.has(m.id));
    const activeRatio = sequence?.aspectRatio || config.aspectRatio;
    const targetDims = resolveExportDimensions(activeRatio, selectedExportResolution);

    const trackPrefix = 'Auto Beat';

    const exportProj: ProjectState = {
      ...project,
      id: `music_sync_export_${Date.now().toString(36)}`,
      name: `${workspaceTitle || trackPrefix} - ${selectedExportResolution.toUpperCase()}`,
      aspectRatio: activeRatio,
      fps: sequence?.fps || project.fps || 30,
      resolution: targetDims,
      media: usedMedia,
      tracks: studioTracks,
      clips: mergedClips,
      updatedAt: Date.now(),
    };
    onExportPreview(exportProj, selectedExportResolution);
  };

  const handleApplyToTimeline = async () => {
    if (!sequence || !previewCompiled) return;

    const missingNames: string[] = [];
    if (sequence.musicAssetId && !mediaMap.has(sequence.musicAssetId)) {
      missingNames.push('Nhạc nền');
    }
    for (const sc of sequence.scenes) {
      if (!mediaMap.has(sc.sourceAssetId)) {
        missingNames.push(`Cảnh #${sc.sceneOrder + 1}`);
      }
    }
    if (missingNames.length > 0) {
      setStatus('failed');
      setErrorMessage(
        `Không thể Apply vì thiếu tệp media nguồn: ${missingNames.join(', ')}.`
      );
      return;
    }

    setStatus('applying');
    setIsPlaying(false);

    const extraAssetsToEnsure: MediaAsset[] = [];
    const projectIds = new Set(project.media.map((m) => m.id));
    for (const asset of mergedMedia) {
      if (!projectIds.has(asset.id)) {
        extraAssetsToEnsure.push(asset);
      }
    }

    await clearMusicSyncPreviewDraft();
    setStatus('completed');
    onApplySequence(
      sequence,
      {
        ...previewCompiled,
        clips: mergedClips,
      },
      extraAssetsToEnsure
    );
  };

  const hasManualEdits = Boolean(sequence?.scenes.some((s) => s.manuallyEdited));
  const isBusy =
    status === 'analyzing_music' ||
    status === 'analyzing_videos' ||
    status === 'generating' ||
    status === 'applying';

  useEffect(() => {
    if (!isBusy) {
      genTimingRef.current = null;
      return;
    }
    const id = window.setInterval(() => {
      setProgressTick((t) => (t + 1) % 100000);
    }, 200);
    return () => window.clearInterval(id);
  }, [isBusy]);

  const overallProgress = useMemo(() => {
    if (!isBusy) {
      return { percent: 0, etaText: '', phaseLabel: '' };
    }
    const now = performance.now();
    const timing = genTimingRef.current;
    const elapsedMs = Math.max(0, now - (timing?.startedAt ?? now));
    const musicNeeded = Boolean(timing?.musicNeeded);
    const totalVids = timing?.videoTotalCount ?? videoProgress.total ?? 0;
    const doneVids = timing?.videoCompletedCount ?? videoProgress.completed ?? 0;

    let rawFraction = 0.05;
    let phaseLabel = 'Đang phân tích...';

    if (status === 'analyzing_music') {
      const musicWeight = musicNeeded ? (totalVids > 0 ? 0.25 : 0.94) : 0.08;
      const mp = Math.max(5, Math.min(100, musicProgress.percent));
      const timeCreep =
        timing && musicNeeded
          ? Math.min(
              0.92,
              1 - Math.exp(-elapsedMs / Math.max(1500, timing.musicEstimatedMs * 0.85))
            )
          : 0;
      const musicFrac = Math.max(mp / 100, timeCreep * 0.9);
      rawFraction = musicFrac * musicWeight;
      phaseLabel = 'Đang phân tích nhịp nhạc';
    } else if (status === 'analyzing_videos') {
      const baseFrac = musicNeeded ? 0.25 : 0.06;
      const spanFrac = 0.67;
      if (totalVids > 0) {
        const stepEstMs = Math.max(
          1500,
          (timing?.videoEstimatedTotalMs || totalVids * 2500) / totalVids
        );
        const sinceLast = Math.max(0, now - (timing?.lastProgressChangeAt ?? now));
        const intraStep =
          (1 - Math.exp(-sinceLast / (stepEstMs * 0.85))) * 0.85 * (1 / totalVids);
        const videoFrac = Math.min(0.99, doneVids / totalVids + intraStep);
        rawFraction = baseFrac + spanFrac * videoFrac;
        phaseLabel = `Phân tích video (${Math.min(doneVids + 1, totalVids)}/${totalVids})`;
      } else {
        rawFraction = baseFrac + spanFrac;
        phaseLabel = 'Đang kiểm tra video';
      }
    } else if (status === 'generating') {
      rawFraction = 0.95;
      phaseLabel = 'Đang ghép phương án';
    } else if (status === 'applying') {
      rawFraction = 0.97;
      phaseLabel = 'Đang áp dụng Timeline';
    }

    const percent = Math.min(99, Math.max(4, Math.round(rawFraction * 100)));

    const initialTotalMs =
      (musicNeeded ? timing?.musicEstimatedMs || 3000 : 250) +
      (timing?.videoEstimatedTotalMs || 0) +
      450;

    let blendedTotalMs = Math.max(initialTotalMs, elapsedMs + 1000);
    if (rawFraction >= 0.2 && elapsedMs >= 1200) {
      const observedTotalMs = elapsedMs / rawFraction;
      const obsWeight = Math.min(0.82, rawFraction);
      blendedTotalMs = initialTotalMs * (1 - obsWeight) + observedTotalMs * obsWeight;
    }

    let remainingMs = Math.max(1000, blendedTotalMs - elapsedMs);
    if (status === 'generating' || status === 'applying') {
      remainingMs = Math.min(remainingMs, 1500);
    }

    const remSec = Math.max(1, Math.ceil(remainingMs / 1000));
    const etaText =
      remSec >= 60
        ? `${Math.floor(remSec / 60)}:${(remSec % 60).toString().padStart(2, '0')}`
        : `${remSec}s`;

    return { percent, etaText, phaseLabel };
  }, [
    isBusy,
    status,
    musicProgress.percent,
    videoProgress.completed,
    videoProgress.total,
    progressTick,
  ]);

  const usedSourceIdsSet = useMemo(() => {
    if (!sequence) return new Set<string>();
    return new Set(sequence.scenes.map((s) => s.sourceAssetId));
  }, [sequence]);

  const selectedClip = useMemo(
    () => mergedClips.find((c) => selectedClipIds.includes(c.id)) ?? null,
    [mergedClips, selectedClipIds]
  );

  const mediaItemsForBrowser = useMemo<UnifiedMediaBrowserItem[]>(
    () =>
      videoAssets.map((v) => ({
        id: v.id,
        name: v.name,
        type: 'video',
        duration: v.duration,
        thumbnailUrl: v.thumbnailUrl,
        selected: config.selectedSourceIds.includes(v.id),
      })),
    [videoAssets, config.selectedSourceIds]
  );

  const modeSwitcherSlot = hideBatchModeSwitcher ? undefined : (
    <div className="inline-flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1]">
      <button
        type="button"
        disabled={isBusy}
        onClick={() => handleSwitchProCutMode('batch')}
        title="Dựng hàng loạt 1–30 video"
        className={`h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
          proCutMode === 'batch'
            ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
            : 'text-[#9CA3AF] hover:text-white'
        }`}
      >
        Batch
      </button>
      <button
        type="button"
        disabled={isBusy}
        onClick={() => handleSwitchProCutMode('auto_beat')}
        title="Phân tích beat nhạc tự động (Web Audio DSP)"
        className={`h-6 px-2.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
          proCutMode === 'auto_beat'
            ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
            : 'text-[#9CA3AF] hover:text-white'
        }`}
      >
        Auto Beat
      </button>
    </div>
  );

  const profileVariantsModal = profileVariantsOpen ? (
    <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-[1440px] h-[92vh] rounded-2xl bg-[#0B0C0E] border border-white/15 flex flex-col overflow-hidden shadow-2xl">
        <div className="px-4 py-2.5 border-b border-white/10 flex items-center justify-between bg-[#14161B]">
          <span className="text-xs font-bold text-[#F5F5F7]">Quản lý Profile Dựng Video</span>
          <button
            type="button"
            onClick={() => setProfileVariantsOpen(false)}
            className="h-7 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white cursor-pointer"
          >
            Đóng
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden">
          <ProfileStudioWorkspace
            legacyProfiles={rhythmProfiles}
            brandAssets={brandAssets}
            onApplyToBatch={(profile) => {
              const firstRatio = getEnabledAspectRatiosForProfile(profile)[0] || '9:16';
              setConfig((prev) => ({
                ...prev,
                aspectRatio: firstRatio,
              }));
              setProfileVariantsOpen(false);
              onNotify?.(`Đã áp dụng tỷ lệ ${firstRatio} từ Profile "${profile.name}".`);
            }}
            onNotify={(kind, text) => onNotify?.(kind === 'err' ? `Lỗi: ${text}` : text)}
          />
        </div>
      </div>
    </div>
  ) : null;

  // Batch mode hands Studio Shell control to BatchRhythmStudio
  if (proCutMode === 'batch') {
    return (
      <>
        <BatchRhythmStudio
          project={project}
          sourceVideoAssets={videoAssets}
          audioAssets={audioAssets}
          rhythmProfiles={rhythmProfiles}
          videoAnalyses={videoAnalyses}
          onUpdateVideoAnalyses={setVideoAnalyses}
          onImportMediaAssets={onImportMediaAssets}
          onOpenManageRhythmProfiles={onOpenManageRhythmProfiles}
          onOpenTimelineWithProject={onOpenProjectInTimeline}
          onBackToEditor={onBackToEditor}
          backLabel={backLabel}
          onOpenProfileVariants={() => setProfileVariantsOpen(true)}
          modeSlot={modeSwitcherSlot}
          onNotify={onNotify}
        />
        {profileVariantsModal}
      </>
    );
  }

  // Right Panel default configuration sections (Auto Beat mode, when no clip is selected)
  const rightConfigPanel = (
    <div className="p-3 space-y-3 text-xs">
      {/* 1. Music & Smart Trim */}
      <section className="rounded-lg bg-[#14171F] border border-white/[0.08] p-2.5 space-y-2.5">
          <div className="flex items-center justify-between gap-1.5 flex-wrap">
            <span className="font-semibold text-zinc-100 flex items-center gap-1.5">
              <Music className="w-3.5 h-3.5 text-[#E4B872]" />
              <span>1. Nhạc nền &amp; Cắt đoạn</span>
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setProfileVariantsOpen(true)}
                className="h-6 px-2 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[10.5px] font-semibold text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3 h-3 text-[#D4A359]" />
                <span>Profile Dựng Video</span>
              </button>
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Upload className="w-3 h-3 text-[#E4B872]" />
                <span>Tải nhạc</span>
              </button>
            </div>
          </div>

          <select
            value={config.musicAssetId || ''}
            onChange={(e) => {
              const nextId = e.target.value || null;
              setConfig((prev) => ({ ...prev, musicAssetId: nextId }));
              setMusicTrim(null);
              setErrorMessage(null);
            }}
            className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-xs text-zinc-100"
          >
            <option value="">-- Chọn tệp nhạc nền --</option>
            {audioAssets.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({formatDurationMMSS(a.duration)})
              </option>
            ))}
          </select>

          {selectedMusicAsset && (
            <button
              type="button"
              disabled={isBusy}
              onClick={handleAnalyzeMusicOnly}
              className={`w-full h-8 px-2.5 rounded border text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                activeMusicAnalysis
                  ? 'bg-emerald-500/12 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#D4A359]/15 border-[#D4A359]/60 text-[#E4B872] hover:bg-[#D4A359]/25'
              }`}
            >
              {status === 'analyzing_music' ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Đang phân tích nhịp...</span>
                </>
              ) : activeMusicAnalysis ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{activeMusicAnalysis.bpm} BPM · Sẵn sàng cắt đoạn</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Phân tích nhịp nhạc</span>
                </>
              )}
            </button>
          )}

          {selectedMusicAsset && activeMusicAnalysis && (
            <div className="rounded bg-[#0B0C0E] border border-white/[0.08] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowTrimPanelWithSequence((v) => !v)}
                className="w-full h-7 px-2.5 flex items-center justify-between text-[11px] text-zinc-200 hover:bg-white/[0.03] cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5 truncate">
                  <Scissors className="w-3 h-3 text-[#E4B872]" />
                  <span>
                    Smart Trim:{' '}
                    {musicTrim ? formatDurationMMSS(musicTrim.selectedDuration) : 'Toàn bài'}
                  </span>
                </span>
                {showTrimPanelWithSequence ? (
                  <ChevronUp className="w-3.5 h-3.5 text-[#E4B872]" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5 text-[#E4B872]" />
                )}
              </button>
              {(!sequence || showTrimPanelWithSequence) && (
                <div className="border-t border-white/[0.08]">
                  <MusicTrimPreviewPanel
                    musicAsset={selectedMusicAsset}
                    musicAnalysis={activeMusicAnalysis}
                    trimRegion={musicTrim}
                    selectedPreset={activeDurationPreset}
                    customTargetSec={activeCustomTargetSec}
                    externalStopSignal={stopAuditionSignal}
                    onChangePreset={(p) => applyDurationChoiceToTrim(p, activeCustomTargetSec)}
                    onChangeCustomDuration={(sec) => applyDurationChoiceToTrim('custom', sec)}
                    onSelectCandidate={(reg) => setMusicTrim(reg)}
                    onManualTrimChange={handleManualTrimChange}
                    onResetToSmartTrim={handleResetToSmartTrim}
                    onAuditionPlayChange={handleAuditionPlayChange}
                    compact
                  />
                </div>
              )}
            </div>
          )}
        </section>

      {/* 2. Source Videos Summary + Quick Toggle List */}
      <section className="rounded-lg bg-[#14171F] border border-white/[0.08] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="font-semibold text-zinc-100 flex items-center gap-1.5">
            <Film className="w-3.5 h-3.5 text-[#E4B872]" />
            <span>
              Video nguồn ({config.selectedSourceIds.length}/{videoAssets.length})
            </span>
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLeftTab('media')}
              className="h-6 px-2 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[10.5px] text-zinc-300 cursor-pointer"
            >
              Mở kho
            </button>
            <button
              type="button"
              onClick={() => videoInputRef.current?.click()}
              className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
            >
              <Upload className="w-3 h-3 text-[#E4B872]" />
              <span>Thêm</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => handleChangeSelectionMode('auto')}
            className={`h-7 rounded text-[11px] cursor-pointer ${
              config.selectionMode === 'auto'
                ? 'bg-[#D4A359] text-black font-semibold'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Tự chọn cảnh đẹp
          </button>
          <button
            type="button"
            onClick={() => handleChangeSelectionMode('manual')}
            className={`h-7 rounded text-[11px] cursor-pointer ${
              config.selectionMode === 'manual'
                ? 'bg-[#D4A359] text-black font-semibold'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            Dùng hết video chọn
          </button>
        </div>

        {videoAssets.length > 0 && (
          <div className="max-h-40 overflow-y-auto space-y-1 pr-0.5">
            {(config.smartOrder
              ? videoAssets
              : [
                  ...config.selectedSourceIds
                    .map((id) => mediaMap.get(id))
                    .filter((v): v is MediaAsset => Boolean(v && v.type === 'video')),
                  ...videoAssets.filter((v) => !config.selectedSourceIds.includes(v.id)),
                ]
            ).map((vid) => {
              const isSelected = config.selectedSourceIds.includes(vid.id);
              const orderIdx = config.selectedSourceIds.indexOf(vid.id);
              return (
                <div
                  key={vid.id}
                  onClick={() => handleToggleSourceVideo(vid.id)}
                  className={`flex items-center gap-2 p-1.5 rounded border cursor-pointer ${
                    isSelected
                      ? 'bg-[#D4A359]/10 border-[#D4A359]/45 text-white'
                      : 'bg-[#0B0C0E] border-white/[0.07] text-zinc-400 hover:border-white/20'
                  }`}
                >
                  <div className="w-9 h-6 rounded bg-black/50 overflow-hidden shrink-0">
                    {vid.thumbnailUrl && (
                      <img
                        src={vid.thumbnailUrl}
                        alt={vid.name}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium truncate">{vid.name}</div>
                    <div className="text-[10px] font-mono-tabular text-zinc-400">
                      {vid.duration.toFixed(1)}s
                    </div>
                  </div>
                  {isSelected && !config.smartOrder && (
                    <div className="flex items-center gap-0.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        disabled={orderIdx <= 0}
                        onClick={() => handleMoveSourceVideo(vid.id, -1)}
                        className="p-0.5 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30"
                      >
                        <ArrowUp className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        disabled={orderIdx >= config.selectedSourceIds.length - 1}
                        onClick={() => handleMoveSourceVideo(vid.id, 1)}
                        className="p-0.5 rounded bg-white/5 hover:bg-white/15 disabled:opacity-30"
                      >
                        <ArrowDown className="w-3 h-3" />
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    disabled={isBusy || replacingVideoId !== null}
                    onClick={(e) => handleTriggerReplaceVideo(vid.id, e)}
                    title="Thay thế video này"
                    className="p-1 rounded bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 cursor-pointer"
                  >
                    <ArrowLeftRight className="w-3 h-3" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 3. Style (Auto Beat) */}
      <section className="rounded-lg bg-[#14171F] border border-white/[0.08] p-2.5 space-y-2">
          <div className="text-[11px] font-semibold text-zinc-200">Phong cách dựng nhịp</div>
          <div className="grid grid-cols-2 gap-1.5">
            {STYLE_OPTIONS.map((style) => {
              const active = config.editingStyle === style.id;
              return (
                <button
                  key={style.id}
                  type="button"
                  title={style.detail}
                  onClick={() => setConfig((prev) => ({ ...prev, editingStyle: style.id }))}
                  className={`p-2 rounded border text-left transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D4A359]/14 border-[#D4A359] text-white'
                      : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-300 hover:border-white/20'
                  }`}
                >
                  <div className="text-[11px] font-semibold">{style.label}</div>
                  <div className="text-[10px] text-[#E4B872] truncate">{style.tagline}</div>
                </button>
              );
            })}
          </div>
        </section>

      {/* 4. Advanced Settings (Collapsed by Default) */}
      <section className="rounded-lg bg-[#14171F] border border-white/[0.08] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full h-8 px-2.5 flex items-center justify-between text-[11px] font-semibold text-zinc-300 hover:text-white cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#E4B872]" />
            <span>Tùy chỉnh nâng cao</span>
          </span>
          {showAdvanced ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showAdvanced && (
          <div className="p-2.5 pt-1 border-t border-white/[0.06] space-y-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-zinc-300">Số cảnh (5–60)</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        userEditedSceneCountRef.current = false;
                        const rec = getRecommendedSceneCount(
                          musicTrim?.selectedDuration ??
                            activeMusicAnalysis?.duration ??
                            selectedMusicAsset?.duration ??
                            30,
                          config.editingStyle,
                          selectedSourceVideos.length
                        );
                        setConfig((prev) => ({ ...prev, sceneCount: rec }));
                      }}
                      className="text-[10px] text-[#E4B872] hover:underline mr-1 cursor-pointer"
                    >
                      Đề xuất
                    </button>
                    <input
                      type="number"
                      min={5}
                      max={60}
                      value={config.sceneCount}
                      onChange={(e) => {
                        userEditedSceneCountRef.current = true;
                        setConfig((prev) => ({
                          ...prev,
                          sceneCount: Math.max(5, Math.min(60, Number(e.target.value) || 5)),
                        }));
                      }}
                      className="w-14 h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-center text-white"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="text-zinc-300">Thời lượng cảnh</span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={() => setConfig((p) => ({ ...p, shotDurationMode: 'auto' }))}
                        className={`px-2 py-0.5 rounded text-[10px] cursor-pointer ${
                          config.shotDurationMode === 'auto'
                            ? 'bg-[#D4A359] text-black font-semibold'
                            : 'bg-[#0B0C0E] text-zinc-400'
                        }`}
                      >
                        Tự động
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfig((p) => ({
                            ...p,
                            shotDurationMode: 'custom',
                            minShotDuration: resolvedBounds.minShot,
                            maxShotDuration: resolvedBounds.maxShot,
                          }))
                        }
                        className={`px-2 py-0.5 rounded text-[10px] cursor-pointer ${
                          config.shotDurationMode === 'custom'
                            ? 'bg-[#D4A359] text-black font-semibold'
                            : 'bg-[#0B0C0E] text-zinc-400'
                        }`}
                      >
                        Tùy chỉnh
                      </button>
                    </div>
                  </div>
                  {config.shotDurationMode === 'custom' && (
                    <div className="grid grid-cols-2 gap-1.5">
                      <input
                        type="number"
                        step={0.1}
                        min={0.25}
                        max={15}
                        value={config.minShotDuration}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            minShotDuration: Math.max(0.25, Number(e.target.value) || 0.5),
                          }))
                        }
                        className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white"
                      />
                      <input
                        type="number"
                        step={0.1}
                        min={0.4}
                        max={30}
                        value={config.maxShotDuration}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            maxShotDuration: Math.max(0.4, Number(e.target.value) || 2),
                          }))
                        }
                        className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white"
                      />
                    </div>
                  )}
                </div>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-zinc-300" title="Dùng chỉ số chuyển động & ánh sáng để sắp xếp cảnh">
                Smart Order (Sắp xếp thông minh)
              </span>
              <input
                type="checkbox"
                checked={config.smartOrder}
                onChange={(e) => setConfig((p) => ({ ...p, smartOrder: e.target.checked }))}
                className="accent-[#D4A359]"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-zinc-300">Tắt âm gốc video nguồn</span>
              <input
                type="checkbox"
                checked={config.muteOriginalAudio}
                onChange={(e) => setConfig((p) => ({ ...p, muteOriginalAudio: e.target.checked }))}
                className="accent-[#D4A359]"
              />
            </label>

            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-zinc-300">Ưu tiên Strong Beat &amp; Bar</span>
              <input
                type="checkbox"
                checked={config.strongBeatPriority}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, strongBeatPriority: e.target.checked }))
                }
                className="accent-[#D4A359]"
              />
            </label>
            <label className="flex items-center justify-between gap-2 cursor-pointer">
              <span className="text-zinc-300">Phân bổ nhịp thích ứng</span>
              <input
                type="checkbox"
                checked={config.adaptiveBeatDistribution}
                onChange={(e) =>
                  setConfig((p) => ({ ...p, adaptiveBeatDistribution: e.target.checked }))
                }
                className="accent-[#D4A359]"
              />
            </label>

            <div className="pt-1.5 border-t border-white/[0.06] flex items-center justify-between">
              <span className="text-[10.5px] text-zinc-400">
                Cache: {cacheStats.musicCount} nhạc · {cacheStats.videoCount} video
              </span>
              <button
                type="button"
                onClick={async () => {
                  await clearMusicSyncAnalysisCache();
                  setMusicAnalysis(null);
                  setVideoAnalyses({});
                  await refreshCacheStats();
                  onNotify?.('Đã xóa bộ nhớ đệm phân tích.');
                }}
                className="text-[10.5px] text-rose-300 hover:underline inline-flex items-center gap-1 cursor-pointer"
              >
                <Trash2 className="w-3 h-3" /> Xóa cache
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 5. Feasibility Summary + Generate CTA */}
      <section className="space-y-2">
        {selectedMusicAsset && (
          <div
            className={`p-2.5 rounded-lg border text-[11px] space-y-1.5 ${
              preCheckReport.feasible && musicDurationFeasible
                ? 'bg-emerald-950/25 border-emerald-500/35 text-emerald-200'
                : 'bg-amber-950/30 border-amber-500/40 text-amber-100'
            }`}
          >
            <div className="flex items-center justify-between font-medium">
              <span>
                {preCheckReport.feasible && musicDurationFeasible
                  ? 'Sẵn sàng dựng Auto Beat'
                  : 'Kiểm tra lại nguồn'}
              </span>
              <span className="font-mono-tabular">
                {preCheckReport.effectiveCapacityDuration.toFixed(1)}s /{' '}
                {preCheckReport.targetMusicDuration.toFixed(1)}s
              </span>
            </div>
            {(!preCheckReport.feasible || !musicDurationFeasible) && (
              <div className="space-y-1">
                {preCheckReport.errors[0] && (
                  <p className="text-[10.5px] opacity-90">{preCheckReport.errors[0]}</p>
                )}
                {preCheckReport.recommendedSceneCount !== null && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        sceneCount: preCheckReport.recommendedSceneCount!,
                      }))
                    }
                    className="px-2 py-1 rounded bg-[#D4A359] text-black font-semibold text-[10.5px] cursor-pointer"
                  >
                    Chỉnh thành {preCheckReport.recommendedSceneCount} cảnh
                  </button>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isBusy || !isReadyToGenerate}
            onClick={handleGenerate}
            className="flex-1 h-9 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 text-[#0B0C0E] text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {isBusy ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>
                  {overallProgress.percent}% · {overallProgress.phaseLabel}
                </span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                <span>
                  {sequence ? 'Tạo lại Preview mới' : 'Tạo Preview Auto Beat'}
                </span>
              </>
            )}
          </button>
          {isBusy && (
            <button
              type="button"
              onClick={handleCancelAnalysis}
              className="h-9 px-2.5 rounded-lg bg-red-500/15 border border-red-500/40 text-red-200 text-xs cursor-pointer"
            >
              Hủy
            </button>
          )}
        </div>

        {errorMessage && (
          <div className="p-2 rounded bg-red-950/40 border border-red-500/40 text-[11px] text-red-200 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-red-400" />
            <span>{errorMessage}</span>
          </div>
        )}
        {warnings.length > 0 && (
          <div className="p-2 rounded bg-amber-950/30 border border-amber-500/35 text-[11px] text-amber-200">
            {warnings[0]}
          </div>
        )}
      </section>
    </div>
  );

  return (
    <>
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={handleImportAudio}
      />
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={handleImportVideos}
      />
      <input
        ref={replaceVideoInputRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={handleReplaceVideoFileChange}
      />

      <StudioWorkspaceShell
        storageKeyPrefix="studio_music_sync"
        leftTitle="Thư viện & Tài nguyên"
        rightTitle={selectedClip ? 'Thuộc tính lớp' : 'Cấu hình Auto Beat'}
        bottomTitle="Timeline & Phân cảnh Beat"
        topToolbar={
          <StudioTopBar
            title={workspaceTitle}
            onChangeTitle={setWorkspaceTitle}
            saveStatus="saved"
            onBack={onBackToEditor}
            backLabel={backLabel || 'Quay lại'}
            modeSlot={modeSwitcherSlot}
            canUndo={undoPast.length > 0}
            canRedo={undoFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canvasZoom={canvasZoom}
            onChangeCanvasZoom={setCanvasZoom}
            isPlaying={isPlaying}
            onTogglePlay={() => {
              if (!isPlaying && playheadTime >= effectiveTotalDuration - 0.04) {
                setPlayheadTime(0);
              }
              setIsPlaying((p) => !p);
            }}
            isPreviewFull={isPreviewFull}
            onTogglePreviewFull={() => setIsPreviewFull((v) => !v)}
            isAdmin={isAdmin}
            onPublishTemplate={
              selectedClip?.type === 'text'
                ? () => void handleSaveClipAsTemplate(selectedClip)
                : undefined
            }
            onExport={handleDownloadSyncedVideo}
            exportLabel={`Tải ${selectedExportResolution === '4k' ? '4K' : selectedExportResolution}`}
            exportDisabled={isBusy || mergedClips.length === 0}
            extraRightSlot={
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setProfileVariantsOpen(true)}
                  title="Mở Profile Dựng Video"
                  className="h-7 px-2.5 rounded-md bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/50 text-[11px] font-semibold text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Profile Dựng</span>
                </button>
                <select
                  value={selectedExportResolution}
                  onChange={(e) =>
                    setSelectedExportResolution(e.target.value as ExportResolutionPreset)
                  }
                  title="Độ phân giải xuất MP4"
                  className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] font-mono-tabular text-white"
                >
                  <option value="720p">720p</option>
                  <option value="1080p">1080p</option>
                  <option value="4k">4K</option>
                </select>
                {sequence && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleApplyToTimeline}
                    title="Chuyển toàn bộ bản dựng sang Timeline Editor chính"
                    className="h-7 px-2.5 rounded-md bg-white/[0.08] hover:bg-white/[0.15] border border-white/[0.1] text-[11px] font-medium text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Check className="w-3 h-3 text-[#E4B872]" />
                    <span className="hidden xl:inline">Đưa lên Timeline</span>
                  </button>
                )}
              </div>
            }
          />
        }
        leftPanel={
          <UnifiedAssetBrowser
            activeTab={leftTab}
            onChangeTab={setLeftTab}
            aspectRatio={sequence?.aspectRatio || config.aspectRatio}
            projectTabContent={
              <div className="space-y-2.5 text-xs">
                <div className="p-2.5 rounded-lg bg-[#14171F] border border-white/[0.08] space-y-1.5">
                  <div className="font-semibold text-white">Tóm tắt dự án</div>
                  <div className="text-[11px] text-[#9CA3AF] space-y-1 font-mono-tabular">
                    <div>Chế độ: Auto Beat</div>
                    <div>Video nguồn: {config.selectedSourceIds.length} đã chọn</div>
                    <div>Lớp phủ thêm: {customOverlayClips.length} lớp</div>
                    <div>LUT màu: {appliedLutClip?.lut?.enabled ? appliedLutClip.name : 'Chưa bật'}</div>
                  </div>
                </div>
                <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                  Mở các tab bên trên để chèn trực tiếp Title Template, Motion Title, MOV, Logo, Nhạc, LUT hoặc Hình khối lên Canvas.
                </p>
              </div>
            }
            mediaItems={mediaItemsForBrowser}
            onSelectOrAddMedia={(m) => handleToggleSourceVideo(m.id)}
            onUploadMedia={() => videoInputRef.current?.click()}
            titleTemplates={titleTemplates}
            onAddTitleTemplate={(tpl) => handleInsertTitleTemplate(tpl)}
            onAddMotionTemplate={(tpl) => handleInsertMotionTemplate(tpl)}
            overlayPool={overlayPool}
            onAddOverlayOption={(opt) => handleInsertOverlayOption(opt)}
            brandLogos={brandLogos}
            brandAssets={brandAssets}
            onAddLogo={(logo) => handleInsertLogo(logo)}
            onAddBrandAsset={(item) => handleInsertBrandAssetItem(item)}
            musicPool={musicPool}
            activeMusicChoiceId={config.musicAssetId || undefined}
            onSelectMusicOption={(opt) => {
              setConfig((prev) => ({ ...prev, musicAssetId: opt.choiceId }));
              setMusicTrim(null);
              onNotify?.(`Đã chọn nhạc "${opt.label}".`);
            }}
            onUploadMusic={() => audioInputRef.current?.click()}
            lutPool={lutPool}
            activeLutChoiceId={appliedLutClip?.lut?.lutId}
            onSelectLutOption={handleSelectLutOption}
            onAddShape={(preset) => void handleInsertShape(preset.kind)}
            onAddBackground={(bg) => void handleInsertBackground(bg.id)}
          />
        }
        centerCanvas={
          <CanvasCenterStage
            clips={mergedClips}
            media={mergedMedia}
            tracks={studioTracks}
            globalColor={project.globalColor}
            luts={allAvailableLuts}
            aspectRatio={sequence?.aspectRatio || config.aspectRatio}
            playheadTime={playheadTime}
            totalDuration={effectiveTotalDuration}
            isPlaying={isPlaying}
            selectedClipIds={selectedClipIds}
            canvasZoom={canvasZoom}
            isPreviewFull={isPreviewFull}
            canUndo={undoPast.length > 0}
            canRedo={undoFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onChangeCanvasZoom={setCanvasZoom}
            onChangePreviewFull={setIsPreviewFull}
            onSetPlayheadTime={setPlayheadTime}
            onSetIsPlaying={(p) => {
              if (p) setStopAuditionSignal((s) => s + 1);
              setIsPlaying(p);
            }}
            onSetAspectRatio={(ratio) => {
              pushUndoSnapshot();
              setConfig((prev) => ({ ...prev, aspectRatio: ratio }));
              setSequence((prev) => (prev ? { ...prev, aspectRatio: ratio } : prev));
            }}
            onSelectClip={(id) => setSelectedClipIds(id ? [id] : [])}
            onUpdateClipPosition={(clipId, x, y, rec) =>
              handleUpdateClip(clipId, { x, y }, rec)
            }
            onUpdateClipPatch={(clipId, patch, rec) =>
              handleUpdateClip(clipId, patch, rec)
            }
            onDropAssetPayload={(payload) => handleDropAssetPayload(payload)}
            emptyActionLabel="Tạo Preview Auto Beat"
            onEmptyGenerate={isReadyToGenerate && !isBusy ? handleGenerate : undefined}
            statusBanner={
              isTrimOutOfSyncWithSequence && musicTrim ? (
                <div className="px-3 py-1.5 bg-[#D4A359]/14 border-b border-[#D4A359]/40 flex items-center justify-between gap-2 text-[11px] text-[#F5DFB0]">
                  <span className="truncate">
                    Đoạn nhạc mới: {musicTrim.musicStart.toFixed(1)}s–{musicTrim.musicEnd.toFixed(1)}s
                  </span>
                  <button
                    type="button"
                    onClick={handleUpdateSequenceForNewTrim}
                    className="h-6 px-2.5 rounded bg-[#D4A359] text-black font-semibold text-[10.5px] cursor-pointer shrink-0"
                  >
                    Cập nhật theo nhạc mới
                  </button>
                </div>
              ) : null
            }
          />
        }
        rightPanel={
          <StudioPropertiesInspector
            selectedClip={selectedClip}
            media={mergedMedia}
            totalDuration={effectiveTotalDuration}
            luts={allAvailableLuts}
            isAdmin={isAdmin}
            onUpdateClip={handleUpdateClip}
            onDuplicateClip={handleDuplicateClip}
            onDeleteClip={handleDeleteClip}
            onSeekToClip={(clip) => {
              setIsPlaying(false);
              setPlayheadTime(clip.startTime + 0.05);
            }}
            onSaveClipAsTemplate={(clip) => void handleSaveClipAsTemplate(clip)}
            defaultConfigTitle="Cấu hình Auto Beat"
            defaultConfigPanel={rightConfigPanel}
          />
        }
        bottomDock={
          <StudioTimelineLayersDock
            tracks={studioTracks}
            clips={mergedClips}
            media={mergedMedia}
            selectedClipIds={selectedClipIds}
            playheadTime={playheadTime}
            totalDuration={effectiveTotalDuration}
            onSeek={setPlayheadTime}
            onSelectClip={(id) => setSelectedClipIds(id ? [id] : [])}
            onUpdateClip={handleUpdateClip}
            onDuplicateClip={handleDuplicateClip}
            onDeleteClip={handleDeleteClip}
            onMoveClipOrder={handleMoveClipOrder}
            onToggleTrackVisible={(trackId) =>
              setStudioTracks((prev) =>
                prev.map((t) => (t.id === trackId ? { ...t, visible: !t.visible } : t))
              )
            }
            onToggleTrackMute={(trackId) =>
              setStudioTracks((prev) =>
                prev.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t))
              )
            }
            onToggleTrackLocked={(trackId) =>
              setStudioTracks((prev) =>
                prev.map((t) => (t.id === trackId ? { ...t, locked: !t.locked } : t))
              )
            }
            onDropAssetAtTime={(payload, t) => handleDropAssetPayload(payload, t)}
            activeDockTab={activeDockTab}
            onChangeDockTab={setActiveDockTab}
            extraTabs={[
              {
                id: 'beats',
                label: 'Beat & Phân cảnh',
                badge: sequence?.scenes.length,
                content: (
                  <MusicSyncDockSceneInspector
                    sequence={sequence}
                    activeMusicAnalysis={activeMusicAnalysis}
                    selectedMusicAsset={selectedMusicAsset}
                    mediaMap={mediaMap}
                    videoAssets={videoAssets}
                    videoAnalyses={videoAnalyses}
                    playheadTime={playheadTime}
                    activeSceneId={activeSceneId}
                    selectedForRegenIds={selectedForRegenIds}
                    usedSourceIdsSet={usedSourceIdsSet}
                    hasManualEdits={hasManualEdits}
                    confirmRegenAllOpen={confirmRegenAllOpen}
                    onSetConfirmRegenAllOpen={setConfirmRegenAllOpen}
                    onRunQuickRegenerate={runQuickRegenerate}
                    onSeek={setPlayheadTime}
                    onSelectScene={setActiveSceneId}
                    onToggleSceneForRegen={(sceneId) => {
                      setSelectedForRegenIds((prev) => {
                        const next = new Set(prev);
                        if (next.has(sceneId)) next.delete(sceneId);
                        else next.add(sceneId);
                        return next;
                      });
                    }}
                    onChangeSceneSpeed={handleChangeSceneSpeed}
                    onChangeSceneSourceIn={handleChangeSceneSourceIn}
                    onSwapSceneVideo={handleSwapSceneVideo}
                    onToggleSceneMute={(sceneId) =>
                      updateSceneInPreview(sceneId, (sc) => ({
                        ...sc,
                        muteOriginalAudio: !sc.muteOriginalAudio,
                        manuallyEdited: true,
                      }))
                    }
                  />
                ),
              },
            ]}
          />
        }
      />
      {profileVariantsModal}
    </>
  );
};
