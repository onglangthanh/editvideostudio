import {
  BuiltInTitleAnimationPresetId,
  TextClip,
  TitleAnimationCategory,
  TitleAnimationConfig,
  TitleAnimationEasing,
  TitleAnimationPresetId,
  TitleCursorStyle,
  TitleMaskMode,
  TitleTrimPathMode,
} from '../types/studio';
import {
  CustomTitleAnimationPreset,
  TitleAnimationCodeMode,
  TitleAnimationVisualOverride,
} from '../types/template';
import { evaluateSafeAnimationCode } from './safeAnimationCode';

export interface TitleAnimationPresetInfo {
  id: TitleAnimationPresetId;
  label: string;
  shortLabel: string;
  description: string;
  category: TitleAnimationCategory;
  defaultConfig: TitleAnimationConfig;
  isCustom?: boolean;
  isBuiltInOverridden?: boolean;
  enabled?: boolean;
  editorKind?: 'visual' | 'code';
  codeMode?: TitleAnimationCodeMode;
  code?: string;
}

export const TITLE_ANIMATION_CATEGORIES: Array<{
  id: TitleAnimationCategory;
  label: string;
}> = [
  { id: 'mask', label: 'Mask (Mặt nạ)' },
  { id: 'popup', label: 'Popup & Spring' },
  { id: 'typewriter', label: 'Máy chữ & Con trỏ' },
  { id: 'trimpath', label: 'Trim Path (Viền vẽ)' },
  { id: 'motion', label: 'Chuyển động Pro' },
  { id: 'fade', label: 'Mờ dần (Fade)' },
  { id: 'custom', label: 'Tùy chỉnh' },
];

