import {
  DEFAULT_EDITING_PROFILES,
  createCrossBatchFootprint,
  createSeededRandom,
  getEnabledAspectRatiosForProfile,
  planMainBodyScenesFromProfile,
} from '../profile-system/profileEngine';
import type {
  EditingProfile,
  ProfileFootageItem,
} from '../profile-system/types';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../music-sync/batchRhythmEngine';
import { getCleanVideoIntervals } from '../music-sync/syncPlanner';
import { getLiveTransitionRegistry, getTransitionGovernanceSnapshot } from '../transitions/transitionClient';
import { resolveTransitionsForCutSequence } from '../transitions/transitionPlanner';
import { AspectRatio, MediaAsset } from '../types/studio';
import { RhythmProfileItem } from '../types/template';
import { roundTime } from '../utils/timecode';
import {
  buildLockedAssignmentsMap,
  createDefaultBatchResourceMixerConfig,
  normalizeBatchResourceMixerConfig,
  type BatchResourceMixerConfig,
  type MixerSlotMismatchInfo,
} from './batchResourceMixer';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import {
  MOTION_OVERLAY_CHOICE_PREFIX,
  TITLE_OVERLAY_CHOICE_PREFIX,
  isTemplateOverlayChoiceId,
} from '../profile-system/overlayTemplateResolver';
import {
  SUPER_ASSET_GROUPS,
  SuperAssetGroup,
  SuperAssetRecord,
  SuperBatchFeasibilityReport,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
  SuperMessageItem,
  SuperSceneSlotPlan,
} from './types';

export function superAssetToMediaAsset(rec: SuperAssetRecord): MediaAsset {
  return {
    id: rec.id,
    name: rec.name,
    type: 'video',
    mimeType: rec.mimeType || 'video/mp4',
    size: rec.size,
    duration: Math.max(0.2, rec.duration || 3),
    width: rec.width,
    height: rec.height,
    fps: rec.fps,
    isVfr: rec.isVfr,
    hasAudio: rec.hasAudio,
    thumbnailUrl: rec.thumbnailUrl,
    objectUrl: rec.objectUrl,
    blob: rec.blob,
    createdAt: rec.createdAt,
  };
}

export function superAssetsToProfileFootage(assets: SuperAssetRecord[]): ProfileFootageItem[] {
  return assets.map((a) => ({
    id: a.id,
    name: a.name,
    group: a.group,
    duration: Math.max(0.25, a.duration || 3),
    usableIntervals:
      a.analysis && a.analysis.canDecode
        ? getCleanVideoIntervals(a.analysis)
        : undefined,
    markedRanges: a.markedRanges?.map((mr) => ({
      startSec: mr.startSec,
      endSec: mr.endSec,
      label: mr.label,
    })),
  }));
}

export interface SuperPoolGroupSummary {
  group: SuperAssetGroup;
  label: string;
  count: number;
  analyzedCount: number;
  totalDurationSec: number;
  usableDurationSec: number;
}

export function summarizeSuperAssetPools(assets: SuperAssetRecord[]): {
  byGroup: Record<SuperAssetGroup, SuperPoolGroupSummary>;
  totalAssets: number;
  totalAnalyzed: number;
} {
  const byGroup = {} as Record<SuperAssetGroup, SuperPoolGroupSummary>;
  for (const g of SUPER_ASSET_GROUPS) {
    byGroup[g.id] = {
      group: g.id,
      label: g.label,
      count: 0,
      analyzedCount: 0,
      totalDurationSec: 0,
      usableDurationSec: 0,
    };
  }

  let totalAnalyzed = 0;
  for (const a of assets) {
    const entry = byGroup[a.group];
    if (!entry) continue;
    entry.count += 1;
    entry.totalDurationSec = roundTime(entry.totalDurationSec + (a.duration || 0));
    if (a.analysis) {
      entry.analyzedCount += 1;
      totalAnalyzed += 1;
      const cleanSum = getCleanVideoIntervals(a.analysis).reduce(
        (s, iv) => s + Math.max(0, iv.end - iv.start),
        0
      );
      entry.usableDurationSec = roundTime(entry.usableDurationSec + cleanSum);
    } else {
      entry.usableDurationSec = roundTime(
        entry.usableDurationSec + Math.max(0.2, a.duration || 0)
      );
    }
  }

  return { byGroup, totalAssets: assets.length, totalAnalyzed };
}

export function resolveEditingProfilePickMode(
  config: SuperEditorBatchConfig
): 'random_all' | 'random_selected' | 'round_robin_selected' {
  if (config.editingProfilePickMode) {
    return config.editingProfilePickMode;
  }
  if (config.profileMode === 'auto') {
    return 'random_all';
  }
  if ((config.selectedEditingProfileIds ?? []).length > 0) {
    return 'round_robin_selected';
  }
  return 'random_all';
}

