import type { DecodedMotionPhoto, LoadedMotionAssets } from '../../motion-studio/motionAssetAdapter';
import {
  MotionSlotImageOverride,
  renderMotionScene2D,
} from '../../motion-studio/engine/motionRenderer2D';
import { evaluateMotionScene } from '../../motion-studio/engine/motionSceneEvaluator';
import type { MotionTemplateDefinition } from '../../motion-studio/types';
import {
  MotionCanvasBackground,
  MotionGradientConfig,
  MotionLayerStyle,
  MotionMaskMode,
  MotionShapePreset,
  MotionTexturePreset,
  MotionTitleClipPayload,
  MotionTitleImageSlotRenderData,
  MotionTitleLayer,
  MotionTitleTemplate,
  MotionUserLayerOverride,
} from '../types';
import { EvaluatedLayerState, evaluateMotionTitleScene } from './animationEvaluator';
import { clamp, evaluateEasing, lerp } from './easing';
import { resolveFontWithFallback } from './fontLibrary';
import {
  Canvas2DLikeContext,
  layoutMotionText,
  splitGraphemes,
} from './typographyEngine';

export interface SerializedMotionTitleImage {
  key: string;
  mimeType: string;
  buffer: ArrayBuffer;
}

export interface MotionTitleRenderOptions {
  /** Override background rendering (e.g. force transparent when overlaying on video timeline) */
  forceTransparentBg?: boolean;
  /** Draw 5%/10% Safe Area guides (Admin / Studio preview) */
  showSafeArea?: boolean;
  /** Highlight a selected layer box in Admin Designer */
  selectedLayerId?: string | null;
  /** Master clip opacity multiplier (0..1) */
  masterOpacity?: number;
}

type DecodedCanvasImage = HTMLImageElement | ImageBitmap;

const runtimeImageCache = new Map<string, DecodedCanvasImage>();
const pendingImageLoads = new Map<string, Promise<DecodedCanvasImage | null>>();

export function registerMotionTitleImageBitmap(key: string, img: DecodedCanvasImage): void {
  if (!key) return;
  runtimeImageCache.set(key, img);
}

export function getCachedMotionTitleImage(key: string): DecodedCanvasImage | null {
  if (!key) return null;
  return runtimeImageCache.get(key) ?? null;
}

export async function preloadMotionTitleImageUrl(url: string): Promise<DecodedCanvasImage | null> {
  if (!url) return null;
  const cached = runtimeImageCache.get(url);
  if (cached) return cached;

  const inflight = pendingImageLoads.get(url);
  if (inflight) return inflight;

  const task = (async (): Promise<DecodedCanvasImage | null> => {
    try {
      if (typeof Image !== 'undefined') {
        const loaded = await new Promise<HTMLImageElement | null>((resolve) => {
          const img = new Image();
          img.crossOrigin = 'anonymous';
          img.onload = () => resolve(img);
          img.onerror = () => resolve(null);
          img.src = url;
        });
        if (loaded) {
          runtimeImageCache.set(url, loaded);
          return loaded;
        }
      }
      if (typeof fetch !== 'undefined' && typeof createImageBitmap === 'function') {
        const res = await fetch(url);
        if (!res.ok) return null;
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        runtimeImageCache.set(url, bmp);
        return bmp;
      }
      return null;
    } catch {
      return null;
    } finally {
      pendingImageLoads.delete(url);
    }
  })();

  pendingImageLoads.set(url, task);
  return task;
}

export function collectPayloadImageSources(payload: MotionTitleClipPayload): string[] {
  const urls = new Set<string>();
  const tpl = payload.templateSnapshot;
  for (const layer of tpl.layers) {
    if (layer.type !== 'logo' && layer.type !== 'image') continue;
    const key = layer.style.imageFieldKey;
    const overrideUrl = key ? payload.userLogos?.[key] || payload.userValues?.[key] : undefined;
    const finalUrl = overrideUrl || layer.style.imageSrc;
    if (finalUrl && finalUrl.trim()) {
      urls.add(finalUrl.trim());
    }
  }
  for (const slotEntry of Object.values(payload.imageSlotsData || {})) {
    if (slotEntry?.src && slotEntry.src.trim()) {
      urls.add(slotEntry.src.trim());
    }
  }
  for (const logoUrl of Object.values(payload.userLogos || {})) {
    if (logoUrl && logoUrl.trim()) {
      urls.add(logoUrl.trim());
    }
  }
  const bgUrl = payload.userBackgroundOverride?.imageSrc || tpl.background?.imageSrc;
  if (bgUrl && bgUrl.trim()) {
    urls.add(bgUrl.trim());
  }
  return Array.from(urls);
}

export async function preloadMotionTitlePayloadAssets(
  payload: MotionTitleClipPayload
): Promise<void> {
  const urls = collectPayloadImageSources(payload);
  await Promise.all(urls.map((u) => preloadMotionTitleImageUrl(u)));
}

export async function serializeMotionTitlePayloadImages(
  payloads: MotionTitleClipPayload[]
): Promise<SerializedMotionTitleImage[]> {
  const seen = new Set<string>();
  const out: SerializedMotionTitleImage[] = [];

  for (const p of payloads) {
    for (const url of collectPayloadImageSources(p)) {
      if (seen.has(url)) continue;
      seen.add(url);
      try {
        const res = await fetch(url);
        if (!res.ok) continue;
        const blob = await res.blob();
        const buffer = await blob.arrayBuffer();
        out.push({
          key: url,
          mimeType: blob.type || 'image/png',
          buffer,
        });
      } catch {
        // ignore unfetchable images
      }
    }
  }
  return out;
}

export async function hydrateWorkerMotionTitleImages(
  images: SerializedMotionTitleImage[] | undefined
): Promise<void> {
  if (!images || images.length === 0) return;
  if (typeof createImageBitmap !== 'function') return;
  await Promise.all(
    images.map(async (entry) => {
      if (runtimeImageCache.has(entry.key)) return;
      try {
        const blob = new Blob([entry.buffer], { type: entry.mimeType || 'image/png' });
        const bmp = await createImageBitmap(blob);
        runtimeImageCache.set(entry.key, bmp);
      } catch {
        // ignore decode failures
      }
    })
  );
}

function buildCanvasGradient(
  ctx: Canvas2DLikeContext,
  cfg: MotionGradientConfig,
  x: number,
  y: number,
  w: number,
  h: number
): CanvasGradient {
  if (cfg.type === 'radial') {
    const cx = x + w * 0.5;
    const cy = y + h * 0.5;
    const r = Math.max(w, h) * 0.65;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (const stop of cfg.stops) {
      g.addColorStop(clamp(stop.offset, 0, 1), stop.color);
    }
    return g;
  }
  const rad = ((cfg.angleDeg ?? 135) * Math.PI) / 180;
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const halfLen = Math.hypot(w, h) * 0.5;
  const dx = Math.cos(rad) * halfLen;
  const dy = Math.sin(rad) * halfLen;
  const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  for (const stop of cfg.stops) {
    g.addColorStop(clamp(stop.offset, 0, 1), stop.color);
  }
  return g;
}

