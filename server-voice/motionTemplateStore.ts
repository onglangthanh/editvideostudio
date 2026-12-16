import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VerifiedSessionUser } from './authStore.ts';
import { getServerDataRootDir } from './serverStorage.ts';

export type ServerMotionGroup =
  | 'carousel'
  | 'motion_graphics'
  | '3d_motion'
  | 'mixed_presentation';

export type ServerMotionStatus = 'active' | 'testing' | 'draft' | 'disabled';

export interface ServerMotionTemplateRecord {
  id: string;
  code: string;
  name: string;
  group: ServerMotionGroup;
  status: ServerMotionStatus;
  enabled: boolean;
  version: number;
  sortOrder: number;
  updatedAt: number;
  updatedBy?: string;
  [key: string]: unknown;
}

export interface ServerMotionVersionRecord {
  id: string;
  templateId: string;
  version: number;
  note: string;
  createdBy: string;
  createdAt: number;
  snapshot: ServerMotionTemplateRecord;
}

export interface ServerMotionAuditLog {
  id: string;
  at: number;
  actorName: string;
  action: string;
  summary: string;
}

export interface ServerMotionDatabase {
  overrides: Record<string, ServerMotionTemplateRecord>;
  deletedIds: string[];
  versions: Record<string, ServerMotionVersionRecord[]>;
  auditLogs: ServerMotionAuditLog[];
  updatedAt: number;
}

const DATA_DIR = getServerDataRootDir();
const MOTION_DB_FILE = path.resolve(DATA_DIR, 'motion-templates.json');

const VALID_GROUPS = new Set<ServerMotionGroup>([
  'carousel',
  'motion_graphics',
  '3d_motion',
  'mixed_presentation',
]);

const VALID_STATUSES = new Set<ServerMotionStatus>([
  'active',
  'testing',
  'draft',
  'disabled',
]);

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

function createInitialDb(): ServerMotionDatabase {
  return {
    overrides: {},
    deletedIds: [],
    versions: {},
    auditLogs: [],
    updatedAt: Date.now(),
  };
}

export function loadMotionTemplateDb(): ServerMotionDatabase {
  ensureDataDir();
  if (!fs.existsSync(MOTION_DB_FILE)) {
    const initial = createInitialDb();
    atomicWriteJson(MOTION_DB_FILE, initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(MOTION_DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerMotionDatabase>;
    return {
      overrides:
        parsed.overrides && typeof parsed.overrides === 'object' ? parsed.overrides : {},
      deletedIds: Array.isArray(parsed.deletedIds)
        ? parsed.deletedIds.map((x) => String(x || '').trim()).filter(Boolean)
        : [],
      versions:
        parsed.versions && typeof parsed.versions === 'object' ? parsed.versions : {},
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : [],
      updatedAt: Number(parsed.updatedAt) || Date.now(),
    };
  } catch {
    const initial = createInitialDb();
    atomicWriteJson(MOTION_DB_FILE, initial);
    return initial;
  }
}

function saveMotionTemplateDb(db: ServerMotionDatabase): void {
  db.updatedAt = Date.now();
  atomicWriteJson(MOTION_DB_FILE, db);
}

function appendAudit(
  db: ServerMotionDatabase,
  actor: VerifiedSessionUser,
  action: string,
  summary: string
): void {
  db.auditLogs.unshift({
    id: `maud_${crypto.randomUUID().slice(0, 10)}`,
    at: Date.now(),
    actorName: actor.displayName,
    action,
    summary,
  });
  db.auditLogs = db.auditLogs.slice(0, 200);
}

function sanitizeIncomingTemplate(
  raw: unknown,
  actor: VerifiedSessionUser,
  prev?: ServerMotionTemplateRecord
): ServerMotionTemplateRecord {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dữ liệu template Motion không hợp lệ.');
  }
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || '').trim();
  if (!id || id.length > 80 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error('Mã ID template không hợp lệ (chỉ dùng chữ, số, _ hoặc -).');
  }

  const rawGroup = String(obj.group || prev?.group || 'carousel') as ServerMotionGroup;
  const group: ServerMotionGroup = VALID_GROUPS.has(rawGroup) ? rawGroup : 'carousel';

  const rawStatus = String(obj.status || prev?.status || 'draft') as ServerMotionStatus;
  const status: ServerMotionStatus = VALID_STATUSES.has(rawStatus) ? rawStatus : 'draft';

  const name = String(obj.name || prev?.name || id).trim().slice(0, 120);
  if (!name) {
    throw new Error('Tên template không được để trống.');
  }

  const code = String(obj.code || prev?.code || id).trim().slice(0, 24);
  const enabled = Boolean(obj.enabled) && status === 'active';

  const version = Math.max(1, Math.round(Number(obj.version ?? prev?.version ?? 1)));
  const sortOrder = Math.max(1, Math.round(Number(obj.sortOrder ?? prev?.sortOrder ?? 999)));

  return {
    ...obj,
    id,
    code,
    name,
    group,
    status,
    enabled,
    version,
    sortOrder,
    updatedAt: Date.now(),
    updatedBy: actor.displayName,
  };
}

