import { parseBatchPresetJsonText } from '../music-sync/batchPresetManager';
import { parseCubeLutText } from '../color-engine/cubeLutParser';
import {
  deleteBatchPresetFromDb,
  deleteBrandAssetFromDb,
  deleteCubeLutFromDb,
  listBatchPresetsFromDb,
  listBrandAssetsFromDb,
  listCubeLutsFromDb,
  loadBrandAssetFoldersFromDb,
  loadGoogleDriveConfigFromDb,
  notifyBatchPresetsChange,
  notifyBrandAssetsChange,
  notifyCubeLutsChange,
  saveBatchPresetToDb,
  saveBrandAssetFoldersToDb,
  saveBrandAssetToDb,
  saveCubeLutToDb,
  saveGoogleDriveConfigToDb,
} from '../project-manager/indexedDbStorage';
import {
  BatchPresetTemplate,
  BrandAssetFolder,
  BrandAssetFolderIconKey,
  BrandAssetItem,
  CubeLutAsset,
  DEFAULT_BRAND_ASSET_FOLDERS,
  DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
  DriveRemoteFileEntry,
  DriveRemoteFolderEntry,
  GoogleDriveSyncConfig,
  PublicDriveSyncedFileRecord,
  defaultCategoryForBrandFolder,
} from '../types/template';
import {
  deriveFontFamilyName,
  detectFontFormat,
  registerBrandFontAsset,
  registerBrandFontAssetsBatch,
} from '../utils/brandFontRegistry';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import {
  PublicDriveServerConfig,
  extractDriveFolderIdFromInput,
  fetchPublicDriveServerConfig,
} from './googleDriveAuth';

const STUDIO_MANIFEST_FILENAME = 'thien-linh-studio-manifest.json';

export class PublicDriveApiError extends Error {
  code: string;
  status: number;
  activationUrl?: string;

  constructor(
    message: string,
    code = 'DRIVE_API_ERROR',
    status = 500,
    activationUrl?: string
  ) {
    super(message);
    this.name = 'PublicDriveApiError';
    this.code = code;
    this.status = status;
    this.activationUrl = activationUrl;
  }
}

export interface DriveSyncProgressEvent {
  phase: 'connecting' | 'scanning' | 'downloading' | 'deleting' | 'done';
  direction?: 'download';
  current: number;
  total: number;
  percent: number;
  filePercent?: number;
  fileSize?: number;
  currentItemId?: string;
  currentItemName?: string;
  itemStatus?: 'downloading' | 'done' | 'error';
  message: string;
}

export interface DriveFolderSummary {
  id: string;
  name: string;
  parents?: string[];
  modifiedTime?: string;
  webViewLink?: string;
}

export interface PublicDriveTreeSnapshot {
  rootFolder: DriveRemoteFolderEntry & { fileCount: number };
  folders: Array<DriveRemoteFolderEntry & { fileCount: number }>;
  files: DriveRemoteFileEntry[];
  fetchedAt: number;
}

export interface PublicDriveSyncResult {
  status: 'synced' | 'no_api_key' | 'no_folder' | 'disabled';
  rootFolder?: DriveRemoteFolderEntry & { fileCount: number };
  folders: BrandAssetFolder[];
  remoteFolders: Array<DriveRemoteFolderEntry & { fileCount: number }>;
  remoteFiles: DriveRemoteFileEntry[];
  addedCount: number;
  updatedCount: number;
  removedCount: number;
  skippedCount: number;
  errorCount: number;
  brandAssets: BrandAssetItem[];
  luts: CubeLutAsset[];
  presets?: BatchPresetTemplate[];
  config: GoogleDriveSyncConfig;
  syncedAt: number;
  message: string;
}

let syncMutexChain: Promise<unknown> = Promise.resolve();

function runSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = syncMutexChain.then(fn, fn);
  syncMutexChain = next.catch(() => {});
  return next;
}

async function parseErrorResponse(res: Response, fallback: string): Promise<PublicDriveApiError> {
  let payload: {
    error?: string;
    code?: string;
    activationUrl?: string;
  } | null = null;
  try {
    payload = (await res.json()) as {
      error?: string;
      code?: string;
      activationUrl?: string;
    };
  } catch {
    // ignore non-json
  }
  return new PublicDriveApiError(
    payload?.error || `${fallback} (HTTP ${res.status})`,
    payload?.code || 'DRIVE_API_ERROR',
    res.status,
    payload?.activationUrl
  );
}

export async function getPublicDriveServerStatus(): Promise<PublicDriveServerConfig> {
  return fetchPublicDriveServerConfig();
}

export async function resolvePublicDriveFolder(rawInput: string): Promise<DriveFolderSummary> {
  const res = await fetch(
    `/api/public-drive/folder?input=${encodeURIComponent(rawInput.trim())}`
  );
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Không thể kết nối tới thư mục Google Drive.');
  }
  return (await res.json()) as DriveFolderSummary;
}

export async function listPublicDriveFolders(options?: {
  parentId?: string;
  search?: string;
}): Promise<DriveFolderSummary[]> {
  const params = new URLSearchParams();
  if (options?.parentId) params.set('parentId', options.parentId);
  if (options?.search?.trim()) params.set('search', options.search.trim());
  const qs = params.toString();
  const res = await fetch(`/api/public-drive/folders${qs ? `?${qs}` : ''}`);
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Không thể tải danh sách thư mục con trên Google Drive.');
  }
  const data = (await res.json()) as { folders?: DriveFolderSummary[] };
  return Array.isArray(data.folders) ? data.folders : [];
}

export async function listPublicDriveTree(
  folderIdOrUrl?: string
): Promise<PublicDriveTreeSnapshot> {
  const params = new URLSearchParams();
  if (folderIdOrUrl?.trim()) {
    params.set('folderId', folderIdOrUrl.trim());
  }
  const qs = params.toString();
  const res = await fetch(`/api/public-drive/tree${qs ? `?${qs}` : ''}`);
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Không thể đọc danh sách tài nguyên từ Google Drive.');
  }
  return (await res.json()) as PublicDriveTreeSnapshot;
}