function getSelectedEditingProfiles(
  editingProfiles: EditingProfile[],
  config: SuperEditorBatchConfig
): EditingProfile[] {
  const pool =
    editingProfiles.length > 0 ? editingProfiles.filter((p) => p.active) : DEFAULT_EDITING_PROFILES;
  const effectivePool = pool.length > 0 ? pool : DEFAULT_EDITING_PROFILES;

  const pickMode = resolveEditingProfilePickMode(config);
  if (pickMode === 'random_all') {
    return effectivePool;
  }

  const selectedIds = config.selectedEditingProfileIds ?? [];
  if (selectedIds.length > 0) {
    const matched = effectivePool.filter((p) => selectedIds.includes(p.id));
    if (matched.length > 0) return matched;
  }
  return effectivePool;
}

export function evaluateSuperBatchFeasibility(params: {
  assets: SuperAssetRecord[];
  editingProfiles?: EditingProfile[];
  rhythmProfiles?: RhythmProfileItem[];
  config: SuperEditorBatchConfig;
  requestedCount?: number;
}): SuperBatchFeasibilityReport {
  const { assets, editingProfiles = DEFAULT_EDITING_PROFILES, config, requestedCount } = params;
  const targetCount = Math.max(
    1,
    Math.min(30, Math.round(requestedCount ?? config.videoCount ?? 5))
  );

  const perGroupStats: Record<SuperAssetGroup, { count: number; totalSec: number }> = {
    brand: { count: 0, totalSec: 0 },
    broll: { count: 0, totalSec: 0 },
    product: { count: 0, totalSec: 0 },
    production: { count: 0, totalSec: 0 },
  };

  let totalPoolSeconds = 0;
  for (const a of assets) {
    const usable =
      a.analysis && a.analysis.canDecode
        ? getCleanVideoIntervals(a.analysis).reduce(
            (s, iv) => s + Math.max(0, iv.end - iv.start),
            0
          )
        : Math.max(0.2, a.duration || 0);
    const dur = usable > 0 ? usable : Math.max(0.2, a.duration || 0);
    totalPoolSeconds = roundTime(totalPoolSeconds + dur);
    if (perGroupStats[a.group]) {
      perGroupStats[a.group].count += 1;
      perGroupStats[a.group].totalSec = roundTime(perGroupStats[a.group].totalSec + dur);
    }
  }

  const activeProfiles = getSelectedEditingProfiles(editingProfiles, config);
  const durations = activeProfiles.map((p) =>
    p.duration.mode === 'fixed' ? p.duration.fixedSec : p.duration.maxSec
  );
  const minDurations = activeProfiles.map((p) =>
    p.duration.mode === 'fixed' ? p.duration.fixedSec : p.duration.minSec
  );

  const longestProfileDuration = durations.length > 0 ? roundTime(Math.max(...durations)) : 0;
  const shortestProfileDuration = minDurations.length > 0 ? roundTime(Math.min(...minDurations)) : 0;
  const avgDur =
    durations.length > 0 ? durations.reduce((s, d) => s + d, 0) / durations.length : 30;

  const maxCreatableVideos =
    assets.length === 0
      ? 0
      : config.avoidDuplicateAcrossBatch
      ? Math.max(1, Math.floor(totalPoolSeconds / Math.max(1, shortestProfileDuration || avgDur)))
      : 30;

  let isFeasible = true;
  let shortageReason: string | null = null;
  if (assets.length === 0) {
    isFeasible = false;
    shortageReason =
      'Kho Video 4 nhóm đang trống. Hãy thêm ít nhất 1 video ở Tab 1. Kho Video 4 Nhóm.';
  } else if (
    config.avoidDuplicateAcrossBatch &&
    totalPoolSeconds < targetCount * Math.max(1, shortestProfileDuration || avgDur)
  ) {
    isFeasible = false;
    shortageReason = `Tổng thời lượng kho (${totalPoolSeconds.toFixed(1)}s) đủ dựng tối đa ~${maxCreatableVideos} video không trùng đoạn cắt (${targetCount} video yêu cầu sẽ tự dùng lại một số đoạn có kiểm soát).`;
  }

  return {
    isFeasible,
    requestedCount: targetCount,
    maxCreatableVideos: Math.min(30, maxCreatableVideos),
    totalPoolSeconds,
    totalPoolCount: assets.length,
    longestProfileDuration,
    shortestProfileDuration,
    candidateProfilesCount: activeProfiles.length,
    shortageReason,
    perGroupStats,
  };
}

