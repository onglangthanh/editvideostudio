import type {
  DriveCategoryConnection,
  DriveCategoryScanStats,
  KnowledgeCategoryId,
  KnowledgeChunkRecord,
  KnowledgeFileRecord,
} from '../src/content-rd/types.ts';
import {
  appendAuditLog,
  batchUpdateCategoryChunks,
  loadContentRdState,
  saveContentRdState,
} from './contentStore.ts';
import {
  MAX_DOCUMENT_BYTES,
  detectDocumentFormat,
  extractDocumentFromBuffer,
  inspectPdfBufferForClassification,
} from './documentExtractor.ts';
import { getEffectiveDriveApiKey } from './driveKeyStore.ts';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const FETCH_TIMEOUT_MS = 35_000;
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
const MAX_FOLDER_DEPTH = 10;
const FOLDER_SCAN_CONCURRENCY = 4;
const INSPECT_CONCURRENCY = 3;
const FILE_PROCESS_CONCURRENCY = 3;
const CHECKPOINT_EVERY_FILES = 10;

interface DriveApiFile {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
  trashed?: boolean;
  md5Checksum?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

interface CollectedDriveFile extends DriveApiFile {
  folderPath: string;
}

export interface CategorySyncProgress {
  active: boolean;
  phase: 'scanning' | 'syncing' | 'saving' | 'done' | 'error';
  current: number;
  total: number;
  currentFileName?: string;
  message: string;
  startedAt: number;
}

const syncProgressMap = new Map<KnowledgeCategoryId, CategorySyncProgress>();
const pauseRequestedSet = new Set<KnowledgeCategoryId>();

export function getCategorySyncProgress(
  categoryId: KnowledgeCategoryId
): CategorySyncProgress | null {
  return syncProgressMap.get(categoryId) || null;
}

export function requestPauseCategoryTask(categoryId: KnowledgeCategoryId): void {
  pauseRequestedSet.add(categoryId);
  const prev = syncProgressMap.get(categoryId);
  if (prev && prev.active) {
    syncProgressMap.set(categoryId, {
      ...prev,
      message: 'Đang tạm dừng sau khi hoàn tất tệp hiện tại và lưu tiến độ...',
    });
  }
}

function updateSyncProgress(
  categoryId: KnowledgeCategoryId,
  patch: Partial<CategorySyncProgress> & Pick<CategorySyncProgress, 'phase' | 'message'>
): void {
  const prev = syncProgressMap.get(categoryId);
  syncProgressMap.set(categoryId, {
    active: patch.phase !== 'done' && patch.phase !== 'error',
    current: patch.current ?? prev?.current ?? 0,
    total: patch.total ?? prev?.total ?? 0,
    currentFileName: patch.currentFileName ?? prev?.currentFileName,
    startedAt: prev?.startedAt ?? Date.now(),
    ...patch,
  });
}

export function extractDriveFolderId(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{8,})/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{8,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{8,}$/.test(trimmed)) return trimmed;
  return '';
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getDriveApiKey(): string {
  return getEffectiveDriveApiKey();
}

async function fetchWithRetry(url: string, retries = 2): Promise<globalThis.Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (res.status === 429 || (res.status >= 500 && res.status <= 599)) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          continue;
        }
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Lỗi kết nối tới Google Drive API.');
}

async function fetchDriveFolderMetadata(
  apiKey: string,
  folderId: string
): Promise<DriveApiFile> {
  const metaUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(
    folderId
  )}?fields=id,name,mimeType,trashed,webViewLink,shortcutDetails(targetId,targetMimeType)&supportsAllDrives=true&key=${encodeURIComponent(
    apiKey
  )}`;
  const res = await fetchWithRetry(metaUrl);
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    if (res.status === 403 || res.status === 404) {
      throw new Error(
        'Không thể truy cập thư mục Google Drive này. Hãy chắc chắn thư mục đã bật "Bất kỳ ai có đường liên kết → Người xem" và kiểm tra GOOGLE_DRIVE_API_KEY.'
      );
    }
    throw new Error(`Lỗi Google Drive (${res.status}): ${txt.slice(0, 220)}`);
  }

  let meta = (await res.json()) as DriveApiFile;
  if (meta.trashed) {
    throw new Error(`Thư mục "${meta.name}" đang nằm trong Thùng rác.`);
  }

  if (meta.mimeType === SHORTCUT_MIME && meta.shortcutDetails?.targetId) {
    if (meta.shortcutDetails.targetMimeType !== FOLDER_MIME) {
      throw new Error(`"${meta.name}" là lối tắt tới tệp tin, không phải thư mục.`);
    }
    const targetUrl = `${DRIVE_API_BASE}/files/${encodeURIComponent(
      meta.shortcutDetails.targetId
    )}?fields=id,name,mimeType,trashed,webViewLink&supportsAllDrives=true&key=${encodeURIComponent(
      apiKey
    )}`;
    const targetRes = await fetchWithRetry(targetUrl);
    if (!targetRes.ok) {
      throw new Error('Không truy cập được thư mục đích của lối tắt Google Drive.');
    }
    meta = (await targetRes.json()) as DriveApiFile;
    if (meta.trashed) {
      throw new Error(`Thư mục "${meta.name}" đang nằm trong Thùng rác.`);
    }
  }

  if (meta.mimeType !== FOLDER_MIME) {
    throw new Error(`"${meta.name}" là tệp tin, không phải thư mục Google Drive.`);
  }

  return meta;
}

async function listFolderTreeDocuments(
  apiKey: string,
  rootFolderId: string,
  onScanUpdate?: (foldersScanned: number, filesFound: number, currentFolder: string) => void
): Promise<{ rootName: string; rootUrl: string; files: CollectedDriveFile[] }> {
  const rootMeta = await fetchDriveFolderMetadata(apiKey, rootFolderId);

  const visitedFolders = new Set<string>([rootMeta.id]);
  const seenFileIds = new Set<string>();
  const collected: CollectedDriveFile[] = [];

  interface FolderQueueItem {
    id: string;
    path: string;
    depth: number;
  }

  const queue: FolderQueueItem[] = [{ id: rootMeta.id, path: '', depth: 0 }];
  let foldersScanned = 0;

  const scanOneFolder = async (item: FolderQueueItem): Promise<FolderQueueItem[]> => {
    const subItems: FolderQueueItem[] = [];
    let pageToken: string | undefined;

    do {
      const q = encodeURIComponent(`'${escapeDriveQuery(item.id)}' in parents and trashed=false`);
      const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
      const url = `${DRIVE_API_BASE}/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,parents,md5Checksum,shortcutDetails(targetId,targetMimeType))&pageSize=500&includeItemsFromAllDrives=true&supportsAllDrives=true${pageParam}&key=${encodeURIComponent(
        apiKey
      )}`;
      const res = await fetchWithRetry(url);
      if (!res.ok) {
        throw new Error(`Không thể liệt kê tệp trong thư mục Drive (HTTP ${res.status}).`);
      }
      const data = (await res.json()) as { nextPageToken?: string; files?: DriveApiFile[] };
      for (const f of data.files || []) {
        const isDirectFolder = f.mimeType === FOLDER_MIME;
        const isFolderShortcut =
          f.mimeType === SHORTCUT_MIME &&
          Boolean(f.shortcutDetails?.targetId) &&
          f.shortcutDetails?.targetMimeType === FOLDER_MIME;

        if (isDirectFolder || isFolderShortcut) {
          const targetFolderId = isFolderShortcut ? f.shortcutDetails!.targetId! : f.id;
          if (item.depth < MAX_FOLDER_DEPTH && !visitedFolders.has(targetFolderId)) {
            visitedFolders.add(targetFolderId);
            const subPath = item.path ? `${item.path}/${f.name}` : f.name;
            subItems.push({ id: targetFolderId, path: subPath, depth: item.depth + 1 });
          }
          continue;
        }

        // Resolve file shortcut if pointing to a document
        const resolvedId =
          f.mimeType === SHORTCUT_MIME && f.shortcutDetails?.targetId
            ? f.shortcutDetails.targetId
            : f.id;
        const resolvedMime =
          f.mimeType === SHORTCUT_MIME && f.shortcutDetails?.targetMimeType
            ? f.shortcutDetails.targetMimeType
            : f.mimeType;

        if (!seenFileIds.has(resolvedId)) {
          seenFileIds.add(resolvedId);
          collected.push({
            ...f,
            id: resolvedId,
            mimeType: resolvedMime,
            folderPath: item.path,
          });
        }
      }
      pageToken = data.nextPageToken;
    } while (pageToken);

    foldersScanned += 1;
    onScanUpdate?.(foldersScanned, collected.length, item.path || rootMeta.name || 'Thư mục gốc');
    return subItems;
  };

  while (queue.length > 0) {
    const batch = queue.splice(0, FOLDER_SCAN_CONCURRENCY);
    const results = await Promise.all(batch.map((item) => scanOneFolder(item)));
    for (const children of results) {
      for (const child of children) {
        queue.push(child);
      }
    }
  }

  return {
    rootName: rootMeta.name || 'Google Drive',
    rootUrl:
      rootMeta.webViewLink || `https://drive.google.com/drive/folders/${rootMeta.id}`,
    files: collected,
  };
}

