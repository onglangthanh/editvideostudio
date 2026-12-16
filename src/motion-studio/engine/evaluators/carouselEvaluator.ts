import { MotionTemplateDefinition } from '../../types';
import { applyEasing, clamp01, lerp, smoothstep, windowProgress } from '../motionEasing';
import { EvaluatedMotionScene, EvaluatedPhotoCard, SceneOverlayElement } from '../motionSceneTypes';

export interface GroupEvaluationPatch {
  cards: EvaluatedPhotoCard[];
  overlays: SceneOverlayElement[];
  suppressDefaultGraphics?: boolean;
  skipDefaultScrim?: boolean;
  textZoneOverride?: {
    x: number;
    y: number;
    maxWidth: number;
    align: 'left' | 'center' | 'right';
    scaleMul?: number;
  };
}

export function evaluateCarouselGroup(
  template: MotionTemplateDefinition,
  safeCount: number,
  t: number,
  durationSec: number,
  width: number,
  height: number
): GroupEvaluationPatch {
  const archetype = template.sceneConfig.archetype;
  const ease = template.sceneConfig.motion.easing;
  const accent = template.sceneConfig.background.accentColor;
  const textColor = template.sceneConfig.background.textColor;
  const isPortrait = height > width;
  const isSquare = Math.abs(width - height) < 40;
  const minDim = Math.min(width, height);
  const norm = clamp01(t / durationSec);
  const slideDur = durationSec / safeCount;
  const rawSlide = t / slideDur;
  const activeSlideIndex = Math.min(safeCount - 1, Math.floor(rawSlide));
  const slideProgress = clamp01(rawSlide - activeSlideIndex);
  const introAlpha = smoothstep(0, 0.45, t);
  const outroFade = 1 - smoothstep(durationSec - 0.35, durationSec, t) * 0.15;

  const cards: EvaluatedPhotoCard[] = [];
  const overlays: SceneOverlayElement[] = [];

  if (archetype === 'vertical_ribbon') {
    // A02: Vertical column + synchronized numbered progress rail
    const cardW = isPortrait ? width * 0.7 : width * 0.44;
    const cardH = cardW * 0.74;
    const spacing = cardH + minDim * 0.055;
    const scrollY = rawSlide * spacing;
    const railX = isPortrait ? width * 0.07 : width * 0.56;

    for (let i = 0; i < safeCount; i += 1) {
      const baseCenterY = height * 0.45 + i * spacing - scrollY;
      const distNorm = Math.abs(baseCenterY - height * 0.45) / (height * 0.5);
      const focusScale = Math.max(0.84, 1.06 - distNorm * 0.24);
      cards.push({
        photoIndex: i,
        x: isPortrait ? width * 0.56 : width * 0.74,
        y: baseCenterY,
        width: cardW,
        height: cardH,
        rotationDeg: 0,
        scale: focusScale,
        opacity: clamp01(1.2 - distNorm) * introAlpha * outroFade,
        zIndex: Math.round(100 - distNorm * 50),
        innerZoom: 1.04 + (1 - Math.min(1, distNorm)) * 0.06,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    overlays.push({
      kind: 'vertical_rail',
      x: railX,
      y: height * 0.16,
      h: height * 0.56,
      current: activeSlideIndex + 1,
      total: safeCount,
      progress: norm,
      accentColor: accent,
      textColor,
    });

    return {
      cards,
      overlays,
      textZoneOverride: isPortrait
        ? undefined
        : {
            x: width * 0.06,
            y: height * 0.36,
            maxWidth: width * 0.38,
            align: 'left',
          },
    };
  }

  if (archetype === 'stacked_polaroid') {
    // A03: Polaroid photos dropping from above Z onto paper table with numbered captions
    const cardW = isPortrait ? width * 0.66 : width * 0.38;
    const cardH = isPortrait ? cardW * 1.08 : cardW * 0.88;
    const finaleZoomOut = t > durationSec - 1.3 ? lerp(1, 0.88, smoothstep(durationSec - 1.3, durationSec, t)) : 1;

    for (let i = 0; i < safeCount; i += 1) {
      const enterStart = i * slideDur * 0.88;
      const p = applyEasing('easeOutBack', windowProgress(t, enterStart, 0.72));
      if (p <= 0.01) continue;
      const angleSeed = (i % 2 === 0 ? 1 : -1) * (3 + (i % 3) * 2.6);
      const passed = i < activeSlideIndex;
      cards.push({
        photoIndex: i,
        x: width * 0.5 + (passed ? (i % 2 === 0 ? -16 : 16) : 0),
        y: lerp(height * 0.18, height * (isPortrait ? 0.43 : 0.45), p),
        width: cardW,
        height: cardH,
        rotationDeg: lerp(angleSeed * 2.1, angleSeed, p),
        scale: lerp(1.36, passed ? 0.94 : 1.0, p) * finaleZoomOut,
        opacity: clamp01(p * 1.4) * outroFade,
        zIndex: i + 1,
        innerZoom: 1.03,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        overlayMode: 'polaroid_numbered',
        overlayLabel: `#${String(i + 1).padStart(2, '0')}`,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'coverflow_deck') {
    // A04: 2.5D Trapezoidal wing-fold Coverflow + floor mirror reflection
    const cardW = isPortrait ? width * 0.56 : width * 0.34;
    const cardH = isPortrait ? height * 0.36 : height * 0.44;
    const spacing = cardW * 0.64;
    const effectiveIndex = activeSlideIndex + applyEasing('easeInOutCubic', slideProgress > 0.68 ? (slideProgress - 0.68) / 0.32 : 0);

    for (let i = 0; i < safeCount; i += 1) {
      let rel = i - effectiveIndex;
      if (rel < -safeCount / 2) rel += safeCount;
      if (rel > safeCount / 2) rel -= safeCount;
      const absRel = Math.abs(rel);
      if (absRel > 2.6) continue;

      const centerFocus = clamp01(1 - absRel);
      const wingT = clamp01(absRel);
      const skewLeft = rel < 0 ? lerp(1, 0.72, wingT) : lerp(1, 0.96, wingT);
      const skewRight = rel > 0 ? lerp(1, 0.72, wingT) : lerp(1, 0.96, wingT);

      cards.push({
        photoIndex: i,
        x: width * 0.5 + rel * spacing,
        y: height * (isPortrait ? 0.39 : 0.41),
        width: cardW * lerp(0.76, 1, centerFocus),
        height: cardH,
        rotationDeg: 0,
        scale: lerp(0.86, 1.06, centerFocus),
        opacity: clamp01(1.15 - absRel * 0.42) * introAlpha * outroFade,
        zIndex: Math.round(100 - absRel * 25),
        innerZoom: 1.02 + centerFocus * 0.05,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        perspectiveSkew: {
          heightRatioLeft: skewLeft,
          heightRatioRight: skewRight,
          brightness: lerp(0.55, 1.0, centerFocus),
        },
        reflectionAlpha: 0.28 * centerFocus + 0.1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'dual_marquee') {
    // A05: Two counter-scrolling strips sandwiching the middle headline ticker + end hero zoom
    const cardW = isPortrait ? width * 0.48 : width * 0.26;
    const cardH = isPortrait ? height * 0.23 : height * 0.26;
    const spacingX = cardW + minDim * 0.035;
    const splitOpen = applyEasing(ease, clamp01(t / 0.85));
    const topY = lerp(height * 0.48, height * 0.25, splitOpen);
    const botY = lerp(height * 0.52, height * 0.75, splitOpen);

    for (let r = 0; r < 2; r += 1) {
      const dir = r === 0 ? 1 : -1;
      const rowY = r === 0 ? topY : botY;
      for (let i = 0; i < safeCount; i += 1) {
        const totalW = safeCount * spacingX;
        const rawX = ((i * spacingX + dir * t * spacingX * 0.72) % totalW + totalW) % totalW - spacingX * 0.5;
        cards.push({
          photoIndex: (i + r * 2) % safeCount,
          x: rawX + width * 0.14,
          y: rowY,
          width: cardW,
          height: cardH,
          rotationDeg: 0,
          scale: 1,
          opacity: introAlpha * outroFade * 0.94,
          zIndex: r + 1,
          innerZoom: 1.04,
          innerPanX: 0,
          innerPanY: 0,
          clipProgress: 1,
          tilt3DX: 0,
          tilt3DY: 0,
        });
      }
    }

    return {
      cards,
      overlays,
      skipDefaultScrim: true,
      textZoneOverride: {
        x: width * 0.5,
        y: height * 0.44,
        maxWidth: width * 0.88,
        align: 'center',
        scaleMul: 0.88,
      },
    };
  }

  if (archetype === 'filmstrip_drift') {
    // A06: Real 35mm perforated filmstrip with frame stops + warm light-leak flash
    const cardW = isPortrait ? width * 0.76 : width * 0.52;
    const cardH = cardW * 0.66;
    const spacing = cardW + minDim * 0.04;
    const stepHold = Math.floor(rawSlide) + applyEasing('easeInOutCubic', Math.max(0, (slideProgress - 0.55) / 0.45));
    const offsetX = stepHold * spacing;

    for (let i = 0; i < safeCount; i += 1) {
      const x = width * 0.5 + i * spacing - offsetX;
      if (x < -cardW || x > width + cardW) continue;
      cards.push({
        photoIndex: i,
        x,
        y: height * 0.44,
        width: cardW,
        height: cardH,
        rotationDeg: 0,
        scale: 1,
        opacity: introAlpha * outroFade,
        zIndex: 10,
        innerZoom: 1.03 + 0.04 * slideProgress,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        overlayMode: 'film35mm',
        overlayLabel: `FRAME ${String(i + 1).padStart(2, '0')}A  ·  35MM`,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    // Light leak flash right around cut
    if (slideProgress > 0.74 && slideProgress < 0.96 && activeSlideIndex < safeCount - 1) {
      const flash = Math.sin(((slideProgress - 0.74) / 0.22) * Math.PI);
      overlays.push({
        kind: 'color_wipe_bar',
        x: width * 0.42,
        y: 0,
        w: width * 0.16,
        h: height,
        color: '#FF9E44',
        opacity: 0.35 * flash,
      });
    }

    return { cards, overlays };
  }

  if (archetype === 'cascade_deck') {
    // A07: Diagonal 35° staircase from top-left to bottom-right, cards spring in from bottom-right
    const cardW = isPortrait ? width * 0.56 : width * 0.34;
    const cardH = isPortrait ? cardW * 1.15 : cardW * 0.85;
    for (let i = 0; i < safeCount; i += 1) {
      const enterStart = i * slideDur * 0.86;
      const p = applyEasing('spring', windowProgress(t, enterStart, 0.75));
      if (p <= 0.01) continue;
      const rel = i - activeSlideIndex;
      const stepOffset = rel * minDim * 0.07;
      const targetX = width * (isPortrait ? 0.48 : 0.46) + stepOffset;
      const targetY = height * 0.44 + stepOffset * 0.85;
      cards.push({
        photoIndex: i,
        x: lerp(width * 1.18, targetX, p),
        y: lerp(height * 1.1, targetY, p),
        width: cardW,
        height: cardH,
        rotationDeg: lerp(8, 0, p),
        scale: rel === 0 ? 1.02 : Math.max(0.75, 1 - Math.abs(rel) * 0.1),
        opacity: (rel > 0 ? 0.35 : clamp01(1 + rel * 0.25)) * p * outroFade,
        zIndex: 50 + i,
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return {
      cards,
      overlays,
      textZoneOverride: {
        x: width * 0.92,
        y: height * 0.12,
        maxWidth: width * 0.78,
        align: 'right',
        scaleMul: 0.86,
      },
    };
  }

  if (archetype === 'radial_wheel') {
    // A08: Real 2D Ferris Wheel centered near bottom, snapping each photo upright to 12 o'clock
    const cx = width * 0.5;
    const cy = height * (isPortrait ? 0.84 : 0.92);
    const wheelR = isPortrait ? width * 0.44 : height * 0.48;
    const stepAngle = (Math.PI * 2) / safeCount;
    const snapIdx = activeSlideIndex + applyEasing('easeOutBack', Math.max(0, (slideProgress - 0.65) / 0.35));
    const baseRot = -snapIdx * stepAngle;

    overlays.push({
      kind: 'wheel_dial',
      cx,
      cy,
      radius: wheelR,
      angleOffset: baseRot,
      accentColor: accent,
      opacity: 0.55 * introAlpha,
    });

    const baseCardW = isPortrait ? width * 0.44 : width * 0.25;
    const baseCardH = baseCardW * 1.05;

    for (let i = 0; i < safeCount; i += 1) {
      const a = -Math.PI / 2 + i * stepAngle + baseRot;
      const px = cx + Math.cos(a) * wheelR;
      const py = cy + Math.sin(a) * wheelR;
      const topness = clamp01((-Math.sin(a) + 0.35) / 1.35);
      if (py > height * 0.95) continue;

      cards.push({
        photoIndex: i,
        x: px,
        y: py,
        width: baseCardW,
        height: baseCardH,
        rotationDeg: ((a + Math.PI / 2) * 180) / Math.PI * 0.35,
        scale: lerp(0.62, 1.18, topness),
        opacity: clamp01(0.28 + topness * 0.72) * introAlpha * outroFade,
        zIndex: Math.round(topness * 100),
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    return {
      cards,
      overlays,
      textZoneOverride: {
        x: width * 0.5,
        y: height * 0.77,
        maxWidth: width * 0.86,
        align: 'center',
        scaleMul: 0.9,
      },
    };
  }

  if (archetype === 'panoramic_loop') {
    // A09: Edge-to-edge seamless wide panorama strip panning continuously across viewport
    const cardW = isPortrait ? width * 0.94 : width * 0.76;
    const cardH = isPortrait ? height * 0.52 : height * 0.62;
    const panDistance = Math.max(0, (safeCount - 1) * cardW);
    const panX = applyEasing('easeInOutCubic', norm) * panDistance;
    const openScale = applyEasing(ease, clamp01(t / 1.0));

    for (let i = 0; i < safeCount; i += 1) {
      const x = width * 0.5 + i * cardW - panX;
      if (x + cardW * 0.5 < -40 || x - cardW * 0.5 > width + 40) continue;
      cards.push({
        photoIndex: i,
        x,
        y: height * 0.44,
        width: cardW - 2,
        height: cardH * openScale,
        rotationDeg: 0,
        scale: 1,
        opacity: introAlpha * outroFade,
        zIndex: 10,
        innerZoom: 1.04 + 0.04 * Math.sin(norm * Math.PI * 2 + i),
        innerPanX: (norm - 0.5) * 0.14,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'card_shuffle') {
    // A10: Fanned 3-card deck where top card slides right & tucks behind stack
    const cardW = isPortrait ? width * 0.68 : width * 0.36;
    const cardH = isPortrait ? cardW * 1.24 : cardW * 0.95;
    const swapT = applyEasing('easeInOutCubic', Math.max(0, (slideProgress - 0.52) / 0.48));
    const visibleCount = Math.min(safeCount, 4);

    for (let slot = 0; slot < visibleCount; slot += 1) {
      const photoIdx = (activeSlideIndex + slot) % safeCount;
      let x = width * 0.5 + (slot - 1) * (minDim * 0.032);
      let y = height * 0.44 + slot * (minDim * 0.015);
      let rot = (slot - 1) * 5;
      let scale = 1 - slot * 0.06;
      let z = 60 - slot * 10;

      if (slot === 0 && swapT > 0.01) {
        // Slide out right then tuck back
        const arc = Math.sin(swapT * Math.PI);
        x = width * 0.5 + arc * (width * 0.36);
        rot = arc * 16;
        scale = lerp(1.0, 0.82, swapT);
        z = swapT < 0.5 ? 70 : 12;
      } else if (slot > 0 && swapT > 0.01) {
        scale = lerp(1 - slot * 0.06, 1 - (slot - 1) * 0.06, swapT);
        rot = lerp((slot - 1) * 5, (slot - 2) * 5, swapT);
      }

      cards.push({
        photoIndex: photoIdx,
        x,
        y,
        width: cardW,
        height: cardH,
        rotationDeg: rot,
        scale,
        opacity: introAlpha * outroFade,
        zIndex: z,
        innerZoom: 1.03,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'accordion_slide') {
    // A11: Elastic parallel accordion strips expanding one strip to 60% width in place
    const stripCount = Math.min(safeCount, 6);
    const totalW = width * 0.9;
    const gap = minDim * 0.012;
    const usableW = totalW - gap * (stripCount - 1);
    const boxH = isPortrait ? height * 0.5 : height * 0.58;
    const focused = activeSlideIndex % stripCount;
    const nextFocused = (focused + 1) % stripCount;
    const morphT = applyEasing('easeInOutCubic', Math.max(0, (slideProgress - 0.68) / 0.32));

    const weights: number[] = [];
    let weightSum = 0;
    for (let i = 0; i < stripCount; i += 1) {
      const w1 = i === focused ? 4.2 : 1.0;
      const w2 = i === nextFocused ? 4.2 : 1.0;
      const w = lerp(w1, w2, morphT);
      weights.push(w);
      weightSum += w;
    }

    let cursorX = (width - totalW) * 0.5;
    for (let i = 0; i < stripCount; i += 1) {
      const sw = (weights[i] / weightSum) * usableW;
      const cx = cursorX + sw * 0.5;
      cursorX += sw + gap;
      cards.push({
        photoIndex: i,
        x: cx,
        y: height * 0.44,
        width: sw,
        height: boxH,
        rotationDeg: 0,
        scale: 1,
        opacity: introAlpha * outroFade,
        zIndex: Math.round(weights[i] * 10),
        innerZoom: 1.04 + (weights[i] > 2 ? 0.04 : 0),
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'editorial_shelf') {
    // A12: 2-tier editorial magazine shelves with sharp horizontal rules + oversized page counter
    const topY = height * 0.32;
    const botY = height * 0.58;
    overlays.push({
      kind: 'shelf_rules',
      linesY: [topY + height * 0.115, botY + height * 0.115],
      color: accent,
      opacity: 0.75 * introAlpha,
    });
    overlays.push({
      kind: 'number_counter',
      x: width * 0.07,
      y: height * 0.08,
      text: `PAGE ${String(activeSlideIndex + 1).padStart(2, '0')}`,
      fontSizePx: Math.round(minDim * 0.075),
      color: accent,
      opacity: introAlpha * outroFade,
    });

    const cardW = isPortrait ? width * 0.52 : width * 0.34;
    const cardH = height * 0.21;
    const topShift = applyEasing(ease, slideProgress);

    for (let tier = 0; tier < 2; tier += 1) {
      const idx = (activeSlideIndex + tier) % safeCount;
      const staggerX = tier === 0 ? lerp(width * 0.72, width * 0.44, topShift) : lerp(width * 0.32, width * 0.64, topShift);
      cards.push({
        photoIndex: idx,
        x: staggerX,
        y: tier === 0 ? topY : botY,
        width: cardW,
        height: cardH,
        rotationDeg: 0,
        scale: 1,
        opacity: introAlpha * outroFade,
        zIndex: 10 + tier,
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'snap_grid_rail') {
    // A13: 2x2 grid alternating with zooming a single cell full-frame over the grid
    const pad = width * 0.08;
    const gap = minDim * 0.025;
    const gridW = isPortrait ? width - pad * 2 : width * 0.64;
    const gridH = isPortrait ? height * 0.5 : height * 0.62;
    const startX = (width - gridW) * 0.5;
    const startY = height * 0.16;
    const cellW = (gridW - gap) * 0.5;
    const cellH = (gridH - gap) * 0.5;
    const batchStart = Math.floor(activeSlideIndex / 4) * 4;
    const focusCell = activeSlideIndex % 4;

    // Zoom pulse in middle of slide
    const zoomAmount = slideProgress < 0.2 ? smoothstep(0, 0.2, slideProgress) : slideProgress > 0.8 ? 1 - smoothstep(0.8, 1, slideProgress) : 1;

    for (let c = 0; c < 4; c += 1) {
      const col = c % 2;
      const row = Math.floor(c / 2);
      const baseX = startX + col * (cellW + gap) + cellW * 0.5;
      const baseY = startY + row * (cellH + gap) + cellH * 0.5;
      const isFocused = c === focusCell;
      const x = isFocused ? lerp(baseX, width * 0.5, zoomAmount) : baseX;
      const y = isFocused ? lerp(baseY, startY + gridH * 0.5, zoomAmount) : baseY;
      const w = isFocused ? lerp(cellW, gridW, zoomAmount) : cellW;
      const h = isFocused ? lerp(cellH, gridH, zoomAmount) : cellH;

      cards.push({
        photoIndex: (batchStart + c) % safeCount,
        x,
        y,
        width: w,
        height: h,
        rotationDeg: 0,
        scale: 1,
        opacity: (isFocused ? 1 : lerp(1, 0.35, zoomAmount)) * introAlpha * outroFade,
        zIndex: isFocused ? 90 : 10 + c,
        innerZoom: 1.03 + (isFocused ? 0.06 * zoomAmount : 0),
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'luxury_glide') {
    // A14: Asymmetric 3:4 main frame + synchronized PiP detail inset card sliding oppositely
    const mainW = isPortrait ? width * 0.62 : width * 0.36;
    const mainH = isPortrait ? height * 0.48 : height * 0.64;
    const nextIdx = (activeSlideIndex + 1) % safeCount;
    const drift = applyEasing('easeOutQuart', slideProgress);
    const fadeOut = slideProgress > 0.78 ? 1 - smoothstep(0.78, 1, slideProgress) : 1;

    // Main asymmetric frame
    cards.push({
      photoIndex: activeSlideIndex,
      x: width * (isPortrait ? 0.4 : 0.34),
      y: height * (isPortrait ? 0.41 : 0.46),
      width: mainW,
      height: mainH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade * fadeOut,
      zIndex: 10,
      innerZoom: 1.02 + drift * 0.06,
      innerPanX: (drift - 0.5) * 0.04,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    // Oppositely drifting Picture-in-Picture detail inset
    const pipW = mainW * 0.52;
    const pipH = pipW * 1.1;
    cards.push({
      photoIndex: nextIdx,
      x: width * (isPortrait ? 0.74 : 0.68),
      y: lerp(height * 0.56, height * 0.46, drift),
      width: pipW,
      height: pipH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 20,
      innerZoom: 1.32,
      innerPanX: -0.05,
      innerPanY: 0.04,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return {
      cards,
      overlays,
      textZoneOverride: isPortrait
        ? undefined
        : {
            x: width * 0.68,
            y: height * 0.76,
            maxWidth: width * 0.36,
            align: 'center',
            scaleMul: 0.82,
          },
    };
  }

  if (archetype === 'diagonal_conveyor') {
    // A15: 3 diagonal 28-degree lanes moving at 3 distinct depth speeds (0.6x / 1.0x / 1.4x)
    const lanes = [
      { speed: 0.6, scale: 0.68, yBase: height * 0.22, dir: 1 },
      { speed: 1.0, scale: 0.9, yBase: height * 0.46, dir: -1 },
      { speed: 1.4, scale: 1.12, yBase: height * 0.7, dir: 1 },
    ];
    const baseW = isPortrait ? width * 0.42 : width * 0.24;
    const baseH = baseW * 0.78;
    const rad = (-28 * Math.PI) / 180;

    lanes.forEach((lane, r) => {
      const cardW = baseW * lane.scale;
      const cardH = baseH * lane.scale;
      const spacing = cardW + minDim * 0.045;
      const total = safeCount * spacing;
      for (let i = 0; i < safeCount; i += 1) {
        const d = ((i * spacing + lane.dir * t * spacing * 0.85 * lane.speed) % total + total) % total - total * 0.5;
        const cx = width * 0.5 + d * Math.cos(rad);
        const cy = lane.yBase + d * Math.sin(rad);
        cards.push({
          photoIndex: (i + r * 2) % safeCount,
          x: cx,
          y: cy,
          width: cardW,
          height: cardH,
          rotationDeg: -28,
          scale: 1,
          opacity: introAlpha * outroFade * (0.72 + r * 0.14),
          zIndex: r * 10 + 1,
          innerZoom: 1.04,
          innerPanX: 0,
          innerPanY: 0,
          clipProgress: 1,
          tilt3DX: 0,
          tilt3DY: 0,
        });
      }
    });

    return {
      cards,
      overlays,
      textZoneOverride: {
        x: width * 0.5,
        y: height * 0.44,
        maxWidth: width * 0.86,
        align: 'center',
        scaleMul: 0.92,
      },
    };
  }

  // A01 Infinite Gallery (default flagship Carousel)
  const cardW = isPortrait ? width * 0.68 : isSquare ? width * 0.56 : width * 0.42;
  const cardH = isPortrait ? height * 0.48 : height * 0.56;
  const spacing = cardW * 0.94;
  const progressSlide = applyEasing('easeInOutCubic', slideProgress);
  const effectiveIndex = activeSlideIndex + (progressSlide > 0.75 ? (progressSlide - 0.75) * 4 : 0);

  for (let i = 0; i < safeCount; i += 1) {
    let rel = i - effectiveIndex;
    if (rel < -safeCount / 2) rel += safeCount;
    if (rel > safeCount / 2) rel -= safeCount;
    const absRel = Math.abs(rel);
    if (absRel > 2.4) continue;

    cards.push({
      photoIndex: i,
      x: width * 0.5 + rel * spacing,
      y: height * (isPortrait ? 0.48 : 0.49) + Math.pow(absRel, 1.4) * (minDim * 0.025),
      width: cardW,
      height: cardH,
      rotationDeg: rel * -4.5,
      scale: Math.max(0.72, 1.0 - absRel * 0.18),
      opacity: clamp01(1.15 - absRel * 0.48) * introAlpha * outroFade,
      zIndex: Math.round(100 - absRel * 25),
      innerZoom: 1.04 + (1 - Math.min(1, absRel)) * 0.06 * Math.sin(t * 1.4 + i),
      innerPanX: rel * -0.06,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: rel * 0.25,
      tilt3DY: 0,
    });
  }

  return { cards, overlays };
}
