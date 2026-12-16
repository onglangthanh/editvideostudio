import { ColorAdjustments } from '../types/studio';
import { CubeLutAsset, DEFAULT_COLOR_ADJUSTMENTS } from '../types/template';
import {
  WebGLColorPipeline,
  cubeLutToPayload,
  hasActiveColorTransform,
  sampleCubeLutCpu,
} from './colorProcessor';
import { createBuiltInWarmWoodLut } from './cubeLutParser';

export interface BuiltInLutPresetMeta {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  swatchColors: [string, string, string];
  isIdentity?: boolean;
}

export const SIMPLE_LUT_PRESETS_META: BuiltInLutPresetMeta[] = [
  {
    id: 'lut_preset_original',
    label: 'Original',
    shortLabel: 'Original',
    description: 'Màu gốc tự nhiên của video nguồn',
    swatchColors: ['#6E7068', '#98998E', '#C9C8BE'],
    isIdentity: true,
  },
  {
    id: 'lut_preset_warm',
    label: 'Warm',
    shortLabel: 'Warm',
    description: 'Ấm áp, nổi bật sắc vàng gỗ và ánh nắng dịu',
    swatchColors: ['#7C5230', '#BC8A54', '#E8C587'],
  },
  {
    id: 'lut_preset_cinematic',
    label: 'Cinematic',
    shortLabel: 'Cinematic',
    description: 'Tương phản điện ảnh, vùng tối xanh trầm, da ấm nét',
    swatchColors: ['#1E3A46', '#7A6347', '#E0B27A'],
  },
  {
    id: 'lut_preset_film',
    label: 'Film',
    shortLabel: 'Film',
    description: 'Màu phim nhựa mềm mại, dải chuyển vùng tối dịu mắt',
    swatchColors: ['#3D4739', '#6F775A', '#C8C5A2'],
  },
  {
    id: 'lut_preset_vintage',
    label: 'Vintage',
    shortLabel: 'Vintage',
    description: 'Hoài cổ ấm nhẹ, đen mờ phong cách retro',
    swatchColors: ['#514338', '#9A7D60', '#DBC5A4'],
  },
  {
    id: 'lut_preset_moody',
    label: 'Moody',
    shortLabel: 'Moody',
    description: 'Sâu lắng, tương phản cao và tiết chế độ bão hòa',
    swatchColors: ['#1C2532', '#445265', '#8795A6'],
  },
  {
    id: 'lut_preset_fresh',
    label: 'Fresh',
    shortLabel: 'Fresh',
    description: 'Trong trẻo, sáng sạch và tươi tắn tự nhiên',
    swatchColors: ['#3B7A75', '#7FC4B5', '#E3F4EE'],
  },
  {
    id: 'lut_preset_noir',
    label: 'B&W Noir',
    shortLabel: 'Noir',
    description: 'Đen trắng điện ảnh tương phản sắc nét',
    swatchColors: ['#121417', '#5B616B', '#E2E5EB'],
  },
  {
    id: 'lut_preset_golden',
    label: 'Golden',
    shortLabel: 'Golden',
    description: 'Ánh hoàng hôn rực ấm, tôn màu da và nội thất',
    swatchColors: ['#8A4524', '#D88A3B', '#FCE19C'],
  },
];

export const DEFAULT_COLOR_GRADING_LUT_IDS: string[] = SIMPLE_LUT_PRESETS_META.map(
  (m) => m.id
);

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function build3DLut(
  id: string,
  name: string,
  title: string,
  transform: (r: number, g: number, b: number) => [number, number, number]
): CubeLutAsset {
  const size = 17;
  const data = new Float32Array(size * size * size * 3);
  let idx = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rf = r / (size - 1);
        const gf = g / (size - 1);
        const bf = b / (size - 1);
        const [outR, outG, outB] = transform(rf, gf, bf);
        data[idx++] = clamp01(outR);
        data[idx++] = clamp01(outG);
        data[idx++] = clamp01(outB);
      }
    }
  }
  return {
    id,
    name,
    title,
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
    fileSize: data.byteLength,
    createdAt: 1740000000000,
  };
}

let cachedBuiltInLuts: CubeLutAsset[] | null = null;

