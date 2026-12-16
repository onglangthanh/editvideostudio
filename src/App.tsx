import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  Home,
  LogIn,
  UserCheck,
} from 'lucide-react';
import { DEFAULT_TRACKS, createEmptyProject, useProjectStore } from './hooks/useProjectStore';
import { DEFAULT_BRAND_KIT } from './brand-kit/brandKitDefaults';
import {
  listBrandAssetsFromDb,
  loadBrandKitFromDb,
  saveBrandKitToDb,
  saveProjectToDb,
  subscribeBrandAssetsChange,
} from './project-manager/indexedDbStorage';
import {
  syncDedicatedOverlayFoldersFromDrive,
  syncPublicDriveToLocal,
} from './cloud-sync/googleDriveSync';
import { registerBrandFontAssetsBatch } from './utils/brandFontRegistry';
import {
  AspectRatio,
  BrandKitConfig,
  MediaAsset,
  ProjectState,
  TextClip,
  TimelineClip,
} from './types/studio';
import {
  BrandAssetItem,
  DEFAULT_STARTUP_SPLASH_CONFIG,
  StartupSplashConfig,
  VideoTemplateDefinition,
  WorkspaceViewMode,
} from './types/template';
import { TopToolbar } from './components/TopToolbar';
import { HomeTemplatesHub } from './components/HomeTemplatesHub';
import { AuthLoginModal } from './components/AuthLoginModal';
import { StartupSplashOverlay } from './components/StartupSplashOverlay';
import {
  EditorLeftTab,
  EditorMobileSheet,
  EditorWorkspace,
} from './components/EditorWorkspace';
import { ProjectModal } from './components/ProjectModal';
import { ExportModal } from './export/ExportModal';
import { TemplateStudioView } from './template-studio/TemplateStudioView';
import {
  StudioSessionInfo,
  getStudioSessionInfo,
  initializeAuthSession,
  readCachedAppThemeSync,
  readCachedStartupSplashConfigSync,
  repoGetTitleTemplateAccessConfig,
  repoLoadAppThemeConfig,
  repoLoadStartupSplashConfig,
  subscribeAppThemeConfig,
  subscribeStudioSession,
} from './template-studio/templateRepository';
import { applyAppThemeToDocument } from './theme-system/appThemeConfig';
import {
  clearPersistedSessionArtifacts,
  loadPersistedWorkspaceMode,
  savePersistedWorkspaceMode,
} from './template-studio/templateDraftPersistence';
import { AdminControlCenter } from './template-admin/AdminControlCenter';
import { createMediaAssetFromFile } from './utils/mediaProbe';
import { generateId, getResolutionForAspectRatio, roundTime } from './utils/timecode';
import {
  clearMusicSyncAnalysisCache,
  clearMusicSyncPreviewDraft,
} from './music-sync/cacheStorage';
import { EditingStyle, GeneratedMusicSyncSequence } from './music-sync/types';
import { ExportResolutionPreset } from './render-engine/types';
import {
  SuperEditorSectionTab,
  SuperEditorWorkspace,
} from './super-editor/SuperEditorWorkspace';
import {
  MotionAssetSubTab,
  MotionAssetsWorkspace,
} from './unified-motion/MotionAssetsWorkspace';
import type { MotionTitlePlacement } from './motion-title-studio/MotionTitleStudioWorkspace';
import { MotionTitleClipPayload } from './motion-title-studio/types';
import { initializeMotionTitleRepository } from './motion-title-studio/motionTitleRepository';
import { initializeMotionTemplateRepository } from './motion-studio/motionTemplateRepository';
import { fetchPublicTransitionGovernance } from './transitions/transitionClient';
import { Gallery3DWorkspace } from './photo-gallery-3d/Gallery3DWorkspace';

const WORKSPACE_BACK_LABELS: Record<'home' | WorkspaceViewMode, string> = {
  home: 'Trang chủ',
  editor: 'Timeline',
  templates: 'Quick Auto',
  music_sync: 'Pro Cut',
  super_editor: 'Pro Cut',
  motion_assets: 'Motion Assets',
  motion_studio: 'Motion Assets',
  motion_title: 'Motion Assets',
  photo_gallery_3d: '3D Gallery',
  admin: 'Admin',
};