export const TITLE_ANIMATION_PRESETS: TitleAnimationPresetInfo[] = [
  // ---------- MASK (Mặt nạ AE) ----------
  {
    id: 'mask_wipe_up',
    label: 'Mask Slide Up',
    shortLabel: 'Mask Up',
    category: 'mask',
    description: 'Mặt nạ Track Matte ẩn cạnh dưới, chữ trượt mượt từ đường ranh vào khung.',
    defaultConfig: {
      preset: 'mask_wipe_up',
      startOffsetSec: 0,
      entranceDuration: 0.72,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_expo',
      baseOpacity: 1,
      slideDistancePct: 6,
      maskMode: 'inset_up',
      maskReverseExit: true,
    },
  },
  {
    id: 'mask_split_center',
    label: 'Mask Split Center',
    shortLabel: 'Mask Split',
    category: 'mask',
    description: 'Mở rèm mặt nạ từ tâm ra hai bên kết hợp thu gọn giãn chữ chuẩn AE.',
    defaultConfig: {
      preset: 'mask_split_center',
      startOffsetSec: 0,
      entranceDuration: 0.75,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      maxLetterSpacingPx: 14,
      maskMode: 'split_h',
      maskReverseExit: true,
    },
  },
  {
    id: 'mask_diagonal_slash',
    label: 'Mask Quét chéo AE',
    shortLabel: 'Mask Slash',
    category: 'mask',
    description: 'Mặt nạ cắt chéo năng động quét lộ tiêu đề kiểu Broadcast & TVC.',
    defaultConfig: {
      preset: 'mask_diagonal_slash',
      startOffsetSec: 0,
      entranceDuration: 0.68,
      holdDuration: 1.8,
      exitDuration: 0.42,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      slideDistanceX: -3.5,
      maskMode: 'diagonal',
      maskReverseExit: true,
    },
  },
  {
    id: 'mask_iris_circle',
    label: 'Mask Vòng tròn Iris',
    shortLabel: 'Mask Iris',
    category: 'mask',
    description: 'Mặt nạ hình tròn mở rộng từ tâm lan tỏa ra toàn khung chữ.',
    defaultConfig: {
      preset: 'mask_iris_circle',
      startOffsetSec: 0,
      entranceDuration: 0.78,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      startScale: 0.9,
      maskMode: 'iris',
      maskReverseExit: true,
    },
  },
  {
    id: 'wipe_reveal',
    label: 'Mask Quét ngang',
    shortLabel: 'Mask Wipe',
    category: 'mask',
    description: 'Mở mặt nạ quét ngang từ trái sang phải sắc nét, hiện đại.',
    defaultConfig: {
      preset: 'wipe_reveal',
      startOffsetSec: 0,
      entranceDuration: 0.68,
      holdDuration: 1.8,
      exitDuration: 0.42,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      slideDistanceX: -2,
      maskMode: 'wipe_right',
      maskReverseExit: false,
    },
  },

  // ---------- POPUP & SPRING ----------
  {
    id: 'popup_spring',
    label: 'Popup Spring Pro',
    shortLabel: 'Popup Pro',
    category: 'popup',
    description: 'Bật nảy lò xo quá đà nhẹ (Overshoot Back) sắc nét như After Effects.',
    defaultConfig: {
      preset: 'popup_spring',
      startOffsetSec: 0,
      entranceDuration: 0.62,
      holdDuration: 1.8,
      exitDuration: 0.38,
      easing: 'ease_out_back',
      baseOpacity: 1,
      startScale: 0.45,
      overshootAmount: 0.16,
      slideDistancePct: 2.5,
    },
  },
  {
    id: 'popup_3d_flip',
    label: 'Popup Lật mở 3D',
    shortLabel: 'Flip Pop',
    category: 'popup',
    description: 'Lật mở theo chiều dọc kết hợp nghiêng động học kiểu Lower-Third Pro.',
    defaultConfig: {
      preset: 'popup_3d_flip',
      startOffsetSec: 0,
      entranceDuration: 0.65,
      holdDuration: 1.8,
      exitDuration: 0.4,
      easing: 'ease_out_back',
      baseOpacity: 1,
      startScale: 0.88,
      skewXDeg: 10,
      overshootAmount: 0.1,
    },
  },
  {
    id: 'popup_elastic_drop',
    label: 'Popup Rơi đàn hồi',
    shortLabel: 'Elastic Drop',
    category: 'popup',
    description: 'Rơi từ trên xuống với nhịp đàn hồi tự nhiên và thu phóng nhẹ khi tiếp đất.',
    defaultConfig: {
      preset: 'popup_elastic_drop',
      startOffsetSec: 0,
      entranceDuration: 0.78,
      holdDuration: 1.7,
      exitDuration: 0.4,
      easing: 'spring',
      baseOpacity: 1,
      startScale: 0.82,
      slideDistancePct: -7.5,
      overshootAmount: 0.22,
    },
  },
  {
    id: 'bounce_pop',
    label: 'Bounce Pop',
    shortLabel: 'Bounce',
    category: 'popup',
    description: 'Bật nảy đàn hồi nhanh và gọn gàng cho nhãn hoặc tiêu đề ngắn.',
    defaultConfig: {
      preset: 'bounce_pop',
      startOffsetSec: 0,
      entranceDuration: 0.6,
      holdDuration: 1.8,
      exitDuration: 0.38,
      easing: 'spring',
      baseOpacity: 1,
      startScale: 0.65,
      overshootAmount: 0.2,
    },
  },

  // ---------- TYPEWRITER & CON TRỎ ĐÁNH CHỮ ----------
  {
    id: 'typewriter_cursor',
    label: 'Máy chữ + Con trỏ |',
    shortLabel: 'Type + |',
    category: 'typewriter',
    description: 'Đánh máy chuẩn dấu tiếng Việt kèm con trỏ đứng nhấp nháy bám sát cuối dòng.',
    defaultConfig: {
      preset: 'typewriter_cursor',
      startOffsetSec: 0,
      entranceDuration: 1.15,
      holdDuration: 1.8,
      exitDuration: 0.35,
      easing: 'linear',
      baseOpacity: 1,
      useTypewriter: true,
      cursorStyle: 'bar',
      cursorBlinkHz: 2.2,
      cursorColor: '#5BC0BE',
    },
  },
  {
    id: 'typewriter_block_cursor',
    label: 'Terminal Con trỏ ▌',
    shortLabel: 'Type + ▌',
    category: 'typewriter',
    description: 'Máy chữ tốc độ cao với con trỏ khối vuông phát sáng phong cách công nghệ.',
    defaultConfig: {
      preset: 'typewriter_block_cursor',
      startOffsetSec: 0,
      entranceDuration: 0.95,
      holdDuration: 1.8,
      exitDuration: 0.35,
      easing: 'linear',
      baseOpacity: 1,
      useTypewriter: true,
      cursorStyle: 'block',
      cursorBlinkHz: 2.8,
      cursorColor: '#D4A359',
      glowStrength: 0.25,
      glowColor: '#D4A359',
    },
  },
  {
    id: 'typewriter_underline_cursor',
    label: 'Máy chữ Con trỏ _',
    shortLabel: 'Type + _',
    category: 'typewriter',
    description: 'Gõ chữ tinh gọn kèm gạch chân nhấp nháy mang cảm giác biên tập báo chí.',
    defaultConfig: {
      preset: 'typewriter_underline_cursor',
      startOffsetSec: 0,
      entranceDuration: 1.05,
      holdDuration: 1.8,
      exitDuration: 0.4,
      easing: 'linear',
      baseOpacity: 1,
      useTypewriter: true,
      cursorStyle: 'underscore',
      cursorBlinkHz: 2,
    },
  },
  {
    id: 'typewriter',
    label: 'Typewriter Cổ điển',
    shortLabel: 'Typewriter',
    category: 'typewriter',
    description: 'Chữ xuất hiện từng ký tự mượt mà, giữ nguyên dấu tiếng Việt.',
    defaultConfig: {
      preset: 'typewriter',
      startOffsetSec: 0,
      entranceDuration: 1.0,
      holdDuration: 1.8,
      exitDuration: 0.35,
      easing: 'linear',
      baseOpacity: 1,
      useTypewriter: true,
      cursorStyle: 'none',
    },
  },

  // ---------- TRIM PATH (VẼ ĐƯỜNG VIỀN AE) ----------
  {
    id: 'trimpath_underline',
    label: 'Trim Path Gạch chân',
    shortLabel: 'Trim Line',
    category: 'trimpath',
    description: 'Đường viền mảnh tự vẽ từ 0→100% dưới chân tiêu đề và thu gọn khi thoát.',
    defaultConfig: {
      preset: 'trimpath_underline',
      startOffsetSec: 0,
      entranceDuration: 0.78,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      slideDistancePct: 2.8,
      trimPathMode: 'underline',
      trimPathColor: '#D4A359',
      trimPathWidthPx: 4,
      trimPathPaddingPx: 10,
      trimPathRadiusPx: 4,
    },
  },
  {
    id: 'trimpath_box',
    label: 'Trim Path Khung viền',
    shortLabel: 'Trim Box',
    category: 'trimpath',
    description: 'Đường viền khép kín chạy vòng quanh khung tiêu đề chuẩn hiệu ứng Trim Path AE.',
    defaultConfig: {
      preset: 'trimpath_box',
      startOffsetSec: 0,
      entranceDuration: 0.88,
      holdDuration: 1.8,
      exitDuration: 0.48,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      startScale: 0.96,
      trimPathMode: 'box',
      trimPathColor: '#5BC0BE',
      trimPathWidthPx: 3,
      trimPathPaddingPx: 14,
      trimPathRadiusPx: 10,
    },
  },
  {
    id: 'trimpath_brackets',
    label: 'Trim Path Ngoặc [ ]',
    shortLabel: 'Trim [ ]',
    category: 'trimpath',
    description: 'Hai dấu ngoặc vuông mở từ tâm vẽ khung hai bên tiêu đề cực kỳ gọn mắt.',
    defaultConfig: {
      preset: 'trimpath_brackets',
      startOffsetSec: 0,
      entranceDuration: 0.75,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      maxLetterSpacingPx: 10,
      trimPathMode: 'brackets',
      trimPathColor: '#D4A359',
      trimPathWidthPx: 3.5,
      trimPathPaddingPx: 14,
      trimPathRadiusPx: 4,
    },
  },

  // ---------- MOTION & FOCUS PRO ----------
  {
    id: 'cinema_tracking_focus',
    label: 'Cinema Focus & Tracking',
    shortLabel: 'Cinema Focus',
    category: 'motion',
    description: 'Lấy nét quang học từ mờ sang sắc nét kết hợp thu gọn giãn chữ điện ảnh.',
    defaultConfig: {
      preset: 'cinema_tracking_focus',
      startOffsetSec: 0,
      entranceDuration: 0.92,
      holdDuration: 1.8,
      exitDuration: 0.55,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      maxBlurPx: 16,
      maxLetterSpacingPx: 18,
      startScale: 1.06,
      endScale: 1,
    },
  },
  {
    id: 'letter_spacing_reveal',
    label: 'Letter Spacing Reveal',
    shortLabel: 'Tracking',
    category: 'motion',
    description: 'Chữ thu gọn khoảng cách ký tự từ rộng về chuẩn mực điện ảnh.',
    defaultConfig: {
      preset: 'letter_spacing_reveal',
      startOffsetSec: 0,
      entranceDuration: 0.85,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      maxLetterSpacingPx: 24,
    },
  },
  {
    id: 'blur_reveal',
    label: 'Blur Reveal',
    shortLabel: 'Blur Focus',
    category: 'motion',
    description: 'Chuyển từ mờ ống kính sang sắc nét rõ ràng chuẩn phim doanh nghiệp.',
    defaultConfig: {
      preset: 'blur_reveal',
      startOffsetSec: 0,
      entranceDuration: 0.8,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      maxBlurPx: 18,
      startScale: 1.04,
    },
  },
  {
    id: 'slide_up',
    label: 'Slide Up',
    shortLabel: 'Slide Up',
    category: 'motion',
    description: 'Trượt nhẹ từ dưới lên kèm mờ dần, hiện đại và tinh tế.',
    defaultConfig: {
      preset: 'slide_up',
      startOffsetSec: 0,
      entranceDuration: 0.65,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      slideDistancePct: 5.5,
    },
  },
  {
    id: 'slide_down',
    label: 'Slide Down',
    shortLabel: 'Slide Down',
    category: 'motion',
    description: 'Trượt nhẹ từ trên xuống thanh lịch cho tiêu đề phụ hoặc trích dẫn.',
    defaultConfig: {
      preset: 'slide_down',
      startOffsetSec: 0,
      entranceDuration: 0.65,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      slideDistancePct: -5.5,
    },
  },
  {
    id: 'slow_zoom_in',
    label: 'Slow Zoom In',
    shortLabel: 'Slow Zoom',
    category: 'motion',
    description: 'Thu phóng chậm rãi suốt thời gian hiển thị tạo chiều sâu không gian.',
    defaultConfig: {
      preset: 'slow_zoom_in',
      startOffsetSec: 0,
      entranceDuration: 0.65,
      holdDuration: 2.2,
      exitDuration: 0.5,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      startScale: 0.94,
      endScale: 1.07,
    },
  },
  {
    id: 'tilt_swing',
    label: 'Tilt Swing',
    shortLabel: 'Tilt Swing',
    category: 'motion',
    description: 'Xoay nghiêng góc nhẹ rồi cân thẳng vào vị trí tiêu điểm.',
    defaultConfig: {
      preset: 'tilt_swing',
      startOffsetSec: 0,
      entranceDuration: 0.7,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_out_back',
      baseOpacity: 1,
      rotationDeg: -7,
      startScale: 0.92,
    },
  },
  {
    id: 'float_wave',
    label: 'Float Wave',
    shortLabel: 'Float Wave',
    category: 'motion',
    description: 'Bồng bềnh lơ lửng nhẹ nhàng theo nhịp sóng sin liên tục.',
    defaultConfig: {
      preset: 'float_wave',
      startOffsetSec: 0,
      entranceDuration: 0.6,
      holdDuration: 2.0,
      exitDuration: 0.45,
      easing: 'ease_in_out_cubic',
      baseOpacity: 1,
      slideDistancePct: 1.5,
    },
  },
  {
    id: 'glitch_snap',
    label: 'Glitch Snap',
    shortLabel: 'Glitch',
    category: 'motion',
    description: 'Rung nhiễu kỹ thuật số ngắn ở điểm mở đầu tạo cảm giác công nghệ.',
    defaultConfig: {
      preset: 'glitch_snap',
      startOffsetSec: 0,
      entranceDuration: 0.55,
      holdDuration: 1.8,
      exitDuration: 0.35,
      easing: 'linear',
      baseOpacity: 1,
      slideDistanceX: 2.4,
      skewXDeg: 14,
    },
  },
  {
    id: 'kinetic_skew',
    label: 'Kinetic Skew',
    shortLabel: 'Skew Slide',
    category: 'motion',
    description: 'Lao ngang tốc độ cao kèm độ nghiêng động học (Motion Skew).',
    defaultConfig: {
      preset: 'kinetic_skew',
      startOffsetSec: 0,
      entranceDuration: 0.62,
      holdDuration: 1.6,
      exitDuration: 0.45,
      easing: 'ease_out_quart',
      baseOpacity: 1,
      slideDistanceX: -8.5,
      skewXDeg: -18,
    },
  },
  {
    id: 'flash_pulse',
    label: 'Shimmer Pulse',
    shortLabel: 'Shimmer',
    category: 'motion',
    description: 'Tỏa sáng nhẹ và co giãn nhịp nhàng thu hút ánh nhìn.',
    defaultConfig: {
      preset: 'flash_pulse',
      startOffsetSec: 0,
      entranceDuration: 0.65,
      holdDuration: 1.8,
      exitDuration: 0.45,
      easing: 'ease_in_out_cubic',
      baseOpacity: 1,
      glowStrength: 0.85,
      glowColor: '#5BC0BE',
    },
  },

  // ---------- FADE (MỜ DẦN) ----------
  {
    id: 'fade_in_out',
    label: 'Fade In & Out',
    shortLabel: 'Fade In/Out',
    category: 'fade',
    description: 'Vào dịu và kết thúc êm ái, giữ trọng tâm nội dung.',
    defaultConfig: {
      preset: 'fade_in_out',
      startOffsetSec: 0,
      entranceDuration: 0.55,
      holdDuration: 1.8,
      exitDuration: 0.55,
      easing: 'ease_in_out_cubic',
      baseOpacity: 1,
      startScale: 0.985,
    },
  },
  {
    id: 'cinematic_fade_in',
    label: 'Cinematic Fade In',
    shortLabel: 'Fade In',
    category: 'fade',
    description: 'Hiện dần mượt mà chuẩn điện ảnh, giữ trọn sự sang trọng.',
    defaultConfig: {
      preset: 'cinematic_fade_in',
      startOffsetSec: 0,
      entranceDuration: 0.7,
      holdDuration: 2.0,
      exitDuration: 0.3,
      easing: 'ease_out_cubic',
      baseOpacity: 1,
      startScale: 0.985,
    },
  },
  {
    id: 'cinematic_fade_out',
    label: 'Cinematic Fade Out',
    shortLabel: 'Fade Out',
    category: 'fade',
    description: 'Xuất hiện ngay lập tức và mờ dần êm ái ở phần kết.',
    defaultConfig: {
      preset: 'cinematic_fade_out',
      startOffsetSec: 0,
      entranceDuration: 0.2,
      holdDuration: 2.0,
      exitDuration: 0.75,
      easing: 'ease_in_cubic',
      baseOpacity: 1,
    },
  },
];

