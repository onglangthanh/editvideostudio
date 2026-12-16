import 'dotenv/config';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import dns from 'dns/promises';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import mammoth from 'mammoth';
import net from 'net';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { registerVoiceAndAuthRoutes } from './server-voice/voiceRoutes.ts';
import { registerTransitionRoutes } from './server-voice/transitionRoutes.ts';
import { registerMotionTemplateRoutes } from './server-voice/motionTemplateRoutes.ts';
import { registerMotionTitleRoutes } from './server-voice/motionTitleRoutes.ts';
import { registerContentRdRoutes } from './server-content/contentRoutes.ts';
import { verifySessionToken } from './server-voice/authStore.ts';
import {
  clearAdminDriveApiKey,
  getAdminDriveOverlayFolders,
  getDriveApiKeyStatus,
  getEffectiveDriveApiKey,
  isValidDriveApiKeyFormat,
  normalizeDriveApiKeyInput,
  saveAdminDriveApiKey,
  saveAdminDriveOverlayFolders,
} from './server-content/driveKeyStore.ts';

const rootDir = path.dirname(fileURLToPath(import.meta.url));
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const PORT = Number(process.env.PORT) || 3000;

process.on('unhandledRejection', (reason) => {
  const msg = reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason);
  if (msg.includes('XRefEntryException') || msg.includes('Bad (uncompressed) XRef entry')) {
    return;
  }
  console.error('[server] Unhandled promise rejection:', msg);
});

function extractDriveFolderId(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]{8,})/);
  if (folderMatch?.[1]) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]{8,})/);
  if (idParamMatch?.[1]) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{8,}$/.test(trimmed)) return trimmed;
  return '';
}

function isValidDriveId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{8,}$/.test(id.trim());
}

function escapeDriveQuery(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function getDriveApiKey(): string {
  return getEffectiveDriveApiKey();
}

function getDefaultPublicFolderId(): string | null {
  const raw =
    process.env.GOOGLE_DRIVE_PUBLIC_FOLDER_ID ||
    process.env.PUBLIC_DRIVE_FOLDER_ID ||
    '';
  const extracted = extractDriveFolderId(raw);
  return extracted || null;
}

interface MappedDriveError {
  status: number;
  code: string;
  error: string;
  activationUrl?: string;
}

function mapDriveApiError(status: number, rawText: string): MappedDriveError {
  let detail = rawText;
  let reason = '';
  let detailReasons: string[] = [];
  try {
    const parsed = JSON.parse(rawText) as {
      error?: {
        message?: string;
        errors?: Array<{ reason?: string; message?: string }>;
        details?: Array<{ reason?: string; metadata?: Record<string, string> }>;
      };
    };
    detail = parsed.error?.message || rawText;
    reason = parsed.error?.errors?.[0]?.reason || '';
    detailReasons = (parsed.error?.details || [])
      .map((d) => d.reason || '')
      .filter(Boolean);
  } catch {
    // keep raw text
  }

  const allReasons = new Set([reason, ...detailReasons].filter(Boolean));
  const lowerDetail = detail.toLowerCase();

  if (
    allReasons.has('API_KEY_HTTP_REFERRER_BLOCKED') ||
    allReasons.has('ipRefererBlocked') ||
    (lowerDetail.includes('referer') && lowerDetail.includes('blocked'))
  ) {
    return {
      status: 403,
      code: 'API_KEY_REFERRER_BLOCKED',
      error:
        'API Key đang bị giới hạn theo HTTP Referrer (tên miền trình duyệt) nên máy chủ không gọi được Google Drive. Hãy vào Google Cloud Console → Credentials → API Key → Application restrictions → chọn "None".',
    };
  }

  if (allReasons.has('API_KEY_IP_ADDRESS_BLOCKED')) {
    return {
      status: 403,
      code: 'API_KEY_IP_BLOCKED',
      error:
        'API Key đang bị giới hạn theo địa chỉ IP nên máy chủ không gọi được. Hãy đổi Application restrictions thành "None" trong Google Cloud Console.',
    };
  }

  if (
    allReasons.has('API_KEY_SERVICE_BLOCKED') ||
    (lowerDetail.includes('drive.googleapis.com') && lowerDetail.includes('are blocked'))
  ) {
    return {
      status: 403,
      code: 'DRIVE_API_SERVICE_BLOCKED',
      error:
        'API Key này đang bị giới hạn danh sách dịch vụ và chưa cấp quyền cho Google Drive API. Hãy vào Google Cloud Console → Credentials → API Key → API restrictions để thêm Google Drive API (hoặc chọn Don\'t restrict key).',
    };
  }

  if (
    allReasons.has('accessNotConfigured') ||
    allReasons.has('SERVICE_DISABLED') ||
    (lowerDetail.includes('drive.googleapis.com') &&
      (lowerDetail.includes('disabled') || lowerDetail.includes('has not been used')))
  ) {
    const urlMatch = detail.match(
      /https:\/\/console\.developers\.google\.com\/apis\/api\/drive\.googleapis\.com[^\s"']*/i
    );
    return {
      status: 403,
      code: 'DRIVE_API_DISABLED',
      error:
        'Google Drive API chưa được bật trên dự án Google Cloud chứa API Key này. Hãy bật Google Drive API rồi thử lại.',
      activationUrl:
        urlMatch?.[0] ||
        'https://console.developers.google.com/apis/api/drive.googleapis.com/overview',
    };
  }

  if (
    detail.includes('API key not valid') ||
    allReasons.has('keyInvalid') ||
    allReasons.has('API_KEY_INVALID') ||
    detail.includes('API_KEY_INVALID')
  ) {
    return {
      status: 403,
      code: 'INVALID_API_KEY',
      error:
        'Google Drive API Key không hợp lệ. Hãy kiểm tra lại khóa vừa dán hoặc đối chiếu trong Google Cloud Console.',
    };
  }

  if (status === 401) {
    return {
      status: 401,
      code: 'DRIVE_AUTH_REQUIRED',
      error: detail || 'Google Drive yêu cầu xác thực hoặc quyền truy cập công khai.',
    };
  }

  if (status === 404 || status === 403) {
    return {
      status,
      code: 'NOT_PUBLIC_OR_NOT_FOUND',
      error:
        'Không thể đọc thư mục/tệp này từ Google Drive. Hãy chắc chắn thư mục đã bật chia sẻ công khai ("Bất kỳ ai có đường liên kết → Người xem") và đúng link.',
    };
  }

  return {
    status: status >= 400 ? status : 500,
    code: 'DRIVE_API_ERROR',
    error: detail || `Lỗi Google Drive API (${status})`,
  };
}

async function fetchDriveJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    const mapped = mapDriveApiError(res.status, text);
    const err = new Error(mapped.error) as Error & { mapped?: MappedDriveError };
    err.mapped = mapped;
    throw err;
  }
  return (await res.json()) as T;
}

function sendMappedError(res: Response, err: unknown, fallback: string) {
  const maybeMapped =
    typeof err === 'object' && err !== null && 'mapped' in err
      ? (err as { mapped?: MappedDriveError }).mapped
      : undefined;
  if (maybeMapped) {
    res.status(maybeMapped.status).json({
      error: maybeMapped.error,
      code: maybeMapped.code,
      ...(maybeMapped.activationUrl ? { activationUrl: maybeMapped.activationUrl } : {}),
    });
    return;
  }
  res.status(500).json({
    error: err instanceof Error ? err.message : fallback,
    code: 'INTERNAL_ERROR',
  });
}

