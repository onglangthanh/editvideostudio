import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Download,
  Maximize2,
  Pause,
  Play,
  Scissors,
  X,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../audio-engine/AudioPlaybackEngine';
import { analyzeSingleVideoAssetForSync } from '../music-sync/videoAnalyzer';
import { PreviewCanvas } from '../preview/PreviewCanvas';
import {
  listCubeLutsFromDb,
  subscribeBrandAssetsChange,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import { isIdentityLutId } from '../color-engine/lutPresets';
import {
  AudioClip,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  TitleAnimationPresetId,
} from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  IntroOutroPreset,
  SharedIntroOutroConfig,
  SimpleEditorSectionKey,
  TemplateBrandInfoDraft,
  TemplateComponent,
  TemplateMusicOverrideDraft,
  TemplateSlotAssignment,
  TemplateUsageDraft,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
  resolveComponentPermission,
} from '../types/template';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import {
  captureVideoFrameAtTime,
  captureVideoSampleFrame,
  createMediaAssetFromFile,
} from '../utils/mediaProbe';
import { formatTimecode, generateId, getProjectDuration, roundTime } from '../utils/timecode';
import { syncCustomTitleAnimations } from '../utils/titleAnimationEngine';
import { FootageReplaceSheet } from './FootageReplaceSheet';
import { createDefaultTitleTemplatesFromPresets } from '../template-admin/lowerThirdPresets';
import {
  LockedTemplateSummaryItem,
  SimpleBrandInfoSection,
  SimpleColorLookSection,
  SimpleLockedSection,
  SimpleMusicSection,
  SimpleMyVideosSection,
  SimpleTitleSection,
} from './simple-editor';
import {
  clearActiveTemplateDraftFromDb,
  saveActiveTemplateDraftToDb,
} from './templateDraftPersistence';
import {
  getLockedTrackIdSet,
  getTemplateEditableTexts,
  getTemplateOptionalComponents,
  getTemplateReplaceableSlots,
  instantiateProjectFromTemplate,
} from './templateEngine';
import {
  repoGetTitleTemplateAccessConfig,
  repoListBrandAssets,
  repoListCubeLuts,
  repoListIntroOutroPresets,
  repoListTitleTemplates,
  subscribeTitleTemplateAccessConfig,
  subscribeTitleTemplates,
} from './templateRepository';

interface TemplateReplacerWorkspaceProps {
  template: VideoTemplateDefinition;
  logos: BrandLogoAsset[];
  brandAssets?: BrandAssetItem[];
  introOutroPresets?: IntroOutroPreset[];
  luts?: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  initialDraft: TemplateUsageDraft;
  initialUploadedMedia?: MediaAsset[];
  initialProjectName?: string;
  onBackToLibrary: () => void;
  onOpenInTimelineEditor?: (project: ProjectState) => Promise<void>;
  onExportCompiledProject: (project: ProjectState) => void;
}

function validateAssetForSlot(
  slot: TemplateComponent,
  asset: MediaAsset
): { error?: string; warning?: string } {
  const rules = slot.replaceableRules;
  if (!rules) return {};

  if (rules.allowedMedia === 'video' && asset.type !== 'video') {
    return { error: `Cảnh "${slot.name}" chỉ cho phép thay thế bằng Video.` };
  }
  if (rules.allowedMedia === 'image' && asset.type !== 'image') {
    return { error: `Cảnh "${slot.name}" chỉ cho phép thay thế bằng Hình ảnh.` };
  }

  const w = asset.width ?? 0;
  const h = asset.height ?? 0;

  if (rules.minResolutionWidth && w > 0 && w < rules.minResolutionWidth) {
    return {
      error: `Chiều rộng tệp (${w}px) thấp hơn mức tối thiểu yêu cầu (${rules.minResolutionWidth}px).`,
    };
  }
  if (rules.minResolutionHeight && h > 0 && h < rules.minResolutionHeight) {
    return {
      error: `Chiều cao tệp (${h}px) thấp hơn mức tối thiểu yêu cầu (${rules.minResolutionHeight}px).`,
    };
  }

  const speed = Math.max(0.25, Math.min(4, slot.speed ?? 1));
  const minRequiredSource = roundTime(slot.duration * speed);
  if (asset.type === 'video' && minRequiredSource > 0 && asset.duration < minRequiredSource - 0.08) {
    return {
      warning: `Video gốc (${asset.duration.toFixed(1)}s) ngắn hơn yêu cầu (${minRequiredSource.toFixed(1)}s) — bấm Tinh chỉnh để bật Slow-motion.`,
    };
  }

  return {};
}