// ---------- Synced Admin Custom, Visual Override, Deleted & Disabled Presets Registry ----------

let registeredCustomPresets: CustomTitleAnimationPreset[] = [];
let disabledPresetIdSet = new Set<string>();
let deletedPresetIdSet = new Set<string>();
let builtInOverrideMap: Record<string, TitleAnimationVisualOverride> = {};
const customPresetListeners = new Set<() => void>();

export function syncCustomTitleAnimations(
  customList?: CustomTitleAnimationPreset[] | null,
  disabledIds?: string[] | null,
  overridesMap?: Record<string, TitleAnimationVisualOverride> | null,
  deletedIds?: string[] | null
): void {
  registeredCustomPresets = Array.isArray(customList) ? [...customList] : [];
  disabledPresetIdSet = new Set(Array.isArray(disabledIds) ? disabledIds : []);
  deletedPresetIdSet = new Set(Array.isArray(deletedIds) ? deletedIds : []);
  builtInOverrideMap =
    overridesMap && typeof overridesMap === 'object' ? { ...overridesMap } : {};
  for (const listener of customPresetListeners) {
    try {
      listener();
    } catch {
      // ignore subscriber errors
    }
  }
}

export function subscribeCustomTitleAnimations(listener: () => void): () => void {
  customPresetListeners.add(listener);
  return () => {
    customPresetListeners.delete(listener);
  };
}

