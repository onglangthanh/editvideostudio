import { VideoSample } from 'mediabunny';
import {
  AdjustmentBlurScratch,
  applyAdjustmentLayersToCanvas,
} from '../color-engine/adjustmentProcessor';
import {
  ActiveLutPayload,
  WebGLColorPipeline,
  combineColorAdjustments,
  hasActiveColorTransform,
} from '../color-engine/colorProcessor';
import { renderSubtitleClipToCanvas } from '../auto-captions/karaokeRenderer';
import { ColorAdjustments, LutReference, SlowMotionMode } from '../types/studio';
import {
  computeClipFadeAlpha,
  renderTextClipToCanvas,
} from '../utils/canvasOverlayRenderer';
import { computeVideoDrawMetrics } from '../utils/videoFrameMath';
import {
  InterpolationQualityAccumulator,
  WebGLOpticalFlowInterpolator,
} from './opticalFlowInterpolator';
import {
  renderCanvasTransition,
  renderEndingTransitionOverlay,
} from '../transitions/canvasTransitionRenderer';
import { normalizeTransitionId } from '../transitions/transitionCatalog';
import {
  PlannedAdjustmentLayer,
  PlannedAnimatedTextLayer,
  PlannedOverlayLayer,
  PlannedSubtitleLayer,
  PlannedVideoOverlayLayer,
  PlannedVideoSegment,
  SerializedCubeLut,
} from './types';

interface DecodedOverlayEntry {
  layer: PlannedOverlayLayer;
  bitmap: ImageBitmap;
}

function drawVisualSourceWithCropAndTransform(
  ctx: OffscreenCanvasRenderingContext2D,
  source: ImageBitmap | OffscreenCanvas,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number,
  segment: PlannedVideoSegment,
  localTimeSec: number,
  alpha: number
): void {
  if (srcW <= 0 || srcH <= 0 || alpha <= 0.001) return;

  const metrics = computeVideoDrawMetrics(
    {
      fit: segment.fit,
      x: segment.x,
      y: segment.y,
      scale: segment.scale,
      widthPercent: segment.widthPercent,
      heightPercent: segment.heightPercent,
      rotation: segment.rotation,
      crop: segment.crop,
      sourceWidth: segment.sourceWidth,
      sourceHeight: segment.sourceHeight,
    },
    srcW,
    srcH,
    destW,
    destH
  );
  const { sx, sy, sw, sh } = metrics;
  let drawW = metrics.drawW;
  let drawH = metrics.drawH;

  // Effect transforms
  let extraOffsetX = 0;
  let extraOffsetY = 0;
  let blurPx = 0;
  let pulseAlpha = 1;
  const eff = segment.effect;
  if (eff && eff.preset !== 'none') {
    const p = Math.max(0, Math.min(1, localTimeSec / Math.max(0.2, segment.duration)));
    const inten = Math.max(0, Math.min(1, eff.intensity ?? 0.6));
    const spd = Math.max(0.2, eff.speed ?? 1);
    if (eff.preset === 'zoom_in') {
      const z = 1 + 0.18 * inten * p;
      drawW *= z;
      drawH *= z;
    } else if (eff.preset === 'zoom_out') {
      const z = 1 + 0.18 * inten * (1 - p);
      drawW *= z;
      drawH *= z;
    } else if (eff.preset === 'pan_left') {
      const z = 1 + 0.14 * inten;
      drawW *= z;
      drawH *= z;
      extraOffsetX = (0.5 - p) * destW * 0.12 * inten;
    } else if (eff.preset === 'pan_right') {
      const z = 1 + 0.14 * inten;
      drawW *= z;
      drawH *= z;
      extraOffsetX = (p - 0.5) * destW * 0.12 * inten;
    } else if (eff.preset === 'blur_in') {
      blurPx = (1 - Math.min(1, p * 2.2)) * 12 * inten;
    } else if (eff.preset === 'blur_out') {
      blurPx = Math.max(0, (p - 0.55) / 0.45) * 12 * inten;
    } else if (eff.preset === 'pulse') {
      pulseAlpha = 0.85 + 0.15 * Math.sin(localTimeSec * Math.PI * 2 * spd);
    }
  }

  const centerX = metrics.centerX + extraOffsetX;
  const centerY = metrics.centerY + extraOffsetY;
  const rotRad = ((segment.rotation ?? 0) * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha * (segment.opacity ?? 1) * pulseAlpha));
  if (blurPx > 0.25 && 'filter' in ctx) {
    ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
  }
  ctx.translate(centerX, centerY);
  if (Math.abs(rotRad) > 0.001) {
    ctx.rotate(rotRad);
  }
  ctx.drawImage(source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (eff?.preset === 'vignette') {
    const inten = Math.max(0, Math.min(1, eff.intensity ?? 0.6));
    const grad = ctx.createRadialGradient(
      destW / 2,
      destH / 2,
      Math.min(destW, destH) * 0.28,
      destW / 2,
      destH / 2,
      Math.max(destW, destH) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(0.75 * inten).toFixed(2)})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, destW, destH);
    ctx.restore();
  }
}

