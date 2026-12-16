import { AspectRatio, ClipCrop, VideoClip } from '../types/studio';
import { clamp } from './timecode';

export type VideoFitMode = 'contain' | 'cover' | 'fit_width';

export interface VideoTransformInput {
  fit?: VideoFitMode;
  x?: number;
  y?: number;
  scale?: number;
  widthPercent?: number;
  heightPercent?: number;
  rotation?: number;
  crop?: ClipCrop;
  sourceWidth?: number;
  sourceHeight?: number;
}

export interface VideoPanBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface VideoDrawMetrics {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  baseScale: number;
  zoomX: number;
  zoomY: number;
  drawW: number;
  drawH: number;
  centerX: number;
  centerY: number;
  clampedX: number;
  clampedY: number;
  bounds: VideoPanBounds;
}

export function resolveVideoSourceDimensions(
  clip: Pick<VideoTransformInput, 'sourceWidth' | 'sourceHeight'>,
  fallbackWidth: number,
  fallbackHeight: number
): { srcW: number; srcH: number } {
  const rawW =
    Number.isFinite(fallbackWidth) && fallbackWidth > 0
      ? fallbackWidth
      : clip.sourceWidth ?? 1920;
  const rawH =
    Number.isFinite(fallbackHeight) && fallbackHeight > 0
      ? fallbackHeight
      : clip.sourceHeight ?? 1080;
  return {
    srcW: Math.max(2, Math.round(rawW)),
    srcH: Math.max(2, Math.round(rawH)),
  };
}

export function getEffectiveSourceCropRect(
  srcW: number,
  srcH: number,
  crop?: ClipCrop
): { sx: number; sy: number; sw: number; sh: number } {
  const safeW = Math.max(2, srcW);
  const safeH = Math.max(2, srcH);
  if (!crop) {
    return { sx: 0, sy: 0, sw: safeW, sh: safeH };
  }
  const left = clamp(crop.left ?? 0, 0, 0.9);
  const top = clamp(crop.top ?? 0, 0, 0.9);
  const right = clamp(crop.right ?? 0, 0, 0.9 - left);
  const bottom = clamp(crop.bottom ?? 0, 0, 0.9 - top);
  const sx = Math.round(left * safeW);
  const sy = Math.round(top * safeH);
  const sw = Math.max(4, Math.round((1 - left - right) * safeW));
  const sh = Math.max(4, Math.round((1 - top - bottom) * safeH));
  return { sx, sy, sw, sh };
}

export function computeBaseScale(
  sw: number,
  sh: number,
  destW: number,
  destH: number,
  fit: VideoFitMode = 'cover'
): number {
  const safeSw = Math.max(1, sw);
  const safeSh = Math.max(1, sh);
  if (fit === 'fit_width') {
    return destW / safeSw;
  }
  if (fit === 'contain') {
    return Math.min(destW / safeSw, destH / safeSh);
  }
  // Default: 'cover' / FILL — covers entire project canvas with zero black bars
  return Math.max(destW / safeSw, destH / safeSh);
}

export function resolveVideoZoomFactors(clip: VideoTransformInput): {
  zoomX: number;
  zoomY: number;
  uniformZoom: number;
} {
  const fallbackPct =
    typeof clip.scale === 'number' && Number.isFinite(clip.scale) && clip.scale > 0
      ? clip.scale * 100
      : 100;
  const wPct =
    typeof clip.widthPercent === 'number' && Number.isFinite(clip.widthPercent) && clip.widthPercent > 0
      ? clip.widthPercent
      : fallbackPct;
  const hPct =
    typeof clip.heightPercent === 'number' && Number.isFinite(clip.heightPercent) && clip.heightPercent > 0
      ? clip.heightPercent
      : fallbackPct;
  const zoomX = clamp(wPct / 100, 0.1, 5);
  const zoomY = clamp(hPct / 100, 0.1, 5);
  return {
    zoomX,
    zoomY,
    uniformZoom: (zoomX + zoomY) / 2,
  };
}

/**
 * Computes valid percentage center coordinates (minX..maxX, minY..maxY) so that:
 * - Whenever drawSize >= destSize (e.g. 'cover' mode or zoomed in), the scaled video
 *   edges NEVER pull inside the project frame (0 blank/black margins).
 * - Whenever drawSize < destSize (e.g. 'contain'), the clip remains within [0..destSize].
 */