export async function listMediaFilesInPublicDriveFolder(
  folderId: string,
  kind: 'intro' | 'outro' | 'music' | 'overlay' | 'lut' | 'all'
): Promise<DriveRemoteFileEntry[]> {
  const params = new URLSearchParams({
    folderId: extractDriveFolderIdFromInput(folderId) || folderId,
    kind,
  });
  const res = await fetch(`/api/public-drive/media-files?${params.toString()}`);
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Không thể đọc tệp trong thư mục Google Drive.');
  }
  const data = (await res.json()) as { files?: DriveRemoteFileEntry[] };
  return Array.isArray(data.files) ? data.files : [];
}

export function getPublicDriveFileStreamUrl(fileId: string): string {
  return `/api/public-drive/file/${encodeURIComponent(fileId)}`;
}

export async function downloadPublicDriveFileBlob(
  fileId: string,
  onByteProgress?: (loaded: number, total: number) => void,
  fallbackTotalBytes = 0
): Promise<Blob> {
  const res = await fetch(getPublicDriveFileStreamUrl(fileId));
  if (!res.ok) {
    throw await parseErrorResponse(res, 'Không thể tải tệp từ Google Drive.');
  }

  const headerLen = Number(res.headers.get('Content-Length') || 0);
  const totalBytes = headerLen > 0 ? headerLen : fallbackTotalBytes;
  const contentType = res.headers.get('Content-Type') || 'application/octet-stream';

  if (contentType.toLowerCase().includes('text/html') && totalBytes > 100_000) {
    throw new PublicDriveApiError(
      'Google Drive trả về trang web thay vì nội dung tệp. Hãy kiểm tra lại quyền chia sẻ công khai của tệp.',
      'UNEXPECTED_HTML',
      502
    );
  }

  if (onByteProgress && res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          onByteProgress(loaded, totalBytes > 0 ? Math.max(totalBytes, loaded) : loaded);
        }
      }
      const total = totalBytes > 0 ? totalBytes : loaded;
      onByteProgress(loaded, Math.max(1, total));
      return new Blob(chunks as BlobPart[], { type: contentType });
    } finally {
      reader.releaseLock();
    }
  }

  const blob = await res.blob();
  onByteProgress?.(blob.size, Math.max(1, totalBytes || blob.size));
  return blob;
}

function normalizeLabelForMatch(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .trim()
    .toLowerCase();
}

export function inferBrandFolderIconKey(name: string): BrandAssetFolderIconKey {
  const lower = normalizeLabelForMatch(name);
  if (lower.includes('logo')) return 'logo';
  if (lower.includes('intro')) return 'intro';
  if (lower.includes('outro')) return 'outro';
  if (lower.includes('music') || lower.includes('nhac') || lower.includes('bgm')) return 'music';
  if (lower.includes('sound') || lower.includes('sfx') || lower.includes('am thanh')) return 'sound';
  if (lower.includes('font') || lower.includes('chu') || lower.includes('phong')) return 'font';
  if (lower.includes('picture') || lower.includes('image') || lower.includes('photo') || lower.includes('anh')) {
    return 'picture';
  }
  if (
    lower.includes('graphic') ||
    lower.includes('overlay') ||
    lower.includes('vector') ||
    lower.includes('mov') ||
    lower.includes('hieu ung')
  ) {
    return 'graphic';
  }
  return 'folder';
}

function matchSystemFolderIdByName(name: string): string | '__lut__' | '__preset__' | null {
  const lower = normalizeLabelForMatch(name);
  if (!lower) return null;
  if (lower === 'lut' || lower === 'luts' || lower.includes('3d lut') || lower.includes('bang mau')) {
    return '__lut__';
  }
  if (
    lower === 'preset' ||
    lower === 'presets' ||
    lower === 'profile' ||
    lower === 'profiles' ||
    lower.includes('bo mau') ||
    lower.includes('mau dung')
  ) {
    return '__preset__';
  }
  if (lower === 'font' || lower === 'fonts' || lower.includes('font chu') || lower.includes('phong chu')) {
    return 'folder_font';
  }
  if (lower === 'sound' || lower === 'sounds' || lower.includes('sfx') || lower.includes('am thanh')) {
    return 'folder_sound';
  }
  if (lower === 'music' || lower.includes('nhac') || lower.includes('bgm')) {
    return 'folder_music';
  }
  if (lower === 'intro' || lower.includes('mo dau')) {
    return 'folder_intro';
  }
  if (lower === 'outro' || lower.includes('ket thuc')) {
    return 'folder_outro';
  }
  if (lower === 'logo' || lower === 'logos' || lower.includes('thuong hieu')) {
    return 'folder_logo';
  }
  if (
    lower === 'graphic' ||
    lower === 'graphics' ||
    lower.includes('overlay') ||
    lower.includes('mov') ||
    lower.includes('vector') ||
    lower.includes('khung')
  ) {
    return 'folder_graphic';
  }
  if (
    lower === 'picture' ||
    lower === 'pictures' ||
    lower.includes('image') ||
    lower.includes('photo') ||
    lower.includes('hinh') ||
    lower === 'anh'
  ) {
    return 'folder_picture';
  }
  return null;
}

export function isCubeLutDriveFile(f: DriveRemoteFileEntry): boolean {
  return f.name.toLowerCase().endsWith('.cube');
}

export function isBatchPresetDriveFile(f: DriveRemoteFileEntry): boolean {
  if (f.name === STUDIO_MANIFEST_FILENAME) return false;
  if (f.mimeType?.startsWith('application/vnd.google-apps.')) return false;
  const lower = f.name.toLowerCase();
  if (lower.endsWith('.rhythm-preset.json')) return true;
  if (!lower.endsWith('.json')) return false;
  const folderSegs = (f.folderPath || f.folderName || '')
    .split('/')
    .map((s) => matchSystemFolderIdByName(s));
  if (folderSegs.includes('__preset__')) return true;
  return (
    lower.includes('preset') ||
    lower.includes('rhythm') ||
    lower.includes('profile') ||
    lower.includes('bo_mau')
  );
}

