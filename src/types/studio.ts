import type { CubeLutAsset } from './template';

export type AspectRatio = '16:9' | '9:16' | '4:5' | '1:1';

export type MediaType = 'video' | 'image' | 'audio';

export type TrackType = 'video' | 'overlay' | 'text' | 'audio' | 'adjustment';

export type ExtendedTrackKind =
  | 'video'
  | 'image'
  | 'text'
  | 'overlay'
  | 'audio'
  | 'music'
  | 'effects';

export type TransitionType =
  | 'none'
  | 'hard_cut'
  | 'fade'
  | 'fadeblack'
  | 'fadewhite'
  | 'dissolve'
  | 'wipe_left'
  | 'wipe_right'
  | 'wipeleft'
  | 'wiperight'
  | 'wipeup'
  | 'wipedown'
  | 'slide_left'
  | 'slide_right'
  | 'slideleft'
  | 'slideright'
  | 'slideup'
  | 'slidedown'
  | 'circleopen'
  | 'circleclose'
  | 'rectcrop'
  | 'distance'
  | 'radial'
  | 'horzopen'
  | 'horzclose'
  | 'vertopen'
  | 'vertclose'
  | 'smoothleft'
  | 'smoothright'
  | 'smoothup'
  | 'smoothdown'
  | 'pixelize'
  | 'diagtl'
  | 'diagtr'
  | 'diagbl'
  | 'diagbr'
  | 'hlslice'
  | 'hrslice'
  | 'vuslice'
  | 'vdslice'
  | 'squeezeh'
  | 'squeezev'
  | 'zoom_in'
  | 'zoomin'
  | 'blur'
  | 'coverleft'
  | 'coverright'
  | 'coverup'
  | 'coverdown'
  | 'revealleft'
  | 'revealright'
  | 'revealup'
  | 'revealdown';

export type TemplateEffectType =
  | 'none'
  | 'zoom_in'
  | 'zoom_out'
  | 'pan_left'
  | 'pan_right'
  | 'blur_in'
  | 'blur_out'
  | 'vignette'
  | 'pulse';

export interface EffectConfig {
  preset: TemplateEffectType;
  intensity: number; // 0..1
  speed?: number; // 0.2..3
}

export interface DuotoneConfig {
  enabled: boolean;
  shadowColor: string;
  highlightColor: string;
  intensity: number; // 0..1
  presetId?: string;
}

export interface ColorAdjustments {
  exposure: number; // -2..2
  contrast: number; // -1..1
  saturation: number; // -1..1
  temperature: number; // -1..1 (cool..warm)
  tint: number; // -1..1 (green..magenta)
  highlights: number; // -1..1
  shadows: number; // -1..1
  gamma: number; // 0.2..3 (default 1)
  duotone?: DuotoneConfig;
}

export interface LutReference {
  lutId: string;
  enabled: boolean;
  intensity: number; // 0..1
}

export interface ClipCrop {
  top: number; // 0..0.45 fraction
  right: number; // 0..0.45 fraction
  bottom: number; // 0..0.45 fraction
  left: number; // 0..0.45 fraction
}

export type AudioRole =
  | 'bgm'
  | 'intro_sfx'
  | 'outro_sfx'
  | 'sfx'
  | 'transition_sfx'
  | 'voice';

export type TextAlignment = 'left' | 'center' | 'right';

export type TextPresetId =
  | 'main_title'
  | 'subtitle'
  | 'production_note'
  | 'product_info'
  | 'contact_info'
  | 'custom';

export interface MediaAsset {
  id: string;
  name: string;
  type: MediaType;
  mimeType: string;
  size: number; // bytes
  duration: number; // seconds (for image, default 5)
  width?: number;
  height?: number;
  fps?: number;
  isVfr?: boolean;
  hasAudio?: boolean;
  thumbnailUrl?: string;
  waveformPeaks?: number[]; // normalized 0..1 for audio display
  objectUrl: string;
  blob?: Blob;
  createdAt: number;
  isBrandAsset?: boolean;
}

