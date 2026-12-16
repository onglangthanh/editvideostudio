import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  BedDouble,
  Briefcase,
  Building2,
  Calendar,
  Check,
  ClipboardList,
  Clock,
  DoorOpen,
  Factory,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Globe,
  Handshake,
  Home,
  Image as ImageIcon,
  KeyRound,
  Lamp,
  Layers,
  Lock,
  Mail,
  MapPin,
  Package,
  Paperclip,
  Phone,
  Play,
  Printer,
  QrCode,
  RotateCw,
  ShieldCheck,
  Sofa,
  Sparkles,
  Star,
  Store,
  Tag,
  Trees,
  TrendingUp,
  Truck,
  Users,
  Warehouse,
  Wrench,
  X,
} from 'lucide-react';
import { LowerThirdIconId } from '../types/studio';
import {
  BrandAssetItem,
  SplashDesignElement,
  SplashDeviceMode,
  StartupSplashConfig,
  resolveSplashElementsForDevice,
} from '../types/template';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';

export type SplashHandleMode =
  | 'move'
  | 'resize_nw'
  | 'resize_ne'
  | 'resize_sw'
  | 'resize_se'
  | 'resize_e'
  | 'resize_w'
  | 'rotate';

interface StartupSplashOverlayProps {
  config: StartupSplashConfig;
  brandAssets: BrandAssetItem[];
  onComplete: () => void;
  /** When true, renders statically inside a preview/designer container without locking full viewport */
  embedded?: boolean;
  /** Explicit simulated device mode ('desktop' 16:9 | 'tablet' 4:3 | 'mobile' 9:16). Auto-detected when omitted. */
  deviceMode?: SplashDeviceMode;
  /** True when launched from Admin's "Xem thử" button */
  isTestPreview?: boolean;
  /** Interactive free-form editing mode inside Admin Designer */
  interactive?: boolean;
  showSelectionHandles?: boolean;
  selectedElementId?: string | null;
  editingElementId?: string | null;
  snapGuides?: { x: boolean; y: boolean };
  onSelectElement?: (id: string | null) => void;
  onStartInlineEdit?: (id: string) => void;
  onCommitInlineEdit?: (id: string, nextText: string) => void;
  onCancelInlineEdit?: () => void;
  onElementPointerDown?: (
    element: SplashDesignElement,
    mode: SplashHandleMode,
    e: React.PointerEvent
  ) => void;
  onStageRef?: (el: HTMLDivElement | null) => void;
}

function hexToRgba(hex: string | undefined, alpha: number): string {
  const clean = (hex || '#000000').replace('#', '').trim();
  const a = Math.min(1, Math.max(0, alpha));
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16) || 0;
    const g = parseInt(clean[1] + clean[1], 16) || 0;
    const b = parseInt(clean[2] + clean[2], 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16) || 0;
    const g = parseInt(clean.slice(2, 4), 16) || 0;
    const b = parseInt(clean.slice(4, 6), 16) || 0;
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  return `rgba(0, 0, 0, ${a})`;
}

