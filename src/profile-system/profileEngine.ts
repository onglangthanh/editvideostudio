import type { AspectRatio } from '../types/studio';
import { roundTime } from '../utils/timecode';
import {
  CrossBatchFootprintState,
  EditingProfile,
  FootageGroupPriority,
  PROFILE_FOOTAGE_GROUPS,
  ProfileAspectRatioMap,
  ProfileBodyPlanResult,
  ProfileCutPattern,
  ProfileFootageGroupKey,
  ProfileFootageItem,
  ProfilePlannedScene,
} from './types';

export function createSeededRandom(seed: number): () => number {
  let s = (Math.abs(Math.floor(seed)) || 1) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createDefaultAspectRatioMap(): ProfileAspectRatioMap {
  return {
    '9:16': true,
    '16:9': false,
    '4:5': false,
  };
}

export function createDefaultEditingProfile(
  overrides?: Partial<Omit<EditingProfile, 'duration' | 'cutRhythm' | 'footageSelection' | 'sceneSequence' | 'aspectRatios' | 'duplicateControl'>> & {
    duration?: Partial<EditingProfile['duration']>;
    cutRhythm?: Partial<EditingProfile['cutRhythm']>;
    footageSelection?: Partial<EditingProfile['footageSelection']>;
    sceneSequence?: Partial<EditingProfile['sceneSequence']>;
    aspectRatios?: Partial<EditingProfile['aspectRatios']>;
    duplicateControl?: Partial<EditingProfile['duplicateControl']>;
  }
): EditingProfile {
  const now = Date.now();
  const id =
    overrides?.id ||
    `prof_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  return {
    id,
    name: overrides?.name?.trim() || 'Profile Dựng Video Mới',
    description: overrides?.description,
    thumbnailUrl: overrides?.thumbnailUrl,
    active: overrides?.active ?? true,
    sortOrder: overrides?.sortOrder ?? 0,
    createdAt: overrides?.createdAt ?? now,
    updatedAt: overrides?.updatedAt ?? now,
    duration: {
      mode: overrides?.duration?.mode ?? 'range',
      fixedSec: overrides?.duration?.fixedSec ?? 30,
      minSec: overrides?.duration?.minSec ?? 25,
      maxSec: overrides?.duration?.maxSec ?? 35,
    },
    cutRhythm: {
      minCutSec: overrides?.cutRhythm?.minCutSec ?? 0.6,
      maxCutSec: overrides?.cutRhythm?.maxCutSec ?? 2.4,
      pattern: overrides?.cutRhythm?.pattern ?? 'slow_to_fast',
      muteOriginalAudio: overrides?.cutRhythm?.muteOriginalAudio ?? true,
      legacyPatternHint: overrides?.cutRhythm?.legacyPatternHint,
    },
    footageSelection: {
      groups: {
        brand: {
          enabled: overrides?.footageSelection?.groups?.brand?.enabled ?? true,
          priority: overrides?.footageSelection?.groups?.brand?.priority ?? 'medium',
        },
        product: {
          enabled: overrides?.footageSelection?.groups?.product?.enabled ?? true,
          priority: overrides?.footageSelection?.groups?.product?.priority ?? 'high',
        },
        production: {
          enabled: overrides?.footageSelection?.groups?.production?.enabled ?? true,
          priority: overrides?.footageSelection?.groups?.production?.priority ?? 'high',
        },
        broll: {
          enabled: overrides?.footageSelection?.groups?.broll?.enabled ?? true,
          priority: overrides?.footageSelection?.groups?.broll?.priority ?? 'low',
        },
      },
      allowSmartFallback: overrides?.footageSelection?.allowSmartFallback ?? true,
    },
    sceneSequence: {
      mode: overrides?.sceneSequence?.mode ?? 'controlled_random',
      openingFocus: overrides?.sceneSequence?.openingFocus ?? 'auto',
      endingFocus: overrides?.sceneSequence?.endingFocus ?? 'auto',
    },
    aspectRatios: {
      ...createDefaultAspectRatioMap(),
      ...(overrides?.aspectRatios || {}),
    },
    duplicateControl: {
      avoidConsecutiveClip: overrides?.duplicateControl?.avoidConsecutiveClip ?? true,
      avoidReuseWithinVideo: overrides?.duplicateControl?.avoidReuseWithinVideo ?? true,
      allowControlledLoopOnShortage:
        overrides?.duplicateControl?.allowControlledLoopOnShortage ?? true,
      avoidSameSequenceAcrossBatch:
        overrides?.duplicateControl?.avoidSameSequenceAcrossBatch ?? true,
      preferUnusedFootageFirst:
        overrides?.duplicateControl?.preferUnusedFootageFirst ?? true,
    },
    legacyRhythmProfileId: overrides?.legacyRhythmProfileId,
    legacyMasterProfileId: overrides?.legacyMasterProfileId,
    legacyRawExtension: overrides?.legacyRawExtension,
  };
}

export const DEFAULT_EDITING_PROFILES: EditingProfile[] = [
  createDefaultEditingProfile({
    id: 'prof_dynamic_25_35',
    name: 'Nhanh Sôi Động (25–35s)',
    description: 'Mở hook nhanh, nhịp cắt dồn dần về cuối, ưu tiên Product & Production.',
    sortOrder: 0,
    duration: { mode: 'range', fixedSec: 30, minSec: 25, maxSec: 35 },
    cutRhythm: { minCutSec: 0.4, maxCutSec: 2.0, pattern: 'slow_to_fast', muteOriginalAudio: true },
    sceneSequence: { mode: 'product_first', openingFocus: 'product', endingFocus: 'brand' },
  }),
  createDefaultEditingProfile({
    id: 'prof_brand_steady_30',
    name: 'Chuẩn Thương Hiệu (30s)',
    description: 'Nhịp ổn định 30 giây, xen kẽ hài hòa 4 nhóm Brand · Product · Production · B-Roll.',
    sortOrder: 1,
    duration: { mode: 'fixed', fixedSec: 30, minSec: 28, maxSec: 32 },
    cutRhythm: { minCutSec: 1.0, maxCutSec: 2.8, pattern: 'steady_rhythm', muteOriginalAudio: true },
    footageSelection: {
      groups: {
        brand: { enabled: true, priority: 'high' },
        product: { enabled: true, priority: 'high' },
        production: { enabled: true, priority: 'medium' },
        broll: { enabled: true, priority: 'medium' },
      },
      allowSmartFallback: true,
    },
    sceneSequence: { mode: 'alternating_groups', openingFocus: 'brand', endingFocus: 'brand' },
  }),
  createDefaultEditingProfile({
    id: 'prof_factory_story_35_45',
    name: 'Kể Chuyện Xưởng (35–45s)',
    description: 'Nhịp chậm → nhanh → chậm, dẫn từ dây chuyền sản xuất sang cận thành phẩm.',
    sortOrder: 2,
    duration: { mode: 'range', fixedSec: 40, minSec: 35, maxSec: 45 },
    cutRhythm: { minCutSec: 1.2, maxCutSec: 3.4, pattern: 'slow_fast_slow', muteOriginalAudio: true },
    footageSelection: {
      groups: {
        brand: { enabled: true, priority: 'medium' },
        product: { enabled: true, priority: 'high' },
        production: { enabled: true, priority: 'high' },
        broll: { enabled: true, priority: 'low' },
      },
      allowSmartFallback: true,
    },
    sceneSequence: { mode: 'production_first', openingFocus: 'production', endingFocus: 'brand' },
  }),
  createDefaultEditingProfile({
    id: 'prof_rapid_hook_15_20',
    name: 'Short Hook Cực Nhanh (15–20s)',
    description: 'Cắt nhanh 0.35s–1.1s tạo ấn tượng mạnh cho TikTok / Reels ngắn.',
    sortOrder: 3,
    duration: { mode: 'range', fixedSec: 18, minSec: 15, maxSec: 20 },
    cutRhythm: { minCutSec: 0.35, maxCutSec: 1.1, pattern: 'fast_to_slow', muteOriginalAudio: true },
    footageSelection: {
      groups: {
        brand: { enabled: true, priority: 'low' },
        product: { enabled: true, priority: 'high' },
        production: { enabled: true, priority: 'medium' },
        broll: { enabled: true, priority: 'medium' },
      },
      allowSmartFallback: true,
    },
    sceneSequence: { mode: 'controlled_random', openingFocus: 'product', endingFocus: 'auto' },
  }),
];

/**
 * Returns active aspect ratios for a Profile, applying optional temporary batch runtime overrides
 * WITHOUT mutating the saved Profile itself.
 */
export function getEnabledAspectRatiosForProfile(
  profile: EditingProfile,
  runtimeEnabledOverride?: Partial<ProfileAspectRatioMap>
): AspectRatio[] {
  const candidates: AspectRatio[] = ['9:16', '16:9', '4:5', '1:1'];
  const active: AspectRatio[] = [];
  for (const r of candidates) {
    const profileEnabled =
      r === '1:1' ? Boolean(profile.aspectRatios['1:1']) : Boolean(profile.aspectRatios[r]);
    const effective =
      runtimeEnabledOverride && runtimeEnabledOverride[r] !== undefined
        ? Boolean(runtimeEnabledOverride[r])
        : profileEnabled;
    if (effective) active.push(r);
  }
  return active.length > 0 ? active : ['9:16'];
}

/**
 * Resolves deterministic main body duration from Profile duration rule.
 */
export function resolveProfileBodyDuration(
  profile: EditingProfile,
  seed: number
): number {
  const { mode, fixedSec, minSec, maxSec } = profile.duration;
  if (mode === 'fixed') {
    return roundTime(Math.max(1.5, Math.min(300, fixedSec || 30)));
  }
  const safeMin = Math.max(1.5, Math.min(300, Math.min(minSec || 25, maxSec || 35)));
  const safeMax = Math.max(safeMin, Math.min(300, Math.max(minSec || 25, maxSec || 35)));
  const rand = createSeededRandom(seed * 131 + 17);
  const picked = safeMin + rand() * (safeMax - safeMin);
  return roundTime(picked);
}

/**
 * Generates cut durations strictly obeying [minCutSec, maxCutSec] and the Profile's pattern,
 * adjusting tail cuts smartly so no abnormally long or tiny orphan cut occurs.
 */
export function generateProfileCutDurations(
  profile: EditingProfile,
  targetBodySec: number,
  seed: number
): number[] {
  const safeTotal = roundTime(Math.max(0.5, targetBodySec));
  const minCut = roundTime(Math.max(0.25, Math.min(30, profile.cutRhythm.minCutSec || 0.4)));
  const maxCut = roundTime(Math.max(minCut, Math.min(45, profile.cutRhythm.maxCutSec || 2.5)));
  const pattern: ProfileCutPattern = profile.cutRhythm.pattern || 'random';

  if (safeTotal <= minCut) {
    return [safeTotal];
  }
  if (safeTotal <= maxCut && safeTotal >= minCut && safeTotal <= minCut * 1.4) {
    return [safeTotal];
  }

  const rand = createSeededRandom(seed * 977 + Math.round(safeTotal * 100));
  const cuts: number[] = [];
  let sum = 0;

  while (sum < safeTotal - 0.02 && cuts.length < 240) {
    const remaining = roundTime(safeTotal - sum);
    if (remaining <= maxCut && remaining >= minCut) {
      cuts.push(remaining);
      sum = roundTime(sum + remaining);
      break;
    }

    const progress = Math.min(1, sum / safeTotal);
    const jitter = rand();
    let ratio = jitter;

    switch (pattern) {
      case 'slow_to_fast': {
        const trend = 1 - progress;
        ratio = trend * 0.65 + jitter * 0.35;
        break;
      }
      case 'fast_to_slow': {
        const trend = progress;
        ratio = trend * 0.65 + jitter * 0.35;
        break;
      }
      case 'slow_fast_slow': {
        const centerDist = Math.abs(progress - 0.5) * 2; // 1 at edges, 0 at middle
        ratio = centerDist * 0.68 + jitter * 0.32;
        break;
      }
      case 'steady_rhythm': {
        ratio = 0.35 + jitter * 0.3;
        break;
      }
      case 'random':
      default: {
        ratio = jitter;
        break;
      }
    }

    let nextDur = roundTime(minCut + ratio * (maxCut - minCut));
    nextDur = Math.max(minCut, Math.min(maxCut, nextDur));

    // Look ahead so the leftover after nextDur never strands < minCut
    const afterNext = roundTime(remaining - nextDur);
    if (afterNext > 0 && afterNext < minCut) {
      if (remaining >= minCut * 2) {
        nextDur = roundTime(Math.max(minCut, Math.min(maxCut, remaining / 2)));
      } else {
        // Split across previous cut + remaining if possible, otherwise clamp safely
        if (remaining <= maxCut) {
          cuts.push(remaining);
          sum = roundTime(sum + remaining);
          break;
        }
        nextDur = maxCut;
      }
    }

    cuts.push(nextDur);
    sum = roundTime(sum + nextDur);
  }

  // Final residual reconciliation while preserving [minCut, maxCut] bounds where math permits
  const currentSum = roundTime(cuts.reduce((a, b) => a + b, 0));
  let diff = roundTime(safeTotal - currentSum);
  if (Math.abs(diff) >= 0.02 && cuts.length > 0) {
    for (let i = cuts.length - 1; i >= 0 && Math.abs(diff) >= 0.02; i--) {
      const c = cuts[i];
      if (diff > 0) {
        const room = roundTime(maxCut - c);
        if (room > 0.01) {
          const add = roundTime(Math.min(diff, room));
          cuts[i] = roundTime(c + add);
          diff = roundTime(diff - add);
        }
      } else {
        const room = roundTime(c - minCut);
        if (room > 0.01) {
          const sub = roundTime(Math.min(-diff, room));
          cuts[i] = roundTime(c - sub);
          diff = roundTime(diff + sub);
        }
      }
    }
    if (Math.abs(diff) >= 0.02) {
      if (diff > 0 && diff >= minCut) {
        cuts.push(roundTime(Math.min(maxCut, diff)));
      } else if (cuts[cuts.length - 1] + diff >= minCut) {
        cuts[cuts.length - 1] = roundTime(cuts[cuts.length - 1] + diff);
      }
    }
  }

  return cuts.length > 0 ? cuts : [safeTotal];
}

function priorityScore(priority: FootageGroupPriority): number {
  if (priority === 'high') return 3;
  if (priority === 'medium') return 2;
  return 1;
}

export function createCrossBatchFootprint(
  footagePool: ProfileFootageItem[]
): CrossBatchFootprintState {
  const clipUseCounts: Record<string, number> = {};
  const usedIntervalsMap: Record<string, Array<{ start: number; end: number }>> = {};

  for (const f of footagePool) {
    clipUseCounts[f.id] = 0;
    const intervals =
      f.usableIntervals && f.usableIntervals.length > 0
        ? f.usableIntervals.map((iv) => ({ ...iv }))
        : [{ start: 0, end: Math.max(0.25, f.duration || 3) }];
    usedIntervalsMap[f.id] = intervals;
  }

  return {
    clipUseCounts,
    usedIntervalsMap,
    recentSignatures: [],
  };
}

function consumeInterval(
  intervals: Array<{ start: number; end: number }>,
  sIn: number,
  sOut: number
): Array<{ start: number; end: number }> {
  const next: Array<{ start: number; end: number }> = [];
  for (const iv of intervals) {
    if (sOut <= iv.start + 0.02 || sIn >= iv.end - 0.02) {
      next.push(iv);
      continue;
    }
    if (sIn - iv.start >= 0.25) {
      next.push({ start: iv.start, end: roundTime(sIn) });
    }
    if (iv.end - sOut >= 0.25) {
      next.push({ start: roundTime(sOut), end: iv.end });
    }
  }
  return next;
}

/**
 * Selects target group for each scene slot based strictly on Profile's
 * Footage Selection rules (enable/priority/fallback) + Scene Sequence rules.
 */
function pickGroupForSlot(options: {
  slotIndex: number;
  totalSlots: number;
  profile: EditingProfile;
  availableGroups: Set<ProfileFootageGroupKey>;
  lastGroup: ProfileFootageGroupKey | null;
  groupCounts: Record<ProfileFootageGroupKey, number>;
  rand: () => number;
}): {
  narrativeRole: 'opening' | 'body' | 'closing';
  targetGroup: ProfileFootageGroupKey;
  resolvedGroup: ProfileFootageGroupKey;
  usedFallback: boolean;
} {
  const {
    slotIndex,
    totalSlots,
    profile,
    availableGroups,
    lastGroup,
    groupCounts,
    rand,
  } = options;

  const narrativeRole: 'opening' | 'body' | 'closing' =
    slotIndex === 0
      ? 'opening'
      : slotIndex === totalSlots - 1 && totalSlots >= 2
      ? 'closing'
      : 'body';

  const enabledGroups = PROFILE_FOOTAGE_GROUPS.filter(
    (g) => profile.footageSelection.groups[g]?.enabled
  );
  const enabledAvailable = enabledGroups.filter((g) => availableGroups.has(g));
  const fallbackPool =
    enabledAvailable.length > 0
      ? enabledAvailable
      : profile.footageSelection.allowSmartFallback
      ? PROFILE_FOOTAGE_GROUPS.filter((g) => availableGroups.has(g))
      : [];

  // Handle explicit opening/ending focus
  if (
    narrativeRole === 'opening' &&
    profile.sceneSequence.openingFocus !== 'auto'
  ) {
    const focus = profile.sceneSequence.openingFocus;
    if (availableGroups.has(focus) && (enabledGroups.includes(focus) || profile.footageSelection.allowSmartFallback)) {
      return {
        narrativeRole,
        targetGroup: focus,
        resolvedGroup: focus,
        usedFallback: !enabledGroups.includes(focus),
      };
    }
  }

  if (
    narrativeRole === 'closing' &&
    profile.sceneSequence.endingFocus !== 'auto'
  ) {
    const focus = profile.sceneSequence.endingFocus;
    if (availableGroups.has(focus) && (enabledGroups.includes(focus) || profile.footageSelection.allowSmartFallback)) {
      return {
        narrativeRole,
        targetGroup: focus,
        resolvedGroup: focus,
        usedFallback: !enabledGroups.includes(focus),
      };
    }
  }

  const candidateGroups = enabledAvailable.length > 0 ? enabledAvailable : fallbackPool;
  if (candidateGroups.length === 0) {
    const anyGroup = PROFILE_FOOTAGE_GROUPS[0];
    return {
      narrativeRole,
      targetGroup: anyGroup,
      resolvedGroup: anyGroup,
      usedFallback: true,
    };
  }

  const usedFallback = enabledAvailable.length === 0;
  const mode = profile.sceneSequence.mode;
  const progress = totalSlots > 1 ? slotIndex / (totalSlots - 1) : 0;

  if (mode === 'product_first' && progress < 0.45 && candidateGroups.includes('product')) {
    return {
      narrativeRole,
      targetGroup: 'product',
      resolvedGroup: 'product',
      usedFallback,
    };
  }
  if (mode === 'production_first' && progress < 0.45 && candidateGroups.includes('production')) {
    return {
      narrativeRole,
      targetGroup: 'production',
      resolvedGroup: 'production',
      usedFallback,
    };
  }
  if (mode === 'brand_first' && progress < 0.38 && candidateGroups.includes('brand')) {
    return {
      narrativeRole,
      targetGroup: 'brand',
      resolvedGroup: 'brand',
      usedFallback,
    };
  }

  if (mode === 'alternating_groups') {
    const ordered = [...candidateGroups].sort((a, b) => {
      const altPenA = a === lastGroup && candidateGroups.length > 1 ? 100 : 0;
      const altPenB = b === lastGroup && candidateGroups.length > 1 ? 100 : 0;
      if (altPenA !== altPenB) return altPenA - altPenB;
      const usageA = groupCounts[a] / priorityScore(profile.footageSelection.groups[a]?.priority ?? 'medium');
      const usageB = groupCounts[b] / priorityScore(profile.footageSelection.groups[b]?.priority ?? 'medium');
      return usageA - usageB;
    });
    const chosen = ordered[0];
    return { narrativeRole, targetGroup: chosen, resolvedGroup: chosen, usedFallback };
  }

  // controlled_random & secondary phase of *_first modes: weighted random by priority
  const weights = candidateGroups.map((g) => {
    const base = priorityScore(profile.footageSelection.groups[g]?.priority ?? 'medium');
    const altMult = candidateGroups.length > 1 && g === lastGroup ? 0.55 : 1;
    return base * altMult;
  });
  const totalW = weights.reduce((s, w) => s + w, 0);
  let ticket = rand() * totalW;
  let picked = candidateGroups[0];
  for (let i = 0; i < candidateGroups.length; i++) {
    ticket -= weights[i];
    if (ticket <= 0) {
      picked = candidateGroups[i];
      break;
    }
  }
  return { narrativeRole, targetGroup: picked, resolvedGroup: picked, usedFallback };
}

/**
 * Generates main body scenes ONLY from an EditingProfile + footage pool.
 * Guarantees:
 * - No LUT, Music, Intro, Outro, Title, Overlay, Voice, or Render decisions inside.
 * - Avoids consecutive identical clips even at 0.3s–0.5s rapid cuts when >= 2 clips exist.
 * - Prefers unused clips across batch and within video, with controlled fallback warnings.
 * - Fully reproducible for identical (profile, footagePool, aspectRatio, seedVariant).
 */
export function planMainBodyScenesFromProfile(params: {
  profile: EditingProfile;
  footagePool: ProfileFootageItem[];
  aspectRatio: AspectRatio;
  seed: number;
  crossBatchState?: CrossBatchFootprintState;
}): ProfileBodyPlanResult {
  const { profile, footagePool, aspectRatio, seed, crossBatchState } = params;
  const footprint = crossBatchState ?? createCrossBatchFootprint(footagePool);
  const rand = createSeededRandom(seed * 7919 + 101);
  const warnings = new Set<string>();

  const bodyDurationSec = resolveProfileBodyDuration(profile, seed);
  const cutDurations = generateProfileCutDurations(profile, bodyDurationSec, seed);

  const byGroup: Record<ProfileFootageGroupKey, ProfileFootageItem[]> = {
    brand: [],
    product: [],
    production: [],
    broll: [],
  };
  for (const item of footagePool) {
    if (byGroup[item.group]) {
      byGroup[item.group].push(item);
    }
  }

  const availableGroups = new Set<ProfileFootageGroupKey>(
    PROFILE_FOOTAGE_GROUPS.filter((g) => byGroup[g].length > 0)
  );

  if (footagePool.length === 0) {
    return {
      profileId: profile.id,
      profileName: profile.name,
      aspectRatio,
      seedVariant: seed,
      bodyDurationSec,
      cutDurations,
      scenes: [],
      groupCounts: { brand: 0, product: 0, production: 0, broll: 0 },
      warnings: ['Kho footage đang trống, không thể chọn cảnh dựng cho video chính.'],
      resolvedPattern: profile.cutRhythm.pattern,
    };
  }

  const groupCounts: Record<ProfileFootageGroupKey, number> = {
    brand: 0,
    product: 0,
    production: 0,
    broll: 0,
  };
  const usedInThisVideo = new Set<string>();
  const scenes: ProfilePlannedScene[] = [];
  let timelineCursor = 0;
  let lastAssetId: string | null = null;
  let lastGroup: ProfileFootageGroupKey | null = null;

  for (let sIdx = 0; sIdx < cutDurations.length; sIdx++) {
    const slotDur = roundTime(cutDurations[sIdx]);
    const groupPick = pickGroupForSlot({
      slotIndex: sIdx,
      totalSlots: cutDurations.length,
      profile,
      availableGroups,
      lastGroup,
      groupCounts,
      rand,
    });

    if (groupPick.usedFallback) {
      warnings.add(
        'Nhóm footage được bật chưa có đủ video, hệ thống tự động lấy bổ sung từ các nhóm khả dụng.'
      );
    }

    let pool = byGroup[groupPick.resolvedGroup];
    if (pool.length === 0) {
      pool = footagePool;
    }

    // Strict consecutive guard: if preferred group only has 1 clip and it was just played consecutively,
    // allow borrowing from any other clip in the enabled/available pool so rapid cuts (0.3s-0.5s) NEVER play the same clip back-to-back!
    if (
      profile.duplicateControl.avoidConsecutiveClip &&
      lastAssetId &&
      pool.every((c) => c.id === lastAssetId) &&
      footagePool.some((c) => c.id !== lastAssetId)
    ) {
      const enabledOther = PROFILE_FOOTAGE_GROUPS.filter(
        (g) => profile.footageSelection.groups[g]?.enabled
      ).flatMap((g) => byGroup[g].filter((c) => c.id !== lastAssetId));

      if (enabledOther.length > 0) {
        pool = enabledOther;
      } else if (profile.footageSelection.allowSmartFallback) {
        const anyOther = footagePool.filter((c) => c.id !== lastAssetId);
        if (anyOther.length > 0) pool = anyOther;
      }
    }

    // If avoidReuseWithinVideo is ON and all clips in preferred group were used in this video,
    // check if another enabled group still has unused clips before repeating.
    if (
      profile.duplicateControl.avoidReuseWithinVideo &&
      pool.every((c) => usedInThisVideo.has(c.id))
    ) {
      const unusedEnabled = PROFILE_FOOTAGE_GROUPS.filter(
        (g) => profile.footageSelection.groups[g]?.enabled
      ).flatMap((g) => byGroup[g].filter((c) => !usedInThisVideo.has(c.id) && c.id !== lastAssetId));
      if (unusedEnabled.length > 0) {
        pool = unusedEnabled;
      }
    }

    // Rank candidates strictly by duplicate-control & freshness
    const scored = pool.map((cand) => {
      const isConsecutive =
        profile.duplicateControl.avoidConsecutiveClip && cand.id === lastAssetId;
      const usedInVideo =
        profile.duplicateControl.avoidReuseWithinVideo && usedInThisVideo.has(cand.id);
      const batchUseCount = profile.duplicateControl.preferUnusedFootageFirst
        ? footprint.clipUseCounts[cand.id] ?? 0
        : 0;
      const freeIvs = footprint.usedIntervalsMap[cand.id] || [];
      const maxFree = freeIvs.reduce((m, iv) => Math.max(m, iv.end - iv.start), 0);
      const hasCleanFit = maxFree >= slotDur - 0.02 ? 0 : 1;

      const score =
        (isConsecutive ? 1_000_000 : 0) +
        (usedInVideo ? 10_000 : 0) +
        batchUseCount * 100 +
        hasCleanFit * 20 +
        rand() * 5;

      return { cand, score };
    });

    scored.sort((a, b) => a.score - b.score);
    let chosen = scored[0].cand;

    // Anti-duplicate sequence check across batch on slot 0 or slot 1 if sequence mirrors previous video
    if (
      profile.duplicateControl.avoidSameSequenceAcrossBatch &&
      sIdx <= 1 &&
      scored.length > 1 &&
      footprint.recentSignatures.length > 0
    ) {
      const candidatePrefix = [...scenes.map((s) => s.assetId), chosen.id].join('>');
      const collides = footprint.recentSignatures.some((sig) =>
        sig.startsWith(candidatePrefix)
      );
      if (collides) {
        const alt = scored.find(
          (item) =>
            item.cand.id !== chosen.id &&
            !(profile.duplicateControl.avoidConsecutiveClip && item.cand.id === lastAssetId)
        );
        if (alt) chosen = alt.cand;
      }
    }

    // Consume clean segment or fall back cleanly with warning
    let freeIvs =
      footprint.usedIntervalsMap[chosen.id] ?? [
        { start: 0, end: Math.max(0.25, chosen.duration || 3) },
      ];
    const maxFree = freeIvs.reduce((m, iv) => Math.max(m, iv.end - iv.start), 0);
    if (maxFree < slotDur - 0.02 && (chosen.duration || 0) >= slotDur) {
      freeIvs =
        chosen.usableIntervals && chosen.usableIntervals.length > 0
          ? chosen.usableIntervals.map((iv) => ({ ...iv }))
          : [{ start: 0, end: Math.max(0.25, chosen.duration) }];
      footprint.usedIntervalsMap[chosen.id] = freeIvs;
    }

    let sourceIn = 0;
    let sourceOut = roundTime(Math.min(Math.max(0.25, chosen.duration || slotDur), slotDur));
    let loop = false;
    let usedMarkedRangeLabel: string | undefined;

    // Try marked range first
    let pickedMarked = false;
    for (const mr of chosen.markedRanges || []) {
      const iv = freeIvs.find(
        (seg) => Math.min(seg.end, mr.endSec) - Math.max(seg.start, mr.startSec) >= slotDur - 0.02
      );
      if (iv) {
        sourceIn = roundTime(Math.max(iv.start, mr.startSec));
        sourceOut = roundTime(sourceIn + slotDur);
        footprint.usedIntervalsMap[chosen.id] = consumeInterval(freeIvs, sourceIn, sourceOut);
        usedMarkedRangeLabel = mr.label;
        pickedMarked = true;
        break;
      }
    }

    if (!pickedMarked) {
      const longestIv = [...freeIvs].sort(
        (a, b) => b.end - b.start - (a.end - a.start)
      )[0];
      if (longestIv && longestIv.end - longestIv.start >= slotDur - 0.02) {
        const ivSpan = longestIv.end - longestIv.start;
        const slack = Math.max(0, ivSpan - slotDur);
        const headPad =
          longestIv.start <= 0.04
            ? slack >= 0.5
              ? 0.16
              : slack >= 0.24
              ? 0.08
              : 0
            : 0;
        const tailPad = slack >= 0.5 ? 0.12 : slack >= 0.28 ? 0.06 : 0;
        const usableSlack = Math.max(0, slack - headPad - tailPad);
        const startOffset =
          headPad + (usableSlack > 0.05 ? rand() * usableSlack : 0);
        sourceIn = roundTime(
          Math.min(longestIv.end - Math.min(ivSpan, slotDur), longestIv.start + startOffset)
        );
        sourceOut = roundTime(Math.min(longestIv.end, sourceIn + slotDur));
        footprint.usedIntervalsMap[chosen.id] = consumeInterval(freeIvs, sourceIn, sourceOut);
      } else {
        const rawDur = Math.max(0.25, chosen.duration || slotDur);
        const headPad = rawDur > slotDur + 0.45 ? 0.14 : 0;
        sourceIn = roundTime(headPad);
        sourceOut = roundTime(Math.min(rawDur, sourceIn + slotDur));
        loop = slotDur > rawDur - headPad + 0.04;
        if (loop && !profile.duplicateControl.allowControlledLoopOnShortage) {
          warnings.add(
            `Cảnh #${sIdx + 1} (${chosen.name}) ngắn hơn ${slotDur.toFixed(1)}s.`
          );
        } else if (loop) {
          warnings.add(
            `Cảnh #${sIdx + 1} (${chosen.name}) ngắn hơn ${slotDur.toFixed(1)}s nên tự lặp có kiểm soát.`
          );
        }
      }
    }

    if (usedInThisVideo.has(chosen.id) && footagePool.length > 1) {
      warnings.add('Kho footage ít hơn số cảnh cắt, hệ thống đã tái sử dụng có kiểm soát.');
    }

    footprint.clipUseCounts[chosen.id] = (footprint.clipUseCounts[chosen.id] ?? 0) + 1;
    usedInThisVideo.add(chosen.id);
    groupCounts[chosen.group] += 1;
    lastAssetId = chosen.id;
    lastGroup = chosen.group;

    scenes.push({
      slotIndex: sIdx,
      narrativeRole: groupPick.narrativeRole,
      targetGroup: groupPick.targetGroup,
      resolvedGroup: chosen.group,
      assetId: chosen.id,
      assetName: chosen.name,
      durationSec: slotDur,
      timelineIn: roundTime(timelineCursor),
      timelineOut: roundTime(timelineCursor + slotDur),
      sourceIn,
      sourceOut,
      loop,
      speed: 1,
      usedMarkedRangeLabel,
    });

    timelineCursor = roundTime(timelineCursor + slotDur);
  }

  const signature = scenes.map((s) => s.assetId).join('>');
  if (signature) {
    footprint.recentSignatures = [signature, ...footprint.recentSignatures].slice(0, 40);
  }

  return {
    profileId: profile.id,
    profileName: profile.name,
    aspectRatio,
    seedVariant: seed,
    bodyDurationSec: roundTime(timelineCursor),
    cutDurations,
    scenes,
    groupCounts,
    warnings: Array.from(warnings),
    resolvedPattern: profile.cutRhythm.pattern,
  };
}
