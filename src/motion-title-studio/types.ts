import type { MotionTemplateDefinition } from '../motion-studio/types';
import type {
  BatchDisplayMode,
  MotionAssetType,
  SlotImageFitMode,
  UniversalBatchGovernance,
  UniversalDisplayModeConfig,
  UniversalEditablePropertiesConfig,
  UniversalImageSlot,
  UniversalTextSlot,
} from '../unified-motion/motionSlotTypes';

export type {
  BatchDisplayMode,
  MotionAssetType,
  SlotImageFitMode,
  UniversalBatchGovernance,
  UniversalDisplayModeConfig,
  UniversalEditablePropertiesConfig,
  UniversalImageSlot,
  UniversalTextSlot,
};

export type MotionTitleCategory =
  // 8 Opening Title Themes (Parts 2 & 9)
  | 'documentary'
  | 'drama'
  | 'advertising'
  | 'romantic'
  | 'experimental'
  | 'editorial'
  | 'retro'
  | 'industrial'
  // Legacy categories preserved for 100% backward compatibility
  | 'lower_thirds'
  | 'title_sequences'
  | 'opening'
  | 'ending'
  | 'infographics_data'
  | 'quote_statement'
  | 'transitions_section'
  | 'callouts_labels';

export type OpeningTitleThemeId =
  | 'documentary'
  | 'drama'
  | 'advertising'
  | 'romantic'
  | 'experimental'
  | 'editorial'
  | 'retro'
  | 'industrial';

export type OpeningTitleRhythm = 'slow' | 'rhythmic' | 'impact' | 'experimental';

export type MotionFontClassification =
  | 'Serif'
  | 'Sans Serif'
  | 'Condensed'
  | 'Display'
  | 'Editorial'
  | 'Geometric'
  | 'Handwritten'
  | 'Decorative';

export type MotionTitleSubCategory =
  // Lower Thirds
  | 'Corporate'
  | 'Broadcast'
  | 'Minimal'
  | 'Editorial'
  | 'Technology'
  | 'Cinematic'
  // Title Sequences
  | 'Kinetic Typography'
  | 'Mask Reveal'
  | 'Split Screen'
  | 'Geometric'
  // Opening
  | 'Logo Reveal'
  | 'Geometric Assembly'
  | 'Typography Opening'
  | 'Cinematic Opening'
  | 'Corporate Identity'
  // Ending
  | 'Logo Closing'
  | 'Contact Information'
  | 'CTA'
  | 'Brand Signature'
  | 'Cinematic Ending'
  // Infographics & Data
  | 'KPI Counter'
  | 'Progress Metric'
  | 'Comparison Split'
  | 'Timeline Milestone'
  // Quote & Statement
  | 'Editorial Pull-Quote'
  | 'Manifesto Card'
  | 'Minimal Statement'
  // Transitions & Section
  | 'Chapter Divider'
  | 'Geometric Wipe'
  | 'Split Curtain'
  // Callouts & Labels
  | 'Pointer Callout'
  | 'Spec Tag'
  | 'Highlight Badge';

export type MotionDesignLanguage =
  | 'Corporate'
  | 'Broadcast'
  | 'Editorial'
  | 'Cinematic'
  | 'Minimal'
  | 'Luxury'
  | 'Technology'
  | 'Brutalist'
  | 'Sport'
  | 'Swiss Graphic Design'
  | 'Modern Typography'
  | 'Geometric'
  | 'Experimental';

export type MotionCompositionLayout =
  | 'Horizontal'
  | 'Vertical'
  | 'Diagonal'
  | 'Centered'
  | 'Asymmetric'
  | 'Split Screen'
  | 'Framed'
  | 'Full Screen'
  | 'Floating'
  | 'Stacked';

export type MotionQualityTier =
  | 'Essential'
  | 'Professional'
  | 'Advanced'
  | 'Signature';

export type MotionTemplateStatus =
  | 'draft'
  | 'testing'
  | 'in_review'
  | 'approved'
  | 'published'
  | 'archived';

export type MotionLegacyDisposition =
  | 'keep'
  | 'upgrade'
  | 'redesign'
  | 'remove';

