import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Pause, Play, Sparkles } from 'lucide-react';
import {
  CinematicScriptTemplate,
  ScriptCameraMovement,
  ScriptScene,
  ScriptSceneTransition,
} from '../types/scriptLibrary';
import { AspectRatio } from '../types/studio';
import { VideoTemplateDefinition } from '../types/template';

const SCENE_BG_PALETTES = [
  ['#141821', '#212838'],
  ['#181A22', '#262133'],
  ['#131A20', '#1D2D35'],
  ['#1B1816', '#2E251B'],
  ['#151923', '#232B3D'],
  ['#191720', '#2B2230'],
];

function getAspectRatioDims(ratio: AspectRatio): { w: number; h: number } {
  switch (ratio) {
    case '9:16':
      return { w: 9, h: 16 };
    case '4:5':
      return { w: 4, h: 5 };
    case '1:1':
      return { w: 1, h: 1 };
    case '16:9':
    default:
      return { w: 16, h: 9 };
  }
}

function getFrameAspectBoxStyle(
  ratio: AspectRatio
): { aspectRatio: string; maxWidthClass: string } {
  switch (ratio) {
    case '9:16':
      return { aspectRatio: '9 / 16', maxWidthClass: 'h-full max-w-[118px]' };
    case '4:5':
      return { aspectRatio: '4 / 5', maxWidthClass: 'h-full max-w-[162px]' };
    case '1:1':
      return { aspectRatio: '1 / 1', maxWidthClass: 'h-full max-w-[198px]' };
    case '16:9':
    default:
      return { aspectRatio: '16 / 9', maxWidthClass: 'w-full max-w-[340px]' };
  }
}

function getMotionTransform(
  movement: ScriptCameraMovement,
  progress: number,
  sceneIdx: number
): string {
  const eased = 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, progress)));
  if (movement.includes('Push In')) {
    const s = 1 + eased * 0.09;
    return `scale(${s.toFixed(3)})`;
  }
  if (movement.includes('Pull Out')) {
    const s = 1.09 - eased * 0.08;
    return `scale(${s.toFixed(3)})`;
  }
  if (movement.includes('Pan')) {
    const dir = sceneIdx % 2 === 0 ? 1 : -1;
    const tx = (-2.2 + eased * 4.4) * dir;
    return `scale(1.06) translateX(${tx.toFixed(2)}%)`;
  }
  if (movement.includes('Tilt')) {
    const dir = sceneIdx % 2 === 0 ? 1 : -1;
    const ty = (2.0 - eased * 4.0) * dir;
    return `scale(1.06) translateY(${ty.toFixed(2)}%)`;
  }
  if (movement.includes('Tracking')) {
    const tx = -2 + eased * 4;
    const s = 1.03 + eased * 0.04;
    return `scale(${s.toFixed(3)}) translateX(${tx.toFixed(2)}%)`;
  }
  if (movement.includes('Slow Motion')) {
    const s = 1.01 + eased * 0.05;
    return `scale(${s.toFixed(3)})`;
  }
  if (movement.includes('Handheld')) {
    const sway = Math.sin(progress * Math.PI * 3) * 0.9;
    return `scale(1.04) translate(${sway.toFixed(2)}%, ${(sway * 0.6).toFixed(2)}%)`;
  }
  return `scale(${(1 + eased * 0.025).toFixed(3)})`;
}

function getTransitionVisualOverlay(transition: ScriptSceneTransition, progress: number): {
  opacity: number;
  translateX: number;
} {
  if (progress > 0.16) return { opacity: 1, translateX: 0 };
  const t = progress / 0.16;
  switch (transition) {
    case 'Fade':
    case 'Dissolve':
      return { opacity: 0.35 + t * 0.65, translateX: 0 };
    case 'Wipe':
    case 'Slide':
      return { opacity: 0.75 + t * 0.25, translateX: (1 - t) * 14 };
    case 'Cut':
    default:
      return { opacity: 1, translateX: 0 };
  }
}

interface QuickAutoScriptLivePreviewProps {
  script: CinematicScriptTemplate;
  cleanCardMode?: boolean;
}

