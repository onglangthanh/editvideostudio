import { computeFramedWindow } from './framingMath';
import {
  Gallery3DConfig,
  Gallery3DPhotoFitMode,
  Gallery3DUploadedPhoto,
  MontageTemplateBlueprint,
  PhotoFramingConfig,
} from './types';

export interface MontageSceneSlot {
  sceneIndex: number;
  photoIndex: number;
  photo: Gallery3DUploadedPhoto;
  isHero: boolean;
  isBurstStep: boolean;
  chapterIndex: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  holdStartSec: number;
  holdEndSec: number;
  transitionInSec: number;
  transitionOutSec: number;
  restPauseSec: number;
}

export interface MontageTimelinePlan {
  totalDurationSec: number;
  heroPhotoIndex: number;
  heroSceneIndex: number;
  scenes: MontageSceneSlot[];
  photos: Gallery3DUploadedPhoto[];
}

export interface MontagePlaybackEval {
  timeSec: number;
  normalizedTime: number; // 0..1
  activeScene: MontageSceneSlot;
  nextScene: MontageSceneSlot;
  prevScene: MontageSceneSlot;
  sceneLocalT: number; // 0..1 within active scene
  enterT: number; // 0..1 entrance progression
  holdT: number; // 0..1 hold window progression
  exitT: number; // 0..1 transition out to next scene
  inRestPause: boolean;
  beatPulse: number; // 0..1 rhythmic peak
}

export interface SafeDrawRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

export function easeOutExpo(t: number): number {
  const x = clamp01(t);
  return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
}

export function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/**
 * Distortion-free image/video placement math across mixed photo orientations
 * (landscape, portrait, square, panorama) inside any target box on 16:9, 9:16, or 1:1 canvases.
 */
export function resolveSafeMediaRect(
  srcWidth: number,
  srcHeight: number,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  fitMode: Gallery3DPhotoFitMode,
  zoom = 1,
  panX = 0, // -1 .. 1
  panY = 0, // -1 .. 1
  framing?: PhotoFramingConfig
): SafeDrawRect {
  if (framing) {
    const fw = computeFramedWindow(
      srcWidth,
      srcHeight,
      boxX,
      boxY,
      boxW,
      boxH,
      fitMode,
      framing,
      zoom,
      panX,
      panY
    );
    return {
      sx: fw.sx,
      sy: fw.sy,
      sw: fw.sw,
      sh: fw.sh,
      dx: fw.dx,
      dy: fw.dy,
      dw: fw.dw,
      dh: fw.dh,
    };
  }

  const swOrig = Math.max(1, srcWidth);
  const shOrig = Math.max(1, srcHeight);
  const srcAspect = swOrig / shOrig;
  const safeBoxW = Math.max(1, boxW);
  const safeBoxH = Math.max(1, boxH);
  const boxAspect = safeBoxW / safeBoxH;

  if (fitMode === 'fit') {
    // Letterbox/pillarbox inside target box with 0% pixel distortion
    let dw = safeBoxW;
    let dh = safeBoxH;
    if (srcAspect > boxAspect) {
      dh = safeBoxW / srcAspect;
    } else {
      dw = safeBoxH * srcAspect;
    }
    const dx = boxX + (safeBoxW - dw) * 0.5;
    const dy = boxY + (safeBoxH - dh) * 0.5;
    return { sx: 0, sy: 0, sw: swOrig, sh: shOrig, dx, dy, dw, dh };
  }

  // 'fill' or 'crop': cover target box cleanly using centered UV crop, zero stretching!
  const effectiveZoom = clamp(zoom, 1, 2.5);
  let cropW = swOrig;
  let cropH = shOrig;

  if (srcAspect > boxAspect) {
    cropH = shOrig;
    cropW = shOrig * boxAspect;
  } else {
    cropW = swOrig;
    cropH = swOrig / boxAspect;
  }

  if (fitMode === 'crop') {
    // Subtle extra safe zoom cushion in crop mode when subtle Ken Burns pan runs
    cropW /= effectiveZoom;
    cropH /= effectiveZoom;
  } else if (effectiveZoom > 1) {
    cropW /= effectiveZoom;
    cropH /= effectiveZoom;
  }

  const slackX = Math.max(0, swOrig - cropW);
  const slackY = Math.max(0, shOrig - cropH);
  const sx = clamp((swOrig - cropW) * 0.5 + panX * slackX * 0.45, 0, slackX);
  const sy = clamp((shOrig - cropH) * 0.5 + panY * slackY * 0.45, 0, slackY);

  return {
    sx,
    sy,
    sw: Math.max(1, cropW),
    sh: Math.max(1, cropH),
    dx: boxX,
    dy: boxY,
    dw: safeBoxW,
    dh: safeBoxH,
  };
}

