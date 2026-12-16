import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import { DEFAULT_TRACKS } from '../hooks/useProjectStore';
import {
  cloneLowerThirdConfig,
  createDefaultTitleTemplatesFromPresets,
} from '../template-admin/lowerThirdPresets';
import {
  buildSharedIntroTimelineClips,
  buildSharedOutroTimelineClips,
  DEFAULT_SHARED_INTRO_OUTRO,
} from '../template-studio/sharedIntroOutroDefaults';
import { brandAssetToMediaAsset } from '../template-studio/templateEngine';
import {
  AdjustmentClip,
  AspectRatio,
  AudioClip,
  ColorAdjustments,
  DuotoneConfig,
  LutReference,
  MediaAsset,
  OverlayBlendMode,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  TitleAnimationPresetId,
  VideoClip,
} from '../types/studio';
import { getCachedDriveOutroAssets } from '../profile-system/driveLocationCache';
import type { ResolvedMovOverlayInstance } from '../profile-system/types';
import {
  MOTION_OVERLAY_CHOICE_PREFIX,
  TITLE_OVERLAY_CHOICE_PREFIX,
  buildOverlayTemplateTextClip,
  isTemplateOverlayChoiceId,
  resolveTemplateOverlayLabel,
} from '../profile-system/overlayTemplateResolver';
import {
  compileCreativeIntroClips,
} from '../profile-system/introTemplateCompiler';
import { buildEditableMotionTitleClipFromUniversal } from '../studio-shell/clipBuilderHelpers';
import { listAllUniversalTemplates } from '../unified-motion/universalRepository';
import {
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  IntroOutroPreset,
  RhythmProfileItem,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../types/template';
import { ExportResolutionPreset } from '../render-engine/types';
import {
  generateId,
  getResolutionForAspectRatio,
  roundTime,
} from '../utils/timecode';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { analyzeMusicAssetForSync } from './musicAnalyzer';
import { findBestSmartMusicTrim } from './smartMusicTrim';
import {
  generateRhythmSequence,
  getMaxUsableVideoDuration,
  getTotalUsableVideoDuration,
  parseRhythmDurationSequence,
  RhythmParseResult,
} from './syncPlanner';
import {
  MusicAnalysisResult,
  MusicSyncConfig,
  SourceVideoAnalysis,
  buildAssetFingerprint,
} from './types';
import {
  getLiveTransitionRegistry,
  getTransitionGovernanceSnapshot,
} from '../transitions/transitionClient';
import { resolveTransitionsForCutSequence } from '../transitions/transitionPlanner';
import type {
  EndingTransitionId,
  ResolvedCutTransition,
  TransitionProfileSettings,
} from '../transitions/types';

export type BatchProfileMode = 'auto' | 'manual';
export type BatchSlotPickMode = 'none' | 'manual' | 'auto_no_repeat';
export type BatchSlotSourceScope = 'library' | 'drive_folder';
export type BatchMusicTimelineMode = 'full_video' | 'body_only' | 'custom';
export type BatchMusicStartAnchor = 'from_0' | 'after_intro';
export type BatchMusicEndMode = 'to_end' | 'before_outro' | 'custom_end';
export type BatchTitleStartMode = 'after_intro' | 'absolute';
export type BatchTitleMode = 'single' | 'random_cycle' | 'per_video';

export type BatchOverlayMode = 'single' | 'random_cycle' | 'per_video';
export type BatchOverlayTimingMode =
  | 'whole_video'
  | 'body_only'
  | 'after_intro'
  | 'absolute';
export type BatchOverlayEndMode = 'to_end' | 'before_outro' | 'duration';

export type BatchLutMode = 'single' | 'random_cycle' | 'per_video';
export type BatchLutApplyScope = 'body_only' | 'all_video' | 'custom_window';

export interface BatchTitleContentItem {
  id: string;
  line1: string;
  line2: string;
}

export interface BatchPerVideoSlotOverride {
  enabled?: boolean;
  choiceId?: string;
}

export interface BatchPerVideoMusicOverride {
  enabled?: boolean;
  choiceId?: string;
  timelineMode?: BatchMusicTimelineMode;
  customStartAnchor?: BatchMusicStartAnchor;
  startSec?: number;
  endMode?: BatchMusicEndMode;
  endSec?: number;
  volume?: number;
}

export interface BatchPerVideoTitleOverride {
  enabled?: boolean;
  templateId?: string;
  line1?: string;
  line2?: string;
  startMode?: BatchTitleStartMode;
  offsetSec?: number;
  durationSec?: number;
  x?: number;
  y?: number;
  scale?: number;
}

export interface BatchPerVideoOverlayOverride {
  enabled?: boolean;
  choiceId?: string;
  timingMode?: BatchOverlayTimingMode;
  offsetSec?: number;
  endMode?: BatchOverlayEndMode;
  durationSec?: number;
  x?: number;
  y?: number;
  scale?: number;
  opacity?: number;
  blendMode?: OverlayBlendMode;
  rotation?: number;
}

export interface BatchPerVideoLutOverride {
  enabled?: boolean;
  choiceId?: string;
  intensity?: number;
  applyScope?: BatchLutApplyScope;
  startSec?: number;
  endMode?: BatchMusicEndMode;
  endSec?: number;
}

export interface BatchPerVideoMetaOverride {
  outputName?: string;
  profileId?: string;
  muteOriginalAudio?: boolean;
}

export interface BatchLutQuickAdjustments {
  exposure: number;
  contrast: number;
  saturation: number;
  temperature: number;
}

export interface BatchRhythmConfig {
  videoCount: number;
  aspectRatio: AspectRatio;
  exportResolution: ExportResolutionPreset;
  profileMode: BatchProfileMode;
  selectedProfileIds: string[];
  prefer25to45Profiles: boolean;
  customRhythmProfiles?: RhythmProfileItem[];
  selectedSourceIds: string[];
  muteOriginalAudio: boolean;
  smartOrder: boolean;

  introMode: BatchSlotPickMode;
  introChoiceId: string;
  introSourceScope: BatchSlotSourceScope;
  introDriveFolderId?: string;
  introDriveFolderName?: string;
  introOverridesByIndex: Record<number, BatchPerVideoSlotOverride>;

  outroMode: BatchSlotPickMode;
  outroChoiceId: string;
  outroSourceScope: BatchSlotSourceScope;
  outroDriveFolderId?: string;
  outroDriveFolderName?: string;
  outroOverridesByIndex: Record<number, BatchPerVideoSlotOverride>;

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
  musicOverridesByIndex: Record<number, BatchPerVideoMusicOverride>;

  titleEnabled: boolean;
  titleMode: BatchTitleMode;
  titleTemplateId: string;
  titleRandomTemplateIds: string[];
  titleLine1: string;
  titleLine2: string;
  titleContentBank: BatchTitleContentItem[];
  titleOverridesByIndex: Record<number, BatchPerVideoTitleOverride>;
  titleStartMode: BatchTitleStartMode;
  titleOffsetSec: number;
  titleDurationSec: number;
  titleX: number;
  titleY: number;
  titleScale?: number;
  titleMaxWidthPercent: number;
  titleAnimationPreset: TitleAnimationPresetId;

  overlayEnabled: boolean;
  overlayMode: BatchOverlayMode;
  overlaySourceScope: BatchSlotSourceScope;
  overlayDriveFolderId?: string;
  overlayDriveFolderName?: string;
  overlayChoiceId: string;
  overlayRandomChoiceIds: string[];
  overlayTimingMode: BatchOverlayTimingMode;
  overlayOffsetSec: number;
  overlayEndMode: BatchOverlayEndMode;
  overlayDurationSec: number;
  overlayX: number;
  overlayY: number;
  overlayScale: number;
  overlayOpacity: number;
  overlayBlendMode: OverlayBlendMode;
  overlayRotation: number;
  overlayFadeIn: number;
  overlayFadeOut: number;
  overlayOverridesByIndex: Record<number, BatchPerVideoOverlayOverride>;

  lutEnabled: boolean;
  lutMode: BatchLutMode;
  lutSourceScope: BatchSlotSourceScope;
  lutDriveFolderId?: string;
  lutDriveFolderName?: string;
  lutChoiceId: string;
  lutRandomChoiceIds: string[];
  lutIntensity: number;
  lutApplyScope: BatchLutApplyScope;
  lutStartSec: number;
  lutEndMode: BatchMusicEndMode;
  lutEndSec: number;
  lutAdjustments: BatchLutQuickAdjustments;
  lutOverridesByIndex: Record<number, BatchPerVideoLutOverride>;

  transitionSettings?: TransitionProfileSettings;
  transitionCustomizedInSession?: boolean;

  autoDownloadEach: boolean;
  batchNamePrefix: string;
  videoMetaOverridesByIndex?: Record<number, BatchPerVideoMetaOverride>;
}

export interface BatchIntroOutroOption {
  choiceId: string;
  kind: 'intro' | 'outro';
  sourceType: 'brand_asset' | 'preset' | 'shared_default' | 'drive_media' | 'template';
  label: string;
  duration: number;
  brandAsset?: BrandAssetItem;
  preset?: IntroOutroPreset;
  mediaAsset?: MediaAsset;
}

export interface BatchMusicOption {
  choiceId: string;
  sourceType: 'project_media' | 'brand_asset' | 'drive_media';
  label: string;
  mediaAsset: MediaAsset;
}

export interface BatchOverlayOption {
  choiceId: string;
  sourceType: 'brand_asset' | 'project_media' | 'drive_media';
  label: string;
  duration: number;
  isVideo: boolean;
  mediaAsset: MediaAsset;
}

export interface BatchLutOption {
  choiceId: string;
  sourceType: 'builtin' | 'custom_db' | 'drive_lut';
  label: string;
  description: string;
  lut: CubeLutAsset;
}

export interface ParsedBatchProfile {
  profile: RhythmProfileItem;
  parsed: RhythmParseResult;
  sceneCount: number;
  totalDuration: number;
  minCut: number;
  maxCut: number;
}

export interface BatchFeasibilityReport {
  feasible: boolean;
  usableVideoCount: number;
  totalPoolDuration: number;
  maxSingleInterval: number;
  candidateProfileCount: number;
  minProfileDuration: number;
  maxProfileDuration: number;
  requiredPoolDuration: number;
  missingPoolDuration: number;
  maxCreatableVideos: number;
  invalidVideos: Array<{ assetId: string; name: string; reason: string }>;
  errors: string[];
  warnings: string[];
}

export type BatchResolvedSourceTag = 'master' | 'variant' | 'custom' | 'none';

export interface BatchIntroResolvedMeta {
  enabled: boolean;
  label: string;
  sourceMode: 'media' | 'title_template' | 'motion_title' | 'hybrid';
  pickMode: BatchSlotPickMode;
  sourceScope: BatchSlotSourceScope;
  duration: number;
  choiceId: string;
  titleTemplateId?: string;
  titleTemplateName?: string;
  motionTitleId?: string;
  motionTitleName?: string;
  headlineText?: string;
  kickerText?: string;
  subText?: string;
  showLogo?: boolean;
  transitionType?: string;
  driveFolderName?: string;
  drivePending?: boolean;
  sourceTag: BatchResolvedSourceTag;
}

export interface BatchOutroResolvedMeta {
  enabled: boolean;
  label: string;
  pickMode: BatchSlotPickMode;
  sourceScope: BatchSlotSourceScope;
  duration: number;
  choiceId: string;
  headlineText?: string;
  ctaText?: string;
  endingEffect?: string;
  showLogo?: boolean;
  driveFolderName?: string;
  driveFolderPath?: string;
  drivePending?: boolean;
  sourceTag: BatchResolvedSourceTag;
}

export interface BatchTitleResolvedMeta {
  enabled: boolean;
  templateId: string;
  templateName: string;
  line1: string;
  line2: string;
  mode: BatchTitleMode;
  startMode: BatchTitleStartMode;
  offsetSec: number;
  startTime: number | null;
  durationSec: number;
  x: number;
  y: number;
  scale: number;
  maxWidthPercent: number;
  animationPreset: TitleAnimationPresetId;
  sourceTag: BatchResolvedSourceTag;
}

export interface BatchOverlayResolvedLayerMeta {
  id: string;
  label: string;
  choiceId: string;
  isTemplate: boolean;
  categoryTag?: string;
  startTime: number;
  endTime: number;
  duration: number;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  blendMode: OverlayBlendMode;
}

export interface BatchOverlayResolvedMeta {
  enabled: boolean;
  summaryLabel: string;
  pickMode: BatchOverlayMode;
  sourceScope: BatchSlotSourceScope;
  itemCount: number;
  driveFolderName?: string;
  sourceTag: BatchResolvedSourceTag;
  items: BatchOverlayResolvedLayerMeta[];
}

export interface BatchPlanItem {
  index: number;
  itemId: string;
  outputName: string;
  seedVariant: number;
  profile: ParsedBatchProfile;
  introOption: BatchIntroOutroOption | null;
  outroOption: BatchIntroOutroOption | null;
  introHasOverride: boolean;
  outroHasOverride: boolean;
  musicOption: BatchMusicOption | null;
  musicTimelineMode: BatchMusicTimelineMode;
  musicVolumeResolved: number;
  musicHasOverride: boolean;
  introDuration: number;
  bodyDuration: number;
  outroDuration: number;
  totalDuration: number;
  musicTimelineStart: number;
  musicTimelineEnd: number;
  titleEnabledResolved: boolean;
  titleTemplateId: string;
  titleTemplateName: string;
  titleLine1: string;
  titleLine2: string;
  titleStartMode: BatchTitleStartMode;
  titleOffsetSec: number;
  titleStartTime: number | null;
  titleDuration: number;
  titleX: number;
  titleY: number;
  titleScale?: number;
  titleHasOverride: boolean;
  overlayEnabledResolved: boolean;
  overlayOption: BatchOverlayOption | null;
  overlayTimingMode: BatchOverlayTimingMode;
  overlayOffsetSec: number;
  overlayEndMode: BatchOverlayEndMode;
  overlayStartTime: number | null;
  overlayEndTime: number | null;
  overlayDuration: number;
  overlayX: number;
  overlayY: number;
  overlayScale: number;
  overlayOpacity: number;
  overlayBlendMode: OverlayBlendMode;
  overlayRotation: number;
  overlayHasOverride: boolean;
  lutEnabledResolved: boolean;
  lutOption: BatchLutOption | null;
  lutIntensity: number;
  lutApplyScope: BatchLutApplyScope;
  lutStartTime: number;
  lutEndTime: number;
  lutHasOverride: boolean;
  resolvedTransitions?: ResolvedCutTransition[];
  endingTransitionResolved?: EndingTransitionId;
  endingDurationResolved?: number;
  transitionWarnings?: string[];
  /** Multi-Variant & Profile Snapshot extensions */
  masterProfileId?: string;
  variantId?: string;
  variantName?: string;
  aspectRatio?: AspectRatio;
  exportResolution?: ExportResolutionPreset;
  fpsOverride?: number;
  snapshotId?: string;
  resolvedMovItems?: ResolvedMovOverlayInstance[];
  colorDuotone?: DuotoneConfig;
  configOverride?: BatchRhythmConfig;
  metaHasOverride?: boolean;
  muteOriginalAudioResolved?: boolean;
  /** Profile-resolved quick-view metadata */
  introResolvedMeta?: BatchIntroResolvedMeta;
  outroResolvedMeta?: BatchOutroResolvedMeta;
  titleResolvedMeta?: BatchTitleResolvedMeta;
  overlayResolvedMeta?: BatchOverlayResolvedMeta;
}

export type BatchItemRenderState =
  | 'pending'
  | 'rendering'
  | 'done'
  | 'error'
  | 'cancelled';

export interface BatchRenderedOutput {
  itemId: string;
  index: number;
  filename: string;
  opfsFileName: string;
  sizeBytes: number;
  crc32: number;
  durationSec: number;
  profileName: string;
  autoDownloaded: boolean;
}

export interface BatchRenderRowStatus {
  itemId: string;
  state: BatchItemRenderState;
  progressPercent: number;
  stageLabel: string;
  errorMessage?: string;
  output?: BatchRenderedOutput;
}

export interface CompiledBatchProjectResult {
  project: ProjectState;
  musicSummary: string;
  titleSummary: string;
  warnings: string[];
}

export function createDefaultBatchRhythmConfig(
  aspectRatio: AspectRatio,
  selectedSourceIds: string[],
  firstProfileId: string,
  firstTitleTemplateId: string
): BatchRhythmConfig {
  return {
    videoCount: 5,
    aspectRatio,
    exportResolution: '1080p',
    profileMode: 'auto',
    selectedProfileIds: firstProfileId ? [firstProfileId] : [],
    prefer25to45Profiles: true,
    customRhythmProfiles: [],
    selectedSourceIds,
    muteOriginalAudio: true,
    smartOrder: true,

    introMode: 'auto_no_repeat',
    introChoiceId: 'shared_default',
    introSourceScope: 'library',
    introOverridesByIndex: {},
    outroMode: 'auto_no_repeat',
    outroChoiceId: 'shared_default',
    outroSourceScope: 'library',
    outroOverridesByIndex: {},

    musicMode: 'auto_no_repeat',
    musicChoiceId: '',
    musicSourceScope: 'library',
    musicTimelineMode: 'full_video',
    musicCustomStartAnchor: 'from_0',
    musicStartSec: 0,
    musicEndMode: 'to_end',
    musicEndSec: 35,
    musicFadeInSec: 0.35,
    musicFadeOutSec: 0.6,
    musicVolume: 0.85,
    autoSmartTrimMusic: true,
    musicOverridesByIndex: {},

    titleEnabled: true,
    titleMode: 'single',
    titleTemplateId: firstTitleTemplateId,
    titleRandomTemplateIds: [],
    titleLine1: 'SẢN PHẨM THIỆN LINH PLYWOOD',
    titleLine2: 'Chất lượng ổn định · Giao hàng toàn quốc',
    titleContentBank: [
      {
        id: 'tc_1',
        line1: 'SẢN PHẨM THIỆN LINH PLYWOOD',
        line2: 'Chất lượng ổn định · Giao hàng toàn quốc',
      },
      {
        id: 'tc_2',
        line1: 'VÁN ÉP PHỦ PHIM CHUẨN CÔNG TRÌNH',
        line2: 'Độ bền cao · Tái sử dụng nhiều lần',
      },
      {
        id: 'tc_3',
        line1: 'XƯỞNG SẢN XUẤT TRỰC TIẾP',
        line2: 'Kiểm định từng tấm · Giá gốc tận kho',
      },
    ],
    titleOverridesByIndex: {},
    titleStartMode: 'after_intro',
    titleOffsetSec: 1.5,
    titleDurationSec: 4.5,
    titleX: 34,
    titleY: 82,
    titleScale: 100,
    titleMaxWidthPercent: 72,
    titleAnimationPreset: 'slide_up',

    overlayEnabled: false,
    overlayMode: 'single',
    overlaySourceScope: 'library',
    overlayChoiceId: '',
    overlayRandomChoiceIds: [],
    overlayTimingMode: 'body_only',
    overlayOffsetSec: 0,
    overlayEndMode: 'to_end',
    overlayDurationSec: 5,
    overlayX: 50,
    overlayY: 50,
    overlayScale: 100,
    overlayOpacity: 0.85,
    overlayBlendMode: 'source-over',
    overlayRotation: 0,
    overlayFadeIn: 0.25,
    overlayFadeOut: 0.25,
    overlayOverridesByIndex: {},

    lutEnabled: false,
    lutMode: 'single',
    lutSourceScope: 'library',
    lutChoiceId: 'lut_preset_cinematic',
    lutRandomChoiceIds: [],
    lutIntensity: 0.75,
    lutApplyScope: 'body_only',
    lutStartSec: 0,
    lutEndMode: 'to_end',
    lutEndSec: 35,
    lutAdjustments: {
      exposure: 0,
      contrast: 0,
      saturation: 0,
      temperature: 0,
    },
    lutOverridesByIndex: {},

    autoDownloadEach: false,
    batchNamePrefix: 'ThienLinh_Rhythm',
  };
}

export function isBatchStandardProfile(prof: RhythmProfileItem): boolean {
  const parsed = parseRhythmDurationSequence(prof.pattern, prof.totalDuration);
  if (!parsed.valid || parsed.effectiveDurations.length === 0) return false;
  const minCut = Math.min(...parsed.effectiveDurations);
  const maxCut = Math.max(...parsed.effectiveDurations);
  return (
    parsed.effectiveTotal >= 24.5 &&
    parsed.effectiveTotal <= 45.5 &&
    minCut >= 0.28 &&
    maxCut <= 5.2
  );
}

export function mergeRhythmProfiles(
  baseProfiles: RhythmProfileItem[],
  customProfiles?: RhythmProfileItem[]
): RhythmProfileItem[] {
  if (!customProfiles || customProfiles.length === 0) {
    return baseProfiles;
  }
  const overrideMap = new Map<string, RhythmProfileItem>();
  for (const cp of customProfiles) {
    if (cp && cp.id) overrideMap.set(cp.id, cp);
  }
  const merged: RhythmProfileItem[] = [];
  const seenIds = new Set<string>();
  for (const bp of baseProfiles) {
    const ov = overrideMap.get(bp.id);
    merged.push(ov ? ov : bp);
    seenIds.add(bp.id);
  }
  for (const cp of customProfiles) {
    if (cp && cp.id && !seenIds.has(cp.id)) {
      merged.push(cp);
      seenIds.add(cp.id);
    }
  }
  return merged;
}

export function resolveCandidateBatchProfiles(
  config: BatchRhythmConfig,
  allProfiles: RhythmProfileItem[]
): ParsedBatchProfile[] {
  const parseList = (list: RhythmProfileItem[]): ParsedBatchProfile[] =>
    list
      .map((profile) => {
        const parsed = parseRhythmDurationSequence(
          profile.pattern,
          profile.totalDuration
        );
        if (!parsed.valid || parsed.effectiveDurations.length === 0) return null;
        return {
          profile,
          parsed,
          sceneCount: parsed.effectiveDurations.length,
          totalDuration: roundTime(parsed.effectiveTotal),
          minCut: roundTime(Math.min(...parsed.effectiveDurations)),
          maxCut: roundTime(Math.max(...parsed.effectiveDurations)),
        };
      })
      .filter((x): x is ParsedBatchProfile => Boolean(x));

  const validAll = parseList(allProfiles);
  if (validAll.length === 0) return [];

  if (config.profileMode === 'manual') {
    const selectedSet = new Set(config.selectedProfileIds);
    const matched = validAll.filter((p) => selectedSet.has(p.profile.id));
    return matched;
  }

  if (config.prefer25to45Profiles) {
    const standard = validAll.filter((p) => isBatchStandardProfile(p.profile));
    if (standard.length > 0) return standard;
  }
  return validAll;
}

export function buildIntroOutroPoolOptions(
  kind: 'intro' | 'outro',
  brandAssets: BrandAssetItem[],
  presets: IntroOutroPreset[],
  sharedConfig: SharedIntroOutroConfig,
  probedDurations: Record<string, number>,
  sourceScope: BatchSlotSourceScope = 'library',
  driveMediaAssets: MediaAsset[] = []
): BatchIntroOutroOption[] {
  const opts: BatchIntroOutroOption[] = [];

  if (sourceScope === 'drive_folder') {
    for (const asset of driveMediaAssets) {
      if (asset.type !== 'video' && asset.type !== 'image') continue;
      const rawDur =
        probedDurations[asset.id] ??
        (asset.duration && asset.duration > 0.2
          ? asset.duration
          : asset.type === 'image'
          ? kind === 'intro'
            ? sharedConfig.introDuration
            : sharedConfig.outroDuration
          : 4);
      opts.push({
        choiceId: `drive:${asset.id}`,
        kind,
        sourceType: 'drive_media',
        label: `${asset.name} (Drive)`,
        duration: roundTime(Math.max(0.5, Math.min(30, rawDur))),
        mediaAsset: {
          ...asset,
          duration: roundTime(Math.max(0.5, Math.min(30, rawDur))),
        },
      });
    }
    return opts;
  }

  const targetCat = kind === 'intro' ? 'intro_video' : 'outro_video';
  const targetFolder = kind === 'intro' ? 'folder_intro' : 'folder_outro';

  for (const item of brandAssets) {
    if (item.mediaType !== 'video' && item.mediaType !== 'image') continue;
    if (item.category !== targetCat && item.folderId !== targetFolder) continue;
    const rawDur =
      probedDurations[item.id] ??
      (item.duration && item.duration > 0.2
        ? item.duration
        : item.mediaType === 'image'
        ? kind === 'intro'
          ? sharedConfig.introDuration
          : sharedConfig.outroDuration
        : 4);
    opts.push({
      choiceId: `asset:${item.id}`,
      kind,
      sourceType: 'brand_asset',
      label: item.name,
      duration: roundTime(Math.max(0.5, Math.min(30, rawDur))),
      brandAsset: item,
    });
  }

  for (const preset of presets) {
    if (preset.kind !== kind) continue;
    opts.push({
      choiceId: `preset:${preset.id}`,
      kind,
      sourceType: 'preset',
      label: `${preset.name} (Preset)`,
      duration: roundTime(Math.max(0.5, Math.min(30, preset.duration || 4))),
      preset,
    });
  }

  opts.push({
    choiceId: 'shared_default',
    kind,
    sourceType: 'shared_default',
    label:
      kind === 'intro'
        ? `Intro thương hiệu mặc định (${sharedConfig.introDuration}s)`
        : `Outro liên hệ mặc định (${sharedConfig.outroDuration}s)`,
    duration: roundTime(
      kind === 'intro'
        ? sharedConfig.introDuration || 3.5
        : sharedConfig.outroDuration || 4.5
    ),
  });

  return opts;
}

export function buildBatchMusicPoolOptions(
  projectMedia: MediaAsset[],
  brandAssets: BrandAssetItem[],
  probedDurations: Record<string, number>,
  sourceScope: BatchSlotSourceScope = 'library',
  driveMusicAssets: MediaAsset[] = []
): BatchMusicOption[] {
  const out: BatchMusicOption[] = [];

  if (sourceScope === 'drive_folder') {
    for (const asset of driveMusicAssets) {
      if (asset.type !== 'audio') continue;
      const dur = probedDurations[asset.id] ?? asset.duration;
      out.push({
        choiceId: `drive:${asset.id}`,
        sourceType: 'drive_media',
        label: `${asset.name} (Drive)`,
        mediaAsset: {
          ...asset,
          duration: Math.max(1, dur || 30),
        },
      });
    }
    return out;
  }

  const seenNamesAndDur = new Set<string>();

  for (const item of brandAssets) {
    if (item.mediaType !== 'audio') continue;
    if (item.category === 'sound_sfx' || item.folderId === 'folder_sound') continue;
    const converted = brandAssetToMediaAsset(item);
    const dur = probedDurations[item.id] ?? item.duration ?? converted.duration;
    const fixedAsset: MediaAsset = {
      ...converted,
      duration: Math.max(1, dur || 30),
    };
    seenNamesAndDur.add(`${fixedAsset.name}__${Math.round(fixedAsset.duration)}`);
    out.push({
      choiceId: `brand:${item.id}`,
      sourceType: 'brand_asset',
      label: `${item.name} (Kho Brand)`,
      mediaAsset: fixedAsset,
    });
  }

  for (const asset of projectMedia) {
    if (asset.type !== 'audio') continue;
    const key = `${asset.name}__${Math.round(asset.duration)}`;
    if (seenNamesAndDur.has(key)) continue;
    seenNamesAndDur.add(key);
    out.push({
      choiceId: `media:${asset.id}`,
      sourceType: 'project_media',
      label: asset.name,
      mediaAsset: asset,
    });
  }

  return out;
}

export function buildBatchOverlayPoolOptions(
  projectMedia: MediaAsset[],
  brandAssets: BrandAssetItem[],
  probedDurations: Record<string, number>,
  sourceScope: BatchSlotSourceScope = 'library',
  driveOverlayAssets: MediaAsset[] = []
): BatchOverlayOption[] {
  const out: BatchOverlayOption[] = [];

  if (sourceScope === 'drive_folder') {
    for (const asset of driveOverlayAssets) {
      if (asset.type !== 'video' && asset.type !== 'image') continue;
      const dur = probedDurations[asset.id] ?? asset.duration ?? 5;
      out.push({
        choiceId: `drive_ov:${asset.id}`,
        sourceType: 'drive_media',
        label: `${asset.name} (Drive)`,
        duration: roundTime(Math.max(0.5, dur)),
        isVideo: asset.type === 'video',
        mediaAsset: {
          ...asset,
          duration: roundTime(Math.max(0.5, dur)),
        },
      });
    }
    return out;
  }

  const seenKeys = new Set<string>();
  for (const item of brandAssets) {
    if (item.mediaType !== 'video' && item.mediaType !== 'image') continue;
    if (
      item.category === 'intro_video' ||
      item.category === 'outro_video' ||
      item.folderId === 'folder_intro' ||
      item.folderId === 'folder_outro'
    ) {
      continue;
    }
    const isTaggedOverlay =
      item.category === 'overlay_frame' ||
      item.tags?.includes('overlay') ||
      item.tags?.includes('mov_overlay') ||
      item.folderId === 'folder_overlay' ||
      item.name.toLowerCase().endsWith('.mov');
    if (!isTaggedOverlay && item.mediaType !== 'video') continue;

    const converted = brandAssetToMediaAsset(item);
    const dur = probedDurations[item.id] ?? item.duration ?? converted.duration ?? 5;
    const fixedAsset: MediaAsset = {
      ...converted,
      duration: roundTime(Math.max(0.5, dur)),
    };
    seenKeys.add(`${fixedAsset.name}__${fixedAsset.size}`);
    out.push({
      choiceId: `brand_ov:${item.id}`,
      sourceType: 'brand_asset',
      label: `${item.name} (Kho Brand)`,
      duration: fixedAsset.duration,
      isVideo: fixedAsset.type === 'video',
      mediaAsset: fixedAsset,
    });
  }

  for (const asset of projectMedia) {
    if (asset.type !== 'video' && asset.type !== 'image') continue;
    const key = `${asset.name}__${asset.size}`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    out.push({
      choiceId: `media_ov:${asset.id}`,
      sourceType: 'project_media',
      label: asset.name,
      duration: roundTime(Math.max(0.5, asset.duration || 5)),
      isVideo: asset.type === 'video',
      mediaAsset: asset,
    });
  }

  // Sort .mov / tagged overlays first
  return out.sort((a, b) => {
    const aMov = a.label.toLowerCase().includes('.mov') ? 0 : 1;
    const bMov = b.label.toLowerCase().includes('.mov') ? 0 : 1;
    if (aMov !== bMov) return aMov - bMov;
    return 0;
  });
}

export function buildBatchLutPoolOptions(
  customDbLuts: CubeLutAsset[],
  localUploadedLuts: CubeLutAsset[],
  sourceScope: BatchSlotSourceScope = 'library',
  driveLuts: CubeLutAsset[] = []
): BatchLutOption[] {
  const out: BatchLutOption[] = [];

  if (sourceScope === 'drive_folder') {
    for (const lut of driveLuts) {
      out.push({
        choiceId: lut.id,
        sourceType: 'drive_lut',
        label: `${lut.title || lut.name} (Drive)`,
        description: `${lut.size}×${lut.size}×${lut.size} .cube từ Google Drive`,
        lut,
      });
    }
    return out;
  }

  const seenIds = new Set<string>();
  const customCombined = [...localUploadedLuts, ...customDbLuts];
  for (const lut of customCombined) {
    if (seenIds.has(lut.id)) continue;
    seenIds.add(lut.id);
    out.push({
      choiceId: lut.id,
      sourceType: 'custom_db',
      label: `${lut.title || lut.name} (.cube)`,
      description: `3D LUT ${lut.size}×${lut.size}×${lut.size}`,
      lut,
    });
  }

  for (const b of getBuiltInLutAssets()) {
    if (b.id === 'lut_preset_original') continue;
    if (seenIds.has(b.id)) continue;
    seenIds.add(b.id);
    out.push({
      choiceId: b.id,
      sourceType: 'builtin',
      label: b.title || b.name,
      description: `Preset có sẵn (${b.size}×${b.size}×${b.size})`,
      lut: b,
    });
  }

  return out;
}

/**
 * Evaluates whether uploaded source videos can flexibly create `videoCount`
 * distinct videos under the selected Rhythm Profiles without excessive cloning.
 */
export function evaluateBatchRhythmFeasibility(
  config: BatchRhythmConfig,
  candidateProfiles: ParsedBatchProfile[],
  sourceVideos: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>
): BatchFeasibilityReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const invalidVideos: Array<{ assetId: string; name: string; reason: string }> = [];

  const videoMap = new Map(sourceVideos.map((v) => [v.id, v]));
  const usable: Array<{ id: string; usable: number; maxSingle: number }> = [];
  const seen = new Set<string>();

  for (const id of config.selectedSourceIds) {
    if (seen.has(id)) continue;
    seen.add(id);
    const asset = videoMap.get(id);
    if (!asset) continue;
    const va = videoAnalyses[id];
    if (va && !va.canDecode) {
      invalidVideos.push({
        assetId: id,
        name: asset.name,
        reason: va.decodeError || 'Video không giải mã được.',
      });
      continue;
    }
    const totalUsable = va
      ? getTotalUsableVideoDuration(va)
      : Math.max(0, Number(asset.duration) || 0);
    const maxSingle = va
      ? getMaxUsableVideoDuration(va)
      : Math.max(0, Number(asset.duration) || 0);
    if (totalUsable >= 0.3) {
      usable.push({ id, usable: totalUsable, maxSingle });
    }
  }

  const totalPoolDuration = Number(
    usable.reduce((s, v) => s + v.usable, 0).toFixed(2)
  );
  const maxSingleInterval = Number(
    usable.reduce((mx, v) => Math.max(mx, v.maxSingle), 0).toFixed(2)
  );

  const rawCount = Math.round(config.videoCount ?? 0);
  const clampedCount = Math.max(1, Math.min(30, rawCount || 1));
  if (rawCount === 0) {
    errors.push('Danh sách Batch đang trống. Hãy chọn ít nhất 1 video.');
  } else if (rawCount < 1 || rawCount > 30) {
    errors.push('Số lượng video cần tạo phải nằm trong khoảng 1 đến 30.');
  }

  if (candidateProfiles.length === 0) {
    errors.push(
      config.profileMode === 'manual'
        ? 'Hãy chọn ít nhất 1 Profile nhịp dựng để áp dụng.'
        : 'Không có Profile nhịp hợp lệ trong hệ thống.'
    );
  }

  if (usable.length === 0) {
    errors.push('Hãy tải lên và chọn ít nhất 1 video nguồn hợp lệ.');
  }

  if (invalidVideos.length > 0) {
    warnings.push(
      `Có ${invalidVideos.length} video bị lỗi giải mã và sẽ tự động bỏ qua.`
    );
  }

  const minProfileDuration =
    candidateProfiles.length > 0
      ? Math.min(...candidateProfiles.map((p) => p.totalDuration))
      : 25;
  const maxProfileDuration =
    candidateProfiles.length > 0
      ? Math.max(...candidateProfiles.map((p) => p.totalDuration))
      : 45;

  // Flexible diversity requirement:
  // - For 1 video: allow down to 35% of shortest profile (at least 6s) with warning if < profile duration.
  // - For N videos (N >= 2): require enough pool duration so distinct shuffle/trim variants remain genuinely varied.
  const requiredForCount = (count: number): number => {
    if (count <= 1) return Math.max(6, Number((minProfileDuration * 0.35).toFixed(1)));
    return Number((minProfileDuration * (0.55 + (count - 1) * 0.06)).toFixed(1));
  };

  const requiredPoolDuration = requiredForCount(clampedCount);
  const missingPoolDuration = Number(
    Math.max(0, requiredPoolDuration - totalPoolDuration).toFixed(1)
  );

  let maxCreatableVideos = 0;
  if (usable.length > 0 && candidateProfiles.length > 0) {
    for (let n = 1; n <= 30; n++) {
      if (totalPoolDuration + 0.05 >= requiredForCount(n)) {
        maxCreatableVideos = n;
      } else {
        break;
      }
    }
  }

  if (usable.length > 0 && candidateProfiles.length > 0) {
    if (missingPoolDuration > 0.05) {
      if (maxCreatableVideos >= 1) {
        errors.push(
          `Thiếu video nguồn để tạo ${clampedCount} video khác nhau: nguồn sạch hiện có ${totalPoolDuration.toFixed(
            1
          )}s, cần tối thiểu ~${requiredPoolDuration.toFixed(
            1
          )}s (thiếu ~${missingPoolDuration.toFixed(
            1
          )}s). Hãy giảm số video cần tạo xuống ≤ ${maxCreatableVideos} hoặc tải thêm video nguồn.`
        );
      } else {
        errors.push(
          `Nguồn video quá ngắn (${totalPoolDuration.toFixed(
            1
          )}s) so với độ dài Profile (${minProfileDuration.toFixed(
            1
          )}s). Vui lòng tải thêm video nguồn (tối thiểu ~${requiredForCount(1).toFixed(
            1
          )}s).`
        );
      }
    } else if (totalPoolDuration < minProfileDuration) {
      warnings.push(
        `Tổng thời lượng nguồn (${totalPoolDuration.toFixed(
          1
        )}s) ngắn hơn 1 video mẫu (${minProfileDuration.toFixed(
          1
        )}s): hệ thống sẽ cắt đảo cảnh linh hoạt để tạo đủ độ dài.`
      );
    } else if (
      usable.length === 1 &&
      clampedCount > 3 &&
      totalPoolDuration < minProfileDuration * 1.4
    ) {
      warnings.push(
        'Bạn chỉ đang dùng 1 video nguồn cho nhiều video đầu ra — nên tải thêm vài góc quay để các video đa dạng hơn.'
      );
    }
  }

  return {
    feasible: errors.length === 0,
    usableVideoCount: usable.length,
    totalPoolDuration,
    maxSingleInterval,
    candidateProfileCount: candidateProfiles.length,
    minProfileDuration,
    maxProfileDuration,
    requiredPoolDuration,
    missingPoolDuration,
    maxCreatableVideos,
    invalidVideos,
    errors,
    warnings,
  };
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = (seed + 1) * 2654435761;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const j = s % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function buildNonRepeatingSequence<T>(
  pool: T[],
  count: number,
  seed: number,
  keyOf: (item: T) => string
): T[] {
  if (pool.length === 0 || count <= 0) return [];
  const out: T[] = [];
  let round = 0;
  while (out.length < count) {
    const shuffled = deterministicShuffle(pool, seed + round * 97);
    if (
      out.length > 0 &&
      shuffled.length > 1 &&
      keyOf(shuffled[0]) === keyOf(out[out.length - 1])
    ) {
      const swap = shuffled[0];
      shuffled[0] = shuffled[shuffled.length - 1];
      shuffled[shuffled.length - 1] = swap;
    }
    for (const item of shuffled) {
      if (out.length >= count) break;
      out.push(item);
    }
    round++;
  }
  return out;
}

export function resolveTimelineMusicSpanValues(options: {
  enabled: boolean;
  timelineMode: BatchMusicTimelineMode;
  customStartAnchor: BatchMusicStartAnchor;
  startSec: number;
  endMode: BatchMusicEndMode;
  endSec: number;
  introDur: number;
  bodyDur: number;
  totalDur: number;
}): { start: number; end: number } {
  const {
    enabled,
    timelineMode,
    customStartAnchor,
    startSec,
    endMode,
    endSec,
    introDur,
    bodyDur,
    totalDur,
  } = options;
  if (!enabled) {
    return { start: 0, end: 0 };
  }
  if (timelineMode === 'body_only') {
    const s = roundTime(introDur);
    const e = roundTime(Math.max(s + 0.5, introDur + bodyDur));
    return { start: s, end: Math.min(totalDur, e) };
  }
  if (timelineMode === 'custom') {
    const rawStart =
      customStartAnchor === 'after_intro'
        ? introDur + Math.max(0, startSec || 0)
        : Math.max(0, startSec || 0);
    const safeStart = roundTime(
      Math.max(0, Math.min(Math.max(0, totalDur - 0.5), rawStart))
    );
    let rawEnd = totalDur;
    if (endMode === 'before_outro') {
      rawEnd = Math.max(safeStart + 0.5, introDur + bodyDur);
    } else if (endMode === 'custom_end') {
      rawEnd = Math.max(safeStart + 0.5, endSec || totalDur);
    }
    const safeEnd = roundTime(Math.min(totalDur, rawEnd));
    return { start: safeStart, end: safeEnd };
  }
  return { start: 0, end: roundTime(totalDur) };
}

export function resolveTimelineMusicSpan(
  config: BatchRhythmConfig,
  introDur: number,
  bodyDur: number,
  totalDur: number
): { start: number; end: number } {
  return resolveTimelineMusicSpanValues({
    enabled: config.musicMode !== 'none',
    timelineMode: config.musicTimelineMode,
    customStartAnchor: config.musicCustomStartAnchor || 'from_0',
    startSec: config.musicStartSec,
    endMode: config.musicEndMode,
    endSec: config.musicEndSec,
    introDur,
    bodyDur,
    totalDur,
  });
}

export function resolveTimelineOverlaySpanValues(options: {
  enabled: boolean;
  timingMode: BatchOverlayTimingMode;
  offsetSec: number;
  endMode: BatchOverlayEndMode;
  durationSec: number;
  introDur: number;
  bodyDur: number;
  totalDur: number;
}): { startTime: number | null; endTime: number | null; duration: number } {
  const {
    enabled,
    timingMode,
    offsetSec,
    endMode,
    durationSec,
    introDur,
    bodyDur,
    totalDur,
  } = options;
  if (!enabled) {
    return { startTime: null, endTime: null, duration: 0 };
  }
  if (timingMode === 'whole_video') {
    return { startTime: 0, endTime: roundTime(totalDur), duration: roundTime(totalDur) };
  }
  if (timingMode === 'body_only') {
    const s = roundTime(introDur);
    const e = roundTime(Math.max(s + 0.3, introDur + bodyDur));
    const safeEnd = Math.min(totalDur, e);
    return { startTime: s, endTime: safeEnd, duration: roundTime(safeEnd - s) };
  }
  const baseStart =
    timingMode === 'after_intro'
      ? introDur + Math.max(0, offsetSec || 0)
      : Math.max(0, offsetSec || 0);
  const safeStart = roundTime(
    Math.min(Math.max(0, totalDur - 0.5), baseStart)
  );
  let targetEnd = totalDur;
  if (endMode === 'before_outro') {
    targetEnd = Math.max(safeStart + 0.4, introDur + bodyDur);
  } else if (endMode === 'duration') {
    targetEnd = safeStart + Math.max(0.4, durationSec || 5);
  }
  const safeEnd = roundTime(Math.min(totalDur, Math.max(safeStart + 0.4, targetEnd)));
  return {
    startTime: safeStart,
    endTime: safeEnd,
    duration: roundTime(safeEnd - safeStart),
  };
}

export function resolveTimelineLutSpanValues(options: {
  applyScope: BatchLutApplyScope;
  startSec: number;
  endMode: BatchMusicEndMode;
  endSec: number;
  introDur: number;
  bodyDur: number;
  totalDur: number;
}): { startTime: number; endTime: number } {
  const { applyScope, startSec, endMode, endSec, introDur, bodyDur, totalDur } = options;
  if (applyScope === 'all_video') {
    return { startTime: 0, endTime: roundTime(totalDur) };
  }
  if (applyScope === 'body_only') {
    const s = roundTime(introDur);
    const e = roundTime(Math.min(totalDur, Math.max(s + 0.4, introDur + bodyDur)));
    return { startTime: s, endTime: e };
  }
  const safeStart = roundTime(
    Math.max(0, Math.min(Math.max(0, totalDur - 0.5), startSec || 0))
  );
  let rawEnd = totalDur;
  if (endMode === 'before_outro') {
    rawEnd = Math.max(safeStart + 0.4, introDur + bodyDur);
  } else if (endMode === 'custom_end') {
    rawEnd = Math.max(safeStart + 0.4, endSec || totalDur);
  }
  return {
    startTime: safeStart,
    endTime: roundTime(Math.min(totalDur, rawEnd)),
  };
}

export function resolveTitleTimingValues(
  enabled: boolean,
  startMode: BatchTitleStartMode,
  offsetSec: number,
  durationSec: number,
  introDur: number,
  totalDur: number
): { startTime: number | null; duration: number } {
  if (!enabled) {
    return { startTime: null, duration: 0 };
  }
  const baseStart =
    startMode === 'after_intro'
      ? introDur + Math.max(0, offsetSec || 0)
      : Math.max(0, offsetSec || 0);
  const clampedStart = roundTime(Math.min(Math.max(0, totalDur - 0.6), baseStart));
  const clampedDur = roundTime(
    Math.max(0.5, Math.min(durationSec || 4.5, totalDur - clampedStart))
  );
  return { startTime: clampedStart, duration: clampedDur };
}

export function resolveTitleTiming(
  config: BatchRhythmConfig,
  introDur: number,
  totalDur: number
): { startTime: number | null; duration: number } {
  return resolveTitleTimingValues(
    config.titleEnabled,
    config.titleStartMode,
    config.titleOffsetSec,
    config.titleDurationSec,
    introDur,
    totalDur
  );
}

function buildTemplateIntroOption(
  choiceId: string,
  titleTemplates: TitleDesignTemplate[]
): BatchIntroOutroOption | null {
  if (choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX)) {
    const tplId = choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length);
    const tpl =
      titleTemplates.find((t) => t.id === tplId) ??
      createDefaultTitleTemplatesFromPresets().find((t) => t.id === tplId);
    if (!tpl) return null;
    return {
      choiceId,
      kind: 'intro',
      sourceType: 'template',
      label: `${tpl.name} (Kho Title mẫu)`,
      duration: roundTime(Math.max(0.5, Math.min(30, tpl.duration || 3.5))),
    };
  }
  if (choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
    const tplId = choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
    const uTpl = listAllUniversalTemplates(true).find((t) => t.metadata.id === tplId);
    if (!uTpl) return null;
    return {
      choiceId,
      kind: 'intro',
      sourceType: 'template',
      label: `${uTpl.metadata.name} (${
        uTpl.kind === 'motion_graphic' ? 'Motion Studio' : 'Motion Title'
      })`,
      duration: roundTime(Math.max(0.5, Math.min(30, uTpl.timing.totalDurationSec || 4))),
    };
  }
  return null;
}