export const QuickAutoScriptLivePreview: React.FC<QuickAutoScriptLivePreviewProps> = ({
  script,
  cleanCardMode = false,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isInView, setIsInView] = useState(true);
  const [manualPaused, setManualPaused] = useState(false);
  const [activeSceneIdx, setActiveSceneIdx] = useState(0);
  const [sceneProgress, setSceneProgress] = useState(0);

  const scenes: ScriptScene[] = script.scenes;
  const totalScenes = Math.max(1, scenes.length);
  const currentScene = scenes[activeSceneIdx % totalScenes] || scenes[0];

  // Observe card visibility so offscreen cards consume 0 timers/CPU
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsInView(entry.isIntersecting);
        }
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Reset to scene 0 when script changes
  useEffect(() => {
    setActiveSceneIdx(0);
    setSceneProgress(0);
  }, [script.id]);

  // Lightweight compressed-tempo storyboard stepper (~1.9s-2.8s per scene)
  useEffect(() => {
    if (!isInView || manualPaused || totalScenes === 0) return;

    const previewStepMs = Math.max(
      1700,
      Math.min(2800, Math.round((currentScene?.duration || 4) * 420))
    );
    const tickMs = 90;
    let elapsed = 0;

    const timer = window.setInterval(() => {
      elapsed += tickMs;
      const pct = Math.min(1, elapsed / previewStepMs);
      if (pct >= 1) {
        elapsed = 0;
        setSceneProgress(0);
        setActiveSceneIdx((prev) => (prev + 1) % totalScenes);
      } else {
        setSceneProgress(pct);
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [isInView, manualPaused, activeSceneIdx, totalScenes, currentScene?.duration]);

  const elapsedScriptSec = useMemo(() => {
    let acc = 0;
    for (let i = 0; i < activeSceneIdx; i += 1) {
      acc += scenes[i]?.duration || 0;
    }
    return acc + (currentScene?.duration || 0) * sceneProgress;
  }, [scenes, activeSceneIdx, currentScene?.duration, sceneProgress]);

  const accent = script.accentColor || '#D4A359';
  const frameStyle = getFrameAspectBoxStyle(script.aspectRatio);
  const ratioDims = getAspectRatioDims(script.aspectRatio);
  const palette = SCENE_BG_PALETTES[activeSceneIdx % SCENE_BG_PALETTES.length];
  const isCompactPortrait = script.aspectRatio === '9:16' || script.aspectRatio === '4:5';
  const motionTransform = currentScene
    ? getMotionTransform(currentScene.cameraMovement, sceneProgress, activeSceneIdx)
    : 'scale(1)';
  const transEffect = currentScene
    ? getTransitionVisualOverlay(currentScene.transition, sceneProgress)
    : { opacity: 1, translateX: 0 };

  if (!currentScene) return null;

  return (
    <div
      ref={containerRef}
      className={`relative bg-[#090B0F] flex flex-col justify-between select-none overflow-hidden ${
        cleanCardMode
          ? 'flex-1 min-h-0 p-1.5 sm:p-2'
          : 'h-[220px] sm:h-[232px] border-y border-white/8 p-2.5'
      }`}
    >
      {/* Subtle ambient glow matching script accent */}
      <div
        className="pointer-events-none absolute inset-0 opacity-25"
        style={{
          background: `radial-gradient(circle at 50% 42%, ${accent}38 0%, transparent 68%)`,
        }}
      />

      {/* Top HUD inside preview box (hidden in cleanCardMode to maximize video area) */}
      {!cleanCardMode && (
        <div className="relative z-10 flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="inline-block w-1.5 h-1.5 rounded-full shrink-0"
              style={{
                backgroundColor: manualPaused ? '#9CA3AF' : accent,
              }}
            />
            <span className="text-[#E5E7EB] font-semibold truncate">
              Cảnh {currentScene.sceneNumber}/{totalScenes}
            </span>
            <span className="text-[#9CA3AF] truncate hidden sm:inline">
              · {currentScene.transition}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[#9CA3AF]">
              {elapsedScriptSec.toFixed(0)}s / {script.totalDuration}s
            </span>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setManualPaused((p) => !p);
              }}
              title={manualPaused ? 'Tiếp tục xem trước' : 'Tạm dừng xem trước'}
              aria-label={manualPaused ? 'Tiếp tục xem trước' : 'Tạm dừng xem trước'}
              className="w-6 h-6 rounded-md bg-white/8 hover:bg-white/15 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              {manualPaused ? (
                <Play className="w-2.5 h-2.5 fill-current" />
              ) : (
                <Pause className="w-2.5 h-2.5" />
              )}
            </button>
          </div>
        </div>
      )}

      {/* Centered Aspect-Ratio Viewport Stage */}
      <div
        className={`relative z-10 flex-1 min-h-0 w-full flex items-center justify-center ${
          cleanCardMode ? 'py-0.5' : 'py-1.5'
        }`}
        style={cleanCardMode ? { containerType: 'size' } : undefined}
      >
        <div
          className={`relative rounded-lg sm:rounded-xl overflow-hidden border shadow-[0_8px_24px_rgba(0,0,0,0.65)] bg-[#0E1117] flex flex-col justify-between ${
            cleanCardMode ? '' : frameStyle.maxWidthClass
          }`}
          style={
            cleanCardMode
              ? {
                  width: `min(100cqw, calc(100cqh * ${ratioDims.w} / ${ratioDims.h}))`,
                  height: `min(100cqh, calc(100cqw * ${ratioDims.h} / ${ratioDims.w}))`,
                  borderColor: `${accent}70`,
                }
              : {
                  aspectRatio: frameStyle.aspectRatio,
                  borderColor: `${accent}70`,
                }
          }
        >
          {/* Animated simulated camera backdrop */}
          <div
            className="absolute inset-0 transition-transform duration-100 ease-linear will-change-transform"
            style={{
              background: `linear-gradient(135deg, ${palette[0]} 0%, ${palette[1]} 100%)`,
              transform: motionTransform,
              opacity: transEffect.opacity,
            }}
          >
            {/* Subtle cinema composition grid + vignette */}
            <div
              className="absolute inset-0 opacity-20"
              style={{
                backgroundImage:
                  'linear-gradient(to right, rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.18) 1px, transparent 1px)',
                backgroundSize: '33.33% 33.33%',
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                background: `radial-gradient(circle at 50% 45%, ${accent}22 0%, rgba(0,0,0,0.45) 85%)`,
                transform: `translateX(${transEffect.translateX}%)`,
              }}
            />
          </div>

          {/* Top frame corner: Ratio + Brand watermark indicator */}
          <div className="relative z-10 flex items-center justify-between px-1.5 sm:px-2 pt-1 sm:pt-1.5 gap-1">
            <span
              className="px-1 sm:px-1.5 py-0.5 rounded bg-black/55 text-[7.5px] sm:text-[8.5px] font-mono-tabular font-bold tracking-wider"
              style={{ color: accent }}
            >
              {script.aspectRatio}
            </span>
            <span className="px-1 sm:px-1.5 py-0.5 rounded bg-white/10 border border-white/15 text-[7px] sm:text-[8px] font-mono-tabular text-white/80">
              LOGO
            </span>
          </div>

          {/* Center-to-bottom simulated shot & on-screen text */}
          <div className="relative z-10 px-1.5 sm:px-2 pb-1.5 sm:pb-2 space-y-1 text-center">
            <div
              className={`items-center gap-1 px-1.5 py-0.5 rounded bg-black/45 border border-white/10 text-[7.5px] sm:text-[8.5px] font-mono-tabular text-[#D1D5DB] max-w-full truncate ${
                cleanCardMode && script.aspectRatio === '16:9'
                  ? 'hidden sm:inline-flex'
                  : 'inline-flex'
              }`}
            >
              <span>{currentScene.shotSize.split('(')[0].trim()}</span>
              <span aria-hidden="true">·</span>
              <span>{currentScene.duration}s</span>
            </div>

            {currentScene.onScreenText ? (
              <div
                className={`mx-auto px-1.5 sm:px-2 py-0.5 sm:py-1 rounded bg-black/75 border border-white/12 font-bold text-[#F5F5F7] leading-tight shadow ${
                  isCompactPortrait
                    ? 'text-[8.5px] sm:text-[9.5px] line-clamp-2'
                    : 'text-[8.5px] sm:text-[10.5px] line-clamp-1 sm:line-clamp-2'
                }`}
              >
                {currentScene.onScreenText}
              </div>
            ) : (
              <div
                className={`mx-auto px-1.5 sm:px-2 py-0.5 rounded bg-black/45 text-[#E5E7EB]/90 leading-snug ${
                  isCompactPortrait
                    ? 'text-[8px] sm:text-[8.5px] line-clamp-2'
                    : 'text-[8px] sm:text-[9.5px] line-clamp-1 sm:line-clamp-2'
                }`}
              >
                {currentScene.visualContent}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Segmented Scene Progress Bar */}
      <div className={`relative z-10 ${cleanCardMode ? 'pt-1.5' : 'space-y-1'}`}>
        <div className="flex items-center gap-1">
          {scenes.map((sc, idx) => {
            const isPast = idx < activeSceneIdx;
            const isActive = idx === activeSceneIdx;
            const flexGrow = Math.max(1, sc.duration);
            return cleanCardMode ? (
              <div
                key={sc.sceneNumber}
                style={{ flexGrow }}
                className="h-1 rounded-full bg-white/12 overflow-hidden relative"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    backgroundColor: accent,
                    width: isPast ? '100%' : isActive ? `${Math.round(sceneProgress * 100)}%` : '0%',
                    opacity: isPast ? 0.6 : 1,
                  }}
                />
              </div>
            ) : (
              <button
                key={sc.sceneNumber}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setActiveSceneIdx(idx);
                  setSceneProgress(0);
                }}
                title={`Cảnh ${sc.sceneNumber}: ${sc.visualContent}`}
                style={{ flexGrow }}
                className="h-1.5 rounded-full bg-white/12 overflow-hidden cursor-pointer relative group"
              >
                <div
                  className="h-full rounded-full transition-[width] duration-75"
                  style={{
                    backgroundColor: accent,
                    width: isPast ? '100%' : isActive ? `${Math.round(sceneProgress * 100)}%` : '0%',
                    opacity: isPast ? 0.6 : 1,
                  }}
                />
              </button>
            );
          })}
        </div>
        {!cleanCardMode && (
          <div className="text-[10px] text-[#9CA3AF] truncate">
            {currentScene.cameraMovement.split('(')[0].trim()} · {currentScene.visualContent}
          </div>
        )}
      </div>
    </div>
  );
};

