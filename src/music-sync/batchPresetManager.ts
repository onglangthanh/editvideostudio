import { AspectRatio } from '../types/studio';
import {
  BatchPresetAssetHint,
  BatchPresetTemplate,
  BrandAssetItem,
  CubeLutAsset,
  RhythmProfileItem,
  TitleDesignTemplate,
} from '../types/template';
import { generateId } from '../utils/timecode';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  BatchRhythmConfig,
  BatchSlotSourceScope,
  buildBatchLutPoolOptions,
  buildBatchMusicPoolOptions,
  buildBatchOverlayPoolOptions,
  buildIntroOutroPoolOptions,
  createDefaultBatchRhythmConfig,
} from './batchRhythmEngine';
import { SharedIntroOutroConfig, IntroOutroPreset } from '../types/template';
import { MediaAsset } from '../types/studio';

export const BATCH_PRESET_SCHEMA = 'thien-linh-batch-rhythm-preset' as const;
export const BATCH_PRESET_FILE_SUFFIX = '.rhythm-preset.json';

function normalizeMatchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .replace(/\s*\((drive|kho brand|preset)\)\s*$/i, '')
    .trim()
    .toLowerCase();
}

export function extractDriveIdFromChoiceId(choiceId?: string): string | undefined {
  if (!choiceId) return undefined;
  const prefixes = [
    'asset:drv_asset_',
    'brand:drv_asset_',
    'brand_ov:drv_asset_',
    'custom:drv_lut_',
    'drive_ov:',
    'drive:',
    'drv_lut_',
  ];
  for (const p of prefixes) {
    if (choiceId.startsWith(p)) {
      const rest = choiceId.slice(p.length).trim();
      return rest || undefined;
    }
  }
  return undefined;
}

export function slugifyPresetFilename(name: string): string {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return (base || 'bo_mau_nhip_dung') + BATCH_PRESET_FILE_SUFFIX;
}

function buildIntroOutroHint(
  opt: BatchIntroOutroOption | undefined,
  choiceId: string,
  sourceScope: BatchSlotSourceScope
): BatchPresetAssetHint | undefined {
  if (!choiceId) return undefined;
  return {
    choiceId,
    label: opt?.label || choiceId,
    fileName: opt?.brandAsset?.name || opt?.mediaAsset?.name || opt?.preset?.name || opt?.label,
    driveFileId: extractDriveIdFromChoiceId(choiceId),
    sourceScope,
    mediaType:
      opt?.sourceType === 'shared_default'
        ? 'shared_default'
        : opt?.sourceType === 'preset'
          ? 'preset'
          : (opt?.brandAsset?.mediaType === 'image' || opt?.mediaAsset?.type === 'image')
            ? 'image'
            : 'video',
  };
}

export interface BuildBatchPresetParams {
  id?: string;
  name: string;
  description?: string;
  source?: 'local' | 'drive' | 'imported';
  config: BatchRhythmConfig;
  mergedRhythmProfiles: RhythmProfileItem[];
  titleTemplates: TitleDesignTemplate[];
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
}

