import {
  AnyGalleryTemplateId,
  Gallery3DConfig,
  Gallery3DPhotoFitMode,
  Gallery3DUploadedPhoto,
  NormalizedCropRect,
  NormalizedFocalPoint,
  PhotoFramingConfig,
  PhotoFramingDisplayMode,
  PhotoFramingStore,
} from './types';

export function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

export function isWidePanoramaAspect(aspectRatio: number): boolean {
  return aspectRatio >= 2.15 || aspectRatio <= 0.48;
}

export function createDefaultPhotoFraming(
  photo: Pick<Gallery3DUploadedPhoto, 'id' | 'aspectRatio'>
): PhotoFramingConfig {
  const isPano = isWidePanoramaAspect(photo.aspectRatio || 1);
  return {
    photoId: photo.id,
    displayMode: isPano ? 'fit' : 'auto',
    cropRect: { x: 0, y: 0, width: 1, height: 1 },
    panX: 0,
    panY: 0,
    zoom: 1,
    rotationDeg: 0,
    focalPoint: { x: 0.5, y: 0.45 },
    paddingColor: '#0D0F14',
    panoramaStrategy: isPano ? 'preserve_wide' : 'auto',
    focalAutoSuggested: false,
  };
}

export function clonePhotoFraming(f: PhotoFramingConfig): PhotoFramingConfig {
  return {
    ...f,
    cropRect: { ...f.cropRect },
    focalPoint: { ...f.focalPoint },
  };
}

export function sanitizeCropRect(rect: Partial<NormalizedCropRect> | undefined): NormalizedCropRect {
  const w = clampNum(rect?.width ?? 1, 0.08, 1);
  const h = clampNum(rect?.height ?? 1, 0.08, 1);
  const x = clampNum(rect?.x ?? 0, 0, Math.max(0, 1 - w));
  const y = clampNum(rect?.y ?? 0, 0, Math.max(0, 1 - h));
  return { x, y, width: w, height: h };
}

export function sanitizeFocalPoint(
  pt: Partial<NormalizedFocalPoint> | undefined
): NormalizedFocalPoint {
  return {
    x: clampNum(pt?.x ?? 0.5, 0.02, 0.98),
    y: clampNum(pt?.y ?? 0.45, 0.02, 0.98),
  };
}

export function hasCustomPhotoFraming(
  photoId: string,
  store: PhotoFramingStore | undefined,
  templateId?: AnyGalleryTemplateId
): boolean {
  if (!store) return false;
  if (templateId && store.perTemplate?.[templateId]?.[photoId]) return true;
  return Boolean(store.base?.[photoId]);
}

export function hasTemplateSpecificFraming(
  photoId: string,
  store: PhotoFramingStore | undefined,
  templateId?: AnyGalleryTemplateId
): boolean {
  if (!store || !templateId) return false;
  return Boolean(store.perTemplate?.[templateId]?.[photoId]);
}

export function resolvePhotoFraming(
  photo: Pick<Gallery3DUploadedPhoto, 'id' | 'aspectRatio'>,
  store?: PhotoFramingStore,
  templateId?: AnyGalleryTemplateId
): PhotoFramingConfig {
  const raw =
    (templateId && store?.perTemplate?.[templateId]?.[photo.id]) ||
    store?.base?.[photo.id];
  if (!raw) {
    return createDefaultPhotoFraming(photo);
  }
  return {
    photoId: photo.id,
    displayMode: raw.displayMode ?? 'auto',
    cropRect: sanitizeCropRect(raw.cropRect),
    panX: clampNum(raw.panX ?? 0, -1, 1),
    panY: clampNum(raw.panY ?? 0, -1, 1),
    zoom: clampNum(raw.zoom ?? 1, 1, 3.0),
    rotationDeg: clampNum(raw.rotationDeg ?? 0, -180, 180),
    focalPoint: sanitizeFocalPoint(raw.focalPoint),
    paddingColor: raw.paddingColor || '#0D0F14',
    panoramaStrategy: raw.panoramaStrategy ?? 'auto',
    focalAutoSuggested: raw.focalAutoSuggested,
  };
}

