import {
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
} from '../motion-title-studio/types';
import { saveBrandAssetToDb } from '../project-manager/indexedDbStorage';
import {
  cloneLowerThirdConfig,
  createDefaultTitleTemplatesFromPresets,
} from '../template-admin/lowerThirdPresets';
import type { AspectRatio, MediaAsset, TextClip } from '../types/studio';
import type { BrandAssetItem, TitleDesignTemplate } from '../types/template';
import { universalToMotionTitle } from '../unified-motion/universalAdapter';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { generateId, roundTime } from '../utils/timecode';

export const TITLE_OVERLAY_CHOICE_PREFIX = 'tpl_title:';
export const MOTION_OVERLAY_CHOICE_PREFIX = 'tpl_motion:';

export function isTemplateOverlayChoiceId(choiceId?: string | null): boolean {
  if (!choiceId) return false;
  return (
    choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX) ||
    choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)
  );
}

export function resolveTemplateOverlayLabel(
  choiceId: string,
  titleTemplates: TitleDesignTemplate[]
): string | null {
  if (choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)) {
    const id = choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length);
    const tpl =
      titleTemplates.find((t) => t.id === id) ??
      createDefaultTitleTemplatesFromPresets().find((t) => t.id === id);
    return tpl ? `${tpl.name} (Mẫu Title)` : 'Mẫu Title / Lower-Third';
  }
  if (choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
    const id = choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
    const tpl = listAllUniversalTemplates(true).find(
      (t) => t.metadata.id === id
    );
    if (!tpl) return 'Motion Title / Motion Studio';
    return `${tpl.metadata.name} (${
      tpl.kind === 'motion_graphic' ? 'Motion Studio' : 'Motion Title'
    })`;
  }
  return null;
}

export async function persistMediaAssetAsBrandOverlay(
  asset: MediaAsset
): Promise<{ brandAsset: BrandAssetItem; choiceId: string }> {
  const blob =
    asset.blob ?? (await (await fetch(asset.objectUrl)).blob());
  const now = Date.now();
  const brandId = generateId('brand_ov_item');
  const objectUrl = asset.objectUrl || URL.createObjectURL(blob);
  const brandAsset: BrandAssetItem = {
    id: brandId,
    name: asset.name,
    category: 'overlay_frame',
    folderId: 'folder_graphic',
    mimeType: asset.mimeType || blob.type || (asset.type === 'video' ? 'video/mp4' : 'image/png'),
    mediaType: asset.type === 'video' ? 'video' : 'image',
    width: asset.width || 1080,
    height: asset.height || 1080,
    duration: asset.type === 'video' ? Math.max(0.5, asset.duration || 5) : undefined,
    size: asset.size || blob.size,
    blob,
    objectUrl,
    tags: ['overlay', 'mov_overlay'],
    createdAt: now,
    updatedAt: now,
  };
  await saveBrandAssetToDb(brandAsset);
  return {
    brandAsset,
    choiceId: `brand_ov:${brandId}`,
  };
}

