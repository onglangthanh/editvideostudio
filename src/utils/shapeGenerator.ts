import { DuotoneConfig, MediaAsset, ShapeGraphicConfig, ShapeGraphicKind } from '../types/studio';
import { generateId } from './timecode';

export interface DuotonePresetItem {
  id: string;
  label: string;
  shadowColor: string;
  highlightColor: string;
  intensity: number;
}

export const DUOTONE_PRESETS: DuotonePresetItem[] = [
  {
    id: 'amber_wood',
    label: 'Gỗ Ấm Studio',
    shadowColor: '#17110C',
    highlightColor: '#E5B267',
    intensity: 0.78,
  },
  {
    id: 'midnight_cyan',
    label: 'Cyber Cyan',
    shadowColor: '#0A1324',
    highlightColor: '#5EEAD4',
    intensity: 0.8,
  },
  {
    id: 'crimson_noir',
    label: 'Cinema Đỏ',
    shadowColor: '#190A10',
    highlightColor: '#FB7185',
    intensity: 0.75,
  },
  {
    id: 'emerald_pro',
    label: 'Xanh Ngọc',
    shadowColor: '#081B18',
    highlightColor: '#6EE7B7',
    intensity: 0.75,
  },
  {
    id: 'violet_dusk',
    label: 'Hoàng Hôn Tím',
    shadowColor: '#160E29',
    highlightColor: '#FDBA74',
    intensity: 0.8,
  },
  {
    id: 'mono_silver',
    label: 'Đơn sắc Bạc',
    shadowColor: '#090A0D',
    highlightColor: '#E5E7EB',
    intensity: 0.92,
  },
];

export function createDefaultDuotone(preset?: DuotonePresetItem): DuotoneConfig {
  const p = preset ?? DUOTONE_PRESETS[0];
  return {
    enabled: true,
    shadowColor: p.shadowColor,
    highlightColor: p.highlightColor,
    intensity: p.intensity,
    presetId: p.id,
  };
}

export interface ShapePresetTemplate {
  kind: ShapeGraphicKind;
  label: string;
  defaultScale: number;
  config: ShapeGraphicConfig;
}

export const SHAPE_PRESETS: ShapePresetTemplate[] = [
  {
    kind: 'rect',
    label: 'Thẻ chữ nhật',
    defaultScale: 38,
    config: {
      kind: 'rect',
      fillColor: '#14161B',
      fillOpacity: 0.86,
      strokeColor: '#D4A359',
      strokeWidth: 4,
      borderRadius: 24,
    },
  },
  {
    kind: 'pill',
    label: 'Nhãn Pill bo tròn',
    defaultScale: 34,
    config: {
      kind: 'pill',
      fillColor: '#D4A359',
      fillOpacity: 0.94,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      borderRadius: 110,
    },
  },
  {
    kind: 'circle',
    label: 'Hình tròn Badge',
    defaultScale: 20,
    config: {
      kind: 'circle',
      fillColor: '#D4A359',
      fillOpacity: 0.9,
      strokeColor: '#F5F5F7',
      strokeWidth: 5,
      borderRadius: 999,
    },
  },
  {
    kind: 'frame',
    label: 'Khung viền Accent',
    defaultScale: 52,
    config: {
      kind: 'frame',
      fillColor: '#000000',
      fillOpacity: 0,
      strokeColor: '#D4A359',
      strokeWidth: 8,
      borderRadius: 28,
    },
  },
  {
    kind: 'line',
    label: 'Thanh kẻ nhấn',
    defaultScale: 42,
    config: {
      kind: 'line',
      fillColor: '#D4A359',
      fillOpacity: 1,
      strokeColor: '#FFFFFF',
      strokeWidth: 0,
      borderRadius: 12,
    },
  },
  {
    kind: 'badge',
    label: 'Tag Ruy-băng',
    defaultScale: 32,
    config: {
      kind: 'badge',
      fillColor: '#1E293B',
      fillOpacity: 0.92,
      strokeColor: '#38BDF8',
      strokeWidth: 4,
      borderRadius: 16,
    },
  },
];

function getShapeDimensions(kind: ShapeGraphicKind): { width: number; height: number } {
  switch (kind) {
    case 'circle':
      return { width: 420, height: 420 };
    case 'pill':
      return { width: 640, height: 180 };
    case 'line':
      return { width: 760, height: 48 };
    case 'frame':
      return { width: 720, height: 420 };
    case 'badge':
      return { width: 560, height: 180 };
    case 'rect':
    default:
      return { width: 640, height: 320 };
  }
}

export async function renderShapeToPngBlob(config: ShapeGraphicConfig): Promise<{
  blob: Blob;
  width: number;
  height: number;
}> {
  const { width, height } = getShapeDimensions(config.kind);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không thể khởi tạo Canvas vẽ hình khối.');
  }
  ctx.clearRect(0, 0, width, height);

  const pad = Math.max(4, (config.strokeWidth || 0) / 2 + 2);
  const drawW = Math.max(12, width - pad * 2);
  const drawH = Math.max(8, height - pad * 2);

  ctx.save();
  const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
    const rad = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  };

  if (config.kind === 'circle') {
    const cx = width / 2;
    const cy = height / 2;
    const r = Math.min(drawW, drawH) / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.closePath();
  } else if (config.kind === 'line') {
    drawRoundedRect(pad, height * 0.34, drawW, Math.max(8, height * 0.32), config.borderRadius);
  } else if (config.kind === 'badge') {
    const slant = 28;
    const rad = Math.min(config.borderRadius, 18);
    ctx.beginPath();
    ctx.moveTo(pad + rad, pad);
    ctx.lineTo(width - pad, pad);
    ctx.lineTo(width - pad - slant, height / 2);
    ctx.lineTo(width - pad, height - pad);
    ctx.lineTo(pad + rad, height - pad);
    ctx.quadraticCurveTo(pad, height - pad, pad, height - pad - rad);
    ctx.lineTo(pad, pad + rad);
    ctx.quadraticCurveTo(pad, pad, pad + rad, pad);
    ctx.closePath();
  } else {
    drawRoundedRect(
      pad,
      pad,
      drawW,
      drawH,
      config.kind === 'pill' ? drawH / 2 : config.borderRadius
    );
  }

  if (config.fillOpacity > 0.005) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, config.fillOpacity));
    ctx.fillStyle = config.fillColor;
    ctx.fill();
    ctx.restore();
  }

  if (config.strokeWidth > 0.5) {
    ctx.lineWidth = config.strokeWidth;
    ctx.strokeStyle = config.strokeColor;
    ctx.stroke();
  }
  ctx.restore();

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Không thể xuất PNG hình khối.'));
      },
      'image/png',
      1
    );
  });
  return { blob, width, height };
}

export async function createShapeMediaAsset(
  name: string,
  config: ShapeGraphicConfig
): Promise<MediaAsset> {
  const { blob, width, height } = await renderShapeToPngBlob(config);
  const objectUrl = URL.createObjectURL(blob);
  return {
    id: generateId('shape_asset'),
    name,
    type: 'image',
    mimeType: 'image/png',
    size: blob.size,
    duration: 5,
    width,
    height,
    thumbnailUrl: objectUrl,
    objectUrl,
    blob,
    createdAt: Date.now(),
    isBrandAsset: true,
  };
}
