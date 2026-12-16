import {
  AspectRatio,
  AudioRole,
  ClipCrop,
  ColorAdjustments,
  EffectConfig,
  ExtendedTrackKind,
  LowerThirdConfig,
  LowerThirdIconId,
  LutReference,
  TemplateEffectType,
  TextAlignment,
  TextShadowConfig,
  TextStrokeLayer,
  TitleAnimationConfig,
  TitleAnimationPresetId,
  TitleTextRole,
  TransitionType,
} from './studio';

export type StudioRole = 'admin' | 'editor';

export type TemplateCategory =
  | 'corporate'
  | 'product'
  | 'production'
  | 'factory'
  | 'tiktok'
  | 'ads'
  | 'brand';

export const TEMPLATE_CATEGORIES: Array<{
  id: TemplateCategory;
  label: string;
  shortLabel: string;
}> = [
  { id: 'corporate', label: 'Giới thiệu doanh nghiệp', shortLabel: 'Doanh nghiệp' },
  { id: 'product', label: 'Giới thiệu sản phẩm', shortLabel: 'Sản phẩm' },
  { id: 'production', label: 'Quy trình sản xuất', shortLabel: 'Quy trình' },
  { id: 'factory', label: 'Video nhà máy', shortLabel: 'Nhà máy' },
  { id: 'tiktok', label: 'Video ngắn TikTok/Reels', shortLabel: 'TikTok/Reels' },
  { id: 'ads', label: 'Video quảng cáo', shortLabel: 'Quảng cáo' },
  { id: 'brand', label: 'Video thương hiệu', shortLabel: 'Thương hiệu' },
];

export type TemplateComponentKind =
  | 'intro'
  | 'video_slot'
  | 'image_slot'
  | 'text'
  | 'overlay'
  | 'audio'
  | 'outro'
  | 'effect';

export type ClipPermissionLevel =
  | 'locked'
  | 'replaceable'
  | 'editable'
  | 'optional'
  | 'admin_only';

export interface ReplaceableRules {
  allowedMedia: 'video' | 'image' | 'both';
  minDuration: number;
  maxDuration: number;
  requiredAspectRatio?: 'any' | '16:9' | '9:16' | '4:5' | '1:1';
  minResolutionWidth?: number;
  minResolutionHeight?: number;
  allowCrop: boolean;
  allowTrim: boolean;
  allowOriginalAudio: boolean;
  allowMultiFootage: boolean;
}

export interface EditableRules {
  allowTextEdit?: boolean;
  maxTextLength?: number;
  allowColorChange?: boolean;
  allowTransform?: boolean;
  allowAudioVolume?: boolean;
  allowAudioReplace?: boolean;
}

export interface TemplateTransform {
  x: number; // % 0..100
  y: number; // % 0..100
  widthPercent: number; // % 5..200
  heightPercent: number; // % 5..200
  rotation: number; // degrees -180..180
  opacity: number; // 0..1
}

export interface TemplateTextConfig {
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700' | '800';
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  textAlign: TextAlignment;
  x: number;
  y: number;
  maxWidthPercent: number;
  opacity: number;
  rotation?: number;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
  lowerThird?: LowerThirdConfig;
  textRole?: TitleTextRole;
  titleAnimation?: TitleAnimationConfig;
}

export interface TemplateOverlayConfig {
  mediaId?: string;
  brandAssetId?: string;
  isBrandLogo?: boolean;
  x: number;
  y: number;
  scale: number;
  opacity: number;
  rotation?: number;
}

export interface TemplateAudioConfig {
  mediaId?: string;
  brandAssetId?: string;
  useAmbientPreset?: boolean;
  volume: number; // 0..2
  gain?: number; // 0..2.5
  muted: boolean;
  loop?: boolean;
  duckingEnabled?: boolean;
  duckingAmount?: number; // 0..0.9
  audioRole?: AudioRole;
  allowUserReplace?: boolean;
  beatMarkers?: number[];
  bpm?: number;
}

export interface TemplateComponent {
  id: string;
  kind: TemplateComponentKind;
  name: string;
  startTime: number;
  duration: number;
  trackId: string;
  layerOrder: number;
  transitionIn: TransitionType;
  transitionDuration: number;
  transitionOut?: TransitionType;
  transitionOutDuration?: number;
  fadeIn: number;
  fadeOut: number;
  locked: boolean;
  replaceable: boolean;
  permission?: ClipPermissionLevel;
  replaceableRules?: ReplaceableRules;
  editableRules?: EditableRules;
  slotOrder?: number;
  slotHint?: string;
  fit?: 'contain' | 'cover' | 'fit_width';
  backgroundColor?: string;
  mediaAssetId?: string;
  brandAssetId?: string;
  inPoint?: number;
  outPoint?: number;
  speed?: number;
  minDuration?: number;
  maxDuration?: number;
  transform?: TemplateTransform;
  crop?: ClipCrop;
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effect?: EffectConfig;
  gaussianBlur?: number; // px at 1080p (0..40) for adjustment layers
  affectText?: boolean; // default true
  allowOriginalAudio?: boolean;
  textConfig?: TemplateTextConfig;
  overlayConfig?: TemplateOverlayConfig;
  audioConfig?: TemplateAudioConfig;
}

export interface TemplateTrackDefinition {
  id: string;
  kind: ExtendedTrackKind;
  label: string;
  order: number;
  locked: boolean;
  visible: boolean;
  muted: boolean;
}

export interface WatermarkConfig {
  enabled: boolean;
  logoId?: string;
  brandAssetId?: string;
  x: number;
  y: number;
  scale: number;
  opacity: number;
}

export interface IntroOutroOverrides {
  useSharedIntro: boolean;
  useSharedOutro: boolean;
  introPresetId?: string;
  outroPresetId?: string;
  introDuration?: number;
  outroDuration?: number;
  introTitle?: string;
  outroSubtitle?: string;
}

export type TimingMode = 'fixed' | 'flexible';
export type RippleBehavior = 'keep' | 'shift' | 'stretch' | 'disallow';

export interface RhythmConfig {
  timingMode: TimingMode;
  rippleBehavior: RippleBehavior;
  beatSyncEnabled: boolean;
  bpm: number;
  beatIntervalSec: number;
  beatMarkers: number[];
}

export type TemplateStatus = 'draft' | 'published' | 'archived';
export type TemplateVisibility = 'public' | 'authorized' | 'admin_only';

export interface TemplatePublishingConfig {
  visibility: TemplateVisibility;
  authorizedUsers: string[];
  allowDuplicateAsDraft: boolean;
  allowTimelineEdit: boolean;
  allowAspectRatioSwitch: boolean;
  allowExport: boolean;
  /** Admin control: allow this published template to appear on Home */
  isHomeFeatured?: boolean;
}

export interface VideoTemplateDefinition {
  id: string;
  templateCode?: string;
  name: string;
  category: TemplateCategory;
  description: string;
  aspectRatio: AspectRatio;
  fps: number;
  resolution: { width: number; height: number };
  totalDuration: number;
  thumbnailDataUrl: string;
  isBuiltIn: boolean;
  status?: TemplateStatus;
  version?: number;
  createdBy?: string;
  createdAt: number;
  updatedAt: number;
  logoEnabled: boolean;
  watermark: WatermarkConfig;
  introOutro: IntroOutroOverrides;
  tracks?: TemplateTrackDefinition[];
  rhythmConfig?: RhythmConfig;
  globalColor?: {
    adjustments: ColorAdjustments;
    lut?: LutReference;
  };
  publishing?: TemplatePublishingConfig;
  simpleEditorConfig?: TemplateSimpleEditorConfig;
  components: TemplateComponent[];
}

export interface BrandLogoAsset {
  id: string;
  name: string;
  mimeType: string;
  width: number;
  height: number;
  size: number;
  blob: Blob;
  objectUrl: string;
  isDefault: boolean;
  createdAt: number;
}

export type BrandAssetCategory =
  | 'company_logo'
  | 'light_dark_logo'
  | 'watermark'
  | 'svg_vector'
  | 'intro_video'
  | 'outro_video'
  | 'overlay_frame'
  | 'background_media'
  | 'brand_icon'
  | 'brand_image'
  | 'music_bgm'
  | 'sound_sfx'
  | 'brand_font';

export const BRAND_ASSET_CATEGORIES: Array<{
  id: BrandAssetCategory;
  label: string;
}> = [
  { id: 'company_logo', label: 'Logo công ty' },
  { id: 'light_dark_logo', label: 'Logo sáng / tối' },
  { id: 'watermark', label: 'Watermark góc video' },
  { id: 'svg_vector', label: 'Biểu tượng Vector SVG' },
  { id: 'intro_video', label: 'Intro Video' },
  { id: 'outro_video', label: 'Outro Video' },
  { id: 'overlay_frame', label: 'Khung & Overlay' },
  { id: 'background_media', label: 'Hình nền / Background' },
  { id: 'brand_icon', label: 'Icon & Badge' },
  { id: 'brand_image', label: 'Hình ảnh thương hiệu' },
  { id: 'music_bgm', label: 'Nhạc nền (Music)' },
  { id: 'sound_sfx', label: 'Hiệu ứng âm thanh (Sound)' },
  { id: 'brand_font', label: 'Bộ Font chữ (Font)' },
];

export type BrandAssetFolderIconKey =
  | 'logo'
  | 'intro'
  | 'outro'
  | 'music'
  | 'sound'
  | 'font'
  | 'picture'
  | 'graphic'
  | 'folder';

export interface BrandAssetFolder {
  id: string;
  name: string;
  iconKey: BrandAssetFolderIconKey;
  isSystem?: boolean;
  driveFolderId?: string;
  createdAt: number;
}

