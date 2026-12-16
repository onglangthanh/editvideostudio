import type {
  AspectRatio,
  DuotoneConfig,
  MediaAsset,
  OverlayBlendMode,
  TimelineClip,
  TitleAnimationPresetId,
  TransitionType,
} from '../types/studio';
import type { ExportResolutionPreset } from '../render-engine/types';
import type {
  BatchLutApplyScope,
  BatchLutQuickAdjustments,
  BatchMusicEndMode,
  BatchMusicTimelineMode,
  BatchRhythmConfig,
  BatchTitleStartMode,
} from '../music-sync/batchRhythmEngine';
import type { EndingTransitionId } from '../transitions/types';
import type {
  MotionAssetType,
  SlotImageFitMode,
} from '../unified-motion/motionSlotTypes';
import type { UniversalMotionTemplate } from '../unified-motion/universalTypes';

export type BatchWorkflowStage = 'editing_room' | 'production_plan' | 'render_export';

export type BatchProjectStatus =
  | 'editing'
  | 'ready_for_plan'
  | 'plan_approved'
  | 'rendering'
  | 'completed'
  | 'partially_completed'
  | 'failed';

export type BatchVideoEditStatus =
  | 'unedited'
  | 'editing'
  | 'edited'
  | 'ready'
  | 'warning'
  | 'error';

export type BatchResourceStatus = 'ok' | 'warning' | 'missing';

export type FootageGroupTag = 'brand' | 'product' | 'production' | 'broll' | 'untagged';

export const FOOTAGE_GROUP_LABELS: Record<FootageGroupTag, string> = {
  brand: 'Brand',
  product: 'Product',
  production: 'Production',
  broll: 'B-roll',
  untagged: 'Chưa phân nhóm',
};

export interface BatchSceneClip {
  sceneId: string;
  order: number;
  sourceAssetId: string;
  sourceName: string;
  sourceType: 'video' | 'image';
  sourceOrigin: 'local' | 'project' | 'drive' | 'super_asset';
  footageGroup: FootageGroupTag;
  driveFileId?: string;
  sourceTotalDuration: number;
  inPoint: number;
  outPoint: number;
  duration: number;
  speed: number;
  loop: boolean;
  muteOriginalAudio: boolean;
  volume: number;
  fit: 'contain' | 'cover' | 'fit_width';
  transitionIn: TransitionType;
  transitionDuration: number;
  shortFootageWarning?: string;
  trimmedByUser?: boolean;
  replacedByUser?: boolean;
}

export interface BatchIntroConfig {
  enabled: boolean;
  mode: 'none' | 'library' | 'drive' | 'local' | 'creative';
  choiceId: string;
  label: string;
  durationSec: number;
  sourceMode: 'media' | 'title_template' | 'motion_title' | 'hybrid';
  titleTemplateId?: string;
  motionTitleId?: string;
  headlineText?: string;
  kickerText?: string;
  subText?: string;
  showLogo?: boolean;
  transitionType?: string;
  driveFolderId?: string;
  driveFolderName?: string;
  localAssetId?: string;
}

export interface BatchOutroConfig {
  enabled: boolean;
  mode: 'none' | 'manual' | 'locked_random';
  choiceId: string;
  label: string;
  durationSec: number;
  sourceScope: 'library' | 'drive_folder' | 'local';
  driveFolderId?: string;
  driveFolderName?: string;
  localAssetId?: string;
  headlineText?: string;
  ctaText?: string;
  showLogo?: boolean;
  lockedRandomSeed?: number;
  lockedAt?: number;
}

export interface BatchTitleConfig {
  enabled: boolean;
  libraryKind: 'title' | 'motion_title' | 'opening_title' | 'motion_studio';
  templateId: string;
  templateName: string;
  line1: string;
  line2: string;
  startMode: BatchTitleStartMode;
  offsetSec: number;
  startTime: number;
  durationSec: number;
  x: number;
  y: number;
  scale: number;
  maxWidthPercent: number;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
  backgroundColor?: string;
  backgroundOpacity?: number;
  animationPreset: TitleAnimationPresetId;
}

export type BatchMotionDisplayMode = 'overlay' | 'insert';

export type BatchInsertPlacement =
  | 'before_intro'
  | 'after_intro'
  | 'after_scene_index'
  | 'before_outro'
  | 'at_time';

export type BatchMotionAspectOverrideMode = 'auto' | 'crop' | 'fit';

