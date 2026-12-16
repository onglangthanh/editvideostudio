import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  FolderOpen,
  Layers,
  Loader2,
  RefreshCw,
  Search,
  Shuffle,
  Square,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  DriveFolderSummary,
  downloadPublicDriveFileBlob,
  getPublicDriveServerStatus,
  listMediaFilesInPublicDriveFolder,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
} from '../cloud-sync/googleDriveSync';
import { parseCubeLutFile, parseCubeLutText } from '../color-engine/cubeLutParser';
import {
  getBuiltInLutAssets,
  renderLutThumbnailDataUrl,
} from '../color-engine/lutPresets';
import {
  deleteBatchPresetFromDb,
  listBatchPresetsFromDb,
  listBrandLogosFromDb,
  listCubeLutsFromDb,
  loadGoogleDriveConfigFromDb,
  loadSharedIntroOutroFromDb,
  saveBatchPresetToDb,
  saveCubeLutToDb,
  subscribeBatchPresetsChange,
  subscribeBrandAssetsChange,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import {
  ExportCancelledError,
  ExportController,
} from '../render-engine/exportManager';
import {
  checkAvailableStorageBytes,
  deleteOpfsExportFile,
  readOpfsExportFile,
} from '../render-engine/opfsStorage';
import { createDefaultTitleTemplatesFromPresets } from '../template-admin/lowerThirdPresets';
import { DEFAULT_SHARED_INTRO_OUTRO } from '../template-studio/sharedIntroOutroDefaults';
import {
  getStudioSessionInfo,
  repoListBrandAssets,
  repoListIntroOutroPresets,
  repoListTitleTemplates,
  repoSaveBrandAsset,
  repoSetTitleTemplateAccessConfig,
  subscribeTitleTemplates,
} from '../template-studio/templateRepository';
import {
  AspectRatio,
  AudioClip,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';
import {
  BatchPresetTemplate,
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  IntroOutroPreset,
  RhythmProfileItem,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import { subscribeMotionTemplates } from '../motion-studio/motionTemplateRepository';
import { subscribeMotionTitleRepository } from '../motion-title-studio/motionTitleRepository';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { SHAPE_PRESETS } from '../utils/shapeGenerator';
import {
  captureVideoSampleFrame,
  createMediaAssetFromFile,
} from '../utils/mediaProbe';
import { generateId, getProjectDuration, roundTime } from '../utils/timecode';
import {
  ZipBuildResult,
  buildZipStoreArchive,
  computeBlobCrc32,
} from '../utils/zipStore';
import {
  applyBatchPresetToState,
  buildBatchPresetFromState,
  downloadBatchPresetJsonFile,
  parseBatchPresetJsonText,
} from './batchPresetManager';
import {
  BatchPerVideoLutOverride,
  BatchPerVideoMetaOverride,
  BatchPerVideoMusicOverride,
  BatchPerVideoOverlayOverride,
  BatchPerVideoSlotOverride,
  BatchPerVideoTitleOverride,
  BatchPlanItem,
  BatchRenderRowStatus,
  BatchRenderedOutput,
  BatchRhythmConfig,
  buildBatchItemInstantPreviewProject,
  buildBatchLutPoolOptions,
  buildBatchMusicPoolOptions,
  buildBatchOverlayPoolOptions,
  buildBatchRhythmPlan,
  buildIntroOutroPoolOptions,
  compileBatchItemToProject,
  createDefaultBatchRhythmConfig,
  evaluateBatchRhythmFeasibility,
  isBatchStandardProfile,
  mergeRhythmProfiles,
  ParsedBatchProfile,
  resolveCandidateBatchProfiles,
} from './batchRhythmEngine';
import { getMaxUsableVideoDuration, parseRhythmDurationSequence } from './syncPlanner';
import { MusicAnalysisResult, SourceVideoAnalysis, buildAssetFingerprint } from './types';
import { analyzeVideoAssetsBatch } from './videoAnalyzer';
import {
  subscribeOutroDriveCache,
} from '../profile-system/driveLocationCache';
import { isTemplateOverlayChoiceId } from '../profile-system/overlayTemplateResolver';
import { StudioWorkspaceShell } from '../studio-shell/StudioWorkspaceShell';
import { StudioTopBar } from '../studio-shell/StudioTopBar';
import {
  AssetBrowserTabId,
  STUDIO_BACKGROUND_PRESETS,
  UnifiedAssetBrowser,
  UnifiedMediaBrowserItem,
} from '../studio-shell/UnifiedAssetBrowser';
import {
  CanvasCenterStage,
  StudioDragAssetPayload,
} from '../studio-shell/CanvasCenterStage';
import { StudioPropertiesInspector } from '../studio-shell/StudioPropertiesInspector';
import { StudioTimelineLayersDock } from '../studio-shell/StudioTimelineLayersDock';
import {
  brandLogoToMediaAsset,
  buildBackgroundOverlayClip,
  buildEditableMotionTitleClipFromUniversal,
  buildEditableTitleClipFromTemplate,
  buildOverlayClipFromMediaAsset,
  buildShapeOverlayClip,
} from '../studio-shell/clipBuilderHelpers';
import { saveClipBackToCanonicalTemplateRepo } from '../studio-shell/templateSaveHelpers';
import {
  BatchDriveSlotKey,
  BatchPackagingTabKey,
  BatchRhythmConfigPanel,
} from './BatchRhythmConfigPanel';
import { BatchEditingRoomHost } from '../batch-studio/components/BatchEditingRoomHost';

interface BatchRhythmStudioProps {
  project: ProjectState;
  sourceVideoAssets: MediaAsset[];
  audioAssets: MediaAsset[];
  rhythmProfiles: RhythmProfileItem[];
  videoAnalyses: Record<string, SourceVideoAnalysis>;
  onUpdateVideoAnalyses: (next: Record<string, SourceVideoAnalysis>) => void;
  onImportMediaAssets: (files: FileList | File[]) => Promise<MediaAsset[]>;
  onOpenManageRhythmProfiles?: () => void;
  onOpenTimelineWithProject?: (proj: ProjectState) => void;
  onBackToEditor?: () => void;
  backLabel?: string;
  onOpenProfileVariants?: () => void;
  modeSlot?: React.ReactNode;
  onNotify?: (msg: string) => void;
}

type AssetTabKey = BatchPackagingTabKey;
type DrivePickerSlotKey = BatchDriveSlotKey;

const BATCH_DEFAULT_TRACKS: TimelineTrack[] = [
  { id: 'track_text', type: 'text', label: 'Title / Motion', muted: false, locked: false, visible: true },
  { id: 'track_overlay_fx', type: 'overlay', label: 'MOV / Overlay', muted: false, locked: false, visible: true },
  { id: 'track_overlay', type: 'overlay', label: 'Logo / Hình khối', muted: false, locked: false, visible: true },
  { id: 'track_effects', type: 'adjustment', label: 'LUT / Hiệu ứng', muted: false, locked: false, visible: true },
  { id: 'track_video', type: 'video', label: 'Video / Intro / Outro', muted: false, locked: false, visible: true },
  { id: 'track_audio', type: 'audio', label: 'Nhạc nền', muted: false, locked: false, visible: true },
];

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function shiftRecordAfterRemoval<T>(
  map: Record<number, T> | undefined,
  removedIndex: number
): Record<number, T> {
  const next: Record<number, T> = {};
  if (!map) return next;
  for (const [rawKey, val] of Object.entries(map)) {
    const k = Number(rawKey);
    if (!Number.isFinite(k) || k === removedIndex) continue;
    next[k > removedIndex ? k - 1 : k] = val;
  }
  return next;
}

function triggerAnchorDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

function probeMediaDurationByUrl(
  objectUrl: string,
  mediaType: 'video' | 'audio'
): Promise<number | null> {
  return new Promise((resolve) => {
    const el = document.createElement(mediaType === 'video' ? 'video' : 'audio');
    el.preload = 'metadata';
    let settled = false;
    const finish = (val: number | null) => {
      if (settled) return;
      settled = true;
      el.removeAttribute('src');
      el.load();
      resolve(val);
    };
    const timer = window.setTimeout(() => finish(null), 4000);
    el.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const d = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
      finish(d);
    };
    el.onerror = () => {
      window.clearTimeout(timer);
      finish(null);
    };
    el.src = objectUrl;
  });
}

export const BatchRhythmStudio: React.FC<BatchRhythmStudioProps> = ({
  project,
  sourceVideoAssets,
  audioAssets,
  rhythmProfiles,
  videoAnalyses,
  onUpdateVideoAnalyses,
  onImportMediaAssets,
  onOpenManageRhythmProfiles,
  onOpenTimelineWithProject,
  onBackToEditor,
  backLabel,
  onOpenProfileVariants,
  modeSlot,
  onNotify,
}) => {
  const videoInputRef = useRef<HTMLInputElement>(null);
  const audioInputRef = useRef<HTMLInputElement>(null);
  const introInputRef = useRef<HTMLInputElement>(null);
  const outroInputRef = useRef<HTMLInputElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);
  const lutInputRef = useRef<HTMLInputElement>(null);
  const presetFileInputRef = useRef<HTMLInputElement>(null);
  const exportControllerRef = useRef<ExportController | null>(null);
  const cancelBatchRef = useRef(false);
  const musicAnalysisCacheRef = useRef<Map<string, MusicAnalysisResult>>(new Map());
  const fallbackBlobsRef = useRef<Map<string, Blob>>(new Map());
  const opfsFilesToCleanRef = useRef<Set<string>>(new Set());
  const driveAssetCacheRef = useRef<Map<string, MediaAsset>>(new Map());
  const driveLutCacheRef = useRef<Map<string, CubeLutAsset>>(new Map());

  // Loaded shared / admin library assets
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [introOutroPresets, setIntroOutroPresets] = useState<IntroOutroPreset[]>([]);
  const [sharedConfig, setSharedConfig] =
    useState<SharedIntroOutroConfig>(DEFAULT_SHARED_INTRO_OUTRO);
  const [brandLogos, setBrandLogos] = useState<BrandLogoAsset[]>([]);
  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>(() =>
    createDefaultTitleTemplatesFromPresets()
  );
  const [customDbLuts, setCustomDbLuts] = useState<CubeLutAsset[]>([]);
  const [localUploadedOverlays, setLocalUploadedOverlays] = useState<MediaAsset[]>([]);
  const [localUploadedLuts, setLocalUploadedLuts] = useState<CubeLutAsset[]>([]);
  const [probedDurations, setProbedDurations] = useState<Record<string, number>>({});
  const [sampleThumbImg, setSampleThumbImg] = useState<HTMLImageElement | null>(null);

  // Direct slot upload progress
  const [uploadingSlotKind, setUploadingSlotKind] = useState<
    'intro' | 'outro' | 'overlay' | 'lut' | null
  >(null);

  // Public Google Drive readiness & Folder Assets per slot (login-free)
  const [driveServerReady, setDriveServerReady] = useState<boolean>(true);
  const [defaultDriveRootId, setDefaultDriveRootId] = useState<string | null>(null);
  const [driveFolderAssets, setDriveFolderAssets] = useState<{
    intro: MediaAsset[];
    outro: MediaAsset[];
    music: MediaAsset[];
    overlay: MediaAsset[];
  }>({ intro: [], outro: [], music: [], overlay: [] });
  const [driveFolderLuts, setDriveFolderLuts] = useState<CubeLutAsset[]>([]);
  const [driveSlotLoading, setDriveSlotLoading] = useState<{
    slot: DrivePickerSlotKey;
    label: string;
  } | null>(null);

  // Google Drive Folder Picker Modal state
  const [drivePickerSlot, setDrivePickerSlot] =
    useState<DrivePickerSlotKey | null>(null);
  const [driveFolders, setDriveFolders] = useState<DriveFolderSummary[]>([]);
  const [driveFolderStack, setDriveFolderStack] = useState<
    Array<{ id: string; name: string }>
  >([]);
  const [driveFolderSearch, setDriveFolderSearch] = useState<string>('');
  const [driveFolderUrlDraft, setDriveFolderUrlDraft] = useState<string>('');
  const [driveFolderListLoading, setDriveFolderListLoading] = useState<boolean>(false);
  const [drivePickerError, setDrivePickerError] = useState<string | null>(null);

  // Title rotation bulk import & inline table row editing
  const [showBulkTitleImport, setShowBulkTitleImport] = useState<boolean>(false);
  const [bulkTitleDraft, setBulkTitleDraft] = useState<string>('');
  const [expandedTitleRows, setExpandedTitleRows] = useState<Record<number, boolean>>(
    {}
  );
  const [expandedCellKey, setExpandedCellKey] = useState<string | null>(null);

  // Initial default config
  const [config, setConfig] = useState<BatchRhythmConfig>(() => {
    const initialIds = sourceVideoAssets.slice(0, 30).map((v) => v.id);
    const firstProf =
      rhythmProfiles.find((p) => isBatchStandardProfile(p))?.id ||
      rhythmProfiles[0]?.id ||
      '';
    const firstTpl = createDefaultTitleTemplatesFromPresets()[0]?.id || '';
    return createDefaultBatchRhythmConfig(
      project.aspectRatio || '9:16',
      initialIds,
      firstProf,
      firstTpl
    );
  });

  const [assetTab, setAssetTab] = useState<AssetTabKey>('intro');
  const [planSeed, setPlanSeed] = useState<number>(1);
  const [selectedPlanItemId, setSelectedPlanItemId] = useState<string | null>(null);

  // Interactive Demo Preview state
  const [demoLoadingItemId, setDemoLoadingItemId] = useState<string | null>(null);
  const [demoItemIndex, setDemoItemIndex] = useState<number | null>(null);
  const [demoProject, setDemoProject] = useState<ProjectState | null>(null);
  const [demoMusicSummary, setDemoMusicSummary] = useState<string>('');
  const [demoTitleSummary, setDemoTitleSummary] = useState<string>('');
  const [demoPlayhead, setDemoPlayhead] = useState<number>(0);
  const demoPlayheadRef = useRef<number>(0);
  demoPlayheadRef.current = demoPlayhead;
  const [demoIsPlaying, setDemoIsPlaying] = useState<boolean>(false);
  const previewRequestSeqRef = useRef<number>(0);
  const [demoSelectedClipIds, setDemoSelectedClipIds] = useState<string[]>([]);
  const [detailEditorItemIndex, setDetailEditorItemIndex] = useState<number | null>(null);

  // Batch render runner state
  const [isRunningBatch, setIsRunningBatch] = useState<boolean>(false);
  const [isAnalyzingBatchSources, setIsAnalyzingBatchSources] = useState<boolean>(false);
  const [analysisLabel, setAnalysisLabel] = useState<string>('');
  const [renderRows, setRenderRows] = useState<Record<string, BatchRenderRowStatus>>({});
  const [currentJobIndex, setCurrentJobIndex] = useState<number>(0);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [zipProgressLabel, setZipProgressLabel] = useState<string>('');
  const [isBuildingZip, setIsBuildingZip] = useState<boolean>(false);
  const [zipResult, setZipResult] = useState<ZipBuildResult | null>(null);
  const [isExportQueueExpanded, setIsExportQueueExpanded] = useState<boolean>(true);

  // Saved / Google Drive synced Batch Preset Templates + Inline Rhythm Editor
  const [savedPresets, setSavedPresets] = useState<BatchPresetTemplate[]>([]);
  const [showSavePresetForm, setShowSavePresetForm] = useState<boolean>(false);
  const [presetNameDraft, setPresetNameDraft] = useState<string>('');
  const [presetDescDraft, setPresetDescDraft] = useState<string>('');
  const [activePresetId, setActivePresetId] = useState<string | null>(null);
  const [activePresetName, setActivePresetName] = useState<string | null>(null);
  const [presetFeedback, setPresetFeedback] = useState<{
    kind: 'ok' | 'warn' | 'err';
    title: string;
    details: string[];
  } | null>(null);

  const [rhythmEditorOpen, setRhythmEditorOpen] = useState<boolean>(false);
  const [rhythmEditTargetId, setRhythmEditTargetId] = useState<string | null>(null);
  const [rhythmDraftName, setRhythmDraftName] = useState<string>('');
  const [rhythmDraftPattern, setRhythmDraftPattern] = useState<string>('1-1-0.5-3-4-2');
  const [rhythmDraftTotalDuration, setRhythmDraftTotalDuration] = useState<number>(11.5);
  const [rhythmSavingAdmin, setRhythmSavingAdmin] = useState<boolean>(false);

  const rhythmProfilesRef = useRef<RhythmProfileItem[]>(rhythmProfiles);
  rhythmProfilesRef.current = rhythmProfiles;

  // Unified 5-Zone Studio Shell UI state
  const [leftAssetTab, setLeftAssetTab] = useState<AssetBrowserTabId>('project');
  const [canvasZoom, setCanvasZoom] = useState<'fit' | number>('fit');
  const [isPreviewFull, setIsPreviewFull] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<string>('batch_plan');
  const [extraMediaAssets, setExtraMediaAssets] = useState<MediaAsset[]>([]);
  const [extraCustomClips, setExtraCustomClips] = useState<TimelineClip[]>([]);
  const [undoPast, setUndoPast] = useState<
    Array<{
      config: BatchRhythmConfig;
      demoProject: ProjectState | null;
      extraCustomClips: TimelineClip[];
    }>
  >([]);
  const [undoFuture, setUndoFuture] = useState<
    Array<{
      config: BatchRhythmConfig;
      demoProject: ProjectState | null;
      extraCustomClips: TimelineClip[];
    }>
  >([]);

  // Load public Google Drive server status & configured root folder (no sign-in needed)
  useEffect(() => {
    let active = true;
    Promise.all([
      getPublicDriveServerStatus().catch(() => ({ hasApiKey: false, defaultFolderId: null })),
      loadGoogleDriveConfigFromDb().catch(() => null),
    ]).then(([srv, cfg]) => {
      if (!active) return;
      setDriveServerReady(srv.hasApiKey);
      const preferredRoot =
        cfg?.rootFolderId || cfg?.publicFolderInput || srv.defaultFolderId || null;
      setDefaultDriveRootId(preferredRoot);
    });
    return () => {
      active = false;
    };
  }, []);

  // Sync newly uploaded videos automatically into selection if none selected yet
  const prevSourceIdsRef = useRef<Set<string>>(
    new Set(sourceVideoAssets.map((v) => v.id))
  );
  useEffect(() => {
    const prevSet = prevSourceIdsRef.current;
    const newlyAdded = sourceVideoAssets
      .filter((v) => !prevSet.has(v.id))
      .map((v) => v.id);
    prevSourceIdsRef.current = new Set(sourceVideoAssets.map((v) => v.id));
    if (newlyAdded.length > 0) {
      setConfig((prev) => ({
        ...prev,
        selectedSourceIds: Array.from(
          new Set([...prev.selectedSourceIds, ...newlyAdded])
        ),
      }));
    }
  }, [sourceVideoAssets]);

  // Load Brand Assets, Intro/Outro presets, Shared Config, Logos, Title Templates
  useEffect(() => {
    let mounted = true;
    const loadLibrary = async () => {
      try {
        const [assets, presets, shared, logos, tpls, dbLuts, batchPresetsList] =
          await Promise.all([
            repoListBrandAssets(),
            repoListIntroOutroPresets(),
            loadSharedIntroOutroFromDb(),
            listBrandLogosFromDb(),
            repoListTitleTemplates(),
            listCubeLutsFromDb(),
            listBatchPresetsFromDb().catch(() => [] as BatchPresetTemplate[]),
          ]);
        if (!mounted) return;
        setBrandAssets(assets);
        setIntroOutroPresets(presets);
        if (shared) setSharedConfig(shared);
        setBrandLogos(logos);
        setCustomDbLuts(dbLuts);
        setSavedPresets(batchPresetsList);
        if (tpls.length > 0) {
          setTitleTemplates(tpls);
          setConfig((prev) => ({
            ...prev,
            titleTemplateId:
              prev.titleTemplateId.startsWith('tpl_motion:') ||
              tpls.some((t) => t.id === prev.titleTemplateId)
                ? prev.titleTemplateId
                : tpls[0].id,
          }));
        }

        // Probe real durations for brand videos/audios missing metadata
        const needsProbe = assets.filter(
          (a) =>
            (a.mediaType === 'video' || a.mediaType === 'audio') &&
            (!a.duration || a.duration <= 0) &&
            Boolean(a.objectUrl)
        );
        if (needsProbe.length > 0) {
          const pairs = await Promise.all(
            needsProbe.map(async (a) => {
              const dur = await probeMediaDurationByUrl(
                a.objectUrl,
                a.mediaType === 'audio' ? 'audio' : 'video'
              );
              return [a.id, dur] as const;
            })
          );
          if (!mounted) return;
          const map: Record<string, number> = {};
          for (const [id, d] of pairs) {
            if (d !== null) map[id] = d;
          }
          if (Object.keys(map).length > 0) {
            setProbedDurations((prev) => ({ ...prev, ...map }));
          }
        }
      } catch {
        // Use defaults if IndexedDB unavailable
      }
    };
    void loadLibrary();

    const unsubTitles = subscribeTitleTemplates((next) => {
      if (mounted && next.length > 0) {
        setTitleTemplates(next);
      }
    });
    const unsubBrandAssets = subscribeBrandAssetsChange(() => {
      if (!mounted) return;
      void repoListBrandAssets()
        .then(async (assets) => {
          if (!mounted) return;
          setBrandAssets(assets);
          const needsProbe = assets.filter(
            (a) =>
              (a.mediaType === 'video' || a.mediaType === 'audio') &&
              (!a.duration || a.duration <= 0) &&
              Boolean(a.objectUrl)
          );
          if (needsProbe.length > 0) {
            const pairs = await Promise.all(
              needsProbe.map(async (a) => {
                const dur = await probeMediaDurationByUrl(
                  a.objectUrl,
                  a.mediaType === 'audio' ? 'audio' : 'video'
                );
                return [a.id, dur] as const;
              })
            );
            if (!mounted) return;
            const map: Record<string, number> = {};
            for (const [id, d] of pairs) {
              if (d !== null) map[id] = d;
            }
            if (Object.keys(map).length > 0) {
              setProbedDurations((prev) => ({ ...prev, ...map }));
            }
          }
        })
        .catch(() => {});
    });
    const unsubLuts = subscribeCubeLutsChange(() => {
      if (!mounted) return;
      void listCubeLutsFromDb()
        .then((dbLuts) => {
          if (mounted) setCustomDbLuts(dbLuts);
        })
        .catch(() => {});
    });
    const unsubPresets = subscribeBatchPresetsChange(() => {
      if (!mounted) return;
      void listBatchPresetsFromDb()
        .then((items) => {
          if (mounted) setSavedPresets(items);
        })
        .catch(() => {});
    });

    const unsubUniversal = subscribeUniversalMotionRepo(() => {
      if (mounted) setUniversalRepoTick((t) => t + 1);
    });
    const unsubMotionTitle = subscribeMotionTitleRepository(() => {
      if (mounted) setUniversalRepoTick((t) => t + 1);
    });
    const unsubMotionStudio = subscribeMotionTemplates(() => {
      if (mounted) setUniversalRepoTick((t) => t + 1);
    });

    return () => {
      mounted = false;
      unsubTitles();
      unsubBrandAssets();
      unsubLuts();
      unsubPresets();
      unsubUniversal();
      unsubMotionTitle();
      unsubMotionStudio();
    };
  }, []);

  // Cleanup active export & OPFS temp handles on unmount
  useEffect(() => {
    const opfsSet = opfsFilesToCleanRef.current;
    const fallbackMap = fallbackBlobsRef.current;
    return () => {
      cancelBatchRef.current = true;
      exportControllerRef.current?.cancel();
      for (const name of opfsSet) {
        void deleteOpfsExportFile(name);
      }
      opfsSet.clear();
      fallbackMap.clear();
    };
  }, []);

  const mergedRhythmProfiles = useMemo(
    () => mergeRhythmProfiles(rhythmProfiles, config.customRhythmProfiles),
    [rhythmProfiles, config.customRhythmProfiles]
  );

  // Ensure selectedProfileIds always holds a valid fallback when in manual mode
  useEffect(() => {
    if (mergedRhythmProfiles.length === 0) return;
    setConfig((prev) => {
      const validIds = new Set(mergedRhythmProfiles.map((p) => p.id));
      const kept = prev.selectedProfileIds.filter((id) => validIds.has(id));
      if (kept.length > 0) return prev;
      const firstStd =
        mergedRhythmProfiles.find((p) => isBatchStandardProfile(p))?.id ??
        mergedRhythmProfiles[0].id;
      return { ...prev, selectedProfileIds: [firstStd] };
    });
  }, [mergedRhythmProfiles]);

  const introPool = useMemo(
    () =>
      buildIntroOutroPoolOptions(
        'intro',
        brandAssets,
        introOutroPresets,
        sharedConfig,
        probedDurations,
        config.introSourceScope,
        driveFolderAssets.intro
      ),
    [
      brandAssets,
      introOutroPresets,
      sharedConfig,
      probedDurations,
      config.introSourceScope,
      driveFolderAssets.intro,
    ]
  );

  const outroPool = useMemo(
    () =>
      buildIntroOutroPoolOptions(
        'outro',
        brandAssets,
        introOutroPresets,
        sharedConfig,
        probedDurations,
        config.outroSourceScope,
        driveFolderAssets.outro
      ),
    [
      brandAssets,
      introOutroPresets,
      sharedConfig,
      probedDurations,
      config.outroSourceScope,
      driveFolderAssets.outro,
    ]
  );

  const musicPool = useMemo(
    () =>
      buildBatchMusicPoolOptions(
        audioAssets,
        brandAssets,
        probedDurations,
        config.musicSourceScope,
        driveFolderAssets.music
      ),
    [
      audioAssets,
      brandAssets,
      probedDurations,
      config.musicSourceScope,
      driveFolderAssets.music,
    ]
  );

  const overlayPool = useMemo(
    () =>
      buildBatchOverlayPoolOptions(
        localUploadedOverlays,
        brandAssets,
        probedDurations,
        config.overlaySourceScope,
        driveFolderAssets.overlay
      ),
    [
      localUploadedOverlays,
      brandAssets,
      probedDurations,
      config.overlaySourceScope,
      driveFolderAssets.overlay,
    ]
  );

  const lutPool = useMemo(
    () =>
      buildBatchLutPoolOptions(
        customDbLuts,
        localUploadedLuts,
        config.lutSourceScope,
        driveFolderLuts
      ),
    [customDbLuts, localUploadedLuts, config.lutSourceScope, driveFolderLuts]
  );

  const allAvailableLuts = useMemo(() => {
    const map = new Map<string, CubeLutAsset>();
    for (const b of getBuiltInLutAssets()) map.set(b.id, b);
    for (const c of customDbLuts) map.set(c.id, c);
    for (const u of localUploadedLuts) map.set(u.id, u);
    for (const d of driveFolderLuts) map.set(d.id, d);
    return Array.from(map.values());
  }, [customDbLuts, localUploadedLuts, driveFolderLuts]);

  // Keep manual choiceIds valid when pool or sourceScope changes
  useEffect(() => {
    if (introPool.length === 0) return;
    setConfig((prev) => {
      if (
        prev.introChoiceId &&
        (isTemplateOverlayChoiceId(prev.introChoiceId) ||
          introPool.some((o) => o.choiceId === prev.introChoiceId))
      ) {
        return prev;
      }
      return { ...prev, introChoiceId: introPool[0].choiceId };
    });
  }, [introPool]);

  useEffect(() => {
    if (outroPool.length === 0) return;
    setConfig((prev) => {
      if (prev.outroChoiceId && outroPool.some((o) => o.choiceId === prev.outroChoiceId)) {
        return prev;
      }
      return { ...prev, outroChoiceId: outroPool[0].choiceId };
    });
  }, [outroPool]);

  useEffect(() => {
    if (musicPool.length === 0) return;
    setConfig((prev) => {
      if (
        prev.musicChoiceId &&
        musicPool.some((m) => m.choiceId === prev.musicChoiceId)
      ) {
        return prev;
      }
      return { ...prev, musicChoiceId: musicPool[0].choiceId };
    });
  }, [musicPool]);

  useEffect(() => {
    if (overlayPool.length === 0) return;
    setConfig((prev) => {
      if (
        prev.overlayChoiceId &&
        (isTemplateOverlayChoiceId(prev.overlayChoiceId) ||
          overlayPool.some((o) => o.choiceId === prev.overlayChoiceId))
      ) {
        return prev;
      }
      return { ...prev, overlayChoiceId: overlayPool[0].choiceId };
    });
  }, [overlayPool]);

  useEffect(() => {
    if (lutPool.length === 0) return;
    setConfig((prev) => {
      if (prev.lutChoiceId && lutPool.some((l) => l.choiceId === prev.lutChoiceId)) {
        return prev;
      }
      return { ...prev, lutChoiceId: lutPool[0].choiceId };
    });
  }, [lutPool]);

  // Load representative source video thumbnail for interactive Overlay & LUT preview
  const primarySampleVideo = useMemo(() => {
    return (
      sourceVideoAssets.find((v) => config.selectedSourceIds.includes(v.id)) ??
      sourceVideoAssets[0] ??
      null
    );
  }, [sourceVideoAssets, config.selectedSourceIds]);

  useEffect(() => {
    const thumbUrl = primarySampleVideo?.thumbnailUrl;
    const objectUrl = primarySampleVideo?.objectUrl;
    if (!thumbUrl && !objectUrl) {
      setSampleThumbImg(null);
      return;
    }
    let active = true;

    const loadImg = (src: string) => {
      const img = new Image();
      img.onload = () => {
        if (active) setSampleThumbImg(img);
      };
      img.onerror = () => {
        if (active && src === thumbUrl) setSampleThumbImg(null);
      };
      img.src = src;
    };

    if (thumbUrl) {
      loadImg(thumbUrl);
    }

    if (objectUrl) {
      void captureVideoSampleFrame(objectUrl, 960).then((hiResUrl) => {
        if (!active || !hiResUrl) return;
        loadImg(hiResUrl);
      });
    }

    return () => {
      active = false;
    };
  }, [primarySampleVideo?.thumbnailUrl, primarySampleVideo?.objectUrl]);

  const [outroDriveCacheTick, setOutroDriveCacheTick] = useState(0);
  const [universalRepoTick, setUniversalRepoTick] = useState(0);

  useEffect(() => {
    return subscribeOutroDriveCache(() => {
      setOutroDriveCacheTick((t) => t + 1);
    });
  }, []);

  const candidateProfiles = useMemo(
    () => resolveCandidateBatchProfiles(config, mergedRhythmProfiles),
    [config, mergedRhythmProfiles]
  );

  const allParsedProfiles = useMemo<ParsedBatchProfile[]>(
    () =>
      resolveCandidateBatchProfiles(
        {
          ...config,
          profileMode: 'auto',
          prefer25to45Profiles: false,
        },
        mergedRhythmProfiles
      ),
    [config, mergedRhythmProfiles]
  );

  const feasibilityConfig = config;

  const feasibility = useMemo(
    () =>
      evaluateBatchRhythmFeasibility(
        feasibilityConfig,
        candidateProfiles,
        sourceVideoAssets,
        videoAnalyses
      ),
    [feasibilityConfig, candidateProfiles, sourceVideoAssets, videoAnalyses]
  );

  const batchPlan = useMemo(() => {
    if (candidateProfiles.length === 0) return [];
    return buildBatchRhythmPlan(
      config,
      candidateProfiles,
      introPool,
      outroPool,
      musicPool,
      planSeed,
      titleTemplates,
      overlayPool,
      lutPool,
      allParsedProfiles
    );
  }, [
    config,
    candidateProfiles,
    introPool,
    outroPool,
    musicPool,
    planSeed,
    titleTemplates,
    overlayPool,
    lutPool,
    allParsedProfiles,
    universalRepoTick,
    outroDriveCacheTick,
  ]);

  // Keep selected plan item pointing at first row cleanly
  const activePlanItem = useMemo(() => {
    if (batchPlan.length === 0) return null;
    return (
      batchPlan.find((p) => p.itemId === selectedPlanItemId) ?? batchPlan[0]
    );
  }, [batchPlan, selectedPlanItemId]);

  useEffect(() => {
    if (
      demoItemIndex !== null &&
      !batchPlan.some((p) => p.index === demoItemIndex)
    ) {
      setDemoProject(null);
      setDemoItemIndex(null);
      setDemoIsPlaying(false);
      setDemoPlayhead(0);
      setDemoSelectedClipIds([]);
    }
  }, [batchPlan, demoItemIndex]);

  const detailEditorItem = useMemo(() => {
    if (detailEditorItemIndex === null) return null;
    return batchPlan.find((p) => p.index === detailEditorItemIndex) ?? null;
  }, [batchPlan, detailEditorItemIndex]);

  const activeTitleTemplate = useMemo(
    () =>
      titleTemplates.find((t) => t.id === config.titleTemplateId) ??
      titleTemplates[0] ??
      null,
    [titleTemplates, config.titleTemplateId]
  );

  const demoTotalDuration = useMemo(
    () => (demoProject ? Math.max(0.5, getProjectDuration(demoProject.clips)) : 0),
    [demoProject]
  );

  const demoAudioClips = useMemo(
    () =>
      demoProject
        ? (demoProject.clips.filter((c) => c.type === 'audio') as AudioClip[])
        : [],
    [demoProject]
  );

  const standardProfileCount = useMemo(
    () => mergedRhythmProfiles.filter((p) => isBatchStandardProfile(p)).length,
    [mergedRhythmProfiles]
  );

  const parsedRhythmDraft = useMemo(
    () => parseRhythmDurationSequence(rhythmDraftPattern, rhythmDraftTotalDuration),
    [rhythmDraftPattern, rhythmDraftTotalDuration]
  );

  const customOverrideIdSet = useMemo(
    () => new Set((config.customRhythmProfiles ?? []).map((p) => p.id)),
    [config.customRhythmProfiles]
  );

  const isAdminLoggedIn = getStudioSessionInfo().isAdmin;

  const handleOpenRhythmEditor = useCallback(
    (prof?: RhythmProfileItem, createNew = false) => {
      if (createNew) {
        setRhythmEditTargetId(null);
        setRhythmDraftName(`Nhịp tùy chỉnh ${(config.customRhythmProfiles?.length ?? 0) + 1}`);
        setRhythmDraftPattern('1-1-0.5-3-4-2-1.5-2-3-2-5');
        setRhythmDraftTotalDuration(25);
        setRhythmEditorOpen(true);
        return;
      }
      const target =
        prof ??
        mergedRhythmProfiles.find((p) => config.selectedProfileIds.includes(p.id)) ??
        candidateProfiles[0]?.profile ??
        mergedRhythmProfiles[0];
      if (!target) {
        setRhythmEditTargetId(null);
        setRhythmDraftName('Nhịp tùy chỉnh 1');
        setRhythmDraftPattern('1-1-0.5-3-4-2-1.5-2-3-2-5');
        setRhythmDraftTotalDuration(25);
        setRhythmEditorOpen(true);
        return;
      }
      setRhythmEditTargetId(target.id);
      setRhythmDraftName(target.name);
      setRhythmDraftPattern(target.pattern);
      setRhythmDraftTotalDuration(target.totalDuration);
      setRhythmEditorOpen(true);
    },
    [mergedRhythmProfiles, config.selectedProfileIds, config.customRhythmProfiles, candidateProfiles]
  );

  const handleRhythmSceneValueChange = useCallback(
    (sceneIdx: number, nextSec: number) => {
      const clamped = Math.max(0.2, Math.min(15, Math.round(nextSec * 10) / 10));
      const base = [...parsedRhythmDraft.rawDurations];
      if (sceneIdx < 0 || sceneIdx >= base.length) return;
      base[sceneIdx] = clamped;
      const newSum = Math.round(base.reduce((s, v) => s + v, 0) * 100) / 100;
      setRhythmDraftPattern(base.join('-'));
      setRhythmDraftTotalDuration(Math.max(1, newSum));
    },
    [parsedRhythmDraft.rawDurations]
  );

  const handleAddRhythmScene = useCallback(() => {
    const base =
      parsedRhythmDraft.rawDurations.length > 0
        ? [...parsedRhythmDraft.rawDurations, 1.5]
        : [1, 1.5, 2];
    const newSum = Math.round(base.reduce((s, v) => s + v, 0) * 100) / 100;
    setRhythmDraftPattern(base.join('-'));
    setRhythmDraftTotalDuration(Math.max(1, newSum));
  }, [parsedRhythmDraft.rawDurations]);

  const handleRemoveRhythmScene = useCallback(
    (sceneIdx: number) => {
      if (parsedRhythmDraft.rawDurations.length <= 1) return;
      const base = parsedRhythmDraft.rawDurations.filter((_, idx) => idx !== sceneIdx);
      const newSum = Math.round(base.reduce((s, v) => s + v, 0) * 100) / 100;
      setRhythmDraftPattern(base.join('-'));
      setRhythmDraftTotalDuration(Math.max(1, newSum));
    },
    [parsedRhythmDraft.rawDurations]
  );

  const handleApplyInlineRhythm = useCallback(
    async (alsoSaveToAdmin = false) => {
      const cleanName = rhythmDraftName.trim() || 'Profile nhịp tùy chỉnh';
      if (!parsedRhythmDraft.valid || parsedRhythmDraft.effectiveDurations.length === 0) {
        onNotify?.(parsedRhythmDraft.errors[0] || 'Chuỗi nhịp chưa hợp lệ.');
        return;
      }
      const now = Date.now();
      const targetId = rhythmEditTargetId || generateId('rhythm_custom');
      const nextProf: RhythmProfileItem = {
        id: targetId,
        name: cleanName,
        pattern: parsedRhythmDraft.rawDurations.join('-'),
        totalDuration: parsedRhythmDraft.effectiveTotal,
        description: `${parsedRhythmDraft.effectiveDurations.length} cảnh • ${parsedRhythmDraft.effectiveTotal}s`,
        createdAt: now,
        updatedAt: now,
      };

      if (alsoSaveToAdmin && isAdminLoggedIn) {
        setRhythmSavingAdmin(true);
        try {
          const existsInAdmin = rhythmProfiles.some((p) => p.id === targetId);
          const nextAdminProfiles = existsInAdmin
            ? rhythmProfiles.map((p) => (p.id === targetId ? nextProf : p))
            : [...rhythmProfiles, nextProf];
          await repoSetTitleTemplateAccessConfig({ rhythmProfiles: nextAdminProfiles });
          setConfig((prev) => {
            const cleanedCustoms = (prev.customRhythmProfiles ?? []).filter(
              (cp) => cp.id !== targetId
            );
            const nextSelected = prev.selectedProfileIds.includes(targetId)
              ? prev.selectedProfileIds
              : [targetId];
            return {
              ...prev,
              profileMode: 'manual',
              selectedProfileIds: nextSelected,
              customRhythmProfiles: cleanedCustoms,
            };
          });
          setRhythmEditorOpen(false);
          onNotify?.(`Đã lưu Profile nhịp "${cleanName}" vào Kho Admin & áp dụng ngay.`);
        } catch (err) {
          onNotify?.(
            err instanceof Error ? err.message : 'Không thể lưu Profile vào Kho Admin.'
          );
        } finally {
          setRhythmSavingAdmin(false);
        }
        return;
      }

      setConfig((prev) => {
        const existingCustoms = prev.customRhythmProfiles ?? [];
        const hasSame = existingCustoms.some((cp) => cp.id === targetId);
        const nextCustoms = hasSame
          ? existingCustoms.map((cp) => (cp.id === targetId ? nextProf : cp))
          : [...existingCustoms, nextProf];
        const nextSelected = prev.selectedProfileIds.includes(targetId)
          ? prev.selectedProfileIds
          : [...prev.selectedProfileIds, targetId];
        return {
          ...prev,
          profileMode: 'manual',
          selectedProfileIds:
            prev.profileMode === 'auto' ? [targetId] : nextSelected,
          customRhythmProfiles: nextCustoms,
        };
      });
      setRhythmEditorOpen(false);
      onNotify?.(
        `Đã áp dụng nhịp "${cleanName}" (${parsedRhythmDraft.effectiveDurations.length} cảnh · ${parsedRhythmDraft.effectiveTotal}s).`
      );
    },
    [
      rhythmDraftName,
      parsedRhythmDraft,
      rhythmEditTargetId,
      isAdminLoggedIn,
      rhythmProfiles,
      onNotify,
    ]
  );

  const handleResetCustomRhythmProfile = useCallback(
    (profileId: string) => {
      setConfig((prev) => ({
        ...prev,
        customRhythmProfiles: (prev.customRhythmProfiles ?? []).filter(
          (cp) => cp.id !== profileId
        ),
      }));
      onNotify?.('Đã khôi phục Profile về cấu hình gốc.');
    },
    [onNotify]
  );

  const handleBuildCurrentPreset = useCallback(
    (name: string, description?: string): BatchPresetTemplate => {
      return buildBatchPresetFromState({
        name,
        description,
        source: 'local',
        config,
        mergedRhythmProfiles,
        titleTemplates,
        introPool,
        outroPool,
        musicPool,
        overlayPool,
        lutPool,
      });
    },
    [
      config,
      mergedRhythmProfiles,
      titleTemplates,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
    ]
  );

  const handleSavePresetToLibrary = useCallback(
    async (andDownloadJson: boolean) => {
      const cleanName =
        presetNameDraft.trim() ||
        activePresetName ||
        `${config.batchNamePrefix || 'ThienLinh'}_Mau_${new Date().toLocaleDateString('vi-VN')}`;
      const preset = handleBuildCurrentPreset(cleanName, presetDescDraft);
      try {
        await saveBatchPresetToDb(preset);
        if (andDownloadJson) {
          downloadBatchPresetJsonFile(preset);
        }
        setActivePresetId(preset.id);
        setActivePresetName(preset.name);
        setShowSavePresetForm(false);
        setPresetNameDraft('');
        setPresetDescDraft('');
        setPresetFeedback({
          kind: 'ok',
          title: andDownloadJson
            ? `Đã lưu "${preset.name}" & tải file .json về máy!`
            : `Đã lưu Bộ mẫu "${preset.name}" vào thư viện máy.`,
          details: andDownloadJson
            ? [
                'Bạn có thể upload tệp .rhythm-preset.json vừa tải lên Google Drive (thư mục Presets hoặc thư mục gốc) để dùng chung mọi máy.',
              ]
            : ['Bạn có thể chọn lại bộ mẫu này bất cứ lúc nào cho lô video mới.'],
        });
        onNotify?.(
          andDownloadJson
            ? `Đã lưu & tải bộ mẫu "${preset.name}".`
            : `Đã lưu bộ mẫu "${preset.name}" vào thư viện.`
        );
      } catch (err) {
        onNotify?.(
          err instanceof Error ? err.message : 'Không thể lưu bộ mẫu cấu hình.'
        );
      }
    },
    [
      presetNameDraft,
      presetDescDraft,
      activePresetName,
      config.batchNamePrefix,
      handleBuildCurrentPreset,
      onNotify,
    ]
  );

  const handleQuickDownloadPreset = useCallback(() => {
    const cleanName =
      presetNameDraft.trim() ||
      activePresetName ||
      `${config.batchNamePrefix || 'ThienLinh_Preset'}_${config.aspectRatio.replace(':', 'x')}`;
    const preset = handleBuildCurrentPreset(cleanName, presetDescDraft);
    downloadBatchPresetJsonFile(preset);
    setPresetFeedback({
      kind: 'ok',
      title: `Đã tải file cấu hình "${preset.name}" (.rhythm-preset.json)`,
      details: [
        'Tệp lưu đầy đủ: Profile nhịp cắt, LUT màu, Title, Intro, Outro, Overlay (.mov), Nhạc nền và toàn bộ thông số tinh chỉnh.',
        'Upload tệp này lên Google Drive (thư mục Presets) để tự động đồng bộ về app.',
      ],
    });
    onNotify?.(`Đã tải xuống bộ mẫu "${preset.name}".`);
  }, [
    presetNameDraft,
    presetDescDraft,
    activePresetName,
    config.batchNamePrefix,
    config.aspectRatio,
    handleBuildCurrentPreset,
    onNotify,
  ]);

  const handleApplySavedPreset = useCallback(
    (preset: BatchPresetTemplate) => {
      const res = applyBatchPresetToState({
        preset,
        currentSelectedSourceIds: config.selectedSourceIds,
        baseRhythmProfiles: rhythmProfiles,
        titleTemplates,
        brandAssets,
        introOutroPresets,
        sharedConfig,
        probedDurations,
        audioAssets,
        localUploadedOverlays,
        customDbLuts,
        localUploadedLuts,
        driveFolderAssets,
        driveFolderLuts,
      });

      if (res.importedTitleTemplates.length > 0) {
        setTitleTemplates((prev) => {
          const existingIds = new Set(prev.map((t) => t.id));
          const additions = res.importedTitleTemplates.filter(
            (t) => !existingIds.has(t.id)
          );
          return additions.length > 0 ? [...prev, ...additions] : prev;
        });
      }

      setConfig(res.nextConfig);
      setActivePresetId(preset.id);
      setActivePresetName(preset.name);
      setPlanSeed((s) => s + 1);

      const hasWarnings = res.warnings.length > 0;
      setPresetFeedback({
        kind: hasWarnings ? 'warn' : 'ok',
        title: `Đã áp dụng Bộ mẫu "${preset.name}"${
          hasWarnings ? ' (một số tệp chưa có sẵn)' : ''
        }`,
        details: hasWarnings ? res.warnings : res.matchedDetails,
      });
      onNotify?.(`Đã áp dụng bộ mẫu "${preset.name}" cho ${config.selectedSourceIds.length} video nguồn.`);
    },
    [
      config.selectedSourceIds,
      rhythmProfiles,
      titleTemplates,
      brandAssets,
      introOutroPresets,
      sharedConfig,
      probedDurations,
      audioAssets,
      localUploadedOverlays,
      customDbLuts,
      localUploadedLuts,
      driveFolderAssets,
      driveFolderLuts,
      onNotify,
    ]
  );

  const handleImportPresetJsonFile = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = parseBatchPresetJsonText(text, {
          fallbackName: file.name,
          source: 'imported',
        });
        if (!parsed.valid) {
          setPresetFeedback({
            kind: 'err',
            title: 'Không thể nạp file Bộ mẫu',
            details: [parsed.error],
          });
          onNotify?.(parsed.error);
          return;
        }
        await saveBatchPresetToDb(parsed.preset);
        handleApplySavedPreset(parsed.preset);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Lỗi khi đọc tệp cấu hình JSON.';
        setPresetFeedback({
          kind: 'err',
          title: 'Lỗi nạp file Bộ mẫu',
          details: [msg],
        });
        onNotify?.(msg);
      }
    },
    [handleApplySavedPreset, onNotify]
  );

  const handleDeleteSavedPreset = useCallback(
    async (preset: BatchPresetTemplate) => {
      try {
        await deleteBatchPresetFromDb(preset.id);
        if (activePresetId === preset.id) {
          setActivePresetId(null);
          setActivePresetName(null);
        }
        onNotify?.(`Đã xóa bộ mẫu "${preset.name}".`);
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Không thể xóa bộ mẫu.');
      }
    },
    [activePresetId, onNotify]
  );

  const completedOutputs = useMemo(() => {
    const out: BatchRenderedOutput[] = [];
    for (const item of batchPlan) {
      const row = renderRows[item.itemId];
      if (row?.state === 'done' && row.output) {
        out.push(row.output);
      }
    }
    return out;
  }, [batchPlan, renderRows]);

  const handleUploadSourceVideos = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const added = await onImportMediaAssets(files);
      const addedVideos = added.filter((a) => a.type === 'video');
      if (addedVideos.length > 0) {
        setConfig((prev) => ({
          ...prev,
          selectedSourceIds: Array.from(
            new Set([...prev.selectedSourceIds, ...addedVideos.map((v) => v.id)])
          ),
        }));
        onNotify?.(`Đã thêm ${addedVideos.length} video nguồn vào danh sách dựng.`);
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Không thể tải video lên.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadMusicFile = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const added = await onImportMediaAssets(files);
      const firstAudio = added.find((a) => a.type === 'audio');
      if (firstAudio) {
        setConfig((prev) => ({
          ...prev,
          musicSourceScope: 'library',
          musicMode: prev.musicMode === 'none' ? 'manual' : prev.musicMode,
          musicChoiceId: `media:${firstAudio.id}`,
        }));
        onNotify?.(`Đã tải nhạc nền: ${firstAudio.name}`);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể tải file nhạc.');
    } finally {
      e.target.value = '';
    }
  };

  const handleUploadIntroOutroFiles = async (
    kind: 'intro' | 'outro',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploadingSlotKind(kind);
    const createdAssets: BrandAssetItem[] = [];
    const durUpdates: Record<string, number> = {};

    try {
      for (const file of files) {
        const media = await createMediaAssetFromFile(file, true);
        if (media.type !== 'video' && media.type !== 'image') continue;
        const now = Date.now();
        const brandItem: BrandAssetItem = {
          id: generateId(kind === 'intro' ? 'ba_intro' : 'ba_outro'),
          name: file.name.replace(/\.[^.]+$/, '') || file.name,
          category: kind === 'intro' ? 'intro_video' : 'outro_video',
          folderId: kind === 'intro' ? 'folder_intro' : 'folder_outro',
          mimeType: media.mimeType,
          mediaType: media.type,
          width: media.width || 1080,
          height: media.height || 1920,
          duration:
            media.type === 'image'
              ? kind === 'intro'
                ? sharedConfig.introDuration || 3.5
                : sharedConfig.outroDuration || 4.5
              : Math.max(0.5, Math.min(30, media.duration || 4)),
          size: media.size,
          objectUrl: media.objectUrl,
          blob: media.blob || file,
          tags: [kind, 'batch_upload'],
          createdAt: now,
          updatedAt: now,
        };
        await repoSaveBrandAsset(brandItem);
        createdAssets.push(brandItem);
        if (brandItem.duration) {
          durUpdates[brandItem.id] = brandItem.duration;
        }
      }

      if (createdAssets.length > 0) {
        setBrandAssets((prev) => [...createdAssets, ...prev]);
        setProbedDurations((prev) => ({ ...prev, ...durUpdates }));
        const firstChoiceId = `asset:${createdAssets[0].id}`;
        setConfig((prev) => {
          if (kind === 'intro') {
            return {
              ...prev,
              introSourceScope: 'library',
              introMode:
                prev.introMode === 'none'
                  ? createdAssets.length > 1
                    ? 'auto_no_repeat'
                    : 'manual'
                  : prev.introMode,
              introChoiceId:
                createdAssets.length === 1 ? firstChoiceId : prev.introChoiceId,
            };
          }
          return {
            ...prev,
            outroSourceScope: 'library',
            outroMode:
              prev.outroMode === 'none'
                ? createdAssets.length > 1
                  ? 'auto_no_repeat'
                  : 'manual'
                : prev.outroMode,
            outroChoiceId:
              createdAssets.length === 1 ? firstChoiceId : prev.outroChoiceId,
          };
        });
        onNotify?.(
          `Đã tải ${createdAssets.length} file ${
            kind === 'intro' ? 'Intro' : 'Outro'
          } vào kho sử dụng ngay.`
        );
      } else {
        onNotify?.('Hãy chọn file Video (MP4/MOV/WebM) hoặc Ảnh (PNG/JPG).');
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error
          ? err.message
          : `Không thể tải file ${kind === 'intro' ? 'Intro' : 'Outro'}.`
      );
    } finally {
      setUploadingSlotKind(null);
    }
  };

  const handleUploadOverlayFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploadingSlotKind('overlay');
    const created: MediaAsset[] = [];
    const durUpdates: Record<string, number> = {};

    try {
      for (const file of files) {
        const asset = await createMediaAssetFromFile(file, true);
        if (asset.type !== 'video' && asset.type !== 'image') continue;
        const fixed: MediaAsset = {
          ...asset,
          id: generateId('ov_local'),
          duration:
            asset.type === 'image'
              ? 8
              : Math.max(0.5, asset.duration || 5),
        };
        created.push(fixed);
        durUpdates[fixed.id] = fixed.duration;
      }

      if (created.length > 0) {
        setLocalUploadedOverlays((prev) => [...created, ...prev]);
        setProbedDurations((prev) => ({ ...prev, ...durUpdates }));
        const firstChoiceId = `media_ov:${created[0].id}`;
        setConfig((prev) => ({
          ...prev,
          overlayEnabled: true,
          overlaySourceScope: 'library',
          overlayMode:
            created.length > 1 && prev.overlayMode === 'single'
              ? 'random_cycle'
              : prev.overlayMode,
          overlayChoiceId:
            created.length === 1 ? firstChoiceId : prev.overlayChoiceId || firstChoiceId,
        }));
        onNotify?.(`Đã nạp ${created.length} file Overlay (.MOV/Video/Ảnh).`);
      } else {
        onNotify?.('Hãy chọn file .MOV, MP4, WebM hoặc PNG trong suốt.');
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Không thể tải file Overlay.'
      );
    } finally {
      setUploadingSlotKind(null);
    }
  };

  const handleUploadLutFiles = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setUploadingSlotKind('lut');
    const parsedLuts: CubeLutAsset[] = [];
    try {
      for (const file of files) {
        const lut = await parseCubeLutFile(file);
        parsedLuts.push(lut);
        try {
          await saveCubeLutToDb(lut);
        } catch {
          // Keep in session memory if IDB write skipped
        }
      }
      if (parsedLuts.length > 0) {
        setLocalUploadedLuts((prev) => [...parsedLuts, ...prev]);
        setCustomDbLuts((prev) => {
          const ids = new Set(parsedLuts.map((l) => l.id));
          return [...parsedLuts, ...prev.filter((l) => !ids.has(l.id))];
        });
        setConfig((prev) => ({
          ...prev,
          lutEnabled: true,
          lutSourceScope: 'library',
          lutMode:
            parsedLuts.length > 1 && prev.lutMode === 'single'
              ? 'random_cycle'
              : prev.lutMode,
          lutChoiceId:
            parsedLuts.length === 1 ? parsedLuts[0].id : prev.lutChoiceId || parsedLuts[0].id,
        }));
        onNotify?.(`Đã nạp ${parsedLuts.length} LUT màu (.cube).`);
      }
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Tệp .cube không hợp lệ.'
      );
    } finally {
      setUploadingSlotKind(null);
    }
  };

  const fetchDriveFoldersList = useCallback(
    async (opts?: { parentId?: string; search?: string }) => {
      const parentId = opts?.parentId ?? defaultDriveRootId ?? undefined;
      if (!parentId) {
        setDriveFolders([]);
        return;
      }
      setDriveFolderListLoading(true);
      setDrivePickerError(null);
      try {
        const list = await listPublicDriveFolders({
          parentId,
          search: opts?.search,
        });
        setDriveFolders(list);
      } catch (err) {
        setDrivePickerError(
          err instanceof Error
            ? err.message
            : 'Không thể tải danh sách thư mục từ Google Drive.'
        );
      } finally {
        setDriveFolderListLoading(false);
      }
    },
    [defaultDriveRootId]
  );

  const handleOpenDriveFolderPicker = (slot: DrivePickerSlotKey) => {
    setDrivePickerSlot(slot);
    setDriveFolderStack([]);
    setDriveFolderSearch('');
    setDriveFolderUrlDraft('');
    setDrivePickerError(null);
    if (defaultDriveRootId) {
      void fetchDriveFoldersList({ parentId: defaultDriveRootId });
    } else {
      setDriveFolders([]);
    }
  };

  const handleSelectDriveFolder = async (
    slot: DrivePickerSlotKey,
    folder: DriveFolderSummary
  ) => {
    setDrivePickerSlot(null);
    setConfig((prev) => {
      if (slot === 'intro') {
        return {
          ...prev,
          introSourceScope: 'drive_folder',
          introDriveFolderId: folder.id,
          introDriveFolderName: folder.name,
        };
      }
      if (slot === 'outro') {
        return {
          ...prev,
          outroSourceScope: 'drive_folder',
          outroDriveFolderId: folder.id,
          outroDriveFolderName: folder.name,
        };
      }
      if (slot === 'overlay') {
        return {
          ...prev,
          overlaySourceScope: 'drive_folder',
          overlayDriveFolderId: folder.id,
          overlayDriveFolderName: folder.name,
        };
      }
      if (slot === 'lut') {
        return {
          ...prev,
          lutSourceScope: 'drive_folder',
          lutDriveFolderId: folder.id,
          lutDriveFolderName: folder.name,
        };
      }
      return {
        ...prev,
        musicSourceScope: 'drive_folder',
        musicDriveFolderId: folder.id,
        musicDriveFolderName: folder.name,
      };
    });

    setDriveSlotLoading({
      slot,
      label: `Đang quét thư mục "${folder.name}" trên Google Drive...`,
    });

    try {
      const entries = await listMediaFilesInPublicDriveFolder(folder.id, slot);
      if (entries.length === 0) {
        if (slot === 'lut') {
          setDriveFolderLuts([]);
        } else {
          setDriveFolderAssets((prev) => ({ ...prev, [slot]: [] }));
        }
        const emptyKind =
          slot === 'music'
            ? 'nhạc (MP3/WAV/M4A)'
            : slot === 'lut'
            ? 'LUT màu (.cube)'
            : slot === 'overlay'
            ? 'Overlay (.MOV/MP4/PNG)'
            : 'Video/Ảnh';
        onNotify?.(`Thư mục "${folder.name}" chưa có tệp ${emptyKind} nào.`);
        return;
      }

      if (slot === 'lut') {
        const loadedLuts: CubeLutAsset[] = [];
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const cacheKey = `lut:${entry.id}:${entry.modifiedTime || ''}`;
          const cachedLut = driveLutCacheRef.current.get(cacheKey);
          if (cachedLut) {
            loadedLuts.push(cachedLut);
            continue;
          }
          setDriveSlotLoading({
            slot,
            label: `Đang tải LUT ${i + 1}/${entries.length}: ${entry.name}`,
          });
          const blob = await downloadPublicDriveFileBlob(
            entry.id,
            undefined,
            entry.size
          );
          const text = await blob.text();
          try {
            const parsed = parseCubeLutText(text, entry.name, blob.size);
            const fixedLut: CubeLutAsset = {
              ...parsed,
              id: `drv_lut_${entry.id}`,
            };
            driveLutCacheRef.current.set(cacheKey, fixedLut);
            loadedLuts.push(fixedLut);
          } catch {
            // Skip malformed .cube files cleanly
          }
        }
        setDriveFolderLuts(loadedLuts);
        if (loadedLuts.length > 0) {
          setConfig((prev) => ({
            ...prev,
            lutEnabled: true,
            lutChoiceId: loadedLuts[0].id,
          }));
          onNotify?.(
            `Đã nạp ${loadedLuts.length} file LUT (.cube) từ Drive "${folder.name}".`
          );
        } else {
          onNotify?.(`Không có tệp .cube 3D LUT hợp lệ trong "${folder.name}".`);
        }
        return;
      }

      const loaded: MediaAsset[] = [];
      const durUpdates: Record<string, number> = {};

      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        const cacheKey = `${slot}:${entry.id}:${entry.modifiedTime || ''}`;
        const cached = driveAssetCacheRef.current.get(cacheKey);
        if (cached) {
          loaded.push(cached);
          durUpdates[cached.id] = cached.duration;
          continue;
        }

        setDriveSlotLoading({
          slot,
          label: `Đang tải ${i + 1}/${entries.length} từ Drive: ${entry.name}`,
        });

        const blob = await downloadPublicDriveFileBlob(
          entry.id,
          undefined,
          entry.size
        );
        const lowerName = entry.name.toLowerCase();
        const fallbackMime = lowerName.endsWith('.mov')
          ? 'video/quicktime'
          : entry.mimeType || blob.type || 'application/octet-stream';
        const file = new File([blob], entry.name, {
          type: fallbackMime,
        });
        const asset = await createMediaAssetFromFile(file, true);
        const fixedAsset: MediaAsset = {
          ...asset,
          id: `drv_${slot}_${entry.id}`,
        };
        driveAssetCacheRef.current.set(cacheKey, fixedAsset);
        loaded.push(fixedAsset);
        durUpdates[fixedAsset.id] = fixedAsset.duration;
      }

      setProbedDurations((prev) => ({ ...prev, ...durUpdates }));
      setDriveFolderAssets((prev) => ({ ...prev, [slot]: loaded }));

      if (loaded.length > 0) {
        const firstChoice =
          slot === 'overlay'
            ? `drive_ov:${loaded[0].id}`
            : `drive:${loaded[0].id}`;
        setConfig((prev) => {
          if (slot === 'intro') {
            return {
              ...prev,
              introMode:
                prev.introMode === 'none' ? 'auto_no_repeat' : prev.introMode,
              introChoiceId: firstChoice,
            };
          }
          if (slot === 'outro') {
            return {
              ...prev,
              outroMode:
                prev.outroMode === 'none' ? 'auto_no_repeat' : prev.outroMode,
              outroChoiceId: firstChoice,
            };
          }
          if (slot === 'overlay') {
            return {
              ...prev,
              overlayEnabled: true,
              overlayChoiceId: firstChoice,
            };
          }
          return {
            ...prev,
            musicMode:
              prev.musicMode === 'none' ? 'auto_no_repeat' : prev.musicMode,
            musicChoiceId: firstChoice,
          };
        });
      }

      onNotify?.(
        `Đã nạp ${loaded.length} tệp từ thư mục Drive "${folder.name}".`
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error
          ? err.message
          : 'Không thể tải tệp từ thư mục Google Drive.'
      );
    } finally {
      setDriveSlotLoading(null);
    }
  };

  const updateVideoMetaOverride = useCallback(
    (
      videoIndex: number,
      patch: Partial<BatchPerVideoMetaOverride> | null
    ) => {
      setConfig((prev) => {
        const nextMap = { ...(prev.videoMetaOverridesByIndex || {}) };
        if (patch === null) {
          delete nextMap[videoIndex];
        } else {
          nextMap[videoIndex] = { ...(nextMap[videoIndex] || {}), ...patch };
        }
        return { ...prev, videoMetaOverridesByIndex: nextMap };
      });
    },
    []
  );

  const updateVideoSlotOverride = useCallback(
    (
      kind: 'intro' | 'outro',
      videoIndex: number,
      patch: Partial<BatchPerVideoSlotOverride> | null
    ) => {
      setConfig((prev) => {
        const key =
          kind === 'intro' ? 'introOverridesByIndex' : 'outroOverridesByIndex';
        const nextMap = { ...(prev[key] || {}) };
        if (patch === null) {
          delete nextMap[videoIndex];
        } else {
          nextMap[videoIndex] = { ...(nextMap[videoIndex] || {}), ...patch };
        }
        return { ...prev, [key]: nextMap };
      });
    },
    []
  );

  const updateVideoMusicOverride = useCallback(
    (
      videoIndex: number,
      patch: Partial<BatchPerVideoMusicOverride> | null
    ) => {
      setConfig((prev) => {
        const nextMap = { ...(prev.musicOverridesByIndex || {}) };
        if (patch === null) {
          delete nextMap[videoIndex];
        } else {
          nextMap[videoIndex] = { ...(nextMap[videoIndex] || {}), ...patch };
        }
        return { ...prev, musicOverridesByIndex: nextMap };
      });
    },
    []
  );

  const updateVideoTitleOverride = useCallback(
    (
      videoIndex: number,
      patch: Partial<BatchPerVideoTitleOverride> | null
    ) => {
      setConfig((prev) => {
        const nextOverrides = { ...(prev.titleOverridesByIndex || {}) };
        if (patch === null) {
          delete nextOverrides[videoIndex];
        } else {
          const cur = nextOverrides[videoIndex] || {};
          nextOverrides[videoIndex] = { ...cur, ...patch };
        }
        return { ...prev, titleOverridesByIndex: nextOverrides };
      });
    },
    []
  );

  const updateVideoOverlayOverride = useCallback(
    (
      videoIndex: number,
      patch: Partial<BatchPerVideoOverlayOverride> | null
    ) => {
      setConfig((prev) => {
        const nextMap = { ...(prev.overlayOverridesByIndex || {}) };
        if (patch === null) {
          delete nextMap[videoIndex];
        } else {
          nextMap[videoIndex] = { ...(nextMap[videoIndex] || {}), ...patch };
        }
        return { ...prev, overlayOverridesByIndex: nextMap };
      });
    },
    []
  );

  const updateVideoLutOverride = useCallback(
    (
      videoIndex: number,
      patch: Partial<BatchPerVideoLutOverride> | null
    ) => {
      setConfig((prev) => {
        const nextMap = { ...(prev.lutOverridesByIndex || {}) };
        if (patch === null) {
          delete nextMap[videoIndex];
        } else {
          nextMap[videoIndex] = { ...(nextMap[videoIndex] || {}), ...patch };
        }
        return { ...prev, lutOverridesByIndex: nextMap };
      });
    },
    []
  );

  const resetAllOverridesForVideo = useCallback(
    (videoIndex: number) => {
      setConfig((prev) => {
        const nextMeta = { ...(prev.videoMetaOverridesByIndex || {}) };
        const nextIntro = { ...(prev.introOverridesByIndex || {}) };
        const nextOutro = { ...(prev.outroOverridesByIndex || {}) };
        const nextMusic = { ...(prev.musicOverridesByIndex || {}) };
        const nextTitle = { ...(prev.titleOverridesByIndex || {}) };
        const nextOverlay = { ...(prev.overlayOverridesByIndex || {}) };
        const nextLut = { ...(prev.lutOverridesByIndex || {}) };
        delete nextMeta[videoIndex];
        delete nextIntro[videoIndex];
        delete nextOutro[videoIndex];
        delete nextMusic[videoIndex];
        delete nextTitle[videoIndex];
        delete nextOverlay[videoIndex];
        delete nextLut[videoIndex];
        return {
          ...prev,
          videoMetaOverridesByIndex: nextMeta,
          introOverridesByIndex: nextIntro,
          outroOverridesByIndex: nextOutro,
          musicOverridesByIndex: nextMusic,
          titleOverridesByIndex: nextTitle,
          overlayOverridesByIndex: nextOverlay,
          lutOverridesByIndex: nextLut,
        };
      });
      onNotify?.(`Đã khôi phục toàn bộ cấu hình mặc định cho Video #${videoIndex}.`);
    },
    [onNotify]
  );

  const ensureSelectedVideosAnalyzed = useCallback(async (): Promise<
    Record<string, SourceVideoAnalysis>
  > => {
    const selectedVideos = config.selectedSourceIds
      .map((id) => sourceVideoAssets.find((v) => v.id === id))
      .filter((v): v is MediaAsset => Boolean(v));

    const missing = selectedVideos.filter((v) => {
      const cached = videoAnalyses[v.id];
      return !cached || cached.fingerprint !== buildAssetFingerprint(v);
    });

    if (missing.length === 0) return videoAnalyses;

    setIsAnalyzingBatchSources(true);
    setAnalysisLabel(`Đang kiểm tra 0/${missing.length} video nguồn...`);
    try {
      const analyzed = await analyzeVideoAssetsBatch(missing, {
        onProgress: (done, total, name) => {
          setAnalysisLabel(`Đang kiểm tra ${done}/${total}: ${name}`);
        },
      });
      const merged = { ...videoAnalyses, ...analyzed };
      onUpdateVideoAnalyses(merged);
      return merged;
    } finally {
      setIsAnalyzingBatchSources(false);
      setAnalysisLabel('');
    }
  }, [config.selectedSourceIds, sourceVideoAssets, videoAnalyses, onUpdateVideoAnalyses]);

  const handlePreviewDemoItem = async (
    item: BatchPlanItem,
    opts?: {
      seekToTime?: number;
      autoPlay?: boolean;
      selectClipType?: 'overlay' | 'text';
      silentErrors?: boolean;
    }
  ) => {
    if (isRunningBatch) return;
    const reqSeq = ++previewRequestSeqRef.current;
    setSelectedPlanItemId(item.itemId);
    setDemoLoadingItemId(item.itemId);
    if (!opts?.silentErrors) {
      setBatchError(null);
    }
    setDemoIsPlaying(false);

    try {
      const analyses = await ensureSelectedVideosAnalyzed();
      if (previewRequestSeqRef.current !== reqSeq) return;
      const postCheck = evaluateBatchRhythmFeasibility(
        { ...config, videoCount: 1 },
        [item.profile],
        sourceVideoAssets,
        analyses
      );
      if (postCheck.usableVideoCount === 0) {
        throw new Error(
          postCheck.errors[0] || 'Không có video nguồn hợp lệ để dựng Demo.'
        );
      }

      const compiled = await compileBatchItemToProject({
        item,
        config,
        sourceVideos: sourceVideoAssets,
        videoAnalyses: analyses,
        sharedConfig,
        brandLogos,
        titleTemplates,
        musicAnalysisCache: musicAnalysisCacheRef.current,
        fps: item.fpsOverride || project.fps || 30,
        overlayPool,
      });
      if (previewRequestSeqRef.current !== reqSeq) return;

      setDemoProject(compiled.project);
      setDemoItemIndex(item.index);
      setDemoMusicSummary(compiled.musicSummary);
      setDemoTitleSummary(compiled.titleSummary);
      const targetTime =
        typeof opts?.seekToTime === 'number'
          ? Math.max(0, Math.min(item.totalDuration - 0.1, opts.seekToTime))
          : 0;
      setDemoPlayhead(targetTime);
      setDemoIsPlaying(opts?.autoPlay !== undefined ? opts.autoPlay : true);

      if (opts?.selectClipType) {
        const matchedClip = compiled.project.clips.find(
          (c) =>
            c.type === opts.selectClipType &&
            (opts.selectClipType === 'text' ? c.id.endsWith('_title') : true)
        );
        setDemoSelectedClipIds(matchedClip ? [matchedClip.id] : []);
      } else {
        setDemoSelectedClipIds([]);
      }
    } catch (err) {
      if (!opts?.silentErrors && previewRequestSeqRef.current === reqSeq) {
        setBatchError(
          err instanceof Error ? err.message : 'Không thể dựng bản Demo cho mục này.'
        );
      }
    } finally {
      if (previewRequestSeqRef.current === reqSeq) {
        setDemoLoadingItemId(null);
      }
    }
  };

  const handlePreviewDemoItemRef = useRef(handlePreviewDemoItem);
  handlePreviewDemoItemRef.current = handlePreviewDemoItem;

  const onPreviewDemoItemStable = useCallback(
    (
      item: BatchPlanItem,
      opts?: {
        seekToTime?: number;
        autoPlay?: boolean;
        selectClipType?: 'overlay' | 'text';
        silentErrors?: boolean;
      }
    ) => {
      void handlePreviewDemoItemRef.current(item, opts);
    },
    []
  );

  const handleSelectBatchPlanItem = useCallback(
    (itemId: string, opts?: { fromControl?: boolean }) => {
      const targetItem = batchPlan.find((p) => p.itemId === itemId);
      if (!targetItem) return;

      const isAlreadyFocused =
        activePlanItem?.itemId === targetItem.itemId &&
        (demoProject === null || demoItemIndex === targetItem.index);

      if (opts?.fromControl && isAlreadyFocused) {
        return;
      }

      previewRequestSeqRef.current += 1;
      setSelectedPlanItemId(targetItem.itemId);
      setDemoIsPlaying(false);
      setDemoPlayhead(0);
      setDemoSelectedClipIds([]);
      setDemoProject(null);
      setDemoItemIndex(null);

      if (
        !isRunningBatch &&
        sourceVideoAssets.length > 0 &&
        config.selectedSourceIds.length > 0
      ) {
        void handlePreviewDemoItemRef.current(targetItem, {
          seekToTime: 0,
          autoPlay: false,
          silentErrors: true,
        });
      }
    },
    [
      batchPlan,
      activePlanItem?.itemId,
      demoProject,
      demoItemIndex,
      isRunningBatch,
      sourceVideoAssets.length,
      config.selectedSourceIds.length,
    ]
  );

  const handleRemoveBatchItem = useCallback(
    (item: BatchPlanItem) => {
      if (isRunningBatch) return;

      const removedPos = batchPlan.findIndex((p) => p.itemId === item.itemId);
      const remainingCount = Math.max(0, batchPlan.length - 1);

      setUndoPast((prev) => [
        ...prev.slice(-29),
        {
          config,
          demoProject: demoProject ? { ...demoProject, clips: [...demoProject.clips] } : null,
          extraCustomClips: [...extraCustomClips],
        },
      ]);
      setUndoFuture([]);

      setConfig((prev) => ({
        ...prev,
        videoCount: remainingCount,
        videoMetaOverridesByIndex: shiftRecordAfterRemoval(
          prev.videoMetaOverridesByIndex,
          item.index
        ),
        introOverridesByIndex: shiftRecordAfterRemoval(
          prev.introOverridesByIndex,
          item.index
        ),
        outroOverridesByIndex: shiftRecordAfterRemoval(
          prev.outroOverridesByIndex,
          item.index
        ),
        musicOverridesByIndex: shiftRecordAfterRemoval(
          prev.musicOverridesByIndex,
          item.index
        ),
        titleOverridesByIndex: shiftRecordAfterRemoval(
          prev.titleOverridesByIndex,
          item.index
        ),
        overlayOverridesByIndex: shiftRecordAfterRemoval(
          prev.overlayOverridesByIndex,
          item.index
        ),
        lutOverridesByIndex: shiftRecordAfterRemoval(
          prev.lutOverridesByIndex,
          item.index
        ),
      }));

      const existingRow = renderRows[item.itemId];
      if (existingRow?.output?.opfsFileName) {
        opfsFilesToCleanRef.current.delete(existingRow.output.opfsFileName);
        void deleteOpfsExportFile(existingRow.output.opfsFileName);
      }
      fallbackBlobsRef.current.delete(item.itemId);
      setRenderRows((prev) => {
        if (!(item.itemId in prev)) return prev;
        const copy = { ...prev };
        delete copy[item.itemId];
        return copy;
      });
      setZipResult(null);

      setDetailEditorItemIndex((cur) => {
        if (cur === null) return null;
        if (cur === item.index) return null;
        return cur > item.index ? cur - 1 : cur;
      });

      const wasFocused =
        activePlanItem?.itemId === item.itemId || demoItemIndex === item.index;
      if (wasFocused) {
        previewRequestSeqRef.current += 1;
        setDemoIsPlaying(false);
        setDemoPlayhead(0);
        setDemoProject(null);
        setDemoItemIndex(null);
        setDemoSelectedClipIds([]);

        if (remainingCount === 0) {
          setSelectedPlanItemId(null);
        } else {
          const nextIdx = Math.min(Math.max(1, removedPos + 1), remainingCount);
          setSelectedPlanItemId(`batch_item_${nextIdx}`);
        }
      }

      onNotify?.(`Đã xóa "${item.outputName}" khỏi danh sách Batch.`);
    },
    [
      isRunningBatch,
      batchPlan,
      config,
      demoProject,
      extraCustomClips,
      renderRows,
      activePlanItem?.itemId,
      demoItemIndex,
      onNotify,
    ]
  );

  const handleOpenItemInMainTimeline = useCallback(
    async (item: BatchPlanItem) => {
      if (!onOpenTimelineWithProject || isRunningBatch) return;
      setDemoLoadingItemId(item.itemId);
      setBatchError(null);
      try {
        const analyses = await ensureSelectedVideosAnalyzed();
        const compiled = await compileBatchItemToProject({
          item,
          config,
          sourceVideos: sourceVideoAssets,
          videoAnalyses: analyses,
          sharedConfig,
          brandLogos,
          titleTemplates,
          musicAnalysisCache: musicAnalysisCacheRef.current,
          fps: item.fpsOverride || project.fps || 30,
          overlayPool,
        });
        setDetailEditorItemIndex(null);
        onOpenTimelineWithProject(compiled.project);
      } catch (err) {
        setBatchError(
          err instanceof Error
            ? err.message
            : 'Không thể mở video này lên Timeline chính.'
        );
      } finally {
        setDemoLoadingItemId(null);
      }
    },
    [
      onOpenTimelineWithProject,
      isRunningBatch,
      ensureSelectedVideosAnalyzed,
      config,
      sourceVideoAssets,
      sharedConfig,
      brandLogos,
      titleTemplates,
      project.fps,
      overlayPool,
    ]
  );

  const onOpenItemDetailEditor = useCallback((item: BatchPlanItem) => {
    setDemoIsPlaying(false);
    setSelectedPlanItemId(item.itemId);
    setDetailEditorItemIndex(item.index);
  }, []);

  const handleUpdateDemoClipPosition = useCallback(
    (clipId: string, x: number, y: number) => {
      setDemoProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          clips: prev.clips.map((c) => {
            if (c.id !== clipId) return c;
            if (c.type === 'text' || c.type === 'overlay' || c.type === 'video') {
              return { ...c, x, y } as TimelineClip;
            }
            return c;
          }),
        };
      });

      if (clipId.endsWith('_overlay')) {
        if (config.overlayMode === 'per_video' && demoItemIndex !== null) {
          updateVideoOverlayOverride(demoItemIndex, { x: Math.round(x), y: Math.round(y) });
        } else {
          setConfig((p) => ({
            ...p,
            overlayX: Math.round(x),
            overlayY: Math.round(y),
          }));
        }
      } else if (clipId.endsWith('_title')) {
        if (config.titleMode === 'per_video' && demoItemIndex !== null) {
          updateVideoTitleOverride(demoItemIndex, { x: Math.round(x), y: Math.round(y) });
        } else {
          setConfig((p) => ({
            ...p,
            titleX: Math.round(x),
            titleY: Math.round(y),
          }));
        }
      }
    },
    [config.overlayMode, config.titleMode, demoItemIndex]
  );

  const handleUpdateDemoClipPatch = useCallback(
    (clipId: string, patch: Partial<TimelineClip>) => {
      setDemoProject((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          clips: prev.clips.map((c) =>
            c.id === clipId ? ({ ...c, ...patch } as TimelineClip) : c
          ),
        };
      });

      if (clipId.endsWith('_overlay')) {
        const ovPatch = patch as Partial<OverlayClip>;
        const syncFields: Partial<BatchPerVideoOverlayOverride> = {};
        if (typeof ovPatch.x === 'number') syncFields.x = Math.round(ovPatch.x);
        if (typeof ovPatch.y === 'number') syncFields.y = Math.round(ovPatch.y);
        if (typeof ovPatch.scale === 'number') syncFields.scale = Math.round(ovPatch.scale);
        if (typeof ovPatch.rotation === 'number') syncFields.rotation = Math.round(ovPatch.rotation);
        if (Object.keys(syncFields).length > 0) {
          if (config.overlayMode === 'per_video' && demoItemIndex !== null) {
            updateVideoOverlayOverride(demoItemIndex, syncFields);
          } else {
            setConfig((p) => ({
              ...p,
              overlayX: syncFields.x ?? p.overlayX,
              overlayY: syncFields.y ?? p.overlayY,
              overlayScale: syncFields.scale ?? p.overlayScale,
              overlayRotation: syncFields.rotation ?? p.overlayRotation,
            }));
          }
        }
      } else if (clipId.endsWith('_title')) {
        const tPatch = patch as Partial<TextClip>;
        if (typeof tPatch.x === 'number' || typeof tPatch.y === 'number') {
          const sx = typeof tPatch.x === 'number' ? Math.round(tPatch.x) : undefined;
          const sy = typeof tPatch.y === 'number' ? Math.round(tPatch.y) : undefined;
          if (config.titleMode === 'per_video' && demoItemIndex !== null) {
            updateVideoTitleOverride(demoItemIndex, {
              ...(sx !== undefined ? { x: sx } : {}),
              ...(sy !== undefined ? { y: sy } : {}),
            });
          } else {
            setConfig((p) => ({
              ...p,
              ...(sx !== undefined ? { titleX: sx } : {}),
              ...(sy !== undefined ? { titleY: sy } : {}),
            }));
          }
        }
      }
    },
    [config.overlayMode, config.titleMode, demoItemIndex]
  );

  const selectedOverlayOption = useMemo(
    () =>
      overlayPool.find((o) => o.choiceId === config.overlayChoiceId) ??
      overlayPool[0] ??
      null,
    [overlayPool, config.overlayChoiceId]
  );

  const selectedLutOption = useMemo(
    () =>
      lutPool.find((l) => l.choiceId === config.lutChoiceId) ??
      lutPool[0] ??
      null,
    [lutPool, config.lutChoiceId]
  );

  const activeLutBeforeUrl = useMemo(() => {
    const identityLut = getBuiltInLutAssets()[0];
    if (!identityLut) return '';
    return renderLutThumbnailDataUrl(
      identityLut,
      sampleThumbImg?.src || primarySampleVideo?.thumbnailUrl,
      sampleThumbImg,
      0,
      {
        width: 720,
        height: 450,
        format: 'image/png',
      }
    );
  }, [primarySampleVideo?.thumbnailUrl, sampleThumbImg]);

  const activeLutAfterUrl = useMemo(() => {
    if (!selectedLutOption) return '';
    return renderLutThumbnailDataUrl(
      selectedLutOption.lut,
      sampleThumbImg?.src || primarySampleVideo?.thumbnailUrl,
      sampleThumbImg,
      config.lutIntensity,
      {
        width: 720,
        height: 450,
        format: 'image/png',
        adjustments: {
          exposure: config.lutAdjustments.exposure,
          contrast: config.lutAdjustments.contrast,
          saturation: config.lutAdjustments.saturation,
          temperature: config.lutAdjustments.temperature,
        },
      }
    );
  }, [
    selectedLutOption,
    primarySampleVideo?.thumbnailUrl,
    sampleThumbImg,
    config.lutIntensity,
    config.lutAdjustments,
  ]);

  const getOutputBlob = async (output: BatchRenderedOutput): Promise<Blob> => {
    const fallback = fallbackBlobsRef.current.get(output.itemId);
    if (fallback) return fallback;
    if (output.opfsFileName) {
      return readOpfsExportFile(output.opfsFileName);
    }
    throw new Error(`Không tìm thấy dữ liệu file ${output.filename}.`);
  };

  const handleDownloadSingleOutput = async (output: BatchRenderedOutput) => {
    try {
      const blob = await getOutputBlob(output);
      triggerAnchorDownload(blob, output.filename);
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : 'Không thể tải file video lẻ.'
      );
    }
  };

  const handleBuildAndDownloadZip = useCallback(
    async (outputsToZip: BatchRenderedOutput[], autoDownload = true) => {
      if (outputsToZip.length === 0) return;
      setIsBuildingZip(true);
      setZipProgressLabel(`Đang chuẩn bị đóng gói ${outputsToZip.length} video...`);
      try {
        const entries = await Promise.all(
          outputsToZip.map(async (out) => ({
            filename: out.filename,
            blob: await getOutputBlob(out),
            crc32: out.crc32,
          }))
        );
        const built = await buildZipStoreArchive(
          entries,
          (done, total, currentName) => {
            setZipProgressLabel(
              done < total
                ? `Đang ghép ZIP (${done + 1}/${total}): ${currentName}`
                : 'Đã đóng gói ZIP xong!'
            );
          }
        );
        setZipResult(built);
        if (autoDownload) {
          const prefix =
            (config.batchNamePrefix || 'ThienLinh_Batch')
              .trim()
              .replace(/[^\w\u00C0-\u1EF9-]+/g, '_') || 'Batch';
          triggerAnchorDownload(
            built.blob,
            `${prefix}_${outputsToZip.length}videos.zip`
          );
          onNotify?.(
            `Đã đóng gói và tải xuống ${outputsToZip.length} video (${formatBytes(
              built.totalBytes
            )}).`
          );
        }
      } catch (err) {
        setBatchError(
          err instanceof Error
            ? err.message
            : 'Không thể đóng gói các video thành file ZIP.'
        );
      } finally {
        setIsBuildingZip(false);
      }
    },
    [config.batchNamePrefix, onNotify]
  );

  const handleClearOpfsOutputs = async () => {
    for (const name of opfsFilesToCleanRef.current) {
      await deleteOpfsExportFile(name);
    }
    opfsFilesToCleanRef.current.clear();
    fallbackBlobsRef.current.clear();
    setRenderRows({});
    setZipResult(null);
    setZipProgressLabel('');
    onNotify?.('Đã giải phóng toàn bộ file tạm khỏi bộ nhớ trình duyệt.');
  };

  // Clear previous batch export outputs whenever aspect ratio or resolution changes
  const prevBatchExportCfgRef = useRef(`${config.aspectRatio}::${config.exportResolution}`);
  useEffect(() => {
    const sig = `${config.aspectRatio}::${config.exportResolution}`;
    if (prevBatchExportCfgRef.current === sig) return;
    prevBatchExportCfgRef.current = sig;
    if (isRunningBatch || isBuildingZip) return;
    for (const name of opfsFilesToCleanRef.current) {
      void deleteOpfsExportFile(name);
    }
    opfsFilesToCleanRef.current.clear();
    fallbackBlobsRef.current.clear();
    setRenderRows({});
    setZipResult(null);
    setZipProgressLabel('');
    setBatchError(null);
  }, [config.aspectRatio, config.exportResolution, isRunningBatch, isBuildingZip]);

  const handleStartBatchGenerate = async () => {
    if (isRunningBatch || !feasibility.feasible || batchPlan.length === 0) return;

    setBatchError(null);
    setZipResult(null);
    setZipProgressLabel('');
    cancelBatchRef.current = false;
    setDemoIsPlaying(false);

    // Clear previous batch OPFS outputs before starting a fresh batch
    for (const name of opfsFilesToCleanRef.current) {
      await deleteOpfsExportFile(name);
    }
    opfsFilesToCleanRef.current.clear();
    fallbackBlobsRef.current.clear();

    // Estimate rough storage budget (~0.8 MB/s at 1080p, 0.45 MB/s at 720p, 1.8 MB/s at 4K)
    const mbPerSec =
      config.exportResolution === '4k'
        ? 1.8
        : config.exportResolution === '720p'
        ? 0.45
        : 0.85;
    const totalPlannedSec = batchPlan.reduce((s, it) => s + it.totalDuration, 0);
    const estTotalBytes = Math.round(totalPlannedSec * mbPerSec * 1024 * 1024);
    const quota = await checkAvailableStorageBytes(estTotalBytes);
    if (!quota.ok && typeof quota.availableBytes === 'number') {
      setBatchError(
        `Dung lượng lưu trữ tạm trình duyệt hiện còn ~${formatBytes(
          quota.availableBytes
        )}, có thể không đủ cho ~${formatBytes(
          estTotalBytes
        )} của ${batchPlan.length} video. Hãy giảm số video hoặc chọn 720p.`
      );
      return;
    }

    // Initialize pending rows
    const initialRows: Record<string, BatchRenderRowStatus> = {};
    for (const item of batchPlan) {
      initialRows[item.itemId] = {
        itemId: item.itemId,
        state: 'pending',
        progressPercent: 0,
        stageLabel: 'Đang chờ lượt...',
      };
    }
    setRenderRows(initialRows);
    setIsRunningBatch(true);
    setIsExportQueueExpanded(true);
    setCurrentJobIndex(0);

    const collectedOutputs: BatchRenderedOutput[] = [];

    try {
      const analyses = await ensureSelectedVideosAnalyzed();
      const postCheck = evaluateBatchRhythmFeasibility(
        feasibilityConfig,
        candidateProfiles,
        sourceVideoAssets,
        analyses
      );
      if (!postCheck.feasible) {
        throw new Error(postCheck.errors[0] || 'Nguồn video không đủ điều kiện dựng.');
      }

      for (let i = 0; i < batchPlan.length; i++) {
        const item = batchPlan[i];
        if (cancelBatchRef.current) {
          setRenderRows((prev) => ({
            ...prev,
            [item.itemId]: {
              itemId: item.itemId,
              state: 'cancelled',
              progressPercent: 0,
              stageLabel: 'Đã dừng',
            },
          }));
          continue;
        }

        setCurrentJobIndex(i + 1);
        setRenderRows((prev) => ({
          ...prev,
          [item.itemId]: {
            itemId: item.itemId,
            state: 'rendering',
            progressPercent: 2,
            stageLabel: 'Đang cắt cảnh & ghép Intro/Outro/Nhạc/Title...',
          },
        }));

        let compiledProject: ProjectState | null = null;
        const controller = new ExportController();
        exportControllerRef.current = controller;

        try {
          const compiled = await compileBatchItemToProject({
            item,
            config,
            sourceVideos: sourceVideoAssets,
            videoAnalyses: analyses,
            sharedConfig,
            brandLogos,
            titleTemplates,
            musicAnalysisCache: musicAnalysisCacheRef.current,
            fps: item.fpsOverride || project.fps || 30,
            overlayPool,
          });
          compiledProject = compiled.project;

          const exportRes = await controller.exportProject(
            compiledProject,
            item.exportResolution || config.exportResolution,
            {
              onStage: (label, percent) => {
                setRenderRows((prev) => ({
                  ...prev,
                  [item.itemId]: {
                    itemId: item.itemId,
                    state: 'rendering',
                    progressPercent: Math.max(3, Math.min(97, Math.round(percent))),
                    stageLabel: label,
                  },
                }));
              },
            },
            {
              retainOpfsFile: true,
              jobIdPrefix: 'batch',
              explicitFilename: item.outputName,
            }
          );

          setRenderRows((prev) => ({
            ...prev,
            [item.itemId]: {
              itemId: item.itemId,
              state: 'rendering',
              progressPercent: 99,
              stageLabel: 'Đang kiểm tra CRC-32 & giải phóng RAM...',
            },
          }));

          const crc32 = await computeBlobCrc32(exportRes.blob);
          const sizeBytes = exportRes.blob.size;
          if (exportRes.opfsFileName) {
            opfsFilesToCleanRef.current.add(exportRes.opfsFileName);
          } else {
            fallbackBlobsRef.current.set(item.itemId, exportRes.blob);
          }

          let autoDownloaded = false;
          if (config.autoDownloadEach) {
            triggerAnchorDownload(exportRes.blob, exportRes.filename);
            autoDownloaded = true;
          }

          const rowOut: BatchRenderedOutput = {
            itemId: item.itemId,
            index: item.index,
            filename: exportRes.filename,
            opfsFileName: exportRes.opfsFileName || '',
            sizeBytes,
            crc32,
            durationSec: item.totalDuration,
            profileName: item.profile.profile.name,
            autoDownloaded,
          };
          collectedOutputs.push(rowOut);

          setRenderRows((prev) => ({
            ...prev,
            [item.itemId]: {
              itemId: item.itemId,
              state: 'done',
              progressPercent: 100,
              stageLabel: autoDownloaded
                ? 'Đã xuất & tự động tải về'
                : 'Đã lưu sẵn trên OPFS (chờ đóng gói ZIP)',
              output: rowOut,
            },
          }));
        } catch (itemErr) {
          if (itemErr instanceof ExportCancelledError || cancelBatchRef.current) {
            setRenderRows((prev) => ({
              ...prev,
              [item.itemId]: {
                itemId: item.itemId,
                state: 'cancelled',
                progressPercent: 0,
                stageLabel: 'Đã hủy',
              },
            }));
            break;
          }
          const msg =
            itemErr instanceof Error ? itemErr.message : 'Lỗi render video.';
          setRenderRows((prev) => ({
            ...prev,
            [item.itemId]: {
              itemId: item.itemId,
              state: 'error',
              progressPercent: 0,
              stageLabel: 'Lỗi render',
              errorMessage: msg,
            },
          }));
        } finally {
          exportControllerRef.current = null;
          compiledProject = null;
          // Yield briefly so worker/ImageBitmap/VideoFrame GC settles cleanly
          await new Promise((r) => window.setTimeout(r, 150));
        }
      }
    } catch (err) {
      setBatchError(
        err instanceof Error ? err.message : 'Không thể chạy hàng loạt.'
      );
    } finally {
      setIsRunningBatch(false);
    }

    if (collectedOutputs.length > 0 && !cancelBatchRef.current) {
      const shouldAutoDownloadZip = !(
        collectedOutputs.length === 1 && config.autoDownloadEach
      );
      await handleBuildAndDownloadZip(collectedOutputs, shouldAutoDownloadZip);
    }
  };

  const handleStopBatch = () => {
    cancelBatchRef.current = true;
    exportControllerRef.current?.cancel();
  };

  const overallPercent = useMemo(() => {
    if (batchPlan.length === 0) return 0;
    const sum = batchPlan.reduce((acc, item) => {
      const r = renderRows[item.itemId];
      if (!r) return acc;
      if (r.state === 'done') return acc + 100;
      if (r.state === 'rendering') return acc + r.progressPercent;
      return acc;
    }, 0);
    return Math.round(sum / batchPlan.length);
  }, [batchPlan, renderRows]);

  const toggleSourceVideo = useCallback((id: string) => {
    setConfig((prev) => {
      const exists = prev.selectedSourceIds.includes(id);
      return {
        ...prev,
        selectedSourceIds: exists
          ? prev.selectedSourceIds.filter((x) => x !== id)
          : [...prev.selectedSourceIds, id],
      };
    });
  }, []);

  const toggleManualProfile = useCallback((profileId: string) => {
    setConfig((prev) => {
      const exists = prev.selectedProfileIds.includes(profileId);
      const next = exists
        ? prev.selectedProfileIds.filter((id) => id !== profileId)
        : [...prev.selectedProfileIds, profileId];
      return { ...prev, selectedProfileIds: next };
    });
  }, []);

  // --- 5-Zone Studio Preview, Assets & Undo/Redo Helpers ---
  const pushUndoSnapshot = useCallback(() => {
    setUndoPast((prev) => [
      ...prev.slice(-29),
      {
        config,
        demoProject: demoProject ? { ...demoProject, clips: [...demoProject.clips] } : null,
        extraCustomClips: [...extraCustomClips],
      },
    ]);
    setUndoFuture([]);
  }, [config, demoProject, extraCustomClips]);

  const handleUndo = useCallback(() => {
    setUndoPast((past) => {
      if (past.length === 0) return past;
      const last = past[past.length - 1];
      setUndoFuture((fut) => [
        {
          config,
          demoProject,
          extraCustomClips,
        },
        ...fut.slice(0, 29),
      ]);
      setConfig(last.config);
      setDemoProject(last.demoProject);
      setExtraCustomClips(last.extraCustomClips);
      return past.slice(0, -1);
    });
  }, [config, demoProject, extraCustomClips]);

  const handleRedo = useCallback(() => {
    setUndoFuture((fut) => {
      if (fut.length === 0) return fut;
      const [nextSnap, ...rest] = fut;
      setUndoPast((past) => [
        ...past.slice(-29),
        {
          config,
          demoProject,
          extraCustomClips,
        },
      ]);
      setConfig(nextSnap.config);
      setDemoProject(nextSnap.demoProject);
      setExtraCustomClips(nextSnap.extraCustomClips);
      return rest;
    });
  }, [config, demoProject, extraCustomClips]);

  const liveFallbackProject = useMemo<ProjectState>(() => {
    if (activePlanItem) {
      const inst = buildBatchItemInstantPreviewProject({
        item: activePlanItem,
        config: activePlanItem.configOverride ?? config,
        sourceVideos: sourceVideoAssets,
        sharedConfig,
        brandLogos,
        titleTemplates,
        overlayPool,
        fps: activePlanItem.fpsOverride,
      });
      const mediaMap = new Map<string, MediaAsset>();
      for (const m of inst.media) mediaMap.set(m.id, m);
      for (const m of sourceVideoAssets) if (!mediaMap.has(m.id)) mediaMap.set(m.id, m);
      for (const m of audioAssets) if (!mediaMap.has(m.id)) mediaMap.set(m.id, m);
      for (const m of extraMediaAssets) if (!mediaMap.has(m.id)) mediaMap.set(m.id, m);
      return {
        ...inst,
        id: 'batch_live_preview',
        name: config.batchNamePrefix || inst.name || 'Batch Preview',
        media: Array.from(mediaMap.values()),
        tracks: BATCH_DEFAULT_TRACKS,
        clips: [...inst.clips, ...extraCustomClips],
      };
    }

    const dur = Math.max(4, 12);
    const ratio = config.aspectRatio || '9:16';
    const clips: TimelineClip[] = [];
    const mediaList: MediaAsset[] = [
      ...sourceVideoAssets,
      ...audioAssets,
      ...extraMediaAssets,
    ];
    if (primarySampleVideo) {
      const sampleSrcDur = Math.max(0.5, primarySampleVideo.duration || dur);
      clips.push({
        id: 'preview_sample_vid_default',
        trackId: 'track_video',
        type: 'video',
        name: primarySampleVideo.name,
        mediaId: primarySampleVideo.id,
        startTime: 0,
        duration: dur,
        inPoint: 0,
        outPoint: Math.min(dur, sampleSrcDur),
        loop: dur > sampleSrcDur + 0.05,
        volume: config.muteOriginalAudio ? 0 : 0.8,
        muted: config.muteOriginalAudio,
        fit: 'cover',
        transitionIn: 'none',
        transitionDuration: 0,
        speed: 1,
        x: 50,
        y: 50,
        scale: 100,
        rotation: 0,
        fadeIn: 0,
        fadeOut: 0,
      });
    }
    for (const extra of extraCustomClips) {
      clips.push(extra);
    }
    return {
      ...project,
      id: 'batch_live_preview',
      name: config.batchNamePrefix || 'Batch Preview',
      aspectRatio: ratio,
      media: mediaList,
      tracks: BATCH_DEFAULT_TRACKS,
      clips,
    };
  }, [
    activePlanItem,
    config,
    sourceVideoAssets,
    audioAssets,
    extraMediaAssets,
    primarySampleVideo,
    sharedConfig,
    brandLogos,
    titleTemplates,
    overlayPool,
    extraCustomClips,
    project,
  ]);

  const activeCanvasProject = demoProject ?? liveFallbackProject;
  const activeCanvasDuration = Math.max(
    demoTotalDuration,
    getProjectDuration(activeCanvasProject.clips),
    4
  );

  const selectedCanvasClip = useMemo(
    () =>
      activeCanvasProject.clips.find((c) => demoSelectedClipIds.includes(c.id)) ?? null,
    [activeCanvasProject.clips, demoSelectedClipIds]
  );

  const ensureExtraMediaAsset = useCallback((asset: MediaAsset) => {
    setExtraMediaAssets((prev) =>
      prev.some((m) => m.id === asset.id) ? prev : [...prev, asset]
    );
  }, []);

  const handleUpdateActiveClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, recordHistory = true) => {
      if (recordHistory) pushUndoSnapshot();
      if (demoProject) {
        handleUpdateDemoClipPatch(clipId, patch);
        return;
      }
      if (extraCustomClips.some((c) => c.id === clipId)) {
        setExtraCustomClips((prev) =>
          prev.map((c) => (c.id === clipId ? ({ ...c, ...patch } as TimelineClip) : c))
        );
        return;
      }
      if (clipId.endsWith('_title')) {
        const tp = patch as Partial<TextClip>;
        setConfig((p) => ({
          ...p,
          titleX: typeof tp.x === 'number' ? Math.round(tp.x) : p.titleX,
          titleY: typeof tp.y === 'number' ? Math.round(tp.y) : p.titleY,
          titleMaxWidthPercent:
            typeof tp.maxWidthPercent === 'number'
              ? Math.round(tp.maxWidthPercent)
              : p.titleMaxWidthPercent,
        }));
      } else if (clipId.endsWith('_overlay')) {
        const op = patch as Partial<OverlayClip>;
        setConfig((p) => ({
          ...p,
          overlayX: typeof op.x === 'number' ? Math.round(op.x) : p.overlayX,
          overlayY: typeof op.y === 'number' ? Math.round(op.y) : p.overlayY,
          overlayScale: typeof op.scale === 'number' ? Math.round(op.scale) : p.overlayScale,
          overlayRotation:
            typeof op.rotation === 'number' ? Math.round(op.rotation) : p.overlayRotation,
          overlayOpacity: typeof op.opacity === 'number' ? op.opacity : p.overlayOpacity,
          overlayBlendMode: op.blendMode ?? p.overlayBlendMode,
        }));
      } else {
        setDemoProject({
          ...liveFallbackProject,
          clips: liveFallbackProject.clips.map((c) =>
            c.id === clipId ? ({ ...c, ...patch } as TimelineClip) : c
          ),
        });
      }
    },
    [pushUndoSnapshot, demoProject, handleUpdateDemoClipPatch, extraCustomClips, liveFallbackProject]
  );

  const handleDuplicateActiveClip = useCallback(
    (clipId: string) => {
      const target = activeCanvasProject.clips.find((c) => c.id === clipId);
      if (!target) return;
      pushUndoSnapshot();
      const copy: TimelineClip = {
        ...target,
        id: generateId(target.type),
        name: `${target.name} (Bản sao)`,
        startTime: roundTime(target.startTime + 0.4),
      };
      if (demoProject) {
        setDemoProject((prev) => (prev ? { ...prev, clips: [...prev.clips, copy] } : prev));
      } else {
        setExtraCustomClips((prev) => [...prev, copy]);
      }
      setDemoSelectedClipIds([copy.id]);
    },
    [activeCanvasProject.clips, pushUndoSnapshot, demoProject]
  );

  const handleDeleteActiveClip = useCallback(
    (clipId: string) => {
      pushUndoSnapshot();
      if (demoProject) {
        setDemoProject((prev) =>
          prev ? { ...prev, clips: prev.clips.filter((c) => c.id !== clipId) } : prev
        );
      } else {
        setExtraCustomClips((prev) => prev.filter((c) => c.id !== clipId));
      }
      setDemoSelectedClipIds([]);
    },
    [pushUndoSnapshot, demoProject]
  );

  const handleMoveActiveClipOrder = useCallback(
    (clipId: string, dir: 'up' | 'down') => {
      pushUndoSnapshot();
      const reorder = (arr: TimelineClip[]) => {
        const idx = arr.findIndex((c) => c.id === clipId);
        if (idx < 0) return arr;
        const target = dir === 'up' ? idx - 1 : idx + 1;
        if (target < 0 || target >= arr.length) return arr;
        const next = [...arr];
        const [item] = next.splice(idx, 1);
        next.splice(target, 0, item);
        return next;
      };
      if (demoProject) {
        setDemoProject((prev) => (prev ? { ...prev, clips: reorder(prev.clips) } : prev));
      } else {
        setExtraCustomClips((prev) => reorder(prev));
      }
    },
    [pushUndoSnapshot, demoProject]
  );

  const insertClipIntoPreview = useCallback(
    (clip: TimelineClip, extraAsset?: MediaAsset) => {
      pushUndoSnapshot();
      if (extraAsset) ensureExtraMediaAsset(extraAsset);
      if (demoProject) {
        setDemoProject((prev) =>
          prev
            ? {
                ...prev,
                media:
                  extraAsset && !prev.media.some((m) => m.id === extraAsset.id)
                    ? [...prev.media, extraAsset]
                    : prev.media,
                clips: [...prev.clips, clip],
              }
            : prev
        );
      } else {
        setExtraCustomClips((prev) => [...prev, clip]);
      }
      setDemoSelectedClipIds([clip.id]);
    },
    [pushUndoSnapshot, ensureExtraMediaAsset, demoProject]
  );

  const handleAddTitleFromBrowser = useCallback(
    (tpl: TitleDesignTemplate, atTime?: number) => {
      pushUndoSnapshot();
      setConfig((p) => ({
        ...p,
        titleEnabled: true,
        titleTemplateId: tpl.id,
        titleX: tpl.textConfig.x ?? p.titleX,
        titleY: tpl.textConfig.y ?? p.titleY,
        titleMaxWidthPercent: tpl.textConfig.maxWidthPercent ?? p.titleMaxWidthPercent,
      }));
      const clip = buildEditableTitleClipFromTemplate(
        tpl,
        atTime ?? demoPlayheadRef.current,
        config.aspectRatio,
        { line1: config.titleLine1, line2: config.titleLine2 }
      );
      if (demoProject) {
        setDemoProject((prev) => (prev ? { ...prev, clips: [...prev.clips, clip] } : prev));
        setDemoSelectedClipIds([clip.id]);
      }
      onNotify?.(`Đã chọn Title "${tpl.name}" cho Batch & Preview.`);
    },
    [
      pushUndoSnapshot,
      config.aspectRatio,
      config.titleLine1,
      config.titleLine2,
      demoProject,
      onNotify,
    ]
  );

  const handleAddMotionFromBrowser = useCallback(
    (tpl: UniversalMotionTemplate, atTime?: number) => {
      const clip = buildEditableMotionTitleClipFromUniversal(
        tpl,
        atTime ?? demoPlayheadRef.current,
        config.aspectRatio,
        { line1: config.titleLine1, line2: config.titleLine2 }
      );
      insertClipIntoPreview(clip);
      onNotify?.(`Đã chèn Motion Title "${tpl.metadata.name}" lên Demo Canvas.`);
    },
    [config.aspectRatio, config.titleLine1, config.titleLine2, insertClipIntoPreview, onNotify]
  );

  const handleAddOverlayFromBrowser = useCallback(
    (ov: { choiceId: string; label: string; mediaAsset: MediaAsset }, atTime?: number) => {
      pushUndoSnapshot();
      setConfig((p) => ({
        ...p,
        overlayEnabled: true,
        overlayMode: 'single',
        overlayChoiceId: ov.choiceId,
      }));
      if (demoProject) {
        const clip = buildOverlayClipFromMediaAsset(
          ov.mediaAsset,
          atTime ?? demoPlayheadRef.current,
          {
            trackId: 'track_overlay_fx',
            blendMode: config.overlayBlendMode,
            opacity: config.overlayOpacity,
            scale: config.overlayScale,
          }
        );
        insertClipIntoPreview(clip, ov.mediaAsset);
      }
      onNotify?.(`Đã chọn Overlay "${ov.label}".`);
    },
    [
      pushUndoSnapshot,
      demoProject,
      config.overlayBlendMode,
      config.overlayOpacity,
      config.overlayScale,
      insertClipIntoPreview,
      onNotify,
    ]
  );

  const handleAddLogoFromBrowser = useCallback(
    (logo: BrandLogoAsset, atTime?: number) => {
      const asset = brandLogoToMediaAsset(logo);
      const clip = buildOverlayClipFromMediaAsset(asset, atTime ?? demoPlayheadRef.current, {
        trackId: 'track_overlay',
        x: 84,
        y: 14,
        scale: 28,
        namePrefix: 'Logo',
      });
      insertClipIntoPreview(clip, asset);
      onNotify?.(`Đã chèn Logo "${logo.name}" lên Demo Canvas.`);
    },
    [insertClipIntoPreview, onNotify]
  );

  const handleAddBrandAssetFromBrowser = useCallback(
    (item: BrandAssetItem, atTime?: number) => {
      const asset: MediaAsset = {
        id: `brand_${item.id}`,
        name: item.name,
        type: item.mediaType === 'video' ? 'video' : 'image',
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
      const clip = buildOverlayClipFromMediaAsset(asset, atTime ?? demoPlayheadRef.current, {
        trackId: item.mediaType === 'video' ? 'track_overlay_fx' : 'track_overlay',
        scale: item.mediaType === 'video' ? 100 : 42,
      });
      insertClipIntoPreview(clip, asset);
      onNotify?.(`Đã chèn "${item.name}" lên Demo Canvas.`);
    },
    [insertClipIntoPreview, onNotify]
  );

  const handleDropAssetOnStage = useCallback(
    (payload: StudioDragAssetPayload, atTime?: number) => {
      const time = atTime ?? demoPlayheadRef.current;
      if (payload.kind === 'title_template') {
        const tpl = titleTemplates.find((t) => t.id === payload.id);
        if (tpl) handleAddTitleFromBrowser(tpl, time);
      } else if (payload.kind === 'motion_title') {
        const tpl = listAllUniversalTemplates(true).find((t) => t.metadata.id === payload.id);
        if (tpl) handleAddMotionFromBrowser(tpl, time);
      } else if (payload.kind === 'mov') {
        const ov = overlayPool.find((o) => o.choiceId === payload.id);
        if (ov) handleAddOverlayFromBrowser(ov, time);
      } else if (payload.kind === 'logo') {
        const lg = brandLogos.find((l) => l.id === payload.id);
        if (lg) handleAddLogoFromBrowser(lg, time);
      } else if (payload.kind === 'music') {
        setConfig((p) => ({ ...p, musicMode: 'manual', musicChoiceId: payload.id }));
        onNotify?.(`Đã chọn nhạc "${payload.label || 'Audio'}".`);
      } else if (payload.kind === 'lut') {
        setConfig((p) => ({ ...p, lutEnabled: true, lutMode: 'single', lutChoiceId: payload.id }));
        onNotify?.(`Đã áp dụng LUT "${payload.label || 'LUT'}".`);
      } else if (payload.kind === 'shape') {
        const preset = SHAPE_PRESETS.find((s) => s.kind === payload.id);
        if (preset) {
          void buildShapeOverlayClip(preset, time).then(({ clip, asset }) =>
            insertClipIntoPreview(clip, asset)
          );
        }
      } else if (payload.kind === 'background') {
        const bg = STUDIO_BACKGROUND_PRESETS.find((b) => b.id === payload.id);
        if (bg) {
          void buildBackgroundOverlayClip(bg, time, activeCanvasDuration).then(({ clip, asset }) =>
            insertClipIntoPreview(clip, asset)
          );
        }
      } else if (payload.kind === 'media') {
        toggleSourceVideo(payload.id);
      }
    },
    [
      titleTemplates,
      overlayPool,
      brandLogos,
      activeCanvasDuration,
      handleAddTitleFromBrowser,
      handleAddMotionFromBrowser,
      handleAddOverlayFromBrowser,
      handleAddLogoFromBrowser,
      insertClipIntoPreview,
      toggleSourceVideo,
      onNotify,
    ]
  );

  // Stable refs & callbacks so child memo panels (TableDock, ConfigPanel, AssetBrowser) do not re-render at 20-60fps during playback
  const handleShufflePlanStable = useCallback(() => setPlanSeed((s) => s + 1), []);

  const handleDownloadSingleOutputRef = useRef(handleDownloadSingleOutput);
  handleDownloadSingleOutputRef.current = handleDownloadSingleOutput;
  const onDownloadSingleOutputStable = useCallback(
    (out: BatchRenderedOutput) => {
      void handleDownloadSingleOutputRef.current(out);
    },
    []
  );

  const handleBuildZipRef = useRef(handleBuildAndDownloadZip);
  handleBuildZipRef.current = handleBuildAndDownloadZip;
  const onDownloadZipStable = useCallback(() => {
    if (zipResult) {
      triggerAnchorDownload(
        zipResult.blob,
        `${
          (config.batchNamePrefix || 'ThienLinh_Batch')
            .trim()
            .replace(/[^\w\u00C0-\u1EF9-]+/g, '_') || 'Batch'
        }_${zipResult.entryCount}videos.zip`
      );
    } else {
      void handleBuildZipRef.current(completedOutputs, true);
    }
  }, [zipResult, config.batchNamePrefix, completedOutputs]);

  const handleClearOpfsRef = useRef(handleClearOpfsOutputs);
  handleClearOpfsRef.current = handleClearOpfsOutputs;
  const onClearOpfsStable = useCallback(() => {
    void handleClearOpfsRef.current();
  }, []);

  const handleOpenDrivePickerRef = useRef(handleOpenDriveFolderPicker);
  handleOpenDrivePickerRef.current = handleOpenDriveFolderPicker;
  const onOpenDriveFolderPickerStable = useCallback((slot: DrivePickerSlotKey) => {
    handleOpenDrivePickerRef.current(slot);
  }, []);

  const handleSelectDriveFolderRef = useRef(handleSelectDriveFolder);
  handleSelectDriveFolderRef.current = handleSelectDriveFolder;
  const onReloadDriveFolderStable = useCallback(
    (slot: DrivePickerSlotKey, folderId: string, folderName: string) => {
      void handleSelectDriveFolderRef.current(slot, { id: folderId, name: folderName });
    },
    []
  );

  const onTriggerUploadVideo = useCallback(() => videoInputRef.current?.click(), []);
  const onTriggerUploadMusic = useCallback(() => audioInputRef.current?.click(), []);
  const onTriggerUploadIntro = useCallback(() => introInputRef.current?.click(), []);
  const onTriggerUploadOutro = useCallback(() => outroInputRef.current?.click(), []);
  const onTriggerUploadOverlay = useCallback(() => overlayInputRef.current?.click(), []);
  const onTriggerUploadLut = useCallback(() => lutInputRef.current?.click(), []);
  const onTriggerImportPresetJson = useCallback(() => presetFileInputRef.current?.click(), []);

  const handleApplyInlineRhythmStable = useCallback(
    (saveAdmin: boolean) => {
      void handleApplyInlineRhythm(saveAdmin);
    },
    [handleApplyInlineRhythm]
  );

  const handleSavePresetToLibraryStable = useCallback(
    (dl: boolean) => {
      void handleSavePresetToLibrary(dl);
    },
    [handleSavePresetToLibrary]
  );

  const handleDeleteSavedPresetStable = useCallback(
    (preset: BatchPresetTemplate) => {
      void handleDeleteSavedPreset(preset);
    },
    [handleDeleteSavedPreset]
  );

  const onSelectMediaFromBrowserStable = useCallback(
    (item: UnifiedMediaBrowserItem) => toggleSourceVideo(item.id),
    [toggleSourceVideo]
  );
  const onOpenOverlayDriveFromBrowser = useCallback(
    () => handleOpenDrivePickerRef.current('overlay'),
    []
  );
  const onOpenMusicDriveFromBrowser = useCallback(
    () => handleOpenDrivePickerRef.current('music'),
    []
  );
  const onOpenLutDriveFromBrowser = useCallback(
    () => handleOpenDrivePickerRef.current('lut'),
    []
  );
  const onSelectMusicFromBrowserStable = useCallback(
    (m: { choiceId: string; label: string }) => {
      setConfig((p) => ({
        ...p,
        musicMode: 'manual',
        musicChoiceId: m.choiceId,
      }));
      onNotify?.(`Đã chọn nhạc "${m.label}".`);
    },
    [onNotify]
  );
  const onSelectLutFromBrowserStable = useCallback(
    (l: { choiceId: string; label: string }) => {
      setConfig((p) => ({
        ...p,
        lutEnabled: true,
        lutMode: 'single',
        lutChoiceId: l.choiceId,
      }));
      onNotify?.(`Đã áp LUT "${l.label}".`);
    },
    [onNotify]
  );
  const onAddShapeFromBrowserStable = useCallback(
    (preset: (typeof SHAPE_PRESETS)[number]) => {
      void buildShapeOverlayClip(preset, demoPlayheadRef.current).then(({ clip, asset }) =>
        insertClipIntoPreview(clip, asset)
      );
    },
    [insertClipIntoPreview]
  );
  const onAddBackgroundFromBrowserStable = useCallback(
    (bg: (typeof STUDIO_BACKGROUND_PRESETS)[number]) => {
      void buildBackgroundOverlayClip(
        bg,
        demoPlayheadRef.current,
        activeCanvasDuration
      ).then(({ clip, asset }) => insertClipIntoPreview(clip, asset));
    },
    [activeCanvasDuration, insertClipIntoPreview]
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

  const mediaBrowserItems = useMemo<UnifiedMediaBrowserItem[]>(
    () =>
      sourceVideoAssets.map((vid) => ({
        id: vid.id,
        name: vid.name,
        type: vid.type === 'image' ? 'image' : 'video',
        duration: vid.duration || 0,
        thumbnailUrl: vid.thumbnailUrl,
        selected: config.selectedSourceIds.includes(vid.id),
      })),
    [sourceVideoAssets, config.selectedSourceIds]
  );

  const demoTitleClipForJump = useMemo(
    () =>
      activeCanvasProject.clips.find(
        (c) => c.type === 'text' && (c.id.endsWith('_title') || c.trackId === 'track_text')
      ) ?? null,
    [activeCanvasProject.clips]
  );

  const demoOverlayClipForJump = useMemo(
    () => activeCanvasProject.clips.find((c) => c.type === 'overlay') ?? null,
    [activeCanvasProject.clips]
  );

  const batchStatusBanner = useMemo(() => {
    const hasQueueProgress =
      isAnalyzingBatchSources ||
      isRunningBatch ||
      isBuildingZip ||
      Boolean(zipResult) ||
      completedOutputs.length > 0 ||
      Object.keys(renderRows).length > 0;

    if (!hasQueueProgress && !batchError) {
      return null;
    }

    const activeItem =
      currentJobIndex > 0 ? batchPlan[currentJobIndex - 1] ?? null : null;
    const activeRow = activeItem ? renderRows[activeItem.itemId] : undefined;
    const doneCount = batchPlan.filter(
      (it) => renderRows[it.itemId]?.state === 'done'
    ).length;
    const errorCount = batchPlan.filter(
      (it) => renderRows[it.itemId]?.state === 'error'
    ).length;

    const barPct = isAnalyzingBatchSources
      ? 6
      : isRunningBatch
      ? Math.max(2, Math.min(100, overallPercent))
      : isBuildingZip
      ? 96
      : completedOutputs.length > 0 || zipResult
      ? 100
      : overallPercent;

    return (
      <div className="space-y-1.5">
        {batchError && (
          <div className="px-2.5 py-1.5 rounded bg-red-950/40 border border-red-500/35 text-[11px] text-red-200 flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
            <span className="truncate">{batchError}</span>
          </div>
        )}
        {hasQueueProgress && (
          <div className="rounded-lg bg-[#13161E] border border-white/[0.1] overflow-hidden shadow-lg">
            {/* Top Header & Overall Progress Bar */}
            <div className="px-3 py-2 space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  {isRunningBatch || isAnalyzingBatchSources || isBuildingZip ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872] shrink-0" />
                  ) : errorCount > 0 && doneCount === 0 ? (
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-zinc-100 truncate">
                      {isAnalyzingBatchSources
                        ? analysisLabel || 'Đang phân tích video nguồn...'
                        : isRunningBatch
                        ? `Đang xuất ${currentJobIndex}/${batchPlan.length}${
                            activeItem ? ` · ${activeItem.outputName}.mp4` : ''
                          }`
                        : isBuildingZip
                        ? zipProgressLabel || 'Đang đóng gói ZIP...'
                        : zipResult
                        ? `Hoàn tất ${zipResult.entryCount}/${batchPlan.length} video (${formatBytes(
                            zipResult.totalBytes
                          )})`
                        : `Đã xuất ${doneCount}/${batchPlan.length} video`}
                    </span>
                    {isRunningBatch && activeRow?.stageLabel && (
                      <span className="text-[10.5px] text-zinc-400 truncate max-w-[260px]">
                        · {activeRow.stageLabel}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <span className="font-mono-tabular text-[11px] font-bold text-[#E4B872] px-1.5 py-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                    {barPct}%
                  </span>

                  {isRunningBatch && (
                    <button
                      type="button"
                      onClick={handleStopBatch}
                      className="h-6 px-2 rounded bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-200 font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <Square className="w-2.5 h-2.5 fill-current" />
                      <span>Dừng</span>
                    </button>
                  )}

                  {completedOutputs.length > 0 && !isRunningBatch && (
                    <>
                      <button
                        type="button"
                        disabled={isBuildingZip}
                        onClick={() =>
                          zipResult
                            ? triggerAnchorDownload(
                                zipResult.blob,
                                `${
                                  (config.batchNamePrefix || 'ThienLinh_Batch')
                                    .trim()
                                    .replace(/[^\w\u00C0-\u1EF9-]+/g, '_') ||
                                  'Batch'
                                }_${zipResult.entryCount}videos.zip`
                              )
                            : void handleBuildAndDownloadZip(completedOutputs, true)
                        }
                        className="h-6 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold inline-flex items-center gap-1 whitespace-nowrap cursor-pointer disabled:opacity-50"
                      >
                        <Archive className="w-3 h-3" />
                        <span>
                          {zipResult
                            ? 'Tải ZIP'
                            : `Đóng gói ZIP (${completedOutputs.length})`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleClearOpfsOutputs()}
                        title="Xóa file tạm & đóng bảng tiến trình"
                        className="h-6 px-2 rounded bg-white/[0.06] hover:bg-rose-500/20 text-zinc-300 cursor-pointer inline-flex items-center"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </>
                  )}

                  {batchPlan.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIsExportQueueExpanded((v) => !v)}
                      className="h-6 px-2 rounded bg-[#1B1E28] hover:bg-[#232734] border border-white/[0.08] text-zinc-200 text-[10.5px] font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      {isExportQueueExpanded ? (
                        <>
                          <ChevronUp className="w-3 h-3" />
                          <span>Thu gọn</span>
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3 h-3" />
                          <span>Danh sách ({batchPlan.length})</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* Overall Horizontal Progress Track */}
              <div className="h-2 rounded-full bg-[#0B0C0E] border border-white/[0.08] overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-300 ${
                    isRunningBatch || isAnalyzingBatchSources
                      ? 'bg-[#D4A359]'
                      : isBuildingZip
                      ? 'bg-amber-400'
                      : errorCount > 0 && doneCount === 0
                      ? 'bg-rose-500'
                      : 'bg-emerald-400'
                  }`}
                  style={{ width: `${barPct}%` }}
                />
              </div>
            </div>

            {/* Specific Video Export Table (STT, Tên video, Tỷ lệ, Thời lượng, Trạng thái) */}
            {isExportQueueExpanded && batchPlan.length > 0 && (
              <div className="border-t border-white/[0.08] max-h-[196px] overflow-y-auto bg-[#0D0F15]">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead className="sticky top-0 z-10 bg-[#141720] text-[10px] uppercase tracking-wider text-zinc-400 border-b border-white/[0.08]">
                    <tr>
                      <th className="py-1.5 pl-3 pr-2 font-semibold w-12">STT</th>
                      <th className="py-1.5 px-2 font-semibold">Tên video</th>
                      <th className="py-1.5 px-2 font-semibold w-20 text-center">Tỷ lệ</th>
                      <th className="py-1.5 px-2 font-semibold w-24 text-right">Thời lượng</th>
                      <th className="py-1.5 pl-2 pr-3 font-semibold w-44 text-right">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {batchPlan.map((item) => {
                      const row = renderRows[item.itemId];
                      const state = row?.state ?? 'pending';
                      const rowPct =
                        state === 'done'
                          ? 100
                          : state === 'rendering'
                          ? row?.progressPercent ?? 0
                          : 0;
                      const ratioText = item.aspectRatio || config.aspectRatio;
                      const isActive = state === 'rendering';

                      return (
                        <tr
                          key={item.itemId}
                          className={`transition-colors ${
                            isActive
                              ? 'bg-[#D4A359]/12'
                              : state === 'done'
                              ? 'bg-emerald-500/[0.04]'
                              : state === 'error'
                              ? 'bg-rose-500/[0.06]'
                              : 'hover:bg-white/[0.025]'
                          }`}
                        >
                          <td className="py-1.5 pl-3 pr-2 font-mono-tabular font-semibold text-zinc-300">
                            #{String(item.index).padStart(2, '0')}
                          </td>
                          <td className="py-1.5 px-2 min-w-0 max-w-[260px]">
                            <div className="truncate font-medium text-zinc-100">
                              {item.outputName}
                              <span className="text-zinc-500">.mp4</span>
                            </div>
                          </td>
                          <td className="py-1.5 px-2 text-center">
                            <span className="font-mono-tabular px-1.5 py-0.5 rounded bg-white/[0.06] text-zinc-200 text-[10.5px]">
                              {ratioText}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 text-right font-mono-tabular text-zinc-300">
                            {item.totalDuration.toFixed(1)}s
                          </td>
                          <td className="py-1.5 pl-2 pr-3 text-right">
                            {state === 'rendering' ? (
                              <div className="inline-flex items-center gap-2 justify-end w-full">
                                <div className="w-20 h-1.5 rounded-full bg-[#0B0C0E] overflow-hidden border border-white/[0.08]">
                                  <div
                                    className="h-full bg-[#D4A359] transition-all duration-200"
                                    style={{ width: `${rowPct}%` }}
                                  />
                                </div>
                                <span className="font-mono-tabular font-semibold text-[#E4B872] w-8 text-right">
                                  {rowPct}%
                                </span>
                              </div>
                            ) : state === 'done' && row?.output ? (
                              <div className="inline-flex items-center gap-1.5 justify-end">
                                <span className="text-emerald-400 font-medium">Hoàn tất</span>
                                <button
                                  type="button"
                                  onClick={() => onDownloadSingleOutputStable(row.output!)}
                                  title={`Tải ${row.output.filename}`}
                                  className="h-5 px-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/35 text-emerald-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Download className="w-2.5 h-2.5" />
                                  <span>Tải</span>
                                </button>
                              </div>
                            ) : state === 'error' ? (
                              <span
                                className="text-rose-400 font-medium truncate inline-block max-w-[160px]"
                                title={row?.errorMessage}
                              >
                                Lỗi
                              </span>
                            ) : state === 'cancelled' ? (
                              <span className="text-zinc-500">Đã dừng</span>
                            ) : (
                              <span className="text-zinc-400">Chờ lượt</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }, [
    isAnalyzingBatchSources,
    isRunningBatch,
    isBuildingZip,
    zipResult,
    completedOutputs,
    batchError,
    analysisLabel,
    currentJobIndex,
    batchPlan,
    renderRows,
    overallPercent,
    zipProgressLabel,
    config.batchNamePrefix,
    config.aspectRatio,
    isExportQueueExpanded,
    handleBuildAndDownloadZip,
    onDownloadSingleOutputStable,
  ]);

  const leftProjectTabContent = useMemo(
    () => (
      <div className="space-y-2.5 text-xs">
        <div className="p-2 rounded-lg bg-[#14171F] border border-white/[0.08] space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-300 font-medium">Số lượng video (1–30)</span>
            <span className="font-mono-tabular text-[#E4B872] font-semibold">
              {config.videoCount} video
            </span>
          </div>
          <div className="grid grid-cols-5 gap-1">
            {[1, 5, 10, 20, 30].map((num) => (
              <button
                key={num}
                type="button"
                disabled={isRunningBatch}
                onClick={() => setConfig((p) => ({ ...p, videoCount: num }))}
                className={`h-6 rounded font-mono-tabular text-[10.5px] cursor-pointer ${
                  config.videoCount === num
                    ? 'bg-[#D4A359] text-black font-semibold'
                    : 'bg-[#0B0C0E] text-zinc-400 hover:text-white'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-1">
            {(['16:9', '9:16', '4:5', '1:1'] as AspectRatio[]).map((r) => (
              <button
                key={r}
                type="button"
                disabled={isRunningBatch}
                onClick={() => setConfig((p) => ({ ...p, aspectRatio: r }))}
                className={`h-6 rounded font-mono-tabular text-[10px] cursor-pointer ${
                  config.aspectRatio === r
                    ? 'bg-[#232732] text-[#E4B872] font-semibold border border-[#D4A359]/45'
                    : 'bg-[#0B0C0E] text-zinc-400'
                }`}
              >
                {r}
              </button>
            ))}
          </div>
        </div>

        <div className="p-2 rounded-lg bg-[#14171F] border border-white/[0.08] space-y-1.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-zinc-300 font-medium">Nguồn Footage</span>
            <button
              type="button"
              disabled={isRunningBatch}
              onClick={onTriggerUploadVideo}
              className="text-[#E4B872] hover:underline cursor-pointer"
            >
              + Tải video
            </button>
          </div>
          <div className="font-mono-tabular text-[10.5px] text-zinc-400">
            Đã chọn {config.selectedSourceIds.length}/{sourceVideoAssets.length} ·{' '}
            {feasibility.totalPoolDuration.toFixed(1)}s
          </div>
        </div>
      </div>
    ),
    [
      config.videoCount,
      config.aspectRatio,
      config.selectedSourceIds.length,
      isRunningBatch,
      onTriggerUploadVideo,
      sourceVideoAssets.length,
      feasibility.totalPoolDuration,
    ]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#0B0C0E]">
      {/* Hidden File Inputs */}
      <input
        ref={videoInputRef}
        type="file"
        accept="video/*"
        multiple
        className="hidden"
        onChange={handleUploadSourceVideos}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        multiple
        className="hidden"
        onChange={handleUploadMusicFile}
      />
      <input
        ref={introInputRef}
        type="file"
        accept="video/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadIntroOutroFiles('intro', e)}
      />
      <input
        ref={outroInputRef}
        type="file"
        accept="video/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadIntroOutroFiles('outro', e)}
      />
      <input
        ref={overlayInputRef}
        type="file"
        accept="video/quicktime,.mov,video/*,image/*"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadOverlayFiles(e)}
      />
      <input
        ref={lutInputRef}
        type="file"
        accept=".cube"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadLutFiles(e)}
      />
      <input
        ref={presetFileInputRef}
        type="file"
        accept=".json,.rhythm-preset.json,application/json"
        className="hidden"
        onChange={(e) => void handleImportPresetJsonFile(e)}
      />

      <BatchEditingRoomHost
        project={project}
        config={config}
        batchPlan={batchPlan}
        feasibility={feasibility}
        sourceVideoAssets={sourceVideoAssets}
        audioAssets={audioAssets}
        videoAnalyses={videoAnalyses}
        ensureSelectedVideosAnalyzed={ensureSelectedVideosAnalyzed}
        onImportMediaAssets={onImportMediaAssets}
        introPool={introPool}
        outroPool={outroPool}
        musicPool={musicPool}
        overlayPool={overlayPool}
        lutPool={lutPool}
        allAvailableLuts={allAvailableLuts}
        sharedConfig={sharedConfig}
        brandLogos={brandLogos}
        titleTemplates={titleTemplates}
        onAddedLocalLut={(lut) => {
          setLocalUploadedLuts((prev) => [lut, ...prev.filter((l) => l.id !== lut.id)]);
          setCustomDbLuts((prev) =>
            prev.some((l) => l.id === lut.id) ? prev : [lut, ...prev]
          );
        }}
        driveServerReady={driveServerReady}
        defaultDriveRootId={defaultDriveRootId}
        onShuffleProCutPlan={handleShufflePlanStable}
        onBack={onBackToEditor}
        backLabel={backLabel || 'Quay lại'}
        modeSlot={modeSlot}
        onOpenProfileVariants={onOpenProfileVariants}
        onNotify={onNotify}
        proCutPanelNode={
          <BatchRhythmConfigPanel
            config={config}
            setConfig={setConfig}
            isRunningBatch={isRunningBatch}
            isAdminLoggedIn={isAdminLoggedIn}
            feasibility={feasibility}
            batchPlan={batchPlan}
            activePlanItem={activePlanItem}
            sourceVideoAssets={sourceVideoAssets}
            audioAssets={audioAssets}
            brandAssets={brandAssets}
            rhythmProfiles={rhythmProfiles}
            mergedRhythmProfiles={mergedRhythmProfiles}
            candidateProfiles={candidateProfiles}
            customOverrideIdSet={customOverrideIdSet}
            standardProfileCount={standardProfileCount}
            titleTemplates={titleTemplates}
            activeTitleTemplate={activeTitleTemplate}
            introPool={introPool}
            outroPool={outroPool}
            musicPool={musicPool}
            overlayPool={overlayPool}
            lutPool={lutPool}
            selectedOverlayOption={selectedOverlayOption}
            selectedLutOption={selectedLutOption}
            activeLutBeforeUrl={activeLutBeforeUrl}
            activeLutAfterUrl={activeLutAfterUrl}
            sampleThumbImg={sampleThumbImg}
            primarySampleVideo={primarySampleVideo}
            assetTab={assetTab}
            setAssetTab={setAssetTab}
            uploadingSlotKind={uploadingSlotKind}
            driveSlotLoading={driveSlotLoading}
            driveFolderAssets={driveFolderAssets}
            driveFolderLuts={driveFolderLuts}
            onOpenDriveFolderPicker={onOpenDriveFolderPickerStable}
            onReloadDriveFolder={onReloadDriveFolderStable}
            onTriggerUploadVideo={onTriggerUploadVideo}
            onTriggerUploadMusic={onTriggerUploadMusic}
            onTriggerUploadIntro={onTriggerUploadIntro}
            onTriggerUploadOutro={onTriggerUploadOutro}
            onTriggerUploadOverlay={onTriggerUploadOverlay}
            onTriggerUploadLut={onTriggerUploadLut}
            onOpenManageRhythmProfiles={onOpenManageRhythmProfiles}
            onPreviewDemoItem={onPreviewDemoItemStable}
            rhythmEditorOpen={rhythmEditorOpen}
            setRhythmEditorOpen={setRhythmEditorOpen}
            rhythmEditTargetId={rhythmEditTargetId}
            rhythmDraftName={rhythmDraftName}
            setRhythmDraftName={setRhythmDraftName}
            rhythmDraftPattern={rhythmDraftPattern}
            setRhythmDraftPattern={setRhythmDraftPattern}
            rhythmDraftTotalDuration={rhythmDraftTotalDuration}
            setRhythmDraftTotalDuration={setRhythmDraftTotalDuration}
            rhythmSavingAdmin={rhythmSavingAdmin}
            parsedRhythmDraft={parsedRhythmDraft}
            handleOpenRhythmEditor={handleOpenRhythmEditor}
            handleRhythmSceneValueChange={handleRhythmSceneValueChange}
            handleAddRhythmScene={handleAddRhythmScene}
            handleRemoveRhythmScene={handleRemoveRhythmScene}
            handleApplyInlineRhythm={handleApplyInlineRhythmStable}
            handleResetCustomRhythmProfile={handleResetCustomRhythmProfile}
            toggleManualProfile={toggleManualProfile}
            planSeed={planSeed}
            showBulkTitleImport={showBulkTitleImport}
            setShowBulkTitleImport={setShowBulkTitleImport}
            bulkTitleDraft={bulkTitleDraft}
            setBulkTitleDraft={setBulkTitleDraft}
            savedPresets={savedPresets}
            activePresetId={activePresetId}
            activePresetName={activePresetName}
            showSavePresetForm={showSavePresetForm}
            setShowSavePresetForm={setShowSavePresetForm}
            presetNameDraft={presetNameDraft}
            setPresetNameDraft={setPresetNameDraft}
            presetDescDraft={presetDescDraft}
            setPresetDescDraft={setPresetDescDraft}
            presetFeedback={presetFeedback}
            setPresetFeedback={setPresetFeedback}
            onSavePresetToLibrary={handleSavePresetToLibraryStable}
            onQuickDownloadPreset={handleQuickDownloadPreset}
            onTriggerImportPresetJson={onTriggerImportPresetJson}
            onApplySavedPreset={handleApplySavedPreset}
            onDownloadPresetJson={downloadBatchPresetJsonFile}
            onDeleteSavedPreset={handleDeleteSavedPresetStable}
            onNotify={onNotify}
          />
        }
      />

      {/* GOOGLE DRIVE FOLDER PICKER MODAL */}
      {drivePickerSlot && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDrivePickerSlot(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#13161E] border border-white/[0.12] p-4 space-y-3 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 min-w-0">
                <Cloud className="w-4 h-4 text-[#E4B872] shrink-0" />
                <span className="font-semibold text-sm text-white truncate">
                  Chọn thư mục Google Drive cho{' '}
                  {drivePickerSlot === 'intro'
                    ? 'Intro'
                    : drivePickerSlot === 'outro'
                    ? 'Outro'
                    : drivePickerSlot === 'overlay'
                    ? 'Overlay (.MOV)'
                    : drivePickerSlot === 'lut'
                    ? 'LUT màu (.cube)'
                    : 'Nhạc nền'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDrivePickerSlot(null)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!driveServerReady && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
                Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng. Hãy thêm biến này để đọc thư mục Google Drive công khai.
              </div>
            )}

            {drivePickerError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-[11px]">
                {drivePickerError}
              </div>
            )}

            {/* Paste Public Drive Folder URL or ID directly */}
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={driveFolderUrlDraft}
                onChange={(e) => setDriveFolderUrlDraft(e.target.value)}
                placeholder="Dán link / ID thư mục Google Drive công khai (drive.google.com/drive/folders/...)"
                className="flex-1 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-200"
              />
              <button
                type="button"
                disabled={!driveServerReady || !driveFolderUrlDraft.trim() || driveFolderListLoading}
                onClick={async () => {
                  setDriveFolderListLoading(true);
                  setDrivePickerError(null);
                  try {
                    const found = await resolvePublicDriveFolder(
                      driveFolderUrlDraft
                    );
                    await handleSelectDriveFolder(drivePickerSlot, found);
                  } catch (err) {
                    setDrivePickerError(
                      err instanceof Error
                        ? err.message
                        : 'Không thể mở thư mục Drive công khai này.'
                    );
                  } finally {
                    setDriveFolderListLoading(false);
                  }
                }}
                className="h-9 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 text-black font-semibold text-[11px] cursor-pointer shrink-0 transition-colors"
              >
                Dùng link này
              </button>
            </div>

            {defaultDriveRootId && (
              <>
                {/* Search & Refresh inside configured public Drive root */}
                <div className="flex items-center gap-1.5">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={driveFolderSearch}
                      onChange={(e) => setDriveFolderSearch(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void fetchDriveFoldersList({
                            parentId:
                              driveFolderStack[driveFolderStack.length - 1]?.id ||
                              defaultDriveRootId,
                            search: driveFolderSearch.trim() || undefined,
                          });
                        }
                      }}
                      placeholder="Tìm thư mục con trong kho Drive chung..."
                      className="w-full h-9 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={driveFolderListLoading}
                    onClick={() => {
                      void fetchDriveFoldersList({
                        parentId:
                          driveFolderStack[driveFolderStack.length - 1]?.id ||
                          defaultDriveRootId,
                        search: driveFolderSearch.trim() || undefined,
                      });
                    }}
                    className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 font-medium cursor-pointer transition-colors"
                  >
                    Tìm
                  </button>
                </div>

                {/* Breadcrumb when drilling down */}
                {driveFolderStack.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1 text-[11px] text-zinc-400">
                    <button
                      type="button"
                      onClick={() => {
                        setDriveFolderStack([]);
                        void fetchDriveFoldersList({ parentId: defaultDriveRootId });
                      }}
                      className="text-[#E4B872] hover:underline cursor-pointer"
                    >
                      Thư mục gốc
                    </button>
                    {driveFolderStack.map((bc, idx) => (
                      <React.Fragment key={bc.id}>
                        <span>/</span>
                        <button
                          type="button"
                          onClick={() => {
                            const nextStack = driveFolderStack.slice(0, idx + 1);
                            setDriveFolderStack(nextStack);
                            void fetchDriveFoldersList({ parentId: bc.id });
                          }}
                          className="text-zinc-200 hover:text-[#E4B872] cursor-pointer"
                        >
                          {bc.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                {/* Folder List */}
                <div className="max-h-64 overflow-y-auto space-y-1.5 pr-1">
                  {driveFolderListLoading ? (
                    <div className="py-8 flex items-center justify-center gap-2 text-zinc-400">
                      <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
                      <span>Đang tải danh sách thư mục Drive...</span>
                    </div>
                  ) : driveFolders.length === 0 ? (
                    <div className="py-6 text-center text-zinc-400 text-[11px]">
                      Không tìm thấy thư mục con nào. Bạn có thể dán trực tiếp link thư mục Google Drive công khai ở ô phía trên.
                    </div>
                  ) : (
                    driveFolders.map((folder) => (
                      <div
                        key={folder.id}
                        className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] hover:border-white/[0.18] flex items-center justify-between gap-2 transition-colors"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDriveFolderStack((prev) => [
                              ...prev,
                              { id: folder.id, name: folder.name },
                            ]);
                            void fetchDriveFoldersList({ parentId: folder.id });
                          }}
                          title="Nhấn để xem các thư mục con bên trong"
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer group"
                        >
                          <FolderOpen className="w-4 h-4 text-[#E4B872] shrink-0" />
                          <span className="font-medium text-zinc-100 group-hover:text-[#E4B872] truncate">
                            {folder.name}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void handleSelectDriveFolder(drivePickerSlot, folder)
                          }
                          className="h-8 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[11px] shrink-0 cursor-pointer transition-colors"
                        >
                          Chọn thư mục này
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
