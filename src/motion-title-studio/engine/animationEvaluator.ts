import {
  MotionKeyframe,
  MotionKeyframeProperty,
  MotionLayerAnimation,
  MotionTitleAspectRatio,
  MotionTitleLayer,
  MotionTitleTemplate,
  MotionUserLayerOverride,
} from '../types';
import { clamp, evaluateEasing, lerp } from './easing';
import {
  computeAdaptiveLayerGeometry,
  resolveTargetCanvasDimensions,
} from './responsiveLayoutEngine';

export type LayerPhase = 'before' | 'in' | 'hold' | 'out' | 'after';

export interface EvaluatedLayerState {
  layer: MotionTitleLayer;
  visible: boolean;
  phase: LayerPhase;
  localTimeSec: number;
  inProgress: number; // 0..1
  holdProgress: number; // 0..1
  outProgress: number; // 0..1
  /** Final canvas position center in % (0..100) */
  xPct: number;
  yPct: number;
  widthPct: number;
  heightPct: number;
  scaleX: number;
  scaleY: number;
  rotationDeg: number;
  opacity: number;
  blurPx: number;
  trackingDeltaPx: number;
  trimStart: number;
  trimEnd: number;
  trimOffset: number;
  maskProgress: number; // 0 (hidden) .. 1 (full visible)
  morphProgress: number; // 0 (base) .. 1 (target)
  sweepProgress: number; // 0..1
  strokeWidthPx: number;
  fontSizeScale: number;
  textAlignOverride?: 'left' | 'center' | 'right';
}

export interface EvaluatedMotionScene {
  template: MotionTitleTemplate;
  aspectRatio: MotionTitleAspectRatio;
  timeSec: number;
  durationSec: number;
  layers: EvaluatedLayerState[];
}

function sampleKeyframes(
  keyframes: MotionKeyframe[] | undefined,
  property: MotionKeyframeProperty,
  localTimeSec: number
): number | null {
  if (!keyframes || keyframes.length === 0) return null;
  const matching = keyframes
    .filter((kf) => kf.property === property)
    .sort((a, b) => a.timeSec - b.timeSec);
  if (matching.length === 0) return null;
  if (localTimeSec <= matching[0].timeSec) return matching[0].value;
  if (localTimeSec >= matching[matching.length - 1].timeSec) {
    return matching[matching.length - 1].value;
  }
  for (let i = 0; i < matching.length - 1; i++) {
    const a = matching[i];
    const b = matching[i + 1];
    if (localTimeSec >= a.timeSec && localTimeSec <= b.timeSec) {
      const span = Math.max(1e-5, b.timeSec - a.timeSec);
      const rawT = (localTimeSec - a.timeSec) / span;
      const easedT = evaluateEasing(b.easing ?? a.easing ?? 'easeInOut', rawT, b.bezier ?? a.bezier);
      return lerp(a.value, b.value, easedT);
    }
  }
  return matching[matching.length - 1].value;
}

export function resolveEffectiveLayerTimings(
  anim: MotionLayerAnimation,
  templateDuration: number,
  speedMultiplier = 1
): {
  delaySec: number;
  inDuration: number;
  holdDuration: number;
  outDuration: number;
  totalLayerDuration: number;
} {
  const safeSpeed = clamp(speedMultiplier, 0.4, 2.5);
  const delaySec = Math.max(0, anim.delaySec / safeSpeed);
  const inDuration = Math.max(0.05, anim.inDuration / safeSpeed);
  const outDuration = Math.max(0.05, anim.outDuration / safeSpeed);
  const lead = Math.max(0, anim.outLeadSec ?? 0);

  let holdDuration = Math.max(0, anim.holdDuration);
  if (anim.autoHold) {
    holdDuration = Math.max(0.1, templateDuration - delaySec - inDuration - outDuration - lead);
  }
  const totalLayerDuration = delaySec + inDuration + holdDuration + outDuration;
  return { delaySec, inDuration, holdDuration, outDuration, totalLayerDuration };
}

export interface EvaluateSceneOptions {
  customDimensions?: { width: number; height: number };
  userSpeedMultiplier?: number;
  userDurationSec?: number;
  userLayerOverrides?: Record<string, MotionUserLayerOverride>;
}

