import {
  getPublicDriveFileStreamUrl,
  listMediaFilesInPublicDriveFolder,
} from '../cloud-sync/googleDriveSync';
import type { AspectRatio, MediaAsset } from '../types/studio';
import type { DriveRemoteFileEntry } from '../types/template';
import type { OutroDriveCachedItem } from './types';

const driveFolderMediaCache = new Map<string, MediaAsset[]>();
const listeners = new Set<() => void>();

function notifyDriveCacheListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeOutroDriveCache(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function inferDimensionsFromFilename(name: string): { width?: number; height?: number } {
  const lower = name.toLowerCase();
  if (/(^|[^0-9])(9[:x_-]16|tiktok|reels|shorts|vertical|doc|dọc)([^0-9]|$)/i.test(lower)) {
    return { width: 1080, height: 1920 };
  }
  if (/(^|[^0-9])(16[:x_-]9|youtube|landscape|horizontal|ngang|widescreen)([^0-9]|$)/i.test(lower)) {
    return { width: 1920, height: 1080 };
  }
  if (/(^|[^0-9])(4[:x_-]5)([^0-9]|$)/i.test(lower)) {
    return { width: 1080, height: 1350 };
  }
  if (/(^|[^0-9])(1[:x_-]1|square|vuong|vuông)([^0-9]|$)/i.test(lower)) {
    return { width: 1080, height: 1080 };
  }
  return {};
}

export function inferAspectRatioFromDimensionsOrName(
  name: string,
  width?: number,
  height?: number
): AspectRatio | null {
  if (width && height && width > 0 && height > 0) {
    const ratio = width / height;
    if (ratio >= 1.45) return '16:9';
    if (ratio >= 0.92 && ratio <= 1.12) return '1:1';
    if (ratio >= 0.72 && ratio < 0.92) return '4:5';
    return '9:16';
  }
  const dims = inferDimensionsFromFilename(name);
  if (dims.width && dims.height) {
    const ratio = dims.width / dims.height;
    if (ratio >= 1.45) return '16:9';
    if (ratio >= 0.92 && ratio <= 1.12) return '1:1';
    if (ratio >= 0.72 && ratio < 0.92) return '4:5';
    return '9:16';
  }
  return null;
}

export function driveEntryToStreamMediaAsset(
  entry: Pick<DriveRemoteFileEntry, 'id' | 'name'> & {
    mimeType?: string;
    size?: number;
    width?: number;
    height?: number;
    duration?: number;
  },
  fallbackDuration = 4
): MediaAsset {
  const isImage = (entry.mimeType || '').startsWith('image/');
  const streamUrl = getPublicDriveFileStreamUrl(entry.id);
  const inferredDims = inferDimensionsFromFilename(entry.name);
  return {
    id: `gdrive_${entry.id}`,
    name: entry.name,
    type: isImage ? 'image' : 'video',
    mimeType: entry.mimeType || (isImage ? 'image/png' : 'video/mp4'),
    size: entry.size || 0,
    duration: entry.duration && entry.duration > 0.2 ? entry.duration : fallbackDuration,
    width: entry.width || inferredDims.width,
    height: entry.height || inferredDims.height,
    objectUrl: streamUrl,
    thumbnailUrl: isImage ? streamUrl : undefined,
    createdAt: Date.now(),
    isBrandAsset: true,
  };
}

export function getCachedDriveOutroAssets(
  folderId?: string,
  cachedItems?: OutroDriveCachedItem[]
): MediaAsset[] {
  if (!folderId) return [];
  const inMemory = driveFolderMediaCache.get(folderId);
  if (inMemory && inMemory.length > 0) return inMemory;
  if (cachedItems && cachedItems.length > 0) {
    return cachedItems.map((it) => driveEntryToStreamMediaAsset(it));
  }
  return [];
}

export function setCachedDriveOutroAssets(
  folderId: string,
  assets: MediaAsset[]
): void {
  driveFolderMediaCache.set(folderId, assets);
  notifyDriveCacheListeners();
}

const inFlightDriveFetches = new Map<string, Promise<MediaAsset[]>>();

export type DriveCacheSlotType = 'intro' | 'outro' | 'music' | 'overlay';

export async function fetchAndCacheDriveOutroFolder(
  folderId: string,
  slot: DriveCacheSlotType = 'outro'
): Promise<{
  assets: MediaAsset[];
  cachedItems: OutroDriveCachedItem[];
}> {
  const entries = await listMediaFilesInPublicDriveFolder(folderId, slot);
  const assets = entries.map((e) => driveEntryToStreamMediaAsset(e));
  const cachedItems: OutroDriveCachedItem[] = entries.map((e) => {
    const inferred = inferDimensionsFromFilename(e.name);
    return {
      id: e.id,
      name: e.name,
      mimeType: e.mimeType,
      size: e.size,
      width: inferred.width,
      height: inferred.height,
      duration: 4,
    };
  });
  driveFolderMediaCache.set(folderId, assets);
  notifyDriveCacheListeners();
  return { assets, cachedItems };
}

export function ensureDriveOutroFolderCached(
  folderId?: string,
  slot: DriveCacheSlotType = 'outro'
): Promise<MediaAsset[]> {
  if (!folderId) return Promise.resolve([]);
  const existing = driveFolderMediaCache.get(folderId);
  if (existing && existing.length > 0) return Promise.resolve(existing);
  const cacheKey = `${slot}:${folderId}`;
  const inflight = inFlightDriveFetches.get(cacheKey);
  if (inflight) return inflight;
  const promise = fetchAndCacheDriveOutroFolder(folderId, slot)
    .then((res) => res.assets)
    .catch(() => [])
    .finally(() => {
      inFlightDriveFetches.delete(cacheKey);
    });
  inFlightDriveFetches.set(cacheKey, promise);
  return promise;
}
