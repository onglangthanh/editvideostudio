import {
  LowerThirdConfig,
  LowerThirdIconId,
  LowerThirdLine,
  TextAlignment,
  TextShadowConfig,
  TextStrokeLayer,
  TitleAnimationConfig,
} from '../types/studio';
import { TemplateTextConfig, TitleDesignTemplate } from '../types/template';
import {
  cloneTextShadow,
  cloneTextStrokes,
} from '../utils/textEffectRenderer';

export interface LowerThirdPreset {
  id: string;
  name: string;
  description: string;
  textAlign: TextAlignment;
  x: number;
  y: number;
  maxWidthPercent: number;
  config: LowerThirdConfig;
}

export type LowerThirdIconCategory = 'all' | 'office' | 'home' | 'business' | 'brand';

export const LOWER_THIRD_ICON_CATEGORIES: Array<{
  id: LowerThirdIconCategory;
  label: string;
}> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'office', label: 'Office' },
  { id: 'home', label: 'Home' },
  { id: 'business', label: 'Business' },
  { id: 'brand', label: 'Brand' },
];

export const LOWER_THIRD_ICON_OPTIONS: Array<{
  id: LowerThirdIconId;
  label: string;
  category: Exclude<LowerThirdIconCategory, 'all'>;
}> = [
  // Office
  { id: 'briefcase', label: 'Cặp công việc / Hồ sơ', category: 'office' },
  { id: 'file_text', label: 'Tài liệu / Báo giá', category: 'office' },
  { id: 'clipboard', label: 'Bảng kiểm / Quy trình', category: 'office' },
  { id: 'calendar', label: 'Lịch hẹn / Sự kiện', category: 'office' },
  { id: 'mail', label: 'Email liên hệ', category: 'office' },
  { id: 'printer', label: 'In ấn / Văn phòng', category: 'office' },
  { id: 'folder', label: 'Thư mục dự án', category: 'office' },
  { id: 'paperclip', label: 'Đính kèm tài liệu', category: 'office' },

  // Home
  { id: 'home', label: 'Nhà ở / Showroom', category: 'home' },
  { id: 'sofa', label: 'Sofa / Phòng khách', category: 'home' },
  { id: 'bed', label: 'Nội thất phòng ngủ', category: 'home' },
  { id: 'key', label: 'Chìa khóa trao tay', category: 'home' },
  { id: 'lamp', label: 'Đèn / Trang trí', category: 'home' },
  { id: 'trees', label: 'Gỗ tự nhiên / Sân vườn', category: 'home' },
  { id: 'door', label: 'Cửa / Không gian mở', category: 'home' },

  // Business
  { id: 'building', label: 'Tòa nhà / Doanh nghiệp', category: 'business' },
  { id: 'factory', label: 'Nhà máy / Xưởng SX', category: 'business' },
  { id: 'warehouse', label: 'Kho bãi / Tổng kho', category: 'business' },
  { id: 'store', label: 'Cửa hàng / Đại lý', category: 'business' },
  { id: 'handshake', label: 'Hợp tác / Đối tác', category: 'business' },
  { id: 'trending_up', label: 'Tăng trưởng / Hiệu suất', category: 'business' },
  { id: 'truck', label: 'Vận chuyển / Giao hàng', category: 'business' },
  { id: 'package', label: 'Đóng gói / Thành phẩm', category: 'business' },
  { id: 'users', label: 'Đội ngũ / Khách hàng', category: 'business' },
  { id: 'globe', label: 'Xuất khẩu / Toàn cầu', category: 'business' },
  { id: 'wrench', label: 'Kỹ thuật / Thi công', category: 'business' },
  { id: 'clock', label: 'Giờ mở cửa / Tiến độ', category: 'business' },

  // Brand & Contact
  { id: 'award', label: 'Chứng nhận chất lượng', category: 'brand' },
  { id: 'shield', label: 'Bảo hành / An toàn', category: 'brand' },
  { id: 'star', label: 'Đánh giá nổi bật', category: 'brand' },
  { id: 'phone', label: 'Hotline', category: 'brand' },
  { id: 'map_pin', label: 'Địa chỉ', category: 'brand' },
  { id: 'qr_code', label: 'Mã QR / Thông tin nhanh', category: 'brand' },
  { id: 'layers', label: 'Kết cấu nhiều lớp', category: 'brand' },
  { id: 'sparkles', label: 'Cao cấp / Nổi bật', category: 'brand' },
  { id: 'check', label: 'Đạt chuẩn', category: 'brand' },
  { id: 'play', label: 'Giới thiệu Video', category: 'brand' },
  { id: 'flame', label: 'Bán chạy', category: 'brand' },
  { id: 'tag', label: 'Mã sản phẩm / Giá', category: 'brand' },
];

