import { createMotionTitlePayloadFromTemplate } from '../motion-title-studio/catalog/catalogIndex';
import type { BatchIntroOutroOption } from '../music-sync/batchRhythmEngine';
import { createDefaultTitleTemplatesFromPresets } from '../template-admin/lowerThirdPresets';
import {
  buildSharedIntroTimelineClips,
  DEFAULT_SHARED_INTRO_OUTRO,
} from '../template-studio/sharedIntroOutroDefaults';
import { brandAssetToMediaAsset } from '../template-studio/templateEngine';
import type {
  AspectRatio,
  MediaAsset,
  OverlayClip,
  TextClip,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import type {
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import { universalToMotionTitle } from '../unified-motion/universalAdapter';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { roundTime } from '../utils/timecode';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { aspectRatioToMotionRatio } from '../studio-shell/clipBuilderHelpers';
import {
  MOTION_OVERLAY_CHOICE_PREFIX,
  TITLE_OVERLAY_CHOICE_PREFIX,
} from './overlayTemplateResolver';

export type IntroSourceMode = 'media' | 'title_template' | 'motion_title' | 'hybrid';

export interface IntroGroupConfig {
  enabled: boolean;
  pickMode: 'none' | 'manual' | 'auto_no_repeat';
  sourceScope: 'library' | 'drive_folder';
  choiceId: string;
  sourceMode?: IntroSourceMode;
  titleTemplateId?: string;
  motionTitleId?: string;
  headlineText?: string;
  kickerText?: string;
  subText?: string;
  showLogo?: boolean;
  durationOverrideSec?: number;
  backgroundColor?: string;
  accentColor?: string;
  textColor?: string;
  titleX?: number;
  titleY?: number;
  titleScale?: number;
  animationPreset?: import('../types/studio').TitleAnimationPresetId;
  transitionType?: 'none' | 'fade' | 'dissolve' | 'slide';
  transitionDurationSec?: number;
  driveFolderId?: string;
  driveFolderName?: string;
}

function resolveTitleTemplateForIntro(
  intro: IntroGroupConfig,
  titleTemplates: TitleDesignTemplate[]
): TitleDesignTemplate | null {
  const all =
    titleTemplates.length > 0
      ? titleTemplates
      : createDefaultTitleTemplatesFromPresets();
  if (intro.titleTemplateId) {
    const found = all.find((t) => t.id === intro.titleTemplateId);
    if (found) return found;
  }
  if (intro.choiceId?.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)) {
    const id = intro.choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length);
    const found = all.find((t) => t.id === id);
    if (found) return found;
  }
  return all[0] ?? null;
}

function resolveMotionTemplateForIntro(intro: IntroGroupConfig) {
  const all = listAllUniversalTemplates(true);
  const titleLike = all.filter(
    (t) =>
      t.kind === 'motion_graphic' ||
      t.metadata.category === 'title' ||
      t.metadata.category === 'lower_third' ||
      t.metadata.category === 'intro_outro' ||
      t.metadata.category === 'typography'
  );
  const pool = titleLike.length > 0 ? titleLike : all;
  if (intro.motionTitleId) {
    const found = all.find((t) => t.metadata.id === intro.motionTitleId);
    if (found) return found;
  }
  if (intro.choiceId?.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
    const id = intro.choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
    const found = all.find((t) => t.metadata.id === id);
    if (found) return found;
  }
  return pool[0] ?? null;
}

export function resolveEffectiveIntroSourceMode(
  intro: IntroGroupConfig
): 'media' | 'title_template' | 'motion_title' | 'hybrid' {
  if (
    intro.sourceMode === 'title_template' ||
    intro.sourceMode === 'motion_title' ||
    intro.sourceMode === 'hybrid' ||
    intro.sourceMode === 'media'
  ) {
    return intro.sourceMode;
  }
  if (intro.choiceId?.startsWith(TITLE_OVERLAY_CHOICE_PREFIX) || intro.titleTemplateId) {
    return 'title_template';
  }
  if (intro.choiceId?.startsWith(MOTION_OVERLAY_CHOICE_PREFIX) || intro.motionTitleId) {
    return 'motion_title';
  }
  return 'media';
}

