import {
  getAllMotionTemplatesSync,
  saveAdminMotionTemplate,
  subscribeMotionTemplates,
} from '../motion-studio/motionTemplateRepository';
import {
  getAllMotionTitleTemplates,
  saveMotionTitleTemplate,
  subscribeMotionTitleRepository,
} from '../motion-title-studio/motionTitleRepository';
import {
  motionGraphicToUniversal,
  motionTitleToUniversal,
  universalToMotionGraphic,
  universalToMotionTitle,
} from './universalAdapter';
import { UniversalMotionTemplate } from './universalTypes';

const FAVORITES_STORAGE_KEY = 'thienlinh_universal_motion_favorites_v1';
const CUSTOM_IMPORTS_KEY = 'thienlinh_universal_imported_templates_v1';
const DRAFT_AUTOSAVE_PREFIX = 'thienlinh_motion_editor_draft_v1:';

const repoListeners = new Set<() => void>();

export function subscribeUniversalMotionRepo(fn: () => void): () => void {
  repoListeners.add(fn);
  return () => {
    repoListeners.delete(fn);
  };
}

function notifyUniversalRepo(): void {
  for (const fn of repoListeners) {
    try {
      fn();
    } catch {
      // ignore
    }
  }
}

// Bridge live updates from both Motion Title & Motion Studio repositories
subscribeMotionTitleRepository(() => notifyUniversalRepo());
subscribeMotionTemplates(() => notifyUniversalRepo());

export function loadFavoriteTemplateIds(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

export function toggleFavoriteTemplateId(id: string): boolean {
  const favs = loadFavoriteTemplateIds();
  const nextVal = !favs.has(id);
  if (nextVal) favs.add(id);
  else favs.delete(id);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(favs)));
    } catch {
      // ignore
    }
  }
  notifyUniversalRepo();
  return nextVal;
}

export function loadImportedUniversalTemplates(): UniversalMotionTemplate[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_IMPORTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as UniversalMotionTemplate[]) : [];
  } catch {
    return [];
  }
}

export function saveImportedUniversalTemplate(tpl: UniversalMotionTemplate): void {
  if (typeof localStorage === 'undefined') return;
  const current = loadImportedUniversalTemplates();
  const idx = current.findIndex((t) => t.metadata.id === tpl.metadata.id);
  const next =
    idx >= 0
      ? current.map((t, i) => (i === idx ? tpl : t))
      : [tpl, ...current];
  try {
    localStorage.setItem(CUSTOM_IMPORTS_KEY, JSON.stringify(next.slice(0, 60)));
  } catch {
    // ignore storage quota errors gracefully
  }
  notifyUniversalRepo();
}

export function listAllUniversalTemplates(
  includeMotionGraphics = true,
  includeUnapproved = false
): UniversalMotionTemplate[] {
  const favs = loadFavoriteTemplateIds();
  const mtList = getAllMotionTitleTemplates(includeUnapproved).map((t) => {
    const u = motionTitleToUniversal(t);
    u.metadata.isFavorite = favs.has(u.metadata.id) || Boolean(t.isFavorite);
    return u;
  });

  const mgList = includeMotionGraphics
    ? getAllMotionTemplatesSync(includeUnapproved).map((m) => {
        const u = motionGraphicToUniversal(m);
        u.metadata.isFavorite = favs.has(u.metadata.id);
        return u;
      })
    : [];

  const imported = loadImportedUniversalTemplates()
    .filter((u) => {
      if (includeUnapproved) return true;
      const st = String(u.metadata.status || '');
      return st === 'published' || st === 'approved' || st === 'active';
    })
    .map((u) => ({
      ...u,
      metadata: {
        ...u.metadata,
        isFavorite: favs.has(u.metadata.id) || Boolean(u.metadata.isFavorite),
      },
    }));

  const dedup = new Map<string, UniversalMotionTemplate>();
  for (const item of [...mtList, ...mgList, ...imported]) {
    dedup.set(item.metadata.id, item);
  }
  return Array.from(dedup.values());
}

export async function persistUniversalTemplateAsAdmin(
  u: UniversalMotionTemplate,
  note = 'Cập nhật từ Unified Visual Motion Editor'
): Promise<void> {
  if (u.kind === 'motion_graphic') {
    const mg = universalToMotionGraphic(u);
    await saveAdminMotionTemplate(mg, note);
  } else {
    const mt = universalToMotionTitle(u);
    await saveMotionTitleTemplate(mt, note);
  }
  notifyUniversalRepo();
}

export function saveEditorWorkingDraft(scopeKey: string, template: UniversalMotionTemplate): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(`${DRAFT_AUTOSAVE_PREFIX}${scopeKey}`, JSON.stringify(template));
  } catch {
    // ignore quota issues for large embedded assets
  }
}

export function loadEditorWorkingDraft(scopeKey: string): UniversalMotionTemplate | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${DRAFT_AUTOSAVE_PREFIX}${scopeKey}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UniversalMotionTemplate;
    return parsed && Array.isArray(parsed.layers) ? parsed : null;
  } catch {
    return null;
  }
}