export const DEFAULT_BRAND_ASSET_FOLDERS: BrandAssetFolder[] = [
  { id: 'folder_logo', name: 'Logo', iconKey: 'logo', isSystem: true, createdAt: 1 },
  { id: 'folder_intro', name: 'Intro', iconKey: 'intro', isSystem: true, createdAt: 2 },
  { id: 'folder_outro', name: 'Outro', iconKey: 'outro', isSystem: true, createdAt: 3 },
  { id: 'folder_music', name: 'Music', iconKey: 'music', isSystem: true, createdAt: 4 },
  { id: 'folder_sound', name: 'Sound', iconKey: 'sound', isSystem: true, createdAt: 5 },
  { id: 'folder_font', name: 'Font', iconKey: 'font', isSystem: true, createdAt: 6 },
  { id: 'folder_picture', name: 'Picture', iconKey: 'picture', isSystem: true, createdAt: 7 },
  { id: 'folder_graphic', name: 'Graphic', iconKey: 'graphic', isSystem: true, createdAt: 8 },
];

export interface BrandAssetItem {
  id: string;
  name: string;
  category: BrandAssetCategory;
  folderId?: string;
  mimeType: string;
  mediaType: 'image' | 'video' | 'audio' | 'font';
  width: number;
  height: number;
  duration?: number;
  size: number;
  blob: Blob;
  objectUrl: string;
  svgSource?: string;
  fontFamily?: string;
  fontFormat?: string;
  tags: string[];
  isDefault?: boolean;
  createdAt: number;
  updatedAt: number;
}

export function resolveBrandAssetFolderId(asset: BrandAssetItem): string {
  if (asset.folderId) return asset.folderId;
  if (asset.mediaType === 'font' || asset.category === 'brand_font') return 'folder_font';
  if (asset.category === 'music_bgm') return 'folder_music';
  if (asset.category === 'sound_sfx') return 'folder_sound';
  if (asset.mediaType === 'audio') return 'folder_music';
  if (asset.category === 'intro_video') return 'folder_intro';
  if (asset.category === 'outro_video') return 'folder_outro';
  if (
    asset.category === 'company_logo' ||
    asset.category === 'light_dark_logo' ||
    asset.category === 'watermark'
  ) {
    return 'folder_logo';
  }
  if (
    asset.category === 'svg_vector' ||
    asset.category === 'overlay_frame' ||
    asset.category === 'brand_icon'
  ) {
    return 'folder_graphic';
  }
  return 'folder_picture';
}

export function defaultCategoryForBrandFolder(folderId: string): BrandAssetCategory {
  switch (folderId) {
    case 'folder_logo':
      return 'company_logo';
    case 'folder_intro':
      return 'intro_video';
    case 'folder_outro':
      return 'outro_video';
    case 'folder_music':
      return 'music_bgm';
    case 'folder_sound':
      return 'sound_sfx';
    case 'folder_font':
      return 'brand_font';
    case 'folder_graphic':
      return 'overlay_frame';
    case 'folder_picture':
    default:
      return 'brand_image';
  }
}

export interface CubeLutAsset {
  id: string;
  name: string;
  title: string;
  size: number; // e.g. 17, 33, 65
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  data: Float32Array; // size * size * size * 3 RGB values in [0..1]
  fileSize: number;
  createdAt: number;
}

export interface IntroOutroPreset {
  id: string;
  kind: 'intro' | 'outro';
  name: string;
  version: number;
  duration: number;
  backgroundColor: string;
  accentColor: string;
  backgroundBrandAssetId?: string;
  logoBrandAssetId?: string;
  headline: string;
  subtitle: string;
  extraInfo: string;
  audioBrandAssetId?: string;
  audioVolume: number;
  transition: TransitionType;
  transitionDuration: number;
  effect: TemplateEffectType;
  titleAnimationPreset?: TitleAnimationPresetId;
  updatedAt: number;
  createdAt: number;
}

export interface TemplateVersionSnapshot {
  id: string;
  templateId: string;
  version: number;
  note: string;
  createdBy: string;
  createdAt: number;
  snapshot: VideoTemplateDefinition;
}

export interface TemplateValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
  componentId?: string;
}

export type IntroOutroAnimation = 'fade' | 'dissolve';

export interface SharedIntroOutroConfig {
  companyName: string;
  tagline: string;
  website: string;
  hotline: string;
  introDuration: number; // 3 - 5s
  outroDuration: number; // 4 - 6s
  introTransition: IntroOutroAnimation;
  outroTransition: IntroOutroAnimation;
  backgroundColor: string;
  accentColor: string;
  selectedLogoId?: string;
  musicName?: string;
  musicBlobId?: string;
  watermarkDefaultX: number;
  watermarkDefaultY: number;
  watermarkDefaultScale: number;
  watermarkDefaultOpacity: number;
}

export interface TemplateSlotAssignment {
  slotId: string;
  mediaAssetId?: string;
  extraMediaIds?: string[]; // when allowMultiFootage = true
  mediaType?: 'video' | 'image';
  customDuration?: number; // user-adjusted duration on timeline for this footage
  speed?: number; // user-adjusted playback speed (e.g. 0.5 for slow-motion)
  trimStart: number;
  trimEnd: number;
  fit: 'contain' | 'cover' | 'fit_width';
  useOriginalAudio: boolean;
  shortBehavior: 'loop' | 'keep_shorter';
  crop?: ClipCrop;
  thumbnailUrl?: string;
}

export interface TemplateTextOverride {
  componentId: string;
  text: string;
}

export type WorkspaceViewMode =
  | 'editor'
  | 'templates'
  | 'music_sync'
  | 'super_editor'
  | 'motion_assets'
  | 'motion_studio'
  | 'motion_title'
  | 'photo_gallery_3d'
  | 'admin';

export interface TemplateTextLineStyleOverride {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: '400' | '500' | '600' | '700' | '800';
  color?: string;
  uppercase?: boolean;
  italic?: boolean;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
}

export interface TemplateTextStyleOverride {
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: '400' | '500' | '600' | '700' | '800';
  textAlign?: TextAlignment;
  color?: string;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
  lineStyles?: Record<string, TemplateTextLineStyleOverride>;
}

export interface TemplateTextTransformOverride {
  x?: number;
  y?: number;
  maxWidthPercent?: number;
  rotation?: number;
  fontSize?: number;
  lowerThird?: LowerThirdConfig;
}

export type SimpleEditorSectionKey =
  | 'videos'
  | 'color'
  | 'title'
  | 'music'
  | 'brand'
  | 'locked';

export type BrandDisplayMode = 'end_card' | 'persistent';

export interface TemplateBrandInfoDraft {
  companyName: string;
  website: string;
  phone: string;
  address: string;
  logoAssetId?: string;
  logoMediaId?: string;
  logoCleared?: boolean;
  displayMode: BrandDisplayMode;
  selectedMarkTemplateId?: string;
  markLineTexts?: string[];
  markCustomText?: string;
  markX?: number;
  markY?: number;
  markScale?: number;
  markMaxWidthPercent?: number;
  markRotation?: number;
  markTargetSlotIds?: string[];
  markStartTime?: number;
  markDuration?: number;
  markAnimationPreset?: TitleAnimationPresetId;
}

export interface TemplateMusicOverrideDraft {
  mode: 'template' | 'library' | 'custom';
  brandAssetId?: string;
  customMediaId?: string;
  customName?: string;
  volume: number;
  duckingEnabled: boolean;
  duckingAmount: number;
  loop?: boolean;
}

export interface TemplateSimpleEditorConfig {
  allowVideoReplace: boolean;
  allowColorLook: boolean;
  defaultLutId?: string;
  allowTitleCustomization: boolean;
  allowSecondaryTitle: boolean;
  defaultTitleAnimationPreset?: TitleAnimationPresetId;
  allowedTitleAnimations?: TitleAnimationPresetId[];
  allowMusicCustomization: boolean;
  allowDuckingConfig: boolean;
  allowBrandInfo: boolean;
  allowedMarkTemplateIds?: string[];
  defaultBrandDisplayMode?: BrandDisplayMode;
  allowSubtitleVisibilityToggle?: boolean;
  hasLockedVoiceOrSubtitles?: boolean;
}

export interface TemplateUsageDraft {
  templateId: string;
  aspectRatio: AspectRatio;
  assignments: Record<string, TemplateSlotAssignment>;
  textOverrides: Record<string, string>;
  textPositionOverrides?: Record<string, { x: number; y: number }>;
  textTransformOverrides?: Record<string, TemplateTextTransformOverride>;
  textStyleOverrides?: Record<string, TemplateTextStyleOverride>;
  optionalEnabled: Record<string, boolean>;
  audioVolumeOverrides: Record<string, number>;
  logoEnabled: boolean;
  selectedLogoId?: string;
  watermarkX: number;
  watermarkY: number;
  watermarkScale: number;
  watermarkOpacity: number;
  // Simple Template Editor overrides
  selectedLutId?: string;
  lutIntensity?: number;
  mainTitleText?: string;
  secondaryTitleText?: string;
  titleAnimationPreset?: TitleAnimationPresetId;
  brandInfo?: TemplateBrandInfoDraft;
  musicOverride?: TemplateMusicOverrideDraft;
  subtitlesVisible?: boolean;
}

export const DEFAULT_COLOR_ADJUSTMENTS: ColorAdjustments = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  highlights: 0,
  shadows: 0,
  gamma: 1,
};

export const DEFAULT_RHYTHM_CONFIG: RhythmConfig = {
  timingMode: 'fixed',
  rippleBehavior: 'shift',
  beatSyncEnabled: false,
  bpm: 120,
  beatIntervalSec: 0.5,
  beatMarkers: [],
};

export const DEFAULT_PUBLISHING_CONFIG: TemplatePublishingConfig = {
  visibility: 'public',
  authorizedUsers: [],
  allowDuplicateAsDraft: true,
  allowTimelineEdit: true,
  allowAspectRatioSwitch: true,
  allowExport: true,
  isHomeFeatured: true,
};

