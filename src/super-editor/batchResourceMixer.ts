import type { MigratedBatchResourcePreset } from '../profile-system/types';
import { createSeededRandom } from '../profile-system/profileEngine';

export type ResourceDistributionMode =
  | 'manual'
  | 'random'
  | 'round_robin'
  | 'no_immediate_repeat'
  | 'weighted_distribution';

export type MixerResourceSlotKey =
  | 'intro'
  | 'outro'
  | 'lut'
  | 'music'
  | 'title'
  | 'motionTitle'
  | 'overlay'
  | 'voice';

export const ALL_MIXER_SLOT_KEYS: MixerResourceSlotKey[] = [
  'intro',
  'outro',
  'lut',
  'music',
  'title',
  'motionTitle',
  'overlay',
  'voice',
];

export const MIXER_NONE_CHOICE_ID = '__none__';

export const MIXER_SLOT_LABELS: Record<MixerResourceSlotKey, string> = {
  intro: 'Intro',
  outro: 'Outro',
  lut: 'LUT',
  music: 'Music (Nhạc nền)',
  title: 'Title',
  motionTitle: 'Motion Assets',
  overlay: 'Overlay',
  voice: 'Voice',
};

export interface WeightedResourceQuotaItem {
  choiceId: string;
  label?: string;
  /** Exact target number of videos in the batch receiving this choiceId */
  count: number;
}

export const MULTI_LAYER_MIXER_SLOTS: readonly MixerResourceSlotKey[] = [
  'title',
  'motionTitle',
  'overlay',
];

export type MultiLayerMixerSlotKey = 'title' | 'motionTitle' | 'overlay';

export function isMultiLayerMixerSlot(
  slot: MixerResourceSlotKey
): slot is MultiLayerMixerSlotKey {
  return slot === 'title' || slot === 'motionTitle' || slot === 'overlay';
}

export interface MixerSlotDistributionConfig {
  enabled: boolean;
  mode: ResourceDistributionMode;
  /** Single fixed choice when mode === 'manual' */
  manualChoiceId: string;
  /** Pool of eligible choices when mode is random / round_robin / no_immediate_repeat */
  poolChoiceIds: string[];
  /** Explicit counts per choice when mode === 'weighted_distribution' (e.g. 8 A + 4 B + 3 C = 15) */
  weightedItems: WeightedResourceQuotaItem[];
  /** Whether weighted_distribution output is shuffled deterministically or sequential */
  shuffleWeightedOrder?: boolean;
  /** For multi-layer slots (title, motionTitle, overlay) in non-weighted modes: how many layers per video (default 1) */
  layersPerVideo?: number;
}

export interface BatchResourceMixerConfig {
  intro: MixerSlotDistributionConfig;
  outro: MixerSlotDistributionConfig;
  lut: MixerSlotDistributionConfig;
  music: MixerSlotDistributionConfig;
  title: MixerSlotDistributionConfig;
  motionTitle: MixerSlotDistributionConfig;
  overlay: MixerSlotDistributionConfig;
  voice: MixerSlotDistributionConfig;
}

export type MixerLockedAssignmentsMap = Record<
  number,
  Partial<Record<MixerResourceSlotKey, string>>
>;

export type MixerMultiLockedAssignmentsMap = Record<
  number,
  Partial<Record<MultiLayerMixerSlotKey, string[]>>
>;

export interface MixerSlotMismatchInfo {
  slot: MixerResourceSlotKey;
  slotLabel: string;
  assigned: number;
  expected: number;
  delta: number;
  message: string;
}

export interface ResolvedBatchSlotAssignment {
  slot: MixerResourceSlotKey;
  enabled: boolean;
  choiceId: string;
  modeUsed: ResourceDistributionMode;
  warnings: string[];
}

export interface ResolvedVideoResourceBundle {
  videoIndex: number;
  seedVariant: number;
  introChoiceId: string;
  outroChoiceId: string;
  lutChoiceId: string;
  musicChoiceId: string;
  titleTemplateId: string;
  titleTemplateIds: string[];
  motionTitleTemplateId: string;
  motionTitleTemplateIds: string[];
  overlayChoiceId: string;
  overlayChoiceIds: string[];
  voiceChoiceId: string;
  warnings: string[];
}

