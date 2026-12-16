import * as THREE from 'three';
import { Gallery3DChoreographyPlan } from './choreographyPlanner';
import {
  Gallery3DConfig,
  Gallery3DElementTimingMode,
  Gallery3DTemplateId,
} from './types';

export interface TextPlaqueTextureResult {
  texture: THREE.CanvasTexture;
  planeWidth: number;
  planeHeight: number;
  hasBackingPlate: boolean;
  hasContent: boolean;
  dispose: () => void;
}

export interface LogoBadgeTextureResult {
  texture: THREE.CanvasTexture;
  planeWidth: number;
  planeHeight: number;
  isCircularMedallion: boolean;
  hasGoldPlaque: boolean;
  dispose: () => void;
}

export interface BrandPoseOutput {
  pos: THREE.Vector3;
  rot: THREE.Euler;
  scale: number;
  alpha: number;
  haloIntensity: number;
  visible: boolean;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function hexToRgba(hex: string, alpha: number): string {
  const col = new THREE.Color(hex || '#D4A359');
  const r = Math.round(col.r * 255);
  const g = Math.round(col.g * 255);
  const b = Math.round(col.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${clamp01(alpha)})`;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const paragraphs = clean.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let current = words[0];
    for (let i = 1; i < words.length; i += 1) {
      const candidate = `${current} ${words[i]}`;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        lines.push(current);
        current = words[i];
        if (lines.length >= maxLines) break;
      }
    }
    if (lines.length < maxLines) {
      lines.push(current);
    }
    if (lines.length >= maxLines) break;
  }

  return lines.slice(0, maxLines);
}

export async function ensureFontReadyForCanvas(fontFamily: string): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load(`700 64px "${fontFamily}"`),
        document.fonts.load(`500 32px "${fontFamily}"`),
      ]),
      new Promise((resolve) => window.setTimeout(resolve, 450)),
    ]);
  } catch {
    // Font fallback handled cleanly by Canvas2D font stack
  }
}

export function createTextPlaqueTexture(
  config: Gallery3DConfig,
  maxAnisotropy: number
): TextPlaqueTextureResult {
  const title = (config.textTitle || '').trim();
  const subtitle = (config.textSubtitle || '').trim();
  const hasContent = Boolean(title || subtitle);

  const canvas = document.createElement('canvas');
  canvas.width = 1280;
  canvas.height = 384;
  const ctx = canvas.getContext('2d');

  if (ctx && hasContent) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const style = config.textBackdropStyle;
    const textCol = config.textColor || '#F5F5F7';
    const accentCol = config.textAccentColor || config.lightColor || '#D4A359';
    const font = `"${config.textFontFamily || 'Plus Jakarta Sans'}", "Be Vietnam Pro", sans-serif`;

    const padX = 56;
    const padY = 44;
    const cardW = w - padX * 2;
    const cardH = h - padY * 2;
    const radius = 28;

    if (style === 'glass') {
      const bgGrad = ctx.createLinearGradient(padX, padY, padX + cardW, padY + cardH);
      bgGrad.addColorStop(0, 'rgba(14, 17, 24, 0.80)');
      bgGrad.addColorStop(0.55, 'rgba(20, 24, 34, 0.72)');
      bgGrad.addColorStop(1, 'rgba(11, 13, 19, 0.84)');

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(padX, padY, cardW, cardH, radius);
      ctx.fillStyle = bgGrad;
      ctx.fill();

      // Subtle diagonal glass highlight sheen
      const sheen = ctx.createLinearGradient(padX, padY, padX + cardW * 0.65, padY + cardH);
      sheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
      sheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.03)');
      sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = sheen;
      ctx.fill();

      ctx.strokeStyle = hexToRgba(accentCol, 0.65);
      ctx.lineWidth = 3;
      ctx.stroke();

      // Top inner accent line
      ctx.fillStyle = hexToRgba(accentCol, 0.85);
      ctx.beginPath();
      ctx.roundRect(w * 0.5 - 95, padY + 14, 190, 4, 2);
      ctx.fill();
      ctx.restore();
    } else if (style === 'metallic') {
      const bgGrad = ctx.createLinearGradient(padX, padY, padX, padY + cardH);
      bgGrad.addColorStop(0, 'rgba(22, 25, 33, 0.94)');
      bgGrad.addColorStop(0.5, 'rgba(14, 16, 22, 0.95)');
      bgGrad.addColorStop(1, 'rgba(20, 23, 30, 0.94)');

      ctx.save();
      ctx.beginPath();
      ctx.roundRect(padX, padY, cardW, cardH, 18);
      ctx.fillStyle = bgGrad;
      ctx.fill();

      // Outer brushed gold/silver frame
      ctx.strokeStyle = hexToRgba(accentCol, 0.88);
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Inner architectural hairline
      ctx.beginPath();
      ctx.roundRect(padX + 12, padY + 12, cardW - 24, cardH - 24, 10);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    } else if (style === 'glow') {
      // Soft radial luminous aura behind borderless text
      const aura = ctx.createRadialGradient(w * 0.5, h * 0.5, 24, w * 0.5, h * 0.5, w * 0.44);
      aura.addColorStop(0, hexToRgba(accentCol, 0.24));
      aura.addColorStop(0.55, 'rgba(10, 12, 18, 0.42)');
      aura.addColorStop(1, 'rgba(10, 12, 18, 0)');
      ctx.fillStyle = aura;
      ctx.fillRect(0, 0, w, h);
    } else {
      // Minimal dark soft scrim only so letters stay sharp over bright cards
      const scrim = ctx.createRadialGradient(w * 0.5, h * 0.5, 20, w * 0.5, h * 0.5, w * 0.42);
      scrim.addColorStop(0, 'rgba(8, 10, 14, 0.48)');
      scrim.addColorStop(1, 'rgba(8, 10, 14, 0)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, w, h);
    }

    const maxTextWidth = cardW - 96;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Measure & shrink title size gracefully so long Vietnamese titles fit cleanly
    let titleSize = subtitle ? 64 : 74;
    let titleLines: string[] = [];
    while (titleSize >= 38) {
      ctx.font = `700 ${titleSize}px ${font}`;
      titleLines = wrapTextLines(ctx, title, maxTextWidth, 2);
      const widest = titleLines.reduce((acc, l) => Math.max(acc, ctx.measureText(l).width), 0);
      if (widest <= maxTextWidth && titleLines.length <= 2) break;
      titleSize -= 4;
    }

    let subSize = 31;
    let subLines: string[] = [];
    if (subtitle) {
      while (subSize >= 22) {
        ctx.font = `500 ${subSize}px ${font}`;
        subLines = wrapTextLines(ctx, subtitle, maxTextWidth, 1);
        if (
          subLines.length > 0 &&
          ctx.measureText(subLines[0]).width <= maxTextWidth
        ) {
          break;
        }
        subSize -= 2;
      }
    }

    const lineGap = titleLines.length > 1 ? titleSize * 1.12 : 0;
    const titleBlockH = titleLines.length > 0 ? titleSize + lineGap * (titleLines.length - 1) : 0;
    const subGap = titleLines.length > 0 && subLines.length > 0 ? 22 : 0;
    const totalContentH = titleBlockH + subGap + (subLines.length > 0 ? subSize : 0);

    let cursorY = h * 0.5 - totalContentH * 0.5 + (titleLines.length > 0 ? titleSize * 0.5 : subSize * 0.5);

    if (titleLines.length > 0) {
      ctx.save();
      ctx.font = `700 ${titleSize}px ${font}`;
      ctx.fillStyle = textCol;
      ctx.shadowColor = style === 'glow' ? hexToRgba(accentCol, 0.72) : 'rgba(0, 0, 0, 0.78)';
      ctx.shadowBlur = style === 'glow' ? 24 : 14;
      ctx.shadowOffsetY = 4;

      for (let i = 0; i < titleLines.length; i += 1) {
        ctx.fillText(titleLines[i], w * 0.5, cursorY);
        cursorY += lineGap || titleSize;
      }
      ctx.restore();
    }

    if (subLines.length > 0) {
      if (titleLines.length > 0) {
        // Subtle accent divider bar
        const divY = cursorY - (lineGap > 0 ? lineGap * 0.3 : titleSize * 0.35) + 6;
        ctx.fillStyle = hexToRgba(accentCol, 0.78);
        ctx.fillRect(w * 0.5 - 64, divY, 128, 2.5);
        cursorY = divY + subGap + subSize * 0.35;
      }
      ctx.save();
      ctx.font = `600 ${subSize}px ${font}`;
      ctx.fillStyle = style === 'minimal' ? textCol : accentCol;
      ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
      ctx.shadowBlur = 10;
      ctx.shadowOffsetY = 2;
      ctx.fillText(subLines[0], w * 0.5, cursorY);
      ctx.restore();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const hasBackingPlate =
    hasContent && (config.textBackdropStyle === 'glass' || config.textBackdropStyle === 'metallic');

  return {
    texture,
    planeWidth: 3.45,
    planeHeight: 1.035,
    hasBackingPlate,
    hasContent,
    dispose: () => {
      texture.dispose();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

export async function loadLogoImage(
  logoSourceUrl: string | null
): Promise<HTMLImageElement | ImageBitmap | null> {
  if (!logoSourceUrl) return null;

  try {
    if (typeof createImageBitmap === 'function' && !logoSourceUrl.startsWith('data:image/svg')) {
      const res = await fetch(logoSourceUrl);
      if (res.ok) {
        const blob = await res.blob();
        const bmp = await createImageBitmap(blob);
        const maxDim = Math.max(bmp.width, bmp.height);
        if (maxDim <= 512) return bmp;
        const scale = 512 / maxDim;
        const resized = await createImageBitmap(bmp, {
          resizeWidth: Math.max(2, Math.round(bmp.width * scale)),
          resizeHeight: Math.max(2, Math.round(bmp.height * scale)),
          resizeQuality: 'high',
        });
        bmp.close();
        return resized;
      }
    }
  } catch {
    // Fallback to Image element
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = logoSourceUrl;
  });
}

function drawDefaultVeneerEmblem(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  accentColor: string
): void {
  ctx.save();
  // Clean geometric stacked timber veneer emblem + minimal monogram ring
  const barW = radius * 1.05;
  const barH = radius * 0.17;
  const startX = cx - barW * 0.5;
  const startY = cy - radius * 0.42;
  const gap = radius * 0.23;

  const layers = [
    { xOff: -radius * 0.06, wFactor: 1.0, alpha: 0.96 },
    { xOff: radius * 0.06, wFactor: 0.92, alpha: 0.82 },
    { xOff: -radius * 0.04, wFactor: 0.98, alpha: 0.9 },
    { xOff: radius * 0.05, wFactor: 0.88, alpha: 0.78 },
  ];

  layers.forEach((layer, idx) => {
    ctx.fillStyle = hexToRgba(accentColor, layer.alpha);
    ctx.beginPath();
    ctx.roundRect(
      startX + layer.xOff,
      startY + idx * gap,
      barW * layer.wFactor,
      barH,
      barH * 0.4
    );
    ctx.fill();
  });

  // Clean brand caption underneath
  ctx.font = `700 ${Math.round(radius * 0.24)}px "Plus Jakarta Sans", "Be Vietnam Pro", sans-serif`;
  ctx.fillStyle = '#F5F5F7';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('THIỆN LINH', cx, cy + radius * 0.62);
  ctx.restore();
}

export function createLogoBadgeTexture(
  loadedImage: HTMLImageElement | ImageBitmap | null,
  config: Gallery3DConfig,
  maxAnisotropy: number
): LogoBadgeTextureResult {
  const frameStyle = config.logoFrameStyle;
  const accentCol = config.textAccentColor || config.lightColor || '#D4A359';

  const srcW =
    loadedImage instanceof ImageBitmap
      ? loadedImage.width
      : loadedImage
      ? loadedImage.naturalWidth || 512
      : 512;
  const srcH =
    loadedImage instanceof ImageBitmap
      ? loadedImage.height
      : loadedImage
      ? loadedImage.naturalHeight || 512
      : 512;
  const srcAspect = Math.max(0.35, Math.min(3.2, srcW / Math.max(1, srcH)));

  const canvas = document.createElement('canvas');
  let planeWidth = 1.15;
  let planeHeight = 1.15;

  if (frameStyle === 'none') {
    const baseSide = 512;
    if (srcAspect >= 1) {
      canvas.width = baseSide;
      canvas.height = Math.max(160, Math.round(baseSide / srcAspect));
      planeWidth = 1.35 * Math.min(1.5, Math.sqrt(srcAspect));
      planeHeight = planeWidth / srcAspect;
    } else {
      canvas.height = baseSide;
      canvas.width = Math.max(160, Math.round(baseSide * srcAspect));
      planeHeight = 1.25;
      planeWidth = planeHeight * srcAspect;
    }
  } else {
    canvas.width = 512;
    canvas.height = 512;
    planeWidth = 1.16;
    planeHeight = 1.16;
  }

  const ctx = canvas.getContext('2d');
  if (ctx) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (frameStyle === 'glass_medallion') {
      const cx = w * 0.5;
      const cy = h * 0.5;
      const r = w * 0.45;
      const bg = ctx.createRadialGradient(cx * 0.85, cy * 0.78, 12, cx, cy, r);
      bg.addColorStop(0, 'rgba(30, 35, 48, 0.88)');
      bg.addColorStop(1, 'rgba(11, 13, 18, 0.94)');

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();

      ctx.lineWidth = 6;
      ctx.strokeStyle = hexToRgba(accentCol, 0.85);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r - 12, 0, Math.PI * 2);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.stroke();
    } else if (frameStyle === 'gold_plaque') {
      const pad = 22;
      const side = w - pad * 2;
      const bg = ctx.createLinearGradient(pad, pad, w - pad, h - pad);
      bg.addColorStop(0, 'rgba(22, 25, 34, 0.96)');
      bg.addColorStop(0.5, 'rgba(13, 15, 20, 0.98)');
      bg.addColorStop(1, 'rgba(26, 29, 38, 0.96)');

      ctx.beginPath();
      ctx.roundRect(pad, pad, side, side, 48);
      ctx.fillStyle = bg;
      ctx.fill();

      ctx.lineWidth = 7;
      ctx.strokeStyle = hexToRgba(accentCol, 0.92);
      ctx.stroke();

      ctx.beginPath();
      ctx.roundRect(pad + 14, pad + 14, side - 28, side - 28, 36);
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
      ctx.stroke();
    }

    if (loadedImage) {
      const margin = frameStyle === 'none' ? 0.08 : 0.2;
      const availW = w * (1 - margin * 2);
      const availH = h * (1 - margin * 2);
      const fitScale = Math.min(availW / Math.max(1, srcW), availH / Math.max(1, srcH));
      const drawW = srcW * fitScale;
      const drawH = srcH * fitScale;
      const dx = (w - drawW) * 0.5;
      const dy = (h - drawH) * 0.5;

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(loadedImage, dx, dy, drawW, drawH);
    } else {
      drawDefaultVeneerEmblem(ctx, w * 0.5, h * 0.5, Math.min(w, h) * 0.32, accentCol);
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  return {
    texture,
    planeWidth,
    planeHeight,
    isCircularMedallion: frameStyle === 'glass_medallion',
    hasGoldPlaque: frameStyle === 'gold_plaque',
    dispose: () => {
      texture.dispose();
      canvas.width = 1;
      canvas.height = 1;
    },
  };
}

function evaluateTimingAlpha(norm: number, mode: Gallery3DElementTimingMode): number {
  if (mode === 'always') {
    return easeOutCubic(norm / 0.05);
  }
  if (mode === 'intro') {
    if (norm <= 0.05) return easeOutCubic(norm / 0.05);
    if (norm <= 0.22) return 1;
    if (norm < 0.30) return 1 - easeInOutCubic((norm - 0.22) / 0.08);
    return 0;
  }
  if (mode === 'outro') {
    if (norm < 0.70) return 0;
    if (norm < 0.79) return easeInOutCubic((norm - 0.70) / 0.09);
    return 1;
  }
  // intro_outro
  const introA =
    norm <= 0.05
      ? easeOutCubic(norm / 0.05)
      : norm <= 0.20
      ? 1
      : norm < 0.27
      ? 1 - easeInOutCubic((norm - 0.20) / 0.07)
      : 0;
  const outroA =
    norm < 0.72 ? 0 : norm < 0.80 ? easeInOutCubic((norm - 0.72) / 0.08) : 1;
  return Math.max(introA, outroA);
}

// Pre-allocated scratch vectors for zero-GC per-frame 3D evaluation
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _worldUp = new THREE.Vector3(0, 1, 0);
const _lookMat = new THREE.Matrix4();
const _lookQuat = new THREE.Quaternion();
const _lookEuler = new THREE.Euler(0, 0, 0, 'YXZ');

function computeCameraBasis(camPos: THREE.Vector3, camLook: THREE.Vector3): void {
  _fwd.subVectors(camLook, camPos);
  if (_fwd.lengthSq() < 0.0001) {
    _fwd.set(0, 0, -1);
  } else {
    _fwd.normalize();
  }
  _right.crossVectors(_fwd, _worldUp);
  if (_right.lengthSq() < 0.0001) {
    _right.set(1, 0, 0);
  } else {
    _right.normalize();
  }
  _up.crossVectors(_right, _fwd).normalize();
}

function orientTowardCamera(pos: THREE.Vector3, camPos: THREE.Vector3, out: THREE.Euler): void {
  _lookMat.lookAt(camPos, pos, _worldUp);
  _lookQuat.setFromRotationMatrix(_lookMat);
  out.setFromQuaternion(_lookQuat, 'YXZ');
}

export function evaluateBrand3DPose(
  kind: 'text' | 'logo',
  templateId: Gallery3DTemplateId,
  config: Gallery3DConfig,
  plan: Gallery3DChoreographyPlan,
  camPos: THREE.Vector3,
  camLook: THREE.Vector3,
  norm: number,
  motionTime: number,
  out: BrandPoseOutput
): void {
  const isText = kind === 'text';
  const enabled = isText ? config.textEnabled : config.logoEnabled;
  if (!enabled) {
    out.visible = false;
    out.alpha = 0;
    return;
  }

  const timingMode = isText ? config.textTimingMode : config.logoTimingMode;
  const timingAlpha = evaluateTimingAlpha(norm, timingMode);
  const baseOpacity = clamp01(isText ? config.textOpacity : config.logoOpacity);
  const alpha = timingAlpha * baseOpacity;
  if (alpha <= 0.015) {
    out.visible = false;
    out.alpha = 0;
    return;
  }

  const adaptive = plan.adaptive;
  const layoutGroup = adaptive?.layoutGroup ?? (config.aspectRatio === '9:16' ? 'portrait' : config.aspectRatio === '1:1' ? 'square' : 'landscape');
  const isWideBanner = layoutGroup === 'wide_banner';
  const isPortrait = layoutGroup === 'portrait' || layoutGroup === 'vertical_banner';
  const isVerticalBanner = layoutGroup === 'vertical_banner';
  const frustumScale = adaptive?.brandScaleFactor ?? (isPortrait ? 0.72 : layoutGroup === 'square' ? 0.88 : 1.0);
  const latFactor = isWideBanner
    ? Math.min(1.65, adaptive.halfWAtNominal / 3.8)
    : isVerticalBanner
    ? 0.34
    : isPortrait
    ? 0.45
    : layoutGroup === 'square'
    ? 0.74
    : 1.0;

  // Frustum-safe vertical & horizontal anchors (keeps text/logo well inside safe boundaries)
  const safeHalfH = adaptive ? adaptive.halfHAtNominal : 2.3;
  const safeHalfW = adaptive ? adaptive.halfWAtNominal : 4.0;
  const zoneBiasX = adaptive ? adaptive.zoneBiasX : 0;
  const zoneBiasY = adaptive ? adaptive.zoneBiasY : 0;

  const userScale = isText ? config.textScale : config.logoScale;
  const perspMode = isText ? config.textPerspectiveMode : config.logoPerspectiveMode;
  const userOffX = isText ? config.textOffsetX : config.logoOffsetX;
  const userOffY = isText ? config.textOffsetY : config.logoOffsetY;
  const userOffZ = isText ? config.textOffsetZ : config.logoOffsetZ;
  const userTiltRad = THREE.MathUtils.degToRad(isText ? config.textTiltDeg : config.logoTiltDeg);
  const glowVal = isText ? config.textGlow : config.logoGlow;

  computeCameraBasis(camPos, camLook);

  // Default camera-follow pose (smooth HUD-in-3D perspective adapting to Wide/Vertical/Overlay zones)
  if (perspMode === 'camera_follow') {
    const dist = isPortrait ? 6.4 : 6.0;
    const baseY = isWideBanner
      ? isText
        ? -safeHalfH * 0.48
        : safeHalfH * 0.44
      : isPortrait
      ? isText
        ? safeHalfH * 0.52
        : safeHalfH * 0.76
      : isText
      ? 1.38
      : 1.48;
    const baseX = isWideBanner
      ? isText
        ? -safeHalfW * 0.44 + zoneBiasX * safeHalfW * 0.35
        : safeHalfW * 0.56 + zoneBiasX * safeHalfW * 0.35
      : isText
      ? zoneBiasX * safeHalfW * 0.45
      : isPortrait
      ? zoneBiasX * safeHalfW * 0.45
      : -2.25 * latFactor + zoneBiasX * safeHalfW * 0.45;
    const floatY = Math.sin(motionTime * 0.9 + (isText ? 0 : 1.4)) * 0.03;

    out.pos
      .copy(camPos)
      .addScaledVector(_fwd, dist - userOffZ)
      .addScaledVector(_right, baseX + userOffX)
      .addScaledVector(_up, baseY + zoneBiasY * safeHalfH * 0.35 + floatY + userOffY);

    orientTowardCamera(out.pos, camPos, _lookEuler);
    out.rot.set(
      _lookEuler.x + (isText ? 0.05 : 0.03),
      _lookEuler.y + userTiltRad + (isText ? 0 : 0.12 * Math.min(1.2, latFactor)),
      _lookEuler.z
    );
    out.scale = frustumScale * userScale;
    out.alpha = alpha;
    out.haloIntensity = glowVal * alpha * 0.75;
    out.visible = true;
    return;
  }

  // Template-specific true 3D architectural perspective placement!
  const finaleP = norm > 0.82 ? easeInOutCubic((norm - 0.82) / 0.18) : 0;
  let tiltY = 0;
  let tiltX = 0;
  let tiltZ = 0;
  let scaleBoost = 1.0;
  const wideTextX = -safeHalfW * 0.46;
  const wideLogoX = safeHalfW * 0.54;
  const wideY = safeHalfH * 0.44;
  const vertTextY = Math.min(2.15, safeHalfH * 0.58);
  const vertLogoY = Math.min(2.85, safeHalfH * 0.78);

  if (templateId === 'A1_infinite_tunnel') {
    const dist = THREE.MathUtils.lerp(6.4, 5.4, finaleP);
    if (isWideBanner) {
      const x = THREE.MathUtils.lerp(isText ? wideTextX : wideLogoX, isText ? wideTextX * 0.85 : wideLogoX * 0.85, finaleP);
      const y = isText ? -wideY * 0.95 : wideY * 0.88;
      out.pos.copy(camPos).addScaledVector(_fwd, dist).addScaledVector(_right, x).addScaledVector(_up, y);
      orientTowardCamera(out.pos, camPos, _lookEuler);
      out.rot.set(_lookEuler.x + 0.06, _lookEuler.y + (isText ? 0.14 : -0.14) + userTiltRad, 0);
    } else if (isText) {
      const y = THREE.MathUtils.lerp(isPortrait ? vertTextY : 1.52, isPortrait ? vertTextY * 0.72 : 0.92, finaleP);
      const x = THREE.MathUtils.lerp(camLook.x * 0.25, 0, finaleP);
      out.pos.set(x, y, camPos.z - dist);
      tiltX = THREE.MathUtils.lerp(0.18, 0.06, finaleP);
      tiltY = Math.sin(norm * Math.PI * 2) * 0.08 * (1 - finaleP);
      out.rot.set(tiltX, tiltY + userTiltRad, 0);
    } else {
      const y = THREE.MathUtils.lerp(isPortrait ? vertLogoY : 1.56, isPortrait ? vertLogoY * 0.84 : 1.65, finaleP);
      const x = THREE.MathUtils.lerp(isPortrait ? 0 : -2.25 * latFactor, 0, finaleP);
      out.pos.set(x, y, camPos.z - (dist - 0.35));
      tiltX = THREE.MathUtils.lerp(0.14, 0.05, finaleP);
      tiltY = THREE.MathUtils.lerp(isPortrait ? 0 : 0.32, 0, finaleP);
      out.rot.set(tiltX, tiltY + userTiltRad, 0);
    }
  } else if (templateId === 'A2_orbit_cinematic') {
    const azim = Math.atan2(camPos.x, camPos.z);
    if (isWideBanner) {
      // Dedicated wide banner side-plaque & crown emblem orbiting smoothly alongside hero
      const dist = THREE.MathUtils.lerp(6.1, 5.4, finaleP);
      const x = isText ? wideTextX * 0.92 : wideLogoX * 0.92;
      const y = isText ? -wideY * 0.92 : wideY * 0.85;
      out.pos.copy(camPos).addScaledVector(_fwd, dist).addScaledVector(_right, x).addScaledVector(_up, y);
      orientTowardCamera(out.pos, camPos, _lookEuler);
      out.rot.set(_lookEuler.x + 0.05, _lookEuler.y + (isText ? 0.16 : -0.16) + userTiltRad, 0);
      scaleBoost = THREE.MathUtils.lerp(0.95, 0.88, finaleP);
    } else if (isText) {
      const podiumDist = THREE.MathUtils.lerp(0.78, 0.85, finaleP);
      const y = isPortrait ? -1.18 : -1.05;
      out.pos.set(Math.sin(azim) * podiumDist, y, Math.cos(azim) * podiumDist);
      out.rot.set(-0.22, azim - 0.12 * (1 - finaleP) + userTiltRad, 0);
      scaleBoost = THREE.MathUtils.lerp(0.86, 0.72, finaleP);
    } else {
      const crownY = isPortrait ? 1.92 : 1.82;
      out.pos.set(0, crownY + Math.sin(motionTime * 0.8) * 0.04, 0.12);
      out.rot.set(
        0.08,
        azim + Math.sin(motionTime * 0.45) * 0.18 * (1 - finaleP) + userTiltRad,
        0
      );
      scaleBoost = THREE.MathUtils.lerp(0.88, 0.78, finaleP);
    }
  } else if (templateId === 'A3_floating_panels') {
    const dist = 6.1;
    const baseX = isWideBanner
      ? isText
        ? wideTextX
        : wideLogoX
      : isText
      ? THREE.MathUtils.lerp(isPortrait ? 0 : -0.95, 0, finaleP)
      : THREE.MathUtils.lerp(isPortrait ? 0 : 2.15 * latFactor, isPortrait ? 0 : -2.15 * latFactor, finaleP);
    const baseY = isWideBanner
      ? isText
        ? -wideY * 0.9
        : wideY * 0.85
      : isText
      ? THREE.MathUtils.lerp(isPortrait ? vertTextY : 1.42, isPortrait ? vertTextY * 0.8 : 1.25, finaleP)
      : THREE.MathUtils.lerp(isPortrait ? vertLogoY : 1.52, isPortrait ? vertLogoY * 0.9 : 1.28, finaleP);
    const floatY = Math.sin(motionTime * 0.85 + (isText ? 0 : 1.8)) * (isWideBanner ? 0.035 : 0.07);

    out.pos
      .copy(camPos)
      .addScaledVector(_fwd, dist + (isText ? 0 : -0.45))
      .addScaledVector(_right, baseX)
      .addScaledVector(_up, baseY + floatY);

    orientTowardCamera(out.pos, camPos, _lookEuler);
    tiltY = isText
      ? THREE.MathUtils.lerp(0.2, 0.08, finaleP)
      : THREE.MathUtils.lerp(-0.22, 0.1, finaleP);
    tiltX = isWideBanner ? 0.04 : 0.08;
    out.rot.set(_lookEuler.x + tiltX, _lookEuler.y + tiltY + userTiltRad, _lookEuler.z);
  } else if (templateId === 'B1_corporate_wall') {
    if (isWideBanner) {
      const dist = 5.8;
      const x = isText ? wideTextX : wideLogoX;
      const y = isText ? -wideY * 0.88 : wideY * 0.84;
      out.pos.copy(camPos).addScaledVector(_fwd, dist).addScaledVector(_right, x).addScaledVector(_up, y);
      orientTowardCamera(out.pos, camPos, _lookEuler);
      out.rot.set(_lookEuler.x + 0.04, _lookEuler.y + userTiltRad, _lookEuler.z);
      scaleBoost = 0.96;
    } else {
      const wideEnd = plan.cameraTrack[plan.cameraTrack.length - 1];
      const wideZ = wideEnd ? wideEnd.pos.z : 10;
      const distScale = THREE.MathUtils.clamp(camPos.z / 5.5, 0.9, 2.2);
      const wallY = THREE.MathUtils.lerp(
        camPos.y + (isPortrait ? vertTextY : 1.32),
        (isPortrait ? vertTextY * 1.35 : 2.45) * Math.min(1.5, distScale * 0.72),
        finaleP
      );
      if (isText) {
        out.pos.set(THREE.MathUtils.lerp(camLook.x, 0, finaleP), wallY, 0.56);
        out.rot.set(0.08, THREE.MathUtils.lerp(-0.07, 0, finaleP) + userTiltRad, 0);
        scaleBoost = THREE.MathUtils.lerp(0.84, Math.min(1.38, Math.max(1.0, wideZ * 0.085)), finaleP);
      } else {
        const logoX = THREE.MathUtils.lerp(
          camLook.x + (isPortrait ? 0 : -2.15 * latFactor),
          isPortrait ? 0 : -2.65 * latFactor * Math.min(1.35, distScale * 0.7),
          finaleP
        );
        out.pos.set(logoX, wallY + (isPortrait ? 0.82 : 0.04), 0.7);
        out.rot.set(0.06, THREE.MathUtils.lerp(0.1, 0, finaleP) + userTiltRad, 0);
        scaleBoost = THREE.MathUtils.lerp(0.82, Math.min(1.35, Math.max(0.95, wideZ * 0.08)), finaleP);
      }
    }
  } else if (templateId === 'B2_exhibition_room') {
    const dist = THREE.MathUtils.lerp(5.8, 7.2, finaleP);
    const baseY = isWideBanner
      ? isText
        ? -wideY * 0.9
        : wideY * 0.85
      : THREE.MathUtils.lerp(
          isPortrait ? (isText ? vertTextY : vertLogoY) : 1.62,
          isPortrait ? (isText ? vertTextY * 1.1 : vertLogoY * 1.1) : 2.2,
          finaleP
        );
    const baseX = isWideBanner
      ? isText
        ? wideTextX
        : wideLogoX
      : isText
      ? 0
      : isPortrait
      ? 0
      : -2.3 * latFactor;
    out.pos.copy(camPos).addScaledVector(_fwd, dist).addScaledVector(_right, baseX).addScaledVector(_up, baseY);

    orientTowardCamera(out.pos, camPos, _lookEuler);
    tiltX = isWideBanner ? 0.05 : 0.14;
    tiltY = isText ? -0.06 * (1 - finaleP) : 0.18 * (1 - finaleP);
    out.rot.set(_lookEuler.x + tiltX, _lookEuler.y + tiltY + userTiltRad, _lookEuler.z);
    scaleBoost = THREE.MathUtils.lerp(0.92, 1.05, finaleP);
  } else if (templateId === 'B3_corporate_journey') {
    const dist = THREE.MathUtils.lerp(5.8, 7.2, finaleP);
    const bank = Math.sin(norm * Math.PI * 3.0) * 0.045 * (1 - finaleP);
    const baseX = isWideBanner
      ? isText
        ? wideTextX
        : wideLogoX
      : isText
      ? 0
      : isPortrait
      ? 0
      : -2.25 * latFactor;
    const baseY = isWideBanner
      ? isText
        ? -wideY * 0.88
        : wideY * 0.85
      : isText
      ? THREE.MathUtils.lerp(isPortrait ? vertTextY : 1.48, isPortrait ? vertTextY * 1.08 : 1.75, finaleP)
      : THREE.MathUtils.lerp(isPortrait ? vertLogoY : 1.55, isPortrait ? vertLogoY * 1.05 : 1.85, finaleP);

    out.pos.copy(camPos).addScaledVector(_fwd, dist).addScaledVector(_right, baseX).addScaledVector(_up, baseY);

    orientTowardCamera(out.pos, camPos, _lookEuler);
    out.rot.set(
      _lookEuler.x + (isWideBanner ? 0.05 : 0.11),
      _lookEuler.y + (isText ? -0.1 : 0.16) * (1 - finaleP) + userTiltRad,
      _lookEuler.z + bank
    );
    scaleBoost = THREE.MathUtils.lerp(0.9, 1.05, finaleP);
  } else if (templateId === 'C1_spiral_universe') {
    const azim = Math.atan2(camPos.x, camPos.z);
    const dist = THREE.MathUtils.lerp(5.7, isWideBanner ? 6.6 : 8.4, finaleP);
    const baseX = isWideBanner
      ? isText
        ? wideTextX
        : wideLogoX
      : isText
      ? 0
      : isPortrait
      ? 0
      : -2.25 * latFactor;
    const baseY = isWideBanner
      ? isText
        ? -wideY * 0.88
        : wideY * 0.84
      : isText
      ? THREE.MathUtils.lerp(isPortrait ? vertTextY : 1.38, isPortrait ? vertTextY * 1.15 : 1.85, finaleP)
      : isPortrait
      ? vertLogoY
      : 1.46;
    out.pos.copy(camPos).addScaledVector(_fwd, dist).addScaledVector(_right, baseX).addScaledVector(_up, baseY);
    orientTowardCamera(out.pos, camPos, _lookEuler);
    out.rot.set(
      _lookEuler.x + (isWideBanner ? 0.05 : 0.08),
      _lookEuler.y + (isText ? 0.15 * (1 - finaleP) : azim * 0.06 + 0.18) + userTiltRad,
      isText ? -0.03 * (1 - finaleP) : 0
    );
    scaleBoost = THREE.MathUtils.lerp(0.9, 1.1, finaleP);
  } else if (templateId === 'C2_dynamic_grid') {
    const burst1 = Math.max(0, 1 - Math.abs(norm - 0.28) / 0.16);
    const burst2 = Math.max(0, 1 - Math.abs(norm - 0.6) / 0.16);
    const kinetic = Math.max(burst1 * burst1, burst2 * burst2);
    const dist = isWideBanner
      ? 5.8
      : THREE.MathUtils.lerp(5.8, Math.max(5.8, camPos.z - 1.55), finaleP);
    const baseX = isWideBanner
      ? isText
        ? wideTextX
        : wideLogoX
      : isText
      ? 0
      : isPortrait
      ? 0
      : -2.2 * latFactor;
    const baseY = isWideBanner
      ? isText
        ? -wideY * 0.9
        : wideY * 0.85
      : isText
      ? THREE.MathUtils.lerp(isPortrait ? vertTextY : 1.45, isPortrait ? vertTextY * 1.1 : 1.85, finaleP)
      : THREE.MathUtils.lerp(isPortrait ? vertLogoY : 1.52, isPortrait ? vertLogoY * 1.08 : 1.9, finaleP);

    out.pos
      .copy(camPos)
      .addScaledVector(_fwd, dist)
      .addScaledVector(_right, baseX + kinetic * (isText ? 0.3 : -0.3))
      .addScaledVector(_up, baseY);

    orientTowardCamera(out.pos, camPos, _lookEuler);
    tiltY = (isText ? -0.16 : 0.2) * kinetic + (isText ? -0.04 : 0.12) * (1 - finaleP);
    tiltX = (isWideBanner ? 0.04 : 0.09) * kinetic;
    tiltZ = (isText ? 0.03 : -0.04) * kinetic;
    out.rot.set(_lookEuler.x + tiltX, _lookEuler.y + tiltY + userTiltRad, _lookEuler.z + tiltZ);
    scaleBoost = THREE.MathUtils.lerp(0.92, 1.08, finaleP);
  } else {
    // C3_floating_universe
    const dist = THREE.MathUtils.lerp(5.8, 6.2, finaleP);
    const driftX = Math.sin(motionTime * 0.7 + (isText ? 0 : 2.1)) * (isWideBanner ? 0.08 : 0.12) * (1 - finaleP);
    const driftY = Math.cos(motionTime * 0.8 + (isText ? 0 : 1.5)) * (isWideBanner ? 0.04 : 0.08) * (1 - finaleP);
    const baseX = isWideBanner
      ? (isText ? wideTextX : wideLogoX) + driftX
      : isText
      ? driftX
      : THREE.MathUtils.lerp(isPortrait ? 0 : 2.15 * latFactor, isPortrait ? 0 : -2.15 * latFactor, finaleP) + driftX;
    const baseY = isWideBanner
      ? (isText ? -wideY * 0.9 : wideY * 0.85) + driftY
      : isText
      ? THREE.MathUtils.lerp(isPortrait ? vertTextY : 1.42, isPortrait ? vertTextY * 0.96 : 1.5, finaleP) + driftY
      : THREE.MathUtils.lerp(isPortrait ? vertLogoY : 1.5, isPortrait ? vertLogoY * 0.96 : 1.54, finaleP) + driftY;

    out.pos.copy(camPos).addScaledVector(_fwd, dist + (isText ? 0 : -0.35)).addScaledVector(_right, baseX).addScaledVector(_up, baseY);

    orientTowardCamera(out.pos, camPos, _lookEuler);
    tiltY = (isText ? -0.18 : 0.22) * (1 - finaleP);
    tiltX = (isWideBanner ? 0.04 : 0.09) * (1 - finaleP * 0.5);
    out.rot.set(_lookEuler.x + tiltX, _lookEuler.y + tiltY + userTiltRad, _lookEuler.z);
  }

  // Apply overlayZoneMode camera-space shift so branding follows reserved overlay focus area
  if (Math.abs(zoneBiasX) > 0.005 || Math.abs(zoneBiasY) > 0.005) {
    out.pos
      .addScaledVector(_right, zoneBiasX * safeHalfW * 0.28)
      .addScaledVector(_up, zoneBiasY * safeHalfH * 0.28);
  }

  // Apply intuitive camera-space user offsets (X: Right, Y: Up, Z: Closer)
  if (userOffX !== 0 || userOffY !== 0 || userOffZ !== 0) {
    out.pos
      .addScaledVector(_right, userOffX)
      .addScaledVector(_up, userOffY)
      .addScaledVector(_fwd, -userOffZ);
  }

  out.scale = frustumScale * scaleBoost * userScale;
  out.alpha = alpha;
  out.haloIntensity = glowVal * alpha * 0.72;
  out.visible = true;
}
