import type { TransitionType } from '../types/studio';
import type {
  EndingTransitionId,
  TransitionAdminGovernanceConfig,
  TransitionCategoryId,
  TransitionCategoryMeta,
  TransitionProfileSettings,
  TransitionRegistryItem,
  TransitionRuntimeState,
} from './types';

export const TRANSITION_CATEGORIES: TransitionCategoryMeta[] = [
  { id: 'direct', label: 'Nối trực tiếp', shortLabel: 'Hard Cut' },
  { id: 'fade_dissolve', label: 'Fade & Dissolve', shortLabel: 'Fade / Dissolve' },
  { id: 'wipe', label: 'Wipe (Gạt màn)', shortLabel: 'Wipe' },
  { id: 'slide', label: 'Slide (Trượt cảnh)', shortLabel: 'Slide' },
  { id: 'circle', label: 'Circle (Hình tròn)', shortLabel: 'Circle' },
  { id: 'geometric', label: 'Geometric (Hình học)', shortLabel: 'Geometric' },
  { id: 'smooth', label: 'Smooth (Mượt hướng)', shortLabel: 'Smooth' },
  { id: 'flash_pixel', label: 'Flash / Pixel / Slice', shortLabel: 'Flash / Pixel' },
  { id: 'squeeze', label: 'Squeeze (Ép khung)', shortLabel: 'Squeeze' },
  { id: 'zoom', label: 'Zoom (Phóng cảnh)', shortLabel: 'Zoom' },
  { id: 'cover_reveal', label: 'Cover / Reveal', shortLabel: 'Cover / Reveal' },
];

export interface TransitionSeedSpec {
  id: string;
  nameEn: string;
  nameVi: string;
  categoryId: TransitionCategoryId;
  ffmpegIdentifier: string;
  clipTransitionType: TransitionType;
  engineKind: TransitionRegistryItem['engineKind'];
  descriptionVi: string;
  defaultDurationSec: number;
  supportsIntensity: boolean;
  defaultAdminEnabled: boolean;
  defaultRecommended?: boolean;
}