export const RESOURCE_DISTRIBUTION_MODE_LABELS: Record<
  ResourceDistributionMode,
  { label: string; description: string }
> = {
  no_immediate_repeat: {
    label: 'Random (Ngẫu nhiên · hạn chế lặp liền kề)',
    description:
      'Chọn ngẫu nhiên từ danh sách tài nguyên được phép và hạn chế trùng liên tiếp khi có hơn 1 lựa chọn.',
  },
  round_robin: {
    label: 'Rotation (Xoay vòng đều)',
    description:
      'Luân phiên sử dụng các tài nguyên theo thứ tự để phân phối đồng đều giữa các video.',
  },
  weighted_distribution: {
    label: 'Manual Distribution (Chỉ định số lượng)',
    description:
      'Tự nhập chính xác số video dùng từng tài nguyên (tổng phải khớp đúng số video trong Batch).',
  },
  manual: {
    label: 'Cố định 1 mẫu cho cả Batch',
    description: 'Áp dụng cùng 1 tài nguyên cho toàn bộ các video trong Batch.',
  },
  random: {
    label: 'Ngẫu nhiên thuần túy (theo Seed)',
    description: 'Chọn ngẫu nhiên hoàn toàn từ danh sách tài nguyên được phép.',
  },
};

export const CORE_MIXER_DISTRIBUTION_MODES: ResourceDistributionMode[] = [
  'no_immediate_repeat',
  'round_robin',
  'weighted_distribution',
  'manual',
];

export function createDefaultMixerSlotConfig(
  enabled = false,
  mode: ResourceDistributionMode = 'no_immediate_repeat',
  manualChoiceId = ''
): MixerSlotDistributionConfig {
  return {
    enabled,
    mode,
    manualChoiceId,
    poolChoiceIds: [],
    weightedItems: [],
    shuffleWeightedOrder: true,
    layersPerVideo: 1,
  };
}

export function createDefaultBatchResourceMixerConfig(): BatchResourceMixerConfig {
  return {
    intro: createDefaultMixerSlotConfig(true, 'no_immediate_repeat', 'shared_default'),
    outro: createDefaultMixerSlotConfig(true, 'no_immediate_repeat', 'shared_default'),
    lut: createDefaultMixerSlotConfig(false, 'round_robin', 'lut_preset_cinematic'),
    music: createDefaultMixerSlotConfig(true, 'no_immediate_repeat', ''),
    title: createDefaultMixerSlotConfig(true, 'round_robin', ''),
    motionTitle: createDefaultMixerSlotConfig(false, 'round_robin', ''),
    overlay: createDefaultMixerSlotConfig(false, 'weighted_distribution', ''),
    voice: createDefaultMixerSlotConfig(false, 'round_robin', ''),
  };
}

/**
 * Ensures any legacy BatchResourceMixerConfig cleanly receives defaults and migrates legacy MOV config into Overlay.
 */
export function normalizeBatchResourceMixerConfig(
  raw?: (Partial<BatchResourceMixerConfig> & { mov?: MixerSlotDistributionConfig }) | null
): BatchResourceMixerConfig {
  const def = createDefaultBatchResourceMixerConfig();
  if (!raw) return def;
  const mergeSlot = (
    key: MixerResourceSlotKey
  ): MixerSlotDistributionConfig => {
    let incoming = raw[key];
    if (key === 'overlay' && !incoming?.enabled && raw.mov?.enabled) {
      incoming = raw.mov;
    }
    if (!incoming) return def[key];
    return {
      ...def[key],
      ...incoming,
      poolChoiceIds: Array.isArray(incoming.poolChoiceIds)
        ? incoming.poolChoiceIds
        : [],
      weightedItems: Array.isArray(incoming.weightedItems)
        ? incoming.weightedItems
        : [],
    };
  };
  return {
    intro: mergeSlot('intro'),
    outro: mergeSlot('outro'),
    lut: mergeSlot('lut'),
    music: mergeSlot('music'),
    title: mergeSlot('title'),
    motionTitle: mergeSlot('motionTitle'),
    overlay: mergeSlot('overlay'),
    voice: mergeSlot('voice'),
  };
}

/**
 * Minimizes immediate consecutive duplicates while preserving the EXACT multiset of items.
 */