export function buildBatchPresetFromState(
  params: BuildBatchPresetParams
): BatchPresetTemplate {
  const {
    id,
    name,
    description,
    source = 'local',
    config,
    mergedRhythmProfiles,
    titleTemplates,
    introPool,
    outroPool,
    musicPool,
    overlayPool,
    lutPool,
  } = params;

  const now = Date.now();
  const { selectedSourceIds: _omitSources, ...portableConfig } = config;
  void _omitSources;

  const customIds = new Set((config.customRhythmProfiles ?? []).map((p) => p.id));
  const selectedIds = new Set(config.selectedProfileIds);
  const capturedProfiles = mergedRhythmProfiles.filter((p) =>
    config.profileMode === 'manual'
      ? selectedIds.has(p.id) || customIds.has(p.id)
      : true
  );

  const primaryTitleTpl = titleTemplates.find((t) => t.id === config.titleTemplateId);
  const extraTitleIds = new Set<string>(config.titleRandomTemplateIds || []);
  Object.values(config.titleOverridesByIndex || {}).forEach((ov) => {
    if (ov?.enabled && ov.templateId) extraTitleIds.add(ov.templateId);
  });
  if (primaryTitleTpl) extraTitleIds.delete(primaryTitleTpl.id);

  const extraTitleSnapshots = titleTemplates.filter((t) => extraTitleIds.has(t.id));

  const introOpt = introPool.find((o) => o.choiceId === config.introChoiceId);
  const outroOpt = outroPool.find((o) => o.choiceId === config.outroChoiceId);
  const musicOpt = musicPool.find((o) => o.choiceId === config.musicChoiceId);
  const overlayOpt = overlayPool.find((o) => o.choiceId === config.overlayChoiceId);
  const lutOpt = lutPool.find((o) => o.choiceId === config.lutChoiceId);

  return {
    id: id || generateId('batch_preset'),
    schema: BATCH_PRESET_SCHEMA,
    version: 1,
    name: name.trim() || 'Bộ mẫu nhịp dựng',
    description: description?.trim() || undefined,
    source,
    createdAt: now,
    updatedAt: now,
    rhythmProfiles: capturedProfiles.map((p) => ({ ...p })),
    titleTemplateSnapshot: primaryTitleTpl
      ? structuredClone(primaryTitleTpl)
      : undefined,
    extraTitleTemplateSnapshots:
      extraTitleSnapshots.length > 0
        ? extraTitleSnapshots.map((t) => structuredClone(t))
        : undefined,
    config: structuredClone(portableConfig),
    assetHints: {
      intro:
        config.introMode !== 'none'
          ? buildIntroOutroHint(introOpt, config.introChoiceId, config.introSourceScope)
          : undefined,
      outro:
        config.outroMode !== 'none'
          ? buildIntroOutroHint(outroOpt, config.outroChoiceId, config.outroSourceScope)
          : undefined,
      music:
        config.musicMode !== 'none' && config.musicChoiceId
          ? {
              choiceId: config.musicChoiceId,
              label: musicOpt?.label || config.musicChoiceId,
              fileName: musicOpt?.mediaAsset?.name || musicOpt?.label,
              driveFileId: extractDriveIdFromChoiceId(config.musicChoiceId),
              sourceScope: config.musicSourceScope,
              mediaType: 'audio',
            }
          : undefined,
      overlay:
        config.overlayEnabled && config.overlayChoiceId
          ? {
              choiceId: config.overlayChoiceId,
              label: overlayOpt?.label || config.overlayChoiceId,
              fileName: overlayOpt?.mediaAsset?.name || overlayOpt?.label,
              driveFileId: extractDriveIdFromChoiceId(config.overlayChoiceId),
              sourceScope: config.overlaySourceScope,
              mediaType: overlayOpt?.isVideo ? 'video' : 'image',
            }
          : undefined,
      lut:
        config.lutEnabled && config.lutChoiceId
          ? {
              choiceId: config.lutChoiceId,
              label: lutOpt?.label || config.lutChoiceId,
              fileName: lutOpt?.lut?.name || lutOpt?.lut?.title || lutOpt?.label,
              driveFileId: extractDriveIdFromChoiceId(config.lutChoiceId),
              sourceScope: config.lutSourceScope,
              mediaType: 'lut',
            }
          : undefined,
      titleTemplateName: primaryTitleTpl?.name,
    },
  };
}

export function serializeBatchPresetToJson(preset: BatchPresetTemplate): string {
  return JSON.stringify(preset, null, 2);
}

