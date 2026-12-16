import * as THREE from 'three';
import {
  computeFramedWindow,
  drawFramedSourceToCanvas,
  resolveEffectiveCardAspect,
  resolvePhotoFraming,
} from './framingMath';
import {
  Gallery3DConfig,
  Gallery3DPhotoFitMode,
  Gallery3DUploadedPhoto,
  PhotoFramingConfig,
} from './types';

export interface Gallery3DTextureEntry {
  photoId: string;
  texture: THREE.Texture;
  isVideo?: boolean;
  syncLive?: (timeSec: number, isPlaying: boolean, forceSeek?: boolean) => void;
  seekAndDrawExact?: (timeSec: number) => Promise<void>;
  dispose: () => void;
}

const MAX_PREVIEW_TEX = 1280;
const MAX_EXPORT_TEX = 2048;

async function decodeSourceToBitmap(
  file: File | undefined,
  objectUrl: string,
  maxSidePx: number
): Promise<ImageBitmap> {
  let blob: Blob | null = file ?? null;
  if (!blob && objectUrl) {
    const res = await fetch(objectUrl);
    if (res.ok) blob = await res.blob();
  }
  if (!blob) {
    throw new Error('Không đọc được dữ liệu ảnh.');
  }

  if (typeof createImageBitmap === 'function') {
    const raw = await createImageBitmap(blob);
    const maxDim = Math.max(raw.width, raw.height);
    if (maxDim <= maxSidePx) return raw;

    const scale = maxSidePx / maxDim;
    const w = Math.max(2, Math.round(raw.width * scale));
    const h = Math.max(2, Math.round(raw.height * scale));
    try {
      const resized = await createImageBitmap(raw, {
        resizeWidth: w,
        resizeHeight: h,
        resizeQuality: 'high',
      });
      raw.close();
      return resized;
    } catch {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx?.drawImage(raw, 0, 0, w, h);
      raw.close();
      return await createImageBitmap(c);
    }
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
    const scale = maxDim > maxSidePx ? maxSidePx / maxDim : 1;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.round((img.naturalWidth || 640) * scale));
    c.height = Math.max(2, Math.round((img.naturalHeight || 640) * scale));
    const ctx = c.getContext('2d');
    ctx?.drawImage(img, 0, 0, c.width, c.height);
    return await createImageBitmap(c);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function probeVideoFile(
  file: File,
  objectUrl: string
): Promise<Gallery3DUploadedPhoto> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = objectUrl;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Hết thời gian đọc metadata video.')), 5000);
      video.onloadedmetadata = () => {
        window.clearTimeout(timer);
        resolve();
      };
      video.onerror = () => {
        window.clearTimeout(timer);
        reject(new Error('Không thể đọc tệp video.'));
      };
    });

    const width = Math.max(1, video.videoWidth || 1280);
    const height = Math.max(1, video.videoHeight || 720);
    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 6;
    const seekTime = Math.min(0.4, durationSec * 0.15);

    let posterUrl: string | undefined;
    try {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => resolve(), 1500);
        video.onseeked = () => {
          window.clearTimeout(timer);
          resolve();
        };
        video.currentTime = seekTime;
      });
      const thumbMax = 240;
      const scale = Math.min(1, thumbMax / Math.max(width, height));
      const c = document.createElement('canvas');
      c.width = Math.max(16, Math.round(width * scale));
      c.height = Math.max(16, Math.round(height * scale));
      const ctx = c.getContext('2d');
      if (ctx && video.readyState >= 2) {
        ctx.drawImage(video, 0, 0, c.width, c.height);
        posterUrl = c.toDataURL('image/jpeg', 0.82);
      }
    } catch {
      // Poster fallback omitted if seek fails
    }

    const aspectRatio = width / height;
    const orientation: Gallery3DUploadedPhoto['orientation'] =
      aspectRatio > 1.12 ? 'landscape' : aspectRatio < 0.88 ? 'portrait' : 'square';

    return {
      id: `g3d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mediaType: 'video',
      file,
      objectUrl,
      posterUrl,
      durationSec,
      width,
      height,
      aspectRatio,
      orientation,
    };
  } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}

export async function createUploadedPhotoFromFile(
  file: File
): Promise<Gallery3DUploadedPhoto> {
  const objectUrl = URL.createObjectURL(file);
  try {
    if (file.type.startsWith('video/')) {
      return await probeVideoFile(file, objectUrl);
    }

    const bmp = await decodeSourceToBitmap(file, objectUrl, 1600);
    const width = Math.max(1, bmp.width);
    const height = Math.max(1, bmp.height);
    bmp.close();

    const aspectRatio = width / height;
    const orientation: Gallery3DUploadedPhoto['orientation'] =
      aspectRatio > 1.12 ? 'landscape' : aspectRatio < 0.88 ? 'portrait' : 'square';

    return {
      id: `g3d_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      mediaType: 'image',
      file,
      objectUrl,
      posterUrl: objectUrl,
      width,
      height,
      aspectRatio,
      orientation,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

function drawFramedBitmapToCanvas(
  bitmap: ImageBitmap,
  targetW: number,
  targetH: number,
  globalFitMode: Gallery3DPhotoFitMode,
  framing: PhotoFramingConfig
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(16, Math.round(targetW));
  canvas.height = Math.max(16, Math.round(targetH));
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawFramedSourceToCanvas(
    ctx,
    bitmap,
    bitmap.width || 1,
    bitmap.height || 1,
    0,
    0,
    canvas.width,
    canvas.height,
    globalFitMode,
    framing
  );
  return canvas;
}

/**
 * Generates realistic procedural demo photos (landscape, portrait, and square mixed)
 * so every template and preview works cleanly out-of-the-box before user uploads.
 */
export function createDemoGalleryPhotos(count = 10): Gallery3DUploadedPhoto[] {
  const specs: Array<{
    w: number;
    h: number;
    title: string;
    bg1: string;
    bg2: string;
    accent: string;
    motif: number;
  }> = [
    { w: 960, h: 640, title: 'SHOWROOM THIỆN LINH', bg1: '#1E1711', bg2: '#5B4028', accent: '#E8B86D', motif: 0 },
    { w: 720, h: 960, title: 'VÁN ÉP CHẤT LƯỢNG CAO', bg1: '#121B26', bg2: '#2B4A67', accent: '#9AD0FF', motif: 1 },
    { w: 800, h: 800, title: 'DÂY CHUYỀN ÉP NÓNG', bg1: '#18241E', bg2: '#315442', accent: '#A8E6C3', motif: 2 },
    { w: 960, h: 640, title: 'KHO NGUYÊN LIỆU GỖ', bg1: '#23191F', bg2: '#543347', accent: '#F7C2DC', motif: 3 },
    { w: 720, h: 960, title: 'KIỂM ĐỊNH TIÊU CHUẨN', bg1: '#1C2029', bg2: '#3C465C', accent: '#D8E3F8', motif: 4 },
    { w: 960, h: 640, title: 'XUẤT KHẨU QUỐC TẾ', bg1: '#271E14', bg2: '#63482B', accent: '#FFDCA6', motif: 5 },
    { w: 800, h: 800, title: 'ĐỘI NGŨ KỸ THUẬT', bg1: '#141E22', bg2: '#2C4954', accent: '#9BE3EB', motif: 0 },
    { w: 960, h: 640, title: 'CÔNG TRÌNH NỘI THẤT', bg1: '#221C18', bg2: '#584437', accent: '#F0C89B', motif: 1 },
    { w: 720, h: 960, title: 'BỀ MẶT VENEER TỰ NHIÊN', bg1: '#1A1C26', bg2: '#3B425E', accent: '#C6D4FF', motif: 2 },
    { w: 800, h: 800, title: 'NHÀ MÁY HIỆN ĐẠI', bg1: '#1B2219', bg2: '#3B4E36', accent: '#CBEBBE', motif: 3 },
    { w: 960, h: 640, title: 'KIẾN TRÚC ĐƯƠNG ĐẠI', bg1: '#231A16', bg2: '#5A3D30', accent: '#F6CCA8', motif: 4 },
    { w: 720, h: 960, title: 'GIẢI PHÁP CÔNG NGHIỆP', bg1: '#131A24', bg2: '#2D415E', accent: '#B4D6FF', motif: 5 },
  ];

  const list: Gallery3DUploadedPhoto[] = [];
  for (let i = 0; i < count; i += 1) {
    const sc = specs[i % specs.length];
    const ratio = sc.w / sc.h;
    list.push({
      id: `demo_photo_${i + 1}`,
      name: `${sc.title} (${i + 1})`,
      objectUrl: '',
      width: sc.w,
      height: sc.h,
      aspectRatio: ratio,
      orientation: ratio > 1.12 ? 'landscape' : ratio < 0.88 ? 'portrait' : 'square',
    });
  }
  return list;
}

function renderDemoPhotoCanvas(
  photo: Gallery3DUploadedPhoto,
  targetW: number,
  targetH: number,
  index: number
): HTMLCanvasElement {
  const palettes = [
    { bg1: '#1E1711', bg2: '#5B4028', wall: '#8D6A46', accent: '#E8B86D' },
    { bg1: '#121B26', bg2: '#2B4A67', wall: '#4B7499', accent: '#9AD0FF' },
    { bg1: '#18241E', bg2: '#315442', wall: '#55806A', accent: '#A8E6C3' },
    { bg1: '#23191F', bg2: '#543347', wall: '#855371', accent: '#F7C2DC' },
    { bg1: '#1C2029', bg2: '#3C465C', wall: '#687594', accent: '#D8E3F8' },
    { bg1: '#271E14', bg2: '#63482B', wall: '#9A7548', accent: '#FFDCA6' },
  ];
  const pal = palettes[index % palettes.length];
  const w = Math.max(64, Math.round(targetW));
  const h = Math.max(64, Math.round(targetH));

  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) return c;

  const grad = ctx.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, pal.bg1);
  grad.addColorStop(0.55, pal.bg2);
  grad.addColorStop(1, pal.bg1);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  const glow = ctx.createRadialGradient(w * 0.35, h * 0.28, w * 0.04, w * 0.35, h * 0.28, w * 0.65);
  glow.addColorStop(0, pal.accent);
  glow.addColorStop(1, 'transparent');
  ctx.save();
  ctx.globalAlpha = 0.28;
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();

  const motif = index % 5;
  ctx.save();
  if (motif === 0) {
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.44, Math.min(w, h) * 0.25, Math.PI, 0);
    ctx.lineTo(w * 0.5 + Math.min(w, h) * 0.25, h * 0.78);
    ctx.lineTo(w * 0.5 - Math.min(w, h) * 0.25, h * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = pal.wall;
    ctx.fillRect(w * 0.36, h * 0.56, w * 0.28, h * 0.24);
  } else if (motif === 1) {
    ctx.globalAlpha = 0.25;
    for (let s = 0; s < 8; s += 1) {
      ctx.fillStyle = s % 2 === 0 ? pal.accent : pal.wall;
      ctx.fillRect(w * (0.12 + s * 0.098), h * 0.15, w * 0.05, h * 0.66);
    }
  } else if (motif === 2) {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = Math.max(2, w * 0.008);
    ctx.globalAlpha = 0.65;
    ctx.strokeRect(w * 0.18, h * 0.2, w * 0.28, h * 0.42);
    ctx.strokeRect(w * 0.54, h * 0.25, w * 0.28, h * 0.42);
  } else if (motif === 3) {
    ctx.fillStyle = pal.wall;
    ctx.fillRect(w * 0.22, h * 0.26, w * 0.56, h * 0.48);
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = Math.max(2, w * 0.006);
    ctx.strokeRect(w * 0.26, h * 0.3, w * 0.48, h * 0.4);
  } else {
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = Math.max(2, w * 0.008);
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.46, Math.min(w, h) * 0.24, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();

  const vig = ctx.createLinearGradient(0, h * 0.65, 0, h);
  vig.addColorStop(0, 'transparent');
  vig.addColorStop(1, 'rgba(0,0,0,0.62)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, h * 0.65, w, h * 0.35);

  ctx.fillStyle = 'rgba(255,255,255,0.86)';
  ctx.font = `700 ${Math.max(12, Math.round(Math.min(w, h) * 0.042))}px "Be Vietnam Pro", sans-serif`;
  ctx.textAlign = 'left';
  const label = photo.name.replace(/\s*\(\d+\)$/, '');
  ctx.fillText(`#${String(index + 1).padStart(2, '0')} · ${label}`, w * 0.06, h * 0.91);
  return c;
}

function drawVideoFramedToCanvas(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  globalFitMode: Gallery3DPhotoFitMode,
  framing: PhotoFramingConfig
): void {
  if (video.readyState < 2) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const vw = video.videoWidth || canvas.width;
  const vh = video.videoHeight || canvas.height;
  drawFramedSourceToCanvas(
    ctx,
    video,
    vw,
    vh,
    0,
    0,
    canvas.width,
    canvas.height,
    globalFitMode,
    framing
  );
}

function applyFramedVideoUV(
  texture: THREE.Texture,
  srcAspect: number,
  dstAspect: number,
  globalFitMode: Gallery3DPhotoFitMode,
  framing: PhotoFramingConfig
): void {
  if (!Number.isFinite(srcAspect) || !Number.isFinite(dstAspect) || srcAspect <= 0 || dstAspect <= 0) {
    return;
  }
  const fw = computeFramedWindow(
    srcAspect * 1000,
    1000,
    0,
    0,
    dstAspect * 1000,
    1000,
    globalFitMode,
    framing
  );
  texture.repeat.set(fw.swNorm, fw.shNorm);
  // Three.js VideoTexture has flipY=true, so Y origin is bottom (1 - sy - sh)
  texture.offset.set(fw.sxNorm, 1 - fw.syNorm - fw.shNorm);
}

async function createVideoTextureEntry(
  photo: Gallery3DUploadedPhoto,
  dstW: number,
  dstH: number,
  maxAnisotropy: number,
  forExport: boolean,
  globalFitMode: Gallery3DPhotoFitMode,
  framing: PhotoFramingConfig
): Promise<Gallery3DTextureEntry> {
  const video = document.createElement('video');
  video.muted = true;
  video.loop = true;
  video.playsInline = true;
  video.preload = 'auto';

  let tempOwnedUrl: string | null = null;
  if (photo.objectUrl) {
    video.src = photo.objectUrl;
  } else if (photo.file) {
    tempOwnedUrl = URL.createObjectURL(photo.file);
    video.src = tempOwnedUrl;
  }

  await new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => resolve(), 4000);
    const done = () => {
      window.clearTimeout(timer);
      resolve();
    };
    video.onloadeddata = done;
    video.onerror = done;
  });

  const safeDur =
    Number.isFinite(video.duration) && video.duration > 0.1
      ? video.duration
      : photo.durationSec && photo.durationSec > 0.1
      ? photo.durationSec
      : 6;

  const srcAspect =
    video.videoWidth > 0 && video.videoHeight > 0
      ? video.videoWidth / video.videoHeight
      : photo.aspectRatio || 1;
  const dstAspect = dstW / Math.max(1, dstH);

  const needsCanvasTransform =
    forExport ||
    Math.abs(framing.rotationDeg || 0) > 0.25 ||
    framing.displayMode === 'pad_blur' ||
    framing.displayMode === 'pad_color';

  // Live preview without rotation/matte uses GPU-native THREE.VideoTexture (zero CPU copy, 60fps!)
  if (!needsCanvasTransform) {
    const texture = new THREE.VideoTexture(video);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
    texture.generateMipmaps = false;
    texture.minFilter = THREE.LinearFilter;
    texture.magFilter = THREE.LinearFilter;
    applyFramedVideoUV(texture, srcAspect, dstAspect, globalFitMode, framing);
    texture.needsUpdate = true;

    let wasPlaying = false;

    const syncLive = (timeSec: number, isPlaying: boolean, forceSeek = false) => {
      const target = Math.max(0, timeSec) % safeDur;
      if (isPlaying) {
        if ((forceSeek || !wasPlaying) && !video.seeking && Math.abs(video.currentTime - target) > 0.12) {
          try {
            video.currentTime = target;
          } catch {
            // ignore
          }
        }
        if (video.paused) {
          void video.play().catch(() => {});
        }
      } else {
        if (!video.paused) {
          video.pause();
        }
        if ((forceSeek || wasPlaying) && !video.seeking && Math.abs(video.currentTime - target) > 0.04) {
          try {
            video.currentTime = target;
          } catch {
            // ignore
          }
        }
      }
      wasPlaying = isPlaying;
    };

    return {
      photoId: photo.id,
      texture,
      isVideo: true,
      syncLive,
      dispose: () => {
        video.pause();
        video.removeAttribute('src');
        video.load();
        if (tempOwnedUrl) {
          URL.revokeObjectURL(tempOwnedUrl);
          tempOwnedUrl = null;
        }
        texture.dispose();
      },
    };
  }

  // Export pipeline OR rotated/blurred-padding preview uses CanvasTexture with exact framed draw
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(32, Math.round(dstW));
  canvas.height = Math.max(32, Math.round(dstH));
  drawVideoFramedToCanvas(video, canvas, globalFitMode, framing);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  type VideoWithRVFC = HTMLVideoElement & {
    requestVideoFrameCallback?: (cb: () => void) => number;
    cancelVideoFrameCallback?: (id: number) => void;
  };
  const vWithCb = video as VideoWithRVFC;
  let wasPlayingCanvas = false;

  const syncLiveCanvas = (timeSec: number, isPlaying: boolean, forceSeek = false) => {
    const target = Math.max(0, timeSec) % safeDur;
    if (isPlaying) {
      if ((forceSeek || !wasPlayingCanvas) && !video.seeking && Math.abs(video.currentTime - target) > 0.12) {
        try {
          video.currentTime = target;
        } catch {
          // ignore
        }
      }
      if (video.paused) {
        void video.play().catch(() => {});
      }
    } else {
      if (!video.paused) {
        video.pause();
      }
      if ((forceSeek || wasPlayingCanvas) && !video.seeking && Math.abs(video.currentTime - target) > 0.04) {
        try {
          video.currentTime = target;
        } catch {
          // ignore
        }
      }
    }
    wasPlayingCanvas = isPlaying;
    if (video.readyState >= 2) {
      drawVideoFramedToCanvas(video, canvas, globalFitMode, framing);
      texture.needsUpdate = true;
    }
  };

  const seekAndDrawExact = async (timeSec: number): Promise<void> => {
    if (!video.paused) {
      video.pause();
    }
    const target = Math.max(0, timeSec) % safeDur;
    if (Math.abs(video.currentTime - target) > 0.008) {
      await new Promise<void>((resolve) => {
        const timer = window.setTimeout(() => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }, 600);
        const onSeeked = () => {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          if (typeof vWithCb.requestVideoFrameCallback === 'function') {
            let rvfcId = 0;
            const guard = window.setTimeout(() => {
              vWithCb.cancelVideoFrameCallback?.(rvfcId);
              resolve();
            }, 90);
            rvfcId = vWithCb.requestVideoFrameCallback(() => {
              window.clearTimeout(guard);
              resolve();
            });
          } else {
            resolve();
          }
        };
        video.addEventListener('seeked', onSeeked, { once: true });
        try {
          video.currentTime = target;
        } catch {
          window.clearTimeout(timer);
          video.removeEventListener('seeked', onSeeked);
          resolve();
        }
      });
    }
    drawVideoFramedToCanvas(video, canvas, globalFitMode, framing);
    texture.needsUpdate = true;
  };

  return {
    photoId: photo.id,
    texture,
    isVideo: true,
    syncLive: syncLiveCanvas,
    seekAndDrawExact,
    dispose: () => {
      video.pause();
      video.removeAttribute('src');
      video.load();
      if (tempOwnedUrl) {
        URL.revokeObjectURL(tempOwnedUrl);
        tempOwnedUrl = null;
      }
      texture.dispose();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

export async function buildSinglePhotoTextureEntry(
  p: Gallery3DUploadedPhoto,
  photoIndex: number,
  config: Gallery3DConfig,
  maxAnisotropy: number,
  options: { highRes?: boolean; maxSideOverride?: number; forExport?: boolean } = {}
): Promise<Gallery3DTextureEntry> {
  const maxSide =
    options.maxSideOverride ?? (options.highRes ? MAX_EXPORT_TEX : MAX_PREVIEW_TEX);
  const forExport = Boolean(options.forExport);

  const framing = resolvePhotoFraming(p, config.photoFramings, config.activeTemplateId);
  const targetRatio = resolveEffectiveCardAspect(p, config, config.activeTemplateId);

  const dstW = targetRatio >= 1 ? maxSide : Math.round(maxSide * targetRatio);
  const dstH = targetRatio >= 1 ? Math.round(maxSide / targetRatio) : maxSide;

  const isVideo =
    p.mediaType === 'video' || Boolean(p.file && p.file.type.startsWith('video/'));

  if (isVideo && (p.objectUrl || p.file)) {
    const videoMaxSide = options.highRes ? 1920 : 1280;
    const vW = targetRatio >= 1 ? videoMaxSide : Math.round(videoMaxSide * targetRatio);
    const vH = targetRatio >= 1 ? Math.round(videoMaxSide / targetRatio) : videoMaxSide;
    return createVideoTextureEntry(
      p,
      vW,
      vH,
      maxAnisotropy,
      forExport,
      config.fitMode,
      framing
    );
  }

  let canvas: HTMLCanvasElement;
  if (!p.file && !p.objectUrl) {
    const naturalW = targetRatio >= 1 ? dstW : Math.round((p.aspectRatio || 1) * dstH);
    const naturalH = targetRatio >= 1 ? Math.round(naturalW / (p.aspectRatio || 1)) : dstH;
    const rawDemo = renderDemoPhotoCanvas(
      p,
      Math.max(120, naturalW),
      Math.max(120, naturalH),
      photoIndex
    );
    canvas = document.createElement('canvas');
    canvas.width = Math.max(16, Math.round(dstW));
    canvas.height = Math.max(16, Math.round(dstH));
    const ctx = canvas.getContext('2d');
    if (ctx) {
      drawFramedSourceToCanvas(
        ctx,
        rawDemo,
        rawDemo.width,
        rawDemo.height,
        0,
        0,
        canvas.width,
        canvas.height,
        config.fitMode,
        framing
      );
    }
  } else {
    try {
      const bmp = await decodeSourceToBitmap(p.file, p.objectUrl, maxSide);
      try {
        canvas = drawFramedBitmapToCanvas(bmp, dstW, dstH, config.fitMode, framing);
      } finally {
        bmp.close();
      }
    } catch {
      canvas = renderDemoPhotoCanvas(p, dstW, dstH, photoIndex);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, Math.min(8, maxAnisotropy));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return {
    photoId: p.id,
    texture,
    isVideo: false,
    dispose: () => {
      texture.dispose();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

export async function buildPhotoTextures(
  photos: Gallery3DUploadedPhoto[],
  config: Gallery3DConfig,
  maxAnisotropy: number,
  options: { highRes?: boolean; maxSideOverride?: number; forExport?: boolean } = {}
): Promise<Map<string, Gallery3DTextureEntry>> {
  const activePhotos =
    config.photoCountLimit > 0 ? photos.slice(0, config.photoCountLimit) : photos;
  const map = new Map<string, Gallery3DTextureEntry>();

  for (let i = 0; i < activePhotos.length; i += 1) {
    const p = activePhotos[i];
    const entry = await buildSinglePhotoTextureEntry(
      p,
      i,
      config,
      maxAnisotropy,
      options
    );
    map.set(p.id, entry);

    // Yield periodically when decoding 20-30 photos so UI never freezes
    if (i % 4 === 3) {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  return map;
}