export const DEFAULT_TEMPLATE_TRACKS: TemplateTrackDefinition[] = [
  { id: 'track_effects', kind: 'effects', label: 'Adjustment', order: 7, locked: false, visible: true, muted: false },
  { id: 'track_text', kind: 'text', label: 'Tiêu đề', order: 6, locked: false, visible: true, muted: false },
  { id: 'track_overlay', kind: 'overlay', label: 'Logo', order: 5, locked: false, visible: true, muted: false },
  { id: 'track_overlay_fx', kind: 'overlay', label: 'Overlay', order: 4, locked: false, visible: true, muted: false },
  { id: 'track_video', kind: 'video', label: 'Video', order: 3, locked: false, visible: true, muted: false },
  { id: 'track_sound', kind: 'audio', label: 'Sound', order: 2, locked: false, visible: true, muted: false },
  { id: 'track_audio', kind: 'music', label: 'Music', order: 1, locked: false, visible: true, muted: false },
];

export function normalizeTemplateTracks(
  rawTracks?: TemplateTrackDefinition[],
  components?: TemplateComponent[]
): TemplateTrackDefinition[] {
  if (!rawTracks || rawTracks.length === 0) {
    const base = DEFAULT_TEMPLATE_TRACKS.map((t) => ({ ...t }));
    if (components?.some((c) => c.trackId === 'track_subtitle')) {
      base.push({
        id: 'track_subtitle',
        kind: 'text',
        label: 'Phụ đề',
        order: 6.5,
        locked: true,
        visible: true,
        muted: false,
      });
    }
    return base.sort((a, b) => b.order - a.order);
  }

  const coreDefaultsMap = new Map(DEFAULT_TEMPLATE_TRACKS.map((t) => [t.id, t]));
  const normalizedExisting = rawTracks.map((tr) => {
    if (tr.id === 'track_subtitle') {
      return {
        ...tr,
        kind: 'text' as const,
        label: tr.label || 'Phụ đề',
      };
    }
    const core = coreDefaultsMap.get(tr.id);
    if (!core) return { ...tr };
    return {
      ...tr,
      kind: core.kind,
      label: core.label,
      order: core.order,
    };
  });

  const existingIds = new Set(normalizedExisting.map((t) => t.id));
  const missingCore = DEFAULT_TEMPLATE_TRACKS.filter((t) => !existingIds.has(t.id)).map((t) => ({
    ...t,
  }));

  const extraTracks: TemplateTrackDefinition[] = [];
  if (
    components?.some((c) => c.trackId === 'track_subtitle') &&
    !existingIds.has('track_subtitle')
  ) {
    extraTracks.push({
      id: 'track_subtitle',
      kind: 'text',
      label: 'Phụ đề',
      order: 6.5,
      locked: true,
      visible: true,
      muted: false,
    });
  }

  // Ensure any custom user-added tracks remain above or at their configured order without colliding
  return [...normalizedExisting, ...missingCore, ...extraTracks].sort(
    (a, b) => b.order - a.order
  );
}

export function resolveComponentPermission(comp: TemplateComponent): ClipPermissionLevel {
  if (comp.permission) return comp.permission;
  if (comp.locked && !comp.replaceable) return 'locked';
  if (comp.kind === 'video_slot' || comp.kind === 'image_slot') {
    return comp.replaceable ? 'replaceable' : 'locked';
  }
  if (comp.replaceable && !comp.locked) return 'editable';
  return comp.locked ? 'locked' : 'editable';
}

export function normalizeTemplateDefinition(
  raw: VideoTemplateDefinition
): VideoTemplateDefinition {
  const tracks = normalizeTemplateTracks(raw.tracks, raw.components);
  const lockedTrackIds = new Set(tracks.filter((t) => t.locked).map((t) => t.id));

  const components = raw.components.map((c) => {
    const permission = resolveComponentPermission(c);
    return {
      ...c,
      permission,
      locked: permission === 'locked' || permission === 'admin_only',
      replaceable: permission === 'replaceable' || (permission === 'editable' && c.kind === 'text'),
      fit:
        c.kind === 'video_slot' || c.kind === 'image_slot' || c.kind === 'intro' || c.kind === 'outro'
          ? c.fit || 'cover'
          : c.fit,
      speed: c.speed ?? 1,
      transform: c.transform ?? {
        x: c.overlayConfig?.x ?? c.textConfig?.x ?? 50,
        y: c.overlayConfig?.y ?? c.textConfig?.y ?? 50,
        widthPercent: c.overlayConfig?.scale ?? 100,
        heightPercent: 100,
        rotation: c.overlayConfig?.rotation ?? c.textConfig?.rotation ?? 0,
        opacity: c.overlayConfig?.opacity ?? c.textConfig?.opacity ?? 1,
      },
      replaceableRules:
        c.replaceableRules ??
        (permission === 'replaceable'
          ? {
              allowedMedia: c.kind === 'image_slot' ? 'image' : 'both',
              minDuration: 0.5,
              maxDuration: Math.max(10, c.duration * 3),
              requiredAspectRatio: 'any',
              allowCrop: true,
              allowTrim: true,
              allowOriginalAudio: Boolean(c.allowOriginalAudio),
              allowMultiFootage: false,
            }
          : undefined),
    };
  });

  const isEffectivelyLocked = (c: TemplateComponent) => {
    const perm = resolveComponentPermission(c);
    return perm === 'locked' || perm === 'admin_only' || lockedTrackIds.has(c.trackId);
  };

  const hasVideoReplace = components.some(
    (c) =>
      !lockedTrackIds.has(c.trackId) &&
      c.permission === 'replaceable' &&
      (c.kind === 'video_slot' || c.kind === 'image_slot')
  );
  const explicitBodyTexts = components.filter(
    (c) => c.kind === 'text' && c.trackId !== 'track_subtitle' && c.textConfig?.textRole !== 'brand_info'
  );
  const editableTextComps = explicitBodyTexts.filter(
    (c) =>
      !lockedTrackIds.has(c.trackId) &&
      (c.permission === 'editable' || (c.permission === 'replaceable' && Boolean(c.textConfig)))
  );
  const hasIntroTitle = Boolean(raw.introOutro?.useSharedIntro || components.some((c) => c.kind === 'intro'));
  const hasSecondaryRole =
    editableTextComps.some((c) => c.textConfig?.textRole === 'secondary_title') ||
    editableTextComps.length >= 2 ||
    (explicitBodyTexts.length === 0 && hasIntroTitle);
  const hasSubtitleTrack = components.some((c) => c.trackId === 'track_subtitle');
  const hasLockedVoice = components.some(
    (c) =>
      c.kind === 'audio' &&
      isEffectivelyLocked(c) &&
      (c.audioConfig?.audioRole === 'voice' || c.trackId === 'track_sound')
  );
  const bgmComps = components.filter(
    (c) => c.kind === 'audio' && (c.audioConfig?.audioRole ?? 'bgm') === 'bgm'
  );
  const allBgmLocked = bgmComps.length > 0 && bgmComps.every((c) => isEffectivelyLocked(c));
  const allBodyTextLocked =
    explicitBodyTexts.length > 0 && editableTextComps.length === 0;
  const hasAnyLockedOrOptional =
    hasSubtitleTrack ||
    hasLockedVoice ||
    components.some((c) => isEffectivelyLocked(c) || resolveComponentPermission(c) === 'optional');

  const defaultSimpleConfig: TemplateSimpleEditorConfig = {
    allowVideoReplace: hasVideoReplace,
    allowColorLook: true,
    defaultLutId: raw.globalColor?.lut?.enabled ? raw.globalColor.lut.lutId : 'lut_preset_original',
    allowTitleCustomization: !allBodyTextLocked,
    allowSecondaryTitle: hasSecondaryRole,
    defaultTitleAnimationPreset: 'fade_in_out',
    allowMusicCustomization: !allBgmLocked,
    allowDuckingConfig: true,
    allowBrandInfo: true,
    defaultBrandDisplayMode:
      raw.introOutro?.useSharedOutro || components.some((c) => c.kind === 'outro')
        ? 'end_card'
        : raw.logoEnabled
        ? 'persistent'
        : 'end_card',
    allowSubtitleVisibilityToggle: hasSubtitleTrack && Boolean(raw.simpleEditorConfig?.allowSubtitleVisibilityToggle),
    hasLockedVoiceOrSubtitles: hasAnyLockedOrOptional,
  };

  return {
    ...raw,
    templateCode: raw.templateCode || raw.id.toUpperCase().slice(0, 18),
    status: raw.status || (raw.isBuiltIn ? 'published' : 'published'),
    version: raw.version ?? 1,
    createdBy: raw.createdBy || (raw.isBuiltIn ? 'Thiện Linh System' : 'Admin'),
    tracks,
    rhythmConfig: raw.rhythmConfig ?? { ...DEFAULT_RHYTHM_CONFIG },
    globalColor: raw.globalColor ?? {
      adjustments: { ...DEFAULT_COLOR_ADJUSTMENTS },
    },
    publishing: raw.publishing
      ? {
          ...DEFAULT_PUBLISHING_CONFIG,
          ...raw.publishing,
          isHomeFeatured: raw.publishing.isHomeFeatured !== false,
        }
      : { ...DEFAULT_PUBLISHING_CONFIG },
    simpleEditorConfig: raw.simpleEditorConfig
      ? { ...defaultSimpleConfig, ...raw.simpleEditorConfig }
      : defaultSimpleConfig,
    components,
  };
}

export type ExportScreenBlockId = 'waiting_visual' | 'progress_bar' | 'waiting_hint';
export type ExportSetupBlockId =
  | 'resolution_selector'
  | 'waiting_visual'
  | 'progress_bar'
  | 'waiting_hint';
export type ExportWaitingVisualMode = 'minimal' | 'spinner' | 'pulse_logo' | 'banner';
export type ExportProgressStyle = 'bar' | 'pill' | 'segmented';
export type ExportProgressThickness = 'sm' | 'md' | 'lg';
export type ExportScreenAlign = 'left' | 'center' | 'right';
export type ExportResolutionCardStyle = 'grid3' | 'list';
export type ExportScreenSubView = 'setup' | 'exporting';