export function isImportableDriveAssetFile(f: DriveRemoteFileEntry): boolean {
  if (f.name === STUDIO_MANIFEST_FILENAME) return false;
  if (f.mimeType?.startsWith('application/vnd.google-apps.')) return false;
  if (isCubeLutDriveFile(f)) return false;
  if (isBatchPresetDriveFile(f)) return false;

  const lower = f.name.toLowerCase();
  const mime = (f.mimeType || '').toLowerCase();
  if (lower.endsWith('.bin') && normalizeLabelForMatch(f.folderName || '') === 'luts') {
    return false;
  }

  return (
    mime.startsWith('image/') ||
    mime.startsWith('video/') ||
    mime.startsWith('audio/') ||
    mime.includes('font') ||
    /\.(png|jpe?g|webp|gif|svg|mp4|mov|webm|m4v|mkv|avi|mp3|wav|ogg|m4a|aac|flac|wma|ttf|otf|woff2?)$/i.test(
      lower
    )
  );
}

export function reconcilePublicFoldersWithLocal(
  localFolders: BrandAssetFolder[],
  remoteFolders: Array<DriveRemoteFolderEntry & { fileCount?: number }>
): BrandAssetFolder[] {
  const systemBase = DEFAULT_BRAND_ASSET_FOLDERS.map((f) => ({ ...f, driveFolderId: undefined }));
  const existingCustom = localFolders.filter(
    (f) => !DEFAULT_BRAND_ASSET_FOLDERS.some((sys) => sys.id === f.id) && !f.id.startsWith('fld_drv_')
  );
  const out: BrandAssetFolder[] = [...systemBase, ...existingCustom.map((f) => ({ ...f }))];
  const activeRemoteIds = new Set<string>();

  for (const rf of remoteFolders) {
    const sysMatch =
      matchSystemFolderIdByName(rf.name) ||
      (rf.path
        ? rf.path
            .split('/')
            .map((seg) => matchSystemFolderIdByName(seg))
            .find(Boolean) ?? null
        : null);

    if (sysMatch === '__lut__' || sysMatch === '__preset__') {
      continue;
    }

    activeRemoteIds.add(rf.id);

    if (sysMatch) {
      const target = out.find((f) => f.id === sysMatch);
      if (target && !target.driveFolderId) {
        target.driveFolderId = rf.id;
      }
      continue;
    }

    const customMatch =
      out.find((f) => f.driveFolderId === rf.id) ||
      out.find(
        (f) => normalizeLabelForMatch(f.name) === normalizeLabelForMatch(rf.name)
      );

    if (customMatch) {
      customMatch.driveFolderId = rf.id;
      if (!customMatch.isSystem && rf.name.trim()) {
        customMatch.name = rf.name.trim();
      }
    } else {
      out.push({
        id: `fld_drv_${rf.id}`,
        name: rf.name.trim() || 'Thư mục Drive',
        iconKey: inferBrandFolderIconKey(rf.name),
        isSystem: false,
        driveFolderId: rf.id,
        createdAt: rf.modifiedTime ? Date.parse(rf.modifiedTime) || Date.now() : Date.now(),
      });
    }
  }

  return out;
}

function resolveTargetFolderIdForPublicFile(
  f: DriveRemoteFileEntry,
  folders: BrandAssetFolder[],
  rootFolderId: string
): string {
  const lowerName = f.name.toLowerCase();
  const mime = (f.mimeType || '').toLowerCase();
  const isFont = /\.(ttf|otf|woff2?)$/i.test(lowerName) || mime.includes('font');

  if (f.folderId && f.folderId !== rootFolderId) {
    const pathSegments = (f.folderPath || f.folderName || '')
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    for (let i = pathSegments.length - 1; i >= 0; i--) {
      const sys = matchSystemFolderIdByName(pathSegments[i]);
      if (sys && sys !== '__lut__' && sys !== '__preset__') {
        return sys;
      }
    }

    const byDriveId = folders.find((fld) => fld.driveFolderId === f.folderId);
    if (byDriveId) return byDriveId.id;

    if (f.folderName) {
      const normalizedFolderName = normalizeLabelForMatch(f.folderName);
      const byName = folders.find(
        (fld) => normalizeLabelForMatch(fld.name) === normalizedFolderName
      );
      if (byName) return byName.id;
    }
  }

  if (isFont) return 'folder_font';
  if (mime.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac|wma)$/i.test(lowerName)) {
    return 'folder_music';
  }
  if (lowerName.endsWith('.mov')) {
    return 'folder_graphic';
  }
  if (mime.startsWith('video/') || /\.(mp4|webm|m4v|mkv|avi)$/i.test(lowerName)) {
    return 'folder_intro';
  }
  if (lowerName.endsWith('.svg') || mime.includes('svg')) {
    return 'folder_graphic';
  }
  return 'folder_picture';
}

