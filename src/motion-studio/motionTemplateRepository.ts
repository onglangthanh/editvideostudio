import {
  deleteMotionTemplateFromDb,
  deleteMotionTemplateVersionsFromDb,
  listMotionTemplateVersionsFromDb,
  listMotionTemplatesFromDb,
  loadAuthMetaValue,
  saveAuthMetaValue,
  saveMotionTemplateToDb,
  saveMotionTemplateVersionToDb,
  saveMotionTemplatesBatchToDb,
} from '../project-manager/indexedDbStorage';
import {
  assertAdminAuthorized,
  getBackendAuthHeaders,
  getStudioSessionInfo,
} from '../template-studio/templateRepository';
import { MOTION_CATALOG_60 } from './motionCatalog60';
import { validateMotionTemplate, validateMotionTemplateJsonImport } from './motionValidator';
import {
  MOTION_GROUP_META,
  MotionTemplateDefinition,
  MotionTemplateStatus,
  MotionTemplateVersionSnapshot,
  normalizeMotionTemplate,
} from './types';

const DELETED_IDS_META_KEY = 'motionStudioDeletedIds_v1';
const motionListeners = new Set<() => void>();

let motionOverrideMap = new Map<string, MotionTemplateDefinition>();
let motionDeletedIdsSet = new Set<string>();
let motionRepoInitialized = false;
let motionInitPromise: Promise<void> | null = null;

export function subscribeMotionTemplates(listener: () => void): () => void {
  motionListeners.add(listener);
  return () => {
    motionListeners.delete(listener);
  };
}