function resolveBatchTitleRef(
  templateId: string | undefined,
  availableTemplates: TitleDesignTemplate[]
): { id: string; name: string } | null {
  if (!templateId) return null;
  if (templateId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)) {
    const rawId = templateId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length);
    const uTpl = listAllUniversalTemplates(true).find((t) => t.metadata.id === rawId);
    if (uTpl) {
      const kindLabel = uTpl.kind === 'motion_graphic' ? 'Motion Studio' : 'Motion Title';
      return {
        id: templateId,
        name: `${uTpl.metadata.name} (${kindLabel})`,
      };
    }
    return { id: templateId, name: 'Motion Template' };
  }
  const found = availableTemplates.find((t) => t.id === templateId);
  return found ? { id: found.id, name: found.name } : null;
}

export function buildBatchRhythmPlan(
  config: BatchRhythmConfig,
  candidateProfiles: ParsedBatchProfile[],
  introPool: BatchIntroOutroOption[],
  outroPool: BatchIntroOutroOption[],
  musicPool: BatchMusicOption[],
  planSeed: number,
  titleTemplates: TitleDesignTemplate[] = [],
  overlayPool: BatchOverlayOption[] = [],
  lutPool: BatchLutOption[] = [],
  allParsedProfiles?: ParsedBatchProfile[]
): BatchPlanItem[] {
  const count = Math.max(0, Math.min(30, Math.round(config.videoCount ?? 0)));
  if (count === 0 || candidateProfiles.length === 0) return [];
  const profileLookupPool =
    allParsedProfiles && allParsedProfiles.length > 0
      ? allParsedProfiles
      : candidateProfiles;

  const availableTemplates =
    titleTemplates.length > 0
      ? titleTemplates
      : createDefaultTitleTemplatesFromPresets();
  const defaultTemplateRef =
    resolveBatchTitleRef(config.titleTemplateId, availableTemplates) ??
    (availableTemplates[0]
      ? { id: availableTemplates[0].id, name: availableTemplates[0].name }
      : { id: '', name: 'Mẫu Title' });

  // Title rotation pools for 'random_cycle'
  const randomTemplateRefs =
    config.titleRandomTemplateIds.length > 0
      ? config.titleRandomTemplateIds
          .map((id) => resolveBatchTitleRef(id, availableTemplates))
          .filter((x): x is { id: string; name: string } => Boolean(x))
      : availableTemplates.map((t) => ({ id: t.id, name: t.name }));
  const effectiveTitleTemplates =
    randomTemplateRefs.length > 0
      ? randomTemplateRefs
      : availableTemplates.map((t) => ({ id: t.id, name: t.name }));

  const nonEmptyContentBank = (config.titleContentBank || []).filter(
    (c) => c.line1.trim().length > 0 || c.line2.trim().length > 0
  );
  const effectiveContentBank: BatchTitleContentItem[] =
    nonEmptyContentBank.length > 0
      ? nonEmptyContentBank
      : [
          {
            id: 'fallback_single',
            line1: config.titleLine1,
            line2: config.titleLine2,
          },
        ];

  const assignedTitleTemplates =
    config.titleMode === 'random_cycle'
      ? buildNonRepeatingSequence(
          effectiveTitleTemplates,
          count,
          planSeed + 89,
          (t) => t.id
        )
      : Array(count).fill(defaultTemplateRef);

  const assignedTitleContents =
    config.titleMode === 'random_cycle'
      ? buildNonRepeatingSequence(
          effectiveContentBank,
          count,
          planSeed + 103,
          (c) => c.id
        )
      : Array(count).fill({
          id: 'single',
          line1: config.titleLine1,
          line2: config.titleLine2,
        });

  // Profile assignment
  const assignedProfiles =
    config.profileMode === 'auto'
      ? buildNonRepeatingSequence(
          candidateProfiles,
          count,
          planSeed + 11,
          (p) => p.profile.id
        )
      : Array.from(
          { length: count },
          (_, idx) => candidateProfiles[idx % candidateProfiles.length]
        );

  // Intro assignment (prefer real brand assets/presets/drive in auto_no_repeat if any exist)
  const customIntros = introPool.filter((o) => o.sourceType !== 'shared_default');
  const effectiveAutoIntros = customIntros.length > 0 ? customIntros : introPool;
  const manualTemplateIntro =
    config.introMode === 'manual' && isTemplateOverlayChoiceId(config.introChoiceId)
      ? buildTemplateIntroOption(config.introChoiceId, availableTemplates)
      : null;
  const assignedIntros: Array<BatchIntroOutroOption | null> =
    config.introMode === 'none' || (introPool.length === 0 && !manualTemplateIntro)
      ? Array(count).fill(null)
      : config.introMode === 'manual'
      ? Array(count).fill(
          manualTemplateIntro ??
            introPool.find((o) => o.choiceId === config.introChoiceId) ??
            introPool[0] ??
            null
        )
      : buildNonRepeatingSequence(
          effectiveAutoIntros,
          count,
          planSeed + 29,
          (o) => o.choiceId
        );

  // Outro assignment
  const customOutros = outroPool.filter((o) => o.sourceType !== 'shared_default');
  const effectiveAutoOutros = customOutros.length > 0 ? customOutros : outroPool;
  const assignedOutros: Array<BatchIntroOutroOption | null> =
    config.outroMode === 'none' || outroPool.length === 0
      ? Array(count).fill(null)
      : config.outroMode === 'manual'
      ? Array(count).fill(
          outroPool.find((o) => o.choiceId === config.outroChoiceId) ?? outroPool[0]
        )
      : buildNonRepeatingSequence(
          effectiveAutoOutros,
          count,
          planSeed + 47,
          (o) => o.choiceId
        );

  // Music assignment
  const assignedMusic: Array<BatchMusicOption | null> =
    config.musicMode === 'none' || musicPool.length === 0
      ? Array(count).fill(null)
      : config.musicMode === 'manual'
      ? Array(count).fill(
          musicPool.find((m) => m.choiceId === config.musicChoiceId) ?? musicPool[0]
        )
      : buildNonRepeatingSequence(
          musicPool,
          count,
          planSeed + 71,
          (m) => m.choiceId
        );

  // Overlay (.MOV) assignment
  const randomOverlaySubset =
    (config.overlayRandomChoiceIds || []).length > 0
      ? overlayPool.filter((o) => config.overlayRandomChoiceIds.includes(o.choiceId))
      : overlayPool;
  const effectiveOverlayPool =
    randomOverlaySubset.length > 0 ? randomOverlaySubset : overlayPool;
  const defaultOverlay =
    overlayPool.find((o) => o.choiceId === config.overlayChoiceId) ?? overlayPool[0] ?? null;
  const assignedOverlays: Array<BatchOverlayOption | null> =
    overlayPool.length === 0
      ? Array(count).fill(null)
      : config.overlayMode === 'random_cycle'
      ? buildNonRepeatingSequence(
          effectiveOverlayPool,
          count,
          planSeed + 131,
          (o) => o.choiceId
        )
      : Array(count).fill(defaultOverlay);

  // LUT assignment
  const randomLutSubset =
    (config.lutRandomChoiceIds || []).length > 0
      ? lutPool.filter((l) => config.lutRandomChoiceIds.includes(l.choiceId))
      : lutPool;
  const effectiveLutPool = randomLutSubset.length > 0 ? randomLutSubset : lutPool;
  const defaultLut =
    lutPool.find((l) => l.choiceId === config.lutChoiceId) ?? lutPool[0] ?? null;
  const assignedLuts: Array<BatchLutOption | null> =
    lutPool.length === 0
      ? Array(count).fill(null)
      : config.lutMode === 'random_cycle'
      ? buildNonRepeatingSequence(
          effectiveLutPool,
          count,
          planSeed + 157,
          (l) => l.choiceId
        )
      : Array(count).fill(defaultLut);

  const prefix = (config.batchNamePrefix || 'ThienLinh_Batch')
    .trim()
    .replace(/[^\w\u00C0-\u1EF9-]+/g, '_');

  const resolveSourceTagForGroup = (
    _groupKey: 'intro' | 'outro' | 'title' | 'movOverlay',
    hasOverride: boolean,
    isEnabled: boolean
  ): BatchResolvedSourceTag => {
    if (hasOverride) return 'custom';
    if (!isEnabled) return 'none';
    return 'custom';
  };

  return Array.from({ length: count }, (_, i) => {
    const itemIndex = i + 1;
    const metaOv = config.videoMetaOverridesByIndex?.[itemIndex];
    const overrideProf = metaOv?.profileId
      ? profileLookupPool.find((p) => p.profile.id === metaOv.profileId)
      : undefined;
    const prof = overrideProf ?? assignedProfiles[i];
    const resolvedMuteOriginalAudio =
      metaOv?.muteOriginalAudio !== undefined
        ? metaOv.muteOriginalAudio
        : config.muteOriginalAudio;
    const metaHasOverride = Boolean(
      metaOv &&
        ((metaOv.outputName && metaOv.outputName.trim().length > 0) ||
          metaOv.profileId !== undefined ||
          metaOv.muteOriginalAudio !== undefined)
    );

    // Intro override resolution
    const introOv = config.introOverridesByIndex?.[itemIndex];
    const introHasOverride = Boolean(
      introOv && (introOv.enabled !== undefined || introOv.choiceId !== undefined)
    );
    let intro: BatchIntroOutroOption | null = assignedIntros[i];
    if (introOv?.enabled === false) {
      intro = null;
    } else if (introOv?.choiceId) {
      intro =
        (isTemplateOverlayChoiceId(introOv.choiceId)
          ? buildTemplateIntroOption(introOv.choiceId, availableTemplates)
          : undefined) ??
        introPool.find((o) => o.choiceId === introOv.choiceId) ??
        intro ??
        introPool[0] ??
        null;
    } else if (introOv?.enabled === true && !intro && (introPool.length > 0 || isTemplateOverlayChoiceId(config.introChoiceId))) {
      intro =
        (isTemplateOverlayChoiceId(config.introChoiceId)
          ? buildTemplateIntroOption(config.introChoiceId, availableTemplates)
          : undefined) ??
        introPool.find((o) => o.choiceId === config.introChoiceId) ??
        introPool[0] ??
        null;
    }

    // Outro override resolution
    const outroOv = config.outroOverridesByIndex?.[itemIndex];
    const outroHasOverride = Boolean(
      outroOv && (outroOv.enabled !== undefined || outroOv.choiceId !== undefined)
    );
    let outro: BatchIntroOutroOption | null = assignedOutros[i];
    if (outroOv?.enabled === false) {
      outro = null;
    } else if (outroOv?.choiceId) {
      outro = outroPool.find((o) => o.choiceId === outroOv.choiceId) ?? outro ?? outroPool[0] ?? null;
    } else if (outroOv?.enabled === true && !outro && outroPool.length > 0) {
      outro = outroPool.find((o) => o.choiceId === config.outroChoiceId) ?? outroPool[0];
    }

    const introEffectiveEnabled =
      introOv?.enabled !== undefined ? introOv.enabled : Boolean(intro);
    const introDrivePending = Boolean(
      introEffectiveEnabled && !intro && config.introSourceScope === 'drive_folder'
    );
    const introDuration =
      introEffectiveEnabled && intro ? roundTime(Math.max(0.5, intro.duration)) : 0;
    const bodyDuration = roundTime(prof.totalDuration);

    const outroEffectiveEnabled =
      outroOv?.enabled !== undefined ? outroOv.enabled : Boolean(outro);
    const outroDrivePending = Boolean(
      outroEffectiveEnabled && !outro && config.outroSourceScope === 'drive_folder'
    );
    const outroDuration =
      outroEffectiveEnabled && outro ? roundTime(Math.max(0.5, outro.duration)) : 0;
    const totalDuration = roundTime(introDuration + bodyDuration + outroDuration);

    // Music override resolution
    const musicOv = config.musicOverridesByIndex?.[itemIndex];
    const musicHasOverride = Boolean(
      musicOv &&
        (musicOv.enabled !== undefined ||
          musicOv.choiceId !== undefined ||
          musicOv.timelineMode !== undefined ||
          musicOv.customStartAnchor !== undefined ||
          musicOv.startSec !== undefined ||
          musicOv.endMode !== undefined ||
          musicOv.endSec !== undefined ||
          musicOv.volume !== undefined)
    );
    let music: BatchMusicOption | null = assignedMusic[i];
    const resolvedMusicEnabled =
      musicOv?.enabled !== undefined ? musicOv.enabled : config.musicMode !== 'none';
    if (!resolvedMusicEnabled) {
      music = null;
    } else if (musicOv?.choiceId) {
      music = musicPool.find((m) => m.choiceId === musicOv.choiceId) ?? music ?? musicPool[0] ?? null;
    } else if (musicOv?.enabled === true && !music && musicPool.length > 0) {
      music = musicPool.find((m) => m.choiceId === config.musicChoiceId) ?? musicPool[0];
    }
    const resolvedMusicTimelineMode = musicOv?.timelineMode ?? config.musicTimelineMode;
    const resolvedMusicVolume =
      musicOv?.volume !== undefined ? musicOv.volume : config.musicVolume;
    const musicSpan = resolveTimelineMusicSpanValues({
      enabled: Boolean(music),
      timelineMode: resolvedMusicTimelineMode,
      customStartAnchor:
        musicOv?.customStartAnchor ?? config.musicCustomStartAnchor ?? 'from_0',
      startSec: musicOv?.startSec ?? config.musicStartSec,
      endMode: musicOv?.endMode ?? config.musicEndMode,
      endSec: musicOv?.endSec ?? config.musicEndSec,
      introDur: introDuration,
      bodyDur: bodyDuration,
      totalDur: totalDuration,
    });

    // Title override resolution
    const ov = config.titleOverridesByIndex?.[itemIndex];
    const baseTpl = assignedTitleTemplates[i] ?? defaultTemplateRef;
    const baseContent = assignedTitleContents[i];

    const resolvedEnabled =
      ov?.enabled !== undefined ? ov.enabled : config.titleEnabled;
    const resolvedTpl =
      (ov?.templateId
        ? resolveBatchTitleRef(ov.templateId, availableTemplates)
        : null) ?? baseTpl;
    const resolvedLine1 =
      ov?.line1 !== undefined
        ? ov.line1
        : config.titleMode === 'random_cycle'
        ? baseContent?.line1 ?? config.titleLine1
        : config.titleLine1;
    const resolvedLine2 =
      ov?.line2 !== undefined
        ? ov.line2
        : config.titleMode === 'random_cycle'
        ? baseContent?.line2 ?? config.titleLine2
        : config.titleLine2;
    const resolvedStartMode = ov?.startMode ?? config.titleStartMode;
    const resolvedOffsetSec =
      ov?.offsetSec !== undefined ? ov.offsetSec : config.titleOffsetSec;
    const resolvedDurationSec =
      ov?.durationSec !== undefined ? ov.durationSec : config.titleDurationSec;
    const resolvedTitleX = ov?.x ?? config.titleX;
    const resolvedTitleY = ov?.y ?? config.titleY;
    const resolvedTitleScale = ov?.scale ?? config.titleScale ?? 100;
    const resolvedTitleMaxWidth = config.titleMaxWidthPercent ?? 72;
    const resolvedTitleAnim = config.titleAnimationPreset ?? 'slide_up';

    const titleTiming = resolveTitleTimingValues(
      resolvedEnabled,
      resolvedStartMode,
      resolvedOffsetSec,
      resolvedDurationSec,
      introDuration,
      totalDuration
    );

    const titleHasOverride = Boolean(
      ov &&
        (ov.enabled !== undefined ||
          ov.templateId !== undefined ||
          ov.line1 !== undefined ||
          ov.line2 !== undefined ||
          ov.startMode !== undefined ||
          ov.offsetSec !== undefined ||
          ov.durationSec !== undefined ||
          ov.x !== undefined ||
          ov.y !== undefined ||
          ov.scale !== undefined)
    );

    // Overlay (.MOV + Template) override resolution
    const ovOv = config.overlayOverridesByIndex?.[itemIndex];
    const overlayHasOverride = Boolean(
      ovOv &&
        (ovOv.enabled !== undefined ||
          ovOv.choiceId !== undefined ||
          ovOv.timingMode !== undefined ||
          ovOv.offsetSec !== undefined ||
          ovOv.endMode !== undefined ||
          ovOv.durationSec !== undefined ||
          ovOv.x !== undefined ||
          ovOv.y !== undefined ||
          ovOv.scale !== undefined ||
          ovOv.opacity !== undefined ||
          ovOv.blendMode !== undefined ||
          ovOv.rotation !== undefined)
    );
    const resolvedOverlayEnabled =
      ovOv?.enabled !== undefined ? ovOv.enabled : config.overlayEnabled;
    let overlayOpt: BatchOverlayOption | null = assignedOverlays[i];
    if (ovOv?.choiceId) {
      overlayOpt =
        overlayPool.find((o) => o.choiceId === ovOv.choiceId) ??
        overlayOpt ??
        overlayPool[0] ??
        null;
    }
    const activeOverlayOption = resolvedOverlayEnabled ? overlayOpt : null;
    const resolvedOverlayTimingMode = ovOv?.timingMode ?? config.overlayTimingMode;
    const resolvedOverlayOffsetSec = ovOv?.offsetSec ?? config.overlayOffsetSec;
    const resolvedOverlayEndMode = ovOv?.endMode ?? config.overlayEndMode;
    const resolvedOverlayDurationSec = ovOv?.durationSec ?? config.overlayDurationSec;
    const overlaySpan = resolveTimelineOverlaySpanValues({
      enabled: Boolean(resolvedOverlayEnabled),
      timingMode: resolvedOverlayTimingMode,
      offsetSec: resolvedOverlayOffsetSec,
      endMode: resolvedOverlayEndMode,
      durationSec: resolvedOverlayDurationSec,
      introDur: introDuration,
      bodyDur: bodyDuration,
      totalDur: totalDuration,
    });

    const effectiveTemplateChoiceId =
      ovOv?.choiceId && isTemplateOverlayChoiceId(ovOv.choiceId)
        ? ovOv.choiceId
        : !ovOv?.choiceId &&
            config.overlayMode === 'single' &&
            isTemplateOverlayChoiceId(config.overlayChoiceId)
          ? config.overlayChoiceId
          : '';
    const itemResolvedMovs: ResolvedMovOverlayInstance[] | undefined =
      ovOv?.enabled === false
        ? []
        : resolvedOverlayEnabled && effectiveTemplateChoiceId
        ? [
            {
              instanceId: `ov_tpl_${itemIndex}`,
              sourceItemId: `ov_tpl_src_${itemIndex}`,
              choiceId: effectiveTemplateChoiceId,
              label:
                resolveTemplateOverlayLabel(
                  effectiveTemplateChoiceId,
                  availableTemplates
                ) ?? 'Mẫu Title / Motion',
              startTime: overlaySpan.startTime ?? introDuration,
              endTime: roundTime(
                (overlaySpan.startTime ?? introDuration) +
                  Math.max(0.4, overlaySpan.duration || Math.max(2, bodyDuration))
              ),
              duration: Math.max(0.4, overlaySpan.duration || Math.max(2, bodyDuration)),
              x: ovOv?.x ?? config.overlayX,
              y: ovOv?.y ?? config.overlayY,
              scale: ovOv?.scale ?? config.overlayScale,
              displayFit: 'contain',
              opacity: ovOv?.opacity ?? config.overlayOpacity,
              blendMode: ovOv?.blendMode ?? config.overlayBlendMode,
              rotation: ovOv?.rotation ?? config.overlayRotation,
              layerOrder: 1,
              fadeInSec: config.overlayFadeIn ?? 0.25,
              fadeOutSec: config.overlayFadeOut ?? 0.25,
              endHandling: 'stop_before_outro',
              timingMode: 'absolute',
            },
          ]
        : ovOv?.enabled === true && (ovOv.choiceId || activeOverlayOption)
        ? [
            {
              instanceId: `ov_override_${itemIndex}`,
              sourceItemId: `ov_override_src_${itemIndex}`,
              choiceId: ovOv.choiceId || activeOverlayOption?.choiceId || '',
              label:
                resolveTemplateOverlayLabel(
                  ovOv.choiceId || activeOverlayOption?.choiceId || '',
                  availableTemplates
                ) ??
                activeOverlayOption?.label ??
                'Overlay',
              startTime: overlaySpan.startTime ?? introDuration,
              endTime: roundTime(
                (overlaySpan.startTime ?? introDuration) +
                  Math.max(0.4, overlaySpan.duration || Math.max(2, bodyDuration))
              ),
              duration: Math.max(0.4, overlaySpan.duration || Math.max(2, bodyDuration)),
              x: ovOv.x ?? config.overlayX,
              y: ovOv.y ?? config.overlayY,
              scale: ovOv.scale ?? config.overlayScale,
              displayFit: 'contain',
              opacity: ovOv.opacity ?? config.overlayOpacity,
              blendMode: ovOv.blendMode ?? config.overlayBlendMode,
              rotation: ovOv.rotation ?? config.overlayRotation,
              layerOrder: 1,
              fadeInSec: config.overlayFadeIn ?? 0.25,
              fadeOutSec: config.overlayFadeOut ?? 0.25,
              endHandling: 'stop_before_outro',
              timingMode: 'absolute',
            },
          ]
        : undefined;

    const overlayEnabledFinal =
      ovOv?.enabled === false
        ? false
        : Boolean(activeOverlayOption) ||
          Boolean(itemResolvedMovs && itemResolvedMovs.length > 0);

    // LUT override resolution
    const lutOv = config.lutOverridesByIndex?.[itemIndex];
    const lutHasOverride = Boolean(
      lutOv &&
        (lutOv.enabled !== undefined ||
          lutOv.choiceId !== undefined ||
          lutOv.intensity !== undefined ||
          lutOv.applyScope !== undefined ||
          lutOv.startSec !== undefined ||
          lutOv.endMode !== undefined ||
          lutOv.endSec !== undefined)
    );
    const resolvedLutEnabled =
      lutOv?.enabled !== undefined ? lutOv.enabled : config.lutEnabled;
    let lutOpt: BatchLutOption | null = assignedLuts[i];
    if (lutOv?.choiceId) {
      lutOpt =
        lutPool.find((l) => l.choiceId === lutOv.choiceId) ??
        lutOpt ??
        lutPool[0] ??
        null;
    }
    const activeLutOption = resolvedLutEnabled ? lutOpt : null;
    const resolvedLutIntensity =
      lutOv?.intensity !== undefined ? lutOv.intensity : config.lutIntensity;
    const resolvedLutApplyScope = lutOv?.applyScope ?? config.lutApplyScope;
    const lutSpan = resolveTimelineLutSpanValues({
      applyScope: resolvedLutApplyScope,
      startSec: lutOv?.startSec ?? config.lutStartSec,
      endMode: lutOv?.endMode ?? config.lutEndMode,
      endSec: lutOv?.endSec ?? config.lutEndSec,
      introDur: introDuration,
      bodyDur: bodyDuration,
      totalDur: totalDuration,
    });

    const resolvedOutputName =
      metaOv?.outputName && metaOv.outputName.trim().length > 0
        ? metaOv.outputName.trim()
        : `${prefix}_${String(itemIndex).padStart(2, '0')}`;

    const introDisplayLabel = !introEffectiveEnabled
      ? 'Không dùng Intro'
      : introDrivePending
      ? 'Google Drive (chưa có file)'
      : intro?.label || 'Intro mặc định';

    const introIsTitleTpl = Boolean(intro?.choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX));
    const introIsMotionTpl = Boolean(intro?.choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX));
    const introResolvedMeta: BatchIntroResolvedMeta = {
      enabled: introEffectiveEnabled,
      label: introDisplayLabel,
      sourceMode: introIsMotionTpl
        ? 'motion_title'
        : introIsTitleTpl
        ? 'title_template'
        : 'media',
      pickMode: config.introMode,
      sourceScope: config.introSourceScope,
      duration: introDuration,
      choiceId: intro?.choiceId || '',
      titleTemplateId: introIsTitleTpl
        ? intro!.choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length)
        : undefined,
      titleTemplateName: introIsTitleTpl ? intro?.label : undefined,
      motionTitleId: introIsMotionTpl
        ? intro!.choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length)
        : undefined,
      motionTitleName: introIsMotionTpl ? intro?.label : undefined,
      driveFolderName: config.introDriveFolderName,
      drivePending: introDrivePending,
      sourceTag: resolveSourceTagForGroup(
        'intro',
        introHasOverride,
        introEffectiveEnabled
      ),
    };

    const outroDisplayLabel = !outroEffectiveEnabled
      ? 'Không dùng Outro'
      : outroDrivePending
      ? 'Google Drive (chưa có file)'
      : outro?.label || 'Outro mặc định';

    const outroResolvedMeta: BatchOutroResolvedMeta = {
      enabled: outroEffectiveEnabled,
      label: outroDisplayLabel,
      pickMode: config.outroMode,
      sourceScope: config.outroSourceScope,
      duration: outroDuration,
      choiceId: outro?.choiceId || '',
      driveFolderName: config.outroDriveFolderName,
      drivePending: outroDrivePending,
      sourceTag: resolveSourceTagForGroup(
        'outro',
        outroHasOverride,
        outroEffectiveEnabled
      ),
    };

    const titleResolvedMeta: BatchTitleResolvedMeta = {
      enabled: resolvedEnabled,
      templateId: resolvedTpl?.id || config.titleTemplateId || '',
      templateName: resolvedTpl?.name || 'Mẫu đầu tiên trong kho',
      line1: resolvedLine1,
      line2: resolvedLine2,
      mode: config.titleMode,
      startMode: resolvedStartMode,
      offsetSec: resolvedOffsetSec,
      startTime: titleTiming.startTime,
      durationSec: titleTiming.duration,
      x: resolvedTitleX,
      y: resolvedTitleY,
      scale: resolvedTitleScale,
      maxWidthPercent: resolvedTitleMaxWidth,
      animationPreset: resolvedTitleAnim,
      sourceTag: resolveSourceTagForGroup(
        'title',
        titleHasOverride,
        resolvedEnabled
      ),
    };

    const resolvedOverlayLayers: BatchOverlayResolvedLayerMeta[] =
      !overlayEnabledFinal
        ? []
        : itemResolvedMovs && itemResolvedMovs.length > 0
        ? itemResolvedMovs.map((mov) => {
            const tplLabel = resolveTemplateOverlayLabel(
              mov.choiceId,
              availableTemplates
            );
            const mediaLabel = overlayPool.find(
              (o) => o.choiceId === mov.choiceId
            )?.label;
            return {
              id: mov.instanceId,
              label: tplLabel || mediaLabel || mov.label || 'Overlay',
              choiceId: mov.choiceId,
              isTemplate: isTemplateOverlayChoiceId(mov.choiceId),
              startTime: mov.startTime,
              endTime: mov.endTime,
              duration: mov.duration,
              x: mov.x,
              y: mov.y,
              scale: mov.scale,
              opacity: mov.opacity,
              blendMode: mov.blendMode,
            };
          })
        : activeOverlayOption
        ? [
            {
              id: activeOverlayOption.choiceId,
              label: activeOverlayOption.label,
              choiceId: activeOverlayOption.choiceId,
              isTemplate: isTemplateOverlayChoiceId(activeOverlayOption.choiceId),
              startTime: overlaySpan.startTime ?? introDuration,
              endTime:
                overlaySpan.endTime ??
                roundTime((overlaySpan.startTime ?? introDuration) + overlaySpan.duration),
              duration: overlaySpan.duration,
              x: ovOv?.x ?? config.overlayX,
              y: ovOv?.y ?? config.overlayY,
              scale: ovOv?.scale ?? config.overlayScale,
              opacity: ovOv?.opacity ?? config.overlayOpacity,
              blendMode: ovOv?.blendMode ?? config.overlayBlendMode,
            },
          ]
        : [];

    const overlayResolvedMeta: BatchOverlayResolvedMeta = {
      enabled: overlayEnabledFinal,
      summaryLabel: !overlayEnabledFinal
        ? 'Không dùng Overlay'
        : resolvedOverlayLayers.length === 1
        ? resolvedOverlayLayers[0].label
        : resolvedOverlayLayers.length > 1
        ? `${resolvedOverlayLayers.length} lớp (${resolvedOverlayLayers[0].label})`
        : 'Chưa chọn Overlay',
      pickMode: config.overlayMode,
      sourceScope: config.overlaySourceScope,
      itemCount: resolvedOverlayLayers.length,
      driveFolderName: config.overlayDriveFolderName,
      sourceTag: resolveSourceTagForGroup(
        'movOverlay',
        overlayHasOverride,
        overlayEnabledFinal
      ),
      items: resolvedOverlayLayers,
    };

    return {
      index: itemIndex,
      itemId: `batch_item_${itemIndex}_${planSeed}`,
      outputName: resolvedOutputName,
      seedVariant: planSeed * 37 + i * 17 + 3,
      profile: prof,
      metaHasOverride,
      muteOriginalAudioResolved: resolvedMuteOriginalAudio,
      introOption: intro,
      outroOption: outro,
      introHasOverride,
      outroHasOverride,
      musicOption: music,
      musicTimelineMode: resolvedMusicTimelineMode,
      musicVolumeResolved: resolvedMusicVolume,
      musicHasOverride,
      introDuration,
      bodyDuration,
      outroDuration,
      totalDuration,
      musicTimelineStart: musicSpan.start,
      musicTimelineEnd: musicSpan.end,
      titleEnabledResolved: resolvedEnabled,
      titleTemplateId: resolvedTpl?.id || config.titleTemplateId,
      titleTemplateName: resolvedTpl?.name || 'Mẫu Title',
      titleLine1: resolvedLine1,
      titleLine2: resolvedLine2,
      titleStartMode: resolvedStartMode,
      titleOffsetSec: resolvedOffsetSec,
      titleStartTime: titleTiming.startTime,
      titleDuration: titleTiming.duration,
      titleX: resolvedTitleX,
      titleY: resolvedTitleY,
      titleScale: resolvedTitleScale,
      titleHasOverride,
      overlayEnabledResolved: overlayEnabledFinal,
      overlayOption: activeOverlayOption,
      overlayTimingMode: resolvedOverlayTimingMode,
      overlayOffsetSec: resolvedOverlayOffsetSec,
      overlayEndMode: resolvedOverlayEndMode,
      overlayStartTime: overlaySpan.startTime,
      overlayEndTime: overlaySpan.endTime,
      overlayDuration: overlaySpan.duration,
      overlayX: ovOv?.x ?? config.overlayX,
      overlayY: ovOv?.y ?? config.overlayY,
      overlayScale: ovOv?.scale ?? config.overlayScale,
      overlayOpacity: ovOv?.opacity ?? config.overlayOpacity,
      overlayBlendMode: ovOv?.blendMode ?? config.overlayBlendMode,
      overlayRotation: ovOv?.rotation ?? config.overlayRotation,
      overlayHasOverride,
      lutEnabledResolved: Boolean(activeLutOption),
      lutOption: activeLutOption,
      lutIntensity: resolvedLutIntensity,
      lutApplyScope: resolvedLutApplyScope,
      lutStartTime: lutSpan.startTime,
      lutEndTime: lutSpan.endTime,
      lutHasOverride,
      aspectRatio: config.aspectRatio,
      exportResolution: config.exportResolution,
      resolvedMovItems: itemResolvedMovs,
      introResolvedMeta,
      outroResolvedMeta,
      titleResolvedMeta,
      overlayResolvedMeta,
      ...(() => {
        const effectiveTransitionCfg =
          config.transitionSettings ?? prof.profile.transitionSettings;
        const resolved = resolveTransitionsForCutSequence({
          sceneDurations: prof.parsed.effectiveDurations,
          settings: effectiveTransitionCfg,
          governance: getTransitionGovernanceSnapshot(),
          registry: getLiveTransitionRegistry(),
          seedKey: `batch_${itemIndex}_${planSeed}_${prof.profile.id}`,
        });
        return {
          resolvedTransitions: resolved.cuts,
          endingTransitionResolved: resolved.endingTransition,
          endingDurationResolved: resolved.endingDurationSec,
          transitionWarnings: resolved.warnings,
        };
      })(),
    };
  });
}