export interface VideoFitMode {
  fit: 'contain' | 'cover' | 'fit_width';
}

export interface ClipBase {
  id: string;
  trackId: string;
  type: TrackType;
  name: string;
  startTime: number; // position on timeline (seconds)
  duration: number; // duration on timeline (seconds)
  inPoint: number; // source trim start (seconds)
  outPoint: number; // source trim end (seconds)
  mediaId?: string; // reference to MediaAsset (optional for text clips or solid brand cards)
  locked?: boolean;
  templateSlotId?: string;
  templateSlotLabel?: string;
  templateComponentId?: string;
  batchAnchor?: {
    mode: 'after_intro' | 'before_outro' | 'absolute';
    offsetSec: number;
  };
}

export type SlowMotionMode = 'standard' | 'optical_flow';

export interface SlowMotionQualityReport {
  sourceFps: number;
  targetFps: number;
  isVfr: boolean;
  qualityScore: number; // 0..1
  ghostingRisk: 'low' | 'medium' | 'high';
  distortionRisk: 'low' | 'medium' | 'high';
  occlusionRatio: number; // 0..1
  sceneCutsDetected: number;
  recommendedMode: SlowMotionMode;
  warningMessage?: string;
  checkedAt: number;
}

export interface VideoClip extends ClipBase {
  type: 'video';
  volume: number; // 0..2 (1 = 100%)
  muted: boolean;
  fit: 'contain' | 'cover' | 'fit_width';
  transitionIn: TransitionType;
  transitionDuration: number; // seconds (0.3 - 1.5)
  transitionOut?: TransitionType;
  transitionOutDuration?: number;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  /** Optional solid/brand background color when no mediaId (used for intro/outro cards) */
  backgroundColor?: string;
  /** Repeat source from inPoint..outPoint if source clip is shorter than timeline duration */
  loop?: boolean;
  speed?: number; // 0.25..4 (default 1)
  slowMotionMode?: SlowMotionMode;
  slowMotionQuality?: SlowMotionQualityReport;
  x?: number; // center X % (default 50; dynamically clamped in cover mode)
  y?: number; // center Y % (default 50; dynamically clamped in cover mode)
  scale?: number; // zoom multiplier (default 1 = 100%)
  widthPercent?: number; // 10..500 (default 100)
  heightPercent?: number; // 10..500 (default 100)
  rotation?: number; // degrees -180..180 (default 0)
  opacity?: number; // 0..1 (default 1)
  crop?: ClipCrop;
  sourceWidth?: number;
  sourceHeight?: number;
  projectAspectRatio?: AspectRatio;
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effectPreset?: TemplateEffectType;
  effectConfig?: EffectConfig;
}

export type OverlayBlendMode =
  | 'source-over'
  | 'screen'
  | 'lighten'
  | 'overlay'
  | 'soft-light'
  | 'multiply';

export type ShapeGraphicKind = 'rect' | 'pill' | 'circle' | 'line' | 'frame' | 'badge';

export interface ShapeGraphicConfig {
  kind: ShapeGraphicKind;
  fillColor: string;
  fillOpacity: number; // 0..1
  strokeColor: string;
  strokeWidth: number; // 0..24 px
  borderRadius: number; // 0..120 px
}

export interface OverlayClip extends ClipBase {
  type: 'overlay';
  x: number; // center X in % (0..100)
  y: number; // center Y in % (0..100)
  scale: number; // width as % of canvas width (5..100)
  opacity: number; // 0..1
  blendMode?: OverlayBlendMode;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  keepFullDuration?: boolean;
  rotation?: number;
  widthPercent?: number;
  heightPercent?: number;
  crop?: ClipCrop;
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effectPreset?: TemplateEffectType;
  effectConfig?: EffectConfig;
  transitionIn?: TransitionType;
  transitionDuration?: number;
  transitionOut?: TransitionType;
  transitionOutDuration?: number;
  shapeConfig?: ShapeGraphicConfig;
}