export function renderSplashVectorIcon(
  id: LowerThirdIconId | undefined,
  className = 'w-6 h-6',
  style?: React.CSSProperties
) {
  switch (id) {
    case 'building':
      return <Building2 className={className} style={style} />;
    case 'shield':
      return <ShieldCheck className={className} style={style} />;
    case 'star':
      return <Star className={className} style={style} />;
    case 'phone':
      return <Phone className={className} style={style} />;
    case 'map_pin':
      return <MapPin className={className} style={style} />;
    case 'layers':
      return <Layers className={className} style={style} />;
    case 'sparkles':
      return <Sparkles className={className} style={style} />;
    case 'check':
      return <Check className={className} style={style} />;
    case 'play':
      return <Play className={className} style={style} />;
    case 'flame':
      return <Flame className={className} style={style} />;
    case 'tag':
      return <Tag className={className} style={style} />;
    case 'briefcase':
      return <Briefcase className={className} style={style} />;
    case 'file_text':
      return <FileText className={className} style={style} />;
    case 'clipboard':
      return <ClipboardList className={className} style={style} />;
    case 'calendar':
      return <Calendar className={className} style={style} />;
    case 'mail':
      return <Mail className={className} style={style} />;
    case 'printer':
      return <Printer className={className} style={style} />;
    case 'folder':
      return <FolderOpen className={className} style={style} />;
    case 'paperclip':
      return <Paperclip className={className} style={style} />;
    case 'home':
      return <Home className={className} style={style} />;
    case 'sofa':
      return <Sofa className={className} style={style} />;
    case 'bed':
      return <BedDouble className={className} style={style} />;
    case 'key':
      return <KeyRound className={className} style={style} />;
    case 'lamp':
      return <Lamp className={className} style={style} />;
    case 'trees':
      return <Trees className={className} style={style} />;
    case 'door':
      return <DoorOpen className={className} style={style} />;
    case 'factory':
      return <Factory className={className} style={style} />;
    case 'warehouse':
      return <Warehouse className={className} style={style} />;
    case 'store':
      return <Store className={className} style={style} />;
    case 'handshake':
      return <Handshake className={className} style={style} />;
    case 'trending_up':
      return <TrendingUp className={className} style={style} />;
    case 'truck':
      return <Truck className={className} style={style} />;
    case 'package':
      return <Package className={className} style={style} />;
    case 'users':
      return <Users className={className} style={style} />;
    case 'globe':
      return <Globe className={className} style={style} />;
    case 'clock':
      return <Clock className={className} style={style} />;
    case 'wrench':
      return <Wrench className={className} style={style} />;
    case 'qr_code':
      return <QrCode className={className} style={style} />;
    case 'award':
    default:
      return <Award className={className} style={style} />;
  }
}

