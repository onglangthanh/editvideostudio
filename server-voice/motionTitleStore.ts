import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { VerifiedSessionUser } from './authStore.ts';
import { getServerDataRootDir } from './serverStorage.ts';

export type ServerMotionTitleCategory =
  | 'documentary'
  | 'drama'
  | 'advertising'
  | 'romantic'
  | 'experimental'
  | 'editorial'
  | 'retro'
  | 'industrial'
  | 'lower_thirds'
  | 'title_sequences'
  | 'opening'
  | 'ending'
  | 'infographics_data'
  | 'quote_statement'
  | 'transitions_section'
  | 'callouts_labels';

export type ServerMotionTitleStatus =
  | 'draft'
  | 'testing'
  | 'in_review'
  | 'approved'
  | 'published'
  | 'archived';

export interface ServerMotionTitleRecord {
  id: string;
  name: string;
  category: ServerMotionTitleCategory;
  status: ServerMotionTitleStatus;
  version: number;
  isFavorite?: boolean;
  updatedAt: string;
  updatedBy?: string;
  [key: string]: unknown;
}

export interface ServerMotionTitleVersion {
  id: string;
  templateId: string;
  version: number;
  note: string;
  savedBy: string;
  createdAt: string;
  snapshot: ServerMotionTitleRecord;
}

export interface ServerMotionTitleAuditLog {
  id: string;
  at: number;
  actorName: string;
  action: string;
  summary: string;
}

interface ServerMotionTitleDb {
  overrides: Record<string, ServerMotionTitleRecord>;
  deletedIds: string[];
  versions: Record<string, ServerMotionTitleVersion[]>;
  auditLogs: ServerMotionTitleAuditLog[];
  updatedAt: number;
}

const DATA_DIR = getServerDataRootDir();
const DB_FILE = path.resolve(DATA_DIR, 'motion-title-templates.json');

const VALID_CATEGORIES = new Set<ServerMotionTitleCategory>([
  'documentary',
  'drama',
  'advertising',
  'romantic',
  'experimental',
  'editorial',
  'retro',
  'industrial',
  'lower_thirds',
  'title_sequences',
  'opening',
  'ending',
  'infographics_data',
  'quote_statement',
  'transitions_section',
  'callouts_labels',
]);

