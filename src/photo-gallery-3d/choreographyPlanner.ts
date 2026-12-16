import * as THREE from 'three';
import {
  AdaptiveCompositionMetrics,
  computeAdaptiveCompositionMetrics,
} from './adaptiveComposition';
import { resolveConfiguredDimensions } from './canvasSizing';
import { resolveEffectiveCardAspect } from './framingMath';
import { Gallery3DConfig, Gallery3DTemplateId, Gallery3DUploadedPhoto } from './types';

export interface PlannedPhotoNode {
  index: number;
  photoId: string;
  isHero: boolean;
  aspect: number; // width / height
  baseWidth: number;
  baseHeight: number;
  basePos: THREE.Vector3;
  baseRot: THREE.Euler;
  enterStart: number; // normalized [0..1]
  enterEnd: number;
  focusCenter: number; // normalized [0..1] peak attention moment
  focusHalfSpan: number;
  clusterIndex: number;
}

export interface CameraKeyframe {
  t: number; // normalized 0..1
  pos: THREE.Vector3;
  lookAt: THREE.Vector3;
  fovOffset?: number;
}

export interface Gallery3DChoreographyPlan {
  templateId: Gallery3DTemplateId;
  durationSec: number;
  heroIndex: number;
  fovDeg: number;
  adaptive: AdaptiveCompositionMetrics;
  nodes: PlannedPhotoNode[];
  cameraTrack: CameraKeyframe[];
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function resolveCardDimensionsForTemplate(
  photo: Gallery3DUploadedPhoto,
  config: Gallery3DConfig,
  baseScale: number,
  templateId?: Gallery3DTemplateId,
  adaptive?: AdaptiveCompositionMetrics
): { width: number; height: number } {
  const targetAspect = resolveEffectiveCardAspect(photo, config, templateId);
  const scaleMod = adaptive ? adaptive.cardScaleFactor : 1.0;

  // Keep consistent visual area regardless of landscape, portrait, square, or panorama,
  // while scaling cleanly to match canvas frustum height/width bounds.
  const targetArea = 3.1 * baseScale * baseScale * scaleMod * scaleMod;
  let width = Math.sqrt(targetArea * targetAspect);
  let height = width / targetAspect;

  // Enforce hard frustum-safe bounds so ultra-panoramic photos on narrow vertical banners
  // or ultra-tall photos on wide banners never clip outside camera height/width.
  if (adaptive) {
    const maxW = adaptive.halfWAtNominal * 1.48 * Math.max(0.85, baseScale);
    const maxH = adaptive.halfHAtNominal * 1.42 * Math.max(0.85, baseScale);
    if (width > maxW) {
      const k = maxW / width;
      width *= k;
      height *= k;
    }
    if (height > maxH) {
      const k = maxH / height;
      width *= k;
      height *= k;
    }
  }

  return { width, height };
}

function resolveCardDimensions(
  photo: Gallery3DUploadedPhoto,
  config: Gallery3DConfig,
  baseScale: number,
  templateId?: Gallery3DTemplateId,
  adaptive?: AdaptiveCompositionMetrics
): { width: number; height: number } {
  return resolveCardDimensionsForTemplate(photo, config, baseScale, templateId, adaptive);
}

/**
 * Deterministic collision pass ensuring photos in spatial templates never intersect each other
 * unintentionally when density/scale increase or when photo count scales from 5 to 30+.
 */
function resolveSpatialCollisions(nodes: PlannedPhotoNode[], minPad: number): void {
  const count = nodes.length;
  for (let pass = 0; pass < 3; pass += 1) {
    for (let i = 0; i < count; i += 1) {
      for (let j = i + 1; j < count; j += 1) {
        const a = nodes[i];
        const b = nodes[j];
        const minDist =
          (Math.max(a.baseWidth, a.baseHeight) + Math.max(b.baseWidth, b.baseHeight)) *
            0.46 +
          minPad;
        const dx = b.basePos.x - a.basePos.x;
        const dy = b.basePos.y - a.basePos.y;
        const dz = b.basePos.z - a.basePos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const push = (minDist - dist) * 0.5;
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;
          a.basePos.x -= nx * push;
          a.basePos.y -= ny * push;
          a.basePos.z -= nz * push;
          b.basePos.x += nx * push;
          b.basePos.y += ny * push;
          b.basePos.z += nz * push;
        }
      }
    }
  }
}

/**
 * Applies overlayZoneMode camera framing bias cleanly across camera track keyframes
 * so left_focus / right_focus / top_band / bottom_band preserve empty overlay space
 * on the opposite side of the canvas without distorting 3D objects.
 */
