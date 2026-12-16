import { BrandAssetItem } from '../types/template';

const registeredFontIds = new Map<string, FontFace>();
const registeredFamilyNames = new Set<string>();
const registeredFontBuffers = new Map<string, { family: string; buffer: ArrayBuffer }>();
const listeners = new Set<() => void>();

import { getAllCuratedFontFamilies } from '../motion-title-studio/engine/fontLibrary';

export const DEFAULT_STUDIO_FONTS: string[] = getAllCuratedFontFamilies();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore listener errors
    }
  });
}

export function deriveFontFamilyName(fileName: string): string {
  const withoutExt = fileName.replace(/\.(ttf|otf|woff2?|eot)$/i, '');
  const cleaned = withoutExt
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || 'Custom Brand Font';
}

export function detectFontFormat(fileName: string): string {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.woff2')) return 'WOFF2';
  if (lower.endsWith('.woff')) return 'WOFF';
  if (lower.endsWith('.otf')) return 'OTF';
  if (lower.endsWith('.ttf')) return 'TTF';
  return 'FONT';
}

export async function registerBrandFontAsset(
  asset: BrandAssetItem,
  silent = false
): Promise<string | null> {
  if (asset.mediaType !== 'font' || !asset.blob || asset.blob.size === 0) return null;
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') {
    return asset.fontFamily || deriveFontFamilyName(asset.name);
  }

  const family = (asset.fontFamily || deriveFontFamilyName(asset.name)).replace(/["']/g, '');
  if (registeredFontIds.has(asset.id)) {
    return family;
  }

  try {
    const buffer = await asset.blob.arrayBuffer();
    const bufferCopy = buffer.slice(0);
    const face = new FontFace(family, buffer);
    const loadedFace = await face.load();
    document.fonts.add(loadedFace);
    registeredFontIds.set(asset.id, loadedFace);
    registeredFamilyNames.add(family);
    registeredFontBuffers.set(asset.id, { family, buffer: bufferCopy });
    if (!silent) {
      notifyListeners();
    }
    return family;
  } catch {
    return null;
  }
}

export async function verifyAndRegisterBrandFont(
  asset: BrandAssetItem
): Promise<{ ok: boolean; family: string; error?: string }> {
  const fallbackFamily = (asset.fontFamily || deriveFontFamilyName(asset.name)).replace(/["']/g, '');
  if (asset.name.toLowerCase().endsWith('.eot')) {
    return {
      ok: false,
      family: fallbackFamily,
      error: `Định dạng "${asset.name}" (.eot) không được trình duyệt hỗ trợ. Vui lòng dùng .TTF, .OTF, .WOFF hoặc .WOFF2.`,
    };
  }
  if (!asset.blob || asset.blob.size === 0) {
    return {
      ok: false,
      family: fallbackFamily,
      error: `Tệp font "${asset.name}" bị rỗng (0 byte).`,
    };
  }
  const family = await registerBrandFontAsset(asset);
  if (!family) {
    return {
      ok: false,
      family: fallbackFamily,
      error: `Không thể nạp font "${asset.name}". Tệp font có thể bị hỏng hoặc sai định dạng (.TTF, .OTF, .WOFF, .WOFF2).`,
    };
  }
  return { ok: true, family };
}

export function unregisterBrandFontAsset(assetId: string, fontFamily?: string): void {
  const face = registeredFontIds.get(assetId);
  if (face && typeof document !== 'undefined' && document.fonts) {
    try {
      document.fonts.delete(face);
    } catch {
      // ignore
    }
    registeredFontIds.delete(assetId);
  }
  registeredFontBuffers.delete(assetId);
  if (fontFamily) {
    const stillUsed = Array.from(registeredFontIds.values()).some(
      (f) => f.family.replace(/["']/g, '') === fontFamily
    );
    if (!stillUsed) {
      registeredFamilyNames.delete(fontFamily);
    }
  }
  notifyListeners();
}

export async function registerBrandFontAssetsBatch(assets: BrandAssetItem[]): Promise<void> {
  const fonts = assets.filter((a) => a.mediaType === 'font');
  if (fonts.length === 0) return;
  const loaded = await Promise.all(fonts.map((f) => registerBrandFontAsset(f, true)));
  if (loaded.some(Boolean)) {
    notifyListeners();
  }
}

export function getRegisteredBrandFontFamilies(): string[] {
  return Array.from(registeredFamilyNames);
}

export function getCachedBrandFontBuffers(): Array<{ family: string; buffer: ArrayBuffer }> {
  return Array.from(registeredFontBuffers.values()).map((entry) => ({
    family: entry.family,
    buffer: entry.buffer.slice(0),
  }));
}

export function getMergedAvailableFonts(extraFonts: string[] = []): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const f of [...DEFAULT_STUDIO_FONTS, ...registeredFamilyNames, ...extraFonts]) {
    const trimmed = f.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

export function subscribeBrandFonts(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
