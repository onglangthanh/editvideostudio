import {
  getMediaBlobFromDb,
  loadAuthMetaValue,
  saveAuthMetaValue,
  saveMediaBlobToDb,
} from '../project-manager/indexedDbStorage';
import { MediaAsset } from '../types/studio';
import { TemplateUsageDraft, WorkspaceViewMode } from '../types/template';

const KEY_ACTIVE_TEMPLATE_DRAFT = 'active_template_replacer_draft_v1';
const KEY_WORKSPACE_MODE = 'tlvs_workspace_mode_v1';
const KEY_ADMIN_ACTIVE_TEMPLATE = 'tlvs_admin_active_template_id_v1';

interface SerializedMediaItem {
  id: string;
  name: string;
  type: MediaAsset['type'];
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
  thumbnailUrl?: string;
  waveformPeaks?: number[];
  createdAt: number;
  isBrandAsset?: boolean;
}

export interface PersistedTemplateWorkspace {
  templateId: string;
  templateUpdatedAt?: number;
  projectName: string;
  draft: TemplateUsageDraft;
  mediaDescriptors: SerializedMediaItem[];
  savedAt: number;
}

export interface RehydratedTemplateWorkspace {
  templateId: string;
  templateUpdatedAt?: number;
  projectName: string;
  draft: TemplateUsageDraft;
  uploadedMedia: MediaAsset[];
  savedAt: number;
}

export function savePersistedWorkspaceMode(mode: WorkspaceViewMode): void {
  try {
    const normalized: WorkspaceViewMode =
      mode === 'motion_studio' || mode === 'motion_title' ? 'motion_assets' : mode;
    window.localStorage.setItem(KEY_WORKSPACE_MODE, normalized);
  } catch {
    // ignore storage errors
  }
}

export function loadPersistedWorkspaceMode(): WorkspaceViewMode {
  try {
    const raw = window.localStorage.getItem(KEY_WORKSPACE_MODE);
    if (
      raw === 'motion_assets' ||
      raw === 'motion_studio' ||
      raw === 'motion_title'
    ) {
      return 'motion_assets';
    }
    if (
      raw === 'editor' ||
      raw === 'templates' ||
      raw === 'music_sync' ||
      raw === 'super_editor' ||
      raw === 'photo_gallery_3d' ||
      raw === 'admin'
    ) {
      return raw;
    }
  } catch {
    // ignore
  }
  return 'editor';
}

export function savePersistedAdminTemplateId(templateId: string): void {
  try {
    if (templateId) {
      window.localStorage.setItem(KEY_ADMIN_ACTIVE_TEMPLATE, templateId);
    }
  } catch {
    // ignore storage errors
  }
}

export function loadPersistedAdminTemplateId(): string | null {
  try {
    return window.localStorage.getItem(KEY_ADMIN_ACTIVE_TEMPLATE);
  } catch {
    return null;
  }
}

export async function saveActiveTemplateDraftToDb(params: {
  templateId: string;
  templateUpdatedAt?: number;
  projectName: string;
  draft: TemplateUsageDraft;
  uploadedMedia: MediaAsset[];
}): Promise<void> {
  const { templateId, templateUpdatedAt, projectName, draft, uploadedMedia } = params;

  for (const m of uploadedMedia) {
    if (m.blob) {
      const existing = await getMediaBlobFromDb(m.id);
      if (!existing) {
        await saveMediaBlobToDb(m.id, m.blob, m.name);
      }
    }
  }

  const payload: PersistedTemplateWorkspace = {
    templateId,
    templateUpdatedAt,
    projectName,
    draft,
    mediaDescriptors: uploadedMedia.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      mimeType: m.mimeType,
      size: m.size,
      duration: m.duration,
      width: m.width,
      height: m.height,
      hasAudio: m.hasAudio,
      thumbnailUrl: m.thumbnailUrl,
      waveformPeaks: m.waveformPeaks,
      createdAt: m.createdAt,
      isBrandAsset: m.isBrandAsset,
    })),
    savedAt: Date.now(),
  };

  await saveAuthMetaValue(KEY_ACTIVE_TEMPLATE_DRAFT, payload);
}

export async function loadActiveTemplateDraftFromDb(): Promise<RehydratedTemplateWorkspace | null> {
  const raw = await loadAuthMetaValue<PersistedTemplateWorkspace | null>(
    KEY_ACTIVE_TEMPLATE_DRAFT
  );
  if (!raw || !raw.templateId || !raw.draft) return null;

  const uploadedMedia: MediaAsset[] = [];
  for (const desc of raw.mediaDescriptors || []) {
    const blob = await getMediaBlobFromDb(desc.id);
    if (blob) {
      uploadedMedia.push({
        ...desc,
        blob,
        objectUrl: URL.createObjectURL(blob),
      });
    }
  }

  return {
    templateId: raw.templateId,
    templateUpdatedAt: raw.templateUpdatedAt,
    projectName: raw.projectName || 'Bản dựng từ mẫu',
    draft: raw.draft,
    uploadedMedia,
    savedAt: raw.savedAt,
  };
}

export async function clearActiveTemplateDraftFromDb(): Promise<void> {
  await saveAuthMetaValue(KEY_ACTIVE_TEMPLATE_DRAFT, null);
}

export async function clearPersistedSessionArtifacts(): Promise<void> {
  try {
    window.localStorage.removeItem(KEY_WORKSPACE_MODE);
    window.localStorage.removeItem(KEY_ADMIN_ACTIVE_TEMPLATE);
  } catch {
    // ignore storage errors
  }
  await clearActiveTemplateDraftFromDb().catch(() => {});
}
