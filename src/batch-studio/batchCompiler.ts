import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import { DEFAULT_TRACKS } from '../hooks/useProjectStore';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  BatchRhythmConfig,
  buildEffectiveOutroClips,
  buildIntroOrOutroClips,
} from '../music-sync/batchRhythmEngine';
import { compileCreativeIntroClips } from '../profile-system/introTemplateCompiler';
import {
  buildOverlayTemplateTextClip,
  isTemplateOverlayChoiceId,
} from '../profile-system/overlayTemplateResolver';
import {
  buildEditableMotionTitleClipFromUniversal,
  buildEditableTitleClipFromTemplate,
} from '../studio-shell/clipBuilderHelpers';
import { createDefaultTitleTemplatesFromPresets } from '../template-admin/lowerThirdPresets';
import { brandAssetToMediaAsset } from '../template-studio/templateEngine';
import type {
  AdjustmentClip,
  AudioClip,
  ColorAdjustments,
  LutReference,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  TimelineTrack,
  VideoClip,
} from '../types/studio';
import type {
  BrandLogoAsset,
  CubeLutAsset,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { getResolutionForAspectRatio, roundTime } from '../utils/timecode';
import { buildMainTrackSequence } from './batchMainTrackLayout';
import { buildMotionTitlePayloadFromOverlayItem } from './motionOverlayInstance';
import type { BatchOverlayLayerItem, BatchVideoItem } from './types';

export interface BatchVideoDurations {
  introDuration: number;
  bodyDuration: number;
  outroDuration: number;
  rawTotalDuration: number;
  totalDuration: number;
  musicCutClamped: boolean;
}

export function computeBatchVideoDurations(video: BatchVideoItem): BatchVideoDurations {
  const layout = buildMainTrackSequence(video);
  const introDuration = layout.introDuration;
  const bodyDuration = layout.bodyDuration;
  const outroDuration = layout.outroDuration;
  const rawTotalDuration = layout.rawTotalDuration;

  let totalDuration = rawTotalDuration;
  let musicCutClamped = false;
  if (
    video.music.enabled &&
    video.music.shortPolicy === 'cut_video' &&
    video.music.assetDurationSec > 0.5
  ) {
    const musicCap = roundTime(video.music.startTime + video.music.assetDurationSec);
    if (musicCap < rawTotalDuration - 0.05 && musicCap > introDuration + 0.5) {
      totalDuration = musicCap;
      musicCutClamped = true;
    }
  }

  return {
    introDuration,
    bodyDuration,
    outroDuration,
    rawTotalDuration,
    totalDuration: Math.max(0.5, totalDuration),
    musicCutClamped,
  };
}

export function resolveOverlayStartTime(
  ov: Pick<
    BatchOverlayLayerItem,
    'startTime' | 'durationSec' | 'startAnchor' | 'anchorOffsetSec' | 'endHandling'
  >,
  introDuration: number,
  bodyDuration: number,
  totalProjectDuration: number,
  hasOutro?: boolean
): number {
  const bodyEnd = introDuration + bodyDuration;
  const maxCeil =
    ov.endHandling === 'stop_before_outro' && hasOutro
      ? Math.max(0.5, bodyEnd)
      : Math.max(0.5, totalProjectDuration);
  let raw = ov.startTime || 0;
  if (ov.startAnchor === 'after_intro') {
    raw = introDuration + (ov.anchorOffsetSec ?? 0);
  } else if (ov.startAnchor === 'before_outro') {
    raw = bodyEnd - (ov.anchorOffsetSec ?? ov.durationSec ?? 0);
  }
  return roundTime(Math.max(0, Math.min(Math.max(0, maxCeil - 0.25), raw)));
}

export function resolveExtraClipStartTime(
  clip: Pick<TimelineClip, 'startTime' | 'duration' | 'batchAnchor'>,
  introDuration: number,
  bodyDuration: number,
  totalProjectDuration: number
): number {
  const bodyEnd = introDuration + bodyDuration;
  let raw = clip.startTime || 0;
  if (clip.batchAnchor?.mode === 'after_intro') {
    raw = introDuration + (clip.batchAnchor.offsetSec ?? 0);
  } else if (clip.batchAnchor?.mode === 'before_outro') {
    raw = bodyEnd - (clip.batchAnchor.offsetSec ?? clip.duration ?? 0);
  }
  return roundTime(
    Math.max(0, Math.min(Math.max(0, totalProjectDuration - 0.4), raw))
  );
}

export interface CompileIndependentVideoParams {
  video: BatchVideoItem;
  mediaById: Map<string, MediaAsset>;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allLuts: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  legacyConfigFallback?: BatchRhythmConfig;
}

export function compileBatchVideoToProject(
  params: CompileIndependentVideoParams
): {
  project: ProjectState;
  durations: BatchVideoDurations;
  warnings: string[];
} {
  const {
    video,
    mediaById,
    introPool,
    outroPool,
    musicPool,
    overlayPool,
    lutPool,
    allLuts,
    sharedConfig,
    brandLogos,
    titleTemplates,
  } = params;

  const warnings: string[] = [];
  const mediaCollector = new Map<string, MediaAsset>();
  const clips: TimelineClip[] = [];
  const durations = computeBatchVideoDurations(video);

  const defaultLogoObj =
    brandLogos.find((l) => l.isDefault) ?? brandLogos[0] ?? undefined;
  const defaultLogoMedia: MediaAsset | undefined = defaultLogoObj
    ? {
        id: `brandlogo_${defaultLogoObj.id}`,
        name: defaultLogoObj.name,
        type: 'image',
        mimeType: defaultLogoObj.mimeType || 'image/png',
        size: defaultLogoObj.size,
        duration: 5,
        width: defaultLogoObj.width,
        height: defaultLogoObj.height,
        thumbnailUrl: defaultLogoObj.objectUrl,
        objectUrl: defaultLogoObj.objectUrl,
        blob: defaultLogoObj.blob,
        createdAt: defaultLogoObj.createdAt,
        isBrandAsset: true,
      }
    : undefined;

  const brandAssetUrlMap = new Map<string, string>();
  for (const b of brandLogos) {
    if (b.objectUrl) brandAssetUrlMap.set(b.id, b.objectUrl);
  }

  const registerOverlaySlotAssets = (ov: BatchOverlayLayerItem) => {
    if (!ov.templateInstance) return;
    for (const val of Object.values(ov.templateInstance.imageSlotValues || {})) {
      if (val.mediaId && mediaById.has(val.mediaId)) {
        mediaCollector.set(val.mediaId, mediaById.get(val.mediaId)!);
      }
    }
  };

  const layout = buildMainTrackSequence(video);
  const bodyEndCeiling =
    durations.musicCutClamped
      ? Math.max(0.5, durations.totalDuration - durations.outroDuration)
      : Number.POSITIVE_INFINITY;

  let cursorTime = 0;
  let bodyEndTimestamp = 0;

  for (const seg of layout.segments) {
    if (seg.kind === 'intro') {
      const matchedIntroOpt = introPool.find((o) => o.choiceId === video.intro.choiceId) ?? null;
      const localIntroAsset = video.intro.localAssetId
        ? mediaById.get(video.intro.localAssetId)
        : undefined;

      const isTemplateIntroChoice =
        video.intro.choiceId.startsWith('tpl_title:') ||
        video.intro.choiceId.startsWith('tpl_motion:');
      const resolvedIntroSourceMode = isTemplateIntroChoice
        ? video.intro.choiceId.startsWith('tpl_title:')
          ? 'title_template'
          : 'motion_title'
        : video.intro.sourceMode;
      const resolvedIntroTplId =
        video.intro.choiceId.startsWith('tpl_title:')
          ? video.intro.choiceId.slice('tpl_title:'.length)
          : video.intro.titleTemplateId;
      const resolvedIntroMotionId =
        video.intro.choiceId.startsWith('tpl_motion:')
          ? video.intro.choiceId.slice('tpl_motion:'.length)
          : video.intro.motionTitleId;

      if (video.intro.mode === 'creative' || isTemplateIntroChoice) {
        const compiledIntro = compileCreativeIntroClips({
          intro: {
            enabled: true,
            pickMode: 'manual',
            sourceScope: 'library',
            choiceId: video.intro.choiceId,
            sourceMode: resolvedIntroSourceMode,
            titleTemplateId: resolvedIntroTplId,
            motionTitleId: resolvedIntroMotionId,
            headlineText: video.intro.headlineText,
            kickerText: video.intro.kickerText,
            subText: video.intro.subText,
            showLogo: video.intro.showLogo ?? true,
            durationOverrideSec: video.intro.durationSec,
            transitionType:
              (video.intro.transitionType as 'none' | 'fade' | 'dissolve' | 'slide') || 'fade',
          },
          introPool: matchedIntroOpt ? [matchedIntroOpt] : introPool,
          pickedOption: matchedIntroOpt,
          sharedConfig,
          defaultLogoMedia,
          titleTemplates,
          aspectRatio: video.aspectRatio,
          mediaCollector,
          startAt: cursorTime,
          idPrefix: `bv_${video.index}_intro`,
        });
        clips.push(...compiledIntro.clips);
        cursorTime = roundTime(cursorTime + (compiledIntro.duration || video.intro.durationSec));
      } else if (localIntroAsset) {
        mediaCollector.set(localIntroAsset.id, localIntroAsset);
        clips.push({
          id: `bv_${video.index}_intro_local`,
          trackId: 'track_video',
          type: 'video',
          name: `Intro: ${localIntroAsset.name}`,
          mediaId: localIntroAsset.id,
          startTime: roundTime(cursorTime),
          duration: roundTime(video.intro.durationSec),
          inPoint: 0,
          outPoint: roundTime(
            Math.min(localIntroAsset.duration || video.intro.durationSec, video.intro.durationSec)
          ),
          volume: localIntroAsset.type === 'video' ? 1 : 0,
          muted: localIntroAsset.type !== 'video',
          fit: 'cover',
          transitionIn: 'none',
          transitionDuration: 0,
          fadeIn: 0.2,
          fadeOut: 0,
          x: 50,
          y: 50,
          scale: 1,
          widthPercent: 100,
          heightPercent: 100,
          sourceWidth: localIntroAsset.width,
          sourceHeight: localIntroAsset.height,
          projectAspectRatio: video.aspectRatio,
        });
        cursorTime = roundTime(cursorTime + video.intro.durationSec);
      } else if (matchedIntroOpt) {
        const introClips = buildIntroOrOutroClips({
          opt: {
            ...matchedIntroOpt,
            duration: video.intro.durationSec,
          },
          startAt: cursorTime,
          aspectRatio: video.aspectRatio,
          sharedConfig,
          defaultLogoMedia,
          brandAssetToMedia: (b) => ({
            ...brandAssetToMediaAsset(b),
            duration: video.intro.durationSec,
          }),
          mediaCollector,
          idPrefix: `bv_${video.index}_intro`,
        });
        clips.push(...introClips);
        cursorTime = roundTime(cursorTime + video.intro.durationSec);
      } else {
        warnings.push(`Thiếu tài nguyên Intro "${video.intro.label}"`);
      }
      bodyEndTimestamp = cursorTime;
      continue;
    }

    if (seg.kind === 'scene') {
      if (cursorTime >= bodyEndCeiling - 0.05) continue;
      const sc = seg.scene;
      const i = seg.sceneIndex;
      const asset = sc.sourceAssetId ? mediaById.get(sc.sourceAssetId) : undefined;
      if (!asset) {
        warnings.push(`Cảnh #${i + 1} (${sc.sourceName}) bị thiếu footage nguồn`);
        continue;
      }
      mediaCollector.set(asset.id, asset);

      const allowedSlotDur = Math.min(sc.duration, Math.max(0.2, bodyEndCeiling - cursorTime));
      const dur = roundTime(Math.max(0.2, allowedSlotDur));
      const speed = Math.max(0.25, Math.min(4, sc.speed || 1));
      const srcSpan = Math.max(0.1, sc.outPoint - sc.inPoint);
      const neededSpan = roundTime(dur * speed);
      const isLoop = Boolean(sc.loop) || (asset.type === 'video' && neededSpan > srcSpan + 0.06);

      const vClip: VideoClip = {
        id: `bv_${video.index}_scene_${sc.sceneId}`,
        trackId: 'track_video',
        type: 'video',
        name: `${i + 1}. ${asset.name}`,
        mediaId: asset.id,
        startTime: roundTime(cursorTime),
        duration: dur,
        inPoint: roundTime(Math.max(0, sc.inPoint)),
        outPoint: isLoop
          ? roundTime(Math.min(asset.duration || sc.outPoint, sc.outPoint))
          : roundTime(Math.min(asset.duration || sc.outPoint, sc.inPoint + neededSpan)),
        volume: sc.muteOriginalAudio ? 0 : Math.max(0, Math.min(2, sc.volume ?? 1)),
        muted: Boolean(sc.muteOriginalAudio),
        fit: sc.fit || 'cover',
        transitionIn: i > 0 ? sc.transitionIn : 'none',
        transitionDuration: i > 0 ? sc.transitionDuration : 0,
        fadeIn: 0,
        fadeOut: 0,
        loop: isLoop,
        speed,
        x: 50,
        y: 50,
        scale: 1,
        widthPercent: 100,
        heightPercent: 100,
        rotation: 0,
        opacity: 1,
        sourceWidth: asset.width,
        sourceHeight: asset.height,
        projectAspectRatio: video.aspectRatio,
      };
      clips.push(vClip);
      cursorTime = roundTime(cursorTime + dur);
      bodyEndTimestamp = cursorTime;
      continue;
    }

    if (seg.kind === 'insert') {
      if (cursorTime >= bodyEndCeiling - 0.05) continue;
      const ov = seg.overlay;
      const dur = roundTime(Math.max(0.25, Math.min(seg.duration, bodyEndCeiling - cursorTime)));
      const startAt = roundTime(cursorTime);

      if (ov.templateInstance) {
        registerOverlaySlotAssets(ov);
        const payload = buildMotionTitlePayloadFromOverlayItem(
          { ...ov, durationSec: dur },
          video.aspectRatio,
          mediaById,
          brandAssetUrlMap
        );
        if (payload) {
          clips.push({
            id: `bv_${video.index}_ins_${ov.id}_bg`,
            trackId: 'track_video',
            type: 'video',
            name: `Insert BG: ${ov.label}`,
            startTime: startAt,
            duration: dur,
            inPoint: 0,
            outPoint: dur,
            volume: 0,
            muted: true,
            fit: 'cover',
            transitionIn: 'fade',
            transitionDuration: 0.2,
            fadeIn: 0,
            fadeOut: 0,
            backgroundColor: '#0B0C0E',
            projectAspectRatio: video.aspectRatio,
          });
          clips.push({
            id: `bv_${video.index}_ins_${ov.id}`,
            trackId: 'track_text',
            type: 'text',
            name: `Insert: ${ov.label}`,
            startTime: startAt,
            duration: dur,
            inPoint: 0,
            outPoint: dur,
            presetId: 'custom',
            text:
              Object.values(payload.userValues).filter(Boolean).slice(0, 2).join('\n') || ov.label,
            fontFamily: 'Be Vietnam Pro',
            fontSize: 42,
            fontWeight: '700',
            color: '#F5F5F7',
            textAlign: 'center',
            x: ov.x,
            y: ov.y,
            scale: ov.scale ?? 100,
            maxWidthPercent: 90,
            backgroundColor: '#0B0C0E',
            backgroundOpacity: 0,
            opacity: ov.opacity ?? 1,
            rotation: ov.rotation ?? 0,
            fadeIn: ov.fadeInSec ?? 0.15,
            fadeOut: ov.fadeOutSec ?? 0.15,
            textRole: 'main_title',
            motionTitle: payload,
          });
          cursorTime = roundTime(cursorTime + dur);
          bodyEndTimestamp = cursorTime;
          continue;
        }
      }

      const matchedPool = overlayPool.find((o) => o.choiceId === ov.choiceId);
      const asset =
        (ov.mediaId ? mediaById.get(ov.mediaId) : undefined) ?? matchedPool?.mediaAsset;
      if (asset) {
        mediaCollector.set(asset.id, asset);
        clips.push({
          id: `bv_${video.index}_ins_${ov.id}`,
          trackId: 'track_video',
          type: 'video',
          name: `Insert: ${ov.label}`,
          mediaId: asset.id,
          startTime: startAt,
          duration: dur,
          inPoint: 0,
          outPoint: roundTime(Math.min(asset.duration || dur, dur)),
          volume: asset.type === 'video' ? 1 : 0,
          muted: asset.type !== 'video',
          fit: 'cover',
          transitionIn: 'fade',
          transitionDuration: 0.25,
          fadeIn: 0,
          fadeOut: 0,
          x: 50,
          y: 50,
          scale: 1,
          widthPercent: 100,
          heightPercent: 100,
          sourceWidth: asset.width,
          sourceHeight: asset.height,
          projectAspectRatio: video.aspectRatio,
        });
        cursorTime = roundTime(cursorTime + dur);
        bodyEndTimestamp = cursorTime;
      } else {
        warnings.push(`Đoạn chèn "${ov.label}" bị thiếu dữ liệu nguồn`);
      }
      continue;
    }

    if (seg.kind === 'outro') {
      const matchedOutroOpt = outroPool.find((o) => o.choiceId === video.outro.choiceId) ?? null;
      const localOutroAsset = video.outro.localAssetId
        ? mediaById.get(video.outro.localAssetId)
        : undefined;

      if (localOutroAsset) {
        mediaCollector.set(localOutroAsset.id, localOutroAsset);
        clips.push({
          id: `bv_${video.index}_outro_local`,
          trackId: 'track_video',
          type: 'video',
          name: `Outro: ${localOutroAsset.name}`,
          mediaId: localOutroAsset.id,
          startTime: roundTime(cursorTime),
          duration: roundTime(video.outro.durationSec),
          inPoint: 0,
          outPoint: roundTime(
            Math.min(localOutroAsset.duration || video.outro.durationSec, video.outro.durationSec)
          ),
          volume: localOutroAsset.type === 'video' ? 1 : 0,
          muted: localOutroAsset.type !== 'video',
          fit: 'cover',
          transitionIn: 'dissolve',
          transitionDuration: 0.35,
          fadeIn: 0,
          fadeOut: 0.35,
          x: 50,
          y: 50,
          scale: 1,
          widthPercent: 100,
          heightPercent: 100,
          sourceWidth: localOutroAsset.width,
          sourceHeight: localOutroAsset.height,
          projectAspectRatio: video.aspectRatio,
        });
        cursorTime = roundTime(cursorTime + video.outro.durationSec);
      } else if (matchedOutroOpt) {
        const outroClips = buildEffectiveOutroClips({
          opt: matchedOutroOpt,
          durationOverride: video.outro.durationSec,
          outroTextMeta:
            video.outro.headlineText || video.outro.ctaText
              ? {
                  headlineText: video.outro.headlineText,
                  ctaText: video.outro.ctaText,
                  showLogo: video.outro.showLogo ?? true,
                }
              : undefined,
          startAt: cursorTime,
          aspectRatio: video.aspectRatio,
          sharedConfig,
          defaultLogoMedia,
          mediaCollector,
          idPrefix: `bv_${video.index}_outro`,
        });
        clips.push(...outroClips);
        cursorTime = roundTime(cursorTime + video.outro.durationSec);
      } else {
        warnings.push(`Thiếu tài nguyên Outro "${video.outro.label}"`);
      }
    }
  }

  // Optional Ending Transition on last video clip
  if (
    video.endingTransition &&
    video.endingTransition !== 'none' &&
    video.endingDurationSec > 0.05
  ) {
    const videoClips = clips
      .filter((c): c is VideoClip => c.type === 'video' && c.trackId === 'track_video')
      .sort((a, b) => a.startTime - b.startTime);
    const lastVc = videoClips[videoClips.length - 1];
    if (lastVc) {
      lastVc.transitionOut = video.endingTransition;
      lastVc.transitionOutDuration = Math.min(
        lastVc.duration * 0.45,
        video.endingDurationSec
      );
    }
  }

  const totalProjectDuration = Math.max(0.8, cursorTime);

  // 4. Color LUT & Adjustments
  const activeLutAsset = video.lut.enabled
    ? lutPool.find((l) => l.choiceId === video.lut.choiceId)?.lut ??
      allLuts.find((l) => l.id === video.lut.lutId) ??
      null
    : null;

  const lutIntensity = Math.max(0.05, Math.min(1, video.lut.intensity ?? 0.75));
  const qAdj = video.lut.adjustments;
  const hasAdj =
    Math.abs(qAdj.exposure) > 0.01 ||
    Math.abs(qAdj.contrast) > 0.01 ||
    Math.abs(qAdj.saturation) > 0.01 ||
    Math.abs(qAdj.temperature) > 0.01 ||
    Boolean(video.lut.duotone?.enabled);

  const colorAdjustments: ColorAdjustments | undefined = hasAdj
    ? {
        exposure: qAdj.exposure || 0,
        contrast: qAdj.contrast || 0,
        saturation: qAdj.saturation || 0,
        temperature: qAdj.temperature || 0,
        tint: 0,
        highlights: 0,
        shadows: 0,
        gamma: 1,
        duotone: video.lut.duotone?.enabled ? { ...video.lut.duotone } : undefined,
      }
    : undefined;

  const lutRef: LutReference | undefined = activeLutAsset
    ? {
        lutId: activeLutAsset.id,
        enabled: true,
        intensity: lutIntensity,
      }
    : undefined;

  let globalColor: ProjectState['globalColor'] | undefined;
  const customLuts: CubeLutAsset[] = [];
  const builtinIds = new Set(getBuiltInLutAssets().map((b) => b.id));
  if (activeLutAsset && !builtinIds.has(activeLutAsset.id)) {
    customLuts.push(activeLutAsset);
  }

  if (lutRef || colorAdjustments) {
    if (video.lut.applyScope === 'all_video' || !lutRef) {
      globalColor = { lut: lutRef, adjustments: colorAdjustments };
    } else if (video.lut.applyScope === 'body_only') {
      for (const c of clips) {
        if (c.type === 'video' && c.id.includes('_scene_')) {
          c.lut = lutRef;
          if (colorAdjustments) c.colorAdjustments = colorAdjustments;
        }
      }
    } else if (video.lut.applyScope === 'custom_window') {
      const startT = roundTime(Math.max(0, Math.min(totalProjectDuration - 0.3, video.lut.startTime)));
      const endT = roundTime(Math.min(totalProjectDuration, Math.max(startT + 0.3, video.lut.endTime)));
      const adjClip: AdjustmentClip = {
        id: `bv_${video.index}_lut_adj`,
        trackId: 'track_effects',
        type: 'adjustment',
        name: `LUT: ${activeLutAsset?.title || activeLutAsset?.name || video.lut.label}`,
        startTime: startT,
        duration: roundTime(endT - startT),
        inPoint: 0,
        outPoint: roundTime(endT - startT),
        opacity: 1,
        fadeIn: 0.15,
        fadeOut: 0.15,
        gaussianBlur: 0,
        lut: lutRef,
        colorAdjustments,
        affectText: false,
      };
      clips.push(adjClip);
    }
  }

  // 5. Overlays (multi-layer non-destructive overlay mode sorted by layerOrder; each layer gets a dedicated non-overlapping track)
  const sortedOverlayLayers = [...video.overlays]
    .map((ov, idx) => ({ ov, idx }))
    .filter(({ ov }) => ov.enabled && ov.displayMode !== 'insert')
    .sort((a, b) => (a.ov.layerOrder ?? a.idx) - (b.ov.layerOrder ?? b.idx))
    .map(({ ov }) => ov);

  const extraOverlayTracks: TimelineTrack[] = [];
  let emittedOverlayLayerCount = 0;

  for (const ov of sortedOverlayLayers) {
    const maxCeil =
      ov.endHandling === 'stop_before_outro' && video.outro.enabled
        ? Math.max(0.5, bodyEndTimestamp)
        : totalProjectDuration;
    const startT = resolveOverlayStartTime(
      ov,
      durations.introDuration,
      durations.bodyDuration,
      totalProjectDuration,
      video.outro.enabled
    );
    const dur = roundTime(Math.max(0.25, Math.min(ov.durationSec, maxCeil - startT)));
    if (dur < 0.2) continue;

    const assignedTrackId =
      emittedOverlayLayerCount === 0
        ? 'track_overlay_fx'
        : `track_overlay_fx_${emittedOverlayLayerCount + 1}`;
    const registerTrackIfExtra = () => {
      if (emittedOverlayLayerCount > 0) {
        extraOverlayTracks.push({
          id: assignedTrackId,
          type: 'overlay',
          kind: 'overlay',
          label: `Overlay ${emittedOverlayLayerCount + 1}`,
        });
      }
      emittedOverlayLayerCount += 1;
    };

    if (ov.templateInstance) {
      registerOverlaySlotAssets(ov);
      const payload = buildMotionTitlePayloadFromOverlayItem(
        { ...ov, durationSec: dur },
        video.aspectRatio,
        mediaById,
        brandAssetUrlMap
      );
      if (payload) {
        clips.push({
          id: `bv_${video.index}_ov_${ov.id}`,
          trackId: assignedTrackId,
          type: 'text',
          name: `Motion: ${ov.label}`,
          startTime: startT,
          duration: dur,
          inPoint: 0,
          outPoint: dur,
          presetId: 'custom',
          text:
            Object.values(payload.userValues).filter(Boolean).slice(0, 2).join('\n') || ov.label,
          fontFamily: 'Be Vietnam Pro',
          fontSize: 42,
          fontWeight: '700',
          color: '#F5F5F7',
          textAlign: 'center',
          x: ov.x,
          y: ov.y,
          scale: ov.scale ?? 100,
          maxWidthPercent: 90,
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0,
          opacity: Math.max(0.05, Math.min(1, ov.opacity ?? 1)),
          rotation: ov.rotation || 0,
          fadeIn: ov.fadeInSec ?? 0.15,
          fadeOut: ov.fadeOutSec ?? 0.15,
          textRole: 'main_title',
          motionTitle: payload,
        });
        registerTrackIfExtra();
        continue;
      }
    }

    if (isTemplateOverlayChoiceId(ov.choiceId)) {
      const tplClip = buildOverlayTemplateTextClip({
        id: `bv_${video.index}_ov_${ov.id}`,
        choiceId: ov.choiceId,
        label: ov.label,
        startTime: startT,
        duration: dur,
        x: ov.x,
        y: ov.y,
        scale: ov.scale,
        opacity: ov.opacity,
        fadeIn: ov.fadeInSec,
        fadeOut: ov.fadeOutSec,
        trackId: assignedTrackId,
        aspectRatio: video.aspectRatio,
        titleTemplates:
          titleTemplates.length > 0
            ? titleTemplates
            : createDefaultTitleTemplatesFromPresets(),
      });
      if (tplClip) {
        clips.push(tplClip);
        registerTrackIfExtra();
      }
      continue;
    }

    const matchedPool = overlayPool.find((o) => o.choiceId === ov.choiceId);
    const asset =
      (ov.mediaId ? mediaById.get(ov.mediaId) : undefined) ?? matchedPool?.mediaAsset;
    if (!asset) {
      warnings.push(`Overlay "${ov.label}" chưa tìm thấy file nguồn`);
      continue;
    }
    mediaCollector.set(asset.id, asset);

    const ovClip: OverlayClip = {
      id: `bv_${video.index}_ov_${ov.id}`,
      trackId: assignedTrackId,
      type: 'overlay',
      name: `Overlay: ${ov.label}`,
      mediaId: asset.id,
      startTime: startT,
      duration: dur,
      inPoint: 0,
      outPoint: Math.max(0.3, roundTime(asset.duration || dur)),
      x: Math.max(5, Math.min(95, ov.x)),
      y: Math.max(5, Math.min(95, ov.y)),
      scale: Math.max(5, Math.min(180, ov.scale)),
      opacity: Math.max(0.05, Math.min(1, ov.opacity)),
      blendMode: ov.blendMode || 'source-over',
      rotation: ov.rotation || 0,
      fadeIn: ov.fadeInSec ?? 0.2,
      fadeOut: ov.fadeOutSec ?? 0.2,
    };
    clips.push(ovClip);
    registerTrackIfExtra();
  }

  // 6. Title / Motion Title / Opening Title
  if (video.title.enabled && video.title.durationSec > 0.2) {
    const startT = roundTime(
      Math.max(
        0,
        Math.min(
          Math.max(0, totalProjectDuration - 0.5),
          video.title.startMode === 'after_intro'
            ? durations.introDuration + video.title.offsetSec
            : video.title.startTime
        )
      )
    );
    const dur = roundTime(
      Math.max(0.4, Math.min(video.title.durationSec, totalProjectDuration - startT))
    );

    const isUniversalTitle =
      video.title.libraryKind === 'motion_title' ||
      video.title.libraryKind === 'opening_title' ||
      video.title.libraryKind === 'motion_studio' ||
      video.title.templateId.startsWith('tpl_motion:');

    if (isUniversalTitle) {
      const universalAll = listAllUniversalTemplates(true);
      const cleanId = video.title.templateId.startsWith('tpl_motion:')
        ? video.title.templateId.slice('tpl_motion:'.length)
        : video.title.templateId;
      const uTpl =
        universalAll.find((t) => t.metadata.id === cleanId) ??
        universalAll[0];
      if (uTpl) {
        const mtClip = buildEditableMotionTitleClipFromUniversal(
          uTpl,
          startT,
          video.aspectRatio,
          {
            line1: video.title.line1,
            line2: video.title.line2,
            duration: dur,
            forceTransparentBg: true,
          }
        );
        clips.push({
          ...mtClip,
          id: `bv_${video.index}_title`,
          x: video.title.x ?? mtClip.x,
          y: video.title.y ?? mtClip.y,
        });
      }
    } else {
      const allTpls =
        titleTemplates.length > 0
          ? titleTemplates
          : createDefaultTitleTemplatesFromPresets();
      const tpl =
        allTpls.find((t) => t.id === video.title.templateId) ?? allTpls[0];
      if (tpl) {
        const baseClip = buildEditableTitleClipFromTemplate(tpl, startT, video.aspectRatio, {
          line1: video.title.line1,
          line2: video.title.line2,
          duration: dur,
        });
        const animPreset = video.title.animationPreset;
        const animCfg =
          animPreset && animPreset !== 'none'
            ? getTitleAnimationPresetConfig(animPreset)
            : baseClip.titleAnimation;
        const tClip: TextClip = {
          ...baseClip,
          id: `bv_${video.index}_title`,
          x: video.title.x ?? baseClip.x,
          y: video.title.y ?? baseClip.y,
          maxWidthPercent: video.title.maxWidthPercent ?? baseClip.maxWidthPercent,
          fontFamily: video.title.fontFamily || baseClip.fontFamily,
          color: video.title.color || baseClip.color,
          backgroundColor: video.title.backgroundColor ?? baseClip.backgroundColor,
          backgroundOpacity: video.title.backgroundOpacity ?? baseClip.backgroundOpacity,
          fontSize: Math.max(
            12,
            Math.min(
              140,
              Math.round(
                (video.title.fontSize || baseClip.fontSize) *
                  Math.max(0.4, Math.min(2.2, (video.title.scale || 100) / 100))
              )
            )
          ),
          titleAnimation: animCfg,
        };
        clips.push(tClip);
      }
    }
  }

  // 7. Voice track (track_sound)
  if (video.voice.enabled && video.voice.mediaId) {
    const vAsset = mediaById.get(video.voice.mediaId);
    if (!vAsset) {
      warnings.push(`Thiếu file Voice "${video.voice.assetName || video.voice.mediaId}"`);
    } else {
      mediaCollector.set(vAsset.id, vAsset);
      const vStart = roundTime(
        Math.max(0, Math.min(totalProjectDuration - 0.3, video.voice.startTime))
      );
      const vSpan = Math.max(
        0.3,
        (video.voice.outPoint || vAsset.duration || 3) - (video.voice.inPoint || 0)
      );
      const vDur = roundTime(Math.min(vSpan, totalProjectDuration - vStart));
      if (vDur >= 0.25) {
        const voiceClip: AudioClip = {
          id: `bv_${video.index}_voice`,
          trackId: 'track_sound',
          type: 'audio',
          name: `Voice: ${vAsset.name}`,
          mediaId: vAsset.id,
          startTime: vStart,
          duration: vDur,
          inPoint: roundTime(Math.max(0, video.voice.inPoint)),
          outPoint: roundTime(
            Math.min(vAsset.duration || vSpan, Math.max(0.3, video.voice.inPoint + vDur))
          ),
          volume: video.voice.muted ? 0 : Math.max(0, Math.min(2, video.voice.volume ?? 1)),
          muted: Boolean(video.voice.muted),
          gain: 1,
          loop: Boolean(video.voice.loop),
          fadeIn: Math.max(0, Math.min(2, video.voice.fadeInSec ?? 0.15)),
          fadeOut: Math.max(0, Math.min(2, video.voice.fadeOutSec ?? 0.2)),
          audioRole: 'voice',
        };
        clips.push(voiceClip);
      }
    }
  }

  // 8. Music track (track_audio, honoring shortPolicy: loop | hold_end | cut_video)
  if (video.music.enabled) {
    const matchedMusicOpt = musicPool.find((m) => m.choiceId === video.music.choiceId);
    const mAsset =
      (video.music.mediaId ? mediaById.get(video.music.mediaId) : undefined) ??
      matchedMusicOpt?.mediaAsset;
    if (!mAsset) {
      warnings.push(`Thiếu file nhạc nền "${video.music.label}"`);
    } else {
      mediaCollector.set(mAsset.id, mAsset);
      const spanStart = roundTime(
        Math.max(0, Math.min(totalProjectDuration - 0.3, video.music.startTime))
      );
      const rawEnd =
        video.music.timelineMode === 'body_only'
          ? bodyEndTimestamp
          : video.music.timelineMode === 'full_video'
          ? totalProjectDuration
          : video.music.endTime;
      const spanEnd = roundTime(
        Math.min(totalProjectDuration, Math.max(spanStart + 0.3, rawEnd))
      );
      const targetSpanDur = roundTime(Math.max(0.3, spanEnd - spanStart));
      const assetDur = Math.max(0.3, mAsset.duration || video.music.assetDurationSec || targetSpanDur);
      const inPt = roundTime(Math.max(0, Math.min(assetDur - 0.3, video.music.inPoint || 0)));
      const availableSlice = Math.max(0.3, assetDur - inPt);

      const isShorter = availableSlice < targetSpanDur - 0.08;
      const shouldLoop = isShorter && video.music.shortPolicy === 'loop';
      const clipDur =
        isShorter && video.music.shortPolicy === 'hold_end'
          ? roundTime(availableSlice)
          : targetSpanDur;
      const outPt = shouldLoop
        ? roundTime(assetDur)
        : roundTime(Math.min(assetDur, inPt + clipDur));

      const bgmClip: AudioClip = {
        id: `bv_${video.index}_bgm`,
        trackId: 'track_audio',
        type: 'audio',
        name: `Nhạc: ${mAsset.name}`,
        mediaId: mAsset.id,
        startTime: spanStart,
        duration: clipDur,
        inPoint: inPt,
        outPoint: Math.max(inPt + 0.25, outPt),
        volume: video.music.muted ? 0 : Math.max(0, Math.min(2, video.music.volume ?? 0.85)),
        muted: Boolean(video.music.muted),
        gain: 1,
        loop: shouldLoop,
        fadeIn: Math.max(0, Math.min(4, video.music.fadeInSec ?? 0.35)),
        fadeOut: Math.max(0, Math.min(4, video.music.fadeOutSec ?? 0.6)),
        audioRole: 'bgm',
      };
      clips.push(bgmClip);
    }
  }

  // 9. Any per-video extra custom clips (logos/shapes/annotations)
  for (const extra of video.extraCustomClips || []) {
    const resolvedStart = extra.batchAnchor
      ? resolveExtraClipStartTime(
          extra,
          durations.introDuration,
          durations.bodyDuration,
          totalProjectDuration
        )
      : extra.startTime;
    clips.push({ ...extra, startTime: resolvedStart });
    if (extra.mediaId && mediaById.has(extra.mediaId)) {
      mediaCollector.set(extra.mediaId, mediaById.get(extra.mediaId)!);
    }
  }

  const baseTracks = DEFAULT_TRACKS.map((t) => ({ ...t }));
  const compiledTracks: TimelineTrack[] = [];
  for (const t of baseTracks) {
    if (t.id === 'track_overlay_fx' && extraOverlayTracks.length > 0) {
      // Place higher overlay layers above earlier ones so preview/render composites L1 then L2...
      compiledTracks.push(...[...extraOverlayTracks].reverse());
    }
    compiledTracks.push(t);
  }

  const now = Date.now();
  const project: ProjectState = {
    id: `proj_${video.id}`,
    name: video.name || video.code,
    aspectRatio: video.aspectRatio,
    fps: video.fps || 30,
    resolution: getResolutionForAspectRatio(video.aspectRatio),
    tracks: compiledTracks,
    clips,
    media: Array.from(mediaCollector.values()),
    globalColor,
    customLuts: customLuts.length > 0 ? customLuts : undefined,
    createdAt: now,
    updatedAt: now,
  };

  return {
    project,
    durations,
    warnings: Array.from(new Set(warnings)),
  };
}
