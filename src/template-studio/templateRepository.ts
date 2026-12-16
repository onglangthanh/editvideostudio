import {
  deleteBrandAssetFromDb,
  deleteCubeLutFromDb,
  deleteIntroOutroPresetFromDb,
  deleteTemplateFromDb,
  deleteTemplateVersionsForTemplateFromDb,
  listBrandAssetsFromDb,
  listCubeLutsFromDb,
  listCustomTemplatesFromDb,
  listIntroOutroPresetsFromDb,
  listTemplateVersionsFromDb,
  loadAuthMetaValue,
  loadBrandAssetFoldersFromDb,
  loadExportScreenConfigFromDb,
  loadGoogleDriveConfigFromDb,
  loadMetaValue,
  loadStartupSplashConfigFromDb,
  loadTitleTemplateAccessFromDb,
  loadTitleTemplatesFromDb,
  saveAuthMetaValue,
  saveBrandAssetFoldersToDb,
  saveBrandAssetToDb,
  saveCubeLutToDb,
  saveExportScreenConfigToDb,
  saveGoogleDriveConfigToDb,
  saveIntroOutroPresetToDb,
  saveMetaValue,
  saveStartupSplashConfigToDb,
  saveTemplateToDb,
  saveTemplateVersionToDb,
  saveTitleTemplateAccessToDb,
  saveTitleTemplatesToDb,
} from '../project-manager/indexedDbStorage';
import {
  AppThemeConfig,
  DEFAULT_APP_THEME_CONFIG,
  applyAppThemeToDocument,
  normalizeAppThemeConfig,
} from '../theme-system/appThemeConfig';
import {
  BrandAssetFolder,
  BrandAssetItem,
  CubeLutAsset,
  DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  ExportScreenConfig,
  GoogleDriveSyncConfig,
  IntroOutroPreset,
  StartupSplashConfig,
  StudioRole,
  TemplateVersionSnapshot,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
  VideoTemplateDefinition,
  normalizeExportScreenConfig,
  normalizeStartupSplashConfig,
  normalizeTemplateDefinition,
} from '../types/template';
import { createDefaultTitleTemplatesFromPresets } from '../template-admin/lowerThirdPresets';
import { normalizeTitleTemplateAccessConfig } from '../utils/fontAccessControl';
import { generateId } from '../utils/timecode';
import { syncCustomTitleAnimations } from '../utils/titleAnimationEngine';

export class TemplateAccessDeniedError extends Error {
  constructor(message = 'Từ chối truy cập: Thao tác này yêu cầu quyền Quản trị viên (Admin).') {
    super(message);
    this.name = 'TemplateAccessDeniedError';
  }
}

interface AdminCredentialRecord {
  salt: string;
  pinHash: string;
  updatedAt: number;
}

export interface StudioAccountRecord {
  id: string;
  username: string;
  displayName: string;
  role: StudioRole;
  salt: string;
  passwordHash: string;
  createdAt: number;
  updatedAt: number;
}

export interface StudioAccountPublic {
  id: string;
  username: string;
  displayName: string;
  role: StudioRole;
  createdAt: number;
  updatedAt: number;
}

export interface StudioSessionInfo {
  isAuthenticated: boolean;
  userId: string | null;
  username: string;
  operatorName: string;
  role: StudioRole;
  isAdmin: boolean;
}

const DEFAULT_ADMIN_PIN = '2026';
const DEFAULT_MEMBER_PASS = '123456';
const SESSION_KEY_V1 = 'thien_linh_admin_session_v1';
const SESSION_KEY_V2 = 'thien_linh_studio_session_v2';
const SESSION_BACKEND_TOKEN_KEY = 'thien_linh_studio_backend_token_v1';
const KEY_STUDIO_ACCOUNTS = 'studioAccounts_v1';

let activeSessionToken: string | null = null;
let activeBackendToken: string | null = null;
let activeRole: StudioRole = 'editor';
let activeOperatorName = 'Khách';
let activeUsername = '';
let activeUserId: string | null = null;
let activeIsAuthenticated = false;
let authEpoch = 0;
let adminTokenPersistedInIdb = false;

function readStoredBackendToken(): string | null {
  if (activeBackendToken) return activeBackendToken;
  try {
    const tok = sessionStorage.getItem(SESSION_BACKEND_TOKEN_KEY);
    return tok && tok.trim() ? tok.trim() : null;
  } catch {
    return null;
  }
}

export function getBackendAuthHeaders(): Record<string, string> {
  const token = readStoredBackendToken();
  if (!token) return {};
  return { Authorization: `Bearer ${token}` };
}

const sessionListeners = new Set<(session: StudioSessionInfo) => void>();

