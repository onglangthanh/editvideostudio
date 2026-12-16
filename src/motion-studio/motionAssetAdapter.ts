import { repoListBrandAssets } from '../template-studio/templateRepository';
import { BrandAssetItem } from '../types/template';
import { registerBrandFontAssetsBatch } from '../utils/brandFontRegistry';
import { MotionUserInputs, MotionUserPhotoInput } from './types';

export type MotionDecodedBitmap = ImageBitmap | HTMLImageElement;

export interface DecodedMotionPhoto {
  id: string;
  name: string;
  bitmap: MotionDecodedBitmap;
  width: number;
  height: number;
}

export interface LoadedMotionAssets {
  photos: DecodedMotionPhoto[];
  logoBitmap: MotionDecodedBitmap | null;
  audioBlob: Blob | null;
  audioName: string | null;
  dispose: () => void;
}

export interface BrandQuickAssetSummary {
  logos: BrandAssetItem[];
  audios: BrandAssetItem[];
}

export async function listSelectableMotionBrandAssets(): Promise<BrandQuickAssetSummary> {
  const all = await repoListBrandAssets().catch(() => [] as BrandAssetItem[]);
  const fonts = all.filter((a) => a.mediaType === 'font');
  if (fonts.length > 0) {
    await registerBrandFontAssetsBatch(fonts).catch(() => {});
  }
  return {
    logos: all.filter(
      (a) =>
        a.mediaType === 'image' &&
        (a.category === 'company_logo' ||
          a.category === 'light_dark_logo' ||
          a.category === 'watermark' ||
          a.folderId === 'folder_logo')
    ),
    audios: all.filter((a) => a.mediaType === 'audio'),
  };
}

async function decodeFileToBoundedBitmap(
  source: Blob,
  maxSidePx: number
): Promise<ImageBitmap> {
  if (typeof createImageBitmap === 'function') {
    const raw = await createImageBitmap(source);
    const maxDim = Math.max(raw.width, raw.height);
    if (maxDim <= maxSidePx) {
      return raw;
    }
    const scale = maxSidePx / maxDim;
    const targetW = Math.max(2, Math.round(raw.width * scale));
    const targetH = Math.max(2, Math.round(raw.height * scale));
    try {
      const resized = await createImageBitmap(raw, {
        resizeWidth: targetW,
        resizeHeight: targetH,
        resizeQuality: 'high',
      });
      raw.close();
      return resized;
    } catch {
      // Fallback canvas downscale
      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(raw, 0, 0, targetW, targetH);
      }
      raw.close();
      return await createImageBitmap(c);
    }
  }

  // Fallback via Image element
  const url = URL.createObjectURL(source);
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

