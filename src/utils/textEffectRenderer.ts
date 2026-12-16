import { TextShadowConfig, TextStrokeLayer } from '../types/studio';
import { segmentGraphemes } from './titleAnimationEngine';

export type Canvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

export const DEFAULT_TEXT_SHADOW: TextShadowConfig = {
  enabled: false,
  color: '#000000',
  opacity: 0.78,
  blur: 8,
  offsetX: 0,
  offsetY: 3,
};

export function createDefaultStrokeLayer(index = 0): TextStrokeLayer {
  const palette = ['#0B0C0E', '#FFFFFF', '#D4A359', '#991B1B'];
  return {
    id: `stk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    enabled: true,
    color: palette[index % palette.length],
    width: index === 0 ? 5 : 4,
    gap: 0,
    opacity: 1,
  };
}

export function cloneTextStrokes(
  strokes?: TextStrokeLayer[]
): TextStrokeLayer[] | undefined {
  if (!strokes) return undefined;
  return strokes.map((s) => ({ ...s }));
}

export function cloneTextShadow(
  shadow?: TextShadowConfig
): TextShadowConfig | undefined {
  if (!shadow) return undefined;
  return { ...shadow };
}

export interface TextEffectPreset {
  id: string;
  label: string;
  description: string;
  strokes: TextStrokeLayer[];
  textShadow: TextShadowConfig;
}

export const TEXT_EFFECT_PRESETS: TextEffectPreset[] = [
  {
    id: 'clean',
    label: 'Mặc định sạch',
    description: 'Không viền, bóng nhẹ dễ đọc',
    strokes: [],
    textShadow: {
      enabled: true,
      color: '#000000',
      opacity: 0.55,
      blur: 6,
      offsetX: 0,
      offsetY: 2,
    },
  },
  {
    id: 'broadcast_outline',
    label: 'Viền Đen TV',
    description: '1 lớp viền đen sắc nét + bóng mềm',
    strokes: [
      {
        id: 'pre_b1',
        enabled: true,
        color: '#0B0C0E',
        width: 6,
        gap: 0,
        opacity: 1,
      },
    ],
    textShadow: {
      enabled: true,
      color: '#000000',
      opacity: 0.72,
      blur: 8,
      offsetX: 0,
      offsetY: 4,
    },
  },
  {
    id: 'double_bw',
    label: '2 Lớp Trắng–Đen',
    description: 'Viền trắng trong + viền đen ngoài nổi bật',
    strokes: [
      {
        id: 'pre_bw1',
        enabled: true,
        color: '#FFFFFF',
        width: 4,
        gap: 0,
        opacity: 1,
      },
      {
        id: 'pre_bw2',
        enabled: true,
        color: '#0B0C0E',
        width: 6,
        gap: 0,
        opacity: 1,
      },
    ],
    textShadow: {
      enabled: true,
      color: '#000000',
      opacity: 0.8,
      blur: 10,
      offsetX: 2,
      offsetY: 5,
    },
  },
  {
    id: 'split_gold',
    label: 'Tách Viền Gold',
    description: '2 lớp viền có khoảng hở sang trọng',
    strokes: [
      {
        id: 'pre_sg1',
        enabled: true,
        color: '#0B0C0E',
        width: 4,
        gap: 0,
        opacity: 1,
      },
      {
        id: 'pre_sg2',
        enabled: true,
        color: '#D4A359',
        width: 4,
        gap: 3,
        opacity: 1,
      },
    ],
    textShadow: {
      enabled: true,
      color: '#000000',
      opacity: 0.75,
      blur: 12,
      offsetX: 0,
      offsetY: 4,
    },
  },
  {
    id: 'hard_3d',
    label: 'Đổ Bóng 3D',
    description: 'Viền đậm + bóng cứng lệch góc',
    strokes: [
      {
        id: 'pre_3d1',
        enabled: true,
        color: '#0B0C0E',
        width: 5,
        gap: 0,
        opacity: 1,
      },
    ],
    textShadow: {
      enabled: true,
      color: '#0B0C0E',
      opacity: 0.95,
      blur: 0,
      offsetX: 5,
      offsetY: 5,
    },
  },
  {
    id: 'neon_glow',
    label: 'Phát Sáng',
    description: 'Viền sáng + hào quang dịu',
    strokes: [
      {
        id: 'pre_ng1',
        enabled: true,
        color: '#0B0C0E',
        width: 3,
        gap: 0,
        opacity: 1,
      },
    ],
    textShadow: {
      enabled: true,
      color: '#D4A359',
      opacity: 0.9,
      blur: 18,
      offsetX: 0,
      offsetY: 0,
    },
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').replace('#', '').trim();
  const safeAlpha = Math.max(0, Math.min(1, alpha));
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${safeAlpha})`;
  }
  return `rgba(0, 0, 0, ${safeAlpha})`;
}

