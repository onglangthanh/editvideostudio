import {
  MotionTitleAspectRatio,
  MotionTitleCategory,
  MotionTitleClipPayload,
  MotionTitleTemplate,
  OpeningTitleThemeId,
} from '../types';
import { LOWER_THIRDS_TEMPLATES } from './catalogLowerThirds';
import { TITLE_SEQUENCES_TEMPLATES } from './catalogTitleSequences';
import { OPENING_TEMPLATES } from './catalogOpening';
import { ENDING_TEMPLATES } from './catalogEnding';
import { BATCH1_20_TEMPLATES } from './catalogBatch1';
import { CATALOG_OPENING_TITLES_2D } from './catalogOpeningTitles2D';
import { applyLegacyAuditMetadata } from './legacyAuditInventory';

const LEGACY_60_ENRICHED: MotionTitleTemplate[] = [
  ...LOWER_THIRDS_TEMPLATES,
  ...TITLE_SEQUENCES_TEMPLATES,
  ...OPENING_TEMPLATES,
  ...ENDING_TEMPLATES,
].map(applyLegacyAuditMetadata);

export const BUILTIN_MOTION_TITLE_TEMPLATES: MotionTitleTemplate[] = [
  ...CATALOG_OPENING_TITLES_2D,
  ...LEGACY_60_ENRICHED,
  ...BATCH1_20_TEMPLATES,
];

export interface MotionTitleCategoryMeta {
  id: MotionTitleCategory;
  label: string;
  shortLabel: string;
  targetCount: number;
  description: string;
  isOpeningTheme?: boolean;
}

export const OPENING_TITLE_CATEGORIES: (MotionTitleCategoryMeta & { id: OpeningTitleThemeId })[] = [
  {
    id: 'documentary',
    label: '1. Documentary · Phim tài liệu',
    shortLabel: 'Documentary',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Hồ sơ tư liệu, ký sự địa lý & phóng sự điều tra có nhịp điềm tĩnh và chiều sâu thông tin',
  },
  {
    id: 'drama',
    label: '2. Drama · Tâm lý kịch tính',
    shortLabel: 'Drama',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Ánh sáng tương phản mạnh, blur tiêu cự & split text giàu cao trào tâm lý điện ảnh',
  },
  {
    id: 'advertising',
    label: '3. Advertising · Quảng cáo thương mại',
    shortLabel: 'Advertising',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Mở đầu chiến dịch sản phẩm, thương hiệu cao cấp & pop impact sắc nét thu hút 3 giây đầu',
  },
  {
    id: 'romantic',
    label: '4. Romantic · Trữ tình lãng mạn',
    shortLabel: 'Romantic',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Nhạc trữ tình, đám cưới & kỷ niệm với thư pháp viết tay, oval ánh nắng và màu ấm',
  },
  {
    id: 'experimental',
    label: '5. Experimental · Thể nghiệm sáng tạo',
    shortLabel: 'Experimental',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Kinetic typography lệch trục, radial iris & Swiss poster phá cách giàu cá tính thị giác',
  },
  {
    id: 'editorial',
    label: '6. Editorial · Tạp chí & Kể chuyện',
    shortLabel: 'Editorial',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Bố cục báo chí, video essay hai cột & trích dẫn sách nói phân cấp typography chuẩn mực',
  },
  {
    id: 'retro',
    label: '7. Retro · Hoài cổ & Vintage',
    shortLabel: 'Retro',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Bảng hiệu Sài Gòn xưa, băng từ VHS scanline & huy hiệu thập niên 70 ấm áp hoài niệm',
  },
  {
    id: 'industrial',
    label: '8. Industrial · Công nghiệp & Công nghệ',
    shortLabel: 'Industrial',
    targetCount: 3,
    isOpeningTheme: true,
    description: 'Bản vẽ kiến trúc CAD, kết cấu thép nặng & mạng lưới HUD công nghệ chính xác',
  },
];