async function downloadDriveDocumentBuffer(
  apiKey: string,
  file: DriveApiFile
): Promise<{ buffer: Buffer; forcedFormat?: 'txt' }> {
  const isGoogleDoc = file.mimeType === 'application/vnd.google-apps.document';
  const url = isGoogleDoc
    ? `${DRIVE_API_BASE}/files/${encodeURIComponent(
        file.id
      )}/export?mimeType=text/plain&supportsAllDrives=true&key=${encodeURIComponent(apiKey)}`
    : `${DRIVE_API_BASE}/files/${encodeURIComponent(
        file.id
      )}?alt=media&acknowledgeAbuse=true&supportsAllDrives=true&key=${encodeURIComponent(
        apiKey
      )}`;

  const res = await fetchWithRetry(url);
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Không tải được tệp "${file.name}" (HTTP ${res.status}): ${txt.slice(0, 140)}`);
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  const maxMb = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));
  if (contentLength > MAX_DOCUMENT_BYTES) {
    throw new Error(
      `Tệp "${file.name}" (${Math.round(contentLength / (1024 * 1024))}MB) vượt quá giới hạn ${maxMb}MB.`
    );
  }

  const ab = await res.arrayBuffer();
  if (ab.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error(`Tệp "${file.name}" vượt quá giới hạn ${maxMb}MB.`);
  }

  return {
    buffer: Buffer.from(ab),
    forcedFormat: isGoogleDoc ? 'txt' : undefined,
  };
}

export async function downloadDriveFileBufferById(params: {
  driveFileId: string;
  name: string;
  mimeType: string;
}): Promise<{ buffer: Buffer; forcedFormat?: 'txt' }> {
  const apiKey = getDriveApiKey();
  if (!apiKey) {
    throw new Error(
      'Chưa cấu hình GOOGLE_DRIVE_API_KEY để tải tệp PDF scan từ Google Drive.'
    );
  }
  return downloadDriveDocumentBuffer(apiKey, {
    id: params.driveFileId,
    name: params.name,
    mimeType: params.mimeType,
  });
}

function normalizeNameForDup(name: string): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function detectDuplicatesInRemoteList(
  remoteFiles: CollectedDriveFile[],
  existingByDriveId: Map<string, KnowledgeFileRecord>
): Map<string, { canonicalDriveId: string; canonicalName: string }> {
  // Sort canonical priority: already processed locally first, then shallowest folder path
  const ordered = [...remoteFiles].sort((a, b) => {
    const aProcessed = existingByDriveId.get(a.id)?.processingStatus === 'processed' ? 0 : 1;
    const bProcessed = existingByDriveId.get(b.id)?.processingStatus === 'processed' ? 0 : 1;
    if (aProcessed !== bProcessed) return aProcessed - bProcessed;
    const aDepth = a.folderPath ? a.folderPath.split('/').length : 0;
    const bDepth = b.folderPath ? b.folderPath.split('/').length : 0;
    return aDepth - bDepth;
  });

  const seenByMd5 = new Map<string, CollectedDriveFile>();
  const seenByNameSize = new Map<string, CollectedDriveFile>();
  const duplicates = new Map<string, { canonicalDriveId: string; canonicalName: string }>();

  for (const f of ordered) {
    const sizeNum = Number(f.size || 0);
    if (f.md5Checksum) {
      const canonical = seenByMd5.get(f.md5Checksum);
      if (canonical && canonical.id !== f.id) {
        duplicates.set(f.id, { canonicalDriveId: canonical.id, canonicalName: canonical.name });
        continue;
      }
      seenByMd5.set(f.md5Checksum, f);
    }
    if (sizeNum > 0) {
      const sig = `${normalizeNameForDup(f.name)}::${sizeNum}`;
      const canonical = seenByNameSize.get(sig);
      if (canonical && canonical.id !== f.id) {
        duplicates.set(f.id, { canonicalDriveId: canonical.id, canonicalName: canonical.name });
        continue;
      }
      seenByNameSize.set(sig, f);
    }
  }

  return duplicates;
}

function buildCategoryScanStats(
  categoryFiles: KnowledgeFileRecord[],
  diffCounts: {
    totalRemote: number;
    newCount: number;
    modifiedCount: number;
    unchangedCount: number;
    removedCount: number;
  }
): DriveCategoryScanStats {
  const active = categoryFiles.filter((f) => !f.isRemovedFromDrive);
  let textPdfCount = 0;
  let scannedPdfCount = 0;
  let corruptedCount = 0;
  let duplicateCount = 0;
  let otherSupportedCount = 0;
  let unsupportedCount = 0;
  let needReprocessCount = 0;

  for (const f of active) {
    if (f.pdfKind === 'duplicate_pdf') {
      duplicateCount += 1;
    } else if (f.pdfKind === 'text_pdf') {
      textPdfCount += 1;
    } else if (f.pdfKind === 'scanned_pdf') {
      scannedPdfCount += 1;
    } else if (f.pdfKind === 'corrupted_pdf') {
      corruptedCount += 1;
    } else if (f.format === 'unsupported' || f.processingStatus === 'unsupported') {
      unsupportedCount += 1;
    } else if (f.format === 'pdf') {
      if (f.processingStatus === 'scan_unreadable') scannedPdfCount += 1;
      else if (f.processingStatus === 'error') corruptedCount += 1;
      else textPdfCount += 1;
    } else {
      otherSupportedCount += 1;
    }

    if (f.needReprocess || f.processingStatus === 'pending') {
      needReprocessCount += 1;
    }
  }

  return {
    totalRemote: diffCounts.totalRemote,
    textPdfCount,
    scannedPdfCount,
    corruptedCount,
    duplicateCount,
    otherSupportedCount,
    unsupportedCount,
    newCount: diffCounts.newCount,
    modifiedCount: diffCounts.modifiedCount,
    unchangedCount: diffCounts.unchangedCount,
    removedCount: diffCounts.removedCount,
    needReprocessCount,
  };
}

function saveCategoryCheckpoint(
  categoryId: KnowledgeCategoryId,
  categoryFiles: KnowledgeFileRecord[],
  connPatch: Partial<DriveCategoryConnection>
): void {
  const latest = loadContentRdState();
  const otherFiles = latest.files.filter((f) => f.categoryId !== categoryId);
  const currentConn = latest.connections[categoryId];
  const activeCatFiles = categoryFiles.filter((f) => !f.isRemovedFromDrive);
  const processedSuccessCount = activeCatFiles.filter(
    (f) => f.processingStatus === 'processed'
  ).length;
  const errorCount = activeCatFiles.filter(
    (f) =>
      f.pdfKind !== 'duplicate_pdf' &&
      (f.processingStatus === 'error' ||
        f.processingStatus === 'scan_unreadable' ||
        f.processingStatus === 'unsupported')
  ).length;
  const removedCount = categoryFiles.filter((f) => f.isRemovedFromDrive).length;

  saveContentRdState({
    ...latest,
    files: [...otherFiles, ...categoryFiles],
    connections: {
      ...latest.connections,
      [categoryId]: {
        ...currentConn,
        ...connPatch,
        totalFiles: activeCatFiles.length,
        processedSuccessCount,
        errorCount,
        removedCount,
      },
    },
  });
}

export async function connectCategoryDriveFolder(
  categoryId: KnowledgeCategoryId,
  rawFolderInput: string
): Promise<DriveCategoryConnection> {
  const apiKey = getDriveApiKey();
  if (!apiKey) {
    throw new Error(
      'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong phần Cài đặt / Secrets của ứng dụng để kết nối Google Drive.'
    );
  }
  const folderId = extractDriveFolderId(rawFolderInput);
  if (!folderId) {
    throw new Error('Link hoặc ID thư mục Google Drive không hợp lệ.');
  }

  const meta = await fetchDriveFolderMetadata(apiKey, folderId);

  const state = loadContentRdState();
  const prev = state.connections[categoryId];
  const folderChanged = prev.folderId && prev.folderId !== meta.id;

  // If folder changed, mark old Drive files in this category as removed and purge their chunks in 1 batch
  let nextFiles = state.files;
  if (folderChanged) {
    const now = Date.now();
    const removeIds: string[] = [];
    nextFiles = state.files.map((f) => {
      if (f.categoryId === categoryId && !f.isRemovedFromDrive) {
        removeIds.push(f.id);
        return {
          ...f,
          processingStatus: 'removed' as const,
          isRemovedFromDrive: true,
          needReprocess: false,
          removedAt: now,
        };
      }
      return f;
    });
    if (removeIds.length > 0) {
      batchUpdateCategoryChunks(categoryId, { removeFileIds: removeIds });
    }
  }

  const nextConn: DriveCategoryConnection = {
    ...prev,
    categoryId,
    folderId: meta.id,
    folderName: meta.name || 'Thư mục Drive',
    folderUrl: meta.webViewLink || `https://drive.google.com/drive/folders/${meta.id}`,
    status: 'connected',
    lastError: undefined,
    analysisStatus: folderChanged ? 'idle' : prev.analysisStatus,
  };

  let nextState = {
    ...state,
    files: nextFiles,
    connections: {
      ...state.connections,
      [categoryId]: nextConn,
    },
  };
  nextState = appendAuditLog(
    nextState,
    'drive_connect',
    `Kết nối thư mục "${nextConn.folderName}" cho danh mục ${categoryId}`
  );
  saveContentRdState(nextState);
  return nextConn;
}