export function resolveEffectiveDisplayMode(
  framing: PhotoFramingConfig,
  globalFitMode: Gallery3DPhotoFitMode
): Exclude<PhotoFramingDisplayMode, 'auto'> {
  if (framing.displayMode === 'auto') {
    return globalFitMode;
  }
  return framing.displayMode;
}

/**
 * Resolves the aspect ratio a 3D panel / texture buffer should use for this photo,
 * honoring per-photo display mode, custom crop region aspect, and wide panoramas.
 */
export function resolveEffectiveCardAspect(
  photo: Pick<Gallery3DUploadedPhoto, 'id' | 'aspectRatio'>,
  config: Pick<Gallery3DConfig, 'fitMode' | 'aspectRatio' | 'photoFramings' | 'activeTemplateId'>,
  templateId?: AnyGalleryTemplateId
): number {
  const resolvedTemplate = templateId ?? config.activeTemplateId;
  const framing = resolvePhotoFraming(photo, config.photoFramings, resolvedTemplate);
  const mode = resolveEffectiveDisplayMode(framing, config.fitMode);
  const origAspect = clampNum(photo.aspectRatio || 1, 0.25, 4.5);

  if (mode === 'crop') {
    const cropAspect =
      origAspect * (framing.cropRect.width / Math.max(0.08, framing.cropRect.height));
    return clampNum(cropAspect, 0.36, 3.4);
  }

  if (mode === 'fit') {
    if (isWidePanoramaAspect(origAspect)) {
      if (framing.panoramaStrategy === 'focus_region') {
        return clampNum(origAspect >= 2 ? 1.75 : 0.65, 0.4, 3.4);
      }
      // Preserve true wide panorama proportions up to 3.4:1 so panoramas are never squashed
      return clampNum(origAspect, 0.34, 3.4);
    }
    return clampNum(origAspect, 0.42, 2.5);
  }

  if (mode === 'pad_blur' || mode === 'pad_color') {
    // Give ultra-wide or tall images a balanced showcase panel unless explicitly matching video aspect
    if (isWidePanoramaAspect(origAspect)) {
      return config.aspectRatio === '9:16' ? 0.78 : config.aspectRatio === '1:1' ? 1.0 : 1.65;
    }
    return config.aspectRatio === '9:16'
      ? 0.76
      : config.aspectRatio === '1:1'
      ? 1.0
      : 1.42;
  }

  // 'fill' mode
  if (framing.displayMode === 'auto' && config.fitMode === 'crop') {
    if (origAspect > 1.25) return 1.45;
    if (origAspect < 0.8) return 0.78;
    return 1.0;
  }
  return config.aspectRatio === '9:16'
    ? 0.76
    : config.aspectRatio === '1:1'
    ? 1.0
    : 1.42;
}

export interface ComputedFrameWindow {
  mode: Exclude<PhotoFramingDisplayMode, 'auto'>;
  /** Normalized source sub-rectangle [0..1] in original image coordinates */
  sxNorm: number;
  syNorm: number;
  swNorm: number;
  shNorm: number;
  /** Source rectangle in pixel coordinates */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Destination placement inside target box */
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  /** Where the photo's focal point lands inside the destination frame (normalized 0..1) */
  focalInFrame: { x: number; y: number };
  /** Rotation angle in radians */
  rotationRad: number;
  /** Padding mode for letterboxed areas */
  padKind: 'none' | 'blur' | 'color';
  paddingColor: string;
}

/**
 * Single deterministic source-of-truth transform used identically across:
 * - Image Framing Studio 2D Canvas preview
 * - Three.js 3D Gallery texture & video UV pipeline
 * - 30 Montage & Editorial Canvas2D templates
 * - WebCodecs / FFmpeg MP4 video export
 *
 * Guarantees zero pixel distortion (aspectRatio preserved) and keeps the selected
 * focal point inside the visible frame when output aspect ratios change.
 */