export function getStudioSessionInfo(): StudioSessionInfo {
  const isAdmin = activeRole === 'admin' && Boolean(activeSessionToken) && Boolean(activeBackendToken);
  return {
    isAuthenticated: activeIsAuthenticated,
    userId: activeUserId,
    username: activeUsername,
    operatorName: activeOperatorName,
    role: isAdmin ? 'admin' : 'editor',
    isAdmin,
  };
}

function notifySessionListeners() {
  const snapshot = getStudioSessionInfo();
  for (const listener of sessionListeners) {
    try {
      listener(snapshot);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeStudioSession(
  listener: (session: StudioSessionInfo) => void
): () => void {
  sessionListeners.add(listener);
  return () => {
    sessionListeners.delete(listener);
  };
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function ensureAdminCredentialInitialized(): Promise<AdminCredentialRecord> {
  const existing = await loadAuthMetaValue<AdminCredentialRecord>('adminCredential');
  if (existing && existing.pinHash && existing.salt) {
    return existing;
  }
  const salt = generateId('salt');
  const pinHash = await sha256Hex(`${salt}:${DEFAULT_ADMIN_PIN}`);
  const record: AdminCredentialRecord = {
    salt,
    pinHash,
    updatedAt: Date.now(),
  };
  await saveAuthMetaValue('adminCredential', record);
  return record;
}

async function ensureAccountsInitialized(): Promise<StudioAccountRecord[]> {
  const existing = await loadAuthMetaValue<StudioAccountRecord[]>(KEY_STUDIO_ACCOUNTS);
  if (Array.isArray(existing) && existing.length > 0) {
    return existing;
  }

  const now = Date.now();
  const legacyAdmin = await ensureAdminCredentialInitialized();
  const memberSalt = generateId('salt');
  const memberHash = await sha256Hex(`${memberSalt}:${DEFAULT_MEMBER_PASS}`);

  const seeded: StudioAccountRecord[] = [
    {
      id: 'acc_admin_default',
      username: 'admin',
      displayName: 'Quản trị viên Thiện Linh',
      role: 'admin',
      salt: legacyAdmin.salt,
      passwordHash: legacyAdmin.pinHash,
      createdAt: now,
      updatedAt: now,
    },
    {
      id: 'acc_member_default',
      username: 'thanhvien',
      displayName: 'Thành viên Thiện Linh',
      role: 'editor',
      salt: memberSalt,
      passwordHash: memberHash,
      createdAt: now,
      updatedAt: now,
    },
  ];
  await saveAuthMetaValue(KEY_STUDIO_ACCOUNTS, seeded);
  return seeded;
}

async function applyAuthenticatedServerUser(
  user: {
    userId: string;
    username: string;
    displayName: string;
    role: StudioRole;
  },
  backendToken: string
): Promise<StudioSessionInfo> {
  authEpoch += 1;
  activeBackendToken = backendToken;
  activeUserId = user.userId;
  activeUsername = user.username;
  activeOperatorName = user.displayName;
  activeRole = user.role === 'admin' ? 'admin' : 'editor';
  activeIsAuthenticated = true;

  if (activeRole === 'admin') {
    const localAdmToken = generateId('adm_tok');
    activeSessionToken = localAdmToken;
    adminTokenPersistedInIdb = false;
    try {
      await saveAuthMetaValue('activeAdminSessionToken', localAdmToken);
      adminTokenPersistedInIdb = true;
    } catch {
      adminTokenPersistedInIdb = false;
    }
  } else {
    activeSessionToken = null;
    adminTokenPersistedInIdb = false;
    await saveAuthMetaValue('activeAdminSessionToken', null).catch(() => {});
  }

  try {
    sessionStorage.removeItem(SESSION_KEY_V1);
    sessionStorage.removeItem(SESSION_KEY_V2);
    sessionStorage.setItem(SESSION_BACKEND_TOKEN_KEY, backendToken);
  } catch {
    // ignore storage errors
  }

  const info = getStudioSessionInfo();
  notifySessionListeners();
  return info;
}

export async function initializeAuthSession(): Promise<StudioSessionInfo> {
  const startEpoch = authEpoch;
  await ensureAccountsInitialized().catch(() => []);
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'include',
      headers: getBackendAuthHeaders(),
    });
    if (startEpoch !== authEpoch) {
      return getStudioSessionInfo();
    }
    if (res.ok) {
      const data = (await res.json()) as {
        authenticated?: boolean;
        user?: {
          userId: string;
          username: string;
          displayName: string;
          role: StudioRole;
        } | null;
        token?: string | null;
      };
      if (startEpoch !== authEpoch) {
        return getStudioSessionInfo();
      }
      if (data.authenticated && data.user && data.token) {
        return await applyAuthenticatedServerUser(data.user, data.token);
      }
    }
  } catch {
    // fallback to guest if server session unavailable
  }

  if (startEpoch !== authEpoch) {
    return getStudioSessionInfo();
  }

  activeBackendToken = null;
  activeSessionToken = null;
  activeRole = 'editor';
  activeUserId = null;
  activeUsername = '';
  activeOperatorName = 'Khách';
  activeIsAuthenticated = false;
  adminTokenPersistedInIdb = false;
  try {
    sessionStorage.removeItem(SESSION_BACKEND_TOKEN_KEY);
  } catch {
    // ignore
  }
  await saveAuthMetaValue('activeAdminSessionToken', null).catch(() => {});
  const info = getStudioSessionInfo();
  notifySessionListeners();
  return info;
}

export function getCurrentStudioSession(): {
  role: StudioRole;
  operatorName: string;
  isAdmin: boolean;
} {
  return {
    role: activeRole,
    operatorName: activeOperatorName,
    isAdmin: activeRole === 'admin' && Boolean(activeSessionToken) && Boolean(activeBackendToken),
  };
}

export async function loginWithAccount(
  identifier: string,
  password: string
): Promise<{ ok: boolean; message?: string; session?: StudioSessionInfo }> {
  const cleanId = identifier.trim().toLowerCase();
  const cleanPass = password.trim();
  if (!cleanId || !cleanPass) {
    return { ok: false, message: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu.' };
  }

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ identifier: cleanId, password: cleanPass }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      token?: string;
      user?: {
        userId: string;
        username: string;
        displayName: string;
        role: StudioRole;
      };
    };
    if (!res.ok || !data.ok || !data.user || !data.token) {
      const fallbackMsg =
        res.status === 401
          ? 'Tài khoản hoặc mật khẩu chưa chính xác.'
          : `Lỗi máy chủ xác thực (HTTP ${res.status}). Hãy tải lại trang hoặc kiểm tra máy chủ.`;
      return {
        ok: false,
        message: data.message || fallbackMsg,
      };
    }
    const info = await applyAuthenticatedServerUser(data.user, data.token);
    return { ok: true, session: info };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ xác thực.' };
  }
}

