import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Download,
  Film,
  Loader2,
  Mic,
  Sparkles,
  Tv,
} from 'lucide-react';
import {
  BatchEditingRoomHost,
  type ExternalBatchSeedPayload,
} from '../batch-studio/components/BatchEditingRoomHost';
import type { BatchVideoItem } from '../batch-studio/types';
import {
  getPublicDriveServerStatus,
  syncDedicatedOverlayFoldersFromDrive,
} from '../cloud-sync/googleDriveSync';
import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import { MusicSyncWorkspace } from '../music-sync/MusicSyncWorkspace';
import {
  BatchMusicOption,
  BatchRhythmConfig,
  buildBatchLutPoolOptions,
  buildBatchMusicPoolOptions,
  buildBatchOverlayPoolOptions,
  buildIntroOutroPoolOptions,
} from '../music-sync/batchRhythmEngine';
import { analyzeVideoAssetsBatch } from '../music-sync/videoAnalyzer';
import {
  GeneratedMusicSyncSequence,
  MusicAnalysisResult,
  SourceVideoAnalysis,
} from '../music-sync/types';
import { DEFAULT_EDITING_PROFILES } from '../profile-system/profileEngine';
import {
  loadEditingProfilesWithMigration,
  subscribeEditingProfilesChange,
} from '../profile-system/profileStorage';
import type { EditingProfile } from '../profile-system/types';
import {
  listBrandLogosFromDb,
  listCubeLutsFromDb,
  loadGoogleDriveConfigFromDb,
  loadSharedIntroOutroFromDb,
  subscribeBrandAssetsChange,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import type { ExportResolutionPreset } from '../render-engine/types';
import { createDefaultTitleTemplatesFromPresets } from '../template-admin/lowerThirdPresets';
import { DEFAULT_SHARED_INTRO_OUTRO } from '../template-studio/sharedIntroOutroDefaults';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  repoListBrandAssets,
  repoListIntroOutroPresets,
  repoListTitleTemplates,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
  subscribeTitleTemplates,
} from '../template-studio/templateRepository';
import { MediaAsset, ProjectState, TimelineClip } from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  DEFAULT_RHYTHM_PROFILES,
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
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { SuperTtsWorkspacePanel, type SuperTtsPrefillSource } from '../voice-tts/SuperTtsWorkspacePanel';
import { BatchConfirmSummaryModal } from './BatchConfirmSummaryModal';
import {
  ProCutQuickSetupModal,
  type QuickSetupConfirmPayload,
} from './ProCutQuickSetupModal';
import { SuperAssetLibraryPanel } from './SuperAssetLibraryPanel';
import { SuperExportContentPanel } from './SuperExportContentPanel';
import {
  createDefaultBatchResourceMixerConfig,
  normalizeBatchResourceMixerConfig,
} from './batchResourceMixer';
import { convertSuperPlansToBatchVideoItems } from './superBatchBridge';
import {
  deleteSuperAssetFromDb,
  listSuperAssetsFromDb,
  loadSuperBrandVoiceFromDb,
  loadSuperWorkspaceSnapshotFromDb,
  saveSuperAssetToDb,
  saveSuperWorkspaceSnapshotToDb,
} from './superDbStorage';
import {
  buildEffectiveMixerFromConfig,
  buildSuperBatchCompositionPlans,
  summarizeSuperAssetPools,
  superAssetToMediaAsset,
} from './superPlannerEngine';
import {
  DEFAULT_SUPER_BRAND_VOICE,
  DEFAULT_SUPER_CONTENT_OPTIONS,
  SuperAssetRecord,
  SuperBrandVoiceConfig,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
  SuperPlatformPost,
} from './types';

export type SuperEditorSectionTab =
  | 'assets'
  | 'editing_room'
  | 'auto_beat'
  | 'export'
  | 'tts';

interface SuperEditorWorkspaceProps {
  project: ProjectState;
  initialTab?: SuperEditorSectionTab;
  visitKey?: number;
  onImportMediaAssets?: (files: FileList | File[]) => Promise<MediaAsset[]>;
  onRemoveMediaAsset?: (mediaId: string) => void;
  onApplyMusicSyncSequence?: (
    sequence: GeneratedMusicSyncSequence,
    compiled: {
      clips: TimelineClip[];
      videoTrackId: string;
      audioTrackId: string;
    },
    extraAssetsToEnsure: MediaAsset[]
  ) => void;
  onExportCompiledProject?: (
    compiledProject: ProjectState,
    resolution?: ExportResolutionPreset
  ) => void;
  onOpenProjectInTimeline?: (compiledProject: ProjectState) => void;
  onBack?: () => void;
  backLabel?: string;
  onNotify?: (msg: string) => void;
}