interface QuickAutoCustomTemplateLivePreviewProps {
  template: VideoTemplateDefinition;
  onOpenFullPreview?: () => void;
  hideFullPreviewButton?: boolean;
}

export const QuickAutoCustomTemplateLivePreview: React.FC<
  QuickAutoCustomTemplateLivePreviewProps
> = ({ template, onOpenFullPreview, hideFullPreviewButton = false }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isInView, setIsInView] = useState(true);
  const [stepIdx, setStepIdx] = useState(0);
  const [stepProgress, setStepProgress] = useState(0);

  const previewSteps = useMemo(() => {
    const timelineItems = template.components
      .filter(
        (c) =>
          c.kind === 'intro' ||
          c.kind === 'video_slot' ||
          c.kind === 'image_slot' ||
          c.kind === 'outro'
      )
      .sort((a, b) => a.startTime - b.startTime);

    const textItems = template.components.filter((c) => c.kind === 'text');

    if (timelineItems.length === 0) {
      return [
        {
          id: 'default',
          label: template.name,
          duration: Math.max(3, template.totalDuration || 5),
          textOverlay: textItems[0]?.textConfig?.text,
          kind: 'video_slot',
        },
      ];
    }

    return timelineItems.map((item) => {
      const overlappingText = textItems.find(
        (t) =>
          t.startTime < item.startTime + item.duration &&
          t.startTime + t.duration > item.startTime
      );
      return {
        id: item.id,
        label: item.name,
        duration: Math.max(1.2, item.duration),
        textOverlay: overlappingText?.textConfig?.text,
        kind: item.kind,
      };
    });
  }, [template]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setIsInView(entry.isIntersecting);
      },
      { threshold: 0.15 }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    setStepIdx(0);
    setStepProgress(0);
  }, [template.id]);

  useEffect(() => {
    if (!isInView || previewSteps.length === 0) return;
    const stepMs = 1900;
    const tickMs = 95;
    let elapsed = 0;

    const timer = window.setInterval(() => {
      elapsed += tickMs;
      const pct = Math.min(1, elapsed / stepMs);
      if (pct >= 1) {
        elapsed = 0;
        setStepProgress(0);
        setStepIdx((prev) => (prev + 1) % previewSteps.length);
      } else {
        setStepProgress(pct);
      }
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [isInView, stepIdx, previewSteps.length]);

  const activeStep = previewSteps[stepIdx % previewSteps.length];
  const frameStyle = getFrameAspectBoxStyle(template.aspectRatio);
  const ratioDims = getAspectRatioDims(template.aspectRatio);

  return (
    <div
      ref={containerRef}
      className={`relative bg-[#090B0F] flex flex-col justify-between select-none overflow-hidden group ${
        hideFullPreviewButton
          ? 'flex-1 min-h-0 p-1.5 sm:p-2'
          : 'h-[220px] border-y border-white/8 p-2.5'
      }`}
    >
      {!hideFullPreviewButton && (
        <div className="relative z-10 flex items-center justify-between gap-2 text-[10px] font-mono-tabular">
          <span className="text-[#D4A359] font-semibold flex items-center gap-1 truncate">
            <Sparkles className="w-3 h-3 shrink-0" />
            <span className="truncate">
              Đoạn {stepIdx + 1}/{previewSteps.length} · {activeStep?.label}
            </span>
          </span>
          {onOpenFullPreview && (
            <button
              type="button"
              onClick={onOpenFullPreview}
              className="px-2 py-0.5 rounded bg-white/8 hover:bg-[#D4A359] hover:text-[#0B0C0E] border border-white/12 text-[10px] font-semibold text-[#F5F5F7] flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
            >
              <Play className="w-2.5 h-2.5 fill-current" />
              <span>Xem đầy đủ</span>
            </button>
          )}
        </div>
      )}

      <div
        className={`relative z-10 flex-1 min-h-0 w-full flex items-center justify-center ${
          hideFullPreviewButton ? 'py-0.5' : 'py-1.5'
        }`}
        style={hideFullPreviewButton ? { containerType: 'size' } : undefined}
      >
        <div
          className={`relative rounded-lg sm:rounded-xl overflow-hidden border border-[#D4A359]/45 bg-[#12151C] flex flex-col justify-end ${
            hideFullPreviewButton ? '' : frameStyle.maxWidthClass
          }`}
          style={
            hideFullPreviewButton
              ? {
                  width: `min(100cqw, calc(100cqh * ${ratioDims.w} / ${ratioDims.h}))`,
                  height: `min(100cqh, calc(100cqw * ${ratioDims.h} / ${ratioDims.w}))`,
                }
              : { aspectRatio: frameStyle.aspectRatio }
          }
        >
          {template.thumbnailDataUrl ? (
            <img
              src={template.thumbnailDataUrl}
              alt={template.name}
              className="absolute inset-0 w-full h-full object-cover opacity-80 transition-transform duration-150 ease-linear"
              style={{
                transform: `scale(${(1 + stepProgress * 0.06).toFixed(3)})`,
              }}
            />
          ) : (
            <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-[#151821] to-[#212533]">
              <Film className="w-7 h-7 text-[#D4A359]/60" />
            </div>
          )}

          <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />

          <div className="relative z-10 p-1.5 sm:p-2 space-y-0.5 sm:space-y-1 text-center">
            {activeStep?.textOverlay && (
              <div className="px-1.5 sm:px-2 py-0.5 rounded bg-black/75 border border-white/12 text-[8.5px] sm:text-[9.5px] font-bold text-[#F5F5F7] line-clamp-1 sm:line-clamp-2">
                {activeStep.textOverlay}
              </div>
            )}
            <div className="text-[8px] sm:text-[9px] font-mono-tabular text-[#D4A359]">
              {activeStep?.kind === 'intro'
                ? 'INTRO'
                : activeStep?.kind === 'outro'
                ? 'OUTRO'
                : `${activeStep?.duration.toFixed(1)}s`}
            </div>
          </div>
        </div>
      </div>

      <div className="relative z-10 flex items-center gap-1">
        {previewSteps.map((st, idx) =>
          hideFullPreviewButton ? (
            <div
              key={st.id}
              style={{ flexGrow: Math.max(1, st.duration) }}
              className="h-1.5 rounded-full bg-white/12 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-[#D4A359] transition-[width] duration-75"
                style={{
                  width:
                    idx < stepIdx
                      ? '100%'
                      : idx === stepIdx
                      ? `${Math.round(stepProgress * 100)}%`
                      : '0%',
                  opacity: idx < stepIdx ? 0.55 : 1,
                }}
              />
            </div>
          ) : (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                setStepIdx(idx);
                setStepProgress(0);
              }}
              style={{ flexGrow: Math.max(1, st.duration) }}
              className="h-1.5 rounded-full bg-white/12 overflow-hidden cursor-pointer"
            >
              <div
                className="h-full rounded-full bg-[#D4A359] transition-[width] duration-75"
                style={{
                  width:
                    idx < stepIdx
                      ? '100%'
                      : idx === stepIdx
                      ? `${Math.round(stepProgress * 100)}%`
                      : '0%',
                  opacity: idx < stepIdx ? 0.55 : 1,
                }}
              />
            </button>
          )
        )}
      </div>
    </div>
  );
};