export type LowerThirdIconId =
  | 'award'
  | 'building'
  | 'shield'
  | 'star'
  | 'phone'
  | 'map_pin'
  | 'layers'
  | 'sparkles'
  | 'check'
  | 'play'
  | 'flame'
  | 'tag'
  // Office
  | 'briefcase'
  | 'file_text'
  | 'clipboard'
  | 'calendar'
  | 'mail'
  | 'printer'
  | 'folder'
  | 'paperclip'
  // Home
  | 'home'
  | 'sofa'
  | 'bed'
  | 'key'
  | 'lamp'
  | 'trees'
  | 'door'
  // Business & Brand
  | 'factory'
  | 'warehouse'
  | 'store'
  | 'handshake'
  | 'trending_up'
  | 'truck'
  | 'package'
  | 'users'
  | 'globe'
  | 'clock'
  | 'wrench'
  | 'qr_code';

export interface TextStrokeLayer {
  id: string;
  enabled: boolean;
  color: string;
  width: number; // px at 1080p (0.5..40)
  gap?: number; // px at 1080p distance/gap from text or inner stroke (0..24)
  opacity?: number; // 0..1 (default 1)
}

export interface TextShadowConfig {
  enabled: boolean;
  color: string;
  opacity: number; // 0..1
  blur: number; // px at 1080p (0..40)
  offsetX: number; // px at 1080p (-30..30)
  offsetY: number; // px at 1080p (-30..30)
}

export interface LowerThirdLine {
  id: string;
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700' | '800';
  italic?: boolean;
  uppercase?: boolean;
  letterSpacing?: number; // px at 1080p (-2..12)
  color: string;
  textAlign?: TextAlignment;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
  titleAnimation?: TitleAnimationConfig;
  lineBackgroundColor?: string;
  lineBackgroundOpacity?: number; // 0..1
  linePaddingX?: number;
  linePaddingY?: number;
  lineRadius?: number;
  /** Direct canvas drag offset in 1080p px relative to auto-layout position or clip center when independent */
  offsetX?: number;
  offsetY?: number;
  rotation?: number; // degrees -180..180
  opacity?: number; // 0..1
  hidden?: boolean;
  locked?: boolean;
  /** When true, line position & wrap width are anchored independently from card/siblings */
  independent?: boolean;
  /** Independent line box wrap width in 1080p px */
  customMaxWidth?: number;
  /** Photoshop-style layer link toggle */
  linked?: boolean;
}

export interface LowerThirdAccentBar {
  id?: string;
  name?: string;
  enabled: boolean;
  position: 'left' | 'bottom' | 'top' | 'right';
  color: string;
  secondaryColor?: string;
  thickness: number; // px at 1080p (2..40)
  radius: number;
  customLength?: number; // px at 1080p
  offsetX?: number;
  offsetY?: number;
  rotation?: number; // degrees -180..180
  opacity?: number; // 0..1
  hidden?: boolean;
  locked?: boolean;
  independent?: boolean;
  linked?: boolean;
}

export interface LowerThirdMediaSlot {
  id?: string;
  name?: string;
  kind: 'none' | 'png' | 'icon';
  position: 'left' | 'right' | 'top';
  size: number; // px at 1080p for icons/legacy slots
  width?: number; // px at 1080p for freeform image width (no narrow cap)
  height?: number; // px at 1080p for freeform image height
  gap: number; // px at 1080p (6..32)
  rounded: number; // 0..50 (%)
  bgColor?: string;
  bgOpacity?: number; // 0..1
  borderColor?: string;
  borderWidth?: number;
  opacity?: number; // 0..1
  pngBrandAssetId?: string;
  pngDataUrl?: string;
  pngName?: string;
  iconId?: LowerThirdIconId;
  iconColor?: string;
  offsetX?: number;
  offsetY?: number;
  rotation?: number; // degrees -180..180
  hidden?: boolean;
  locked?: boolean;
  independent?: boolean;
  linked?: boolean;
}

