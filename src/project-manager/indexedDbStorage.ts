import {
  BrandKitConfig,
  MediaAsset,
  ProjectState,
  StoredProjectSummary,
} from '../types/studio';
import {
  BatchPresetTemplate,
  BrandAssetFolder,
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  DEFAULT_BRAND_ASSET_FOLDERS,
  ExportScreenConfig,
  IntroOutroPreset,
  SharedIntroOutroConfig,
  TemplateVersionSnapshot,
  VideoTemplateDefinition,
} from '../types/template';
import { getProjectDuration } from '../utils/timecode';

const DB_NAME = 'thien_linh_video_studio_db';
const DB_VERSION = 8;

const STORE_PROJECTS = 'projects';
const STORE_MEDIA = 'mediaFiles';
const STORE_BRAND_KIT = 'brandKit';
const STORE_META = 'meta';
const STORE_TEMPLATES = 'templates';
const STORE_BRAND_LOGOS = 'brandLogos';
const STORE_INTRO_OUTRO = 'introOutroConfig';
const STORE_BRAND_ASSETS = 'brandAssets';
const STORE_CUBE_LUTS = 'cubeLuts';
const STORE_INTRO_OUTRO_PRESETS = 'introOutroPresets';
const STORE_TEMPLATE_VERSIONS = 'templateVersions';
const STORE_AUTH_META = 'authMeta';
const STORE_BATCH_PRESETS = 'batchPresets';

export const STORE_SUPER_ASSETS = 'superAssets';
export const STORE_SUPER_MESSAGES = 'superMessages';
export const STORE_SUPER_KNOWLEDGE = 'superKnowledgeDocs';
export const STORE_SUPER_BRAND_VOICE = 'superBrandVoice';
export const STORE_SUPER_STATE = 'superWorkspaceState';
export const STORE_MOTION_TEMPLATES = 'motionTemplates';
export const STORE_MOTION_VERSIONS = 'motionTemplateVersions';
export const STORE_MOTION_TITLE_TEMPLATES = 'motionTitleTemplates';
export const STORE_MOTION_TITLE_VERSIONS = 'motionTitleVersions';
export const STORE_BATCH_ROOMS = 'batchRooms';
export const STORE_BATCH_PLAN_SNAPSHOTS = 'batchPlanSnapshots';
export const STORE_BATCH_VIDEO_TEMPLATES = 'batchVideoTemplates';

interface SerializedMediaDescriptor {
  id: string;
  name: string;
  type: MediaAsset['type'];
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  isVfr?: boolean;
  hasAudio?: boolean;
  thumbnailUrl?: string;
  waveformPeaks?: number[];
  createdAt: number;
  isBrandAsset?: boolean;
}

interface SerializedProject {
  id: string;
  name: string;
  aspectRatio: ProjectState['aspectRatio'];
  fps: number;
  resolution: ProjectState['resolution'];
  tracks: ProjectState['tracks'];
  clips: ProjectState['clips'];
  media: SerializedMediaDescriptor[];
  sequences?: ProjectState['sequences'];
  activeSequenceId?: string;
  sourceTemplateId?: string;
  sourceTemplateName?: string;
  globalColor?: ProjectState['globalColor'];
  updatedAt: number;
  createdAt: number;
}

interface SerializedBrandLogo {
  id: string;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  blob: Blob;
  isDefault: boolean;
  createdAt: number;
}

interface SerializedBrandAsset {
  id: string;
  name: string;
  category: BrandAssetItem['category'];
  folderId?: string;
  mimeType: string;
  mediaType: BrandAssetItem['mediaType'];
  width: number;
  height: number;
  duration?: number;
  size: number;
  blob: Blob;
  svgSource?: string;
  fontFamily?: string;
  fontFormat?: string;
  tags: string[];
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
}

interface SerializedCubeLut {
  id: string;
  name: string;
  title: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  dataBuffer: ArrayBuffer;
  fileSize: number;
  createdAt: number;
}