export function compileCreativeIntroClips(params: {
  intro: IntroGroupConfig;
  introPool: BatchIntroOutroOption[];
  pickedOption?: BatchIntroOutroOption | null;
  sharedConfig?: SharedIntroOutroConfig;
  defaultLogoMedia?: MediaAsset;
  titleTemplates?: TitleDesignTemplate[];
  aspectRatio: AspectRatio;
  mediaCollector: Map<string, MediaAsset>;
  startAt?: number;
  idPrefix?: string;
}): { clips: TimelineClip[]; duration: number } {
  const {
    intro,
    introPool,
    pickedOption,
    sharedConfig = DEFAULT_SHARED_INTRO_OUTRO,
    defaultLogoMedia,
    titleTemplates = [],
    aspectRatio,
    mediaCollector,
    startAt = 0,
    idPrefix = 'pv_intro',
  } = params;

  if (!intro.enabled || intro.pickMode === 'none') {
    return { clips: [], duration: 0 };
  }

  const mode = resolveEffectiveIntroSourceMode(intro);
  const picked =
    pickedOption ??
    introPool.find((o) => o.choiceId === intro.choiceId) ??
    introPool[0] ??
    null;

  const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
  const clips: TimelineClip[] = [];
  const baseStart = roundTime(Math.max(0, startAt));

  // Resolve duration cleanly across all intro modes
  const titleTpl =
    mode === 'title_template' || (mode === 'hybrid' && !intro.motionTitleId)
      ? resolveTitleTemplateForIntro(intro, titleTemplates)
      : null;
  const motionTpl =
    mode === 'motion_title' || (mode === 'hybrid' && Boolean(intro.motionTitleId))
      ? resolveMotionTemplateForIntro(intro)
      : null;

  const nativeDur =
    mode === 'title_template'
      ? titleTpl?.duration ?? 4
      : mode === 'motion_title'
        ? motionTpl?.timing.totalDurationSec ?? 4
        : picked?.duration ?? titleTpl?.duration ?? motionTpl?.timing.totalDurationSec ?? 3.5;

  const dur = roundTime(
    Math.max(0.5, Math.min(30, intro.durationOverrideSec ?? nativeDur))
  );

  const bgColor = intro.backgroundColor || sharedConfig.backgroundColor || '#0E1014';
  const accentColor = intro.accentColor || sharedConfig.accentColor || '#D4A359';
  const textColor = intro.textColor || '#F5F5F7';

  // 1. Background Layer (Video/Drive/Brand Asset in media or hybrid mode; styled backdrop in template modes)
  const useMediaBackdrop =
    (mode === 'media' || mode === 'hybrid') &&
    picked &&
    ((picked.sourceType === 'brand_asset' && picked.brandAsset) ||
      (picked.sourceType === 'drive_media' && picked.mediaAsset));

  if (useMediaBackdrop && picked) {
    const asset =
      picked.sourceType === 'drive_media' && picked.mediaAsset
        ? picked.mediaAsset
        : brandAssetToMediaAsset(picked.brandAsset!);
    const fixedAsset: MediaAsset = {
      ...asset,
      duration: dur,
    };
    mediaCollector.set(fixedAsset.id, fixedAsset);
    clips.push({
      id: `${idPrefix}_v`,
      trackId: 'track_video',
      type: 'video',
      name: `Intro: ${picked.label}`,
      mediaId: fixedAsset.id,
      startTime: baseStart,
      duration: dur,
      inPoint: 0,
      outPoint: dur,
      volume: fixedAsset.type === 'video' ? 1 : 0,
      muted: fixedAsset.type !== 'video',
      fit: 'cover',
      transitionIn: 'fade',
      transitionDuration: intro.transitionDurationSec ?? 0.35,
      fadeIn: 0.2,
      fadeOut: 0.2,
      projectAspectRatio: aspectRatio,
    } as VideoClip);

    if (mode === 'media') {
      // Optional headline overlay if user provided custom text in media mode
      if (intro.headlineText && intro.headlineText.trim()) {
        clips.push({
          id: `${idPrefix}_media_txt`,
          trackId: 'track_text',
          type: 'text',
          name: 'Tiêu đề Intro',
          startTime: roundTime(baseStart + 0.15),
          duration: roundTime(Math.max(0.4, dur - 0.2)),
          inPoint: 0,
          outPoint: roundTime(Math.max(0.4, dur - 0.2)),
          text: [intro.headlineText.trim(), intro.subText?.trim()]
            .filter(Boolean)
            .join('\n'),
          presetId: 'main_title',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: isVertical ? 36 : 44,
          fontWeight: '700',
          color: textColor,
          textAlign: 'center',
          x: intro.titleX ?? 50,
          y: intro.titleY ?? 76,
          maxWidthPercent: 86,
          backgroundColor: bgColor,
          backgroundOpacity: 0.35,
          opacity: 1,
          fadeIn: 0.2,
          fadeOut: 0.2,
          titleAnimation: intro.animationPreset
            ? getTitleAnimationPresetConfig(intro.animationPreset)
            : undefined,
        } as TextClip);
      }
      return { clips, duration: dur };
    }
  } else if (mode === 'media' && (!picked || picked.sourceType === 'shared_default' || picked.sourceType === 'preset')) {
    const presetCfg: SharedIntroOutroConfig =
      picked?.sourceType === 'preset' && picked.preset
        ? {
            ...sharedConfig,
            companyName: picked.preset.headline || sharedConfig.companyName,
            tagline: picked.preset.subtitle || sharedConfig.tagline,
            backgroundColor: picked.preset.backgroundColor || sharedConfig.backgroundColor,
            accentColor: picked.preset.accentColor || sharedConfig.accentColor,
          }
        : sharedConfig;
    const raw = buildSharedIntroTimelineClips({
      config: presetCfg,
      logoMedia: intro.showLogo === false ? undefined : defaultLogoMedia,
      startAt: baseStart,
      durationOverride: dur,
      titleOverride: intro.headlineText || undefined,
      aspectRatio,
      locked: false,
      idPrefix,
    });
    if (defaultLogoMedia && intro.showLogo !== false) {
      mediaCollector.set(defaultLogoMedia.id, defaultLogoMedia);
    }
    return { clips: raw, duration: dur };
  } else {
    // Rich dark/colored backdrop for Title Template / Motion Title / Hybrid without media
    clips.push({
      id: `${idPrefix}_bg`,
      trackId: 'track_video',
      type: 'video',
      name: 'Nền Intro Mở Màn',
      startTime: baseStart,
      duration: dur,
      inPoint: 0,
      outPoint: dur,
      volume: 0,
      muted: true,
      fit: 'cover',
      transitionIn: 'fade',
      transitionDuration: intro.transitionDurationSec ?? 0.35,
      fadeIn: 0.2,
      fadeOut: 0.2,
      backgroundColor: bgColor,
      projectAspectRatio: aspectRatio,
    } as VideoClip);
  }

  // 2. Optional Brand Logo Overlay (top or upper center)
  if (intro.showLogo !== false && defaultLogoMedia) {
    mediaCollector.set(defaultLogoMedia.id, defaultLogoMedia);
    clips.push({
      id: `${idPrefix}_logo`,
      trackId: 'track_overlay',
      type: 'overlay',
      name: 'Logo Intro',
      mediaId: defaultLogoMedia.id,
      startTime: roundTime(baseStart + 0.1),
      duration: roundTime(Math.max(0.4, dur - 0.1)),
      inPoint: 0,
      outPoint: roundTime(Math.max(0.4, dur - 0.1)),
      x: 50,
      y: isVertical ? 26 : 24,
      scale: isVertical ? 38 : 24,
      opacity: 1,
      fadeIn: 0.25,
      fadeOut: 0.2,
    } as OverlayClip);
  }

  // 3. Optional Kicker Line above Headline
  if (intro.kickerText && intro.kickerText.trim()) {
    clips.push({
      id: `${idPrefix}_kicker`,
      trackId: 'track_text',
      type: 'text',
      name: 'Kicker Intro',
      startTime: roundTime(baseStart + 0.12),
      duration: roundTime(Math.max(0.4, dur - 0.2)),
      inPoint: 0,
      outPoint: roundTime(Math.max(0.4, dur - 0.2)),
      text: intro.kickerText.trim().toUpperCase(),
      presetId: 'custom',
      fontFamily: 'Be Vietnam Pro',
      fontSize: isVertical ? 18 : 20,
      fontWeight: '700',
      color: accentColor,
      textAlign: 'center',
      x: intro.titleX ?? 50,
      y: Math.max(12, (intro.titleY ?? 56) - (isVertical ? 12 : 14)),
      maxWidthPercent: 86,
      backgroundColor: '#000000',
      backgroundOpacity: 0,
      opacity: 0.95,
      fadeIn: 0.22,
      fadeOut: 0.2,
    } as TextClip);
  }

  // 4. Primary Title Layer (Motion Title OR Title Template)
  const useMotion =
    mode === 'motion_title' || (mode === 'hybrid' && Boolean(intro.motionTitleId));

  if (useMotion && motionTpl) {
    const mt = universalToMotionTitle(motionTpl);
    const payload = createMotionTitlePayloadFromTemplate(
      mt,
      aspectRatioToMotionRatio(aspectRatio)
    );
    const lockedLayerIds = new Set(
      mt.layers.filter((l) => l.locked).map((l) => l.id)
    );
    const unlockedFields = mt.userEditableFields.filter(
      (f) =>
        (f.type === 'text' || f.type === 'textarea') &&
        (!f.layerId || !lockedLayerIds.has(f.layerId))
    );
    if (unlockedFields[0] && intro.headlineText?.trim()) {
      payload.userValues[unlockedFields[0].key] = intro.headlineText.trim();
    }
    if (unlockedFields[1] && intro.subText?.trim()) {
      payload.userValues[unlockedFields[1].key] = intro.subText.trim();
    }
    if (intro.accentColor) {
      const colorField = mt.userEditableFields.find((f) => f.type === 'color');
      if (colorField) {
        payload.userValues[colorField.key] = intro.accentColor;
      }
    }
    payload.selectedVariantId =
      motionTpl.animation.defaultVariantId || payload.selectedVariantId;

    const motionClip: TextClip = {
      id: `${idPrefix}_motion`,
      trackId: 'track_text',
      type: 'text',
      name: `Intro Motion: ${mt.name}`,
      startTime: baseStart,
      duration: dur,
      inPoint: 0,
      outPoint: dur,
      presetId: 'custom',
      text:
        [intro.headlineText?.trim(), intro.subText?.trim()]
          .filter(Boolean)
          .join('\n') || mt.name,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: isVertical ? 38 : 44,
      fontWeight: '700',
      color: textColor,
      textAlign: 'center',
      x: intro.titleX ?? 50,
      y: intro.titleY ?? 56,
      maxWidthPercent: Math.min(96, Math.round(90 * ((intro.titleScale ?? 100) / 100))),
      backgroundColor: bgColor,
      backgroundOpacity: 0,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      textRole: 'main_title',
      motionTitle: payload,
    };
    clips.push(motionClip);
  } else if (titleTpl) {
    const tc = titleTpl.textConfig;
    const scaleFactor = Math.max(0.4, Math.min(1.8, (intro.titleScale ?? 100) / 100));
    const lowerThird = tc.lowerThird ? JSON.parse(JSON.stringify(tc.lowerThird)) : undefined;
    if (lowerThird) {
      if (intro.accentColor) {
        lowerThird.accentColor = intro.accentColor;
      }
      if (intro.headlineText?.trim() || intro.subText?.trim()) {
        lowerThird.lines = lowerThird.lines.map((ln: { text: string }, idx: number) => {
          if (idx === 0 && intro.headlineText?.trim()) return { ...ln, text: intro.headlineText.trim() };
          if (idx === 1 && intro.subText?.trim()) return { ...ln, text: intro.subText.trim() };
          return ln;
        });
      }
    }

    const line1 = intro.headlineText?.trim();
    const line2 = intro.subText?.trim();
    const resolvedText = lowerThird
      ? lowerThird.lines.map((l: { text: string }) => l.text).join('\n')
      : [line1, line2].filter(Boolean).join('\n') || tc.text || sharedConfig.companyName;

    const animConfig =
      intro.animationPreset && intro.animationPreset !== 'none'
        ? getTitleAnimationPresetConfig(intro.animationPreset)
        : tc.titleAnimation;
    const hasAnim = Boolean(animConfig && animConfig.preset !== 'none');

    const titleClip: TextClip = {
      id: `${idPrefix}_title`,
      trackId: 'track_text',
      type: 'text',
      name: `Intro Title: ${titleTpl.name}`,
      startTime: roundTime(baseStart + 0.08),
      duration: roundTime(Math.max(0.4, dur - 0.08)),
      inPoint: 0,
      outPoint: roundTime(Math.max(0.4, dur - 0.08)),
      presetId: 'custom',
      text: resolvedText,
      fontFamily: tc.fontFamily || 'Plus Jakarta Sans',
      fontSize: Math.round(
        (isVertical ? Math.round((tc.fontSize || 42) * 0.9) : tc.fontSize || 44) *
          scaleFactor
      ),
      fontWeight: tc.fontWeight || '700',
      color: intro.textColor || tc.color || '#F5F5F7',
      textAlign: tc.textAlign || 'center',
      x: intro.titleX ?? (lowerThird ? tc.x ?? 50 : 50),
      y: intro.titleY ?? (lowerThird ? tc.y ?? 72 : 56),
      maxWidthPercent: tc.maxWidthPercent ?? 86,
      backgroundColor: tc.backgroundColor || '#0B0C0E',
      backgroundOpacity: tc.backgroundOpacity ?? 0,
      opacity: tc.opacity ?? 1,
      rotation: tc.rotation ?? 0,
      strokes: lowerThird ? undefined : cloneTextStrokes(tc.strokes),
      textShadow: lowerThird ? undefined : cloneTextShadow(tc.textShadow),
      fadeIn: hasAnim ? 0 : 0.25,
      fadeOut: hasAnim ? 0 : 0.25,
      lowerThird,
      textRole: 'main_title',
      titleAnimation: animConfig,
    };
    clips.push(titleClip);
  }

  return { clips, duration: dur };
}
