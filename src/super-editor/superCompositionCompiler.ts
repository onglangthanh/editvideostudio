import { DEFAULT_TRACKS } from '../hooks/useProjectStore';
import { analyzeMusicAssetForSync } from '../music-sync/musicAnalyzer';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  resolveTimelineLutSpanValues,
  resolveTimelineMusicSpanValues,
  resolveTimelineOverlaySpanValues,
  resolveTitleTimingValues,
} from '../music-sync/batchRhythmEngine';
import { findBestSmartMusicTrim } from '../music-sync/smartMusicTrim';
import { MusicAnalysisResult, buildAssetFingerprint } from '../music-sync/types';
import {
  cloneLowerThirdConfig,
  createDefaultTitleTemplatesFromPresets,
} from '../template-admin/lowerThirdPresets';
import {
  buildSharedIntroTimelineClips,
  buildSharedOutroTimelineClips,
} from '../template-studio/sharedIntroOutroDefaults';
import { brandAssetToMediaAsset } from '../template-studio/templateEngine';
import {
  AdjustmentClip,
  AspectRatio,
  AudioClip,
  ColorAdjustments,
  LutReference,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import {
  BrandLogoAsset,
  CubeLutAsset,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import {
  generateId,
  getResolutionForAspectRatio,
  roundTime,
} from '../utils/timecode';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { universalToMotionTitle } from '../unified-motion/universalAdapter';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import { MotionTitleAspectRatio } from '../motion-title-studio/types';
import { superAssetToMediaAsset } from './superPlannerEngine';
import { compileCreativeIntroClips } from '../profile-system/introTemplateCompiler';
import {
  MOTION_OVERLAY_CHOICE_PREFIX,
  TITLE_OVERLAY_CHOICE_PREFIX,
  buildOverlayTemplateTextClip,
  isTemplateOverlayChoiceId,
} from '../profile-system/overlayTemplateResolver';
import {
  SuperAssetRecord,
  SuperCompiledResult,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
} from './types';

function buildIntroOutroClipsForSuper(options: {
  opt: BatchIntroOutroOption;
  startAt: number;
  aspectRatio: AspectRatio;
  sharedConfig: SharedIntroOutroConfig;
  defaultLogoMedia?: MediaAsset;
  mediaCollector: Map<string, MediaAsset>;
  idPrefix: string;
}): TimelineClip[] {
  const {
    opt,
    startAt,
    aspectRatio,
    sharedConfig,
    defaultLogoMedia,
    mediaCollector,
    idPrefix,
  } = options;

  if (
    (opt.sourceType === 'brand_asset' && opt.brandAsset) ||
    (opt.sourceType === 'drive_media' && opt.mediaAsset)
  ) {
    const rawAsset =
      opt.sourceType === 'drive_media' && opt.mediaAsset
        ? opt.mediaAsset
        : brandAssetToMediaAsset(opt.brandAsset!);
    const fixedAsset: MediaAsset = {
      ...rawAsset,
      duration: opt.duration,
    };
    mediaCollector.set(fixedAsset.id, fixedAsset);

    const isVideo = fixedAsset.type === 'video';
    const clip: VideoClip = {
      id: `${idPrefix}_clip`,
      trackId: 'track_video',
      type: 'video',
      name: `${opt.kind === 'intro' ? 'Intro' : 'Outro'}: ${opt.label}`,
      mediaId: fixedAsset.id,
      startTime: roundTime(startAt),
      duration: roundTime(opt.duration),
      inPoint: 0,
      outPoint: roundTime(opt.duration),
      volume: isVideo ? 1 : 0,
      muted: !isVideo,
      fit: 'cover',
      transitionIn: opt.kind === 'outro' ? 'dissolve' : 'none',
      transitionDuration: opt.kind === 'outro' ? 0.35 : 0,
      fadeIn: opt.kind === 'intro' ? 0.2 : 0,
      fadeOut: opt.kind === 'outro' ? 0.35 : 0,
      x: 50,
      y: 50,
      scale: 1,
      widthPercent: 100,
      heightPercent: 100,
      sourceWidth: fixedAsset.width,
      sourceHeight: fixedAsset.height,
      projectAspectRatio: aspectRatio,
      locked: false,
    };
    return [clip];
  }

  if (defaultLogoMedia) {
    mediaCollector.set(defaultLogoMedia.id, defaultLogoMedia);
  }

  if (opt.sourceType === 'preset' && opt.preset) {
    const preset = opt.preset;
    const cfg: SharedIntroOutroConfig =
      opt.kind === 'intro'
        ? {
            ...sharedConfig,
            companyName: preset.headline || sharedConfig.companyName,
            tagline: preset.subtitle || sharedConfig.tagline,
            backgroundColor: preset.backgroundColor || sharedConfig.backgroundColor,
            accentColor: preset.accentColor || sharedConfig.accentColor,
          }
        : {
            ...sharedConfig,
            companyName: preset.headline || sharedConfig.companyName,
            website: preset.subtitle || sharedConfig.website,
            hotline: preset.extraInfo || sharedConfig.hotline,
            backgroundColor: preset.backgroundColor || sharedConfig.backgroundColor,
            accentColor: preset.accentColor || sharedConfig.accentColor,
          };

    return opt.kind === 'intro'
      ? buildSharedIntroTimelineClips({
          config: cfg,
          logoMedia: defaultLogoMedia,
          startAt,
          durationOverride: opt.duration,
          aspectRatio,
          locked: false,
          idPrefix,
        })
      : buildSharedOutroTimelineClips({
          config: cfg,
          logoMedia: defaultLogoMedia,
          startAt,
          durationOverride: opt.duration,
          aspectRatio,
          locked: false,
          idPrefix,
        });
  }

  return opt.kind === 'intro'
    ? buildSharedIntroTimelineClips({
        config: sharedConfig,
        logoMedia: defaultLogoMedia,
        startAt,
        durationOverride: opt.duration,
        aspectRatio,
        locked: false,
        idPrefix,
      })
    : buildSharedOutroTimelineClips({
        config: sharedConfig,
        logoMedia: defaultLogoMedia,
        startAt,
        durationOverride: opt.duration,
        aspectRatio,
        locked: false,
        idPrefix,
      });
}

async function resolveSmartMusicSlice(
  musicAsset: MediaAsset,
  spanSec: number,
  autoSmartTrim: boolean,
  cache: Map<string, MusicAnalysisResult>
): Promise<{ inPoint: number; outPoint: number; loop: boolean }> {
  const safeSpan = Math.max(0.5, spanSec);
  const origDur = Math.max(0.5, musicAsset.duration || safeSpan);

  if (origDur <= safeSpan + 0.08) {
    return {
      inPoint: 0,
      outPoint: roundTime(origDur),
      loop: origDur < safeSpan - 0.08,
    };
  }

  if (autoSmartTrim) {
    try {
      const fp = buildAssetFingerprint(musicAsset);
      let analysis = cache.get(fp);
      if (!analysis) {
        const res = await analyzeMusicAssetForSync(musicAsset);
        analysis = res.result;
        cache.set(fp, analysis);
      }
      const trim = findBestSmartMusicTrim(analysis, 'custom', safeSpan);
      const maxStart = Math.max(0, origDur - safeSpan);
      const start = roundTime(Math.max(0, Math.min(maxStart, trim.musicStart)));
      const end = roundTime(Math.min(origDur, start + safeSpan));
      return { inPoint: start, outPoint: end, loop: false };
    } catch {
      // fall through cleanly
    }
  }

  const headroom = Math.max(0, origDur - safeSpan);
  const start = roundTime(headroom > 12 ? Math.min(headroom, headroom * 0.25) : 0);
  return {
    inPoint: start,
    outPoint: roundTime(Math.min(origDur, start + safeSpan)),
    loop: false,
  };
}

/**
 * Compiles one SuperCompositionPlanItem into a standard ProjectState
 * that runs directly on PreviewCanvas and ExportController (WebCodecs + FFmpeg.wasm fallback).
 */
export async function compileSuperCompositionToProject(options: {
  plan: SuperCompositionPlanItem;
  config: SuperEditorBatchConfig;
  assets: SuperAssetRecord[];
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  musicAnalysisCache: Map<string, MusicAnalysisResult>;
  fps?: number;
}): Promise<SuperCompiledResult> {
  const {
    plan,
    config,
    assets,
    introPool,
    outroPool,
    musicPool,
    overlayPool,
    lutPool,
    sharedConfig,
    brandLogos,
    titleTemplates,
    musicAnalysisCache,
  } = options;
  const fps = Math.max(
    24,
    Math.min(60, Math.round(plan.fpsOverride ?? options.fps ?? 30))
  );

  const assetMap = new Map(assets.map((a) => [a.id, a]));
  const mediaCollector = new Map<string, MediaAsset>();
  const clips: TimelineClip[] = [];
  const warnings: string[] = [...plan.warnings];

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

  let cursorTime = 0;

  // 1. Intro
  if (plan.introChoiceId && isTemplateOverlayChoiceId(plan.introChoiceId)) {
    const isMotion = plan.introChoiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX);
    const isTitleTpl = plan.introChoiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX);
    const compiledIntro = compileCreativeIntroClips({
      intro: {
        enabled: true,
        pickMode: 'manual',
        sourceScope: 'library',
        choiceId: plan.introChoiceId,
        sourceMode: isMotion ? 'motion_title' : 'title_template',
        titleTemplateId: isTitleTpl
          ? plan.introChoiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length)
          : undefined,
        motionTitleId: isMotion
          ? plan.introChoiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length)
          : undefined,
        durationOverrideSec: plan.introDuration > 0 ? plan.introDuration : undefined,
        showLogo: false,
      },
      introPool: [],
      sharedConfig,
      defaultLogoMedia,
      titleTemplates,
      aspectRatio: plan.aspectRatio,
      mediaCollector,
      startAt: 0,
      idPrefix: `se_${plan.index}_intro`,
    });
    clips.push(...compiledIntro.clips);
    cursorTime = roundTime(compiledIntro.duration);
  } else {
    const introOpt = introPool.find((o) => o.choiceId === plan.introChoiceId) ?? null;
    if (introOpt) {
      clips.push(
        ...buildIntroOutroClipsForSuper({
          opt: introOpt,
          startAt: 0,
          aspectRatio: plan.aspectRatio,
          sharedConfig,
          defaultLogoMedia,
          mediaCollector,
          idPrefix: `se_${plan.index}_intro`,
        })
      );
      cursorTime = roundTime(introOpt.duration);
    }
  }

  // 2. Body scenes allocated by 4-group narrative & weights
  const bodyOffset = cursorTime;
  let actualBodyDur = 0;
  for (let i = 0; i < plan.scenes.length; i++) {
    const sc = plan.scenes[i];
    const rec = assetMap.get(sc.assetId);
    if (!rec) {
      warnings.push(`Không tìm thấy video "${sc.assetName}" trong kho 4 nhóm.`);
      continue;
    }
    const media = superAssetToMediaAsset(rec);
    mediaCollector.set(media.id, media);

    const cutTrans =
      i > 0 ? plan.resolvedTransitions?.find((c) => c.cutIndex === i) : undefined;
    if (cutTrans?.fallbackReason) {
      warnings.push(cutTrans.fallbackReason);
    }

    const muteBodyAudio = plan.muteOriginalAudioResolved ?? config.muteOriginalAudio;
    const vClip: VideoClip = {
      id: `se_${plan.index}_v_${i + 1}`,
      trackId: 'track_video',
      type: 'video',
      name: `[${sc.resolvedGroup.toUpperCase()}] ${rec.name}`,
      mediaId: media.id,
      startTime: roundTime(bodyOffset + sc.timelineIn),
      duration: sc.durationSec,
      inPoint: sc.sourceIn,
      outPoint: sc.sourceOut,
      volume: muteBodyAudio ? 0 : 1,
      muted: muteBodyAudio,
      fit: 'cover',
      transitionIn: cutTrans ? cutTrans.clipTransitionType : 'none',
      transitionDuration: cutTrans ? cutTrans.durationSec : 0,
      fadeIn: 0,
      fadeOut: 0,
      loop: sc.loop,
      speed: sc.speed || 1,
      x: 50,
      y: 50,
      scale: 1,
      widthPercent: 100,
      heightPercent: 100,
      rotation: 0,
      opacity: 1,
      sourceWidth: media.width,
      sourceHeight: media.height,
      projectAspectRatio: plan.aspectRatio,
    };
    clips.push(vClip);
    actualBodyDur = roundTime(Math.max(actualBodyDur, sc.timelineOut));
  }
  cursorTime = roundTime(bodyOffset + actualBodyDur);

  // 3. Outro
  const outroOpt = outroPool.find((o) => o.choiceId === plan.outroChoiceId) ?? null;
  if (outroOpt) {
    clips.push(
      ...buildIntroOutroClipsForSuper({
        opt: outroOpt,
        startAt: cursorTime,
        aspectRatio: plan.aspectRatio,
        sharedConfig,
        defaultLogoMedia,
        mediaCollector,
        idPrefix: `se_${plan.index}_outro`,
      })
    );
    cursorTime = roundTime(cursorTime + outroOpt.duration);
  }

  // Apply Ending Transition onto the last video clip on track_video
  if (
    plan.endingTransition &&
    plan.endingTransition !== 'none' &&
    (plan.endingDurationSec ?? 0) > 0.05
  ) {
    const videoClipsOnTrack = clips
      .filter((c): c is VideoClip => c.type === 'video' && c.trackId === 'track_video')
      .sort((a, b) => a.startTime - b.startTime);
    const lastVc = videoClipsOnTrack[videoClipsOnTrack.length - 1];
    if (lastVc) {
      lastVc.transitionOut = plan.endingTransition;
      lastVc.transitionOutDuration = Math.min(
        lastVc.duration * 0.45,
        plan.endingDurationSec ?? 0.5
      );
    }
  }

  const totalDur = Math.max(1, cursorTime);
  const bodyEndLimit = roundTime(bodyOffset + actualBodyDur);

  // 4. LUT & Quick Color Fine-Tuning
  const lutOpt = plan.lutEnabled
    ? lutPool.find((l) => l.choiceId === plan.lutChoiceId) ?? null
    : null;
  const quickAdj = config.lutAdjustments;
  const duotoneCfg =
    plan.colorDuotone?.enabled
      ? { ...plan.colorDuotone }
      : undefined;
  const hasQuickAdj = Boolean(
    (quickAdj &&
      (Math.abs(quickAdj.exposure) > 0.01 ||
        Math.abs(quickAdj.contrast) > 0.01 ||
        Math.abs(quickAdj.saturation) > 0.01 ||
        Math.abs(quickAdj.temperature) > 0.01)) ||
      duotoneCfg?.enabled
  );
  const resolvedColorAdj: ColorAdjustments | undefined = hasQuickAdj
    ? {
        exposure: quickAdj?.exposure || 0,
        contrast: quickAdj?.contrast || 0,
        saturation: quickAdj?.saturation || 0,
        temperature: quickAdj?.temperature || 0,
        tint: 0,
        highlights: 0,
        shadows: 0,
        gamma: 1,
        duotone: duotoneCfg,
      }
    : undefined;

  let globalColor: ProjectState['globalColor'] | undefined;
  const customLuts: CubeLutAsset[] = [];
  if (lutOpt) {
    if (lutOpt.sourceType !== 'builtin') customLuts.push(lutOpt.lut);
    const lutRef: LutReference = {
      lutId: lutOpt.lut.id,
      enabled: true,
      intensity: Math.max(0.05, Math.min(1, plan.lutIntensity || 0.75)),
    };
    if (plan.lutApplyScope === 'all_video') {
      globalColor = { lut: lutRef, adjustments: resolvedColorAdj };
    } else if (plan.lutApplyScope === 'body_only') {
      for (const c of clips) {
        if (c.type === 'video' && c.id.includes('_v_')) {
          c.lut = lutRef;
          if (resolvedColorAdj) {
            c.colorAdjustments = resolvedColorAdj;
          }
        }
      }
    } else {
      const span = resolveTimelineLutSpanValues({
        applyScope: 'custom_window',
        startSec: plan.lutStartSec ?? config.lutStartSec ?? bodyOffset,
        endMode: plan.lutEndMode ?? config.lutEndMode ?? 'before_outro',
        endSec: plan.lutEndSec ?? config.lutEndSec ?? totalDur,
        introDur: bodyOffset,
        bodyDur: actualBodyDur,
        totalDur,
      });
      const adjClip: AdjustmentClip = {
        id: `se_${plan.index}_lut_adj`,
        trackId: 'track_effects',
        type: 'adjustment',
        name: `LUT: ${lutOpt.label}`,
        startTime: span.startTime,
        duration: roundTime(Math.max(0.4, span.endTime - span.startTime)),
        inPoint: 0,
        outPoint: roundTime(Math.max(0.4, span.endTime - span.startTime)),
        opacity: 1,
        fadeIn: 0.15,
        fadeOut: 0.15,
        gaussianBlur: 0,
        lut: lutRef,
        colorAdjustments: resolvedColorAdj,
        affectText: false,
      };
      clips.push(adjClip);
    }
  } else if (resolvedColorAdj) {
    globalColor = { adjustments: resolvedColorAdj };
  }

  // 5. Overlay (.MOV / PNG / WebM) — supports multi-MOV Profile instances OR once/repeat_every
  if (plan.resolvedMovItems && plan.resolvedMovItems.length > 0) {
    const maxAllowedEnd = outroOpt ? bodyEndLimit : totalDur;
    for (let mIdx = 0; mIdx < plan.resolvedMovItems.length; mIdx++) {
      const movInst = plan.resolvedMovItems[mIdx];
      const maxCeil =
        movInst.endHandling === 'stop_before_outro' && outroOpt
          ? maxAllowedEnd
          : totalDur;
      const ovStart = roundTime(Math.max(0, Math.min(maxCeil - 0.3, movInst.startTime)));
      const ovDur = roundTime(Math.max(0.3, Math.min(movInst.duration, maxCeil - ovStart)));
      if (ovDur < 0.25) continue;

      if (isTemplateOverlayChoiceId(movInst.choiceId)) {
        const tplOverlayClip = buildOverlayTemplateTextClip({
          id: `se_${plan.index}_overlay_tpl_${mIdx + 1}`,
          choiceId: movInst.choiceId,
          label: movInst.label,
          startTime: ovStart,
          duration: ovDur,
          x: movInst.x,
          y: movInst.y,
          opacity: movInst.opacity,
          fadeIn: movInst.fadeInSec ?? 0.2,
          fadeOut: movInst.fadeOutSec ?? 0.2,
          aspectRatio: plan.aspectRatio,
          titleTemplates:
            titleTemplates.length > 0
              ? titleTemplates
              : createDefaultTitleTemplatesFromPresets(),
        });
        if (tplOverlayClip) {
          clips.push(tplOverlayClip);
        }
        continue;
      }

      const matchedOpt =
        overlayPool.find((o) => o.choiceId === movInst.choiceId) ??
        overlayPool.find((o) => o.choiceId === plan.overlayChoiceId) ??
        null;
      if (!matchedOpt) continue;
      const ovAsset = matchedOpt.mediaAsset;
      mediaCollector.set(ovAsset.id, ovAsset);
      clips.push({
        id: `se_${plan.index}_overlay_${mIdx + 1}`,
        trackId: 'track_overlay_fx',
        type: 'overlay',
        name: `Overlay: ${movInst.label}`,
        mediaId: ovAsset.id,
        startTime: ovStart,
        duration: ovDur,
        inPoint: 0,
        outPoint: Math.max(0.3, roundTime(ovAsset.duration || ovDur)),
        x: Math.max(5, Math.min(95, movInst.x)),
        y: Math.max(5, Math.min(95, movInst.y)),
        scale: Math.max(5, Math.min(160, movInst.scale)),
        opacity: Math.max(0.05, Math.min(1, movInst.opacity)),
        blendMode: movInst.blendMode || 'source-over',
        rotation: movInst.rotation || 0,
        fadeIn: movInst.fadeInSec ?? 0.2,
        fadeOut: movInst.fadeOutSec ?? 0.2,
      });
    }
  } else if (plan.overlayEnabled && isTemplateOverlayChoiceId(plan.overlayChoiceId)) {
    const maxAllowedEnd = outroOpt ? bodyEndLimit : totalDur;
    const span = resolveTimelineOverlaySpanValues({
      enabled: true,
      timingMode: plan.overlayTimingMode,
      offsetSec: plan.overlayOffsetSec,
      endMode: plan.overlayEndMode ?? config.overlayEndMode ?? 'before_outro',
      durationSec: plan.overlayDurationSec ?? config.overlayDurationSec ?? 5,
      introDur: bodyOffset,
      bodyDur: actualBodyDur,
      totalDur,
    });
    if (span.startTime !== null && span.duration > 0.2) {
      const clampedEnd = outroOpt
        ? Math.min(maxAllowedEnd, span.startTime + span.duration)
        : Math.min(totalDur, span.startTime + span.duration);
      const finalDur = roundTime(clampedEnd - span.startTime);
      if (finalDur >= 0.3) {
        const tplOvClip = buildOverlayTemplateTextClip({
          id: `se_${plan.index}_overlay_tpl`,
          choiceId: plan.overlayChoiceId,
          label: plan.overlayLabel,
          startTime: span.startTime,
          duration: finalDur,
          x: Math.max(5, Math.min(95, plan.overlayX ?? config.overlayX ?? 50)),
          y: Math.max(5, Math.min(95, plan.overlayY ?? config.overlayY ?? 50)),
          scale: Math.max(10, Math.min(160, plan.overlayScale ?? config.overlayScale ?? 100)),
          opacity: Math.max(0.05, Math.min(1, plan.overlayOpacity || 0.85)),
          aspectRatio: plan.aspectRatio,
          titleTemplates:
            titleTemplates.length > 0
              ? titleTemplates
              : createDefaultTitleTemplatesFromPresets(),
        });
        if (tplOvClip) {
          clips.push(tplOvClip);
        }
      }
    }
  } else {
  const overlayOpt = plan.overlayEnabled
    ? overlayPool.find((o) => o.choiceId === plan.overlayChoiceId) ?? null
    : null;
  if (overlayOpt) {
    const ovAsset = overlayOpt.mediaAsset;
    mediaCollector.set(ovAsset.id, ovAsset);

    const ovX = Math.max(5, Math.min(95, plan.overlayX ?? config.overlayX ?? 50));
    const ovY = Math.max(5, Math.min(95, plan.overlayY ?? config.overlayY ?? 50));
    const ovScale = Math.max(10, Math.min(160, plan.overlayScale ?? config.overlayScale ?? 100));
    const ovRot = Math.max(-180, Math.min(180, plan.overlayRotation ?? config.overlayRotation ?? 0));
    const ovOpacity = Math.max(0.05, Math.min(1, plan.overlayOpacity || 0.85));
    const ovBlend = plan.overlayBlendMode || 'source-over';

    const repeatMode = plan.overlayRepeatMode ?? config.overlayRepeatMode ?? 'once';
    const repeatInterval = Math.max(
      1,
      plan.overlayRepeatIntervalSec ?? config.overlayRepeatIntervalSec ?? 8
    );

    const maxAllowedEnd = outroOpt ? bodyEndLimit : totalDur;
    const singleDur = overlayOpt.isVideo
      ? roundTime(Math.max(0.4, ovAsset.duration || 5))
      : roundTime(Math.max(0.4, plan.overlayDurationSec ?? config.overlayDurationSec ?? 5));

    if (repeatMode === 'repeat_every') {
      const firstStart = roundTime(
        Math.max(
          0,
          (plan.overlayTimingMode === 'after_intro' || plan.overlayTimingMode === 'body_only'
            ? bodyOffset
            : 0) + Math.max(0, plan.overlayOffsetSec || 0)
        )
      );
      const step = Math.max(singleDur, repeatInterval);
      let cursor = firstStart;
      let count = 0;
      while (cursor + singleDur <= maxAllowedEnd + 0.03 && count < 20) {
        clips.push({
          id: `se_${plan.index}_overlay_${count + 1}`,
          trackId: 'track_overlay_fx',
          type: 'overlay',
          name: `Overlay: ${overlayOpt.label} #${count + 1}`,
          mediaId: ovAsset.id,
          startTime: roundTime(cursor),
          duration: singleDur,
          inPoint: 0,
          outPoint: roundTime(ovAsset.duration || singleDur),
          x: ovX,
          y: ovY,
          scale: ovScale,
          opacity: ovOpacity,
          blendMode: ovBlend,
          rotation: ovRot,
          fadeIn: 0.15,
          fadeOut: 0.15,
        });
        cursor = roundTime(cursor + step);
        count += 1;
      }
    } else {
      const span = resolveTimelineOverlaySpanValues({
        enabled: true,
        timingMode: plan.overlayTimingMode,
        offsetSec: plan.overlayOffsetSec,
        endMode: plan.overlayEndMode ?? config.overlayEndMode ?? 'before_outro',
        durationSec: overlayOpt.isVideo
          ? singleDur
          : plan.overlayDurationSec ?? config.overlayDurationSec ?? singleDur,
        introDur: bodyOffset,
        bodyDur: actualBodyDur,
        totalDur,
      });
      if (span.startTime !== null && span.duration > 0.2) {
        const clampedEnd = outroOpt
          ? Math.min(maxAllowedEnd, span.startTime + span.duration)
          : Math.min(totalDur, span.startTime + span.duration);
        const finalDur = roundTime(clampedEnd - span.startTime);
        if (finalDur >= 0.3) {
          const ovClip: OverlayClip = {
            id: `se_${plan.index}_overlay`,
            trackId: 'track_overlay_fx',
            type: 'overlay',
            name: `Overlay: ${overlayOpt.label}`,
            mediaId: ovAsset.id,
            startTime: span.startTime,
            duration: finalDur,
            inPoint: 0,
            outPoint: Math.max(0.3, roundTime(ovAsset.duration || finalDur)),
            x: ovX,
            y: ovY,
            scale: ovScale,
            opacity: ovOpacity,
            blendMode: ovBlend,
            rotation: ovRot,
            fadeIn: 0.2,
            fadeOut: 0.2,
          };
          clips.push(ovClip);
        }
      }
    }
  }
  }

  // 6. Title Overlay populated with Message Title Line 1 & 2 (Universal Motion or Classic Title)
  if (plan.titleEnabled) {
    const timing = resolveTitleTimingValues(
      true,
      plan.titleStartMode,
      plan.titleOffsetSec,
      plan.titleDurationSec,
      bodyOffset,
      totalDur
    );

    if (plan.universalTitleTemplate && timing.startTime !== null && timing.duration > 0.2) {
      const liveUniversalTpl =
        listAllUniversalTemplates(true).find(
          (t) => t.metadata.id === plan.universalTitleTemplate!.metadata.id
        ) ?? plan.universalTitleTemplate;
      const mtSnapshot = universalToMotionTitle(liveUniversalTpl);
      const targetAspect: MotionTitleAspectRatio =
        plan.aspectRatio === '9:16'
          ? '9:16'
          : plan.aspectRatio === '1:1'
            ? '1:1'
            : '16:9';
      const userValues: Record<string, string> = {
        ...(plan.universalTitleUserValues ?? {}),
      };
      const lockedLayerIds = new Set(
        mtSnapshot.layers.filter((l) => l.locked).map((l) => l.id)
      );
      const unlockedTextFields = mtSnapshot.userEditableFields.filter(
        (f) =>
          (f.type === 'text' || f.type === 'textarea') &&
          (!f.layerId || !lockedLayerIds.has(f.layerId))
      );
      if (unlockedTextFields[0] && plan.titleLine1.trim()) {
        userValues[unlockedTextFields[0].key] = plan.titleLine1.trim();
      }
      if (unlockedTextFields[1] && plan.titleLine2.trim()) {
        userValues[unlockedTextFields[1].key] = plan.titleLine2.trim();
      }

      const mtClip: TextClip = {
        id: `se_${plan.index}_title`,
        trackId: 'track_text',
        type: 'text',
        name: `Motion: ${mtSnapshot.name}`,
        startTime: timing.startTime,
        duration: timing.duration,
        inPoint: 0,
        outPoint: timing.duration,
        text: [plan.titleLine1, plan.titleLine2].filter(Boolean).join('\n') || mtSnapshot.name,
        presetId: 'custom',
        fontFamily: 'Be Vietnam Pro',
        fontSize: 42,
        fontWeight: '700',
        color: '#F5F5F7',
        textAlign: 'center',
        x: 50,
        y: 50,
        maxWidthPercent: 90,
        backgroundColor: '#0B0C0E',
        backgroundOpacity: 0,
        opacity: 1,
        rotation: 0,
        fadeIn: 0,
        fadeOut: 0,
        textRole: 'main_title',
        motionTitle: {
          templateId: mtSnapshot.id,
          templateSnapshot: mtSnapshot,
          aspectRatio: targetAspect,
          userValues,
          userColors: { ...(plan.universalTitleUserColors ?? {}) },
          userLogos: { ...(plan.universalTitleUserLogos ?? {}) },
          selectedVariantId: liveUniversalTpl.animation.defaultVariantId,
          forceTransparentBg: true,
        },
      };
      clips.push(mtClip);
    } else {
      const allTemplates =
        titleTemplates.length > 0
          ? titleTemplates
          : createDefaultTitleTemplatesFromPresets();
      const chosenTpl =
        allTemplates.find((t) => t.id === plan.titleTemplateId) ?? allTemplates[0];
      if (chosenTpl && timing.startTime !== null && timing.duration > 0.2) {
      const tc = chosenTpl.textConfig;
      const isVertical = plan.aspectRatio === '9:16' || plan.aspectRatio === '4:5';
      const lines = [plan.titleLine1, plan.titleLine2].filter((s) => s.trim().length > 0);
      let lowerThird = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : undefined;
      if (lowerThird) {
        lowerThird.lines = lowerThird.lines.map((ln, idx) => {
          if (idx === 0 && plan.titleLine1.trim()) return { ...ln, text: plan.titleLine1 };
          if (idx === 1 && plan.titleLine2.trim()) return { ...ln, text: plan.titleLine2 };
          return ln;
        });
      }
      const animCfg =
        config.titleAnimationPreset && config.titleAnimationPreset !== 'none'
          ? getTitleAnimationPresetConfig(config.titleAnimationPreset)
          : tc.titleAnimation;
      const hasAnim = Boolean(animCfg && animCfg.preset !== 'none');

      const titleScaleFactor =
        typeof plan.titleScale === 'number' && plan.titleScale > 0
          ? plan.titleScale / (plan.titleScale > 5 ? 100 : 1)
          : 1;
      const tClip: TextClip = {
        id: `se_${plan.index}_title`,
        trackId: 'track_text',
        type: 'text',
        name: `Title: ${plan.titleLine1 || plan.messageTitle}`,
        startTime: timing.startTime,
        duration: timing.duration,
        inPoint: 0,
        outPoint: timing.duration,
        text: lines.length > 0 ? lines.join('\n') : tc.text,
        presetId: 'custom',
        fontFamily: tc.fontFamily || 'Be Vietnam Pro',
        fontSize: Math.max(
          14,
          Math.round(
            (tc.fontSize || 38) *
              (isVertical ? 0.92 : 1) *
              titleScaleFactor
          )
        ),
        fontWeight: tc.fontWeight || '700',
        color: tc.color || '#F5F5F7',
        textAlign: tc.textAlign || 'left',
        x: plan.titleX ?? config.titleX ?? tc.x ?? 34,
        y: plan.titleY ?? config.titleY ?? tc.y ?? 82,
        maxWidthPercent: config.titleMaxWidthPercent ?? tc.maxWidthPercent ?? 72,
        backgroundColor: tc.backgroundColor || '#0B0C0E',
        backgroundOpacity: tc.backgroundOpacity ?? 0,
        opacity: tc.opacity ?? 1,
        rotation: tc.rotation ?? 0,
        strokes: lowerThird ? undefined : tc.strokes?.map((s) => ({ ...s })),
        textShadow: lowerThird
          ? undefined
          : tc.textShadow
          ? { ...tc.textShadow }
          : undefined,
        fadeIn: hasAnim ? 0 : 0.25,
        fadeOut: hasAnim ? 0 : 0.3,
        lowerThird,
        textRole: 'main_title',
        titleAnimation: animCfg,
      };
      clips.push(tClip);
      }
    }
  }

  // 6b. Dedicated Motion Title channel (when selected in Mixer)
  if (plan.motionTitleEnabled && plan.motionTitleTemplateId && !plan.universalTitleTemplate) {
    const uTpl = listAllUniversalTemplates(true).find(
      (t) => t.metadata.id === plan.motionTitleTemplateId
    );
    if (uTpl) {
      const timing = resolveTitleTimingValues(
        true,
        plan.titleStartMode,
        plan.titleOffsetSec,
        plan.titleDurationSec,
        bodyOffset,
        totalDur
      );
      if (timing.startTime !== null && timing.duration > 0.2) {
        const mtSnapshot = universalToMotionTitle(uTpl);
        const targetAspect: MotionTitleAspectRatio =
          plan.aspectRatio === '9:16'
            ? '9:16'
            : plan.aspectRatio === '1:1'
              ? '1:1'
              : '16:9';
        const userValues: Record<string, string> = {};
        const lockedLayerIds = new Set(
          mtSnapshot.layers.filter((l) => l.locked).map((l) => l.id)
        );
        const unlockedTextFields = mtSnapshot.userEditableFields.filter(
          (f) =>
            (f.type === 'text' || f.type === 'textarea') &&
            (!f.layerId || !lockedLayerIds.has(f.layerId))
        );
        if (unlockedTextFields[0] && plan.titleLine1.trim()) {
          userValues[unlockedTextFields[0].key] = plan.titleLine1.trim();
        }
        if (unlockedTextFields[1] && plan.titleLine2.trim()) {
          userValues[unlockedTextFields[1].key] = plan.titleLine2.trim();
        }
        clips.push({
          id: `se_${plan.index}_motion_title`,
          trackId: 'track_text',
          type: 'text',
          name: `Motion: ${mtSnapshot.name}`,
          startTime: timing.startTime,
          duration: timing.duration,
          inPoint: 0,
          outPoint: timing.duration,
          text: [plan.titleLine1, plan.titleLine2].filter(Boolean).join('\n') || mtSnapshot.name,
          presetId: 'custom',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 42,
          fontWeight: '700',
          color: '#F5F5F7',
          textAlign: 'center',
          x: 50,
          y: 50,
          maxWidthPercent: 90,
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0,
          opacity: 1,
          rotation: 0,
          fadeIn: 0,
          fadeOut: 0,
          textRole: 'main_title',
          motionTitle: {
            templateId: mtSnapshot.id,
            templateSnapshot: mtSnapshot,
            aspectRatio: targetAspect,
            userValues,
            userColors: {},
            userLogos: {},
            selectedVariantId: uTpl.animation.defaultVariantId,
            forceTransparentBg: true,
          },
        });
      }
    }
  }

  // 7. Music Track
  const musicOpt = musicPool.find((m) => m.choiceId === plan.musicChoiceId) ?? null;
  if (musicOpt) {
    const mAsset = musicOpt.mediaAsset;
    mediaCollector.set(mAsset.id, mAsset);
    const span = resolveTimelineMusicSpanValues({
      enabled: true,
      timelineMode: plan.musicTimelineMode ?? config.musicTimelineMode ?? 'full_video',
      customStartAnchor: config.musicCustomStartAnchor ?? 'from_0',
      startSec: plan.musicStartSec ?? config.musicStartSec ?? 0,
      endMode: plan.musicEndMode ?? config.musicEndMode ?? 'to_end',
      endSec: plan.musicEndSec ?? config.musicEndSec ?? totalDur,
      introDur: bodyOffset,
      bodyDur: actualBodyDur,
      totalDur,
    });
    const spanDur = roundTime(Math.max(0.5, span.end - span.start));
    const seg = await resolveSmartMusicSlice(
      mAsset,
      spanDur,
      config.autoSmartTrimMusic,
      musicAnalysisCache
    );
    const aClip: AudioClip = {
      id: `se_${plan.index}_bgm`,
      trackId: 'track_audio',
      type: 'audio',
      name: mAsset.name,
      mediaId: mAsset.id,
      startTime: span.start,
      duration: spanDur,
      inPoint: seg.inPoint,
      outPoint: seg.outPoint,
      volume: Math.max(0, Math.min(1, plan.musicVolume ?? 0.8)),
      muted: false,
      gain: 1,
      loop: seg.loop,
      fadeIn: Math.max(0, Math.min(4, config.musicFadeInSec ?? 0.35)),
      fadeOut: Math.max(0, Math.min(4, config.musicFadeOutSec ?? 0.6)),
      audioRole: 'bgm',
    };
    clips.push(aClip);
  }

  // 8. Optional Voice / Narration Track assigned via BatchResourceMixer
  if (plan.voiceChoiceId) {
    const voiceOpt = musicPool.find((m) => m.choiceId === plan.voiceChoiceId) ?? null;
    if (voiceOpt) {
      const vAsset = voiceOpt.mediaAsset;
      mediaCollector.set(vAsset.id, vAsset);
      const voiceDur = roundTime(
        Math.min(
          Math.max(0.5, totalDur - bodyOffset),
          Math.max(0.5, vAsset.duration || bodyOffset || totalDur)
        )
      );
      clips.push({
        id: `se_${plan.index}_voice`,
        trackId: 'track_audio',
        type: 'audio',
        name: `Voice: ${vAsset.name}`,
        mediaId: vAsset.id,
        startTime: roundTime(bodyOffset),
        duration: voiceDur,
        inPoint: 0,
        outPoint: voiceDur,
        volume: Math.max(0, Math.min(1, plan.voiceVolume ?? 1)),
        muted: false,
        gain: 1,
        loop: false,
        fadeIn: 0.12,
        fadeOut: 0.2,
        audioRole: 'voice',
      });
    }
  }

  const now = Date.now();
  const project: ProjectState = {
    id: generateId('super_proj'),
    name: plan.outputName,
    aspectRatio: plan.aspectRatio,
    fps,
    resolution: getResolutionForAspectRatio(plan.aspectRatio),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips,
    media: Array.from(mediaCollector.values()),
    globalColor,
    customLuts: customLuts.length > 0 ? customLuts : undefined,
    createdAt: now,
    updatedAt: now,
  };

  return { project, warnings };
}
