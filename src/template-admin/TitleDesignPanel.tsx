import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall,
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpToLine,
  Award,
  Ban,
  BedDouble,
  Bold,
  Briefcase,
  Building2,
  Calendar,
  CaseUpper,
  Check,
  CircleDashed,
  ClipboardList,
  Clock,
  Copy,
  Crown,
  DoorOpen,
  Download,
  Eye,
  EyeOff,
  Factory,
  FilePlus2,
  FileText,
  Flame,
  FolderOpen,
  Frame,
  Globe,
  GripVertical,
  Handshake,
  Home,
  Image as ImageIcon,
  Italic,
  KeyRound,
  Lamp,
  Layers,
  Link2,
  Lock,
  Mail,
  MapPin,
  Maximize2,
  Minus,
  Package,
  PaintBucket,
  Palette,
  Paperclip,
  Phone,
  Play,
  Plus,
  Printer,
  QrCode,
  Redo2,
  RotateCcw,
  RotateCw,
  Scaling,
  Shapes,
  ShieldCheck,
  SlidersHorizontal,
  Sofa,
  Sparkles,
  Square,
  Squircle,
  Star,
  Store,
  Tag,
  Trash2,
  Trees,
  TrendingUp,
  Truck,
  Type,
  Undo2,
  Unlock,
  Upload,
  Users,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import {
  LowerThirdAccentBar,
  LowerThirdCardItem,
  LowerThirdConfig,
  LowerThirdIconId,
  LowerThirdLayerGroup,
  LowerThirdLine,
  LowerThirdMediaSlot,
  TextAlignment,
  TextClip,
  TitleAnimationConfig,
} from '../types/studio';
import {
  BrandAssetItem,
  TemplateComponent,
  TemplateTextConfig,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
  TitleTemplateTier,
} from '../types/template';
import { TextEffectsEditor } from '../components/TextEffectsEditor';
import { TitleAnimationPicker } from '../components/TitleAnimationPicker';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import {
  LowerThirdHitRect,
  LowerThirdLayoutMetrics,
  renderLowerThirdWithLayout,
  scaleLowerThirdConfig,
  subscribeLowerThirdImageLoad,
} from '../utils/canvasOverlayRenderer';
import {
  cloneTextShadow,
  cloneTextStrokes,
} from '../utils/textEffectRenderer';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { clamp, generateId } from '../utils/timecode';
import { VisualFontPicker } from './VisualFontPicker';
import {
  LOWER_THIRD_ICON_CATEGORIES,
  LOWER_THIRD_ICON_OPTIONS,
  LOWER_THIRD_PRESETS,
  LowerThirdIconCategory,
  buildLowerThirdFromTextConfig,
  buildTextConfigFromLowerThird,
  cloneLowerThirdConfig,
} from './lowerThirdPresets';

interface TitleDesignPanelProps {
  brandAssets: BrandAssetItem[];
  selectedTextComponent: TemplateComponent | null;
  playheadTime: number;
  titleTemplates: TitleDesignTemplate[];
  accessConfig: TitleTemplateAccessConfig;
  onSaveBrandAsset: (asset: BrandAssetItem) => Promise<void>;
  onApplyToSelectedTextComponent: (
    textConfig: TemplateTextConfig,
    layerName?: string
  ) => void;
  onInsertTextComponentToTimeline: (
    textConfig: TemplateTextConfig,
    durationSec: number,
    layerName: string
  ) => void;
  onSaveTitleTemplate: (tpl: TitleDesignTemplate) => Promise<void>;
  onDeleteTitleTemplate: (id: string) => Promise<void>;
  onUpdateAccessConfig: (next: Partial<TitleTemplateAccessConfig>) => Promise<void>;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
  onCloseStudio?: () => void;
}

type SelectedCanvasObject =
  | { kind: 'line'; lineId: string }
  | { kind: 'media'; mediaId: string }
  | { kind: 'bar'; barId: string }
  | { kind: 'card'; cardId: string };

type TitleDragMode =
  | 'move'
  | 'resize_nw'
  | 'resize_ne'
  | 'resize_sw'
  | 'resize_se'
  | 'resize_w'
  | 'resize_e'
  | 'rotate';

type BackdropStyle = 'dark' | 'wood' | 'checker';
type RightStudioTab = 'design' | 'settings';
type QuickAddTray = 'none' | 'icons' | 'pngs' | 'presets';
type ObjectAlignAction = 'left' | 'center_h' | 'right' | 'top' | 'middle_v' | 'bottom';
type ContextualPopoverId =
  | 'text_size'
  | 'text_color'
  | 'line_anim'
  | 'bg_color'
  | 'border_style'
  | 'corner_radius'
  | 'opacity'
  | 'media_icon_color'
  | 'media_size'
  | 'bar_thickness'
  | 'rotate';

interface TitleDesignSnapshot {
  lowerThird: LowerThirdConfig;
  textAlign: TextAlignment;
  posX: number;
  posY: number;
  cardRotation: number;
  maxWidthPercent: number;
  durationSec: number;
  titleAnimation?: TitleAnimationConfig;
}

const ARTBOARD_W = 960;
const ARTBOARD_H = 580;

const QUICK_BRAND_COLORS = [
  '#F5F5F7',
  '#D4A359',
  '#E8C587',
  '#0B0C0E',
  '#9CA3AF',
  '#10B981',
  '#EF4444',
];

function normalizeDegrees(deg: number): number {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (d === -180) d = 180;
  return Math.round(d);
}

function snapAngleDegrees(deg: number, shiftHeld: boolean): number {
  const norm = normalizeDegrees(deg);
  if (shiftHeld) return norm;
  for (const s of [0, 45, 90, 135, 180, -45, -90, -135, -180]) {
    if (Math.abs(norm - s) <= 4) return s === -180 ? 180 : s;
  }
  return norm;
}

function rotatePointAround(
  px: number,
  py: number,
  cx: number,
  cy: number,
  deg: number
): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  if (Math.abs(rad) < 0.0005) return { x: px, y: py };
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = px - cx;
  const dy = py - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

function renderLucideVectorIcon(id: LowerThirdIconId, className = 'w-4 h-4') {
  switch (id) {
    case 'award':
      return <Award className={className} />;
    case 'building':
      return <Building2 className={className} />;
    case 'shield':
      return <ShieldCheck className={className} />;
    case 'star':
      return <Star className={className} />;
    case 'phone':
      return <Phone className={className} />;
    case 'map_pin':
      return <MapPin className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'check':
      return <Check className={className} />;
    case 'play':
      return <Play className={className} />;
    case 'flame':
      return <Flame className={className} />;
    case 'tag':
      return <Tag className={className} />;
    case 'briefcase':
      return <Briefcase className={className} />;
    case 'file_text':
      return <FileText className={className} />;
    case 'clipboard':
      return <ClipboardList className={className} />;
    case 'calendar':
      return <Calendar className={className} />;
    case 'mail':
      return <Mail className={className} />;
    case 'printer':
      return <Printer className={className} />;
    case 'folder':
      return <FolderOpen className={className} />;
    case 'paperclip':
      return <Paperclip className={className} />;
    case 'home':
      return <Home className={className} />;
    case 'sofa':
      return <Sofa className={className} />;
    case 'bed':
      return <BedDouble className={className} />;
    case 'key':
      return <KeyRound className={className} />;
    case 'lamp':
      return <Lamp className={className} />;
    case 'trees':
      return <Trees className={className} />;
    case 'door':
      return <DoorOpen className={className} />;
    case 'factory':
      return <Factory className={className} />;
    case 'warehouse':
      return <Warehouse className={className} />;
    case 'store':
      return <Store className={className} />;
    case 'handshake':
      return <Handshake className={className} />;
    case 'trending_up':
      return <TrendingUp className={className} />;
    case 'truck':
      return <Truck className={className} />;
    case 'package':
      return <Package className={className} />;
    case 'users':
      return <Users className={className} />;
    case 'globe':
      return <Globe className={className} />;
    case 'clock':
      return <Clock className={className} />;
    case 'wrench':
      return <Wrench className={className} />;
    case 'qr_code':
      return <QrCode className={className} />;
  }
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Không đọc được ảnh PNG'));
    reader.readAsDataURL(blob);
  });
}

async function compressPngFileIfNeeded(file: File): Promise<string> {
  const rawUrl = await blobToDataUrl(file);
  if (file.size <= 2.5 * 1024 * 1024 || typeof Image === 'undefined') {
    return rawUrl;
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1920;
      const ratio = Math.min(
        1,
        maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1)
      );
      const w = Math.max(16, Math.round(img.naturalWidth * ratio));
      const h = Math.max(16, Math.round(img.naturalHeight * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(rawUrl);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const outMime =
        file.type === 'image/jpeg' || file.type === 'image/jpg'
          ? 'image/jpeg'
          : 'image/png';
      resolve(
        outMime === 'image/jpeg'
          ? canvas.toDataURL('image/jpeg', 0.92)
          : canvas.toDataURL('image/png')
      );
    };
    img.onerror = () => resolve(rawUrl);
    img.src = rawUrl;
  });
}

async function readImageNaturalSize(
  src: string
): Promise<{ width: number; height: number }> {
  if (typeof Image === 'undefined' || !src) {
    return { width: 320, height: 220 };
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        width: img.naturalWidth || 320,
        height: img.naturalHeight || 220,
      });
    };
    img.onerror = () => resolve({ width: 320, height: 220 });
    img.src = src;
  });
}

function computeInitialImageDimensions(
  naturalW: number,
  naturalH: number
): { width: number; height: number } {
  const nw = Math.max(24, naturalW || 320);
  const nh = Math.max(24, naturalH || 220);
  const ratio = nh / nw;
  let w = clamp(Math.round(nw), 160, 480);
  let h = Math.max(36, Math.round(w * ratio));
  if (h > 380) {
    h = 380;
    w = Math.max(36, Math.round(h / ratio));
  }
  return { width: w, height: h };
}

function sameSelection(
  a: SelectedCanvasObject | null,
  b: SelectedCanvasObject | null
): boolean {
  if (!a || !b) return false;
  if (a.kind !== b.kind) return false;
  if (a.kind === 'line' && b.kind === 'line') return a.lineId === b.lineId;
  if (a.kind === 'media' && b.kind === 'media') return a.mediaId === b.mediaId;
  if (a.kind === 'bar' && b.kind === 'bar') return a.barId === b.barId;
  if (a.kind === 'card' && b.kind === 'card') return a.cardId === b.cardId;
  return false;
}

function selectionToLayerKey(obj: SelectedCanvasObject | null): string | null {
  if (!obj) return null;
  if (obj.kind === 'line') return obj.lineId;
  if (obj.kind === 'media') return obj.mediaId;
  if (obj.kind === 'bar') return obj.barId;
  return obj.cardId;
}

function layerKeyToSelection(
  key: string,
  lt: LowerThirdConfig
): SelectedCanvasObject | null {
  if (key === 'card' || (lt.extraCards ?? []).some((c) => c.id === key)) {
    return { kind: 'card', cardId: key };
  }
  if (key === 'bar' || (lt.extraBars ?? []).some((b) => b.id === key)) {
    return { kind: 'bar', barId: key };
  }
  if (key === 'media' || (lt.extraMedia ?? []).some((m) => m.id === key)) {
    return { kind: 'media', mediaId: key };
  }
  if (lt.lines.some((l) => l.id === key)) {
    return { kind: 'line', lineId: key };
  }
  return null;
}

function getAllActiveLayerKeys(lt: LowerThirdConfig): string[] {
  const keys: string[] = [];
  if (!lt.cardRemoved) keys.push('card');
  (lt.extraCards ?? []).forEach((c) => keys.push(c.id));
  if (lt.accentBar.enabled) keys.push('bar');
  (lt.extraBars ?? []).forEach((b) => {
    if (b.id && b.enabled) keys.push(b.id);
  });
  if (lt.media.kind !== 'none') keys.push('media');
  (lt.extraMedia ?? []).forEach((m) => {
    if (m.id && m.kind !== 'none') keys.push(m.id);
  });
  lt.lines.forEach((l) => keys.push(l.id));
  return keys;
}

function getNormalizedCardFromConfig(
  lt: LowerThirdConfig,
  cardId: string
): LowerThirdCardItem | null {
  if (cardId === 'card') {
    if (lt.cardRemoved) return null;
    return {
      id: 'card',
      width: lt.cardWidth ?? 420,
      height: lt.cardHeight ?? 112,
      offsetX: lt.cardOffsetX ?? 0,
      offsetY: lt.cardOffsetY ?? 0,
      rotation: lt.cardRotation ?? 0,
      backgroundColor: lt.backgroundColor,
      backgroundOpacity: lt.backgroundOpacity,
      secondaryBgColor: lt.secondaryBgColor,
      borderColor: lt.borderColor,
      borderWidth: lt.borderWidth,
      borderRadius: lt.borderRadius,
      hidden: lt.cardHidden,
      locked: lt.cardLocked,
      linked: lt.cardLinked,
    };
  }
  return (lt.extraCards ?? []).find((c) => c.id === cardId) ?? null;
}

function getBarSlotFromConfig(
  lt: LowerThirdConfig,
  barId: string
): (LowerThirdAccentBar & { id: string }) | null {
  if (barId === 'bar') return lt.accentBar.enabled ? { ...lt.accentBar, id: 'bar' } : null;
  const found = (lt.extraBars ?? []).find((b) => b.id === barId && b.enabled);
  return found ? { ...found, id: found.id || barId } : null;
}

function getMediaSlotFromConfig(
  lt: LowerThirdConfig,
  mediaId: string
): (LowerThirdMediaSlot & { id: string }) | null {
  if (mediaId === 'media') return lt.media.kind !== 'none' ? { ...lt.media, id: 'media' } : null;
  const found = (lt.extraMedia ?? []).find((m) => m.id === mediaId && m.kind !== 'none');
  return found ? { ...found, id: found.id || mediaId } : null;
}

function isKeyLockedInConfig(lt: LowerThirdConfig, key: string): boolean {
  if (key === 'card') return Boolean(lt.cardLocked);
  const exCard = (lt.extraCards ?? []).find((c) => c.id === key);
  if (exCard) return Boolean(exCard.locked);
  if (key === 'bar') return Boolean(lt.accentBar.locked);
  const exBar = (lt.extraBars ?? []).find((b) => b.id === key);
  if (exBar) return Boolean(exBar.locked);
  if (key === 'media') return Boolean(lt.media.locked);
  const exMedia = (lt.extraMedia ?? []).find((m) => m.id === key);
  if (exMedia) return Boolean(exMedia.locked);
  return Boolean(lt.lines.find((l) => l.id === key)?.locked);
}

function isKeyLinkedInConfig(lt: LowerThirdConfig, key: string): boolean {
  if (key === 'card') return Boolean(lt.cardLinked);
  const exCard = (lt.extraCards ?? []).find((c) => c.id === key);
  if (exCard) return Boolean(exCard.linked);
  if (key === 'bar') return Boolean(lt.accentBar.linked);
  const exBar = (lt.extraBars ?? []).find((b) => b.id === key);
  if (exBar) return Boolean(exBar.linked);
  if (key === 'media') return Boolean(lt.media.linked);
  const exMedia = (lt.extraMedia ?? []).find((m) => m.id === key);
  if (exMedia) return Boolean(exMedia.linked);
  return Boolean(lt.lines.find((l) => l.id === key)?.linked);
}

function getTransformTargetKeys(lt: LowerThirdConfig, primaryKey: string): string[] {
  if (isKeyLockedInConfig(lt, primaryKey)) return [];
  if (!isKeyLinkedInConfig(lt, primaryKey)) return [primaryKey];
  const allLinkedUnlocked = getAllActiveLayerKeys(lt).filter(
    (k) => isKeyLinkedInConfig(lt, k) && !isKeyLockedInConfig(lt, k)
  );
  return allLinkedUnlocked.length >= 2 ? allLinkedUnlocked : [primaryKey];
}

function getKeyCenterOffset1080(
  lt: LowerThirdConfig,
  key: string
): { ox: number; oy: number } {
  if (key === 'card') return { ox: lt.cardOffsetX ?? 0, oy: lt.cardOffsetY ?? 0 };
  const exCard = (lt.extraCards ?? []).find((c) => c.id === key);
  if (exCard) return { ox: exCard.offsetX ?? 0, oy: exCard.offsetY ?? 0 };
  if (key === 'bar') return { ox: lt.accentBar.offsetX ?? 0, oy: lt.accentBar.offsetY ?? 0 };
  const exBar = (lt.extraBars ?? []).find((b) => b.id === key);
  if (exBar) return { ox: exBar.offsetX ?? 0, oy: exBar.offsetY ?? 0 };
  if (key === 'media') return { ox: lt.media.offsetX ?? 0, oy: lt.media.offsetY ?? 0 };
  const exMedia = (lt.extraMedia ?? []).find((m) => m.id === key);
  if (exMedia) return { ox: exMedia.offsetX ?? 0, oy: exMedia.offsetY ?? 0 };
  const ln = lt.lines.find((l) => l.id === key);
  return { ox: ln?.offsetX ?? 0, oy: ln?.offsetY ?? 0 };
}

function bakeLowerThirdFromMetrics(
  lt: LowerThirdConfig,
  rawMetrics: LowerThirdLayoutMetrics | null,
  renderPosX: number,
  renderPosY: number,
  logicalW: number,
  logicalH: number,
  scaleTo1080: number,
  maxWidthPercent: number
): LowerThirdConfig {
  const needsCardBake = !lt.cardRemoved && !(lt.cardWidth && lt.cardHeight);
  const needsBarBake = lt.accentBar.enabled && !lt.accentBar.independent;
  const needsMediaBake = lt.media.kind !== 'none' && !lt.media.independent;
  const needsLinesBake = lt.lines.some((l) => !l.independent);

  if (!needsCardBake && !needsBarBake && !needsMediaBake && !needsLinesBake) {
    return lt;
  }

  const next = cloneLowerThirdConfig(lt);
  const centerX = (renderPosX / 100) * logicalW;
  const centerY = (renderPosY / 100) * logicalH;

  if (needsCardBake) {
    const cardRect = rawMetrics?.hitRects.find(
      (r) => r.kind === 'card' && (!r.cardId || r.cardId === 'card')
    );
    const rw = cardRect?.w ?? rawMetrics?.boxW ?? 380;
    const rh = cardRect?.h ?? rawMetrics?.boxH ?? 110;
    const rx = cardRect?.x ?? rawMetrics?.boxX ?? centerX - rw / 2;
    const ry = cardRect?.y ?? rawMetrics?.boxY ?? centerY - rh / 2;
    next.cardWidth = Math.max(24, Math.round(rw * scaleTo1080));
    next.cardHeight = Math.max(20, Math.round(rh * scaleTo1080));
    next.cardOffsetX = Math.round((rx + rw / 2 - centerX) * scaleTo1080);
    next.cardOffsetY = Math.round((ry + rh / 2 - centerY) * scaleTo1080);
    next.cardRotation = next.cardRotation ?? 0;
  }

  if (needsBarBake) {
    const barRect = rawMetrics?.hitRects.find(
      (r) => r.kind === 'bar' && (!r.barId || r.barId === 'bar')
    );
    const isVert =
      next.accentBar.position === 'left' || next.accentBar.position === 'right';
    if (barRect) {
      next.accentBar.customLength =
        next.accentBar.customLength ??
        Math.max(16, Math.round((isVert ? barRect.h : barRect.w) * scaleTo1080));
      next.accentBar.offsetX = Math.round(
        (barRect.x + barRect.w / 2 - centerX) * scaleTo1080
      );
      next.accentBar.offsetY = Math.round(
        (barRect.y + barRect.h / 2 - centerY) * scaleTo1080
      );
    }
    next.accentBar.independent = true;
  }

  if (needsMediaBake) {
    const mediaRect = rawMetrics?.hitRects.find(
      (r) => r.kind === 'media' && (!r.mediaId || r.mediaId === 'media')
    );
    if (mediaRect) {
      next.media.offsetX = Math.round(
        (mediaRect.x + mediaRect.w / 2 - centerX) * scaleTo1080
      );
      next.media.offsetY = Math.round(
        (mediaRect.y + mediaRect.h / 2 - centerY) * scaleTo1080
      );
    }
    next.media.independent = true;
  }

  if (needsLinesBake) {
    const maxBoxW1080 = logicalW * (maxWidthPercent / 100) * scaleTo1080;
    const padX1080 = lt.paddingX ?? 24;
    const accentHoriz1080 =
      lt.accentBar.enabled &&
      !lt.accentBar.hidden &&
      !lt.accentBar.independent &&
      (lt.accentBar.position === 'left' || lt.accentBar.position === 'right')
        ? lt.accentBar.thickness ?? 6
        : 0;
    const mediaHoriz1080 =
      lt.media.kind !== 'none' &&
      !lt.media.hidden &&
      !lt.media.independent &&
      (lt.media.position === 'left' || lt.media.position === 'right')
        ? (lt.media.width ?? lt.media.size ?? 56) + (lt.media.gap ?? 14)
        : 0;
    const availLineW1080 = Math.max(
      80,
      Math.round(maxBoxW1080 - padX1080 * 2 - accentHoriz1080 - mediaHoriz1080)
    );

    next.lines = next.lines.map((line) => {
      if (line.independent) return line;
      const lineRect = rawMetrics?.hitRects.find(
        (r) => r.kind === 'line' && r.lineId === line.id
      );
      return {
        ...line,
        independent: true,
        offsetX: lineRect
          ? Math.round((lineRect.x + lineRect.w / 2 - centerX) * scaleTo1080)
          : line.offsetX ?? 0,
        offsetY: lineRect
          ? Math.round((lineRect.y + lineRect.h / 2 - centerY) * scaleTo1080)
          : line.offsetY ?? 0,
        customMaxWidth:
          line.customMaxWidth ??
          Math.max(
            availLineW1080,
            lineRect ? Math.round(lineRect.w * scaleTo1080) + 8 : availLineW1080
          ),
      };
    });
  }

  return next;
}

function patchOffsetForKeys(
  lt: LowerThirdConfig,
  targetKeys: string[],
  dx1080: number,
  dy1080: number
): LowerThirdConfig {
  const keySet = new Set(targetKeys);
  const next = cloneLowerThirdConfig(lt);
  if (keySet.has('card') && !next.cardRemoved) {
    next.cardOffsetX = (next.cardOffsetX ?? 0) + dx1080;
    next.cardOffsetY = (next.cardOffsetY ?? 0) + dy1080;
  }
  if (next.extraCards) {
    next.extraCards = next.extraCards.map((c) =>
      keySet.has(c.id)
        ? { ...c, offsetX: (c.offsetX ?? 0) + dx1080, offsetY: (c.offsetY ?? 0) + dy1080 }
        : c
    );
  }
  if (keySet.has('bar')) {
    next.accentBar = {
      ...next.accentBar,
      offsetX: (next.accentBar.offsetX ?? 0) + dx1080,
      offsetY: (next.accentBar.offsetY ?? 0) + dy1080,
    };
  }
  if (next.extraBars) {
    next.extraBars = next.extraBars.map((b) =>
      b.id && keySet.has(b.id)
        ? { ...b, offsetX: (b.offsetX ?? 0) + dx1080, offsetY: (b.offsetY ?? 0) + dy1080 }
        : b
    );
  }
  if (keySet.has('media')) {
    next.media = {
      ...next.media,
      offsetX: (next.media.offsetX ?? 0) + dx1080,
      offsetY: (next.media.offsetY ?? 0) + dy1080,
    };
  }
  if (next.extraMedia) {
    next.extraMedia = next.extraMedia.map((m) =>
      m.id && keySet.has(m.id)
        ? { ...m, offsetX: (m.offsetX ?? 0) + dx1080, offsetY: (m.offsetY ?? 0) + dy1080 }
        : m
    );
  }
  next.lines = next.lines.map((l) =>
    keySet.has(l.id)
      ? { ...l, offsetX: (l.offsetX ?? 0) + dx1080, offsetY: (l.offsetY ?? 0) + dy1080 }
      : l
  );
  return next;
}

function applyRotationDeltaToKeys(
  lt: LowerThirdConfig,
  targetKeys: string[],
  pivotKey: string,
  deltaDeg: number,
  shiftHeld: boolean
): LowerThirdConfig {
  const keySet = new Set(targetKeys);
  const next = cloneLowerThirdConfig(lt);
  const pivot = getKeyCenterOffset1080(lt, pivotKey);

  const rotateCenter = (ox = 0, oy = 0, isPivot: boolean) => {
    if (isPivot || targetKeys.length <= 1) return { ox, oy };
    const p = rotatePointAround(ox, oy, pivot.ox, pivot.oy, deltaDeg);
    return { ox: Math.round(p.x), oy: Math.round(p.y) };
  };

  if (keySet.has('card') && !next.cardRemoved) {
    next.cardRotation = snapAngleDegrees((lt.cardRotation ?? 0) + deltaDeg, shiftHeld);
    const pos = rotateCenter(lt.cardOffsetX ?? 0, lt.cardOffsetY ?? 0, pivotKey === 'card');
    next.cardOffsetX = pos.ox;
    next.cardOffsetY = pos.oy;
  }
  if (next.extraCards) {
    next.extraCards = next.extraCards.map((c) => {
      if (!keySet.has(c.id)) return c;
      const pos = rotateCenter(c.offsetX ?? 0, c.offsetY ?? 0, pivotKey === c.id);
      return {
        ...c,
        rotation: snapAngleDegrees((c.rotation ?? 0) + deltaDeg, shiftHeld),
        offsetX: pos.ox,
        offsetY: pos.oy,
      };
    });
  }
  if (keySet.has('bar')) {
    const pos = rotateCenter(
      lt.accentBar.offsetX ?? 0,
      lt.accentBar.offsetY ?? 0,
      pivotKey === 'bar'
    );
    next.accentBar = {
      ...next.accentBar,
      rotation: snapAngleDegrees((lt.accentBar.rotation ?? 0) + deltaDeg, shiftHeld),
      offsetX: pos.ox,
      offsetY: pos.oy,
    };
  }
  if (next.extraBars) {
    next.extraBars = next.extraBars.map((b) => {
      if (!b.id || !keySet.has(b.id)) return b;
      const pos = rotateCenter(b.offsetX ?? 0, b.offsetY ?? 0, pivotKey === b.id);
      return {
        ...b,
        rotation: snapAngleDegrees((b.rotation ?? 0) + deltaDeg, shiftHeld),
        offsetX: pos.ox,
        offsetY: pos.oy,
      };
    });
  }
  if (keySet.has('media')) {
    const pos = rotateCenter(lt.media.offsetX ?? 0, lt.media.offsetY ?? 0, pivotKey === 'media');
    next.media = {
      ...next.media,
      rotation: snapAngleDegrees((lt.media.rotation ?? 0) + deltaDeg, shiftHeld),
      offsetX: pos.ox,
      offsetY: pos.oy,
    };
  }
  if (next.extraMedia) {
    next.extraMedia = next.extraMedia.map((m) => {
      if (!m.id || !keySet.has(m.id)) return m;
      const pos = rotateCenter(m.offsetX ?? 0, m.offsetY ?? 0, pivotKey === m.id);
      return {
        ...m,
        rotation: snapAngleDegrees((m.rotation ?? 0) + deltaDeg, shiftHeld),
        offsetX: pos.ox,
        offsetY: pos.oy,
      };
    });
  }
  next.lines = next.lines.map((l) => {
    if (!keySet.has(l.id)) return l;
    const pos = rotateCenter(l.offsetX ?? 0, l.offsetY ?? 0, pivotKey === l.id);
    return {
      ...l,
      rotation: snapAngleDegrees((l.rotation ?? 0) + deltaDeg, shiftHeld),
      offsetX: pos.ox,
      offsetY: pos.oy,
    };
  });
  return next;
}

function applyUniformScaleToKeys(
  lt: LowerThirdConfig,
  targetKeys: string[],
  pivotKey: string,
  factor: number
): LowerThirdConfig {
  const keySet = new Set(targetKeys);
  const next = cloneLowerThirdConfig(lt);
  const pivot = getKeyCenterOffset1080(lt, pivotKey);

  const scaleCenter = (ox = 0, oy = 0, isPivot: boolean) => {
    if (isPivot || targetKeys.length <= 1) return { ox, oy };
    return {
      ox: Math.round(pivot.ox + (ox - pivot.ox) * factor),
      oy: Math.round(pivot.oy + (oy - pivot.oy) * factor),
    };
  };

  if (keySet.has('card') && !next.cardRemoved) {
    const pos = scaleCenter(lt.cardOffsetX ?? 0, lt.cardOffsetY ?? 0, pivotKey === 'card');
    next.cardWidth = clamp(Math.round((lt.cardWidth ?? 420) * factor), 24, 1880);
    next.cardHeight = clamp(Math.round((lt.cardHeight ?? 112) * factor), 20, 1040);
    next.borderRadius = clamp(Math.round((lt.borderRadius ?? 10) * factor), 0, 80);
    if (lt.borderWidth) {
      next.borderWidth = Math.max(0.5, Number((lt.borderWidth * factor).toFixed(1)));
    }
    next.cardOffsetX = pos.ox;
    next.cardOffsetY = pos.oy;
  }
  if (next.extraCards) {
    next.extraCards = next.extraCards.map((c) => {
      if (!keySet.has(c.id)) return c;
      const pos = scaleCenter(c.offsetX ?? 0, c.offsetY ?? 0, pivotKey === c.id);
      return {
        ...c,
        width: clamp(Math.round(c.width * factor), 24, 1880),
        height: clamp(Math.round(c.height * factor), 20, 1040),
        borderRadius: clamp(Math.round(c.borderRadius * factor), 0, 80),
        borderWidth: c.borderWidth
          ? Math.max(0.5, Number((c.borderWidth * factor).toFixed(1)))
          : c.borderWidth,
        offsetX: pos.ox,
        offsetY: pos.oy,
      };
    });
  }

  const scaleBar = (b: LowerThirdAccentBar, isPivot: boolean): LowerThirdAccentBar => {
    const pos = scaleCenter(b.offsetX ?? 0, b.offsetY ?? 0, isPivot);
    const isVert = b.position === 'left' || b.position === 'right';
    const baseLen = b.customLength ?? (isVert ? 96 : 240);
    return {
      ...b,
      thickness: clamp(Math.round((b.thickness ?? 6) * factor), 2, 40),
      customLength: clamp(Math.round(baseLen * factor), 16, 1600),
      radius: b.radius ? clamp(Math.round(b.radius * factor), 0, 24) : b.radius,
      offsetX: pos.ox,
      offsetY: pos.oy,
    };
  };
  if (keySet.has('bar')) {
    next.accentBar = scaleBar(lt.accentBar, pivotKey === 'bar');
  }
  if (next.extraBars) {
    next.extraBars = next.extraBars.map((b) =>
      b.id && keySet.has(b.id) ? scaleBar(b, pivotKey === b.id) : b
    );
  }

  const scaleMedia = (m: LowerThirdMediaSlot, isPivot: boolean): LowerThirdMediaSlot => {
    const pos = scaleCenter(m.offsetX ?? 0, m.offsetY ?? 0, isPivot);
    if (m.kind === 'png') {
      const baseW = m.width ?? m.size ?? 220;
      const baseH = m.height ?? m.size ?? 160;
      const nw = clamp(Math.round(baseW * factor), 24, 1880);
      const nh = clamp(Math.round(baseH * factor), 24, 1040);
      return {
        ...m,
        width: nw,
        height: nh,
        size: Math.max(nw, nh),
        borderWidth: m.borderWidth
          ? Math.max(0.5, Number((m.borderWidth * factor).toFixed(1)))
          : m.borderWidth,
        offsetX: pos.ox,
        offsetY: pos.oy,
      };
    }
    return {
      ...m,
      size: clamp(Math.round((m.size ?? 56) * factor), 20, 420),
      borderWidth: m.borderWidth
        ? Math.max(0.5, Number((m.borderWidth * factor).toFixed(1)))
        : m.borderWidth,
      offsetX: pos.ox,
      offsetY: pos.oy,
    };
  };
  if (keySet.has('media')) {
    next.media = scaleMedia(lt.media, pivotKey === 'media');
  }
  if (next.extraMedia) {
    next.extraMedia = next.extraMedia.map((m) =>
      m.id && keySet.has(m.id) ? scaleMedia(m, pivotKey === m.id) : m
    );
  }

  next.lines = next.lines.map((l) => {
    if (!keySet.has(l.id)) return l;
    const pos = scaleCenter(l.offsetX ?? 0, l.offsetY ?? 0, pivotKey === l.id);
    const hasBg = (l.lineBackgroundOpacity ?? 0) > 0.02;
    return {
      ...l,
      fontSize: clamp(Math.round(l.fontSize * factor), 14, 160),
      linePaddingX: hasBg
        ? clamp(Math.round((l.linePaddingX ?? 12) * factor), 4, 64)
        : l.linePaddingX,
      linePaddingY: hasBg
        ? clamp(Math.round((l.linePaddingY ?? 4) * factor), 2, 40)
        : l.linePaddingY,
      customMaxWidth: l.customMaxWidth
        ? clamp(Math.round(l.customMaxWidth * factor), 60, 1780)
        : l.customMaxWidth,
      offsetX: pos.ox,
      offsetY: pos.oy,
    };
  });
  return next;
}