const RAW_TRANSITION_SEEDS: TransitionSeedSpec[] = [
  {
    id: 'hard_cut',
    nameEn: 'Hard Cut',
    nameVi: 'Cắt thẳng (Hard Cut)',
    categoryId: 'direct',
    ffmpegIdentifier: 'concat',
    clipTransitionType: 'hard_cut',
    engineKind: 'direct_concat',
    descriptionVi: 'Nối cảnh trực tiếp không hòa trộn, giữ nguyên nhịp cắt dứt khoát.',
    defaultDurationSec: 0,
    supportsIntensity: false,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },

  // Fade và Dissolve
  {
    id: 'fade',
    nameEn: 'Fade',
    nameVi: 'Mờ dần nối cảnh (Fade)',
    categoryId: 'fade_dissolve',
    ffmpegIdentifier: 'fade',
    clipTransitionType: 'fade',
    engineKind: 'xfade',
    descriptionVi: 'Chuyển êm giữa hai cảnh bằng hòa trộn độ sáng tự nhiên.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },
  {
    id: 'fadeblack',
    nameEn: 'Fade Black',
    nameVi: 'Tối dần qua nền đen',
    categoryId: 'fade_dissolve',
    ffmpegIdentifier: 'fadeblack',
    clipTransitionType: 'fadeblack',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh trước tối về đen rồi cảnh sau sáng dần lên, hợp tách hồi.',
    defaultDurationSec: 0.55,
    supportsIntensity: false,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },
  {
    id: 'fadewhite',
    nameEn: 'Fade White',
    nameVi: 'Chớp sáng qua nền trắng',
    categoryId: 'fade_dissolve',
    ffmpegIdentifier: 'fadewhite',
    clipTransitionType: 'fadewhite',
    engineKind: 'xfade',
    descriptionVi: 'Lóe sáng nhẹ qua nền trắng trước khi sang cảnh tiếp theo.',
    defaultDurationSec: 0.45,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },
  {
    id: 'dissolve',
    nameEn: 'Dissolve',
    nameVi: 'Hòa tan chéo (Dissolve)',
    categoryId: 'fade_dissolve',
    ffmpegIdentifier: 'dissolve',
    clipTransitionType: 'dissolve',
    engineKind: 'xfade',
    descriptionVi: 'Hòa tan mượt hai khung hình chồng lên nhau theo nhịp tự nhiên.',
    defaultDurationSec: 0.5,
    supportsIntensity: true,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },

  // Wipe
  {
    id: 'wipeleft',
    nameEn: 'Wipe Left',
    nameVi: 'Gạt sang trái',
    categoryId: 'wipe',
    ffmpegIdentifier: 'wipeleft',
    clipTransitionType: 'wipeleft',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới quét từ mép phải sang trái phủ lên cảnh cũ.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },
  {
    id: 'wiperight',
    nameEn: 'Wipe Right',
    nameVi: 'Gạt sang phải',
    categoryId: 'wipe',
    ffmpegIdentifier: 'wiperight',
    clipTransitionType: 'wiperight',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới quét từ mép trái sang phải dứt khoát.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'wipeup',
    nameEn: 'Wipe Up',
    nameVi: 'Gạt lên trên',
    categoryId: 'wipe',
    ffmpegIdentifier: 'wipeup',
    clipTransitionType: 'wipeup',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới mở từ cạnh dưới quét lên trên.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'wipedown',
    nameEn: 'Wipe Down',
    nameVi: 'Gạt xuống dưới',
    categoryId: 'wipe',
    ffmpegIdentifier: 'wipedown',
    clipTransitionType: 'wipedown',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới quét từ mép trên xuống dưới màn hình.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },

  // Slide
  {
    id: 'slideleft',
    nameEn: 'Slide Left',
    nameVi: 'Trượt sang trái',
    categoryId: 'slide',
    ffmpegIdentifier: 'slideleft',
    clipTransitionType: 'slideleft',
    engineKind: 'xfade',
    descriptionVi: 'Đẩy đồng thời cả cảnh cũ và cảnh mới trượt sang trái.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },
  {
    id: 'slideright',
    nameEn: 'Slide Right',
    nameVi: 'Trượt sang phải',
    categoryId: 'slide',
    ffmpegIdentifier: 'slideright',
    clipTransitionType: 'slideright',
    engineKind: 'xfade',
    descriptionVi: 'Đẩy cả hai khung hình trượt mượt sang phải.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'slideup',
    nameEn: 'Slide Up',
    nameVi: 'Trượt lên trên',
    categoryId: 'slide',
    ffmpegIdentifier: 'slideup',
    clipTransitionType: 'slideup',
    engineKind: 'xfade',
    descriptionVi: 'Cuộn đẩy khung hình đi lên, hợp video dọc Reels/TikTok.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'slidedown',
    nameEn: 'Slide Down',
    nameVi: 'Trượt xuống dưới',
    categoryId: 'slide',
    ffmpegIdentifier: 'slidedown',
    clipTransitionType: 'slidedown',
    engineKind: 'xfade',
    descriptionVi: 'Đẩy khung hình trượt xuống dưới theo chiều dọc.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },

  // Circle
  {
    id: 'circleopen',
    nameEn: 'Circle Open',
    nameVi: 'Mở vòng tròn từ tâm',
    categoryId: 'circle',
    ffmpegIdentifier: 'circleopen',
    clipTransitionType: 'circleopen',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới nở tròn từ tâm ra toàn màn hình.',
    defaultDurationSec: 0.55,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },
  {
    id: 'circleclose',
    nameEn: 'Circle Close',
    nameVi: 'Thu vòng tròn vào tâm',
    categoryId: 'circle',
    ffmpegIdentifier: 'circleclose',
    clipTransitionType: 'circleclose',
    engineKind: 'xfade',
    descriptionVi: 'Khép vòng tròn thu gọn cảnh cũ để lộ cảnh mới.',
    defaultDurationSec: 0.55,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },

  // Geometric
  {
    id: 'rectcrop',
    nameEn: 'Rect Crop',
    nameVi: 'Cắt khung chữ nhật',
    categoryId: 'geometric',
    ffmpegIdentifier: 'rectcrop',
    clipTransitionType: 'rectcrop',
    engineKind: 'xfade',
    descriptionVi: 'Thu mở khung hình chữ nhật sắc nét ở trung tâm.',
    defaultDurationSec: 0.5,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },
  {
    id: 'distance',
    nameEn: 'Distance',
    nameVi: 'Chuyển vùng khoảng cách màu',
    categoryId: 'geometric',
    ffmpegIdentifier: 'distance',
    clipTransitionType: 'distance',
    engineKind: 'xfade',
    descriptionVi: 'Hòa chuyển theo khoảng cách sắc độ giữa hai khung hình.',
    defaultDurationSec: 0.55,
    supportsIntensity: true,
    defaultAdminEnabled: false,
  },
  {
    id: 'radial',
    nameEn: 'Radial',
    nameVi: 'Quét tia xoay tròn',
    categoryId: 'geometric',
    ffmpegIdentifier: 'radial',
    clipTransitionType: 'radial',
    engineKind: 'xfade',
    descriptionVi: 'Quét kim đồng hồ 360 độ để chuyển sang cảnh tiếp theo.',
    defaultDurationSec: 0.55,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'horzopen',
    nameEn: 'Horz Open',
    nameVi: 'Mở cửa ngang từ giữa',
    categoryId: 'geometric',
    ffmpegIdentifier: 'horzopen',
    clipTransitionType: 'horzopen',
    engineKind: 'xfade',
    descriptionVi: 'Mở rèm ngang từ trục giữa sang hai bên trái/phải.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'horzclose',
    nameEn: 'Horz Close',
    nameVi: 'Đóng cửa ngang vào giữa',
    categoryId: 'geometric',
    ffmpegIdentifier: 'horzclose',
    clipTransitionType: 'horzclose',
    engineKind: 'xfade',
    descriptionVi: 'Khép rèm từ hai mép trái/phải vào tâm khung hình.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'vertopen',
    nameEn: 'Vert Open',
    nameVi: 'Mở cửa dọc từ giữa',
    categoryId: 'geometric',
    ffmpegIdentifier: 'vertopen',
    clipTransitionType: 'vertopen',
    engineKind: 'xfade',
    descriptionVi: 'Mở rèm dọc từ giữa màn hình lên trên và xuống dưới.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'vertclose',
    nameEn: 'Vert Close',
    nameVi: 'Đóng cửa dọc vào giữa',
    categoryId: 'geometric',
    ffmpegIdentifier: 'vertclose',
    clipTransitionType: 'vertclose',
    engineKind: 'xfade',
    descriptionVi: 'Khép rèm từ mép trên và dưới vào đường giữa.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },

  // Smooth
  {
    id: 'smoothleft',
    nameEn: 'Smooth Left',
    nameVi: 'Mờ lướt sang trái',
    categoryId: 'smooth',
    ffmpegIdentifier: 'smoothleft',
    clipTransitionType: 'smoothleft',
    engineKind: 'xfade',
    descriptionVi: 'Lướt chuyển mềm mại có biên mờ dịu về phía bên trái.',
    defaultDurationSec: 0.5,
    supportsIntensity: true,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },
  {
    id: 'smoothright',
    nameEn: 'Smooth Right',
    nameVi: 'Mờ lướt sang phải',
    categoryId: 'smooth',
    ffmpegIdentifier: 'smoothright',
    clipTransitionType: 'smoothright',
    engineKind: 'xfade',
    descriptionVi: 'Lướt chuyển mềm mại có biên mờ về phía bên phải.',
    defaultDurationSec: 0.5,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },
  {
    id: 'smoothup',
    nameEn: 'Smooth Up',
    nameVi: 'Mờ lướt lên trên',
    categoryId: 'smooth',
    ffmpegIdentifier: 'smoothup',
    clipTransitionType: 'smoothup',
    engineKind: 'xfade',
    descriptionVi: 'Lướt biên mềm hướng lên trên tự nhiên.',
    defaultDurationSec: 0.5,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },
  {
    id: 'smoothdown',
    nameEn: 'Smooth Down',
    nameVi: 'Mờ lướt xuống dưới',
    categoryId: 'smooth',
    ffmpegIdentifier: 'smoothdown',
    clipTransitionType: 'smoothdown',
    engineKind: 'xfade',
    descriptionVi: 'Lướt biên mềm hướng xuống dưới.',
    defaultDurationSec: 0.5,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },

  // Flash / Pixel / Slice
  {
    id: 'pixelize',
    nameEn: 'Pixelize',
    nameVi: 'Điểm ảnh Pixel hóa',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'pixelize',
    clipTransitionType: 'pixelize',
    engineKind: 'xfade',
    descriptionVi: 'Biến đổi thành các khối pixel kỹ thuật số rồi sắc nét sang cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: true,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },
  {
    id: 'diagtl',
    nameEn: 'Diagonal Top-Left',
    nameVi: 'Chéo từ góc trên trái',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'diagtl',
    clipTransitionType: 'diagtl',
    engineKind: 'xfade',
    descriptionVi: 'Quét chéo dứt khoát bắt đầu từ góc trên bên trái.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'diagtr',
    nameEn: 'Diagonal Top-Right',
    nameVi: 'Chéo từ góc trên phải',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'diagtr',
    clipTransitionType: 'diagtr',
    engineKind: 'xfade',
    descriptionVi: 'Quét chéo từ góc trên bên phải xuống góc dưới trái.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'diagbl',
    nameEn: 'Diagonal Bottom-Left',
    nameVi: 'Chéo từ góc dưới trái',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'diagbl',
    clipTransitionType: 'diagbl',
    engineKind: 'xfade',
    descriptionVi: 'Quét chéo từ góc dưới bên trái hướng lên trên phải.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'diagbr',
    nameEn: 'Diagonal Bottom-Right',
    nameVi: 'Chéo từ góc dưới phải',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'diagbr',
    clipTransitionType: 'diagbr',
    engineKind: 'xfade',
    descriptionVi: 'Quét chéo từ góc dưới bên phải hướng lên trên trái.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'hlslice',
    nameEn: 'Horiz Slice Left',
    nameVi: 'Chia dải ngang sang trái',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'hlslice',
    clipTransitionType: 'hlslice',
    engineKind: 'xfade',
    descriptionVi: 'Chia khung hình thành các nan ngang trượt về bên trái.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'hrslice',
    nameEn: 'Horiz Slice Right',
    nameVi: 'Chia dải ngang sang phải',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'hrslice',
    clipTransitionType: 'hrslice',
    engineKind: 'xfade',
    descriptionVi: 'Chia khung hình thành các nan ngang trượt về bên phải.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'vuslice',
    nameEn: 'Vert Slice Up',
    nameVi: 'Chia dải dọc lên trên',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'vuslice',
    clipTransitionType: 'vuslice',
    engineKind: 'xfade',
    descriptionVi: 'Chia thành các nan dọc kéo lên trên đầy năng lượng.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: true,
  },
  {
    id: 'vdslice',
    nameEn: 'Vert Slice Down',
    nameVi: 'Chia dải dọc xuống dưới',
    categoryId: 'flash_pixel',
    ffmpegIdentifier: 'vdslice',
    clipTransitionType: 'vdslice',
    engineKind: 'xfade',
    descriptionVi: 'Chia thành các nan dọc kéo xuống dưới.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },

  // Squeeze
  {
    id: 'squeezeh',
    nameEn: 'Squeeze Horizontal',
    nameVi: 'Ép khung theo chiều ngang',
    categoryId: 'squeeze',
    ffmpegIdentifier: 'squeezeh',
    clipTransitionType: 'squeezeh',
    engineKind: 'xfade',
    descriptionVi: 'Ép dẹt cảnh cũ theo chiều ngang để bung ra cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },
  {
    id: 'squeezev',
    nameEn: 'Squeeze Vertical',
    nameVi: 'Ép khung theo chiều dọc',
    categoryId: 'squeeze',
    ffmpegIdentifier: 'squeezev',
    clipTransitionType: 'squeezev',
    engineKind: 'xfade',
    descriptionVi: 'Ép dẹt cảnh cũ theo chiều dọc để mở cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: true,
    defaultAdminEnabled: true,
  },

  // Zoom
  {
    id: 'zoomin',
    nameEn: 'Zoom In',
    nameVi: 'Phóng vào chuyển cảnh',
    categoryId: 'zoom',
    ffmpegIdentifier: 'zoomin',
    clipTransitionType: 'zoomin',
    engineKind: 'xfade',
    descriptionVi: 'Phóng lớn khung hình cảnh trước đồng thời hòa mượt sang cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: true,
    defaultAdminEnabled: true,
    defaultRecommended: true,
  },

  // Cover / Reveal (Not present in FFmpeg 5.1 / @ffmpeg/core 0.12.10; must wait for probe confirmation!)
  {
    id: 'coverleft',
    nameEn: 'Cover Left',
    nameVi: 'Đè màn sang trái',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'coverleft',
    clipTransitionType: 'coverleft',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới trượt vào đè lên cảnh cũ đang đứng yên về bên trái.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'coverright',
    nameEn: 'Cover Right',
    nameVi: 'Đè màn sang phải',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'coverright',
    clipTransitionType: 'coverright',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới trượt vào đè lên cảnh cũ về bên phải.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'coverup',
    nameEn: 'Cover Up',
    nameVi: 'Đè màn lên trên',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'coverup',
    clipTransitionType: 'coverup',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới trượt từ dưới lên đè phủ cảnh cũ.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'coverdown',
    nameEn: 'Cover Down',
    nameVi: 'Đè màn xuống dưới',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'coverdown',
    clipTransitionType: 'coverdown',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh mới trượt từ trên xuống đè phủ cảnh cũ.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'revealleft',
    nameEn: 'Reveal Left',
    nameVi: 'Vén màn sang trái',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'revealleft',
    clipTransitionType: 'revealleft',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh cũ trượt ra bên trái để lộ cảnh mới đứng yên phía sau.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'revealright',
    nameEn: 'Reveal Right',
    nameVi: 'Vén màn sang phải',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'revealright',
    clipTransitionType: 'revealright',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh cũ trượt ra bên phải để lộ cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'revealup',
    nameEn: 'Reveal Up',
    nameVi: 'Vén màn lên trên',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'revealup',
    clipTransitionType: 'revealup',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh cũ trượt lên trên để lộ cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
  {
    id: 'revealdown',
    nameEn: 'Reveal Down',
    nameVi: 'Vén màn xuống dưới',
    categoryId: 'cover_reveal',
    ffmpegIdentifier: 'revealdown',
    clipTransitionType: 'revealdown',
    engineKind: 'xfade',
    descriptionVi: 'Cảnh cũ trượt xuống dưới để lộ cảnh mới.',
    defaultDurationSec: 0.45,
    supportsIntensity: false,
    defaultAdminEnabled: false,
  },
];

const CATEGORY_LABEL_MAP = new Map<TransitionCategoryId, string>(
  TRANSITION_CATEGORIES.map((c) => [c.id, c.label])
);

/**
 * Legacy TransitionType aliases used in older Timeline clips / Templates
 */
export const LEGACY_TRANSITION_ID_MAP: Record<string, string> = {
  none: 'hard_cut',
  wipe_left: 'wipeleft',
  wipe_right: 'wiperight',
  slide_left: 'slideleft',
  slide_right: 'slideright',
  zoom_in: 'zoomin',
  blur: 'dissolve',
};

export function normalizeTransitionId(rawId: string | undefined | null): string {
  const clean = String(rawId || '').trim().toLowerCase();
  if (!clean) return 'hard_cut';
  return LEGACY_TRANSITION_ID_MAP[clean] || clean;
}

export const TRANSITION_SEED_MAP = new Map<string, TransitionSeedSpec>(
  RAW_TRANSITION_SEEDS.map((s) => [s.id, s])
);

export const ALL_CANONICAL_TRANSITION_IDS: string[] = RAW_TRANSITION_SEEDS.map((s) => s.id);

export function createDefaultGovernanceConfig(): TransitionAdminGovernanceConfig {
  const items: TransitionAdminGovernanceConfig['items'] = {};
  RAW_TRANSITION_SEEDS.forEach((seed, index) => {
    items[seed.id] = {
      id: seed.id,
      adminEnabled: seed.defaultAdminEnabled,
      sortOrder: index + 1,
      isRecommended: Boolean(seed.defaultRecommended),
      defaultDurationSec: seed.defaultDurationSec,
      // Keep non-verified effects as 'unknown' until FFmpeg probe runs, while Hard Cut is always supported.
      ffmpegSupported: seed.id === 'hard_cut' ? 'supported' : 'unknown',
      previewStatus: 'idle',
    };
  });

  return {
    version: 1,
    defaultTransitionId: 'hard_cut',
    defaultDurationSec: 0.45,
    items,
    updatedAt: 0,
    updatedBy: 'Hệ thống Thiện Linh',
  };
}

export function buildTransitionRegistry(
  governance?: TransitionAdminGovernanceConfig | null,
  favoriteIds?: Set<string>
): TransitionRegistryItem[] {
  const hasExplicitGovernance = Boolean(governance && governance.items);
  const baseGov = governance || createDefaultGovernanceConfig();
  const probedSet = baseGov.ffmpegProbeSummary?.supportedXfadeNames
    ? new Set(baseGov.ffmpegProbeSummary.supportedXfadeNames)
    : null;

  const list: TransitionRegistryItem[] = RAW_TRANSITION_SEEDS.map((seed, idx) => {
    const ov = baseGov.items?.[seed.id];
    const ffmpegSupported =
      seed.id === 'hard_cut'
        ? 'supported'
        : ov?.ffmpegSupported ??
          (probedSet
            ? probedSet.has(seed.ffmpegIdentifier)
              ? 'supported'
              : 'unsupported'
            : 'unknown');

    const adminEnabled =
      seed.id === 'hard_cut'
        ? true // Hard Cut is always available as safe baseline
        : ov
          ? Boolean(ov.adminEnabled)
          : hasExplicitGovernance
            ? false
            : seed.defaultAdminEnabled;

    return {
      id: seed.id,
      nameEn: seed.nameEn,
      nameVi: seed.nameVi,
      categoryId: seed.categoryId,
      categoryLabel: CATEGORY_LABEL_MAP.get(seed.categoryId) || seed.categoryId,
      ffmpegIdentifier: seed.ffmpegIdentifier,
      clipTransitionType: seed.clipTransitionType,
      engineKind: seed.engineKind,
      descriptionVi: seed.descriptionVi,
      defaultDurationSec:
        seed.id === 'hard_cut'
          ? 0
          : Math.max(0.15, Math.min(2.5, ov?.defaultDurationSec ?? seed.defaultDurationSec)),
      supportsIntensity: seed.supportsIntensity,
      ffmpegSupported,
      adminEnabled,
      isRecommended: Boolean(ov ? ov.isRecommended : hasExplicitGovernance ? false : seed.defaultRecommended),
      isDefault: baseGov.defaultTransitionId === seed.id,
      sortOrder: typeof ov?.sortOrder === 'number' ? ov.sortOrder : idx + 1,
      previewStatus: ov?.previewStatus ?? 'idle',
      previewError: ov?.previewError,
      favorite: favoriteIds ? favoriteIds.has(seed.id) : false,
    };
  });

  return list.sort((a, b) => a.sortOrder - b.sortOrder);
}

export function getTransitionRuntimeState(
  item: Pick<TransitionRegistryItem, 'adminEnabled' | 'ffmpegSupported' | 'previewStatus'>
): TransitionRuntimeState {
  if (item.ffmpegSupported === 'unsupported') return 'unsupported';
  if (item.previewStatus === 'failed') return 'preview_failed';
  if (!item.adminEnabled) return 'disabled_by_admin';
  return 'supported';
}

export function isTransitionSelectableByUser(item: TransitionRegistryItem): boolean {
  if (item.id === 'hard_cut') return true;
  if (!item.adminEnabled) return false;
  if (item.ffmpegSupported !== 'supported') return false;
  if (item.previewStatus === 'failed') return false;
  return true;
}

export function getUserAvailableTransitions(
  registry: TransitionRegistryItem[]
): TransitionRegistryItem[] {
  return registry.filter(isTransitionSelectableByUser);
}

export function createDefaultTransitionProfileSettings(
  governance?: TransitionAdminGovernanceConfig | null
): TransitionProfileSettings {
  const defaultId = normalizeTransitionId(governance?.defaultTransitionId || 'hard_cut');
  const defaultDur = Math.max(0.2, Math.min(2.0, governance?.defaultDurationSec ?? 0.45));
  const mode: TransitionProfileSettings['mode'] =
    defaultId === 'hard_cut' ? 'none' : 'fixed';

  return {
    mode,
    fixedEffectId: defaultId,
    allowedEffectIds: defaultId === 'hard_cut' ? ['hard_cut'] : [defaultId, 'dissolve', 'fade'],
    weights: {
      hard_cut: 65,
      dissolve: 20,
      fade: 15,
    },
    durationSec: defaultDur,
    frequency: 'every_cut',
    frequencyProbability: 0.7,
    intensity: 0.7,
    endingTransition: 'none',
    endingDurationSec: 0.5,
    fallbackPolicy: 'hard_cut',
  };
}

export function sanitizeEndingTransition(raw: string | undefined | null): EndingTransitionId {
  if (raw === 'fade' || raw === 'fadeblack' || raw === 'fadewhite') return raw;
  return 'none';
}
