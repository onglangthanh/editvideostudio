import { AspectRatio } from '../types/studio';
import type {
  UniversalBatchGovernance,
  UniversalDisplayModeConfig,
  UniversalEditablePropertiesConfig,
  UniversalImageSlot,
  UniversalTextSlot,
} from '../unified-motion/motionSlotTypes';

export type MotionTemplateGroup =
  | 'carousel'
  | 'motion_graphics'
  | '3d_motion'
  | 'mixed_presentation';

export type MotionTemplateStatus = 'active' | 'testing' | 'draft' | 'disabled';

export type MotionRenderEngine = '2d' | '3d' | 'hybrid';

export type MotionAspectRatio = Extract<AspectRatio, '9:16' | '16:9' | '1:1'>;

export type MotionEasingType =
  | 'easeOutExpo'
  | 'easeInOutCubic'
  | 'easeOutQuart'
  | 'easeOutBack'
  | 'spring';

export type MotionTransitionType =
  | 'crossfade'
  | 'slide_wipe'
  | 'zoom_punch'
  | 'curtain_split'
  | 'orbital_sweep'
  | 'flip_turn';

export type MotionFrameStyle =
  | 'clean'
  | 'gold_bezel'
  | 'polaroid'
  | 'glass'
  | 'editorial_line';

export type MotionBackgroundStyle =
  | 'solid'
  | 'gradient'
  | 'radial_glow'
  | 'editorial_grid'
  | 'studio_stage';

export type MotionTextRole =
  | 'eyebrow'
  | 'headline'
  | 'subtitle'
  | 'cta'
  | 'tag'
  | 'badge';

export interface MotionPhotoSlotConfig {
  minCount: number;
  maxCount: number;
  recommendedCount: number;
  aspectHint: string;
  slotLabels?: string[];
}

export interface MotionTextFieldConfig {
  id: string;
  label: string;
  placeholder: string;
  defaultValue: string;
  locked: boolean;
  required?: boolean;
  maxLength: number;
  role: MotionTextRole;
  fontFamily: string;
  color: string;
  fontSizeScale?: number;
  fontWeight?: '400' | '500' | '600' | '700' | '800';
}

export interface MotionGraphicPrimitive {
  id: string;
  kind: 'line' | 'rect' | 'ring' | 'dot_grid' | 'badge_bar' | 'corner_ticks' | 'ribbon';
  xPercent: number;
  yPercent: number;
  widthPercent: number;
  heightPercent: number;
  rotationDeg: number;
  color: string;
  opacity: number;
  enterTimeSec: number;
  exitTimeSec?: number;
  motionStyle: 'slide_in' | 'scale_reveal' | 'rotate_slow' | 'pulse' | 'sweep';
}

export interface MotionCamera3DConfig {
  fov: number;
  radius: number;
  elevation: number;
  orbitSpeed: number;
  tiltDeg: number;
  autoRotate: boolean;
  focusZoom: number;
}

export interface MotionSceneConfig {
  archetype: string;
  renderEngine: MotionRenderEngine;
  background: {
    style: MotionBackgroundStyle;
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    textColor: string;
    subtleGrid?: boolean;
  };
  motion: {
    easing: MotionEasingType;
    pacing: 'calm' | 'balanced' | 'energetic';
    staggerSec: number;
    cameraDrift: number;
    photoMotion:
      | 'ken_burns'
      | 'orbit'
      | 'slide_stack'
      | 'kinetic_reveal'
      | 'split_parallax'
      | 'flip_3d';
    cardRadius: number;
    cardBorderWidth: number;
    cardShadow: number;
    frameStyle: MotionFrameStyle;
  };
  transition: {
    type: MotionTransitionType;
    durationSec: number;
  };
  camera3d?: MotionCamera3DConfig;
}

