import {
  AdjustmentClip,
  AudioClip,
  LowerThirdConfig,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  TimelineTrack,
  TitleAnimationPresetId,
  VideoClip,
} from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  IntroOutroPreset,
  SharedIntroOutroConfig,
  TemplateCategory,
  TemplateComponent,
  TemplateSlotAssignment,
  TemplateUsageDraft,
  TitleDesignTemplate,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
  resolveComponentPermission,
} from '../types/template';
import {
  cloneLowerThirdConfig,
  createDefaultTitleTemplatesFromPresets,
} from '../template-admin/lowerThirdPresets';
import { scaleLowerThirdConfig } from '../utils/canvasOverlayRenderer';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { isIdentityLutId } from '../color-engine/lutPresets';
import { DEFAULT_TRACKS, normalizeProjectTracks } from '../hooks/useProjectStore';
import { generateId, getProjectDuration, getResolutionForAspectRatio, roundTime } from '../utils/timecode';
import {
  getTitleAnimationPresetConfig,
  resolveSafeTitlePosition,
} from '../utils/titleAnimationEngine';
import {
  brandLogoToMediaAsset,
  buildSharedIntroTimelineClips,
  buildSharedOutroTimelineClips,
  createTemplateAmbientMusicAsset,
} from './sharedIntroOutroDefaults';

export function brandAssetToMediaAsset(item: BrandAssetItem): MediaAsset {
  return {
    id: `ba_${item.id}`,
    name: item.name,
    type: item.mediaType === 'font' ? 'image' : item.mediaType,
    mimeType: item.mimeType,
    size: item.size,
    duration: item.duration ?? 5,
    width: item.width,
    height: item.height,
    thumbnailUrl: item.mediaType === 'image' ? item.objectUrl : undefined,
    objectUrl: item.objectUrl,
    blob: item.blob,
    createdAt: item.createdAt,
    isBrandAsset: true,
  };
}

export function getLockedTrackIdSet(template: VideoTemplateDefinition): Set<string> {
  return new Set((template.tracks ?? []).filter((t) => t.locked).map((t) => t.id));
}

export function getTemplateReplaceableSlots(template: VideoTemplateDefinition): TemplateComponent[] {
  const lockedTrackIds = getLockedTrackIdSet(template);
  return template.components
    .filter((c) => {
      if (lockedTrackIds.has(c.trackId)) return false;
      const perm = resolveComponentPermission(c);
      return (
        perm === 'replaceable' &&
        (c.kind === 'video_slot' || c.kind === 'image_slot')
      );
    })
    .sort((a, b) => (a.slotOrder ?? 999) - (b.slotOrder ?? 999) || a.startTime - b.startTime);
}

export function getTemplateEditableTexts(template: VideoTemplateDefinition): TemplateComponent[] {
  const lockedTrackIds = getLockedTrackIdSet(template);
  return template.components
    .filter((c) => {
      if (lockedTrackIds.has(c.trackId)) return false;
      if (c.trackId === 'track_subtitle') return false;
      if (c.textConfig?.textRole === 'brand_info') return false;
      const perm = resolveComponentPermission(c);
      const isEditablePerm =
        perm === 'editable' || (perm === 'replaceable' && Boolean(c.textConfig)) || (!c.locked && c.replaceable);
      const hasAnyUserControl =
        c.editableRules?.allowTextEdit !== false || c.editableRules?.allowTransform !== false;
      return (
        c.kind === 'text' &&
        isEditablePerm &&
        hasAnyUserControl &&
        Boolean(c.textConfig)
      );
    })
    .sort((a, b) => a.startTime - b.startTime);
}

export function getTemplateOptionalComponents(template: VideoTemplateDefinition): TemplateComponent[] {
  const lockedTrackIds = getLockedTrackIdSet(template);
  return template.components
    .filter((c) => !lockedTrackIds.has(c.trackId) && resolveComponentPermission(c) === 'optional')
    .sort((a, b) => a.startTime - b.startTime);
}

export function getTemplateEditableAudio(template: VideoTemplateDefinition): TemplateComponent[] {
  const lockedTrackIds = getLockedTrackIdSet(template);
  return template.components
    .filter((c) => {
      if (lockedTrackIds.has(c.trackId)) return false;
      const perm = resolveComponentPermission(c);
      return c.kind === 'audio' && perm === 'editable' && c.audioConfig;
    })
    .sort((a, b) => a.startTime - b.startTime);
}

export function createInitialTemplateDraft(
  rawTemplate: VideoTemplateDefinition,
  sharedConfig: SharedIntroOutroConfig,
  logos: BrandLogoAsset[]
): TemplateUsageDraft {
  const template = normalizeTemplateDefinition(rawTemplate);
  const slots = getTemplateReplaceableSlots(template);
  const editableTexts = getTemplateEditableTexts(template);
  const optionals = getTemplateOptionalComponents(template);
  const editableAudio = getTemplateEditableAudio(template);

  const assignments: Record<string, TemplateSlotAssignment> = {};
  for (const s of slots) {
    const speed = Math.max(0.25, Math.min(4, s.speed ?? 1));
    assignments[s.id] = {
      slotId: s.id,
      customDuration: s.duration,
      trimStart: s.inPoint ?? 0,
      trimEnd: s.outPoint ?? roundTime((s.inPoint ?? 0) + s.duration * speed),
      fit: 'cover',
      useOriginalAudio: false,
      shortBehavior: 'loop',
    };
  }

  const textOverrides: Record<string, string> = {};
  for (const t of editableTexts) {
    textOverrides[t.id] = t.textConfig?.text ?? '';
  }

  const optionalEnabled: Record<string, boolean> = {};
  for (const op of optionals) {
    optionalEnabled[op.id] = true;
  }

  const audioVolumeOverrides: Record<string, number> = {};
  for (const au of editableAudio) {
    audioVolumeOverrides[au.id] = au.audioConfig?.volume ?? 0.5;
  }

  const defaultLogo =
    logos.find((l) => l.id === template.watermark.logoId) ||
    logos.find((l) => l.id === sharedConfig.selectedLogoId) ||
    logos.find((l) => l.isDefault) ||
    logos[0];

  const primaryTitleComp =
    editableTexts.find((t) => t.textConfig?.textRole === 'main_title') ?? editableTexts[0];
  const secondaryTitleComp =
    editableTexts.find((t) => t.textConfig?.textRole === 'secondary_title') ??
    (editableTexts.length >= 2
      ? editableTexts.find((t) => t.id !== primaryTitleComp?.id)
      : undefined);

  const defaultAnimPreset: TitleAnimationPresetId =
    primaryTitleComp?.textConfig?.titleAnimation?.preset ??
    template.simpleEditorConfig?.defaultTitleAnimationPreset ??
    'fade_in_out';

  const bgmComp = template.components.find(
    (c) => c.kind === 'audio' && (c.audioConfig?.audioRole ?? 'bgm') === 'bgm'
  );
  const selectedLutId = template.globalColor?.lut?.enabled
    ? template.globalColor.lut.lutId
    : template.simpleEditorConfig?.defaultLutId ?? 'lut_preset_original';
  const lutIntensity = template.globalColor?.lut?.enabled
    ? template.globalColor.lut.intensity ?? 1
    : 1;

  return {
    templateId: template.id,
    aspectRatio: template.aspectRatio,
    assignments,
    textOverrides,
    textPositionOverrides: {},
    optionalEnabled,
    audioVolumeOverrides,
    logoEnabled: template.logoEnabled,
    selectedLogoId: defaultLogo?.id,
    watermarkX: template.watermark.x ?? sharedConfig.watermarkDefaultX,
    watermarkY: template.watermark.y ?? sharedConfig.watermarkDefaultY,
    watermarkScale: template.watermark.scale ?? sharedConfig.watermarkDefaultScale,
    watermarkOpacity: template.watermark.opacity ?? sharedConfig.watermarkDefaultOpacity,
    selectedLutId,
    lutIntensity,
    mainTitleText:
      primaryTitleComp?.textConfig?.text ?? template.introOutro.introTitle ?? template.name,
    secondaryTitleText:
      secondaryTitleComp?.textConfig?.text ??
      (template.simpleEditorConfig?.allowSecondaryTitle ? sharedConfig.tagline : ''),
    titleAnimationPreset: defaultAnimPreset,
    brandInfo: {
      companyName: '',
      website: '',
      phone: '',
      address: '',
      logoAssetId: defaultLogo?.id,
      displayMode: 'persistent',
      selectedMarkTemplateId: undefined,
    },
    musicOverride: {
      mode: 'template',
      volume: bgmComp?.audioConfig?.volume ?? 0.42,
      duckingEnabled: bgmComp?.audioConfig?.duckingEnabled ?? true,
      duckingAmount: bgmComp?.audioConfig?.duckingAmount ?? 0.55,
      loop: bgmComp?.audioConfig?.loop ?? false,
    },
    subtitlesVisible: true,
  };
}