function getEffectiveLayerUserOverride(
  layer: MotionTitleLayer,
  overrides?: Record<string, MotionUserLayerOverride>
): MotionUserLayerOverride | undefined {
  const raw = overrides?.[layer.id];
  if (!raw) return undefined;
  const rule = layer.customizationRule;
  if (layer.locked || rule?.locked || rule?.editable === false) {
    return undefined;
  }
  return {
    visible: rule?.allowHide ? raw.visible : undefined,
    x: rule?.allowReposition ? raw.x : undefined,
    y: rule?.allowReposition ? raw.y : undefined,
    durationMultiplier: raw.durationMultiplier,
  };
}

export function evaluateLayerAtTime(
  layer: MotionTitleLayer,
  template: MotionTitleTemplate,
  aspectRatio: MotionTitleAspectRatio,
  timeSec: number,
  speedMultiplier = 1,
  inEasingOverride?: MotionLayerAnimation['inEasing'],
  outEasingOverride?: MotionLayerAnimation['outEasing'],
  options?: EvaluateSceneOptions
): EvaluatedLayerState {
  const resolvedDims = resolveTargetCanvasDimensions(
    aspectRatio,
    options?.customDimensions ?? template.customCanvasDimensions,
    template.canvasDimensions
  );
  const safeUserOverride = getEffectiveLayerUserOverride(layer, options?.userLayerOverrides);
  const geom = computeAdaptiveLayerGeometry(
    layer,
    aspectRatio,
    resolvedDims.width,
    resolvedDims.height,
    template.safeAreaPct ?? 5,
    safeUserOverride
  );
  const baseVisible = geom.visible;
  const baseX = geom.xPct;
  const baseY = geom.yPct;
  const widthPct = geom.widthPct;
  const heightPct = geom.heightPct;
  const fontSizeScale = geom.fontSizeScale;
  const textAlignOverride = geom.textAlignOverride;

  const effectiveTotalDuration =
    options?.userDurationSec && !template.adminLockedFields?.duration
      ? clamp(options.userDurationSec, 1, 30)
      : template.duration;

  const anim = layer.animation;
  const { delaySec, inDuration, holdDuration, outDuration } = resolveEffectiveLayerTimings(
    anim,
    effectiveTotalDuration,
    speedMultiplier * (safeUserOverride?.durationMultiplier ? 1 / clamp(safeUserOverride.durationMultiplier, 0.5, 2) : 1)
  );

  const localT = timeSec - delaySec;
  const inEnd = inDuration;
  const holdEnd = inDuration + holdDuration;
  const outEnd = holdEnd + outDuration;

  let phase: LayerPhase = 'hold';
  let inProgress = 1;
  let holdProgress = 0;
  let outProgress = 0;

  const effectiveInEasing =
    inEasingOverride ??
    (anim.technique === 'pop' && anim.inEasing === 'easeOut'
      ? 'backOut'
      : anim.technique === 'elastic' && anim.inEasing === 'easeOut'
        ? 'elasticOut'
        : anim.inEasing);

  if (localT < 0) {
    phase = 'before';
    inProgress = 0;
    holdProgress = 0;
    outProgress = 0;
  } else if (localT < inEnd) {
    phase = 'in';
    const rawIn = localT / Math.max(1e-5, inDuration);
    inProgress = evaluateEasing(effectiveInEasing, rawIn, anim.inBezier);
    holdProgress = 0;
    outProgress = 0;
  } else if (localT < holdEnd) {
    phase = 'hold';
    inProgress = 1;
    holdProgress = holdDuration > 0 ? clamp((localT - inEnd) / holdDuration, 0, 1) : 1;
    outProgress = 0;
  } else if (localT < outEnd) {
    phase = 'out';
    inProgress = 1;
    holdProgress = 1;
    const rawOut = (localT - holdEnd) / Math.max(1e-5, outDuration);
    outProgress = evaluateEasing(outEasingOverride ?? anim.outEasing, rawOut, anim.outBezier);
  } else {
    phase = 'after';
    inProgress = 1;
    holdProgress = 1;
    outProgress = 1;
  }

  // Neutral values
  const baseOpacity = layer.style.opacity ?? 1;
  const baseRotation = layer.rotation ?? 0;
  const baseBlur = layer.style.blurPx ?? 0;
  const baseTrimStart = layer.style.trimStart ?? 0;
  const baseTrimEnd = layer.style.trimEnd ?? 1;
  const baseTrimOffset = layer.style.trimOffset ?? 0;
  const baseStrokeW = layer.style.strokeWidth ?? 0;

  // IN deltas (at inProgress=0 -> from*, at inProgress=1 -> 0 / neutral)
  const inFactor = 1 - inProgress;
  // OUT deltas (at outProgress=0 -> 0 / neutral, at outProgress=1 -> to*)
  const outFactor = outProgress;

  let xDelta =
    (anim.fromX ?? 0) * inFactor + (anim.toX ?? 0) * outFactor;
  let yDelta =
    (anim.fromY ?? 0) * inFactor + (anim.toY ?? 0) * outFactor;

  // Curved arc trajectory for path_motion or explicit pathArcHeight
  const arcAmp =
    anim.pathArcHeight ?? (anim.technique === 'path_motion' ? -7.5 : 0);
  if (Math.abs(arcAmp) > 0.01) {
    if (phase === 'in') {
      yDelta += Math.sin(clamp(inProgress, 0, 1) * Math.PI) * arcAmp;
    } else if (phase === 'out') {
      yDelta -= Math.sin(clamp(outProgress, 0, 1) * Math.PI) * arcAmp * 0.85;
    }
  }

  const defaultFromScale =
    anim.technique === 'pop' && anim.fromScaleX === undefined
      ? 0.42
      : anim.technique === 'elastic' && anim.fromScaleX === undefined
        ? 0.58
        : 1;
  let scaleX =
    lerp(anim.fromScaleX ?? defaultFromScale, 1, inProgress) *
    lerp(1, anim.toScaleX ?? 1, outProgress);
  let scaleY =
    lerp(anim.fromScaleY ?? defaultFromScale, 1, inProgress) *
    lerp(1, anim.toScaleY ?? 1, outProgress);

  if (anim.technique === 'geometric_collapse' && phase === 'out') {
    const collapseFactor = Math.max(0.05, 1 - clamp(outProgress, 0, 1) * 0.92);
    scaleX *= collapseFactor;
    scaleY *= collapseFactor;
  }

  let rotationDeg =
    baseRotation +
    (anim.fromRotation ?? 0) * inFactor +
    (anim.toRotation ?? 0) * outFactor;

  const inOpacityMul = lerp(anim.fromOpacity ?? 0, 1, clamp(inProgress, 0, 1));
  const outOpacityMul = lerp(1, anim.toOpacity ?? 0, clamp(outProgress, 0, 1));
  let opacity =
    phase === 'before' || phase === 'after'
      ? 0
      : clamp(baseOpacity * inOpacityMul * outOpacityMul, 0, 1);

  let blurPx = Math.max(
    0,
    baseBlur + (anim.fromBlur ?? 0) * inFactor + (anim.toBlur ?? 0) * outFactor
  );
  let trackingDeltaPx =
    (anim.fromTracking ?? 0) * inFactor + (anim.toTracking ?? 0) * outFactor;

  let trimStart = lerp(
    anim.fromTrimStart ?? baseTrimStart,
    baseTrimStart,
    clamp(inProgress, 0, 1)
  );
  if (outProgress > 0 && anim.toTrimStart !== undefined) {
    trimStart = lerp(trimStart, anim.toTrimStart, outProgress);
  }

  let trimEnd = lerp(
    anim.fromTrimEnd ?? baseTrimEnd,
    baseTrimEnd,
    clamp(inProgress, 0, 1)
  );
  if (outProgress > 0 && anim.toTrimEnd !== undefined) {
    trimEnd = lerp(trimEnd, anim.toTrimEnd, outProgress);
  }

  let trimOffset =
    baseTrimOffset +
    (anim.fromTrimOffset ?? 0) * inFactor +
    (anim.toTrimOffset ?? 0) * outFactor;

  let maskProgress = 1;
  const resolvedMaskMode =
    anim.maskMode && anim.maskMode !== 'none'
      ? anim.maskMode
      : anim.technique === 'radial_wipe'
        ? 'radial_wipe'
        : anim.technique === 'linear_wipe' || anim.technique === 'line_reveal'
          ? 'wipe_left'
          : anim.technique === 'crop_reveal'
            ? 'box_reveal'
            : 'none';
  if (resolvedMaskMode !== 'none') {
    const enterMask = clamp(inProgress, 0, 1);
    const exitMask = anim.maskReverseOut === false ? 1 : 1 - clamp(outProgress, 0, 1);
    maskProgress = phase === 'before' || phase === 'after' ? 0 : Math.min(enterMask, exitMask);
  }

  let morphProgress = clamp(
    lerp(anim.fromMorphProgress ?? 0, 1, clamp(inProgress, 0, 1)),
    0,
    1.25
  );
  if (outProgress > 0 && anim.toMorphProgress !== undefined) {
    morphProgress = lerp(morphProgress, anim.toMorphProgress, outProgress);
  }

  // Light sweep progress during hold or IN
  let sweepProgress = -0.35;
  if (layer.style.lightSweep?.enabled) {
    const cycleSpan = Math.max(0.8, holdDuration * 0.75 + inDuration * 0.5);
    const sweepT = clamp((localT - inDuration * 0.35) / cycleSpan, 0, 1);
    sweepProgress = lerp(-0.35, 1.35, sweepT);
  }

  // Hold subtle continuous motion (deterministic purely from timeSec)
  const amp = anim.holdAmplitude ?? 1;
  if (phase !== 'before' && phase !== 'after') {
    const holdPhaseT = Math.max(0, localT - inDuration * 0.5);
    switch (anim.holdMotion) {
      case 'float':
        yDelta += Math.sin(holdPhaseT * 2.1) * 0.65 * amp;
        break;
      case 'pulse': {
        const p = 1 + Math.sin(holdPhaseT * 2.8) * 0.025 * amp;
        scaleX *= p;
        scaleY *= p;
        break;
      }
      case 'parallax_drift': {
        const pf = anim.parallaxFactor ?? 0.5;
        const drift = Math.sin((timeSec / Math.max(1, template.duration)) * Math.PI * 2) * 1.4 * pf * amp;
        xDelta += drift;
        break;
      }
      case 'orbit':
        rotationDeg += holdPhaseT * 14 * amp;
        break;
      default:
        break;
    }
  }

  // Apply explicit keyframes if present (overrides computed property seamlessly)
  let strokeWidthPx = baseStrokeW;
  if (anim.keyframes && anim.keyframes.length > 0 && localT >= 0) {
    const kX = sampleKeyframes(anim.keyframes, 'x', localT);
    const kY = sampleKeyframes(anim.keyframes, 'y', localT);
    const kSX = sampleKeyframes(anim.keyframes, 'scaleX', localT);
    const kSY = sampleKeyframes(anim.keyframes, 'scaleY', localT);
    const kRot = sampleKeyframes(anim.keyframes, 'rotation', localT);
    const kOp = sampleKeyframes(anim.keyframes, 'opacity', localT);
    const kBlur = sampleKeyframes(anim.keyframes, 'blur', localT);
    const kTrack = sampleKeyframes(anim.keyframes, 'tracking', localT);
    const kTS = sampleKeyframes(anim.keyframes, 'trimStart', localT);
    const kTE = sampleKeyframes(anim.keyframes, 'trimEnd', localT);
    const kTO = sampleKeyframes(anim.keyframes, 'trimOffset', localT);
    const kMask = sampleKeyframes(anim.keyframes, 'maskProgress', localT);
    const kMorph = sampleKeyframes(anim.keyframes, 'morphProgress', localT);
    const kSweep = sampleKeyframes(anim.keyframes, 'sweepProgress', localT);
    const kStroke = sampleKeyframes(anim.keyframes, 'strokeWidth', localT);

    if (kX !== null) xDelta = kX;
    if (kY !== null) yDelta = kY;
    if (kSX !== null) scaleX = kSX;
    if (kSY !== null) scaleY = kSY;
    if (kRot !== null) rotationDeg = kRot;
    if (kOp !== null) opacity = clamp(kOp, 0, 1);
    if (kBlur !== null) blurPx = Math.max(0, kBlur);
    if (kTrack !== null) trackingDeltaPx = kTrack;
    if (kTS !== null) trimStart = clamp(kTS, 0, 1);
    if (kTE !== null) trimEnd = clamp(kTE, 0, 1);
    if (kTO !== null) trimOffset = kTO;
    if (kMask !== null) maskProgress = clamp(kMask, 0, 1);
    if (kMorph !== null) morphProgress = clamp(kMorph, 0, 1.5);
    if (kSweep !== null) sweepProgress = kSweep;
    if (kStroke !== null) strokeWidthPx = Math.max(0, kStroke);
  }

  return {
    layer,
    visible: baseVisible && opacity > 0.002 && phase !== 'before' && phase !== 'after',
    phase,
    localTimeSec: localT,
    inProgress,
    holdProgress,
    outProgress,
    xPct: baseX + xDelta,
    yPct: baseY + yDelta,
    widthPct,
    heightPct,
    scaleX,
    scaleY,
    rotationDeg,
    opacity,
    blurPx,
    trackingDeltaPx,
    trimStart: clamp(trimStart, 0, 1),
    trimEnd: clamp(trimEnd, 0, 1),
    trimOffset,
    maskProgress,
    morphProgress,
    sweepProgress,
    strokeWidthPx,
    fontSizeScale,
    textAlignOverride,
  };
}

