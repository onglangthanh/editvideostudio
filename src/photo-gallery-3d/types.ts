import { AspectRatio } from '../types/studio';

export type Gallery3DGroupId = 'cinematic' | 'corporate' | 'creative';

export type MontageGroupId =
  | 'montage_cinematic'
  | 'montage_dynamic'
  | 'montage_editorial'
  | 'montage_documentary'
  | 'montage_collage'
  | 'montage_experimental';

export type GalleryCatalogGroupId = Gallery3DGroupId | MontageGroupId;

export type Gallery3DTemplateId =
  | 'A1_infinite_tunnel'
  | 'A2_orbit_cinematic'
  | 'A3_floating_panels'
  | 'B1_corporate_wall'
  | 'B2_exhibition_room'
  | 'B3_corporate_journey'
  | 'C1_spiral_universe'
  | 'C2_dynamic_grid'
  | 'C3_floating_universe';

export type MontageTemplateId =
  // Group 01 – Cinematic Montage
  | 'M01_cinematic_flow'
  | 'M02_dramatic_impact'
  | 'M03_layered_cinema'
  | 'M04_widescreen_sequence'
  | 'M05_cinematic_rhythm'
  // Group 02 – Dynamic Montage
  | 'M06_split_screen_rush'
  | 'M07_multi_panel_flow'
  | 'M08_grid_explosion'
  | 'M09_kinetic_mosaic'
  | 'M10_rapid_photo_sequence'
  // Group 03 – Editorial & Magazine
  | 'M11_magazine_flip'
  | 'M12_editorial_layers'
  | 'M13_typography_dominance'
  | 'M14_asymmetric_editorial'
  | 'M15_luxury_editorial'
  // Group 04 – Film & Documentary
  | 'M16_film_strip_journey'
  | 'M17_contact_sheet'
  | 'M18_documentary_chapters'
  | 'M19_analog_memories'
  | 'M20_storyboard_flow'
  // Group 05 – Creative Collage
  | 'M21_paper_collage'
  | 'M22_cutout_motion'
  | 'M23_geometric_assembly'
  | 'M24_brutalist_chaos'
  | 'M25_scrapbook_motion'
  // Group 06 – Experimental Motion
  | 'M26_glitch_sequence'
  | 'M27_double_exposure'
  | 'M28_liquid_morph'
  | 'M29_fragmented_reality'
  | 'M30_dream_sequence';

export type AnyGalleryTemplateId = Gallery3DTemplateId | MontageTemplateId;

export type Gallery3DAspectRatio = Extract<AspectRatio, '16:9' | '9:16' | '1:1'>;

export type Gallery3DCanvasMode = 'preset' | 'custom';

export type Gallery3DBackgroundMode = 'environment' | 'solid' | 'transparent';

export type Gallery3DOverlayZoneMode =
  | 'full'
  | 'left_focus'
  | 'right_focus'
  | 'top_band'
  | 'bottom_band';

export type Gallery3DExportFormat = 'mp4' | 'webm_alpha' | 'png_sequence';

export type AdaptiveLayoutGroup =
  | 'wide_banner'
  | 'landscape'
  | 'square'
  | 'portrait'
  | 'vertical_banner';

export interface GalleryCustomCanvasPreset {
  id: string;
  name: string;
  width: number;
  height: number;
  createdAt: number;
}

export interface SafeAreaWarning {
  id: string;
  severity: 'info' | 'warning';
  target: 'text' | 'logo' | 'media' | 'resolution';
  message: string;
}

export type Gallery3DPhotoFitMode = 'fit' | 'fill' | 'crop';

export type PhotoFramingDisplayMode =
  | 'auto'
  | 'fit'
  | 'fill'
  | 'crop'
  | 'pad_blur'
  | 'pad_color';

export type PanoramaFramingStrategy = 'auto' | 'preserve_wide' | 'focus_region';

export interface NormalizedCropRect {
  x: number; // 0..1 left
  y: number; // 0..1 top
  width: number; // 0..1 width
  height: number; // 0..1 height
}

