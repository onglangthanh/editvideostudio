import {
  deleteMetaValue,
  loadMetaValue,
  saveMetaValue,
} from '../project-manager/indexedDbStorage';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  repoSetTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import { DEFAULT_RHYTHM_PROFILES, type RhythmProfileItem } from '../types/template';
import { DEFAULT_EDITING_PROFILES } from './profileEngine';
import {
  editingProfilesToLegacyRhythmProfiles,
  migrateLegacyProfilesToEditingProfiles,
  type LegacyMasterProfileRecord,
} from './profileMigration';
import type {
  EditingProfile,
  MigratedBatchResourcePreset,
  ProfileMigrationReport,
} from './types';

const KEY_EDITING_PROFILES = 'editingProfiles_v2';
const KEY_LEGACY_MASTERS_V1 = 'masterProfiles_v1';
const KEY_LEGACY_MASTERS_BACKUP = 'masterProfilesBackup_v1';
const KEY_LEGACY_RHYTHM_BACKUP = 'profileLegacyBackup_v1';
const KEY_MIGRATION_REPORT = 'profileMigrationReport_v2';
const KEY_MIGRATED_RESOURCE_PRESETS = 'migratedBatchMixerPresets_v1';

// In-memory mirror when running outside browser IndexedDB (Node/tsx tests)
const memoryFallback = new Map<string, unknown>();
const listeners = new Set<() => void>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function readStore<T>(key: string): Promise<T | null> {
  if (!hasIndexedDb()) {
    return (memoryFallback.get(key) as T | undefined) ?? null;
  }
  try {
    return await loadMetaValue<T>(key);
  } catch {
    return (memoryFallback.get(key) as T | undefined) ?? null;
  }
}

async function writeStore<T>(key: string, value: T): Promise<void> {
  memoryFallback.set(key, value);
  if (!hasIndexedDb()) return;
  try {
    await saveMetaValue<T>(key, value);
  } catch {
    // keep memory fallback
  }
}

async function removeStore(key: string): Promise<void> {
  memoryFallback.delete(key);
  if (!hasIndexedDb()) return;
  try {
    await deleteMetaValue(key);
  } catch {
    // ignore
  }
}

export function clearMemoryProfileStoreForTests(): void {
  memoryFallback.clear();
}