export function getPublicMotionTemplatesPayload(): {
  templates: ServerMotionTemplateRecord[];
  deletedIds: string[];
  updatedAt: number;
} {
  const db = loadMotionTemplateDb();
  const activeOverrides = Object.values(db.overrides)
    .filter((t) => t.status === 'active' && t.enabled === true)
    .sort((a, b) => (a.sortOrder || 999) - (b.sortOrder || 999));

  return {
    templates: activeOverrides,
    deletedIds: db.deletedIds,
    updatedAt: db.updatedAt,
  };
}

export function getAdminMotionTemplatesPayload(): {
  overrides: Record<string, ServerMotionTemplateRecord>;
  deletedIds: string[];
  versions: Record<string, ServerMotionVersionRecord[]>;
  auditLogs: ServerMotionAuditLog[];
  updatedAt: number;
} {
  const db = loadMotionTemplateDb();
  return {
    overrides: db.overrides,
    deletedIds: db.deletedIds,
    versions: db.versions,
    auditLogs: db.auditLogs,
    updatedAt: db.updatedAt,
  };
}

export function upsertAdminMotionTemplate(
  actor: VerifiedSessionUser,
  rawTemplate: unknown,
  note = 'Cập nhật cấu hình Motion Template',
  bumpVersion = true
): {
  template: ServerMotionTemplateRecord;
  versions: ServerMotionVersionRecord[];
} {
  const db = loadMotionTemplateDb();
  const rawObj =
    rawTemplate && typeof rawTemplate === 'object'
      ? (rawTemplate as Record<string, unknown>)
      : {};
  const id = String(rawObj.id || '').trim();
  const existing = id ? db.overrides[id] : undefined;

  const next = sanitizeIncomingTemplate(rawTemplate, actor, existing);
  if (bumpVersion && existing) {
    next.version = Math.max(existing.version + 1, next.version);
  }

  db.overrides[next.id] = next;
  db.deletedIds = db.deletedIds.filter((d) => d !== next.id);

  const prevVersions = Array.isArray(db.versions[next.id]) ? db.versions[next.id] : [];
  const snap: ServerMotionVersionRecord = {
    id: `mv_${crypto.randomUUID().slice(0, 10)}`,
    templateId: next.id,
    version: next.version,
    note: String(note || 'Lưu phiên bản').slice(0, 200),
    createdBy: actor.displayName,
    createdAt: Date.now(),
    snapshot: next,
  };
  db.versions[next.id] = [snap, ...prevVersions].slice(0, 25);

  appendAudit(
    db,
    actor,
    'save_template',
    `Lưu mẫu ${next.code} (${next.name}) · v${next.version} · ${next.status}`
  );
  saveMotionTemplateDb(db);

  return {
    template: next,
    versions: db.versions[next.id],
  };
}

