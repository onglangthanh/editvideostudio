import {
  AdaptiveLayoutGroup,
  GALLERY_3D_ASPECT_SPECS,
  Gallery3DConfig,
  Gallery3DExportFormat,
  GalleryCustomCanvasPreset,
} from './types';

export interface ResolvedCanvasDimensions {
  width: number;
  height: number;
  mode: 'preset' | 'custom';
  aspectValue: number;
  label: string;
}

export interface AspectRatioInfo {
  aspectValue: number;
  simplifiedText: string;
  decimalText: string;
  layoutGroup: AdaptiveLayoutGroup;
  layoutGroupLabel: string;
  description: string;
}

export interface CanvasResolutionValidation {
  valid: boolean;
  blockingError: string | null;
  warnings: string[];
  recommendedEvenWidth: number;
  recommendedEvenHeight: number;
  megapixels: number;
}

const CUSTOM_PRESETS_STORAGE_KEY = 'tl_gallery3d_custom_canvas_presets_v1';

const DEFAULT_CUSTOM_PRESETS: GalleryCustomCanvasPreset[] = [
  { id: 'preset_1920_600', name: 'Banner Website Ngang (1920×600)', width: 1920, height: 600, createdAt: 1 },
  { id: 'preset_2560_640', name: 'Siêu rộng Header (2560×640)', width: 2560, height: 640, createdAt: 2 },
  { id: 'preset_1200_400', name: 'Banner Quảng Cáo (1200×400)', width: 1200, height: 400, createdAt: 3 },
  { id: 'preset_800_1200', name: 'Poster Dọc (800×1200)', width: 800, height: 1200, createdAt: 4 },
];

export const MIN_CANVAS_SIDE = 120;
export const MAX_CANVAS_SIDE = 4096;
export const SOFT_WARN_PIXELS = 4_200_000; // ~4.2MP (above 2560x1600 / 4K banner territory)
export const HARD_MAX_PIXELS = 12_582_912; // ~12.5MP cap for safe WebGL + Canvas2D export in browser

export function sanitizeCanvasSide(value: number, fallback = 1280): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(MIN_CANVAS_SIDE, Math.min(8192, Math.round(value)));
}