function arrangeMinimizingConsecutiveRepeats(
  items: string[],
  seed: number,
  shuffleFirst: boolean
): string[] {
  if (items.length <= 1) return [...items];
  const arr = [...items];
  const rand = createSeededRandom(seed);

  if (shuffleFirst) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  // Greedy constrained swap pass to separate adjacent identical items when possible
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] && arr[i] === arr[i - 1]) {
      let swapped = false;
      for (let j = i + 1; j < arr.length; j++) {
        if (arr[j] !== arr[i - 1]) {
          const tmp = arr[i];
          arr[i] = arr[j];
          arr[j] = tmp;
          swapped = true;
          break;
        }
      }
      if (!swapped) {
        for (let j = 0; j < i - 1; j++) {
          const prevOk = j === 0 || arr[j - 1] !== arr[i];
          const nextOk = arr[j + 1] !== arr[i];
          const targetOk = arr[j] !== arr[i - 1];
          if (prevOk && nextOk && targetOk) {
            const tmp = arr[i];
            arr[i] = arr[j];
            arr[j] = tmp;
            break;
          }
        }
      }
    }
  }

  return arr;
}

/**
 * Resolves a deterministic array of assigned choiceIds for `batchCount` videos
 * for a single resource slot (Intro, Outro, LUT, Music, Title, Motion Title, Overlay, Voice).
 *
 * STRICT RULES:
 * - Never auto-substitutes non-existent resources.
 * - Never auto-redistributes weighted_distribution when sum !== batchCount: reports structured mismatch.
 * - Minimizes consecutive repeats when more than 1 option is available.
 */