function drawRoundedRectPath(
  ctx: Canvas2DLikeContext,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = clamp(r, 0, Math.min(w, h) * 0.5);
  ctx.beginPath();
  if (radius <= 0.5) {
    ctx.rect(x, y, w, h);
    return;
  }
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

function tracePolygonPath(
  ctx: Canvas2DLikeContext,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  sides: number,
  rotationOffsetRad = -Math.PI / 2
): void {
  const n = Math.max(3, Math.round(sides));
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rotationOffsetRad + (i / n) * Math.PI * 2;
    const px = cx + Math.cos(a) * rx;
    const py = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function traceShapePreset(
  ctx: Canvas2DLikeContext,
  preset: MotionShapePreset,
  x: number,
  y: number,
  w: number,
  h: number,
  sides = 6,
  morphProgress = 1
): void {
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const rx = w * 0.5;
  const ry = h * 0.5;

  switch (preset) {
    case 'diamond':
      tracePolygonPath(ctx, cx, cy, rx, ry, 4, -Math.PI / 2);
      break;
    case 'hexagon':
      tracePolygonPath(ctx, cx, cy, rx, ry, 6, 0);
      break;
    case 'polygon':
      tracePolygonPath(ctx, cx, cy, rx, ry, sides, -Math.PI / 2 + (1 - morphProgress) * 0.4);
      break;
    case 'star': {
      const spikes = Math.max(4, sides);
      const innerR = 0.42;
      ctx.beginPath();
      for (let i = 0; i < spikes * 2; i++) {
        const a = -Math.PI / 2 + (i / (spikes * 2)) * Math.PI * 2;
        const mult = i % 2 === 0 ? 1 : innerR;
        const px = cx + Math.cos(a) * rx * mult;
        const py = cy + Math.sin(a) * ry * mult;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      break;
    }
    case 'chevron': {
      const thickness = Math.max(4, Math.min(w, h) * 0.22);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w - thickness, cy);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x + thickness, y + h);
      ctx.lineTo(x + w, cy);
      ctx.lineTo(x + thickness, y);
      ctx.closePath();
      break;
    }
    case 'corner_brackets': {
      const armW = Math.min(w * 0.24, Math.max(12, h * 0.35));
      const armH = Math.min(h * 0.28, Math.max(12, h * 0.35));
      ctx.beginPath();
      // Top-left
      ctx.moveTo(x, y + armH);
      ctx.lineTo(x, y);
      ctx.lineTo(x + armW, y);
      // Top-right
      ctx.moveTo(x + w - armW, y);
      ctx.lineTo(x + w, y);
      ctx.lineTo(x + w, y + armH);
      // Bottom-right
      ctx.moveTo(x + w, y + h - armH);
      ctx.lineTo(x + w, y + h);
      ctx.lineTo(x + w - armW, y + h);
      // Bottom-left
      ctx.moveTo(x + armW, y + h);
      ctx.lineTo(x, y + h);
      ctx.lineTo(x, y + h - armH);
      break;
    }
    case 'pill_badge': {
      drawRoundedRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.5);
      break;
    }
    case 'arrow_icon': {
      ctx.beginPath();
      ctx.moveTo(x, cy);
      ctx.lineTo(x + w * 0.72, cy);
      ctx.moveTo(x + w * 0.48, y + h * 0.18);
      ctx.lineTo(x + w * 0.78, cy);
      ctx.lineTo(x + w * 0.48, y + h * 0.82);
      break;
    }
    case 'slash_bars': {
      const barW = w / 5;
      const skew = w * 0.14;
      ctx.beginPath();
      for (let i = 0; i < 3; i++) {
        const bx = x + i * barW * 1.45;
        ctx.moveTo(bx + skew, y);
        ctx.lineTo(bx + skew + barW * 0.65, y);
        ctx.lineTo(bx + barW * 0.65, y + h);
        ctx.lineTo(bx, y + h);
        ctx.closePath();
      }
      break;
    }
    case 'grid_dots': {
      const cols = 6;
      const rows = 4;
      const dotR = Math.max(1.5, Math.min(w, h) * 0.032);
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = x + ((c + 0.5) / cols) * w;
          const py = y + ((r + 0.5) / rows) * h;
          ctx.moveTo(px + dotR, py);
          ctx.arc(px, py, dotR, 0, Math.PI * 2);
        }
      }
      break;
    }
    case 'ticks': {
      const count = 12;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const px = x + (i / (count - 1)) * w;
        const tickH = i % 3 === 0 ? h : h * 0.55;
        ctx.moveTo(px, y + (h - tickH) * 0.5);
        ctx.lineTo(px, y + (h + tickH) * 0.5);
      }
      break;
    }
    case 'ring_ticks': {
      const rOuter = Math.min(rx, ry);
      const rInner = rOuter * 0.84;
      const count = 24;
      ctx.beginPath();
      for (let i = 0; i < count; i++) {
        const a = (i / count) * Math.PI * 2;
        const inner = i % 3 === 0 ? rInner * 0.9 : rInner;
        ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
        ctx.lineTo(cx + Math.cos(a) * rOuter, cy + Math.sin(a) * rOuter);
      }
      break;
    }
  }
}

function applyMaskClip(
  ctx: Canvas2DLikeContext,
  maskMode: MotionMaskMode | undefined,
  maskProgress: number,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  if (!maskMode || maskMode === 'none') return;
  const p = clamp(maskProgress, 0, 1);
  if (p >= 0.999) return;
  ctx.beginPath();
  switch (maskMode) {
    case 'wipe_left':
      ctx.rect(x, y, w * p, h);
      break;
    case 'wipe_right':
      ctx.rect(x + w * (1 - p), y, w * p, h);
      break;
    case 'wipe_up':
      ctx.rect(x, y + h * (1 - p), w, h * p);
      break;
    case 'wipe_down':
      ctx.rect(x, y, w, h * p);
      break;
    case 'center_split_h': {
      const curW = w * p;
      ctx.rect(x + (w - curW) * 0.5, y, curW, h);
      break;
    }
    case 'center_split_v': {
      const curH = h * p;
      ctx.rect(x, y + (h - curH) * 0.5, w, curH);
      break;
    }
    case 'radial_iris': {
      const maxR = Math.hypot(w, h) * 0.55;
      ctx.arc(x + w * 0.5, y + h * 0.5, maxR * p, 0, Math.PI * 2);
      break;
    }
    case 'radial_wipe': {
      const cx = x + w * 0.5;
      const cy = y + h * 0.5;
      const maxR = Math.hypot(w, h) * 0.72;
      const startAngle = -Math.PI * 0.5;
      const endAngle = startAngle + p * Math.PI * 2;
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, startAngle, endAngle);
      ctx.closePath();
      break;
    }
    case 'box_reveal': {
      const curW = w * p;
      const curH = h * p;
      ctx.rect(x + (w - curW) * 0.5, y + (h - curH) * 0.5, curW, curH);
      break;
    }
  }
  ctx.clip();
}

function applyStyleFillAndStroke(
  ctx: Canvas2DLikeContext,
  style: MotionLayerStyle,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeWidthPx: number,
  trimStart: number,
  trimEnd: number,
  trimOffset: number,
  perimeterApprox: number,
  resolvedFillColor: string | undefined,
  resolvedStrokeColor: string | undefined,
  strokeOnly = false
): void {
  const fillCol = resolvedFillColor ?? style.fill;
  const strokeCol = resolvedStrokeColor ?? style.strokeColor;

  if (!strokeOnly && (style.gradient || (fillCol && fillCol !== 'transparent'))) {
    ctx.save();
    ctx.globalAlpha *= style.fillOpacity ?? 1;
    if (style.gradient) {
      ctx.fillStyle = buildCanvasGradient(ctx, style.gradient, x, y, w, h);
    } else if (fillCol) {
      ctx.fillStyle = fillCol;
    }
    if (style.shadowColor && (style.shadowBlur ?? 0) > 0) {
      ctx.shadowColor = style.shadowColor;
      ctx.shadowBlur = style.shadowBlur ?? 0;
      ctx.shadowOffsetX = style.shadowOffsetX ?? 0;
      ctx.shadowOffsetY = style.shadowOffsetY ?? 0;
    }
    ctx.fill();
    ctx.restore();
  }

  if (strokeCol && strokeWidthPx > 0.1) {
    const start = clamp(Math.min(trimStart, trimEnd), 0, 1);
    const end = clamp(Math.max(trimStart, trimEnd), 0, 1);
    const span = end - start;
    if (span <= 0.002) return;

    ctx.save();
    ctx.globalAlpha *= style.strokeOpacity ?? 1;
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = strokeWidthPx;
    ctx.lineCap = style.strokeCap ?? 'round';
    ctx.lineJoin = 'round';

    if (span < 0.998 && perimeterApprox > 1) {
      const visibleLen = Math.max(0.5, span * perimeterApprox);
      ctx.setLineDash([visibleLen, perimeterApprox * 2]);
      ctx.lineDashOffset = -((start + trimOffset) * perimeterApprox);
    } else if (style.strokeDash && style.strokeDash.length > 0) {
      ctx.setLineDash(style.strokeDash);
    }
    ctx.stroke();
    ctx.restore();
  }
}

