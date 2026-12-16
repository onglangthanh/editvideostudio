import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VerifiedSessionUser } from './authStore.ts';
import { getServerDataRootDir } from './serverStorage.ts';

export type ServerTransitionCompatStatus = 'unknown' | 'supported' | 'unsupported';

export interface ServerTransitionOverrideItem {
  id: string;
  adminEnabled: boolean;
  sortOrder: number;
  isRecommended: boolean;
  defaultDurationSec: number;
  ffmpegSupported?: ServerTransitionCompatStatus;
  previewStatus?: 'idle' | 'ok' | 'failed';
  previewError?: string;
}

export interface ServerTransitionGovernanceConfig {
  version: number;
  defaultTransitionId: string;
  defaultDurationSec: number;
  ffmpegProbeSummary?: {
    probedAt: number;
    coreVersionHint: string;
    supportedXfadeCount: number;
    supportedXfadeNames: string[];
  };
  items: Record<string, ServerTransitionOverrideItem>;
  updatedAt: number;
  updatedBy: string;
}

export interface ServerTransitionAuditLog {
  id: string;
  at: number;
  actorName: string;
  actorRole: 'admin' | 'editor';
  action: string;
  summary: string;
}

export interface ServerTransitionDatabase {
  config: ServerTransitionGovernanceConfig;
  auditLogs: ServerTransitionAuditLog[];
}

export interface CanonicalTransitionSeed {
  id: string;
  ffmpegIdentifier: string;
  defaultDurationSec: number;
  defaultAdminEnabled: boolean;
  defaultRecommended?: boolean;
}

/**
 * Authoritative server-side allowlist of canonical transition IDs & FFmpeg xfade identifiers.
 * Prevents regular users or tampered payloads from injecting arbitrary FFmpeg filter expressions.
 */
export const SERVER_CANONICAL_TRANSITIONS: CanonicalTransitionSeed[] = [
  { id: 'hard_cut', ffmpegIdentifier: 'concat', defaultDurationSec: 0, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'fade', ffmpegIdentifier: 'fade', defaultDurationSec: 0.45, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'fadeblack', ffmpegIdentifier: 'fadeblack', defaultDurationSec: 0.55, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'fadewhite', ffmpegIdentifier: 'fadewhite', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'dissolve', ffmpegIdentifier: 'dissolve', defaultDurationSec: 0.5, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'wipeleft', ffmpegIdentifier: 'wipeleft', defaultDurationSec: 0.45, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'wiperight', ffmpegIdentifier: 'wiperight', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'wipeup', ffmpegIdentifier: 'wipeup', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'wipedown', ffmpegIdentifier: 'wipedown', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'slideleft', ffmpegIdentifier: 'slideleft', defaultDurationSec: 0.45, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'slideright', ffmpegIdentifier: 'slideright', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'slideup', ffmpegIdentifier: 'slideup', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'slidedown', ffmpegIdentifier: 'slidedown', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'circleopen', ffmpegIdentifier: 'circleopen', defaultDurationSec: 0.55, defaultAdminEnabled: true },
  { id: 'circleclose', ffmpegIdentifier: 'circleclose', defaultDurationSec: 0.55, defaultAdminEnabled: true },
  { id: 'rectcrop', ffmpegIdentifier: 'rectcrop', defaultDurationSec: 0.5, defaultAdminEnabled: true },
  { id: 'distance', ffmpegIdentifier: 'distance', defaultDurationSec: 0.55, defaultAdminEnabled: false },
  { id: 'radial', ffmpegIdentifier: 'radial', defaultDurationSec: 0.55, defaultAdminEnabled: true },
  { id: 'horzopen', ffmpegIdentifier: 'horzopen', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'horzclose', ffmpegIdentifier: 'horzclose', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'vertopen', ffmpegIdentifier: 'vertopen', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'vertclose', ffmpegIdentifier: 'vertclose', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'smoothleft', ffmpegIdentifier: 'smoothleft', defaultDurationSec: 0.5, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'smoothright', ffmpegIdentifier: 'smoothright', defaultDurationSec: 0.5, defaultAdminEnabled: true },
  { id: 'smoothup', ffmpegIdentifier: 'smoothup', defaultDurationSec: 0.5, defaultAdminEnabled: true },
  { id: 'smoothdown', ffmpegIdentifier: 'smoothdown', defaultDurationSec: 0.5, defaultAdminEnabled: true },
  { id: 'pixelize', ffmpegIdentifier: 'pixelize', defaultDurationSec: 0.45, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'diagtl', ffmpegIdentifier: 'diagtl', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'diagtr', ffmpegIdentifier: 'diagtr', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'diagbl', ffmpegIdentifier: 'diagbl', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'diagbr', ffmpegIdentifier: 'diagbr', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'hlslice', ffmpegIdentifier: 'hlslice', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'hrslice', ffmpegIdentifier: 'hrslice', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'vuslice', ffmpegIdentifier: 'vuslice', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'vdslice', ffmpegIdentifier: 'vdslice', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'squeezeh', ffmpegIdentifier: 'squeezeh', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'squeezev', ffmpegIdentifier: 'squeezev', defaultDurationSec: 0.45, defaultAdminEnabled: true },
  { id: 'zoomin', ffmpegIdentifier: 'zoomin', defaultDurationSec: 0.45, defaultAdminEnabled: true, defaultRecommended: true },
  { id: 'coverleft', ffmpegIdentifier: 'coverleft', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'coverright', ffmpegIdentifier: 'coverright', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'coverup', ffmpegIdentifier: 'coverup', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'coverdown', ffmpegIdentifier: 'coverdown', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'revealleft', ffmpegIdentifier: 'revealleft', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'revealright', ffmpegIdentifier: 'revealright', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'revealup', ffmpegIdentifier: 'revealup', defaultDurationSec: 0.45, defaultAdminEnabled: false },
  { id: 'revealdown', ffmpegIdentifier: 'revealdown', defaultDurationSec: 0.45, defaultAdminEnabled: false },
];