export type MotionDirection =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'center'
  | 'radial'
  | 'diagonal'
  | 'none';

export type MotionTitlePresetAspectRatio = '16:9' | '9:16' | '1:1';
export type MotionTitleAspectRatio = MotionTitlePresetAspectRatio | 'custom';

export type MotionTitleLayerType =
  | 'text'
  | 'shape'
  | 'rect'
  | 'circle'
  | 'line'
  | 'svg_path'
  | 'logo'
  | 'image'
  | 'decorative'
  | 'group';

export type MotionEasingType =
  | 'linear'
  | 'easeIn'
  | 'easeOut'
  | 'easeInOut'
  | 'cubicBezier'
  | 'backIn'
  | 'backOut'
  | 'backInOut'
  | 'elasticIn'
  | 'elasticOut'
  | 'elasticInOut';

export type MotionTechnique =
  // Canonical 20 techniques
  | 'trim_path'
  | 'stroke_reveal'
  | 'mask_reveal'
  | 'linear_wipe'
  | 'radial_wipe'
  | 'stagger'
  | 'kinetic_typography'
  | 'tracking'
  | 'split_panel'
  | 'geometric_assembly'
  | 'geometric_collapse'
  | 'scale_overshoot'
  | 'rotation_reveal'
  | 'parallax'
  | 'light_sweep'
  | 'blur_reveal'
  | 'directional_motion'
  | 'path_motion'
  | 'shape_morph'
  | 'char_by_char'
  // Extended Opening Title techniques (Part 4)
  | 'typewriter'
  | 'split_text'
  | 'word_stagger'
  | 'line_reveal'
  | 'crop_reveal'
  | 'pop'
  | 'elastic'
  // Legacy aliases preserved for full backward compatibility
  | 'slide_reveal'
  | 'wipe'
  | 'stagger_type'
  | 'line_draw'
  | 'cinematic_fade';

export type MotionMaskMode =
  | 'none'
  | 'wipe_left'
  | 'wipe_right'
  | 'wipe_up'
  | 'wipe_down'
  | 'center_split_h'
  | 'center_split_v'
  | 'radial_iris'
  | 'radial_wipe'
  | 'box_reveal';

export type MotionHoldEffect =
  | 'none'
  | 'float'
  | 'pulse'
  | 'parallax_drift'
  | 'light_sweep'
  | 'orbit';

export type MotionShapePreset =
  | 'polygon'
  | 'diamond'
  | 'hexagon'
  | 'star'
  | 'chevron'
  | 'corner_brackets'
  | 'grid_dots'
  | 'ticks'
  | 'slash_bars'
  | 'pill_badge'
  | 'arrow_icon'
  | 'ring_ticks';

export type MotionKeyframeProperty =
  | 'x'
  | 'y'
  | 'scaleX'
  | 'scaleY'
  | 'rotation'
  | 'opacity'
  | 'blur'
  | 'tracking'
  | 'trimStart'
  | 'trimEnd'
  | 'trimOffset'
  | 'maskProgress'
  | 'morphProgress'
  | 'sweepProgress'
  | 'strokeWidth';

export interface MotionKeyframe {
  /** Normalized or seconds timestamp relative to layer start (0..layerTotalSec) */
  timeSec: number;
  property: MotionKeyframeProperty;
  value: number;
  easing?: MotionEasingType;
  bezier?: [number, number, number, number];
}

export interface MotionGradientStop {
  offset: number; // 0..1
  color: string;
}

export interface MotionGradientConfig {
  type: 'linear' | 'radial';
  angleDeg?: number;
  stops: MotionGradientStop[];
}

