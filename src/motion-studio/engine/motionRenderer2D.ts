import { DecodedMotionPhoto, LoadedMotionAssets, MotionDecodedBitmap } from '../motionAssetAdapter';
import { MotionGraphicPrimitive, MotionTemplateDefinition } from '../types';
import { applyEasing, clamp01, windowProgress } from './motionEasing';
import {
  CardClipShape,
  EvaluatedMotionScene,
  EvaluatedPhotoCard,
  EvaluatedTextBlock,
  SceneOverlayElement,
} from './motionSceneTypes';

export interface MotionSlotImageOverride {
  fitMode?: 'cover' | 'contain' | 'fit';
  crop?: {
    zoom: number;
    panX: number;
    panY: number;
  };
}

function getBitmapDimensions(bitmap: MotionDecodedBitmap): { width: number; height: number } {
  if ('naturalWidth' in bitmap && bitmap.naturalWidth > 0) {
    return {
      width: bitmap.naturalWidth,
      height: Math.max(1, bitmap.naturalHeight || 1),
    };
  }
  return {
    width: Math.max(1, bitmap.width || 1),
    height: Math.max(1, bitmap.height || 1),
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w * 0.5, h * 0.5));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawCardShapePath(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  shape: CardClipShape = 'rect'
): void {
  if (shape === 'circle') {
    const rad = Math.min(w, h) * 0.5;
    ctx.beginPath();
    ctx.arc(x + w * 0.5, y + h * 0.5, rad, 0, Math.PI * 2);
    ctx.closePath();
    return;
  }
  if (shape === 'pill') {
    drawRoundedRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.49);
    return;
  }
  if (shape === 'arch') {
    const archR = Math.min(w * 0.5, h * 0.48);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + archR);
    ctx.arc(x + w * 0.5, y + archR, w * 0.5, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
    return;
  }
  if (shape === 'chamfer') {
    const c = Math.min(w, h) * 0.14;
    ctx.beginPath();
    ctx.moveTo(x + c, y);
    ctx.lineTo(x + w - c, y);
    ctx.lineTo(x + w, y + c);
    ctx.lineTo(x + w, y + h - c);
    ctx.lineTo(x + w - c, y + h);
    ctx.lineTo(x + c, y + h);
    ctx.lineTo(x, y + h - c);
    ctx.lineTo(x, y + c);
    ctx.closePath();
    return;
  }
  if (shape === 'diamond') {
    ctx.beginPath();
    ctx.moveTo(x + w * 0.5, y);
    ctx.lineTo(x + w, y + h * 0.5);
    ctx.lineTo(x + w * 0.5, y + h);
    ctx.lineTo(x, y + h * 0.5);
    ctx.closePath();
    return;
  }
  drawRoundedRectPath(ctx, x, y, w, h, r);
}

function drawCardBitmapWithFit(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bitmap: MotionDecodedBitmap,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  panX = 0,
  panY = 0,
  slotOverride?: MotionSlotImageOverride
): void {
  const { width: bw, height: bh } = getBitmapDimensions(bitmap);
  const fitMode = slotOverride?.fitMode ?? 'cover';
  const userZoom = Math.max(0.5, Math.min(3.5, slotOverride?.crop?.zoom ?? 1));
  const userPanX = Math.max(-100, Math.min(100, slotOverride?.crop?.panX ?? 0)) / 100;
  const userPanY = Math.max(-100, Math.min(100, slotOverride?.crop?.panY ?? 0)) / 100;
  const effectiveZoom = Math.max(0.5, zoom * userZoom);
  const combinedPanX = Math.max(-1.5, Math.min(1.5, panX + userPanX));
  const combinedPanY = Math.max(-1.5, Math.min(1.5, panY + userPanY));

  if (fitMode === 'fit') {
    const drawW = dw * effectiveZoom;
    const drawH = dh * effectiveZoom;
    const drawX = dx + (dw - drawW) * 0.5 + combinedPanX * Math.max(dw * 0.35, Math.abs(drawW - dw) * 0.5);
    const drawY = dy + (dh - drawH) * 0.5 + combinedPanY * Math.max(dh * 0.35, Math.abs(drawH - dh) * 0.5);
    ctx.drawImage(bitmap, drawX, drawY, drawW, drawH);
    return;
  }

  if (fitMode === 'contain') {
    const containScale = Math.min(dw / bw, dh / bh) * effectiveZoom;
    const drawW = bw * containScale;
    const drawH = bh * containScale;
    const shiftX = combinedPanX * Math.max(dw * 0.25, Math.abs(drawW - dw) * 0.5);
    const shiftY = combinedPanY * Math.max(dh * 0.25, Math.abs(drawH - dh) * 0.5);
    ctx.drawImage(
      bitmap,
      dx + (dw - drawW) * 0.5 + shiftX,
      dy + (dh - drawH) * 0.5 + shiftY,
      drawW,
      drawH
    );
    return;
  }

  if (effectiveZoom < 1) {
    const coverScale = Math.max(dw / bw, dh / bh) * effectiveZoom;
    const drawW = bw * coverScale;
    const drawH = bh * coverScale;
    const drawX = dx + (dw - drawW) * 0.5 + combinedPanX * dw * 0.25;
    const drawY = dy + (dh - drawH) * 0.5 + combinedPanY * dh * 0.25;
    ctx.drawImage(bitmap, drawX, drawY, drawW, drawH);
    return;
  }

  const targetRatio = dw / Math.max(1, dh);
  const srcRatio = bw / bh;

  let sw = bw;
  let sh = bh;
  if (srcRatio > targetRatio) {
    sw = bh * targetRatio;
  } else {
    sh = bw / targetRatio;
  }

  sw = Math.min(bw, sw / effectiveZoom);
  sh = Math.min(bh, sh / effectiveZoom);

  const maxOffsetX = Math.max(0, (bw - sw) * 0.5);
  const maxOffsetY = Math.max(0, (bh - sh) * 0.5);
  const sx = Math.max(0, Math.min(bw - sw, (bw - sw) * 0.5 + combinedPanX * maxOffsetX));
  const sy = Math.max(0, Math.min(bh - sh, (bh - sh) * 0.5 + combinedPanY * maxOffsetY));

  ctx.drawImage(bitmap, sx, sy, sw, sh, dx, dy, dw, dh);
}

function drawCoverBitmap(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bitmap: MotionDecodedBitmap,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  zoom = 1,
  panX = 0,
  panY = 0
): void {
  drawCardBitmapWithFit(ctx, bitmap, dx, dy, dw, dh, zoom, panX, panY);
}

