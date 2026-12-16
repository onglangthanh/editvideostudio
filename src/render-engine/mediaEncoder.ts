import { AspectRatio } from '../types/studio';
import {
  EXPORT_RESOLUTION_SPECS,
  ExportResolutionPreset,
  VerifiedAudioCodecConfig,
  VerifiedVideoCodecConfig,
} from './types';

function toEven(n: number): number {
  const r = Math.max(16, Math.round(n));
  return r % 2 === 0 ? r : r - 1;
}

function getCandidateH264CodecsForDimensions(
  width: number,
  height: number,
  fps = 30
): string[] {
  const longSide = Math.max(width, height);
  // H.264 Level limits depend on macroblocks per frame (16x16 blocks), NOT just longSide:
  // Level 3.1 max = 3,600 MBs (1280x720). 1080x1350 (4:5) = 5,780 MBs and 1080x1080 (1:1) = 4,624 MBs -> need Level 4.0/4.2!
  const macroblocks = Math.ceil(width / 16) * Math.ceil(height / 16);

  if (longSide >= 2560 || macroblocks > 8704) {
    // 4K (Level 5.2 / 5.1) followed by Level 5.0 fallback
    return [
      'avc1.640034', // High Profile L5.2
      'avc1.640033', // High Profile L5.1 (4K@30)
      'avc1.4d4033', // Main Profile L5.1
      'avc1.420033', // Baseline Profile L5.1
      'avc1.640032', // High Profile L5.0
      'avc1.4d4032', // Main Profile L5.0
    ];
  }
  if (longSide >= 1600 || macroblocks > 3600) {
    // 1080p tier (covers 16:9, 9:16, 4:5 1080x1350, and 1:1 1080x1080)
    if (fps > 60) {
      return [
        'avc1.640033', // High Profile L5.1 (1080p120)
        'avc1.640034', // High Profile L5.2
        'avc1.4d4033', // Main Profile L5.1
        'avc1.64002a', // High Profile L4.2 fallback
        'avc1.4d402a',
        'avc1.42002a',
      ];
    }
    return [
      'avc1.64002a', // High Profile L4.2
      'avc1.4d402a', // Main Profile L4.2
      'avc1.42002a', // Baseline Profile L4.2
      'avc1.640028', // High Profile L4.0
      'avc1.4d4028', // Main Profile L4.0
      'avc1.42e028', // Constrained Baseline L4.0
    ];
  }
  // 720p and below: >30fps needs L4.2/4.0 instead of L3.1 (caps at 720p30)
  if (fps > 30) {
    return [
      'avc1.64002a', // High Profile L4.2 (720p120+)
      'avc1.4d402a', // Main Profile L4.2
      'avc1.640028', // High Profile L4.0 (720p60)
      'avc1.640033', // High Profile L5.1
      'avc1.64001f', // High Profile L3.1 fallback
      'avc1.4d401f',
      'avc1.42e01f',
    ];
  }
  return [
    'avc1.64001f', // High Profile L3.1
    'avc1.4d401f', // Main Profile L3.1
    'avc1.42e01f', // Constrained Baseline L3.1
    'avc1.42001f',
  ];
}

/**
 * Probes WebCodecs VideoEncoder for H.264 support at the EXACT requested dimensions.
 * Never silently downgrades 1080p/4K to a lower resolution; returns null if the
 * requested resolution is unsupported so the caller can decide (FFmpeg or user prompt).
 */