export function disconnectCategoryDriveFolder(categoryId: KnowledgeCategoryId): void {
  const state = loadContentRdState();
  const now = Date.now();
  const removeIds: string[] = [];
  const nextFiles = state.files.map((f) => {
    if (f.categoryId === categoryId && !f.isRemovedFromDrive) {
      removeIds.push(f.id);
      return {
        ...f,
        processingStatus: 'removed' as const,
        isRemovedFromDrive: true,
        needReprocess: false,
        removedAt: now,
      };
    }
    return f;
  });

  if (removeIds.length > 0) {
    batchUpdateCategoryChunks(categoryId, { removeFileIds: removeIds });
  }

  const nextConn: DriveCategoryConnection = {
    categoryId,
    folderId: '',
    folderName: '',
    folderUrl: '',
    status: 'disconnected',
    lastSyncedAt: null,
    lastScannedAt: null,
    lastAnalyzedAt: null,
    analysisStatus: 'idle',
    totalFiles: 0,
    processedSuccessCount: 0,
    errorCount: 0,
    removedCount: nextFiles.filter((f) => f.categoryId === categoryId && f.isRemovedFromDrive).length,
    knowledgeVersion: state.connections[categoryId].knowledgeVersion,
    scanStats: undefined,
  };

  let nextState = {
    ...state,
    files: nextFiles,
    connections: {
      ...state.connections,
      [categoryId]: nextConn,
    },
    globalKnowledgeVersion: state.globalKnowledgeVersion + 1,
  };
  nextState = appendAuditLog(
    nextState,
    'drive_disconnect',
    `Ngắt kết nối Google Drive khỏi danh mục ${categoryId} (giữ lịch sử audit, ngừng truy xuất RAG).`
  );
  saveContentRdState(nextState);
}

export interface CategoryScanReport {
  categoryId: KnowledgeCategoryId;
  connection: DriveCategoryConnection;
  stats: DriveCategoryScanStats;
  paused: boolean;
  inspectedCount: number;
  summary: string;
}

/**
 * Phase 2: Scan Drive folder tree, compute incremental diff (new/changed/unchanged/removed/duplicate),
 * and classify PDFs into text_pdf vs scanned_pdf vs corrupted_pdf vs duplicate_pdf with persistent checkpoints.
 */
