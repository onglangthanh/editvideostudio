import {
  deleteMotionTitleTemplateFromDb,
  listMotionTitleTemplatesFromDb,
  listMotionTitleVersionsFromDb,
  saveMotionTitleTemplateToDb,
  saveMotionTitleVersionToDb,
} from '../project-manager/indexedDbStorage';
import {
  getBackendAuthHeaders,
  getStudioSessionInfo,
} from '../template-studio/templateRepository';
import {
  BUILTIN_MOTION_TITLE_TEMPLATES,
  cloneMotionTitleTemplate,
} from './catalog/catalogIndex';
import {
  DEFAULT_ANIMATION_VARIANTS,
  DEFAULT_DIMENSIONS,
  inferTemplateMetadata,
  makeLockProfile,
} from './catalog/templateBuilderUtils';
import {
  auditTemplateSimilarity,
  TemplateSimilarityAuditResult,
} from './engine/templateSimilarityAudit';
import {
  MotionTemplateStatus,
  MotionTitleCategory,
  MotionTitleSubCategory,
  MotionTitleTemplate,
  MotionTitleVersionRecord,
} from './types';

type RepoListener = () => void;

const listeners = new Set<RepoListener>();
let overrideMap = new Map<string, MotionTitleTemplate>();
let deletedIdsSet = new Set<string>();
let initialized = false;
let initPromise: Promise<void> | null = null;