const VALID_STATUSES = new Set<ServerMotionTitleStatus>([
  'draft',
  'testing',
  'in_review',
  'approved',
  'published',
  'archived',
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

function createInitialDb(): ServerMotionTitleDb {
  return {
    overrides: {},
    deletedIds: [],
    versions: {},
    auditLogs: [],
    updatedAt: Date.now(),
  };
}

export function loadMotionTitleDb(): ServerMotionTitleDb {
  ensureDataDir();
  if (!fs.existsSync(DB_FILE)) {
    const init = createInitialDb();
    atomicWriteJson(DB_FILE, init);
    return init;
  }
  try {
    const raw = fs.readFileSync(DB_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ServerMotionTitleDb>;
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
    const init = createInitialDb();
    atomicWriteJson(DB_FILE, init);
    return init;
  }
}

function saveMotionTitleDb(db: ServerMotionTitleDb): void {
  db.updatedAt = Date.now();
  atomicWriteJson(DB_FILE, db);
}

function appendAudit(
  db: ServerMotionTitleDb,
  actor: VerifiedSessionUser,
  action: string,
  summary: string
): void {
  db.auditLogs.unshift({
    id: `mtaud_${crypto.randomUUID().slice(0, 10)}`,
    at: Date.now(),
    actorName: actor.displayName,
    action,
    summary,
  });
  db.auditLogs = db.auditLogs.slice(0, 200);
}

function sanitizeIncomingMotionTitle(
  raw: unknown,
  actor: VerifiedSessionUser,
  prev?: ServerMotionTitleRecord
): ServerMotionTitleRecord {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Dữ liệu Motion Title Template không hợp lệ.');
  }
  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || '').trim();
  if (!id || id.length > 90 || !/^[a-zA-Z0-9_-]+$/.test(id)) {
    throw new Error('Mã ID template không hợp lệ (chỉ dùng chữ, số, _ hoặc -).');
  }
  const name = String(obj.name || prev?.name || id).trim().slice(0, 120);
  if (!name) {
    throw new Error('Tên template không được để trống.');
  }
  const rawCat = String(obj.category || prev?.category || 'lower_thirds') as ServerMotionTitleCategory;
  const category: ServerMotionTitleCategory = VALID_CATEGORIES.has(rawCat)
    ? rawCat
    : 'lower_thirds';
  const rawStatus = String(obj.status || prev?.status || 'draft') as ServerMotionTitleStatus;
  const status: ServerMotionTitleStatus = VALID_STATUSES.has(rawStatus)
    ? rawStatus
    : 'draft';
  const version = Math.max(1, Math.round(Number(obj.version ?? prev?.version ?? 1)));

  if (!Array.isArray(obj.layers)) {
    throw new Error('Template phải có danh sách layers hợp lệ.');
  }

  return {
    ...obj,
    id,
    name,
    category,
    status,
    version,
    isFavorite: Boolean(obj.isFavorite),
    isBuiltIn: Boolean(obj.isBuiltIn),
    updatedAt: new Date().toISOString(),
    updatedBy: actor.displayName,
  };
}

export function getPublicMotionTitlesPayload(): {
  templates: ServerMotionTitleRecord[];
  deletedIds: string[];
  updatedAt: number;
} {
  const db = loadMotionTitleDb();
  const approvedOnly = Object.values(db.overrides).filter(
    (t) => t.status === 'approved' || t.status === 'published'
  );
  return {
    templates: approvedOnly,
    deletedIds: db.deletedIds,
    updatedAt: db.updatedAt,
  };
}

export function getAdminMotionTitlesPayload(): ServerMotionTitleDb {
  return loadMotionTitleDb();
}

export function upsertAdminMotionTitle(
  actor: VerifiedSessionUser,
  rawTemplate: unknown,
  note = 'Cập nhật Motion Title Template',
  bumpVersion = true
): {
  template: ServerMotionTitleRecord;
  versions: ServerMotionTitleVersion[];
} {
  const db = loadMotionTitleDb();
  const rawObj =
    rawTemplate && typeof rawTemplate === 'object'
      ? (rawTemplate as Record<string, unknown>)
      : {};
  const id = String(rawObj.id || '').trim();
  const existing = id ? db.overrides[id] : undefined;

  const next = sanitizeIncomingMotionTitle(rawTemplate, actor, existing);
  if (bumpVersion && existing) {
    next.version = Math.max(existing.version + 1, next.version);
  }

  db.overrides[next.id] = next;
  db.deletedIds = db.deletedIds.filter((d) => d !== next.id);

  const prevVersions = Array.isArray(db.versions[next.id]) ? db.versions[next.id] : [];
  const snap: ServerMotionTitleVersion = {
    id: `mtv_${crypto.randomUUID().slice(0, 10)}`,
    templateId: next.id,
    version: next.version,
    note: String(note || 'Lưu phiên bản').slice(0, 200),
    savedBy: actor.displayName,
    createdAt: new Date().toISOString(),
    snapshot: next,
  };
  db.versions[next.id] = [snap, ...prevVersions].slice(0, 25);

  appendAudit(db, actor, 'save', `Lưu mẫu Motion Title "${next.name}" (v${next.version})`);
  saveMotionTitleDb(db);
  return { template: next, versions: db.versions[next.id] };
}

export function importAdminMotionTitles(
  actor: VerifiedSessionUser,
  rawList: unknown[],
  note = 'Nhập JSON Motion Title'
): ServerMotionTitleRecord[] {
  const db = loadMotionTitleDb();
  const imported: ServerMotionTitleRecord[] = [];
  for (const item of rawList) {
    const rawObj = item && typeof item === 'object' ? (item as Record<string, unknown>) : {};
    const id = String(rawObj.id || '').trim();
    const existing = id ? db.overrides[id] : undefined;
    const next = sanitizeIncomingMotionTitle(item, actor, existing);
    db.overrides[next.id] = next;
    db.deletedIds = db.deletedIds.filter((d) => d !== next.id);
    const prevVersions = Array.isArray(db.versions[next.id]) ? db.versions[next.id] : [];
    db.versions[next.id] = [
      {
        id: `mtv_${crypto.randomUUID().slice(0, 10)}`,
        templateId: next.id,
        version: next.version,
        note: String(note).slice(0, 200),
        savedBy: actor.displayName,
        createdAt: new Date().toISOString(),
        snapshot: next,
      },
      ...prevVersions,
    ].slice(0, 25);
    imported.push(next);
  }
  appendAudit(db, actor, 'import', `Nhập ${imported.length} mẫu Motion Title JSON`);
  saveMotionTitleDb(db);
  return imported;
}

export function deleteAdminMotionTitle(actor: VerifiedSessionUser, templateId: string): void {
  const id = String(templateId || '').trim();
  if (!id) throw new Error('Thiếu mã template cần xóa.');
  const db = loadMotionTitleDb();
  const prevName = db.overrides[id]?.name || id;
  delete db.overrides[id];
  if (!db.deletedIds.includes(id)) {
    db.deletedIds.push(id);
  }
  appendAudit(db, actor, 'delete', `Xóa mẫu Motion Title "${prevName}"`);
  saveMotionTitleDb(db);
}
