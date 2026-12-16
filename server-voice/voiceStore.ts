import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getServerDataRootDir } from './serverStorage.ts';
import type {
  ProjectVoiceDefaultRecord,
  VoiceAuditAction,
  VoiceAuditLogEntry,
  VoiceConfigVersionSnapshot,
  VoiceConfigurationSnapshot,
  VoiceDefaultsConfig,
  VoiceLibraryEntry,
  VoicePronunciationConfig,
  VoiceSupportedParams,
} from '../src/voice-tts/types.ts';
import type { VerifiedSessionUser } from './authStore.ts';

export interface VoiceLibraryDatabase {
  voices: VoiceLibraryEntry[];
  defaults: VoiceDefaultsConfig;
  snapshots: VoiceConfigurationSnapshot[];
  auditLogs: VoiceAuditLogEntry[];
}

export interface DefaultConflictErrorPayload {
  code: 'DEFAULT_VOICE_CONFLICT';
  message: string;
  isGlobalDefault: boolean;
  affectedProjects: ProjectVoiceDefaultRecord[];
}

const DATA_DIR = getServerDataRootDir();
const DB_FILE = path.resolve(DATA_DIR, 'voice-library-db.json');
const SAMPLES_DIR = path.resolve(DATA_DIR, 'voice-samples');
const OUTPUTS_DIR = path.resolve(DATA_DIR, 'voice-outputs');