export interface MotionLayerStyle {
  fill?: string;
  fillOpacity?: number;
  gradient?: MotionGradientConfig;
  strokeColor?: string;
  strokeWidth?: number; // px @ 1080p ref
  strokeOpacity?: number;
  strokeDash?: number[];
  strokeCap?: 'butt' | 'round' | 'square';
  borderRadius?: number; // px @ 1080p ref
  blurPx?: number;
  opacity?: number; // 0..1
  shadowColor?: string;
  shadowBlur?: number;
  shadowOffsetX?: number;
  shadowOffsetY?: number;
  /** SVG Path string normalized in 0..100 viewBox space */
  pathData?: string;
  /** Built-in procedural shape / decorative preset */
  shapePreset?: MotionShapePreset;
  sides?: number; // For polygon/star
  /** Trim path config (0..1) */
  trimStart?: number;
  trimEnd?: number;
  trimOffset?: number;
  /** Light sweep config */
  lightSweep?: {
    enabled: boolean;
    color?: string;
    angleDeg?: number;
    widthPct?: number;
    opacity?: number;
  };
  /** Shape morph target */
  morphTarget?: {
    borderRadius?: number;
    widthScale?: number;
    heightScale?: number;
    sides?: number;
    rotationDeg?: number;
  };
  /** Image/Logo src (data URL or public path) & fit */
  imageSrc?: string;
  imageFit?: 'contain' | 'cover';
  /** Optional normalized crop inside image/logo frame */
  imageCrop?: {
    zoom?: number;
    panX?: number;
    panY?: number;
  };
  /** Optional key mapping this layer's fill/stroke/image to user editable slot */
  colorFieldKey?: string;
  strokeColorFieldKey?: string;
  imageFieldKey?: string;
}

export interface MotionTextStyle {
  text: string;
  fieldKey?: string;
  fontFamily: string;
  fontWeight: '400' | '500' | '600' | '700' | '800' | '900';
  fontSize: number; // px @ 1080p ref height
  lineHeight: number; // multiplier e.g. 1.2
  letterSpacingPx: number; // px @ 1080p ref
  textAlign: 'left' | 'center' | 'right';
  verticalAlign?: 'top' | 'middle' | 'bottom';
  textTransform?: 'none' | 'uppercase' | 'lowercase';
  maxChars?: number;
  autoWrap?: boolean;
  autoFit?: boolean;
  overflow?: 'clip' | 'ellipsis' | 'wrap';
  paddingX?: number;
  paddingY?: number;
  /** Staggered typography settings */
  staggerMode?: 'none' | 'char' | 'word' | 'line';
  staggerStepSec?: number;
  staggerOffsetX?: number; // % canvas width
  staggerOffsetY?: number; // % canvas height
  staggerScaleFrom?: number;
  staggerBlurFrom?: number;
  staggerOpacityFrom?: number;
  /** Optional text shadow / glow (Part 3) */
  textShadow?: {
    color: string;
    blur: number;
    offsetX: number;
    offsetY: number;
  };
  fontClassification?: MotionFontClassification;
}

export interface LayerCustomizationPresetOption {
  id: string;
  label: string;
  value: string;
}

export interface LayerCustomizationRule {
  editable: boolean;
  locked: boolean;
  allowTextEdit?: boolean;
  allowColorEdit?: boolean;
  allowFontEdit?: boolean;
  allowReposition?: boolean;
  allowResize?: boolean;
  allowHide?: boolean;
  allowAnimationPreset?: boolean;
  allowedFonts?: string[];
  allowedColors?: string[];
  minFontSize?: number;
  maxFontSize?: number;
  minDurationSec?: number;
  maxDurationSec?: number;
  minSpeed?: number;
  maxSpeed?: number;
  presetOptions?: LayerCustomizationPresetOption[];
  defaultValue?: string;
}

