import {
  MotionAudioConfig,
  MotionLogoConfig,
  MotionPhotoSlotConfig,
  MotionSceneConfig,
  MotionTemplateDefinition,
  MotionTemplateGroup,
} from '../motion-studio/types';
import {
  LayerCustomizationRule,
  MotionAnimationVariant,
  MotionCanvasBackground,
  MotionCompositionLayout,
  MotionDesignLanguage,
  MotionDirection,
  MotionEditableField,
  MotionKeyframe,
  MotionLayerAnimation,
  MotionLayerAspectOverride,
  MotionLayerStyle,
  MotionLockableGroup,
  MotionQualityTier,
  MotionTemplateStatus,
  MotionTextStyle,
  MotionTitleAspectRatio,
  MotionTitleCategory,
  MotionTitleLayer,
  MotionTitleLayerType,
  MotionTitlePresetAspectRatio,
  MotionTitleTemplate,
  OpeningTitleRhythm,
} from '../motion-title-studio/types';
import {
  BatchDisplayMode,
  MotionAssetType,
  SlotImageFitMode,
  UniversalBatchGovernance,
  UniversalDisplayModeConfig,
  UniversalEditablePropertiesConfig,
  UniversalImageSlot,
  UniversalTextSlot,
} from './motionSlotTypes';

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

export const UNIVERSAL_TEMPLATE_SCHEMA_VERSION = '2.0.0' as const;

export type UniversalTemplateDomain = 'motion_title' | 'motion_graphic';
export type UniversalTargetModule =
  | 'motion_title'
  | 'motion_graphic'
  | 'super_editor'
  | 'video_editor';

export type UniversalFeatureFlag =
  | 'layer_groups'
  | 'keyframes'
  | 'staggered_typography'
  | 'trim_path'
  | 'shape_morph'
  | 'light_sweep'
  | 'svg_path'
  | 'mask_reveal'
  | 'custom_fonts'
  | 'photo_slots'
  | 'threejs_3d'
  | 'audio_bed'
  | 'gradient_fills';

