import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  Copy,
  Download,
  FilePlus2,
  FolderInput,
  FolderOpen,
  Home,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  Redo2,
  Rocket,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../audio-engine/AudioPlaybackEngine';
import { DEFAULT_BRAND_KIT } from '../brand-kit/brandKitDefaults';
import {
  DriveSyncProgressEvent,
  PublicDriveSyncResult,
  getPublicDriveServerStatus,
} from '../cloud-sync/googleDriveSync';
import { createBuiltInWarmWoodLut } from '../color-engine/cubeLutParser';
import { EditorWorkspace } from '../components/EditorWorkspace';
import { ExportModal } from '../export/ExportModal';
import { createEmptyProject, useProjectStore } from '../hooks/useProjectStore';
import { MusicSyncWorkspace } from '../music-sync/MusicSyncWorkspace';
import { EditingStyle, GeneratedMusicSyncSequence } from '../music-sync/types';
import { PreviewCanvas } from '../preview/PreviewCanvas';
import {
  listBrandLogosFromDb,
  loadBrandKitFromDb,
  loadSharedIntroOutroFromDb,
  saveBrandKitToDb,
  subscribeBrandAssetsChange,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import { ExportResolutionPreset } from '../render-engine/types';
import { BUILT_IN_TEMPLATES } from '../template-studio/builtInTemplates';
import { ALL_CINEMATIC_SCRIPTS } from '../template-studio/scripts/scriptLibrary';
import { syncTemplateMetadataWithComponents } from '../template-studio/rhythmEngine';
import { DEFAULT_SHARED_INTRO_OUTRO } from '../template-studio/sharedIntroOutroDefaults';
import { savePersistedAdminTemplateId } from '../template-studio/templateDraftPersistence';
import {
  brandAssetToMediaAsset,
  buildTemplateFromProject,
  createInitialTemplateDraft,
  generateThumbnailFromProject,
  instantiateProjectFromTemplate,
} from '../template-studio/templateEngine';
import {
  authenticateAdminPin,
  changeAdminPin,
  getCurrentStudioSession,
  initializeAuthSession,
  lockAdminSession,
  subscribeStudioSession,
  repoDeleteBrandAsset,
  repoDeleteCubeLut,
  repoDeleteIntroOutroPreset,
  repoDeleteTemplate,
  repoDeleteTitleTemplate,
  repoGetTitleTemplateAccessConfig,
  repoListAllTemplatesForAdmin,
  repoListBrandAssetFolders,
  repoListBrandAssets,
  repoListCubeLuts,
  repoListIntroOutroPresets,
  repoListTemplateVersions,
  repoListTitleTemplates,
  repoLoadExportScreenConfig,
  repoLoadGoogleDriveConfig,
  repoLoadStartupSplashConfig,
  repoLoadAppThemeConfig,
  repoRestoreTemplateVersion,
  repoSaveAppThemeConfig,
  repoSaveBrandAsset,
  repoSaveBrandAssetFolders,
  repoSaveCubeLut,
  repoSaveExportScreenConfig,
  repoSaveGoogleDriveConfig,
  repoSaveIntroOutroPreset,
  repoSaveStartupSplashConfig,
  repoSaveTemplate,
  repoSaveTitleTemplate,
  repoSetTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import { AppThemeConfig, DEFAULT_APP_THEME_CONFIG } from '../theme-system/appThemeConfig';
import { validateTemplateForPublish } from '../template-studio/templateValidator';
import {
  AudioClip,
  BrandKitConfig,
  MediaAsset,
  ProjectState,
  TextClip,
  TimelineClip,
} from '../types/studio';
import {
  BrandAssetFolder,
  BrandAssetItem,
  BrandLogoAsset,
  ClipPermissionLevel,
  CubeLutAsset,
  DEFAULT_BRAND_ASSET_FOLDERS,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_EXPORT_SCREEN_CONFIG,
  DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
  DEFAULT_PUBLISHING_CONFIG,
  DEFAULT_RHYTHM_CONFIG,
  DEFAULT_RHYTHM_PROFILES,
  DEFAULT_STARTUP_SPLASH_CONFIG,
  DEFAULT_TEMPLATE_TRACKS,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  ExportScreenConfig,
  GoogleDriveSyncConfig,
  IntroOutroPreset,
  SharedIntroOutroConfig,
  StartupSplashConfig,
  TEMPLATE_CATEGORIES,
  TemplateCategory,
  TemplateComponent,
  TemplateVersionSnapshot,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
  resolveBrandAssetFolderId,
} from '../types/template';
import {
  registerBrandFontAssetsBatch,
  unregisterBrandFontAsset,
} from '../utils/brandFontRegistry';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { generateId, getResolutionForAspectRatio, roundTime } from '../utils/timecode';
import { AssetsHubTab, AssetsHubWorkspace } from './AssetsHubWorkspace';
import { CloudStoragePanel } from './CloudStoragePanel';
import { IntroOutroBuilderModal } from './IntroOutroBuilderModal';
import { SettingHubTab, SettingHubWorkspace } from './SettingHubWorkspace';
import { BulkTemplateLockAction } from './TemplateLockQuickMenu';
import { TemplateValidationVersionDrawer } from './TemplateValidationVersionDrawer';
import { TitleDesignPanel } from './TitleDesignPanel';
import { syncCustomTitleAnimations } from '../utils/titleAnimationEngine';
import { findProjectClipIdForComponent, syncProjectToTemplate } from './adminTemplateBridge';
import { AdminVoiceLibraryPanel } from '../voice-tts/AdminVoiceLibraryPanel';
import { AdminMotionManagerPanel } from '../motion-studio/admin/AdminMotionManagerPanel';
import { MotionTitleAdminDesigner } from '../motion-title-studio/admin/MotionTitleAdminDesigner';

interface AdminControlCenterProps {
  currentProject: ProjectState;
  brandKit?: BrandKitConfig;
  onUpdateBrandKit?: (next: BrandKitConfig) => void;
  onSwitchToTemplates: () => void;
  onBack?: () => void;
  backLabel?: string;
  onRequestLogin?: () => void;
}

type AdminSideTab =
  | 'inspector'
  | 'title'
  | 'assets'
  | 'motion_assets'
  | 'motion_studio'
  | 'motion_title'
  | 'voice_library'
  | 'cloud'
  | 'setting'
  | 'publish';

function createEmptyAuthoringTemplate(): VideoTemplateDefinition {
  const now = Date.now();
  const id = generateId('tpl_adm');
  return normalizeTemplateDefinition({
    id,
    templateCode: `TL-${Math.floor(1000 + Math.random() * 9000)}`,
    name: 'Mẫu Truyền thông Mới',
    category: 'corporate',
    description: 'Template dựng sẵn chuẩn nhận diện Thiện Linh Plywood.',
    aspectRatio: '16:9',
    fps: 30,
    resolution: { width: 1920, height: 1080 },
    totalDuration: 3,
    thumbnailDataUrl: '',
    isBuiltIn: false,
    status: 'draft',
    version: 1,
    createdAt: now,
    updatedAt: now,
    logoEnabled: false,
    watermark: {
      enabled: false,
      x: 86,
      y: 11,
      scale: 18,
      opacity: 0.92,
    },
    introOutro: {
      useSharedIntro: false,
      useSharedOutro: false,
    },
    tracks: DEFAULT_TEMPLATE_TRACKS.map((t) => ({ ...t })),
    rhythmConfig: { ...DEFAULT_RHYTHM_CONFIG },
    globalColor: {
      adjustments: { ...DEFAULT_COLOR_ADJUSTMENTS },
    },
    publishing: { ...DEFAULT_PUBLISHING_CONFIG },
    components: [],
  });
}

function createBlankAuthoringTemplate(): VideoTemplateDefinition {
  const now = Date.now();
  const id = generateId('tpl_adm');
  return normalizeTemplateDefinition({
    id,
    templateCode: `TL-${Math.floor(1000 + Math.random() * 9000)}`,
    name: 'Mẫu Truyền thông Mới',
    category: 'corporate',
    description: 'Template dựng sẵn chuẩn nhận diện Thiện Linh Plywood.',
    aspectRatio: '16:9',
    fps: 30,
    resolution: { width: 1920, height: 1080 },
    totalDuration: 18,
    thumbnailDataUrl: '',
    isBuiltIn: false,
    status: 'draft',
    version: 1,
    createdAt: now,
    updatedAt: now,
    logoEnabled: true,
    watermark: {
      enabled: true,
      x: 86,
      y: 11,
      scale: 18,
      opacity: 0.92,
    },
    introOutro: {
      useSharedIntro: true,
      useSharedOutro: true,
    },
    tracks: DEFAULT_TEMPLATE_TRACKS.map((t) => ({ ...t })),
    rhythmConfig: { ...DEFAULT_RHYTHM_CONFIG },
    globalColor: {
      adjustments: { ...DEFAULT_COLOR_ADJUSTMENTS },
    },
    publishing: { ...DEFAULT_PUBLISHING_CONFIG },
    components: [
      {
        id: generateId('intro'),
        kind: 'intro',
        name: 'Intro Thiện Linh',
        startTime: 0,
        duration: 3.5,
        trackId: 'track_video',
        layerOrder: 1,
        transitionIn: 'fade',
        transitionDuration: 0.5,
        fadeIn: 0.3,
        fadeOut: 0.3,
        locked: true,
        replaceable: false,
        permission: 'locked',
        backgroundColor: '#0E1014',
      },
      {
        id: generateId('slot'),
        kind: 'video_slot',
        name: 'Cảnh 1: Toàn cảnh nhà máy / Sản phẩm',
        slotOrder: 1,
        slotHint: 'Kéo thả video hoặc ảnh chất lượng cao',
        startTime: 3.5,
        duration: 5,
        trackId: 'track_video',
        layerOrder: 1,
        transitionIn: 'dissolve',
        transitionDuration: 0.4,
        fadeIn: 0,
        fadeOut: 0,
        locked: false,
        replaceable: true,
        permission: 'replaceable',
        fit: 'cover',
      },
      {
        id: generateId('slot'),
        kind: 'video_slot',
        name: 'Cảnh 2: Cận cảnh chi tiết gỗ ván ép',
        slotOrder: 2,
        slotHint: 'Video quay gần bề mặt hoặc quy trình ép',
        startTime: 8.5,
        duration: 5,
        trackId: 'track_video',
        layerOrder: 1,
        transitionIn: 'wipe_left',
        transitionDuration: 0.45,
        fadeIn: 0,
        fadeOut: 0,
        locked: false,
        replaceable: true,
        permission: 'replaceable',
        fit: 'cover',
      },
      {
        id: generateId('txt'),
        kind: 'text',
        name: 'Tiêu đề chính',
        startTime: 4,
        duration: 4.5,
        trackId: 'track_text',
        layerOrder: 3,
        transitionIn: 'fade',
        transitionDuration: 0.3,
        fadeIn: 0,
        fadeOut: 0.3,
        locked: false,
        replaceable: true,
        permission: 'editable',
        editableRules: { allowTextEdit: true, maxTextLength: 64 },
        textConfig: {
          text: 'VÁN ÉP CÔNG NGHIỆP THIỆN LINH',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 42,
          fontWeight: '700',
          color: '#F5F5F7',
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0,
          textAlign: 'center',
          x: 50,
          y: 82,
          maxWidthPercent: 86,
          opacity: 1,
        },
      },
      {
        id: generateId('ov_logo'),
        kind: 'overlay',
        name: 'Logo Góc Thương Hiệu',
        startTime: 3.5,
        duration: 10,
        trackId: 'track_overlay',
        layerOrder: 2,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: 0.3,
        fadeOut: 0.3,
        locked: true,
        replaceable: false,
        permission: 'locked',
        overlayConfig: {
          isBrandLogo: true,
          x: 86,
          y: 11,
          scale: 18,
          opacity: 0.92,
        },
      },
      {
        id: generateId('aud'),
        kind: 'audio',
        name: 'Nhạc nền Thương hiệu',
        startTime: 0,
        duration: 18,
        trackId: 'track_audio',
        layerOrder: 0,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: 0.8,
        fadeOut: 1.2,
        locked: true,
        replaceable: false,
        permission: 'editable',
        editableRules: { allowAudioVolume: true },
        audioConfig: {
          useAmbientPreset: true,
          volume: 0.45,
          gain: 1,
          muted: false,
          loop: true,
          duckingEnabled: true,
          duckingAmount: 0.5,
          audioRole: 'bgm',
        },
      },
      {
        id: generateId('outro'),
        kind: 'outro',
        name: 'Outro Liên Hệ Thiện Linh',
        startTime: 13.5,
        duration: 4.5,
        trackId: 'track_video',
        layerOrder: 1,
        transitionIn: 'dissolve',
        transitionDuration: 0.5,
        fadeIn: 0.3,
        fadeOut: 0.4,
        locked: true,
        replaceable: false,
        permission: 'locked',
        backgroundColor: '#0E1014',
      },
    ],
  });
}


export const AdminControlCenter: React.FC<AdminControlCenterProps> = ({
  currentProject,
  brandKit: brandKitProp,
  onUpdateBrandKit: onUpdateBrandKitProp,
  onSwitchToTemplates,
  onBack,
  backLabel,
  onRequestLogin,
}) => {
  const [authChecked, setAuthChecked] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [operatorName, setOperatorName] = useState('Quản trị viên Thiện Linh');
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [showChangePin, setShowChangePin] = useState(false);
  const [curPin, setCurPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinChangeMsg, setPinChangeMsg] = useState<string | null>(null);

  const [internalBrandKit, setInternalBrandKit] = useState<BrandKitConfig>(DEFAULT_BRAND_KIT);
  useEffect(() => {
    if (brandKitProp) return;
    let active = true;
    loadBrandKitFromDb()
      .then((saved) => {
        if (active && saved) setInternalBrandKit(saved);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [brandKitProp]);
  const activeBrandKit = brandKitProp ?? internalBrandKit;
  const handleBrandKitChange = useCallback(
    (next: BrandKitConfig) => {
      if (onUpdateBrandKitProp) {
        onUpdateBrandKitProp(next);
      } else {
        setInternalBrandKit(next);
        void saveBrandKitToDb(next).catch(() => {});
      }
    },
    [onUpdateBrandKitProp]
  );

  const adminEditorStore = useProjectStore({ disableAutoSave: true });
  const adminEditorStoreRef = useRef(adminEditorStore);
  adminEditorStoreRef.current = adminEditorStore;
  const skipNextProjectSyncRef = useRef<boolean>(false);
  const hasMountedEditorSyncRef = useRef<boolean>(false);

  const [isAdminExportOpen, setIsAdminExportOpen] = useState(false);
  const [adminExportProjectOverride, setAdminExportProjectOverride] = useState<ProjectState | null>(null);
  const [adminExportResolutionOverride, setAdminExportResolutionOverride] =
    useState<ExportResolutionPreset | null>(null);
  const [isAdminMusicSyncOpen, setIsAdminMusicSyncOpen] = useState(false);

  const [customTemplates, setCustomTemplates] = useState<VideoTemplateDefinition[]>([]);
  const [workingTemplate, setWorkingTemplate] = useState<VideoTemplateDefinition>(() =>
    createEmptyAuthoringTemplate()
  );
  const workingTemplateRef = useRef<VideoTemplateDefinition>(workingTemplate);
  workingTemplateRef.current = workingTemplate;
  const [hasActiveSessionTemplate, setHasActiveSessionTemplate] = useState(false);
  const hasActiveSessionTemplateRef = useRef<boolean>(false);
  hasActiveSessionTemplateRef.current = hasActiveSessionTemplate;
  const [openTemplateModalOpen, setOpenTemplateModalOpen] = useState(false);
  const [openTemplateQuery, setOpenTemplateQuery] = useState('');
  const [openTemplateSource, setOpenTemplateSource] = useState<
    'all' | 'custom' | 'builtin' | 'scripts'
  >('all');
  const hasLoadedWorkspaceRef = useRef<boolean>(false);
  const hasDirtyEditsRef = useRef<boolean>(false);
  const isAdminSessionRef = useRef<boolean>(false);
  const [undoStack, setUndoStack] = useState<VideoTemplateDefinition[]>([]);
  const [redoStack, setRedoStack] = useState<VideoTemplateDefinition[]>([]);
  const lastHistoryPushRef = useRef<number>(0);

  const [selectedCompId, setSelectedCompId] = useState<string | null>(null);
  const [sideTab, setSideTab] = useState<AdminSideTab>('inspector');
  const [assetsSubTab, setAssetsSubTab] = useState<AssetsHubTab>('files');
  const [settingSubTab, setSettingSubTab] = useState<SettingHubTab>('splash');
  const [mobileSheetTab, setMobileSheetTab] = useState<AdminSideTab | null>(null);
  const [metaDrawerOpen, setMetaDrawerOpen] = useState(false);

  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [brandAssetFolders, setBrandAssetFolders] = useState<BrandAssetFolder[]>(
    DEFAULT_BRAND_ASSET_FOLDERS
  );
  const [luts, setLuts] = useState<CubeLutAsset[]>([]);
  const [presets, setPresets] = useState<IntroOutroPreset[]>([]);
  const [versions, setVersions] = useState<TemplateVersionSnapshot[]>([]);
  const [logos, setLogos] = useState<BrandLogoAsset[]>([]);
  const [sharedConfig, setSharedConfig] = useState<SharedIntroOutroConfig>(
    DEFAULT_SHARED_INTRO_OUTRO
  );
  const [adminMediaPool, setAdminMediaPool] = useState<MediaAsset[]>([]);

  const [introOutroModalOpen, setIntroOutroModalOpen] = useState(false);
  const [exportScreenConfig, setExportScreenConfig] = useState<ExportScreenConfig>(
    DEFAULT_EXPORT_SCREEN_CONFIG
  );
  const [driveConfig, setDriveConfig] = useState<GoogleDriveSyncConfig>(
    DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG
  );
  const [driveServerReady, setDriveServerReady] = useState(false);
  const [driveDefaultFolderId, setDriveDefaultFolderId] = useState<string | null>(null);
  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>([]);
  const [titleAccessConfig, setTitleAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [startupSplashConfig, setStartupSplashConfig] = useState<StartupSplashConfig>(
    DEFAULT_STARTUP_SPLASH_CONFIG
  );
  const [appThemeConfig, setAppThemeConfig] = useState<AppThemeConfig>(
    DEFAULT_APP_THEME_CONFIG
  );

  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const importJsonInputRef = useRef<HTMLInputElement>(null);

  const brandAssetsRef = useRef(brandAssets);
  brandAssetsRef.current = brandAssets;
  const brandAssetFoldersRef = useRef(brandAssetFolders);
  brandAssetFoldersRef.current = brandAssetFolders;
  const customTemplatesRef = useRef(customTemplates);
  customTemplatesRef.current = customTemplates;
  const lutsRef = useRef(luts);
  lutsRef.current = luts;
  const presetsRef = useRef(presets);
  presetsRef.current = presets;
  const logosRef = useRef(logos);
  logosRef.current = logos;
  const sharedConfigRef = useRef(sharedConfig);
  sharedConfigRef.current = sharedConfig;
  const adminMediaPoolRef = useRef(adminMediaPool);
  adminMediaPoolRef.current = adminMediaPool;
  const exportScreenConfigRef = useRef(exportScreenConfig);
  exportScreenConfigRef.current = exportScreenConfig;
  const startupSplashConfigRef = useRef(startupSplashConfig);
  startupSplashConfigRef.current = startupSplashConfig;
  const titleTemplatesRef = useRef(titleTemplates);
  titleTemplatesRef.current = titleTemplates;
  const titleAccessConfigRef = useRef(titleAccessConfig);
  titleAccessConfigRef.current = titleAccessConfig;
  const driveConfigRef = useRef(driveConfig);
  driveConfigRef.current = driveConfig;

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev));
    }, 3600);
  }, []);

  const loadTemplateIntoEditorStore = useCallback(
    (tpl: VideoTemplateDefinition, extraMediaPool?: MediaAsset[]) => {
      const normalized = normalizeTemplateDefinition(tpl);
      const draft = createInitialTemplateDraft(
        normalized,
        sharedConfigRef.current,
        logosRef.current
      );
      const mergedPool = [
        ...(extraMediaPool ?? []),
        ...adminMediaPoolRef.current,
        ...currentProject.media,
      ];
      const compiled = instantiateProjectFromTemplate({
        template: normalized,
        draft,
        mediaPool: mergedPool,
        logos: logosRef.current,
        brandAssets: brandAssetsRef.current,
        introOutroPresets: presetsRef.current,
        titleTemplates: titleTemplatesRef.current,
        sharedConfig: sharedConfigRef.current,
        projectName: normalized.name,
        includeAdminOnly: true,
      });
      skipNextProjectSyncRef.current = true;
      adminEditorStoreRef.current.loadProjectState(compiled);
    },
    [currentProject.media]
  );

  // Synchronize EditorWorkspace store edits -> workingTemplate
  useEffect(() => {
    if (!hasMountedEditorSyncRef.current) {
      hasMountedEditorSyncRef.current = true;
      return;
    }
    if (skipNextProjectSyncRef.current) {
      skipNextProjectSyncRef.current = false;
      return;
    }
    const synced = syncProjectToTemplate(
      adminEditorStore.project,
      workingTemplateRef.current
    );
    hasDirtyEditsRef.current = true;
    workingTemplateRef.current = synced;
    setWorkingTemplate(synced);
    if (adminEditorStore.project.clips.length > 0 && !hasActiveSessionTemplateRef.current) {
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
    }
  }, [adminEditorStore.project]);

  // Synchronize active clip selection -> selectedCompId
  useEffect(() => {
    const firstId = adminEditorStore.selectedClipIds[0];
    if (!firstId) {
      setSelectedCompId(null);
      return;
    }
    const clip = adminEditorStore.project.clips.find((c) => c.id === firstId);
    const compId = clip?.templateComponentId ?? clip?.templateSlotId ?? clip?.id ?? null;
    setSelectedCompId(compId);
  }, [adminEditorStore.selectedClipIds, adminEditorStore.project.clips]);

  const applyPublicDriveSyncResult = useCallback(async (res: PublicDriveSyncResult) => {
    await registerBrandFontAssetsBatch(res.brandAssets);

    brandAssetsRef.current = res.brandAssets;
    setBrandAssets(res.brandAssets);

    brandAssetFoldersRef.current = res.folders;
    setBrandAssetFolders(res.folders);

    lutsRef.current = res.luts;
    setLuts(res.luts);

    driveConfigRef.current = res.config;
    setDriveConfig(res.config);
  }, []);

  const loadAdminWorkspaceData = useCallback(async (preserveCurrentSelection = true) => {
    try {
      const [
        tpls,
        assets,
        folders,
        dbLuts,
        dbPresets,
        dbLogos,
        dbShared,
        dbExportCfg,
        dbDriveCfg,
        dbTitleTemplates,
        dbTitleAccess,
        dbSplashCfg,
        dbThemeCfg,
      ] = await Promise.all([
        repoListAllTemplatesForAdmin(),
        repoListBrandAssets(),
        repoListBrandAssetFolders(),
        repoListCubeLuts(),
        repoListIntroOutroPresets(),
        listBrandLogosFromDb(),
        loadSharedIntroOutroFromDb(),
        repoLoadExportScreenConfig(),
        repoLoadGoogleDriveConfig(),
        repoListTitleTemplates(),
        repoGetTitleTemplateAccessConfig(),
        repoLoadStartupSplashConfig(),
        repoLoadAppThemeConfig(),
      ]);

      await registerBrandFontAssetsBatch(assets);

      // Ensure at least the built-in Warm Wood LUT is present in library
      const warmWood = createBuiltInWarmWoodLut();
      let mergedLuts = dbLuts;
      if (!dbLuts.some((l) => l.id === warmWood.id)) {
        await repoSaveCubeLut(warmWood);
        mergedLuts = [warmWood, ...dbLuts];
      }

      setCustomTemplates(tpls);
      setBrandAssets(assets);
      setBrandAssetFolders(folders);
      setLuts(mergedLuts);
      setPresets(dbPresets);
      setLogos(dbLogos);
      if (dbShared) setSharedConfig(dbShared);
      setExportScreenConfig(dbExportCfg);
      setDriveConfig(dbDriveCfg);
      setTitleTemplates(dbTitleTemplates);
      setTitleAccessConfig(dbTitleAccess);
      setStartupSplashConfig(dbSplashCfg);
      setAppThemeConfig(dbThemeCfg);

      const builtIns = BUILT_IN_TEMPLATES.map(normalizeTemplateDefinition);
      const combined = [
        ...tpls,
        ...builtIns.filter((b) => !tpls.some((c) => c.id === b.id)),
      ];

      hasLoadedWorkspaceRef.current = true;

      // Refresh active template only if admin already opened or created a template in this session
      if (
        preserveCurrentSelection &&
        hasActiveSessionTemplateRef.current &&
        !hasDirtyEditsRef.current
      ) {
        const activeId = workingTemplateRef.current?.id;
        const refreshed = activeId ? combined.find((t) => t.id === activeId) : undefined;
        if (refreshed) {
          workingTemplateRef.current = refreshed;
          setWorkingTemplate(refreshed);
          savePersistedAdminTemplateId(refreshed.id);
          loadTemplateIntoEditorStore(refreshed);
        }
      }
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Không thể tải dữ liệu Admin Center.'
      );
    }
  }, [loadTemplateIntoEditorStore, showToast]);

  useEffect(() => {
    syncCustomTitleAnimations(
      titleAccessConfig.customTitleAnimations,
      titleAccessConfig.disabledTitleAnimationIds,
      titleAccessConfig.titleAnimationOverrides,
      titleAccessConfig.deletedTitleAnimationIds
    );
  }, [
    titleAccessConfig.customTitleAnimations,
    titleAccessConfig.disabledTitleAnimationIds,
    titleAccessConfig.titleAnimationOverrides,
    titleAccessConfig.deletedTitleAnimationIds,
  ]);

  useEffect(() => {
    let active = true;
    getPublicDriveServerStatus()
      .then((status) => {
        if (!active) return;
        setDriveServerReady(status.hasApiKey);
        setDriveDefaultFolderId(status.defaultFolderId);
      })
      .catch(() => {});

    const unsubAssets = subscribeBrandAssetsChange(() => {
      Promise.all([repoListBrandAssets(), repoListBrandAssetFolders()])
        .then(([nextAssets, nextFolders]) => {
          if (!active) return;
          brandAssetsRef.current = nextAssets;
          setBrandAssets(nextAssets);
          brandAssetFoldersRef.current = nextFolders;
          setBrandAssetFolders(nextFolders);
          void registerBrandFontAssetsBatch(nextAssets);
        })
        .catch(() => {});
    });

    const unsubLuts = subscribeCubeLutsChange(() => {
      repoListCubeLuts()
        .then((nextLuts) => {
          if (!active) return;
          lutsRef.current = nextLuts;
          setLuts(nextLuts);
        })
        .catch(() => {});
    });

    return () => {
      active = false;
      unsubAssets();
      unsubLuts();
    };
  }, []);

  useEffect(() => {
    let active = true;
    const unsub = subscribeStudioSession((sess) => {
      if (!active) return;
      const wasAdmin = isAdminSessionRef.current;
      isAdminSessionRef.current = sess.isAdmin;
      setIsAdmin(sess.isAdmin);
      setOperatorName(sess.operatorName || 'Quản trị viên Thiện Linh');
      if (sess.isAdmin && !wasAdmin) {
        hasActiveSessionTemplateRef.current = false;
        setHasActiveSessionTemplate(false);
        setSelectedCompId(null);
        void loadAdminWorkspaceData(false);
      } else if (!sess.isAdmin) {
        hasLoadedWorkspaceRef.current = false;
        hasActiveSessionTemplateRef.current = false;
        hasDirtyEditsRef.current = false;
        setHasActiveSessionTemplate(false);
        setSelectedCompId(null);
        setOpenTemplateModalOpen(false);
        setMetaDrawerOpen(false);
        setIsAdminMusicSyncOpen(false);
        setIsAdminExportOpen(false);
      }
    });

    (async () => {
      const sess = await initializeAuthSession();
      if (!active) return;
      const unlocked = sess.role === 'admin' && getCurrentStudioSession().isAdmin;
      const wasAdmin = isAdminSessionRef.current;
      isAdminSessionRef.current = unlocked;
      setIsAdmin(unlocked);
      setOperatorName(sess.operatorName || 'Quản trị viên Thiện Linh');
      setAuthChecked(true);
      if (unlocked && !wasAdmin) {
        hasActiveSessionTemplateRef.current = false;
        setHasActiveSessionTemplate(false);
        await loadAdminWorkspaceData(false);
      }
    })();

    return () => {
      active = false;
      unsub();
    };
  }, [loadAdminWorkspaceData]);

  // Load version history whenever workingTemplate.id changes
  useEffect(() => {
    if (!isAdmin || !hasActiveSessionTemplate || !workingTemplate.id) return;
    let active = true;
    (async () => {
      const list = await repoListTemplateVersions(workingTemplate.id);
      if (active) setVersions(list);
    })();
    return () => {
      active = false;
    };
  }, [isAdmin, hasActiveSessionTemplate, workingTemplate.id]);

  const handleUnlockAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    const res = await authenticateAdminPin(pinInput, operatorName);
    if (!res.ok) {
      setPinError(res.message || 'Mã PIN không đúng.');
      return;
    }
    setPinInput('');
    hasActiveSessionTemplateRef.current = false;
    setHasActiveSessionTemplate(false);
    setIsAdmin(true);
    await loadAdminWorkspaceData(false);
  };

  const handleLockAdmin = async () => {
    adminEditorStoreRef.current.setIsPlaying(false);
    hasActiveSessionTemplateRef.current = false;
    setHasActiveSessionTemplate(false);
    setOpenTemplateModalOpen(false);
    setMetaDrawerOpen(false);
    const emptyTpl = createEmptyAuthoringTemplate();
    workingTemplateRef.current = emptyTpl;
    setWorkingTemplate(emptyTpl);
    skipNextProjectSyncRef.current = true;
    adminEditorStoreRef.current.loadProjectState(createEmptyProject('Mẫu Truyền thông Mới'));
    await lockAdminSession();
    setIsAdmin(false);
  };

  const handleChangePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinChangeMsg(null);
    const res = await changeAdminPin(curPin, newPin);
    if (!res.ok) {
      setPinChangeMsg(res.message || 'Không thể đổi PIN.');
      return;
    }
    setCurPin('');
    setNewPin('');
    setShowChangePin(false);
    showToast('ok', 'Đã cập nhật mã PIN Quản trị viên mới.');
  };

  const allAvailableTemplates = useMemo(() => {
    const builtIns = BUILT_IN_TEMPLATES.map(normalizeTemplateDefinition);
    const customIds = new Set(customTemplates.map((t) => t.id));
    return [...customTemplates, ...builtIns.filter((b) => !customIds.has(b.id))];
  }, [customTemplates]);

  const selectedComponent = useMemo(
    () =>
      workingTemplate.components.find((c) => c.id === selectedCompId) ?? null,
    [workingTemplate.components, selectedCompId]
  );

  const liveAudioClips = useMemo(
    () =>
      adminEditorStore.project.clips.filter((c): c is AudioClip => c.type === 'audio'),
    [adminEditorStore.project.clips]
  );

  const validation = useMemo(
    () =>
      validateTemplateForPublish({
        template: workingTemplate,
        brandAssets,
        luts,
      }),
    [workingTemplate, brandAssets, luts]
  );

  const syncWorkingTemplate = useCallback(
    (next: VideoTemplateDefinition, persistSelection = true) => {
      workingTemplateRef.current = next;
      setWorkingTemplate(next);
      if (persistSelection) {
        savePersistedAdminTemplateId(next.id);
      }
    },
    []
  );

  const persistMediaAssetAsBrandAsset = useCallback(
    async (asset: MediaAsset): Promise<BrandAssetItem | null> => {
      if (!asset.blob || asset.id.startsWith('ba_')) return null;
      const mediaType: BrandAssetItem['mediaType'] =
        asset.type === 'audio' ? 'audio' : asset.type === 'video' ? 'video' : 'image';
      const now = Date.now();
      const brandAsset: BrandAssetItem = {
        id: `ba_adm_${asset.id}`,
        name: asset.name,
        category:
          mediaType === 'audio'
            ? 'music_bgm'
            : mediaType === 'video'
            ? 'intro_video'
            : 'overlay_frame',
        folderId:
          mediaType === 'audio'
            ? 'folder_music'
            : mediaType === 'video'
            ? 'folder_intro'
            : 'folder_graphic',
        mimeType: asset.mimeType,
        mediaType,
        width: asset.width ?? 0,
        height: asset.height ?? 0,
        duration: asset.duration,
        size: asset.size,
        blob: asset.blob,
        objectUrl: asset.objectUrl || URL.createObjectURL(asset.blob),
        tags: ['template-asset'],
        createdAt: now,
        updatedAt: now,
      };
      await repoSaveBrandAsset(brandAsset);
      const nextBrandAssets = [
        brandAsset,
        ...brandAssetsRef.current.filter((a) => a.id !== brandAsset.id),
      ];
      brandAssetsRef.current = nextBrandAssets;
      setBrandAssets(nextBrandAssets);
      return brandAsset;
    },
    []
  );

  const updateWorking = useCallback(
    (
      updater: (prev: VideoTemplateDefinition) => VideoTemplateDefinition,
      recordHistory = true
    ) => {
      const prev = workingTemplateRef.current;
      const next = syncTemplateMetadataWithComponents(updater(prev));
      hasDirtyEditsRef.current = true;
      syncWorkingTemplate(next, false);
      if (recordHistory) {
        const now = Date.now();
        if (now - lastHistoryPushRef.current > 350) {
          setUndoStack((past) => [...past.slice(-39), prev]);
          setRedoStack([]);
          lastHistoryPushRef.current = now;
        }
      }
    },
    [syncWorkingTemplate]
  );

  const handleUndo = useCallback(() => {
    const curr = workingTemplateRef.current;
    setUndoStack((past) => {
      if (past.length === 0) return past;
      const previous = past[past.length - 1];
      setRedoStack((future) => [curr, ...future.slice(0, 39)]);
      syncWorkingTemplate(previous);
      return past.slice(0, -1);
    });
  }, [syncWorkingTemplate]);

  const handleRedo = useCallback(() => {
    const curr = workingTemplateRef.current;
    setRedoStack((future) => {
      if (future.length === 0) return future;
      const next = future[0];
      setUndoStack((past) => [...past.slice(-39), curr]);
      syncWorkingTemplate(next);
      return future.slice(1);
    });
  }, [syncWorkingTemplate]);

  const ensureLocalMediaPersistedForTemplate = useCallback(
    async (tpl: VideoTemplateDefinition): Promise<VideoTemplateDefinition> => {
      const mediaLookup = new Map<string, MediaAsset>();
      for (const m of currentProject.media) mediaLookup.set(m.id, m);
      for (const m of adminMediaPoolRef.current) mediaLookup.set(m.id, m);
      for (const m of adminEditorStoreRef.current.project.media) mediaLookup.set(m.id, m);

      const savedBrandIdByMediaId = new Map<string, string>();
      const nextComponents: TemplateComponent[] = [];

      for (const comp of tpl.components) {
        let updated = comp;
        const rawMediaId =
          comp.mediaAssetId ?? comp.audioConfig?.mediaId ?? comp.overlayConfig?.mediaId;
        if (rawMediaId && !comp.brandAssetId) {
          if (rawMediaId.startsWith('ba_')) {
            const baId = rawMediaId.slice(3);
            updated = {
              ...comp,
              brandAssetId: baId,
              audioConfig: comp.audioConfig
                ? { ...comp.audioConfig, brandAssetId: baId }
                : undefined,
              overlayConfig: comp.overlayConfig
                ? { ...comp.overlayConfig, brandAssetId: baId }
                : undefined,
            };
          } else {
            let baId = savedBrandIdByMediaId.get(rawMediaId);
            if (!baId) {
              const asset = mediaLookup.get(rawMediaId);
              if (asset?.blob) {
                const persisted = await persistMediaAssetAsBrandAsset(asset).catch(() => null);
                if (persisted) {
                  baId = persisted.id;
                  savedBrandIdByMediaId.set(rawMediaId, baId);
                }
              }
            }
            if (baId) {
              updated = {
                ...comp,
                brandAssetId: baId,
                audioConfig: comp.audioConfig
                  ? { ...comp.audioConfig, brandAssetId: baId }
                  : undefined,
                overlayConfig: comp.overlayConfig
                  ? { ...comp.overlayConfig, brandAssetId: baId }
                  : undefined,
              };
            }
          }
        }
        nextComponents.push(updated);
      }

      return { ...tpl, components: nextComponents };
    },
    [currentProject.media, persistMediaAssetAsBrandAsset]
  );

  const handleToggleHomeVisibilityForTemplate = useCallback(
    async (tpl: VideoTemplateDefinition) => {
      try {
        const overrides = { ...(titleAccessConfigRef.current.homeTemplateOverrides ?? {}) };
        if (tpl.isBuiltIn) {
          const currentlyAllowed = overrides[tpl.id] !== false;
          overrides[tpl.id] = !currentlyAllowed;
          const nextCfg = await repoSetTitleTemplateAccessConfig({
            homeTemplateOverrides: overrides,
          });
          titleAccessConfigRef.current = nextCfg;
          setTitleAccessConfig(nextCfg);
          showToast(
            'ok',
            `${!currentlyAllowed ? 'Đã bật' : 'Đã ẩn'} "${tpl.name}" trên Màn hình chính.`
          );
          return;
        }

        const normalized = normalizeTemplateDefinition(tpl);
        const currentEnabled =
          Object.prototype.hasOwnProperty.call(overrides, normalized.id)
            ? overrides[normalized.id] !== false
            : normalized.publishing?.isHomeFeatured !== false;
        const nextEnabled = !currentEnabled;

        const updatedTpl: VideoTemplateDefinition = {
          ...normalized,
          publishing: {
            ...(normalized.publishing ?? {
              visibility: 'public',
              authorizedUsers: [],
              allowDuplicateAsDraft: true,
              allowTimelineEdit: true,
              allowAspectRatioSwitch: true,
              allowExport: true,
            }),
            isHomeFeatured: nextEnabled,
          },
        };
        const saved = await repoSaveTemplate(updatedTpl, { bumpVersion: false });
        setCustomTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
        if (workingTemplateRef.current?.id === saved.id) {
          syncWorkingTemplate(saved, false);
        }
        if (Object.prototype.hasOwnProperty.call(overrides, saved.id)) {
          delete overrides[saved.id];
          const nextCfg = await repoSetTitleTemplateAccessConfig({
            homeTemplateOverrides: overrides,
          });
          titleAccessConfigRef.current = nextCfg;
          setTitleAccessConfig(nextCfg);
        }
        showToast(
          'ok',
          `${nextEnabled ? 'Đã bật' : 'Đã ẩn'} "${saved.name}" trên Màn hình chính.`
        );
      } catch (err) {
        showToast(
          'err',
          err instanceof Error ? err.message : 'Không thể cập nhật quyền hiển thị Home.'
        );
      }
    },
    [showToast, syncWorkingTemplate]
  );

  const handleToggleHomeVisibilityForScript = useCallback(
    async (scriptId: string, scriptName: string) => {
      try {
        const overrides = { ...(titleAccessConfigRef.current.homeTemplateOverrides ?? {}) };
        const currentlyAllowed = overrides[scriptId] !== false;
        overrides[scriptId] = !currentlyAllowed;
        const nextCfg = await repoSetTitleTemplateAccessConfig({
          homeTemplateOverrides: overrides,
        });
        titleAccessConfigRef.current = nextCfg;
        setTitleAccessConfig(nextCfg);
        showToast(
          'ok',
          `${!currentlyAllowed ? 'Đã bật' : 'Đã ẩn'} "${scriptName}" trên Màn hình chính.`
        );
      } catch (err) {
        showToast(
          'err',
          err instanceof Error ? err.message : 'Không thể cập nhật quyền hiển thị Home.'
        );
      }
    },
    [showToast]
  );

  const handleSelectTemplate = (tplId: string) => {
    adminEditorStoreRef.current.setIsPlaying(false);
    const found = allAvailableTemplates.find((t) => t.id === tplId);
    if (!found) return;
    const normalized = normalizeTemplateDefinition(found);
    hasDirtyEditsRef.current = false;
    hasActiveSessionTemplateRef.current = true;
    setHasActiveSessionTemplate(true);
    setOpenTemplateModalOpen(false);
    syncWorkingTemplate(normalized, true);
    loadTemplateIntoEditorStore(normalized);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedCompId(normalized.components[0]?.id ?? null);
    setSideTab((prev) =>
      prev === 'title' || prev === 'setting' || prev === 'cloud' ? 'inspector' : prev
    );
  };

  const handleCreateBlank = () => {
    adminEditorStoreRef.current.setIsPlaying(false);
    const blank = createBlankAuthoringTemplate();
    hasDirtyEditsRef.current = true;
    hasActiveSessionTemplateRef.current = true;
    setHasActiveSessionTemplate(true);
    setOpenTemplateModalOpen(false);
    syncWorkingTemplate(blank, false);
    loadTemplateIntoEditorStore(blank);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedCompId(blank.components[0]?.id ?? null);
    setSideTab('inspector');
    setMobileSheetTab(null);
    showToast('ok', 'Đã khởi tạo bản nháp template mới.');
  };

  const handleCloseActiveTemplate = () => {
    adminEditorStoreRef.current.setIsPlaying(false);
    hasActiveSessionTemplateRef.current = false;
    setHasActiveSessionTemplate(false);
    hasDirtyEditsRef.current = false;
    setSelectedCompId(null);
    setMetaDrawerOpen(false);
    setUndoStack([]);
    setRedoStack([]);
    const emptyTpl = createEmptyAuthoringTemplate();
    syncWorkingTemplate(emptyTpl, false);
    skipNextProjectSyncRef.current = true;
    adminEditorStoreRef.current.loadProjectState(createEmptyProject('Mẫu Truyền thông Mới'));
    setMobileSheetTab(null);
  };

  const handleImportFromProject = async () => {
    if (currentProject.clips.length === 0) {
      showToast('err', 'Dự án Timeline hiện tại đang trống.');
      return;
    }
    adminEditorStoreRef.current.setIsPlaying(false);
    const replaceableVideoIds = new Set(
      currentProject.clips.filter((c) => c.type === 'video').map((c) => c.id)
    );
    const brandAssetIdByMediaId: Record<string, string> = {};
    for (const clip of currentProject.clips) {
      if (replaceableVideoIds.has(clip.id)) continue;
      if (!('mediaId' in clip) || !clip.mediaId) continue;
      const mediaId = clip.mediaId;
      if (brandAssetIdByMediaId[mediaId]) continue;
      if (mediaId.startsWith('ba_')) {
        brandAssetIdByMediaId[mediaId] = mediaId.slice(3);
        continue;
      }
      const asset = currentProject.media.find((m) => m.id === mediaId);
      if (asset?.blob) {
        const saved = await persistMediaAssetAsBrandAsset(asset).catch(() => null);
        if (saved) {
          brandAssetIdByMediaId[mediaId] = saved.id;
        }
      }
    }

    const thumb = await generateThumbnailFromProject(currentProject);
    const built = buildTemplateFromProject({
      project: currentProject,
      name: `${currentProject.name} (Template)`,
      category: 'corporate',
      description: `Mẫu dựng nhập từ dự án "${currentProject.name}".`,
      replaceableClipIds: replaceableVideoIds,
      slotLabels: {},
      lockedClipIds: new Set(
        currentProject.clips
          .filter((c) => c.type === 'overlay' || c.type === 'audio')
          .map((c) => c.id)
      ),
      includeLogoWatermark: true,
      thumbnailDataUrl: thumb,
      brandAssetIdByMediaId,
    });
    // Preserve media used in currentProject inside adminMediaPool
    setAdminMediaPool((prev) => {
      const existing = new Set(prev.map((m) => m.id));
      const additions = currentProject.media.filter((m) => !existing.has(m.id));
      return additions.length > 0 ? [...prev, ...additions] : prev;
    });
    hasDirtyEditsRef.current = true;
    hasActiveSessionTemplateRef.current = true;
    setHasActiveSessionTemplate(true);
    setOpenTemplateModalOpen(false);
    syncWorkingTemplate(built, false);
    loadTemplateIntoEditorStore(built, currentProject.media);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedCompId(built.components[0]?.id ?? null);
    setSideTab('inspector');
    showToast('ok', 'Đã chuyển dự án Timeline thành Template có thể tùy biến.');
  };

  const handleDuplicateCurrent = async () => {
    setBusyAction(true);
    try {
      const now = Date.now();
      const basePrepared = await ensureLocalMediaPersistedForTemplate(workingTemplateRef.current);
      const cloned = normalizeTemplateDefinition({
        ...basePrepared,
        id: generateId('tpl_copy'),
        templateCode: `${basePrepared.templateCode || 'TL'}-COPY`,
        name: `${basePrepared.name} (Bản sao)`,
        isBuiltIn: false,
        status: 'draft',
        version: 1,
        createdAt: now,
        updatedAt: now,
      });
      const saved = await repoSaveTemplate(cloned, {
        createVersionNote: 'Nhân bản từ template hiện tại',
      });
      hasDirtyEditsRef.current = false;
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
      syncWorkingTemplate(saved, true);
      loadTemplateIntoEditorStore(saved, adminEditorStoreRef.current.project.media);
      setUndoStack([]);
      setRedoStack([]);
      setCustomTemplates((prev) => [saved, ...prev.filter((t) => t.id !== saved.id)]);
      setSelectedCompId(saved.components[0]?.id ?? null);
      showToast('ok', `Đã nhân bản và lưu "${saved.name}".`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Không thể nhân bản template.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveTemplate = async (note?: string, bumpVersion = false) => {
    setBusyAction(true);
    try {
      let toSave = await ensureLocalMediaPersistedForTemplate(workingTemplateRef.current);
      if (toSave.isBuiltIn) {
        toSave = {
          ...toSave,
          id: `custom_${toSave.id}_${Date.now().toString(36).slice(-4)}`,
          isBuiltIn: false,
          status: toSave.status || 'draft',
        };
      }
      if (!toSave.thumbnailDataUrl) {
        toSave.thumbnailDataUrl = await generateThumbnailFromProject(
          adminEditorStoreRef.current.project
        );
      }
      const saved = await repoSaveTemplate(toSave, {
        createVersionNote: note,
        bumpVersion,
      });
      hasDirtyEditsRef.current = false;
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
      syncWorkingTemplate(saved, true);
      const nextCustomTemplates = [
        saved,
        ...customTemplatesRef.current.filter((t) => t.id !== saved.id),
      ];
      customTemplatesRef.current = nextCustomTemplates;
      setCustomTemplates(nextCustomTemplates);
      const nextVers = await repoListTemplateVersions(saved.id);
      setVersions(nextVers);
      showToast('ok', `Đã lưu "${saved.name}" (v${saved.version ?? 1}).`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Lỗi khi lưu template.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handlePublishTemplate = async () => {
    if (!validation.validForPublish) {
      showToast('err', 'Còn lỗi kiểm duyệt cấu trúc. Vui lòng xử lý trước khi xuất bản.');
      setSideTab('publish');
      return;
    }
    setBusyAction(true);
    try {
      let toPublish = await ensureLocalMediaPersistedForTemplate(workingTemplateRef.current);
      toPublish = {
        ...toPublish,
        status: 'published',
      };
      if (toPublish.isBuiltIn) {
        toPublish = {
          ...toPublish,
          id: `custom_${toPublish.id}_${Date.now().toString(36).slice(-4)}`,
          isBuiltIn: false,
        };
      }
      if (!toPublish.thumbnailDataUrl) {
        toPublish.thumbnailDataUrl = await generateThumbnailFromProject(
          adminEditorStoreRef.current.project
        );
      }
      const saved = await repoSaveTemplate(toPublish, {
        createVersionNote: `Xuất bản chính thức (${toPublish.publishing?.visibility || 'public'})`,
        bumpVersion: true,
      });
      hasDirtyEditsRef.current = false;
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
      syncWorkingTemplate(saved, true);
      const nextCustomTemplates = [
        saved,
        ...customTemplatesRef.current.filter((t) => t.id !== saved.id),
      ];
      customTemplatesRef.current = nextCustomTemplates;
      setCustomTemplates(nextCustomTemplates);
      const nextVers = await repoListTemplateVersions(saved.id);
      setVersions(nextVers);
      showToast('ok', `Đã xuất bản template "${saved.name}" v${saved.version ?? 1}!`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Không thể xuất bản template.'
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleDeleteTemplate = async () => {
    if (workingTemplateRef.current.isBuiltIn) {
      showToast('err', 'Không thể xóa mẫu hệ thống mặc định. Bạn có thể nhân bản để tùy chỉnh.');
      return;
    }
    const deletedId = workingTemplateRef.current.id;
    await repoDeleteTemplate(deletedId);
    const remaining = customTemplatesRef.current.filter((t) => t.id !== deletedId);
    customTemplatesRef.current = remaining;
    setCustomTemplates(remaining);
    hasDirtyEditsRef.current = false;
    hasActiveSessionTemplateRef.current = false;
    setHasActiveSessionTemplate(false);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedCompId(null);
    const emptyTpl = createEmptyAuthoringTemplate();
    syncWorkingTemplate(emptyTpl, false);
    skipNextProjectSyncRef.current = true;
    adminEditorStoreRef.current.loadProjectState(createEmptyProject('Mẫu Truyền thông Mới'));
    showToast('ok', 'Đã xóa mẫu tùy chỉnh khỏi kho template.');
  };

  const handleExportTemplateJson = () => {
    const blob = new Blob([JSON.stringify(workingTemplateRef.current, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(workingTemplateRef.current.templateCode || workingTemplateRef.current.id).toLowerCase()}.template.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('ok', 'Đã xuất gói cấu trúc Template JSON.');
  };

  const handleImportTemplateJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as VideoTemplateDefinition;
      if (!parsed || !Array.isArray(parsed.components)) {
        throw new Error('Tệp JSON không đúng cấu trúc VideoTemplateDefinition.');
      }
      const imported = normalizeTemplateDefinition({
        ...parsed,
        id: generateId('tpl_imp'),
        isBuiltIn: false,
        status: 'draft',
        version: 1,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      });
      hasDirtyEditsRef.current = true;
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
      setOpenTemplateModalOpen(false);
      syncWorkingTemplate(imported, false);
      loadTemplateIntoEditorStore(imported);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedCompId(imported.components[0]?.id ?? null);
      setSideTab('inspector');
      showToast('ok', `Đã nhập template "${imported.name}" vào trình biên tập Admin.`);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Không thể đọc tệp Template JSON.'
      );
    }
  };

  // Timeline & Inspector operations
  const buildComponentWithPermission = (
    c: TemplateComponent,
    nextPerm: ClipPermissionLevel
  ): TemplateComponent => {
    const isLocked = nextPerm === 'locked' || nextPerm === 'admin_only';
    const isReplaceable =
      nextPerm === 'replaceable' || (nextPerm === 'editable' && c.kind === 'text');
    return {
      ...c,
      permission: nextPerm,
      locked: isLocked,
      replaceable: isReplaceable,
      replaceableRules:
        nextPerm === 'replaceable'
          ? c.replaceableRules ?? {
              allowedMedia: c.kind === 'image_slot' ? 'image' : 'both',
              minDuration: 0.5,
              maxDuration: Math.max(15, c.duration * 3),
              requiredAspectRatio: 'any',
              allowCrop: true,
              allowTrim: true,
              allowOriginalAudio: Boolean(c.allowOriginalAudio),
              allowMultiFootage: false,
            }
          : c.replaceableRules,
      editableRules:
        nextPerm === 'editable'
          ? c.editableRules ?? {
              allowTextEdit: c.kind === 'text',
              maxTextLength: 140,
              allowColorChange: true,
              allowTransform: false,
              allowAudioVolume: c.kind === 'audio',
              allowAudioReplace: false,
            }
          : c.editableRules,
    };
  };

  const handleQuickChangePermission = (compId: string, nextPerm: ClipPermissionLevel) => {
    updateWorking((tpl) => ({
      ...tpl,
      components: tpl.components.map((c) =>
        c.id === compId ? buildComponentWithPermission(c, nextPerm) : c
      ),
    }));
    const isLocked = nextPerm === 'locked' || nextPerm === 'admin_only';
    skipNextProjectSyncRef.current = true;
    adminEditorStoreRef.current.commitChange(
      (prev) => ({
        ...prev,
        clips: prev.clips.map((c) =>
          c.templateComponentId === compId || c.templateSlotId === compId || c.id === compId
            ? { ...c, locked: isLocked }
            : c
        ),
      }),
      true
    );
  };

  const handleBulkLockAction = (action: BulkTemplateLockAction) => {
    let nextComponents: TemplateComponent[] = [];
    updateWorking((tpl) => {
      nextComponents = tpl.components.map((c) => {
        if (action === 'lock_all') {
          return buildComponentWithPermission(c, 'locked');
        }
        if (action === 'unlock_all') {
          const unlockedPerm: ClipPermissionLevel =
            c.kind === 'video_slot' || c.kind === 'image_slot'
              ? 'replaceable'
              : c.kind === 'text' || c.kind === 'audio'
              ? 'editable'
              : 'optional';
          return buildComponentWithPermission(c, unlockedPerm);
        }
        const isBrandLockedLayer =
          c.kind === 'intro' ||
          c.kind === 'outro' ||
          c.kind === 'overlay' ||
          c.kind === 'effect' ||
          (c.kind === 'audio' && c.audioConfig?.audioRole !== 'sfx');
        const nextPerm: ClipPermissionLevel = isBrandLockedLayer
          ? 'locked'
          : c.kind === 'video_slot' || c.kind === 'image_slot'
          ? 'replaceable'
          : 'editable';
        return buildComponentWithPermission(c, nextPerm);
      });
      return {
        ...tpl,
        components: nextComponents,
      };
    });

    const lockMap = new Map(nextComponents.map((c) => [c.id, Boolean(c.locked)]));
    skipNextProjectSyncRef.current = true;
    adminEditorStoreRef.current.commitChange(
      (prev) => ({
        ...prev,
        clips: prev.clips.map((c) => {
          const key = c.templateComponentId ?? c.templateSlotId ?? c.id;
          if (!lockMap.has(key)) return c;
          return { ...c, locked: lockMap.get(key) };
        }),
      }),
      true
    );

    if (action === 'lock_all') {
      showToast('ok', 'Đã khóa cứng toàn bộ các lớp trong mẫu.');
    } else if (action === 'unlock_all') {
      showToast('ok', 'Đã mở khóa toàn bộ các lớp để nhân sự thay thế/chỉnh sửa.');
    } else {
      showToast('ok', 'Đã áp dụng khóa chuẩn thương hiệu (khóa Intro/Logo/Nhạc, mở Slot & Chữ).');
    }
  };

  const handleInsertBrandAssetToTimeline = (asset: BrandAssetItem) => {
    if (!hasActiveSessionTemplateRef.current) {
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
    }
    const folderId = resolveBrandAssetFolderId(asset);
    const editorStore = adminEditorStoreRef.current;

    if (asset.mediaType === 'font') {
      const fontName = asset.fontFamily || asset.name.replace(/\.(ttf|otf|woff2?)$/i, '');
      const activeClipId = editorStore.selectedClipIds[0];
      const activeClip = editorStore.project.clips.find((c) => c.id === activeClipId);
      if (activeClip && activeClip.type === 'text') {
        editorStore.commitChange(
          (prev) => ({
            ...prev,
            clips: prev.clips.map((c) =>
              c.id === activeClip.id && c.type === 'text' ? { ...c, fontFamily: fontName } : c
            ),
          }),
          true
        );
        setSideTab('inspector');
        setMobileSheetTab(null);
        showToast('ok', `Đã áp dụng font "${fontName}" cho "${activeClip.name}".`);
        return;
      }

      editorStore.addTextClip({
        name: `Chữ (${fontName})`,
        text: 'THIỆN LINH PLYWOOD',
        fontFamily: fontName,
        fontSize: 42,
        fontWeight: '700',
        color: '#F5F5F7',
        backgroundColor: '#0B0C0E',
        backgroundOpacity: 0,
        textAlign: 'center',
        x: 50,
        y: 80,
        maxWidthPercent: 84,
        opacity: 1,
        duration: 4,
      });
      setSideTab('inspector');
      setMobileSheetTab(null);
      showToast('ok', `Đã tạo lớp Chữ với font "${fontName}".`);
      return;
    }

    const mediaAsset = brandAssetToMediaAsset(asset);
    editorStore.addMediaAssets([mediaAsset]);

    if (asset.mediaType === 'audio') {
      const isSound = folderId === 'folder_sound' || asset.category === 'sound_sfx';
      editorStore.addMediaToTimeline(
        mediaAsset,
        undefined,
        isSound ? 'track_sound' : 'track_audio'
      );
      setSideTab('inspector');
      setMobileSheetTab(null);
      showToast('ok', `Đã chèn "${asset.name}" vào track ${isSound ? 'Sound' : 'Music'}.`);
      return;
    }

    const isVideoSlot =
      asset.mediaType === 'video' &&
      (asset.category === 'intro_video' ||
        asset.category === 'outro_video' ||
        asset.category === 'background_media' ||
        folderId === 'folder_intro' ||
        folderId === 'folder_outro');

    const targetTrackId = isVideoSlot
      ? 'track_video'
      : asset.category === 'company_logo' ||
        asset.category === 'watermark' ||
        folderId === 'folder_logo'
      ? 'track_overlay'
      : 'track_overlay_fx';

    editorStore.addMediaToTimeline(
      mediaAsset,
      isVideoSlot && (asset.category === 'intro_video' || folderId === 'folder_intro')
        ? 0
        : undefined,
      targetTrackId
    );
    setSideTab('inspector');
    setMobileSheetTab(null);
    showToast(
      'ok',
      `Đã chèn "${asset.name}" vào timeline tại ${roundTime(editorStore.playheadTime)}s.`
    );
  };

  const handleApplyIntroOutroPreset = (preset: IntroOutroPreset) => {
    if (!hasActiveSessionTemplateRef.current) {
      hasActiveSessionTemplateRef.current = true;
      setHasActiveSessionTemplate(true);
    }
    updateWorking((tpl) => {
      const existingIdx = tpl.components.findIndex((c) => c.kind === preset.kind);
      const startTime =
        preset.kind === 'intro'
          ? 0
          : Math.max(
              0,
              tpl.components
                .filter((c) => c.kind !== 'outro' && c.kind !== 'audio')
                .reduce((m, c) => Math.max(m, c.startTime + c.duration), 0)
            );
      const nextComp: TemplateComponent = {
        id:
          existingIdx >= 0
            ? tpl.components[existingIdx].id
            : generateId(preset.kind),
        kind: preset.kind,
        name: preset.name,
        brandAssetId: preset.backgroundBrandAssetId,
        startTime: existingIdx >= 0 ? tpl.components[existingIdx].startTime : startTime,
        duration: preset.duration,
        trackId: 'track_video',
        layerOrder: 1,
        transitionIn: preset.transition,
        transitionDuration: preset.transitionDuration,
        fadeIn: 0.3,
        fadeOut: 0.3,
        locked: true,
        replaceable: false,
        permission: 'locked',
        backgroundColor: preset.backgroundColor,
        effect: { preset: preset.effect, intensity: 0.55 },
      };

      const nextComponents =
        existingIdx >= 0
          ? tpl.components.map((c, i) => (i === existingIdx ? nextComp : c))
          : [...tpl.components, nextComp];

      return {
        ...tpl,
        introOutro: {
          ...tpl.introOutro,
          useSharedIntro: preset.kind === 'intro' ? true : tpl.introOutro.useSharedIntro,
          useSharedOutro: preset.kind === 'outro' ? true : tpl.introOutro.useSharedOutro,
          introPresetId: preset.kind === 'intro' ? preset.id : tpl.introOutro.introPresetId,
          outroPresetId: preset.kind === 'outro' ? preset.id : tpl.introOutro.outroPresetId,
          introDuration:
            preset.kind === 'intro' ? preset.duration : tpl.introOutro.introDuration,
          outroDuration:
            preset.kind === 'outro' ? preset.duration : tpl.introOutro.outroDuration,
          introTitle:
            preset.kind === 'intro' ? preset.subtitle : tpl.introOutro.introTitle,
          outroSubtitle:
            preset.kind === 'outro'
              ? `${preset.headline}\n${preset.subtitle}\n${preset.extraInfo}`.trim()
              : tpl.introOutro.outroSubtitle,
        },
        components: nextComponents,
      };
    });
    loadTemplateIntoEditorStore(
      workingTemplateRef.current,
      adminEditorStoreRef.current.project.media
    );
    setIntroOutroModalOpen(false);
    showToast('ok', `Đã áp dụng preset "${preset.name}" vào template.`);
  };

  const handleImportMediaForAdminMusicSync = useCallback(
    async (files: FileList | File[]): Promise<MediaAsset[]> => {
      const list = Array.from(files || []);
      const loaded: MediaAsset[] = [];
      for (const file of list) {
        try {
          const asset = await createMediaAssetFromFile(file, true);
          loaded.push(asset);
        } catch {
          // skip unreadable files
        }
      }
      if (loaded.length > 0) {
        adminEditorStoreRef.current.addMediaAssets(loaded);
      }
      return loaded;
    },
    []
  );

  const handleApplyAdminMusicSyncSequence = useCallback(
    (
      sequence: GeneratedMusicSyncSequence,
      compiled: { clips: TimelineClip[]; videoTrackId: string; audioTrackId: string },
      extraAssetsToEnsure: MediaAsset[]
    ) => {
      const styleLabelMap: Record<EditingStyle, string> = {
        dynamic: 'Dynamic',
        cinematic: 'Cinematic',
        social_media: 'Social Media',
        minimal: 'Minimal',
      };
      const isRhythm = sequence.pacingMode === 'rhythm_sequence';
      const seqSource = isRhythm ? 'rhythm_sequence' : 'music_sync';
      const existingCount = (adminEditorStoreRef.current.project.sequences || []).filter(
        (s) => s.source === seqSource
      ).length;
      const seqName = isRhythm
        ? `Rhythm Sequence ${existingCount + 1} (${styleLabelMap[sequence.editingStyle]})`
        : `Music Sync ${existingCount + 1} (${styleLabelMap[sequence.editingStyle]})`;
      adminEditorStoreRef.current.applyMusicSyncSequence({
        name: seqName,
        aspectRatio: sequence.aspectRatio,
        clips: compiled.clips,
        extraMedia: extraAssetsToEnsure,
        source: seqSource,
      });
      setIsAdminMusicSyncOpen(false);
      setSideTab('inspector');
      showToast('ok', `Đã tạo Sequence mới "${seqName}" trên Timeline.`);
    },
    [showToast]
  );

  if (!authChecked) {
    return (
      <div className="flex-1 flex items-center justify-center bg-[#0B0C0E] text-xs text-[#9CA3AF]">
        Đang kiểm tra phiên Quản trị viên...
      </div>
    );
  }

  // Account-based Admin Gate
  if (!isAdmin) {
    return (
      <div className="font-apple flex-1 min-h-0 flex items-center justify-center bg-[#08080A] p-4 overflow-y-auto">
        <div className="w-full max-w-md rounded-[24px] bg-[#1C1C1E]/90 border border-white/[0.1] p-6 space-y-5 shadow-2xl">
          <div className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-medium text-[#E4B872]">
              <ShieldCheck className="w-4 h-4" />
              <span>Quyền Quản trị viên (Admin)</span>
            </div>
            <h2 className="text-lg font-semibold tracking-[-0.02em] text-[#F5F5F7]">
              Cần tài khoản Quản trị viên
            </h2>
            <p className="text-xs text-[#AEAEB2] leading-relaxed">
              Khu vực này phân quyền theo tài khoản đăng nhập. Hãy sử dụng nút Login bên dưới để đăng nhập bằng tài khoản có quyền Admin.
            </p>
          </div>

          {onRequestLogin ? (
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={onBack ?? onSwitchToTemplates}
                className="min-h-[42px] px-4 rounded-full bg-white/[0.08] hover:bg-white/[0.13] border border-white/[0.1] text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>{onBack ? backLabel || 'Quay lại' : 'Về Mẫu Video'}</span>
              </button>
              <button
                type="button"
                onClick={onRequestLogin}
                className="flex-1 min-h-[42px] px-4 rounded-full bg-[#F5F5F7] hover:bg-white text-xs font-semibold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Đăng nhập tài khoản Admin</span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleUnlockAdmin} className="space-y-3">
              {pinError && (
                <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{pinError}</span>
                </div>
              )}
              <input
                type="password"
                autoFocus
                value={pinInput}
                onChange={(e) => setPinInput(e.target.value)}
                placeholder="Nhập mật khẩu Admin..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-black/40 border border-white/10 text-sm text-[#F5F5F7] focus:outline-none"
              />
              <button
                type="submit"
                className="w-full min-h-[42px] px-4 rounded-full bg-[#F5F5F7] hover:bg-white text-xs font-semibold text-[#0B0C0E] cursor-pointer"
              >
                Mở khóa Admin Center
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] overflow-hidden">
      <input
        ref={importJsonInputRef}
        type="file"
        accept=".json,application/json"
        onChange={handleImportTemplateJson}
        className="hidden"
      />

      {sideTab !== 'inspector' && !isAdminMusicSyncOpen && (
        <AudioPlaybackEngine
          audioClips={liveAudioClips}
          media={adminEditorStore.project.media}
          tracks={adminEditorStore.project.tracks}
          playheadTime={adminEditorStore.playheadTime}
          isPlaying={adminEditorStore.isPlaying}
        />
      )}

      {/* Compact Responsive Top Authoring Command Bar + On-Demand Metadata Overlay */}
      <div className="relative px-2.5 sm:px-3 py-1.5 border-b border-white/10 bg-[#111317] flex flex-col lg:flex-row lg:items-center lg:justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0 w-full lg:w-auto lg:flex-1">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              title={`Quay lại ${backLabel || 'trước'}`}
              className="min-h-[38px] lg:min-h-[34px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="hidden sm:inline">{backLabel || 'Quay lại'}</span>
            </button>
          )}
          <select
            value={hasActiveSessionTemplate ? workingTemplate.id : '__empty__'}
            onChange={(e) => {
              if (e.target.value && e.target.value !== '__empty__') {
                handleSelectTemplate(e.target.value);
              }
            }}
            aria-label="Chọn template để biên tập"
            className="min-h-[38px] lg:min-h-[34px] flex-1 min-w-0 lg:max-w-[230px] px-2.5 py-1 rounded-lg bg-[#1B1E25] border border-white/10 text-xs font-semibold text-[#F5F5F7] truncate"
          >
            {!hasActiveSessionTemplate && (
              <option value="__empty__">Phiên dựng Admin mới (Chưa mở mẫu)</option>
            )}
            {hasActiveSessionTemplate &&
              !customTemplates.some((t) => t.id === workingTemplate.id) &&
              !BUILT_IN_TEMPLATES.some((t) => t.id === workingTemplate.id) && (
                <optgroup label="Đang soạn (Chưa lưu)">
                  <option value={workingTemplate.id}>
                    * {workingTemplate.name} ({workingTemplate.aspectRatio})
                  </option>
                </optgroup>
              )}
            {customTemplates.length > 0 && (
              <optgroup label="Template Tùy chỉnh (Đã lưu)">
                {customTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.aspectRatio} · v{t.version ?? 1})
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Mẫu Hệ thống (Nhân bản khi sửa)">
              {BUILT_IN_TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  [Hệ thống] {t.name} ({t.aspectRatio})
                </option>
              ))}
            </optgroup>
          </select>

          <button
            type="button"
            onClick={() => setOpenTemplateModalOpen(true)}
            title="Mở mẫu có sẵn (Open Template)"
            className="hidden sm:flex min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E5E7EB] items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Mở mẫu</span>
          </button>

          <button
            type="button"
            disabled={sideTab === 'inspector' ? !adminEditorStore.canUndo : undoStack.length === 0}
            onClick={() => {
              if (sideTab === 'inspector') adminEditorStore.undo();
              else handleUndo();
            }}
            title="Hoàn tác"
            aria-label="Hoàn tác"
            className="min-h-[38px] min-w-[38px] lg:min-h-[34px] lg:min-w-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            disabled={sideTab === 'inspector' ? !adminEditorStore.canRedo : redoStack.length === 0}
            onClick={() => {
              if (sideTab === 'inspector') adminEditorStore.redo();
              else handleRedo();
            }}
            title="Làm lại"
            aria-label="Làm lại"
            className="min-h-[38px] min-w-[38px] lg:min-h-[34px] lg:min-w-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>

          {/* Quiet Unboxed Template Metadata Summary on Wide Desktop */}
          <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-[#9CA3AF] font-mono-tabular whitespace-nowrap pl-1">
            <span>{workingTemplate.aspectRatio}</span>
            <span aria-hidden="true">·</span>
            <span>{workingTemplate.fps}fps</span>
            <span aria-hidden="true">·</span>
            <span>{workingTemplate.totalDuration}s</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#D1D5DB]">
              {workingTemplate.status === 'published'
                ? 'Đã xuất bản'
                : workingTemplate.status === 'archived'
                ? 'Lưu trữ'
                : 'Bản nháp'}{' '}
              v{workingTemplate.version ?? 1}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-between lg:justify-end gap-1.5 w-full lg:w-auto shrink-0">
          <div className="flex items-center gap-1.5 min-w-0">
            <button
              type="button"
              onClick={() => setMetaDrawerOpen((v) => !v)}
              title="Chỉnh sửa thông tin mẫu, tạo mẫu mới, xuất/nhập JSON & đổi PIN"
              className={`min-h-[38px] lg:min-h-[34px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                metaDrawerOpen
                  ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                  : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#E8C587]'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>Mẫu & Thông tin</span>
              {metaDrawerOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              onClick={() => setIntroOutroModalOpen(true)}
              className="hidden sm:flex min-h-[38px] lg:min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Intro / Outro</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleSaveTemplate()}
              className="min-h-[38px] lg:min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/40 text-xs font-semibold text-[#E8C587] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Lưu</span>
            </button>

            {hasActiveSessionTemplate && (
              <button
                type="button"
                onClick={handleCloseActiveTemplate}
                title="Đóng mẫu đang mở để trở về phiên Timeline trống"
                className="min-h-[38px] lg:min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <X className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Đóng mẫu</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLockAdmin}
              title="Khóa phiên Admin"
              className="min-h-[38px] min-w-[38px] lg:min-h-[34px] lg:min-w-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-red-500/15 border border-white/10 text-xs text-[#9CA3AF] hover:text-red-300 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">Khóa</span>
            </button>
          </div>
        </div>

        {/* Collapsible Template Metadata & Secondary Authoring Popover (0px layout footprint when closed) */}
        {metaDrawerOpen && (
          <>
            <div
              className="fixed inset-0 z-40 bg-black/45"
              onClick={() => setMetaDrawerOpen(false)}
            />
            <div className="absolute left-0 right-0 top-full z-50 border-b border-white/15 bg-[#14161B] shadow-2xl p-3 sm:p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5F5F7]">
                  <ShieldCheck className="w-4 h-4 text-[#D4A359]" />
                  <span>Thông tin & Tác vụ Template</span>
                  <span className="text-[11px] font-mono-tabular font-normal text-[#9CA3AF]">
                    · {workingTemplate.status === 'published' ? 'Đã xuất bản' : workingTemplate.status === 'archived' ? 'Lưu trữ' : 'Bản nháp'} · v{workingTemplate.version ?? 1} · {workingTemplate.totalDuration}s
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMetaDrawerOpen(false)}
                  aria-label="Đóng bảng thông tin mẫu"
                  className="min-w-[34px] min-h-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2 text-xs">
                <label className="sm:col-span-2 block">
                  <span className="text-[10px] text-[#9CA3AF] block mb-1">Tên Template</span>
                  <input
                    type="text"
                    value={workingTemplate.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      updateWorking((t) => ({ ...t, name: nextName }));
                      skipNextProjectSyncRef.current = true;
                      adminEditorStore.setProjectName(nextName);
                    }}
                    placeholder="Tên Template..."
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-semibold text-[#F5F5F7]"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF] block mb-1">Mã mẫu</span>
                  <input
                    type="text"
                    value={workingTemplate.templateCode || ''}
                    onChange={(e) => updateWorking((t) => ({ ...t, templateCode: e.target.value }))}
                    placeholder="TL-2026"
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-mono-tabular text-[#D4A359]"
                  />
                </label>

                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF] block mb-1">Danh mục</span>
                  <select
                    value={workingTemplate.category}
                    onChange={(e) =>
                      updateWorking((t) => ({ ...t, category: e.target.value as TemplateCategory }))
                    }
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                  >
                    {TEMPLATE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF] block mb-1">Tỷ lệ khung</span>
                  <select
                    value={workingTemplate.aspectRatio}
                    onChange={(e) => {
                      const ratio = e.target.value as '16:9' | '9:16' | '4:5' | '1:1';
                      updateWorking((t) => ({
                        ...t,
                        aspectRatio: ratio,
                        resolution: getResolutionForAspectRatio(ratio),
                      }));
                      skipNextProjectSyncRef.current = true;
                      adminEditorStore.setAspectRatio(ratio);
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-mono-tabular text-[#F5F5F7]"
                  >
                    <option value="16:9">16:9 (1920×1080)</option>
                    <option value="9:16">9:16 (1080×1920)</option>
                    <option value="4:5">4:5 (1080×1350)</option>
                    <option value="1:1">1:1 (1080×1080)</option>
                  </select>
                </label>

                <label className="block">
                  <span className="text-[10px] text-[#9CA3AF] block mb-1">Tốc độ khung (FPS)</span>
                  <select
                    value={workingTemplate.fps}
                    onChange={(e) => {
                      const nextFps = parseInt(e.target.value, 10) || 30;
                      updateWorking((t) => ({ ...t, fps: nextFps }));
                      skipNextProjectSyncRef.current = true;
                      adminEditorStore.commitChange((prev) => ({ ...prev, fps: nextFps }), false);
                    }}
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-mono-tabular text-[#F5F5F7]"
                  >
                    <option value={24}>24 FPS</option>
                    <option value={30}>30 FPS</option>
                    <option value={60}>60 FPS</option>
                  </select>
                </label>

                <label className="sm:col-span-2 lg:col-span-6 block">
                  <span className="text-[10px] text-[#9CA3AF] block mb-1">Mô tả hướng dẫn sử dụng mẫu</span>
                  <input
                    type="text"
                    value={workingTemplate.description}
                    onChange={(e) => updateWorking((t) => ({ ...t, description: e.target.value }))}
                    placeholder="Mô tả hướng dẫn sử dụng mẫu..."
                    className="w-full min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#D1D5DB]"
                  />
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    handleCreateBlank();
                    setMetaDrawerOpen(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FilePlus2 className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Mẫu mới</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleImportFromProject();
                    setMetaDrawerOpen(false);
                  }}
                  disabled={currentProject.clips.length === 0}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FolderInput className="w-3.5 h-3.5 text-sky-300" />
                  <span>Nhập từ Timeline</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleDuplicateCurrent();
                    setMetaDrawerOpen(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Nhân bản</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIntroOutroModalOpen(true);
                    setMetaDrawerOpen(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Intro / Outro</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportTemplateJson}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Xuất JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => importJsonInputRef.current?.click()}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Nhập JSON</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    adminEditorStore.setIsPlaying(false);
                    setMobileSheetTab(null);
                    setSideTab('cloud');
                    setMetaDrawerOpen(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  <span>G Drive</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowChangePin(true);
                    setMetaDrawerOpen(false);
                  }}
                  className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Đổi mã PIN</span>
                </button>

                {!workingTemplate.isBuiltIn && (
                  <button
                    type="button"
                    onClick={() => {
                      handleDeleteTemplate();
                      setMetaDrawerOpen(false);
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#1B1E25] hover:bg-red-500/20 border border-white/10 text-[11px] text-[#9CA3AF] hover:text-red-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa mẫu này</span>
                  </button>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Persistent Admin Workspace Navigation Tabs (Always visible across every mode) */}
      <nav
        aria-label="Khu vực làm việc Admin"
        className="px-2.5 sm:px-3 border-b border-white/10 bg-[#0F1115] flex items-center justify-between gap-3 shrink-0"
      >
        <div className="flex items-center gap-0.5 overflow-x-auto no-scrollbar min-w-0">
          {(
            [
              { id: 'inspector', label: 'Timeline & Layer', icon: Sliders },
              { id: 'title', label: 'Title Design', icon: Type },
              { id: 'assets', label: 'Assets', icon: ImageIcon },
              { id: 'motion_assets', label: 'Motion Assets', icon: Layers },
              { id: 'voice_library', label: 'Voice Library', icon: Volume2 },
              { id: 'cloud', label: 'G Drive', icon: Cloud },
              { id: 'setting', label: 'Setting', icon: Settings },
              { id: 'publish', label: 'Phân quyền & Xuất bản', icon: Rocket },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const currentActiveTab = mobileSheetTab ?? sideTab;
            const isActive = currentActiveTab === tab.id;
            const isPublishErr =
              hasActiveSessionTemplate && tab.id === 'publish' && validation.errors.length > 0;
            const isCloudConnected =
              tab.id === 'cloud' &&
              driveServerReady &&
              Boolean(
                driveConfig.rootFolderId ||
                  driveConfig.publicFolderInput ||
                  driveDefaultFolderId
              );
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  adminEditorStore.setIsPlaying(false);
                  setSideTab(tab.id);
                  setMobileSheetTab(null);
                }}
                className={`min-h-[38px] px-2.5 sm:px-3 py-1.5 text-[11.5px] font-semibold flex items-center gap-1.5 border-b-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive
                    ? 'border-[#D4A359] text-[#F5F5F7] bg-[#D4A359]/12'
                    : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB] hover:bg-white/[0.04]'
                }`}
              >
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    isActive
                      ? 'text-[#D4A359]'
                      : isCloudConnected
                        ? 'text-emerald-400'
                        : 'text-[#9CA3AF]'
                  }`}
                />
                <span>{tab.label}</span>
                {isCloudConnected && (
                  <span className="text-[10px] font-medium text-emerald-400">
                    · Đã nối
                  </span>
                )}
                {isPublishErr && (
                  <span className="text-[10px] font-mono-tabular font-bold text-red-400">
                    ({validation.errors.length})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-[#9CA3AF] whitespace-nowrap shrink-0">
          <span>Đang làm việc:</span>
          <strong className="text-[#E8C587] font-semibold">
            {sideTab === 'inspector'
              ? 'Timeline & Layer'
              : sideTab === 'title'
                ? 'Title Design'
                : sideTab === 'assets'
                  ? assetsSubTab === 'fonts'
                    ? 'Assets · Phân quyền Font'
                    : assetsSubTab === 'lut'
                      ? 'Assets · Màu & LUT'
                      : assetsSubTab === 'audio'
                        ? 'Assets · Nhạc & Beat'
                        : 'Assets · Tài nguyên'
                  : sideTab === 'motion_assets' || sideTab === 'motion_studio' || sideTab === 'motion_title'
                    ? 'Motion Assets (Title Animation · Motion Graphic)'
                    : sideTab === 'voice_library'
                      ? 'Voice Library'
                  : sideTab === 'cloud'
                    ? 'G Drive'
                    : sideTab === 'setting'
                      ? settingSubTab === 'export'
                        ? 'Setting · Màn hình Xuất Video'
                        : settingSubTab === 'rhythm'
                          ? 'Setting · Profile Rhythm'
                          : settingSubTab === 'transitions'
                            ? 'Setting · Transition Manager'
                            : settingSubTab === 'themes'
                              ? 'Setting · Themes & Giao diện'
                              : 'Setting · Màn hình Mở đầu'
                      : 'Phân quyền & Xuất bản'}
          </strong>
        </div>
      </nav>

      {toast && (
        <div
          role="status"
          className={`fixed top-14 left-2.5 right-2.5 z-[60] lg:static lg:z-auto px-3.5 py-2 lg:py-1.5 rounded-xl lg:rounded-none shadow-xl lg:shadow-none text-xs flex items-center justify-between gap-2 border lg:border-x-0 lg:border-t-0 lg:border-b shrink-0 ${
            toast.kind === 'ok'
              ? 'bg-[#12261F] lg:bg-emerald-500/12 border-emerald-500/45 lg:border-emerald-500/30 text-emerald-100 lg:text-emerald-200'
              : 'bg-[#2A1418] lg:bg-red-500/15 border-red-500/50 lg:border-red-500/35 text-red-100 lg:text-red-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {toast.kind === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
            )}
            <span className="leading-snug">{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="lg:hidden min-w-[28px] min-h-[28px] rounded-lg hover:bg-white/10 text-white/75 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Đóng thông báo"
          >
            ×
          </button>
        </div>
      )}

      {/* Main Split Workspace (Or Full-Screen Visual Title Design Studio when sideTab === 'title') */}
      {sideTab === 'title' || mobileSheetTab === 'title' ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <TitleDesignPanel
            brandAssets={brandAssets}
            selectedTextComponent={
              selectedComponent?.kind === 'text' ? selectedComponent : null
            }
            playheadTime={adminEditorStore.playheadTime}
            titleTemplates={titleTemplates}
            accessConfig={titleAccessConfig}
            onCloseStudio={() => {
              setSideTab('inspector');
              setMobileSheetTab(null);
            }}
            onSaveBrandAsset={async (asset) => {
              await repoSaveBrandAsset(asset);
              const nextAssets = [
                asset,
                ...brandAssetsRef.current.filter((a) => a.id !== asset.id),
              ];
              brandAssetsRef.current = nextAssets;
              setBrandAssets(nextAssets);
            }}
            onApplyToSelectedTextComponent={(textCfg, layerName) => {
              if (!selectedComponent || selectedComponent.kind !== 'text') return;
              const targetClipId =
                findProjectClipIdForComponent(
                  adminEditorStoreRef.current.project.clips,
                  selectedComponent.id
                ) ?? adminEditorStoreRef.current.selectedClipIds[0];
              if (!targetClipId) return;
              const hasAnim = Boolean(
                textCfg.titleAnimation && textCfg.titleAnimation.preset !== 'none'
              );
              adminEditorStoreRef.current.commitChange(
                (prev) => ({
                  ...prev,
                  clips: prev.clips.map((c) => {
                    if (c.id !== targetClipId || c.type !== 'text') return c;
                    return {
                      ...c,
                      name: layerName || c.name,
                      fadeIn: hasAnim ? 0 : c.fadeIn,
                      fadeOut: hasAnim ? 0 : c.fadeOut,
                      text: textCfg.text,
                      fontFamily: textCfg.fontFamily,
                      fontSize: textCfg.fontSize,
                      fontWeight: textCfg.fontWeight,
                      color: textCfg.color,
                      backgroundColor: textCfg.backgroundColor,
                      backgroundOpacity: textCfg.backgroundOpacity,
                      textAlign: textCfg.textAlign,
                      x: textCfg.x,
                      y: textCfg.y,
                      maxWidthPercent: textCfg.maxWidthPercent,
                      opacity: textCfg.opacity,
                      rotation: textCfg.rotation ?? 0,
                      strokes: textCfg.strokes ? textCfg.strokes.map((s) => ({ ...s })) : undefined,
                      textShadow: textCfg.textShadow ? { ...textCfg.textShadow } : undefined,
                      lowerThird: textCfg.lowerThird,
                      textRole: textCfg.textRole,
                      titleAnimation: textCfg.titleAnimation
                        ? { ...textCfg.titleAnimation }
                        : undefined,
                    };
                  }),
                }),
                true
              );
              showToast('ok', 'Đã áp dụng thiết kế Lower-Third vào Layer đang chọn.');
            }}
            onInsertTextComponentToTimeline={(textCfg, durationSec, layerName) => {
              if (!hasActiveSessionTemplateRef.current) {
                hasActiveSessionTemplateRef.current = true;
                setHasActiveSessionTemplate(true);
              }
              const hasAnim = Boolean(
                textCfg.titleAnimation && textCfg.titleAnimation.preset !== 'none'
              );
              const safeDuration = Math.max(0.5, durationSec);
              const createdClipId = adminEditorStoreRef.current.addTextClip({
                name: layerName || 'Lower-Third Title',
                duration: safeDuration,
                text: textCfg.text,
                fontFamily: textCfg.fontFamily,
                fontSize: textCfg.fontSize,
                fontWeight: textCfg.fontWeight,
                color: textCfg.color,
                backgroundColor: textCfg.backgroundColor,
                backgroundOpacity: textCfg.backgroundOpacity,
                textAlign: textCfg.textAlign,
                x: textCfg.x,
                y: textCfg.y,
                maxWidthPercent: textCfg.maxWidthPercent,
                opacity: textCfg.opacity,
                rotation: textCfg.rotation ?? 0,
                fadeIn: hasAnim ? 0 : 0.25,
                fadeOut: hasAnim ? 0 : 0.25,
                strokes: textCfg.strokes ? textCfg.strokes.map((s) => ({ ...s })) : undefined,
                textShadow: textCfg.textShadow ? { ...textCfg.textShadow } : undefined,
                lowerThird: textCfg.lowerThird,
                textRole: textCfg.textRole,
                titleAnimation: textCfg.titleAnimation
                  ? { ...textCfg.titleAnimation }
                  : undefined,
              });
              setSelectedCompId(createdClipId);
              setSideTab('inspector');
              setMobileSheetTab(null);
              showToast('ok', `Đã chèn "${layerName || 'Lower-Third Title'}" vào track Tiêu đề.`);
            }}
            onSaveTitleTemplate={async (tpl) => {
              const next = await repoSaveTitleTemplate(tpl);
              titleTemplatesRef.current = next;
              setTitleTemplates(next);
            }}
            onDeleteTitleTemplate={async (id) => {
              const next = await repoDeleteTitleTemplate(id);
              titleTemplatesRef.current = next;
              setTitleTemplates(next);
              showToast('ok', 'Đã xóa mẫu Title Template.');
            }}
            onUpdateAccessConfig={async (patch) => {
              const next = await repoSetTitleTemplateAccessConfig(patch);
              titleAccessConfigRef.current = next;
              setTitleAccessConfig(next);
              if (patch.userHasProAccess !== undefined) {
                showToast(
                  'ok',
                  next.userHasProAccess
                    ? 'Đã cấp quyền dùng tài nguyên nhóm Pro cho người dùng.'
                    : 'Đã chuyển người dùng về quyền chỉ dùng mẫu Free.'
                );
              } else {
                showToast('ok', 'Đã cập nhật phân quyền Font chữ.');
              }
            }}
            onNotify={showToast}
          />
        </div>
      ) : sideTab === 'setting' || mobileSheetTab === 'setting' ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <SettingHubWorkspace
            activeSubTab={settingSubTab}
            onChangeSubTab={setSettingSubTab}
            onBackToTimeline={() => {
              setSideTab('inspector');
              setMobileSheetTab(null);
            }}
            startupSplashConfig={startupSplashConfig}
            exportScreenConfig={exportScreenConfig}
            rhythmProfiles={titleAccessConfig.rhythmProfiles ?? DEFAULT_RHYTHM_PROFILES}
            brandAssets={brandAssets}
            appThemeConfig={appThemeConfig}
            onSaveAppThemeConfig={async (nextTheme) => {
              const saved = await repoSaveAppThemeConfig(nextTheme);
              setAppThemeConfig(saved);
              showToast('ok', `Đã lưu & áp dụng Theme "${saved.name}" cho toàn App.`);
            }}
            onSaveStartupSplashConfig={async (next) => {
              const saved = await repoSaveStartupSplashConfig(next);
              startupSplashConfigRef.current = saved;
              setStartupSplashConfig(saved);
              showToast('ok', 'Đã lưu cấu hình màn hình khởi động.');
            }}
            onSaveExportScreenConfig={async (nextCfg) => {
              const saved = await repoSaveExportScreenConfig(nextCfg);
              exportScreenConfigRef.current = saved;
              setExportScreenConfig(saved);
              showToast('ok', 'Đã lưu thiết kế Màn hình chờ & Xuất video MP4.');
            }}
            onSaveRhythmProfiles={async (nextProfiles) => {
              const next = await repoSetTitleTemplateAccessConfig({
                rhythmProfiles: nextProfiles,
              });
              titleAccessConfigRef.current = next;
              setTitleAccessConfig(next);
            }}
            onSaveBrandAsset={async (asset) => {
              await repoSaveBrandAsset(asset);
              const nextAssets = [
                asset,
                ...brandAssetsRef.current.filter((a) => a.id !== asset.id),
              ];
              brandAssetsRef.current = nextAssets;
              setBrandAssets(nextAssets);
            }}
            onNotify={showToast}
          />
        </div>
      ) : sideTab === 'cloud' || mobileSheetTab === 'cloud' ? (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <CloudStoragePanel
            config={driveConfig}
            brandAssets={brandAssets}
            brandAssetFolders={brandAssetFolders}
            luts={luts}
            onCloseStudio={() => {
              setSideTab('inspector');
              setMobileSheetTab(null);
            }}
            onSaveConfig={async (nextCfg) => {
              const saved = await repoSaveGoogleDriveConfig(nextCfg);
              driveConfigRef.current = saved;
              setDriveConfig(saved);
            }}
            onSyncedFromDrive={async (result) => {
              await applyPublicDriveSyncResult(result);
            }}
            onNotify={showToast}
          />
        </div>
      ) : sideTab === 'motion_assets' ||
        mobileSheetTab === 'motion_assets' ||
        sideTab === 'motion_studio' ||
        mobileSheetTab === 'motion_studio' ||
        sideTab === 'motion_title' ||
        mobileSheetTab === 'motion_title' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-3 py-1.5 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSideTab('inspector');
                  setMobileSheetTab(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Về Timeline</span>
              </button>
              <span className="text-xs font-bold text-[#F5F5F7]">Quản trị Motion Assets</span>
            </div>
            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#161922] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setSideTab('motion_title')}
                className={`h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  sideTab !== 'motion_studio' && mobileSheetTab !== 'motion_studio'
                    ? 'bg-[#D4A359] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Layers className="w-3 h-3" />
                <span>Title Animation</span>
              </button>
              <button
                type="button"
                onClick={() => setSideTab('motion_studio')}
                className={`h-7 px-2.5 rounded text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                  sideTab === 'motion_studio' || mobileSheetTab === 'motion_studio'
                    ? 'bg-[#D4A359] text-black'
                    : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>Motion Graphic</span>
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {sideTab === 'motion_studio' || mobileSheetTab === 'motion_studio' ? (
              <AdminMotionManagerPanel onNotify={showToast} />
            ) : (
              <MotionTitleAdminDesigner />
            )}
          </div>
        </div>
      ) : sideTab === 'voice_library' || mobileSheetTab === 'voice_library' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="px-3 py-1.5 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSideTab('inspector');
                  setMobileSheetTab(null);
                }}
                className="px-2.5 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Về Timeline</span>
              </button>
              <span className="text-xs font-bold text-[#F5F5F7]">Thư viện Giọng đọc</span>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex overflow-hidden">
            <AdminVoiceLibraryPanel onNotify={showToast} />
          </div>
        </div>
      ) : sideTab === 'assets' || mobileSheetTab === 'assets' ? (
        <AssetsHubWorkspace
          activeSubTab={assetsSubTab}
          onChangeSubTab={setAssetsSubTab}
          onBackToTimeline={() => {
            setSideTab('inspector');
            setMobileSheetTab(null);
          }}
          hasActiveTemplate={hasActiveSessionTemplate}
          brandAssets={brandAssets}
          brandAssetFolders={brandAssetFolders}
          luts={luts}
          globalAdjustments={
            workingTemplate.globalColor?.adjustments ?? DEFAULT_COLOR_ADJUSTMENTS
          }
          globalLut={workingTemplate.globalColor?.lut}
          accessConfig={titleAccessConfig}
          hasSelectedTextComponent={
            hasActiveSessionTemplate && selectedComponent?.kind === 'text'
          }
          rhythmConfig={workingTemplate.rhythmConfig ?? DEFAULT_RHYTHM_CONFIG}
          components={workingTemplate.components}
          playheadTime={adminEditorStore.playheadTime}
          totalDuration={workingTemplate.totalDuration}
          mediaPool={Array.from(
            new Map(
              [...adminEditorStore.project.media, ...adminMediaPool, ...currentProject.media].map(
                (m) => [m.id, m]
              )
            ).values()
          )}
          onChangeRhythm={(nextRhythm) =>
            updateWorking((tpl) => ({
              ...tpl,
              rhythmConfig: nextRhythm,
            }))
          }
          onUpdateComponents={(nextComponents) => {
            updateWorking((tpl) => ({
              ...tpl,
              components: nextComponents,
            }));
            loadTemplateIntoEditorStore(
              workingTemplateRef.current,
              adminEditorStoreRef.current.project.media
            );
          }}
          onRegisterMediaAsset={(asset) => {
            setAdminMediaPool((prev) => [...prev, asset]);
            adminEditorStoreRef.current.addMediaAssets([asset]);
          }}
          onPersistBrandAudio={persistMediaAssetAsBrandAsset}
          onUpdateAccessConfig={async (patch) => {
            const next = await repoSetTitleTemplateAccessConfig(patch);
            titleAccessConfigRef.current = next;
            setTitleAccessConfig(next);
            if (patch.simpleColorGradingLutIds) {
              showToast('ok', 'Đã cập nhật danh sách 9 màu Color Grading cho người dùng.');
            } else if (patch.customTitleAnimations !== undefined) {
              showToast('ok', 'Đã cập nhật danh sách hiệu ứng chữ tùy chỉnh.');
            } else if (patch.titleAnimationOverrides !== undefined) {
              showToast('ok', 'Đã lưu thông số hiệu ứng chữ.');
            } else if (patch.deletedTitleAnimationIds !== undefined) {
              showToast('ok', 'Đã cập nhật danh sách hiệu ứng chữ khả dụng.');
            } else if (
              patch.titleAnimationAccessRules !== undefined ||
              patch.defaultTitleAnimationScope !== undefined
            ) {
              showToast('ok', 'Đã cập nhật phân quyền sử dụng hiệu ứng chữ.');
            } else if (patch.disabledTitleAnimationIds !== undefined) {
              showToast('ok', 'Đã cập nhật trạng thái hiển thị hiệu ứng chữ.');
            } else if (patch.userHasProAccess !== undefined) {
              showToast(
                'ok',
                next.userHasProAccess
                  ? 'Đã cấp quyền dùng tài nguyên nhóm Pro cho người dùng.'
                  : 'Đã khóa tài nguyên nhóm Pro đối với người dùng.'
              );
            } else if (patch.lutAccessRules || patch.defaultLutScope) {
              showToast('ok', 'Đã cập nhật phân quyền Màu & 3D Cube LUT.');
            } else if (patch.assetAccessRules || patch.defaultAssetScope) {
              showToast('ok', 'Đã cập nhật phân quyền tệp Kho Assets.');
            } else {
              showToast('ok', 'Đã cập nhật phân quyền Font chữ.');
            }
          }}
          onSaveAsset={async (asset) => {
            await repoSaveBrandAsset(asset);
            const nextAssets = [
              asset,
              ...brandAssetsRef.current.filter((a) => a.id !== asset.id),
            ];
            brandAssetsRef.current = nextAssets;
            setBrandAssets(nextAssets);
            showToast('ok', `Đã lưu tài nguyên "${asset.name}".`);
          }}
          onDeleteAsset={async (assetId) => {
            const target = brandAssetsRef.current.find((a) => a.id === assetId);
            await repoDeleteBrandAsset(assetId);
            if (target?.mediaType === 'font') {
              unregisterBrandFontAsset(assetId, target.fontFamily);
            }
            const nextAssets = brandAssetsRef.current.filter((a) => a.id !== assetId);
            brandAssetsRef.current = nextAssets;
            setBrandAssets(nextAssets);
          }}
          onSaveFolders={async (nextFolders) => {
            await repoSaveBrandAssetFolders(nextFolders);
            brandAssetFoldersRef.current = nextFolders;
            setBrandAssetFolders(nextFolders);
          }}
          onInsertAssetToTimeline={handleInsertBrandAssetToTimeline}
          onUploadLut={async (lut) => {
            await repoSaveCubeLut(lut);
            const nextLuts = [lut, ...lutsRef.current.filter((l) => l.id !== lut.id)];
            lutsRef.current = nextLuts;
            setLuts(nextLuts);
            showToast('ok', `Đã nạp LUT .cube "${lut.name}" (${lut.size}³).`);
          }}
          onDeleteLut={async (lutId) => {
            await repoDeleteCubeLut(lutId);
            const nextLuts = lutsRef.current.filter((l) => l.id !== lutId);
            lutsRef.current = nextLuts;
            setLuts(nextLuts);
          }}
          onChangeGlobalColor={(adjustments, lut) => {
            adminEditorStoreRef.current.setGlobalColor({ adjustments, lut });
          }}
          onNotify={showToast}
        />
      ) : sideTab === 'publish' ? (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          <div className="hidden lg:flex flex-1 min-w-0 min-h-0 bg-[#0B0C0E] overflow-hidden relative">
            <PreviewCanvas
              clips={adminEditorStore.project.clips}
              media={adminEditorStore.project.media}
              tracks={adminEditorStore.project.tracks}
              globalColor={adminEditorStore.project.globalColor}
              luts={luts}
              aspectRatio={adminEditorStore.project.aspectRatio}
              playheadTime={adminEditorStore.playheadTime}
              totalDuration={adminEditorStore.totalDuration}
              isPlaying={adminEditorStore.isPlaying}
              selectedClipIds={adminEditorStore.selectedClipIds}
              onSetPlayheadTime={adminEditorStore.setPlayheadTime}
              onSetIsPlaying={adminEditorStore.setIsPlaying}
              onSetAspectRatio={adminEditorStore.setAspectRatio}
              onSelectClip={(clipId) =>
                adminEditorStore.setSelectedClipIds(clipId ? [clipId] : [])
              }
              onUpdateClipPosition={(clipId, x, y, recordHistory) =>
                adminEditorStore.updateClip(clipId, { x, y }, recordHistory)
              }
              onUpdateClipPatch={(clipId, patch, recordHistory) =>
                adminEditorStore.updateClip(clipId, patch, recordHistory)
              }
              onOpenTextProperties={(clip) => {
                adminEditorStore.setSelectedClipIds([clip.id]);
                setSideTab('inspector');
                setMobileSheetTab(null);
              }}
              compactMobile
              hideHeader
              ultraCompactBar
              allowDragLocked
            />
          </div>

          <aside className="flex-1 lg:flex-none lg:w-[410px] xl:w-[440px] lg:h-full shrink-0 lg:border-l border-white/10 bg-[#14161B] flex flex-col overflow-hidden">
            <div className="px-3.5 py-2.5 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <Rocket className="w-4 h-4 text-[#D4A359] shrink-0" />
                <div className="text-xs font-bold text-[#F5F5F7] truncate">
                  Phân quyền & Xuất bản Template
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {validation.errors.length > 0 && (
                  <span className="text-[11px] font-mono-tabular font-semibold text-red-400">
                    {validation.errors.length} lỗi
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setSideTab('inspector');
                    setMobileSheetTab(null);
                  }}
                  className="px-2 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[11px] font-medium text-[#E2E8F0] inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft className="w-3 h-3 text-[#D4A359]" />
                  <span>Timeline</span>
                </button>
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-hidden">
              <TemplateValidationVersionDrawer
                template={workingTemplate}
                validation={validation}
                versions={versions}
                luts={luts}
                titleTemplates={titleTemplates}
                onSelectComponent={(id) => {
                  const clipId = findProjectClipIdForComponent(
                    adminEditorStoreRef.current.project.clips,
                    id
                  );
                  if (clipId) {
                    adminEditorStoreRef.current.setSelectedClipIds([clipId]);
                    const targetClip = adminEditorStoreRef.current.project.clips.find(
                      (c) => c.id === clipId
                    );
                    if (
                      targetClip &&
                      (adminEditorStoreRef.current.playheadTime < targetClip.startTime ||
                        adminEditorStoreRef.current.playheadTime >
                          targetClip.startTime + targetClip.duration)
                    ) {
                      adminEditorStoreRef.current.setPlayheadTime(
                        roundTime(
                          targetClip.startTime + Math.min(0.2, targetClip.duration * 0.25)
                        )
                      );
                    }
                  }
                  setSelectedCompId(id);
                  setSideTab('inspector');
                  setMobileSheetTab(null);
                }}
                onChangeStatusAndPublishing={(status, publishing) =>
                  updateWorking((tpl) => ({
                    ...tpl,
                    status,
                    publishing,
                  }))
                }
                onChangeSimpleEditorConfig={(simpleEditorConfig) =>
                  updateWorking((tpl) => ({
                    ...tpl,
                    simpleEditorConfig,
                  }))
                }
                onSaveVersionSnapshot={async (note) => {
                  await handleSaveTemplate(note, true);
                }}
                onRestoreVersion={async (snap) => {
                  const restored = await repoRestoreTemplateVersion(snap);
                  hasDirtyEditsRef.current = false;
                  syncWorkingTemplate(restored, true);
                  loadTemplateIntoEditorStore(restored);
                  setUndoStack([]);
                  setRedoStack([]);
                  setCustomTemplates((prev) => [
                    restored,
                    ...prev.filter((t) => t.id !== restored.id),
                  ]);
                  const nextVers = await repoListTemplateVersions(restored.id);
                  setVersions(nextVers);
                  showToast('ok', `Đã khôi phục cấu trúc từ phiên bản v${snap.version}.`);
                }}
                onPublishTemplate={handlePublishTemplate}
                onBulkLockAction={handleBulkLockAction}
                onChangeComponentPermission={handleQuickChangePermission}
                onOpenTitleEffectsManager={() => {
                  adminEditorStore.setIsPlaying(false);
                  setMobileSheetTab(null);
                  setSideTab('assets');
                  setAssetsSubTab('effects');
                }}
              />
            </div>
          </aside>
        </div>
      ) : (
        <EditorWorkspace
          store={adminEditorStore}
          brandKit={activeBrandKit}
          onUpdateBrandKit={handleBrandKitChange}
          active={isAdmin && sideTab === 'inspector' && !isAdminMusicSyncOpen && !isAdminExportOpen}
          luts={luts}
          onNotify={(msg) => showToast('ok', msg)}
          onOpenExport={() => {
            adminEditorStore.setIsPlaying(false);
            setAdminExportProjectOverride(null);
            setAdminExportResolutionOverride(null);
            setIsAdminExportOpen(true);
          }}
          onOpenAssetsManager={() => {
            adminEditorStore.setIsPlaying(false);
            setSideTab('assets');
            setAssetsSubTab('files');
            setMobileSheetTab(null);
          }}
          onOpenMusicSync={() => {
            adminEditorStore.setIsPlaying(false);
            setIsAdminMusicSyncOpen(true);
          }}
        />
      )}

      {/* Shared Intro & Outro Builder Modal */}
      <IntroOutroBuilderModal
        isOpen={introOutroModalOpen}
        presets={presets}
        brandAssets={brandAssets}
        activeIntroPresetId={workingTemplate.introOutro.introPresetId}
        activeOutroPresetId={workingTemplate.introOutro.outroPresetId}
        onClose={() => setIntroOutroModalOpen(false)}
        onSavePreset={async (preset) => {
          await repoSaveIntroOutroPreset(preset);
          const nextPresets = [preset, ...presetsRef.current.filter((p) => p.id !== preset.id)];
          presetsRef.current = nextPresets;
          setPresets(nextPresets);
          showToast('ok', `Đã lưu preset "${preset.name}" (v${preset.version}).`);
        }}
        onDeletePreset={async (id) => {
          await repoDeleteIntroOutroPreset(id);
          const nextPresets = presetsRef.current.filter((p) => p.id !== id);
          presetsRef.current = nextPresets;
          setPresets(nextPresets);
        }}
        onApplyPresetToTemplate={handleApplyIntroOutroPreset}
      />

      {/* Change Admin PIN Modal */}
      {showChangePin && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <form
            onSubmit={handleChangePinSubmit}
            className="w-full max-w-sm rounded-2xl bg-[#14161B] border border-white/12 p-5 space-y-4"
          >
            <div className="text-sm font-display font-bold text-[#F5F5F7]">
              Đổi mã PIN Quản trị viên
            </div>
            {pinChangeMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200">
                {pinChangeMsg}
              </div>
            )}
            <label className="block text-xs">
              <span className="text-[#9CA3AF] block mb-1">Mã PIN hiện tại</span>
              <input
                type="password"
                value={curPin}
                onChange={(e) => setCurPin(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
              />
            </label>
            <label className="block text-xs">
              <span className="text-[#9CA3AF] block mb-1">Mã PIN mới (tối thiểu 4 ký tự)</span>
              <input
                type="password"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
              />
            </label>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowChangePin(false);
                  setPinChangeMsg(null);
                }}
                className="min-h-[38px] px-3 rounded-xl bg-[#1B1E25] border border-white/10 text-xs text-[#E5E7EB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="min-h-[38px] px-4 rounded-xl bg-[#D4A359] text-xs font-bold text-[#0B0C0E] cursor-pointer"
              >
                Lưu PIN mới
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Open Template Picker Modal */}
      {openTemplateModalOpen && (
        <div
          className="fixed inset-0 z-[85] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => setOpenTemplateModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85vh] bg-[#14161B] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FolderOpen className="w-4 h-4 text-[#D4A359] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                    Mở Template để chỉnh sửa
                  </h3>
                  <p className="text-[11px] text-[#9CA3AF] truncate font-mono-tabular">
                    {customTemplates.length} mẫu tùy chỉnh · {BUILT_IN_TEMPLATES.length} mẫu hệ thống
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setOpenTemplateModalOpen(false)}
                aria-label="Đóng hộp thoại mở mẫu"
                className="w-8 h-8 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 border-b border-white/10 bg-[#111317]/60 flex flex-col sm:flex-row sm:items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-0">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  autoFocus
                  value={openTemplateQuery}
                  onChange={(e) => setOpenTemplateQuery(e.target.value)}
                  placeholder="Tìm theo tên mẫu hoặc mã mẫu..."
                  className="w-full min-h-[36px] pl-9 pr-3 rounded-lg bg-[#0B0C0E] border border-white/10 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                />
              </div>
              <div className="flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10 shrink-0 overflow-x-auto max-w-full">
                {(
                  [
                    { id: 'all', label: `Tất cả (${allAvailableTemplates.length})` },
                    { id: 'custom', label: `Đã lưu (${customTemplates.length})` },
                    { id: 'builtin', label: `Hệ thống (${BUILT_IN_TEMPLATES.length})` },
                    { id: 'scripts', label: `Home Kịch bản (${ALL_CINEMATIC_SCRIPTS.length})` },
                  ] as const
                ).map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => setOpenTemplateSource(src.id)}
                    className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                      openTemplateSource === src.id
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
              {(() => {
                const q = openTemplateQuery.trim().toLowerCase();
                const homeOverrides = titleAccessConfig.homeTemplateOverrides ?? {};

                if (openTemplateSource === 'scripts') {
                  const scripts = ALL_CINEMATIC_SCRIPTS.filter((sc) => {
                    if (!q) return true;
                    return (
                      sc.name.toLowerCase().includes(q) ||
                      sc.theme.toLowerCase().includes(q) ||
                      sc.aspectRatio.toLowerCase().includes(q)
                    );
                  });
                  if (scripts.length === 0) {
                    return (
                      <div className="py-10 text-center text-xs text-[#9CA3AF]">
                        Không tìm thấy kịch bản nào phù hợp.
                      </div>
                    );
                  }
                  return (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {scripts.map((sc) => {
                        const isHomeAllowed = homeOverrides[sc.id] !== false;
                        return (
                          <div
                            key={sc.id}
                            className="p-3 rounded-xl border bg-[#0B0C0E] border-white/10 space-y-2 flex flex-col justify-between"
                          >
                            <div className="space-y-1">
                              <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                                {sc.name}
                              </div>
                              <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF] flex items-center gap-1.5 flex-wrap">
                                <span>{sc.aspectRatio}</span>
                                <span aria-hidden="true">·</span>
                                <span>{Math.round(sc.totalDuration)}s</span>
                                <span aria-hidden="true">·</span>
                                <span>{sc.scenes.length} cảnh</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleToggleHomeVisibilityForScript(sc.id, sc.name)}
                              className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                                isHomeAllowed
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                                  : 'bg-white/[0.04] border-white/12 text-[#9CA3AF] hover:text-[#F5F5F7]'
                              }`}
                            >
                              <Home className="w-3 h-3 shrink-0" />
                              <span>{isHomeAllowed ? 'Hiển thị trên Home' : 'Đang ẩn khỏi Home'}</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  );
                }

                const list = allAvailableTemplates.filter((t) => {
                  if (openTemplateSource === 'custom' && t.isBuiltIn) return false;
                  if (openTemplateSource === 'builtin' && !t.isBuiltIn) return false;
                  if (!q) return true;
                  return (
                    t.name.toLowerCase().includes(q) ||
                    (t.templateCode || '').toLowerCase().includes(q) ||
                    (t.description || '').toLowerCase().includes(q)
                  );
                });
                if (list.length === 0) {
                  return (
                    <div className="py-10 text-center text-xs text-[#9CA3AF]">
                      Không tìm thấy mẫu nào phù hợp.
                    </div>
                  );
                }
                return (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {list.map((tpl) => {
                      const isActiveOpened =
                        hasActiveSessionTemplate && tpl.id === workingTemplate.id;
                      const isPublishedPublic =
                        tpl.status === 'published' &&
                        tpl.publishing?.visibility !== 'admin_only';
                      const hasOverride = Object.prototype.hasOwnProperty.call(
                        homeOverrides,
                        tpl.id
                      );
                      const homeToggleOn = tpl.isBuiltIn
                        ? homeOverrides[tpl.id] !== false
                        : hasOverride
                        ? homeOverrides[tpl.id] !== false
                        : tpl.publishing?.isHomeFeatured !== false;
                      const canAppearOnHome = isPublishedPublic && homeToggleOn;
                      return (
                        <div
                          key={tpl.id}
                          className={`p-3 rounded-xl border transition-colors space-y-2 flex flex-col justify-between ${
                            isActiveOpened
                              ? 'bg-[#D4A359]/14 border-[#D4A359]'
                              : 'bg-[#0B0C0E] hover:bg-[#171A21] border-white/10 hover:border-white/25'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => handleSelectTemplate(tpl.id)}
                            className="text-left cursor-pointer space-y-1.5 w-full"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                                {tpl.name}
                              </div>
                              <span className="text-[10px] font-mono-tabular text-[#D4A359] shrink-0">
                                {tpl.isBuiltIn ? 'Hệ thống' : `v${tpl.version ?? 1}`}
                              </span>
                            </div>
                            {tpl.description && (
                              <p className="text-[11px] text-[#9CA3AF] truncate">
                                {tpl.description}
                              </p>
                            )}
                            <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF] flex items-center gap-1.5 flex-wrap">
                              <span>{tpl.templateCode || 'TL'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{tpl.aspectRatio}</span>
                              <span aria-hidden="true">·</span>
                              <span>{tpl.fps}fps</span>
                              <span aria-hidden="true">·</span>
                              <span>{tpl.totalDuration}s</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {tpl.status === 'published' ? 'Đã xuất bản' : 'Bản nháp'}
                              </span>
                            </div>
                          </button>
                          <div className="pt-1 border-t border-white/6 flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() => void handleToggleHomeVisibilityForTemplate(tpl)}
                              className={`min-h-[28px] px-2.5 rounded-lg border text-[10.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                                canAppearOnHome
                                  ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25'
                                  : homeToggleOn && !isPublishedPublic
                                  ? 'bg-amber-500/12 border-amber-500/30 text-amber-200 hover:bg-amber-500/20'
                                  : 'bg-white/[0.04] border-white/12 text-[#9CA3AF] hover:text-[#F5F5F7]'
                              }`}
                              title={
                                !isPublishedPublic
                                  ? 'Mẫu chưa xuất bản hoặc đang giới hạn Admin'
                                  : undefined
                              }
                            >
                              <Home className="w-3 h-3 shrink-0" />
                              <span>
                                {!homeToggleOn
                                  ? 'Ẩn khỏi Home'
                                  : !isPublishedPublic
                                  ? 'Chờ xuất bản'
                                  : 'Hiển thị Home'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectTemplate(tpl.id)}
                              className="text-[11px] font-semibold text-[#D4A359] hover:underline cursor-pointer"
                            >
                              Mở chỉnh sửa
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                );
              })()}
            </div>

            <div className="px-4 py-2.5 border-t border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => importJsonInputRef.current?.click()}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Nhập file .json</span>
                </button>
                <button
                  type="button"
                  disabled={currentProject.clips.length === 0}
                  onClick={() => {
                    void handleImportFromProject();
                  }}
                  className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderInput className="w-3.5 h-3.5 text-sky-300" />
                  <span>Nhập từ Timeline</span>
                </button>
              </div>
              <button
                type="button"
                onClick={handleCreateBlank}
                className="min-h-[34px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Create New</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {isAdminMusicSyncOpen && (
        <div className="fixed inset-0 z-[90] bg-[#0B0C0E] flex flex-col overflow-hidden">
          <MusicSyncWorkspace
            project={adminEditorStore.project}
            onImportMediaAssets={handleImportMediaForAdminMusicSync}
            onRemoveMediaAsset={adminEditorStore.removeMediaAsset}
            onApplySequence={handleApplyAdminMusicSyncSequence}
            onExportPreview={(compiledProject, resolution) => {
              adminEditorStore.setIsPlaying(false);
              setAdminExportProjectOverride(compiledProject);
              setAdminExportResolutionOverride(resolution ?? '1080p');
              setIsAdminExportOpen(true);
            }}
            onOpenManageRhythmProfiles={() => {
              setIsAdminMusicSyncOpen(false);
              setSideTab('setting');
              setSettingSubTab('rhythm');
            }}
            onBackToEditor={() => {
              setIsAdminMusicSyncOpen(false);
              setSideTab('inspector');
            }}
            onNotify={(msg) => showToast('ok', msg)}
          />
        </div>
      )}

      <ExportModal
        isOpen={isAdminExportOpen}
        project={adminExportProjectOverride ?? adminEditorStore.project}
        initialResolution={adminExportResolutionOverride ?? '1080p'}
        onChangeAspectRatio={(ratio) => {
          if (adminExportProjectOverride) {
            setAdminExportProjectOverride((prev) =>
              prev ? { ...prev, aspectRatio: ratio } : prev
            );
          } else {
            adminEditorStore.setAspectRatio(ratio);
          }
        }}
        onClose={() => {
          setIsAdminExportOpen(false);
          setAdminExportProjectOverride(null);
          setAdminExportResolutionOverride(null);
        }}
      />
    </div>
  );
};