function applyEdgeWidthResizeToKeys(
  lt: LowerThirdConfig,
  targetKeys: string[],
  primaryKey: string,
  origW1080: number,
  factorW: number,
  effDx1080: number
): LowerThirdConfig {
  const keySet = new Set(targetKeys);
  const next = cloneLowerThirdConfig(lt);

  if (keySet.has('card') && !next.cardRemoved) {
    const baseW = lt.cardWidth ?? (primaryKey === 'card' ? origW1080 : 420);
    next.cardWidth = clamp(Math.round(baseW * factorW), 24, 1880);
  }
  if (next.extraCards) {
    next.extraCards = next.extraCards.map((c) =>
      keySet.has(c.id)
        ? { ...c, width: clamp(Math.round(c.width * factorW), 24, 1880) }
        : c
    );
  }

  const resizeBarW = (b: LowerThirdAccentBar): LowerThirdAccentBar => {
    const isVert = b.position === 'left' || b.position === 'right';
    if (isVert) {
      return {
        ...b,
        thickness: clamp(Math.round((b.thickness ?? 6) + effDx1080), 2, 40),
      };
    }
    return {
      ...b,
      customLength: clamp(Math.round((b.customLength ?? origW1080) * factorW), 16, 1600),
    };
  };
  if (keySet.has('bar')) next.accentBar = resizeBarW(lt.accentBar);
  if (next.extraBars) {
    next.extraBars = next.extraBars.map((b) =>
      b.id && keySet.has(b.id) ? resizeBarW(b) : b
    );
  }

  const resizeMediaW = (m: LowerThirdMediaSlot): LowerThirdMediaSlot => {
    if (m.kind === 'png') {
      const baseW = m.width ?? (origW1080 || 220);
      const nw = clamp(Math.round(baseW * factorW), 24, 1880);
      return { ...m, width: nw, size: Math.max(nw, m.height ?? nw) };
    }
    return { ...m, size: clamp(Math.round((m.size ?? 56) * factorW), 20, 420) };
  };
  if (keySet.has('media')) next.media = resizeMediaW(lt.media);
  if (next.extraMedia) {
    next.extraMedia = next.extraMedia.map((m) =>
      m.id && keySet.has(m.id) ? resizeMediaW(m) : m
    );
  }

  next.lines = next.lines.map((l) => {
    if (!keySet.has(l.id)) return l;
    const baseW =
      l.id === primaryKey ? origW1080 : l.customMaxWidth ?? origW1080;
    return {
      ...l,
      customMaxWidth: clamp(Math.round(baseW * factorW), 60, 1780),
    };
  });
  return next;
}