function customPresetToInfo(item: CustomTitleAnimationPreset): TitleAnimationPresetInfo {
  const isVisual = item.editorKind === 'visual' || (!item.code?.trim() && Boolean(item.visualConfig));
  const vCfg = item.visualConfig ?? {};
  return {
    id: item.id,
    label: item.label,
    shortLabel: item.shortLabel || item.label,
    description:
      item.description ||
      (isVisual
        ? 'Hiệu ứng tùy chỉnh bằng bảng thông số trực quan.'
        : 'Hiệu ứng chữ tùy biến bằng code.'),
    category: item.category ?? 'custom',
    isCustom: true,
    enabled: item.enabled,
    editorKind: isVisual ? 'visual' : 'code',
    codeMode: item.codeMode,
    code: item.code,
    defaultConfig: {
      preset: item.id,
      startOffsetSec: vCfg.startOffsetSec ?? 0,
      entranceDuration: vCfg.entranceDuration ?? item.entranceDuration ?? 0.75,
      holdDuration: vCfg.holdDuration ?? item.holdDuration ?? 1.6,
      exitDuration: vCfg.exitDuration ?? item.exitDuration ?? 0.45,
      easing: vCfg.easing ?? 'ease_out_cubic',
      baseOpacity: vCfg.baseOpacity ?? 1,
      ...vCfg,
      ...(!isVisual && item.code
        ? {
            customCode: item.code,
            customCodeMode: item.codeMode,
          }
        : {}),
    },
  };
}

function applyBuiltInOverrideToInfo(p: TitleAnimationPresetInfo): TitleAnimationPresetInfo {
  const ov = builtInOverrideMap[p.id];
  if (!ov) {
    return {
      ...p,
      isCustom: false,
      isBuiltInOverridden: false,
      enabled: !disabledPresetIdSet.has(p.id),
      editorKind: 'visual',
    };
  }
  return {
    ...p,
    label: ov.label?.trim() || p.label,
    shortLabel: ov.shortLabel?.trim() || p.shortLabel,
    description: ov.description?.trim() || p.description,
    category: ov.category ?? p.category,
    isCustom: false,
    isBuiltInOverridden: true,
    enabled: !disabledPresetIdSet.has(p.id),
    editorKind: 'visual',
    defaultConfig: {
      ...p.defaultConfig,
      ...ov.config,
      preset: p.id,
    },
  };
}

export function getAllManagedTitleAnimationPresets(): TitleAnimationPresetInfo[] {
  const builtIns = TITLE_ANIMATION_PRESETS.filter((p) => !deletedPresetIdSet.has(p.id)).map(
    applyBuiltInOverrideToInfo
  );
  const customs = registeredCustomPresets.map(customPresetToInfo);
  return [...builtIns, ...customs];
}

export function getDeletedBuiltInTitleAnimationPresets(): TitleAnimationPresetInfo[] {
  return TITLE_ANIMATION_PRESETS.filter((p) => deletedPresetIdSet.has(p.id)).map((p) => ({
    ...p,
    isCustom: false,
    enabled: false,
    editorKind: 'visual',
  }));
}

export function getAvailableTitleAnimationPresets(
  allowedPresets?: TitleAnimationPresetId[]
): TitleAnimationPresetInfo[] {
  const allEnabled = getAllManagedTitleAnimationPresets().filter((p) => p.enabled !== false);
  if (!allowedPresets || allowedPresets.length === 0) {
    return allEnabled.length > 0 ? allEnabled : TITLE_ANIMATION_PRESETS.slice(0, 6);
  }
  const allowedSet = new Set(allowedPresets);
  const filtered = allEnabled.filter((p) => allowedSet.has(p.id));
  return filtered.length > 0 ? filtered : allEnabled;
}