export function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MEDIA)) {
        db.createObjectStore(STORE_MEDIA, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BRAND_KIT)) {
        db.createObjectStore(STORE_BRAND_KIT, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_TEMPLATES)) {
        db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BRAND_LOGOS)) {
        db.createObjectStore(STORE_BRAND_LOGOS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_INTRO_OUTRO)) {
        db.createObjectStore(STORE_INTRO_OUTRO, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_BRAND_ASSETS)) {
        db.createObjectStore(STORE_BRAND_ASSETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_CUBE_LUTS)) {
        db.createObjectStore(STORE_CUBE_LUTS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_INTRO_OUTRO_PRESETS)) {
        db.createObjectStore(STORE_INTRO_OUTRO_PRESETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TEMPLATE_VERSIONS)) {
        const versionStore = db.createObjectStore(STORE_TEMPLATE_VERSIONS, { keyPath: 'id' });
        versionStore.createIndex('templateId', 'templateId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_AUTH_META)) {
        db.createObjectStore(STORE_AUTH_META, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_BATCH_PRESETS)) {
        db.createObjectStore(STORE_BATCH_PRESETS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SUPER_ASSETS)) {
        const superAssetStore = db.createObjectStore(STORE_SUPER_ASSETS, { keyPath: 'id' });
        superAssetStore.createIndex('group', 'group', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_SUPER_MESSAGES)) {
        db.createObjectStore(STORE_SUPER_MESSAGES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SUPER_KNOWLEDGE)) {
        db.createObjectStore(STORE_SUPER_KNOWLEDGE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SUPER_BRAND_VOICE)) {
        db.createObjectStore(STORE_SUPER_BRAND_VOICE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_SUPER_STATE)) {
        db.createObjectStore(STORE_SUPER_STATE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(STORE_MOTION_TEMPLATES)) {
        db.createObjectStore(STORE_MOTION_TEMPLATES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MOTION_VERSIONS)) {
        const motionVerStore = db.createObjectStore(STORE_MOTION_VERSIONS, { keyPath: 'id' });
        motionVerStore.createIndex('templateId', 'templateId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_TEMPLATES)) {
        db.createObjectStore(STORE_MOTION_TITLE_TEMPLATES, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_VERSIONS)) {
        const mtVerStore = db.createObjectStore(STORE_MOTION_TITLE_VERSIONS, { keyPath: 'id' });
        mtVerStore.createIndex('templateId', 'templateId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BATCH_ROOMS)) {
        db.createObjectStore(STORE_BATCH_ROOMS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BATCH_PLAN_SNAPSHOTS)) {
        const snapStore = db.createObjectStore(STORE_BATCH_PLAN_SNAPSHOTS, {
          keyPath: 'snapshotId',
        });
        snapStore.createIndex('batchProjectId', 'batchProjectId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_BATCH_VIDEO_TEMPLATES)) {
        db.createObjectStore(STORE_BATCH_VIDEO_TEMPLATES, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Không thể mở IndexedDB.'));
  });
}

function idbReq<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveMediaBlobToDb(id: string, blob: Blob, name: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_MEDIA, 'readwrite');
  const store = tx.objectStore(STORE_MEDIA);
  await idbReq(store.put({ id, blob, name, savedAt: Date.now() }));
}

export async function getMediaBlobFromDb(id: string): Promise<Blob | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_MEDIA, 'readonly');
  const store = tx.objectStore(STORE_MEDIA);
  const record = await idbReq<{ id: string; blob: Blob } | undefined>(store.get(id));
  return record?.blob ?? null;
}

export async function saveProjectToDb(project: ProjectState): Promise<void> {
  const db = await openDatabase();

  // Persist any media blobs not yet saved
  for (const m of project.media) {
    if (m.blob) {
      const existing = await getMediaBlobFromDb(m.id);
      if (!existing) {
        await saveMediaBlobToDb(m.id, m.blob, m.name);
      }
    }
  }

  const serialized: SerializedProject = {
    id: project.id,
    name: project.name,
    aspectRatio: project.aspectRatio,
    fps: project.fps,
    resolution: project.resolution,
    tracks: project.tracks,
    clips: project.clips,
    media: project.media.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      mimeType: m.mimeType,
      size: m.size,
      duration: m.duration,
      width: m.width,
      height: m.height,
      fps: m.fps,
      isVfr: m.isVfr,
      hasAudio: m.hasAudio,
      thumbnailUrl: m.thumbnailUrl,
      waveformPeaks: m.waveformPeaks,
      createdAt: m.createdAt,
      isBrandAsset: m.isBrandAsset,
    })),
    sourceTemplateId: project.sourceTemplateId,
    sourceTemplateName: project.sourceTemplateName,
    sequences: project.sequences,
    activeSequenceId: project.activeSequenceId,
    globalColor: project.globalColor,
    updatedAt: Date.now(),
    createdAt: project.createdAt,
  };

  const tx = db.transaction([STORE_PROJECTS, STORE_META], 'readwrite');
  tx.objectStore(STORE_PROJECTS).put(serialized);
  tx.objectStore(STORE_META).put({ key: 'lastActiveProjectId', value: project.id });

  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function loadProjectFromDb(projectId: string): Promise<ProjectState | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PROJECTS, 'readonly');
  const raw = await idbReq<SerializedProject | undefined>(
    tx.objectStore(STORE_PROJECTS).get(projectId)
  );
  if (!raw) return null;

  const rehydratedMedia: MediaAsset[] = [];
  for (const item of raw.media) {
    const blob = await getMediaBlobFromDb(item.id);
    if (blob) {
      rehydratedMedia.push({
        ...item,
        blob,
        objectUrl: URL.createObjectURL(blob),
      });
    } else {
      rehydratedMedia.push({
        ...item,
        objectUrl: '',
      });
    }
  }

  return {
    id: raw.id,
    name: raw.name,
    aspectRatio: raw.aspectRatio,
    fps: raw.fps,
    resolution: raw.resolution,
    tracks: raw.tracks,
    clips: raw.clips,
    media: rehydratedMedia,
    sourceTemplateId: raw.sourceTemplateId,
    sourceTemplateName: raw.sourceTemplateName,
    sequences: raw.sequences,
    activeSequenceId: raw.activeSequenceId,
    globalColor: raw.globalColor,
    updatedAt: raw.updatedAt,
    createdAt: raw.createdAt,
  };
}

