import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getServerDataRootDir } from '../server-voice/serverStorage.ts';

const DATA_DIR = getServerDataRootDir();
const DRIVE_KEY_FILE = path.resolve(DATA_DIR, 'drive-server-config.json');

interface StoredDriveServerConfig {
  adminApiKey?: string;
  videoOverlayFolderId?: string;
  videoOverlayFolderName?: string;
  imageOverlayFolderId?: string;
  imageOverlayFolderName?: string;
  autoSyncOverlayFolders?: boolean;
  updatedAt?: number;
  updatedBy?: string;
}

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function readStoredConfig(): StoredDriveServerConfig {
  try {
    if (!fs.existsSync(DRIVE_KEY_FILE)) return {};
    const raw = fs.readFileSync(DRIVE_KEY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StoredDriveServerConfig;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeStoredConfig(cfg: StoredDriveServerConfig): void {
  ensureDataDir();
  const payload = JSON.stringify(cfg, null, 2);
  const tmpPath = `${DRIVE_KEY_FILE}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, payload, 'utf8');
    fs.renameSync(tmpPath, DRIVE_KEY_FILE);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(DRIVE_KEY_FILE, payload, 'utf8');
  }
}

function getEnvDriveApiKey(): string {
  const key = (process.env.GOOGLE_DRIVE_API_KEY || '').trim();
  if (!key || key === 'MY_GOOGLE_DRIVE_API_KEY') return '';
  return key;
}

export function normalizeDriveApiKeyInput(raw: string): string {
  let clean = (raw || '').trim();
  const envPrefixMatch = clean.match(/^GOOGLE_DRIVE_API_KEY\s*=\s*(.+)$/i);
  if (envPrefixMatch?.[1]) {
    clean = envPrefixMatch[1].trim();
  }
  if (
    (clean.startsWith('"') && clean.endsWith('"')) ||
    (clean.startsWith("'") && clean.endsWith("'"))
  ) {
    clean = clean.slice(1, -1).trim();
  }
  return clean;
}

export function isValidDriveApiKeyFormat(raw: string): boolean {
  const trimmed = normalizeDriveApiKeyInput(raw);
  return /^[A-Za-z0-9_-]{20,160}$/.test(trimmed);
}

export function maskApiKeyHint(key: string): string | null {
  const clean = (key || '').trim();
  if (!clean) return null;
  if (clean.length <= 8) return `••••${clean.slice(-2)}`;
  const prefix = clean.startsWith('AIza') ? 'AIza' : clean.slice(0, 3);
  return `${prefix}•••••${clean.slice(-4)}`;
}

export function getEffectiveDriveApiKey(): string {
  const stored = readStoredConfig();
  const adminKey = (stored.adminApiKey || '').trim();
  if (adminKey) return adminKey;
  return getEnvDriveApiKey();
}

export function getDriveApiKeyStatus(): {
  hasApiKey: boolean;
  keySource: 'admin' | 'env' | 'none';
  maskedKeyHint: string | null;
  updatedAt?: number;
} {
  const stored = readStoredConfig();
  const adminKey = (stored.adminApiKey || '').trim();
  if (adminKey) {
    return {
      hasApiKey: true,
      keySource: 'admin',
      maskedKeyHint: maskApiKeyHint(adminKey),
      updatedAt: stored.updatedAt,
    };
  }
  const envKey = getEnvDriveApiKey();
  if (envKey) {
    return {
      hasApiKey: true,
      keySource: 'env',
      maskedKeyHint: maskApiKeyHint(envKey),
    };
  }
  return {
    hasApiKey: false,
    keySource: 'none',
    maskedKeyHint: null,
  };
}

export function getAdminDriveOverlayFolders(): {
  videoOverlayFolderId: string | null;
  videoOverlayFolderName: string | null;
  imageOverlayFolderId: string | null;
  imageOverlayFolderName: string | null;
  autoSyncOverlayFolders: boolean;
} {
  const stored = readStoredConfig();
  return {
    videoOverlayFolderId: stored.videoOverlayFolderId?.trim() || null,
    videoOverlayFolderName: stored.videoOverlayFolderName?.trim() || null,
    imageOverlayFolderId: stored.imageOverlayFolderId?.trim() || null,
    imageOverlayFolderName: stored.imageOverlayFolderName?.trim() || null,
    autoSyncOverlayFolders: stored.autoSyncOverlayFolders !== false,
  };
}

export function saveAdminDriveOverlayFolders(
  patch: {
    videoOverlayFolderId?: string | null;
    videoOverlayFolderName?: string | null;
    imageOverlayFolderId?: string | null;
    imageOverlayFolderName?: string | null;
    autoSyncOverlayFolders?: boolean;
  },
  updatedBy?: string
): void {
  const prev = readStoredConfig();
  writeStoredConfig({
    ...prev,
    ...(patch.videoOverlayFolderId !== undefined
      ? { videoOverlayFolderId: patch.videoOverlayFolderId?.trim() || '' }
      : {}),
    ...(patch.videoOverlayFolderName !== undefined
      ? { videoOverlayFolderName: patch.videoOverlayFolderName?.trim() || '' }
      : {}),
    ...(patch.imageOverlayFolderId !== undefined
      ? { imageOverlayFolderId: patch.imageOverlayFolderId?.trim() || '' }
      : {}),
    ...(patch.imageOverlayFolderName !== undefined
      ? { imageOverlayFolderName: patch.imageOverlayFolderName?.trim() || '' }
      : {}),
    ...(patch.autoSyncOverlayFolders !== undefined
      ? { autoSyncOverlayFolders: Boolean(patch.autoSyncOverlayFolders) }
      : {}),
    updatedAt: Date.now(),
    updatedBy: updatedBy || prev.updatedBy || 'admin',
  });
}

export function saveAdminDriveApiKey(apiKey: string, updatedBy?: string): void {
  const prev = readStoredConfig();
  const clean = normalizeDriveApiKeyInput(apiKey);
  writeStoredConfig({
    ...prev,
    adminApiKey: clean,
    updatedAt: Date.now(),
    updatedBy: updatedBy || 'admin',
  });
}

export function clearAdminDriveApiKey(): void {
  const prev = readStoredConfig();
  writeStoredConfig({
    ...prev,
    adminApiKey: '',
    updatedAt: Date.now(),
  });
}