export function buildOverlayTemplateTextClip(params: {
  id: string;
  choiceId: string;
  label: string;
  startTime: number;
  duration: number;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  fadeIn?: number;
  fadeOut?: number;
  trackId?: string;
  aspectRatio: AspectRatio;
  titleTemplates: TitleDesignTemplate[];
}): TextClip | null {
  const {
    id,
    choiceId,
    label,
    startTime,
    duration,
    x,
    y,
    scale = 100,
    opacity = 1,
    fadeIn = 0.2,
    fadeOut = 0.2,
    trackId = 'track_overlay_fx',
    aspectRatio,
    titleTemplates,
  } = params;

  const safeStart = roundTime(Math.max(0, startTime));
  const safeDur = roundTime(Math.max(0.25, duration));
  const scaleFactor = Math.max(0.25, Math.min(2.2, (scale || 100) / 100));

  if (choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)) {
    const tplId = choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length);
    const tpl =
      titleTemplates.find((t) => t.id === tplId) ??
      createDefaultTitleTemplatesFromPresets().find((t) => t.id === tplId);
    if (!tpl) return null;

    const tc = tpl.textConfig;
    const clonedLt = tc.lowerThird
      ? cloneLowerThirdConfig(tc.lowerThird)
      : undefined;
    const cleanText = clonedLt
      ? clonedLt.lines.map((l) => l.text).join('\n')
      : tc.text;
    const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
    const baseFontSize = isVertical
      ? (tc.fontSize || 38) * 0.92
      : tc.fontSize || 38;
    const scaledFontSize = Math.max(
      12,
      Math.min(140, Math.round(baseFontSize * scaleFactor))
    );
    const scaledMaxWidth = Math.max(
      20,
      Math.min(98, Math.round((tc.maxWidthPercent || 80) * Math.max(0.6, Math.min(1.25, scaleFactor))))
    );

    return {
      id,
      trackId,
      type: 'text',
      name: label || tpl.name,
      startTime: safeStart,
      duration: safeDur,
      inPoint: 0,
      outPoint: safeDur,
      presetId: 'custom',
      text: cleanText,
      fontFamily: tc.fontFamily || 'Be Vietnam Pro',
      fontSize: scaledFontSize,
      fontWeight: tc.fontWeight || '700',
      color: tc.color || '#F5F5F7',
      backgroundColor: tc.backgroundColor || '#0B0C0E',
      backgroundOpacity: tc.backgroundOpacity ?? 0,
      textAlign: tc.textAlign || 'center',
      x: x ?? tc.x ?? 50,
      y: y ?? tc.y ?? 80,
      maxWidthPercent: scaledMaxWidth,
      opacity: Math.max(0.05, Math.min(1, opacity)),
      rotation: tc.rotation ?? 0,
      strokes: clonedLt ? undefined : cloneTextStrokes(tc.strokes),
      textShadow: clonedLt ? undefined : cloneTextShadow(tc.textShadow),
      fadeIn,
      fadeOut,
      lowerThird: clonedLt,
      titleAnimation: tc.titleAnimation ? { ...tc.titleAnimation } : undefined,
    };
  }

  if (choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
    const tplId = choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
    const tpl = listAllUniversalTemplates(true).find(
      (t) => t.metadata.id === tplId
    );
    if (!tpl) return null;

    const mtSnapshot = universalToMotionTitle(tpl);
    const targetAspect: MotionTitleAspectRatio =
      aspectRatio === '9:16'
        ? '9:16'
        : aspectRatio === '1:1'
          ? '1:1'
          : '16:9';

    const userValues: Record<string, string> = {};
    const userColors: Record<string, string> = {};
    const userLogos: Record<string, string> = {};
    for (const field of tpl.editableFields) {
      if (field.type === 'color') userColors[field.key] = field.defaultValue;
      else if (field.type === 'logo' || field.type === 'image') {
        userLogos[field.key] = field.defaultValue;
      } else {
        userValues[field.key] = field.defaultValue;
      }
    }

    const payload: MotionTitleClipPayload = {
      templateId: mtSnapshot.id,
      templateSnapshot: mtSnapshot,
      aspectRatio: tpl.aspectRatios.includes(targetAspect)
        ? targetAspect
        : tpl.canvas.defaultAspectRatio,
      userValues,
      userColors,
      userLogos,
      selectedVariantId:
        tpl.animation.defaultVariantId ??
        tpl.composition.allowedAnimationVariants[0]?.id,
      forceTransparentBg: true,
    };

    const previewText =
      Object.values(userValues).filter(Boolean).slice(0, 2).join('\n') ||
      tpl.metadata.name;

    return {
      id,
      trackId,
      type: 'text',
      name: label || tpl.metadata.name,
      startTime: safeStart,
      duration: safeDur,
      inPoint: 0,
      outPoint: safeDur,
      presetId: 'custom',
      text: previewText,
      fontFamily: 'Be Vietnam Pro',
      fontSize: Math.max(14, Math.min(140, Math.round(40 * scaleFactor))),
      fontWeight: '700',
      color: '#F5F5F7',
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0,
      textAlign: 'center',
      x: x ?? 50,
      y: y ?? 50,
      maxWidthPercent: Math.max(25, Math.min(98, Math.round(90 * Math.max(0.6, Math.min(1.2, scaleFactor))))),
      opacity: Math.max(0.05, Math.min(1, opacity)),
      rotation: 0,
      fadeIn: 0,
      fadeOut: 0,
      motionTitle: payload,
    };
  }

  return null;
}