export function getBuiltInEquivalentScript(presetId: BuiltInTitleAnimationPresetId | string): string {
  switch (presetId) {
    case 'typewriter':
    case 'typewriter_cursor':
    case 'typewriter_block_cursor':
    case 'typewriter_underline_cursor':
      return `// Hiện từng ký tự chuẩn dấu tiếng Việt
opacity = 1 - outP
reveal = inP`;
    case 'cinematic_fade_in':
      return `opacity = easeOut(inP)
scale = 0.985 + 0.015 * easeOut(inP)`;
    case 'cinematic_fade_out':
      return `opacity = 1 - easeIn(outP)`;
    case 'fade_in_out':
      return `e = easeInOut(inP)
opacity = e * (1 - outP)
scale = 0.985 + 0.015 * e`;
    case 'letter_spacing_reveal':
      return `e = easeOut(inP)
opacity = min(1, e * 1.25) * (1 - outP)
spacing = 26 * (1 - e)`;
    case 'blur_reveal':
    case 'cinema_tracking_focus':
      return `e = easeOut(inP)
opacity = min(1, e * 1.15) * (1 - outP)
blur = 18 * (1 - e)
scale = 1.04 - 0.04 * e`;
    case 'slide_up':
    case 'mask_wipe_up':
      return `e = easeOut(inP)
opacity = e * (1 - outP)
offsetY = 0.055 * (1 - e)`;
    case 'slow_zoom_in':
      return `opacity = min(1, easeOut(inP) * 1.2) * (1 - outP)
scale = lerp(0.94, 1.07, p)`;
    case 'bounce_pop':
    case 'popup_spring':
    case 'popup_elastic_drop':
      return `s = spring(inP)
opacity = min(1, easeOut(inP) * 1.5) * (1 - outP)
scale = 0.65 + 0.35 * s`;
    case 'wipe_reveal':
    case 'mask_split_center':
    case 'mask_diagonal_slash':
    case 'mask_iris_circle':
      return `e = easeOut(inP)
opacity = min(1, e * 1.4) * (1 - outP)
clip = e`;
    case 'slide_down':
      return `e = easeOut(inP)
opacity = e * (1 - outP)
offsetY = -0.055 * (1 - e)`;
    case 'tilt_swing':
      return `e = easeOut(inP)
opacity = min(1, e * 1.3) * (1 - outP)
rotate = -7 * (1 - e)
scale = 0.92 + 0.08 * e`;
    case 'float_wave':
      return `opacity = easeOut(inP) * (1 - outP)
offsetY = sin(t * 3.2) * 0.015`;
    case 'glitch_snap':
      return `active = inP < 0.85 ? 1 : 0
opacity = min(1, inP * 3) * (1 - outP)
offsetX = active * noise(round(t * 24)) * 0.025 * (1 - inP)
skewX = active * noise(round(t * 18) + 5) * 14 * (1 - inP)`;
    case 'kinetic_skew':
    case 'popup_3d_flip':
      return `e = easeOut(inP)
opacity = min(1, e * 1.3) * (1 - outP)
offsetX = -0.09 * (1 - e)
skewX = -18 * (1 - e)`;
    case 'flash_pulse':
    default:
      return `opacity = easeOut(inP) * (1 - outP)
glow = (0.35 + 0.55 * abs(sin(t * 3.5))) * (1 - outP)
scale = 1 + 0.025 * sin(t * 3.5)`;
  }
}

export function getTitleAnimationPresetConfig(
  preset: TitleAnimationPresetId,
  overrides?: Partial<TitleAnimationConfig>
): TitleAnimationConfig {
  if (preset === 'none') {
    return {
      preset: 'none',
      startOffsetSec: 0,
      entranceDuration: 0,
      holdDuration: 0,
      exitDuration: 0,
      easing: 'linear',
      baseOpacity: 1,
      ...overrides,
    };
  }
  const customFound = registeredCustomPresets.find((c) => c.id === preset);
  if (customFound) {
    return {
      ...customPresetToInfo(customFound).defaultConfig,
      ...overrides,
      preset,
    };
  }
  const found = TITLE_ANIMATION_PRESETS.find((p) => p.id === preset);
  const builtInBase = found?.defaultConfig ?? TITLE_ANIMATION_PRESETS[0].defaultConfig;
  const adminOv = builtInOverrideMap[preset]?.config;
  return {
    ...builtInBase,
    ...(adminOv ?? {}),
    ...overrides,
    preset,
  };
}

export function applyEasingCurve(t: number, easing: TitleAnimationEasing): number {
  const x = Math.max(0, Math.min(1, t));
  switch (easing) {
    case 'linear':
      return x;
    case 'ease_in_cubic':
      return x * x * x;
    case 'ease_in_out_cubic':
      return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
    case 'ease_out_quart':
      return 1 - Math.pow(1 - x, 4);
    case 'ease_out_expo':
      return x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
    case 'ease_out_back': {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
    }
    case 'spring':
      if (x <= 0) return 0;
      if (x >= 1) return 1;
      return 1 - Math.exp(-6.2 * x) * Math.cos(x * Math.PI * 3.2);
    case 'ease_out_cubic':
    default:
      return 1 - Math.pow(1 - x, 3);
  }
}

type IntlWithSegmenter = typeof Intl & {
  Segmenter?: new (
    locales?: string | string[],
    options?: { granularity?: 'grapheme' | 'word' | 'sentence' }
  ) => {
    segment: (input: string) => Iterable<{ segment: string }>;
  };
};

/**
 * Splits any Unicode string into user-perceived grapheme clusters so Vietnamese diacritics
 * (e.g. "ệ", "ữ", "ấ", NFD or NFC combining marks) are NEVER torn apart.
 */
export function segmentGraphemes(text: string): string[] {
  const normalized = (text || '').normalize('NFC');
  if (!normalized) return [];
  const intlObj = Intl as IntlWithSegmenter;
  if (typeof intlObj.Segmenter === 'function') {
    try {
      const seg = new intlObj.Segmenter('vi', { granularity: 'grapheme' });
      const out: string[] = [];
      for (const part of seg.segment(normalized)) {
        out.push(part.segment);
      }
      return out;
    } catch {
      // fallback below
    }
  }
  return Array.from(normalized);
}

/**
 * Slices string by grapheme cluster count cleanly preserving newlines and combining marks.
 */
export function sliceByGraphemes(text: string, count: number): string {
  if (count <= 0) return '';
  const clusters = segmentGraphemes(text);
  if (count >= clusters.length) return text.normalize('NFC');
  return clusters.slice(0, count).join('');
}

