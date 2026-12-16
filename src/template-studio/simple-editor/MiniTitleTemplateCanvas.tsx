import React, { useEffect, useMemo, useRef, useState } from 'react';
import { cloneLowerThirdConfig } from '../../template-admin/lowerThirdPresets';
import { TextClip } from '../../types/studio';
import { TitleDesignTemplate } from '../../types/template';
import { subscribeBrandFonts } from '../../utils/brandFontRegistry';
import {
  renderTextClipToCanvas,
  subscribeLowerThirdImageLoad,
} from '../../utils/canvasOverlayRenderer';

interface MiniTitleTemplateCanvasProps {
  tpl: TitleDesignTemplate;
  lineTextsOverride?: string[];
  customTextOverride?: string;
  heightClass?: string;
}

export const MiniTitleTemplateCanvas: React.FC<MiniTitleTemplateCanvasProps> = ({
  tpl,
  lineTextsOverride,
  customTextOverride,
  heightClass = 'h-[82px]',
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const u1 = subscribeLowerThirdImageLoad(() => setTick((v) => v + 1));
    const u2 = subscribeBrandFonts(() => setTick((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, []);

  const effectiveLowerThird = useMemo(() => {
    const base = tpl.textConfig.lowerThird;
    if (!base) return undefined;
    const cloned = cloneLowerThirdConfig(base);
    if (lineTextsOverride && lineTextsOverride.length > 0) {
      cloned.lines = cloned.lines.map((line, idx) => ({
        ...line,
        text: lineTextsOverride[idx] !== undefined ? lineTextsOverride[idx] : line.text,
      }));
    }
    return cloned;
  }, [tpl, lineTextsOverride]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#1B1F2A');
    grad.addColorStop(1, '#0B0C0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const tc = tpl.textConfig;
    const resolvedText = effectiveLowerThird
      ? effectiveLowerThird.lines.map((l) => l.text).join('\n')
      : customTextOverride !== undefined
      ? customTextOverride
      : tc.text;

    const previewClip: TextClip = {
      id: `mark_preview_${tpl.id}`,
      trackId: 'track_text',
      type: 'text',
      name: tpl.name,
      startTime: 0,
      duration: tpl.duration ?? 4.5,
      inPoint: 0,
      outPoint: tpl.duration ?? 4.5,
      presetId: 'custom',
      text: resolvedText,
      fontFamily: tc.fontFamily,
      fontSize: tc.fontSize,
      fontWeight: tc.fontWeight,
      color: tc.color,
      textAlign: 'center',
      x: 50,
      y: 50,
      maxWidthPercent: 92,
      backgroundColor: tc.backgroundColor,
      backgroundOpacity: tc.backgroundOpacity,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      strokes: tc.strokes,
      textShadow: tc.textShadow,
      lowerThird: effectiveLowerThird,
    };

    renderTextClipToCanvas(ctx, previewClip, W, H, 1);
  }, [tpl, effectiveLowerThird, customTextOverride, tick]);

  return (
    <canvas
      ref={canvasRef}
      width={640}
      height={220}
      className={`w-full ${heightClass} object-contain rounded-lg bg-[#0B0C0E] border border-black/10`}
    />
  );
};
