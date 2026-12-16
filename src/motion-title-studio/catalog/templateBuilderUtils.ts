import {
  MotionAnimationVariant,
  MotionCanvasBackground,
  MotionCompositionLayout,
  MotionDesignLanguage,
  MotionDirection,
  MotionEditableField,
  MotionLockableGroup,
  MotionQualityTier,
  MotionTemplateStatus,
  MotionTitleCategory,
  MotionTitleLayer,
  MotionTitlePresetAspectRatio,
  MotionTitleSubCategory,
  MotionTitleTemplate,
  MotionTitleTemplateMetadata,
  OpeningTitleRhythm,
} from '../types';

export const DEFAULT_DIMENSIONS: Record<MotionTitlePresetAspectRatio, { width: number; height: number }> = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 },
};

export const DEFAULT_ANIMATION_VARIANTS: MotionAnimationVariant[] = [
  { id: 'standard', label: 'Chuẩn Studio (1.0x)', speedMultiplier: 1.0 },
  { id: 'snappy', label: 'Nhanh & Gọn (1.3x)', speedMultiplier: 1.3, inEasingOverride: 'backOut' },
  { id: 'cinematic', label: 'Chậm & Điện Ảnh (0.78x)', speedMultiplier: 0.78, inEasingOverride: 'easeOut' },
];

export function makeLockProfile(
  overrides: Partial<Record<MotionLockableGroup, boolean>> = {}
): Record<MotionLockableGroup, boolean> {
  return {
    fontFamily: true,
    colors: false,
    position: true,
    size: true,
    animation: true,
    duration: true,
    background: true,
    ...overrides,
  };
}

export interface TemplateDraftInput {
  id: string;
  name: string;
  category: MotionTitleCategory;
  subCategory: MotionTitleSubCategory | string;
  description: string;
  designConcept: string;
  templateDomain?: 'opening_title' | 'legacy_motion_title';
  rhythmPreset?: OpeningTitleRhythm;
  fontPairing?: {
    primaryFont: string;
    secondaryFont: string;
    label?: string;
  };
  allowCustomAspectRatio?: boolean;
  allowBackgroundChange?: boolean;
  designLanguage?: MotionDesignLanguage;
  layoutType?: MotionCompositionLayout;
  layerStructure?: string;
  mainAnimation?: string;
  secondaryAnimation?: string;
  entryDirection?: MotionDirection;
  exitDirection?: MotionDirection;
  typographyStyle?: string;
  motionRhythm?: string;
  visualCharacter?: string;
  qualityTier?: MotionQualityTier;
  status?: MotionTemplateStatus;
  batchTag?: string;
  previewSeed: number;
  duration: number;
  safeAreaPct?: number;
  background?: MotionCanvasBackground;
  layers: MotionTitleLayer[];
  userEditableFields: MotionEditableField[];
  adminLockedFields?: Partial<Record<MotionLockableGroup, boolean>>;
  allowedAnimationVariants?: MotionAnimationVariant[];
}

function inferDesignLanguage(input: TemplateDraftInput): MotionDesignLanguage {
  if (input.designLanguage) return input.designLanguage;
  const sub = input.subCategory;
  if (sub === 'Corporate' || sub === 'Corporate Identity' || sub === 'Contact Information') return 'Corporate';
  if (sub === 'Broadcast' || sub === 'CTA') return 'Broadcast';
  if (sub === 'Editorial' || sub === 'Editorial Pull-Quote') return 'Editorial';
  if (sub === 'Cinematic' || sub === 'Cinematic Opening' || sub === 'Cinematic Ending') return 'Cinematic';
  if (sub === 'Minimal' || sub === 'Minimal Statement') return 'Minimal';
  if (sub === 'Technology' || sub === 'Spec Tag' || sub === 'Pointer Callout') return 'Technology';
  if (sub === 'Geometric' || sub === 'Geometric Assembly' || sub === 'Geometric Wipe') return 'Geometric';
  if (sub === 'Kinetic Typography' || sub === 'Typography Opening') return 'Modern Typography';
  if (sub === 'Split Screen' || sub === 'Split Curtain' || sub === 'Comparison Split') return 'Swiss Graphic Design';
  if (sub === 'Brand Signature' || sub === 'Logo Closing' || sub === 'Logo Reveal') return 'Luxury';
  return 'Editorial';
}