export function getBuiltInLutAssets(): CubeLutAsset[] {
  if (cachedBuiltInLuts) return cachedBuiltInLuts;

  const original = build3DLut(
    'lut_preset_original',
    'Original.cube',
    'Original',
    (r, g, b) => [r, g, b]
  );

  const warm = build3DLut(
    'lut_preset_warm',
    'Warm_Golden.cube',
    'Warm',
    (r, g, b) => {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const midWeight = 1 - Math.abs(luma - 0.5) * 1.3;
      const outR = Math.pow(r, 0.94) + 0.065 * midWeight;
      const outG = Math.pow(g, 0.98) + 0.025 * midWeight;
      const outB = Math.pow(b, 1.06) - 0.055 * midWeight;
      return [outR, outG, outB];
    }
  );

  const cinematic = build3DLut(
    'lut_preset_cinematic',
    'Cinematic_TealAmber.cube',
    'Cinematic',
    (r, g, b) => {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const sc = (v: number) => 0.5 + (v - 0.5) * (1.16 - 0.08 * Math.abs(v - 0.5));
      const shadowMask = Math.pow(1 - luma, 1.7);
      const highMask = Math.pow(luma, 1.4);
      const outR = sc(r) - 0.055 * shadowMask + 0.07 * highMask;
      const outG = sc(g) + 0.015 * shadowMask + 0.02 * highMask;
      const outB = sc(b) + 0.075 * shadowMask - 0.065 * highMask;
      return [outR, outG, outB];
    }
  );

  const film = build3DLut(
    'lut_preset_film',
    'Filmic_Kodak.cube',
    'Film',
    (r, g, b) => {
      const toe = 0.032;
      const mapTone = (v: number) => toe + (1 - toe * 1.15) * (v / (0.86 + v * 0.14));
      const mr = mapTone(r);
      const mg = mapTone(g);
      const mb = mapTone(b);
      const luma = 0.2126 * mr + 0.7152 * mg + 0.0722 * mb;
      const sat = 1.08;
      return [
        luma + (mr - luma) * sat + 0.012,
        luma + (mg - luma) * sat + 0.014,
        luma + (mb - luma) * sat - 0.018,
      ];
    }
  );

  const vintage = build3DLut(
    'lut_preset_vintage',
    'Vintage_Matte.cube',
    'Vintage',
    (r, g, b) => {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const desatR = luma + (r - luma) * 0.82;
      const desatG = luma + (g - luma) * 0.82;
      const desatB = luma + (b - luma) * 0.76;
      const outR = 0.045 + desatR * 0.91 + 0.035 * (1 - luma);
      const outG = 0.04 + desatG * 0.9 + 0.015 * (1 - luma);
      const outB = 0.035 + desatB * 0.85 - 0.025 * luma;
      return [outR, outG, outB];
    }
  );

  const moody = build3DLut(
    'lut_preset_moody',
    'Moody_Steel.cube',
    'Moody',
    (r, g, b) => {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const desatR = luma + (r - luma) * 0.72;
      const desatG = luma + (g - luma) * 0.74;
      const desatB = luma + (b - luma) * 0.82;
      const contrast = (v: number) => 0.47 + (v - 0.5) * 1.24;
      const coolShadow = Math.pow(1 - luma, 1.5) * 0.05;
      return [
        contrast(desatR) - coolShadow * 0.6,
        contrast(desatG) - coolShadow * 0.1,
        contrast(desatB) + coolShadow,
      ];
    }
  );

  const fresh = build3DLut(
    'lut_preset_fresh',
    'Fresh_Airy.cube',
    'Fresh',
    (r, g, b) => {
      const lift = (v: number) => 0.025 + Math.pow(v, 0.9) * 0.975;
      const lr = lift(r);
      const lg = lift(g);
      const lb = lift(b);
      const luma = 0.2126 * lr + 0.7152 * lg + 0.0722 * lb;
      const sat = 1.12;
      return [
        luma + (lr - luma) * sat - 0.01,
        luma + (lg - luma) * sat + 0.015,
        luma + (lb - luma) * sat + 0.028,
      ];
    }
  );

  const noir = build3DLut(
    'lut_preset_noir',
    'BW_Noir.cube',
    'B&W Noir',
    (r, g, b) => {
      const luma = 0.24 * r + 0.66 * g + 0.1 * b;
      const curved = 0.5 + (luma - 0.5) * (1.28 - 0.06 * Math.abs(luma - 0.5));
      return [curved, curved, curved + 0.006 * (1 - luma)];
    }
  );

  const golden = build3DLut(
    'lut_preset_golden',
    'Golden_Hour.cube',
    'Golden',
    (r, g, b) => {
      const luma = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const warmCurve = Math.sin(clamp01(luma) * Math.PI);
      const outR = Math.pow(r, 0.9) + 0.085 * warmCurve;
      const outG = Math.pow(g, 0.97) + 0.03 * warmCurve;
      const outB = Math.pow(b, 1.12) - 0.075 * warmCurve;
      return [outR, outG, outB];
    }
  );

  const warmWood = createBuiltInWarmWoodLut();
  cachedBuiltInLuts = [
    original,
    warm,
    cinematic,
    film,
    vintage,
    moody,
    fresh,
    noir,
    golden,
    warmWood,
  ];
  return cachedBuiltInLuts;
}