export function computeVideoPanBounds(
  drawW: number,
  drawH: number,
  destW: number,
  destH: number
): VideoPanBounds {
  const safeDestW = Math.max(1, destW);
  const safeDestH = Math.max(1, destH);
  const halfWPct = (drawW / (2 * safeDestW)) * 100;
  const halfHPct = (drawH / (2 * safeDestH)) * 100;

  let minX: number;
  let maxX: number;
  if (drawW >= safeDestW - 0.5) {
    minX = 100 - halfWPct;
    maxX = halfWPct;
    if (minX > maxX) {
      minX = 50;
      maxX = 50;
    }
  } else {
    minX = halfWPct;
    maxX = 100 - halfWPct;
    if (minX > maxX) {
      minX = 50;
      maxX = 50;
    }
  }

  let minY: number;
  let maxY: number;
  if (drawH >= safeDestH - 0.5) {
    minY = 100 - halfHPct;
    maxY = halfHPct;
    if (minY > maxY) {
      minY = 50;
      maxY = 50;
    }
  } else {
    minY = halfHPct;
    maxY = 100 - halfHPct;
    if (minY > maxY) {
      minY = 50;
      maxY = 50;
    }
  }

  return {
    minX: Math.round(minX * 100) / 100,
    maxX: Math.round(maxX * 100) / 100,
    minY: Math.round(minY * 100) / 100,
    maxY: Math.round(maxY * 100) / 100,
  };
}

export function clampVideoPosition(
  rawX: number,
  rawY: number,
  clip: VideoTransformInput,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number
): { x: number; y: number; bounds: VideoPanBounds } {
  const { sw, sh } = getEffectiveSourceCropRect(srcW, srcH, clip.crop);
  const baseScale = computeBaseScale(sw, sh, destW, destH, clip.fit ?? 'cover');
  const { zoomX, zoomY } = resolveVideoZoomFactors(clip);
  const drawW = sw * baseScale * zoomX;
  const drawH = sh * baseScale * zoomY;
  const bounds = computeVideoPanBounds(drawW, drawH, destW, destH);
  const x = Math.round(clamp(rawX, bounds.minX, bounds.maxX) * 100) / 100;
  const y = Math.round(clamp(rawY, bounds.minY, bounds.maxY) * 100) / 100;
  return { x, y, bounds };
}

export function computeVideoDrawMetrics(
  clip: VideoTransformInput,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number
): VideoDrawMetrics {
  const { sx, sy, sw, sh } = getEffectiveSourceCropRect(srcW, srcH, clip.crop);
  const baseScale = computeBaseScale(sw, sh, destW, destH, clip.fit ?? 'cover');
  const { zoomX, zoomY } = resolveVideoZoomFactors(clip);
  const drawW = sw * baseScale * zoomX;
  const drawH = sh * baseScale * zoomY;
  const bounds = computeVideoPanBounds(drawW, drawH, destW, destH);
  const rawX = typeof clip.x === 'number' && Number.isFinite(clip.x) ? clip.x : 50;
  const rawY = typeof clip.y === 'number' && Number.isFinite(clip.y) ? clip.y : 50;
  const clampedX = clamp(rawX, bounds.minX, bounds.maxX);
  const clampedY = clamp(rawY, bounds.minY, bounds.maxY);

  return {
    sx,
    sy,
    sw,
    sh,
    baseScale,
    zoomX,
    zoomY,
    drawW,
    drawH,
    centerX: (clampedX / 100) * destW,
    centerY: (clampedY / 100) * destH,
    clampedX,
    clampedY,
    bounds,
  };
}

/**
 * Generates exact FFmpeg crop/scale/pad filter steps matching computeVideoDrawMetrics
 * so FFmpeg fallback exports share 100% geometry parity with Preview & WebCodecs.
 */