export interface LowerThirdCardItem {
  id: string;
  name?: string;
  width: number; // px at 1080p
  height: number; // px at 1080p
  offsetX: number; // px at 1080p from clip center
  offsetY: number; // px at 1080p from clip center
  rotation?: number; // degrees -180..180
  backgroundColor: string;
  backgroundOpacity: number; // 0..1
  secondaryBgColor?: string;
  borderColor?: string;
  borderWidth?: number;
  borderRadius: number;
  hidden?: boolean;
  locked?: boolean;
  linked?: boolean;
}

export type LowerThirdLayerGroup = 'bar' | 'media' | 'lines';

export interface LowerThirdConfig {
  presetId?: string;
  lines: LowerThirdLine[];
  accentBar: LowerThirdAccentBar;
  media: LowerThirdMediaSlot;
  paddingX: number;
  paddingY: number;
  lineGap: number;
  borderRadius: number;
  backgroundColor: string;
  backgroundOpacity: number;
  secondaryBgColor?: string;
  borderColor?: string;
  borderWidth?: number;
  cardHidden?: boolean;
  cardLocked?: boolean;
  cardRemoved?: boolean;
  cardWidth?: number; // explicit independent width in 1080p px
  cardHeight?: number; // explicit independent height in 1080p px
  cardOffsetX?: number; // independent X offset from clip center in 1080p px
  cardOffsetY?: number; // independent Y offset from clip center in 1080p px
  cardRotation?: number; // independent card rotation degrees -180..180
  cardLinked?: boolean;
  extraCards?: LowerThirdCardItem[];
  extraBars?: LowerThirdAccentBar[];
  extraMedia?: LowerThirdMediaSlot[];
  layerOrder?: LowerThirdLayerGroup[];
  /** Individual back-to-front layer order containing card, bar, media, extra IDs, and line IDs */
  itemLayerOrder?: string[];
}

export type SubtitleDisplayMode = 'sentence' | 'word' | 'karaoke';

export type SubtitleAnimation = 'none' | 'fade' | 'pop' | 'slide_up';

export interface CaptionWord {
  id: string;
  text: string;
  start: number; // timeline seconds
  end: number; // timeline seconds
  confidence: number | null;
  timestampMissing?: boolean;
}

export interface CaptionClipPayload {
  displayMode: SubtitleDisplayMode;
  words: CaptionWord[];
  highlightColor: string;
  highlightBgColor?: string;
  highlightScale?: number; // 1.0..1.35
  lineHeight?: number; // 1.15..1.9
  animation?: SubtitleAnimation;
  language?: string;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
}

export type BuiltInTitleAnimationPresetId =
  | 'none'
  | 'typewriter'
  | 'typewriter_cursor'
  | 'typewriter_block_cursor'
  | 'typewriter_underline_cursor'
  | 'cinematic_fade_in'
  | 'cinematic_fade_out'
  | 'fade_in_out'
  | 'letter_spacing_reveal'
  | 'blur_reveal'
  | 'cinema_tracking_focus'
  | 'slide_up'
  | 'slide_down'
  | 'slow_zoom_in'
  | 'bounce_pop'
  | 'popup_spring'
  | 'popup_3d_flip'
  | 'popup_elastic_drop'
  | 'wipe_reveal'
  | 'mask_wipe_up'
  | 'mask_split_center'
  | 'mask_diagonal_slash'
  | 'mask_iris_circle'
  | 'trimpath_underline'
  | 'trimpath_box'
  | 'trimpath_brackets'
  | 'tilt_swing'
  | 'float_wave'
  | 'glitch_snap'
  | 'kinetic_skew'
  | 'flash_pulse';

export type TitleAnimationPresetId = BuiltInTitleAnimationPresetId | (string & {});

