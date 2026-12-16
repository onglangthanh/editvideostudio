import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipBack, SkipForward } from 'lucide-react';
import {
  BACKDROP_QUICK_PRESETS,
  CanvasPreviewBackdropState,
  drawCanvasPreviewBackdrop,
  getEffectiveBackdropPreset,
  loadSavedPreviewBackdrop,
  savePreviewBackdrop,
} from '../../unified-motion/editor/canvasPreviewBackdrop';
import { renderMotionTitleAtTime, preloadMotionTitlePayloadAssets } from '../engine/motionTitleRenderer';
import { resolveTargetCanvasDimensions } from '../engine/responsiveLayoutEngine';
import { MotionTitleAspectRatio, MotionTitleClipPayload } from '../types';

interface MotionTitlePlayerCanvasProps {
  payload: MotionTitleClipPayload;
  currentTimeSec: number;
  isPlaying: boolean;
  onTimeChange: (nextSec: number) => void;
  onTogglePlay: () => void;
  showSafeArea?: boolean;
  selectedLayerId?: string | null;
  compact?: boolean;
  onAspectRatioChange?: (aspect: MotionTitleAspectRatio) => void;
}

export const MotionTitlePlayerCanvas: React.FC<MotionTitlePlayerCanvasProps> = ({
  payload,
  currentTimeSec,
  isPlaying,
  onTimeChange,
  onTogglePlay,
  showSafeArea = false,
  selectedLayerId = null,
  compact = false,
  onAspectRatioChange,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number>(0);
  const timeRef = useRef<number>(currentTimeSec);
  timeRef.current = currentTimeSec;

  const tpl = payload.templateSnapshot;
  const tplBgMode = tpl.background?.mode ?? 'transparent';
  const hasTemplateOwnBg = tplBgMode !== 'transparent';
  const [previewBackdrop, setPreviewBackdrop] = useState<CanvasPreviewBackdropState>(() => {
    const saved = loadSavedPreviewBackdrop();
    if (hasTemplateOwnBg) return { ...saved, preset: 'template' };
    return saved.preset === 'template' ? { ...saved, preset: 'dark' } : saved;
  });

  const lastTplIdRef = useRef<string>(tpl.id);
  const lastBgModeRef = useRef<string>(tplBgMode);
  useEffect(() => {
    const idChanged = lastTplIdRef.current !== tpl.id;
    const modeChanged = lastBgModeRef.current !== tplBgMode;
    lastTplIdRef.current = tpl.id;
    lastBgModeRef.current = tplBgMode;
    if (!idChanged && !modeChanged) return;
    if (tplBgMode !== 'transparent') {
      setPreviewBackdrop((prev) => ({ ...prev, preset: 'template' }));
    } else {
      const saved = loadSavedPreviewBackdrop();
      setPreviewBackdrop((prev) => ({
        ...prev,
        preset: saved.preset === 'template' ? 'dark' : saved.preset,
      }));
    }
  }, [tpl.id, tplBgMode]);

  const effectivePreset = getEffectiveBackdropPreset(previewBackdrop, tplBgMode);
  const updateBackdrop = (next: CanvasPreviewBackdropState) => {
    if (next.preset !== 'template') {
      savePreviewBackdrop(next);
    }
    setPreviewBackdrop(next);
  };

  const aspect = payload.aspectRatio || '16:9';
  const aspectRatios: MotionTitleAspectRatio[] =
    tpl.allowCustomAspectRatio !== false || aspect === 'custom'
      ? ['16:9', '9:16', '1:1', 'custom']
      : ['16:9', '9:16', '1:1'];
  const duration = Math.max(0.5, tpl.duration || 5);
  const fps = tpl.fps || 30;
  const dims = resolveTargetCanvasDimensions(
    aspect,
    payload.customDimensions,
    tpl.canvasDimensions
  );

  // Preload any logo/image URLs
  useEffect(() => {
    void preloadMotionTitlePayloadAssets(payload);
  }, [payload]);

  // Draw current frame deterministically
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    // Preview buffer capped at 1080p-tier for crisp fluid rendering
    const previewScale = Math.min(1, 1280 / Math.max(1, dims.width, dims.height));
    const renderW = Math.max(120, Math.round(dims.width * previewScale));
    const renderH = Math.max(120, Math.round(dims.height * previewScale));
    if (canvas.width !== renderW || canvas.height !== renderH) {
      canvas.width = renderW;
      canvas.height = renderH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, renderW, renderH);

    // Preview-only backdrop (never mutates template or exported PNG/video)
    if (effectivePreset !== 'template') {
      drawCanvasPreviewBackdrop(ctx, renderW, renderH, previewBackdrop, tplBgMode);
    }

    renderMotionTitleAtTime(ctx, payload, renderW, renderH, currentTimeSec, {
      forceTransparentBg: effectivePreset !== 'template',
      showSafeArea,
      selectedLayerId,
    });
  }, [
    payload,
    currentTimeSec,
    aspect,
    dims.width,
    dims.height,
    tplBgMode,
    effectivePreset,
    previewBackdrop,
    showSafeArea,
    selectedLayerId,
  ]);

  // Playback loop
  useEffect(() => {
    if (!isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      return;
    }

    lastFrameTsRef.current = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastFrameTsRef.current) / 1000));
      lastFrameTsRef.current = now;
      let next = timeRef.current + dt;
      if (next >= duration) {
        next = 0;
      }
      onTimeChange(next);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [isPlaying, duration, onTimeChange]);

  const currentFrame = Math.round(currentTimeSec * fps);
  const totalFrames = Math.round(duration * fps);
  const frameStepSec = 1 / fps;

  const aspectBoxStyle =
    aspect === '9:16'
      ? 'max-h-[460px]'
      : aspect === '1:1'
        ? 'max-h-[440px]'
        : 'w-full max-h-[440px]';

  return (
    <div className="flex flex-col gap-2.5">
      {/* Aspect Switcher + Frame Info Header */}
      {!compact && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5">
            {aspectRatios.map((ar) => {
              const active = ar === aspect;
              return (
                <button
                  key={ar}
                  type="button"
                  onClick={() => onAspectRatioChange?.(ar)}
                  disabled={!onAspectRatioChange}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[#D4A359] text-[#08090C]'
                      : 'bg-[#14161B] text-[#94A3B8] hover:text-white border border-white/10'
                  }`}
                >
                  {ar === 'custom' ? 'Custom' : ar}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#14161B] border border-white/10">
              {hasTemplateOwnBg && (
                <button
                  type="button"
                  onClick={() => updateBackdrop({ ...previewBackdrop, preset: 'template' })}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                    effectivePreset === 'template'
                      ? 'bg-[#D4A359] text-[#08090C] font-bold'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  Theo mẫu
                </button>
              )}
              {BACKDROP_QUICK_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => updateBackdrop({ ...previewBackdrop, preset: p.id })}
                  title={p.title}
                  className={`px-2 py-0.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                    effectivePreset === p.id
                      ? 'bg-[#D4A359] text-[#08090C] font-bold'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              ))}
              <label
                title="Chọn màu nền xem trước tùy ý"
                className={`w-5 h-5 ml-0.5 rounded border flex items-center justify-center cursor-pointer overflow-hidden ${
                  effectivePreset === 'custom_color'
                    ? 'border-[#D4A359] ring-1 ring-[#D4A359]'
                    : 'border-white/20'
                }`}
              >
                <input
                  type="color"
                  value={previewBackdrop.customColor}
                  onChange={(e) =>
                    updateBackdrop({
                      ...previewBackdrop,
                      preset: 'custom_color',
                      customColor: e.target.value,
                    })
                  }
                  className="w-7 h-7 -m-1 bg-transparent border-0 cursor-pointer"
                />
              </label>
            </div>
            <div className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
              {dims.width}×{dims.height} · {fps} FPS · Frame {currentFrame}/{totalFrames}
            </div>
          </div>
        </div>
      )}

      {/* Viewport */}
      <div className="w-full flex items-center justify-center rounded-xl bg-[#07080B] border border-white/10 p-3 overflow-hidden">
        <canvas
          ref={canvasRef}
          style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
          className={`${aspectBoxStyle} rounded-lg border border-white/10 shadow-2xl object-contain bg-[#0B0D12]`}
        />
      </div>

      {/* Transport & Deterministic Scrubber */}
      <div className="flex items-center gap-2 bg-[#14161B] border border-white/10 rounded-lg px-3 py-2">
        <button
          type="button"
          onClick={onTogglePlay}
          className="w-8 h-8 rounded-md bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] flex items-center justify-center shrink-0 transition-colors"
          title={isPlaying ? 'Tạm dừng' : 'Phát thử'}
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={() => onTimeChange(0)}
          className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-[#CBD5E1] shrink-0"
          title="Về đầu (0.00s)"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onTimeChange(Math.max(0, currentTimeSec - frameStepSec))}
          className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-[#CBD5E1] shrink-0"
          title="Lùi 1 frame"
        >
          <SkipBack className="w-3.5 h-3.5" />
        </button>

        <input
          type="range"
          min={0}
          max={duration}
          step={0.01}
          value={currentTimeSec}
          onChange={(e) => onTimeChange(Number(e.target.value))}
          className="flex-1 accent-[#D4A359] cursor-pointer"
        />

        <button
          type="button"
          onClick={() => onTimeChange(Math.min(duration, currentTimeSec + frameStepSec))}
          className="p-1.5 rounded bg-white/5 hover:bg-white/10 text-[#CBD5E1] shrink-0"
          title="Tiến 1 frame"
        >
          <SkipForward className="w-3.5 h-3.5" />
        </button>

        <span className="text-[11px] font-mono tabular-nums text-[#E2E8F0] min-w-[82px] text-right">
          {currentTimeSec.toFixed(2)}s / {duration.toFixed(1)}s
        </span>
      </div>
    </div>
  );
};