export const TitleDesignPanel: React.FC<TitleDesignPanelProps> = ({
  brandAssets,
  selectedTextComponent,
  playheadTime,
  titleTemplates,
  accessConfig,
  onSaveBrandAsset,
  onApplyToSelectedTextComponent,
  onInsertTextComponentToTimeline,
  onSaveTitleTemplate,
  onDeleteTitleTemplate,
  onUpdateAccessConfig,
  onNotify,
  onCloseStudio,
}) => {
  const [backdrop, setBackdrop] = useState<BackdropStyle>('dark');
  const [artboardZoom, setArtboardZoom] = useState<number>(1.2);
  const [artboardPan, setArtboardPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [rightTab, setRightTab] = useState<RightStudioTab>('design');
  const [quickAddTray, setQuickAddTray] = useState<QuickAddTray>('none');
  const [iconCategory, setIconCategory] = useState<LowerThirdIconCategory>('all');
  const [iconPopoverLeft, setIconPopoverLeft] = useState<number | null>(null);
  const [templatesModalOpen, setTemplatesModalOpen] = useState(false);

  const stageViewportRef = useRef<HTMLDivElement>(null);
  const [stageViewportSize, setStageViewportSize] = useState<{ w: number; h: number }>({
    w: 760,
    h: 500,
  });

  const logicalW = ARTBOARD_W;
  const logicalH = ARTBOARD_H;
  const scaleTo1080 = 1080 / logicalH;

  const [lowerThird, setLowerThird] = useState<LowerThirdConfig>(() =>
    cloneLowerThirdConfig(LOWER_THIRD_PRESETS[0].config)
  );
  const [textAlign, setTextAlign] = useState<TextAlignment>(LOWER_THIRD_PRESETS[0].textAlign);
  const [posX, setPosX] = useState<number>(LOWER_THIRD_PRESETS[0].x);
  const [posY, setPosY] = useState<number>(LOWER_THIRD_PRESETS[0].y);
  const [cardRotation, setCardRotation] = useState<number>(0);
  const [maxWidthPercent, setMaxWidthPercent] = useState<number>(
    LOWER_THIRD_PRESETS[0].maxWidthPercent
  );
  const [durationSec, setDurationSec] = useState<number>(4.5);
  const [titleAnimation, setTitleAnimation] = useState<TitleAnimationConfig | undefined>(
    undefined
  );
  const [isPreviewPlayingAnim, setIsPreviewPlayingAnim] = useState(false);
  const [previewAnimTimeSec, setPreviewAnimTimeSec] = useState(0);

  const [selectedObj, setSelectedObj] = useState<SelectedCanvasObject | null>({
    kind: 'line',
    lineId: LOWER_THIRD_PRESETS[0].config.lines[0]?.id ?? 'line_1',
  });
  const [showCanvasHandles, setShowCanvasHandles] = useState(false);
  const [lastLineId, setLastLineId] = useState<string>(
    LOWER_THIRD_PRESETS[0].config.lines[0]?.id ?? 'line_1'
  );
  const [inlineEditLineId, setInlineEditLineId] = useState<string | null>(null);
  const [snapGuide, setSnapGuide] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });

  // Drag-reorder state for Illustrator/Photoshop Layers panel
  const [draggingLayerKey, setDraggingLayerKey] = useState<string | null>(null);
  const [dragOverLayerKey, setDragOverLayerKey] = useState<string | null>(null);

  // Contextual Display Toolbar Popover
  const [ctxPopover, setCtxPopover] = useState<{
    id: ContextualPopoverId;
    left: number;
  } | null>(null);
  const ctxToolbarRef = useRef<HTMLDivElement>(null);
  const tier2ToolbarRef = useRef<HTMLDivElement>(null);
  const contentBarUndoLineRef = useRef<string | null>(null);

  // Undo / Redo Stacks
  const [undoStack, setUndoStack] = useState<TitleDesignSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<TitleDesignSnapshot[]>([]);

  // Canvas & Layout Metrics
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const rawLayoutMetricsRef = useRef<LowerThirdLayoutMetrics | null>(null);
  const [layoutMetrics, setLayoutMetrics] = useState<LowerThirdLayoutMetrics | null>(null);
  const [renderTick, setRenderTick] = useState(0);
  const [canvasDropActive, setCanvasDropActive] = useState(false);

  // Title Template Export & Permissions
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  const [exportName, setExportName] = useState('Lower-Third Thiện Linh Mới');
  const [exportCategory, setExportCategory] =
    useState<TitleDesignTemplate['category']>('lower_third');
  const [exportTier, setExportTier] = useState<TitleTemplateTier>('free');
  const [exportEnabled, setExportEnabled] = useState(true);
  const [templateFilter, setTemplateFilter] = useState<'all' | TitleTemplateTier>('all');
  const [busyExport, setBusyExport] = useState(false);

  const pngUploadInputRef = useRef<HTMLInputElement>(null);
  const pngUploadTargetMediaIdRef = useRef<string | null>(null);
  const jsonImportInputRef = useRef<HTMLInputElement>(null);
  const inlineTextareaRef = useRef<HTMLTextAreaElement>(null);

  const imageAssets = useMemo(
    () => brandAssets.filter((a) => a.mediaType === 'image'),
    [brandAssets]
  );

  // Keep lastLineId synced whenever a line is selected or lines change
  useEffect(() => {
    if (selectedObj?.kind === 'line') {
      setLastLineId(selectedObj.lineId);
    }
  }, [selectedObj]);

  useEffect(() => {
    if (!lowerThird.lines.some((l) => l.id === lastLineId) && lowerThird.lines[0]) {
      setLastLineId(lowerThird.lines[0].id);
    }
  }, [lowerThird.lines, lastLineId]);

  // Measure left design stage viewport to fit exact aspect ratio
  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setStageViewportSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fittedStageBox = useMemo(() => {
    const availW = Math.max(220, stageViewportSize.w - 24);
    const availH = Math.max(180, stageViewportSize.h - 24);
    const ratio = ARTBOARD_W / ARTBOARD_H;
    let w = availW;
    let h = w / ratio;
    if (h > availH) {
      h = availH;
      w = h * ratio;
    }
    return {
      width: Math.max(160, Math.floor(w)),
      height: Math.max(160, Math.floor(h)),
    };
  }, [stageViewportSize.w, stageViewportSize.h]);

  // Snapshot helpers
  const captureSnapshot = useCallback(
    (): TitleDesignSnapshot => ({
      lowerThird: cloneLowerThirdConfig(lowerThird),
      textAlign,
      posX,
      posY,
      cardRotation,
      maxWidthPercent,
      durationSec,
      titleAnimation: titleAnimation ? { ...titleAnimation } : undefined,
    }),
    [lowerThird, textAlign, posX, posY, cardRotation, maxWidthPercent, durationSec, titleAnimation]
  );

  const applySnapshot = useCallback((snap: TitleDesignSnapshot) => {
    setLowerThird(cloneLowerThirdConfig(snap.lowerThird));
    setTextAlign(snap.textAlign);
    setPosX(snap.posX);
    setPosY(snap.posY);
    setCardRotation(snap.cardRotation ?? 0);
    setMaxWidthPercent(snap.maxWidthPercent);
    setDurationSec(snap.durationSec);
    setTitleAnimation(snap.titleAnimation ? { ...snap.titleAnimation } : undefined);
  }, []);

  const pushUndoSnapshot = useCallback(
    (explicitSnap?: TitleDesignSnapshot) => {
      const snap = explicitSnap ?? captureSnapshot();
      setUndoStack((prev) => [...prev.slice(-39), snap]);
      setRedoStack([]);
    },
    [captureSnapshot]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const currentSnap = captureSnapshot();
      setRedoStack((r) => [...r.slice(-39), currentSnap]);
      applySnapshot(last);
      return prev.slice(0, -1);
    });
  }, [captureSnapshot, applySnapshot]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      const currentSnap = captureSnapshot();
      setUndoStack((u) => [...u.slice(-39), currentSnap]);
      applySnapshot(next);
      return prev.slice(0, -1);
    });
  }, [captureSnapshot, applySnapshot]);

  // Subscribe to async fonts & PNG image loads
  useEffect(() => {
    const u1 = subscribeLowerThirdImageLoad(() => setRenderTick((n) => n + 1));
    const u2 = subscribeBrandFonts(() => setRenderTick((n) => n + 1));
    return () => {
      u1();
      u2();
    };
  }, []);

  // Load selected Timeline text component on mount if it has lowerThird
  const initializedFromTimelineRef = useRef(false);
  useEffect(() => {
    if (initializedFromTimelineRef.current) return;
    if (selectedTextComponent && selectedTextComponent.kind === 'text') {
      initializedFromTimelineRef.current = true;
      const tc = selectedTextComponent.textConfig;
      const lt = buildLowerThirdFromTextConfig(tc);
      setLowerThird(lt);
      setTextAlign(tc?.textAlign ?? 'left');
      setPosX(tc?.x ?? 35);
      setPosY(tc?.y ?? 82);
      setCardRotation(tc?.rotation ?? selectedTextComponent.transform?.rotation ?? 0);
      setMaxWidthPercent(tc?.maxWidthPercent ?? 74);
      setDurationSec(selectedTextComponent.duration || 4.5);
      setTitleAnimation(tc?.titleAnimation ? { ...tc.titleAnimation } : undefined);
      setSelectedObj(
        lt.lines[0]
          ? { kind: 'line', lineId: lt.lines[0].id }
          : { kind: 'card', cardId: 'card' }
      );
      if (lt.lines[0]) setLastLineId(lt.lines[0].id);
      setExportName(selectedTextComponent.name || 'Lower-Third Layer');
    }
  }, [selectedTextComponent]);

  const hasAnyTitleAnim = useMemo(
    () =>
      Boolean(titleAnimation && titleAnimation.preset !== 'none') ||
      lowerThird.lines.some(
        (l) => Boolean(l.titleAnimation && l.titleAnimation.preset !== 'none')
      ),
    [titleAnimation, lowerThird.lines]
  );

  // Live Artboard Animation Preview Clock
  useEffect(() => {
    if (!isPreviewPlayingAnim || !hasAnyTitleAnim) {
      return;
    }
    if (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      setIsPreviewPlayingAnim(false);
      return;
    }
    const loopDur = Math.max(1.2, Number(durationSec) || 4.5);
    let rafId = 0;
    let startTs: number | null = null;
    let lastDraw = 0;
    const step = (ts: number) => {
      if (startTs === null) startTs = ts;
      if (ts - lastDraw >= 32) {
        lastDraw = ts;
        const elapsed = ((ts - startTs) / 1000) % loopDur;
        setPreviewAnimTimeSec(elapsed);
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [isPreviewPlayingAnim, hasAnyTitleAnim, durationSec]);

  useEffect(() => {
    if (inlineEditLineId) {
      const t = window.setTimeout(() => {
        inlineTextareaRef.current?.focus();
        inlineTextareaRef.current?.select();
      }, 20);
      return () => window.clearTimeout(t);
    }
  }, [inlineEditLineId]);

  const displayZoom = artboardZoom;
  const renderPosX = 50 + (artboardPan.x / logicalW) * 100;
  const renderPosY = 50 + (artboardPan.y / logicalH) * 100;
  const zoomedCardCx =
    logicalW / 2 + ((renderPosX / 100) * logicalW - logicalW / 2) * displayZoom;
  const zoomedCardCy =
    logicalH / 2 + ((renderPosY / 100) * logicalH - logicalH / 2) * displayZoom;

  // Render Clean Cluster Artboard
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = logicalW;
    const H = logicalH;
    ctx.clearRect(0, 0, W, H);

    // Artboard backdrop
    if (backdrop === 'checker') {
      const cell = 20;
      for (let py = 0; py < H; py += cell) {
        for (let px = 0; px < W; px += cell) {
          const isEven = ((px / cell + py / cell) & 1) === 0;
          ctx.fillStyle = isEven ? '#1C2028' : '#12151B';
          ctx.fillRect(px, py, cell, cell);
        }
      }
    } else if (backdrop === 'wood') {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#3C2B1D');
      grad.addColorStop(0.55, '#271C14');
      grad.addColorStop(1, '#151210');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#13161E');
      grad.addColorStop(1, '#090A0D');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.save();
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      for (let gy = 24; gy < H; gy += 28) {
        for (let gx = 24; gx < W; gx += 28) {
          ctx.fillRect(gx, gy, 1.5, 1.5);
        }
      }
      ctx.restore();
    }

    // Artboard center crosshair
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.045)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(W / 2, 0);
    ctx.lineTo(W / 2, H);
    ctx.moveTo(0, H / 2);
    ctx.lineTo(W, H / 2);
    ctx.stroke();
    ctx.restore();

    const textCfg = buildTextConfigFromLowerThird(lowerThird, {
      textAlign,
      x: renderPosX,
      y: renderPosY,
      maxWidthPercent,
      opacity: 1,
      rotation: cardRotation,
      titleAnimation,
    });

    const effectiveDur = Math.max(1, Number(durationSec) || 4.5);
    const previewClip: TextClip = {
      id: 'lt_preview_clip',
      trackId: 'track_text',
      type: 'text',
      name: 'Lower-Third Preview',
      startTime: 0,
      duration: effectiveDur,
      inPoint: 0,
      outPoint: effectiveDur,
      presetId: 'custom',
      text: textCfg.text,
      fontFamily: textCfg.fontFamily,
      fontSize: textCfg.fontSize,
      fontWeight: textCfg.fontWeight,
      color: textCfg.color,
      textAlign: textCfg.textAlign,
      x: textCfg.x,
      y: textCfg.y,
      maxWidthPercent: textCfg.maxWidthPercent,
      backgroundColor: textCfg.backgroundColor,
      backgroundOpacity: textCfg.backgroundOpacity,
      opacity: 1,
      rotation: cardRotation,
      fadeIn: 0,
      fadeOut: 0,
      strokes: textCfg.strokes,
      textShadow: textCfg.textShadow,
      lowerThird: textCfg.lowerThird,
      titleAnimation: textCfg.titleAnimation,
    };

    ctx.save();
    if (displayZoom !== 1) {
      ctx.translate(W / 2, H / 2);
      ctx.scale(displayZoom, displayZoom);
      ctx.translate(-W / 2, -H / 2);
    }
    const animClockSec =
      isPreviewPlayingAnim && hasAnyTitleAnim ? previewAnimTimeSec : undefined;
    const rawMetrics = renderLowerThirdWithLayout(ctx, previewClip, W, H, 1, animClockSec);
    ctx.restore();
    rawLayoutMetricsRef.current = rawMetrics;

    const scaleRect = (r: LowerThirdHitRect): LowerThirdHitRect =>
      displayZoom === 1
        ? r
        : {
            ...r,
            x: W / 2 + (r.x - W / 2) * displayZoom,
            y: H / 2 + (r.y - H / 2) * displayZoom,
            w: r.w * displayZoom,
            h: r.h * displayZoom,
          };

    const metrics: LowerThirdLayoutMetrics =
      displayZoom === 1
        ? rawMetrics
        : {
            boxX: W / 2 + (rawMetrics.boxX - W / 2) * displayZoom,
            boxY: H / 2 + (rawMetrics.boxY - H / 2) * displayZoom,
            boxW: rawMetrics.boxW * displayZoom,
            boxH: rawMetrics.boxH * displayZoom,
            coreCx: rawMetrics.coreCx !== undefined ? W / 2 + (rawMetrics.coreCx - W / 2) * displayZoom : undefined,
            coreCy: rawMetrics.coreCy !== undefined ? H / 2 + (rawMetrics.coreCy - H / 2) * displayZoom : undefined,
            coreW: rawMetrics.coreW !== undefined ? rawMetrics.coreW * displayZoom : undefined,
            coreH: rawMetrics.coreH !== undefined ? rawMetrics.coreH * displayZoom : undefined,
            coreRotation: rawMetrics.coreRotation,
            hitRects: rawMetrics.hitRects.map(scaleRect),
          };
    setLayoutMetrics(metrics);
  }, [
    lowerThird,
    textAlign,
    cardRotation,
    maxWidthPercent,
    backdrop,
    logicalW,
    logicalH,
    displayZoom,
    renderPosX,
    renderPosY,
    renderTick,
    titleAnimation,
    hasAnyTitleAnim,
    durationSec,
    isPreviewPlayingAnim,
    previewAnimTimeSec,
  ]);

  const bakeCurrentConfig = useCallback(
    (lt: LowerThirdConfig) =>
      bakeLowerThirdFromMetrics(
        lt,
        rawLayoutMetricsRef.current,
        renderPosX,
        renderPosY,
        logicalW,
        logicalH,
        scaleTo1080,
        maxWidthPercent
      ),
    [renderPosX, renderPosY, logicalW, logicalH, scaleTo1080, maxWidthPercent]
  );

  // Unified back-to-front layer order across ALL active layers (cards, bars, media, and lines)
  const resolvedItemOrder = useMemo(() => {
    const defaultGroupOrder: LowerThirdLayerGroup[] = ['bar', 'media', 'lines'];
    const reqGroup = lowerThird.layerOrder?.length ? lowerThird.layerOrder : defaultGroupOrder;
    const groupOrder: LowerThirdLayerGroup[] = [
      ...reqGroup,
      ...defaultGroupOrder.filter((g) => !reqGroup.includes(g)),
    ];
    const cardDefaults: string[] = [
      ...(!lowerThird.cardRemoved ? ['card'] : []),
      ...(lowerThird.extraCards ?? []).map((c) => c.id),
    ];
    const nonCardDefaults: string[] = [];
    for (const grp of groupOrder) {
      if (grp === 'bar') {
        if (lowerThird.accentBar.enabled) nonCardDefaults.push('bar');
        (lowerThird.extraBars ?? []).forEach((b) => {
          if (b.id && b.enabled) nonCardDefaults.push(b.id);
        });
      } else if (grp === 'media') {
        if (lowerThird.media.kind !== 'none') nonCardDefaults.push('media');
        (lowerThird.extraMedia ?? []).forEach((m) => {
          if (m.id && m.kind !== 'none') nonCardDefaults.push(m.id);
        });
      } else {
        for (const ln of lowerThird.lines) nonCardDefaults.push(ln.id);
      }
    }
    const allDefaults = [...cardDefaults, ...nonCardDefaults];
    if (!lowerThird.itemLayerOrder?.length) return allDefaults;
    const valid = new Set(allDefaults);
    const missingCards = cardDefaults.filter((k) => !lowerThird.itemLayerOrder!.includes(k));
    const missingOthers = nonCardDefaults.filter((k) => !lowerThird.itemLayerOrder!.includes(k));
    return [
      ...missingCards,
      ...lowerThird.itemLayerOrder.filter((k) => valid.has(k)),
      ...missingOthers,
    ];
  }, [
    lowerThird.layerOrder,
    lowerThird.itemLayerOrder,
    lowerThird.cardRemoved,
    lowerThird.extraCards,
    lowerThird.accentBar.enabled,
    lowerThird.extraBars,
    lowerThird.media.kind,
    lowerThird.extraMedia,
    lowerThird.lines,
  ]);

  // Front-to-back order for Photoshop/Illustrator Layer Panel
  const frontToBackKeys = useMemo(() => [...resolvedItemOrder].reverse(), [resolvedItemOrder]);

  const selectedRect = useMemo<LowerThirdHitRect | null>(() => {
    if (!layoutMetrics || !selectedObj) return null;
    return (
      layoutMetrics.hitRects.find((r) => {
        if (selectedObj.kind === 'line') {
          return r.kind === 'line' && r.lineId === selectedObj.lineId;
        }
        if (selectedObj.kind === 'card') {
          return r.kind === 'card' && (r.cardId ?? 'card') === selectedObj.cardId;
        }
        if (selectedObj.kind === 'bar') {
          return r.kind === 'bar' && (r.barId ?? 'bar') === selectedObj.barId;
        }
        return r.kind === 'media' && (r.mediaId ?? 'media') === selectedObj.mediaId;
      }) ?? null
    );
  }, [layoutMetrics, selectedObj]);

  const activeLine = useMemo(() => {
    if (selectedObj?.kind === 'line') {
      return lowerThird.lines.find((l) => l.id === selectedObj.lineId) ?? null;
    }
    if (!selectedObj) {
      return (
        lowerThird.lines.find((l) => l.id === lastLineId) ??
        lowerThird.lines[0] ??
        null
      );
    }
    return null;
  }, [selectedObj, lowerThird.lines, lastLineId]);

  const inspectorLine = useMemo(() => {
    if (selectedObj?.kind === 'line') {
      return lowerThird.lines.find((l) => l.id === selectedObj.lineId) ?? null;
    }
    if (!selectedObj) {
      return (
        lowerThird.lines.find((l) => l.id === lastLineId) ??
        lowerThird.lines[0] ??
        null
      );
    }
    return null;
  }, [selectedObj, lowerThird.lines, lastLineId]);

  const activeCard = useMemo(
    () =>
      selectedObj?.kind === 'card'
        ? getNormalizedCardFromConfig(lowerThird, selectedObj.cardId)
        : null,
    [selectedObj, lowerThird]
  );

  const activeBar = useMemo(
    () =>
      selectedObj?.kind === 'bar'
        ? getBarSlotFromConfig(lowerThird, selectedObj.barId)
        : null,
    [selectedObj, lowerThird]
  );

  const activeMedia = useMemo(
    () =>
      selectedObj?.kind === 'media'
        ? getMediaSlotFromConfig(lowerThird, selectedObj.mediaId)
        : null,
    [selectedObj, lowerThird]
  );

  const isObjLocked = useCallback(
    (obj: SelectedCanvasObject | null): boolean => {
      const key = selectionToLayerKey(obj);
      if (!key) return false;
      return isKeyLockedInConfig(lowerThird, key);
    },
    [lowerThird]
  );

  const selectedLocked = useMemo(() => isObjLocked(selectedObj), [isObjLocked, selectedObj]);

  const getVisualCenterOfRect = useCallback(
    (r: LowerThirdHitRect) => {
      const rc = { x: r.x + r.w / 2, y: r.y + r.h / 2 };
      return rotatePointAround(rc.x, rc.y, zoomedCardCx, zoomedCardCy, cardRotation);
    },
    [zoomedCardCx, zoomedCardCy, cardRotation]
  );

  const clientToLogical = useCallback(
    (clientX: number, clientY: number) => {
      const wrapper = stageWrapperRef.current;
      if (!wrapper) return { lx: 0, ly: 0 };
      const rect = wrapper.getBoundingClientRect();
      return {
        lx: ((clientX - rect.left) / Math.max(1, rect.width)) * logicalW,
        ly: ((clientY - rect.top) / Math.max(1, rect.height)) * logicalH,
      };
    },
    [logicalW, logicalH]
  );

  const dragSessionRef = useRef<{
    obj: SelectedCanvasObject;
    mode: TitleDragMode;
    startClientX: number;
    startClientY: number;
    startAngleDeg: number;
    centerLogicalX: number;
    centerLogicalY: number;
    origRectW: number;
    origRectH: number;
    startPanX: number;
    startPanY: number;
    stageRect: DOMRect;
    startSnapshot: TitleDesignSnapshot;
    bakedLowerThird: LowerThirdConfig;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const session = dragSessionRef.current;
      if (!session) return;
      const rect = session.stageRect;
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxCss = e.clientX - session.startClientX;
      const dyCss = e.clientY - session.startClientY;
      if (Math.abs(dxCss) > 2 || Math.abs(dyCss) > 2) {
        session.moved = true;
      }

      const dxLogical = ((dxCss / rect.width) * logicalW) / displayZoom;
      const dyLogical = ((dyCss / rect.height) * logicalH) / displayZoom;
      const base = session.startSnapshot;
      const bakedLt = session.bakedLowerThird;
      const primaryKey = selectionToLayerKey(session.obj);
      if (!primaryKey) return;
      const targetKeys = getTransformTargetKeys(bakedLt, primaryKey);
      if (targetKeys.length === 0) return;

      if (session.mode === 'rotate') {
        const lx = ((e.clientX - rect.left) / rect.width) * logicalW;
        const ly = ((e.clientY - rect.top) / rect.height) * logicalH;
        const curAngleDeg =
          (Math.atan2(lx - session.centerLogicalX, -(ly - session.centerLogicalY)) * 180) /
          Math.PI;
        const deltaDeg = curAngleDeg - session.startAngleDeg;
        setLowerThird(
          applyRotationDeltaToKeys(bakedLt, targetKeys, primaryKey, deltaDeg, e.shiftKey)
        );
        return;
      }

      if (session.mode !== 'move') {
        const selObj = session.obj;
        const activeRot =
          selObj.kind === 'card'
            ? getNormalizedCardFromConfig(bakedLt, selObj.cardId)?.rotation ?? 0
            : selObj.kind === 'line'
            ? bakedLt.lines.find((l) => l.id === selObj.lineId)?.rotation ?? 0
            : selObj.kind === 'media'
            ? getMediaSlotFromConfig(bakedLt, selObj.mediaId)?.rotation ?? 0
            : getBarSlotFromConfig(bakedLt, selObj.barId)?.rotation ?? 0;
        const totalRot = base.cardRotation + activeRot;

        const localDelta = rotatePointAround(dxLogical, dyLogical, 0, 0, -totalRot);
        const signX =
          session.mode === 'resize_e' ||
          session.mode === 'resize_ne' ||
          session.mode === 'resize_se'
            ? 1
            : -1;
        const signY =
          session.mode === 'resize_se' || session.mode === 'resize_sw'
            ? 1
            : session.mode === 'resize_ne' || session.mode === 'resize_nw'
            ? -1
            : 0;

        const isEdgeWidthOnly = session.mode === 'resize_w' || session.mode === 'resize_e';
        const effDx = localDelta.x * signX;
        const effDy = localDelta.y * signY;
        const origWZoomed = session.origRectW / displayZoom;
        const origHZoomed = session.origRectH / displayZoom;
        const factorW = clamp((origWZoomed + effDx * 2) / Math.max(16, origWZoomed), 0.15, 6);
        const factorH =
          signY !== 0
            ? clamp((origHZoomed + effDy * 2) / Math.max(16, origHZoomed), 0.15, 6)
            : factorW;
        const uniformFactor = isEdgeWidthOnly ? factorW : (factorW + factorH) / 2;

        if (isEdgeWidthOnly) {
          setLowerThird(
            applyEdgeWidthResizeToKeys(
              bakedLt,
              targetKeys,
              primaryKey,
              Math.max(24, Math.round(origWZoomed * scaleTo1080)),
              factorW,
              effDx * scaleTo1080
            )
          );
        } else {
          setLowerThird(
            applyUniformScaleToKeys(bakedLt, targetKeys, primaryKey, uniformFactor)
          );
        }
        return;
      }

      // MOVE MODE — moves ONLY selected layer (plus explicitly linked layers if any)
      const cardLocal = rotatePointAround(dxLogical, dyLogical, 0, 0, -base.cardRotation);
      let dx1080 = Math.round(cardLocal.x * scaleTo1080);
      let dy1080 = Math.round(cardLocal.y * scaleTo1080);
      const origCenter = getKeyCenterOffset1080(bakedLt, primaryKey);
      let sx = false;
      let sy = false;
      if (!e.shiftKey) {
        if (Math.abs(origCenter.ox + dx1080) <= 6) {
          dx1080 = -origCenter.ox;
          sx = true;
        }
        if (Math.abs(origCenter.oy + dy1080) <= 6) {
          dy1080 = -origCenter.oy;
          sy = true;
        }
      }
      setSnapGuide({ x: sx, y: sy });
      setLowerThird(patchOffsetForKeys(bakedLt, targetKeys, dx1080, dy1080));
    };

    const finishDrag = () => {
      const session = dragSessionRef.current;
      if (!session) return;
      if (session.moved) {
        pushUndoSnapshot(session.startSnapshot);
      }
      dragSessionRef.current = null;
      setSnapGuide({ x: false, y: false });
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [logicalW, logicalH, displayZoom, scaleTo1080, pushUndoSnapshot]);

  const startOverlayDrag = useCallback(
    (
      obj: SelectedCanvasObject,
      hitRect: LowerThirdHitRect,
      mode: TitleDragMode,
      e: React.PointerEvent
    ) => {
      e.stopPropagation();
      if (inlineEditLineId && !(obj.kind === 'line' && obj.lineId === inlineEditLineId)) {
        setInlineEditLineId(null);
      }
      setSelectedObj(obj);
      setShowCanvasHandles(true);
      setRightTab('design');

      if (isObjLocked(obj)) {
        return;
      }

      const wrapper = stageWrapperRef.current;
      if (!wrapper) return;
      const stageRect = wrapper.getBoundingClientRect();
      const { lx, ly } = clientToLogical(e.clientX, e.clientY);
      const vc = getVisualCenterOfRect(hitRect);
      const startAngleDeg = (Math.atan2(lx - vc.x, -(ly - vc.y)) * 180) / Math.PI;

      dragSessionRef.current = {
        obj,
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        startAngleDeg,
        centerLogicalX: vc.x,
        centerLogicalY: vc.y,
        origRectW: Math.max(16, hitRect.w),
        origRectH: Math.max(16, hitRect.h),
        startPanX: artboardPan.x,
        startPanY: artboardPan.y,
        stageRect,
        startSnapshot: captureSnapshot(),
        bakedLowerThird: bakeCurrentConfig(lowerThird),
        moved: false,
      };
    },
    [
      inlineEditLineId,
      isObjLocked,
      clientToLogical,
      getVisualCenterOfRect,
      captureSnapshot,
      bakeCurrentConfig,
      lowerThird,
      artboardPan.x,
      artboardPan.y,
    ]
  );

  // Drag & Drop from quick add dock straight onto Canvas
  const computeDropOffset1080 = (clientX: number, clientY: number) => {
    const { lx, ly } = clientToLogical(clientX, clientY);
    const unrot = rotatePointAround(lx, ly, zoomedCardCx, zoomedCardCy, -cardRotation);
    return {
      dx1080: Math.round(((unrot.x - zoomedCardCx) / displayZoom) * scaleTo1080),
      dy1080: Math.round(((unrot.y - zoomedCardCy) / displayZoom) * scaleTo1080),
    };
  };

  const handleCanvasDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (
      e.dataTransfer.types.includes('application/x-lt-icon') ||
      e.dataTransfer.types.includes('application/x-lt-png') ||
      e.dataTransfer.types.includes('application/x-lt-bar') ||
      e.dataTransfer.types.includes('application/x-lt-text')
    ) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!canvasDropActive) setCanvasDropActive(true);
    }
  };

  // Multi-instance Layer Mutators + Independent/Linked Layer Helpers
  const updateCardById = useCallback(
    (
      cardId: string,
      patch: Partial<LowerThirdCardItem>,
      recordUndo = true,
      bakeBeforeMutate = false
    ) => {
      if (recordUndo) pushUndoSnapshot();
      setLowerThird((prev) => {
        const base = bakeBeforeMutate ? bakeCurrentConfig(prev) : prev;
        if (cardId === 'card') {
          return {
            ...base,
            cardRemoved: false,
            ...(patch.hidden !== undefined ? { cardHidden: patch.hidden } : {}),
            ...(patch.locked !== undefined ? { cardLocked: patch.locked } : {}),
            ...(patch.linked !== undefined ? { cardLinked: patch.linked } : {}),
            ...(patch.backgroundColor !== undefined ? { backgroundColor: patch.backgroundColor } : {}),
            ...(patch.secondaryBgColor !== undefined ? { secondaryBgColor: patch.secondaryBgColor } : {}),
            ...(patch.backgroundOpacity !== undefined ? { backgroundOpacity: patch.backgroundOpacity } : {}),
            ...(patch.borderRadius !== undefined ? { borderRadius: patch.borderRadius } : {}),
            ...(patch.borderColor !== undefined ? { borderColor: patch.borderColor } : {}),
            ...(patch.borderWidth !== undefined ? { borderWidth: patch.borderWidth } : {}),
            ...(patch.width !== undefined ? { cardWidth: patch.width } : {}),
            ...(patch.height !== undefined ? { cardHeight: patch.height } : {}),
            ...(patch.offsetX !== undefined ? { cardOffsetX: patch.offsetX } : {}),
            ...(patch.offsetY !== undefined ? { cardOffsetY: patch.offsetY } : {}),
            ...(patch.rotation !== undefined ? { cardRotation: patch.rotation } : {}),
          };
        }
        return {
          ...base,
          extraCards: (base.extraCards ?? []).map((c) =>
            c.id === cardId ? { ...c, ...patch } : c
          ),
        };
      });
    },
    [pushUndoSnapshot, bakeCurrentConfig]
  );

  const updateBarById = useCallback(
    (
      barId: string,
      patch: Partial<LowerThirdAccentBar>,
      recordUndo = true,
      bakeBeforeMutate = false
    ) => {
      if (recordUndo) pushUndoSnapshot();
      setLowerThird((prev) => {
        const base = bakeBeforeMutate ? bakeCurrentConfig(prev) : prev;
        if (barId === 'bar') {
          return { ...base, accentBar: { ...base.accentBar, ...patch } };
        }
        return {
          ...base,
          extraBars: (base.extraBars ?? []).map((b) =>
            b.id === barId ? { ...b, ...patch } : b
          ),
        };
      });
    },
    [pushUndoSnapshot, bakeCurrentConfig]
  );

  const updateMediaById = useCallback(
    (
      mediaId: string,
      patch: Partial<LowerThirdMediaSlot>,
      recordUndo = true,
      bakeBeforeMutate = false
    ) => {
      if (recordUndo) pushUndoSnapshot();
      setLowerThird((prev) => {
        const base = bakeBeforeMutate ? bakeCurrentConfig(prev) : prev;
        if (mediaId === 'media') {
          return { ...base, media: { ...base.media, ...patch } };
        }
        return {
          ...base,
          extraMedia: (base.extraMedia ?? []).map((m) =>
            m.id === mediaId ? { ...m, ...patch } : m
          ),
        };
      });
    },
    [pushUndoSnapshot, bakeCurrentConfig]
  );

  const toggleLayerLink = useCallback(
    (key: string) => {
      pushUndoSnapshot();
      setLowerThird((prev) => {
        const next = bakeCurrentConfig(prev);
        if (key === 'card') {
          next.cardLinked = !next.cardLinked;
          return next;
        }
        if ((next.extraCards ?? []).some((c) => c.id === key)) {
          next.extraCards = (next.extraCards ?? []).map((c) =>
            c.id === key ? { ...c, linked: !c.linked } : c
          );
          return next;
        }
        if (key === 'bar') {
          next.accentBar = { ...next.accentBar, linked: !next.accentBar.linked };
          return next;
        }
        if ((next.extraBars ?? []).some((b) => b.id === key)) {
          next.extraBars = (next.extraBars ?? []).map((b) =>
            b.id === key ? { ...b, linked: !b.linked } : b
          );
          return next;
        }
        if (key === 'media') {
          next.media = { ...next.media, linked: !next.media.linked };
          return next;
        }
        if ((next.extraMedia ?? []).some((m) => m.id === key)) {
          next.extraMedia = (next.extraMedia ?? []).map((m) =>
            m.id === key ? { ...m, linked: !m.linked } : m
          );
          return next;
        }
        next.lines = next.lines.map((l) =>
          l.id === key ? { ...l, linked: !l.linked } : l
        );
        return next;
      });
    },
    [pushUndoSnapshot, bakeCurrentConfig]
  );

  const addNewMediaSlot = useCallback(
    (
      slotPatch: Partial<LowerThirdMediaSlot>,
      dropOffset?: { ox: number; oy: number }
    ) => {
      pushUndoSnapshot();
      let createdId = 'media';
      setLowerThird((prev) => {
        const baked = bakeCurrentConfig(prev);
        const currentMediaCount =
          (baked.media.kind !== 'none' ? 1 : 0) +
          (baked.extraMedia ?? []).filter((m) => m.kind !== 'none').length;
        const stagger = currentMediaCount * 22;
        const baseOrder = baked.itemLayerOrder?.length
          ? [...baked.itemLayerOrder]
          : getAllActiveLayerKeys(baked);

        if (baked.media.kind === 'none') {
          createdId = 'media';
          return {
            ...baked,
            media: {
              ...baked.media,
              position: 'left',
              size: 56,
              rounded: 16,
              gap: 14,
              iconColor: baked.media.iconColor || '#D4A359',
              ...slotPatch,
              hidden: false,
              locked: false,
              linked: false,
              independent: true,
              offsetX: dropOffset?.ox ?? 0,
              offsetY: dropOffset?.oy ?? 0,
              rotation: 0,
            },
            itemLayerOrder: [...baseOrder.filter((k) => k !== 'media'), 'media'],
          };
        }

        createdId = generateId('ltmedia');
        const newSlot: LowerThirdMediaSlot = {
          id: createdId,
          kind: slotPatch.kind ?? 'icon',
          position: 'left',
          size: slotPatch.size ?? 56,
          width: slotPatch.width,
          height: slotPatch.height,
          rounded: slotPatch.rounded ?? 16,
          gap: 14,
          iconId: slotPatch.iconId ?? 'award',
          iconColor: slotPatch.iconColor ?? '#D4A359',
          pngBrandAssetId: slotPatch.pngBrandAssetId,
          pngDataUrl: slotPatch.pngDataUrl,
          pngName: slotPatch.pngName,
          hidden: false,
          locked: false,
          linked: false,
          independent: true,
          offsetX: dropOffset?.ox ?? stagger,
          offsetY: dropOffset?.oy ?? stagger,
          rotation: 0,
        };
        return {
          ...baked,
          extraMedia: [...(baked.extraMedia ?? []), newSlot],
          itemLayerOrder: [...baseOrder, createdId],
        };
      });
      setShowCanvasHandles(false);
      setSelectedObj({ kind: 'media', mediaId: createdId });
      setRightTab('design');
      setQuickAddTray('none');
      return createdId;
    },
    [pushUndoSnapshot, bakeCurrentConfig]
  );

  const handleCreateNewBar = useCallback(
    (dropOffset?: { ox: number; oy: number }) => {
      pushUndoSnapshot();
      let createdId = 'bar';
      setLowerThird((prev) => {
        const baked = bakeCurrentConfig(prev);
        const currentBarCount =
          (baked.accentBar.enabled ? 1 : 0) +
          (baked.extraBars ?? []).filter((b) => b.enabled).length;
        const stagger = currentBarCount * 20;
        const baseOrder = baked.itemLayerOrder?.length
          ? [...baked.itemLayerOrder]
          : getAllActiveLayerKeys(baked);

        if (!baked.accentBar.enabled) {
          createdId = 'bar';
          return {
            ...baked,
            accentBar: {
              ...baked.accentBar,
              enabled: true,
              hidden: false,
              locked: false,
              linked: false,
              independent: true,
              customLength: baked.accentBar.customLength ?? 220,
              offsetX: dropOffset?.ox ?? 0,
              offsetY: dropOffset?.oy ?? 0,
              rotation: 0,
            },
            itemLayerOrder: [...baseOrder.filter((k) => k !== 'bar'), 'bar'],
          };
        }

        createdId = generateId('ltbar');
        const newBar: LowerThirdAccentBar = {
          id: createdId,
          name: `Thanh màu ${currentBarCount + 1}`,
          enabled: true,
          position: 'left',
          color: '#D4A359',
          thickness: 6,
          customLength: 220,
          radius: 3,
          opacity: 1,
          hidden: false,
          locked: false,
          linked: false,
          independent: true,
          offsetX: dropOffset?.ox ?? stagger,
          offsetY: dropOffset?.oy ?? stagger,
          rotation: 0,
        };
        return {
          ...baked,
          extraBars: [...(baked.extraBars ?? []), newBar],
          itemLayerOrder: [...baseOrder, createdId],
        };
      });
      setShowCanvasHandles(false);
      setSelectedObj({ kind: 'bar', barId: createdId });
      setRightTab('design');
      setQuickAddTray('none');
    },
    [pushUndoSnapshot, bakeCurrentConfig]
  );

  const handleCreateNewCard = useCallback(() => {
    pushUndoSnapshot();
    let createdId = 'card';
    setLowerThird((prev) => {
      const baked = bakeCurrentConfig(prev);
      const currentCardCount =
        (!baked.cardRemoved ? 1 : 0) + (baked.extraCards ?? []).length;
      const stagger = currentCardCount * 22;
      const baseOrder = baked.itemLayerOrder?.length
        ? [...baked.itemLayerOrder]
        : getAllActiveLayerKeys(baked);

      if (baked.cardRemoved) {
        createdId = 'card';
        return {
          ...baked,
          cardRemoved: false,
          cardHidden: false,
          cardLocked: false,
          cardLinked: false,
          backgroundColor: baked.backgroundColor || '#111318',
          backgroundOpacity: baked.backgroundOpacity < 0.05 ? 0.88 : baked.backgroundOpacity,
          borderRadius: baked.borderRadius ?? 12,
          cardWidth: 380,
          cardHeight: 112,
          cardOffsetX: 0,
          cardOffsetY: 0,
          cardRotation: 0,
          itemLayerOrder: [...baseOrder.filter((k) => k !== 'card'), 'card'],
        };
      }

      createdId = generateId('ltcard');
      const newCard: LowerThirdCardItem = {
        id: createdId,
        name: `Thẻ nền ${currentCardCount + 1}`,
        backgroundColor: '#161922',
        backgroundOpacity: 0.9,
        borderRadius: 12,
        borderColor: '#D4A359',
        borderWidth: 1,
        width: 340,
        height: 108,
        offsetX: stagger,
        offsetY: stagger,
        rotation: 0,
        hidden: false,
        locked: false,
        linked: false,
      };
      return {
        ...baked,
        extraCards: [...(baked.extraCards ?? []), newCard],
        itemLayerOrder: [...baseOrder, createdId],
      };
    });
    setShowCanvasHandles(false);
    setSelectedObj({ kind: 'card', cardId: createdId });
    setRightTab('design');
    setQuickAddTray('none');
  }, [pushUndoSnapshot, bakeCurrentConfig]);

  const handleNewBlankTemplate = useCallback(() => {
    pushUndoSnapshot();
    const lineId = generateId('ltline');
    const blankLt: LowerThirdConfig = {
      backgroundColor: '#111318',
      backgroundOpacity: 0.88,
      borderRadius: 12,
      paddingX: 24,
      paddingY: 16,
      lineGap: 6,
      cardRemoved: true,
      cardHidden: true,
      cardLinked: false,
      accentBar: {
        enabled: false,
        position: 'left',
        color: '#D4A359',
        thickness: 6,
        radius: 3,
        offsetX: 0,
        offsetY: 0,
        independent: true,
      },
      media: {
        kind: 'none',
        position: 'left',
        size: 56,
        rounded: 16,
        gap: 14,
        iconId: 'award',
        iconColor: '#D4A359',
        independent: true,
      },
      lines: [
        {
          id: lineId,
          text: 'Tiêu đề mới',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 44,
          fontWeight: '700',
          color: '#F5F5F7',
          textAlign: 'center',
          offsetX: 0,
          offsetY: 0,
          independent: true,
          customMaxWidth: 680,
        },
      ],
      extraCards: [],
      extraBars: [],
      extraMedia: [],
      itemLayerOrder: [lineId],
    };
    setLowerThird(blankLt);
    setTextAlign('center');
    setPosX(50);
    setPosY(50);
    setArtboardPan({ x: 0, y: 0 });
    setCardRotation(0);
    setMaxWidthPercent(76);
    setDurationSec(4.5);
    setTitleAnimation(undefined);
    setIsPreviewPlayingAnim(false);
    setSelectedObj({ kind: 'line', lineId });
    setLastLineId(lineId);
    setShowCanvasHandles(false);
    setInlineEditLineId(null);
    setQuickAddTray('none');
    setEditingTemplateId(null);
    setExportName('Mẫu Title Mới');
    onNotify('ok', 'Đã tạo mẫu Title mới hoàn toàn.');
  }, [pushUndoSnapshot, onNotify]);

  const handleCanvasDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setCanvasDropActive(false);
    const iconId = e.dataTransfer.getData('application/x-lt-icon') as LowerThirdIconId;
    const pngAssetId = e.dataTransfer.getData('application/x-lt-png');
    const barDrop = e.dataTransfer.getData('application/x-lt-bar');
    const textDrop = e.dataTransfer.getData('application/x-lt-text');
    const { dx1080, dy1080 } = computeDropOffset1080(e.clientX, e.clientY);

    if (iconId) {
      addNewMediaSlot({ kind: 'icon', iconId }, { ox: dx1080, oy: dy1080 });
      onNotify('ok', 'Đã thêm lớp Icon mới vào Canvas.');
      return;
    }

    if (pngAssetId) {
      const asset = imageAssets.find((a) => a.id === pngAssetId);
      if (!asset) return;
      try {
        const dataUrl = await blobToDataUrl(asset.blob);
        const nat = await readImageNaturalSize(dataUrl);
        const initDims = computeInitialImageDimensions(nat.width, nat.height);
        addNewMediaSlot(
          {
            kind: 'png',
            width: initDims.width,
            height: initDims.height,
            size: Math.max(initDims.width, initDims.height),
            pngBrandAssetId: asset.id,
            pngDataUrl: dataUrl,
            pngName: asset.name,
          },
          { ox: dx1080, oy: dy1080 }
        );
        onNotify('ok', `Đã thêm lớp ảnh "${asset.name}" vào Canvas.`);
      } catch {
        onNotify('err', 'Không thể đọc tệp ảnh.');
      }
      return;
    }

    if (barDrop) {
      handleCreateNewBar({ ox: dx1080, oy: dy1080 });
      return;
    }

    if (textDrop) {
      pushUndoSnapshot();
      const newLine: LowerThirdLine = {
        id: generateId('ltline'),
        text: 'Dòng chữ mới',
        fontFamily: 'Be Vietnam Pro',
        fontSize: 28,
        fontWeight: '600',
        color: '#F5F5F7',
        offsetX: dx1080,
        offsetY: dy1080,
        independent: true,
        customMaxWidth: 520,
      };
      setLowerThird((prev) => {
        const baked = bakeCurrentConfig(prev);
        const baseOrder = baked.itemLayerOrder?.length
          ? [...baked.itemLayerOrder]
          : getAllActiveLayerKeys(baked);
        return {
          ...baked,
          lines: [...baked.lines, newLine],
          itemLayerOrder: [...baseOrder, newLine.id],
        };
      });
      setSelectedObj({ kind: 'line', lineId: newLine.id });
      setRightTab('design');
    }
  };

  // Mutators with Undo recording
  const updateLine = useCallback(
    (lineId: string, patch: Partial<LowerThirdLine>, recordUndo = true) => {
      if (recordUndo) pushUndoSnapshot();
      setLowerThird((prev) => ({
        ...prev,
        lines: prev.lines.map((l) => (l.id === lineId ? { ...l, ...patch } : l)),
      }));
    },
    [pushUndoSnapshot]
  );

  const addLine = useCallback(() => {
    pushUndoSnapshot();
    const newId = generateId('ltline');
    setLowerThird((prev) => {
      const baked = bakeCurrentConfig(prev);
      const idx = baked.lines.length + 1;
      const newLine: LowerThirdLine = {
        id: newId,
        text: idx === 2 ? 'Chức vụ / Thông tin phụ' : `Dòng thông tin #${idx}`,
        fontFamily: 'Be Vietnam Pro',
        fontSize: 26,
        fontWeight: '600',
        color: idx === 1 ? '#F5F5F7' : '#D4A359',
        offsetX: 0,
        offsetY: baked.lines.length > 0 ? ((baked.lines.length % 4) * 38) : 0,
        independent: true,
        customMaxWidth: 520,
      };
      const baseOrder = baked.itemLayerOrder?.length
        ? [...baked.itemLayerOrder]
        : getAllActiveLayerKeys(baked);
      return {
        ...baked,
        lines: [...baked.lines, newLine],
        itemLayerOrder: [...baseOrder, newId],
      };
    });
    setShowCanvasHandles(false);
    setSelectedObj({ kind: 'line', lineId: newId });
    setRightTab('design');
  }, [pushUndoSnapshot, bakeCurrentConfig]);

  const duplicateLineById = useCallback(
    (lineId: string) => {
      const target = lowerThird.lines.find((l) => l.id === lineId);
      if (!target) return;
      pushUndoSnapshot();
      const copyId = generateId('ltline');
      setLowerThird((prev) => {
        const baked = bakeCurrentConfig(prev);
        const bakedTarget = baked.lines.find((l) => l.id === lineId) ?? target;
        const copy: LowerThirdLine = {
          ...bakedTarget,
          id: copyId,
          hidden: false,
          locked: false,
          linked: false,
          independent: true,
          offsetX: (bakedTarget.offsetX ?? 0) + 22,
          offsetY: (bakedTarget.offsetY ?? 0) + 22,
          strokes: cloneTextStrokes(bakedTarget.strokes),
          textShadow: cloneTextShadow(bakedTarget.textShadow),
          titleAnimation: bakedTarget.titleAnimation
            ? { ...bakedTarget.titleAnimation }
            : undefined,
        };
        const baseOrder = baked.itemLayerOrder?.length
          ? [...baked.itemLayerOrder]
          : getAllActiveLayerKeys(baked);
        return {
          ...baked,
          lines: [...baked.lines, copy],
          itemLayerOrder: [...baseOrder, copyId],
        };
      });
      setSelectedObj({ kind: 'line', lineId: copyId });
    },
    [lowerThird.lines, pushUndoSnapshot, bakeCurrentConfig]
  );

  const duplicateSelectedLine = useCallback(() => {
    if (selectedObj?.kind !== 'line') return;
    duplicateLineById(selectedObj.lineId);
  }, [selectedObj, duplicateLineById]);

  const handleSelectIconClick = (
    iconId: LowerThirdIconId,
    targetMediaId?: string
  ) => {
    if (targetMediaId) {
      updateMediaById(targetMediaId, { kind: 'icon', hidden: false, iconId });
      setQuickAddTray('none');
      return;
    }
    addNewMediaSlot({ kind: 'icon', iconId });
  };

  const handleSelectPngAsset = async (
    asset: BrandAssetItem,
    targetMediaId?: string
  ) => {
    try {
      const dataUrl = await blobToDataUrl(asset.blob);
      const nat = await readImageNaturalSize(dataUrl);
      const initDims = computeInitialImageDimensions(nat.width, nat.height);
      const patch: Partial<LowerThirdMediaSlot> = {
        kind: 'png',
        hidden: false,
        width: initDims.width,
        height: initDims.height,
        size: Math.max(initDims.width, initDims.height),
        pngBrandAssetId: asset.id,
        pngDataUrl: dataUrl,
        pngName: asset.name,
      };
      if (targetMediaId) {
        updateMediaById(targetMediaId, patch);
        onNotify('ok', `Đã cập nhật ảnh "${asset.name}".`);
        return;
      }
      addNewMediaSlot(patch);
      onNotify('ok', `Đã thêm lớp ảnh "${asset.name}" vào thiết kế.`);
    } catch {
      onNotify('err', 'Không thể đọc tệp ảnh từ Kho Assets.');
    }
  };

  const handleUploadPngFile = async (
    e: React.ChangeEvent<HTMLInputElement>,
    targetMediaId?: string
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressPngFileIfNeeded(file);
      const nat = await readImageNaturalSize(dataUrl);
      const initDims = computeInitialImageDimensions(nat.width, nat.height);
      const now = Date.now();
      const asset: BrandAssetItem = {
        id: generateId('ba_ltpng'),
        name: file.name,
        category: 'brand_icon',
        folderId: 'folder_graphic',
        mediaType: 'image',
        mimeType: file.type || 'image/png',
        size: file.size,
        width: nat.width,
        height: nat.height,
        blob: file,
        objectUrl: URL.createObjectURL(file),
        tags: ['lowerthird', 'image'],
        createdAt: now,
        updatedAt: now,
      };
      await onSaveBrandAsset(asset);
      const patch: Partial<LowerThirdMediaSlot> = {
        kind: 'png',
        hidden: false,
        width: initDims.width,
        height: initDims.height,
        size: Math.max(initDims.width, initDims.height),
        pngBrandAssetId: asset.id,
        pngDataUrl: dataUrl,
        pngName: file.name,
      };
      if (targetMediaId) {
        updateMediaById(targetMediaId, patch);
        onNotify('ok', `Đã cập nhật ảnh "${file.name}".`);
        return;
      }
      addNewMediaSlot(patch);
      onNotify('ok', `Đã thêm lớp ảnh "${file.name}" vào thiết kế & Kho Assets.`);
    } catch {
      onNotify('err', 'Không thể tải tệp ảnh. Vui lòng thử ảnh PNG/JPG/WebP/SVG hợp lệ.');
    }
  };

  const handleResetSelectedOffset = useCallback(() => {
    if (!selectedObj) return;
    pushUndoSnapshot();
    if (selectedObj.kind === 'line') {
      updateLine(
        selectedObj.lineId,
        { offsetX: 0, offsetY: 0, rotation: 0 },
        false
      );
    } else if (selectedObj.kind === 'media') {
      updateMediaById(
        selectedObj.mediaId,
        { offsetX: 0, offsetY: 0, rotation: 0 },
        false
      );
    } else if (selectedObj.kind === 'bar') {
      updateBarById(
        selectedObj.barId,
        { offsetX: 0, offsetY: 0, rotation: 0 },
        false
      );
    } else if (selectedObj.kind === 'card') {
      updateCardById(
        selectedObj.cardId,
        { offsetX: 0, offsetY: 0, rotation: 0 },
        false
      );
    }
  }, [selectedObj, pushUndoSnapshot, updateLine, updateMediaById, updateBarById, updateCardById]);

  // Unified Photoshop/Illustrator Layer Z-Order operations on resolvedItemOrder (back -> front)
  const moveItemLayer = useCallback(
    (key: string, action: 'forward' | 'backward' | 'front' | 'back') => {
      const idx = resolvedItemOrder.indexOf(key);
      if (idx === -1) return;
      const next = [...resolvedItemOrder];
      if (action === 'forward') {
        if (idx >= next.length - 1) return;
        [next[idx], next[idx + 1]] = [next[idx + 1], next[idx]];
      } else if (action === 'backward') {
        if (idx <= 0) return;
        [next[idx], next[idx - 1]] = [next[idx - 1], next[idx]];
      } else if (action === 'front') {
        if (idx >= next.length - 1) return;
        next.splice(idx, 1);
        next.push(key);
      } else {
        if (idx <= 0) return;
        next.splice(idx, 1);
        next.unshift(key);
      }
      pushUndoSnapshot();
      setLowerThird((prev) => ({ ...prev, itemLayerOrder: next }));
    },
    [resolvedItemOrder, pushUndoSnapshot]
  );

  const reorderItemLayerByDrop = useCallback(
    (sourceKey: string, targetKey: string) => {
      if (!sourceKey || !targetKey || sourceKey === targetKey) return;
      // Visual list is front-to-back (reverse of resolvedItemOrder)
      const visual = [...resolvedItemOrder].reverse();
      const fromIdx = visual.indexOf(sourceKey);
      const toIdx = visual.indexOf(targetKey);
      if (fromIdx === -1 || toIdx === -1) return;
      const [moved] = visual.splice(fromIdx, 1);
      visual.splice(toIdx, 0, moved);
      pushUndoSnapshot();
      setLowerThird((prev) => ({ ...prev, itemLayerOrder: visual.reverse() }));
    },
    [resolvedItemOrder, pushUndoSnapshot]
  );

  const swapLineFlowOrder = useCallback(
    (lineId: string, dir: 'up' | 'down') => {
      const idx = lowerThird.lines.findIndex((l) => l.id === lineId);
      if (idx === -1) return;
      const targetIdx = dir === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= lowerThird.lines.length) return;
      pushUndoSnapshot();
      const copy = [...lowerThird.lines];
      [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
      setLowerThird((prev) => ({ ...prev, lines: copy }));
    },
    [lowerThird.lines, pushUndoSnapshot]
  );

  const toggleLayerVisibility = useCallback(
    (key: string) => {
      pushUndoSnapshot();
      setLowerThird((prev) => {
        if (key === 'card') return { ...prev, cardHidden: !prev.cardHidden };
        if ((prev.extraCards ?? []).some((c) => c.id === key)) {
          return {
            ...prev,
            extraCards: (prev.extraCards ?? []).map((c) =>
              c.id === key ? { ...c, hidden: !c.hidden } : c
            ),
          };
        }
        if (key === 'media') {
          return { ...prev, media: { ...prev.media, hidden: !prev.media.hidden } };
        }
        if ((prev.extraMedia ?? []).some((m) => m.id === key)) {
          return {
            ...prev,
            extraMedia: (prev.extraMedia ?? []).map((m) =>
              m.id === key ? { ...m, hidden: !m.hidden } : m
            ),
          };
        }
        if (key === 'bar') {
          return { ...prev, accentBar: { ...prev.accentBar, hidden: !prev.accentBar.hidden } };
        }
        if ((prev.extraBars ?? []).some((b) => b.id === key)) {
          return {
            ...prev,
            extraBars: (prev.extraBars ?? []).map((b) =>
              b.id === key ? { ...b, hidden: !b.hidden } : b
            ),
          };
        }
        return {
          ...prev,
          lines: prev.lines.map((l) => (l.id === key ? { ...l, hidden: !l.hidden } : l)),
        };
      });
    },
    [pushUndoSnapshot]
  );

  const toggleLayerLock = useCallback(
    (key: string) => {
      pushUndoSnapshot();
      setLowerThird((prev) => {
        if (key === 'card') return { ...prev, cardLocked: !prev.cardLocked };
        if ((prev.extraCards ?? []).some((c) => c.id === key)) {
          return {
            ...prev,
            extraCards: (prev.extraCards ?? []).map((c) =>
              c.id === key ? { ...c, locked: !c.locked } : c
            ),
          };
        }
        if (key === 'media') {
          return { ...prev, media: { ...prev.media, locked: !prev.media.locked } };
        }
        if ((prev.extraMedia ?? []).some((m) => m.id === key)) {
          return {
            ...prev,
            extraMedia: (prev.extraMedia ?? []).map((m) =>
              m.id === key ? { ...m, locked: !m.locked } : m
            ),
          };
        }
        if (key === 'bar') {
          return { ...prev, accentBar: { ...prev.accentBar, locked: !prev.accentBar.locked } };
        }
        if ((prev.extraBars ?? []).some((b) => b.id === key)) {
          return {
            ...prev,
            extraBars: (prev.extraBars ?? []).map((b) =>
              b.id === key ? { ...b, locked: !b.locked } : b
            ),
          };
        }
        return {
          ...prev,
          lines: prev.lines.map((l) => (l.id === key ? { ...l, locked: !l.locked } : l)),
        };
      });
    },
    [pushUndoSnapshot]
  );

  const deleteLayerByKey = useCallback(
    (key: string) => {
      if (lowerThird.lines.some((l) => l.id === key) && lowerThird.lines.length <= 1) {
        onNotify('err', 'Cần giữ lại tối thiểu 1 dòng chữ trong thiết kế.');
        return;
      }

      pushUndoSnapshot();
      const nextBaked = bakeCurrentConfig(lowerThird);
      if (key === 'card') {
        nextBaked.cardRemoved = true;
        nextBaked.cardHidden = true;
        nextBaked.cardLinked = false;
      } else if ((nextBaked.extraCards ?? []).some((c) => c.id === key)) {
        nextBaked.extraCards = (nextBaked.extraCards ?? []).filter((c) => c.id !== key);
      } else if (key === 'media') {
        nextBaked.media = {
          ...nextBaked.media,
          kind: 'none',
          hidden: false,
          locked: false,
          linked: false,
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
        };
      } else if ((nextBaked.extraMedia ?? []).some((m) => m.id === key)) {
        nextBaked.extraMedia = (nextBaked.extraMedia ?? []).filter((m) => m.id !== key);
      } else if (key === 'bar') {
        nextBaked.accentBar = {
          ...nextBaked.accentBar,
          enabled: false,
          hidden: false,
          locked: false,
          linked: false,
          offsetX: 0,
          offsetY: 0,
          rotation: 0,
        };
      } else if ((nextBaked.extraBars ?? []).some((b) => b.id === key)) {
        nextBaked.extraBars = (nextBaked.extraBars ?? []).filter((b) => b.id !== key);
      } else {
        nextBaked.lines = nextBaked.lines.filter((l) => l.id !== key);
      }
      if (nextBaked.itemLayerOrder) {
        nextBaked.itemLayerOrder = nextBaked.itemLayerOrder.filter((k) => k !== key);
      }
      setLowerThird(nextBaked);

      if (selectionToLayerKey(selectedObj) === key) {
        const remainingKeys = getAllActiveLayerKeys(nextBaked);
        const fallback = remainingKeys[remainingKeys.length - 1];
        setSelectedObj(fallback ? layerKeyToSelection(fallback, nextBaked) : null);
      }
    },
    [lowerThird, selectedObj, pushUndoSnapshot, bakeCurrentConfig, onNotify]
  );

  const handleDeleteSelected = useCallback(() => {
    const key = selectionToLayerKey(selectedObj);
    if (!key) return;
    deleteLayerByKey(key);
  }, [selectedObj, deleteLayerByKey]);

  // Illustrator-style 6-way Object Alignment (Left / Center-H / Right / Top / Middle-V / Bottom)
  const alignSelectedObject = useCallback(
    (action: ObjectAlignAction) => {
      const targetObj: SelectedCanvasObject =
        selectedObj ??
        (inspectorLine ? { kind: 'line', lineId: inspectorLine.id } : { kind: 'card', cardId: 'card' });

      if (isObjLocked(targetObj)) {
        onNotify('err', 'Lớp này đang bị khóa. Mở khóa trong bảng Layer để căn chỉnh.');
        return;
      }

      const primaryKey = selectionToLayerKey(targetObj);
      if (!primaryKey || !layoutMetrics) return;

      const hitRect = layoutMetrics.hitRects.find((r) => {
        if (targetObj.kind === 'line') return r.kind === 'line' && r.lineId === targetObj.lineId;
        if (targetObj.kind === 'card') return r.kind === 'card' && (r.cardId ?? 'card') === targetObj.cardId;
        if (targetObj.kind === 'bar') return r.kind === 'bar' && (r.barId ?? 'bar') === targetObj.barId;
        return r.kind === 'media' && (r.mediaId ?? 'media') === targetObj.mediaId;
      });
      if (!hitRect) return;

      pushUndoSnapshot();
      const baked = bakeCurrentConfig(lowerThird);
      const targetKeys = getTransformTargetKeys(baked, primaryKey);

      let refLeft = 36 * displayZoom;
      let refRight = logicalW - 36 * displayZoom;
      let refCenterX = logicalW / 2;
      let refTop = 36 * displayZoom;
      let refBottom = logicalH - 36 * displayZoom;
      let refCenterY = logicalH / 2;

      if (targetObj.kind !== 'card') {
        const cardHit = layoutMetrics.hitRects.find(
          (r) => r.kind === 'card' && (!r.cardId || r.cardId === 'card')
        );
        if (cardHit) {
          const sf = (logicalH / 1080) * displayZoom;
          const padXScaled = targetObj.kind === 'bar' ? 0 : (lowerThird.paddingX ?? 24) * sf;
          const padYScaled = targetObj.kind === 'bar' ? 0 : (lowerThird.paddingY ?? 16) * sf;
          refLeft = cardHit.x + padXScaled;
          refRight = cardHit.x + cardHit.w - padXScaled;
          refCenterX = cardHit.x + cardHit.w / 2;
          refTop = cardHit.y + padYScaled;
          refBottom = cardHit.y + cardHit.h - padYScaled;
          refCenterY = cardHit.y + cardHit.h / 2;
        }
      }

      let dxZoomed = 0;
      let dyZoomed = 0;
      if (action === 'left') dxZoomed = refLeft - hitRect.x;
      else if (action === 'center_h') dxZoomed = refCenterX - (hitRect.x + hitRect.w / 2);
      else if (action === 'right') dxZoomed = refRight - (hitRect.x + hitRect.w);
      else if (action === 'top') dyZoomed = refTop - hitRect.y;
      else if (action === 'middle_v') dyZoomed = refCenterY - (hitRect.y + hitRect.h / 2);
      else if (action === 'bottom') dyZoomed = refBottom - (hitRect.y + hitRect.h);

      const dx1080 = Math.round((dxZoomed / displayZoom) * scaleTo1080);
      const dy1080 = Math.round((dyZoomed / displayZoom) * scaleTo1080);
      setLowerThird(patchOffsetForKeys(baked, targetKeys, dx1080, dy1080));
    },
    [
      selectedObj,
      inspectorLine,
      isObjLocked,
      onNotify,
      pushUndoSnapshot,
      bakeCurrentConfig,
      lowerThird,
      layoutMetrics,
      logicalW,
      logicalH,
      displayZoom,
      scaleTo1080,
    ]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput || inlineEditLineId || templatesModalOpen) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedObj) {
        e.preventDefault();
        handleDeleteSelected();
      } else if (
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        selectedObj
      ) {
        if (isObjLocked(selectedObj)) return;
        const primaryKey = selectionToLayerKey(selectedObj);
        if (!primaryKey) return;
        e.preventDefault();
        const step = e.shiftKey ? 16 : 4;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        pushUndoSnapshot();
        setLowerThird((prev) => {
          const baked = bakeCurrentConfig(prev);
          const targetKeys = getTransformTargetKeys(baked, primaryKey);
          return patchOffsetForKeys(baked, targetKeys, dx, dy);
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    inlineEditLineId,
    templatesModalOpen,
    selectedObj,
    isObjLocked,
    handleUndo,
    handleRedo,
    handleDeleteSelected,
    pushUndoSnapshot,
    bakeCurrentConfig,
  ]);

  const handleApplyBuiltInPreset = (presetId: string) => {
    const found = LOWER_THIRD_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    pushUndoSnapshot();
    const cloned = cloneLowerThirdConfig(found.config);
    setLowerThird(cloned);
    setTextAlign(found.textAlign);
    setPosX(found.x);
    setPosY(found.y);
    setArtboardPan({ x: 0, y: 0 });
    setCardRotation(0);
    setMaxWidthPercent(found.maxWidthPercent);
    setTitleAnimation(undefined);
    setIsPreviewPlayingAnim(false);
    setSelectedObj(
      cloned.lines[0]
        ? { kind: 'line', lineId: cloned.lines[0].id }
        : { kind: 'card', cardId: 'card' }
    );
    setEditingTemplateId(null);
    setExportName(found.name);
    setQuickAddTray('none');
  };

  const handleResetToDefault = () => {
    handleApplyBuiltInPreset(LOWER_THIRD_PRESETS[0].id);
    onNotify('ok', 'Đã khôi phục bố cục Title mặc định.');
  };

  const handleLoadSavedTitleTemplate = (tpl: TitleDesignTemplate) => {
    pushUndoSnapshot();
    const tc = tpl.textConfig;
    const lt = buildLowerThirdFromTextConfig(tc);
    setLowerThird(lt);
    setTextAlign(tc.textAlign ?? 'left');
    setPosX(tc.x ?? 35);
    setPosY(tc.y ?? 82);
    setArtboardPan({ x: 0, y: 0 });
    setCardRotation(tc.rotation ?? 0);
    setMaxWidthPercent(tc.maxWidthPercent ?? 74);
    setDurationSec(tpl.duration ?? 4.5);
    setTitleAnimation(tc.titleAnimation ? { ...tc.titleAnimation } : undefined);
    setIsPreviewPlayingAnim(false);
    setSelectedObj(
      lt.lines[0]
        ? { kind: 'line', lineId: lt.lines[0].id }
        : { kind: 'card', cardId: 'card' }
    );
    setEditingTemplateId(tpl.id);
    setExportName(tpl.name);
    setExportCategory(tpl.category);
    setExportTier(tpl.tier);
    setExportEnabled(tpl.enabled);
    setTemplatesModalOpen(false);
    onNotify('ok', `Đã nạp mẫu Title "${tpl.name}" vào Canvas.`);
  };

  const buildCurrentTextConfig = (): TemplateTextConfig =>
    buildTextConfigFromLowerThird(lowerThird, {
      textAlign,
      x: posX,
      y: posY,
      maxWidthPercent,
      opacity: 1,
      rotation: cardRotation,
      titleAnimation,
    });

  const handleExportTitleTemplate = async (overwriteEditing = false) => {
    const cleanName =
      exportName.trim() || lowerThird.lines[0]?.text.slice(0, 32) || 'Title Mẫu';
    setBusyExport(true);
    try {
      const existing =
        overwriteEditing && editingTemplateId
          ? titleTemplates.find((t) => t.id === editingTemplateId)
          : undefined;
      const now = Date.now();
      const tpl: TitleDesignTemplate = {
        id: existing ? existing.id : generateId('ttpl'),
        name: cleanName,
        category: exportCategory,
        description: `${lowerThird.lines.length} dòng · ${
          lowerThird.media.kind === 'png'
            ? 'Có ảnh PNG'
            : lowerThird.media.kind === 'icon'
            ? 'Có Icon'
            : lowerThird.accentBar.enabled
            ? 'Thanh màu'
            : 'Chữ nhiều dòng'
        }`,
        tier: exportTier,
        enabled: exportEnabled,
        duration: Math.max(1, Number(durationSec) || 4.5),
        textConfig: buildCurrentTextConfig(),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await onSaveTitleTemplate(tpl);
      setEditingTemplateId(tpl.id);
      setExportName(tpl.name);
      onNotify(
        'ok',
        `Đã xuất thành mẫu Title "${tpl.name}" (${tpl.tier === 'pro' ? 'Pro' : 'Free'}) vào kho Mẫu Title.`
      );
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Không thể lưu Title Template.');
    } finally {
      setBusyExport(false);
    }
  };

  const handleDownloadTitleTemplateJson = (tpl?: TitleDesignTemplate) => {
    const now = Date.now();
    const cleanName =
      tpl?.name ||
      exportName.trim() ||
      lowerThird.lines[0]?.text.slice(0, 32) ||
      'Title Mẫu';
    const payload: TitleDesignTemplate = tpl ?? {
      id: generateId('ttpl'),
      name: cleanName,
      category: exportCategory,
      description: `${lowerThird.lines.length} dòng`,
      tier: exportTier,
      enabled: exportEnabled,
      duration: Math.max(1, Number(durationSec) || 4.5),
      textConfig: buildCurrentTextConfig(),
      createdAt: now,
      updatedAt: now,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${cleanName
      .toLowerCase()
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-|-$/g, '') || 'text-template'}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onNotify('ok', `Đã xuất file mẫu text "${a.download}".`);
  };

  const handleImportTitleTemplateJson = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw) as Partial<TitleDesignTemplate>;
      if (!parsed || !parsed.textConfig || typeof parsed.textConfig.text !== 'string') {
        throw new Error('File JSON không đúng định dạng mẫu Text/Title.');
      }
      const now = Date.now();
      const imported: TitleDesignTemplate = {
        id: generateId('ttpl'),
        name: (parsed.name || file.name.replace(/\.json$/i, '')).trim() || 'Mẫu Text Nhập',
        category: parsed.category ?? 'lower_third',
        description: parsed.description,
        tier: parsed.tier === 'pro' ? 'pro' : 'free',
        enabled: parsed.enabled ?? true,
        duration: Math.max(0.5, Number(parsed.duration) || 4.5),
        textConfig: parsed.textConfig,
        createdAt: now,
        updatedAt: now,
      };
      await onSaveTitleTemplate(imported);
      handleLoadSavedTitleTemplate(imported);
      onNotify('ok', `Đã nhập và nạp mẫu text "${imported.name}".`);
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Không thể đọc file mẫu Text JSON.'
      );
    }
  };

  const filteredTemplates = useMemo(() => {
    if (templateFilter === 'all') return titleTemplates;
    return titleTemplates.filter((t) => t.tier === templateFilter);
  }, [titleTemplates, templateFilter]);

  const selectedLabel = useMemo(() => {
    if (!selectedObj) {
      return inspectorLine
        ? `Dòng chữ ${lowerThird.lines.findIndex((l) => l.id === inspectorLine.id) + 1}`
        : 'Title Design';
    }
    if (selectedObj.kind === 'line') {
      const idx = lowerThird.lines.findIndex((l) => l.id === selectedObj.lineId);
      return `Dòng chữ ${idx >= 0 ? idx + 1 : ''}`;
    }
    if (selectedObj.kind === 'media') {
      if (activeMedia?.name) return activeMedia.name;
      return activeMedia?.kind === 'png' ? 'Image' : 'Biểu tượng';
    }
    if (selectedObj.kind === 'bar') {
      return activeBar?.name || 'Thanh màu';
    }
    return activeCard?.name || 'Thẻ nền';
  }, [selectedObj, inspectorLine, lowerThird.lines, activeMedia, activeBar, activeCard]);

  const selectedRotationDeg = useMemo(() => {
    if (selectedObj?.kind === 'card') return activeCard?.rotation ?? 0;
    if (selectedObj?.kind === 'media') return activeMedia?.rotation ?? 0;
    if (selectedObj?.kind === 'bar') return activeBar?.rotation ?? 0;
    return inspectorLine?.rotation ?? 0;
  }, [selectedObj, activeCard?.rotation, activeMedia?.rotation, activeBar?.rotation, inspectorLine?.rotation]);

  const setSelectedRotationDeg = (deg: number, recordUndo = true) => {
    const val = clamp(Math.round(deg), -180, 180);
    if (selectedObj?.kind === 'card') {
      updateCardById(selectedObj.cardId, { rotation: val }, recordUndo, true);
    } else if (selectedObj?.kind === 'media') {
      updateMediaById(selectedObj.mediaId, { rotation: val }, recordUndo);
    } else if (selectedObj?.kind === 'bar') {
      updateBarById(selectedObj.barId, { rotation: val }, recordUndo);
    } else if (inspectorLine) {
      updateLine(inspectorLine.id, { rotation: val }, recordUndo);
    }
  };

  const hasSubObjectOffset = useMemo(() => {
    if (selectedObj?.kind === 'card') {
      return Boolean(activeCard?.offsetX || activeCard?.offsetY || activeCard?.rotation);
    }
    if (selectedObj?.kind === 'media') {
      return Boolean(activeMedia?.offsetX || activeMedia?.offsetY || activeMedia?.rotation);
    }
    if (selectedObj?.kind === 'bar') {
      return Boolean(activeBar?.offsetX || activeBar?.offsetY || activeBar?.rotation);
    }
    if (inspectorLine) {
      return Boolean(inspectorLine.offsetX || inspectorLine.offsetY || inspectorLine.rotation);
    }
    return false;
  }, [selectedObj, activeCard, activeMedia, activeBar, inspectorLine]);

  // Ordered DOM overlays matching renderLowerThirdToCanvas z-order (respecting itemLayerOrder)
  const orderedOverlayRects = useMemo(() => {
    if (!layoutMetrics) return [];
    const items: Array<{
      key: string;
      obj: SelectedCanvasObject;
      rect: LowerThirdHitRect;
      zIndex: number;
    }> = [];

    let zCursor = 12;
    for (const itemKey of resolvedItemOrder) {
      const cardHit = layoutMetrics.hitRects.find(
        (r) => r.kind === 'card' && (r.cardId ?? 'card') === itemKey
      );
      if (cardHit) {
        items.push({
          key: itemKey,
          obj: { kind: 'card', cardId: itemKey },
          rect: cardHit,
          zIndex: zCursor++,
        });
        continue;
      }

      const barHit = layoutMetrics.hitRects.find(
        (r) => r.kind === 'bar' && (r.barId ?? 'bar') === itemKey
      );
      if (barHit) {
        items.push({
          key: itemKey,
          obj: { kind: 'bar', barId: itemKey },
          rect: barHit,
          zIndex: zCursor++,
        });
        continue;
      }

      const mediaHit = layoutMetrics.hitRects.find(
        (r) => r.kind === 'media' && (r.mediaId ?? 'media') === itemKey
      );
      if (mediaHit) {
        items.push({
          key: itemKey,
          obj: { kind: 'media', mediaId: itemKey },
          rect: mediaHit,
          zIndex: zCursor++,
        });
        continue;
      }

      const lr = layoutMetrics.hitRects.find(
        (r) => r.kind === 'line' && r.lineId === itemKey
      );
      if (lr) {
        items.push({
          key: `line_${itemKey}`,
          obj: { kind: 'line', lineId: itemKey },
          rect: lr,
          zIndex: zCursor++,
        });
      }
    }
    return items;
  }, [layoutMetrics, resolvedItemOrder]);

  // Compute DOM box style for a hitRect aligned 1:1 with canvas artwork
  const getOverlayBoxStyle = useCallback(
    (r: LowerThirdHitRect): React.CSSProperties => {
      const vc = getVisualCenterOfRect(r);
      const totalRot = r.rotation ?? cardRotation;
      return {
        position: 'absolute',
        left: `${(vc.x / logicalW) * 100}%`,
        top: `${(vc.y / logicalH) * 100}%`,
        width: `${(r.w / logicalW) * 100}%`,
        height: `${(r.h / logicalH) * 100}%`,
        transform: `translate(-50%, -50%) rotate(${totalRot}deg)`,
      };
    },
    [getVisualCenterOfRect, cardRotation, logicalW, logicalH]
  );

  const selectedLayerKey = selectionToLayerKey(selectedObj);
  const selectedLayerOrderIdx = selectedLayerKey
    ? resolvedItemOrder.indexOf(selectedLayerKey)
    : -1;
  const canMoveForward =
    selectedLayerOrderIdx >= 0 && selectedLayerOrderIdx < resolvedItemOrder.length - 1;
  const canMoveBackward = selectedLayerOrderIdx > 0;

  // Which mode is the right-side inspector rendering?
  const inspectorMode: 'line' | 'media' | 'bar' | 'card' =
    selectedObj?.kind === 'media'
      ? 'media'
      : selectedObj?.kind === 'bar'
      ? 'bar'
      : selectedObj?.kind === 'card'
      ? 'card'
      : 'line';

  const activeLineAlign: TextAlignment = inspectorLine?.textAlign || textAlign;

  // Close contextual popover when switching active layer or clicking outside / pressing Escape
  const selectedObjIdentity = selectedLayerKey || 'none';
  useEffect(() => {
    setCtxPopover(null);
  }, [selectedObjIdentity]);

  useEffect(() => {
    if (!ctxPopover && iconPopoverLeft === null) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      const inTier1 = Boolean(ctxToolbarRef.current && ctxToolbarRef.current.contains(target));
      const inTier2 = Boolean(tier2ToolbarRef.current && tier2ToolbarRef.current.contains(target));
      if (!inTier1 && !inTier2) {
        setCtxPopover(null);
        setIconPopoverLeft(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxPopover(null);
        setIconPopoverLeft(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [ctxPopover, iconPopoverLeft]);

  const toggleCtxPopover = useCallback(
    (id: ContextualPopoverId, e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setIconPopoverLeft(null);
      if (ctxPopover?.id === id) {
        setCtxPopover(null);
        return;
      }
      const barRect = ctxToolbarRef.current?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const rawLeft = barRect ? btnRect.left - barRect.left : 12;
      const popWidth = id === 'line_anim' ? 336 : 248;
      const maxLeft = barRect ? Math.max(8, barRect.width - popWidth) : 320;
      setCtxPopover({
        id,
        left: Math.round(clamp(rawLeft, 8, maxLeft)),
      });
    },
    [ctxPopover]
  );

  const toggleThemedIconPopover = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setCtxPopover(null);
      if (iconPopoverLeft !== null) {
        setIconPopoverLeft(null);
        return;
      }
      const barRect = tier2ToolbarRef.current?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const rawLeft = barRect ? btnRect.left - barRect.left : 12;
      const maxLeft = barRect ? Math.max(8, barRect.width - 332) : 280;
      setIconPopoverLeft(Math.round(clamp(rawLeft, 8, maxLeft)));
    },
    [iconPopoverLeft]
  );

  const filteredBrandIcons = useMemo(() => {
    if (iconCategory === 'all') return LOWER_THIRD_ICON_OPTIONS;
    return LOWER_THIRD_ICON_OPTIONS.filter((opt) => opt.category === iconCategory);
  }, [iconCategory]);

  // Derived active values for icon-only contextual toolbar buttons
  const primaryLineStroke = useMemo(() => {
    if (!inspectorLine?.strokes?.length) return null;
    return inspectorLine.strokes.find((s) => s.enabled) || inspectorLine.strokes[0];
  }, [inspectorLine]);

  const activeBgIndicator: { color: string | null; active: boolean } = useMemo(() => {
    if (inspectorMode === 'card' && activeCard) {
      return {
        color: activeCard.backgroundColor || '#0B0C0E',
        active: !activeCard.hidden && activeCard.backgroundOpacity > 0.01,
      };
    }
    if (inspectorMode === 'bar' && activeBar) {
      return {
        color: activeBar.color || '#D4A359',
        active: activeBar.enabled && !activeBar.hidden,
      };
    }
    if (inspectorMode === 'media' && activeMedia) {
      return {
        color: activeMedia.bgColor || '#D4A359',
        active: (activeMedia.bgOpacity ?? 0) > 0.01,
      };
    }
    return {
      color: inspectorLine?.lineBackgroundColor || '#D4A359',
      active: (inspectorLine?.lineBackgroundOpacity ?? 0) > 0.01,
    };
  }, [inspectorMode, activeCard, activeBar, activeMedia, inspectorLine]);

  const activeBorderIndicator: { color: string | null; active: boolean } = useMemo(() => {
    if (inspectorMode === 'card' && activeCard) {
      return {
        color: activeCard.borderColor || '#D4A359',
        active: (activeCard.borderWidth ?? 0) > 0 && Boolean(activeCard.borderColor),
      };
    }
    if (inspectorMode === 'bar' && activeBar) {
      return {
        color: activeBar.secondaryColor || activeBar.color || '#D4A359',
        active: Boolean(activeBar.secondaryColor),
      };
    }
    if (inspectorMode === 'media' && activeMedia) {
      return {
        color: activeMedia.borderColor || '#D4A359',
        active: (activeMedia.borderWidth ?? 0) > 0 && Boolean(activeMedia.borderColor),
      };
    }
    const enabledStroke = inspectorLine?.strokes?.find((s) => s.enabled && s.width > 0);
    return {
      color: enabledStroke?.color || '#000000',
      active: Boolean(enabledStroke),
    };
  }, [inspectorMode, activeCard, activeBar, activeMedia, inspectorLine?.strokes]);

  const activeOpacityPercent = useMemo(() => {
    if (inspectorMode === 'card' && activeCard) {
      return Math.round((activeCard.backgroundOpacity ?? 0.85) * 100);
    }
    if (inspectorMode === 'bar' && activeBar) return Math.round((activeBar.opacity ?? 1) * 100);
    if (inspectorMode === 'media' && activeMedia) return Math.round((activeMedia.opacity ?? 1) * 100);
    return Math.round((inspectorLine?.opacity ?? 1) * 100);
  }, [inspectorMode, activeCard, activeBar, activeMedia, inspectorLine?.opacity]);

  const activeRadiusValue = useMemo(() => {
    if (inspectorMode === 'card' && activeCard) return activeCard.borderRadius ?? 10;
    if (inspectorMode === 'bar' && activeBar) return activeBar.radius ?? 0;
    if (inspectorMode === 'media' && activeMedia) return activeMedia.rounded ?? 16;
    return inspectorLine?.lineRadius ?? 6;
  }, [inspectorMode, activeCard, activeBar, activeMedia, inspectorLine?.lineRadius]);

  const updateLineStrokeQuick = useCallback(
    (patch: { enabled?: boolean; color?: string; width?: number }, recordUndo = true) => {
      if (!inspectorLine) return;
      const existing = cloneTextStrokes(inspectorLine.strokes) ?? [];
      if (existing.length === 0) {
        existing.push({
          id: generateId('stk'),
          enabled: patch.enabled ?? true,
          color: patch.color || '#0B0C0E',
          width: patch.width ?? 3,
          opacity: 1,
        });
      } else {
        existing[0] = {
          ...existing[0],
          enabled: patch.enabled ?? existing[0].enabled,
          color: patch.color ?? existing[0].color,
          width: patch.width ?? existing[0].width,
        };
      }
      updateLine(inspectorLine.id, { strokes: existing }, recordUndo);
    },
    [inspectorLine, updateLine]
  );

  const applyQuickBgColor = useCallback(
    (hex: string | null) => {
      pushUndoSnapshot();
      if (inspectorMode === 'card' && activeCard) {
        if (hex === null) {
          updateCardById(activeCard.id, { backgroundOpacity: 0 }, false);
        } else {
          updateCardById(
            activeCard.id,
            {
              hidden: false,
              backgroundColor: hex,
              backgroundOpacity:
                activeCard.backgroundOpacity <= 0.02 ? 0.85 : activeCard.backgroundOpacity,
            },
            false
          );
        }
      } else if (inspectorMode === 'bar' && activeBar) {
        if (hex) {
          updateBarById(activeBar.id, { enabled: true, hidden: false, color: hex }, false);
        }
      } else if (inspectorMode === 'media' && activeMedia) {
        updateMediaById(
          activeMedia.id,
          hex === null
            ? { bgOpacity: 0 }
            : {
                bgColor: hex,
                bgOpacity:
                  (activeMedia.bgOpacity ?? 0) <= 0.02 ? 0.24 : activeMedia.bgOpacity,
              },
          false
        );
      } else if (inspectorLine) {
        updateLine(
          inspectorLine.id,
          hex === null
            ? { lineBackgroundOpacity: 0 }
            : {
                lineBackgroundColor: hex,
                lineBackgroundOpacity:
                  (inspectorLine.lineBackgroundOpacity ?? 0) <= 0.02
                    ? 0.92
                    : inspectorLine.lineBackgroundOpacity,
                linePaddingX: inspectorLine.linePaddingX ?? 12,
                linePaddingY: inspectorLine.linePaddingY ?? 4,
                lineRadius: inspectorLine.lineRadius ?? 6,
              },
          false
        );
      }
    },
    [
      inspectorMode,
      activeCard,
      activeBar,
      activeMedia,
      inspectorLine,
      pushUndoSnapshot,
      updateCardById,
      updateBarById,
      updateMediaById,
      updateLine,
    ]
  );

  const applyQuickBorderColor = useCallback(
    (hex: string | null) => {
      pushUndoSnapshot();
      if (inspectorMode === 'card' && activeCard) {
        updateCardById(
          activeCard.id,
          {
            hidden: false,
            borderColor: hex ?? activeCard.borderColor,
            borderWidth:
              hex === null ? 0 : (activeCard.borderWidth ?? 0) <= 0 ? 2 : activeCard.borderWidth,
          },
          false
        );
      } else if (inspectorMode === 'bar' && activeBar) {
        updateBarById(activeBar.id, { secondaryColor: hex ?? undefined }, false);
      } else if (inspectorMode === 'media' && activeMedia) {
        updateMediaById(
          activeMedia.id,
          {
            borderColor: hex ?? activeMedia.borderColor,
            borderWidth:
              hex === null
                ? 0
                : (activeMedia.borderWidth ?? 0) <= 0
                ? 2
                : activeMedia.borderWidth,
          },
          false
        );
      } else if (inspectorLine) {
        updateLineStrokeQuick(
          hex === null
            ? { enabled: false }
            : {
                enabled: true,
                color: hex,
                width:
                  (primaryLineStroke?.width ?? 0) <= 0 ? 3 : primaryLineStroke?.width,
              },
          false
        );
      }
    },
    [
      inspectorMode,
      activeCard,
      activeBar,
      activeMedia,
      inspectorLine,
      primaryLineStroke,
      pushUndoSnapshot,
      updateCardById,
      updateBarById,
      updateMediaById,
      updateLineStrokeQuick,
    ]
  );

  const applyQuickBorderWidth = useCallback(
    (widthPx: number, recordUndo = false) => {
      const w = clamp(widthPx, 0, 24);
      if (inspectorMode === 'card' && activeCard) {
        updateCardById(
          activeCard.id,
          { borderColor: activeCard.borderColor || '#D4A359', borderWidth: w },
          recordUndo
        );
      } else if (inspectorMode === 'media' && activeMedia) {
        updateMediaById(
          activeMedia.id,
          { borderColor: activeMedia.borderColor || '#D4A359', borderWidth: w },
          recordUndo
        );
      } else if (inspectorMode === 'line' && inspectorLine) {
        updateLineStrokeQuick({ enabled: w > 0, width: w }, recordUndo);
      }
    },
    [
      inspectorMode,
      activeCard,
      activeMedia,
      inspectorLine,
      updateCardById,
      updateMediaById,
      updateLineStrokeQuick,
    ]
  );

  const applyQuickCornerRadius = useCallback(
    (val: number) => {
      if (inspectorMode === 'card' && activeCard) {
        updateCardById(activeCard.id, { borderRadius: clamp(val, 0, 36) }, false);
      } else if (inspectorMode === 'bar' && activeBar) {
        updateBarById(activeBar.id, { radius: clamp(val, 0, 20) }, false);
      } else if (inspectorMode === 'media' && activeMedia) {
        updateMediaById(activeMedia.id, { rounded: clamp(val, 0, 50) }, false);
      } else if (inspectorLine) {
        const nextRadius = clamp(val, 0, 32);
        updateLine(
          inspectorLine.id,
          {
            lineRadius: nextRadius,
            lineBackgroundColor: inspectorLine.lineBackgroundColor || '#D4A359',
            lineBackgroundOpacity:
              (inspectorLine.lineBackgroundOpacity ?? 0) <= 0.02
                ? 0.9
                : inspectorLine.lineBackgroundOpacity,
            linePaddingX: inspectorLine.linePaddingX ?? 12,
            linePaddingY: inspectorLine.linePaddingY ?? 4,
          },
          false
        );
      }
    },
    [
      inspectorMode,
      activeCard,
      activeBar,
      activeMedia,
      inspectorLine,
      updateCardById,
      updateBarById,
      updateMediaById,
      updateLine,
    ]
  );

  const applyQuickOpacity = useCallback(
    (pct: number) => {
      const alpha = clamp(pct / 100, 0, 1);
      if (inspectorMode === 'card' && activeCard) {
        updateCardById(activeCard.id, { backgroundOpacity: alpha }, false);
      } else if (inspectorMode === 'bar' && activeBar) {
        updateBarById(activeBar.id, { opacity: alpha }, false);
      } else if (inspectorMode === 'media' && activeMedia) {
        updateMediaById(activeMedia.id, { opacity: alpha }, false);
      } else if (inspectorLine) {
        updateLine(inspectorLine.id, { opacity: alpha }, false);
      }
    },
    [
      inspectorMode,
      activeCard,
      activeBar,
      activeMedia,
      inspectorLine,
      updateCardById,
      updateBarById,
      updateMediaById,
      updateLine,
    ]
  );

  const scaleSelectedObject = useCallback(
    (deltaSign: -1 | 1) => {
      const targetObj: SelectedCanvasObject | null =
        selectedObj ??
        (inspectorLine ? { kind: 'line', lineId: inspectorLine.id } : null);
      if (!targetObj || isObjLocked(targetObj)) return;
      const primaryKey = selectionToLayerKey(targetObj);
      if (!primaryKey) return;

      pushUndoSnapshot();
      const factor = deltaSign > 0 ? 1.08 : 0.92;
      setLowerThird((prev) => {
        const baked = bakeCurrentConfig(prev);
        const targetKeys = getTransformTargetKeys(baked, primaryKey);
        return applyUniformScaleToKeys(baked, targetKeys, primaryKey, factor);
      });
    },
    [selectedObj, inspectorLine, isObjLocked, pushUndoSnapshot, bakeCurrentConfig]
  );

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden select-none">
      <input
        ref={pngUploadInputRef}
        type="file"
        accept="image/png,image/webp,image/svg+xml,image/*"
        className="hidden"
        onChange={(e) => {
          const targetId = pngUploadTargetMediaIdRef.current ?? undefined;
          pngUploadTargetMediaIdRef.current = null;
          void handleUploadPngFile(e, targetId);
        }}
      />

      {/* TOP STUDIO ACTION BAR */}
      <div className="px-3 sm:px-4 py-2 border-b border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0 flex-wrap flex-1">
          {onCloseStudio && (
            <button
              type="button"
              onClick={onCloseStudio}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Về Timeline</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleNewBlankTemplate}
            title="Tạo mẫu Title mới hoàn toàn"
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FilePlus2 className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>New</span>
          </button>

          <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1 sm:flex-initial">
            <input
              type="text"
              value={exportName}
              onChange={(e) => setExportName(e.target.value)}
              placeholder="Đặt tên mẫu Title..."
              aria-label="Tên mẫu Title"
              className="min-h-[34px] w-full sm:w-48 md:w-52 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs font-medium text-[#F5F5F7]"
            />

            <div className="flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/12 shrink-0">
              {(
                [
                  { id: 'free', label: 'Free' },
                  { id: 'pro', label: 'Pro' },
                ] as const
              ).map((tierOpt) => (
                <button
                  key={tierOpt.id}
                  type="button"
                  onClick={() => setExportTier(tierOpt.id)}
                  className={`min-h-[26px] px-2 rounded-md text-[10.5px] font-bold cursor-pointer ${
                    exportTier === tierOpt.id
                      ? tierOpt.id === 'pro'
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-emerald-500/25 text-emerald-200'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  {tierOpt.label}
                </button>
              ))}
            </div>

            {editingTemplateId && (
              <button
                type="button"
                disabled={busyExport}
                onClick={() => void handleExportTitleTemplate(true)}
                title="Cập nhật mẫu Title đang mở"
                className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Cập nhật mẫu</span>
              </button>
            )}

            <button
              type="button"
              disabled={busyExport}
              onClick={() => void handleExportTitleTemplate(false)}
              title="Lưu và xuất thiết kế này thành mẫu Title trong kho mẫu"
              className="min-h-[34px] px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-xs font-bold text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{editingTemplateId ? 'Xuất mẫu mới' : 'Xuất mẫu Title'}</span>
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Hoàn tác (Ctrl+Z)"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-30 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Làm lại (Ctrl+Y)"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-30 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setTemplatesModalOpen(true)}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Crown className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Mẫu Title ({titleTemplates.length})</span>
          </button>

          {selectedTextComponent?.kind === 'text' && (
            <button
              type="button"
              onClick={() =>
                onApplyToSelectedTextComponent(
                  buildCurrentTextConfig(),
                  lowerThird.lines[0]?.text.slice(0, 32) || selectedTextComponent.name
                )
              }
              className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#F5F5F7] cursor-pointer whitespace-nowrap shrink-0"
            >
              Cập nhật Layer
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              onInsertTextComponentToTimeline(
                buildCurrentTextConfig(),
                durationSec,
                lowerThird.lines[0]?.text.slice(0, 32) || 'Lower-Third Title'
              )
            }
            className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Chèn Timeline ({Math.round(playheadTime * 10) / 10}s)</span>
          </button>
        </div>
      </div>

      {/* MAIN 2-SIDE SPLIT WORKSPACE: DESIGN CANVAS (LEFT) + LAYERS & FONT·SIZE·STROKE (RIGHT) */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* LEFT SIDE: KHUNG NHÌN THIẾT KẾ (CONTEXTUAL LAYER BAR + ALIGN/ARRANGE + CANVAS + QUICK-ADD) */}
        <section className="h-[44dvh] min-h-[260px] md:h-auto md:flex-1 min-w-0 min-h-0 flex flex-col bg-[#08090B] overflow-hidden relative">
          {/* TIER 1: CONTEXT-AWARE LAYER PROPERTIES BAR (ICON-ONLY QUICK CONTROLS) */}
          <div
            ref={ctxToolbarRef}
            className="relative z-30 border-b border-white/10 bg-[#12141A] shrink-0"
          >
            <div className="px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar min-h-[42px]">
              {/* Active Layer Context Label */}
              <div className="flex items-center gap-1.5 shrink-0 pr-1.5 border-r border-white/10">
                {inspectorMode === 'line' ? (
                  <Type className="w-3.5 h-3.5 text-[#D4A359]" />
                ) : inspectorMode === 'card' ? (
                  <Square className="w-3.5 h-3.5 text-emerald-300" />
                ) : inspectorMode === 'bar' ? (
                  <Minus className="w-3.5 h-3.5 text-[#D4A359]" />
                ) : (
                  <ImageIcon className="w-3.5 h-3.5 text-[#D4A359]" />
                )}
                <span className="text-[11px] font-semibold text-[#E8C587] whitespace-nowrap">
                  {selectedLabel}
                </span>
              </div>

              {/* TEXT LAYER CONTEXTUAL TOOLS: Font · Size · Color · Bold/Italic/Caps/Align · Bg · Border · Radius · Opacity */}
              {inspectorMode === 'line' && inspectorLine && (
                <>
                  <div className="w-[142px] shrink-0" title="Chọn Font chữ">
                    <VisualFontPicker
                      compact
                      value={inspectorLine.fontFamily}
                      sampleText={inspectorLine.text}
                      brandAssets={brandAssets}
                      accessConfig={accessConfig}
                      isAdmin
                      onChange={(fontFamily) => updateLine(inspectorLine.id, { fontFamily })}
                      onUploadFontAsset={onSaveBrandAsset}
                    />
                  </div>

                  {/* Font Size Stepper + Slider Popover */}
                  <div className="flex items-center rounded-lg bg-[#161920] border border-white/10 shrink-0">
                    <button
                      type="button"
                      title="Giảm cỡ chữ"
                      aria-label="Giảm cỡ chữ"
                      onClick={() =>
                        updateLine(inspectorLine.id, {
                          fontSize: clamp(inspectorLine.fontSize - 2, 14, 110),
                        })
                      }
                      className="w-7 h-7 rounded-l-lg hover:bg-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      title="Cỡ chữ"
                      aria-label="Cỡ chữ"
                      onClick={(e) => toggleCtxPopover('text_size', e)}
                      className={`h-7 px-1.5 flex items-center gap-1 text-[11px] font-mono-tabular cursor-pointer transition-colors ${
                        ctxPopover?.id === 'text_size'
                          ? 'bg-[#D4A359]/20 text-[#E8C587]'
                          : 'text-[#F5F5F7] hover:bg-white/10'
                      }`}
                    >
                      <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>{inspectorLine.fontSize}</span>
                    </button>
                    <button
                      type="button"
                      title="Tăng cỡ chữ"
                      aria-label="Tăng cỡ chữ"
                      onClick={() =>
                        updateLine(inspectorLine.id, {
                          fontSize: clamp(inspectorLine.fontSize + 2, 14, 110),
                        })
                      }
                      className="w-7 h-7 rounded-r-lg hover:bg-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Text Fill Color */}
                  <button
                    type="button"
                    title="Màu chữ"
                    aria-label="Màu chữ"
                    onClick={(e) => toggleCtxPopover('text_color', e)}
                    className={`w-8 h-8 rounded-lg border flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors ${
                      ctxPopover?.id === 'text_color'
                        ? 'bg-[#D4A359]/20 border-[#D4A359]'
                        : 'bg-[#161920] hover:bg-[#1E222B] border-white/10'
                    }`}
                  >
                    <span className="text-[11px] font-bold leading-none text-[#F5F5F7]">A</span>
                    <span
                      className="w-4 h-1 rounded-full border border-white/20"
                      style={{ backgroundColor: inspectorLine.color || '#F5F5F7' }}
                    />
                  </button>

                  {/* Bold / Italic / Uppercase + Text Align */}
                  <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                    <button
                      type="button"
                      title="Đậm (Bold)"
                      aria-label="Đậm"
                      onClick={() =>
                        updateLine(inspectorLine.id, {
                          fontWeight:
                            inspectorLine.fontWeight === '700' ||
                            inspectorLine.fontWeight === '800'
                              ? '500'
                              : '700',
                        })
                      }
                      className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                        inspectorLine.fontWeight === '700' ||
                        inspectorLine.fontWeight === '800'
                          ? 'bg-[#D4A359]/25 text-[#E8C587]'
                          : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Bold className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Nghiêng (Italic)"
                      aria-label="Nghiêng"
                      onClick={() =>
                        updateLine(inspectorLine.id, { italic: !inspectorLine.italic })
                      }
                      className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                        inspectorLine.italic
                          ? 'bg-[#D4A359]/25 text-[#E8C587]'
                          : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Italic className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      title="Chữ in hoa"
                      aria-label="Chữ in hoa"
                      onClick={() =>
                        updateLine(inspectorLine.id, { uppercase: !inspectorLine.uppercase })
                      }
                      className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                        inspectorLine.uppercase
                          ? 'bg-[#D4A359]/25 text-[#E8C587]'
                          : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <CaseUpper className="w-3.5 h-3.5" />
                    </button>

                    <div className="h-4 w-px bg-white/10 mx-0.5" />

                    {(
                      [
                        { val: 'left', Icon: AlignLeft, title: 'Căn trái chữ' },
                        { val: 'center', Icon: AlignCenter, title: 'Căn giữa chữ' },
                        { val: 'right', Icon: AlignRight, title: 'Căn phải chữ' },
                      ] as const
                    ).map(({ val, Icon, title }) => (
                      <button
                        key={val}
                        type="button"
                        title={title}
                        aria-label={title}
                        onClick={() => updateLine(inspectorLine.id, { textAlign: val })}
                        className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                          activeLineAlign === val
                            ? 'bg-[#D4A359]/25 text-[#E8C587]'
                            : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>

                  {/* Per-line Text Animation */}
                  <button
                    type="button"
                    title={`Hiệu ứng chữ riêng (${selectedLabel})`}
                    aria-label={`Hiệu ứng chữ riêng (${selectedLabel})`}
                    onClick={(e) => toggleCtxPopover('line_anim', e)}
                    className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                      ctxPopover?.id === 'line_anim' ||
                      (inspectorLine.titleAnimation &&
                        inspectorLine.titleAnimation.preset !== 'none')
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {inspectorLine.titleAnimation &&
                      inspectorLine.titleAnimation.preset !== 'none' && (
                        <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-[#D4A359]" />
                      )}
                  </button>
                </>
              )}

              {/* CARD DEFAULT ALIGN ICON BUTTONS */}
              {inspectorMode === 'card' && (
                <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                  {(
                    [
                      { id: 'left', Icon: AlignLeft, title: 'Căn trái nội dung thẻ' },
                      { id: 'center', Icon: AlignCenter, title: 'Căn giữa nội dung thẻ' },
                      { id: 'right', Icon: AlignRight, title: 'Căn phải nội dung thẻ' },
                    ] as const
                  ).map(({ id, Icon, title }) => (
                    <button
                      key={id}
                      type="button"
                      title={title}
                      aria-label={title}
                      onClick={() => {
                        pushUndoSnapshot();
                        setTextAlign(id);
                        setLowerThird((prev) => ({
                          ...prev,
                          lines: prev.lines.map((l) => ({ ...l, textAlign: undefined })),
                        }));
                      }}
                      className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                        textAlign === id
                          ? 'bg-[#D4A359]/25 text-[#E8C587]'
                          : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              )}

              {/* ACCENT BAR POSITION + THICKNESS QUICK ICON TOOLS */}
              {inspectorMode === 'bar' && activeBar && (
                <>
                  <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                    {(
                      [
                        { id: 'left', Icon: ArrowLeft, title: 'Thanh bên trái' },
                        { id: 'bottom', Icon: ArrowDown, title: 'Thanh bên dưới' },
                        { id: 'top', Icon: ArrowUp, title: 'Thanh bên trên' },
                        { id: 'right', Icon: ArrowRight, title: 'Thanh bên phải' },
                      ] as const
                    ).map(({ id, Icon, title }) => (
                      <button
                        key={id}
                        type="button"
                        title={title}
                        aria-label={title}
                        onClick={() => updateBarById(activeBar.id, { position: id })}
                        className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                          activeBar.position === id
                            ? 'bg-[#D4A359]/25 text-[#E8C587]'
                            : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    title="Độ dày thanh màu"
                    aria-label="Độ dày thanh màu"
                    onClick={(e) => toggleCtxPopover('bar_thickness', e)}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                      ctxPopover?.id === 'bar_thickness'
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {/* MEDIA ICON COLOR & SIZE QUICK ICON TOOLS */}
              {inspectorMode === 'media' && activeMedia && (
                <>
                  {activeMedia.kind === 'icon' && (
                    <button
                      type="button"
                      title="Màu biểu tượng"
                      aria-label="Màu biểu tượng"
                      onClick={(e) => toggleCtxPopover('media_icon_color', e)}
                      className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                        ctxPopover?.id === 'media_icon_color'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <Palette className="w-3.5 h-3.5" />
                      <span
                        className="absolute bottom-1 right-1 w-2 h-2 rounded-full border border-[#0B0C0E]"
                        style={{ backgroundColor: activeMedia.iconColor || '#D4A359' }}
                      />
                    </button>
                  )}
                  <button
                    type="button"
                    title="Kích thước ảnh / biểu tượng"
                    aria-label="Kích thước ảnh / biểu tượng"
                    onClick={(e) => toggleCtxPopover('media_size', e)}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                      ctxPopover?.id === 'media_size'
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                    }`}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}

              {/* UNIVERSAL 4 ICON-ONLY STYLE TRIGGERS: BACKGROUND · BORDER · CORNER RADIUS · OPACITY */}
              <div
                className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0"
                role="group"
                aria-label="Tùy chỉnh nhanh màu nền, màu viền, bo khung và Opacity"
              >
                {/* 1. Background Color */}
                <button
                  type="button"
                  title="Chọn nhanh màu nền"
                  aria-label="Chọn nhanh màu nền"
                  onClick={(e) => toggleCtxPopover('bg_color', e)}
                  className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                    ctxPopover?.id === 'bg_color'
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  <PaintBucket className="w-3.5 h-3.5" />
                  <span
                    className="absolute bottom-1 right-1 w-2 h-2 rounded-full border border-white/40"
                    style={{
                      backgroundColor: activeBgIndicator.active
                        ? activeBgIndicator.color || '#D4A359'
                        : 'transparent',
                    }}
                  />
                </button>

                {/* 2. Border / Stroke Color & Width */}
                <button
                  type="button"
                  title="Chọn nhanh màu viền & độ dày viền"
                  aria-label="Chọn nhanh màu viền"
                  onClick={(e) => toggleCtxPopover('border_style', e)}
                  className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                    ctxPopover?.id === 'border_style'
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  <Frame className="w-3.5 h-3.5" />
                  <span
                    className="absolute bottom-1 right-1 w-2 h-2 rounded-full border-2"
                    style={{
                      borderColor: activeBorderIndicator.active
                        ? activeBorderIndicator.color || '#D4A359'
                        : '#6B7280',
                      backgroundColor: '#0B0C0E',
                    }}
                  />
                </button>

                {/* 3. Corner Radius */}
                <button
                  type="button"
                  title={`Chỉnh bo góc khung (${activeRadiusValue}${
                    inspectorMode === 'media' ? '%' : 'px'
                  })`}
                  aria-label="Chỉnh bo góc khung"
                  onClick={(e) => toggleCtxPopover('corner_radius', e)}
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                    ctxPopover?.id === 'corner_radius'
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  <Squircle className="w-3.5 h-3.5" />
                </button>

                {/* 4. Opacity */}
                <button
                  type="button"
                  title={`Độ trong suốt Opacity (${activeOpacityPercent}%)`}
                  aria-label="Độ trong suốt Opacity"
                  onClick={(e) => toggleCtxPopover('opacity', e)}
                  className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                    ctxPopover?.id === 'opacity'
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  <CircleDashed
                    className="w-3.5 h-3.5"
                    style={{ opacity: Math.max(0.35, activeOpacityPercent / 100) }}
                  />
                </button>
              </div>
            </div>

            {/* FLOATING CONTEXTUAL POPOVER (NO CLIPPING, COMPACT SWATCHES & SLIDERS) */}
            {ctxPopover && (
              <div
                style={{ left: `${ctxPopover.left}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className={`absolute top-full mt-1.5 z-50 rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2 ${
                  ctxPopover.id === 'line_anim'
                    ? 'w-[324px] max-h-[390px] overflow-y-auto'
                    : 'w-[236px]'
                }`}
              >
                {ctxPopover.id === 'text_size' && inspectorLine && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {inspectorLine.fontSize}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={110}
                      step={1}
                      value={inspectorLine.fontSize}
                      onChange={(e) =>
                        updateLine(
                          inspectorLine.id,
                          { fontSize: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {[24, 34, 48, 68].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => updateLine(inspectorLine.id, { fontSize: sz })}
                          className={`py-1 rounded border text-[10.5px] font-mono-tabular cursor-pointer ${
                            inspectorLine.fontSize === sz
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/30'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'text_color' && inspectorLine && (
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {QUICK_BRAND_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          title={hex}
                          onClick={() => updateLine(inspectorLine.id, { color: hex })}
                          style={{ backgroundColor: hex }}
                          className={`w-5 h-5 rounded-md border cursor-pointer ${
                            inspectorLine.color.toLowerCase() === hex.toLowerCase()
                              ? 'border-white ring-1 ring-[#D4A359]'
                              : 'border-white/25'
                          }`}
                        />
                      ))}
                    </div>
                    <input
                      type="color"
                      aria-label="Chọn màu chữ tùy chỉnh"
                      value={inspectorLine.color}
                      onChange={(e) =>
                        updateLine(inspectorLine.id, { color: e.target.value }, false)
                      }
                      className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                    />
                  </div>
                )}

                {ctxPopover.id === 'bg_color' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {inspectorMode !== 'bar' && (
                          <button
                            type="button"
                            title="Không nền / Trong suốt"
                            aria-label="Không nền"
                            onClick={() => applyQuickBgColor(null)}
                            className={`w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer ${
                              !activeBgIndicator.active
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#0B0C0E] border-white/25 text-[#9CA3AF]'
                            }`}
                          >
                            <Ban className="w-3 h-3" />
                          </button>
                        )}
                        {QUICK_BRAND_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            title={hex}
                            onClick={() => applyQuickBgColor(hex)}
                            style={{ backgroundColor: hex }}
                            className={`w-5 h-5 rounded-md border cursor-pointer ${
                              activeBgIndicator.active &&
                              activeBgIndicator.color?.toLowerCase() === hex.toLowerCase()
                                ? 'border-white ring-1 ring-[#D4A359]'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                      </div>
                      <input
                        type="color"
                        aria-label="Chọn màu nền tùy chỉnh"
                        value={
                          activeBgIndicator.color?.startsWith('#')
                            ? activeBgIndicator.color
                            : '#0B0C0E'
                        }
                        onChange={(e) => applyQuickBgColor(e.target.value)}
                        className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                      />
                    </div>

                    {inspectorMode === 'card' && activeCard && (
                      <div className="flex items-center justify-between pt-1.5 border-t border-white/10">
                        <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                          Gradient 2
                        </span>
                        <div className="flex items-center gap-1.5">
                          {activeCard.secondaryBgColor && (
                            <button
                              type="button"
                              title="Tắt màu Gradient 2"
                              onClick={() =>
                                updateCardById(activeCard.id, { secondaryBgColor: undefined })
                              }
                              className="w-5 h-5 rounded bg-[#0B0C0E] border border-white/15 flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              <Ban className="w-3 h-3" />
                            </button>
                          )}
                          <input
                            type="color"
                            aria-label="Màu Gradient 2"
                            value={activeCard.secondaryBgColor || activeCard.backgroundColor}
                            onChange={(e) =>
                              updateCardById(
                                activeCard.id,
                                { secondaryBgColor: e.target.value },
                                false
                              )
                            }
                            className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {ctxPopover.id === 'border_style' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          title="Tắt viền"
                          aria-label="Tắt viền"
                          onClick={() => applyQuickBorderColor(null)}
                          className={`w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer ${
                            !activeBorderIndicator.active
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#0B0C0E] border-white/25 text-[#9CA3AF]'
                          }`}
                        >
                          <Ban className="w-3 h-3" />
                        </button>
                        {QUICK_BRAND_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            title={hex}
                            onClick={() => applyQuickBorderColor(hex)}
                            style={{ backgroundColor: hex }}
                            className={`w-5 h-5 rounded-md border cursor-pointer ${
                              activeBorderIndicator.active &&
                              activeBorderIndicator.color?.toLowerCase() === hex.toLowerCase()
                                ? 'border-white ring-1 ring-[#D4A359]'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                      </div>
                      <input
                        type="color"
                        aria-label="Chọn màu viền tùy chỉnh"
                        value={
                          activeBorderIndicator.color?.startsWith('#')
                            ? activeBorderIndicator.color
                            : '#D4A359'
                        }
                        onChange={(e) => applyQuickBorderColor(e.target.value)}
                        className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                      />
                    </div>

                    {inspectorMode !== 'bar' && (
                      <div className="space-y-1 pt-1 border-t border-white/10">
                        <div className="flex items-center justify-between text-[10.5px] font-mono-tabular">
                          <Frame className="w-3 h-3 text-[#D4A359]" />
                          <span className="text-[#D4A359] font-semibold">
                            {inspectorMode === 'card'
                              ? activeCard?.borderWidth ?? 0
                              : inspectorMode === 'media'
                              ? activeMedia?.borderWidth ?? 0
                              : primaryLineStroke?.enabled
                              ? primaryLineStroke.width
                              : 0}
                            px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={inspectorMode === 'media' ? 24 : 12}
                          step={0.5}
                          value={
                            inspectorMode === 'card'
                              ? activeCard?.borderWidth ?? 0
                              : inspectorMode === 'media'
                              ? activeMedia?.borderWidth ?? 0
                              : primaryLineStroke?.enabled
                              ? primaryLineStroke.width
                              : 0
                          }
                          onChange={(e) => applyQuickBorderWidth(Number(e.target.value))}
                          className="studio-slider w-full"
                        />
                      </div>
                    )}
                  </div>
                )}

                {ctxPopover.id === 'corner_radius' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <Squircle className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {activeRadiusValue}
                        {inspectorMode === 'media' ? '%' : 'px'}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={
                        inspectorMode === 'media'
                          ? 50
                          : inspectorMode === 'bar'
                          ? 20
                          : inspectorMode === 'card'
                          ? 36
                          : 32
                      }
                      step={1}
                      value={activeRadiusValue}
                      onChange={(e) => applyQuickCornerRadius(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {(inspectorMode === 'media'
                        ? [0, 14, 28, 50]
                        : inspectorMode === 'bar'
                        ? [0, 4, 10, 20]
                        : [0, 8, 16, 28]
                      ).map((rVal) => (
                        <button
                          key={rVal}
                          type="button"
                          onClick={() => {
                            pushUndoSnapshot();
                            applyQuickCornerRadius(rVal);
                          }}
                          className={`py-1 rounded border text-[10.5px] font-mono-tabular cursor-pointer ${
                            activeRadiusValue === rVal
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/30'
                          }`}
                        >
                          {rVal}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'opacity' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <CircleDashed className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {activeOpacityPercent}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={activeOpacityPercent}
                      onChange={(e) => applyQuickOpacity(Number(e.target.value))}
                      className="studio-slider w-full"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {[25, 50, 75, 100].map((pct) => (
                        <button
                          key={pct}
                          type="button"
                          onClick={() => {
                            pushUndoSnapshot();
                            applyQuickOpacity(pct);
                          }}
                          className={`py-1 rounded border text-[10.5px] font-mono-tabular cursor-pointer ${
                            Math.abs(activeOpacityPercent - pct) <= 2
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/30'
                          }`}
                        >
                          {pct}%
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'media_icon_color' && activeMedia && (
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {QUICK_BRAND_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          title={hex}
                          onClick={() => updateMediaById(activeMedia.id, { iconColor: hex })}
                          style={{ backgroundColor: hex }}
                          className={`w-5 h-5 rounded-md border cursor-pointer ${
                            (activeMedia.iconColor || '#D4A359').toLowerCase() ===
                            hex.toLowerCase()
                              ? 'border-white ring-1 ring-[#D4A359]'
                              : 'border-white/25'
                          }`}
                        />
                      ))}
                    </div>
                    <input
                      type="color"
                      aria-label="Màu biểu tượng tùy chỉnh"
                      value={activeMedia.iconColor || '#D4A359'}
                      onChange={(e) =>
                        updateMediaById(activeMedia.id, { iconColor: e.target.value }, false)
                      }
                      className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                    />
                  </div>
                )}

                {ctxPopover.id === 'media_size' && activeMedia && (
                  <>
                    {activeMedia.kind === 'png' ? (
                      <div className="space-y-2.5">
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-mono-tabular mb-1">
                            <span className="text-[#9CA3AF]">Chiều rộng (W)</span>
                            <span className="text-[#D4A359] font-semibold">
                              {activeMedia.width ?? activeMedia.size}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={24}
                            max={1880}
                            step={4}
                            value={activeMedia.width ?? activeMedia.size}
                            onChange={(e) => {
                              const nextW = Number(e.target.value);
                              updateMediaById(
                                activeMedia.id,
                                {
                                  width: nextW,
                                  size: Math.max(
                                    nextW,
                                    activeMedia.height ?? activeMedia.size
                                  ),
                                },
                                false
                              );
                            }}
                            className="studio-slider w-full"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[11px] font-mono-tabular mb-1">
                            <span className="text-[#9CA3AF]">Chiều cao (H)</span>
                            <span className="text-[#D4A359] font-semibold">
                              {activeMedia.height ?? activeMedia.size}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={24}
                            max={1040}
                            step={4}
                            value={activeMedia.height ?? activeMedia.size}
                            onChange={(e) => {
                              const nextH = Number(e.target.value);
                              updateMediaById(
                                activeMedia.id,
                                {
                                  height: nextH,
                                  size: Math.max(
                                    activeMedia.width ?? activeMedia.size,
                                    nextH
                                  ),
                                },
                                false
                              );
                            }}
                            className="studio-slider w-full"
                          />
                        </div>
                        <div className="flex items-center gap-1 pt-0.5">
                          <button
                            type="button"
                            onClick={() => scaleSelectedObject(-1)}
                            className="flex-1 py-1 rounded bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[10.5px] font-mono-tabular text-[#D1D5DB] cursor-pointer"
                          >
                            Scale -
                          </button>
                          <button
                            type="button"
                            onClick={() => scaleSelectedObject(1)}
                            className="flex-1 py-1 rounded bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[10.5px] font-mono-tabular text-[#E8C587] cursor-pointer"
                          >
                            Scale +
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                          <Maximize2 className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span className="text-[#D4A359] font-semibold">
                            {activeMedia.size}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={20}
                          max={320}
                          step={2}
                          value={activeMedia.size}
                          onChange={(e) =>
                            updateMediaById(
                              activeMedia.id,
                              { size: Number(e.target.value) },
                              false
                            )
                          }
                          className="studio-slider w-full"
                        />
                      </>
                    )}
                  </>
                )}

                {ctxPopover.id === 'bar_thickness' && activeBar && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {activeBar.thickness}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={36}
                      step={1}
                      value={activeBar.thickness}
                      onChange={(e) =>
                        updateBarById(
                          activeBar.id,
                          { thickness: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </>
                )}

                {ctxPopover.id === 'rotate' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <RotateCw className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {Math.round(selectedRotationDeg)}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      step={1}
                      value={Math.round(selectedRotationDeg)}
                      onChange={(e) =>
                        setSelectedRotationDeg(Number(e.target.value), false)
                      }
                      className="studio-slider w-full"
                    />
                    <div className="grid grid-cols-5 gap-1">
                      {[-90, -15, 0, 15, 90].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => setSelectedRotationDeg(deg, true)}
                          className={`py-1 rounded border text-[10px] font-mono-tabular cursor-pointer ${
                            Math.round(selectedRotationDeg) === deg
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/30'
                          }`}
                        >
                          {deg}°
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'line_anim' && inspectorLine && (
                  <TitleAnimationPicker
                    title={`Hiệu ứng riêng · ${selectedLabel}`}
                    theme="dark"
                    allowNone
                    columns={2}
                    pageSize={4}
                    showTimingControls
                    value={inspectorLine.titleAnimation?.preset ?? 'none'}
                    animationConfig={inspectorLine.titleAnimation}
                    previewText={inspectorLine.text || selectedLabel}
                    onChangePreset={(preset) => {
                      if (preset === 'none') {
                        updateLine(inspectorLine.id, { titleAnimation: undefined });
                        const anyRemaining =
                          Boolean(titleAnimation && titleAnimation.preset !== 'none') ||
                          lowerThird.lines.some(
                            (l) =>
                              l.id !== inspectorLine.id &&
                              l.titleAnimation &&
                              l.titleAnimation.preset !== 'none'
                          );
                        if (!anyRemaining) setIsPreviewPlayingAnim(false);
                      } else {
                        updateLine(inspectorLine.id, {
                          titleAnimation: getTitleAnimationPresetConfig(preset),
                        });
                        setPreviewAnimTimeSec(0);
                        setIsPreviewPlayingAnim(true);
                      }
                    }}
                    onChangeTiming={(timingPatch) => {
                      const current = inspectorLine.titleAnimation;
                      if (!current || current.preset === 'none') return;
                      updateLine(inspectorLine.id, {
                        titleAnimation: { ...current, ...timingPatch },
                      });
                    }}
                  />
                )}
              </div>
            )}
          </div>

          {/* TIER 2: ILLUSTRATOR / PHOTOSHOP ALIGNMENT, Z-ORDER ARRANGE, ICON PICKER & ZOOM */}
          <div
            ref={tier2ToolbarRef}
            className="relative z-20 border-b border-white/10 bg-[#101216] shrink-0"
          >
            <div className="px-3 py-1 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar min-h-[38px]">
              <div className="flex items-center gap-1.5 shrink-0">
                {/* 6-Way Illustrator Object Alignment */}
              <div
                className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10"
                role="group"
                aria-label="Căn lề đối tượng trên khung"
              >
                <button
                  type="button"
                  onClick={() => alignSelectedObject('left')}
                  title="Căn trái đối tượng trong khung"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <AlignStartVertical className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => alignSelectedObject('center_h')}
                  title="Căn giữa ngang đối tượng"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <AlignCenterVertical className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => alignSelectedObject('right')}
                  title="Căn phải đối tượng trong khung"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <AlignEndVertical className="w-3.5 h-3.5" />
                </button>

                <div className="h-4 w-px bg-white/10 mx-0.5" />

                <button
                  type="button"
                  onClick={() => alignSelectedObject('top')}
                  title="Căn sát mép trên"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <AlignStartHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => alignSelectedObject('middle_v')}
                  title="Căn giữa dọc đối tượng"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <AlignCenterHorizontal className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => alignSelectedObject('bottom')}
                  title="Căn sát mép dưới"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <AlignEndHorizontal className="w-3.5 h-3.5" />
                </button>
              </div>

              {selectedObj?.kind === 'line' && (
                <button
                  type="button"
                  onClick={duplicateSelectedLine}
                  title="Nhân bản lớp chữ đang chọn"
                  className="min-h-[28px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Copy className="w-3 h-3" />
                  <span className="hidden xl:inline">Nhân bản</span>
                </button>
              )}

              {/* Object Scale (- / +) & Icon-Only Rotate */}
              <div
                className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0"
                role="group"
                aria-label="Phóng to / Thu nhỏ đối tượng"
              >
                <button
                  type="button"
                  onClick={() => scaleSelectedObject(-1)}
                  title="Thu nhỏ đối tượng (Scale -)"
                  aria-label="Thu nhỏ đối tượng"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3.5 h-3.5" />
                </button>
                <span
                  title="Tỷ lệ kích thước (Scale)"
                  className="px-0.5 text-[#D4A359] flex items-center justify-center"
                >
                  <Scaling className="w-3.5 h-3.5" />
                </span>
                <button
                  type="button"
                  onClick={() => scaleSelectedObject(1)}
                  title="Phóng to đối tượng (Scale +)"
                  aria-label="Phóng to đối tượng"
                  className="w-7 h-7 rounded hover:bg-white/10 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              <button
                type="button"
                onClick={(e) => toggleCtxPopover('rotate', e)}
                title={`Xoay đối tượng (${Math.round(selectedRotationDeg)}°)`}
                aria-label="Xoay đối tượng"
                className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                  ctxPopover?.id === 'rotate' || Math.abs(selectedRotationDeg) > 0
                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                    : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                }`}
              >
                <RotateCw className="w-3.5 h-3.5" />
              </button>

              {/* Icon-Only Themed Brand Icon Picker Button */}
              <button
                type="button"
                onClick={toggleThemedIconPopover}
                title="Chèn Icon theo chủ đề (Office, Home, Business, Brand)"
                aria-label="Chèn Icon theo chủ đề"
                className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                  iconPopoverLeft !== null
                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                    : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                }`}
              >
                <Shapes className="w-3.5 h-3.5" />
              </button>

              {hasSubObjectOffset && (
                <button
                  type="button"
                  onClick={handleResetSelectedOffset}
                  title="Đặt lại vị trí & góc xoay"
                  className="min-h-[28px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden xl:inline">Đặt lại</span>
                </button>
              )}

              {selectedObj && (
                <button
                  type="button"
                  onClick={handleDeleteSelected}
                  title={`Xóa ${selectedLabel} (Delete)`}
                  className="min-h-[28px] px-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/20 text-[11px] text-red-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </div>

            {/* Animation Preview + Canvas Zoom & Backdrop */}
            <div className="flex items-center gap-1.5 shrink-0">
              {hasAnyTitleAnim && (
                <button
                  type="button"
                  onClick={() => {
                    if (isPreviewPlayingAnim) {
                      setIsPreviewPlayingAnim(false);
                    } else {
                      setPreviewAnimTimeSec(0);
                      setIsPreviewPlayingAnim(true);
                    }
                  }}
                  title={isPreviewPlayingAnim ? 'Dừng chạy thử Animation' : 'Chạy thử Animation trên Artboard'}
                  className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                    isPreviewPlayingAnim
                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                      : 'bg-[#161920] hover:bg-[#1E222B] text-[#E8C587] border-[#D4A359]/45'
                  }`}
                >
                  {isPreviewPlayingAnim ? (
                    <>
                      <Square className="w-3 h-3" />
                      <span>Dừng</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3 h-3" />
                      <span>Chạy thử</span>
                    </>
                  )}
                </button>
              )}

              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10">
                {[0.9, 1.2, 1.55].map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setArtboardZoom(z)}
                    title={`Phóng bàn thiết kế ${Math.round(z * 100)}%`}
                    className={`min-h-[24px] px-1.5 rounded text-[10px] font-mono-tabular font-semibold cursor-pointer whitespace-nowrap ${
                      Math.abs(artboardZoom - z) < 0.05
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {Math.round(z * 100)}%
                  </button>
                ))}
              </div>

              <div className="hidden lg:flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10">
                {(
                  [
                    { id: 'dark', label: 'Tối' },
                    { id: 'wood', label: 'Gỗ' },
                    { id: 'checker', label: 'Caro' },
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setBackdrop(b.id)}
                    className={`px-2 py-0.5 rounded text-[10px] font-medium cursor-pointer whitespace-nowrap ${
                      backdrop === b.id
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
            </div>

            {/* FLOATING THEMED BRAND ICON PICKER POPOVER (Office, Home, Business, Brand) */}
            {iconPopoverLeft !== null && (
              <div
                style={{ left: `${iconPopoverLeft}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full mt-1.5 z-50 w-[324px] rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                    <Shapes className="w-3.5 h-3.5 text-[#D4A359]" />
                    Chèn Icon theo chủ đề
                  </span>
                  <button
                    type="button"
                    onClick={() => setIconPopoverLeft(null)}
                    aria-label="Đóng bảng chọn Icon"
                    className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setIconCategory(cat.id)}
                      className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                        iconCategory === cat.id
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-6 gap-1.5 max-h-[210px] overflow-y-auto pr-0.5">
                  {filteredBrandIcons.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      draggable
                      onDragStart={(e) =>
                        e.dataTransfer.setData('application/x-lt-icon', opt.id)
                      }
                      onClick={() => {
                        handleSelectIconClick(opt.id);
                        setIconPopoverLeft(null);
                      }}
                      title={`Chèn lớp mới: ${opt.label}`}
                      aria-label={opt.label}
                      className="min-h-[38px] rounded-lg border flex items-center justify-center cursor-pointer transition-colors bg-[#0B0C0E] hover:bg-[#1B1E25] border-white/10 text-[#D1D5DB] hover:text-white"
                    >
                      {renderLucideVectorIcon(opt.id, 'w-4 h-4')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* TIER 3 (TEXT CONTEXTUAL): INLINE CONTENT EDITOR BAR BELOW TIER 2 */}
          {inspectorMode === 'line' && inspectorLine && (
            <div className="px-3 py-1.5 border-b border-white/10 bg-[#0F1116] flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 shrink-0">
                {lowerThird.lines.length > 1 ? (
                  <div
                    className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10"
                    role="group"
                    aria-label="Chọn nhanh dòng chữ"
                  >
                    {lowerThird.lines.map((ln, idx) => {
                      const active = ln.id === inspectorLine.id;
                      return (
                        <button
                          key={ln.id}
                          type="button"
                          title={`Chỉnh nội dung Dòng ${idx + 1}`}
                          onClick={() => {
                            contentBarUndoLineRef.current = null;
                            setShowCanvasHandles(false);
                            setSelectedObj({ kind: 'line', lineId: ln.id });
                          }}
                          className={`min-h-[24px] px-1.5 rounded text-[10.5px] font-mono-tabular font-semibold cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          D{idx + 1}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                )}
              </div>

              <div className="flex-1 min-w-0 relative flex items-center">
                <textarea
                  rows={inspectorLine.text.includes('\n') ? 2 : 1}
                  value={inspectorLine.text}
                  onChange={(e) => {
                    const shouldRecord = contentBarUndoLineRef.current !== inspectorLine.id;
                    if (shouldRecord) {
                      contentBarUndoLineRef.current = inspectorLine.id;
                    }
                    updateLine(inspectorLine.id, { text: e.target.value }, shouldRecord);
                  }}
                  onBlur={() => {
                    contentBarUndoLineRef.current = null;
                  }}
                  placeholder="Nhập nội dung chữ tiếng Việt (Enter để xuống dòng)..."
                  aria-label="Nội dung chữ của lớp đang chọn"
                  className="w-full min-h-[30px] px-2.5 py-1 pr-7 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7] select-text resize-none leading-snug"
                />
                {inspectorLine.text.length > 0 && (
                  <button
                    type="button"
                    title="Xóa nhanh nội dung"
                    aria-label="Xóa nhanh nội dung"
                    onClick={() => {
                      contentBarUndoLineRef.current = null;
                      updateLine(inspectorLine.id, { text: '' }, true);
                    }}
                    className="absolute right-1.5 w-5 h-5 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CENTER ARTBOARD STAGE */}
          <div
            ref={stageViewportRef}
            onPointerDown={(e) => {
              if (e.target === stageViewportRef.current) {
                setShowCanvasHandles(false);
                setSelectedObj(null);
                setInlineEditLineId(null);
                setQuickAddTray('none');
              }
            }}
            className="flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden relative"
          >
            <div
              ref={stageWrapperRef}
              style={{
                width: `${fittedStageBox.width}px`,
                height: `${fittedStageBox.height}px`,
              }}
              onDragOver={handleCanvasDragOver}
              onDragLeave={() => setCanvasDropActive(false)}
              onDrop={(e) => void handleCanvasDrop(e)}
              onPointerDown={(e) => {
                if (e.target === e.currentTarget || e.target === canvasRef.current) {
                  setSelectedObj(null);
                  setInlineEditLineId(null);
                  setQuickAddTray('none');
                }
              }}
              className={`relative rounded-xl overflow-hidden border shadow-2xl shrink-0 transition-colors ${
                canvasDropActive
                  ? 'border-[#D4A359] ring-2 ring-[#D4A359]/40'
                  : 'border-white/20'
              }`}
            >
              <canvas
                ref={canvasRef}
                width={logicalW}
                height={logicalH}
                className="w-full h-full block touch-none"
              />

              {/* Smart Center Alignment Snap Guides */}
              {snapGuide.x && (
                <div className="absolute inset-y-0 left-1/2 w-px bg-[#D4A359]/90 pointer-events-none z-40" />
              )}
              {snapGuide.y && (
                <div className="absolute inset-x-0 top-1/2 h-px bg-[#D4A359]/90 pointer-events-none z-40" />
              )}

              {/* DOM Interactive Hit Layers matching exact Z-Order */}
              {orderedOverlayRects.map((item) => {
                const isSelected = sameSelection(item.obj, selectedObj);
                const locked = isObjLocked(item.obj);
                const targetLineId = item.obj.kind === 'line' ? item.obj.lineId : null;
                const isEditingLine = targetLineId !== null && targetLineId === inlineEditLineId;
                const lineData =
                  targetLineId !== null
                    ? lowerThird.lines.find((l) => l.id === targetLineId) ?? null
                    : null;

                return (
                  <div
                    key={item.key}
                    style={{ ...getOverlayBoxStyle(item.rect), zIndex: item.zIndex }}
                    onPointerDown={(e) => {
                      if (isEditingLine) {
                        e.stopPropagation();
                        return;
                      }
                      setQuickAddTray('none');
                      startOverlayDrag(item.obj, item.rect, 'move', e);
                    }}
                    onDoubleClick={(e) => {
                      if (targetLineId !== null && !locked) {
                        e.stopPropagation();
                        pushUndoSnapshot();
                        setSelectedObj({ kind: 'line', lineId: targetLineId });
                        setInlineEditLineId(targetLineId);
                      }
                    }}
                    className={`pointer-events-auto group ${
                      locked ? 'cursor-default' : 'cursor-move'
                    } ${isEditingLine ? 'z-40' : ''}`}
                  >
                    {!isSelected && !isEditingLine && (
                      <div className="pointer-events-none absolute -inset-1 border border-transparent group-hover:border-white/35 rounded transition-colors" />
                    )}

                    {isEditingLine && lineData && (
                      <textarea
                        ref={inlineTextareaRef}
                        value={lineData.text}
                        rows={Math.max(
                          1,
                          Math.min(4, (lineData.text.match(/\n/g)?.length ?? 0) + 1)
                        )}
                        onChange={(e) =>
                          updateLine(lineData.id, { text: e.target.value }, false)
                        }
                        onBlur={() => setInlineEditLineId(null)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            setInlineEditLineId(null);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            setInlineEditLineId(null);
                          }
                        }}
                        className="w-full h-full min-h-[28px] bg-black/80 border-[1.5px] border-[#D4A359] rounded px-1.5 py-0.5 text-[#F5F5F7] focus:outline-none resize-none shadow-xl"
                        style={{
                          fontFamily: lineData.fontFamily || 'Be Vietnam Pro',
                          fontSize: `${Math.max(
                            11,
                            Math.round(
                              lineData.fontSize *
                                (fittedStageBox.height / 1080) *
                                displayZoom
                            )
                          )}px`,
                          fontWeight: lineData.fontWeight || '600',
                          fontStyle: lineData.italic ? 'italic' : 'normal',
                          textAlign: lineData.textAlign || textAlign,
                          lineHeight: 1.25,
                          color: lineData.color || '#F5F5F7',
                        }}
                      />
                    )}
                  </div>
                );
              })}

              {/* Top-most Selected Object Border & Manipulation Handles (only shown when directly clicking canvas) */}
              {showCanvasHandles && selectedObj && selectedRect && !inlineEditLineId && (
                <div
                  style={{ ...getOverlayBoxStyle(selectedRect), zIndex: 35 }}
                  className="pointer-events-none"
                >
                  <div
                    className={`pointer-events-none absolute -inset-1 border-[1.5px] rounded-sm shadow-[0_0_0_1px_rgba(0,0,0,0.6)] ${
                      selectedLocked
                        ? 'border-amber-400/75 border-dashed'
                        : selectedObj.kind === 'card'
                        ? 'border-[#D4A359] border-dashed'
                        : 'border-[#D4A359]'
                    }`}
                  />

                  {!selectedLocked && (
                    <>
                      <button
                        type="button"
                        title="Xoay đối tượng (giữ Shift để xoay tự do)"
                        onPointerDown={(e) =>
                          startOverlayDrag(selectedObj, selectedRect, 'rotate', e)
                        }
                        className="pointer-events-auto absolute -top-7 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#14161B] border border-[#D4A359] text-[#D4A359] flex items-center justify-center cursor-grab active:cursor-grabbing shadow-md"
                      >
                        <RotateCw className="w-2.5 h-2.5" />
                      </button>
                      <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-px h-2 bg-[#D4A359]" />

                      <div
                        onPointerDown={(e) =>
                          startOverlayDrag(selectedObj, selectedRect, 'resize_w', e)
                        }
                        title="Kéo để chỉnh chiều rộng"
                        className="pointer-events-auto absolute top-1/2 -left-2 -translate-y-1/2 w-2.5 h-5 rounded-sm bg-[#F5F5F7] border border-[#D4A359] cursor-ew-resize shadow"
                      />
                      <div
                        onPointerDown={(e) =>
                          startOverlayDrag(selectedObj, selectedRect, 'resize_e', e)
                        }
                        title="Kéo để chỉnh chiều rộng"
                        className="pointer-events-auto absolute top-1/2 -right-2 -translate-y-1/2 w-2.5 h-5 rounded-sm bg-[#F5F5F7] border border-[#D4A359] cursor-ew-resize shadow"
                      />

                      {(
                        [
                          { mode: 'resize_nw', pos: '-top-2 -left-2 cursor-nwse-resize' },
                          { mode: 'resize_ne', pos: '-top-2 -right-2 cursor-nesw-resize' },
                          { mode: 'resize_sw', pos: '-bottom-2 -left-2 cursor-nesw-resize' },
                          { mode: 'resize_se', pos: '-bottom-2 -right-2 cursor-nwse-resize' },
                        ] as const
                      ).map((h) => (
                        <div
                          key={h.mode}
                          onPointerDown={(e) =>
                            startOverlayDrag(selectedObj, selectedRect, h.mode, e)
                          }
                          title="Kéo góc để phóng to / thu nhỏ"
                          className={`pointer-events-auto absolute w-3 h-3 rounded-sm bg-[#D4A359] border border-[#0B0C0E] shadow ${h.pos}`}
                        />
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>

            {/* POPOVER TRAY FOR QUICK ADD: ICONS / PNG ASSETS / PRESETS */}
            {quickAddTray !== 'none' && (
              <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-auto sm:w-[440px] max-w-[calc(100%-24px)] z-50 rounded-xl bg-[#14161B]/95 backdrop-blur-md border border-white/15 shadow-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E8C587]">
                    {quickAddTray === 'icons'
                      ? 'Chọn hoặc kéo Biểu tượng Vector vào Canvas'
                      : quickAddTray === 'pngs'
                      ? 'Chèn Image vào thiết kế'
                      : 'Chọn Bố cục dựng nhanh'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickAddTray('none')}
                    className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {quickAddTray === 'icons' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setIconCategory(cat.id)}
                          className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                            iconCategory === cat.id
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-6 gap-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                      {filteredBrandIcons.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          draggable
                          onDragStart={(e) =>
                            e.dataTransfer.setData('application/x-lt-icon', opt.id)
                          }
                          onClick={() => handleSelectIconClick(opt.id)}
                          title={`Thêm lớp biểu tượng: ${opt.label}`}
                          aria-label={opt.label}
                          className="min-h-[38px] rounded-lg border flex items-center justify-center cursor-pointer transition-colors bg-[#0B0C0E] hover:bg-[#1B1E25] hover:border-[#D4A359]/50 border-white/10 text-[#D1D5DB] hover:text-white"
                        >
                          {renderLucideVectorIcon(opt.id, 'w-4 h-4')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {quickAddTray === 'pngs' && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        pngUploadTargetMediaIdRef.current = null;
                        pngUploadInputRef.current?.click();
                      }}
                      className="w-full min-h-[36px] px-3 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-xs font-semibold text-[#E8C587] flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Tải ảnh từ máy tính (PNG, JPG, WebP, SVG)</span>
                    </button>

                    <div className="grid grid-cols-4 gap-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                      {imageAssets.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          draggable
                          onDragStart={(e) =>
                            e.dataTransfer.setData('application/x-lt-png', asset.id)
                          }
                          onClick={() => void handleSelectPngAsset(asset)}
                          title={`Thêm lớp ảnh mới: ${asset.name}`}
                          className="aspect-square rounded-lg border p-1 bg-[#0B0C0E] flex items-center justify-center overflow-hidden cursor-pointer border-white/10 hover:border-[#D4A359]/60"
                        >
                          <img
                            src={asset.objectUrl}
                            alt={asset.name}
                            draggable={false}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        </button>
                      ))}
                      {imageAssets.length === 0 && (
                        <div className="col-span-4 py-4 text-center text-[11px] text-[#9CA3AF] rounded-lg border border-dashed border-white/10">
                          Chưa có ảnh trong Kho Assets. Bấm nút tải ảnh phía trên để thêm mới.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {quickAddTray === 'presets' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {LOWER_THIRD_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleApplyBuiltInPreset(preset.id)}
                        title={preset.description}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-medium text-[#E5E7EB] text-left truncate cursor-pointer"
                      >
                        {preset.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* BOTTOM QUICK-ADD OBJECTS BAR ON LEFT CANVAS */}
          <div className="px-3 py-2 border-t border-white/10 bg-[#101216] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-lt-text', '1')}
                onClick={addLine}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm chữ</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((prev) => (prev === 'pngs' ? 'none' : 'pngs'))
                }
                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'pngs'
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#F5F5F7]'
                }`}
              >
                <ImageIcon
                  className={`w-3.5 h-3.5 ${
                    quickAddTray === 'pngs' ? 'text-[#0B0C0E]' : 'text-[#D4A359]'
                  }`}
                />
                <span>Image</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((prev) => (prev === 'icons' ? 'none' : 'icons'))
                }
                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'icons'
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#F5F5F7]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Biểu tượng</span>
              </button>

              <button
                type="button"
                draggable
                onDragStart={(e) => e.dataTransfer.setData('application/x-lt-bar', '1')}
                onClick={() => handleCreateNewBar()}
                title="Tạo lớp Thanh màu mới"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Minus className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Thanh màu</span>
              </button>

              <button
                type="button"
                onClick={handleCreateNewCard}
                title="Tạo lớp Thẻ nền mới"
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 text-emerald-300" />
                <span>Thẻ nền</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                setQuickAddTray((prev) => (prev === 'presets' ? 'none' : 'presets'))
              }
              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                quickAddTray === 'presets'
                  ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                  : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/15 text-[#E8C587]'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Bố cục mẫu</span>
            </button>
          </div>
        </section>

        {/* RIGHT SIDE: PHOTOSHOP/ILLUSTRATOR LAYERS + ALWAYS-VISIBLE FONT · SIZE · STROKE */}
        <aside className="flex-1 md:flex-initial w-full md:w-[390px] lg:w-[445px] xl:w-[490px] min-h-0 shrink-0 bg-[#14161B] border-t md:border-t-0 md:border-l border-white/10 flex flex-col overflow-hidden">
          <div className="grid grid-cols-2 border-b border-white/10 shrink-0 bg-[#111317]">
            <button
              type="button"
              onClick={() => setRightTab('design')}
              className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                rightTab === 'design'
                  ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Lớp · Font · Size · Stroke</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('settings')}
              className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                rightTab === 'settings'
                  ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Thời lượng &amp; Kho mẫu</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {rightTab === 'design' ? (
              <div className="flex flex-col divide-y divide-white/10">
                {/* 1. ILLUSTRATOR / PHOTOSHOP VISUAL LAYERS STACK */}
                <div className="p-3 space-y-2 bg-[#12141A]">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Layers className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                      <span className="text-xs font-display font-bold text-[#F5F5F7] whitespace-nowrap">
                        Layer
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                        · {frontToBackKeys.length} lớp
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {/* Layer Z-Order Arrange Controls */}
                      <div
                        className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10 shrink-0"
                        role="group"
                        aria-label="Sắp xếp thứ tự lớp (Arrange)"
                      >
                        <button
                          type="button"
                          disabled={!selectedLayerKey || !canMoveForward}
                          onClick={() =>
                            selectedLayerKey && moveItemLayer(selectedLayerKey, 'front')
                          }
                          title="Đưa lên lớp trên cùng (Bring to Front)"
                          aria-label="Đưa lên lớp trên cùng"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer disabled:cursor-default"
                        >
                          <ArrowUpToLine className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!selectedLayerKey || !canMoveForward}
                          onClick={() =>
                            selectedLayerKey && moveItemLayer(selectedLayerKey, 'forward')
                          }
                          title="Đưa lên 1 lớp (Bring Forward)"
                          aria-label="Đưa lên 1 lớp"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer disabled:cursor-default"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!selectedLayerKey || !canMoveBackward}
                          onClick={() =>
                            selectedLayerKey && moveItemLayer(selectedLayerKey, 'backward')
                          }
                          title="Đưa xuống 1 lớp (Send Backward)"
                          aria-label="Đưa xuống 1 lớp"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer disabled:cursor-default"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!selectedLayerKey || !canMoveBackward}
                          onClick={() =>
                            selectedLayerKey && moveItemLayer(selectedLayerKey, 'back')
                          }
                          title="Đưa xuống lớp dưới cùng (Send to Back)"
                          aria-label="Đưa xuống lớp dưới cùng"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer disabled:cursor-default"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={addLine}
                        className="min-h-[26px] px-2 rounded-md bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Thêm lớp chữ</span>
                      </button>
                    </div>
                  </div>

                  {/* Independent & Linkable Photoshop-style Layer Stack (Top = Frontmost, Bottom = Backmost) */}
                  <div className="space-y-1 max-h-[240px] overflow-y-auto pr-0.5">
                    {frontToBackKeys.map((layerKey, revIdx) => {
                      const isFrontmost = revIdx === 0;
                      const isBackmost = revIdx === frontToBackKeys.length - 1;
                      const isDragOver =
                        dragOverLayerKey === layerKey && draggingLayerKey !== layerKey;

                      const cardSlot = getNormalizedCardFromConfig(lowerThird, layerKey);
                      if (cardSlot) {
                        const isSel =
                          selectedObj?.kind === 'card' && selectedObj.cardId === layerKey;
                        const isHidden = Boolean(cardSlot.hidden);
                        const isLocked = Boolean(cardSlot.locked);
                        const isLinked = Boolean(cardSlot.linked);
                        return (
                          <div
                            key={`layer_${layerKey}`}
                            draggable
                            onDragStart={(e) => {
                              setDraggingLayerKey(layerKey);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dragOverLayerKey !== layerKey) setDragOverLayerKey(layerKey);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (draggingLayerKey) reorderItemLayerByDrop(draggingLayerKey, layerKey);
                              setDraggingLayerKey(null);
                              setDragOverLayerKey(null);
                            }}
                            onDragEnd={() => {
                              setDraggingLayerKey(null);
                              setDragOverLayerKey(null);
                            }}
                            onClick={() => {
                              setShowCanvasHandles(false);
                              setSelectedObj({ kind: 'card', cardId: layerKey });
                            }}
                            className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                              isDragOver
                                ? 'border-[#D4A359] ring-1 ring-[#D4A359]/60 bg-[#D4A359]/10'
                                : isSel
                                ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                            } ${isHidden ? 'opacity-55' : ''}`}
                          >
                            <GripVertical className="w-3.5 h-3.5 text-[#6B7280] shrink-0 cursor-grab" />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerVisibility(layerKey);
                              }}
                              title={isHidden ? 'Hiện thẻ nền' : 'Ẩn thẻ nền'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {isHidden ? (
                                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerLock(layerKey);
                              }}
                              title={isLocked ? 'Mở khóa lớp' : 'Khóa lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {isLocked ? (
                                <Lock className="w-3 h-3 text-amber-400" />
                              ) : (
                                <Unlock className="w-3 h-3 opacity-50" />
                              )}
                            </button>

                            <div
                              className="w-7 h-7 rounded border shrink-0"
                              style={{
                                background: cardSlot.secondaryBgColor
                                  ? `linear-gradient(135deg, ${cardSlot.backgroundColor}, ${cardSlot.secondaryBgColor})`
                                  : cardSlot.backgroundColor,
                                opacity: Math.max(0.25, cardSlot.backgroundOpacity),
                                borderColor: cardSlot.borderColor || 'rgba(255,255,255,0.2)',
                              }}
                            />

                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] font-semibold truncate">
                                {cardSlot.name ||
                                  (layerKey === 'card' ? 'Thẻ nền & Khung' : 'Thẻ nền')}
                              </div>
                              <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                                {cardSlot.width ? `${Math.round(cardSlot.width)}×${Math.round(cardSlot.height)} · ` : ''}
                                Nền {Math.round(cardSlot.backgroundOpacity * 100)}% · Bo{' '}
                                {cardSlot.borderRadius}px
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={isFrontmost}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveItemLayer(layerKey, 'forward');
                                }}
                                title="Đưa lên trên"
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isBackmost}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveItemLayer(layerKey, 'backward');
                                }}
                                title="Đưa xuống dưới"
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLayerLink(layerKey);
                                }}
                                title={
                                  isLinked
                                    ? 'Bỏ liên kết lớp (Độc lập)'
                                    : 'Liên kết lớp để di chuyển / scale cùng nhau'
                                }
                                className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                                  isLinked ? 'text-[#D4A359] bg-[#D4A359]/15' : 'text-[#6B7280] hover:text-white'
                                }`}
                              >
                                <Link2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteLayerByKey(layerKey);
                                }}
                                title="Xóa thẻ nền"
                                className="p-1 rounded hover:bg-red-500/20 text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      }

                      const mediaSlot = getMediaSlotFromConfig(lowerThird, layerKey);
                      if (mediaSlot) {
                        const isSel =
                          selectedObj?.kind === 'media' && selectedObj.mediaId === layerKey;
                        const isHidden = Boolean(mediaSlot.hidden);
                        const isLocked = Boolean(mediaSlot.locked);
                        const isLinked = Boolean(mediaSlot.linked);
                        return (
                          <div
                            key={`layer_${layerKey}`}
                            draggable
                            onDragStart={(e) => {
                              setDraggingLayerKey(layerKey);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dragOverLayerKey !== layerKey) setDragOverLayerKey(layerKey);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (draggingLayerKey) reorderItemLayerByDrop(draggingLayerKey, layerKey);
                              setDraggingLayerKey(null);
                              setDragOverLayerKey(null);
                            }}
                            onDragEnd={() => {
                              setDraggingLayerKey(null);
                              setDragOverLayerKey(null);
                            }}
                            onClick={() => {
                              setShowCanvasHandles(false);
                              setSelectedObj({ kind: 'media', mediaId: layerKey });
                            }}
                            className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                              isDragOver
                                ? 'border-[#D4A359] ring-1 ring-[#D4A359]/60 bg-[#D4A359]/10'
                                : isSel
                                ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                            } ${isHidden ? 'opacity-55' : ''}`}
                          >
                            <GripVertical className="w-3.5 h-3.5 text-[#6B7280] shrink-0 cursor-grab" />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerVisibility(layerKey);
                              }}
                              title={isHidden ? 'Hiện lớp' : 'Ẩn lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {isHidden ? (
                                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerLock(layerKey);
                              }}
                              title={isLocked ? 'Mở khóa lớp' : 'Khóa lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {isLocked ? (
                                <Lock className="w-3 h-3 text-amber-400" />
                              ) : (
                                <Unlock className="w-3 h-3 opacity-50" />
                              )}
                            </button>

                            <div className="w-7 h-7 rounded bg-[#181B22] border border-white/10 flex items-center justify-center overflow-hidden shrink-0">
                              {mediaSlot.kind === 'png' && mediaSlot.pngDataUrl ? (
                                <img
                                  src={mediaSlot.pngDataUrl}
                                  alt="PNG"
                                  className="w-5 h-5 object-contain"
                                />
                              ) : (
                                <span style={{ color: mediaSlot.iconColor || '#D4A359' }}>
                                  {renderLucideVectorIcon(
                                    mediaSlot.iconId || 'award',
                                    'w-3.5 h-3.5'
                                  )}
                                </span>
                              )}
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] font-semibold truncate">
                                {mediaSlot.kind === 'png'
                                  ? mediaSlot.pngName || mediaSlot.name || 'Image'
                                  : mediaSlot.name || 'Biểu tượng Vector'}
                              </div>
                              <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                                {mediaSlot.kind === 'png' && mediaSlot.width && mediaSlot.height
                                  ? `${Math.round(mediaSlot.width)}×${Math.round(mediaSlot.height)}px`
                                  : `${mediaSlot.size}px`}
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={isFrontmost}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveItemLayer(layerKey, 'forward');
                                }}
                                title="Đưa lên trên"
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isBackmost}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveItemLayer(layerKey, 'backward');
                                }}
                                title="Đưa xuống dưới"
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLayerLink(layerKey);
                                }}
                                title={
                                  isLinked
                                    ? 'Bỏ liên kết lớp (Độc lập)'
                                    : 'Liên kết lớp để di chuyển / scale cùng nhau'
                                }
                                className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                                  isLinked ? 'text-[#D4A359] bg-[#D4A359]/15' : 'text-[#6B7280] hover:text-white'
                                }`}
                              >
                                <Link2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteLayerByKey(layerKey);
                                }}
                                title="Xóa lớp Media"
                                className="p-1 rounded hover:bg-red-500/20 text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      }

                      const barSlot = getBarSlotFromConfig(lowerThird, layerKey);
                      if (barSlot) {
                        const isSel =
                          selectedObj?.kind === 'bar' && selectedObj.barId === layerKey;
                        const isHidden = Boolean(barSlot.hidden);
                        const isLocked = Boolean(barSlot.locked);
                        const isLinked = Boolean(barSlot.linked);
                        return (
                          <div
                            key={`layer_${layerKey}`}
                            draggable
                            onDragStart={(e) => {
                              setDraggingLayerKey(layerKey);
                              e.dataTransfer.effectAllowed = 'move';
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (dragOverLayerKey !== layerKey) setDragOverLayerKey(layerKey);
                            }}
                            onDrop={(e) => {
                              e.preventDefault();
                              if (draggingLayerKey) reorderItemLayerByDrop(draggingLayerKey, layerKey);
                              setDraggingLayerKey(null);
                              setDragOverLayerKey(null);
                            }}
                            onDragEnd={() => {
                              setDraggingLayerKey(null);
                              setDragOverLayerKey(null);
                            }}
                            onClick={() => {
                              setShowCanvasHandles(false);
                              setSelectedObj({ kind: 'bar', barId: layerKey });
                            }}
                            className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                              isDragOver
                                ? 'border-[#D4A359] ring-1 ring-[#D4A359]/60 bg-[#D4A359]/10'
                                : isSel
                                ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                            } ${isHidden ? 'opacity-55' : ''}`}
                          >
                            <GripVertical className="w-3.5 h-3.5 text-[#6B7280] shrink-0 cursor-grab" />
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerVisibility(layerKey);
                              }}
                              title={isHidden ? 'Hiện lớp' : 'Ẩn lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {isHidden ? (
                                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                              ) : (
                                <Eye className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerLock(layerKey);
                              }}
                              title={isLocked ? 'Mở khóa lớp' : 'Khóa lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {isLocked ? (
                                <Lock className="w-3 h-3 text-amber-400" />
                              ) : (
                                <Unlock className="w-3 h-3 opacity-50" />
                              )}
                            </button>

                            <div className="w-7 h-7 rounded bg-[#181B22] border border-white/10 flex items-center justify-center shrink-0">
                              <span
                                className="rounded-sm"
                                style={{
                                  width:
                                    barSlot.position === 'left' || barSlot.position === 'right'
                                      ? 5
                                      : 16,
                                  height:
                                    barSlot.position === 'left' || barSlot.position === 'right'
                                      ? 16
                                      : 5,
                                  background: barSlot.secondaryColor
                                    ? `linear-gradient(135deg, ${barSlot.color}, ${barSlot.secondaryColor})`
                                    : barSlot.color,
                                }}
                              />
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] font-semibold truncate">
                                {barSlot.name || 'Thanh màu nhấn'}
                              </div>
                              <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                                {barSlot.position === 'left'
                                  ? 'Trái'
                                  : barSlot.position === 'right'
                                  ? 'Phải'
                                  : barSlot.position === 'top'
                                  ? 'Trên'
                                  : 'Dưới'}{' '}
                                · {barSlot.thickness}px
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                disabled={isFrontmost}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveItemLayer(layerKey, 'forward');
                                }}
                                title="Đưa lên trên"
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={isBackmost}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  moveItemLayer(layerKey, 'backward');
                                }}
                                title="Đưa xuống dưới"
                                className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLayerLink(layerKey);
                                }}
                                title={
                                  isLinked
                                    ? 'Bỏ liên kết lớp (Độc lập)'
                                    : 'Liên kết lớp để di chuyển / scale cùng nhau'
                                }
                                className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                                  isLinked ? 'text-[#D4A359] bg-[#D4A359]/15' : 'text-[#6B7280] hover:text-white'
                                }`}
                              >
                                <Link2 className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteLayerByKey(layerKey);
                                }}
                                title="Xóa thanh màu"
                                className="p-1 rounded hover:bg-red-500/20 text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            </div>
                          </div>
                        );
                      }

                      // TEXT LINE LAYER
                      const line = lowerThird.lines.find((l) => l.id === layerKey);
                      if (!line) return null;
                      const flowIdx = lowerThird.lines.findIndex((l) => l.id === layerKey);
                      const isSel =
                        selectedObj?.kind === 'line' && selectedObj.lineId === line.id;
                      const isHidden = Boolean(line.hidden);
                      const isLocked = Boolean(line.locked);
                      const isLinked = Boolean(line.linked);
                      const strokeCount = line.strokes?.filter((s) => s.enabled).length ?? 0;
                      const hasLineAnim = Boolean(
                        line.titleAnimation && line.titleAnimation.preset !== 'none'
                      );

                      return (
                        <div
                          key={line.id}
                          draggable
                          onDragStart={(e) => {
                            setDraggingLayerKey(line.id);
                            e.dataTransfer.effectAllowed = 'move';
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverLayerKey !== line.id) setDragOverLayerKey(line.id);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (draggingLayerKey) reorderItemLayerByDrop(draggingLayerKey, line.id);
                            setDraggingLayerKey(null);
                            setDragOverLayerKey(null);
                          }}
                          onDragEnd={() => {
                            setDraggingLayerKey(null);
                            setDragOverLayerKey(null);
                          }}
                          onClick={() => {
                            setShowCanvasHandles(false);
                            setSelectedObj({ kind: 'line', lineId: line.id });
                          }}
                          className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                            isDragOver
                              ? 'border-[#D4A359] ring-1 ring-[#D4A359]/60 bg-[#D4A359]/10'
                              : isSel
                              ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                          } ${isHidden ? 'opacity-55' : ''}`}
                        >
                          <GripVertical className="w-3.5 h-3.5 text-[#6B7280] shrink-0 cursor-grab" />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLayerVisibility(line.id);
                            }}
                            title={isHidden ? 'Hiện lớp chữ' : 'Ẩn lớp chữ'}
                            className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                          >
                            {isHidden ? (
                              <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleLayerLock(line.id);
                            }}
                            title={isLocked ? 'Mở khóa lớp chữ' : 'Khóa lớp chữ'}
                            className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                          >
                            {isLocked ? (
                              <Lock className="w-3 h-3 text-amber-400" />
                            ) : (
                              <Unlock className="w-3 h-3 opacity-50" />
                            )}
                          </button>

                          {/* Visual Typography Thumbnail */}
                          <div
                            className="w-7 h-7 rounded border border-white/15 flex items-center justify-center text-xs shrink-0"
                            style={{
                              backgroundColor:
                                (line.lineBackgroundOpacity ?? 0) > 0.02
                                  ? line.lineBackgroundColor || '#D4A359'
                                  : '#181B22',
                              fontFamily: line.fontFamily || 'Be Vietnam Pro',
                              fontWeight: line.fontWeight || '600',
                              fontStyle: line.italic ? 'italic' : 'normal',
                              color: line.color || '#F5F5F7',
                              boxShadow:
                                strokeCount > 0
                                  ? `0 0 0 1.5px ${line.strokes?.find((s) => s.enabled)?.color || '#D4A359'}`
                                  : undefined,
                            }}
                          >
                            Aa
                          </div>

                          <div className="flex-1 min-w-0">
                            <div className="text-[11px] font-semibold truncate">
                              {line.text || `Dòng ${flowIdx + 1}`}
                            </div>
                            <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                              Dòng {flowIdx + 1} · {line.fontFamily} · {line.fontSize}px
                              {strokeCount > 0 ? ` · ${strokeCount} viền` : ''}
                              {hasLineAnim ? ' · FX' : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={isFrontmost}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveItemLayer(line.id, 'forward');
                              }}
                              title="Đưa lớp chữ lên trên (Z-order)"
                              className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={isBackmost}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveItemLayer(line.id, 'backward');
                              }}
                              title="Đưa lớp chữ xuống dưới (Z-order)"
                              className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleLayerLink(line.id);
                              }}
                              title={
                                isLinked
                                  ? 'Bỏ liên kết lớp (Độc lập)'
                                  : 'Liên kết lớp để di chuyển / scale cùng nhau'
                              }
                              className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                                isLinked ? 'text-[#D4A359] bg-[#D4A359]/15' : 'text-[#6B7280] hover:text-white'
                              }`}
                            >
                              <Link2 className="w-3 h-3" />
                            </button>
                            {lowerThird.lines.length > 1 && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteLayerByKey(line.id);
                                }}
                                title="Xóa lớp chữ"
                                className="p-1 rounded hover:bg-red-500/20 text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. ALWAYS-AVAILABLE FONT · SIZE · STROKE & SELECTED OBJECT INSPECTOR */}
                <div className="p-3.5 space-y-4">
                  {/* Quick Layer Selector Bar */}
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1 flex-1 min-w-0">
                      {lowerThird.lines.map((ln, idx) => {
                        const active =
                          inspectorMode === 'line' && inspectorLine?.id === ln.id;
                        return (
                          <button
                            key={ln.id}
                            type="button"
                            onClick={() => {
                              setShowCanvasHandles(false);
                              setSelectedObj({ kind: 'line', lineId: ln.id });
                            }}
                            className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#D4A359] text-[#0B0C0E]'
                                : 'bg-[#0B0C0E] border border-white/10 text-[#D1D5DB] hover:border-white/25'
                            }`}
                          >
                            <Type className="w-3 h-3" />
                            <span>Dòng {idx + 1}</span>
                          </button>
                        );
                      })}
                      {(!lowerThird.cardRemoved
                        ? [{ id: 'card', label: 'Thẻ nền' }]
                        : []
                      )
                        .concat(
                          (lowerThird.extraCards ?? []).map((c, idx) => ({
                            id: c.id,
                            label: c.name || `Thẻ nền ${idx + 2}`,
                          }))
                        )
                        .map((c) => {
                          const active =
                            inspectorMode === 'card' && activeCard?.id === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              onClick={() => {
                                setShowCanvasHandles(false);
                                setSelectedObj({ kind: 'card', cardId: c.id });
                              }}
                              className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                                  : 'bg-[#0B0C0E] border border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                              }`}
                            >
                              {c.label}
                            </button>
                          );
                        })}
                      {(lowerThird.accentBar.enabled
                        ? [{ id: 'bar', label: 'Thanh màu' }]
                        : []
                      )
                        .concat(
                          (lowerThird.extraBars ?? [])
                            .filter((b) => b.enabled)
                            .map((b, idx) => ({
                              id: b.id!,
                              label: b.name || `Thanh ${idx + 2}`,
                            }))
                        )
                        .map((b) => {
                          const active =
                            inspectorMode === 'bar' && activeBar?.id === b.id;
                          return (
                            <button
                              key={b.id}
                              type="button"
                              onClick={() => {
                                setShowCanvasHandles(false);
                                setSelectedObj({ kind: 'bar', barId: b.id });
                              }}
                              className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                                  : 'bg-[#0B0C0E] border border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                              }`}
                            >
                              {b.label}
                            </button>
                          );
                        })}
                      {(lowerThird.media.kind !== 'none'
                        ? [
                            {
                              id: 'media',
                              label: lowerThird.media.kind === 'png' ? 'Image' : 'Icon',
                            },
                          ]
                        : []
                      )
                        .concat(
                          (lowerThird.extraMedia ?? [])
                            .filter((m) => m.kind !== 'none')
                            .map((m, idx) => ({
                              id: m.id!,
                              label: m.kind === 'png' ? `Image ${idx + 2}` : `Icon ${idx + 2}`,
                            }))
                        )
                        .map((m) => {
                          const active =
                            inspectorMode === 'media' && activeMedia?.id === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                setShowCanvasHandles(false);
                                setSelectedObj({ kind: 'media', mediaId: m.id });
                              }}
                              className={`min-h-[28px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer transition-colors ${
                                active
                                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                                  : 'bg-[#0B0C0E] border border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                    </div>
                  </div>

                  {/* A. TEXT LINE: FONT · SIZE · ALIGN · STROKE & SHADOW */}
                  {inspectorMode === 'line' && inspectorLine && (
                    <div className="space-y-3.5">
                      <label className="block space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-[#9CA3AF]">
                            Nội dung chữ ({selectedLabel})
                          </span>
                          {lowerThird.lines.length > 1 && (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={
                                  lowerThird.lines.findIndex((l) => l.id === inspectorLine.id) <= 0
                                }
                                onClick={() => swapLineFlowOrder(inspectorLine.id, 'up')}
                                title="Đổi lên vị trí dòng trên"
                                className="px-1.5 py-0.5 rounded bg-[#0B0C0E] border border-white/10 text-[10px] text-[#9CA3AF] hover:text-white disabled:opacity-30 cursor-pointer"
                              >
                                Đẩy dòng ↑
                              </button>
                              <button
                                type="button"
                                disabled={
                                  lowerThird.lines.findIndex((l) => l.id === inspectorLine.id) >=
                                  lowerThird.lines.length - 1
                                }
                                onClick={() => swapLineFlowOrder(inspectorLine.id, 'down')}
                                title="Đổi xuống vị trí dòng dưới"
                                className="px-1.5 py-0.5 rounded bg-[#0B0C0E] border border-white/10 text-[10px] text-[#9CA3AF] hover:text-white disabled:opacity-30 cursor-pointer"
                              >
                                Đẩy dòng ↓
                              </button>
                            </div>
                          )}
                        </div>
                        <textarea
                          rows={2}
                          value={inspectorLine.text}
                          onChange={(e) =>
                            updateLine(inspectorLine.id, { text: e.target.value }, false)
                          }
                          placeholder="Nhập chữ tiếng Việt..."
                          className="w-full px-2.5 py-2 rounded-lg bg-[#0B0C0E] border border-white/12 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7] resize-y"
                        />
                      </label>

                      {/* FONT · SIZE · WEIGHT · COLOR */}
                      <div className="space-y-2.5 pt-2.5 border-t border-white/10">
                        <div className="text-[11px] font-display font-bold text-[#E8C587]">
                          Font · Cỡ chữ · Kiểu chữ
                        </div>

                        <div className="space-y-1">
                          <span className="text-[11px] text-[#9CA3AF]">Font chữ</span>
                          <VisualFontPicker
                            value={inspectorLine.fontFamily}
                            sampleText={inspectorLine.text}
                            brandAssets={brandAssets}
                            accessConfig={accessConfig}
                            isAdmin
                            onChange={(fontFamily) =>
                              updateLine(inspectorLine.id, { fontFamily })
                            }
                            onUploadFontAsset={onSaveBrandAsset}
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Cỡ chữ</span>
                              <div className="flex items-center gap-0.5">
                                <input
                                  type="number"
                                  min={14}
                                  max={110}
                                  value={inspectorLine.fontSize}
                                  onChange={(e) =>
                                    updateLine(inspectorLine.id, {
                                      fontSize: clamp(parseInt(e.target.value, 10) || 28, 14, 110),
                                    })
                                  }
                                  className="w-12 px-1 py-0.5 rounded bg-[#0B0C0E] border border-white/10 text-right font-mono-tabular text-[11px] text-[#D4A359] focus:outline-none focus:border-[#D4A359]"
                                />
                                <span className="text-[10px] text-[#9CA3AF]">px</span>
                              </div>
                            </div>
                            <input
                              type="range"
                              min={14}
                              max={110}
                              step={1}
                              value={inspectorLine.fontSize}
                              onChange={(e) =>
                                updateLine(
                                  inspectorLine.id,
                                  { fontSize: Number(e.target.value) },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">
                              Độ đậm
                            </label>
                            <select
                              value={inspectorLine.fontWeight}
                              onChange={(e) =>
                                updateLine(inspectorLine.id, {
                                  fontWeight: e.target.value as LowerThirdLine['fontWeight'],
                                })
                              }
                              className="w-full min-h-[34px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                            >
                              <option value="400">Thường (400)</option>
                              <option value="500">Vừa (500)</option>
                              <option value="600">Hơi đậm (600)</option>
                              <option value="700">Đậm (700)</option>
                              <option value="800">Rất đậm (800)</option>
                            </select>
                          </div>
                        </div>

                        {/* Text Line Alignment (Paragraph) + Case + Italic */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                            <span>Căn lề dòng chữ</span>
                            {inspectorLine.textAlign && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateLine(inspectorLine.id, { textAlign: undefined })
                                }
                                className="text-[10px] text-[#D4A359] hover:underline cursor-pointer"
                              >
                                Theo thẻ ({textAlign})
                              </button>
                            )}
                          </div>
                          <div className="flex items-center gap-1.5">
                            {(
                              [
                                { val: 'left', Icon: AlignLeft, label: 'Trái' },
                                { val: 'center', Icon: AlignCenter, label: 'Giữa' },
                                { val: 'right', Icon: AlignRight, label: 'Phải' },
                              ] as const
                            ).map(({ val, Icon, label }) => (
                              <button
                                key={val}
                                type="button"
                                title={`Căn chữ ${label} cho dòng này`}
                                onClick={() =>
                                  updateLine(inspectorLine.id, { textAlign: val })
                                }
                                className={`flex-1 min-h-[32px] rounded-lg border flex items-center justify-center gap-1 text-[11px] cursor-pointer ${
                                  activeLineAlign === val
                                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587] font-semibold'
                                    : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-white'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                                <span>{label}</span>
                              </button>
                            ))}

                            <button
                              type="button"
                              title="Chữ in hoa"
                              onClick={() =>
                                updateLine(inspectorLine.id, {
                                  uppercase: !inspectorLine.uppercase,
                                })
                              }
                              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                inspectorLine.uppercase
                                  ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                  : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              AA
                            </button>

                            <button
                              type="button"
                              title="Chữ nghiêng"
                              onClick={() =>
                                updateLine(inspectorLine.id, {
                                  italic: !inspectorLine.italic,
                                })
                              }
                              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] italic font-semibold cursor-pointer ${
                                inspectorLine.italic
                                  ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                  : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              I
                            </button>
                          </div>
                        </div>

                        {/* Tracking + Text Color */}
                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Giãn chữ</span>
                              <span className="font-mono-tabular text-[#D4A359]">
                                {inspectorLine.letterSpacing ?? 0}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={-2}
                              max={12}
                              step={0.5}
                              value={inspectorLine.letterSpacing ?? 0}
                              onChange={(e) =>
                                updateLine(
                                  inspectorLine.id,
                                  { letterSpacing: parseFloat(e.target.value) },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>

                          <div className="space-y-1">
                            <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 min-h-[34px]">
                              <span className="text-[11px] text-[#9CA3AF]">Màu chữ</span>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[10px] font-mono-tabular text-[#9CA3AF] uppercase">
                                  {inspectorLine.color}
                                </span>
                                <input
                                  type="color"
                                  value={inspectorLine.color}
                                  onChange={(e) =>
                                    updateLine(
                                      inspectorLine.id,
                                      { color: e.target.value },
                                      false
                                    )
                                  }
                                  className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                                />
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Quick Brand Color Swatches */}
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10.5px] text-[#9CA3AF]">Màu nhanh:</span>
                          <div className="flex items-center gap-1.5">
                            {QUICK_BRAND_COLORS.map((hex) => (
                              <button
                                key={hex}
                                type="button"
                                title={hex}
                                onClick={() => updateLine(inspectorLine.id, { color: hex })}
                                style={{ backgroundColor: hex }}
                                className={`w-5 h-5 rounded-md border cursor-pointer ${
                                  inspectorLine.color.toLowerCase() === hex.toLowerCase()
                                    ? 'border-white ring-1 ring-[#D4A359]'
                                    : 'border-white/25'
                                }`}
                              />
                            ))}
                          </div>
                        </div>

                        {/* Line Highlight Background & Opacity */}
                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                            <span className="text-[11px] text-[#9CA3AF]">Nền nhấn dòng</span>
                            <input
                              type="checkbox"
                              checked={(inspectorLine.lineBackgroundOpacity ?? 0) > 0.01}
                              onChange={(e) =>
                                updateLine(inspectorLine.id, {
                                  lineBackgroundColor:
                                    inspectorLine.lineBackgroundColor || '#D4A359',
                                  lineBackgroundOpacity: e.target.checked ? 0.94 : 0,
                                  linePaddingX: inspectorLine.linePaddingX ?? 12,
                                  linePaddingY: inspectorLine.linePaddingY ?? 4,
                                  lineRadius: inspectorLine.lineRadius ?? 6,
                                })
                              }
                            />
                          </label>

                          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10">
                            <span className="text-[11px] text-[#9CA3AF]">Màu nền nhấn</span>
                            <input
                              type="color"
                              disabled={(inspectorLine.lineBackgroundOpacity ?? 0) <= 0.01}
                              value={inspectorLine.lineBackgroundColor || '#D4A359'}
                              onChange={(e) =>
                                updateLine(
                                  inspectorLine.id,
                                  { lineBackgroundColor: e.target.value },
                                  false
                                )
                              }
                              className="w-7 h-5 rounded bg-transparent border-0 cursor-pointer disabled:opacity-30"
                            />
                          </label>
                        </div>

                        <div className="grid grid-cols-2 gap-2.5">
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Bo nền chữ</span>
                              <span className="font-mono-tabular text-[#D4A359]">
                                {inspectorLine.lineRadius ?? 6}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={32}
                              step={1}
                              value={inspectorLine.lineRadius ?? 6}
                              onChange={(e) =>
                                updateLine(
                                  inspectorLine.id,
                                  {
                                    lineRadius: Number(e.target.value),
                                    lineBackgroundColor:
                                      inspectorLine.lineBackgroundColor || '#D4A359',
                                    lineBackgroundOpacity:
                                      (inspectorLine.lineBackgroundOpacity ?? 0) <= 0.02
                                        ? 0.9
                                        : inspectorLine.lineBackgroundOpacity,
                                  },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Opacity chữ</span>
                              <span className="font-mono-tabular text-[#D4A359]">
                                {Math.round((inspectorLine.opacity ?? 1) * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={100}
                              step={5}
                              value={Math.round((inspectorLine.opacity ?? 1) * 100)}
                              onChange={(e) =>
                                updateLine(
                                  inspectorLine.id,
                                  { opacity: Number(e.target.value) / 100 },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>
                        </div>
                      </div>

                      {/* STROKE & DROP SHADOW (Always Visible Directly) */}
                      <div className="pt-2 border-t border-white/10">
                        <TextEffectsEditor
                          compact
                          allowMultiLayerStroke
                          title={`Viền chữ (Stroke) & Đổ bóng · ${selectedLabel}`}
                          strokes={inspectorLine.strokes}
                          textShadow={inspectorLine.textShadow}
                          onChange={({ strokes, textShadow }) =>
                            updateLine(inspectorLine.id, {
                              strokes: cloneTextStrokes(strokes),
                              textShadow: cloneTextShadow(textShadow),
                            })
                          }
                        />
                      </div>

                      {/* PER-LINE ANIMATION (Independent per selected text line) */}
                      <div className="pt-2 border-t border-white/10">
                        <TitleAnimationPicker
                          title={`Hiệu ứng chữ riêng · ${selectedLabel}`}
                          theme="dark"
                          allowNone
                          columns={2}
                          pageSize={6}
                          showTimingControls
                          value={inspectorLine.titleAnimation?.preset ?? 'none'}
                          animationConfig={inspectorLine.titleAnimation}
                          previewText={inspectorLine.text || selectedLabel}
                          onChangePreset={(preset) => {
                            if (preset === 'none') {
                              updateLine(inspectorLine.id, { titleAnimation: undefined });
                              const anyRemaining =
                                Boolean(titleAnimation && titleAnimation.preset !== 'none') ||
                                lowerThird.lines.some(
                                  (l) =>
                                    l.id !== inspectorLine.id &&
                                    l.titleAnimation &&
                                    l.titleAnimation.preset !== 'none'
                                );
                              if (!anyRemaining) setIsPreviewPlayingAnim(false);
                            } else {
                              updateLine(inspectorLine.id, {
                                titleAnimation: getTitleAnimationPresetConfig(preset),
                              });
                              setPreviewAnimTimeSec(0);
                              setIsPreviewPlayingAnim(true);
                            }
                          }}
                          onChangeTiming={(timingPatch) => {
                            const current = inspectorLine.titleAnimation;
                            if (!current || current.preset === 'none') return;
                            updateLine(inspectorLine.id, {
                              titleAnimation: { ...current, ...timingPatch },
                            });
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* B. MEDIA (ICON / PNG) INSPECTOR */}
                  {inspectorMode === 'media' && activeMedia && (
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0B0C0E] border border-white/10">
                        <button
                          type="button"
                          onClick={() =>
                            updateMediaById(activeMedia.id, {
                              kind: 'icon',
                              iconId: activeMedia.iconId || 'award',
                            })
                          }
                          className={`min-h-[32px] rounded-lg text-[11px] font-semibold cursor-pointer ${
                            activeMedia.kind === 'icon'
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'text-[#9CA3AF]'
                          }`}
                        >
                          Icon Vector
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (activeMedia.pngDataUrl) {
                              updateMediaById(activeMedia.id, { kind: 'png' });
                            } else {
                              pngUploadTargetMediaIdRef.current = activeMedia.id;
                              pngUploadInputRef.current?.click();
                            }
                          }}
                          className={`min-h-[32px] rounded-lg text-[11px] font-semibold cursor-pointer ${
                            activeMedia.kind === 'png'
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'text-[#9CA3AF]'
                          }`}
                        >
                          Image
                        </button>
                      </div>

                      {activeMedia.kind === 'icon' ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                            {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => setIconCategory(cat.id)}
                                className={`min-h-[24px] px-2 rounded-md text-[10.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                                  iconCategory === cat.id
                                    ? 'bg-[#D4A359] text-[#0B0C0E]'
                                    : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-[#F5F5F7]'
                                }`}
                              >
                                {cat.label}
                              </button>
                            ))}
                          </div>
                          <div className="grid grid-cols-6 gap-1.5 max-h-[168px] overflow-y-auto pr-0.5">
                            {filteredBrandIcons.map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleSelectIconClick(opt.id, activeMedia.id)}
                                title={opt.label}
                                aria-label={opt.label}
                                className={`min-h-[34px] rounded-lg border flex items-center justify-center cursor-pointer ${
                                  activeMedia.iconId === opt.id
                                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                    : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-white'
                                }`}
                              >
                                {renderLucideVectorIcon(opt.id, 'w-4 h-4')}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-center gap-2">
                          <select
                            value={activeMedia.pngBrandAssetId || ''}
                            onChange={(e) => {
                              const found = imageAssets.find((a) => a.id === e.target.value);
                              if (found) void handleSelectPngAsset(found, activeMedia.id);
                            }}
                            className="flex-1 min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                          >
                            <option value="">-- Chọn ảnh từ Assets --</option>
                            {imageAssets.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => {
                              pngUploadTargetMediaIdRef.current = activeMedia.id;
                              pngUploadInputRef.current?.click();
                            }}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Upload className="w-3 h-3" />
                            <span>Tải lên</span>
                          </button>
                        </div>
                      )}

                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'left', label: 'Trái' },
                            { id: 'right', label: 'Phải' },
                            { id: 'top', label: 'Trên' },
                          ] as const
                        ).map((pos) => (
                          <button
                            key={pos.id}
                            type="button"
                            onClick={() =>
                              updateMediaById(activeMedia.id, { position: pos.id })
                            }
                            className={`min-h-[32px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                              activeMedia.position === pos.id
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            {pos.label}
                          </button>
                        ))}
                      </div>

                      {activeMedia.kind === 'png' ? (
                        <div className="space-y-2.5">
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                                <span>Chiều rộng (W)</span>
                                <span className="font-mono-tabular text-[#D4A359]">
                                  {activeMedia.width ?? activeMedia.size}px
                                </span>
                              </div>
                              <input
                                type="range"
                                min={24}
                                max={1880}
                                step={4}
                                value={activeMedia.width ?? activeMedia.size}
                                onChange={(e) => {
                                  const nextW = Number(e.target.value);
                                  updateMediaById(
                                    activeMedia.id,
                                    {
                                      width: nextW,
                                      size: Math.max(
                                        nextW,
                                        activeMedia.height ?? activeMedia.size
                                      ),
                                    },
                                    false
                                  );
                                }}
                                className="studio-slider w-full"
                              />
                            </div>
                            <div>
                              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                                <span>Chiều cao (H)</span>
                                <span className="font-mono-tabular text-[#D4A359]">
                                  {activeMedia.height ?? activeMedia.size}px
                                </span>
                              </div>
                              <input
                                type="range"
                                min={24}
                                max={1040}
                                step={4}
                                value={activeMedia.height ?? activeMedia.size}
                                onChange={(e) => {
                                  const nextH = Number(e.target.value);
                                  updateMediaById(
                                    activeMedia.id,
                                    {
                                      height: nextH,
                                      size: Math.max(
                                        activeMedia.width ?? activeMedia.size,
                                        nextH
                                      ),
                                    },
                                    false
                                  );
                                }}
                                className="studio-slider w-full"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                                <span>Scale tỷ lệ</span>
                              </div>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => scaleSelectedObject(-1)}
                                  className="flex-1 min-h-[28px] rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-mono-tabular text-[#D1D5DB] cursor-pointer"
                                >
                                  -8%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => scaleSelectedObject(1)}
                                  className="flex-1 min-h-[28px] rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-mono-tabular text-[#E8C587] cursor-pointer"
                                >
                                  +8%
                                </button>
                              </div>
                            </div>
                            <div>
                              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                                <span>Bo góc</span>
                                <span className="font-mono-tabular text-[#D4A359]">
                                  {activeMedia.rounded}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0}
                                max={50}
                                step={1}
                                value={activeMedia.rounded}
                                onChange={(e) =>
                                  updateMediaById(
                                    activeMedia.id,
                                    { rounded: Number(e.target.value) },
                                    false
                                  )
                                }
                                className="studio-slider w-full"
                              />
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Kích thước</span>
                              <span className="font-mono-tabular text-[#D4A359]">
                                {activeMedia.size}px
                              </span>
                            </div>
                            <input
                              type="range"
                              min={20}
                              max={320}
                              step={2}
                              value={activeMedia.size}
                              onChange={(e) =>
                                updateMediaById(
                                  activeMedia.id,
                                  { size: Number(e.target.value) },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Bo góc</span>
                              <span className="font-mono-tabular text-[#D4A359]">
                                {activeMedia.rounded}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0}
                              max={50}
                              step={2}
                              value={activeMedia.rounded}
                              onChange={(e) =>
                                updateMediaById(
                                  activeMedia.id,
                                  { rounded: Number(e.target.value) },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </div>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        {activeMedia.kind === 'icon' && (
                          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                            <span className="text-[11px] text-[#9CA3AF]">Màu Icon</span>
                            <input
                              type="color"
                              value={activeMedia.iconColor || '#D4A359'}
                              onChange={(e) =>
                                updateMediaById(
                                  activeMedia.id,
                                  { iconColor: e.target.value },
                                  false
                                )
                              }
                              className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                            />
                          </label>
                        )}
                        <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <span className="text-[11px] text-[#9CA3AF]">Nền ô</span>
                          <input
                            type="color"
                            value={activeMedia.bgColor || '#D4A359'}
                            onChange={(e) =>
                              updateMediaById(
                                activeMedia.id,
                                {
                                  bgColor: e.target.value,
                                  bgOpacity:
                                    (activeMedia.bgOpacity ?? 0) <= 0.02
                                      ? 0.24
                                      : activeMedia.bgOpacity,
                                },
                                false
                              )
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <span className="text-[11px] text-[#9CA3AF]">Màu viền</span>
                          <input
                            type="color"
                            value={activeMedia.borderColor || '#D4A359'}
                            onChange={(e) =>
                              updateMediaById(
                                activeMedia.id,
                                {
                                  borderColor: e.target.value,
                                  borderWidth:
                                    (activeMedia.borderWidth ?? 0) <= 0
                                      ? 2
                                      : activeMedia.borderWidth,
                                },
                                false
                              )
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Độ dày viền</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {activeMedia.borderWidth ?? 0}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={24}
                            step={0.5}
                            value={activeMedia.borderWidth ?? 0}
                            onChange={(e) =>
                              updateMediaById(
                                activeMedia.id,
                                {
                                  borderColor: activeMedia.borderColor || '#D4A359',
                                  borderWidth: Number(e.target.value),
                                },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Opacity</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {Math.round((activeMedia.opacity ?? 1) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round((activeMedia.opacity ?? 1) * 100)}
                            onChange={(e) =>
                              updateMediaById(
                                activeMedia.id,
                                { opacity: Number(e.target.value) / 100 },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* C. ACCENT BAR INSPECTOR */}
                  {inspectorMode === 'bar' && activeBar && (
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      <div className="grid grid-cols-4 gap-1">
                        {(
                          [
                            { id: 'left', label: 'Trái' },
                            { id: 'bottom', label: 'Dưới' },
                            { id: 'top', label: 'Trên' },
                            { id: 'right', label: 'Phải' },
                          ] as const
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => updateBarById(activeBar.id, { position: p.id })}
                            className={`min-h-[32px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                              activeBar.position === p.id
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <span className="text-[11px] text-[#9CA3AF]">Màu 1</span>
                          <input
                            type="color"
                            value={activeBar.color}
                            onChange={(e) =>
                              updateBarById(activeBar.id, { color: e.target.value }, false)
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                        <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <span className="text-[11px] text-[#9CA3AF]">Màu 2</span>
                          <input
                            type="color"
                            value={activeBar.secondaryColor || activeBar.color}
                            onChange={(e) =>
                              updateBarById(
                                activeBar.id,
                                { secondaryColor: e.target.value },
                                false
                              )
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Độ dày</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {activeBar.thickness}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={2}
                            max={36}
                            step={1}
                            value={activeBar.thickness}
                            onChange={(e) =>
                              updateBarById(
                                activeBar.id,
                                { thickness: Number(e.target.value) },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Bo góc</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {activeBar.radius ?? 0}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={20}
                            step={1}
                            value={activeBar.radius ?? 0}
                            onChange={(e) =>
                              updateBarById(
                                activeBar.id,
                                { radius: Number(e.target.value) },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                          <span>Opacity thanh màu</span>
                          <span className="font-mono-tabular text-[#D4A359]">
                            {Math.round((activeBar.opacity ?? 1) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={5}
                          value={Math.round((activeBar.opacity ?? 1) * 100)}
                          onChange={(e) =>
                            updateBarById(
                              activeBar.id,
                              { opacity: Number(e.target.value) / 100 },
                              false
                            )
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    </div>
                  )}

                  {/* D. BACKGROUND CARD INSPECTOR */}
                  {inspectorMode === 'card' && activeCard && (
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      <div className="grid grid-cols-3 gap-2">
                        <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <input
                            type="color"
                            value={activeCard.backgroundColor}
                            onChange={(e) =>
                              updateCardById(
                                activeCard.id,
                                { backgroundColor: e.target.value },
                                false
                              )
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                          <span className="text-[10px] text-[#9CA3AF]">Màu nền</span>
                        </label>
                        <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <input
                            type="color"
                            value={activeCard.secondaryBgColor || activeCard.backgroundColor}
                            onChange={(e) =>
                              updateCardById(
                                activeCard.id,
                                { secondaryBgColor: e.target.value },
                                false
                              )
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                          <span className="text-[10px] text-[#9CA3AF]">Gradient 2</span>
                        </label>
                        <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                          <input
                            type="color"
                            value={
                              activeCard.borderColor?.startsWith('#')
                                ? activeCard.borderColor
                                : '#374151'
                            }
                            onChange={(e) =>
                              updateCardById(
                                activeCard.id,
                                { borderColor: e.target.value },
                                false
                              )
                            }
                            className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                          />
                          <span className="text-[10px] text-[#9CA3AF]">Viền thẻ</span>
                        </label>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Độ mờ nền</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {Math.round(activeCard.backgroundOpacity * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={activeCard.backgroundOpacity}
                            onChange={(e) =>
                              updateCardById(
                                activeCard.id,
                                { backgroundOpacity: Number(e.target.value) },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Bo góc</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {activeCard.borderRadius}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={36}
                            step={1}
                            value={activeCard.borderRadius}
                            onChange={(e) =>
                              updateCardById(
                                activeCard.id,
                                { borderRadius: Number(e.target.value) },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                          <span>Độ dày viền thẻ</span>
                          <span className="font-mono-tabular text-[#D4A359]">
                            {activeCard.borderWidth ?? 0}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={12}
                          step={0.5}
                          value={activeCard.borderWidth ?? 0}
                          onChange={(e) =>
                            updateCardById(
                              activeCard.id,
                              {
                                borderColor: activeCard.borderColor || '#D4A359',
                                borderWidth: Number(e.target.value),
                              },
                              false
                            )
                          }
                          className="studio-slider w-full"
                        />
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] text-[#9CA3AF]">
                          Căn lề mặc định cả thẻ
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'left', icon: AlignLeft, label: 'Trái' },
                              { id: 'center', icon: AlignCenter, label: 'Giữa' },
                              { id: 'right', icon: AlignRight, label: 'Phải' },
                            ] as const
                          ).map((al) => {
                            const Icon = al.icon;
                            return (
                              <button
                                key={al.id}
                                type="button"
                                onClick={() => {
                                  pushUndoSnapshot();
                                  setTextAlign(al.id);
                                  setLowerThird((prev) => ({
                                    ...prev,
                                    lines: prev.lines.map((l) => ({
                                      ...l,
                                      textAlign: undefined,
                                    })),
                                  }));
                                }}
                                className={`min-h-[32px] rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                                  textAlign === al.id
                                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                    : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                }`}
                              >
                                <Icon className="w-3 h-3" />
                                <span>{al.label}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                          <span>Độ rộng khung tối đa</span>
                          <span className="font-mono-tabular text-[#D4A359]">
                            {maxWidthPercent}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={24}
                          max={96}
                          step={1}
                          value={maxWidthPercent}
                          onChange={(e) => setMaxWidthPercent(Number(e.target.value))}
                          className="studio-slider w-full"
                        />
                      </div>
                    </div>
                  )}

                  {/* PRECISION POSITION, ALIGNMENT & TRANSFORM BLOCK */}
                  <div className="space-y-2.5 pt-2 border-t border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-[#E5E7EB]">
                        Căn lề, Vị trí &amp; Xoay
                      </span>
                      {hasSubObjectOffset && (
                        <button
                          type="button"
                          onClick={handleResetSelectedOffset}
                          className="text-[10.5px] text-[#D4A359] hover:underline cursor-pointer"
                        >
                          Đặt lại vị trí
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-6 gap-1">
                      {(
                        [
                          { id: 'left', Icon: AlignStartVertical, title: 'Căn trái khung' },
                          { id: 'center_h', Icon: AlignCenterVertical, title: 'Căn giữa ngang' },
                          { id: 'right', Icon: AlignEndVertical, title: 'Căn phải khung' },
                          { id: 'top', Icon: AlignStartHorizontal, title: 'Căn sát trên' },
                          { id: 'middle_v', Icon: AlignCenterHorizontal, title: 'Căn giữa dọc' },
                          { id: 'bottom', Icon: AlignEndHorizontal, title: 'Căn sát dưới' },
                        ] as const
                      ).map(({ id, Icon, title }) => (
                        <button
                          key={id}
                          type="button"
                          title={title}
                          onClick={() => alignSelectedObject(id)}
                          className="min-h-[30px] rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[#D1D5DB] hover:text-[#E8C587] flex items-center justify-center cursor-pointer"
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {inspectorMode === 'card' && activeCard ? (
                        <>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Rộng (W)</span>
                            <input
                              type="number"
                              step={4}
                              min={24}
                              max={1880}
                              value={Math.round(activeCard.width)}
                              onChange={(e) =>
                                updateCardById(
                                  activeCard.id,
                                  { width: clamp(parseFloat(e.target.value) || 240, 24, 1880) },
                                  false,
                                  true
                                )
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Cao (H)</span>
                            <input
                              type="number"
                              step={4}
                              min={20}
                              max={1040}
                              value={Math.round(activeCard.height)}
                              onChange={(e) =>
                                updateCardById(
                                  activeCard.id,
                                  { height: clamp(parseFloat(e.target.value) || 80, 20, 1040) },
                                  false,
                                  true
                                )
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Lệch X</span>
                            <input
                              type="number"
                              step={2}
                              value={Math.round(activeCard.offsetX ?? 0)}
                              onChange={(e) =>
                                updateCardById(
                                  activeCard.id,
                                  { offsetX: Math.round(parseFloat(e.target.value) || 0) },
                                  false,
                                  true
                                )
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Lệch Y</span>
                            <input
                              type="number"
                              step={2}
                              value={Math.round(activeCard.offsetY ?? 0)}
                              onChange={(e) =>
                                updateCardById(
                                  activeCard.id,
                                  { offsetY: Math.round(parseFloat(e.target.value) || 0) },
                                  false,
                                  true
                                )
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          {activeCard.id === 'card' && (
                            <>
                              <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                                <span className="text-[#9CA3AF]">Đệm ngang</span>
                                <input
                                  type="number"
                                  step={2}
                                  min={4}
                                  max={72}
                                  value={lowerThird.paddingX}
                                  onChange={(e) =>
                                    setLowerThird((prev) => ({
                                      ...prev,
                                      paddingX: clamp(parseFloat(e.target.value) || 20, 4, 72),
                                    }))
                                  }
                                  className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                                />
                              </label>
                              <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                                <span className="text-[#9CA3AF]">Đệm dọc</span>
                                <input
                                  type="number"
                                  step={2}
                                  min={4}
                                  max={56}
                                  value={lowerThird.paddingY}
                                  onChange={(e) =>
                                    setLowerThird((prev) => ({
                                      ...prev,
                                      paddingY: clamp(parseFloat(e.target.value) || 14, 4, 56),
                                    }))
                                  }
                                  className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                                />
                              </label>
                            </>
                          )}
                        </>
                      ) : (
                        <>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Lệch X</span>
                            <input
                              type="number"
                              step={2}
                              value={
                                inspectorMode === 'line'
                                  ? inspectorLine?.offsetX ?? 0
                                  : inspectorMode === 'media'
                                  ? activeMedia?.offsetX ?? 0
                                  : activeBar?.offsetX ?? 0
                              }
                              onChange={(e) => {
                                const v = Math.round(parseFloat(e.target.value) || 0);
                                if (inspectorMode === 'line' && inspectorLine) {
                                  updateLine(inspectorLine.id, { offsetX: v }, false);
                                } else if (inspectorMode === 'media' && activeMedia) {
                                  updateMediaById(activeMedia.id, { offsetX: v }, false);
                                } else if (activeBar) {
                                  updateBarById(activeBar.id, { offsetX: v }, false);
                                }
                              }}
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Lệch Y</span>
                            <input
                              type="number"
                              step={2}
                              value={
                                inspectorMode === 'line'
                                  ? inspectorLine?.offsetY ?? 0
                                  : inspectorMode === 'media'
                                  ? activeMedia?.offsetY ?? 0
                                  : activeBar?.offsetY ?? 0
                              }
                              onChange={(e) => {
                                const v = Math.round(parseFloat(e.target.value) || 0);
                                if (inspectorMode === 'line' && inspectorLine) {
                                  updateLine(inspectorLine.id, { offsetY: v }, false);
                                } else if (inspectorMode === 'media' && activeMedia) {
                                  updateMediaById(activeMedia.id, { offsetY: v }, false);
                                } else if (activeBar) {
                                  updateBarById(activeBar.id, { offsetY: v }, false);
                                }
                              }}
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                        </>
                      )}

                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                        <span className="text-[#9CA3AF]">Xoay (°)</span>
                        <input
                          type="number"
                          step={1}
                          min={-180}
                          max={180}
                          value={Math.round(selectedRotationDeg)}
                          onChange={(e) =>
                            setSelectedRotationDeg(parseFloat(e.target.value) || 0, false)
                          }
                          className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                        />
                      </label>

                      <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                        <span className="text-[#9CA3AF]">Rộng (%)</span>
                        <input
                          type="number"
                          step={1}
                          min={24}
                          max={96}
                          value={maxWidthPercent}
                          onChange={(e) =>
                            setMaxWidthPercent(clamp(parseFloat(e.target.value) || 72, 24, 96))
                          }
                          className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                        />
                      </label>
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* TAB 2: TIMING, CLUSTER SCALE & EXPORT SETTINGS */
              <div className="p-3.5 space-y-4">
                <div className="space-y-2.5 pb-4 border-b border-white/10">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-display font-bold text-[#F5F5F7]">
                      Thời lượng trên Timeline
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="number"
                        min={0.5}
                        max={60}
                        step={0.5}
                        value={durationSec}
                        onChange={(e) =>
                          setDurationSec(Math.max(0.5, parseFloat(e.target.value) || 4))
                        }
                        className="w-16 min-h-[30px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-mono-tabular text-[#D4A359] text-right"
                      />
                      <span className="text-xs text-[#9CA3AF]">giây</span>
                    </div>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={20}
                    step={0.5}
                    value={Math.min(20, durationSec)}
                    onChange={(e) => setDurationSec(parseFloat(e.target.value))}
                    className="studio-slider w-full"
                  />
                  <div className="flex items-center gap-1.5">
                    {[2, 3.5, 4.5, 6, 8].map((sec) => (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setDurationSec(sec)}
                        className={`flex-1 min-h-[28px] rounded-lg text-[11px] font-mono-tabular font-medium cursor-pointer border ${
                          Math.abs(durationSec - sec) < 0.05
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {sec}s
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2.5 pb-4 border-b border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Gắn hiệu ứng vào mẫu Title &amp; chạy thử trực tiếp
                    </span>
                    {hasAnyTitleAnim && (
                      <button
                        type="button"
                        onClick={() => {
                          if (isPreviewPlayingAnim) setIsPreviewPlayingAnim(false);
                          else {
                            setPreviewAnimTimeSec(0);
                            setIsPreviewPlayingAnim(true);
                          }
                        }}
                        className={`min-h-[28px] px-2 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                          isPreviewPlayingAnim
                            ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                            : 'bg-[#0B0C0E] text-[#E8C587] border-[#D4A359]/45'
                        }`}
                      >
                        {isPreviewPlayingAnim ? (
                          <>
                            <Square className="w-3 h-3" />
                            <span>Dừng</span>
                          </>
                        ) : (
                          <>
                            <Play className="w-3 h-3" />
                            <span>Chạy thử Canvas</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                  <TitleAnimationPicker
                    title="Hiệu ứng Animation chung cả cụm"
                    theme="dark"
                    allowNone
                    columns={2}
                    pageSize={6}
                    showTimingControls
                    value={titleAnimation?.preset ?? 'none'}
                    animationConfig={titleAnimation}
                    previewText={lowerThird.lines[0]?.text || 'LOWER-THIRD'}
                    onChangePreset={(preset) => {
                      pushUndoSnapshot();
                      if (preset === 'none') {
                        setTitleAnimation(undefined);
                        setIsPreviewPlayingAnim(false);
                      } else {
                        setTitleAnimation(getTitleAnimationPresetConfig(preset));
                        setPreviewAnimTimeSec(0);
                        setIsPreviewPlayingAnim(true);
                      }
                    }}
                    onChangeTiming={(patch) => {
                      if (!titleAnimation || titleAnimation.preset === 'none') return;
                      setTitleAnimation({
                        ...titleAnimation,
                        ...patch,
                      });
                    }}
                  />
                </div>

                <div className="space-y-2.5 pb-4 border-b border-white/10">
                  <div className="text-xs font-display font-bold text-[#F5F5F7]">
                    Tỷ lệ cụm &amp; Vị trí chèn mặc định
                  </div>
                  <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    Khi lưu hoặc chèn vào Timeline, bạn vẫn có thể kéo, phóng to/thu nhỏ và chỉnh lại cụm trực tiếp trên video.
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot();
                        setLowerThird((prev) => scaleLowerThirdConfig(prev, 0.9));
                      }}
                      className="flex-1 min-h-[32px] rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-medium text-[#E5E7EB] cursor-pointer"
                    >
                      Thu nhỏ cụm (-10%)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndoSnapshot();
                        setLowerThird((prev) => scaleLowerThirdConfig(prev, 1.1));
                      }}
                      className="flex-1 min-h-[32px] rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-medium text-[#E5E7EB] cursor-pointer"
                    >
                      Phóng to cụm (+10%)
                    </button>
                  </div>

                  <div className="space-y-1">
                    <span className="text-[11px] text-[#9CA3AF] block">
                      Điểm đặt mặc định khi chèn
                    </span>
                    <div className="grid grid-cols-3 gap-1">
                      {[
                        { label: 'Trên-T', x: 26, y: 16 },
                        { label: 'Trên-G', x: 50, y: 16 },
                        { label: 'Giữa', x: 50, y: 50 },
                        { label: 'Dưới-T', x: 32, y: 82 },
                        { label: 'Dưới-G', x: 50, y: 82 },
                        { label: 'Dưới-P', x: 68, y: 82 },
                      ].map((anchor) => {
                        const active =
                          Math.abs(posX - anchor.x) <= 6 && Math.abs(posY - anchor.y) <= 6;
                        return (
                          <button
                            key={anchor.label}
                            type="button"
                            onClick={() => {
                              setPosX(anchor.x);
                              setPosY(anchor.y);
                            }}
                            className={`min-h-[30px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                              active
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                            }`}
                          >
                            {anchor.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-display font-bold text-[#F5F5F7]">
                      Xuất sang Title Template
                    </span>
                    <button
                      type="button"
                      onClick={() => setTemplatesModalOpen(true)}
                      className="text-[11px] font-semibold text-[#D4A359] hover:text-[#E8C587] cursor-pointer"
                    >
                      Quản lý ({titleTemplates.length})
                    </button>
                  </div>

                  <input
                    type="text"
                    value={exportName}
                    onChange={(e) => setExportName(e.target.value)}
                    placeholder="Tên mẫu Title..."
                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:border-[#D4A359] focus:outline-none"
                  />

                  <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#0B0C0E] border border-white/10">
                    {(
                      [
                        { id: 'free', label: 'Gói Free' },
                        { id: 'pro', label: 'Gói Pro' },
                      ] as const
                    ).map((tierOpt) => (
                      <button
                        key={tierOpt.id}
                        type="button"
                        onClick={() => setExportTier(tierOpt.id)}
                        className={`min-h-[30px] rounded-lg text-[11px] font-bold cursor-pointer ${
                          exportTier === tierOpt.id
                            ? tierOpt.id === 'pro'
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                            : 'text-[#9CA3AF]'
                        }`}
                      >
                        {tierOpt.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={busyExport}
                      onClick={() => void handleExportTitleTemplate(false)}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/45 text-[11px] font-semibold text-[#E8C587] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Lưu kho mẫu</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadTitleTemplateJson()}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-semibold text-[#E5E7EB] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Xuất .json</span>
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Sticky Footer */}
          <div className="px-3.5 py-2.5 border-t border-white/10 bg-[#111317] flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleResetToDefault}
              className="min-h-[38px] px-3 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Mặc định</span>
            </button>
            <button
              type="button"
              disabled={busyExport}
              onClick={() => void handleExportTitleTemplate(false)}
              className="min-h-[38px] px-3 rounded-xl bg-emerald-500/18 hover:bg-emerald-500/28 border border-emerald-400/40 text-xs font-bold text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất mẫu</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onInsertTextComponentToTimeline(
                  buildCurrentTextConfig(),
                  durationSec,
                  lowerThird.lines[0]?.text.slice(0, 32) || 'Lower-Third Title'
                )
              }
              className="flex-1 min-h-[38px] px-3.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Chèn Timeline</span>
            </button>
          </div>
        </aside>
      </div>

      {/* EXPORT TITLE TEMPLATE & PRO/FREE PERMISSIONS MODAL */}
      {templatesModalOpen && (
        <div
          className="fixed inset-0 z-[80] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => setTemplatesModalOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] bg-[#14161B] border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <Crown className="w-4 h-4 text-[#D4A359] shrink-0" />
                <div className="min-w-0">
                  <h3 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                    Xuất Title Template &amp; Phân quyền Free / Pro
                  </h3>
                  <p className="text-[11px] text-[#9CA3AF] truncate">
                    Xuất mẫu thiết kế sang mục Title Template của người dùng và quản lý quyền sử dụng
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTemplatesModalOpen(false)}
                className="w-8 h-8 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-[#D4A359]/35 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                    <Crown className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Cấp quyền dùng mẫu Title Pro cho người dùng</span>
                  </div>
                  <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                    {accessConfig.userHasProAccess
                      ? 'Đang BẬT: Người dùng dùng được cả mẫu Free và mẫu Pro.'
                      : 'Đang TẮT: Người dùng chỉ dùng được mẫu Free.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateAccessConfig({
                      userHasProAccess: !accessConfig.userHasProAccess,
                    })
                  }
                  className={`min-h-[36px] px-3 rounded-lg text-[11px] font-bold flex items-center gap-1.5 cursor-pointer shrink-0 ${
                    accessConfig.userHasProAccess
                      ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                      : 'bg-[#181B22] border border-white/15 text-[#9CA3AF]'
                  }`}
                >
                  {accessConfig.userHasProAccess ? (
                    <>
                      <Unlock className="w-3.5 h-3.5" />
                      <span>Đã cấp Pro</span>
                    </>
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>Chỉ Free</span>
                    </>
                  )}
                </button>
              </div>

              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                <div className="font-semibold text-[#E5E7EB]">
                  Xuất thiết kế hiện tại thành Title Template
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={exportName}
                    onChange={(e) => setExportName(e.target.value)}
                    placeholder="Tên mẫu Title..."
                    className="sm:col-span-2 min-h-[38px] px-3 rounded-xl bg-[#14161B] border border-white/12 text-xs text-[#F5F5F7] focus:border-[#D4A359] focus:outline-none"
                  />
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-[#14161B] border border-white/10">
                    {(
                      [
                        { id: 'free', label: 'Free' },
                        { id: 'pro', label: 'Pro' },
                      ] as const
                    ).map((tierOpt) => (
                      <button
                        key={tierOpt.id}
                        type="button"
                        onClick={() => setExportTier(tierOpt.id)}
                        className={`min-h-[32px] rounded-lg text-[11px] font-bold cursor-pointer ${
                          exportTier === tierOpt.id
                            ? tierOpt.id === 'pro'
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                            : 'text-[#9CA3AF]'
                        }`}
                      >
                        {tierOpt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="flex items-center gap-2 text-[11px] text-[#D1D5DB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={exportEnabled}
                      onChange={(e) => setExportEnabled(e.target.checked)}
                    />
                    <span>Hiển thị ngay cho người dùng sử dụng</span>
                  </label>

                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      ref={jsonImportInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleImportTitleTemplateJson}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => jsonImportInputRef.current?.click()}
                      className="min-h-[36px] px-3 rounded-xl bg-[#181B22] hover:bg-[#222630] border border-white/12 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Nhập .json</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownloadTitleTemplateJson()}
                      className="min-h-[36px] px-3 rounded-xl bg-[#181B22] hover:bg-[#222630] border border-white/12 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Xuất .json</span>
                    </button>
                    {editingTemplateId && (
                      <button
                        type="button"
                        disabled={busyExport}
                        onClick={() => void handleExportTitleTemplate(true)}
                        className="min-h-[36px] px-3 rounded-xl bg-[#1E222B] hover:bg-[#282D38] border border-white/12 text-xs font-semibold text-[#F5F5F7] cursor-pointer"
                      >
                        Cập nhật mẫu đang mở
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={busyExport}
                      onClick={() => void handleExportTitleTemplate(false)}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Xuất Title Template</span>
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#E5E7EB]">
                    Danh sách Title Template ({titleTemplates.length})
                  </span>
                  <div className="flex items-center gap-1 text-[11px]">
                    {(
                      [
                        { id: 'all', label: 'Tất cả' },
                        { id: 'free', label: 'Free' },
                        { id: 'pro', label: 'Pro' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTemplateFilter(f.id)}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                          templateFilter === f.id
                            ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                            : 'bg-[#0B0C0E] text-[#9CA3AF]'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {filteredTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold text-[#F5F5F7] truncate">{tpl.name}</div>
                          <div className="text-[10px] text-[#9CA3AF] truncate mt-0.5">
                            {tpl.textConfig.lowerThird?.lines[0]?.text || tpl.textConfig.text}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              void onSaveTitleTemplate({
                                ...tpl,
                                tier: tpl.tier === 'pro' ? 'free' : 'pro',
                              })
                            }
                            className={`min-h-[24px] px-2 rounded text-[10px] font-bold cursor-pointer ${
                              tpl.tier === 'pro'
                                ? 'bg-[#D4A359] text-[#0B0C0E]'
                                : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                            }`}
                          >
                            {tpl.tier === 'pro' ? 'PRO' : 'FREE'}
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void onSaveTitleTemplate({
                                ...tpl,
                                enabled: !tpl.enabled,
                              })
                            }
                            title={tpl.enabled ? 'Đang bật cho người dùng' : 'Đang ẩn'}
                            className={`w-6 h-6 rounded border flex items-center justify-center cursor-pointer ${
                              tpl.enabled
                                ? 'bg-[#181B22] border-white/15 text-[#E5E7EB]'
                                : 'bg-red-500/15 border-red-500/35 text-red-300'
                            }`}
                          >
                            {tpl.enabled ? (
                              <Eye className="w-3 h-3" />
                            ) : (
                              <EyeOff className="w-3 h-3" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleLoadSavedTitleTemplate(tpl)}
                          className="flex-1 min-h-[30px] px-2 rounded-lg bg-[#181B22] hover:bg-[#222630] border border-white/10 text-[11px] text-[#E5E7EB] cursor-pointer"
                        >
                          Mở lên Canvas
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadTitleTemplateJson(tpl)}
                          title="Xuất file mẫu text (.json)"
                          className="w-8 h-[30px] rounded-lg bg-[#181B22] hover:bg-[#222630] border border-white/10 text-[#D4A359] flex items-center justify-center cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (editingTemplateId === tpl.id) setEditingTemplateId(null);
                            void onDeleteTitleTemplate(tpl.id);
                          }}
                          className="w-8 h-[30px] rounded-lg bg-[#181B22] hover:bg-red-500/20 border border-white/10 text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
