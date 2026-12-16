import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Grid,
  Loader2,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { evaluateSafeAreaWarnings, resolveOverlayZoneBias } from './adaptiveComposition';
import {
  formatAspectRatioInfo,
  resolveConfiguredDimensions,
  resolvePreviewDimensions,
} from './canvasSizing';
import { createGalleryRenderEngine } from './engineFactory';
import { detectSoftwareWebGL } from './Gallery3DEngine';
import {
  Gallery3DConfig,
  Gallery3DTemplateDefinition,
  Gallery3DUploadedPhoto,
  IGalleryRenderEngine,
} from './types';

interface Gallery3DPreviewPlayerProps {
  template: Gallery3DTemplateDefinition;
  photos: Gallery3DUploadedPhoto[];
  config: Gallery3DConfig;
  onUpdateConfig?: (patch: Partial<Gallery3DConfig>) => void;
  audioUrl: string | null;
  audioName: string | null;
}

type PreviewZoomMode = 'fit' | 0.5 | 0.75 | 1 | 1.5;

const CHECKERBOARD_STYLE: React.CSSProperties = {
  backgroundImage:
    'linear-gradient(45deg, #1b1f29 25%, transparent 25%), linear-gradient(-45deg, #1b1f29 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1f29 75%), linear-gradient(-45deg, transparent 75%, #1b1f29 75%)',
  backgroundSize: '18px 18px',
  backgroundPosition: '0 0, 0 9px, 9px -9px, -9px 0px',
  backgroundColor: '#10131a',
};

function formatSeconds(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (mins > 0) {
    return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
  }
  return `${rem.toFixed(1).padStart(4, '0')}s`;
}