export function gcdInt(a: number, b: number): number {
  let x = Math.abs(Math.round(a)) || 1;
  let y = Math.abs(Math.round(b)) || 1;
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

export function classifyLayoutGroup(width: number, height: number): AdaptiveLayoutGroup {
  const ratio = width / Math.max(1, height);
  if (ratio >= 2.0) return 'wide_banner';
  if (ratio >= 1.25) return 'landscape';
  if (ratio >= 0.85) return 'square';
  if (ratio >= 0.58) return 'portrait';
  return 'vertical_banner';
}

export function formatAspectRatioInfo(width: number, height: number): AspectRatioInfo {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const aspectValue = w / h;
  const g = gcdInt(w, h);
  const rw = Math.round(w / g);
  const rh = Math.round(h / g);
  const simplifiedText =
    rw <= 32 && rh <= 32
      ? `${rw}:${rh}`
      : aspectValue >= 1
      ? `${aspectValue.toFixed(2)}:1`
      : `1:${(1 / aspectValue).toFixed(2)}`;
  const decimalText =
    aspectValue >= 1
      ? `${aspectValue.toFixed(2)}:1`
      : `1:${(1 / aspectValue).toFixed(2)}`;
  const layoutGroup = classifyLayoutGroup(w, h);

  let layoutGroupLabel = 'Khung ngang chuẩn';
  let description = 'Cân bằng bố cục theo chiều ngang';
  if (layoutGroup === 'wide_banner') {
    layoutGroupLabel = 'Banner Siêu Rộng';
    description = 'Tối ưu dải ngang liên hoàn, camera quét ngang & vùng chữ tách biệt';
  } else if (layoutGroup === 'square') {
    layoutGroupLabel = 'Khung Vuông / Cận Vuông';
    description = 'Cân đối tâm khung, chia đều khoảng thở ảnh và nhận diện';
  } else if (layoutGroup === 'portrait') {
    layoutGroupLabel = 'Khung Dọc';
    description = 'Bố cục xếp tầng dọc, giữ trọn chiều rộng tấm ảnh';
  } else if (layoutGroup === 'vertical_banner') {
    layoutGroupLabel = 'Banner Dọc Hẹp';
    description = 'Xếp tầng theo trục đứng, chuyển động camera dọc & chữ đặt vùng riêng';
  }

  return {
    aspectValue,
    simplifiedText,
    decimalText,
    layoutGroup,
    layoutGroupLabel,
    description,
  };
}

export function resolveConfiguredDimensions(
  config: Pick<Gallery3DConfig, 'canvasMode' | 'aspectRatio' | 'customWidth' | 'customHeight'>,
  presetQuality: '720p' | '1080p' = '1080p'
): ResolvedCanvasDimensions {
  const isCustom = config.canvasMode === 'custom';
  if (isCustom) {
    const width = sanitizeCanvasSide(config.customWidth, 1920);
    const height = sanitizeCanvasSide(config.customHeight, 600);
    const info = formatAspectRatioInfo(width, height);
    return {
      width,
      height,
      mode: 'custom',
      aspectValue: width / height,
      label: `Tùy biến ${width}×${height} (${info.simplifiedText})`,
    };
  }

  const spec = GALLERY_3D_ASPECT_SPECS[config.aspectRatio] || GALLERY_3D_ASPECT_SPECS['16:9'];
  const dims = presetQuality === '720p' ? spec.res720 : spec.res1080;
  return {
    width: dims.width,
    height: dims.height,
    mode: 'preset',
    aspectValue: dims.width / dims.height,
    label: `${spec.label} (${dims.width}×${dims.height})`,
  };
}

export function resolvePreviewDimensions(
  config: Pick<Gallery3DConfig, 'canvasMode' | 'aspectRatio' | 'customWidth' | 'customHeight'>,
  maxLongSide = 1280
): ResolvedCanvasDimensions {
  if (config.canvasMode !== 'custom') {
    const spec = GALLERY_3D_ASPECT_SPECS[config.aspectRatio] || GALLERY_3D_ASPECT_SPECS['16:9'];
    return {
      width: spec.preview.width,
      height: spec.preview.height,
      mode: 'preset',
      aspectValue: spec.preview.width / spec.preview.height,
      label: spec.label,
    };
  }

  const targetW = sanitizeCanvasSide(config.customWidth, 1920);
  const targetH = sanitizeCanvasSide(config.customHeight, 600);
  const longSide = Math.max(targetW, targetH);
  const scale = longSide > maxLongSide ? maxLongSide / longSide : 1;
  // Keep exact aspect ratio while bounding internal WebGL/2D preview canvas size for smooth 60fps
  const width = Math.max(120, Math.round(targetW * scale));
  const height = Math.max(120, Math.round(targetH * scale));
  const info = formatAspectRatioInfo(targetW, targetH);
  return {
    width,
    height,
    mode: 'custom',
    aspectValue: targetW / targetH,
    label: `${targetW}×${targetH} (${info.simplifiedText})`,
  };
}

export function validateCanvasResolution(
  width: number,
  height: number,
  format: Gallery3DExportFormat = 'mp4'
): CanvasResolutionValidation {
  const w = Math.round(width);
  const h = Math.round(height);
  const megapixels = (w * h) / 1_000_000;
  const recommendedEvenWidth = w % 2 === 0 ? w : w + 1;
  const recommendedEvenHeight = h % 2 === 0 ? h : h + 1;
  const warnings: string[] = [];
  let blockingError: string | null = null;

  if (!Number.isFinite(w) || !Number.isFinite(h) || w < MIN_CANVAS_SIDE || h < MIN_CANVAS_SIDE) {
    blockingError = `Kích thước tối thiểu là ${MIN_CANVAS_SIDE}px cho mỗi cạnh.`;
  } else if (w > MAX_CANVAS_SIDE || h > MAX_CANVAS_SIDE) {
    blockingError = `Kích thước mỗi cạnh không nên vượt quá ${MAX_CANVAS_SIDE}px để đảm bảo WebGL và bộ nhớ trình duyệt ổn định.`;
  } else if (w * h > HARD_MAX_PIXELS) {
    blockingError = `Tổng điểm ảnh (${megapixels.toFixed(1)} MP) vượt giới hạn render an toàn của trình duyệt (${(HARD_MAX_PIXELS / 1_000_000).toFixed(1)} MP).`;
  }

  if (!blockingError) {
    if (w * h > SOFT_WARN_PIXELS || Math.max(w, h) > 3000) {
      warnings.push(
        `Độ phân giải lớn (${w}×${h}, ${megapixels.toFixed(1)} MP) có thể render chậm hơn trên thiết bị yếu.`
      );
    }
    const aspect = w / Math.max(1, h);
    if (aspect > 6 || aspect < 1 / 6) {
      warnings.push(
        `Tỉ lệ siêu hẹp (${formatAspectRatioInfo(w, h).decimalText}): nên kiểm tra kỹ Safe Area để chữ không sát mép.`
      );
    }
    if (format === 'mp4' && (w % 2 !== 0 || h % 2 !== 0)) {
      warnings.push(
        `Bộ mã hóa MP4 (H.264) yêu cầu kích thước chẵn; khi xuất MP4 hệ thống sẽ tự làm tròn thành ${recommendedEvenWidth}×${recommendedEvenHeight}px (hoặc dùng PNG Sequence để giữ đúng từng pixel lẻ).`
      );
    }
  }

  return {
    valid: blockingError === null,
    blockingError,
    warnings,
    recommendedEvenWidth,
    recommendedEvenHeight,
    megapixels,
  };
}

export function loadCustomCanvasPresets(): GalleryCustomCanvasPreset[] {
  if (typeof window === 'undefined' || !window.localStorage) {
    return [...DEFAULT_CUSTOM_PRESETS];
  }
  try {
    const raw = window.localStorage.getItem(CUSTOM_PRESETS_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(
        CUSTOM_PRESETS_STORAGE_KEY,
        JSON.stringify(DEFAULT_CUSTOM_PRESETS)
      );
      return [...DEFAULT_CUSTOM_PRESETS];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_CUSTOM_PRESETS];
    return parsed
      .filter(
        (item): item is GalleryCustomCanvasPreset =>
          Boolean(item) &&
          typeof item.id === 'string' &&
          typeof item.name === 'string' &&
          typeof item.width === 'number' &&
          typeof item.height === 'number'
      )
      .map((item) => ({
        ...item,
        width: sanitizeCanvasSide(item.width, 1920),
        height: sanitizeCanvasSide(item.height, 600),
      }));
  } catch {
    return [...DEFAULT_CUSTOM_PRESETS];
  }
}

function persistCustomCanvasPresets(list: GalleryCustomCanvasPreset[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(CUSTOM_PRESETS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function saveCustomCanvasPreset(
  name: string,
  width: number,
  height: number
): GalleryCustomCanvasPreset[] {
  const current = loadCustomCanvasPresets();
  const cleanW = sanitizeCanvasSide(width, 1920);
  const cleanH = sanitizeCanvasSide(height, 600);
  const cleanName = name.trim() || `Custom ${cleanW}×${cleanH}`;
  const nextItem: GalleryCustomCanvasPreset = {
    id: `preset_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    width: cleanW,
    height: cleanH,
    createdAt: Date.now(),
  };
  const next = [nextItem, ...current];
  persistCustomCanvasPresets(next);
  return next;
}

export function updateCustomCanvasPreset(
  id: string,
  updates: { name?: string; width?: number; height?: number }
): GalleryCustomCanvasPreset[] {
  const current = loadCustomCanvasPresets();
  const next = current.map((item) =>
    item.id === id
      ? {
          ...item,
          name: updates.name !== undefined ? updates.name.trim() || item.name : item.name,
          width: updates.width !== undefined ? sanitizeCanvasSide(updates.width, item.width) : item.width,
          height:
            updates.height !== undefined ? sanitizeCanvasSide(updates.height, item.height) : item.height,
        }
      : item
  );
  persistCustomCanvasPresets(next);
  return next;
}

export function deleteCustomCanvasPreset(id: string): GalleryCustomCanvasPreset[] {
  const current = loadCustomCanvasPresets();
  const next = current.filter((item) => item.id !== id);
  persistCustomCanvasPresets(next);
  return next;
}