function createDefaultSuperConfig(
  aspectRatio: ProjectState['aspectRatio'],
  rhythmProfiles: RhythmProfileItem[],
  titleTemplates: TitleDesignTemplate[]
): SuperEditorBatchConfig {
  return {
    aspectRatio: aspectRatio || '9:16',
    exportResolution: '1080p',
    batchNamePrefix: 'ThienLinh_Super',
    videoCount: 5,
    autoDownloadEach: false,
    profileMode: 'auto',
    prefer25to45Profiles: true,
    selectedProfileIds: rhythmProfiles.slice(0, 3).map((p) => p.id),
    selectedEditingProfileIds: [],
    editingProfilePickMode: 'random_all',
    runtimeAspectRatioOverrides: undefined,
    customRhythmProfiles: [],
    allocationPresetId: 'balanced_showcase',
    customWeights: { brand: 25, broll: 20, product: 30, production: 25 },
    muteOriginalAudio: true,
    avoidDuplicateAcrossBatch: true,

    resourceMixer: createDefaultBatchResourceMixerConfig(),
    mixerLockedAssignments: undefined,
    mixerConfirmedAt: undefined,

    introMode: 'auto_no_repeat',
    introChoiceId: 'shared_default',
    introSourceScope: 'library',

    outroMode: 'auto_no_repeat',
    outroChoiceId: 'shared_default',
    outroSourceScope: 'library',

    musicMode: 'auto_no_repeat',
    musicChoiceId: '',
    musicSourceScope: 'library',
    musicTimelineMode: 'full_video',
    musicCustomStartAnchor: 'from_0',
    musicStartSec: 0,
    musicEndMode: 'to_end',
    musicEndSec: 35,
    musicFadeInSec: 0.35,
    musicFadeOutSec: 0.6,
    musicVolume: 0.78,
    autoSmartTrimMusic: true,

    titleEnabled: true,
    titleMode: 'single',
    titleLine1: 'THIỆN LINH',
    titleLine2: 'Ván ép công nghiệp chuẩn xuất khẩu',
    titleContentBank: [],
    titleTemplateId: titleTemplates[0]?.id || '',
    titleRandomTemplateIds: [],
    titleStartMode: 'after_intro',
    titleOffsetSec: 0.5,
    titleDurationSec: 4.5,
    titleX: 34,
    titleY: 82,
    titleMaxWidthPercent: 72,
    titleAnimationPreset: 'fade_up',

    overlayEnabled: false,
    overlayMode: 'single',
    overlayChoiceId: '',
    overlayRandomChoiceIds: [],
    overlaySourceScope: 'library',
    overlayTimingMode: 'after_intro',
    overlayOffsetSec: 0,
    overlayEndMode: 'before_outro',
    overlayDurationSec: 5,
    overlayRepeatMode: 'once',
    overlayRepeatIntervalSec: 8,
    overlayX: 50,
    overlayY: 50,
    overlayScale: 100,
    overlayOpacity: 0.85,
    overlayBlendMode: 'source-over',
    overlayRotation: 0,

    lutEnabled: false,
    lutMode: 'single',
    lutChoiceId: 'lut_preset_cinematic',
    lutRandomChoiceIds: [],
    lutSourceScope: 'library',
    lutIntensity: 0.75,
    lutApplyScope: 'body_only',
    lutStartSec: 0,
    lutEndMode: 'to_end',
    lutEndSec: 35,
    lutAdjustments: {
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
    },

    introOverridesByIndex: {},
    outroOverridesByIndex: {},
    musicOverridesByIndex: {},
    titleOverridesByIndex: {},
    overlayOverridesByIndex: {},
    lutOverridesByIndex: {},
    videoMetaOverridesByIndex: {},

    selectedPlatforms: ['tiktok', 'facebook', 'youtube_shorts'],
    contentOptions: { ...DEFAULT_SUPER_CONTENT_OPTIONS },
  };
}

function mergeLoadedSuperConfig(
  defaults: SuperEditorBatchConfig,
  loaded?: Partial<SuperEditorBatchConfig> | null
): SuperEditorBatchConfig {
  if (!loaded) return defaults;
  return {
    ...defaults,
    ...loaded,
    videoCount:
      typeof loaded.videoCount === 'number' && loaded.videoCount >= 1
        ? Math.min(30, Math.round(loaded.videoCount))
        : defaults.videoCount,
    selectedEditingProfileIds: Array.isArray(loaded.selectedEditingProfileIds)
      ? loaded.selectedEditingProfileIds
      : defaults.selectedEditingProfileIds,
    editingProfilePickMode:
      loaded.editingProfilePickMode ||
      (loaded.profileMode === 'manual' &&
      Array.isArray(loaded.selectedEditingProfileIds) &&
      loaded.selectedEditingProfileIds.length > 0
        ? 'round_robin_selected'
        : defaults.editingProfilePickMode),
    resourceMixer: normalizeBatchResourceMixerConfig(loaded.resourceMixer),
    mixerLockedAssignments: loaded.mixerLockedAssignments ?? defaults.mixerLockedAssignments,
    mixerConfirmedAt: loaded.mixerConfirmedAt ?? defaults.mixerConfirmedAt,
    customWeights: {
      ...defaults.customWeights,
      ...(loaded.customWeights || {}),
    },
    lutAdjustments: {
      ...defaults.lutAdjustments,
      ...(loaded.lutAdjustments || {}),
    },
    contentOptions: {
      ...DEFAULT_SUPER_CONTENT_OPTIONS,
      ...(loaded.contentOptions || {}),
    },
    customRhythmProfiles: Array.isArray(loaded.customRhythmProfiles)
      ? loaded.customRhythmProfiles
      : defaults.customRhythmProfiles,
    titleContentBank: Array.isArray(loaded.titleContentBank)
      ? loaded.titleContentBank
      : defaults.titleContentBank,
    titleRandomTemplateIds: Array.isArray(loaded.titleRandomTemplateIds)
      ? loaded.titleRandomTemplateIds
      : defaults.titleRandomTemplateIds,
    overlayRandomChoiceIds: Array.isArray(loaded.overlayRandomChoiceIds)
      ? loaded.overlayRandomChoiceIds
      : defaults.overlayRandomChoiceIds,
    lutRandomChoiceIds: Array.isArray(loaded.lutRandomChoiceIds)
      ? loaded.lutRandomChoiceIds
      : defaults.lutRandomChoiceIds,
    introOverridesByIndex: loaded.introOverridesByIndex || defaults.introOverridesByIndex,
    outroOverridesByIndex: loaded.outroOverridesByIndex || defaults.outroOverridesByIndex,
    musicOverridesByIndex: loaded.musicOverridesByIndex || defaults.musicOverridesByIndex,
    titleOverridesByIndex: loaded.titleOverridesByIndex || defaults.titleOverridesByIndex,
    overlayOverridesByIndex: loaded.overlayOverridesByIndex || defaults.overlayOverridesByIndex,
    lutOverridesByIndex: loaded.lutOverridesByIndex || defaults.lutOverridesByIndex,
    videoMetaOverridesByIndex:
      loaded.videoMetaOverridesByIndex || defaults.videoMetaOverridesByIndex,
  };
}

