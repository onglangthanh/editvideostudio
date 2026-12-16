import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import { listCubeLutsFromDb } from '../project-manager/indexedDbStorage';
import {
  AdjustmentClip,
  AspectRatio,
  AudioClip,
  OverlayClip,
  ProjectState,
  TextClip,
  VideoClip,
} from '../types/studio';
import { getCachedBrandFontBuffers } from '../utils/brandFontRegistry';
import {
  hasActiveTextClipAnimation,
  renderOverlayToNormalizedPngBlob,
  renderTextClipToCroppedPngBlob,
} from '../utils/canvasOverlayRenderer';
import {
  SerializedMotionTitleImage,
  serializeMotionTitlePayloadImages,
} from '../motion-title-studio/engine/motionTitleRenderer';
import { getProjectDuration, roundTime } from '../utils/timecode';
import { resolveProjectExportFps } from '../utils/videoSpeedMath';
import { normalizeTransitionId } from '../transitions/transitionCatalog';
import { getLiveTransitionRegistry } from '../transitions/transitionClient';
import {
  clampTransitionDurationForCut,
  resolveClipTransitionSafely,
} from '../transitions/transitionPlanner';
import {
  EXPORT_PRESETS,
  EXPORT_RESOLUTION_SPECS,
  ExportMode,
  ExportResolutionPreset,
  PlannedAdjustmentLayer,
  PlannedAnimatedTextLayer,
  PlannedAudioSegment,
  PlannedOverlayLayer,
  PlannedSubtitleLayer,
  PlannedVideoOverlayLayer,
  PlannedVideoSegment,
  resolutionFromExportMode,
  SerializedBrandFont,
  SerializedCubeLut,
  SerializedMediaSource,
  TimelineRenderPlan,
} from './types';