export type TitleAnimationEasing =
  | 'linear'
  | 'ease_out_cubic'
  | 'ease_in_cubic'
  | 'ease_in_out_cubic'
  | 'ease_out_quart'
  | 'ease_out_expo'
  | 'ease_out_back'
  | 'spring';

export type TitleMaskMode =
  | 'none'
  | 'wipe_right'
  | 'wipe_left'
  | 'inset_up'
  | 'inset_down'
  | 'split_h'
  | 'split_v'
  | 'diagonal'
  | 'iris';

export type TitleCursorStyle = 'none' | 'bar' | 'block' | 'underscore';

export type TitleTrimPathMode =
  | 'none'
  | 'underline'
  | 'box'
  | 'brackets'
  | 'top_bottom';

export type TitleAnimationCategory =
  | 'mask'
  | 'popup'
  | 'typewriter'
  | 'trimpath'
  | 'motion'
  | 'fade'
  | 'custom';

export interface TitleAnimationConfig {
  preset: TitleAnimationPresetId;
  /** Delay from clip startTime (seconds, default 0) */
  startOffsetSec?: number;
  /** Entrance animation duration (seconds) */
  entranceDuration: number;
  /** Readable hold duration (seconds) */
  holdDuration?: number;
  /** Exit animation duration (seconds) */
  exitDuration: number;
  easing: TitleAnimationEasing;
  /** Optional explicit text anchor override (% 0..100) */
  positionX?: number;
  positionY?: number;
  /** Base opacity multiplier (0..1) */
  baseOpacity?: number;
  /** Optional starting/ending scale for zoom & popup presets */
  startScale?: number;
  endScale?: number;
  /** Overshoot spring intensity (0..0.45) for Popup/Spring motion */
  overshootAmount?: number;
  /** Max blur at entrance start (px @ 1080p) */
  maxBlurPx?: number;
  /** Max extra letter spacing at reveal start (px @ 1080p) */
  maxLetterSpacingPx?: number;
  /** Slide horizontal travel distance (% of canvas width, -40..40) */
  slideDistanceX?: number;
  /** Slide vertical travel distance (% of canvas height, -40..40) */
  slideDistancePct?: number;
  /** Entrance/swing rotation angle in degrees (-45..45) */
  rotationDeg?: number;
  /** Kinetic horizontal skew in degrees (-35..35) */
  skewXDeg?: number;
  /** Glow strength (0..1.5) and optional glow hex color */
  glowStrength?: number;
  glowColor?: string;
  /** Pro Masking parameters */
  maskMode?: TitleMaskMode;
  maskReverseExit?: boolean;
  /** Pro Typewriter & Blinking Cursor parameters */
  useTypewriter?: boolean;
  cursorStyle?: TitleCursorStyle;
  cursorBlinkHz?: number;
  cursorColor?: string;
  /** Pro After-Effects Trim Path vector stroke parameters */
  trimPathMode?: TitleTrimPathMode;
  trimPathColor?: string;
  trimPathWidthPx?: number;
  trimPathPaddingPx?: number;
  trimPathRadiusPx?: number;
  trimPathStartOffset?: number;
  /** Embedded Admin custom visual override / parameter bag */
  paramOverrideApplied?: boolean;
  /** Embedded Admin custom code definition for deterministic export & preview parity */
  customCode?: string;
  customCodeMode?: 'script' | 'keyframes';
}

export type TitleTextRole =
  | 'main_title'
  | 'secondary_title'
  | 'brand_info'
  | 'subtitle'
  | 'other';