export const LOWER_THIRD_PRESETS: LowerThirdPreset[] = [
  {
    id: 'lt_editorial_gold',
    name: 'Thanh Vàng Doanh Nghiệp',
    description: 'Thanh màu đứng bên trái, 2 dòng tương phản rõ nét',
    textAlign: 'left',
    x: 34,
    y: 82,
    maxWidthPercent: 72,
    config: {
      presetId: 'lt_editorial_gold',
      lines: [
        {
          id: 'line_1',
          text: 'VÁN ÉP PHỦ PHIM THIỆN LINH',
          fontFamily: 'Oswald',
          fontSize: 40,
          fontWeight: '700',
          uppercase: true,
          letterSpacing: 1.5,
          color: '#F5F5F7',
        },
        {
          id: 'line_2',
          text: 'Keo WBP Chống Nước · Tái Sử Dụng 12–18 Lần',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 24,
          fontWeight: '500',
          color: '#D4A359',
        },
      ],
      accentBar: {
        enabled: true,
        position: 'left',
        color: '#D4A359',
        secondaryColor: '#F3D299',
        thickness: 8,
        radius: 0,
      },
      media: {
        kind: 'none',
        position: 'left',
        size: 56,
        gap: 14,
        rounded: 18,
        bgColor: '#D4A359',
        bgOpacity: 0.16,
        iconId: 'award',
        iconColor: '#D4A359',
      },
      paddingX: 24,
      paddingY: 16,
      lineGap: 6,
      borderRadius: 10,
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0.86,
      borderColor: 'rgba(255,255,255,0.14)',
      borderWidth: 1,
    },
  },
  {
    id: 'lt_broadcast_split',
    name: 'Thẻ Tin Tức 2 Tông',
    description: 'Nhãn màu nổi bật ở dòng trên, dòng phụ nền tối',
    textAlign: 'left',
    x: 36,
    y: 82,
    maxWidthPercent: 74,
    config: {
      presetId: 'lt_broadcast_split',
      lines: [
        {
          id: 'line_1',
          text: 'DÂY CHUYỀN ÉP NÓNG TỰ ĐỘNG',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 24,
          fontWeight: '700',
          uppercase: true,
          letterSpacing: 1,
          color: '#0B0C0E',
          lineBackgroundColor: '#D4A359',
          lineBackgroundOpacity: 0.96,
          linePaddingX: 14,
          linePaddingY: 5,
          lineRadius: 6,
        },
        {
          id: 'line_2',
          text: 'Kiểm soát độ ẩm & lực ép chuẩn xuất khẩu Châu Âu',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 28,
          fontWeight: '600',
          color: '#F5F5F7',
        },
      ],
      accentBar: {
        enabled: false,
        position: 'left',
        color: '#D4A359',
        thickness: 6,
        radius: 0,
      },
      media: {
        kind: 'icon',
        position: 'left',
        size: 58,
        gap: 14,
        rounded: 20,
        bgColor: '#D4A359',
        bgOpacity: 0.16,
        iconId: 'building',
        iconColor: '#E8C587',
      },
      paddingX: 22,
      paddingY: 16,
      lineGap: 8,
      borderRadius: 12,
      backgroundColor: '#111318',
      backgroundOpacity: 0.9,
      borderColor: '#D4A359',
      borderWidth: 1,
    },
  },
  {
    id: 'lt_minimal_underline',
    name: 'Gạch Chân Editorial',
    description: 'Thanh màu chuyển sắc dưới đáy, chữ serif sang trọng',
    textAlign: 'left',
    x: 35,
    y: 83,
    maxWidthPercent: 72,
    config: {
      presetId: 'lt_minimal_underline',
      lines: [
        {
          id: 'line_1',
          text: 'Ông Nguyễn Văn An',
          fontFamily: 'Lora',
          fontSize: 40,
          fontWeight: '700',
          color: '#F5F5F7',
        },
        {
          id: 'line_2',
          text: 'Trưởng phòng Kỹ thuật · Nhà máy Thiện Linh',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 23,
          fontWeight: '500',
          color: '#D1D5DB',
        },
      ],
      accentBar: {
        enabled: true,
        position: 'bottom',
        color: '#D4A359',
        secondaryColor: '#9C6B28',
        thickness: 5,
        radius: 0,
      },
      media: {
        kind: 'none',
        position: 'left',
        size: 54,
        gap: 14,
        rounded: 50,
        bgColor: '#D4A359',
        bgOpacity: 0.15,
        iconId: 'sparkles',
        iconColor: '#D4A359',
      },
      paddingX: 24,
      paddingY: 16,
      lineGap: 6,
      borderRadius: 8,
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0.78,
    },
  },
  {
    id: 'lt_badge_icon',
    name: 'Huy Hiệu & Hotline',
    description: '3 dòng thông số + biểu tượng chuyên nghiệp bên trái',
    textAlign: 'left',
    x: 36,
    y: 80,
    maxWidthPercent: 76,
    config: {
      presetId: 'lt_badge_icon',
      lines: [
        {
          id: 'line_1',
          text: 'CHỨNG NHẬN CHẤT LƯỢNG ISO 9001',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 20,
          fontWeight: '700',
          uppercase: true,
          letterSpacing: 1.5,
          color: '#E8C587',
        },
        {
          id: 'line_2',
          text: 'Cốt Gỗ Keo Nguyên Tấm 100%',
          fontFamily: 'Oswald',
          fontSize: 36,
          fontWeight: '700',
          color: '#FFFFFF',
        },
        {
          id: 'line_3',
          text: 'Liên hệ báo giá dự án: 0988 688 999',
          fontFamily: 'JetBrains Mono',
          fontSize: 20,
          fontWeight: '500',
          color: '#9CA3AF',
        },
      ],
      accentBar: {
        enabled: true,
        position: 'left',
        color: '#10B981',
        secondaryColor: '#D4A359',
        thickness: 7,
        radius: 0,
      },
      media: {
        kind: 'icon',
        position: 'left',
        size: 64,
        gap: 16,
        rounded: 24,
        bgColor: '#D4A359',
        bgOpacity: 0.16,
        iconId: 'shield',
        iconColor: '#E8C587',
      },
      paddingX: 22,
      paddingY: 16,
      lineGap: 5,
      borderRadius: 12,
      backgroundColor: '#0E1117',
      backgroundOpacity: 0.88,
      secondaryBgColor: '#171B24',
      borderColor: '#2B3140',
      borderWidth: 1,
    },
  },
  {
    id: 'lt_clean_mark',
    name: 'Nhãn Mark Góc Màn Hình',
    description: 'Nhãn thông tin thương hiệu tinh gọn, hiện đại đặt trên video',
    textAlign: 'left',
    x: 32,
    y: 84,
    maxWidthPercent: 68,
    config: {
      presetId: 'lt_clean_mark',
      lines: [
        {
          id: 'line_1',
          text: 'THIỆN LINH WOOD',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 32,
          fontWeight: '700',
          uppercase: true,
          letterSpacing: 1.2,
          color: '#FFFFFF',
        },
        {
          id: 'line_2',
          text: 'thienlinh.vn · Hotline: 0988 688 999',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 21,
          fontWeight: '500',
          color: '#E8C587',
        },
      ],
      accentBar: {
        enabled: true,
        position: 'left',
        color: '#D4A359',
        secondaryColor: '#F3D299',
        thickness: 5,
        radius: 3,
      },
      media: {
        kind: 'none',
        position: 'left',
        size: 48,
        gap: 12,
        rounded: 14,
        bgColor: '#D4A359',
        bgOpacity: 0.16,
        iconId: 'check',
        iconColor: '#D4A359',
      },
      paddingX: 20,
      paddingY: 13,
      lineGap: 4,
      borderRadius: 12,
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0.78,
      borderColor: 'rgba(212,163,89,0.35)',
      borderWidth: 1,
    },
  },
];