export interface EvaluatedTitleAnimation {
  opacity: number;
  scale: number;
  scaleX?: number;
  scaleY?: number;
  offsetXFraction: number;
  offsetYFraction: number;
  rotationDeg?: number;
  skewXDeg?: number;
  blurPxAt1080: number;
  letterSpacingPxAt1080: number;
  /** undefined = show full string; 0..1 normalized grapheme progress for typewriter */
  revealProgress?: number;
  /** Typewriter cursor styling & deterministic blink visibility */
  cursorStyle?: TitleCursorStyle;
  cursorVisible?: boolean;
  cursorColor?: string;
  /** undefined = unclipped; 0..1 mask progress */
  clipRevealFraction?: number;
  maskMode?: TitleMaskMode;
  /** Trim path vector stroke progress 0..1 and styling */
  trimPathMode?: TitleTrimPathMode;
  trimPathProgress?: number;
  trimPathStartOffset?: number;
  trimPathColor?: string;
  trimPathWidthPx?: number;
  trimPathPaddingPx?: number;
  trimPathRadiusPx?: number;
  /** 0..1.5 soft highlight glow */
  glowStrength?: number;
  glowColor?: string;
}

const BUILTIN_ID_SET = new Set<string>(TITLE_ANIMATION_PRESETS.map((p) => p.id));

/**
 * Frame-accurate deterministic evaluation of a TitleAnimationConfig.
 * Guarantee: In-place mini previews, Preview Canvas, WebCodecs OffscreenCanvas, and FFmpeg export use the exact same math.
 */
