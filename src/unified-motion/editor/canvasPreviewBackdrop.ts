import React from 'react';
import { MotionCanvasBackground } from '../../motion-title-studio/types';

export type CanvasBackdropPreset =
  | 'template'
  | 'dark'
  | 'wood'
  | 'light'
  | 'checker'
  | 'custom_color'
  | 'custom_image';

export interface CanvasPreviewBackdropState {
  preset: CanvasBackdropPreset;
  customColor: string;
  customImageUrl?: string;
}

const STORAGE_KEY = 'tl_motion_canvas_preview_backdrop_v1';

export const DEFAULT_PREVIEW_BACKDROP: CanvasPreviewBackdropState = {
  preset: 'dark',
  customColor: '#1E293B',
};

export const BACKDROP_QUICK_PRESETS: Array<{
  id: 'dark' | 'wood' | 'light' | 'checker';
  label: string;
  title: string;
  swatchClass: string;
}> = [
  {
    id: 'dark',
    label: 'Tối',
    title: 'Nền Studio tối — dễ nhìn chữ trắng, vàng và hiệu ứng sáng',
    swatchClass: 'bg-gradient-to-b from-[#1A1F2B] to-[#0B0D12]',
  },
  {
    id: 'wood',
    label: 'Gỗ',
    title: 'Nền vân gỗ ấm — phù hợp nhận diện Thiện Linh Plywood',
    swatchClass: 'bg-gradient-to-br from-[#3C2B1D] via-[#271C14] to-[#151210]',
  },
  {
    id: 'light',
    label: 'Sáng',
    title: 'Nền sáng — dễ nhìn chữ tối và viền đậm',
    swatchClass: 'bg-gradient-to-b from-[#F8FAFC] to-[#CBD5E1]',
  },
  {
    id: 'checker',
    label: 'Caro',
    title: 'Nền ca-rô kiểm tra vùng trong suốt (Alpha)',
    swatchClass: 'bg-[#161A24]',
  },
];

export const BACKDROP_COLOR_SWATCHES: Array<{ color: string; label: string }> = [
  { color: '#0B0D12', label: 'Đen Studio' },
  { color: '#1E293B', label: 'Xanh than' },
  { color: '#334155', label: 'Xám trung tính' },
  { color: '#15803D', label: 'Xanh lá (Chroma)' },
  { color: '#1D4ED8', label: 'Xanh dương' },
  { color: '#78350F', label: 'Nâu gỗ' },
  { color: '#E2E8F0', label: 'Xám sáng' },
  { color: '#FFFFFF', label: 'Trắng tinh' },
];

export function loadSavedPreviewBackdrop(): CanvasPreviewBackdropState {
  if (typeof window === 'undefined') return DEFAULT_PREVIEW_BACKDROP;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREVIEW_BACKDROP;
    const parsed = JSON.parse(raw) as Partial<CanvasPreviewBackdropState>;
    const validPresets: CanvasBackdropPreset[] = [
      'template',
      'dark',
      'wood',
      'light',
      'checker',
      'custom_color',
    ];
    const preset: CanvasBackdropPreset =
      parsed.preset && validPresets.includes(parsed.preset) ? parsed.preset : 'dark';
    const customColor =
      typeof parsed.customColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.customColor)
        ? parsed.customColor
        : DEFAULT_PREVIEW_BACKDROP.customColor;
    return {
      preset,
      customColor,
    };
  } catch {
    return DEFAULT_PREVIEW_BACKDROP;
  }
}

export function savePreviewBackdrop(next: CanvasPreviewBackdropState): void {
  if (typeof window === 'undefined') return;
  try {
    // Do not persist large base64 images or transient 'template' override in localStorage
    const persistPreset: CanvasBackdropPreset =
      next.preset === 'custom_image'
        ? 'dark'
        : next.preset;
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        preset: persistPreset,
        customColor: next.customColor,
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

export function getEffectiveBackdropPreset(
  backdrop: CanvasPreviewBackdropState,
  templateBgMode?: MotionCanvasBackground['mode']
): CanvasBackdropPreset {
  const hasTemplateBg = Boolean(templateBgMode && templateBgMode !== 'transparent');
  if (backdrop.preset === 'template') {
    return hasTemplateBg ? 'template' : 'dark';
  }
  if (backdrop.preset === 'custom_image' && !backdrop.customImageUrl) {
    return 'dark';
  }
  return backdrop.preset;
}

export function getBackdropLayerStyle(
  backdrop: CanvasPreviewBackdropState,
  templateBgMode?: MotionCanvasBackground['mode']
): React.CSSProperties {
  const eff = getEffectiveBackdropPreset(backdrop, templateBgMode);
  switch (eff) {
    case 'template':
      return { backgroundColor: '#0D1016' };
    case 'wood':
      return {
        backgroundColor: '#271C14',
        backgroundImage: 'linear-gradient(135deg, #3C2B1D 0%, #271C14 55%, #151210 100%)',
      };
    case 'light':
      return {
        backgroundColor: '#F1F5F9',
        backgroundImage: 'linear-gradient(180deg, #F8FAFC 0%, #E2E8F0 100%)',
      };
    case 'checker':
      return {
        backgroundColor: '#0D1016',
        backgroundImage:
          'linear-gradient(45deg, #1B202C 25%, transparent 25%), linear-gradient(-45deg, #1B202C 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1B202C 75%), linear-gradient(-45deg, transparent 75%, #1B202C 75%)',
        backgroundSize: '20px 20px',
        backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
      };
    case 'custom_color':
      return {
        backgroundColor: backdrop.customColor || '#1E293B',
      };
    case 'custom_image':
      return {
        backgroundColor: '#0F1218',
        backgroundImage: backdrop.customImageUrl
          ? `url("${backdrop.customImageUrl}")`
          : undefined,
        backgroundSize: 'cover',
        backgroundPosition: 'center',
        backgroundRepeat: 'no-repeat',
      };
    case 'dark':
    default:
      return {
        backgroundColor: '#0F1218',
        backgroundImage:
          'radial-gradient(circle at 50% 42%, rgba(255,255,255,0.045) 0%, rgba(11,13,18,0.92) 100%)',
      };
  }
}

export function drawCanvasPreviewBackdrop(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  backdrop: CanvasPreviewBackdropState,
  templateBgMode?: MotionCanvasBackground['mode']
): void {
  const eff = getEffectiveBackdropPreset(backdrop, templateBgMode);
  if (eff === 'template') return;

  ctx.save();
  if (eff === 'checker') {
    ctx.fillStyle = '#0D1016';
    ctx.fillRect(0, 0, width, height);
    const cell = Math.max(18, Math.round(width / 32));
    ctx.fillStyle = '#181D28';
    for (let y = 0; y < height; y += cell) {
      for (let x = (Math.floor(y / cell) % 2) * cell; x < width; x += cell * 2) {
        ctx.fillRect(x, y, cell, cell);
      }
    }
  } else if (eff === 'wood') {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, '#3C2B1D');
    grad.addColorStop(0.55, '#271C14');
    grad.addColorStop(1, '#151210');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (eff === 'light') {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#F8FAFC');
    grad.addColorStop(1, '#E2E8F0');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  } else if (eff === 'custom_color') {
    ctx.fillStyle = backdrop.customColor || '#1E293B';
    ctx.fillRect(0, 0, width, height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, 0, height);
    grad.addColorStop(0, '#141822');
    grad.addColorStop(1, '#0B0D12');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.restore();
}