export const StartupSplashOverlay: React.FC<StartupSplashOverlayProps> = ({
  config,
  brandAssets,
  onComplete,
  embedded = false,
  deviceMode,
  isTestPreview = false,
  interactive = false,
  showSelectionHandles = true,
  selectedElementId = null,
  editingElementId = null,
  snapGuides,
  onSelectElement,
  onStartInlineEdit,
  onCommitInlineEdit,
  onCancelInlineEdit,
  onElementPointerDown,
  onStageRef,
}) => {
  const durationMs = Math.max(1000, Math.round(config.durationSec * 1000));
  const [elapsedMs, setElapsedMs] = useState(0);
  const [exiting, setExiting] = useState(false);
  const [mediaError, setMediaError] = useState(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>(() => {
    if (!embedded && typeof window !== 'undefined') {
      return { w: window.innerWidth, h: window.innerHeight };
    }
    return { w: 1280, h: 720 };
  });
  const [inlineDraft, setInlineDraft] = useState('');
  const [, setFontTick] = useState(0);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const inlineRef = useRef<HTMLTextAreaElement | null>(null);
  const completedRef = useRef(false);
  const durationMsRef = useRef(durationMs);
  durationMsRef.current = durationMs;
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    return subscribeBrandFonts(() => setFontTick((v) => v + 1));
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (w > 0 && h > 0) {
        setStageSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const selectedBgMedia = useMemo(() => {
    if (config.mediaKind === 'none' || !config.mediaBrandAssetId) return null;
    const found = brandAssets.find((a) => a.id === config.mediaBrandAssetId);
    if (!found) return null;
    if (config.mediaKind === 'image' && found.mediaType !== 'image') return null;
    if (config.mediaKind === 'video' && found.mediaType !== 'video') return null;
    return found;
  }, [config.mediaKind, config.mediaBrandAssetId, brandAssets]);

  useEffect(() => {
    setMediaError(false);
  }, [selectedBgMedia?.id, selectedBgMedia?.objectUrl, config.mediaKind]);

  useEffect(() => {
    if (embedded) {
      setElapsedMs(0);
      setExiting(false);
      return;
    }

    completedRef.current = false;
    setElapsedMs(0);
    setExiting(false);

    const startTs = performance.now();
    let rafId = 0;
    let fadeTimer: number | undefined;

    const triggerFinish = () => {
      if (completedRef.current) return;
      completedRef.current = true;
      setExiting(true);
      fadeTimer = window.setTimeout(() => {
        onCompleteRef.current();
      }, 320);
    };

    const tick = (now: number) => {
      const targetDuration = durationMsRef.current;
      const elapsed = now - startTs;
      setElapsedMs(Math.min(targetDuration, elapsed));
      if (elapsed >= targetDuration) {
        triggerFinish();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(rafId);
      if (fadeTimer !== undefined) window.clearTimeout(fadeTimer);
    };
  }, [embedded]);

  const handleSkipNow = () => {
    if (embedded) return;
    if (completedRef.current) return;
    completedRef.current = true;
    setExiting(true);
    window.setTimeout(() => {
      onCompleteRef.current();
    }, 320);
  };

  const handleSkipNowRef = useRef(handleSkipNow);
  handleSkipNowRef.current = handleSkipNow;

  useEffect(() => {
    if (!isTestPreview || embedded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleSkipNowRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isTestPreview, embedded]);

  useEffect(() => {
    if (!editingElementId) return;
    const target = (config.elements ?? []).find((el) => el.id === editingElementId);
    setInlineDraft(target?.text ?? '');
    const timer = window.setTimeout(() => {
      inlineRef.current?.focus();
      inlineRef.current?.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [editingElementId, config.elements]);

  const activeDevice: SplashDeviceMode = useMemo(() => {
    if (deviceMode) return deviceMode;
    if (stageSize.w < 640 || stageSize.h > stageSize.w * 1.12) return 'mobile';
    if (stageSize.w < 1024) return 'tablet';
    return 'desktop';
  }, [deviceMode, stageSize.w, stageSize.h]);

  // Proportional responsive scale per logical device reference width
  const uiScale = useMemo(() => {
    if (activeDevice === 'mobile') {
      return Math.max(0.28, Math.min(1.25, stageSize.w / 540));
    }
    if (activeDevice === 'tablet') {
      return Math.max(0.28, Math.min(1.25, stageSize.w / 1024));
    }
    return Math.max(0.28, Math.min(1.3, stageSize.w / 1280));
  }, [activeDevice, stageSize.w]);

  const progress = embedded
    ? 0.42
    : Math.min(1, Math.max(0, elapsedMs / durationMs));
  const remainingSec = embedded
    ? config.durationSec
    : Math.max(0, (durationMs - elapsedMs) / 1000);

  const hasBgMedia = Boolean(selectedBgMedia?.objectUrl) && !mediaError;
  const fitClass = config.mediaFit === 'contain' ? 'object-contain' : 'object-cover';
  const scrimAlpha = config.scrimOpacity ?? 0.55;
  const elements = useMemo(
    () => resolveSplashElementsForDevice(config, activeDevice),
    [config, activeDevice]
  );
  const hasVisibleSkipBtn = elements.some(
    (el) => el.visible && el.kind === 'skip_button'
  );

  const bgGradient = config.bgColorEnd
    ? `linear-gradient(145deg, ${config.bgColor} 0%, ${config.bgColorEnd} 100%)`
    : config.bgColor;

  const renderElementContent = (el: SplashDesignElement) => {
    const isEditingThis = interactive && editingElementId === el.id;

    if (el.kind === 'shape') {
      const styleMode = el.shapeStyle || 'rounded';
      const radius =
        styleMode === 'circle'
          ? '9999px'
          : styleMode === 'rect'
          ? '0px'
          : styleMode === 'line'
          ? '9999px'
          : `${Math.round((el.borderRadius ?? 16) * uiScale)}px`;
      const bg = el.bgColorEnd
        ? `linear-gradient(135deg, ${hexToRgba(el.bgColor, el.bgOpacity ?? 0.9)} 0%, ${hexToRgba(
            el.bgColorEnd,
            el.bgOpacity ?? 0.9
          )} 100%)`
        : hexToRgba(el.bgColor, el.bgOpacity ?? 0.9);
      const borderWidth = el.borderWidth ?? 0;

      return (
        <div
          className="w-full h-full"
          style={{
            background: bg,
            borderRadius: radius,
            border:
              borderWidth > 0
                ? `${Math.max(1, Math.round(borderWidth * uiScale))}px solid ${
                    el.borderColor || '#FFFFFF'
                  }`
                : undefined,
            backdropFilter:
              el.blurPx && el.blurPx > 0
                ? `blur(${Math.max(1, Math.round(el.blurPx * uiScale))}px)`
                : undefined,
            boxShadow: el.shadow
              ? '0 24px 55px -16px rgba(0,0,0,0.65)'
              : undefined,
          }}
        />
      );
    }

    if (el.kind === 'image') {
      const asset = el.brandAssetId
        ? brandAssets.find((a) => a.id === el.brandAssetId)
        : undefined;
      const src = asset?.objectUrl || el.imageDataUrl;
      const borderWidth = el.borderWidth ?? 0;
      const radius = `${Math.round((el.borderRadius ?? 12) * uiScale)}px`;

      return (
        <div
          className="w-full h-full overflow-hidden flex items-center justify-center"
          style={{
            borderRadius: radius,
            border:
              borderWidth > 0
                ? `${Math.max(1, Math.round(borderWidth * uiScale))}px solid ${
                    el.borderColor || '#FFFFFF'
                  }`
                : undefined,
            backgroundColor:
              (el.bgOpacity ?? 0) > 0
                ? hexToRgba(el.bgColor, el.bgOpacity ?? 0)
                : undefined,
            boxShadow: el.shadow
              ? '0 20px 44px -12px rgba(0,0,0,0.6)'
              : undefined,
          }}
        >
          {src ? (
            <img
              src={src}
              alt={el.name || 'Splash image'}
              referrerPolicy="no-referrer"
              draggable={false}
              className={`w-full h-full pointer-events-none ${
                el.objectFit === 'cover' ? 'object-cover' : 'object-contain'
              }`}
            />
          ) : (
            <div className="w-full h-full border border-dashed border-white/25 bg-black/30 flex flex-col items-center justify-center gap-1 p-2 text-center">
              <ImageIcon className="w-5 h-5 text-[#D4A359]" />
              <span className="text-[10px] text-white/70 truncate max-w-full">
                Chưa chọn ảnh
              </span>
            </div>
          )}
        </div>
      );
    }

    if (el.kind === 'icon') {
      const hasBg = (el.bgOpacity ?? 0) > 0;
      const borderWidth = el.borderWidth ?? 0;
      const iconPx = Math.max(14, Math.round((el.fontSize ?? 44) * uiScale));
      return (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{
            backgroundColor: hasBg
              ? hexToRgba(el.bgColor, el.bgOpacity ?? 0.2)
              : undefined,
            borderRadius: `${Math.round((el.borderRadius ?? 16) * uiScale)}px`,
            border:
              borderWidth > 0
                ? `${Math.max(1, Math.round(borderWidth * uiScale))}px solid ${
                    el.borderColor || el.color || '#D4A359'
                  }`
                : undefined,
            boxShadow: el.shadow ? '0 12px 28px rgba(0,0,0,0.45)' : undefined,
          }}
        >
          {renderSplashVectorIcon(el.iconId, undefined, {
            width: iconPx,
            height: iconPx,
            color: el.color || config.accentColor,
          })}
        </div>
      );
    }

    if (el.kind === 'progress') {
      const fontSize = Math.max(9, Math.round((el.fontSize ?? 13) * uiScale));
      const barColor = el.bgColor || config.accentColor;
      return (
        <div className="w-full space-y-1.5">
          {isEditingThis ? (
            <textarea
              ref={inlineRef}
              value={inlineDraft}
              rows={1}
              onChange={(e) => setInlineDraft(e.target.value)}
              onBlur={() => onCommitInlineEdit?.(el.id, inlineDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onCommitInlineEdit?.(el.id, inlineDraft);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelInlineEdit?.();
                }
              }}
              className="w-full bg-black/75 border border-[#D4A359] rounded px-1.5 py-0.5 text-white focus:outline-none resize-none"
              style={{ fontSize, fontFamily: el.fontFamily || 'Be Vietnam Pro' }}
            />
          ) : (
            <div
              className="flex items-center justify-between gap-2"
              style={{
                fontSize,
                fontFamily: el.fontFamily || 'Be Vietnam Pro',
                fontWeight: el.fontWeight || '500',
                color: el.color || config.textColor,
              }}
            >
              <span className="truncate opacity-80">
                {el.text || 'Đang chuẩn bị không gian làm việc...'}
              </span>
              <span
                className="font-mono-tabular font-semibold shrink-0"
                style={{ color: barColor }}
              >
                {remainingSec.toFixed(1)}s
              </span>
            </div>
          )}
          <div
            className="w-full rounded-full overflow-hidden"
            style={{
              height: Math.max(4, Math.round(6 * uiScale)),
              backgroundColor: 'rgba(255,255,255,0.14)',
            }}
          >
            <div
              className="h-full origin-left transition-none"
              style={{
                backgroundColor: barColor,
                transform: `scaleX(${progress})`,
              }}
            />
          </div>
        </div>
      );
    }

    if (el.kind === 'skip_button') {
      const fontSize = Math.max(10, Math.round((el.fontSize ?? 13) * uiScale));
      const padX = Math.max(8, Math.round((el.paddingX ?? 18) * uiScale));
      const padY = Math.max(5, Math.round((el.paddingY ?? 9) * uiScale));
      const borderWidth = el.borderWidth ?? 1;
      const radius = `${Math.round((el.borderRadius ?? 12) * uiScale)}px`;

      return (
        <div className="w-full flex items-center justify-center">
          {isEditingThis ? (
            <textarea
              ref={inlineRef}
              value={inlineDraft}
              rows={1}
              onChange={(e) => setInlineDraft(e.target.value)}
              onBlur={() => onCommitInlineEdit?.(el.id, inlineDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  onCommitInlineEdit?.(el.id, inlineDraft);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  onCancelInlineEdit?.();
                }
              }}
              className="w-full bg-black/80 border border-[#D4A359] rounded px-2 py-1 text-center text-white focus:outline-none resize-none"
              style={{ fontSize, fontFamily: el.fontFamily || 'Be Vietnam Pro' }}
            />
          ) : (
            <button
              type="button"
              onClick={(e) => {
                if (interactive) {
                  e.preventDefault();
                  return;
                }
                handleSkipNow();
              }}
              className="w-full flex items-center justify-center gap-1.5 font-semibold cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap"
              style={{
                fontSize,
                fontFamily: el.fontFamily || 'Be Vietnam Pro',
                fontWeight: el.fontWeight || '600',
                color: el.color || '#F5F5F7',
                backgroundColor: hexToRgba(el.bgColor || '#1B1E25', el.bgOpacity ?? 0.85),
                borderRadius: radius,
                border:
                  borderWidth > 0
                    ? `${Math.max(1, Math.round(borderWidth * uiScale))}px solid ${
                        hexToRgba(el.borderColor || '#FFFFFF', 0.25)
                      }`
                    : undefined,
                padding: `${padY}px ${padX}px`,
                boxShadow: el.shadow ? '0 10px 24px rgba(0,0,0,0.45)' : undefined,
              }}
            >
              <span className="truncate">
                {isTestPreview && !embedded
                  ? 'Đóng xem thử'
                  : el.text || 'Vào màn hình chính'}
              </span>
              <ArrowRight
                style={{
                  width: Math.max(10, Math.round(14 * uiScale)),
                  height: Math.max(10, Math.round(14 * uiScale)),
                  color: config.accentColor,
                }}
              />
            </button>
          )}
        </div>
      );
    }

    // Default: 'text' element
    const fontSize = Math.max(10, Math.round((el.fontSize ?? 28) * uiScale));
    const padX = (el.bgOpacity ?? 0) > 0 || (el.borderWidth ?? 0) > 0
      ? Math.max(6, Math.round((el.paddingX ?? 14) * uiScale))
      : 0;
    const padY = (el.bgOpacity ?? 0) > 0 || (el.borderWidth ?? 0) > 0
      ? Math.max(4, Math.round((el.paddingY ?? 8) * uiScale))
      : 0;
    const borderWidth = el.borderWidth ?? 0;

    return (
      <div
        className="w-full"
        style={{
          backgroundColor:
            (el.bgOpacity ?? 0) > 0
              ? hexToRgba(el.bgColor, el.bgOpacity ?? 0)
              : undefined,
          borderRadius: `${Math.round((el.borderRadius ?? 10) * uiScale)}px`,
          border:
            borderWidth > 0
              ? `${Math.max(1, Math.round(borderWidth * uiScale))}px solid ${
                  el.borderColor || '#FFFFFF'
                }`
              : undefined,
          padding: `${padY}px ${padX}px`,
          backdropFilter:
            el.blurPx && el.blurPx > 0
              ? `blur(${Math.max(1, Math.round(el.blurPx * uiScale))}px)`
              : undefined,
        }}
      >
        {isEditingThis ? (
          <textarea
            ref={inlineRef}
            value={inlineDraft}
            rows={Math.max(1, Math.min(5, (inlineDraft.match(/\n/g)?.length ?? 0) + 1))}
            onChange={(e) => setInlineDraft(e.target.value)}
            onBlur={() => onCommitInlineEdit?.(el.id, inlineDraft)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                onCommitInlineEdit?.(el.id, inlineDraft);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                onCancelInlineEdit?.();
              }
            }}
            className="w-full bg-black/75 border border-[#D4A359] rounded px-1.5 py-0.5 focus:outline-none resize-none"
            style={{
              fontFamily: el.fontFamily || 'Be Vietnam Pro',
              fontSize,
              fontWeight: el.fontWeight || '600',
              textAlign: el.textAlign || 'center',
              letterSpacing: `${(el.letterSpacing ?? 0) * uiScale}px`,
              lineHeight: el.lineHeight ?? 1.25,
              textTransform: el.uppercase ? 'uppercase' : 'none',
              color: el.color || '#F5F5F7',
            }}
          />
        ) : (
          <div
            className="w-full whitespace-pre-wrap break-words"
            style={{
              fontFamily: el.fontFamily || 'Be Vietnam Pro',
              fontSize,
              fontWeight: el.fontWeight || '600',
              textAlign: el.textAlign || 'center',
              letterSpacing: `${(el.letterSpacing ?? 0) * uiScale}px`,
              lineHeight: el.lineHeight ?? 1.25,
              textTransform: el.uppercase ? 'uppercase' : 'none',
              color: el.color || '#F5F5F7',
              textShadow: el.shadow ? '0 3px 16px rgba(0,0,0,0.65)' : undefined,
            }}
          >
            {el.text || 'Nhấn đúp để nhập chữ'}
          </div>
        )}
      </div>
    );
  };

  const isFramedTest =
    !embedded && isTestPreview && Boolean(deviceMode) && deviceMode !== 'desktop';

  const stageBody = (
    <div
      ref={(node) => {
        stageRef.current = node;
        onStageRef?.(node);
      }}
      role={embedded ? undefined : 'dialog'}
      aria-label="Màn hình khởi động ứng dụng"
      onPointerDown={(e) => {
        if (interactive && e.target === e.currentTarget) {
          onSelectElement?.(null);
        }
      }}
      style={{ background: bgGradient }}
      className={`${
        embedded
          ? 'relative w-full h-full'
          : isFramedTest
          ? `relative rounded-2xl overflow-hidden border border-white/20 shadow-2xl ${
              deviceMode === 'mobile'
                ? 'h-[min(86vh,820px)] aspect-[9/16]'
                : 'w-[min(92vw,980px)] max-h-[86vh] aspect-[4/3]'
            }`
          : 'fixed inset-0 z-[120]'
      } overflow-hidden transition-opacity duration-300 select-none ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Background Media Layer (Image or Video) */}
      {hasBgMedia && selectedBgMedia ? (
        <>
          <div className="absolute inset-0 pointer-events-none">
            {config.mediaKind === 'video' ? (
              <video
                key={selectedBgMedia.objectUrl}
                src={selectedBgMedia.objectUrl}
                autoPlay
                muted
                loop
                playsInline
                onError={() => setMediaError(true)}
                style={{ opacity: config.mediaOpacity }}
                className={`w-full h-full ${fitClass}`}
              />
            ) : (
              <img
                src={selectedBgMedia.objectUrl}
                alt={config.title || 'Màn hình khởi động'}
                referrerPolicy="no-referrer"
                onError={() => setMediaError(true)}
                style={{ opacity: config.mediaOpacity }}
                className={`w-full h-full ${fitClass}`}
              />
            )}
          </div>
          {scrimAlpha > 0 && (
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                background: `linear-gradient(180deg, ${hexToRgba(
                  config.bgColor,
                  scrimAlpha * 0.72
                )} 0%, ${hexToRgba(config.bgColor, scrimAlpha)} 100%)`,
              }}
            />
          )}
        </>
      ) : (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            background: `radial-gradient(circle at 50% 25%, ${hexToRgba(
              config.accentColor,
              0.12
            )}, transparent 64%)`,
          }}
        />
      )}

      {/* Designer Snap Guides */}
      {interactive && snapGuides?.x && (
        <div className="absolute inset-y-0 left-1/2 w-px bg-[#D4A359]/80 pointer-events-none z-40" />
      )}
      {interactive && snapGuides?.y && (
        <div className="absolute inset-x-0 top-1/2 h-px bg-[#D4A359]/80 pointer-events-none z-40" />
      )}

      {/* Free-Form Positioned Design Elements — keyed by device to guarantee clean remount without layout overlap */}
      <div key={activeDevice} className="absolute inset-0 pointer-events-none">
      {elements.map((el, idx) => {
        if (!el.visible) return null;
        const isSelected = interactive && selectedElementId === el.id;
        const hasExplicitHeight =
          el.heightPct !== undefined &&
          (el.kind === 'shape' || el.kind === 'image' || el.kind === 'icon');

        return (
          <div
            key={el.id}
            style={{
              position: 'absolute',
              left: `${el.x}%`,
              top: `${el.y}%`,
              width: `${el.widthPct}%`,
              height: hasExplicitHeight ? `${el.heightPct}%` : undefined,
              transform: `translate(-50%, -50%) rotate(${el.rotation ?? 0}deg)`,
              opacity: el.opacity,
              zIndex: 10 + idx,
            }}
          onPointerDown={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectElement?.(el.id);
              if (editingElementId === el.id) return;
              onElementPointerDown?.(el, 'move', e);
            }}
            onDoubleClick={(e) => {
              if (!interactive || el.locked) return;
              if (
                el.kind === 'text' ||
                el.kind === 'progress' ||
                el.kind === 'skip_button'
              ) {
                e.stopPropagation();
                onStartInlineEdit?.(el.id);
              }
            }}
            className={`pointer-events-auto ${
              interactive
                ? `${el.locked ? 'cursor-not-allowed' : 'cursor-move'} group`
                : ''
            }`}
          >
            {renderElementContent(el)}

            {/* Hover Outline in Designer */}
            {interactive && !isSelected && (
              <div className="pointer-events-none absolute -inset-1 border border-transparent group-hover:border-white/35 rounded transition-colors" />
            )}

            {/* Selected Manipulation Handles in Designer */}
            {isSelected && showSelectionHandles && editingElementId !== el.id && (
              <>
                <div className="pointer-events-none absolute -inset-1 border-[1.5px] border-[#D4A359] rounded-sm shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" />

                {el.locked ? (
                  <div className="pointer-events-none absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-black/85 border border-[#D4A359]/50 text-[9px] font-medium text-[#E8C587] flex items-center gap-1 whitespace-nowrap">
                    <Lock className="w-2.5 h-2.5" />
                    <span>Đã khóa</span>
                  </div>
                ) : (
                  <>
                    {/* Rotation Handle */}
                    <button
                      type="button"
                      title="Xoay đối tượng"
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onElementPointerDown?.(el, 'rotate', e);
                      }}
                      className="absolute -top-7 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#14161B] border border-[#D4A359] text-[#D4A359] flex items-center justify-center cursor-grab shadow-md"
                    >
                      <RotateCw className="w-2.5 h-2.5" />
                    </button>
                    <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-px h-2 bg-[#D4A359]" />

                    {/* Left & Right Width Handles */}
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onElementPointerDown?.(el, 'resize_w', e);
                      }}
                      title="Kéo để chỉnh chiều rộng"
                      className="absolute top-1/2 -left-2 -translate-y-1/2 w-2.5 h-5 rounded-sm bg-[#F5F5F7] border border-[#D4A359] cursor-ew-resize shadow"
                    />
                    <div
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        onElementPointerDown?.(el, 'resize_e', e);
                      }}
                      title="Kéo để chỉnh chiều rộng"
                      className="absolute top-1/2 -right-2 -translate-y-1/2 w-2.5 h-5 rounded-sm bg-[#F5F5F7] border border-[#D4A359] cursor-ew-resize shadow"
                    />

                    {/* 4 Corner Handles */}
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
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onElementPointerDown?.(el, h.mode, e);
                        }}
                        title="Kéo để thay đổi kích thước"
                        className={`absolute w-3 h-3 rounded-sm bg-[#D4A359] border border-[#0B0C0E] shadow ${h.pos}`}
                      />
                    ))}
                  </>
                )}
              </>
            )}
          </div>
        );
      })}
      </div>

      {/* Fallback Escape Button when Admin previews fullscreen without a visible skip_button */}
      {!embedded && isTestPreview && !hasVisibleSkipBtn && (
        <button
          type="button"
          onClick={handleSkipNow}
          className="fixed top-4 right-4 z-50 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-black/70 hover:bg-black/90 border border-white/20 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
        >
          <X className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Đóng xem thử (Esc)</span>
        </button>
      )}

      {/* Optional Empty Hint inside Interactive Designer */}
      {interactive && elements.length === 0 && (
        <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-6">
          <div className="px-4 py-3 rounded-xl border border-dashed border-white/20 bg-black/45 text-center max-w-xs">
            <p className="text-xs font-semibold text-[#F5F5F7]">
              Khung thiết kế đang trống
            </p>
            <p className="text-[11px] text-[#9CA3AF] mt-1">
              Chọn đối tượng ở thanh bên dưới để thêm chữ, ảnh, khối màu hoặc áp dụng bố cục mẫu.
            </p>
          </div>
        </div>
      )}
    </div>
  );

  if (isFramedTest) {
    return (
      <div
        className="fixed inset-0 z-[120] bg-[#050608]/92 backdrop-blur-sm flex flex-col items-center justify-center p-4"
        onClick={(e) => {
          if (e.target === e.currentTarget) handleSkipNow();
        }}
      >
        <div className="mb-2.5 flex items-center gap-3 text-xs text-[#E5E7EB]">
          <span className="font-mono-tabular text-[#D4A359] font-semibold">
            {deviceMode === 'mobile' ? 'Mobile 9:16' : 'Tablet 4:3'}
          </span>
          <button
            type="button"
            onClick={handleSkipNow}
            className="min-h-[32px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Đóng xem thử (Esc)</span>
          </button>
        </div>
        {stageBody}
      </div>
    );
  }

  return stageBody;
};
