import { MotionEasingType } from '../types';

export function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge1 <= edge0) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function windowProgress(timeSec: number, startSec: number, durationSec: number): number {
  if (durationSec <= 0) return timeSec >= startSec ? 1 : 0;
  return clamp01((timeSec - startSec) / durationSec);
}

export function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x === 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutQuart(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 4);
}

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export function easeSpring(t: number): number {
  const x = clamp01(t);
  if (x === 0 || x === 1) return x;
  return Math.pow(2, -10 * x) * Math.sin(((x * 10 - 0.75) * (2 * Math.PI)) / 3) + 1;
}

export function applyEasing(type: MotionEasingType, t: number): number {
  switch (type) {
    case 'easeInOutCubic':
      return easeInOutCubic(t);
    case 'easeOutQuart':
      return easeOutQuart(t);
    case 'easeOutBack':
      return easeOutBack(t);
    case 'spring':
      return easeSpring(t);
    case 'easeOutExpo':
    default:
      return easeOutExpo(t);
  }
}