async function resolveSmartMusicSegment(
  musicAsset: MediaAsset,
  spanSec: number,
  autoSmartTrim: boolean,
  analysisCache: Map<string, MusicAnalysisResult>
): Promise<{
  inPoint: number;
  outPoint: number;
  loop: boolean;
  label: string;
}> {
  const safeSpan = Math.max(0.5, spanSec);
  const origDur = Math.max(0.5, musicAsset.duration || safeSpan);

  if (origDur <= safeSpan + 0.08) {
    const needsLoop = origDur < safeSpan - 0.08;
    return {
      inPoint: 0,
      outPoint: roundTime(origDur),
      loop: needsLoop,
      label: needsLoop
        ? `0.0s → ${origDur.toFixed(1)}s (tự lặp để đủ ${safeSpan.toFixed(1)}s)`
        : `0.0s → ${origDur.toFixed(1)}s (vừa khớp)`,
    };
  }

  if (autoSmartTrim) {
    try {
      const fp = buildAssetFingerprint(musicAsset);
      let analysis = analysisCache.get(fp);
      if (!analysis) {
        const res = await analyzeMusicAssetForSync(musicAsset);
        analysis = res.result;
        analysisCache.set(fp, analysis);
      }
      const trim = findBestSmartMusicTrim(analysis, 'custom', safeSpan);
      const maxStart = Math.max(0, origDur - safeSpan);
      const start = roundTime(Math.max(0, Math.min(maxStart, trim.musicStart)));
      const end = roundTime(Math.min(origDur, start + safeSpan));
      return {
        inPoint: start,
        outPoint: end,
        loop: false,
        label: `Smart Cut ${start.toFixed(1)}s → ${end.toFixed(1)}s (${safeSpan.toFixed(1)}s)`,
      };
    } catch {
      // Fallback cleanly to deterministic high-energy middle slice
    }
  }

  // Fallback balanced cut (skip quiet intro if file is long enough)
  const headroom = Math.max(0, origDur - safeSpan);
  const start = roundTime(headroom > 12 ? Math.min(headroom, headroom * 0.25) : 0);
  const end = roundTime(Math.min(origDur, start + safeSpan));
  return {
    inPoint: start,
    outPoint: end,
    loop: false,
    label: `Cắt tự động ${start.toFixed(1)}s → ${end.toFixed(1)}s (${safeSpan.toFixed(1)}s)`,
  };
}

