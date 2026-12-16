import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  FolderOpen,
  Loader2,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import {
  DriveFolderSummary,
  downloadPublicDriveFileBlob,
  listMediaFilesInPublicDriveFolder,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
} from '../cloud-sync/googleDriveSync';
import { parseCubeLutFile, parseCubeLutText } from '../color-engine/cubeLutParser';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  isBatchStandardProfile,
  mergeRhythmProfiles,
} from '../music-sync/batchRhythmEngine';
import { parseRhythmDurationSequence } from '../music-sync/syncPlanner';
import { MusicAnalysisResult } from '../music-sync/types';
import { saveCubeLutToDb } from '../project-manager/indexedDbStorage';
import {
  repoSaveBrandAsset,
  repoSetTitleTemplateAccessConfig,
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
  RhythmProfileItem,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { SHAPE_PRESETS } from '../utils/shapeGenerator';
import {
  generateId,
  getProjectDuration,
  getResolutionForAspectRatio,
  roundTime,
} from '../utils/timecode';
import { compileSuperCompositionToProject } from './superCompositionCompiler';
import {
  buildSuperBatchCompositionPlans,
  evaluateSuperBatchFeasibility,
  swapSceneAssetInPlan,
} from './superPlannerEngine';
import {
  DEFAULT_SUPER_CONTENT_OPTIONS,
  SUPER_ASSET_GROUPS,
  SuperAssetGroup,
  SuperAssetRecord,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
  SuperMessageItem,
} from './types';
import { createDefaultTransitionProfileSettings } from '../transitions/transitionCatalog';
import { getTransitionGovernanceSnapshot } from '../transitions/transitionClient';
import { MotionTitleAspectRatio } from '../motion-title-studio/types';
import { CompatibilityReportModal } from '../unified-motion/editor/CompatibilityReportModal';
import { UnifiedTemplateBrowserModal } from '../unified-motion/editor/UnifiedTemplateBrowserModal';
import {
  ImportedTemplatePackageResult,
  parseImportedUniversalTemplateFile,
} from '../unified-motion/motionPackCodec';
import {
  listAllUniversalTemplates,
  saveImportedUniversalTemplate,
} from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import type { EditingProfile } from '../profile-system/types';
import { DEFAULT_EDITING_PROFILES } from '../profile-system/profileEngine';
import {
  loadEditingProfilesWithMigration,
  subscribeEditingProfilesChange,
} from '../profile-system/profileStorage';
import { ProfileStudioWorkspace } from '../profile-system/ui/ProfileStudioWorkspace';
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
  SuperBatchConfigPanel,
  SuperDriveSlotKey,
  SuperPackagingSubTab,
} from './SuperBatchConfigPanel';
import {
  SuperBatchPlanDock,
  SuperPerVideoOverridePatch,
} from './SuperBatchPlanDock';

type PackagingSubTab = SuperPackagingSubTab;
type DriveSlotKey = SuperDriveSlotKey;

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

interface SuperBatchPlanPanelProps {
  config: SuperEditorBatchConfig;
  onChangeConfig: React.Dispatch<React.SetStateAction<SuperEditorBatchConfig>>;
  messages?: SuperMessageItem[];
  assets: SuperAssetRecord[];
  rhythmProfiles: RhythmProfileItem[];
  onSetRhythmProfiles: React.Dispatch<React.SetStateAction<RhythmProfileItem[]>>;
  isAdminLoggedIn: boolean;
  defaultDriveRootId: string | null;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allAvailableLuts: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  brandAssets?: BrandAssetItem[];
  titleTemplates: TitleDesignTemplate[];
  musicAnalysisCache: Map<string, MusicAnalysisResult>;
  plans: SuperCompositionPlanItem[];
  onChangePlans: React.Dispatch<React.SetStateAction<SuperCompositionPlanItem[]>>;
  driveFolderAssets: {
    intro: MediaAsset[];
    outro: MediaAsset[];
    music: MediaAsset[];
    overlay: MediaAsset[];
  };
  driveFolderLuts: CubeLutAsset[];
  onSetBrandAssets: React.Dispatch<React.SetStateAction<BrandAssetItem[]>>;
  onSetCustomDbLuts: React.Dispatch<React.SetStateAction<CubeLutAsset[]>>;
  onSetLocalUploadedMusic: React.Dispatch<React.SetStateAction<MediaAsset[]>>;
  onSetLocalUploadedOverlays: React.Dispatch<React.SetStateAction<MediaAsset[]>>;
  onSetLocalUploadedLuts: React.Dispatch<React.SetStateAction<CubeLutAsset[]>>;
  onSetDriveFolderAssets: React.Dispatch<
    React.SetStateAction<{
      intro: MediaAsset[];
      outro: MediaAsset[];
      music: MediaAsset[];
      overlay: MediaAsset[];
    }>
  >;
  onSetDriveFolderLuts: React.Dispatch<React.SetStateAction<CubeLutAsset[]>>;
  onSetProbedDurations: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  onOpenTimelineWithProject?: (proj: ProjectState) => void;
  onGoToExportStep: () => void;
  onGoToMixerStep?: () => void;
  onSaveSnapshot?: () => void | Promise<void>;
  onNotify?: (msg: string) => void;
}