export function instantiateProjectFromTemplate(params: {
  template: VideoTemplateDefinition;
  draft: TemplateUsageDraft;
  mediaPool: MediaAsset[];
  logos: BrandLogoAsset[];
  brandAssets?: BrandAssetItem[];
  introOutroPresets?: IntroOutroPreset[];
  titleTemplates?: TitleDesignTemplate[];
  sharedConfig: SharedIntroOutroConfig;
  projectName?: string;
  includeAdminOnly?: boolean;
}): ProjectState {
  const {
    template: rawTemplate,
    draft,
    mediaPool,
    logos,
    brandAssets = [],
    introOutroPresets = [],
    titleTemplates = [],
    sharedConfig,
    projectName,
    includeAdminOnly = false,
  } = params;
  const template = normalizeTemplateDefinition(rawTemplate);
  const now = Date.now();
  const aspectRatio =
    template.publishing?.allowAspectRatioSwitch && draft.aspectRatio
      ? draft.aspectRatio
      : template.aspectRatio;
  const resolution = getResolutionForAspectRatio(aspectRatio);

  const lockedTrackIds = getLockedTrackIdSet(template);
  const isTrackLocked = (trackId?: string) => Boolean(trackId && lockedTrackIds.has(trackId));
  const isCompEffectivelyLocked = (comp: TemplateComponent) => {
    const p = resolveComponentPermission(comp);
    return p === 'locked' || p === 'admin_only' || isTrackLocked(comp.trackId);
  };

  const allowVideoReplaceCfg = template.simpleEditorConfig?.allowVideoReplace !== false;
  const allowColorLookCfg = template.simpleEditorConfig?.allowColorLook !== false;
  const allowTitleCustomizationCfg =
    template.simpleEditorConfig?.allowTitleCustomization !== false;
  const allowSecondaryTitleCfg =
    allowTitleCustomizationCfg && template.simpleEditorConfig?.allowSecondaryTitle !== false;
  const allowMusicCustomizationCfg =
    template.simpleEditorConfig?.allowMusicCustomization !== false;
  const allowDuckingCfg = template.simpleEditorConfig?.allowDuckingConfig !== false;
  const allowBrandInfoCfg = template.simpleEditorConfig?.allowBrandInfo !== false;

  const clips: TimelineClip[] = [];
  const usedMediaMap = new Map<string, MediaAsset>();
  const mediaById = new Map(mediaPool.map((m) => [m.id, m]));
  const brandAssetById = new Map(brandAssets.map((b) => [b.id, b]));
  const presetById = new Map(introOutroPresets.map((p) => [p.id, p]));

  const resolveBrandMediaAsset = (brandAssetId?: string): MediaAsset | undefined => {
    if (!brandAssetId) return undefined;
    const item = brandAssetById.get(brandAssetId);
    if (!item || item.mediaType === 'font') return undefined;
    const converted = brandAssetToMediaAsset(item);
    usedMediaMap.set(converted.id, converted);
    return converted;
  };

  const brandDraft = draft.brandInfo;
  const effectiveDisplayMode =
    brandDraft?.displayMode ??
    template.simpleEditorConfig?.defaultBrandDisplayMode ??
    'end_card';

  const effectiveBrandConfig: SharedIntroOutroConfig = {
    ...sharedConfig,
    companyName: brandDraft?.companyName?.trim()
      ? brandDraft.companyName
      : sharedConfig.companyName,
    website: brandDraft?.website?.trim()
      ? brandDraft.website
      : sharedConfig.website,
    hotline: brandDraft?.phone?.trim()
      ? brandDraft.phone
      : sharedConfig.hotline,
  };

  const formatBrandLines = (includeAll = true): string => {
    const compName = (effectiveBrandConfig.companyName || '').trim();
    const web = (effectiveBrandConfig.website || '').trim();
    const phone = (effectiveBrandConfig.hotline || '').trim();
    const addr = (brandDraft?.address || '').trim();
    const parts: string[] = [];
    if (compName) parts.push(compName);
    if (web) parts.push(web);
    if (phone) parts.push(phone.toLowerCase().includes('hotline') ? phone : `Hotline: ${phone}`);
    if (includeAll && addr) parts.push(addr);
    return parts.join('\n');
  };

  const customBrandLogoMedia =
    brandDraft?.logoMediaId && !brandDraft?.logoCleared
      ? mediaById.get(brandDraft.logoMediaId)
      : undefined;
  const effectiveLogoEnabled = brandDraft
    ? !brandDraft.logoCleared && Boolean(customBrandLogoMedia || brandDraft.logoAssetId || draft.logoEnabled)
    : draft.logoEnabled ?? template.logoEnabled;
  const chosenLogo = effectiveLogoEnabled
    ? logos.find((l) => l.id === (brandDraft?.logoAssetId ?? draft.selectedLogoId)) ||
      logos.find((l) => l.id === template.watermark.logoId) ||
      logos.find((l) => l.isDefault) ||
      logos[0]
    : undefined;

  const logoMediaAsset =
    customBrandLogoMedia ?? (chosenLogo ? brandLogoToMediaAsset(chosenLogo) : undefined);
  if (logoMediaAsset) {
    usedMediaMap.set(logoMediaAsset.id, logoMediaAsset);
  }

  const editableTextsForRoles = getTemplateEditableTexts(template);
  const primaryTitleCompId = (
    editableTextsForRoles.find((t) => t.textConfig?.textRole === 'main_title') ??
    editableTextsForRoles[0]
  )?.id;
  const secondaryTitleCompId = (
    editableTextsForRoles.find((t) => t.textConfig?.textRole === 'secondary_title') ??
    (editableTextsForRoles.length >= 2
      ? editableTextsForRoles.find((t) => t.id !== primaryTitleCompId)
      : undefined)
  )?.id;

  const hasOutroComponent = template.components.some((c) => c.kind === 'outro');
  const hasIntroComponent = template.components.some((c) => c.kind === 'intro');
  let didEmitCornerWatermark = false;
  let introEndsAt = 0;
  let outroStartsAt: number | null = null;

  let hasCustomAmbientNeed = false;

  const sortedComponents = [...template.components].sort(
    (a, b) => a.startTime - b.startTime || a.layerOrder - b.layerOrder
  );

  const slotTimingById = new Map<string, { startTime: number; duration: number }>();
  const manuallyPositionedTextIds = new Set<string>();

  // Track ripple shift when any replaceable footage slot has customDuration or keep_shorter
  const slotShiftEvents: Array<{ origEnd: number; delta: number }> = [];
  const getShiftAt = (origStartTime: number): number => {
    let total = 0;
    for (const ev of slotShiftEvents) {
      if (origStartTime >= ev.origEnd - 0.05) {
        total = roundTime(total + ev.delta);
      }
    }
    return total;
  };

  for (const comp of sortedComponents) {
    const perm = resolveComponentPermission(comp);
    const trackLocked = isTrackLocked(comp.trackId);
    const effectiveLocked = perm === 'locked' || perm === 'admin_only' || trackLocked;
    if (perm === 'admin_only' && !includeAdminOnly) {
      continue;
    }
    if (perm === 'optional' && !trackLocked && draft.optionalEnabled?.[comp.id] === false) {
      continue;
    }

    const shiftedStart = Math.max(0, roundTime(comp.startTime + getShiftAt(comp.startTime)));

    if (comp.kind === 'intro') {
      const linkedPreset = template.introOutro.introPresetId
        ? presetById.get(template.introOutro.introPresetId)
        : undefined;
      const presetLogo = resolveBrandMediaAsset(linkedPreset?.logoBrandAssetId) ?? logoMediaAsset;
      const bgAsset =
        resolveBrandMediaAsset(comp.brandAssetId) ??
        resolveBrandMediaAsset(linkedPreset?.backgroundBrandAssetId) ??
        (comp.mediaAssetId ? mediaById.get(comp.mediaAssetId) : undefined);

      const canOverrideIntroTitle =
        !effectiveLocked && allowTitleCustomizationCfg && editableTextsForRoles.length === 0;
      const resolvedIntroTitle =
        canOverrideIntroTitle && draft.mainTitleText !== undefined
          ? draft.mainTitleText
          : linkedPreset?.subtitle || template.introOutro.introTitle;
      introEndsAt = Math.max(introEndsAt, roundTime(shiftedStart + comp.duration));

      if (bgAsset) {
        usedMediaMap.set(bgAsset.id, bgAsset);
        const speed = Math.max(0.25, comp.speed ?? 1);
        const inPoint = Math.max(0, comp.inPoint ?? 0);
        const rawSrcDur = bgAsset.type === 'image' ? comp.duration : Math.max(0.2, (bgAsset.duration ?? comp.duration) - inPoint);
        const shouldLoop = bgAsset.type === 'video' && comp.duration * speed > rawSrcDur + 0.08;
        const outPoint =
          bgAsset.type === 'image'
            ? comp.duration
            : shouldLoop
            ? roundTime(inPoint + rawSrcDur)
            : roundTime(inPoint + Math.min(rawSrcDur, comp.duration * speed));

        clips.push({
          id: `intro_media_${comp.id}`,
          trackId: 'track_video',
          type: 'video',
          name: comp.name || linkedPreset?.name || 'Intro Thiện Linh',
          mediaId: bgAsset.id,
          startTime: shiftedStart,
          duration: comp.duration,
          inPoint,
          outPoint,
          loop: shouldLoop,
          speed,
          volume: 0,
          muted: true,
          fit: comp.fit || 'cover',
          x: comp.transform?.x ?? 50,
          y: comp.transform?.y ?? 50,
          scale: comp.transform?.widthPercent ? comp.transform.widthPercent / 100 : 1,
          widthPercent: comp.transform?.widthPercent ?? 100,
          heightPercent: comp.transform?.heightPercent ?? 100,
          rotation: comp.transform?.rotation,
          opacity: comp.transform?.opacity,
          sourceWidth: bgAsset.width,
          sourceHeight: bgAsset.height,
          projectAspectRatio: aspectRatio,
          crop: comp.crop,
          transitionIn: comp.transitionIn,
          transitionDuration: comp.transitionDuration,
          fadeIn: comp.fadeIn,
          fadeOut: comp.fadeOut,
          colorAdjustments: comp.colorAdjustments,
          lut: comp.lut,
          effectConfig: comp.effect ?? (linkedPreset ? { preset: linkedPreset.effect, intensity: 0.55 } : undefined),
          locked: effectiveLocked,
          templateComponentId: comp.id,
        });
        if (linkedPreset?.headline || (canOverrideIntroTitle && draft.mainTitleText)) {
          const resolvedIntroPresetId =
            canOverrideIntroTitle && draft.titleAnimationPreset && draft.titleAnimationPreset !== 'none'
              ? draft.titleAnimationPreset
              : linkedPreset?.titleAnimationPreset;
          const introTitleAnim =
            resolvedIntroPresetId && resolvedIntroPresetId !== 'none'
              ? getTitleAnimationPresetConfig(resolvedIntroPresetId)
              : undefined;
          const introTxtKey = `__intro_ptxt__${comp.id}`;
          const introTf = canOverrideIntroTitle ? draft.textTransformOverrides?.[introTxtKey] : undefined;
          const introPos = canOverrideIntroTitle ? draft.textPositionOverrides?.[introTxtKey] : undefined;
          const introClipId = `intro_ptxt_${comp.id}`;
          if (introTf?.x !== undefined || introTf?.y !== undefined || introPos !== undefined) {
            manuallyPositionedTextIds.add(introClipId);
          }
          clips.push({
            id: introClipId,
            trackId: 'track_text',
            type: 'text',
            name: 'Tiêu đề Intro',
            startTime: roundTime(shiftedStart + Math.min(0.3, comp.duration * 0.2)),
            duration: roundTime(Math.max(0.3, comp.duration - Math.min(0.5, comp.duration * 0.3))),
            inPoint: 0,
            outPoint: roundTime(Math.max(0.3, comp.duration - Math.min(0.5, comp.duration * 0.3))),
            text:
              canOverrideIntroTitle && draft.mainTitleText !== undefined
                ? draft.mainTitleText
                : linkedPreset?.headline || '',
            presetId: 'main_title',
            fontFamily: 'Plus Jakarta Sans',
            fontSize:
              introTf?.fontSize ?? (aspectRatio === '9:16' || aspectRatio === '4:5' ? 42 : 52),
            fontWeight: '700',
            color: linkedPreset?.accentColor || '#D4A359',
            textAlign: 'center',
            x: introTf?.x ?? introPos?.x ?? 50,
            y: introTf?.y ?? introPos?.y ?? 55,
            maxWidthPercent: introTf?.maxWidthPercent ?? 86,
            rotation: introTf?.rotation,
            backgroundColor: '#0B0C0E',
            backgroundOpacity: 0.55,
            opacity: 1,
            fadeIn: introTitleAnim && introTitleAnim.preset !== 'none' ? 0 : 0.35,
            fadeOut: introTitleAnim && introTitleAnim.preset !== 'none' ? 0 : 0.3,
            textRole: editableTextsForRoles.length === 0 ? 'main_title' : undefined,
            locked: effectiveLocked || !allowTitleCustomizationCfg,
            templateComponentId: comp.id,
            titleAnimation: introTitleAnim,
          });
        }
      } else {
        const introClips = buildSharedIntroTimelineClips({
          config: linkedPreset
            ? {
                ...sharedConfig,
                companyName: linkedPreset.headline || sharedConfig.companyName,
                tagline: linkedPreset.subtitle || sharedConfig.tagline,
                backgroundColor: linkedPreset.backgroundColor || sharedConfig.backgroundColor,
                accentColor: linkedPreset.accentColor || sharedConfig.accentColor,
              }
            : sharedConfig,
          logoMedia: presetLogo,
          startAt: shiftedStart,
          durationOverride: comp.duration ?? template.introOutro.introDuration,
          titleOverride: resolvedIntroTitle,
          aspectRatio,
          locked: effectiveLocked,
          idPrefix: `intro_${comp.id}`,
        });
        clips.push(
          ...introClips.map((ic) => {
            if (ic.type === 'text') {
              const canEditSharedIntroText = !effectiveLocked && allowTitleCustomizationCfg;
              const icTf = canEditSharedIntroText ? draft.textTransformOverrides?.[ic.id] : undefined;
              const icPos = canEditSharedIntroText ? draft.textPositionOverrides?.[ic.id] : undefined;
              if (icTf?.x !== undefined || icTf?.y !== undefined || icPos !== undefined) {
                manuallyPositionedTextIds.add(ic.id);
              }
              const resolvedSharedIntroPreset =
                canEditSharedIntroText &&
                draft.titleAnimationPreset &&
                draft.titleAnimationPreset !== 'none'
                  ? draft.titleAnimationPreset
                  : linkedPreset?.titleAnimationPreset;
              const useCustomAnim = Boolean(
                resolvedSharedIntroPreset &&
                  resolvedSharedIntroPreset !== 'none' &&
                  (ic.id.endsWith('_intro_sub') || ic.id.endsWith('_intro_brand_txt'))
              );
              const animOffset = ic.id.endsWith('_intro_sub') ? 0.14 : 0;
              return {
                ...ic,
                x: icTf?.x ?? icPos?.x ?? ic.x,
                y: icTf?.y ?? icPos?.y ?? ic.y,
                fontSize: icTf?.fontSize ?? ic.fontSize,
                maxWidthPercent: icTf?.maxWidthPercent ?? ic.maxWidthPercent,
                rotation: icTf?.rotation ?? ic.rotation,
                locked: effectiveLocked || ic.locked || !allowTitleCustomizationCfg,
                ...(useCustomAnim && resolvedSharedIntroPreset
                  ? {
                      fadeIn: 0,
                      fadeOut: 0,
                      titleAnimation: getTitleAnimationPresetConfig(
                        resolvedSharedIntroPreset,
                        animOffset > 0 ? { startOffsetSec: animOffset } : undefined
                      ),
                    }
                  : {}),
                templateComponentId: comp.id,
              };
            }
            return { ...ic, locked: effectiveLocked || ic.locked, templateComponentId: comp.id };
          })
        );
      }
      continue;
    }

    if (comp.kind === 'outro') {
      outroStartsAt = outroStartsAt === null ? shiftedStart : Math.min(outroStartsAt, shiftedStart);
      const linkedPreset = template.introOutro.outroPresetId
        ? presetById.get(template.introOutro.outroPresetId)
        : undefined;
      const presetLogo = resolveBrandMediaAsset(linkedPreset?.logoBrandAssetId) ?? logoMediaAsset;
      const bgAsset =
        resolveBrandMediaAsset(comp.brandAssetId) ??
        resolveBrandMediaAsset(linkedPreset?.backgroundBrandAssetId) ??
        (comp.mediaAssetId ? mediaById.get(comp.mediaAssetId) : undefined);

      if (bgAsset) {
        usedMediaMap.set(bgAsset.id, bgAsset);
        const speed = Math.max(0.25, comp.speed ?? 1);
        const inPoint = Math.max(0, comp.inPoint ?? 0);
        const rawSrcDur = bgAsset.type === 'image' ? comp.duration : Math.max(0.2, (bgAsset.duration ?? comp.duration) - inPoint);
        const shouldLoop = bgAsset.type === 'video' && comp.duration * speed > rawSrcDur + 0.08;
        const outPoint =
          bgAsset.type === 'image'
            ? comp.duration
            : shouldLoop
            ? roundTime(inPoint + rawSrcDur)
            : roundTime(inPoint + Math.min(rawSrcDur, comp.duration * speed));

        clips.push({
          id: `outro_media_${comp.id}`,
          trackId: 'track_video',
          type: 'video',
          name: comp.name || linkedPreset?.name || 'Outro Thiện Linh',
          mediaId: bgAsset.id,
          startTime: shiftedStart,
          duration: comp.duration,
          inPoint,
          outPoint,
          loop: shouldLoop,
          speed,
          volume: 0,
          muted: true,
          fit: comp.fit || 'cover',
          x: comp.transform?.x ?? 50,
          y: comp.transform?.y ?? 50,
          scale: comp.transform?.widthPercent ? comp.transform.widthPercent / 100 : 1,
          widthPercent: comp.transform?.widthPercent ?? 100,
          heightPercent: comp.transform?.heightPercent ?? 100,
          rotation: comp.transform?.rotation,
          opacity: comp.transform?.opacity,
          sourceWidth: bgAsset.width,
          sourceHeight: bgAsset.height,
          projectAspectRatio: aspectRatio,
          crop: comp.crop,
          transitionIn: comp.transitionIn,
          transitionDuration: comp.transitionDuration,
          fadeIn: comp.fadeIn,
          fadeOut: comp.fadeOut,
          colorAdjustments: comp.colorAdjustments,
          lut: comp.lut,
          effectConfig: comp.effect ?? (linkedPreset ? { preset: linkedPreset.effect, intensity: 0.55 } : undefined),
          locked: effectiveLocked,
          templateComponentId: comp.id,
        });
      } else {
        const useEndCardBrand = allowBrandInfoCfg && !effectiveLocked && effectiveDisplayMode === 'end_card';
        const brandSubtitleText = allowBrandInfoCfg && !effectiveLocked ? formatBrandLines(true) : '';
        const outroBaseConfig =
          allowBrandInfoCfg && !effectiveLocked ? effectiveBrandConfig : sharedConfig;
        const outroClips = buildSharedOutroTimelineClips({
          config: linkedPreset
            ? {
                ...outroBaseConfig,
                companyName:
                  useEndCardBrand && outroBaseConfig.companyName
                    ? outroBaseConfig.companyName
                    : linkedPreset.headline || outroBaseConfig.companyName,
                website:
                  useEndCardBrand && outroBaseConfig.website
                    ? outroBaseConfig.website
                    : linkedPreset.subtitle || outroBaseConfig.website,
                hotline:
                  useEndCardBrand && outroBaseConfig.hotline
                    ? outroBaseConfig.hotline
                    : linkedPreset.extraInfo || outroBaseConfig.hotline,
                backgroundColor: linkedPreset.backgroundColor || outroBaseConfig.backgroundColor,
                accentColor: linkedPreset.accentColor || outroBaseConfig.accentColor,
              }
            : outroBaseConfig,
          logoMedia: useEndCardBrand ? presetLogo : undefined,
          startAt: shiftedStart,
          durationOverride: comp.duration ?? template.introOutro.outroDuration,
          subtitleOverride: useEndCardBrand
            ? brandSubtitleText || template.introOutro.outroSubtitle
            : template.introOutro.outroSubtitle || linkedPreset?.headline || '',
          aspectRatio,
          locked: effectiveLocked,
          idPrefix: `outro_${comp.id}`,
        });
        const outroAnimPreset = linkedPreset?.titleAnimationPreset;
        const hasOutroAnim = Boolean(outroAnimPreset && outroAnimPreset !== 'none');
        clips.push(
          ...outroClips.map((oc) => ({
            ...oc,
            locked: effectiveLocked || oc.locked,
            ...(oc.type === 'text' && hasOutroAnim && outroAnimPreset
              ? {
                  fadeIn: 0,
                  fadeOut: 0,
                  titleAnimation: getTitleAnimationPresetConfig(outroAnimPreset),
                }
              : {}),
            templateComponentId: comp.id,
          }))
        );
      }
      continue;
    }

    if (comp.kind === 'video_slot' || comp.kind === 'image_slot') {
      const canReplaceSlot =
        !effectiveLocked && perm === 'replaceable' && allowVideoReplaceCfg;
      const assignment = canReplaceSlot ? draft.assignments[comp.id] : undefined;
      const allowTrimRule = comp.replaceableRules?.allowTrim !== false;
      const allowCropRule = comp.replaceableRules?.allowCrop !== false;
      const targetSlotDuration = Math.max(
        0.5,
        roundTime(assignment?.customDuration ?? comp.duration)
      );
      const primaryAsset = assignment?.mediaAssetId
        ? mediaById.get(assignment.mediaAssetId)
        : resolveBrandMediaAsset(comp.brandAssetId) ??
          (comp.mediaAssetId ? mediaById.get(comp.mediaAssetId) : undefined);

      const extraIds =
        canReplaceSlot && comp.replaceableRules?.allowMultiFootage && assignment?.extraMediaIds
          ? assignment.extraMediaIds
          : [];
      const sequenceAssets = [
        ...(primaryAsset ? [primaryAsset] : []),
        ...extraIds
          .map((id) => mediaById.get(id))
          .filter((a): a is MediaAsset => Boolean(a)),
      ];

      let actualSlotTotalDuration = targetSlotDuration;

      if (sequenceAssets.length > 0) {
        const perAssetDur = roundTime(targetSlotDuration / sequenceAssets.length);
        let generatedTotalDur = 0;

        sequenceAssets.forEach((assignedAsset, seqIdx) => {
          usedMediaMap.set(assignedAsset.id, assignedAsset);
          const sliceStart = roundTime(shiftedStart + seqIdx * perAssetDur);
          const sliceDur =
            seqIdx === sequenceAssets.length - 1
              ? roundTime(shiftedStart + targetSlotDuration - sliceStart)
              : perAssetDur;
          const speed = Math.max(0.25, Math.min(4, assignment?.speed ?? comp.speed ?? 1));

          if (assignedAsset.type === 'image') {
            generatedTotalDur = roundTime(generatedTotalDur + sliceDur);
            const vClip: VideoClip = {
              id: `slot_v_${comp.id}_${seqIdx}`,
              trackId: 'track_video',
              type: 'video',
              name: `${comp.name}: ${assignedAsset.name}`,
              mediaId: assignedAsset.id,
              startTime: sliceStart,
              duration: sliceDur,
              inPoint: 0,
              outPoint: sliceDur,
              volume: 0,
              muted: true,
              fit: assignment?.fit || comp.fit || 'cover',
              transitionIn: seqIdx === 0 ? comp.transitionIn : 'dissolve',
              transitionDuration: seqIdx === 0 ? comp.transitionDuration : 0.35,
              transitionOut: comp.transitionOut,
              transitionOutDuration: comp.transitionOutDuration,
              fadeIn: comp.fadeIn,
              fadeOut: comp.fadeOut,
              speed,
              x: comp.transform?.x ?? 50,
              y: comp.transform?.y ?? 50,
              scale: comp.transform?.widthPercent ? comp.transform.widthPercent / 100 : 1,
              widthPercent: comp.transform?.widthPercent ?? 100,
              heightPercent: comp.transform?.heightPercent ?? 100,
              rotation: comp.transform?.rotation,
              opacity: comp.transform?.opacity,
              sourceWidth: assignedAsset.width,
              sourceHeight: assignedAsset.height,
              projectAspectRatio: aspectRatio,
              crop: allowCropRule ? assignment?.crop ?? comp.crop : comp.crop,
              colorAdjustments: comp.colorAdjustments,
              lut: comp.lut,
              effectConfig: comp.effect,
              locked: effectiveLocked,
              templateSlotId: comp.id,
              templateSlotLabel: comp.name,
            };
            clips.push(vClip);
          } else {
            const trimStart =
              seqIdx === 0
                ? Math.max(
                    0,
                    assignment?.mediaAssetId && allowTrimRule
                      ? assignment.trimStart || 0
                      : comp.inPoint ?? (allowTrimRule ? assignment?.trimStart : 0) ?? 0
                  )
                : 0;
            const rawTrimEnd =
              seqIdx === 0 && allowTrimRule && assignment && assignment.trimEnd > trimStart
                ? Math.min(assignedAsset.duration, assignment.trimEnd)
                : seqIdx === 0 && comp.outPoint && comp.outPoint > trimStart
                ? Math.min(assignedAsset.duration, comp.outPoint)
                : assignedAsset.duration;
            const availableSpan = Math.max(0.2, roundTime(rawTrimEnd - trimStart));
            const isShorter = availableSpan < sliceDur * speed - 0.08;
            const shouldLoop = isShorter && (assignment?.shortBehavior || 'loop') === 'loop';
            const effectiveClipDuration =
              isShorter && assignment?.shortBehavior === 'keep_shorter' && sequenceAssets.length === 1
                ? roundTime(availableSpan / speed)
                : sliceDur;

            generatedTotalDur = roundTime(generatedTotalDur + effectiveClipDuration);

            const allowOrigAudio =
              canReplaceSlot &&
              Boolean(comp.replaceableRules?.allowOriginalAudio ?? comp.allowOriginalAudio);
            const keepOrigAudio = allowOrigAudio && Boolean(assignment?.useOriginalAudio);

            const vClip: VideoClip = {
              id: `slot_v_${comp.id}_${seqIdx}`,
              trackId: 'track_video',
              type: 'video',
              name: `${comp.name}: ${assignedAsset.name}`,
              mediaId: assignedAsset.id,
              startTime: sliceStart,
              duration: effectiveClipDuration,
              inPoint: roundTime(trimStart),
              outPoint: shouldLoop
                ? roundTime(trimStart + availableSpan)
                : roundTime(trimStart + Math.min(availableSpan, effectiveClipDuration * speed)),
              volume: keepOrigAudio ? 1 : comp.allowOriginalAudio && !canReplaceSlot ? 1 : 0,
              muted: !(keepOrigAudio || (Boolean(comp.allowOriginalAudio) && !canReplaceSlot)),
              fit: assignment?.fit || comp.fit || 'cover',
              transitionIn: seqIdx === 0 ? comp.transitionIn : 'dissolve',
              transitionDuration: seqIdx === 0 ? comp.transitionDuration : 0.35,
              transitionOut: comp.transitionOut,
              transitionOutDuration: comp.transitionOutDuration,
              fadeIn: comp.fadeIn,
              fadeOut: comp.fadeOut,
              loop: shouldLoop,
              speed,
              x: comp.transform?.x ?? 50,
              y: comp.transform?.y ?? 50,
              scale: comp.transform?.widthPercent ? comp.transform.widthPercent / 100 : 1,
              widthPercent: comp.transform?.widthPercent ?? 100,
              heightPercent: comp.transform?.heightPercent ?? 100,
              rotation: comp.transform?.rotation,
              opacity: comp.transform?.opacity,
              sourceWidth: assignedAsset.width,
              sourceHeight: assignedAsset.height,
              projectAspectRatio: aspectRatio,
              crop: allowCropRule ? assignment?.crop ?? comp.crop : comp.crop,
              colorAdjustments: comp.colorAdjustments,
              lut: comp.lut,
              effectConfig: comp.effect,
              locked: effectiveLocked,
              templateSlotId: comp.id,
              templateSlotLabel: comp.name,
            };
            clips.push(vClip);
          }
        });

        actualSlotTotalDuration = generatedTotalDur;
      } else {
        const placeholderBg: VideoClip = {
          id: `slot_ph_${comp.id}`,
          trackId: 'track_video',
          type: 'video',
          name: effectiveLocked ? comp.name : `${comp.name} (Chờ thay thế)`,
          startTime: shiftedStart,
          duration: targetSlotDuration,
          inPoint: 0,
          outPoint: targetSlotDuration,
          volume: 0,
          muted: true,
          fit: 'cover',
          transitionIn: comp.transitionIn,
          transitionDuration: comp.transitionDuration,
          fadeIn: comp.fadeIn,
          fadeOut: comp.fadeOut,
          backgroundColor: comp.backgroundColor || '#191D26',
          colorAdjustments: comp.colorAdjustments,
          lut: comp.lut,
          effectConfig: comp.effect,
          locked: effectiveLocked,
          templateSlotId: comp.id,
          templateSlotLabel: comp.name,
        };
        clips.push(placeholderBg);
      }

      slotTimingById.set(comp.id, {
        startTime: shiftedStart,
        duration: actualSlotTotalDuration,
      });

      const delta = roundTime(actualSlotTotalDuration - comp.duration);
      if (Math.abs(delta) >= 0.05) {
        slotShiftEvents.push({
          origEnd: roundTime(comp.startTime + comp.duration),
          delta,
        });
      }
      continue;
    }

    if (comp.kind === 'overlay') {
      const totalShiftSoFar = slotShiftEvents.reduce((s, e) => s + e.delta, 0);
      const isFullSpanOverlay = comp.duration >= template.totalDuration * 0.45;
      const effectiveOvDur = isFullSpanOverlay
        ? Math.max(1, roundTime(comp.duration + totalShiftSoFar))
        : comp.duration;

      if (comp.overlayConfig?.isBrandLogo) {
        const canCustomizeLogo = !effectiveLocked && allowBrandInfoCfg;
        if (canCustomizeLogo && brandDraft && effectiveDisplayMode === 'end_card') {
          continue;
        }
        const explicitBrandLogo = resolveBrandMediaAsset(comp.overlayConfig.brandAssetId);
        const tplDefaultLogoObj =
          logos.find((l) => l.id === template.watermark.logoId) ||
          logos.find((l) => l.isDefault) ||
          logos[0];
        const tplDefaultLogoMedia = tplDefaultLogoObj
          ? brandLogoToMediaAsset(tplDefaultLogoObj)
          : undefined;
        if (tplDefaultLogoMedia) usedMediaMap.set(tplDefaultLogoMedia.id, tplDefaultLogoMedia);

        const resolvedLogo = canCustomizeLogo
          ? logoMediaAsset ?? explicitBrandLogo
          : explicitBrandLogo ?? tplDefaultLogoMedia ?? logoMediaAsset;
        const shouldEmitLogo = canCustomizeLogo
          ? effectiveLogoEnabled && Boolean(resolvedLogo)
          : template.logoEnabled !== false && Boolean(resolvedLogo);
        if (!shouldEmitLogo || !resolvedLogo) continue;

        didEmitCornerWatermark = true;
        const logoOverlay: OverlayClip = {
          id: `tpl_logo_${comp.id}`,
          trackId:
            comp.trackId === 'track_overlay' || comp.trackId === 'track_overlay_fx'
              ? comp.trackId
              : 'track_overlay',
          type: 'overlay',
          name: comp.name,
          mediaId: resolvedLogo.id,
          startTime: shiftedStart,
          duration: effectiveOvDur,
          inPoint: 0,
          outPoint: effectiveOvDur,
          x: canCustomizeLogo
            ? draft.watermarkX ??
              template.watermark.x ??
              comp.overlayConfig.x ??
              sharedConfig.watermarkDefaultX
            : comp.overlayConfig.x ?? template.watermark.x ?? sharedConfig.watermarkDefaultX,
          y: canCustomizeLogo
            ? draft.watermarkY ??
              template.watermark.y ??
              comp.overlayConfig.y ??
              sharedConfig.watermarkDefaultY
            : comp.overlayConfig.y ?? template.watermark.y ?? sharedConfig.watermarkDefaultY,
          scale: canCustomizeLogo
            ? draft.watermarkScale ??
              template.watermark.scale ??
              comp.overlayConfig.scale ??
              sharedConfig.watermarkDefaultScale
            : comp.overlayConfig.scale ?? template.watermark.scale ?? sharedConfig.watermarkDefaultScale,
          opacity: canCustomizeLogo
            ? draft.watermarkOpacity ??
              template.watermark.opacity ??
              comp.overlayConfig.opacity ??
              sharedConfig.watermarkDefaultOpacity
            : comp.overlayConfig.opacity ?? template.watermark.opacity ?? sharedConfig.watermarkDefaultOpacity,
          rotation: comp.transform?.rotation ?? comp.overlayConfig.rotation,
          fadeIn: comp.fadeIn,
          fadeOut: comp.fadeOut,
          locked: effectiveLocked || !allowBrandInfoCfg,
          templateComponentId: comp.id,
        };
        clips.push(logoOverlay);
      } else {
        const asset =
          resolveBrandMediaAsset(comp.overlayConfig?.brandAssetId ?? comp.brandAssetId) ??
          (comp.overlayConfig?.mediaId ? mediaById.get(comp.overlayConfig.mediaId) : undefined);
        if (asset) {
          usedMediaMap.set(asset.id, asset);
          clips.push({
            id: `tpl_ov_${comp.id}`,
            trackId:
              comp.trackId === 'track_overlay' || comp.trackId === 'track_overlay_fx'
                ? comp.trackId
                : 'track_overlay_fx',
            type: 'overlay',
            name: comp.name,
            mediaId: asset.id,
            startTime: shiftedStart,
            duration: effectiveOvDur,
            inPoint: 0,
            outPoint: effectiveOvDur,
            x: comp.overlayConfig?.x ?? comp.transform?.x ?? 50,
            y: comp.overlayConfig?.y ?? comp.transform?.y ?? 50,
            scale:
              comp.overlayConfig?.scale ??
              comp.transform?.widthPercent ??
              (asset.type === 'video' ? 100 : 24),
            opacity: comp.overlayConfig?.opacity ?? comp.transform?.opacity ?? 1,
            rotation: comp.overlayConfig?.rotation ?? comp.transform?.rotation ?? 0,
            fadeIn: comp.fadeIn,
            fadeOut: comp.fadeOut,
            locked: effectiveLocked,
            templateComponentId: comp.id,
          });
        }
      }
      continue;
    }

    if (comp.kind === 'text' && comp.textConfig) {
      const isLockedSubtitle = comp.trackId === 'track_subtitle';
      const isMarkRole = comp.textConfig.textRole === 'brand_info';
      const allowSectionEdit = isMarkRole ? allowBrandInfoCfg : allowTitleCustomizationCfg;
      const isEditablePerm =
        perm === 'editable' ||
        (perm === 'replaceable' && Boolean(comp.textConfig)) ||
        (!comp.locked && comp.replaceable);
      const canEditTextContent =
        !isLockedSubtitle &&
        !effectiveLocked &&
        allowSectionEdit &&
        isEditablePerm &&
        comp.editableRules?.allowTextEdit !== false;
      const canTransformText =
        !isLockedSubtitle &&
        !effectiveLocked &&
        allowSectionEdit &&
        isEditablePerm &&
        comp.editableRules?.allowTransform !== false;

      const isPrimaryTitle = !isMarkRole && !isLockedSubtitle && !effectiveLocked && allowTitleCustomizationCfg && comp.id === primaryTitleCompId;
      const isSecondaryTitle =
        !isMarkRole &&
        !isLockedSubtitle &&
        !effectiveLocked &&
        allowSecondaryTitleCfg &&
        comp.id === secondaryTitleCompId;

      let overrideVal = canEditTextContent ? draft.textOverrides[comp.id] : undefined;
      if (canEditTextContent && isPrimaryTitle && draft.mainTitleText !== undefined) {
        overrideVal = draft.mainTitleText;
      } else if (canEditTextContent && isSecondaryTitle && draft.secondaryTitleText !== undefined) {
        overrideVal = draft.secondaryTitleText;
      }
      const maxLen = comp.editableRules?.maxTextLength;
      if (overrideVal !== undefined && maxLen && maxLen > 0) {
        overrideVal = overrideVal.slice(0, maxLen);
      }

      const activeAnimPreset =
        !isLockedSubtitle &&
        !effectiveLocked &&
        allowTitleCustomizationCfg &&
        (isPrimaryTitle || isSecondaryTitle) &&
        draft.titleAnimationPreset
          ? draft.titleAnimationPreset
          : comp.textConfig.titleAnimation?.preset;
      const resolvedTitleAnimation =
        !isLockedSubtitle &&
        !effectiveLocked &&
        allowTitleCustomizationCfg &&
        activeAnimPreset &&
        activeAnimPreset !== 'none'
          ? getTitleAnimationPresetConfig(
              activeAnimPreset,
              isSecondaryTitle ? { startOffsetSec: 0.16 } : undefined
            )
          : comp.textConfig.titleAnimation;
      const txtTf = canTransformText ? draft.textTransformOverrides?.[comp.id] : undefined;
      const txtPos = canTransformText ? draft.textPositionOverrides?.[comp.id] : undefined;
      const baseLowerThird = txtTf?.lowerThird ?? comp.textConfig.lowerThird;
      let resolvedLowerThird: LowerThirdConfig | undefined = baseLowerThird
        ? {
            ...baseLowerThird,
            accentBar: { ...baseLowerThird.accentBar },
            media: { ...baseLowerThird.media },
            lines: baseLowerThird.lines.map((line, idx) => {
              const overrideLines =
                canEditTextContent && overrideVal !== undefined ? overrideVal.split('\n') : null;
              return {
                ...line,
                text:
                  overrideLines && overrideLines[idx] !== undefined
                    ? overrideLines[idx]
                    : line.text,
                strokes: line.strokes?.map((s) => ({ ...s })),
                textShadow: line.textShadow ? { ...line.textShadow } : undefined,
                titleAnimation: line.titleAnimation ? { ...line.titleAnimation } : undefined,
              };
            }),
          }
        : undefined;
      if (
        resolvedLowerThird &&
        !txtTf?.lowerThird &&
        txtTf?.fontSize !== undefined &&
        comp.textConfig.fontSize > 0
      ) {
        resolvedLowerThird = scaleLowerThirdConfig(
          resolvedLowerThird,
          txtTf.fontSize / comp.textConfig.fontSize
        );
      }
      const usesFrameAnim = Boolean(
        (resolvedTitleAnimation && resolvedTitleAnimation.preset !== 'none') ||
          resolvedLowerThird?.lines.some(
            (l) => l.titleAnimation && l.titleAnimation.preset !== 'none'
          )
      );
      const resolvedStrokes = resolvedLowerThird
        ? undefined
        : comp.textConfig.strokes?.map((s) => ({ ...s }));
      const resolvedShadow = resolvedLowerThird
        ? undefined
        : comp.textConfig.textShadow
        ? { ...comp.textConfig.textShadow }
        : undefined;
      const tClipId = `tpl_txt_${comp.id}`;
      if (txtTf?.x !== undefined || txtTf?.y !== undefined || txtPos !== undefined) {
        manuallyPositionedTextIds.add(tClipId);
      }
      const tClip: TextClip = {
        id: tClipId,
        trackId: comp.trackId === 'track_subtitle' ? 'track_subtitle' : 'track_text',
        type: 'text',
        name: comp.name,
        startTime: shiftedStart,
        duration: comp.duration,
        inPoint: 0,
        outPoint: comp.duration,
        text: canEditTextContent && overrideVal !== undefined ? overrideVal : comp.textConfig.text,
        presetId: 'custom',
        fontFamily: comp.textConfig.fontFamily,
        fontSize: txtTf?.fontSize ?? comp.textConfig.fontSize,
        fontWeight: comp.textConfig.fontWeight,
        color: comp.textConfig.color,
        textAlign: comp.textConfig.textAlign,
        x: txtTf?.x ?? txtPos?.x ?? comp.textConfig.x,
        y: txtTf?.y ?? txtPos?.y ?? comp.textConfig.y,
        maxWidthPercent: txtTf?.maxWidthPercent ?? comp.textConfig.maxWidthPercent,
        backgroundColor: comp.textConfig.backgroundColor,
        backgroundOpacity: comp.textConfig.backgroundOpacity,
        opacity: comp.textConfig.opacity,
        rotation: txtTf?.rotation ?? comp.textConfig.rotation ?? comp.transform?.rotation,
        strokes: resolvedStrokes,
        textShadow: resolvedShadow,
        fadeIn: usesFrameAnim ? 0 : comp.fadeIn,
        fadeOut: usesFrameAnim ? 0 : comp.fadeOut,
        locked: isLockedSubtitle || effectiveLocked || !canTransformText,
        templateComponentId: comp.id,
        lowerThird: resolvedLowerThird,
        textRole: comp.textConfig.textRole,
        titleAnimation: resolvedTitleAnimation,
      };
      clips.push(tClip);
      continue;
    }

    if (comp.kind === 'audio' && comp.audioConfig) {
      const canAdjustAudioVol =
        !effectiveLocked &&
        perm === 'editable' &&
        comp.editableRules?.allowAudioVolume !== false;
      const volOverride =
        canAdjustAudioVol && draft.audioVolumeOverrides?.[comp.id] !== undefined
          ? draft.audioVolumeOverrides[comp.id]
          : comp.audioConfig.volume;
      const audioAsset =
        resolveBrandMediaAsset(comp.audioConfig.brandAssetId ?? comp.brandAssetId) ??
        (comp.audioConfig.mediaId ? mediaById.get(comp.audioConfig.mediaId) : undefined);

      if (!audioAsset && comp.audioConfig.useAmbientPreset) {
        hasCustomAmbientNeed = true;
      } else if (audioAsset) {
        usedMediaMap.set(audioAsset.id, audioAsset);
        const isFullBgm =
          (comp.audioConfig.audioRole ?? 'bgm') === 'bgm' &&
          comp.duration >= template.totalDuration * 0.7;
        const totalShiftAll = slotShiftEvents.reduce((s, e) => s + e.delta, 0);
        const effAudDur = isFullBgm
          ? Math.max(1, roundTime(comp.duration + totalShiftAll))
          : comp.duration;
        const resolvedAudTrackId =
          comp.trackId === 'track_sound' || comp.trackId === 'track_audio'
            ? comp.trackId
            : comp.audioConfig.audioRole && comp.audioConfig.audioRole !== 'bgm'
            ? 'track_sound'
            : 'track_audio';
        const aClip: AudioClip = {
          id: `tpl_aud_${comp.id}`,
          trackId: resolvedAudTrackId,
          type: 'audio',
          name: comp.name,
          mediaId: audioAsset.id,
          startTime: comp.startTime === 0 ? 0 : shiftedStart,
          duration: effAudDur,
          inPoint: comp.inPoint ?? 0,
          outPoint: comp.outPoint ?? Math.min(audioAsset.duration, effAudDur),
          volume: volOverride,
          gain: comp.audioConfig.gain ?? 1,
          muted: comp.audioConfig.muted,
          loop: comp.audioConfig.loop ?? isFullBgm,
          duckingEnabled: comp.audioConfig.duckingEnabled,
          duckingAmount: comp.audioConfig.duckingAmount,
          audioRole: comp.audioConfig.audioRole ?? 'bgm',
          fadeIn: comp.fadeIn,
          fadeOut: comp.fadeOut,
          locked: effectiveLocked,
          templateComponentId: comp.id,
        };
        clips.push(aClip);
      }
      continue;
    }

    if (comp.kind === 'effect') {
      const totalShiftSoFar = slotShiftEvents.reduce((s, e) => s + e.delta, 0);
      const isFullSpanEffect = comp.duration >= template.totalDuration * 0.45;
      const effectiveFxDur = isFullSpanEffect
        ? Math.max(1, roundTime(comp.duration + totalShiftSoFar))
        : comp.duration;
      const adjClip: AdjustmentClip = {
        id: `tpl_adj_${comp.id}`,
        trackId:
          comp.trackId &&
          comp.trackId !== 'track_video' &&
          comp.trackId !== 'track_audio' &&
          comp.trackId !== 'track_sound'
            ? comp.trackId
            : 'track_effects',
        type: 'adjustment',
        name: comp.name || 'Adjustment Layer',
        startTime: comp.startTime === 0 ? 0 : shiftedStart,
        duration: effectiveFxDur,
        inPoint: 0,
        outPoint: effectiveFxDur,
        gaussianBlur: Math.max(0, Math.min(40, comp.gaussianBlur ?? 0)),
        lut: comp.lut ? { ...comp.lut } : undefined,
        colorAdjustments: comp.colorAdjustments ? { ...comp.colorAdjustments } : undefined,
        opacity: comp.transform?.opacity ?? 1,
        affectText: comp.affectText !== false,
        fadeIn: comp.fadeIn ?? 0,
        fadeOut: comp.fadeOut ?? 0,
        effectConfig: comp.effect ? { ...comp.effect } : undefined,
        locked: effectiveLocked,
        templateComponentId: comp.id,
      };
      clips.push(adjClip);
    }
  }

  // Keep customized animated titles inside safe areas away from locked subtitle tracks
  const lockedSubtitleClips = clips.filter(
    (c): c is TextClip =>
      c.type === 'text' && (c.trackId === 'track_subtitle' || Boolean(c.captionData))
  );
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (
      c.type === 'text' &&
      c.trackId !== 'track_subtitle' &&
      !c.captionData &&
      !c.lowerThird &&
      c.textRole !== 'brand_info' &&
      !manuallyPositionedTextIds.has(c.id) &&
      c.titleAnimation &&
      c.titleAnimation.preset !== 'none'
    ) {
      const safePos = resolveSafeTitlePosition(c, lockedSubtitleClips);
      clips[i] = { ...c, x: safePos.x, y: safePos.y };
    }
  }

  // Fallback title injection when a template has no editable body text and no intro headline
  const totalBaseDur = clips
    .filter((c) => c.type === 'video')
    .reduce((max, c) => Math.max(max, c.startTime + c.duration), template.totalDuration);

  if (
    allowTitleCustomizationCfg &&
    !isTrackLocked('track_text') &&
    editableTextsForRoles.length === 0 &&
    !hasIntroComponent &&
    draft.mainTitleText &&
    draft.mainTitleText.trim().length > 0
  ) {
    const isVert = aspectRatio === '9:16' || aspectRatio === '4:5';
    const titleStart = 0.35;
    const titleDur = roundTime(Math.max(1.8, Math.min(4.2, totalBaseDur - titleStart - 0.3)));
    const titleAnim = getTitleAnimationPresetConfig(draft.titleAnimationPreset ?? 'fade_in_out');
    const simpleTitleTf = draft.textTransformOverrides?.__simple_main_title__;
    const simpleTitlePos = draft.textPositionOverrides?.__simple_main_title__;
    const hasManualTitlePos =
      simpleTitleTf?.x !== undefined ||
      simpleTitleTf?.y !== undefined ||
      simpleTitlePos !== undefined;
    const resolvedTitlePos = hasManualTitlePos
      ? {
          x: simpleTitleTf?.x ?? simpleTitlePos?.x ?? 50,
          y: simpleTitleTf?.y ?? simpleTitlePos?.y ?? (isVert ? 22 : 24),
        }
      : resolveSafeTitlePosition(
          { x: 50, y: isVert ? 22 : 24, startTime: titleStart, duration: titleDur },
          lockedSubtitleClips
        );
    clips.push({
      id: `simple_main_title_${template.id}`,
      trackId: 'track_text',
      type: 'text',
      name: 'Tiêu đề chính',
      startTime: titleStart,
      duration: titleDur,
      inPoint: 0,
      outPoint: titleDur,
      text: draft.mainTitleText,
      presetId: 'main_title',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: simpleTitleTf?.fontSize ?? (isVert ? 44 : 52),
      fontWeight: '700',
      color: '#F5F5F7',
      textAlign: 'center',
      x: resolvedTitlePos.x,
      y: resolvedTitlePos.y,
      maxWidthPercent: simpleTitleTf?.maxWidthPercent ?? (isVert ? 86 : 78),
      rotation: simpleTitleTf?.rotation,
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0.45,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      textRole: 'main_title',
      titleAnimation: titleAnim,
      locked: false,
    });
  }

  // Apply Mark (selected Admin-allowed Title Template + optional Logo)
  if (brandDraft && allowBrandInfoCfg) {
    const isVert = aspectRatio === '9:16' || aspectRatio === '4:5';
    const persistStart = roundTime(introEndsAt);
    const persistEnd = roundTime(
      outroStartsAt !== null ? Math.max(persistStart + 0.5, outroStartsAt) : totalBaseDur
    );
    const persistDur = roundTime(Math.max(0.5, persistEnd - persistStart));

    if (
      logoMediaAsset &&
      !didEmitCornerWatermark &&
      effectiveLogoEnabled &&
      !isTrackLocked('track_overlay')
    ) {
      clips.push({
        id: `simple_brand_logo_${template.id}`,
        trackId: 'track_overlay',
        type: 'overlay',
        name: 'Logo thương hiệu',
        mediaId: logoMediaAsset.id,
        startTime: persistStart,
        duration: persistDur,
        inPoint: 0,
        outPoint: persistDur,
        x: draft.watermarkX ?? (isVert ? 84 : 88),
        y: draft.watermarkY ?? (isVert ? 9 : 10),
        scale: draft.watermarkScale ?? (isVert ? 20 : 14),
        opacity: 0.92,
        fadeIn: 0.3,
        fadeOut: 0.3,
        locked: false,
      });
    }

    const allowedMarkIds = template.simpleEditorConfig?.allowedMarkTemplateIds;
    const isSelectedMarkAllowed =
      allowedMarkIds === undefined ||
      allowedMarkIds.includes(brandDraft.selectedMarkTemplateId ?? '');

    if (
      brandDraft.selectedMarkTemplateId &&
      isSelectedMarkAllowed &&
      !isTrackLocked('track_text')
    ) {
      const availableTitleTemplates =
        titleTemplates.length > 0 ? titleTemplates : createDefaultTitleTemplatesFromPresets();
      const markTpl = availableTitleTemplates.find(
        (t) => t.id === brandDraft.selectedMarkTemplateId
      );

      if (markTpl) {
        const tc = markTpl.textConfig;
        const markScale = Math.max(0.45, Math.min(2.2, brandDraft.markScale ?? 1));
        let clonedLt = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : undefined;
        if (clonedLt && Array.isArray(brandDraft.markLineTexts)) {
          clonedLt.lines = clonedLt.lines.map((line, idx) => ({
            ...line,
            text:
              brandDraft.markLineTexts![idx] !== undefined
                ? brandDraft.markLineTexts![idx]
                : line.text,
          }));
        }
        if (clonedLt && Math.abs(markScale - 1) > 0.005) {
          clonedLt = scaleLowerThirdConfig(clonedLt, markScale);
        }

        const resolvedMarkText = clonedLt
          ? clonedLt.lines.map((l) => l.text).join('\n')
          : brandDraft.markCustomText !== undefined
          ? brandDraft.markCustomText
          : tc.text;

        if (resolvedMarkText.trim().length > 0 || clonedLt) {
          const defaultX = isVert && clonedLt ? 50 : tc.x;
          const defaultY = tc.y;
          const hasManualMarkPos =
            brandDraft.markX !== undefined || brandDraft.markY !== undefined;
          const safePos =
            hasManualMarkPos || clonedLt
              ? {
                  x: brandDraft.markX ?? defaultX,
                  y: brandDraft.markY ?? defaultY,
                }
              : resolveSafeTitlePosition(
                  {
                    x: defaultX,
                    y: defaultY,
                    startTime: persistStart,
                    duration: persistDur,
                  },
                  lockedSubtitleClips
                );
          const baseMaxWidth = isVert
            ? Math.max(tc.maxWidthPercent || 74, 88)
            : tc.maxWidthPercent || 74;
          const resolvedMaxWidth =
            brandDraft.markMaxWidthPercent ??
            Math.max(22, Math.min(96, Math.round(baseMaxWidth * (0.4 + 0.6 * markScale))));
          const resolvedFontSize = Math.max(
            14,
            Math.min(130, Math.round(tc.fontSize * markScale))
          );

          // Determine display time window across the total video duration
          const totalTimelineDur = roundTime(
            Math.max(
              totalBaseDur,
              clips.reduce((max, c) => Math.max(max, c.startTime + c.duration), 0)
            )
          );
          let markSpans: Array<{ startTime: number; duration: number }> = [];
          if (
            brandDraft.markStartTime !== undefined ||
            brandDraft.markDuration !== undefined
          ) {
            const safeStart = roundTime(
              Math.max(
                0,
                Math.min(
                  Math.max(0, totalTimelineDur - 0.5),
                  brandDraft.markStartTime ?? persistStart
                )
              )
            );
            const maxAvailDur = Math.max(0.5, roundTime(totalTimelineDur - safeStart));
            const safeDur = roundTime(
              Math.max(
                0.5,
                Math.min(
                  maxAvailDur,
                  brandDraft.markDuration ?? Math.min(persistDur, maxAvailDur)
                )
              )
            );
            markSpans = [{ startTime: safeStart, duration: safeDur }];
          } else {
            markSpans = [{ startTime: persistStart, duration: persistDur }];
          }

          const markAnimPresetId =
            brandDraft.markAnimationPreset !== undefined
              ? brandDraft.markAnimationPreset
              : tc.titleAnimation?.preset ?? 'none';
          const resolvedMarkAnimation =
            markAnimPresetId && markAnimPresetId !== 'none'
              ? tc.titleAnimation && tc.titleAnimation.preset === markAnimPresetId
                ? { ...tc.titleAnimation }
                : getTitleAnimationPresetConfig(markAnimPresetId)
              : undefined;

          markSpans.forEach((span, idx) => {
            clips.push({
              id:
                markSpans.length === 1
                  ? `simple_mark_${template.id}`
                  : `simple_mark_${template.id}_${idx}`,
              trackId: 'track_text',
              type: 'text',
              name: `Mark · ${markTpl.name}`,
              startTime: span.startTime,
              duration: span.duration,
              inPoint: 0,
              outPoint: span.duration,
              text: resolvedMarkText,
              presetId: 'custom',
              fontFamily: tc.fontFamily,
              fontSize: resolvedFontSize,
              fontWeight: tc.fontWeight,
              color: tc.color,
              textAlign: isVert && clonedLt ? 'left' : tc.textAlign,
              x: safePos.x,
              y: safePos.y,
              maxWidthPercent: resolvedMaxWidth,
              backgroundColor: tc.backgroundColor,
              backgroundOpacity: tc.backgroundOpacity,
              opacity: tc.opacity ?? 1,
              rotation: brandDraft.markRotation ?? tc.rotation,
              fadeIn: resolvedMarkAnimation ? 0 : 0.35,
              fadeOut: resolvedMarkAnimation ? 0 : 0.35,
              textRole: 'brand_info',
              strokes: cloneTextStrokes(tc.strokes),
              textShadow: cloneTextShadow(tc.textShadow),
              lowerThird: clonedLt ? cloneLowerThirdConfig(clonedLt) : undefined,
              titleAnimation: resolvedMarkAnimation,
              locked: false,
            });
          });
        }
      }
    }
  }

  // Compute dynamic end of video clips so BGM matches actual adjusted duration
  const computedVideoEnd = clips
    .filter((c) => c.type === 'video')
    .reduce((max, c) => Math.max(max, c.startTime + c.duration), template.totalDuration);

  if (hasCustomAmbientNeed) {
    const ambientComp = template.components.find(
      (c) => c.kind === 'audio' && c.audioConfig?.useAmbientPreset
    );
    const dur = Math.max(1, roundTime(computedVideoEnd));
    const ambientAsset = createTemplateAmbientMusicAsset(dur);
    usedMediaMap.set(ambientAsset.id, ambientAsset);
    const ambientEffectiveLocked = ambientComp ? isCompEffectivelyLocked(ambientComp) : true;
    const ambientPerm = ambientComp ? resolveComponentPermission(ambientComp) : 'locked';
    const ambientVol =
      ambientComp &&
      !ambientEffectiveLocked &&
      ambientPerm === 'editable' &&
      ambientComp.editableRules?.allowAudioVolume !== false &&
      draft.audioVolumeOverrides?.[ambientComp.id] !== undefined
        ? draft.audioVolumeOverrides[ambientComp.id]
        : ambientComp?.audioConfig?.volume ?? 0.42;
    const aClip: AudioClip = {
      id: `tpl_bgm_${ambientComp?.id ?? template.id}`,
      trackId: ambientComp?.trackId === 'track_sound' ? 'track_sound' : 'track_audio',
      type: 'audio',
      name: ambientComp?.name || 'Nhạc nền Thương hiệu Thiện Linh',
      mediaId: ambientAsset.id,
      startTime: ambientComp?.startTime ?? 0,
      duration: dur,
      inPoint: 0,
      outPoint: dur,
      volume: ambientVol,
      gain: ambientComp?.audioConfig?.gain ?? 1,
      muted: ambientComp?.audioConfig?.muted ?? false,
      loop: ambientComp?.audioConfig?.loop ?? false,
      duckingEnabled: ambientComp?.audioConfig?.duckingEnabled ?? false,
      duckingAmount: ambientComp?.audioConfig?.duckingAmount ?? 0.55,
      audioRole: ambientComp?.audioConfig?.audioRole ?? 'bgm',
      fadeIn: ambientComp?.fadeIn ?? 0.8,
      fadeOut: ambientComp?.fadeOut ?? 1.2,
      locked: ambientEffectiveLocked,
      templateComponentId: ambientComp?.id,
    };
    clips.push(aClip);
  }

  // Apply Simple Mode Background Music override while strictly preserving locked music/voice tracks
  const templateBgmComps = template.components.filter(
    (c) => c.kind === 'audio' && (c.audioConfig?.audioRole ?? 'bgm') === 'bgm'
  );
  const hasLockedTemplateBgm = templateBgmComps.some((c) => isCompEffectivelyLocked(c));
  const editableBgmComp = templateBgmComps.find((c) => !isCompEffectivelyLocked(c));
  const canCustomizeMusic =
    allowMusicCustomizationCfg && !isTrackLocked('track_audio') && !hasLockedTemplateBgm;
  const allowBgmVolume = editableBgmComp?.editableRules?.allowAudioVolume !== false;
  const allowBgmReplace = editableBgmComp?.editableRules?.allowAudioReplace !== false;

  const musicOverride = draft.musicOverride;
  if (musicOverride && canCustomizeMusic) {
    const safeVol = Math.max(0, Math.min(2, musicOverride.volume));
    const safeDuckAmt = Math.max(0, Math.min(0.9, musicOverride.duckingAmount));

    if (musicOverride.mode === 'template' || !allowBgmReplace) {
      for (let i = 0; i < clips.length; i++) {
        const c = clips[i];
        if (c.type === 'audio' && (c.audioRole ?? 'bgm') === 'bgm' && !c.locked) {
          const allowLoop =
            musicOverride.loop !== undefined ? musicOverride.loop : Boolean(c.loop);
          clips[i] = {
            ...c,
            volume: allowBgmVolume ? safeVol : c.volume,
            duckingEnabled: allowDuckingCfg ? musicOverride.duckingEnabled : c.duckingEnabled,
            duckingAmount: allowDuckingCfg ? safeDuckAmt : c.duckingAmount,
            loop: allowLoop,
          };
        }
      }
    } else {
      const replacementAudio =
        musicOverride.mode === 'library'
          ? resolveBrandMediaAsset(musicOverride.brandAssetId)
          : musicOverride.customMediaId
          ? mediaById.get(musicOverride.customMediaId)
          : undefined;

      if (replacementAudio) {
        usedMediaMap.set(replacementAudio.id, replacementAudio);
        for (let i = clips.length - 1; i >= 0; i--) {
          const c = clips[i];
          if (c.type === 'audio' && (c.audioRole ?? 'bgm') === 'bgm' && !c.locked) {
            clips.splice(i, 1);
          }
        }
        const totalSpan = Math.max(1, roundTime(computedVideoEnd));
        const srcDur = Math.max(0.5, replacementAudio.duration || totalSpan);
        const allowLoop = Boolean(musicOverride.loop);
        // Never stretch or loop music without explicit configuration
        const appliedDur = allowLoop ? totalSpan : roundTime(Math.min(srcDur, totalSpan));
        const appliedOut = roundTime(Math.min(srcDur, appliedDur));

        clips.push({
          id: `simple_bgm_${replacementAudio.id}`,
          trackId: 'track_audio',
          type: 'audio',
          name: replacementAudio.name || musicOverride.customName || 'Nhạc nền tùy chỉnh',
          mediaId: replacementAudio.id,
          startTime: 0,
          duration: appliedDur,
          inPoint: 0,
          outPoint: appliedOut,
          volume: allowBgmVolume ? safeVol : editableBgmComp?.audioConfig?.volume ?? 0.42,
          gain: 1,
          muted: false,
          loop: allowLoop && totalSpan > srcDur + 0.05,
          duckingEnabled: allowDuckingCfg
            ? musicOverride.duckingEnabled
            : editableBgmComp?.audioConfig?.duckingEnabled ?? true,
          duckingAmount: allowDuckingCfg
            ? safeDuckAmt
            : editableBgmComp?.audioConfig?.duckingAmount ?? 0.55,
          audioRole: 'bgm',
          fadeIn: Math.min(0.6, appliedDur * 0.15),
          fadeOut: Math.min(0.9, appliedDur * 0.2),
          locked: true,
        });
      }
    }
  }

  // Apply Color Look (LUT) globally without ever duplicating LUT passes or overriding locked clip LUTs
  let resolvedGlobalColor = template.globalColor;
  if (allowColorLookCfg && draft.selectedLutId !== undefined) {
    const nextIntensity = Math.max(0, Math.min(1, draft.lutIntensity ?? 1));
    const nextLutRef =
      isIdentityLutId(draft.selectedLutId) || nextIntensity <= 0.005
        ? undefined
        : { lutId: draft.selectedLutId, enabled: true, intensity: nextIntensity };
    resolvedGlobalColor = {
      adjustments: template.globalColor?.adjustments ?? {
        exposure: 0,
        contrast: 0,
        saturation: 0,
        temperature: 0,
        tint: 0,
        highlights: 0,
        shadows: 0,
        gamma: 1,
      },
      lut: nextLutRef,
    };
    for (let i = 0; i < clips.length; i++) {
      const c = clips[i];
      if (!c.locked && c.type === 'video' && c.lut) {
        clips[i] = { ...c, lut: undefined };
      } else if (!c.locked && c.type === 'adjustment' && c.lut) {
        clips[i] = { ...c, lut: undefined };
      }
    }
  }

  const mappedTemplateTracks: TimelineTrack[] =
    template.tracks && template.tracks.length > 0
      ? template.tracks
          .filter(
            (t) =>
              t.id !== 'track_effects' ||
              clips.some((c) => c.trackId === t.id || c.type === 'adjustment')
          )
          .map((t) => ({
            id: t.id,
            type:
              t.kind === 'music'
                ? 'audio'
                : t.kind === 'image'
                ? 'video'
                : t.kind === 'effects'
                ? 'adjustment'
                : t.kind,
            label: t.label,
            locked: t.locked,
            muted: t.muted,
            visible:
              t.id === 'track_subtitle' &&
              template.simpleEditorConfig?.allowSubtitleVisibilityToggle &&
              draft.subtitlesVisible !== undefined
                ? draft.subtitlesVisible
                : t.visible,
            kind: t.kind,
          }))
      : DEFAULT_TRACKS;

  if (
    clips.some((c) => c.trackId === 'track_subtitle') &&
    !mappedTemplateTracks.some((t) => t.id === 'track_subtitle')
  ) {
    mappedTemplateTracks.push({
      id: 'track_subtitle',
      type: 'text',
      label: 'Phụ đề (Khóa)',
      locked: true,
      muted: false,
      visible:
        template.simpleEditorConfig?.allowSubtitleVisibilityToggle &&
        draft.subtitlesVisible !== undefined
          ? draft.subtitlesVisible
          : true,
      kind: 'text',
    });
  }

  const projectTracks: TimelineTrack[] = normalizeProjectTracks(mappedTemplateTracks);

  return {
    id: generateId('proj'),
    name: projectName?.trim() || `${template.name} — Bản dựng mới`,
    aspectRatio,
    fps: template.fps || 30,
    resolution,
    tracks: projectTracks,
    clips,
    media: Array.from(usedMediaMap.values()),
    sourceTemplateId: template.id,
    sourceTemplateName: template.name,
    globalColor: resolvedGlobalColor,
    createdAt: now,
    updatedAt: now,
  };
}