export async function getLastActiveProjectId(): Promise<string | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<{ key: string; value: string } | undefined>(
    tx.objectStore(STORE_META).get('lastActiveProjectId')
  );
  return rec?.value ?? null;
}

export async function listProjectsFromDb(): Promise<StoredProjectSummary[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PROJECTS, 'readonly');
  const all = await idbReq<SerializedProject[]>(tx.objectStore(STORE_PROJECTS).getAll());
  return all
    .map((p) => ({
      id: p.id,
      name: p.name,
      aspectRatio: p.aspectRatio,
      clipCount: p.clips.length,
      mediaCount: p.media.length,
      duration: getProjectDuration(p.clips),
      updatedAt: p.updatedAt,
      createdAt: p.createdAt,
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProjectFromDb(projectId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_PROJECTS, 'readwrite');
  await idbReq(tx.objectStore(STORE_PROJECTS).delete(projectId));
}

export async function saveBrandKitToDb(config: BrandKitConfig): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_KIT, 'readwrite');
  await idbReq(tx.objectStore(STORE_BRAND_KIT).put({ key: 'default', config }));
}

export async function loadBrandKitFromDb(): Promise<BrandKitConfig | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_KIT, 'readonly');
  const rec = await idbReq<{ key: string; config: BrandKitConfig } | undefined>(
    tx.objectStore(STORE_BRAND_KIT).get('default')
  );
  return rec?.config ?? null;
}

export interface ExportedProjectJson {
  studio: 'Thiện Linh Video Studio';
  schemaVersion: 1;
  exportedAt: string;
  huongDanQuanLyFileNguon: string[];
  project: SerializedProject;
}