function toEvenDimension(val: number): number {
  const rounded = Math.max(16, Math.round(val));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

export function resolveExportDimensions(
  aspectRatio: AspectRatio,
  modeOrResolution: ExportMode | ExportResolutionPreset
): { width: number; height: number } {
  const resId = resolutionFromExportMode(modeOrResolution);
  const spec = EXPORT_RESOLUTION_SPECS[resId];
  const longSide =
    modeOrResolution === 'fast' || modeOrResolution === 'balanced' || modeOrResolution === 'high'
      ? EXPORT_PRESETS[modeOrResolution].targetLongSide
      : spec.targetLongSide;
  const shortSide16x9 = toEvenDimension((longSide * 9) / 16);

  switch (aspectRatio) {
    case '9:16':
      return { width: shortSide16x9, height: toEvenDimension(longSide) };
    case '4:5': {
      const w = toEvenDimension(spec.squareSide);
      const h = toEvenDimension((w * 5) / 4);
      return { width: w, height: h };
    }
    case '1:1': {
      const squareSide = spec.squareSide;
      return { width: squareSide, height: squareSide };
    }
    case '16:9':
    default:
      return { width: toEvenDimension(longSide), height: shortSide16x9 };
  }
}

export interface PreparedTimelineBuild {
  plan: TimelineRenderPlan;
  mediaSources: SerializedMediaSource[];
  transferables: Transferable[];
}

export async function buildTimelineRenderPlan(
  project: ProjectState,
  modeOrResolution: ExportMode | ExportResolutionPreset,
  onStage?: (label: string, percent: number) => void,
  fpsOverride?: number
): Promise<PreparedTimelineBuild> {
  const targetResolution = resolutionFromExportMode(modeOrResolution);
  const resSpec = EXPORT_RESOLUTION_SPECS[targetResolution];
  const modePreset =
    modeOrResolution === 'fast' || modeOrResolution === 'balanced' || modeOrResolution === 'high'
      ? EXPORT_PRESETS[modeOrResolution]
      : null;

  const { width, height } = resolveExportDimensions(project.aspectRatio, modeOrResolution);
  const resolvedProjectFps = resolveProjectExportFps(project);
  const hasOpticalSlowMo = project.clips.some(
    (c) =>
      c.type === 'video' &&
      (c.speed ?? 1) < 0.98 &&
      (c.slowMotionMode ?? 'optical_flow') === 'optical_flow'
  );
  const baseFps = hasOpticalSlowMo
    ? resolvedProjectFps
    : modePreset?.fps ?? resSpec.fps;
  const fps =
    fpsOverride && Number.isFinite(fpsOverride)
      ? Math.max(24, Math.min(120, Math.round(fpsOverride)))
      : baseFps;
  const baseVideoBitrate = modePreset?.videoBitrate ?? resSpec.videoBitrate;
  const videoBitrate =
    fps > 60
      ? Math.round(baseVideoBitrate * 1.65)
      : fps >= 48
      ? Math.round(baseVideoBitrate * 1.35)
      : baseVideoBitrate;
  const audioBitrate = modePreset?.audioBitrate ?? resSpec.audioBitrate;
  const totalDuration = Math.max(0.5, roundTime(getProjectDuration(project.clips)));

  const hiddenTrackIds = new Set(
    project.tracks.filter((t) => t.visible === false).map((t) => t.id)
  );
  const mutedTrackIds = new Set(
    project.tracks.filter((t) => t.muted).map((t) => t.id)
  );
  const videoTrackLockedMuted = project.tracks.some((t) => t.type === 'video' && t.muted);
  const trackRankMap = new Map<string, number>();
  project.tracks.forEach((t, idx) => trackRankMap.set(t.id, idx));

  const videoClips = project.clips
    .filter((c): c is VideoClip => c.type === 'video' && !hiddenTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime);

  const overlayClips = project.clips
    .filter((c): c is OverlayClip => c.type === 'overlay' && !hiddenTrackIds.has(c.trackId))
    .sort((a, b) => {
      const ra = trackRankMap.get(a.trackId) ?? 2;
      const rb = trackRankMap.get(b.trackId) ?? 2;
      if (ra !== rb) return rb - ra;
      return a.startTime - b.startTime;
    });

  const textClips = project.clips
    .filter((c): c is TextClip => c.type === 'text' && !hiddenTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime);

  const adjustmentClips = project.clips
    .filter(
      (c): c is AdjustmentClip =>
        c.type === 'adjustment' && !hiddenTrackIds.has(c.trackId)
    )
    .sort((a, b) => {
      const ra = trackRankMap.get(a.trackId) ?? 0;
      const rb = trackRankMap.get(b.trackId) ?? 0;
      if (ra !== rb) return rb - ra;
      return a.startTime - b.startTime;
    });

  const audioClips = project.clips
    .filter(
      (c): c is AudioClip =>
        c.type === 'audio' &&
        !hiddenTrackIds.has(c.trackId) &&
        !mutedTrackIds.has(c.trackId) &&
        !c.muted &&
        c.volume * (c.gain ?? 1) > 0.001
    )
    .sort((a, b) => a.startTime - b.startTime);

  const mediaMap = new Map(project.media.map((m) => [m.id, m]));
  const usedMediaIds = new Set<string>();
  const neededLutIds = new Set<string>();
  if (project.globalColor?.lut?.enabled && project.globalColor.lut.lutId) {
    neededLutIds.add(project.globalColor.lut.lutId);
  }

  // 1. Build contiguous video segments covering [0, totalDuration]
  const videoSegments: PlannedVideoSegment[] = [];
  const audioSegments: PlannedAudioSegment[] = [];
  let cursor = 0;
  let hasAnyTransitions = false;
  let prevWasClip = false;

  for (let idx = 0; idx < videoClips.length; idx++) {
    const vc = videoClips[idx];
    if (vc.lut?.enabled && vc.lut.lutId) {
      neededLutIds.add(vc.lut.lutId);
    }

    if (vc.startTime > cursor + 0.04) {
      const gapEnd = roundTime(vc.startTime);
      videoSegments.push({
        id: `gap_${idx}`,
        kind: 'gap',
        startTime: roundTime(cursor),
        endTime: gapEnd,
        duration: roundTime(gapEnd - cursor),
        inPoint: 0,
        outPoint: 0,
        sourceSpan: 0,
        loop: false,
        fit: 'contain',
        fadeIn: 0,
        fadeOut: 0,
        transitionIn: 'none',
        transitionDuration: 0,
        hasPrevAdjacentClip: false,
      });
      cursor = gapEnd;
      prevWasClip = false;
    }

    const minFrameDur = 1 / Math.max(1, fps);
    const effectiveStart = roundTime(cursor);
    const effectiveEnd = roundTime(
      Math.max(effectiveStart + minFrameDur, vc.startTime + vc.duration)
    );
    const effectiveDuration = roundTime(effectiveEnd - effectiveStart);

    const prevClip = idx > 0 ? videoClips[idx - 1] : null;
    const isAdjacentToPrev =
      prevWasClip &&
      prevClip !== null &&
      Math.abs(prevClip.startTime + prevClip.duration - vc.startTime) < 0.08;

    const safeClipTransition = resolveClipTransitionSafely(
      {
        transitionIn: normalizeTransitionId(vc.transitionIn) as VideoClip['transitionIn'],
        transitionDuration: vc.transitionDuration,
      },
      getLiveTransitionRegistry()
    );
    const clampedTransitionDur =
      isAdjacentToPrev &&
      prevClip &&
      safeClipTransition.allowed &&
      safeClipTransition.resolvedId !== 'hard_cut'
        ? clampTransitionDurationForCut(
            safeClipTransition.durationSec,
            prevClip.duration,
            effectiveDuration
          )
        : 0;
    const transitionActive = isAdjacentToPrev && clampedTransitionDur >= 0.1;
    const resolvedSegmentTransitionIn: VideoClip['transitionIn'] = transitionActive
      ? (safeClipTransition.resolvedId as VideoClip['transitionIn'])
      : 'none';
    if (transitionActive) hasAnyTransitions = true;

    const effectCfg =
      vc.effectConfig ??
      (vc.effectPreset && vc.effectPreset !== 'none'
        ? { preset: vc.effectPreset, intensity: 0.65, speed: 1 }
        : undefined);

    if (vc.backgroundColor && !vc.mediaId) {
      videoSegments.push({
        id: vc.id,
        kind: 'solid',
        clipId: vc.id,
        startTime: effectiveStart,
        endTime: effectiveEnd,
        duration: effectiveDuration,
        inPoint: 0,
        outPoint: effectiveDuration,
        sourceSpan: effectiveDuration,
        loop: false,
        fit: vc.fit || 'cover',
        fadeIn: vc.fadeIn,
        fadeOut: vc.fadeOut,
        transitionIn: resolvedSegmentTransitionIn,
        transitionDuration: transitionActive ? clampedTransitionDur : 0,
        transitionOut: vc.transitionOut,
        transitionOutDuration: vc.transitionOutDuration,
        hasPrevAdjacentClip: isAdjacentToPrev,
        backgroundColor: vc.backgroundColor,
        x: vc.x,
        y: vc.y,
        widthPercent: vc.widthPercent,
        heightPercent: vc.heightPercent,
        rotation: vc.rotation,
        opacity: vc.opacity,
        colorAdjustments: vc.colorAdjustments,
        lut: vc.lut,
        effect: effectCfg,
      });
    } else if (vc.mediaId) {
      const asset = mediaMap.get(vc.mediaId);
      if (!asset || !asset.blob) {
        throw new Error(
          `Thiếu dữ liệu tệp nguồn "${asset?.name || vc.mediaId}". Vui lòng nhập lại tệp vào Media Library.`
        );
      }
      usedMediaIds.add(asset.id);
      const mediaType = asset.type === 'image' ? 'image' : 'video';
      const srcIn = Math.max(0, vc.inPoint);
      const srcOut = Math.max(srcIn + 0.1, vc.outPoint);
      const sourceSpan = roundTime(srcOut - srcIn);
      const speed = Math.max(0.25, Math.min(4, vc.speed ?? 1));
      const loopEnabled =
        Boolean(vc.loop) &&
        mediaType === 'video' &&
        effectiveDuration * speed > sourceSpan + 0.05;

      videoSegments.push({
        id: vc.id,
        kind: 'clip',
        clipId: vc.id,
        mediaId: asset.id,
        mediaType,
        startTime: effectiveStart,
        endTime: effectiveEnd,
        duration: effectiveDuration,
        inPoint: srcIn,
        outPoint: loopEnabled ? srcOut : Math.max(srcIn + effectiveDuration * speed, srcOut),
        sourceSpan,
        loop: loopEnabled,
        fit: vc.fit || 'cover',
        fadeIn: vc.fadeIn,
        fadeOut: vc.fadeOut,
        transitionIn: resolvedSegmentTransitionIn,
        transitionDuration: transitionActive ? clampedTransitionDur : 0,
        transitionOut: vc.transitionOut,
        transitionOutDuration: vc.transitionOutDuration,
        hasPrevAdjacentClip: isAdjacentToPrev,
        speed,
        slowMotionMode:
          speed < 0.98 ? vc.slowMotionMode ?? 'optical_flow' : undefined,
        sourceFps: asset.fps,
        x: vc.x,
        y: vc.y,
        scale: vc.scale,
        widthPercent: vc.widthPercent,
        heightPercent: vc.heightPercent,
        rotation: vc.rotation,
        opacity: vc.opacity,
        crop: vc.crop,
        sourceWidth: vc.sourceWidth ?? asset.width,
        sourceHeight: vc.sourceHeight ?? asset.height,
        colorAdjustments: vc.colorAdjustments,
        lut: vc.lut,
        effect: effectCfg,
      });

      if (
        mediaType === 'video' &&
        asset.hasAudio !== false &&
        !videoTrackLockedMuted &&
        !vc.muted &&
        vc.volume > 0.001
      ) {
        audioSegments.push({
          id: `va_${vc.id}`,
          mediaId: asset.id,
          sourceKind: 'video',
          startTime: effectiveStart,
          endTime: effectiveEnd,
          duration: effectiveDuration,
          inPoint: srcIn,
          sourceSpan,
          loop: loopEnabled,
          speed,
          volume: vc.volume,
          gain: 1,
          fadeIn: vc.fadeIn,
          fadeOut: vc.fadeOut,
          audioRole: 'voice',
        });
      }
    }

    cursor = effectiveEnd;
    prevWasClip = true;
  }

  if (cursor < totalDuration - 0.04) {
    videoSegments.push({
      id: 'gap_tail',
      kind: 'gap',
      startTime: roundTime(cursor),
      endTime: totalDuration,
      duration: roundTime(totalDuration - cursor),
      inPoint: 0,
      outPoint: 0,
      sourceSpan: 0,
      loop: false,
      fit: 'contain',
      fadeIn: 0,
      fadeOut: 0,
      transitionIn: 'none',
      transitionDuration: 0,
      hasPrevAdjacentClip: false,
    });
  }

  if (videoSegments.length === 0) {
    videoSegments.push({
      id: 'gap_empty',
      kind: 'gap',
      startTime: 0,
      endTime: totalDuration,
      duration: totalDuration,
      inPoint: 0,
      outPoint: 0,
      sourceSpan: 0,
      loop: false,
      fit: 'contain',
      fadeIn: 0,
      fadeOut: 0,
      transitionIn: 'none',
      transitionDuration: 0,
      hasPrevAdjacentClip: false,
    });
  }

  // 2. Audio track clips (Sound & Music)
  for (const ac of audioClips) {
    if (!ac.mediaId) continue;
    const asset = mediaMap.get(ac.mediaId);
    if (!asset?.blob) {
      throw new Error(
        `Thiếu dữ liệu âm thanh "${asset?.name || ac.mediaId}". Vui lòng nhập lại tệp.`
      );
    }
    usedMediaIds.add(asset.id);
    const startTime = roundTime(ac.startTime);
    const duration = roundTime(Math.max(0.05, ac.duration));
    const srcSpan = Math.max(0.1, roundTime((ac.outPoint || asset.duration) - (ac.inPoint || 0)));
    const shouldLoop = Boolean(ac.loop) && duration > srcSpan + 0.05;
    audioSegments.push({
      id: `aa_${ac.id}`,
      mediaId: asset.id,
      sourceKind: 'audio',
      startTime,
      endTime: roundTime(startTime + duration),
      duration,
      inPoint: Math.max(0, ac.inPoint),
      sourceSpan: shouldLoop ? srcSpan : duration,
      loop: shouldLoop,
      volume: ac.volume,
      gain: ac.gain ?? 1,
      fadeIn: ac.fadeIn,
      fadeOut: ac.fadeOut,
      duckingEnabled: ac.duckingEnabled,
      duckingAmount: ac.duckingAmount,
      audioRole: ac.audioRole ?? 'bgm',
    });
  }

  // 3. Pre-render Overlay and Text clips to transferable RGBA PNG buffers (and plan MOV/video overlays)
  onStage?.('Đang chuẩn bị lớp chữ tiếng Việt & logo thương hiệu...', 5);
  const overlayLayers: PlannedOverlayLayer[] = [];
  const videoOverlayLayers: PlannedVideoOverlayLayer[] = [];
  const animatedTextLayers: PlannedAnimatedTextLayer[] = [];
  const subtitleLayers: PlannedSubtitleLayer[] = [];
  const transferables: Transferable[] = [];

  for (const oc of overlayClips) {
    const asset = oc.mediaId ? mediaMap.get(oc.mediaId) : undefined;
    if (!asset?.blob) continue;

    if (asset.type === 'video') {
      usedMediaIds.add(asset.id);
      const startTime = roundTime(oc.startTime);
      const duration = roundTime(Math.max(0.1, oc.duration));
      const inPoint = Math.max(0, oc.inPoint || 0);
      const srcSpan = Math.max(0.1, roundTime((oc.outPoint || asset.duration || duration) - inPoint));
      videoOverlayLayers.push({
        id: oc.id,
        mediaId: asset.id,
        startTime,
        endTime: roundTime(startTime + duration),
        duration,
        inPoint,
        sourceSpan: srcSpan,
        loop: duration > srcSpan + 0.05,
        xPct: oc.x,
        yPct: oc.y,
        scalePct: oc.scale,
        rotation: oc.rotation ?? 0,
        fadeIn: oc.fadeIn,
        fadeOut: oc.fadeOut,
        opacity: oc.opacity ?? 1,
        blendMode: oc.blendMode,
      });
      continue;
    }

    const rendered = await renderOverlayToNormalizedPngBlob(asset.blob, oc, width, height);
    const pngBuffer = await rendered.blob.arrayBuffer();
    transferables.push(pngBuffer);
    overlayLayers.push({
      id: oc.id,
      kind: 'overlay',
      startTime: roundTime(oc.startTime),
      endTime: roundTime(oc.startTime + oc.duration),
      duration: roundTime(oc.duration),
      x: rendered.x,
      y: rendered.y,
      w: rendered.w,
      h: rendered.h,
      fadeIn: oc.fadeIn,
      fadeOut: oc.fadeOut,
      opacity: 1,
      pngBuffer,
    });
  }

  for (const tc of textClips) {
    if (tc.captionData) {
      subtitleLayers.push({
        id: tc.id,
        clip: tc,
      });
      continue;
    }
    if (hasActiveTextClipAnimation(tc)) {
      animatedTextLayers.push({
        id: tc.id,
        clip: tc,
      });
      continue;
    }
    const cropped = await renderTextClipToCroppedPngBlob(tc, width, height);
    const pngBuffer = await cropped.blob.arrayBuffer();
    transferables.push(pngBuffer);
    overlayLayers.push({
      id: tc.id,
      kind: 'text',
      startTime: roundTime(tc.startTime),
      endTime: roundTime(tc.startTime + tc.duration),
      duration: roundTime(tc.duration),
      x: cropped.x,
      y: cropped.y,
      w: cropped.w,
      h: cropped.h,
      fadeIn: tc.fadeIn,
      fadeOut: tc.fadeOut,
      opacity: 1,
      pngBuffer,
    });
  }

  const adjustmentLayers: PlannedAdjustmentLayer[] = adjustmentClips.map((ac) => {
    if (ac.lut?.enabled && ac.lut.lutId) {
      neededLutIds.add(ac.lut.lutId);
    }
    return {
      id: ac.id,
      startTime: roundTime(ac.startTime),
      endTime: roundTime(ac.startTime + ac.duration),
      duration: roundTime(ac.duration),
      opacity: ac.opacity ?? 1,
      fadeIn: ac.fadeIn ?? 0,
      fadeOut: ac.fadeOut ?? 0,
      gaussianBlur: ac.gaussianBlur ?? 0,
      colorAdjustments: ac.colorAdjustments,
      lut: ac.lut,
      effectConfig:
        ac.effectConfig ??
        (ac.effectPreset && ac.effectPreset !== 'none'
          ? { preset: ac.effectPreset, intensity: 0.65, speed: 1 }
          : undefined),
      affectText: ac.affectText,
    };
  });

  // 4. Serialize referenced 3D Cube LUTs and registered brand fonts
  const luts: SerializedCubeLut[] = [];
  if (neededLutIds.size > 0) {
    const storedLuts = await listCubeLutsFromDb().catch(() => []);
    const allLuts = [
      ...getBuiltInLutAssets(),
      ...storedLuts,
      ...(project.customLuts ?? []),
    ];
    for (const lutId of neededLutIds) {
      const found = allLuts.find((l) => l.id === lutId);
      if (found) {
        const dataBuffer = found.data.slice().buffer;
        transferables.push(dataBuffer);
        luts.push({
          id: found.id,
          size: found.size,
          domainMin: found.domainMin,
          domainMax: found.domainMax,
          dataBuffer,
        });
      }
    }
  }

  const brandFonts: SerializedBrandFont[] = [];
  if (animatedTextLayers.length > 0 || subtitleLayers.length > 0) {
    for (const f of getCachedBrandFontBuffers()) {
      transferables.push(f.buffer);
      brandFonts.push(f);
    }
  }

  const motionPayloads = animatedTextLayers
    .map((layer) => layer.clip.motionTitle)
    .filter((p): p is NonNullable<typeof p> => Boolean(p));
  const motionTitleImages: SerializedMotionTitleImage[] =
    motionPayloads.length > 0 ? await serializeMotionTitlePayloadImages(motionPayloads) : [];
  for (const img of motionTitleImages) {
    transferables.push(img.buffer);
  }

  // 5. Collect Blob references without copying media bytes into memory
  const mediaSources: SerializedMediaSource[] = [];
  for (const mediaId of usedMediaIds) {
    const asset = mediaMap.get(mediaId);
    if (!asset?.blob) continue;
    mediaSources.push({
      id: asset.id,
      name: asset.name,
      type: asset.type,
      mimeType: asset.mimeType,
      duration: asset.duration,
      width: asset.width,
      height: asset.height,
      blob: asset.blob,
    });
  }

  const estimatedVideoPackets = Math.ceil(totalDuration * fps * 1.5) + 120;
  const estimatedAudioPackets =
    audioSegments.length > 0
      ? Math.ceil(((totalDuration * 48000) / 512) * 1.5) + 400
      : 0;
  const estimatedOutputBytes = Math.round(
    ((videoBitrate + (audioSegments.length > 0 ? audioBitrate : 0)) / 8) *
      totalDuration *
      1.12
  );

  return {
    plan: {
      width,
      height,
      fps,
      targetResolution,
      videoBitrate,
      audioBitrate,
      estimatedVideoPackets,
      estimatedAudioPackets,
      estimatedOutputBytes,
      totalDuration,
      aspectRatio: project.aspectRatio,
      hasAnyAudio: audioSegments.length > 0,
      hasAnyTransitions,
      globalColor: project.globalColor,
      luts,
      videoSegments,
      overlayLayers,
      videoOverlayLayers,
      animatedTextLayers,
      subtitleLayers,
      adjustmentLayers,
      brandFonts,
      motionTitleImages,
      audioSegments,
    },
    mediaSources,
    transferables,
  };
}