export function cloneLowerThirdConfig(cfg: LowerThirdConfig): LowerThirdConfig {
  return {
    ...cfg,
    lines: cfg.lines.map((l) => ({
      ...l,
      strokes: cloneTextStrokes(l.strokes),
      textShadow: cloneTextShadow(l.textShadow),
      titleAnimation: l.titleAnimation ? { ...l.titleAnimation } : undefined,
    })),
    accentBar: { ...cfg.accentBar },
    media: { ...cfg.media },
    extraCards: cfg.extraCards ? cfg.extraCards.map((c) => ({ ...c })) : undefined,
    extraBars: cfg.extraBars ? cfg.extraBars.map((b) => ({ ...b })) : undefined,
    extraMedia: cfg.extraMedia ? cfg.extraMedia.map((m) => ({ ...m })) : undefined,
    layerOrder: cfg.layerOrder ? [...cfg.layerOrder] : undefined,
    itemLayerOrder: cfg.itemLayerOrder ? [...cfg.itemLayerOrder] : undefined,
  };
}

export function buildLowerThirdFromTextConfig(
  textCfg?: TemplateTextConfig,
  fallbackFont = 'Be Vietnam Pro'
): LowerThirdConfig {
  if (textCfg?.lowerThird && textCfg.lowerThird.lines.length > 0) {
    return cloneLowerThirdConfig(textCfg.lowerThird);
  }
  const rawLines = (textCfg?.text || 'TIÊU ĐỀ CHÍNH\nMô tả phụ phía dưới')
    .split('\n')
    .map((s) => s.trim())
    .filter((s, i) => i === 0 || s.length > 0);

  const lines: LowerThirdLine[] = rawLines.map((lineText, idx) => ({
    id: `line_${idx + 1}`,
    text: lineText,
    fontFamily: idx === 0 ? textCfg?.fontFamily || fallbackFont : 'Be Vietnam Pro',
    fontSize:
      idx === 0
        ? Math.max(22, Math.min(84, textCfg?.fontSize || 38))
        : Math.max(18, Math.round((textCfg?.fontSize || 38) * 0.64)),
    fontWeight: idx === 0 ? textCfg?.fontWeight || '700' : '500',
    color: idx === 0 ? textCfg?.color || '#F5F5F7' : '#D4A359',
    strokes: idx === 0 ? cloneTextStrokes(textCfg?.strokes) : undefined,
    textShadow: idx === 0 ? cloneTextShadow(textCfg?.textShadow) : undefined,
  }));

  return {
    presetId: 'custom',
    lines,
    accentBar: {
      enabled: true,
      position: 'left',
      color: '#D4A359',
      thickness: 7,
      radius: 0,
    },
    media: {
      kind: 'none',
      position: 'left',
      size: 56,
      gap: 14,
      rounded: 18,
      bgColor: '#D4A359',
      bgOpacity: 0.16,
      iconId: 'award',
      iconColor: '#D4A359',
    },
    paddingX: 24,
    paddingY: 16,
    lineGap: 6,
    borderRadius: 10,
    backgroundColor: textCfg?.backgroundColor || '#0B0C0E',
    backgroundOpacity: textCfg?.backgroundOpacity ?? 0.84,
  };
}