function applyOverlayZoneCameraBias(
  cameraTrack: CameraKeyframe[],
  adaptive: AdaptiveCompositionMetrics
): void {
  if (Math.abs(adaptive.zoneBiasX) < 0.005 && Math.abs(adaptive.zoneBiasY) < 0.005) {
    return;
  }
  const shiftRight = new THREE.Vector3();
  const shiftUp = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const tanHalfFov = Math.tan((adaptive.fovDeg * Math.PI) / 360);

  for (const kf of cameraTrack) {
    fwd.subVectors(kf.lookAt, kf.pos);
    const dist = Math.max(2.5, fwd.length());
    if (dist < 0.001) continue;
    fwd.divideScalar(dist);
    shiftRight.crossVectors(fwd, worldUp);
    if (shiftRight.lengthSq() < 0.0001) {
      shiftRight.set(1, 0, 0);
    } else {
      shiftRight.normalize();
    }
    shiftUp.crossVectors(shiftRight, fwd).normalize();

    const halfH = Math.min(dist, adaptive.nominalDist * 1.35) * tanHalfFov;
    const halfW = halfH * adaptive.aspect;
    // Negative zoneBiasX (push visual objects left) -> pan camera right
    const dx = -adaptive.zoneBiasX * halfW;
    const dy = -adaptive.zoneBiasY * halfH;

    kf.pos.addScaledVector(shiftRight, dx).addScaledVector(shiftUp, dy);
    kf.lookAt.addScaledVector(shiftRight, dx).addScaledVector(shiftUp, dy);
  }
}