function drawLightSweepOverlay(
  ctx: Canvas2DLikeContext,
  style: MotionLayerStyle,
  x: number,
  y: number,
  w: number,
  h: number,
  sweepProgress: number
): void {
  if (!style.lightSweep?.enabled) return;
  if (sweepProgress < -0.3 || sweepProgress > 1.3) return;
  const bandW = Math.max(12, w * ((style.lightSweep.widthPct ?? 24) / 100));
  const cx = x + w * sweepProgress;
  const sweepAlpha = clamp(style.lightSweep.opacity ?? 0.5, 0, 1);
  const color = style.lightSweep.color ?? '#FFFFFF';

  ctx.save();
  ctx.clip(); // Clips to active layer shape path
  const angle = ((style.lightSweep.angleDeg ?? 25) * Math.PI) / 180;
  const dx = Math.tan(angle) * h * 0.5;
  const grad = ctx.createLinearGradient(cx - bandW * 0.5, y, cx + bandW * 0.5 + dx, y + h);
  grad.addColorStop(0, 'rgba(255,255,255,0)');
  grad.addColorStop(0.5, color);
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.globalAlpha *= sweepAlpha;
  ctx.fillStyle = grad;
  ctx.fillRect(x - w * 0.2, y - h * 0.2, w * 1.4, h * 1.4);
  ctx.restore();
}

function resolveSanitizedUserOverride(
  layer: MotionTitleLayer,
  payload: MotionTitleClipPayload
): MotionUserLayerOverride | undefined {
  const raw = payload.userLayerOverrides?.[layer.id];
  if (!raw) return undefined;
  const rule = layer.customizationRule;
  if (layer.locked || rule?.locked || rule?.editable === false) {
    return undefined;
  }

  const out: MotionUserLayerOverride = {};
  if (raw.text !== undefined && rule?.allowTextEdit !== false) {
    out.text = raw.text;
  }
  if (raw.fontFamily !== undefined && rule?.allowFontEdit !== false) {
    const allowed = rule?.allowedFonts;
    if (!allowed || allowed.length === 0 || allowed.includes(raw.fontFamily)) {
      out.fontFamily = resolveFontWithFallback(raw.fontFamily);
    }
  }
  if (raw.fontSize !== undefined && rule?.allowResize !== false) {
    const minFS = rule?.minFontSize ?? 12;
    const maxFS = rule?.maxFontSize ?? 220;
    out.fontSize = clamp(raw.fontSize, minFS, maxFS);
  }
  if (raw.fill !== undefined && rule?.allowColorEdit !== false) {
    const allowedCols = rule?.allowedColors;
    if (
      !allowedCols ||
      allowedCols.length === 0 ||
      allowedCols.some((c) => c.toLowerCase() === raw.fill!.toLowerCase())
    ) {
      out.fill = raw.fill;
    }
  }
  if (raw.strokeColor !== undefined && rule?.allowColorEdit !== false) {
    out.strokeColor = raw.strokeColor;
  }
  return out;
}

