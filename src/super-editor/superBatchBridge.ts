import type {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../music-sync/batchRhythmEngine';
import type {
  BatchOverlayLayerItem,
  BatchSceneClip,
  BatchVideoItem,
  FootageGroupTag,
} from '../batch-studio/types';
import { generateId, roundTime } from '../utils/timecode';
import type {
  SuperAssetGroup,
  SuperAssetRecord,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
} from './types';
import type { TimelineClip } from '../types/studio';
import type { TitleDesignTemplate } from '../types/template';
import { buildEditableTitleClipFromTemplate } from '../studio-shell/clipBuilderHelpers';
import { buildOverlayLayerItemFromUniversalTemplate } from '../batch-studio/motionOverlayInstance';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import {
  MOTION_OVERLAY_CHOICE_PREFIX,
  TITLE_OVERLAY_CHOICE_PREFIX,
  isTemplateOverlayChoiceId,
} from '../profile-system/overlayTemplateResolver';

export function mapSuperGroupToFootageTag(g: SuperAssetGroup): FootageGroupTag {
  return g;
}

/**
 * Converts frozen SuperCompositionPlanItem[] into independent BatchVideoItem[] records
 * so every video can be edited separately in BatchEditingRoomHost without affecting siblings.
 */
export function convertSuperPlansToBatchVideoItems(params: {
  plans: SuperCompositionPlanItem[];
  config: SuperEditorBatchConfig;
  assets: SuperAssetRecord[];
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  titleTemplates?: TitleDesignTemplate[];
}): BatchVideoItem[] {
  const {
    plans,
    config,
    assets,
    introPool,
    outroPool,
    musicPool,
    overlayPool,
    lutPool,
    titleTemplates = [],
  } = params;

  const assetById = new Map(assets.map((a) => [a.id, a]));

  return plans.map((plan) => {
    const scenes: BatchSceneClip[] = plan.scenes.map((sc, sIdx) => {
      const srcAsset = assetById.get(sc.assetId);
      const srcTotal = Math.max(0.4, srcAsset?.duration || sc.sourceOut || sc.durationSec);
      const cutTrans =
        sIdx > 0
          ? plan.resolvedTransitions?.find((c) => c.cutIndex === sIdx)
          : undefined;
      return {
        sceneId: generateId('sc'),
        order: sIdx + 1,
        sourceAssetId: sc.assetId,
        sourceName: sc.assetName,
        sourceType: 'video',
        sourceOrigin: srcAsset?.sourceOrigin === 'drive' ? 'drive' : 'project',
        footageGroup: mapSuperGroupToFootageTag(sc.resolvedGroup),
        sourceTotalDuration: srcTotal,
        inPoint: roundTime(sc.sourceIn),
        outPoint: roundTime(Math.min(srcTotal, sc.sourceOut)),
        duration: roundTime(sc.durationSec),
        speed: sc.speed || 1,
        loop: sc.loop,
        muteOriginalAudio: plan.muteOriginalAudioResolved ?? config.muteOriginalAudio,
        volume: (plan.muteOriginalAudioResolved ?? config.muteOriginalAudio) ? 0 : 1,
        fit: 'cover',
        transitionIn: cutTrans ? cutTrans.clipTransitionType : 'none',
        transitionDuration: cutTrans ? cutTrans.durationSec : 0,
      };
    });

    const thumbUrl = scenes
      .map((s) => assetById.get(s.sourceAssetId)?.thumbnailUrl)
      .find(Boolean);

    const introOpt = introPool.find((o) => o.choiceId === plan.introChoiceId) ?? null;
    const outroOpt = outroPool.find((o) => o.choiceId === plan.outroChoiceId) ?? null;
    const musicOpt = musicPool.find((m) => m.choiceId === plan.musicChoiceId) ?? null;
    const voiceOpt = plan.voiceChoiceId
      ? musicPool.find((m) => m.choiceId === plan.voiceChoiceId) ?? null
      : null;
    const overlayOpt = plan.overlayEnabled
      ? overlayPool.find((o) => o.choiceId === plan.overlayChoiceId) ?? null
      : null;
    const lutOpt = plan.lutEnabled
      ? lutPool.find((l) => l.choiceId === plan.lutChoiceId) ?? null
      : null;

    const introIsTpl = Boolean(plan.introChoiceId && isTemplateOverlayChoiceId(plan.introChoiceId));
    const introDur = introOpt
      ? roundTime(introOpt.duration)
      : introIsTpl
      ? roundTime(plan.introDuration || 3.5)
      : 0;
    const outroDur = outroOpt ? roundTime(outroOpt.duration) : 0;

    const overlays: BatchOverlayLayerItem[] = [];
    const buildOverlayLayer = (
      opt: BatchOverlayOption,
      layerPrefix: string,
      customStartTime?: number,
      customDurationSec?: number
    ): BatchOverlayLayerItem => ({
      id: generateId(layerPrefix),
      choiceId: opt.choiceId,
      label: opt.label,
      sourceType: opt.sourceType,
      mediaId: opt.mediaAsset.id,
      startTime: roundTime(
        customStartTime !== undefined
          ? customStartTime
          : plan.overlayTimingMode === 'after_intro' || plan.overlayTimingMode === 'body_only'
          ? introDur + (plan.overlayOffsetSec || 0)
          : plan.overlayOffsetSec || 0
      ),
      durationSec: roundTime(
        Math.max(
          0.4,
          customDurationSec !== undefined
            ? customDurationSec
            : opt.isVideo
            ? opt.mediaAsset.duration || plan.overlayDurationSec || plan.bodyDuration
            : plan.overlayDurationSec ?? plan.bodyDuration
        )
      ),
      x: plan.overlayX ?? 50,
      y: plan.overlayY ?? 50,
      scale: plan.overlayScale ?? 100,
      opacity: plan.overlayOpacity ?? 0.85,
      blendMode: plan.overlayBlendMode || 'source-over',
      rotation: plan.overlayRotation ?? 0,
      fadeInSec: 0.2,
      fadeOutSec: 0.2,
      endHandling: plan.overlayEndMode === 'before_outro' ? 'stop_before_outro' : 'duration',
      enabled: true,
      layerOrder: (overlays.length + 1) * 10,
    });

    const universalAllTemplates = listAllUniversalTemplates(true);
    const titleTplById = new Map(titleTemplates.map((t) => [t.id, t]));

    // Emit ALL assigned Overlay layers (0, 1, or many per video)
    const overlayChoiceList =
      plan.overlayChoiceIds && plan.overlayChoiceIds.length > 0
        ? plan.overlayChoiceIds
        : plan.overlayEnabled && plan.overlayChoiceId
        ? [plan.overlayChoiceId]
        : [];
    const baseOvStart = roundTime(
      plan.overlayTimingMode === 'after_intro' || plan.overlayTimingMode === 'body_only'
        ? introDur + (plan.overlayOffsetSec || 0)
        : plan.overlayOffsetSec || 0
    );
    const ovSpanWindow = Math.max(1.5, plan.bodyDuration - (plan.overlayOffsetSec || 0));
    const ovStaggerStep =
      overlayChoiceList.length > 1
        ? ovSpanWindow / overlayChoiceList.length
        : 0;

    overlayChoiceList.forEach((cid, ovIdx) => {
      if (!cid) return;
      const opt = overlayPool.find((o) => o.choiceId === cid) ?? null;
      const staggeredStart =
        overlayChoiceList.length > 1
          ? roundTime(
              Math.min(
                introDur + Math.max(0, plan.bodyDuration - 0.8),
                baseOvStart + ovIdx * ovStaggerStep
              )
            )
          : baseOvStart;

      if (opt) {
        const defaultDur = opt.isVideo
          ? opt.mediaAsset.duration || plan.overlayDurationSec || plan.bodyDuration
          : plan.overlayDurationSec ??
            (overlayChoiceList.length > 1
              ? Math.max(1.5, ovStaggerStep)
              : plan.bodyDuration);
        overlays.push(buildOverlayLayer(opt, 'ovl', staggeredStart, defaultDur));
        return;
      }

      if (isTemplateOverlayChoiceId(cid)) {
        if (cid.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
          const tplId = cid.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
          const uTpl = universalAllTemplates.find((t) => t.metadata.id === tplId);
          if (uTpl) {
            const item = buildOverlayLayerItemFromUniversalTemplate(uTpl, {
              startTime: staggeredStart,
              maxDurationHint:
                plan.overlayDurationSec ??
                (overlayChoiceList.length > 1
                  ? Math.max(1.5, ovStaggerStep)
                  : plan.bodyDuration),
              layerOrder: (overlays.length + 1) * 10,
              displayModeOverride: 'overlay',
              line1: plan.titleLine1 || plan.messageTitle,
              line2: plan.titleLine2,
            });
            overlays.push({
              ...item,
              x: plan.overlayX ?? item.x,
              y: plan.overlayY ?? item.y,
              scale: plan.overlayScale ?? item.scale,
              opacity: plan.overlayOpacity ?? item.opacity,
              rotation: plan.overlayRotation ?? item.rotation,
              endHandling:
                plan.overlayEndMode === 'before_outro'
                  ? 'stop_before_outro'
                  : item.endHandling,
            });
          }
        } else {
          const tId = cid.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)
            ? cid.slice(TITLE_OVERLAY_CHOICE_PREFIX.length)
            : '';
          const matchedTpl = tId ? titleTplById.get(tId) : undefined;
          overlays.push({
            id: generateId('ovl_tpl'),
            choiceId: cid,
            label: matchedTpl?.name || plan.overlayLabel || 'Mẫu Title / Motion',
            sourceType: 'template',
            mediaId: undefined,
            startTime: staggeredStart,
            durationSec: roundTime(
              Math.max(
                0.4,
                plan.overlayDurationSec ??
                  matchedTpl?.duration ??
                  (overlayChoiceList.length > 1
                    ? Math.max(1.5, ovStaggerStep)
                    : plan.bodyDuration)
              )
            ),
            x: plan.overlayX ?? 50,
            y: plan.overlayY ?? 50,
            scale: plan.overlayScale ?? 100,
            opacity: plan.overlayOpacity ?? 0.85,
            blendMode: plan.overlayBlendMode || 'source-over',
            rotation: plan.overlayRotation ?? 0,
            fadeInSec: 0.2,
            fadeOutSec: 0.2,
            endHandling:
              plan.overlayEndMode === 'before_outro' ? 'stop_before_outro' : 'duration',
            enabled: true,
            layerOrder: (overlays.length + 1) * 10,
          });
        }
      }
    });

    // Motion Assets mixer channel -> structured editable BatchOverlayLayerItems (supports multiple Motion Title / Motion Graphic layers)
    const hasUniversalTitle = Boolean(plan.titleEnabled && plan.universalTitleTemplate);
    const universalTplLive = hasUniversalTitle
      ? universalAllTemplates.find(
          (t) => t.metadata.id === plan.universalTitleTemplate!.metadata.id
        ) ?? plan.universalTitleTemplate!
      : null;

    const motionIdList =
      plan.motionTitleTemplateIds && plan.motionTitleTemplateIds.length > 0
        ? plan.motionTitleTemplateIds
        : plan.motionTitleEnabled && plan.motionTitleTemplateId
        ? [plan.motionTitleTemplateId]
        : [];
    const dedupedMotionIds = motionIdList.filter(
      (mtId) =>
        !overlayChoiceList.includes(`${MOTION_OVERLAY_CHOICE_PREFIX}${mtId}`)
    );
    const mtBaseStart = roundTime(
      plan.titleStartMode === 'after_intro'
        ? introDur + (plan.titleOffsetSec || 0)
        : plan.titleOffsetSec || 0
    );
    const mtStep =
      dedupedMotionIds.length > 1
        ? Math.max(1.5, plan.bodyDuration / dedupedMotionIds.length)
        : 0;

    dedupedMotionIds.forEach((mtId, mtIdx) => {
      const uTpl = universalAllTemplates.find((t) => t.metadata.id === mtId);
      if (!uTpl) return;
      const mtStart =
        dedupedMotionIds.length > 1
          ? roundTime(
              Math.min(
                introDur + Math.max(0, plan.bodyDuration - 0.8),
                mtBaseStart + mtIdx * mtStep
              )
            )
          : mtBaseStart;
      const item = buildOverlayLayerItemFromUniversalTemplate(uTpl, {
        startTime: mtStart,
        maxDurationHint: Math.max(
          0.5,
          plan.titleDurationSec || uTpl.timing.totalDurationSec || 4
        ),
        layerOrder: (overlays.length + 1) * 10,
        line1: plan.titleLine1 || plan.messageTitle,
        line2: plan.titleLine2,
      });
      overlays.push(item);
    });

    // Extra Title segments (if user assigned >1 Title template to this video)
    const extraCustomClips: TimelineClip[] = [];
    const titleIdList =
      plan.titleTemplateIds && plan.titleTemplateIds.length > 0
        ? plan.titleTemplateIds
        : plan.titleEnabled && plan.titleTemplateId
        ? [plan.titleTemplateId]
        : [];
    const primaryTitleDuration =
      titleIdList.length > 1
        ? roundTime(
            Math.max(
              1.2,
              Math.min(
                plan.titleDurationSec || 4,
                Math.max(1.5, (plan.bodyDuration - (plan.titleOffsetSec || 0)) / titleIdList.length)
              )
            )
          )
        : roundTime(Math.max(0.5, plan.titleDurationSec || 4.0));

    if (plan.titleEnabled && titleIdList.length > 1) {
      const firstStart = roundTime(
        plan.titleStartMode === 'after_intro'
          ? introDur + (plan.titleOffsetSec || 0)
          : plan.titleOffsetSec || 0
      );
      const slotSpan = Math.max(
        1.2,
        (plan.bodyDuration - (plan.titleOffsetSec || 0)) / titleIdList.length
      );
      for (let tIdx = 1; tIdx < titleIdList.length; tIdx++) {
        const tId = titleIdList[tIdx];
        const tpl = titleTplById.get(tId) ?? titleTemplates[0];
        if (!tpl) continue;
        const segStart = roundTime(
          Math.min(
            introDur + Math.max(0, plan.bodyDuration - 0.8),
            firstStart + tIdx * slotSpan
          )
        );
        const segDur = roundTime(
          Math.max(
            0.5,
            Math.min(
              primaryTitleDuration,
              introDur + plan.bodyDuration - segStart
            )
          )
        );
        const clip = buildEditableTitleClipFromTemplate(
          tpl,
          segStart,
          plan.aspectRatio,
          {
            line1: plan.titleLine1 || plan.messageTitle,
            line2: plan.titleLine2,
            duration: segDur,
            trackId: 'track_text',
          }
        );
        extraCustomClips.push({
          ...clip,
          id: generateId(`title_seg_${tIdx + 1}`),
          x: plan.titleX ?? clip.x,
          y: plan.titleY ?? clip.y,
        });
      }
    }

    const musicDur = Math.max(0.5, musicOpt?.mediaAsset.duration || plan.totalDuration || 20);
    const voiceDur = Math.max(0.5, voiceOpt?.mediaAsset.duration || plan.bodyDuration || 10);

    return {
      id: plan.planId || generateId(`batch_vid_${plan.index}`),
      index: plan.index,
      code: `Video ${String(plan.index).padStart(3, '0')}`,
      name: plan.outputName,
      aspectRatio: plan.aspectRatio,
      exportResolution: plan.exportResolution || config.exportResolution || '1080p',
      fps: plan.fpsOverride ?? 30,
      profileId: plan.editingProfileId || plan.profile.id,
      profileName: plan.editingProfileName || plan.profile.name,
      profilePattern: plan.profile.pattern,
      seedVariant: plan.seedVariant,
      muteOriginalAudio: plan.muteOriginalAudioResolved ?? config.muteOriginalAudio,
      editStatus: 'unedited',
      resourceStatus: scenes.some((s) => !s.sourceAssetId)
        ? 'missing'
        : scenes.some((s) => s.loop)
        ? 'warning'
        : 'ok',
      isCompletedMarked: false,
      thumbnailUrl: thumbUrl,
      scenes,
      intro: {
        enabled: Boolean((introOpt || introIsTpl) && introDur > 0),
        mode: !introOpt && !introIsTpl
          ? 'none'
          : introIsTpl
          ? 'creative'
          : introOpt?.sourceType === 'drive_media'
          ? 'drive'
          : 'library',
        choiceId: introOpt?.choiceId || (introIsTpl ? plan.introChoiceId : ''),
        label: introOpt?.label || (introIsTpl ? plan.introLabel : 'Không dùng Intro'),
        durationSec: introDur,
        sourceMode: introIsTpl
          ? plan.introChoiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)
            ? 'motion_title'
            : 'title_template'
          : 'media',
        titleTemplateId:
          introIsTpl && plan.introChoiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)
            ? plan.introChoiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length)
            : undefined,
        motionTitleId:
          introIsTpl && plan.introChoiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)
            ? plan.introChoiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length)
            : undefined,
      },
      outro: {
        enabled: Boolean(outroOpt && outroDur > 0),
        mode: !outroOpt ? 'none' : 'manual',
        choiceId: outroOpt?.choiceId || '',
        label: outroOpt?.label || 'Không dùng Outro',
        durationSec: outroDur,
        sourceScope: 'library',
      },
      title: {
        enabled: Boolean(plan.titleEnabled),
        libraryKind: universalTplLive
          ? universalTplLive.kind === 'motion_graphic'
            ? 'motion_studio'
            : 'motion_title'
          : 'title',
        templateId: universalTplLive
          ? universalTplLive.metadata.id
          : plan.titleTemplateId || '',
        templateName: universalTplLive
          ? universalTplLive.metadata.name
          : plan.titleTemplateName || 'Title',
        line1: plan.titleLine1 || '',
        line2: plan.titleLine2 || '',
        startMode: plan.titleStartMode,
        offsetSec: plan.titleOffsetSec,
        startTime: roundTime(
          plan.titleStartMode === 'after_intro' ? introDur + plan.titleOffsetSec : plan.titleOffsetSec
        ),
        durationSec: primaryTitleDuration,
        x: plan.titleX ?? 50,
        y: plan.titleY ?? 80,
        scale: plan.titleScale ?? 100,
        maxWidthPercent: config.titleMaxWidthPercent ?? 76,
        animationPreset: config.titleAnimationPreset ?? 'slide_up',
      },
      overlays,
      voice: {
        enabled: Boolean(voiceOpt),
        sourceOrigin: voiceOpt ? 'project' : 'none',
        mediaId: voiceOpt?.mediaAsset.id,
        assetName: voiceOpt?.label,
        assetDurationSec: voiceOpt ? voiceDur : 0,
        startTime: introDur,
        inPoint: 0,
        outPoint: voiceOpt ? roundTime(Math.min(voiceDur, plan.bodyDuration + outroDur)) : 0,
        volume: plan.voiceVolume ?? 1,
        muted: false,
        fadeInSec: 0.15,
        fadeOutSec: 0.2,
        loop: false,
      },
      music: {
        enabled: Boolean(musicOpt),
        choiceId: musicOpt?.choiceId || '',
        label: musicOpt?.label || 'Không dùng nhạc nền',
        sourceOrigin:
          musicOpt?.sourceType === 'drive_media'
            ? 'drive'
            : musicOpt?.sourceType === 'brand_asset'
            ? 'brand'
            : 'project',
        mediaId: musicOpt?.mediaAsset.id,
        assetDurationSec: musicDur,
        timelineMode: plan.musicTimelineMode ?? config.musicTimelineMode ?? 'full_video',
        startTime: 0,
        endTime: plan.totalDuration,
        inPoint: 0,
        outPoint: roundTime(Math.min(musicDur, plan.totalDuration)),
        volume: plan.musicVolume ?? config.musicVolume ?? 0.85,
        fadeInSec: config.musicFadeInSec ?? 0.35,
        fadeOutSec: config.musicFadeOutSec ?? 0.6,
        shortPolicy: 'loop',
        autoSmartTrim: config.autoSmartTrimMusic,
        muted: false,
      },
      lut: {
        enabled: Boolean(lutOpt),
        choiceId: lutOpt?.choiceId || '',
        label: lutOpt?.label || 'Không dùng LUT',
        sourceType: lutOpt?.sourceType || 'builtin',
        lutId: lutOpt?.lut.id || '',
        intensity: plan.lutIntensity ?? 0.75,
        applyScope: plan.lutApplyScope ?? 'body_only',
        startTime: 0,
        endMode: plan.lutEndMode ?? 'to_end',
        endTime: plan.totalDuration,
        adjustments: { ...(config.lutAdjustments || { exposure: 0, contrast: 0, saturation: 0, temperature: 0 }) },
        duotone: plan.colorDuotone ? { ...plan.colorDuotone } : undefined,
      },
      endingTransition: plan.endingTransition ?? 'none',
      endingDurationSec: plan.endingDurationSec ?? 0.5,
      extraCustomClips,
      updatedAt: Date.now(),
    };
  });
}