export function buildProjectJsonExport(project: ProjectState): ExportedProjectJson {
  return {
    studio: 'Thiện Linh Video Studio',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    huongDanQuanLyFileNguon: [
      'Tệp JSON này lưu toàn bộ cấu trúc Timeline, lớp chữ, vị trí logo, cắt ghép và thông số âm thanh.',
      'Để giữ dung lượng nhẹ, video/nhạc gốc không nhúng trực tiếp trong JSON mà được lưu trên IndexedDB của trình duyệt này.',
      'Nếu mở trên máy tính khác, hãy nhập lại các tệp nguồn cùng tên trong danh sách media bên dưới vào Media Library.',
    ],
    project: {
      id: project.id,
      name: project.name,
      aspectRatio: project.aspectRatio,
      fps: project.fps,
      resolution: project.resolution,
      tracks: project.tracks,
      clips: project.clips,
      media: project.media.map((m) => ({
        id: m.id,
        name: m.name,
        type: m.type,
        mimeType: m.mimeType,
        size: m.size,
        duration: m.duration,
        width: m.width,
        height: m.height,
        fps: m.fps,
        isVfr: m.isVfr,
        hasAudio: m.hasAudio,
        waveformPeaks: m.waveformPeaks,
        createdAt: m.createdAt,
        isBrandAsset: m.isBrandAsset,
      })),
      sourceTemplateId: project.sourceTemplateId,
      sourceTemplateName: project.sourceTemplateName,
      sequences: project.sequences,
      activeSequenceId: project.activeSequenceId,
      globalColor: project.globalColor,
      updatedAt: project.updatedAt,
      createdAt: project.createdAt,
    },
  };
}

// ---------- Video Template Studio Storage (Independent from Projects) ----------

export async function saveTemplateToDb(
  template: VideoTemplateDefinition,
  preserveUpdatedAt = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TEMPLATES, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_TEMPLATES).put({
      ...template,
      updatedAt: preserveUpdatedAt && template.updatedAt ? template.updatedAt : Date.now(),
    })
  );
}

export async function listCustomTemplatesFromDb(): Promise<VideoTemplateDefinition[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TEMPLATES, 'readonly');
  const all = await idbReq<VideoTemplateDefinition[]>(tx.objectStore(STORE_TEMPLATES).getAll());
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteTemplateFromDb(templateId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TEMPLATES, 'readwrite');
  await idbReq(tx.objectStore(STORE_TEMPLATES).delete(templateId));
}

// ---------- Brand Logo Asset Manager Storage ----------

export async function saveBrandLogoToDb(logo: BrandLogoAsset): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_LOGOS, 'readwrite');
  const record: SerializedBrandLogo = {
    id: logo.id,
    name: logo.name,
    mimeType: logo.mimeType,
    width: logo.width,
    height: logo.height,
    size: logo.size,
    blob: logo.blob,
    isDefault: logo.isDefault,
    createdAt: logo.createdAt,
  };
  await idbReq(tx.objectStore(STORE_BRAND_LOGOS).put(record));
}

export async function listBrandLogosFromDb(): Promise<BrandLogoAsset[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_LOGOS, 'readonly');
  const all = await idbReq<SerializedBrandLogo[]>(tx.objectStore(STORE_BRAND_LOGOS).getAll());
  return all
    .map((rec) => ({
      ...rec,
      objectUrl: URL.createObjectURL(rec.blob),
    }))
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || b.createdAt - a.createdAt);
}

export async function deleteBrandLogoFromDb(logoId: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_LOGOS, 'readwrite');
  await idbReq(tx.objectStore(STORE_BRAND_LOGOS).delete(logoId));
}

// ---------- Shared Intro / Outro Config Storage ----------

export async function saveSharedIntroOutroToDb(config: SharedIntroOutroConfig): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_INTRO_OUTRO, 'readwrite');
  await idbReq(tx.objectStore(STORE_INTRO_OUTRO).put({ key: 'shared', config }));
}

export async function loadSharedIntroOutroFromDb(): Promise<SharedIntroOutroConfig | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_INTRO_OUTRO, 'readonly');
  const rec = await idbReq<{ key: string; config: SharedIntroOutroConfig } | undefined>(
    tx.objectStore(STORE_INTRO_OUTRO).get('shared')
  );
  return rec?.config ?? null;
}

// ---------- Expanded Brand Asset Library (v3) ----------

const brandAssetListeners = new Set<() => void>();

export function subscribeBrandAssetsChange(listener: () => void): () => void {
  brandAssetListeners.add(listener);
  return () => {
    brandAssetListeners.delete(listener);
  };
}

export function notifyBrandAssetsChange(): void {
  for (const listener of brandAssetListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber error
    }
  }
}