export const TemplateReplacerWorkspace: React.FC<TemplateReplacerWorkspaceProps> = ({
  template: rawTemplate,
  logos,
  brandAssets: propBrandAssets,
  introOutroPresets: propPresets,
  luts: propLuts,
  sharedConfig,
  initialDraft,
  initialUploadedMedia = [],
  initialProjectName,
  onBackToLibrary,
  onOpenInTimelineEditor,
  onExportCompiledProject,
}) => {
  const template = useMemo(() => normalizeTemplateDefinition(rawTemplate), [rawTemplate]);
  const simpleCfg = template.simpleEditorConfig!;
  const rhythmAllowsDuration = !(
    template.rhythmConfig?.timingMode === 'fixed' &&
    template.rhythmConfig?.rippleBehavior === 'disallow'
  );
  const publishing = template.publishing ?? {
    visibility: 'public',
    authorizedUsers: [],
    allowDuplicateAsDraft: true,
    allowTimelineEdit: false,
    allowAspectRatioSwitch: false,
    allowExport: true,
  };

  const slots = useMemo(() => getTemplateReplaceableSlots(template), [template]);
  const editableTexts = useMemo(() => getTemplateEditableTexts(template), [template]);
  const lockedTrackIds = useMemo(() => getLockedTrackIdSet(template), [template]);
  const optionalComponents = useMemo(
    () => getTemplateOptionalComponents(template),
    [template]
  );

  const isTrackTextLocked = lockedTrackIds.has('track_text');
  const isTrackAudioLocked = lockedTrackIds.has('track_audio');
  const isTrackOverlayLocked = lockedTrackIds.has('track_overlay');

  const templateBgmComps = useMemo(
    () =>
      template.components.filter(
        (c) => c.kind === 'audio' && (c.audioConfig?.audioRole ?? 'bgm') === 'bgm'
      ),
    [template.components]
  );

  const isBgmLockedByAdmin = useMemo(
    () =>
      isTrackAudioLocked ||
      templateBgmComps.some((c) => {
        const perm = resolveComponentPermission(c);
        return perm === 'locked' || perm === 'admin_only' || lockedTrackIds.has(c.trackId);
      }),
    [isTrackAudioLocked, templateBgmComps, lockedTrackIds]
  );

  const editableBgmComp = useMemo(
    () =>
      templateBgmComps.find((c) => {
        const perm = resolveComponentPermission(c);
        return perm !== 'locked' && perm !== 'admin_only' && !lockedTrackIds.has(c.trackId);
      }),
    [templateBgmComps, lockedTrackIds]
  );

  const isLogoLockedByAdmin = useMemo(
    () =>
      isTrackOverlayLocked ||
      template.components.some((c) => {
        if (c.kind !== 'overlay' || !c.overlayConfig?.isBrandLogo) return false;
        const perm = resolveComponentPermission(c);
        return perm === 'locked' || perm === 'admin_only' || lockedTrackIds.has(c.trackId);
      }),
    [isTrackOverlayLocked, template.components, lockedTrackIds]
  );

  const lockedSummaryItems = useMemo<LockedTemplateSummaryItem[]>(() => {
    const items: LockedTemplateSummaryItem[] = [];
    for (const c of template.components) {
      const perm = resolveComponentPermission(c);
      if (perm === 'admin_only') continue;
      const isLocked = perm === 'locked' || lockedTrackIds.has(c.trackId);
      if (!isLocked) continue;

      let kindLabel = 'Đã khóa';
      if (c.kind === 'text') {
        if (c.trackId === 'track_subtitle') kindLabel = 'Phụ đề';
        else if (c.textConfig?.textRole === 'brand_info') kindLabel = 'Mẫu Title / Mark';
        else kindLabel = 'Tiêu đề';
      } else if (c.kind === 'audio') {
        const role = c.audioConfig?.audioRole ?? 'bgm';
        kindLabel = role === 'voice' ? 'Giọng đọc' : role === 'sfx' ? 'Hiệu ứng âm' : 'Nhạc nền';
      } else if (c.kind === 'overlay') {
        kindLabel = c.overlayConfig?.isBrandLogo ? 'Logo' : 'Lớp phủ';
      } else if (c.kind === 'video_slot' || c.kind === 'image_slot') {
        kindLabel = 'Cảnh quay';
      } else if (c.kind === 'intro') {
        kindLabel = 'Intro';
      } else if (c.kind === 'outro') {
        kindLabel = 'Outro';
      } else if (c.kind === 'effect') {
        kindLabel = 'Màu / Hiệu ứng';
      }

      items.push({
        id: c.id,
        label: c.name || kindLabel,
        kindLabel,
      });
    }
    return items;
  }, [template.components, lockedTrackIds]);

  const primaryTitleComp = useMemo(
    () =>
      editableTexts.find((t) => t.textConfig?.textRole === 'main_title') ?? editableTexts[0],
    [editableTexts]
  );
  const secondaryTitleComp = useMemo(
    () =>
      editableTexts.find((t) => t.textConfig?.textRole === 'secondary_title') ??
      (editableTexts.length >= 2
        ? editableTexts.find((t) => t.id !== primaryTitleComp?.id)
        : undefined),
    [editableTexts, primaryTitleComp]
  );

  const canShowVideosSection = simpleCfg.allowVideoReplace && slots.length > 0;
  const canShowColorSection = simpleCfg.allowColorLook;
  const canShowTitleSection = simpleCfg.allowTitleCustomization && !isTrackTextLocked;
  const canShowMusicSection = simpleCfg.allowMusicCustomization && !isBgmLockedByAdmin;
  const canShowBrandSection =
    simpleCfg.allowBrandInfo && !(isTrackTextLocked && isLogoLockedByAdmin);

  // Single-open accordion section state (max 1 section expanded at a time)
  const [openSection, setOpenSection] = useState<SimpleEditorSectionKey | null>(() => {
    if (canShowVideosSection) return 'videos';
    if (canShowColorSection) return 'color';
    if (canShowTitleSection) return 'title';
    if (canShowMusicSection) return 'music';
    if (canShowBrandSection) return 'brand';
    return null;
  });

  const toggleSection = useCallback((section: SimpleEditorSectionKey) => {
    setOpenSection((prev) => (prev === section ? null : section));
  }, []);

  const [, setFontTick] = useState<number>(0);
  const [isPreviewFull, setIsPreviewFull] = useState<boolean>(false);

  const [draft, setDraft] = useState<TemplateUsageDraft>(() => {
    const normalizedAssignments: Record<string, TemplateSlotAssignment> = {};
    for (const [k, a] of Object.entries(initialDraft.assignments)) {
      normalizedAssignments[k] = {
        ...a,
        fit: 'cover',
      };
    }

    const defaultTitle =
      initialDraft.mainTitleText ??
      (primaryTitleComp ? initialDraft.textOverrides[primaryTitleComp.id] : undefined) ??
      primaryTitleComp?.textConfig?.text ??
      template.introOutro.introTitle ??
      template.name;
    const defaultSecondary =
      initialDraft.secondaryTitleText ??
      (secondaryTitleComp ? initialDraft.textOverrides[secondaryTitleComp.id] : undefined) ??
      secondaryTitleComp?.textConfig?.text ??
      (simpleCfg.allowSecondaryTitle ? sharedConfig.tagline : '');

    const bgmComp = template.components.find(
      (c) => c.kind === 'audio' && (c.audioConfig?.audioRole ?? 'bgm') === 'bgm'
    );

    return {
      ...initialDraft,
      aspectRatio: template.aspectRatio,
      assignments: normalizedAssignments,
      selectedLutId:
        initialDraft.selectedLutId ??
        simpleCfg.defaultLutId ??
        (template.globalColor?.lut?.enabled ? template.globalColor.lut.lutId : 'lut_preset_original'),
      lutIntensity:
        initialDraft.lutIntensity ??
        (template.globalColor?.lut?.enabled ? template.globalColor.lut.intensity : 1) ??
        1,
      mainTitleText: defaultTitle,
      secondaryTitleText: defaultSecondary,
      titleAnimationPreset:
        initialDraft.titleAnimationPreset ??
        primaryTitleComp?.textConfig?.titleAnimation?.preset ??
        simpleCfg.defaultTitleAnimationPreset ??
        'fade_in_out',
      brandInfo: initialDraft.brandInfo ?? {
        companyName: '',
        website: '',
        phone: '',
        address: '',
        logoAssetId: initialDraft.selectedLogoId,
        displayMode: 'persistent',
        selectedMarkTemplateId: undefined,
      },
      musicOverride: initialDraft.musicOverride ?? {
        mode: 'template',
        volume: bgmComp?.audioConfig?.volume ?? 0.42,
        duckingEnabled: bgmComp?.audioConfig?.duckingEnabled ?? true,
        duckingAmount: bgmComp?.audioConfig?.duckingAmount ?? 0.55,
        loop: bgmComp?.audioConfig?.loop ?? false,
      },
      subtitlesVisible: initialDraft.subtitlesVisible ?? true,
    };
  });

  const [uploadedMedia, setUploadedMedia] = useState<MediaAsset[]>(initialUploadedMedia);
  const [loadedAssets, setLoadedAssets] = useState<BrandAssetItem[]>(propBrandAssets ?? []);
  const [loadedPresets, setLoadedPresets] = useState<IntroOutroPreset[]>(propPresets ?? []);
  const [loadedLuts, setLoadedLuts] = useState<CubeLutAsset[]>(propLuts ?? []);
  const [loadedTitleTemplates, setLoadedTitleTemplates] = useState<TitleDesignTemplate[]>([]);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );

  const [projectName, setProjectName] = useState<string>(
    initialProjectName || `${template.name} — Bản dựng`
  );
  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [segmentStopAt, setSegmentStopAt] = useState<number | null>(null);
  const [selectedCanvasClipId, setSelectedCanvasClipId] = useState<string>('');
  const [loadingSlotId, setLoadingSlotId] = useState<string | null>(null);
  const [editingSlotId, setEditingSlotId] = useState<string | null>(null);
  const [batchLoading, setBatchLoading] = useState<boolean>(false);
  const [batchNotice, setBatchNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [slotWarnings, setSlotWarnings] = useState<Record<string, string>>({});
  const [slotErrors, setSlotErrors] = useState<Record<string, string>>({});
  const [autosaveStatus, setAutosaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [showMissingExportConfirm, setShowMissingExportConfirm] = useState<boolean>(false);
  const [openingTimeline, setOpeningTimeline] = useState<boolean>(false);

  const singleMediaInputRef = useRef<HTMLInputElement>(null);
  const singleVideoInputRef = useRef<HTMLInputElement>(null);
  const singleImageInputRef = useRef<HTMLInputElement>(null);
  const extraMediaInputRef = useRef<HTMLInputElement>(null);
  const batchInputRef = useRef<HTMLInputElement>(null);
  const pendingSlotIdRef = useRef<string | null>(null);
  const exitedToLibraryRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const lastImmediateSavedTemplateIdRef = useRef<string>('');
  const latestDraftPayloadRef = useRef({
    templateId: template.id,
    templateUpdatedAt: template.updatedAt,
    projectName,
    draft,
    uploadedMedia,
  });
  latestDraftPayloadRef.current = {
    templateId: template.id,
    templateUpdatedAt: template.updatedAt,
    projectName,
    draft,
    uploadedMedia,
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    return subscribeBrandFonts(() => setFontTick((v) => v + 1));
  }, []);

  useEffect(() => {
    if (propBrandAssets) setLoadedAssets(propBrandAssets);
    if (propPresets) setLoadedPresets(propPresets);
    if (propLuts) setLoadedLuts(propLuts);

    let active = true;
    const loadResources = async () => {
      try {
        const [ba, pr, repoLuts, dbLuts, acCfg, titleTpls] = await Promise.all([
          propBrandAssets ? Promise.resolve(propBrandAssets) : repoListBrandAssets(),
          propPresets ? Promise.resolve(propPresets) : repoListIntroOutroPresets(),
          propLuts ? Promise.resolve(propLuts) : repoListCubeLuts(),
          listCubeLutsFromDb().catch(() => [] as CubeLutAsset[]),
          repoGetTitleTemplateAccessConfig().catch(() => DEFAULT_TITLE_TEMPLATE_ACCESS),
          repoListTitleTemplates().catch(() => [] as TitleDesignTemplate[]),
        ]);
        if (!active) return;
        setLoadedAssets(ba);
        setLoadedPresets(pr);
        const mergedMap = new Map<string, CubeLutAsset>();
        for (const l of repoLuts) mergedMap.set(l.id, l);
        for (const l of dbLuts) mergedMap.set(l.id, l);
        setLoadedLuts(Array.from(mergedMap.values()));
        setAccessConfig(acCfg);
        setLoadedTitleTemplates(titleTpls);
      } catch {
        // ignore resource loading fallback
      }
    };
    void loadResources();

    const unsubAccess = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active) setAccessConfig(cfg);
    });
    const unsubTitleTemplates = subscribeTitleTemplates((items) => {
      if (active) setLoadedTitleTemplates(items);
    });

    const unsubLuts = subscribeCubeLutsChange(() => {
      listCubeLutsFromDb()
        .then((dbLuts) => {
          if (!active) return;
          setLoadedLuts((prev) => {
            const merged = new Map(prev.map((l) => [l.id, l]));
            for (const l of dbLuts) merged.set(l.id, l);
            return Array.from(merged.values());
          });
        })
        .catch(() => {});
    });

    const unsubAssets = !propBrandAssets
      ? subscribeBrandAssetsChange(() => {
          repoListBrandAssets()
            .then((ba) => {
              if (active) setLoadedAssets(ba);
            })
            .catch(() => {});
        })
      : () => {};

    return () => {
      active = false;
      unsubAccess();
      unsubTitleTemplates();
      unsubLuts();
      unsubAssets();
    };
  }, [propBrandAssets, propPresets, propLuts]);

  useEffect(() => {
    syncCustomTitleAnimations(
      accessConfig.customTitleAnimations,
      accessConfig.disabledTitleAnimationIds,
      accessConfig.titleAnimationOverrides,
      accessConfig.deletedTitleAnimationIds
    );
  }, [
    accessConfig.customTitleAnimations,
    accessConfig.disabledTitleAnimationIds,
    accessConfig.titleAnimationOverrides,
    accessConfig.deletedTitleAnimationIds,
  ]);

  const assembledProject = useMemo(
    () =>
      instantiateProjectFromTemplate({
        template,
        draft,
        mediaPool: uploadedMedia,
        logos,
        brandAssets: loadedAssets,
        introOutroPresets: loadedPresets,
        titleTemplates: loadedTitleTemplates,
        sharedConfig,
        projectName,
        includeAdminOnly: false,
      }),
    [
      template,
      draft,
      uploadedMedia,
      logos,
      loadedAssets,
      loadedPresets,
      loadedTitleTemplates,
      sharedConfig,
      projectName,
      accessConfig.customTitleAnimations,
      accessConfig.disabledTitleAnimationIds,
      accessConfig.titleAnimationOverrides,
      accessConfig.deletedTitleAnimationIds,
    ]
  );

  const totalDuration = useMemo(
    () => getProjectDuration(assembledProject.clips),
    [assembledProject.clips]
  );

  const audioClips = useMemo(
    () => assembledProject.clips.filter((c): c is AudioClip => c.type === 'audio'),
    [assembledProject.clips]
  );

  const hasForegroundVoice = useMemo(
    () =>
      audioClips.some((a) => a.audioRole && a.audioRole !== 'bgm') ||
      assembledProject.clips.some(
        (c) => c.type === 'video' && !c.muted && (c.volume ?? 0) > 0.001
      ),
    [audioClips, assembledProject.clips]
  );

  const hasSubtitleClips = useMemo(
    () =>
      assembledProject.clips.some(
        (c) => c.type === 'text' && (c.trackId === 'track_subtitle' || Boolean(c.captionData))
      ) ||
      template.components.some((c) => c.trackId === 'track_subtitle'),
    [assembledProject.clips, template.components]
  );

  const replacedCount = useMemo(
    () => slots.filter((s) => Boolean(draft.assignments[s.id]?.mediaAssetId)).length,
    [slots, draft.assignments]
  );

  const libraryMusicAssets = useMemo(
    () =>
      loadedAssets.filter(
        (a) =>
          a.mediaType === 'audio' &&
          (a.category === 'music_bgm' ||
            a.folderId === 'folder_music' ||
            a.category !== 'sound_sfx')
      ),
    [loadedAssets]
  );

  const customAudioAssets = useMemo(
    () => uploadedMedia.filter((m) => m.type === 'audio'),
    [uploadedMedia]
  );

  const templateMusicMeta = useMemo(() => {
    const bgmComp = template.components.find(
      (c) => c.kind === 'audio' && (c.audioConfig?.audioRole ?? 'bgm') === 'bgm'
    );
    const ba = bgmComp?.audioConfig?.brandAssetId
      ? loadedAssets.find((a) => a.id === bgmComp.audioConfig?.brandAssetId)
      : undefined;
    const builtInBgm = assembledProject.clips.find(
      (c): c is AudioClip => c.type === 'audio' && (c.audioRole ?? 'bgm') === 'bgm'
    );
    const builtInMedia = builtInBgm
      ? assembledProject.media.find((m) => m.id === builtInBgm.mediaId)
      : undefined;

    return {
      name: ba?.name || bgmComp?.name || 'Template Music',
      url: ba?.objectUrl || builtInMedia?.objectUrl,
    };
  }, [template.components, loadedAssets, assembledProject.clips, assembledProject.media]);

  const primarySampleMediaAsset = useMemo(() => {
    for (const slot of slots) {
      const ass = draft.assignments[slot.id];
      const id = ass?.mediaAssetId;
      if (id) {
        const found = uploadedMedia.find((m) => m.id === id);
        if (found) return found;
      }
    }
    return null;
  }, [slots, draft.assignments, uploadedMedia]);

  const [hiResSampleThumbUrl, setHiResSampleThumbUrl] = useState<string | undefined>(
    undefined
  );

  useEffect(() => {
    const asset = primarySampleMediaAsset;
    if (!asset || !asset.objectUrl || asset.type !== 'video') {
      setHiResSampleThumbUrl(undefined);
      return;
    }
    let active = true;
    void captureVideoSampleFrame(asset.objectUrl, 800).then((url) => {
      if (active && url) {
        setHiResSampleThumbUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [primarySampleMediaAsset]);

  const previewSampleThumbUrl = useMemo(() => {
    if (hiResSampleThumbUrl) return hiResSampleThumbUrl;
    for (const slot of slots) {
      const ass = draft.assignments[slot.id];
      if (ass?.thumbnailUrl) return ass.thumbnailUrl;
      const id = ass?.mediaAssetId;
      if (id) {
        const found = uploadedMedia.find((m) => m.id === id);
        if (found?.thumbnailUrl) return found.thumbnailUrl;
      }
    }
    return template.thumbnailDataUrl || undefined;
  }, [hiResSampleThumbUrl, slots, draft.assignments, uploadedMedia, template.thumbnailDataUrl]);

  // Autosave active template draft
  useEffect(() => {
    exitedToLibraryRef.current = false;
    const isNewTemplateSwitch = lastImmediateSavedTemplateIdRef.current !== template.id;
    lastImmediateSavedTemplateIdRef.current = template.id;
    setAutosaveStatus('saving');

    const persistNow = async () => {
      try {
        await saveActiveTemplateDraftToDb({
          templateId: template.id,
          templateUpdatedAt: template.updatedAt,
          projectName,
          draft,
          uploadedMedia,
        });
        if (mountedRef.current) setAutosaveStatus('saved');
      } catch {
        if (mountedRef.current) setAutosaveStatus('idle');
      }
    };

    if (isNewTemplateSwitch) {
      void persistNow();
      return;
    }

    const timer = window.setTimeout(() => {
      void persistNow();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [template.id, template.updatedAt, projectName, draft, uploadedMedia]);

  useEffect(() => {
    return () => {
      if (!exitedToLibraryRef.current) {
        void saveActiveTemplateDraftToDb(latestDraftPayloadRef.current).catch(() => {});
      }
    };
  }, []);

  useEffect(() => {
    if (isPlaying && segmentStopAt !== null && playheadTime >= segmentStopAt - 0.04) {
      setIsPlaying(false);
      setSegmentStopAt(null);
    }
  }, [isPlaying, segmentStopAt, playheadTime]);

  // Background Smart Source Trimming: selects clean, dynamic segment automatically without manual trim UI
  const applySmartTrimInBackground = useCallback(
    (slot: TemplateComponent, asset: MediaAsset) => {
      if (asset.type !== 'video') return;
      const speed = Math.max(0.25, Math.min(4, slot.speed ?? 1));
      const requiredSpan = roundTime(slot.duration * speed);
      if (asset.duration <= requiredSpan + 0.35) return;

      analyzeSingleVideoAssetForSync(asset)
        .then(({ analysis }) => {
          if (!mountedRef.current || !analysis.canDecode || analysis.smartTrimCandidates.length === 0) {
            return;
          }
          const valid = analysis.smartTrimCandidates
            .filter((c) => c.usableDuration >= requiredSpan * 0.9)
            .sort((a, b) => {
              const highlightBonusA = a.region === 'highlight' ? 0.08 : 0;
              const highlightBonusB = b.region === 'highlight' ? 0.08 : 0;
              return b.score + highlightBonusB - (a.score + highlightBonusA);
            });
          const best = valid[0] ?? analysis.smartTrimCandidates[0];
          if (!best || best.score < 0.2) return;

          const start = roundTime(
            Math.max(0, Math.min(best.inPoint, Math.max(0, asset.duration - requiredSpan)))
          );
          const end = roundTime(Math.min(asset.duration, start + requiredSpan));
          if (end - start < Math.min(0.4, requiredSpan * 0.5)) return;

          setDraft((prev) => {
            const curr = prev.assignments[slot.id];
            if (!curr || curr.mediaAssetId !== asset.id) return prev;
            return {
              ...prev,
              assignments: {
                ...prev.assignments,
                [slot.id]: {
                  ...curr,
                  trimStart: start,
                  trimEnd: end,
                  fit: 'cover',
                },
              },
            };
          });
        })
        .catch(() => {});
    },
    []
  );

  const assignAssetToSlot = useCallback((slot: TemplateComponent, asset: MediaAsset) => {
    setDraft((prev) => {
      const existing = prev.assignments[slot.id];
      const speed = Math.max(0.25, Math.min(4, existing?.speed ?? slot.speed ?? 1));
      const desiredDur = existing?.customDuration ?? slot.duration;
      const requiredSpan = roundTime(desiredDur * speed);
      const trimEnd =
        asset.type === 'video' ? roundTime(Math.min(asset.duration, requiredSpan)) : desiredDur;
      const nextAssignment: TemplateSlotAssignment = {
        slotId: slot.id,
        mediaAssetId: asset.id,
        extraMediaIds: [],
        mediaType: asset.type === 'image' ? 'image' : 'video',
        customDuration: desiredDur,
        speed,
        trimStart: 0,
        trimEnd,
        fit: 'cover',
        useOriginalAudio: existing?.useOriginalAudio ?? false,
        shortBehavior: 'loop',
        thumbnailUrl: undefined,
      };
      return {
        ...prev,
        assignments: {
          ...prev.assignments,
          [slot.id]: nextAssignment,
        },
      };
    });
  }, []);

  const updateSlotDuration = useCallback(
    (slot: TemplateComponent, nextDurationRaw: number, assignedAsset?: MediaAsset) => {
      if (!rhythmAllowsDuration) return;
      const rules = slot.replaceableRules;
      const minDur = roundTime(Math.max(0.3, Math.min(slot.duration, rules?.minDuration ?? 0.5)));
      const maxDur = roundTime(
        Math.min(600, Math.max(minDur + 1, slot.duration, rules?.maxDuration ?? 60))
      );
      const nextDur = roundTime(Math.max(minDur, Math.min(maxDur, nextDurationRaw)));

      setDraft((prev) => {
        const curr = prev.assignments[slot.id];
        const speed = Math.max(0.25, Math.min(4, curr?.speed ?? slot.speed ?? 1));
        const requiredSpan = roundTime(nextDur * speed);
        const existing = curr ?? {
          slotId: slot.id,
          speed,
          trimStart: 0,
          trimEnd: requiredSpan,
          fit: 'cover' as const,
          useOriginalAudio: false,
          shortBehavior: 'loop' as const,
        };
        const trimStart = existing.trimStart ?? 0;
        const nextTrimEnd =
          assignedAsset?.type === 'video'
            ? roundTime(Math.min(assignedAsset.duration, trimStart + requiredSpan))
            : nextDur;
        return {
          ...prev,
          assignments: {
            ...prev.assignments,
            [slot.id]: {
              ...existing,
              customDuration: nextDur,
              trimEnd: nextTrimEnd,
            },
          },
        };
      });
    },
    [rhythmAllowsDuration]
  );

  const handleClearSlot = useCallback((slotId: string) => {
    setSlotWarnings((prev) => {
      const next = { ...prev };
      delete next[slotId];
      return next;
    });
    setSlotErrors((prev) => {
      const next = { ...prev };
      delete next[slotId];
      return next;
    });
    setDraft((prev) => ({
      ...prev,
      assignments: {
        ...prev.assignments,
        [slotId]: {
          ...prev.assignments[slotId],
          mediaAssetId: undefined,
          extraMediaIds: [],
          mediaType: undefined,
          trimStart: 0,
          fit: 'cover',
          crop: undefined,
          thumbnailUrl: undefined,
        },
      },
    }));
  }, []);

  const triggerSingleSlotReplace = useCallback((slot: TemplateComponent) => {
    pendingSlotIdRef.current = slot.id;
    const accept =
      slot.replaceableRules?.allowedMedia === 'image'
        ? 'image/*'
        : slot.replaceableRules?.allowedMedia === 'video'
        ? 'video/*'
        : 'video/*,image/*';
    if (singleMediaInputRef.current) {
      singleMediaInputRef.current.accept = accept;
      singleMediaInputRef.current.click();
    }
  }, []);

  const handleSingleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const slotId = pendingSlotIdRef.current;
    if (!file || !slotId) return;
    const slot = slots.find((s) => s.id === slotId);
    if (!slot) return;

    setErrorMsg(null);
    setSlotErrors((prev) => {
      const next = { ...prev };
      delete next[slot.id];
      return next;
    });
    setLoadingSlotId(slotId);

    try {
      const asset = await createMediaAssetFromFile(file, false);
      if (asset.type !== 'video' && asset.type !== 'image') {
        throw new Error('Chỉ hỗ trợ chọn tệp Video hoặc Hình ảnh.');
      }
      const check = validateAssetForSlot(slot, asset);
      if (check.error) {
        throw new Error(check.error);
      }
      setSlotWarnings((prev) => {
        const next = { ...prev };
        if (check.warning) next[slot.id] = check.warning;
        else delete next[slot.id];
        return next;
      });
      setUploadedMedia((prev) => [...prev, asset]);
      assignAssetToSlot(slot, asset);
      applySmartTrimInBackground(slot, asset);

      setIsPlaying(false);
      setSegmentStopAt(null);
      setPlayheadTime(roundTime(slot.startTime + Math.min(0.15, slot.duration * 0.25)));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Không thể đọc tệp vừa chọn.';
      setSlotErrors((prev) => ({ ...prev, [slot.id]: message }));
      setErrorMsg(message);
    } finally {
      setLoadingSlotId(null);
    }
  };

  const handleExtraFootagePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    const slotId = pendingSlotIdRef.current;
    if (files.length === 0 || !slotId) return;
    const slot = slots.find((s) => s.id === slotId);
    if (!slot || !slot.replaceableRules?.allowMultiFootage) return;

    setErrorMsg(null);
    setLoadingSlotId(slotId);
    try {
      const added: MediaAsset[] = [];
      for (const f of files) {
        const asset = await createMediaAssetFromFile(f, false);
        if (asset.type !== 'video' && asset.type !== 'image') continue;
        const check = validateAssetForSlot(slot, asset);
        if (!check.error) added.push(asset);
      }
      if (added.length === 0) {
        throw new Error('Không có tệp hợp lệ với quy tắc của phân đoạn này.');
      }
      setUploadedMedia((prev) => [...prev, ...added]);
      setDraft((prev) => {
        const curr = prev.assignments[slot.id];
        return {
          ...prev,
          assignments: {
            ...prev.assignments,
            [slot.id]: {
              ...curr,
              slotId: slot.id,
              trimStart: curr?.trimStart ?? 0,
              trimEnd: curr?.trimEnd ?? slot.duration,
              fit: curr?.fit || 'cover',
              useOriginalAudio: curr?.useOriginalAudio ?? false,
              shortBehavior: curr?.shortBehavior || 'loop',
              extraMediaIds: [...(curr?.extraMediaIds || []), ...added.map((a) => a.id)],
            },
          },
        };
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể thêm clip bổ sung.');
    } finally {
      setLoadingSlotId(null);
    }
  };

  const handleBatchReplacePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg(null);
    setBatchNotice(null);
    setBatchLoading(true);
    try {
      const assets: MediaAsset[] = [];
      for (const file of files.slice(0, slots.length)) {
        const asset = await createMediaAssetFromFile(file, false);
        if (asset.type === 'video' || asset.type === 'image') {
          assets.push(asset);
        }
      }
      if (assets.length === 0) {
        throw new Error('Không có tệp video hoặc hình ảnh hợp lệ.');
      }

      setUploadedMedia((prev) => [...prev, ...assets]);
      const warningsMap: Record<string, string> = {};
      const assignedPairs: Array<{ slot: TemplateComponent; asset: MediaAsset }> = [];
      let shortCount = 0;

      setDraft((prev) => {
        const nextAssignments = { ...prev.assignments };
        assets.forEach((asset, idx) => {
          const targetSlot = slots[idx];
          if (!targetSlot) return;
          const check = validateAssetForSlot(targetSlot, asset);
          if (check.error) {
            warningsMap[targetSlot.id] = check.error;
            return;
          }
          if (check.warning) {
            warningsMap[targetSlot.id] = check.warning;
            shortCount++;
          }
          const prevSlot = nextAssignments[targetSlot.id];
          const speed = Math.max(0.25, Math.min(4, prevSlot?.speed ?? targetSlot.speed ?? 1));
          const keptDur = targetSlot.duration;
          const requiredSpan = roundTime(keptDur * speed);
          nextAssignments[targetSlot.id] = {
            slotId: targetSlot.id,
            mediaAssetId: asset.id,
            extraMediaIds: [],
            mediaType: asset.type === 'image' ? 'image' : 'video',
            customDuration: keptDur,
            speed,
            trimStart: 0,
            trimEnd:
              asset.type === 'video'
                ? roundTime(Math.min(asset.duration, requiredSpan))
                : keptDur,
            fit: 'cover',
            useOriginalAudio: prevSlot?.useOriginalAudio ?? false,
            shortBehavior: 'loop',
            thumbnailUrl: undefined,
          };
          assignedPairs.push({ slot: targetSlot, asset });
        });
        return { ...prev, assignments: nextAssignments };
      });

      setSlotWarnings(warningsMap);
      setSlotErrors({});
      assignedPairs.forEach(({ slot, asset }) => applySmartTrimInBackground(slot, asset));

      const noticeParts: string[] = [];
      if (files.length < slots.length) {
        noticeParts.push(
          `Bạn đã chọn ${assets.length}/${slots.length} video — còn thiếu ${slots.length - assets.length} video.`
        );
      } else if (files.length > slots.length) {
        noticeParts.push(
          `Mẫu cần ${slots.length} video; đã nạp ${slots.length} video đầu tiên trong ${files.length} tệp bạn chọn.`
        );
      }
      if (shortCount > 0) {
        noticeParts.push(
          `Có ${shortCount} video ngắn hơn thời lượng yêu cầu — hãy bấm "Tinh chỉnh" để bật Slow-motion.`
        );
      }
      setBatchNotice(noticeParts.length > 0 ? noticeParts.join(' ') : null);
      setOpenSection('videos');

      setIsPlaying(false);
      setSegmentStopAt(null);
      setPlayheadTime(roundTime(slots[0]?.startTime || 0));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không thể nạp hàng loạt video.');
    } finally {
      setBatchLoading(false);
    }
  };

  const handleFocusSlot = useCallback((slot: TemplateComponent) => {
    setIsPlaying(false);
    setSegmentStopAt(null);
    setPlayheadTime(roundTime(slot.startTime + Math.min(0.2, slot.duration * 0.25)));
  }, []);

  const handleTogglePlayPreview = useCallback(() => {
    if (isPlaying) {
      setIsPlaying(false);
      setSegmentStopAt(null);
      return;
    }
    if (playheadTime >= Math.max(0, totalDuration - 0.08)) {
      setPlayheadTime(0);
    }
    setSegmentStopAt(null);
    setIsPlaying(true);
  }, [isPlaying, playheadTime, totalDuration]);

  const handleSelectLut = useCallback((lutId: string) => {
    setDraft((prev) => ({
      ...prev,
      selectedLutId: lutId,
      lutIntensity:
        !isIdentityLutId(lutId) && (prev.lutIntensity ?? 1) <= 0.01
          ? 1
          : prev.lutIntensity ?? 1,
    }));
  }, []);

  const handleLutIntensityChange = useCallback((intensity: number) => {
    const clamped = Math.max(0, Math.min(1, Math.round(intensity * 100) / 100));
    setDraft((prev) => ({
      ...prev,
      lutIntensity: clamped,
    }));
  }, []);

  const handleResetColorGrading = useCallback(() => {
    const defLutId = simpleCfg.defaultLutId ?? 'lut_preset_original';
    const defIntensity =
      template.globalColor?.lut?.enabled && template.globalColor.lut.lutId === defLutId
        ? template.globalColor.lut.intensity ?? 1
        : 1;
    setDraft((prev) => ({
      ...prev,
      selectedLutId: defLutId,
      lutIntensity: defIntensity,
    }));
  }, [simpleCfg.defaultLutId, template.globalColor?.lut]);

  const handleMainTitleChange = useCallback(
    (val: string) => {
      if (!canShowTitleSection || primaryTitleComp?.editableRules?.allowTextEdit === false) return;
      const maxLen = primaryTitleComp?.editableRules?.maxTextLength;
      const safeVal = maxLen && maxLen > 0 ? val.slice(0, maxLen) : val;
      setDraft((prev) => ({
        ...prev,
        mainTitleText: safeVal,
        textOverrides: primaryTitleComp
          ? { ...prev.textOverrides, [primaryTitleComp.id]: safeVal }
          : prev.textOverrides,
      }));
    },
    [canShowTitleSection, primaryTitleComp]
  );

  const handleSecondaryTitleChange = useCallback(
    (val: string) => {
      if (!canShowTitleSection || secondaryTitleComp?.editableRules?.allowTextEdit === false) return;
      const maxLen = secondaryTitleComp?.editableRules?.maxTextLength;
      const safeVal = maxLen && maxLen > 0 ? val.slice(0, maxLen) : val;
      setDraft((prev) => ({
        ...prev,
        secondaryTitleText: safeVal,
        textOverrides: secondaryTitleComp
          ? { ...prev.textOverrides, [secondaryTitleComp.id]: safeVal }
          : prev.textOverrides,
      }));
    },
    [canShowTitleSection, secondaryTitleComp]
  );

  const handleTitlePresetChange = useCallback((preset: TitleAnimationPresetId) => {
    setDraft((prev) => ({
      ...prev,
      titleAnimationPreset: preset,
    }));
  }, []);

  const handleMusicChange = useCallback((nextMusic: TemplateMusicOverrideDraft) => {
    setDraft((prev) => ({
      ...prev,
      musicOverride: nextMusic,
    }));
  }, []);

  const handleBrandInfoChange = useCallback((nextBrand: TemplateBrandInfoDraft) => {
    setDraft((prev) => ({
      ...prev,
      brandInfo: nextBrand,
      logoEnabled: !nextBrand.logoCleared,
      selectedLogoId: nextBrand.logoAssetId ?? prev.selectedLogoId,
    }));
  }, []);

  const resolveTextOverrideKey = useCallback((clip: TimelineClip): string => {
    if (clip.id.startsWith('simple_main_title_')) return '__simple_main_title__';
    if (clip.id.startsWith('intro_ptxt_')) {
      return `__intro_ptxt__${clip.templateComponentId || clip.id.replace('intro_ptxt_', '')}`;
    }
    if (clip.id.startsWith('tpl_txt_')) {
      return clip.templateComponentId || clip.id.replace('tpl_txt_', '');
    }
    return clip.id;
  }, []);

  const activePrimaryTitleClip = useMemo(() => {
    const textClips = assembledProject.clips.filter(
      (c): c is TextClip =>
        c.type === 'text' &&
        !c.locked &&
        c.textRole !== 'brand_info' &&
        c.trackId !== 'track_subtitle' &&
        !c.captionData
    );
    return (
      textClips.find((c) => c.textRole === 'main_title') ??
      textClips[0] ??
      null
    );
  }, [assembledProject.clips]);

  const primaryTitleOverrideKey = useMemo(
    () => (activePrimaryTitleClip ? resolveTextOverrideKey(activePrimaryTitleClip) : null),
    [activePrimaryTitleClip, resolveTextOverrideKey]
  );

  const primaryTitleBaseFontSize = useMemo(() => {
    if (!activePrimaryTitleClip) return 44;
    if (activePrimaryTitleClip.id.startsWith('tpl_txt_')) {
      return (
        primaryTitleComp?.textConfig?.fontSize ??
        (template.aspectRatio === '9:16' || template.aspectRatio === '4:5' ? 44 : 52)
      );
    }
    if (activePrimaryTitleClip.id.startsWith('intro_ptxt_')) {
      return template.aspectRatio === '9:16' || template.aspectRatio === '4:5' ? 42 : 52;
    }
    if (activePrimaryTitleClip.id.startsWith('simple_main_title_')) {
      return template.aspectRatio === '9:16' || template.aspectRatio === '4:5' ? 44 : 52;
    }
    return activePrimaryTitleClip.fontSize || 44;
  }, [activePrimaryTitleClip, primaryTitleComp, template.aspectRatio]);

  const primaryTitleScale = useMemo(() => {
    if (!activePrimaryTitleClip) return 1;
    return (
      Math.round(
        (activePrimaryTitleClip.fontSize / Math.max(12, primaryTitleBaseFontSize)) * 100
      ) / 100
    );
  }, [activePrimaryTitleClip, primaryTitleBaseFontSize]);

  const handleChangePrimaryTitlePosition = useCallback(
    (x: number, y: number) => {
      if (!primaryTitleOverrideKey) return;
      const nx = Math.round(x * 10) / 10;
      const ny = Math.round(y * 10) / 10;
      setDraft((prev) => ({
        ...prev,
        textPositionOverrides: {
          ...(prev.textPositionOverrides ?? {}),
          [primaryTitleOverrideKey]: { x: nx, y: ny },
        },
        textTransformOverrides: {
          ...(prev.textTransformOverrides ?? {}),
          [primaryTitleOverrideKey]: {
            ...(prev.textTransformOverrides?.[primaryTitleOverrideKey] ?? {}),
            x: nx,
            y: ny,
          },
        },
      }));
    },
    [primaryTitleOverrideKey]
  );

  const handleChangePrimaryTitleScale = useCallback(
    (nextScale: number) => {
      if (!primaryTitleOverrideKey) return;
      const clampedScale = Math.max(0.5, Math.min(1.9, nextScale));
      const nextFontSize = Math.max(
        16,
        Math.min(140, Math.round(primaryTitleBaseFontSize * clampedScale))
      );
      setDraft((prev) => ({
        ...prev,
        textTransformOverrides: {
          ...(prev.textTransformOverrides ?? {}),
          [primaryTitleOverrideKey]: {
            ...(prev.textTransformOverrides?.[primaryTitleOverrideKey] ?? {}),
            fontSize: nextFontSize,
            lowerThird: undefined,
          },
        },
      }));
    },
    [primaryTitleOverrideKey, primaryTitleBaseFontSize]
  );

  const handleResetPrimaryTitleTransform = useCallback(() => {
    if (!primaryTitleOverrideKey) return;
    setDraft((prev) => {
      const nextPos = { ...(prev.textPositionOverrides ?? {}) };
      const nextTf = { ...(prev.textTransformOverrides ?? {}) };
      delete nextPos[primaryTitleOverrideKey];
      delete nextTf[primaryTitleOverrideKey];
      return {
        ...prev,
        textPositionOverrides: nextPos,
        textTransformOverrides: nextTf,
      };
    });
  }, [primaryTitleOverrideKey]);

  const handleFocusTitleOnCanvas = useCallback(() => {
    if (!activePrimaryTitleClip) return;
    setIsPlaying(false);
    setSegmentStopAt(null);
    const inSpan =
      playheadTime >= activePrimaryTitleClip.startTime &&
      playheadTime < activePrimaryTitleClip.startTime + activePrimaryTitleClip.duration;
    if (!inSpan) {
      setPlayheadTime(
        roundTime(
          activePrimaryTitleClip.startTime +
            Math.min(0.4, activePrimaryTitleClip.duration * 0.35)
        )
      );
    }
    setSelectedCanvasClipId(activePrimaryTitleClip.id);
  }, [activePrimaryTitleClip, playheadTime]);

  const handleFocusMarkOnCanvas = useCallback(
    (preferredSeekTime?: number) => {
      const markClips = assembledProject.clips.filter(
        (c): c is TextClip => c.type === 'text' && c.textRole === 'brand_info'
      );
      if (markClips.length === 0) return;
      setIsPlaying(false);
      setSegmentStopAt(null);
      const visibleNow = markClips.find(
        (c) => playheadTime >= c.startTime && playheadTime < c.startTime + c.duration
      );
      const targetClip = visibleNow ?? markClips[0];
      if (!visibleNow) {
        const nextT =
          preferredSeekTime !== undefined
            ? preferredSeekTime
            : roundTime(targetClip.startTime + Math.min(0.35, targetClip.duration * 0.25));
        setPlayheadTime(nextT);
      }
      setSelectedCanvasClipId(targetClip.id);
    },
    [assembledProject.clips, playheadTime]
  );

  const handleCanvasUpdateClipPosition = useCallback(
    (clipId: string, x: number, y: number) => {
      const clip = assembledProject.clips.find((c) => c.id === clipId);
      if (!clip || clip.locked) return;
      const nx = Math.round(x * 10) / 10;
      const ny = Math.round(y * 10) / 10;

      if (clipId.startsWith('simple_mark_')) {
        if (!simpleCfg.allowBrandInfo || isTrackTextLocked) return;
        setDraft((prev) => ({
          ...prev,
          brandInfo: prev.brandInfo
            ? { ...prev.brandInfo, markX: nx, markY: ny }
            : prev.brandInfo,
        }));
        return;
      }
      if (clipId.startsWith('simple_brand_logo_') || clipId.startsWith('tpl_logo_')) {
        if (!simpleCfg.allowBrandInfo || isLogoLockedByAdmin) return;
        setDraft((prev) => ({ ...prev, watermarkX: nx, watermarkY: ny }));
        return;
      }
      if (clip.type !== 'text') return;
      const sourceComp = clip.templateComponentId
        ? template.components.find((c) => c.id === clip.templateComponentId)
        : undefined;
      if (sourceComp?.editableRules?.allowTransform === false) return;
      if (clip.textRole === 'brand_info' && (!simpleCfg.allowBrandInfo || isTrackTextLocked)) return;
      if (clip.textRole !== 'brand_info' && (!simpleCfg.allowTitleCustomization || isTrackTextLocked)) {
        return;
      }

      const key = resolveTextOverrideKey(clip);
      setDraft((prev) => ({
        ...prev,
        textPositionOverrides: {
          ...(prev.textPositionOverrides ?? {}),
          [key]: { x: nx, y: ny },
        },
        textTransformOverrides: {
          ...(prev.textTransformOverrides ?? {}),
          [key]: {
            ...(prev.textTransformOverrides?.[key] ?? {}),
            x: nx,
            y: ny,
          },
        },
      }));
    },
    [
      assembledProject.clips,
      template.components,
      simpleCfg.allowBrandInfo,
      simpleCfg.allowTitleCustomization,
      isTrackTextLocked,
      isLogoLockedByAdmin,
      resolveTextOverrideKey,
    ]
  );

  const handleCanvasUpdateClipPatch = useCallback(
    (clipId: string, patch: Partial<TimelineClip>) => {
      const clip = assembledProject.clips.find((c) => c.id === clipId);
      if (!clip || clip.locked) return;

      if (clipId.startsWith('simple_mark_')) {
        if (!simpleCfg.allowBrandInfo || isTrackTextLocked) return;
        const textPatch = patch as Partial<TextClip>;
        setDraft((prev) => {
          if (!prev.brandInfo) return prev;
          const allTpls =
            loadedTitleTemplates.length > 0
              ? loadedTitleTemplates
              : createDefaultTitleTemplatesFromPresets();
          const markTpl = allTpls.find(
            (t) => t.id === prev.brandInfo?.selectedMarkTemplateId
          );
          const baseFs = markTpl?.textConfig.fontSize ?? 36;
          let nextScale = prev.brandInfo.markScale;
          if (textPatch.fontSize !== undefined && baseFs > 0) {
            nextScale =
              Math.round(
                Math.max(0.45, Math.min(2.2, textPatch.fontSize / baseFs)) * 100
              ) / 100;
          }
          let nextLineTexts = prev.brandInfo.markLineTexts;
          let nextCustomText = prev.brandInfo.markCustomText;
          if (textPatch.lowerThird?.lines) {
            nextLineTexts = textPatch.lowerThird.lines.map((l) => l.text);
          } else if (textPatch.text !== undefined && !markTpl?.textConfig.lowerThird) {
            nextCustomText = textPatch.text;
          }
          return {
            ...prev,
            brandInfo: {
              ...prev.brandInfo,
              ...(textPatch.x !== undefined
                ? { markX: Math.round(textPatch.x * 10) / 10 }
                : {}),
              ...(textPatch.y !== undefined
                ? { markY: Math.round(textPatch.y * 10) / 10 }
                : {}),
              ...(nextScale !== undefined ? { markScale: nextScale } : {}),
              ...(textPatch.maxWidthPercent !== undefined
                ? { markMaxWidthPercent: Math.round(textPatch.maxWidthPercent) }
                : {}),
              ...(textPatch.rotation !== undefined
                ? { markRotation: Math.round(textPatch.rotation) }
                : {}),
              ...(nextLineTexts !== undefined ? { markLineTexts: nextLineTexts } : {}),
              ...(nextCustomText !== undefined ? { markCustomText: nextCustomText } : {}),
            },
          };
        });
        return;
      }

      if (clipId.startsWith('simple_brand_logo_') || clipId.startsWith('tpl_logo_')) {
        if (!simpleCfg.allowBrandInfo || isLogoLockedByAdmin) return;
        const ovPatch = patch as Partial<OverlayClip>;
        setDraft((prev) => ({
          ...prev,
          ...(ovPatch.x !== undefined ? { watermarkX: Math.round(ovPatch.x * 10) / 10 } : {}),
          ...(ovPatch.y !== undefined ? { watermarkY: Math.round(ovPatch.y * 10) / 10 } : {}),
          ...(ovPatch.scale !== undefined
            ? { watermarkScale: Math.round(ovPatch.scale) }
            : {}),
        }));
        return;
      }

      if (clip.type === 'text') {
        const sourceComp = clip.templateComponentId
          ? template.components.find((c) => c.id === clip.templateComponentId)
          : undefined;
        if (clip.textRole === 'brand_info' && (!simpleCfg.allowBrandInfo || isTrackTextLocked)) {
          return;
        }
        if (clip.textRole !== 'brand_info' && (!simpleCfg.allowTitleCustomization || isTrackTextLocked)) {
          return;
        }
        const allowText = sourceComp?.editableRules?.allowTextEdit !== false;
        const allowTf = sourceComp?.editableRules?.allowTransform !== false;
        const maxLen = sourceComp?.editableRules?.maxTextLength;
        const textPatch = patch as Partial<TextClip>;
        const patchedText =
          allowText && textPatch.text !== undefined
            ? maxLen && maxLen > 0
              ? textPatch.text.slice(0, maxLen)
              : textPatch.text
            : undefined;
        const key = resolveTextOverrideKey(clip);
        setDraft((prev) => {
          const prevTf = prev.textTransformOverrides?.[key] ?? {};
          const nextTf = allowTf
            ? {
                ...prevTf,
                ...(textPatch.x !== undefined ? { x: Math.round(textPatch.x * 10) / 10 } : {}),
                ...(textPatch.y !== undefined ? { y: Math.round(textPatch.y * 10) / 10 } : {}),
                ...(textPatch.fontSize !== undefined
                  ? { fontSize: Math.round(textPatch.fontSize) }
                  : {}),
                ...(textPatch.maxWidthPercent !== undefined
                  ? { maxWidthPercent: Math.round(textPatch.maxWidthPercent) }
                  : {}),
                ...(textPatch.rotation !== undefined
                  ? { rotation: Math.round(textPatch.rotation) }
                  : {}),
                ...(allowText && textPatch.lowerThird !== undefined
                  ? { lowerThird: textPatch.lowerThird }
                  : {}),
              }
            : prevTf;

          const isMain =
            clip.textRole === 'main_title' || clip.id.startsWith('simple_main_title_');
          const isSec = clip.textRole === 'secondary_title';

          return {
            ...prev,
            ...(patchedText !== undefined && isMain ? { mainTitleText: patchedText } : {}),
            ...(patchedText !== undefined && isSec ? { secondaryTitleText: patchedText } : {}),
            ...(patchedText !== undefined && clip.templateComponentId
              ? {
                  textOverrides: {
                    ...prev.textOverrides,
                    [clip.templateComponentId]: patchedText,
                  },
                }
              : {}),
            textTransformOverrides: {
              ...(prev.textTransformOverrides ?? {}),
              [key]: nextTf,
            },
          };
        });
      }
    },
    [
      assembledProject.clips,
      loadedTitleTemplates,
      template.components,
      simpleCfg.allowBrandInfo,
      simpleCfg.allowTitleCustomization,
      isTrackTextLocked,
      isLogoLockedByAdmin,
      resolveTextOverrideKey,
    ]
  );

  const handleExportNow = useCallback(() => {
    if (!publishing.allowExport) return;
    setIsPlaying(false);
    setSegmentStopAt(null);
    if (slots.length > 0 && replacedCount < slots.length && !showMissingExportConfirm) {
      setShowMissingExportConfirm(true);
      return;
    }
    setShowMissingExportConfirm(false);
    onExportCompiledProject(assembledProject);
  }, [
    publishing.allowExport,
    slots.length,
    replacedCount,
    showMissingExportConfirm,
    onExportCompiledProject,
    assembledProject,
  ]);

  const canOpenInTimeline =
    Boolean(onOpenInTimelineEditor) && Boolean(publishing.allowTimelineEdit);

  const handleOpenInTimeline = async () => {
    if (!onOpenInTimelineEditor || !canOpenInTimeline || openingTimeline) return;
    setIsPlaying(false);
    setOpeningTimeline(true);
    setErrorMsg(null);
    try {
      const timelineProject: ProjectState = {
        ...assembledProject,
        id: generateId('proj'),
        name: `${projectName.trim() || template.name} (Timeline)`,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await clearActiveTemplateDraftFromDb().catch(() => {});
      await onOpenInTimelineEditor(timelineProject);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể chuyển sang trình chỉnh sửa Timeline.'
      );
    } finally {
      setOpeningTimeline(false);
    }
  };

  const editingSlot = useMemo(
    () => (editingSlotId ? slots.find((s) => s.id === editingSlotId) ?? null : null),
    [editingSlotId, slots]
  );
  const editingAssignment = editingSlot ? draft.assignments[editingSlot.id] : undefined;
  const editingAssignedAsset = editingAssignment?.mediaAssetId
    ? uploadedMedia.find((m) => m.id === editingAssignment.mediaAssetId)
    : undefined;
  const editingExtraAssets = (editingAssignment?.extraMediaIds || [])
    .map((id) => uploadedMedia.find((m) => m.id === id))
    .filter((a): a is MediaAsset => Boolean(a));

  const uploadedLogoAsset = draft.brandInfo?.logoMediaId
    ? uploadedMedia.find((m) => m.id === draft.brandInfo?.logoMediaId)
    : undefined;

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0B132B] text-[#F1F5F9]">
      <input
        ref={singleMediaInputRef}
        type="file"
        accept="video/*,image/*"
        onChange={handleSingleFilePicked}
        className="hidden"
      />
      <input
        ref={singleVideoInputRef}
        type="file"
        accept="video/*"
        onChange={handleSingleFilePicked}
        className="hidden"
      />
      <input
        ref={singleImageInputRef}
        type="file"
        accept="image/*"
        onChange={handleSingleFilePicked}
        className="hidden"
      />
      <input
        ref={extraMediaInputRef}
        type="file"
        multiple
        accept="video/*,image/*"
        onChange={handleExtraFootagePicked}
        className="hidden"
      />
      <input
        ref={batchInputRef}
        type="file"
        multiple
        accept="video/*,image/*"
        onChange={handleBatchReplacePicked}
        className="hidden"
      />

      <AudioPlaybackEngine
        audioClips={audioClips}
        media={assembledProject.media}
        tracks={assembledProject.tracks}
        playheadTime={playheadTime}
        isPlaying={isPlaying}
      />

      {/* Compact Midnight Navy Studio Top Navigation Bar */}
      <header className="px-3 sm:px-5 py-2.5 border-b border-[#3A506B]/45 bg-[#0B132B] flex items-center justify-between gap-3 shrink-0 z-20">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            type="button"
            onClick={() => {
              exitedToLibraryRef.current = true;
              setIsPlaying(false);
              clearActiveTemplateDraftFromDb().catch(() => {});
              onBackToLibrary();
            }}
            className="min-h-[40px] px-3 rounded-xl bg-[#1C2541] hover:bg-[#27355B] border border-[#3A506B]/60 text-xs font-semibold text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap transition-colors"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#5BC0BE]" />
            <span className="hidden sm:inline">Thư viện mẫu</span>
            <span className="sm:hidden">Mẫu</span>
          </button>

          <div className="min-w-0 flex-1">
            <input
              type="text"
              value={projectName}
              onChange={(e) => setProjectName(e.target.value)}
              aria-label="Tên video"
              className="w-full max-w-xs bg-transparent text-xs sm:text-sm font-display font-bold text-[#F1F5F9] focus:outline-none focus:border-b focus:border-[#5BC0BE] truncate"
            />
            <div className="text-[11px] text-[#9FB3C8] font-mono-tabular truncate">
              {template.aspectRatio} · {formatTimecode(totalDuration, false)}
              {slots.length > 0 ? ` · ${replacedCount}/${slots.length} cảnh` : ''}
              {autosaveStatus === 'saved' ? ' · Đã lưu' : ''}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {canOpenInTimeline && (
            <button
              type="button"
              disabled={openingTimeline}
              onClick={() => void handleOpenInTimeline()}
              className="hidden sm:flex min-h-[40px] px-3 rounded-xl bg-[#1C2541] hover:bg-[#27355B] border border-[#3A506B]/60 text-xs font-semibold text-[#F1F5F9] items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
            >
              <Scissors className="w-3.5 h-3.5 text-[#5BC0BE]" />
              <span>{openingTimeline ? 'Đang mở...' : 'Timeline Pro'}</span>
            </button>
          )}

          <button
            type="button"
            disabled={!publishing.allowExport}
            onClick={handleExportNow}
            className="min-h-[40px] px-3.5 sm:px-4 rounded-xl bg-[#5BC0BE] hover:bg-[#70D0CE] disabled:opacity-45 disabled:cursor-not-allowed text-xs sm:text-[13px] font-bold text-[#0B132B] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-sm transition-colors"
          >
            <Download className="w-4 h-4 stroke-[2.5]" />
            <span>Xuất Video</span>
          </button>
        </div>
      </header>

      {/* Main Unified Scroll Canvas: Dark Preview Stage + Light Customization Stack */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {/* Top Cinema Stage */}
        <section className="bg-[#0B132B] border-b border-[#3A506B]/45 px-3 sm:px-6 pt-3 pb-5">
          <div className="max-w-3xl mx-auto rounded-2xl bg-[#1C2541] border border-[#3A506B]/60 overflow-hidden shadow-[0_20px_50px_rgba(4,9,24,0.65)]">
            {/* Stage Header */}
            <div className="px-4 sm:px-5 py-3 flex items-center justify-between gap-2">
              <span className="text-[15px] font-display font-bold text-[#F1F5F9]">
                Template Editor
              </span>
              <span className="text-[12px] font-semibold text-[#5BC0BE]">
                Simple Mode
              </span>
            </div>

            {/* Live Video Preview Frame */}
            <div className="px-3 sm:px-4">
              <div className="h-[260px] sm:h-[340px] rounded-xl overflow-hidden bg-[#090F22] border border-[#3A506B]/50">
                <PreviewCanvas
                  clips={assembledProject.clips}
                  media={assembledProject.media}
                  tracks={assembledProject.tracks}
                  globalColor={assembledProject.globalColor}
                  luts={loadedLuts}
                  aspectRatio={template.aspectRatio}
                  playheadTime={playheadTime}
                  totalDuration={totalDuration}
                  isPlaying={isPlaying}
                  selectedClipIds={selectedCanvasClipId ? [selectedCanvasClipId] : []}
                  onSetPlayheadTime={setPlayheadTime}
                  onSetIsPlaying={(val) => {
                    if (!val) setSegmentStopAt(null);
                    setIsPlaying(val);
                  }}
                  onSetAspectRatio={() => {}}
                  onSelectClip={setSelectedCanvasClipId}
                  onUpdateClipPosition={handleCanvasUpdateClipPosition}
                  onUpdateClipPatch={handleCanvasUpdateClipPatch}
                  hideHeader
                  ultraCompactBar
                  compactMobile
                  lockAspectRatio
                  previewFullOpen={isPreviewFull}
                  onPreviewFullChange={setIsPreviewFull}
                  onExportFromPreview={handleExportNow}
                />
              </div>
            </div>

            {/* Timecode & Preview Action Strip */}
            <div className="px-4 sm:px-5 py-2.5 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTogglePlayPreview}
                  aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                  className="w-8 h-8 rounded-lg bg-[#0B132B]/70 hover:bg-[#3A506B]/60 border border-[#3A506B]/50 text-[#F1F5F9] flex items-center justify-center cursor-pointer transition-colors"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current text-[#5BC0BE]" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-0.5 text-[#5BC0BE]" />
                  )}
                </button>
                <span className="text-[12.5px] font-mono-tabular text-[#CBD5E1]">
                  {formatTimecode(playheadTime, false)} / {formatTimecode(totalDuration, false)}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleTogglePlayPreview}
                  className="min-h-[34px] px-3 rounded-lg bg-[#0B132B]/70 hover:bg-[#3A506B]/60 border border-[#3A506B]/50 text-[12.5px] font-semibold text-[#F1F5F9] cursor-pointer transition-colors"
                >
                  {isPlaying ? 'Pause' : 'Preview'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsPreviewFull(true)}
                  title="Xem toàn màn hình"
                  aria-label="Xem toàn màn hình"
                  className="w-[34px] h-[34px] rounded-lg bg-[#0B132B]/70 hover:bg-[#3A506B]/60 border border-[#3A506B]/50 text-[#5BC0BE] flex items-center justify-center cursor-pointer transition-colors"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Lower Midnight-Teal Customization Accordion Stack */}
        <section className="px-3 sm:px-6 py-6 sm:py-7 pb-safe bg-[#0B132B]">
          <div className="max-w-3xl mx-auto space-y-3.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <h1 className="text-[18px] font-display font-bold text-[#F1F5F9]">
                {slots.length > 0 ? `Bạn cần chuẩn bị ${slots.length} video` : 'Tùy chỉnh video'}
              </h1>
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-2xl bg-red-950/60 border border-red-400/40 text-xs text-red-200 flex items-start justify-between gap-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-400" />
                  <span>{errorMsg}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setErrorMsg(null)}
                  aria-label="Đóng thông báo lỗi"
                  className="text-red-300 hover:text-white cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* A. My Videos */}
            {canShowVideosSection && (
              <SimpleMyVideosSection
                isOpen={openSection === 'videos'}
                onToggleOpen={() => toggleSection('videos')}
                slots={slots}
                assignments={draft.assignments}
                uploadedMedia={uploadedMedia}
                templateFps={template.fps}
                batchNotice={batchNotice}
                slotWarnings={slotWarnings}
                slotErrors={slotErrors}
                loadingSlotId={loadingSlotId}
                batchLoading={batchLoading}
                onBatchUpload={() => batchInputRef.current?.click()}
                onReplaceSlot={triggerSingleSlotReplace}
                onOpenRefineSlot={(slot) => {
                  handleFocusSlot(slot);
                  setEditingSlotId(slot.id);
                }}
                onFocusSlot={handleFocusSlot}
              />
            )}

            {/* B. Color Grading */}
            {canShowColorSection && (
              <SimpleColorLookSection
                isOpen={openSection === 'color'}
                onToggleOpen={() => toggleSection('color')}
                selectedLutId={
                  draft.selectedLutId ??
                  simpleCfg.defaultLutId ??
                  'lut_preset_original'
                }
                lutIntensity={draft.lutIntensity ?? 1}
                defaultLutId={simpleCfg.defaultLutId ?? 'lut_preset_original'}
                customLuts={loadedLuts}
                configuredLutIds={accessConfig.simpleColorGradingLutIds}
                previewSampleThumbUrl={previewSampleThumbUrl}
                onSelectLut={handleSelectLut}
                onChangeLutIntensity={handleLutIntensityChange}
                onResetToDefault={handleResetColorGrading}
                onAddedCustomLut={(lut) => {
                  setLoadedLuts((prev) => {
                    const next = prev.filter((item) => item.id !== lut.id);
                    return [lut, ...next];
                  });
                }}
              />
            )}

            {/* C. Title Customization */}
            {canShowTitleSection && (
              <SimpleTitleSection
                isOpen={openSection === 'title'}
                onToggleOpen={() => toggleSection('title')}
                mainTitleText={draft.mainTitleText ?? ''}
                secondaryTitleText={draft.secondaryTitleText ?? ''}
                allowSecondaryTitle={simpleCfg.allowSecondaryTitle}
                allowTextEdit={primaryTitleComp?.editableRules?.allowTextEdit !== false}
                allowTransform={primaryTitleComp?.editableRules?.allowTransform !== false}
                maxTextLength={primaryTitleComp?.editableRules?.maxTextLength}
                selectedPreset={
                  draft.titleAnimationPreset ??
                  simpleCfg.defaultTitleAnimationPreset ??
                  'fade_in_out'
                }
                allowedPresets={simpleCfg.allowedTitleAnimations}
                aspectRatio={template.aspectRatio}
                titlePosition={
                  activePrimaryTitleClip
                    ? { x: activePrimaryTitleClip.x, y: activePrimaryTitleClip.y }
                    : undefined
                }
                titleScale={primaryTitleScale}
                isTitleSelectedOnCanvas={Boolean(
                  activePrimaryTitleClip &&
                    selectedCanvasClipId === activePrimaryTitleClip.id
                )}
                hasActiveTitleClip={Boolean(activePrimaryTitleClip)}
                onChangeMainTitle={handleMainTitleChange}
                onChangeSecondaryTitle={handleSecondaryTitleChange}
                onChangePreset={handleTitlePresetChange}
                onChangeTitlePosition={handleChangePrimaryTitlePosition}
                onChangeTitleScale={handleChangePrimaryTitleScale}
                onFocusTitleOnCanvas={handleFocusTitleOnCanvas}
                onResetTitleTransform={handleResetPrimaryTitleTransform}
              />
            )}

            {/* D. Background Music */}
            {canShowMusicSection && draft.musicOverride && (
              <SimpleMusicSection
                isOpen={openSection === 'music'}
                onToggleOpen={() => toggleSection('music')}
                musicOverride={draft.musicOverride}
                libraryMusicAssets={libraryMusicAssets}
                customAudioAssets={customAudioAssets}
                templateMusicName={templateMusicMeta.name}
                templateMusicUrl={templateMusicMeta.url}
                hasForegroundVoice={hasForegroundVoice}
                allowDuckingConfig={simpleCfg.allowDuckingConfig}
                allowReplaceMusic={editableBgmComp?.editableRules?.allowAudioReplace !== false}
                allowVolumeChange={editableBgmComp?.editableRules?.allowAudioVolume !== false}
                onChangeMusic={handleMusicChange}
                onAddCustomAudioAsset={(asset) =>
                  setUploadedMedia((prev) => [...prev, asset])
                }
              />
            )}

            {/* E. Mark (Admin-allowed Title Templates & Logo) */}
            {canShowBrandSection && draft.brandInfo && (
              <SimpleBrandInfoSection
                isOpen={openSection === 'brand'}
                onToggleOpen={() => toggleSection('brand')}
                brandInfo={draft.brandInfo}
                logos={logos}
                uploadedLogoAsset={uploadedLogoAsset}
                titleTemplates={loadedTitleTemplates}
                accessConfig={accessConfig}
                allowedMarkTemplateIds={simpleCfg.allowedMarkTemplateIds}
                isLogoLockedByAdmin={isLogoLockedByAdmin}
                isTrackTextLockedByAdmin={isTrackTextLocked}
                totalDuration={totalDuration}
                onChangeBrandInfo={handleBrandInfoChange}
                onAddUploadedLogo={(asset) =>
                  setUploadedMedia((prev) => [...prev, asset])
                }
                onFocusMarkOnCanvas={handleFocusMarkOnCanvas}
                onSeekToTime={(seekT) => {
                  setIsPlaying(false);
                  setSegmentStopAt(null);
                  setPlayheadTime(seekT);
                }}
              />
            )}

            {/* F. Locked & Optional Elements */}
            {(simpleCfg.hasLockedVoiceOrSubtitles !== false ||
              lockedSummaryItems.length > 0 ||
              optionalComponents.length > 0 ||
              hasSubtitleClips) && (
              <SimpleLockedSection
                allowSubtitleVisibilityToggle={Boolean(
                  simpleCfg.allowSubtitleVisibilityToggle
                )}
                subtitlesVisible={draft.subtitlesVisible !== false}
                hasSubtitleClips={hasSubtitleClips}
                lockedItems={lockedSummaryItems}
                optionalComponents={optionalComponents}
                optionalEnabled={draft.optionalEnabled}
                onToggleOptional={(compId, enabled) =>
                  setDraft((prev) => ({
                    ...prev,
                    optionalEnabled: {
                      ...prev.optionalEnabled,
                      [compId]: enabled,
                    },
                  }))
                }
                onToggleSubtitlesVisible={(visible) =>
                  setDraft((prev) => ({
                    ...prev,
                    subtitlesVisible: visible,
                  }))
                }
              />
            )}
          </div>
        </section>
      </div>

      {/* Missing Scenes Export Confirmation Modal */}
      {showMissingExportConfirm && (
        <div className="fixed inset-0 z-50 bg-[#0B132B]/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl bg-[#1C2541] border border-[#3A506B] p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#0B132B] border border-[#5BC0BE]/40 text-[#5BC0BE] flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-[15px] font-display font-bold text-[#F1F5F9]">
                  Chưa thay đủ video cho tất cả cảnh
                </h3>
                <p className="text-[13px] text-[#B8CAE0]">
                  Còn {slots.length - replacedCount}/{slots.length} cảnh chưa có video mới. Các cảnh trống sẽ giữ nguyên nền mặc định của mẫu khi xuất.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowMissingExportConfirm(false);
                  setOpenSection('videos');
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#0B132B] hover:bg-[#131E3D] border border-[#3A506B] text-[13px] font-semibold text-[#E2E8F0] cursor-pointer"
              >
                Quay lại chọn video
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMissingExportConfirm(false);
                  onExportCompiledProject(assembledProject);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-[#5BC0BE] hover:bg-[#70D0CE] text-[13px] font-bold text-[#0B132B] cursor-pointer"
              >
                Vẫn xuất Video
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Tinh chỉnh modal: chọn phân đoạn, kiểm tra thời lượng & khung hình, Slow-motion */}
      <FootageReplaceSheet
        isOpen={Boolean(editingSlot)}
        slot={editingSlot}
        assignment={editingAssignment}
        assignedAsset={editingAssignedAsset}
        extraAssets={editingExtraAssets}
        templateAspectRatio={template.aspectRatio}
        templateFps={template.fps}
        rhythmAllowsDuration={rhythmAllowsDuration}
        slotWarning={editingSlot ? slotWarnings[editingSlot.id] : undefined}
        onClose={() => setEditingSlotId(null)}
        onConfirm={(syncThumb) => {
          const targetSlot = editingSlot;
          const targetAsset = editingAssignedAsset;
          const targetTrimStart = editingAssignment?.trimStart ?? 0;
          setEditingSlotId(null);
          if (!targetSlot || !targetAsset || targetAsset.type !== 'video') return;
          if (syncThumb) {
            setDraft((prev) => {
              const curr = prev.assignments[targetSlot.id];
              if (!curr || curr.mediaAssetId !== targetAsset.id) return prev;
              return {
                ...prev,
                assignments: {
                  ...prev.assignments,
                  [targetSlot.id]: { ...curr, thumbnailUrl: syncThumb },
                },
              };
            });
            return;
          }
          void captureVideoFrameAtTime(targetAsset.objectUrl, targetTrimStart).then((thumb) => {
            if (!thumb || !mountedRef.current) return;
            setDraft((prev) => {
              const curr = prev.assignments[targetSlot.id];
              if (!curr || curr.mediaAssetId !== targetAsset.id) return prev;
              return {
                ...prev,
                assignments: {
                  ...prev.assignments,
                  [targetSlot.id]: { ...curr, thumbnailUrl: thumb },
                },
              };
            });
          });
        }}
        onPickVideo={() => {
          if (!editingSlot) return;
          pendingSlotIdRef.current = editingSlot.id;
          singleVideoInputRef.current?.click();
        }}
        onPickImage={() => {
          if (!editingSlot) return;
          pendingSlotIdRef.current = editingSlot.id;
          singleImageInputRef.current?.click();
        }}
        onPickExtraMedia={() => {
          if (!editingSlot) return;
          pendingSlotIdRef.current = editingSlot.id;
          extraMediaInputRef.current?.click();
        }}
        onRemoveExtraMedia={(idx) => {
          if (!editingSlot) return;
          setDraft((prev) => ({
            ...prev,
            assignments: {
              ...prev.assignments,
              [editingSlot.id]: {
                ...prev.assignments[editingSlot.id],
                extraMediaIds: (prev.assignments[editingSlot.id]?.extraMediaIds || []).filter(
                  (_, i) => i !== idx
                ),
              },
            },
          }));
        }}
        onUpdateAssignment={(updater) => {
          if (!editingSlot) return;
          const slotSpeed = Math.max(0.25, Math.min(4, editingSlot.speed ?? 1));
          setDraft((prev) => {
            const curr = prev.assignments[editingSlot.id] ?? {
              slotId: editingSlot.id,
              speed: slotSpeed,
              trimStart: 0,
              trimEnd: roundTime(editingSlot.duration * slotSpeed),
              fit: 'cover' as const,
              useOriginalAudio: false,
              shortBehavior: 'loop' as const,
            };
            const next = updater(curr);
            return {
              ...prev,
              assignments: {
                ...prev.assignments,
                [editingSlot.id]: next,
              },
            };
          });
        }}
        onUpdateDuration={(nextDur) => {
          if (!editingSlot) return;
          updateSlotDuration(editingSlot, nextDur, editingAssignedAsset);
        }}
        onClearSlot={() => {
          if (!editingSlot) return;
          handleClearSlot(editingSlot.id);
          setEditingSlotId(null);
        }}
      />
    </div>
  );
};