export function buildIntroOrOutroClips(options: {
  opt: BatchIntroOutroOption;
  startAt: number;
  aspectRatio: AspectRatio;
  sharedConfig: SharedIntroOutroConfig;
  defaultLogoMedia?: MediaAsset;
  brandAssetToMedia: (item: BrandAssetItem) => MediaAsset;
  mediaCollector: Map<string, MediaAsset>;
  idPrefix: string;
  titleTemplates?: TitleDesignTemplate[];
}): TimelineClip[] {
  const {
    opt,
    startAt,
    aspectRatio,
    sharedConfig,
    defaultLogoMedia,
    brandAssetToMedia,
    mediaCollector,
    idPrefix,
    titleTemplates = [],
  } = options;

  if (
    opt.kind === 'intro' &&
    (opt.sourceType === 'template' || isTemplateOverlayChoiceId(opt.choiceId))
  ) {
    const isMotion = opt.choiceId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX);
    const isTitleTpl = opt.choiceId.startsWith(TITLE_OVERLAY_CHOICE_PREFIX);
    const compiled = compileCreativeIntroClips({
      intro: {
        enabled: true,
        pickMode: 'manual',
        sourceScope: 'library',
        choiceId: opt.choiceId,
        sourceMode: isMotion ? 'motion_title' : 'title_template',
        titleTemplateId: isTitleTpl
          ? opt.choiceId.slice(TITLE_OVERLAY_CHOICE_PREFIX.length)
          : undefined,
        motionTitleId: isMotion
          ? opt.choiceId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length)
          : undefined,
        durationOverrideSec: opt.duration,
        showLogo: false,
      },
      introPool: [],
      sharedConfig,
      defaultLogoMedia,
      titleTemplates,
      aspectRatio,
      mediaCollector,
      startAt,
      idPrefix,
    });
    return compiled.clips;
  }

  if (
    (opt.sourceType === 'brand_asset' && opt.brandAsset) ||
    (opt.sourceType === 'drive_media' && opt.mediaAsset)
  ) {
    const asset =
      opt.sourceType === 'drive_media' && opt.mediaAsset
        ? opt.mediaAsset
        : brandAssetToMedia(opt.brandAsset!);
    const fixedAsset: MediaAsset = {
      ...asset,
      duration: opt.duration,
    };
    mediaCollector.set(fixedAsset.id, fixedAsset);

    const isVideo = fixedAsset.type === 'video';
    const hasAudioTrack = isVideo;
    const clip: VideoClip = {
      id: `${idPrefix}_clip`,
      trackId: 'track_video',
      type: 'video',
      name: `${opt.kind === 'intro' ? 'Intro' : 'Outro'}: ${opt.label}`,
      mediaId: fixedAsset.id,
      startTime: roundTime(startAt),
      duration: roundTime(opt.duration),
      inPoint: 0,
      outPoint: roundTime(opt.duration),
      volume: hasAudioTrack ? 1 : 0,
      muted: !hasAudioTrack,
      fit: 'cover',
      transitionIn: opt.kind === 'outro' ? 'dissolve' : 'none',
      transitionDuration: opt.kind === 'outro' ? 0.35 : 0,
      fadeIn: opt.kind === 'intro' ? 0.2 : 0,
      fadeOut: opt.kind === 'outro' ? 0.35 : 0,
      x: 50,
      y: 50,
      scale: 1,
      widthPercent: 100,
      heightPercent: 100,
      sourceWidth: fixedAsset.width,
      sourceHeight: fixedAsset.height,
      projectAspectRatio: aspectRatio,
      locked: false,
    };
    return [clip];
  }

  if (opt.sourceType === 'preset' && opt.preset) {
    const preset = opt.preset;
    const cfg: SharedIntroOutroConfig =
      opt.kind === 'intro'
        ? {
            ...sharedConfig,
            companyName: preset.headline || sharedConfig.companyName,
            tagline: preset.subtitle || sharedConfig.tagline,
            backgroundColor: preset.backgroundColor || sharedConfig.backgroundColor,
            accentColor: preset.accentColor || sharedConfig.accentColor,
          }
        : {
            ...sharedConfig,
            companyName: preset.headline || sharedConfig.companyName,
            website: preset.subtitle || sharedConfig.website,
            hotline: preset.extraInfo || sharedConfig.hotline,
            backgroundColor: preset.backgroundColor || sharedConfig.backgroundColor,
            accentColor: preset.accentColor || sharedConfig.accentColor,
          };

    if (defaultLogoMedia) {
      mediaCollector.set(defaultLogoMedia.id, defaultLogoMedia);
    }

    const raw =
      opt.kind === 'intro'
        ? buildSharedIntroTimelineClips({
            config: cfg,
            logoMedia: defaultLogoMedia,
            startAt,
            durationOverride: opt.duration,
            aspectRatio,
            locked: false,
            idPrefix,
          })
        : buildSharedOutroTimelineClips({
            config: cfg,
            logoMedia: defaultLogoMedia,
            startAt,
            durationOverride: opt.duration,
            aspectRatio,
            locked: false,
            idPrefix,
          });

    const animPreset = preset.titleAnimationPreset;
    if (animPreset && animPreset !== 'none') {
      return raw.map((c) =>
        c.type === 'text'
          ? {
              ...c,
              fadeIn: 0,
              fadeOut: 0,
              titleAnimation: getTitleAnimationPresetConfig(animPreset),
            }
          : c
      );
    }
    return raw;
  }

  // shared_default
  if (defaultLogoMedia) {
    mediaCollector.set(defaultLogoMedia.id, defaultLogoMedia);
  }
  return opt.kind === 'intro'
    ? buildSharedIntroTimelineClips({
        config: sharedConfig,
        logoMedia: defaultLogoMedia,
        startAt,
        durationOverride: opt.duration,
        aspectRatio,
        locked: false,
        idPrefix,
      })
    : buildSharedOutroTimelineClips({
        config: sharedConfig,
        logoMedia: defaultLogoMedia,
        startAt,
        durationOverride: opt.duration,
        aspectRatio,
        locked: false,
        idPrefix,
      });
}