function drawPerspectiveBitmap(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  bitmap: MotionDecodedBitmap,
  dx: number,
  dy: number,
  dw: number,
  dh: number,
  leftScale: number,
  rightScale: number,
  zoom = 1
): void {
  const { width: bw, height: bh } = getBitmapDimensions(bitmap);
  const targetRatio = dw / Math.max(1, dh);
  const srcRatio = bw / bh;
  let sw = bw;
  let sh = bh;
  if (srcRatio > targetRatio) sw = bh * targetRatio;
  else sh = bw / targetRatio;
  sw /= Math.max(1, zoom);
  sh /= Math.max(1, zoom);
  const sxBase = (bw - sw) * 0.5;
  const syBase = (bh - sh) * 0.5;

  const slices = 18;
  const sliceSrcW = sw / slices;
  const sliceDstW = dw / slices;
  for (let i = 0; i < slices; i += 1) {
    const t = (i + 0.5) / slices;
    const hScale = leftScale + (rightScale - leftScale) * t;
    const sliceH = dh * hScale;
    const sliceY = dy + (dh - sliceH) * 0.5;
    ctx.drawImage(
      bitmap,
      sxBase + i * sliceSrcW,
      syBase,
      sliceSrcW + 0.5,
      sh,
      dx + i * sliceDstW,
      sliceY,
      sliceDstW + 0.8,
      sliceH
    );
  }
}