export function resolveMixerSlotBatchAssignments(params: {
  slot: MixerResourceSlotKey;
  slotConfig: MixerSlotDistributionConfig;
  availableChoiceIds: string[];
  batchCount: number;
  seed: number;
  allowMultiLayer?: boolean;
}): {
  assignments: string[];
  multiAssignments: string[][];
  warnings: string[];
  mismatch?: MixerSlotMismatchInfo;
} {
  const {
    slot,
    slotConfig,
    availableChoiceIds,
    batchCount,
    seed,
    allowMultiLayer = false,
  } = params;
  const slotLabel = MIXER_SLOT_LABELS[slot];
  const count = Math.max(0, Math.round(batchCount));
  const warnings: string[] = [];

  if (count === 0) return { assignments: [], multiAssignments: [], warnings };
  if (!slotConfig.enabled) {
    return {
      assignments: Array.from({ length: count }, () => ''),
      multiAssignments: Array.from({ length: count }, () => []),
      warnings,
    };
  }

  const validPool = availableChoiceIds.filter(Boolean);
  const poolSet = new Set(validPool);

  // Selected pool (must NOT silently substitute missing IDs)
  const rawSubPool = (slotConfig.poolChoiceIds || []).filter(Boolean);
  const missingSubIds = rawSubPool.filter((id) => !poolSet.has(id));
  if (missingSubIds.length > 0) {
    warnings.push(
      `Kênh ${slotLabel}: ${missingSubIds.length} tài nguyên đã chọn không còn tồn tại trong thư viện (không tự thay thế).`
    );
  }
  const existingSubPool = rawSubPool.filter((id) => poolSet.has(id));
  const effectivePool = rawSubPool.length > 0 ? existingSubPool : validPool;
  const layersCount = allowMultiLayer
    ? Math.max(1, Math.min(8, Math.round(slotConfig.layersPerVideo || 1)))
    : 1;

  if (slotConfig.mode === 'manual') {
    if (!slotConfig.manualChoiceId) {
      warnings.push(
        `Kênh ${slotLabel} đang bật ở chế độ Cố định 1 mẫu nhưng chưa chọn tài nguyên.`
      );
      return {
        assignments: Array.from({ length: count }, () => ''),
        multiAssignments: Array.from({ length: count }, () => []),
        warnings,
      };
    }
    if (!poolSet.has(slotConfig.manualChoiceId)) {
      warnings.push(
        `Kênh ${slotLabel}: Tài nguyên cố định đã chọn không tồn tại trong thư viện khả dụng.`
      );
      return {
        assignments: Array.from({ length: count }, () => ''),
        multiAssignments: Array.from({ length: count }, () => []),
        warnings,
      };
    }
    const multi = Array.from({ length: count }, () =>
      Array.from({ length: layersCount }, () => slotConfig.manualChoiceId)
    );
    return {
      assignments: Array.from({ length: count }, () => slotConfig.manualChoiceId),
      multiAssignments: multi,
      warnings,
    };
  }

  if (slotConfig.mode === 'weighted_distribution') {
    const rawQuotas = slotConfig.weightedItems || [];
    const missingQuotaLabels: string[] = [];
    const validQuotas: WeightedResourceQuotaItem[] = [];

    for (const q of rawQuotas) {
      if (!q.choiceId) continue;
      const safeCount = Math.max(0, Math.round(q.count || 0));
      if (q.choiceId === MIXER_NONE_CHOICE_ID) {
        if (safeCount > 0) {
          validQuotas.push({ ...q, choiceId: MIXER_NONE_CHOICE_ID, count: safeCount });
        }
        continue;
      }
      if (!poolSet.has(q.choiceId)) {
        if (safeCount > 0) {
          missingQuotaLabels.push(q.label || q.choiceId);
        }
        continue;
      }
      if (safeCount > 0) {
        validQuotas.push({ ...q, count: safeCount });
      }
    }

    if (missingQuotaLabels.length > 0) {
      warnings.push(
        `Kênh ${slotLabel}: Tài nguyên "${missingQuotaLabels.join(', ')}" không còn tồn tại trong thư viện.`
      );
    }

    const totalAssigned = rawQuotas.reduce(
      (s, q) => s + Math.max(0, Math.round(q.count || 0)),
      0
    );

    if (allowMultiLayer) {
      // Multi-layer channels (Title, Motion Assets, Overlay) NEVER block on batchCount equality:
      // 1 video can contain 0, 1, or many layers.
      if (totalAssigned === 0) {
        warnings.push(
          `Kênh ${slotLabel} đang bật nhưng chưa chọn mẫu nào — các video sẽ để trống kênh này.`
        );
        return {
          assignments: Array.from({ length: count }, () => ''),
          multiAssignments: Array.from({ length: count }, () => []),
          warnings,
        };
      }

      const expanded: string[] = [];
      for (const q of validQuotas) {
        for (let k = 0; k < q.count; k++) {
          expanded.push(q.choiceId);
        }
      }

      const arranged = arrangeMinimizingConsecutiveRepeats(
        expanded,
        seed * 419 + slot.charCodeAt(0) * 31,
        slotConfig.shuffleWeightedOrder !== false
      );

      const multi: string[][] = Array.from({ length: count }, () => []);
      arranged.forEach((choiceId, idx) => {
        if (choiceId && choiceId !== MIXER_NONE_CHOICE_ID) {
          multi[idx % count].push(choiceId);
        }
      });

      return {
        assignments: multi.map((arr) => arr[0] || ''),
        multiAssignments: multi,
        warnings,
      };
    }

    if (totalAssigned !== count) {
      const delta = totalAssigned - count;
      const msg =
        totalAssigned === 0
          ? `Kênh ${slotLabel} (Manual Distribution): Chưa nhập số lượng phân bổ (0/${count} video).`
          : delta < 0
          ? `Kênh ${slotLabel} (Manual Distribution): Tổng phân bổ (${totalAssigned}/${count}) đang thiếu ${Math.abs(delta)} video. Vui lòng xử lý phần chênh lệch — hệ thống không tự phân bổ lại.`
          : `Kênh ${slotLabel} (Manual Distribution): Tổng phân bổ (${totalAssigned}/${count}) đang dư ${delta} video. Vui lòng điều chỉnh về đúng ${count} video.`;

      warnings.push(msg);

      // Build partial preview ONLY from valid quotas without auto-scaling or auto-filling!
      const partial: string[] = [];
      for (const q of validQuotas) {
        const val = q.choiceId === MIXER_NONE_CHOICE_ID ? '' : q.choiceId;
        for (let k = 0; k < q.count && partial.length < count; k++) {
          partial.push(val);
        }
      }
      while (partial.length < count) {
        partial.push('');
      }

      return {
        assignments: partial,
        multiAssignments: partial.map((v) => (v ? [v] : [])),
        warnings,
        mismatch: {
          slot,
          slotLabel,
          assigned: totalAssigned,
          expected: count,
          delta,
          message: msg,
        },
      };
    }

    // Exact match! Expand strictly per quota counts
    const expanded: string[] = [];
    for (const q of validQuotas) {
      for (let k = 0; k < q.count; k++) {
        expanded.push(q.choiceId);
      }
    }
    while (expanded.length < count) {
      expanded.push(MIXER_NONE_CHOICE_ID);
    }

    const ordered = arrangeMinimizingConsecutiveRepeats(
      expanded.slice(0, count),
      seed * 419 + slot.charCodeAt(0) * 31,
      slotConfig.shuffleWeightedOrder !== false
    ).map((id) => (id === MIXER_NONE_CHOICE_ID ? '' : id));

    return {
      assignments: ordered,
      multiAssignments: ordered.map((v) => (v ? [v] : [])),
      warnings,
    };
  }

  if (effectivePool.length === 0) {
    warnings.push(
      `Kênh ${slotLabel} đang bật nhưng chưa có tài nguyên khả dụng trong thư viện / Drive / Upload.`
    );
    return {
      assignments: Array.from({ length: count }, () => ''),
      multiAssignments: Array.from({ length: count }, () => []),
      warnings,
    };
  }

  if (slotConfig.mode === 'round_robin') {
    const startOffset = Math.abs(seed) % effectivePool.length;
    if (layersCount === 1) {
      const flat = Array.from(
        { length: count },
        (_, idx) => effectivePool[(idx + startOffset) % effectivePool.length]
      );
      return {
        assignments: flat,
        multiAssignments: flat.map((v) => [v]),
        warnings,
      };
    }
    const multi: string[][] = [];
    let cursor = startOffset;
    for (let i = 0; i < count; i++) {
      const row: string[] = [];
      for (let l = 0; l < layersCount; l++) {
        row.push(effectivePool[cursor % effectivePool.length]);
        cursor += 1;
      }
      multi.push(row);
    }
    return {
      assignments: multi.map((r) => r[0] || ''),
      multiAssignments: multi,
      warnings,
    };
  }

  const rand = createSeededRandom(seed * 613 + slot.charCodeAt(0) * 19);
  const pickSequence = (totalItems: number): string[] => {
    if (effectivePool.length === 1) {
      return Array.from({ length: totalItems }, () => effectivePool[0]);
    }
    const seq: string[] = [];
    let prev = '';
    for (let i = 0; i < totalItems; i++) {
      const candidates = effectivePool.filter((id) => id !== prev);
      const pick = candidates[Math.floor(rand() * candidates.length)] ?? effectivePool[0];
      seq.push(pick);
      prev = pick;
    }
    return seq;
  };

  if (layersCount === 1) {
    const out = pickSequence(count);
    return {
      assignments: out,
      multiAssignments: out.map((v) => [v]),
      warnings,
    };
  }

  const totalPicks = pickSequence(count * layersCount);
  const multi: string[][] = [];
  for (let i = 0; i < count; i++) {
    multi.push(totalPicks.slice(i * layersCount, (i + 1) * layersCount));
  }
  return {
    assignments: multi.map((r) => r[0] || ''),
    multiAssignments: multi,
    warnings,
  };
}