function notify(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeMotionTitleRepository(fn: RepoListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export async function initializeMotionTitleRepository(forceRefresh = false): Promise<void> {
  if (initialized && !forceRefresh) return;
  if (initPromise && !forceRefresh) return initPromise;

  initPromise = (async () => {
    const localRows = await listMotionTitleTemplatesFromDb<MotionTitleTemplate>();
    const nextMap = new Map<string, MotionTitleTemplate>();
    for (const item of localRows) {
      if (item && item.id) {
        nextMap.set(item.id, item);
      }
    }

    try {
      const session = getStudioSessionInfo();
      if (session.isAdmin) {
        const res = await fetch('/api/motion-title-templates/admin', {
          headers: getBackendAuthHeaders(),
        });
        if (res.ok) {
          const data = (await res.json()) as {
            overrides?: Record<string, MotionTitleTemplate>;
            deletedIds?: string[];
          };
          if (data.overrides) {
            for (const tpl of Object.values(data.overrides)) {
              if (tpl && tpl.id) {
                nextMap.set(tpl.id, tpl);
                await saveMotionTitleTemplateToDb(tpl);
              }
            }
          }
          if (Array.isArray(data.deletedIds)) {
            deletedIdsSet = new Set(data.deletedIds);
          }
        }
      } else {
        const res = await fetch('/api/motion-title-templates/public');
        if (res.ok) {
          const data = (await res.json()) as {
            templates?: MotionTitleTemplate[];
            deletedIds?: string[];
          };
          if (Array.isArray(data.templates)) {
            for (const tpl of data.templates) {
              if (tpl && tpl.id) {
                nextMap.set(tpl.id, tpl);
                await saveMotionTitleTemplateToDb(tpl);
              }
            }
          }
          if (Array.isArray(data.deletedIds)) {
            deletedIdsSet = new Set(data.deletedIds);
          }
        }
      }
    } catch {
      // Fallback cleanly to offline IndexedDB + built-in catalog
    }

    overrideMap = nextMap;
    initialized = true;
    notify();
  })();

  try {
    await initPromise;
  } finally {
    initPromise = null;
  }
}

export function isTemplateVisibleToUsers(tpl: MotionTitleTemplate): boolean {
  return tpl.status === 'approved' || tpl.status === 'published';
}

export function getAllMotionTitleTemplates(includeUnapproved = false): MotionTitleTemplate[] {
  const merged = new Map<string, MotionTitleTemplate>();
  for (const b of BUILTIN_MOTION_TITLE_TEMPLATES) {
    if (!deletedIdsSet.has(b.id)) {
      merged.set(b.id, b);
    }
  }
  for (const [id, ov] of overrideMap.entries()) {
    if (!deletedIdsSet.has(id)) {
      merged.set(id, ov);
    }
  }

  const list = Array.from(merged.values());
  return includeUnapproved ? list : list.filter(isTemplateVisibleToUsers);
}

export function getMotionTitleTemplateById(id: string): MotionTitleTemplate | undefined {
  if (!id || deletedIdsSet.has(id)) return undefined;
  return (
    overrideMap.get(id) ??
    BUILTIN_MOTION_TITLE_TEMPLATES.find((t) => t.id === id)
  );
}

export function runSimilarityAuditForTemplate(
  candidate: MotionTitleTemplate
): TemplateSimilarityAuditResult {
  const all = getAllMotionTitleTemplates(true);
  return auditTemplateSimilarity(candidate, all);
}

export async function saveMotionTitleTemplate(
  template: MotionTitleTemplate,
  note = 'Cập nhật mẫu Motion Title',
  options?: { allowSimilarityOverride?: boolean; skipSimilarityCheck?: boolean }
): Promise<MotionTitleTemplate> {
  const session = getStudioSessionInfo();
  if (!session.isAdmin) {
    throw new Error('Chỉ Admin mới có quyền chỉnh sửa cấu trúc Motion Title Template.');
  }

  const existing = getMotionTitleTemplateById(template.id);
  const inferred = inferTemplateMetadata({
    ...template,
    designLanguage: template.designLanguage,
    layoutType: template.layoutType,
    qualityTier: template.qualityTier,
  });

  const normalizedTemplate: MotionTitleTemplate = {
    ...cloneMotionTitleTemplate(template),
    ...inferred,
    designLanguage: template.designLanguage ?? inferred.designLanguage,
    layoutType: template.layoutType ?? inferred.layoutType,
    qualityTier: template.qualityTier ?? inferred.qualityTier,
  };

  // Enforce Similarity Audit when registering a new template
  if (!existing && !options?.skipSimilarityCheck && !options?.allowSimilarityOverride) {
    const sim = auditTemplateSimilarity(normalizedTemplate, getAllMotionTitleTemplates(true));
    if (sim.blocked && sim.matches[0]) {
      throw new Error(
        `Cảnh báo trùng lặp cấu trúc (${sim.maxScore}% với "${sim.matches[0].templateName}"). Hãy thay đổi bố cục hoặc kỹ thuật chuyển động trước khi lưu.`
      );
    }
  }

  const nextVersion = existing ? Math.max(existing.version + 1, normalizedTemplate.version) : Math.max(1, normalizedTemplate.version || 1);
  const updated: MotionTitleTemplate = {
    ...normalizedTemplate,
    version: nextVersion,
    updatedAt: new Date().toISOString(),
  };

  overrideMap.set(updated.id, updated);
  deletedIdsSet.delete(updated.id);
  await saveMotionTitleTemplateToDb(updated);

  const verRec: MotionTitleVersionRecord = {
    id: `mtv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    templateId: updated.id,
    version: updated.version,
    snapshot: cloneMotionTitleTemplate(updated),
    savedBy: session.operatorName || 'Admin',
    note,
    createdAt: new Date().toISOString(),
  };
  await saveMotionTitleVersionToDb(verRec);

  try {
    await fetch('/api/motion-title-templates/admin/save', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({ template: updated, note, bumpVersion: false }),
    });
  } catch {
    // Saved locally in IndexedDB even if server sync fails
  }

  notify();
  return updated;
}

export async function setMotionTitleStatus(
  templateId: string,
  status: MotionTemplateStatus,
  note?: string
): Promise<MotionTitleTemplate | null> {
  const existing = getMotionTitleTemplateById(templateId);
  if (!existing) return null;
  const next = cloneMotionTitleTemplate(existing);
  next.status = status;
  return saveMotionTitleTemplate(
    next,
    note ?? `Chuyển trạng thái sang ${status}`,
    { skipSimilarityCheck: true }
  );
}

export async function bulkUpdateMotionTitleStatus(
  templateIds: string[],
  status: MotionTemplateStatus
): Promise<number> {
  let count = 0;
  for (const id of templateIds) {
    const res = await setMotionTitleStatus(id, status, `Cập nhật hàng loạt -> ${status}`);
    if (res) count++;
  }
  return count;
}

export async function toggleMotionTitleFavorite(templateId: string): Promise<boolean> {
  const existing = getMotionTitleTemplateById(templateId);
  if (!existing) return false;
  const next = cloneMotionTitleTemplate(existing);
  next.isFavorite = !existing.isFavorite;
  await saveMotionTitleTemplate(
    next,
    next.isFavorite ? 'Đánh dấu yêu thích' : 'Bỏ yêu thích',
    { skipSimilarityCheck: true }
  );
  return Boolean(next.isFavorite);
}

export async function duplicateMotionTitleTemplate(
  source: MotionTitleTemplate,
  newName?: string
): Promise<MotionTitleTemplate> {
  const copy = cloneMotionTitleTemplate(source);
  copy.id = `mt-custom-${Date.now().toString(36)}`;
  copy.name = newName?.trim() || `${source.name} (Bản sao)`;
  copy.isBuiltIn = false;
  copy.status = 'draft';
  copy.version = 1;
  copy.createdAt = new Date().toISOString();
  copy.updatedAt = copy.createdAt;
  // Duplication is explicitly allowed as a starting point for editing in Designer (starts as draft)
  return saveMotionTitleTemplate(copy, `Nhân bản từ "${source.name}"`, {
    allowSimilarityOverride: true,
  });
}

const OPENING_CATEGORIES = new Set<MotionTitleCategory>([
  'documentary',
  'drama',
  'advertising',
  'romantic',
  'experimental',
  'editorial',
  'retro',
  'industrial',
]);

const DEFAULT_SUBCATEGORY_BY_CATEGORY: Record<MotionTitleCategory, string> = {
  documentary: 'Phim tài liệu / Lịch sử',
  drama: 'Tâm lý / Điện ảnh',
  advertising: 'Thương hiệu / Chiến dịch',
  romantic: 'Nhạc trữ tình / Thơ mộng',
  experimental: 'Nghệ thuật / Thể nghiệm',
  editorial: 'Tạp chí / Kể chuyện',
  retro: 'Hoài cổ / Vintage Print',
  industrial: 'Công nghiệp / Kiến trúc',
  lower_thirds: 'Corporate',
  title_sequences: 'Kinetic Typography',
  opening: 'Logo Reveal',
  ending: 'Logo Closing',
  infographics_data: 'KPI Counter',
  quote_statement: 'Editorial Pull-Quote',
  transitions_section: 'Chapter Divider',
  callouts_labels: 'Pointer Callout',
};

export function createBlankMotionTitleTemplate(
  category: MotionTitleCategory = 'editorial'
): MotionTitleTemplate {
  const now = new Date().toISOString();
  const id = `mt-custom-${Date.now().toString(36)}`;
  const subCategory = DEFAULT_SUBCATEGORY_BY_CATEGORY[category] as MotionTitleSubCategory;
  const isOpeningTheme = OPENING_CATEGORIES.has(category);
  const isFullFrame = isOpeningTheme || category === 'opening' || category === 'ending' || category === 'transitions_section';
  return {
    id,
    name: isOpeningTheme ? 'Mẫu Opening Title Mới' : 'Mẫu Motion Title Mới',
    category,
    subCategory,
    description: isOpeningTheme
      ? 'Mẫu Opening Title 2D thiết kế mới trong Opening Title Designer.'
      : 'Mẫu Motion Title thiết kế mới trong Admin Designer.',
    designConcept: 'Tùy chỉnh đa layer độc lập IN / HOLD / OUT với quy tắc phân quyền User.',
    templateDomain: isOpeningTheme ? 'opening_title' : 'legacy_motion_title',
    rhythmPreset: isOpeningTheme ? 'rhythmic' : undefined,
    fontPairing: isOpeningTheme
      ? { primaryFont: 'Playfair Display', secondaryFont: 'Be Vietnam Pro', label: 'Editorial Classic' }
      : undefined,
    designLanguage: 'Editorial',
    layoutType: category === 'lower_thirds' ? 'Horizontal' : 'Centered',
    qualityTier: 'Professional',
    entryDirection: 'bottom',
    exitDirection: 'bottom',
    motionRhythm: 'Smooth Layered Timing',
    previewSeed: Math.floor(Math.random() * 900) + 100,
    canvasDimensions: DEFAULT_DIMENSIONS,
    supportedAspectRatios: ['16:9', '9:16', '1:1', 'custom'],
    allowCustomAspectRatio: true,
    allowBackgroundChange: isOpeningTheme,
    safeAreaPct: 5,
    duration: isOpeningTheme ? 4.5 : 5.0,
    fps: 30,
    background: isFullFrame
      ? {
          mode: 'linear_gradient',
          color: '#0B0D14',
          secondaryColor: '#1A2233',
          angleDeg: 135,
          texturePreset: 'film_grain',
          textureOpacity: 0.14,
        }
      : { mode: 'transparent' },
    layers: [
      {
        id: `bg-${Date.now()}`,
        name: 'Khối Nền Chính',
        type: 'rect',
        zIndex: 1,
        visible: true,
        locked: false,
        position: { x: 50, y: category === 'lower_thirds' ? 82 : 50 },
        size: { width: 46, height: 14 },
        anchorPoint: { x: 0.5, y: 0.5 },
        style: {
          fill: '#111827',
          strokeColor: '#D4A359',
          strokeColorFieldKey: 'accentColor',
          strokeWidth: 2,
          borderRadius: 8,
        },
        animation: {
          delaySec: 0,
          inDuration: 0.5,
          holdDuration: 0,
          autoHold: true,
          outDuration: 0.4,
          inEasing: 'easeOut',
          outEasing: 'easeIn',
          technique: 'linear_wipe',
          maskMode: 'wipe_left',
          toOpacity: 0,
        },
      },
      {
        id: `txt-${Date.now() + 1}`,
        name: 'Tiêu Đề Chính',
        type: 'text',
        zIndex: 2,
        visible: true,
        locked: false,
        position: { x: 50, y: category === 'lower_thirds' ? 82 : 50 },
        size: { width: 42, height: 8 },
        anchorPoint: { x: 0.5, y: 0.5 },
        style: { fill: '#FFFFFF' },
        textStyle: {
          text: 'TIÊU ĐỀ MỚI',
          fieldKey: 'primaryText',
          fontFamily: 'Be Vietnam Pro',
          fontWeight: '700',
          fontSize: 38,
          lineHeight: 1.15,
          letterSpacingPx: 0.8,
          textAlign: 'center',
          maxChars: 40,
          autoFit: true,
        },
        animation: {
          delaySec: 0.18,
          inDuration: 0.45,
          holdDuration: 0,
          autoHold: true,
          outDuration: 0.35,
          inEasing: 'easeOut',
          outEasing: 'easeIn',
          technique: 'directional_motion',
          fromY: 4,
          fromOpacity: 0,
          toOpacity: 0,
        },
      },
    ],
    userEditableFields: [
      {
        key: 'primaryText',
        label: 'Tiêu đề chính',
        type: 'text',
        maxLength: 40,
        defaultValue: 'TIÊU ĐỀ MỚI',
      },
      {
        key: 'accentColor',
        label: 'Màu viền nhấn',
        type: 'color',
        defaultValue: '#D4A359',
      },
    ],
    adminLockedFields: makeLockProfile(),
    allowedAnimationVariants: DEFAULT_ANIMATION_VARIANTS,
    isBuiltIn: false,
    version: 1,
    status: 'draft',
    createdAt: now,
    updatedAt: now,
  };
}

export async function deleteMotionTitleTemplate(id: string): Promise<void> {
  const session = getStudioSessionInfo();
  if (!session.isAdmin) {
    throw new Error('Chỉ Admin mới có quyền xóa Motion Title Template.');
  }
  overrideMap.delete(id);
  deletedIdsSet.add(id);
  await deleteMotionTitleTemplateFromDb(id);
  try {
    await fetch(`/api/motion-title-templates/admin/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: getBackendAuthHeaders(),
    });
  } catch {
    // ignore offline delete sync failure
  }
  notify();
}