export interface MotionLogoConfig {
  enabled: boolean;
  allowedForUser: boolean;
  position: 'top_left' | 'top_right' | 'bottom_left' | 'bottom_right' | 'center_outro';
  scale: number;
  opacity: number;
}

export interface MotionAudioConfig {
  enabled: boolean;
  defaultAssetId?: string;
  defaultName?: string;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  allowUserChange: boolean;
}

export interface MotionExportConfig {
  defaultResolution: '720p' | '1080p';
  maxBitrateMbps: number;
  crf: number;
  pixelFormat: 'yuv420p';
  container: 'mp4';
}

export interface MotionTemplateDefinition {
  id: string;
  code: string;
  name: string;
  group: MotionTemplateGroup;
  description: string;
  status: MotionTemplateStatus;
  enabled: boolean;
  version: number;
  durationSec: number;
  fps: number;
  defaultAspectRatio: MotionAspectRatio;
  supportedAspectRatios: MotionAspectRatio[];
  photoSlots: MotionPhotoSlotConfig;
  textFields: MotionTextFieldConfig[];
  graphics: MotionGraphicPrimitive[];
  sceneConfig: MotionSceneConfig;
  logo: MotionLogoConfig;
  audio: MotionAudioConfig;
  exportConfig: MotionExportConfig;
  thumbnailDataUrl?: string;
  textSlots?: UniversalTextSlot[];
  imageSlots?: UniversalImageSlot[];
  editableProperties?: UniversalEditablePropertiesConfig;
  displayModeConfig?: UniversalDisplayModeConfig;
  batchGovernance?: UniversalBatchGovernance;
  sortOrder: number;
  isSystemCatalog?: boolean;
  createdAt: number;
  updatedAt: number;
  updatedBy?: string;
}

export interface MotionTemplateVersionSnapshot {
  id: string;
  templateId: string;
  version: number;
  note: string;
  createdBy: string;
  createdAt: number;
  snapshot: MotionTemplateDefinition;
}

export interface MotionValidationIssue {
  id: string;
  severity: 'error' | 'warning';
  code: string;
  message: string;
}

export interface MotionValidationResult {
  canPublish: boolean;
  errors: MotionValidationIssue[];
  warnings: MotionValidationIssue[];
}

export interface MotionUserPhotoInput {
  id: string;
  name: string;
  file?: File;
  objectUrl: string;
  width: number;
  height: number;
}

export interface MotionUserInputs {
  aspectRatio: MotionAspectRatio;
  photos: MotionUserPhotoInput[];
  textValues: Record<string, string>;
  logoAssetId?: string | null;
  useLogo: boolean;
  audioAssetId?: string | null;
  customAudioFile?: File | null;
  useAudio: boolean;
}

export interface MotionExportProgress {
  stage: 'preparing' | 'rendering' | 'encoding' | 'muxing' | 'done' | 'error';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export const MOTION_GROUP_META: Array<{
  id: MotionTemplateGroup;
  codePrefix: string;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'carousel',
    codePrefix: 'A',
    label: 'Carousel',
    subtitle: 'Ảnh trượt, xoay vòng, xếp lớp nhịp nhàng',
  },
  {
    id: 'motion_graphics',
    codePrefix: 'B',
    label: 'Motion Graphics',
    subtitle: 'Chữ động, hình khối, đường nét biên tập',
  },
  {
    id: '3d_motion',
    codePrefix: 'C',
    label: '3D Motion',
    subtitle: 'Không gian 3D Three.js, xoay, lật chiều sâu',
  },
  {
    id: 'mixed_presentation',
    codePrefix: 'D',
    label: 'Mixed Presentation',
    subtitle: 'Chia màn hình, kết hợp 2D + 3D đa lớp',
  },
];

export const MOTION_ASPECT_SPECS: Record<
  MotionAspectRatio,
  {
    label: string;
    res720: { width: number; height: number };
    res1080: { width: number; height: number };
  }