export const Gallery3DPreviewPlayer: React.FC<Gallery3DPreviewPlayerProps> = ({
  template,
  photos,
  config,
  onUpdateConfig,
  audioUrl,
  audioName,
}) => {
  const stageHostRef = useRef<HTMLDivElement | null>(null);
  const rangeInputRef = useRef<HTMLInputElement | null>(null);
  const timeTextRef = useRef<HTMLSpanElement | null>(null);
  const engineRef = useRef<IGalleryRenderEngine | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [isPreparing, setIsPreparing] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [zoomMode, setZoomMode] = useState<PreviewZoomMode>('fit');
  const [localSafeArea, setLocalSafeArea] = useState(config.safeAreaEnabled);
  const [checkerPreview, setCheckerPreview] = useState(
    config.backgroundMode === 'transparent'
  );

  // Sync checkerboard default when backgroundMode flips into or out of transparent
  useEffect(() => {
    setCheckerPreview(config.backgroundMode === 'transparent');
  }, [config.backgroundMode]);

  useEffect(() => {
    setLocalSafeArea(config.safeAreaEnabled);
  }, [config.safeAreaEnabled]);

  const currentTimeRef = useRef(0);
  const isPlayingRef = useRef(true);
  const isPreparingRef = useRef(true);

  const previewDims = useMemo(() => resolvePreviewDimensions(config, 1280), [config]);
  const outputDims = useMemo(
    () => resolveConfiguredDimensions(config, '1080p'),
    [config]
  );
  const ratioInfo = useMemo(
    () => formatAspectRatioInfo(outputDims.width, outputDims.height),
    [outputDims.width, outputDims.height]
  );

  const safeAreaEnabled = onUpdateConfig ? config.safeAreaEnabled : localSafeArea;
  const safeWarnings = useMemo(
    () => evaluateSafeAreaWarnings(config, template.id, outputDims.width, outputDims.height),
    [config, template.id, outputDims.width, outputDims.height]
  );

  const totalDuration = Math.max(6, Math.min(60, config.totalDurationSec));
  const totalDurationRef = useRef(totalDuration);
  totalDurationRef.current = totalDuration;

  const isSoftwareGl = useMemo(() => detectSoftwareWebGL(), []);

  const syncScrubberDom = useCallback((timeSec: number) => {
    const dur = totalDurationRef.current;
    const clamped = Math.max(0, Math.min(dur, timeSec));
    if (rangeInputRef.current) {
      rangeInputRef.current.value = String(clamped);
    }
    if (timeTextRef.current) {
      timeTextRef.current.textContent = formatSeconds(clamped);
    }
  }, []);

  const renderFrameDirect = useCallback(
    (timeSec: number, playing = isPlayingRef.current, forceSeek = false) => {
      const engine = engineRef.current;
      if (!engine || !engine.available) return;
      engine.renderAtTime(timeSec, playing, forceSeek);
    },
    []
  );

  const latestConfigRef = useRef(config);
  latestConfigRef.current = config;

  const sceneRebuildKey = useMemo(
    () =>
      JSON.stringify([
        config.totalDurationSec,
        config.photoCountLimit,
        config.aspectRatio,
        config.canvasMode,
        config.customWidth,
        config.customHeight,
        config.backgroundMode,
        config.overlayZoneMode,
        config.safeAreaEnabled,
        config.safeAreaMarginPct,
        config.motionSpeed,
        config.photoDensity,
        config.photoSpacing,
        config.photoScale,
        config.cameraMotionLevel,
        config.fitMode,
        config.heroPhotoId,
        config.backgroundColor,
        config.lightColor,
        config.lightIntensity,
        config.spaceDepth,
        config.backgroundBlur,
        config.glowLevel,
        config.particleDensity,
        config.reflectionLevel,
        config.sceneDurationSec,
        config.holdTimeSec,
        config.transitionDurationSec,
        config.restPauseSec,
        config.heroTimingRatio,
        config.depthSubjectEmphasis,
        config.effectIntensity,
        config.activeTemplateId,
        config.photoFramings,
      ]),
    [
      config.totalDurationSec,
      config.photoCountLimit,
      config.aspectRatio,
      config.canvasMode,
      config.customWidth,
      config.customHeight,
      config.backgroundMode,
      config.overlayZoneMode,
      config.safeAreaEnabled,
      config.safeAreaMarginPct,
      config.motionSpeed,
      config.photoDensity,
      config.photoSpacing,
      config.photoScale,
      config.cameraMotionLevel,
      config.fitMode,
      config.heroPhotoId,
      config.backgroundColor,
      config.lightColor,
      config.lightIntensity,
      config.spaceDepth,
      config.backgroundBlur,
      config.glowLevel,
      config.particleDensity,
      config.reflectionLevel,
      config.sceneDurationSec,
      config.holdTimeSec,
      config.transitionDurationSec,
      config.restPauseSec,
      config.heroTimingRatio,
      config.depthSubjectEmphasis,
      config.effectIntensity,
      config.activeTemplateId,
      config.photoFramings,
    ]
  );

  const brandTextureKey = useMemo(
    () =>
      JSON.stringify([
        config.textTitle,
        config.textSubtitle,
        config.textFontFamily,
        config.textColor,
        config.textAccentColor,
        config.textBackdropStyle,
        config.logoSourceUrl,
        config.logoFrameStyle,
      ]),
    [
      config.textTitle,
      config.textSubtitle,
      config.textFontFamily,
      config.textColor,
      config.textAccentColor,
      config.textBackdropStyle,
      config.logoSourceUrl,
      config.logoFrameStyle,
    ]
  );

  const lastBuiltBrandKeyRef = useRef<string>('');

  // Build / rebuild scene cleanly when template, media, or structural scene layout changes
  useEffect(() => {
    let cancelled = false;
    setIsPreparing(true);
    isPreparingRef.current = true;
    setErrorMsg(null);

    const host = stageHostRef.current;
    if (host) {
      host.replaceChildren();
    }

    const prevEngine = engineRef.current;
    engineRef.current = null;
    if (prevEngine) {
      prevEngine.dispose();
    }

    const engine = createGalleryRenderEngine(template.id);
    engineRef.current = engine;

    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const buildConfig = latestConfigRef.current;
          const builtBrandKey = JSON.stringify([
            buildConfig.textTitle,
            buildConfig.textSubtitle,
            buildConfig.textFontFamily,
            buildConfig.textColor,
            buildConfig.textAccentColor,
            buildConfig.textBackdropStyle,
            buildConfig.logoSourceUrl,
            buildConfig.logoFrameStyle,
          ]);
          const ok = await engine.prepare(
            template.id,
            photos,
            buildConfig,
            previewDims.width,
            previewDims.height,
            {
              highResTextures: false,
              forExport: false,
              pixelRatioOverride: isSoftwareGl
                ? 1
                : Math.min(window.devicePixelRatio || 1, 2),
            }
          );

          if (cancelled) {
            engine.dispose();
            return;
          }

          if (!ok || !engine.available || !engine.domElement) {
            setErrorMsg(
              'Không thể khởi tạo khung hình 3D WebGL. Hãy thử giảm bớt số lượng tệp hoặc kiểm tra trình duyệt.'
            );
            setIsPreparing(false);
            isPreparingRef.current = false;
            return;
          }

          lastBuiltBrandKeyRef.current = builtBrandKey;

          const webglCanvas = engine.domElement;
          webglCanvas.style.width = '100%';
          webglCanvas.style.height = '100%';
          webglCanvas.style.display = 'block';
          if (stageHostRef.current) {
            stageHostRef.current.replaceChildren(webglCanvas);
          }

          const clampedTime = Math.min(currentTimeRef.current, totalDurationRef.current);
          currentTimeRef.current = clampedTime;
          syncScrubberDom(clampedTime);

          setIsPreparing(false);
          isPreparingRef.current = false;
          renderFrameDirect(clampedTime, isPlayingRef.current, true);
        } catch (err) {
          if (cancelled) return;
          setErrorMsg(err instanceof Error ? err.message : 'Lỗi dựng cảnh 3D.');
          setIsPreparing(false);
          isPreparingRef.current = false;
        }
      })();
    }, 25);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (stageHostRef.current) {
        stageHostRef.current.replaceChildren();
      }
      if (engineRef.current === engine) {
        engineRef.current = null;
      }
      engine.dispose();
    };
  }, [
    template.id,
    photos,
    sceneRebuildKey,
    previewDims.width,
    previewDims.height,
    isSoftwareGl,
    renderFrameDirect,
    syncScrubberDom,
  ]);

  // Live refresh 3D Text / 3D Logo CanvasTextures without rebuilding photo/video WebGL scene
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engine.available || isPreparingRef.current) return;
    if (brandTextureKey === lastBuiltBrandKeyRef.current) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        if (cancelled || !engineRef.current?.available) return;
        const nextCfg = latestConfigRef.current;
        await engineRef.current.refreshBrandTextures?.(nextCfg);
        if (cancelled) return;
        lastBuiltBrandKeyRef.current = brandTextureKey;
        if (!isPlayingRef.current) {
          renderFrameDirect(currentTimeRef.current, false, false);
        }
      })();
    }, 45);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [brandTextureKey, renderFrameDirect]);

  // Instant zero-latency update for Text/Logo toggles, scales, offsets, tilts, glow & timing
  useEffect(() => {
    const engine = engineRef.current;
    if (!engine || !engine.available || isPreparingRef.current) return;
    engine.updateOverlayConfig?.(config);
    if (!isPlayingRef.current) {
      renderFrameDirect(currentTimeRef.current, false, false);
    }
  }, [config, renderFrameDirect]);

  // Smooth 60fps animation loop with zero React re-renders per frame
  useEffect(() => {
    isPlayingRef.current = isPlaying;
    if (!isPlaying) {
      if (!isPreparingRef.current && engineRef.current?.available) {
        renderFrameDirect(currentTimeRef.current, false, true);
      }
      return;
    }

    let stopped = false;
    let rafId: number | null = null;
    let timerId: number | null = null;
    let lastTick = performance.now();

    const step = (now: number) => {
      if (stopped || !isPlayingRef.current) return;
      const dt = Math.min(0.08, Math.max(0.001, (now - lastTick) / 1000));
      lastTick = now;

      const drawStart = performance.now();
      let wrappedLoop = false;
      if (!isPreparingRef.current && engineRef.current?.available) {
        let nextT = currentTimeRef.current + dt;
        const dur = totalDurationRef.current;
        if (nextT >= dur) {
          nextT = 0;
          wrappedLoop = true;
        }
        currentTimeRef.current = nextT;
        syncScrubberDom(nextT);
        renderFrameDirect(nextT, true, wrappedLoop);
      }
      const drawElapsed = performance.now() - drawStart;

      if (isSoftwareGl && drawElapsed > 28) {
        timerId = window.setTimeout(() => {
          if (!stopped) rafId = requestAnimationFrame(step);
        }, 12);
      } else {
        rafId = requestAnimationFrame(step);
      }
    };

    rafId = requestAnimationFrame(step);

    return () => {
      stopped = true;
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [isPlaying, isSoftwareGl, renderFrameDirect, syncScrubberDom]);

  // Sync optional audio playback with 3D preview transport
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = isMuted;
    if (!audioUrl || isPreparing) {
      audio.pause();
      return;
    }
    if (isPlaying) {
      if (Math.abs(audio.currentTime - currentTimeRef.current) > 0.35) {
        audio.currentTime =
          currentTimeRef.current % Math.max(1, audio.duration || totalDuration);
      }
      void audio.play().catch(() => {});
    } else {
      audio.pause();
    }
  }, [audioUrl, isPlaying, isMuted, isPreparing, totalDuration]);

  const handleTogglePlay = () => {
    setIsPlaying((prev) => !prev);
  };

  const handleReplay = () => {
    currentTimeRef.current = 0;
    syncScrubberDom(0);
    if (audioRef.current) {
      audioRef.current.currentTime = 0;
    }
    if (!isPreparingRef.current) {
      renderFrameDirect(0, true, true);
    }
    setIsPlaying(true);
  };

  const handleSeek = (nextTime: number) => {
    const clamped = Math.max(0, Math.min(totalDuration, nextTime));
    currentTimeRef.current = clamped;
    syncScrubberDom(clamped);
    if (
      audioRef.current &&
      Number.isFinite(audioRef.current.duration) &&
      audioRef.current.duration > 0
    ) {
      audioRef.current.currentTime = clamped % audioRef.current.duration;
    }
    if (!isPreparingRef.current) {
      renderFrameDirect(clamped, isPlayingRef.current, true);
    }
  };

  const handleToggleSafeArea = () => {
    const next = !safeAreaEnabled;
    if (onUpdateConfig) {
      onUpdateConfig({ safeAreaEnabled: next });
    } else {
      setLocalSafeArea(next);
    }
  };

  // Compute proportional container styling for ANY custom aspect ratio & zoom mode
  const stageFrameStyle = useMemo<React.CSSProperties>(() => {
    const aspect = outputDims.width / Math.max(1, outputDims.height);
    if (zoomMode === 'fit') {
      // Fit proportionally inside max 880x500 stage bounds without ever cropping or overflowing
      const maxBoxW = 860;
      const maxBoxH = aspect < 0.85 ? 490 : aspect <= 1.2 ? 450 : 480;
      let fitW = maxBoxW;
      let fitH = fitW / aspect;
      if (fitH > maxBoxH) {
        fitH = maxBoxH;
        fitW = fitH * aspect;
      }
      return {
        width: `${Math.round(fitW)}px`,
        height: `${Math.round(fitH)}px`,
        maxWidth: '100%',
        aspectRatio: `${outputDims.width} / ${outputDims.height}`,
        ...(checkerPreview ? CHECKERBOARD_STYLE : {}),
      };
    }

    const scaledW = Math.max(140, Math.round(outputDims.width * zoomMode));
    const scaledH = Math.max(120, Math.round(outputDims.height * zoomMode));
    return {
      width: `${scaledW}px`,
      height: `${scaledH}px`,
      flexShrink: 0,
      ...(checkerPreview ? CHECKERBOARD_STYLE : {}),
    };
  }, [outputDims.width, outputDims.height, zoomMode, checkerPreview]);

  const marginPct = Math.max(2, Math.min(15, config.safeAreaMarginPct ?? 6));
  const zoneInfo = resolveOverlayZoneBias(config.overlayZoneMode || 'full');

  return (
    <div className="flex flex-col gap-3">
      {audioUrl && (
        <audio ref={audioRef} src={audioUrl} loop preload="auto" className="hidden" />
      )}

      {/* Stage Inspection Header Bar */}
      <div className="rounded-xl bg-[#12141A] border border-white/[0.08] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <span className="font-mono-tabular font-bold text-[#F5F5F7]">
            {outputDims.width} × {outputDims.height} px
          </span>
          <span className="text-[#9CA3AF]">·</span>
          <span className="font-mono-tabular text-[#D4A359] font-semibold">
            {ratioInfo.simplifiedText}
          </span>
          <span className="text-[#9CA3AF] hidden sm:inline">
            · {ratioInfo.layoutGroupLabel}
          </span>
          {config.backgroundMode === 'transparent' && (
            <span className="text-[11px] font-medium text-emerald-300">
              · Nền Alpha trong suốt
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Fit / Zoom Controls */}
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08]">
            {(
              [
                { id: 'fit', label: 'Fit' },
                { id: 0.5, label: '50%' },
                { id: 0.75, label: '75%' },
                { id: 1, label: '100%' },
              ] as Array<{ id: PreviewZoomMode; label: string }>
            ).map((z) => (
              <button
                key={String(z.id)}
                type="button"
                onClick={() => setZoomMode(z.id)}
                className={`px-2 py-0.5 rounded text-[11px] font-mono-tabular font-medium cursor-pointer transition-colors ${
                  zoomMode === z.id
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {z.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleToggleSafeArea}
            title="Bật/tắt khung Safe Area & vùng Overlay (không xuất vào video)"
            className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              safeAreaEnabled
                ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#FDE09E]'
                : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Maximize2 className="w-3 h-3" />
            <span>Safe Area</span>
          </button>

          <button
            type="button"
            onClick={() => setCheckerPreview((v) => !v)}
            title="Bật/tắt nền caro kiểm tra kênh trong suốt"
            className={`h-7 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
              checkerPreview
                ? 'bg-emerald-500/18 border-emerald-400/60 text-emerald-200'
                : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Grid className="w-3 h-3" />
            <span>Caro Alpha</span>
          </button>
        </div>
      </div>

      {/* Viewport Stage */}
      <div
        className={`w-full rounded-2xl bg-[#07080B] border border-white/[0.08] p-3 sm:p-4 flex items-center justify-center min-h-[280px] sm:min-h-[400px] ${
          zoomMode === 'fit' ? 'overflow-hidden' : 'overflow-auto max-h-[540px]'
        }`}
      >
        <div
          style={stageFrameStyle}
          className={`relative overflow-hidden rounded-xl border border-white/[0.12] shadow-2xl ${
            checkerPreview ? '' : 'bg-[#050609]'
          }`}
        >
          <div
            ref={stageHostRef}
            onClick={handleTogglePlay}
            className="w-full h-full cursor-pointer"
          />

          {/* Non-exported Safe Area & Overlay Zone SVG Guide */}
          {(safeAreaEnabled || config.overlayZoneMode !== 'full') && (
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 w-full h-full"
              viewBox="0 0 1000 1000"
              preserveAspectRatio="none"
            >
              {/* Reserved empty zone shading for overlay composition */}
              {config.overlayZoneMode === 'left_focus' && (
                <rect
                  x="540"
                  y="0"
                  width="460"
                  height="1000"
                  fill="rgba(212, 163, 89, 0.08)"
                  stroke="rgba(212, 163, 89, 0.45)"
                  strokeWidth="2"
                  strokeDasharray="10 8"
                />
              )}
              {config.overlayZoneMode === 'right_focus' && (
                <rect
                  x="0"
                  y="0"
                  width="460"
                  height="1000"
                  fill="rgba(212, 163, 89, 0.08)"
                  stroke="rgba(212, 163, 89, 0.45)"
                  strokeWidth="2"
                  strokeDasharray="10 8"
                />
              )}
              {config.overlayZoneMode === 'top_band' && (
                <rect
                  x="0"
                  y="560"
                  width="1000"
                  height="440"
                  fill="rgba(212, 163, 89, 0.08)"
                  stroke="rgba(212, 163, 89, 0.45)"
                  strokeWidth="2"
                  strokeDasharray="10 8"
                />
              )}
              {config.overlayZoneMode === 'bottom_band' && (
                <rect
                  x="0"
                  y="0"
                  width="1000"
                  height="440"
                  fill="rgba(212, 163, 89, 0.08)"
                  stroke="rgba(212, 163, 89, 0.45)"
                  strokeWidth="2"
                  strokeDasharray="10 8"
                />
              )}

              {/* Outer Safe Area Margin Frame */}
              {safeAreaEnabled && (
                <>
                  <rect
                    x={marginPct * 10}
                    y={marginPct * 10}
                    width={1000 - marginPct * 20}
                    height={1000 - marginPct * 20}
                    fill="none"
                    stroke="rgba(245, 224, 158, 0.72)"
                    strokeWidth="2"
                    strokeDasharray="14 8"
                    vectorEffect="non-scaling-stroke"
                  />
                  {/* Center hairline cross */}
                  <line
                    x1="488"
                    y1="500"
                    x2="512"
                    y2="500"
                    stroke="rgba(255,255,255,0.4)"
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                  <line
                    x1="500"
                    y1="488"
                    x2="500"
                    y2="512"
                    stroke="rgba(255,255,255,0.4)"
                    strokeWidth="1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                </>
              )}
            </svg>
          )}

          {/* Non-exported Safe Margin Label Badge */}
          {safeAreaEnabled && (
            <div className="pointer-events-none absolute top-2 left-2 px-2 py-0.5 rounded bg-black/70 border border-[#D4A359]/45 text-[10px] font-mono-tabular text-[#FDE09E]">
              SAFE AREA {marginPct}%{config.overlayZoneMode !== 'full' ? ` · ${zoneInfo.label}` : ''} (Preview Only)
            </div>
          )}

          {isPreparing && (
            <div className="absolute inset-0 bg-[#07080C]/85 flex flex-col items-center justify-center gap-2 text-xs text-[#E5E7EB]">
              <Loader2 className="w-6 h-6 text-[#D4A359] animate-spin" />
              <span>Đang dựng bố cục thích ứng {outputDims.width}×{outputDims.height}...</span>
            </div>
          )}

          {errorMsg && (
            <div className="absolute inset-0 bg-[#0B0C0E]/92 p-6 flex flex-col items-center justify-center gap-2 text-center">
              <AlertTriangle className="w-7 h-7 text-amber-400" />
              <p className="text-xs sm:text-sm text-amber-200 max-w-sm">{errorMsg}</p>
            </div>
          )}
        </div>
      </div>

      {/* Real-time Safe Area / Overlay Boundary Warnings */}
      {safeWarnings.length > 0 && (
        <div className="space-y-1.5">
          {safeWarnings.map((w) => (
            <div
              key={w.id}
              className={`rounded-xl px-3 py-2 border text-[11.5px] flex items-start gap-2 ${
                w.severity === 'warning'
                  ? 'bg-amber-500/10 border-amber-500/35 text-amber-200'
                  : 'bg-[#141720] border-white/[0.1] text-[#D1D5DB]'
              }`}
            >
              <ShieldAlert
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  w.severity === 'warning' ? 'text-amber-400' : 'text-[#D4A359]'
                }`}
              />
              <span>{w.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* Transport & Timeline Scrubber Bar */}
      <div className="rounded-xl bg-[#14161B] border border-white/[0.08] px-3.5 py-2.5 flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={isPreparing}
            aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
            className="w-9 h-9 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 text-[#0B0C0E] flex items-center justify-center transition-colors cursor-pointer"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={handleReplay}
            disabled={isPreparing}
            title="Xem lại từ đầu"
            aria-label="Xem lại từ đầu"
            className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[#D1D5DB] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-w-[160px] flex items-center gap-3">
          <input
            ref={rangeInputRef}
            type="range"
            min={0}
            max={totalDuration}
            step={0.033}
            defaultValue={0}
            onChange={(e) => handleSeek(parseFloat(e.target.value))}
            aria-label="Tua thời gian trình chiếu 3D"
            className="w-full accent-[#D4A359] cursor-pointer"
          />
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <span className="text-xs font-mono-tabular text-[#E5E7EB]">
            <span ref={timeTextRef}>{formatSeconds(0)}</span>{' '}
            <span className="text-[#6B7280]">/</span>{' '}
            <span className="text-[#D4A359]">{formatSeconds(totalDuration)}</span>
          </span>

          {audioUrl && (
            <button
              type="button"
              onClick={() => setIsMuted((m) => !m)}
              title={audioName || 'Nhạc nền'}
              className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
            >
              {isMuted ? (
                <VolumeX className="w-3.5 h-3.5 text-[#9CA3AF]" />
              ) : (
                <Volume2 className="w-3.5 h-3.5 text-[#D4A359]" />
              )}
              <span className="hidden sm:inline max-w-[90px] truncate">
                {audioName || 'Nhạc nền'}
              </span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
