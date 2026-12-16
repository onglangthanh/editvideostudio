import type { StreamTargetChunk } from 'mediabunny';

const OPFS_EXPORT_DIR = 'tl_exports';

export interface OpfsSupportInfo {
  available: boolean;
  syncAccessHandle: boolean;
}

export interface StorageQuotaCheck {
  ok: boolean;
  availableBytes?: number;
  quotaBytes?: number;
  usageBytes?: number;
}

interface FileSystemSyncAccessHandleLike {
  write(data: BufferSource, options?: { at?: number }): number;
  flush(): void;
  close(): void;
  truncate?(newSize: number): void;
  getSize?(): number;
}

type WorkerFileHandleWithSync = Omit<FileSystemFileHandle, 'createSyncAccessHandle'> & {
  createSyncAccessHandle?: () => Promise<FileSystemSyncAccessHandleLike>;
};

export function checkOpfsWritableSupport(): OpfsSupportInfo {
  const hasDir =
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function';

  if (!hasDir) {
    return { available: false, syncAccessHandle: false };
  }

  // createSyncAccessHandle exists inside DedicatedWorkerGlobalScope on Chromium/Firefox/Safari 16.4+
  const inWorker =
    typeof WorkerGlobalScope !== 'undefined' &&
    typeof self !== 'undefined' &&
    self instanceof WorkerGlobalScope;

  const hasSyncProto =
    typeof FileSystemFileHandle !== 'undefined' &&
    typeof (FileSystemFileHandle.prototype as unknown as { createSyncAccessHandle?: unknown })
      .createSyncAccessHandle === 'function';

  return {
    available: true,
    syncAccessHandle: inWorker && hasSyncProto,
  };
}

export async function checkAvailableStorageBytes(
  requiredBytes: number
): Promise<StorageQuotaCheck> {
  if (
    typeof navigator === 'undefined' ||
    typeof navigator.storage?.estimate !== 'function'
  ) {
    return { ok: true };
  }

  try {
    const est = await navigator.storage.estimate();
    const quota = est.quota;
    const usage = est.usage ?? 0;
    if (typeof quota === 'number' && quota > 0) {
      const available = Math.max(0, quota - usage);
      // Leave at least 32 MB safety cushion
      const neededWithCushion = requiredBytes + 32 * 1024 * 1024;
      return {
        ok: available >= neededWithCushion,
        availableBytes: available,
        quotaBytes: quota,
        usageBytes: usage,
      };
    }
  } catch {
    // Ignore estimate failure on restricted origins
  }
  return { ok: true };
}

async function getExportsDirectory(create: boolean): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle(OPFS_EXPORT_DIR, { create });
}

export interface OpfsExportWriteTarget {
  fileName: string;
  writable: WritableStream<StreamTargetChunk>;
  flushAndClose: () => Promise<void>;
  abortAndDelete: () => Promise<void>;
}

/**
 * Opens an OPFS streaming file target for Mediabunny StreamTarget (inside Web Worker).
 * Uses FileSystemSyncAccessHandle when available for fast non-monotonic writes
 * required by MP4 fastStart: 'reserve', falling back to FileSystemWritableFileStream.
 */
export async function createOpfsExportTarget(
  jobId: string
): Promise<OpfsExportWriteTarget> {
  const dir = await getExportsDirectory(true);
  const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `export_${safeId}_${Date.now().toString(36)}.mp4`;
  const fileHandle = (await dir.getFileHandle(fileName, {
    create: true,
  })) as WorkerFileHandleWithSync;

  let syncHandle: FileSystemSyncAccessHandleLike | null = null;
  let writableStream: FileSystemWritableFileStream | null = null;
  let closed = false;
  let deleted = false;

  if (typeof fileHandle.createSyncAccessHandle === 'function') {
    try {
      syncHandle = await fileHandle.createSyncAccessHandle();
    } catch {
      syncHandle = null;
    }
  }

  if (!syncHandle) {
    writableStream = await fileHandle.createWritable({ keepExistingData: false });
  }

  const closeHandles = async () => {
    if (closed) return;
    closed = true;
    if (syncHandle) {
      try {
        syncHandle.flush();
      } catch {
        // ignore
      }
      try {
        syncHandle.close();
      } catch {
        // ignore
      }
      syncHandle = null;
    }
    if (writableStream) {
      try {
        await writableStream.close();
      } catch {
        // ignore
      }
      writableStream = null;
    }
  };

  const abortAndDelete = async () => {
    await closeHandles();
    if (deleted) return;
    deleted = true;
    try {
      await dir.removeEntry(fileName);
    } catch {
      // ignore
    }
  };

  const writable = new WritableStream<StreamTargetChunk>({
    async write(chunk) {
      if (chunk.type !== 'write') return;
      if (syncHandle) {
        syncHandle.write(chunk.data, { at: chunk.position });
      } else if (writableStream) {
        await writableStream.write({
          type: 'write',
          position: chunk.position,
          data: chunk.data,
        });
      } else {
        throw new Error('OPFS handle đã đóng trước khi ghi xong dữ liệu.');
      }
    },
    async close() {
      await closeHandles();
    },
    async abort() {
      await abortAndDelete();
    },
  });

  return {
    fileName,
    writable,
    flushAndClose: closeHandles,
    abortAndDelete,
  };
}

/**
 * Reads a completed export file from OPFS as a disk-backed File object (no RAM copy).
 */
export async function readOpfsExportFile(fileName: string): Promise<File> {
  const dir = await getExportsDirectory(false);
  const handle = await dir.getFileHandle(fileName);
  return handle.getFile();
}

/**
 * Persists an arbitrary Blob (e.g. FFmpeg fallback output) into OPFS so RAM can be freed.
 */
export async function writeBlobToOpfsFile(
  jobId: string,
  blob: Blob
): Promise<string | null> {
  const { available } = checkOpfsWritableSupport();
  if (!available) return null;
  try {
    const dir = await getExportsDirectory(true);
    const safeId = jobId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `batch_${safeId}_${Date.now().toString(36)}.mp4`;
    const handle = await dir.getFileHandle(fileName, { create: true });
    const writable = await handle.createWritable({ keepExistingData: false });
    await writable.write(blob);
    await writable.close();
    return fileName;
  } catch {
    return null;
  }
}

export async function deleteOpfsExportFile(fileName: string): Promise<void> {
  if (!fileName) return;
  try {
    const dir = await getExportsDirectory(false);
    await dir.removeEntry(fileName);
  } catch {
    // ignore missing dir/entry
  }
}

export async function cleanupStaleOpfsExports(maxAgeMs = 60 * 60 * 1000): Promise<void> {
  const { available } = checkOpfsWritableSupport();
  if (!available) return;
  try {
    const dir = await getExportsDirectory(false);
    const now = Date.now();
    const entries = (dir as unknown as {
      entries: () => AsyncIterableIterator<[string, FileSystemHandle]>;
    }).entries?.();
    if (!entries) return;

    for await (const [name, handle] of entries) {
      if (handle.kind !== 'file') continue;
      try {
        const file = await (handle as FileSystemFileHandle).getFile();
        const effectiveAge =
          name.startsWith('batch_') || name.startsWith('export_batch_')
            ? Math.max(maxAgeMs, 12 * 60 * 60 * 1000)
            : maxAgeMs;
        if (now - file.lastModified > effectiveAge) {
          await dir.removeEntry(name);
        }
      } catch {
        // ignore individual entry errors
      }
    }
  } catch {
    // OPFS dir may not exist yet
  }
}