export async function probeVideoEncoderConfig(
  targetWidth: number,
  targetHeight: number,
  fps: number,
  bitrate: number
): Promise<VerifiedVideoCodecConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoEncoder.isConfigSupported !== 'function') {
    return null;
  }

  const w = toEven(targetWidth);
  const h = toEven(targetHeight);
  const codecs = getCandidateH264CodecsForDimensions(w, h, fps);

  const qualityTries: Array<{ bitrateMode?: VideoEncoderBitrateMode; latencyMode?: LatencyMode }> = [
    { bitrateMode: 'variable', latencyMode: 'quality' },
    { latencyMode: 'quality' },
    {},
  ];

  // Pass 1: Hardware-preferred encoding at exact dimensions
  for (const codec of codecs) {
    for (const qOpts of qualityTries) {
      const candidate: VideoEncoderConfig = {
        codec,
        width: w,
        height: h,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
        avc: { format: 'avc' },
        ...(qOpts.bitrateMode ? { bitrateMode: qOpts.bitrateMode } : {}),
        ...(qOpts.latencyMode ? { latencyMode: qOpts.latencyMode } : {}),
      };

      try {
        const support = await VideoEncoder.isConfigSupported(candidate);
        if (support.supported && support.config) {
          const acceptedAccel = support.config.hardwareAcceleration;
          if (acceptedAccel !== 'prefer-software') {
            return {
              codec: support.config.codec || codec,
              width: support.config.width || w,
              height: support.config.height || h,
              fps,
              bitrate: support.config.bitrate || bitrate,
              bitrateMode: support.config.bitrateMode ?? qOpts.bitrateMode,
              latencyMode: support.config.latencyMode ?? qOpts.latencyMode,
              hardwareAcceleration: 'prefer-hardware',
              accelerationMode: 'hardware-preferred',
            };
          }
        }
      } catch {
        // Probe next option / profile
      }
    }
  }

  // Pass 2: WebCodecs software encoder at exact dimensions
  for (const codec of codecs) {
    for (const qOpts of qualityTries) {
      const candidate: VideoEncoderConfig = {
        codec,
        width: w,
        height: h,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-software',
        avc: { format: 'avc' },
        ...(qOpts.bitrateMode ? { bitrateMode: qOpts.bitrateMode } : {}),
        ...(qOpts.latencyMode ? { latencyMode: qOpts.latencyMode } : {}),
      };

      try {
        const support = await VideoEncoder.isConfigSupported(candidate);
        if (support.supported && support.config) {
          return {
            codec: support.config.codec || codec,
            width: support.config.width || w,
            height: support.config.height || h,
            fps,
            bitrate: support.config.bitrate || bitrate,
            bitrateMode: support.config.bitrateMode ?? qOpts.bitrateMode,
            latencyMode: support.config.latencyMode ?? qOpts.latencyMode,
            hardwareAcceleration: 'prefer-software',
            accelerationMode: 'software-webcodecs',
          };
        }
      } catch {
        // Probe next option / profile
      }
    }
  }

  return null;
}

export interface NegotiatedExportFpsResult {
  requestedFps: number;
  negotiatedFps: number;
  downgraded: boolean;
  hardwareAccelerated: boolean;
  reason?: string;
}

/**
 * Negotiates the highest hardware-supported export FPS cleanly: [desiredFps, 60, 30].
 * Prevents mobile hardware encoders from rejecting 96/120fps exports abruptly.
 */
export async function probeBestSupportedExportFps(
  width: number,
  height: number,
  desiredFps: number,
  bitrate: number
): Promise<NegotiatedExportFpsResult> {
  const roundedDesired = Math.max(24, Math.min(120, Math.round(desiredFps)));
  const candidates = Array.from(
    new Set(
      roundedDesired > 60
        ? [60, roundedDesired, 30]
        : roundedDesired > 30
        ? [roundedDesired, 30]
        : [roundedDesired]
    )
  );

  let softwareFallback: { fps: number; hardwareAccelerated: boolean } | null = null;

  for (const fps of candidates) {
    const scaledBitrate =
      fps > 60
        ? Math.round(bitrate * 1.65)
        : fps >= 48
        ? Math.round(bitrate * 1.35)
        : bitrate;
    const verified = await probeVideoEncoderConfig(width, height, fps, scaledBitrate);
    if (!verified) continue;
    if (verified.accelerationMode === 'hardware-preferred') {
      const effectiveTarget = roundedDesired > 60 ? 60 : roundedDesired;
      return {
        requestedFps: roundedDesired,
        negotiatedFps: fps,
        downgraded: fps < effectiveTarget,
        hardwareAccelerated: true,
        reason:
          fps < effectiveTarget
            ? `Thiết bị giới hạn mã hóa phần cứng tối đa ${fps} FPS thay vì ${effectiveTarget} FPS.`
            : undefined,
      };
    }
    if (!softwareFallback) {
      softwareFallback = { fps, hardwareAccelerated: false };
    }
  }

  if (softwareFallback) {
    return {
      requestedFps: roundedDesired,
      negotiatedFps: softwareFallback.fps,
      downgraded: softwareFallback.fps < roundedDesired,
      hardwareAccelerated: false,
      reason:
        softwareFallback.fps < roundedDesired
          ? `Bộ mã hóa phần mềm giới hạn tại ${softwareFallback.fps} FPS.`
          : undefined,
    };
  }

  const safeCap = Math.min(roundedDesired, 30);
  return {
    requestedFps: roundedDesired,
    negotiatedFps: safeCap,
    downgraded: safeCap < roundedDesired,
    hardwareAccelerated: false,
    reason:
      safeCap < roundedDesired
        ? `Chế độ tương thích ổn định ở ${safeCap} FPS.`
        : undefined,
  };
}