export interface UniversalTemplateMetadata {
  id: string;
  code: string;
  name: string;
  category: MotionTitleCategory | MotionTemplateGroup | string;
  subCategory: string;
  description: string;
  designConcept: string;
  designLanguage?: MotionDesignLanguage;
  layoutType?: MotionCompositionLayout;
  qualityTier?: MotionQualityTier;
  entryDirection?: MotionDirection;
  exitDirection?: MotionDirection;
  tags: string[];
  author: string;
  status: MotionTemplateStatus | 'active' | 'testing' | 'draft' | 'disabled';
  enabled: boolean;
  version: number;
  isBuiltIn?: boolean;
  isFavorite?: boolean;
  templateDomain?: 'opening_title' | 'legacy_motion_title';
  rhythmPreset?: OpeningTitleRhythm;
  fontPairing?: { primaryFont: string; secondaryFont: string; label?: string };
  allowCustomAspectRatio?: boolean;
  allowBackgroundChange?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UniversalTemplateCanvasConfig {
  defaultAspectRatio: MotionTitleAspectRatio;
  supportedAspectRatios: MotionTitleAspectRatio[];
  dimensions: Record<MotionTitlePresetAspectRatio, { width: number; height: number }> & {
    custom?: { width: number; height: number };
  };
  customDimensions?: { width: number; height: number };
  safeAreaPct: number;
}

export interface UniversalTemplateGroupRecord {
  id: string;
  name: string;
  childrenIds: string[];
  visible: boolean;
  locked: boolean;
}

export interface UniversalLayerRecord {
  id: string;
  name: string;
  type: MotionTitleLayerType;
  zIndex: number;
  visible: boolean;
  locked: boolean;
  groupId?: string;
  childrenIds?: string[];
  /** Editable field bindings if linked */
  editableFieldKey?: string;
  /** Layer spatial & visual properties */
  properties: {
    position: { x: number; y: number };
    size: { width: number; height: number };
    anchorPoint: { x: number; y: number };
    rotation: number;
    style: MotionLayerStyle;
    textStyle?: MotionTextStyle;
  };
  animation: MotionLayerAnimation;
  aspectOverrides?: Partial<Record<MotionTitleAspectRatio, MotionLayerAspectOverride>>;
  customizationRule?: LayerCustomizationRule;
}

export interface UniversalKeyframeTrack {
  layerId: string;
  keyframes: MotionKeyframe[];
}

export interface UniversalTemplateComposition {
  durationSec: number;
  minDurationSec?: number;
  maxDurationSec?: number;
  fps: number;
  background: MotionCanvasBackground;
  allowedAnimationVariants: MotionAnimationVariant[];
  /** Optional rich 2D/3D showcase scene config when kind === 'motion_graphic' */
  sceneConfig?: MotionSceneConfig;
  photoSlots?: MotionPhotoSlotConfig;
  logoConfig?: MotionLogoConfig;
  audioConfig?: MotionAudioConfig;
}

export interface UniversalTemplateAssetRef {
  id: string;
  kind: 'image' | 'logo' | 'photo' | 'audio';
  label: string;
  mimeType: string;
  /** Data URL or HTTP/public path */
  uri: string;
  /** Path inside .motionpack archive (e.g. assets/logo_1.png) */
  bundlePath?: string;
  layerId?: string;
  fieldKey?: string;
  sizeBytes?: number;
}

export interface UniversalTemplateFontRef {
  family: string;
  weights: string[];
  requiredByLayerIds: string[];
}

export interface UniversalMotionTemplate {
  schemaVersion: string;
  kind: UniversalTemplateDomain;
  assetType: MotionAssetType;
  metadata: UniversalTemplateMetadata;
  composition: UniversalTemplateComposition;
  canvas: UniversalTemplateCanvasConfig;
  aspectRatios: MotionTitleAspectRatio[];
  layers: UniversalLayerRecord[];
  groups: UniversalTemplateGroupRecord[];
  keyframes: UniversalKeyframeTrack[];
  animation: {
    variantCount: number;
    defaultVariantId?: string;
    techniques: string[];
  };
  easing: {
    presetsUsed: string[];
  };
  timing: {
    totalDurationSec: number;
    fps: number;
    canAdjustDuration: boolean;
  };
  editableFields: MotionEditableField[];
  textSlots: UniversalTextSlot[];
  imageSlots: UniversalImageSlot[];
  editableProperties: UniversalEditablePropertiesConfig;
  displayModeConfig: UniversalDisplayModeConfig;
  batchGovernance: UniversalBatchGovernance;
  lockedProperties: Record<MotionLockableGroup, boolean>;
  assets: UniversalTemplateAssetRef[];
  fonts: UniversalTemplateFontRef[];
  preview: {
    seed: number;
    thumbnailDataUrl?: string;
    bundlePreviewPath?: string;
  };
  compatibility: {
    minSchemaVersion: string;
    sourceModule: UniversalTemplateDomain;
    supportedModules: UniversalTargetModule[];
    featuresUsed: UniversalFeatureFlag[];
  };
  /** Preserves original domain payload for 100% lossless round-trip with existing engines */
  legacySnapshot?: {
    motionTitle?: MotionTitleTemplate;
    motionGraphic?: MotionTemplateDefinition;
  };
}

export interface CompatibilityIssue {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
  detail?: string;
}

export interface CompatibilityReport {
  valid: boolean;
  canImport: boolean;
  schemaVersion: string;
  migratedFromVersion?: string;
  sourceKind: UniversalTemplateDomain;
  targetModule: UniversalTargetModule;
  missingAssets: string[];
  missingFonts: string[];
  unsupportedFeatures: UniversalFeatureFlag[];
  issues: CompatibilityIssue[];
  summaryLabel: string;
}

export function universalLayerToMotionTitleLayer(layer: UniversalLayerRecord): MotionTitleLayer {
  return {
    id: layer.id,
    name: layer.name,
    type: layer.type,
    zIndex: layer.zIndex,
    visible: layer.visible,
    locked: layer.locked,
    groupId: layer.groupId,
    childrenIds: layer.childrenIds ? [...layer.childrenIds] : undefined,
    position: { ...layer.properties.position },
    size: { ...layer.properties.size },
    anchorPoint: { ...layer.properties.anchorPoint },
    rotation: layer.properties.rotation,
    style: JSON.parse(JSON.stringify(layer.properties.style)) as MotionLayerStyle,
    textStyle: layer.properties.textStyle
      ? (JSON.parse(JSON.stringify(layer.properties.textStyle)) as MotionTextStyle)
      : undefined,
    animation: JSON.parse(JSON.stringify(layer.animation)) as MotionLayerAnimation,
    aspectOverrides: layer.aspectOverrides
      ? (JSON.parse(JSON.stringify(layer.aspectOverrides)) as MotionTitleLayer['aspectOverrides'])
      : undefined,
    customizationRule: layer.customizationRule
      ? (JSON.parse(JSON.stringify(layer.customizationRule)) as LayerCustomizationRule)
      : undefined,
  };
}

export function motionTitleLayerToUniversalLayer(layer: MotionTitleLayer): UniversalLayerRecord {
  return {
    id: layer.id,
    name: layer.name,
    type: layer.type,
    zIndex: layer.zIndex,
    visible: layer.visible,
    locked: layer.locked,
    groupId: layer.groupId,
    childrenIds: layer.childrenIds ? [...layer.childrenIds] : undefined,
    editableFieldKey:
      layer.textStyle?.fieldKey ??
      layer.style.imageFieldKey ??
      layer.style.colorFieldKey,
    properties: {
      position: { ...layer.position },
      size: { ...layer.size },
      anchorPoint: { ...(layer.anchorPoint ?? { x: 0.5, y: 0.5 }) },
      rotation: layer.rotation ?? 0,
      style: JSON.parse(JSON.stringify(layer.style)) as MotionLayerStyle,
      textStyle: layer.textStyle
        ? (JSON.parse(JSON.stringify(layer.textStyle)) as MotionTextStyle)
        : undefined,
    },
    animation: JSON.parse(JSON.stringify(layer.animation)) as MotionLayerAnimation,
    aspectOverrides: layer.aspectOverrides
      ? (JSON.parse(JSON.stringify(layer.aspectOverrides)) as UniversalLayerRecord['aspectOverrides'])
      : undefined,
    customizationRule: layer.customizationRule
      ? (JSON.parse(JSON.stringify(layer.customizationRule)) as LayerCustomizationRule)
      : undefined,
  };
}
