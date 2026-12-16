import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createMotionTitlePayloadFromTemplate } from '../catalog/catalogIndex';
import { renderMotionTitleAtTime } from '../engine/motionTitleRenderer';
import { MotionTitleAspectRatio, MotionTitleTemplate } from '../types';

interface MotionTitleThumbnailCardProps {
  template: MotionTitleTemplate;
  aspectRatio: MotionTitleAspectRatio;
  selected: boolean;
  onSelect: (template: MotionTitleTemplate) => void;
}

export const MotionTitleThumbnailCard: React.FC<MotionTitleThumbnailCardProps> = ({
  template,
  aspectRatio,
  selected,
  onSelect,
}) => {
  const cardRef = useRef<HTMLButtonElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(true);
  const [hovered, setHovered] = useState(false);

  const payload = useMemo(
    () => createMotionTitlePayloadFromTemplate(template, aspectRatio),
    [template, aspectRatio]
  );

  // Track viewport visibility so visible cards animate live continuously without wasting off-screen GPU frames
  useEffect(() => {
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) setInView(entry.isIntersecting);
      },
      { rootMargin: '120px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  // Continuous live Canvas animation preview (~24fps when visible, 30fps on hover)
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = 384;
    const h = 216;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const drawAt = (tSec: number) => {
      ctx.clearRect(0, 0, w, h);
      if (!template.background || template.background.mode === 'transparent') {
        ctx.fillStyle = '#0D1016';
        ctx.fillRect(0, 0, w, h);
        const cell = 16;
        ctx.fillStyle = '#141922';
        for (let y = 0; y < h; y += cell) {
          for (let x = ((Math.floor(y / cell) % 2) * cell); x < w; x += cell * 2) {
            ctx.fillRect(x, y, cell, cell);
          }
        }
      }
      renderMotionTitleAtTime(ctx, payload, w, h, tSec);
    };

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!inView || (reducedMotion && !hovered)) {
      drawAt(Math.min(template.duration * 0.42, 2.2));
      return;
    }

    let rafId = 0;
    const startOffset = ((template.previewSeed % 7) * 0.35);
    const startMs = performance.now();
    let lastDrawMs = 0;
    const frameIntervalMs = hovered ? 33 : 42;

    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (now - lastDrawMs < frameIntervalMs) return;
      lastDrawMs = now;
      const elapsed =
        ((now - startMs) / 1000 + startOffset) % Math.max(1, template.duration);
      drawAt(elapsed);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [payload, template.background, template.duration, template.previewSeed, inView, hovered]);

  const techniquesLabel = useMemo(() => {
    const uniq = Array.from(new Set(template.layers.map((l) => l.animation.technique)));
    return uniq.slice(0, 2).join(' · ');
  }, [template.layers]);

  return (
    <button
      ref={cardRef}
      type="button"
      onClick={() => onSelect(template)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`w-full group text-left rounded-xl overflow-hidden border transition-all bg-[#12141A] ${
        selected
          ? 'border-[#D4A359] ring-1 ring-[#D4A359]/50 shadow-lg shadow-[#D4A359]/10'
          : 'border-white/10 hover:border-white/25'
      }`}
    >
      <div className="relative aspect-video bg-[#0A0C10] overflow-hidden">
        <canvas ref={canvasRef} className="w-full h-full object-cover" />
        <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono tabular-nums text-[#E2E8F0]">
          {template.duration.toFixed(1)}s
        </div>
      </div>

      <div className="p-2.5 space-y-1">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-white truncate group-hover:text-[#E4B872] transition-colors">
            {template.name}
          </span>
        </div>
        <div className="text-[11px] text-[#94A3B8] truncate tabular-nums">
          {template.designLanguage ?? template.subCategory} · {template.qualityTier ?? 'Professional'} ·{' '}
          {template.layers.length} layers
        </div>
        <div className="text-[10px] text-[#64748B] truncate font-mono">
          {techniquesLabel}
        </div>
      </div>
    </button>
  );
};