export interface ResolutionCapabilityInfo {
  resolution: ExportResolutionPreset;
  width: number;
  height: number;
  webcodecsSupported: boolean;
  hardwareAccelerated: boolean;
  ffmpegSupported: boolean;
  recommended: boolean;
  note?: string;
}

function resolveDimsForCapability(
  aspectRatio: AspectRatio,
  res: ExportResolutionPreset
): { width: number; height: number } {
  const spec = EXPORT_RESOLUTION_SPECS[res];
  const longSide = spec.targetLongSide;
  const shortSide16x9 = toEven((longSide * 9) / 16);
  if (aspectRatio === '9:16') return { width: shortSide16x9, height: longSide };
  if (aspectRatio === '4:5') {
    const height = toEven((spec.squareSide * 5) / 4);
    return { width: spec.squareSide, height };
  }
  if (aspectRatio === '1:1') return { width: spec.squareSide, height: spec.squareSide };
  return { width: longSide, height: shortSide16x9 };
}

/**
 * Probes which resolution presets (720p, 1080p, 4k) are supported on the current
 * device & browser pipeline without hiding options or mutating state.
 */
export async function probeSupportedExportResolutions(
  aspectRatio: AspectRatio,
  fps = 30
): Promise<Record<ExportResolutionPreset, ResolutionCapabilityInfo>> {
  const nav = typeof navigator !== 'undefined' ? (navigator as Navigator & { deviceMemory?: number }) : undefined;
  const deviceMemoryGB = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : undefined;

  const tiers: ExportResolutionPreset[] = ['720p', '1080p', '4k'];
  const result = {} as Record<ExportResolutionPreset, ResolutionCapabilityInfo>;

  for (const res of tiers) {
    const spec = EXPORT_RESOLUTION_SPECS[res];
    const dims = resolveDimsForCapability(aspectRatio, res);
    const verified = await probeVideoEncoderConfig(dims.width, dims.height, fps, spec.videoBitrate);
    const webcodecsSupported = verified !== null;
    const hardwareAccelerated = verified?.accelerationMode === 'hardware-preferred';
    // FFmpeg.wasm fallback handles 720p/1080p everywhere; 4K requires WebCodecs or >= 4GB RAM device
    const ffmpegSupported =
      res === '4k'
        ? deviceMemoryGB === undefined || deviceMemoryGB >= 4
        : true;

    let note: string | undefined;
    if (res === '4k' && !webcodecsSupported && !ffmpegSupported) {
      note = 'Thiết bị RAM thấp, không hỗ trợ xuất 4K ổn định.';
    } else if (res === '4k' && !webcodecsSupported) {
      note = 'Xuất 4K qua chế độ tương thích sẽ chậm hơn.';
    }

    result[res] = {
      resolution: res,
      width: dims.width,
      height: dims.height,
      webcodecsSupported,
      hardwareAccelerated,
      ffmpegSupported,
      recommended: res === '1080p',
      note,
    };
  }

  return result;
}

/**
 * Probes WebCodecs AudioEncoder for AAC-LC support (required for universal MP4 playback).
 */
export async function probeAudioEncoderConfig(
  preferredBitrate: number
): Promise<VerifiedAudioCodecConfig | null> {
  if (typeof AudioEncoder === 'undefined' || typeof AudioEncoder.isConfigSupported !== 'function') {
    return null;
  }

  const sampleRates = [48000, 44100];
  const bitrates = Array.from(new Set([preferredBitrate, 192_000, 160_000, 128_000]));

  for (const sampleRate of sampleRates) {
    for (const bitrate of bitrates) {
      const candidate: AudioEncoderConfig = {
        codec: 'mp4a.40.2',
        sampleRate,
        numberOfChannels: 2,
        bitrate,
      };
      try {
        const support = await AudioEncoder.isConfigSupported(candidate);
        if (support.supported && support.config) {
          return {
            codec: support.config.codec || 'mp4a.40.2',
            sampleRate: support.config.sampleRate || sampleRate,
            numberOfChannels: support.config.numberOfChannels || 2,
            bitrate: support.config.bitrate || bitrate,
          };
        }
      } catch {
        // Try next candidate
      }
    }
  }

  return null;
}

