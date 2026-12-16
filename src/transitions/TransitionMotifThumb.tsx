import React from 'react';
import { normalizeTransitionId } from './transitionCatalog';

interface TransitionMotifThumbProps {
  effectId: string;
  compact?: boolean;
  disabled?: boolean;
}

/**
 * Clean vector/CSS animated motif card illustrating each FFmpeg xfade movement
 * without generating or storing pre-rendered preview video assets.
 */
export const TransitionMotifThumb: React.FC<TransitionMotifThumbProps> = ({
  effectId,
  compact = false,
  disabled = false,
}) => {
  const id = normalizeTransitionId(effectId);

  const renderMotionVisual = () => {
    if (id === 'hard_cut') {
      return (
        <div className="absolute inset-0 flex">
          <div className="w-1/2 h-full bg-gradient-to-br from-[#61411B] to-[#C89347] border-r-2 border-white/90 flex items-center justify-center">
            <span className="text-[10px] font-bold tracking-wider text-white/90">A</span>
          </div>
          <div className="w-1/2 h-full bg-gradient-to-br from-[#163846] to-[#2B8296] flex items-center justify-center">
            <span className="text-[10px] font-bold tracking-wider text-white/90">B</span>
          </div>
        </div>
      );
    }

    if (id === 'fadeblack' || id === 'fadewhite') {
      const midColor = id === 'fadeblack' ? '#050608' : '#F8FAFC';
      return (
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(90deg, #B58139 0%, ${midColor} 50%, #26788C 100%)`,
          }}
        />
      );
    }

    if (id === 'fade' || id === 'dissolve' || id === 'distance') {
      return (
        <div className="absolute inset-0 bg-gradient-to-r from-[#C89347] via-[#6F7B6C] to-[#2B8296]">
          {id === 'dissolve' && (
            <div
              className="absolute inset-0 opacity-35"
              style={{
                backgroundImage:
                  'radial-gradient(circle, rgba(255,255,255,0.6) 1px, transparent 1px)',
                backgroundSize: '6px 6px',
              }}
            />
          )}
        </div>
      );
    }

    if (id.startsWith('wipe') || id.startsWith('smooth') || id.startsWith('slide')) {
      const isLeft = id.endsWith('left');
      const isRight = id.endsWith('right');
      const isUp = id.endsWith('up');
      const isSmooth = id.startsWith('smooth');
      const isSlide = id.startsWith('slide');

      if (isLeft || isRight) {
        const leftPct = isLeft ? '56%' : '44%';
        return (
          <div className="absolute inset-0 bg-[#1B4B5A] overflow-hidden">
            <div
              className="absolute inset-y-0 bg-gradient-to-br from-[#7A511D] to-[#D4A359]"
              style={{
                left: isLeft ? 0 : undefined,
                right: isRight ? 0 : undefined,
                width: leftPct,
                boxShadow: isSmooth ? '0 0 14px 6px rgba(27,75,90,0.85)' : undefined,
              }}
            />
            <div
              className="absolute top-1/2 -translate-y-1/2 text-[11px] font-bold text-white/90"
              style={{ left: isLeft ? '52%' : '42%' }}
            >
              {isSlide ? (isLeft ? '◀' : '▶') : isLeft ? '←' : '→'}
            </div>
          </div>
        );
      }

      return (
        <div className="absolute inset-0 bg-[#1B4B5A] overflow-hidden">
          <div
            className="absolute inset-x-0 bg-gradient-to-br from-[#7A511D] to-[#D4A359]"
            style={{
              top: isUp ? 0 : undefined,
              bottom: !isUp ? 0 : undefined,
              height: '52%',
              boxShadow: isSmooth ? '0 0 12px 6px rgba(27,75,90,0.85)' : undefined,
            }}
          />
          <div className="absolute inset-0 flex items-center justify-center text-[11px] font-bold text-white/95">
            {isUp ? '↑' : '↓'}
          </div>
        </div>
      );
    }

    if (id === 'circleopen' || id === 'circleclose') {
      const isOpen = id === 'circleopen';
      return (
        <div
          className={`absolute inset-0 flex items-center justify-center ${
            isOpen ? 'bg-[#8F6024]' : 'bg-[#216E82]'
          }`}
        >
          <div
            className={`rounded-full border-2 border-white/80 ${
              isOpen ? 'w-9 h-9 bg-[#216E82]' : 'w-8 h-8 bg-[#8F6024]'
            }`}
          />
        </div>
      );
    }

    if (id === 'rectcrop') {
      return (
        <div className="absolute inset-0 bg-[#8F6024] flex items-center justify-center">
          <div className="w-10 h-6 bg-[#216E82] border border-white/80" />
        </div>
      );
    }

    if (id === 'radial') {
      return (
        <div
          className="absolute inset-0"
          style={{
            background: 'conic-gradient(from 0deg, #2B8296 0deg 210deg, #C89347 210deg 360deg)',
          }}
        />
      );
    }

    if (id === 'horzopen' || id === 'horzclose') {
      const open = id === 'horzopen';
      return (
        <div className="absolute inset-0 flex">
          <div className={`flex-1 ${open ? 'bg-[#8F6024]' : 'bg-[#216E82]'}`} />
          <div className={`w-2/5 ${open ? 'bg-[#216E82] border-x border-white/75' : 'bg-[#8F6024] border-x border-white/75'}`} />
          <div className={`flex-1 ${open ? 'bg-[#8F6024]' : 'bg-[#216E82]'}`} />
        </div>
      );
    }

    if (id === 'vertopen' || id === 'vertclose') {
      const open = id === 'vertopen';
      return (
        <div className="absolute inset-0 flex flex-col">
          <div className={`flex-1 ${open ? 'bg-[#8F6024]' : 'bg-[#216E82]'}`} />
          <div className={`h-2/5 ${open ? 'bg-[#216E82] border-y border-white/75' : 'bg-[#8F6024] border-y border-white/75'}`} />
          <div className={`flex-1 ${open ? 'bg-[#8F6024]' : 'bg-[#216E82]'}`} />
        </div>
      );
    }

    if (id === 'pixelize') {
      return (
        <div
          className="absolute inset-0"
          style={{
            backgroundImage:
              'linear-gradient(45deg, #C89347 25%, #2B8296 25%, #2B8296 50%, #C89347 50%, #C89347 75%, #2B8296 75%)',
            backgroundSize: '14px 14px',
          }}
        />
      );
    }

    if (id.startsWith('diag')) {
      const angle =
        id === 'diagtl'
          ? '135deg'
          : id === 'diagtr'
            ? '225deg'
            : id === 'diagbl'
              ? '45deg'
              : '315deg';
      return (
        <div
          className="absolute inset-0"
          style={{
            background: `linear-gradient(${angle}, #2B8296 48%, rgba(255,255,255,0.85) 49%, rgba(255,255,255,0.85) 51%, #C89347 52%)`,
          }}
        />
      );
    }

    if (id.endsWith('slice')) {
      const vertical = id.startsWith('v');
      return (
        <div
          className={`absolute inset-0 flex ${vertical ? 'flex-row' : 'flex-col'} gap-0.5 bg-[#0B0C0E] p-0.5`}
        >
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="flex-1 rounded-[1px]"
              style={{
                background: idx % 2 === 0 ? '#C89347' : '#2B8296',
              }}
            />
          ))}
        </div>
      );
    }

    if (id === 'squeezeh' || id === 'squeezev') {
      const isHoriz = id === 'squeezeh';
      return (
        <div className="absolute inset-0 bg-[#1B4B5A] flex items-center justify-center">
          <div
            className="bg-[#C89347] border border-white/75 flex items-center justify-center text-[10px] font-bold text-white"
            style={{
              width: isHoriz ? '44%' : '100%',
              height: isHoriz ? '100%' : '46%',
            }}
          >
            {isHoriz ? '⏴⏵' : '⏶⏷'}
          </div>
        </div>
      );
    }

    if (id === 'zoomin') {
      return (
        <div className="absolute inset-0 bg-gradient-to-br from-[#8F6024] to-[#D4A359] flex items-center justify-center">
          <div className="w-8 h-5 rounded-sm bg-[#216E82]/90 border border-white/80 flex items-center justify-center text-[10px] font-bold text-white">
            ⊕
          </div>
        </div>
      );
    }

    // Cover / Reveal fallback visual
    return (
      <div className="absolute inset-0 bg-[#216E82] overflow-hidden">
        <div className="absolute inset-y-0 left-0 w-1/2 bg-[#C89347] border-r-2 border-white/80" />
      </div>
    );
  };

  return (
    <div
      className={`relative rounded-lg overflow-hidden border border-white/15 shrink-0 select-none ${
        compact ? 'w-14 h-9' : 'w-20 h-12'
      } ${disabled ? 'opacity-45 grayscale' : ''}`}
      aria-hidden="true"
    >
      {renderMotionVisual()}
      <div className="absolute inset-0 ring-1 ring-inset ring-black/25 pointer-events-none" />
    </div>
  );
};