export function buildChoreographyPlan(
  templateId: Gallery3DTemplateId,
  photos: Gallery3DUploadedPhoto[],
  inputConfig: Gallery3DConfig,
  canvasWidth?: number,
  canvasHeight?: number
): Gallery3DChoreographyPlan {
  const config: Gallery3DConfig =
    inputConfig.activeTemplateId === templateId
      ? inputConfig
      : { ...inputConfig, activeTemplateId: templateId };
  const activePhotos =
    config.photoCountLimit > 0 ? photos.slice(0, config.photoCountLimit) : photos;
  const n = Math.max(1, activePhotos.length);

  let heroIndex = activePhotos.findIndex((p) => p.id === config.heroPhotoId);
  if (heroIndex < 0) {
    heroIndex = 0;
  }

  const resolvedDims = resolveConfiguredDimensions(config, '1080p');
  const effW = Math.max(120, Math.round(canvasWidth ?? resolvedDims.width));
  const effH = Math.max(120, Math.round(canvasHeight ?? resolvedDims.height));
  const adaptive = computeAdaptiveCompositionMetrics(effW, effH, n, config);

  const spacing = clamp(config.photoSpacing, 0.5, 2.0);
  const density = clamp(config.photoDensity, 0.5, 1.8);
  const scale = clamp(config.photoScale, 0.6, 1.6);
  const depthFactor = clamp(config.spaceDepth, 0.5, 2.0);
  const camLevel = clamp(config.cameraMotionLevel, 0.2, 1.8);

  const isWideBanner = adaptive.layoutGroup === 'wide_banner';
  const isVerticalGroup =
    adaptive.layoutGroup === 'vertical_banner' || adaptive.layoutGroup === 'portrait';
  const ratioCamZScale = adaptive.camDistScale;

  const nodes: PlannedPhotoNode[] = [];
  const cameraTrack: CameraKeyframe[] = [];

  const effectiveSpacing = (spacing / Math.sqrt(density)) * (1 + (scale - 1) * 0.45);
  const tanHalfFov = Math.tan((adaptive.fovDeg * Math.PI) / 360);

  if (templateId === 'A1_infinite_tunnel') {
    // Wide banner: wide lateral corridor with multiple visible flanking panels & horizontal weave
    // Vertical banner: staggered vertical heights along deeper narrow corridor
    const stepZ =
      (isWideBanner ? 2.75 : isVerticalGroup ? 3.8 : 3.55) *
      effectiveSpacing *
      depthFactor;
    const laneX =
      (isWideBanner
        ? clamp(adaptive.halfWAtNominal * 0.52, 2.6, 5.2)
        : isVerticalGroup
        ? clamp(adaptive.halfWAtNominal * 0.56, 1.15, 2.1)
        : 2.55) *
      (0.85 + spacing * 0.15);

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * 0.96,
        templateId,
        adaptive
      );
      const isLeft = i % 2 === 0;
      const x = (isLeft ? -1 : 1) * (laneX + (i % 3 === 1 ? (isWideBanner ? 0.45 : 0.2) : 0));
      const yBase = isWideBanner
        ? i % 2 === 0
          ? 0.16
          : -0.08
        : isVerticalGroup
        ? (i % 3 === 0 ? 0.62 : i % 3 === 1 ? -0.45 : 0.12) * adaptive.spreadYScale * 0.72
        : (i % 3 === 0 ? 0.28 : i % 3 === 1 ? -0.14 : 0.08) + 0.12;
      const z = -i * stepZ;
      const focusCenter = (i + 0.45) / (n + 0.4);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero: i === heroIndex,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(x, yBase, z),
        baseRot: new THREE.Euler(0, isLeft ? (isWideBanner ? 0.34 : 0.44) : isWideBanner ? -0.34 : -0.44, 0),
        enterStart: clamp(focusCenter - 0.3, 0, 0.8),
        enterEnd: clamp(focusCenter - 0.1, 0.05, 0.9),
        focusCenter,
        focusHalfSpan: Math.max(0.08, 1.1 / Math.max(3, n)),
        clusterIndex: i,
      });
    }

    const samples = Math.max(8, n + 2);
    for (let k = 0; k <= samples; k += 1) {
      const t = k / samples;
      const zCam = (isWideBanner ? 5.2 : 4.6) - t * (n * stepZ + 1.4);
      const weaveAmp = isWideBanner ? 0.95 : isVerticalGroup ? 0.32 : 0.55;
      const weave = Math.sin(t * Math.PI * Math.max(2, n * 0.65)) * weaveAmp * camLevel;
      const bobAmp = isWideBanner ? 0.08 : isVerticalGroup ? 0.35 : 0.16;
      const bob = Math.cos(t * Math.PI * 3) * bobAmp * camLevel;
      cameraTrack.push({
        t,
        pos: new THREE.Vector3(
          weave * 0.55,
          (isWideBanner ? 0.12 : 0.22) + bob,
          zCam * ratioCamZScale * 0.95 + (1 - ratioCamZScale) * 2
        ),
        lookAt: new THREE.Vector3(weave * 1.15, isWideBanner ? 0.06 : 0.15, zCam - 5.2),
      });
    }
  } else if (templateId === 'A2_orbit_cinematic') {
    const outerIndices = activePhotos.map((_, i) => i).filter((i) => i !== heroIndex);
    const arcCount = Math.max(1, outerIndices.length);
    const baseRadius = (4.3 + Math.min(2.6, n * 0.16)) * effectiveSpacing * depthFactor;
    // Elliptical stretch for wide banners so side panels fill wide horizontal space cleanly
    const radiusX = isWideBanner
      ? baseRadius * 1.38
      : isVerticalGroup
      ? baseRadius * 0.82
      : baseRadius;
    const radiusZ = isWideBanner
      ? baseRadius * 0.78
      : isVerticalGroup
      ? baseRadius * 0.92
      : baseRadius;

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero ? 1.12 : 0.92),
        templateId,
        adaptive
      );

      if (isHero) {
        nodes.push({
          index: i,
          photoId: p.id,
          isHero: true,
          aspect: width / height,
          baseWidth: width,
          baseHeight: height,
          basePos: new THREE.Vector3(0, isWideBanner ? 0.12 : 0.35, 0),
          baseRot: new THREE.Euler(0, 0, 0),
          enterStart: 0,
          enterEnd: 0.14,
          focusCenter: 0.92,
          focusHalfSpan: 0.14,
          clusterIndex: 0,
        });
      } else {
        const ringIdx = outerIndices.indexOf(i);
        const angle = (ringIdx / arcCount) * Math.PI * 2;
        const x = Math.sin(angle) * radiusX;
        const z = Math.cos(angle) * radiusZ;
        const y = isWideBanner
          ? Math.sin(ringIdx * 1.3) * 0.16 + 0.12
          : isVerticalGroup
          ? Math.sin(ringIdx * 1.4) * 0.78 + 0.3
          : Math.sin(ringIdx * 1.3) * 0.45 + 0.28;
        const focusCenter = clamp((ringIdx + 0.5) / (arcCount + 1.2), 0.06, 0.84);

        nodes.push({
          index: i,
          photoId: p.id,
          isHero: false,
          aspect: width / height,
          baseWidth: width,
          baseHeight: height,
          basePos: new THREE.Vector3(x, y, z),
          baseRot: new THREE.Euler(0, Math.atan2(x, z), 0),
          enterStart: clamp(focusCenter - 0.2, 0, 0.8),
          enterEnd: clamp(focusCenter - 0.06, 0.04, 0.9),
          focusCenter,
          focusHalfSpan: Math.max(0.08, 0.85 / Math.max(3, arcCount)),
          clusterIndex: ringIdx + 1,
        });
      }
    }

    const orbitSegs = Math.max(12, n * 2);
    for (let k = 0; k <= orbitSegs; k += 1) {
      const t = k / orbitSegs;
      if (t <= 0.82) {
        const localT = t / 0.82;
        const theta = localT * Math.PI * 1.85 * camLevel;
        const camRX = (radiusX + 4.0) * ratioCamZScale;
        const camRZ = (radiusZ + 4.4) * ratioCamZScale;
        const camY = isWideBanner
          ? 0.42 + Math.sin(localT * Math.PI * 2) * 0.16 * camLevel
          : 1.05 + Math.sin(localT * Math.PI * 2) * 0.42 * camLevel;
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(Math.sin(theta) * camRX, camY, Math.cos(theta) * camRZ),
          lookAt: new THREE.Vector3(
            Math.sin(theta) * radiusX * 0.35,
            isWideBanner ? 0.15 : 0.32,
            Math.cos(theta) * radiusZ * 0.35
          ),
        });
      } else {
        const finT = (t - 0.82) / 0.18;
        const theta = 1.85 * Math.PI * camLevel * (1 - finT * 0.35);
        const startRX = (radiusX + 4.0) * ratioCamZScale;
        const startRZ = (radiusZ + 4.4) * ratioCamZScale;
        const endR = (isWideBanner ? 4.8 : 3.85) * ratioCamZScale;
        const rNowX = startRX + (endR - startRX) * finT;
        const rNowZ = startRZ + (endR - startRZ) * finT;
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(
            Math.sin(theta) * rNowX * (1 - finT * 0.85),
            (isWideBanner ? 0.42 : 1.05) - finT * (isWideBanner ? 0.25 : 0.65),
            Math.cos(theta) * rNowZ * (1 - finT * 0.2) + finT * endR * 0.3
          ),
          lookAt: new THREE.Vector3(0, isWideBanner ? 0.12 : 0.35, 0),
        });
      }
    }
  } else if (templateId === 'A3_floating_panels') {
    const zStep = (isWideBanner ? 2.1 : 2.75) * effectiveSpacing * depthFactor;
    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero ? 1.1 : 0.96),
        templateId,
        adaptive
      );
      const layerSignX = i % 2 === 0 ? -1 : 1;
      const spreadX =
        (isWideBanner
          ? clamp(adaptive.halfWAtNominal * 0.72, 2.8, 5.4)
          : isVerticalGroup
          ? clamp(adaptive.halfWAtNominal * 0.55, 1.0, 1.7)
          : 2.2) * spacing;
      const x =
        isHero && i === n - 1
          ? 0
          : layerSignX * (0.78 + (i % 3) * 0.5) * (spreadX * 0.62);
      const y = isWideBanner
        ? ((i % 3) - 1) * 0.26 + 0.08
        : isVerticalGroup
        ? ((i % 4) - 1.5) * 0.82 * adaptive.spreadYScale * 0.68 + 0.25
        : ((i % 4) - 1.5) * 0.58 + 0.25;
      const z = -i * zStep;
      const focusCenter = (i + 0.45) / (n + 0.5);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(x, y, z),
        baseRot: new THREE.Euler(
          ((i % 3) - 1) * (isWideBanner ? 0.04 : 0.09),
          layerSignX * (isWideBanner ? -0.15 : -0.22),
          ((i % 5) - 2) * 0.025
        ),
        enterStart: clamp(focusCenter - 0.26, 0, 0.82),
        enterEnd: clamp(focusCenter - 0.05, 0.06, 0.92),
        focusCenter,
        focusHalfSpan: Math.max(0.08, 1.0 / Math.max(3, n)),
        clusterIndex: Math.floor(i / 3),
      });
    }
    resolveSpatialCollisions(nodes, 0.32 * spacing * adaptive.cardScaleFactor);

    for (let k = 0; k <= n + 2; k += 1) {
      const t = k / (n + 2);
      const nodeIdx = Math.min(n - 1, Math.floor(t * n));
      const targetNode = nodes[nodeIdx];
      const pullFinale = t > 0.84 ? (t - 0.84) / 0.16 : 0;
      const camZ =
        targetNode.basePos.z + ((isWideBanner ? 5.2 : 4.4) + pullFinale * 3.8) * ratioCamZScale;
      const camX =
        targetNode.basePos.x * (isWideBanner ? 0.62 : 1 - pullFinale * 0.7) +
        Math.sin(t * Math.PI * 2.2) * (isWideBanner ? 1.2 : 0.85) * camLevel;
      const camY =
        targetNode.basePos.y * 0.7 +
        Math.cos(t * Math.PI * 2) * (isWideBanner ? 0.14 : 0.32) * camLevel +
        pullFinale * (isWideBanner ? 0.15 : 0.35);
      cameraTrack.push({
        t,
        pos: new THREE.Vector3(camX, camY, camZ),
        lookAt: new THREE.Vector3(
          targetNode.basePos.x * (1 - pullFinale * 0.85),
          targetNode.basePos.y * 0.8,
          targetNode.basePos.z - pullFinale * 1.8
        ),
      });
    }
  } else if (templateId === 'B1_corporate_wall') {
    const rows = adaptive.preferredRows;
    const cols = adaptive.preferredCols;
    const gapX =
      (isWideBanner ? 2.45 : isVerticalGroup ? 2.15 : 2.65) *
      effectiveSpacing *
      adaptive.cardScaleFactor;
    const gapY =
      (isWideBanner ? 1.95 : isVerticalGroup ? 2.25 : 2.15) *
      effectiveSpacing *
      adaptive.cardScaleFactor;

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero ? 1.05 : 0.94),
        templateId,
        adaptive
      );
      // On vertical banners arrange row-by-row (top to bottom); on wide/landscape column-by-column
      const col = isVerticalGroup ? i % cols : Math.floor(i / rows);
      const row = isVerticalGroup ? Math.floor(i / cols) : i % rows;
      const x = (col - (cols - 1) * 0.5) * gapX;
      const y = ((rows - 1) * 0.5 - row) * gapY + (isWideBanner ? 0.06 : 0.2);
      const focusCenter = (i + 0.5) / (n + 0.8);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(x, y, 0),
        baseRot: new THREE.Euler(0, 0, 0),
        enterStart: 0,
        enterEnd: 0.08,
        focusCenter,
        focusHalfSpan: Math.max(0.06, 0.85 / Math.max(4, n)),
        clusterIndex: col,
      });
    }

    const totalWallW = Math.max(3.6, cols * gapX + 1.2);
    const totalWallH = Math.max(2.4, rows * gapY + 1.0);
    // Exact frustum solve so full wall fits cleanly inside ANY custom aspect ratio!
    const fitByW = totalWallW / Math.max(0.4, 2 * tanHalfFov * adaptive.aspect);
    const fitByH = totalWallH / Math.max(0.4, 2 * tanHalfFov);
    const wideDist = Math.max(fitByW, fitByH) * 1.16 + 1.2;
    const closeDist = clamp(4.6 * ratioCamZScale, 3.8, wideDist * 0.92);

    for (let k = 0; k <= n + 2; k += 1) {
      const t = k / (n + 2);
      if (t <= 0.84) {
        const localT = t / 0.84;
        const idx = Math.min(n - 1, Math.floor(localT * n));
        const target = nodes[idx];
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(
            target.basePos.x * (isWideBanner ? 0.82 : 0.9),
            target.basePos.y * 0.85 + 0.08,
            closeDist
          ),
          lookAt: new THREE.Vector3(target.basePos.x, target.basePos.y, 0),
        });
      } else {
        const finT = (t - 0.84) / 0.16;
        const last = nodes[n - 1];
        const centerY = isWideBanner ? 0.06 : 0.2;
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(
            last.basePos.x * (isWideBanner ? 0.82 : 0.9) * (1 - finT),
            (last.basePos.y * 0.85 + 0.08) * (1 - finT) + centerY * finT,
            closeDist + (wideDist - closeDist) * finT
          ),
          lookAt: new THREE.Vector3(last.basePos.x * (1 - finT), centerY, 0),
        });
      }
    }
  } else if (templateId === 'B2_exhibition_room') {
    const baysCount = 4;
    const bayRadius =
      (6.4 + Math.min(3.5, n * 0.15)) *
      effectiveSpacing *
      depthFactor *
      (isWideBanner ? 1.15 : isVerticalGroup ? 0.88 : 1.0);
    const bayAngles = isWideBanner
      ? [-Math.PI * 0.44, -Math.PI * 0.15, Math.PI * 0.15, Math.PI * 0.44]
      : isVerticalGroup
      ? [-Math.PI * 0.3, -Math.PI * 0.1, Math.PI * 0.1, Math.PI * 0.3]
      : [-Math.PI * 0.42, -Math.PI * 0.14, Math.PI * 0.14, Math.PI * 0.42];

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const bayIdx = Math.floor((i / n) * baysCount);
      const bayStart = Math.floor((bayIdx * n) / baysCount);
      const bayEnd = Math.floor(((bayIdx + 1) * n) / baysCount);
      const localCount = Math.max(1, bayEnd - bayStart);
      const localIdx = i - bayStart;
      const isBayCenter = localIdx === 0;

      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero || isBayCenter ? 1.06 : 0.82),
        templateId,
        adaptive
      );

      const bayYaw = bayAngles[bayIdx];
      const centerDist = bayRadius * 0.88;
      const wallCx = Math.sin(bayYaw) * centerDist;
      const wallCz = -Math.cos(bayYaw) * centerDist;

      const tangentX = Math.cos(bayYaw);
      const tangentZ = Math.sin(bayYaw);
      const offsetOrder =
        localIdx === 0 ? 0 : (localIdx % 2 === 1 ? -1 : 1) * Math.ceil(localIdx / 2);
      const slotSpan = isBayCenter
        ? 0
        : offsetOrder *
          (isWideBanner ? 2.4 : isVerticalGroup ? 1.45 : 2.15) *
          effectiveSpacing *
          adaptive.cardScaleFactor;
      const rowY = isWideBanner
        ? 0.16
        : isVerticalGroup && localCount > 1
        ? (localIdx % 2 === 0 ? 0.55 : -0.45)
        : localCount > 3 && localIdx >= 3
        ? localIdx % 2 === 0
          ? 1.35
          : -0.95
        : 0.35;
      const focusCenter = (bayIdx + 0.5) / (baysCount + 1);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero: isHero || isBayCenter,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(
          wallCx + tangentX * slotSpan,
          rowY,
          wallCz + tangentZ * slotSpan
        ),
        baseRot: new THREE.Euler(0, -bayYaw, 0),
        enterStart: 0,
        enterEnd: 0.08,
        focusCenter,
        focusHalfSpan: 0.14,
        clusterIndex: bayIdx,
      });
    }
    resolveSpatialCollisions(nodes, 0.25 * spacing * adaptive.cardScaleFactor);

    for (let b = 0; b < baysCount; b += 1) {
      const bayYaw = bayAngles[b];
      const wallDist = bayRadius * 0.88;
      const camDist = wallDist - 4.4 * ratioCamZScale;
      cameraTrack.push({
        t: b / (baysCount + 1),
        pos: new THREE.Vector3(
          Math.sin(bayYaw) * Math.max(0.5, camDist),
          isWideBanner ? 0.28 : 0.55,
          -Math.cos(bayYaw) * Math.max(0.5, camDist) + 1.2
        ),
        lookAt: new THREE.Vector3(
          Math.sin(bayYaw) * wallDist,
          isWideBanner ? 0.18 : 0.35,
          -Math.cos(bayYaw) * wallDist
        ),
      });
    }
    cameraTrack.push({
      t: 1,
      pos: new THREE.Vector3(
        0,
        isWideBanner ? 0.95 : 2.35,
        (bayRadius * 0.35 + 4.8) * ratioCamZScale
      ),
      lookAt: new THREE.Vector3(0, isWideBanner ? 0.15 : 0.25, -bayRadius * 0.55),
    });
  } else if (templateId === 'B3_corporate_journey') {
    const clusterSize = n <= 6 ? 2 : 3;
    const clusters = Math.ceil(n / clusterSize);
    const stepZ =
      (isWideBanner ? 4.4 : 6.2) * effectiveSpacing * depthFactor;

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const clusterIdx = Math.floor(i / clusterSize);
      const localIdx = i % clusterSize;
      const isClusterLead = localIdx === 0;
      const isHero = i === heroIndex || isClusterLead;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isClusterLead ? 1.08 : 0.84),
        templateId,
        adaptive
      );

      const curveAmpX = isWideBanner ? 4.2 : isVerticalGroup ? 1.15 : 2.4;
      const curveX = Math.sin(clusterIdx * 1.15) * curveAmpX * spacing;
      const localOffsetX = isVerticalGroup
        ? localIdx === 0
          ? 0
          : localIdx === 1
          ? -0.95 * spacing * adaptive.cardScaleFactor
          : 0.95 * spacing * adaptive.cardScaleFactor
        : localIdx === 0
        ? 0
        : localIdx === 1
        ? -(isWideBanner ? 2.4 : 1.95) * spacing * adaptive.cardScaleFactor
        : (isWideBanner ? 2.4 : 1.95) * spacing * adaptive.cardScaleFactor;
      const localOffsetY = isWideBanner
        ? localIdx === 0
          ? 0.12
          : localIdx === 1
          ? -0.06
          : 0.18
        : isVerticalGroup
        ? localIdx === 0
          ? 0.48
          : localIdx === 1
          ? -0.52
          : 0.95
        : localIdx === 0
        ? 0.35
        : localIdx === 1
        ? -0.1
        : 0.55;
      const z = -clusterIdx * stepZ - (localIdx === 0 ? 0 : 0.75);
      const clusterCenterT = (clusterIdx + 0.45) / (clusters + 0.75);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(curveX + localOffsetX, localOffsetY, z),
        baseRot: new THREE.Euler(0, localIdx === 1 ? 0.16 : localIdx === 2 ? -0.16 : 0, 0),
        enterStart: clamp(clusterCenterT - 0.18 + localIdx * 0.04, 0, 0.85),
        enterEnd: clamp(clusterCenterT - 0.05 + localIdx * 0.04, 0.05, 0.92),
        focusCenter: clusterCenterT,
        focusHalfSpan: Math.max(0.09, 0.65 / Math.max(2, clusters)),
        clusterIndex: clusterIdx,
      });
    }

    for (let c = 0; c < clusters; c += 1) {
      const curveAmpX = isWideBanner ? 4.2 : isVerticalGroup ? 1.15 : 2.4;
      const curveX = Math.sin(c * 1.15) * curveAmpX * spacing;
      const cz = -c * stepZ;
      cameraTrack.push({
        t: c / (clusters + 0.45),
        pos: new THREE.Vector3(
          curveX * 0.85,
          isWideBanner ? 0.25 : 0.48,
          cz + 4.8 * ratioCamZScale
        ),
        lookAt: new THREE.Vector3(curveX, isWideBanner ? 0.14 : 0.25, cz - 0.4),
      });
    }
    cameraTrack.push({
      t: 1,
      pos: new THREE.Vector3(
        0,
        isWideBanner ? 1.6 : 3.4,
        (isWideBanner ? 6.4 : 5.2) * ratioCamZScale
      ),
      lookAt: new THREE.Vector3(
        0,
        isWideBanner ? 0.1 : 0.2,
        -((clusters - 1) * stepZ) * 0.45
      ),
    });
  } else if (templateId === 'C1_spiral_universe') {
    const baseSpiralR = (3.4 + Math.min(2.0, n * 0.09)) * effectiveSpacing;
    const spiralRadiusX = isWideBanner
      ? baseSpiralR * 1.48
      : isVerticalGroup
      ? baseSpiralR * 0.78
      : baseSpiralR;
    const spiralRadiusZ = isWideBanner
      ? baseSpiralR * 0.82
      : isVerticalGroup
      ? baseSpiralR * 0.88
      : baseSpiralR;
    const heightSpan =
      (5.8 + Math.min(6.0, n * 0.42)) *
      depthFactor *
      (isWideBanner ? 0.42 : isVerticalGroup ? 1.25 : 1.0);

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero ? 1.12 : 0.92),
        templateId,
        adaptive
      );
      const frac = n <= 1 ? 0.5 : i / (n - 1);
      const theta = i * 0.88;
      const y = (frac - 0.5) * heightSpan;
      const mod = 0.85 + 0.2 * Math.sin(frac * Math.PI);
      const x = Math.cos(theta) * spiralRadiusX * mod;
      const z = Math.sin(theta) * spiralRadiusZ * mod;
      const focusCenter = clamp(frac * 0.82 + 0.04, 0.04, 0.86);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(x, y, z),
        baseRot: new THREE.Euler(0, Math.atan2(x, z), 0),
        enterStart: clamp(focusCenter - 0.24, 0, 0.82),
        enterEnd: clamp(focusCenter - 0.05, 0.05, 0.9),
        focusCenter,
        focusHalfSpan: Math.max(0.08, 0.95 / Math.max(3, n)),
        clusterIndex: i,
      });
    }

    const steps = Math.max(10, n + 2);
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      if (t <= 0.82) {
        const localT = t / 0.82;
        const theta = localT * Math.max(1, n - 1) * 0.88;
        const y = (localT - 0.5) * heightSpan;
        const camRX = (spiralRadiusX + 4.2) * ratioCamZScale;
        const camRZ = (spiralRadiusZ + 4.4) * ratioCamZScale;
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(
            Math.cos(theta) * camRX,
            y + (isWideBanner ? 0.16 : 0.4),
            Math.sin(theta) * camRZ
          ),
          lookAt: new THREE.Vector3(
            Math.cos(theta) * spiralRadiusX * 0.25,
            y,
            Math.sin(theta) * spiralRadiusZ * 0.25
          ),
        });
      } else {
        const finT = (t - 0.82) / 0.18;
        const endTheta = Math.max(1, n - 1) * 0.88 + finT * 0.45;
        const startRX = (spiralRadiusX + 4.2) * ratioCamZScale;
        const startRZ = (spiralRadiusZ + 4.4) * ratioCamZScale;
        const endRX = (spiralRadiusX + 8.6) * ratioCamZScale;
        const endRZ = (spiralRadiusZ + 9.2) * ratioCamZScale;
        const rx = startRX + (endRX - startRX) * finT;
        const rz = startRZ + (endRZ - startRZ) * finT;
        const y =
          0.5 * heightSpan * (1 - finT * 0.5) +
          finT * (isWideBanner ? 1.15 : 2.8);
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(Math.cos(endTheta) * rx, y, Math.sin(endTheta) * rz),
          lookAt: new THREE.Vector3(0, 0, 0),
        });
      }
    }
  } else if (templateId === 'C2_dynamic_grid') {
    const cols = adaptive.preferredCols;
    const rows = adaptive.preferredRows;
    const gapX =
      (isWideBanner ? 2.25 : isVerticalGroup ? 2.05 : 2.35) *
      effectiveSpacing *
      adaptive.cardScaleFactor;
    const gapY =
      (isWideBanner ? 1.88 : isVerticalGroup ? 2.15 : 2.05) *
      effectiveSpacing *
      adaptive.cardScaleFactor;

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero ? 1.08 : 0.92),
        templateId,
        adaptive
      );
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = (col - (cols - 1) * 0.5) * gapX;
      const y = ((rows - 1) * 0.5 - row) * gapY + (isWideBanner ? 0.06 : 0.15);
      const focusCenter = clamp(((i + 0.5) / n) * 0.78 + 0.06, 0.05, 0.84);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(x, y, 0),
        baseRot: new THREE.Euler(0, 0, 0),
        enterStart: 0.02 * (col + row) * 0.35,
        enterEnd: 0.12 + 0.02 * (col + row) * 0.35,
        focusCenter,
        focusHalfSpan: Math.max(0.07, 0.8 / Math.max(4, n)),
        clusterIndex: col % 2,
      });
    }

    const totalW = Math.max(3.6, cols * gapX + 1.0);
    const totalH = Math.max(2.4, rows * gapY + 0.9);
    const fitByW = totalW / Math.max(0.4, 2 * tanHalfFov * adaptive.aspect);
    const fitByH = totalH / Math.max(0.4, 2 * tanHalfFov);
    const overviewZ = Math.max(fitByW, fitByH) * 1.15 + 1.1;
    const centerY = isWideBanner ? 0.06 : 0.15;
    const panX = isWideBanner ? Math.max(1.8, totalW * 0.22) : 1.6;
    const panY = isWideBanner ? 0.25 : 0.8;

    cameraTrack.push(
      {
        t: 0,
        pos: new THREE.Vector3(-panX * camLevel, panY * 0.6, overviewZ * 0.85),
        lookAt: new THREE.Vector3(0, centerY, 0),
      },
      {
        t: 0.25,
        pos: new THREE.Vector3(panX * 1.15 * camLevel, -panY * 0.45, overviewZ * 0.72),
        lookAt: new THREE.Vector3(panX * 0.28, centerY, 0),
      },
      {
        t: 0.52,
        pos: new THREE.Vector3(-panX * camLevel, panY * 0.85, overviewZ * 0.68),
        lookAt: new THREE.Vector3(-panX * 0.25, centerY, 0),
      },
      {
        t: 0.78,
        pos: new THREE.Vector3(panX * 0.6 * camLevel, panY * 0.3, overviewZ * 0.82),
        lookAt: new THREE.Vector3(0, centerY, 0),
      },
      {
        t: 1.0,
        pos: new THREE.Vector3(0, centerY, overviewZ),
        lookAt: new THREE.Vector3(0, centerY, 0),
      }
    );
  } else {
    // C3_floating_universe: Multi-depth clusters flying through space, converging cleanly at finale
    const clusterCount = Math.max(2, Math.ceil(n / 4));
    const zSpan = (isWideBanner ? 13.5 : 16) * depthFactor * effectiveSpacing;

    for (let i = 0; i < n; i += 1) {
      const p = activePhotos[i];
      const isHero = i === heroIndex;
      const { width, height } = resolveCardDimensions(
        p,
        config,
        scale * (isHero ? 1.15 : 0.94),
        templateId,
        adaptive
      );
      const clusterIdx = Math.floor((i / n) * clusterCount);
      const goldenAngle = i * 2.3999632;
      const rad = (1.55 + (i % 4) * 0.92) * effectiveSpacing * adaptive.cardScaleFactor;
      const x = isHero ? 0 : Math.cos(goldenAngle) * rad * adaptive.spreadXScale;
      const y = isHero
        ? isWideBanner
          ? 0.08
          : 0.25
        : Math.sin(goldenAngle) * rad * 0.58 * adaptive.spreadYScale +
          (isWideBanner ? 0.06 : 0.15);
      const z = -((i / Math.max(1, n - 1)) * zSpan) * 0.85;
      const focusCenter = clamp(((i + 0.5) / n) * 0.8 + 0.04, 0.04, 0.86);

      nodes.push({
        index: i,
        photoId: p.id,
        isHero,
        aspect: width / height,
        baseWidth: width,
        baseHeight: height,
        basePos: new THREE.Vector3(x, y, z),
        baseRot: new THREE.Euler(
          Math.sin(i * 1.1) * (isWideBanner ? 0.06 : 0.12),
          Math.cos(i * 0.7) * 0.24,
          Math.sin(i * 0.5) * 0.06
        ),
        enterStart: clamp(focusCenter - 0.3, 0, 0.8),
        enterEnd: clamp(focusCenter - 0.06, 0.05, 0.9),
        focusCenter,
        focusHalfSpan: Math.max(0.08, 1.0 / Math.max(3, n)),
        clusterIndex: clusterIdx,
      });
    }
    resolveSpatialCollisions(nodes, 0.35 * spacing * adaptive.cardScaleFactor);

    const steps = Math.max(8, n + 2);
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps;
      if (t <= 0.82) {
        const localT = t / 0.82;
        const zCam = 4.8 * ratioCamZScale - localT * zSpan * 0.82;
        const cx =
          Math.sin(localT * Math.PI * 2.5) *
          (isWideBanner ? 1.9 : isVerticalGroup ? 0.75 : 1.35) *
          camLevel;
        const cy =
          Math.cos(localT * Math.PI * 2) *
            (isWideBanner ? 0.24 : isVerticalGroup ? 0.95 : 0.65) *
            camLevel +
          (isWideBanner ? 0.08 : 0.2);
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(cx, cy, zCam),
          lookAt: new THREE.Vector3(cx * 0.35, isWideBanner ? 0.08 : 0.15, zCam - 5.2),
        });
      } else {
        const finT = (t - 0.82) / 0.18;
        const startZ = 4.8 * ratioCamZScale - zSpan * 0.82;
        const targetZ = (isWideBanner ? 5.8 : 5.4) * ratioCamZScale;
        cameraTrack.push({
          t,
          pos: new THREE.Vector3(
            0,
            isWideBanner ? 0.12 : 0.3,
            startZ + (targetZ - startZ) * finT
          ),
          lookAt: new THREE.Vector3(0, isWideBanner ? 0.08 : 0.15, -2.5),
        });
      }
    }
  }

  applyOverlayZoneCameraBias(cameraTrack, adaptive);

  return {
    templateId,
    durationSec: Math.max(6, Math.min(60, config.totalDurationSec)),
    heroIndex,
    fovDeg: adaptive.fovDeg,
    adaptive,
    nodes,
    cameraTrack,
  };
}