interface ComputedStrokeRing {
  color: string;
  opacity: number;
  gapPx: number;
  innerRadius: number;
  outerRadius: number;
}

function computeStrokeRings(
  strokes: TextStrokeLayer[] | undefined,
  scaleFactor: number
): { rings: ComputedStrokeRing[]; maxRadius: number } {
  if (!strokes || strokes.length === 0) {
    return { rings: [], maxRadius: 0 };
  }
  const rings: ComputedStrokeRing[] = [];
  let cursor = 0;
  for (const s of strokes) {
    if (!s.enabled || !Number.isFinite(s.width) || s.width <= 0) continue;
    const gapPx = Math.max(0, (s.gap ?? 0) * scaleFactor);
    const widthPx = Math.max(0.5, s.width * scaleFactor);
    const innerRadius = cursor + gapPx;
    const outerRadius = innerRadius + widthPx;
    rings.push({
      color: s.color || '#000000',
      opacity: Math.max(0, Math.min(1, s.opacity ?? 1)),
      gapPx,
      innerRadius,
      outerRadius,
    });
    cursor = outerRadius;
  }
  return { rings, maxRadius: cursor };
}

/**
 * Computes extra pixel padding around a text box needed so multi-layer strokes
 * and drop shadows do not clip during FFmpeg/WebCodecs cropping.
 */
export function computeTextEffectPaddingPx(
  strokes: TextStrokeLayer[] | undefined,
  textShadow: TextShadowConfig | undefined,
  scaleFactor: number
): number {
  const { maxRadius } = computeStrokeRings(strokes, scaleFactor);
  let shadowExpand = 0;
  if (textShadow?.enabled) {
    const blur = Math.max(0, textShadow.blur * scaleFactor);
    const ox = Math.abs(textShadow.offsetX * scaleFactor);
    const oy = Math.abs(textShadow.offsetY * scaleFactor);
    shadowExpand = blur + Math.max(ox, oy);
  }
  return Math.ceil(maxRadius + shadowExpand);
}

function measureRunWidth(
  ctx: Canvas2DContext,
  text: string,
  letterSpacingPx = 0
): number {
  const base = ctx.measureText(text).width;
  if (Math.abs(letterSpacingPx) < 0.1) return base;
  const graphemes = segmentGraphemes(text);
  if (graphemes.length <= 1) return base;
  return base + letterSpacingPx * (graphemes.length - 1);
}

function paintTextPrimitive(
  ctx: Canvas2DContext,
  mode: 'fill' | 'stroke',
  text: string,
  anchorX: number,
  y: number,
  align: CanvasTextAlign,
  letterSpacingPx = 0
): void {
  const graphemes = segmentGraphemes(text);
  if (Math.abs(letterSpacingPx) < 0.1 || graphemes.length <= 1) {
    ctx.textAlign = align;
    if (mode === 'fill') ctx.fillText(text, anchorX, y);
    else ctx.strokeText(text, anchorX, y);
    return;
  }

  const totalW = measureRunWidth(ctx, text, letterSpacingPx);
  let startX = anchorX;
  if (align === 'center') startX = anchorX - totalW / 2;
  else if (align === 'right' || align === 'end') startX = anchorX - totalW;

  ctx.save();
  ctx.textAlign = 'left';
  let cursorX = startX;
  for (const ch of graphemes) {
    if (mode === 'fill') ctx.fillText(ch, cursorX, y);
    else ctx.strokeText(ch, cursorX, y);
    cursorX += ctx.measureText(ch).width + letterSpacingPx;
  }
  ctx.restore();
}

let cachedScratchCanvas: HTMLCanvasElement | OffscreenCanvas | null = null;
let cachedScratchCtx: Canvas2DContext | null = null;