export function buildEffectiveOutroClips(options: {
  opt: BatchIntroOutroOption;
  durationOverride?: number;
  outroTextMeta?: {
    headlineText?: string;
    ctaText?: string;
    showLogo?: boolean;
  };
  startAt: number;
  aspectRatio: AspectRatio;
  sharedConfig: SharedIntroOutroConfig;
  defaultLogoMedia?: MediaAsset;
  mediaCollector: Map<string, MediaAsset>;
  idPrefix: string;
}): TimelineClip[] {
  const {
    opt,
    durationOverride,
    outroTextMeta,
    startAt,
    aspectRatio,
    sharedConfig,
    defaultLogoMedia,
    mediaCollector,
    idPrefix,
  } = options;
  const resolvedDur = roundTime(
    Math.max(0.5, durationOverride && durationOverride > 0 ? durationOverride : opt.duration)
  );
  const logoToUse = outroTextMeta?.showLogo === false ? undefined : defaultLogoMedia;
  const customizedSharedConfig: SharedIntroOutroConfig = outroTextMeta
    ? {
        ...sharedConfig,
        companyName: outroTextMeta.headlineText?.trim() || sharedConfig.companyName,
        tagline: outroTextMeta.ctaText?.trim() || sharedConfig.tagline,
        website: outroTextMeta.ctaText?.trim() ? outroTextMeta.ctaText.trim() : sharedConfig.website,
      }
    : sharedConfig;

  const baseClips = buildIntroOrOutroClips({
    opt: {
      ...opt,
      duration: resolvedDur,
    },
    startAt,
    aspectRatio,
    sharedConfig: customizedSharedConfig,
    defaultLogoMedia: logoToUse,
    brandAssetToMedia: (b) => ({
      ...brandAssetToMediaAsset(b),
      duration: resolvedDur,
    }),
    mediaCollector,
    idPrefix,
  });

  if (
    outroTextMeta &&
    (opt.sourceType === 'brand_asset' || opt.sourceType === 'drive_media') &&
    (outroTextMeta.headlineText?.trim() || outroTextMeta.ctaText?.trim())
  ) {
    const textLines = [outroTextMeta.headlineText?.trim(), outroTextMeta.ctaText?.trim()]
      .filter((s): s is string => Boolean(s))
      .join('\n');
    const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
    const ctaClip: TextClip = {
      id: `${idPrefix}_cta_overlay`,
      trackId: 'track_text',
      type: 'text',
      name: `Outro CTA`,
      startTime: roundTime(startAt + Math.min(0.25, resolvedDur * 0.15)),
      duration: roundTime(Math.max(0.4, resolvedDur - Math.min(0.25, resolvedDur * 0.15))),
      inPoint: 0,
      outPoint: roundTime(Math.max(0.4, resolvedDur - Math.min(0.25, resolvedDur * 0.15))),
      presetId: 'custom',
      text: textLines,
      fontFamily: 'Be Vietnam Pro',
      fontSize: isVertical ? 32 : 36,
      fontWeight: '700',
      color: '#F5F5F7',
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0.45,
      textAlign: 'center',
      x: 50,
      y: 82,
      maxWidthPercent: 80,
      opacity: 0.96,
      rotation: 0,
      fadeIn: 0.25,
      fadeOut: 0.25,
    };
    return [...baseClips, ctaClip];
  }

  return baseClips;
}