export interface MotionLayerAnimation {
  delaySec: number;
  inDuration: number;
  /** If autoHold is true, holdDuration stretches until templateDuration - outDuration - outLeadSec */
  holdDuration: number;
  autoHold?: boolean;
  outLeadSec?: number; // Early exit lead before template end
  outDuration: number;
  inEasing: MotionEasingType;
  inBezier?: [number, number, number, number];
  outEasing: MotionEasingType;
  outBezier?: [number, number, number, number];
  technique: MotionTechnique;
  /** Starting deltas during IN (interpolated to 0 at IN end) */
  fromX?: number; // % of canvas width
  fromY?: number; // % of canvas height
  fromScaleX?: number;
  fromScaleY?: number;
  fromRotation?: number; // deg
  fromOpacity?: number;
  fromBlur?: number;
  fromTracking?: number; // extra px @ 1080p
  fromTrimStart?: number;
  fromTrimEnd?: number;
  fromTrimOffset?: number;
  fromMorphProgress?: number;
  /** Exit deltas during OUT (interpolated from neutral to these values) */
  toX?: number;
  toY?: number;
  toScaleX?: number;
  toScaleY?: number;
  toRotation?: number;
  toOpacity?: number;
  toBlur?: number;
  toTracking?: number;
  toTrimStart?: number;
  toTrimEnd?: number;
  toTrimOffset?: number;
  toMorphProgress?: number;
  /** Curved path arc displacement during IN/OUT (% canvas height perpendicular/arc) */
  pathArcHeight?: number;
  /** Masking */
  maskMode?: MotionMaskMode;
  maskReverseOut?: boolean;
  /** Clip-path rectangular inset in layer local % (top, right, bottom, left) */
  clipInset?: { top?: number; right?: number; bottom?: number; left?: number };
  /** Hold subtle motion */
  holdMotion?: MotionHoldEffect;
  holdAmplitude?: number; // 0..2
  parallaxFactor?: number; // -1..1
  /** Explicit keyframe overrides */
  keyframes?: MotionKeyframe[];
}

export interface MotionLayerAspectOverride {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  fontSizeScale?: number;
  textAlign?: 'left' | 'center' | 'right';
  visible?: boolean;
}

export interface MotionTitleLayer {
  id: string;
  name: string;
  type: MotionTitleLayerType;
  zIndex: number;
  visible: boolean;
  locked: boolean;
  /** Optional parent group layer id */
  groupId?: string;
  /** Optional child layer ids when type === 'group' */
  childrenIds?: string[];
  /** Center position in % (0..100) */
  position: { x: number; y: number };
  /** Box dimensions in % of canvas (0..100) */
  size: { width: number; height: number };
  /** Normalized anchor point (0..1, default 0.5/0.5) */
  anchorPoint: { x: number; y: number };
  rotation?: number;
  style: MotionLayerStyle;
  textStyle?: MotionTextStyle;
  animation: MotionLayerAnimation;
  aspectOverrides?: Partial<Record<MotionTitleAspectRatio, MotionLayerAspectOverride>>;
  customizationRule?: LayerCustomizationRule;
}

export type MotionEditableFieldType = 'text' | 'textarea' | 'color' | 'logo' | 'image';

export interface MotionEditableField {
  key: string;
  label: string;
  type: MotionEditableFieldType;
  layerId?: string;
  maxLength?: number;
  placeholder?: string;
  defaultValue: string;
  helpText?: string;
}

export type MotionLockableGroup =
  | 'fontFamily'
  | 'colors'
  | 'position'
  | 'size'
  | 'animation'
  | 'duration'
  | 'background';

export interface MotionAnimationVariant {
  id: string;
  label: string;
  speedMultiplier: number; // e.g. 0.75, 1.0, 1.35
  inEasingOverride?: MotionEasingType;
  outEasingOverride?: MotionEasingType;
}

export type MotionTexturePreset =
  | 'film_grain'
  | 'paper_matte'
  | 'halftone'
  | 'dot_grid'
  | 'scanlines'
  | 'canvas_weave';

export interface MotionCanvasBackground {
  mode:
    | 'transparent'
    | 'solid'
    | 'linear_gradient'
    | 'radial_gradient'
    | 'texture'
    | 'image'
    | 'video';
  color?: string;
  secondaryColor?: string;
  angleDeg?: number;
  vignetteStrength?: number; // 0..1
  gridOverlayOpacity?: number; // 0..0.3
  texturePreset?: MotionTexturePreset;
  textureOpacity?: number; // 0..1
  imageSrc?: string;
  imageFit?: 'cover' | 'contain';
  imageBlurPx?: number;
  overlayColor?: string;
  overlayOpacity?: number; // 0..1
  videoSrc?: string;
}