export const SuperBatchPlanPanel: React.FC<SuperBatchPlanPanelProps> = ({
  config,
  onChangeConfig,
  messages = [],
  assets,
  rhythmProfiles,
  onSetRhythmProfiles,
  isAdminLoggedIn,
  defaultDriveRootId,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  allAvailableLuts,
  sharedConfig,
  brandLogos,
  brandAssets = [],
  titleTemplates,
  musicAnalysisCache,
  plans,
  onChangePlans,
  driveFolderAssets,
  driveFolderLuts,
  onSetBrandAssets,
  onSetCustomDbLuts,
  onSetLocalUploadedMusic,
  onSetLocalUploadedOverlays,
  onSetLocalUploadedLuts,
  onSetDriveFolderAssets,
  onSetDriveFolderLuts,
  onSetProbedDurations,
  onOpenTimelineWithProject,
  onGoToExportStep,
  onGoToMixerStep,
  onSaveSnapshot,
  onNotify,
}) => {
  const [planSeed, setPlanSeed] = useState(1);
  const [planErrors, setPlanErrors] = useState<string[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [editingSlotKey, setEditingSlotKey] = useState<string | null>(null);
  const [assetTab, setAssetTab] = useState<PackagingSubTab>('intro');

  // Inline Rhythm Profile Editor state (parity with BatchRhythmStudio)
  const [rhythmEditorOpen, setRhythmEditorOpen] = useState(false);
  const [rhythmEditTargetId, setRhythmEditTargetId] = useState<string | null>(null);
  const [rhythmDraftName, setRhythmDraftName] = useState('');
  const [rhythmDraftPattern, setRhythmDraftPattern] = useState('1-1-0.5-3-4-2-1.5-2-3-2-5');
  const [rhythmDraftTotalDuration, setRhythmDraftTotalDuration] = useState<number>(25);
  const [rhythmSavingAdmin, setRhythmSavingAdmin] = useState(false);

  // EditingProfile rulebook store (Body Video ONLY: duration, rhythm, ratios, sequence, aspect ratios)
  const [editingProfiles, setEditingProfiles] = useState<EditingProfile[]>(
    () => DEFAULT_EDITING_PROFILES
  );
  const [editingProfilesReady, setEditingProfilesReady] = useState(false);
  const [isProfileStudioOpen, setIsProfileStudioOpen] = useState(false);

  const rhythmProfilesRef = useRef(rhythmProfiles);
  rhythmProfilesRef.current = rhythmProfiles;

  // Auto-load EditingProfiles once & subscribe to edits from Profile Studio
  useEffect(() => {
    let active = true;
    const refreshProfiles = () => {
      void loadEditingProfilesWithMigration(rhythmProfilesRef.current)
        .then(({ profiles }) => {
          if (!active) return;
          if (profiles.length > 0) {
            setEditingProfiles(profiles);
          }
          setEditingProfilesReady(true);
        })
        .catch(() => {
          if (active) setEditingProfilesReady(true);
        });
    };
    refreshProfiles();
    const unsubProfiles = subscribeEditingProfilesChange(refreshProfiles);
    return () => {
      active = false;
      unsubProfiles();
    };
  }, []);

  // Direct Upload Refs
  const introInputRef = useRef<HTMLInputElement>(null);
  const outroInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);
  const overlayInputRef = useRef<HTMLInputElement>(null);
  const lutInputRef = useRef<HTMLInputElement>(null);
  const presetFileInputRef = useRef<HTMLInputElement>(null);
  const [uploadingSlotKind, setUploadingSlotKind] = useState<DriveSlotKey | null>(null);

  // Google Drive Folder Picker state
  const [drivePickerSlot, setDrivePickerSlot] = useState<DriveSlotKey | null>(null);
  const [driveFolders, setDriveFolders] = useState<DriveFolderSummary[]>([]);
  const [driveFolderStack, setDriveFolderStack] = useState<DriveFolderSummary[]>([]);
  const [driveFolderSearch, setDriveFolderSearch] = useState('');
  const [driveFolderUrlDraft, setDriveFolderUrlDraft] = useState('');
  const [driveFolderListLoading, setDriveFolderListLoading] = useState(false);
  const [drivePickerError, setDrivePickerError] = useState<string | null>(null);
  const [driveSlotLoading, setDriveSlotLoading] = useState<{
    slot: DriveSlotKey;
    label: string;
  } | null>(null);
  const driveAssetCacheRef = useRef<Map<string, MediaAsset>>(new Map());
  const driveLutCacheRef = useRef<Map<string, CubeLutAsset>>(new Map());

  // Interactive Demo Preview State
  const [demoLoadingId, setDemoLoadingId] = useState<string | null>(null);
  const [demoProject, setDemoProject] = useState<ProjectState | null>(null);
  const [demoPlanTitle, setDemoPlanTitle] = useState<string>('');
  const [demoPlayhead, setDemoPlayhead] = useState<number>(0);
  const [demoIsPlaying, setDemoIsPlaying] = useState<boolean>(false);
  const [demoSelectedClipIds, setDemoSelectedClipIds] = useState<string[]>([]);

  // Universal Motion Title Integration State
  const [isUniversalBrowserOpen, setIsUniversalBrowserOpen] = useState(false);
  const [universalImportReport, setUniversalImportReport] =
    useState<ImportedTemplatePackageResult | null>(null);

  // Unified 5-Zone Studio Shell UI state
  const [leftAssetTab, setLeftAssetTab] = useState<AssetBrowserTabId>('project');
  const [mediaGroupFilter, setMediaGroupFilter] = useState<string>('all');
  const [canvasZoom, setCanvasZoom] = useState<'fit' | number>('fit');
  const [isPreviewFull, setIsPreviewFull] = useState<boolean>(false);
  const [dockTab, setDockTab] = useState<string>('batch_plan');
  const [extraMediaAssets, setExtraMediaAssets] = useState<MediaAsset[]>([]);
  const [extraCustomClips, setExtraCustomClips] = useState<TimelineClip[]>([]);
  const [undoPast, setUndoPast] = useState<
    Array<{
      config: SuperEditorBatchConfig;
      plans: SuperCompositionPlanItem[];
      demoProject: ProjectState | null;
      extraCustomClips: TimelineClip[];
    }>
  >([]);
  const [undoFuture, setUndoFuture] = useState<
    Array<{
      config: SuperEditorBatchConfig;
      plans: SuperCompositionPlanItem[];
      demoProject: ProjectState | null;
      extraCustomClips: TimelineClip[];
    }>
  >([]);

  const totalTargetVideos = useMemo(
    () => Math.max(1, Math.min(30, Math.round(config.videoCount || 5))),
    [config.videoCount]
  );

  const feasibility = useMemo(
    () =>
      evaluateSuperBatchFeasibility({
        assets,
        editingProfiles,
        rhythmProfiles,
        config,
        requestedCount: totalTargetVideos,
      }),
    [assets, editingProfiles, rhythmProfiles, config, totalTargetVideos]
  );

  const titleTemplateNamesById = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of titleTemplates) {
      map[t.id] = t.name;
    }
    return map;
  }, [titleTemplates]);

  const mergedRhythmProfiles = useMemo(
    () => mergeRhythmProfiles(rhythmProfiles, config.customRhythmProfiles),
    [rhythmProfiles, config.customRhythmProfiles]
  );

  const customOverrideIdSet = useMemo(
    () => new Set((config.customRhythmProfiles ?? []).map((p) => p.id)),
    [config.customRhythmProfiles]
  );

  const standardProfileCount = useMemo(
    () => mergedRhythmProfiles.filter((p) => isBatchStandardProfile(p)).length,
    [mergedRhythmProfiles]
  );

  const candidateProfileCount = useMemo(() => {
    const valid = mergedRhythmProfiles.filter((p) => {
      const res = parseRhythmDurationSequence(p.pattern, p.totalDuration);
      return res.valid && res.effectiveDurations.length > 0;
    });
    if (config.profileMode === 'manual') {
      return valid.filter((p) => config.selectedProfileIds.includes(p.id)).length;
    }
    if (config.prefer25to45Profiles) {
      const std = valid.filter((p) => isBatchStandardProfile(p));
      return std.length > 0 ? std.length : valid.length;
    }
    return valid.length;
  }, [
    mergedRhythmProfiles,
    config.profileMode,
    config.selectedProfileIds,
    config.prefer25to45Profiles,
  ]);

  const parsedRhythmDraft = useMemo(
    () => parseRhythmDurationSequence(rhythmDraftPattern, rhythmDraftTotalDuration),
    [rhythmDraftPattern, rhythmDraftTotalDuration]
  );

  const assetsByGroup = useMemo(() => {
    const map: Record<SuperAssetGroup, SuperAssetRecord[]> = {
      brand: [],
      broll: [],
      product: [],
      production: [],
    };
    for (const a of assets) {
      map[a.group]?.push(a);
    }
    return map;
  }, [assets]);

  const activePlan = useMemo(() => {
    if (plans.length === 0) return null;
    return plans.find((p) => p.planId === selectedPlanId) ?? plans[0];
  }, [plans, selectedPlanId]);

  const selectedOverlayOption = useMemo(
    () => overlayPool.find((o) => o.choiceId === config.overlayChoiceId) ?? overlayPool[0] ?? null,
    [overlayPool, config.overlayChoiceId]
  );

  const primarySampleThumbUrl = useMemo(
    () => assets.find((a) => Boolean(a.thumbnailUrl))?.thumbnailUrl,
    [assets]
  );

  const [sampleThumbImg, setSampleThumbImg] = useState<HTMLImageElement | null>(null);
  useEffect(() => {
    if (!primarySampleThumbUrl) {
      setSampleThumbImg(null);
      return;
    }
    let alive = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (alive) setSampleThumbImg(img);
    };
    img.src = primarySampleThumbUrl;
    return () => {
      alive = false;
    };
  }, [primarySampleThumbUrl]);

  // Inline Rhythm Editor Handlers
  const handleOpenRhythmEditor = useCallback(
    (prof?: RhythmProfileItem, createNew = false) => {
      if (createNew) {
        const count = (config.customRhythmProfiles?.length ?? 0) + 1;
        setRhythmEditTargetId(null);
        setRhythmDraftName(`Nhịp Super tùy chỉnh ${count}`);
        setRhythmDraftPattern('1-1-0.5-3-4-2-1.5-2-3-2-5');
        setRhythmDraftTotalDuration(25);
        setRhythmEditorOpen(true);
        return;
      }
      const target =
        prof ??
        mergedRhythmProfiles.find((p) => config.selectedProfileIds.includes(p.id)) ??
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
    [mergedRhythmProfiles, config.selectedProfileIds, config.customRhythmProfiles]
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
      const targetId = rhythmEditTargetId || generateId('rhythm_super');
      const nextProf: RhythmProfileItem = {
        id: targetId,
        name: cleanName,
        pattern: parsedRhythmDraft.rawDurations.join('-'),
        totalDuration: parsedRhythmDraft.effectiveTotal,
        description: `${parsedRhythmDraft.effectiveDurations.length} cảnh · ${parsedRhythmDraft.effectiveTotal}s`,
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
          onSetRhythmProfiles(nextAdminProfiles);
          onChangeConfig((prev) => ({
            ...prev,
            profileMode: 'manual',
            selectedProfileIds: prev.selectedProfileIds.includes(targetId)
              ? prev.selectedProfileIds
              : [targetId],
            customRhythmProfiles: (prev.customRhythmProfiles ?? []).filter(
              (cp) => cp.id !== targetId
            ),
          }));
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

      onChangeConfig((prev) => {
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
          selectedProfileIds: prev.profileMode === 'auto' ? [targetId] : nextSelected,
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
      onSetRhythmProfiles,
      onChangeConfig,
      onNotify,
    ]
  );

  const handleResetCustomRhythmProfile = useCallback(
    (profileId: string) => {
      onChangeConfig((prev) => ({
        ...prev,
        customRhythmProfiles: (prev.customRhythmProfiles ?? []).filter(
          (cp) => cp.id !== profileId
        ),
      }));
      onNotify?.('Đã khôi phục Profile về bản gốc.');
    },
    [onChangeConfig, onNotify]
  );

  // Direct File Upload Handlers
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
          tags: [kind, 'super_upload'],
          createdAt: now,
          updatedAt: now,
        };
        await repoSaveBrandAsset(brandItem);
        createdAssets.push(brandItem);
        if (brandItem.duration) durUpdates[brandItem.id] = brandItem.duration;
      }
      if (createdAssets.length > 0) {
        onSetBrandAssets((prev) => [...createdAssets, ...prev]);
        onSetProbedDurations((prev) => ({ ...prev, ...durUpdates }));
        const firstChoiceId = `asset:${createdAssets[0].id}`;
        onChangeConfig((prev) =>
          kind === 'intro'
            ? {
                ...prev,
                introSourceScope: 'library',
                introMode:
                  prev.introMode === 'none'
                    ? createdAssets.length > 1
                      ? 'auto_no_repeat'
                      : 'manual'
                    : prev.introMode,
                introChoiceId: createdAssets.length === 1 ? firstChoiceId : prev.introChoiceId,
              }
            : {
                ...prev,
                outroSourceScope: 'library',
                outroMode:
                  prev.outroMode === 'none'
                    ? createdAssets.length > 1
                      ? 'auto_no_repeat'
                      : 'manual'
                    : prev.outroMode,
                outroChoiceId: createdAssets.length === 1 ? firstChoiceId : prev.outroChoiceId,
              }
        );
        onNotify?.(`Đã nạp ${createdAssets.length} file ${kind === 'intro' ? 'Intro' : 'Outro'}.`);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể tải tệp lên.');
    } finally {
      setUploadingSlotKind(null);
    }
  };

  const handleUploadMusicFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    setUploadingSlotKind('music');
    const created: MediaAsset[] = [];
    const durUpdates: Record<string, number> = {};
    try {
      for (const file of files) {
        const asset = await createMediaAssetFromFile(file, true);
        if (asset.type !== 'audio') continue;
        const fixed: MediaAsset = { ...asset, id: generateId('super_bgm') };
        created.push(fixed);
        durUpdates[fixed.id] = fixed.duration;
      }
      if (created.length > 0) {
        onSetLocalUploadedMusic((prev) => [...created, ...prev]);
        onSetProbedDurations((prev) => ({ ...prev, ...durUpdates }));
        const firstChoiceId = `media:${created[0].id}`;
        onChangeConfig((prev) => ({
          ...prev,
          musicSourceScope: 'library',
          musicMode:
            prev.musicMode === 'none'
              ? created.length > 1
                ? 'auto_no_repeat'
                : 'manual'
              : prev.musicMode,
          musicChoiceId: created.length === 1 ? firstChoiceId : prev.musicChoiceId || firstChoiceId,
        }));
        onNotify?.(`Đã nạp ${created.length} bản nhạc nền.`);
      } else {
        onNotify?.('Hãy chọn tệp âm thanh MP3, WAV hoặc M4A.');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể nạp file nhạc.');
    } finally {
      setUploadingSlotKind(null);
    }
  };

  const handleUploadOverlayFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
          id: generateId('super_ov'),
          duration: asset.type === 'image' ? 5 : Math.max(0.5, asset.duration || 5),
        };
        created.push(fixed);
        durUpdates[fixed.id] = fixed.duration;
      }
      if (created.length > 0) {
        onSetLocalUploadedOverlays((prev) => [...created, ...prev]);
        onSetProbedDurations((prev) => ({ ...prev, ...durUpdates }));
        const firstChoiceId = `media_ov:${created[0].id}`;
        onChangeConfig((prev) => ({
          ...prev,
          overlayEnabled: true,
          overlaySourceScope: 'library',
          overlayMode:
            created.length > 1 && prev.overlayMode === 'single'
              ? 'random_cycle'
              : prev.overlayMode,
          overlayChoiceId: created.length === 1 ? firstChoiceId : prev.overlayChoiceId || firstChoiceId,
        }));
        onNotify?.(`Đã nạp ${created.length} tệp Overlay (.MOV / MP4 / PNG).`);
      } else {
        onNotify?.('Hãy chọn tệp .MOV, WebM, MP4 hoặc ảnh PNG trong suốt.');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể nạp file Overlay.');
    } finally {
      setUploadingSlotKind(null);
    }
  };

  const handleUploadLutFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
          // Ignore IDB failure
        }
      }
      if (parsedLuts.length > 0) {
        onSetLocalUploadedLuts((prev) => [...parsedLuts, ...prev]);
        onSetCustomDbLuts((prev) => {
          const ids = new Set(parsedLuts.map((l) => l.id));
          return [...parsedLuts, ...prev.filter((l) => !ids.has(l.id))];
        });
        onChangeConfig((prev) => ({
          ...prev,
          lutEnabled: true,
          lutSourceScope: 'library',
          lutMode:
            parsedLuts.length > 1 && prev.lutMode === 'single' ? 'random_cycle' : prev.lutMode,
          lutChoiceId: parsedLuts.length === 1 ? parsedLuts[0].id : prev.lutChoiceId || parsedLuts[0].id,
        }));
        onNotify?.(`Đã nạp ${parsedLuts.length} tệp LUT màu (.cube).`);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Tệp .cube không hợp lệ.');
    } finally {
      setUploadingSlotKind(null);
    }
  };

  // Drive Folder Picker Handlers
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
        const list = await listPublicDriveFolders({ parentId, search: opts?.search });
        setDriveFolders(list);
      } catch (err) {
        setDrivePickerError(
          err instanceof Error ? err.message : 'Không thể tải danh sách thư mục Drive.'
        );
      } finally {
        setDriveFolderListLoading(false);
      }
    },
    [defaultDriveRootId]
  );

  const handleOpenDriveFolderPicker = (slot: DriveSlotKey) => {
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

  const handleSelectDriveFolder = async (slot: DriveSlotKey, folder: DriveFolderSummary) => {
    setDrivePickerSlot(null);
    onChangeConfig((prev) => {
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
        if (slot === 'lut') onSetDriveFolderLuts([]);
        else onSetDriveFolderAssets((prev) => ({ ...prev, [slot]: [] }));
        onNotify?.(`Thư mục "${folder.name}" chưa có tệp phù hợp.`);
        return;
      }

      if (slot === 'lut') {
        const loadedLuts: CubeLutAsset[] = [];
        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const cacheKey = `lut:${entry.id}:${entry.modifiedTime || ''}`;
          const cached = driveLutCacheRef.current.get(cacheKey);
          if (cached) {
            loadedLuts.push(cached);
            continue;
          }
          setDriveSlotLoading({
            slot,
            label: `Đang tải LUT ${i + 1}/${entries.length}: ${entry.name}`,
          });
          const blob = await downloadPublicDriveFileBlob(entry.id, undefined, entry.size);
          const text = await blob.text();
          try {
            const parsed = parseCubeLutText(text, entry.name, blob.size);
            const fixed: CubeLutAsset = { ...parsed, id: `drv_lut_${entry.id}` };
            driveLutCacheRef.current.set(cacheKey, fixed);
            loadedLuts.push(fixed);
          } catch {
            // Skip invalid .cube
          }
        }
        onSetDriveFolderLuts(loadedLuts);
        if (loadedLuts.length > 0) {
          onChangeConfig((p) => ({
            ...p,
            lutEnabled: true,
            lutChoiceId: loadedLuts[0].id,
          }));
          onNotify?.(`Đã nạp ${loadedLuts.length} file LUT (.cube) từ Drive "${folder.name}".`);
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
        const blob = await downloadPublicDriveFileBlob(entry.id, undefined, entry.size);
        const lowerName = entry.name.toLowerCase();
        const fallbackMime = lowerName.endsWith('.mov')
          ? 'video/quicktime'
          : entry.mimeType || blob.type || 'application/octet-stream';
        const file = new File([blob], entry.name, { type: fallbackMime });
        const asset = await createMediaAssetFromFile(file, true);
        const fixed: MediaAsset = { ...asset, id: `drv_${slot}_${entry.id}` };
        driveAssetCacheRef.current.set(cacheKey, fixed);
        loaded.push(fixed);
        durUpdates[fixed.id] = fixed.duration;
      }
      onSetProbedDurations((prev) => ({ ...prev, ...durUpdates }));
      onSetDriveFolderAssets((prev) => ({ ...prev, [slot]: loaded }));
      if (loaded.length > 0) {
        if (slot === 'overlay') {
          onChangeConfig((p) => ({
            ...p,
            overlayEnabled: true,
            overlayChoiceId: `drive_ov:${loaded[0].id}`,
          }));
        } else if (slot === 'music') {
          onChangeConfig((p) => ({
            ...p,
            musicMode: p.musicMode === 'none' ? 'auto_no_repeat' : p.musicMode,
            musicChoiceId: `drive:${loaded[0].id}`,
          }));
        } else if (slot === 'intro') {
          onChangeConfig((p) => ({
            ...p,
            introMode: p.introMode === 'none' ? 'auto_no_repeat' : p.introMode,
            introChoiceId: `drive:${loaded[0].id}`,
          }));
        } else if (slot === 'outro') {
          onChangeConfig((p) => ({
            ...p,
            outroMode: p.outroMode === 'none' ? 'auto_no_repeat' : p.outroMode,
            outroChoiceId: `drive:${loaded[0].id}`,
          }));
        }
        onNotify?.(`Đã nạp ${loaded.length} tệp từ Drive "${folder.name}".`);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Lỗi khi tải tệp từ Google Drive.');
    } finally {
      setDriveSlotLoading(null);
    }
  };

  // Export / Import Config JSON
  const handleDownloadSuperConfigJson = () => {
    const payload = {
      type: 'thienlinh_super_editor_config',
      version: 1,
      exportedAt: new Date().toISOString(),
      config,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${config.batchNamePrefix || 'SuperEditor'}_CauHinhProfile.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    onNotify?.('Đã tải file cấu hình Profile Super Editor (.json).');
  };

  const handleImportSuperConfigJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as { config?: Partial<SuperEditorBatchConfig> };
      const incoming = parsed?.config;
      if (!incoming || typeof incoming !== 'object') {
        throw new Error('File JSON không đúng định dạng cấu hình Super Editor.');
      }
      onChangeConfig((prev) => ({
        ...prev,
        ...incoming,
        customWeights: { ...prev.customWeights, ...(incoming.customWeights || {}) },
        lutAdjustments: { ...prev.lutAdjustments, ...(incoming.lutAdjustments || {}) },
        contentOptions: {
          ...DEFAULT_SUPER_CONTENT_OPTIONS,
          ...(prev.contentOptions || {}),
          ...(incoming.contentOptions || {}),
        },
      }));
      onNotify?.(`Đã nạp cấu hình từ "${file.name}".`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể đọc tệp JSON cấu hình.');
    }
  };

  const buildPlanSyncSignature = useCallback(
    (targetVideoCount: number) =>
      JSON.stringify({
        videoCount: targetVideoCount,
        profileMode: config.profileMode,
        selectedEditingProfileIds: config.selectedEditingProfileIds ?? [],
        editingProfilePickMode: config.editingProfilePickMode ?? '',
        runtimeAspectRatioOverrides: config.runtimeAspectRatioOverrides ?? null,
        aspectRatio: config.aspectRatio,
        exportResolution: config.exportResolution,
        allocationPresetId: config.allocationPresetId,
        customWeights: config.customWeights,
        avoidDuplicateAcrossBatch: config.avoidDuplicateAcrossBatch,
        muteOriginalAudio: config.muteOriginalAudio,
        batchNamePrefix: config.batchNamePrefix,
        profiles: editingProfiles.map((p) => `${p.id}:${p.active ? 1 : 0}:${p.updatedAt}`),
        assets: assets.map((a) => `${a.id}:${a.group}:${a.duration}`),
      }),
    [
      assets,
      config.allocationPresetId,
      config.aspectRatio,
      config.avoidDuplicateAcrossBatch,
      config.batchNamePrefix,
      config.customWeights,
      config.editingProfilePickMode,
      config.exportResolution,
      config.muteOriginalAudio,
      config.profileMode,
      config.runtimeAspectRatioOverrides,
      config.selectedEditingProfileIds,
      editingProfiles,
    ]
  );

  const planSyncSignature = useMemo(
    () => buildPlanSyncSignature(totalTargetVideos),
    [buildPlanSyncSignature, totalTargetVideos]
  );
  const lastSyncedPlanSigRef = useRef<string | null>(null);

  const handleGeneratePlans = useCallback(
    (
      nextSeed = planSeed,
      overrideConfig?: SuperEditorBatchConfig,
      silent = false
    ) => {
      const effectiveCfg = overrideConfig ?? config;
      const universalAll = (() => {
        try {
          return listAllUniversalTemplates(true);
        } catch {
          return [];
        }
      })();

      const res = buildSuperBatchCompositionPlans({
        messages,
        assets,
        editingProfiles,
        rhythmProfiles,
        config: effectiveCfg,
        introPool,
        outroPool,
        musicPool,
        overlayPool,
        lutPool,
        titleTemplateIds: titleTemplates.map((t) => t.id),
        titleTemplateNamesById,
        motionTitleTemplateIds: universalAll.map((t) => t.metadata.id),
        motionTitleNamesById: Object.fromEntries(
          universalAll.map((t) => [t.metadata.id, t.metadata.name])
        ),
        planSeed: nextSeed,
      });
      setPlanErrors(res.errors);
      if (res.plans.length > 0) {
        lastSyncedPlanSigRef.current = buildPlanSyncSignature(
          Math.max(1, Math.min(30, Math.round(effectiveCfg.videoCount || 5)))
        );
        onChangePlans(res.plans);
        setSelectedPlanId((prevId) =>
          prevId && res.plans.some((p) => p.planId === prevId)
            ? prevId
            : res.plans[0].planId
        );
        setDemoProject(null);
        setDemoIsPlaying(false);
        if (!silent) {
          if (res.mismatches && res.mismatches.length > 0) {
            onNotify?.(
              `Đã dựng ${res.plans.length} video chính, lưu ý ${res.mismatches[0].message}`
            );
          } else {
            onNotify?.(`Đã lập kế hoạch dựng ${res.plans.length} video chính từ kho 4 nhóm.`);
          }
        }
      } else if (!silent && res.errors.length > 0) {
        onNotify?.(res.errors[0]);
      }
    },
    [
      assets,
      buildPlanSyncSignature,
      config,
      editingProfiles,
      introPool,
      lutPool,
      messages,
      musicPool,
      onChangePlans,
      onNotify,
      outroPool,
      overlayPool,
      planSeed,
      rhythmProfiles,
      titleTemplateNamesById,
      titleTemplates,
    ]
  );

  // Auto-generate & keep batch plans synchronized whenever videoCount, profile choices, or assets change
  useEffect(() => {
    if (!editingProfilesReady) return;
    if (assets.length === 0 || mergedRhythmProfiles.length === 0) return;

    if (lastSyncedPlanSigRef.current === null) {
      if (plans.length === totalTargetVideos && plans.length > 0) {
        lastSyncedPlanSigRef.current = planSyncSignature;
        return;
      }
    }

    if (lastSyncedPlanSigRef.current !== planSyncSignature || plans.length !== totalTargetVideos) {
      lastSyncedPlanSigRef.current = planSyncSignature;
      handleGeneratePlans(planSeed, config, true);
    }
  }, [
    assets.length,
    config,
    editingProfilesReady,
    handleGeneratePlans,
    mergedRhythmProfiles.length,
    planSeed,
    planSyncSignature,
    plans.length,
    totalTargetVideos,
  ]);

  const handlePreviewPlan = async (plan: SuperCompositionPlanItem) => {
    setSelectedPlanId(plan.planId);
    setDemoLoadingId(plan.planId);
    setDemoIsPlaying(false);
    try {
      const compiled = await compileSuperCompositionToProject({
        plan,
        config,
        assets,
        introPool,
        outroPool,
        musicPool,
        overlayPool,
        lutPool,
        sharedConfig,
        brandLogos,
        titleTemplates,
        musicAnalysisCache,
        fps: 30,
      });
      setDemoProject(compiled.project);
      setDemoPlanTitle(`#${plan.index} ${plan.outputName} · ${plan.titleLine1 || plan.messageTitle}`);
      setDemoPlayhead(0);
      setDemoSelectedClipIds([]);
      setDemoIsPlaying(true);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể dựng bản xem trước.');
    } finally {
      setDemoLoadingId(null);
    }
  };

  const handleSwapSlotAsset = (planId: string, slotIndex: number, assetId: string) => {
    const targetAsset = assets.find((a) => a.id === assetId);
    if (!targetAsset) return;
    onChangePlans((prev) =>
      prev.map((p) => (p.planId === planId ? swapSceneAssetInPlan(p, slotIndex, targetAsset) : p))
    );
    setEditingSlotKey(null);
    onNotify?.(`Đã đổi cảnh #${slotIndex + 1} sang "${targetAsset.name}".`);
  };

  const handleUpdatePlanTitleText = useCallback(
    (planId: string, patch: { titleLine1?: string; titleLine2?: string }) => {
      const targetPlan = plans.find((p) => p.planId === planId);
      if (targetPlan) {
        const idx0 = targetPlan.index - 1;
        onChangeConfig((prev) => ({
          ...prev,
          titleOverridesByIndex: {
            ...(prev.titleOverridesByIndex || {}),
            [idx0]: {
              ...(prev.titleOverridesByIndex?.[idx0] || {}),
              ...patch,
            },
          },
        }));
      }
      onChangePlans((prev) =>
        prev.map((p) => {
          if (p.planId !== planId) return p;
          const nextL1 = patch.titleLine1 ?? p.titleLine1;
          const nextL2 = patch.titleLine2 ?? p.titleLine2;
          return {
            ...p,
            ...patch,
            messageTitle: nextL1.trim() || p.messageTitle,
            coreMessage: [nextL1.trim(), nextL2.trim()].filter(Boolean).join(' — ') || p.coreMessage,
            hasTitleOverride: true,
            hasOverrides: true,
          };
        })
      );
    },
    [onChangeConfig, onChangePlans, plans]
  );

  const handleRemovePlanItem = useCallback(
    (removedIdx0: number) => {
      if (plans.length <= 1) return;
      const target = plans[removedIdx0];
      const nextCount = Math.max(1, (config.videoCount || 1) - 1);
      lastSyncedPlanSigRef.current = buildPlanSyncSignature(nextCount);
      const nextConfig: SuperEditorBatchConfig = {
        ...config,
        videoCount: nextCount,
        introOverridesByIndex: shiftRecordAfterRemoval(config.introOverridesByIndex, removedIdx0),
        outroOverridesByIndex: shiftRecordAfterRemoval(config.outroOverridesByIndex, removedIdx0),
        musicOverridesByIndex: shiftRecordAfterRemoval(config.musicOverridesByIndex, removedIdx0),
        titleOverridesByIndex: shiftRecordAfterRemoval(config.titleOverridesByIndex, removedIdx0),
        overlayOverridesByIndex: shiftRecordAfterRemoval(config.overlayOverridesByIndex, removedIdx0),
        lutOverridesByIndex: shiftRecordAfterRemoval(config.lutOverridesByIndex, removedIdx0),
        videoMetaOverridesByIndex: shiftRecordAfterRemoval(config.videoMetaOverridesByIndex, removedIdx0),
        mixerLockedAssignments: shiftRecordAfterRemoval(config.mixerLockedAssignments, removedIdx0),
      };
      onChangeConfig(nextConfig);

      const nextPlans = plans
        .filter((_, idx) => idx !== removedIdx0)
        .map((p, idx) => ({ ...p, index: idx + 1 }));
      onChangePlans(nextPlans);
      if (selectedPlanId === target?.planId && nextPlans[0]) {
        setSelectedPlanId(nextPlans[0].planId);
      }
      onNotify?.(`Đã xóa video #${removedIdx0 + 1} khỏi danh sách kế hoạch.`);
    },
    [buildPlanSyncSignature, config, onChangeConfig, onChangePlans, onNotify, plans, selectedPlanId]
  );

  const handleUpdateVideoOverrides = useCallback(
    (idx0: number, patch: SuperPerVideoOverridePatch) => {
      const nextConfig: SuperEditorBatchConfig = {
        ...config,
        videoMetaOverridesByIndex:
          patch.meta !== undefined
            ? {
                ...(config.videoMetaOverridesByIndex || {}),
                [idx0]: {
                  ...(config.videoMetaOverridesByIndex?.[idx0] || {}),
                  ...(patch.meta || {}),
                },
              }
            : config.videoMetaOverridesByIndex,
        introOverridesByIndex:
          patch.intro !== undefined
            ? {
                ...(config.introOverridesByIndex || {}),
                [idx0]: {
                  ...(config.introOverridesByIndex?.[idx0] || {}),
                  ...(patch.intro || {}),
                },
              }
            : config.introOverridesByIndex,
        outroOverridesByIndex:
          patch.outro !== undefined
            ? {
                ...(config.outroOverridesByIndex || {}),
                [idx0]: {
                  ...(config.outroOverridesByIndex?.[idx0] || {}),
                  ...(patch.outro || {}),
                },
              }
            : config.outroOverridesByIndex,
        musicOverridesByIndex:
          patch.music !== undefined
            ? {
                ...(config.musicOverridesByIndex || {}),
                [idx0]: {
                  ...(config.musicOverridesByIndex?.[idx0] || {}),
                  ...(patch.music || {}),
                },
              }
            : config.musicOverridesByIndex,
        overlayOverridesByIndex:
          patch.overlay !== undefined
            ? {
                ...(config.overlayOverridesByIndex || {}),
                [idx0]: {
                  ...(config.overlayOverridesByIndex?.[idx0] || {}),
                  ...(patch.overlay || {}),
                },
              }
            : config.overlayOverridesByIndex,
        lutOverridesByIndex:
          patch.lut !== undefined
            ? {
                ...(config.lutOverridesByIndex || {}),
                [idx0]: {
                  ...(config.lutOverridesByIndex?.[idx0] || {}),
                  ...(patch.lut || {}),
                },
              }
            : config.lutOverridesByIndex,
      };
      onChangeConfig(nextConfig);
      handleGeneratePlans(planSeed, nextConfig, true);
    },
    [config, handleGeneratePlans, onChangeConfig, planSeed]
  );

  const toggleManualProfile = (profId: string) => {
    onChangeConfig((prev) => {
      const exists = prev.selectedProfileIds.includes(profId);
      const next = exists
        ? prev.selectedProfileIds.filter((id) => id !== profId)
        : [...prev.selectedProfileIds, profId];
      return {
        ...prev,
        selectedProfileIds: next.length > 0 ? next : [profId],
      };
    });
  };

  const effectiveTransitionPreview = useMemo(() => {
    if (config.transitionCustomizedInSession && config.transitionSettings) {
      return config.transitionSettings;
    }
    const primaryProf =
      mergedRhythmProfiles.find((p) => config.selectedProfileIds.includes(p.id)) ??
      mergedRhythmProfiles[0];
    return (
      primaryProf?.transitionSettings ??
      config.transitionSettings ??
      createDefaultTransitionProfileSettings(getTransitionGovernanceSnapshot())
    );
  }, [
    config.transitionCustomizedInSession,
    config.transitionSettings,
    config.selectedProfileIds,
    mergedRhythmProfiles,
  ]);

  const handleSaveTransitionsToProfile = async (toAdmin = false) => {
    const targetProf =
      mergedRhythmProfiles.find((p) => config.selectedProfileIds.includes(p.id)) ??
      mergedRhythmProfiles[0];
    if (!targetProf) return;
    const updatedProf: RhythmProfileItem = {
      ...targetProf,
      transitionSettings: { ...effectiveTransitionPreview },
      updatedAt: Date.now(),
    };

    if (toAdmin && isAdminLoggedIn) {
      const exists = rhythmProfiles.some((p) => p.id === targetProf.id);
      const nextAdmin = exists
        ? rhythmProfiles.map((p) => (p.id === targetProf.id ? updatedProf : p))
        : [...rhythmProfiles, updatedProf];
      await repoSetTitleTemplateAccessConfig({ rhythmProfiles: nextAdmin });
      onSetRhythmProfiles(nextAdmin);
      onNotify?.(`Đã lưu cấu hình chuyển cảnh vào Profile "${targetProf.name}" trong Kho Admin.`);
      return;
    }

    onChangeConfig((prev) => {
      const existingCustoms = prev.customRhythmProfiles ?? [];
      const hasSame = existingCustoms.some((cp) => cp.id === targetProf.id);
      return {
        ...prev,
        customRhythmProfiles: hasSame
          ? existingCustoms.map((cp) => (cp.id === targetProf.id ? updatedProf : cp))
          : [...existingCustoms, updatedProf],
      };
    });
    onNotify?.(`Đã lưu cấu hình chuyển cảnh vào bản Profile "${targetProf.name}".`);
  };

  // --- LIVE 5-ZONE STUDIO HELPERS (UNDO/REDO, LIVE CANVAS PROJECT, DRAG/DROP, TEMPLATE SAVE) ---
  const pushUndoSnapshot = useCallback(() => {
    setUndoPast((prev) => [
      ...prev.slice(-24),
      { config, plans, demoProject, extraCustomClips },
    ]);
    setUndoFuture([]);
  }, [config, plans, demoProject, extraCustomClips]);

  const handleUndo = useCallback(() => {
    setUndoPast((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setUndoFuture((f) => [{ config, plans, demoProject, extraCustomClips }, ...f.slice(0, 24)]);
      onChangeConfig(last.config);
      onChangePlans(last.plans);
      setDemoProject(last.demoProject);
      setExtraCustomClips(last.extraCustomClips);
      return prev.slice(0, -1);
    });
  }, [config, plans, demoProject, extraCustomClips, onChangeConfig, onChangePlans]);

  const handleRedo = useCallback(() => {
    setUndoFuture((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[0];
      setUndoPast((p) => [...p.slice(-24), { config, plans, demoProject, extraCustomClips }]);
      onChangeConfig(next.config);
      onChangePlans(next.plans);
      setDemoProject(next.demoProject);
      setExtraCustomClips(next.extraCustomClips);
      return prev.slice(1);
    });
  }, [config, plans, demoProject, extraCustomClips, onChangeConfig, onChangePlans]);

  const liveFallbackProject = useMemo<ProjectState>(() => {
    const baseTracks: TimelineTrack[] = [
      { id: 'track_video', type: 'video', label: 'Video / Intro / Outro', muted: false, locked: false, visible: true },
      { id: 'track_overlay', type: 'overlay', label: 'Logo / Hình khối', muted: false, locked: false, visible: true },
      { id: 'track_overlay_fx', type: 'overlay', label: 'MOV / Overlay', muted: false, locked: false, visible: true },
      { id: 'track_text', type: 'text', label: 'Title / Motion', muted: false, locked: false, visible: true },
      { id: 'track_effects', type: 'adjustment', label: 'LUT / Màu', muted: false, locked: false, visible: true },
      { id: 'track_audio', type: 'audio', label: 'Nhạc nền', muted: false, locked: false, visible: true },
    ];
    const mediaList: MediaAsset[] = [];
    const clipsList: TimelineClip[] = [];
    const targetDur = activePlan?.totalDuration || 25;

    const firstAsset =
      (activePlan?.scenes[0]?.assetId && assets.find((a) => a.id === activePlan.scenes[0].assetId)) ||
      assets[0];
    if (firstAsset) {
      const m: MediaAsset = {
        id: firstAsset.id,
        name: firstAsset.name,
        type: 'video',
        mimeType: firstAsset.mimeType,
        size: firstAsset.size,
        duration: firstAsset.duration,
        width: firstAsset.width,
        height: firstAsset.height,
        thumbnailUrl: firstAsset.thumbnailUrl,
        objectUrl: firstAsset.objectUrl,
        blob: firstAsset.blob,
        createdAt: firstAsset.createdAt,
      };
      mediaList.push(m);
      const vidDur = Math.min(targetDur, Math.max(4, firstAsset.duration || 8));
      clipsList.push({
        id: 'super_live_bg_video',
        trackId: 'track_video',
        type: 'video',
        name: firstAsset.name,
        mediaId: m.id,
        startTime: 0,
        duration: vidDur,
        inPoint: 0,
        outPoint: vidDur,
        volume: config.muteOriginalAudio ? 0 : 1,
        muted: config.muteOriginalAudio,
        fit: 'cover',
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: 0,
        fadeOut: 0,
        speed: 1,
        scale: 1,
        x: 50,
        y: 50,
      });
    }

    if (config.titleEnabled) {
      const line1 = activePlan?.titleLine1 || config.titleLine1 || 'THIỆN LINH';
      const line2 = activePlan?.titleLine2 || config.titleLine2 || 'Ván ép công nghiệp chuẩn';
      const startT = config.titleStartMode === 'absolute' ? config.titleOffsetSec : (activePlan?.introDuration || 0) + config.titleOffsetSec;
      if (config.universalTitleTemplate) {
        const mtClip = buildEditableMotionTitleClipFromUniversal(
          config.universalTitleTemplate,
          startT,
          config.aspectRatio,
          { line1, line2, duration: config.titleDurationSec }
        );
        clipsList.push({ ...mtClip, id: 'super_live_title' });
      } else {
        const tpl =
          titleTemplates.find((t) => t.id === (activePlan?.titleTemplateId || config.titleTemplateId)) ||
          titleTemplates[0];
        if (tpl) {
          const tClip = buildEditableTitleClipFromTemplate(tpl, startT, config.aspectRatio, {
            line1,
            line2,
            duration: config.titleDurationSec,
          });
          clipsList.push({
            ...tClip,
            id: 'super_live_title',
            x: config.titleX,
            y: config.titleY,
            maxWidthPercent: config.titleMaxWidthPercent,
          });
        }
      }
    }

    if (config.overlayEnabled && selectedOverlayOption) {
      mediaList.push(selectedOverlayOption.mediaAsset);
      const ovClip = buildOverlayClipFromMediaAsset(
        selectedOverlayOption.mediaAsset,
        config.overlayTimingMode === 'after_intro'
          ? (activePlan?.introDuration || 0) + config.overlayOffsetSec
          : config.overlayOffsetSec,
        {
          duration: config.overlayDurationSec,
          x: config.overlayX,
          y: config.overlayY,
          scale: config.overlayScale,
          opacity: config.overlayOpacity,
          blendMode: config.overlayBlendMode,
        }
      );
      clipsList.push({ ...ovClip, id: 'super_live_overlay', rotation: config.overlayRotation });
    }

    if (config.lutEnabled) {
      const activeLut =
        lutPool.find((l) => l.choiceId === (activePlan?.lutChoiceId || config.lutChoiceId)) ??
        lutPool[0];
      if (activeLut) {
        const adjClip: AdjustmentClip = {
          id: 'super_live_lut',
          trackId: 'track_effects',
          type: 'adjustment',
          name: `LUT: ${activeLut.label}`,
          startTime: 0,
          duration: Math.max(8, targetDur),
          inPoint: 0,
          outPoint: Math.max(8, targetDur),
          opacity: 1,
          fadeIn: 0,
          fadeOut: 0,
          gaussianBlur: 0,
          lut: {
            lutId: activeLut.lut.id,
            enabled: true,
            intensity: config.lutIntensity,
          },
          colorAdjustments: {
            ...DEFAULT_COLOR_ADJUSTMENTS,
            exposure: config.lutAdjustments.exposure,
            contrast: config.lutAdjustments.contrast,
            saturation: config.lutAdjustments.saturation,
            temperature: config.lutAdjustments.temperature,
          },
        };
        clipsList.push(adjClip);
      }
    }

    const activeMusic =
      config.musicMode !== 'none'
        ? musicPool.find((m) => m.choiceId === (activePlan?.musicChoiceId || config.musicChoiceId)) ??
          musicPool[0]
        : null;
    if (activeMusic) {
      mediaList.push(activeMusic.mediaAsset);
      clipsList.push({
        id: 'super_live_music',
        trackId: 'track_audio',
        type: 'audio',
        name: activeMusic.label,
        mediaId: activeMusic.mediaAsset.id,
        startTime: 0,
        duration: Math.min(Math.max(8, targetDur), activeMusic.mediaAsset.duration || 25),
        inPoint: 0,
        outPoint: Math.min(Math.max(8, targetDur), activeMusic.mediaAsset.duration || 25),
        volume: config.musicVolume,
        muted: false,
        fadeIn: config.musicFadeInSec,
        fadeOut: config.musicFadeOutSec,
      });
    }

    for (const extraM of extraMediaAssets) {
      if (!mediaList.some((m) => m.id === extraM.id)) mediaList.push(extraM);
    }

    return {
      id: 'super_live_preview',
      name: activePlan?.outputName || config.batchNamePrefix || 'Super Editor',
      aspectRatio: config.aspectRatio,
      fps: 30,
      resolution: getResolutionForAspectRatio(config.aspectRatio),
      createdAt: Date.now(),
      updatedAt: Date.now(),
      tracks: baseTracks,
      media: mediaList,
      clips: [...clipsList, ...extraCustomClips],
      globalColor: {
        lut: config.lutEnabled && lutPool[0]
          ? { lutId: lutPool[0].lut.id, enabled: true, intensity: config.lutIntensity }
          : undefined,
        adjustments: {
          ...DEFAULT_COLOR_ADJUSTMENTS,
          exposure: config.lutAdjustments.exposure,
          contrast: config.lutAdjustments.contrast,
          saturation: config.lutAdjustments.saturation,
          temperature: config.lutAdjustments.temperature,
        },
      },
    };
  }, [
    activePlan,
    assets,
    config,
    extraCustomClips,
    extraMediaAssets,
    lutPool,
    musicPool,
    selectedOverlayOption,
    titleTemplates,
  ]);

  const activeCanvasProject = demoProject ?? liveFallbackProject;
  const activeCanvasDuration = useMemo(
    () => Math.max(1, getProjectDuration(activeCanvasProject.clips)),
    [activeCanvasProject]
  );

  const selectedCanvasClip = useMemo(
    () => activeCanvasProject.clips.find((c) => demoSelectedClipIds.includes(c.id)) ?? null,
    [activeCanvasProject, demoSelectedClipIds]
  );

  const demoTitleClipForJump = useMemo(
    () => activeCanvasProject.clips.find((c) => c.type === 'text') ?? null,
    [activeCanvasProject]
  );
  const demoOverlayClipForJump = useMemo(
    () =>
      activeCanvasProject.clips.find(
        (c) => c.type === 'overlay' && c.trackId === 'track_overlay_fx'
      ) ?? null,
    [activeCanvasProject]
  );

  const insertClipIntoPreview = useCallback(
    (clip: TimelineClip, mediaAsset?: MediaAsset) => {
      pushUndoSnapshot();
      if (mediaAsset) {
        setExtraMediaAssets((prev) =>
          prev.some((m) => m.id === mediaAsset.id) ? prev : [...prev, mediaAsset]
        );
      }
      if (demoProject) {
        setDemoProject((prev) => {
          if (!prev) return prev;
          const nextMedia =
            mediaAsset && !prev.media.some((m) => m.id === mediaAsset.id)
              ? [...prev.media, mediaAsset]
              : prev.media;
          return { ...prev, media: nextMedia, clips: [...prev.clips, clip] };
        });
      } else {
        setExtraCustomClips((prev) => [...prev, clip]);
      }
      setDemoSelectedClipIds([clip.id]);
      setDemoPlayhead(roundTime(clip.startTime + 0.1));
    },
    [demoProject, pushUndoSnapshot]
  );

  const handleUpdateActiveClip = useCallback(
    (clipId: string, patch: Partial<TimelineClip>, recordHistory = false) => {
      if (recordHistory) pushUndoSnapshot();
      if (demoProject) {
        setDemoProject((prev) =>
          prev
            ? {
                ...prev,
                clips: prev.clips.map((c) =>
                  c.id === clipId ? ({ ...c, ...patch } as TimelineClip) : c
                ),
              }
            : prev
        );
        return;
      }

      if (clipId === 'super_live_title') {
        const tcPatch = patch as Partial<TextClip>;
        onChangeConfig((prev) => ({
          ...prev,
          titleX: tcPatch.x ?? prev.titleX,
          titleY: tcPatch.y ?? prev.titleY,
          titleMaxWidthPercent: tcPatch.maxWidthPercent ?? prev.titleMaxWidthPercent,
          titleDurationSec: tcPatch.duration ?? prev.titleDurationSec,
        }));
        if (typeof tcPatch.text === 'string' && activePlan) {
          const [l1, l2] = tcPatch.text.split('\n');
          handleUpdatePlanTitleText(activePlan.planId, {
            titleLine1: l1 ?? activePlan.titleLine1,
            titleLine2: l2 ?? activePlan.titleLine2,
          });
        }
        return;
      }

      if (clipId === 'super_live_overlay') {
        const ovPatch = patch as Partial<import('../types/studio').OverlayClip>;
        onChangeConfig((prev) => ({
          ...prev,
          overlayX: ovPatch.x ?? prev.overlayX,
          overlayY: ovPatch.y ?? prev.overlayY,
          overlayScale: ovPatch.scale ?? prev.overlayScale,
          overlayOpacity: ovPatch.opacity ?? prev.overlayOpacity,
          overlayRotation: ovPatch.rotation ?? prev.overlayRotation,
          overlayBlendMode: ovPatch.blendMode ?? prev.overlayBlendMode,
          overlayDurationSec: ovPatch.duration ?? prev.overlayDurationSec,
        }));
        return;
      }

      setExtraCustomClips((prev) =>
        prev.map((c) => (c.id === clipId ? ({ ...c, ...patch } as TimelineClip) : c))
      );
    },
    [activePlan, demoProject, onChangeConfig, pushUndoSnapshot]
  );

  const handleDuplicateActiveClip = useCallback(
    (clipId: string) => {
      const target = activeCanvasProject.clips.find((c) => c.id === clipId);
      if (!target) return;
      const cloned: TimelineClip = {
        ...target,
        id: generateId(target.type),
        name: `${target.name} (Bản sao)`,
        startTime: roundTime(target.startTime + 0.5),
      } as TimelineClip;
      insertClipIntoPreview(cloned);
    },
    [activeCanvasProject.clips, insertClipIntoPreview]
  );

  const handleDeleteActiveClip = useCallback(
    (clipId: string) => {
      pushUndoSnapshot();
      if (demoProject) {
        setDemoProject((prev) =>
          prev ? { ...prev, clips: prev.clips.filter((c) => c.id !== clipId) } : prev
        );
      } else if (clipId === 'super_live_title') {
        onChangeConfig((p) => ({ ...p, titleEnabled: false }));
      } else if (clipId === 'super_live_overlay') {
        onChangeConfig((p) => ({ ...p, overlayEnabled: false }));
      } else if (clipId === 'super_live_lut') {
        onChangeConfig((p) => ({ ...p, lutEnabled: false }));
      } else if (clipId === 'super_live_music') {
        onChangeConfig((p) => ({ ...p, musicMode: 'none' }));
      } else {
        setExtraCustomClips((prev) => prev.filter((c) => c.id !== clipId));
      }
      setDemoSelectedClipIds((prev) => prev.filter((id) => id !== clipId));
    },
    [demoProject, onChangeConfig, pushUndoSnapshot]
  );

  const handleMoveActiveClipOrder = useCallback(
    (clipId: string, dir: 'up' | 'down') => {
      const reorder = (list: TimelineClip[]) => {
        const idx = list.findIndex((c) => c.id === clipId);
        if (idx < 0) return list;
        const swapIdx = dir === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= list.length) return list;
        const next = [...list];
        const tmp = next[idx];
        next[idx] = next[swapIdx];
        next[swapIdx] = tmp;
        return next;
      };
      if (demoProject) {
        setDemoProject((prev) => (prev ? { ...prev, clips: reorder(prev.clips) } : prev));
      } else {
        setExtraCustomClips((prev) => reorder(prev));
      }
    },
    [demoProject]
  );

  const handleAddTitleFromBrowser = useCallback(
    (tpl: TitleDesignTemplate, atTime = demoPlayhead) => {
      const clip = buildEditableTitleClipFromTemplate(tpl, atTime, config.aspectRatio, {
        line1: activePlan?.titleLine1,
        line2: activePlan?.titleLine2,
      });
      insertClipIntoPreview(clip);
      onChangeConfig((p) => ({
        ...p,
        titleEnabled: true,
        titleTemplateId: tpl.id,
        universalTitleTemplate: null,
      }));
      onNotify?.(`Đã chèn mẫu Title "${tpl.name}".`);
    },
    [activePlan, config.aspectRatio, demoPlayhead, insertClipIntoPreview, onChangeConfig, onNotify]
  );

  const handleAddMotionFromBrowser = useCallback(
    (tpl: UniversalMotionTemplate, atTime = demoPlayhead) => {
      const clip = buildEditableMotionTitleClipFromUniversal(tpl, atTime, config.aspectRatio, {
        line1: activePlan?.titleLine1,
        line2: activePlan?.titleLine2,
      });
      insertClipIntoPreview(clip);
      onChangeConfig((p) => ({
        ...p,
        titleEnabled: true,
        universalTitleTemplate: tpl,
        titleDurationSec: tpl.composition.durationSec || p.titleDurationSec,
      }));
      onNotify?.(`Đã chèn Motion Title "${tpl.metadata.name}".`);
    },
    [activePlan, config.aspectRatio, demoPlayhead, insertClipIntoPreview, onChangeConfig, onNotify]
  );

  const handleAddOverlayFromBrowser = useCallback(
    (opt: BatchOverlayOption, atTime = demoPlayhead) => {
      const clip = buildOverlayClipFromMediaAsset(opt.mediaAsset, atTime, {
        x: 50,
        y: 50,
        scale: 100,
        opacity: config.overlayOpacity,
        blendMode: config.overlayBlendMode,
      });
      insertClipIntoPreview(clip, opt.mediaAsset);
      onChangeConfig((p) => ({
        ...p,
        overlayEnabled: true,
        overlayChoiceId: opt.choiceId,
      }));
      onNotify?.(`Đã chèn Overlay "${opt.label}".`);
    },
    [config.overlayBlendMode, config.overlayOpacity, demoPlayhead, insertClipIntoPreview, onChangeConfig, onNotify]
  );

  const handleAddLogoFromBrowser = useCallback(
    (logo: BrandLogoAsset, atTime = demoPlayhead) => {
      const mediaAsset = brandLogoToMediaAsset(logo);
      const clip = buildOverlayClipFromMediaAsset(mediaAsset, atTime, {
        trackId: 'track_overlay',
        duration: 5,
        x: 16,
        y: 12,
        scale: 24,
        namePrefix: 'Logo',
      });
      insertClipIntoPreview(clip, mediaAsset);
      onNotify?.(`Đã chèn Logo "${logo.name}".`);
    },
    [demoPlayhead, insertClipIntoPreview, onNotify]
  );

  const handleAddBrandAssetFromBrowser = useCallback(
    (ba: BrandAssetItem, atTime = demoPlayhead) => {
      if (!ba.objectUrl) return;
      const mediaAsset: MediaAsset = {
        id: `brandasset_${ba.id}`,
        name: ba.name,
        type: ba.mediaType === 'audio' ? 'audio' : ba.mediaType === 'video' ? 'video' : 'image',
        mimeType: ba.mimeType || 'image/png',
        size: ba.size || 0,
        duration: ba.duration || 5,
        width: ba.width,
        height: ba.height,
        thumbnailUrl: ba.objectUrl,
        objectUrl: ba.objectUrl,
        blob: ba.blob,
        createdAt: ba.createdAt || Date.now(),
        isBrandAsset: true,
      };
      if (mediaAsset.type === 'audio') return;
      const clip = buildOverlayClipFromMediaAsset(mediaAsset, atTime, {
        trackId: 'track_overlay',
        duration: Math.min(8, ba.duration || 5),
        x: 50,
        y: 50,
        scale: 45,
      });
      insertClipIntoPreview(clip, mediaAsset);
      onNotify?.(`Đã chèn tài sản "${ba.name}".`);
    },
    [demoPlayhead, insertClipIntoPreview, onNotify]
  );

  const handleDropAssetOnStage = useCallback(
    (payload: StudioDragAssetPayload, atTime = demoPlayhead) => {
      if (payload.kind === 'title_template') {
        const tpl = titleTemplates.find((t) => t.id === payload.id);
        if (tpl) handleAddTitleFromBrowser(tpl, atTime);
        return;
      }
      if (payload.kind === 'motion_title') {
        const mt = listAllUniversalTemplates(true).find((t) => t.metadata.id === payload.id);
        if (mt) handleAddMotionFromBrowser(mt, atTime);
        return;
      }
      if (payload.kind === 'mov') {
        const ov = overlayPool.find((o) => o.choiceId === payload.id);
        if (ov) handleAddOverlayFromBrowser(ov, atTime);
        return;
      }
      if (payload.kind === 'logo') {
        const lg = brandLogos.find((l) => l.id === payload.id);
        if (lg) handleAddLogoFromBrowser(lg, atTime);
        return;
      }
      if (payload.kind === 'shape') {
        const preset = SHAPE_PRESETS.find((s) => s.kind === payload.id);
        if (preset) {
          void buildShapeOverlayClip(preset, atTime).then(({ clip, asset }) =>
            insertClipIntoPreview(clip, asset)
          );
        }
        return;
      }
      if (payload.kind === 'background') {
        const bg = STUDIO_BACKGROUND_PRESETS.find((b) => b.id === payload.id);
        if (bg) {
          void buildBackgroundOverlayClip(bg, atTime, activeCanvasDuration).then(
            ({ clip, asset }) => insertClipIntoPreview(clip, asset)
          );
        }
        return;
      }
      if (payload.kind === 'music') {
        const m = musicPool.find((x) => x.choiceId === payload.id);
        if (m) {
          onChangeConfig((p) => ({ ...p, musicMode: 'manual', musicChoiceId: m.choiceId }));
          onNotify?.(`Đã áp nhạc "${m.label}".`);
        }
        return;
      }
      if (payload.kind === 'lut') {
        const l = lutPool.find((x) => x.choiceId === payload.id);
        if (l) {
          onChangeConfig((p) => ({ ...p, lutEnabled: true, lutMode: 'single', lutChoiceId: l.choiceId }));
          onNotify?.(`Đã áp LUT "${l.label}".`);
        }
        return;
      }
      if (payload.kind === 'media') {
        const src = assets.find((a) => a.id === payload.id);
        if (src) {
          const mediaAsset: MediaAsset = {
            id: src.id,
            name: src.name,
            type: 'video',
            mimeType: src.mimeType,
            size: src.size,
            duration: src.duration,
            width: src.width,
            height: src.height,
            thumbnailUrl: src.thumbnailUrl,
            objectUrl: src.objectUrl,
            blob: src.blob,
            createdAt: src.createdAt,
          };
          const dur = Math.min(8, Math.max(1, src.duration || 4));
          insertClipIntoPreview(
            {
              id: generateId('vid'),
              trackId: 'track_video',
              type: 'video',
              name: src.name,
              mediaId: src.id,
              startTime: roundTime(atTime),
              duration: dur,
              inPoint: 0,
              outPoint: dur,
              volume: config.muteOriginalAudio ? 0 : 1,
              muted: config.muteOriginalAudio,
              fit: 'cover',
              transitionIn: 'none',
              transitionDuration: 0,
              fadeIn: 0,
              fadeOut: 0,
              speed: 1,
              scale: 1,
              x: 50,
              y: 50,
            },
            mediaAsset
          );
        }
      }
    },
    [
      activeCanvasDuration,
      assets,
      brandLogos,
      config.muteOriginalAudio,
      demoPlayhead,
      handleAddLogoFromBrowser,
      handleAddMotionFromBrowser,
      handleAddOverlayFromBrowser,
      handleAddTitleFromBrowser,
      insertClipIntoPreview,
      lutPool,
      musicPool,
      onChangeConfig,
      onNotify,
      overlayPool,
      titleTemplates,
    ]
  );

  const handleSaveClipAsTemplate = async (clip: TimelineClip) => {
    if (!isAdminLoggedIn || clip.type !== 'text') return;
    try {
      const res = await saveClipBackToCanonicalTemplateRepo(clip);
      onNotify?.(
        res.kind === 'motion_title'
          ? `Đã lưu Motion Title "${res.name}" vào Kho Mẫu chung.`
          : `Đã lưu Title "${res.name}" vào Kho Title Template.`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể lưu mẫu vào kho.');
    }
  };

  const mediaBrowserItems = useMemo<UnifiedMediaBrowserItem[]>(
    () =>
      assets.map((a) => ({
        id: a.id,
        name: a.name,
        type: 'video' as const,
        duration: a.duration,
        thumbnailUrl: a.thumbnailUrl,
        groupLabel: a.group,
        subtitle: `[${a.group.toUpperCase()}] ${a.duration.toFixed(1)}s`,
        selected: Boolean(activePlan?.scenes.some((s) => s.assetId === a.id)),
      })),
    [activePlan?.scenes, assets]
  );

  const MEDIA_GROUP_OPTIONS = useMemo(
    () => [
      { id: 'all', label: `Tất cả (${assets.length})` },
      ...SUPER_ASSET_GROUPS.map((g) => ({
        id: g.id,
        label: `${g.shortLabel} (${assetsByGroup[g.id].length})`,
      })),
    ],
    [assets.length, assetsByGroup]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#0B0C0E]">
      {/* Hidden File Inputs */}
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
        ref={musicInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.aac"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadMusicFiles(e)}
      />
      <input
        ref={overlayInputRef}
        type="file"
        accept="video/*,.mov,.webm,.mp4,image/png,image/webp"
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
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => void handleImportSuperConfigJson(e)}
      />

      <StudioWorkspaceShell
        storageKeyPrefix="studio_super_editor"
        leftTitle="Thư viện & Nhóm 4 cảnh"
        rightTitle={selectedCanvasClip ? "Thuộc tính lớp" : "Cấu hình Super Batch"}
        bottomTitle="Timeline & Kế hoạch Batch"
        topToolbar={
          <StudioTopBar
            title={config.batchNamePrefix || "SuperEditor"}
            onChangeTitle={(next) =>
              onChangeConfig((p) => ({ ...p, batchNamePrefix: next }))
            }
            saveStatus={plans.length > 0 ? "saved" : "unsaved"}
            saveStatusText={
              plans.length > 0
                ? `${plans.length} kế hoạch`
                : "Chưa lập kế hoạch"
            }
            canUndo={undoPast.length > 0}
            canRedo={undoFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            canvasZoom={canvasZoom}
            onChangeCanvasZoom={setCanvasZoom}
            isPlaying={demoIsPlaying}
            onTogglePlay={() => {
              if (!demoIsPlaying && demoPlayhead >= activeCanvasDuration - 0.05) {
                setDemoPlayhead(0);
              }
              setDemoIsPlaying((p) => !p);
            }}
            isPreviewFull={isPreviewFull}
            onTogglePreviewFull={() => setIsPreviewFull((v) => !v)}
            onSave={() => {
              if (onSaveSnapshot) {
                void onSaveSnapshot();
              } else {
                handleDownloadSuperConfigJson();
              }
            }}
            saveLabel={onSaveSnapshot ? "Lưu dự án" : "Lưu .json"}
            isAdmin={isAdminLoggedIn}
            onPublishTemplate={
              selectedCanvasClip?.type === "text"
                ? () => void handleSaveClipAsTemplate(selectedCanvasClip)
                : undefined
            }
            onExport={onGoToMixerStep ?? onGoToExportStep}
            exportLabel={
              onGoToMixerStep
                ? `Sang Resource Mixer (${totalTargetVideos})`
                : `Sang Xuất (${totalTargetVideos})`
            }
            exportDisabled={assets.length === 0 && plans.length === 0}
            extraRightSlot={
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleGeneratePlans(planSeed)}
                  title="Lập lại kế hoạch dựng theo cấu hình Pro Cut & 4 nhóm video"
                  className="h-7 px-2 rounded-md bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-semibold text-[#E4B872] cursor-pointer whitespace-nowrap"
                >
                  Lập kế hoạch ({totalTargetVideos}v)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nextSeed = planSeed + 1;
                    setPlanSeed(nextSeed);
                    handleGeneratePlans(nextSeed);
                  }}
                  title="Đảo ngẫu nhiên tổ hợp 4 nhóm"
                  className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Shuffle className="w-3 h-3 text-[#E4B872]" />
                  <span className="hidden xl:inline">Đảo cảnh</span>
                </button>
                {onOpenTimelineWithProject && (
                  <button
                    type="button"
                    onClick={() => onOpenTimelineWithProject(activeCanvasProject)}
                    title="Mở bản Demo hiện tại lên Timeline chính"
                    className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    Mở Timeline
                  </button>
                )}
              </div>
            }
          />
        }
        leftPanel={
          <UnifiedAssetBrowser
            activeTab={leftAssetTab}
            onChangeTab={setLeftAssetTab}
            aspectRatio={activeCanvasProject.aspectRatio}
            sampleThumbImg={sampleThumbImg}
            projectTabContent={
              <div className="space-y-2.5 text-xs">
                <div className="p-2 rounded-lg bg-[#14171F] border border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300 font-medium">Khung hình &amp; Nhóm 4 cảnh</span>
                    <span className="font-mono-tabular text-[#E4B872] font-semibold">
                      {assets.length} clip
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(["16:9", "9:16", "4:5", "1:1"] as AspectRatio[]).map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => onChangeConfig((p) => ({ ...p, aspectRatio: r }))}
                        className={`h-6 rounded font-mono-tabular text-[10px] cursor-pointer ${
                          config.aspectRatio === r
                            ? "bg-[#232732] text-[#E4B872] font-semibold border border-[#D4A359]/45"
                            : "bg-[#0B0C0E] text-zinc-400"
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <div className="grid grid-cols-2 gap-1 text-[10.5px]">
                    {SUPER_ASSET_GROUPS.map((g) => (
                      <div
                        key={g.id}
                        className="px-2 py-1 rounded bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-between"
                      >
                        <span className="text-zinc-300">{g.shortLabel}</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {assetsByGroup[g.id].length}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {activePlan && (
                  <button
                    type="button"
                    disabled={demoLoadingId === activePlan.planId}
                    onClick={() => void handlePreviewPlan(activePlan)}
                    className="w-full h-8 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 text-black font-semibold text-xs cursor-pointer"
                  >
                    {demoLoadingId === activePlan.planId
                      ? "Đang dựng Demo..."
                      : `Nạp cảnh thật #${activePlan.index}`}
                  </button>
                )}
              </div>
            }
            mediaItems={mediaBrowserItems}
            mediaGroupOptions={MEDIA_GROUP_OPTIONS}
            activeMediaGroup={mediaGroupFilter}
            onChangeMediaGroup={setMediaGroupFilter}
            onSelectOrAddMedia={(item) => {
              const src = assets.find((a) => a.id === item.id);
              if (src) {
                handleDropAssetOnStage({ kind: "media", id: src.id, label: src.name }, demoPlayhead);
              }
            }}
            titleTemplates={titleTemplates}
            activeTitleTemplateId={config.titleTemplateId}
            onAddTitleTemplate={(tpl) => handleAddTitleFromBrowser(tpl)}
            onAddMotionTemplate={(tpl) => handleAddMotionFromBrowser(tpl)}
            overlayPool={overlayPool}
            activeOverlayChoiceId={config.overlayChoiceId}
            onAddOverlayOption={(ov) => handleAddOverlayFromBrowser(ov)}
            onUploadOverlay={() => overlayInputRef.current?.click()}
            onOpenOverlayDrive={() => handleOpenDriveFolderPicker("overlay")}
            brandLogos={brandLogos}
            brandAssets={brandAssets}
            onAddLogo={(logo) => handleAddLogoFromBrowser(logo)}
            onAddBrandAsset={(ba) => handleAddBrandAssetFromBrowser(ba)}
            musicPool={musicPool}
            activeMusicChoiceId={config.musicChoiceId}
            onSelectMusicOption={(m) => {
              onChangeConfig((p) => ({
                ...p,
                musicMode: "manual",
                musicChoiceId: m.choiceId,
              }));
              onNotify?.(`Đã áp nhạc "${m.label}".`);
            }}
            onUploadMusic={() => musicInputRef.current?.click()}
            onOpenMusicDrive={() => handleOpenDriveFolderPicker("music")}
            lutPool={lutPool}
            activeLutChoiceId={config.lutChoiceId}
            onSelectLutOption={(l) => {
              onChangeConfig((p) => ({
                ...p,
                lutEnabled: true,
                lutMode: "single",
                lutChoiceId: l.choiceId,
              }));
              onNotify?.(`Đã áp LUT "${l.label}".`);
            }}
            onUploadLut={() => lutInputRef.current?.click()}
            onOpenLutDrive={() => handleOpenDriveFolderPicker("lut")}
            onAddShape={(preset) => {
              void buildShapeOverlayClip(preset, demoPlayhead).then(({ clip, asset }) =>
                insertClipIntoPreview(clip, asset)
              );
            }}
            onAddBackground={(bg) => {
              void buildBackgroundOverlayClip(bg, demoPlayhead, activeCanvasDuration).then(
                ({ clip, asset }) => insertClipIntoPreview(clip, asset)
              );
            }}
          />
        }
        centerCanvas={
          <CanvasCenterStage
            clips={activeCanvasProject.clips}
            media={activeCanvasProject.media}
            tracks={activeCanvasProject.tracks}
            globalColor={activeCanvasProject.globalColor}
            luts={allAvailableLuts}
            aspectRatio={activeCanvasProject.aspectRatio}
            playheadTime={demoPlayhead}
            totalDuration={activeCanvasDuration}
            isPlaying={demoIsPlaying}
            selectedClipIds={demoSelectedClipIds}
            canvasZoom={canvasZoom}
            isPreviewFull={isPreviewFull}
            canUndo={undoPast.length > 0}
            canRedo={undoFuture.length > 0}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onChangeCanvasZoom={setCanvasZoom}
            onChangePreviewFull={setIsPreviewFull}
            onSetPlayheadTime={setDemoPlayhead}
            onSetIsPlaying={setDemoIsPlaying}
            onSetAspectRatio={(r) => onChangeConfig((p) => ({ ...p, aspectRatio: r }))}
            onSelectClip={(id) => setDemoSelectedClipIds(id ? [id] : [])}
            onUpdateClipPosition={(id, x, y, rec) =>
              handleUpdateActiveClip(id, { x, y } as Partial<TimelineClip>, rec)
            }
            onUpdateClipPatch={(id, patch, rec) =>
              handleUpdateActiveClip(id, patch, rec)
            }
            onDropAssetPayload={(payload) => handleDropAssetOnStage(payload)}
            onEmptyGenerate={() => {
              if (activePlan) {
                void handlePreviewPlan(activePlan);
              } else {
                handleGeneratePlans(planSeed);
              }
            }}
            emptyActionLabel={activePlan ? "Nạp cảnh thật" : "Lập kế hoạch Batch"}
            statusBanner={
              demoPlanTitle && demoProject ? (
                <div className="px-2.5 py-1 bg-[#12141B] border-b border-white/[0.06] text-[10.5px] text-zinc-300 flex items-center justify-between gap-2 shrink-0">
                  <span className="truncate font-medium text-[#E4B872]">{demoPlanTitle}</span>
                  <button
                    type="button"
                    onClick={() => setDemoProject(null)}
                    className="text-[10px] text-zinc-400 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Về Live Preview
                  </button>
                </div>
              ) : null
            }
            extraTransportSlot={
              <div className="flex items-center gap-1">
                {activePlan && (
                  <button
                    type="button"
                    disabled={demoLoadingId === activePlan.planId}
                    onClick={() => void handlePreviewPlan(activePlan)}
                    title="Dựng cảnh thật từ 4 nhóm video cho kế hoạch đang chọn"
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-200 cursor-pointer whitespace-nowrap"
                  >
                    {demoLoadingId === activePlan.planId
                      ? "Đang dựng..."
                      : `Cảnh thật #${activePlan.index}`}
                  </button>
                )}
                {demoTitleClipForJump && (
                  <button
                    type="button"
                    onClick={() => {
                      setDemoIsPlaying(false);
                      setDemoPlayhead(demoTitleClipForJump.startTime + 0.15);
                      setDemoSelectedClipIds([demoTitleClipForJump.id]);
                    }}
                    className="h-6 px-2 rounded bg-white/[0.05] hover:bg-white/[0.12] text-[10.5px] text-zinc-300 cursor-pointer whitespace-nowrap"
                  >
                    Mốc Title
                  </button>
                )}
                {demoOverlayClipForJump && (
                  <button
                    type="button"
                    onClick={() => {
                      setDemoIsPlaying(false);
                      setDemoPlayhead(demoOverlayClipForJump.startTime + 0.15);
                      setDemoSelectedClipIds([demoOverlayClipForJump.id]);
                    }}
                    className="h-6 px-2 rounded bg-white/[0.05] hover:bg-white/[0.12] text-[10.5px] text-zinc-300 cursor-pointer whitespace-nowrap"
                  >
                    Mốc Overlay
                  </button>
                )}
              </div>
            }
          />
        }
        bottomDock={
          <StudioTimelineLayersDock
            tracks={activeCanvasProject.tracks}
            clips={activeCanvasProject.clips}
            media={activeCanvasProject.media}
            selectedClipIds={demoSelectedClipIds}
            playheadTime={demoPlayhead}
            totalDuration={activeCanvasDuration}
            onSeek={(t) => {
              setDemoIsPlaying(false);
              setDemoPlayhead(t);
            }}
            onSelectClip={(id) => setDemoSelectedClipIds([id])}
            onUpdateClip={handleUpdateActiveClip}
            onDuplicateClip={handleDuplicateActiveClip}
            onDeleteClip={handleDeleteActiveClip}
            onMoveClipOrder={handleMoveActiveClipOrder}
            onDropAssetAtTime={(payload, t) => handleDropAssetOnStage(payload, t)}
            activeDockTab={dockTab}
            onChangeDockTab={setDockTab}
            extraTabs={[
              {
                id: "batch_plan",
                label: "Kế hoạch Batch",
                badge: plans.length,
                content: (
                  <SuperBatchPlanDock
                    plans={plans}
                    activePlan={activePlan}
                    totalTargetVideos={totalTargetVideos}
                    assets={assets}
                    assetsByGroup={assetsByGroup}
                    rhythmProfiles={mergedRhythmProfiles}
                    introPool={introPool}
                    outroPool={outroPool}
                    musicPool={musicPool}
                    overlayPool={overlayPool}
                    lutPool={lutPool}
                    demoLoadingId={demoLoadingId}
                    editingSlotKey={editingSlotKey}
                    setEditingSlotKey={setEditingSlotKey}
                    planSeed={planSeed}
                    onSelectPlanId={setSelectedPlanId}
                    onGeneratePlans={handleGeneratePlans}
                    onShufflePlans={() => {
                      const nextSeed = planSeed + 1;
                      setPlanSeed(nextSeed);
                      handleGeneratePlans(nextSeed);
                    }}
                    onPreviewPlan={(plan) => void handlePreviewPlan(plan)}
                    onUpdatePlanTitleText={handleUpdatePlanTitleText}
                    onSwapSlotAsset={handleSwapSlotAsset}
                    onRemovePlan={handleRemovePlanItem}
                    onUpdateVideoOverrides={handleUpdateVideoOverrides}
                    onGoToExportStep={onGoToMixerStep ?? onGoToExportStep}
                  />
                ),
              },
            ]}
          />
        }
        rightPanel={
          <StudioPropertiesInspector
            selectedClip={selectedCanvasClip}
            media={activeCanvasProject.media}
            totalDuration={activeCanvasDuration}
            luts={allAvailableLuts}
            isAdmin={isAdminLoggedIn}
            onUpdateClip={handleUpdateActiveClip}
            onDuplicateClip={handleDuplicateActiveClip}
            onDeleteClip={handleDeleteActiveClip}
            onSeekToClip={(clip) => {
              setDemoIsPlaying(false);
              setDemoPlayhead(roundTime(clip.startTime + Math.min(0.15, clip.duration * 0.25)));
            }}
            onSaveClipAsTemplate={(clip) => void handleSaveClipAsTemplate(clip)}
            defaultConfigTitle="Cấu hình Pro Cut & Super Batch"
            defaultConfigPanel={
              <SuperBatchConfigPanel
                config={config}
                onChangeConfig={onChangeConfig}
                totalTargetVideos={totalTargetVideos}
                feasibility={feasibility}
                plans={plans}
                planErrors={planErrors}
                planSeed={planSeed}
                setPlanSeed={setPlanSeed}
                isAdminLoggedIn={isAdminLoggedIn}
                rhythmProfiles={rhythmProfiles}
                mergedRhythmProfiles={mergedRhythmProfiles}
                editingProfiles={editingProfiles}
                customOverrideIdSet={customOverrideIdSet}
                standardProfileCount={standardProfileCount}
                candidateProfileCount={candidateProfileCount}
                onOpenProfileStudio={() => setIsProfileStudioOpen(true)}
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
                handleApplyInlineRhythm={handleApplyInlineRhythm}
                handleResetCustomRhythmProfile={handleResetCustomRhythmProfile}
                toggleManualProfile={toggleManualProfile}
                assetTab={assetTab}
                setAssetTab={setAssetTab}
                introPool={introPool}
                outroPool={outroPool}
                musicPool={musicPool}
                overlayPool={overlayPool}
                lutPool={lutPool}
                titleTemplates={titleTemplates}
                primarySampleThumbUrl={primarySampleThumbUrl}
                uploadingSlotKind={uploadingSlotKind}
                driveSlotLoading={driveSlotLoading}
                driveFolderAssets={driveFolderAssets}
                driveFolderLuts={driveFolderLuts}
                effectiveTransitionPreview={effectiveTransitionPreview}
                onTriggerUploadIntro={() => introInputRef.current?.click()}
                onTriggerUploadOutro={() => outroInputRef.current?.click()}
                onTriggerUploadMusic={() => musicInputRef.current?.click()}
                onTriggerUploadOverlay={() => overlayInputRef.current?.click()}
                onTriggerUploadLut={() => lutInputRef.current?.click()}
                onOpenDriveFolderPicker={(slot) => handleOpenDriveFolderPicker(slot)}
                onReloadDriveFolder={(slot, id, name) =>
                  void handleSelectDriveFolder(slot, { id, name })
                }
                onOpenUniversalBrowser={() => setIsUniversalBrowserOpen(true)}
                onSaveTransitionsToProfile={handleSaveTransitionsToProfile}
                onDownloadSuperConfigJson={handleDownloadSuperConfigJson}
                onTriggerImportSuperConfigJson={() => presetFileInputRef.current?.click()}
                onGeneratePlans={handleGeneratePlans}
                onGoToExportStep={onGoToExportStep}
                onGoToMixerStep={onGoToMixerStep}
                onNotify={onNotify}
              />
            }
          />
        }
      />

      {/* Embedded Profile Studio Modal (EditingProfile Rulebooks Only) */}
      {isProfileStudioOpen && (
        <div className="fixed inset-0 z-50 bg-[#0B0C0E] flex flex-col">
          <div className="px-4 py-2 bg-[#14171F] border-b border-white/[0.08] flex items-center justify-between shrink-0">
            <div className="text-xs font-semibold text-white">
              Quản lý Profile Dựng Video (Quy tắc Footage &amp; Nhịp cắt)
            </div>
            <button
              type="button"
              onClick={() => setIsProfileStudioOpen(false)}
              className="h-7 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              <span>Quay lại Lập Kế Hoạch</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <ProfileStudioWorkspace
              legacyProfiles={rhythmProfiles}
              brandAssets={brandAssets}
              onSaveLegacyProfiles={async (next) => {
                onSetRhythmProfiles(next);
              }}
              onApplyToBatch={(profile) => {
                onChangeConfig((prev) => {
                  const prevIds = prev.selectedEditingProfileIds ?? [];
                  return {
                    ...prev,
                    profileMode: 'manual',
                    editingProfilePickMode: 'round_robin_selected',
                    selectedEditingProfileIds: prevIds.includes(profile.id)
                      ? prevIds
                      : [...prevIds, profile.id],
                  };
                });
                setIsProfileStudioOpen(false);
                onNotify?.(`Đã chọn Profile "${profile.name}" để dựng video chính.`);
              }}
              onNotify={(_kind, text) => onNotify?.(text)}
            />
          </div>
        </div>
      )}

      {/* Google Drive Folder Picker Modal */}
      {drivePickerSlot && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-[#14171F] border border-white/[0.12] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
              <div className="font-bold text-sm text-white flex items-center gap-2">
                <Cloud className="w-4 h-4 text-[#E4B872]" />
                <span>Chọn Thư mục Google Drive ({drivePickerSlot.toUpperCase()})</span>
              </div>
              <button
                type="button"
                onClick={() => setDrivePickerSlot(null)}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex gap-1.5">
              <input
                type="text"
                value={driveFolderUrlDraft}
                onChange={(e) => setDriveFolderUrlDraft(e.target.value)}
                placeholder="Dán link hoặc ID thư mục Google Drive công khai..."
                className="flex-1 h-8 px-2.5 rounded-md bg-[#0B0C0E] border border-white/[0.12] text-white"
              />
              <button
                type="button"
                disabled={!driveFolderUrlDraft.trim()}
                onClick={async () => {
                  try {
                    const folder = await resolvePublicDriveFolder(driveFolderUrlDraft.trim());
                    void handleSelectDriveFolder(drivePickerSlot, folder);
                  } catch (err) {
                    setDrivePickerError(
                      err instanceof Error ? err.message : 'Không truy cập được thư mục Drive.'
                    );
                  }
                }}
                className="h-8 px-3 rounded-md bg-[#D4A359] text-black font-semibold disabled:opacity-45 cursor-pointer whitespace-nowrap"
              >
                Mở thư mục
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={driveFolderSearch}
                  onChange={(e) => setDriveFolderSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const parent =
                        driveFolderStack[driveFolderStack.length - 1]?.id ??
                        defaultDriveRootId ??
                        undefined;
                      void fetchDriveFoldersList({ parentId: parent, search: driveFolderSearch });
                    }
                  }}
                  placeholder="Tìm thư mục con..."
                  className="w-full h-8 pl-8 pr-2.5 rounded-md bg-[#0B0C0E] border border-white/[0.12] text-white"
                />
              </div>
              {driveFolderStack.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const nextStack = driveFolderStack.slice(0, -1);
                    setDriveFolderStack(nextStack);
                    const parent = nextStack[nextStack.length - 1]?.id ?? defaultDriveRootId ?? undefined;
                    void fetchDriveFoldersList({ parentId: parent });
                  }}
                  className="h-8 px-2.5 rounded-md bg-white/[0.06] text-zinc-200 cursor-pointer"
                >
                  Lên 1 cấp
                </button>
              )}
            </div>

            {drivePickerError && (
              <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-red-200">
                {drivePickerError}
              </div>
            )}

            <div className="max-h-60 overflow-y-auto space-y-1">
              {driveFolderListLoading ? (
                <div className="py-8 flex items-center justify-center gap-2 text-zinc-400">
                  <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
                  <span>Đang tải danh sách thư mục Drive...</span>
                </div>
              ) : driveFolders.length === 0 ? (
                <div className="py-6 text-center text-zinc-500">
                  Không có thư mục con hoặc chưa cấu hình thư mục gốc Drive. Bạn có thể dán link thư mục ở ô phía trên.
                </div>
              ) : (
                driveFolders.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setDriveFolderStack((st) => [...st, f]);
                        void fetchDriveFoldersList({ parentId: f.id });
                      }}
                      className="flex items-center gap-2 text-left text-zinc-100 hover:text-[#E4B872] min-w-0 flex-1 cursor-pointer"
                    >
                      <FolderOpen className="w-4 h-4 text-[#E4B872] shrink-0" />
                      <span className="truncate">{f.name}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleSelectDriveFolder(drivePickerSlot, f)}
                      className="h-7 px-2.5 rounded bg-[#D4A359] text-black font-semibold text-[11px] cursor-pointer shrink-0"
                    >
                      Chọn thư mục này
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Universal Motion Template Browser & Compatibility Report */}
      <UnifiedTemplateBrowserModal
        isOpen={isUniversalBrowserOpen}
        domainFilter="motion_title"
        aspectRatio={
          (config.aspectRatio === '9:16'
            ? '9:16'
            : config.aspectRatio === '1:1'
              ? '1:1'
              : '16:9') as MotionTitleAspectRatio
        }
        selectedTemplateId={config.universalTitleTemplate?.metadata.id}
        isAdmin={isAdminLoggedIn}
        onClose={() => setIsUniversalBrowserOpen(false)}
        onUseTemplate={(tpl) => {
          onChangeConfig((p) => ({
            ...p,
            titleEnabled: true,
            universalTitleTemplate: tpl,
            titleDurationSec: tpl.composition.durationSec || p.titleDurationSec,
          }));
          setIsUniversalBrowserOpen(false);
          onNotify?.(`Đã chọn mẫu Motion "${tpl.metadata.name}" cho Super Editor.`);
        }}
        onCustomizeTemplate={(tpl) => {
          onChangeConfig((p) => ({
            ...p,
            titleEnabled: true,
            universalTitleTemplate: tpl,
            titleDurationSec: tpl.composition.durationSec || p.titleDurationSec,
          }));
          setIsUniversalBrowserOpen(false);
          onNotify?.(`Đã nạp mẫu "${tpl.metadata.name}" vào cấu hình Title.`);
        }}
        onImportFileSelected={(file) => {
          void parseImportedUniversalTemplateFile(file, 'super_editor')
            .then((res) => setUniversalImportReport(res))
            .catch((err) =>
              onNotify?.(err instanceof Error ? err.message : 'Không đọc được tệp template.')
            );
        }}
      />

      <CompatibilityReportModal
        result={universalImportReport}
        onClose={() => setUniversalImportReport(null)}
        onConfirmImport={(importedTpl) => {
          saveImportedUniversalTemplate(importedTpl);
          setUniversalImportReport(null);
          setIsUniversalBrowserOpen(false);
          onChangeConfig((p) => ({
            ...p,
            titleEnabled: true,
            universalTitleTemplate: importedTpl,
            titleDurationSec: importedTpl.composition.durationSec || p.titleDurationSec,
          }));
          onNotify?.(`Đã nhập và áp dụng "${importedTpl.metadata.name}" vào Super Editor.`);
        }}
      />
    </div>
  );
};