> = {
  '9:16': {
    label: 'Dọc 9:16',
    res720: { width: 720, height: 1280 },
    res1080: { width: 1080, height: 1920 },
  },
  '16:9': {
    label: 'Ngang 16:9',
    res720: { width: 1280, height: 720 },
    res1080: { width: 1920, height: 1080 },
  },
  '1:1': {
    label: 'Vuông 1:1',
    res720: { width: 720, height: 720 },
    res1080: { width: 1080, height: 1080 },
  },
};

export function normalizeMotionTemplate(
  raw: Partial<MotionTemplateDefinition> & { id: string }
): MotionTemplateDefinition {
  const now = Date.now();
  const group: MotionTemplateGroup =
    raw.group === 'carousel' ||
    raw.group === 'motion_graphics' ||
    raw.group === '3d_motion' ||
    raw.group === 'mixed_presentation'
      ? raw.group
      : 'carousel';

  const status: MotionTemplateStatus =
    raw.status === 'active' ||
    raw.status === 'testing' ||
    raw.status === 'draft' ||
    raw.status === 'disabled'
      ? raw.status
      : 'draft';

  const supportedRatios: MotionAspectRatio[] =
    Array.isArray(raw.supportedAspectRatios) && raw.supportedAspectRatios.length > 0
      ? raw.supportedAspectRatios.filter(
          (r): r is MotionAspectRatio => r === '9:16' || r === '16:9' || r === '1:1'
        )
      : ['9:16', '16:9', '1:1'];

  const defaultRatio: MotionAspectRatio = supportedRatios.includes(
    raw.defaultAspectRatio as MotionAspectRatio
  )
    ? (raw.defaultAspectRatio as MotionAspectRatio)
    : supportedRatios[0] ?? '9:16';

  const minCount = Math.max(1, Math.min(20, Math.round(raw.photoSlots?.minCount ?? 3)));
  const maxCount = Math.max(
    minCount,
    Math.min(24, Math.round(raw.photoSlots?.maxCount ?? Math.max(6, minCount)))
  );
  const recommendedCount = Math.max(
    minCount,
    Math.min(maxCount, Math.round(raw.photoSlots?.recommendedCount ?? minCount))
  );

  return {
    id: raw.id,
    code: String(raw.code || raw.id).trim(),
    name: String(raw.name || raw.id).trim(),
    group,
    description: String(raw.description || '').trim(),
    status,
    enabled: status === 'active' ? Boolean(raw.enabled) : false,
    version: Math.max(1, Math.round(raw.version ?? 1)),
    durationSec: Math.max(4, Math.min(60, Number(raw.durationSec ?? 12))),
    fps: raw.fps === 24 || raw.fps === 60 ? raw.fps : 30,
    defaultAspectRatio: defaultRatio,
    supportedAspectRatios: supportedRatios.length > 0 ? supportedRatios : ['9:16', '16:9', '1:1'],
    photoSlots: {
      minCount,
      maxCount,
      recommendedCount,
      aspectHint: raw.photoSlots?.aspectHint || 'Ảnh rõ nét, ưu tiên độ phân giải >= 1080px',
      slotLabels: Array.isArray(raw.photoSlots?.slotLabels) ? raw.photoSlots.slotLabels : undefined,
    },
    textFields: Array.isArray(raw.textFields) ? raw.textFields : [],
    graphics: Array.isArray(raw.graphics) ? raw.graphics : [],
    sceneConfig: {
      archetype: raw.sceneConfig?.archetype || 'infinite_gallery',
      renderEngine:
        raw.sceneConfig?.renderEngine === '3d' || raw.sceneConfig?.renderEngine === 'hybrid'
          ? raw.sceneConfig.renderEngine
          : '2d',
      background: {
        style: raw.sceneConfig?.background?.style || 'gradient',
        primaryColor: raw.sceneConfig?.background?.primaryColor || '#0B0C0E',
        secondaryColor: raw.sceneConfig?.background?.secondaryColor || '#181B24',
        accentColor: raw.sceneConfig?.background?.accentColor || '#D4A359',
        textColor: raw.sceneConfig?.background?.textColor || '#F5F5F7',
        subtleGrid: Boolean(raw.sceneConfig?.background?.subtleGrid),
      },
      motion: {
        easing: raw.sceneConfig?.motion?.easing || 'easeOutExpo',
        pacing: raw.sceneConfig?.motion?.pacing || 'balanced',
        staggerSec: Math.max(0.05, Math.min(2.5, Number(raw.sceneConfig?.motion?.staggerSec ?? 0.35))),
        cameraDrift: Math.max(0, Math.min(1, Number(raw.sceneConfig?.motion?.cameraDrift ?? 0.35))),
        photoMotion: raw.sceneConfig?.motion?.photoMotion || 'ken_burns',
        cardRadius: Math.max(0, Math.min(48, Number(raw.sceneConfig?.motion?.cardRadius ?? 18))),
        cardBorderWidth: Math.max(0, Math.min(8, Number(raw.sceneConfig?.motion?.cardBorderWidth ?? 2))),
        cardShadow: Math.max(0, Math.min(1, Number(raw.sceneConfig?.motion?.cardShadow ?? 0.55))),
        frameStyle: raw.sceneConfig?.motion?.frameStyle || 'clean',
      },
      transition: {
        type: raw.sceneConfig?.transition?.type || 'crossfade',
        durationSec: Math.max(0.2, Math.min(2, Number(raw.sceneConfig?.transition?.durationSec ?? 0.55))),
      },
      camera3d: raw.sceneConfig?.camera3d,
    },
    logo: {
      enabled: raw.logo?.enabled ?? true,
      allowedForUser: raw.logo?.allowedForUser ?? true,
      position: raw.logo?.position || 'top_right',
      scale: Math.max(6, Math.min(30, Number(raw.logo?.scale ?? 13))),
      opacity: Math.max(0.1, Math.min(1, Number(raw.logo?.opacity ?? 0.9))),
    },
    audio: {
      enabled: raw.audio?.enabled ?? true,
      defaultAssetId: raw.audio?.defaultAssetId,
      defaultName: raw.audio?.defaultName,
      volume: Math.max(0, Math.min(1, Number(raw.audio?.volume ?? 0.78))),
      fadeInSec: Math.max(0, Math.min(3, Number(raw.audio?.fadeInSec ?? 0.5))),
      fadeOutSec: Math.max(0, Math.min(4, Number(raw.audio?.fadeOutSec ?? 1.0))),
      allowUserChange: raw.audio?.allowUserChange ?? true,
    },
    exportConfig: {
      defaultResolution: raw.exportConfig?.defaultResolution === '720p' ? '720p' : '1080p',
      maxBitrateMbps: Math.max(2, Math.min(20, Number(raw.exportConfig?.maxBitrateMbps ?? 8))),
      crf: Math.max(16, Math.min(28, Number(raw.exportConfig?.crf ?? 21))),
      pixelFormat: 'yuv420p',
      container: 'mp4',
    },
    thumbnailDataUrl: raw.thumbnailDataUrl || undefined,
    textSlots: Array.isArray(raw.textSlots) ? raw.textSlots : undefined,
    imageSlots: Array.isArray(raw.imageSlots) ? raw.imageSlots : undefined,
    editableProperties: raw.editableProperties,
    displayModeConfig: raw.displayModeConfig,
    batchGovernance: raw.batchGovernance,
    sortOrder: Math.max(1, Math.round(raw.sortOrder ?? 1)),
    isSystemCatalog: raw.isSystemCatalog,
    createdAt: Number(raw.createdAt || now),
    updatedAt: Number(raw.updatedAt || now),
    updatedBy: raw.updatedBy || 'Hệ thống Thiện Linh',
  };
}
