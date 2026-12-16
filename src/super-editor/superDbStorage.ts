import {
  STORE_SUPER_ASSETS,
  STORE_SUPER_BRAND_VOICE,
  STORE_SUPER_KNOWLEDGE,
  STORE_SUPER_MESSAGES,
  STORE_SUPER_STATE,
  openDatabase,
} from '../project-manager/indexedDbStorage';
import {
  DEFAULT_SUPER_BRAND_VOICE,
  SuperAssetGroup,
  SuperAssetRecord,
  SuperBrandVoiceConfig,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
  SuperKnowledgeDoc,
  SuperMessageItem,
  SuperPlatformPost,
} from './types';

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

interface SerializedSuperAssetRecord {
  id: string;
  group: SuperAssetGroup;
  name: string;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  isVfr?: boolean;
  hasAudio?: boolean;
  thumbnailUrl?: string;
  blob?: Blob;
  tags: string[];
  note: string;
  markedRanges: SuperAssetRecord['markedRanges'];
  sourceOrigin: SuperAssetRecord['sourceOrigin'];
  driveFileId?: string;
  analysis?: SuperAssetRecord['analysis'];
  createdAt: number;
  updatedAt: number;
}

export async function listSuperAssetsFromDb(): Promise<SuperAssetRecord[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_ASSETS)) return [];
  const tx = db.transaction(STORE_SUPER_ASSETS, 'readonly');
  const all = await idbReq<SerializedSuperAssetRecord[]>(
    tx.objectStore(STORE_SUPER_ASSETS).getAll()
  );
  return all
    .map((rec) => ({
      ...rec,
      tags: Array.isArray(rec.tags) ? rec.tags : [],
      markedRanges: Array.isArray(rec.markedRanges) ? rec.markedRanges : [],
      objectUrl: rec.blob ? URL.createObjectURL(rec.blob) : '',
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveSuperAssetToDb(asset: SuperAssetRecord): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_ASSETS)) return;
  const tx = db.transaction(STORE_SUPER_ASSETS, 'readwrite');
  const serialized: SerializedSuperAssetRecord = {
    id: asset.id,
    group: asset.group,
    name: asset.name,
    mimeType: asset.mimeType,
    size: asset.size,
    duration: asset.duration,
    width: asset.width,
    height: asset.height,
    fps: asset.fps,
    isVfr: asset.isVfr,
    hasAudio: asset.hasAudio,
    thumbnailUrl: asset.thumbnailUrl,
    blob: asset.blob,
    tags: asset.tags,
    note: asset.note,
    markedRanges: asset.markedRanges,
    sourceOrigin: asset.sourceOrigin,
    driveFileId: asset.driveFileId,
    analysis: asset.analysis,
    createdAt: asset.createdAt,
    updatedAt: asset.updatedAt,
  };
  await idbReq(tx.objectStore(STORE_SUPER_ASSETS).put(serialized));
}

export async function deleteSuperAssetFromDb(assetId: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_ASSETS)) return;
  const tx = db.transaction(STORE_SUPER_ASSETS, 'readwrite');
  await idbReq(tx.objectStore(STORE_SUPER_ASSETS).delete(assetId));
}

// ---------- Messages Library ----------

export async function listSuperMessagesFromDb(): Promise<SuperMessageItem[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_MESSAGES)) return [];
  const tx = db.transaction(STORE_SUPER_MESSAGES, 'readonly');
  const all = await idbReq<SuperMessageItem[]>(
    tx.objectStore(STORE_SUPER_MESSAGES).getAll()
  );
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveSuperMessageToDb(msg: SuperMessageItem): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_MESSAGES)) return;
  const tx = db.transaction(STORE_SUPER_MESSAGES, 'readwrite');
  await idbReq(tx.objectStore(STORE_SUPER_MESSAGES).put(msg));
}

export async function deleteSuperMessageFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_MESSAGES)) return;
  const tx = db.transaction(STORE_SUPER_MESSAGES, 'readwrite');
  await idbReq(tx.objectStore(STORE_SUPER_MESSAGES).delete(id));
}

// ---------- Knowledge & Writing Library ----------

export async function listSuperKnowledgeDocsFromDb(): Promise<SuperKnowledgeDoc[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_KNOWLEDGE)) return [];
  const tx = db.transaction(STORE_SUPER_KNOWLEDGE, 'readonly');
  const all = await idbReq<SuperKnowledgeDoc[]>(
    tx.objectStore(STORE_SUPER_KNOWLEDGE).getAll()
  );
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveSuperKnowledgeDocToDb(doc: SuperKnowledgeDoc): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_KNOWLEDGE)) return;
  const tx = db.transaction(STORE_SUPER_KNOWLEDGE, 'readwrite');
  await idbReq(tx.objectStore(STORE_SUPER_KNOWLEDGE).put(doc));
}

export async function deleteSuperKnowledgeDocFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_KNOWLEDGE)) return;
  const tx = db.transaction(STORE_SUPER_KNOWLEDGE, 'readwrite');
  await idbReq(tx.objectStore(STORE_SUPER_KNOWLEDGE).delete(id));
}

export async function loadSuperBrandVoiceFromDb(): Promise<SuperBrandVoiceConfig> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_BRAND_VOICE)) {
    return DEFAULT_SUPER_BRAND_VOICE;
  }
  const tx = db.transaction(STORE_SUPER_BRAND_VOICE, 'readonly');
  const rec = await idbReq<{ key: string; value: SuperBrandVoiceConfig } | undefined>(
    tx.objectStore(STORE_SUPER_BRAND_VOICE).get('brand_voice')
  );
  return rec?.value ?? DEFAULT_SUPER_BRAND_VOICE;
}

export async function saveSuperBrandVoiceToDb(voice: SuperBrandVoiceConfig): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_BRAND_VOICE)) return;
  const tx = db.transaction(STORE_SUPER_BRAND_VOICE, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_SUPER_BRAND_VOICE).put({
      key: 'brand_voice',
      value: { ...voice, updatedAt: Date.now() },
    })
  );
}

// ---------- Super Editor Saved Workspace Snapshot ----------

export interface PersistedSuperWorkspaceSnapshot {
  config: SuperEditorBatchConfig;
  plans: SuperCompositionPlanItem[];
  postsByPlanId: Record<string, SuperPlatformPost[]>;
  updatedAt: number;
}

export async function loadSuperWorkspaceSnapshotFromDb(): Promise<PersistedSuperWorkspaceSnapshot | null> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_STATE)) return null;
  const tx = db.transaction(STORE_SUPER_STATE, 'readonly');
  const rec = await idbReq<
    { key: string; value: PersistedSuperWorkspaceSnapshot } | undefined
  >(tx.objectStore(STORE_SUPER_STATE).get('workspace_snapshot'));
  return rec?.value ?? null;
}

export async function saveSuperWorkspaceSnapshotToDb(
  snapshot: PersistedSuperWorkspaceSnapshot
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_SUPER_STATE)) return;
  const tx = db.transaction(STORE_SUPER_STATE, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_SUPER_STATE).put({
      key: 'workspace_snapshot',
      value: snapshot,
    })
  );
}
