import type { VideoSample } from 'mediabunny';
import {
  AspectRatio,
  AudioRole,
  ClipCrop,
  ColorAdjustments,
  EffectConfig,
  LutReference,
  OverlayBlendMode,
  SlowMotionMode,
  TextClip,
  TransitionType,
} from '../types/studio';

export type ExportMode = 'fast' | 'balanced' | 'high';

export type ExportResolutionPreset = '720p' | '1080p' | '4k';

export type AccelerationMode =
  | 'hardware-preferred'
  | 'software-webcodecs'
  | 'ffmpeg-fallback';

export type ExportErrorCode =
  | 'INPUT_EXCEEDS_LIMIT'
  | 'WASM_MEMORY_FAILED'
  | 'UNSUPPORTED_CODEC'
  | 'DECODER_ERROR'
  | 'ENCODER_ERROR'
  | 'INSUFFICIENT_STORAGE'
  | 'EXPORT_CANCELLED'
  | 'UNKNOWN_ERROR';

export class ExportPipelineError extends Error {
  readonly code: ExportErrorCode;
  readonly recommendedResolution?: ExportResolutionPreset;
  readonly causeDetail?: string;

  constructor(
    code: ExportErrorCode,
    message: string,
    options?: {
      recommendedResolution?: ExportResolutionPreset;
      causeDetail?: string;
    }
  ) {
    super(message);
    this.name = 'ExportPipelineError';
    this.code = code;
    this.recommendedResolution = options?.recommendedResolution;
    this.causeDetail = options?.causeDetail;
  }
}

export interface ExportResolutionSpec {
  id: ExportResolutionPreset;
  label: string;
  shortLabel: string;
  description: string;
  targetLongSide: number;
  squareSide: number;
  fps: number;
  videoBitrate: number;
  audioBitrate: number;
  crfFallback: number;
}

export const EXPORT_RESOLUTION_SPECS: Record<
  ExportResolutionPreset,
  ExportResolutionSpec
> = {
  '720p': {
    id: '720p',
    label: '720p HD',
    shortLabel: '720p',
    description: '1280×720 · Xuất nhanh, nhẹ máy & rõ nét',
    targetLongSide: 1280,
    squareSide: 720,
    fps: 30,
    videoBitrate: 8_000_000,
    audioBitrate: 192_000,
    crfFallback: 21,
  },
  '1080p': {
    id: '1080p',
    label: '1080p Full HD',
    shortLabel: '1080p',
    description: '1920×1080 · Chuẩn Studio 18 Mbps sắc nét (Khuyên dùng)',
    targetLongSide: 1920,
    squareSide: 1080,
    fps: 30,
    videoBitrate: 18_000_000,
    audioBitrate: 256_000,
    crfFallback: 19,
  },
  '4k': {
    id: '4k',
    label: '4K Ultra HD',
    shortLabel: '4K',
    description: '3840×2160 · Chi tiết tối đa 38 Mbps (cần thiết bị mạnh)',
    targetLongSide: 3840,
    squareSide: 2160,
    fps: 30,
    videoBitrate: 38_000_000,
    audioBitrate: 256_000,
    crfFallback: 17,
  },
};

export interface ExportPresetSpec {
  mode: ExportMode;
  resolution: ExportResolutionPreset;
  label: string;
  description: string;
  targetLongSide: number;
  fps: number;
  videoBitrate: number;
  audioBitrate: number;
  crfFallback: number;
  scalePercentFallback: 100 | 66.67 | 44.44;
}

