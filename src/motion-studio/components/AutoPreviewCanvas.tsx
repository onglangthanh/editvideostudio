import React, { useEffect, useRef, useState } from 'react';
import {
  AUTO_PREVIEW_HEIGHT,
  AUTO_PREVIEW_WIDTH,
  autoPreviewScheduler,
} from '../engine/autoPreviewScheduler';
import { MotionAspectRatio, MotionTemplateDefinition } from '../types';

interface AutoPreviewCanvasProps {
  template: MotionTemplateDefinition;
  index?: number;
  ratio?: MotionAspectRatio;
  enabled?: boolean;
  className?: string;
}

/**
 * Self-contained live animated thumbnail canvas that automatically plays
 * when scrolled into view via IntersectionObserver, with 0 user clicks required.
 */
export const AutoPreviewCanvas: React.FC<AutoPreviewCanvasProps> = ({
  template,
  index = 0,
  ratio = '16:9',
  enabled = true,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(false);
    const canvas = canvasRef.current;
    if (!canvas || !enabled) return;

    const unregister = autoPreviewScheduler.register(
      canvas,
      template,
      ratio,
      index,
      () => setReady(true)
    );

    return () => {
      unregister();
    };
  }, [template, ratio, index, enabled]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      width={AUTO_PREVIEW_WIDTH}
      height={AUTO_PREVIEW_HEIGHT}
      className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-300 pointer-events-none ${
        ready ? 'opacity-100' : 'opacity-0'
      } ${className}`}
    />
  );
};
