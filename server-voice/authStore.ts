import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getServerDataRootDir } from './serverStorage.ts';

export type ServerStudioRole = 'admin' | 'editor';

export interface ServerStudioAccount {
  id: string;
  username: string;
  displayName: string;
  role: ServerStudioRole;
  salt: string;
  passwordHash: string;
  hashAlgo: 'scrypt';
  createdAt: number;
  updatedAt: number;
}

export interface ServerStudioAccountPublic {
  id: string;
  username: string;
  displayName: string;
  role: ServerStudioRole;
  createdAt: number;
  updatedAt: number;
}

export interface VerifiedSessionUser {
  userId: string;
  username: string;
  displayName: string;
  role: ServerStudioRole;
  exp: number;
}

const DATA_DIR = getServerDataRootDir();
const AUTH_FILE = path.resolve(DATA_DIR, 'studio-auth.json');
const SECRET_FILE = path.resolve(DATA_DIR, 'session-secret.key');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 24; // 24h

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadOrCreateSigningSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  try {
    ensureDataDir();
    if (fs.existsSync(SECRET_FILE)) {
      const existing = fs.readFileSync(SECRET_FILE, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SECRET_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

// Persistent server-side HMAC secret (reads process.env.SESSION_SECRET when configured, else stored in .data/session-secret.key)
const SIGNING_SECRET = loadOrCreateSigningSecret();

function hashPasswordScrypt(password: string, saltHex: string): string {
  const derived = crypto.scryptSync(password, saltHex, 64);
  return derived.toString('hex');
}

function verifyPasswordScrypt(password: string, saltHex: string, expectedHex: string): boolean {
  try {
    const actual = crypto.scryptSync(password, saltHex, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

let inMemoryAccountsCache: ServerStudioAccount[] | null = null;

function atomicWriteJson(filePath: string, payload: unknown): void {
  try {
    ensureDataDir();
    const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(payload, null, 2), 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch (err) {
    console.warn(
      '[authStore] Disk write failed, using in-memory store:',
      err instanceof Error ? err.message : String(err)
    );
  }
}

const DEFAULT_ADMIN_SCRYPT = {
  salt: 'ecd566f6ceb32a1c4120fdfdd5be8632',
  hash: '7d9c74c94d9785f0959942c504d6a1655f810d4c0c81a7f272236e7e8361094fbcc32cee89875175abf65545216764d7182bcd947d663df8f73d0f95950c9826',
};

const DEFAULT_MEMBER_SCRYPT = {
  salt: '9c0ff769b95ce8fd4325ec5595811680',
  hash: '1a77b039ea14c9a6d44ea5f1e0e099b2521afcf9969f545705c4927e8822ab7e6f44fa220ba22d433ce6df220b3b066468077aad8e02ba480bc11a6610dd54f7',
};

function createDefaultAdminAccount(now = Date.now()): ServerStudioAccount {
  const adminUsername =
    (process.env.STUDIO_ADMIN_USERNAME || 'minhosaki').trim().toLowerCase() || 'minhosaki';
  const envAdminPass = (
    process.env.STUDIO_ADMIN_PASSWORD ||
    process.env.STUDIO_ADMIN_DEFAULT_PIN ||
    ''
  ).trim();
  const adminSalt = envAdminPass
    ? crypto.randomBytes(16).toString('hex')
    : DEFAULT_ADMIN_SCRYPT.salt;
  const adminHash = envAdminPass
    ? hashPasswordScrypt(envAdminPass, adminSalt)
    : DEFAULT_ADMIN_SCRYPT.hash;

  return {
    id: 'acc_admin_default',
    username: adminUsername,
    displayName: 'Quản trị viên Thiện Linh',
    role: 'admin',
    salt: adminSalt,
    passwordHash: adminHash,
    hashAlgo: 'scrypt',
    createdAt: now,
    updatedAt: now,
  };
}

function createInitialAccounts(): ServerStudioAccount[] {
  const now = Date.now();
  const envMemberPass = (process.env.STUDIO_MEMBER_DEFAULT_PASS || '').trim();
  const memberSalt = envMemberPass
    ? crypto.randomBytes(16).toString('hex')
    : DEFAULT_MEMBER_SCRYPT.salt;
  const memberHash = envMemberPass
    ? hashPasswordScrypt(envMemberPass, memberSalt)
    : DEFAULT_MEMBER_SCRYPT.hash;

  return [
    createDefaultAdminAccount(now),
    {
      id: 'acc_member_default',
      username: 'thanhvien',
      displayName: 'Thành viên Thiện Linh',
      role: 'editor',
      salt: memberSalt,
      passwordHash: memberHash,
      hashAlgo: 'scrypt',
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function loadServerAccounts(): ServerStudioAccount[] {
  try {
    ensureDataDir();
  } catch {
    // ignore if .data cannot be created on read-only fs
  }
  if (!fs.existsSync(AUTH_FILE)) {
    if (inMemoryAccountsCache && inMemoryAccountsCache.length > 0) {
      return inMemoryAccountsCache;
    }
    const seeded = createInitialAccounts();
    inMemoryAccountsCache = seeded;
    atomicWriteJson(AUTH_FILE, { accounts: seeded });
    return seeded;
  }
  try {
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as { accounts?: ServerStudioAccount[] };
    if (Array.isArray(parsed.accounts) && parsed.accounts.length > 0) {
      const legacyDefaultAdminIdx = parsed.accounts.findIndex(
        (acc) => acc.id === 'acc_admin_default' && acc.username.toLowerCase() === 'admin'
      );
      if (legacyDefaultAdminIdx >= 0) {
        const nextAdmin = createDefaultAdminAccount();
        const migrated = parsed.accounts.map((acc, idx) =>
          idx === legacyDefaultAdminIdx ? nextAdmin : acc
        );
        inMemoryAccountsCache = migrated;
        atomicWriteJson(AUTH_FILE, { accounts: migrated });
        return migrated;
      }

      const hasValidAdmin = parsed.accounts.some(
        (acc) =>
          acc.role === 'admin' &&
          typeof acc.salt === 'string' &&
          acc.salt.length > 0 &&
          typeof acc.passwordHash === 'string' &&
          acc.passwordHash.length > 0
      );
      if (hasValidAdmin) {
        inMemoryAccountsCache = parsed.accounts;
        return parsed.accounts;
      }
      // Repair missing or corrupted admin account while keeping existing accounts
      const fallbackAdmin = createDefaultAdminAccount();
      const repaired = [
        ...parsed.accounts.filter(
          (a) =>
            a.id !== 'acc_admin_default' &&
            a.username.toLowerCase() !== fallbackAdmin.username.toLowerCase()
        ),
        fallbackAdmin,
      ];
      inMemoryAccountsCache = repaired;
      atomicWriteJson(AUTH_FILE, { accounts: repaired });
      return repaired;
    }
  } catch {
    // re-seed if corrupt
  }
  const seeded = createInitialAccounts();
  inMemoryAccountsCache = seeded;
  atomicWriteJson(AUTH_FILE, { accounts: seeded });
  return seeded;
}

function saveServerAccounts(accounts: ServerStudioAccount[]): void {
  inMemoryAccountsCache = accounts;
  atomicWriteJson(AUTH_FILE, { accounts });
}

export function signSessionToken(account: ServerStudioAccount): string {
  const payload: VerifiedSessionUser = {
    userId: account.id,
    username: account.username,
    displayName: account.displayName,
    role: account.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token: string | null | undefined): VerifiedSessionUser | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(encoded)
    .digest('base64url');
  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as VerifiedSessionUser;
    if (!parsed.userId || !parsed.role || !parsed.exp || parsed.exp < Date.now()) {
      return null;
    }
    // Verify account still exists & role matches current server store
    const accounts = loadServerAccounts();
    const current = accounts.find((acc) => acc.id === parsed.userId);
    if (!current) return null;
    return {
      userId: current.id,
      username: current.username,
      displayName: current.displayName,
      role: current.role,
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function authenticateServerAccount(
  identifier: string,
  password: string
): { ok: true; account: ServerStudioAccount; token: string } | { ok: false; message: string } {
  const cleanId = identifier.trim().toLowerCase();
  const cleanPass = password.trim();
  if (!cleanId || !cleanPass) {
    return { ok: false, message: 'Vui lòng nhập đầy đủ tài khoản và mật khẩu.' };
  }
  const accounts = loadServerAccounts();
  const matched = accounts.find((a) => a.username.toLowerCase() === cleanId);
  if (!matched || !verifyPasswordScrypt(cleanPass, matched.salt, matched.passwordHash)) {
    return { ok: false, message: 'Tài khoản hoặc mật khẩu chưa chính xác.' };
  }
  return { ok: true, account: matched, token: signSessionToken(matched) };
}

export function authenticateServerAdminPin(
  pin: string,
  operatorName?: string
): { ok: true; account: ServerStudioAccount; token: string } | { ok: false; message: string } {
  const cleanPin = pin.trim();
  if (!cleanPin) {
    return { ok: false, message: 'Vui lòng nhập mã PIN quản trị.' };
  }
  const accounts = loadServerAccounts();
  for (const acc of accounts) {
    if (acc.role !== 'admin') continue;
    if (verifyPasswordScrypt(cleanPin, acc.salt, acc.passwordHash)) {
      const effectiveAcc: ServerStudioAccount =
        operatorName && operatorName.trim()
          ? { ...acc, displayName: operatorName.trim() }
          : acc;
      return { ok: true, account: effectiveAcc, token: signSessionToken(effectiveAcc) };
    }
  }
  return { ok: false, message: 'Mã PIN quản trị chưa chính xác.' };
}

export function registerServerMemberAccount(
  username: string,
  displayName: string,
  password: string
): { ok: true; account: ServerStudioAccount; token: string } | { ok: false; message: string } {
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

  const accounts = loadServerAccounts();
  if (accounts.some((a) => a.username.toLowerCase() === cleanUsername)) {
    return { ok: false, message: 'Tên đăng nhập này đã tồn tại.' };
  }

  const now = Date.now();
  const salt = crypto.randomBytes(16).toString('hex');
  const created: ServerStudioAccount = {
    id: `acc_${crypto.randomUUID().slice(0, 12)}`,
    username: cleanUsername,
    displayName: cleanDisplay,
    role: 'editor',
    salt,
    passwordHash: hashPasswordScrypt(cleanPass, salt),
    hashAlgo: 'scrypt',
    createdAt: now,
    updatedAt: now,
  };
  saveServerAccounts([...accounts, created]);
  return { ok: true, account: created, token: signSessionToken(created) };
}

export function changeServerOwnPassword(
  userId: string,
  currentPassword: string,
  newPassword: string
): { ok: boolean; message?: string } {
  if (newPassword.trim().length < 4) {
    return { ok: false, message: 'Mật khẩu mới cần tối thiểu 4 ký tự.' };
  }
  const accounts = loadServerAccounts();
  const idx = accounts.findIndex((a) => a.id === userId);
  if (idx === -1) {
    return { ok: false, message: 'Không tìm thấy tài khoản hiện tại.' };
  }
  const acc = accounts[idx];
  if (!verifyPasswordScrypt(currentPassword.trim(), acc.salt, acc.passwordHash)) {
    return { ok: false, message: 'Mật khẩu hiện tại không đúng.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const next = [...accounts];
  next[idx] = {
    ...acc,
    salt,
    passwordHash: hashPasswordScrypt(newPassword.trim(), salt),
    updatedAt: Date.now(),
  };
  saveServerAccounts(next);
  return { ok: true };
}

export function listServerAccountsPublic(): ServerStudioAccountPublic[] {
  return loadServerAccounts().map(({ id, username, displayName, role, createdAt, updatedAt }) => ({
    id,
    username,
    displayName,
    role,
    createdAt,
    updatedAt,
  }));
}

export function adminUpsertServerAccount(input: {
  id?: string;
  username: string;
  displayName: string;
  role: ServerStudioRole;
  password?: string;
}): { ok: boolean; message?: string } {
  const cleanUsername = input.username.trim().toLowerCase();
  const cleanDisplay = input.displayName.trim();
  if (cleanUsername.length < 3 || !/^[a-z0-9._@-]+$/.test(cleanUsername)) {
    return {
      ok: false,
      message: 'Tên đăng nhập tối thiểu 3 ký tự (chữ thường, số, ., _, -, @).',
    };
  }
  if (!cleanDisplay) {
    return { ok: false, message: 'Vui lòng nhập tên hiển thị.' };
  }
  if (input.role !== 'admin' && input.role !== 'editor') {
    return { ok: false, message: 'Vai trò không hợp lệ.' };
  }

  const accounts = loadServerAccounts();
  const existingIdx = input.id ? accounts.findIndex((a) => a.id === input.id) : -1;
  const duplicate = accounts.find(
    (a) => a.username.toLowerCase() === cleanUsername && a.id !== input.id
  );
  if (duplicate) {
    return { ok: false, message: 'Tên đăng nhập này đã được sử dụng.' };
  }

  const now = Date.now();
  if (existingIdx >= 0) {
    const prev = accounts[existingIdx];
    const adminCount = accounts.filter((a) => a.role === 'admin').length;
    if (prev.role === 'admin' && input.role !== 'admin' && adminCount <= 1) {
      return { ok: false, message: 'Cần giữ ít nhất 1 tài khoản Admin.' };
    }
    let salt = prev.salt;
    let passwordHash = prev.passwordHash;
    if (input.password && input.password.trim().length > 0) {
      if (input.password.trim().length < 4) {
        return { ok: false, message: 'Mật khẩu mới cần tối thiểu 4 ký tự.' };
      }
      salt = crypto.randomBytes(16).toString('hex');
      passwordHash = hashPasswordScrypt(input.password.trim(), salt);
    }
    const next = [...accounts];
    next[existingIdx] = {
      ...prev,
      username: cleanUsername,
      displayName: cleanDisplay,
      role: input.role,
      salt,
      passwordHash,
      updatedAt: now,
    };
    saveServerAccounts(next);
    return { ok: true };
  }

  const cleanPass = (input.password || '').trim();
  if (cleanPass.length < 4) {
    return { ok: false, message: 'Mật khẩu cần tối thiểu 4 ký tự.' };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const created: ServerStudioAccount = {
    id: `acc_${crypto.randomUUID().slice(0, 12)}`,
    username: cleanUsername,
    displayName: cleanDisplay,
    role: input.role,
    salt,
    passwordHash: hashPasswordScrypt(cleanPass, salt),
    hashAlgo: 'scrypt',
    createdAt: now,
    updatedAt: now,
  };
  saveServerAccounts([...accounts, created]);
  return { ok: true };
}

export function adminDeleteServerAccount(
  accountId: string,
  actingUserId: string
): { ok: boolean; message?: string } {
  const accounts = loadServerAccounts();
  const target = accounts.find((a) => a.id === accountId);
  if (!target) {
    return { ok: false, message: 'Không tìm thấy tài khoản.' };
  }
  if (target.id === actingUserId) {
    return { ok: false, message: 'Không thể xóa tài khoản đang đăng nhập.' };
  }
  const adminCount = accounts.filter((a) => a.role === 'admin').length;
  if (target.role === 'admin' && adminCount <= 1) {
    return { ok: false, message: 'Không thể xóa tài khoản Admin duy nhất.' };
  }
  saveServerAccounts(accounts.filter((a) => a.id !== accountId));
  return { ok: true };
}
