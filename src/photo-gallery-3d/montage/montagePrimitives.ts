import { drawFramedSourceToCanvas, resolvePhotoFraming } from '../framingMath';
import {
  clamp,
  clamp01,
  resolveSafeMediaRect,
} from '../montageTimeline';
import {
  Gallery3DConfig,
  Gallery3DPhotoFitMode,
  MontageTemplateBlueprint,
} from '../types';
import { MontageMediaManager } from './montageMediaManager';

export interface MontageRenderCtx {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  media: MontageMediaManager;
  config: Gallery3DConfig;
  blueprint: MontageTemplateBlueprint;
  effectScale: number;
  timeSec: number;
  durationSec: number;
  logoImage: HTMLImageElement | ImageBitmap | null;
  tempCanvasA: HTMLCanvasElement;
  tempCanvasB: HTMLCanvasElement;
}

export function seededRand(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

export function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rad = Math.max(0, Math.min(r, Math.min(w, h) * 0.5));
  ctx.beginPath();
  if (rad <= 0.5) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function traceTornPaperPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  seed: number,
  jaggedAmp = 8
): void {
  const stepsX = Math.max(8, Math.round(w / 18));
  const stepsY = Math.max(6, Math.round(h / 18));
  ctx.beginPath();
  ctx.moveTo(x, y);
  for (let i = 1; i <= stepsX; i += 1) {
    const px = x + (w * i) / stepsX;
    const py = y + (seededRand(seed + i * 1.3) - 0.5) * jaggedAmp;
    ctx.lineTo(px, py);
  }
  for (let i = 1; i <= stepsY; i += 1) {
    const px = x + w + (seededRand(seed + 100 + i * 1.7) - 0.5) * jaggedAmp;
    const py = y + (h * i) / stepsY;
    ctx.lineTo(px, py);
  }
  for (let i = stepsX - 1; i >= 0; i -= 1) {
    const px = x + (w * i) / stepsX;
    const py = y + h + (seededRand(seed + 200 + i * 2.1) - 0.5) * jaggedAmp;
    ctx.lineTo(px, py);
  }
  for (let i = stepsY - 1; i > 0; i -= 1) {
    const px = x + (seededRand(seed + 300 + i * 2.9) - 0.5) * jaggedAmp;
    const py = y + (h * i) / stepsY;
    ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export function traceCutoutShapePath(
  ctx: CanvasRenderingContext2D,
  shapeKind: number,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const kind = Math.abs(Math.round(shapeKind)) % 5;
  if (kind === 0) {
    // Arch frame
    const r = Math.min(w * 0.5, h * 0.48);
    ctx.beginPath();
    ctx.moveTo(x, y + h);
    ctx.lineTo(x, y + r);
    ctx.arc(x + w * 0.5, y + r, w * 0.5, Math.PI, 0, false);
    ctx.lineTo(x + w, y + h);
    ctx.closePath();
  } else if (kind === 1) {
    // Pill / capsule
    traceRoundedRect(ctx, x, y, w, h, Math.min(w, h) * 0.48);
  } else if (kind === 2) {
    // Chamfered octagon sticker
    const c = Math.min(w, h) * 0.16;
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
  } else if (kind === 3) {
    // Asymmetric slanted editorial window
    const s = w * 0.08;
    ctx.beginPath();
    ctx.moveTo(x + s, y);
    ctx.lineTo(x + w, y + s * 0.4);
    ctx.lineTo(x + w - s, y + h);
    ctx.lineTo(x, y + h - s * 0.4);
    ctx.closePath();
  } else {
    // Soft organic square badge
    traceRoundedRect(ctx, x, y, w, h, Math.min(w, h) * 0.12);
  }
}

export function drawBackdrop(rc: MontageRenderCtx): void {
  const { ctx, w, h, blueprint, config, timeSec } = rc;
  const bgMode = config.backgroundMode || 'environment';
  if (bgMode === 'transparent') {
    ctx.clearRect(0, 0, w, h);
    return;
  }
  const bg = blueprint.backgroundConfig;
  if (bgMode === 'solid') {
    ctx.fillStyle = config.backgroundColor || bg.primaryColor;
    ctx.fillRect(0, 0, w, h);
    return;
  }
  const style = blueprint.layerConfig.backdropStyle;

  const grad = ctx.createLinearGradient(0, 0, w * 0.85, h);
  grad.addColorStop(0, config.backgroundColor || bg.primaryColor);
  grad.addColorStop(1, bg.secondaryColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  if (style === 'obsidian_cinema' || style === 'experimental_void') {
    const cx = w * (0.5 + Math.sin(timeSec * 0.25) * 0.08);
    const cy = h * (0.42 + Math.cos(timeSec * 0.2) * 0.06);
    const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w, h) * 0.72);
    glow.addColorStop(0, `${config.lightColor || bg.accentColor}24`);
    glow.addColorStop(0.5, `${bg.secondaryColor}18`);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  } else if (style === 'ivory_editorial') {
    ctx.save();
    ctx.strokeStyle = `${bg.inkColor}12`;
    ctx.lineWidth = Math.max(1, w * 0.0012);
    const cols = 4;
    for (let i = 1; i < cols; i += 1) {
      const lx = (w * i) / cols;
      ctx.beginPath();
      ctx.moveTo(lx, 0);
      ctx.lineTo(lx, h);
      ctx.stroke();
    }
    ctx.restore();
  } else if (style === 'darkroom_proof') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    const step = Math.max(24, Math.round(w / 18));
    for (let x = step; x < w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = step; y < h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  } else if (style === 'kraft_craft') {
    // Subtle paper fiber lines & warm corner glow
    ctx.save();
    const warm = ctx.createRadialGradient(w * 0.35, h * 0.3, 0, w * 0.5, h * 0.5, w * 0.85);
    warm.addColorStop(0, 'rgba(243,208,138,0.12)');
    warm.addColorStop(1, 'rgba(0,0,0,0.28)');
    ctx.fillStyle = warm;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(255,245,225,0.035)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 24; i += 1) {
      const yPos = seededRand(i * 19.3) * h;
      ctx.beginPath();
      ctx.moveTo(0, yPos);
      ctx.lineTo(w, yPos + (seededRand(i * 7.1) - 0.5) * 14);
      ctx.stroke();
    }
    ctx.restore();
  } else if (style === 'brutalist_grid') {
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.08)';
    ctx.lineWidth = Math.max(1, w * 0.0015);
    const step = Math.round(w / 8);
    for (let x = 0; x <= w; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
      ctx.stroke();
    }
    for (let y = 0; y <= h; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
      ctx.stroke();
    }
    ctx.restore();
  }
}

