import type { VideoClip } from '../types/studio';
import { roundTime } from '../utils/timecode';
import {
  TRANSITION_SEED_MAP,
  buildTransitionRegistry,
  createDefaultTransitionProfileSettings,
  isTransitionSelectableByUser,
  normalizeTransitionId,
  sanitizeEndingTransition,
} from './transitionCatalog';
import type {
  ResolvedCutTransition,
  TransitionAdminGovernanceConfig,
  TransitionProfileSettings,
  TransitionRegistryItem,
  TransitionResolutionIssue,
} from './types';

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function seededFloat(seed: number, step: number): number {
  let t = (seed + step * 0x6d2b79f5) | 0;
  t = Math.imul(t ^ (t >>> 15), 1 | t);
  t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/**
 * Normalizes weight map over the selected effect IDs so percentages always sum cleanly to 100.
 */
export function normalizeTransitionWeights(
  effectIds: string[],
  rawWeights: Record<string, number>
): Record<string, number> {
  const uniqueIds = Array.from(new Set(effectIds.map((id) => normalizeTransitionId(id)))).filter(
    (id) => TRANSITION_SEED_MAP.has(id)
  );
  if (uniqueIds.length === 0) {
    return { hard_cut: 100 };
  }
  const positiveSum = uniqueIds.reduce(
    (sum, id) => sum + Math.max(0, Number(rawWeights[id]) || 0),
    0
  );
  const out: Record<string, number> = {};
  if (positiveSum <= 0) {
    const equal = Math.floor(100 / uniqueIds.length);
    let rem = 100 - equal * uniqueIds.length;
    for (const id of uniqueIds) {
      out[id] = equal + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
    }
    return out;
  }

  let running = 0;
  uniqueIds.forEach((id, idx) => {
    if (idx === uniqueIds.length - 1) {
      out[id] = Math.max(0, 100 - running);
    } else {
      const pct = Math.round((Math.max(0, Number(rawWeights[id]) || 0) / positiveSum) * 100);
      out[id] = pct;
      running += pct;
    }
  });
  return out;
}

/**
 * Inspects a Profile or Session TransitionProfileSettings against the live Admin Registry.
 * NEVER silently mutates or deletes the original config; instead reports any disabled or unsupported effects.
 */
export function inspectTransitionProfileIssues(
  settings: TransitionProfileSettings | undefined | null,
  registry: TransitionRegistryItem[]
): TransitionResolutionIssue[] {
  if (!settings) return [];
  const regMap = new Map(registry.map((r) => [r.id, r]));
  const issues: TransitionResolutionIssue[] = [];
  const checked = new Set<string>();

  const idsToCheck: string[] = [];
  if (settings.mode === 'fixed' && settings.fixedEffectId) {
    idsToCheck.push(settings.fixedEffectId);
  }
  if (settings.mode === 'random' || settings.mode === 'weighted_random') {
    idsToCheck.push(...(settings.allowedEffectIds || []));
  }
  if (settings.mode === 'weighted_random') {
    for (const [k, w] of Object.entries(settings.weights || {})) {
      if ((Number(w) || 0) > 0) idsToCheck.push(k);
    }
  }
  if (settings.endingTransition && settings.endingTransition !== 'none') {
    idsToCheck.push(settings.endingTransition);
  }

  for (const rawId of idsToCheck) {
    const id = normalizeTransitionId(rawId);
    if (checked.has(id) || id === 'hard_cut') continue;
    checked.add(id);

    const item = regMap.get(id);
    if (!item) {
      issues.push({
        effectId: rawId,
        reason: 'unknown_effect',
        message: `Hiệu ứng "${rawId}" không tồn tại trong thư viện được phép.`,
      });
      continue;
    }
    if (item.ffmpegSupported === 'unsupported') {
      issues.push({
        effectId: id,
        reason: 'unsupported',
        message: `Hiệu ứng "${item.nameVi}" (${item.ffmpegIdentifier}) chưa được hỗ trợ trên bản FFmpeg.wasm hiện tại.`,
      });
    } else if (item.ffmpegSupported === 'unknown') {
      issues.push({
        effectId: id,
        reason: 'unsupported',
        message: `Hiệu ứng "${item.nameVi}" chưa được xác nhận tương thích FFmpeg.wasm. Hãy kiểm tra trong Admin.`,
      });
    } else if (item.previewStatus === 'failed') {
      issues.push({
        effectId: id,
        reason: 'preview_failed',
        message: `Hiệu ứng "${item.nameVi}" gặp lỗi khi kiểm tra Preview FFmpeg.`,
      });
    } else if (!item.adminEnabled) {
      issues.push({
        effectId: id,
        reason: 'disabled_by_admin',
        message: `Hiệu ứng "${item.nameVi}" đã bị Admin tắt quyền sử dụng.`,
      });
    }
  }

  return issues;
}

/**
 * Clamps transition duration safely so short scenes (e.g. 0.3s in Cut Rhythm) never overflow
 * and total video duration stays 100% locked.
 */
export function clampTransitionDurationForCut(
  requestedDurationSec: number,
  prevClipDurationSec: number,
  nextClipDurationSec: number
): number {
  const safeReq = Math.max(0.15, Math.min(2.5, requestedDurationSec || 0.45));
  const maxAllowed = Math.min(prevClipDurationSec * 0.45, nextClipDurationSec * 0.45);
  if (maxAllowed < 0.12) return 0;
  return roundTime(Math.min(safeReq, maxAllowed));
}

/**
 * Resolves exact per-cut transitions for a sequence of scene durations WITHOUT altering scene durations or order.
 * Enforces Admin allowlist + FFmpeg compatibility; falls back cleanly to Hard Cut if an effect is blocked or clip is too short.
 */
export function resolveTransitionsForCutSequence(options: {
  sceneDurations: number[];
  settings?: TransitionProfileSettings | null;
  governance?: TransitionAdminGovernanceConfig | null;
  registry?: TransitionRegistryItem[];
  seedKey?: string;
}): {
  cuts: ResolvedCutTransition[];
  endingTransition: ReturnType<typeof sanitizeEndingTransition>;
  endingDurationSec: number;
  warnings: string[];
} {
  const { sceneDurations, settings, governance, seedKey = 'default' } = options;
  const registry = options.registry || buildTransitionRegistry(governance);
  const regMap = new Map(registry.map((r) => [r.id, r]));
  const selectablePool = registry.filter(isTransitionSelectableByUser);
  const selectableIds = new Set(selectablePool.map((r) => r.id));
  const selectableEffectsOnly = selectablePool.filter((r) => r.id !== 'hard_cut');

  const cfg = settings || createDefaultTransitionProfileSettings(governance);
  const warnings: string[] = [];
  const cuts: ResolvedCutTransition[] = [];

  const issues = inspectTransitionProfileIssues(cfg, registry);
  for (const iss of issues) {
    warnings.push(`${iss.message} Tự động chuyển điểm cắt liên quan về Hard Cut.`);
  }

  const baseDuration = Math.max(
    0.15,
    Math.min(2.5, cfg.durationSec || governance?.defaultDurationSec || 0.45)
  );
  const intensity = Math.max(0, Math.min(1, cfg.intensity ?? 0.7));
  const seedNum = hashString(seedKey);

  const makeHardCut = (
    cutIndex: number,
    fellBackFromId?: string,
    fallbackReason?: string
  ): ResolvedCutTransition => ({
    cutIndex,
    transitionId: 'hard_cut',
    clipTransitionType: 'hard_cut',
    ffmpegIdentifier: 'concat',
    durationSec: 0,
    intensity: 0,
    isHardCut: true,
    fellBackFromId,
    fallbackReason,
  });

  // Resolve allowed pool for random / weighted_random
  const normalizedAllowed = Array.from(
    new Set((cfg.allowedEffectIds || []).map((id) => normalizeTransitionId(id)))
  );
  const validRandomPool = normalizedAllowed.filter((id) => selectableIds.has(id));
  const effectiveRandomPool =
    validRandomPool.length > 0
      ? validRandomPool
      : selectableEffectsOnly.map((e) => e.id);

  // Weighted random cumulative CDF
  const weightEntries: Array<{ id: string; cumWeight: number }> = [];
  if (cfg.mode === 'weighted_random') {
    const rawKeys = Array.from(
      new Set([...Object.keys(cfg.weights || {}), ...normalizedAllowed])
    ).map((k) => normalizeTransitionId(k));

    let totalWeight = 0;
    const validWeighted: Array<{ id: string; weight: number }> = [];
    for (const key of rawKeys) {
      const w = Math.max(0, Number(cfg.weights?.[key]) || 0);
      if (w <= 0) continue;
      if (key !== 'hard_cut' && !selectableIds.has(key)) {
        // Blocked / unsupported weighted slot degrades safely to hard_cut weight
        const existingHard = validWeighted.find((x) => x.id === 'hard_cut');
        if (existingHard) existingHard.weight += w;
        else validWeighted.push({ id: 'hard_cut', weight: w });
      } else {
        const existing = validWeighted.find((x) => x.id === key);
        if (existing) existing.weight += w;
        else validWeighted.push({ id: key, weight: w });
      }
      totalWeight += w;
    }

    if (totalWeight > 0) {
      let acc = 0;
      for (const entry of validWeighted) {
        acc += entry.weight / totalWeight;
        weightEntries.push({ id: entry.id, cumWeight: acc });
      }
    }
  }

  for (let i = 1; i < sceneDurations.length; i++) {
    const prevDur = Math.max(0.1, sceneDurations[i - 1] || 0.5);
    const currDur = Math.max(0.1, sceneDurations[i] || 0.5);

    if (cfg.mode === 'none') {
      cuts.push(makeHardCut(i));
      continue;
    }

    // Frequency gate
    let applyByFrequency = true;
    if (cfg.frequency === 'every_2') {
      applyByFrequency = i % 2 === 1;
    } else if (cfg.frequency === 'every_3') {
      applyByFrequency = i % 3 === 1;
    } else if (cfg.frequency === 'random_prob') {
      const p = Math.max(0.05, Math.min(1, cfg.frequencyProbability ?? 0.7));
      applyByFrequency = seededFloat(seedNum, i * 17 + 3) <= p;
    }

    if (!applyByFrequency) {
      cuts.push(makeHardCut(i));
      continue;
    }

    let chosenId = 'hard_cut';
    if (cfg.mode === 'fixed') {
      chosenId = normalizeTransitionId(cfg.fixedEffectId || 'hard_cut');
    } else if (cfg.mode === 'random') {
      if (effectiveRandomPool.length === 0) {
        chosenId = 'hard_cut';
      } else {
        const pickIdx = Math.floor(
          seededFloat(seedNum, i * 31 + 7) * effectiveRandomPool.length
        );
        chosenId = effectiveRandomPool[pickIdx] || 'hard_cut';
      }
    } else if (cfg.mode === 'weighted_random') {
      if (weightEntries.length === 0) {
        chosenId = 'hard_cut';
      } else {
        const r = seededFloat(seedNum, i * 43 + 11);
        const found =
          weightEntries.find((e) => r <= e.cumWeight) ||
          weightEntries[weightEntries.length - 1];
        chosenId = found?.id || 'hard_cut';
      }
    }

    if (chosenId === 'hard_cut') {
      cuts.push(makeHardCut(i));
      continue;
    }

    const regItem = regMap.get(chosenId);
    if (!regItem || !isTransitionSelectableByUser(regItem)) {
      cuts.push(
        makeHardCut(
          i,
          chosenId,
          regItem
            ? `Hiệu ứng "${regItem.nameVi}" chưa khả dụng hoặc đã tắt.`
            : `Hiệu ứng "${chosenId}" không nằm trong danh sách cho phép.`
        )
      );
      continue;
    }

    const clampedDur = clampTransitionDurationForCut(baseDuration, prevDur, currDur);
    if (clampedDur < 0.12) {
      cuts.push(
        makeHardCut(
          i,
          chosenId,
          `Cảnh #${i} (${prevDur}s) hoặc #${i + 1} (${currDur}s) quá ngắn để chuyển cảnh mượt.`
        )
      );
      continue;
    }

    cuts.push({
      cutIndex: i,
      transitionId: regItem.id,
      clipTransitionType: regItem.clipTransitionType,
      ffmpegIdentifier: regItem.ffmpegIdentifier,
      durationSec: clampedDur,
      intensity,
      isHardCut: false,
    });
  }

  // Validate Ending Transition against Admin governance & FFmpeg compatibility
  let endingTransition = sanitizeEndingTransition(cfg.endingTransition);
  if (endingTransition !== 'none') {
    const endItem = regMap.get(endingTransition);
    if (!endItem || !isTransitionSelectableByUser(endItem)) {
      warnings.push(
        `Hiệu ứng kết thúc "${endingTransition}" hiện không khả dụng. Đã chuyển về kết thúc trực tiếp.`
      );
      endingTransition = 'none';
    }
  }

  const lastDur = sceneDurations[sceneDurations.length - 1] || 1;
  const endingDurationSec =
    endingTransition === 'none'
      ? 0
      : roundTime(
          Math.max(0.2, Math.min(cfg.endingDurationSec || 0.5, lastDur * 0.45))
        );

  return {
    cuts,
    endingTransition,
    endingDurationSec,
    warnings: Array.from(new Set(warnings)),
  };
}

/**
 * Safely validates a clip's transitionIn against the live registry before FFmpeg/WebCodecs export.
 * Prevents bypassing Admin permissions via custom transition identifiers.
 */
export function resolveClipTransitionSafely(
  clip: Pick<VideoClip, 'transitionIn' | 'transitionDuration'>,
  registry: TransitionRegistryItem[]
): {
  allowed: boolean;
  resolvedId: string;
  ffmpegIdentifier: string;
  durationSec: number;
  reason?: string;
} {
  const normId = normalizeTransitionId(clip.transitionIn);
  if (normId === 'hard_cut' || (clip.transitionDuration ?? 0) <= 0.05) {
    return {
      allowed: true,
      resolvedId: 'hard_cut',
      ffmpegIdentifier: 'concat',
      durationSec: 0,
    };
  }
  const item = registry.find((r) => r.id === normId);
  if (!item) {
    return {
      allowed: false,
      resolvedId: 'hard_cut',
      ffmpegIdentifier: 'concat',
      durationSec: 0,
      reason: `Hiệu ứng "${clip.transitionIn}" không nằm trong Transition Registry.`,
    };
  }
  if (item.ffmpegSupported !== 'supported') {
    return {
      allowed: false,
      resolvedId: 'hard_cut',
      ffmpegIdentifier: 'concat',
      durationSec: 0,
      reason: `Hiệu ứng "${item.nameVi}" chưa được xác nhận hỗ trợ trên FFmpeg.wasm.`,
    };
  }
  if (!item.adminEnabled) {
    return {
      allowed: false,
      resolvedId: 'hard_cut',
      ffmpegIdentifier: 'concat',
      durationSec: 0,
      reason: `Hiệu ứng "${item.nameVi}" đã bị Admin tắt.`,
    };
  }
  return {
    allowed: true,
    resolvedId: item.id,
    ffmpegIdentifier: item.ffmpegIdentifier,
    durationSec: clip.transitionDuration,
  };
}
