import { MotionTemplateDefinition } from '../../types';
import { applyEasing, clamp01, lerp, smoothstep, windowProgress } from '../motionEasing';
import { CardClipShape, EvaluatedPhotoCard, SceneOverlayElement } from '../motionSceneTypes';
import { GroupEvaluationPatch } from './carouselEvaluator';

export interface MotionGraphicsPatch extends GroupEvaluationPatch {
  invertPalette?: boolean;
  solidBgOverride?: string;
  shake?: { x: number; y: number };
  posterHeadlineOverride?: {
    hideDefaultHeadline: boolean;
  };
}

export function evaluateMotionGraphicsGroup(
  template: MotionTemplateDefinition,
  resolvedTexts: Record<string, string>,
  safeCount: number,
  t: number,
  durationSec: number,
  width: number,
  height: number
): MotionGraphicsPatch {
  const archetype = template.sceneConfig.archetype;
  const ease = template.sceneConfig.motion.easing;
  const bg = template.sceneConfig.background;
  const accent = bg.accentColor;
  const textColor = bg.textColor;
  const isPortrait = height > width;
  const isSquare = Math.abs(width - height) < 40;
  const minDim = Math.min(width, height);
  const norm = clamp01(t / durationSec);
  const slideDur = durationSec / safeCount;
  const rawSlide = t / slideDur;
  const activeSlideIndex = Math.min(safeCount - 1, Math.floor(rawSlide));
  const nextIdx = Math.min(safeCount - 1, activeSlideIndex + 1);
  const slideProgress = clamp01(rawSlide - activeSlideIndex);
  const introAlpha = smoothstep(0, 0.4, t);
  const outroFade = 1 - smoothstep(durationSec - 0.35, durationSec, t) * 0.15;

  const cards: EvaluatedPhotoCard[] = [];
  const overlays: SceneOverlayElement[] = [];

  if (archetype === 'swiss_grid') {
    // B02: Fixed 3x4 / 4x3 Swiss Grid + photo jumping grid cells per slide + giant cell index
    const cols = isPortrait ? 3 : 4;
    const rows = isPortrait ? 4 : 3;
    const cw = width / cols;
    const ch = height / rows;
    const cellLayouts = isPortrait
      ? [
          { col: 0, row: 1, spanC: 2, spanR: 2, numC: 2, numR: 0 },
          { col: 1, row: 0, spanC: 2, spanR: 2, numC: 0, numR: 1 },
          { col: 0, row: 0, spanC: 2, spanR: 2, numC: 2, numR: 2 },
          { col: 1, row: 1, spanC: 2, spanR: 2, numC: 0, numR: 0 },
        ]
      : [
          { col: 1, row: 0, spanC: 2, spanR: 2, numC: 0, numR: 0 },
          { col: 2, row: 0, spanC: 2, spanR: 2, numC: 1, numR: 1 },
          { col: 0, row: 0, spanC: 2, spanR: 2, numC: 3, numR: 0 },
          { col: 1, row: 1, spanC: 2, spanR: 2, numC: 0, numR: 1 },
        ];
    const layout = cellLayouts[activeSlideIndex % cellLayouts.length];
    const reveal = applyEasing(ease, clamp01(slideProgress / 0.32));

    overlays.push({
      kind: 'swiss_grid',
      rows,
      cols,
      activeNumber: String(activeSlideIndex + 1).padStart(2, '0'),
      numberCell: { row: layout.numR, col: layout.numC },
      color: textColor,
      accentColor: accent,
      opacity: 0.25 * introAlpha,
    });

    cards.push({
      photoIndex: activeSlideIndex,
      x: (layout.col + layout.spanC * 0.5) * cw,
      y: (layout.row + layout.spanR * 0.5) * ch,
      width: layout.spanC * cw - 10,
      height: layout.spanR * ch - 10,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.03 + slideProgress * 0.05,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: reveal,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return {
      cards,
      overlays,
      suppressDefaultGraphics: true,
      skipDefaultScrim: true,
      textZoneOverride: {
        x: width * 0.06,
        y: height * (isPortrait ? 0.77 : 0.72),
        maxWidth: width * 0.88,
        align: 'left',
        scaleMul: 0.9,
      },
    };
  }

  if (archetype === 'neon_pulse') {
    // B03: Concentric glowing neon rings + radial shockwave circular iris clip
    const cx = width * 0.5;
    const cy = height * (isPortrait ? 0.42 : 0.44);
    const dia = minDim * (isPortrait ? 0.64 : 0.56);
    const irisReveal = applyEasing('easeOutExpo', clamp01(slideProgress / 0.45));

    overlays.push({
      kind: 'neon_rings',
      cx,
      cy,
      maxRadius: dia * 0.78,
      pulse: (t * 0.95) % 1,
      color: accent,
    });

    if (activeSlideIndex > 0) {
      cards.push({
        photoIndex: activeSlideIndex - 1,
        x: cx,
        y: cy,
        width: dia,
        height: dia,
        rotationDeg: 0,
        scale: 1,
        opacity: (1 - irisReveal) * outroFade,
        zIndex: 5,
        innerZoom: 1.08,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        clipShape: 'circle',
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: dia,
      height: dia,
      rotationDeg: 0,
      scale: 1 + Math.sin(t * Math.PI * 2) * 0.025,
      opacity: introAlpha * outroFade,
      zIndex: 15,
      innerZoom: 1.04 + slideProgress * 0.08,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipShape: 'circle',
      clipCircleNorm: activeSlideIndex === 0 ? applyEasing(ease, clamp01(t / 0.7)) : irisReveal,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return {
      cards,
      overlays,
      textZoneOverride: {
        x: width * 0.5,
        y: height * (isPortrait ? 0.76 : 0.79),
        maxWidth: width * 0.86,
        align: 'center',
      },
    };
  }

  if (archetype === 'ribbon_banner') {
    // B04: 100% full-bleed broadcast photo + 2-tier animated lower-third news banner
    const transP = smoothstep(0.76, 1, slideProgress);
    cards.push({
      photoIndex: activeSlideIndex,
      x: width * 0.5,
      y: height * 0.5,
      width,
      height,
      rotationDeg: 0,
      scale: 1,
      opacity: (1 - transP * 0.6) * outroFade,
      zIndex: 5,
      innerZoom: 1.02 + slideProgress * 0.08,
      innerPanX: (slideProgress - 0.5) * 0.05,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });
    if (activeSlideIndex < safeCount - 1 && transP > 0.01) {
      cards.push({
        photoIndex: nextIdx,
        x: width * 0.5,
        y: height * 0.5,
        width,
        height,
        rotationDeg: 0,
        scale: 1,
        opacity: transP * outroFade,
        zIndex: 10,
        innerZoom: 1.02,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    const barH = Math.round(minDim * (isPortrait ? 0.16 : 0.19));
    overlays.push({
      kind: 'lower_third',
      y: height - barH - minDim * 0.05,
      h: barH,
      progress: applyEasing('easeOutExpo', clamp01(t / 0.75)),
      tag: `${resolvedTexts.eyebrow || 'NEWS BRIEF'}  ·  ${String(activeSlideIndex + 1).padStart(2, '0')}/${String(safeCount).padStart(2, '0')}`,
      title: resolvedTexts.headline || template.name,
      subtitle: resolvedTexts.subtitle || '',
      bgColor: bg.primaryColor,
      accentColor: accent,
      textColor,
    });

    return {
      cards,
      overlays,
      skipDefaultScrim: true,
      suppressDefaultGraphics: true,
      posterHeadlineOverride: { hideDefaultHeadline: true },
    };
  }

  if (archetype === 'stamp_callout') {
    // B05: Chamfered photo frame + impact stamp seal slamming on alternating corners with 4px shake
    const frameW = isPortrait ? width * 0.8 : width * 0.5;
    const frameH = isPortrait ? height * 0.48 : height * 0.62;
    const cx = isPortrait ? width * 0.5 : width * 0.64;
    const cy = isPortrait ? height * 0.42 : height * 0.5;
    const stampLocal = clamp01((slideProgress - 0.12) / 0.25);
    const stampScale = stampLocal > 0 ? lerp(2.5, 1.0, applyEasing('easeOutBack', stampLocal)) : 0;
    const impactWindow = slideProgress >= 0.34 && slideProgress <= 0.46 ? Math.sin(((slideProgress - 0.34) / 0.12) * Math.PI * 3) : 0;
    const shakeAmt = Math.round(6 * (minDim / 1080));

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: frameW,
      height: frameH,
      rotationDeg: activeSlideIndex % 2 === 0 ? -1.8 : 1.8,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.04 + slideProgress * 0.05,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipShape: 'chamfer',
      tilt3DX: 0,
      tilt3DY: 0,
    });

    const cornerOffsets = [
      { dx: 0.35, dy: -0.34, rot: 14 },
      { dx: -0.35, dy: -0.32, rot: -16 },
      { dx: 0.34, dy: 0.32, rot: -12 },
    ];
    const corner = cornerOffsets[activeSlideIndex % cornerOffsets.length];
    if (stampLocal > 0.01) {
      overlays.push({
        kind: 'stamp_seal',
        x: cx + frameW * corner.dx,
        y: cy + frameH * corner.dy,
        radius: Math.round(minDim * 0.095),
        scale: stampScale,
        rotationDeg: corner.rot,
        opacity: clamp01(stampLocal * 2) * outroFade,
        label: 'VERIFIED',
        color: accent,
      });
    }

    return {
      cards,
      overlays,
      shake: { x: impactWindow * shakeAmt, y: impactWindow * shakeAmt * 0.6 },
    };
  }

  if (archetype === 'mask_wipe_reveal') {
    // B06: 22° diagonal sweeping polygon blade wipe with alternating light/dark polarity flip
    const bladeMove = applyEasing('easeInOutCubic', Math.max(0, (slideProgress - 0.58) / 0.42));
    const invertCurrent = activeSlideIndex % 2 === 1;
    const cardW = isPortrait ? width * 0.86 : width * 0.54;
    const cardH = isPortrait ? height * 0.5 : height * 0.68;
    const cx = isPortrait ? width * 0.5 : width * 0.66;
    const cy = isPortrait ? height * 0.43 : height * 0.5;

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    if (activeSlideIndex < safeCount - 1 && bladeMove > 0.01) {
      const cutTop = lerp(-0.25, 1.25, bladeMove);
      const cutBot = cutTop - 0.24;
      cards.push({
        photoIndex: nextIdx,
        x: cx,
        y: cy,
        width: cardW,
        height: cardH,
        rotationDeg: 0,
        scale: 1,
        opacity: outroFade,
        zIndex: 20,
        innerZoom: 1.05,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        clipPolyNorm: [
          [0, 0],
          [Math.max(0, cutTop), 0],
          [Math.max(0, cutBot), 1],
          [0, 1],
        ],
        tilt3DX: 0,
        tilt3DY: 0,
      });

      overlays.push({
        kind: 'diagonal_beam',
        x1: cx - cardW * 0.5 + cutTop * cardW,
        y1: cy - cardH * 0.5,
        x2: cx - cardW * 0.5 + cutBot * cardW,
        y2: cy + cardH * 0.5,
        width: Math.max(4, minDim * 0.008),
        color: accent,
        opacity: Math.sin(bladeMove * Math.PI),
      });
    }

    return {
      cards,
      overlays,
      invertPalette: invertCurrent,
    };
  }

  if (archetype === 'metric_bar') {
    // B07: Photo frame (56%) + 3 animated live-counting metric progress bars synced to slides
    const imgW = isPortrait ? width * 0.84 : width * 0.46;
    const imgH = isPortrait ? height * 0.36 : height * 0.54;
    const imgX = isPortrait ? width * 0.5 : width * 0.71;
    const imgY = isPortrait ? height * 0.31 : height * 0.44;
    const reveal = applyEasing(ease, clamp01(slideProgress / 0.35));

    cards.push({
      photoIndex: activeSlideIndex,
      x: imgX,
      y: imgY,
      width: imgW,
      height: imgH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.03 + slideProgress * 0.05,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: reveal,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    const p1 = applyEasing(ease, clamp01((norm * 1.3)));
    const p2 = applyEasing(ease, clamp01((norm - 0.15) * 1.3));
    const p3 = applyEasing(ease, clamp01((norm - 0.3) * 1.4));

    overlays.push({
      kind: 'metric_bars',
      x: isPortrait ? width * 0.08 : width * 0.06,
      y: isPortrait ? height * 0.54 : height * 0.54,
      w: isPortrait ? width * 0.84 : width * 0.38,
      h: isPortrait ? height * 0.22 : height * 0.28,
      items: [
        { label: 'CHẤT LƯỢNG HOÀN THIỆN', value: p1 * 0.98, display: `${Math.round(p1 * 98)}%` },
        { label: 'ĐỘ BỀN VẬT LIỆU', value: p2 * 0.95, display: `${Math.round(p2 * 95)}%` },
        { label: 'TIẾN ĐỘ ĐẠT CHUẨN', value: p3 * 1.0, display: `${Math.round(p3 * 100)}%` },
      ],
      accentColor: accent,
      textColor,
      bgColor: bg.secondaryColor,
    });

    return {
      cards,
      overlays,
      textZoneOverride: isPortrait
        ? { x: width * 0.5, y: height * 0.8, maxWidth: width * 0.86, align: 'center', scaleMul: 0.86 }
        : { x: width * 0.06, y: height * 0.22, maxWidth: width * 0.38, align: 'left', scaleMul: 0.88 },
    };
  }

  if (archetype === 'editorial_quote') {
    // B08: Architectural Arch frame + giant spreading vector quotation marks “ ”
    const archW = isPortrait ? width * 0.56 : width * 0.32;
    const archH = isPortrait ? height * 0.42 : height * 0.56;
    const archX = isPortrait ? width * 0.5 : width * 0.7;
    const archY = isPortrait ? height * 0.36 : height * 0.48;
    const fadeIn = smoothstep(0, 0.25, slideProgress);
    const spread = applyEasing(ease, clamp01(t / 1.1)) * (isPortrait ? width * 0.34 : width * 0.22);

    cards.push({
      photoIndex: activeSlideIndex,
      x: archX,
      y: archY,
      width: archW,
      height: archH,
      rotationDeg: 0,
      scale: 1,
      opacity: fadeIn * outroFade,
      zIndex: 10,
      innerZoom: 1.03 + slideProgress * 0.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipShape: 'arch',
      tilt3DX: 0,
      tilt3DY: 0,
    });

    overlays.push({
      kind: 'quote_marks',
      x: isPortrait ? width * 0.5 : width * 0.28,
      y: isPortrait ? height * 0.67 : height * 0.36,
      spread,
      size: Math.round(minDim * 0.13),
      color: accent,
      opacity: 0.5 * introAlpha * outroFade,
    });

    return {
      cards,
      overlays,
      textZoneOverride: isPortrait
        ? { x: width * 0.5, y: height * 0.72, maxWidth: width * 0.76, align: 'center' }
        : { x: width * 0.28, y: height * 0.42, maxWidth: width * 0.38, align: 'center' },
    };
  }

  if (archetype === 'diagonal_slash') {
    // B09: Outgoing photo sliced diagonally 45° and torn apart into 2 opposite halves
    const cardW = isPortrait ? width * 0.86 : width * 0.56;
    const cardH = isPortrait ? height * 0.52 : height * 0.68;
    const cx = isPortrait ? width * 0.5 : width * 0.66;
    const cy = isPortrait ? height * 0.44 : height * 0.5;
    const tearP = activeSlideIndex < safeCount - 1
      ? applyEasing('easeOutExpo', Math.max(0, (slideProgress - 0.62) / 0.38))
      : 0;

    // Next photo waiting underneath
    if (tearP > 0.01 && activeSlideIndex < safeCount - 1) {
      cards.push({
        photoIndex: nextIdx,
        x: cx,
        y: cy,
        width: cardW,
        height: cardH,
        rotationDeg: 0,
        scale: lerp(0.92, 1, tearP),
        opacity: outroFade,
        zIndex: 5,
        innerZoom: 1.05,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    const offsetDist = tearP * minDim * 0.34;
    const flipAngle = activeSlideIndex % 2 === 0;
    const polyA: Array<[number, number]> = flipAngle ? [[0, 0], [1, 0], [0, 1]] : [[0, 0], [1, 0], [1, 1]];
    const polyB: Array<[number, number]> = flipAngle ? [[1, 0], [1, 1], [0, 1]] : [[0, 0], [1, 1], [0, 1]];

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx + (flipAngle ? -offsetDist : offsetDist),
      y: cy - offsetDist * 0.7,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: (1 - tearP * 0.85) * introAlpha * outroFade,
      zIndex: 15,
      innerZoom: 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipPolyNorm: polyA,
      tilt3DX: 0,
      tilt3DY: 0,
    });
    cards.push({
      photoIndex: activeSlideIndex,
      x: cx + (flipAngle ? offsetDist : -offsetDist),
      y: cy + offsetDist * 0.7,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: (1 - tearP * 0.85) * introAlpha * outroFade,
      zIndex: 16,
      innerZoom: 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipPolyNorm: polyB,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    if (tearP > 0.02 && tearP < 0.9) {
      overlays.push({
        kind: 'diagonal_beam',
        x1: cx - cardW * 0.5,
        y1: flipAngle ? cy + cardH * 0.5 : cy - cardH * 0.5,
        x2: cx + cardW * 0.5,
        y2: flipAngle ? cy - cardH * 0.5 : cy + cardH * 0.5,
        width: Math.max(4, minDim * 0.008),
        color: accent,
        opacity: 1 - tearP,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'blueprint_specs') {
    // B10: Technical CAD blueprint ruler, dimension lines, and live laser scanline reveal
    const boxW = isPortrait ? width * 0.76 : width * 0.5;
    const boxH = isPortrait ? height * 0.46 : height * 0.6;
    const cx = isPortrait ? width * 0.5 : width * 0.66;
    const cy = isPortrait ? height * 0.45 : height * 0.5;
    const scanY = applyEasing(ease, clamp01(slideProgress / 0.55));

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: boxW,
      height: boxH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.02 + slideProgress * 0.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipRectNorm: { x: 0, y: 0, w: 1, h: scanY },
      tilt3DX: 0,
      tilt3DY: 0,
    });

    overlays.push({
      kind: 'cad_ruler',
      scanYNorm: scanY,
      photoBox: { x: cx - boxW * 0.5, y: cy - boxH * 0.5, w: boxW, h: boxH },
      dimLabel: `SPEC ${String(activeSlideIndex + 1).padStart(2, '0')} · ${Math.round(boxW)}×${Math.round(boxH)}PX`,
      color: accent,
      opacity: 0.9 * introAlpha * outroFade,
    });

    return { cards, overlays };
  }

  if (archetype === 'chapter_divider') {
    // B11: Full-screen colored chapter title cards alternating before each photo segment
    const cardW = isPortrait ? width * 0.82 : width * 0.52;
    const cardH = isPortrait ? height * 0.5 : height * 0.66;
    const cx = isPortrait ? width * 0.5 : width * 0.66;
    const cy = isPortrait ? height * 0.43 : height * 0.5;

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.04 + slideProgress * 0.06,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      overlayLabel: `CHƯƠNG ${String(activeSlideIndex + 1).padStart(2, '0')}`,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    // Interlude card during first 28% of each slide
    if (slideProgress < 0.28) {
      const p = slideProgress / 0.28;
      const slideOut = p > 0.72 ? applyEasing(ease, (p - 0.72) / 0.28) : 0;
      overlays.push({
        kind: 'chapter_card',
        numberText: String(activeSlideIndex + 1).padStart(2, '0'),
        titleText: resolvedTexts.headline || template.name,
        progress: slideOut,
        bgColor: bg.secondaryColor,
        textColor,
        accentColor: accent,
        slideDir: activeSlideIndex % 2 === 0 ? 1 : -1,
      });
    }

    return { cards, overlays };
  }

  if (archetype === 'pop_badge') {
    // B12: Tilted sticker-style photo popping with spring squash-and-stretch + rotating starburst badges
    const cardW = isPortrait ? width * 0.74 : width * 0.46;
    const cardH = isPortrait ? height * 0.46 : height * 0.6;
    const cx = isPortrait ? width * 0.5 : width * 0.63;
    const cy = isPortrait ? height * 0.43 : height * 0.48;
    const popScale = applyEasing('spring', clamp01(slideProgress / 0.35));

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: cardW,
      height: cardH,
      rotationDeg: activeSlideIndex % 2 === 0 ? -4 : 4,
      scale: Math.max(0.2, popScale),
      opacity: outroFade,
      zIndex: 10,
      innerZoom: 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    overlays.push({
      kind: 'pop_badge',
      x: cx + cardW * 0.42,
      y: cy - cardH * 0.42,
      radius: Math.round(minDim * 0.085),
      rotationDeg: t * 38,
      scale: popScale,
      label: activeSlideIndex % 2 === 0 ? 'HOT' : 'NEW',
      bgColor: accent,
      textColor: '#0B0C0E',
    });

    return { cards, overlays };
  }

  if (archetype === 'geometric_shift') {
    // B13: Morphing mask shapes per slide (circle -> pill -> arch -> diamond) swapping left/right with Bauhaus block
    const shapes: CardClipShape[] = ['circle', 'pill', 'arch', 'diamond'];
    const shape = shapes[activeSlideIndex % shapes.length];
    const swapSide = activeSlideIndex % 2 === 1;
    const cardSize = minDim * (isPortrait ? 0.58 : 0.56);
    const enter = applyEasing(ease, clamp01(slideProgress / 0.38));

    const photoX = isPortrait
      ? width * (swapSide ? 0.56 : 0.44)
      : width * (swapSide ? 0.3 : 0.68);
    const photoY = isPortrait ? height * 0.41 : height * 0.48;

    overlays.push({
      kind: 'bauhaus_shape',
      shape: swapSide ? 'circle' : 'pill',
      x: isPortrait ? width * (swapSide ? 0.12 : 0.58) : width * (swapSide ? 0.62 : 0.12),
      y: isPortrait ? height * 0.24 : height * 0.22,
      w: minDim * 0.24,
      h: minDim * 0.24,
      color: accent,
      opacity: 0.72 * enter * outroFade,
    });

    cards.push({
      photoIndex: activeSlideIndex,
      x: photoX,
      y: photoY,
      width: cardSize,
      height: shape === 'pill' ? cardSize * 1.18 : cardSize,
      rotationDeg: 0,
      scale: lerp(0.84, 1.0, enter),
      opacity: enter * outroFade,
      zIndex: 15,
      innerZoom: 1.04 + slideProgress * 0.05,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipShape: shape,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return { cards, overlays };
  }

  if (archetype === 'underline_sweep') {
    // B14: Sweeping thick horizontal underline bar acting as hinge axis unfolding photos upward
    const lineY = height * (isPortrait ? 0.62 : 0.68);
    const lineW = width * 0.8;
    const lineX = width * 0.1;
    const lineSweep = applyEasing(ease, clamp01(t / 0.9));
    const hinge = applyEasing(ease, clamp01(slideProgress / 0.4));

    overlays.push({
      kind: 'anchor_line',
      x: lineX,
      y: lineY,
      w: lineW,
      thickness: Math.max(5, minDim * 0.008),
      progress: lineSweep,
      color: accent,
    });

    const cardW = isPortrait ? width * 0.78 : width * 0.54;
    const cardH = isPortrait ? height * 0.44 : height * 0.52;
    cards.push({
      photoIndex: activeSlideIndex,
      x: width * 0.5,
      y: lineY - cardH * 0.5 - minDim * 0.02,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.03 + slideProgress * 0.06,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipRectNorm: { x: 0, y: 1 - hinge, w: 1, h: hinge },
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return {
      cards,
      overlays,
      textZoneOverride: {
        x: width * 0.5,
        y: lineY + minDim * 0.07,
        maxWidth: width * 0.84,
        align: 'center',
        scaleMul: 0.9,
      },
    };
  }

  if (archetype === 'poster_stack') {
    // B15: 3-row giant outline/solid typography sandwiching the photo card between background and foreground text!
    const titleStr = (resolvedTexts.headline || template.name).toUpperCase();
    const fontPx = Math.round(minDim * (isPortrait ? 0.115 : 0.1));
    const driftX = Math.sin(t * 1.1) * (width * 0.04);

    overlays.push({
      kind: 'poster_typo_layer',
      layer: 'back',
      fontSizePx: fontPx,
      color: textColor,
      accentColor: accent,
      rows: [
        { text: titleStr, y: height * 0.24, offsetX: -driftX, outline: true, opacity: 0.35 * introAlpha },
        { text: titleStr, y: height * 0.42, offsetX: driftX, outline: false, opacity: 0.24 * introAlpha },
        { text: titleStr, y: height * 0.6, offsetX: -driftX * 0.8, outline: true, opacity: 0.35 * introAlpha },
      ],
    });

    const cardW = isPortrait ? width * 0.62 : width * 0.36;
    const cardH = isPortrait ? height * 0.44 : height * 0.56;
    const slideIn = applyEasing('spring', clamp01(slideProgress / 0.35));

    cards.push({
      photoIndex: activeSlideIndex,
      x: width * 0.5,
      y: lerp(height * 0.56, height * 0.44, slideIn),
      width: cardW,
      height: cardH,
      rotationDeg: activeSlideIndex % 2 === 0 ? -2.5 : 2.5,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 20,
      innerZoom: 1.05,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    overlays.push({
      kind: 'poster_typo_layer',
      layer: 'front',
      fontSizePx: Math.round(fontPx * 0.82),
      color: textColor,
      accentColor: accent,
      rows: [
        { text: titleStr, y: height * 0.66, offsetX: driftX * 0.6, outline: false, opacity: 0.92 * introAlpha * outroFade },
      ],
    });

    return {
      cards,
      overlays,
      suppressDefaultGraphics: true,
      posterHeadlineOverride: { hideDefaultHeadline: true },
      textZoneOverride: {
        x: width * 0.5,
        y: height * 0.78,
        maxWidth: width * 0.86,
        align: 'center',
        scaleMul: 0.9,
      },
    };
  }

  // B01 Kinetic Title (Refined 2-act flagship Motion Graphics)
  // Act 1 (0..1.35s): Full-stage kinetic typography -> Act 2: Two-stage color-block wipe into photo showcase
  const act1End = 1.35;
  const act2T = Math.max(0, t - act1End);
  const act2Dur = Math.max(2, durationSec - act1End);
  const act2SlideDur = act2Dur / safeCount;
  const act2Raw = act2T / act2SlideDur;
  const act2Idx = Math.min(safeCount - 1, Math.floor(act2Raw));
  const act2Prog = clamp01(act2Raw - act2Idx);

  if (t >= act1End * 0.75) {
    const enterPhoto = applyEasing(ease, windowProgress(t, act1End * 0.75, 0.7));
    const frameW = isPortrait ? width * 0.84 : isSquare ? width * 0.78 : width * 0.52;
    const frameH = isPortrait ? height * 0.46 : isSquare ? height * 0.48 : height * 0.66;
    const centerX = isPortrait || isSquare ? width * 0.5 : width * 0.68;
    const centerY = isPortrait || isSquare ? height * 0.42 : height * 0.5;
    const transP = act2Idx < safeCount - 1 ? applyEasing(ease, clamp01((act2Prog - 0.68) / 0.32)) : 0;

    cards.push({
      photoIndex: act2Idx,
      x: centerX - transP * (width * 0.08),
      y: centerY,
      width: frameW,
      height: frameH,
      rotationDeg: 0,
      scale: lerp(0.95, 1, enterPhoto),
      opacity: (1 - transP * 0.65) * enterPhoto * outroFade,
      zIndex: 10,
      innerZoom: 1.02 + act2Prog * 0.1,
      innerPanX: (act2Prog - 0.5) * 0.04,
      innerPanY: 0,
      clipProgress: enterPhoto,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    if (transP > 0.01 && act2Idx < safeCount - 1) {
      const nextP = Math.min(safeCount - 1, act2Idx + 1);
      cards.push({
        photoIndex: nextP,
        x: lerp(centerX + width * 0.1, centerX, transP),
        y: centerY,
        width: frameW,
        height: frameH,
        rotationDeg: 0,
        scale: lerp(1.06, 1, transP),
        opacity: transP * outroFade,
        zIndex: 20,
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: transP,
        tilt3DX: 0,
        tilt3DY: 0,
      });

      // Lead color wipe bar
      overlays.push({
        kind: 'color_wipe_bar',
        x: centerX - frameW * 0.5 + frameW * transP - minDim * 0.02,
        y: centerY - frameH * 0.5,
        w: minDim * 0.025,
        h: frameH,
        color: accent,
        opacity: Math.sin(transP * Math.PI) * 0.9,
      });
    }
  } else {
    // Act 1 sweeping kinetic line
    overlays.push({
      kind: 'anchor_line',
      x: width * 0.12,
      y: height * 0.52,
      w: width * 0.76,
      thickness: Math.max(4, minDim * 0.006),
      progress: applyEasing(ease, clamp01(t / 0.8)),
      color: accent,
    });
  }

  return {
    cards,
    overlays,
    textZoneOverride: t < act1End
      ? {
          x: width * 0.5,
          y: height * 0.38,
          maxWidth: width * 0.84,
          align: 'center',
          scaleMul: 1.15,
        }
      : undefined,
  };
}