export const SERVER_TRANSITION_ID_SET = new Set(
  SERVER_CANONICAL_TRANSITIONS.map((t) => t.id)
);

const DATA_DIR = getServerDataRootDir();
const TRANSITION_DB_FILE = path.resolve(DATA_DIR, 'transition-manager-db.json');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function atomicWriteJson(filePath: string, payload: unknown): void {
  ensureDataDir();
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function createInitialTransitionConfig(
  actorName = 'Hệ thống Thiện Linh'
): ServerTransitionGovernanceConfig {
  const items: Record<string, ServerTransitionOverrideItem> = {};
  SERVER_CANONICAL_TRANSITIONS.forEach((seed, idx) => {
    items[seed.id] = {
      id: seed.id,
      adminEnabled: seed.defaultAdminEnabled,
      sortOrder: idx + 1,
      isRecommended: Boolean(seed.defaultRecommended),
      defaultDurationSec: seed.defaultDurationSec,
      ffmpegSupported: seed.id === 'hard_cut' ? 'supported' : 'unknown',
      previewStatus: 'idle',
    };
  });
  return {
    version: 1,
    defaultTransitionId: 'hard_cut',
    defaultDurationSec: 0.45,
    items,
    updatedAt: Date.now(),
    updatedBy: actorName,
  };
}

function createInitialDb(): ServerTransitionDatabase {
  return {
    config: createInitialTransitionConfig(),
    auditLogs: [],
  };
}

export function loadTransitionDb(): ServerTransitionDatabase {
  ensureDataDir();
  if (!fs.existsSync(TRANSITION_DB_FILE)) {
    const initial = createInitialDb();
    atomicWriteJson(TRANSITION_DB_FILE, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(TRANSITION_DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerTransitionDatabase>;
    if (parsed.config && parsed.config.items) {
      // Merge any newly added canonical transitions forward without losing Admin settings
      const base = createInitialTransitionConfig(parsed.config.updatedBy || 'Hệ thống');
      const mergedItems: Record<string, ServerTransitionOverrideItem> = { ...base.items };
      for (const id of Object.keys(mergedItems)) {
        const saved = parsed.config.items[id];
        if (saved) {
          mergedItems[id] = {
            ...mergedItems[id],
            ...saved,
            id,
            adminEnabled: id === 'hard_cut' ? true : Boolean(saved.adminEnabled),
            ffmpegSupported: id === 'hard_cut' ? 'supported' : saved.ffmpegSupported ?? 'unknown',
          };
        }
      }
      return {
        config: {
          version: Number(parsed.config.version) || 1,
          defaultTransitionId: SERVER_TRANSITION_ID_SET.has(parsed.config.defaultTransitionId)
            ? parsed.config.defaultTransitionId
            : 'hard_cut',
          defaultDurationSec: Math.max(
            0.15,
            Math.min(2.5, Number(parsed.config.defaultDurationSec) || 0.45)
          ),
          ffmpegProbeSummary: parsed.config.ffmpegProbeSummary,
          items: mergedItems,
          updatedAt: Number(parsed.config.updatedAt) || Date.now(),
          updatedBy: String(parsed.config.updatedBy || 'Hệ thống'),
        },
        auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      };
    }
  } catch {
    // re-seed if corrupt
  }
  const initial = createInitialDb();
  atomicWriteJson(TRANSITION_DB_FILE, initial);
  return initial;
}

function saveTransitionDb(db: ServerTransitionDatabase): void {
  atomicWriteJson(TRANSITION_DB_FILE, db);
}

function appendAudit(
  db: ServerTransitionDatabase,
  actor: VerifiedSessionUser,
  action: string,
  summary: string
): void {
  db.auditLogs.unshift({
    id: `taud_${crypto.randomUUID().slice(0, 10)}`,
    at: Date.now(),
    actorName: actor.displayName,
    actorRole: actor.role,
    action,
    summary,
  });
  db.auditLogs = db.auditLogs.slice(0, 200);
}

export function getPublicTransitionGovernance(): ServerTransitionGovernanceConfig {
  const db = loadTransitionDb();
  const publicItems: Record<string, ServerTransitionOverrideItem> = {};
  for (const [id, item] of Object.entries(db.config.items)) {
    // Public view strictly strips disabled-by-admin metadata or exposes only enabled items
    // (disabled items are omitted or marked disabled=false; omitting ensures disabled effects never leak into user options)
    if (id === 'hard_cut' || item.adminEnabled) {
      publicItems[id] = { ...item };
    }
  }
  return {
    ...db.config,
    items: publicItems,
  };
}

export function getAdminTransitionGovernance(): {
  config: ServerTransitionGovernanceConfig;
  auditLogs: ServerTransitionAuditLog[];
} {
  const db = loadTransitionDb();
  return {
    config: db.config,
    auditLogs: db.auditLogs,
  };
}

export function updateAdminTransitionGovernance(
  actor: VerifiedSessionUser,
  patch: Partial<ServerTransitionGovernanceConfig>
): ServerTransitionGovernanceConfig {
  const db = loadTransitionDb();
  const prev = db.config;
  const nextItems: Record<string, ServerTransitionOverrideItem> = { ...prev.items };

  if (patch.items && typeof patch.items === 'object') {
    for (const [rawId, rawOv] of Object.entries(patch.items)) {
      const id = String(rawId || '').trim().toLowerCase();
      // STRICT RBAC / ALLOWLIST: Ignore or reject any unknown/custom FFmpeg identifier
      if (!SERVER_TRANSITION_ID_SET.has(id)) {
        throw new Error(`Hiệu ứng "${rawId}" không hợp lệ hoặc không nằm trong danh sách hệ thống.`);
      }
      const existing = nextItems[id];
      if (!existing || !rawOv || typeof rawOv !== 'object') continue;
      nextItems[id] = {
        id,
        adminEnabled: id === 'hard_cut' ? true : Boolean(rawOv.adminEnabled),
        sortOrder:
          typeof rawOv.sortOrder === 'number' && Number.isFinite(rawOv.sortOrder)
            ? Math.max(1, Math.round(rawOv.sortOrder))
            : existing.sortOrder,
        isRecommended: Boolean(rawOv.isRecommended),
        defaultDurationSec:
          id === 'hard_cut'
            ? 0
            : typeof rawOv.defaultDurationSec === 'number' &&
              Number.isFinite(rawOv.defaultDurationSec)
            ? Math.max(0.15, Math.min(2.5, Number(rawOv.defaultDurationSec.toFixed(2))))
            : existing.defaultDurationSec,
        ffmpegSupported:
          id === 'hard_cut'
            ? 'supported'
            : rawOv.ffmpegSupported === 'supported' ||
              rawOv.ffmpegSupported === 'unsupported' ||
              rawOv.ffmpegSupported === 'unknown'
            ? rawOv.ffmpegSupported
            : existing.ffmpegSupported,
        previewStatus:
          rawOv.previewStatus === 'ok' ||
          rawOv.previewStatus === 'failed' ||
          rawOv.previewStatus === 'idle'
            ? rawOv.previewStatus
            : existing.previewStatus,
        previewError:
          typeof rawOv.previewError === 'string'
            ? rawOv.previewError.slice(0, 300)
            : existing.previewError,
      };
    }
  }

  let nextDefaultId = prev.defaultTransitionId;
  if (patch.defaultTransitionId !== undefined) {
    const cleanDef = String(patch.defaultTransitionId || '').trim().toLowerCase();
    if (!SERVER_TRANSITION_ID_SET.has(cleanDef)) {
      throw new Error(`Mã hiệu ứng mặc định "${cleanDef}" không hợp lệ.`);
    }
    const target = nextItems[cleanDef];
    if (cleanDef !== 'hard_cut' && (!target?.adminEnabled || target.ffmpegSupported === 'unsupported')) {
      throw new Error(
        'Hiệu ứng mặc định phải đang được bật và không ở trạng thái Không hỗ trợ.'
      );
    }
    nextDefaultId = cleanDef;
  }

  // Ensure if current default got disabled, revert global default safely to hard_cut
  if (nextDefaultId !== 'hard_cut' && !nextItems[nextDefaultId]?.adminEnabled) {
    nextDefaultId = 'hard_cut';
  }

  const nextDefaultDur =
    typeof patch.defaultDurationSec === 'number' && Number.isFinite(patch.defaultDurationSec)
      ? Math.max(0.15, Math.min(2.5, Number(patch.defaultDurationSec.toFixed(2))))
      : prev.defaultDurationSec;

  db.config = {
    version: prev.version + 1,
    defaultTransitionId: nextDefaultId,
    defaultDurationSec: nextDefaultDur,
    ffmpegProbeSummary: patch.ffmpegProbeSummary ?? prev.ffmpegProbeSummary,
    items: nextItems,
    updatedAt: Date.now(),
    updatedBy: actor.displayName,
  };

  appendAudit(
    db,
    actor,
    'update_config',
    `Cập nhật Transition Manager (mặc định: ${nextDefaultId}, thời lượng: ${nextDefaultDur}s)`
  );
  saveTransitionDb(db);
  return db.config;
}

export function bulkToggleAdminTransitions(
  actor: VerifiedSessionUser,
  ids: string[],
  enabled: boolean
): ServerTransitionGovernanceConfig {
  const db = loadTransitionDb();
  const nextItems = { ...db.config.items };
  let changedCount = 0;

  for (const rawId of ids) {
    const id = String(rawId || '').trim().toLowerCase();
    if (!SERVER_TRANSITION_ID_SET.has(id)) {
      throw new Error(`Hiệu ứng "${rawId}" không hợp lệ.`);
    }
    if (id === 'hard_cut') continue;
    if (nextItems[id]) {
      nextItems[id] = {
        ...nextItems[id],
        adminEnabled: Boolean(enabled),
      };
      changedCount += 1;
    }
  }

  let nextDefaultId = db.config.defaultTransitionId;
  if (nextDefaultId !== 'hard_cut' && !nextItems[nextDefaultId]?.adminEnabled) {
    nextDefaultId = 'hard_cut';
  }

  db.config = {
    ...db.config,
    version: db.config.version + 1,
    defaultTransitionId: nextDefaultId,
    items: nextItems,
    updatedAt: Date.now(),
    updatedBy: actor.displayName,
  };

  appendAudit(
    db,
    actor,
    enabled ? 'bulk_enable' : 'bulk_disable',
    `${enabled ? 'Bật' : 'Tắt'} hàng loạt ${changedCount} hiệu ứng chuyển cảnh`
  );
  saveTransitionDb(db);
  return db.config;
}

export function recordAdminFfmpegCompatibility(
  actor: VerifiedSessionUser,
  supportedXfadeNames: string[],
  coreVersionHint = 'ffmpeg-core.wasm'
): ServerTransitionGovernanceConfig {
  const db = loadTransitionDb();
  const supportedSet = new Set(
    supportedXfadeNames.map((n) => String(n || '').trim().toLowerCase()).filter(Boolean)
  );
  const nextItems = { ...db.config.items };

  for (const seed of SERVER_CANONICAL_TRANSITIONS) {
    const existing = nextItems[seed.id];
    if (!existing) continue;
    if (seed.id === 'hard_cut') {
      nextItems[seed.id] = { ...existing, ffmpegSupported: 'supported' };
      continue;
    }
    const isSup = supportedSet.has(seed.ffmpegIdentifier.toLowerCase());
    nextItems[seed.id] = {
      ...existing,
      ffmpegSupported: isSup ? 'supported' : 'unsupported',
      // Auto-disable unsupported effects from regular user selection
      adminEnabled: isSup ? existing.adminEnabled : false,
    };
  }

  let nextDefaultId = db.config.defaultTransitionId;
  if (nextDefaultId !== 'hard_cut' && !nextItems[nextDefaultId]?.adminEnabled) {
    nextDefaultId = 'hard_cut';
  }

  const supportedCanonicalNames = SERVER_CANONICAL_TRANSITIONS.filter(
    (s) => s.id !== 'hard_cut' && supportedSet.has(s.ffmpegIdentifier)
  ).map((s) => s.ffmpegIdentifier);

  db.config = {
    ...db.config,
    version: db.config.version + 1,
    defaultTransitionId: nextDefaultId,
    ffmpegProbeSummary: {
      probedAt: Date.now(),
      coreVersionHint: String(coreVersionHint || 'ffmpeg-core.wasm').slice(0, 80),
      supportedXfadeCount: supportedCanonicalNames.length,
      supportedXfadeNames: supportedCanonicalNames,
    },
    items: nextItems,
    updatedAt: Date.now(),
    updatedBy: actor.displayName,
  };

  appendAudit(
    db,
    actor,
    'probe_compatibility',
    `Đối chiếu FFmpeg (${supportedCanonicalNames.length}/${SERVER_CANONICAL_TRANSITIONS.length - 1} xfade hỗ trợ)`
  );
  saveTransitionDb(db);
  return db.config;
}

export function resetAdminTransitionConfig(
  actor: VerifiedSessionUser
): ServerTransitionGovernanceConfig {
  const db = loadTransitionDb();
  const prevProbe = db.config.ffmpegProbeSummary;
  const fresh = createInitialTransitionConfig(actor.displayName);

  // Preserve verified FFmpeg compatibility probe state on reset so unsupported filters stay accurately flagged
  if (prevProbe) {
    const supSet = new Set(prevProbe.supportedXfadeNames);
    for (const seed of SERVER_CANONICAL_TRANSITIONS) {
      if (seed.id === 'hard_cut') continue;
      const isSup = supSet.has(seed.ffmpegIdentifier);
      fresh.items[seed.id].ffmpegSupported = isSup ? 'supported' : 'unsupported';
      if (!isSup) fresh.items[seed.id].adminEnabled = false;
    }
    fresh.ffmpegProbeSummary = prevProbe;
  }

  fresh.version = db.config.version + 1;
  db.config = fresh;
  appendAudit(db, actor, 'reset_defaults', 'Khôi phục cấu hình Transition Manager về mặc định');
  saveTransitionDb(db);
  return db.config;
}

/**
 * Validates user-submitted transition selections against the live Admin allowlist & canonical registry.
 * Blocks privilege escalation / raw FFmpeg identifier injection.
 */
export function validateUserTransitionSelection(rawEffectIds: string[]): {
  valid: boolean;
  allowedIds: string[];
  rejected: Array<{ id: string; reason: string }>;
} {
  const db = loadTransitionDb();
  const allowedIds: string[] = [];
  const rejected: Array<{ id: string; reason: string }> = [];

  for (const raw of rawEffectIds) {
    const id = String(raw || '').trim().toLowerCase();
    if (!SERVER_TRANSITION_ID_SET.has(id)) {
      rejected.push({ id: raw, reason: 'UNKNOWN_OR_UNTRUSTED_IDENTIFIER' });
      continue;
    }
    if (id === 'hard_cut') {
      allowedIds.push(id);
      continue;
    }
    const item = db.config.items[id];
    if (!item || !item.adminEnabled) {
      rejected.push({ id, reason: 'DISABLED_BY_ADMIN' });
      continue;
    }
    if (item.ffmpegSupported === 'unsupported') {
      rejected.push({ id, reason: 'UNSUPPORTED_BY_FFMPEG' });
      continue;
    }
    allowedIds.push(id);
  }

  return {
    valid: rejected.length === 0,
    allowedIds,
    rejected,
  };
}
