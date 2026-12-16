import { normalizeTransitionId } from './transitionCatalog';

export type AnyCanvas2DContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

type AnyOffscreenOrDomCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface CanvasTransitionRenderParams {
  ctx: AnyCanvas2DContext;
  width: number;
  height: number;
  transitionId: string | undefined | null;
  progress: number;
  intensity?: number;
  drawPrev: (targetCtx: AnyCanvas2DContext, alpha: number) => void;
  drawCurr: (targetCtx: AnyCanvas2DContext, alpha: number) => void;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

let cachedScratchCanvas: AnyOffscreenOrDomCanvas | null = null;

function getScratchCanvas(w: number, h: number): AnyOffscreenOrDomCanvas | null {
  const safeW = Math.max(2, Math.round(w));
  const safeH = Math.max(2, Math.round(h));
  if (typeof OffscreenCanvas !== 'undefined') {
    if (
      cachedScratchCanvas &&
      cachedScratchCanvas instanceof OffscreenCanvas &&
      cachedScratchCanvas.width === safeW &&
      cachedScratchCanvas.height === safeH
    ) {
      return cachedScratchCanvas;
    }
    cachedScratchCanvas = new OffscreenCanvas(safeW, safeH);
    return cachedScratchCanvas;
  }
  if (typeof document !== 'undefined') {
    if (
      cachedScratchCanvas &&
      !(cachedScratchCanvas instanceof OffscreenCanvas)
    ) {
      if (cachedScratchCanvas.width !== safeW) cachedScratchCanvas.width = safeW;
      if (cachedScratchCanvas.height !== safeH) cachedScratchCanvas.height = safeH;
      return cachedScratchCanvas;
    }
    const c = document.createElement('canvas');
    c.width = safeW;
    c.height = safeH;
    cachedScratchCanvas = c;
    return c;
  }
  return null;
}

function get2dCtx(canvas: AnyOffscreenOrDomCanvas): AnyCanvas2DContext | null {
  return (canvas as HTMLCanvasElement).getContext('2d') as AnyCanvas2DContext | null;
}

/**
 * Worker-safe + DOM-safe Canvas2D renderer matching all canonical FFmpeg xfade transition families.
 * Used identically by both live PreviewCanvas and WebCodecs OffscreenCanvas exportWorker.
 */
export function renderCanvasTransition(params: CanvasTransitionRenderParams): void {
  const { ctx, width: W, height: H, drawPrev, drawCurr } = params;
  const p = clamp01(params.progress);
  const intensity = clamp01(params.intensity ?? 0.7);
  const id = normalizeTransitionId(params.transitionId);

  if (id === 'hard_cut' || id === 'none' || W <= 0 || H <= 0) {
    drawCurr(ctx, 1);
    return;
  }

  // 1. Fade & Dissolve
  if (id === 'fade' || id === 'dissolve') {
    const blend = id === 'dissolve' ? smoothstep(p) : p;
    drawPrev(ctx, 1);
    drawCurr(ctx, blend);
    return;
  }

  if (id === 'fadeblack') {
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    if (p < 0.5) {
      drawPrev(ctx, 1 - p * 2);
    } else {
      drawCurr(ctx, (p - 0.5) * 2);
    }
    return;
  }

  if (id === 'fadewhite') {
    ctx.save();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    if (p < 0.5) {
      drawPrev(ctx, 1 - p * 2);
    } else {
      drawCurr(ctx, (p - 0.5) * 2);
    }
    if (intensity > 0.45) {
      const flash = Math.sin(p * Math.PI) * 0.18 * intensity;
      if (flash > 0.01) {
        ctx.save();
        ctx.fillStyle = `rgba(255,255,255,${flash.toFixed(3)})`;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();
      }
    }
    return;
  }

  // 2. Wipe
  if (id === 'wipeleft' || id === 'wiperight' || id === 'wipeup' || id === 'wipedown') {
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    if (id === 'wipeleft') {
      const w = Math.round(W * p);
      ctx.rect(W - w, 0, w, H);
    } else if (id === 'wiperight') {
      ctx.rect(0, 0, Math.round(W * p), H);
    } else if (id === 'wipeup') {
      const h = Math.round(H * p);
      ctx.rect(0, H - h, W, h);
    } else {
      ctx.rect(0, 0, W, Math.round(H * p));
    }
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  // 3. Slide
  if (id === 'slideleft' || id === 'slideright' || id === 'slideup' || id === 'slidedown') {
    const ep = smoothstep(p);
    if (id === 'slideleft') {
      ctx.save();
      ctx.translate(-ep * W, 0);
      drawPrev(ctx, 1);
      ctx.restore();
      ctx.save();
      ctx.translate((1 - ep) * W, 0);
      drawCurr(ctx, 1);
      ctx.restore();
    } else if (id === 'slideright') {
      ctx.save();
      ctx.translate(ep * W, 0);
      drawPrev(ctx, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(-(1 - ep) * W, 0);
      drawCurr(ctx, 1);
      ctx.restore();
    } else if (id === 'slideup') {
      ctx.save();
      ctx.translate(0, -ep * H);
      drawPrev(ctx, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(0, (1 - ep) * H);
      drawCurr(ctx, 1);
      ctx.restore();
    } else {
      ctx.save();
      ctx.translate(0, ep * H);
      drawPrev(ctx, 1);
      ctx.restore();
      ctx.save();
      ctx.translate(0, -(1 - ep) * H);
      drawCurr(ctx, 1);
      ctx.restore();
    }
    return;
  }

  // 4. Smooth (eased wipe + soft dissolve blend)
  if (id === 'smoothleft' || id === 'smoothright' || id === 'smoothup' || id === 'smoothdown') {
    const ep = smoothstep(p);
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    if (id === 'smoothleft') {
      const w = W * ep;
      ctx.rect(W - w, 0, w, H);
    } else if (id === 'smoothright') {
      ctx.rect(0, 0, W * ep, H);
    } else if (id === 'smoothup') {
      const h = H * ep;
      ctx.rect(0, H - h, W, h);
    } else {
      ctx.rect(0, 0, W, H * ep);
    }
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    // Soft feather blend across leading edge
    drawCurr(ctx, Math.min(1, Math.max(0, ep * 0.35)));
    return;
  }

  // 5. Circle Open / Close
  if (id === 'circleopen' || id === 'circleclose') {
    const maxR = Math.hypot(W / 2, H / 2) + 2;
    const ep = smoothstep(p);
    if (id === 'circleopen') {
      drawPrev(ctx, 1);
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, maxR * ep, 0, Math.PI * 2);
      ctx.clip();
      drawCurr(ctx, 1);
      ctx.restore();
    } else {
      drawCurr(ctx, 1);
      ctx.save();
      ctx.beginPath();
      ctx.arc(W / 2, H / 2, maxR * (1 - ep), 0, Math.PI * 2);
      ctx.clip();
      drawPrev(ctx, 1);
      ctx.restore();
    }
    return;
  }

  // 6. Geometric: rectcrop, distance, radial, horzopen/close, vertopen/close
  if (id === 'rectcrop') {
    const ep = smoothstep(p);
    ctx.save();
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
    if (ep < 0.5) {
      const scale = Math.max(0.02, 1 - ep * 2);
      const rw = W * scale;
      const rh = H * scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect((W - rw) / 2, (H - rh) / 2, rw, rh);
      ctx.clip();
      drawPrev(ctx, 1);
      ctx.restore();
    } else {
      const scale = Math.max(0.02, (ep - 0.5) * 2);
      const rw = W * scale;
      const rh = H * scale;
      ctx.save();
      ctx.beginPath();
      ctx.rect((W - rw) / 2, (H - rh) / 2, rw, rh);
      ctx.clip();
      drawCurr(ctx, 1);
      ctx.restore();
    }
    return;
  }

  if (id === 'distance') {
    const ep = smoothstep(p);
    ctx.save();
    const sPrev = 1 + ep * 0.08;
    ctx.translate(W / 2, H / 2);
    ctx.scale(sPrev, sPrev);
    ctx.translate(-W / 2, -H / 2);
    drawPrev(ctx, 1);
    ctx.restore();
    drawCurr(ctx, ep);
    return;
  }

  if (id === 'radial') {
    const maxR = Math.hypot(W / 2, H / 2) + 4;
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + Math.PI * 2 * p;
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(W / 2, H / 2);
    ctx.arc(W / 2, H / 2, maxR, startAngle, endAngle);
    ctx.closePath();
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  if (id === 'horzopen') {
    const ep = smoothstep(p);
    const bandH = H * ep;
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, (H - bandH) / 2, W, bandH);
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  if (id === 'horzclose') {
    const ep = smoothstep(p);
    const bandH = H * (1 - ep);
    drawCurr(ctx, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, (H - bandH) / 2, W, bandH);
    ctx.clip();
    drawPrev(ctx, 1);
    ctx.restore();
    return;
  }

  if (id === 'vertopen') {
    const ep = smoothstep(p);
    const bandW = W * ep;
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect((W - bandW) / 2, 0, bandW, H);
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  if (id === 'vertclose') {
    const ep = smoothstep(p);
    const bandW = W * (1 - ep);
    drawCurr(ctx, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect((W - bandW) / 2, 0, bandW, H);
    ctx.clip();
    drawPrev(ctx, 1);
    ctx.restore();
    return;
  }

  // 7. Flash / Pixel / Diagonal / Slice
  if (id === 'pixelize') {
    const peak = Math.sin(p * Math.PI);
    const maxBlock = Math.max(4, Math.round(14 + intensity * 26));
    const block = Math.max(1, Math.round(1 + peak * maxBlock));
    if (block <= 2) {
      drawPrev(ctx, 1);
      drawCurr(ctx, p);
      return;
    }
    const sw = Math.max(6, Math.round(W / block));
    const sh = Math.max(6, Math.round(H / block));
    const scratch = getScratchCanvas(sw, sh);
    const sCtx = scratch ? get2dCtx(scratch) : null;
    if (scratch && sCtx) {
      sCtx.save();
      sCtx.setTransform(1, 0, 0, 1, 0, 0);
      sCtx.fillStyle = '#000000';
      sCtx.fillRect(0, 0, sw, sh);
      sCtx.scale(sw / W, sh / H);
      if (p < 0.5) {
        drawPrev(sCtx, 1);
      } else {
        drawCurr(sCtx, 1);
      }
      sCtx.restore();

      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(scratch as CanvasImageSource, 0, 0, W, H);
      ctx.restore();
      return;
    }
    drawPrev(ctx, 1);
    drawCurr(ctx, p);
    return;
  }

  if (id === 'diagtl' || id === 'diagtr' || id === 'diagbl' || id === 'diagbr') {
    const d = (W + H) * p;
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    if (id === 'diagtl') {
      ctx.moveTo(0, 0);
      ctx.lineTo(d, 0);
      ctx.lineTo(0, d);
    } else if (id === 'diagtr') {
      ctx.moveTo(W, 0);
      ctx.lineTo(W - d, 0);
      ctx.lineTo(W, d);
    } else if (id === 'diagbl') {
      ctx.moveTo(0, H);
      ctx.lineTo(0, H - d);
      ctx.lineTo(d, H);
    } else {
      ctx.moveTo(W, H);
      ctx.lineTo(W - d, H);
      ctx.lineTo(W, H - d);
    }
    ctx.closePath();
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  if (id === 'hlslice' || id === 'hrslice' || id === 'vuslice' || id === 'vdslice') {
    const slices = 10;
    drawPrev(ctx, 1);
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i < slices; i++) {
      const stagger = (i / slices) * 0.35;
      const localP = clamp01((p - stagger) / 0.65);
      if (id === 'hlslice' || id === 'hrslice') {
        const y0 = (i / slices) * H;
        const sh = H / slices + 1;
        const w = W * localP;
        ctx.rect(id === 'hlslice' ? W - w : 0, y0, w, sh);
      } else {
        const x0 = (i / slices) * W;
        const sw = W / slices + 1;
        const h = H * localP;
        ctx.rect(x0, id === 'vuslice' ? H - h : 0, sw, h);
      }
    }
    ctx.clip();
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  // 8. Squeeze
  if (id === 'squeezeh') {
    const ep = smoothstep(p);
    if (1 - ep > 0.01) {
      ctx.save();
      ctx.scale(1 - ep, 1);
      drawPrev(ctx, 1);
      ctx.restore();
    }
    if (ep > 0.01) {
      ctx.save();
      ctx.translate((1 - ep) * W, 0);
      ctx.scale(ep, 1);
      drawCurr(ctx, 1);
      ctx.restore();
    }
    return;
  }

  if (id === 'squeezev') {
    const ep = smoothstep(p);
    if (1 - ep > 0.01) {
      ctx.save();
      ctx.scale(1, 1 - ep);
      drawPrev(ctx, 1);
      ctx.restore();
    }
    if (ep > 0.01) {
      ctx.save();
      ctx.translate(0, (1 - ep) * H);
      ctx.scale(1, ep);
      drawCurr(ctx, 1);
      ctx.restore();
    }
    return;
  }

  // 9. Zoom
  if (id === 'zoomin') {
    const ep = smoothstep(p);
    ctx.save();
    const scalePrev = 1 + ep * 0.35;
    ctx.translate(W / 2, H / 2);
    ctx.scale(scalePrev, scalePrev);
    ctx.translate(-W / 2, -H / 2);
    drawPrev(ctx, 1);
    ctx.restore();
    drawCurr(ctx, ep);
    return;
  }

  // 10. Cover / Reveal
  if (id === 'coverleft' || id === 'coverright' || id === 'coverup' || id === 'coverdown') {
    const ep = smoothstep(p);
    drawPrev(ctx, 1);
    ctx.save();
    if (id === 'coverleft') ctx.translate((1 - ep) * W, 0);
    else if (id === 'coverright') ctx.translate(-(1 - ep) * W, 0);
    else if (id === 'coverup') ctx.translate(0, (1 - ep) * H);
    else ctx.translate(0, -(1 - ep) * H);
    drawCurr(ctx, 1);
    ctx.restore();
    return;
  }

  if (id === 'revealleft' || id === 'revealright' || id === 'revealup' || id === 'revealdown') {
    const ep = smoothstep(p);
    drawCurr(ctx, 1);
    ctx.save();
    if (id === 'revealleft') ctx.translate(-ep * W, 0);
    else if (id === 'revealright') ctx.translate(ep * W, 0);
    else if (id === 'revealup') ctx.translate(0, -ep * H);
    else ctx.translate(0, ep * H);
    drawPrev(ctx, 1);
    ctx.restore();
    return;
  }

  // Safe fallback for any future effect
  drawPrev(ctx, 1);
  drawCurr(ctx, p);
}

/**
 * Renders ending transition fade overlay (`fade`, `fadeblack`, `fadewhite`) onto the video layer.
 */
export function renderEndingTransitionOverlay(params: {
  ctx: AnyCanvas2DContext;
  width: number;
  height: number;
  endingType: string | undefined | null;
  progress: number; // 0 (fully visible) -> 1 (fully faded out)
}): void {
  const { ctx, width, height, endingType, progress } = params;
  const p = clamp01(progress);
  if (p <= 0.002) return;
  const norm = normalizeTransitionId(endingType);
  if (norm === 'fadewhite') {
    ctx.save();
    ctx.fillStyle = `rgba(255,255,255,${p.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  } else if (norm === 'fade' || norm === 'fadeblack') {
    ctx.save();
    ctx.fillStyle = `rgba(0,0,0,${p.toFixed(3)})`;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  }
}
