import { AspectRatio, MediaAsset, OverlayBlendMode, ProjectState, TitleAnimationPresetId } from '../types/studio';
import {
  BatchLutApplyScope,
  BatchLutMode,
  BatchLutQuickAdjustments,
  BatchMusicEndMode,
  BatchMusicStartAnchor,
  BatchMusicTimelineMode,
  BatchOverlayEndMode,
  BatchOverlayMode,
  BatchOverlayTimingMode,
  BatchPerVideoLutOverride,
  BatchPerVideoMetaOverride,
  BatchPerVideoMusicOverride,
  BatchPerVideoOverlayOverride,
  BatchPerVideoSlotOverride,
  BatchPerVideoTitleOverride,
  BatchProfileMode,
  BatchSlotPickMode,
  BatchSlotSourceScope,
  BatchTitleContentItem,
  BatchTitleMode,
  BatchTitleStartMode,
} from '../music-sync/batchRhythmEngine';
import { SourceVideoAnalysis } from '../music-sync/types';
import { ExportResolutionPreset } from '../render-engine/types';
import { RhythmProfileItem } from '../types/template';
import type {
  EndingTransitionId,
  ResolvedCutTransition,
  TransitionProfileSettings,
} from '../transitions/types';

export type SuperAssetGroup = 'brand' | 'broll' | 'product' | 'production';

export const SUPER_ASSET_GROUPS: Array<{
  id: SuperAssetGroup;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    id: 'brand',
    label: 'BRAND',
    shortLabel: 'Brand',
    description: 'Văn phòng, showroom, nhân sự, khách hàng, hoạt động thương hiệu.',
  },
  {
    id: 'broll',
    label: 'B-ROLL',
    shortLabel: 'B-Roll',
    description: 'Cảnh bổ trợ, chuyển tiếp, không khí, chi tiết hình ảnh.',
  },
  {
    id: 'product',
    label: 'PRODUCT',
    shortLabel: 'Product',
    description: 'Cận cảnh sản phẩm, bề mặt, cạnh ván, cấu tạo, độ dày, thành phẩm.',
  },
  {
    id: 'production',
    label: 'PRODUCTION',
    shortLabel: 'Production',
    description: 'Hoạt động sản xuất, máy móc, công nhân, dây chuyền, kiểm tra và đóng gói.',
  },
];

export interface SuperMarkedRange {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
}

export interface SuperAssetRecord {
  id: string;
  group: SuperAssetGroup;
  name: string;
  mimeType: string;
  size: number;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  isVfr?: boolean;
  hasAudio?: boolean;
  thumbnailUrl?: string;
  objectUrl: string;
  blob?: Blob;
  tags: string[];
  note: string;
  markedRanges: SuperMarkedRange[];
  sourceOrigin: 'local' | 'project_media' | 'drive';
  driveFileId?: string;
  analysis?: SourceVideoAnalysis;
  createdAt: number;
  updatedAt: number;
}

export type SuperKnowledgeSourceType = 'txt' | 'pdf' | 'docx' | 'url' | 'manual';