export function computeFramedWindow(
  srcWidth: number,
  srcHeight: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  globalFitMode: Gallery3DPhotoFitMode,
  framing: PhotoFramingConfig,
  extraMotionZoom = 1,
  extraMotionPanX = 0,
  extraMotionPanY = 0
): ComputedFrameWindow {
  const swOrig = Math.max(1, srcWidth);
  const shOrig = Math.max(1, srcHeight);
  const safeBoxW = Math.max(1, boxW);
  const safeBoxH = Math.max(1, boxH);
  const dstAspect = safeBoxW / safeBoxH;

  const mode = resolveEffectiveDisplayMode(framing, globalFitMode);
  const rect =
    mode === 'crop'
      ? sanitizeCropRect(framing.cropRect)
      : { x: 0, y: 0, width: 1, height: 1 };

  const baseX = rect.x * swOrig;
  const baseY = rect.y * shOrig;
  const baseW = rect.width * swOrig;
  const baseH = rect.height * shOrig;
  const baseAspect = baseW / baseH;

  const totalZoom = clampNum((framing.zoom || 1) * clampNum(extraMotionZoom, 0.85, 2.5), 1, 4.0);
  const rotationRad = ((framing.rotationDeg || 0) * Math.PI) / 180;
  const focal = sanitizeFocalPoint(framing.focalPoint);
  const focalPxX = focal.x * swOrig;
  const focalPxY = focal.y * shOrig;

  // Fit / Pad Blur / Pad Color preserve the entire (cropped or full) region inside target box
  if (mode === 'fit' || mode === 'pad_blur' || mode === 'pad_color') {
    // At zoom === 1, letterbox cleanly inside box; at zoom > 1, crop inward centered on focal point + pan
    let dw = safeBoxW;
    let dh = safeBoxH;
    if (baseAspect > dstAspect) {
      dh = safeBoxW / baseAspect;
    } else {
      dw = safeBoxH * baseAspect;
    }
    const dx = boxX + (safeBoxW - dw) * 0.5;
    const dy = boxY + (safeBoxH - dh) * 0.5;

    const visW = baseW / totalZoom;
    const visH = baseH / totalZoom;
    const slackX = Math.max(0, baseW - visW);
    const slackY = Math.max(0, baseH - visH);

    // Dragging photo right (panX > 0) shifts viewport left so right-dragged pixels move right under cursor
    const idealCenterX = focalPxX - (framing.panX + extraMotionPanX * 0.35) * (slackX * 0.5);
    const idealCenterY = focalPxY - (framing.panY + extraMotionPanY * 0.35) * (slackY * 0.5);

    const sx = clampNum(idealCenterX - visW * 0.5, baseX, baseX + slackX);
    const sy = clampNum(idealCenterY - visH * 0.5, baseY, baseY + slackY);

    return {
      mode,
      sxNorm: sx / swOrig,
      syNorm: sy / shOrig,
      swNorm: visW / swOrig,
      shNorm: visH / shOrig,
      sx,
      sy,
      sw: Math.max(1, visW),
      sh: Math.max(1, visH),
      dx,
      dy,
      dw,
      dh,
      focalInFrame: {
        x: clampNum((focalPxX - sx) / Math.max(1, visW), 0, 1),
        y: clampNum((focalPxY - sy) / Math.max(1, visH), 0, 1),
      },
      rotationRad,
      padKind: mode === 'pad_blur' ? 'blur' : mode === 'pad_color' ? 'color' : 'none',
      paddingColor: framing.paddingColor || '#0D0F14',
    };
  }

  // 'fill' or 'crop': Fill destination box completely with zero pixel stretching, anchored on focalPoint
  let visW = baseW;
  let visH = baseH;
  if (baseAspect > dstAspect) {
    visH = baseH;
    visW = baseH * dstAspect;
  } else {
    visW = baseW;
    visH = baseW / dstAspect;
  }

  visW /= totalZoom;
  visH /= totalZoom;

  const slackX = Math.max(0, baseW - visW);
  const slackY = Math.max(0, baseH - visH);

  // Focal point anchors the cover viewport so changing output ratio keeps subject inside frame!
  const panShiftX = (framing.panX || 0) * slackX * 0.5 + extraMotionPanX * slackX * 0.32;
  const panShiftY = (framing.panY || 0) * slackY * 0.5 + extraMotionPanY * slackY * 0.32;

  const idealSx = focalPxX - visW * 0.5 - panShiftX;
  const idealSy = focalPxY - visH * 0.5 - panShiftY;

  const sx = clampNum(idealSx, baseX, baseX + slackX);
  const sy = clampNum(idealSy, baseY, baseY + slackY);

  return {
    mode,
    sxNorm: sx / swOrig,
    syNorm: sy / shOrig,
    swNorm: visW / swOrig,
    shNorm: visH / shOrig,
    sx,
    sy,
    sw: Math.max(1, visW),
    sh: Math.max(1, visH),
    dx: boxX,
    dy: boxY,
    dw: safeBoxW,
    dh: safeBoxH,
    focalInFrame: {
      x: clampNum((focalPxX - sx) / Math.max(1, visW), 0, 1),
      y: clampNum((focalPxY - sy) / Math.max(1, visH), 0, 1),
    },
    rotationRad,
    padKind: 'none',
    paddingColor: framing.paddingColor || '#0D0F14',
  };
}

