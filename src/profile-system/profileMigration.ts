import { parseRhythmDurationSequence } from '../music-sync/syncPlanner';
import type { AspectRatio } from '../types/studio';
import type { RhythmProfileItem } from '../types/template';
import { roundTime } from '../utils/timecode';
import { createDefaultAspectRatioMap, createDefaultEditingProfile } from './profileEngine';
import type {
  EditingProfile,
  MigratedBatchResourcePreset,
  ProfileAspectRatioMap,
  ProfileCutPattern,
  ProfileMigrationRecord,
  ProfileMigrationReport,
} from './types';

export const PROFILE_SCHEMA_VERSION = 2;

/**
 * Minimal structural typing of legacy MasterProfile V1 records read from storage
 * during idempotent migration / rollback. Not exported as a runtime studio model.
 */
export interface LegacyMasterProfileRecord {
  id: string;
  name: string;
  description?: string;
  active?: boolean;
  legacyRhythmProfileId?: string;
  legacyRawExtension?: Record<string, unknown>;
  createdAt?: number;
  updatedAt?: number;
  groups?: {
    cutRhythm?: {
      cutMode?: string;
      pattern?: string;
      targetDurationSec?: number;
      minCutSec?: number;
      maxCutSec?: number;
      randomCutDistribution?: string;
      noRepeatFootage?: boolean;
      muteOriginalAudio?: boolean;
    };
    intro?: {
      enabled?: boolean;
      choiceId?: string;
      sourceScope?: string;
      driveFolderId?: string;
      driveFolderName?: string;
    };
    outro?: {
      enabled?: boolean;
      choiceId?: string;
      sourceScope?: string;
      driveFolderId?: string;
      driveFolderName?: string;
    };
    audio?: {
      enabled?: boolean;
      choiceId?: string;
      sourceScope?: string;
      volume?: number;
      autoSmartTrim?: boolean;
    };
    colorLut?: {
      enabled?: boolean;
      choiceId?: string;
      intensity?: number;
      applyScope?: string;
    };
    title?: {
      enabled?: boolean;
      templateId?: string;
      line1?: string;
      line2?: string;
    };
    movOverlay?: {
      enabled?: boolean;
      driveFolderId?: string;
      driveFolderName?: string;
      randomPoolChoiceIds?: string[];
      items?: Array<{ choiceId?: string; enabled?: boolean }>;
    };
    outputSettings?: {
      aspectRatio?: AspectRatio;
    };
  };
  variants?: Array<{
    id?: string;
    aspectRatio?: AspectRatio;
    enabled?: boolean;
  }>;
}

export function inferCutPatternFromDurations(
  durations: number[],
  randomDistHint?: string
): ProfileCutPattern {
  if (randomDistHint === 'front_fast') return 'fast_to_slow';
  if (randomDistHint === 'build_up') return 'slow_to_fast';
  if (randomDistHint === 'pulse_wave') return 'slow_fast_slow';

  if (durations.length < 3) return 'steady_rhythm';
  const minVal = Math.min(...durations);
  const maxVal = Math.max(...durations);
  if (maxVal - minVal <= 0.35) return 'steady_rhythm';

  const mid = Math.floor(durations.length / 2);
  const firstHalfAvg =
    durations.slice(0, mid).reduce((a, b) => a + b, 0) / Math.max(1, mid);
  const secondHalfAvg =
    durations.slice(mid).reduce((a, b) => a + b, 0) /
    Math.max(1, durations.length - mid);

  if (firstHalfAvg - secondHalfAvg >= 0.35) return 'slow_to_fast';
  if (secondHalfAvg - firstHalfAvg >= 0.35) return 'fast_to_slow';

  if (durations.length >= 4) {
    const q1 = durations[0];
    const qLast = durations[durations.length - 1];
    const center = durations[Math.floor(durations.length / 2)];
    if (center < q1 - 0.25 && center < qLast - 0.25) {
      return 'slow_fast_slow';
    }
  }
  return 'random';
}