export interface TextClip extends ClipBase {
  type: 'text';
  text: string;
  presetId: TextPresetId;
  textRole?: TitleTextRole;
  fontFamily: string;
  fontSize: number; // base font size relative to 1080p height (e.g. 48)
  color: string;
  textAlign: TextAlignment;
  x: number; // center X in % (0..100)
  y: number; // center Y in % (0..100)
  maxWidthPercent: number; // 20..95
  backgroundColor: string;
  backgroundOpacity: number; // 0..1
  opacity: number; // 0..1
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  fontWeight: '400' | '500' | '600' | '700' | '800';
  scale?: number;
  rotation?: number;
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
  lowerThird?: LowerThirdConfig;
  captionData?: CaptionClipPayload;
  titleAnimation?: TitleAnimationConfig;
  motionTitle?: import('../motion-title-studio/types').MotionTitleClipPayload;
  effectPreset?: TemplateEffectType;
  effectConfig?: EffectConfig;
  transitionIn?: TransitionType;
  transitionDuration?: number;
  transitionOut?: TransitionType;
  transitionOutDuration?: number;
}

export interface AudioClip extends ClipBase {
  type: 'audio';
  volume: number; // 0..2
  muted: boolean;
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  gain?: number; // 0..2.5 multiplier (default 1)
  loop?: boolean;
  duckingEnabled?: boolean;
  duckingAmount?: number; // 0..0.9 (fraction to duck BGM when voice/SFX active)
  audioRole?: AudioRole;
}

export interface AdjustmentClip extends ClipBase {
  type: 'adjustment';
  opacity: number; // 0..1 master strength
  fadeIn: number; // seconds
  fadeOut: number; // seconds
  gaussianBlur: number; // 0..40 px at 1080p reference resolution
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effectPreset?: TemplateEffectType;
  effectConfig?: EffectConfig;
  /** true (mặc định): áp dụng cho cả lớp Chữ / Phụ đề giống Premiere Pro; false: chỉ Video & Overlay */
  affectText?: boolean;
}

export type TimelineClip = VideoClip | OverlayClip | TextClip | AudioClip | AdjustmentClip;

export interface TimelineTrack {
  id: string;
  type: TrackType;
  label: string;
  muted?: boolean;
  locked?: boolean;
  visible?: boolean;
  kind?: ExtendedTrackKind;
}

export interface BrandKitColor {
  id: string;
  name: string;
  hex: string;
}

export interface BrandTitleTemplate {
  id: TextPresetId;
  label: string;
  sampleText: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: '400' | '500' | '600' | '700';
  color: string;
  backgroundColor: string;
  backgroundOpacity: number;
  textAlign: TextAlignment;
  x: number;
  y: number;
}

export interface BrandKitConfig {
  companyName: string;
  tagline: string;
  hotline: string;
  website: string;
  address: string;
  logoMediaId?: string;
  colors: BrandKitColor[];
  fonts: string[];
  titleTemplates: BrandTitleTemplate[];
}

export interface ProjectSequence {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  fps: number;
  resolution: { width: number; height: number };
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  source?: 'manual' | 'music_sync' | 'rhythm_sequence' | 'template';
  createdAt: number;
  updatedAt: number;
}

export interface ProjectState {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  fps: number;
  resolution: { width: number; height: number };
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  sequences?: ProjectSequence[];
  activeSequenceId?: string;
  sourceTemplateId?: string;
  sourceTemplateName?: string;
  globalColor?: {
    adjustments?: ColorAdjustments;
    lut?: LutReference;
  };
  customLuts?: CubeLutAsset[];
  updatedAt: number;
  createdAt: number;
}

export interface StoredProjectSummary {
  id: string;
  name: string;
  aspectRatio: AspectRatio;
  clipCount: number;
  mediaCount: number;
  duration: number;
  updatedAt: number;
  createdAt: number;
}

export interface ExportProgressState {
  status:
    | 'idle'
    | 'preparing'
    | 'loading_ffmpeg'
    | 'encoding'
    | 'finalizing'
    | 'done'
    | 'error'
    | 'cancelled';
  percent: number;
  stageLabel: string;
  errorMessage?: string;
  outputUrl?: string;
  outputBlob?: Blob;
  outputFilename?: string;
  elapsedMs?: number;
}