export interface DrawPhotoBoxOptions {
  fitMode?: Gallery3DPhotoFitMode;
  zoom?: number;
  panX?: number;
  panY?: number;
  alpha?: number;
  radiusPx?: number;
  rotationRad?: number;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  shadowColor?: string;
  borderColor?: string;
  borderWidth?: number;
  matteColor?: string;
  clipMode?: 'rect' | 'torn' | 'cutout';
  clipSeed?: number;
  cutoutShape?: number;
  desaturateAmount?: number;
}

export function drawPhotoInBox(
  rc: MontageRenderCtx,
  photoId: string,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  opts: DrawPhotoBoxOptions = {}
): void {
  const { ctx, media, config } = rc;
  const entry = media.getDrawableSource(photoId);
  if (!entry.source || boxW < 2 || boxH < 2) return;

  const fitMode = opts.fitMode ?? config.fitMode ?? 'crop';
  const alpha = opts.alpha ?? 1;
  if (alpha <= 0.005) return;

  const cx = boxX + boxW * 0.5;
  const cy = boxY + boxH * 0.5;
  const rot = opts.rotationRad ?? 0;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);
  if (rot !== 0) {
    ctx.translate(cx, cy);
    ctx.rotate(rot);
    ctx.translate(-cx, -cy);
  }

  // Optional matte / backing shadow
  if ((opts.shadowBlur ?? 0) > 0 || opts.shadowOffsetX || opts.shadowOffsetY) {
    ctx.save();
    ctx.shadowColor = opts.shadowColor ?? 'rgba(0,0,0,0.52)';
    ctx.shadowBlur = opts.shadowBlur ?? 0;
    ctx.shadowOffsetX = opts.shadowOffsetX ?? 0;
    ctx.shadowOffsetY = opts.shadowOffsetY ?? 0;
    ctx.fillStyle = opts.matteColor ?? '#0D0F14';
    if (opts.clipMode === 'torn') {
      traceTornPaperPath(ctx, boxX, boxY, boxW, boxH, opts.clipSeed ?? 1, Math.max(3, boxW * 0.015));
    } else if (opts.clipMode === 'cutout') {
      traceCutoutShapePath(ctx, opts.cutoutShape ?? 0, boxX, boxY, boxW, boxH);
    } else {
      traceRoundedRect(ctx, boxX, boxY, boxW, boxH, opts.radiusPx ?? 0);
    }
    ctx.fill();
    ctx.restore();
  }

  ctx.save();
  if (opts.clipMode === 'torn') {
    traceTornPaperPath(ctx, boxX, boxY, boxW, boxH, opts.clipSeed ?? 1, Math.max(3, boxW * 0.015));
  } else if (opts.clipMode === 'cutout') {
    traceCutoutShapePath(ctx, opts.cutoutShape ?? 0, boxX, boxY, boxW, boxH);
  } else {
    traceRoundedRect(ctx, boxX, boxY, boxW, boxH, opts.radiusPx ?? 0);
  }
  ctx.clip();

  const framing = resolvePhotoFraming(
    { id: photoId, aspectRatio: entry.width / Math.max(1, entry.height) },
    config.photoFramings,
    config.activeTemplateId
  );

  if (fitMode === 'fit' && opts.matteColor && framing.displayMode === 'auto') {
    ctx.fillStyle = opts.matteColor;
    ctx.fillRect(boxX, boxY, boxW, boxH);
  }

  if (opts.desaturateAmount && opts.desaturateAmount > 0.01) {
    ctx.filter = `saturate(${Math.round((1 - opts.desaturateAmount) * 100)}%)`;
  }
  drawFramedSourceToCanvas(
    ctx,
    entry.source,
    entry.width,
    entry.height,
    boxX,
    boxY,
    boxW,
    boxH,
    fitMode,
    framing,
    {
      blurredFallback: entry.blurred,
      extraZoom: opts.zoom ?? 1,
      extraPanX: opts.panX ?? 0,
      extraPanY: opts.panY ?? 0,
    }
  );
  ctx.filter = 'none';

  // Optional depth subject separation subtle inner vignette highlighting subject center
  if (config.depthSubjectEmphasis) {
    const fgGrad = ctx.createRadialGradient(
      cx,
      cy * 0.96,
      Math.min(boxW, boxH) * 0.22,
      cx,
      cy,
      Math.max(boxW, boxH) * 0.65
    );
    fgGrad.addColorStop(0, 'rgba(255,255,255,0.06)');
    fgGrad.addColorStop(0.6, 'rgba(0,0,0,0)');
    fgGrad.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = fgGrad;
    ctx.fillRect(boxX, boxY, boxW, boxH);
  }

  ctx.restore();

  if ((opts.borderWidth ?? 0) > 0 && opts.borderColor) {
    ctx.save();
    ctx.strokeStyle = opts.borderColor;
    ctx.lineWidth = opts.borderWidth ?? 1;
    if (opts.clipMode === 'torn') {
      traceTornPaperPath(ctx, boxX, boxY, boxW, boxH, opts.clipSeed ?? 1, Math.max(3, boxW * 0.015));
    } else if (opts.clipMode === 'cutout') {
      traceCutoutShapePath(ctx, opts.cutoutShape ?? 0, boxX, boxY, boxW, boxH);
    } else {
      traceRoundedRect(ctx, boxX, boxY, boxW, boxH, opts.radiusPx ?? 0);
    }
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

export function drawWashiTape(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  angleRad: number,
  color = 'rgba(243, 208, 138, 0.58)'
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angleRad);
  ctx.fillStyle = color;
  ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(-w * 0.5, -h * 0.5, w, h);
  ctx.restore();
}