export interface NormalizedFocalPoint {
  x: number; // 0..1 horizontal relative to original image
  y: number; // 0..1 vertical relative to original image
}

export interface PhotoFramingConfig {
  photoId: string;
  displayMode: PhotoFramingDisplayMode;
  cropRect: NormalizedCropRect;
  panX: number; // -1 .. 1
  panY: number; // -1 .. 1
  zoom: number; // 1.0 .. 3.0
  rotationDeg: number; // -180 .. 180
  focalPoint: NormalizedFocalPoint;
  paddingColor: string;
  panoramaStrategy: PanoramaFramingStrategy;
  focalAutoSuggested?: boolean;
}

export interface PhotoFramingStore {
  base: Record<string, PhotoFramingConfig>;
  perTemplate: Record<string, Record<string, PhotoFramingConfig>>;
}

export type Gallery3DTextBackdropStyle = 'glass' | 'metallic' | 'glow' | 'minimal';
export type Gallery3DLogoFrameStyle = 'none' | 'glass_medallion' | 'gold_plaque';
export type Gallery3DPerspectiveMode = 'template' | 'camera_follow';
export type Gallery3DElementTimingMode = 'always' | 'intro_outro' | 'intro' | 'outro';

export interface Gallery3DUploadedPhoto {
  id: string;
  name: string;
  mediaType?: 'image' | 'video';
  file?: File;
  objectUrl: string;
  posterUrl?: string;
  durationSec?: number;
  width: number;
  height: number;
  aspectRatio: number;
  orientation: 'landscape' | 'portrait' | 'square';
}

export interface Gallery3DConfig {
  // Optional active template ID for resolving per-template framing overrides consistently
  activeTemplateId?: AnyGalleryTemplateId;

  // Per-photo independent framing & focal point store (bound strictly to photoId)
  photoFramings?: PhotoFramingStore;

  // Basic parameters
  totalDurationSec: number;
  photoCountLimit: number; // 0 = use all uploaded photos
  aspectRatio: Gallery3DAspectRatio;
  canvasMode: Gallery3DCanvasMode;
  customWidth: number;
  customHeight: number;
  backgroundMode: Gallery3DBackgroundMode;
  safeAreaEnabled: boolean;
  safeAreaMarginPct: number; // 2 .. 15 (%)
  overlayZoneMode: Gallery3DOverlayZoneMode;
  motionSpeed: number; // 0.5 .. 2.0
  photoDensity: number; // 0.5 .. 1.8
  photoSpacing: number; // 0.5 .. 2.0
  photoScale: number; // 0.6 .. 1.6
  cameraMotionLevel: number; // 0.2 .. 1.8
  fitMode: Gallery3DPhotoFitMode;
  heroPhotoId: string | null;

  // Visual parameters
  backgroundColor: string;
  lightColor: string;
  lightIntensity: number; // 0.3 .. 2.5
  spaceDepth: number; // 0.5 .. 2.0
  backgroundBlur: number; // 0 .. 1
  glowLevel: number; // 0 .. 1.5
  particleDensity: number; // 0 .. 1.5
  reflectionLevel: number; // 0 .. 1.2

  // Montage & Editorial timeline/pacing parameters
  sceneDurationSec: number; // 0.5 .. 6.0
  holdTimeSec: number; // 0.1 .. 4.0
  transitionDurationSec: number; // 0.15 .. 2.0
  restPauseSec: number; // 0 .. 1.8
  heroTimingRatio: number; // 0.1 .. 0.9
  depthSubjectEmphasis: boolean;
  effectIntensity: number; // 0.2 .. 1.6

