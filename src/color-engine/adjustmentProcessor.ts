import {
  ActiveLutPayload,
  WebGLColorPipeline,
  hasActiveColorTransform,
  hexToRgbNormalized,
} from './colorProcessor';
import {
  ColorAdjustments,
  DuotoneConfig,
  EffectConfig,
  LutReference,
} from '../types/studio';
import { DEFAULT_COLOR_ADJUSTMENTS } from '../types/template';
import { computeClipFadeAlpha } from '../utils/canvasOverlayRenderer';

export interface RenderableAdjustmentLayer {
  id: string;
  startTime: number;
  endTime: number;
  duration: number;
  opacity: number;
  fadeIn: number;
  fadeOut: number;
  gaussianBlur: number; // px at 1080p reference resolution (0..40)
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effectConfig?: EffectConfig;
  affectText?: boolean;
}

export interface AdjustmentBlurScratch {
  padCanvas: HTMLCanvasElement | OffscreenCanvas | null;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function createMatchingCanvas(
  likeCanvas: HTMLCanvasElement | OffscreenCanvas,
  w: number,
  h: number
): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined' && likeCanvas instanceof OffscreenCanvas) {
    return new OffscreenCanvas(w, h);
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/**
 * Applies Gaussian Blur with edge-pixel clamping in a scratch padded buffer
 * so edges never darken or turn semi-transparent.
 */
export function applyEdgeClampedGaussianBlur(
  targetCanvas: HTMLCanvasElement | OffscreenCanvas,
  targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  blurPx: number,
  scratch?: AdjustmentBlurScratch
): void {
  if (blurPx <= 0.15 || width < 2 || height < 2) return;

  const safeBlur = clamp(blurPx, 0, 80);
  const pad = Math.min(120, Math.ceil(safeBlur * 2.5) + 4);
  const pw = width + pad * 2;
  const ph = height + pad * 2;

  let padCanvas = scratch?.padCanvas ?? null;
  if (!padCanvas) {
    padCanvas = createMatchingCanvas(targetCanvas, pw, ph);
    if (scratch) scratch.padCanvas = padCanvas;
  } else if (padCanvas.width !== pw || padCanvas.height !== ph) {
    padCanvas.width = pw;
    padCanvas.height = ph;
  }

  const pCtx = padCanvas.getContext('2d') as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
  if (!pCtx) return;

  pCtx.clearRect(0, 0, pw, ph);
  // Center frame
  pCtx.drawImage(targetCanvas, 0, 0, width, height, pad, pad, width, height);
  // Clamp 1px edge strips outward
  pCtx.drawImage(targetCanvas, 0, 0, width, 1, pad, 0, width, pad);
  pCtx.drawImage(targetCanvas, 0, height - 1, width, 1, pad, pad + height, width, pad);
  pCtx.drawImage(targetCanvas, 0, 0, 1, height, 0, pad, pad, height);
  pCtx.drawImage(targetCanvas, width - 1, 0, 1, height, pad + width, pad, pad, height);
  // Clamp 1px corners
  pCtx.drawImage(targetCanvas, 0, 0, 1, 1, 0, 0, pad, pad);
  pCtx.drawImage(targetCanvas, width - 1, 0, 1, 1, pad + width, 0, pad, pad);
  pCtx.drawImage(targetCanvas, 0, height - 1, 1, 1, 0, pad + height, pad, pad);
  pCtx.drawImage(
    targetCanvas,
    width - 1,
    height - 1,
    1,
    1,
    pad + width,
    pad + height,
    pad,
    pad
  );

  const rawCtx = targetCtx as unknown as {
    filter?: string;
    imageSmoothingEnabled?: boolean;
  };
  targetCtx.save();
  if (typeof rawCtx.filter === 'string') {
    rawCtx.filter = `blur(${safeBlur.toFixed(2)}px)`;
    targetCtx.clearRect(0, 0, width, height);
    targetCtx.drawImage(padCanvas, -pad, -pad);
  } else {
    // Fallback multi-step downscale blur if ctx.filter is unavailable
    const stepScale = Math.max(0.12, 1 / (1 + safeBlur * 0.28));
    const sw = Math.max(2, Math.round(width * stepScale));
    const sh = Math.max(2, Math.round(height * stepScale));
    const tmp = createMatchingCanvas(targetCanvas, sw, sh);
    const tCtx = tmp.getContext('2d') as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    if (tCtx) {
      tCtx.imageSmoothingEnabled = true;
      tCtx.drawImage(targetCanvas, 0, 0, sw, sh);
      targetCtx.imageSmoothingEnabled = true;
      targetCtx.drawImage(tmp, 0, 0, sw, sh, 0, 0, width, height);
    }
  }
  targetCtx.restore();
}

function scaleAdjustments(
  adj: ColorAdjustments | undefined,
  strength: number
): ColorAdjustments {
  const base = adj ?? DEFAULT_COLOR_ADJUSTMENTS;
  return {
    exposure: base.exposure * strength,
    contrast: base.contrast * strength,
    saturation: base.saturation * strength,
    temperature: base.temperature * strength,
    tint: base.tint * strength,
    highlights: base.highlights * strength,
    shadows: base.shadows * strength,
    gamma: 1 + (base.gamma - 1) * strength,
    ...(base.duotone?.enabled
      ? {
          duotone: {
            ...base.duotone,
            intensity: clamp((base.duotone.intensity ?? 0.8) * strength, 0, 1),
          },
        }
      : {}),
  };
}

export function applyAdjustmentLayersToCanvas(
  targetCanvas: HTMLCanvasElement | OffscreenCanvas,
  targetCtx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  width: number,
  height: number,
  timelineTimeSec: number,
  layers: RenderableAdjustmentLayer[],
  colorPipeline: WebGLColorPipeline,
  lutMap: Map<string, ActiveLutPayload>,
  scratch?: AdjustmentBlurScratch
): void {
  if (!layers || layers.length === 0) return;
  const refScale = Math.min(width, height) / 1080;

  for (const layer of layers) {
    if (timelineTimeSec < layer.startTime || timelineTimeSec >= layer.endTime) {
      continue;
    }

    const fadeAlpha = computeClipFadeAlpha(
      layer.startTime,
      layer.duration,
      layer.fadeIn,
      layer.fadeOut,
      timelineTimeSec
    );
    const strength = clamp((layer.opacity ?? 1) * fadeAlpha, 0, 1);
    if (strength <= 0.002) continue;

    // 1. Gaussian Blur (plus optional blur_in / blur_out motion preset)
    let blurAt1080 = Math.max(0, layer.gaussianBlur || 0);
    const eff = layer.effectConfig;
    if (eff && eff.preset !== 'none') {
      const localT = Math.max(0, timelineTimeSec - layer.startTime);
      const p = clamp(localT / Math.max(0.2, layer.duration), 0, 1);
      const inten = clamp(eff.intensity ?? 0.6, 0, 1);
      if (eff.preset === 'blur_in') {
        blurAt1080 += (1 - Math.min(1, p * 2.2)) * 22 * inten;
      } else if (eff.preset === 'blur_out') {
        blurAt1080 += Math.max(0, (p - 0.55) / 0.45) * 22 * inten;
      }
    }

    const blurPx = blurAt1080 * strength * refScale;
    if (blurPx > 0.15) {
      applyEdgeClampedGaussianBlur(
        targetCanvas,
        targetCtx,
        width,
        height,
        blurPx,
        scratch
      );
    }

    // 2. Color Grading & 3D Cube LUT
    const scaledAdj = scaleAdjustments(layer.colorAdjustments, strength);
    const scaledLut: LutReference | undefined =
      layer.lut && layer.lut.enabled && layer.lut.lutId
        ? {
            lutId: layer.lut.lutId,
            enabled: true,
            intensity: clamp((layer.lut.intensity ?? 1) * strength, 0, 1),
          }
        : undefined;

    if (hasActiveColorTransform(scaledAdj, scaledLut)) {
      const lutPayload =
        scaledLut && scaledLut.lutId ? lutMap.get(scaledLut.lutId) ?? null : null;
      const processed = colorPipeline.processCanvas(
        targetCanvas,
        width,
        height,
        scaledAdj,
        lutPayload,
        lutPayload && scaledLut ? scaledLut.intensity : 0
      );
      if (processed && processed !== targetCanvas) {
        targetCtx.save();
        targetCtx.globalCompositeOperation = 'copy';
        targetCtx.drawImage(processed, 0, 0, width, height);
        targetCtx.restore();
      }
    }

    // 3. Optional Vignette preset on Adjustment Layer
    if (eff?.preset === 'vignette') {
      const inten = clamp((eff.intensity ?? 0.6) * strength, 0, 1);
      if (inten > 0.01) {
        const grad = targetCtx.createRadialGradient(
          width / 2,
          height / 2,
          Math.min(width, height) * 0.28,
          width / 2,
          height / 2,
          Math.max(width, height) * 0.72
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, `rgba(0,0,0,${(0.75 * inten).toFixed(2)})`);
        targetCtx.save();
        targetCtx.fillStyle = grad;
        targetCtx.fillRect(0, 0, width, height);
        targetCtx.restore();
      }
    }
  }
}

/**
 * Serializes an ActiveLutPayload into standard Adobe .cube 3D LUT text
 * with intensity pre-blended against identity so FFmpeg lut3d matches WebGL output.
 */
export function cubeLutToCubeText(lut: ActiveLutPayload, intensity = 1): string {
  const N = lut.size;
  const maxIdx = Math.max(1, N - 1);
  const k = clamp(intensity, 0, 1);
  const lines: string[] = [
    `TITLE "${lut.id}"`,
    `LUT_3D_SIZE ${N}`,
    `DOMAIN_MIN ${lut.domainMin[0].toFixed(6)} ${lut.domainMin[1].toFixed(6)} ${lut.domainMin[2].toFixed(6)}`,
    `DOMAIN_MAX ${lut.domainMax[0].toFixed(6)} ${lut.domainMax[1].toFixed(6)} ${lut.domainMax[2].toFixed(6)}`,
  ];

  for (let b = 0; b < N; b++) {
    const idB = b / maxIdx;
    for (let g = 0; g < N; g++) {
      const idG = g / maxIdx;
      for (let r = 0; r < N; r++) {
        const idR = r / maxIdx;
        const base = ((b * N + g) * N + r) * 3;
        const lr = clamp(idR + (lut.data[base] - idR) * k, 0, 1);
        const lg = clamp(idG + (lut.data[base + 1] - idG) * k, 0, 1);
        const lb = clamp(idB + (lut.data[base + 2] - idB) * k, 0, 1);
        lines.push(`${lr.toFixed(6)} ${lg.toFixed(6)} ${lb.toFixed(6)}`);
      }
    }
  }

  return `${lines.join('\n')}\n`;
}

export function duotoneToCubeText(duotone: DuotoneConfig, size = 17): string {
  const N = Math.max(4, Math.min(33, size));
  const maxIdx = Math.max(1, N - 1);
  const k = clamp(duotone.intensity ?? 0.8, 0, 1);
  const s = hexToRgbNormalized(duotone.shadowColor, [0.06, 0.08, 0.14]);
  const h = hexToRgbNormalized(duotone.highlightColor, [0.83, 0.64, 0.35]);
  const lines: string[] = [
    `TITLE "Duotone_${duotone.presetId || 'custom'}"`,
    `LUT_3D_SIZE ${N}`,
    `DOMAIN_MIN 0.000000 0.000000 0.000000`,
    `DOMAIN_MAX 1.000000 1.000000 1.000000`,
  ];

  for (let b = 0; b < N; b++) {
    const idB = b / maxIdx;
    for (let g = 0; g < N; g++) {
      const idG = g / maxIdx;
      for (let r = 0; r < N; r++) {
        const idR = r / maxIdx;
        const luma = 0.2126 * idR + 0.7152 * idG + 0.0722 * idB;
        const dr = s[0] + (h[0] - s[0]) * luma;
        const dg = s[1] + (h[1] - s[1]) * luma;
        const db = s[2] + (h[2] - s[2]) * luma;
        lines.push(
          `${clamp(idR + (dr - idR) * k, 0, 1).toFixed(6)} ${clamp(
            idG + (dg - idG) * k,
            0,
            1
          ).toFixed(6)} ${clamp(idB + (db - idB) * k, 0, 1).toFixed(6)}`
        );
      }
    }
  }
  return `${lines.join('\n')}\n`;
}