export interface SuperKnowledgeDoc {
  id: string;
  title: string;
  sourceType: SuperKnowledgeSourceType;
  sourceName: string;
  sourceUrl?: string;
  summary: string;
  keyFacts: string[];
  keywords: string[];
  toneNotes: string;
  rawExcerpt: string;
  isWritingStyleGuide: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface SuperBrandVoiceConfig {
  brandName: string;
  industry: string;
  writingStyle: string;
  toneKeywords: string[];
  preferredVocabulary: string[];
  forbiddenClaims: string[];
  ctaTemplates: string[];
  samplePosts: string[];
  updatedAt: number;
}

export const DEFAULT_SUPER_BRAND_VOICE: SuperBrandVoiceConfig = {
  brandName: 'Thiện Linh Plywood',
  industry: 'Sản xuất & cung ứng ván ép công nghiệp, ván ép phủ phim, gỗ kỹ thuật',
  writingStyle:
    'Chuyên nghiệp, thực tế công trình và nhà máy; câu chữ rõ ràng, nhấn mạnh thông số kỹ thuật thật, quy trình kiểm định và giá trị sử dụng lâu dài.',
  toneKeywords: ['Bền bỉ', 'Chuẩn kỹ thuật', 'Tin cậy', 'Thực tế xưởng'],
  preferredVocabulary: ['cốt gỗ', 'độ dày chuẩn', 'ép nhiệt', 'chịu ẩm', 'tái sử dụng nhiều lần'],
  forbiddenClaims: [
    'Không phóng đại sai thông số kỹ thuật hoặc cam kết không có trong tài liệu.',
    'Tránh dùng ngôn từ giật gân thiếu căn cứ.',
  ],
  ctaTemplates: [
    'Liên hệ nhận mẫu ván & báo giá trực tiếp từ xưởng.',
    'Nhắn tin để được tư vấn quy cách phù hợp cho công trình của bạn.',
  ],
  samplePosts: [],
  updatedAt: 0,
};

export type SuperMessageGoal =
  | 'sales'
  | 'brand'
  | 'production_trust'
  | 'technical'
  | 'recruitment'
  | 'customer_care';

export const SUPER_MESSAGE_GOALS: Array<{ id: SuperMessageGoal; label: string }> = [
  { id: 'sales', label: 'Bán hàng / Chuyển đổi' },
  { id: 'brand', label: 'Thương hiệu & Uy tín' },
  { id: 'production_trust', label: 'Năng lực sản xuất' },
  { id: 'technical', label: 'Kỹ thuật & Chất lượng' },
  { id: 'customer_care', label: 'CSKH & Hậu mãi' },
  { id: 'recruitment', label: 'Tuyển dụng & Đội ngũ' },
];

export interface SuperMessageItem {
  id: string;
  title: string;
  coreMessage: string;
  goal: SuperMessageGoal;
  targetAudience: string;
  cta: string;
  titleLine1: string;
  titleLine2: string;
  tags: string[];
  preferredArcPreset: SuperAllocationPresetId;
  linkedKnowledgeIds: string[];
  selectedForBatch: boolean;
  createdAt: number;
  updatedAt: number;
}

export type SuperAllocationPresetId =
  | 'balanced_showcase'
  | 'product_conversion'
  | 'factory_trust'
  | 'brand_story'
  | 'custom_weights';

export interface SuperGroupWeights {
  brand: number;
  broll: number;
  product: number;
  production: number;
}

export interface SuperAllocationPresetSpec {
  id: SuperAllocationPresetId;
  label: string;
  description: string;
  openingGroups: SuperAssetGroup[];
  bodyGroups: SuperAssetGroup[];
  closingGroups: SuperAssetGroup[];
  weights: SuperGroupWeights;
}

export const SUPER_ALLOCATION_PRESETS: SuperAllocationPresetSpec[] = [
  {
    id: 'balanced_showcase',
    label: 'Cân bằng 4 nhóm (Mở Brand · Thân Product/Production · Kết Brand)',
    description: 'Phân bổ hài hòa thương hiệu, cận cảnh sản phẩm, dây chuyền sản xuất và cảnh chuyển tiếp.',
    openingGroups: ['brand', 'product'],
    bodyGroups: ['product', 'production', 'broll'],
    closingGroups: ['brand', 'product'],
    weights: { brand: 25, broll: 20, product: 30, production: 25 },
  },
  {
    id: 'product_conversion',
    label: 'Tập trung Sản phẩm & Bán hàng',
    description: 'Ưu tiên cận cảnh bề mặt, cạnh ván, độ dày, xen kẽ nhà máy kiểm định và thương hiệu.',
    openingGroups: ['product', 'broll'],
    bodyGroups: ['product', 'broll', 'production'],
    closingGroups: ['brand', 'product'],
    weights: { brand: 15, broll: 20, product: 45, production: 20 },
  },
  {
    id: 'factory_trust',
    label: 'Chứng minh Năng lực Xưởng & Dây chuyền',
    description: 'Tập trung quy trình ép, máy móc, kiểm tra QC, đóng gói, kết hợp cận thành phẩm.',
    openingGroups: ['production', 'brand'],
    bodyGroups: ['production', 'product', 'broll'],
    closingGroups: ['brand', 'production'],
    weights: { brand: 20, broll: 15, product: 25, production: 40 },
  },
  {
    id: 'brand_story',
    label: 'Câu chuyện Thương hiệu & Showroom',
    description: 'Mở đầu hình ảnh showroom/nhân sự/khách hàng, nối với B-Roll và dấu ấn sản phẩm.',
    openingGroups: ['brand', 'broll'],
    bodyGroups: ['brand', 'broll', 'product', 'production'],
    closingGroups: ['brand'],
    weights: { brand: 40, broll: 25, product: 20, production: 15 },
  },
  {
    id: 'custom_weights',
    label: 'Tùy chỉnh tỷ lệ % 4 nhóm',
    description: 'Tự nhập tỷ lệ % mong muốn cho BRAND, B-ROLL, PRODUCT và PRODUCTION.',
    openingGroups: ['brand', 'product', 'production'],
    bodyGroups: ['product', 'production', 'broll', 'brand'],
    closingGroups: ['brand', 'product'],
    weights: { brand: 25, broll: 25, product: 25, production: 25 },
  },
];

export type SuperPlatformId =
  | 'tiktok'
  | 'facebook'
  | 'youtube_shorts'
  | 'instagram_reels'
  | 'zalo';

export const SUPER_PLATFORMS: Array<{
  id: SuperPlatformId;
  label: string;
  guidance: string;
}> = [
  { id: 'tiktok', label: 'TikTok', guidance: 'Hook 2 giây đầu, nhịp nhanh, ngôn ngữ đời thường công trình, 3–5 hashtag.' },
  { id: 'facebook', label: 'Facebook Reels / Post', guidance: 'Hook mạnh + kể chuyện/giá trị thực chiến + gạch đầu dòng thông số + CTA inbox/báo giá.' },
  { id: 'youtube_shorts', label: 'YouTube Shorts', guidance: 'Tiêu đề giàu từ khóa tìm kiếm SEO, mô tả đầy đủ thông số & CTA.' },
  { id: 'instagram_reels', label: 'Instagram Reels', guidance: 'Nhịp gọn gàng, tinh tế về chất lượng & thẩm mỹ bề mặt, hashtag chuyên ngành.' },
  { id: 'zalo', label: 'Zalo OA / Nhật ký', guidance: 'Chuyên nghiệp B2B, rõ quy cách, năng lực đáp ứng đơn hàng & thông tin liên hệ.' },
];

export type SuperContentAngle =
  | 'mixed_auto'
  | 'sales_conversion'
  | 'brand_storytelling'
  | 'technical_deep_dive'
  | 'pain_solution'
  | 'factory_behind_scenes';

export type SuperContentLength = 'short' | 'medium' | 'long';

export type SuperContentToneDepth =
  | 'practical_builder'
  | 'expert_advisory'
  | 'conversational_trust'
  | 'b2b_formal'
  | 'high_energy_hook';

export type SuperEmojiLevel = 'none' | 'minimal' | 'moderate';

export type SuperContentPerspective = 'first_person_factory' | 'advisor';

export interface SuperContentOptions {
  angle: SuperContentAngle;
  length: SuperContentLength;
  toneDepth: SuperContentToneDepth;
  emojiLevel: SuperEmojiLevel;
  perspective: SuperContentPerspective;
  includeBulletSpecs: boolean;
  customWritingNotes: string;
}

export const SUPER_CONTENT_ANGLES: Array<{
  id: SuperContentAngle;
  label: string;
  description: string;
}> = [
  {
    id: 'mixed_auto',
    label: 'Tự động biến hóa đa dạng',
    description: 'Tự luân phiên góc viết bán hàng, thương hiệu, kỹ thuật & giải pháp để hàng loạt bài không bị trùng văn phong.',
  },
  {
    id: 'sales_conversion',
    label: 'Bán hàng trực diện (PAS / AIDA)',
    description: 'Đánh thẳng vào vấn đề chi phí/tiến độ, nêu chứng minh thực tế, xử lý rào cản và thúc đẩy báo giá.',
  },
  {
    id: 'brand_storytelling',
    label: 'Câu chuyện Thương hiệu & Uy tín',
    description: 'Xây niềm tin dài hạn từ triết lý làm nghề, sự chỉn chu của đội ngũ và cam kết đồng hành cùng công trình.',
  },
  {
    id: 'technical_deep_dive',
    label: 'Phân tích Kỹ thuật Chuyên sâu',
    description: 'Đi sâu vào cấu tạo lõi gỗ, keo ép, độ ẩm, khả năng chịu lực & tái sử dụng dựa trên tri thức thật.',
  },
  {
    id: 'pain_solution',
    label: 'Giải quyết Nỗi đau & So sánh Giá trị',
    description: 'Chỉ ra sai lầm tốn kém khi chọn sai quy cách, đưa giải pháp tối ưu vòng đời và chi phí trên mỗi m².',
  },
  {
    id: 'factory_behind_scenes',
    label: 'Hậu trường Xưởng & Kiểm định QC',
    description: 'Dẫn người xem vào dây chuyền ép nhiệt, đo độ dày, đóng kiện xuất kho — chân thực và thuyết phục.',
  },
];

export const SUPER_CONTENT_LENGTHS: Array<{
  id: SuperContentLength;
  label: string;
  wordHint: string;
}> = [
  { id: 'short', label: 'Ngắn gọn (60–90 từ)', wordHint: '60–90 từ' },
  { id: 'medium', label: 'Tiêu chuẩn (140–220 từ)', wordHint: '140–220 từ' },
  { id: 'long', label: 'Chuyên sâu (260–420 từ)', wordHint: '260–420 từ' },
];

export const SUPER_CONTENT_TONES: Array<{
  id: SuperContentToneDepth;
  label: string;
}> = [
  { id: 'practical_builder', label: 'Thực chiến công trình · Thẳng thắn' },
  { id: 'expert_advisory', label: 'Chuyên gia kỹ thuật · Phân tích sâu' },
  { id: 'conversational_trust', label: 'Gần gũi · Chia sẻ thật tâm' },
  { id: 'b2b_formal', label: 'Chuẩn B2B · Đối tác & Dự án lớn' },
  { id: 'high_energy_hook', label: 'Nhịp nhanh · Thúc đẩy hành động' },
];

export const DEFAULT_SUPER_CONTENT_OPTIONS: SuperContentOptions = {
  angle: 'mixed_auto',
  length: 'medium',
  toneDepth: 'practical_builder',
  emojiLevel: 'minimal',
  perspective: 'first_person_factory',
  includeBulletSpecs: true,
  customWritingNotes: '',
};

export type SuperPostReviewStatus = 'pending' | 'approved' | 'needs_edit';

export interface SuperPlatformPost {
  platform: SuperPlatformId;
  title: string;
  hook: string;
  description: string;
  hashtags: string[];
  cta: string;
  angleLabel?: string;
  reviewStatus?: SuperPostReviewStatus;
}

export interface SuperSceneSlotPlan {
  slotIndex: number;
  narrativeRole: 'opening' | 'body' | 'closing';
  targetGroup: SuperAssetGroup;
  resolvedGroup: SuperAssetGroup;
  assetId: string;
  assetName: string;
  durationSec: number;
  timelineIn: number;
  timelineOut: number;
  sourceIn: number;
  sourceOut: number;
  loop: boolean;
  speed: number;
  usedMarkedRangeLabel?: string;
}

export interface SuperCompositionPlanItem {
  planId: string;
  index: number;
  outputName: string;
  messageId: string;
  messageTitle: string;
  coreMessage: string;
  messageGoal: SuperMessageGoal;
  profile: RhythmProfileItem;
  allocationPresetId: SuperAllocationPresetId;
  aspectRatio: AspectRatio;
  exportResolution?: ExportResolutionPreset;
  muteOriginalAudioResolved?: boolean;
  introChoiceId: string;
  introLabel: string;
  introDuration: number;
  bodyDuration: number;
  outroChoiceId: string;
  outroLabel: string;
  outroDuration: number;
  totalDuration: number;
  musicChoiceId: string;
  musicLabel: string;
  musicTimelineMode?: BatchMusicTimelineMode;
  musicStartSec?: number;
  musicEndMode?: BatchMusicEndMode;
  musicEndSec?: number;
  musicVolume: number;
  titleEnabled: boolean;
  titleTemplateId: string;
  titleTemplateIds?: string[];
  titleTemplateName?: string;
  titleLine1: string;
  titleLine2: string;
  titleStartMode: BatchTitleStartMode;
  titleOffsetSec: number;
  titleDurationSec: number;
  titleX?: number;
  titleY?: number;
  titleScale?: number;
  universalTitleTemplate?: import('../unified-motion/universalTypes').UniversalMotionTemplate | null;
  universalTitleUserValues?: Record<string, string>;
  universalTitleUserColors?: Record<string, string>;
  universalTitleUserLogos?: Record<string, string>;
  motionTitleEnabled?: boolean;
  motionTitleTemplateId?: string;
  motionTitleTemplateIds?: string[];
  motionTitleTemplateName?: string;
  overlayEnabled: boolean;
  overlayChoiceId: string;
  overlayChoiceIds?: string[];
  overlayLabel: string;
  overlayTimingMode: BatchOverlayTimingMode;
  overlayOffsetSec: number;
  overlayEndMode?: BatchOverlayEndMode;
  overlayDurationSec?: number;
  overlayRepeatMode?: 'once' | 'repeat_every';
  overlayRepeatIntervalSec?: number;
  overlayX?: number;
  overlayY?: number;
  overlayScale?: number;
  overlayRotation?: number;
  overlayBlendMode: OverlayBlendMode;
  overlayOpacity: number;
  lutEnabled: boolean;
  lutChoiceId: string;
  lutLabel: string;
  lutIntensity: number;
  lutApplyScope: BatchLutApplyScope;
  lutStartSec?: number;
  lutEndMode?: BatchMusicEndMode;
  lutEndSec?: number;
  scenes: SuperSceneSlotPlan[];
  groupCounts: Record<SuperAssetGroup, number>;
  resolvedTransitions?: ResolvedCutTransition[];
  endingTransition?: EndingTransitionId;
  endingDurationSec?: number;
  transitionWarnings?: string[];
  warnings: string[];
  seedVariant: number;
  editingProfileId?: string;
  editingProfileName?: string;
  editingProfilePattern?: import('../profile-system/types').ProfileCutPattern;
  voiceChoiceId?: string;
  voiceLabel?: string;
  voiceVolume?: number;
  fpsOverride?: number;
  resolvedMovItems?: import('../profile-system/types').ResolvedMovOverlayInstance[];
  colorDuotone?: import('../types/studio').DuotoneConfig;
  hasOverrides?: boolean;
  hasIntroOverride?: boolean;
  hasOutroOverride?: boolean;
  hasMusicOverride?: boolean;
  hasTitleOverride?: boolean;
  hasOverlayOverride?: boolean;
  hasLutOverride?: boolean;
  hasMetaOverride?: boolean;
}

export interface SuperBatchFeasibilityReport {
  isFeasible: boolean;
  requestedCount: number;
  maxCreatableVideos: number;
  totalPoolSeconds: number;
  totalPoolCount: number;
  longestProfileDuration: number;
  shortestProfileDuration: number;
  candidateProfilesCount: number;
  shortageReason: string | null;
  perGroupStats: Record<
    SuperAssetGroup,
    {
      count: number;
      totalSec: number;
    }
  >;
}

export interface SuperEditorBatchConfig {
  videoCount: number;
  aspectRatio: AspectRatio;
  exportResolution: ExportResolutionPreset;
  batchNamePrefix: string;
  /** Selected EditingProfile IDs from the refactored Profile Engine */
  selectedEditingProfileIds?: string[];
  /** How Profiles are chosen from the library: random across all active profiles, random among selected, or round-robin */
  editingProfilePickMode?: 'random_all' | 'random_selected' | 'round_robin_selected';
  /** Temporary runtime toggle per aspect ratio without mutating source Profiles */
  runtimeAspectRatioOverrides?: Partial<Record<AspectRatio, boolean>>;
  /** Unified Batch Resource Mixer (8 channels: Intro, Outro, LUT, Music, Title, Motion Title, Overlay, Voice) */
  resourceMixer?: import('./batchResourceMixer').BatchResourceMixerConfig;
  /** Frozen concrete per-video resource assignments (index -> slot -> choiceId) */
  mixerLockedAssignments?: import('./batchResourceMixer').MixerLockedAssignmentsMap;
  /** Frozen concrete multi-layer assignments for Title, Motion Assets & Overlay (index -> slot -> choiceId[]) */
  mixerMultiAssignments?: import('./batchResourceMixer').MixerMultiLockedAssignmentsMap;
  mixerConfirmedAt?: number;
  profileMode: BatchProfileMode;
  prefer25to45Profiles: boolean;
  selectedProfileIds: string[];
  customRhythmProfiles?: RhythmProfileItem[];
  allocationPresetId: SuperAllocationPresetId;
  customWeights: SuperGroupWeights;
  muteOriginalAudio: boolean;
  avoidDuplicateAcrossBatch: boolean;