export const MOTION_TITLE_CATEGORIES: MotionTitleCategoryMeta[] = [
  {
    id: 'lower_thirds',
    label: 'Lower Thirds',
    shortLabel: 'Lower Thirds',
    targetCount: 40,
    description: 'Thẻ giới thiệu tên, chức danh, tin tức & phóng sự đặt góc màn hình',
  },
  {
    id: 'title_sequences',
    label: 'Title Sequences',
    shortLabel: 'Title Sequences',
    targetCount: 40,
    description: 'Tiêu đề phân cảnh Kinetic, Mask Reveal, Split Screen & Hình học',
  },
  {
    id: 'opening',
    label: 'Opening / Intro',
    shortLabel: 'Opening',
    targetCount: 30,
    description: 'Màn mở đầu thương hiệu, Logo Reveal, Geometric Assembly & Điện ảnh',
  },
  {
    id: 'ending',
    label: 'Ending / Outro',
    shortLabel: 'Ending',
    targetCount: 30,
    description: 'Màn kết thúc, thông tin liên hệ, nút CTA & chữ ký thương hiệu',
  },
  {
    id: 'infographics_data',
    label: 'Infographics & Data',
    shortLabel: 'Infographics',
    targetCount: 30,
    description: 'Thẻ số liệu KPI, thanh tiến độ, bảng so sánh A/B & mốc thời gian',
  },
  {
    id: 'quote_statement',
    label: 'Quote & Statement',
    shortLabel: 'Quotes',
    targetCount: 25,
    description: 'Trích dẫn tạp chí, tuyên ngôn thương hiệu & thông điệp tối giản',
  },
  {
    id: 'transitions_section',
    label: 'Transitions & Section',
    shortLabel: 'Transitions',
    targetCount: 25,
    description: 'Chuyển cảnh chia chương, màn trập hình học & tấm chia đôi rạp phim',
  },
  {
    id: 'callouts_labels',
    label: 'Callouts & Labels',
    shortLabel: 'Callouts',
    targetCount: 30,
    description: 'Mũi tên chỉ điểm kỹ thuật, nhãn thông số HUD & thẻ nổi Highlight',
  },
];

export const ALL_MOTION_TITLE_CATEGORIES: MotionTitleCategoryMeta[] = [
  ...OPENING_TITLE_CATEGORIES,
  ...MOTION_TITLE_CATEGORIES,
];

export function cloneMotionTitleTemplate(template: MotionTitleTemplate): MotionTitleTemplate {
  return JSON.parse(JSON.stringify(template)) as MotionTitleTemplate;
}

export function buildDefaultUserValues(template: MotionTitleTemplate): {
  userValues: Record<string, string>;
  userColors: Record<string, string>;
  userLogos: Record<string, string>;
} {
  const userValues: Record<string, string> = {};
  const userColors: Record<string, string> = {};
  const userLogos: Record<string, string> = {};

  for (const f of template.userEditableFields) {
    if (f.type === 'color') {
      userColors[f.key] = f.defaultValue;
    } else if (f.type === 'logo' || f.type === 'image') {
      userLogos[f.key] = f.defaultValue;
    } else {
      userValues[f.key] = f.defaultValue;
    }
  }
  return { userValues, userColors, userLogos };
}

export function createMotionTitlePayloadFromTemplate(
  template: MotionTitleTemplate,
  aspectRatio: MotionTitleAspectRatio = '16:9'
): MotionTitleClipPayload {
  const defaults = buildDefaultUserValues(template);
  return {
    templateId: template.id,
    templateSnapshot: cloneMotionTitleTemplate(template),
    aspectRatio,
    userValues: defaults.userValues,
    userColors: defaults.userColors,
    userLogos: defaults.userLogos,
    selectedVariantId: template.allowedAnimationVariants[0]?.id ?? 'standard',
  };
}