/**
 * Builds an ordered list of photos placing the Hero photo at the template's
 * intended narrative climax (or opener/centerpiece) while keeping 3..50 photos clear.
 */
function arrangePhotosWithHeroTiming(
  rawPhotos: Gallery3DUploadedPhoto[],
  config: Gallery3DConfig,
  blueprint: MontageTemplateBlueprint
): { ordered: Gallery3DUploadedPhoto[]; heroSceneIndex: number; heroOrigIndex: number } {
  const limited =
    config.photoCountLimit > 0 ? rawPhotos.slice(0, config.photoCountLimit) : rawPhotos;
  const photos = limited.slice(0, 50);
  if (photos.length === 0) {
    return { ordered: [], heroSceneIndex: 0, heroOrigIndex: 0 };
  }

  const origHeroIdx = Math.max(
    0,
    photos.findIndex((p) => p.id === config.heroPhotoId)
  );
  const heroPhoto = photos[origHeroIdx];
  const others = photos.filter((_, idx) => idx !== origHeroIdx);

  const desiredRatio = clamp(
    config.heroTimingRatio ?? blueprint.timeline.heroTimingRatio,
    0.05,
    0.95
  );
  const targetSlot = clamp(
    Math.round(desiredRatio * Math.max(0, photos.length - 1)),
    0,
    Math.max(0, photos.length - 1)
  );

  const ordered: Gallery3DUploadedPhoto[] = [];
  let cursor = 0;
  for (let i = 0; i < photos.length; i += 1) {
    if (i === targetSlot) {
      ordered.push(heroPhoto);
    } else if (cursor < others.length) {
      ordered.push(others[cursor]);
      cursor += 1;
    }
  }

  return { ordered, heroSceneIndex: targetSlot, heroOrigIndex: origHeroIdx };
}

/**
 * Builds non-uniform scene pacing timeline tailored to the template's cadence
 * ('smooth', 'triplet', 'staccato', 'breath', 'burst', 'chaptered') and
 * user-tunable timing controls (totalDurationSec, holdTimeSec, transitionDurationSec, restPauseSec).
 */
