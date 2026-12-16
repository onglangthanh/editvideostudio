import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { MediaAsset } from '../types/studio';
import { DeviceCapabilityProfile } from './types';

export interface VideoCodecProbeResult {
  canDecode: boolean;
  useWebCodecs: boolean;
  duration: number;
  width: number;
  height: number;
  fps: number;
  isVfr?: boolean;
  error?: string;
}

export function detectDeviceCapabilityProfile(): DeviceCapabilityProfile {
  const nav = typeof navigator !== 'undefined' ? navigator : undefined;
  const cores = nav?.hardwareConcurrency || 4;
  const rawMem = (nav as (Navigator & { deviceMemory?: number }) | undefined)?.deviceMemory;
  const deviceMemoryGb = typeof rawMem === 'number' && Number.isFinite(rawMem) ? rawMem : null;

  const supportsWebCodecs =
    typeof VideoDecoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  const supportsOffscreenCanvas = typeof OffscreenCanvas !== 'undefined';
  const supportsWorkers = typeof Worker !== 'undefined';

  const isLowEndDevice =
    cores <= 4 || (deviceMemoryGb !== null && deviceMemoryGb <= 4);

  const recommendedConcurrency = isLowEndDevice ? 1 : cores >= 8 ? 3 : 2;
  const sampleDensity: 'full' | 'adaptive_low' = isLowEndDevice
    ? 'adaptive_low'
    : 'full';

  return {
    cores,
    deviceMemoryGb,
    supportsWebCodecs,
    supportsOffscreenCanvas,
    supportsWorkers,
    isLowEndDevice,
    recommendedConcurrency,
    sampleDensity,
  };
}

export async function resolveAssetBlob(
  asset: MediaAsset,
  signal?: AbortSignal
): Promise<Blob> {
  if (asset.blob && asset.blob.size > 0) {
    return asset.blob;
  }
  if (asset.objectUrl) {
    const res = await fetch(asset.objectUrl, { signal });
    if (!res.ok) {
      throw new Error(`Không thể truy cập dữ liệu video "${asset.name}".`);
    }
    return await res.blob();
  }
  throw new Error(`Video "${asset.name}" không có dữ liệu tệp hợp lệ.`);
}

async function probeWithHtmlVideoElement(
  blob: Blob,
  assetName: string,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  duration: number;
  width: number;
  height: number;
  error?: string;
}> {
  if (typeof document === 'undefined') {
    return {
      ok: false,
      duration: 0,
      width: 0,
      height: 0,
      error: 'Môi trường không hỗ trợ kiểm tra HTMLVideoElement.',
    };
  }

  return new Promise((resolve) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(blob);
    let settled = false;

    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
      video.onloadeddata = null;
      video.onerror = null;
      video.onseeked = null;
      video.src = '';
      try {
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(url);
    };

    const finish = (res: {
      ok: boolean;
      duration: number;
      width: number;
      height: number;
      error?: string;
    }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      cleanup();
      resolve(res);
    };

    const onAbort = () => {
      finish({
        ok: false,
        duration: 0,
        width: 0,
        height: 0,
        error: 'Đã hủy kiểm tra codec video.',
      });
    };

    const timer = window.setTimeout(() => {
      finish({
        ok: false,
        duration: 0,
        width: 0,
        height: 0,
        error: `Quá thời gian giải mã video "${assetName}".`,
      });
    }, 9000);

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
    }

    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;

    video.onerror = () => {
      finish({
        ok: false,
        duration: 0,
        width: 0,
        height: 0,
        error: `Video "${assetName}" bị lỗi hoặc codec không được trình duyệt hỗ trợ.`,
      });
    };

    video.onloadeddata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      const w = video.videoWidth || 0;
      const h = video.videoHeight || 0;
      if (w <= 0 || h <= 0 || dur <= 0.1) {
        finish({
          ok: false,
          duration: dur,
          width: w,
          height: h,
          error: `Video "${assetName}" không chứa khung hình hợp lệ (${w}x${h}, ${dur.toFixed(2)}s).`,
        });
        return;
      }

      // Attempt drawing one frame to verify pixels are truly decodable
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 9;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, 16, 9);
        }
        finish({
          ok: true,
          duration: dur,
          width: w,
          height: h,
        });
      } catch {
        finish({
          ok: false,
          duration: dur,
          width: w,
          height: h,
          error: `Không thể đọc khung hình từ video "${assetName}".`,
        });
      }
    };

    video.src = url;
  });
}