export function buildEffectiveMixerFromConfig(
  config: SuperEditorBatchConfig
): BatchResourceMixerConfig {
  if (config.resourceMixer) {
    return normalizeBatchResourceMixerConfig(config.resourceMixer);
  }

  const def = createDefaultBatchResourceMixerConfig();
  return {
    ...def,
    intro: {
      ...def.intro,
      enabled: config.introMode !== 'none',
      mode:
        config.introMode === 'manual'
          ? 'manual'
          : config.introMode === 'auto_no_repeat'
          ? 'no_immediate_repeat'
          : 'round_robin',
      manualChoiceId: config.introChoiceId || 'shared_default',
    },
    outro: {
      ...def.outro,
      enabled: config.outroMode !== 'none',
      mode:
        config.outroMode === 'manual'
          ? 'manual'
          : config.outroMode === 'auto_no_repeat'
          ? 'no_immediate_repeat'
          : 'round_robin',
      manualChoiceId: config.outroChoiceId || 'shared_default',
    },
    music: {
      ...def.music,
      enabled: config.musicMode !== 'none',
      mode:
        config.musicMode === 'manual'
          ? 'manual'
          : config.musicMode === 'auto_no_repeat'
          ? 'no_immediate_repeat'
          : 'round_robin',
      manualChoiceId: config.musicChoiceId || '',
    },
    title: {
      ...def.title,
      enabled: config.titleEnabled,
      mode: config.titleMode === 'single' ? 'manual' : 'round_robin',
      manualChoiceId: config.titleTemplateId || '',
      poolChoiceIds: config.titleRandomTemplateIds || [],
    },
    motionTitle: {
      ...def.motionTitle,
      enabled: Boolean(config.universalTitleTemplate),
      mode: 'manual',
      manualChoiceId: config.universalTitleTemplate?.metadata.id || '',
    },
    overlay: {
      ...def.overlay,
      enabled: config.overlayEnabled,
      mode: config.overlayMode === 'single' ? 'manual' : 'no_immediate_repeat',
      manualChoiceId: config.overlayChoiceId || '',
      poolChoiceIds: config.overlayRandomChoiceIds || [],
    },
    lut: {
      ...def.lut,
      enabled: config.lutEnabled,
      mode: config.lutMode === 'single' ? 'manual' : 'no_immediate_repeat',
      manualChoiceId: config.lutChoiceId || '',
      poolChoiceIds: config.lutRandomChoiceIds || [],
    },
  };
}

/**
 * Unified Batch Planner powered strictly by EditingProfile rulebooks (body footage only)
 * + independent BatchResourceMixer (LUT, Music, Intro, Outro, Title, Overlay, Voice).
 */