export interface ExportScreenConfig {
  // Screen 1: Pre-export Resolution Selection Screen
  setupHeaderTitle: string;
  setupHeaderSubtitle: string;
  setupShowMetadataSummary: boolean;
  setupBlockOrder: ExportSetupBlockId[];
  setupShowVisualBlock: boolean;
  setupVisualMode: ExportWaitingVisualMode;
  setupBrandAssetId?: string;
  setupVisualTitle: string;
  setupVisualSubline: string;
  setupShowProgressPreview: boolean;
  setupIdleStageText: string;
  setupShowHint: boolean;
  setupHintText: string;
  startButtonLabel: string;
  startButtonShowResolution: boolean;
  setupCloseButtonLabel: string;

  // Resolution Selector Card Details (Screen 1)
  resolutionSectionTitle: string;
  resolutionCardStyle: ExportResolutionCardStyle;
  resolutionShowDimensions: boolean;
  resolutionShowDescriptions: boolean;
  resolutionShowCapabilityNote: boolean;
  resolutionRecommendedPreset: '720p' | '1080p' | '4k';
  resolutionRecommendedBadgeText: string;
  resolution720Label: string;
  resolution720Desc: string;
  resolution1080Label: string;
  resolution1080Desc: string;
  resolution4kLabel: string;
  resolution4kDesc: string;

  // Screen 2: Exporting & Completed Screen Texts
  headerTitle: string;
  headerSubtitle: string;
  preparingText: string;
  encodingText: string;
  waitingTitle: string;
  waitingHintText: string;
  doneText: string;
  cancelButtonLabel: string;
  closeButtonLabel: string;
  reExportButtonLabel: string;
  retryButtonLabel: string;
  donePreviewPlaceholderLabel: string;

  // Waiting Visual & Brand Assets (Screen 2)
  waitingVisualMode: ExportWaitingVisualMode;
  waitingBrandAssetId?: string;
  waitingBannerHeadline: string;
  waitingBannerSubline: string;

  // Layout & Positioning (Screen 2)
  blockOrder: ExportScreenBlockId[];
  textAlign: ExportScreenAlign;
  progressStyle: ExportProgressStyle;
  progressThickness: ExportProgressThickness;

  // Visibility Switches (Screen 2)
  showMetadataSummary: boolean;
  showPercentBadge: boolean;
  showElapsedAndEta: boolean;
  showWaitingHint: boolean;
  showCompletedPreview: boolean;

  // Theme Colors (Shared Dialog Theme)
  modalBgColor: string;
  cardBgColor: string;
  accentColor: string;
  textColor: string;
  mutedTextColor: string;

  // Free-form custom drag-and-drop layers (images, icons, text, shapes)
  customElements?: SplashDesignElement[];
  customDeviceOverrides?: Partial<Record<'tablet' | 'mobile', Record<string, SplashElementTransform>>>;
  updatedAt?: number;
}

export const DEFAULT_EXPORT_SCREEN_CONFIG: ExportScreenConfig = {
  // Screen 1 defaults
  setupHeaderTitle: 'Xuất Video MP4',
  setupHeaderSubtitle: '{quality} · {resolution} · {duration}',
  setupShowMetadataSummary: true,
  setupBlockOrder: ['resolution_selector', 'waiting_visual', 'progress_bar', 'waiting_hint'],
  setupShowVisualBlock: true,
  setupVisualMode: 'pulse_logo',
  setupVisualTitle: 'THIỆN LINH VIDEO STUDIO',
  setupVisualSubline: 'Chọn độ phân giải phù hợp để xuất MP4 chuẩn thương hiệu',
  setupShowProgressPreview: true,
  setupIdleStageText: 'Chọn độ phân giải mong muốn và nhấn Xuất MP4.',
  setupShowHint: true,
  setupHintText: 'Khuyến nghị chọn 1080p để cân bằng tốc độ xuất và độ sắc nét.',
  startButtonLabel: 'Xuất MP4',
  startButtonShowResolution: true,
  setupCloseButtonLabel: 'Đóng',

  // Resolution Selector defaults
  resolutionSectionTitle: 'Độ phân giải xuất',
  resolutionCardStyle: 'grid3',
  resolutionShowDimensions: true,
  resolutionShowDescriptions: true,
  resolutionShowCapabilityNote: true,
  resolutionRecommendedPreset: '1080p',
  resolutionRecommendedBadgeText: 'Chuẩn',
  resolution720Label: '720p',
  resolution720Desc: 'Nhanh · Tệp nhẹ',
  resolution1080Label: '1080p',
  resolution1080Desc: 'Cân bằng · Sắc nét',
  resolution4kLabel: '4K',
  resolution4kDesc: 'Siêu nét · Tệp lớn',

  // Screen 2 defaults
  headerTitle: 'Xuất Video MP4',
  headerSubtitle: '{quality} · {resolution} · {duration}',
  preparingText: 'Đang khởi tạo xuất MP4 chất lượng cao...',
  encodingText: '',
  waitingTitle: 'Đang xử lý khung hình chất lượng cao',
  waitingHintText: 'Vui lòng giữ màn hình trình duyệt mở để hoàn tất và tự động tải file MP4.',
  doneText: 'Đã xuất xong và tự động tải MP4 về máy!',
  cancelButtonLabel: 'Hủy xuất video',
  closeButtonLabel: 'Đóng',
  reExportButtonLabel: 'Xuất lại',
  retryButtonLabel: 'Thử xuất lại',
  donePreviewPlaceholderLabel: 'Khung xem lại Video MP4 sau khi xuất xong',
  waitingVisualMode: 'pulse_logo',
  waitingBannerHeadline: 'THIỆN LINH VIDEO STUDIO',
  waitingBannerSubline: 'Hệ thống đang đóng gói video MP4 chuẩn thương hiệu',
  blockOrder: ['waiting_visual', 'progress_bar', 'waiting_hint'],
  textAlign: 'left',
  progressStyle: 'bar',
  progressThickness: 'md',
  showMetadataSummary: true,
  showPercentBadge: true,
  showElapsedAndEta: true,
  showWaitingHint: true,
  showCompletedPreview: true,
  modalBgColor: '#14161B',
  cardBgColor: '#111317',
  accentColor: '#D4A359',
  textColor: '#F5F5F7',
  mutedTextColor: '#9CA3AF',
};

export function normalizeExportScreenConfig(
  raw?: Partial<ExportScreenConfig> | null
): ExportScreenConfig {
  const validBlocks: ExportScreenBlockId[] = ['waiting_visual', 'progress_bar', 'waiting_hint'];
  const incomingOrder = Array.isArray(raw?.blockOrder)
    ? raw.blockOrder.filter((id): id is ExportScreenBlockId => validBlocks.includes(id))
    : [];
  const mergedOrder: ExportScreenBlockId[] = [
    ...incomingOrder,
    ...validBlocks.filter((b) => !incomingOrder.includes(b)),
  ];

  const validSetupBlocks: ExportSetupBlockId[] = [
    'resolution_selector',
    'waiting_visual',
    'progress_bar',
    'waiting_hint',
  ];
  const incomingSetupOrder = Array.isArray(raw?.setupBlockOrder)
    ? raw.setupBlockOrder.filter((id): id is ExportSetupBlockId =>
        validSetupBlocks.includes(id)
      )
    : [];
  const mergedSetupOrder: ExportSetupBlockId[] = [
    ...incomingSetupOrder,
    ...validSetupBlocks.filter((b) => !incomingSetupOrder.includes(b)),
  ];

  const customElements = Array.isArray(raw?.customElements)
    ? raw.customElements.map((el, idx) => normalizeSplashElement(el, idx))
    : [];

  return {
    ...DEFAULT_EXPORT_SCREEN_CONFIG,
    ...(raw ?? {}),
    setupHeaderTitle:
      raw?.setupHeaderTitle ?? raw?.headerTitle ?? DEFAULT_EXPORT_SCREEN_CONFIG.setupHeaderTitle,
    setupHeaderSubtitle:
      raw?.setupHeaderSubtitle ??
      raw?.headerSubtitle ??
      DEFAULT_EXPORT_SCREEN_CONFIG.setupHeaderSubtitle,
    setupShowMetadataSummary:
      raw?.setupShowMetadataSummary ??
      raw?.showMetadataSummary ??
      DEFAULT_EXPORT_SCREEN_CONFIG.setupShowMetadataSummary,
    setupVisualMode:
      raw?.setupVisualMode ??
      raw?.waitingVisualMode ??
      DEFAULT_EXPORT_SCREEN_CONFIG.setupVisualMode,
    setupBrandAssetId:
      raw && 'setupBrandAssetId' in raw ? raw.setupBrandAssetId : raw?.waitingBrandAssetId,
    setupVisualTitle:
      raw?.setupVisualTitle ??
      raw?.waitingBannerHeadline ??
      DEFAULT_EXPORT_SCREEN_CONFIG.setupVisualTitle,
    setupVisualSubline:
      raw?.setupVisualSubline ?? DEFAULT_EXPORT_SCREEN_CONFIG.setupVisualSubline,
    setupCloseButtonLabel:
      raw?.setupCloseButtonLabel ??
      raw?.closeButtonLabel ??
      DEFAULT_EXPORT_SCREEN_CONFIG.setupCloseButtonLabel,
    blockOrder: mergedOrder,
    setupBlockOrder: mergedSetupOrder,
    customElements,
    customDeviceOverrides: normalizeDeviceOverridesMap(raw?.customDeviceOverrides),
  };
}

export interface DriveSyncTombstones {
  brandAssets?: Record<string, number>;
  templates?: Record<string, number>;
  luts?: Record<string, number>;
  presets?: Record<string, number>;
  titleTemplates?: Record<string, number>;
}