export class ManagedVideoEncoder {
  private encoder: VideoEncoder;
  private fatalError: Error | null = null;
  private readonly maxQueueSize: number;

  constructor(
    config: VerifiedVideoCodecConfig,
    onChunk: (chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata) => void,
    maxQueueSize = 4
  ) {
    this.maxQueueSize = maxQueueSize;
    this.encoder = new VideoEncoder({
      output: (chunk, meta) => {
        onChunk(chunk, meta);
      },
      error: (err) => {
        this.fatalError = err instanceof Error ? err : new Error(String(err));
      },
    });

    this.encoder.configure({
      codec: config.codec,
      width: config.width,
      height: config.height,
      bitrate: config.bitrate,
      framerate: config.fps,
      hardwareAcceleration: config.hardwareAcceleration,
      avc: { format: 'avc' },
      ...(config.bitrateMode ? { bitrateMode: config.bitrateMode } : {}),
      ...(config.latencyMode ? { latencyMode: config.latencyMode } : {}),
    });
  }

  checkError(): void {
    if (this.fatalError) throw this.fatalError;
  }

  async waitForQueueCapacity(shouldAbort: () => boolean): Promise<void> {
    this.checkError();
    while (this.encoder.encodeQueueSize >= this.maxQueueSize) {
      if (shouldAbort()) return;
      this.checkError();
      await new Promise<void>((resolve) => {
        const onDequeue = () => {
          this.encoder.removeEventListener('dequeue', onDequeue);
          resolve();
        };
        this.encoder.addEventListener('dequeue', onDequeue, { once: true });
        setTimeout(() => {
          this.encoder.removeEventListener('dequeue', onDequeue);
          resolve();
        }, 12);
      });
    }
  }

  encode(frame: VideoFrame, keyFrame: boolean): void {
    this.checkError();
    this.encoder.encode(frame, { keyFrame });
  }

  async flush(): Promise<void> {
    this.checkError();
    if (this.encoder.state === 'configured') {
      await this.encoder.flush();
    }
    this.checkError();
  }

  close(): void {
    try {
      if (this.encoder.state !== 'closed') {
        this.encoder.close();
      }
    } catch {
      // ignore
    }
  }
}

export class ManagedAudioEncoder {
  private encoder: AudioEncoder;
  private fatalError: Error | null = null;
  private readonly maxQueueSize: number;

  constructor(
    config: VerifiedAudioCodecConfig,
    onChunk: (chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata) => void,
    maxQueueSize = 8
  ) {
    this.maxQueueSize = maxQueueSize;
    this.encoder = new AudioEncoder({
      output: (chunk, meta) => {
        onChunk(chunk, meta);
      },
      error: (err) => {
        this.fatalError = err instanceof Error ? err : new Error(String(err));
      },
    });

    this.encoder.configure({
      codec: config.codec,
      sampleRate: config.sampleRate,
      numberOfChannels: config.numberOfChannels,
      bitrate: config.bitrate,
    });
  }

  checkError(): void {
    if (this.fatalError) throw this.fatalError;
  }

  async waitForQueueCapacity(shouldAbort: () => boolean): Promise<void> {
    this.checkError();
    while (this.encoder.encodeQueueSize >= this.maxQueueSize) {
      if (shouldAbort()) return;
      this.checkError();
      await new Promise<void>((resolve) => {
        const onDequeue = () => {
          this.encoder.removeEventListener('dequeue', onDequeue);
          resolve();
        };
        this.encoder.addEventListener('dequeue', onDequeue, { once: true });
        setTimeout(() => {
          this.encoder.removeEventListener('dequeue', onDequeue);
          resolve();
        }, 12);
      });
    }
  }

  encode(audioData: AudioData): void {
    this.checkError();
    this.encoder.encode(audioData);
  }

  async flush(): Promise<void> {
    this.checkError();
    if (this.encoder.state === 'configured') {
      await this.encoder.flush();
    }
    this.checkError();
  }

  close(): void {
    try {
      if (this.encoder.state !== 'closed') {
        this.encoder.close();
      }
    } catch {
      // ignore
    }
  }
}
