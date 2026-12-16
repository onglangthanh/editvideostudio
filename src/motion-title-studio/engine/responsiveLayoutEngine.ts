import {
  MotionTitleAspectRatio,
  MotionTitleLayer,
  MotionTitlePresetAspectRatio,
  MotionTitleTemplate,
} from '../types';
import { clamp } from './easing';

export type CanvasAspectCategory =
  | 'ultra_wide'
  | 'landscape'
  | 'square'
  | 'portrait'
  | 'ultra_tall';

export interface ResolvedCanvasDimensions {
  width: number;
  height: number;
  aspectRatio: MotionTitleAspectRatio;
  ratioValue: number;
  category: CanvasAspectCategory;
}

export interface AdaptiveLayerGeometry {
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  fontSizeScale: number;
  textAlignOverride?: 'left' | 'center' | 'right';
  visible: boolean;
}

export const MIN_CUSTOM_DIM_PX = 256;
export const MAX_CUSTOM_DIM_PX = 4096;

export function clampCustomDimensions(
  width: number,
  height: number
): { width: number; height: number } {
  const safeW = Math.round(clamp(Number.isFinite(width) ? width : 1920, MIN_CUSTOM_DIM_PX, MAX_CUSTOM_DIM_PX));
  const safeH = Math.round(clamp(Number.isFinite(height) ? height : 600, MIN_CUSTOM_DIM_PX, MAX_CUSTOM_DIM_PX));
  return {
    width: safeW % 2 === 0 ? safeW : safeW + 1,
    height: safeH % 2 === 0 ? safeH : safeH + 1,
  };
}

export function classifyAspectCategory(width: number, height: number): CanvasAspectCategory {
  const r = width / Math.max(1, height);
  if (r >= 2.2) return 'ultra_wide';
  if (r > 1.25) return 'landscape';
  if (r >= 0.8) return 'square';
  if (r >= 0.48) return 'portrait';
  return 'ultra_tall';
}

export function resolveTargetCanvasDimensions(
  aspectRatio: MotionTitleAspectRatio,
  customDimensions?: { width: number; height: number },
  templateDimensions?: MotionTitleTemplate['canvasDimensions']
): ResolvedCanvasDimensions {
  let width = 1920;
  let height = 1080;

  if (aspectRatio === 'custom') {
    const raw =
      customDimensions ??
      templateDimensions?.custom ??
      { width: 1920, height: 600 };
    const clamped = clampCustomDimensions(raw.width, raw.height);
    width = clamped.width;
    height = clamped.height;
  } else {
    const presetKey = aspectRatio as MotionTitlePresetAspectRatio;
    const fromTpl = templateDimensions?.[presetKey];
    if (fromTpl && fromTpl.width > 0 && fromTpl.height > 0) {
      width = fromTpl.width;
      height = fromTpl.height;
    } else if (presetKey === '9:16') {
      width = 1080;
      height = 1920;
    } else if (presetKey === '1:1') {
      width = 1080;
      height = 1080;
    } else {
      width = 1920;
      height = 1080;
    }
  }

  return {
    width,
    height,
    aspectRatio,
    ratioValue: width / Math.max(1, height),
    category: classifyAspectCategory(width, height),
  };
}

/**
 * Re-organizes layer position, box size, and typography scale across 16:9, 9:16, 1:1,
 * and arbitrary Custom W×H canvases without naive cropping or stretching.
 */