function extractUnknownLegacyFields(
  item: RhythmProfileItem
): Record<string, unknown> | undefined {
  const known = new Set([
    'id',
    'name',
    'pattern',
    'totalDuration',
    'description',
    'transitionSettings',
    'createdAt',
    'updatedAt',
  ]);
  const extras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item as unknown as Record<string, unknown>)) {
    if (!known.has(k) && v !== undefined) {
      extras[k] = v;
    }
  }
  return Object.keys(extras).length > 0 ? extras : undefined;
}

function extractResourcePresetFromLegacyMaster(
  legacy: LegacyMasterProfileRecord,
  migratedAt: number
): MigratedBatchResourcePreset | null {
  const g = legacy.groups;
  if (!g) return null;

  const hasIntro = Boolean(g.intro?.enabled);
  const hasOutro = Boolean(g.outro?.enabled);
  const hasAudio = Boolean(g.audio?.enabled);
  const hasLut = Boolean(g.colorLut?.enabled);
  const hasTitle = Boolean(g.title?.enabled);
  const hasOverlay = Boolean(
    g.movOverlay?.enabled &&
      ((g.movOverlay.items && g.movOverlay.items.some((it) => it.enabled && it.choiceId)) ||
        (g.movOverlay.randomPoolChoiceIds && g.movOverlay.randomPoolChoiceIds.length > 0))
  );

  if (!hasIntro && !hasOutro && !hasAudio && !hasLut && !hasTitle && !hasOverlay) {
    return null;
  }

  const overlayChoiceIds = [
    ...(g.movOverlay?.items || [])
      .filter((it) => it.enabled && it.choiceId)
      .map((it) => it.choiceId as string),
    ...(g.movOverlay?.randomPoolChoiceIds || []),
  ].filter((id, idx, arr) => Boolean(id) && arr.indexOf(id) === idx);

  return {
    id: `res_preset_${legacy.id}`,
    name: `${legacy.name} (Tài nguyên cũ)`,
    sourceMasterProfileId: legacy.id,
    migratedAt,
    intro: g.intro
      ? {
          enabled: Boolean(g.intro.enabled),
          choiceId: g.intro.choiceId,
          sourceScope: g.intro.sourceScope,
          driveFolderId: g.intro.driveFolderId,
          driveFolderName: g.intro.driveFolderName,
        }
      : undefined,
    outro: g.outro
      ? {
          enabled: Boolean(g.outro.enabled),
          choiceId: g.outro.choiceId,
          sourceScope: g.outro.sourceScope,
          driveFolderId: g.outro.driveFolderId,
          driveFolderName: g.outro.driveFolderName,
        }
      : undefined,
    audio: g.audio
      ? {
          enabled: Boolean(g.audio.enabled),
          choiceId: g.audio.choiceId,
          sourceScope: g.audio.sourceScope,
          volume: g.audio.volume,
          autoSmartTrim: g.audio.autoSmartTrim,
        }
      : undefined,
    colorLut: g.colorLut
      ? {
          enabled: Boolean(g.colorLut.enabled),
          choiceId: g.colorLut.choiceId,
          intensity: g.colorLut.intensity,
          applyScope: g.colorLut.applyScope,
        }
      : undefined,
    title: g.title
      ? {
          enabled: Boolean(g.title.enabled),
          templateId: g.title.templateId,
          line1: g.title.line1,
          line2: g.title.line2,
        }
      : undefined,
    overlay: g.movOverlay
      ? {
          enabled: Boolean(g.movOverlay.enabled),
          choiceIds: overlayChoiceIds,
          driveFolderId: g.movOverlay.driveFolderId,
          driveFolderName: g.movOverlay.driveFolderName,
        }
      : undefined,
  };
}

/**
 * Idempotent migration from BOTH legacy MasterProfile V1 records and legacy RhythmProfileItem[]
 * into clean 6-group EditingProfile[] rulebooks, while extracting any presentation/render
 * resources into MigratedBatchResourcePreset[] so zero configuration is lost.
 */
