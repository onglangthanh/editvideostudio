import type { AspectRatio, OverlayBlendMode } from '../types/studio';

/**
 * 4 canonical footage groups used across Super Editor & Profile Engine.
 */
export type ProfileFootageGroupKey = 'brand' | 'product' | 'production' | 'broll';

export const PROFILE_FOOTAGE_GROUPS: ProfileFootageGroupKey[] = [
  'brand',
  'product',
  'production',
  'broll',
];

/**
 * 1. PROFILE INFORMATION
 * Basic identity, optional preview thumbnail, active status & library sort order.
 */
export interface EditingProfileInfo {
  id: string;
  name: string;
  description?: string;
  thumbnailUrl?: string;
  active: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

/**
 * 2. DURATION (MAIN BODY FOOTAGE ONLY)
 * Never includes Intro, Outro, Title, Overlay, or Music durations.
 */
export type ProfileDurationMode = 'fixed' | 'range';

export interface ProfileDurationConfig {
  mode: ProfileDurationMode;
  /** Target body duration in seconds when mode === 'fixed' */
  fixedSec: number;
  /** Minimum body duration in seconds when mode === 'range' */
  minSec: number;
  /** Maximum body duration in seconds when mode === 'range' */
  maxSec: number;
}

/**
 * 3. CUT RHYTHM
 */
export type ProfileCutPattern =
  | 'random'
  | 'slow_to_fast'
  | 'fast_to_slow'
  | 'slow_fast_slow'
  | 'steady_rhythm';

export const PROFILE_CUT_PATTERN_LABELS: Record<
  ProfileCutPattern,
  { label: string; description: string }
> = {
  random: {
    label: 'Ngẫu nhiên linh hoạt',
    description: 'Phân bổ thời lượng cắt tự nhiên trong khoảng Min–Max.',
  },
  slow_to_fast: {
    label: 'Chậm → Nhanh dần',
    description: 'Mở đầu nhịp thoáng, càng về cuối cắt càng dồn dập.',
  },
  fast_to_slow: {
    label: 'Nhanh → Chậm dần',
    description: 'Hook mở đầu cắt nhanh thu hút, về sau nhịp êm hơn.',
  },
  slow_fast_slow: {
    label: 'Chậm · Nhanh · Chậm',
    description: 'Mở êm, tăng tốc cao trào ở giữa và hạ nhịp ở cuối.',
  },
  steady_rhythm: {
    label: 'Nhịp đều ổn định',
    description: 'Các phân cảnh có độ dài đồng đều, mượt mắt.',
  },
};

export interface ProfileCutRhythmConfig {
  minCutSec: number;
  maxCutSec: number;
  pattern: ProfileCutPattern;
  muteOriginalAudio: boolean;
  /** Optional hint preserved during migration from legacy hyphenated patterns */
  legacyPatternHint?: string;
}

/**
 * 4. FOOTAGE SELECTION (4 GROUPS: BRAND / PRODUCT / PRODUCTION / B-ROLL)
 * Priority + flexible fallback instead of brittle hard percentage quotas.
 */
export type FootageGroupPriority = 'high' | 'medium' | 'low';

export interface FootageGroupRule {
  enabled: boolean;
  priority: FootageGroupPriority;
}

export interface ProfileFootageSelectionConfig {
  groups: Record<ProfileFootageGroupKey, FootageGroupRule>;
  /** Allow automatic fallback to other enabled/available groups when prioritized group lacks clips */
  allowSmartFallback: boolean;
}

/**
 * 5. SCENE SEQUENCE
 */
export type ProfileSceneSequenceMode =
  | 'controlled_random'
  | 'alternating_groups'
  | 'product_first'
  | 'production_first'
  | 'brand_first';

export const PROFILE_SCENE_SEQUENCE_LABELS: Record<
  ProfileSceneSequenceMode,
  { label: string; description: string }
> = {
  controlled_random: {
    label: 'Ngẫu nhiên có kiểm soát',
    description: 'Chọn xen kẽ theo mức độ ưu tiên, tránh lặp liền kề.',
  },
  alternating_groups: {
    label: 'Xen kẽ giữa các nhóm',
    description: 'Luân phiên giữa các nhóm đã bật để hình ảnh đa dạng.',
  },
  product_first: {
    label: 'Ưu tiên Product trước',
    description: 'Đẩy cận cảnh sản phẩm lên phần đầu rồi chuyển sang các nhóm khác.',
  },
  production_first: {
    label: 'Ưu tiên Production trước',
    description: 'Nhấn mạnh dây chuyền & xưởng sản xuất trước, tiếp nối sản phẩm.',
  },
  brand_first: {
    label: 'Ưu tiên Brand trước',
    description: 'Mở đầu bằng nhận diện thương hiệu / showroom rồi vào nội dung chính.',
  },
};

export type SceneGroupFocus = 'auto' | ProfileFootageGroupKey;

export interface ProfileSceneSequenceConfig {
  mode: ProfileSceneSequenceMode;
  openingFocus: SceneGroupFocus;
  endingFocus: SceneGroupFocus;
}

/**
 * 6. ASPECT RATIO & DUPLICATE CONTROL
 * Supported ratios: 9:16 (default ON), 16:9 (default OFF), 4:5 (default OFF).
 * 1:1 kept optional only for legacy compatibility if imported.
 */
export type SupportedProfileAspectRatio = '9:16' | '16:9' | '4:5';

export interface ProfileAspectRatioMap {
  '9:16': boolean;
  '16:9': boolean;
  '4:5': boolean;
  '1:1'?: boolean;
}

export interface ProfileDuplicateControlConfig {
  /** Never place the exact same source clip back-to-back within a video */
  avoidConsecutiveClip: boolean;
  /** Prefer distinct clips throughout a single video */
  avoidReuseWithinVideo: boolean;
  /** When footage pool is shorter than needed, loop clips gracefully instead of failing */
  allowControlledLoopOnShortage: boolean;
  /** Minimize identical clip sequences across multiple videos in a batch */
  avoidSameSequenceAcrossBatch: boolean;
  /** Always prioritize unused clips before repeating any footage across batch */
  preferUnusedFootageFirst: boolean;
}

/**
 * NEW UNIFIED PROFILE MODEL:
 * PROFILE = VIDEO EDITING RULEBOOK FROM FOOTAGE POOL ONLY.
 * Strictly contains NO LUT, Music, Intro, Outro, Title, Overlay, MOV, Voice, or Render settings.
 */
export interface EditingProfile extends EditingProfileInfo {
  duration: ProfileDurationConfig;
  cutRhythm: ProfileCutRhythmConfig;
  footageSelection: ProfileFootageSelectionConfig;
  sceneSequence: ProfileSceneSequenceConfig;
  aspectRatios: ProfileAspectRatioMap;
  duplicateControl: ProfileDuplicateControlConfig;
  /** Optional metadata preserved non-destructively from legacy migrations */
  legacyRhythmProfileId?: string;
  legacyMasterProfileId?: string;
  legacyRawExtension?: Record<string, unknown>;
}

/**
 * Runtime planning inputs & results for main body footage assembly.
 */
export interface ProfileFootageItem {
  id: string;
  name: string;
  group: ProfileFootageGroupKey;
  duration: number;
  usableIntervals?: Array<{ start: number; end: number }>;
  markedRanges?: Array<{ startSec: number; endSec: number; label: string }>;
}

export interface ProfilePlannedScene {
  slotIndex: number;
  narrativeRole: 'opening' | 'body' | 'closing';
  targetGroup: ProfileFootageGroupKey;
  resolvedGroup: ProfileFootageGroupKey;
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

export interface CrossBatchFootprintState {
  clipUseCounts: Record<string, number>;
  usedIntervalsMap: Record<string, Array<{ start: number; end: number }>>;
  recentSignatures: string[];
}

export interface ProfileBodyPlanResult {
  profileId: string;
  profileName: string;
  aspectRatio: AspectRatio;
  seedVariant: number;
  bodyDurationSec: number;
  cutDurations: number[];
  scenes: ProfilePlannedScene[];
  groupCounts: Record<ProfileFootageGroupKey, number>;
  warnings: string[];
  resolvedPattern: ProfileCutPattern;
}

/**
 * Batch Output Naming & Alpha Helpers (used by Batch Resource Mixer & Batch Render Export)
 */
export const OVERLAY_CATEGORY_TAG_PRESETS = [
  'Sale',
  'Brand',
  'Product',
  'Story',
] as const;

export type OverlayCategoryTagPreset = (typeof OVERLAY_CATEGORY_TAG_PRESETS)[number];

export type OutputNameTokenKey = 'name' | 'ratio' | 'overlay' | 'index';

export interface OutputNamingConfig {
  baseName: string;
  overlayLabelMode: 'auto_from_overlay' | 'custom';
  overlayTag: string;
  ratioFormat: '16x9' | '16-9';
  includeFields: Record<OutputNameTokenKey, boolean>;
  fieldOrder: OutputNameTokenKey[];
  separator: '_' | '-';
}

export interface OutroDriveCachedItem {
  id: string;
  name: string;
  mimeType?: string;
  size?: number;
  width?: number;
  height?: number;
  duration?: number;
}

export interface MovAlphaCheckResult {
  hasAlphaWarning: boolean;
  confidence: 'supported_alpha' | 'opaque_recommended_screen' | 'unknown';
  message?: string;
}

export interface ResolvedMovOverlayInstance {
  instanceId: string;
  sourceItemId: string;
  label: string;
  choiceId: string;
  startTime: number;
  duration: number;
  endTime: number;
  x: number;
  y: number;
  scale: number;
  displayFit: 'contain' | 'cover' | 'stretch_frame';
  opacity: number;
  blendMode: OverlayBlendMode;
  rotation: number;
  layerOrder: number;
  fadeInSec: number;
  fadeOutSec: number;
  endHandling: 'clamp' | 'loop_until_end' | 'stop_before_outro';
  timingMode: 'absolute' | 'relative_start' | 'relative_end' | 'interval' | 'random';
}

/**
 * Migrated Presentation Resource Snapshot:
 * Extracted cleanly from legacy MasterProfile[] so LUT / Intro / Outro / Music / Overlay / Title
 * configurations are NEVER lost and can be loaded into Batch Resource Mixer.
 */
export interface MigratedBatchResourcePreset {
  id: string;
  name: string;
  sourceMasterProfileId: string;
  migratedAt: number;
  intro?: {
    enabled: boolean;
    choiceId?: string;
    sourceScope?: string;
    driveFolderId?: string;
    driveFolderName?: string;
  };
  outro?: {
    enabled: boolean;
    choiceId?: string;
    sourceScope?: string;
    driveFolderId?: string;
    driveFolderName?: string;
  };
  audio?: {
    enabled: boolean;
    choiceId?: string;
    sourceScope?: string;
    volume?: number;
    autoSmartTrim?: boolean;
  };
  colorLut?: {
    enabled: boolean;
    choiceId?: string;
    intensity?: number;
    applyScope?: string;
  };
  title?: {
    enabled: boolean;
    templateId?: string;
    line1?: string;
    line2?: string;
  };
  overlay?: {
    enabled: boolean;
    choiceIds: string[];
    driveFolderId?: string;
    driveFolderName?: string;
  };
}

/**
 * Migration Audit & Rollback Reports
 */
export interface ProfileMigrationRecord {
  legacyId: string;
  legacyName: string;
  legacyKind: 'master_profile_v1' | 'rhythm_profile';
  editingProfileId: string;
  status: 'migrated' | 'already_migrated' | 'error';
  extractedResourcePresetId?: string;
  message?: string;
}

export interface ProfileMigrationReport {
  schemaVersion: number;
  migratedAt: number;
  totalLegacyFound: number;
  migratedCount: number;
  skippedCount: number;
  errorCount: number;
  extractedResourcePresetsCount: number;
  records: ProfileMigrationRecord[];
}
