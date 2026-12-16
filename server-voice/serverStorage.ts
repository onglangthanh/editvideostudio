import fs from 'fs';
import os from 'os';
import path from 'path';

let cachedRootDataDir: string | null = null;

/**
 * Resolves a writable data directory for server JSON/audio stores.
 * Uses `<cwd>/.data` in persistent Node runtimes (AI Studio / local dev)
 * and falls back to `os.tmpdir()/thienlinh-studio-data` on read-only
 * serverless filesystems such as Vercel.
 */
export function getServerDataRootDir(): string {
  if (cachedRootDataDir) return cachedRootDataDir;

  const isVercel = process.env.VERCEL === '1' || Boolean(process.env.VERCEL_ENV);
  const preferred = path.resolve(process.cwd(), '.data');

  if (!isVercel) {
    try {
      if (!fs.existsSync(preferred)) {
        fs.mkdirSync(preferred, { recursive: true });
      }
      fs.accessSync(preferred, fs.constants.W_OK);
      cachedRootDataDir = preferred;
      return cachedRootDataDir;
    } catch {
      // Fall back to OS temp directory when filesystem is read-only
    }
  }

  const tmpDir = path.resolve(os.tmpdir(), 'thienlinh-studio-data');
  try {
    if (!fs.existsSync(tmpDir)) {
      fs.mkdirSync(tmpDir, { recursive: true });
    }
  } catch {
    // Ignore directory creation failure; callers keep in-memory fallbacks
  }
  cachedRootDataDir = tmpDir;
  return cachedRootDataDir;
}