export function drawFilmSprocketsBand(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  scrollOffsetPx: number,
  accentColor: string
): void {
  ctx.save();
  ctx.fillStyle = '#09090B';
  ctx.fillRect(x, y, w, h);
  const holeH = Math.max(4, h * 0.54);
  const holeW = holeH * 0.72;
  const pitch = holeW * 2.1;
  const yCenter = y + (h - holeH) * 0.5;
  const start = -((scrollOffsetPx % pitch) + pitch) % pitch;

  ctx.fillStyle = '#202227';
  for (let hx = x + start - pitch; hx < x + w + pitch; hx += pitch) {
    traceRoundedRect(ctx, hx, yCenter, holeW, holeH, holeW * 0.25);
    ctx.fill();
  }

  ctx.fillStyle = accentColor;
  ctx.globalAlpha = 0.7;
  ctx.font = `600 ${Math.max(7, Math.round(h * 0.34))}px monospace`;
  ctx.fillText('35MM KODAK PORTRA · SAFETY FILM', x + 14, y + h * 0.65);
  ctx.restore();
}

export function drawPostEffects(rc: MontageRenderCtx): void {
  const { ctx, w, h, blueprint, effectScale, timeSec, config } = rc;
  const isTransparentBg = config.backgroundMode === 'transparent';
  const vfx = blueprint.visualEffects;
  const intensity = clamp(effectScale * (config.effectIntensity ?? 1), 0.1, 1.8);

  // 1. Light leak radial warmth (skip full-canvas overlay when transparent background is active)
  const leak = isTransparentBg ? 0 : clamp01(vfx.lightLeak * intensity);
  if (leak > 0.03) {
    const lx = w * (0.15 + 0.7 * (0.5 + 0.5 * Math.sin(timeSec * 0.42)));
    const ly = h * (0.2 + 0.5 * (0.5 + 0.5 * Math.cos(timeSec * 0.31)));
    const lg = ctx.createRadialGradient(lx, ly, 0, lx, ly, Math.max(w, h) * 0.55);
    lg.addColorStop(0, `rgba(255, 178, 92, ${(leak * 0.26).toFixed(3)})`);
    lg.addColorStop(0.5, `rgba(245, 110, 66, ${(leak * 0.11).toFixed(3)})`);
    lg.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.fillStyle = lg;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }

  // 2. Scanlines (for Glitch / Brutalist; skipped in transparent mode so empty background stays alpha=0)
  const scan = isTransparentBg ? 0 : clamp01(vfx.scanlines * intensity);
  if (scan > 0.04) {
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${(scan * 0.22).toFixed(3)})`;
    const gap = Math.max(3, Math.round(h / 150));
    for (let y = 0; y < h; y += gap * 2) {
      ctx.fillRect(0, y, w, gap * 0.75);
    }
    ctx.restore();
  }

  // 3. Soft atmospheric bokeh particles / dust motes
  const dustCount = isTransparentBg
    ? 0
    : Math.round(clamp((config.particleDensity ?? 0.4) * 14, 0, 22));
  if (dustCount > 0 && vfx.halationGlow > 0.12) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < dustCount; i += 1) {
      const px =
        ((seededRand(i * 11.7) + timeSec * (0.015 + seededRand(i * 3.1) * 0.02)) % 1) * w;
      const py =
        ((seededRand(i * 23.4) + Math.sin(timeSec * 0.5 + i) * 0.03) % 1) * h;
      const r = (1.2 + seededRand(i * 5.9) * 3.2) * (w / 960);
      ctx.fillStyle = `rgba(255, 240, 210, ${(0.08 + seededRand(i * 8.2) * 0.14).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(px, py < 0 ? py + h : py, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // 4. Vignette (never paint opaque dark edges in transparent mode!)
  const vig = isTransparentBg ? 0 : clamp01(vfx.vignette * (0.7 + intensity * 0.3));
  if (vig > 0.02) {
    const vg = ctx.createRadialGradient(
      w * 0.5,
      h * 0.5,
      Math.min(w, h) * 0.32,
      w * 0.5,
      h * 0.5,
      Math.max(w, h) * 0.76
    );
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${(vig * 0.72).toFixed(3)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, w, h);
  }
}

function resolveBrandElementAlpha(
  timing: Gallery3DConfig['textTimingMode'],
  timeSec: number,
  durationSec: number
): number {
  if (timing === 'always') return 1;
  const norm = durationSec > 0 ? timeSec / durationSec : 0;
  if (timing === 'intro') {
    if (norm < 0.05) return clamp01(norm / 0.05);
    if (norm < 0.28) return 1;
    if (norm < 0.36) return clamp01(1 - (norm - 0.28) / 0.08);
    return 0;
  }
  if (timing === 'outro') {
    if (norm < 0.68) return 0;
    if (norm < 0.76) return clamp01((norm - 0.68) / 0.08);
    return 1;
  }
  // intro_outro
  if (norm < 0.26) return norm < 0.05 ? clamp01(norm / 0.05) : norm > 0.2 ? clamp01(1 - (norm - 0.2) / 0.06) : 1;
  if (norm > 0.72) return norm < 0.78 ? clamp01((norm - 0.72) / 0.06) : 1;
  return 0;
}

export function drawBrandTextAndLogoOverlay(rc: MontageRenderCtx): void {
  const { ctx, w, h, config, blueprint, timeSec, durationSec, logoImage } = rc;
  const ink = blueprint.backgroundConfig.inkColor;
  const accent = config.textAccentColor || blueprint.backgroundConfig.accentColor;
  const aspect = w / Math.max(1, h);
  const isWideBanner = aspect >= 2.0;
  const isVertical = aspect < 0.75;
  const safeFrac = config.safeAreaEnabled
    ? clamp((config.safeAreaMarginPct ?? 6) / 100, 0.02, 0.15)
    : 0.045;
  const zoneMode = config.overlayZoneMode || 'full';

  // 1. User / Editorial Text Overlay
  if (config.textEnabled && (config.textTitle.trim() || config.textSubtitle.trim())) {
    const timingAlpha = resolveBrandElementAlpha(config.textTimingMode, timeSec, durationSec);
    const alpha = timingAlpha * clamp01(config.textOpacity ?? 0.95);
    if (alpha > 0.02) {
      const scale = clamp(config.textScale ?? 1, 0.5, 1.8);
      const offsetX = (config.textOffsetX ?? 0) * w * 0.08;
      const offsetY = -(config.textOffsetY ?? 0) * h * 0.08;

      const geoRef = Math.sqrt(w * h);
      const rawTitlePx = isWideBanner
        ? Math.min(w * 0.028, h * 0.115) * scale
        : isVertical
        ? Math.min(w * 0.045, geoRef * 0.032) * scale
        : Math.min(w, h) * 0.038 * scale;
      const fontSizeTitle = Math.max(13, Math.round(rawTitlePx));
      const fontSizeSub = Math.max(10, Math.round(fontSizeTitle * 0.5));
      const fontFamily = config.textFontFamily || 'Plus Jakarta Sans';

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `700 ${fontSizeTitle}px "${fontFamily}", "Be Vietnam Pro", sans-serif`;
      const titleW = config.textTitle ? ctx.measureText(config.textTitle).width : 0;
      ctx.font = `500 ${fontSizeSub}px "Plus Jakarta Sans", "Be Vietnam Pro", sans-serif`;
      const subW = config.textSubtitle ? ctx.measureText(config.textSubtitle).width : 0;
      const maxTextWidth = isWideBanner ? w * 0.48 : w * (1 - safeFrac * 2.4);
      const boxW = Math.min(maxTextWidth + 28, Math.max(titleW, subW) + 34);
      const boxH =
        (config.textTitle ? fontSizeTitle * 1.25 : 0) +
        (config.textSubtitle ? fontSizeSub * 1.35 : 0) +
        18;

      const safeLeft = w * safeFrac + 14;
      const safeRight = w * (1 - safeFrac) - boxW + 14;
      const safeTop = h * safeFrac + boxH * 0.5;
      const safeBottom = h * (1 - safeFrac) - boxH * 0.5;

      let baseX = safeLeft + offsetX;
      let baseY = safeBottom + offsetY;
      if (zoneMode === 'right_focus') {
        baseX = Math.max(safeLeft, safeRight) + offsetX;
      } else if (zoneMode === 'top_band') {
        baseY = safeTop + offsetY;
      }

      const tiltRad = ((config.textTiltDeg ?? 0) * Math.PI) / 180;
      if (Math.abs(tiltRad) > 0.002) {
        ctx.translate(baseX, baseY);
        ctx.rotate(tiltRad * 0.35);
        ctx.translate(-baseX, -baseY);
      }

      const boxY = baseY - boxH * 0.5;

      if (config.textBackdropStyle !== 'minimal') {
        ctx.save();
        ctx.fillStyle =
          config.textBackdropStyle === 'metallic'
            ? 'rgba(20, 22, 28, 0.82)'
            : 'rgba(10, 12, 16, 0.64)';
        traceRoundedRect(ctx, baseX - 14, boxY, boxW, boxH, 10);
        ctx.fill();
        ctx.strokeStyle = `${accent}66`;
        ctx.lineWidth = 1.2;
        ctx.stroke();
        ctx.restore();
      }

      // Accent hairline bar
      ctx.fillStyle = accent;
      ctx.fillRect(baseX - 14, boxY + 8, 3.5, Math.max(12, boxH - 16));

      let cursorY = boxY + 12 + fontSizeTitle * 0.86;
      if (config.textTitle) {
        ctx.font = `700 ${fontSizeTitle}px "${fontFamily}", "Be Vietnam Pro", sans-serif`;
        ctx.fillStyle = config.textColor || ink;
        ctx.shadowColor = 'rgba(0,0,0,0.45)';
        ctx.shadowBlur = 8;
        ctx.fillText(config.textTitle, baseX, cursorY, maxTextWidth);
        cursorY += fontSizeSub * 1.38;
      }
      if (config.textSubtitle) {
        ctx.font = `500 ${fontSizeSub}px "Plus Jakarta Sans", "Be Vietnam Pro", sans-serif`;
        ctx.fillStyle = accent;
        ctx.shadowColor = 'rgba(0,0,0,0.4)';
        ctx.shadowBlur = 6;
        ctx.fillText(config.textSubtitle, baseX, cursorY, maxTextWidth);
      }
      ctx.restore();
    }
  }

  // 2. Brand Logo Overlay
  if (config.logoEnabled) {
    const timingAlpha = resolveBrandElementAlpha(config.logoTimingMode, timeSec, durationSec);
    const alpha = timingAlpha * clamp01(config.logoOpacity ?? 0.95);
    if (alpha > 0.02) {
      const scale = clamp(config.logoScale ?? 1, 0.4, 2.0);
      const rawSize = isWideBanner
        ? Math.min(w * 0.08, h * 0.24) * scale
        : Math.min(w, h) * 0.095 * scale;
      const size = Math.max(24, Math.round(rawSize));
      const offsetX = (config.logoOffsetX ?? 0) * w * 0.08;
      const offsetY = -(config.logoOffsetY ?? 0) * h * 0.08;

      let lx = w - size - w * safeFrac + offsetX;
      let ly = h * safeFrac + offsetY;
      if (zoneMode === 'left_focus') {
        lx = w * safeFrac + offsetX;
      } else if (zoneMode === 'bottom_band') {
        ly = h - size - h * safeFrac + offsetY;
      }

      ctx.save();
      ctx.globalAlpha = alpha;
      if (config.logoFrameStyle !== 'none') {
        ctx.fillStyle =
          config.logoFrameStyle === 'gold_plaque'
            ? 'rgba(22, 18, 12, 0.85)'
            : 'rgba(12, 14, 20, 0.66)';
        traceRoundedRect(ctx, lx - 6, ly - 6, size + 12, size + 12, (size + 12) * 0.22);
        ctx.fill();
        ctx.strokeStyle = `${accent}88`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      if (logoImage) {
        const iw = 'naturalWidth' in logoImage ? logoImage.naturalWidth || 1 : logoImage.width || 1;
        const ih = 'naturalHeight' in logoImage ? logoImage.naturalHeight || 1 : logoImage.height || 1;
        const rect = resolveSafeMediaRect(iw, ih, lx, ly, size, size, 'fit');
        ctx.drawImage(logoImage, rect.dx, rect.dy, rect.dw, rect.dh);
      } else {
        // Minimal crisp geometric emblem when default placeholder logo is active
        ctx.strokeStyle = accent;
        ctx.lineWidth = Math.max(2, size * 0.06);
        ctx.beginPath();
        ctx.arc(lx + size * 0.5, ly + size * 0.5, size * 0.34, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = '#F5F5F7';
        ctx.font = `800 ${Math.round(size * 0.3)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('TL', lx + size * 0.5, ly + size * 0.52);
      }
      ctx.restore();
    }
  }
}
