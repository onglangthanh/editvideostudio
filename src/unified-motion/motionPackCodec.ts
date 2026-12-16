import {
  CompatibilityReport,
  UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
  UniversalMotionTemplate,
  UniversalTargetModule,
} from './universalTypes';
import { validateAndMigrateUniversalTemplate } from './universalValidator';

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Pure TypeScript PKZIP builder (STORE method 0) — works cleanly in every browser & worker
 * for both `.motionpack` bundles and transparent PNG sequence archives.
 */
export function buildZipArchive(entries: ZipEntryInput[]): Blob {
  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = computeCrc32(data);

    // Local file header (30 bytes + filename)
    const lh = new ArrayBuffer(30 + nameBytes.length);
    const lv = new DataView(lh);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    lv.setUint16(8, 0, true); // STORE
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(lh, 30).set(nameBytes);

    localParts.push(new Uint8Array(lh), data);

    // Central directory header (46 bytes + filename)
    const ch = new ArrayBuffer(46 + nameBytes.length);
    const cv = new DataView(ch);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true); // STORE
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(ch, 46).set(nameBytes);

    centralParts.push(new Uint8Array(ch));
    offset += 30 + nameBytes.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new ArrayBuffer(22);
  const ev = new DataView(eocd);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  return new Blob(
    [
      ...localParts.map((u) => new Uint8Array(u)),
      ...centralParts.map((u) => new Uint8Array(u)),
      new Uint8Array(eocd),
    ],
    { type: 'application/zip' }
  );
}

async function inflateRawBytes(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Trình duyệt không hỗ trợ giải nén deflate-raw.');
  }
  const stream = new Blob([new Uint8Array(compressed)])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  return new Uint8Array(buf);
}

export async function readZipArchive(buffer: ArrayBuffer): Promise<Map<string, Uint8Array>> {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);
  const decoder = new TextDecoder();
  const out = new Map<string, Uint8Array>();

  // Locate EOCD signature 0x06054b50 from end
  let eocdOffset = -1;
  for (let i = Math.max(0, bytes.length - 65558); i <= bytes.length - 22; i++) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('File .motionpack không đúng chuẩn ZIP archive.');
  }

  const cdCount = view.getUint16(eocdOffset + 10, true);
  let cdCursor = view.getUint32(eocdOffset + 16, true);

  for (let i = 0; i < cdCount; i++) {
    if (cdCursor + 46 > bytes.length || view.getUint32(cdCursor, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(cdCursor + 10, true);
    const compSize = view.getUint32(cdCursor + 20, true);
    const nameLen = view.getUint16(cdCursor + 28, true);
    const extraLen = view.getUint16(cdCursor + 30, true);
    const commentLen = view.getUint16(cdCursor + 32, true);
    const localOffset = view.getUint32(cdCursor + 42, true);
    const fileName = decoder.decode(bytes.subarray(cdCursor + 46, cdCursor + 46 + nameLen));

    cdCursor += 46 + nameLen + extraLen + commentLen;

    if (localOffset + 30 > bytes.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      continue;
    }
    const lhNameLen = view.getUint16(localOffset + 26, true);
    const lhExtraLen = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + compSize);

    if (method === 0) {
      out.set(fileName, rawSlice);
    } else if (method === 8) {
      out.set(fileName, await inflateRawBytes(rawSlice));
    }
  }

  return out;
}

function dataUrlToUint8Array(dataUrl: string): { bytes: Uint8Array; mimeType: string; ext: string } | null {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1] || 'application/octet-stream';
  const b64 = match[2];
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  const ext = mimeType.includes('svg')
    ? 'svg'
    : mimeType.includes('webp')
      ? 'webp'
      : mimeType.includes('jpeg') || mimeType.includes('jpg')
        ? 'jpg'
        : 'png';
  return { bytes, mimeType, ext };
}

