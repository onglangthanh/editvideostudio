import { renderSubtitleClipToCanvas } from '../auto-captions/karaokeRenderer';
import {
  LowerThirdConfig,
  LowerThirdIconId,
  LowerThirdLayerGroup,
  LowerThirdLine,
  OverlayClip,
  TextClip,
} from '../types/studio';
import {
  Canvas2DContext,
  computeTextEffectPaddingPx,
  drawStyledTextRun,
} from './textEffectRenderer';
import {
  EvaluatedTitleAnimation,
  evaluateTitleAnimation,
  segmentGraphemes,
  sliceByGraphemes,
} from './titleAnimationEngine';
import { TitleMaskMode } from '../types/studio';
import {
  collectPayloadImageSources,
  getCachedMotionTitleImage,
  preloadMotionTitlePayloadAssets,
  renderMotionTitleAtTime,
} from '../motion-title-studio/engine/motionTitleRenderer';

export interface TextBoxMetrics {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  coreCx?: number;
  coreCy?: number;
  coreW?: number;
  coreH?: number;
  coreRotation?: number;
}

export interface LowerThirdHitRect {
  kind: 'card' | 'bar' | 'media' | 'line';
  lineId?: string;
  barId?: string;
  cardId?: string;
  mediaId?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  rotation?: number;
}

export interface LowerThirdLayoutMetrics extends TextBoxMetrics {
  hitRects: LowerThirdHitRect[];
}

function computeRotatedAABB(
  x: number,
  y: number,
  w: number,
  h: number,
  cx: number,
  cy: number,
  angleRad: number
): { minX: number; minY: number; maxX: number; maxY: number } {
  if (Math.abs(angleRad) < 0.0005) {
    return { minX: x, minY: y, maxX: x + w, maxY: y + h };
  }
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const corners = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [px, py] of corners) {
    const dx = px - cx;
    const dy = py - cy;
    const rx = cx + dx * cos - dy * sin;
    const ry = cy + dx * sin + dy * cos;
    if (rx < minX) minX = rx;
    if (ry < minY) minY = ry;
    if (rx > maxX) maxX = rx;
    if (ry > maxY) maxY = ry;
  }
  return {
    minX: Math.floor(minX),
    minY: Math.floor(minY),
    maxX: Math.ceil(maxX),
    maxY: Math.ceil(maxY),
  };
}

export function scaleLowerThirdConfig(
  lt: LowerThirdConfig,
  factor: number
): LowerThirdConfig {
  const f = Math.min(3, Math.max(0.35, factor));
  const scaleMediaSlot = (m: LowerThirdConfig['media']): LowerThirdConfig['media'] => ({
    ...m,
    size: Math.max(
      18,
      Math.min(m.kind === 'png' ? 1040 : 320, Math.round(m.size * f))
    ),
    width: m.width
      ? Math.max(24, Math.min(1880, Math.round(m.width * f)))
      : undefined,
    height: m.height
      ? Math.max(24, Math.min(1040, Math.round(m.height * f)))
      : undefined,
    gap: Math.max(2, Math.min(48, Math.round(m.gap * f))),
    offsetX: m.offsetX !== undefined ? Math.round(m.offsetX * f) : undefined,
    offsetY: m.offsetY !== undefined ? Math.round(m.offsetY * f) : undefined,
  });
  const scaleBarSlot = (b: LowerThirdConfig['accentBar']): LowerThirdConfig['accentBar'] => ({
    ...b,
    thickness: Math.max(2, Math.min(40, Math.round(b.thickness * f))),
    customLength: b.customLength
      ? Math.max(12, Math.round(b.customLength * f))
      : undefined,
    offsetX: b.offsetX !== undefined ? Math.round(b.offsetX * f) : undefined,
    offsetY: b.offsetY !== undefined ? Math.round(b.offsetY * f) : undefined,
  });
  return {
    ...lt,
    paddingX: Math.max(4, Math.min(72, Math.round(lt.paddingX * f))),
    paddingY: Math.max(4, Math.min(56, Math.round(lt.paddingY * f))),
    lineGap: Math.max(0, Math.min(32, Math.round(lt.lineGap * f))),
    borderRadius: Math.max(0, Math.min(48, Math.round(lt.borderRadius * f))),
    cardWidth:
      lt.cardWidth !== undefined
        ? Math.max(24, Math.min(1880, Math.round(lt.cardWidth * f)))
        : undefined,
    cardHeight:
      lt.cardHeight !== undefined
        ? Math.max(20, Math.min(1040, Math.round(lt.cardHeight * f)))
        : undefined,
    cardOffsetX:
      lt.cardOffsetX !== undefined ? Math.round(lt.cardOffsetX * f) : undefined,
    cardOffsetY:
      lt.cardOffsetY !== undefined ? Math.round(lt.cardOffsetY * f) : undefined,
    extraCards: lt.extraCards
      ? lt.extraCards.map((c) => ({
          ...c,
          width: Math.max(24, Math.min(1880, Math.round(c.width * f))),
          height: Math.max(20, Math.min(1040, Math.round(c.height * f))),
          offsetX: Math.round(c.offsetX * f),
          offsetY: Math.round(c.offsetY * f),
          borderRadius: Math.max(0, Math.min(64, Math.round(c.borderRadius * f))),
        }))
      : undefined,
    accentBar: scaleBarSlot(lt.accentBar),
    extraBars: lt.extraBars ? lt.extraBars.map(scaleBarSlot) : undefined,
    media: scaleMediaSlot(lt.media),
    extraMedia: lt.extraMedia ? lt.extraMedia.map(scaleMediaSlot) : undefined,
    lines: lt.lines.map((line) => ({
      ...line,
      fontSize: Math.max(12, Math.min(120, Math.round(line.fontSize * f))),
      customMaxWidth:
        line.customMaxWidth !== undefined
          ? Math.max(60, Math.min(1880, Math.round(line.customMaxWidth * f)))
          : undefined,
      linePaddingX:
        line.linePaddingX !== undefined
          ? Math.max(2, Math.round(line.linePaddingX * f))
          : undefined,
      linePaddingY:
        line.linePaddingY !== undefined
          ? Math.max(1, Math.round(line.linePaddingY * f))
          : undefined,
      offsetX: line.offsetX !== undefined ? Math.round(line.offsetX * f) : undefined,
      offsetY: line.offsetY !== undefined ? Math.round(line.offsetY * f) : undefined,
    })),
  };
}

const lowerThirdImageCache = new Map<string, HTMLImageElement>();
const lowerThirdImagePending = new Map<string, Promise<HTMLImageElement | null>>();
const lowerThirdImageListeners = new Set<() => void>();

export function subscribeLowerThirdImageLoad(cb: () => void): () => void {
  lowerThirdImageListeners.add(cb);
  return () => {
    lowerThirdImageListeners.delete(cb);
  };
}

function notifyLowerThirdImages() {
  lowerThirdImageListeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function getOrLoadLowerThirdImage(src?: string): HTMLImageElement | null {
  if (!src || typeof Image === 'undefined') return null;
  const cached = lowerThirdImageCache.get(src);
  if (cached && cached.complete && cached.naturalWidth > 0) {
    return cached;
  }
  if (!lowerThirdImagePending.has(src)) {
    const p = new Promise<HTMLImageElement | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        lowerThirdImageCache.set(src, img);
        lowerThirdImagePending.delete(src);
        notifyLowerThirdImages();
        resolve(img);
      };
      img.onerror = () => {
        lowerThirdImagePending.delete(src);
        resolve(null);
      };
      img.src = src;
    });
    lowerThirdImagePending.set(src, p);
  }
  return null;
}

export async function preloadLowerThirdClipImages(clip: TextClip): Promise<void> {
  if (clip.motionTitle) {
    await preloadMotionTitlePayloadAssets(clip.motionTitle);
  }
  if (typeof Image === 'undefined' || !clip.lowerThird) return;
  const slots = [clip.lowerThird.media, ...(clip.lowerThird.extraMedia ?? [])];
  for (const slot of slots) {
    const src = slot?.kind === 'png' ? slot.pngDataUrl : undefined;
    if (!src) continue;
    const cached = lowerThirdImageCache.get(src);
    if (cached && cached.complete && cached.naturalWidth > 0) continue;
    getOrLoadLowerThirdImage(src);
    const pending = lowerThirdImagePending.get(src);
    if (pending) {
      await pending;
    }
  }
}

