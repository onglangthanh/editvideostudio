import { MotionEasingType } from '../types';

function clamp01(v: number): number {
  if (!Number.isFinite(v)) return 0;
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Evaluates a cubic-bezier(x1, y1, x2, y2) curve at progress x in [0, 1]
 * using Newton-Raphson with bisection fallback for guaranteed monotonicity.
 */
export function solveCubicBezier(
  x: number,
  x1 = 0.22,
  y1 = 1,
  x2 = 0.36,
  y2 = 1
): number {
  const tTarget = clamp01(x);
  if (tTarget <= 0) return 0;
  if (tTarget >= 1) return 1;

  const sampleX = (t: number) =>
    ((1 - 3 * x2 + 3 * x1) * t + (3 * x2 - 6 * x1)) * t * t + 3 * x1 * t;
  const sampleDX = (t: number) =>
    (3 * (1 - 3 * x2 + 3 * x1) * t + 2 * (3 * x2 - 6 * x1)) * t + 3 * x1;
  const sampleY = (t: number) =>
    ((1 - 3 * y2 + 3 * y1) * t + (3 * y2 - 6 * y1)) * t * t + 3 * y1 * t;

  let lo = 0;
  let hi = 1;
  let t = tTarget;

  for (let i = 0; i < 8; i++) {
    const err = sampleX(t) - tTarget;
    if (Math.abs(err) < 1e-6) break;
    const dx = sampleDX(t);
    if (Math.abs(dx) < 1e-6) break;
    t -= err / dx;
    if (t < lo || t > hi) {
      t = (lo + hi) * 0.5;
    }
    if (sampleX(t) < tTarget) lo = t;
    else hi = t;
  }

  // Refine with bisection if still not converged
  let err = sampleX(t) - tTarget;
  if (Math.abs(err) > 1e-5) {
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) * 0.5;
      err = sampleX(mid) - tTarget;
      if (Math.abs(err) < 1e-6) {
        t = mid;
        break;
      }
      if (err < 0) lo = mid;
      else hi = mid;
      t = mid;
    }
  }

  return sampleY(t);
}

export function evaluateEasing(
  type: MotionEasingType,
  rawT: number,
  bezier?: [number, number, number, number]
): number {
  const t = clamp01(rawT);
  switch (type) {
    case 'linear':
      return t;
    case 'easeIn':
      return t * t * t;
    case 'easeOut':
      return 1 - Math.pow(1 - t, 3);
    case 'easeInOut':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    case 'cubicBezier': {
      const [x1, y1, x2, y2] = bezier ?? [0.22, 1, 0.36, 1];
      return solveCubicBezier(t, x1, y1, x2, y2);
    }
    case 'backIn': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return c3 * t * t * t - c1 * t * t;
    }
    case 'backOut': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    case 'backInOut': {
      const c1 = 1.70158;
      const c2 = c1 * 1.525;
      return t < 0.5
        ? (Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2)) / 2
        : (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
    }
    case 'elasticIn': {
      if (t === 0 || t === 1) return t;
      const c4 = (2 * Math.PI) / 3;
      return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * c4);
    }
    case 'elasticOut': {
      if (t === 0 || t === 1) return t;
      const c4 = (2 * Math.PI) / 3;
      return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
    }
    case 'elasticInOut': {
      if (t === 0 || t === 1) return t;
      const c5 = (2 * Math.PI) / 4.5;
      return t < 0.5
        ? -(Math.pow(2, 20 * t - 10) * Math.sin((20 * t - 11.125) * c5)) / 2
        : (Math.pow(2, -20 * t + 10) * Math.sin((20 * t - 11.125) * c5)) / 2 + 1;
    }
    default:
      return t;
  }
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}