export function getBuiltInLutById(id?: string | null): CubeLutAsset | undefined {
  if (!id) return undefined;
  return getBuiltInLutAssets().find((l) => l.id === id);
}

export function isIdentityLutId(id?: string | null): boolean {
  return !id || id === 'lut_preset_original';
}

export interface ResolvedColorGradingItem {
  lut: CubeLutAsset;
  label: string;
  description: string;
  swatchColors?: [string, string, string];
  isBuiltIn: boolean;
}

/**
 * Resolves the exact 9 Color Grading presets configured by Admin (or default 9 presets)
 * against built-in LUT presets and custom uploaded .cube LUT assets.
 */
export function resolveColorGradingItems(
  configuredIds: string[] | undefined,
  customLuts: CubeLutAsset[]
): ResolvedColorGradingItem[] {
  const builtIns = getBuiltInLutAssets();
  const metaMap = new Map(SIMPLE_LUT_PRESETS_META.map((m) => [m.id, m]));
  const builtInIds = new Set(builtIns.map((b) => b.id));
  const lutMap = new Map<string, CubeLutAsset>();
  for (const b of builtIns) lutMap.set(b.id, b);
  for (const c of customLuts) lutMap.set(c.id, c);

  const preferredOrder =
    configuredIds && configuredIds.length > 0
      ? configuredIds
      : DEFAULT_COLOR_GRADING_LUT_IDS;

  const pickedIds: string[] = [];
  const seen = new Set<string>();

  for (const id of preferredOrder) {
    if (seen.has(id) || !lutMap.has(id)) continue;
    seen.add(id);
    pickedIds.push(id);
    if (pickedIds.length >= 9) break;
  }

  for (const fallbackId of DEFAULT_COLOR_GRADING_LUT_IDS) {
    if (pickedIds.length >= 9) break;
    if (seen.has(fallbackId) || !lutMap.has(fallbackId)) continue;
    seen.add(fallbackId);
    pickedIds.push(fallbackId);
  }

  for (const c of customLuts) {
    if (pickedIds.length >= 9) break;
    if (seen.has(c.id)) continue;
    seen.add(c.id);
    pickedIds.push(c.id);
  }

  return pickedIds.map((id) => {
    const lut = lutMap.get(id)!;
    const meta = metaMap.get(id);
    return {
      lut,
      label: meta?.label || lut.title || lut.name,
      description: meta?.description || `LUT ${lut.title || lut.name}`,
      swatchColors: meta?.swatchColors,
      isBuiltIn: builtInIds.has(id),
    };
  });
}

function hashThumbKey(value: string): string {
  let h = 2166136261;
  const step = Math.max(1, Math.floor(value.length / 96));
  for (let i = 0; i < value.length; i += step) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `${value.length}_${(h >>> 0).toString(36)}`;
}

const lutThumbCache = new Map<string, string>();
let sharedPreviewPipeline: WebGLColorPipeline | null = null;

function getSharedPreviewPipeline(): WebGLColorPipeline | null {
  if (typeof document === 'undefined') return null;
  if (!sharedPreviewPipeline) {
    sharedPreviewPipeline = new WebGLColorPipeline();
  }
  return sharedPreviewPipeline;
}

export interface LutThumbnailRenderOptions {
  width?: number;
  height?: number;
  adjustments?: Partial<ColorAdjustments>;
  format?: 'image/jpeg' | 'image/png' | 'image/webp';
  quality?: number;
}

function mergePreviewAdjustments(partial?: Partial<ColorAdjustments>): ColorAdjustments {
  if (!partial) return DEFAULT_COLOR_ADJUSTMENTS;
  return {
    ...DEFAULT_COLOR_ADJUSTMENTS,
    ...partial,
  };
}

/**
 * Generates an accurate, crisp LUT preview using WebGLColorPipeline (with CPU trilinear 3D LUT fallback).
 * When a video frame HTMLImageElement is available, draws it with high-quality cover crop and applies
 * both ColorAdjustments and the 3D LUT identically to PreviewCanvas & Export.
 */