function wrapLines(
  ctx: Canvas2DContext,
  text: string,
  maxWidth: number,
  letterSpacingPx = 0
): string[] {
  const paragraphs = text.normalize('NFC').split('\n');
  const lines: string[] = [];

  const measureWithSpacing = (str: string) => {
    const base = ctx.measureText(str).width;
    if (!letterSpacingPx) return base;
    const gLen = segmentGraphemes(str).length;
    if (gLen <= 1) return base;
    return base + letterSpacingPx * (gLen - 1);
  };

  for (const para of paragraphs) {
    if (para.trim() === '') {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (measureWithSpacing(test) <= maxWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [''];
}

function measureLineWidth(
  ctx: Canvas2DContext,
  text: string,
  letterSpacingPx = 0
): number {
  const base = ctx.measureText(text).width;
  if (Math.abs(letterSpacingPx) < 0.1) return base;
  const gLen = segmentGraphemes(text).length;
  if (gLen <= 1) return base;
  return base + letterSpacingPx * (gLen - 1);
}

export function computeClipFadeAlpha(
  clipStartTime: number,
  clipDuration: number,
  fadeIn: number,
  fadeOut: number,
  currentTime: number
): number {
  const localT = currentTime - clipStartTime;
  if (localT < 0 || localT > clipDuration) return 0;

  let alpha = 1;
  if (fadeIn > 0 && localT < fadeIn) {
    alpha = Math.min(alpha, Math.max(0, localT / fadeIn));
  }
  if (fadeOut > 0 && localT > clipDuration - fadeOut) {
    alpha = Math.min(alpha, Math.max(0, (clipDuration - localT) / fadeOut));
  }
  return alpha;
}

function drawRoundedRect(
  ctx: Canvas2DContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const radius = Math.max(0, Math.min(r, safeW / 2, safeH / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + safeW, y, x + safeW, y + safeH, radius);
  ctx.arcTo(x + safeW, y + safeH, x, y + safeH, radius);
  ctx.arcTo(x, y + safeH, x, y, radius);
  ctx.arcTo(x, y, x + safeW, y, radius);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(11, 12, 14, ${alpha})`;
}

function applyMaskClip(
  ctx: Canvas2DContext,
  maskMode: TitleMaskMode | undefined,
  fraction: number,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const f = Math.max(0, Math.min(1, fraction));
  ctx.beginPath();
  switch (maskMode) {
    case 'wipe_left':
      ctx.rect(x + w * (1 - f), y, w * f, h);
      break;
    case 'inset_up':
      ctx.rect(x, y + h * (1 - f), w, h * f);
      break;
    case 'inset_down':
      ctx.rect(x, y, w, h * f);
      break;
    case 'split_h':
      ctx.rect(x + (w * (1 - f)) / 2, y, w * f, h);
      break;
    case 'split_v':
      ctx.rect(x, y + (h * (1 - f)) / 2, w, h * f);
      break;
    case 'diagonal': {
      const slant = Math.min(h * 0.38, w * 0.22);
      const topReach = (w + slant) * f;
      const botReach = Math.max(0, topReach - slant);
      ctx.moveTo(x, y);
      ctx.lineTo(x + topReach, y);
      ctx.lineTo(x + botReach, y + h);
      ctx.lineTo(x, y + h);
      ctx.closePath();
      break;
    }
    case 'iris': {
      const cx = x + w / 2;
      const cy = y + h / 2;
      const maxR = Math.hypot(w / 2, h / 2);
      ctx.arc(cx, cy, Math.max(0.5, maxR * f), 0, Math.PI * 2);
      break;
    }
    case 'wipe_right':
    default:
      ctx.rect(x, y, w * f, h);
      break;
  }
  ctx.clip();
}

function drawTrimPathOverlay(
  ctx: Canvas2DContext,
  anim: EvaluatedTitleAnimation | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  scaleFactor: number
): void {
  if (!anim?.trimPathMode || anim.trimPathMode === 'none' || anim.trimPathProgress === undefined) {
    return;
  }
  const p = Math.max(0, Math.min(1, anim.trimPathProgress));
  if (p <= 0.002) return;

  const pad = Math.round((anim.trimPathPaddingPx ?? 10) * scaleFactor);
  const lineW = Math.max(1.5, (anim.trimPathWidthPx ?? 3.5) * scaleFactor);
  const radius = Math.max(0, (anim.trimPathRadiusPx ?? 6) * scaleFactor);
  const color = anim.trimPathColor || '#D4A359';

  const tx = x - pad;
  const ty = y - pad;
  const tw = w + pad * 2;
  const th = h + pad * 2;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lineW;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (anim.trimPathMode === 'underline') {
    const uy = y + h + Math.max(3 * scaleFactor, pad * 0.45);
    ctx.beginPath();
    ctx.moveTo(x, uy);
    ctx.lineTo(x + w * p, uy);
    ctx.stroke();
  } else if (anim.trimPathMode === 'box') {
    const perimeter = 2 * (tw + th);
    drawRoundedRect(ctx, tx, ty, tw, th, radius);
    ctx.setLineDash([perimeter * p, perimeter + 16]);
    ctx.lineDashOffset = -((anim.trimPathStartOffset ?? 0) * perimeter);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (anim.trimPathMode === 'brackets') {
    const arm = Math.min(tw * 0.18, Math.max(10, 18 * scaleFactor));
    const singleLen = arm * 2 + th;
    ctx.setLineDash([singleLen * p, singleLen + 16]);
    ctx.beginPath();
    ctx.moveTo(tx + arm, ty);
    ctx.lineTo(tx, ty);
    ctx.lineTo(tx, ty + th);
    ctx.lineTo(tx + arm, ty + th);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tx + tw - arm, ty + th);
    ctx.lineTo(tx + tw, ty + th);
    ctx.lineTo(tx + tw, ty);
    ctx.lineTo(tx + tw - arm, ty);
    ctx.stroke();
    ctx.setLineDash([]);
  } else if (anim.trimPathMode === 'top_bottom') {
    ctx.beginPath();
    ctx.moveTo(tx, ty);
    ctx.lineTo(tx + tw * p, ty);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(tx + tw, ty + th);
    ctx.lineTo(tx + tw - tw * p, ty + th);
    ctx.stroke();
  }

  ctx.restore();
}

function drawTypewriterCursorGlyph(
  ctx: Canvas2DContext,
  anim: EvaluatedTitleAnimation | undefined,
  text: string,
  anchorX: number,
  lineY: number,
  align: 'left' | 'center' | 'right',
  font: string,
  fontSizePx: number,
  letterSpacingPx: number,
  fallbackColor: string
): void {
  if (!anim?.cursorStyle || anim.cursorStyle === 'none' || !anim.cursorVisible) return;
  ctx.save();
  ctx.font = font;
  const drawnW = text ? measureLineWidth(ctx, text, letterSpacingPx) : 0;
  let rightX = anchorX + drawnW;
  if (align === 'center') rightX = anchorX + drawnW / 2;
  else if (align === 'right') rightX = anchorX;

  const gap = Math.max(2, Math.round(fontSizePx * 0.08));
  const cx = rightX + (text ? gap : 0);
  ctx.fillStyle = anim.cursorColor || fallbackColor || '#5BC0BE';

  if (anim.cursorStyle === 'block') {
    const bw = Math.max(5, Math.round(fontSizePx * 0.46));
    const bh = Math.round(fontSizePx * 0.94);
    ctx.globalAlpha = ctx.globalAlpha * 0.92;
    ctx.fillRect(cx, lineY + Math.round(fontSizePx * 0.04), bw, bh);
  } else if (anim.cursorStyle === 'underscore') {
    const uw = Math.max(6, Math.round(fontSizePx * 0.5));
    const uh = Math.max(2, Math.round(fontSizePx * 0.1));
    ctx.fillRect(cx, lineY + Math.round(fontSizePx * 0.9), uw, uh);
  } else {
    const bw = Math.max(2, Math.round(fontSizePx * 0.08));
    const bh = Math.round(fontSizePx * 0.98);
    ctx.fillRect(cx, lineY + Math.round(fontSizePx * 0.02), bw, bh);
  }
  ctx.restore();
}

function drawLowerThirdVectorIcon(
  ctx: Canvas2DContext,
  iconId: LowerThirdIconId,
  cx: number,
  cy: number,
  size: number,
  color: string
): void {
  const r = size * 0.36;
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(1.6, size * 0.08);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  switch (iconId) {
    case 'award': {
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.25, r * 0.62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.35, cy + r * 0.28);
      ctx.lineTo(cx - r * 0.48, cy + r * 0.95);
      ctx.lineTo(cx, cy + r * 0.72);
      ctx.lineTo(cx + r * 0.48, cy + r * 0.95);
      ctx.lineTo(cx + r * 0.35, cy + r * 0.28);
      ctx.stroke();
      break;
    }
    case 'building': {
      ctx.strokeRect(cx - r * 0.7, cy - r * 0.8, r * 1.4, r * 1.65);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.92, cy + r * 0.85);
      ctx.lineTo(cx + r * 0.92, cy + r * 0.85);
      ctx.stroke();
      for (let row = -1; row <= 0; row++) {
        for (let col = -1; col <= 1; col += 2) {
          ctx.fillRect(
            cx + col * r * 0.3 - r * 0.12,
            cy + row * r * 0.45 - r * 0.1,
            r * 0.24,
            r * 0.22
          );
        }
      }
      ctx.fillRect(cx - r * 0.16, cy + r * 0.38, r * 0.32, r * 0.46);
      break;
    }
    case 'shield': {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.9);
      ctx.lineTo(cx + r * 0.78, cy - r * 0.55);
      ctx.quadraticCurveTo(cx + r * 0.78, cy + r * 0.45, cx, cy + r * 0.95);
      ctx.quadraticCurveTo(cx - r * 0.78, cy + r * 0.45, cx - r * 0.78, cy - r * 0.55);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.32, cy + r * 0.02);
      ctx.lineTo(cx - r * 0.08, cy + r * 0.28);
      ctx.lineTo(cx + r * 0.36, cy - r * 0.22);
      ctx.stroke();
      break;
    }
    case 'star': {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rad = i % 2 === 0 ? r * 0.92 : r * 0.42;
        const ang = -Math.PI / 2 + (i * Math.PI) / 5;
        const px = cx + Math.cos(ang) * rad;
        const py = cy + Math.sin(ang) * rad;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'phone': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.55, cy - r * 0.75);
      ctx.lineTo(cx - r * 0.18, cy - r * 0.75);
      ctx.lineTo(cx - r * 0.05, cy - r * 0.35);
      ctx.lineTo(cx - r * 0.32, cy - r * 0.15);
      ctx.quadraticCurveTo(cx - r * 0.15, cy + r * 0.2, cx + r * 0.18, cy + r * 0.36);
      ctx.lineTo(cx + r * 0.38, cy + r * 0.1);
      ctx.lineTo(cx + r * 0.78, cy + r * 0.25);
      ctx.lineTo(cx + r * 0.78, cy + r * 0.62);
      ctx.quadraticCurveTo(cx + r * 0.72, cy + r * 0.85, cx + r * 0.42, cy + r * 0.82);
      ctx.quadraticCurveTo(cx - r * 0.75, cy + r * 0.62, cx - r * 0.78, cy - r * 0.48);
      ctx.quadraticCurveTo(cx - r * 0.78, cy - r * 0.75, cx - r * 0.55, cy - r * 0.75);
      ctx.stroke();
      break;
    }
    case 'map_pin': {
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.18, r * 0.58, Math.PI, 0, false);
      ctx.quadraticCurveTo(cx + r * 0.58, cy + r * 0.35, cx, cy + r * 0.9);
      ctx.quadraticCurveTo(cx - r * 0.58, cy + r * 0.35, cx - r * 0.58, cy - r * 0.18);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx, cy - r * 0.18, r * 0.2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'layers': {
      for (let i = -1; i <= 1; i++) {
        const oy = i * r * 0.45;
        ctx.beginPath();
        ctx.moveTo(cx, cy + oy - r * 0.3);
        ctx.lineTo(cx + r * 0.82, cy + oy);
        ctx.lineTo(cx, cy + oy + r * 0.3);
        ctx.lineTo(cx - r * 0.82, cy + oy);
        ctx.closePath();
        ctx.stroke();
      }
      break;
    }
    case 'sparkles': {
      const drawFourPoint = (px: number, py: number, rad: number) => {
        ctx.beginPath();
        ctx.moveTo(px, py - rad);
        ctx.quadraticCurveTo(px, py, px + rad, py);
        ctx.quadraticCurveTo(px, py, px, py + rad);
        ctx.quadraticCurveTo(px, py, px - rad, py);
        ctx.quadraticCurveTo(px, py, px, py - rad);
        ctx.fill();
      };
      drawFourPoint(cx - r * 0.15, cy + r * 0.05, r * 0.72);
      drawFourPoint(cx + r * 0.55, cy - r * 0.55, r * 0.34);
      break;
    }
    case 'check': {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.38, cy);
      ctx.lineTo(cx - r * 0.08, cy + r * 0.3);
      ctx.lineTo(cx + r * 0.42, cy - r * 0.28);
      ctx.stroke();
      break;
    }
    case 'play': {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.24, cy - r * 0.38);
      ctx.lineTo(cx + r * 0.42, cy);
      ctx.lineTo(cx - r * 0.24, cy + r * 0.38);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'flame': {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.9);
      ctx.bezierCurveTo(cx + r * 0.72, cy - r * 0.3, cx + r * 0.75, cy + r * 0.65, cx, cy + r * 0.88);
      ctx.bezierCurveTo(cx - r * 0.75, cy + r * 0.65, cx - r * 0.72, cy - r * 0.3, cx, cy - r * 0.9);
      ctx.stroke();
      break;
    }
    case 'tag': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.75, cy - r * 0.75);
      ctx.lineTo(cx + r * 0.05, cy - r * 0.75);
      ctx.lineTo(cx + r * 0.82, cy + r * 0.05);
      ctx.lineTo(cx + r * 0.05, cy + r * 0.82);
      ctx.lineTo(cx - r * 0.75, cy + r * 0.05);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - r * 0.35, cy - r * 0.35, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    // Office
    case 'briefcase': {
      ctx.strokeRect(cx - r * 0.85, cy - r * 0.42, r * 1.7, r * 1.12);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.35, cy - r * 0.42);
      ctx.lineTo(cx - r * 0.35, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.35, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.35, cy - r * 0.42);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.85, cy + r * 0.08);
      ctx.lineTo(cx + r * 0.85, cy + r * 0.08);
      ctx.stroke();
      break;
    }
    case 'file_text': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.65, cy - r * 0.88);
      ctx.lineTo(cx + r * 0.25, cy - r * 0.88);
      ctx.lineTo(cx + r * 0.65, cy - r * 0.48);
      ctx.lineTo(cx + r * 0.65, cy + r * 0.88);
      ctx.lineTo(cx - r * 0.65, cy + r * 0.88);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.32, cy - r * 0.05);
      ctx.lineTo(cx + r * 0.32, cy - r * 0.05);
      ctx.moveTo(cx - r * 0.32, cy + r * 0.3);
      ctx.lineTo(cx + r * 0.32, cy + r * 0.3);
      ctx.stroke();
      break;
    }
    case 'clipboard': {
      ctx.strokeRect(cx - r * 0.68, cy - r * 0.62, r * 1.36, r * 1.5);
      ctx.strokeRect(cx - r * 0.3, cy - r * 0.88, r * 0.6, r * 0.34);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.34, cy);
      ctx.lineTo(cx + r * 0.34, cy);
      ctx.moveTo(cx - r * 0.34, cy + r * 0.36);
      ctx.lineTo(cx + r * 0.34, cy + r * 0.36);
      ctx.stroke();
      break;
    }
    case 'calendar': {
      ctx.strokeRect(cx - r * 0.78, cy - r * 0.56, r * 1.56, r * 1.38);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.38, cy - r * 0.85);
      ctx.lineTo(cx - r * 0.38, cy - r * 0.35);
      ctx.moveTo(cx + r * 0.38, cy - r * 0.85);
      ctx.lineTo(cx + r * 0.38, cy - r * 0.35);
      ctx.moveTo(cx - r * 0.78, cy - r * 0.08);
      ctx.lineTo(cx + r * 0.78, cy - r * 0.08);
      ctx.stroke();
      break;
    }
    case 'mail': {
      ctx.strokeRect(cx - r * 0.86, cy - r * 0.58, r * 1.72, r * 1.16);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.82, cy - r * 0.52);
      ctx.lineTo(cx, cy + r * 0.12);
      ctx.lineTo(cx + r * 0.82, cy - r * 0.52);
      ctx.stroke();
      break;
    }
    case 'printer': {
      ctx.strokeRect(cx - r * 0.48, cy - r * 0.84, r * 0.96, r * 0.44);
      ctx.strokeRect(cx - r * 0.86, cy - r * 0.4, r * 1.72, r * 0.76);
      ctx.strokeRect(cx - r * 0.48, cy + r * 0.16, r * 0.96, r * 0.68);
      break;
    }
    case 'folder': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.86, cy - r * 0.65);
      ctx.lineTo(cx - r * 0.18, cy - r * 0.65);
      ctx.lineTo(cx + r * 0.05, cy - r * 0.38);
      ctx.lineTo(cx + r * 0.86, cy - r * 0.38);
      ctx.lineTo(cx + r * 0.86, cy + r * 0.68);
      ctx.lineTo(cx - r * 0.86, cy + r * 0.68);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'paperclip': {
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.58, cy - r * 0.12);
      ctx.lineTo(cx - r * 0.25, cy + r * 0.7);
      ctx.arc(cx - r * 0.42, cy + r * 0.52, r * 0.25, Math.PI * 0.25, Math.PI * 1.25);
      ctx.lineTo(cx + r * 0.36, cy - r * 0.64);
      ctx.arc(cx + r * 0.52, cy - r * 0.46, r * 0.22, -Math.PI * 0.75, Math.PI * 0.25);
      ctx.lineTo(cx - r * 0.14, cy + r * 0.22);
      ctx.stroke();
      break;
    }
    // Home
    case 'home': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.88, cy - r * 0.08);
      ctx.lineTo(cx, cy - r * 0.85);
      ctx.lineTo(cx + r * 0.88, cy - r * 0.08);
      ctx.stroke();
      ctx.strokeRect(cx - r * 0.62, cy - r * 0.08, r * 1.24, r * 0.88);
      ctx.strokeRect(cx - r * 0.2, cy + r * 0.24, r * 0.4, r * 0.56);
      break;
    }
    case 'sofa': {
      ctx.strokeRect(cx - r * 0.64, cy - r * 0.42, r * 1.28, r * 0.52);
      ctx.strokeRect(cx - r * 0.86, cy - r * 0.05, r * 1.72, r * 0.52);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.62, cy + r * 0.47);
      ctx.lineTo(cx - r * 0.62, cy + r * 0.74);
      ctx.moveTo(cx + r * 0.62, cy + r * 0.47);
      ctx.lineTo(cx + r * 0.62, cy + r * 0.74);
      ctx.stroke();
      break;
    }
    case 'bed': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.88, cy - r * 0.55);
      ctx.lineTo(cx - r * 0.88, cy + r * 0.65);
      ctx.moveTo(cx - r * 0.88, cy + r * 0.28);
      ctx.lineTo(cx + r * 0.88, cy + r * 0.28);
      ctx.lineTo(cx + r * 0.88, cy + r * 0.65);
      ctx.stroke();
      ctx.strokeRect(cx - r * 0.72, cy - r * 0.25, r * 0.58, r * 0.53);
      ctx.strokeRect(cx - r * 0.14, cy - r * 0.2, r * 0.96, r * 0.48);
      break;
    }
    case 'key': {
      ctx.beginPath();
      ctx.arc(cx - r * 0.42, cy, r * 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.02, cy);
      ctx.lineTo(cx + r * 0.85, cy);
      ctx.lineTo(cx + r * 0.85, cy + r * 0.36);
      ctx.moveTo(cx + r * 0.48, cy);
      ctx.lineTo(cx + r * 0.48, cy + r * 0.28);
      ctx.stroke();
      break;
    }
    case 'lamp': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.46, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.46, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.72, cy + r * 0.04);
      ctx.lineTo(cx - r * 0.72, cy + r * 0.04);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy + r * 0.04);
      ctx.lineTo(cx, cy + r * 0.78);
      ctx.moveTo(cx - r * 0.42, cy + r * 0.78);
      ctx.lineTo(cx + r * 0.42, cy + r * 0.78);
      ctx.stroke();
      break;
    }
    case 'trees': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.22, cy - r * 0.88);
      ctx.lineTo(cx + r * 0.32, cy + r * 0.28);
      ctx.lineTo(cx - r * 0.76, cy + r * 0.28);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.22, cy + r * 0.28);
      ctx.lineTo(cx - r * 0.22, cy + r * 0.82);
      ctx.moveTo(cx + r * 0.46, cy - r * 0.35);
      ctx.lineTo(cx + r * 0.84, cy + r * 0.38);
      ctx.lineTo(cx + r * 0.14, cy + r * 0.38);
      ctx.closePath();
      ctx.moveTo(cx + r * 0.48, cy + r * 0.38);
      ctx.lineTo(cx + r * 0.48, cy + r * 0.82);
      ctx.stroke();
      break;
    }
    case 'door': {
      ctx.strokeRect(cx - r * 0.56, cy - r * 0.84, r * 1.12, r * 1.68);
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.82, cy + r * 0.84);
      ctx.lineTo(cx + r * 0.82, cy + r * 0.84);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + r * 0.28, cy + r * 0.04, r * 0.11, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    // Business
    case 'factory': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.86, cy + r * 0.8);
      ctx.lineTo(cx - r * 0.86, cy - r * 0.28);
      ctx.lineTo(cx - r * 0.32, cy + r * 0.06);
      ctx.lineTo(cx - r * 0.32, cy - r * 0.28);
      ctx.lineTo(cx + r * 0.22, cy + r * 0.06);
      ctx.lineTo(cx + r * 0.22, cy - r * 0.82);
      ctx.lineTo(cx + r * 0.84, cy - r * 0.82);
      ctx.lineTo(cx + r * 0.84, cy + r * 0.8);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'warehouse': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.88, cy - r * 0.24);
      ctx.lineTo(cx, cy - r * 0.8);
      ctx.lineTo(cx + r * 0.88, cy - r * 0.24);
      ctx.lineTo(cx + r * 0.88, cy + r * 0.8);
      ctx.lineTo(cx - r * 0.88, cy + r * 0.8);
      ctx.closePath();
      ctx.stroke();
      ctx.strokeRect(cx - r * 0.44, cy + r * 0.04, r * 0.88, r * 0.76);
      break;
    }
    case 'store': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.84, cy - r * 0.22);
      ctx.lineTo(cx - r * 0.68, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.68, cy - r * 0.78);
      ctx.lineTo(cx + r * 0.84, cy - r * 0.22);
      ctx.closePath();
      ctx.stroke();
      ctx.strokeRect(cx - r * 0.68, cy - r * 0.22, r * 1.36, r * 0.98);
      break;
    }
    case 'handshake': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.86, cy - r * 0.1);
      ctx.lineTo(cx - r * 0.25, cy - r * 0.46);
      ctx.lineTo(cx + r * 0.35, cy - r * 0.06);
      ctx.lineTo(cx + r * 0.86, cy - r * 0.34);
      ctx.moveTo(cx - r * 0.78, cy + r * 0.24);
      ctx.lineTo(cx - r * 0.1, cy + r * 0.62);
      ctx.lineTo(cx + r * 0.78, cy + r * 0.14);
      ctx.stroke();
      break;
    }
    case 'trending_up': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.86, cy + r * 0.56);
      ctx.lineTo(cx - r * 0.22, cy - r * 0.04);
      ctx.lineTo(cx + r * 0.18, cy + r * 0.26);
      ctx.lineTo(cx + r * 0.84, cy - r * 0.54);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.36, cy - r * 0.54);
      ctx.lineTo(cx + r * 0.84, cy - r * 0.54);
      ctx.lineTo(cx + r * 0.84, cy - r * 0.06);
      ctx.stroke();
      break;
    }
    case 'truck': {
      ctx.strokeRect(cx - r * 0.88, cy - r * 0.48, r * 1.12, r * 0.96);
      ctx.beginPath();
      ctx.moveTo(cx + r * 0.24, cy - r * 0.2);
      ctx.lineTo(cx + r * 0.68, cy - r * 0.2);
      ctx.lineTo(cx + r * 0.88, cy + r * 0.12);
      ctx.lineTo(cx + r * 0.88, cy + r * 0.48);
      ctx.lineTo(cx + r * 0.24, cy + r * 0.48);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - r * 0.44, cy + r * 0.64, r * 0.2, 0, Math.PI * 2);
      ctx.arc(cx + r * 0.54, cy + r * 0.64, r * 0.2, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'package': {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.86);
      ctx.lineTo(cx + r * 0.8, cy - r * 0.42);
      ctx.lineTo(cx + r * 0.8, cy + r * 0.42);
      ctx.lineTo(cx, cy + r * 0.86);
      ctx.lineTo(cx - r * 0.8, cy + r * 0.42);
      ctx.lineTo(cx - r * 0.8, cy - r * 0.42);
      ctx.closePath();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.8, cy - r * 0.42);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + r * 0.8, cy - r * 0.42);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy + r * 0.86);
      ctx.stroke();
      break;
    }
    case 'users': {
      ctx.beginPath();
      ctx.arc(cx - r * 0.26, cy - r * 0.36, r * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - r * 0.26, cy + r * 0.72, r * 0.56, Math.PI, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx + r * 0.46, cy - r * 0.28, r * 0.24, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'globe': {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 0.4, r * 0.84, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.84, cy);
      ctx.lineTo(cx + r * 0.84, cy);
      ctx.stroke();
      break;
    }
    case 'clock': {
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.84, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx, cy - r * 0.46);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx + r * 0.36, cy + r * 0.22);
      ctx.stroke();
      break;
    }
    case 'wrench': {
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.65, cy + r * 0.65);
      ctx.lineTo(cx + r * 0.22, cy - r * 0.22);
      ctx.arc(cx + r * 0.44, cy - r * 0.44, r * 0.36, Math.PI * 0.7, Math.PI * 2.15);
      ctx.stroke();
      break;
    }
    case 'qr_code':
    default: {
      ctx.strokeRect(cx - r * 0.78, cy - r * 0.78, r * 0.62, r * 0.62);
      ctx.strokeRect(cx + r * 0.16, cy - r * 0.78, r * 0.62, r * 0.62);
      ctx.strokeRect(cx - r * 0.78, cy + r * 0.16, r * 0.62, r * 0.62);
      ctx.fillRect(cx + r * 0.22, cy + r * 0.22, r * 0.24, r * 0.24);
      ctx.fillRect(cx + r * 0.54, cy + r * 0.54, r * 0.24, r * 0.24);
      break;
    }
  }

  ctx.restore();
}

interface MeasuredLowerThirdLine {
  cfg: LowerThirdLine;
  fontSizePx: number;
  lineHeightPx: number;
  letterSpacingPx: number;
  wrappedLines: string[];
  textBlockW: number;
  textBlockH: number;
  padX: number;
  padY: number;
  outerW: number;
  outerH: number;
}

export function hasActiveTextClipAnimation(
  clip: Pick<TextClip, 'titleAnimation' | 'lowerThird' | 'captionData' | 'motionTitle'>
): boolean {
  if (clip.motionTitle) return true;
  if (clip.captionData) return false;
  if (clip.titleAnimation && clip.titleAnimation.preset !== 'none') return true;
  return Boolean(
    clip.lowerThird?.lines.some((l) => l.titleAnimation && l.titleAnimation.preset !== 'none')
  );
}

function renderLowerThirdToCanvas(
  ctx: Canvas2DContext,
  clip: TextClip,
  lt: LowerThirdConfig,
  canvasW: number,
  canvasH: number,
  effectiveOpacity = 1,
  anim?: EvaluatedTitleAnimation,
  currentTimeSec?: number
): LowerThirdLayoutMetrics {
  const scaleFactor = canvasH / 1080;
  const padX = Math.round((lt.paddingX ?? 24) * scaleFactor);
  const padY = Math.round((lt.paddingY ?? 16) * scaleFactor);
  const lineGap = Math.round((lt.lineGap ?? 8) * scaleFactor);
  const maxBoxWidth = Math.max(120, canvasW * (clip.maxWidthPercent / 100));

  const accent = lt.accentBar;
  const accentVisible = Boolean(accent?.enabled && !accent?.hidden);
  const accentInFlow = Boolean(accentVisible && !accent.independent);
  const accentThickness = accentInFlow
    ? Math.max(2, Math.round((accent.thickness ?? 6) * scaleFactor))
    : 0;
  const accentOffsetLeft =
    accentInFlow && accent.position === 'left' ? accentThickness : 0;
  const accentOffsetRight =
    accentInFlow && accent.position === 'right' ? accentThickness : 0;
  const accentOffsetTop =
    accentInFlow && accent.position === 'top' ? accentThickness : 0;
  const accentOffsetBottom =
    accentInFlow && accent.position === 'bottom' ? accentThickness : 0;

  const measureMediaSlot = (slot: LowerThirdConfig['media']) => {
    const active = Boolean(
      slot &&
        !slot.hidden &&
        slot.kind !== 'none' &&
        (slot.kind === 'icon' || Boolean(slot.pngDataUrl))
    );
    const loadedImg =
      active && slot.kind === 'png' && slot.pngDataUrl
        ? getOrLoadLowerThirdImage(slot.pngDataUrl)
        : null;
    let w = 0;
    let h = 0;
    if (active) {
      if (slot.kind === 'png') {
        if (slot.width && slot.width > 0 && slot.height && slot.height > 0) {
          w = Math.max(18, Math.round(slot.width * scaleFactor));
          h = Math.max(18, Math.round(slot.height * scaleFactor));
        } else if (slot.width && slot.width > 0) {
          w = Math.max(18, Math.round(slot.width * scaleFactor));
          const ratio =
            loadedImg && loadedImg.naturalWidth > 0
              ? loadedImg.naturalHeight / loadedImg.naturalWidth
              : 1;
          h = Math.max(18, Math.round(w * ratio));
        } else {
          const baseH = Math.max(18, Math.round((slot.size ?? 56) * scaleFactor));
          const ratio =
            loadedImg && loadedImg.naturalWidth > 0 && loadedImg.naturalHeight > 0
              ? loadedImg.naturalWidth / loadedImg.naturalHeight
              : 1;
          h = baseH;
          w = Math.max(18, Math.round(baseH * ratio));
        }
      } else {
        const iconSize = Math.max(18, Math.round((slot.size ?? 56) * scaleFactor));
        w = iconSize;
        h = iconSize;
      }
    }
    return { active, loadedImg, w, h };
  };

  const media = lt.media;
  const primaryMediaMetrics = measureMediaSlot(media);
  const hasFlowMedia = Boolean(primaryMediaMetrics.active && !media.independent);
  const mediaW = primaryMediaMetrics.w;
  const mediaH = primaryMediaMetrics.h;

  const mediaGap = hasFlowMedia
    ? Math.max(4, Math.round((media.gap ?? 14) * scaleFactor))
    : 0;

  const isFreeImage = hasFlowMedia && media.kind === 'png';
  const canvasLimitW = Math.round(canvasW * 0.98);
  const effectiveMaxBoxWidth = isFreeImage
    ? Math.max(
        maxBoxWidth,
        Math.min(
          canvasLimitW,
          mediaW +
            padX * 2 +
            accentOffsetLeft +
            accentOffsetRight +
            (media.position === 'top' ? 0 : Math.round(280 * scaleFactor) + mediaGap)
        )
      )
    : maxBoxWidth;

  const horizontalMediaReserve =
    hasFlowMedia && (media.position === 'left' || media.position === 'right')
      ? mediaW + mediaGap
      : 0;

  const availableTextMaxW = Math.max(
    60,
    effectiveMaxBoxWidth -
      padX * 2 -
      accentOffsetLeft -
      accentOffsetRight -
      horizontalMediaReserve
  );

  const visibleLines = lt.lines.filter((l) => !l.hidden);
  const measuredLines: MeasuredLowerThirdLine[] = [];

  ctx.save();
  for (const lineCfg of visibleLines) {
    const fontSizePx = Math.max(10, Math.round((lineCfg.fontSize || 32) * scaleFactor));
    const lineHeightPx = Math.round(fontSizePx * 1.28);
    const letterSpacingPx = (lineCfg.letterSpacing ?? 0) * scaleFactor;
    const rawText = (lineCfg.text || ' ').trim() === '' ? ' ' : lineCfg.text;
    const displayStr = lineCfg.uppercase ? rawText.toUpperCase() : rawText;

    ctx.font = `${lineCfg.italic ? 'italic ' : ''}${lineCfg.fontWeight || '600'} ${fontSizePx}px "${lineCfg.fontFamily || 'Be Vietnam Pro'}", "Be Vietnam Pro", sans-serif`;

    const hasLineBg = (lineCfg.lineBackgroundOpacity ?? 0) > 0.02;
    const lPadX = hasLineBg ? Math.round((lineCfg.linePaddingX ?? 12) * scaleFactor) : 0;
    const lPadY = hasLineBg ? Math.round((lineCfg.linePaddingY ?? 4) * scaleFactor) : 0;

    const lineMaxConstraint = lineCfg.independent
      ? lineCfg.customMaxWidth
        ? Math.max(60, Math.round(lineCfg.customMaxWidth * scaleFactor))
        : Math.max(120, Math.round(canvasW * 0.92))
      : availableTextMaxW;

    const wrapped = wrapLines(
      ctx,
      displayStr,
      Math.max(40, lineMaxConstraint - lPadX * 2),
      letterSpacingPx
    );

    let maxW = 0;
    for (const wLine of wrapped) {
      const w = measureLineWidth(ctx, wLine, letterSpacingPx);
      if (w > maxW) maxW = w;
    }

    const textBlockW = Math.ceil(maxW);
    const textBlockH = Math.ceil(wrapped.length * lineHeightPx);
    measuredLines.push({
      cfg: lineCfg,
      fontSizePx,
      lineHeightPx,
      letterSpacingPx,
      wrappedLines: wrapped,
      textBlockW,
      textBlockH,
      padX: lPadX,
      padY: lPadY,
      outerW: textBlockW + lPadX * 2,
      outerH: textBlockH + lPadY * 2,
    });
  }
  ctx.restore();

  const flowMeasuredLines = measuredLines.filter((m) => !m.cfg.independent);
  const textGroupW = flowMeasuredLines.reduce((m, l) => Math.max(m, l.outerW), 0);
  const textGroupH =
    flowMeasuredLines.reduce((sum, l) => sum + l.outerH, 0) +
    Math.max(0, flowMeasuredLines.length - 1) * lineGap;

  let contentW = textGroupW;
  let contentH = textGroupH;
  if (hasFlowMedia) {
    if (media.position === 'top') {
      contentW = Math.max(textGroupW, mediaW);
      contentH = mediaH + mediaGap + textGroupH;
    } else {
      contentW = mediaW + mediaGap + textGroupW;
      contentH = Math.max(textGroupH, mediaH);
    }
  }

  const rawBoxW = Math.ceil(contentW + padX * 2 + accentOffsetLeft + accentOffsetRight);
  const autoBoxW = isFreeImage
    ? Math.min(canvasLimitW, rawBoxW)
    : Math.min(maxBoxWidth, Math.max(120, rawBoxW));
  const autoBoxH = Math.max(48, Math.ceil(contentH + padY * 2 + accentOffsetTop + accentOffsetBottom));

  const centerX =
    (clip.x / 100) * canvasW +
    (anim ? anim.offsetXFraction * canvasW : 0);
  const centerY =
    (clip.y / 100) * canvasH +
    (anim ? anim.offsetYFraction * canvasH : 0);

  const hasExplicitCardDims = Boolean(
    lt.cardWidth && lt.cardWidth > 0 && lt.cardHeight && lt.cardHeight > 0
  );
  const boxW = hasExplicitCardDims
    ? Math.max(24, Math.round(lt.cardWidth! * scaleFactor))
    : autoBoxW;
  const boxH = hasExplicitCardDims
    ? Math.max(20, Math.round(lt.cardHeight! * scaleFactor))
    : autoBoxH;
  const cardCx = centerX + Math.round((lt.cardOffsetX ?? 0) * scaleFactor);
  const cardCy = centerY + Math.round((lt.cardOffsetY ?? 0) * scaleFactor);
  const boxX = Math.round(cardCx - boxW / 2);
  const boxY = Math.round(cardCy - boxH / 2);

  const flowBoxX = Math.round(centerX - autoBoxW / 2);
  const flowBoxY = Math.round(centerY - autoBoxH / 2);
  const boxRadius = Math.round((lt.borderRadius ?? 12) * scaleFactor);
  const totalRotDeg = (clip.rotation ?? 0) + (anim?.rotationDeg ?? 0);
  const rotRad = (totalRotDeg * Math.PI) / 180;
  const animScaleX = (anim?.scale ?? 1) * (anim?.scaleX ?? 1);
  const animScaleY = (anim?.scale ?? 1) * (anim?.scaleY ?? 1);
  const skewRad = ((anim?.skewXDeg ?? 0) * Math.PI) / 180;
  const animBlurPx = anim ? anim.blurPxAt1080 * scaleFactor : 0;
  const finalAlpha = Math.max(
    0,
    Math.min(1, clip.opacity * effectiveOpacity * (anim?.opacity ?? 1))
  );

  ctx.save();
  ctx.globalAlpha = finalAlpha;
  if (animBlurPx > 0.25 && 'filter' in ctx) {
    (ctx as CanvasRenderingContext2D).filter = `blur(${animBlurPx.toFixed(1)}px)`;
  }

  if (
    Math.abs(rotRad) > 0.001 ||
    Math.abs(animScaleX - 1) > 0.001 ||
    Math.abs(animScaleY - 1) > 0.001 ||
    Math.abs(skewRad) > 0.001
  ) {
    ctx.translate(centerX, centerY);
    if (Math.abs(animScaleX - 1) > 0.001 || Math.abs(animScaleY - 1) > 0.001) {
      ctx.scale(animScaleX, animScaleY);
    }
    if (Math.abs(skewRad) > 0.001) {
      ctx.transform(1, 0, Math.tan(skewRad), 1, 0, 0);
    }
    if (Math.abs(rotRad) > 0.001) {
      ctx.rotate(rotRad);
    }
    ctx.translate(-centerX, -centerY);
  }

  if (anim?.clipRevealFraction !== undefined && anim.clipRevealFraction < 0.999) {
    const pad = Math.round(20 * scaleFactor);
    applyMaskClip(
      ctx,
      anim.maskMode,
      anim.clipRevealFraction,
      boxX - pad,
      boxY - pad,
      boxW + pad * 2,
      boxH + pad * 2
    );
  }

  if (anim?.glowStrength && anim.glowStrength > 0.01) {
    const glowAlpha = Math.min(0.9, anim.glowStrength * 0.75);
    ctx.shadowColor = hexToRgba(anim.glowColor || '#5BC0BE', glowAlpha);
    ctx.shadowBlur = Math.round(22 * anim.glowStrength * scaleFactor);
  }

  const hitRects: LowerThirdHitRect[] = [];
  const cardVisible = !lt.cardHidden && !lt.cardRemoved;
  const clipDeg = clip.rotation ?? 0;

  // Inner Content Rect & Flow Media Area (for legacy non-independent items)
  const innerX = flowBoxX + accentOffsetLeft + padX;
  const innerY = flowBoxY + accentOffsetTop + padY;
  const innerW = Math.max(20, autoBoxW - accentOffsetLeft - accentOffsetRight - padX * 2);
  const innerH = Math.max(20, autoBoxH - accentOffsetTop - accentOffsetBottom - padY * 2);

  let textAreaX = innerX;
  let textAreaY = innerY;
  let textAreaW = innerW;
  let flowMx = innerX;
  let flowMy = innerY + Math.round((innerH - mediaH) / 2);

  if (hasFlowMedia && mediaW > 0 && mediaH > 0) {
    if (media.position === 'left') {
      flowMx = innerX;
      textAreaX = innerX + mediaW + mediaGap;
      textAreaW = Math.max(40, innerW - mediaW - mediaGap);
    } else if (media.position === 'right') {
      flowMx = innerX + innerW - mediaW;
      textAreaX = innerX;
      textAreaW = Math.max(40, innerW - mediaW - mediaGap);
    } else {
      flowMx =
        clip.textAlign === 'left'
          ? innerX
          : clip.textAlign === 'right'
          ? innerX + innerW - mediaW
          : innerX + Math.round((innerW - mediaW) / 2);
      flowMy = innerY;
      textAreaY = innerY + mediaH + mediaGap;
    }
    flowMx += Math.round((media.offsetX ?? 0) * scaleFactor);
    flowMy += Math.round((media.offsetY ?? 0) * scaleFactor);
  }

  const drawCardShape = (opts: {
    cardId: string;
    x: number;
    y: number;
    w: number;
    h: number;
    rotationDeg: number;
    radiusPx: number;
    backgroundColor: string;
    backgroundOpacity: number;
    secondaryBgColor?: string;
    borderColor?: string;
    borderWidth?: number;
  }) => {
    hitRects.push({
      kind: 'card',
      cardId: opts.cardId,
      x: opts.x,
      y: opts.y,
      w: opts.w,
      h: opts.h,
      rotation: clipDeg + opts.rotationDeg,
    });
    const cRad = (opts.rotationDeg * Math.PI) / 180;
    ctx.save();
    if (Math.abs(cRad) > 0.001) {
      const ccx = opts.x + opts.w / 2;
      const ccy = opts.y + opts.h / 2;
      ctx.translate(ccx, ccy);
      ctx.rotate(cRad);
      ctx.translate(-ccx, -ccy);
    }
    ctx.save();
    drawRoundedRect(ctx, opts.x, opts.y, opts.w, opts.h, opts.radiusPx);
    ctx.clip();
    if (opts.backgroundOpacity > 0.01) {
      if (opts.secondaryBgColor) {
        const grad = ctx.createLinearGradient(
          opts.x,
          opts.y,
          opts.x + opts.w,
          opts.y + opts.h
        );
        grad.addColorStop(
          0,
          hexToRgba(opts.backgroundColor || '#0B0C0E', opts.backgroundOpacity)
        );
        grad.addColorStop(1, hexToRgba(opts.secondaryBgColor, opts.backgroundOpacity));
        ctx.fillStyle = grad;
      } else {
        ctx.fillStyle = hexToRgba(
          opts.backgroundColor || '#0B0C0E',
          opts.backgroundOpacity
        );
      }
      ctx.fillRect(opts.x, opts.y, opts.w, opts.h);
    }
    ctx.restore();

    if ((opts.borderWidth ?? 0) > 0 && opts.borderColor) {
      ctx.save();
      drawRoundedRect(ctx, opts.x, opts.y, opts.w, opts.h, opts.radiusPx);
      ctx.strokeStyle = opts.borderColor;
      ctx.lineWidth = Math.max(1, (opts.borderWidth ?? 1) * scaleFactor);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  };

  const drawBaseCardLayer = () => {
    if (!cardVisible) return;
    drawCardShape({
      cardId: 'card',
      x: boxX,
      y: boxY,
      w: boxW,
      h: boxH,
      rotationDeg: lt.cardRotation ?? 0,
      radiusPx: boxRadius,
      backgroundColor: lt.backgroundColor,
      backgroundOpacity: lt.backgroundOpacity,
      secondaryBgColor: lt.secondaryBgColor,
      borderColor: lt.borderColor,
      borderWidth: lt.borderWidth,
    });
  };

  const extraCardMap = new Map((lt.extraCards ?? []).map((c) => [c.id, c]));
  const drawExtraCardLayer = (cardId: string) => {
    const c = extraCardMap.get(cardId);
    if (!c || c.hidden) return;
    const cw = Math.max(24, Math.round(c.width * scaleFactor));
    const ch = Math.max(20, Math.round(c.height * scaleFactor));
    const ccx = centerX + Math.round((c.offsetX ?? 0) * scaleFactor);
    const ccy = centerY + Math.round((c.offsetY ?? 0) * scaleFactor);
    drawCardShape({
      cardId: c.id,
      x: Math.round(ccx - cw / 2),
      y: Math.round(ccy - ch / 2),
      w: cw,
      h: ch,
      rotationDeg: c.rotation ?? 0,
      radiusPx: Math.round((c.borderRadius ?? 10) * scaleFactor),
      backgroundColor: c.backgroundColor,
      backgroundOpacity: c.backgroundOpacity,
      secondaryBgColor: c.secondaryBgColor,
      borderColor: c.borderColor,
      borderWidth: c.borderWidth,
    });
  };

  const drawBarItem = (barCfg: LowerThirdConfig['accentBar'], barId: string) => {
    if (!(barCfg?.enabled && !barCfg?.hidden)) return;
    const thickPx = Math.max(2, Math.round((barCfg.thickness ?? 6) * scaleFactor));
    if (thickPx <= 0) return;

    const barDx = Math.round((barCfg.offsetX ?? 0) * scaleFactor);
    const barDy = Math.round((barCfg.offsetY ?? 0) * scaleFactor);
    const customLenPx =
      barCfg.customLength && barCfg.customLength > 0
        ? Math.round(barCfg.customLength * scaleFactor)
        : undefined;
    const isVert = barCfg.position === 'left' || barCfg.position === 'right';

    let ax = flowBoxX;
    let ay = flowBoxY;
    let aw = autoBoxW;
    let ah = autoBoxH;

    if (barCfg.independent) {
      const lenPx = customLenPx ?? Math.round((isVert ? 96 : 240) * scaleFactor);
      aw = isVert ? thickPx : lenPx;
      ah = isVert ? lenPx : thickPx;
      ax = Math.round(centerX + barDx - aw / 2);
      ay = Math.round(centerY + barDy - ah / 2);
    } else {
      if (barCfg.position === 'left') {
        aw = thickPx;
        if (customLenPx) {
          ah = customLenPx;
          ay = flowBoxY + Math.round((autoBoxH - ah) / 2);
        }
      } else if (barCfg.position === 'right') {
        ax = flowBoxX + autoBoxW - thickPx;
        aw = thickPx;
        if (customLenPx) {
          ah = customLenPx;
          ay = flowBoxY + Math.round((autoBoxH - ah) / 2);
        }
      } else if (barCfg.position === 'top') {
        ah = thickPx;
        if (customLenPx) {
          aw = customLenPx;
          ax = flowBoxX + Math.round((autoBoxW - aw) / 2);
        }
      } else {
        ay = flowBoxY + autoBoxH - thickPx;
        ah = thickPx;
        if (customLenPx) {
          aw = customLenPx;
          ax = flowBoxX + Math.round((autoBoxW - aw) / 2);
        }
      }
      ax += barDx;
      ay += barDy;
    }

    const barDeg = barCfg.rotation ?? 0;
    const barRad = (barDeg * Math.PI) / 180;
    hitRects.push({
      kind: 'bar',
      barId,
      x: ax,
      y: ay,
      w: aw,
      h: ah,
      rotation: clipDeg + barDeg,
    });

    ctx.save();
    const barAlpha = Math.max(0, Math.min(1, barCfg.opacity ?? 1));
    if (barAlpha < 0.999) {
      ctx.globalAlpha = ctx.globalAlpha * barAlpha;
    }
    if (
      !barCfg.independent &&
      cardVisible &&
      !hasExplicitCardDims &&
      Math.abs(lt.cardOffsetX ?? 0) < 1 &&
      Math.abs(lt.cardOffsetY ?? 0) < 1 &&
      Math.abs(lt.cardRotation ?? 0) < 0.01 &&
      Math.abs(barDx) < 1 &&
      Math.abs(barDy) < 1 &&
      Math.abs(barRad) < 0.001 &&
      !customLenPx
    ) {
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, boxRadius);
      ctx.clip();
    }
    if (Math.abs(barRad) > 0.001) {
      const bcx = ax + aw / 2;
      const bcy = ay + ah / 2;
      ctx.translate(bcx, bcy);
      ctx.rotate(barRad);
      ctx.translate(-bcx, -bcy);
    }
    if (barCfg.secondaryColor) {
      const aGrad = isVert
        ? ctx.createLinearGradient(ax, ay, ax, ay + ah)
        : ctx.createLinearGradient(ax, ay, ax + aw, ay);
      aGrad.addColorStop(0, barCfg.color || '#D4A359');
      aGrad.addColorStop(1, barCfg.secondaryColor);
      ctx.fillStyle = aGrad;
    } else {
      ctx.fillStyle = barCfg.color || '#D4A359';
    }
    const barRadius = Math.round((barCfg.radius ?? 0) * scaleFactor);
    if (barRadius > 0) {
      drawRoundedRect(ctx, ax, ay, aw, ah, barRadius);
      ctx.fill();
    } else {
      ctx.fillRect(ax, ay, aw, ah);
    }
    ctx.restore();
  };

  const extraBarMap = new Map(
    (lt.extraBars ?? []).filter((b) => Boolean(b.id)).map((b) => [b.id!, b])
  );

  const drawMediaItem = (
    slot: LowerThirdConfig['media'],
    mediaId: string,
    isPrimary: boolean
  ) => {
    const mMetrics = isPrimary ? primaryMediaMetrics : measureMediaSlot(slot);
    if (!(mMetrics.active && mMetrics.w > 0 && mMetrics.h > 0)) return;
    const mw = mMetrics.w;
    const mh = mMetrics.h;

    let mx = flowMx;
    let my = flowMy;
    if (slot.independent || !isPrimary) {
      mx = Math.round(centerX + (slot.offsetX ?? 0) * scaleFactor - mw / 2);
      my = Math.round(centerY + (slot.offsetY ?? 0) * scaleFactor - mh / 2);
    }

    const mediaDeg = slot.rotation ?? 0;
    const mediaRad = (mediaDeg * Math.PI) / 180;
    hitRects.push({
      kind: 'media',
      mediaId,
      x: mx,
      y: my,
      w: mw,
      h: mh,
      rotation: clipDeg + mediaDeg,
    });

    const mediaRadius = Math.round(((slot.rounded ?? 16) / 100) * Math.min(mw, mh));

    ctx.save();
    const mediaAlpha = Math.max(0, Math.min(1, slot.opacity ?? 1));
    if (mediaAlpha < 0.999) {
      ctx.globalAlpha = ctx.globalAlpha * mediaAlpha;
    }
    if (Math.abs(mediaRad) > 0.001) {
      const mcx = mx + mw / 2;
      const mcy = my + mh / 2;
      ctx.translate(mcx, mcy);
      ctx.rotate(mediaRad);
      ctx.translate(-mcx, -mcy);
    }
    ctx.save();
    drawRoundedRect(ctx, mx, my, mw, mh, mediaRadius);
    if ((slot.bgOpacity ?? 0) > 0.01) {
      ctx.fillStyle = hexToRgba(slot.bgColor || '#D4A359', slot.bgOpacity ?? 0.18);
      ctx.fill();
    }
    ctx.clip();

    if (slot.kind === 'png' && slot.pngDataUrl) {
      const img = mMetrics.loadedImg ?? getOrLoadLowerThirdImage(slot.pngDataUrl);
      if (img) {
        const iw = img.naturalWidth || mw;
        const ih = img.naturalHeight || mh;
        const fitS = Math.max(mw / iw, mh / ih);
        const dw = iw * fitS;
        const dh = ih * fitS;
        ctx.drawImage(img, mx + (mw - dw) / 2, my + (mh - dh) / 2, dw, dh);
      }
    } else if (slot.kind === 'icon') {
      const iconDim = Math.min(mw, mh);
      drawLowerThirdVectorIcon(
        ctx,
        slot.iconId || 'award',
        mx + mw / 2,
        my + mh / 2,
        iconDim,
        slot.iconColor || '#D4A359'
      );
    }
    ctx.restore();

    if ((slot.borderWidth ?? 0) > 0 && slot.borderColor) {
      drawRoundedRect(ctx, mx, my, mw, mh, mediaRadius);
      ctx.strokeStyle = slot.borderColor;
      ctx.lineWidth = Math.max(1, (slot.borderWidth ?? 1) * scaleFactor);
      ctx.stroke();
    }
    ctx.restore();
  };

  const extraMediaMap = new Map(
    (lt.extraMedia ?? []).filter((m) => Boolean(m.id)).map((m) => [m.id!, m])
  );

  interface ComputedLineDrawItem {
    mLine: MeasuredLowerThirdLine;
    align: 'left' | 'center' | 'right';
    hasLineBg: boolean;
    finalLineX: number;
    finalLineY: number;
    finalLineW: number;
    finalLineH: number;
    bgBoxW: number;
    textAnchorX: number;
    lineDeg: number;
    lineRad: number;
  }

  const computedLines: ComputedLineDrawItem[] = (() => {
    const textBlockTotalH =
      flowMeasuredLines.reduce((sum, l) => sum + l.outerH, 0) +
      Math.max(0, flowMeasuredLines.length - 1) * lineGap;
    let lineCursorY =
      media.position === 'top' && hasFlowMedia
        ? textAreaY
        : innerY + Math.max(0, Math.round((innerH - textBlockTotalH) / 2));

    return measuredLines.map((mLine) => {
      const cfg = mLine.cfg;
      const align = cfg.textAlign || clip.textAlign || 'left';
      const hasLineBg = (cfg.lineBackgroundOpacity ?? 0) > 0.02;
      const lineDeg = cfg.rotation ?? 0;
      const lineRad = (lineDeg * Math.PI) / 180;

      if (cfg.independent) {
        const lcx = centerX + Math.round((cfg.offsetX ?? 0) * scaleFactor);
        const lcy = centerY + Math.round((cfg.offsetY ?? 0) * scaleFactor);
        const wrapLimit = cfg.customMaxWidth
          ? Math.max(60, Math.round(cfg.customMaxWidth * scaleFactor))
          : Math.max(120, Math.round(canvasW * 0.92));
        const bgBoxW = Math.min(wrapLimit, mLine.outerW);
        const finalLineW = Math.max(24, bgBoxW);
        const finalLineH = Math.max(16, mLine.outerH);
        const finalLineX = Math.round(lcx - finalLineW / 2);
        const finalLineY = Math.round(lcy - finalLineH / 2);
        let textAnchorX = finalLineX + mLine.padX;
        if (align === 'center') textAnchorX = finalLineX + finalLineW / 2;
        else if (align === 'right') textAnchorX = finalLineX + finalLineW - mLine.padX;

        return {
          mLine,
          align,
          hasLineBg,
          finalLineX,
          finalLineY,
          finalLineW,
          finalLineH,
          bgBoxW,
          textAnchorX,
          lineDeg,
          lineRad,
        };
      }

      const ldx = Math.round((cfg.offsetX ?? 0) * scaleFactor);
      const ldy = Math.round((cfg.offsetY ?? 0) * scaleFactor);

      let bgBoxX = textAreaX;
      const bgBoxW = Math.min(textAreaW, mLine.outerW);
      if (align === 'center') bgBoxX = textAreaX + (textAreaW - bgBoxW) / 2;
      else if (align === 'right') bgBoxX = textAreaX + textAreaW - bgBoxW;

      const finalLineX = bgBoxX + ldx;
      const finalLineY = lineCursorY + ldy;
      const finalLineW = Math.max(24, bgBoxW);
      const finalLineH = Math.max(16, mLine.outerH);

      let textAnchorX = textAreaX + mLine.padX + ldx;
      if (align === 'center') textAnchorX = textAreaX + textAreaW / 2 + ldx;
      else if (align === 'right') textAnchorX = textAreaX + textAreaW - mLine.padX + ldx;

      lineCursorY += mLine.outerH + lineGap;
      return {
        mLine,
        align,
        hasLineBg,
        finalLineX,
        finalLineY,
        finalLineW,
        finalLineH,
        bgBoxW,
        textAnchorX,
        lineDeg,
        lineRad,
      };
    });
  })();

  const computedLineById = new Map(computedLines.map((item) => [item.mLine.cfg.id, item]));

  const drawSingleLine = (item: ComputedLineDrawItem) => {
    const {
      mLine,
      align,
      hasLineBg,
      finalLineX,
      finalLineY,
      finalLineW,
      finalLineH,
      bgBoxW,
      textAnchorX,
      lineDeg,
      lineRad,
    } = item;
    const cfg = mLine.cfg;

    const lineAnim: EvaluatedTitleAnimation | undefined =
      currentTimeSec !== undefined &&
      cfg.titleAnimation &&
      cfg.titleAnimation.preset !== 'none'
        ? evaluateTitleAnimation(
            cfg.titleAnimation,
            currentTimeSec - clip.startTime,
            clip.duration
          )
        : undefined;

    const lAnimOffX = lineAnim ? lineAnim.offsetXFraction * canvasW : 0;
    const lAnimOffY = lineAnim ? lineAnim.offsetYFraction * canvasH : 0;
    const lAnimScaleX = lineAnim ? (lineAnim.scale ?? 1) * (lineAnim.scaleX ?? 1) : 1;
    const lAnimScaleY = lineAnim ? (lineAnim.scale ?? 1) * (lineAnim.scaleY ?? 1) : 1;
    const lAnimSkewRad = lineAnim?.skewXDeg ? (lineAnim.skewXDeg * Math.PI) / 180 : 0;
    const lAnimRotDeg = lineAnim?.rotationDeg ?? 0;
    const lAnimRotRad = (lAnimRotDeg * Math.PI) / 180;
    const totalLineDeg = lineDeg + lAnimRotDeg;
    const totalLineRad = lineRad + lAnimRotRad;
    const lAnimBlurPx = lineAnim ? lineAnim.blurPxAt1080 * scaleFactor : 0;

    const animW = Math.max(24, finalLineW * Math.max(1, Math.abs(lAnimScaleX)));
    const animH = Math.max(16, finalLineH * Math.max(1, Math.abs(lAnimScaleY)));
    hitRects.push({
      kind: 'line',
      lineId: cfg.id,
      x: finalLineX + lAnimOffX - (animW - finalLineW) / 2,
      y: finalLineY + lAnimOffY - (animH - finalLineH) / 2,
      w: animW,
      h: animH,
      rotation: clipDeg + totalLineDeg,
    });

    ctx.save();
    const lineAlpha = Math.max(0, Math.min(1, (cfg.opacity ?? 1) * (lineAnim?.opacity ?? 1)));
    if (lineAlpha < 0.999) {
      ctx.globalAlpha = ctx.globalAlpha * lineAlpha;
    }
    if (lAnimBlurPx > 0.25 && 'filter' in ctx) {
      const c2d = ctx as CanvasRenderingContext2D;
      const prevFilter = c2d.filter && c2d.filter !== 'none' ? `${c2d.filter} ` : '';
      c2d.filter = `${prevFilter}blur(${lAnimBlurPx.toFixed(1)}px)`;
    }

    if (Math.abs(lAnimOffX) > 0.01 || Math.abs(lAnimOffY) > 0.01) {
      ctx.translate(lAnimOffX, lAnimOffY);
    }

    if (
      Math.abs(totalLineRad) > 0.001 ||
      Math.abs(lAnimScaleX - 1) > 0.001 ||
      Math.abs(lAnimScaleY - 1) > 0.001 ||
      Math.abs(lAnimSkewRad) > 0.001
    ) {
      const lcx = finalLineX + finalLineW / 2;
      const lcy = finalLineY + finalLineH / 2;
      ctx.translate(lcx, lcy);
      if (Math.abs(lAnimScaleX - 1) > 0.001 || Math.abs(lAnimScaleY - 1) > 0.001) {
        ctx.scale(lAnimScaleX, lAnimScaleY);
      }
      if (Math.abs(lAnimSkewRad) > 0.001) {
        ctx.transform(1, 0, Math.tan(lAnimSkewRad), 1, 0, 0);
      }
      if (Math.abs(totalLineRad) > 0.001) {
        ctx.rotate(totalLineRad);
      }
      ctx.translate(-lcx, -lcy);
    }

    if (lineAnim?.clipRevealFraction !== undefined && lineAnim.clipRevealFraction < 0.999) {
      const clipPad = Math.max(
        Math.round(16 * scaleFactor),
        computeTextEffectPaddingPx(cfg.strokes, cfg.textShadow, scaleFactor) + 8
      );
      applyMaskClip(
        ctx,
        lineAnim.maskMode,
        lineAnim.clipRevealFraction,
        finalLineX - clipPad,
        finalLineY - clipPad,
        finalLineW + clipPad * 2,
        finalLineH + clipPad * 2
      );
    }

    if (lineAnim?.glowStrength && lineAnim.glowStrength > 0.01) {
      const glowAlpha = Math.min(0.9, lineAnim.glowStrength * 0.75);
      ctx.shadowColor = hexToRgba(lineAnim.glowColor || '#5BC0BE', glowAlpha);
      ctx.shadowBlur = Math.round(22 * lineAnim.glowStrength * scaleFactor);
    }

    if (hasLineBg) {
      ctx.save();
      ctx.fillStyle = hexToRgba(
        cfg.lineBackgroundColor || '#D4A359',
        cfg.lineBackgroundOpacity ?? 0.9
      );
      drawRoundedRect(
        ctx,
        finalLineX,
        finalLineY,
        bgBoxW,
        mLine.outerH,
        Math.round((cfg.lineRadius ?? 6) * scaleFactor)
      );
      ctx.fill();
      ctx.restore();
    }

    const lineFont = `${cfg.italic ? 'italic ' : ''}${cfg.fontWeight || '600'} ${mLine.fontSizePx}px "${cfg.fontFamily || 'Be Vietnam Pro'}", "Be Vietnam Pro", sans-serif`;
    const defaultLineShadow = !hasLineBg && (lt.cardHidden || lt.cardRemoved || lt.backgroundOpacity < 0.55);

    const activeAnimForLine = lineAnim ?? anim;
    const activeReveal = lineAnim?.revealProgress ?? anim?.revealProgress;
    let extraCharBudget =
      activeReveal !== undefined
        ? Math.max(
            0,
            Math.round(segmentGraphemes(mLine.wrappedLines.join('')).length * activeReveal)
          )
        : Infinity;
    const lineSpacingPx =
      mLine.letterSpacingPx +
      (anim ? anim.letterSpacingPxAt1080 * scaleFactor : 0) +
      (lineAnim ? lineAnim.letterSpacingPxAt1080 * scaleFactor : 0);

    let cursorTargetLineText = '';
    let cursorTargetLineY =
      finalLineY + mLine.padY + Math.round(mLine.fontSizePx * 0.08);

    mLine.wrappedLines.forEach((str, idx) => {
      let drawnStr = str;
      if (Number.isFinite(extraCharBudget)) {
        const segs = segmentGraphemes(str);
        drawnStr = sliceByGraphemes(str, extraCharBudget);
        extraCharBudget = Math.max(0, extraCharBudget - segs.length);
      }
      const yPos =
        finalLineY +
        mLine.padY +
        idx * mLine.lineHeightPx +
        Math.round(mLine.fontSizePx * 0.08);
      if (drawnStr || idx === 0) {
        cursorTargetLineText = drawnStr;
        cursorTargetLineY = yPos;
      }
      if (!drawnStr) return;
      drawStyledTextRun(ctx, {
        text: drawnStr,
        x: textAnchorX,
        y: yPos,
        align,
        baseline: 'top',
        font: lineFont,
        fillColor: cfg.color || '#F5F5F7',
        letterSpacingPx: lineSpacingPx,
        scaleFactor,
        strokes: cfg.strokes,
        textShadow: cfg.textShadow,
        defaultShadowWhenUnset: defaultLineShadow,
      });
    });

    if (lineAnim) {
      drawTypewriterCursorGlyph(
        ctx,
        lineAnim,
        cursorTargetLineText,
        textAnchorX,
        cursorTargetLineY,
        align,
        lineFont,
        mLine.fontSizePx,
        lineSpacingPx,
        cfg.color || '#F5F5F7'
      );
      drawTrimPathOverlay(
        ctx,
        lineAnim,
        finalLineX,
        finalLineY,
        finalLineW,
        finalLineH,
        scaleFactor
      );
    } else if (activeAnimForLine?.cursorStyle && activeAnimForLine.cursorStyle !== 'none') {
      const isLastLine = item === computedLines[computedLines.length - 1];
      if (isLastLine || cursorTargetLineText.length > 0) {
        drawTypewriterCursorGlyph(
          ctx,
          activeAnimForLine,
          cursorTargetLineText,
          textAnchorX,
          cursorTargetLineY,
          align,
          lineFont,
          mLine.fontSizePx,
          lineSpacingPx,
          cfg.color || '#F5F5F7'
        );
      }
    }
    ctx.restore();
  };

  const defaultOrder: LowerThirdLayerGroup[] = ['bar', 'media', 'lines'];
  const requestedOrder = lt.layerOrder?.length ? lt.layerOrder : defaultOrder;
  const resolvedOrder: LowerThirdLayerGroup[] = [
    ...requestedOrder,
    ...defaultOrder.filter((k) => !requestedOrder.includes(k)),
  ];

  const defaultNonCardItems: string[] = [];
  for (const g of resolvedOrder) {
    if (g === 'bar') {
      defaultNonCardItems.push('bar');
      (lt.extraBars ?? []).forEach((b) => {
        if (b.id) defaultNonCardItems.push(b.id);
      });
    } else if (g === 'media') {
      defaultNonCardItems.push('media');
      (lt.extraMedia ?? []).forEach((m) => {
        if (m.id) defaultNonCardItems.push(m.id);
      });
    } else {
      for (const cl of computedLines) defaultNonCardItems.push(cl.mLine.cfg.id);
    }
  }
  const cardBackDefaults: string[] = [
    ...(!lt.cardRemoved ? ['card'] : []),
    ...(lt.extraCards ?? []).map((c) => c.id),
  ];
  const allDefaultItems = [...cardBackDefaults, ...defaultNonCardItems];

  const orderedItems = (() => {
    if (!lt.itemLayerOrder?.length) return allDefaultItems;
    const validSet = new Set(allDefaultItems);
    const missingCards = cardBackDefaults.filter((k) => !lt.itemLayerOrder!.includes(k));
    const missingOthers = defaultNonCardItems.filter((k) => !lt.itemLayerOrder!.includes(k));
    return [
      ...missingCards,
      ...lt.itemLayerOrder.filter((k) => validSet.has(k)),
      ...missingOthers,
    ];
  })();

  for (const key of orderedItems) {
    if (key === 'card') {
      drawBaseCardLayer();
    } else if (extraCardMap.has(key)) {
      drawExtraCardLayer(key);
    } else if (key === 'bar') {
      drawBarItem(accent, 'bar');
    } else if (extraBarMap.has(key)) {
      drawBarItem(extraBarMap.get(key)!, key);
    } else if (key === 'media') {
      drawMediaItem(media, 'media', true);
    } else if (extraMediaMap.has(key)) {
      drawMediaItem(extraMediaMap.get(key)!, key, false);
    } else {
      const lineItem = computedLineById.get(key);
      if (lineItem) drawSingleLine(lineItem);
    }
  }

  if (anim?.trimPathMode && anim.trimPathMode !== 'none') {
    drawTrimPathOverlay(ctx, anim, boxX, boxY, boxW, boxH, scaleFactor);
  }

  ctx.restore();

  // Compute overall AABB including global rotation and rotated/dragged sub-objects so export cropping never clips
  let minX = cardVisible ? boxX : centerX - 60;
  let minY = cardVisible ? boxY : centerY - 30;
  let maxX = cardVisible ? boxX + boxW : centerX + 60;
  let maxY = cardVisible ? boxY + boxH : centerY + 30;
  if (cardVisible) {
    const cardBox = computeRotatedAABB(boxX, boxY, boxW, boxH, centerX, centerY, rotRad);
    minX = cardBox.minX;
    minY = cardBox.minY;
    maxX = cardBox.maxX;
    maxY = cardBox.maxY;
  } else if (hitRects.length > 0) {
    minX = Infinity;
    minY = Infinity;
    maxX = -Infinity;
    maxY = -Infinity;
  }

  let unrotMinX = cardVisible ? boxX : Infinity;
  let unrotMinY = cardVisible ? boxY : Infinity;
  let unrotMaxX = cardVisible ? boxX + boxW : -Infinity;
  let unrotMaxY = cardVisible ? boxY + boxH : -Infinity;

  for (const r of hitRects) {
    if (r.x < unrotMinX) unrotMinX = r.x;
    if (r.y < unrotMinY) unrotMinY = r.y;
    if (r.x + r.w > unrotMaxX) unrotMaxX = r.x + r.w;
    if (r.y + r.h > unrotMaxY) unrotMaxY = r.y + r.h;

    const localRotRad = (((r.rotation ?? clipDeg) - clipDeg) * Math.PI) / 180;
    const localBox = computeRotatedAABB(
      r.x,
      r.y,
      r.w,
      r.h,
      r.x + r.w / 2,
      r.y + r.h / 2,
      localRotRad
    );
    const outerBox = computeRotatedAABB(
      localBox.minX,
      localBox.minY,
      localBox.maxX - localBox.minX,
      localBox.maxY - localBox.minY,
      centerX,
      centerY,
      rotRad
    );
    if (outerBox.minX < minX) minX = outerBox.minX;
    if (outerBox.minY < minY) minY = outerBox.minY;
    if (outerBox.maxX > maxX) maxX = outerBox.maxX;
    if (outerBox.maxY > maxY) maxY = outerBox.maxY;
  }

  if (!Number.isFinite(minX)) {
    minX = Math.round(centerX - 60);
    minY = Math.round(centerY - 30);
    maxX = Math.round(centerX + 60);
    maxY = Math.round(centerY + 30);
  }
  const hasUnrotUnion = Number.isFinite(unrotMinX) && Number.isFinite(unrotMaxX);
  const coreW = hasUnrotUnion ? Math.max(24, unrotMaxX - unrotMinX) : boxW;
  const coreH = hasUnrotUnion ? Math.max(20, unrotMaxY - unrotMinY) : boxH;
  const coreLocalCx = hasUnrotUnion ? (unrotMinX + unrotMaxX) / 2 : centerX;
  const coreLocalCy = hasUnrotUnion ? (unrotMinY + unrotMaxY) / 2 : centerY;
  const cosC = Math.cos(rotRad);
  const sinC = Math.sin(rotRad);
  const coreCx = centerX + (coreLocalCx - centerX) * cosC - (coreLocalCy - centerY) * sinC;
  const coreCy = centerY + (coreLocalCx - centerX) * sinC + (coreLocalCy - centerY) * cosC;

  return {
    boxX: minX,
    boxY: minY,
    boxW: maxX - minX,
    boxH: maxY - minY,
    coreCx,
    coreCy,
    coreW,
    coreH,
    coreRotation: clipDeg,
    hitRects,
  };
}

export function renderLowerThirdWithLayout(
  ctx: CanvasRenderingContext2D,
  clip: TextClip,
  canvasW: number,
  canvasH: number,
  effectiveOpacity = 1,
  currentTimeSec?: number
): LowerThirdLayoutMetrics {
  const anim =
    currentTimeSec !== undefined &&
    clip.titleAnimation &&
    clip.titleAnimation.preset !== 'none'
      ? evaluateTitleAnimation(
          clip.titleAnimation,
          currentTimeSec - clip.startTime,
          clip.duration
        )
      : undefined;
  if (clip.lowerThird && clip.lowerThird.lines.length > 0) {
    return renderLowerThirdToCanvas(
      ctx,
      clip,
      clip.lowerThird,
      canvasW,
      canvasH,
      effectiveOpacity,
      anim,
      currentTimeSec
    );
  }
  const metrics = renderTextClipToCanvas(
    ctx,
    clip,
    canvasW,
    canvasH,
    effectiveOpacity,
    currentTimeSec
  );
  return {
    ...metrics,
    hitRects: [
      {
        kind: 'card',
        x: metrics.boxX,
        y: metrics.boxY,
        w: metrics.boxW,
        h: metrics.boxH,
        rotation: clip.rotation ?? 0,
      },
    ],
  };
}

/**
 * Renders a TextClip onto a target canvas of dimensions (canvasW, canvasH).
 * Used identically by BOTH the real-time Preview Canvas AND the FFmpeg/WebCodecs PNG overlay generator,
 * guaranteeing 100% WYSIWYG Vietnamese diacritics, fonts, Lower-Thirds, PNGs, icons, and backdrop boxes.
 */
export function renderTextClipToCanvas(
  ctx: Canvas2DContext,
  clip: TextClip,
  canvasW: number,
  canvasH: number,
  effectiveOpacity = 1,
  currentTimeSec?: number
): TextBoxMetrics {
  if (clip.motionTitle) {
    const payload = clip.motionTitle;
    if (typeof Image !== 'undefined') {
      const missing = collectPayloadImageSources(payload).some(
        (src) => !getCachedMotionTitleImage(src)
      );
      if (missing) {
        void preloadMotionTitlePayloadAssets(payload).then(() => {
          notifyLowerThirdImages();
        });
      }
    }
    const tplDur = Math.max(
      0.2,
      payload.userDurationSec ||
        payload.motionGraphicSnapshot?.durationSec ||
        payload.templateSnapshot.duration ||
        4
    );
    const clipDur = Math.max(0.2, clip.duration || tplDur);
    const rawLocal =
      currentTimeSec !== undefined ? Math.max(0, currentTimeSec - clip.startTime) : tplDur * 0.5;
    const localTimeSec =
      payload.userDurationSec || Math.abs(clipDur - tplDur) < 0.05
        ? rawLocal
        : (rawLocal / clipDur) * tplDur;

    const cx = ((clip.x ?? 50) / 100) * canvasW;
    const cy = ((clip.y ?? 50) / 100) * canvasH;
    const scalePct =
      typeof clip.scale === 'number' && Number.isFinite(clip.scale)
        ? Math.max(10, Math.min(250, clip.scale))
        : 100;
    const scaleNorm = scalePct / 100;
    const rotDeg = clip.rotation ?? 0;
    const rotRad = (rotDeg * Math.PI) / 180;
    const hasSpatialTransform =
      Math.abs(cx - canvasW * 0.5) > 0.5 ||
      Math.abs(cy - canvasH * 0.5) > 0.5 ||
      Math.abs(scaleNorm - 1) > 0.002 ||
      Math.abs(rotRad) > 0.001;

    if (hasSpatialTransform) {
      ctx.save();
      ctx.translate(cx, cy);
      if (Math.abs(rotRad) > 0.001) {
        ctx.rotate(rotRad);
      }
      if (Math.abs(scaleNorm - 1) > 0.002) {
        ctx.scale(scaleNorm, scaleNorm);
      }
      ctx.translate(-canvasW * 0.5, -canvasH * 0.5);
    }
    renderMotionTitleAtTime(ctx, payload, canvasW, canvasH, localTimeSec, {
      masterOpacity: Math.max(0, Math.min(1, effectiveOpacity * (clip.opacity ?? 1))),
      forceTransparentBg: Boolean(payload.forceTransparentBg),
    });
    if (hasSpatialTransform) {
      ctx.restore();
    }

    const coreW = canvasW * scaleNorm;
    const coreH = canvasH * scaleNorm;
    const baseLeft = cx - coreW * 0.5;
    const baseTop = cy - coreH * 0.5;
    if (Math.abs(rotRad) > 0.001) {
      const aabb = computeRotatedAABB(baseLeft, baseTop, coreW, coreH, cx, cy, rotRad);
      return {
        boxX: aabb.minX,
        boxY: aabb.minY,
        boxW: aabb.maxX - aabb.minX,
        boxH: aabb.maxY - aabb.minY,
        coreCx: cx,
        coreCy: cy,
        coreW,
        coreH,
        coreRotation: rotDeg,
      };
    }
    return {
      boxX: baseLeft,
      boxY: baseTop,
      boxW: coreW,
      boxH: coreH,
      coreCx: cx,
      coreCy: cy,
      coreW,
      coreH,
      coreRotation: rotDeg,
    };
  }

  if (clip.captionData) {
    return renderSubtitleClipToCanvas(
      ctx as CanvasRenderingContext2D,
      clip,
      canvasW,
      canvasH,
      effectiveOpacity,
      currentTimeSec
    );
  }

  const hasAnim = Boolean(
    clip.titleAnimation && clip.titleAnimation.preset !== 'none'
  );
  const anim: EvaluatedTitleAnimation | undefined =
    hasAnim && currentTimeSec !== undefined
      ? evaluateTitleAnimation(
          clip.titleAnimation,
          currentTimeSec - clip.startTime,
          clip.duration
        )
      : undefined;

  if (clip.lowerThird && clip.lowerThird.lines.length > 0) {
    return renderLowerThirdToCanvas(
      ctx,
      clip,
      clip.lowerThird,
      canvasW,
      canvasH,
      effectiveOpacity,
      anim,
      currentTimeSec
    );
  }

  const scaleFactor = canvasH / 1080;
  const fontSizePx = Math.max(12, Math.round(clip.fontSize * scaleFactor));
  const lineHeight = Math.round(fontSizePx * 1.32);
  const padX = Math.round(fontSizePx * 0.55);
  const padY = Math.round(fontSizePx * 0.35);

  const animOpacity = anim ? anim.opacity : 1;
  const animScaleX = (anim?.scale ?? 1) * (anim?.scaleX ?? 1);
  const animScaleY = (anim?.scale ?? 1) * (anim?.scaleY ?? 1);
  const skewRad = ((anim?.skewXDeg ?? 0) * Math.PI) / 180;
  const animBlurPx = anim ? anim.blurPxAt1080 * scaleFactor : 0;
  const animSpacingPx = anim ? anim.letterSpacingPxAt1080 * scaleFactor : 0;

  ctx.save();
  if ('imageSmoothingEnabled' in ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }
  ctx.globalAlpha = Math.max(
    0,
    Math.min(1, clip.opacity * effectiveOpacity * animOpacity)
  );
  if (animBlurPx > 0.25 && 'filter' in ctx) {
    (ctx as CanvasRenderingContext2D).filter = `blur(${animBlurPx.toFixed(1)}px)`;
  }
  ctx.font = `${clip.fontWeight} ${fontSizePx}px "${clip.fontFamily}", "Be Vietnam Pro", sans-serif`;
  ctx.textBaseline = 'top';

  const maxBoxWidth = Math.max(80, canvasW * (clip.maxWidthPercent / 100));
  const fullNormalizedText = (clip.text || ' ').normalize('NFC');
  const lines = wrapLines(ctx, fullNormalizedText, maxBoxWidth - padX * 2, animSpacingPx);

  let measuredMaxLineW = 0;
  for (const line of lines) {
    const w = measureLineWidth(ctx, line, animSpacingPx);
    if (w > measuredMaxLineW) measuredMaxLineW = w;
  }

  const boxW = Math.min(maxBoxWidth, Math.ceil(measuredMaxLineW + padX * 2));
  const boxH = Math.ceil(lines.length * lineHeight + padY * 2);

  const anchorXPct = clip.titleAnimation?.positionX ?? clip.x;
  const anchorYPct = clip.titleAnimation?.positionY ?? clip.y;
  const centerX =
    (anchorXPct / 100) * canvasW + (anim ? anim.offsetXFraction * canvasW : 0);
  const centerY =
    (anchorYPct / 100) * canvasH + (anim ? anim.offsetYFraction * canvasH : 0);
  const boxX = Math.round(centerX - boxW / 2);
  const boxY = Math.round(centerY - boxH / 2);
  const rotRad = (((clip.rotation ?? 0) + (anim?.rotationDeg ?? 0)) * Math.PI) / 180;

  if (
    Math.abs(rotRad) > 0.001 ||
    Math.abs(animScaleX - 1) > 0.001 ||
    Math.abs(animScaleY - 1) > 0.001 ||
    Math.abs(skewRad) > 0.001
  ) {
    ctx.translate(centerX, centerY);
    if (Math.abs(animScaleX - 1) > 0.001 || Math.abs(animScaleY - 1) > 0.001) {
      ctx.scale(animScaleX, animScaleY);
    }
    if (Math.abs(skewRad) > 0.001) {
      ctx.transform(1, 0, Math.tan(skewRad), 1, 0, 0);
    }
    if (Math.abs(rotRad) > 0.001) {
      ctx.rotate(rotRad);
    }
    ctx.translate(-centerX, -centerY);
  }

  if (anim?.clipRevealFraction !== undefined && anim.clipRevealFraction < 0.999) {
    const pad = Math.round(18 * scaleFactor);
    applyMaskClip(
      ctx,
      anim.maskMode,
      anim.clipRevealFraction,
      boxX - pad,
      boxY - pad,
      boxW + pad * 2,
      boxH + pad * 2
    );
  }

  if (anim?.glowStrength && anim.glowStrength > 0.01) {
    const glowAlpha = Math.min(0.9, anim.glowStrength * 0.75);
    ctx.shadowColor = hexToRgba(anim.glowColor || '#5BC0BE', glowAlpha);
    ctx.shadowBlur = Math.round(22 * anim.glowStrength * scaleFactor);
  }

  // Backdrop scrim box
  if (clip.backgroundOpacity > 0.01) {
    ctx.fillStyle = hexToRgba(clip.backgroundColor || '#0B0C0E', clip.backgroundOpacity);
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(10 * scaleFactor));
    ctx.fill();
  }

  const plainFont = `${clip.fontWeight} ${fontSizePx}px "${clip.fontFamily}", "Be Vietnam Pro", sans-serif`;

  let textAnchorX = boxX + boxW / 2;
  if (clip.textAlign === 'left') textAnchorX = boxX + padX;
  else if (clip.textAlign === 'right') textAnchorX = boxX + boxW - padX;

  const totalGraphemes = segmentGraphemes(lines.join('')).length;
  let remainingGraphemes =
    anim?.revealProgress !== undefined
      ? Math.max(0, Math.round(totalGraphemes * anim.revealProgress))
      : Infinity;

  let cursorLineText = '';
  let cursorLineY = boxY + padY + Math.round(fontSizePx * 0.1);

  lines.forEach((line, idx) => {
    let drawnLine = line;
    if (Number.isFinite(remainingGraphemes)) {
      const segLen = segmentGraphemes(line).length;
      drawnLine = sliceByGraphemes(line, remainingGraphemes);
      remainingGraphemes = Math.max(0, remainingGraphemes - segLen);
    }
    const lineY = boxY + padY + idx * lineHeight + Math.round(fontSizePx * 0.1);
    if (drawnLine || idx === 0) {
      cursorLineText = drawnLine;
      cursorLineY = lineY;
    }
    if (!drawnLine) return;
    drawStyledTextRun(ctx, {
      text: drawnLine,
      x: textAnchorX,
      y: lineY,
      align: clip.textAlign,
      baseline: 'top',
      font: plainFont,
      fillColor: clip.color || '#F5F5F7',
      letterSpacingPx: animSpacingPx,
      scaleFactor,
      strokes: clip.strokes,
      textShadow: clip.textShadow,
      defaultShadowWhenUnset: true,
    });
  });

  if (anim) {
    drawTypewriterCursorGlyph(
      ctx,
      anim,
      cursorLineText,
      textAnchorX,
      cursorLineY,
      clip.textAlign,
      plainFont,
      fontSizePx,
      animSpacingPx,
      clip.color || '#F5F5F7'
    );
    drawTrimPathOverlay(ctx, anim, boxX, boxY, boxW, boxH, scaleFactor);
  }

  ctx.restore();

  if (Math.abs(rotRad) > 0.001) {
    const aabb = computeRotatedAABB(boxX, boxY, boxW, boxH, centerX, centerY, rotRad);
    return {
      boxX: aabb.minX,
      boxY: aabb.minY,
      boxW: aabb.maxX - aabb.minX,
      boxH: aabb.maxY - aabb.minY,
      coreCx: centerX,
      coreCy: centerY,
      coreW: boxW,
      coreH: boxH,
      coreRotation: clip.rotation ?? 0,
    };
  }

  return {
    boxX,
    boxY,
    boxW,
    boxH,
    coreCx: centerX,
    coreCy: centerY,
    coreW: boxW,
    coreH: boxH,
    coreRotation: clip.rotation ?? 0,
  };
}

export function getOverlayRect(
  clip: OverlayClip,
  naturalW: number,
  naturalH: number,
  canvasW: number,
  canvasH: number
): { x: number; y: number; w: number; h: number } {
  const safeW = Math.max(1, naturalW);
  const safeH = Math.max(1, naturalH);
  const w = Math.max(16, Math.round((clip.scale / 100) * canvasW));
  const h = Math.max(16, Math.round((w * safeH) / safeW));
  const centerX = (clip.x / 100) * canvasW;
  const centerY = (clip.y / 100) * canvasH;
  return {
    x: Math.round(centerX - w / 2),
    y: Math.round(centerY - h / 2),
    w,
    h,
  };
}

/**
 * Generates an exact-resolution transparent RGBA PNG Blob for a TextClip
 * so FFmpeg.wasm can composite it directly onto the output MP4.
 */
export async function renderTextClipToPngBlob(
  clip: TextClip,
  exportW: number,
  exportH: number
): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }
  await preloadLowerThirdClipImages(clip);
  const canvas = document.createElement('canvas');
  canvas.width = exportW;
  canvas.height = exportH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không thể khởi tạo Canvas 2D để kết xuất chữ.');

  ctx.clearRect(0, 0, exportW, exportH);
  renderTextClipToCanvas(ctx, clip, exportW, exportH, 1);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) reject(new Error('Không thể tạo ảnh overlay chữ.'));
      else resolve(blob);
    }, 'image/png');
  });
}

/**
 * Renders a TextClip into a tightly cropped transparent PNG matching only its bounding box
 * (+ shadow margin), dramatically speeding up FFmpeg.wasm per-frame alpha compositing.
 */
export async function renderTextClipToCroppedPngBlob(
  clip: TextClip,
  exportW: number,
  exportH: number,
  currentTimeSec?: number
): Promise<{ blob: Blob; x: number; y: number; w: number; h: number }> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }
  await preloadLowerThirdClipImages(clip);

  const fullCanvas = document.createElement('canvas');
  fullCanvas.width = exportW;
  fullCanvas.height = exportH;
  const fullCtx = fullCanvas.getContext('2d');
  if (!fullCtx) throw new Error('Không thể khởi tạo Canvas 2D để kết xuất chữ.');

  fullCtx.clearRect(0, 0, exportW, exportH);
  const metrics = renderTextClipToCanvas(
    fullCtx,
    clip,
    exportW,
    exportH,
    1,
    currentTimeSec
  );

  const exportScaleFactor = exportH / 1080;
  let effectMargin = computeTextEffectPaddingPx(
    clip.strokes ?? clip.captionData?.strokes,
    clip.textShadow ?? clip.captionData?.textShadow,
    exportScaleFactor
  );
  if (clip.lowerThird?.lines) {
    for (const ln of clip.lowerThird.lines) {
      effectMargin = Math.max(
        effectMargin,
        computeTextEffectPaddingPx(ln.strokes, ln.textShadow, exportScaleFactor)
      );
    }
  }
  const margin = Math.max(
    Math.max(8, Math.round(exportScaleFactor * 16)),
    effectMargin + 8
  );
  const cropX = Math.max(0, metrics.boxX - margin);
  const cropY = Math.max(0, metrics.boxY - margin);
  const right = Math.min(exportW, metrics.boxX + metrics.boxW + margin);
  const bottom = Math.min(exportH, metrics.boxY + metrics.boxH + margin);

  // Ensure even dimensions >= 2 for clean YUV420 overlay alignment
  let cropW = Math.max(2, right - cropX);
  let cropH = Math.max(2, bottom - cropY);
  if (cropW % 2 !== 0 && cropX + cropW + 1 <= exportW) cropW += 1;
  else if (cropW % 2 !== 0 && cropW > 2) cropW -= 1;
  if (cropH % 2 !== 0 && cropY + cropH + 1 <= exportH) cropH += 1;
  else if (cropH % 2 !== 0 && cropH > 2) cropH -= 1;

  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = cropW;
  croppedCanvas.height = cropH;
  const croppedCtx = croppedCanvas.getContext('2d');
  if (!croppedCtx) throw new Error('Không thể khởi tạo Canvas cắt vùng chữ.');

  croppedCtx.drawImage(
    fullCanvas,
    cropX,
    cropY,
    cropW,
    cropH,
    0,
    0,
    cropW,
    cropH
  );

  const blob = await new Promise<Blob>((resolve, reject) => {
    croppedCanvas.toBlob((b) => {
      if (!b) reject(new Error('Không thể tạo ảnh PNG vùng chữ.'));
      else resolve(b);
    }, 'image/png');
  });

  return { blob, x: cropX, y: cropY, w: cropW, h: cropH };
}

/**
 * Renders deterministic frame PNGs for an animated TextClip with a shared even-dimension bounding box
 * so FFmpeg image2 overlay produces identical motion, blur, letter-spacing, and typewriter frames
 * as the Canvas2D preview and WebCodecs export.
 */
export async function renderAnimatedTextClipFramesForFFmpeg(
  clip: TextClip,
  exportW: number,
  exportH: number,
  fps: number,
  onProgress?: (frameIdx: number, totalFrames: number) => void
): Promise<{
  frames: Blob[];
  x: number;
  y: number;
  w: number;
  h: number;
}> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready;
    } catch {
      // ignore
    }
  }
  await preloadLowerThirdClipImages(clip);

  const dur = Math.max(0.1, clip.duration);
  const totalFrames = Math.max(1, Math.round(dur * fps));
  const exportScaleFactor = exportH / 1080;

  // Measure worst-case bounding box by sampling key animation states
  const probeCanvas = document.createElement('canvas');
  probeCanvas.width = exportW;
  probeCanvas.height = exportH;
  const probeCtx = probeCanvas.getContext('2d');
  if (!probeCtx) throw new Error('Không thể khởi tạo Canvas 2D cho hiệu ứng tiêu đề.');

  let minX = exportW;
  let minY = exportH;
  let maxX = 0;
  let maxY = 0;
  const sampleFractions = [0, 0.08, 0.25, 0.5, 0.85, 1];
  for (const f of sampleFractions) {
    probeCtx.clearRect(0, 0, exportW, exportH);
    const m = renderTextClipToCanvas(
      probeCtx,
      clip,
      exportW,
      exportH,
      1,
      clip.startTime + f * dur
    );
    minX = Math.min(minX, m.boxX);
    minY = Math.min(minY, m.boxY);
    maxX = Math.max(maxX, m.boxX + m.boxW);
    maxY = Math.max(maxY, m.boxY + m.boxH);
  }

  let effectMargin = computeTextEffectPaddingPx(
    clip.strokes ?? clip.captionData?.strokes,
    clip.textShadow ?? clip.captionData?.textShadow,
    exportScaleFactor
  );
  if (clip.lowerThird?.lines) {
    for (const ln of clip.lowerThird.lines) {
      effectMargin = Math.max(
        effectMargin,
        computeTextEffectPaddingPx(ln.strokes, ln.textShadow, exportScaleFactor)
      );
    }
  }
  const allAnimConfigs = [
    clip.titleAnimation,
    ...(clip.lowerThird?.lines.map((l) => l.titleAnimation) ?? []),
  ].filter((a): a is NonNullable<typeof a> => Boolean(a && a.preset !== 'none'));
  const maxAnimBlur = allAnimConfigs.reduce((m, a) => Math.max(m, a.maxBlurPx ?? 24), 0);
  const maxSlidePct = allAnimConfigs.reduce((m, a) => Math.max(m, a.slideDistancePct ?? 8), 0);
  const maxEndScale = allAnimConfigs.reduce((m, a) => Math.max(m, a.endScale ?? 1.1), 1);

  const blurPad = Math.ceil(maxAnimBlur * exportScaleFactor);
  const slidePad = Math.ceil((maxSlidePct / 100) * exportH);
  const zoomPad = Math.ceil(Math.max(0, maxEndScale - 1) * (maxX - minX) * 0.6);
  const rotPad = Math.ceil(Math.max(maxX - minX, maxY - minY) * 0.14);
  const margin = Math.max(
    Math.round(exportScaleFactor * 20),
    effectMargin + blurPad + slidePad + zoomPad + rotPad + 12
  );

  const cropX = Math.max(0, minX - margin);
  const cropY = Math.max(0, minY - margin);
  const right = Math.min(exportW, maxX + margin);
  const bottom = Math.min(exportH, maxY + margin);

  let cropW = Math.max(2, right - cropX);
  let cropH = Math.max(2, bottom - cropY);
  if (cropW % 2 !== 0 && cropX + cropW + 1 <= exportW) cropW += 1;
  else if (cropW % 2 !== 0 && cropW > 2) cropW -= 1;
  if (cropH % 2 !== 0 && cropY + cropH + 1 <= exportH) cropH += 1;
  else if (cropH % 2 !== 0 && cropH > 2) cropH -= 1;

  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = cropW;
  croppedCanvas.height = cropH;
  const croppedCtx = croppedCanvas.getContext('2d');
  if (!croppedCtx) throw new Error('Không thể khởi tạo Canvas khung chữ động.');

  const frames: Blob[] = [];
  for (let i = 0; i < totalFrames; i++) {
    const t = clip.startTime + (i + 0.5) / fps;
    probeCtx.clearRect(0, 0, exportW, exportH);
    renderTextClipToCanvas(probeCtx, clip, exportW, exportH, 1, t);

    croppedCtx.clearRect(0, 0, cropW, cropH);
    croppedCtx.drawImage(
      probeCanvas,
      cropX,
      cropY,
      cropW,
      cropH,
      0,
      0,
      cropW,
      cropH
    );

    const blob = await new Promise<Blob>((resolve, reject) => {
      croppedCanvas.toBlob((b) => {
        if (!b) reject(new Error('Không thể tạo frame PNG hiệu ứng chữ.'));
        else resolve(b);
      }, 'image/png');
    });
    frames.push(blob);
    onProgress?.(i + 1, totalFrames);
  }

  return { frames, x: cropX, y: cropY, w: cropW, h: cropH };
}

/**
 * Normalizes any image/logo Blob (PNG, JPG, WebP, SVG) into a crisp RGBA PNG Blob
 * scaled to exact overlay dimensions with clip opacity baked in, ready for FFmpeg overlay.
 */
export async function renderOverlayToNormalizedPngBlob(
  sourceBlob: Blob,
  clip: OverlayClip,
  exportW: number,
  exportH: number
): Promise<{ blob: Blob; x: number; y: number; w: number; h: number }> {
  const url = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể giải mã hình ảnh/logo overlay.'));
      el.src = url;
    });

    const rect = getOverlayRect(
      clip,
      img.naturalWidth || 400,
      img.naturalHeight || 400,
      exportW,
      exportH
    );

    const canvas = document.createElement('canvas');
    canvas.width = rect.w;
    canvas.height = rect.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Không thể khởi tạo Canvas cho lớp hình ảnh.');

    ctx.clearRect(0, 0, rect.w, rect.h);
    ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity));
    ctx.drawImage(img, 0, 0, rect.w, rect.h);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((b) => {
        if (!b) reject(new Error('Không thể tạo PNG overlay cho logo.'));
        else resolve(b);
      }, 'image/png');
    });

    return { blob, x: rect.x, y: rect.y, w: rect.w, h: rect.h };
  } finally {
    URL.revokeObjectURL(url);
  }
}