export async function saveBrandAssetToDb(
  asset: BrandAssetItem,
  preserveUpdatedAt = false,
  silent = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_ASSETS, 'readwrite');
  const rec: SerializedBrandAsset = {
    id: asset.id,
    name: asset.name,
    category: asset.category,
    folderId: asset.folderId,
    mimeType: asset.mimeType,
    mediaType: asset.mediaType,
    width: asset.width,
    height: asset.height,
    duration: asset.duration,
    size: asset.size,
    blob: asset.blob,
    svgSource: asset.svgSource,
    fontFamily: asset.fontFamily,
    fontFormat: asset.fontFormat,
    tags: asset.tags,
    isDefault: asset.isDefault,
    createdAt: asset.createdAt,
    updatedAt: preserveUpdatedAt && asset.updatedAt ? asset.updatedAt : Date.now(),
  };
  await idbReq(tx.objectStore(STORE_BRAND_ASSETS).put(rec));
  if (!silent) {
    notifyBrandAssetsChange();
  }
}

export async function listBrandAssetsFromDb(): Promise<BrandAssetItem[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_ASSETS, 'readonly');
  const all = await idbReq<SerializedBrandAsset[]>(tx.objectStore(STORE_BRAND_ASSETS).getAll());
  return all
    .map((rec) => ({
      ...rec,
      objectUrl: URL.createObjectURL(rec.blob),
    }))
    .sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || b.updatedAt - a.updatedAt);
}

export async function deleteBrandAssetFromDb(
  assetId: string,
  silent = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BRAND_ASSETS, 'readwrite');
  await idbReq(tx.objectStore(STORE_BRAND_ASSETS).delete(assetId));
  if (!silent) {
    notifyBrandAssetsChange();
  }
}

export async function saveBrandAssetFoldersToDb(
  folders: BrandAssetFolder[],
  silent = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key: 'brandAssetFolders',
      value: folders,
    })
  );
  if (!silent) {
    notifyBrandAssetsChange();
  }
}

export async function loadBrandAssetFoldersFromDb(): Promise<BrandAssetFolder[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<{ key: string; value: BrandAssetFolder[] } | undefined>(
    tx.objectStore(STORE_META).get('brandAssetFolders')
  );
  const custom = Array.isArray(rec?.value)
    ? rec.value.filter((f) => !DEFAULT_BRAND_ASSET_FOLDERS.some((sys) => sys.id === f.id))
    : [];
  return [...DEFAULT_BRAND_ASSET_FOLDERS, ...custom];
}

// ---------- 3D Cube LUT Storage (v3) ----------

const cubeLutListeners = new Set<() => void>();

export function subscribeCubeLutsChange(listener: () => void): () => void {
  cubeLutListeners.add(listener);
  return () => {
    cubeLutListeners.delete(listener);
  };
}

export function notifyCubeLutsChange(): void {
  for (const listener of cubeLutListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber error
    }
  }
}

export async function saveCubeLutToDb(
  lut: CubeLutAsset,
  silent = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_CUBE_LUTS, 'readwrite');
  const bufferCopy = lut.data.slice().buffer;
  const rec: SerializedCubeLut = {
    id: lut.id,
    name: lut.name,
    title: lut.title,
    size: lut.size,
    domainMin: lut.domainMin,
    domainMax: lut.domainMax,
    dataBuffer: bufferCopy,
    fileSize: lut.fileSize,
    createdAt: lut.createdAt,
  };
  await idbReq(tx.objectStore(STORE_CUBE_LUTS).put(rec));
  if (!silent) {
    notifyCubeLutsChange();
  }
}

export async function listCubeLutsFromDb(): Promise<CubeLutAsset[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_CUBE_LUTS, 'readonly');
  const all = await idbReq<SerializedCubeLut[]>(tx.objectStore(STORE_CUBE_LUTS).getAll());
  return all
    .map((rec) => ({
      id: rec.id,
      name: rec.name,
      title: rec.title,
      size: rec.size,
      domainMin: rec.domainMin,
      domainMax: rec.domainMax,
      data: new Float32Array(rec.dataBuffer),
      fileSize: rec.fileSize,
      createdAt: rec.createdAt,
    }))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function deleteCubeLutFromDb(
  lutId: string,
  silent = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_CUBE_LUTS, 'readwrite');
  await idbReq(tx.objectStore(STORE_CUBE_LUTS).delete(lutId));
  if (!silent) {
    notifyCubeLutsChange();
  }
}