export interface GoogleDriveSyncStats {
  brandAssetsCount: number;
  templatesCount: number;
  lutsCount: number;
  presetsCount: number;
  titleTemplatesCount?: number;
  totalBytes: number;
}

export interface PublicDriveSyncedFileRecord {
  modifiedTime: string;
  size: number;
  folderId: string;
  localId: string;
  kind: 'asset' | 'lut' | 'preset';
}

export interface GoogleDriveSyncConfig {
  enabled: boolean;
  autoSyncOnChange: boolean;
  publicFolderInput?: string;
  rootFolderId?: string;
  rootFolderName: string;
  /** Admin-designated public Google Drive folder for Video Overlays (.mp4/.mov/.webm) */
  videoOverlayFolderInput?: string;
  videoOverlayFolderId?: string;
  videoOverlayFolderName?: string;
  videoOverlayLastSyncedAt?: number;
  videoOverlayLastSummary?: string;
  /** Admin-designated public Google Drive folder for Image Overlays (.png/.webp/.svg/.jpg) */
  imageOverlayFolderInput?: string;
  imageOverlayFolderId?: string;
  imageOverlayFolderName?: string;
  imageOverlayLastSyncedAt?: number;
  imageOverlayLastSummary?: string;
  /** Automatically update Video/Image Overlays from designated Drive folders on startup */
  autoSyncOverlayFolders?: boolean;
  syncedOverlayFiles?: Record<string, PublicDriveSyncedFileRecord>;
  connectedEmail?: string;
  customOAuthClientId?: string;
  lastSyncedAt?: number;
  lastSyncDirection?: 'two_way' | 'push' | 'pull';
  lastSyncSummary?: string;
  lastSyncedStats?: GoogleDriveSyncStats;
  syncedPublicFiles?: Record<string, PublicDriveSyncedFileRecord>;
  pendingTombstones?: DriveSyncTombstones;
  syncedVersions?: {
    brandAssets?: Record<string, number>;
    templates?: Record<string, number>;
    luts?: Record<string, number>;
    presets?: Record<string, number>;
    titleTemplates?: Record<string, number>;
  };
}

export const DEFAULT_GOOGLE_DRIVE_SYNC_CONFIG: GoogleDriveSyncConfig = {
  enabled: true,
  autoSyncOnChange: true,
  autoSyncOverlayFolders: true,
  rootFolderName: 'Tài nguyên Google Drive',
};

export interface DriveRemoteFileEntry {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
  folderId?: string;
  folderName?: string;
  folderPath?: string;
  appProperties?: Record<string, string>;
}

export interface DriveRemoteFolderEntry {
  id: string;
  name: string;
  parents?: string[];
  parentId?: string;
  path: string;
  modifiedTime?: string;
  webViewLink?: string;
  appProperties?: Record<string, string>;
  fileCount: number;
}

export type TitleTemplateTier = 'free' | 'pro';

export interface TitleDesignTemplate {
  id: string;
  name: string;
  category: 'lower_third' | 'title' | 'badge' | 'news';
  description?: string;
  tier: TitleTemplateTier;
  /** Admin master toggle: if false, users cannot see or insert this template at all */
  enabled: boolean;
  duration?: number;
  textConfig: TemplateTextConfig;
  createdAt: number;
  updatedAt: number;
  createdBy?: string;
}

export type FontAudienceScope = 'all' | 'pro' | 'custom_users' | 'admin_only';
export type AudienceScope = FontAudienceScope;

export interface FontAccessRule {
  scope: FontAudienceScope;
  /** Account usernames allowed when scope === 'custom_users' */
  allowedUsernames?: string[];
  updatedAt?: number;
}

export type ResourceAccessRule = FontAccessRule;

export type TitleAnimationCodeMode = 'script' | 'keyframes';

export interface TitleAnimationVisualOverride {
  label?: string;
  shortLabel?: string;
  description?: string;
  category?: import('./studio').TitleAnimationCategory;
  config: Partial<import('./studio').TitleAnimationConfig>;
  updatedAt?: number;
}