export function buildSuperBatchCompositionPlans(params: {
  messages?: SuperMessageItem[];
  assets: SuperAssetRecord[];
  editingProfiles?: EditingProfile[];
  rhythmProfiles?: RhythmProfileItem[];
  config: SuperEditorBatchConfig;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  voicePool?: BatchMusicOption[];
  titleTemplateIds?: string[];
  titleTemplateNamesById?: Record<string, string>;
  motionTitleTemplateIds?: string[];
  motionTitleNamesById?: Record<string, string>;
  planSeed?: number;
  overrideCount?: number;
}): {
  plans: SuperCompositionPlanItem[];
  errors: string[];
  mismatches?: MixerSlotMismatchInfo[];
} {
  const {
    messages = [],
    assets,
    editingProfiles = DEFAULT_EDITING_PROFILES,
    config,
    introPool,
    outroPool,
    musicPool,
    overlayPool,
    lutPool,
    voicePool = [],
    titleTemplateIds = [],
    titleTemplateNamesById = {},
    motionTitleTemplateIds,
    motionTitleNamesById,
    planSeed = 1,
    overrideCount,
  } = params;

  const errors: string[] = [];
  if (assets.length === 0) {
    errors.push(
      'Kho tài nguyên 4 nhóm đang trống. Hãy tải ít nhất 1 video vào BRAND, B-ROLL, PRODUCT hoặc PRODUCTION.'
    );
    return { plans: [], errors };
  }

  const targetCount = Math.max(
    1,
    Math.min(30, Math.round(overrideCount ?? config.videoCount ?? 5))
  );

  const pickMode = resolveEditingProfilePickMode(config);
  const selectedProfiles = getSelectedEditingProfiles(editingProfiles, config);

  // Build (profile, aspectRatio) combinations honoring runtime Aspect Ratio overrides WITHOUT mutating source Profile
  const profileRatioTasks: Array<{ profile: EditingProfile; aspectRatio: AspectRatio }> = [];
  for (const prof of selectedProfiles) {
    const enabledRatios = getEnabledAspectRatiosForProfile(
      prof,
      config.runtimeAspectRatioOverrides
    );
    for (const r of enabledRatios) {
      profileRatioTasks.push({ profile: prof, aspectRatio: r });
    }
  }
  if (profileRatioTasks.length === 0) {
    profileRatioTasks.push({
      profile: selectedProfiles[0],
      aspectRatio: config.aspectRatio || '9:16',
    });
  }

  // Assign per-video Profile tasks using random_all / random_selected (no-repeat bag) or round_robin_selected
  const assignedTasks: Array<{ profile: EditingProfile; aspectRatio: AspectRatio }> = [];
  if (pickMode === 'round_robin_selected') {
    for (let i = 0; i < targetCount; i++) {
      assignedTasks.push(profileRatioTasks[i % profileRatioTasks.length]);
    }
  } else {
    const profileRand = createSeededRandom(planSeed * 97 + 13);
    const shuffleTasks = <T,>(items: T[]): T[] => {
      const arr = [...items];
      for (let j = arr.length - 1; j > 0; j--) {
        const k = Math.floor(profileRand() * (j + 1));
        const tmp = arr[j];
        arr[j] = arr[k];
        arr[k] = tmp;
      }
      return arr;
    };

    const distinctProfileCount = new Set(profileRatioTasks.map((t) => t.profile.id)).size;
    let bag = shuffleTasks(profileRatioTasks);
    const usedProfileIdsInRound = new Set<string>();
    const ratioUsageCount = new Map<AspectRatio, number>();
    let prevProfileId = '';

    for (let i = 0; i < targetCount; i++) {
      if (bag.length === 0) {
        bag = shuffleTasks(profileRatioTasks);
      }
      if (usedProfileIdsInRound.size >= distinctProfileCount) {
        usedProfileIdsInRound.clear();
      }

      // Prefer profiles not yet used in this round; fallback to avoiding immediate repeat
      let candidates = bag.filter((t) => !usedProfileIdsInRound.has(t.profile.id));
      if (candidates.length === 0) {
        candidates = bag.filter((t) => t.profile.id !== prevProfileId);
      }
      if (candidates.length === 0) {
        candidates = bag;
      }

      // Among unused-profile candidates, balance selected aspect ratios fairly
      let minRatioUse = Infinity;
      for (const c of candidates) {
        const used = ratioUsageCount.get(c.aspectRatio) ?? 0;
        if (used < minRatioUse) minRatioUse = used;
      }
      const balancedCandidates = candidates.filter(
        (c) => (ratioUsageCount.get(c.aspectRatio) ?? 0) === minRatioUse
      );
      const picked =
        balancedCandidates[Math.floor(profileRand() * balancedCandidates.length)] ??
        candidates[0] ??
        profileRatioTasks[0];

      const bagIdx = bag.indexOf(picked);
      if (bagIdx >= 0) {
        bag.splice(bagIdx, 1);
      }

      assignedTasks.push(picked);
      usedProfileIdsInRound.add(picked.profile.id);
      ratioUsageCount.set(picked.aspectRatio, (ratioUsageCount.get(picked.aspectRatio) ?? 0) + 1);
      prevProfileId = picked.profile.id;
    }
  }

  const footagePool = superAssetsToProfileFootage(assets);
  const footprint = createCrossBatchFootprint(footagePool);

  const effectiveMixer = buildEffectiveMixerFromConfig(config);
  const customIntros = introPool.filter((o) => o.sourceType !== 'shared_default');
  const introIds = (customIntros.length > 0 ? customIntros : introPool).map((o) => o.choiceId);
  const customOutros = outroPool.filter((o) => o.sourceType !== 'shared_default');
  const outroIds = (customOutros.length > 0 ? customOutros : outroPool).map((o) => o.choiceId);
  const musicIds = musicPool.map((m) => m.choiceId);
  const resolvedTitleIds =
    titleTemplateIds.length > 0
      ? titleTemplateIds
      : config.titleTemplateId
      ? [config.titleTemplateId]
      : [];

  let resolvedMotionTitleIds = motionTitleTemplateIds;
  let resolvedMotionTitleNames = motionTitleNamesById;
  if (!resolvedMotionTitleIds || !resolvedMotionTitleNames) {
    try {
      const universalAll = listAllUniversalTemplates(true);
      if (!resolvedMotionTitleIds) {
        resolvedMotionTitleIds = universalAll.map((t) => t.metadata.id);
      }
      if (!resolvedMotionTitleNames) {
        resolvedMotionTitleNames = Object.fromEntries(
          universalAll.map((t) => [t.metadata.id, t.metadata.name])
        );
      }
    } catch {
      resolvedMotionTitleIds = resolvedMotionTitleIds ?? [];
      resolvedMotionTitleNames = resolvedMotionTitleNames ?? {};
    }
  }

  const graphicOverlayIds = [
    ...overlayPool.map((o) => o.choiceId),
    ...resolvedTitleIds.map((id) => `tpl_title:${id}`),
    ...(resolvedMotionTitleIds ?? []).map((id) => `tpl_motion:${id}`),
  ];
  const lutIds = lutPool.map((l) => l.choiceId);
  const voiceIds = voicePool.map((v) => v.choiceId);

  const lockedResult = buildLockedAssignmentsMap({
    mixer: effectiveMixer,
    batchCount: targetCount,
    seed: planSeed,
    existingLocked: config.mixerLockedAssignments,
    existingMultiLocked: config.mixerMultiAssignments,
    preserveExisting: Boolean(config.mixerLockedAssignments || config.mixerMultiAssignments),
    pools: {
      introIds,
      outroIds,
      lutIds,
      musicIds,
      titleIds: resolvedTitleIds,
      motionTitleIds: resolvedMotionTitleIds,
      overlayIds: graphicOverlayIds,
      voiceIds,
    },
  });

  const prefix =
    (config.batchNamePrefix || 'SuperVideo')
      .trim()
      .replace(/[^\w\u00C0-\u1EF9-]+/g, '_') || 'SuperVideo';

  const titleBank = (config.titleContentBank || []).filter(
    (item) => item.line1.trim() || item.line2.trim()
  );
  const selectedMessagesFallback = messages.filter((m) => m.selectedForBatch);

  const plans: SuperCompositionPlanItem[] = [];

  for (let i = 0; i < targetCount; i++) {
    const itemNum = i + 1;
    const task = assignedTasks[i] ?? profileRatioTasks[i % profileRatioTasks.length];
    const prof = task.profile;
    const targetAspectRatio = task.aspectRatio;
    const seedVariant = planSeed * 43 + i * 19 + 7;

    const metaOv = config.videoMetaOverridesByIndex?.[i];
    const hasMetaOverride = Boolean(
      metaOv &&
        (metaOv.outputName !== undefined ||
          metaOv.muteOriginalAudio !== undefined)
    );

    // If avoidDuplicateAcrossBatch is false, use a fresh footprint per video
    const videoFootprint = config.avoidDuplicateAcrossBatch
      ? footprint
      : createCrossBatchFootprint(footagePool);

    // 1. Main Body Video ONLY from EditingProfile
    const bodyPlan = planMainBodyScenesFromProfile({
      profile: prof,
      footagePool,
      aspectRatio: targetAspectRatio,
      seed: seedVariant,
      crossBatchState: videoFootprint,
    });

    const scenes: SuperSceneSlotPlan[] = bodyPlan.scenes.map((sc) => ({
      slotIndex: sc.slotIndex,
      narrativeRole: sc.narrativeRole,
      targetGroup: sc.targetGroup,
      resolvedGroup: sc.resolvedGroup,
      assetId: sc.assetId,
      assetName: sc.assetName,
      durationSec: sc.durationSec,
      timelineIn: sc.timelineIn,
      timelineOut: sc.timelineOut,
      sourceIn: sc.sourceIn,
      sourceOut: sc.sourceOut,
      loop: sc.loop,
      speed: sc.speed,
      usedMarkedRangeLabel: sc.usedMarkedRangeLabel,
    }));

    const lockedRow = lockedResult.lockedAssignments[i] || {};
    const lockedMultiRow = lockedResult.multiAssignments[i] || {};

    // 2. Resolve Resources using frozen locked assignments + optional per-video overrides (NO silent substitution!)
    const introOv = config.introOverridesByIndex?.[i];
    const introChoiceId =
      introOv?.enabled === false
        ? ''
        : introOv?.choiceId !== undefined
        ? introOv.choiceId
        : lockedRow.intro || '';
    const introOpt = introChoiceId
      ? introPool.find((o) => o.choiceId === introChoiceId) ?? null
      : null;

    const outroOv = config.outroOverridesByIndex?.[i];
    const outroChoiceId =
      outroOv?.enabled === false
        ? ''
        : outroOv?.choiceId !== undefined
        ? outroOv.choiceId
        : lockedRow.outro || '';
    const outroOpt = outroChoiceId
      ? outroPool.find((o) => o.choiceId === outroChoiceId) ?? null
      : null;

    const musicOv = config.musicOverridesByIndex?.[i];
    const musicChoiceId =
      musicOv?.enabled === false
        ? ''
        : musicOv?.choiceId !== undefined
        ? musicOv.choiceId
        : lockedRow.music || '';
    const musicOpt = musicChoiceId
      ? musicPool.find((m) => m.choiceId === musicChoiceId) ?? null
      : null;

    const ovOv = config.overlayOverridesByIndex?.[i];
    const resolvedOverlayChoiceIds =
      ovOv?.enabled === false
        ? []
        : ovOv?.choiceId !== undefined
        ? ovOv.choiceId
          ? [ovOv.choiceId]
          : []
        : lockedMultiRow.overlay !== undefined
        ? lockedMultiRow.overlay
        : lockedRow.overlay
        ? [lockedRow.overlay]
        : [];
    const overlayChoiceId = resolvedOverlayChoiceIds[0] || '';
    const overlayOpt = overlayChoiceId
      ? overlayPool.find((o) => o.choiceId === overlayChoiceId) ?? null
      : null;

    const lutOv = config.lutOverridesByIndex?.[i];
    const lutChoiceId =
      lutOv?.enabled === false
        ? ''
        : lutOv?.choiceId !== undefined
        ? lutOv.choiceId
        : lockedRow.lut || '';
    const lutOpt = lutChoiceId
      ? lutPool.find((l) => l.choiceId === lutChoiceId) ?? null
      : null;

    const voiceChoiceId = lockedRow.voice || '';
    const voiceOpt = voiceChoiceId
      ? voicePool.find((v) => v.choiceId === voiceChoiceId) ?? null
      : null;

    const titleOv = config.titleOverridesByIndex?.[i];
    const resolvedTitleIdsForVideo =
      titleOv?.enabled === false
        ? []
        : titleOv?.templateId
        ? [titleOv.templateId]
        : lockedMultiRow.title !== undefined && lockedMultiRow.title.length > 0
        ? lockedMultiRow.title
        : lockedRow.title
        ? [lockedRow.title]
        : effectiveMixer.title.enabled && config.titleTemplateId
        ? [config.titleTemplateId]
        : [];
    const resolvedTitleEnabled =
      titleOv?.enabled !== undefined
        ? titleOv.enabled
        : effectiveMixer.title.enabled && resolvedTitleIdsForVideo.length > 0;
    const resolvedTitleTemplateId = resolvedTitleIdsForVideo[0] || '';

    const resolvedMotionTitleIdsForVideo =
      lockedMultiRow.motionTitle !== undefined
        ? lockedMultiRow.motionTitle
        : lockedRow.motionTitle
        ? [lockedRow.motionTitle]
        : [];
    const resolvedMotionTitleId = resolvedMotionTitleIdsForVideo[0] || '';
    const resolvedMotionTitleEnabled = Boolean(
      effectiveMixer.motionTitle.enabled && resolvedMotionTitleIdsForVideo.length > 0
    );
    const resolvedMotionTitleName =
      (resolvedMotionTitleId && resolvedMotionTitleNames?.[resolvedMotionTitleId]) ||
      (resolvedMotionTitleId ? 'Motion Title' : '');

    const bankContent = titleBank.length > 0 ? titleBank[i % titleBank.length] : null;
    const msgFallback =
      selectedMessagesFallback.length > 0
        ? selectedMessagesFallback[i % selectedMessagesFallback.length]
        : null;

    const resolvedLine1 =
      titleOv?.line1 !== undefined
        ? titleOv.line1
        : bankContent?.line1 || (config.titleLine1 || '').trim() || msgFallback?.titleLine1 || prefix;
    const resolvedLine2 =
      titleOv?.line2 !== undefined
        ? titleOv.line2
        : bankContent?.line2 || (config.titleLine2 || '').trim() || msgFallback?.titleLine2 || '';

    const resolveTemplateSlotMeta = (
      choiceId: string
    ): { label: string; duration: number } | null => {
      if (!isTemplateOverlayChoiceId(choiceId)) return null;
      if (choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)) {
        const id = choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length);
        const name = titleTemplateNamesById[id] || 'Mẫu Title';
        return { label: `${name} (Kho Title mẫu)`, duration: 3.5 };
      }
      if (choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
        const id = choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
        const uTpl = listAllUniversalTemplates(true).find((t) => t.metadata.id === id);
        if (!uTpl) return { label: resolvedMotionTitleNames?.[id] || 'Motion Template', duration: 4 };
        const kindLabel = uTpl.kind === 'motion_graphic' ? 'Motion Studio' : 'Motion Title';
        return {
          label: `${uTpl.metadata.name} (${kindLabel})`,
          duration: uTpl.timing.totalDurationSec || 4,
        };
      }
      return null;
    };

    const introTplMeta = introChoiceId ? resolveTemplateSlotMeta(introChoiceId) : null;
    const overlayTplMeta = overlayChoiceId ? resolveTemplateSlotMeta(overlayChoiceId) : null;

    const introDuration = introOpt
      ? roundTime(introOpt.duration)
      : introTplMeta
      ? roundTime(Math.max(0.5, introTplMeta.duration))
      : 0;
    const bodyDuration = bodyPlan.bodyDurationSec;
    const outroDuration = outroOpt ? roundTime(outroOpt.duration) : 0;
    const totalDuration = roundTime(introDuration + bodyDuration + outroDuration);

    const transitionResolution = resolveTransitionsForCutSequence({
      sceneDurations: bodyPlan.cutDurations,
      settings: config.transitionSettings,
      governance: getTransitionGovernanceSnapshot(),
      registry: getLiveTransitionRegistry(),
      seedKey: `super_${itemNum}_${seedVariant}_${prof.id}`,
    });

    const missingSlotWarnings: string[] = [];
    if (introChoiceId && !introOpt && !introTplMeta) missingSlotWarnings.push(`Thiếu tài nguyên Intro (${introChoiceId})`);
    if (outroChoiceId && !outroOpt) missingSlotWarnings.push(`Thiếu tài nguyên Outro (${outroChoiceId})`);
    if (musicChoiceId && !musicOpt) missingSlotWarnings.push(`Thiếu tài nguyên Music (${musicChoiceId})`);
    if (overlayChoiceId && !overlayOpt && !overlayTplMeta) missingSlotWarnings.push(`Thiếu tài nguyên Overlay (${overlayChoiceId})`);
    if (lutChoiceId && !lutOpt) missingSlotWarnings.push(`Thiếu tài nguyên LUT (${lutChoiceId})`);
    if (voiceChoiceId && !voiceOpt) missingSlotWarnings.push(`Thiếu tài nguyên Voice (${voiceChoiceId})`);

    const warningsSet = new Set<string>([
      ...bodyPlan.warnings,
      ...lockedResult.warnings,
      ...missingSlotWarnings,
      ...transitionResolution.warnings,
    ]);

    const ratioToken = targetAspectRatio.replace(':', 'x');
    const finalOutputName =
      metaOv?.outputName?.trim() ||
      `${prefix}_${ratioToken}_${String(itemNum).padStart(2, '0')}`;

    const syntheticMessageId = msgFallback?.id || `super_v_${itemNum}`;
    const syntheticMessageTitle =
      resolvedLine1.trim() || `Video #${String(itemNum).padStart(2, '0')}`;
    const syntheticCoreMessage =
      [resolvedLine1.trim(), resolvedLine2.trim()].filter(Boolean).join(' — ') ||
      `${syntheticMessageTitle} (${prof.name})`;

    const syntheticRhythmProfile: RhythmProfileItem = {
      id: prof.id,
      name: prof.name,
      pattern: bodyPlan.cutDurations.join('-'),
      totalDuration: bodyDuration,
      description: prof.description,
      createdAt: prof.createdAt || Date.now(),
      updatedAt: prof.updatedAt || Date.now(),
    };

    plans.push({
      planId: `super_plan_${itemNum}_${prof.id}_${ratioToken}`,
      index: itemNum,
      outputName: finalOutputName,
      messageId: syntheticMessageId,
      messageTitle: syntheticMessageTitle,
      coreMessage: syntheticCoreMessage,
      messageGoal: msgFallback?.goal ?? 'sales',
      profile: syntheticRhythmProfile,
      editingProfileId: prof.id,
      editingProfileName: prof.name,
      editingProfilePattern: prof.cutRhythm.pattern,
      allocationPresetId: config.allocationPresetId,
      aspectRatio: targetAspectRatio,
      exportResolution: config.exportResolution,
      muteOriginalAudioResolved:
        metaOv?.muteOriginalAudio !== undefined
          ? metaOv.muteOriginalAudio
          : prof.cutRhythm.muteOriginalAudio,
      introChoiceId: introOpt?.choiceId || (introTplMeta ? introChoiceId : ''),
      introLabel:
        introOpt?.label ||
        introTplMeta?.label ||
        (introChoiceId ? `Thiếu Intro (${introChoiceId})` : 'Không dùng Intro'),
      introDuration,
      bodyDuration,
      outroChoiceId: outroOpt?.choiceId || '',
      outroLabel: outroOpt?.label || (outroChoiceId ? `Thiếu Outro (${outroChoiceId})` : 'Không dùng Outro'),
      outroDuration,
      totalDuration,
      musicChoiceId: musicOpt?.choiceId || '',
      musicLabel: musicOpt?.label || (musicChoiceId ? `Thiếu Music (${musicChoiceId})` : 'Không dùng nhạc nền'),
      musicTimelineMode: musicOv?.timelineMode ?? config.musicTimelineMode,
      musicStartSec: musicOv?.startSec ?? config.musicStartSec,
      musicEndMode: musicOv?.endMode ?? config.musicEndMode,
      musicEndSec: musicOv?.endSec ?? config.musicEndSec,
      musicVolume:
        musicOv?.volume !== undefined ? musicOv.volume : config.musicVolume,
      voiceChoiceId: voiceOpt?.choiceId || '',
      voiceLabel: voiceOpt?.label || '',
      voiceVolume: 1,
      titleEnabled: resolvedTitleEnabled,
      titleTemplateId: resolvedTitleTemplateId,
      titleTemplateIds: resolvedTitleEnabled ? resolvedTitleIdsForVideo : [],
      titleTemplateName:
        titleTemplateNamesById[resolvedTitleTemplateId] || undefined,
      titleLine1: resolvedLine1,
      titleLine2: resolvedLine2,
      titleStartMode: titleOv?.startMode ?? config.titleStartMode,
      titleOffsetSec: titleOv?.offsetSec ?? config.titleOffsetSec,
      titleDurationSec: titleOv?.durationSec ?? config.titleDurationSec,
      titleX: titleOv?.x ?? config.titleX,
      titleY: titleOv?.y ?? config.titleY,
      titleScale: titleOv?.scale ?? 100,
      universalTitleTemplate: config.universalTitleTemplate ?? null,
      universalTitleUserValues: config.universalTitleUserValues,
      universalTitleUserColors: config.universalTitleUserColors,
      universalTitleUserLogos: config.universalTitleUserLogos,
      motionTitleEnabled: resolvedMotionTitleEnabled,
      motionTitleTemplateId: resolvedMotionTitleId || undefined,
      motionTitleTemplateIds: resolvedMotionTitleEnabled
        ? resolvedMotionTitleIdsForVideo
        : [],
      motionTitleTemplateName: resolvedMotionTitleName || undefined,
      overlayEnabled: Boolean(overlayOpt || overlayTplMeta),
      overlayChoiceId: overlayOpt?.choiceId || (overlayTplMeta ? overlayChoiceId : ''),
      overlayChoiceIds:
        overlayOpt || overlayTplMeta ? resolvedOverlayChoiceIds : [],
      overlayLabel:
        resolvedOverlayChoiceIds.length > 1
          ? `${overlayOpt?.label || overlayTplMeta?.label || 'Overlay'} (+${resolvedOverlayChoiceIds.length - 1} lớp)`
          : overlayOpt?.label || overlayTplMeta?.label || 'Không dùng Overlay',
      overlayTimingMode: ovOv?.timingMode ?? config.overlayTimingMode,
      overlayOffsetSec: ovOv?.offsetSec ?? config.overlayOffsetSec,
      overlayEndMode: ovOv?.endMode ?? config.overlayEndMode,
      overlayDurationSec: ovOv?.durationSec ?? config.overlayDurationSec,
      overlayRepeatMode: config.overlayRepeatMode,
      overlayRepeatIntervalSec: config.overlayRepeatIntervalSec,
      overlayX: ovOv?.x ?? config.overlayX,
      overlayY: ovOv?.y ?? config.overlayY,
      overlayScale: ovOv?.scale ?? config.overlayScale,
      overlayRotation: ovOv?.rotation ?? config.overlayRotation,
      overlayBlendMode: ovOv?.blendMode ?? config.overlayBlendMode,
      overlayOpacity:
        ovOv?.opacity !== undefined ? ovOv.opacity : config.overlayOpacity,
      lutEnabled: Boolean(lutOpt),
      lutChoiceId: lutOpt?.choiceId || '',
      lutLabel: lutOpt?.label || 'Màu gốc',
      lutIntensity:
        lutOv?.intensity !== undefined ? lutOv.intensity : config.lutIntensity,
      lutApplyScope: lutOv?.applyScope ?? config.lutApplyScope,
      lutStartSec: lutOv?.startSec ?? config.lutStartSec,
      lutEndMode: lutOv?.endMode ?? config.lutEndMode,
      lutEndSec: lutOv?.endSec ?? config.lutEndSec,
      scenes,
      groupCounts: bodyPlan.groupCounts,
      resolvedTransitions: transitionResolution.cuts,
      endingTransition: transitionResolution.endingTransition,
      endingDurationSec: transitionResolution.endingDurationSec,
      transitionWarnings: transitionResolution.warnings,
      warnings: Array.from(warningsSet),
      seedVariant,
      hasOverrides: Boolean(
        introOv || outroOv || musicOv || titleOv || ovOv || lutOv || hasMetaOverride
      ),
      hasIntroOverride: Boolean(introOv),
      hasOutroOverride: Boolean(outroOv),
      hasMusicOverride: Boolean(musicOv),
      hasTitleOverride: Boolean(titleOv),
      hasOverlayOverride: Boolean(ovOv),
      hasLutOverride: Boolean(lutOv),
      hasMetaOverride,
    });
  }

  return { plans, errors, mismatches: lockedResult.mismatches };
}

export function swapSceneAssetInPlan(
  plan: SuperCompositionPlanItem,
  slotIndex: number,
  targetAsset: SuperAssetRecord
): SuperCompositionPlanItem {
  const scenes = plan.scenes.map((sc) => {
    if (sc.slotIndex !== slotIndex) return sc;
    const safeDur = Math.max(0.2, targetAsset.duration || sc.durationSec);
    const fitDur = Math.min(sc.durationSec, safeDur);
    return {
      ...sc,
      resolvedGroup: targetAsset.group,
      assetId: targetAsset.id,
      assetName: targetAsset.name,
      sourceIn: 0,
      sourceOut: roundTime(fitDur),
      loop: sc.durationSec > safeDur + 0.04,
      usedMarkedRangeLabel: undefined,
    };
  });

  const groupCounts: Record<SuperAssetGroup, number> = {
    brand: 0,
    broll: 0,
    product: 0,
    production: 0,
  };
  for (const s of scenes) {
    groupCounts[s.resolvedGroup] += 1;
  }

  return {
    ...plan,
    scenes,
    groupCounts,
  };
}
