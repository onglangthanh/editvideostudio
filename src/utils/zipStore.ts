// Zero-compression (STORE method 0) ZIP archive builder designed for large MP4 batches.
// Computes CRC-32 by streaming 2 MB chunks from disk-backed File/Blob handles and assembles
// the final ZIP Blob directly from Blob/File parts so multi-hundred-MB MP4 batches stay out of JS RAM.

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function updateCrc32(crc: number, bytes: Uint8Array): number {
  let c = crc >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC32_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return c >>> 0;
}

export async function computeBlobCrc32(
  blob: Blob,
  onProgress?: (bytesRead: number, totalBytes: number) => void
): Promise<number> {
  const chunkSize = 2 * 1024 * 1024; // 2 MB streaming chunks
  let crc = 0xffffffff;
  let offset = 0;
  while (offset < blob.size) {
    const end = Math.min(blob.size, offset + chunkSize);
    const buf = await blob.slice(offset, end).arrayBuffer();
    crc = updateCrc32(crc, new Uint8Array(buf));
    offset = end;
    onProgress?.(offset, blob.size);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): { dosTime: number; dosDate: number } {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const mins = date.getMinutes();
  const secs = Math.floor(date.getSeconds() / 2);

  const dosTime = ((hours & 0x1f) << 11) | ((mins & 0x3f) << 5) | (secs & 0x1f);
  const dosDate = (((year - 1980) & 0x7f) << 9) | ((month & 0x0f) << 5) | (day & 0x1f);
  return { dosTime, dosDate };
}

export interface ZipStoreEntryInput {
  filename: string;
  blob: Blob;
  crc32?: number;
  modifiedAt?: Date;
}

export interface ZipBuildResult {
  blob: Blob;
  totalBytes: number;
  entryCount: number;
}

/**
 * Packages multiple Blobs/OPFS Files into a single uncompressed (STORE) ZIP Blob.
 * Keeps peak JS heap memory minimal regardless of total archive size.
 */
export async function buildZipStoreArchive(
  entries: ZipStoreEntryInput[],
  onProgress?: (completedEntries: number, totalEntries: number, currentName: string) => void
): Promise<ZipBuildResult> {
  const encoder = new TextEncoder();
  const parts: BlobPart[] = [];
  const centralHeaders: ArrayBuffer[] = [];
  const usedNames = new Set<string>();

  let offset = 0;
  let centralDirSize = 0;

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    onProgress?.(i, entries.length, entry.filename);

    // Ensure unique filenames inside archive
    let cleanName = entry.filename.replace(/[\\/]+/g, '_').trim() || `video_${i + 1}.mp4`;
    if (usedNames.has(cleanName)) {
      const dot = cleanName.lastIndexOf('.');
      const stem = dot > 0 ? cleanName.slice(0, dot) : cleanName;
      const ext = dot > 0 ? cleanName.slice(dot) : '';
      let suffix = 2;
      while (usedNames.has(`${stem}_${suffix}${ext}`)) suffix++;
      cleanName = `${stem}_${suffix}${ext}`;
    }
    usedNames.add(cleanName);

    const nameBytes = encoder.encode(cleanName);
    const size = entry.blob.size;
    const crc = entry.crc32 !== undefined ? entry.crc32 : await computeBlobCrc32(entry.blob);
    const { dosTime, dosDate } = toDosTimeDate(entry.modifiedAt ?? new Date());

    // Local File Header (30 bytes + filename)
    const localBuf = new ArrayBuffer(30 + nameBytes.length);
    const localHeader = new Uint8Array(localBuf);
    const lv = new DataView(localBuf);
    lv.setUint32(0, 0x04034b50, true); // signature
    lv.setUint16(4, 20, true); // version needed (2.0)
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // compression method: 0 = STORE
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc >>> 0, true);
    lv.setUint32(18, size >>> 0, true);
    lv.setUint32(22, size >>> 0, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true); // extra length
    localHeader.set(nameBytes, 30);

    parts.push(localBuf);
    parts.push(entry.blob);

    // Central Directory File Header (46 bytes + filename)
    const cdBuf = new ArrayBuffer(46 + nameBytes.length);
    const cdHeader = new Uint8Array(cdBuf);
    const cv = new DataView(cdBuf);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // version made by
    cv.setUint16(6, 20, true); // version needed
    cv.setUint16(8, 0x0800, true); // UTF-8 flag
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc >>> 0, true);
    cv.setUint32(20, size >>> 0, true);
    cv.setUint32(24, size >>> 0, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true); // extra length
    cv.setUint16(32, 0, true); // comment length
    cv.setUint16(34, 0, true); // disk number start
    cv.setUint16(36, 0, true); // internal attrs
    cv.setUint32(38, 0, true); // external attrs
    cv.setUint32(42, offset >>> 0, true); // relative offset of local header
    cdHeader.set(nameBytes, 46);

    centralHeaders.push(cdBuf);
    centralDirSize += cdHeader.length;
    offset += localHeader.length + size;
  }

  for (const cd of centralHeaders) {
    parts.push(cd);
  }

  // End of Central Directory Record (22 bytes)
  const eocdBuf = new ArrayBuffer(22);
  const ev = new DataView(eocdBuf);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralDirSize >>> 0, true);
  ev.setUint32(16, offset >>> 0, true);
  ev.setUint16(20, 0, true);
  parts.push(eocdBuf);

  const archiveBlob = new Blob(parts, { type: 'application/zip' });
  onProgress?.(entries.length, entries.length, 'Hoàn tất đóng gói ZIP');

  return {
    blob: archiveBlob,
    totalBytes: archiveBlob.size,
    entryCount: entries.length,
  };
}