export function renderLutThumbnailDataUrl(
  lut: CubeLutAsset,
  sourceThumbUrl?: string,
  sourceImage?: HTMLImageElement | null,
  intensity = 1,
  options?: LutThumbnailRenderOptions
): string {
  const hasRealImage =
    Boolean(sourceImage) &&
    (sourceImage?.naturalWidth ?? 0) > 0 &&
    (sourceImage?.naturalHeight ?? 0) > 0;
  const imgTag = hasRealImage
    ? `img_${sourceImage!.naturalWidth}x${sourceImage!.naturalHeight}_${hashThumbKey(
        sourceImage!.src || sourceThumbUrl || ''
      )}`
    : 'grad';

  const w = Math.max(160, Math.round(options?.width ?? 400));
  const h = Math.max(100, Math.round(options?.height ?? 250));
  const format = options?.format ?? 'image/jpeg';
  const quality = Math.max(0.5, Math.min(1, options?.quality ?? 0.94));
  const adj = mergePreviewAdjustments(options?.adjustments);
  const clampedIntensity = clamp01(intensity);

  const adjSig = hasActiveColorTransform(adj, undefined)
    ? `${adj.exposure.toFixed(2)}_${adj.contrast.toFixed(2)}_${adj.saturation.toFixed(
        2
      )}_${adj.temperature.toFixed(2)}_${adj.tint.toFixed(2)}_${adj.highlights.toFixed(
        2
      )}_${adj.shadows.toFixed(2)}_${adj.gamma.toFixed(2)}`
    : 'noadj';

  const cacheKey = `${lut.id}_${lut.createdAt}_${imgTag}_${w}x${h}_${format}_${Math.round(
    quality * 100
  )}_${Math.round(clampedIntensity * 100)}_${adjSig}`;
  const cached = lutThumbCache.get(cacheKey);
  if (cached) return cached;

  if (typeof document === 'undefined') return '';
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (hasRealImage && sourceImage) {
    const sw = sourceImage.naturalWidth;
    const sh = sourceImage.naturalHeight;
    const targetAspect = w / h;
    const srcAspect = sw / sh;
    let sx = 0;
    let sy = 0;
    let sWidth = sw;
    let sHeight = sh;
    if (srcAspect > targetAspect) {
      sWidth = sh * targetAspect;
      sx = (sw - sWidth) / 2;
    } else if (srcAspect < targetAspect) {
      sHeight = sw / targetAspect;
      sy = (sh - sHeight) / 2;
    }
    ctx.drawImage(sourceImage, sx, sy, sWidth, sHeight, 0, 0, w, h);
  } else {
    // Representative multi-tone backdrop when no video thumbnail is loaded yet
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#1D2430');
    bg.addColorStop(0.35, '#59483B');
    bg.addColorStop(0.68, '#9E7B57');
    bg.addColorStop(1, '#DFC8A6');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const rad = ctx.createRadialGradient(w * 0.72, h * 0.28, 4, w * 0.72, h * 0.28, w * 0.55);
    rad.addColorStop(0, 'rgba(255, 245, 228, 0.45)');
    rad.addColorStop(1, 'rgba(18, 22, 28, 0.25)');
    ctx.fillStyle = rad;
    ctx.fillRect(0, 0, w, h);
  }

  const useLut = !isIdentityLutId(lut.id) && clampedIntensity > 0.005;
  const useAdj = hasActiveColorTransform(adj, undefined);

  if (useLut || useAdj) {
    const payload = useLut ? cubeLutToPayload(lut) : null;
    let appliedWebgl = false;
    try {
      const pipeline = getSharedPreviewPipeline();
      if (pipeline) {
        const graded = pipeline.processCanvas(
          canvas,
          w,
          h,
          adj,
          payload,
          clampedIntensity
        );
        if (graded && graded !== canvas) {
          ctx.clearRect(0, 0, w, h);
          ctx.drawImage(graded as CanvasImageSource, 0, 0, w, h);
          appliedWebgl = true;
        }
      }
    } catch {
      appliedWebgl = false;
    }

    if (!appliedWebgl && payload) {
      const imgData = ctx.getImageData(0, 0, w, h);
      const d = imgData.data;
      for (let i = 0; i < d.length; i += 4) {
        const sr = d[i] / 255;
        const sg = d[i + 1] / 255;
        const sb = d[i + 2] / 255;
        const [ro, go, bo] = sampleCubeLutCpu(payload, sr, sg, sb);
        const mr = sr + (clamp01(ro) - sr) * clampedIntensity;
        const mg = sg + (clamp01(go) - sg) * clampedIntensity;
        const mb = sb + (clamp01(bo) - sb) * clampedIntensity;
        d[i] = Math.round(clamp01(mr) * 255);
        d[i + 1] = Math.round(clamp01(mg) * 255);
        d[i + 2] = Math.round(clamp01(mb) * 255);
      }
      ctx.putImageData(imgData, 0, 0);
    }
  }

  const url = format === 'image/png' ? canvas.toDataURL('image/png') : canvas.toDataURL(format, quality);
  if (lutThumbCache.size >= 150) {
    const oldestKey = lutThumbCache.keys().next().value;
    if (oldestKey !== undefined) {
      lutThumbCache.delete(oldestKey);
    }
  }
  lutThumbCache.set(cacheKey, url);
  return url;
}