export async function registerMemberAccount(
  username: string,
  displayName: string,
  password: string
): Promise<{ ok: boolean; message?: string; session?: StudioSessionInfo }> {
  const cleanUsername = username.trim().toLowerCase();
  const cleanDisplay = displayName.trim();
  const cleanPass = password.trim();

  if (cleanUsername.length < 3 || !/^[a-z0-9._@-]+$/.test(cleanUsername)) {
    return {
      ok: false,
      message: 'Tên đăng nhập tối thiểu 3 ký tự (chữ thường, số, ., _, -, @).',
    };
  }
  if (!cleanDisplay) {
    return { ok: false, message: 'Vui lòng nhập tên hiển thị.' };
  }
  if (cleanPass.length < 4) {
    return { ok: false, message: 'Mật khẩu cần tối thiểu 4 ký tự.' };
  }

  try {
    const res = await fetch('/api/auth/register', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({
        username: cleanUsername,
        displayName: cleanDisplay,
        password: cleanPass,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      token?: string;
      user?: {
        userId: string;
        username: string;
        displayName: string;
        role: StudioRole;
      };
    };
    if (!res.ok || !data.ok || !data.user || !data.token) {
      return {
        ok: false,
        message: data.message || 'Không thể đăng ký tài khoản.',
      };
    }
    const info = await applyAuthenticatedServerUser(data.user, data.token);
    return { ok: true, session: info };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ xác thực.' };
  }
}

export async function logoutStudioSession(): Promise<void> {
  authEpoch += 1;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
    });
  } catch {
    // ignore network error on logout
  }
  activeBackendToken = null;
  activeSessionToken = null;
  activeRole = 'editor';
  activeUserId = null;
  activeUsername = '';
  activeOperatorName = 'Khách';
  activeIsAuthenticated = false;
  adminTokenPersistedInIdb = false;
  try {
    sessionStorage.removeItem(SESSION_KEY_V1);
    sessionStorage.removeItem(SESSION_KEY_V2);
    sessionStorage.removeItem(SESSION_BACKEND_TOKEN_KEY);
  } catch {
    // ignore
  }
  await saveAuthMetaValue('activeAdminSessionToken', null).catch(() => {});
  notifySessionListeners();
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean; message?: string }> {
  if (!activeIsAuthenticated || !activeUserId || !activeBackendToken) {
    return { ok: false, message: 'Bạn chưa đăng nhập.' };
  }
  if (newPassword.trim().length < 4) {
    return { ok: false, message: 'Mật khẩu mới cần tối thiểu 4 ký tự.' };
  }
  try {
    const res = await fetch('/api/auth/change-password', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({
        currentPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, message: data.message || 'Không thể đổi mật khẩu.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ.' };
  }
}

export async function repoListAccountsForAdmin(): Promise<StudioAccountPublic[]> {
  await assertAdminAuthorized();
  const res = await fetch('/api/auth/accounts', {
    method: 'GET',
    credentials: 'include',
    headers: getBackendAuthHeaders(),
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    accounts?: StudioAccountPublic[];
    error?: string;
  };
  if (!res.ok || !data.ok) {
    throw new TemplateAccessDeniedError(data.error || 'Không có quyền truy cập danh sách tài khoản.');
  }
  return Array.isArray(data.accounts) ? data.accounts : [];
}

export async function repoAdminUpsertAccount(input: {
  id?: string;
  username: string;
  displayName: string;
  role: StudioRole;
  password?: string;
}): Promise<{ ok: boolean; message?: string }> {
  await assertAdminAuthorized();
  try {
    const res = await fetch('/api/auth/accounts', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, message: data.message || data.error || 'Không thể cập nhật tài khoản.' };
    }
    if (input.id && input.id === activeUserId) {
      activeUsername = input.username.trim().toLowerCase();
      activeOperatorName = input.displayName.trim();
      notifySessionListeners();
    }
    return { ok: true };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ.' };
  }
}

export async function repoAdminDeleteAccount(
  accountId: string
): Promise<{ ok: boolean; message?: string }> {
  await assertAdminAuthorized();
  try {
    const res = await fetch(`/api/auth/accounts/${encodeURIComponent(accountId)}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      error?: string;
    };
    if (!res.ok || !data.ok) {
      return { ok: false, message: data.message || data.error || 'Không thể xóa tài khoản.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ.' };
  }
}

export async function authenticateAdminPin(
  pin: string,
  operatorName = 'Quản trị viên Thiện Linh'
): Promise<{ ok: boolean; message?: string }> {
  const cleanPin = pin.trim();
  if (!cleanPin) {
    return { ok: false, message: 'Vui lòng nhập mã PIN quản trị.' };
  }
  try {
    const res = await fetch('/api/auth/pin', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
      },
      body: JSON.stringify({ pin: cleanPin, operatorName }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      message?: string;
      token?: string;
      user?: {
        userId: string;
        username: string;
        displayName: string;
        role: StudioRole;
      };
    };
    if (!res.ok || !data.ok || !data.user || !data.token) {
      return {
        ok: false,
        message: data.message || 'Mã PIN quản trị chưa chính xác. (Mã mặc định lần đầu: 2026)',
      };
    }
    await applyAuthenticatedServerUser(data.user, data.token);
    return { ok: true };
  } catch {
    return { ok: false, message: 'Không thể kết nối máy chủ xác thực.' };
  }
}

export async function lockAdminSession(): Promise<void> {
  await logoutStudioSession();
}

export async function changeAdminPin(
  currentPin: string,
  newPin: string
): Promise<{ ok: boolean; message?: string }> {
  await assertAdminAuthorized();
  return changeOwnPassword(currentPin, newPin);
}

/**
 * Data-layer RBAC Gate:
 * Verifies both local Admin state and in-memory server Bearer token.
 */
export async function assertAdminAuthorized(): Promise<void> {
  if (activeRole !== 'admin' || !activeSessionToken || !activeBackendToken) {
    throw new TemplateAccessDeniedError();
  }
  if (adminTokenPersistedInIdb) {
    const storedToken = await loadAuthMetaValue<string>('activeAdminSessionToken').catch(() => null);
    if (!storedToken || storedToken !== activeSessionToken) {
      activeRole = 'editor';
      activeSessionToken = null;
      activeBackendToken = null;
      activeIsAuthenticated = false;
      adminTokenPersistedInIdb = false;
      notifySessionListeners();
      throw new TemplateAccessDeniedError(
        'Phiên Quản trị viên đã hết hạn hoặc không hợp lệ. Vui lòng đăng nhập lại.'
      );
    }
  }
}

// ---------- Visibility-Filtered Template Queries ----------

export function canRoleViewTemplate(
  tpl: VideoTemplateDefinition,
  role: StudioRole,
  userIdentifier = ''
): boolean {
  const normalized = normalizeTemplateDefinition(tpl);
  if (role === 'admin') return true;
  if (normalized.status !== 'published') return false;
  const vis = normalized.publishing?.visibility || 'public';
  if (vis === 'admin_only') return false;
  if (vis === 'authorized') {
    const list = normalized.publishing?.authorizedUsers || [];
    if (list.length === 0) return true;
    const lower = userIdentifier.trim().toLowerCase();
    return lower ? list.some((u) => u.trim().toLowerCase() === lower) : false;
  }
  return true;
}

/**
 * Strict eligibility check for Home screen showcase:
 * Never exposes drafts, archived, admin_only/locked, unauthorized, or Admin-disabled templates.
 */
export function isTemplateEligibleForHome(
  tpl: VideoTemplateDefinition,
  role: StudioRole,
  userIdentifier = '',
  homeOverrides?: Record<string, boolean>
): boolean {
  const normalized = normalizeTemplateDefinition(tpl);
  if (normalized.status !== 'published') return false;
  const vis = normalized.publishing?.visibility || 'public';
  if (vis === 'admin_only') return false;
  if (vis === 'authorized') {
    if (role !== 'admin') {
      const list = normalized.publishing?.authorizedUsers || [];
      if (list.length > 0) {
        const lower = userIdentifier.trim().toLowerCase();
        if (!lower || !list.some((u) => u.trim().toLowerCase() === lower)) {
          return false;
        }
      }
    }
  }
  if (homeOverrides && Object.prototype.hasOwnProperty.call(homeOverrides, normalized.id)) {
    return homeOverrides[normalized.id] !== false;
  }
  return normalized.publishing?.isHomeFeatured !== false;
}

export function isScriptEligibleForHome(
  script: { id: string; status?: 'draft' | 'published' | 'archived' },
  homeOverrides?: Record<string, boolean>
): boolean {
  if ((script.status ?? 'published') !== 'published') return false;
  if (homeOverrides && Object.prototype.hasOwnProperty.call(homeOverrides, script.id)) {
    return homeOverrides[script.id] !== false;
  }
  return true;
}

export async function repoListAllTemplatesForAdmin(): Promise<VideoTemplateDefinition[]> {
  await assertAdminAuthorized();
  const list = await listCustomTemplatesFromDb();
  return list.map(normalizeTemplateDefinition);
}

export async function repoListVisibleTemplates(
  role: StudioRole,
  userIdentifier = ''
): Promise<VideoTemplateDefinition[]> {
  const list = await listCustomTemplatesFromDb();
  return list
    .map(normalizeTemplateDefinition)
    .filter((t) => canRoleViewTemplate(t, role, userIdentifier));
}

export async function repoSaveTemplate(
  template: VideoTemplateDefinition,
  options?: { createVersionNote?: string; bumpVersion?: boolean }
): Promise<VideoTemplateDefinition> {
  await assertAdminAuthorized();
  const normalized = normalizeTemplateDefinition(template);
  const nextVersion = options?.bumpVersion
    ? (normalized.version ?? 1) + 1
    : normalized.version ?? 1;

  const toSave: VideoTemplateDefinition = {
    ...normalized,
    version: nextVersion,
    updatedAt: Date.now(),
    createdBy: normalized.createdBy || activeOperatorName,
  };
  await saveTemplateToDb(toSave);

  if (options?.createVersionNote) {
    const snap: TemplateVersionSnapshot = {
      id: generateId('tplver'),
      templateId: toSave.id,
      version: nextVersion,
      note: options.createVersionNote,
      createdBy: activeOperatorName,
      createdAt: Date.now(),
      snapshot: toSave,
    };
    await saveTemplateVersionToDb(snap);
  }
  return toSave;
}

export async function repoDeleteTemplate(templateId: string): Promise<void> {
  await assertAdminAuthorized();
  await deleteTemplateFromDb(templateId);
  await deleteTemplateVersionsForTemplateFromDb(templateId);
}

/**
 * Allows an editor or local user to save a non-system personal template created from their project,
 * while strictly blocking overwrites of Admin-managed or admin_only templates without Admin auth.
 */
export async function repoSavePersonalTemplate(
  template: VideoTemplateDefinition
): Promise<VideoTemplateDefinition> {
  if (activeRole === 'admin' && activeSessionToken) {
    return repoSaveTemplate(template, { createVersionNote: 'Tạo từ dự án Timeline' });
  }
  const existingList = await listCustomTemplatesFromDb();
  const existing = existingList.find((t) => t.id === template.id);
  if (
    existing &&
    (existing.isBuiltIn ||
      existing.publishing?.visibility === 'admin_only' ||
      (existing.createdBy && existing.createdBy !== activeOperatorName))
  ) {
    throw new TemplateAccessDeniedError(
      'Không có quyền ghi đè mẫu do Quản trị viên tạo.'
    );
  }
  const normalized = normalizeTemplateDefinition(template);
  if (normalized.isBuiltIn) {
    throw new TemplateAccessDeniedError('Không thể chỉnh sửa trực tiếp mẫu mặc định của hệ thống.');
  }
  const toSave: VideoTemplateDefinition = {
    ...normalized,
    isBuiltIn: false,
    status: 'published',
    publishing: {
      visibility: 'public',
      authorizedUsers: [],
      allowDuplicateAsDraft: normalized.publishing?.allowDuplicateAsDraft ?? true,
      allowTimelineEdit: normalized.publishing?.allowTimelineEdit ?? true,
      allowAspectRatioSwitch: normalized.publishing?.allowAspectRatioSwitch ?? false,
      allowExport: normalized.publishing?.allowExport ?? true,
      isHomeFeatured: normalized.publishing?.isHomeFeatured ?? true,
    },
    createdBy: normalized.createdBy || activeOperatorName,
    updatedAt: Date.now(),
  };
  await saveTemplateToDb(toSave);
  return toSave;
}

export async function repoDeletePersonalTemplate(templateId: string): Promise<void> {
  if (activeRole === 'admin' && activeSessionToken) {
    return repoDeleteTemplate(templateId);
  }
  const existingList = await listCustomTemplatesFromDb();
  const target = existingList.find((t) => t.id === templateId);
  if (
    target &&
    (target.isBuiltIn ||
      target.publishing?.visibility === 'admin_only' ||
      (target.createdBy && target.createdBy !== activeOperatorName))
  ) {
    throw new TemplateAccessDeniedError(
      'Chỉ Quản trị viên hoặc tác giả của mẫu tự tạo mới có quyền xóa mẫu này.'
    );
  }
  await deleteTemplateFromDb(templateId);
  await deleteTemplateVersionsForTemplateFromDb(templateId);
}

export async function repoListTemplateVersions(
  templateId: string
): Promise<TemplateVersionSnapshot[]> {
  return listTemplateVersionsFromDb(templateId);
}

export async function repoRestoreTemplateVersion(
  snapshot: TemplateVersionSnapshot
): Promise<VideoTemplateDefinition> {
  await assertAdminAuthorized();
  const restored = normalizeTemplateDefinition({
    ...snapshot.snapshot,
    version: (snapshot.snapshot.version ?? 1) + 1,
    updatedAt: Date.now(),
  });
  await saveTemplateToDb(restored);
  await saveTemplateVersionToDb({
    id: generateId('tplver'),
    templateId: restored.id,
    version: restored.version ?? 1,
    note: `Khôi phục từ phiên bản v${snapshot.version}`,
    createdBy: activeOperatorName,
    createdAt: Date.now(),
    snapshot: restored,
  });
  return restored;
}

// ---------- Brand Assets & Cube LUTs & Intro/Outro Presets ----------

export async function repoListBrandAssets(): Promise<BrandAssetItem[]> {
  return listBrandAssetsFromDb();
}

export async function repoSaveBrandAsset(asset: BrandAssetItem): Promise<void> {
  await assertAdminAuthorized();
  await saveBrandAssetToDb(asset);
}

export async function repoDeleteBrandAsset(assetId: string): Promise<void> {
  await assertAdminAuthorized();
  await deleteBrandAssetFromDb(assetId);
}

export async function repoListBrandAssetFolders(): Promise<BrandAssetFolder[]> {
  return loadBrandAssetFoldersFromDb();
}

export async function repoSaveBrandAssetFolders(folders: BrandAssetFolder[]): Promise<void> {
  await assertAdminAuthorized();
  await saveBrandAssetFoldersToDb(folders);
}

export async function repoListCubeLuts(): Promise<CubeLutAsset[]> {
  return listCubeLutsFromDb();
}

export async function repoSaveCubeLut(lut: CubeLutAsset): Promise<void> {
  await assertAdminAuthorized();
  await saveCubeLutToDb(lut);
}

export async function repoDeleteCubeLut(lutId: string): Promise<void> {
  await assertAdminAuthorized();
  await deleteCubeLutFromDb(lutId);
}

const introOutroPresetListeners = new Set<(items: IntroOutroPreset[]) => void>();

export function subscribeIntroOutroPresets(
  listener: (items: IntroOutroPreset[]) => void
): () => void {
  introOutroPresetListeners.add(listener);
  return () => {
    introOutroPresetListeners.delete(listener);
  };
}

function notifyIntroOutroPresetListeners(items: IntroOutroPreset[]): void {
  for (const listener of introOutroPresetListeners) {
    try {
      listener(items);
    } catch {
      // ignore subscriber errors
    }
  }
}

export async function repoListIntroOutroPresets(): Promise<IntroOutroPreset[]> {
  return listIntroOutroPresetsFromDb();
}

export async function repoSaveIntroOutroPreset(preset: IntroOutroPreset): Promise<void> {
  await assertAdminAuthorized();
  await saveIntroOutroPresetToDb(preset);
  const updated = await listIntroOutroPresetsFromDb();
  notifyIntroOutroPresetListeners(updated);
}

export async function repoDeleteIntroOutroPreset(id: string): Promise<void> {
  await assertAdminAuthorized();
  await deleteIntroOutroPresetFromDb(id);
  const updated = await listIntroOutroPresetsFromDb();
  notifyIntroOutroPresetListeners(updated);
}

// ---------- Export Waiting Screen Design Config ----------

export async function repoLoadExportScreenConfig(): Promise<ExportScreenConfig> {
  const raw = await loadExportScreenConfigFromDb();
  return normalizeExportScreenConfig(raw);
}

export async function repoSaveExportScreenConfig(
  config: ExportScreenConfig
): Promise<ExportScreenConfig> {
  await assertAdminAuthorized();
  const normalized = normalizeExportScreenConfig({
    ...config,
    updatedAt: Date.now(),
  });
  await saveExportScreenConfigToDb(normalized);
  return normalized;
}

// ---------- Google Drive Cloud Sync Settings ----------

export async function repoLoadGoogleDriveConfig(): Promise<GoogleDriveSyncConfig> {
  const saved = await loadGoogleDriveConfigFromDb();
  return {
    ...DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
    ...(saved ?? {}),
  };
}

export async function repoSaveGoogleDriveConfig(
  config: GoogleDriveSyncConfig
): Promise<GoogleDriveSyncConfig> {
  await assertAdminAuthorized();
  const normalized: GoogleDriveSyncConfig = {
    ...DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG,
    ...config,
    rootFolderName: (config.rootFolderName || 'Thiện Linh Video Studio').trim() || 'Thiện Linh Video Studio',
  };
  await saveGoogleDriveConfigToDb(normalized);
  return normalized;
}

// ---------- Title Design Templates & Free/Pro Access Permissions ----------

const titleTemplateListeners = new Set<(items: TitleDesignTemplate[]) => void>();

export function subscribeTitleTemplates(
  listener: (items: TitleDesignTemplate[]) => void
): () => void {
  titleTemplateListeners.add(listener);
  return () => {
    titleTemplateListeners.delete(listener);
  };
}

function notifyTitleTemplateListeners(items: TitleDesignTemplate[]): void {
  for (const listener of titleTemplateListeners) {
    try {
      listener(items);
    } catch {
      // ignore subscriber errors
    }
  }
}

export async function repoListTitleTemplates(): Promise<TitleDesignTemplate[]> {
  const existing = await loadTitleTemplatesFromDb();
  if (existing === null) {
    const seeded = createDefaultTitleTemplatesFromPresets();
    await saveTitleTemplatesToDb(seeded);
    return seeded;
  }
  if (
    existing.length === 4 &&
    existing.every((t) => t.createdBy === 'Thiện Linh System' && t.updatedAt < 1750000000000)
  ) {
    const upgraded = createDefaultTitleTemplatesFromPresets();
    await saveTitleTemplatesToDb(upgraded);
    return upgraded;
  }
  return [...existing].sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function repoSaveTitleTemplate(
  item: TitleDesignTemplate
): Promise<TitleDesignTemplate[]> {
  await assertAdminAuthorized();
  const current = await repoListTitleTemplates();
  const nextItem: TitleDesignTemplate = {
    ...item,
    updatedAt: Date.now(),
    createdAt: item.createdAt || Date.now(),
    createdBy: item.createdBy || activeOperatorName,
  };
  const nextList = [nextItem, ...current.filter((t) => t.id !== nextItem.id)];
  await saveTitleTemplatesToDb(nextList);
  notifyTitleTemplateListeners(nextList);
  return nextList;
}

export async function repoDeleteTitleTemplate(id: string): Promise<TitleDesignTemplate[]> {
  await assertAdminAuthorized();
  const current = await repoListTitleTemplates();
  const nextList = current.filter((t) => t.id !== id);
  await saveTitleTemplatesToDb(nextList);
  notifyTitleTemplateListeners(nextList);
  return nextList;
}

const titleAccessListeners = new Set<(config: TitleTemplateAccessConfig) => void>();

export function subscribeTitleTemplateAccessConfig(
  listener: (config: TitleTemplateAccessConfig) => void
): () => void {
  titleAccessListeners.add(listener);
  return () => {
    titleAccessListeners.delete(listener);
  };
}

export async function repoGetTitleTemplateAccessConfig(): Promise<TitleTemplateAccessConfig> {
  const saved = await loadTitleTemplateAccessFromDb();
  const normalized = normalizeTitleTemplateAccessConfig(saved ?? DEFAULT_TITLE_TEMPLATE_ACCESS);
  syncCustomTitleAnimations(
    normalized.customTitleAnimations,
    normalized.disabledTitleAnimationIds,
    normalized.titleAnimationOverrides,
    normalized.deletedTitleAnimationIds
  );
  return normalized;
}

export async function repoSetTitleTemplateAccessConfig(
  config: Partial<TitleTemplateAccessConfig>
): Promise<TitleTemplateAccessConfig> {
  await assertAdminAuthorized();
  const prev = await repoGetTitleTemplateAccessConfig();
  const next = normalizeTitleTemplateAccessConfig({
    ...prev,
    ...config,
    fontAccessRules: config.fontAccessRules ?? prev.fontAccessRules,
    lutAccessRules: config.lutAccessRules ?? prev.lutAccessRules,
    assetAccessRules: config.assetAccessRules ?? prev.assetAccessRules,
    titleAnimationAccessRules:
      config.titleAnimationAccessRules ?? prev.titleAnimationAccessRules,
    titleAnimationOverrides:
      config.titleAnimationOverrides ?? prev.titleAnimationOverrides,
    homeTemplateOverrides:
      config.homeTemplateOverrides ?? prev.homeTemplateOverrides,
    updatedAt: Date.now(),
  });
  await saveTitleTemplateAccessToDb(next);
  syncCustomTitleAnimations(
    next.customTitleAnimations,
    next.disabledTitleAnimationIds,
    next.titleAnimationOverrides,
    next.deletedTitleAnimationIds
  );
  for (const listener of titleAccessListeners) {
    try {
      listener(next);
    } catch {
      // ignore subscriber errors
    }
  }
  return next;
}

// ---------- Startup Splash Screen Design Config ----------

const SPLASH_CACHE_KEY = 'thien_linh_splash_cfg_cache_v1';

export function readCachedStartupSplashConfigSync(): StartupSplashConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawStr = window.localStorage.getItem(SPLASH_CACHE_KEY);
    if (!rawStr) return null;
    const parsed = JSON.parse(rawStr) as Partial<StartupSplashConfig>;
    return normalizeStartupSplashConfig(parsed);
  } catch {
    return null;
  }
}

function writeCachedStartupSplashConfigSync(cfg: StartupSplashConfig): void {
  if (typeof window === 'undefined') return;
  try {
    // Strip large base64 data URLs before writing to localStorage so it never exceeds quota
    const lightweight: StartupSplashConfig = {
      ...cfg,
      elements: (cfg.elements ?? []).map((el) =>
        el.imageDataUrl && el.imageDataUrl.length > 64000
          ? { ...el, imageDataUrl: undefined }
          : el
      ),
    };
    window.localStorage.setItem(SPLASH_CACHE_KEY, JSON.stringify(lightweight));
  } catch {
    // ignore storage quota errors
  }
}

export async function repoLoadStartupSplashConfig(): Promise<StartupSplashConfig> {
  const raw = await loadStartupSplashConfigFromDb();
  const normalized = normalizeStartupSplashConfig(raw);
  writeCachedStartupSplashConfigSync(normalized);
  return normalized;
}

export async function repoSaveStartupSplashConfig(
  config: StartupSplashConfig
): Promise<StartupSplashConfig> {
  await assertAdminAuthorized();
  const normalized = normalizeStartupSplashConfig({
    ...config,
    updatedAt: Date.now(),
  });
  await saveStartupSplashConfigToDb(normalized);
  writeCachedStartupSplashConfigSync(normalized);
  return normalized;
}

// ---------- App Theme Configuration (Admin Setting -> Themes) ----------

const APP_THEME_CACHE_KEY = 'thien_linh_app_theme_cfg_v1';
const APP_THEME_META_KEY = 'appThemeConfig';
const appThemeListeners = new Set<(theme: AppThemeConfig) => void>();

export function subscribeAppThemeConfig(
  listener: (theme: AppThemeConfig) => void
): () => void {
  appThemeListeners.add(listener);
  return () => {
    appThemeListeners.delete(listener);
  };
}

function notifyAppThemeListeners(theme: AppThemeConfig): void {
  for (const listener of appThemeListeners) {
    try {
      listener(theme);
    } catch {
      // ignore subscriber errors
    }
  }
}

export function readCachedAppThemeSync(): AppThemeConfig | null {
  if (typeof window === 'undefined') return null;
  try {
    const rawStr = window.localStorage.getItem(APP_THEME_CACHE_KEY);
    if (!rawStr) return null;
    const parsed = JSON.parse(rawStr) as Partial<AppThemeConfig>;
    return normalizeAppThemeConfig(parsed);
  } catch {
    return null;
  }
}

function writeCachedAppThemeSync(theme: AppThemeConfig): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(APP_THEME_CACHE_KEY, JSON.stringify(theme));
  } catch {
    // ignore storage quota errors
  }
}

export async function repoLoadAppThemeConfig(): Promise<AppThemeConfig> {
  const raw = await loadMetaValue<Partial<AppThemeConfig>>(APP_THEME_META_KEY);
  const normalized = normalizeAppThemeConfig(raw ?? DEFAULT_APP_THEME_CONFIG);
  writeCachedAppThemeSync(normalized);
  applyAppThemeToDocument(normalized);
  return normalized;
}

export async function repoSaveAppThemeConfig(
  config: AppThemeConfig
): Promise<AppThemeConfig> {
  await assertAdminAuthorized();
  const normalized = normalizeAppThemeConfig({
    ...config,
    updatedAt: Date.now(),
  });
  await saveMetaValue(APP_THEME_META_KEY, normalized);
  writeCachedAppThemeSync(normalized);
  applyAppThemeToDocument(normalized);
  notifyAppThemeListeners(normalized);
  return normalized;
}