export function subscribeEditingProfilesChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyEditingProfilesChange(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

/**
 * Loads refactored EditingProfile[] list, automatically migrating any old V1 MasterProfiles
 * or legacy RhythmProfileItems non-destructively with full backup preservation.
 */
export async function loadEditingProfilesWithMigration(
  explicitLegacyRhythms?: RhythmProfileItem[]
): Promise<{
  profiles: EditingProfile[];
  resourcePresets: MigratedBatchResourcePreset[];
  report: ProfileMigrationReport | null;
}> {
  const existing = await readStore<EditingProfile[]>(KEY_EDITING_PROFILES);
  const existingReport = await readStore<ProfileMigrationReport>(KEY_MIGRATION_REPORT);
  const existingPresets =
    (await readStore<MigratedBatchResourcePreset[]>(KEY_MIGRATED_RESOURCE_PRESETS)) ?? [];

  if (existing && existing.length > 0) {
    return {
      profiles: [...existing].sort((a, b) => a.sortOrder - b.sortOrder),
      resourcePresets: existingPresets,
      report: existingReport,
    };
  }

  // Gather old MasterProfile V1 + legacy RhythmProfileItem[]
  const legacyMasters = (await readStore<LegacyMasterProfileRecord[]>(KEY_LEGACY_MASTERS_V1)) ?? [];
  let legacyRhythms = explicitLegacyRhythms;
  if (!legacyRhythms || legacyRhythms.length === 0) {
    try {
      const access = await repoGetTitleTemplateAccessConfig();
      legacyRhythms =
        access.rhythmProfiles && access.rhythmProfiles.length > 0
          ? access.rhythmProfiles
          : DEFAULT_RHYTHM_PROFILES;
    } catch {
      legacyRhythms = DEFAULT_RHYTHM_PROFILES;
    }
  }

  // Backup raw legacy stores BEFORE transforming
  if (legacyMasters.length > 0) {
    const existingMasterBackup = await readStore<LegacyMasterProfileRecord[]>(
      KEY_LEGACY_MASTERS_BACKUP
    );
    if (!existingMasterBackup) {
      await writeStore(KEY_LEGACY_MASTERS_BACKUP, legacyMasters);
    }
  }
  if (legacyRhythms.length > 0) {
    const existingRhythmBackup = await readStore<RhythmProfileItem[]>(
      KEY_LEGACY_RHYTHM_BACKUP
    );
    if (!existingRhythmBackup) {
      await writeStore(KEY_LEGACY_RHYTHM_BACKUP, legacyRhythms);
    }
  }

  const migrated = migrateLegacyProfilesToEditingProfiles({
    legacyMasters,
    legacyRhythms,
    existingProfiles: [],
    existingResourcePresets: existingPresets,
  });

  const finalProfiles =
    migrated.profiles.length > 0
      ? migrated.profiles
      : DEFAULT_EDITING_PROFILES.map((p, idx) => ({ ...p, sortOrder: idx }));

  await writeStore(KEY_EDITING_PROFILES, finalProfiles);
  await writeStore(KEY_MIGRATION_REPORT, migrated.report);
  if (migrated.extractedResourcePresets.length > 0) {
    await writeStore(KEY_MIGRATED_RESOURCE_PRESETS, migrated.extractedResourcePresets);
  }

  return {
    profiles: finalProfiles,
    resourcePresets: migrated.extractedResourcePresets,
    report: migrated.report,
  };
}

export async function runIdempotentEditingProfileMigration(
  explicitLegacyRhythms?: RhythmProfileItem[],
  explicitLegacyMasters?: LegacyMasterProfileRecord[]
): Promise<{
  profiles: EditingProfile[];
  resourcePresets: MigratedBatchResourcePreset[];
  report: ProfileMigrationReport;
}> {
  const currentProfiles = (await readStore<EditingProfile[]>(KEY_EDITING_PROFILES)) ?? [];
  const currentPresets =
    (await readStore<MigratedBatchResourcePreset[]>(KEY_MIGRATED_RESOURCE_PRESETS)) ?? [];
  const legacyMasters =
    explicitLegacyMasters ??
    (await readStore<LegacyMasterProfileRecord[]>(KEY_LEGACY_MASTERS_V1)) ??
    [];
  const legacyRhythms = explicitLegacyRhythms ?? DEFAULT_RHYTHM_PROFILES;

  if (legacyMasters.length > 0) {
    const existingMasterBackup = await readStore<LegacyMasterProfileRecord[]>(
      KEY_LEGACY_MASTERS_BACKUP
    );
    if (!existingMasterBackup) {
      await writeStore(KEY_LEGACY_MASTERS_BACKUP, legacyMasters);
    }
  }
  if (legacyRhythms.length > 0) {
    const existingRhythmBackup = await readStore<RhythmProfileItem[]>(
      KEY_LEGACY_RHYTHM_BACKUP
    );
    if (!existingRhythmBackup) {
      await writeStore(KEY_LEGACY_RHYTHM_BACKUP, legacyRhythms);
    }
  }

  const res = migrateLegacyProfilesToEditingProfiles({
    legacyMasters,
    legacyRhythms,
    existingProfiles: currentProfiles,
    existingResourcePresets: currentPresets,
  });

  await writeStore(KEY_EDITING_PROFILES, res.profiles);
  await writeStore(KEY_MIGRATION_REPORT, res.report);
  if (res.extractedResourcePresets.length > 0) {
    await writeStore(KEY_MIGRATED_RESOURCE_PRESETS, res.extractedResourcePresets);
  }
  notifyEditingProfilesChange();

  return {
    profiles: res.profiles,
    resourcePresets: res.extractedResourcePresets,
    report: res.report,
  };
}

export async function saveEditingProfiles(
  profiles: EditingProfile[],
  options?: { syncLegacyToAdmin?: boolean }
): Promise<EditingProfile[]> {
  const normalized = profiles.map((p, idx) => ({
    ...p,
    sortOrder: idx,
    updatedAt: p.updatedAt || Date.now(),
  }));
  await writeStore(KEY_EDITING_PROFILES, normalized);

  if (options?.syncLegacyToAdmin !== false && getStudioSessionInfo().isAdmin) {
    try {
      await repoSetTitleTemplateAccessConfig({
        rhythmProfiles: editingProfilesToLegacyRhythmProfiles(normalized),
      });
    } catch {
      // Non-blocking fallback
    }
  }
  notifyEditingProfilesChange();
  return normalized;
}

export async function listMigratedBatchResourcePresets(): Promise<
  MigratedBatchResourcePreset[]
> {
  return (await readStore<MigratedBatchResourcePreset[]>(KEY_MIGRATED_RESOURCE_PRESETS)) ?? [];
}

export async function loadHasProfileMigrationBackup(): Promise<boolean> {
  const [mBackup, rBackup] = await Promise.all([
    readStore<LegacyMasterProfileRecord[]>(KEY_LEGACY_MASTERS_BACKUP),
    readStore<RhythmProfileItem[]>(KEY_LEGACY_RHYTHM_BACKUP),
  ]);
  return Boolean((mBackup && mBackup.length > 0) || (rBackup && rBackup.length > 0));
}

export async function loadProfileMigrationReport(): Promise<ProfileMigrationReport | null> {
  return readStore<ProfileMigrationReport>(KEY_MIGRATION_REPORT);
}

/**
 * Restores pre-migration backup cleanly if user wishes to re-run migration from scratch.
 */
export async function rollbackProfileMigration(): Promise<{
  restoredLegacy: RhythmProfileItem[];
  profiles: EditingProfile[];
  resourcePresets: MigratedBatchResourcePreset[];
}> {
  const rBackup =
    (await readStore<RhythmProfileItem[]>(KEY_LEGACY_RHYTHM_BACKUP)) ??
    DEFAULT_RHYTHM_PROFILES;
  const mBackup =
    (await readStore<LegacyMasterProfileRecord[]>(KEY_LEGACY_MASTERS_BACKUP)) ?? [];

  await removeStore(KEY_EDITING_PROFILES);
  await removeStore(KEY_MIGRATION_REPORT);

  if (getStudioSessionInfo().isAdmin) {
    try {
      await repoSetTitleTemplateAccessConfig({ rhythmProfiles: rBackup });
    } catch {
      // ignore
    }
  }

  const res = migrateLegacyProfilesToEditingProfiles({
    legacyMasters: mBackup,
    legacyRhythms: rBackup,
    existingProfiles: [],
    existingResourcePresets: [],
  });

  const finalProfiles =
    res.profiles.length > 0
      ? res.profiles
      : DEFAULT_EDITING_PROFILES.map((p, idx) => ({ ...p, sortOrder: idx }));

  await writeStore(KEY_EDITING_PROFILES, finalProfiles);
  await writeStore(KEY_MIGRATION_REPORT, res.report);
  if (res.extractedResourcePresets.length > 0) {
    await writeStore(KEY_MIGRATED_RESOURCE_PRESETS, res.extractedResourcePresets);
  }
  notifyEditingProfilesChange();

  return {
    restoredLegacy: rBackup,
    profiles: finalProfiles,
    resourcePresets: res.extractedResourcePresets,
  };
}
