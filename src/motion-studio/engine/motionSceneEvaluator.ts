import { MotionTemplateDefinition, MotionTextFieldConfig } from '../types';
import { applyEasing, clamp01, smoothstep, windowProgress } from './motionEasing';
import { evaluateCarouselGroup } from './evaluators/carouselEvaluator';
import { evaluateMixedGroup, MixedEvaluationPatch } from './evaluators/mixedEvaluator';
import { evaluateMotionGraphicsGroup } from './evaluators/motionGraphicsEvaluator';
import {
  EvaluatedMotionScene,
  EvaluatedPhotoCard,
  EvaluatedTextBlock,
  SceneOverlayElement,
} from './motionSceneTypes';

export type {
  EvaluatedMotionScene,
  EvaluatedPhotoCard,
  EvaluatedTextBlock,
  SceneOverlayElement,
} from './motionSceneTypes';

function resolveTextValue(
  field: MotionTextFieldConfig,
  textValues: Record<string, string>
): string {
  if (field.locked) return field.defaultValue;
  const custom = textValues[field.id];
  if (typeof custom === 'string' && custom.trim().length > 0) {
    return custom.trim().slice(0, field.maxLength);
  }
  return field.defaultValue;
}

export function evaluateMotionScene(
  template: MotionTemplateDefinition,
  textValues: Record<string, string>,
  photoCount: number,
  timeSec: number,
  width: number,
  height: number
): EvaluatedMotionScene {
  const safeCount = Math.max(1, photoCount);
  const durationSec = Math.max(4, template.durationSec);
  const t = Math.max(0, Math.min(durationSec, timeSec));
  const norm = clamp01(t / durationSec);
  const ease = template.sceneConfig.motion.easing;
  const archetype = template.sceneConfig.archetype;
  const isPortrait = height > width;
  const isSquare = Math.abs(width - height) < 40;
  const minDim = Math.min(width, height);

  const slideDur = durationSec / safeCount;
  const rawSlide = t / slideDur;
  const activeSlideIndex = Math.min(safeCount - 1, Math.floor(rawSlide));
  const slideProgress = clamp01(rawSlide - activeSlideIndex);
  const introAlpha = smoothstep(0, 0.45, t);
  const outroFade = 1 - smoothstep(durationSec - 0.35, durationSec, t) * 0.15;

  const resolvedMap: Record<string, string> = {};
  for (const field of template.textFields) {
    resolvedMap[field.id] = resolveTextValue(field, textValues);
  }

  let patch: MixedEvaluationPatch = { cards: [], overlays: [] };

  if (template.group === 'carousel') {
    patch = evaluateCarouselGroup(template, safeCount, t, durationSec, width, height);
  } else if (template.group === 'motion_graphics') {
    patch = evaluateMotionGraphicsGroup(
      template,
      resolvedMap,
      safeCount,
      t,
      durationSec,
      width,
      height
    );
  } else if (template.group === 'mixed_presentation') {
    patch = evaluateMixedGroup(
      template,
      resolvedMap,
      safeCount,
      t,
      durationSec,
      width,
      height
    );
  } else {
    // 2D software fallback for 3D Motion templates if WebGL is unavailable
    const cards: EvaluatedPhotoCard[] = [];
    const cardW = isPortrait ? width * 0.64 : width * 0.36;
    const cardH = cardW * 1.15;
    for (let i = 0; i < safeCount; i += 1) {
      const angle = (i / safeCount) * Math.PI * 2 + norm * Math.PI * 2;
      const depth = Math.cos(angle);
      const x = width * 0.5 + Math.sin(angle) * (width * 0.28);
      const y = height * 0.46 + depth * (height * 0.04);
      const scale = 0.68 + (depth + 1) * 0.22;
      cards.push({
        photoIndex: i,
        x,
        y,
        width: cardW,
        height: cardH,
        rotationDeg: Math.sin(angle) * -4,
        scale,
        opacity: clamp01(0.45 + (depth + 1) * 0.35) * introAlpha * outroFade,
        zIndex: Math.round((depth + 1) * 50),
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: Math.sin(angle),
        tilt3DY: 0,
      });
    }
    patch = { cards, overlays: [] };
  }

  // Evaluate typography blocks cleanly inside safe zones (respecting template overrides)
  const texts: EvaluatedTextBlock[] = [];
  const baseScale = minDim / 1080;

  let textCenterX = width * 0.5;
  let textAlign: 'left' | 'center' | 'right' = 'center';
  let baseBlockY = height * (isPortrait ? 0.8 : 0.82);
  let maxTextW = width * 0.86;
  let scaleMul = 1.0;

  if (patch.textZoneOverride) {
    textCenterX = patch.textZoneOverride.x;
    baseBlockY = patch.textZoneOverride.y;
    maxTextW = patch.textZoneOverride.maxWidth;
    textAlign = patch.textZoneOverride.align;
    scaleMul = patch.textZoneOverride.scaleMul ?? 1.0;
  } else if (template.group === 'motion_graphics') {
    textAlign = isPortrait || isSquare ? 'center' : 'left';
    textCenterX = isPortrait || isSquare ? width * 0.5 : width * 0.08;
    baseBlockY = isPortrait || isSquare ? height * 0.72 : height * 0.34;
    maxTextW = isPortrait || isSquare ? width * 0.84 : width * 0.36;
  } else if (template.group === 'mixed_presentation') {
    if (
      archetype === 'split_showcase' ||
      archetype === 'perspective_split_3d' ||
      archetype === 'hero_3d_detail'
    ) {
      textAlign = 'left';
      textCenterX = isPortrait ? width * 0.08 : width * 0.07;
      baseBlockY = isPortrait ? height * 0.65 : height * 0.32;
      maxTextW = isPortrait ? width * 0.84 : width * 0.38;
    } else {
      baseBlockY = isPortrait ? height * 0.78 : height * 0.82;
    }
  } else if (template.group === '3d_motion') {
    textAlign = 'center';
    textCenterX = width * 0.5;
    baseBlockY = isPortrait ? height * 0.78 : height * 0.81;
    maxTextW = width * 0.86;
  } else {
    textAlign = 'center';
    textCenterX = width * 0.5;
    baseBlockY = isPortrait ? height * 0.78 : height * 0.81;
    maxTextW = width * 0.86;
  }

  if (!patch.posterHeadlineOverride?.hideDefaultHeadline) {
    let cursorY = baseBlockY;
    const textInverted = Boolean(patch.invertPalette);
    const bg = template.sceneConfig.background;

    template.textFields.forEach((field, idx) => {
      const val = resolvedMap[field.id];
      if (!val) return;
      const enterDelay = 0.16 + idx * 0.11;
      const reveal = applyEasing(ease, windowProgress(t, enterDelay, 0.55));

      let fontSizePx = 42 * baseScale;
      if (field.role === 'eyebrow') fontSizePx = 22 * baseScale;
      else if (field.role === 'headline') fontSizePx = (isPortrait ? 50 : 54) * baseScale;
      else if (field.role === 'subtitle') fontSizePx = 26 * baseScale;
      else if (field.role === 'cta') fontSizePx = 22 * baseScale;

      fontSizePx = Math.round(fontSizePx * (field.fontSizeScale ?? 1) * scaleMul);

      const resolvedColor = patch.solidBgOverride
        ? '#0B0C0E'
        : textInverted && field.role !== 'cta'
        ? bg.primaryColor
        : field.color;

      texts.push({
        field: { ...field, color: resolvedColor },
        text: val,
        x: textCenterX,
        y: cursorY,
        maxWidth: maxTextW,
        align: textAlign,
        fontSizePx,
        opacity: clamp01(reveal) * outroFade,
        translateY: (1 - reveal) * (22 * baseScale),
        revealProgress: clamp01(reveal),
        pillBackground:
          field.role === 'cta'
            ? patch.solidBgOverride
              ? bg.primaryColor
              : bg.accentColor
            : undefined,
        outlineOnly: archetype === 'neon_pulse' && field.role === 'headline',
      });

      cursorY += fontSizePx * (field.role === 'headline' ? 1.44 : 1.5);
    });
  }

  const splitDividerProgress = applyEasing(ease, clamp01(t / 0.7));
  const curtainProgress = applyEasing(ease, clamp01(t / 0.85));

  return {
    width,
    height,
    timeSec: t,
    durationSec,
    normalizedTime: norm,
    activeSlideIndex,
    slideProgress,
    cards: patch.cards.map((c) => ({
      ...c,
      opacity: clamp01(c.opacity),
    })),
    texts,
    overlays: patch.overlays,
    splitDividerProgress,
    curtainProgress,
    invertPalette: patch.invertPalette,
    solidBgOverride: patch.solidBgOverride,
    skipDefaultScrim: patch.skipDefaultScrim,
    suppressDefaultGraphics: patch.suppressDefaultGraphics,
    shake: patch.shake,
    hideLogo: patch.hideLogo,
    centerOutroLogo: patch.centerOutroLogo,
  };
}