export function buildFFmpegVideoTransformFilters(
  clip: VideoTransformInput,
  srcW: number | undefined,
  srcH: number | undefined,
  destW: number,
  destH: number
): string {
  const fit: VideoFitMode = clip.fit ?? 'cover';

  // Fallback if source dimensions were unavailable
  if (!srcW || !srcH || srcW <= 0 || srcH <= 0) {
    if (fit === 'cover') {
      return `,scale=${destW}:${destH}:flags=fast_bilinear:force_original_aspect_ratio=increase,crop=${destW}:${destH}`;
    }
    if (fit === 'fit_width') {
      return `,scale=${destW}:-2:flags=fast_bilinear,pad=${destW}:max(ih\\,${destH}):0:(oh-ih)/2:black,crop=${destW}:${destH}:0:(ih-${destH})/2`;
    }
    return `,scale=${destW}:${destH}:flags=fast_bilinear:force_original_aspect_ratio=decrease,pad=${destW}:${destH}:(ow-iw)/2:(oh-ih)/2:black`;
  }

  const metrics = computeVideoDrawMetrics(clip, srcW, srcH, destW, destH);
  const scaledW = Math.max(2, Math.round(metrics.drawW));
  const scaledH = Math.max(2, Math.round(metrics.drawH));

  const hasCrop =
    metrics.sx > 0 || metrics.sy > 0 || metrics.sw < srcW || metrics.sh < srcH;

  const isDefaultNeutral =
    !hasCrop &&
    scaledW === destW &&
    scaledH === destH &&
    Math.abs(metrics.centerX - destW / 2) < 0.75 &&
    Math.abs(metrics.centerY - destH / 2) < 0.75;

  if (isDefaultNeutral && srcW === destW && srcH === destH) {
    return '';
  }

  const parts: string[] = [];
  if (hasCrop) {
    parts.push(`crop=${metrics.sw}:${metrics.sh}:${metrics.sx}:${metrics.sy}`);
  }

  parts.push(`scale=${scaledW}:${scaledH}:flags=fast_bilinear`);

  if (scaledW >= destW && scaledH >= destH) {
    const left = metrics.centerX - scaledW / 2;
    const top = metrics.centerY - scaledH / 2;
    const cropX = clamp(Math.round(-left), 0, Math.max(0, scaledW - destW));
    const cropY = clamp(Math.round(-top), 0, Math.max(0, scaledH - destH));
    if (scaledW !== destW || scaledH !== destH || cropX !== 0 || cropY !== 0) {
      parts.push(`crop=${destW}:${destH}:${cropX}:${cropY}`);
    }
  } else if (scaledW < destW && scaledH < destH) {
    const padX = clamp(Math.round(metrics.centerX - scaledW / 2), 0, destW - scaledW);
    const padY = clamp(Math.round(metrics.centerY - scaledH / 2), 0, destH - scaledH);
    parts.push(`pad=${destW}:${destH}:${padX}:${padY}:black`);
  } else if (scaledW >= destW && scaledH < destH) {
    const left = metrics.centerX - scaledW / 2;
    const cropX = clamp(Math.round(-left), 0, Math.max(0, scaledW - destW));
    const padY = clamp(Math.round(metrics.centerY - scaledH / 2), 0, destH - scaledH);
    parts.push(`crop=${destW}:${scaledH}:${cropX}:0`);
    parts.push(`pad=${destW}:${destH}:0:${padY}:black`);
  } else {
    const top = metrics.centerY - scaledH / 2;
    const cropY = clamp(Math.round(-top), 0, Math.max(0, scaledH - destH));
    const padX = clamp(Math.round(metrics.centerX - scaledW / 2), 0, destW - scaledW);
    parts.push(`crop=${scaledW}:${destH}:0:${cropY}`);
    parts.push(`pad=${destW}:${destH}:${padX}:0:black`);
  }

  return `,${parts.join(',')}`;
}

export function getReferenceDimensionsForAspectRatio(ratio: AspectRatio): {
  width: number;
  height: number;
} {
  switch (ratio) {
    case '9:16':
      return { width: 1080, height: 1920 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1920, height: 1080 };
  }
}

export function isVideoPanAllowed(bounds: VideoPanBounds): {
  canPanX: boolean;
  canPanY: boolean;
} {
  return {
    canPanX: bounds.maxX - bounds.minX > 0.25,
    canPanY: bounds.maxY - bounds.minY > 0.25,
  };
}

export function normalizeVideoClipTransformForAspect(
  clip: VideoClip,
  srcW: number | undefined,
  srcH: number | undefined,
  destW: number,
  destH: number,
  aspectRatio: AspectRatio
): VideoClip {
  const { srcW: safeW, srcH: safeH } = resolveVideoSourceDimensions(clip, srcW ?? 0, srcH ?? 0);
  const clamped = clampVideoPosition(
    clip.x ?? 50,
    clip.y ?? 50,
    clip,
    safeW,
    safeH,
    destW,
    destH
  );
  return {
    ...clip,
    fit: clip.fit || 'cover',
    x: clamped.x,
    y: clamped.y,
    sourceWidth: clip.sourceWidth ?? (srcW && srcW > 0 ? srcW : undefined),
    sourceHeight: clip.sourceHeight ?? (srcH && srcH > 0 ? srcH : undefined),
    projectAspectRatio: aspectRatio,
  };
}