export function toggleAdminMotionTemplate(
  actor: VerifiedSessionUser,
  rawTemplate: unknown,
  enabled: boolean,
  status?: ServerMotionStatus
): ServerMotionTemplateRecord {
  const db = loadMotionTemplateDb();
  const rawObj =
    rawTemplate && typeof rawTemplate === 'object'
      ? (rawTemplate as Record<string, unknown>)
      : {};
  const id = String(rawObj.id || '').trim();
  const existing = id ? db.overrides[id] : undefined;

  const targetStatus: ServerMotionStatus =
    status && VALID_STATUSES.has(status)
      ? status
      : enabled
      ? 'active'
      : 'disabled';
  const effectiveEnabled = targetStatus === 'active' ? Boolean(enabled) : false;

  const next = sanitizeIncomingTemplate(
    {
      ...(existing || {}),
      ...rawObj,
      status: targetStatus,
      enabled: effectiveEnabled,
    },
    actor,
    existing
  );

  db.overrides[next.id] = next;
  db.deletedIds = db.deletedIds.filter((d) => d !== next.id);

  appendAudit(
    db,
    actor,
    effectiveEnabled ? 'enable_template' : 'disable_template',
    `${effectiveEnabled ? 'Phát hành' : 'Chuyển trạng thái'} mẫu ${next.code} (${next.name}) → ${next.status}`
  );
  saveMotionTemplateDb(db);
  return next;
}

export function reorderAdminMotionTemplates(
  actor: VerifiedSessionUser,
  items: Array<{ id: string; sortOrder: number; group?: ServerMotionGroup }>
): Record<string, ServerMotionTemplateRecord> {
  const db = loadMotionTemplateDb();
  for (const row of items) {
    const id = String(row.id || '').trim();
    if (!id || !db.overrides[id]) continue;
    const prev = db.overrides[id];
    db.overrides[id] = {
      ...prev,
      sortOrder: Math.max(1, Math.round(Number(row.sortOrder) || prev.sortOrder)),
      group: row.group && VALID_GROUPS.has(row.group) ? row.group : prev.group,
      updatedAt: Date.now(),
      updatedBy: actor.displayName,
    };
  }
  appendAudit(
    db,
    actor,
    'reorder_templates',
    `Cập nhật thứ tự hiển thị ${items.length} mẫu Motion`
  );
  saveMotionTemplateDb(db);
  return db.overrides;
}

export function deleteAdminMotionTemplate(
  actor: VerifiedSessionUser,
  id: string
): void {
  const cleanId = String(id || '').trim();
  if (!cleanId) {
    throw new Error('Thiếu mã mẫu cần xóa.');
  }
  const db = loadMotionTemplateDb();
  const removedName = db.overrides[cleanId]?.name || cleanId;
  delete db.overrides[cleanId];
  delete db.versions[cleanId];
  if (!db.deletedIds.includes(cleanId)) {
    db.deletedIds.push(cleanId);
  }
  appendAudit(db, actor, 'delete_template', `Xóa mẫu Motion ${removedName} (${cleanId})`);
  saveMotionTemplateDb(db);
}

export function importAdminMotionTemplates(
  actor: VerifiedSessionUser,
  templates: unknown[],
  note = 'Nhập cấu hình JSON từ Admin'
): ServerMotionTemplateRecord[] {
  const db = loadMotionTemplateDb();
  const imported: ServerMotionTemplateRecord[] = [];
  for (const raw of templates) {
    const rawObj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const id = String(rawObj.id || '').trim();
    const existing = id ? db.overrides[id] : undefined;
    const next = sanitizeIncomingTemplate(raw, actor, existing);
    if (existing) {
      next.version = Math.max(existing.version + 1, next.version);
    }
    db.overrides[next.id] = next;
    db.deletedIds = db.deletedIds.filter((d) => d !== next.id);
    const prevVersions = Array.isArray(db.versions[next.id]) ? db.versions[next.id] : [];
    db.versions[next.id] = [
      {
        id: `mv_${crypto.randomUUID().slice(0, 10)}`,
        templateId: next.id,
        version: next.version,
        note: String(note || 'Nhập JSON').slice(0, 200),
        createdBy: actor.displayName,
        createdAt: Date.now(),
        snapshot: next,
      },
      ...prevVersions,
    ].slice(0, 25);
    imported.push(next);
  }
  appendAudit(
    db,
    actor,
    'import_json',
    `Nhập ${imported.length} mẫu Motion từ JSON (${note})`
  );
  saveMotionTemplateDb(db);
  return imported;
}
