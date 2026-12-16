import { Gallery3DUploadedPhoto } from '../types';

export interface LoadedMontageMedia {
  photoId: string;
  isVideo: boolean;
  width: number;
  height: number;
  aspectRatio: number;
  imageSource: CanvasImageSource | null;
  blurredSource: HTMLCanvasElement | null;
  videoEl: HTMLVideoElement | null;
  durationSec: number;
  seekExact: (timeSec: number) => Promise<void>;
  syncLive: (timeSec: number, isPlaying: boolean, forceSeek?: boolean) => void;
  dispose: () => void;
}

async function decodeImageForCanvas(
  photo: Gallery3DUploadedPhoto,
  maxSidePx: number
): Promise<HTMLCanvasElement> {
  let blob: Blob | null = photo.file ?? null;
  if (!blob && photo.objectUrl) {
    const res = await fetch(photo.objectUrl);
    if (res.ok) blob = await res.blob();
  }
  if (!blob) {
    throw new Error(`Không đọc được tệp ảnh ${photo.name}`);
  }

  let bmp: ImageBitmap | null = null;
  if (typeof createImageBitmap === 'function') {
    const raw = await createImageBitmap(blob);
    const maxDim = Math.max(raw.width, raw.height);
    if (maxDim <= maxSidePx) {
      bmp = raw;
    } else {
      const s = maxSidePx / maxDim;
      const w = Math.max(2, Math.round(raw.width * s));
      const h = Math.max(2, Math.round(raw.height * s));
      try {
        bmp = await createImageBitmap(raw, {
          resizeWidth: w,
          resizeHeight: h,
          resizeQuality: 'high',
        });
        raw.close();
      } catch {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        c.getContext('2d')?.drawImage(raw, 0, 0, w, h);
        raw.close();
        return c;
      }
    }
  }

  if (bmp) {
    const c = document.createElement('canvas');
    c.width = Math.max(2, bmp.width);
    c.height = Math.max(2, bmp.height);
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return c;
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không thể giải mã ảnh.'));
      el.src = url;
    });
    const maxDim = Math.max(img.naturalWidth || 1, img.naturalHeight || 1);
    const s = maxDim > maxSidePx ? maxSidePx / maxDim : 1;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round((img.naturalWidth || 640) * s));
    c.height = Math.max(2, Math.round((img.naturalHeight || 640) * s));
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function createSoftBlurredVariant(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const targetW = Math.min(220, Math.max(64, Math.round(w * 0.25)));
  const targetH = Math.max(64, Math.round(targetW * (h / Math.max(1, w))));
  const c = document.createElement('canvas');
  c.width = targetW;
  c.height = targetH;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.filter = 'blur(10px) brightness(0.75)';
    ctx.drawImage(source, -12, -12, targetW + 24, targetH + 24);
    ctx.filter = 'none';
  }
  return c;
}

async function createVideoEntry(photo: Gallery3DUploadedPhoto): Promise<LoadedMontageMedia> {
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.crossOrigin = 'anonymous';
  video.src = photo.objectUrl;

  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => resolve(), 3000);
    video.onloadeddata = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.onerror = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });

  const w = Math.max(2, video.videoWidth || photo.width || 1280);
  const h = Math.max(2, video.videoHeight || photo.height || 720);
  const durationSec =
    Number.isFinite(video.duration) && video.duration > 0
      ? video.duration
      : photo.durationSec || 6;

  // Fallback poster canvas before first video seek completes
  const fallbackCanvas = document.createElement('canvas');
  fallbackCanvas.width = Math.min(512, w);
  fallbackCanvas.height = Math.max(2, Math.round(fallbackCanvas.width * (h / w)));
  const fCtx = fallbackCanvas.getContext('2d');
  if (fCtx && video.readyState >= 2) {
    fCtx.drawImage(video, 0, 0, fallbackCanvas.width, fallbackCanvas.height);
  }
  const blurredSource = createSoftBlurredVariant(fallbackCanvas, w, h);

  let lastSeekTime = -1;
  let lastLiveTime = -1;

  const seekExact = async (timeSec: number) => {
    if (video.readyState < 1) return;
    const localT = durationSec > 0 ? timeSec % durationSec : 0;
    if (Math.abs(localT - lastSeekTime) < 0.008 && video.readyState >= 2) return;
    lastSeekTime = localT;
    video.pause();
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(() => resolve(), 180);
      const onSeeked = () => {
        window.clearTimeout(timer);
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      try {
        video.currentTime = localT;
      } catch {
        window.clearTimeout(timer);
        resolve();
      }
    });
  };

  const syncLive = (timeSec: number, isPlaying: boolean, forceSeek = false) => {
    if (video.readyState < 1) return;
    const localT = durationSec > 0 ? timeSec % durationSec : 0;
    if (isPlaying) {
      if (forceSeek || Math.abs(video.currentTime - localT) > 0.32) {
        try {
          video.currentTime = localT;
        } catch {
          // ignore seek errors
        }
      }
      if (video.paused) {
        void video.play().catch(() => {});
      }
    } else {
      if (!video.paused) video.pause();
      if (forceSeek || Math.abs(localT - lastLiveTime) > 0.03) {
        lastLiveTime = localT;
        try {
          video.currentTime = localT;
        } catch {
          // ignore
        }
      }
    }
  };

  return {
    photoId: photo.id,
    isVideo: true,
    width: w,
    height: h,
    aspectRatio: w / h,
    imageSource: fallbackCanvas,
    blurredSource,
    videoEl: video,
    durationSec,
    seekExact,
    syncLive,
    dispose: () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
  };
}

