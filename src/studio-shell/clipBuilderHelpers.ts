import { createMotionTitlePayloadFromTemplate } from '../motion-title-studio/catalog/catalogIndex';
import { MotionTitleAspectRatio } from '../motion-title-studio/types';
import { cloneLowerThirdConfig } from '../template-admin/lowerThirdPresets';
import {
  AspectRatio,
  MediaAsset,
  OverlayBlendMode,
  OverlayClip,
  ShapeGraphicConfig,
  TextClip,
  TimelineClip,
} from '../types/studio';
import { BrandLogoAsset, TitleDesignTemplate } from '../types/template';
import { universalToMotionTitle } from '../unified-motion/universalAdapter';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { ShapePresetTemplate, createShapeMediaAsset } from '../utils/shapeGenerator';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { generateId, roundTime } from '../utils/timecode';

export function aspectRatioToMotionRatio(aspectRatio: AspectRatio): MotionTitleAspectRatio {
  if (aspectRatio === '9:16' || aspectRatio === '4:5') return '9:16';
  if (aspectRatio === '1:1') return '1:1';
  return '16:9';
}

export function buildEditableTitleClipFromTemplate(
  tpl: TitleDesignTemplate,
  startTime: number,
  aspectRatio: AspectRatio,
  overrides?: { line1?: string; line2?: string; duration?: number; trackId?: string }
): TextClip {
  const tc = tpl.textConfig;
  const dur = roundTime(Math.max(0.5, overrides?.duration ?? tpl.duration ?? 4.5));
  const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
  const lowerThird = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : undefined;
  if (lowerThird && (overrides?.line1 || overrides?.line2)) {
    lowerThird.lines = lowerThird.lines.map((ln, idx) => {
      if (idx === 0 && overrides?.line1?.trim()) return { ...ln, text: overrides.line1 };
      if (idx === 1 && overrides?.line2?.trim()) return { ...ln, text: overrides.line2 };
      return ln;
    });
  }

  const resolvedText = lowerThird
    ? lowerThird.lines.map((l) => l.text).join('\n')
    : [overrides?.line1, overrides?.line2].filter((s) => s && s.trim()).join('\n') || tc.text;

  return {
    id: generateId('title'),
    trackId: overrides?.trackId || 'track_text',
    type: 'text',
    name: `Title: ${tpl.name}`,
    startTime: roundTime(Math.max(0, startTime)),
    duration: dur,
    inPoint: 0,
    outPoint: dur,
    presetId: 'custom',
    text: resolvedText,
    fontFamily: tc.fontFamily || 'Be Vietnam Pro',
    fontSize: isVertical ? Math.round((tc.fontSize || 38) * 0.92) : tc.fontSize || 38,
    fontWeight: tc.fontWeight || '700',
    color: tc.color || '#F5F5F7',
    textAlign: tc.textAlign || 'center',
    x: tc.x ?? 50,
    y: tc.y ?? 78,
    maxWidthPercent: tc.maxWidthPercent ?? 82,
    backgroundColor: tc.backgroundColor || '#0B0C0E',
    backgroundOpacity: tc.backgroundOpacity ?? 0,
    opacity: tc.opacity ?? 1,
    rotation: tc.rotation ?? 0,
    strokes: lowerThird ? undefined : cloneTextStrokes(tc.strokes),
    textShadow: lowerThird ? undefined : cloneTextShadow(tc.textShadow),
    fadeIn: tc.titleAnimation && tc.titleAnimation.preset !== 'none' ? 0 : 0.25,
    fadeOut: tc.titleAnimation && tc.titleAnimation.preset !== 'none' ? 0 : 0.25,
    lowerThird,
    textRole: 'main_title',
    titleAnimation: tc.titleAnimation ? { ...tc.titleAnimation } : undefined,
  };
}

export function buildEditableMotionTitleClipFromUniversal(
  tpl: UniversalMotionTemplate,
  startTime: number,
  aspectRatio: AspectRatio,
  overrides?: {
    line1?: string;
    line2?: string;
    duration?: number;
    trackId?: string;
    forceTransparentBg?: boolean;
  }
): TextClip {
  const mt = universalToMotionTitle(tpl);
  const ratio = aspectRatioToMotionRatio(aspectRatio);
  const payload = createMotionTitlePayloadFromTemplate(mt, ratio);

  const lockedLayerIds = new Set(mt.layers.filter((l) => l.locked).map((l) => l.id));
  const unlockedTextFields = mt.userEditableFields.filter(
    (f) =>
      (f.type === 'text' || f.type === 'textarea') &&
      (!f.layerId || !lockedLayerIds.has(f.layerId))
  );

  if (unlockedTextFields[0] && overrides?.line1?.trim()) {
    payload.userValues[unlockedTextFields[0].key] = overrides.line1.trim();
  }
  if (unlockedTextFields[1] && overrides?.line2?.trim()) {
    payload.userValues[unlockedTextFields[1].key] = overrides.line2.trim();
  }
  payload.selectedVariantId = tpl.animation.defaultVariantId || payload.selectedVariantId;
  payload.forceTransparentBg =
    overrides?.forceTransparentBg ??
    (overrides?.trackId === 'track_overlay_fx' || tpl.metadata.category !== 'intro_outro');

  const dur = roundTime(Math.max(0.6, overrides?.duration ?? mt.duration ?? 4.5));

  return {
    id: generateId('mt'),
    trackId: overrides?.trackId || 'track_text',
    type: 'text',
    name: `Motion: ${mt.name}`,
    startTime: roundTime(Math.max(0, startTime)),
    duration: dur,
    inPoint: 0,
    outPoint: dur,
    presetId: 'custom',
    text:
      Object.values(payload.userValues).filter(Boolean).slice(0, 2).join('\n') ||
      mt.name,
    fontFamily: 'Be Vietnam Pro',
    fontSize: 42,
    fontWeight: '700',
    color: '#F5F5F7',
    textAlign: 'center',
    x: 50,
    y: 50,
    maxWidthPercent: 90,
    backgroundColor: '#0B0C0E',
    backgroundOpacity: 0,
    opacity: 1,
    rotation: 0,
    fadeIn: 0,
    fadeOut: 0,
    textRole: 'main_title',
    motionTitle: payload,
  };
}