export const EXPORT_PRESETS: Record<ExportMode, ExportPresetSpec> = {
  fast: {
    mode: 'fast',
    resolution: '720p',
    label: 'Xuất nhanh',
    description: '720p · 24fps · ~6 Mbps (Nhanh nhưng vẫn rõ nét)',
    targetLongSide: 1280,
    fps: 24,
    videoBitrate: 6_000_000,
    audioBitrate: 160_000,
    crfFallback: 22,
    scalePercentFallback: 66.67,
  },
  balanced: {
    mode: 'balanced',
    resolution: '1080p',
    label: 'Xuất cân bằng',
    description: '1080p · 30fps · ~12 Mbps (Cân bằng nét & dung lượng)',
    targetLongSide: 1920,
    fps: 30,
    videoBitrate: 12_000_000,
    audioBitrate: 192_000,
    crfFallback: 21,
    scalePercentFallback: 100,
  },
  high: {
    mode: 'high',
    resolution: '1080p',
    label: 'Xuất chất lượng cao',
    description: '1080p · 30fps · 18 Mbps (Chuẩn Studio sắc nét)',
    targetLongSide: 1920,
    fps: 30,
    videoBitrate: 18_000_000,
    audioBitrate: 256_000,
    crfFallback: 19,
    scalePercentFallback: 100,
  },
};

export function resolutionFromExportMode(
  modeOrResolution: ExportMode | ExportResolutionPreset
): ExportResolutionPreset {
  if (modeOrResolution === '720p' || modeOrResolution === '1080p' || modeOrResolution === '4k') {
    return modeOrResolution;
  }
  return EXPORT_PRESETS[modeOrResolution].resolution;
}

export interface VerifiedVideoCodecConfig {
  codec: string;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  bitrateMode?: VideoEncoderBitrateMode;
  latencyMode?: LatencyMode;
  hardwareAcceleration: 'prefer-hardware' | 'prefer-software';
  accelerationMode: 'hardware-preferred' | 'software-webcodecs';
}

export interface VerifiedAudioCodecConfig {
  codec: string;
  sampleRate: number;
  numberOfChannels: number;
  bitrate: number;
}

export interface PlannedVideoSegment {
  id: string;
  kind: 'clip' | 'gap' | 'solid';
  clipId?: string;
  mediaId?: string;
  mediaType?: 'video' | 'image';
  startTime: number;
  endTime: number;
  duration: number;
  inPoint: number;
  outPoint: number;
  sourceSpan: number;
  loop: boolean;
  fit: 'contain' | 'cover' | 'fit_width';
  fadeIn: number;
  fadeOut: number;
  transitionIn: TransitionType;
  transitionDuration: number;
  transitionOut?: TransitionType;
  transitionOutDuration?: number;
  hasPrevAdjacentClip: boolean;
  backgroundColor?: string;
  speed?: number;
  slowMotionMode?: SlowMotionMode;
  sourceFps?: number;
  x?: number;
  y?: number;
  scale?: number;
  widthPercent?: number;
  heightPercent?: number;
  rotation?: number;
  opacity?: number;
  crop?: ClipCrop;
  sourceWidth?: number;
  sourceHeight?: number;
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effect?: EffectConfig;
}

export interface PlannedOverlayLayer {
  id: string;
  kind: 'overlay' | 'text';
  startTime: number;
  endTime: number;
  duration: number;
  x: number;
  y: number;
  w: number;
  h: number;
  fadeIn: number;
  fadeOut: number;
  opacity: number;
  pngBuffer: ArrayBuffer;
}

export interface PlannedVideoOverlayLayer {
  id: string;
  mediaId: string;
  startTime: number;
  endTime: number;
  duration: number;
  inPoint: number;
  sourceSpan: number;
  loop: boolean;
  xPct: number;
  yPct: number;
  scalePct: number;
  rotation: number;
  fadeIn: number;
  fadeOut: number;
  opacity: number;
  blendMode?: OverlayBlendMode;
}

export interface PlannedSubtitleLayer {
  id: string;
  clip: TextClip;
}

export interface PlannedAnimatedTextLayer {
  id: string;
  clip: TextClip;
}

export interface SerializedBrandFont {
  family: string;
  buffer: ArrayBuffer;
}

export type SerializedMotionTitleImage = import('../motion-title-studio/engine/motionTitleRenderer').SerializedMotionTitleImage;

export interface PlannedAdjustmentLayer {
  id: string;
  startTime: number;
  endTime: number;
  duration: number;
  opacity: number;
  fadeIn: number;
  fadeOut: number;
  gaussianBlur: number;
  colorAdjustments?: ColorAdjustments;
  lut?: LutReference;
  effectConfig?: EffectConfig;
  affectText?: boolean;
}