export async function probeVideoCodecPlayability(
  asset: MediaAsset,
  signal?: AbortSignal
): Promise<VideoCodecProbeResult> {
  if (signal?.aborted) {
    throw new DOMException('Đã hủy kiểm tra video.', 'AbortError');
  }

  if (asset.type !== 'video') {
    return {
      canDecode: false,
      useWebCodecs: false,
      duration: 0,
      width: 0,
      height: 0,
      fps: 30,
      error: `"${asset.name}" không phải tệp video.`,
    };
  }

  let blob: Blob;
  try {
    blob = await resolveAssetBlob(asset, signal);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    return {
      canDecode: false,
      useWebCodecs: false,
      duration: 0,
      width: 0,
      height: 0,
      fps: 30,
      error: err instanceof Error ? err.message : `Không thể đọc video "${asset.name}".`,
    };
  }

  const caps = detectDeviceCapabilityProfile();
  let input: Input | null = null;
  let webcodecsReady = false;
  let metaDuration = asset.duration || 0;
  let metaW = asset.width || 0;
  let metaH = asset.height || 0;
  let detectedFps = 30;
  let isVfr = false;

  try {
    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(blob),
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (videoTrack) {
      metaW = videoTrack.displayWidth || videoTrack.codedWidth || metaW;
      metaH = videoTrack.displayHeight || videoTrack.codedHeight || metaH;
      const trackDur = await videoTrack.computeDuration().catch(() => metaDuration);
      if (Number.isFinite(trackDur) && trackDur > 0) {
        metaDuration = trackDur;
      }

      const fpsMetrics = await videoTrack
        .computeFrameRateMetrics({ targetPacketCount: 180 })
        .catch(() => null);
      if (fpsMetrics) {
        const candidateFps =
          fpsMetrics.underlyingFrameRate ??
          fpsMetrics.bestGuessFrameRate ??
          fpsMetrics.averageFrameRate;
        if (typeof candidateFps === 'number' && Number.isFinite(candidateFps) && candidateFps >= 1 && candidateFps <= 240) {
          detectedFps = Number(candidateFps.toFixed(3));
        }
        isVfr = !fpsMetrics.frameRateIsConstant && fpsMetrics.underlyingFrameRate === null;
      } else {
        const stats = await videoTrack.computePacketStats(180).catch(() => null);
        if (
          stats &&
          typeof stats.averagePacketRate === 'number' &&
          Number.isFinite(stats.averagePacketRate) &&
          stats.averagePacketRate >= 1 &&
          stats.averagePacketRate <= 240
        ) {
          detectedFps = Number(stats.averagePacketRate.toFixed(3));
        }
      }

      if (caps.supportsWebCodecs) {
        const canDecode = await videoTrack.canDecode().catch(() => false);
        if (canDecode && metaW > 0 && metaH > 0 && metaDuration > 0.1) {
          // Verify actual sample extraction works
          const sink = new VideoSampleSink(videoTrack, {
            hardwareAcceleration: 'prefer-hardware',
          });
          let sample = await sink
            .getSample(Math.min(0.25, Math.max(0, metaDuration * 0.1)))
            .catch(() => null);
          if (!sample) {
            sample = await sink.getSample(0).catch(() => null);
          }
          if (sample) {
            try {
              webcodecsReady = true;
            } finally {
              sample.close();
            }
          }
        }
      }
    }
  } catch {
    // Fall through to HTMLVideoElement probe
  } finally {
    try {
      input?.dispose();
    } catch {
      // ignore
    }
  }

  if (webcodecsReady && metaW > 0 && metaH > 0 && metaDuration > 0.15) {
    return {
      canDecode: true,
      useWebCodecs: true,
      duration: metaDuration,
      width: metaW,
      height: metaH,
      fps: detectedFps,
      isVfr,
    };
  }

  if (signal?.aborted) {
    throw new DOMException('Đã hủy kiểm tra video.', 'AbortError');
  }

  // Fallback / verify via HTMLVideoElement decoder
  const htmlProbe = await probeWithHtmlVideoElement(blob, asset.name, signal);
  if (signal?.aborted) {
    throw new DOMException('Đã hủy kiểm tra video.', 'AbortError');
  }

  if (!htmlProbe.ok) {
    return {
      canDecode: false,
      useWebCodecs: false,
      duration: htmlProbe.duration || metaDuration,
      width: htmlProbe.width || metaW,
      height: htmlProbe.height || metaH,
      fps: detectedFps,
      isVfr,
      error:
        htmlProbe.error ||
        `Video "${asset.name}" không thể giải mã trên trình duyệt hiện tại.`,
    };
  }

  return {
    canDecode: true,
    useWebCodecs: false,
    duration: htmlProbe.duration,
    width: htmlProbe.width,
    height: htmlProbe.height,
    fps: detectedFps,
    isVfr,
  };
}