export interface MixerResourcePools {
  introIds: string[];
  outroIds: string[];
  lutIds: string[];
  musicIds: string[];
  titleIds: string[];
  motionTitleIds: string[];
  overlayIds: string[];
  voiceIds: string[];
}

export function getPoolForMixerSlot(
  pools: MixerResourcePools,
  slot: MixerResourceSlotKey
): string[] {
  switch (slot) {
    case 'intro':
      return pools.introIds;
    case 'outro':
      return pools.outroIds;
    case 'lut':
      return pools.lutIds;
    case 'music':
      return pools.musicIds;
    case 'title':
      return pools.titleIds;
    case 'motionTitle':
      return pools.motionTitleIds;
    case 'overlay':
      return pools.overlayIds;
    case 'voice':
      return pools.voiceIds;
  }
}

/**
 * Resolves all 8 independent resource channels across `batchCount` videos deterministically,
 * returning per-video assignments + any strict mismatch blockers.
 */
export function resolveBatchResourceAssignmentsForBatch(params: {
  mixer: BatchResourceMixerConfig;
  batchCount: number;
  seed: number;
  pools: MixerResourcePools;
}): {
  perVideo: ResolvedVideoResourceBundle[];
  warnings: string[];
  mismatches: MixerSlotMismatchInfo[];
  hasBlockingErrors: boolean;
} {
  const { mixer: rawMixer, batchCount, seed, pools } = params;
  const mixer = normalizeBatchResourceMixerConfig(rawMixer);

  const slotResults = {} as Record<
    MixerResourceSlotKey,
    ReturnType<typeof resolveMixerSlotBatchAssignments>
  >;
  const allWarnings: string[] = [];
  const mismatches: MixerSlotMismatchInfo[] = [];

  ALL_MIXER_SLOT_KEYS.forEach((slot, idx) => {
    const res = resolveMixerSlotBatchAssignments({
      slot,
      slotConfig: mixer[slot],
      availableChoiceIds: getPoolForMixerSlot(pools, slot),
      batchCount,
      seed: seed + idx + 1,
      allowMultiLayer: isMultiLayerMixerSlot(slot),
    });
    slotResults[slot] = res;
    allWarnings.push(...res.warnings);
    if (res.mismatch) {
      mismatches.push(res.mismatch);
    }
  });

  const uniqueWarnings = Array.from(new Set(allWarnings));

  const perVideo: ResolvedVideoResourceBundle[] = [];
  for (let i = 0; i < batchCount; i++) {
    const titleIds = slotResults.title.multiAssignments[i] || [];
    const motionIds = slotResults.motionTitle.multiAssignments[i] || [];
    const overlayIds = slotResults.overlay.multiAssignments[i] || [];
    perVideo.push({
      videoIndex: i,
      seedVariant: seed * 43 + i * 19 + 7,
      introChoiceId: slotResults.intro.assignments[i] || '',
      outroChoiceId: slotResults.outro.assignments[i] || '',
      lutChoiceId: slotResults.lut.assignments[i] || '',
      musicChoiceId: slotResults.music.assignments[i] || '',
      titleTemplateId: titleIds[0] || slotResults.title.assignments[i] || '',
      titleTemplateIds: titleIds,
      motionTitleTemplateId: motionIds[0] || slotResults.motionTitle.assignments[i] || '',
      motionTitleTemplateIds: motionIds,
      overlayChoiceId: overlayIds[0] || slotResults.overlay.assignments[i] || '',
      overlayChoiceIds: overlayIds,
      voiceChoiceId: slotResults.voice.assignments[i] || '',
      warnings: uniqueWarnings,
    });
  }

  return {
    perVideo,
    warnings: uniqueWarnings,
    mismatches,
    hasBlockingErrors: mismatches.length > 0,
  };
}