// ---------- Intro / Outro Reusable Presets (v3) ----------

export async function saveIntroOutroPresetToDb(
  preset: IntroOutroPreset,
  preserveUpdatedAt = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_INTRO_OUTRO_PRESETS, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_INTRO_OUTRO_PRESETS).put({
      ...preset,
      updatedAt: preserveUpdatedAt && preset.updatedAt ? preset.updatedAt : Date.now(),
    })
  );
}

export async function listIntroOutroPresetsFromDb(): Promise<IntroOutroPreset[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_INTRO_OUTRO_PRESETS, 'readonly');
  const all = await idbReq<IntroOutroPreset[]>(
    tx.objectStore(STORE_INTRO_OUTRO_PRESETS).getAll()
  );
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteIntroOutroPresetFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_INTRO_OUTRO_PRESETS, 'readwrite');
  await idbReq(tx.objectStore(STORE_INTRO_OUTRO_PRESETS).delete(id));
}

// ---------- Template Version History (v3) ----------

export async function saveTemplateVersionToDb(snapshot: TemplateVersionSnapshot): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TEMPLATE_VERSIONS, 'readwrite');
  await idbReq(tx.objectStore(STORE_TEMPLATE_VERSIONS).put(snapshot));
}

export async function listTemplateVersionsFromDb(
  templateId: string
): Promise<TemplateVersionSnapshot[]> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_TEMPLATE_VERSIONS, 'readonly');
  const index = tx.objectStore(STORE_TEMPLATE_VERSIONS).index('templateId');
  const all = await idbReq<TemplateVersionSnapshot[]>(index.getAll(templateId));
  return all.sort((a, b) => b.version - a.version || b.createdAt - a.createdAt);
}

export async function deleteTemplateVersionsForTemplateFromDb(templateId: string): Promise<void> {
  const versions = await listTemplateVersionsFromDb(templateId);
  if (versions.length === 0) return;
  const db = await openDatabase();
  const tx = db.transaction(STORE_TEMPLATE_VERSIONS, 'readwrite');
  const store = tx.objectStore(STORE_TEMPLATE_VERSIONS);
  for (const v of versions) {
    store.delete(v.id);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- Auth Meta Storage (v3) ----------

export async function saveAuthMetaValue(key: string, value: unknown): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AUTH_META, 'readwrite');
  await idbReq(tx.objectStore(STORE_AUTH_META).put({ key, value }));
}

export async function loadAuthMetaValue<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_AUTH_META, 'readonly');
  const rec = await idbReq<{ key: string; value: T } | undefined>(
    tx.objectStore(STORE_AUTH_META).get(key)
  );
  return rec?.value ?? null;
}

// ---------- Export Waiting Screen Config (Admin Designed) ----------

export async function saveExportScreenConfigToDb(
  config: ExportScreenConfig,
  preserveUpdatedAt = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key: 'exportScreenConfig',
      value: {
        ...config,
        updatedAt: preserveUpdatedAt && config.updatedAt ? config.updatedAt : Date.now(),
      },
    })
  );
}

export async function loadExportScreenConfigFromDb(): Promise<ExportScreenConfig | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<{ key: string; value: ExportScreenConfig } | undefined>(
    tx.objectStore(STORE_META).get('exportScreenConfig')
  );
  return rec?.value ?? null;
}

// ---------- Google Drive Cloud Sync Config (Non-secret metadata only) ----------

export async function saveGoogleDriveConfigToDb(
  config: import('../types/template').GoogleDriveSyncConfig
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key: 'googleDriveSyncConfig',
      value: config,
    })
  );
}

export async function loadGoogleDriveConfigFromDb(): Promise<
  import('../types/template').GoogleDriveSyncConfig | null
> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<
    { key: string; value: import('../types/template').GoogleDriveSyncConfig } | undefined
  >(tx.objectStore(STORE_META).get('googleDriveSyncConfig'));
  return rec?.value ?? null;
}