export function buildMontageTimeline(
  rawPhotos: Gallery3DUploadedPhoto[],
  config: Gallery3DConfig,
  blueprint: MontageTemplateBlueprint
): MontageTimelinePlan {
  const totalDurationSec = clamp(config.totalDurationSec || 16, 6, 60);
  const { ordered, heroSceneIndex, heroOrigIndex } = arrangePhotosWithHeroTiming(
    rawPhotos,
    config,
    blueprint
  );

  if (ordered.length === 0) {
    return {
      totalDurationSec,
      heroPhotoIndex: 0,
      heroSceneIndex: 0,
      scenes: [],
      photos: [],
    };
  }

  const n = ordered.length;
  const speed = clamp(config.motionSpeed || 1, 0.5, 2.0);
  const baseHold = clamp(config.holdTimeSec ?? blueprint.timeline.holdTimeSec, 0.1, 4.0);
  const baseTrans = clamp(
    config.transitionDurationSec ?? blueprint.timeline.transitionDurationSec,
    0.1,
    2.0
  );
  const baseRest = clamp(config.restPauseSec ?? blueprint.timeline.restPauseSec, 0, 1.8);
  const cadence = blueprint.timeline.cadencePattern;

  // Assign non-uniform raw weights per scene based on template choreography
  const rawEntries = ordered.map((photo, idx) => {
    const isHero = idx === heroSceneIndex;
    let holdW = baseHold / speed;
    let transW = baseTrans / speed;
    let restW = baseRest / speed;
    let isBurstStep = false;

    if (cadence === 'triplet') {
      // Rhythmic 1-2-3 quick triplet bursts followed by an expressive long hold
      const mod = idx % 4;
      if (mod === 0 || mod === 1) {
        holdW *= 0.42;
        transW *= 0.55;
        restW = 0;
        isBurstStep = true;
      } else if (mod === 2) {
        holdW *= 0.55;
        transW *= 0.65;
        restW = 0;
        isBurstStep = true;
      } else {
        holdW *= 1.45;
        restW *= 1.25;
      }
    } else if (cadence === 'staccato') {
      // High-energy rapid cuts with occasional freeze-frame beat anchors
      const isAnchor = idx % 5 === 4 || isHero;
      holdW *= isAnchor ? 1.85 : 0.65;
      transW *= isAnchor ? 1.15 : 0.7;
      restW = isAnchor ? restW : 0;
      isBurstStep = !isAnchor;
    } else if (cadence === 'burst') {
      // Ramp faster in the middle, explosive impact on hero
      const pos = n > 1 ? idx / (n - 1) : 0;
      const curve = pos > 0.25 && pos < 0.75 ? 0.75 : 1.15;
      holdW *= curve;
      isBurstStep = curve < 0.9;
    } else if (cadence === 'breath') {
      // Luxury Editorial / Analog serene breathing rests
      holdW *= 1.15;
      restW *= 1.2;
    } else if (cadence === 'chaptered') {
      // Documentary / Contact Sheet structured sections with pauses on chapter starts
      const isChapterStart = idx % Math.max(2, Math.ceil(n / 3)) === 0;
      if (isChapterStart) {
        holdW *= 1.25;
        restW *= 1.35;
      }
    }

    if (isHero) {
      holdW *= 1.5;
      restW *= 1.2;
    }

    const totalRaw = Math.max(0.28, transW * 0.5 + holdW + restW + transW * 0.5);
    return { photo, idx, isHero, isBurstStep, holdW, transW, restW, totalRaw };
  });

  const rawSum = rawEntries.reduce((acc, s) => acc + s.totalRaw, 0);
  const scaleFactor = totalDurationSec / Math.max(0.01, rawSum);

  const chapterDiv = Math.max(2, Math.ceil(n / 4));
  let cursorSec = 0;
  const scenes: MontageSceneSlot[] = rawEntries.map((entry, idx) => {
    const durationSec =
      idx === n - 1
        ? Math.max(0.15, totalDurationSec - cursorSec)
        : entry.totalRaw * scaleFactor;
    const startSec = cursorSec;
    const endSec = startSec + durationSec;
    cursorSec = endSec;

    const scaledTrans = clamp(entry.transW * scaleFactor, 0.06, durationSec * 0.42);
    const scaledRest = clamp(entry.restW * scaleFactor, 0, durationSec * 0.25);
    const holdStartSec = startSec + scaledTrans * 0.5;
    const holdEndSec = Math.max(holdStartSec + 0.02, endSec - scaledTrans * 0.5 - scaledRest);

    return {
      sceneIndex: idx,
      photoIndex: idx,
      photo: entry.photo,
      isHero: entry.isHero,
      isBurstStep: entry.isBurstStep,
      chapterIndex: Math.floor(idx / chapterDiv) + 1,
      startSec,
      endSec,
      durationSec,
      holdStartSec,
      holdEndSec,
      transitionInSec: scaledTrans * 0.5,
      transitionOutSec: scaledTrans * 0.5,
      restPauseSec: scaledRest,
    };
  });

  return {
    totalDurationSec,
    heroPhotoIndex: heroOrigIndex,
    heroSceneIndex,
    scenes,
    photos: ordered,
  };
}

export function evaluateMontageAtTime(
  plan: MontageTimelinePlan,
  timeSec: number
): MontagePlaybackEval | null {
  const count = plan.scenes.length;
  if (count === 0) return null;

  const t = clamp(timeSec, 0, plan.totalDurationSec);
  let activeIdx = count - 1;
  for (let i = 0; i < count; i += 1) {
    const s = plan.scenes[i];
    if (t >= s.startSec && (t < s.endSec || i === count - 1)) {
      activeIdx = i;
      break;
    }
  }

  const active = plan.scenes[activeIdx];
  const prev = plan.scenes[(activeIdx - 1 + count) % count];
  const next = plan.scenes[(activeIdx + 1) % count];

  const sceneLocalT = clamp01((t - active.startSec) / Math.max(0.001, active.durationSec));
  const enterT = clamp01((t - active.startSec) / Math.max(0.001, active.transitionInSec));
  const holdT = clamp01(
    (t - active.holdStartSec) / Math.max(0.001, active.holdEndSec - active.holdStartSec)
  );
  const exitStart = active.endSec - active.transitionOutSec;
  const exitT = clamp01((t - exitStart) / Math.max(0.001, active.transitionOutSec));
  const inRestPause = t >= active.holdEndSec && t < exitStart;

  // Beat pulse peaks cleanly at the start of hold
  const beatPulse = Math.exp(-Math.pow((sceneLocalT - 0.14) * 5.2, 2));

  return {
    timeSec: t,
    normalizedTime: clamp01(t / Math.max(0.001, plan.totalDurationSec)),
    activeScene: active,
    nextScene: next,
    prevScene: prev,
    sceneLocalT,
    enterT,
    holdT,
    exitT,
    inRestPause,
    beatPulse,
  };
}