/**
 * Generates a concrete locked assignment table across all `batchCount` videos and 8 slots.
 * Preserves existing concrete cell assignments when `preserveExisting = true`.
 */
export function buildLockedAssignmentsMap(params: {
  mixer: BatchResourceMixerConfig;
  pools: MixerResourcePools;
  batchCount: number;
  seed: number;
  existingLocked?: MixerLockedAssignmentsMap;
  existingMultiLocked?: MixerMultiLockedAssignmentsMap;
  preserveExisting?: boolean;
}): {
  lockedAssignments: MixerLockedAssignmentsMap;
  multiAssignments: MixerMultiLockedAssignmentsMap;
  warnings: string[];
  mismatches: MixerSlotMismatchInfo[];
  hasBlockingErrors: boolean;
} {
  const {
    mixer: rawMixer,
    pools,
    batchCount,
    seed,
    existingLocked,
    existingMultiLocked,
    preserveExisting = true,
  } = params;
  const mixer = normalizeBatchResourceMixerConfig(rawMixer);
  const resolved = resolveBatchResourceAssignmentsForBatch({
    mixer,
    batchCount,
    seed,
    pools,
  });

  const extraWarnings = [...resolved.warnings];
  const poolSets: Record<MixerResourceSlotKey, Set<string>> = {
    intro: new Set(pools.introIds.filter(Boolean)),
    outro: new Set(pools.outroIds.filter(Boolean)),
    lut: new Set(pools.lutIds.filter(Boolean)),
    music: new Set(pools.musicIds.filter(Boolean)),
    title: new Set(pools.titleIds.filter(Boolean)),
    motionTitle: new Set(pools.motionTitleIds.filter(Boolean)),
    overlay: new Set(pools.overlayIds.filter(Boolean)),
    voice: new Set(pools.voiceIds.filter(Boolean)),
  };

  const lockedAssignments: MixerLockedAssignmentsMap = {};
  const multiAssignments: MixerMultiLockedAssignmentsMap = {};

  for (let i = 0; i < batchCount; i++) {
    const bundle = resolved.perVideo[i];
    const generated: Record<MixerResourceSlotKey, string> = {
      intro: bundle.introChoiceId,
      outro: bundle.outroChoiceId,
      lut: bundle.lutChoiceId,
      music: bundle.musicChoiceId,
      title: bundle.titleTemplateId,
      motionTitle: bundle.motionTitleTemplateId,
      overlay: bundle.overlayChoiceId,
      voice: bundle.voiceChoiceId,
    };
    const generatedMulti: Record<MultiLayerMixerSlotKey, string[]> = {
      title: bundle.titleTemplateIds,
      motionTitle: bundle.motionTitleTemplateIds,
      overlay: bundle.overlayChoiceIds,
    };

    const existingRow = preserveExisting ? existingLocked?.[i] : undefined;
    const existingMultiRow = preserveExisting ? existingMultiLocked?.[i] : undefined;
    const row: Partial<Record<MixerResourceSlotKey, string>> = {};
    const multiRow: Partial<Record<MultiLayerMixerSlotKey, string[]>> = {};

    for (const slot of ALL_MIXER_SLOT_KEYS) {
      if (!mixer[slot].enabled) {
        row[slot] = '';
        if (isMultiLayerMixerSlot(slot)) {
          multiRow[slot] = [];
        }
        continue;
      }

      if (isMultiLayerMixerSlot(slot)) {
        let list: string[];
        if (existingMultiRow && existingMultiRow[slot] !== undefined) {
          list = (existingMultiRow[slot] || [])
            .map((v) => (v === MIXER_NONE_CHOICE_ID ? '' : v))
            .filter(Boolean);
        } else if (existingRow && existingRow[slot] !== undefined) {
          const single = existingRow[slot] || '';
          list = single && single !== MIXER_NONE_CHOICE_ID ? [single] : [];
        } else {
          list = generatedMulti[slot];
        }
        for (const val of list) {
          if (val && poolSets[slot].size > 0 && !poolSets[slot].has(val)) {
            extraWarnings.push(
              `Video #${i + 1} (${MIXER_SLOT_LABELS[slot]}): Tài nguyên đã phân bổ không còn tồn tại trong thư viện.`
            );
          }
        }
        multiRow[slot] = list;
        row[slot] = list[0] || '';
        continue;
      }

      if (existingRow && existingRow[slot] !== undefined) {
        const rawVal = existingRow[slot] || '';
        const val = rawVal === MIXER_NONE_CHOICE_ID ? '' : rawVal;
        if (val && poolSets[slot].size > 0 && !poolSets[slot].has(val)) {
          extraWarnings.push(
            `Video #${i + 1} (${MIXER_SLOT_LABELS[slot]}): Tài nguyên đã phân bổ không còn tồn tại trong thư viện.`
          );
        }
        row[slot] = val;
      } else {
        row[slot] = generated[slot];
      }
    }
    lockedAssignments[i] = row;
    multiAssignments[i] = multiRow;
  }

  return {
    lockedAssignments,
    multiAssignments,
    warnings: Array.from(new Set(extraWarnings)),
    mismatches: resolved.mismatches,
    hasBlockingErrors: resolved.hasBlockingErrors,
  };
}

