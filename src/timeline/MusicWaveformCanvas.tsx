import React, { useEffect, useRef, useState } from 'react';
import { AudioClip, MediaAsset } from '../types/studio';
import { clamp } from '../utils/timecode';
import { computeClipFadeAlpha } from '../utils/canvasOverlayRenderer';
import {
  DecodedWaveformData,
  getCachedWaveformData,
  getOrDecodeAudioWaveform,
} from '../audio-engine/waveformExtractor';

interface MusicWaveformCanvasProps {
  clip: AudioClip;
  asset?: MediaAsset;
  effectiveStart: number;
  effectiveDuration: number;
  effectiveInPoint: number;
  effectiveOutPoint: number;
  zoom: number;
  isExpanded: boolean;
  isTrackMuted: boolean;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

export const MusicWaveformCanvas: React.FC<MusicWaveformCanvasProps> = ({
  clip,
  asset,
  effectiveStart,
  effectiveDuration,
  effectiveInPoint,
  effectiveOutPoint,
  zoom,
  isExpanded,
  isTrackMuted,
  scrollContainerRef,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [waveform, setWaveform] = useState<DecodedWaveformData | null>(() =>
    getCachedWaveformData(asset)
  );
  const [isDecoding, setIsDecoding] = useState<boolean>(false);

  useEffect(() => {
    if (!asset) {
      setWaveform(null);
      setIsDecoding(false);
      return;
    }
    const cached = getCachedWaveformData(asset);
    if (cached) {
      setWaveform(cached);
      setIsDecoding(false);
      return;
    }
    let active = true;
    setIsDecoding(true);
    void getOrDecodeAudioWaveform(asset).then((decoded) => {
      if (!active) return;
      setWaveform(decoded);
      setIsDecoding(false);
    });
    return () => {
      active = false;
    };
  }, [asset]);

  useEffect(() => {
    let rafId = 0;

    const draw = () => {
      const container = containerRef.current;
      const canvas = canvasRef.current;
      if (!container || !canvas) return;

      const clipWidthPx = Math.max(24, effectiveDuration * zoom);
      const containerH = container.clientHeight;
      if (containerH <= 0) return;

      const scrollEl = scrollContainerRef.current;
      const clipLeftPx = effectiveStart * zoom;
      const visStartPx = scrollEl ? Math.max(0, scrollEl.scrollLeft - 220) : 0;
      const visEndPx = scrollEl
        ? scrollEl.scrollLeft + scrollEl.clientWidth + 220
        : clipLeftPx + clipWidthPx;

      const maxCanvasW = scrollEl
        ? Math.max(2048, Math.min(4096, scrollEl.clientWidth + 500))
        : 2048;
      const localX0 = Math.max(0, Math.floor(visStartPx - clipLeftPx));
      const localX1 = Math.min(clipWidthPx, localX0 + maxCanvasW, Math.ceil(visEndPx - clipLeftPx));
      const sliceW = localX1 - localX0;

      if (sliceW <= 0) {
        canvas.style.display = 'none';
        return;
      }

      const canvasCssW = Math.max(1, Math.ceil(sliceW));
      const canvasCssH = containerH;

      canvas.style.display = 'block';
      canvas.style.left = `${localX0}px`;
      canvas.style.width = `${canvasCssW}px`;
      canvas.style.height = `${canvasCssH}px`;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(canvasCssW * dpr));
      const targetH = Math.max(1, Math.round(canvasCssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, canvasCssW, canvasCssH);

      const isMuted = Boolean(clip.muted || isTrackMuted);
      const rawVol = clamp(clip.volume * (clip.gain ?? 1), 0, 2);
      const effectiveVol = isMuted ? 0 : rawVol;

      const topPad = isExpanded ? 10 : 3;
      const bottomPad = isExpanded ? 4 : 3;
      const bottomY = canvasCssH - bottomPad;
      const topY = topPad;
      const envSpanY = Math.max(8, bottomY - topY);

      const midY = isExpanded ? canvasCssH * 0.54 : canvasCssH * 0.5;
      const maxHalfH = isExpanded ? canvasCssH * 0.39 : canvasCssH * 0.42;

      const safeFadeIn = clamp(clip.fadeIn, 0, effectiveDuration);
      const safeFadeOut = clamp(clip.fadeOut, 0, Math.max(0, effectiveDuration - safeFadeIn));
      const fadeInPx = safeFadeIn * zoom;
      const fadeOutStartPx = Math.max(fadeInPx, clipWidthPx - safeFadeOut * zoom);

      // 1. Expanded Mode: subtle center baseline + 100% reference line
      if (isExpanded) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, Math.round(midY) + 0.5);
        ctx.lineTo(canvasCssW, Math.round(midY) + 0.5);
        ctx.stroke();

        const unityY = bottomY - 0.5 * envSpanY;
        ctx.save();
        ctx.strokeStyle = 'rgba(212, 163, 89, 0.22)';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(0, Math.round(unityY) + 0.5);
        ctx.lineTo(canvasCssW, Math.round(unityY) + 0.5);
        ctx.stroke();
        ctx.restore();
      }

      // 2. Render Real Decoded Audio Waveform (or lightweight stored peaks if still decoding)
      const isSoundTrack = clip.trackId === 'track_sound';
      const primaryColor = isMuted
        ? 'rgba(156, 163, 175, 0.35)'
        : isSoundTrack
        ? 'rgba(45, 212, 191, 0.58)'
        : 'rgba(52, 211, 153, 0.62)';
      const rmsColor = isMuted
        ? 'rgba(156, 163, 175, 0.22)'
        : isSoundTrack
        ? 'rgba(153, 246, 228, 0.85)'
        : 'rgba(167, 243, 208, 0.88)';
      const boostedColor = 'rgba(232, 197, 135, 0.85)';

      if (waveform && waveform.maxPeaks.length > 0) {
        const totalBins = waveform.maxPeaks.length;
        const sr = waveform.sampleRateHz;
        const srcSpan = Math.max(0.05, effectiveOutPoint - effectiveInPoint);

        for (let px = 0; px < canvasCssW; px++) {
          const clipLocalX = localX0 + px;
          const localT0 = clipLocalX / zoom;
          const localT1 = (clipLocalX + 1) / zoom;

          const srcT0 = clip.loop
            ? effectiveInPoint + (localT0 % srcSpan)
            : effectiveInPoint + localT0;
          const rawSrcT1 = clip.loop
            ? effectiveInPoint + (localT1 % srcSpan)
            : effectiveInPoint + localT1;
          const srcT1 = rawSrcT1 >= srcT0 ? rawSrcT1 : effectiveInPoint + srcSpan;

          const idx0 = clamp(Math.floor(srcT0 * sr), 0, totalBins - 1);
          const idx1 = clamp(Math.ceil(srcT1 * sr), idx0 + 1, totalBins);

          let minV = 0;
          let maxV = 0;
          let rmsMax = 0;
          for (let b = idx0; b < idx1; b++) {
            const mn = waveform.minPeaks[b];
            const mx = waveform.maxPeaks[b];
            const rm = waveform.rmsPeaks[b];
            if (mn < minV) minV = mn;
            if (mx > maxV) maxV = mx;
            if (rm > rmsMax) rmsMax = rm;
          }

          const fadeAlpha = computeClipFadeAlpha(
            0,
            effectiveDuration,
            safeFadeIn,
            safeFadeOut,
            localT0
          );
          const ampScale = isMuted
            ? 0.55
            : Math.min(1.18, Math.max(0.03, effectiveVol * fadeAlpha));

          const topPeakH = Math.max(0.75, maxV * maxHalfH * ampScale);
          const botPeakH = Math.max(0.75, Math.abs(minV) * maxHalfH * ampScale);

          ctx.fillStyle =
            !isMuted && effectiveVol * fadeAlpha > 1.05 ? boostedColor : primaryColor;
          ctx.fillRect(px, midY - topPeakH, 1, topPeakH + botPeakH);

          if (isExpanded && rmsMax > 0.01) {
            const rmsH = Math.max(1, rmsMax * maxHalfH * ampScale);
            ctx.fillStyle = rmsColor;
            ctx.fillRect(px, midY - rmsH, 1, rmsH * 2);
          }
        }
      } else if (asset?.waveformPeaks && asset.waveformPeaks.length > 0) {
        const peaks = asset.waveformPeaks;
        const srcDur = Math.max(0.1, asset.duration || effectiveDuration);
        const srcSpan = Math.max(0.05, effectiveOutPoint - effectiveInPoint);
        for (let px = 0; px < canvasCssW; px += 2) {
          const clipLocalX = localX0 + px;
          const localT = clipLocalX / zoom;
          const srcT = clip.loop
            ? effectiveInPoint + (localT % srcSpan)
            : effectiveInPoint + localT;
          const pIdx = clamp(Math.floor((srcT / srcDur) * peaks.length), 0, peaks.length - 1);
          const fadeAlpha = computeClipFadeAlpha(
            0,
            effectiveDuration,
            safeFadeIn,
            safeFadeOut,
            localT
          );
          const ampScale = isMuted ? 0.4 : Math.min(1.15, Math.max(0.05, effectiveVol * fadeAlpha));
          const h = Math.max(1.5, peaks[pIdx] * maxHalfH * ampScale);
          ctx.fillStyle = primaryColor;
          ctx.fillRect(px, midY - h, 1.5, h * 2);
        }
      }

      // 3. Expanded Mode: Visual Volume Envelope + Fade In / Fade Out Attenuation Overlay
      if (isExpanded) {
        const plateauY = bottomY - (effectiveVol / 2) * envSpanY;

        const envYAtLocalX = (cx: number): number => {
          if (safeFadeIn > 0.005 && cx < fadeInPx) {
            const k = clamp(cx / Math.max(0.001, fadeInPx), 0, 1);
            return bottomY - ((effectiveVol * k) / 2) * envSpanY;
          }
          if (safeFadeOut > 0.005 && cx > fadeOutStartPx) {
            const outSpan = Math.max(0.001, clipWidthPx - fadeOutStartPx);
            const k = clamp((clipWidthPx - cx) / outSpan, 0, 1);
            return bottomY - ((effectiveVol * k) / 2) * envSpanY;
          }
          return plateauY;
        };

        // Darken attenuated fade-in region above the rising curve
        if (safeFadeIn > 0.005) {
          const drawEnd = Math.min(localX1, fadeInPx);
          if (drawEnd > localX0) {
            const xA = localX0 - localX0;
            const xB = drawEnd - localX0;
            const yA = envYAtLocalX(localX0);
            const yB = envYAtLocalX(drawEnd);

            ctx.save();
            ctx.fillStyle = 'rgba(7, 9, 12, 0.56)';
            ctx.beginPath();
            ctx.moveTo(xA, 0);
            ctx.lineTo(xB, 0);
            ctx.lineTo(xB, yB);
            ctx.lineTo(xA, yA);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(212, 163, 89, 0.14)';
            ctx.beginPath();
            ctx.moveTo(xA, bottomY);
            ctx.lineTo(xA, yA);
            ctx.lineTo(xB, yB);
            ctx.lineTo(xB, bottomY);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        // Darken attenuated fade-out region above the descending curve
        if (safeFadeOut > 0.005) {
          const drawStart = Math.max(localX0, fadeOutStartPx);
          if (localX1 > drawStart) {
            const xA = drawStart - localX0;
            const xB = localX1 - localX0;
            const yA = envYAtLocalX(drawStart);
            const yB = envYAtLocalX(localX1);

            ctx.save();
            ctx.fillStyle = 'rgba(7, 9, 12, 0.56)';
            ctx.beginPath();
            ctx.moveTo(xA, 0);
            ctx.lineTo(xB, 0);
            ctx.lineTo(xB, yB);
            ctx.lineTo(xA, yA);
            ctx.closePath();
            ctx.fill();

            ctx.fillStyle = 'rgba(212, 163, 89, 0.14)';
            ctx.beginPath();
            ctx.moveTo(xA, bottomY);
            ctx.lineTo(xA, yA);
            ctx.lineTo(xB, yB);
            ctx.lineTo(xB, bottomY);
            ctx.closePath();
            ctx.fill();
            ctx.restore();
          }
        }

        // Draw crisp continuous volume envelope polyline across visible slice
        const keyPoints = new Set<number>([localX0, localX1]);
        if (fadeInPx > localX0 && fadeInPx < localX1) keyPoints.add(fadeInPx);
        if (fadeOutStartPx > localX0 && fadeOutStartPx < localX1) keyPoints.add(fadeOutStartPx);
        const sortedPts = Array.from(keyPoints).sort((a, b) => a - b);

        ctx.save();
        ctx.strokeStyle = isMuted ? 'rgba(156, 163, 175, 0.55)' : '#E8C587';
        ctx.lineWidth = 2;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        sortedPts.forEach((cx, i) => {
          const px = cx - localX0;
          const py = envYAtLocalX(cx);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();

        // Vertical fade knee guide lines
        ctx.strokeStyle = 'rgba(232, 197, 135, 0.45)';
        ctx.lineWidth = 1;
        ctx.setLineDash([3, 3]);
        if (safeFadeIn > 0.02 && fadeInPx >= localX0 && fadeInPx <= localX1) {
          const kx = fadeInPx - localX0;
          ctx.beginPath();
          ctx.moveTo(kx, 4);
          ctx.lineTo(kx, plateauY);
          ctx.stroke();
        }
        if (safeFadeOut > 0.02 && fadeOutStartPx >= localX0 && fadeOutStartPx <= localX1) {
          const kx = fadeOutStartPx - localX0;
          ctx.beginPath();
          ctx.moveTo(kx, 4);
          ctx.lineTo(kx, plateauY);
          ctx.stroke();
        }
        ctx.restore();
      }
    };

    const scheduleDraw = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(draw);
    };

    scheduleDraw();

    const scrollEl = scrollContainerRef.current;
    const containerEl = containerRef.current;
    scrollEl?.addEventListener('scroll', scheduleDraw, { passive: true });
    let resizeObs: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObs = new ResizeObserver(scheduleDraw);
      if (scrollEl) resizeObs.observe(scrollEl);
      if (containerEl) resizeObs.observe(containerEl);
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      scrollEl?.removeEventListener('scroll', scheduleDraw);
      resizeObs?.disconnect();
    };
  }, [
    waveform,
    asset,
    clip.volume,
    clip.gain,
    clip.muted,
    clip.fadeIn,
    clip.fadeOut,
    clip.loop,
    clip.trackId,
    effectiveStart,
    effectiveDuration,
    effectiveInPoint,
    effectiveOutPoint,
    zoom,
    isExpanded,
    isTrackMuted,
    scrollContainerRef,
  ]);

  return (
    <div ref={containerRef} className="absolute inset-0 overflow-hidden pointer-events-none">
      <canvas ref={canvasRef} className="absolute top-0 bottom-0" />
      {isDecoding && !waveform && (
        <div className="absolute inset-x-0 bottom-1 text-center text-[10px] text-emerald-200/70 font-medium">
          Đang đọc sóng âm...
        </div>
      )}
    </div>
  );
};