// ---------- Title Design Templates & Free/Pro Access Permissions ----------

export async function loadTitleTemplatesFromDb(): Promise<
  import('../types/template').TitleDesignTemplate[] | null
> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<
    { key: string; value: import('../types/template').TitleDesignTemplate[] } | undefined
  >(tx.objectStore(STORE_META).get('titleDesignTemplates'));
  return Array.isArray(rec?.value) ? rec.value : null;
}

export async function saveTitleTemplatesToDb(
  items: import('../types/template').TitleDesignTemplate[]
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key: 'titleDesignTemplates',
      value: items,
    })
  );
}

export async function loadTitleTemplateAccessFromDb(): Promise<
  import('../types/template').TitleTemplateAccessConfig | null
> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<
    { key: string; value: import('../types/template').TitleTemplateAccessConfig } | undefined
  >(tx.objectStore(STORE_META).get('titleTemplateAccessConfig'));
  return rec?.value ?? null;
}

export async function saveTitleTemplateAccessToDb(
  config: import('../types/template').TitleTemplateAccessConfig
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key: 'titleTemplateAccessConfig',
      value: config,
    })
  );
}

// ---------- Generic Meta Key-Value Helpers (Profile System & Batch Snapshots) ----------

export async function loadMetaValue<T>(key: string): Promise<T | null> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<{ key: string; value: T } | undefined>(
    tx.objectStore(STORE_META).get(key)
  );
  return rec?.value !== undefined ? rec.value : null;
}

export async function saveMetaValue<T>(key: string, value: T): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key,
      value,
    })
  );
}

export async function deleteMetaValue(key: string): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(tx.objectStore(STORE_META).delete(key));
}

// ---------- Startup Splash Screen Config (Admin Designed) ----------

export async function saveStartupSplashConfigToDb(
  config: import('../types/template').StartupSplashConfig,
  preserveUpdatedAt = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readwrite');
  await idbReq(
    tx.objectStore(STORE_META).put({
      key: 'startupSplashConfig',
      value: {
        ...config,
        updatedAt: preserveUpdatedAt && config.updatedAt ? config.updatedAt : Date.now(),
      },
    })
  );
}

export async function loadStartupSplashConfigFromDb(): Promise<
  import('../types/template').StartupSplashConfig | null
> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_META, 'readonly');
  const rec = await idbReq<
    { key: string; value: import('../types/template').StartupSplashConfig } | undefined
  >(tx.objectStore(STORE_META).get('startupSplashConfig'));
  return rec?.value ?? null;
}

// ---------- Batch Rhythm Preset Templates (v4) ----------

const batchPresetListeners = new Set<() => void>();

export function subscribeBatchPresetsChange(listener: () => void): () => void {
  batchPresetListeners.add(listener);
  return () => {
    batchPresetListeners.delete(listener);
  };
}

export function notifyBatchPresetsChange(): void {
  for (const listener of batchPresetListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber error
    }
  }
}

export async function saveBatchPresetToDb(
  preset: BatchPresetTemplate,
  silent = false
): Promise<void> {
  const db = await openDatabase();
  const tx = db.transaction(STORE_BATCH_PRESETS, 'readwrite');
  await idbReq(tx.objectStore(STORE_BATCH_PRESETS).put(preset));
  if (!silent) {
    notifyBatchPresetsChange();
  }
}

export async function listBatchPresetsFromDb(): Promise<BatchPresetTemplate[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_PRESETS)) {
    return [];
  }
  const tx = db.transaction(STORE_BATCH_PRESETS, 'readonly');
  const all = await idbReq<BatchPresetTemplate[]>(
    tx.objectStore(STORE_BATCH_PRESETS).getAll()
  );
  return all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

export async function deleteBatchPresetFromDb(
  id: string,
  silent = false
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_BATCH_PRESETS)) {
    return;
  }
  const tx = db.transaction(STORE_BATCH_PRESETS, 'readwrite');
  await idbReq(tx.objectStore(STORE_BATCH_PRESETS).delete(id));
  if (!silent) {
    notifyBatchPresetsChange();
  }
}

// ---------- Motion Graphics Studio Templates & Versions (v6) ----------

