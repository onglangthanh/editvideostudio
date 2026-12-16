import { getBackendAuthHeaders } from '../template-studio/templateRepository';

export interface PublicDriveServerConfig {
  hasApiKey: boolean;
  keySource?: 'admin' | 'env' | 'none';
  maskedKeyHint?: string | null;
  defaultFolderId: string | null;
  videoOverlayFolderId?: string | null;
  videoOverlayFolderName?: string | null;
  imageOverlayFolderId?: string | null;
  imageOverlayFolderName?: string | null;
  autoSyncOverlayFolders?: boolean;
}

export function extractDriveFolderIdFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{8,})/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{8,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{8,}$/.test(trimmed)) return trimmed;
  return '';
}

function normalizeServerConfigPayload(data: Partial<PublicDriveServerConfig>): PublicDriveServerConfig {
  return {
    hasApiKey: Boolean(data.hasApiKey),
    keySource: data.keySource || (data.hasApiKey ? 'env' : 'none'),
    maskedKeyHint: data.maskedKeyHint ?? null,
    defaultFolderId: data.defaultFolderId || null,
    videoOverlayFolderId: data.videoOverlayFolderId || null,
    videoOverlayFolderName: data.videoOverlayFolderName || null,
    imageOverlayFolderId: data.imageOverlayFolderId || null,
    imageOverlayFolderName: data.imageOverlayFolderName || null,
    autoSyncOverlayFolders: data.autoSyncOverlayFolders !== false,
  };
}

export async function fetchPublicDriveServerConfig(): Promise<PublicDriveServerConfig> {
  const res = await fetch('/api/public-drive/config', {
    credentials: 'include',
  });
  if (!res.ok) {
    return normalizeServerConfigPayload({});
  }
  const data = (await res.json()) as Partial<PublicDriveServerConfig>;
  return normalizeServerConfigPayload(data);
}

export async function saveAdminDriveApiKeyOnServer(
  apiKey: string,
  folderId?: string
): Promise<PublicDriveServerConfig & { activationUrl?: string }> {
  const res = await fetch('/api/public-drive/api-key', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify({
      apiKey: apiKey.trim(),
      ...(folderId ? { folderId } : {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PublicDriveServerConfig> & {
    error?: string;
    code?: string;
    activationUrl?: string;
  };
  if (!res.ok) {
    const err = new Error(data.error || `Không thể lưu Google Drive API Key (HTTP ${res.status}).`) as Error & {
      activationUrl?: string;
      code?: string;
    };
    err.activationUrl = data.activationUrl;
    err.code = data.code;
    throw err;
  }
  return normalizeServerConfigPayload({
    ...data,
    keySource: data.keySource || 'admin',
  });
}

export async function clearAdminDriveApiKeyOnServer(): Promise<PublicDriveServerConfig> {
  const res = await fetch('/api/public-drive/api-key', {
    method: 'DELETE',
    credentials: 'include',
    headers: {
      ...getBackendAuthHeaders(),
    },
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PublicDriveServerConfig> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Không thể gỡ Google Drive API Key (HTTP ${res.status}).`);
  }
  return normalizeServerConfigPayload(data);
}

export async function saveAdminDriveOverlayFoldersOnServer(payload: {
  videoOverlayFolderId?: string | null;
  videoOverlayFolderName?: string | null;
  imageOverlayFolderId?: string | null;
  imageOverlayFolderName?: string | null;
  autoSyncOverlayFolders?: boolean;
}): Promise<PublicDriveServerConfig> {
  const res = await fetch('/api/public-drive/overlay-folders', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as Partial<PublicDriveServerConfig> & {
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || `Không thể lưu thư mục Overlay Drive trên máy chủ (HTTP ${res.status}).`);
  }
  return normalizeServerConfigPayload(data);
}