export interface BlendedVideoSample {
  primary: VideoSample | null;
  secondary: VideoSample | null;
  blendAlpha: number;
  mode?: SlowMotionMode;
  sourceFps?: number;
}

export interface PlannedAudioSegment {
  id: string;
  mediaId: string;
  sourceKind: 'video' | 'audio';
  startTime: number;
  endTime: number;
  duration: number;
  inPoint: number;
  sourceSpan: number;
  loop: boolean;
  speed?: number;
  volume: number;
  gain?: number;
  fadeIn: number;
  fadeOut: number;
  duckingEnabled?: boolean;
  duckingAmount?: number;
  audioRole?: AudioRole;
}

export interface SerializedMediaSource {
  id: string;
  name: string;
  type: 'video' | 'image' | 'audio';
  mimeType: string;
  duration: number;
  width?: number;
  height?: number;
  blob: Blob;
}

export interface SerializedCubeLut {
  id: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  dataBuffer: ArrayBuffer;
}

export interface TimelineRenderPlan {
  width: number;
  height: number;
  fps: number;
  targetResolution: ExportResolutionPreset;
  videoBitrate: number;
  audioBitrate: number;
  estimatedVideoPackets: number;
  estimatedAudioPackets: number;
  estimatedOutputBytes: number;
  totalDuration: number;
  aspectRatio: AspectRatio;
  hasAnyAudio: boolean;
  hasAnyTransitions: boolean;
  globalColor?: {
    adjustments?: ColorAdjustments;
    lut?: LutReference;
  };
  luts: SerializedCubeLut[];
  videoSegments: PlannedVideoSegment[];
  overlayLayers: PlannedOverlayLayer[];
  videoOverlayLayers?: PlannedVideoOverlayLayer[];
  animatedTextLayers?: PlannedAnimatedTextLayer[];
  subtitleLayers?: PlannedSubtitleLayer[];
  adjustmentLayers?: PlannedAdjustmentLayer[];
  brandFonts?: SerializedBrandFont[];
  motionTitleImages?: SerializedMotionTitleImage[];
  audioSegments: PlannedAudioSegment[];
}

export interface SlowMotionExportSummary {
  interpolatedFrames: number;
  sceneCutsSkipped: number;
  avgQualityScore: number;
  fallbackTriggered: boolean;
  warningReason?: string;
  requestedFps?: number;
  negotiatedFps?: number;
}

export interface RenderTelemetry {
  engine: 'webcodecs' | 'ffmpeg';
  accelerationMode: AccelerationMode;
  accelerationLabel: string;
  activeConfigSummary: string;
  storageMode?: 'opfs' | 'memory';
  initMs?: number;
  encodeMs?: number;
  totalMs?: number;
  slowMotionSummary?: SlowMotionExportSummary;
}

export interface WorkerStartMessage {
  type: 'start';
  jobId: string;
  mode: ExportMode;
  resolution: ExportResolutionPreset;
  plan: TimelineRenderPlan;
  mediaSources: SerializedMediaSource[];
}

export interface WorkerCancelMessage {
  type: 'cancel';
}

export type WorkerInboundMessage = WorkerStartMessage | WorkerCancelMessage;

export type WorkerOutboundMessage =
  | {
      type: 'stage';
      stageLabel: string;
      percent: number;
    }
  | {
      type: 'config';
      accelerationMode: 'hardware-preferred' | 'software-webcodecs';
      accelerationLabel: string;
      activeConfigSummary: string;
      width: number;
      height: number;
      fps: number;
      bitrate: number;
      initMs: number;
    }
  | {
      type: 'progress';
      percent: number;
      encodedFrames: number;
      totalFrames: number;
      etaSeconds: number;
      stageLabel: string;
    }
  | {
      type: 'done';
      opfsFileName?: string;
      mp4Buffer?: ArrayBuffer;
      telemetry: RenderTelemetry;
    }
  | {
      type: 'fallback_needed';
      reason: string;
    }
  | {
      type: 'cancelled';
    }
  | {
      type: 'error';
      code: ExportErrorCode;
      message: string;
      recommendedResolution?: ExportResolutionPreset;
    };
