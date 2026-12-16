import { ALL_FORMATS, BlobSource, Input } from 'mediabunny';
import { MediaAsset, MediaType } from '../types/studio';
import { generateId } from './timecode';

async function probeVideoFps(blob: Blob): Promise<{ fps?: number; isVfr?: boolean }> {
  let input: Input | null = null;
  try {
    input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(blob),
    });
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) return {};
    const fpsMetrics = await videoTrack
      .computeFrameRateMetrics({ targetPacketCount: 180 })
      .catch(() => null);
    if (fpsMetrics) {
      const candidate =
        fpsMetrics.underlyingFrameRate ??
        fpsMetrics.bestGuessFrameRate ??
        fpsMetrics.averageFrameRate;
      const fps =
        typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 1 && candidate <= 240
          ? Number(candidate.toFixed(3))
          : undefined;
      const isVfr = !fpsMetrics.frameRateIsConstant && fpsMetrics.underlyingFrameRate === null;
      return { fps, isVfr };
    }
    const stats = await videoTrack.computePacketStats(180).catch(() => null);
    if (
      stats &&
      typeof stats.averagePacketRate === 'number' &&
      Number.isFinite(stats.averagePacketRate) &&
      stats.averagePacketRate >= 1 &&
      stats.averagePacketRate <= 240
    ) {
      return { fps: Number(stats.averagePacketRate.toFixed(3)), isVfr: false };
    }
    return {};
  } catch {
    return {};
  } finally {
    try {
      input?.dispose();
    } catch {
      // ignore
    }
  }
}

export function detectMediaType(file: File): MediaType | null {
  const mime = file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';

  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'm4v', 'mkv', 'avi'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg'].includes(ext)) {
    return 'image';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'aac', 'm4a', 'ogg', 'flac'].includes(ext)) {
    return 'audio';
  }
  return null;
}

export interface ThumbnailCaptureOptions {
  maxDimension?: number;
  quality?: number;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
}

export function captureVideoElementThumbnail(
  video: HTMLVideoElement,
  options?: ThumbnailCaptureOptions
): string | undefined {
  const w = video.videoWidth;
  const h = video.videoHeight;
  if (!w || !h || video.readyState < 2) return undefined;
  try {
    const maxDim = Math.max(160, options?.maxDimension ?? 720);
    const scale = Math.min(1, maxDim / Math.max(w, h));
    const thumbW = Math.max(2, Math.round(w * scale));
    const thumbH = Math.max(2, Math.round(h * scale));
    const canvas = document.createElement('canvas');
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(video, 0, 0, thumbW, thumbH);
      const mime = options?.mimeType ?? 'image/jpeg';
      if (mime === 'image/png') {
        return canvas.toDataURL('image/png');
      }
      return canvas.toDataURL(mime, options?.quality ?? 0.92);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export async function captureVideoFrameAtTime(
  objectUrl: string,
  timeSec: number,
  options?: ThumbnailCaptureOptions
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.src = objectUrl;

    let settled = false;
    let seekTimer = 0;

    const cleanup = () => {
      window.clearTimeout(metaTimer);
      window.clearTimeout(seekTimer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };

    const done = (thumb?: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(thumb);
    };

    const metaTimer = window.setTimeout(() => {
      done(captureVideoElementThumbnail(video, options));
    }, 3500);

    video.onerror = () => done(undefined);

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
      const targetTime = Math.max(0.01, Math.min(Math.max(0.01, duration - 0.02), timeSec));
      seekTimer = window.setTimeout(() => {
        done(captureVideoElementThumbnail(video, options));
      }, 2500);

      video.onseeked = () => {
        done(captureVideoElementThumbnail(video, options));
      };

      try {
        video.currentTime = targetTime;
      } catch {
        done(captureVideoElementThumbnail(video, options));
      }
    };
  });
}