export interface CreateTemplateFromProjectInput {
  project: ProjectState;
  name: string;
  category: TemplateCategory;
  description: string;
  replaceableClipIds: Set<string>;
  slotLabels: Record<string, string>;
  lockedClipIds: Set<string>;
  includeLogoWatermark: boolean;
  thumbnailDataUrl: string;
  status?: 'draft' | 'published';
  brandAssetIdByMediaId?: Record<string, string>;
  existingTemplateId?: string;
  existingVersion?: number;
  existingCreatedAt?: number;
}

export function buildTemplateFromProject(
  input: CreateTemplateFromProjectInput
): VideoTemplateDefinition {
  const {
    project,
    name,
    category,
    description,
    replaceableClipIds,
    slotLabels,
    lockedClipIds,
    includeLogoWatermark,
    thumbnailDataUrl,
    status = 'draft',
    brandAssetIdByMediaId = {},
    existingTemplateId,
    existingVersion,
    existingCreatedAt,
  } = input;

  const now = Date.now();
  const aspectRatio = project.aspectRatio;
  const resolution = getResolutionForAspectRatio(aspectRatio);
  const totalDuration = Math.max(3, roundTime(getProjectDuration(project.clips)));

  const components: TemplateComponent[] = [];
  let slotCounter = 1;

  const resolveBrandId = (mediaId?: string): string | undefined => {
    if (!mediaId) return undefined;
    if (brandAssetIdByMediaId[mediaId]) return brandAssetIdByMediaId[mediaId];
    return mediaId.startsWith('ba_') ? mediaId.slice(3) : undefined;
  };

  const sortedClips = [...project.clips].sort((a, b) => a.startTime - b.startTime);

  for (const clip of sortedClips) {
    const isReplaceable = replaceableClipIds.has(clip.id);
    const isLocked = isReplaceable ? false : lockedClipIds.has(clip.id);

    if (clip.type === 'video') {
      const vc = clip as VideoClip;
      if (isReplaceable) {
        const asset = project.media.find((m) => m.id === vc.mediaId);
        components.push({
          id: generateId('slot'),
          kind: asset?.type === 'image' ? 'image_slot' : 'video_slot',
          name: slotLabels[vc.id]?.trim() || `Đoạn ${slotCounter}: ${vc.name}`,
          slotHint: `Thay thế cho phân đoạn "${vc.name}" (${vc.duration}s)`,
          slotOrder: slotCounter++,
          startTime: vc.startTime,
          duration: vc.duration,
          trackId: 'track_video',
          layerOrder: 1,
          transitionIn: vc.transitionIn,
          transitionDuration: vc.transitionDuration,
          transitionOut: vc.transitionOut,
          transitionOutDuration: vc.transitionOutDuration,
          fadeIn: vc.fadeIn,
          fadeOut: vc.fadeOut,
          locked: false,
          replaceable: true,
          permission: 'replaceable',
          fit: vc.fit || 'cover',
          speed: vc.speed ?? 1,
          crop: vc.crop,
          colorAdjustments: vc.colorAdjustments,
          lut: vc.lut,
          effect: vc.effectConfig,
          allowOriginalAudio: !vc.muted && vc.volume > 0.01,
        });
      } else if (vc.backgroundColor && !vc.mediaId) {
        const lower = vc.name.toLowerCase();
        const kind = lower.includes('outro') ? 'outro' : 'intro';
        components.push({
          id: generateId(kind),
          kind,
          name: vc.name,
          startTime: vc.startTime,
          duration: vc.duration,
          trackId: 'track_video',
          layerOrder: 1,
          transitionIn: vc.transitionIn,
          transitionDuration: vc.transitionDuration,
          fadeIn: vc.fadeIn,
          fadeOut: vc.fadeOut,
          locked: isLocked,
          replaceable: false,
          permission: isLocked ? 'locked' : 'editable',
          backgroundColor: vc.backgroundColor,
        });
      } else {
        const lower = vc.name.toLowerCase();
        const kind = lower.includes('intro')
          ? 'intro'
          : lower.includes('outro')
          ? 'outro'
          : 'video_slot';
        const brandAssetId = resolveBrandId(vc.mediaId);
        components.push({
          id: generateId('vfix'),
          kind,
          name: vc.name,
          startTime: vc.startTime,
          duration: vc.duration,
          trackId: 'track_video',
          layerOrder: 1,
          transitionIn: vc.transitionIn,
          transitionDuration: vc.transitionDuration,
          transitionOut: vc.transitionOut,
          transitionOutDuration: vc.transitionOutDuration,
          fadeIn: vc.fadeIn,
          fadeOut: vc.fadeOut,
          locked: isLocked,
          replaceable: false,
          permission: isLocked ? 'locked' : 'editable',
          mediaAssetId: vc.mediaId,
          brandAssetId,
          inPoint: vc.inPoint,
          outPoint: vc.outPoint,
          speed: vc.speed ?? 1,
          fit: vc.fit || 'cover',
          crop: vc.crop,
          transform: {
            x: vc.x ?? 50,
            y: vc.y ?? 50,
            widthPercent: vc.widthPercent ?? 100,
            heightPercent: vc.heightPercent ?? 100,
            rotation: vc.rotation ?? 0,
            opacity: vc.opacity ?? 1,
          },
          colorAdjustments: vc.colorAdjustments,
          lut: vc.lut,
          effect: vc.effectConfig,
          backgroundColor: vc.mediaId ? vc.backgroundColor : vc.backgroundColor || '#0E1014',
        });
      }
      continue;
    }

    if (clip.type === 'text') {
      const tc = clip as TextClip;
      if (tc.id.startsWith('slot_phtxt_')) {
        continue;
      }
      components.push({
        id: generateId('tcomp'),
        kind: 'text',
        name: slotLabels[tc.id]?.trim() || tc.name,
        startTime: tc.startTime,
        duration: tc.duration,
        trackId: tc.trackId === 'track_subtitle' ? 'track_subtitle' : 'track_text',
        layerOrder: 3,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: tc.fadeIn,
        fadeOut: tc.fadeOut,
        locked: isLocked,
        replaceable: isReplaceable,
        permission: isLocked ? 'locked' : 'editable',
        textConfig: {
          text: tc.text,
          fontFamily: tc.fontFamily,
          fontSize: tc.fontSize,
          fontWeight: tc.fontWeight,
          color: tc.color,
          backgroundColor: tc.backgroundColor,
          backgroundOpacity: tc.backgroundOpacity,
          textAlign: tc.textAlign,
          x: tc.x,
          y: tc.y,
          maxWidthPercent: tc.maxWidthPercent,
          opacity: tc.opacity,
          rotation: tc.rotation,
          strokes: tc.strokes?.map((s) => ({ ...s })),
          textShadow: tc.textShadow ? { ...tc.textShadow } : undefined,
          lowerThird: tc.lowerThird,
          textRole: tc.textRole,
          titleAnimation: tc.titleAnimation ? { ...tc.titleAnimation } : undefined,
        },
      });
      continue;
    }

    if (clip.type === 'overlay') {
      const oc = clip as OverlayClip;
      const brandAssetId = resolveBrandId(oc.mediaId);
      const isLogoTrack = oc.trackId === 'track_overlay';
      components.push({
        id: generateId('ovcomp'),
        kind: 'overlay',
        name: oc.name,
        startTime: oc.startTime,
        duration: oc.duration,
        trackId:
          oc.trackId === 'track_overlay_fx' ? 'track_overlay_fx' : 'track_overlay',
        layerOrder: 2,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: oc.fadeIn,
        fadeOut: oc.fadeOut,
        locked: isLocked,
        replaceable: false,
        permission: isLocked ? 'locked' : 'optional',
        mediaAssetId: oc.mediaId,
        brandAssetId,
        overlayConfig: {
          mediaId: oc.mediaId,
          brandAssetId,
          isBrandLogo: isLogoTrack && !oc.mediaId && !brandAssetId,
          x: oc.x,
          y: oc.y,
          scale: oc.scale,
          opacity: oc.opacity,
          rotation: oc.rotation,
        },
      });
      continue;
    }

    if (clip.type === 'audio') {
      const ac = clip as AudioClip;
      const brandAssetId = resolveBrandId(ac.mediaId);
      const resolvedTrack =
        ac.trackId === 'track_sound' ? 'track_sound' : 'track_audio';
      components.push({
        id: generateId('audcomp'),
        kind: 'audio',
        name: ac.name,
        startTime: ac.startTime,
        duration: ac.duration,
        trackId: resolvedTrack,
        layerOrder: 0,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: ac.fadeIn,
        fadeOut: ac.fadeOut,
        locked: true,
        replaceable: false,
        permission: 'locked',
        inPoint: ac.inPoint,
        outPoint: ac.outPoint,
        brandAssetId,
        audioConfig: {
          mediaId: ac.mediaId,
          brandAssetId,
          useAmbientPreset: !ac.mediaId && !brandAssetId,
          volume: ac.volume,
          gain: ac.gain ?? 1,
          muted: ac.muted,
          loop: ac.loop,
          duckingEnabled: ac.duckingEnabled,
          duckingAmount: ac.duckingAmount,
          audioRole:
            ac.audioRole ?? (resolvedTrack === 'track_sound' ? 'sfx' : 'bgm'),
        },
      });
      continue;
    }

    if (clip.type === 'adjustment') {
      const ac = clip as AdjustmentClip;
      components.push({
        id: generateId('fx'),
        kind: 'effect',
        name: ac.name || 'Adjustment Layer',
        startTime: ac.startTime,
        duration: ac.duration,
        trackId: ac.trackId || 'track_effects',
        layerOrder: 5,
        transitionIn: 'none',
        transitionDuration: 0,
        fadeIn: ac.fadeIn ?? 0,
        fadeOut: ac.fadeOut ?? 0,
        locked: isLocked,
        replaceable: false,
        permission: isLocked ? 'locked' : 'editable',
        gaussianBlur: ac.gaussianBlur ?? 0,
        affectText: ac.affectText !== false,
        lut: ac.lut ? { ...ac.lut } : undefined,
        colorAdjustments: ac.colorAdjustments ? { ...ac.colorAdjustments } : undefined,
        effect: ac.effectConfig ? { ...ac.effectConfig } : undefined,
        transform: {
          x: 50,
          y: 50,
          widthPercent: 100,
          heightPercent: 100,
          rotation: 0,
          opacity: ac.opacity ?? 1,
        },
      });
    }
  }

  return normalizeTemplateDefinition({
    id: existingTemplateId || generateId('tpl_custom'),
    name: name.trim() || 'Mẫu Thiện Linh Tùy chỉnh',
    category,
    description:
      description.trim() ||
      `Mẫu dựng tái sử dụng được tạo từ dự án "${project.name}".`,
    aspectRatio,
    fps: project.fps || 30,
    resolution,
    totalDuration,
    thumbnailDataUrl,
    isBuiltIn: false,
    status,
    version: existingTemplateId ? (existingVersion ?? 1) + 1 : 1,
    createdAt: existingTemplateId && existingCreatedAt ? existingCreatedAt : now,
    updatedAt: now,
    logoEnabled: includeLogoWatermark,
    watermark: {
      enabled: includeLogoWatermark,
      x: aspectRatio === '9:16' || aspectRatio === '4:5' ? 82 : 86,
      y: aspectRatio === '9:16' || aspectRatio === '4:5' ? 10 : 11,
      scale: aspectRatio === '9:16' ? 24 : aspectRatio === '4:5' ? 21 : 18,
      opacity: 0.92,
    },
    introOutro: {
      useSharedIntro: components.some((c) => c.kind === 'intro'),
      useSharedOutro: components.some((c) => c.kind === 'outro'),
    },
    globalColor: project.globalColor
      ? {
          adjustments: project.globalColor.adjustments ?? {
            exposure: 0,
            contrast: 0,
            saturation: 0,
            temperature: 0,
            tint: 0,
            highlights: 0,
            shadows: 0,
            gamma: 1,
          },
          lut: project.globalColor.lut,
        }
      : undefined,
    components,
  });
}

export async function generateThumbnailFromProject(project: ProjectState): Promise<string> {
  const firstVideoClip = project.clips.find(
    (c): c is VideoClip => c.type === 'video' && Boolean(c.mediaId)
  );
  const asset = firstVideoClip
    ? project.media.find((m) => m.id === firstVideoClip.mediaId)
    : undefined;

  if (asset?.thumbnailUrl) {
    return asset.thumbnailUrl;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 480;
  canvas.height = 270;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#14161B';
    ctx.fillRect(0, 0, 480, 270);
    ctx.strokeStyle = '#D4A359';
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, 440, 230);
    ctx.fillStyle = '#D4A359';
    ctx.font = '700 18px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('THIỆN LINH TEMPLATE', 40, 110);
    ctx.fillStyle = '#F5F5F7';
    ctx.font = '600 15px "Be Vietnam Pro", sans-serif';
    ctx.fillText(project.name.slice(0, 36), 40, 145);
    return canvas.toDataURL('image/png');
  }
  return '';
}
