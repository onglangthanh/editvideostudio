import {
  MUSIC_SYNC_ALGORITHM_VERSION,
  MUSIC_SYNC_ANALYSIS_VERSION,
  MusicAnalysisResult,
  PersistedMusicSyncPreviewState,
  SourceVideoAnalysis,
} from './types';
import { getMediaBlobFromDb, saveMediaBlobToDb } from '../project-manager/indexedDbStorage';
import { MediaAsset } from '../types/studio';

const CACHE_DB_NAME = 'thien_linh_music_sync_db';
const CACHE_DB_VERSION = 1;

const STORE_MUSIC_CACHE = 'musicAnalysisCache';
const STORE_VIDEO_CACHE = 'videoAnalysisCache';
const STORE_PREVIEW_DRAFT = 'previewDraft';

const MAX_MUSIC_CACHE_ENTRIES = 24;
const MAX_VIDEO_CACHE_ENTRIES = 120;
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

interface CachedMusicRecord {
  cacheKey: string;
  fingerprint: string;
  algorithmVersion: string;
  analysisVersion: number;
  createdAt: number;
  lastAccessedAt: number;
  data: MusicAnalysisResult;
}

interface CachedVideoRecord {
  cacheKey: string;
  fingerprint: string;
  algorithmVersion: string;
  analysisVersion: number;
  createdAt: number;
  lastAccessedAt: number;
  data: SourceVideoAnalysis;
}

function openMusicSyncDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_MUSIC_CACHE)) {
        db.createObjectStore(STORE_MUSIC_CACHE, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_VIDEO_CACHE)) {
        db.createObjectStore(STORE_VIDEO_CACHE, { keyPath: 'cacheKey' });
      }
      if (!db.objectStoreNames.contains(STORE_PREVIEW_DRAFT)) {
        db.createObjectStore(STORE_PREVIEW_DRAFT, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không thể mở bộ nhớ đệm Music Sync.'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function buildAnalysisCacheKey(fingerprint: string): string {
  return `${fingerprint}::${MUSIC_SYNC_ALGORITHM_VERSION}::v${MUSIC_SYNC_ANALYSIS_VERSION}`;
}

export async function getCachedMusicAnalysis(
  fingerprint: string
): Promise<MusicAnalysisResult | null> {
  try {
    const db = await openMusicSyncDb();
    const key = buildAnalysisCacheKey(fingerprint);
    const tx = db.transaction(STORE_MUSIC_CACHE, 'readwrite');
    const store = tx.objectStore(STORE_MUSIC_CACHE);
    const rec = await idbReq<CachedMusicRecord | undefined>(store.get(key));
    if (!rec) return null;

    if (
      rec.algorithmVersion !== MUSIC_SYNC_ALGORITHM_VERSION ||
      rec.analysisVersion !== MUSIC_SYNC_ANALYSIS_VERSION ||
      Date.now() - rec.createdAt > CACHE_TTL_MS
    ) {
      store.delete(key);
      return null;
    }

    rec.lastAccessedAt = Date.now();
    store.put(rec);
    return rec.data;
  } catch {
    return null;
  }
}

export async function saveCachedMusicAnalysis(
  analysis: MusicAnalysisResult
): Promise<void> {
  try {
    const db = await openMusicSyncDb();
    const key = buildAnalysisCacheKey(analysis.fingerprint);
    const record: CachedMusicRecord = {
      cacheKey: key,
      fingerprint: analysis.fingerprint,
      algorithmVersion: analysis.algorithmVersion,
      analysisVersion: analysis.analysisVersion,
      createdAt: analysis.createdAt,
      lastAccessedAt: Date.now(),
      data: analysis,
    };
    const tx = db.transaction(STORE_MUSIC_CACHE, 'readwrite');
    const store = tx.objectStore(STORE_MUSIC_CACHE);
    await idbReq(store.put(record));
    await cleanupStoreEntries(db, STORE_MUSIC_CACHE, MAX_MUSIC_CACHE_ENTRIES);
  } catch {
    // Non-fatal cache error
  }
}

export async function getCachedVideoAnalysis(
  fingerprint: string,
  requiredQuality?: 'full' | 'adaptive_low'
): Promise<SourceVideoAnalysis | null> {
  try {
    const db = await openMusicSyncDb();
    const key = buildAnalysisCacheKey(fingerprint);
    const tx = db.transaction(STORE_VIDEO_CACHE, 'readwrite');
    const store = tx.objectStore(STORE_VIDEO_CACHE);
    const rec = await idbReq<CachedVideoRecord | undefined>(store.get(key));
    if (!rec) return null;

    if (
      rec.algorithmVersion !== MUSIC_SYNC_ALGORITHM_VERSION ||
      rec.analysisVersion !== MUSIC_SYNC_ANALYSIS_VERSION ||
      Date.now() - rec.createdAt > CACHE_TTL_MS
    ) {
      store.delete(key);
      return null;
    }

    // If caller needs full quality and cached was adaptive_low, still usable if low-end, else recompute
    if (requiredQuality === 'full' && rec.data.analysisQuality === 'adaptive_low') {
      return null;
    }

    rec.lastAccessedAt = Date.now();
    store.put(rec);
    return rec.data;
  } catch {
    return null;
  }
}

export async function saveCachedVideoAnalysis(
  analysis: SourceVideoAnalysis
): Promise<void> {
  try {
    const db = await openMusicSyncDb();
    const key = buildAnalysisCacheKey(analysis.fingerprint);
    const record: CachedVideoRecord = {
      cacheKey: key,
      fingerprint: analysis.fingerprint,
      algorithmVersion: analysis.algorithmVersion,
      analysisVersion: analysis.analysisVersion,
      createdAt: analysis.createdAt,
      lastAccessedAt: Date.now(),
      data: analysis,
    };
    const tx = db.transaction(STORE_VIDEO_CACHE, 'readwrite');
    const store = tx.objectStore(STORE_VIDEO_CACHE);
    await idbReq(store.put(record));
    await cleanupStoreEntries(db, STORE_VIDEO_CACHE, MAX_VIDEO_CACHE_ENTRIES);
  } catch {
    // Non-fatal cache error
  }
}

async function cleanupStoreEntries(
  db: IDBDatabase,
  storeName: string,
  maxEntries: number
): Promise<void> {
  try {
    const tx = db.transaction(storeName, 'readwrite');
    const store = tx.objectStore(storeName);
    const all = await idbReq<Array<{ cacheKey: string; createdAt: number; lastAccessedAt?: number; algorithmVersion: string; analysisVersion: number }>>(
      store.getAll()
    );
    const now = Date.now();
    const valid: typeof all = [];
    for (const item of all) {
      const expired =
        item.algorithmVersion !== MUSIC_SYNC_ALGORITHM_VERSION ||
        item.analysisVersion !== MUSIC_SYNC_ANALYSIS_VERSION ||
        now - item.createdAt > CACHE_TTL_MS;
      if (expired) {
        store.delete(item.cacheKey);
      } else {
        valid.push(item);
      }
    }
    if (valid.length > maxEntries) {
      valid.sort((a, b) => (a.lastAccessedAt ?? a.createdAt) - (b.lastAccessedAt ?? b.createdAt));
      const excess = valid.length - maxEntries;
      for (let i = 0; i < excess; i++) {
        store.delete(valid[i].cacheKey);
      }
    }
  } catch {
    // ignore cleanup error
  }
}

/**
 * Clears ONLY analysis caches (Music & Video). Never removes unapplied Preview Draft!
 */
export async function clearMusicSyncAnalysisCache(): Promise<void> {
  try {
    const db = await openMusicSyncDb();
    const tx = db.transaction([STORE_MUSIC_CACHE, STORE_VIDEO_CACHE], 'readwrite');
    tx.objectStore(STORE_MUSIC_CACHE).clear();
    tx.objectStore(STORE_VIDEO_CACHE).clear();
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

export async function getMusicSyncCacheStats(): Promise<{
  musicCount: number;
  videoCount: number;
}> {
  try {
    const db = await openMusicSyncDb();
    const tx = db.transaction([STORE_MUSIC_CACHE, STORE_VIDEO_CACHE], 'readonly');
    const [musicCount, videoCount] = await Promise.all([
      idbReq<number>(tx.objectStore(STORE_MUSIC_CACHE).count()),
      idbReq<number>(tx.objectStore(STORE_VIDEO_CACHE).count()),
    ]);
    return { musicCount, videoCount };
  } catch {
    return { musicCount: 0, videoCount: 0 };
  }
}

// ---------- Unapplied Preview Draft Persistence (Independent from Cache) ----------

export async function saveMusicSyncPreviewDraft(
  state: PersistedMusicSyncPreviewState,
  assetsToPersist: MediaAsset[]
): Promise<void> {
  try {
    for (const asset of assetsToPersist) {
      if (asset.blob) {
        const existing = await getMediaBlobFromDb(asset.id);
        if (!existing) {
          await saveMediaBlobToDb(asset.id, asset.blob, asset.name);
        }
      }
    }
    const db = await openMusicSyncDb();
    const tx = db.transaction(STORE_PREVIEW_DRAFT, 'readwrite');
    await idbReq(tx.objectStore(STORE_PREVIEW_DRAFT).put(state));
  } catch {
    // non-fatal
  }
}

export async function loadMusicSyncPreviewDraft(): Promise<{
  state: PersistedMusicSyncPreviewState;
  rehydratedAssets: MediaAsset[];
  missingAssetIds: string[];
} | null> {
  try {
    const db = await openMusicSyncDb();
    const tx = db.transaction(STORE_PREVIEW_DRAFT, 'readonly');
    const raw = await idbReq<PersistedMusicSyncPreviewState | undefined>(
      tx.objectStore(STORE_PREVIEW_DRAFT).get('active_preview')
    );
    if (!raw || !raw.sequence) return null;

    const rehydratedAssets: MediaAsset[] = [];
    const missingAssetIds: string[] = [];

    for (const desc of raw.assetDescriptors || []) {
      const blob = await getMediaBlobFromDb(desc.id);
      if (blob) {
        rehydratedAssets.push({
          ...desc,
          blob,
          objectUrl: URL.createObjectURL(blob),
        });
      } else {
        missingAssetIds.push(desc.id);
      }
    }

    return {
      state: raw,
      rehydratedAssets,
      missingAssetIds,
    };
  } catch {
    return null;
  }
}

export async function clearMusicSyncPreviewDraft(): Promise<void> {
  try {
    const db = await openMusicSyncDb();
    const tx = db.transaction(STORE_PREVIEW_DRAFT, 'readwrite');
    await idbReq(tx.objectStore(STORE_PREVIEW_DRAFT).delete('active_preview'));
  } catch {
    // ignore
  }
}