export function computeAdaptiveLayerGeometry(
  layer: MotionTitleLayer,
  aspectRatio: MotionTitleAspectRatio,
  targetW: number,
  targetH: number,
  safeMarginPct = 5,
  userOverrideXY?: { x?: number; y?: number; visible?: boolean }
): AdaptiveLayerGeometry {
  const explicitOverride = layer.aspectOverrides?.[aspectRatio];
  const baseVisible =
    userOverrideXY?.visible !== undefined
      ? userOverrideXY.visible
      : explicitOverride?.visible !== undefined
        ? explicitOverride.visible
        : layer.visible;

  const isFullFrameBgRect =
    (layer.type === 'rect' || layer.type === 'decorative') &&
    layer.size.width >= 94 &&
    layer.size.height >= 94;

  if (isFullFrameBgRect && !explicitOverride) {
    return {
      xPct: 50,
      yPct: 50,
      widthPct: 100,
      heightPct: 100,
      fontSizeScale: 1,
      visible: baseVisible,
    };
  }

  // Use authored explicit override whenever available (16:9 / 9:16 / 1:1 / custom)
  if (explicitOverride && aspectRatio !== 'custom') {
    let x = userOverrideXY?.x ?? explicitOverride.x ?? layer.position.x;
    let y = userOverrideXY?.y ?? explicitOverride.y ?? layer.position.y;
    const widthPct = clamp(explicitOverride.width ?? layer.size.width, 0.2, 100);
    const heightPct = clamp(explicitOverride.height ?? layer.size.height, 0.2, 100);
    const fontSizeScale = explicitOverride.fontSizeScale ?? 1;

    if (safeMarginPct > 0 && (layer.type === 'text' || layer.type === 'logo')) {
      const minCX = safeMarginPct + Math.min(widthPct * 0.5, 45 - safeMarginPct);
      const maxCX = 100 - minCX;
      const minCY = safeMarginPct + Math.min(heightPct * 0.5, 45 - safeMarginPct);
      const maxCY = 100 - minCY;
      if (minCX <= maxCX) x = clamp(x, minCX, maxCX);
      if (minCY <= maxCY) y = clamp(y, minCY, maxCY);
    }

    return {
      xPct: x,
      yPct: y,
      widthPct,
      heightPct,
      fontSizeScale,
      textAlignOverride: explicitOverride.textAlign,
      visible: baseVisible,
    };
  }

  // Adaptive algorithmic recomposition for Custom aspect or missing preset overrides
  const ratio = targetW / Math.max(1, targetH);
  const category = classifyAspectCategory(targetW, targetH);

  let xPct = userOverrideXY?.x ?? layer.position.x;
  let yPct = userOverrideXY?.y ?? layer.position.y;
  let widthPct = layer.size.width;
  let heightPct = layer.size.height;
  let fontSizeScale = 1;
  let textAlignOverride: 'left' | 'center' | 'right' | undefined = undefined;

  if (category === 'ultra_wide') {
    // Ultra-wide banner (e.g. 1920x600, 2560x640):
    // Pull outer y positions slightly closer to vertical center so nothing clips,
    // widen horizontal breathing room slightly, and keep text concise & readable.
    const compressFactor = clamp(1.78 / ratio, 0.58, 0.9);
    yPct = 50 + (yPct - 50) * (0.72 + compressFactor * 0.28);
    if (layer.type === 'text') {
      widthPct = clamp(widthPct * 0.95, 18, 92);
      heightPct = clamp(heightPct * 1.28, 6, 86);
      fontSizeScale = clamp(0.84 + compressFactor * 0.16, 0.72, 1.05);
    } else if (layer.type === 'line') {
      if (heightPct > widthPct * 2) {
        heightPct = clamp(heightPct * 0.78, 4, 86);
      } else {
        widthPct = clamp(widthPct * 1.08, 4, 94);
      }
    } else {
      widthPct = clamp(widthPct * compressFactor * 1.15, 1, 96);
      heightPct = clamp(heightPct * 1.12, 1, 96);
    }
  } else if (category === 'portrait' || category === 'ultra_tall') {
    // Portrait / Vertical Poster (e.g. 9:16, 800x1200):
    // Re-expand horizontal boxes so Vietnamese titles wrap naturally, rebalance vertical spread.
    if (layer.type === 'text') {
      if (Math.abs(xPct - 50) > 12) {
        xPct = 50;
        textAlignOverride = 'center';
      }
      widthPct = clamp(widthPct * 1.42, 34, 90);
      heightPct = clamp(heightPct * 1.05, 5, 80);
      fontSizeScale = category === 'ultra_tall' ? 0.74 : 0.82;
    } else if (layer.type === 'logo') {
      if (Math.abs(xPct - 50) > 18) xPct = 50;
      widthPct = clamp(widthPct * 1.35, 8, 55);
      heightPct = clamp(heightPct * 0.9, 6, 36);
    } else if (layer.type === 'line') {
      if (widthPct > heightPct * 2) {
        if (Math.abs(xPct - 50) > 12) xPct = 50;
        widthPct = clamp(widthPct * 1.32, 10, 88);
      }
    } else {
      if (Math.abs(xPct - 50) > 15 && widthPct > 28) xPct = 50;
      widthPct = clamp(widthPct * 1.28, 2, 96);
      heightPct = clamp(heightPct * 0.92, 1, 96);
    }
  } else if (category === 'square') {
    if (layer.type === 'text') {
      widthPct = clamp(widthPct * 1.18, 26, 90);
      fontSizeScale = 0.88;
    } else {
      widthPct = clamp(widthPct * 1.12, 1, 96);
    }
  } else if (aspectRatio === 'custom') {
    // Non-16:9 landscape custom
    const ratioDelta = clamp(ratio / 1.7778, 0.65, 1.35);
    if (layer.type === 'text') {
      fontSizeScale = clamp(0.88 + (ratioDelta - 1) * 0.1, 0.78, 1.04);
    }
  }

  // Enforce safe area for foreground elements
  if (safeMarginPct > 0 && (layer.type === 'text' || layer.type === 'logo')) {
    const minCX = safeMarginPct + Math.min(widthPct * 0.5, 45 - safeMarginPct);
    const maxCX = 100 - minCX;
    const minCY = safeMarginPct + Math.min(heightPct * 0.5, 45 - safeMarginPct);
    const maxCY = 100 - minCY;
    if (minCX <= maxCX) xPct = clamp(xPct, minCX, maxCX);
    if (minCY <= maxCY) yPct = clamp(yPct, minCY, maxCY);
  }

  return {
    xPct,
    yPct,
    widthPct,
    heightPct,
    fontSizeScale,
    textAlignOverride,
    visible: baseVisible,
  };
}

export function formatAspectRatioSummary(width: number, height: number): string {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const d = gcd(safeW, safeH);
  const rw = safeW / d;
  const rh = safeH / d;
  const dec = (safeW / safeH).toFixed(2);
  if (rw <= 32 && rh <= 32) {
    return `${rw}:${rh} (${dec}:1)`;
  }
  return `${dec}:1`;
}