function inferLayoutType(input: TemplateDraftInput): MotionCompositionLayout {
  if (input.layoutType) return input.layoutType;
  const sub = input.subCategory;
  if (sub === 'Split Screen' || sub === 'Split Curtain' || sub === 'Comparison Split') return 'Split Screen';
  const textLayers = input.layers.filter((l) => l.type === 'text');
  const avgX =
    textLayers.length > 0
      ? textLayers.reduce((acc, l) => acc + l.position.x, 0) / textLayers.length
      : 50;
  const hasFrame = input.layers.some(
    (l) => (l.type === 'rect' || l.type === 'shape') && l.size.width >= 75 && l.size.height >= 70
  );
  if (hasFrame) return 'Framed';
  if (input.category === 'lower_thirds') {
    return avgX >= 45 && avgX <= 55 ? 'Centered' : 'Horizontal';
  }
  if (input.layers.some((l) => Math.abs(l.rotation ?? 0) >= 8)) return 'Diagonal';
  if (avgX < 38 || avgX > 62) return 'Asymmetric';
  if (textLayers.length >= 2 && textLayers.every((l) => Math.abs(l.position.x - 50) <= 8)) {
    return input.layers.length >= 5 ? 'Stacked' : 'Centered';
  }
  return 'Centered';
}

function inferDirectionFromLayer(
  layer: MotionTitleLayer | undefined,
  mode: 'in' | 'out'
): MotionDirection {
  if (!layer) return 'none';
  const anim = layer.animation;
  const dx = mode === 'in' ? (anim.fromX ?? 0) : (anim.toX ?? 0);
  const dy = mode === 'in' ? (anim.fromY ?? 0) : (anim.toY ?? 0);
  if (Math.abs(dx) >= 2 && Math.abs(dy) >= 2) return 'diagonal';
  if (dx < -1.5) return 'left';
  if (dx > 1.5) return 'right';
  if (dy < -1.5) return 'top';
  if (dy > 1.5) return 'bottom';
  if (anim.maskMode === 'wipe_left') return 'left';
  if (anim.maskMode === 'wipe_right') return 'right';
  if (anim.maskMode === 'wipe_up') return 'bottom';
  if (anim.maskMode === 'wipe_down') return 'top';
  if (anim.maskMode === 'radial_iris' || anim.maskMode === 'radial_wipe') return 'radial';
  if ((anim.fromScaleX ?? 1) !== 1 || (anim.toScaleX ?? 1) !== 1) return 'center';
  return 'none';
}