export function buildCustomTitleClip(options: {
  config: BatchRhythmConfig;
  titleTemplate: TitleDesignTemplate;
  line1: string;
  line2: string;
  startTime: number;
  duration: number;
  x?: number;
  y?: number;
  scale?: number;
  aspectRatio: AspectRatio;
  idPrefix: string;
}): TextClip {
  const {
    config,
    titleTemplate,
    line1,
    line2,
    startTime,
    duration,
    x,
    y,
    scale,
    aspectRatio,
    idPrefix,
  } = options;
  const tc = titleTemplate.textConfig;
  const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
  const scaleFactor = Math.max(
    0.4,
    Math.min(2.2, (scale ?? config.titleScale ?? 100) / 100)
  );
  const baseFontSize = isVertical ? (tc.fontSize || 38) * 0.92 : tc.fontSize || 38;
  const scaledFontSize = Math.max(12, Math.min(140, Math.round(baseFontSize * scaleFactor)));
  const baseMaxWidth =
    config.titleMaxWidthPercent ??
    tc.maxWidthPercent ??
    72;
  const scaledMaxWidth = Math.max(
    25,
    Math.min(96, Math.round(baseMaxWidth * Math.max(0.7, Math.min(1.25, scaleFactor))))
  );

  const combinedLines = [line1, line2].filter((s) => s.trim().length > 0);
  const resolvedText = combinedLines.length > 0 ? combinedLines.join('\n') : tc.text;

  let resolvedLowerThird = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : undefined;
  if (resolvedLowerThird) {
    resolvedLowerThird.lines = resolvedLowerThird.lines.map((line, idx) => {
      if (idx === 0 && line1.trim().length > 0) return { ...line, text: line1 };
      if (idx === 1 && line2.trim().length > 0) return { ...line, text: line2 };
      return line;
    });
  }

  const animPreset = config.titleAnimationPreset;
  const animConfig =
    animPreset && animPreset !== 'none'
      ? getTitleAnimationPresetConfig(animPreset)
      : tc.titleAnimation;

  const hasAnim = Boolean(animConfig && animConfig.preset !== 'none');

  return {
    id: `${idPrefix}_title`,
    trackId: 'track_text',
    type: 'text',
    name: `Title: ${titleTemplate.name}`,
    startTime: roundTime(startTime),
    duration: roundTime(duration),
    inPoint: 0,
    outPoint: roundTime(duration),
    text: resolvedText,
    presetId: 'custom',
    fontFamily: tc.fontFamily || 'Be Vietnam Pro',
    fontSize: scaledFontSize,
    fontWeight: tc.fontWeight || '700',
    color: tc.color || '#F5F5F7',
    textAlign: tc.textAlign || 'left',
    x: x ?? config.titleX ?? tc.x ?? 34,
    y: y ?? config.titleY ?? tc.y ?? 82,
    maxWidthPercent: scaledMaxWidth,
    backgroundColor: tc.backgroundColor || '#0B0C0E',
    backgroundOpacity: tc.backgroundOpacity ?? 0,
    opacity: tc.opacity ?? 1,
    rotation: tc.rotation ?? 0,
    strokes: resolvedLowerThird ? undefined : tc.strokes?.map((s) => ({ ...s })),
    textShadow: resolvedLowerThird
      ? undefined
      : tc.textShadow
      ? { ...tc.textShadow }
      : undefined,
    fadeIn: hasAnim ? 0 : 0.28,
    fadeOut: hasAnim ? 0 : 0.32,
    lowerThird: resolvedLowerThird,
    textRole: 'main_title',
    titleAnimation: animConfig,
  };
}

/**
 * Compiles one BatchPlanItem into an isolated, export-ready ProjectState
 * (Intro -> Cut Body + Title Template -> Outro + Smart-Trimmed Music Track).
 */