  // 3D / Editorial Text settings
  textEnabled: boolean;
  textTitle: string;
  textSubtitle: string;
  textFontFamily: string;
  textColor: string;
  textAccentColor: string;
  textBackdropStyle: Gallery3DTextBackdropStyle;
  textPerspectiveMode: Gallery3DPerspectiveMode;
  textTimingMode: Gallery3DElementTimingMode;
  textScale: number; // 0.5 .. 1.8
  textOpacity: number; // 0.1 .. 1.0
  textOffsetX: number; // -3.5 .. 3.5
  textOffsetY: number; // -2.5 .. 2.5
  textOffsetZ: number; // -3.5 .. 3.5
  textTiltDeg: number; // -45 .. 45
  textGlow: number; // 0 .. 1.5

  // 3D / Editorial Logo settings
  logoEnabled: boolean;
  logoSourceUrl: string | null;
  logoName: string;
  logoBrandAssetId: string | null;
  logoFrameStyle: Gallery3DLogoFrameStyle;
  logoPerspectiveMode: Gallery3DPerspectiveMode;
  logoTimingMode: Gallery3DElementTimingMode;
  logoScale: number; // 0.4 .. 2.0
  logoOpacity: number; // 0.1 .. 1.0
  logoOffsetX: number; // -3.5 .. 3.5
  logoOffsetY: number; // -2.5 .. 2.5
  logoOffsetZ: number; // -3.5 .. 3.5
  logoTiltDeg: number; // -45 .. 45
  logoGlow: number; // 0 .. 1.5
}

export type MontageCompositionKind =
  | 'cinematic_flow'
  | 'dramatic_impact'
  | 'layered_cinema'
  | 'widescreen_sequence'
  | 'cinematic_rhythm'
  | 'split_screen_rush'
  | 'multi_panel_flow'
  | 'grid_explosion'
  | 'kinetic_mosaic'
  | 'rapid_photo_sequence'
  | 'magazine_flip'
  | 'editorial_layers'
  | 'typography_dominance'
  | 'asymmetric_editorial'
  | 'luxury_editorial'
  | 'film_strip_journey'
  | 'contact_sheet'
  | 'documentary_chapters'
  | 'analog_memories'
  | 'storyboard_flow'
  | 'paper_collage'
  | 'cutout_motion'
  | 'geometric_assembly'
  | 'brutalist_chaos'
  | 'scrapbook_motion'
  | 'glitch_sequence'
  | 'double_exposure'
  | 'liquid_morph'
  | 'fragmented_reality'
  | 'dream_sequence';

export interface MontageTemplateBlueprint {
  composition: MontageCompositionKind;
  imagePlacement: {
    minPhotos: number;
    maxPhotos: number;
    recommendedCount: number;
    heroPlacement: 'climax' | 'opener' | 'centerpiece' | 'anchor';
    allowSimultaneousMultiPhoto: boolean;
    safeMarginRatio: number;
  };
  layerConfig: {
    backdropStyle:
      | 'obsidian_cinema'
      | 'ivory_editorial'
      | 'darkroom_proof'
      | 'kraft_craft'
      | 'warm_archive'
      | 'brutalist_grid'
      | 'experimental_void';
    hasPaperOrMatteTexture: boolean;
    cardShadowStrength: number;
    frameRadiusRatio: number;
  };
  cameraMovement: {
    curve: 'dolly_pan' | 'impact_zoom' | 'parallax_drift' | 'tracking_rail' | 'breath_float';
    zoomAmplitude: number;
    panAmplitude: number;
    rotationDriftDeg: number;
  };
  timeline: {
    cadencePattern: 'smooth' | 'triplet' | 'staccato' | 'breath' | 'burst' | 'chaptered';
    sceneDurationSec: number;
    holdTimeSec: number;
    transitionDurationSec: number;
    restPauseSec: number;
    heroTimingRatio: number;
  };
  transitionConfig: {
    style:
      | 'silk_dissolve'
      | 'shutter_punch'
      | 'curtain_wipe'
      | 'page_turn_curl'
      | 'sprocket_advance'
      | 'loupe_zoom'
      | 'shard_assemble'
      | 'tape_drop'
      | 'rgb_glitch'
      | 'luma_blend'
      | 'wave_morph'
      | 'prism_refract';
    easing: 'cubic' | 'expo' | 'spring' | 'linear_snap';
  };
  visualEffects: {
    filmGrain: number;
    vignette: number;
    chromaticAberration: number;
    lightLeak: number;
    halationGlow: number;
    scanlines: number;
  };
  typographyConfig: {
    showIndexCounter: boolean;
    showChapterBadge: boolean;
    editorialMasthead: boolean;
    labelPrefix: string;
    preferSerifTitle: boolean;
  };
  backgroundConfig: {
    primaryColor: string;
    secondaryColor: string;
    accentColor: string;
    inkColor: string;
  };
}