export function deriveSummaryFromLowerThird(lt: LowerThirdConfig): {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700';
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
} {
  const first = lt.lines[0];
  const rawWeight = first?.fontWeight ?? '700';
  const safeWeight: '400' | '500' | '600' | '700' =
    rawWeight === '800' ? '700' : rawWeight;
  return {
    text: lt.lines.map((l) => l.text).join('\n'),
    fontFamily: first?.fontFamily || 'Be Vietnam Pro',
    fontSize: first?.fontSize || 36,
    fontWeight: safeWeight,
    color: first?.color || '#F5F5F7',
    backgroundColor: lt.backgroundColor || '#0B0C0E',
    backgroundOpacity: lt.backgroundOpacity ?? 0.85,
    strokes: undefined,
    textShadow: undefined,
  };
}

export function buildTextConfigFromLowerThird(
  lt: LowerThirdConfig,
  layout: {
    textAlign?: TextAlignment;
    x?: number;
    y?: number;
    maxWidthPercent?: number;
    opacity?: number;
    rotation?: number;
    titleAnimation?: TitleAnimationConfig;
  } = {}
): TemplateTextConfig {
  const summary = deriveSummaryFromLowerThird(lt);
  return {
    text: summary.text,
    fontFamily: summary.fontFamily,
    fontSize: summary.fontSize,
    fontWeight: summary.fontWeight,
    color: summary.color,
    backgroundColor: summary.backgroundColor,
    backgroundOpacity: summary.backgroundOpacity,
    textAlign: layout.textAlign ?? 'left',
    x: layout.x ?? 35,
    y: layout.y ?? 82,
    maxWidthPercent: layout.maxWidthPercent ?? 74,
    opacity: layout.opacity ?? 1,
    rotation: layout.rotation ?? 0,
    strokes: summary.strokes,
    textShadow: summary.textShadow,
    lowerThird: cloneLowerThirdConfig(lt),
    ...(layout.titleAnimation && layout.titleAnimation.preset !== 'none'
      ? { titleAnimation: { ...layout.titleAnimation } }
      : {}),
  };
}

export function createDefaultTitleTemplatesFromPresets(): TitleDesignTemplate[] {
  const now = 1740000000000;
  return LOWER_THIRD_PRESETS.map((preset, idx) => ({
    id: `ttpl_${preset.id}`,
    name: preset.name,
    category: idx === 3 ? 'badge' : idx === 1 ? 'news' : 'lower_third',
    description: preset.description,
    tier: 'free',
    enabled: true,
    duration: 4.5,
    textConfig: buildTextConfigFromLowerThird(preset.config, {
      textAlign: preset.textAlign,
      x: preset.x,
      y: preset.y,
      maxWidthPercent: preset.maxWidthPercent,
      opacity: 1,
    }),
    createdAt: now + idx,
    updatedAt: now + idx,
    createdBy: 'Thiện Linh System',
  }));
}

