export type MotionAssetType = 'title_animation' | 'motion_graphic';

export type BatchDisplayMode = 'insert' | 'overlay';

export type SlotImageFitMode = 'cover' | 'contain' | 'fit';

export interface UniversalTextSlot {
  id: string;
  fieldKey: string;
  layerId?: string;
  label: string;
  defaultText: string;
  contentType: 'title' | 'subtitle' | 'cta' | 'label' | 'body';
  fontFamily: string;
  fontSize: number;
  color: string;
  maxLength: number;
  textAlign: 'left' | 'center' | 'right';
  position: { x: number; y: number };
  editable: boolean;
  allowFontEdit: boolean;
  allowColorEdit: boolean;
  allowSizeEdit: boolean;
  required?: boolean;
}

export interface UniversalImageSlot {
  id: string;
  fieldKey: string;
  layerId?: string;
  /** 0-based index for photoSlots inside Motion Graphic */
  photoIndex?: number;
  kind: 'image' | 'logo' | 'photo';
  label: string;
  defaultSrc?: string;
  position: { x: number; y: number };
  size: { width: number; height: number };
  aspectRatio: string;
  fitMode: SlotImageFitMode;
  allowUpload: boolean;
  allowLibraryPick: boolean;
  maxFileSizeMb: number;
  editable: boolean;
  required: boolean;
}

export interface UniversalEditablePropertiesConfig {
  allowTextEdit: boolean;
  allowImageReplace: boolean;
  allowFontChange: boolean;
  allowTextSizeChange: boolean;
  allowColorChange: boolean;
  allowImageCrop: boolean;
  allowPositionChange: boolean;
  allowScaleChange: boolean;
  allowOpacityChange: boolean;
  allowDurationChange: boolean;
  allowSpeedChange: boolean;
  allowLayerReorder: boolean;
  allowAspectRatioOverride: boolean;
}

export interface UniversalDisplayModeConfig {
  defaultMode: BatchDisplayMode;
  allowedModes: BatchDisplayMode[];
  supportsAlpha: boolean;
}

export interface UniversalBatchGovernance {
  allowInBatch: boolean;
  version: number;
}

export const DEFAULT_EDITABLE_PROPERTIES: UniversalEditablePropertiesConfig = {
  allowTextEdit: true,
  allowImageReplace: true,
  allowFontChange: true,
  allowTextSizeChange: true,
  allowColorChange: true,
  allowImageCrop: true,
  allowPositionChange: true,
  allowScaleChange: true,
  allowOpacityChange: true,
  allowDurationChange: true,
  allowSpeedChange: true,
  allowLayerReorder: true,
  allowAspectRatioOverride: true,
};