function uint8ArrayToDataUrl(bytes: Uint8Array, mimeType: string): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mimeType};base64,${btoa(bin)}`;
}

export function exportUniversalTemplateJsonBlob(template: UniversalMotionTemplate): Blob {
  const payload = JSON.stringify(template, null, 2);
  return new Blob([payload], { type: 'application/json;charset=utf-8' });
}

export async function exportMotionPackBlob(
  template: UniversalMotionTemplate,
  previewPngBlob?: Blob | null
): Promise<Blob> {
  const encoder = new TextEncoder();
  const cloned = JSON.parse(JSON.stringify(template)) as UniversalMotionTemplate;
  const entries: ZipEntryInput[] = [];
  const bundleAssetMap: Record<string, { mimeType: string; path: string }> = {};

  let assetIdx = 0;
  const packDataUri = (uri: string | undefined, hint: string): string | undefined => {
    if (!uri || !uri.startsWith('data:')) return uri;
    const parsed = dataUrlToUint8Array(uri);
    if (!parsed) return uri;
    assetIdx += 1;
    const safeHint = hint.replace(/[^a-z0-9_-]+/gi, '_').slice(0, 28) || `asset_${assetIdx}`;
    const bundlePath = `assets/${assetIdx}_${safeHint}.${parsed.ext}`;
    entries.push({ name: bundlePath, data: parsed.bytes });
    bundleAssetMap[bundlePath] = { mimeType: parsed.mimeType, path: bundlePath };
    return `motionpack://${bundlePath}`;
  };

  for (const l of cloned.layers) {
    if (l.properties.style.imageSrc) {
      l.properties.style.imageSrc = packDataUri(l.properties.style.imageSrc, l.name);
    }
  }
  for (const f of cloned.editableFields) {
    if ((f.type === 'logo' || f.type === 'image') && f.defaultValue) {
      f.defaultValue = packDataUri(f.defaultValue, f.key) || '';
    }
  }
  for (const a of cloned.assets) {
    if (a.uri.startsWith('data:')) {
      const packed = packDataUri(a.uri, a.id);
      if (packed) {
        a.bundlePath = packed.replace('motionpack://', '');
        a.uri = packed;
      }
    }
  }

  if (previewPngBlob) {
    const previewBytes = new Uint8Array(await previewPngBlob.arrayBuffer());
    entries.push({ name: 'preview.png', data: previewBytes });
    cloned.preview.bundlePreviewPath = 'preview.png';
  }

  const manifest = {
    format: 'thienlinh_motionpack',
    schemaVersion: UNIVERSAL_TEMPLATE_SCHEMA_VERSION,
    templateId: cloned.metadata.id,
    name: cloned.metadata.name,
    kind: cloned.kind,
    exportedAt: new Date().toISOString(),
    bundledAssets: bundleAssetMap,
  };

  entries.push({
    name: 'manifest.json',
    data: encoder.encode(JSON.stringify(manifest, null, 2)),
  });
  entries.push({
    name: 'template.json',
    data: encoder.encode(JSON.stringify(cloned, null, 2)),
  });
  entries.push({
    name: 'compatibility.json',
    data: encoder.encode(JSON.stringify(cloned.compatibility, null, 2)),
  });

  return buildZipArchive(entries);
}

export interface ImportedTemplatePackageResult {
  template: UniversalMotionTemplate | null;
  report: CompatibilityReport;
  sourceFileName: string;
  format: 'json' | 'motionpack';
}