export async function compileBatchItemToProject(options: {
  item: BatchPlanItem;
  config: BatchRhythmConfig;
  sourceVideos: MediaAsset[];
  videoAnalyses: Record<string, SourceVideoAnalysis>;
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  musicAnalysisCache: Map<string, MusicAnalysisResult>;
  fps?: number;
  overlayPool?: BatchOverlayOption[];
}): Promise<CompiledBatchProjectResult> {
  const {
    item,
    sourceVideos,
    videoAnalyses,
    sharedConfig,
    brandLogos,
    titleTemplates,
    musicAnalysisCache,
    overlayPool = [],
  } = options;
  const config = item.configOverride ?? options.config;
  const aspectRatio: AspectRatio = item.aspectRatio ?? config.aspectRatio;
  const fps = Math.max(
    24,
    Math.min(
      60,
      Math.round(item.fpsOverride ?? options.fps ?? 30)
    )
  );

  const mediaCollector = new Map<string, MediaAsset>();
  const videoMap = new Map(sourceVideos.map((v) => [v.id, v]));
  const clips: TimelineClip[] = [];
  const warnings: string[] = [];

  // 1. Resolve default brand logo if any
  const defaultLogoObj =
    brandLogos.find((l) => l.isDefault) ?? brandLogos[0] ?? undefined;
  const defaultLogoMedia: MediaAsset | undefined = defaultLogoObj
    ? {
        id: `brandlogo_${defaultLogoObj.id}`,
        name: defaultLogoObj.name,
        type: 'image',
        mimeType: defaultLogoObj.mimeType || 'image/png',
        size: defaultLogoObj.size,
        duration: 5,
        width: defaultLogoObj.width,
        height: defaultLogoObj.height,
        thumbnailUrl: defaultLogoObj.objectUrl,
        objectUrl: defaultLogoObj.objectUrl,
        blob: defaultLogoObj.blob,
        createdAt: defaultLogoObj.createdAt,
        isBrandAsset: true,
      }
    : undefined;

  // 2. Shuffle selected source IDs uniquely for this batch item
  const validSourceIds = config.selectedSourceIds.filter((id) => {
    const va = videoAnalyses[id];
    return Boolean(videoMap.get(id)) && Boolean(va && va.canDecode);
  });
  const shuffledSourceIds = deterministicShuffle(validSourceIds, item.seedVariant);

  const syncConfig: MusicSyncConfig = {
    pacingMode: 'rhythm_sequence',
    musicAssetId: null,
    selectedSourceIds: shuffledSourceIds,
    aspectRatio,
    editingStyle: 'dynamic',
    selectionMode: 'auto',
    sceneCount: item.profile.sceneCount,
    smartOrder: config.smartOrder,
    adaptiveBeatDistribution: true,
    strongBeatPriority: true,
    hardCut: true,
    muteOriginalAudio:
      item.muteOriginalAudioResolved ?? config.muteOriginalAudio,
    shotDurationMode: 'auto',
    minShotDuration: item.profile.minCut,
    maxShotDuration: item.profile.maxCut,
    rhythmTotalDuration: item.profile.totalDuration,
    rhythmSequenceInput: item.profile.profile.pattern,
  };

  const bodySequence = generateRhythmSequence(
    syncConfig,
    sourceVideos,
    videoAnalyses,
    fps,
    {
      previewVersion: item.index,
      seedVariant: item.seedVariant,
      optionalMusicAsset: null,
    }
  );
  warnings.push(...bodySequence.warnings);

  // 3. Intro clips at t = 0
  let cursorTime = 0;
  if (item.introOption) {
    const introClips = buildIntroOrOutroClips({
      opt: {
        ...item.introOption,
        duration: item.introDuration > 0 ? item.introDuration : item.introOption.duration,
      },
      startAt: 0,
      aspectRatio,
      sharedConfig,
      defaultLogoMedia,
      brandAssetToMedia: (b) => ({
        ...brandAssetToMediaAsset(b),
        duration: item.introDuration > 0 ? item.introDuration : item.introOption!.duration,
      }),
      mediaCollector,
      idPrefix: `b${item.index}_intro`,
      titleTemplates,
    });
    clips.push(...introClips);
    cursorTime = roundTime(item.introDuration);
  }

  // 4. Body cut clips shifted by introDuration
  const bodyOffset = cursorTime;
  let actualBodyDur = 0;
  if (item.transitionWarnings && item.transitionWarnings.length > 0) {
    warnings.push(...item.transitionWarnings);
  }
  for (let i = 0; i < bodySequence.scenes.length; i++) {
    const sc = bodySequence.scenes[i];
    const asset = videoMap.get(sc.sourceAssetId);
    if (asset) mediaCollector.set(asset.id, asset);

    const clipDur = roundTime(sc.timelineOut - sc.timelineIn);
    actualBodyDur = roundTime(Math.max(actualBodyDur, sc.timelineOut));
    const speed = Math.max(0.25, Math.min(4, sc.speed ?? 1));
    const sourceSpan = Math.max(0.05, sc.sourceOut - sc.sourceIn);
    const neededSpan = roundTime(clipDur * speed);
    const isLoopScene = Boolean(sc.loop) || neededSpan > sourceSpan + 0.05;

    const cutTrans =
      i > 0 ? item.resolvedTransitions?.find((c) => c.cutIndex === i) : undefined;
    if (cutTrans?.fallbackReason) {
      warnings.push(cutTrans.fallbackReason);
    }

    const vClip: VideoClip = {
      id: `b${item.index}_body_v_${i + 1}`,
      trackId: 'track_video',
      type: 'video',
      name: asset ? `${i + 1}. ${asset.name}` : `Cảnh ${i + 1}`,
      mediaId: sc.sourceAssetId,
      startTime: roundTime(bodyOffset + sc.timelineIn),
      duration: clipDur,
      inPoint: roundTime(sc.sourceIn),
      outPoint: isLoopScene
        ? roundTime(sc.sourceOut)
        : roundTime(Math.min(sc.sourceOut, sc.sourceIn + neededSpan)),
      volume: sc.muteOriginalAudio ? 0 : 1,
      muted: sc.muteOriginalAudio,
      fit: 'cover',
      transitionIn: cutTrans ? cutTrans.clipTransitionType : 'none',
      transitionDuration: cutTrans ? cutTrans.durationSec : 0,
      fadeIn: 0,
      fadeOut: 0,
      loop: isLoopScene,
      speed,
      x: 50,
      y: 50,
      scale: 1,
      widthPercent: 100,
      heightPercent: 100,
      rotation: 0,
      opacity: 1,
      sourceWidth: asset?.width,
      sourceHeight: asset?.height,
      projectAspectRatio: aspectRatio,
    };
    clips.push(vClip);
  }
  cursorTime = roundTime(bodyOffset + actualBodyDur);

  // 5. Outro clips appended right after body
  if (item.outroOption && item.outroDuration > 0) {
    const outroClips = buildEffectiveOutroClips({
      opt: item.outroOption,
      durationOverride: item.outroDuration,
      startAt: cursorTime,
      aspectRatio,
      sharedConfig,
      defaultLogoMedia,
      mediaCollector,
      idPrefix: `b${item.index}_outro`,
    });
    clips.push(...outroClips);
    cursorTime = roundTime(cursorTime + item.outroDuration);
  }

  // Apply optional Ending Transition onto the final video clip on track_video
  if (
    item.endingTransitionResolved &&
    item.endingTransitionResolved !== 'none' &&
    (item.endingDurationResolved ?? 0) > 0.05
  ) {
    const videoClipsOnTrack = clips
      .filter((c): c is VideoClip => c.type === 'video' && c.trackId === 'track_video')
      .sort((a, b) => a.startTime - b.startTime);
    const lastVc = videoClipsOnTrack[videoClipsOnTrack.length - 1];
    if (lastVc) {
      lastVc.transitionOut = item.endingTransitionResolved;
      lastVc.transitionOutDuration = Math.min(
        lastVc.duration * 0.45,
        item.endingDurationResolved ?? 0.5
      );
    }
  }

  const totalProjectDuration = Math.max(1, cursorTime);

  // 5b. Color LUT + True Duotone resolution (single layer target — never double applied)
  const activeLutAsset = item.lutEnabledResolved && item.lutOption ? item.lutOption.lut : null;
  const lutIntensity = Math.max(0.05, Math.min(1, item.lutIntensity || 0.75));
  const quickAdj = config.lutAdjustments;
  const duotoneCfg = item.colorDuotone?.enabled
    ? { ...item.colorDuotone }
    : undefined;
  const hasQuickAdj = Boolean(
    (quickAdj &&
      (Math.abs(quickAdj.exposure) > 0.01 ||
        Math.abs(quickAdj.contrast) > 0.01 ||
        Math.abs(quickAdj.saturation) > 0.01 ||
        Math.abs(quickAdj.temperature) > 0.01)) ||
      duotoneCfg?.enabled
  );
  const resolvedColorAdj: ColorAdjustments | undefined = hasQuickAdj
    ? {
        exposure: quickAdj?.exposure || 0,
        contrast: quickAdj?.contrast || 0,
        saturation: quickAdj?.saturation || 0,
        temperature: quickAdj?.temperature || 0,
        tint: 0,
        highlights: 0,
        shadows: 0,
        gamma: 1,
        duotone: duotoneCfg,
      }
    : undefined;
  const lutRef: LutReference | undefined = activeLutAsset
    ? {
        lutId: activeLutAsset.id,
        enabled: true,
        intensity: lutIntensity,
      }
    : undefined;

  let projectGlobalColor: ProjectState['globalColor'] | undefined;
  const projectCustomLuts: CubeLutAsset[] = [];
  if (activeLutAsset || resolvedColorAdj) {
    if (activeLutAsset && item.lutOption && item.lutOption.sourceType !== 'builtin') {
      projectCustomLuts.push(activeLutAsset);
    }
    if (item.lutApplyScope === 'all_video' || !activeLutAsset) {
      projectGlobalColor = {
        lut: lutRef,
        adjustments: resolvedColorAdj,
      };
    } else if (item.lutApplyScope === 'body_only') {
      for (const c of clips) {
        if (c.type === 'video' && c.id.includes('_body_v_')) {
          c.lut = lutRef;
          if (resolvedColorAdj) {
            c.colorAdjustments = resolvedColorAdj;
          }
        }
      }
    } else if (item.lutApplyScope === 'custom_window') {
      const adjStart = roundTime(Math.max(0, Math.min(totalProjectDuration - 0.4, item.lutStartTime)));
      const adjEnd = roundTime(Math.min(totalProjectDuration, Math.max(adjStart + 0.4, item.lutEndTime)));
      const adjClip: AdjustmentClip = {
        id: `b${item.index}_lut_adj`,
        trackId: 'track_effects',
        type: 'adjustment',
        name: `LUT: ${activeLutAsset.title || activeLutAsset.name}`,
        startTime: adjStart,
        duration: roundTime(adjEnd - adjStart),
        inPoint: 0,
        outPoint: roundTime(adjEnd - adjStart),
        opacity: 1,
        fadeIn: 0.15,
        fadeOut: 0.15,
        gaussianBlur: 0,
        lut: lutRef,
        colorAdjustments: resolvedColorAdj,
        affectText: false,
      };
      clips.push(adjClip);
    }
  }

  // 5c. Video/MOV Overlay layers
  const resolvedMovs =
    item.resolvedMovItems && item.resolvedMovItems.length > 0
      ? item.resolvedMovItems
      : [];

  if (resolvedMovs.length > 0) {
    const movMaxAllowedEnd = item.outroOption
      ? roundTime(item.introDuration + actualBodyDur)
      : totalProjectDuration;

    for (let mIdx = 0; mIdx < resolvedMovs.length; mIdx++) {
      const movInst = resolvedMovs[mIdx];
      const maxCeil =
        movInst.endHandling === 'stop_before_outro' && item.outroOption
          ? movMaxAllowedEnd
          : totalProjectDuration;
      const ovStart = roundTime(Math.max(0, Math.min(maxCeil - 0.3, movInst.startTime)));
      const ovDur = roundTime(Math.max(0.3, Math.min(movInst.duration, maxCeil - ovStart)));
      if (ovDur < 0.25) continue;

      if (isTemplateOverlayChoiceId(movInst.choiceId)) {
        const tplOverlayClip = buildOverlayTemplateTextClip({
          id: `b${item.index}_overlay_tpl_${mIdx + 1}`,
          choiceId: movInst.choiceId,
          label: movInst.label,
          startTime: ovStart,
          duration: ovDur,
          x: movInst.x,
          y: movInst.y,
          scale: movInst.scale,
          opacity: movInst.opacity,
          fadeIn: movInst.fadeInSec ?? 0.2,
          fadeOut: movInst.fadeOutSec ?? 0.2,
          aspectRatio,
          titleTemplates:
            titleTemplates.length > 0
              ? titleTemplates
              : createDefaultTitleTemplatesFromPresets(),
        });
        if (tplOverlayClip) {
          clips.push(tplOverlayClip);
        }
        continue;
      }

      const matchedOpt =
        overlayPool.find((o) => o.choiceId === movInst.choiceId) ??
        (item.overlayOption?.choiceId === movInst.choiceId ? item.overlayOption : undefined) ??
        item.overlayOption ??
        null;
      if (!matchedOpt) continue;
      const ovAsset = matchedOpt.mediaAsset;
      mediaCollector.set(ovAsset.id, ovAsset);

      const ovClip: OverlayClip = {
        id: `b${item.index}_overlay_${mIdx + 1}`,
        trackId: 'track_overlay_fx',
        type: 'overlay',
        name: `Overlay: ${movInst.label}`,
        mediaId: ovAsset.id,
        startTime: ovStart,
        duration: ovDur,
        inPoint: 0,
        outPoint: Math.max(0.3, roundTime(ovAsset.duration || ovDur)),
        x: Math.max(5, Math.min(95, movInst.x)),
        y: Math.max(5, Math.min(95, movInst.y)),
        scale: Math.max(5, Math.min(160, movInst.scale)),
        opacity: Math.max(0.05, Math.min(1, movInst.opacity)),
        blendMode: movInst.blendMode || 'source-over',
        rotation: movInst.rotation || 0,
        fadeIn: Math.max(0, Math.min(2, movInst.fadeInSec ?? 0.2)),
        fadeOut: Math.max(0, Math.min(2, movInst.fadeOutSec ?? 0.2)),
      };
      clips.push(ovClip);
    }
  } else if (
    item.overlayEnabledResolved &&
    item.overlayOption &&
    item.overlayStartTime !== null &&
    item.overlayDuration > 0.2
  ) {
    const ovAsset = item.overlayOption.mediaAsset;
    mediaCollector.set(ovAsset.id, ovAsset);

    const ovStart = roundTime(
      Math.max(0, Math.min(totalProjectDuration - 0.4, item.overlayStartTime))
    );
    const ovDur = roundTime(
      Math.max(0.4, Math.min(item.overlayDuration, totalProjectDuration - ovStart))
    );
    const srcSpan = Math.max(0.3, roundTime(ovAsset.duration || ovDur));

    const ovClip: OverlayClip = {
      id: `b${item.index}_overlay`,
      trackId: 'track_overlay_fx',
      type: 'overlay',
      name: `Overlay: ${item.overlayOption.label}`,
      mediaId: ovAsset.id,
      startTime: ovStart,
      duration: ovDur,
      inPoint: 0,
      outPoint: srcSpan,
      x: Math.max(5, Math.min(95, item.overlayX)),
      y: Math.max(5, Math.min(95, item.overlayY)),
      scale: Math.max(10, Math.min(160, item.overlayScale)),
      opacity: Math.max(0.05, Math.min(1, item.overlayOpacity)),
      blendMode: item.overlayBlendMode || 'source-over',
      rotation: item.overlayRotation || 0,
      fadeIn: Math.max(0, Math.min(2, config.overlayFadeIn ?? 0.25)),
      fadeOut: Math.max(0, Math.min(2, config.overlayFadeOut ?? 0.25)),
    };
    clips.push(ovClip);
  }

  // 6. Title Template overlay (resolved per item)
  let titleSummary = 'Không dùng Title';
  if (
    item.titleEnabledResolved &&
    item.titleStartTime !== null &&
    item.titleDuration > 0.2
  ) {
    const clampedStart = roundTime(
      Math.min(Math.max(0, totalProjectDuration - 0.6), item.titleStartTime)
    );
    const clampedDur = roundTime(
      Math.max(0.5, Math.min(item.titleDuration, totalProjectDuration - clampedStart))
    );
    const activeTplId = item.titleTemplateId || config.titleTemplateId;
    const motionTpl = activeTplId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)
      ? listAllUniversalTemplates(true).find(
          (t) => t.metadata.id === activeTplId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length)
        )
      : undefined;

    if (motionTpl) {
      const mClip = buildEditableMotionTitleClipFromUniversal(
        motionTpl,
        clampedStart,
        aspectRatio,
        {
          line1: item.titleLine1,
          line2: item.titleLine2,
          duration: clampedDur,
          forceTransparentBg: true,
        }
      );
      mClip.id = `b${item.index}_title`;
      mClip.x = item.titleX ?? config.titleX ?? 50;
      mClip.y = item.titleY ?? config.titleY ?? 50;
      clips.push(mClip);
      titleSummary = `${motionTpl.metadata.name} (${clampedStart.toFixed(1)}s–${(
        clampedStart + clampedDur
      ).toFixed(1)}s)`;
    } else {
      const allTemplates =
        titleTemplates.length > 0
          ? titleTemplates
          : createDefaultTitleTemplatesFromPresets();
      const chosenTpl =
        allTemplates.find((t) => t.id === item.titleTemplateId) ??
        allTemplates.find((t) => t.id === config.titleTemplateId) ??
        allTemplates[0];
      if (chosenTpl) {
        const tClip = buildCustomTitleClip({
          config,
          titleTemplate: chosenTpl,
          line1: item.titleLine1,
          line2: item.titleLine2,
          startTime: clampedStart,
          duration: clampedDur,
          x: item.titleX,
          y: item.titleY,
          scale: item.titleScale,
          aspectRatio,
          idPrefix: `b${item.index}`,
        });
        clips.push(tClip);
        titleSummary = `${chosenTpl.name} (${clampedStart.toFixed(1)}s–${(
          clampedStart + clampedDur
        ).toFixed(1)}s)`;
      }
    }
  }

  // 7. Music Track (smart-trimmed/looped to fit [musicStart, musicEnd])
  let musicSummary = 'Không dùng nhạc nền';
  if (item.musicOption) {
    const mAsset = item.musicOption.mediaAsset;
    mediaCollector.set(mAsset.id, mAsset);

    const spanStart = roundTime(
      Math.max(0, Math.min(Math.max(0, totalProjectDuration - 0.5), item.musicTimelineStart))
    );
    const spanEnd = roundTime(
      Math.min(totalProjectDuration, Math.max(spanStart + 0.5, item.musicTimelineEnd))
    );
    const spanDur = roundTime(Math.max(0.5, spanEnd - spanStart));
    const seg = await resolveSmartMusicSegment(
      mAsset,
      spanDur,
      config.autoSmartTrimMusic,
      musicAnalysisCache
    );

    const aClip: AudioClip = {
      id: `b${item.index}_bgm`,
      trackId: 'track_audio',
      type: 'audio',
      name: mAsset.name,
      mediaId: mAsset.id,
      startTime: spanStart,
      duration: spanDur,
      inPoint: seg.inPoint,
      outPoint: seg.outPoint,
      volume: Math.max(0, Math.min(1, item.musicVolumeResolved ?? config.musicVolume ?? 0.85)),
      muted: false,
      gain: 1,
      loop: seg.loop,
      fadeIn: Math.max(0, Math.min(4, config.musicFadeInSec ?? 0.35)),
      fadeOut: Math.max(0, Math.min(4, config.musicFadeOutSec ?? 0.6)),
      audioRole: 'bgm',
    };
    clips.push(aClip);
    musicSummary = `${mAsset.name} [${spanStart.toFixed(1)}s→${spanEnd.toFixed(
      1
    )}s · ${seg.label}]`;
  }

  const now = Date.now();
  const project: ProjectState = {
    id: generateId('batch_proj'),
    name: item.outputName,
    aspectRatio,
    fps,
    resolution: getResolutionForAspectRatio(aspectRatio),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips,
    media: Array.from(mediaCollector.values()),
    globalColor: projectGlobalColor,
    customLuts: projectCustomLuts.length > 0 ? projectCustomLuts : undefined,
    createdAt: now,
    updatedAt: now,
  };

  return {
    project,
    musicSummary,
    titleSummary,
    warnings: Array.from(new Set(warnings)),
  };
}

/**
 * Synchronous, zero-latency preview builder for BatchItemDetailEditorModal and live stage fallback.
 * Immediately renders Intro, Body rhythm segments, Outro, LUT, Overlay, Title, and Audio
 * without waiting for async video/audio decoding.
 */