export interface BatchMotionTextSlotValue {
  text: string;
  fontFamily?: string;
  fontSize?: number;
  color?: string;
}

export interface BatchMotionImageSlotValue {
  sourceKind: 'default' | 'upload' | 'library';
  mediaId?: string;
  brandAssetId?: string;
  dataUrl?: string;
  fileName?: string;
  mimeType?: string;
  fitMode: SlotImageFitMode;
  crop: {
    zoom: number;
    panX: number;
    panY: number;
  };
}

export interface BatchMotionTemplateInstance {
  instanceId: string;
  templateId: string;
  templateName: string;
  assetType: MotionAssetType;
  templateVersion: number;
  templateSnapshot: UniversalMotionTemplate;
  textSlotValues: Record<string, BatchMotionTextSlotValue>;
  imageSlotValues: Record<string, BatchMotionImageSlotValue>;
  speedMultiplier: number;
  createdAt: number;
  updatedAt: number;
}

export interface BatchOverlayLayerItem {
  id: string;
  choiceId: string;
  label: string;
  sourceType: 'brand_asset' | 'project_media' | 'drive_media' | 'local' | 'template';
  mediaId?: string;
  driveFileId?: string;
  startTime: number;
  durationSec: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  blendMode: OverlayBlendMode;
  rotation: number;
  fadeInSec: number;
  fadeOutSec: number;
  endHandling: 'stop_before_outro' | 'keep_to_end' | 'duration';
  startAnchor?: 'after_intro' | 'before_outro' | 'absolute';
  anchorOffsetSec?: number;
  enabled: boolean;
  displayMode?: BatchMotionDisplayMode;
  insertPlacement?: BatchInsertPlacement;
  insertSceneIndex?: number;
  layerOrder?: number;
  speedMultiplier?: number;
  aspectOverrideMode?: BatchMotionAspectOverrideMode;
  templateInstance?: BatchMotionTemplateInstance;
}

export interface BatchVoiceConfig {
  enabled: boolean;
  sourceOrigin: 'none' | 'project' | 'local' | 'drive';
  mediaId?: string;
  assetName?: string;
  assetDurationSec: number;
  startTime: number;
  inPoint: number;
  outPoint: number;
  volume: number;
  muted: boolean;
  fadeInSec: number;
  fadeOutSec: number;
  loop?: boolean;
  driveFileId?: string;
}

export type BatchShortMusicPolicy = 'loop' | 'hold_end' | 'cut_video';

export interface BatchMusicConfig {
  enabled: boolean;
  choiceId: string;
  label: string;
  sourceOrigin: 'project' | 'brand' | 'drive' | 'local';
  mediaId?: string;
  driveFileId?: string;
  assetDurationSec: number;
  timelineMode: BatchMusicTimelineMode;
  startTime: number;
  endTime: number;
  inPoint: number;
  outPoint: number;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  shortPolicy: BatchShortMusicPolicy;
  autoSmartTrim: boolean;
  muted?: boolean;
}

export interface BatchLutConfig {
  enabled: boolean;
  choiceId: string;
  label: string;
  sourceType: 'builtin' | 'custom_db' | 'drive_lut' | 'local';
  lutId: string;
  intensity: number;
  applyScope: BatchLutApplyScope;
  startTime: number;
  endMode: BatchMusicEndMode;
  endTime: number;
  adjustments: BatchLutQuickAdjustments;
  duotone?: DuotoneConfig;
}

export interface BatchVideoItem {
  id: string;
  index: number;
  code: string;
  name: string;
  aspectRatio: AspectRatio;
  exportResolution: ExportResolutionPreset;
  fps: number;
  profileId: string;
  profileName: string;
  profilePattern: string;
  seedVariant: number;
  muteOriginalAudio: boolean;
  editStatus: BatchVideoEditStatus;
  resourceStatus: BatchResourceStatus;
  isCompletedMarked: boolean;
  appliedTemplateId?: string;
  appliedTemplateName?: string;
  thumbnailUrl?: string;
  scenes: BatchSceneClip[];
  intro: BatchIntroConfig;
  outro: BatchOutroConfig;
  title: BatchTitleConfig;
  overlays: BatchOverlayLayerItem[];
  voice: BatchVoiceConfig;
  music: BatchMusicConfig;
  lut: BatchLutConfig;
  endingTransition: EndingTransitionId;
  endingDurationSec: number;
  extraCustomClips: TimelineClip[];
  updatedAt: number;
}