export default function App() {
  const store = useProjectStore();
  const [hasEnteredWorkspace, setHasEnteredWorkspace] = useState<boolean>(false);
  const [workspaceMode, setWorkspaceModeState] = useState<WorkspaceViewMode>('editor');
  const [superEditorInitialTab, setSuperEditorInitialTab] =
    useState<SuperEditorSectionTab>('assets');
  const [superEditorVisitKey, setSuperEditorVisitKey] = useState(0);
  const [workspaceHistory, setWorkspaceHistory] = useState<
    Array<'home' | WorkspaceViewMode>
  >([]);
  const [leftTab, setLeftTab] = useState<EditorLeftTab>('media');
  const [mobileSheet, setMobileSheet] = useState<EditorMobileSheet>('none');
  const [isProjectModalOpen, setIsProjectModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [exportProjectOverride, setExportProjectOverride] = useState<ProjectState | null>(null);
  const [exportResolutionOverride, setExportResolutionOverride] =
    useState<ExportResolutionPreset | null>(null);
  const [brandKit, setBrandKit] = useState<BrandKitConfig>(DEFAULT_BRAND_KIT);
  const [homeFooterTab, setHomeFooterTab] = useState<'templates' | 'create'>('templates');
  const [directEditTemplate, setDirectEditTemplate] =
    useState<VideoTemplateDefinition | null>(null);
  const initialCachedSplash = useMemo(
    () => readCachedStartupSplashConfigSync() ?? DEFAULT_STARTUP_SPLASH_CONFIG,
    []
  );
  const [startupSplashConfig, setStartupSplashConfig] =
    useState<StartupSplashConfig>(initialCachedSplash);
  const [startupBrandAssets, setStartupBrandAssets] = useState<BrandAssetItem[]>([]);
  const [isStartupReady, setIsStartupReady] = useState(false);
  const [splashState, setSplashState] = useState<'visible' | 'done'>(
    initialCachedSplash.enabled ? 'visible' : 'done'
  );
  const [isPreviewFull, setIsPreviewFull] = useState(false);
  const [canvasZoom, setCanvasZoom] = useState<'fit' | number>('fit');
  const [studioSession, setStudioSession] = useState<StudioSessionInfo>(() =>
    getStudioSessionInfo()
  );
  const [isLoginModalOpen, setIsLoginModalOpen] = useState(false);
  const [bottomToast, setBottomToast] = useState<string | null>(null);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const toastTimerRef = useRef<number | null>(null);
  const hasEnteredWorkspaceRef = useRef(false);
  hasEnteredWorkspaceRef.current = hasEnteredWorkspace;
  const didInitialAdminRouteRef = useRef(false);

  useEffect(() => {
    const cachedTheme = readCachedAppThemeSync();
    if (cachedTheme) {
      applyAppThemeToDocument(cachedTheme);
    }
    void repoLoadAppThemeConfig().catch(() => {});
    const unsubTheme = subscribeAppThemeConfig((nextTheme) => {
      applyAppThemeToDocument(nextTheme);
    });
    void clearPersistedSessionArtifacts();
    void clearMusicSyncAnalysisCache();
    void clearMusicSyncPreviewDraft();
    void fetchPublicTransitionGovernance();
    void initializeMotionTitleRepository();
    void initializeMotionTemplateRepository();
    const persistedMode = loadPersistedWorkspaceMode();
    if (persistedMode === 'music_sync') {
      savePersistedWorkspaceMode('editor');
    }
    const unsub = subscribeStudioSession((next) => {
      setStudioSession(next);
      setWorkspaceModeState((currMode) => {
        if (currMode === 'admin' && !next.isAdmin) {
          savePersistedWorkspaceMode('editor');
          return 'editor';
        }
        return currMode;
      });
    });
    return () => {
      unsub();
      unsubTheme();
    };
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  const showBottomToast = (msg: string) => {
    setBottomToast(msg);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setBottomToast(null);
    }, 2600);
  };

  const setWorkspaceMode = useCallback(
    (mode: WorkspaceViewMode, options?: { pushHistory?: boolean; resetHistoryFromHome?: boolean }) => {
      if (mode === 'admin' && !getStudioSessionInfo().isAdmin) {
        setIsLoginModalOpen(true);
        return;
      }
      setIsPreviewFull(false);
      if (options?.resetHistoryFromHome) {
        setWorkspaceHistory(['home']);
      } else if (options?.pushHistory !== false && hasEnteredWorkspace && mode !== workspaceMode) {
        setWorkspaceHistory((prev) => [...prev.slice(-14), workspaceMode]);
      }
      setWorkspaceModeState(mode);
      savePersistedWorkspaceMode(mode);
    },
    [hasEnteredWorkspace, workspaceMode]
  );

  const goBackFromWorkspace = useCallback(() => {
    store.setIsPlaying(false);
    setIsPreviewFull(false);
    setMobileSheet('none');

    if (workspaceHistory.length === 0) {
      setDirectEditTemplate(null);
      setHasEnteredWorkspace(false);
      return;
    }

    const previous = workspaceHistory[workspaceHistory.length - 1];
    const nextHistory = workspaceHistory.slice(0, -1);
    setWorkspaceHistory(nextHistory);

    if (previous === 'home') {
      setDirectEditTemplate(null);
      setHasEnteredWorkspace(false);
      return;
    }

    if (previous === 'admin' && !getStudioSessionInfo().isAdmin) {
      setHasEnteredWorkspace(false);
      return;
    }

    setWorkspaceModeState(previous);
    savePersistedWorkspaceMode(previous);
  }, [store, workspaceHistory]);

  const previousScreen = workspaceHistory[workspaceHistory.length - 1] ?? 'home';
  const previousBackLabel = WORKSPACE_BACK_LABELS[previousScreen] || 'Quay lại';

  const handleStartNewEdit = () => {
    void clearPersistedSessionArtifacts();
    setDirectEditTemplate(null);
    store.loadProjectState(createEmptyProject());
    setWorkspaceMode('editor', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleOpenSavedProject = (proj: ProjectState) => {
    void clearPersistedSessionArtifacts();
    setDirectEditTemplate(null);
    store.loadProjectState(proj);
    setWorkspaceMode('editor', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleEnterTemplates = async () => {
    store.setIsPlaying(false);
    setDirectEditTemplate(null);
    await clearPersistedSessionArtifacts().catch(() => {});
    setWorkspaceMode('templates', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleSelectTemplateForEdit = async (template: VideoTemplateDefinition) => {
    store.setIsPlaying(false);
    await clearPersistedSessionArtifacts().catch(() => {});
    setDirectEditTemplate(template);
    setWorkspaceMode('templates', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleEnterMusicSync = () => {
    store.setIsPlaying(false);
    setDirectEditTemplate(null);
    setSuperEditorInitialTab('auto_beat');
    setWorkspaceMode('super_editor', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleEnterSuperEditor = () => {
    store.setIsPlaying(false);
    setDirectEditTemplate(null);
    setSuperEditorInitialTab('assets');
    setSuperEditorVisitKey((k) => k + 1);
    setWorkspaceMode('super_editor', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleLoginSuccessRoute = useCallback(
    (sess: StudioSessionInfo) => {
      if (!sess.isAdmin) return;
      didInitialAdminRouteRef.current = true;
      store.setIsPlaying(false);
      setDirectEditTemplate(null);
      setSuperEditorInitialTab('assets');
      setSuperEditorVisitKey((k) => k + 1);
      setWorkspaceHistory(['home']);
      setWorkspaceModeState('super_editor');
      savePersistedWorkspaceMode('super_editor');
      setHasEnteredWorkspace(true);
      showBottomToast('Đã đăng nhập Admin — chuyển tới Pro Cut.');
    },
    [store]
  );

  const [motionAssetsVisitKey, setMotionAssetsVisitKey] = useState(0);
  const [motionAssetsSubTab, setMotionAssetsSubTab] =
    useState<MotionAssetSubTab>('title_animation');

  const handleEnterMotionAssets = (subTab: MotionAssetSubTab = 'title_animation') => {
    store.setIsPlaying(false);
    setDirectEditTemplate(null);
    setMotionAssetsSubTab(subTab);
    setMotionAssetsVisitKey((k) => k + 1);
    setWorkspaceMode('motion_assets', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleEnterMotionStudio = () => {
    handleEnterMotionAssets('motion_graphic');
  };

  const handleEnterMotionTitleStudio = () => {
    handleEnterMotionAssets('title_animation');
  };

  const handleEnterPhotoGallery3D = () => {
    store.setIsPlaying(false);
    setDirectEditTemplate(null);
    setWorkspaceMode('photo_gallery_3d', { resetHistoryFromHome: true });
    setHasEnteredWorkspace(true);
  };

  const handleApplyMotionTitleToTimeline = (
    payload: MotionTitleClipPayload,
    placement: MotionTitlePlacement
  ) => {
    const inserted = store.addMotionTitleClip(payload, placement);
    store.setIsPlaying(false);
    store.setPlayheadTime(
      roundTime(inserted.startTime + Math.min(1.0, inserted.duration * 0.4))
    );
    setWorkspaceMode('editor');
    setHasEnteredWorkspace(true);
    showBottomToast(
      `Đã chèn Motion Title "${payload.templateSnapshot.name}" vào Timeline (${inserted.duration.toFixed(1)}s).`
    );
  };

  const handleExportStandaloneMotionTitle = (payload: MotionTitleClipPayload) => {
    const now = Date.now();
    const dur = roundTime(Math.max(0.5, payload.templateSnapshot.duration || 4));
    const firstText =
      Object.values(payload.userValues || {}).find((v) => v && v.trim().length > 0) ||
      payload.templateSnapshot.name;
    const projectRatio: AspectRatio =
      payload.aspectRatio === '9:16' || payload.aspectRatio === '1:1'
        ? payload.aspectRatio
        : '16:9';
    const exportResolution =
      payload.aspectRatio === 'custom' && payload.customDimensions
        ? payload.customDimensions
        : getResolutionForAspectRatio(projectRatio);
    const clip: TextClip = {
      id: generateId('mt_exp'),
      trackId: 'track_text',
      type: 'text',
      name: payload.templateSnapshot.name,
      startTime: 0,
      duration: dur,
      inPoint: 0,
      outPoint: dur,
      text: firstText,
      presetId: 'main_title',
      fontFamily: 'Be Vietnam Pro',
      fontSize: 48,
      fontWeight: '700',
      color: '#F5F5F7',
      textAlign: 'center',
      x: 50,
      y: 50,
      maxWidthPercent: 90,
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      motionTitle: payload,
    };
    const standaloneProject: ProjectState = {
      id: generateId('proj_mt'),
      name: payload.templateSnapshot.name || 'Motion Title Export',
      aspectRatio: projectRatio,
      fps: payload.templateSnapshot.fps || 30,
      resolution: exportResolution,
      tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
      clips: [clip],
      media: [],
      createdAt: now,
      updatedAt: now,
    };
    handleExportTemplateProject(standaloneProject, '1080p');
  };

  const handleImportMediaForMusicSync = useCallback(
    async (files: FileList | File[]): Promise<MediaAsset[]> => {
      const arr = Array.from(files);
      const loaded: MediaAsset[] = [];
      const failedNames: string[] = [];
      for (const file of arr) {
        try {
          const asset = await createMediaAssetFromFile(file, true);
          loaded.push(asset);
        } catch {
          failedNames.push(file.name);
        }
      }
      if (loaded.length > 0) {
        store.addMediaAssets(loaded);
      }
      if (failedNames.length > 0) {
        showBottomToast(
          `Không thể đọc ${failedNames.length} tệp (${failedNames.slice(0, 2).join(', ')}${
            failedNames.length > 2 ? '...' : ''
          }). Hãy kiểm tra định dạng video/audio.`
        );
      }
      return loaded;
    },
    [store, showBottomToast]
  );

  const handleApplyMusicSyncSequence = useCallback(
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
      const existingCount = (store.project.sequences || []).filter(
        (s) => s.source === seqSource
      ).length;
      const seqName = isRhythm
        ? `Rhythm Sequence ${existingCount + 1} (${styleLabelMap[sequence.editingStyle]})`
        : `Music Sync ${existingCount + 1} (${styleLabelMap[sequence.editingStyle]})`;
      store.applyMusicSyncSequence({
        name: seqName,
        aspectRatio: sequence.aspectRatio,
        clips: compiled.clips,
        extraMedia: extraAssetsToEnsure,
        source: seqSource,
      });
      setWorkspaceMode('editor');
      showBottomToast(`Đã tạo Sequence mới "${seqName}" trên Timeline (Undo để hoàn tác).`);
    },
    [store]
  );

  const handleEnterAdmin = () => {
    store.setIsPlaying(false);
    if (!getStudioSessionInfo().isAdmin) {
      setIsLoginModalOpen(true);
      return;
    }
    setWorkspaceMode(
      'admin',
      hasEnteredWorkspace ? { pushHistory: true } : { resetHistoryFromHome: true }
    );
    setHasEnteredWorkspace(true);
  };

  const handleBackToHome = () => {
    store.setIsPlaying(false);
    setIsPreviewFull(false);
    setMobileSheet('none');
    setDirectEditTemplate(null);
    setHomeFooterTab('templates');
    setHasEnteredWorkspace(false);
    setWorkspaceHistory([]);
    setWorkspaceModeState('editor');
    store.loadProjectState(createEmptyProject());
    void clearPersistedSessionArtifacts();
  };

  const handleBottomLibraryClick = () => {
    store.setIsPlaying(false);
    setIsPreviewFull(false);
    if (workspaceMode !== 'editor') {
      setWorkspaceMode('editor');
    }
    if (!isDesktop) {
      setMobileSheet((prev) => (prev === 'media' ? 'none' : 'media'));
    } else {
      setLeftTab('media');
    }
  };

  const handleBottomFinishClick = () => {
    store.setIsPlaying(false);
    setIsPreviewFull(false);
    if (store.project.clips.length === 0) {
      showBottomToast('Hãy thêm video từ Thư Viện trước khi hoàn tất.');
      return;
    }
    setExportProjectOverride(null);
    setExportResolutionOverride(null);
    setIsExportModalOpen(true);
  };

  // Atomic single-shot hydration of Auth Session, Brand Kit, Brand Assets, Custom Fonts & Startup Splash Config
  useEffect(() => {
    let active = true;
    (async () => {
      const safetyTimer = new Promise<null>((resolve) =>
        window.setTimeout(() => resolve(null), 450)
      );

      try {
        const hydrationWork = (async () => {
          const [sess, saved, assets, splashCfg] = await Promise.all([
            initializeAuthSession().catch(() => getStudioSessionInfo()),
            loadBrandKitFromDb().catch(() => null),
            listBrandAssetsFromDb().catch(() => [] as BrandAssetItem[]),
            repoLoadStartupSplashConfig().catch(() => initialCachedSplash),
            repoGetTitleTemplateAccessConfig().catch(() => null),
          ]);
          if (assets.length > 0) {
            await registerBrandFontAssetsBatch(assets).catch(() => {});
          }
          return { sess, saved, assets, splashCfg };
        })();

        const result = await Promise.race([hydrationWork, safetyTimer]);
        if (!active) return;

        if (result) {
          setStudioSession(result.sess);
          if (result.saved) {
            setBrandKit(result.saved);
          }
          setStartupBrandAssets(result.assets);
          setStartupSplashConfig(result.splashCfg);
          setSplashState(result.splashCfg.enabled ? 'visible' : 'done');
          if (
            result.sess.isAdmin &&
            !didInitialAdminRouteRef.current &&
            !hasEnteredWorkspaceRef.current
          ) {
            didInitialAdminRouteRef.current = true;
            setDirectEditTemplate(null);
            setSuperEditorInitialTab('assets');
            setSuperEditorVisitKey((k) => k + 1);
            setWorkspaceHistory(['home']);
            setWorkspaceModeState('super_editor');
            savePersistedWorkspaceMode('super_editor');
            setHasEnteredWorkspace(true);
          }
        }
      } catch {
        // Fallback to cached splash config
      } finally {
        if (active) {
          setIsStartupReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [initialCachedSplash]);

  // Subscribe to Brand Assets updates (e.g. background Google Drive sync)
  useEffect(() => {
    return subscribeBrandAssetsChange(() => {
      listBrandAssetsFromDb()
        .then(async (assets) => {
          setStartupBrandAssets(assets);
          if (assets.length > 0) {
            await registerBrandFontAssetsBatch(assets).catch(() => {});
          }
        })
        .catch(() => {});
    });
  }, []);

  // Automatically check and sync new/updated resources from public Google Drive folders on startup
  useEffect(() => {
    if (!isStartupReady) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void (async () => {
        let totalAdded = 0;
        let totalUpdated = 0;
        let totalRemoved = 0;
        try {
          const res = await syncPublicDriveToLocal({ silentIfUnconfigured: true });
          if (!active) return;
          if (res.status === 'synced') {
            totalAdded += res.addedCount;
            totalUpdated += res.updatedCount;
            totalRemoved += res.removedCount;
          }
        } catch {
          // Background startup sync failures are non-blocking
        }
        try {
          const ovRes = await syncDedicatedOverlayFoldersFromDrive({ silentIfUnconfigured: true });
          if (!active) return;
          if (ovRes.status === 'synced') {
            totalAdded += ovRes.addedCount;
            totalUpdated += ovRes.updatedCount;
            totalRemoved += ovRes.removedCount;
          }
        } catch {
          // Background startup overlay folder sync failures are non-blocking
        }
        if (active && (totalAdded > 0 || totalUpdated > 0 || totalRemoved > 0)) {
          showBottomToast(
            `Google Drive: +${totalAdded} mới, ${totalUpdated} cập nhật${
              totalRemoved > 0 ? `, -${totalRemoved} đã gỡ` : ''
            }.`
          );
        }
      })();
    }, 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [isStartupReady]);

  const handleUpdateBrandKit = async (next: BrandKitConfig) => {
    setBrandKit(next);
    try {
      await saveBrandKitToDb(next);
    } catch {
      // ignore
    }
  };

  const handleOpenTemplateProjectInTimeline = async (compiledProject: ProjectState) => {
    await saveProjectToDb(compiledProject);
    store.loadProjectState(compiledProject);
    setWorkspaceMode('editor');
    setHasEnteredWorkspace(true);
  };

  const handleExportTemplateProject = (
    compiledProject: ProjectState,
    resolution?: ExportResolutionPreset
  ) => {
    setIsPreviewFull(false);
    store.setIsPlaying(false);
    setExportProjectOverride(compiledProject);
    setExportResolutionOverride(resolution ?? '1080p');
    setIsExportModalOpen(true);
  };

  if (!isStartupReady) {
    return <div className="h-dvh w-screen bg-[#0B0C0E] overflow-hidden" />;
  }

  return (
    <div className="h-dvh w-screen flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {splashState === 'visible' && startupSplashConfig.enabled && (
        <StartupSplashOverlay
          config={startupSplashConfig}
          brandAssets={startupBrandAssets}
          onComplete={() => setSplashState('done')}
        />
      )}

      {!hasEnteredWorkspace ? (
        <HomeTemplatesHub
          session={studioSession}
          activeTab={homeFooterTab}
          onChangeTab={setHomeFooterTab}
          onSelectTemplateForEdit={handleSelectTemplateForEdit}
          onStartNewEdit={handleStartNewEdit}
          onOpenSavedProject={handleOpenSavedProject}
          onOpenQuickAutoWizard={handleEnterTemplates}
          onOpenMusicSync={handleEnterMusicSync}
          onOpenSuperEditor={handleEnterSuperEditor}
          onOpenMotionStudio={handleEnterMotionStudio}
          onOpenMotionTitleStudio={handleEnterMotionTitleStudio}
          onOpenPhotoGallery3D={handleEnterPhotoGallery3D}
          onOpenLogin={() => setIsLoginModalOpen(true)}
          onOpenAdmin={studioSession.isAdmin ? handleEnterAdmin : undefined}
        />
      ) : (
        <>
          {/* Top Toolbar (Zero Icons) */}
          <TopToolbar
            workspaceMode={workspaceMode}
            onChangeWorkspaceMode={(mode) => {
              store.setIsPlaying(false);
              if (mode === 'templates') {
                setDirectEditTemplate(null);
              }
              if (mode === 'music_sync') {
                setSuperEditorInitialTab('auto_beat');
                setSuperEditorVisitKey((k) => k + 1);
                setWorkspaceMode('super_editor');
                return;
              }
              if (mode === 'super_editor') {
                setSuperEditorInitialTab('assets');
                setSuperEditorVisitKey((k) => k + 1);
              } else if (mode === 'motion_assets') {
                setMotionAssetsVisitKey((k) => k + 1);
              } else if (mode === 'motion_studio') {
                setMotionAssetsSubTab('motion_graphic');
                setMotionAssetsVisitKey((k) => k + 1);
                setWorkspaceMode('motion_assets');
                return;
              } else if (mode === 'motion_title') {
                setMotionAssetsSubTab('title_animation');
                setMotionAssetsVisitKey((k) => k + 1);
                setWorkspaceMode('motion_assets');
                return;
              }
              setWorkspaceMode(mode);
            }}
            onBack={workspaceHistory.length > 0 ? goBackFromWorkspace : undefined}
            backLabel={previousBackLabel}
            isAdmin={studioSession.isAdmin}
            session={studioSession}
            projectName={store.project.name}
            onChangeProjectName={store.setProjectName}
            onBackToHome={handleBackToHome}
            onOpenProjectManager={() => setIsProjectModalOpen(true)}
            onSaveProject={store.saveProjectNow}
            onOpenExport={handleBottomFinishClick}
            canExport={store.project.clips.length > 0}
            onOpenLogin={() => setIsLoginModalOpen(true)}
            isSaving={store.isSaving}
            lastSavedAt={store.lastSavedAt}
            canUndo={store.canUndo}
            canRedo={store.canRedo}
            onUndo={store.undo}
            onRedo={store.redo}
            canvasZoom={canvasZoom}
            onChangeCanvasZoom={setCanvasZoom}
            isPreviewFull={isPreviewFull}
            onTogglePreviewFull={() => setIsPreviewFull((v) => !v)}
          />

          {workspaceMode === 'admin' ? (
            <AdminControlCenter
              currentProject={store.project}
              brandKit={brandKit}
              onUpdateBrandKit={handleUpdateBrandKit}
              onSwitchToTemplates={() => setWorkspaceMode('templates')}
              onBack={goBackFromWorkspace}
              backLabel={previousBackLabel}
              onRequestLogin={() => setIsLoginModalOpen(true)}
            />
          ) : workspaceMode === 'templates' ? (
            <TemplateStudioView
              currentProject={store.project}
              initialTemplate={directEditTemplate}
              onClearInitialTemplate={() => setDirectEditTemplate(null)}
              onOpenProjectInTimeline={handleOpenTemplateProjectInTimeline}
              onExportCompiledProject={handleExportTemplateProject}
              onSwitchToEditor={() => setWorkspaceMode('editor')}
              onSwitchToAdmin={() => setWorkspaceMode('admin')}
              onBack={goBackFromWorkspace}
              backLabel={previousBackLabel}
              onBackToHome={handleBackToHome}
            />
          ) : workspaceMode === 'music_sync' || workspaceMode === 'super_editor' ? (
            <SuperEditorWorkspace
              project={store.project}
              initialTab={
                workspaceMode === 'music_sync' ? 'auto_beat' : superEditorInitialTab
              }
              visitKey={superEditorVisitKey}
              onImportMediaAssets={handleImportMediaForMusicSync}
              onRemoveMediaAsset={store.removeMediaAsset}
              onApplyMusicSyncSequence={handleApplyMusicSyncSequence}
              onExportCompiledProject={handleExportTemplateProject}
              onOpenProjectInTimeline={handleOpenTemplateProjectInTimeline}
              onBack={goBackFromWorkspace}
              backLabel={previousBackLabel}
              onNotify={showBottomToast}
            />
          ) : workspaceMode === 'motion_assets' ||
            workspaceMode === 'motion_studio' ||
            workspaceMode === 'motion_title' ? (
            <MotionAssetsWorkspace
              isAdmin={studioSession.isAdmin}
              visitKey={motionAssetsVisitKey}
              activeSubTab={motionAssetsSubTab}
              onChangeSubTab={setMotionAssetsSubTab}
              defaultAspectRatio={
                store.project.aspectRatio === '16:9' ||
                store.project.aspectRatio === '9:16' ||
                store.project.aspectRatio === '1:1'
                  ? store.project.aspectRatio
                  : '16:9'
              }
              onApplyToTimeline={handleApplyMotionTitleToTimeline}
              onExportStandaloneMp4={handleExportStandaloneMotionTitle}
              onOpenAdmin={() => setWorkspaceMode('admin')}
              onBackToEditor={goBackFromWorkspace}
              backLabel={previousBackLabel}
              onNotify={showBottomToast}
            />
          ) : workspaceMode === 'photo_gallery_3d' ? (
            <Gallery3DWorkspace
              onBack={goBackFromWorkspace}
              backLabel={previousBackLabel}
              onNotify={showBottomToast}
            />
          ) : (
            <EditorWorkspace
              store={store}
              brandKit={brandKit}
              onUpdateBrandKit={handleUpdateBrandKit}
              isDesktop={isDesktop}
              active={hasEnteredWorkspace && workspaceMode === 'editor'}
              onNotify={showBottomToast}
              onOpenExport={() => {
                store.setIsPlaying(false);
                setExportProjectOverride(null);
                setExportResolutionOverride(null);
                setIsExportModalOpen(true);
              }}
              onOpenAssetsManager={() => setWorkspaceMode('admin')}
              onOpenMusicSync={() => {
                store.setIsPlaying(false);
                setSuperEditorInitialTab('auto_beat');
                setWorkspaceMode('super_editor');
              }}
              onOpenMotionTitleStudio={handleEnterMotionTitleStudio}
              leftTab={leftTab}
              onChangeLeftTab={setLeftTab}
              mobileSheet={mobileSheet}
              onChangeMobileSheet={setMobileSheet}
              isPreviewFull={isPreviewFull}
              onChangePreviewFull={setIsPreviewFull}
              canvasZoom={canvasZoom}
              onChangeCanvasZoom={setCanvasZoom}
            />
          )}

          {bottomToast && (
            <div
              className={`font-apple fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#1C1C1E]/95 border border-white/[0.12] text-xs font-medium text-[#F5F5F7] shadow-xl whitespace-nowrap ${
                workspaceMode === 'editor' ? 'bottom-[70px] lg:bottom-16' : 'bottom-16'
              }`}
            >
              {bottomToast}
            </div>
          )}

          {/* Fixed Mobile/Tablet 4-Action Footer Bar (hidden in Timeline Editor mode to maximize layer space) */}
          {workspaceMode !== 'editor' && (
            <footer className="font-apple lg:hidden shrink-0 pb-safe bg-[#0D0D10]/92 backdrop-blur-2xl border-t border-white/[0.08] z-30">
              <div className="max-w-xl mx-auto h-13 px-2 sm:px-4 grid grid-cols-4 items-center gap-1">
                <button
                  type="button"
                  onClick={handleBackToHome}
                  className="min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium tracking-[-0.01em] text-[#AEAEB2] hover:text-[#F5F5F7] active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
                >
                  <Home className="w-[18px] h-[18px]" strokeWidth={1.75} />
                  <span>Home</span>
                </button>

                <button
                  type="button"
                  onClick={handleBottomLibraryClick}
                  className="min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium tracking-[-0.01em] text-[#AEAEB2] hover:text-[#F5F5F7] active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap"
                >
                  <FolderOpen className="w-[18px] h-[18px]" strokeWidth={1.75} />
                  <span>Thư Viện</span>
                </button>

                <button
                  type="button"
                  onClick={handleBottomFinishClick}
                  className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium tracking-[-0.01em] active:scale-[0.97] transition-all cursor-pointer whitespace-nowrap ${
                    store.project.clips.length > 0
                      ? 'text-[#E4B872] hover:text-[#E8C587]'
                      : 'text-[#636366] hover:text-[#AEAEB2]'
                  }`}
                >
                  <CheckCircle2 className="w-[18px] h-[18px]" strokeWidth={1.8} />
                  <span>Hoàn tất</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsLoginModalOpen(true)}
                  className={`min-h-[44px] px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium tracking-[-0.01em] active:scale-[0.97] transition-all cursor-pointer min-w-0 ${
                    studioSession.isAuthenticated
                      ? studioSession.isAdmin
                        ? 'text-[#E4B872]'
                        : 'text-[#F5F5F7]'
                      : 'text-[#AEAEB2] hover:text-[#F5F5F7]'
                  }`}
                >
                  {studioSession.isAuthenticated ? (
                    <UserCheck className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
                  ) : (
                    <LogIn className="w-[18px] h-[18px] shrink-0" strokeWidth={1.75} />
                  )}
                  <span className="truncate max-w-full">
                    {studioSession.isAuthenticated
                      ? studioSession.isAdmin
                        ? 'Admin'
                        : studioSession.operatorName
                      : 'Login'}
                  </span>
                </button>
              </div>
            </footer>
          )}
        </>
      )}

      {/* Modals */}
      <ProjectModal
        isOpen={isProjectModalOpen}
        currentProject={store.project}
        onClose={() => setIsProjectModalOpen(false)}
        onLoadProject={(proj) => {
          store.loadProjectState(proj);
          setWorkspaceMode('editor');
          setHasEnteredWorkspace(true);
        }}
      />

      <ExportModal
        isOpen={isExportModalOpen}
        project={exportProjectOverride ?? store.project}
        initialResolution={exportResolutionOverride ?? '1080p'}
        autoStart={exportProjectOverride !== null}
        onChangeAspectRatio={(ratio) => {
          if (exportProjectOverride) {
            setExportProjectOverride((prev) =>
              prev
                ? {
                    ...prev,
                    aspectRatio: ratio,
                    resolution: getResolutionForAspectRatio(ratio),
                  }
                : prev
            );
          } else {
            store.setAspectRatio(ratio);
          }
        }}
        onClose={() => {
          setIsExportModalOpen(false);
          setExportProjectOverride(null);
          setExportResolutionOverride(null);
        }}
      />
      <AuthLoginModal
        isOpen={isLoginModalOpen}
        session={studioSession}
        onClose={() => setIsLoginModalOpen(false)}
        onOpenAdminWorkspace={handleEnterAdmin}
        onLoginSuccess={handleLoginSuccessRoute}
      />
    </div>
  );
}