export function buildBatchItemInstantPreviewProject(options: {
  item: BatchPlanItem;
  config: BatchRhythmConfig;
  sourceVideos: MediaAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  overlayPool?: BatchOverlayOption[];
  fps?: number;
}): ProjectState {
  const {
    item,
    sourceVideos,
    sharedConfig,
    brandLogos,
    titleTemplates,
    overlayPool = [],
  } = options;
  const config = item.configOverride ?? options.config;
  const aspectRatio: AspectRatio = item.aspectRatio ?? config.aspectRatio;
  const fps = Math.max(
    24,
    Math.min(
      60,
      Math.round(item.fpsOverride ?? options.fps ?? 30)
    )
  );

  const mediaCollector = new Map<string, MediaAsset>();
  const clips: TimelineClip[] = [];

  const defaultLogoObj =
    brandLogos.find((l) => l.isDefault) ?? brandLogos[0] ?? undefined;
  const defaultLogoMedia: MediaAsset | undefined = defaultLogoObj
    ? {
        id: `brandlogo_${defaultLogoObj.id}`,
        name: defaultLogoObj.name,
        type: 'image',
        mimeType: defaultLogoObj.mimeType || 'image/png',
        size: defaultLogoObj.size,
        duration: 5,
        width: defaultLogoObj.width,
        height: defaultLogoObj.height,
        thumbnailUrl: defaultLogoObj.objectUrl,
        objectUrl: defaultLogoObj.objectUrl,
        blob: defaultLogoObj.blob,
        createdAt: defaultLogoObj.createdAt,
        isBrandAsset: true,
      }
    : undefined;

  let cursorTime = 0;

  // 1. Intro (media or shared/preset intro)
  if (item.introOption && item.introDuration > 0) {
    const introClips = buildIntroOrOutroClips({
      opt: {
        ...item.introOption,
        duration: item.introDuration,
      },
      startAt: 0,
      aspectRatio,
      sharedConfig,
      defaultLogoMedia,
      brandAssetToMedia: (b) => ({
        ...brandAssetToMediaAsset(b),
        duration: item.introDuration,
      }),
      mediaCollector,
      idPrefix: `inst_b${item.index}_intro`,
      titleTemplates,
    });
    clips.push(...introClips);
    cursorTime = roundTime(item.introDuration);
  }

  // 2. Body cut scenes using selected source pool
  const selectedPool = sourceVideos.filter((v) =>
    config.selectedSourceIds.includes(v.id)
  );
  const pool = selectedPool.length > 0 ? selectedPool : sourceVideos;
  const shuffledPool = deterministicShuffle(pool, item.seedVariant);
  const durations =
    item.profile.parsed.effectiveDurations.length > 0
      ? item.profile.parsed.effectiveDurations
      : [Math.max(2, item.bodyDuration || 4)];
  const muteOriginal = item.muteOriginalAudioResolved ?? config.muteOriginalAudio;

  let actualBodyDur = 0;
  for (let i = 0; i < durations.length; i++) {
    const sceneDur = Math.max(0.4, roundTime(durations[i]));
    const asset =
      shuffledPool.length > 0
        ? shuffledPool[(i + Math.max(0, item.index - 1)) % shuffledPool.length]
        : undefined;
    if (asset) {
      mediaCollector.set(asset.id, asset);
      const srcDur = Math.max(0.5, asset.duration || sceneDur);
      const maxStart = Math.max(0, srcDur - sceneDur);
      const headPad = maxStart > 0.45 ? 0.15 : maxStart > 0.2 ? 0.08 : 0;
      const tailPad = maxStart > 0.45 ? 0.12 : 0;
      const safeSpan = Math.max(0, maxStart - headPad - tailPad);
      const sourceIn =
        maxStart > 0.15
          ? roundTime(
              headPad + (((i + 1) * 0.37 + ((item.index % 5) + 1) * 0.17) % 1) * safeSpan
            )
          : 0;
      const cutTrans =
        i > 0 ? item.resolvedTransitions?.find((c) => c.cutIndex === i) : undefined;

      const vClip: VideoClip = {
        id: `inst_b${item.index}_body_v_${i + 1}`,
        trackId: 'track_video',
        type: 'video',
        name: `${i + 1}. ${asset.name}`,
        mediaId: asset.id,
        startTime: roundTime(cursorTime + actualBodyDur),
        duration: sceneDur,
        inPoint: sourceIn,
        outPoint: roundTime(Math.min(srcDur, sourceIn + sceneDur)),
        volume: muteOriginal ? 0 : 0.9,
        muted: muteOriginal,
        fit: 'cover',
        transitionIn: cutTrans ? cutTrans.clipTransitionType : 'none',
        transitionDuration: cutTrans ? cutTrans.durationSec : 0,
        fadeIn: 0,
        fadeOut: 0,
        loop: sceneDur > srcDur + 0.05,
        speed: 1,
        x: 50,
        y: 50,
        scale: 1,
        widthPercent: 100,
        heightPercent: 100,
        rotation: 0,
        opacity: 1,
        sourceWidth: asset.width,
        sourceHeight: asset.height,
        projectAspectRatio: aspectRatio,
      };
      clips.push(vClip);
    }
    actualBodyDur = roundTime(actualBodyDur + sceneDur);
  }
  cursorTime = roundTime(cursorTime + actualBodyDur);

  // 3. Outro
  if (item.outroOption && item.outroDuration > 0) {
    const outroClips = buildEffectiveOutroClips({
      opt: item.outroOption,
      durationOverride: item.outroDuration,
      startAt: cursorTime,
      aspectRatio,
      sharedConfig,
      defaultLogoMedia,
      mediaCollector,
      idPrefix: `inst_b${item.index}_outro`,
    });
    clips.push(...outroClips);
    cursorTime = roundTime(cursorTime + item.outroDuration);
  }

  const totalProjectDuration = Math.max(1, cursorTime, item.totalDuration);

  // 4. LUT + Color Adjustments
  const activeLutAsset = item.lutEnabledResolved && item.lutOption ? item.lutOption.lut : null;
  const lutIntensity = Math.max(0.05, Math.min(1, item.lutIntensity || 0.75));
  const quickAdj = config.lutAdjustments;
  const duotoneCfg = item.colorDuotone?.enabled
    ? { ...item.colorDuotone }
    : undefined;
  const hasQuickAdj = Boolean(
    (quickAdj &&
      (Math.abs(quickAdj.exposure) > 0.01 ||
        Math.abs(quickAdj.contrast) > 0.01 ||
        Math.abs(quickAdj.saturation) > 0.01 ||
        Math.abs(quickAdj.temperature) > 0.01)) ||
      duotoneCfg?.enabled
  );
  const resolvedColorAdj: ColorAdjustments | undefined = hasQuickAdj
    ? {
        exposure: quickAdj?.exposure || 0,
        contrast: quickAdj?.contrast || 0,
        saturation: quickAdj?.saturation || 0,
        temperature: quickAdj?.temperature || 0,
        tint: 0,
        highlights: 0,
        shadows: 0,
        gamma: 1,
        duotone: duotoneCfg,
      }
    : undefined;
  const lutRef: LutReference | undefined = activeLutAsset
    ? { lutId: activeLutAsset.id, enabled: true, intensity: lutIntensity }
    : undefined;

  let projectGlobalColor: ProjectState['globalColor'] | undefined;
  const projectCustomLuts: CubeLutAsset[] = [];
  if (activeLutAsset || resolvedColorAdj) {
    if (activeLutAsset && item.lutOption && item.lutOption.sourceType !== 'builtin') {
      projectCustomLuts.push(activeLutAsset);
    }
    if (item.lutApplyScope === 'all_video' || !activeLutAsset) {
      projectGlobalColor = { lut: lutRef, adjustments: resolvedColorAdj };
    } else if (item.lutApplyScope === 'body_only') {
      for (const c of clips) {
        if (c.type === 'video' && c.id.includes('_body_v_')) {
          c.lut = lutRef;
          if (resolvedColorAdj) c.colorAdjustments = resolvedColorAdj;
        }
      }
    } else if (item.lutApplyScope === 'custom_window') {
      const adjStart = roundTime(
        Math.max(0, Math.min(totalProjectDuration - 0.4, item.lutStartTime))
      );
      const adjEnd = roundTime(
        Math.min(totalProjectDuration, Math.max(adjStart + 0.4, item.lutEndTime))
      );
      clips.push({
        id: `inst_b${item.index}_lut_adj`,
        trackId: 'track_effects',
        type: 'adjustment',
        name: `LUT: ${activeLutAsset.title || activeLutAsset.name}`,
        startTime: adjStart,
        duration: roundTime(adjEnd - adjStart),
        inPoint: 0,
        outPoint: roundTime(adjEnd - adjStart),
        opacity: 1,
        fadeIn: 0.15,
        fadeOut: 0.15,
        gaussianBlur: 0,
        lut: lutRef,
        colorAdjustments: resolvedColorAdj,
        affectText: false,
      });
    }
  }

  // 5. Overlays
  const resolvedMovs =
    item.resolvedMovItems && item.resolvedMovItems.length > 0
      ? item.resolvedMovItems
      : [];

  if (resolvedMovs.length > 0) {
    const movMaxAllowedEnd = item.outroOption
      ? roundTime(item.introDuration + actualBodyDur)
      : totalProjectDuration;
    for (let mIdx = 0; mIdx < resolvedMovs.length; mIdx++) {
      const movInst = resolvedMovs[mIdx];
      const maxCeil =
        movInst.endHandling === 'stop_before_outro' && item.outroOption
          ? movMaxAllowedEnd
          : totalProjectDuration;
      const ovStart = roundTime(Math.max(0, Math.min(maxCeil - 0.3, movInst.startTime)));
      const ovDur = roundTime(Math.max(0.3, Math.min(movInst.duration, maxCeil - ovStart)));
      if (ovDur < 0.25) continue;

      if (isTemplateOverlayChoiceId(movInst.choiceId)) {
        const tplOverlayClip = buildOverlayTemplateTextClip({
          id: `inst_b${item.index}_overlay_tpl_${mIdx + 1}`,
          choiceId: movInst.choiceId,
          label: movInst.label,
          startTime: ovStart,
          duration: ovDur,
          x: movInst.x,
          y: movInst.y,
          scale: movInst.scale,
          opacity: movInst.opacity,
          fadeIn: movInst.fadeInSec ?? 0.2,
          fadeOut: movInst.fadeOutSec ?? 0.2,
          aspectRatio,
          titleTemplates:
            titleTemplates.length > 0
              ? titleTemplates
              : createDefaultTitleTemplatesFromPresets(),
        });
        if (tplOverlayClip) clips.push(tplOverlayClip);
        continue;
      }

      const matchedOpt =
        overlayPool.find((o) => o.choiceId === movInst.choiceId) ??
        (item.overlayOption?.choiceId === movInst.choiceId ? item.overlayOption : undefined) ??
        item.overlayOption ??
        null;
      if (!matchedOpt) continue;
      const ovAsset = matchedOpt.mediaAsset;
      mediaCollector.set(ovAsset.id, ovAsset);
      clips.push({
        id: `inst_b${item.index}_overlay_${mIdx + 1}`,
        trackId: 'track_overlay_fx',
        type: 'overlay',
        name: `Overlay: ${movInst.label}`,
        mediaId: ovAsset.id,
        startTime: ovStart,
        duration: ovDur,
        inPoint: 0,
        outPoint: Math.max(0.3, roundTime(ovAsset.duration || ovDur)),
        x: Math.max(5, Math.min(95, movInst.x)),
        y: Math.max(5, Math.min(95, movInst.y)),
        scale: Math.max(5, Math.min(160, movInst.scale)),
        opacity: Math.max(0.05, Math.min(1, movInst.opacity)),
        blendMode: movInst.blendMode || 'source-over',
        rotation: movInst.rotation || 0,
        fadeIn: Math.max(0, Math.min(2, movInst.fadeInSec ?? 0.2)),
        fadeOut: Math.max(0, Math.min(2, movInst.fadeOutSec ?? 0.2)),
      });
    }
  } else if (
    item.overlayEnabledResolved &&
    item.overlayOption &&
    item.overlayStartTime !== null &&
    item.overlayDuration > 0.2
  ) {
    const ovAsset = item.overlayOption.mediaAsset;
    mediaCollector.set(ovAsset.id, ovAsset);
    const ovStart = roundTime(
      Math.max(0, Math.min(totalProjectDuration - 0.4, item.overlayStartTime))
    );
    const ovDur = roundTime(
      Math.max(0.4, Math.min(item.overlayDuration, totalProjectDuration - ovStart))
    );
    clips.push({
      id: `inst_b${item.index}_overlay`,
      trackId: 'track_overlay_fx',
      type: 'overlay',
      name: `Overlay: ${item.overlayOption.label}`,
      mediaId: ovAsset.id,
      startTime: ovStart,
      duration: ovDur,
      inPoint: 0,
      outPoint: Math.max(0.3, roundTime(ovAsset.duration || ovDur)),
      x: Math.max(5, Math.min(95, item.overlayX)),
      y: Math.max(5, Math.min(95, item.overlayY)),
      scale: Math.max(10, Math.min(160, item.overlayScale)),
      opacity: Math.max(0.05, Math.min(1, item.overlayOpacity)),
      blendMode: item.overlayBlendMode || 'source-over',
      rotation: item.overlayRotation || 0,
      fadeIn: Math.max(0, Math.min(2, config.overlayFadeIn ?? 0.25)),
      fadeOut: Math.max(0, Math.min(2, config.overlayFadeOut ?? 0.25)),
    });
  }

  // 6. Title
  if (
    item.titleEnabledResolved &&
    item.titleStartTime !== null &&
    item.titleDuration > 0.2
  ) {
    const clampedStart = roundTime(
      Math.min(Math.max(0, totalProjectDuration - 0.6), item.titleStartTime)
    );
    const clampedDur = roundTime(
      Math.max(0.5, Math.min(item.titleDuration, totalProjectDuration - clampedStart))
    );
    const activeTplId = item.titleTemplateId || config.titleTemplateId;
    const motionTpl = activeTplId.startsWith(MOTION_OVERLAY_CHOICE_PREFIX)
      ? listAllUniversalTemplates(true).find(
          (t) => t.metadata.id === activeTplId.slice(MOTION_OVERLAY_CHOICE_PREFIX.length)
        )
      : undefined;

    if (motionTpl) {
      const mClip = buildEditableMotionTitleClipFromUniversal(
        motionTpl,
        clampedStart,
        aspectRatio,
        {
          line1: item.titleLine1,
          line2: item.titleLine2,
          duration: clampedDur,
          forceTransparentBg: true,
        }
      );
      mClip.id = `inst_b${item.index}_title`;
      mClip.x = item.titleX ?? config.titleX ?? 50;
      mClip.y = item.titleY ?? config.titleY ?? 50;
      clips.push(mClip);
    } else {
      const allTemplates =
        titleTemplates.length > 0
          ? titleTemplates
          : createDefaultTitleTemplatesFromPresets();
      const chosenTpl =
        allTemplates.find((t) => t.id === item.titleTemplateId) ??
        allTemplates.find((t) => t.id === config.titleTemplateId) ??
        allTemplates[0];
      if (chosenTpl) {
        clips.push(
          buildCustomTitleClip({
            config,
            titleTemplate: chosenTpl,
            line1: item.titleLine1,
            line2: item.titleLine2,
            startTime: clampedStart,
            duration: clampedDur,
            x: item.titleX,
            y: item.titleY,
            scale: item.titleScale,
            aspectRatio,
            idPrefix: `inst_b${item.index}`,
          })
        );
      }
    }
  }

  // 7. Music Track
  if (item.musicOption) {
    const mAsset = item.musicOption.mediaAsset;
    mediaCollector.set(mAsset.id, mAsset);
    const spanStart = roundTime(
      Math.max(0, Math.min(Math.max(0, totalProjectDuration - 0.5), item.musicTimelineStart))
    );
    const spanEnd = roundTime(
      Math.min(totalProjectDuration, Math.max(spanStart + 0.5, item.musicTimelineEnd))
    );
    const spanDur = roundTime(Math.max(0.5, spanEnd - spanStart));
    const srcDur = Math.max(0.5, mAsset.duration || spanDur);
    clips.push({
      id: `inst_b${item.index}_bgm`,
      trackId: 'track_audio',
      type: 'audio',
      name: mAsset.name,
      mediaId: mAsset.id,
      startTime: spanStart,
      duration: spanDur,
      inPoint: 0,
      outPoint: Math.min(srcDur, spanDur),
      volume: Math.max(0, Math.min(1, item.musicVolumeResolved ?? config.musicVolume ?? 0.85)),
      muted: false,
      gain: 1,
      loop: spanDur > srcDur + 0.05,
      fadeIn: Math.max(0, Math.min(4, config.musicFadeInSec ?? 0.35)),
      fadeOut: Math.max(0, Math.min(4, config.musicFadeOutSec ?? 0.6)),
      audioRole: 'bgm',
    });
  }

  const now = Date.now();
  return {
    id: `batch_instant_preview_${item.index}`,
    name: item.outputName,
    aspectRatio,
    fps,
    resolution: getResolutionForAspectRatio(aspectRatio),
    tracks: DEFAULT_TRACKS.map((t) => ({ ...t })),
    clips,
    media: Array.from(mediaCollector.values()),
    globalColor: projectGlobalColor,
    customLuts: projectCustomLuts.length > 0 ? projectCustomLuts : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export {};