/**
 * Re-runs distribution for ONE specific resource slot cleanly without modifying other slots.
 */
export function rerollSingleSlotAssignments(params: {
  mixer: BatchResourceMixerConfig;
  slot: MixerResourceSlotKey;
  pools: MixerResourcePools;
  batchCount: number;
  seed: number;
  currentLocked?: MixerLockedAssignmentsMap;
  currentMultiLocked?: MixerMultiLockedAssignmentsMap;
}): {
  lockedAssignments: MixerLockedAssignmentsMap;
  multiAssignments: MixerMultiLockedAssignmentsMap;
  warnings: string[];
  mismatch?: MixerSlotMismatchInfo;
} {
  const {
    mixer: rawMixer,
    slot,
    pools,
    batchCount,
    seed,
    currentLocked,
    currentMultiLocked,
  } = params;
  const mixer = normalizeBatchResourceMixerConfig(rawMixer);
  const slotRes = resolveMixerSlotBatchAssignments({
    slot,
    slotConfig: mixer[slot],
    availableChoiceIds: getPoolForMixerSlot(pools, slot),
    batchCount,
    seed,
    allowMultiLayer: isMultiLayerMixerSlot(slot),
  });

  const nextLocked: MixerLockedAssignmentsMap = {};
  const nextMulti: MixerMultiLockedAssignmentsMap = {};
  for (let i = 0; i < batchCount; i++) {
    nextLocked[i] = {
      ...(currentLocked?.[i] ?? {}),
      [slot]: slotRes.assignments[i] || '',
    };
    nextMulti[i] = {
      ...(currentMultiLocked?.[i] ?? {}),
      ...(isMultiLayerMixerSlot(slot)
        ? { [slot]: slotRes.multiAssignments[i] ?? [] }
        : {}),
    };
  }

  return {
    lockedAssignments: nextLocked,
    multiAssignments: nextMulti,
    warnings: slotRes.warnings,
    mismatch: slotRes.mismatch,
  };
}