  introMode: BatchSlotPickMode;
  introChoiceId: string;
  introSourceScope: BatchSlotSourceScope;
  introDriveFolderId?: string;
  introDriveFolderName?: string;
  introOverridesByIndex?: Record<number, BatchPerVideoSlotOverride>;

  outroMode: BatchSlotPickMode;
  outroChoiceId: string;
  outroSourceScope: BatchSlotSourceScope;
  outroDriveFolderId?: string;
  outroDriveFolderName?: string;
  outroOverridesByIndex?: Record<number, BatchPerVideoSlotOverride>;

  musicMode: BatchSlotPickMode;
  musicChoiceId: string;
  musicSourceScope: BatchSlotSourceScope;
  musicDriveFolderId?: string;
  musicDriveFolderName?: string;
  musicTimelineMode: BatchMusicTimelineMode;
  musicCustomStartAnchor: BatchMusicStartAnchor;
  musicStartSec: number;
  musicEndMode: BatchMusicEndMode;
  musicEndSec: number;
  musicFadeInSec: number;
  musicFadeOutSec: number;
  musicVolume: number;
  autoSmartTrimMusic: boolean;
  musicOverridesByIndex?: Record<number, BatchPerVideoMusicOverride>;

  titleEnabled: boolean;
  titleMode: BatchTitleMode;
  titleTemplateId: string;
  titleRandomTemplateIds: string[];
  titleLine1: string;
  titleLine2: string;
  titleContentBank: BatchTitleContentItem[];
  titleStartMode: BatchTitleStartMode;
  titleOffsetSec: number;
  titleDurationSec: number;
  titleX: number;
  titleY: number;
  titleMaxWidthPercent: number;
  titleAnimationPreset: TitleAnimationPresetId;
  universalTitleTemplate?: import('../unified-motion/universalTypes').UniversalMotionTemplate | null;
  universalTitleUserValues?: Record<string, string>;
  universalTitleUserColors?: Record<string, string>;
  universalTitleUserLogos?: Record<string, string>;
  titleOverridesByIndex?: Record<number, BatchPerVideoTitleOverride>;