export function buildOverlayClipFromMediaAsset(
  asset: MediaAsset,
  startTime: number,
  options?: {
    trackId?: string;
    duration?: number;
    x?: number;
    y?: number;
    scale?: number;
    opacity?: number;
    blendMode?: OverlayBlendMode;
    namePrefix?: string;
  }
): OverlayClip {
  const dur = roundTime(
    Math.max(
      0.4,
      options?.duration ?? (asset.type === 'video' && asset.duration > 0 ? asset.duration : 5)
    )
  );
  return {
    id: generateId('ov'),
    trackId: options?.trackId || 'track_overlay_fx',
    type: 'overlay',
    name: options?.namePrefix ? `${options.namePrefix}: ${asset.name}` : asset.name,
    mediaId: asset.id,
    startTime: roundTime(Math.max(0, startTime)),
    duration: dur,
    inPoint: 0,
    outPoint: Math.max(0.4, roundTime(asset.duration || dur)),
    x: options?.x ?? 50,
    y: options?.y ?? 50,
    scale: options?.scale ?? 100,
    opacity: options?.opacity ?? 1,
    blendMode: options?.blendMode ?? 'source-over',
    rotation: 0,
    fadeIn: 0.2,
    fadeOut: 0.2,
  };
}

export function brandLogoToMediaAsset(logo: BrandLogoAsset): MediaAsset {
  return {
    id: `brandlogo_${logo.id}`,
    name: logo.name,
    type: 'image',
    mimeType: logo.mimeType || 'image/png',
    size: logo.size || 0,
    duration: 5,
    width: logo.width,
    height: logo.height,
    thumbnailUrl: logo.objectUrl,
    objectUrl: logo.objectUrl,
    blob: logo.blob,
    createdAt: logo.createdAt || Date.now(),
    isBrandAsset: true,
  };
}

export async function buildShapeOverlayClip(
  preset: ShapePresetTemplate,
  startTime: number,
  trackId = 'track_overlay'
): Promise<{ clip: OverlayClip; asset: MediaAsset }> {
  const config: ShapeGraphicConfig = { ...preset.config };
  const asset = await createShapeMediaAsset(preset.label, config);
  const clip: OverlayClip = {
    id: generateId('shape'),
    trackId,
    type: 'overlay',
    name: preset.label,
    mediaId: asset.id,
    startTime: roundTime(Math.max(0, startTime)),
    duration: 4,
    inPoint: 0,
    outPoint: 4,
    x: 50,
    y: 50,
    scale: preset.defaultScale ?? 55,
    opacity: 1,
    blendMode: 'source-over',
    rotation: 0,
    fadeIn: 0.2,
    fadeOut: 0.2,
    shapeConfig: config,
  };
  return { clip, asset };
}

export async function buildBackgroundOverlayClip(
  bg: { id: string; label: string; color: string; accent?: string },
  startTime: number,
  duration = 5
): Promise<{ clip: OverlayClip; asset: MediaAsset }> {
  const cfg: ShapeGraphicConfig = {
    kind: 'rect',
    fillColor: bg.color,
    fillOpacity: 1,
    strokeColor: bg.accent || bg.color,
    strokeWidth: 0,
    borderRadius: 0,
  };
  const asset = await createShapeMediaAsset(`Nền: ${bg.label}`, cfg);
  const clip: OverlayClip = {
    id: generateId('bg'),
    trackId: 'track_overlay',
    type: 'overlay',
    name: `Nền: ${bg.label}`,
    mediaId: asset.id,
    startTime: roundTime(Math.max(0, startTime)),
    duration: roundTime(Math.max(0.5, duration)),
    inPoint: 0,
    outPoint: roundTime(Math.max(0.5, duration)),
    x: 50,
    y: 50,
    scale: 220,
    opacity: 1,
    blendMode: 'source-over',
    rotation: 0,
    fadeIn: 0,
    fadeOut: 0,
    shapeConfig: cfg,
  };
  return { clip, asset };
}

export function getClipCategoryLabel(clip: TimelineClip): string {
  if (clip.type === 'text') {
    return clip.motionTitle ? 'Motion Title' : clip.lowerThird ? 'Lower Third' : 'Title';
  }
  if (clip.type === 'overlay') {
    if (clip.shapeConfig) return 'Hình khối / Nền';
    if (clip.name.startsWith('Logo')) return 'Logo';
    if (clip.trackId === 'track_overlay_fx') return 'MOV / Overlay';
    return 'Overlay';
  }
  if (clip.type === 'adjustment') return 'LUT / Màu';
  if (clip.type === 'audio') return 'Âm thanh / Nhạc';
  return 'Video';
}