function notifyMotionTemplates(): void {
  for (const fn of motionListeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export async function initializeMotionTemplateRepository(
  forceRefresh = false
): Promise<void> {
  if (motionRepoInitialized && !forceRefresh) return;
  if (motionInitPromise && !forceRefresh) return motionInitPromise;

  motionInitPromise = (async () => {
    let deletedIds = await loadDeletedCatalogIds();
    const nextMap = new Map<string, MotionTemplateDefinition>();

    try {
      const rawLocal = await listMotionTemplatesFromDb<MotionTemplateDefinition>();
      for (const r of rawLocal) {
        if (r?.id) {
          const norm = normalizeMotionTemplate(r);
          nextMap.set(norm.id, norm);
        }
      }
    } catch {
      // ignore IndexedDB error
    }

    try {
      const sess = getStudioSessionInfo();
      if (sess.isAdmin) {
        const res = await fetch('/api/motion-templates/admin', {
          method: 'GET',
          credentials: 'include',
          headers: getBackendAuthHeaders(),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            overrides?: Record<string, MotionTemplateDefinition>;
            deletedIds?: string[];
          };
          if (Array.isArray(data.deletedIds)) {
            deletedIds = Array.from(new Set(data.deletedIds));
            await saveDeletedCatalogIds(deletedIds);
          }
          if (data.overrides && typeof data.overrides === 'object') {
            const serverList = Object.values(data.overrides).map((t) =>
              normalizeMotionTemplate(t)
            );
            for (const s of serverList) {
              const existing = nextMap.get(s.id);
              if (!existing || s.updatedAt >= existing.updatedAt) {
                nextMap.set(s.id, s);
              }
            }
            if (serverList.length > 0) {
              await saveMotionTemplatesBatchToDb(serverList).catch(() => {});
            }
          }
        }
      } else {
        const res = await fetch('/api/motion-templates/public', {
          method: 'GET',
          credentials: 'include',
        });
        if (res.ok) {
          const data = (await res.json()) as {
            templates?: MotionTemplateDefinition[];
            deletedIds?: string[];
          };
          if (Array.isArray(data.deletedIds)) {
            deletedIds = Array.from(new Set([...deletedIds, ...data.deletedIds]));
          }
          if (Array.isArray(data.templates)) {
            for (const raw of data.templates) {
              if (raw?.id) {
                const s = normalizeMotionTemplate(raw);
                nextMap.set(s.id, s);
              }
            }
          }
        }
      }
    } catch {
      // Fallback cleanly to offline IndexedDB + catalog
    }

    motionOverrideMap = nextMap;
    motionDeletedIdsSet = new Set(deletedIds);
    motionRepoInitialized = true;
    notifyMotionTemplates();
  })();

  try {
    await motionInitPromise;
  } finally {
    motionInitPromise = null;
  }
}

export function getAllMotionTemplatesSync(
  includeUnapproved = false
): MotionTemplateDefinition[] {
  const all = mergeCatalogWithRecords(
    MOTION_CATALOG_60,
    Array.from(motionOverrideMap.values()),
    Array.from(motionDeletedIdsSet)
  );
  if (includeUnapproved) return all;
  return all.filter((tpl) => tpl.status === 'active' && tpl.enabled === true);
}

export function getMotionTemplateByIdSync(
  id: string
): MotionTemplateDefinition | undefined {
  if (!id || motionDeletedIdsSet.has(id)) return undefined;
  const ov = motionOverrideMap.get(id);
  if (ov) return ov;
  const base = MOTION_CATALOG_60.find((m) => m.id === id);
  return base ? normalizeMotionTemplate(base) : undefined;
}

async function loadDeletedCatalogIds(): Promise<string[]> {
  const stored = await loadAuthMetaValue<string[]>(DELETED_IDS_META_KEY).catch(() => null);
  return Array.isArray(stored) ? stored : [];
}

async function saveDeletedCatalogIds(ids: string[]): Promise<void> {
  await saveAuthMetaValue(DELETED_IDS_META_KEY, Array.from(new Set(ids))).catch(() => {});
}

function mergeCatalogWithRecords(
  catalog: MotionTemplateDefinition[],
  localOrServerOverrides: MotionTemplateDefinition[],
  deletedIds: string[]
): MotionTemplateDefinition[] {
  const deletedSet = new Set(deletedIds);
  const byId = new Map<string, MotionTemplateDefinition>();

  for (const item of catalog) {
    if (!deletedSet.has(item.id)) {
      byId.set(item.id, normalizeMotionTemplate(item));
    }
  }

  for (const raw of localOrServerOverrides) {
    if (!raw?.id || deletedSet.has(raw.id)) continue;
    const base = byId.get(raw.id);
    if (
      base &&
      (raw.version ?? 1) < base.version &&
      raw.updatedBy === 'Hệ thống Thiện Linh'
    ) {
      continue;
    }
    const merged = normalizeMotionTemplate({
      ...(base || {}),
      ...raw,
      id: raw.id,
      isSystemCatalog: base?.isSystemCatalog ?? raw.isSystemCatalog,
    });
    byId.set(merged.id, merged);
  }

  return Array.from(byId.values()).sort(
    (a, b) => a.sortOrder - b.sortOrder || a.code.localeCompare(b.code)
  );
}

/**
 * Public query for normal users:
 * Returns ONLY templates that are strictly `status === 'active' && enabled === true`
 * and pass schema validation. Draft/incomplete templates are NEVER exposed as exportable.
 */
export async function listPublicActiveMotionTemplates(): Promise<MotionTemplateDefinition[]> {
  let localRows: MotionTemplateDefinition[] = [];
  let deletedIds = await loadDeletedCatalogIds();

  try {
    const rawLocal = await listMotionTemplatesFromDb<MotionTemplateDefinition>();
    localRows = rawLocal.map((r) => normalizeMotionTemplate(r));
  } catch {
    localRows = [];
  }

  // Sync latest public overrides from Express backend if available
  try {
    const res = await fetch('/api/motion-templates/public', {
      method: 'GET',
      credentials: 'include',
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        templates?: MotionTemplateDefinition[];
        deletedIds?: string[];
      };
      if (Array.isArray(data.deletedIds)) {
        deletedIds = Array.from(new Set([...deletedIds, ...data.deletedIds]));
      }
      if (Array.isArray(data.templates) && data.templates.length > 0) {
        const normalizedServer = data.templates.map((t) => normalizeMotionTemplate(t));
        const map = new Map<string, MotionTemplateDefinition>();
        for (const r of localRows) map.set(r.id, r);
        for (const s of normalizedServer) map.set(s.id, s);
        localRows = Array.from(map.values());
      }
    }
  } catch {
    // Offline/client-only fallback continues with IndexedDB + catalog
  }

  for (const r of localRows) {
    if (r?.id) motionOverrideMap.set(r.id, r);
  }
  motionDeletedIdsSet = new Set(deletedIds);
  motionRepoInitialized = true;

  const all = mergeCatalogWithRecords(MOTION_CATALOG_60, localRows, deletedIds);
  return all.filter((tpl) => {
    if (tpl.status !== 'active' || tpl.enabled !== true) return false;
    const validation = validateMotionTemplate(tpl);
    return validation.canPublish;
  });
}

/**
 * Admin-only query: returns all 60+ templates (active, testing, draft, disabled) merged with server + IndexedDB.
 */
export async function listAllMotionTemplatesForAdmin(): Promise<MotionTemplateDefinition[]> {
  await assertAdminAuthorized();
  let localRows: MotionTemplateDefinition[] = [];
  let deletedIds = await loadDeletedCatalogIds();

  try {
    const rawLocal = await listMotionTemplatesFromDb<MotionTemplateDefinition>();
    localRows = rawLocal.map((r) => normalizeMotionTemplate(r));
  } catch {
    localRows = [];
  }

  try {
    const res = await fetch('/api/motion-templates/admin', {
      method: 'GET',
      credentials: 'include',
      headers: getBackendAuthHeaders(),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        overrides?: Record<string, MotionTemplateDefinition>;
        deletedIds?: string[];
      };
      if (Array.isArray(data.deletedIds)) {
        deletedIds = data.deletedIds;
        await saveDeletedCatalogIds(deletedIds);
      }
      if (data.overrides && typeof data.overrides === 'object') {
        const serverList = Object.values(data.overrides).map((t) =>
          normalizeMotionTemplate(t)
        );
        if (serverList.length > 0) {
          await saveMotionTemplatesBatchToDb(serverList).catch(() => {});
          const map = new Map<string, MotionTemplateDefinition>();
          for (const l of localRows) map.set(l.id, l);
          for (const s of serverList) {
            const existing = map.get(s.id);
            if (!existing || s.updatedAt >= existing.updatedAt) {
              map.set(s.id, s);
            }
          }
          localRows = Array.from(map.values());
        }
      }
    }
  } catch {
    // Fallback to IndexedDB
  }

  return mergeCatalogWithRecords(MOTION_CATALOG_60, localRows, deletedIds);
}

export async function saveAdminMotionTemplate(
  rawTemplate: MotionTemplateDefinition,
  note = 'Cập nhật cấu hình mẫu',
  bumpVersion = true
): Promise<MotionTemplateDefinition> {
  await assertAdminAuthorized();
  const sess = getStudioSessionInfo();
  const currentList = await listAllMotionTemplatesForAdmin();
  const prev = currentList.find((t) => t.id === rawTemplate.id);

  let next = normalizeMotionTemplate({
    ...rawTemplate,
    version:
      bumpVersion && prev ? Math.max(prev.version + 1, rawTemplate.version) : rawTemplate.version,
    updatedAt: Date.now(),
    updatedBy: sess.operatorName || 'Admin',
  });

  if (next.status === 'active') {
    const check = validateMotionTemplate(next, currentList);
    if (!check.canPublish) {
      throw new Error(check.errors[0]?.message || 'Mẫu chưa đạt điều kiện phát hành.');
    }
  }

  try {
    const res = await fetch('/api/motion-templates/admin/save', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({ template: next, note, bumpVersion }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        template?: MotionTemplateDefinition;
      };
      if (data.template) {
        next = normalizeMotionTemplate(data.template);
      }
    }
  } catch {
    // Offline fallback saves locally in IndexedDB
  }

  const deletedIds = (await loadDeletedCatalogIds()).filter((id) => id !== next.id);
  await saveDeletedCatalogIds(deletedIds);
  await saveMotionTemplateToDb(next);
  motionOverrideMap.set(next.id, next);
  motionDeletedIdsSet.delete(next.id);
  motionRepoInitialized = true;

  const snapshot: MotionTemplateVersionSnapshot = {
    id: `mv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    templateId: next.id,
    version: next.version,
    note,
    createdBy: sess.operatorName || 'Admin',
    createdAt: Date.now(),
    snapshot: next,
  };
  await saveMotionTemplateVersionToDb(snapshot).catch(() => {});
  notifyMotionTemplates();
  return next;
}

export async function toggleAdminMotionTemplateStatus(
  template: MotionTemplateDefinition,
  enabled: boolean,
  status?: MotionTemplateStatus
): Promise<MotionTemplateDefinition> {
  await assertAdminAuthorized();
  const sess = getStudioSessionInfo();
  const targetStatus: MotionTemplateStatus = status ?? (enabled ? 'active' : 'disabled');
  const next = normalizeMotionTemplate({
    ...template,
    status: targetStatus,
    enabled: targetStatus === 'active' ? enabled : false,
    updatedAt: Date.now(),
    updatedBy: sess.operatorName || 'Admin',
  });

  if (next.status === 'active' && next.enabled) {
    const check = validateMotionTemplate(next);
    if (!check.canPublish) {
      throw new Error(check.errors[0]?.message || 'Mẫu chưa hợp lệ để phát hành.');
    }
  }

  try {
    const res = await fetch('/api/motion-templates/admin/toggle', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({
        template: next,
        enabled: next.enabled,
        status: next.status,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        template?: MotionTemplateDefinition;
      };
      if (data.template) {
        const synced = normalizeMotionTemplate(data.template);
        await saveMotionTemplateToDb(synced);
        motionOverrideMap.set(synced.id, synced);
        notifyMotionTemplates();
        return synced;
      }
    }
  } catch {
    // fallback local
  }

  await saveMotionTemplateToDb(next);
  motionOverrideMap.set(next.id, next);
  notifyMotionTemplates();
  return next;
}

export async function deleteAdminMotionTemplate(templateId: string): Promise<void> {
  await assertAdminAuthorized();
  try {
    await fetch(`/api/motion-templates/admin/${encodeURIComponent(templateId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: getBackendAuthHeaders(),
    });
  } catch {
    // fallback local
  }
  await deleteMotionTemplateFromDb(templateId).catch(() => {});
  await deleteMotionTemplateVersionsFromDb(templateId).catch(() => {});
  const deleted = await loadDeletedCatalogIds();
  await saveDeletedCatalogIds([...deleted, templateId]);
  motionOverrideMap.delete(templateId);
  motionDeletedIdsSet.add(templateId);
  notifyMotionTemplates();
}

export async function listMotionTemplateVersions(
  templateId: string
): Promise<MotionTemplateVersionSnapshot[]> {
  await assertAdminAuthorized();
  const local = await listMotionTemplateVersionsFromDb<MotionTemplateVersionSnapshot>(
    templateId
  ).catch(() => []);

  try {
    const res = await fetch('/api/motion-templates/admin', {
      method: 'GET',
      credentials: 'include',
      headers: getBackendAuthHeaders(),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        versions?: Record<string, MotionTemplateVersionSnapshot[]>;
      };
      const serverVers = data.versions?.[templateId];
      if (Array.isArray(serverVers) && serverVers.length > 0) {
        const map = new Map<string, MotionTemplateVersionSnapshot>();
        for (const v of [...local, ...serverVers]) {
          map.set(v.id, {
            ...v,
            snapshot: normalizeMotionTemplate(v.snapshot),
          });
        }
        return Array.from(map.values()).sort(
          (a, b) => b.version - a.version || b.createdAt - a.createdAt
        );
      }
    }
  } catch {
    // ignore
  }
  return local;
}

export async function restoreMotionTemplateVersion(
  snap: MotionTemplateVersionSnapshot
): Promise<MotionTemplateDefinition> {
  return saveAdminMotionTemplate(
    {
      ...snap.snapshot,
      updatedAt: Date.now(),
    },
    `Khôi phục từ phiên bản v${snap.version}`,
    true
  );
}

export async function importMotionTemplatesFromJson(
  rawJson: unknown
): Promise<MotionTemplateDefinition[]> {
  await assertAdminAuthorized();
  const parsed = validateMotionTemplateJsonImport(rawJson);
  if (!parsed.ok) {
    throw new Error(parsed.error);
  }
  const sess = getStudioSessionInfo();
  const normalizedItems = parsed.items.map((item, idx) => {
    const rawId = String(item.id || `mot_${String(item.code || idx).toLowerCase()}`).replace(
      /[^a-zA-Z0-9_-]/g,
      '_'
    );
    return normalizeMotionTemplate({
      ...item,
      id: rawId,
      updatedAt: Date.now(),
      updatedBy: sess.operatorName || 'Admin',
    });
  });

  try {
    const res = await fetch('/api/motion-templates/admin/import', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({
        templates: normalizedItems,
        note: `Nhập ${normalizedItems.length} mẫu JSON`,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { templates?: MotionTemplateDefinition[] };
      if (Array.isArray(data.templates)) {
        const synced = data.templates.map((t) => normalizeMotionTemplate(t));
        await saveMotionTemplatesBatchToDb(synced);
        for (const s of synced) {
          motionOverrideMap.set(s.id, s);
          motionDeletedIdsSet.delete(s.id);
        }
        notifyMotionTemplates();
        return synced;
      }
    }
  } catch {
    // fallback local
  }

  await saveMotionTemplatesBatchToDb(normalizedItems);
  for (const s of normalizedItems) {
    motionOverrideMap.set(s.id, s);
    motionDeletedIdsSet.delete(s.id);
  }
  notifyMotionTemplates();
  return normalizedItems;
}

export function exportMotionTemplateJsonString(
  templates: MotionTemplateDefinition | MotionTemplateDefinition[]
): string {
  if (Array.isArray(templates)) {
    return JSON.stringify(
      {
        schema: 'thien-linh-motion-studio-v1',
        exportedAt: new Date().toISOString(),
        count: templates.length,
        templates,
      },
      null,
      2
    );
  }
  return JSON.stringify(templates, null, 2);
}

const thumbCache = new Map<string, string>();

function buildArchetypePreviewSvg(
  archetype: string,
  group: MotionTemplateDefinition['group'],
  secondaryColor: string,
  accentColor: string,
  textColor: string
): string {
  switch (archetype) {
    case 'vertical_ribbon':
      return `
        <line x1="66" y1="28" x2="66" y2="152" stroke="${accentColor}" stroke-opacity="0.4" stroke-width="1.5"/>
        <rect x="78" y="28" width="92" height="58" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="1.6"/>
        <rect x="78" y="94" width="92" height="58" rx="6" fill="${secondaryColor}" fill-opacity="0.7" stroke="${accentColor}" stroke-opacity="0.5"/>
        <rect x="188" y="54" width="110" height="12" rx="3" fill="${accentColor}"/>
        <rect x="188" y="76" width="88" height="8" rx="3" fill="${textColor}" fill-opacity="0.6"/>
      `;
    case 'stacked_polaroid':
      return `
        <g transform="translate(86,44) rotate(-10)">
          <rect width="74" height="88" rx="4" fill="#F8FAFC" fill-opacity="0.9"/>
          <rect x="6" y="6" width="62" height="60" fill="${secondaryColor}"/>
        </g>
        <g transform="translate(154,40) rotate(8)">
          <rect width="78" height="92" rx="4" fill="#FFFFFF" stroke="${accentColor}" stroke-width="1.5"/>
          <rect x="7" y="7" width="64" height="62" fill="${accentColor}" fill-opacity="0.32"/>
          <line x1="12" y1="79" x2="48" y2="79" stroke="${secondaryColor}" stroke-width="3"/>
        </g>
      `;
    case 'coverflow_deck':
      return `
        <polygon points="32,54 88,44 88,128 32,118" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.45"/>
        <polygon points="288,54 232,44 232,128 288,118" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.45"/>
        <rect x="102" y="34" width="116" height="96" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2.2"/>
        <rect x="108" y="133" width="104" height="16" rx="4" fill="${accentColor}" fill-opacity="0.12"/>
      `;
    case 'dual_marquee':
      return `
        <rect x="18" y="34" width="76" height="42" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
        <rect x="106" y="34" width="76" height="42" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
        <rect x="194" y="34" width="76" height="42" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
        <rect x="74" y="84" width="172" height="14" rx="4" fill="${accentColor}" fill-opacity="0.25"/>
        <rect x="52" y="106" width="76" height="42" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
        <rect x="140" y="106" width="76" height="42" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
        <rect x="228" y="106" width="76" height="42" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
      `;
    case 'filmstrip_drift':
      return `
        <rect x="16" y="42" width="288" height="94" rx="4" fill="#0B0C0E" stroke="${accentColor}" stroke-opacity="0.6"/>
        <rect x="26" y="47" width="10" height="6" rx="1" fill="${textColor}" fill-opacity="0.55"/>
        <rect x="54" y="47" width="10" height="6" rx="1" fill="${textColor}" fill-opacity="0.55"/>
        <rect x="82" y="47" width="10" height="6" rx="1" fill="${textColor}" fill-opacity="0.55"/>
        <rect x="110" y="47" width="10" height="6" rx="1" fill="${textColor}" fill-opacity="0.55"/>
        <rect x="190" y="47" width="10" height="6" rx="1" fill="${textColor}" fill-opacity="0.55"/>
        <rect x="218" y="47" width="10" height="6" rx="1" fill="${textColor}" fill-opacity="0.55"/>
        <rect x="26" y="59" width="84" height="60" rx="2" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.4"/>
        <rect x="118" y="59" width="84" height="60" rx="2" fill="${accentColor}" fill-opacity="0.22" stroke="${accentColor}"/>
        <rect x="210" y="59" width="84" height="60" rx="2" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.4"/>
      `;
    case 'radial_wheel':
      return `
        <circle cx="160" cy="148" r="88" fill="none" stroke="${accentColor}" stroke-opacity="0.35" stroke-dasharray="5 4"/>
        <rect x="64" y="72" width="48" height="58" rx="6" transform="rotate(-22 88 101)" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.5"/>
        <rect x="208" y="72" width="48" height="58" rx="6" transform="rotate(22 232 101)" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.5"/>
        <rect x="128" y="38" width="64" height="82" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2.2"/>
        <polygon points="160,30 155,20 165,20" fill="${accentColor}"/>
      `;
    case 'accordion_slide':
      return `
        <rect x="26" y="40" width="38" height="100" rx="4" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.4"/>
        <rect x="70" y="40" width="128" height="100" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
        <rect x="204" y="40" width="38" height="100" rx="4" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.4"/>
        <rect x="248" y="40" width="38" height="100" rx="4" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.4"/>
      `;
    case 'diagonal_conveyor':
      return `
        <g transform="rotate(-18 160 90)">
          <rect x="20" y="36" width="76" height="44" rx="5" fill="${secondaryColor}" stroke="${accentColor}"/>
          <rect x="108" y="36" width="76" height="44" rx="5" fill="${accentColor}" fill-opacity="0.25" stroke="${accentColor}"/>
          <rect x="196" y="36" width="76" height="44" rx="5" fill="${secondaryColor}" stroke="${accentColor}"/>
          <rect x="50" y="92" width="76" height="44" rx="5" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
          <rect x="138" y="92" width="76" height="44" rx="5" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.6"/>
        </g>
      `;
    case 'swiss_grid':
      return `
        <line x1="160" y1="30" x2="160" y2="148" stroke="${accentColor}" stroke-opacity="0.5"/>
        <line x1="24" y1="89" x2="296" y2="89" stroke="${accentColor}" stroke-opacity="0.5"/>
        <rect x="30" y="34" width="120" height="48" fill="${secondaryColor}" stroke="${accentColor}"/>
        <text x="174" y="74" fill="${accentColor}" font-family="sans-serif" font-size="34" font-weight="900">01</text>
        <rect x="170" y="96" width="118" height="46" fill="${accentColor}" fill-opacity="0.22" stroke="${accentColor}"/>
        <rect x="32" y="102" width="102" height="10" fill="${textColor}" fill-opacity="0.8"/>
      `;
    case 'neon_pulse':
      return `
        <circle cx="160" cy="88" r="56" fill="none" stroke="${accentColor}" stroke-opacity="0.35" stroke-width="2"/>
        <circle cx="160" cy="88" r="44" fill="none" stroke="${accentColor}" stroke-opacity="0.7" stroke-width="2"/>
        <circle cx="160" cy="88" r="34" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2.5"/>
      `;
    case 'metric_bar':
      return `
        <rect x="26" y="42" width="118" height="96" rx="8" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="160" y="50" width="132" height="10" rx="5" fill="${textColor}" fill-opacity="0.18"/>
        <rect x="160" y="50" width="108" height="10" rx="5" fill="${accentColor}"/>
        <rect x="160" y="78" width="132" height="10" rx="5" fill="${textColor}" fill-opacity="0.18"/>
        <rect x="160" y="78" width="90" height="10" rx="5" fill="${accentColor}"/>
        <rect x="160" y="106" width="132" height="10" rx="5" fill="${textColor}" fill-opacity="0.18"/>
        <rect x="160" y="106" width="120" height="10" rx="5" fill="${accentColor}"/>
      `;
    case 'blueprint_specs':
      return `
        <rect x="44" y="42" width="232" height="94" fill="none" stroke="${accentColor}" stroke-opacity="0.65" stroke-dasharray="4 3"/>
        <line x1="44" y1="34" x2="276" y2="34" stroke="${accentColor}" stroke-width="1"/>
        <line x1="94" y1="42" x2="94" y2="136" stroke="${accentColor}" stroke-opacity="0.85" stroke-width="2"/>
        <rect x="76" y="52" width="168" height="74" fill="${secondaryColor}" fill-opacity="0.75" stroke="${accentColor}"/>
      `;
    case 'poster_stack':
      return `
        <text x="20" y="64" fill="${accentColor}" fill-opacity="0.35" font-family="sans-serif" font-size="28" font-weight="900">POSTER</text>
        <text x="150" y="138" fill="${accentColor}" fill-opacity="0.35" font-family="sans-serif" font-size="28" font-weight="900">STACK</text>
        <rect x="108" y="38" width="104" height="102" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
      `;
    case 'cube_spin_3d':
      return `
        <polygon points="160,34 222,64 160,94 98,64" fill="${accentColor}" fill-opacity="0.28" stroke="${accentColor}" stroke-width="1.8"/>
        <polygon points="98,64 160,94 160,148 98,118" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="1.8"/>
        <polygon points="222,64 160,94 160,148 222,118" fill="${secondaryColor}" fill-opacity="0.7" stroke="${accentColor}" stroke-width="1.8"/>
      `;
    case 'helix_spiral_3d':
      return `
        <path d="M90,138 C140,120 180,104 220,86 C180,70 140,56 100,40" fill="none" stroke="${accentColor}" stroke-width="2"/>
        <rect x="82" y="114" width="38" height="28" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="196" y="72" width="42" height="32" rx="4" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="1.8"/>
        <rect x="92" y="32" width="38" height="28" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
      `;
    case 'depth_corridor_3d':
      return `
        <line x1="20" y1="30" x2="128" y2="68" stroke="${accentColor}" stroke-opacity="0.4"/>
        <line x1="300" y1="30" x2="192" y2="68" stroke="${accentColor}" stroke-opacity="0.4"/>
        <line x1="20" y1="150" x2="128" y2="112" stroke="${accentColor}" stroke-opacity="0.4"/>
        <line x1="300" y1="150" x2="192" y2="112" stroke="${accentColor}" stroke-opacity="0.4"/>
        <polygon points="34,42 96,58 96,122 34,138" fill="${secondaryColor}" stroke="${accentColor}"/>
        <polygon points="286,42 224,58 224,122 286,138" fill="${secondaryColor}" stroke="${accentColor}"/>
      `;
    case 'page_turn_3d':
      return `
        <rect x="64" y="42" width="94" height="96" rx="3" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="162" y="42" width="94" height="96" rx="3" fill="${secondaryColor}" stroke="${accentColor}"/>
        <path d="M160,42 C188,28 214,34 236,54 L236,134 C214,124 188,124 160,138 Z" fill="${accentColor}" fill-opacity="0.28" stroke="${accentColor}" stroke-width="1.8"/>
      `;
    case 'pedestal_stage_3d':
      return `
        <polygon points="160,22 104,132 216,132" fill="${accentColor}" fill-opacity="0.14"/>
        <rect x="122" y="42" width="76" height="76" rx="4" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
        <ellipse cx="160" cy="132" rx="52" ry="11" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="1.5"/>
      `;
    case 'mirror_floor_3d':
      return `
        <line x1="20" y1="106" x2="300" y2="106" stroke="${accentColor}" stroke-opacity="0.55"/>
        <rect x="52" y="42" width="58" height="60" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="126" y="34" width="68" height="68" rx="4" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
        <rect x="210" y="42" width="58" height="60" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="126" y="108" width="68" height="32" rx="4" fill="${accentColor}" fill-opacity="0.16"/>
      `;
    case 'constellation_3d':
      return `
        <ellipse cx="160" cy="90" rx="94" ry="38" fill="none" stroke="${accentColor}" stroke-opacity="0.45" transform="rotate(-14 160 90)"/>
        <rect x="126" y="48" width="68" height="82" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2.2"/>
        <rect x="44" y="62" width="38" height="44" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="236" y="68" width="38" height="44" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
      `;
    case 'before_after_split':
      return `
        <rect x="44" y="38" width="116" height="104" rx="4" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="160" y="38" width="116" height="104" rx="4" fill="${accentColor}" fill-opacity="0.22" stroke="${accentColor}"/>
        <line x1="160" y1="30" x2="160" y2="148" stroke="${accentColor}" stroke-width="2.5"/>
        <circle cx="160" cy="90" r="12" fill="${accentColor}"/>
      `;
    case 'bento_board':
      return `
        <rect x="28" y="36" width="114" height="58" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="1.8"/>
        <rect x="150" y="36" width="142" height="58" rx="8" fill="${accentColor}" fill-opacity="0.22" stroke="${accentColor}"/>
        <rect x="28" y="102" width="84" height="44" rx="8" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="120" y="102" width="84" height="44" rx="8" fill="${secondaryColor}" stroke="${accentColor}"/>
        <rect x="212" y="102" width="80" height="44" rx="8" fill="${secondaryColor}" stroke="${accentColor}"/>
      `;
    case 'timeline_milestone':
      return `
        <line x1="28" y1="126" x2="292" y2="126" stroke="${accentColor}" stroke-width="2"/>
        <circle cx="72" cy="126" r="6" fill="${accentColor}"/>
        <circle cx="160" cy="126" r="8" fill="${accentColor}"/>
        <circle cx="248" cy="126" r="6" fill="${accentColor}"/>
        <rect x="40" y="54" width="66" height="56" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.5"/>
        <rect x="122" y="42" width="76" height="68" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
        <rect x="214" y="54" width="66" height="56" rx="6" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.5"/>
      `;
    case 'perspective_split_3d':
      return `
        <rect x="26" y="48" width="110" height="14" rx="3" fill="${accentColor}"/>
        <rect x="26" y="72" width="96" height="9" rx="2" fill="${textColor}" fill-opacity="0.7"/>
        <rect x="26" y="88" width="76" height="9" rx="2" fill="${textColor}" fill-opacity="0.4"/>
        <polygon points="172,46 276,34 276,136 172,126" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
      `;
    default:
      break;
  }

  if (group === '3d_motion') {
    return `
      <ellipse cx="160" cy="112" rx="92" ry="32" fill="none" stroke="${accentColor}" stroke-opacity="0.4" stroke-width="1.5" stroke-dasharray="4 4"/>
      <g transform="translate(56,64) rotate(-8)">
        <rect width="58" height="76" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.55" stroke-width="1.5"/>
        <rect x="6" y="6" width="46" height="44" rx="4" fill="${accentColor}" fill-opacity="0.22"/>
      </g>
      <g transform="translate(206,68) rotate(8)">
        <rect width="58" height="76" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.55" stroke-width="1.5"/>
        <rect x="6" y="6" width="46" height="44" rx="4" fill="${accentColor}" fill-opacity="0.22"/>
      </g>
      <g transform="translate(122,42)">
        <rect width="76" height="102" rx="10" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2.5"/>
        <rect x="8" y="8" width="60" height="62" rx="6" fill="${accentColor}" fill-opacity="0.34"/>
        <circle cx="38" cy="39" r="14" fill="${accentColor}" fill-opacity="0.45"/>
      </g>
    `;
  }
  if (group === 'motion_graphics') {
    return `
      <rect x="28" y="42" width="128" height="96" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.5" stroke-width="1.5"/>
      <rect x="168" y="42" width="124" height="14" rx="4" fill="${accentColor}"/>
      <rect x="168" y="66" width="108" height="10" rx="3" fill="${textColor}" fill-opacity="0.75"/>
      <rect x="168" y="84" width="84" height="10" rx="3" fill="${textColor}" fill-opacity="0.45"/>
      <rect x="168" y="108" width="68" height="22" rx="6" fill="${accentColor}" fill-opacity="0.22" stroke="${accentColor}" stroke-width="1.2"/>
    `;
  }
  if (group === 'mixed_presentation') {
    return `
      <rect x="24" y="38" width="128" height="104" rx="10" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2"/>
      <line x1="160" y1="32" x2="160" y2="148" stroke="${accentColor}" stroke-opacity="0.6" stroke-width="1.5"/>
      <rect x="170" y="44" width="124" height="46" rx="8" fill="${secondaryColor}" stroke="${accentColor}" stroke-opacity="0.4"/>
      <rect x="170" y="98" width="124" height="44" rx="8" fill="${accentColor}" fill-opacity="0.18" stroke="${accentColor}" stroke-opacity="0.6"/>
    `;
  }
  return `
    <rect x="22" y="52" width="68" height="82" rx="10" fill="${secondaryColor}" fill-opacity="0.75" stroke="${accentColor}" stroke-opacity="0.4"/>
    <rect x="104" y="38" width="112" height="108" rx="12" fill="${secondaryColor}" stroke="${accentColor}" stroke-width="2.2"/>
    <rect x="114" y="48" width="92" height="62" rx="7" fill="${accentColor}" fill-opacity="0.28"/>
    <rect x="230" y="52" width="68" height="82" rx="10" fill="${secondaryColor}" fill-opacity="0.75" stroke="${accentColor}" stroke-opacity="0.4"/>
  `;
}

/**
 * Generates a crisp lightweight preview SVG data URL tailored to each template's
 * group, palette, archetype, and photo layout when Admin has not uploaded a custom thumbnail.
 */
export function getMotionTemplatePreviewThumbnail(
  template: MotionTemplateDefinition
): string {
  if (template.thumbnailDataUrl) return template.thumbnailDataUrl;

  const cacheKey = `${template.id}_v${template.version}_${template.sceneConfig.archetype}_${template.updatedAt}_${template.sceneConfig.background.primaryColor}_${template.sceneConfig.background.accentColor}_${template.group}_${template.code}`;
  const cached = thumbCache.get(cacheKey);
  if (cached) return cached;

  const { primaryColor, secondaryColor, accentColor, textColor } =
    template.sceneConfig.background;
  const groupLabel =
    MOTION_GROUP_META.find((g) => g.id === template.group)?.label || template.group;

  const centerGraphic = buildArchetypePreviewSvg(
    template.sceneConfig.archetype,
    template.group,
    secondaryColor,
    accentColor,
    textColor
  );

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${primaryColor}"/>
        <stop offset="100%" stop-color="${secondaryColor}"/>
      </linearGradient>
    </defs>
    <rect width="320" height="180" fill="url(#bg)"/>
    <circle cx="265" cy="28" r="70" fill="${accentColor}" fill-opacity="0.1"/>
    ${centerGraphic}
    <text x="18" y="24" fill="${accentColor}" font-family="monospace" font-size="11" font-weight="700">${esc(template.code)} · v${template.version} · ${esc(groupLabel.toUpperCase())}</text>
    <text x="18" y="166" fill="${textColor}" font-family="sans-serif" font-size="13" font-weight="700">${esc(template.name)}</text>
  </svg>`;

  const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  thumbCache.set(cacheKey, url);
  return url;
}