  overlayEnabled: boolean;
  overlayMode: BatchOverlayMode;
  overlayChoiceId: string;
  overlayRandomChoiceIds: string[];
  overlaySourceScope: BatchSlotSourceScope;
  overlayDriveFolderId?: string;
  overlayDriveFolderName?: string;
  overlayTimingMode: BatchOverlayTimingMode;
  overlayOffsetSec: number;
  overlayEndMode: BatchOverlayEndMode;
  overlayDurationSec: number;
  overlayRepeatMode: 'once' | 'repeat_every';
  overlayRepeatIntervalSec: number;
  overlayX: number;
  overlayY: number;
  overlayScale: number;
  overlayOpacity: number;
  overlayBlendMode: OverlayBlendMode;
  overlayRotation: number;
  overlayOverridesByIndex?: Record<number, BatchPerVideoOverlayOverride>;

  lutEnabled: boolean;
  lutMode: BatchLutMode;
  lutChoiceId: string;
  lutRandomChoiceIds: string[];
  lutSourceScope: BatchSlotSourceScope;
  lutDriveFolderId?: string;
  lutDriveFolderName?: string;
  lutIntensity: number;
  lutApplyScope: BatchLutApplyScope;
  lutStartSec: number;
  lutEndMode: BatchMusicEndMode;
  lutEndSec: number;
  lutAdjustments: BatchLutQuickAdjustments;
  lutOverridesByIndex?: Record<number, BatchPerVideoLutOverride>;

  videoMetaOverridesByIndex?: Record<number, BatchPerVideoMetaOverride>;
  autoDownloadEach?: boolean;

  transitionSettings?: TransitionProfileSettings;
  transitionCustomizedInSession?: boolean;

  selectedPlatforms: SuperPlatformId[];
  contentOptions: SuperContentOptions;
}

export interface SuperPlanRenderStatus {
  planId: string;
  state: 'pending' | 'rendering' | 'done' | 'error' | 'cancelled';
  progressPercent: number;
  stageLabel: string;
  errorMessage?: string;
  filename?: string;
  opfsFileName?: string;
  sizeBytes?: number;
  crc32?: number;
}

export interface SuperCompiledResult {
  project: ProjectState;
  warnings: string[];
}