function getScratchSurface(
  width: number,
  height: number
): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Canvas2DContext } | null {
  const safeW = Math.max(2, Math.ceil(width));
  const safeH = Math.max(2, Math.ceil(height));

  if (!cachedScratchCanvas) {
    if (typeof OffscreenCanvas !== 'undefined') {
      cachedScratchCanvas = new OffscreenCanvas(safeW, safeH);
    } else if (typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = safeW;
      c.height = safeH;
      cachedScratchCanvas = c;
    }
    if (cachedScratchCanvas) {
      cachedScratchCtx = cachedScratchCanvas.getContext('2d') as Canvas2DContext | null;
    }
  }

  if (!cachedScratchCanvas || !cachedScratchCtx) return null;

  if (cachedScratchCanvas.width < safeW || cachedScratchCanvas.height < safeH) {
    cachedScratchCanvas.width = Math.max(cachedScratchCanvas.width, safeW);
    cachedScratchCanvas.height = Math.max(cachedScratchCanvas.height, safeH);
  }
  cachedScratchCtx.clearRect(0, 0, safeW, safeH);
  return { canvas: cachedScratchCanvas, ctx: cachedScratchCtx };
}

function applyShadowToCtx(
  ctx: Canvas2DContext,
  textShadow: TextShadowConfig | undefined,
  scaleFactor: number,
  defaultShadowWhenUnset: boolean
): boolean {
  if (textShadow) {
    if (!textShadow.enabled) {
      ctx.shadowColor = 'transparent';
      ctx.shadowBlur = 0;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      return false;
    }
    ctx.shadowColor = hexToRgba(textShadow.color || '#000000', textShadow.opacity ?? 0.75);
    ctx.shadowBlur = Math.max(0, textShadow.blur * scaleFactor);
    ctx.shadowOffsetX = textShadow.offsetX * scaleFactor;
    ctx.shadowOffsetY = textShadow.offsetY * scaleFactor;
    return true;
  }

  if (defaultShadowWhenUnset) {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = Math.max(2, Math.round(5 * scaleFactor));
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = Math.max(1, Math.round(2 * scaleFactor));
    return true;
  }

  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
  return false;
}

function clearCtxShadow(ctx: Canvas2DContext): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

export interface DrawStyledTextRunOptions {
  text: string;
  x: number;
  y: number;
  align: CanvasTextAlign;
  baseline: CanvasTextBaseline;
  font: string;
  fillColor: string;
  letterSpacingPx?: number;
  scaleFactor: number;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
  defaultShadowWhenUnset?: boolean;
}

/**
 * Renders a single line/word run with optional multi-layer strokes (with thickness,
 * color, opacity, and outward gap separation) and drop shadow on either
 * CanvasRenderingContext2D or OffscreenCanvasRenderingContext2D.
 */