export interface Gallery3DTemplateDefinition {
  id: AnyGalleryTemplateId;
  engineKind: 'threejs_3d' | 'montage_2d';
  code: string;
  group: GalleryCatalogGroupId;
  name: string;
  shortTag: string;
  description: string;
  feeling: string;
  recommendedPhotoCount: number;
  minPhotoCount: number;
  maxPhotoCount: number;
  defaultConfig: Gallery3DConfig;
  montageBlueprint?: MontageTemplateBlueprint;
}

export interface Gallery3DGroupMeta {
  id: GalleryCatalogGroupId;
  code: string;
  name: string;
  subtitle: string;
  category: '3d_gallery' | 'montage';
}

export interface Gallery3DExportProgress {
  stage: 'preparing' | 'rendering' | 'encoding' | 'muxing' | 'done' | 'error';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export interface Gallery3DExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  durationSec: number;
  fps: number;
  format: Gallery3DExportFormat;
  transparent: boolean;
  pipelineUsed: 'webcodecs' | 'ffmpeg' | 'png_zip';
}

export interface IGalleryRenderEnginePrepareOptions {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  sharedHost?: any;
  highResTextures?: boolean;
  maxTextureSideOverride?: number;
  pixelRatioOverride?: number;
  forExport?: boolean;
}

export interface PhotoPresentationWindow {
  photoId: string;
  focusTimeSec: number;
  startTimeSec: number;
  endTimeSec: number;
}

export interface IGalleryRenderEngine {
  readonly domElement: HTMLCanvasElement | null;
  readonly available: boolean;
  prepare(
    templateId: AnyGalleryTemplateId,
    photos: Gallery3DUploadedPhoto[],
    config: Gallery3DConfig,
    width: number,
    height: number,
    options?: IGalleryRenderEnginePrepareOptions
  ): Promise<boolean>;
  prepareFrameForExport(timeSec: number): Promise<void>;
  renderAtTime(timeSec: number, isPlaying?: boolean, forceSeek?: boolean): void;
  renderAtTimeWithInspection?: (
    timeSec: number,
    yawDeg: number,
    pitchDeg: number,
    zoomOffset: number
  ) => void;
  getPhotoPresentationWindow?: (photoId: string) => PhotoPresentationWindow | null;
  updateSinglePhotoFraming?: (
    photo: Gallery3DUploadedPhoto,
    config: Gallery3DConfig
  ) => Promise<void>;
  refreshBrandTextures?: (config: Gallery3DConfig) => Promise<void>;
  updateOverlayConfig?: (config: Gallery3DConfig) => void;
  dispose(): void;
}

export const GALLERY_3D_ASPECT_SPECS: Record<
  Gallery3DAspectRatio,
  {
    label: string;
    preview: { width: number; height: number };
    res720: { width: number; height: number };
    res1080: { width: number; height: number };
  }
> = {
  '16:9': {
    label: '16:9 Ngang',
    preview: { width: 1280, height: 720 },
    res720: { width: 1280, height: 720 },
    res1080: { width: 1920, height: 1080 },
  },
  '9:16': {
    label: '9:16 Dọc',
    preview: { width: 720, height: 1280 },
    res720: { width: 720, height: 1280 },
    res1080: { width: 1080, height: 1920 },
  },
  '1:1': {
    label: '1:1 Vuông',
    preview: { width: 900, height: 900 },
    res720: { width: 720, height: 720 },
    res1080: { width: 1080, height: 1080 },
  },
};