function drawTextLayer(
  ctx: Canvas2DLikeContext,
  ev: EvaluatedLayerState,
  x: number,
  y: number,
  w: number,
  h: number,
  scaleFactor: number,
  overrideText: string | undefined,
  resolvedFillColor: string | undefined,
  resolvedStrokeColor: string | undefined,
  userOverride?: MotionUserLayerOverride
): void {
  const rawTs = ev.layer.textStyle;
  if (!rawTs) return;

  const anim = ev.layer.animation;
  const effectiveStaggerMode: 'none' | 'char' | 'word' | 'line' =
    rawTs.staggerMode && rawTs.staggerMode !== 'none'
      ? rawTs.staggerMode
      : anim.technique === 'char_by_char'
        ? 'char'
        : anim.technique === 'word_stagger'
          ? 'word'
          : anim.technique === 'line_reveal' || anim.technique === 'split_text'
            ? 'line'
            : 'none';

  const ts = {
    ...rawTs,
    fontFamily: resolveFontWithFallback(userOverride?.fontFamily ?? rawTs.fontFamily),
    fontSize: userOverride?.fontSize ?? rawTs.fontSize,
    staggerMode: effectiveStaggerMode,
  };

  const finalOverrideText =
    userOverride?.text !== undefined ? userOverride.text : overrideText;

  const layout = layoutMotionText(
    ctx,
    ts,
    finalOverrideText,
    w,
    h,
    scaleFactor,
    ev.fontSizeScale,
    ev.trackingDeltaPx
  );

  const align = ev.textAlignOverride ?? ts.textAlign ?? 'left';
  const vAlign = ts.verticalAlign ?? 'middle';
  const padX = (ts.paddingX ?? 0) * scaleFactor;
  const padY = (ts.paddingY ?? 0) * scaleFactor;

  let startY = y + padY;
  if (vAlign === 'middle') {
    startY = y + (h - layout.totalHeight) * 0.5;
  } else if (vAlign === 'bottom') {
    startY = y + h - padY - layout.totalHeight;
  }

  ctx.save();
  ctx.font = layout.fontString;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  if ('imageSmoothingEnabled' in ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
  }

  const fillCol = userOverride?.fill ?? resolvedFillColor ?? ev.layer.style.fill ?? '#FFFFFF';
  const strokeCol = userOverride?.strokeColor ?? resolvedStrokeColor ?? ev.layer.style.strokeColor;
  const strokeW = ev.strokeWidthPx;

  const hexClean = fillCol.startsWith('#') ? fillCol.slice(1) : '';
  const isLightFill =
    hexClean.length === 6
      ? (parseInt(hexClean.slice(0, 2), 16) * 299 +
          parseInt(hexClean.slice(2, 4), 16) * 587 +
          parseInt(hexClean.slice(4, 6), 16) * 114) /
          1000 >=
        115
      : true;

  const explicitShadow =
    ts.textShadow && ts.textShadow.blur > 0
      ? ts.textShadow
      : ev.layer.style.shadowColor && (ev.layer.style.shadowBlur ?? 0) > 0
        ? {
            color: ev.layer.style.shadowColor,
            blur: ev.layer.style.shadowBlur ?? 0,
            offsetX: ev.layer.style.shadowOffsetX ?? 0,
            offsetY: ev.layer.style.shadowOffsetY ?? 0,
          }
        : null;
  const hasExplicitStroke = Boolean(strokeCol) && strokeW > 0.1;

  if (explicitShadow) {
    ctx.shadowColor = explicitShadow.color;
    ctx.shadowBlur = explicitShadow.blur * scaleFactor;
    ctx.shadowOffsetX = explicitShadow.offsetX * scaleFactor;
    ctx.shadowOffsetY = explicitShadow.offsetY * scaleFactor;
  } else if (isLightFill && !hasExplicitStroke) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
    ctx.shadowBlur = Math.max(2, 4 * scaleFactor);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, 2 * scaleFactor);
  }

  const paintGlyph = (txt: string, gx: number, gy: number) => {
    if (hasExplicitStroke) {
      ctx.strokeStyle = strokeCol!;
      ctx.lineWidth = strokeW;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeText(txt, gx, gy);
    } else if (isLightFill && !explicitShadow) {
      ctx.save();
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.34)';
      ctx.lineWidth = Math.max(1, 1.6 * scaleFactor);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeText(txt, gx, gy);
      ctx.restore();
    }
    ctx.fillStyle = fillCol;
    ctx.fillText(txt, gx, gy);
  };

  // Dedicated deterministic typewriter technique
  if (anim.technique === 'typewriter') {
    const allGraphemesByLine = layout.lines.map((ln) => splitGraphemes(ln));
    const totalChars = allGraphemesByLine.reduce((acc, g) => acc + g.length, 0);
    const inP = ev.phase === 'before' ? 0 : ev.phase === 'in' ? clamp(ev.inProgress, 0, 1) : 1;
    const outCharsRatio = ev.phase === 'out' ? clamp(1 - ev.outProgress, 0, 1) : 1;
    const revealedCount = Math.round(totalChars * inP * outCharsRatio);

    let remaining = revealedCount;
    let caretX = x + padX;
    let caretY = startY + layout.lineHeightPx * 0.5;

    for (let lineIdx = 0; lineIdx < allGraphemesByLine.length; lineIdx++) {
      const lineGlyphs = allGraphemesByLine[lineIdx];
      const lineWidth = layout.lineWidths[lineIdx] ?? 0;
      const lineCenterY = startY + (lineIdx + 0.5) * layout.lineHeightPx;

      let lineStartX = x + padX;
      if (align === 'center') {
        lineStartX = x + (w - lineWidth) * 0.5;
      } else if (align === 'right') {
        lineStartX = x + w - padX - lineWidth;
      }

      const take = Math.max(0, Math.min(lineGlyphs.length, remaining));
      remaining -= take;

      let gx = lineStartX;
      for (let gi = 0; gi < take; gi++) {
        const g = lineGlyphs[gi];
        paintGlyph(g, gx, lineCenterY);
        gx += ctx.measureText(g).width + layout.letterSpacingPx;
      }
      if (take > 0 || lineIdx === 0) {
        caretX = gx + 3 * scaleFactor;
        caretY = lineCenterY;
      }
    }

    // Blinking terminal caret while typing IN
    if (ev.phase === 'in' && Math.floor(ev.localTimeSec * 4.5) % 2 === 0) {
      const caretH = layout.fontSizePx * 0.92;
      ctx.fillStyle = fillCol;
      ctx.fillRect(caretX, caretY - caretH * 0.5, Math.max(2, 3 * scaleFactor), caretH);
    }

    ctx.restore();
    return;
  }

  const staggerMode = effectiveStaggerMode;
  const staggerStep = ts.staggerStepSec ?? (staggerMode === 'char' ? 0.024 : 0.036);
  const totalUnits = layout.totalUnits;

  for (let lineIdx = 0; lineIdx < layout.unitsByLine.length; lineIdx++) {
    const lineUnits = layout.unitsByLine[lineIdx];
    const lineWidth = layout.lineWidths[lineIdx] ?? 0;
    const lineCenterY = startY + (lineIdx + 0.5) * layout.lineHeightPx;

    let lineStartX = x + padX;
    if (align === 'center') {
      lineStartX = x + (w - lineWidth) * 0.5;
    } else if (align === 'right') {
      lineStartX = x + w - padX - lineWidth;
    }

    for (const unit of lineUnits) {
      let unitAlpha = 1;
      let unitOffsetX = 0;
      let unitOffsetY = 0;
      let unitScale = 1;

      if (staggerMode !== 'none' && totalUnits > 1) {
        const unitDelay = unit.unitIndex * staggerStep;
        const effectiveInWindow = Math.max(
          0.15,
          anim.inDuration - Math.min(anim.inDuration * 0.55, totalUnits * staggerStep * 0.45)
        );
        const unitElapsed = Math.max(0, ev.localTimeSec - unitDelay);
        const uInRaw = clamp(unitElapsed / effectiveInWindow, 0, 1);
        const uIn = evaluateEasing(anim.inEasing, uInRaw, anim.inBezier);

        const defaultSplitOffsetX =
          anim.technique === 'split_text'
            ? (lineIdx % 2 === 0 ? -10 : 10)
            : 0;
        const sOffX = (((ts.staggerOffsetX ?? defaultSplitOffsetX) / 100) * w);
        const sOffY = (ts.staggerOffsetY ?? (anim.technique === 'split_text' ? 0 : 18)) * scaleFactor;
        const sScale = ts.staggerScaleFrom ?? 1;
        const sAlpha = ts.staggerOpacityFrom ?? 0;

        unitAlpha = lerp(sAlpha, 1, clamp(uIn, 0, 1));
        unitOffsetX = sOffX * (1 - uIn);
        unitOffsetY = sOffY * (1 - uIn);
        unitScale = lerp(sScale, 1, uIn);
      } else if (anim.technique === 'split_text') {
        const splitP = ev.phase === 'in' ? clamp(ev.inProgress, 0, 1) : 1;
        const dir = lineIdx % 2 === 0 ? -1 : 1;
        unitOffsetX = dir * w * 0.08 * (1 - splitP);
        unitAlpha = splitP;
      }

      if (unitAlpha <= 0.01) continue;

      const drawX = lineStartX + unit.x + unitOffsetX;
      const drawY = lineCenterY + unitOffsetY;

      ctx.save();
      ctx.globalAlpha *= unitAlpha;
      if (Math.abs(unitScale - 1) > 0.005) {
        const cx = drawX + unit.width * 0.5;
        ctx.translate(cx, drawY);
        ctx.scale(unitScale, unitScale);
        ctx.translate(-cx, -drawY);
      }

      if (staggerMode === 'none' && Math.abs(layout.letterSpacingPx) >= 0.05) {
        const glyphs = splitGraphemes(unit.text);
        let gx = drawX;
        for (const g of glyphs) {
          paintGlyph(g, gx, drawY);
          gx += ctx.measureText(g).width + layout.letterSpacingPx;
        }
      } else {
        paintGlyph(unit.text, drawX, drawY);
      }

      ctx.restore();
    }
  }

  ctx.restore();
}

function drawImageOrLogoLayer(
  ctx: Canvas2DLikeContext,
  layer: MotionTitleLayer,
  x: number,
  y: number,
  w: number,
  h: number,
  overrideUrl: string | undefined,
  resolvedAccentColor: string | undefined,
  sweepProgress: number,
  scaleFactor: number,
  slotData?: MotionTitleImageSlotRenderData
): void {
  const src = (slotData?.src || overrideUrl || layer.style.imageSrc || '').trim();
  const img = src ? getCachedMotionTitleImage(src) : null;

  const radius = (layer.style.borderRadius ?? 0) * scaleFactor;

  if (img) {
    const natW = 'naturalWidth' in img ? img.naturalWidth : img.width;
    const natH = 'naturalHeight' in img ? img.naturalHeight : img.height;
    if (natW > 0 && natH > 0) {
      ctx.save();
      drawRoundedRectPath(ctx, x, y, w, h, radius);
      ctx.clip();

      const fit = slotData?.fitMode ?? layer.style.imageFit ?? 'contain';
      const cropZoom = Math.max(
        0.5,
        Math.min(3.5, slotData?.crop?.zoom ?? layer.style.imageCrop?.zoom ?? 1)
      );
      const panX = slotData
        ? clamp((slotData.crop?.panX ?? 0) / 100, -1, 1)
        : clamp(layer.style.imageCrop?.panX ?? 0, -1, 1);
      const panY = slotData
        ? clamp((slotData.crop?.panY ?? 0) / 100, -1, 1)
        : clamp(layer.style.imageCrop?.panY ?? 0, -1, 1);

      if (fit === 'fit') {
        const dw = w * cropZoom;
        const dh = h * cropZoom;
        const maxShiftX = Math.max(w * 0.35, Math.abs(dw - w) * 0.5);
        const maxShiftY = Math.max(h * 0.35, Math.abs(dh - h) * 0.5);
        const dx = x + (w - dw) * 0.5 - panX * maxShiftX;
        const dy = y + (h - dh) * 0.5 - panY * maxShiftY;
        ctx.drawImage(img, dx, dy, dw, dh);
      } else {
        const baseScale =
          fit === 'cover' ? Math.max(w / natW, h / natH) : Math.min(w / natW, h / natH);
        const scale = baseScale * cropZoom;
        const dw = natW * scale;
        const dh = natH * scale;
        const maxShiftX = Math.max(0, (dw - w) * 0.5);
        const maxShiftY = Math.max(0, (dh - h) * 0.5);
        const dx = x + (w - dw) * 0.5 - panX * maxShiftX;
        const dy = y + (h - dh) * 0.5 - panY * maxShiftY;
        ctx.drawImage(img, dx, dy, dw, dh);
      }

      if (layer.style.lightSweep?.enabled) {
        drawLightSweepOverlay(ctx, layer.style, x, y, w, h, sweepProgress);
      }
      ctx.restore();
      return;
    }
  } else if (src && typeof Image !== 'undefined') {
    // Trigger async load on main thread so next frame renders image cleanly
    void preloadMotionTitleImageUrl(src);
  }

  // Fallback geometric vector crest/monogram for logo slots when no custom image uploaded yet
  const crestColor = resolvedAccentColor ?? layer.style.fill ?? '#D4A359';
  const strokeCol = layer.style.strokeColor ?? '#FFFFFF';
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const dim = Math.min(w, h);

  ctx.save();
  drawRoundedRectPath(ctx, x, y, w, h, Math.max(radius, dim * 0.22));
  ctx.fillStyle = crestColor;
  ctx.fill();
  if (layer.style.lightSweep?.enabled) {
    drawLightSweepOverlay(ctx, layer.style, x, y, w, h, sweepProgress);
  }
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = Math.max(1.5, dim * 0.06);
  ctx.stroke();

  // Inner geometric aperture mark
  ctx.beginPath();
  ctx.moveTo(cx, cy - dim * 0.24);
  ctx.lineTo(cx + dim * 0.22, cy);
  ctx.lineTo(cx, cy + dim * 0.24);
  ctx.lineTo(cx - dim * 0.22, cy);
  ctx.closePath();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = Math.max(1.5, dim * 0.055);
  ctx.stroke();
  ctx.restore();
}

