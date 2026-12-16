import React, { useEffect, useMemo, useState } from 'react';
import { TitleAnimationConfig, TitleMaskMode } from '../../types/studio';
import {
  evaluateTitleAnimation,
  segmentGraphemes,
  sliceByGraphemes,
} from '../../utils/titleAnimationEngine';

type ClockListener = (sec: number) => void;

const clockListeners = new Set<ClockListener>();
let clockRafId: number | null = null;
let clockStartMs = 0;
let lastEmitMs = 0;

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function tickClock(nowMs: number) {
  if (clockListeners.size === 0) {
    clockRafId = null;
    return;
  }
  if (nowMs - lastEmitMs >= 32) {
    lastEmitMs = nowMs;
    const elapsedSec = (nowMs - clockStartMs) / 1000;
    for (const listener of clockListeners) {
      try {
        listener(elapsedSec);
      } catch {
        // ignore listener error
      }
    }
  }
  clockRafId = window.requestAnimationFrame(tickClock);
}

function subscribePreviewClock(listener: ClockListener): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }
  clockListeners.add(listener);
  if (clockRafId === null) {
    clockStartMs = performance.now();
    lastEmitMs = 0;
    clockRafId = window.requestAnimationFrame(tickClock);
  }
  return () => {
    clockListeners.delete(listener);
    if (clockListeners.size === 0 && clockRafId !== null) {
      window.cancelAnimationFrame(clockRafId);
      clockRafId = null;
    }
  };
}

export function getAnimationPreviewDuration(config?: TitleAnimationConfig): number {
  if (!config || config.preset === 'none') return 2.4;
  const raw =
    (config.startOffsetSec ?? 0) +
    (config.entranceDuration ?? 0.7) +
    (config.holdDuration ?? 1.6) +
    (config.exitDuration ?? 0.45);
  return Math.max(1.6, Math.min(5.5, raw));
}

function buildCssClipPath(
  maskMode: TitleMaskMode | undefined,
  fraction: number | undefined
): string | undefined {
  if (fraction === undefined || fraction >= 0.999) return undefined;
  const f = Math.max(0, Math.min(1, fraction));
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  switch (maskMode) {
    case 'wipe_left':
      return `inset(0 0 0 ${pct(1 - f)})`;
    case 'inset_up':
      return `inset(${pct(1 - f)} 0 0 0)`;
    case 'inset_down':
      return `inset(0 0 ${pct(1 - f)} 0)`;
    case 'split_h': {
      const side = (1 - f) / 2;
      return `inset(0 ${pct(side)} 0 ${pct(side)})`;
    }
    case 'split_v': {
      const side = (1 - f) / 2;
      return `inset(${pct(side)} 0 ${pct(side)} 0)`;
    }
    case 'diagonal': {
      const top = Math.min(130, f * 124);
      const bot = Math.max(0, top - 24);
      return `polygon(0% 0%, ${top.toFixed(1)}% 0%, ${bot.toFixed(1)}% 100%, 0% 100%)`;
    }
    case 'iris':
      return `circle(${(f * 75).toFixed(1)}% at 50% 50%)`;
    case 'wipe_right':
    default:
      return `inset(0 ${pct(1 - f)} 0 0)`;
  }
}

export interface LiveTitleEffectPreviewProps {
  config?: TitleAnimationConfig;
  previewText?: string;
  size?: 'tile' | 'stage';
  backdrop?: 'dark' | 'wood' | 'light';
  overrideTimeSec?: number;
  paused?: boolean;
  isSelected?: boolean;
  className?: string;
}