export function evaluateMotionTitleScene(
  template: MotionTitleTemplate,
  aspectRatio: MotionTitleAspectRatio,
  timeSec: number,
  variantId?: string,
  options?: EvaluateSceneOptions
): EvaluatedMotionScene {
  const effectiveDuration =
    options?.userDurationSec && !template.adminLockedFields?.duration
      ? clamp(options.userDurationSec, 1, 30)
      : template.duration;
  const safeTime = clamp(timeSec, 0, Math.max(0.1, effectiveDuration));
  const variant = variantId
    ? template.allowedAnimationVariants.find((v) => v.id === variantId)
    : undefined;
  const speed = clamp(
    (variant?.speedMultiplier ?? 1) * (options?.userSpeedMultiplier ?? 1),
    0.4,
    2.5
  );

  const sortedLayers = [...template.layers].sort((a, b) => a.zIndex - b.zIndex);
  const rawEvaluated = sortedLayers.map((layer) =>
    evaluateLayerAtTime(
      layer,
      template,
      aspectRatio,
      safeTime,
      speed,
      variant?.inEasingOverride,
      variant?.outEasingOverride,
      options
    )
  );

  // Propagate group transforms, opacity, and visibility to grouped children
  const byId = new Map(rawEvaluated.map((ev) => [ev.layer.id, ev]));
  const evaluated = rawEvaluated.map((ev) => {
    const groupId = ev.layer.groupId;
    if (!groupId) return ev;
    const parentEv = byId.get(groupId);
    if (!parentEv || parentEv.layer.type !== 'group') return ev;

    const parentOverride = parentEv.layer.aspectOverrides?.[aspectRatio];
    const parentRestX = parentOverride?.x ?? parentEv.layer.position.x;
    const parentRestY = parentOverride?.y ?? parentEv.layer.position.y;
    const parentRestRot = parentEv.layer.rotation ?? 0;

    const relX = ev.xPct - parentRestX;
    const relY = ev.yPct - parentRestY;
    const groupRotDelta = parentEv.rotationDeg - parentRestRot;
    const rad = (groupRotDelta * Math.PI) / 180;
    const scaledX = relX * parentEv.scaleX;
    const scaledY = relY * parentEv.scaleY;
    const rotX = scaledX * Math.cos(rad) - scaledY * Math.sin(rad);
    const rotY = scaledX * Math.sin(rad) + scaledY * Math.cos(rad);

    return {
      ...ev,
      visible: ev.visible && parentEv.visible,
      xPct: parentEv.xPct + rotX,
      yPct: parentEv.yPct + rotY,
      scaleX: ev.scaleX * parentEv.scaleX,
      scaleY: ev.scaleY * parentEv.scaleY,
      rotationDeg: ev.rotationDeg + groupRotDelta,
      opacity: clamp(ev.opacity * parentEv.opacity, 0, 1),
    };
  });

  return {
    template,
    aspectRatio,
    timeSec: safeTime,
    durationSec: effectiveDuration,
    layers: evaluated,
  };
}