export async function listMotionTemplatesFromDb<T = unknown>(): Promise<T[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TEMPLATES)) {
    return [];
  }
  const tx = db.transaction(STORE_MOTION_TEMPLATES, 'readonly');
  return idbReq<T[]>(tx.objectStore(STORE_MOTION_TEMPLATES).getAll());
}

export async function saveMotionTemplateToDb<T extends { id: string }>(item: T): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TEMPLATES)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_TEMPLATES, 'readwrite');
  await idbReq(tx.objectStore(STORE_MOTION_TEMPLATES).put(item));
}

export async function saveMotionTemplatesBatchToDb<T extends { id: string }>(
  items: T[]
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TEMPLATES)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_TEMPLATES, 'readwrite');
  const store = tx.objectStore(STORE_MOTION_TEMPLATES);
  for (const item of items) {
    store.put(item);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteMotionTemplateFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TEMPLATES)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_TEMPLATES, 'readwrite');
  await idbReq(tx.objectStore(STORE_MOTION_TEMPLATES).delete(id));
}

export async function listMotionTemplateVersionsFromDb<
  T extends { templateId: string; createdAt?: number }
>(templateId: string): Promise<T[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_VERSIONS)) {
    return [];
  }
  const tx = db.transaction(STORE_MOTION_VERSIONS, 'readonly');
  const store = tx.objectStore(STORE_MOTION_VERSIONS);
  const idx = store.index('templateId');
  const rows = await idbReq<T[]>(idx.getAll(IDBKeyRange.only(templateId)));
  return rows.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export async function saveMotionTemplateVersionToDb<T extends { id: string }>(
  snapshot: T
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_VERSIONS)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_VERSIONS, 'readwrite');
  await idbReq(tx.objectStore(STORE_MOTION_VERSIONS).put(snapshot));
}

export async function deleteMotionTemplateVersionsFromDb(templateId: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_VERSIONS)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_VERSIONS, 'readwrite');
  const store = tx.objectStore(STORE_MOTION_VERSIONS);
  const idx = store.index('templateId');
  const rows = await idbReq<Array<{ id: string }>>(idx.getAll(IDBKeyRange.only(templateId)));
  for (const r of rows) {
    store.delete(r.id);
  }
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ---------- Motion Title Studio Templates & Versions (v7) ----------

export async function listMotionTitleTemplatesFromDb<T = unknown>(): Promise<T[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_TEMPLATES)) {
    return [];
  }
  const tx = db.transaction(STORE_MOTION_TITLE_TEMPLATES, 'readonly');
  return idbReq<T[]>(tx.objectStore(STORE_MOTION_TITLE_TEMPLATES).getAll());
}

export async function saveMotionTitleTemplateToDb<T extends { id: string }>(
  item: T
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_TEMPLATES)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_TITLE_TEMPLATES, 'readwrite');
  await idbReq(tx.objectStore(STORE_MOTION_TITLE_TEMPLATES).put(item));
}

export async function deleteMotionTitleTemplateFromDb(id: string): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_TEMPLATES)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_TITLE_TEMPLATES, 'readwrite');
  await idbReq(tx.objectStore(STORE_MOTION_TITLE_TEMPLATES).delete(id));
}

export async function listMotionTitleVersionsFromDb<
  T extends { templateId: string; createdAt?: string }
>(templateId: string): Promise<T[]> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_VERSIONS)) {
    return [];
  }
  const tx = db.transaction(STORE_MOTION_TITLE_VERSIONS, 'readonly');
  const store = tx.objectStore(STORE_MOTION_TITLE_VERSIONS);
  const idx = store.index('templateId');
  const rows = await idbReq<T[]>(idx.getAll(IDBKeyRange.only(templateId)));
  return rows.sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
}

export async function saveMotionTitleVersionToDb<T extends { id: string }>(
  snapshot: T
): Promise<void> {
  const db = await openDatabase();
  if (!db.objectStoreNames.contains(STORE_MOTION_TITLE_VERSIONS)) {
    return;
  }
  const tx = db.transaction(STORE_MOTION_TITLE_VERSIONS, 'readwrite');
  await idbReq(tx.objectStore(STORE_MOTION_TITLE_VERSIONS).put(snapshot));
}