export interface BatchProjectRoom {
  id: string;
  name: string;
  status: BatchProjectStatus;
  workflowStage: BatchWorkflowStage;
  createdAt: number;
  updatedAt: number;
  masterProfileId?: string;
  masterProfileName?: string;
  defaultAspectRatio: AspectRatio;
  defaultResolution: ExportResolutionPreset;
  footageGroupMap: Record<string, FootageGroupTag>;
  videos: BatchVideoItem[];
  approvedPlanSnapshotId?: string;
  legacyConfigSnapshot?: BatchRhythmConfig;
}

export type BatchVideoTemplateMode = 'fixed' | 'flexible';

export interface BatchVideoTemplate {
  id: string;
  name: string;
  description?: string;
  templateMode: BatchVideoTemplateMode;
  ownership: 'personal' | 'admin';
  createdBy: string;
  createdAt: number;
  updatedAt: number;
  aspectRatio: AspectRatio;
  exportResolution: ExportResolutionPreset;
  fps: number;
  profileId: string;
  profileName: string;
  profilePattern: string;
  muteOriginalAudio: boolean;
  sceneSlotDurations: number[];
  fixedSceneRefs?: Array<{
    order: number;
    sourceAssetId: string;
    sourceName: string;
    sourceOrigin: BatchSceneClip['sourceOrigin'];
    footageGroup: FootageGroupTag;
    inPoint: number;
    outPoint: number;
    duration: number;
    speed: number;
    loop: boolean;
    transitionIn: TransitionType;
    transitionDuration: number;
  }>;
  intro: BatchIntroConfig;
  outro: BatchOutroConfig;
  title: BatchTitleConfig;
  overlays: BatchOverlayLayerItem[];
  voice: BatchVoiceConfig;
  music: BatchMusicConfig;
  lut: BatchLutConfig;
  endingTransition: EndingTransitionId;
  endingDurationSec: number;
}

export type BatchIssueSeverity = 'error' | 'warning' | 'info';

export type BatchIssueCategory =
  | 'video'
  | 'audio'
  | 'voice'
  | 'overlay'
  | 'intro_outro'
  | 'title'
  | 'lut'
  | 'duration'
  | 'resolution'
  | 'naming';

export interface BatchValidationIssue {
  id: string;
  videoId?: string;
  videoCode?: string;
  videoName?: string;
  severity: BatchIssueSeverity;
  category: BatchIssueCategory;
  message: string;
  actionHint?: string;
}

export interface ProductionPlanVideoBreakdown {
  videoId: string;
  code: string;
  name: string;
  outputFilename: string;
  aspectRatio: AspectRatio;
  exportResolution: ExportResolutionPreset;
  fps: number;
  totalDurationSec: number;
  introDurationSec: number;
  bodyDurationSec: number;
  outroDurationSec: number;
  sceneCount: number;
  lutLabel: string;
  lutIntensity: number;
  introLabel: string;
  outroLabel: string;
  titleLabel: string;
  overlaySummary: string;
  voiceSummary: string;
  musicSummary: string;
  estimatedSizeBytes: number;
  status: BatchVideoEditStatus;
  resourceStatus: BatchResourceStatus;
  errorCount: number;
  warningCount: number;
}

export interface ProductionPlanSnapshot {
  snapshotId: string;
  batchProjectId: string;
  batchName: string;
  createdAt: number;
  approvedAt?: number;
  totalVideos: number;
  totalDurationSec: number;
  aspectRatioSummary: string;
  resolutionSummary: string;
  estimatedTotalSizeBytes: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  issues: BatchValidationIssue[];
  videoBreakdowns: ProductionPlanVideoBreakdown[];
  videos: BatchVideoItem[];
}

export type RenderJobStatus =
  | 'pending'
  | 'rendering'
  | 'done'
  | 'error'
  | 'cancelled';

export interface RenderQueueVideoJob {
  videoId: string;
  index: number;
  code: string;
  outputFilename: string;
  status: RenderJobStatus;
  progressPercent: number;
  stageLabel: string;
  durationSec: number;
  sizeBytes?: number;
  crc32?: number;
  savedDestination?: 'directory' | 'opfs_zip' | 'download';
  savedFileName?: string;
  opfsFileName?: string;
  errorMessage?: string;
  startedAt?: number;
  finishedAt?: number;
}

export interface BatchMediaLookup {
  assetsById: Map<string, MediaAsset>;
  driveAssetsByFileId?: Map<string, MediaAsset>;
}