function sanitizeImportedSvgMarkup(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(['"])[\s\S]*?\1/gi, '')
    .replace(/javascript:/gi, '');
}

async function convertDriveBlobToBrandAsset(
  fileEntry: DriveRemoteFileEntry,
  blob: Blob,
  targetFolderId: string,
  opts?: {
    idPrefix?: string;
    overrideCategory?: BrandAssetItem['category'];
    extraTags?: string[];
  }
): Promise<BrandAssetItem> {
  const lower = fileEntry.name.toLowerCase();
  const remoteTs = fileEntry.modifiedTime
    ? Date.parse(fileEntry.modifiedTime) || Date.now()
    : Date.now();
  const assetId = `${opts?.idPrefix || 'drv_asset_'}${fileEntry.id}`;
  const isFont =
    /\.(ttf|otf|woff2?)$/i.test(lower) || (fileEntry.mimeType || '').toLowerCase().includes('font');
  const isSvg = lower.endsWith('.svg') || (fileEntry.mimeType || '').toLowerCase().includes('svg');
  const extraTags = opts?.extraTags || [];

  if (isFont) {
    const family = deriveFontFamilyName(fileEntry.name);
    const format = detectFontFormat(fileEntry.name);
    const item: BrandAssetItem = {
      id: assetId,
      name: fileEntry.name,
      category: 'brand_font',
      folderId: targetFolderId || 'folder_font',
      mimeType: fileEntry.mimeType || 'font/ttf',
      mediaType: 'font',
      width: 0,
      height: 0,
      size: fileEntry.size || blob.size,
      blob,
      objectUrl: URL.createObjectURL(blob),
      fontFamily: family,
      fontFormat: format,
      tags: ['font', 'drive', format.toLowerCase(), family.toLowerCase(), ...extraTags],
      createdAt: remoteTs,
      updatedAt: remoteTs,
    };
    const loaded = await registerBrandFontAsset(item);
    if (!loaded) {
      URL.revokeObjectURL(item.objectUrl);
      throw new Error(`Không thể nạp font "${fileEntry.name}" từ Google Drive.`);
    }
    return item;
  }

  if (isSvg) {
    const cleanSvg = sanitizeImportedSvgMarkup(await blob.text());
    const svgBlob = new Blob([cleanSvg], { type: 'image/svg+xml' });
    const dims = await new Promise<{ width: number; height: number }>((resolve) => {
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ width: img.naturalWidth || 400, height: img.naturalHeight || 400 });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve({ width: 400, height: 400 });
      };
      img.src = url;
    });
    return {
      id: assetId,
      name: fileEntry.name,
      category:
        opts?.overrideCategory ??
        (targetFolderId === 'folder_logo' ? 'company_logo' : 'svg_vector'),
      folderId: targetFolderId,
      mimeType: 'image/svg+xml',
      mediaType: 'image',
      width: dims.width,
      height: dims.height,
      size: svgBlob.size,
      blob: svgBlob,
      objectUrl: URL.createObjectURL(svgBlob),
      svgSource: cleanSvg,
      tags: Array.from(new Set(['svg', 'vector', 'drive', ...extraTags])),
      createdAt: remoteTs,
      updatedAt: remoteTs,
    };
  }

  const fallbackMime = lower.endsWith('.mov')
    ? 'video/quicktime'
    : fileEntry.mimeType || blob.type || 'application/octet-stream';
  const fileObj = new File([blob], fileEntry.name, { type: fallbackMime });
  const media = await createMediaAssetFromFile(fileObj, true);
  const category = opts?.overrideCategory ?? defaultCategoryForBrandFolder(targetFolderId);
  return {
    id: assetId,
    name: fileEntry.name,
    category,
    folderId: targetFolderId,
    mimeType: media.mimeType,
    mediaType: media.type,
    width: media.width ?? 0,
    height: media.height ?? 0,
    duration: media.duration,
    size: fileEntry.size || media.size,
    blob: media.blob ?? blob,
    objectUrl: media.objectUrl,
    tags: Array.from(new Set([category, 'drive', ...extraTags])),
    createdAt: remoteTs,
    updatedAt: remoteTs,
  };
}

export async function importPublicDriveFileAsBrandAsset(
  fileEntry: DriveRemoteFileEntry,
  targetFolderId: string,
  onByteProgress?: (loaded: number, total: number) => void
): Promise<BrandAssetItem> {
  const blob = await downloadPublicDriveFileBlob(fileEntry.id, onByteProgress, fileEntry.size);
  const asset = await convertDriveBlobToBrandAsset(fileEntry, blob, targetFolderId);
  await saveBrandAssetToDb(asset, true);
  return asset;
}