export function downloadBatchPresetJsonFile(preset: BatchPresetTemplate): void {
  const json = serializeBatchPresetToJson(preset);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = slugifyPresetFilename(preset.name);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

export type ParseBatchPresetResult =
  | { valid: true; preset: BatchPresetTemplate }
  | { valid: false; error: string };

export function parseBatchPresetJsonText(
  jsonText: string,
  options?: {
    fallbackName?: string;
    fixedId?: string;
    source?: 'local' | 'drive' | 'imported';
    driveFileId?: string;
    driveModifiedTime?: string;
  }
): ParseBatchPresetResult {
  let raw: unknown;
  try {
    raw = JSON.parse(jsonText);
  } catch {
    return {
      valid: false,
      error: 'Tệp không phải JSON hợp lệ.',
    };
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      valid: false,
      error: 'Cấu trúc tệp bộ mẫu không hợp lệ.',
    };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.schema !== BATCH_PRESET_SCHEMA) {
    return {
      valid: false,
      error: 'Tệp JSON này không phải Bộ mẫu tinh chỉnh (thien-linh-batch-rhythm-preset).',
    };
  }

  const rawCfg =
    obj.config && typeof obj.config === 'object'
      ? (obj.config as Record<string, unknown>)
      : null;
  if (!rawCfg) {
    return {
      valid: false,
      error: 'Tệp bộ mẫu thiếu mục cấu hình (config).',
    };
  }

  const aspect: AspectRatio =
    rawCfg.aspectRatio === '16:9' ||
    rawCfg.aspectRatio === '9:16' ||
    rawCfg.aspectRatio === '4:5' ||
    rawCfg.aspectRatio === '1:1'
      ? rawCfg.aspectRatio
      : '9:16';

  const baseDefaults = createDefaultBatchRhythmConfig(aspect, [], '', '');
  const { selectedSourceIds: _omitDefaultSources, ...defaultPortable } = baseDefaults;
  void _omitDefaultSources;

  const { selectedSourceIds: _omitIncomingSources, ...incomingPortable } =
    rawCfg as Partial<BatchRhythmConfig>;
  void _omitIncomingSources;

  const rawProfiles = Array.isArray(obj.rhythmProfiles)
    ? (obj.rhythmProfiles as RhythmProfileItem[]).filter(
        (p) =>
          p &&
          typeof p === 'object' &&
          typeof p.id === 'string' &&
          typeof p.pattern === 'string' &&
          Number.isFinite(Number(p.totalDuration))
      )
    : [];

  const fallbackTitleFromFile = (options?.fallbackName || '')
    .replace(/\.rhythm-preset\.json$/i, '')
    .replace(/\.json$/i, '')
    .trim();

  const now = Date.now();
  const normalized: BatchPresetTemplate = {
    id:
      options?.fixedId ||
      (typeof obj.id === 'string' && obj.id.trim()
        ? obj.id.trim()
        : generateId('batch_preset')),
    schema: BATCH_PRESET_SCHEMA,
    version: 1,
    name:
      (typeof obj.name === 'string' && obj.name.trim()) ||
      fallbackTitleFromFile ||
      'Bộ mẫu tinh chỉnh',
    description:
      typeof obj.description === 'string' && obj.description.trim()
        ? obj.description.trim()
        : undefined,
    source:
      options?.source ||
      (obj.source === 'drive' || obj.source === 'imported' ? obj.source : 'local'),
    driveFileId:
      options?.driveFileId ||
      (typeof obj.driveFileId === 'string' ? obj.driveFileId : undefined),
    driveModifiedTime:
      options?.driveModifiedTime ||
      (typeof obj.driveModifiedTime === 'string' ? obj.driveModifiedTime : undefined),
    createdAt: Number.isFinite(Number(obj.createdAt)) ? Number(obj.createdAt) : now,
    updatedAt: Number.isFinite(Number(obj.updatedAt)) ? Number(obj.updatedAt) : now,
    rhythmProfiles: rawProfiles.map((p) => ({
      ...p,
      totalDuration: Number(p.totalDuration),
    })),
    titleTemplateSnapshot:
      obj.titleTemplateSnapshot && typeof obj.titleTemplateSnapshot === 'object'
        ? (obj.titleTemplateSnapshot as TitleDesignTemplate)
        : undefined,
    extraTitleTemplateSnapshots: Array.isArray(obj.extraTitleTemplateSnapshots)
      ? (obj.extraTitleTemplateSnapshots as TitleDesignTemplate[])
      : undefined,
    config: {
      ...defaultPortable,
      ...incomingPortable,
      lutAdjustments: {
        ...defaultPortable.lutAdjustments,
        ...(incomingPortable.lutAdjustments || {}),
      },
      titleContentBank:
        Array.isArray(incomingPortable.titleContentBank) &&
        incomingPortable.titleContentBank.length > 0
          ? incomingPortable.titleContentBank
          : defaultPortable.titleContentBank,
    },
    assetHints:
      obj.assetHints && typeof obj.assetHints === 'object'
        ? (obj.assetHints as BatchPresetTemplate['assetHints'])
        : undefined,
  };

  return { valid: true, preset: normalized };
}