async function createSamplePhotoBitmap(
  index: number,
  accentColor: string,
  width = 720,
  height = 900
): Promise<ImageBitmap> {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (ctx) {
    const scenes = [
      { bg1: '#231C16', bg2: '#5A422B', wall: '#8C6B49', lit: '#F6DFB8', label: 'NỘI THẤT GỖ ẤM' },
      { bg1: '#111A24', bg2: '#274259', wall: '#466D8E', lit: '#D7EBFF', label: 'KHÔNG GIAN KÍNH' },
      { bg1: '#18241E', bg2: '#2E4C3E', wall: '#507A65', lit: '#DDF7E8', label: 'VẬT LIỆU TỰ NHIÊN' },
      { bg1: '#231920', bg2: '#4A2E3E', wall: '#7E506A', lit: '#FCE0EF', label: 'SHOWROOM SANG TRỌNG' },
      { bg1: '#1C1F26', bg2: '#394150', wall: '#667185', lit: '#EEF2F8', label: 'BỀ MẶT ĐÁ & KIM LOẠI' },
      { bg1: '#2B2217', bg2: '#644B2D', wall: '#9E794B', lit: '#FFEAC7', label: 'ÁNH SÁNG STUDIO' },
    ];
    const sc = scenes[index % scenes.length];

    // Sky / backdrop studio gradient
    const grad = ctx.createLinearGradient(0, 0, width, height);
    grad.addColorStop(0, sc.bg1);
    grad.addColorStop(0.55, sc.bg2);
    grad.addColorStop(1, sc.bg1);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);

    // Warm sunlit radial bloom
    const glow = ctx.createRadialGradient(
      width * (0.28 + (index % 3) * 0.22),
      height * 0.26,
      width * 0.04,
      width * (0.28 + (index % 3) * 0.22),
      height * 0.26,
      width * 0.65
    );
    glow.addColorStop(0, sc.lit);
    glow.addColorStop(0.35, accentColor);
    glow.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // Architectural motif unique per index (arch, slats, pedestal, window light, monolith)
    const motif = index % 6;
    if (motif === 0) {
      // Sunlit architectural arch & studio pedestal
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.42, width * 0.26, Math.PI, 0);
      ctx.lineTo(width * 0.76, height * 0.78);
      ctx.lineTo(width * 0.24, height * 0.78);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = sc.wall;
      ctx.fillRect(width * 0.34, height * 0.56, width * 0.32, height * 0.26);
      ctx.fillStyle = sc.lit;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.46, width * 0.09, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    } else if (motif === 1) {
      // Vertical timber slats + diagonal window light beam
      ctx.save();
      ctx.globalAlpha = 0.24;
      for (let s = 0; s < 10; s += 1) {
        ctx.fillStyle = s % 2 === 0 ? sc.lit : sc.wall;
        ctx.fillRect(width * (0.1 + s * 0.082), height * 0.14, width * 0.045, height * 0.68);
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.globalAlpha = 0.14;
      ctx.beginPath();
      ctx.moveTo(0, height * 0.15);
      ctx.lineTo(width, height * 0.42);
      ctx.lineTo(width, height * 0.78);
      ctx.lineTo(0, height * 0.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    } else if (motif === 2) {
      // Twin interior frames & sculptural floor horizon
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(0, height * 0.72, width, height * 0.28);
      ctx.strokeStyle = sc.lit;
      ctx.lineWidth = Math.max(2, width * 0.006);
      ctx.globalAlpha = 0.65;
      ctx.strokeRect(width * 0.16, height * 0.2, width * 0.3, height * 0.38);
      ctx.strokeRect(width * 0.54, height * 0.24, width * 0.3, height * 0.38);
      ctx.fillStyle = accentColor;
      ctx.globalAlpha = 0.35;
      ctx.fillRect(width * 0.2, height * 0.24, width * 0.22, height * 0.3);
      ctx.fillRect(width * 0.58, height * 0.28, width * 0.22, height * 0.3);
      ctx.globalAlpha = 1;
    } else if (motif === 3) {
      // Sleek product podium & rim highlight
      ctx.fillStyle = 'rgba(255,255,255,0.09)';
      ctx.beginPath();
      ctx.ellipse(width * 0.5, height * 0.68, width * 0.3, height * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = sc.wall;
      ctx.beginPath();
      ctx.roundRect(width * 0.32, height * 0.3, width * 0.36, height * 0.38, width * 0.04);
      ctx.fill();
      ctx.strokeStyle = sc.lit;
      ctx.lineWidth = Math.max(2, width * 0.005);
      ctx.globalAlpha = 0.7;
      ctx.strokeRect(width * 0.36, height * 0.34, width * 0.28, height * 0.3);
      ctx.globalAlpha = 1;
    } else if (motif === 4) {
      // Architectural isometric steps / façade grid
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      for (let step = 0; step < 5; step += 1) {
        const wStep = width * (0.76 - step * 0.11);
        ctx.fillRect((width - wStep) * 0.5, height * (0.28 + step * 0.1), wStep, height * 0.075);
      }
    } else {
      // Circular gallery spotlight & soft horizon
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(0, height * 0.68, width, height * 0.32);
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = Math.max(2, width * 0.008);
      ctx.globalAlpha = 0.75;
      ctx.beginPath();
      ctx.arc(width * 0.5, height * 0.44, width * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = sc.lit;
      ctx.globalAlpha = 0.22;
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Subtle film vignette & clean studio index tag in top-left corner
    const vig = ctx.createLinearGradient(0, height * 0.65, 0, height);
    vig.addColorStop(0, 'transparent');
    vig.addColorStop(1, 'rgba(0,0,0,0.58)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, height * 0.65, width, height * 0.35);

    ctx.fillStyle = 'rgba(255,255,255,0.72)';
    ctx.font = `700 ${Math.round(width * 0.036)}px monospace`;
    ctx.textAlign = 'left';
    ctx.fillText(`DEMO ${String(index + 1).padStart(2, '0')} · ${sc.label}`, width * 0.07, height * 0.92);
  }
  return createImageBitmap(c);
}

export async function createUserPhotoInputFromFile(
  file: File
): Promise<MotionUserPhotoInput> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const bmp = await decodeFileToBoundedBitmap(file, 1440);
    const width = bmp.width;
    const height = bmp.height;
    bmp.close();
    return {
      id: `mphoto_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      file,
      objectUrl,
      width,
      height,
    };
  } catch (err) {
    URL.revokeObjectURL(objectUrl);
    throw err;
  }
}

/**
 * Loads ONLY the selected assets needed by the active render/export job,
 * downscaling photos safely to protect mobile RAM and providing full cleanup.
 */
export async function loadMotionAssetsForRender(
  inputs: MotionUserInputs,
  options: {
    maxPhotoSidePx: number;
    fallbackPhotoCount: number;
    accentColor: string;
  }
): Promise<LoadedMotionAssets> {
  const decodedPhotos: DecodedMotionPhoto[] = [];

  for (let i = 0; i < inputs.photos.length; i += 1) {
    const p = inputs.photos[i];
    try {
      let blob: Blob | null = p.file ?? null;
      if (!blob && p.objectUrl) {
        const res = await fetch(p.objectUrl);
        if (res.ok) blob = await res.blob();
      }
      if (blob) {
        const bitmap = await decodeFileToBoundedBitmap(blob, options.maxPhotoSidePx);
        decodedPhotos.push({
          id: p.id,
          name: p.name,
          bitmap,
          width: bitmap.width,
          height: bitmap.height,
        });
      }
    } catch {
      // Skip unreadable single photo safely
    }
  }

  // Used during template quick preview & Admin test preview when no user photos are uploaded yet
  if (decodedPhotos.length === 0 && options.fallbackPhotoCount > 0) {
    const sampleH = Math.max(360, Math.min(900, options.maxPhotoSidePx));
    const sampleW = Math.round(sampleH * 0.8);
    for (let i = 0; i < options.fallbackPhotoCount; i += 1) {
      const bitmap = await createSamplePhotoBitmap(i, options.accentColor, sampleW, sampleH);
      decodedPhotos.push({
        id: `sample_${i}`,
        name: `Sample ${i + 1}`,
        bitmap,
        width: bitmap.width,
        height: bitmap.height,
      });
    }
  }

  let logoBitmap: ImageBitmap | null = null;
  let audioBlob: Blob | null = null;
  let audioName: string | null = null;

  if (inputs.customAudioFile) {
    audioBlob = inputs.customAudioFile;
    audioName = inputs.customAudioFile.name;
  }

  if ((inputs.useLogo && inputs.logoAssetId) || (inputs.useAudio && inputs.audioAssetId && !audioBlob)) {
    const brandAssets = await repoListBrandAssets().catch(() => [] as BrandAssetItem[]);
    const fonts = brandAssets.filter((a) => a.mediaType === 'font');
    if (fonts.length > 0) {
      await registerBrandFontAssetsBatch(fonts).catch(() => {});
    }

    if (inputs.useLogo && inputs.logoAssetId) {
      const logoAsset = brandAssets.find(
        (a) => a.id === inputs.logoAssetId && a.mediaType === 'image' && a.blob
      );
      if (logoAsset?.blob) {
        logoBitmap = await decodeFileToBoundedBitmap(logoAsset.blob, 640).catch(() => null);
      }
    }

    if (inputs.useAudio && inputs.audioAssetId && !audioBlob) {
      const audioAsset = brandAssets.find(
        (a) => a.id === inputs.audioAssetId && a.mediaType === 'audio' && a.blob
      );
      if (audioAsset?.blob) {
        audioBlob = audioAsset.blob;
        audioName = audioAsset.name;
      }
    }
  }

  const dispose = () => {
    for (const p of decodedPhotos) {
      try {
        if ('close' in p.bitmap && typeof p.bitmap.close === 'function') {
          p.bitmap.close();
        }
      } catch {
        // ignore
      }
    }
    decodedPhotos.length = 0;
    if (logoBitmap) {
      try {
        if ('close' in logoBitmap && typeof logoBitmap.close === 'function') {
          logoBitmap.close();
        }
      } catch {
        // ignore
      }
      logoBitmap = null;
    }
  };

  return {
    photos: decodedPhotos,
    logoBitmap,
    audioBlob,
    audioName,
    dispose,
  };
}