export function evaluateTitleAnimation(
  rawConfig: TitleAnimationConfig | undefined,
  localTimeSec: number,
  clipDurationSec: number
): EvaluatedTitleAnimation {
  const dur = Math.max(0.2, clipDurationSec);
  if (!rawConfig || rawConfig.preset === 'none') {
    return {
      opacity: 1,
      scale: 1,
      offsetXFraction: 0,
      offsetYFraction: 0,
      blurPxAt1080: 0,
      letterSpacingPxAt1080: 0,
    };
  }

  // Merge synced custom visual preset defaults or Admin built-in overrides seamlessly
  const registeredCustom = registeredCustomPresets.find((c) => c.id === rawConfig.preset);
  const builtInDefault = TITLE_ANIMATION_PRESETS.find((p) => p.id === rawConfig.preset)?.defaultConfig;
  const adminOverride = !rawConfig.paramOverrideApplied
    ? builtInOverrideMap[rawConfig.preset]?.config
    : undefined;

  const config: TitleAnimationConfig = registeredCustom
    ? {
        ...customPresetToInfo(registeredCustom).defaultConfig,
        ...rawConfig,
      }
    : builtInDefault
      ? {
          ...builtInDefault,
          ...(adminOverride ?? {}),
          ...rawConfig,
        }
      : rawConfig;

  const startOffset = Math.max(0, Math.min(dur * 0.4, config.startOffsetSec ?? 0));
  const activeSpan = Math.max(0.25, dur - startOffset);
  const t = localTimeSec - startOffset;

  const effectiveUseTypewriter =
    config.useTypewriter === true ||
    config.preset === 'typewriter' ||
    config.preset === 'typewriter_cursor' ||
    config.preset === 'typewriter_block_cursor' ||
    config.preset === 'typewriter_underline_cursor';

  if (t < 0 || localTimeSec > dur) {
    return {
      opacity: 0,
      scale: 1,
      offsetXFraction: 0,
      offsetYFraction: 0,
      blurPxAt1080: 0,
      letterSpacingPxAt1080: 0,
      revealProgress: effectiveUseTypewriter ? 0 : undefined,
      clipRevealFraction: config.maskMode && config.maskMode !== 'none' ? 0 : undefined,
      maskMode: config.maskMode,
      trimPathMode: config.trimPathMode,
      trimPathProgress: config.trimPathMode && config.trimPathMode !== 'none' ? 0 : undefined,
    };
  }

  const minHold = Math.min(activeSpan * 0.45, 0.8);
  const maxTransitionBudget = Math.max(0.1, activeSpan - minHold);

  let entDur = Math.max(0, config.entranceDuration ?? 0.65);
  let exitDur = Math.max(0, config.exitDuration ?? 0.45);
  if (entDur + exitDur > maxTransitionBudget) {
    const ratio = maxTransitionBudget / Math.max(0.001, entDur + exitDur);
    entDur *= ratio;
    exitDur *= ratio;
  }

  const entLinear = entDur > 0.01 ? Math.min(1, Math.max(0, t / entDur)) : 1;
  const entEased = applyEasingCurve(entLinear, config.easing ?? 'ease_out_cubic');

  const exitStart = activeSpan - exitDur;
  const exitLinear =
    exitDur > 0.01 && t > exitStart
      ? Math.min(1, Math.max(0, (t - exitStart) / exitDur))
      : 0;
  const exitEased = applyEasingCurve(exitLinear, 'ease_in_cubic');

  const baseOpacity = Math.max(0, Math.min(1, config.baseOpacity ?? 1));
  const overallProgress = Math.min(1, Math.max(0, t / activeSpan));

  // Custom script/keyframes code path (only when code mode is active & has code)
  const isCustomVisual = registeredCustom?.editorKind === 'visual';
  const activeCode = isCustomVisual
    ? undefined
    : config.customCode ?? registeredCustom?.code;
  const activeCodeMode =
    config.customCodeMode ?? registeredCustom?.codeMode ?? 'script';

  if (activeCode && activeCode.trim().length > 0) {
    return evaluateSafeAnimationCode(activeCode, activeCodeMode, {
      t,
      dur: activeSpan,
      p: overallProgress,
      inP: entLinear,
      outP: exitEased,
      baseOpacity,
    });
  }

  let opacity = baseOpacity;
  let scale = 1;
  let scaleX: number | undefined;
  let scaleY: number | undefined;
  let offsetXFraction = 0;
  let offsetYFraction = 0;
  let rotationDeg = 0;
  let skewXDeg = 0;
  let blurPxAt1080 = 0;
  let letterSpacingPxAt1080 = 0;
  let revealProgress: number | undefined;
  let cursorStyle: TitleCursorStyle | undefined;
  let cursorVisible: boolean | undefined;
  let cursorColor: string | undefined;
  let clipRevealFraction: number | undefined;
  let maskMode: TitleMaskMode | undefined;
  let trimPathMode: TitleTrimPathMode | undefined;
  let trimPathProgress: number | undefined;
  let glowStrength = 0;
  const glowColor = config.glowColor;

  // Special procedural presets first, while still honoring any Admin visual overrides
  if (config.preset === 'glitch_snap') {
    const active = entLinear < 0.85 ? 1 : 0;
    const step = Math.round(t * 24);
    const jitterX = Math.sin(step * 12.9898) * 43758.5453;
    const randX = (jitterX - Math.floor(jitterX)) * 2 - 1;
    const jitterS = Math.sin((step + 7) * 19.31) * 28411.12;
    const randS = (jitterS - Math.floor(jitterS)) * 2 - 1;
    const distX = (config.slideDistanceX ?? 2.4) / 100;
    const maxSkew = config.skewXDeg ?? 14;
    opacity = baseOpacity * Math.min(1, entLinear * 3) * (1 - exitEased);
    offsetXFraction = active * randX * distX * (1 - entLinear);
    skewXDeg = active * randS * maxSkew * (1 - entLinear);
  } else if (config.preset === 'float_wave') {
    const waveAmp = Math.abs(config.slideDistancePct ?? 1.5) / 100;
    opacity = baseOpacity * entEased * (1 - exitEased);
    offsetYFraction = Math.sin(t * 3.2) * waveAmp;
  } else if (config.preset === 'flash_pulse') {
    const baseGlow = config.glowStrength ?? 0.85;
    opacity = baseOpacity * entEased * (1 - exitEased);
    glowStrength =
      (0.35 * baseGlow + 0.65 * baseGlow * Math.abs(Math.sin(t * 3.5))) * (1 - exitEased);
    scale = 1 + 0.025 * Math.sin(t * 3.5);
  } else if (config.preset === 'slow_zoom_in') {
    const s0 = config.startScale ?? 0.94;
    const s1 = config.endScale ?? 1.07;
    opacity = baseOpacity * Math.min(1, entEased * 1.2) * (1 - exitEased);
    scale = s0 + (s1 - s0) * overallProgress;
  } else if (config.preset === 'popup_3d_flip') {
    const entProg = Math.min(1.25, entEased);
    opacity = baseOpacity * Math.min(1, entLinear * 2.5) * (1 - exitEased);
    const sStart = config.startScale ?? 0.88;
    scaleX = sStart + (1 - sStart) * Math.min(1, entEased);
    scaleY = Math.max(0.06, 0.08 + 0.92 * entProg);
    skewXDeg = (config.skewXDeg ?? 10) * (1 - Math.min(1, entLinear * 1.15));
  } else if (config.preset === 'popup_elastic_drop') {
    const springVal =
      entLinear <= 0
        ? 0
        : entLinear >= 1
          ? 1
          : 1 - Math.exp(-6.0 * entLinear) * Math.cos(entLinear * Math.PI * 3.4);
    const distY = (config.slideDistancePct ?? -7.5) / 100;
    const s0 = config.startScale ?? 0.82;
    const squash =
      entLinear > 0.25 && entLinear < 0.75
        ? Math.sin(((entLinear - 0.25) / 0.5) * Math.PI) * 0.06
        : 0;
    opacity = baseOpacity * Math.min(1, entLinear * 3.2) * (1 - exitEased);
    offsetYFraction = distY * (1 - springVal);
    scaleX = s0 + (1 - s0) * springVal + squash;
    scaleY = s0 + (1 - s0) * springVal - squash;
  } else if (config.preset === 'popup_spring' || config.preset === 'bounce_pop') {
    const overshoot = config.overshootAmount ?? (config.preset === 'popup_spring' ? 0.16 : 0.2);
    let curve: number;
    if (config.easing === 'spring') {
      curve =
        entLinear <= 0
          ? 0
          : entLinear >= 1
            ? 1
            : 1 - Math.exp(-6.2 * entLinear) * Math.cos(entLinear * Math.PI * (2.2 + overshoot * 5));
    } else if (config.easing === 'ease_out_back') {
      const c1 = 1.2 + overshoot * 5;
      const c3 = c1 + 1;
      curve = 1 + c3 * Math.pow(entLinear - 1, 3) + c1 * Math.pow(entLinear - 1, 2);
    } else {
      curve = entEased;
    }
    const s0 = config.startScale ?? (config.preset === 'popup_spring' ? 0.45 : 0.65);
    const distY = (config.slideDistancePct ?? 0) / 100;
    opacity = baseOpacity * Math.min(1, entLinear * 3.2) * (1 - exitEased);
    scale = s0 + (1 - s0) * curve - exitEased * 0.12;
    offsetYFraction = distY * (1 - Math.min(1, entEased));
  } else if (config.preset === 'cinematic_fade_in') {
    const s0 = config.startScale ?? 0.985;
    const s1 = config.endScale ?? 1;
    opacity = baseOpacity * entEased;
    scale = s0 + (s1 - s0) * entEased;
  } else if (config.preset === 'cinematic_fade_out') {
    opacity = baseOpacity * (1 - exitEased);
  } else {
    // Unified Parameter-Driven Pipeline (covers all Mask, Typewriter, Trim Path, Fade, Slide, Skew, Tilt, Blur, Tracking & Custom Visual Presets!)
    const fadeRamp = effectiveUseTypewriter
      ? 1
      : config.maskMode && config.maskMode !== 'none'
        ? Math.min(1, entEased * 1.65)
        : config.maxBlurPx || config.maxLetterSpacingPx || config.rotationDeg || config.skewXDeg
          ? Math.min(1, entEased * 1.3)
          : entEased;

    opacity = baseOpacity * fadeRamp * (1 - exitEased);

    if (config.startScale !== undefined || config.endScale !== undefined) {
      const s0 = config.startScale ?? 1;
      const s1 = config.endScale ?? 1;
      if (config.overshootAmount && config.overshootAmount > 0 && config.easing === 'spring') {
        const springCurve =
          entLinear <= 0
            ? 0
            : entLinear >= 1
              ? 1
              : 1 - Math.exp(-6 * entLinear) * Math.cos(entLinear * Math.PI * 2.8);
        scale = s0 + (s1 - s0) * springCurve;
      } else {
        scale = s0 + (s1 - s0) * entEased;
      }
    }

    if (config.slideDistanceX) {
      offsetXFraction = (config.slideDistanceX / 100) * (1 - entEased);
    }
    if (config.slideDistancePct) {
      offsetYFraction = (config.slideDistancePct / 100) * (1 - entEased);
    }
    if (config.rotationDeg) {
      rotationDeg = config.rotationDeg * (1 - entEased);
    }
    if (config.skewXDeg) {
      skewXDeg = config.skewXDeg * (1 - entEased);
    }
    if (config.maxBlurPx) {
      blurPxAt1080 = Math.max(0, config.maxBlurPx * (1 - entEased));
    }
    if (config.maxLetterSpacingPx) {
      letterSpacingPxAt1080 = config.maxLetterSpacingPx * (1 - entEased);
    }
    if (config.glowStrength && config.glowStrength > 0) {
      glowStrength = config.glowStrength * Math.min(1, entEased * 1.2) * (1 - exitEased);
    }
  }

  // Layer optional / configured Pro Modules (Typewriter + Cursor, Masking, Trim Path, Glow) cleanly on top
  if (effectiveUseTypewriter) {
    revealProgress = entDur > 0.01 ? entLinear : 1;
    const cStyle: TitleCursorStyle =
      config.cursorStyle ??
      (config.preset === 'typewriter_cursor'
        ? 'bar'
        : config.preset === 'typewriter_block_cursor'
          ? 'block'
          : config.preset === 'typewriter_underline_cursor'
            ? 'underscore'
            : 'none');
    if (cStyle !== 'none') {
      cursorStyle = cStyle;
      cursorColor = config.cursorColor;
      const blinkHz = config.cursorBlinkHz ?? 2.2;
      if (exitLinear > 0.45) {
        cursorVisible = false;
      } else if (entLinear < 0.999) {
        // Steady cursor while actively typing characters
        cursorVisible = true;
      } else if (blinkHz <= 0) {
        cursorVisible = true;
      } else {
        cursorVisible = Math.floor(t * blinkHz * 2) % 2 === 0;
      }
    }
  }

  const effectiveMask: TitleMaskMode | undefined =
    config.maskMode && config.maskMode !== 'none'
      ? config.maskMode
      : config.preset === 'wipe_reveal'
        ? 'wipe_right'
        : config.preset === 'mask_wipe_up'
          ? 'inset_up'
          : config.preset === 'mask_split_center'
            ? 'split_h'
            : config.preset === 'mask_diagonal_slash'
              ? 'diagonal'
              : config.preset === 'mask_iris_circle'
                ? 'iris'
                : undefined;

  if (effectiveMask) {
    maskMode = effectiveMask;
    const maskIn = applyEasingCurve(
      entLinear,
      config.easing === 'linear' ? 'ease_out_quart' : config.easing ?? 'ease_out_quart'
    );
    const reverseExit = config.maskReverseExit !== false && exitLinear > 0;
    clipRevealFraction = reverseExit ? maskIn * (1 - exitEased) : maskIn;
    if (reverseExit && exitLinear > 0) {
      // Let mask close cleanly instead of fading out prematurely
      opacity = baseOpacity * Math.min(1, entEased * 1.65) * (1 - Math.pow(exitEased, 3));
    }
  }

  const effectiveTrim: TitleTrimPathMode | undefined =
    config.trimPathMode && config.trimPathMode !== 'none'
      ? config.trimPathMode
      : config.preset === 'trimpath_underline'
        ? 'underline'
        : config.preset === 'trimpath_box'
          ? 'box'
          : config.preset === 'trimpath_brackets'
            ? 'brackets'
            : undefined;

  if (effectiveTrim) {
    trimPathMode = effectiveTrim;
    const drawIn = applyEasingCurve(Math.min(1, entLinear * 1.15), 'ease_out_cubic');
    trimPathProgress = Math.max(0, Math.min(1, drawIn * (1 - exitEased)));
  }

  if (
    !glowStrength &&
    config.glowStrength &&
    config.glowStrength > 0 &&
    config.preset !== 'flash_pulse'
  ) {
    glowStrength = config.glowStrength * Math.min(1, entEased * 1.2) * (1 - exitEased);
  }

  // Fallback for unknown preset ID without custom code
  if (
    !BUILTIN_ID_SET.has(config.preset) &&
    !registeredCustom &&
    revealProgress === undefined &&
    clipRevealFraction === undefined &&
    trimPathProgress === undefined &&
    scale === 1 &&
    offsetXFraction === 0 &&
    offsetYFraction === 0
  ) {
    opacity = baseOpacity * entEased * (1 - exitEased);
  }

  return {
    opacity: Math.max(0, Math.min(1, opacity)),
    scale,
    scaleX,
    scaleY,
    offsetXFraction,
    offsetYFraction,
    rotationDeg,
    skewXDeg,
    blurPxAt1080: Math.max(0, blurPxAt1080),
    letterSpacingPxAt1080,
    revealProgress,
    cursorStyle,
    cursorVisible,
    cursorColor,
    clipRevealFraction,
    maskMode,
    trimPathMode,
    trimPathProgress,
    trimPathStartOffset: config.trimPathStartOffset ?? 0,
    trimPathColor: config.trimPathColor,
    trimPathWidthPx: config.trimPathWidthPx,
    trimPathPaddingPx: config.trimPathPaddingPx,
    trimPathRadiusPx: config.trimPathRadiusPx,
    glowStrength,
    glowColor,
  };
}

/**
 * Ensures customized titles remain inside template safe zones and avoid overlapping
 * locked bottom subtitle tracks when both are visible at the same timestamp.
 */
export function resolveSafeTitlePosition(
  clip: Pick<TextClip, 'x' | 'y' | 'startTime' | 'duration'>,
  subtitleClips: Array<Pick<TextClip, 'startTime' | 'duration' | 'y'>>
): { x: number; y: number } {
  const safeX = Math.max(12, Math.min(88, clip.x));
  let safeY = Math.max(12, Math.min(86, clip.y));

  const cStart = clip.startTime;
  const cEnd = clip.startTime + clip.duration;
  const overlappingSubs = subtitleClips.filter(
    (s) => s.startTime < cEnd - 0.05 && s.startTime + s.duration > cStart + 0.05
  );

  for (const sub of overlappingSubs) {
    const subY = sub.y ?? 84;
    if (Math.abs(safeY - subY) < 14) {
      safeY = Math.max(16, Math.min(68, subY - 18));
    }
  }

  return { x: safeX, y: safeY };
}