export interface ApplyBatchPresetContext {
  preset: BatchPresetTemplate;
  currentSelectedSourceIds: string[];
  baseRhythmProfiles: RhythmProfileItem[];
  titleTemplates: TitleDesignTemplate[];
  brandAssets: BrandAssetItem[];
  introOutroPresets: IntroOutroPreset[];
  sharedConfig: SharedIntroOutroConfig;
  probedDurations: Record<string, number>;
  audioAssets: MediaAsset[];
  localUploadedOverlays: MediaAsset[];
  customDbLuts: CubeLutAsset[];
  localUploadedLuts: CubeLutAsset[];
  driveFolderAssets: {
    intro: MediaAsset[];
    outro: MediaAsset[];
    music: MediaAsset[];
    overlay: MediaAsset[];
  };
  driveFolderLuts: CubeLutAsset[];
}

export interface ApplyBatchPresetResult {
  nextConfig: BatchRhythmConfig;
  importedTitleTemplates: TitleDesignTemplate[];
  matchedDetails: string[];
  warnings: string[];
}

function matchInPool<T extends { choiceId: string; label: string }>(
  pool: T[],
  targetChoiceId: string | undefined,
  hint: BatchPresetAssetHint | undefined,
  getFileName: (item: T) => string | undefined
): T | undefined {
  if (!targetChoiceId && !hint) return undefined;
  if (targetChoiceId) {
    const exact = pool.find((item) => item.choiceId === targetChoiceId);
    if (exact) return exact;
  }

  const targetDriveId = hint?.driveFileId || extractDriveIdFromChoiceId(targetChoiceId);
  if (targetDriveId) {
    const byDrive = pool.find((item) => {
      const itemDriveId = extractDriveIdFromChoiceId(item.choiceId);
      return itemDriveId === targetDriveId || item.choiceId.includes(targetDriveId);
    });
    if (byDrive) return byDrive;
  }

  const hintNames = [hint?.fileName, hint?.label]
    .filter((v): v is string => Boolean(v && v.trim()))
    .map(normalizeMatchText);

  if (hintNames.length > 0) {
    const byName = pool.find((item) => {
      const f = normalizeMatchText(getFileName(item) || '');
      const l = normalizeMatchText(item.label || '');
      return hintNames.some((hn) => hn && (f === hn || l === hn));
    });
    if (byName) return byName;
  }

  return undefined;
}