export class FrameRenderer {
  private readonly canvas: OffscreenCanvas;
  private readonly ctx: OffscreenCanvasRenderingContext2D;
  private readonly baseLayerCanvas: OffscreenCanvas;
  private readonly baseLayerCtx: OffscreenCanvasRenderingContext2D;
  private readonly sampleCanvas: OffscreenCanvas;
  private readonly sampleCtx: OffscreenCanvasRenderingContext2D;
  private readonly overlaySampleCanvas: OffscreenCanvas;
  private readonly overlaySampleCtx: OffscreenCanvasRenderingContext2D;
  private transitionPrevCanvas: OffscreenCanvas | null = null;
  private transitionPrevCtx: OffscreenCanvasRenderingContext2D | null = null;
  private hasTransitionSnapshot = false;
  private lastValidSegmentId: string | null = null;
  private lastValidSampleW = 0;
  private lastValidSampleH = 0;
  private overlays: DecodedOverlayEntry[] = [];
  private readonly colorPipeline = new WebGLColorPipeline();
  private readonly lutMap = new Map<string, ActiveLutPayload>();
  private readonly adjustmentBlurScratch: AdjustmentBlurScratch = { padCanvas: null };
  private flowInterpolator: WebGLOpticalFlowInterpolator | null = null;
  private flowFrame0Canvas: OffscreenCanvas | null = null;
  private flowFrame0Ctx: OffscreenCanvasRenderingContext2D | null = null;
  private flowFrame1Canvas: OffscreenCanvas | null = null;
  private flowFrame1Ctx: OffscreenCanvasRenderingContext2D | null = null;
  private lastFlowPairKey: string | null = null;
  readonly slowMotionQualityAccumulator = new InterpolationQualityAccumulator();

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly fps: number,
    hasAnyTransitions: boolean,
    private readonly globalColor?: {
      adjustments?: ColorAdjustments;
      lut?: LutReference;
    },
    serializedLuts: SerializedCubeLut[] = []
  ) {
    this.canvas = new OffscreenCanvas(width, height);
    const ctx = this.canvas.getContext('2d', {
      alpha: false,
    });
    if (!ctx) {
      throw new Error('Không thể khởi tạo OffscreenCanvas 2D trong Worker.');
    }
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = true;
    this.ctx.imageSmoothingQuality = 'high';

    this.baseLayerCanvas = new OffscreenCanvas(width, height);
    const bCtx = this.baseLayerCanvas.getContext('2d', { alpha: false });
    if (!bCtx) throw new Error('Không thể khởi tạo baseLayerCanvas trong Worker.');
    this.baseLayerCtx = bCtx;
    this.baseLayerCtx.imageSmoothingEnabled = true;
    this.baseLayerCtx.imageSmoothingQuality = 'high';

    this.sampleCanvas = new OffscreenCanvas(width, height);
    const sCtx = this.sampleCanvas.getContext('2d', { alpha: false });
    if (!sCtx) throw new Error('Không thể khởi tạo sampleCanvas trong Worker.');
    this.sampleCtx = sCtx;
    this.sampleCtx.imageSmoothingEnabled = true;
    this.sampleCtx.imageSmoothingQuality = 'high';

    this.overlaySampleCanvas = new OffscreenCanvas(width, height);
    const osCtx = this.overlaySampleCanvas.getContext('2d', { alpha: true });
    if (!osCtx) throw new Error('Không thể khởi tạo overlaySampleCanvas trong Worker.');
    this.overlaySampleCtx = osCtx;
    this.overlaySampleCtx.imageSmoothingEnabled = true;
    this.overlaySampleCtx.imageSmoothingQuality = 'high';

    if (hasAnyTransitions) {
      this.transitionPrevCanvas = new OffscreenCanvas(width, height);
      this.transitionPrevCtx = this.transitionPrevCanvas.getContext('2d', {
        alpha: false,
      });
      if (this.transitionPrevCtx) {
        this.transitionPrevCtx.imageSmoothingEnabled = true;
        this.transitionPrevCtx.imageSmoothingQuality = 'high';
      }
    }

    for (const l of serializedLuts) {
      this.lutMap.set(l.id, {
        id: l.id,
        size: l.size,
        domainMin: l.domainMin,
        domainMax: l.domainMax,
        data: new Float32Array(l.dataBuffer),
      });
    }
  }

  async initOverlays(layers: PlannedOverlayLayer[]): Promise<void> {
    for (const layer of layers) {
      const blob = new Blob([layer.pngBuffer], { type: 'image/png' });
      const bitmap = await createImageBitmap(blob);
      this.overlays.push({ layer, bitmap });
    }
  }

  private renderSegmentToTarget(
    targetCtx: OffscreenCanvasRenderingContext2D,
    targetCanvas: OffscreenCanvas,
    segment: PlannedVideoSegment,
    videoSample: VideoSample | null,
    imageBitmap: ImageBitmap | null,
    localTimeSec: number,
    alpha: number,
    slowMotionBlend?: {
      secondarySample: VideoSample | null;
      blendAlpha: number;
      mode?: SlowMotionMode;
    }
  ): void {
    if (segment.kind === 'gap') {
      this.lastValidSegmentId = null;
      return;
    }
    if (alpha <= 0.001) return;

    const combinedAdj = combineColorAdjustments(
      this.globalColor?.adjustments,
      segment.colorAdjustments
    );
    const activeLutRef =
      segment.lut?.enabled && segment.lut.lutId
        ? segment.lut
        : this.globalColor?.lut?.enabled && this.globalColor.lut.lutId
        ? this.globalColor.lut
        : undefined;
    const activeLut = activeLutRef ? this.lutMap.get(activeLutRef.lutId) ?? null : null;
    const lutIntensity = activeLutRef?.intensity ?? 0;
    const needsColorPass = hasActiveColorTransform(combinedAdj, activeLutRef) && (activeLut !== null || hasActiveColorTransform(combinedAdj));

    const drawInto = needsColorPass ? this.baseLayerCtx : targetCtx;
    if (needsColorPass) {
      this.baseLayerCtx.fillStyle = '#000000';
      this.baseLayerCtx.fillRect(0, 0, this.width, this.height);
    }

    if (segment.kind === 'solid' && segment.backgroundColor) {
      this.lastValidSegmentId = null;
      drawInto.save();
      drawInto.globalAlpha = needsColorPass ? 1 : Math.max(0, Math.min(1, alpha));
      drawInto.fillStyle = segment.backgroundColor;
      drawInto.fillRect(0, 0, this.width, this.height);
      drawInto.restore();
    } else if (segment.kind === 'clip') {
      if (segment.mediaType === 'image' && imageBitmap) {
        this.lastValidSegmentId = null;
        drawVisualSourceWithCropAndTransform(
          drawInto,
          imageBitmap,
          imageBitmap.width,
          imageBitmap.height,
          this.width,
          this.height,
          segment,
          localTimeSec,
          needsColorPass ? 1 : alpha
        );
      } else if (videoSample) {
        const rawW = Math.max(2, videoSample.displayWidth || this.width);
        const rawH = Math.max(2, videoSample.displayHeight || this.height);
        const drawMetrics = computeVideoDrawMetrics(
          {
            fit: segment.fit,
            x: segment.x,
            y: segment.y,
            scale: segment.scale,
            widthPercent: segment.widthPercent,
            heightPercent: segment.heightPercent,
            rotation: segment.rotation,
            crop: segment.crop,
            sourceWidth: segment.sourceWidth,
            sourceHeight: segment.sourceHeight,
          },
          rawW,
          rawH,
          this.width,
          this.height
        );
        const effectHeadroom =
          segment.effect && segment.effect.preset !== 'none' ? 1.2 : 1.0;
        const neededScale = Math.max(
          (drawMetrics.drawW * effectHeadroom) / Math.max(1, drawMetrics.sw),
          (drawMetrics.drawH * effectHeadroom) / Math.max(1, drawMetrics.sh)
        );
        // Preserve at least the exact source pixels needed after cover/crop/zoom so 4K landscape
        // sources are never downscaled to 1080p before being cropped & upscaled into 9:16/4:5.
        let sW = rawW;
        let sH = rawH;
        const ratio = Math.min(1, Math.max(neededScale, 0.5));
        if (ratio < 0.98) {
          sW = Math.max(2, Math.round((rawW * ratio) / 2) * 2);
          sH = Math.max(2, Math.round((rawH * ratio) / 2) * 2);
        }

        if (this.sampleCanvas.width !== sW || this.sampleCanvas.height !== sH) {
          this.sampleCanvas.width = sW;
          this.sampleCanvas.height = sH;
          this.sampleCtx.imageSmoothingEnabled = true;
          this.sampleCtx.imageSmoothingQuality = 'high';
        }
        this.sampleCtx.globalAlpha = 1;

        const useOpticalFlow =
          slowMotionBlend?.secondarySample &&
          slowMotionBlend.mode !== 'standard' &&
          slowMotionBlend.blendAlpha > 0.015 &&
          slowMotionBlend.blendAlpha < 0.985;

        let drewSynthesized = false;
        if (useOpticalFlow && slowMotionBlend?.secondarySample) {
          const sec = slowMotionBlend.secondarySample;
          const pairKey = `${segment.id}_${videoSample.timestamp.toFixed(4)}_${sec.timestamp.toFixed(4)}_${sW}x${sH}`;

          if (WebGLOpticalFlowInterpolator.isSupported()) {
            if (!this.flowInterpolator) {
              this.flowInterpolator = new WebGLOpticalFlowInterpolator();
            }
            if (!this.flowFrame0Canvas) {
              this.flowFrame0Canvas = new OffscreenCanvas(sW, sH);
              this.flowFrame0Ctx = this.flowFrame0Canvas.getContext('2d', { alpha: false });
              this.flowFrame1Canvas = new OffscreenCanvas(sW, sH);
              this.flowFrame1Ctx = this.flowFrame1Canvas.getContext('2d', { alpha: false });
            } else if (
              this.flowFrame0Canvas.width !== sW ||
              this.flowFrame0Canvas.height !== sH
            ) {
              this.flowFrame0Canvas.width = sW;
              this.flowFrame0Canvas.height = sH;
              this.flowFrame1Canvas!.width = sW;
              this.flowFrame1Canvas!.height = sH;
            }

            if (this.flowFrame0Ctx && this.flowFrame1Ctx && this.flowFrame0Canvas && this.flowFrame1Canvas) {
              if (this.lastFlowPairKey !== pairKey) {
                videoSample.draw(this.flowFrame0Ctx, 0, 0, sW, sH);
                sec.draw(this.flowFrame1Ctx, 0, 0, sW, sH);
                this.lastFlowPairKey = pairKey;
              }

              const diag = this.flowInterpolator.prepareSourcePair(
                pairKey,
                this.flowFrame0Canvas,
                this.flowFrame1Canvas,
                sW,
                sH
              );

              if (diag) {
                this.slowMotionQualityAccumulator.recordDiag(diag);
                if (diag.isSceneCut || diag.qualityScore < 0.22 || diag.warpError > 0.24) {
                  const anchor = slowMotionBlend.blendAlpha < 0.5 ? videoSample : sec;
                  anchor.draw(this.sampleCtx, 0, 0, sW, sH);
                  drewSynthesized = true;
                } else {
                  const warped = this.flowInterpolator.interpolateToCanvas(
                    slowMotionBlend.blendAlpha,
                    sW,
                    sH
                  );
                  if (warped) {
                    this.sampleCtx.drawImage(warped, 0, 0, sW, sH);
                    this.slowMotionQualityAccumulator.recordInterpolatedFrame();
                    drewSynthesized = true;
                  }
                }
              }
            }
          }

          if (!drewSynthesized) {
            this.slowMotionQualityAccumulator.markFallback(
              'WebGL Optical Flow không khả dụng trên GPU hiện tại, đã giữ nét khung hình gốc để tránh bóng mờ.'
            );
            const anchor = slowMotionBlend.blendAlpha >= 0.5 ? sec : videoSample;
            anchor.draw(this.sampleCtx, 0, 0, sW, sH);
            drewSynthesized = true;
          }
        }

        if (!drewSynthesized) {
          const useSecondary =
            slowMotionBlend?.secondarySample &&
            slowMotionBlend.mode !== 'standard' &&
            slowMotionBlend.blendAlpha >= 0.5;
          const anchor = useSecondary ? slowMotionBlend!.secondarySample! : videoSample;
          anchor.draw(this.sampleCtx, 0, 0, sW, sH);
        }
        this.lastValidSegmentId = segment.id;
        this.lastValidSampleW = sW;
        this.lastValidSampleH = sH;
        drawVisualSourceWithCropAndTransform(
          drawInto,
          this.sampleCanvas,
          sW,
          sH,
          this.width,
          this.height,
          segment,
          localTimeSec,
          needsColorPass ? 1 : alpha
        );
      } else if (
        this.lastValidSegmentId === segment.id &&
        this.lastValidSampleW > 0 &&
        this.lastValidSampleH > 0
      ) {
        drawVisualSourceWithCropAndTransform(
          drawInto,
          this.sampleCanvas,
          this.lastValidSampleW,
          this.lastValidSampleH,
          this.width,
          this.height,
          segment,
          localTimeSec,
          needsColorPass ? 1 : alpha
        );
      }
    }

    if (needsColorPass) {
      const graded = this.colorPipeline.processCanvas(
        this.baseLayerCanvas,
        this.width,
        this.height,
        combinedAdj,
        activeLut,
        lutIntensity
      );
      targetCtx.save();
      targetCtx.globalAlpha = Math.max(0, Math.min(1, alpha));
      targetCtx.drawImage(graded, 0, 0, this.width, this.height);
      targetCtx.restore();
    } else if (targetCanvas !== this.canvas) {
      // already drawn directly into targetCtx
    }
  }

  captureTransitionSnapshot(
    segment: PlannedVideoSegment,
    videoSample: VideoSample | null,
    imageBitmap: ImageBitmap | null
  ): void {
    if (!this.transitionPrevCtx || !this.transitionPrevCanvas) return;
    const tCtx = this.transitionPrevCtx;
    tCtx.fillStyle = '#000000';
    tCtx.fillRect(0, 0, this.width, this.height);
    this.renderSegmentToTarget(
      tCtx,
      this.transitionPrevCanvas,
      segment,
      videoSample,
      imageBitmap,
      segment.duration,
      1
    );
    this.hasTransitionSnapshot = true;
  }

  clearTransitionSnapshot(): void {
    this.hasTransitionSnapshot = false;
  }

  composeVideoFrame(
    timelineTimeSec: number,
    segment: PlannedVideoSegment,
    videoSample: VideoSample | null,
    imageBitmap: ImageBitmap | null,
    videoOverlayLayers: PlannedVideoOverlayLayer[] = [],
    videoOverlaySamples?: Map<string, VideoSample | null>,
    subtitleLayers: PlannedSubtitleLayer[] = [],
    slowMotionBlend?: {
      secondarySample: VideoSample | null;
      blendAlpha: number;
      mode?: SlowMotionMode;
    },
    adjustmentLayers: PlannedAdjustmentLayer[] = [],
    animatedTextLayers: PlannedAnimatedTextLayer[] = []
  ): VideoFrame {
    const ctx = this.ctx;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, this.width, this.height);

    const localT = Math.max(0, timelineTimeSec - segment.startTime);
    const fadeAlpha =
      segment.kind === 'gap'
        ? 0
        : computeClipFadeAlpha(
            segment.startTime,
            segment.duration,
            segment.fadeIn,
            segment.fadeOut,
            timelineTimeSec
          );

    let endingOverlayProgress = 0;
    const normOut = normalizeTransitionId(segment.transitionOut);
    if (
      normOut !== 'hard_cut' &&
      (segment.transitionOutDuration ?? 0.4) > 0.05
    ) {
      const outDur = Math.min(segment.duration * 0.45, segment.transitionOutDuration ?? 0.4);
      if (localT > segment.duration - outDur) {
        endingOverlayProgress = Math.max(
          0,
          Math.min(1, 1 - (segment.duration - localT) / outDur)
        );
      }
    }

    const normTransitionIn = normalizeTransitionId(segment.transitionIn);
    const transitionActive =
      this.hasTransitionSnapshot &&
      this.transitionPrevCanvas !== null &&
      segment.hasPrevAdjacentClip &&
      normTransitionIn !== 'hard_cut' &&
      segment.transitionDuration > 0.04 &&
      localT < segment.transitionDuration;

    if (transitionActive && this.transitionPrevCanvas) {
      const prevCanvas = this.transitionPrevCanvas;
      const progress = Math.max(
        0,
        Math.min(1, localT / Math.max(0.05, segment.transitionDuration))
      );

      renderCanvasTransition({
        ctx,
        width: this.width,
        height: this.height,
        transitionId: normTransitionIn,
        progress,
        drawPrev: (targetCtx, alpha) => {
          targetCtx.save();
          targetCtx.globalAlpha = Math.max(0, Math.min(1, alpha * fadeAlpha));
          targetCtx.drawImage(prevCanvas, 0, 0, this.width, this.height);
          targetCtx.restore();
        },
        drawCurr: (targetCtx, alpha) => {
          this.renderSegmentToTarget(
            targetCtx as OffscreenCanvasRenderingContext2D,
            this.canvas,
            segment,
            videoSample,
            imageBitmap,
            localT,
            alpha * fadeAlpha,
            slowMotionBlend
          );
        },
      });
    } else {
      this.renderSegmentToTarget(
        ctx,
        this.canvas,
        segment,
        videoSample,
        imageBitmap,
        localT,
        fadeAlpha,
        slowMotionBlend
      );
    }

    if (endingOverlayProgress > 0.002) {
      renderEndingTransitionOverlay({
        ctx,
        width: this.width,
        height: this.height,
        endingType: segment.transitionOut,
        progress: endingOverlayProgress,
      });
    }

    // Draw static image overlays, then dynamic video/MOV overlays, then Vietnamese text PNGs
    for (const entry of this.overlays) {
      const { layer, bitmap } = entry;
      if (layer.kind !== 'overlay') continue;
      if (timelineTimeSec < layer.startTime || timelineTimeSec >= layer.endTime) {
        continue;
      }
      const layerAlpha = computeClipFadeAlpha(
        layer.startTime,
        layer.duration,
        layer.fadeIn,
        layer.fadeOut,
        timelineTimeSec
      );
      if (layerAlpha <= 0.001) continue;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity * layerAlpha));
      ctx.drawImage(bitmap, layer.x, layer.y, layer.w, layer.h);
      ctx.restore();
    }

    for (const vo of videoOverlayLayers) {
      if (timelineTimeSec < vo.startTime || timelineTimeSec >= vo.endTime) {
        continue;
      }
      const sample = videoOverlaySamples?.get(vo.id);
      if (!sample) continue;
      const layerAlpha = computeClipFadeAlpha(
        vo.startTime,
        vo.duration,
        vo.fadeIn,
        vo.fadeOut,
        timelineTimeSec
      );
      const effectiveAlpha = Math.max(0, Math.min(1, vo.opacity * layerAlpha));
      if (effectiveAlpha <= 0.001) continue;

      const sW = Math.max(2, sample.displayWidth || this.width);
      const sH = Math.max(2, sample.displayHeight || this.height);
      if (this.overlaySampleCanvas.width !== sW || this.overlaySampleCanvas.height !== sH) {
        this.overlaySampleCanvas.width = sW;
        this.overlaySampleCanvas.height = sH;
      }
      this.overlaySampleCtx.clearRect(0, 0, sW, sH);
      sample.draw(this.overlaySampleCtx, 0, 0, sW, sH);

      const drawW = Math.max(16, Math.round((vo.scalePct / 100) * this.width));
      const drawH = Math.max(16, Math.round((drawW * sH) / sW));
      const centerX = (vo.xPct / 100) * this.width;
      const centerY = (vo.yPct / 100) * this.height;
      const rotRad = (vo.rotation * Math.PI) / 180;

      ctx.save();
      ctx.globalAlpha = effectiveAlpha;
      if (vo.blendMode && vo.blendMode !== 'source-over') {
        ctx.globalCompositeOperation = vo.blendMode;
      }
      if (Math.abs(rotRad) > 0.001) {
        ctx.translate(centerX, centerY);
        ctx.rotate(rotRad);
        ctx.drawImage(this.overlaySampleCanvas, -drawW / 2, -drawH / 2, drawW, drawH);
      } else {
        ctx.drawImage(
          this.overlaySampleCanvas,
          Math.round(centerX - drawW / 2),
          Math.round(centerY - drawH / 2),
          drawW,
          drawH
        );
      }
      ctx.restore();
    }

    const preTextAdjustments = adjustmentLayers.filter((a) => a.affectText === false);
    if (preTextAdjustments.length > 0) {
      applyAdjustmentLayersToCanvas(
        this.canvas,
        ctx,
        this.width,
        this.height,
        timelineTimeSec,
        preTextAdjustments,
        this.colorPipeline,
        this.lutMap,
        this.adjustmentBlurScratch
      );
    }

    for (const entry of this.overlays) {
      const { layer, bitmap } = entry;
      if (layer.kind !== 'text') continue;
      if (timelineTimeSec < layer.startTime || timelineTimeSec >= layer.endTime) {
        continue;
      }
      const layerAlpha = computeClipFadeAlpha(
        layer.startTime,
        layer.duration,
        layer.fadeIn,
        layer.fadeOut,
        timelineTimeSec
      );
      if (layerAlpha <= 0.001) continue;

      ctx.save();
      ctx.globalAlpha = Math.max(0, Math.min(1, layer.opacity * layerAlpha));
      ctx.drawImage(bitmap, layer.x, layer.y, layer.w, layer.h);
      ctx.restore();
    }

    for (const animLayer of animatedTextLayers) {
      const tc = animLayer.clip;
      if (
        timelineTimeSec < tc.startTime ||
        timelineTimeSec >= tc.startTime + tc.duration
      ) {
        continue;
      }
      renderTextClipToCanvas(ctx, tc, this.width, this.height, 1, timelineTimeSec);
    }

    for (const sub of subtitleLayers) {
      const sc = sub.clip;
      if (
        timelineTimeSec < sc.startTime ||
        timelineTimeSec >= sc.startTime + sc.duration
      ) {
        continue;
      }
      const subAlpha = computeClipFadeAlpha(
        sc.startTime,
        sc.duration,
        sc.fadeIn,
        sc.fadeOut,
        timelineTimeSec
      );
      if (subAlpha <= 0.001) continue;
      renderSubtitleClipToCanvas(
        ctx,
        sc,
        this.width,
        this.height,
        subAlpha,
        timelineTimeSec
      );
    }

    const postTextAdjustments = adjustmentLayers.filter((a) => a.affectText !== false);
    if (postTextAdjustments.length > 0) {
      applyAdjustmentLayersToCanvas(
        this.canvas,
        ctx,
        this.width,
        this.height,
        timelineTimeSec,
        postTextAdjustments,
        this.colorPipeline,
        this.lutMap,
        this.adjustmentBlurScratch
      );
    }

    const timestampUs = Math.round(timelineTimeSec * 1_000_000);
    const durationUs = Math.round(1_000_000 / this.fps);
    return new VideoFrame(this.canvas, {
      timestamp: timestampUs,
      duration: durationUs,
    });
  }

  dispose(): void {
    for (const entry of this.overlays) {
      try {
        entry.bitmap.close();
      } catch {
        // ignore
      }
    }
    this.overlays = [];
    this.lutMap.clear();
    this.adjustmentBlurScratch.padCanvas = null;
    this.colorPipeline.dispose();
    this.flowInterpolator?.dispose();
    this.flowInterpolator = null;
    this.flowFrame0Canvas = null;
    this.flowFrame0Ctx = null;
    this.flowFrame1Canvas = null;
    this.flowFrame1Ctx = null;
    this.lastFlowPairKey = null;
    this.hasTransitionSnapshot = false;
  }
}