function drawSvgPathLayer(
  ctx: Canvas2DLikeContext,
  layer: MotionTitleLayer,
  x: number,
  y: number,
  w: number,
  h: number,
  strokeWidthPx: number,
  trimStart: number,
  trimEnd: number,
  trimOffset: number,
  resolvedFillColor: string | undefined,
  resolvedStrokeColor: string | undefined
): void {
  const pathStr = layer.style.pathData || 'M 10 50 L 90 50';
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w / 100, h / 100);

  if (typeof Path2D !== 'undefined') {
    const p2d = new Path2D(pathStr);
    const fillCol = resolvedFillColor ?? layer.style.fill;
    const strokeCol = resolvedStrokeColor ?? layer.style.strokeColor;

    if (fillCol && fillCol !== 'transparent') {
      ctx.save();
      ctx.globalAlpha *= layer.style.fillOpacity ?? 1;
      ctx.fillStyle = fillCol;
      ctx.fill(p2d);
      ctx.restore();
    }

    if (strokeCol && strokeWidthPx > 0.1) {
      const approxLen = 280; // normalized 100x100 path perimeter budget
      const start = clamp(Math.min(trimStart, trimEnd), 0, 1);
      const end = clamp(Math.max(trimStart, trimEnd), 0, 1);
      const span = end - start;
      if (span > 0.002) {
        ctx.save();
        ctx.globalAlpha *= layer.style.strokeOpacity ?? 1;
        ctx.strokeStyle = strokeCol;
        // Compensate coordinate scale
        ctx.lineWidth = strokeWidthPx / Math.max(0.01, Math.min(w, h) / 100);
        ctx.lineCap = layer.style.strokeCap ?? 'round';
        ctx.lineJoin = 'round';
        if (span < 0.998) {
          ctx.setLineDash([Math.max(1, span * approxLen), approxLen * 2]);
          ctx.lineDashOffset = -((start + trimOffset) * approxLen);
        }
        ctx.stroke(p2d);
        ctx.restore();
      }
    }
  }
  ctx.restore();
}

function drawProceduralTextureOverlay(
  ctx: Canvas2DLikeContext,
  preset: MotionTexturePreset,
  opacity: number,
  canvasW: number,
  canvasH: number,
  seed: number
): void {
  const alpha = clamp(opacity, 0, 0.75);
  if (alpha <= 0.005) return;
  ctx.save();
  ctx.globalAlpha *= alpha;

  const scale = Math.max(0.5, Math.min(canvasW, canvasH) / 1080);

  if (preset === 'scanlines') {
    const step = Math.max(3, Math.round(6 * scale));
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    for (let y = 0; y < canvasH; y += step * 2) {
      ctx.fillRect(0, y, canvasW, step * 0.65);
    }
  } else if (preset === 'dot_grid' || preset === 'halftone') {
    const step = preset === 'halftone' ? Math.max(12, Math.round(22 * scale)) : Math.max(20, Math.round(36 * scale));
    const r = preset === 'halftone' ? Math.max(1.4, 3.2 * scale) : Math.max(1, 1.8 * scale);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.32)';
    ctx.beginPath();
    for (let y = step * 0.5; y < canvasH; y += step) {
      for (let x = step * 0.5; x < canvasW; x += step) {
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, Math.PI * 2);
      }
    }
    ctx.fill();
  } else if (preset === 'canvas_weave') {
    const step = Math.max(8, Math.round(14 * scale));
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.lineWidth = Math.max(0.8, scale);
    ctx.beginPath();
    for (let x = 0; x < canvasW; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvasH);
    }
    for (let y = 0; y < canvasH; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(canvasW, y);
    }
    ctx.stroke();
  } else {
    // 'film_grain' or 'paper_matte': deterministic pseudo-random speckles
    let s = (seed || 17) * 9301 + 49297;
    const count = Math.min(900, Math.round((canvasW * canvasH) / 3800));
    const speckSize = preset === 'paper_matte' ? Math.max(1.5, 2.4 * scale) : Math.max(1.1, 1.8 * scale);
    for (let i = 0; i < count; i++) {
      s = (s * 16807) % 2147483647;
      const rx = ((s % 10000) / 10000) * canvasW;
      s = (s * 16807) % 2147483647;
      const ry = ((s % 10000) / 10000) * canvasH;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.22)' : 'rgba(0,0,0,0.26)';
      ctx.fillRect(rx, ry, speckSize, speckSize);
    }
  }
  ctx.restore();
}