export function drawStyledTextRun(
  ctx: Canvas2DContext,
  opts: DrawStyledTextRunOptions
): void {
  const text = opts.text;
  if (!text) return;

  const letterSpacingPx = opts.letterSpacingPx ?? 0;
  const defaultShadow = opts.defaultShadowWhenUnset ?? true;
  const { rings, maxRadius } = computeStrokeRings(opts.strokes, opts.scaleFactor);

  ctx.save();
  ctx.font = opts.font;
  ctx.textBaseline = opts.baseline;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.miterLimit = 2;

  const needsKnockoutScratch = rings.some(
    (r) => r.gapPx > 0.25 || r.opacity < 0.99
  );

  // Path A: Scratch-canvas compositing when any stroke has gap > 0 or opacity < 1
  if (needsKnockoutScratch && rings.length > 0) {
    const fontMatch = /(\d+(?:\.\d+)?)px/.exec(opts.font);
    const approxFontPx = fontMatch ? parseFloat(fontMatch[1]) : 40;
    const totalW = measureRunWidth(ctx, text, letterSpacingPx);
    const pad = Math.ceil(maxRadius + Math.max(10, approxFontPx * 0.45));
    const surfW = Math.ceil(totalW + pad * 2);
    const surfH = Math.ceil(approxFontPx * 1.65 + pad * 2);

    const surface = getScratchSurface(surfW, surfH);
    if (surface) {
      const { canvas: sCanvas, ctx: sCtx } = surface;
      sCtx.save();
      sCtx.font = opts.font;
      sCtx.textBaseline = opts.baseline;
      sCtx.textAlign = 'left';
      sCtx.lineJoin = 'round';
      sCtx.lineCap = 'round';
      sCtx.miterLimit = 2;

      let localY = pad;
      if (opts.baseline === 'middle') localY = surfH / 2;
      else if (opts.baseline === 'bottom') localY = surfH - pad;
      else if (opts.baseline !== 'top') localY = Math.round(surfH * 0.65);

      const localX = pad;

      // Paint rings from outermost to innermost
      for (let i = rings.length - 1; i >= 0; i--) {
        const ring = rings[i];
        sCtx.globalCompositeOperation = 'source-over';
        sCtx.globalAlpha = ring.opacity;
        sCtx.strokeStyle = ring.color;
        sCtx.lineWidth = ring.outerRadius * 2;
        paintTextPrimitive(sCtx, 'stroke', text, localX, localY, 'left', letterSpacingPx);

        // Carve transparent gap or prevent inner semi-transparent overlap
        if (ring.innerRadius > 0.25) {
          sCtx.globalCompositeOperation = 'destination-out';
          sCtx.globalAlpha = 1;
          sCtx.strokeStyle = '#000000';
          sCtx.lineWidth = ring.innerRadius * 2;
          paintTextPrimitive(sCtx, 'stroke', text, localX, localY, 'left', letterSpacingPx);
          if (i === 0) {
            sCtx.fillStyle = '#000000';
            paintTextPrimitive(sCtx, 'fill', text, localX, localY, 'left', letterSpacingPx);
          }
        }
      }

      // Draw fill on top
      sCtx.globalCompositeOperation = 'source-over';
      sCtx.globalAlpha = 1;
      sCtx.fillStyle = opts.fillColor;
      paintTextPrimitive(sCtx, 'fill', text, localX, localY, 'left', letterSpacingPx);
      sCtx.restore();

      let mainLeftX = opts.x;
      if (opts.align === 'center') mainLeftX = opts.x - totalW / 2;
      else if (opts.align === 'right' || opts.align === 'end') mainLeftX = opts.x - totalW;

      applyShadowToCtx(ctx, opts.textShadow, opts.scaleFactor, defaultShadow);
      ctx.drawImage(
        sCanvas as CanvasImageSource,
        0,
        0,
        surfW,
        surfH,
        mainLeftX - pad,
        opts.y - localY,
        surfW,
        surfH
      );
      ctx.restore();
      return;
    }
  }

  // Path B: Fast direct drawing (no gaps, opaque strokes)
  if (rings.length > 0) {
    for (let i = rings.length - 1; i >= 0; i--) {
      const ring = rings[i];
      if (i === rings.length - 1) {
        applyShadowToCtx(ctx, opts.textShadow, opts.scaleFactor, defaultShadow);
      } else {
        clearCtxShadow(ctx);
      }
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = ring.outerRadius * 2;
      paintTextPrimitive(ctx, 'stroke', text, opts.x, opts.y, opts.align, letterSpacingPx);
    }
    clearCtxShadow(ctx);
  } else {
    const hasShadow = applyShadowToCtx(ctx, opts.textShadow, opts.scaleFactor, defaultShadow);
    const fillHex = opts.fillColor.startsWith('#') ? opts.fillColor.slice(1) : '';
    const isLightText =
      fillHex.length === 6
        ? (parseInt(fillHex.slice(0, 2), 16) * 299 +
            parseInt(fillHex.slice(2, 4), 16) * 587 +
            parseInt(fillHex.slice(4, 6), 16) * 114) /
            1000 >=
          115
        : true;
    if (defaultShadow && !opts.textShadow && isLightText && hasShadow) {
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.44)';
      ctx.lineWidth = Math.max(1, Math.round(2 * opts.scaleFactor));
      paintTextPrimitive(ctx, 'stroke', text, opts.x, opts.y, opts.align, letterSpacingPx);
      clearCtxShadow(ctx);
    }
  }

  ctx.fillStyle = opts.fillColor;
  paintTextPrimitive(ctx, 'fill', text, opts.x, opts.y, opts.align, letterSpacingPx);
  ctx.restore();
}