export interface MotionTitleTemplateMetadata {
  designLanguage: MotionDesignLanguage;
  layoutType: MotionCompositionLayout;
  layerStructure: string;
  mainAnimation: string;
  secondaryAnimation: string;
  entryDirection: MotionDirection;
  exitDirection: MotionDirection;
  typographyStyle: string;
  motionRhythm: string;
  visualCharacter: string;
  qualityTier: MotionQualityTier;
}

export interface MotionTitleTemplate {
  id: string;
  name: string;
  category: MotionTitleCategory;
  subCategory: MotionTitleSubCategory | string;
  description: string;
  designConcept: string;
  /** Distinguish Opening Title library from legacy templates */
  templateDomain?: 'opening_title' | 'legacy_motion_title';
  rhythmPreset?: OpeningTitleRhythm;
  fontPairing?: {
    primaryFont: string;
    secondaryFont: string;
    label?: string;
  };
  /** Rich anti-duplication & design classification metadata */
  designLanguage?: MotionDesignLanguage;
  layoutType?: MotionCompositionLayout;
  layerStructure?: string;
  mainAnimation?: string;
  secondaryAnimation?: string;
  entryDirection?: MotionDirection;
  exitDirection?: MotionDirection;
  typographyStyle?: string;
  motionRhythm?: string;
  visualCharacter?: string;
  qualityTier?: MotionQualityTier;
  legacyDisposition?: MotionLegacyDisposition;
  legacyAuditNote?: string;
  batchTag?: string;
  isFavorite?: boolean;
  previewSeed: number;
  canvasDimensions: Record<MotionTitlePresetAspectRatio, { width: number; height: number }> & {
    custom?: { width: number; height: number };
  };
  customCanvasDimensions?: { width: number; height: number };
  supportedAspectRatios: MotionTitleAspectRatio[];
  allowCustomAspectRatio?: boolean;
  allowBackgroundChange?: boolean;
  safeAreaPct: number; // e.g. 5 or 6
  duration: number; // total seconds
  fps: number; // 30
  background: MotionCanvasBackground;
  layers: MotionTitleLayer[];
  userEditableFields: MotionEditableField[];
  adminLockedFields: Record<MotionLockableGroup, boolean>;
  allowedAnimationVariants: MotionAnimationVariant[];
  textSlots?: UniversalTextSlot[];
  imageSlots?: UniversalImageSlot[];
  editableProperties?: UniversalEditablePropertiesConfig;
  displayModeConfig?: UniversalDisplayModeConfig;
  batchGovernance?: UniversalBatchGovernance;
  isBuiltIn?: boolean;
  version: number;
  status: MotionTemplateStatus;
  createdAt: string;
  updatedAt: string;
}

export interface MotionUserLayerOverride {
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fill?: string;
  strokeColor?: string;
  visible?: boolean;
  x?: number;
  y?: number;
  durationMultiplier?: number;
}

export interface MotionTitleImageSlotRenderData {
  src: string;
  fitMode: SlotImageFitMode;
  crop: {
    zoom: number;
    panX: number;
    panY: number;
  };
}

export interface MotionTitleClipPayload {
  templateId: string;
  assetType?: MotionAssetType;
  /** Snapshot ensures deterministic export even if template catalog changes later */
  templateSnapshot: MotionTitleTemplate;
  motionGraphicSnapshot?: MotionTemplateDefinition;
  aspectRatio: MotionTitleAspectRatio;
  customDimensions?: { width: number; height: number };
  userValues: Record<string, string>;
  userColors?: Record<string, string>;
  userLogos?: Record<string, string>;
  textFontOverrides?: Record<string, string>;
  textColorOverrides?: Record<string, string>;
  textSizeOverrides?: Record<string, number>;
  imageSlotsData?: Record<string, MotionTitleImageSlotRenderData>;
  selectedVariantId?: string;
  userSpeedMultiplier?: number;
  userDurationSec?: number;
  userBackgroundOverride?: MotionCanvasBackground;
  userLayerOverrides?: Record<string, MotionUserLayerOverride>;
  forceTransparentBg?: boolean;
}

export interface MotionTitleVersionRecord {
  id: string;
  templateId: string;
  version: number;
  snapshot: MotionTitleTemplate;
  savedBy: string;
  note?: string;
  createdAt: string;
}