export async function resetBuiltInMotionTitleTemplate(id: string): Promise<MotionTitleTemplate | null> {
  const builtIn = BUILTIN_MOTION_TITLE_TEMPLATES.find((t) => t.id === id);
  if (!builtIn) return null;
  await deleteMotionTitleTemplate(id);
  deletedIdsSet.delete(id);
  notify();
  return builtIn;
}

export async function listMotionTitleVersions(templateId: string): Promise<MotionTitleVersionRecord[]> {
  return listMotionTitleVersionsFromDb<MotionTitleVersionRecord>(templateId);
}

export async function rollbackMotionTitleToVersion(
  templateId: string,
  versionId: string
): Promise<MotionTitleTemplate | null> {
  const versions = await listMotionTitleVersions(templateId);
  const target = versions.find((v) => v.id === versionId);
  if (!target?.snapshot) return null;
  const restored = cloneMotionTitleTemplate(target.snapshot);
  return saveMotionTitleTemplate(
    restored,
    `Khôi phục về phiên bản v${target.version}`,
    { skipSimilarityCheck: true, allowSimilarityOverride: true }
  );
}

export function exportMotionTitleTemplatesJson(templates: MotionTitleTemplate[]): string {
  return JSON.stringify(
    {
      schema: 'thien-linh-motion-title-studio/v2',
      exportedAt: new Date().toISOString(),
      count: templates.length,
      templates,
    },
    null,
    2
  );
}

export async function importMotionTitleTemplatesJson(
  jsonText: string,
  allowSimilarityOverride = false
): Promise<MotionTitleTemplate[]> {
  const session = getStudioSessionInfo();
  if (!session.isAdmin) {
    throw new Error('Chỉ Admin mới có quyền nhập JSON Motion Title.');
  }
  const parsed = JSON.parse(jsonText) as
    | { templates?: MotionTitleTemplate[] }
    | MotionTitleTemplate[]
    | MotionTitleTemplate;
  const list: MotionTitleTemplate[] = Array.isArray(parsed)
    ? parsed
    : 'templates' in parsed && Array.isArray(parsed.templates)
      ? parsed.templates
      : 'id' in parsed && 'layers' in parsed
        ? [parsed as MotionTitleTemplate]
        : [];

  if (list.length === 0) {
    throw new Error('Không tìm thấy template hợp lệ trong tệp JSON.');
  }

  const saved: MotionTitleTemplate[] = [];
  for (const item of list) {
    if (!item.id || !item.name || !Array.isArray(item.layers)) continue;
    const s = await saveMotionTitleTemplate(item, 'Nhập từ JSON', {
      allowSimilarityOverride,
    });
    saved.push(s);
  }
  return saved;
}