function renderBackground(
  ctx: Canvas2DLikeContext,
  bg: MotionCanvasBackground | undefined,
  canvasW: number,
  canvasH: number,
  timeSec: number,
  seed: number
): void {
  if (!bg || bg.mode === 'transparent') return;

  ctx.save();
  if (bg.mode === 'solid' || bg.mode === 'texture') {
    ctx.fillStyle = bg.color || '#0B0D12';
    ctx.fillRect(0, 0, canvasW, canvasH);
    if (bg.mode === 'texture' && bg.secondaryColor && bg.secondaryColor !== bg.color) {
      const rg = ctx.createRadialGradient(
        canvasW * 0.5,
        canvasH * 0.45,
        0,
        canvasW * 0.5,
        canvasH * 0.5,
        Math.max(canvasW, canvasH) * 0.72
      );
      rg.addColorStop(0, bg.secondaryColor);
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.globalAlpha *= 0.55;
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.restore();
    }
  } else if (bg.mode === 'linear_gradient') {
    const rad = ((bg.angleDeg ?? 135) * Math.PI) / 180;
    const cx = canvasW * 0.5;
    const cy = canvasH * 0.5;
    const halfLen = Math.hypot(canvasW, canvasH) * 0.5;
    const dx = Math.cos(rad) * halfLen;
    const dy = Math.sin(rad) * halfLen;
    const g = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
    g.addColorStop(0, bg.color || '#0A0D14');
    g.addColorStop(1, bg.secondaryColor || '#1A2030');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvasW, canvasH);
  } else if (bg.mode === 'radial_gradient' || bg.mode === 'video') {
    const driftX = bg.mode === 'video' ? Math.sin(timeSec * 0.9) * canvasW * 0.08 : 0;
    const driftY = bg.mode === 'video' ? Math.cos(timeSec * 0.7) * canvasH * 0.08 : 0;
    const g = ctx.createRadialGradient(
      canvasW * 0.5 + driftX,
      canvasH * 0.5 + driftY,
      0,
      canvasW * 0.5,
      canvasH * 0.5,
      Math.max(canvasW, canvasH) * 0.76
    );
    g.addColorStop(0, bg.secondaryColor || '#1C2333');
    g.addColorStop(1, bg.color || '#07090D');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, canvasW, canvasH);
  } else if (bg.mode === 'image') {
    ctx.fillStyle = bg.color || '#0B0D12';
    ctx.fillRect(0, 0, canvasW, canvasH);
    const src = (bg.imageSrc || '').trim();
    const img = src ? getCachedMotionTitleImage(src) : null;
    if (img) {
      const natW = 'naturalWidth' in img ? img.naturalWidth : img.width;
      const natH = 'naturalHeight' in img ? img.naturalHeight : img.height;
      if (natW > 0 && natH > 0) {
        ctx.save();
        if ((bg.imageBlurPx ?? 0) > 0.2 && 'filter' in ctx) {
          try {
            (ctx as CanvasRenderingContext2D).filter = `blur(${(bg.imageBlurPx ?? 0).toFixed(1)}px)`;
          } catch {
            // ignore
          }
        }
        const scale =
          bg.imageFit === 'contain'
            ? Math.min(canvasW / natW, canvasH / natH)
            : Math.max(canvasW / natW, canvasH / natH);
        const dw = natW * scale;
        const dh = natH * scale;
        ctx.drawImage(img, (canvasW - dw) * 0.5, (canvasH - dh) * 0.5, dw, dh);
        ctx.restore();
      }
    } else if (src && typeof Image !== 'undefined') {
      void preloadMotionTitleImageUrl(src);
    }
    if ((bg.overlayOpacity ?? 0.42) > 0.01) {
      ctx.save();
      ctx.globalAlpha *= clamp(bg.overlayOpacity ?? 0.42, 0, 0.95);
      ctx.fillStyle = bg.overlayColor || '#07090E';
      ctx.fillRect(0, 0, canvasW, canvasH);
      ctx.restore();
    }
  }

  if (bg.texturePreset) {
    drawProceduralTextureOverlay(
      ctx,
      bg.texturePreset,
      bg.textureOpacity ?? (bg.mode === 'texture' ? 0.35 : 0.16),
      canvasW,
      canvasH,
      seed + (bg.mode === 'video' ? Math.round(timeSec * 12) : 0)
    );
  }

  if ((bg.gridOverlayOpacity ?? 0) > 0.005) {
    ctx.strokeStyle = `rgba(255,255,255,${clamp(bg.gridOverlayOpacity ?? 0.06, 0, 0.35)})`;
    ctx.lineWidth = Math.max(1, canvasH / 1080);
    const step = Math.max(36, Math.round(canvasW / 24));
    ctx.beginPath();
    for (let gx = step; gx < canvasW; gx += step) {
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, canvasH);
    }
    for (let gy = step; gy < canvasH; gy += step) {
      ctx.moveTo(0, gy);
      ctx.lineTo(canvasW, gy);
    }
    ctx.stroke();
  }

  if ((bg.vignetteStrength ?? 0) > 0.01) {
    const vg = ctx.createRadialGradient(
      canvasW * 0.5,
      canvasH * 0.5,
      Math.min(canvasW, canvasH) * 0.25,
      canvasW * 0.5,
      canvasH * 0.5,
      Math.max(canvasW, canvasH) * 0.72
    );
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${clamp(bg.vignetteStrength ?? 0.4, 0, 0.9)})`);
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, canvasW, canvasH);
  }
  ctx.restore();
}

function drawSafeAreaGuides(
  ctx: Canvas2DLikeContext,
  canvasW: number,
  canvasH: number,
  safePct: number
): void {
  const mAction = 0.035;
  const mTitle = Math.max(0.05, (safePct || 5) / 100);
  ctx.save();
  ctx.setLineDash([6, 6]);
  ctx.lineWidth = 1;

  // Action safe
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.strokeRect(
    canvasW * mAction,
    canvasH * mAction,
    canvasW * (1 - mAction * 2),
    canvasH * (1 - mAction * 2)
  );

  // Title safe
  ctx.strokeStyle = 'rgba(212, 163, 89, 0.65)';
  ctx.strokeRect(
    canvasW * mTitle,
    canvasH * mTitle,
    canvasW * (1 - mTitle * 2),
    canvasH * (1 - mTitle * 2)
  );
  ctx.restore();
}

function getDecodedImageDims(img: DecodedCanvasImage): { width: number; height: number } {
  if ('naturalWidth' in img && img.naturalWidth > 0) {
    return { width: img.naturalWidth, height: Math.max(1, img.naturalHeight || 1) };
  }
  return { width: Math.max(1, img.width || 1), height: Math.max(1, img.height || 1) };
}

function renderMotionGraphicPayloadAtTime(
  ctx: Canvas2DLikeContext,
  payload: MotionTitleClipPayload,
  canvasW: number,
  canvasH: number,
  timeSec: number,
  options: MotionTitleRenderOptions = {}
): void {
  const rawTpl = payload.motionGraphicSnapshot;
  if (!rawTpl) return;
  const masterOpacity = options.masterOpacity ?? 1;
  if (masterOpacity <= 0.002) return;

  const baseDur = Math.max(4, rawTpl.durationSec || 12);
  const userDur = payload.userDurationSec && payload.userDurationSec > 0 ? payload.userDurationSec : baseDur;
  const speedMul = Math.max(0.25, Math.min(4, payload.userSpeedMultiplier ?? 1));
  const scaledTime = ((Math.max(0, timeSec) / Math.max(0.2, userDur)) * baseDur) * speedMul;
  const evalTimeSec = clamp(scaledTime, 0, baseDur);

  const patchedTextValues: Record<string, string> = {};
  const patchedFields = (rawTpl.textFields || []).map((field) => {
    const val = payload.userValues?.[field.id] ?? payload.userValues?.[`mg_txt_${field.id}`];
    if (typeof val === 'string') {
      patchedTextValues[field.id] = val;
    }
    const fontOverride =
      payload.textFontOverrides?.[field.id] ?? payload.textFontOverrides?.[`mg_txt_${field.id}`];
    const colorOverride =
      payload.textColorOverrides?.[field.id] ?? payload.textColorOverrides?.[`mg_txt_${field.id}`];
    const sizeOverride =
      payload.textSizeOverrides?.[field.id] ?? payload.textSizeOverrides?.[`mg_txt_${field.id}`];

    let nextScale = field.fontSizeScale;
    if (typeof sizeOverride === 'number' && sizeOverride > 0) {
      const defaultPx = Math.round(
        44 * (field.fontSizeScale ?? (field.role === 'headline' ? 1.25 : 0.72))
      );
      const ratio = sizeOverride / Math.max(12, defaultPx);
      nextScale = clamp((field.fontSizeScale ?? 1) * ratio, 0.35, 3);
    }

    return {
      ...field,
      ...(fontOverride ? { fontFamily: resolveFontWithFallback(fontOverride) } : {}),
      ...(colorOverride ? { color: colorOverride } : {}),
      ...(nextScale !== undefined ? { fontSizeScale: nextScale } : {}),
    };
  });

  const patchedTemplate: MotionTemplateDefinition = {
    ...rawTpl,
    textFields: patchedFields,
  };

  const slotsMap = payload.imageSlotsData || {};
  const explicitPhotoIndices = Object.keys(slotsMap)
    .filter((k) => /^photo_\d+$/.test(k))
    .map((k) => Number(k.slice(6)));
  const maxIdxFromSlots =
    explicitPhotoIndices.length > 0 ? Math.max(...explicitPhotoIndices) + 1 : 0;
  const targetPhotoCount = Math.max(
    1,
    maxIdxFromSlots,
    rawTpl.photoSlots?.recommendedCount || rawTpl.photoSlots?.minCount || 1
  );

  const photos: DecodedMotionPhoto[] = [];
  const photoSlotOverrides: Record<number, MotionSlotImageOverride> = {};

  for (let i = 0; i < targetPhotoCount; i += 1) {
    const key = `photo_${i}`;
    const slotEntry = slotsMap[key];
    const src = (slotEntry?.src || payload.userLogos?.[key] || '').trim();
    if (!src) continue;
    const img = getCachedMotionTitleImage(src);
    if (!img) {
      if (typeof Image !== 'undefined') {
        void preloadMotionTitleImageUrl(src);
      }
      continue;
    }
    const { width: natW, height: natH } = getDecodedImageDims(img);
    const outIdx = photos.length;
    photos.push({
      id: key,
      name: `Ảnh ${i + 1}`,
      bitmap: img,
      width: natW,
      height: natH,
    });
    if (slotEntry) {
      photoSlotOverrides[outIdx] = {
        fitMode: slotEntry.fitMode,
        crop: slotEntry.crop,
      };
    }
  }

  let logoBitmap: DecodedMotionPhoto['bitmap'] | null = null;
  const logoSrc = (slotsMap['logo']?.src || payload.userLogos?.['logo'] || '').trim();
  if (logoSrc) {
    const cachedLogo = getCachedMotionTitleImage(logoSrc);
    if (cachedLogo) {
      logoBitmap = cachedLogo;
    } else if (typeof Image !== 'undefined') {
      void preloadMotionTitleImageUrl(logoSrc);
    }
  }

  const assets: LoadedMotionAssets = {
    photos,
    logoBitmap,
    audioBlob: null,
    audioName: null,
    dispose: () => {},
  };

  const scene = evaluateMotionScene(
    patchedTemplate,
    patchedTextValues,
    Math.max(1, photos.length || targetPhotoCount),
    evalTimeSec,
    canvasW,
    canvasH
  );

  ctx.save();
  ctx.globalAlpha *= masterOpacity;
  renderMotionScene2D(
    ctx as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
    patchedTemplate,
    scene,
    assets,
    {
      foregroundOnly: Boolean(options.forceTransparentBg),
      includePhotoCardsWhenForeground: photos.length > 0,
      photoSlotOverrides,
    }
  );
  if (options.showSafeArea) {
    drawSafeAreaGuides(ctx, canvasW, canvasH, payload.templateSnapshot.safeAreaPct);
  }
  ctx.restore();
}

export function renderMotionTitleAtTime(
  ctx: Canvas2DLikeContext,
  payload: MotionTitleClipPayload,
  canvasW: number,
  canvasH: number,
  timeSec: number,
  options: MotionTitleRenderOptions = {}
): void {
  if (payload.assetType === 'motion_graphic' && payload.motionGraphicSnapshot) {
    renderMotionGraphicPayloadAtTime(ctx, payload, canvasW, canvasH, timeSec, options);
    return;
  }

  const tpl = payload.templateSnapshot;
  const aspect = payload.aspectRatio || '16:9';
  const scene = evaluateMotionTitleScene(tpl, aspect, timeSec, payload.selectedVariantId, {
    customDimensions: payload.customDimensions ?? { width: canvasW, height: canvasH },
    userSpeedMultiplier: payload.userSpeedMultiplier,
    userDurationSec: payload.userDurationSec,
    userLayerOverrides: payload.userLayerOverrides,
  });
  const scaleFactor = Math.min(canvasW, canvasH) / 1080;
  const masterOpacity = options.masterOpacity ?? 1;
  if (masterOpacity <= 0.002) return;

  ctx.save();
  ctx.globalAlpha *= masterOpacity;

  const canChangeBg = Boolean(tpl.allowBackgroundChange) && !tpl.adminLockedFields?.background;
  const effectiveBg =
    canChangeBg && payload.userBackgroundOverride
      ? payload.userBackgroundOverride
      : tpl.background;

  if (!options.forceTransparentBg) {
    renderBackground(ctx, effectiveBg, canvasW, canvasH, timeSec, tpl.previewSeed || 17);
  }

  for (const ev of scene.layers) {
    if (!ev.visible) continue;
    const layer = ev.layer;
    const layerUserOverride = resolveSanitizedUserOverride(layer, payload);

    // Resolve morph dimension modifiers
    const morphT = clamp(ev.morphProgress, 0, 1.25);
    const morphWScale = layer.style.morphTarget?.widthScale !== undefined
      ? lerp(1, layer.style.morphTarget.widthScale, morphT)
      : 1;
    const morphHScale = layer.style.morphTarget?.heightScale !== undefined
      ? lerp(1, layer.style.morphTarget.heightScale, morphT)
      : 1;

    const w = Math.max(2, (ev.widthPct / 100) * canvasW * morphWScale);
    const h = Math.max(2, (ev.heightPct / 100) * canvasH * morphHScale);
    const cx = (ev.xPct / 100) * canvasW;
    const cy = (ev.yPct / 100) * canvasH;

    const anchorX = layer.anchorPoint?.x ?? 0.5;
    const anchorY = layer.anchorPoint?.y ?? 0.5;
    const localX = -w * anchorX;
    const localY = -h * anchorY;

    ctx.save();
    ctx.globalAlpha *= ev.opacity;

    if (ev.blurPx > 0.2 && 'filter' in ctx) {
      try {
        (ctx as CanvasRenderingContext2D).filter = `blur(${(ev.blurPx * scaleFactor).toFixed(1)}px)`;
      } catch {
        // ignore environments where filter is unsupported
      }
    }

    const extraMorphRot = layer.style.morphTarget?.rotationDeg !== undefined
      ? lerp(0, layer.style.morphTarget.rotationDeg, morphT)
      : 0;
    const totalRotDeg = ev.rotationDeg + extraMorphRot;

    ctx.translate(cx, cy);
    if (Math.abs(totalRotDeg) > 0.05) {
      ctx.rotate((totalRotDeg * Math.PI) / 180);
    }
    if (Math.abs(ev.scaleX - 1) > 0.002 || Math.abs(ev.scaleY - 1) > 0.002) {
      ctx.scale(ev.scaleX, ev.scaleY);
    }

    // Clip-path rectangular inset if configured
    const inset = layer.animation.clipInset;
    if (inset) {
      const t = ((inset.top ?? 0) / 100) * h;
      const r = ((inset.right ?? 0) / 100) * w;
      const b = ((inset.bottom ?? 0) / 100) * h;
      const l = ((inset.left ?? 0) / 100) * w;
      ctx.beginPath();
      ctx.rect(localX + l, localY + t, Math.max(1, w - l - r), Math.max(1, h - t - b));
      ctx.clip();
    }

    // Dynamic wipe/iris/split mask
    const effectiveMaskMode: MotionMaskMode =
      layer.animation.maskMode && layer.animation.maskMode !== 'none'
        ? layer.animation.maskMode
        : layer.animation.technique === 'radial_wipe'
          ? 'radial_wipe'
          : layer.animation.technique === 'linear_wipe' || layer.animation.technique === 'line_reveal'
            ? 'wipe_left'
            : layer.animation.technique === 'crop_reveal'
              ? 'box_reveal'
              : 'none';
    applyMaskClip(ctx, effectiveMaskMode, ev.maskProgress, localX, localY, w, h);

    // Resolve user color / text / logo overrides (layer customizationRule takes precedence if locked)
    const fillOverride =
      layerUserOverride?.fill ??
      (layer.style.colorFieldKey
        ? payload.userColors?.[layer.style.colorFieldKey] || payload.userValues?.[layer.style.colorFieldKey]
        : undefined);
    const strokeOverride =
      layerUserOverride?.strokeColor ??
      (layer.style.strokeColorFieldKey
        ? payload.userColors?.[layer.style.strokeColorFieldKey] || payload.userValues?.[layer.style.strokeColorFieldKey]
        : undefined);

    const strokePx = ev.strokeWidthPx * scaleFactor;

    switch (layer.type) {
      case 'rect': {
        const baseR = (layer.style.borderRadius ?? 0) * scaleFactor;
        const targetR = layer.style.morphTarget?.borderRadius !== undefined
          ? layer.style.morphTarget.borderRadius * scaleFactor
          : baseR;
        const r = lerp(baseR, targetR, morphT);
        drawRoundedRectPath(ctx, localX, localY, w, h, r);
        applyStyleFillAndStroke(
          ctx,
          layer.style,
          localX,
          localY,
          w,
          h,
          strokePx,
          ev.trimStart,
          ev.trimEnd,
          ev.trimOffset,
          (w + h) * 2,
          fillOverride,
          strokeOverride
        );
        if (layer.style.lightSweep?.enabled) {
          drawRoundedRectPath(ctx, localX, localY, w, h, r);
          drawLightSweepOverlay(ctx, layer.style, localX, localY, w, h, ev.sweepProgress);
        }
        break;
      }

      case 'circle': {
        const rx = w * 0.5;
        const ry = h * 0.5;
        const perimeter = Math.PI * (3 * (rx + ry) - Math.sqrt((3 * rx + ry) * (rx + 3 * ry)));
        ctx.beginPath();
        ctx.ellipse(localX + rx, localY + ry, rx, ry, 0, 0, Math.PI * 2);
        applyStyleFillAndStroke(
          ctx,
          layer.style,
          localX,
          localY,
          w,
          h,
          strokePx,
          ev.trimStart,
          ev.trimEnd,
          ev.trimOffset,
          perimeter,
          fillOverride,
          strokeOverride
        );
        if (layer.style.lightSweep?.enabled) {
          ctx.beginPath();
          ctx.ellipse(localX + rx, localY + ry, rx, ry, 0, 0, Math.PI * 2);
          drawLightSweepOverlay(ctx, layer.style, localX, localY, w, h, ev.sweepProgress);
        }
        break;
      }

      case 'line': {
        const isVertical = h > w * 1.5;
        ctx.beginPath();
        if (isVertical) {
          ctx.moveTo(localX + w * 0.5, localY);
          ctx.lineTo(localX + w * 0.5, localY + h);
        } else {
          ctx.moveTo(localX, localY + h * 0.5);
          ctx.lineTo(localX + w, localY + h * 0.5);
        }
        const lineLen = isVertical ? h : w;
        const effectiveStrokeW = Math.max(1.5 * scaleFactor, strokePx || 3 * scaleFactor);
        const lineColor = strokeOverride || fillOverride || layer.style.strokeColor || layer.style.fill || '#D4A359';
        applyStyleFillAndStroke(
          ctx,
          layer.style,
          localX,
          localY,
          w,
          h,
          effectiveStrokeW,
          ev.trimStart,
          ev.trimEnd,
          ev.trimOffset,
          lineLen,
          undefined,
          lineColor,
          true
        );
        break;
      }

      case 'shape':
      case 'decorative': {
        const preset: MotionShapePreset = layer.style.shapePreset ?? (layer.type === 'decorative' ? 'grid_dots' : 'hexagon');
        const baseSides = layer.style.sides ?? 6;
        const targetSides = layer.style.morphTarget?.sides ?? baseSides;
        const curSides = lerp(baseSides, targetSides, morphT);
        traceShapePreset(ctx, preset, localX, localY, w, h, curSides, morphT);
        const isStrokeOnly =
          preset === 'corner_brackets' || preset === 'arrow_icon' || preset === 'ticks' || preset === 'ring_ticks';
        applyStyleFillAndStroke(
          ctx,
          layer.style,
          localX,
          localY,
          w,
          h,
          isStrokeOnly ? Math.max(1.5 * scaleFactor, strokePx || 2.5 * scaleFactor) : strokePx,
          ev.trimStart,
          ev.trimEnd,
          ev.trimOffset,
          (w + h) * 2,
          fillOverride,
          strokeOverride || (isStrokeOnly ? fillOverride || layer.style.fill : undefined),
          isStrokeOnly
        );
        if (!isStrokeOnly && layer.style.lightSweep?.enabled) {
          traceShapePreset(ctx, preset, localX, localY, w, h, curSides, morphT);
          drawLightSweepOverlay(ctx, layer.style, localX, localY, w, h, ev.sweepProgress);
        }
        break;
      }

      case 'svg_path': {
        drawSvgPathLayer(
          ctx,
          layer,
          localX,
          localY,
          w,
          h,
          strokePx,
          ev.trimStart,
          ev.trimEnd,
          ev.trimOffset,
          fillOverride,
          strokeOverride
        );
        break;
      }

      case 'logo':
      case 'image': {
        const imgKey = layer.style.imageFieldKey;
        const imgOverride = imgKey ? payload.userLogos?.[imgKey] || payload.userValues?.[imgKey] : undefined;
        const slotData =
          payload.imageSlotsData?.[layer.id] ||
          (imgKey ? payload.imageSlotsData?.[imgKey] : undefined) ||
          (layer.type === 'logo' ? payload.imageSlotsData?.['logo'] : undefined);
        drawImageOrLogoLayer(
          ctx,
          layer,
          localX,
          localY,
          w,
          h,
          imgOverride,
          fillOverride,
          ev.sweepProgress,
          scaleFactor,
          slotData
        );
        break;
      }

      case 'text': {
        const textFieldKey = layer.textStyle?.fieldKey;
        const textOverride =
          (textFieldKey ? payload.userValues?.[textFieldKey] : undefined) ??
          payload.userValues?.[layer.id];
        const slotFontOverride =
          (textFieldKey ? payload.textFontOverrides?.[textFieldKey] : undefined) ??
          payload.textFontOverrides?.[layer.id];
        const slotColorOverride =
          (textFieldKey ? payload.textColorOverrides?.[textFieldKey] : undefined) ??
          payload.textColorOverrides?.[layer.id];
        const slotSizeOverride =
          (textFieldKey ? payload.textSizeOverrides?.[textFieldKey] : undefined) ??
          payload.textSizeOverrides?.[layer.id];

        const mergedTextOverride: MotionUserLayerOverride | undefined =
          layerUserOverride || slotFontOverride || slotColorOverride || slotSizeOverride
            ? {
                ...(layerUserOverride || {}),
                ...(!layer.locked && !layer.customizationRule?.locked
                  ? {
                      ...(slotFontOverride ? { fontFamily: resolveFontWithFallback(slotFontOverride) } : {}),
                      ...(slotColorOverride ? { fill: slotColorOverride } : {}),
                      ...(typeof slotSizeOverride === 'number' && slotSizeOverride > 0
                        ? { fontSize: slotSizeOverride }
                        : {}),
                    }
                  : {}),
              }
            : undefined;

        drawTextLayer(
          ctx,
          ev,
          localX,
          localY,
          w,
          h,
          scaleFactor,
          textOverride,
          fillOverride,
          strokeOverride,
          mergedTextOverride
        );
        break;
      }

      case 'group': {
        // Container layer: children render independently with inherited group transform/opacity
        break;
      }
    }

    if (options.selectedLayerId && options.selectedLayerId === layer.id) {
      ctx.strokeStyle = '#E4B872';
      ctx.lineWidth = Math.max(1.5, 2 * scaleFactor);
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(localX, localY, w, h);
    }

    ctx.restore();
  }

  if (options.showSafeArea) {
    drawSafeAreaGuides(ctx, canvasW, canvasH, tpl.safeAreaPct);
  }

  ctx.restore();
}
