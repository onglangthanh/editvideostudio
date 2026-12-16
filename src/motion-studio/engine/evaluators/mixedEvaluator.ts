import { MotionTemplateDefinition } from '../../types';
import { applyEasing, clamp01, lerp, smoothstep } from '../motionEasing';
import { EvaluatedPhotoCard, SceneOverlayElement } from '../motionSceneTypes';
import { MotionGraphicsPatch } from './motionGraphicsEvaluator';

export interface MixedEvaluationPatch extends MotionGraphicsPatch {
  hideLogo?: boolean;
  centerOutroLogo?: { scale: number; opacity: number };
}

export function evaluateMixedGroup(
  template: MotionTemplateDefinition,
  resolvedTexts: Record<string, string>,
  safeCount: number,
  t: number,
  durationSec: number,
  width: number,
  height: number
): MixedEvaluationPatch {
  const archetype = template.sceneConfig.archetype;
  const ease = template.sceneConfig.motion.easing;
  const bg = template.sceneConfig.background;
  const accent = bg.accentColor;
  const textColor = bg.textColor;
  const isPortrait = height > width;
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

  if (archetype === 'magazine_feature') {
    // D02: 3 distinct magazine acts: Full-bleed Cover -> 2-column Editorial Spread -> Back Cover Grid
    const act1End = durationSec * 0.23;
    const act2End = durationSec * 0.82;

    if (t < act1End) {
      const p = applyEasing(ease, clamp01(t / 0.8));
      cards.push({
        photoIndex: 0,
        x: width * 0.5,
        y: height * 0.5,
        width: width * 0.94,
        height: height * 0.94,
        rotationDeg: 0,
        scale: lerp(1.08, 1.0, p),
        opacity: introAlpha,
        zIndex: 10,
        innerZoom: 1.04 + (t / act1End) * 0.06,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        overlayLabel: 'COVER ISSUE',
        tilt3DX: 0,
        tilt3DY: 0,
      });
      return {
        cards,
        overlays,
        textZoneOverride: {
          x: width * 0.5,
          y: height * 0.16,
          maxWidth: width * 0.84,
          align: 'center',
          scaleMul: 1.12,
        },
      };
    }

    if (t < act2End) {
      const spreadT = (t - act1End) / Math.max(1, act2End - act1End);
      const idx = Math.min(safeCount - 1, Math.floor(spreadT * Math.max(1, safeCount - 1)) + 1);
      const next = (idx + 1) % safeCount;
      const enter = applyEasing(ease, clamp01((t - act1End) / 0.55));
      overlays.push({
        kind: 'number_counter',
        x: width * 0.07,
        y: height * 0.06,
        text: `ARTICLE · P.${String(idx + 1).padStart(2, '0')}`,
        fontSizePx: Math.round(minDim * 0.055),
        color: accent,
        opacity: enter,
      });

      cards.push({
        photoIndex: idx,
        x: width * (isPortrait ? 0.37 : 0.34),
        y: height * (isPortrait ? 0.42 : 0.5),
        width: width * (isPortrait ? 0.54 : 0.44),
        height: height * (isPortrait ? 0.46 : 0.62),
        rotationDeg: 0,
        scale: 1,
        opacity: enter,
        zIndex: 10,
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: enter,
        tilt3DX: 0,
        tilt3DY: 0,
      });

      cards.push({
        photoIndex: next,
        x: width * (isPortrait ? 0.77 : 0.74),
        y: height * (isPortrait ? 0.34 : 0.35),
        width: width * (isPortrait ? 0.28 : 0.24),
        height: height * (isPortrait ? 0.24 : 0.3),
        rotationDeg: 0,
        scale: 1,
        opacity: enter,
        zIndex: 15,
        innerZoom: 1.08,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });

      return {
        cards,
        overlays,
        textZoneOverride: isPortrait
          ? { x: width * 0.07, y: height * 0.73, maxWidth: width * 0.86, align: 'left', scaleMul: 0.9 }
          : { x: width * 0.61, y: height * 0.58, maxWidth: width * 0.32, align: 'left', scaleMul: 0.82 },
      };
    }

    // Act 3: Back cover contact sheet grid
    const count = Math.min(safeCount, 4);
    const cellW = width * 0.4;
    const cellH = height * 0.22;
    for (let i = 0; i < count; i += 1) {
      const col = i % 2;
      const row = Math.floor(i / 2);
      cards.push({
        photoIndex: i,
        x: width * (col === 0 ? 0.28 : 0.72),
        y: height * (row === 0 ? 0.26 : 0.52),
        width: cellW,
        height: cellH,
        rotationDeg: 0,
        scale: 1,
        opacity: 0.88 * outroFade,
        zIndex: 10 + i,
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

  if (archetype === 'before_after_split') {
    // D03: Live overlapping Before/After comparison slider with sweeping circular handle & badges
    const pairs = Math.max(1, Math.floor(safeCount / 2));
    const pairDur = durationSec / pairs;
    const rawPair = t / pairDur;
    const pairIdx = Math.min(pairs - 1, Math.floor(rawPair));
    const pProg = clamp01(rawPair - pairIdx);

    const beforeIdx = (pairIdx * 2) % safeCount;
    const afterIdx = (pairIdx * 2 + 1) % safeCount;

    // Sweep slider from 0.86 -> 0.14 -> settle at 0.5
    let splitNorm = 0.86;
    if (pProg < 0.2) {
      splitNorm = 0.86;
    } else if (pProg < 0.68) {
      splitNorm = lerp(0.86, 0.14, applyEasing('easeInOutCubic', (pProg - 0.2) / 0.48));
    } else {
      splitNorm = lerp(0.14, 0.48, applyEasing('easeOutExpo', (pProg - 0.68) / 0.32));
    }

    const boxW = isPortrait ? width * 0.88 : width * 0.76;
    const boxH = isPortrait ? height * 0.52 : height * 0.62;
    const cx = width * 0.5;
    const cy = height * (isPortrait ? 0.41 : 0.44);

    // Before photo on LEFT of slider
    cards.push({
      photoIndex: beforeIdx,
      x: cx,
      y: cy,
      width: boxW,
      height: boxH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 10,
      innerZoom: 1.02,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipRectNorm: { x: 0, y: 0, w: splitNorm, h: 1 },
      tilt3DX: 0,
      tilt3DY: 0,
    });

    // After photo on RIGHT of slider
    cards.push({
      photoIndex: afterIdx,
      x: cx,
      y: cy,
      width: boxW,
      height: boxH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 11,
      innerZoom: 1.02,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipRectNorm: { x: splitNorm, y: 0, w: 1 - splitNorm, h: 1 },
      tilt3DX: 0,
      tilt3DY: 0,
    });

    overlays.push({
      kind: 'before_after_slider',
      box: { x: cx - boxW * 0.5, y: cy - boxH * 0.5, w: boxW, h: boxH },
      splitNorm,
      accentColor: accent,
      textColor,
      leftLabel: 'TRƯỚC',
      rightLabel: 'SAU',
    });

    return {
      cards,
      overlays,
      suppressDefaultGraphics: true,
    };
  }

  if (archetype === 'hero_3d_detail') {
    // D04: Hybrid 3D Orbit Hero (0..5.0s) -> Sharp 2D Detail Cards (5.0s..dur)
    const switchSec = Math.min(5.0, durationSec * 0.38);
    if (t < switchSec) {
      // During 3D Orbit phase, WebGL renders the 3D scene; 2D only draws crisp header
      return {
        cards,
        overlays,
        textZoneOverride: {
          x: width * 0.5,
          y: height * 0.8,
          maxWidth: width * 0.84,
          align: 'center',
        },
      };
    }

    // Act 2: Crisp 2D Detail Cards
    const act2T = t - switchSec;
    const act2Dur = Math.max(2, durationSec - switchSec);
    const sDur = act2Dur / safeCount;
    const raw = act2T / sDur;
    const idx = Math.min(safeCount - 1, Math.floor(raw));
    const prog = clamp01(raw - idx);
    const cardW = isPortrait ? width * 0.8 : width * 0.48;
    const cardH = isPortrait ? height * 0.46 : height * 0.62;
    const enter = applyEasing(ease, clamp01(prog / 0.35));

    cards.push({
      photoIndex: idx,
      x: isPortrait ? width * 0.5 : width * 0.66,
      y: isPortrait ? height * 0.42 : height * 0.5,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: lerp(0.9, 1, enter),
      opacity: enter * outroFade,
      zIndex: 15,
      innerZoom: 1.05 + prog * 0.08,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: enter,
      overlayLabel: `CHI TIẾT ${String(idx + 1).padStart(2, '0')}`,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return { cards, overlays };
  }

  if (archetype === 'tri_panel_arch') {
    // D05: 3 parallel columns/strips counter-sliding out of phase (down, up, down) then merging at finale
    const gap = minDim * 0.022;
    const totalW = isPortrait ? width * 0.9 : width * 0.88;
    const panelW = (totalW - gap * 2) / 3;
    const panelH = isPortrait ? height * 0.5 : height * 0.6;
    const startX = (width - totalW) * 0.5 + panelW * 0.5;
    const mergeP = t > durationSec - 1.5 ? smoothstep(durationSec - 1.5, durationSec, t) : 0;

    for (let p = 0; p < 3; p += 1) {
      const localDelay = p * 0.22;
      const enter = applyEasing(ease, clamp01((t - localDelay) / 0.75));
      const dir = p === 1 ? -1 : 1;
      const slideShift = Math.sin(slideProgress * Math.PI * 2 + p * 0.8) * (height * 0.025) * dir;
      const baseX = startX + p * (panelW + gap);
      const x = lerp(baseX, width * 0.5 + (p - 1) * panelW, mergeP);

      cards.push({
        photoIndex: (activeSlideIndex + p) % safeCount,
        x,
        y: lerp(height * (dir > 0 ? 0.25 : 0.75), height * 0.44, enter) + slideShift,
        width: panelW,
        height: panelH,
        rotationDeg: 0,
        scale: 1,
        opacity: enter * outroFade,
        zIndex: 10 + p,
        innerZoom: 1.05,
        innerPanX: 0,
        innerPanY: dir * 0.04 * Math.sin(norm * Math.PI * 2),
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }
    return { cards, overlays };
  }

  if (archetype === 'bento_board') {
    // D06: 4-cell Bento Board where text+CTA live INSIDE cell #4 and main hero photo swaps sides mid-video!
    const pad = width * 0.06;
    const gap = minDim * 0.022;
    const boardW = width - pad * 2;
    const boardH = isPortrait ? height * 0.78 : height * 0.78;
    const topY = height * 0.11;
    const swapT = applyEasing('easeInOutCubic', smoothstep(durationSec * 0.45, durationSec * 0.58, t));

    const leftBigW = boardW * 0.56;
    const rightSmallW = boardW - leftBigW - gap;
    const smallH = (boardH - gap) * 0.5;

    // Swap hero side left <-> right
    const heroX = lerp(pad + leftBigW * 0.5, pad + rightSmallW + gap + leftBigW * 0.5, swapT);
    const sideX = lerp(pad + leftBigW + gap + rightSmallW * 0.5, pad + rightSmallW * 0.5, swapT);

    const photoSlots = [
      { x: heroX, y: topY + boardH * 0.5, w: leftBigW, h: boardH },
      { x: sideX, y: topY + smallH * 0.5, w: rightSmallW, h: smallH },
    ];

    photoSlots.forEach((slot, idx) => {
      const rev = applyEasing(ease, clamp01((t - idx * 0.14) / 0.6));
      cards.push({
        photoIndex: (activeSlideIndex + idx) % safeCount,
        x: slot.x,
        y: slot.y,
        width: slot.w,
        height: slot.h,
        rotationDeg: 0,
        scale: lerp(0.92, 1, rev),
        opacity: rev * outroFade,
        zIndex: 10 + idx,
        innerZoom: 1.04 + slideProgress * 0.05,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: rev,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    });

    // Cell #3/#4 bottom side is an integrated Bento Text Cell!
    const textBoxX = sideX - rightSmallW * 0.5;
    const textBoxY = topY + smallH + gap;
    overlays.push({
      kind: 'bento_text_box',
      x: textBoxX,
      y: textBoxY,
      w: rightSmallW,
      h: smallH,
      bgColor: bg.secondaryColor,
      accentColor: accent,
      textColor,
      opacity: introAlpha * outroFade,
      radius: Math.round(template.sceneConfig.motion.cardRadius * (minDim / 1080)),
    });

    return {
      cards,
      overlays,
      skipDefaultScrim: true,
      suppressDefaultGraphics: true,
      textZoneOverride: {
        x: textBoxX + rightSmallW * 0.08,
        y: textBoxY + smallH * 0.24,
        maxWidth: rightSmallW * 0.84,
        align: 'left',
        scaleMul: isPortrait ? 0.65 : 0.72,
      },
    };
  }

  if (archetype === 'kinetic_to_orbit') {
    // D07: Act 1 (0..4.5s) Fast 2D Kinetic Flash Montage -> Act 2 (4.5s..dur) 3D Orbit Finale
    const switchSec = Math.min(4.5, durationSec * 0.36);
    if (t >= switchSec) {
      // WebGL 3D Orbit runs in Act 2
      return { cards, overlays };
    }

    // Fast 2D flash montage
    const flashDur = 0.72;
    const flashIdx = Math.floor(t / flashDur) % safeCount;
    const flashProg = (t % flashDur) / flashDur;
    const zoom = lerp(1.16, 1.0, applyEasing('easeOutExpo', clamp01(flashProg * 2)));

    cards.push({
      photoIndex: flashIdx,
      x: width * 0.5,
      y: height * 0.44,
      width: width * 0.86,
      height: height * 0.52,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha,
      zIndex: 10,
      innerZoom: zoom,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });
    return { cards, overlays };
  }

  if (archetype === 'mosaic_wipe') {
    // D08: Full-frame 3x4 mosaic grid flipping tile-by-tile along a diagonal wave between photos
    const cols = isPortrait ? 3 : 4;
    const rows = isPortrait ? 4 : 3;
    const gridW = isPortrait ? width * 0.88 : width * 0.78;
    const gridH = isPortrait ? height * 0.54 : height * 0.62;
    const startX = (width - gridW) * 0.5;
    const startY = height * 0.14;
    const cellW = gridW / cols;
    const cellH = gridH / rows;

    const flipPhase = clamp01((slideProgress - 0.52) / 0.48);

    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        const cx = startX + c * cellW + cellW * 0.5;
        const cy = startY + r * cellH + cellH * 0.5;
        const diagOrder = (r + c) / (rows + cols - 2);
        const tileP = applyEasing('easeOutBack', clamp01((flipPhase - diagOrder * 0.45) / 0.55));
        const showNext = activeSlideIndex < safeCount - 1 && tileP > 0.5;
        const flipScaleX = tileP > 0 && tileP < 1 ? Math.max(0.08, Math.abs(Math.cos(tileP * Math.PI))) : 1;

        cards.push({
          photoIndex: showNext ? nextIdx : activeSlideIndex,
          x: cx,
          y: cy,
          width: cellW - 4,
          height: cellH - 4,
          rotationDeg: 0,
          scale: flipScaleX,
          opacity: introAlpha * outroFade,
          zIndex: 10 + r * cols + c,
          innerZoom: 1.04,
          innerPanX: (c / Math.max(1, cols - 1) - 0.5) * 0.6,
          innerPanY: (r / Math.max(1, rows - 1) - 0.5) * 0.6,
          clipProgress: 1,
          tilt3DX: 0,
          tilt3DY: 0,
        });
      }
    }
    return { cards, overlays };
  }

  if (archetype === 'dual_curtain') {
    // D09: Twin theatrical curtains closing to center and splitting open between every slide
    const cardW = isPortrait ? width * 0.86 : width * 0.72;
    const cardH = isPortrait ? height * 0.52 : height * 0.64;
    cards.push({
      photoIndex: activeSlideIndex,
      x: width * 0.5,
      y: height * 0.45,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: outroFade,
      zIndex: 10,
      innerZoom: 1.03 + slideProgress * 0.06,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    // Curtain closes at start & end of each slide
    let openness = 1;
    if (slideProgress < 0.22) {
      openness = applyEasing(ease, slideProgress / 0.22);
    } else if (slideProgress > 0.82) {
      openness = applyEasing(ease, (1 - slideProgress) / 0.18);
    }

    overlays.push({
      kind: 'curtain_panels',
      openness,
      orientation: isPortrait ? 'vertical' : 'horizontal',
      color: bg.secondaryColor,
      accentColor: accent,
    });

    return { cards, overlays };
  }

  if (archetype === 'timeline_milestone') {
    // D10: Illuminated milestone timeline axis with active card expanding and prior thumbnails trailing
    const horizontal = !isPortrait;
    const x1 = horizontal ? width * 0.1 : width * 0.14;
    const y1 = horizontal ? height * 0.22 : height * 0.16;
    const x2 = horizontal ? width * 0.9 : width * 0.14;
    const y2 = horizontal ? height * 0.22 : height * 0.74;

    const nodes = Array.from({ length: safeCount }, (_, i) => ({
      pos: safeCount <= 1 ? 0.5 : i / (safeCount - 1),
      label: `0${i + 1}`,
      active: i === activeSlideIndex,
      reached: i <= activeSlideIndex,
    }));

    overlays.push({
      kind: 'timeline_axis',
      horizontal,
      x1,
      y1,
      x2,
      y2,
      nodes,
      activeProgress: safeCount <= 1 ? 1 : rawSlide / (safeCount - 1),
      accentColor: accent,
      textColor,
    });

    const cardW = isPortrait ? width * 0.66 : width * 0.44;
    const cardH = isPortrait ? height * 0.42 : height * 0.44;
    const enter = applyEasing(ease, clamp01(slideProgress / 0.35));

    cards.push({
      photoIndex: activeSlideIndex,
      x: isPortrait ? width * 0.58 : width * 0.5,
      y: isPortrait ? height * 0.45 : height * 0.52,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: lerp(0.75, 1.0, enter),
      opacity: enter * outroFade,
      zIndex: 20,
      innerZoom: 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      overlayLabel: `MỐC ${String(activeSlideIndex + 1).padStart(2, '0')}`,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return { cards, overlays };
  }

  if (archetype === 'lookbook_reel') {
    // D11: Fast TikTok/Reel cadence alternating Full-Screen Kinetic Text cards <-> Punch-zoom Photos + REC HUD
    const cycleLen = 1.65;
    const cycleIdx = Math.floor(t / cycleLen);
    const localT = (t % cycleLen) / cycleLen;
    const isTextBeat = localT < 0.32 && t < durationSec - 1.5;

    overlays.push({
      kind: 'reel_hud',
      recText: `REC · ${t.toFixed(1)}S`,
      progress: norm,
      accentColor: accent,
      textColor,
    });

    if (isTextBeat) {
      return {
        cards,
        overlays,
        solidBgOverride: accent,
        skipDefaultScrim: true,
        suppressDefaultGraphics: true,
        textZoneOverride: {
          x: width * 0.5,
          y: height * 0.42,
          maxWidth: width * 0.84,
          align: 'center',
          scaleMul: 1.25,
        },
      };
    }

    const photoBeat = cycleIdx % safeCount;
    const punch = lerp(1.18, 1.0, applyEasing('easeOutExpo', clamp01((localT - 0.32) * 3.5)));
    cards.push({
      photoIndex: photoBeat,
      x: width * 0.5,
      y: height * 0.48,
      width: width * 0.9,
      height: height * 0.72,
      rotationDeg: 0,
      scale: 1,
      opacity: outroFade,
      zIndex: 10,
      innerZoom: punch,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return { cards, overlays };
  }

  if (archetype === 'executive_pitch') {
    // D12: B2B Executive Deck with synced 3-item Highlight Pitch Panel + framed project photo
    const panelW = isPortrait ? width * 0.86 : width * 0.42;
    const panelH = isPortrait ? height * 0.24 : height * 0.42;
    const panelX = isPortrait ? width * 0.07 : width * 0.06;
    const panelY = isPortrait ? height * 0.54 : height * 0.38;

    overlays.push({
      kind: 'pitch_panel',
      x: panelX,
      y: panelY,
      w: panelW,
      h: panelH,
      items: [
        '01 · NĂNG LỰC SẢN XUẤT ĐỒNG BỘ',
        '02 · KIỂM SOÁT CHẤT LƯỢNG NGHIÊM NGẶT',
        '03 · BÀN GIAO ĐÚNG TIẾN ĐỘ CAM KẾT',
      ],
      activeIdx: activeSlideIndex % 3,
      accentColor: accent,
      textColor,
      bgColor: bg.secondaryColor,
    });

    const cardW = isPortrait ? width * 0.86 : width * 0.44;
    const cardH = isPortrait ? height * 0.38 : height * 0.62;
    const fadeIn = smoothstep(0, 0.28, slideProgress);

    cards.push({
      photoIndex: activeSlideIndex,
      x: isPortrait ? width * 0.5 : width * 0.72,
      y: isPortrait ? height * 0.3 : height * 0.48,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: fadeIn * outroFade,
      zIndex: 10,
      innerZoom: 1.03 + slideProgress * 0.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return {
      cards,
      overlays,
      textZoneOverride: isPortrait
        ? { x: width * 0.07, y: height * 0.81, maxWidth: width * 0.86, align: 'left', scaleMul: 0.84 }
        : { x: width * 0.06, y: height * 0.14, maxWidth: width * 0.42, align: 'left', scaleMul: 0.86 },
    };
  }

  if (archetype === 'corner_wipe_gallery') {
    // D13: 4-corner rotating wedge polygon wipe with diagonal glowing beam
    const cardW = isPortrait ? width * 0.86 : width * 0.62;
    const cardH = isPortrait ? height * 0.52 : height * 0.66;
    const cx = width * 0.5;
    const cy = height * 0.44;
    const cornerIdx = activeSlideIndex % 4;
    const wipeP = applyEasing(ease, clamp01(slideProgress / 0.45));

    if (activeSlideIndex > 0) {
      cards.push({
        photoIndex: activeSlideIndex - 1,
        x: cx,
        y: cy,
        width: cardW,
        height: cardH,
        rotationDeg: 0,
        scale: 1,
        opacity: outroFade,
        zIndex: 5,
        innerZoom: 1.04,
        innerPanX: 0,
        innerPanY: 0,
        clipProgress: 1,
        tilt3DX: 0,
        tilt3DY: 0,
      });
    }

    // Polygon expanding from one of 4 corners
    const k = lerp(0.05, 2.0, wipeP);
    const polyMap: Array<Array<[number, number]>> = [
      [[0, 0], [k, 0], [0, k]], // Top-Left
      [[1, 1], [1 - k, 1], [1, 1 - k]], // Bottom-Right
      [[1, 0], [1, k], [1 - k, 0]], // Top-Right
      [[0, 1], [0, 1 - k], [k, 1]], // Bottom-Left
    ];

    cards.push({
      photoIndex: activeSlideIndex,
      x: cx,
      y: cy,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha * outroFade,
      zIndex: 15,
      innerZoom: 1.03 + slideProgress * 0.05,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      clipPolyNorm: polyMap[cornerIdx],
      tilt3DX: 0,
      tilt3DY: 0,
    });

    if (wipeP > 0.05 && wipeP < 0.92) {
      const xA = cx - cardW * 0.5;
      const yA = cy - cardH * 0.5;
      overlays.push({
        kind: 'diagonal_beam',
        x1: cornerIdx === 0 || cornerIdx === 3 ? xA : xA + cardW,
        y1: cornerIdx === 0 || cornerIdx === 2 ? yA + cardH * Math.min(1, k) : yA + cardH * Math.max(0, 1 - k),
        x2: cornerIdx === 0 || cornerIdx === 2 ? xA + cardW * Math.min(1, k) : xA + cardW * Math.max(0, 1 - k),
        y2: cornerIdx === 0 || cornerIdx === 3 ? yA : yA + cardH,
        width: Math.max(3, minDim * 0.006),
        color: accent,
        opacity: Math.sin(wipeP * Math.PI),
      });
    }

    return { cards, overlays };
  }

  if (archetype === 'perspective_split_3d') {
    // D14: Pure crisp 2D left/bottom typography zone; WebGL draws 3D tilted deck STRICTLY in right/top split half
    return {
      cards,
      overlays,
      textZoneOverride: isPortrait
        ? { x: width * 0.08, y: height * 0.65, maxWidth: width * 0.84, align: 'left' }
        : { x: width * 0.07, y: height * 0.32, maxWidth: width * 0.38, align: 'left' },
    };
  }

  if (archetype === 'brand_finale') {
    // D15: Calm Act 1 -> Fast 3-card Montage Act 2 -> Center Brand Logo Lockup Outro Act 3
    const finaleStart = durationSec * 0.72;
    if (t >= finaleStart) {
      const p = applyEasing(ease, clamp01((t - finaleStart) / 0.9));
      // Dim mosaic backdrop
      const cols = 3;
      for (let i = 0; i < Math.min(safeCount, 6); i += 1) {
        const col = i % cols;
        const row = Math.floor(i / cols);
        cards.push({
          photoIndex: i,
          x: width * (0.2 + col * 0.3),
          y: height * (0.28 + row * 0.42),
          width: width * 0.28,
          height: height * 0.36,
          rotationDeg: 0,
          scale: 1,
          opacity: 0.24 * p,
          zIndex: 5,
          innerZoom: 1.04,
          innerPanX: 0,
          innerPanY: 0,
          clipProgress: 1,
          tilt3DX: 0,
          tilt3DY: 0,
        });
      }

      overlays.push({
        kind: 'finale_lockup',
        progress: p,
        headline: resolvedTexts.headline || template.name,
        subtitle: resolvedTexts.subtitle || '',
        cta: resolvedTexts.cta || 'LIÊN HỆ NGAY',
        bgColor: bg.primaryColor,
        accentColor: accent,
        textColor,
      });

      return {
        cards,
        overlays,
        skipDefaultScrim: true,
        posterHeadlineOverride: { hideDefaultHeadline: true },
        centerOutroLogo: { scale: lerp(0.8, 1.15, p), opacity: p },
      };
    }

    // Act 1 & 2 before finale
    const cardW = isPortrait ? width * 0.82 : width * 0.56;
    const cardH = isPortrait ? height * 0.5 : height * 0.64;
    const fastPhase = t > durationSec * 0.3;
    const localIdx = fastPhase ? Math.floor((t - durationSec * 0.3) / 0.85) % safeCount : 0;
    cards.push({
      photoIndex: localIdx,
      x: width * 0.5,
      y: height * 0.44,
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: 1,
      opacity: introAlpha,
      zIndex: 10,
      innerZoom: fastPhase ? 1.1 : 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: 1,
      tilt3DX: 0,
      tilt3DY: 0,
    });

    return { cards, overlays };
  }

  // D01 Split Showcase (Refined flagship architectural split)
  const cardW = isPortrait ? width * 0.84 : width * 0.45;
  const cardH = isPortrait ? height * 0.45 : height * 0.72;
  const targetX = isPortrait ? width * 0.5 : width * 0.71;
  const targetY = isPortrait ? height * 0.34 : height * 0.5;
  const enterP = applyEasing(ease, clamp01(t / 0.7));
  const transRatio = clamp01((slideProgress - 0.72) / 0.28);
  const transP = applyEasing(ease, transRatio);

  cards.push({
    photoIndex: activeSlideIndex,
    x: targetX - transP * (isPortrait ? width * 0.14 : 0),
    y: lerp(targetY + height * 0.08, targetY, enterP),
    width: cardW,
    height: cardH,
    rotationDeg: 0,
    scale: lerp(0.94, 1 - transP * 0.04, enterP),
    opacity: (1 - transP * 0.7) * introAlpha * outroFade,
    zIndex: 15,
    innerZoom: 1.03 + slideProgress * 0.08,
    innerPanX: (slideProgress - 0.5) * 0.04,
    innerPanY: 0,
    clipProgress: enterP,
    tilt3DX: 0,
    tilt3DY: 0,
  });

  if (activeSlideIndex < safeCount - 1 && transP > 0.01) {
    cards.push({
      photoIndex: nextIdx,
      x: targetX + (1 - transP) * (isPortrait ? width * 0.18 : 0),
      y: targetY + (1 - transP) * (isPortrait ? 0 : height * 0.14),
      width: cardW,
      height: cardH,
      rotationDeg: 0,
      scale: lerp(1.05, 1, transP),
      opacity: transP * outroFade,
      zIndex: 25,
      innerZoom: 1.04,
      innerPanX: 0,
      innerPanY: 0,
      clipProgress: transP,
      tilt3DX: 0,
      tilt3DY: 0,
    });
  }

  return { cards, overlays };
}