export function syncPublicDriveToLocal(options?: {
  rootFolderInput?: string;
  forceFull?: boolean;
  silentIfUnconfigured?: boolean;
  onProgress?: (ev: DriveSyncProgressEvent) => void;
}): Promise<PublicDriveSyncResult> {
  return runSerialized(async () => {
    const savedRaw = await loadGoogleDriveConfigFromDb();
    const cfg: GoogleDriveSyncConfig = {
      ...DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
      ...(savedRaw ?? {}),
    };

    const [localAssets, localLuts, localPresets, localFolders] = await Promise.all([
      listBrandAssetsFromDb().catch(() => [] as BrandAssetItem[]),
      listCubeLutsFromDb().catch(() => [] as CubeLutAsset[]),
      listBatchPresetsFromDb().catch(() => [] as BatchPresetTemplate[]),
      loadBrandAssetFoldersFromDb().catch(() => DEFAULT_BRAND_ASSET_FOLDERS),
    ]);

    if (!options?.forceFull && options?.silentIfUnconfigured && !cfg.enabled) {
      return {
        status: 'disabled',
        folders: localFolders,
        remoteFolders: [],
        remoteFiles: [],
        addedCount: 0,
        updatedCount: 0,
        removedCount: 0,
        skippedCount: 0,
        errorCount: 0,
        brandAssets: localAssets,
        luts: localLuts,
        presets: localPresets,
        config: cfg,
        syncedAt: Date.now(),
        message: 'Tự động đồng bộ Google Drive đang tạm tắt.',
      };
    }

    const serverCfg = await fetchPublicDriveServerConfig();
    if (!serverCfg.hasApiKey) {
      const msg =
        'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng nên chưa thể đọc Google Drive.';
      if (options?.silentIfUnconfigured) {
        return {
          status: 'no_api_key',
          folders: localFolders,
          remoteFolders: [],
          remoteFiles: [],
          addedCount: 0,
          updatedCount: 0,
          removedCount: 0,
          skippedCount: 0,
          errorCount: 0,
          brandAssets: localAssets,
          luts: localLuts,
          presets: localPresets,
          config: cfg,
          syncedAt: Date.now(),
          message: msg,
        };
      }
      throw new PublicDriveApiError(msg, 'MISSING_API_KEY', 503);
    }

    const targetFolderInput =
      options?.rootFolderInput?.trim() ||
      cfg.rootFolderId?.trim() ||
      cfg.publicFolderInput?.trim() ||
      serverCfg.defaultFolderId ||
      '';

    if (!targetFolderInput) {
      const msg = 'Chưa có link thư mục Google Drive công khai để đồng bộ.';
      if (options?.silentIfUnconfigured) {
        return {
          status: 'no_folder',
          folders: localFolders,
          remoteFolders: [],
          remoteFiles: [],
          addedCount: 0,
          updatedCount: 0,
          removedCount: 0,
          skippedCount: 0,
          errorCount: 0,
          brandAssets: localAssets,
          luts: localLuts,
          presets: localPresets,
          config: cfg,
          syncedAt: Date.now(),
          message: msg,
        };
      }
      throw new PublicDriveApiError(msg, 'MISSING_FOLDER', 400);
    }

    options?.onProgress?.({
      phase: 'scanning',
      direction: 'download',
      current: 0,
      total: 1,
      percent: 8,
      message: 'Đang kiểm tra tài nguyên từ thư mục Google Drive...',
    });

    const tree = await listPublicDriveTree(targetFolderInput);
    const mergedFolders = reconcilePublicFoldersWithLocal(localFolders, tree.folders);
    const folderChanged =
      JSON.stringify(mergedFolders) !== JSON.stringify(localFolders);
    if (folderChanged) {
      await saveBrandAssetFoldersToDb(mergedFolders, true);
    }

    const existingAssetMap = new Map(localAssets.map((a) => [a.id, a]));
    const existingLutMap = new Map(localLuts.map((l) => [l.id, l]));
    const existingPresetMap = new Map(localPresets.map((p) => [p.id, p]));
    const prevSynced = cfg.syncedPublicFiles || {};

    const remoteCubeFiles = tree.files.filter((f) => isCubeLutDriveFile(f));
    const remotePresetFiles = tree.files.filter((f) => isBatchPresetDriveFile(f));
    const remoteAssetFiles = tree.files.filter((f) => isImportableDriveAssetFile(f));
    const activeRemoteIds = new Set<string>([
      ...remoteCubeFiles.map((f) => f.id),
      ...remotePresetFiles.map((f) => f.id),
      ...remoteAssetFiles.map((f) => f.id),
    ]);

    type PendingSyncTask =
      | {
          kind: 'lut';
          file: DriveRemoteFileEntry;
          localId: string;
          targetFolderId: string;
          isNew: boolean;
        }
      | {
          kind: 'preset';
          file: DriveRemoteFileEntry;
          localId: string;
          targetFolderId: string;
          isNew: boolean;
        }
      | {
          kind: 'asset';
          file: DriveRemoteFileEntry;
          localId: string;
          targetFolderId: string;
          isNew: boolean;
        };

    const tasks: PendingSyncTask[] = [];
    const nextSynced: Record<string, PublicDriveSyncedFileRecord> = {};
    let skippedCount = 0;
    let folderMovedCount = 0;

    for (const file of remoteCubeFiles) {
      const localId = `drv_lut_${file.id}`;
      const prevRec = prevSynced[file.id];
      const modStr = file.modifiedTime || '';
      const fileSize = Number(file.size || 0);
      const existsLocally = existingLutMap.has(localId);

      if (
        !options?.forceFull &&
        existsLocally &&
        prevRec &&
        prevRec.kind === 'lut' &&
        prevRec.modifiedTime === modStr &&
        prevRec.size === fileSize
      ) {
        skippedCount += 1;
        nextSynced[file.id] = prevRec;
      } else {
        tasks.push({
          kind: 'lut',
          file,
          localId,
          targetFolderId: 'folder_luts',
          isNew: !existsLocally,
        });
      }
    }

    for (const file of remotePresetFiles) {
      const localId = `drv_preset_${file.id}`;
      const prevRec = prevSynced[file.id];
      const modStr = file.modifiedTime || '';
      const fileSize = Number(file.size || 0);
      const existsLocally = existingPresetMap.has(localId);

      if (
        !options?.forceFull &&
        existsLocally &&
        prevRec &&
        prevRec.kind === 'preset' &&
        prevRec.modifiedTime === modStr &&
        prevRec.size === fileSize
      ) {
        skippedCount += 1;
        nextSynced[file.id] = prevRec;
      } else {
        tasks.push({
          kind: 'preset',
          file,
          localId,
          targetFolderId: 'folder_presets',
          isNew: !existsLocally,
        });
      }
    }

    for (const file of remoteAssetFiles) {
      const localId = `drv_asset_${file.id}`;
      const targetFolderId = resolveTargetFolderIdForPublicFile(
        file,
        mergedFolders,
        tree.rootFolder.id
      );
      const prevRec = prevSynced[file.id];
      const modStr = file.modifiedTime || '';
      const fileSize = Number(file.size || 0);
      const existingAsset = existingAssetMap.get(localId);

      if (
        !options?.forceFull &&
        existingAsset &&
        prevRec &&
        prevRec.kind === 'asset' &&
        prevRec.modifiedTime === modStr &&
        prevRec.size === fileSize
      ) {
        // If file was moved to a different folder on Google Drive, update folder metadata without re-downloading
        if (existingAsset.folderId !== targetFolderId) {
          const updatedAsset: BrandAssetItem = {
            ...existingAsset,
            folderId: targetFolderId,
            category:
              existingAsset.mediaType === 'font'
                ? 'brand_font'
                : defaultCategoryForBrandFolder(targetFolderId),
          };
          await saveBrandAssetToDb(updatedAsset, true, true);
          folderMovedCount += 1;
        } else {
          skippedCount += 1;
        }
        nextSynced[file.id] = {
          modifiedTime: modStr,
          size: fileSize,
          folderId: targetFolderId,
          localId,
          kind: 'asset',
        };
      } else {
        tasks.push({
          kind: 'asset',
          file,
          localId,
          targetFolderId,
          isNew: !existingAsset,
        });
      }
    }

    // Remove Drive-synced local entries that were deleted from the public Google Drive folder
    let removedCount = 0;
    let assetsChanged = folderChanged || folderMovedCount > 0;
    let lutsChanged = false;
    let presetsChanged = false;

    for (const asset of localAssets) {
      if (!asset.id.startsWith('drv_asset_')) continue;
      const remoteId = asset.id.slice('drv_asset_'.length);
      if (!activeRemoteIds.has(remoteId)) {
        await deleteBrandAssetFromDb(asset.id, true);
        removedCount += 1;
        assetsChanged = true;
      }
    }
    for (const lut of localLuts) {
      if (!lut.id.startsWith('drv_lut_')) continue;
      const remoteId = lut.id.slice('drv_lut_'.length);
      if (!activeRemoteIds.has(remoteId)) {
        await deleteCubeLutFromDb(lut.id, true);
        removedCount += 1;
        lutsChanged = true;
      }
    }
    for (const preset of localPresets) {
      if (!preset.id.startsWith('drv_preset_')) continue;
      const remoteId = preset.id.slice('drv_preset_'.length);
      if (!activeRemoteIds.has(remoteId)) {
        await deleteBatchPresetFromDb(preset.id, true);
        removedCount += 1;
        presetsChanged = true;
      }
    }

    let addedCount = 0;
    let updatedCount = folderMovedCount;
    let errorCount = 0;
    const totalTasks = tasks.length;

    for (let i = 0; i < tasks.length; i++) {
      const task = tasks[i];
      const basePercent = Math.round(15 + (i / Math.max(1, totalTasks)) * 80);
      options?.onProgress?.({
        phase: 'downloading',
        direction: 'download',
        current: i + 1,
        total: totalTasks,
        percent: basePercent,
        filePercent: 0,
        fileSize: task.file.size,
        currentItemId: task.file.id,
        currentItemName: task.file.name,
        itemStatus: 'downloading',
        message: `Đang tải từ Google Drive (${i + 1}/${totalTasks}): ${task.file.name}`,
      });

      try {
        const blob = await downloadPublicDriveFileBlob(
          task.file.id,
          (loaded, total) => {
            const fp = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 50;
            const overall = Math.round(
              15 + ((i + fp / 100) / Math.max(1, totalTasks)) * 80
            );
            options?.onProgress?.({
              phase: 'downloading',
              direction: 'download',
              current: i + 1,
              total: totalTasks,
              percent: Math.min(98, overall),
              filePercent: fp,
              fileSize: task.file.size || total,
              currentItemId: task.file.id,
              currentItemName: task.file.name,
              itemStatus: 'downloading',
              message: `Đang tải (${i + 1}/${totalTasks}): ${task.file.name} (${fp}%)`,
            });
          },
          task.file.size
        );

        if (task.kind === 'lut') {
          const text = await blob.text();
          const parsed = parseCubeLutText(text, task.file.name, blob.size || task.file.size);
          const lutItem: CubeLutAsset = {
            ...parsed,
            id: task.localId,
            createdAt: task.file.modifiedTime
              ? Date.parse(task.file.modifiedTime) || Date.now()
              : Date.now(),
          };
          await saveCubeLutToDb(lutItem, true);
          lutsChanged = true;
        } else if (task.kind === 'preset') {
          const text = await blob.text();
          const parsed = parseBatchPresetJsonText(text, {
            fallbackName: task.file.name,
            fixedId: task.localId,
            source: 'drive',
            driveFileId: task.file.id,
            driveModifiedTime: task.file.modifiedTime,
          });
          if (!parsed.valid) {
            throw new Error(parsed.error);
          }
          await saveBatchPresetToDb(parsed.preset, true);
          presetsChanged = true;
        } else {
          const item = await convertDriveBlobToBrandAsset(
            task.file,
            blob,
            task.targetFolderId
          );
          await saveBrandAssetToDb(item, true, true);
          assetsChanged = true;
        }

        if (task.isNew) addedCount += 1;
        else updatedCount += 1;

        nextSynced[task.file.id] = {
          modifiedTime: task.file.modifiedTime || '',
          size: Number(task.file.size || 0),
          folderId: task.targetFolderId,
          localId: task.localId,
          kind: task.kind,
        };
      } catch {
        errorCount += 1;
        // Preserve previous sync metadata if update failed
        if (prevSynced[task.file.id]) {
          nextSynced[task.file.id] = prevSynced[task.file.id];
        }
      }
    }

    const [finalAssets, finalLuts, finalPresets] = await Promise.all([
      assetsChanged ? listBrandAssetsFromDb().catch(() => localAssets) : Promise.resolve(localAssets),
      lutsChanged ? listCubeLutsFromDb().catch(() => localLuts) : Promise.resolve(localLuts),
      presetsChanged
        ? listBatchPresetsFromDb().catch(() => localPresets)
        : Promise.resolve(localPresets),
    ]);

    if (assetsChanged) {
      await registerBrandFontAssetsBatch(finalAssets).catch(() => {});
      notifyBrandAssetsChange();
    }
    if (lutsChanged) {
      notifyCubeLutsChange();
    }
    if (presetsChanged) {
      notifyBatchPresetsChange();
    }

    const syncedAt = Date.now();
    const totalAssetBytes = finalAssets.reduce((sum, a) => sum + (a.size || 0), 0);
    const totalRemoteSupported =
      remoteCubeFiles.length + remotePresetFiles.length + remoteAssetFiles.length;
    const summary =
      addedCount === 0 && updatedCount === 0 && removedCount === 0
        ? `Đã kiểm tra thư mục "${tree.rootFolder.name}": toàn bộ ${totalRemoteSupported} tài nguyên đã mới nhất.`
        : `Đã đồng bộ "${tree.rootFolder.name}": +${addedCount} mới, ${updatedCount} cập nhật, -${removedCount} đã gỡ.`;

    const nextConfig: GoogleDriveSyncConfig = {
      ...cfg,
      enabled: true,
      rootFolderId: tree.rootFolder.id,
      rootFolderName: tree.rootFolder.name || cfg.rootFolderName,
      publicFolderInput: options?.rootFolderInput?.trim() || cfg.publicFolderInput || tree.rootFolder.id,
      lastSyncedAt: syncedAt,
      lastSyncDirection: 'pull',
      lastSyncSummary: summary,
      lastSyncedStats: {
        brandAssetsCount: finalAssets.length,
        templatesCount: 0,
        lutsCount: finalLuts.length,
        presetsCount: finalPresets.length,
        totalBytes: totalAssetBytes,
      },
      syncedPublicFiles: nextSynced,
    };

    await saveGoogleDriveConfigToDb(nextConfig);

    options?.onProgress?.({
      phase: 'done',
      direction: 'download',
      current: totalTasks,
      total: Math.max(1, totalTasks),
      percent: 100,
      message: summary,
    });

    return {
      status: 'synced',
      rootFolder: tree.rootFolder,
      folders: mergedFolders,
      remoteFolders: tree.folders,
      remoteFiles: tree.files,
      addedCount,
      updatedCount,
      removedCount,
      skippedCount,
      errorCount,
      brandAssets: finalAssets,
      luts: finalLuts,
      presets: finalPresets,
      config: nextConfig,
      syncedAt,
      message: summary,
    };
  });
}