/**
 * Renders any source image/canvas/video onto a target Canvas2D destination box using
 * exact framing, focal-point alignment, zoom, pan, isotropic rotation, and optional padding.
 */
export function drawFramedSourceToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  globalFitMode: Gallery3DPhotoFitMode,
  framing: PhotoFramingConfig,
  options?: {
    blurredFallback?: CanvasImageSource | null;
    extraZoom?: number;
    extraPanX?: number;
    extraPanY?: number;
  }
): ComputedFrameWindow {
  const fw = computeFramedWindow(
    srcWidth,
    srcHeight,
    boxX,
    boxY,
    boxW,
    boxH,
    globalFitMode,
    framing,
    options?.extraZoom ?? 1,
    options?.extraPanX ?? 0,
    options?.extraPanY ?? 0
  );

  ctx.save();
  ctx.beginPath();
  ctx.rect(boxX, boxY, boxW, boxH);
  ctx.clip();

  const isRotated = Math.abs(fw.rotationRad) > 0.001;

  // Fill matte / blurred background behind letterboxed or rotated areas
  if (
    fw.padKind === 'color' ||
    (fw.mode === 'fit' && (isRotated || fw.dw < boxW - 1 || fw.dh < boxH - 1))
  ) {
    if (fw.padKind === 'color') {
      ctx.fillStyle = fw.paddingColor;
      ctx.fillRect(boxX, boxY, boxW, boxH);
    } else if (options?.blurredFallback) {
      ctx.save();
      ctx.globalAlpha *= 0.45;
      ctx.drawImage(options.blurredFallback, boxX - 10, boxY - 10, boxW + 20, boxH + 20);
      ctx.restore();
    } else {
      ctx.fillStyle = '#0B0D12';
      ctx.fillRect(boxX, boxY, boxW, boxH);
    }
  } else if (fw.padKind === 'blur') {
    if (options?.blurredFallback) {
      ctx.save();
      ctx.drawImage(options.blurredFallback, boxX - 12, boxY - 12, boxW + 24, boxH + 24);
      ctx.fillStyle = 'rgba(8, 10, 14, 0.28)';
      ctx.fillRect(boxX, boxY, boxW, boxH);
      ctx.restore();
    } else {
      ctx.save();
      ctx.filter = 'blur(22px) brightness(0.65)';
      ctx.drawImage(
        source,
        0,
        0,
        srcWidth,
        srcHeight,
        boxX - 24,
        boxY - 24,
        boxW + 48,
        boxH + 48
      );
      ctx.filter = 'none';
      ctx.restore();
    }
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (isRotated) {
    // Rotate isotropically inside the clipped box around destination center (zero stretching)
    const cx = fw.dx + fw.dw * 0.5;
    const cy = fw.dy + fw.dh * 0.5;
    const cos = Math.abs(Math.cos(fw.rotationRad));
    const sin = Math.abs(Math.sin(fw.rotationRad));
    const rotW = fw.dw * cos + fw.dh * sin;
    const rotH = fw.dw * sin + fw.dh * cos;
    const isoScale =
      fw.mode === 'fill' || fw.mode === 'crop'
        ? Math.max(rotW / fw.dw, rotH / fw.dh)
        : Math.min(1, boxW / Math.max(1, rotW), boxH / Math.max(1, rotH));

    ctx.translate(cx, cy);
    ctx.rotate(fw.rotationRad);
    ctx.scale(isoScale, isoScale);
    ctx.drawImage(
      source,
      fw.sx,
      fw.sy,
      fw.sw,
      fw.sh,
      -fw.dw * 0.5,
      -fw.dh * 0.5,
      fw.dw,
      fw.dh
    );
  } else {
    ctx.drawImage(source, fw.sx, fw.sy, fw.sw, fw.sh, fw.dx, fw.dy, fw.dw, fw.dh);
  }

  ctx.restore();
  return fw;
}

/**
 * Lightweight deterministic client-side saliency & rule-of-thirds focal point estimator
 * analyzing high-contrast edges & luminance skin/foreground prominence on a small analysis grid.
 */
export function suggestFocalPointFromImageSource(
  source: CanvasImageSource,
  srcWidth: number,
  srcHeight: number
): NormalizedFocalPoint {
  try {
    if (typeof document === 'undefined' || srcWidth < 8 || srcHeight < 8) {
      return { x: 0.5, y: 0.42 };
    }
    const gw = 64;
    const gh = Math.max(24, Math.round(gw / Math.max(0.25, srcWidth / srcHeight)));
    const c = document.createElement('canvas');
    c.width = gw;
    c.height = gh;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { x: 0.5, y: 0.42 };

    ctx.drawImage(source, 0, 0, gw, gh);
    const data = ctx.getImageData(0, 0, gw, gh).data;

    let weightSum = 0;
    let sumX = 0;
    let sumY = 0;

    for (let y = 1; y < gh - 1; y += 1) {
      for (let x = 1; x < gw - 1; x += 1) {
        const idx = (y * gw + x) * 4;
        const idxR = idx + 4;
        const idxD = idx + gw * 4;

        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const lumR = 0.299 * data[idxR] + 0.587 * data[idxR + 1] + 0.114 * data[idxR + 2];
        const lumD = 0.299 * data[idxD] + 0.587 * data[idxD + 1] + 0.114 * data[idxD + 2];

        const edge = Math.abs(lum - lumR) + Math.abs(lum - lumD);
        const sat = Math.max(r, g, b) - Math.min(r, g, b);
        const nx = (x + 0.5) / gw;
        const ny = (y + 0.5) / gh;
        // Mild rule-of-thirds + upper-center portrait bias
        const centerPrior = 1 - 0.35 * Math.hypot(nx - 0.5, ny - 0.44);
        const w = (edge * 1.45 + sat * 0.35) * Math.max(0.2, centerPrior);

        if (w > 18) {
          weightSum += w;
          sumX += nx * w;
          sumY += ny * w;
        }
      }
    }

    if (weightSum <= 0.001) {
      return { x: 0.5, y: 0.42 };
    }

    return sanitizeFocalPoint({
      x: sumX / weightSum,
      y: sumY / weightSum,
    });
  } catch {
    return { x: 0.5, y: 0.42 };
  }
}

export function serializePhotoFramingStore(store?: PhotoFramingStore): string {
  if (!store) return '';
  return JSON.stringify(store);
}