function drawBackground(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  template: MotionTemplateDefinition,
  scene: EvaluatedMotionScene
): void {
  const { width, height } = scene;
  const bg = template.sceneConfig.background;

  const primary = scene.solidBgOverride
    ? scene.solidBgOverride
    : scene.invertPalette
    ? bg.textColor
    : bg.primaryColor;
  const secondary = scene.solidBgOverride
    ? scene.solidBgOverride
    : scene.invertPalette
    ? bg.accentColor
    : bg.secondaryColor;
  const textCol = scene.invertPalette ? bg.primaryColor : bg.textColor;

  if (bg.style === 'solid' || scene.solidBgOverride) {
    ctx.fillStyle = primary;
    ctx.fillRect(0, 0, width, height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, width * 0.75, height);
    grad.addColorStop(0, primary);
    grad.addColorStop(1, secondary);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  if (!scene.solidBgOverride && (bg.style === 'radial_glow' || bg.style === 'studio_stage')) {
    const glow = ctx.createRadialGradient(
      width * 0.5,
      height * 0.38,
      width * 0.04,
      width * 0.5,
      height * 0.45,
      Math.max(width, height) * 0.62
    );
    glow.addColorStop(0, `${bg.accentColor}2A`);
    glow.addColorStop(0.55, `${bg.accentColor}0D`);
    glow.addColorStop(1, 'transparent');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
  }

  if (!scene.solidBgOverride && bg.style === 'studio_stage') {
    const horizonY = height * 0.72;
    const floorGrad = ctx.createLinearGradient(0, horizonY, 0, height);
    floorGrad.addColorStop(0, 'rgba(0,0,0,0)');
    floorGrad.addColorStop(0.25, `${bg.accentColor}12`);
    floorGrad.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = floorGrad;
    ctx.fillRect(0, horizonY, width, height - horizonY);
  }

  if (!scene.solidBgOverride && (bg.subtleGrid || bg.style === 'editorial_grid')) {
    ctx.save();
    ctx.strokeStyle = textCol;
    ctx.globalAlpha = 0.055;
    ctx.lineWidth = Math.max(1, Math.min(width, height) * 0.0014);
    const step = Math.round(Math.min(width, height) / 10);
    for (let x = step; x < width; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = step; y < height; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    ctx.restore();
  }

  if (
    template.group === 'mixed_presentation' &&
    (template.sceneConfig.archetype === 'split_showcase' ||
      template.sceneConfig.archetype === 'perspective_split_3d')
  ) {
    ctx.save();
    const isPortrait = height > width;
    const divP = scene.splitDividerProgress;
    ctx.fillStyle = bg.secondaryColor;
    ctx.globalAlpha = 0.76 * divP;
    if (isPortrait) {
      ctx.fillRect(0, height * 0.59, width, height * 0.41);
      ctx.fillStyle = bg.accentColor;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(0, height * 0.59, width * divP, Math.max(2, height * 0.0035));
    } else {
      ctx.fillRect(0, 0, width * 0.46, height);
      ctx.fillStyle = bg.accentColor;
      ctx.globalAlpha = 0.9;
      ctx.fillRect(width * 0.46, 0, Math.max(2, width * 0.003), height * divP);
    }
    ctx.restore();
  }
}

function drawGraphicPrimitive(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  prim: MotionGraphicPrimitive,
  template: MotionTemplateDefinition,
  scene: EvaluatedMotionScene
): void {
  const enterP = applyEasing(
    template.sceneConfig.motion.easing,
    windowProgress(scene.timeSec, prim.enterTimeSec, 0.65)
  );
  if (enterP <= 0.01) return;

  const { width, height } = scene;
  const x = (prim.xPercent / 100) * width;
  const y = (prim.yPercent / 100) * height;
  const w = (prim.widthPercent / 100) * width;
  const h = (prim.heightPercent / 100) * height;

  ctx.save();
  ctx.globalAlpha = prim.opacity * enterP;
  ctx.strokeStyle = prim.color;
  ctx.fillStyle = prim.color;

  if (prim.kind === 'line' || prim.kind === 'ribbon') {
    const lineH = Math.max(2, h);
    ctx.fillRect(x, y, w * enterP, lineH);
  } else if (prim.kind === 'corner_ticks') {
    const tick = Math.min(width, height) * 0.03 * enterP;
    ctx.lineWidth = Math.max(2, Math.min(width, height) * 0.0028);
    ctx.beginPath();
    ctx.moveTo(x, y + tick);
    ctx.lineTo(x, y);
    ctx.lineTo(x + tick, y);
    ctx.moveTo(x + w - tick, y);
    ctx.lineTo(x + w, y);
    ctx.lineTo(x + w, y + tick);
    ctx.moveTo(x, y + h - tick);
    ctx.lineTo(x, y + h);
    ctx.lineTo(x + tick, y + h);
    ctx.moveTo(x + w - tick, y + h);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x + w, y + h - tick);
    ctx.stroke();
  } else if (prim.kind === 'ring') {
    ctx.translate(x, y);
    ctx.rotate(scene.timeSec * 0.18);
    ctx.lineWidth = Math.max(1.5, Math.min(width, height) * 0.0025);
    ctx.setLineDash([12, 10]);
    ctx.beginPath();
    ctx.arc(0, 0, Math.min(w, h) * 0.5 * enterP, 0, Math.PI * 2);
    ctx.stroke();
  } else if (prim.kind === 'dot_grid') {
    const cols = 4;
    const rows = 3;
    const dotR = Math.max(2, Math.min(width, height) * 0.0038);
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        ctx.beginPath();
        ctx.arc(
          x + (c / Math.max(1, cols - 1)) * w,
          y + (r / Math.max(1, rows - 1)) * h,
          dotR,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }
  } else if (prim.kind === 'badge_bar') {
    drawRoundedRectPath(ctx, x, y, w * enterP, Math.max(4, h * 0.25), 4);
    ctx.fill();
  }

  ctx.restore();
}

function drawPhotoCard(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  card: EvaluatedPhotoCard,
  photo: DecodedMotionPhoto,
  template: MotionTemplateDefinition,
  scene: EvaluatedMotionScene,
  slotOverride?: MotionSlotImageOverride
): void {
  if (card.opacity <= 0.01 || card.width <= 1 || card.height <= 1) return;

  const { motion, background } = template.sceneConfig;
  const minDim = Math.min(scene.width, scene.height);
  const scaleFactor = minDim / 1080;
  const radius = Math.round(motion.cardRadius * scaleFactor);
  const borderW = Math.max(1, Math.round(motion.cardBorderWidth * scaleFactor));
  const shape = card.clipShape || 'rect';

  ctx.save();
  ctx.globalAlpha = clamp01(card.opacity);
  ctx.translate(card.x, card.y);
  if (Math.abs(card.rotationDeg) > 0.01) {
    ctx.rotate((card.rotationDeg * Math.PI) / 180);
  }
  ctx.scale(card.scale, card.scale);

  const halfW = card.width * 0.5;
  const halfH = card.height * 0.5;

  // Optional 2D mirror reflection (e.g. A04 Coverflow Stage)
  if (card.reflectionAlpha && card.reflectionAlpha > 0.01) {
    ctx.save();
    ctx.translate(0, card.height + Math.round(12 * scaleFactor));
    ctx.scale(1, -1);
    ctx.globalAlpha = clamp01(card.opacity * card.reflectionAlpha);
    ctx.beginPath();
    ctx.rect(-halfW, halfH * 0.35, card.width, card.height * 0.65);
    ctx.clip();
    if (card.perspectiveSkew) {
      drawPerspectiveBitmap(
        ctx,
        photo.bitmap,
        -halfW,
        -halfH,
        card.width,
        card.height,
        card.perspectiveSkew.heightRatioLeft,
        card.perspectiveSkew.heightRatioRight,
        card.innerZoom
      );
    } else {
      drawCoverBitmap(ctx, photo.bitmap, -halfW, -halfH, card.width, card.height, card.innerZoom);
    }
    const fadeGrad = ctx.createLinearGradient(0, -halfH, 0, halfH);
    fadeGrad.addColorStop(0, `${background.primaryColor}FF`);
    fadeGrad.addColorStop(0.55, `${background.primaryColor}B8`);
    fadeGrad.addColorStop(1, `${background.primaryColor}10`);
    ctx.fillStyle = fadeGrad;
    ctx.fillRect(-halfW, -halfH, card.width, card.height);
    ctx.restore();
  }

  // Drop shadow
  if (motion.cardShadow > 0.05 && !card.clipPolyNorm) {
    ctx.shadowColor = `rgba(0, 0, 0, ${0.42 * motion.cardShadow})`;
    ctx.shadowBlur = Math.round(30 * scaleFactor);
    ctx.shadowOffsetY = Math.round(14 * scaleFactor);
  }

  // Frame backing
  if (card.overlayMode === 'polaroid_numbered' || motion.frameStyle === 'polaroid') {
    const padSide = Math.round(18 * scaleFactor);
    const padBot = Math.round(58 * scaleFactor);
    ctx.fillStyle = '#FAF6EE';
    drawRoundedRectPath(
      ctx,
      -halfW - padSide,
      -halfH - padSide,
      card.width + padSide * 2,
      card.height + padSide + padBot,
      Math.max(4, radius * 0.5)
    );
    ctx.fill();
    ctx.shadowColor = 'transparent';
    if (card.overlayLabel) {
      ctx.fillStyle = '#3F3A32';
      ctx.font = `600 ${Math.max(11, Math.round(22 * scaleFactor))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(card.overlayLabel, -halfW, halfH + padBot * 0.45);
    }
  } else if (card.overlayMode === 'film35mm') {
    const sprocketH = Math.round(32 * scaleFactor);
    ctx.fillStyle = '#121214';
    ctx.fillRect(-halfW - 4, -halfH - sprocketH, card.width + 8, card.height + sprocketH * 2);
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#EAE6DF';
    const holeW = Math.round(16 * scaleFactor);
    const holeH = Math.round(14 * scaleFactor);
    const holeStep = Math.round(34 * scaleFactor);
    for (let hx = -halfW + 10; hx < halfW - holeW; hx += holeStep) {
      drawRoundedRectPath(ctx, hx, -halfH - sprocketH + 8 * scaleFactor, holeW, holeH, 3);
      ctx.fill();
      drawRoundedRectPath(ctx, hx, halfH + sprocketH - holeH - 8 * scaleFactor, holeW, holeH, 3);
      ctx.fill();
    }
    if (card.overlayLabel) {
      ctx.fillStyle = background.accentColor;
      ctx.font = `700 ${Math.max(10, Math.round(16 * scaleFactor))}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(card.overlayLabel, -halfW + 6, halfH + sprocketH * 0.5);
    }
  } else if (!card.perspectiveSkew && !card.clipPolyNorm) {
    ctx.fillStyle = background.secondaryColor;
    drawCardShapePath(ctx, -halfW, -halfH, card.width, card.height, radius, shape);
    ctx.fill();
    ctx.shadowColor = 'transparent';
  } else {
    ctx.shadowColor = 'transparent';
  }

  // Clip region
  ctx.save();
  if (card.perspectiveSkew) {
    const lH = card.height * card.perspectiveSkew.heightRatioLeft;
    const rH = card.height * card.perspectiveSkew.heightRatioRight;
    ctx.beginPath();
    ctx.moveTo(-halfW, -lH * 0.5);
    ctx.lineTo(halfW, -rH * 0.5);
    ctx.lineTo(halfW, rH * 0.5);
    ctx.lineTo(-halfW, lH * 0.5);
    ctx.closePath();
    ctx.clip();
    drawPerspectiveBitmap(
      ctx,
      photo.bitmap,
      -halfW,
      -halfH,
      card.width,
      card.height,
      card.perspectiveSkew.heightRatioLeft,
      card.perspectiveSkew.heightRatioRight,
      card.innerZoom
    );
    if (card.perspectiveSkew.brightness < 0.99) {
      ctx.fillStyle = `rgba(0,0,0,${clamp01(1 - card.perspectiveSkew.brightness)})`;
      ctx.fillRect(-halfW, -halfH, card.width, card.height);
    }
  } else {
    drawCardShapePath(ctx, -halfW, -halfH, card.width, card.height, radius, shape);
    ctx.clip();

    if (card.clipPolyNorm && card.clipPolyNorm.length >= 3) {
      ctx.beginPath();
      card.clipPolyNorm.forEach(([nx, ny], idx) => {
        const px = -halfW + nx * card.width;
        const py = -halfH + ny * card.height;
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.clip();
    } else if (card.clipRectNorm) {
      ctx.beginPath();
      ctx.rect(
        -halfW + card.clipRectNorm.x * card.width,
        -halfH + card.clipRectNorm.y * card.height,
        card.clipRectNorm.w * card.width,
        card.clipRectNorm.h * card.height
      );
      ctx.clip();
    } else if (typeof card.clipCircleNorm === 'number') {
      const maxR = Math.hypot(halfW, halfH) * 1.05;
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(0.5, maxR * clamp01(card.clipCircleNorm)), 0, Math.PI * 2);
      ctx.clip();
    } else if (card.clipProgress < 0.999) {
      ctx.beginPath();
      ctx.rect(-halfW, -halfH, card.width * clamp01(card.clipProgress), card.height);
      ctx.clip();
    }

    drawCardBitmapWithFit(
      ctx,
      photo.bitmap,
      -halfW,
      -halfH,
      card.width,
      card.height,
      card.innerZoom,
      card.innerPanX,
      card.innerPanY,
      slotOverride
    );
  }

  if (motion.frameStyle === 'glass' && !card.clipPolyNorm) {
    const sheen = ctx.createLinearGradient(-halfW, -halfH, halfW, halfH);
    sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
    sheen.addColorStop(0.35, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-halfW, -halfH, card.width, card.height);
  }
  ctx.restore();

  // Frame bezel stroke
  if (!card.clipPolyNorm && card.overlayMode !== 'film35mm') {
    if (card.perspectiveSkew) {
      const lH = card.height * card.perspectiveSkew.heightRatioLeft;
      const rH = card.height * card.perspectiveSkew.heightRatioRight;
      ctx.strokeStyle = background.accentColor;
      ctx.lineWidth = Math.max(1.5, borderW);
      ctx.beginPath();
      ctx.moveTo(-halfW, -lH * 0.5);
      ctx.lineTo(halfW, -rH * 0.5);
      ctx.lineTo(halfW, rH * 0.5);
      ctx.lineTo(-halfW, lH * 0.5);
      ctx.closePath();
      ctx.stroke();
    } else if (motion.frameStyle === 'gold_bezel') {
      ctx.strokeStyle = background.accentColor;
      ctx.lineWidth = Math.max(2, borderW * 1.35);
      drawCardShapePath(ctx, -halfW, -halfH, card.width, card.height, radius, shape);
      ctx.stroke();
    } else if (motion.frameStyle === 'glass' || motion.frameStyle === 'editorial_line') {
      ctx.strokeStyle =
        motion.frameStyle === 'editorial_line'
          ? background.accentColor
          : 'rgba(255,255,255,0.34)';
      ctx.lineWidth = borderW;
      drawCardShapePath(ctx, -halfW, -halfH, card.width, card.height, radius, shape);
      ctx.stroke();
    }
  }

  // Optional corner pill badge directly on card (e.g., TRƯỚC / SAU or #01)
  if (card.overlayLabel && card.overlayMode === 'normal') {
    const padX = Math.round(16 * scaleFactor);
    const fontSize = Math.max(11, Math.round(20 * scaleFactor));
    ctx.font = `700 ${fontSize}px "JetBrains Mono", monospace`;
    const tw = ctx.measureText(card.overlayLabel).width;
    const bw = tw + padX * 1.6;
    const bh = fontSize * 1.65;
    ctx.fillStyle = `${background.primaryColor}D9`;
    drawRoundedRectPath(ctx, -halfW + 14 * scaleFactor, -halfH + 14 * scaleFactor, bw, bh, 6);
    ctx.fill();
    ctx.strokeStyle = background.accentColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = background.accentColor;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      card.overlayLabel,
      -halfW + 14 * scaleFactor + bw * 0.5,
      -halfH + 14 * scaleFactor + bh * 0.5 + 1
    );
  }

  ctx.restore();
}

function drawOverlayElement(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  ov: SceneOverlayElement,
  scene: EvaluatedMotionScene
): void {
  const { width, height } = scene;
  const minDim = Math.min(width, height);
  const scale = minDim / 1080;

  ctx.save();
  if (ov.kind === 'swiss_grid') {
    ctx.strokeStyle = ov.color;
    ctx.globalAlpha = ov.opacity;
    ctx.lineWidth = Math.max(1.5, 2.2 * scale);
    const cw = width / ov.cols;
    const ch = height / ov.rows;
    for (let c = 1; c < ov.cols; c += 1) {
      ctx.beginPath();
      ctx.moveTo(c * cw, 0);
      ctx.lineTo(c * cw, height);
      ctx.stroke();
    }
    for (let r = 1; r < ov.rows; r += 1) {
      ctx.beginPath();
      ctx.moveTo(0, r * ch);
      ctx.lineTo(width, r * ch);
      ctx.stroke();
    }
    ctx.globalAlpha = Math.min(1, ov.opacity * 3.4);
    ctx.fillStyle = ov.accentColor;
    ctx.font = `800 ${Math.round(Math.min(cw, ch) * 0.52)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(
      ov.activeNumber,
      (ov.numberCell.col + 0.5) * cw,
      (ov.numberCell.row + 0.5) * ch
    );
  } else if (ov.kind === 'neon_rings') {
    for (let i = 0; i < 3; i += 1) {
      const p = ((ov.pulse + i * 0.33) % 1);
      const r = Math.max(8, ov.maxRadius * (0.45 + p * 0.72));
      ctx.strokeStyle = ov.color;
      ctx.globalAlpha = (1 - p) * 0.65;
      ctx.lineWidth = Math.max(2, (4 - i) * scale);
      ctx.shadowColor = ov.color;
      ctx.shadowBlur = 18 * scale;
      ctx.beginPath();
      ctx.arc(ov.cx, ov.cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (ov.kind === 'lower_third') {
    const slideX = (1 - clamp01(ov.progress)) * -width * 0.45;
    ctx.translate(slideX, 0);
    ctx.globalAlpha = clamp01(ov.progress);
    const padX = width * 0.05;
    const boxW = width - padX * 2;
    ctx.fillStyle = `${ov.bgColor}EA`;
    drawRoundedRectPath(ctx, padX, ov.y, boxW, ov.h, 10 * scale);
    ctx.fill();
    ctx.fillStyle = ov.accentColor;
    ctx.fillRect(padX, ov.y, Math.max(6, 10 * scale), ov.h);

    ctx.fillStyle = ov.accentColor;
    ctx.font = `700 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(ov.tag, padX + 26 * scale, ov.y + 14 * scale);

    ctx.fillStyle = ov.textColor;
    ctx.font = `800 ${Math.round(36 * scale)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillText(ov.title, padX + 26 * scale, ov.y + 42 * scale, boxW - 44 * scale);

    if (ov.subtitle) {
      ctx.globalAlpha *= 0.85;
      ctx.font = `500 ${Math.round(23 * scale)}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText(ov.subtitle, padX + 26 * scale, ov.y + 88 * scale, boxW - 44 * scale);
    }
  } else if (ov.kind === 'stamp_seal') {
    if (ov.opacity > 0.01) {
      ctx.globalAlpha = clamp01(ov.opacity);
      ctx.translate(ov.x, ov.y);
      ctx.rotate((ov.rotationDeg * Math.PI) / 180);
      ctx.scale(ov.scale, ov.scale);
      ctx.strokeStyle = ov.color;
      ctx.fillStyle = `${ov.color}22`;
      ctx.lineWidth = Math.max(3, 5 * scale);
      ctx.beginPath();
      ctx.arc(0, 0, ov.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.arc(0, 0, ov.radius * 0.8, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ov.color;
      ctx.font = `800 ${Math.round(ov.radius * 0.34)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(ov.label, 0, 1);
    }
  } else if (ov.kind === 'diagonal_beam') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.strokeStyle = ov.color;
    ctx.lineWidth = ov.width;
    ctx.shadowColor = ov.color;
    ctx.shadowBlur = 16 * scale;
    ctx.beginPath();
    ctx.moveTo(ov.x1, ov.y1);
    ctx.lineTo(ov.x2, ov.y2);
    ctx.stroke();
  } else if (ov.kind === 'metric_bars') {
    const rowH = ov.h / Math.max(1, ov.items.length);
    ov.items.forEach((item, idx) => {
      const ry = ov.y + idx * rowH;
      const barY = ry + rowH * 0.46;
      const barH = Math.max(10, rowH * 0.24);
      ctx.fillStyle = ov.textColor;
      ctx.font = `700 ${Math.round(23 * scale)}px "Be Vietnam Pro", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(item.label, ov.x, ry + rowH * 0.22);

      ctx.fillStyle = ov.accentColor;
      ctx.font = `800 ${Math.round(26 * scale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'right';
      ctx.fillText(item.display, ov.x + ov.w, ry + rowH * 0.22);

      ctx.fillStyle = `${ov.textColor}22`;
      drawRoundedRectPath(ctx, ov.x, barY, ov.w, barH, barH * 0.5);
      ctx.fill();

      ctx.fillStyle = ov.accentColor;
      drawRoundedRectPath(ctx, ov.x, barY, Math.max(barH, ov.w * clamp01(item.value)), barH, barH * 0.5);
      ctx.fill();
    });
  } else if (ov.kind === 'quote_marks') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.fillStyle = ov.color;
    ctx.font = `800 ${Math.round(ov.size)}px Georgia, serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    ctx.fillText('“', ov.x - ov.spread, ov.y);
    ctx.textAlign = 'left';
    ctx.fillText('”', ov.x + ov.spread, ov.y);
  } else if (ov.kind === 'cad_ruler') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.strokeStyle = ov.color;
    ctx.fillStyle = ov.color;
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    const { x, y, w, h } = ov.photoBox;
    // Dimension extension lines top & left
    const off = 22 * scale;
    ctx.beginPath();
    ctx.moveTo(x, y - off);
    ctx.lineTo(x + w, y - off);
    ctx.moveTo(x, y - off - 8 * scale);
    ctx.lineTo(x, y - off + 8 * scale);
    ctx.moveTo(x + w, y - off - 8 * scale);
    ctx.lineTo(x + w, y - off + 8 * scale);
    ctx.moveTo(x - off, y);
    ctx.lineTo(x - off, y + h);
    ctx.stroke();

    ctx.font = `600 ${Math.round(18 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText(ov.dimLabel, x + w * 0.5, y - off - 6 * scale);

    // Ruler ticks at top edge
    const tickCount = 24;
    for (let i = 0; i <= tickCount; i += 1) {
      const tx = (i / tickCount) * width;
      const th = i % 4 === 0 ? 18 * scale : 9 * scale;
      ctx.beginPath();
      ctx.moveTo(tx, 0);
      ctx.lineTo(tx, th);
      ctx.stroke();
    }

    // Laser scanline inside box
    if (ov.scanYNorm > 0 && ov.scanYNorm < 1) {
      const sy = y + ov.scanYNorm * h;
      ctx.shadowColor = ov.color;
      ctx.shadowBlur = 14 * scale;
      ctx.lineWidth = Math.max(2, 3 * scale);
      ctx.beginPath();
      ctx.moveTo(x, sy);
      ctx.lineTo(x + w, sy);
      ctx.stroke();
    }
  } else if (ov.kind === 'chapter_card') {
    const slideX = ov.progress * width * ov.slideDir;
    ctx.translate(slideX, 0);
    ctx.fillStyle = ov.bgColor;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = ov.accentColor;
    ctx.fillRect(width * 0.1, height * 0.48, width * 0.22, Math.max(3, 5 * scale));
    ctx.font = `800 ${Math.round(220 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'bottom';
    ctx.fillText(ov.numberText, width * 0.1, height * 0.46);
    ctx.fillStyle = ov.textColor;
    ctx.font = `800 ${Math.round(52 * scale)}px "Be Vietnam Pro", sans-serif`;
    ctx.textBaseline = 'top';
    ctx.fillText(ov.titleText, width * 0.1, height * 0.52, width * 0.8);
  } else if (ov.kind === 'pop_badge') {
    ctx.translate(ov.x, ov.y);
    ctx.rotate((ov.rotationDeg * Math.PI) / 180);
    ctx.scale(ov.scale, ov.scale);
    ctx.fillStyle = ov.bgColor;
    const spikes = 12;
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i += 1) {
      const r = i % 2 === 0 ? ov.radius : ov.radius * 0.78;
      const a = (i / (spikes * 2)) * Math.PI * 2;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = ov.textColor;
    ctx.font = `800 ${Math.round(ov.radius * 0.42)}px "Be Vietnam Pro", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ov.label, 0, 1);
  } else if (ov.kind === 'bauhaus_shape') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.fillStyle = ov.color;
    if (ov.shape === 'circle') {
      ctx.beginPath();
      ctx.arc(ov.x + ov.w * 0.5, ov.y + ov.h * 0.5, Math.min(ov.w, ov.h) * 0.5, 0, Math.PI * 2);
      ctx.fill();
    } else if (ov.shape === 'pill') {
      drawRoundedRectPath(ctx, ov.x, ov.y, ov.w, ov.h, Math.min(ov.w, ov.h) * 0.5);
      ctx.fill();
    } else {
      ctx.fillRect(ov.x, ov.y, ov.w, ov.h);
    }
  } else if (ov.kind === 'anchor_line') {
    ctx.fillStyle = ov.color;
    ctx.fillRect(ov.x, ov.y, ov.w * clamp01(ov.progress), ov.thickness);
  } else if (ov.kind === 'poster_typo_layer') {
    ctx.font = `800 ${Math.round(ov.fontSizePx)}px "Be Vietnam Pro", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ov.rows.forEach((row) => {
      ctx.save();
      ctx.globalAlpha = clamp01(row.opacity);
      const cx = width * 0.5 + row.offsetX;
      if (row.outline) {
        ctx.strokeStyle = ov.layer === 'front' ? ov.accentColor : ov.color;
        ctx.lineWidth = Math.max(2, 3.2 * scale);
        ctx.strokeText(row.text, cx, row.y);
      } else {
        ctx.fillStyle = ov.layer === 'front' ? ov.accentColor : ov.color;
        ctx.fillText(row.text, cx, row.y);
      }
      ctx.restore();
    });
  } else if (ov.kind === 'before_after_slider') {
    const { x, y, w, h } = ov.box;
    const handleX = x + w * clamp01(ov.splitNorm);
    // Vertical line
    ctx.fillStyle = ov.accentColor;
    ctx.fillRect(handleX - 2 * scale, y, Math.max(3, 4 * scale), h);
    // Center circular knob
    const r = 26 * scale;
    ctx.beginPath();
    ctx.arc(handleX, y + h * 0.5, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#0B0C0E';
    ctx.font = `800 ${Math.round(22 * scale)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('↔', handleX, y + h * 0.5 + 1);

    // Top badges
    const badgeH = 38 * scale;
    const badgeW = 112 * scale;
    ctx.fillStyle = 'rgba(0,0,0,0.68)';
    drawRoundedRectPath(ctx, x + 16 * scale, y + 16 * scale, badgeW, badgeH, 6);
    ctx.fill();
    drawRoundedRectPath(ctx, x + w - badgeW - 16 * scale, y + 16 * scale, badgeW, badgeH, 6);
    ctx.fill();
    ctx.fillStyle = ov.textColor;
    ctx.font = `700 ${Math.round(18 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillText(ov.leftLabel, x + 16 * scale + badgeW * 0.5, y + 16 * scale + badgeH * 0.5 + 1);
    ctx.fillStyle = ov.accentColor;
    ctx.fillText(
      ov.rightLabel,
      x + w - badgeW * 0.5 - 16 * scale,
      y + 16 * scale + badgeH * 0.5 + 1
    );
  } else if (ov.kind === 'curtain_panels') {
    const closed = 1 - clamp01(ov.openness);
    if (closed > 0.005) {
      ctx.fillStyle = ov.color;
      if (ov.orientation === 'horizontal') {
        const panelW = width * 0.5 * closed;
        ctx.fillRect(0, 0, panelW, height);
        ctx.fillRect(width - panelW, 0, panelW, height);
        ctx.fillStyle = ov.accentColor;
        ctx.fillRect(panelW - 3 * scale, 0, 3 * scale, height);
        ctx.fillRect(width - panelW, 0, 3 * scale, height);
      } else {
        const panelH = height * 0.5 * closed;
        ctx.fillRect(0, 0, width, panelH);
        ctx.fillRect(0, height - panelH, width, panelH);
        ctx.fillStyle = ov.accentColor;
        ctx.fillRect(0, panelH - 3 * scale, width, 3 * scale);
        ctx.fillRect(0, height - panelH, width, 3 * scale);
      }
    }
  } else if (ov.kind === 'timeline_axis') {
    ctx.strokeStyle = `${ov.textColor}33`;
    ctx.lineWidth = Math.max(3, 4 * scale);
    ctx.beginPath();
    ctx.moveTo(ov.x1, ov.y1);
    ctx.lineTo(ov.x2, ov.y2);
    ctx.stroke();

    const curX = ov.x1 + (ov.x2 - ov.x1) * clamp01(ov.activeProgress);
    const curY = ov.y1 + (ov.y2 - ov.y1) * clamp01(ov.activeProgress);
    ctx.strokeStyle = ov.accentColor;
    ctx.beginPath();
    ctx.moveTo(ov.x1, ov.y1);
    ctx.lineTo(curX, curY);
    ctx.stroke();

    ov.nodes.forEach((node) => {
      const nx = ov.x1 + (ov.x2 - ov.x1) * node.pos;
      const ny = ov.y1 + (ov.y2 - ov.y1) * node.pos;
      const r = node.active ? 16 * scale : 10 * scale;
      ctx.fillStyle = node.reached ? ov.accentColor : ov.textColor;
      ctx.beginPath();
      ctx.arc(nx, ny, r, 0, Math.PI * 2);
      ctx.fill();
      if (node.active) {
        ctx.strokeStyle = ov.accentColor;
        ctx.lineWidth = 2.5 * scale;
        ctx.beginPath();
        ctx.arc(nx, ny, r * 1.75, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = ov.textColor;
      ctx.font = `700 ${Math.round(18 * scale)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(node.label, nx, ny - r - 10 * scale);
    });
  } else if (ov.kind === 'pitch_panel') {
    ctx.fillStyle = `${ov.bgColor}E6`;
    drawRoundedRectPath(ctx, ov.x, ov.y, ov.w, ov.h, 14 * scale);
    ctx.fill();
    ctx.strokeStyle = `${ov.accentColor}44`;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    const stepH = ov.h / Math.max(1, ov.items.length);
    ov.items.forEach((label, idx) => {
      const iy = ov.y + idx * stepH + stepH * 0.5;
      const active = idx === ov.activeIdx;
      if (active) {
        ctx.fillStyle = `${ov.accentColor}26`;
        drawRoundedRectPath(ctx, ov.x + 12 * scale, ov.y + idx * stepH + 6 * scale, ov.w - 24 * scale, stepH - 12 * scale, 8 * scale);
        ctx.fill();
      }
      ctx.fillStyle = active ? ov.accentColor : `${ov.textColor}88`;
      ctx.font = `${active ? '800' : '500'} ${Math.round((active ? 26 : 22) * scale)}px "Be Vietnam Pro", sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${active ? '▸ ' : '• '}${label}`, ov.x + 26 * scale, iy, ov.w - 48 * scale);
    });
  } else if (ov.kind === 'finale_lockup') {
    const p = clamp01(ov.progress);
    ctx.fillStyle = ov.bgColor;
    ctx.globalAlpha = 0.86 * p;
    ctx.fillRect(0, 0, width, height);
    ctx.globalAlpha = p;
    const cardW = Math.min(width * 0.84, 720 * scale);
    const cardH = 380 * scale;
    const cx = width * 0.5;
    const cy = height * 0.54;
    ctx.fillStyle = ov.bgColor;
    drawRoundedRectPath(ctx, cx - cardW * 0.5, cy - cardH * 0.5, cardW, cardH, 24 * scale);
    ctx.fill();
    ctx.strokeStyle = ov.accentColor;
    ctx.lineWidth = 2.5 * scale;
    ctx.stroke();

    ctx.fillStyle = ov.textColor;
    ctx.font = `800 ${Math.round(48 * scale)}px "Be Vietnam Pro", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ov.headline, cx, cy - 10 * scale, cardW * 0.86);

    ctx.globalAlpha = p * 0.82;
    ctx.font = `500 ${Math.round(24 * scale)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillText(ov.subtitle, cx, cy + 52 * scale, cardW * 0.86);

    const btnW = Math.min(cardW * 0.65, 320 * scale);
    const btnH = 54 * scale;
    ctx.globalAlpha = p;
    ctx.fillStyle = ov.accentColor;
    drawRoundedRectPath(ctx, cx - btnW * 0.5, cy + 104 * scale, btnW, btnH, 14 * scale);
    ctx.fill();
    ctx.fillStyle = '#0B0C0E';
    ctx.font = `800 ${Math.round(22 * scale)}px "Be Vietnam Pro", sans-serif`;
    ctx.fillText(ov.cta, cx, cy + 104 * scale + btnH * 0.5 + 1);
  } else if (ov.kind === 'number_counter') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.fillStyle = ov.color;
    ctx.font = `800 ${Math.round(ov.fontSizePx)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillText(ov.text, ov.x, ov.y);
  } else if (ov.kind === 'reel_hud') {
    const pad = Math.round(34 * scale);
    ctx.strokeStyle = `${ov.textColor}66`;
    ctx.lineWidth = 2 * scale;
    const tLen = 28 * scale;
    ctx.beginPath();
    ctx.moveTo(pad, pad + tLen);
    ctx.lineTo(pad, pad);
    ctx.lineTo(pad + tLen, pad);
    ctx.moveTo(width - pad - tLen, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad, pad + tLen);
    ctx.stroke();

    ctx.fillStyle = '#EF4444';
    ctx.beginPath();
    ctx.arc(pad + 14 * scale, pad + 24 * scale, 7 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = ov.textColor;
    ctx.font = `700 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(ov.recText, pad + 30 * scale, pad + 24 * scale);
    ctx.fillStyle = ov.accentColor;
    ctx.fillRect(pad, height - pad, (width - pad * 2) * clamp01(ov.progress), 4 * scale);
  } else if (ov.kind === 'vertical_rail') {
    ctx.strokeStyle = `${ov.textColor}2A`;
    ctx.lineWidth = 3 * scale;
    ctx.beginPath();
    ctx.moveTo(ov.x, ov.y);
    ctx.lineTo(ov.x, ov.y + ov.h);
    ctx.stroke();
    const activeY = ov.y + ov.h * clamp01(ov.progress);
    ctx.fillStyle = ov.accentColor;
    ctx.beginPath();
    ctx.arc(ov.x, activeY, 10 * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = `700 ${Math.round(22 * scale)}px "JetBrains Mono", monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${String(ov.current).padStart(2, '0')}/${String(ov.total).padStart(2, '0')}`, ov.x + 16 * scale, activeY);
  } else if (ov.kind === 'wheel_dial') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.strokeStyle = ov.accentColor;
    ctx.lineWidth = 2 * scale;
    ctx.beginPath();
    ctx.arc(ov.cx, ov.cy, ov.radius, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 24; i += 1) {
      const a = ov.angleOffset + (i / 24) * Math.PI * 2;
      const r1 = ov.radius * 0.94;
      const r2 = i % 2 === 0 ? ov.radius * 1.04 : ov.radius * 0.99;
      ctx.beginPath();
      ctx.moveTo(ov.cx + Math.cos(a) * r1, ov.cy + Math.sin(a) * r1);
      ctx.lineTo(ov.cx + Math.cos(a) * r2, ov.cy + Math.sin(a) * r2);
      ctx.stroke();
    }
    // Top 12 o'clock pointer needle
    ctx.fillStyle = ov.accentColor;
    const py = ov.cy - ov.radius - 16 * scale;
    ctx.beginPath();
    ctx.moveTo(ov.cx, py + 20 * scale);
    ctx.lineTo(ov.cx - 12 * scale, py);
    ctx.lineTo(ov.cx + 12 * scale, py);
    ctx.closePath();
    ctx.fill();
  } else if (ov.kind === 'shelf_rules') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.fillStyle = ov.color;
    ov.linesY.forEach((ly) => {
      ctx.fillRect(width * 0.06, ly, width * 0.88, Math.max(2, 2.5 * scale));
    });
  } else if (ov.kind === 'bento_text_box') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.fillStyle = ov.bgColor;
    drawRoundedRectPath(ctx, ov.x, ov.y, ov.w, ov.h, ov.radius);
    ctx.fill();
    ctx.strokeStyle = `${ov.accentColor}88`;
    ctx.lineWidth = Math.max(1.5, 2 * scale);
    ctx.stroke();
  } else if (ov.kind === 'color_wipe_bar') {
    ctx.globalAlpha = clamp01(ov.opacity);
    ctx.fillStyle = ov.color;
    ctx.fillRect(ov.x, ov.y, ov.w, ov.h);
  }
  ctx.restore();
}

function wrapLines(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = words[0];

  for (let i = 1; i < words.length; i += 1) {
    const candidate = `${current} ${words[i]}`;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
      if (lines.length >= maxLines - 1) {
        const rest = [current, ...words.slice(i + 1)].join(' ');
        lines.push(rest);
        return lines;
      }
    }
  }
  lines.push(current);
  return lines;
}

function drawTextBlock(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  block: EvaluatedTextBlock
): void {
  if (block.opacity <= 0.01) return;

  ctx.save();
  ctx.globalAlpha = clamp01(block.opacity);
  const weight = block.field.fontWeight || '700';
  const fontFam = `"${block.field.fontFamily || 'Be Vietnam Pro'}", sans-serif`;
  ctx.font = `${weight} ${block.fontSizePx}px ${fontFam}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = block.align;

  const yPos = block.y + block.translateY;
  if (block.rotationDeg) {
    ctx.translate(block.x, yPos);
    ctx.rotate((block.rotationDeg * Math.PI) / 180);
    ctx.translate(-block.x, -yPos);
  }

  if (block.field.role === 'cta' && block.pillBackground) {
    const metrics = ctx.measureText(block.text);
    const padX = block.fontSizePx * 1.1;
    const boxW = Math.min(block.maxWidth, metrics.width + padX * 2);
    const boxH = block.fontSizePx * 1.95;
    let rectX = block.x;
    if (block.align === 'center') rectX = block.x - boxW * 0.5;
    else if (block.align === 'right') rectX = block.x - boxW;

    ctx.fillStyle = block.pillBackground;
    drawRoundedRectPath(ctx, rectX, yPos - boxH * 0.5, boxW, boxH, Math.round(boxH * 0.3));
    ctx.fill();

    ctx.fillStyle = block.field.color || '#0B0C0E';
    const textX = rectX + boxW * 0.5;
    ctx.textAlign = 'center';
    ctx.fillText(block.text, textX, yPos + 1);
    ctx.restore();
    return;
  }

  if (block.field.role === 'headline' && block.revealProgress < 0.999) {
    const maskTop = yPos - block.fontSizePx * 1.6;
    const maskH = block.fontSizePx * 3.4;
    ctx.beginPath();
    ctx.rect(0, maskTop, block.x + block.maxWidth, maskH * clamp01(block.revealProgress));
    ctx.clip();
  }

  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
  ctx.shadowBlur = Math.max(4, block.fontSizePx * 0.25);
  ctx.shadowOffsetY = Math.max(1, block.fontSizePx * 0.08);
  ctx.fillStyle = block.field.color || '#F5F5F7';

  const lines = wrapLines(ctx, block.text, block.maxWidth, 2);
  const lineHeight = block.fontSizePx * 1.22;
  const startY = yPos - ((lines.length - 1) * lineHeight) * 0.5;
  lines.forEach((line, idx) => {
    if (block.outlineOnly) {
      ctx.strokeStyle = block.field.color || '#F5F5F7';
      ctx.lineWidth = Math.max(1.5, block.fontSizePx * 0.045);
      ctx.strokeText(line, block.x, startY + idx * lineHeight);
    } else {
      ctx.fillText(line, block.x, startY + idx * lineHeight);
    }
  });

  ctx.restore();
}

function drawLogoWatermark(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  template: MotionTemplateDefinition,
  assets: LoadedMotionAssets,
  scene: EvaluatedMotionScene
): void {
  if (!assets.logoBitmap || scene.hideLogo) return;
  const { width, height } = scene;
  const { logo } = template;

  const { width: logoNatW, height: logoNatH } = getBitmapDimensions(assets.logoBitmap);
  if (scene.centerOutroLogo && scene.centerOutroLogo.opacity > 0.01) {
    const drawW = width * 0.24 * scene.centerOutroLogo.scale;
    const aspect = logoNatW / Math.max(1, logoNatH);
    const drawH = drawW / Math.max(0.2, aspect);
    ctx.save();
    ctx.globalAlpha = clamp01(scene.centerOutroLogo.opacity);
    ctx.drawImage(assets.logoBitmap, width * 0.5 - drawW * 0.5, height * 0.34 - drawH * 0.5, drawW, drawH);
    ctx.restore();
    return;
  }

  const maxW = (width * logo.scale) / 100;
  const aspect = logoNatW / Math.max(1, logoNatH);
  const drawW = maxW;
  const drawH = drawW / Math.max(0.2, aspect);
  const margin = Math.min(width, height) * 0.048;

  let x = width - drawW - margin;
  let y = margin;
  if (logo.position === 'top_left') {
    x = margin;
    y = margin;
  } else if (logo.position === 'bottom_left') {
    x = margin;
    y = height - drawH - margin;
  } else if (logo.position === 'bottom_right') {
    x = width - drawW - margin;
    y = height - drawH - margin;
  }

  ctx.save();
  ctx.globalAlpha = logo.opacity;
  ctx.drawImage(assets.logoBitmap, x, y, drawW, drawH);
  ctx.restore();
}

export function renderMotionScene2D(
  ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  template: MotionTemplateDefinition,
  scene: EvaluatedMotionScene,
  assets: LoadedMotionAssets,
  options: {
    foregroundOnly?: boolean;
    includePhotoCardsWhenForeground?: boolean;
    photoSlotOverrides?: Record<number, MotionSlotImageOverride>;
  } = {}
): void {
  ctx.save();
  if (scene.shake && (Math.abs(scene.shake.x) > 0.05 || Math.abs(scene.shake.y) > 0.05)) {
    ctx.translate(scene.shake.x, scene.shake.y);
  }

  if (!options.foregroundOnly) {
    drawBackground(ctx, template, scene);
  }

  if (!scene.suppressDefaultGraphics) {
    for (const prim of template.graphics) {
      drawGraphicPrimitive(ctx, prim, template, scene);
    }
  }

  // Background overlays (e.g. swiss_grid, shelf_rules, poster_typo_layer back)
  for (const ov of scene.overlays) {
    if (
      ov.kind === 'swiss_grid' ||
      ov.kind === 'shelf_rules' ||
      ov.kind === 'neon_rings' ||
      ov.kind === 'bauhaus_shape' ||
      ov.kind === 'timeline_axis' ||
      ov.kind === 'bento_text_box' ||
      (ov.kind === 'poster_typo_layer' && ov.layer === 'back')
    ) {
      drawOverlayElement(ctx, ov, scene);
    }
  }

  if (
    (!options.foregroundOnly || options.includePhotoCardsWhenForeground) &&
    assets.photos.length > 0
  ) {
    const sortedCards = [...scene.cards].sort((a, b) => a.zIndex - b.zIndex);
    for (const card of sortedCards) {
      const slotIdx = card.photoIndex % assets.photos.length;
      const photo = assets.photos[slotIdx];
      if (photo) {
        const slotOverride =
          options.photoSlotOverrides?.[slotIdx] ??
          options.photoSlotOverrides?.[card.photoIndex];
        drawPhotoCard(ctx, card, photo, template, scene, slotOverride);
      }
    }
  }

  // Soft legibility gradient behind text zone when cards overlap text area
  if (!options.foregroundOnly && !scene.skipDefaultScrim && scene.texts.length > 0) {
    const minY = Math.min(...scene.texts.map((t) => t.y)) - scene.height * 0.08;
    if (minY > scene.height * 0.54) {
      const scrimBg = scene.invertPalette
        ? template.sceneConfig.background.textColor
        : template.sceneConfig.background.primaryColor;
      const scrim = ctx.createLinearGradient(0, minY, 0, scene.height);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(0.45, `${scrimBg}CC`);
      scrim.addColorStop(1, `${scrimBg}F2`);
      ctx.fillStyle = scrim;
      ctx.fillRect(0, minY, scene.width, scene.height - minY);
    }
  }

  // Foreground overlays (sliders, stamps, curtains, HUD, chapters, poster front, finale)
  for (const ov of scene.overlays) {
    if (
      ov.kind !== 'swiss_grid' &&
      ov.kind !== 'shelf_rules' &&
      ov.kind !== 'neon_rings' &&
      ov.kind !== 'bauhaus_shape' &&
      ov.kind !== 'timeline_axis' &&
      ov.kind !== 'bento_text_box' &&
      !(ov.kind === 'poster_typo_layer' && ov.layer === 'back')
    ) {
      drawOverlayElement(ctx, ov, scene);
    }
  }

  for (const block of scene.texts) {
    drawTextBlock(ctx, block);
  }

  drawLogoWatermark(ctx, template, assets, scene);
  ctx.restore();
}