interface DriveApiFileRecord {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
  trashed?: boolean;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

interface PublicFolderEntry {
  id: string;
  name: string;
  parents?: string[];
  parentId?: string;
  path: string;
  modifiedTime?: string;
  webViewLink?: string;
  fileCount: number;
}

interface PublicFileEntry {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
  folderId: string;
  folderName: string;
  folderPath: string;
}

async function collectPublicTree(
  apiKey: string,
  folderId: string,
  folderName: string,
  folderPath: string,
  outFolders: PublicFolderEntry[],
  outFiles: PublicFileEntry[],
  visited: Set<string>,
  depth = 0,
  isRoot = false
): Promise<void> {
  if (depth > 8 || visited.has(folderId)) return;
  visited.add(folderId);

  const subFolders: DriveApiFileRecord[] = [];
  let directFileCount = 0;
  let pageToken: string | undefined;

  do {
    const q = encodeURIComponent(`'${escapeDriveQuery(folderId)}' in parents and trashed=false`);
    const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
    const url = `${DRIVE_API_BASE}/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,parents)&pageSize=200&includeItemsFromAllDrives=true&supportsAllDrives=true${pageParam}&key=${encodeURIComponent(
      apiKey
    )}`;
    const json = await fetchDriveJson<{
      nextPageToken?: string;
      files?: DriveApiFileRecord[];
    }>(url);

    for (const f of json.files || []) {
      if (f.mimeType === 'application/vnd.google-apps.folder') {
        subFolders.push(f);
      } else {
        directFileCount += 1;
        outFiles.push({
          id: f.id,
          name: f.name,
          mimeType: f.mimeType,
          size: Number(f.size || 0),
          modifiedTime: f.modifiedTime,
          webViewLink: f.webViewLink,
          parents: f.parents,
          folderId,
          folderName: isRoot ? '' : folderName,
          folderPath: folderPath || '',
        });
      }
    }
    pageToken = json.nextPageToken;
  } while (pageToken);

  if (!isRoot) {
    const entry = outFolders.find((item) => item.id === folderId);
    if (entry) entry.fileCount = directFileCount;
  }

  for (const sub of subFolders) {
    if (visited.has(sub.id)) continue;
    const subPath = folderPath ? `${folderPath}/${sub.name}` : sub.name;
    outFolders.push({
      id: sub.id,
      name: sub.name,
      parents: sub.parents,
      parentId: folderId,
      path: subPath,
      modifiedTime: sub.modifiedTime,
      webViewLink: sub.webViewLink,
      fileCount: 0,
    });
    await collectPublicTree(
      apiKey,
      sub.id,
      sub.name,
      subPath,
      outFolders,
      outFiles,
      visited,
      depth + 1,
      false
    );
  }
}

function readSessionCookieToken(req: Request): string | null {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key !== 'tl_studio_session') continue;
    const rawVal = part.slice(idx + 1).trim();
    if (!rawVal) return null;
    try {
      return decodeURIComponent(rawVal);
    } catch {
      return rawVal;
    }
  }
  return null;
}

function extractAdminFromRequest(req: Request): { username: string; displayName: string } | null {
  const auth = req.headers.authorization;
  let token: string | null = null;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    token = auth.slice(7).trim() || null;
  }
  if (!token) {
    token = readSessionCookieToken(req);
  }
  if (!token) return null;
  const user = verifySessionToken(token);
  if (!user || user.role !== 'admin') return null;
  return { username: user.username, displayName: user.displayName };
}

const KEY_REJECTION_CODES = new Set([
  'INVALID_API_KEY',
  'DRIVE_API_DISABLED',
  'DRIVE_API_SERVICE_BLOCKED',
  'API_KEY_REFERRER_BLOCKED',
  'API_KEY_IP_BLOCKED',
]);

function buildPublicDriveConfigResponse() {
  const keyStatus = getDriveApiKeyStatus();
  const overlayFolders = getAdminDriveOverlayFolders();
  return {
    hasApiKey: keyStatus.hasApiKey,
    keySource: keyStatus.keySource,
    maskedKeyHint: keyStatus.maskedKeyHint,
    defaultFolderId: getDefaultPublicFolderId(),
    ...overlayFolders,
  };
}