export function applyBatchPresetToState(
  ctx: ApplyBatchPresetContext
): ApplyBatchPresetResult {
  const {
    preset,
    currentSelectedSourceIds,
    baseRhythmProfiles,
    titleTemplates,
    brandAssets,
    introOutroPresets,
    sharedConfig,
    probedDurations,
    audioAssets,
    localUploadedOverlays,
    customDbLuts,
    localUploadedLuts,
    driveFolderAssets,
    driveFolderLuts,
  } = ctx;

  const warnings: string[] = [];
  const matchedDetails: string[] = [];
  const baseProfileMap = new Map(baseRhythmProfiles.map((p) => [p.id, p]));

  // Preserve exact preset rhythm profiles as customRhythmProfiles if missing or modified vs Admin store
  const customRhythmProfiles: RhythmProfileItem[] = [];
  const selectedProfSet = new Set(preset.config.selectedProfileIds || []);
  for (const prof of preset.rhythmProfiles || []) {
    const existing = baseProfileMap.get(prof.id);
    const matchesExisting =
      existing &&
      existing.pattern === prof.pattern &&
      Math.abs(existing.totalDuration - prof.totalDuration) < 0.01 &&
      existing.name === prof.name;
    if (!matchesExisting || selectedProfSet.has(prof.id)) {
      if (!matchesExisting) {
        customRhythmProfiles.push({ ...prof });
      }
    }
  }
  // Keep any embedded customRhythmProfiles inside preset.config that aren't duplicated
  for (const cp of preset.config.customRhythmProfiles || []) {
    if (!customRhythmProfiles.some((x) => x.id === cp.id)) {
      const existing = baseProfileMap.get(cp.id);
      const matchesExisting =
        existing &&
        existing.pattern === cp.pattern &&
        Math.abs(existing.totalDuration - cp.totalDuration) < 0.01;
      if (!matchesExisting) {
        customRhythmProfiles.push({ ...cp });
      }
    }
  }

  if (preset.rhythmProfiles.length > 0) {
    matchedDetails.push(
      `Nhịp cắt: ${
        preset.config.profileMode === 'manual'
          ? `${preset.config.selectedProfileIds.length} profile`
          : 'Tự động xoay vòng'
      }`
    );
  }

  // Merge missing/custom TitleDesignTemplates into runtime list
  const importedTitleTemplates: TitleDesignTemplate[] = [];
  const knownTitleIds = new Set(titleTemplates.map((t) => t.id));
  const candidateSnapshots = [
    ...(preset.titleTemplateSnapshot ? [preset.titleTemplateSnapshot] : []),
    ...(preset.extraTitleTemplateSnapshots ?? []),
  ];
  for (const snap of candidateSnapshots) {
    if (snap && snap.id && !knownTitleIds.has(snap.id)) {
      importedTitleTemplates.push(snap);
      knownTitleIds.add(snap.id);
    }
  }

  const allKnownTitles = [...titleTemplates, ...importedTitleTemplates];
  let resolvedTitleId = preset.config.titleTemplateId;
  if (preset.config.titleEnabled) {
    const exactTitle = allKnownTitles.find((t) => t.id === resolvedTitleId);
    if (!exactTitle && preset.assetHints?.titleTemplateName) {
      const byName = allKnownTitles.find(
        (t) =>
          normalizeMatchText(t.name) ===
          normalizeMatchText(preset.assetHints?.titleTemplateName || '')
      );
      if (byName) resolvedTitleId = byName.id;
    }
    if (!allKnownTitles.some((t) => t.id === resolvedTitleId)) {
      if (allKnownTitles[0]) {
        warnings.push(
          `Chưa tìm thấy mẫu Title "${preset.assetHints?.titleTemplateName || resolvedTitleId}", tạm chuyển về "${allKnownTitles[0].name}".`
        );
        resolvedTitleId = allKnownTitles[0].id;
      }
    } else {
      const tName = allKnownTitles.find((t) => t.id === resolvedTitleId)?.name;
      if (tName) matchedDetails.push(`Title: ${tName}`);
    }
  }

  // Build both Library and Drive pools for smart fallback across machines/scopes
  const introLibPool = buildIntroOutroPoolOptions(
    'intro',
    brandAssets,
    introOutroPresets,
    sharedConfig,
    probedDurations,
    'library',
    []
  );
  const introDrivePool = buildIntroOutroPoolOptions(
    'intro',
    brandAssets,
    introOutroPresets,
    sharedConfig,
    probedDurations,
    'drive_folder',
    driveFolderAssets.intro
  );

  const outroLibPool = buildIntroOutroPoolOptions(
    'outro',
    brandAssets,
    introOutroPresets,
    sharedConfig,
    probedDurations,
    'library',
    []
  );
  const outroDrivePool = buildIntroOutroPoolOptions(
    'outro',
    brandAssets,
    introOutroPresets,
    sharedConfig,
    probedDurations,
    'drive_folder',
    driveFolderAssets.outro
  );

  const musicLibPool = buildBatchMusicPoolOptions(
    audioAssets,
    brandAssets,
    probedDurations,
    'library',
    []
  );
  const musicDrivePool = buildBatchMusicPoolOptions(
    audioAssets,
    brandAssets,
    probedDurations,
    'drive_folder',
    driveFolderAssets.music
  );

  const overlayLibPool = buildBatchOverlayPoolOptions(
    localUploadedOverlays,
    brandAssets,
    probedDurations,
    'library',
    []
  );
  const overlayDrivePool = buildBatchOverlayPoolOptions(
    localUploadedOverlays,
    brandAssets,
    probedDurations,
    'drive_folder',
    driveFolderAssets.overlay
  );

  const lutLibPool = buildBatchLutPoolOptions(
    customDbLuts,
    localUploadedLuts,
    'library',
    []
  );
  const lutDrivePool = buildBatchLutPoolOptions(
    customDbLuts,
    localUploadedLuts,
    'drive_folder',
    driveFolderLuts
  );

  const resolveScopedSlot = <T extends { choiceId: string; label: string }>(
    slotLabel: string,
    enabled: boolean,
    preferredScope: BatchSlotSourceScope,
    targetChoiceId: string,
    hint: BatchPresetAssetHint | undefined,
    libPool: T[],
    drivePool: T[],
    getFileName: (item: T) => string | undefined,
    fallbackChoiceId: string
  ): { scope: BatchSlotSourceScope; choiceId: string } => {
    if (!enabled) {
      return { scope: preferredScope, choiceId: targetChoiceId || fallbackChoiceId };
    }

    const firstPool = preferredScope === 'drive_folder' ? drivePool : libPool;
    const secondPool = preferredScope === 'drive_folder' ? libPool : drivePool;
    const secondScope: BatchSlotSourceScope =
      preferredScope === 'drive_folder' ? 'library' : 'drive_folder';

    const hitFirst = matchInPool(firstPool, targetChoiceId, hint, getFileName);
    if (hitFirst) {
      matchedDetails.push(`${slotLabel}: ${hitFirst.label}`);
      return { scope: preferredScope, choiceId: hitFirst.choiceId };
    }

    const hitSecond = matchInPool(secondPool, targetChoiceId, hint, getFileName);
    if (hitSecond) {
      matchedDetails.push(`${slotLabel}: ${hitSecond.label}`);
      return { scope: secondScope, choiceId: hitSecond.choiceId };
    }

    if (hint?.fileName || hint?.label || targetChoiceId) {
      warnings.push(
        `Chưa có ${slotLabel} "${hint?.fileName || hint?.label || targetChoiceId}" trong kho — vui lòng đồng bộ Google Drive hoặc tải lại tệp này.`
      );
    }
    return {
      scope: libPool.length > 0 ? 'library' : preferredScope,
      choiceId: libPool[0]?.choiceId ?? fallbackChoiceId,
    };
  };

  const introResolved = resolveScopedSlot(
    'Intro',
    preset.config.introMode === 'manual',
    preset.config.introSourceScope,
    preset.config.introChoiceId,
    preset.assetHints?.intro,
    introLibPool,
    introDrivePool,
    (o) => o.brandAsset?.name || o.mediaAsset?.name || o.preset?.name,
    'shared_default'
  );

  const outroResolved = resolveScopedSlot(
    'Outro',
    preset.config.outroMode === 'manual',
    preset.config.outroSourceScope,
    preset.config.outroChoiceId,
    preset.assetHints?.outro,
    outroLibPool,
    outroDrivePool,
    (o) => o.brandAsset?.name || o.mediaAsset?.name || o.preset?.name,
    'shared_default'
  );

  const musicResolved = resolveScopedSlot(
    'Nhạc nền',
    preset.config.musicMode === 'manual',
    preset.config.musicSourceScope,
    preset.config.musicChoiceId,
    preset.assetHints?.music,
    musicLibPool,
    musicDrivePool,
    (m) => m.mediaAsset?.name,
    musicLibPool[0]?.choiceId || ''
  );

  const overlayResolved = resolveScopedSlot(
    'Overlay',
    Boolean(preset.config.overlayEnabled && preset.config.overlayMode === 'single'),
    preset.config.overlaySourceScope,
    preset.config.overlayChoiceId,
    preset.assetHints?.overlay,
    overlayLibPool,
    overlayDrivePool,
    (o) => o.mediaAsset?.name,
    overlayLibPool[0]?.choiceId || ''
  );

  const lutResolved = resolveScopedSlot(
    'LUT màu',
    Boolean(preset.config.lutEnabled && preset.config.lutMode === 'single'),
    preset.config.lutSourceScope,
    preset.config.lutChoiceId,
    preset.assetHints?.lut,
    lutLibPool,
    lutDrivePool,
    (l) => l.lut?.name || l.lut?.title,
    lutLibPool[0]?.choiceId || ''
  );

  const nextConfig: BatchRhythmConfig = {
    ...structuredClone(preset.config),
    selectedSourceIds: currentSelectedSourceIds,
    customRhythmProfiles,
    titleTemplateId: resolvedTitleId,
    introSourceScope: introResolved.scope,
    introChoiceId: introResolved.choiceId,
    outroSourceScope: outroResolved.scope,
    outroChoiceId: outroResolved.choiceId,
    musicSourceScope: musicResolved.scope,
    musicChoiceId: musicResolved.choiceId,
    overlaySourceScope: overlayResolved.scope,
    overlayChoiceId: overlayResolved.choiceId,
    lutSourceScope: lutResolved.scope,
    lutChoiceId: lutResolved.choiceId,
  };

  return {
    nextConfig,
    importedTitleTemplates,
    matchedDetails,
    warnings,
  };
}