export async function captureVideoSampleFrame(
  objectUrl: string,
  maxDimension = 960,
  preferredTimeSec = 0.4
): Promise<string | undefined> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'auto';
    video.muted = true;
    video.playsInline = true;
    video.crossOrigin = 'anonymous';
    video.src = objectUrl;

    let settled = false;
    let seekTimer = 0;
    const opts: ThumbnailCaptureOptions = {
      maxDimension,
      mimeType: 'image/png',
    };

    const cleanup = () => {
      window.clearTimeout(metaTimer);
      window.clearTimeout(seekTimer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      video.removeAttribute('src');
      video.load();
    };

    const done = (thumb?: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(thumb);
    };

    const metaTimer = window.setTimeout(() => {
      done(captureVideoElementThumbnail(video, opts));
    }, 4000);

    video.onerror = () => done(undefined);

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
      const targetTime = Math.max(
        0.02,
        Math.min(Math.max(0.02, duration * 0.25), preferredTimeSec)
      );
      seekTimer = window.setTimeout(() => {
        done(captureVideoElementThumbnail(video, opts));
      }, 2800);

      video.onseeked = () => {
        done(captureVideoElementThumbnail(video, opts));
      };

      try {
        video.currentTime = targetTime;
      } catch {
        done(captureVideoElementThumbnail(video, opts));
      }
    };
  });
}

async function probeVideo(file: File, objectUrl: string): Promise<{
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  thumbnailUrl?: string;
}> {
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    video.src = objectUrl;

    const cleanup = () => {
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
    };

    const timeout = window.setTimeout(() => {
      cleanup();
      reject(new Error(`Không thể đọc siêu dữ liệu video "${file.name}". Định dạng codec có thể không được trình duyệt hỗ trợ.`));
    }, 15000);

    video.onerror = () => {
      window.clearTimeout(timeout);
      cleanup();
      reject(new Error(`Trình duyệt không giải mã được video "${file.name}". Hãy dùng MP4 (H.264), WebM hoặc MOV chuẩn.`));
    };

    video.onloadedmetadata = () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
      const width = video.videoWidth || 1920;
      const height = video.videoHeight || 1080;

      // Detect audio presence across browsers
      const vidAny = video as HTMLVideoElement & {
        mozHasAudio?: boolean;
        webkitAudioDecodedByteCount?: number;
        audioTracks?: { length: number };
      };

      let settledMeta = false;
      const finalize = (thumbnailUrl?: string) => {
        if (settledMeta) return;
        settledMeta = true;
        window.clearTimeout(timeout);
        window.clearTimeout(seekFallbackTimer);

        const finalW = video.videoWidth || width;
        const finalH = video.videoHeight || height;

        let hasAudio = true;
        if (typeof vidAny.mozHasAudio === 'boolean') {
          hasAudio = vidAny.mozHasAudio;
        } else if (vidAny.audioTracks && typeof vidAny.audioTracks.length === 'number') {
          hasAudio = vidAny.audioTracks.length > 0;
        } else if (typeof vidAny.webkitAudioDecodedByteCount === 'number') {
          hasAudio = true;
        }

        cleanup();
        resolve({ duration, width: finalW, height: finalH, hasAudio, thumbnailUrl });
      };

      const seekFallbackTimer = window.setTimeout(() => {
        finalize(captureVideoElementThumbnail(video));
      }, 3500);

      const firstFrameTime = Math.min(0.02, Math.max(0.001, duration * 0.01));
      try {
        video.currentTime = firstFrameTime;
      } catch {
        finalize(captureVideoElementThumbnail(video));
        return;
      }

      video.onseeked = () => {
        finalize(captureVideoElementThumbnail(video));
      };
    };
  });
}