export const LiveTitleEffectPreview: React.FC<LiveTitleEffectPreviewProps> = ({
  config,
  previewText = 'TIÊU ĐỀ MẪU',
  size = 'tile',
  backdrop = 'dark',
  overrideTimeSec,
  paused = false,
  isSelected = false,
  className = '',
}) => {
  const [clockSec, setClockSec] = useState<number>(0);
  const reducedMotion = prefersReducedMotion();

  const cycleDur = useMemo(() => {
    const base = getAnimationPreviewDuration(config);
    return size === 'tile' ? Math.min(2.75, base) : base;
  }, [config, size]);

  useEffect(() => {
    if (overrideTimeSec !== undefined || paused || reducedMotion) {
      return;
    }
    return subscribePreviewClock((sec) => {
      setClockSec(sec);
    });
  }, [overrideTimeSec, paused, reducedMotion]);

  const localTimeSec = useMemo(() => {
    if (overrideTimeSec !== undefined) {
      return Math.max(0, Math.min(cycleDur, overrideTimeSec));
    }
    if (reducedMotion) {
      return cycleDur * 0.48;
    }
    const loopSpan = cycleDur + 0.25;
    const mod = clockSec % loopSpan;
    return Math.min(cycleDur, mod);
  }, [overrideTimeSec, reducedMotion, clockSec, cycleDur]);

  const anim = useMemo(
    () => evaluateTitleAnimation(config, localTimeSec, cycleDur),
    [config, localTimeSec, cycleDur]
  );

  const normalizedSample = useMemo(() => {
    const raw = (previewText || '').trim() || 'TIÊU ĐỀ MẪU';
    if (size === 'tile') {
      const graphemes = segmentGraphemes(raw);
      return graphemes.length > 18 ? `${graphemes.slice(0, 17).join('')}…` : raw;
    }
    return raw;
  }, [previewText, size]);

  const renderedText = useMemo(() => {
    if (anim.revealProgress === undefined) {
      return normalizedSample;
    }
    const total = segmentGraphemes(normalizedSample).length;
    const count = Math.max(0, Math.round(total * anim.revealProgress));
    return sliceByGraphemes(normalizedSample, count);
  }, [normalizedSample, anim.revealProgress]);

  const scaleX = anim.scale * (anim.scaleX ?? 1);
  const scaleY = anim.scale * (anim.scaleY ?? 1);
  const travelX = anim.offsetXFraction * (size === 'stage' ? 420 : 140);
  const travelY = anim.offsetYFraction * (size === 'stage' ? 210 : 72);
  const rotateDeg = anim.rotationDeg ?? 0;
  const skewXDeg = anim.skewXDeg ?? 0;
  const blurScale = size === 'stage' ? 0.55 : 0.26;
  const blurPx = Math.max(0, anim.blurPxAt1080 * blurScale);
  const spacingScale = size === 'stage' ? 0.45 : 0.22;
  const letterSpacingPx = anim.letterSpacingPxAt1080 * spacingScale;
  const glow = anim.glowStrength ?? 0;

  const clipPathCss = buildCssClipPath(anim.maskMode, anim.clipRevealFraction);

  const backdropCls =
    backdrop === 'light'
      ? 'bg-gradient-to-br from-[#F1F5F9] to-[#DCE4EE] text-[#0B132B]'
      : backdrop === 'wood'
        ? 'bg-gradient-to-br from-[#2B1D12] via-[#3A281A] to-[#1D130B] text-[#FAF3E6]'
        : isSelected
          ? 'bg-[#081024] text-[#F8FAFC]'
          : 'bg-[#091124] text-[#F1F5F9]';

  const customGlow = anim.glowColor;
  const glowColor = customGlow
    ? customGlow
    : backdrop === 'light'
      ? `rgba(15, 23, 42, ${Math.min(0.65, glow * 0.55).toFixed(2)})`
      : backdrop === 'wood'
        ? `rgba(212, 163, 89, ${Math.min(0.9, glow * 0.85).toFixed(2)})`
        : `rgba(91, 192, 190, ${Math.min(0.95, glow * 0.85).toFixed(2)})`;

  const trimMode = anim.trimPathMode;
  const trimProg = anim.trimPathProgress ?? 0;
  const trimColor = anim.trimPathColor || (backdrop === 'light' ? '#0F172A' : '#D4A359');
  const trimStroke = Math.max(
    1.5,
    (anim.trimPathWidthPx ?? 3.5) * (size === 'stage' ? 0.65 : 0.42)
  );
  const showCursor = Boolean(
    anim.cursorStyle && anim.cursorStyle !== 'none' && anim.cursorVisible
  );
  const cursorColor = anim.cursorColor || (backdrop === 'light' ? '#0F172A' : '#5BC0BE');

  return (
    <div
      className={`relative w-full overflow-hidden flex items-center justify-center select-none ${
        size === 'stage' ? 'h-44 rounded-xl border border-white/10 px-6' : 'h-12 rounded-lg px-2'
      } ${backdropCls} ${className}`}
    >
      <div
        className={`relative inline-flex items-center font-display font-bold tracking-tight whitespace-nowrap text-center will-change-transform ${
          size === 'stage'
            ? 'text-2xl sm:text-3xl px-4 py-2'
            : 'text-[12.5px] px-2 py-0.5'
        }`}
        style={{
          opacity: anim.opacity,
          transform: `translate3d(${travelX.toFixed(1)}px, ${travelY.toFixed(1)}px, 0) scale(${scaleX.toFixed(3)}, ${scaleY.toFixed(3)}) rotate(${rotateDeg.toFixed(2)}deg) skewX(${skewXDeg.toFixed(2)}deg)`,
          filter: blurPx > 0.15 ? `blur(${blurPx.toFixed(2)}px)` : undefined,
          letterSpacing:
            Math.abs(letterSpacingPx) > 0.05
              ? `${letterSpacingPx.toFixed(2)}px`
              : undefined,
          clipPath: clipPathCss,
          textShadow:
            glow > 0.01
              ? `0 0 ${Math.round(glow * (size === 'stage' ? 22 : 12))}px ${glowColor}`
              : undefined,
        }}
      >
        <span>{renderedText || (showCursor ? '' : '\u00A0')}</span>
        {showCursor && (
          <span
            aria-hidden="true"
            className="inline-block shrink-0"
            style={{
              backgroundColor: cursorColor,
              marginLeft: renderedText ? (size === 'stage' ? '3px' : '1.5px') : '0px',
              width:
                anim.cursorStyle === 'block'
                  ? size === 'stage'
                    ? '13px'
                    : '6px'
                  : anim.cursorStyle === 'underscore'
                    ? size === 'stage'
                      ? '15px'
                      : '7px'
                    : size === 'stage'
                      ? '3px'
                      : '1.8px',
              height:
                anim.cursorStyle === 'underscore'
                  ? size === 'stage'
                    ? '3px'
                    : '1.8px'
                  : size === 'stage'
                    ? '1.05em'
                    : '1.05em',
              alignSelf: anim.cursorStyle === 'underscore' ? 'flex-end' : 'center',
              borderRadius: '1px',
            }}
          />
        )}

        {trimMode && trimMode !== 'none' && trimProg > 0.005 && (
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 w-full h-full overflow-visible"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
          >
            {trimMode === 'underline' && (
              <line
                x1="0"
                y1="98"
                x2="100"
                y2="98"
                stroke={trimColor}
                strokeWidth={trimStroke}
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="100 100"
                strokeDashoffset={100 * (1 - trimProg)}
              />
            )}
            {trimMode === 'box' && (
              <rect
                x="1"
                y="1"
                width="98"
                height="98"
                rx={Math.min(18, (anim.trimPathRadiusPx ?? 6) * 0.6)}
                fill="none"
                stroke={trimColor}
                strokeWidth={trimStroke}
                vectorEffect="non-scaling-stroke"
                strokeLinecap="round"
                pathLength={100}
                strokeDasharray="100 100"
                strokeDashoffset={100 * (1 - trimProg)}
              />
            )}
            {trimMode === 'brackets' && (
              <>
                <polyline
                  points="14,2 2,2 2,98 14,98"
                  fill="none"
                  stroke={trimColor}
                  strokeWidth={trimStroke}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={100}
                  strokeDasharray="100 100"
                  strokeDashoffset={100 * (1 - trimProg)}
                />
                <polyline
                  points="86,98 98,98 98,2 86,2"
                  fill="none"
                  stroke={trimColor}
                  strokeWidth={trimStroke}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  pathLength={100}
                  strokeDasharray="100 100"
                  strokeDashoffset={100 * (1 - trimProg)}
                />
              </>
            )}
            {trimMode === 'top_bottom' && (
              <>
                <line
                  x1="0"
                  y1="2"
                  x2="100"
                  y2="2"
                  stroke={trimColor}
                  strokeWidth={trimStroke}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray="100 100"
                  strokeDashoffset={100 * (1 - trimProg)}
                />
                <line
                  x1="100"
                  y1="98"
                  x2="0"
                  y2="98"
                  stroke={trimColor}
                  strokeWidth={trimStroke}
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  pathLength={100}
                  strokeDasharray="100 100"
                  strokeDashoffset={100 * (1 - trimProg)}
                />
              </>
            )}
          </svg>
        )}
      </div>
    </div>
  );
};