function ensureStorageDirs(): void {
  for (const dir of [DATA_DIR, SAMPLES_DIR, OUTPUTS_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

function atomicWriteJson(filePath: string, data: unknown): void {
  ensureStorageDirs();
  const tmp = `${filePath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function createDefaultSupportedParams(
  supportsVoiceDesign = false
): VoiceSupportedParams {
  return {
    speakingRate: 1.0,
    pitch: 0,
    volumeGainDb: 0,
    allowStyleOverride: true,
    supportsVoiceDesign,
    supportsMultiSpeaker: supportsVoiceDesign,
  };
}

function createInitialVoiceDatabase(): VoiceLibraryDatabase {
  const now = Date.now();
  const seedCreator = 'Hệ thống Thiện Linh';

  const makeEntry = (params: {
    voiceLibraryId: string;
    displayName: string;
    description: string;
    modelId: string;
    voiceId: string;
    language: string;
    approvedStylePrompt: string;
    status: VoiceLibraryEntry['status'];
    supportsVoiceDesign?: boolean;
  }): VoiceLibraryEntry => {
    const supportedParams = createDefaultSupportedParams(Boolean(params.supportsVoiceDesign));
    const pronunciationConfig: VoicePronunciationConfig = {
      glossary: [
        {
          id: 'rule_thienlinh',
          term: 'Thiện Linh Plywood',
          spokenForm: 'Thiện Linh Plai-út',
          note: 'Tên thương hiệu chuẩn',
        },
      ],
    };
    const initialSnapshot: VoiceConfigVersionSnapshot = {
      version: 1,
      modelId: params.modelId,
      voiceId: params.voiceId,
      language: params.language,
      approvedStylePrompt: params.approvedStylePrompt,
      pronunciationConfig,
      supportedParams,
      updatedAt: now,
      updatedBy: seedCreator,
      note: 'Khởi tạo cấu hình ban đầu',
    };
    return {
      voiceLibraryId: params.voiceLibraryId,
      displayName: params.displayName,
      description: params.description,
      provider: 'google_gemini',
      voiceSourceType: 'prebuilt',
      modelId: params.modelId,
      voiceId: params.voiceId,
      language: params.language,
      supportedParams,
      approvedStylePrompt: params.approvedStylePrompt,
      pronunciationConfig,
      configVersion: 1,
      configVersions: [initialSnapshot],
      status: params.status,
      isAvailable: true,
      createdAt: now,
      approvedAt: params.status === 'approved' ? now : undefined,
      updatedAt: now,
      createdBy: seedCreator,
      updatedBy: seedCreator,
      approvedBy: params.status === 'approved' ? seedCreator : undefined,
    };
  };

  const voices: VoiceLibraryEntry[] = [
    makeEntry({
      voiceLibraryId: 'vl_gem_charon_01',
      displayName: 'Nam trung niên 01',
      description:
        'Giọng nam trầm ấm, đĩnh đạc và rõ chữ; phù hợp video giới thiệu doanh nghiệp, năng lực nhà máy và thông số kỹ thuật B2B.',
      modelId: 'gemini-3.8-flash-lite-tts',
      voiceId: 'Charon',
      language: 'vi-VN',
      approvedStylePrompt:
        'Giọng nam trung niên trầm ấm, chắc chắn, nhịp độ vừa phải, phát âm tiếng Việt chuẩn mực, tạo sự tin cậy chuyên nghiệp.',
      status: 'approved',
    }),
    makeEntry({
      voiceLibraryId: 'vl_gem_kore_01',
      displayName: 'Nữ thuyết minh 01',
      description:
        'Giọng nữ sáng rõ, truyền cảm và lịch sự; phù hợp thuyết minh sản phẩm, hướng dẫn thi công và tư vấn khách hàng.',
      modelId: 'gemini-3.8-flash-lite-tts',
      voiceId: 'Kore',
      language: 'vi-VN',
      approvedStylePrompt:
        'Giọng nữ thuyết minh rõ ràng, thân thiện, truyền cảm, nhấn nhá tự nhiên vào điểm mạnh sản phẩm.',
      status: 'approved',
    }),
    makeEntry({
      voiceLibraryId: 'vl_gem_puck_01',
      displayName: 'Nam trẻ 01 (Thử nghiệm)',
      description:
        'Giọng nam trẻ trung, nhịp nhanh; dùng để Admin thử nghiệm cho TikTok Reels và video bán hàng năng động.',
      modelId: 'gemini-3.8-flash-lite-tts',
      voiceId: 'Puck',
      language: 'vi-VN',
      approvedStylePrompt:
        'Giọng nam trẻ năng động, dứt khoát, mở đầu thu hút cho video ngắn mạng xã hội.',
      status: 'testing',
    }),
    makeEntry({
      voiceLibraryId: 'vl_gem_fenrir_01',
      displayName: 'Kỹ thuật & Công trình (Thử nghiệm)',
      description:
        'Giọng nam nội lực trên model Flash TTS (hỗ trợ Voice Design); Admin kiểm tra trước khi phê duyệt.',
      modelId: 'gemini-3.8-flash-tts',
      voiceId: 'Fenrir',
      language: 'vi-VN',
      approvedStylePrompt:
        'Giọng nam mạnh mẽ, dứt khoát, nhấn mạnh độ bền và tiêu chuẩn kỹ thuật công trình.',
      status: 'testing',
      supportsVoiceDesign: true,
    }),
    makeEntry({
      voiceLibraryId: 'vl_gem_zephyr_01',
      displayName: 'Tư vấn nhẹ nhàng (Thử nghiệm)',
      description:
        'Giọng nhẹ nhàng, tự nhiên trên model Flash TTS; Admin thử nghiệm cho câu chuyện thương hiệu.',
      modelId: 'gemini-3.8-flash-tts',
      voiceId: 'Zephyr',
      language: 'vi-VN',
      approvedStylePrompt:
        'Giọng kể chuyện nhẹ nhàng, chân thành, nhịp ngắt nghỉ tự nhiên.',
      status: 'testing',
      supportsVoiceDesign: true,
    }),
  ];

  return {
    voices,
    defaults: {
      globalDefaultVoiceLibraryId: 'vl_gem_charon_01',
      projectDefaults: {},
      updatedAt: now,
      updatedBy: seedCreator,
    },
    snapshots: [],
    auditLogs: [
      {
        id: `vlog_${crypto.randomUUID().slice(0, 10)}`,
        timestamp: now,
        actorId: 'system',
        actorUsername: 'system',
        actorName: seedCreator,
        action: 'create',
        summary: 'Khởi tạo thư viện Voice Library chuẩn ban đầu (2 giọng đã phê duyệt, 3 giọng thử nghiệm).',
      },
    ],
  };
}

export function loadVoiceDb(): VoiceLibraryDatabase {
  ensureStorageDirs();
  if (!fs.existsSync(DB_FILE)) {
    const initial = createInitialVoiceDatabase();
    atomicWriteJson(DB_FILE, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<VoiceLibraryDatabase>;
    return {
      voices: Array.isArray(parsed.voices) ? parsed.voices : [],
      defaults: parsed.defaults ?? {
        globalDefaultVoiceLibraryId: null,
        projectDefaults: {},
        updatedAt: Date.now(),
        updatedBy: 'system',
      },
      snapshots: Array.isArray(parsed.snapshots) ? parsed.snapshots : [],
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
    };
  } catch {
    const initial = createInitialVoiceDatabase();
    atomicWriteJson(DB_FILE, initial);
    return initial;
  }
}

export function saveVoiceDb(db: VoiceLibraryDatabase): void {
  atomicWriteJson(DB_FILE, db);
}

export function appendVoiceAuditLog(
  db: VoiceLibraryDatabase,
  actor: Pick<VerifiedSessionUser, 'userId' | 'username' | 'displayName'>,
  action: VoiceAuditAction,
  summary: string,
  refs?: { voiceLibraryId?: string; projectId?: string; details?: Record<string, unknown> }
): void {
  const entry: VoiceAuditLogEntry = {
    id: `vlog_${crypto.randomUUID().slice(0, 12)}`,
    timestamp: Date.now(),
    actorId: actor.userId,
    actorUsername: actor.username,
    actorName: actor.displayName,
    action,
    voiceLibraryId: refs?.voiceLibraryId,
    projectId: refs?.projectId,
    summary,
    details: refs?.details,
  };
  db.auditLogs = [entry, ...db.auditLogs].slice(0, 500);
}

export function createVoiceRecord(
  actor: VerifiedSessionUser,
  input: {
    displayName: string;
    description?: string;
    provider?: 'google_gemini';
    voiceSourceType?: 'prebuilt' | 'custom';
    providerResourceId?: string;
    modelId: string;
    voiceId: string;
    language?: string;
    approvedStylePrompt?: string;
    pronunciationConfig?: VoicePronunciationConfig;
    supportedParams?: Partial<VoiceSupportedParams>;
    approveImmediately?: boolean;
  }
): VoiceLibraryEntry {
  const db = loadVoiceDb();
  const now = Date.now();
  const voiceLibraryId = `vl_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  const supportsDesign = input.modelId === 'gemini-3.8-flash-tts';
  const supportedParams: VoiceSupportedParams = {
    ...createDefaultSupportedParams(supportsDesign),
    ...(input.supportedParams || {}),
  };
  const pronunciationConfig: VoicePronunciationConfig = {
    glossary: Array.isArray(input.pronunciationConfig?.glossary)
      ? input.pronunciationConfig!.glossary
      : [],
  };
  const status: VoiceLibraryEntry['status'] = input.approveImmediately ? 'approved' : 'testing';
  const initialVersion: VoiceConfigVersionSnapshot = {
    version: 1,
    modelId: input.modelId.trim(),
    voiceId: input.voiceId.trim(),
    language: (input.language || 'vi-VN').trim(),
    approvedStylePrompt: (input.approvedStylePrompt || '').trim(),
    pronunciationConfig,
    supportedParams,
    updatedAt: now,
    updatedBy: actor.displayName,
    note: status === 'approved' ? 'Tạo mới và phê duyệt ngay' : 'Tạo bản ghi thử nghiệm',
  };

  const entry: VoiceLibraryEntry = {
    voiceLibraryId,
    displayName: input.displayName.trim(),
    description: (input.description || '').trim(),
    provider: input.provider || 'google_gemini',
    voiceSourceType: input.voiceSourceType || 'prebuilt',
    providerResourceId: input.providerResourceId?.trim() || undefined,
    modelId: input.modelId.trim(),
    voiceId: input.voiceId.trim(),
    language: (input.language || 'vi-VN').trim(),
    supportedParams,
    approvedStylePrompt: (input.approvedStylePrompt || '').trim(),
    pronunciationConfig,
    configVersion: 1,
    configVersions: [initialVersion],
    status,
    isAvailable: true,
    createdAt: now,
    approvedAt: status === 'approved' ? now : undefined,
    updatedAt: now,
    createdBy: actor.displayName,
    updatedBy: actor.displayName,
    approvedBy: status === 'approved' ? actor.displayName : undefined,
  };

  db.voices = [entry, ...db.voices];
  appendVoiceAuditLog(
    db,
    actor,
    status === 'approved' ? 'approve' : 'create',
    `${status === 'approved' ? 'Tạo và phê duyệt' : 'Tạo bản ghi thử nghiệm'} giọng "${entry.displayName}" (${entry.modelId} · ${entry.voiceId})`,
    {
      voiceLibraryId: entry.voiceLibraryId,
      details: { modelId: entry.modelId, voiceId: entry.voiceId, status },
    }
  );
  saveVoiceDb(db);
  return entry;
}

export function updateVoiceRecord(
  actor: VerifiedSessionUser,
  voiceLibraryId: string,
  patch: {
    displayName?: string;
    description?: string;
    modelId?: string;
    voiceId?: string;
    voiceSourceType?: 'prebuilt' | 'custom';
    providerResourceId?: string;
    language?: string;
    approvedStylePrompt?: string;
    pronunciationConfig?: VoicePronunciationConfig;
    supportedParams?: Partial<VoiceSupportedParams>;
    isAvailable?: boolean;
    unavailableReason?: string;
    versionNote?: string;
  }
): VoiceLibraryEntry {
  const db = loadVoiceDb();
  const idx = db.voices.findIndex((v) => v.voiceLibraryId === voiceLibraryId);
  if (idx === -1) {
    throw new Error(`Không tìm thấy cấu hình giọng "${voiceLibraryId}".`);
  }
  const prev = db.voices[idx];
  const now = Date.now();

  const nextModelId = patch.modelId !== undefined ? patch.modelId.trim() : prev.modelId;
  const nextVoiceId = patch.voiceId !== undefined ? patch.voiceId.trim() : prev.voiceId;
  const nextLanguage = patch.language !== undefined ? patch.language.trim() : prev.language;
  const nextStyle =
    patch.approvedStylePrompt !== undefined
      ? patch.approvedStylePrompt.trim()
      : prev.approvedStylePrompt;
  const nextPron = patch.pronunciationConfig ?? prev.pronunciationConfig;
  const nextParams: VoiceSupportedParams = {
    ...prev.supportedParams,
    ...(patch.supportedParams || {}),
  };

  // Detect whether core technical/style config changed (requiring a new configVersion when approved)
  const coreConfigChanged =
    nextModelId !== prev.modelId ||
    nextVoiceId !== prev.voiceId ||
    nextLanguage !== prev.language ||
    nextStyle !== prev.approvedStylePrompt ||
    JSON.stringify(nextPron) !== JSON.stringify(prev.pronunciationConfig) ||
    JSON.stringify(nextParams) !== JSON.stringify(prev.supportedParams);

  let nextConfigVersion = prev.configVersion;
  let nextConfigVersions = [...prev.configVersions];

  if (coreConfigChanged && prev.status === 'approved') {
    nextConfigVersion = prev.configVersion + 1;
    nextConfigVersions = [
      {
        version: nextConfigVersion,
        modelId: nextModelId,
        voiceId: nextVoiceId,
        language: nextLanguage,
        approvedStylePrompt: nextStyle,
        pronunciationConfig: nextPron,
        supportedParams: nextParams,
        updatedAt: now,
        updatedBy: actor.displayName,
        note: patch.versionNote?.trim() || 'Cập nhật cấu hình giọng đã phê duyệt',
      },
      ...nextConfigVersions,
    ];
  } else if (coreConfigChanged && nextConfigVersions.length > 0) {
    // In testing/archived state, update latest version entry metadata cleanly
    nextConfigVersions[0] = {
      ...nextConfigVersions[0],
      modelId: nextModelId,
      voiceId: nextVoiceId,
      language: nextLanguage,
      approvedStylePrompt: nextStyle,
      pronunciationConfig: nextPron,
      supportedParams: nextParams,
      updatedAt: now,
      updatedBy: actor.displayName,
      note: patch.versionNote?.trim() || nextConfigVersions[0].note,
    };
  }

  const updated: VoiceLibraryEntry = {
    ...prev,
    // voiceLibraryId is immutable!
    displayName:
      patch.displayName !== undefined ? patch.displayName.trim() : prev.displayName,
    description:
      patch.description !== undefined ? patch.description.trim() : prev.description,
    voiceSourceType: patch.voiceSourceType ?? prev.voiceSourceType,
    providerResourceId:
      patch.providerResourceId !== undefined
        ? patch.providerResourceId.trim() || undefined
        : prev.providerResourceId,
    modelId: nextModelId,
    voiceId: nextVoiceId,
    language: nextLanguage,
    approvedStylePrompt: nextStyle,
    pronunciationConfig: nextPron,
    supportedParams: nextParams,
    configVersion: nextConfigVersion,
    configVersions: nextConfigVersions,
    isAvailable: patch.isAvailable !== undefined ? patch.isAvailable : prev.isAvailable,
    unavailableReason:
      patch.unavailableReason !== undefined
        ? patch.unavailableReason
        : prev.unavailableReason,
    updatedAt: now,
    updatedBy: actor.displayName,
  };

  db.voices[idx] = updated;
  appendVoiceAuditLog(
    db,
    actor,
    'update',
    `Cập nhật "${updated.displayName}" (${updated.voiceLibraryId})${
      nextConfigVersion !== prev.configVersion
        ? ` -> tạo phiên bản cấu hình v${nextConfigVersion}`
        : ''
    }`,
    {
      voiceLibraryId: updated.voiceLibraryId,
      details: {
        renamed: updated.displayName !== prev.displayName,
        configVersion: updated.configVersion,
        modelId: updated.modelId,
        voiceId: updated.voiceId,
      },
    }
  );
  saveVoiceDb(db);
  return updated;
}

export function approveVoiceRecord(
  actor: VerifiedSessionUser,
  voiceLibraryId: string
): VoiceLibraryEntry {
  const db = loadVoiceDb();
  const idx = db.voices.findIndex((v) => v.voiceLibraryId === voiceLibraryId);
  if (idx === -1) throw new Error('Không tìm thấy giọng đọc.');
  const prev = db.voices[idx];
  const now = Date.now();
  const updated: VoiceLibraryEntry = {
    ...prev,
    status: 'approved',
    approvedAt: now,
    approvedBy: actor.displayName,
    archivedAt: undefined,
    updatedAt: now,
    updatedBy: actor.displayName,
  };
  db.voices[idx] = updated;
  appendVoiceAuditLog(
    db,
    actor,
    'approve',
    `Phê duyệt giọng "${updated.displayName}" (${updated.modelId} · ${updated.voiceId}) v${updated.configVersion}`,
    { voiceLibraryId }
  );
  saveVoiceDb(db);
  return updated;
}

export function suspendVoiceRecord(
  actor: VerifiedSessionUser,
  voiceLibraryId: string
): VoiceLibraryEntry {
  const db = loadVoiceDb();
  const idx = db.voices.findIndex((v) => v.voiceLibraryId === voiceLibraryId);
  if (idx === -1) throw new Error('Không tìm thấy giọng đọc.');
  const prev = db.voices[idx];
  const now = Date.now();
  const updated: VoiceLibraryEntry = {
    ...prev,
    status: 'testing',
    updatedAt: now,
    updatedBy: actor.displayName,
  };
  db.voices[idx] = updated;
  appendVoiceAuditLog(
    db,
    actor,
    'suspend',
    `Tạm ngừng sử dụng giọng "${updated.displayName}" (chuyển về trạng thái Thử nghiệm).`,
    { voiceLibraryId }
  );
  saveVoiceDb(db);
  return updated;
}

export function getArchiveDefaultConflicts(
  db: VoiceLibraryDatabase,
  voiceLibraryId: string
): {
  isGlobalDefault: boolean;
  affectedProjects: ProjectVoiceDefaultRecord[];
} {
  const isGlobalDefault = db.defaults.globalDefaultVoiceLibraryId === voiceLibraryId;
  const affectedProjects = Object.values(db.defaults.projectDefaults).filter(
    (p) => p.voiceLibraryId === voiceLibraryId
  );
  return { isGlobalDefault, affectedProjects };
}

export function archiveVoiceRecord(
  actor: VerifiedSessionUser,
  voiceLibraryId: string,
  options: {
    confirmArchive?: boolean;
    replacementVoiceLibraryId?: string | null;
  }
): {
  voice: VoiceLibraryEntry;
  defaults: VoiceDefaultsConfig;
} {
  const db = loadVoiceDb();
  const idx = db.voices.findIndex((v) => v.voiceLibraryId === voiceLibraryId);
  if (idx === -1) throw new Error('Không tìm thấy giọng đọc.');

  const conflicts = getArchiveDefaultConflicts(db, voiceLibraryId);
  const hasConflict = conflicts.isGlobalDefault || conflicts.affectedProjects.length > 0;

  if (hasConflict && !options.confirmArchive) {
    const err = new Error(
      'Giọng này đang được đặt làm mặc định. Vui lòng xác nhận hoặc chọn giọng thay thế trước khi lưu trữ.'
    ) as Error & { conflictPayload?: DefaultConflictErrorPayload };
    err.conflictPayload = {
      code: 'DEFAULT_VOICE_CONFLICT',
      message: err.message,
      isGlobalDefault: conflicts.isGlobalDefault,
      affectedProjects: conflicts.affectedProjects,
    };
    throw err;
  }

  // Validate replacement if provided (must be an approved voice != target)
  let validReplacementId: string | null = null;
  if (options.replacementVoiceLibraryId) {
    if (options.replacementVoiceLibraryId === voiceLibraryId) {
      throw new Error('Giọng thay thế không thể trùng với giọng đang lưu trữ.');
    }
    const rep = db.voices.find(
      (v) =>
        v.voiceLibraryId === options.replacementVoiceLibraryId &&
        v.status === 'approved' &&
        v.isAvailable
    );
    if (!rep) {
      throw new Error('Giọng thay thế phải là giọng ở trạng thái Đã phê duyệt và khả dụng.');
    }
    validReplacementId = rep.voiceLibraryId;
  }

  const now = Date.now();
  const prev = db.voices[idx];
  const updated: VoiceLibraryEntry = {
    ...prev,
    status: 'archived',
    archivedAt: now,
    updatedAt: now,
    updatedBy: actor.displayName,
  };
  db.voices[idx] = updated;

  // Update affected defaults ONLY as explicitly directed (replacement or clear; never auto-assign another voice)
  if (conflicts.isGlobalDefault) {
    db.defaults.globalDefaultVoiceLibraryId = validReplacementId;
    db.defaults.updatedAt = now;
    db.defaults.updatedBy = actor.displayName;
  }
  if (conflicts.affectedProjects.length > 0) {
    const nextProjectDefaults = { ...db.defaults.projectDefaults };
    for (const proj of conflicts.affectedProjects) {
      if (validReplacementId) {
        nextProjectDefaults[proj.projectId] = {
          ...proj,
          voiceLibraryId: validReplacementId,
          updatedAt: now,
          updatedBy: actor.displayName,
        };
      } else {
        delete nextProjectDefaults[proj.projectId];
      }
    }
    db.defaults.projectDefaults = nextProjectDefaults;
    db.defaults.updatedAt = now;
    db.defaults.updatedBy = actor.displayName;
  }

  appendVoiceAuditLog(
    db,
    actor,
    'archive',
    `Lưu trữ giọng "${updated.displayName}" (${updated.voiceLibraryId})${
      hasConflict
        ? validReplacementId
          ? ` và chuyển mặc định bị ảnh hưởng sang ${validReplacementId}`
          : ' và gỡ bỏ cấu hình mặc định bị ảnh hưởng (không tự chọn giọng thay thế)'
        : ''
    }`,
    {
      voiceLibraryId,
      details: {
        isGlobalDefault: conflicts.isGlobalDefault,
        affectedProjectCount: conflicts.affectedProjects.length,
        replacementVoiceLibraryId: validReplacementId,
      },
    }
  );
  saveVoiceDb(db);
  return { voice: updated, defaults: db.defaults };
}

export function restoreVoiceRecord(
  actor: VerifiedSessionUser,
  voiceLibraryId: string,
  targetStatus: 'testing' | 'approved'
): VoiceLibraryEntry {
  const db = loadVoiceDb();
  const idx = db.voices.findIndex((v) => v.voiceLibraryId === voiceLibraryId);
  if (idx === -1) throw new Error('Không tìm thấy giọng đọc.');
  const prev = db.voices[idx];
  const now = Date.now();
  const updated: VoiceLibraryEntry = {
    ...prev,
    status: targetStatus,
    archivedAt: undefined,
    approvedAt: targetStatus === 'approved' ? now : prev.approvedAt,
    approvedBy: targetStatus === 'approved' ? actor.displayName : prev.approvedBy,
    updatedAt: now,
    updatedBy: actor.displayName,
  };
  db.voices[idx] = updated;
  appendVoiceAuditLog(
    db,
    actor,
    'restore',
    `Khôi phục giọng "${updated.displayName}" (${updated.voiceLibraryId}) về trạng thái ${
      targetStatus === 'approved' ? 'Đã phê duyệt' : 'Thử nghiệm'
    }`,
    { voiceLibraryId, details: { targetStatus } }
  );
  saveVoiceDb(db);
  return updated;
}

export function setGlobalDefaultVoice(
  actor: VerifiedSessionUser,
  voiceLibraryId: string | null
): VoiceDefaultsConfig {
  const db = loadVoiceDb();
  if (voiceLibraryId !== null) {
    const target = db.voices.find((v) => v.voiceLibraryId === voiceLibraryId);
    if (!target || target.status !== 'approved' || !target.isAvailable) {
      throw new Error(
        'Chỉ có thể đặt giọng ở trạng thái Đã phê duyệt và khả dụng làm mặc định chung.'
      );
    }
  }
  const now = Date.now();
  db.defaults = {
    ...db.defaults,
    globalDefaultVoiceLibraryId: voiceLibraryId,
    updatedAt: now,
    updatedBy: actor.displayName,
  };
  appendVoiceAuditLog(
    db,
    actor,
    voiceLibraryId ? 'set_global_default' : 'clear_global_default',
    voiceLibraryId
      ? `Đặt giọng mặc định chung toàn ứng dụng: ${voiceLibraryId}`
      : 'Gỡ bỏ giọng mặc định chung toàn ứng dụng',
    { voiceLibraryId: voiceLibraryId ?? undefined }
  );
  saveVoiceDb(db);
  return db.defaults;
}

export function setProjectDefaultVoice(
  actor: VerifiedSessionUser,
  projectId: string,
  projectName: string,
  voiceLibraryId: string | null
): VoiceDefaultsConfig {
  const cleanProjectId = projectId.trim();
  if (!cleanProjectId) {
    throw new Error('Thiếu mã dự án (projectId).');
  }
  const db = loadVoiceDb();
  if (voiceLibraryId !== null) {
    const target = db.voices.find((v) => v.voiceLibraryId === voiceLibraryId);
    if (!target || target.status !== 'approved' || !target.isAvailable) {
      throw new Error(
        'Chỉ có thể đặt giọng ở trạng thái Đã phê duyệt và khả dụng làm mặc định riêng cho dự án.'
      );
    }
  }
  const now = Date.now();
  const nextProjectDefaults = { ...db.defaults.projectDefaults };
  if (voiceLibraryId) {
    nextProjectDefaults[cleanProjectId] = {
      projectId: cleanProjectId,
      projectName: projectName.trim() || cleanProjectId,
      voiceLibraryId,
      updatedAt: now,
      updatedBy: actor.displayName,
    };
  } else {
    delete nextProjectDefaults[cleanProjectId];
  }
  db.defaults = {
    ...db.defaults,
    projectDefaults: nextProjectDefaults,
    updatedAt: now,
    updatedBy: actor.displayName,
  };
  appendVoiceAuditLog(
    db,
    actor,
    voiceLibraryId ? 'set_project_default' : 'clear_project_default',
    voiceLibraryId
      ? `Đặt mặc định riêng cho dự án "${projectName || cleanProjectId}": ${voiceLibraryId}`
      : `Gỡ mặc định riêng của dự án "${projectName || cleanProjectId}" (dùng mặc định chung)`,
    { projectId: cleanProjectId, voiceLibraryId: voiceLibraryId ?? undefined }
  );
  saveVoiceDb(db);
  return db.defaults;
}

export function resolveSafeAudioFilePath(kind: 'sample' | 'output', filename: string): string {
  const baseDir = kind === 'sample' ? SAMPLES_DIR : OUTPUTS_DIR;
  if (!/^[a-zA-Z0-9_.-]+\.wav$/i.test(filename)) {
    throw new Error('Tên file âm thanh không hợp lệ.');
  }
  const resolved = path.resolve(baseDir, filename);
  if (!resolved.startsWith(baseDir + path.sep)) {
    throw new Error('Đường dẫn tệp âm thanh không hợp lệ.');
  }
  return resolved;
}

export function saveSampleWavFile(
  voiceLibraryId: string,
  wavBuffer: Buffer
): { filename: string; audioUrl: string } {
  ensureStorageDirs();
  const safeName = `${voiceLibraryId.replace(/[^a-zA-Z0-9_-]/g, '_')}_sample.wav`;
  const target = resolveSafeAudioFilePath('sample', safeName);
  fs.writeFileSync(target, wavBuffer);
  return {
    filename: safeName,
    audioUrl: `/api/tts/audio/sample/${encodeURIComponent(safeName)}?t=${Date.now()}`,
  };
}

export function saveOutputWavFile(
  snapshotId: string,
  wavBuffer: Buffer
): { filename: string; audioUrl: string } {
  ensureStorageDirs();
  const safeName = `${snapshotId.replace(/[^a-zA-Z0-9_-]/g, '_')}.wav`;
  const target = resolveSafeAudioFilePath('output', safeName);
  fs.writeFileSync(target, wavBuffer);
  return {
    filename: safeName,
    audioUrl: `/api/tts/audio/output/${encodeURIComponent(safeName)}`,
  };
}

export function parseWavMetadata(wavBuffer: Buffer): {
  sampleRateHz: number;
  durationSec: number;
  sizeBytes: number;
} {
  const sizeBytes = wavBuffer.byteLength;
  if (sizeBytes < 44 || wavBuffer.toString('ascii', 0, 4) !== 'RIFF') {
    return { sampleRateHz: 24000, durationSec: 0, sizeBytes };
  }
  const channels = wavBuffer.readUInt16LE(22) || 1;
  const sampleRateHz = wavBuffer.readUInt32LE(24) || 24000;
  const bitsPerSample = wavBuffer.readUInt16LE(34) || 16;
  const bytesPerSec = sampleRateHz * channels * (bitsPerSample / 8);
  const dataBytes = Math.max(0, sizeBytes - 44);
  const durationSec = bytesPerSec > 0 ? Math.round((dataBytes / bytesPerSec) * 10) / 10 : 0;
  return { sampleRateHz, durationSec, sizeBytes };
}