export async function scanAndClassifyCategoryDriveFolder(
  categoryId: KnowledgeCategoryId,
  options?: { forceFull?: boolean; maxInspect?: number }
): Promise<CategoryScanReport> {
  const apiKey = getDriveApiKey();
  if (!apiKey) {
    throw new Error('Chưa cấu hình GOOGLE_DRIVE_API_KEY trong phần Cài đặt / Secrets.');
  }

  const forceFull = Boolean(options?.forceFull);
  pauseRequestedSet.delete(categoryId);

  const initialState = loadContentRdState();
  const conn = initialState.connections[categoryId];
  if (!conn.folderId) {
    throw new Error('Danh mục này chưa kết nối thư mục Google Drive.');
  }

  const now = Date.now();
  updateSyncProgress(categoryId, {
    phase: 'scanning',
    current: 0,
    total: 0,
    startedAt: now,
    message: 'Đang quét danh sách tệp trên Google Drive (hỗ trợ cả thư mục con)...',
  });

  try {
    const tree = await listFolderTreeDocuments(
      apiKey,
      conn.folderId,
      (foldersScanned, filesFound, currentFolder) => {
        updateSyncProgress(categoryId, {
          phase: 'scanning',
          current: filesFound,
          total: filesFound,
          currentFileName: currentFolder,
          message: `Đã quét ${foldersScanned} thư mục, thấy ${filesFound} tệp...`,
        });
      }
    );

    const existingCatFiles = initialState.files.filter((f) => f.categoryId === categoryId);
    const existingByDriveId = new Map(existingCatFiles.map((f) => [f.driveFileId, f]));
    const remoteById = new Map(tree.files.map((f) => [f.id, f]));
    const duplicatesMap = detectDuplicatesInRemoteList(tree.files, existingByDriveId);

    const recordMap = new Map<string, KnowledgeFileRecord>();
    const removeFileIds = new Set<string>();

    let removedCount = 0;
    let unchangedCount = 0;
    let newCount = 0;
    let modifiedCount = 0;

    // 1. Detect deleted or access-revoked files
    for (const oldRec of existingCatFiles) {
      if (!remoteById.has(oldRec.driveFileId)) {
        if (!oldRec.isRemovedFromDrive) {
          removeFileIds.add(oldRec.id);
          removedCount += 1;
          recordMap.set(oldRec.id, {
            ...oldRec,
            processingStatus: 'removed',
            isRemovedFromDrive: true,
            needReprocess: false,
            removedAt: now,
            lastCheckedAt: now,
          });
        } else {
          recordMap.set(oldRec.id, oldRec);
        }
      }
    }

    // 2. Incremental diff & duplicate tagging
    const pdfToInspect: Array<{
      remote: CollectedDriveFile;
      fileId: string;
      prev?: KnowledgeFileRecord;
      docVersion: number;
    }> = [];

    for (const remote of tree.files) {
      const fileId = `${categoryId}:${remote.id}`;
      const prev = existingByDriveId.get(remote.id);
      const remoteSize = Number(remote.size || 0);
      const remoteMod = remote.modifiedTime || '';
      const detectedFormat = detectDocumentFormat(remote.name, remote.mimeType);

      const dupInfo = duplicatesMap.get(remote.id);
      if (dupInfo) {
        if (prev && prev.chunkCount > 0) {
          removeFileIds.add(fileId);
        }
        if (prev && !prev.isRemovedFromDrive && prev.pdfKind === 'duplicate_pdf') {
          unchangedCount += 1;
        } else if (prev && !prev.isRemovedFromDrive) {
          modifiedCount += 1;
        } else {
          newCount += 1;
        }
        recordMap.set(fileId, {
          id: fileId,
          driveFileId: remote.id,
          folderId: conn.folderId,
          folderPath: remote.folderPath,
          categoryId,
          name: remote.name,
          mimeType: remote.mimeType,
          format: detectedFormat,
          pdfKind: 'duplicate_pdf',
          md5Checksum: remote.md5Checksum,
          duplicateOfFileId: `${categoryId}:${dupInfo.canonicalDriveId}`,
          duplicateOfName: dupInfo.canonicalName,
          docVersion: prev?.docVersion || 1,
          needReprocess: false,
          ocrStatus: 'not_needed',
          sizeBytes: remoteSize,
          modifiedTime: remoteMod,
          contentHash: prev?.contentHash || '',
          chunkCount: 0,
          charCount: 0,
          processingStatus: 'unsupported',
          processingError: `Bản trùng lặp nội dung với "${dupInfo.canonicalName}" (bỏ qua lập chỉ mục trùng).`,
          analysisStatus: 'idle',
          lastSyncedAt: prev?.lastSyncedAt || 0,
          lastCheckedAt: now,
          webViewLink: remote.webViewLink,
          isRemovedFromDrive: false,
        });
        continue;
      }

      const md5Same =
        !remote.md5Checksum || !prev?.md5Checksum || prev.md5Checksum === remote.md5Checksum;
      const alreadyProcessedPdf =
        prev &&
        !prev.isRemovedFromDrive &&
        detectedFormat === 'pdf' &&
        prev.processingStatus === 'processed' &&
        prev.chunkCount > 0;
      const alreadyUnsupported =
        prev &&
        !prev.isRemovedFromDrive &&
        detectedFormat === 'unsupported' &&
        prev.processingStatus === 'unsupported';
      const isMetadataUnchanged =
        !forceFull &&
        prev &&
        !prev.isRemovedFromDrive &&
        prev.modifiedTime === remoteMod &&
        prev.sizeBytes === remoteSize &&
        md5Same &&
        (alreadyProcessedPdf ||
          alreadyUnsupported ||
          (Boolean(prev.pdfKind) && prev.pdfKind !== 'duplicate_pdf'));

      if (isMetadataUnchanged && prev) {
        unchangedCount += 1;
        recordMap.set(fileId, {
          ...prev,
          name: remote.name,
          folderPath: remote.folderPath,
          pdfKind:
            prev.pdfKind && prev.pdfKind !== 'duplicate_pdf'
              ? prev.pdfKind
              : alreadyProcessedPdf
                ? 'text_pdf'
                : prev.pdfKind,
          ocrStatus:
            alreadyProcessedPdf && !prev.ocrStatus ? 'not_needed' : prev.ocrStatus,
          needReprocess: alreadyProcessedPdf ? false : prev.needReprocess,
          md5Checksum: remote.md5Checksum || prev.md5Checksum,
          webViewLink: remote.webViewLink || prev.webViewLink,
          lastCheckedAt: now,
        });
        continue;
      }

      const nextDocVersion =
        prev && !prev.isRemovedFromDrive ? (prev.docVersion || 1) + 1 : 1;
      if (prev && !prev.isRemovedFromDrive) modifiedCount += 1;
      else newCount += 1;

      if (detectedFormat === 'unsupported') {
        if (prev && prev.chunkCount > 0) removeFileIds.add(fileId);
        recordMap.set(fileId, {
          id: fileId,
          driveFileId: remote.id,
          folderId: conn.folderId,
          folderPath: remote.folderPath,
          categoryId,
          name: remote.name,
          mimeType: remote.mimeType,
          format: 'unsupported',
          md5Checksum: remote.md5Checksum,
          docVersion: nextDocVersion,
          needReprocess: false,
          ocrStatus: 'not_needed',
          sizeBytes: remoteSize,
          modifiedTime: remoteMod,
          contentHash: '',
          chunkCount: 0,
          charCount: 0,
          processingStatus: 'unsupported',
          processingError: `Định dạng "${remote.name}" chưa hỗ trợ đọc văn bản.`,
          analysisStatus: 'error',
          analysisError: 'Định dạng không hỗ trợ.',
          lastSyncedAt: prev?.lastSyncedAt || 0,
          lastCheckedAt: now,
          webViewLink: remote.webViewLink,
          isRemovedFromDrive: false,
        });
        continue;
      }

      if (detectedFormat !== 'pdf') {
        const keepProcessed =
          !forceFull &&
          prev &&
          !prev.isRemovedFromDrive &&
          prev.processingStatus === 'processed' &&
          prev.modifiedTime === remoteMod &&
          prev.sizeBytes === remoteSize &&
          prev.chunkCount > 0;
        recordMap.set(fileId, {
          id: fileId,
          driveFileId: remote.id,
          folderId: conn.folderId,
          folderPath: remote.folderPath,
          categoryId,
          name: remote.name,
          mimeType: remote.mimeType,
          format: detectedFormat,
          pdfKind: 'non_pdf',
          md5Checksum: remote.md5Checksum,
          docVersion: keepProcessed ? prev?.docVersion || 1 : nextDocVersion,
          needReprocess: !keepProcessed,
          ocrStatus: 'not_needed',
          sizeBytes: remoteSize,
          modifiedTime: remoteMod,
          contentHash: prev?.contentHash || '',
          bookTitle: prev?.bookTitle || remote.name.replace(/\.(docx|txt|md|markdown|csv)$/i, ''),
          chunkCount: keepProcessed ? prev!.chunkCount : 0,
          charCount: keepProcessed ? prev!.charCount : 0,
          processingStatus: keepProcessed ? 'processed' : 'pending',
          analysisStatus: keepProcessed ? prev!.analysisStatus : 'idle',
          lastSyncedAt: prev?.lastSyncedAt || 0,
          lastCheckedAt: now,
          webViewLink: remote.webViewLink,
          isRemovedFromDrive: false,
        });
        continue;
      }

      if (remoteSize > MAX_DOCUMENT_BYTES) {
        const maxMb = Math.round(MAX_DOCUMENT_BYTES / (1024 * 1024));
        if (prev && prev.chunkCount > 0) removeFileIds.add(fileId);
        recordMap.set(fileId, {
          id: fileId,
          driveFileId: remote.id,
          folderId: conn.folderId,
          folderPath: remote.folderPath,
          categoryId,
          name: remote.name,
          mimeType: remote.mimeType,
          format: 'pdf',
          pdfKind: 'corrupted_pdf',
          md5Checksum: remote.md5Checksum,
          docVersion: nextDocVersion,
          needReprocess: false,
          ocrStatus: 'failed',
          sizeBytes: remoteSize,
          modifiedTime: remoteMod,
          contentHash: '',
          chunkCount: 0,
          charCount: 0,
          processingStatus: 'error',
          processingError: `Tệp PDF (${Math.round(remoteSize / (1024 * 1024))}MB) vượt giới hạn tải ${maxMb}MB.`,
          analysisStatus: 'error',
          analysisError: `Vượt giới hạn ${maxMb}MB.`,
          lastSyncedAt: prev?.lastSyncedAt || 0,
          lastCheckedAt: now,
          webViewLink: remote.webViewLink,
          isRemovedFromDrive: false,
        });
        continue;
      }

      // Seed pending record immediately so interrupting mid-scan retains discovered list
      recordMap.set(fileId, {
        id: fileId,
        driveFileId: remote.id,
        folderId: conn.folderId,
        folderPath: remote.folderPath,
        categoryId,
        name: remote.name,
        mimeType: remote.mimeType,
        format: 'pdf',
        md5Checksum: remote.md5Checksum,
        docVersion: nextDocVersion,
        needReprocess: true,
        sizeBytes: remoteSize,
        modifiedTime: remoteMod,
        contentHash: prev?.contentHash || '',
        bookTitle: prev?.bookTitle || remote.name.replace(/\.pdf$/i, ''),
        author: prev?.author,
        pageCount: prev?.pageCount,
        chapterHeadings: prev?.chapterHeadings,
        chunkCount: 0,
        charCount: 0,
        processingStatus: 'pending',
        analysisStatus: 'idle',
        lastSyncedAt: prev?.lastSyncedAt || 0,
        lastCheckedAt: now,
        webViewLink: remote.webViewLink,
        isRemovedFromDrive: false,
      });

      pdfToInspect.push({ remote, fileId, prev, docVersion: nextDocVersion });
    }

    // Purge removed/duplicate chunks immediately
    if (removeFileIds.size > 0) {
      batchUpdateCategoryChunks(categoryId, { removeFileIds });
    }

    // Checkpoint metadata list before starting PDF classification downloads
    const buildStatsSnapshot = () =>
      buildCategoryScanStats(Array.from(recordMap.values()), {
        totalRemote: tree.files.length,
        newCount,
        modifiedCount,
        unchangedCount,
        removedCount,
      });

    saveCategoryCheckpoint(categoryId, Array.from(recordMap.values()), {
      folderName: tree.rootName,
      folderUrl: tree.rootUrl,
      status: 'connected',
      lastScannedAt: now,
      scanStats: buildStatsSnapshot(),
    });

    // 3. Classify PDFs (text_pdf vs scanned_pdf vs corrupted_pdf) without OCR
    const limit =
      options?.maxInspect && options.maxInspect > 0
        ? Math.min(options.maxInspect, pdfToInspect.length)
        : pdfToInspect.length;
    const inspectQueue = pdfToInspect.slice(0, limit);

    let inspectedCount = 0;
    let paused = false;

    if (inspectQueue.length > 0) {
      updateSyncProgress(categoryId, {
        phase: 'syncing',
        current: 0,
        total: inspectQueue.length,
        message: `Đang phân loại 0/${inspectQueue.length} file PDF (chỉ kiểm tra lớp chữ, chưa OCR)...`,
      });

      let cursor = 0;
      const workerCount = Math.min(INSPECT_CONCURRENCY, inspectQueue.length);

      const runInspectWorker = async () => {
        while (cursor < inspectQueue.length) {
          if (pauseRequestedSet.has(categoryId)) {
            paused = true;
            break;
          }
          const idx = cursor;
          cursor += 1;
          const item = inspectQueue[idx];
          const { remote, fileId, prev, docVersion } = item;
          const remoteSize = Number(remote.size || 0);
          const remoteMod = remote.modifiedTime || '';

          updateSyncProgress(categoryId, {
            phase: 'syncing',
            current: inspectedCount,
            total: inspectQueue.length,
            currentFileName: remote.name,
            message: `Đang phân loại (${inspectedCount + 1}/${inspectQueue.length}): ${remote.name}`,
          });

          try {
            const downloaded = await downloadDriveDocumentBuffer(apiKey, remote);
            const insp = await inspectPdfBufferForClassification(downloaded.buffer, remote.name);

            if (insp.pdfKind === 'text_pdf') {
              const keepExistingChunks =
                !forceFull &&
                prev &&
                !prev.isRemovedFromDrive &&
                prev.processingStatus === 'processed' &&
                prev.chunkCount > 0 &&
                prev.modifiedTime === remoteMod &&
                prev.sizeBytes === remoteSize;

              recordMap.set(fileId, {
                id: fileId,
                driveFileId: remote.id,
                folderId: conn.folderId,
                folderPath: remote.folderPath,
                categoryId,
                name: remote.name,
                mimeType: remote.mimeType,
                format: 'pdf',
                pdfKind: 'text_pdf',
                md5Checksum: remote.md5Checksum,
                docVersion,
                needReprocess: !keepExistingChunks,
                ocrStatus: 'not_needed',
                textSampleChars: insp.sampleChars,
                sizeBytes: remoteSize || downloaded.buffer.byteLength,
                modifiedTime: remoteMod,
                contentHash: prev?.contentHash || '',
                bookTitle: insp.bookTitle,
                author: insp.author,
                pageCount: insp.pageCount,
                chapterHeadings: insp.chapterHeadings,
                chunkCount: keepExistingChunks ? prev!.chunkCount : 0,
                charCount: keepExistingChunks ? prev!.charCount : 0,
                processingStatus: keepExistingChunks ? 'processed' : 'pending',
                analysisStatus: keepExistingChunks ? prev!.analysisStatus : 'idle',
                lastSyncedAt: prev?.lastSyncedAt || 0,
                lastCheckedAt: now,
                webViewLink: remote.webViewLink,
                isRemovedFromDrive: false,
              });
            } else if (insp.pdfKind === 'scanned_pdf') {
              if (prev && prev.chunkCount > 0) {
                batchUpdateCategoryChunks(categoryId, { removeFileIds: [fileId] });
              }
              recordMap.set(fileId, {
                id: fileId,
                driveFileId: remote.id,
                folderId: conn.folderId,
                folderPath: remote.folderPath,
                categoryId,
                name: remote.name,
                mimeType: remote.mimeType,
                format: 'pdf',
                pdfKind: 'scanned_pdf',
                md5Checksum: remote.md5Checksum,
                docVersion,
                needReprocess: true,
                ocrStatus: 'pending',
                textSampleChars: insp.sampleChars,
                sizeBytes: remoteSize || downloaded.buffer.byteLength,
                modifiedTime: remoteMod,
                contentHash: '',
                bookTitle: insp.bookTitle,
                author: insp.author,
                pageCount: insp.pageCount,
                chapterHeadings: insp.chapterHeadings,
                chunkCount: 0,
                charCount: 0,
                processingStatus: 'scan_unreadable',
                processingError:
                  'PDF scan (không có lớp văn bản) — đã phân loại chờ OCR theo hàng đợi.',
                analysisStatus: 'idle',
                lastSyncedAt: prev?.lastSyncedAt || 0,
                lastCheckedAt: now,
                webViewLink: remote.webViewLink,
                isRemovedFromDrive: false,
              });
            } else {
              if (prev && prev.chunkCount > 0) {
                batchUpdateCategoryChunks(categoryId, { removeFileIds: [fileId] });
              }
              recordMap.set(fileId, {
                id: fileId,
                driveFileId: remote.id,
                folderId: conn.folderId,
                folderPath: remote.folderPath,
                categoryId,
                name: remote.name,
                mimeType: remote.mimeType,
                format: 'pdf',
                pdfKind: 'corrupted_pdf',
                md5Checksum: remote.md5Checksum,
                docVersion,
                needReprocess: false,
                ocrStatus: 'failed',
                textSampleChars: 0,
                sizeBytes: remoteSize || downloaded.buffer.byteLength,
                modifiedTime: remoteMod,
                contentHash: '',
                bookTitle: insp.bookTitle,
                pageCount: insp.pageCount,
                chapterHeadings: [],
                chunkCount: 0,
                charCount: 0,
                processingStatus: 'error',
                processingError: insp.errorMessage || 'Tệp PDF lỗi hoặc bị khóa mật khẩu.',
                analysisStatus: 'error',
                analysisError: insp.errorMessage || 'PDF lỗi.',
                lastSyncedAt: prev?.lastSyncedAt || 0,
                lastCheckedAt: now,
                webViewLink: remote.webViewLink,
                isRemovedFromDrive: false,
              });
            }
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Lỗi tải tệp để phân loại PDF.';
            recordMap.set(fileId, {
              id: fileId,
              driveFileId: remote.id,
              folderId: conn.folderId,
              folderPath: remote.folderPath,
              categoryId,
              name: remote.name,
              mimeType: remote.mimeType,
              format: 'pdf',
              pdfKind: 'corrupted_pdf',
              md5Checksum: remote.md5Checksum,
              docVersion,
              needReprocess: true,
              ocrStatus: 'failed',
              sizeBytes: remoteSize,
              modifiedTime: remoteMod,
              contentHash: prev?.contentHash || '',
              chunkCount: 0,
              charCount: 0,
              processingStatus: 'error',
              processingError: msg,
              analysisStatus: 'error',
              analysisError: msg,
              lastSyncedAt: prev?.lastSyncedAt || 0,
              lastCheckedAt: now,
              webViewLink: remote.webViewLink,
              isRemovedFromDrive: false,
            });
          } finally {
            inspectedCount += 1;
            if (inspectedCount % CHECKPOINT_EVERY_FILES === 0) {
              saveCategoryCheckpoint(categoryId, Array.from(recordMap.values()), {
                lastScannedAt: now,
                scanStats: buildStatsSnapshot(),
              });
            }
            updateSyncProgress(categoryId, {
              phase: 'syncing',
              current: inspectedCount,
              total: inspectQueue.length,
              currentFileName: remote.name,
              message: `Đã phân loại ${inspectedCount}/${inspectQueue.length} PDF...`,
            });
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runInspectWorker()));
    }

    pauseRequestedSet.delete(categoryId);

    const finalFiles = Array.from(recordMap.values());
    const finalStats = buildStatsSnapshot();
    const activeCatFiles = finalFiles.filter((f) => !f.isRemovedFromDrive);
    const processedSuccessCount = activeCatFiles.filter(
      (f) => f.processingStatus === 'processed'
    ).length;
    const errorCount = activeCatFiles.filter(
      (f) =>
        f.pdfKind !== 'duplicate_pdf' &&
        (f.processingStatus === 'error' ||
          f.processingStatus === 'scan_unreadable' ||
          f.processingStatus === 'unsupported')
    ).length;

    let state = loadContentRdState();
    const latestConn = state.connections[categoryId];
    const nextConn: DriveCategoryConnection = {
      ...latestConn,
      folderName: tree.rootName,
      folderUrl: tree.rootUrl,
      status: 'connected',
      lastScannedAt: now,
      totalFiles: activeCatFiles.length,
      processedSuccessCount,
      errorCount,
      removedCount: finalFiles.filter((f) => f.isRemovedFromDrive).length,
      lastError: undefined,
      knowledgeVersion:
        removedCount > 0 ? latestConn.knowledgeVersion + 1 : latestConn.knowledgeVersion,
      scanStats: finalStats,
    };

    const summary = paused
      ? `Đã tạm dừng quét "${tree.rootName}" (đã lưu tiến độ ${inspectedCount}/${inspectQueue.length} PDF): ${finalStats.textPdfCount} PDF chữ, ${finalStats.scannedPdfCount} PDF scan, ${finalStats.duplicateCount} bản trùng.`
      : `Đã quét "${tree.rootName}" (${finalStats.totalRemote} tệp): ${finalStats.textPdfCount} PDF chữ, ${finalStats.scannedPdfCount} PDF scan, ${finalStats.duplicateCount} bản trùng, ${finalStats.corruptedCount} lỗi (+${newCount} mới, ${modifiedCount} đổi, -${removedCount} gỡ).`;

    const otherFiles = state.files.filter((f) => f.categoryId !== categoryId);
    state = {
      ...state,
      files: [...otherFiles, ...finalFiles],
      connections: {
        ...state.connections,
        [categoryId]: nextConn,
      },
      globalKnowledgeVersion:
        removedCount > 0 ? state.globalKnowledgeVersion + 1 : state.globalKnowledgeVersion,
    };
    state = appendAuditLog(state, 'drive_scan', summary);
    saveContentRdState(state);

    updateSyncProgress(categoryId, {
      phase: 'done',
      current: inspectedCount,
      total: inspectQueue.length,
      message: summary,
    });

    return {
      categoryId,
      connection: nextConn,
      stats: finalStats,
      paused,
      inspectedCount,
      summary,
    };
  } catch (err) {
    pauseRequestedSet.delete(categoryId);
    const errMsg = err instanceof Error ? err.message : 'Quét và phân loại Google Drive thất bại.';
    updateSyncProgress(categoryId, {
      phase: 'error',
      message: errMsg,
    });
    const latest = loadContentRdState();
    const latestConn = latest.connections[categoryId];
    const nextState = appendAuditLog(
      {
        ...latest,
        connections: {
          ...latest.connections,
          [categoryId]: {
            ...latestConn,
            status: 'error',
            lastError: errMsg,
          },
        },
      },
      'drive_scan_error',
      `Lỗi quét ${categoryId}: ${errMsg}`
    );
    saveContentRdState(nextState);
    throw err;
  }
}

export interface CategorySyncReport {
  categoryId: KnowledgeCategoryId;
  connection: DriveCategoryConnection;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  errors: number;
  scanUnreadableCount: number;
  paused?: boolean;
  summary: string;
  files: KnowledgeFileRecord[];
}

export async function syncCategoryDriveFolder(
  categoryId: KnowledgeCategoryId,
  forceFull = false
): Promise<CategorySyncReport> {
  const apiKey = getDriveApiKey();
  if (!apiKey) {
    throw new Error('Chưa cấu hình GOOGLE_DRIVE_API_KEY trong phần Cài đặt / Secrets.');
  }

  pauseRequestedSet.delete(categoryId);
  let state = loadContentRdState();
  const conn = state.connections[categoryId];
  if (!conn.folderId) {
    throw new Error('Danh mục này chưa kết nối thư mục Google Drive.');
  }

  const now = Date.now();
  updateSyncProgress(categoryId, {
    phase: 'scanning',
    current: 0,
    total: 0,
    startedAt: now,
    message: 'Đang quét thư mục và các thư mục con trên Google Drive...',
  });

  try {
    const tree = await listFolderTreeDocuments(
      apiKey,
      conn.folderId,
      (foldersScanned, filesFound, currentFolder) => {
        updateSyncProgress(categoryId, {
          phase: 'scanning',
          current: filesFound,
          total: filesFound,
          currentFileName: currentFolder,
          message: `Đã quét ${foldersScanned} thư mục, thấy ${filesFound} tệp...`,
        });
      }
    );

    const remoteById = new Map(tree.files.map((f) => [f.id, f]));
    const existingCatFiles = state.files.filter((f) => f.categoryId === categoryId);
    const existingByDriveId = new Map(existingCatFiles.map((f) => [f.driveFileId, f]));
    const duplicatesMap = detectDuplicatesInRemoteList(tree.files, existingByDriveId);

    let added = 0;
    let updated = 0;
    let unchanged = 0;
    let removed = 0;
    let errors = 0;
    let newDiffCount = 0;
    let modifiedDiffCount = 0;

    const recordMap = new Map<string, KnowledgeFileRecord>();
    const removeFileIds = new Set<string>();
    const replaceByFileId = new Map<string, KnowledgeChunkRecord[]>();

    // 1. Handle removed files (purge chunks in batch at the end)
    for (const oldRec of existingCatFiles) {
      if (!remoteById.has(oldRec.driveFileId)) {
        if (!oldRec.isRemovedFromDrive) {
          removeFileIds.add(oldRec.id);
          removed += 1;
          recordMap.set(oldRec.id, {
            ...oldRec,
            processingStatus: 'removed',
            isRemovedFromDrive: true,
            needReprocess: false,
            removedAt: now,
            lastCheckedAt: now,
          });
        } else {
          recordMap.set(oldRec.id, oldRec);
        }
      }
    }

    // 2. Partition remote files into unchanged, duplicate, unsupported, known scan, and pending tasks
    const pendingFiles: Array<{
      remote: CollectedDriveFile;
      fileId: string;
      prev?: KnowledgeFileRecord;
      detectedFormat: ReturnType<typeof detectDocumentFormat>;
      docVersion: number;
    }> = [];

    for (const remote of tree.files) {
      const fileId = `${categoryId}:${remote.id}`;
      const prev = existingByDriveId.get(remote.id);
      const remoteSize = Number(remote.size || 0);
      const remoteMod = remote.modifiedTime || '';
      const detectedFormat = detectDocumentFormat(remote.name, remote.mimeType);

      const dupInfo = duplicatesMap.get(remote.id);
      if (dupInfo) {
        if (prev && prev.chunkCount > 0) removeFileIds.add(fileId);
        unchanged += 1;
        recordMap.set(fileId, {
          id: fileId,
          driveFileId: remote.id,
          folderId: conn.folderId,
          folderPath: remote.folderPath,
          categoryId,
          name: remote.name,
          mimeType: remote.mimeType,
          format: detectedFormat,
          pdfKind: 'duplicate_pdf',
          md5Checksum: remote.md5Checksum,
          duplicateOfFileId: `${categoryId}:${dupInfo.canonicalDriveId}`,
          duplicateOfName: dupInfo.canonicalName,
          docVersion: prev?.docVersion || 1,
          needReprocess: false,
          ocrStatus: 'not_needed',
          sizeBytes: remoteSize,
          modifiedTime: remoteMod,
          contentHash: '',
          chunkCount: 0,
          charCount: 0,
          processingStatus: 'unsupported',
          processingError: `Bản trùng lặp nội dung với "${dupInfo.canonicalName}" (bỏ qua lập chỉ mục trùng).`,
          analysisStatus: 'idle',
          lastSyncedAt: now,
          lastCheckedAt: now,
          webViewLink: remote.webViewLink,
          isRemovedFromDrive: false,
        });
        continue;
      }

      const md5Same =
        !remote.md5Checksum || !prev?.md5Checksum || prev.md5Checksum === remote.md5Checksum;

      const isAlreadyProcessedUnchanged =
        !forceFull &&
        prev &&
        !prev.isRemovedFromDrive &&
        prev.processingStatus === 'processed' &&
        prev.modifiedTime === remoteMod &&
        prev.sizeBytes === remoteSize &&
        md5Same &&
        prev.chunkCount > 0;

      if (isAlreadyProcessedUnchanged && prev) {
        unchanged += 1;
        recordMap.set(fileId, {
          ...prev,
          name: remote.name,
          folderPath: remote.folderPath,
          pdfKind: prev.pdfKind || (detectedFormat === 'pdf' ? 'text_pdf' : 'non_pdf'),
          md5Checksum: remote.md5Checksum || prev.md5Checksum,
          docVersion: prev.docVersion || 1,
          needReprocess: false,
          ocrStatus: prev.ocrStatus || 'not_needed',
          webViewLink: remote.webViewLink || prev.webViewLink,
          lastSyncedAt: now,
          lastCheckedAt: now,
        });
        continue;
      }

      // Skip re-downloading scanned PDFs that haven't changed since last scan classification
      const isKnownScannedUnchanged =
        !forceFull &&
        prev &&
        !prev.isRemovedFromDrive &&
        prev.pdfKind === 'scanned_pdf' &&
        prev.processingStatus === 'scan_unreadable' &&
        prev.modifiedTime === remoteMod &&
        prev.sizeBytes === remoteSize &&
        md5Same;

      if (isKnownScannedUnchanged && prev) {
        unchanged += 1;
        recordMap.set(fileId, {
          ...prev,
          name: remote.name,
          folderPath: remote.folderPath,
          lastCheckedAt: now,
          lastSyncedAt: now,
        });
        continue;
      }

      const nextDocVersion =
        prev && !prev.isRemovedFromDrive ? (prev.docVersion || 1) + 1 : 1;
      if (prev && !prev.isRemovedFromDrive) modifiedDiffCount += 1;
      else newDiffCount += 1;

      if (detectedFormat === 'unsupported') {
        errors += 1;
        removeFileIds.add(fileId);
        recordMap.set(fileId, {
          id: fileId,
          driveFileId: remote.id,
          folderId: conn.folderId,
          folderPath: remote.folderPath,
          categoryId,
          name: remote.name,
          mimeType: remote.mimeType,
          format: 'unsupported',
          md5Checksum: remote.md5Checksum,
          docVersion: nextDocVersion,
          needReprocess: false,
          ocrStatus: 'not_needed',
          sizeBytes: remoteSize,
          modifiedTime: remoteMod,
          contentHash: '',
          chunkCount: 0,
          charCount: 0,
          processingStatus: 'unsupported',
          processingError: `Định dạng "${remote.name}" chưa hỗ trợ đọc văn bản.`,
          analysisStatus: 'error',
          analysisError: 'Định dạng không hỗ trợ.',
          lastSyncedAt: now,
          lastCheckedAt: now,
          webViewLink: remote.webViewLink,
          isRemovedFromDrive: false,
        });
        continue;
      }

      if (prev) {
        recordMap.set(fileId, prev);
      }
      pendingFiles.push({
        remote,
        fileId,
        prev,
        detectedFormat,
        docVersion: nextDocVersion,
      });
    }

    // 3. Process pending files concurrently with a worker pool + periodic checkpoints
    const totalPending = pendingFiles.length;
    let completedPending = 0;
    let paused = false;

    if (totalPending > 0) {
      updateSyncProgress(categoryId, {
        phase: 'syncing',
        current: 0,
        total: totalPending,
        message: `Đang tải và đọc 0/${totalPending} tài liệu...`,
      });

      let cursor = 0;
      const workerCount = Math.min(FILE_PROCESS_CONCURRENCY, totalPending);

      const runWorker = async () => {
        while (cursor < pendingFiles.length) {
          if (pauseRequestedSet.has(categoryId)) {
            paused = true;
            break;
          }
          const idx = cursor;
          cursor += 1;
          const task = pendingFiles[idx];
          const { remote, fileId, prev, detectedFormat, docVersion } = task;
          const remoteSize = Number(remote.size || 0);
          const remoteMod = remote.modifiedTime || '';

          updateSyncProgress(categoryId, {
            phase: 'syncing',
            current: completedPending,
            total: totalPending,
            currentFileName: remote.name,
            message: `Đang xử lý ${completedPending + 1}/${totalPending}: ${remote.name}`,
          });

          try {
            const downloaded = await downloadDriveDocumentBuffer(apiKey, remote);
            const extracted = await extractDocumentFromBuffer({
              buffer: downloaded.buffer,
              fileName: remote.name,
              mimeType: remote.mimeType,
              fileId,
              categoryId,
              forcedFormat:
                remote.mimeType === 'application/vnd.google-apps.document'
                  ? 'gdoc'
                  : downloaded.forcedFormat,
            });

            if (!extracted.ok) {
              errors += 1;
              removeFileIds.add(fileId);
              const isScan = extracted.status === 'scan_unreadable';
              recordMap.set(fileId, {
                id: fileId,
                driveFileId: remote.id,
                folderId: conn.folderId,
                folderPath: remote.folderPath,
                categoryId,
                name: remote.name,
                mimeType: remote.mimeType,
                format: extracted.format,
                pdfKind:
                  extracted.format === 'pdf'
                    ? isScan
                      ? 'scanned_pdf'
                      : 'corrupted_pdf'
                    : 'non_pdf',
                md5Checksum: remote.md5Checksum,
                docVersion,
                needReprocess: isScan,
                ocrStatus: isScan ? 'pending' : 'failed',
                textSampleChars: extracted.charCount,
                sizeBytes: remoteSize || downloaded.buffer.byteLength,
                modifiedTime: remoteMod,
                contentHash: extracted.contentHash,
                bookTitle: extracted.bookTitle,
                author: extracted.author,
                pageCount: extracted.pageCount,
                chapterHeadings: extracted.chapterHeadings,
                chunkCount: 0,
                charCount: extracted.charCount,
                processingStatus: extracted.status,
                processingError: extracted.errorMessage,
                analysisStatus: isScan ? 'idle' : 'error',
                analysisError: extracted.errorMessage,
                lastSyncedAt: now,
                lastCheckedAt: now,
                webViewLink: remote.webViewLink,
                isRemovedFromDrive: false,
              });
            } else {
              replaceByFileId.set(fileId, extracted.chunks);
              if (prev && !prev.isRemovedFromDrive) updated += 1;
              else added += 1;

              recordMap.set(fileId, {
                id: fileId,
                driveFileId: remote.id,
                folderId: conn.folderId,
                folderPath: remote.folderPath,
                categoryId,
                name: remote.name,
                mimeType: remote.mimeType,
                format: extracted.format,
                pdfKind: extracted.format === 'pdf' ? 'text_pdf' : 'non_pdf',
                md5Checksum: remote.md5Checksum,
                docVersion,
                needReprocess: false,
                ocrStatus: 'not_needed',
                textSampleChars: extracted.charCount,
                sizeBytes: remoteSize || downloaded.buffer.byteLength,
                modifiedTime: remoteMod,
                contentHash: extracted.contentHash,
                bookTitle: extracted.bookTitle,
                author: extracted.author,
                pageCount: extracted.pageCount,
                chapterHeadings: extracted.chapterHeadings,
                chunkCount: extracted.chunks.length,
                charCount: extracted.charCount,
                processingStatus: 'processed',
                analysisStatus: 'idle',
                lastSyncedAt: now,
                lastCheckedAt: now,
                webViewLink: remote.webViewLink,
                isRemovedFromDrive: false,
              });
            }
          } catch (err) {
            errors += 1;
            const msg = err instanceof Error ? err.message : 'Lỗi tải hoặc đọc tài liệu.';
            recordMap.set(fileId, {
              id: fileId,
              driveFileId: remote.id,
              folderId: conn.folderId,
              folderPath: remote.folderPath,
              categoryId,
              name: remote.name,
              mimeType: remote.mimeType,
              format: detectedFormat,
              pdfKind: detectedFormat === 'pdf' ? 'corrupted_pdf' : 'non_pdf',
              md5Checksum: remote.md5Checksum,
              docVersion,
              needReprocess: true,
              ocrStatus: detectedFormat === 'pdf' ? 'failed' : 'not_needed',
              sizeBytes: remoteSize,
              modifiedTime: remoteMod,
              contentHash: prev?.contentHash || '',
              chunkCount: prev?.chunkCount || 0,
              charCount: prev?.charCount || 0,
              processingStatus: 'error',
              processingError: msg,
              analysisStatus: 'error',
              analysisError: msg,
              lastSyncedAt: now,
              lastCheckedAt: now,
              webViewLink: remote.webViewLink,
              isRemovedFromDrive: false,
            });
          } finally {
            completedPending += 1;
            if (completedPending % CHECKPOINT_EVERY_FILES === 0) {
              saveCategoryCheckpoint(categoryId, Array.from(recordMap.values()), {
                lastSyncedAt: now,
              });
            }
            updateSyncProgress(categoryId, {
              phase: 'syncing',
              current: completedPending,
              total: totalPending,
              currentFileName: remote.name,
              message: `Đã xử lý ${completedPending}/${totalPending} tài liệu...`,
            });
          }
        }
      };

      await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
    }

    pauseRequestedSet.delete(categoryId);

    // 4. Commit all RAG chunk updates to disk ONCE (O(1) file write instead of O(N))
    if (removeFileIds.size > 0 || replaceByFileId.size > 0) {
      updateSyncProgress(categoryId, {
        phase: 'saving',
        current: totalPending,
        total: totalPending,
        message: 'Đang lưu chỉ mục tri thức RAG...',
      });
      batchUpdateCategoryChunks(categoryId, {
        removeFileIds,
        replaceByFileId,
      });
    }

    const updatedCategoryFiles = Array.from(recordMap.values());
    const activeCatFiles = updatedCategoryFiles.filter((f) => !f.isRemovedFromDrive);
    const processedSuccessCount = activeCatFiles.filter(
      (f) => f.processingStatus === 'processed'
    ).length;
    const scanUnreadableCount = activeCatFiles.filter(
      (f) => f.processingStatus === 'scan_unreadable'
    ).length;
    const removedCount = updatedCategoryFiles.filter((f) => f.isRemovedFromDrive).length;

    const scanStats = buildCategoryScanStats(updatedCategoryFiles, {
      totalRemote: tree.files.length,
      newCount: newDiffCount,
      modifiedCount: modifiedDiffCount,
      unchangedCount: unchanged,
      removedCount: removed,
    });

    state = loadContentRdState();
    const latestConn = state.connections[categoryId];
    const nextConn: DriveCategoryConnection = {
      ...latestConn,
      folderName: tree.rootName,
      folderUrl: tree.rootUrl,
      status: 'connected',
      lastSyncedAt: now,
      lastScannedAt: now,
      totalFiles: activeCatFiles.length,
      processedSuccessCount,
      errorCount: errors,
      removedCount,
      lastError: undefined,
      knowledgeVersion:
        added > 0 || updated > 0 || removed > 0
          ? latestConn.knowledgeVersion + 1
          : latestConn.knowledgeVersion,
      scanStats,
    };

    const summary = paused
      ? `Đã tạm dừng đồng bộ "${tree.rootName}" (đã lưu ${completedPending}/${totalPending} tệp): +${added} mới, ${updated} cập nhật.`
      : added === 0 && updated === 0 && removed === 0 && errors === 0
        ? `Đã kiểm tra "${tree.rootName}" (gồm thư mục con): toàn bộ ${unchanged} tài liệu đã mới nhất.`
        : `Đã đồng bộ "${tree.rootName}": +${added} mới, ${updated} cập nhật, ${unchanged} giữ nguyên, -${removed} gỡ${
            errors > 0 ? `, ${errors} lỗi/scan` : ''
          }.`;

    const otherFiles = state.files.filter((f) => f.categoryId !== categoryId);
    state = {
      ...state,
      files: [...otherFiles, ...updatedCategoryFiles],
      connections: {
        ...state.connections,
        [categoryId]: nextConn,
      },
      globalKnowledgeVersion:
        added > 0 || updated > 0 || removed > 0
          ? state.globalKnowledgeVersion + 1
          : state.globalKnowledgeVersion,
    };
    state = appendAuditLog(
      state,
      'drive_sync',
      `Đồng bộ ${categoryId} (${tree.rootName}): +${added} mới, ${updated} cập nhật, ${unchanged} giữ nguyên, -${removed} gỡ, ${errors} lỗi.`
    );
    saveContentRdState(state);

    updateSyncProgress(categoryId, {
      phase: 'done',
      current: completedPending,
      total: totalPending,
      message: summary,
    });

    return {
      categoryId,
      connection: nextConn,
      added,
      updated,
      unchanged,
      removed,
      errors,
      scanUnreadableCount,
      paused,
      summary,
      files: updatedCategoryFiles,
    };
  } catch (err) {
    pauseRequestedSet.delete(categoryId);
    const errMsg = err instanceof Error ? err.message : 'Đồng bộ Google Drive thất bại.';
    updateSyncProgress(categoryId, {
      phase: 'error',
      message: errMsg,
    });
    state = loadContentRdState();
    const latestConn = state.connections[categoryId];
    state = {
      ...state,
      connections: {
        ...state.connections,
        [categoryId]: {
          ...latestConn,
          status: 'error',
          lastError: errMsg,
        },
      },
    };
    state = appendAuditLog(state, 'drive_sync_error', `Lỗi đồng bộ ${categoryId}: ${errMsg}`);
    saveContentRdState(state);
    throw err;
  }
}

function assertCategoryDriveReady(categoryId: KnowledgeCategoryId): void {
  const apiKey = getDriveApiKey();
  if (!apiKey) {
    throw new Error(
      'Chưa có GOOGLE_DRIVE_API_KEY dùng chung. Hãy nhập API Key trong Admin Center → Mục G Drive trước.'
    );
  }
  const state = loadContentRdState();
  const conn = state.connections[categoryId];
  if (!conn || conn.status === 'disconnected' || !conn.folderId) {
    throw new Error('Danh mục này chưa kết nối thư mục Google Drive.');
  }
}

export function startBackgroundScanCategory(
  categoryId: KnowledgeCategoryId,
  options?: { forceFull?: boolean; maxInspect?: number }
): { started: boolean; alreadyRunning: boolean; progress: CategorySyncProgress } {
  assertCategoryDriveReady(categoryId);
  const current = syncProgressMap.get(categoryId);
  if (current?.active) {
    return { started: false, alreadyRunning: true, progress: current };
  }
  pauseRequestedSet.delete(categoryId);
  updateSyncProgress(categoryId, {
    phase: 'scanning',
    current: 0,
    total: 0,
    message: 'Đang khởi chạy quét & phân loại thư mục Google Drive...',
    startedAt: Date.now(),
  });
  const progress = syncProgressMap.get(categoryId)!;
  void scanAndClassifyCategoryDriveFolder(categoryId, options).catch((err) => {
    const msg = err instanceof Error ? err.message : 'Quét và phân loại Google Drive thất bại.';
    updateSyncProgress(categoryId, { phase: 'error', message: msg });
  });
  return { started: true, alreadyRunning: false, progress };
}

export function startBackgroundSyncCategory(
  categoryId: KnowledgeCategoryId,
  forceFull = false
): { started: boolean; alreadyRunning: boolean; progress: CategorySyncProgress } {
  assertCategoryDriveReady(categoryId);
  const current = syncProgressMap.get(categoryId);
  if (current?.active) {
    return { started: false, alreadyRunning: true, progress: current };
  }
  pauseRequestedSet.delete(categoryId);
  updateSyncProgress(categoryId, {
    phase: 'scanning',
    current: 0,
    total: 0,
    message: 'Đang khởi chạy đồng bộ thư mục Google Drive...',
    startedAt: Date.now(),
  });
  const progress = syncProgressMap.get(categoryId)!;
  void syncCategoryDriveFolder(categoryId, forceFull).catch((err) => {
    const msg = err instanceof Error ? err.message : 'Đồng bộ Google Drive thất bại.';
    updateSyncProgress(categoryId, { phase: 'error', message: msg });
  });
  return { started: true, alreadyRunning: false, progress };
}