export function migrateLegacyProfilesToEditingProfiles(params: {
  legacyMasters?: LegacyMasterProfileRecord[];
  legacyRhythms?: RhythmProfileItem[];
  existingProfiles?: EditingProfile[];
  existingResourcePresets?: MigratedBatchResourcePreset[];
}): {
  profiles: EditingProfile[];
  extractedResourcePresets: MigratedBatchResourcePreset[];
  report: ProfileMigrationReport;
} {
  const {
    legacyMasters = [],
    legacyRhythms = [],
    existingProfiles = [],
    existingResourcePresets = [],
  } = params;

  const now = Date.now();
  const nextProfiles: EditingProfile[] = existingProfiles.map((p) => ({
    ...p,
    duration: { ...p.duration },
    cutRhythm: { ...p.cutRhythm },
    footageSelection: {
      ...p.footageSelection,
      groups: {
        brand: { ...p.footageSelection.groups.brand },
        product: { ...p.footageSelection.groups.product },
        production: { ...p.footageSelection.groups.production },
        broll: { ...p.footageSelection.groups.broll },
      },
    },
    sceneSequence: { ...p.sceneSequence },
    aspectRatios: { ...p.aspectRatios },
    duplicateControl: { ...p.duplicateControl },
  }));

  const presetMap = new Map<string, MigratedBatchResourcePreset>(
    existingResourcePresets.map((rp) => [rp.id, rp])
  );

  const byLegacyMasterId = new Set(
    nextProfiles.map((p) => p.legacyMasterProfileId).filter(Boolean) as string[]
  );
  const byLegacyRhythmId = new Set(
    nextProfiles.map((p) => p.legacyRhythmProfileId).filter(Boolean) as string[]
  );
  const byProfileId = new Set(nextProfiles.map((p) => p.id));

  const records: ProfileMigrationRecord[] = [];
  let migratedCount = 0;
  let skippedCount = 0;
  let errorCount = 0;
  let extractedResourcePresetsCount = 0;

  // 1. Migrate legacy MasterProfile V1 records (stripping LUT/Music/Intro/Outro/Overlay/Render)
  for (let i = 0; i < legacyMasters.length; i++) {
    const legacy = legacyMasters[i];
    try {
      if (!legacy || !legacy.id) {
        errorCount += 1;
        records.push({
          legacyId: legacy?.id || 'unknown',
          legacyName: legacy?.name || 'Không tên',
          legacyKind: 'master_profile_v1',
          editingProfileId: '',
          status: 'error',
          message: 'Thiếu ID Master Profile cũ.',
        });
        continue;
      }

      const targetId = `prof_m_${legacy.id}`;
      const alreadyMigrated =
        byLegacyMasterId.has(legacy.id) ||
        byProfileId.has(targetId) ||
        (legacy.legacyRhythmProfileId && byLegacyRhythmId.has(legacy.legacyRhythmProfileId));

      if (alreadyMigrated) {
        skippedCount += 1;
        records.push({
          legacyId: legacy.id,
          legacyName: legacy.name,
          legacyKind: 'master_profile_v1',
          editingProfileId: targetId,
          status: 'already_migrated',
        });
        continue;
      }

      const cut = legacy.groups?.cutRhythm;
      const parsed = cut?.pattern
        ? parseRhythmDurationSequence(cut.pattern, cut.targetDurationSec)
        : null;
      const durations =
        parsed?.valid && parsed.effectiveDurations.length > 0
          ? parsed.effectiveDurations
          : [1.5, 1.5, 2, 2];

      const minCut = roundTime(
        Math.max(0.3, cut?.minCutSec ?? Math.min(...durations))
      );
      const maxCut = roundTime(
        Math.max(minCut, cut?.maxCutSec ?? Math.max(...durations))
      );
      const totalDur = roundTime(
        Math.max(2, cut?.targetDurationSec ?? parsed?.effectiveTotal ?? 30)
      );
      const pattern = inferCutPatternFromDurations(
        durations,
        cut?.randomCutDistribution
      );

      // Extract aspect ratios from legacy enabled variants, falling back cleanly to 9:16 default
      const ratios: ProfileAspectRatioMap = createDefaultAspectRatioMap();
      const enabledVariants = (legacy.variants || []).filter((v) => v.enabled !== false);
      if (enabledVariants.length > 0) {
        ratios['9:16'] = enabledVariants.some((v) => v.aspectRatio === '9:16');
        ratios['16:9'] = enabledVariants.some((v) => v.aspectRatio === '16:9');
        ratios['4:5'] = enabledVariants.some((v) => v.aspectRatio === '4:5');
        if (enabledVariants.some((v) => v.aspectRatio === '1:1')) {
          ratios['1:1'] = true;
        }
        if (!ratios['9:16'] && !ratios['16:9'] && !ratios['4:5'] && !ratios['1:1']) {
          ratios['9:16'] = true;
        }
      } else if (legacy.groups?.outputSettings?.aspectRatio) {
        const ar = legacy.groups.outputSettings.aspectRatio;
        ratios['9:16'] = ar === '9:16';
        ratios['16:9'] = ar === '16:9';
        ratios['4:5'] = ar === '4:5';
        if (ar === '1:1') ratios['1:1'] = true;
      }

      const extractedPreset = extractResourcePresetFromLegacyMaster(legacy, now);
      if (extractedPreset) {
        presetMap.set(extractedPreset.id, extractedPreset);
        extractedResourcePresetsCount += 1;
      }

      const created = createDefaultEditingProfile({
        id: targetId,
        name: legacy.name || 'Profile Đã Chuyển Đổi',
        description: legacy.description,
        active: legacy.active ?? true,
        sortOrder: nextProfiles.length,
        createdAt: legacy.createdAt ?? now,
        updatedAt: legacy.updatedAt ?? now,
        duration: {
          mode: 'fixed',
          fixedSec: totalDur,
          minSec: Math.max(2, roundTime(totalDur - 5)),
          maxSec: roundTime(totalDur + 5),
        },
        cutRhythm: {
          minCutSec: minCut,
          maxCutSec: maxCut,
          pattern,
          muteOriginalAudio: cut?.muteOriginalAudio ?? true,
          legacyPatternHint: cut?.pattern,
        },
        aspectRatios: ratios,
        duplicateControl: {
          avoidConsecutiveClip: true,
          avoidReuseWithinVideo: cut?.noRepeatFootage ?? true,
          allowControlledLoopOnShortage: true,
          avoidSameSequenceAcrossBatch: cut?.noRepeatFootage ?? true,
          preferUnusedFootageFirst: true,
        },
        legacyMasterProfileId: legacy.id,
        legacyRhythmProfileId: legacy.legacyRhythmProfileId,
        legacyRawExtension: legacy.legacyRawExtension,
      });

      nextProfiles.push(created);
      byLegacyMasterId.add(legacy.id);
      if (legacy.legacyRhythmProfileId) {
        byLegacyRhythmId.add(legacy.legacyRhythmProfileId);
      }
      byProfileId.add(created.id);
      migratedCount += 1;

      records.push({
        legacyId: legacy.id,
        legacyName: legacy.name,
        legacyKind: 'master_profile_v1',
        editingProfileId: created.id,
        extractedResourcePresetId: extractedPreset?.id,
        status: 'migrated',
      });
    } catch (err) {
      errorCount += 1;
      records.push({
        legacyId: legacy?.id || 'unknown',
        legacyName: legacy?.name || 'Không tên',
        legacyKind: 'master_profile_v1',
        editingProfileId: '',
        status: 'error',
        message: err instanceof Error ? err.message : 'Lỗi chuyển đổi Master Profile.',
      });
    }
  }

  // 2. Migrate legacy RhythmProfileItem[] records not yet converted
  for (const legacy of legacyRhythms) {
    try {
      if (!legacy || !legacy.id || !legacy.pattern) {
        errorCount += 1;
        records.push({
          legacyId: legacy?.id || 'unknown',
          legacyName: legacy?.name || 'Không tên',
          legacyKind: 'rhythm_profile',
          editingProfileId: '',
          status: 'error',
          message: 'Thiếu ID hoặc chuỗi nhịp pattern.',
        });
        continue;
      }

      const targetId = `prof_r_${legacy.id}`;
      if (byLegacyRhythmId.has(legacy.id) || byProfileId.has(targetId)) {
        skippedCount += 1;
        records.push({
          legacyId: legacy.id,
          legacyName: legacy.name,
          legacyKind: 'rhythm_profile',
          editingProfileId: targetId,
          status: 'already_migrated',
        });
        continue;
      }

      const parsed = parseRhythmDurationSequence(legacy.pattern, legacy.totalDuration);
      const durations =
        parsed.valid && parsed.effectiveDurations.length > 0
          ? parsed.effectiveDurations
          : [1.5, 2, 2.5];
      const totalDur = roundTime(
        Math.max(2, parsed.effectiveTotal || legacy.totalDuration || 25)
      );
      const minCut = roundTime(Math.max(0.3, Math.min(...durations)));
      const maxCut = roundTime(Math.max(minCut, Math.max(...durations)));

      const created = createDefaultEditingProfile({
        id: targetId,
        name: legacy.name,
        description: legacy.description,
        active: true,
        sortOrder: nextProfiles.length,
        createdAt: legacy.createdAt ?? now,
        updatedAt: legacy.updatedAt ?? now,
        duration: {
          mode: 'fixed',
          fixedSec: totalDur,
          minSec: Math.max(2, roundTime(totalDur - 5)),
          maxSec: roundTime(totalDur + 5),
        },
        cutRhythm: {
          minCutSec: minCut,
          maxCutSec: maxCut,
          pattern: inferCutPatternFromDurations(durations),
          muteOriginalAudio: true,
          legacyPatternHint: legacy.pattern,
        },
        aspectRatios: createDefaultAspectRatioMap(),
        legacyRhythmProfileId: legacy.id,
        legacyRawExtension: extractUnknownLegacyFields(legacy),
      });

      nextProfiles.push(created);
      byLegacyRhythmId.add(legacy.id);
      byProfileId.add(created.id);
      migratedCount += 1;

      records.push({
        legacyId: legacy.id,
        legacyName: legacy.name,
        legacyKind: 'rhythm_profile',
        editingProfileId: created.id,
        status: 'migrated',
      });
    } catch (err) {
      errorCount += 1;
      records.push({
        legacyId: legacy?.id || 'unknown',
        legacyName: legacy?.name || 'Không tên',
        legacyKind: 'rhythm_profile',
        editingProfileId: '',
        status: 'error',
        message: err instanceof Error ? err.message : 'Lỗi chuyển đổi Profile nhịp.',
      });
    }
  }

  return {
    profiles: nextProfiles.sort((a, b) => a.sortOrder - b.sortOrder),
    extractedResourcePresets: Array.from(presetMap.values()),
    report: {
      schemaVersion: PROFILE_SCHEMA_VERSION,
      migratedAt: now,
      totalLegacyFound: legacyMasters.length + legacyRhythms.length,
      migratedCount,
      skippedCount,
      errorCount,
      extractedResourcePresetsCount,
      records,
    },
  };
}

/**
 * Lightweight backwards-compatible projection to RhythmProfileItem[] so Admin
 * config fields and legacy Auto Beat pattern lookups never crash.
 */
export function editingProfilesToLegacyRhythmProfiles(
  profiles: EditingProfile[]
): RhythmProfileItem[] {
  return profiles.map((p) => {
    const dur =
      p.duration.mode === 'fixed'
        ? p.duration.fixedSec
        : roundTime((p.duration.minSec + p.duration.maxSec) / 2);
    const avgCut = roundTime(
      Math.max(0.35, (p.cutRhythm.minCutSec + p.cutRhythm.maxCutSec) / 2)
    );
    const count = Math.max(2, Math.min(24, Math.round(dur / avgCut)));
    const fallbackPattern = Array.from({ length: count }, () => avgCut).join('-');
    return {
      id: p.legacyRhythmProfileId || p.id,
      name: p.name,
      pattern: p.cutRhythm.legacyPatternHint || fallbackPattern,
      totalDuration: dur,
      description: p.description,
      createdAt: p.createdAt,
      updatedAt: p.updatedAt,
      ...(p.legacyRawExtension || {}),
    };
  });
}