export class MontageMediaManager {
  private map = new Map<string, LoadedMontageMedia>();

  async loadAll(
    photos: Gallery3DUploadedPhoto[],
    maxSidePx: number
  ): Promise<Map<string, LoadedMontageMedia>> {
    this.dispose();
    const seen = new Set<string>();
    const tasks: Promise<void>[] = [];

    for (const p of photos) {
      if (seen.has(p.id)) continue;
      seen.add(p.id);

      tasks.push(
        (async () => {
          try {
            if (p.mediaType === 'video') {
              const entry = await createVideoEntry(p);
              this.map.set(p.id, entry);
            } else {
              const canvas = await decodeImageForCanvas(p, maxSidePx);
              const blurred = createSoftBlurredVariant(canvas, canvas.width, canvas.height);
              this.map.set(p.id, {
                photoId: p.id,
                isVideo: false,
                width: canvas.width,
                height: canvas.height,
                aspectRatio: canvas.width / Math.max(1, canvas.height),
                imageSource: canvas,
                blurredSource: blurred,
                videoEl: null,
                durationSec: 0,
                seekExact: async () => {},
                syncLive: () => {},
                dispose: () => {},
              });
            }
          } catch {
            // Fallback placeholder block so a corrupt single file never breaks a 30-photo render
            const c = document.createElement('canvas');
            c.width = 640;
            c.height = 480;
            const ctx = c.getContext('2d');
            if (ctx) {
              ctx.fillStyle = '#1B202C';
              ctx.fillRect(0, 0, 640, 480);
            }
            this.map.set(p.id, {
              photoId: p.id,
              isVideo: false,
              width: 640,
              height: 480,
              aspectRatio: 4 / 3,
              imageSource: c,
              blurredSource: c,
              videoEl: null,
              durationSec: 0,
              seekExact: async () => {},
              syncLive: () => {},
              dispose: () => {},
            });
          }
        })()
      );
    }

    await Promise.all(tasks);
    return this.map;
  }

  get(photoId: string): LoadedMontageMedia | undefined {
    return this.map.get(photoId);
  }

  getDrawableSource(photoId: string): {
    source: CanvasImageSource | null;
    blurred: HTMLCanvasElement | null;
    width: number;
    height: number;
  } {
    const entry = this.map.get(photoId);
    if (!entry) {
      return { source: null, blurred: null, width: 640, height: 480 };
    }
    if (entry.isVideo && entry.videoEl && entry.videoEl.readyState >= 2) {
      return {
        source: entry.videoEl,
        blurred: entry.blurredSource,
        width: entry.width,
        height: entry.height,
      };
    }
    return {
      source: entry.imageSource,
      blurred: entry.blurredSource,
      width: entry.width,
      height: entry.height,
    };
  }

  async prepareVideosAtTime(timeSec: number): Promise<void> {
    const jobs: Promise<void>[] = [];
    for (const entry of this.map.values()) {
      if (entry.isVideo) {
        jobs.push(entry.seekExact(timeSec));
      }
    }
    if (jobs.length > 0) await Promise.all(jobs);
  }

  syncLiveVideos(timeSec: number, isPlaying: boolean, forceSeek = false): void {
    for (const entry of this.map.values()) {
      if (entry.isVideo) {
        entry.syncLive(timeSec, isPlaying, forceSeek);
      }
    }
  }

  dispose(): void {
    for (const entry of this.map.values()) {
      entry.dispose();
    }
    this.map.clear();
  }
}