async function probeImage(file: File, objectUrl: string): Promise<{
  width: number;
  height: number;
  thumbnailUrl?: string;
}> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || 800;
      const height = img.naturalHeight || 800;
      let thumbnailUrl: string | undefined;
      try {
        const canvas = document.createElement('canvas');
        const maxSide = 720;
        const ratio = Math.min(maxSide / width, maxSide / height, 1);
        canvas.width = Math.max(1, Math.round(width * ratio));
        canvas.height = Math.max(1, Math.round(height * ratio));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          thumbnailUrl = canvas.toDataURL('image/png');
        }
      } catch {
        thumbnailUrl = objectUrl;
      }
      resolve({ width, height, thumbnailUrl });
    };
    img.onerror = () => reject(new Error(`Không thể đọc tệp hình ảnh "${file.name}".`));
    img.src = objectUrl;
  });
}

async function probeAudio(file: File, objectUrl: string): Promise<{
  duration: number;
  waveformPeaks: number[];
}> {
  const duration = await new Promise<number>((resolve, reject) => {
    const audio = new Audio();
    audio.preload = 'metadata';
    audio.src = objectUrl;
    audio.onloadedmetadata = () => {
      resolve(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 10);
    };
    audio.onerror = () => reject(new Error(`Không thể đọc tệp âm thanh "${file.name}".`));
  });

  // Decode lightweight waveform peaks (best-effort)
  const waveformPeaks: number[] = [];
  try {
    if (file.size <= 40 * 1024 * 1024) {
      const arrayBuffer = await file.arrayBuffer();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
      const channel = decoded.getChannelData(0);
      const bars = 64;
      const blockSize = Math.max(1, Math.floor(channel.length / bars));
      for (let i = 0; i < bars; i++) {
        let peak = 0;
        const start = i * blockSize;
        for (let j = 0; j < blockSize && start + j < channel.length; j += Math.max(1, Math.floor(blockSize / 32))) {
          const val = Math.abs(channel[start + j]);
          if (val > peak) peak = val;
        }
        waveformPeaks.push(Math.min(1, Math.max(0.12, peak)));
      }
      await ctx.close();
    }
  } catch {
    // Do not generate fake/random waveform data; real waveform extraction runs via waveformExtractor
  }

  return { duration, waveformPeaks };
}

export async function createMediaAssetFromFile(file: File, isBrandAsset = false): Promise<MediaAsset> {
  const type = detectMediaType(file);
  if (!type) {
    throw new Error(`Định dạng tệp "${file.name}" chưa được hỗ trợ.`);
  }

  const objectUrl = URL.createObjectURL(file);

  try {
    if (type === 'video') {
      const [info, fpsInfo] = await Promise.all([
        probeVideo(file, objectUrl),
        probeVideoFps(file),
      ]);
      const normalizedVideoMime =
        file.type && file.type !== 'application/octet-stream'
          ? file.type
          : file.name.toLowerCase().endsWith('.mov')
          ? 'video/quicktime'
          : 'video/mp4';
      return {
        id: generateId('media'),
        name: file.name,
        type: 'video',
        mimeType: normalizedVideoMime,
        size: file.size,
        duration: info.duration,
        width: info.width,
        height: info.height,
        fps: fpsInfo.fps,
        isVfr: fpsInfo.isVfr,
        hasAudio: info.hasAudio,
        thumbnailUrl: info.thumbnailUrl,
        objectUrl,
        blob: file,
        createdAt: Date.now(),
        isBrandAsset,
      };
    }

    if (type === 'image') {
      const info = await probeImage(file, objectUrl);
      return {
        id: generateId('media'),
        name: file.name,
        type: 'image',
        mimeType: file.type || 'image/png',
        size: file.size,
        duration: 5,
        width: info.width,
        height: info.height,
        thumbnailUrl: info.thumbnailUrl,
        objectUrl,
        blob: file,
        createdAt: Date.now(),
        isBrandAsset,
      };
    }

    const audioInfo = await probeAudio(file, objectUrl);
    return {
      id: generateId('media'),
      name: file.name,
      type: 'audio',
      mimeType: file.type || 'audio/mpeg',
      size: file.size,
      duration: audioInfo.duration,
      waveformPeaks: audioInfo.waveformPeaks,
      objectUrl,
      blob: file,
      createdAt: Date.now(),
      isBrandAsset,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}
