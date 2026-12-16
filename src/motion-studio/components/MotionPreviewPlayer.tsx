import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { MotionCompositionRenderer } from '../engine/motionCompositionRenderer';
import { LoadedMotionAssets, loadMotionAssetsForRender } from '../motionAssetAdapter';
import {
  MOTION_ASPECT_SPECS,
  MotionTemplateDefinition,
  MotionUserInputs,
} from '../types';

interface MotionPreviewPlayerProps {
  template: MotionTemplateDefinition;
  inputs: MotionUserInputs;
  allowSampleFallback?: boolean;
  compact?: boolean;
  maxPhotoSidePx?: number;
  onError?: (message: string) => void;
}

export const MotionPreviewPlayer: React.FC<MotionPreviewPlayerProps> = ({
  template,
  inputs,
  allowSampleFallback = false,
  compact = false,
  maxPhotoSidePx = 1080,
  onError,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<MotionCompositionRenderer | null>(null);
  const assetsRef = useRef<LoadedMotionAssets | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const lastFrameTsRef = useRef<number | null>(null);
  const currentTimeRef = useRef<number>(0);

  const [isPreparing, setIsPreparing] = useState(true);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [hasAudioTrack, setHasAudioTrack] = useState(false);

  const spec = MOTION_ASPECT_SPECS[inputs.aspectRatio] || MOTION_ASPECT_SPECS['9:16'];
  // Preview renders at clean 720p-class dimensions (identical layout math as 1080p export)
  const previewWidth = spec.res720.width;
  const previewHeight = spec.res720.height;

  // Prepare renderer + bounded ImageBitmap assets whenever template/photos/ratio/logo/audio change
  useEffect(() => {
    let cancelled = false;
    setIsPreparing(true);

    const cleanup = () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (audioElRef.current) {
        audioElRef.current.pause();
        audioElRef.current.src = '';
        audioElRef.current = null;
      }
      if (audioUrlRef.current) {
        URL.revokeObjectURL(audioUrlRef.current);
        audioUrlRef.current = null;
      }
      rendererRef.current?.dispose();
      rendererRef.current = null;
      assetsRef.current?.dispose();
      assetsRef.current = null;
    };

    (async () => {
      try {
        const loadedAssets = await loadMotionAssetsForRender(inputs, {
          maxPhotoSidePx,
          fallbackPhotoCount: allowSampleFallback ? template.photoSlots.recommendedCount : 0,
          accentColor: template.sceneConfig.background.accentColor,
        });
        if (cancelled) {
          loadedAssets.dispose();
          return;
        }

        const renderer = new MotionCompositionRenderer();
        await renderer.prepare(
          template,
          inputs,
          loadedAssets,
          previewWidth,
          previewHeight
        );
        if (cancelled) {
          renderer.dispose();
          loadedAssets.dispose();
          return;
        }

        cleanup();
        assetsRef.current = loadedAssets;
        rendererRef.current = renderer;

        if (loadedAssets.audioBlob && inputs.useAudio) {
          const url = URL.createObjectURL(loadedAssets.audioBlob);
          audioUrlRef.current = url;
          const el = new Audio(url);
          el.loop = true;
          el.volume = template.audio.volume;
          el.muted = isMuted;
          audioElRef.current = el;
          setHasAudioTrack(true);
        } else {
          setHasAudioTrack(false);
        }

        currentTimeRef.current = 0;
        setCurrentTime(0);

        if (canvasRef.current) {
          renderer.renderFrame(canvasRef.current, 0);
        }
        setIsPreparing(false);
      } catch (err) {
        if (!cancelled) {
          setIsPreparing(false);
          onError?.(
            err instanceof Error
              ? err.message
              : 'Không thể khởi tạo trình xem trước chuyển động.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      cleanup();
    };
  }, [
    template,
    inputs.aspectRatio,
    inputs.photos,
    inputs.logoAssetId,
    inputs.useLogo,
    inputs.audioAssetId,
    inputs.customAudioFile,
    inputs.useAudio,
    allowSampleFallback,
    maxPhotoSidePx,
    previewWidth,
    previewHeight,
  ]);

  // Re-render current frame instantaneously when text values update
  useEffect(() => {
    if (isPreparing || !rendererRef.current || !canvasRef.current) return;
    rendererRef.current.updateInputs(inputs);
    rendererRef.current.renderFrame(canvasRef.current, currentTimeRef.current);
  }, [inputs, isPreparing]);

  // Sync mute state
  useEffect(() => {
    if (audioElRef.current) {
      audioElRef.current.muted = isMuted;
    }
  }, [isMuted]);

  // Playback RAF loop
  useEffect(() => {
    if (isPreparing || !isPlaying) {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      audioElRef.current?.pause();
      lastFrameTsRef.current = null;
      return;
    }

    if (audioElRef.current) {
      try {
        audioElRef.current.currentTime = currentTimeRef.current % Math.max(1, audioElRef.current.duration || template.durationSec);
        void audioElRef.current.play().catch(() => {});
      } catch {
        // autoplay policy may wait for click
      }
    }

    const tick = (now: number) => {
      if (lastFrameTsRef.current === null) {
        lastFrameTsRef.current = now;
      }
      const dt = Math.min(0.1, (now - lastFrameTsRef.current) / 1000);
      lastFrameTsRef.current = now;

      let nextT = currentTimeRef.current + dt;
      if (nextT >= template.durationSec) {
        nextT = 0;
        if (audioElRef.current) {
          audioElRef.current.currentTime = 0;
        }
      }
      currentTimeRef.current = nextT;
      setCurrentTime(nextT);

      if (rendererRef.current && canvasRef.current) {
        rendererRef.current.renderFrame(canvasRef.current, nextT);
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);

    return () => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      lastFrameTsRef.current = null;
    };
  }, [isPlaying, isPreparing, template.durationSec]);

  const handleSeek = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(template.durationSec, nextSec));
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    if (audioElRef.current) {
      try {
        audioElRef.current.currentTime = clamped;
      } catch {
        // ignore
      }
    }
    if (rendererRef.current && canvasRef.current) {
      rendererRef.current.renderFrame(canvasRef.current, clamped);
    }
  };

  const handleReplay = () => {
    handleSeek(0);
    setIsPlaying(true);
  };

  const ratioStyle =
    inputs.aspectRatio === '9:16'
      ? `aspect-[9/16] ${compact ? 'max-h-[42vh]' : 'max-h-[58vh] sm:max-h-[64vh]'}`
      : inputs.aspectRatio === '1:1'
      ? `aspect-square ${compact ? 'max-h-[42vh]' : 'max-h-[54vh] sm:max-h-[60vh]'}`
      : `aspect-video w-full ${compact ? 'max-w-[520px]' : 'max-w-[640px]'}`;

  return (
    <div className="flex flex-col items-center gap-3 w-full">
      <div
        className={`relative rounded-2xl overflow-hidden border border-white/15 bg-[#090A0D] shadow-2xl flex items-center justify-center ${ratioStyle}`}
      >
        <canvas
          ref={canvasRef}
          width={previewWidth}
          height={previewHeight}
          className="w-full h-full object-contain block"
        />
        {isPreparing && (
          <div className="absolute inset-0 bg-[#0B0C0E]/80 flex flex-col items-center justify-center gap-2 text-xs text-[#E5E7EB]">
            <Loader2 className="w-6 h-6 text-[#D4A359] animate-spin" />
            <span>Đang dựng bản xem trước...</span>
          </div>
        )}
      </div>

      {/* Simple mobile-friendly transport controls (not an NLE timeline) */}
      <div className="w-full max-w-md rounded-xl bg-[#14161B] border border-white/10 px-3 py-2 flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => setIsPlaying((p) => !p)}
          disabled={isPreparing}
          aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
          className="w-9 h-9 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 text-[#0B0C0E] flex items-center justify-center shrink-0 cursor-pointer"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>

        <button
          type="button"
          onClick={handleReplay}
          disabled={isPreparing}
          aria-label="Xem lại từ đầu"
          className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <input
          type="range"
          min={0}
          max={template.durationSec}
          step={0.05}
          value={currentTime}
          onChange={(e) => handleSeek(parseFloat(e.target.value))}
          aria-label="Thanh xem trước thời gian"
          className="flex-1 accent-[#D4A359] cursor-pointer"
        />

        <span className="text-[11px] font-mono-tabular text-[#D1D5DB] shrink-0">
          {currentTime.toFixed(1)}s / {template.durationSec}s
        </span>

        {hasAudioTrack && (
          <button
            type="button"
            onClick={() => setIsMuted((m) => !m)}
            aria-label={isMuted ? 'Bật tiếng' : 'Tắt tiếng'}
            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#E5E7EB] flex items-center justify-center shrink-0 cursor-pointer"
          >
            {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[#D4A359]" />}
          </button>
        )}
      </div>
    </div>
  );
};