export interface CustomTitleAnimationPreset {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  category?: import('./studio').TitleAnimationCategory;
  /** 'visual' = bảng chỉnh thông số trực quan; 'code' = chế độ Script/Keyframes nâng cao */
  editorKind?: 'visual' | 'code';
  visualConfig?: Partial<import('./studio').TitleAnimationConfig>;
  codeMode: TitleAnimationCodeMode;
  code: string;
  entranceDuration?: number;
  holdDuration?: number;
  exitDuration?: number;
  enabled: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface RhythmProfileItem {
  id: string;
  name: string;
  pattern: string;
  totalDuration: number;
  description?: string;
  transitionSettings?: import('../transitions/types').TransitionProfileSettings;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_RHYTHM_PROFILES: RhythmProfileItem[] = [
  {
    id: 'rhythm_prof_standard_25',
    name: 'Mẫu chuẩn 25s',
    pattern: '1-1-1-1-1-3-4-1-1-1-5-2-1-1-1',
    totalDuration: 25,
    description: '15 cảnh • Nhịp biến thiên',
    createdAt: 1700000000001,
    updatedAt: 1700000000001,
  },
  {
    id: 'rhythm_prof_fast_slow_15',
    name: 'Nhanh – Chậm 15s',
    pattern: '0.5-0.5-1-2-0.5-1.5-3-2-4',
    totalDuration: 15,
    description: '9 cảnh • Mở đầu nhanh 0.5s',
    createdAt: 1700000000002,
    updatedAt: 1700000000002,
  },
  {
    id: 'rhythm_prof_steady_12',
    name: 'Nhịp đều 1.5s',
    pattern: '1.5-1.5-1.5-1.5-1.5-1.5-1.5-1.5',
    totalDuration: 12,
    description: '8 cảnh • Tiết tấu ổn định',
    createdAt: 1700000000003,
    updatedAt: 1700000000003,
  },
  {
    id: 'rhythm_prof_showcase_20',
    name: 'Giới thiệu 20s',
    pattern: '2-1-0.5-0.5-2-3-1-2-4-4',
    totalDuration: 20,
    description: '10 cảnh • Điểm nhấn chậm',
    createdAt: 1700000000004,
    updatedAt: 1700000000004,
  },
  {
    id: 'rhythm_prof_v2_01',
    name: 'Hook Bùng Nổ 25s',
    pattern: '0.3-0.4-0.5-0.8-1-1.5-2-2.5-1-0.5-1.5-2.5-3-1.5-2-4',
    totalDuration: 25,
    description: '16 cảnh (0.3–4s) • Mở đầu cực nhanh 0.3s',
    createdAt: 1700000000101,
    updatedAt: 1700000000101,
  },
  {
    id: 'rhythm_prof_v2_02',
    name: 'Nhịp Nhanh Reels 26s',
    pattern: '0.5-0.5-0.5-1-1.5-0.5-1-2-2.5-1.5-0.5-1-2-3-2-3-3',
    totalDuration: 26,
    description: '17 cảnh (0.5–3s) • Dồn dập Social Reels',
    createdAt: 1700000000102,
    updatedAt: 1700000000102,
  },
  {
    id: 'rhythm_prof_v2_03',
    name: 'Chuyển Cảnh Sóng 28s',
    pattern: '1-0.5-1.5-2.5-3.5-1.5-0.5-1-2-3-4-2-1-0.5-1.5-2.5',
    totalDuration: 28,
    description: '16 cảnh (0.5–4s) • Nhịp lượn sóng',
    createdAt: 1700000000103,
    updatedAt: 1700000000103,
  },
  {
    id: 'rhythm_prof_v2_04',
    name: 'Cao Trào Đan Xen 30s',
    pattern: '0.8-0.7-1.5-2-3-0.5-0.5-1.5-2.5-3.5-1-0.5-2-3-2.5-4.5',
    totalDuration: 30,
    description: '16 cảnh (0.5–4.5s) • Đan xen nhịp nhanh chậm',
    createdAt: 1700000000104,
    updatedAt: 1700000000104,
  },
  {
    id: 'rhythm_prof_v2_05',
    name: 'Showroom Doanh Nghiệp 30s',
    pattern: '2.5-1.5-1-0.5-2-3.5-4-1.5-1-0.5-2.5-3-2-4.5',
    totalDuration: 30,
    description: '14 cảnh (0.5–4.5s) • Mở đầu chắc chắn',
    createdAt: 1700000000105,
    updatedAt: 1700000000105,
  },
  {
    id: 'rhythm_prof_v2_06',
    name: 'Tăng Tốc Về Đích 32s',
    pattern: '4-3.5-3-2.5-2-2-1.5-1.5-1-1-1-1-0.8-0.7-0.5-0.5-0.5-0.5-0.5-1-3',
    totalDuration: 32,
    description: '21 cảnh (0.5–4s) • Chậm dần sang cắt nhanh',
    createdAt: 1700000000106,
    updatedAt: 1700000000106,
  },
  {
    id: 'rhythm_prof_v2_07',
    name: 'Giới Thiệu Sản Phẩm 34s',
    pattern: '1.5-1-0.5-3-4-2-1-0.5-2.5-3.5-4.5-1.5-1-2.5-5',
    totalDuration: 34,
    description: '15 cảnh (0.5–5s) • Điểm dừng khoe chi tiết',
    createdAt: 1700000000107,
    updatedAt: 1700000000107,
  },
  {
    id: 'rhythm_prof_v2_08',
    name: 'Nhà Máy Hiện Đại 35s',
    pattern: '3-1.5-0.8-0.7-2-3.5-4-1-0.5-1.5-2.5-4.5-2-1.5-2-4',
    totalDuration: 35,
    description: '16 cảnh (0.5–4.5s) • Toàn cảnh & cận máy móc',
    createdAt: 1700000000108,
    updatedAt: 1700000000108,
  },
  {
    id: 'rhythm_prof_v2_09',
    name: 'Cắt Nhịp Liên Hoàn 35s',
    pattern: '0.4-0.6-1-1.5-2.5-0.4-0.6-1.5-3-4-0.5-0.5-1.5-2.5-3.5-1-2-3-5',
    totalDuration: 35,
    description: '19 cảnh (0.4–5s) • Cụm double-cut năng lượng',
    createdAt: 1700000000109,
    updatedAt: 1700000000109,
  },
  {
    id: 'rhythm_prof_v2_10',
    name: 'Kể Chuyện Thương Hiệu 36s',
    pattern: '3.5-2.5-1.5-1-0.5-2-3-4.5-1.5-1-2.5-3.5-4-5',
    totalDuration: 36,
    description: '14 cảnh (0.5–5s) • Dẫn dắt mạch kể mượt',
    createdAt: 1700000000110,
    updatedAt: 1700000000110,
  },
  {
    id: 'rhythm_prof_v2_11',
    name: 'Quy Trình Sản Xuất 38s',
    pattern: '2-1-0.5-0.5-1.5-3-4-2.5-1.5-0.8-0.7-2.5-3.5-4.5-2-3-4.5',
    totalDuration: 38,
    description: '17 cảnh (0.5–4.5s) • Phân đoạn từng công đoạn',
    createdAt: 1700000000111,
    updatedAt: 1700000000111,
  },
  {
    id: 'rhythm_prof_v2_12',
    name: 'Nhịp Điện Ảnh 40s',
    pattern: '4-2.5-1.5-0.5-1-3-4.5-5-2-1-0.5-1.5-3-4.5-1.5-4',
    totalDuration: 40,
    description: '16 cảnh (0.5–5s) • Giữ khung dài kết hợp cắt gắt',
    createdAt: 1700000000112,
    updatedAt: 1700000000112,
  },
  {
    id: 'rhythm_prof_v2_13',
    name: 'Đa Góc Quay Nhanh 40s',
    pattern: '0.5-0.5-1-1.5-2-0.5-0.5-1.5-2.5-3.5-0.8-0.7-1.5-3-4-2-1-1.5-2.5-3-5',
    totalDuration: 40,
    description: '21 cảnh (0.5–5s) • Tối ưu nhiều clip ngắn',
    createdAt: 1700000000113,
    updatedAt: 1700000000113,
  },
  {
    id: 'rhythm_prof_v2_14',
    name: 'Tổng Quan Dự Án 42s',
    pattern: '3-2-1-0.5-0.5-2-3.5-5-2.5-1.5-1-2-3.5-4.5-2-3-5',
    totalDuration: 42,
    description: '17 cảnh (0.5–5s) • Trình diễn toàn diện công trình',
    createdAt: 1700000000114,
    updatedAt: 1700000000114,
  },
  {
    id: 'rhythm_prof_v2_15',
    name: 'Bản Dựng Đầy Đủ 45s',
    pattern: '1.5-0.8-0.7-2-3.5-4.5-1-0.5-1.5-3-4-2.5-1-0.5-2-3.5-4.5-3-5',
    totalDuration: 45,
    description: '19 cảnh (0.5–5s) • Thời lượng tối đa 45s',
    createdAt: 1700000000115,
    updatedAt: 1700000000115,
  },
];

export interface TitleTemplateAccessConfig {
  /** Admin permission: grants end users access to Pro Title Templates */
  userHasProAccess: boolean;
  /** Visual per-font access rules keyed by exact fontFamily name */
  fontAccessRules?: Record<string, FontAccessRule>;
  /** Fallback access scope for fonts without an explicit rule */
  defaultFontScope?: FontAudienceScope;
  /** Visual per-LUT access rules keyed by LUT id */
  lutAccessRules?: Record<string, ResourceAccessRule>;
  /** Fallback access scope for 3D Cube LUTs without an explicit rule */
  defaultLutScope?: AudienceScope;
  /** Visual per-Asset access rules keyed by BrandAssetItem id */
  assetAccessRules?: Record<string, ResourceAccessRule>;
  /** Fallback access scope for Brand Assets without an explicit rule */
  defaultAssetScope?: AudienceScope;
  /** Visual per-Title-Animation access rules keyed by preset id */
  titleAnimationAccessRules?: Record<string, ResourceAccessRule>;
  /** Fallback access scope for Title Animation presets without an explicit rule */
  defaultTitleAnimationScope?: AudienceScope;
  /** Ordered list of up to 9 LUT IDs configured in Admin Center for Simple Mode 3x3 Color Grading */
  simpleColorGradingLutIds?: string[];
  /** Custom visual or code-based Title Animation presets managed by Admin */
  customTitleAnimations?: CustomTitleAnimationPreset[];
  /** Admin visual parameter overrides applied on top of built-in Title Animation presets */
  titleAnimationOverrides?: Record<string, TitleAnimationVisualOverride>;
  /** IDs of built-in Title Animation presets disabled (hidden) by Admin */
  disabledTitleAnimationIds?: string[];
  /** IDs of built-in Title Animation presets deleted by Admin (can be restored anytime) */
  deletedTitleAnimationIds?: string[];
  /** Admin-created numeric Rhythm Sequencer profiles */
  rhythmProfiles?: RhythmProfileItem[];
  /** Per-template Home visibility overrides keyed by template/script id */
  homeTemplateOverrides?: Record<string, boolean>;
  updatedAt: number;
}

export const DEFAULT_TITLE_TEMPLATE_ACCESS: TitleTemplateAccessConfig = {
  userHasProAccess: false,
  fontAccessRules: {},
  defaultFontScope: 'all',
  lutAccessRules: {},
  defaultLutScope: 'all',
  assetAccessRules: {},
  defaultAssetScope: 'all',
  titleAnimationAccessRules: {},
  defaultTitleAnimationScope: 'all',
  simpleColorGradingLutIds: undefined,
  customTitleAnimations: [],
  titleAnimationOverrides: {},
  disabledTitleAnimationIds: [],
  deletedTitleAnimationIds: [],
  rhythmProfiles: DEFAULT_RHYTHM_PROFILES.map((p) => ({ ...p })),
  homeTemplateOverrides: {},
  updatedAt: 0,
};

export type StartupSplashMediaKind = 'none' | 'image' | 'video';
export type StartupSplashLayoutMode = 'fullscreen_overlay' | 'center_card' | 'split';

export type SplashElementKind =
  | 'text'
  | 'image'
  | 'shape'
  | 'icon'
  | 'progress'
  | 'skip_button';

export type SplashShapeStyle =
  | 'rect'
  | 'rounded'
  | 'circle'
  | 'line'
  | 'glass_card';

export interface SplashDesignElement {
  id: string;
  kind: SplashElementKind;
  name: string;
  visible: boolean;
  locked?: boolean;
  /** Center position in percentage (0..100) relative to stage */
  x: number;
  y: number;
  /** Width in percentage (2..100) relative to stage width */
  widthPct: number;
  /** Height in percentage (1..100) relative to stage height; optional for auto-height text/progress/button */
  heightPct?: number;
  rotation?: number; // -180..180 deg
  opacity: number; // 0..1

  // Text / Button / Progress label properties
  text?: string;
  fontFamily?: string;
  fontSize?: number; // Logical px at 1280px reference width
  fontWeight?: '400' | '500' | '600' | '700' | '800';
  textAlign?: 'left' | 'center' | 'right';
  letterSpacing?: number;
  lineHeight?: number;
  uppercase?: boolean;
  color?: string;

  // Box / Shape / Surface styling
  bgColor?: string;
  bgColorEnd?: string;
  bgOpacity?: number;
  borderColor?: string;
  borderWidth?: number;
  borderRadius?: number;
  paddingX?: number;
  paddingY?: number;
  blurPx?: number;
  shadow?: boolean;
  shapeStyle?: SplashShapeStyle;

  // Image properties
  brandAssetId?: string;
  imageDataUrl?: string;
  objectFit?: 'contain' | 'cover';

  // Icon properties
  iconId?: LowerThirdIconId;

  // Export screen layer plane ('front' floats over export blocks, 'behind' sits as background ornament)
  layerPlacement?: 'front' | 'behind';
  // Which export screen displays this element ('both' by default)
  exportScreenScope?: 'both' | 'setup' | 'exporting';
}

export type SplashDeviceMode = 'desktop' | 'tablet' | 'mobile';

export interface SplashElementTransform {
  x?: number;
  y?: number;
  widthPct?: number;
  heightPct?: number;
  fontSize?: number;
  rotation?: number;
  visible?: boolean;
  textAlign?: 'left' | 'center' | 'right';
}

export interface StartupSplashConfig {
  enabled: boolean;
  durationSec: number; // 1..15 seconds
  mediaKind: StartupSplashMediaKind;
  mediaBrandAssetId?: string;
  mediaFit: 'cover' | 'contain';
  mediaOpacity: number; // 0.1..1
  scrimOpacity?: number; // 0..0.95 darkening layer above background media
  badgeText: string;
  title: string;
  subtitle: string;
  infoText: string;
  footerText: string;
  layoutMode: StartupSplashLayoutMode;
  textAlign: 'center' | 'left';
  bgColor: string;
  bgColorEnd?: string;
  cardBgColor: string;
  accentColor: string;
  textColor: string;
  allowSkip: boolean;
  showProgressBar: boolean;
  designMode?: 'freeform' | 'legacy';
  elements?: SplashDesignElement[];
  deviceOverrides?: Partial<Record<'tablet' | 'mobile', Record<string, SplashElementTransform>>>;
  updatedAt?: number;
}

export function buildSplashElementsFromLegacy(
  cfg: Pick<
    StartupSplashConfig,
    | 'badgeText'
    | 'title'
    | 'subtitle'
    | 'infoText'
    | 'footerText'
    | 'layoutMode'
    | 'textAlign'
    | 'cardBgColor'
    | 'accentColor'
    | 'textColor'
    | 'allowSkip'
    | 'showProgressBar'
  >
): SplashDesignElement[] {
  const align = cfg.textAlign === 'left' ? 'left' : 'center';
  const elements: SplashDesignElement[] = [];

  if (cfg.layoutMode === 'center_card') {
    elements.push({
      id: 'el_card_bg',
      kind: 'shape',
      name: 'Khung thẻ trung tâm',
      visible: true,
      x: 50,
      y: 50,
      widthPct: 68,
      heightPct: 70,
      opacity: 1,
      shapeStyle: 'glass_card',
      bgColor: cfg.cardBgColor || '#14161B',
      bgOpacity: 0.9,
      borderColor: '#FFFFFF',
      borderWidth: 1,
      borderRadius: 20,
      blurPx: 14,
      shadow: true,
    });
  }

  elements.push({
    id: 'el_accent_line',
    kind: 'shape',
    name: 'Thanh nhấn vàng',
    visible: true,
    x: align === 'left' ? 18 : 50,
    y: 23,
    widthPct: 10,
    heightPct: 0.8,
    opacity: 0.95,
    shapeStyle: 'line',
    bgColor: cfg.accentColor || '#D4A359',
    bgOpacity: 1,
    borderRadius: 99,
  });

  if (cfg.badgeText.trim()) {
    elements.push({
      id: 'el_badge',
      kind: 'text',
      name: 'Nhãn thương hiệu',
      visible: true,
      x: align === 'left' ? 38 : 50,
      y: 30,
      widthPct: 54,
      opacity: 1,
      text: cfg.badgeText,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 15,
      fontWeight: '700',
      textAlign: align,
      letterSpacing: 3,
      lineHeight: 1.2,
      uppercase: true,
      color: cfg.accentColor || '#D4A359',
      bgOpacity: 0,
    });
  }

  if (cfg.title.trim()) {
    elements.push({
      id: 'el_title',
      kind: 'text',
      name: 'Tiêu đề chính',
      visible: true,
      x: align === 'left' ? 42 : 50,
      y: 41,
      widthPct: 64,
      opacity: 1,
      text: cfg.title,
      fontFamily: 'Outfit',
      fontSize: 48,
      fontWeight: '700',
      textAlign: align,
      letterSpacing: -0.5,
      lineHeight: 1.12,
      color: cfg.textColor || '#F5F5F7',
      bgOpacity: 0,
      shadow: true,
    });
  }

  if (cfg.subtitle.trim()) {
    elements.push({
      id: 'el_subtitle',
      kind: 'text',
      name: 'Phụ đề / Slogan',
      visible: true,
      x: align === 'left' ? 42 : 50,
      y: 53,
      widthPct: 60,
      opacity: 0.9,
      text: cfg.subtitle,
      fontFamily: 'Be Vietnam Pro',
      fontSize: 20,
      fontWeight: '500',
      textAlign: align,
      lineHeight: 1.35,
      color: cfg.textColor || '#F5F5F7',
      bgOpacity: 0,
    });
  }

  if (cfg.infoText.trim()) {
    elements.push({
      id: 'el_info',
      kind: 'text',
      name: 'Thông tin chi tiết',
      visible: true,
      x: align === 'left' ? 42 : 50,
      y: 64,
      widthPct: 58,
      opacity: 0.72,
      text: cfg.infoText,
      fontFamily: 'Be Vietnam Pro',
      fontSize: 14,
      fontWeight: '400',
      textAlign: align,
      lineHeight: 1.55,
      color: cfg.textColor || '#F5F5F7',
      bgOpacity: 0,
    });
  }

  if (cfg.showProgressBar) {
    elements.push({
      id: 'el_progress',
      kind: 'progress',
      name: 'Thanh đếm ngược',
      visible: true,
      x: 50,
      y: 77,
      widthPct: 44,
      opacity: 1,
      text: cfg.footerText || 'Đang chuẩn bị không gian làm việc...',
      fontFamily: 'Be Vietnam Pro',
      fontSize: 13,
      fontWeight: '500',
      color: cfg.textColor || '#F5F5F7',
      bgColor: cfg.accentColor || '#D4A359',
      bgOpacity: 0.2,
    });
  }

  if (cfg.allowSkip) {
    elements.push({
      id: 'el_skip_btn',
      kind: 'skip_button',
      name: 'Nút vào màn hình chính',
      visible: true,
      x: 50,
      y: 87,
      widthPct: 24,
      opacity: 1,
      text: 'Vào màn hình chính',
      fontFamily: 'Be Vietnam Pro',
      fontSize: 13,
      fontWeight: '600',
      color: cfg.textColor || '#F5F5F7',
      bgColor: '#1B1E25',
      bgOpacity: 0.85,
      borderColor: '#FFFFFF',
      borderWidth: 1,
      borderRadius: 12,
      paddingX: 18,
      paddingY: 10,
    });
  }

  return elements;
}

export const DEFAULT_STARTUP_SPLASH_CONFIG: StartupSplashConfig = {
  enabled: true,
  durationSec: 3.5,
  mediaKind: 'none',
  mediaFit: 'cover',
  mediaOpacity: 0.45,
  scrimOpacity: 0.55,
  badgeText: 'THIỆN LINH PLYWOOD',
  title: 'Thiện Linh Video Studio',
  subtitle: 'Nền tảng dựng video chuẩn nhận diện doanh nghiệp & nhà máy',
  infoText:
    'Tạo nhanh video từ mẫu dựng sẵn hoặc chỉnh sửa trực quan với kho Logo, Tiêu đề Lower-Third và màu sắc đồng bộ thương hiệu.',
  footerText: 'Đang chuẩn bị không gian làm việc...',
  layoutMode: 'fullscreen_overlay',
  textAlign: 'center',
  bgColor: '#0B0C0E',
  bgColorEnd: '#14171F',
  cardBgColor: '#14161B',
  accentColor: '#D4A359',
  textColor: '#F5F5F7',
  allowSkip: true,
  showProgressBar: true,
  designMode: 'freeform',
};

DEFAULT_STARTUP_SPLASH_CONFIG.elements = buildSplashElementsFromLegacy(
  DEFAULT_STARTUP_SPLASH_CONFIG
);

export function normalizeSplashElement(
  raw: Partial<SplashDesignElement>,
  fallbackIndex = 0
): SplashDesignElement {
  const kind: SplashElementKind =
    raw.kind === 'image' ||
    raw.kind === 'shape' ||
    raw.kind === 'icon' ||
    raw.kind === 'progress' ||
    raw.kind === 'skip_button'
      ? raw.kind
      : 'text';
  const num = (v: unknown, def: number, min: number, max: number) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
  };
  return {
    id: raw.id || `splash_el_${fallbackIndex}_${Date.now()}`,
    kind,
    name: raw.name || 'Đối tượng',
    visible: raw.visible !== false,
    locked: Boolean(raw.locked),
    x: num(raw.x, 50, 0, 100),
    y: num(raw.y, 50, 0, 100),
    widthPct: num(raw.widthPct, kind === 'icon' ? 8 : 36, 2, 100),
    heightPct:
      raw.heightPct !== undefined ? num(raw.heightPct, 16, 0.4, 100) : undefined,
    rotation: raw.rotation !== undefined ? num(raw.rotation, 0, -180, 180) : 0,
    opacity: num(raw.opacity, 1, 0.05, 1),
    text: raw.text,
    fontFamily: raw.fontFamily || 'Be Vietnam Pro',
    fontSize: raw.fontSize !== undefined ? num(raw.fontSize, 24, 10, 140) : undefined,
    fontWeight: raw.fontWeight || '600',
    textAlign:
      raw.textAlign === 'left' || raw.textAlign === 'right' ? raw.textAlign : 'center',
    letterSpacing:
      raw.letterSpacing !== undefined ? num(raw.letterSpacing, 0, -4, 24) : 0,
    lineHeight:
      raw.lineHeight !== undefined ? num(raw.lineHeight, 1.25, 0.8, 2.5) : 1.25,
    uppercase: Boolean(raw.uppercase),
    color: raw.color || '#F5F5F7',
    bgColor: raw.bgColor || '#14161B',
    bgColorEnd: raw.bgColorEnd,
    bgOpacity: raw.bgOpacity !== undefined ? num(raw.bgOpacity, 0.85, 0, 1) : 0,
    borderColor: raw.borderColor || '#FFFFFF',
    borderWidth:
      raw.borderWidth !== undefined ? num(raw.borderWidth, 0, 0, 16) : 0,
    borderRadius:
      raw.borderRadius !== undefined ? num(raw.borderRadius, 12, 0, 999) : 12,
    paddingX: raw.paddingX !== undefined ? num(raw.paddingX, 14, 0, 64) : 14,
    paddingY: raw.paddingY !== undefined ? num(raw.paddingY, 8, 0, 64) : 8,
    blurPx: raw.blurPx !== undefined ? num(raw.blurPx, 0, 0, 32) : 0,
    shadow: Boolean(raw.shadow),
    shapeStyle: raw.shapeStyle || 'rounded',
    brandAssetId: raw.brandAssetId,
    imageDataUrl: raw.imageDataUrl,
    objectFit: raw.objectFit === 'cover' ? 'cover' : 'contain',
    iconId: raw.iconId || 'award',
    layerPlacement: raw.layerPlacement === 'behind' ? 'behind' : 'front',
    exportScreenScope:
      raw.exportScreenScope === 'setup' || raw.exportScreenScope === 'exporting'
        ? raw.exportScreenScope
        : 'both',
  };
}

function normalizeDeviceOverridesMap(
  raw?: Partial<Record<'tablet' | 'mobile', Record<string, SplashElementTransform>>>
): StartupSplashConfig['deviceOverrides'] {
  if (!raw) return undefined;
  const clampNum = (v: unknown, min: number, max: number): number | undefined => {
    if (v === undefined || v === null) return undefined;
    const n = Number(v);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : undefined;
  };
  const result: NonNullable<StartupSplashConfig['deviceOverrides']> = {};
  (['tablet', 'mobile'] as const).forEach((dev) => {
    const devMap = raw[dev];
    if (!devMap || typeof devMap !== 'object') return;
    const cleaned: Record<string, SplashElementTransform> = {};
    for (const [elId, t] of Object.entries(devMap)) {
      if (!t || typeof t !== 'object') continue;
      const item: SplashElementTransform = {};
      const x = clampNum(t.x, 0, 100);
      const y = clampNum(t.y, 0, 100);
      const widthPct = clampNum(t.widthPct, 2, 100);
      const heightPct = clampNum(t.heightPct, 0.4, 100);
      const fontSize = clampNum(t.fontSize, 10, 140);
      const rotation = clampNum(t.rotation, -180, 180);
      if (x !== undefined) item.x = x;
      if (y !== undefined) item.y = y;
      if (widthPct !== undefined) item.widthPct = widthPct;
      if (heightPct !== undefined) item.heightPct = heightPct;
      if (fontSize !== undefined) item.fontSize = fontSize;
      if (rotation !== undefined) item.rotation = rotation;
      if (typeof t.visible === 'boolean') item.visible = t.visible;
      if (t.textAlign === 'left' || t.textAlign === 'center' || t.textAlign === 'right') {
        item.textAlign = t.textAlign;
      }
      if (Object.keys(item).length > 0) {
        cleaned[elId] = item;
      }
    }
    if (Object.keys(cleaned).length > 0) {
      result[dev] = cleaned;
    }
  });
  return Object.keys(result).length > 0 ? result : undefined;
}

export function normalizeStartupSplashConfig(
  raw?: Partial<StartupSplashConfig> | null
): StartupSplashConfig {
  const merged = {
    ...DEFAULT_STARTUP_SPLASH_CONFIG,
    ...(raw ?? {}),
  };
  const dur = Number(merged.durationSec);
  const clampedDur = Number.isFinite(dur) ? Math.min(15, Math.max(1, Math.round(dur * 2) / 2)) : 3.5;
  const op = Number(merged.mediaOpacity);
  const clampedOp = Number.isFinite(op) ? Math.min(1, Math.max(0.1, op)) : 0.45;
  const scrim = Number(merged.scrimOpacity);
  const clampedScrim = Number.isFinite(scrim) ? Math.min(0.95, Math.max(0, scrim)) : 0.55;
  const mediaKind: StartupSplashMediaKind =
    merged.mediaKind === 'image' || merged.mediaKind === 'video' ? merged.mediaKind : 'none';
  const layoutMode: StartupSplashLayoutMode =
    merged.layoutMode === 'center_card' || merged.layoutMode === 'split'
      ? merged.layoutMode
      : 'fullscreen_overlay';

  const normalizedElements = Array.isArray(raw?.elements)
    ? raw.elements.map((el, idx) => normalizeSplashElement(el, idx))
    : buildSplashElementsFromLegacy({
        badgeText: merged.badgeText,
        title: merged.title,
        subtitle: merged.subtitle,
        infoText: merged.infoText,
        footerText: merged.footerText,
        layoutMode,
        textAlign: merged.textAlign === 'left' ? 'left' : 'center',
        cardBgColor: merged.cardBgColor,
        accentColor: merged.accentColor,
        textColor: merged.textColor,
        allowSkip: merged.allowSkip,
        showProgressBar: merged.showProgressBar,
      });

  return {
    ...merged,
    durationSec: clampedDur,
    mediaKind,
    mediaOpacity: clampedOp,
    scrimOpacity: clampedScrim,
    mediaFit: merged.mediaFit === 'contain' ? 'contain' : 'cover',
    layoutMode,
    textAlign: merged.textAlign === 'left' ? 'left' : 'center',
    designMode: 'freeform',
    elements: normalizedElements,
    deviceOverrides: normalizeDeviceOverridesMap(raw?.deviceOverrides),
  };
}

const clampSplashVal = (val: number, min: number, max: number) =>
  Math.min(max, Math.max(min, val));

export function resolveSplashElementsForDevice(
  config: StartupSplashConfig,
  device: SplashDeviceMode
): SplashDesignElement[] {
  const baseElements = config.elements ?? [];
  if (device === 'desktop') {
    return baseElements.map((el) => ({ ...el }));
  }

  const overrides = config.deviceOverrides?.[device];

  if (device === 'tablet') {
    // 4:3 Tablet (~1024x768)
    return baseElements.map((el) => {
      const ov = overrides?.[el.id];
      const autoPatch: Partial<SplashDesignElement> = {};
      if (el.kind === 'text' || el.kind === 'progress') {
        autoPatch.widthPct = clampSplashVal(Math.round(el.widthPct * 1.15), el.widthPct, 88);
      } else if (el.kind === 'skip_button') {
        autoPatch.widthPct = clampSplashVal(Math.round(el.widthPct * 1.25), 32, 60);
      } else if (el.kind === 'shape' && el.shapeStyle === 'glass_card') {
        autoPatch.widthPct = clampSplashVal(Math.max(el.widthPct, 78), 60, 90);
      }
      return {
        ...el,
        ...autoPatch,
        ...(ov ?? {}),
      };
    });
  }

  // Mobile 9:16 (~540x960 portrait)
  const mobilePresetCoords: Record<string, SplashElementTransform> = {
    el_card_bg: { x: 50, y: 50, widthPct: 90, heightPct: 76 },
    el_accent_line: { x: 50, y: 18, widthPct: 18, heightPct: 0.6 },
    el_badge: { x: 50, y: 24, widthPct: 84, fontSize: 13 },
    el_title: { x: 50, y: 34, widthPct: 86, fontSize: 36 },
    el_subtitle: { x: 50, y: 47, widthPct: 84, fontSize: 17 },
    el_info: { x: 50, y: 60, widthPct: 84, fontSize: 13 },
    el_progress: { x: 50, y: 74, widthPct: 80, fontSize: 12 },
    el_skip_btn: { x: 50, y: 85, widthPct: 68, fontSize: 13 },
  };

  return baseElements.map((el) => {
    const ov = overrides?.[el.id];
    const preset = mobilePresetCoords[el.id];
    const autoPatch: Partial<SplashDesignElement> = preset
      ? { ...preset }
      : {
          x: Math.abs(el.x - 50) <= 16 ? 50 : clampSplashVal(el.x, 10, 90),
          widthPct:
            el.kind === 'text' || el.kind === 'progress'
              ? clampSplashVal(Math.round(el.widthPct * 1.45), 42, 88)
              : el.kind === 'skip_button'
              ? clampSplashVal(Math.round(el.widthPct * 2.1), 46, 76)
              : el.kind === 'image' || el.kind === 'icon'
              ? clampSplashVal(Math.round(el.widthPct * 1.55), 14, 72)
              : el.shapeStyle === 'line'
              ? clampSplashVal(Math.round(el.widthPct * 1.5), 10, 80)
              : clampSplashVal(Math.round(el.widthPct * 1.25), 24, 92),
          heightPct:
            el.heightPct !== undefined && (el.kind === 'image' || el.kind === 'icon')
              ? clampSplashVal(Math.round(el.heightPct * 0.72), 6, 48)
              : el.heightPct,
          fontSize:
            el.fontSize !== undefined
              ? clampSplashVal(
                  Math.round(el.fontSize * (el.fontSize >= 36 ? 0.78 : 0.9)),
                  11,
                  72
                )
              : undefined,
        };

    return {
      ...el,
      ...autoPatch,
      ...(ov ?? {}),
    };
  });
}

export function resolveExportCustomElementsForDevice(
  config: ExportScreenConfig,
  device: SplashDeviceMode
): SplashDesignElement[] {
  const baseElements = config.customElements ?? [];
  if (device === 'desktop') {
    return baseElements.map((el) => ({ ...el }));
  }

  const overrides = config.customDeviceOverrides?.[device];
  if (device === 'tablet') {
    return baseElements.map((el) => {
      const ov = overrides?.[el.id];
      return {
        ...el,
        ...(ov ?? {}),
      };
    });
  }

  // Mobile modal card is narrower (~320-350px vs ~490px desktop), scale widths gently
  return baseElements.map((el) => {
    const ov = overrides?.[el.id];
    const autoPatch: Partial<SplashDesignElement> = {
      widthPct:
        el.kind === 'image' || el.kind === 'icon'
          ? clampSplashVal(Math.round(el.widthPct * 1.15), 8, 92)
          : clampSplashVal(el.widthPct, 10, 94),
      fontSize:
        el.fontSize !== undefined
          ? clampSplashVal(Math.round(el.fontSize * 0.9), 10, 96)
          : undefined,
    };
    return {
      ...el,
      ...autoPatch,
      ...(ov ?? {}),
    };
  });
}

export interface BatchPresetAssetHint {
  choiceId: string;
  label: string;
  fileName?: string;
  driveFileId?: string;
  sourceScope?: 'library' | 'drive_folder';
  mediaType?: 'video' | 'image' | 'audio' | 'lut' | 'preset' | 'shared_default';
}

export interface BatchPresetTemplate {
  id: string;
  schema: 'thien-linh-batch-rhythm-preset';
  version: 1;
  name: string;
  description?: string;
  source: 'local' | 'drive' | 'imported';
  driveFileId?: string;
  driveModifiedTime?: string;
  createdAt: number;
  updatedAt: number;
  rhythmProfiles: RhythmProfileItem[];
  titleTemplateSnapshot?: TitleDesignTemplate;
  extraTitleTemplateSnapshots?: TitleDesignTemplate[];
  config: Omit<import('../music-sync/batchRhythmEngine').BatchRhythmConfig, 'selectedSourceIds'>;
  assetHints?: {
    intro?: BatchPresetAssetHint;
    outro?: BatchPresetAssetHint;
    music?: BatchPresetAssetHint;
    overlay?: BatchPresetAssetHint;
    lut?: BatchPresetAssetHint;
    titleTemplateName?: string;
  };
}