function isVideoOverlayDriveFile(f: DriveRemoteFileEntry): boolean {
  if (f.name === STUDIO_MANIFEST_FILENAME) return false;
  if (f.mimeType?.startsWith('application/vnd.google-apps.')) return false;
  const lower = f.name.toLowerCase();
  const mime = (f.mimeType || '').toLowerCase();
  return mime.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(lower);
}

function isImageOverlayDriveFile(f: DriveRemoteFileEntry): boolean {
  if (f.name === STUDIO_MANIFEST_FILENAME) return false;
  if (f.mimeType?.startsWith('application/vnd.google-apps.')) return false;
  const lower = f.name.toLowerCase();
  const mime = (f.mimeType || '').toLowerCase();
  return mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/i.test(lower);
}

export function syncDedicatedOverlayFoldersFromDrive(options?: {
  kind?: 'video' | 'image' | 'all';
  videoFolderInput?: string;
  imageFolderInput?: string;
  forceFull?: boolean;
  silentIfUnconfigured?: boolean;
  onProgress?: (ev: DriveSyncProgressEvent) => void;
}): Promise<PublicDriveSyncResult> {
  return runSerialized(async () => {
    const savedRaw = await loadGoogleDriveConfigFromDb();
    const cfg: GoogleDriveSyncConfig = {
      ...DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
      ...(savedRaw ?? {}),
    };

    const [localAssets, localLuts, localPresets, localFolders] = await Promise.all([
      listBrandAssetsFromDb().catch(() => [] as BrandAssetItem[]),
      listCubeLutsFromDb().catch(() => [] as CubeLutAsset[]),
      listBatchPresetsFromDb().catch(() => [] as BatchPresetTemplate[]),
      loadBrandAssetFoldersFromDb().catch(() => DEFAULT_BRAND_ASSET_FOLDERS),
    ]);

    const serverCfg = await fetchPublicDriveServerConfig();
    if (!serverCfg.hasApiKey) {
      const msg =
        'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng nên chưa thể đồng bộ thư mục Overlay.';
      if (options?.silentIfUnconfigured) {
        return {
          status: 'no_api_key',
          folders: localFolders,
          remoteFolders: [],
          remoteFiles: [],
          addedCount: 0,
          updatedCount: 0,
          removedCount: 0,
          skippedCount: 0,
          errorCount: 0,
          brandAssets: localAssets,
          luts: localLuts,
          presets: localPresets,
          config: cfg,
          syncedAt: Date.now(),
          message: msg,
        };
      }
      throw new PublicDriveApiError(msg, 'MISSING_API_KEY', 503);
    }

    const syncKind = options?.kind ?? 'all';
    const autoSyncEnabled =
      cfg.autoSyncOverlayFolders !== false && serverCfg.autoSyncOverlayFolders !== false;
    if (!options?.forceFull && options?.silentIfUnconfigured && !autoSyncEnabled) {
      return {
        status: 'disabled',
        folders: localFolders,
        remoteFolders: [],
        remoteFiles: [],
        addedCount: 0,
        updatedCount: 0,
        removedCount: 0,
        skippedCount: 0,
        errorCount: 0,
        brandAssets: localAssets,
        luts: localLuts,
        presets: localPresets,
        config: cfg,
        syncedAt: Date.now(),
        message: 'Tự động đồng bộ thư mục Video/Image Overlay đang tạm tắt.',
      };
    }

    const resolvedVideoInput =
      options?.videoFolderInput !== undefined
        ? options.videoFolderInput.trim()
        : cfg.videoOverlayFolderId?.trim() ||
          cfg.videoOverlayFolderInput?.trim() ||
          serverCfg.videoOverlayFolderId ||
          '';

    const resolvedImageInput =
      options?.imageFolderInput !== undefined
        ? options.imageFolderInput.trim()
        : cfg.imageOverlayFolderId?.trim() ||
          cfg.imageOverlayFolderInput?.trim() ||
          serverCfg.imageOverlayFolderId ||
          '';

    const wantVideo = (syncKind === 'video' || syncKind === 'all') && Boolean(resolvedVideoInput);
    const wantImage = (syncKind === 'image' || syncKind === 'all') && Boolean(resolvedImageInput);

    if (!wantVideo && !wantImage) {
      const msg = 'Chưa có thư mục Video Overlay hoặc Image Overlay Google Drive để đồng bộ.';
      if (options?.silentIfUnconfigured) {
        return {
          status: 'no_folder',
          folders: localFolders,
          remoteFolders: [],
          remoteFiles: [],
          addedCount: 0,
          updatedCount: 0,
          removedCount: 0,
          skippedCount: 0,
          errorCount: 0,
          brandAssets: localAssets,
          luts: localLuts,
          presets: localPresets,
          config: cfg,
          syncedAt: Date.now(),
          message: msg,
        };
      }
      throw new PublicDriveApiError(msg, 'MISSING_FOLDER', 400);
    }

    const existingAssetMap = new Map(localAssets.map((a) => [a.id, a]));
    const prevSyncedOverlay = { ...(cfg.syncedOverlayFiles || {}) };
    const nextSyncedOverlay: Record<string, PublicDriveSyncedFileRecord> = {
      ...prevSyncedOverlay,
    };

    let addedCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    let skippedCount = 0;
    let errorCount = 0;
    let assetsChanged = false;

    const nextConfig: GoogleDriveSyncConfig = {
      ...cfg,
      autoSyncOverlayFolders: cfg.autoSyncOverlayFolders ?? true,
    };

    const runFolderKind = async (
      kind: 'video' | 'image',
      folderInput: string
    ) => {
      const idPrefix = kind === 'video' ? 'drv_vidov_' : 'drv_imgov_';
      const syncMapPrefix = kind === 'video' ? 'vid:' : 'img:';
      const label = kind === 'video' ? 'Video Overlay' : 'Image Overlay';

      options?.onProgress?.({
        phase: 'scanning',
        direction: 'download',
        current: 0,
        total: 1,
        percent: 10,
        message: `Đang quét thư mục ${label} trên Google Drive...`,
      });

      const tree = await listPublicDriveTree(folderInput);
      const matchedFiles = tree.files.filter((f) =>
        kind === 'video' ? isVideoOverlayDriveFile(f) : isImageOverlayDriveFile(f)
      );
      const activeIds = new Set(matchedFiles.map((f) => f.id));

      // Remove stale local files belonging ONLY to this overlay folder prefix
      for (const asset of localAssets) {
        if (!asset.id.startsWith(idPrefix)) continue;
        const remoteId = asset.id.slice(idPrefix.length);
        if (!activeIds.has(remoteId)) {
          await deleteBrandAssetFromDb(asset.id, true);
          delete nextSyncedOverlay[`${syncMapPrefix}${remoteId}`];
          removedCount += 1;
          assetsChanged = true;
        }
      }

      const pending: Array<{ file: DriveRemoteFileEntry; localId: string; isNew: boolean }> = [];
      for (const file of matchedFiles) {
        const localId = `${idPrefix}${file.id}`;
        const syncKey = `${syncMapPrefix}${file.id}`;
        const prevRec = prevSyncedOverlay[syncKey];
        const modStr = file.modifiedTime || '';
        const fileSize = Number(file.size || 0);
        const existsLocally = existingAssetMap.has(localId);

        if (
          !options?.forceFull &&
          existsLocally &&
          prevRec &&
          prevRec.modifiedTime === modStr &&
          prevRec.size === fileSize
        ) {
          skippedCount += 1;
          nextSyncedOverlay[syncKey] = prevRec;
        } else {
          pending.push({ file, localId, isNew: !existsLocally });
        }
      }

      let kindAdded = 0;
      let kindUpdated = 0;

      for (let i = 0; i < pending.length; i++) {
        const task = pending[i];
        const basePct = Math.round(15 + (i / Math.max(1, pending.length)) * 80);
        options?.onProgress?.({
          phase: 'downloading',
          direction: 'download',
          current: i + 1,
          total: pending.length,
          percent: basePct,
          currentItemId: task.file.id,
          currentItemName: task.file.name,
          itemStatus: 'downloading',
          message: `Đang tải ${label} (${i + 1}/${pending.length}): ${task.file.name}`,
        });

        try {
          const blob = await downloadPublicDriveFileBlob(
            task.file.id,
            (loaded, total) => {
              const fp = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 50;
              options?.onProgress?.({
                phase: 'downloading',
                direction: 'download',
                current: i + 1,
                total: pending.length,
                percent: Math.min(98, Math.round(15 + ((i + fp / 100) / Math.max(1, pending.length)) * 80)),
                filePercent: fp,
                fileSize: task.file.size || total,
                currentItemId: task.file.id,
                currentItemName: task.file.name,
                itemStatus: 'downloading',
                message: `Đang tải ${label} (${i + 1}/${pending.length}): ${task.file.name} (${fp}%)`,
              });
            },
            task.file.size
          );

          const lower = task.file.name.toLowerCase();
          const extraTags =
            kind === 'video'
              ? ['overlay', 'video_overlay', ...(lower.endsWith('.mov') ? ['mov_overlay'] : [])]
              : ['overlay', 'image_overlay'];

          const item = await convertDriveBlobToBrandAsset(task.file, blob, 'folder_graphic', {
            idPrefix,
            overrideCategory: 'overlay_frame',
            extraTags,
          });
          await saveBrandAssetToDb(item, true, true);
          assetsChanged = true;

          if (task.isNew) {
            addedCount += 1;
            kindAdded += 1;
          } else {
            updatedCount += 1;
            kindUpdated += 1;
          }

          nextSyncedOverlay[`${syncMapPrefix}${task.file.id}`] = {
            modifiedTime: task.file.modifiedTime || '',
            size: Number(task.file.size || 0),
            folderId: 'folder_graphic',
            localId: task.localId,
            kind: 'asset',
          };
        } catch {
          errorCount += 1;
        }
      }

      const now = Date.now();
      const kindSummary =
        kindAdded === 0 && kindUpdated === 0 && removedCount === 0
          ? `${tree.rootFolder.name}: đã mới nhất (${matchedFiles.length} tệp).`
          : `${tree.rootFolder.name}: +${kindAdded} mới, ${kindUpdated} cập nhật (${matchedFiles.length} tệp).`;

      if (kind === 'video') {
        nextConfig.videoOverlayFolderId = tree.rootFolder.id;
        nextConfig.videoOverlayFolderName = tree.rootFolder.name || cfg.videoOverlayFolderName;
        nextConfig.videoOverlayFolderInput =
          options?.videoFolderInput?.trim() || cfg.videoOverlayFolderInput || tree.rootFolder.id;
        nextConfig.videoOverlayLastSyncedAt = now;
        nextConfig.videoOverlayLastSummary = kindSummary;
      } else {
        nextConfig.imageOverlayFolderId = tree.rootFolder.id;
        nextConfig.imageOverlayFolderName = tree.rootFolder.name || cfg.imageOverlayFolderName;
        nextConfig.imageOverlayFolderInput =
          options?.imageFolderInput?.trim() || cfg.imageOverlayFolderInput || tree.rootFolder.id;
        nextConfig.imageOverlayLastSyncedAt = now;
        nextConfig.imageOverlayLastSummary = kindSummary;
      }
    };

    if (wantVideo) {
      await runFolderKind('video', resolvedVideoInput);
    }
    if (wantImage) {
      await runFolderKind('image', resolvedImageInput);
    }

    const finalAssets = assetsChanged
      ? await listBrandAssetsFromDb().catch(() => localAssets)
      : localAssets;

    if (assetsChanged) {
      notifyBrandAssetsChange();
    }

    nextConfig.syncedOverlayFiles = nextSyncedOverlay;
    await saveGoogleDriveConfigToDb(nextConfig);

    const syncedAt = Date.now();
    const parts: string[] = [];
    if (wantVideo && nextConfig.videoOverlayLastSummary) parts.push(`Video Overlay — ${nextConfig.videoOverlayLastSummary}`);
    if (wantImage && nextConfig.imageOverlayLastSummary) parts.push(`Image Overlay — ${nextConfig.imageOverlayLastSummary}`);
    const summary = parts.join(' | ') || 'Đã kiểm tra thư mục Overlay trên Google Drive.';

    options?.onProgress?.({
      phase: 'done',
      direction: 'download',
      current: 1,
      total: 1,
      percent: 100,
      message: summary,
    });

    return {
      status: 'synced',
      folders: localFolders,
      remoteFolders: [],
      remoteFiles: [],
      addedCount,
      updatedCount,
      removedCount,
      skippedCount,
      errorCount,
      brandAssets: finalAssets,
      luts: localLuts,
      presets: localPresets,
      config: nextConfig,
      syncedAt,
      message: summary,
    };
  });
}
