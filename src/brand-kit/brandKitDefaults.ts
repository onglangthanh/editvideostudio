import {
  BrandKitConfig,
  BrandTitleTemplate,
  MediaAsset,
  OverlayClip,
  TextClip,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import { generateId, roundTime } from '../utils/timecode';
import { createMediaAssetFromFile } from '../utils/mediaProbe';

export const DEFAULT_TITLE_TEMPLATES: BrandTitleTemplate[] = [
  {
    id: 'main_title',
    label: 'Tiêu đề chính',
    sampleText: 'VÁN ÉP CÔNG NGHIỆP THIỆN LINH',
    fontFamily: 'Plus Jakarta Sans',
    fontSize: 56,
    fontWeight: '700',
    color: '#F5F5F7',
    backgroundColor: '#0B0C0E',
    backgroundOpacity: 0,
    textAlign: 'center',
    x: 50,
    y: 50,
  },
  {
    id: 'subtitle',
    label: 'Tiêu đề phụ',
    sampleText: 'Chất lượng vượt trội · Bền vững theo thời gian',
    fontFamily: 'Be Vietnam Pro',
    fontSize: 38,
    fontWeight: '500',
    color: '#D4A359',
    backgroundColor: '#14161B',
    backgroundOpacity: 0,
    textAlign: 'center',
    x: 50,
    y: 66,
  },
  {
    id: 'production_note',
    label: 'Chú thích quy trình sản xuất',
    sampleText: 'Công đoạn: Ép nhiệt 135°C · Keo E0 đạt chuẩn xuất khẩu',
    fontFamily: 'Be Vietnam Pro',
    fontSize: 32,
    fontWeight: '600',
    color: '#F5F5F7',
    backgroundColor: '#0B0C0E',
    backgroundOpacity: 0,
    textAlign: 'left',
    x: 34,
    y: 84,
  },
  {
    id: 'product_info',
    label: 'Thông tin sản phẩm',
    sampleText: 'Ván ép phủ phim 18mm · Lõi gỗ Bạch Đàn / Keo · Chống nước 72h',
    fontFamily: 'Be Vietnam Pro',
    fontSize: 34,
    fontWeight: '600',
    color: '#F5F5F7',
    backgroundColor: '#1B1E25',
    backgroundOpacity: 0,
    textAlign: 'center',
    x: 50,
    y: 82,
  },
  {
    id: 'contact_info',
    label: 'Thông tin liên hệ',
    sampleText: 'CÔNG TY THIỆN LINH PLYWOOD\nHotline: 0909 888 666 · thienlinhplywood.vn',
    fontFamily: 'Be Vietnam Pro',
    fontSize: 32,
    fontWeight: '600',
    color: '#D4A359',
    backgroundColor: '#0B0C0E',
    backgroundOpacity: 0,
    textAlign: 'center',
    x: 50,
    y: 78,
  },
];

export const DEFAULT_BRAND_KIT: BrandKitConfig = {
  companyName: 'THIỆN LINH PLYWOOD',
  tagline: 'Giải pháp ván ép công nghiệp chuẩn mực',
  hotline: '0909 888 666',
  website: 'thienlinhplywood.vn',
  address: 'Khu công nghiệp chuyên sâu, Việt Nam',
  colors: [
    { id: 'c_gold', name: 'Vàng gỗ Thiện Linh', hex: '#D4A359' },
    { id: 'c_oak', name: 'Nâu gỗ sồi', hex: '#8C6239' },
    { id: 'c_dark', name: 'Đen than Studio', hex: '#0B0C0E' },
    { id: 'c_charcoal', name: 'Xám than', hex: '#1B1E25' },
    { id: 'c_white', name: 'Trắng tinh', hex: '#F5F5F7' },
  ],
  fonts: [
    'Be Vietnam Pro',
    'Plus Jakarta Sans',
    'Montserrat',
    'Roboto',
    'Inter',
    'Oswald',
    'Playfair Display',
    'Lora',
    'Dancing Script',
    'JetBrains Mono',
  ],
  titleTemplates: DEFAULT_TITLE_TEMPLATES,
};

/**
 * Generates a crisp transparent PNG logo File for Thiện Linh Plywood
 * so Brand Kit & Watermark insertion work immediately out-of-the-box.
 */
export async function generateDefaultThienLinhLogoFile(): Promise<File> {
  const width = 640;
  const height = 180;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D không khả dụng.');

  ctx.clearRect(0, 0, width, height);

  // Subtle dark pill backdrop with warm wood-gold border for visibility over bright/dark footage
  ctx.fillStyle = 'rgba(11, 12, 14, 0.78)';
  ctx.beginPath();
  ctx.roundRect(8, 8, width - 16, height - 16, 18);
  ctx.fill();
  ctx.strokeStyle = 'rgba(212, 163, 89, 0.75)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Layered plywood veneer emblem on the left
  const lx = 38;
  const ly = 42;
  ctx.fillStyle = '#D4A359';
  ctx.fillRect(lx, ly, 92, 16);
  ctx.fillStyle = '#E8C587';
  ctx.fillRect(lx + 10, ly + 26, 82, 16);
  ctx.fillStyle = '#B4823A';
  ctx.fillRect(lx, ly + 52, 92, 16);
  ctx.fillStyle = '#D4A359';
  ctx.fillRect(lx + 10, ly + 78, 82, 16);

  // Brand typography
  ctx.fillStyle = '#F5F5F7';
  ctx.font = '700 40px "Plus Jakarta Sans", "Be Vietnam Pro", sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText('THIỆN LINH', 156, 42);

  ctx.fillStyle = '#D4A359';
  ctx.font = '600 22px "Be Vietnam Pro", sans-serif';
  ctx.fillText('PLYWOOD · VÁN ÉP CÔNG NGHIỆP', 156, 98);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (!b) reject(new Error('Không thể tạo PNG logo mặc định.'));
      else resolve(b);
    }, 'image/png');
  });

  return new File([blob], 'logo-thien-linh-plywood.png', { type: 'image/png' });
}