function inferTypographyStyle(input: TemplateDraftInput): string {
  if (input.typographyStyle) return input.typographyStyle;
  const texts = input.layers.filter((l) => l.type === 'text' && l.textStyle);
  if (texts.length === 0) return 'Display Graphic Only';
  const primary = [...texts].sort(
    (a, b) => (b.textStyle?.fontSize ?? 0) - (a.textStyle?.fontSize ?? 0)
  )[0].textStyle!;
  const family = primary.fontFamily.split(',')[0].replace(/['"]/g, '').trim();
  const weight = Number(primary.fontWeight) >= 700 ? 'Bold' : Number(primary.fontWeight) >= 600 ? 'SemiBold' : 'Medium';
  const tracking = primary.letterSpacingPx >= 4 ? 'Wide Tracking' : 'Tight Editorial';
  return `${family} ${weight} · ${tracking}`;
}

function inferQualityTier(input: TemplateDraftInput): MotionQualityTier {
  if (input.qualityTier) return input.qualityTier;
  const count = input.layers.length;
  const techniques = new Set(input.layers.map((l) => l.animation.technique));
  const hasHold = input.layers.some((l) => l.animation.holdMotion && l.animation.holdMotion !== 'none');
  const hasSweepOrMorph = input.layers.some(
    (l) => Boolean(l.style.lightSweep?.enabled) || Boolean(l.style.morphTarget)
  );
  if (count >= 6 || (techniques.size >= 4 && hasSweepOrMorph)) return 'Signature';
  if (count >= 5 || techniques.size >= 3) return 'Advanced';
  if (count >= 3 && (techniques.size >= 2 || hasHold)) return 'Professional';
  return 'Essential';
}

export function inferTemplateMetadata(input: TemplateDraftInput): MotionTitleTemplateMetadata {
  const sorted = [...input.layers].sort((a, b) => a.animation.delaySec - b.animation.delaySec);
  const techniques = Array.from(new Set(sorted.map((l) => l.animation.technique)));
  const typeSummary = sorted.map((l) => l.type).join(' → ');
  const primaryTextLayer = sorted.find((l) => l.type === 'text') ?? sorted[0];
  const secondaryLayer = sorted.find((l) => l.id !== primaryTextLayer?.id) ?? sorted[0];
  const minDelay = sorted.length > 1 ? Math.min(...sorted.slice(1).map((l) => l.animation.delaySec)) : 0;

  return {
    designLanguage: inferDesignLanguage(input),
    layoutType: inferLayoutType(input),
    layerStructure:
      input.layerStructure ?? `${sorted.length} layers (${typeSummary})`,
    mainAnimation: input.mainAnimation ?? (techniques[0] || 'directional_motion'),
    secondaryAnimation: input.secondaryAnimation ?? (techniques[1] || techniques[0] || 'stagger'),
    entryDirection: input.entryDirection ?? inferDirectionFromLayer(primaryTextLayer, 'in'),
    exitDirection: input.exitDirection ?? inferDirectionFromLayer(primaryTextLayer, 'out'),
    typographyStyle: inferTypographyStyle(input),
    motionRhythm:
      input.motionRhythm ??
      (minDelay >= 0.14
        ? 'Cascading Staggered Rhythm'
        : sorted.some((l) => l.animation.inEasing.startsWith('back') || l.animation.inEasing.startsWith('elastic'))
          ? 'Snappy Overshoot Beat'
          : 'Smooth Cinematic Sweep'),
    visualCharacter:
      input.visualCharacter ??
      `${inferDesignLanguage(input)} ${inferLayoutType(input)} (${secondaryLayer?.animation.technique ?? 'layered'})`,
    qualityTier: inferQualityTier(input),
  };
}

export function buildMotionTemplate(input: TemplateDraftInput): MotionTitleTemplate {
  const now = '2026-01-15T08:00:00.000Z';
  const meta = inferTemplateMetadata(input);
  return {
    id: input.id,
    name: input.name,
    category: input.category,
    subCategory: input.subCategory,
    description: input.description,
    designConcept: input.designConcept,
    templateDomain: input.templateDomain,
    rhythmPreset: input.rhythmPreset,
    fontPairing: input.fontPairing,
    allowCustomAspectRatio: input.allowCustomAspectRatio ?? true,
    allowBackgroundChange: input.allowBackgroundChange ?? false,
    ...meta,
    batchTag: input.batchTag,
    previewSeed: input.previewSeed,
    canvasDimensions: DEFAULT_DIMENSIONS,
    supportedAspectRatios: ['16:9', '9:16', '1:1', 'custom'],
    safeAreaPct: input.safeAreaPct ?? 5,
    duration: input.duration,
    fps: 30,
    background: input.background ?? { mode: 'transparent' },
    layers: input.layers,
    userEditableFields: input.userEditableFields,
    adminLockedFields: makeLockProfile(input.adminLockedFields),
    allowedAnimationVariants: input.allowedAnimationVariants ?? DEFAULT_ANIMATION_VARIANTS,
    isBuiltIn: true,
    version: 1,
    status: input.status ?? 'approved',
    createdAt: now,
    updatedAt: now,
  };
}

/** Ensures 9:16 and 1:1 have dedicated layout adaptation automatically when explicit overrides aren't present */
export function makeLowerThirdAspectMap(
  baseX: number,
  baseY: number,
  baseW: number,
  baseH: number,
  verticalY?: number,
  squareY?: number
): MotionTitleLayer['aspectOverrides'] {
  const vX = Math.max(8, Math.min(50, baseX <= 50 ? baseX + 2 : baseX));
  return {
    '9:16': {
      x: baseX === 50 ? 50 : Math.min(50, vX + 12),
      y: verticalY ?? Math.min(86, baseY + 2),
      width: Math.min(86, baseW * 1.45),
      height: baseH * 0.85,
      fontSizeScale: 0.78,
    },
    '1:1': {
      x: baseX === 50 ? 50 : Math.min(50, baseX + 5),
      y: squareY ?? Math.min(87, baseY + 1),
      width: Math.min(84, baseW * 1.25),
      height: baseH * 0.92,
      fontSizeScale: 0.86,
    },
  };
}