export async function parseImportedUniversalTemplateFile(
  file: File,
  targetModule: UniversalTargetModule = 'motion_title'
): Promise<ImportedTemplatePackageResult> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  const isZip =
    file.name.toLowerCase().endsWith('.motionpack') ||
    file.name.toLowerCase().endsWith('.zip') ||
    (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b);

  if (isZip) {
    try {
      const archive = await readZipArchive(buf);
      const tplBytes = archive.get('template.json');
      if (!tplBytes) {
        return {
          template: null,
          sourceFileName: file.name,
          format: 'motionpack',
          report: {
            valid: false,
            canImport: false,
            schemaVersion: 'unknown',
            sourceKind: 'motion_title',
            targetModule,
            missingAssets: [],
            missingFonts: [],
            unsupportedFeatures: [],
            issues: [
              {
                severity: 'error',
                code: 'MISSING_TEMPLATE_JSON',
                message: 'Gói .motionpack thiếu tệp template.json bên trong.',
              },
            ],
            summaryLabel: 'Gói .motionpack không hợp lệ',
          },
        };
      }

      const manifestBytes = archive.get('manifest.json');
      const manifest = manifestBytes
        ? (JSON.parse(new TextDecoder().decode(manifestBytes)) as {
            bundledAssets?: Record<string, { mimeType?: string }>;
          })
        : {};

      const parsedRaw = JSON.parse(new TextDecoder().decode(tplBytes)) as UniversalMotionTemplate;

      const rehydrateUri = (uri: string | undefined): string | undefined => {
        if (!uri || !uri.startsWith('motionpack://')) return uri;
        const rel = uri.replace('motionpack://', '');
        const assetBytes = archive.get(rel);
        if (!assetBytes) return '';
        const mime =
          manifest.bundledAssets?.[rel]?.mimeType ||
          (rel.endsWith('.svg')
            ? 'image/svg+xml'
            : rel.endsWith('.jpg')
              ? 'image/jpeg'
              : 'image/png');
        return uint8ArrayToDataUrl(assetBytes, mime);
      };

      if (Array.isArray(parsedRaw.layers)) {
        for (const l of parsedRaw.layers) {
          if (l.properties?.style?.imageSrc) {
            l.properties.style.imageSrc = rehydrateUri(l.properties.style.imageSrc);
          }
        }
      }
      if (Array.isArray(parsedRaw.editableFields)) {
        for (const f of parsedRaw.editableFields) {
          if ((f.type === 'logo' || f.type === 'image') && f.defaultValue) {
            f.defaultValue = rehydrateUri(f.defaultValue) || '';
          }
        }
      }
      if (Array.isArray(parsedRaw.assets)) {
        for (const a of parsedRaw.assets) {
          if (a.uri?.startsWith('motionpack://')) {
            a.uri = rehydrateUri(a.uri) || '';
          }
        }
      }
      const previewBytes = archive.get('preview.png');
      if (previewBytes && parsedRaw.preview) {
        parsedRaw.preview.thumbnailDataUrl = uint8ArrayToDataUrl(previewBytes, 'image/png');
      }

      const validated = validateAndMigrateUniversalTemplate(parsedRaw, targetModule);
      return {
        ...validated,
        sourceFileName: file.name,
        format: 'motionpack',
      };
    } catch (err) {
      return {
        template: null,
        sourceFileName: file.name,
        format: 'motionpack',
        report: {
          valid: false,
          canImport: false,
          schemaVersion: 'unknown',
          sourceKind: 'motion_title',
          targetModule,
          missingAssets: [],
          missingFonts: [],
          unsupportedFeatures: [],
          issues: [
            {
              severity: 'error',
              code: 'MOTIONPACK_PARSE_ERROR',
              message: err instanceof Error ? err.message : 'Không thể giải nén file .motionpack.',
            },
          ],
          summaryLabel: 'Lỗi giải nén .motionpack',
        },
      };
    }
  }

  try {
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text) as unknown;
    const validated = validateAndMigrateUniversalTemplate(parsed, targetModule);
    return {
      ...validated,
      sourceFileName: file.name,
      format: 'json',
    };
  } catch (err) {
    return {
      template: null,
      sourceFileName: file.name,
      format: 'json',
      report: {
        valid: false,
        canImport: false,
        schemaVersion: 'unknown',
        sourceKind: 'motion_title',
        targetModule,
        missingAssets: [],
        missingFonts: [],
        unsupportedFeatures: [],
        issues: [
          {
            severity: 'error',
            code: 'JSON_PARSE_ERROR',
            message: err instanceof Error ? err.message : 'Không thể đọc tệp JSON.',
          },
        ],
        summaryLabel: 'JSON không hợp lệ',
      },
    };
  }
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