function registerPublicDriveRoutes(app: express.Express) {
  app.get('/api/public-drive/config', (_req: Request, res: Response) => {
    res.json(buildPublicDriveConfigResponse());
  });

  app.post('/api/public-drive/api-key', async (req: Request, res: Response) => {
    const admin = extractAdminFromRequest(req);
    if (!admin) {
      res.status(403).json({
        code: 'ADMIN_REQUIRED',
        error: 'Phiên Quản trị viên (Admin) chưa đăng nhập hoặc đã hết hạn. Vui lòng đăng nhập lại tài khoản Admin rồi lưu API Key.',
      });
      return;
    }

    const candidateKey = normalizeDriveApiKeyInput(String(req.body?.apiKey || ''));
    if (!isValidDriveApiKeyFormat(candidateKey)) {
      res.status(400).json({
        code: 'INVALID_API_KEY_FORMAT',
        error: 'Định dạng Google Drive API Key không hợp lệ (cần 20–160 ký tự chữ, số, dấu gạch dưới hoặc gạch nối).',
      });
      return;
    }

    const optionalFolderId = extractDriveFolderId(String(req.body?.folderId || ''));
    const verifyUrl =
      optionalFolderId && isValidDriveId(optionalFolderId)
        ? `${DRIVE_API_BASE}/files/${encodeURIComponent(
            optionalFolderId
          )}?fields=id&supportsAllDrives=true&key=${encodeURIComponent(candidateKey)}`
        : `${DRIVE_API_BASE}/files?q=${encodeURIComponent(
            'trashed=false'
          )}&pageSize=1&fields=files(id)&key=${encodeURIComponent(candidateKey)}`;

    try {
      await fetchDriveJson<Record<string, unknown>>(verifyUrl);
    } catch (err) {
      const maybeMapped =
        typeof err === 'object' && err !== null && 'mapped' in err
          ? (err as { mapped?: MappedDriveError }).mapped
          : undefined;

      // Reject if Google explicitly rejected the API key or Drive API access for this key
      if (maybeMapped && KEY_REJECTION_CODES.has(maybeMapped.code)) {
        sendMappedError(
          res,
          err,
          'API Key không xác thực được với Google Drive API. Hãy kiểm tra lại khóa hoặc quyền Google Drive API.'
        );
        return;
      }

      // If Google's API gateway accepted the key & Drive API is enabled, and only returned
      // 401/403/404 for unauthenticated files.list / non-public folder check, proceed to save the key.
      if (!maybeMapped || (maybeMapped.code !== 'NOT_PUBLIC_OR_NOT_FOUND' && maybeMapped.code !== 'DRIVE_AUTH_REQUIRED')) {
        sendMappedError(
          res,
          err,
          'Không thể xác thực Google Drive API Key với máy chủ Google. Hãy kiểm tra kết nối mạng hoặc thử lại.'
        );
        return;
      }
    }

    try {
      saveAdminDriveApiKey(candidateKey, admin.username);
      res.json({
        ok: true,
        ...buildPublicDriveConfigResponse(),
      });
    } catch (err) {
      res.status(500).json({
        code: 'SAVE_KEY_FAILED',
        error:
          err instanceof Error
            ? `Không thể ghi Google Drive API Key xuống máy chủ: ${err.message}`
            : 'Không thể ghi Google Drive API Key xuống máy chủ.',
      });
    }
  });

  app.delete('/api/public-drive/api-key', (req: Request, res: Response) => {
    const admin = extractAdminFromRequest(req);
    if (!admin) {
      res.status(403).json({
        code: 'ADMIN_REQUIRED',
        error: 'Chỉ Quản trị viên (Admin) đã đăng nhập mới được xóa Google Drive API Key.',
      });
      return;
    }
    clearAdminDriveApiKey();
    res.json({
      ok: true,
      ...buildPublicDriveConfigResponse(),
    });
  });

  app.post('/api/public-drive/overlay-folders', (req: Request, res: Response) => {
    const admin = extractAdminFromRequest(req);
    if (!admin) {
      res.status(403).json({
        code: 'ADMIN_REQUIRED',
        error: 'Phiên Quản trị viên (Admin) chưa đăng nhập hoặc đã hết hạn. Vui lòng đăng nhập lại tài khoản Admin để lưu thư mục Overlay Drive.',
      });
      return;
    }
    const body = (req.body || {}) as {
      videoOverlayFolderId?: string | null;
      videoOverlayFolderName?: string | null;
      imageOverlayFolderId?: string | null;
      imageOverlayFolderName?: string | null;
      autoSyncOverlayFolders?: boolean;
    };
    const normalizeOptionalFolder = (val: string | null | undefined): string | null | undefined => {
      if (val === undefined) return undefined;
      if (val === null) return '';
      const trimmed = String(val).trim();
      if (!trimmed) return '';
      const extracted = extractDriveFolderId(trimmed);
      return extracted || '';
    };
    const nextVideoId = normalizeOptionalFolder(body.videoOverlayFolderId);
    const nextImageId = normalizeOptionalFolder(body.imageOverlayFolderId);
    saveAdminDriveOverlayFolders(
      {
        ...(nextVideoId !== undefined ? { videoOverlayFolderId: nextVideoId } : {}),
        ...(body.videoOverlayFolderName !== undefined
          ? { videoOverlayFolderName: body.videoOverlayFolderName || '' }
          : {}),
        ...(nextImageId !== undefined ? { imageOverlayFolderId: nextImageId } : {}),
        ...(body.imageOverlayFolderName !== undefined
          ? { imageOverlayFolderName: body.imageOverlayFolderName || '' }
          : {}),
        ...(body.autoSyncOverlayFolders !== undefined
          ? { autoSyncOverlayFolders: Boolean(body.autoSyncOverlayFolders) }
          : {}),
      },
      admin.username
    );
    res.json({
      ok: true,
      ...buildPublicDriveConfigResponse(),
    });
  });

  app.get('/api/public-drive/folder', async (req: Request, res: Response) => {
    const apiKey = getDriveApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error:
          'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng. Hãy thêm GOOGLE_DRIVE_API_KEY để tự động đọc thư mục Google Drive công khai.',
      });
      return;
    }

    const rawInput = String(req.query.input || '');
    const folderId = extractDriveFolderId(rawInput);
    if (!folderId || !isValidDriveId(folderId)) {
      res.status(400).json({
        code: 'INVALID_FOLDER_ID',
        error:
          'Link hoặc ID thư mục Google Drive không hợp lệ. Hãy dán link dạng drive.google.com/drive/folders/... hoặc Folder ID.',
      });
      return;
    }

    try {
      let info = await fetchDriveJson<DriveApiFileRecord>(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(
          folderId
        )}?fields=id,name,mimeType,trashed,parents,modifiedTime,webViewLink,shortcutDetails(targetId,targetMimeType)&supportsAllDrives=true&key=${encodeURIComponent(
          apiKey
        )}`
      );
      if (info.trashed) {
        res.status(404).json({
          code: 'TRASHED',
          error: `Thư mục "${info.name}" đang nằm trong Thùng rác trên Google Drive.`,
        });
        return;
      }
      if (
        info.mimeType === 'application/vnd.google-apps.shortcut' &&
        info.shortcutDetails?.targetId &&
        info.shortcutDetails.targetMimeType === 'application/vnd.google-apps.folder'
      ) {
        info = await fetchDriveJson<DriveApiFileRecord>(
          `${DRIVE_API_BASE}/files/${encodeURIComponent(
            info.shortcutDetails.targetId
          )}?fields=id,name,mimeType,trashed,parents,modifiedTime,webViewLink&supportsAllDrives=true&key=${encodeURIComponent(
            apiKey
          )}`
        );
        if (info.trashed) {
          res.status(404).json({
            code: 'TRASHED',
            error: `Thư mục "${info.name}" đang nằm trong Thùng rác trên Google Drive.`,
          });
          return;
        }
      }
      if (info.mimeType !== 'application/vnd.google-apps.folder') {
        res.status(400).json({
          code: 'NOT_A_FOLDER',
          error: `"${info.name}" là tệp tin, không phải thư mục Google Drive.`,
        });
        return;
      }
      res.json({
        id: info.id,
        name: info.name,
        parents: info.parents,
        modifiedTime: info.modifiedTime,
        webViewLink: info.webViewLink,
      });
    } catch (err) {
      sendMappedError(res, err, 'Không thể kết nối tới thư mục Google Drive công khai.');
    }
  });

  app.get('/api/public-drive/tree', async (req: Request, res: Response) => {
    const apiKey = getDriveApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error:
          'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng.',
      });
      return;
    }

    const rawFolderId = String(req.query.folderId || '').trim();
    const folderId = extractDriveFolderId(rawFolderId) || getDefaultPublicFolderId() || '';
    if (!folderId || !isValidDriveId(folderId)) {
      res.status(400).json({
        code: 'INVALID_FOLDER_ID',
        error: 'Thiếu hoặc sai mã thư mục Google Drive công khai.',
      });
      return;
    }

    try {
      const rootInfo = await fetchDriveJson<DriveApiFileRecord>(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(
          folderId
        )}?fields=id,name,mimeType,trashed,parents,modifiedTime,webViewLink&supportsAllDrives=true&key=${encodeURIComponent(
          apiKey
        )}`
      );
      if (rootInfo.trashed) {
        res.status(404).json({
          code: 'TRASHED',
          error: `Thư mục "${rootInfo.name}" đang nằm trong Thùng rác trên Google Drive.`,
        });
        return;
      }
      if (rootInfo.mimeType !== 'application/vnd.google-apps.folder') {
        res.status(400).json({
          code: 'NOT_A_FOLDER',
          error: `"${rootInfo.name}" là tệp tin, không phải thư mục Google Drive.`,
        });
        return;
      }

      const folders: PublicFolderEntry[] = [];
      const files: PublicFileEntry[] = [];
      await collectPublicTree(
        apiKey,
        folderId,
        rootInfo.name || 'Google Drive',
        '',
        folders,
        files,
        new Set<string>(),
        0,
        true
      );

      files.sort((a, b) => (b.modifiedTime || '').localeCompare(a.modifiedTime || ''));

      const rootFolder: PublicFolderEntry = {
        id: rootInfo.id,
        name: rootInfo.name,
        parents: rootInfo.parents,
        path: '',
        modifiedTime: rootInfo.modifiedTime,
        webViewLink: rootInfo.webViewLink,
        fileCount: files.filter((f) => f.folderId === rootInfo.id).length,
      };

      res.json({
        rootFolder,
        folders,
        files,
        fetchedAt: Date.now(),
      });
    } catch (err) {
      sendMappedError(res, err, 'Không thể đọc danh sách tệp từ Google Drive.');
    }
  });

  app.get('/api/public-drive/folders', async (req: Request, res: Response) => {
    const apiKey = getDriveApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error: 'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng.',
      });
      return;
    }

    const parentRaw = String(req.query.parentId || '').trim();
    const parentId = extractDriveFolderId(parentRaw) || getDefaultPublicFolderId() || '';
    const search = String(req.query.search || '').trim();

    if (!parentId || !isValidDriveId(parentId)) {
      res.status(400).json({
        code: 'MISSING_PARENT_FOLDER',
        error:
          'Vui lòng dán link thư mục Google Drive công khai hoặc cấu hình thư mục gốc trong mục G Drive.',
      });
      return;
    }

    try {
      const clauses = [
        "(mimeType='application/vnd.google-apps.folder' or mimeType='application/vnd.google-apps.shortcut')",
        'trashed=false',
        `'${escapeDriveQuery(parentId)}' in parents`,
      ];
      if (search) {
        clauses.push(`name contains '${escapeDriveQuery(search)}'`);
      }
      const q = encodeURIComponent(clauses.join(' and '));
      const orderParam = search ? '' : '&orderBy=folder,name';
      const url = `${DRIVE_API_BASE}/files?q=${q}&fields=files(id,name,mimeType,parents,modifiedTime,webViewLink,shortcutDetails(targetId,targetMimeType))&pageSize=100&includeItemsFromAllDrives=true&supportsAllDrives=true${orderParam}&key=${encodeURIComponent(
        apiKey
      )}`;
      const json = await fetchDriveJson<{ files?: DriveApiFileRecord[] }>(url);
      const folders = (json.files || [])
        .filter(
          (f) =>
            f.mimeType === 'application/vnd.google-apps.folder' ||
            (f.mimeType === 'application/vnd.google-apps.shortcut' &&
              Boolean(f.shortcutDetails?.targetId) &&
              f.shortcutDetails?.targetMimeType === 'application/vnd.google-apps.folder')
        )
        .map((f) => {
          const resolvedId =
            f.mimeType === 'application/vnd.google-apps.shortcut' && f.shortcutDetails?.targetId
              ? f.shortcutDetails.targetId
              : f.id;
          return {
            id: resolvedId,
            name: f.name,
            parents: f.parents,
            modifiedTime: f.modifiedTime,
            webViewLink: f.webViewLink || `https://drive.google.com/drive/folders/${resolvedId}`,
          };
        });
      res.json({ folders });
    } catch (err) {
      sendMappedError(res, err, 'Không thể đọc danh sách thư mục con trên Google Drive.');
    }
  });

  app.get('/api/public-drive/media-files', async (req: Request, res: Response) => {
    const apiKey = getDriveApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error: 'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng.',
      });
      return;
    }

    const rawFolderId = String(req.query.folderId || '').trim();
    const folderId = extractDriveFolderId(rawFolderId);
    const kind = String(req.query.kind || 'all');
    if (!folderId || !isValidDriveId(folderId)) {
      res.status(400).json({
        code: 'INVALID_FOLDER_ID',
        error: 'Folder ID không hợp lệ.',
      });
      return;
    }

    try {
      const results: PublicFileEntry[] = [];
      let pageToken: string | undefined;

      do {
        const q = encodeURIComponent(
          `'${escapeDriveQuery(folderId)}' in parents and trashed=false`
        );
        const pageParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : '';
        const url = `${DRIVE_API_BASE}/files?q=${q}&fields=nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,parents)&pageSize=200&includeItemsFromAllDrives=true&supportsAllDrives=true${pageParam}&key=${encodeURIComponent(
          apiKey
        )}`;
        const json = await fetchDriveJson<{
          nextPageToken?: string;
          files?: DriveApiFileRecord[];
        }>(url);

        for (const f of json.files || []) {
          if (f.mimeType === 'application/vnd.google-apps.folder') continue;
          const mime = (f.mimeType || '').toLowerCase();
          const name = (f.name || '').toLowerCase();
          let isMatch = true;
          if (kind === 'music') {
            isMatch =
              mime.startsWith('audio/') ||
              /\.(mp3|wav|aac|m4a|ogg|flac|wma)$/i.test(name);
          } else if (kind === 'lut') {
            isMatch = /\.cube$/i.test(name);
          } else if (kind === 'overlay') {
            isMatch =
              mime.startsWith('video/') ||
              mime.startsWith('image/') ||
              /\.(mov|webm|mp4|m4v|mkv|avi|png|jpg|jpeg|webp|gif|svg)$/i.test(name);
          } else if (kind === 'intro' || kind === 'outro') {
            isMatch =
              mime.startsWith('video/') ||
              mime.startsWith('image/') ||
              /\.(mp4|mov|webm|m4v|mkv|avi|png|jpg|jpeg|webp)$/i.test(name);
          }
          if (!isMatch) continue;
          results.push({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            size: Number(f.size || 0),
            modifiedTime: f.modifiedTime,
            webViewLink: f.webViewLink,
            parents: f.parents,
            folderId,
            folderName: '',
            folderPath: '',
          });
        }
        pageToken = json.nextPageToken;
      } while (pageToken);

      if (kind === 'overlay') {
        results.sort((a, b) => {
          const aMov = /\.mov$/i.test(a.name) ? 0 : 1;
          const bMov = /\.mov$/i.test(b.name) ? 0 : 1;
          if (aMov !== bMov) return aMov - bMov;
          return a.name.localeCompare(b.name, 'vi');
        });
      } else {
        results.sort((a, b) => a.name.localeCompare(b.name, 'vi'));
      }

      res.json({ files: results });
    } catch (err) {
      sendMappedError(res, err, 'Không thể đọc danh sách tệp từ Google Drive.');
    }
  });

  app.get('/api/public-drive/file/:fileId', async (req: Request, res: Response) => {
    const apiKey = getDriveApiKey();
    if (!apiKey) {
      res.status(503).json({
        code: 'MISSING_API_KEY',
        error: 'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng.',
      });
      return;
    }

    const fileId = String(req.params.fileId || '').trim();
    if (!isValidDriveId(fileId)) {
      res.status(400).json({ error: 'Invalid Drive fileId' });
      return;
    }

    try {
      const upstreamHeaders: Record<string, string> = {};
      if (typeof req.headers.range === 'string' && req.headers.range) {
        upstreamHeaders.Range = req.headers.range;
      }

      const upstream = await fetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(
          fileId
        )}?alt=media&acknowledgeAbuse=true&supportsAllDrives=true&key=${encodeURIComponent(
          apiKey
        )}`,
        { headers: upstreamHeaders }
      );

      if (!upstream.ok) {
        const text = await upstream.text().catch(() => '');
        const mapped = mapDriveApiError(upstream.status, text);
        res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
        return;
      }

      res.status(upstream.status);
      const forwardHeaders = [
        'content-type',
        'content-length',
        'content-range',
        'accept-ranges',
        'etag',
      ];
      for (const h of forwardHeaders) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      res.setHeader('Cache-Control', 'public, max-age=300');

      if (!upstream.body) {
        res.end();
        return;
      }

      const nodeStream = Readable.fromWeb(
        upstream.body as unknown as import('stream/web').ReadableStream<Uint8Array>
      );
      nodeStream.on('error', () => {
        if (!res.headersSent) {
          res.status(502).end();
        } else {
          res.end();
        }
      });
      nodeStream.pipe(res);
    } catch (err) {
      sendMappedError(res, err, 'Lỗi tải tệp từ Google Drive.');
    }
  });
}

function getGeminiApiKey(): string {
  const key = (process.env.GEMINI_API_KEY || '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY') return '';
  return key;
}

function createServerGeminiClient(): GoogleGenAI | null {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isPrivateOrBlockedIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase();
  if (!normalized) return true;
  if (normalized === '::1' || normalized === '::') return true;
  if (normalized.startsWith('::ffff:')) {
    return isPrivateOrBlockedIp(normalized.slice(7));
  }
  const version = net.isIP(normalized);
  if (version === 4) {
    const parts = normalized.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (version === 6) {
    if (normalized.startsWith('fe80:') || normalized.startsWith('fc') || normalized.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

async function assertSafePublicHttpUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('URL không hợp lệ.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ liên kết http:// hoặc https://.');
  }
  const hostname = parsed.hostname.trim().toLowerCase();
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname === 'metadata.google.internal'
  ) {
    throw new Error('Không cho phép truy cập địa chỉ nội bộ hoặc localhost.');
  }
  if (net.isIP(hostname) !== 0) {
    if (isPrivateOrBlockedIp(hostname)) {
      throw new Error('Không cho phép truy cập dải IP nội bộ.');
    }
    return parsed;
  }
  const records = await dns.lookup(hostname, { all: true });
  if (!records || records.length === 0) {
    throw new Error('Không phân giải được tên miền.');
  }
  for (const rec of records) {
    if (isPrivateOrBlockedIp(rec.address)) {
      throw new Error('Tên miền trỏ tới địa chỉ mạng nội bộ không được phép.');
    }
  }
  return parsed;
}

function htmlToPlainText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch?.[1]
    ? titleMatch[1].replace(/\s+/g, ' ').trim()
    : '';
  const cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<(br|p|div|li|h[1-6]|tr|section|article)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title, text: cleaned };
}

async function fetchSafeExternalPageText(rawUrl: string): Promise<{
  finalUrl: string;
  title: string;
  text: string;
}> {
  let currentUrl = (await assertSafePublicHttpUrl(rawUrl)).toString();
  let response: globalThis.Response | null = null;

  for (let hop = 0; hop < 4; hop++) {
    response = await fetch(currentUrl, {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(12_000),
      headers: {
        'User-Agent': 'ThienLinhKnowledgeBot/1.0 (+https://thienlinh.local)',
        Accept: 'text/html, text/plain, application/xhtml+xml;q=0.9',
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) break;
      const nextUrl = new URL(location, currentUrl).toString();
      currentUrl = (await assertSafePublicHttpUrl(nextUrl)).toString();
      continue;
    }
    break;
  }

  if (!response || !response.ok) {
    throw new Error(`Không thể tải nội dung từ URL (HTTP ${response?.status ?? 'lỗi kết nối'}).`);
  }

  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (
    !contentType.includes('text/') &&
    !contentType.includes('html') &&
    !contentType.includes('xml') &&
    !contentType.includes('json')
  ) {
    throw new Error(`Định dạng nội dung tại URL (${contentType || 'unknown'}) không phải văn bản web.`);
  }

  const rawBuffer = await response.arrayBuffer();
  if (rawBuffer.byteLength > 2 * 1024 * 1024) {
    throw new Error('Trang web quá lớn (> 2MB). Hãy copy đoạn nội dung chính vào tab Nhập tay.');
  }

  const rawString = new TextDecoder('utf-8', { fatal: false }).decode(rawBuffer);
  if (contentType.includes('html') || rawString.trimStart().startsWith('<')) {
    const parsed = htmlToPlainText(rawString);
    return { finalUrl: currentUrl, title: parsed.title, text: parsed.text };
  }
  return { finalUrl: currentUrl, title: '', text: rawString.trim() };
}

function mapGeminiErrorForClient(err: unknown): { status: number; message: string } {
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: 'GEMINI_API_KEY không hợp lệ hoặc thiếu quyền. Hãy kiểm tra trong Settings > Secrets.',
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429')) {
    return {
      status: 429,
      message: 'Gemini API đang chạm ngưỡng giới hạn lượt gọi. Vui lòng thử lại sau ít giây.',
    };
  }
  return { status: 500, message: msg || 'Lỗi xử lý AI trên máy chủ.' };
}

function registerSuperEditorRoutes(app: express.Express) {
  const jsonParser = express.json({ limit: '22mb' });

  app.get('/api/super-editor/status', (_req: Request, res: Response) => {
    res.json({
      geminiConfigured: Boolean(getGeminiApiKey()),
      model: 'gemini-4-hydrogen',
    });
  });

  app.post('/api/super-editor/knowledge/ingest', jsonParser, async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        mode?: 'text' | 'url' | 'docx' | 'pdf';
        title?: string;
        url?: string;
        fileName?: string;
        contentBase64?: string;
        rawText?: string;
        isWritingStyleGuide?: boolean;
      };

      const mode = body.mode;
      if (!mode || !['text', 'url', 'docx', 'pdf'].includes(mode)) {
        res.status(400).json({ error: 'Chế độ nhập tài liệu không hợp lệ.' });
        return;
      }

      let extractedText = '';
      let detectedTitle = (body.title || '').trim();
      let sourceUrl: string | undefined;

      if (mode === 'text') {
        extractedText = String(body.rawText || '').trim();
        if (!extractedText) {
          res.status(400).json({ error: 'Nội dung văn bản đang trống.' });
          return;
        }
      } else if (mode === 'url') {
        if (!body.url) {
          res.status(400).json({ error: 'Vui lòng nhập đường dẫn URL website.' });
          return;
        }
        const page = await fetchSafeExternalPageText(body.url);
        sourceUrl = page.finalUrl;
        extractedText = page.text;
        if (!detectedTitle && page.title) detectedTitle = page.title;
        if (extractedText.length < 40) {
          res.status(422).json({
            error: 'Không trích xuất được đủ nội dung chữ từ URL này (trang có thể chặn hoặc render JS). Hãy copy nội dung sang mục Văn bản.',
          });
          return;
        }
      } else if (mode === 'docx') {
        const b64 = String(body.contentBase64 || '').trim();
        if (!b64) {
          res.status(400).json({ error: 'Thiếu dữ liệu file DOCX.' });
          return;
        }
        const buf = Buffer.from(b64, 'base64');
        if (buf.byteLength > 15 * 1024 * 1024) {
          res.status(413).json({ error: 'File DOCX vượt quá giới hạn 15MB.' });
          return;
        }
        const docResult = await mammoth.extractRawText({ buffer: buf });
        extractedText = (docResult.value || '').trim();
        if (!extractedText) {
          res.status(422).json({ error: 'Không đọc được nội dung chữ trong file DOCX này.' });
          return;
        }
      } else if (mode === 'pdf') {
        const b64 = String(body.contentBase64 || '').trim();
        if (!b64) {
          res.status(400).json({ error: 'Thiếu dữ liệu file PDF.' });
          return;
        }
        const approxBytes = Math.floor((b64.length * 3) / 4);
        if (approxBytes > 15 * 1024 * 1024) {
          res.status(413).json({ error: 'File PDF vượt quá giới hạn 15MB.' });
          return;
        }
      }

      const ai = createServerGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets để phân tích tài liệu.',
        });
        return;
      }

      const truncatedText = extractedText.slice(0, 32_000);
      const systemInstruction =
        'Bạn là chuyên gia phân tích tài liệu doanh nghiệp và chuẩn hóa tri thức cho đội ngũ sản xuất nội dung.\n' +
        'NGUYÊN TẮC BẮT BUỘC:\n' +
        '1. CHỈ trích xuất các thông tin, thông số, quy trình, điểm mạnh CÓ THẬT trong tài liệu nguồn.\n' +
        '2. TUYỆT ĐỐI KHÔNG tự bịa số liệu, chứng chỉ, giá bán hay cam kết không có trong tài liệu.\n' +
        '3. Ngôn ngữ đầu ra: Tiếng Việt tự nhiên, súc tích, dễ tra cứu.';

      const instructionPrompt =
        `Hãy đọc tài liệu đính kèm/bên dưới${body.isWritingStyleGuide ? ' (đây cũng là tài liệu tham khảo phong cách viết)' : ''} và trả về JSON chuẩn hóa gồm:\n` +
        `- title: Tiêu đề ngắn gọn mô tả đúng tài liệu.\n` +
        `- summary: Tóm tắt súc tích 2-4 câu về nội dung cốt lõi.\n` +
        `- keyFacts: Mảng tối đa 12 ý chính/thông số/lợi thế thực tế ngắn gọn, tách bạch.\n` +
        `- keywords: Mảng tối đa 12 từ khóa để đối chiếu nhanh theo chủ đề.\n` +
        `- toneNotes: Nhận xét ngắn về giọng văn / cách diễn đạt phù hợp từ tài liệu này.\n` +
        (mode === 'pdf'
          ? `Tên file: ${body.fileName || 'document.pdf'}`
          : `Tiêu đề gợi ý: ${detectedTitle || body.fileName || 'Tài liệu'}\n\nNỘI DUNG:\n${truncatedText}`);

      const contents =
        mode === 'pdf'
          ? {
              parts: [
                {
                  inlineData: {
                    mimeType: 'application/pdf',
                    data: String(body.contentBase64 || '').trim(),
                  },
                },
                { text: instructionPrompt },
              ],
            }
          : instructionPrompt;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              summary: { type: Type.STRING },
              keyFacts: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              keywords: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
              toneNotes: { type: Type.STRING },
            },
            required: ['title', 'summary', 'keyFacts', 'keywords', 'toneNotes'],
          },
        },
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as {
        title?: string;
        summary?: string;
        keyFacts?: string[];
        keywords?: string[];
        toneNotes?: string;
      };

      res.json({
        ok: true,
        title: detectedTitle || parsed.title || body.fileName || 'Tài liệu mới',
        sourceUrl,
        summary: String(parsed.summary || '').trim(),
        keyFacts: Array.isArray(parsed.keyFacts) ? parsed.keyFacts.slice(0, 12) : [],
        keywords: Array.isArray(parsed.keywords) ? parsed.keywords.slice(0, 12) : [],
        toneNotes: String(parsed.toneNotes || '').trim(),
        rawExcerpt:
          mode === 'pdf'
            ? String(parsed.summary || '').slice(0, 800)
            : truncatedText.slice(0, 1200),
      });
    } catch (err) {
      const mapped = mapGeminiErrorForClient(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/super-editor/messages/suggest', jsonParser, async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        goal?: string;
        audienceHint?: string;
        count?: number;
        brandVoice?: {
          brandName?: string;
          industry?: string;
          writingStyle?: string;
          toneKeywords?: string[];
        };
        knowledgeSnippets?: Array<{
          id: string;
          title: string;
          summary: string;
          keyFacts: string[];
        }>;
      };

      const ai = createServerGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets để gợi ý thông điệp.',
        });
        return;
      }

      const count = Math.max(1, Math.min(8, Number(body.count) || 4));
      const snippets = Array.isArray(body.knowledgeSnippets)
        ? body.knowledgeSnippets.slice(0, 8)
        : [];
      const knowledgeBlock =
        snippets.length > 0
          ? snippets
              .map(
                (s) =>
                  `- [${s.title}]: ${s.summary}\n  Thông tin xác thực: ${(s.keyFacts || []).slice(0, 6).join('; ')}`
              )
              .join('\n')
          : 'Chưa có tài liệu tri thức đính kèm — hãy bám sát thông tin ngành gỗ/ván ép doanh nghiệp.';

      const prompt =
        `Thương hiệu: ${body.brandVoice?.brandName || 'Doanh nghiệp'}\n` +
        `Ngành hàng: ${body.brandVoice?.industry || 'Sản xuất & thương mại'}\n` +
        `Phong cách viết: ${body.brandVoice?.writingStyle || 'Chuyên nghiệp, thực tế'}\n` +
        `Mục tiêu chiến dịch: ${body.goal || 'sales'}\n` +
        `Đối tượng mục tiêu: ${body.audienceHint || 'Chủ đầu tư, nhà thầu, đại lý, khách hàng doanh nghiệp'}\n\n` +
        `TRI THỨC THAM CHIẾU ĐÃ CHỌN:\n${knowledgeBlock}\n\n` +
        `Hãy đề xuất đúng ${count} thông điệp video ngắn khác nhau (mỗi thông điệp ứng với 1 video ngắn). ` +
        `Mỗi thông điệp cần titleLine1 (dòng tiêu đề lớn trên video, <= 7 từ) và titleLine2 (dòng phụ <= 10 từ), coreMessage (thông điệp trọng tâm), cta, tags, và preferredArcPreset nằm trong ['balanced_showcase','product_conversion','factory_trust','brand_story']. ` +
        `Không bịa thông số không có trong tri thức tham chiếu.`;

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                coreMessage: { type: Type.STRING },
                targetAudience: { type: Type.STRING },
                cta: { type: Type.STRING },
                titleLine1: { type: Type.STRING },
                titleLine2: { type: Type.STRING },
                tags: { type: Type.ARRAY, items: { type: Type.STRING } },
                preferredArcPreset: { type: Type.STRING },
              },
              required: [
                'title',
                'coreMessage',
                'targetAudience',
                'cta',
                'titleLine1',
                'titleLine2',
                'tags',
                'preferredArcPreset',
              ],
            },
          },
        },
      });

      const items = JSON.parse((response.text ?? '[]').trim());
      res.json({ ok: true, items: Array.isArray(items) ? items : [] });
    } catch (err) {
      const mapped = mapGeminiErrorForClient(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });

  app.post('/api/super-editor/content/generate', jsonParser, async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        brandVoice?: {
          brandName?: string;
          industry?: string;
          writingStyle?: string;
          toneKeywords?: string[];
          preferredVocabulary?: string[];
          forbiddenClaims?: string[];
          ctaTemplates?: string[];
          samplePosts?: string[];
        };
        platforms?: string[];
        contentOptions?: {
          angle?: string;
          length?: 'short' | 'medium' | 'long';
          toneDepth?: string;
          emojiLevel?: 'none' | 'minimal' | 'moderate';
          perspective?: 'first_person_factory' | 'advisor';
          includeBulletSpecs?: boolean;
          customWritingNotes?: string;
        };
        items?: Array<{
          planId: string;
          outputName: string;
          messageTitle: string;
          coreMessage: string;
          messageGoal: string;
          targetAudience: string;
          cta: string;
          durationSec: number;
          scenesSummary: string;
          relevantFacts: string[];
        }>;
      };

      const ai = createServerGeminiClient();
      if (!ai) {
        res.status(503).json({
          error: 'Chưa cấu hình GEMINI_API_KEY trong Settings > Secrets để sinh nội dung đa nền tảng.',
        });
        return;
      }

      const items = Array.isArray(body.items) ? body.items.slice(0, 25) : [];
      const platforms =
        Array.isArray(body.platforms) && body.platforms.length > 0
          ? body.platforms.slice(0, 5)
          : ['tiktok', 'facebook', 'youtube_shorts'];

      if (items.length === 0) {
        res.status(400).json({ error: 'Chưa có kế hoạch video nào để tạo nội dung.' });
        return;
      }

      const bv = body.brandVoice || {};
      const opts = body.contentOptions || {};

      const angleGuideMap: Record<string, string> = {
        mixed_auto:
          'BIẾN HÓA ĐA DẠNG TỰ ĐỘNG: Luân phiên góc viết giữa các video (Bán hàng PAS/AIDA, Câu chuyện Thương hiệu, Phân tích Kỹ thuật chuyên sâu, Giải quyết nỗi đau công trình, Hậu trường QC nhà máy) sao cho không có 2 video nào bị lặp cấu trúc mở đầu hay văn phong giống nhau.',
        sales_conversion:
          'BÁN HÀNG CHUYỂN ĐỔI (PAS / AIDA): Mở đầu đánh trúng vấn đề hao hụt/tiến độ/chi phí, đưa bằng chứng thực tế từ xưởng & sản phẩm, xử lý băn khoăn phổ biến của nhà thầu/đại lý và chốt CTA báo giá/gửi mẫu mạnh mẽ.',
        brand_storytelling:
          'CÂU CHUYỆN THƯƠNG HIỆU & UY TÍN: Kể câu chuyện tâm huyết làm nghề, chuẩn mực kiểm soát chất lượng từng khâu, giá trị đồng hành lâu dài cùng đối tác để tạo niềm tin bền vững.',
        technical_deep_dive:
          'PHÂN TÍCH KỸ THUẬT CHUYÊN SÂU: Tập trung giải thích cấu tạo vật liệu, quy trình ép/kiểm định, thông số độ bền, lý do kỹ thuật giúp sản phẩm ổn định tại công trình.',
        pain_solution:
          'GIẢI QUYẾT NỖI ĐAU & SO SÁNH GIÁ TRỊ: Chỉ rõ rủi ro khi chọn hàng kém chuẩn, phân tích hiệu quả kinh tế theo vòng đời tái sử dụng thay vì chỉ nhìn đơn giá ban đầu.',
        factory_behind_scenes:
          'HẬU TRƯỜNG XƯỞNG & QC: Tường thuật chân thực quy trình sản xuất, kiểm tra độ dày, xử lý bề mặt, đóng kiện xuất kho gắn với các cảnh quay nhà máy.',
      };

      const lengthGuide =
        opts.length === 'short'
          ? 'NGẮN GỌN SÚC TÍCH (60–90 từ cho phần description): 2 đoạn ngắn rõ ý, câu chữ sắc bén, đọc lướt 5 giây hiểu ngay.'
          : opts.length === 'long'
          ? 'CHUYÊN SÂU CHI TIẾT (260–420 từ cho Facebook/Zalo; 150–240 từ cho TikTok/IG/YouTube): Có phân đoạn rõ ràng bằng xuống dòng (\\n\\n), phân tích sâu nguyên nhân–giải pháp, có số liệu/thông số xác thực từ Kho Tri thức, đoạn chứng thực năng lực và CTA rõ ràng.'
          : 'TIÊU CHUẨN CHUYÊN NGHIỆP (140–220 từ cho Facebook/Zalo/YouTube; 90–140 từ cho TikTok/IG): 3–4 đoạn mạch lạc bằng \\n\\n, mở đầu sắc, thân bài có chiều sâu giá trị thực tế và kết bằng CTA thuyết phục.';

      const toneMap: Record<string, string> = {
        practical_builder: 'Thực chiến công trình, thẳng thắn, am hiểu nghề mộc/xây dựng/xưởng sản xuất, không sáo rỗng.',
        expert_advisory: 'Chuyên gia kỹ thuật tư vấn điềm đạm, lập luận logic, dẫn chứng cụ thể.',
        conversational_trust: 'Gần gũi, chia sẻ chân thành như người trong nghề nói chuyện trực tiếp với khách hàng.',
        b2b_formal: 'Chuẩn mực B2B chuyên nghiệp, ngôn ngữ đối tác doanh nghiệp, nhà thầu và đại lý phân phối.',
        high_energy_hook: 'Nhịp văn dứt khoát, mở hook gây chú ý cao, tạo động lực tương tác/nhắn tin ngay.',
      };

      const emojiGuide =
        opts.emojiLevel === 'none'
          ? 'KHÔNG dùng emoji trong toàn bộ bài viết.'
          : opts.emojiLevel === 'moderate'
          ? 'Dùng emoji tiết chế ở đầu các gạch đầu dòng chính hoặc điểm nhấn (3–5 emoji/bài, không lạm dụng).'
          : 'Dùng tối đa 1–2 emoji tinh tế cho toàn bài (hoặc không dùng với Zalo/B2B).';

      const perspectiveGuide =
        opts.perspective === 'advisor'
          ? 'Ngôi thứ 3 / Góc nhìn chuyên gia tư vấn ngành hàng.'
          : `Ngôi thứ nhất đại diện trực tiếp từ xưởng/thương hiệu "${bv.brandName || 'chúng tôi'}" ("chúng tôi", "tại xưởng", "đội ngũ kỹ thuật").`;

      const bulletGuide =
        opts.includeBulletSpecs !== false
          ? 'Có sử dụng gạch đầu dòng (-) hoặc (•) trình bày rõ các luận điểm/thông số nổi bật trong thân bài (nhất là Facebook, Zalo, YouTube).'
          : 'Viết liền mạch dạng đoạn văn kể chuyện, hạn chế gạch đầu dòng.';

      const sampleBlock =
        Array.isArray(bv.samplePosts) && bv.samplePosts.length > 0
          ? `\nBÀI MẪU THAM KHẢO VĂN PHONG THƯƠNG HIỆU:\n${bv.samplePosts
              .slice(0, 3)
              .map((sp, i) => `Mẫu ${i + 1}: ${sp.slice(0, 500)}`)
              .join('\n')}`
          : '';

      const systemInstruction =
        `Bạn là Giám đốc Nội dung & Copywriter cấp cao cho thương hiệu "${bv.brandName || 'Doanh nghiệp'}".\n` +
        `Ngành hàng: ${bv.industry || 'Sản xuất & cung ứng'}\n` +
        `Phong cách thương hiệu: ${bv.writingStyle || 'Chuyên nghiệp, thực tế, đáng tin cậy'}\n` +
        `Từ khóa giọng điệu: ${(bv.toneKeywords || []).join(', ')}\n` +
        `Từ vựng ưu tiên: ${(bv.preferredVocabulary || []).join(', ')}\n` +
        `Điều cấm kỵ: ${(bv.forbiddenClaims || []).join('; ')}${sampleBlock}\n\n` +
        `CHỈ ĐẠO CHIẾN LƯỢC BÀI VIẾT:\n` +
        `- Góc viết: ${angleGuideMap[opts.angle || 'mixed_auto'] || angleGuideMap.mixed_auto}\n` +
        `- Độ dài yêu cầu: ${lengthGuide}\n` +
        `- Giọng văn & chiều sâu: ${toneMap[opts.toneDepth || 'practical_builder'] || toneMap.practical_builder}\n` +
        `- Ngôi xưng: ${perspectiveGuide}\n` +
        `- Định dạng trình bày: ${bulletGuide}\n` +
        `- Mức độ Emoji: ${emojiGuide}\n` +
        (opts.customWritingNotes?.trim()
          ? `- Yêu cầu bổ sung từ người dùng: ${opts.customWritingNotes.trim()}\n`
          : '') +
        `\nQUY TẮC BẮT BUỘC:\n` +
        `1. Bài viết PHẢI có chiều sâu nội dung thực chất, mạch lạc, dùng xuống dòng (\\n\\n) tách đoạn rõ ràng, TUYỆT ĐỐI KHÔNG viết sơ sài 1-2 câu cụt ngủn.\n` +
        `2. CHỈ dùng thông số, quy trình, sự thật có trong thông điệp và phần "Tri thức xác thực liên quan". KHÔNG tự bịa giá bán, số năm bảo hành hay thông số kỹ thuật sai lệch.\n` +
        `3. Tùy biến thật sự cho từng nền tảng:\n` +
        `   - tiktok: Hook 2 giây đầu cực bắt tai, caption súc tích giàu nhịp điệu, gợi cảm giác xem video ngay.\n` +
        `   - facebook: Bài viết đầy đủ cấu trúc (Hook mở -> Bối cảnh/Nỗi đau -> Giá trị & Thông số xác thực -> Chứng thực sản xuất -> CTA rõ ràng), dễ đọc trên mobile.\n` +
        `   - youtube_shorts: Tiêu đề chứa từ khóa tìm kiếm tự nhiên (SEO), mô tả đầy đủ thông tin sản phẩm/ứng dụng và lời kêu gọi đăng ký/liên hệ.\n` +
        `   - instagram_reels: Câu chữ gọn, tinh tế, nhấn thẩm mỹ & chất lượng hoàn thiện, hashtag chọn lọc.\n` +
        `   - zalo: Văn phong đối tác B2B nghiêm túc, trình bày rõ quy cách, năng lực đáp ứng & thông tin nhận báo giá.\n` +
        `4. Ghi rõ nhãn góc viết đã dùng cho từng bài vào trường "angleLabel" (ví dụ: "Bán hàng PAS", "Chuyên sâu kỹ thuật", "Thương hiệu & Uy tín", "Hậu trường xưởng").`;

      const prompt =
        `Hãy sáng tạo bộ nội dung đăng bài chất lượng cao cho các nền tảng [${platforms.join(', ')}] cho từng video dưới đây.\n` +
        `Lưu ý đảm bảo mỗi video có hook, cách mở đầu và cách triển khai riêng biệt, gắn chặt với các cảnh quay thực tế và tri thức xác thực của video đó.\n\n` +
        items
          .map(
            (it, idx) =>
              `=== VIDEO ${idx + 1} (planId: "${it.planId}") ===\n` +
              `Tên file: ${it.outputName} (${it.durationSec}s)\n` +
              `Tiêu đề thông điệp: ${it.messageTitle}\n` +
              `Thông điệp trọng tâm: ${it.coreMessage}\n` +
              `Mục tiêu chiến dịch: ${it.messageGoal} | Khán giả mục tiêu: ${it.targetAudience}\n` +
              `CTA gợi ý: ${it.cta}\n` +
              `Cấu trúc hình ảnh thực tế trong video: ${it.scenesSummary}\n` +
              `Tri thức xác thực liên quan:\n${
                it.relevantFacts.length > 0
                  ? it.relevantFacts.map((f) => `  * ${f}`).join('\n')
                  : '  * (Bám sát thông điệp trọng tâm và cấu trúc hình ảnh thực tế của video)'
              }`
          )
          .join('\n\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction,
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                planId: { type: Type.STRING },
                posts: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      platform: { type: Type.STRING },
                      angleLabel: { type: Type.STRING },
                      title: { type: Type.STRING },
                      hook: { type: Type.STRING },
                      description: { type: Type.STRING },
                      hashtags: {
                        type: Type.ARRAY,
                        items: { type: Type.STRING },
                      },
                      cta: { type: Type.STRING },
                    },
                    required: [
                      'platform',
                      'angleLabel',
                      'title',
                      'hook',
                      'description',
                      'hashtags',
                      'cta',
                    ],
                  },
                },
              },
              required: ['planId', 'posts'],
            },
          },
        },
      });

      const results = JSON.parse((response.text ?? '[]').trim());
      res.json({ ok: true, results: Array.isArray(results) ? results : [] });
    } catch (err) {
      const mapped = mapGeminiErrorForClient(err);
      res.status(mapped.status).json({ error: mapped.message });
    }
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());

  registerPublicDriveRoutes(app);
  registerSuperEditorRoutes(app);
  registerVoiceAndAuthRoutes(app);
  registerTransitionRoutes(app);
  registerMotionTemplateRoutes(app);
  registerMotionTitleRoutes(app);
  registerContentRdRoutes(app);

  const distDir = path.resolve(rootDir, 'dist');
  const distIndex = path.resolve(distDir, 'index.html');
  const isTsxDev =
    process.env.npm_lifecycle_event === 'dev' ||
    process.execArgv.some((arg) => arg.includes('tsx'));
  const shouldServeDist =
    fs.existsSync(distIndex) &&
    (process.env.NODE_ENV === 'production' || !isTsxDev);

  if (shouldServeDist) {
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(distIndex);
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: rootDir,
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true' && process.env.NODE_ENV !== 'production',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Thien Linh Video Studio listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