export async function ensureBrandLogoMedia(
  existingMedia: MediaAsset[],
  logoMediaId?: string
): Promise<MediaAsset> {
  if (logoMediaId) {
    const found = existingMedia.find((m) => m.id === logoMediaId && m.blob);
    if (found) return found;
  }
  const existingBrand = existingMedia.find((m) => m.isBrandAsset && m.type === 'image' && m.blob);
  if (existingBrand) return existingBrand;

  const file = await generateDefaultThienLinhLogoFile();
  return createMediaAssetFromFile(file, true);
}

export function buildIntroClips(
  brandKit: BrandKitConfig,
  logoMedia: MediaAsset,
  startAt = 0
): TimelineClip[] {
  const duration = 3.0;
  const bgClip: VideoClip = {
    id: generateId('vclip'),
    trackId: 'track_video',
    type: 'video',
    name: 'Intro Thiện Linh',
    startTime: roundTime(startAt),
    duration,
    inPoint: 0,
    outPoint: duration,
    volume: 0,
    muted: true,
    fit: 'cover',
    transitionIn: 'none',
    transitionDuration: 0.5,
    fadeIn: 0.3,
    fadeOut: 0.3,
    backgroundColor: '#101216',
  };

  const logoClip: OverlayClip = {
    id: generateId('oclip'),
    trackId: 'track_overlay',
    type: 'overlay',
    name: 'Logo Intro Thiện Linh',
    mediaId: logoMedia.id,
    startTime: roundTime(startAt),
    duration,
    inPoint: 0,
    outPoint: duration,
    x: 50,
    y: 38,
    scale: 42,
    opacity: 1,
    fadeIn: 0.4,
    fadeOut: 0.3,
  };

  const titleClip: TextClip = {
    id: generateId('tclip'),
    trackId: 'track_text',
    type: 'text',
    name: 'Tagline Intro',
    startTime: roundTime(startAt + 0.3),
    duration: 2.5,
    inPoint: 0,
    outPoint: 2.5,
    text: brandKit.tagline,
    presetId: 'subtitle',
    fontFamily: 'Be Vietnam Pro',
    fontSize: 36,
    fontWeight: '600',
    color: '#D4A359',
    textAlign: 'center',
    x: 50,
    y: 62,
    maxWidthPercent: 80,
    backgroundColor: '#0B0C0E',
    backgroundOpacity: 0,
    opacity: 1,
    fadeIn: 0,
    fadeOut: 0.3,
  };

  return [bgClip, logoClip, titleClip];
}

export function buildOutroClips(
  brandKit: BrandKitConfig,
  logoMedia: MediaAsset,
  startAt: number
): TimelineClip[] {
  const duration = 3.5;
  const bgClip: VideoClip = {
    id: generateId('vclip'),
    trackId: 'track_video',
    type: 'video',
    name: 'Outro Thiện Linh',
    startTime: roundTime(startAt),
    duration,
    inPoint: 0,
    outPoint: duration,
    volume: 0,
    muted: true,
    fit: 'cover',
    transitionIn: 'dissolve',
    transitionDuration: 0.5,
    fadeIn: 0,
    fadeOut: 0.4,
    backgroundColor: '#0E1014',
  };

  const logoClip: OverlayClip = {
    id: generateId('oclip'),
    trackId: 'track_overlay',
    type: 'overlay',
    name: 'Logo Outro',
    mediaId: logoMedia.id,
    startTime: roundTime(startAt),
    duration,
    inPoint: 0,
    outPoint: duration,
    x: 50,
    y: 34,
    scale: 38,
    opacity: 1,
    fadeIn: 0.4,
    fadeOut: 0.4,
  };

  const contactClip: TextClip = {
    id: generateId('tclip'),
    trackId: 'track_text',
    type: 'text',
    name: 'Thông tin liên hệ Outro',
    startTime: roundTime(startAt + 0.2),
    duration: 3.1,
    inPoint: 0,
    outPoint: 3.1,
    text: `${brandKit.companyName}\nHotline: ${brandKit.hotline} · ${brandKit.website}`,
    presetId: 'contact_info',
    fontFamily: 'Be Vietnam Pro',
    fontSize: 32,
    fontWeight: '600',
    color: '#F5F5F7',
    textAlign: 'center',
    x: 50,
    y: 64,
    maxWidthPercent: 85,
    backgroundColor: '#1B1E25',
    backgroundOpacity: 0,
    opacity: 1,
    fadeIn: 0,
    fadeOut: 0.4,
  };

  return [bgClip, logoClip, contactClip];
}