/**
 * Applies a concrete choiceId (or '' to clear) onto multiple checked videos at once.
 */
export function applyBulkAssignmentToVideos(params: {
  currentLocked: MixerLockedAssignmentsMap;
  videoIndices: number[];
  slot: MixerResourceSlotKey;
  choiceId: string;
}): MixerLockedAssignmentsMap {
  const { currentLocked, videoIndices, slot, choiceId } = params;
  const next: MixerLockedAssignmentsMap = { ...currentLocked };
  for (const idx of videoIndices) {
    next[idx] = {
      ...(next[idx] ?? {}),
      [slot]: choiceId,
    };
  }
  return next;
}

/**
 * Loads a MigratedBatchResourcePreset (extracted from legacy MasterProfile V1)
 * onto a BatchResourceMixerConfig cleanly without touching any EditingProfile.
 */
export function applyMigratedPresetToMixer(
  base: BatchResourceMixerConfig,
  preset: MigratedBatchResourcePreset
): BatchResourceMixerConfig {
  const norm = normalizeBatchResourceMixerConfig(base);
  return {
    ...norm,
    intro: preset.intro
      ? {
          ...norm.intro,
          enabled: preset.intro.enabled,
          mode: 'manual',
          manualChoiceId: preset.intro.choiceId || norm.intro.manualChoiceId,
        }
      : norm.intro,
    outro: preset.outro
      ? {
          ...norm.outro,
          enabled: preset.outro.enabled,
          mode: 'manual',
          manualChoiceId: preset.outro.choiceId || norm.outro.manualChoiceId,
        }
      : norm.outro,
    music: preset.audio
      ? {
          ...norm.music,
          enabled: preset.audio.enabled,
          mode: 'manual',
          manualChoiceId: preset.audio.choiceId || norm.music.manualChoiceId,
        }
      : norm.music,
    title: preset.title
      ? {
          ...norm.title,
          enabled: preset.title.enabled,
          mode: 'manual',
          manualChoiceId: preset.title.templateId || norm.title.manualChoiceId,
        }
      : norm.title,
    overlay: preset.overlay
      ? {
          ...norm.overlay,
          enabled: preset.overlay.enabled,
          mode: preset.overlay.choiceIds.length > 1 ? 'round_robin' : 'manual',
          manualChoiceId: preset.overlay.choiceIds[0] || norm.overlay.manualChoiceId,
          poolChoiceIds: preset.overlay.choiceIds,
        }
      : norm.overlay,
    lut: preset.colorLut
      ? {
          ...norm.lut,
          enabled: preset.colorLut.enabled,
          mode: 'manual',
          manualChoiceId: preset.colorLut.choiceId || norm.lut.manualChoiceId,
        }
      : norm.lut,
  };
}