export const SuperEditorWorkspace: React.FC<SuperEditorWorkspaceProps> = ({
  project,
  initialTab,
  visitKey,
  onImportMediaAssets,
  onRemoveMediaAsset,
  onApplyMusicSyncSequence,
  onExportCompiledProject,
  onOpenProjectInTimeline,
  onBack,
  backLabel,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SuperEditorSectionTab>(initialTab ?? 'assets');
  const [isQuickSetupOpen, setIsQuickSetupOpen] = useState(false);
  const [confirmSummaryVideos, setConfirmSummaryVideos] = useState<BatchVideoItem[] | null>(null);
  const [ttsPrefillSource, setTtsPrefillSource] = useState<SuperTtsPrefillSource | null>(null);
  const [isHydrating, setIsHydrating] = useState(true);
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState<boolean>(
    () => getStudioSessionInfo().isAdmin
  );
  const [defaultDriveRootId, setDefaultDriveRootId] = useState<string | null>(null);
  const [driveServerReady, setDriveServerReady] = useState<boolean>(false);

  // Sync external initialTab navigation (e.g. from TopToolbar / HomeHub / Admin Login shortcuts)
  useEffect(() => {
    if (initialTab) setActiveTab(initialTab);
  }, [initialTab, visitKey]);

  // Core Super Editor Stores
  const [assets, setAssets] = useState<SuperAssetRecord[]>([]);
  const [brandVoice, setBrandVoice] = useState<SuperBrandVoiceConfig>(
    DEFAULT_SUPER_BRAND_VOICE
  );
  const [editingProfiles, setEditingProfiles] = useState<EditingProfile[]>(
    () => DEFAULT_EDITING_PROFILES
  );

  // Shared Packaging Pools from existing Brand / Admin libraries + Direct Local/Drive Uploads
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [introOutroPresets, setIntroOutroPresets] = useState<IntroOutroPreset[]>([]);
  const [sharedConfig, setSharedConfig] = useState<SharedIntroOutroConfig>(
    DEFAULT_SHARED_INTRO_OUTRO
  );
  const [brandLogos, setBrandLogos] = useState<BrandLogoAsset[]>([]);
  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>(() =>
    createDefaultTitleTemplatesFromPresets()
  );
  const [customDbLuts, setCustomDbLuts] = useState<CubeLutAsset[]>([]);
  const [rhythmProfiles, setRhythmProfiles] = useState<RhythmProfileItem[]>(
    DEFAULT_RHYTHM_PROFILES
  );

  const [localUploadedLuts, setLocalUploadedLuts] = useState<CubeLutAsset[]>([]);

  const [config, setConfig] = useState<SuperEditorBatchConfig>(() =>
    createDefaultSuperConfig(
      project.aspectRatio,
      DEFAULT_RHYTHM_PROFILES,
      createDefaultTitleTemplatesFromPresets()
    )
  );
  const [plans, setPlans] = useState<SuperCompositionPlanItem[]>([]);
  const [postsByPlanId, setPostsByPlanId] = useState<
    Record<string, SuperPlatformPost[]>
  >({});

  // Batch Editing Room handoff state
  const [mixerSeed, setMixerSeed] = useState<number>(1);
  const [batchRoomSeed, setBatchRoomSeed] = useState<ExternalBatchSeedPayload | null>(null);
  const [universalRepoTick, setUniversalRepoTick] = useState<number>(0);

  const musicAnalysisCacheRef = useRef<Map<string, MusicAnalysisResult>>(new Map());
  const snapshotHydratedRef = useRef(false);

  // Hydrate all Super Editor stores & shared Brand libraries
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [
          dbAssets,
          dbVoice,
          dbSnapshot,
          bAssets,
          ioPresets,
          sCfg,
          bLogos,
          tTpls,
          dbLuts,
          accessCfg,
          gDriveCfg,
          drvStatus,
        ] = await Promise.all([
          listSuperAssetsFromDb().catch(() => [] as SuperAssetRecord[]),
          loadSuperBrandVoiceFromDb().catch(() => DEFAULT_SUPER_BRAND_VOICE),
          loadSuperWorkspaceSnapshotFromDb().catch(() => null),
          repoListBrandAssets().catch(() => [] as BrandAssetItem[]),
          repoListIntroOutroPresets().catch(() => [] as IntroOutroPreset[]),
          loadSharedIntroOutroFromDb().catch(() => null),
          listBrandLogosFromDb().catch(() => [] as BrandLogoAsset[]),
          repoListTitleTemplates().catch(() => [] as TitleDesignTemplate[]),
          listCubeLutsFromDb().catch(() => [] as CubeLutAsset[]),
          repoGetTitleTemplateAccessConfig().catch(() => null),
          loadGoogleDriveConfigFromDb().catch(() => null),
          getPublicDriveServerStatus().catch(() => null),
        ]);
        if (!active) return;

        setAssets(dbAssets);
        setBrandVoice(dbVoice);
        setBrandAssets(bAssets);
        setIntroOutroPresets(ioPresets);
        if (sCfg) setSharedConfig(sCfg);
        setBrandLogos(bLogos);
        const resolvedTpls = tTpls.length > 0 ? tTpls : createDefaultTitleTemplatesFromPresets();
        setTitleTemplates(resolvedTpls);
        setCustomDbLuts(dbLuts);
        const resolvedProfiles =
          accessCfg?.rhythmProfiles && accessCfg.rhythmProfiles.length > 0
            ? accessCfg.rhythmProfiles
            : DEFAULT_RHYTHM_PROFILES;
        setRhythmProfiles(resolvedProfiles);

        const migrated = await loadEditingProfilesWithMigration(resolvedProfiles).catch(() => null);
        if (active && migrated && migrated.profiles.length > 0) {
          setEditingProfiles(migrated.profiles);
        }

        const rootId = gDriveCfg?.rootFolderId || drvStatus?.defaultFolderId || null;
        if (rootId) setDefaultDriveRootId(rootId);
        setDriveServerReady(Boolean(drvStatus?.hasApiKey || drvStatus?.defaultFolderId));

        const defaults = createDefaultSuperConfig(
          project.aspectRatio,
          resolvedProfiles,
          resolvedTpls
        );

        if (dbSnapshot?.config) {
          setConfig(mergeLoadedSuperConfig(defaults, dbSnapshot.config));
          setPlans(Array.isArray(dbSnapshot.plans) ? dbSnapshot.plans : []);
          setPostsByPlanId(dbSnapshot.postsByPlanId || {});
        } else {
          setConfig(defaults);
        }
      } finally {
        if (active) {
          snapshotHydratedRef.current = true;
          setIsHydrating(false);
          // Background refresh of Admin-designated Video Overlay & Image Overlay Drive folders
          void syncDedicatedOverlayFoldersFromDrive({ silentIfUnconfigured: true })
            .then((ovRes) => {
              if (!active) return;
              if (
                ovRes.status === 'synced' &&
                (ovRes.addedCount > 0 || ovRes.updatedCount > 0 || ovRes.removedCount > 0)
              ) {
                setBrandAssets(ovRes.brandAssets);
                onNotify?.(
                  `Drive Overlay: +${ovRes.addedCount} mới, ${ovRes.updatedCount} cập nhật${
                    ovRes.removedCount > 0 ? `, -${ovRes.removedCount} đã gỡ` : ''
                  }.`
                );
              }
            })
            .catch(() => {});
        }
      }
    })();

    const unsubSession = subscribeStudioSession((info) => {
      if (active) setIsAdminLoggedIn(info.isAdmin);
    });
    const unsubBrand = subscribeBrandAssetsChange(() => {
      void repoListBrandAssets()
        .then((list) => {
          if (active) setBrandAssets(list);
        })
        .catch(() => {});
    });
    const unsubLuts = subscribeCubeLutsChange(() => {
      void listCubeLutsFromDb()
        .then((list) => {
          if (active) setCustomDbLuts(list);
        })
        .catch(() => {});
    });
    const unsubTitles = subscribeTitleTemplates((list) => {
      if (active && list.length > 0) setTitleTemplates(list);
    });
    const unsubAccess = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active && cfg.rhythmProfiles && cfg.rhythmProfiles.length > 0) {
        setRhythmProfiles(cfg.rhythmProfiles);
      }
    });
    const unsubEditingProfiles = subscribeEditingProfilesChange(() => {
      void loadEditingProfilesWithMigration()
        .then((res) => {
          if (!active) return;
          if (res.profiles.length > 0) setEditingProfiles(res.profiles);
        })
        .catch(() => {});
    });

    const unsubUniversal = subscribeUniversalMotionRepo(() => {
      if (active) setUniversalRepoTick((t) => t + 1);
    });
    const unsubMotionTitle = subscribeMotionTitleRepository(() => {
      if (active) setUniversalRepoTick((t) => t + 1);
    });
    const unsubMotionStudio = subscribeMotionTemplates(() => {
      if (active) setUniversalRepoTick((t) => t + 1);
    });

    return () => {
      active = false;
      unsubSession();
      unsubBrand();
      unsubLuts();
      unsubTitles();
      unsubAccess();
      unsubEditingProfiles();
      unsubUniversal();
      unsubMotionTitle();
      unsubMotionStudio();
    };
  }, [project.aspectRatio]);

  // Auto-save snapshot of Super Editor config/plans/posts
  useEffect(() => {
    if (!snapshotHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void saveSuperWorkspaceSnapshotToDb({
        config,
        plans,
        postsByPlanId,
        updatedAt: Date.now(),
      }).catch(() => {});
    }, 350);
    return () => window.clearTimeout(timer);
  }, [config, plans, postsByPlanId]);

  const projectVideoAssets = useMemo(
    () => project.media.filter((m) => m.type === 'video'),
    [project.media]
  );

  const projectAudioAssets = useMemo(
    () => project.media.filter((m) => m.type === 'audio'),
    [project.media]
  );

  const mergedProbedDurations = useMemo(() => {
    const map: Record<string, number> = {};
    for (const b of brandAssets) {
      if (b.duration && !map[b.id]) map[b.id] = b.duration;
    }
    return map;
  }, [brandAssets]);

  const introPool = useMemo(
    () =>
      buildIntroOutroPoolOptions(
        'intro',
        brandAssets,
        introOutroPresets,
        sharedConfig,
        mergedProbedDurations,
        config.introSourceScope,
        []
      ),
    [
      brandAssets,
      introOutroPresets,
      sharedConfig,
      mergedProbedDurations,
      config.introSourceScope,
    ]
  );

  const outroPool = useMemo(
    () =>
      buildIntroOutroPoolOptions(
        'outro',
        brandAssets,
        introOutroPresets,
        sharedConfig,
        mergedProbedDurations,
        config.outroSourceScope,
        []
      ),
    [
      brandAssets,
      introOutroPresets,
      sharedConfig,
      mergedProbedDurations,
      config.outroSourceScope,
    ]
  );

  const musicPool = useMemo(
    () =>
      buildBatchMusicPoolOptions(
        projectAudioAssets,
        brandAssets,
        mergedProbedDurations,
        config.musicSourceScope,
        []
      ),
    [
      projectAudioAssets,
      brandAssets,
      mergedProbedDurations,
      config.musicSourceScope,
    ]
  );

  const overlayPool = useMemo(
    () =>
      buildBatchOverlayPoolOptions(
        [],
        brandAssets,
        mergedProbedDurations,
        config.overlaySourceScope,
        []
      ),
    [
      brandAssets,
      mergedProbedDurations,
      config.overlaySourceScope,
    ]
  );

  const lutPool = useMemo(
    () =>
      buildBatchLutPoolOptions(
        customDbLuts,
        localUploadedLuts,
        config.lutSourceScope,
        []
      ),
    [customDbLuts, localUploadedLuts, config.lutSourceScope]
  );

  const allAvailableLuts = useMemo(() => {
    const map = new Map<string, CubeLutAsset>();
    for (const b of getBuiltInLutAssets()) map.set(b.id, b);
    for (const c of customDbLuts) map.set(c.id, c);
    for (const l of localUploadedLuts) map.set(l.id, l);
    return Array.from(map.values());
  }, [customDbLuts, localUploadedLuts]);

  // Voice pool built strictly from existing audio/voice libraries
  const voicePool = useMemo<BatchMusicOption[]>(() => {
    const list: BatchMusicOption[] = [];
    const seen = new Set<string>();

    for (const ba of brandAssets) {
      if (ba.mediaType !== 'audio') continue;
      const choiceId = `voice_brand:${ba.id}`;
      if (seen.has(choiceId)) continue;
      seen.add(choiceId);
      const url = ba.objectUrl || (ba.blob ? URL.createObjectURL(ba.blob) : '');
      if (!url) continue;
      const ma: MediaAsset = {
        id: ba.id,
        name: ba.name,
        type: 'audio',
        mimeType: ba.mimeType || 'audio/mpeg',
        size: ba.size || 0,
        duration: ba.duration || 5,
        objectUrl: url,
        blob: ba.blob,
        createdAt: ba.createdAt || Date.now(),
        isBrandAsset: true,
      };
      list.push({
        choiceId,
        sourceType: 'brand_asset',
        label: ba.name,
        mediaAsset: ma,
      });
    }

    for (const a of projectAudioAssets) {
      const choiceId = `voice_proj:${a.id}`;
      if (seen.has(choiceId)) continue;
      seen.add(choiceId);
      list.push({
        choiceId,
        sourceType: 'project_media',
        label: a.name,
        mediaAsset: a,
      });
    }

    return list;
  }, [brandAssets, projectAudioAssets]);

  const effectiveMixer = useMemo(
    () => buildEffectiveMixerFromConfig(config),
    [config]
  );

  const universalMotionTemplates = useMemo(() => {
    try {
      return listAllUniversalTemplates(true);
    } catch {
      return [];
    }
  }, [universalRepoTick, activeTab]);

  // Keep attached universalTitleTemplate snapshot synchronized when templates are edited in kho
  useEffect(() => {
    setConfig((prev) => {
      const current = prev.universalTitleTemplate;
      if (!current) return prev;
      const fresh = universalMotionTemplates.find(
        (t) => t.metadata.id === current.metadata.id
      );
      if (!fresh) return prev;
      if (
        fresh.metadata.updatedAt === current.metadata.updatedAt &&
        fresh.metadata.name === current.metadata.name &&
        fresh.timing.totalDurationSec === current.timing.totalDurationSec
      ) {
        return prev;
      }
      return { ...prev, universalTitleTemplate: fresh };
    });
  }, [universalMotionTemplates]);

  const batchAllowedMotionTemplates = useMemo(
    () =>
      universalMotionTemplates.filter(
        (t) => t.batchGovernance?.allowInBatch !== false
      ),
    [universalMotionTemplates]
  );

  // Combined music+voice pool so BatchEditingRoomHost mediaById resolves both tracks cleanly
  const combinedMusicAndVoicePool = useMemo(
    () => [...musicPool, ...voicePool],
    [musicPool, voicePool]
  );

  const poolSummary = useMemo(() => summarizeSuperAssetPools(assets), [assets]);

  const handleSaveAsset = async (asset: SuperAssetRecord) => {
    await saveSuperAssetToDb(asset);
    setAssets((prev) => {
      const idx = prev.findIndex((a) => a.id === asset.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = asset;
        return next;
      }
      return [asset, ...prev];
    });
  };

  const handleDeleteAsset = async (assetId: string) => {
    await deleteSuperAssetFromDb(assetId);
    setAssets((prev) => prev.filter((a) => a.id !== assetId));
  };

  const buildEditingRoomSyncSig = useCallback(
    (
      targetCfg: SuperEditorBatchConfig,
      targetMixer: ReturnType<typeof buildEffectiveMixerFromConfig>
    ) =>
      JSON.stringify({
        videoCount: Math.max(1, Math.min(30, Math.round(targetCfg.videoCount || 5))),
        profileMode: targetCfg.profileMode,
        selectedEditingProfileIds: targetCfg.selectedEditingProfileIds ?? [],
        editingProfilePickMode: targetCfg.editingProfilePickMode ?? '',
        runtimeAspectRatioOverrides: targetCfg.runtimeAspectRatioOverrides ?? null,
        aspectRatio: targetCfg.aspectRatio,
        exportResolution: targetCfg.exportResolution,
        allocationPresetId: targetCfg.allocationPresetId,
        customWeights: targetCfg.customWeights,
        avoidDuplicateAcrossBatch: targetCfg.avoidDuplicateAcrossBatch,
        muteOriginalAudio: targetCfg.muteOriginalAudio,
        batchNamePrefix: targetCfg.batchNamePrefix,
        resourceMixer: targetMixer,
        mixerLockedAssignments: targetCfg.mixerLockedAssignments ?? null,
        mixerMultiAssignments: targetCfg.mixerMultiAssignments ?? null,
        mixerSeed,
        profiles: editingProfiles.map((p) => `${p.id}:${p.active ? 1 : 0}:${p.updatedAt}`),
        assets: assets.map((a) => `${a.id}:${a.group}:${a.duration}`),
        introPool: introPool.map((o) => o.choiceId),
        outroPool: outroPool.map((o) => o.choiceId),
        musicPool: musicPool.map((o) => o.choiceId),
        overlayPool: overlayPool.map((o) => o.choiceId),
        lutPool: lutPool.map((o) => o.choiceId),
        voicePool: voicePool.map((o) => o.choiceId),
        titleTemplates: titleTemplates.map((t) => `${t.id}:${t.updatedAt ?? 0}`),
        motionTemplates: batchAllowedMotionTemplates.map(
          (t) => `${t.metadata.id}:${t.metadata.updatedAt}`
        ),
      }),
    [
      assets,
      batchAllowedMotionTemplates,
      editingProfiles,
      introPool,
      lutPool,
      mixerSeed,
      musicPool,
      outroPool,
      overlayPool,
      titleTemplates,
      voicePool,
    ]
  );

  const editingRoomSyncSig = useMemo(
    () => buildEditingRoomSyncSig(config, effectiveMixer),
    [buildEditingRoomSyncSig, config, effectiveMixer]
  );
  const lastEditingRoomSyncSigRef = useRef<string | null>(null);

  // Keep plans synchronized with config.videoCount
  useEffect(() => {
    if (isHydrating || assets.length === 0) return;
    const targetCount = Math.max(1, Math.min(30, Math.round(config.videoCount || 5)));
    if (plans.length === targetCount) return;

    const res = buildSuperBatchCompositionPlans({
      assets,
      editingProfiles,
      rhythmProfiles,
      config: {
        ...config,
        resourceMixer: effectiveMixer,
      },
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      voicePool,
      titleTemplateIds: titleTemplates.map((t) => t.id),
      titleTemplateNamesById: Object.fromEntries(titleTemplates.map((t) => [t.id, t.name])),
      motionTitleTemplateIds: batchAllowedMotionTemplates.map((t) => t.metadata.id),
      motionTitleNamesById: Object.fromEntries(
        batchAllowedMotionTemplates.map((t) => [t.metadata.id, t.metadata.name])
      ),
      planSeed: mixerSeed,
      overrideCount: targetCount,
    });
    if (res.plans.length > 0) {
      setPlans(res.plans);
    }
  }, [
    activeTab,
    assets,
    config,
    editingProfiles,
    effectiveMixer,
    introPool,
    isHydrating,
    lutPool,
    mixerSeed,
    musicPool,
    outroPool,
    overlayPool,
    plans.length,
    rhythmProfiles,
    titleTemplates,
    universalMotionTemplates,
    voicePool,
  ]);

  // Auto-sync Editing Room seed whenever user opens Tab 4 after changing videoCount, profile, or mixer settings
  useEffect(() => {
    if (isHydrating || activeTab !== 'editing_room' || assets.length === 0) return;
    if (batchRoomSeed && lastEditingRoomSyncSigRef.current === editingRoomSyncSig) return;

    const targetCount = Math.max(1, Math.min(30, Math.round(config.videoCount || 5)));
    const res = buildSuperBatchCompositionPlans({
      assets,
      editingProfiles,
      rhythmProfiles,
      config: {
        ...config,
        resourceMixer: effectiveMixer,
      },
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      voicePool,
      titleTemplateIds: titleTemplates.map((t) => t.id),
      titleTemplateNamesById: Object.fromEntries(titleTemplates.map((t) => [t.id, t.name])),
      motionTitleTemplateIds: batchAllowedMotionTemplates.map((t) => t.metadata.id),
      motionTitleNamesById: Object.fromEntries(
        batchAllowedMotionTemplates.map((t) => [t.metadata.id, t.metadata.name])
      ),
      planSeed: mixerSeed,
      overrideCount: targetCount,
    });
    if (res.plans.length === 0) return;
    const targetPlans = res.plans;
    setPlans(targetPlans);

    const batchVideos = convertSuperPlansToBatchVideoItems({
      plans: targetPlans,
      config: {
        ...config,
        resourceMixer: effectiveMixer,
      },
      assets,
      introPool,
      outroPool,
      musicPool: combinedMusicAndVoicePool,
      overlayPool,
      lutPool,
      titleTemplates,
    });
    const extraSeedMedia: MediaAsset[] = [
      ...assets.map(superAssetToMediaAsset),
      ...voicePool.map((v) => v.mediaAsset),
      ...overlayPool.map((o) => o.mediaAsset),
    ];

    lastEditingRoomSyncSigRef.current = editingRoomSyncSig;
    setBatchRoomSeed({
      nonce: Date.now(),
      roomName: config.batchNamePrefix || 'SuperBatch',
      videos: batchVideos,
      defaultAspectRatio: targetPlans[0]?.aspectRatio || config.aspectRatio,
      defaultResolution: config.exportResolution,
      extraMedia: extraSeedMedia,
    });
  }, [
    activeTab,
    assets,
    batchAllowedMotionTemplates,
    batchRoomSeed,
    combinedMusicAndVoicePool,
    config,
    editingProfiles,
    editingRoomSyncSig,
    effectiveMixer,
    introPool,
    isHydrating,
    lutPool,
    mixerSeed,
    musicPool,
    outroPool,
    overlayPool,
    rhythmProfiles,
    titleTemplates,
    voicePool,
  ]);

  // Build batch plans & enter Phòng Biên Tập Batch directly
  const seedBatchIntoEditingRoom = (
    targetConfig: SuperEditorBatchConfig,
    seedToUse: number,
    options?: { openSummaryModal?: boolean; notifyText?: string }
  ) => {
    if (assets.length === 0) {
      onNotify?.('Kho Video 4 nhóm đang trống. Hãy thêm video ở Bước 1 trước.');
      return;
    }

    const nextEffectiveMixer = buildEffectiveMixerFromConfig(targetConfig);
    const targetCount = Math.max(1, Math.min(30, Math.round(targetConfig.videoCount || 5)));
    const res = buildSuperBatchCompositionPlans({
      assets,
      editingProfiles,
      rhythmProfiles,
      config: {
        ...targetConfig,
        resourceMixer: nextEffectiveMixer,
      },
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      voicePool,
      titleTemplateIds: titleTemplates.map((t) => t.id),
      titleTemplateNamesById: Object.fromEntries(titleTemplates.map((t) => [t.id, t.name])),
      motionTitleTemplateIds: batchAllowedMotionTemplates.map((t) => t.metadata.id),
      motionTitleNamesById: Object.fromEntries(
        batchAllowedMotionTemplates.map((t) => [t.metadata.id, t.metadata.name])
      ),
      planSeed: seedToUse,
      overrideCount: targetCount,
    });

    if (res.plans.length === 0) {
      onNotify?.(res.errors[0] || 'Chưa dựng được danh sách video.');
      return;
    }

    const updatedConfig: SuperEditorBatchConfig = {
      ...targetConfig,
      resourceMixer: nextEffectiveMixer,
      mixerConfirmedAt: Date.now(),
    };

    setConfig(updatedConfig);
    setPlans(res.plans);

    const batchVideos = convertSuperPlansToBatchVideoItems({
      plans: res.plans,
      config: updatedConfig,
      assets,
      introPool,
      outroPool,
      musicPool: combinedMusicAndVoicePool,
      overlayPool,
      lutPool,
      titleTemplates,
    });

    const extraSeedMedia: MediaAsset[] = [
      ...assets.map(superAssetToMediaAsset),
      ...voicePool.map((v) => v.mediaAsset),
      ...overlayPool.map((o) => o.mediaAsset),
    ];

    lastEditingRoomSyncSigRef.current = buildEditingRoomSyncSig(
      updatedConfig,
      nextEffectiveMixer
    );

    setBatchRoomSeed({
      nonce: Date.now(),
      roomName: updatedConfig.batchNamePrefix || 'SuperBatch',
      videos: batchVideos,
      defaultAspectRatio: res.plans[0]?.aspectRatio || updatedConfig.aspectRatio,
      defaultResolution: updatedConfig.exportResolution,
      extraMedia: extraSeedMedia,
    });
    setActiveTab('editing_room');
    if (options?.openSummaryModal) {
      setConfirmSummaryVideos(batchVideos);
    }
    if (options?.notifyText) {
      onNotify?.(options.notifyText);
    }
  };

  // Adapter BatchRhythmConfig for BatchEditingRoomHost inside Editing Room tab
  const editingRoomConfigAdapter = useMemo<BatchRhythmConfig>(
    () => ({
      videoCount: Math.max(1, Math.min(30, Math.round(config.videoCount || 5))),
      aspectRatio: config.aspectRatio,
      exportResolution: config.exportResolution,
      profileMode: config.profileMode,
      selectedProfileIds: config.selectedProfileIds,
      prefer25to45Profiles: config.prefer25to45Profiles,
      customRhythmProfiles: config.customRhythmProfiles,
      selectedSourceIds: assets.map((a) => a.id),
      muteOriginalAudio: config.muteOriginalAudio,
      smartOrder: config.avoidDuplicateAcrossBatch,
      introMode: config.introMode,
      introChoiceId: config.introChoiceId,
      introSourceScope: config.introSourceScope,
      introDriveFolderId: config.introDriveFolderId,
      introDriveFolderName: config.introDriveFolderName,
      introOverridesByIndex: config.introOverridesByIndex ?? {},
      outroMode: config.outroMode,
      outroChoiceId: config.outroChoiceId,
      outroSourceScope: config.outroSourceScope,
      outroDriveFolderId: config.outroDriveFolderId,
      outroDriveFolderName: config.outroDriveFolderName,
      outroOverridesByIndex: config.outroOverridesByIndex ?? {},
      musicMode: config.musicMode,
      musicChoiceId: config.musicChoiceId,
      musicSourceScope: config.musicSourceScope,
      musicDriveFolderId: config.musicDriveFolderId,
      musicDriveFolderName: config.musicDriveFolderName,
      musicTimelineMode: config.musicTimelineMode,
      musicCustomStartAnchor: config.musicCustomStartAnchor,
      musicStartSec: config.musicStartSec,
      musicEndMode: config.musicEndMode,
      musicEndSec: config.musicEndSec,
      musicFadeInSec: config.musicFadeInSec,
      musicFadeOutSec: config.musicFadeOutSec,
      musicVolume: config.musicVolume,
      autoSmartTrimMusic: config.autoSmartTrimMusic,
      musicOverridesByIndex: config.musicOverridesByIndex ?? {},
      titleEnabled: config.titleEnabled,
      titleMode: config.titleMode,
      titleTemplateId: config.titleTemplateId,
      titleRandomTemplateIds: config.titleRandomTemplateIds,
      titleLine1: config.titleLine1,
      titleLine2: config.titleLine2,
      titleContentBank: config.titleContentBank,
      titleOverridesByIndex: config.titleOverridesByIndex ?? {},
      titleStartMode: config.titleStartMode,
      titleOffsetSec: config.titleOffsetSec,
      titleDurationSec: config.titleDurationSec,
      titleX: config.titleX,
      titleY: config.titleY,
      titleMaxWidthPercent: config.titleMaxWidthPercent,
      titleAnimationPreset: config.titleAnimationPreset,
      overlayEnabled: config.overlayEnabled,
      overlayMode: config.overlayMode,
      overlaySourceScope: config.overlaySourceScope,
      overlayDriveFolderId: config.overlayDriveFolderId,
      overlayDriveFolderName: config.overlayDriveFolderName,
      overlayChoiceId: config.overlayChoiceId,
      overlayRandomChoiceIds: config.overlayRandomChoiceIds,
      overlayTimingMode: config.overlayTimingMode,
      overlayOffsetSec: config.overlayOffsetSec,
      overlayEndMode: config.overlayEndMode,
      overlayDurationSec: config.overlayDurationSec,
      overlayX: config.overlayX,
      overlayY: config.overlayY,
      overlayScale: config.overlayScale,
      overlayOpacity: config.overlayOpacity,
      overlayBlendMode: config.overlayBlendMode,
      overlayRotation: config.overlayRotation,
      overlayFadeIn: 0.2,
      overlayFadeOut: 0.2,
      overlayOverridesByIndex: config.overlayOverridesByIndex ?? {},
      lutEnabled: config.lutEnabled,
      lutMode: config.lutMode,
      lutSourceScope: config.lutSourceScope,
      lutDriveFolderId: config.lutDriveFolderId,
      lutDriveFolderName: config.lutDriveFolderName,
      lutChoiceId: config.lutChoiceId,
      lutRandomChoiceIds: config.lutRandomChoiceIds,
      lutIntensity: config.lutIntensity,
      lutApplyScope: config.lutApplyScope,
      lutStartSec: config.lutStartSec,
      lutEndMode: config.lutEndMode,
      lutEndSec: config.lutEndSec,
      lutAdjustments: config.lutAdjustments,
      lutOverridesByIndex: config.lutOverridesByIndex ?? {},
      transitionSettings: config.transitionSettings,
      transitionCustomizedInSession: config.transitionCustomizedInSession,
      autoDownloadEach: Boolean(config.autoDownloadEach),
      batchNamePrefix: config.batchNamePrefix,
      videoMetaOverridesByIndex: config.videoMetaOverridesByIndex,
    }),
    [assets, config, plans.length]
  );

  const superSourceMediaAssets = useMemo(
    () => [
      ...assets.map(superAssetToMediaAsset),
      ...projectVideoAssets.filter((pv) => !assets.some((a) => a.id === pv.id)),
    ],
    [assets, projectVideoAssets]
  );

  const superVideoAnalysesMap = useMemo(() => {
    const map: Record<string, SourceVideoAnalysis> = {};
    for (const a of assets) {
      if (a.analysis) {
        map[a.id] = a.analysis;
      }
    }
    return map;
  }, [assets]);

  const ensureSuperVideosAnalyzed = useCallback(async () => {
    const missing = assets.filter((a) => !a.analysis);
    if (missing.length === 0) return superVideoAnalysesMap;
    try {
      const analyzed = await analyzeVideoAssetsBatch(
        missing.map(superAssetToMediaAsset)
      );
      setAssets((prev) =>
        prev.map((a) => (analyzed[a.id] ? { ...a, analysis: analyzed[a.id] } : a))
      );
      return { ...superVideoAnalysesMap, ...analyzed };
    } catch {
      return superVideoAnalysesMap;
    }
  }, [assets, superVideoAnalysesMap]);

  const fallbackImportMedia = useCallback(
    async (files: FileList | File[]) => {
      if (onImportMediaAssets) {
        return onImportMediaAssets(files);
      }
      const list: MediaAsset[] = [];
      for (const f of Array.from(files)) {
        try {
          list.push(await createMediaAssetFromFile(f, true));
        } catch {
          // ignore
        }
      }
      return list;
    },
    [onImportMediaAssets]
  );

  const TABS: Array<{
    id: SuperEditorSectionTab;
    label: string;
    meta: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'assets',
      label: '1. Kho Video 4 Nhóm',
      meta: `${assets.length}`,
      icon: <Film className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'editing_room',
      label: '2. Phòng Biên Tập Batch',
      meta: `${batchRoomSeed?.videos.length || plans.length || config.videoCount}v`,
      icon: <Tv className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'auto_beat',
      label: '3. Auto Beat',
      meta: 'Beat',
      icon: <Activity className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'export',
      label: '4. Xuất Content AI',
      meta: `${plans.length || config.videoCount}v`,
      icon: <Download className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'tts',
      label: '5. Tạo giọng đọc',
      meta: 'TTS',
      icon: <Mic className="w-3.5 h-3.5 shrink-0" />,
    },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Sub-Header & 5-Step Unified Navigation */}
      <div className="px-3 sm:px-4 py-1.5 bg-[#101218] border-b border-white/[0.08] shrink-0 flex flex-col xl:flex-row xl:items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              title={`Quay lại ${backLabel || 'trước'}`}
              className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>{backLabel || 'Quay lại'}</span>
            </button>
          )}
          <div className="w-7 h-7 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/40 text-[#E4B872] flex items-center justify-center shrink-0">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#F5F5F7] truncate">
              Pro Cut · Video Batch Studio
            </div>
            <div className="text-[10.5px] text-[#9CA3AF] font-mono-tabular truncate">
              BR {poolSummary.byGroup.brand.count} · B-ROLL {poolSummary.byGroup.broll.count} ·
              PD {poolSummary.byGroup.product.count} · PR {poolSummary.byGroup.production.count}
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Quy trình Super Editor"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar"
        >
          {TABS.map((t) => {
            const active = activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(t.id)}
                className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'bg-[#151821] border-white/[0.08] text-[#D1D5DB] hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                <span
                  className={`font-mono-tabular text-[10px] ${
                    active ? 'text-[#0B0C0E]/80' : 'text-[#9CA3AF]'
                  }`}
                >
                  {t.meta}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Main Content */}
      {isHydrating ? (
        <div className="flex-1 min-h-0 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
          <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
          <span>Đang nạp kho 4 nhóm, Profile dựng video &amp; tài nguyên Batch...</span>
        </div>
      ) : activeTab === 'editing_room' ? (
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <BatchEditingRoomHost
            project={project}
            config={editingRoomConfigAdapter}
            batchPlan={[]}
            feasibility={{
              feasible: superSourceMediaAssets.length > 0,
              usableVideoCount: superSourceMediaAssets.length,
              errors: [],
            }}
            sourceVideoAssets={superSourceMediaAssets}
            audioAssets={combinedMusicAndVoicePool.map((m) => m.mediaAsset)}
            videoAnalyses={superVideoAnalysesMap}
            ensureSelectedVideosAnalyzed={ensureSuperVideosAnalyzed}
            onImportMediaAssets={fallbackImportMedia}
            introPool={introPool}
            outroPool={outroPool}
            musicPool={combinedMusicAndVoicePool}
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
            proCutPanelNode={
              <div className="text-xs text-zinc-400 p-3">
                Hãy dùng bước <strong className="text-[#E4B872]">1. Kho Video 4 Nhóm</strong> và bấm Next để sinh lại danh sách Batch.
              </div>
            }
            onShuffleProCutPlan={() => {
              const nextSeed = mixerSeed + 1;
              setMixerSeed(nextSeed);
              seedBatchIntoEditingRoom(config, nextSeed, {
                notifyText: 'Đã xáo trộn lại danh sách cảnh & tài nguyên cho Batch.',
              });
            }}
            externalBatchSeed={batchRoomSeed}
            hideProCutDrawerButton
            onBack={() => setActiveTab('assets')}
            backLabel="Về Kho Video 4 Nhóm"
            onNotify={onNotify}
          />
        </main>
      ) : activeTab === 'auto_beat' ? (
        <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <MusicSyncWorkspace
            project={project}
            onImportMediaAssets={fallbackImportMedia}
            onRemoveMediaAsset={onRemoveMediaAsset}
            onApplySequence={(sequence, compiled, extraAssets) => {
              if (onApplyMusicSyncSequence) {
                onApplyMusicSyncSequence(sequence, compiled, extraAssets);
                return;
              }
              if (onOpenProjectInTimeline) {
                onOpenProjectInTimeline({
                  ...project,
                  aspectRatio: sequence.aspectRatio,
                  clips: compiled.clips,
                  media: [...project.media, ...extraAssets],
                });
              }
            }}
            onExportPreview={onExportCompiledProject}
            onOpenProjectInTimeline={onOpenProjectInTimeline}
            onBackToEditor={() => setActiveTab('assets')}
            backLabel="Về Kho Video"
            initialProCutMode="auto_beat"
            hideBatchModeSwitcher
            onNotify={onNotify}
          />
        </main>
      ) : (
        <main className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-6">
          <div className="max-w-7xl mx-auto">
            {activeTab === 'assets' ? (
              <SuperAssetLibraryPanel
                assets={assets}
                projectVideoAssets={projectVideoAssets}
                onSaveAsset={handleSaveAsset}
                onDeleteAsset={handleDeleteAsset}
                onOpenQuickSetup={() => setIsQuickSetupOpen(true)}
                onNotify={onNotify}
              />
            ) : activeTab === 'export' ? (
              <SuperExportContentPanel
                config={config}
                onChangeConfig={setConfig}
                plans={plans}
                assets={assets}
                brandVoice={brandVoice}
                postsByPlanId={postsByPlanId}
                onChangePostsByPlanId={setPostsByPlanId}
                introPool={introPool}
                outroPool={outroPool}
                musicPool={musicPool}
                overlayPool={overlayPool}
                lutPool={lutPool}
                sharedConfig={sharedConfig}
                brandLogos={brandLogos}
                titleTemplates={titleTemplates}
                musicAnalysisCache={musicAnalysisCacheRef.current}
                onOpenTtsWithText={(payload) => {
                  setTtsPrefillSource({
                    ...payload,
                    requestedAt: Date.now(),
                  });
                  setActiveTab('tts');
                }}
                onNotify={onNotify}
              />
            ) : (
              <SuperTtsWorkspacePanel
                projectId={project.id || 'default_super_project'}
                projectName={project.name || config.batchNamePrefix || 'Super Editor'}
                brandName={brandVoice.brandName || 'Thiện Linh Plywood'}
                plans={plans}
                postsByPlanId={postsByPlanId}
                prefillSource={ttsPrefillSource}
                onNotify={onNotify}
              />
            )}
          </div>
        </main>
      )}

      <ProCutQuickSetupModal
        isOpen={isQuickSetupOpen}
        config={config}
        assets={assets}
        editingProfiles={editingProfiles}
        onClose={() => setIsQuickSetupOpen(false)}
        onConfirm={(payload: QuickSetupConfirmPayload) => {
          const nextSeed = mixerSeed + 1;
          setMixerSeed(nextSeed);
          const nextConfig: SuperEditorBatchConfig = {
            ...config,
            videoCount: payload.videoCount,
            profileMode: payload.profileMode,
            editingProfilePickMode: payload.editingProfilePickMode,
            selectedEditingProfileIds: payload.selectedEditingProfileIds,
            runtimeAspectRatioOverrides: payload.runtimeAspectRatioOverrides,
            aspectRatio: payload.aspectRatio,
          };
          setIsQuickSetupOpen(false);
          const enabledRatiosText = (['9:16', '16:9', '4:5'] as const)
            .filter((r) => payload.runtimeAspectRatioOverrides[r])
            .join(', ');
          const pickLabel =
            payload.editingProfilePickMode === 'random_all'
              ? 'Ngẫu nhiên không lặp lại'
              : payload.editingProfilePickMode === 'random_selected'
              ? `Ngẫu nhiên (${payload.selectedEditingProfileIds.length} Profile)`
              : `Xoay vòng (${payload.selectedEditingProfileIds.length} Profile)`;
          seedBatchIntoEditingRoom(nextConfig, nextSeed, {
            openSummaryModal: true,
            notifyText: `Đã dựng ${payload.videoCount} video · ${pickLabel} · Tỷ lệ ${enabledRatiosText || payload.aspectRatio} và chuyển sang Phòng Biên Tập Batch.`,
          });
        }}
      />
      <BatchConfirmSummaryModal
        open={Boolean(confirmSummaryVideos)}
        videos={confirmSummaryVideos ?? []}
        onClose={() => setConfirmSummaryVideos(null)}
      />
    </div>
  );
};
