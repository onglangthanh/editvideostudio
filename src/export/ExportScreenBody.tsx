import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  RotateCw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  SplashHandleMode,
  renderSplashVectorIcon,
} from '../components/StartupSplashOverlay';
import { ResolutionCapabilityInfo } from '../render-engine/mediaEncoder';
import {
  EXPORT_RESOLUTION_SPECS,
  ExportResolutionPreset,
} from '../render-engine/types';
import { AspectRatio, ExportProgressState } from '../types/studio';
import {
  BrandAssetItem,
  ExportScreenConfig,
  ExportSetupBlockId,
  SplashDesignElement,
  SplashDeviceMode,
  resolveExportCustomElementsForDevice,
} from '../types/template';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import { formatFileSize } from '../utils/timecode';

export type ExportScreenBlockSelection = 'header' | ExportSetupBlockId | 'footer';

interface ExportScreenBodyProps {
  config: ExportScreenConfig;
  brandImageUrl?: string;
  setupBrandImageUrl?: string;
  brandAssets?: BrandAssetItem[];
  qualityLabel: string;
  resolutionText: string;
  durationText: string;
  status: ExportProgressState['status'];
  percent: number;
  engineStageLabel: string;
  elapsedSec: number;
  etaText: string;
  warningMessage?: string;
  errorMessage?: string;
  outputUrl?: string;
  outputBlobSize?: number;
  elapsedMs?: number;
  selectedResolution?: ExportResolutionPreset;
  resolutionCapabilities?: Record<ExportResolutionPreset, ResolutionCapabilityInfo> | null;
  onChangeResolution?: (resolution: ExportResolutionPreset) => void;
  aspectRatio?: AspectRatio;
  onChangeAspectRatio?: (ratio: AspectRatio) => void;
  onDownloadAgain?: () => void;
  recommendedLowerResolution?: ExportResolutionPreset;
  onRetryWithResolution?: (resolution: ExportResolutionPreset) => void;
  onStartExport?: () => void;
  onClose: () => void;
  onCancel?: () => void;
  onRetry?: () => void;
  previewMode?: boolean;

  // Interactive designer & free-form layer props
  deviceMode?: SplashDeviceMode;
  interactive?: boolean;
  showSelectionHandles?: boolean;
  selectedBlockId?: ExportScreenBlockSelection | null;
  selectedElementId?: string | null;
  editingElementId?: string | null;
  snapGuides?: { x: boolean; y: boolean };
  dropHighlight?: boolean;
  onSelectBlock?: (blockId: ExportScreenBlockSelection) => void;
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
  onStageDragOver?: (e: React.DragEvent<HTMLDivElement>) => void;
  onStageDragLeave?: (e: React.DragEvent<HTMLDivElement>) => void;
  onStageDrop?: (e: React.DragEvent<HTMLDivElement>) => void;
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

function formatSubtitleTemplate(
  tpl: string,
  qualityLabel: string,
  resolutionText: string,
  durationText: string
): string {
  return tpl
    .replace(/\{quality\}/g, qualityLabel)
    .replace(/\{resolution\}/g, resolutionText)
    .replace(/\{duration\}/g, durationText);
}

const RESOLUTION_ORDER: ExportResolutionPreset[] = ['720p', '1080p', '4k'];

export const ExportScreenBody: React.FC<ExportScreenBodyProps> = ({
  config,
  brandImageUrl,
  setupBrandImageUrl,
  brandAssets = [],
  qualityLabel,
  resolutionText,
  durationText,
  status,
  percent,
  engineStageLabel,
  elapsedSec,
  etaText,
  warningMessage,
  errorMessage,
  outputUrl,
  outputBlobSize,
  elapsedMs,
  selectedResolution,
  resolutionCapabilities,
  onChangeResolution,
  aspectRatio,
  onChangeAspectRatio,
  onDownloadAgain,
  recommendedLowerResolution,
  onRetryWithResolution,
  onStartExport,
  onClose,
  onCancel,
  onRetry,
  previewMode = false,
  deviceMode,
  interactive = false,
  showSelectionHandles = true,
  selectedBlockId = null,
  selectedElementId = null,
  editingElementId = null,
  snapGuides,
  dropHighlight = false,
  onSelectBlock,
  onSelectElement,
  onStartInlineEdit,
  onCommitInlineEdit,
  onCancelInlineEdit,
  onElementPointerDown,
  onStageRef,
  onStageDragOver,
  onStageDragLeave,
  onStageDrop,
}) => {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inlineRef = useRef<HTMLTextAreaElement | null>(null);
  const [cardWidth, setCardWidth] = useState<number>(490);
  const [inlineDraft, setInlineDraft] = useState('');
  const [, setFontTick] = useState(0);

  useEffect(() => {
    return subscribeBrandFonts(() => setFontTick((v) => v + 1));
  }, []);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (el.clientWidth > 0) {
        setCardWidth((prev) => (prev === el.clientWidth ? prev : el.clientWidth));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!editingElementId) return;
    const target = (config.customElements ?? []).find((el) => el.id === editingElementId);
    setInlineDraft(target?.text ?? '');
    const timer = window.setTimeout(() => {
      inlineRef.current?.focus();
      inlineRef.current?.select();
    }, 20);
    return () => window.clearTimeout(timer);
  }, [editingElementId, config.customElements]);

  const activeDevice: SplashDeviceMode = useMemo(() => {
    if (deviceMode) return deviceMode;
    if (typeof window !== 'undefined') {
      if (window.innerWidth < 640) return 'mobile';
      if (window.innerWidth < 1024) return 'tablet';
    }
    return 'desktop';
  }, [deviceMode]);

  const uiScale = useMemo(
    () => Math.max(0.55, Math.min(1.35, cardWidth / 490)),
    [cardWidth]
  );

  const isSetupScreen = status === 'idle';

  const customElements = useMemo(() => {
    const all = resolveExportCustomElementsForDevice(config, activeDevice);
    return all.filter((el) => {
      const scope = el.exportScreenScope ?? 'both';
      if (scope === 'both') return true;
      return isSetupScreen ? scope === 'setup' : scope === 'exporting';
    });
  }, [config, activeDevice, isSetupScreen]);

  const behindElements = useMemo(
    () => customElements.filter((el) => el.visible && el.layerPlacement === 'behind'),
    [customElements]
  );

  const frontElements = useMemo(
    () => customElements.filter((el) => el.visible && el.layerPlacement !== 'behind'),
    [customElements]
  );

  const isRunning =
    status === 'preparing' ||
    status === 'loading_ffmpeg' ||
    status === 'encoding' ||
    status === 'finalizing';

  const alignClass =
    config.textAlign === 'center'
      ? 'text-center items-center'
      : config.textAlign === 'right'
      ? 'text-right items-end'
      : 'text-left items-start';

  const justifyAlignClass =
    config.textAlign === 'center'
      ? 'justify-center'
      : config.textAlign === 'right'
      ? 'justify-end'
      : 'justify-start';

  const resolvedHeaderTitle = isSetupScreen
    ? config.setupHeaderTitle || config.headerTitle || 'Xuất Video MP4'
    : config.headerTitle || 'Xuất Video MP4';

  const resolvedHeaderSubtitleTpl = isSetupScreen
    ? config.setupHeaderSubtitle ?? config.headerSubtitle
    : config.headerSubtitle;

  const resolvedShowMetadata = isSetupScreen
    ? config.setupShowMetadataSummary
    : config.showMetadataSummary;

  const subtitleResolved = formatSubtitleTemplate(
    resolvedHeaderSubtitleTpl,
    qualityLabel,
    resolutionText,
    durationText
  );

  const activeStageText = (() => {
    if (status === 'done') return config.doneText || engineStageLabel;
    if (status === 'error' || status === 'cancelled') return engineStageLabel;
    if (status === 'idle') {
      return config.setupIdleStageText?.trim() || engineStageLabel;
    }
    if (status === 'preparing') {
      return config.preparingText.trim() || engineStageLabel;
    }
    return config.encodingText.trim() || engineStageLabel;
  })();

  const resolvedSetupBrandImageUrl = useMemo(() => {
    if (config.setupBrandAssetId) {
      const found = brandAssets.find((a) => a.id === config.setupBrandAssetId);
      if (found?.objectUrl) return found.objectUrl;
    }
    return setupBrandImageUrl ?? brandImageUrl;
  }, [config.setupBrandAssetId, brandAssets, setupBrandImageUrl, brandImageUrl]);

  const resolvedExportBrandImageUrl = useMemo(() => {
    if (config.waitingBrandAssetId) {
      const found = brandAssets.find((a) => a.id === config.waitingBrandAssetId);
      if (found?.objectUrl) return found.objectUrl;
    }
    return brandImageUrl;
  }, [config.waitingBrandAssetId, brandAssets, brandImageUrl]);

  const activeVisualImageUrl = isSetupScreen
    ? resolvedSetupBrandImageUrl
    : resolvedExportBrandImageUrl;

  const barFillColor =
    status === 'error'
      ? '#EF4444'
      : status === 'done'
      ? '#22C55E'
      : config.accentColor;

  const heightClass =
    config.progressThickness === 'sm'
      ? 'h-1.5'
      : config.progressThickness === 'lg'
      ? 'h-4'
      : 'h-2.5';

  const renderCustomElementContent = (el: SplashDesignElement) => {
    const isEditingThis = interactive && editingElementId === el.id;

    if (el.kind === 'shape') {
      const styleMode = el.shapeStyle || 'rounded';
      const radius =
        styleMode === 'circle' || styleMode === 'line'
          ? '9999px'
          : styleMode === 'rect'
          ? '0px'
          : `${Math.round((el.borderRadius ?? 14) * uiScale)}px`;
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
              ? '0 16px 36px -12px rgba(0,0,0,0.65)'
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
      const radius = `${Math.round((el.borderRadius ?? 10) * uiScale)}px`;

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
              ? '0 14px 32px -10px rgba(0,0,0,0.6)'
              : undefined,
          }}
        >
          {src ? (
            <img
              src={src}
              alt={el.name || 'Export screen image'}
              referrerPolicy="no-referrer"
              draggable={false}
              className={`w-full h-full pointer-events-none ${
                el.objectFit === 'cover' ? 'object-cover' : 'object-contain'
              }`}
            />
          ) : (
            <div className="w-full h-full border border-dashed border-white/25 bg-black/35 flex flex-col items-center justify-center gap-1 p-1.5 text-center">
              <ImageIcon className="w-4 h-4 text-[#D4A359]" />
              <span className="text-[9px] text-white/75 truncate max-w-full">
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
      const iconPx = Math.max(12, Math.round((el.fontSize ?? 32) * uiScale));
      return (
        <div
          className="w-full h-full flex items-center justify-center"
          style={{
            backgroundColor: hasBg
              ? hexToRgba(el.bgColor, el.bgOpacity ?? 0.2)
              : undefined,
            borderRadius: `${Math.round((el.borderRadius ?? 12) * uiScale)}px`,
            border:
              borderWidth > 0
                ? `${Math.max(1, Math.round(borderWidth * uiScale))}px solid ${
                    el.borderColor || el.color || config.accentColor
                  }`
                : undefined,
            boxShadow: el.shadow ? '0 10px 24px rgba(0,0,0,0.45)' : undefined,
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

    // Default: 'text'
    const fontSize = Math.max(10, Math.round((el.fontSize ?? 16) * uiScale));
    const padX =
      (el.bgOpacity ?? 0) > 0 || (el.borderWidth ?? 0) > 0
        ? Math.max(6, Math.round((el.paddingX ?? 10) * uiScale))
        : 0;
    const padY =
      (el.bgOpacity ?? 0) > 0 || (el.borderWidth ?? 0) > 0
        ? Math.max(3, Math.round((el.paddingY ?? 5) * uiScale))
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
          borderRadius: `${Math.round((el.borderRadius ?? 8) * uiScale)}px`,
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
            rows={Math.max(1, Math.min(4, (inlineDraft.match(/\n/g)?.length ?? 0) + 1))}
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
            className="w-full bg-black/80 border border-[#D4A359] rounded px-1.5 py-0.5 focus:outline-none resize-none"
            style={{
              fontFamily: el.fontFamily || 'Be Vietnam Pro',
              fontSize,
              fontWeight: el.fontWeight || '600',
              textAlign: el.textAlign || 'center',
              letterSpacing: `${(el.letterSpacing ?? 0) * uiScale}px`,
              lineHeight: el.lineHeight ?? 1.25,
              textTransform: el.uppercase ? 'uppercase' : 'none',
              color: el.color || config.textColor,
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
              color: el.color || config.textColor,
              textShadow: el.shadow ? '0 2px 12px rgba(0,0,0,0.65)' : undefined,
            }}
          >
            {el.text || 'Nhấn đúp để nhập chữ'}
          </div>
        )}
      </div>
    );
  };

  const renderCustomLayerPlane = (items: SplashDesignElement[], planeZ: number) => {
    if (items.length === 0) return null;
    return (
      <div
        className="absolute inset-0 pointer-events-none overflow-hidden"
        style={{ zIndex: planeZ }}
      >
        {items.map((el, idx) => {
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
                zIndex: idx + 1,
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
                if (el.kind === 'text') {
                  e.stopPropagation();
                  onStartInlineEdit?.(el.id);
                }
              }}
              className={
                interactive
                  ? `pointer-events-auto ${el.locked ? 'cursor-not-allowed' : 'cursor-move'} group`
                  : 'pointer-events-none'
              }
            >
              {renderCustomElementContent(el)}

              {interactive && !isSelected && (
                <div className="pointer-events-none absolute -inset-1 border border-transparent group-hover:border-white/40 rounded transition-colors" />
              )}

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
                      <button
                        type="button"
                        title="Xoay đối tượng"
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onElementPointerDown?.(el, 'rotate', e);
                        }}
                        className="absolute -top-6 left-1/2 -translate-x-1/2 w-5 h-5 rounded-full bg-[#14161B] border border-[#D4A359] text-[#D4A359] flex items-center justify-center cursor-grab shadow-md"
                      >
                        <RotateCw className="w-2.5 h-2.5" />
                      </button>
                      <div className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 w-px h-1.5 bg-[#D4A359]" />

                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onElementPointerDown?.(el, 'resize_w', e);
                        }}
                        title="Kéo chỉnh chiều rộng"
                        className="absolute top-1/2 -left-1.5 -translate-y-1/2 w-2 h-4 rounded-sm bg-[#F5F5F7] border border-[#D4A359] cursor-ew-resize shadow"
                      />
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onElementPointerDown?.(el, 'resize_e', e);
                        }}
                        title="Kéo chỉnh chiều rộng"
                        className="absolute top-1/2 -right-1.5 -translate-y-1/2 w-2 h-4 rounded-sm bg-[#F5F5F7] border border-[#D4A359] cursor-ew-resize shadow"
                      />

                      {(
                        [
                          { mode: 'resize_nw', pos: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                          { mode: 'resize_ne', pos: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                          { mode: 'resize_sw', pos: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                          { mode: 'resize_se', pos: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                        ] as const
                      ).map((h) => (
                        <div
                          key={h.mode}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            onElementPointerDown?.(el, h.mode, e);
                          }}
                          title="Kéo để thay đổi kích thước"
                          className={`absolute w-2.5 h-2.5 rounded-sm bg-[#D4A359] border border-[#0B0C0E] shadow ${h.pos}`}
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
    );
  };

  const blockSelectRing = (blockId: ExportScreenBlockSelection) => {
    if (!interactive) return '';
    const isSel = selectedElementId === null && selectedBlockId === blockId;
    return isSel
      ? 'ring-1 ring-[#D4A359]/80 ring-offset-0 rounded-xl transition-shadow cursor-pointer'
      : 'hover:ring-1 hover:ring-white/25 rounded-xl transition-shadow cursor-pointer';
  };

  const renderResolutionSelector = () => {
    const canShow =
      Boolean(selectedResolution) &&
      Boolean(onChangeResolution) &&
      (previewMode
        ? status === 'idle'
        : status === 'idle' || status === 'error' || status === 'cancelled' || status === 'done');

    if (!canShow || !selectedResolution || !onChangeResolution) {
      return null;
    }

    const activeCap = resolutionCapabilities?.[selectedResolution];
    const presetMeta: Record<
      ExportResolutionPreset,
      { label: string; desc: string }
    > = {
      '720p': {
        label: config.resolution720Label || EXPORT_RESOLUTION_SPECS['720p'].shortLabel,
        desc: config.resolution720Desc || '',
      },
      '1080p': {
        label: config.resolution1080Label || EXPORT_RESOLUTION_SPECS['1080p'].shortLabel,
        desc: config.resolution1080Desc || '',
      },
      '4k': {
        label: config.resolution4kLabel || EXPORT_RESOLUTION_SPECS['4k'].shortLabel,
        desc: config.resolution4kDesc || '',
      },
    };

    const isList = config.resolutionCardStyle === 'list';

    return (
      <div
        key="resolution_selector"
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          onSelectElement?.(null);
          onSelectBlock?.('resolution_selector');
        }}
        style={{ backgroundColor: config.cardBgColor }}
        className={`p-3 rounded-xl border border-white/10 space-y-2 ${blockSelectRing(
          'resolution_selector'
        )}`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold" style={{ color: config.textColor }}>
            {config.resolutionSectionTitle || 'Độ phân giải xuất'}
          </span>
          {config.resolutionShowDimensions && (
            <span
              className="text-[11px] font-mono-tabular"
              style={{ color: config.mutedTextColor }}
            >
              {resolutionText}
            </span>
          )}
        </div>

        <div className={isList ? 'flex flex-col gap-1.5' : 'grid grid-cols-3 gap-1.5'}>
          {RESOLUTION_ORDER.map((resKey) => {
            const spec = EXPORT_RESOLUTION_SPECS[resKey];
            const cap = resolutionCapabilities?.[resKey];
            const active = selectedResolution === resKey;
            const unsupported4k =
              resKey === '4k' && cap && !cap.webcodecsSupported && !cap.ffmpegSupported;
            const isRecommended = config.resolutionRecommendedPreset === resKey;
            const customMeta = presetMeta[resKey];

            return (
              <button
                key={resKey}
                type="button"
                disabled={unsupported4k}
                onClick={(e) => {
                  if (interactive) {
                    e.stopPropagation();
                    onSelectElement?.(null);
                    onSelectBlock?.('resolution_selector');
                  }
                  onChangeResolution(resKey);
                }}
                title={cap?.note || spec.description}
                style={
                  active
                    ? {
                        borderColor: config.accentColor,
                        backgroundColor: hexToRgba(config.accentColor, 0.16),
                        color: config.textColor,
                      }
                    : { color: config.mutedTextColor }
                }
                className={`min-h-[42px] px-2.5 py-1.5 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active
                    ? 'font-medium'
                    : 'border-white/10 bg-black/25 hover:border-white/25'
                } ${isList ? 'flex items-center justify-between gap-2' : ''}`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span
                      className="text-xs font-semibold truncate"
                      style={active ? { color: config.textColor } : undefined}
                    >
                      {customMeta.label}
                    </span>
                    {!isList &&
                      isRecommended &&
                      Boolean(config.resolutionRecommendedBadgeText?.trim()) && (
                        <span
                          className="text-[10px] font-semibold whitespace-nowrap shrink-0"
                          style={{ color: config.accentColor }}
                        >
                          {config.resolutionRecommendedBadgeText}
                        </span>
                      )}
                  </div>
                  {config.resolutionShowDescriptions && customMeta.desc && (
                    <div
                      className="text-[10px] opacity-80 truncate mt-0.5"
                      style={{ color: config.mutedTextColor }}
                    >
                      {customMeta.desc}
                    </div>
                  )}
                </div>

                <div
                  className={`${
                    isList
                      ? 'flex items-center gap-2 shrink-0'
                      : 'mt-0.5 flex items-center justify-between gap-1'
                  }`}
                >
                  {isList &&
                    isRecommended &&
                    Boolean(config.resolutionRecommendedBadgeText?.trim()) && (
                      <span
                        className="text-[10px] font-semibold whitespace-nowrap"
                        style={{ color: config.accentColor }}
                      >
                        {config.resolutionRecommendedBadgeText}
                      </span>
                    )}
                  {config.resolutionShowDimensions && (
                    <div className="text-[10px] font-mono-tabular opacity-80 truncate">
                      {cap ? `${cap.width}×${cap.height}` : spec.label}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {config.resolutionShowCapabilityNote && activeCap?.note && (
          <div className="text-[11px] text-amber-300/90 leading-snug">
            {activeCap.note}
          </div>
        )}
      </div>
    );
  };

  const renderBlock = (blockId: ExportSetupBlockId) => {
    if (blockId === 'resolution_selector') {
      return renderResolutionSelector();
    }

    if (blockId === 'waiting_visual') {
      if (isSetupScreen && !config.setupShowVisualBlock) return null;
      const visualMode = isSetupScreen ? config.setupVisualMode : config.waitingVisualMode;
      if (visualMode === 'minimal') return null;

      const visualHeadline = isSetupScreen
        ? config.setupVisualTitle || config.waitingBannerHeadline || config.waitingTitle
        : config.waitingBannerHeadline || config.waitingTitle;
      const visualSubline = isSetupScreen
        ? config.setupVisualSubline
        : config.waitingBannerSubline;
      const spinnerTitle = isSetupScreen
        ? config.setupVisualTitle || config.waitingTitle
        : status === 'done'
        ? config.doneText
        : config.waitingTitle;

      if (visualMode === 'banner') {
        return (
          <div
            key="waiting_visual"
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectElement?.(null);
              onSelectBlock?.('waiting_visual');
            }}
            style={{ backgroundColor: config.cardBgColor }}
            className={`rounded-xl border border-white/10 overflow-hidden relative min-h-[104px] flex flex-col justify-end p-3.5 ${blockSelectRing(
              'waiting_visual'
            )}`}
          >
            {activeVisualImageUrl ? (
              <img
                src={activeVisualImageUrl}
                alt={visualHeadline}
                className="absolute inset-0 w-full h-full object-cover opacity-40"
              />
            ) : (
              <div
                style={{
                  background: `linear-gradient(135deg, ${config.accentColor}33 0%, transparent 70%)`,
                }}
                className="absolute inset-0"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent" />
            <div className={`relative z-10 flex flex-col ${alignClass} gap-1`}>
              <div
                className="flex items-center gap-1.5 text-xs font-display font-bold"
                style={{ color: config.textColor }}
              >
                {isRunning && (
                  <Loader2
                    className="w-3.5 h-3.5 animate-spin shrink-0"
                    style={{ color: config.accentColor }}
                  />
                )}
                <span>{visualHeadline}</span>
              </div>
              {visualSubline && (
                <div className="text-[11px] leading-snug" style={{ color: config.mutedTextColor }}>
                  {visualSubline}
                </div>
              )}
            </div>
          </div>
        );
      }

      if (visualMode === 'pulse_logo') {
        return (
          <div
            key="waiting_visual"
            onClick={(e) => {
              if (!interactive) return;
              e.stopPropagation();
              onSelectElement?.(null);
              onSelectBlock?.('waiting_visual');
            }}
            style={{ backgroundColor: config.cardBgColor }}
            className={`rounded-xl border border-white/10 p-3.5 flex flex-col ${alignClass} gap-2.5 ${blockSelectRing(
              'waiting_visual'
            )}`}
          >
            <div className={`flex items-center gap-3 w-full ${justifyAlignClass}`}>
              <div className="relative w-11 h-11 rounded-xl bg-black/40 border border-white/10 flex items-center justify-center shrink-0 overflow-hidden">
                {activeVisualImageUrl ? (
                  <img
                    src={activeVisualImageUrl}
                    alt="Logo thương hiệu"
                    className={`w-full h-full object-contain p-1 ${isRunning ? 'animate-pulse' : ''}`}
                  />
                ) : (
                  <Sparkles
                    className={`w-5 h-5 ${isRunning ? 'animate-pulse' : ''}`}
                    style={{ color: config.accentColor }}
                  />
                )}
              </div>
              <div className="min-w-0">
                <div
                  className="text-xs font-display font-bold truncate"
                  style={{ color: config.textColor }}
                >
                  {!isSetupScreen && status === 'done' ? config.doneText : visualHeadline}
                </div>
                {visualSubline && (
                  <div
                    className="text-[11px] mt-0.5 leading-snug"
                    style={{ color: config.mutedTextColor }}
                  >
                    {visualSubline}
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      }

      // 'spinner' mode
      return (
        <div
          key="waiting_visual"
          onClick={(e) => {
            if (!interactive) return;
            e.stopPropagation();
            onSelectElement?.(null);
            onSelectBlock?.('waiting_visual');
          }}
          style={{ backgroundColor: config.cardBgColor }}
          className={`rounded-xl border border-white/10 p-3.5 flex flex-col ${alignClass} gap-1 ${blockSelectRing(
            'waiting_visual'
          )}`}
        >
          <div className={`flex items-center gap-2 ${justifyAlignClass}`}>
            {status === 'done' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : status === 'error' ? (
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
            ) : isRunning ? (
              <Loader2
                className="w-4 h-4 animate-spin shrink-0"
                style={{ color: config.accentColor }}
              />
            ) : (
              <Film className="w-4 h-4 shrink-0" style={{ color: config.accentColor }} />
            )}
            <span className="text-xs font-semibold" style={{ color: config.textColor }}>
              {spinnerTitle}
            </span>
          </div>
          {visualSubline && status !== 'done' && (
            <div className="text-[11px]" style={{ color: config.mutedTextColor }}>
              {visualSubline}
            </div>
          )}
        </div>
      );
    }

    if (blockId === 'progress_bar') {
      if (isSetupScreen && !config.setupShowProgressPreview) return null;
      const effectivePercent = isSetupScreen ? 0 : percent;
      const filledSegments = Math.round(
        (Math.max(0, Math.min(100, effectivePercent)) / 100) * 12
      );
      const activeVisualMode = isSetupScreen
        ? config.setupVisualMode
        : config.waitingVisualMode;

      return (
        <div
          key="progress_bar"
          onClick={(e) => {
            if (!interactive) return;
            e.stopPropagation();
            onSelectElement?.(null);
            onSelectBlock?.('progress_bar');
          }}
          style={{ backgroundColor: config.cardBgColor }}
          className={`p-3.5 rounded-xl border border-white/10 space-y-2.5 ${blockSelectRing(
            'progress_bar'
          )}`}
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={`text-xs font-medium flex items-center gap-2 min-w-0 flex-1 ${justifyAlignClass}`}
              style={{ color: config.textColor }}
            >
              {isRunning && activeVisualMode === 'minimal' && (
                <Loader2
                  className="w-3.5 h-3.5 animate-spin shrink-0"
                  style={{ color: config.accentColor }}
                />
              )}
              {status === 'done' && (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              )}
              {status === 'error' && (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
              )}
              <span className="truncate">{activeStageText}</span>
            </span>

            <div className="flex items-center gap-2 shrink-0">
              {!isSetupScreen && config.showElapsedAndEta && (isRunning || elapsedSec > 0) && (
                <span
                  className="text-[11px] font-mono-tabular"
                  style={{ color: config.mutedTextColor }}
                >
                  {elapsedSec.toFixed(1)}s
                </span>
              )}
              {!isSetupScreen && config.showElapsedAndEta && etaText && (
                <span
                  className="text-[11px] font-mono-tabular"
                  style={{ color: config.mutedTextColor }}
                >
                  · {etaText}
                </span>
              )}
              {config.showPercentBadge && (
                <span
                  className="text-xs font-mono-tabular font-bold"
                  style={{ color: config.accentColor }}
                >
                  {effectivePercent}%
                </span>
              )}
            </div>
          </div>

          {config.progressStyle === 'segmented' ? (
            <div className="grid grid-cols-12 gap-1">
              {Array.from({ length: 12 }).map((_, idx) => (
                <div
                  key={idx}
                  className={`${heightClass} rounded-sm transition-colors`}
                  style={{
                    backgroundColor:
                      idx < filledSegments ? barFillColor : 'rgba(255,255,255,0.1)',
                  }}
                />
              ))}
            </div>
          ) : (
            <div
              className={`${heightClass} ${
                config.progressStyle === 'pill' ? 'rounded-full' : 'rounded-md'
              } bg-black/40 border border-white/5 overflow-hidden relative`}
            >
              <div
                className="h-full transition-all duration-300"
                style={{
                  width: `${Math.max(0, Math.min(100, effectivePercent))}%`,
                  backgroundColor: barFillColor,
                }}
              />
            </div>
          )}

          {errorMessage && (
            <div className="text-xs text-red-300 bg-red-500/10 border border-red-500/25 rounded-lg p-2.5 leading-relaxed">
              {errorMessage}
            </div>
          )}
        </div>
      );
    }

    // waiting_hint
    const hintVisible = isSetupScreen ? config.setupShowHint : config.showWaitingHint;
    const resolvedHintText = isSetupScreen
      ? config.setupHintText?.trim() || config.waitingHintText
      : config.waitingHintText;
    if (!hintVisible || !resolvedHintText.trim()) return null;
    if (status === 'done' && !previewMode) return null;

    return (
      <div
        key="waiting_hint"
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          onSelectElement?.(null);
          onSelectBlock?.('waiting_hint');
        }}
        className={`px-1 py-0.5 text-[11px] leading-relaxed flex flex-col ${alignClass} ${blockSelectRing(
          'waiting_hint'
        )}`}
        style={{ color: config.mutedTextColor }}
      >
        <span>{resolvedHintText}</span>
      </div>
    );
  };

  const orderedBlocks: ExportSetupBlockId[] = isSetupScreen
    ? config.setupBlockOrder
    : config.blockOrder;

  return (
    <div
      ref={(node) => {
        rootRef.current = node;
        onStageRef?.(node);
      }}
      onPointerDown={(e) => {
        if (interactive && e.target === e.currentTarget) {
          onSelectElement?.(null);
        }
      }}
      onDragOver={onStageDragOver}
      onDragLeave={onStageDragLeave}
      onDrop={onStageDrop}
      style={{ backgroundColor: config.modalBgColor }}
      className={`relative w-full rounded-t-2xl sm:rounded-2xl border-t sm:border shadow-2xl overflow-hidden flex flex-col select-none ${
        previewMode ? '' : 'max-h-[90dvh]'
      } ${
        dropHighlight ? 'border-[#D4A359] ring-2 ring-[#D4A359]/60' : 'border-white/12'
      }`}
    >
      {/* Background Free-Form Layer Plane (behind structured export blocks) */}
      {renderCustomLayerPlane(behindElements, 1)}

      {/* Designer Snap Guides */}
      {interactive && snapGuides?.x && (
        <div className="absolute inset-y-0 left-1/2 w-px bg-[#D4A359]/80 pointer-events-none z-40" />
      )}
      {interactive && snapGuides?.y && (
        <div className="absolute inset-x-0 top-1/2 h-px bg-[#D4A359]/80 pointer-events-none z-40" />
      )}

      {/* Drag-Drop Target Overlay Indicator */}
      {interactive && dropHighlight && (
        <div className="absolute inset-2 z-50 rounded-xl border-2 border-dashed border-[#D4A359] bg-[#D4A359]/10 pointer-events-none flex items-center justify-center">
          <span className="px-3 py-1.5 rounded-lg bg-black/85 text-xs font-semibold text-[#E8C587]">
            Thả vào vị trí này trên bảng Xuất Video
          </span>
        </div>
      )}

      {/* Header */}
      <div
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          onSelectElement?.(null);
          onSelectBlock?.('header');
        }}
        className={`relative z-[10] px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-2 ${
          interactive && selectedElementId === null && selectedBlockId === 'header'
            ? 'bg-white/[0.03] ring-1 ring-inset ring-[#D4A359]/70 cursor-pointer'
            : interactive
            ? 'hover:bg-white/[0.02] cursor-pointer'
            : ''
        }`}
      >
        <div
          className={`flex items-center gap-2.5 min-w-0 flex-1 ${
            config.textAlign === 'center' ? 'justify-center' : ''
          }`}
        >
          <Film className="w-5 h-5 shrink-0" style={{ color: config.accentColor }} />
          <div className={`min-w-0 flex flex-col ${alignClass}`}>
            <h2
              className="text-base font-display font-bold truncate max-w-full"
              style={{ color: config.textColor }}
            >
              {resolvedHeaderTitle}
            </h2>
            {resolvedShowMetadata && subtitleResolved && (
              <p
                className="text-[11px] truncate font-mono-tabular max-w-full"
                style={{ color: config.mutedTextColor }}
              >
                {subtitleResolved}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          disabled={isRunning && !previewMode}
          onClick={(e) => {
            if (interactive) {
              e.stopPropagation();
              onSelectElement?.(null);
              onSelectBlock?.('header');
              return;
            }
            onClose();
          }}
          aria-label="Đóng"
          className="min-w-[38px] min-h-[38px] rounded-xl hover:bg-white/10 disabled:opacity-30 flex items-center justify-center cursor-pointer shrink-0"
          style={{ color: config.mutedTextColor }}
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Ordered Content Body */}
      <div
        onPointerDown={(e) => {
          if (interactive && e.target === e.currentTarget) {
            onSelectElement?.(null);
          }
        }}
        className={`relative z-[10] p-4 sm:p-5 space-y-3 ${
          previewMode ? '' : 'overflow-y-auto'
        }`}
      >
        {!isSetupScreen && renderResolutionSelector()}

        {!previewMode && aspectRatio && onChangeAspectRatio && !isRunning && (
          <div
            style={{ backgroundColor: config.cardBgColor }}
            className="p-2.5 rounded-xl border border-white/10 flex items-center justify-between gap-2"
          >
            <span className="text-[11px] font-semibold" style={{ color: config.textColor }}>
              Tỷ lệ khung hình
            </span>
            <div className="flex items-center gap-1">
              {(['16:9', '9:16', '1:1', '4:5'] as AspectRatio[]).map((r) => {
                const active = aspectRatio === r;
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() => onChangeAspectRatio(r)}
                    style={
                      active
                        ? {
                            borderColor: config.accentColor,
                            backgroundColor: hexToRgba(config.accentColor, 0.18),
                            color: config.textColor,
                          }
                        : { color: config.mutedTextColor }
                    }
                    className={`h-7 px-2 rounded-lg border text-[11px] font-mono-tabular transition-colors cursor-pointer ${
                      active ? 'font-bold' : 'border-white/10 bg-black/25 hover:border-white/25'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {warningMessage && (
          <div className="p-3 rounded-xl text-xs flex items-start gap-2.5 bg-amber-500/15 border border-amber-500/35 text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span className="leading-relaxed">{warningMessage}</span>
          </div>
        )}

        {orderedBlocks.map((blockId) => renderBlock(blockId))}

        {/* Exported MP4 Preview after auto-download */}
        {status === 'done' && config.showCompletedPreview && (
          <div className="space-y-2">
            {outputUrl ? (
              <div className="rounded-xl overflow-hidden bg-black border border-white/10">
                <video
                  src={outputUrl}
                  controls
                  playsInline
                  className="w-full max-h-56 object-contain mx-auto"
                />
              </div>
            ) : (
              previewMode && (
                <div
                  className="rounded-xl bg-black/60 border border-white/10 h-32 flex items-center justify-center text-xs font-mono-tabular px-3 text-center"
                  style={{ color: config.mutedTextColor }}
                >
                  {config.donePreviewPlaceholderLabel ||
                    'Khung xem lại Video MP4 sau khi xuất xong'}
                </div>
              )
            )}
            {(outputBlobSize !== undefined || elapsedMs !== undefined) && (
              <div
                className="flex items-center justify-between text-xs font-mono-tabular"
                style={{ color: config.mutedTextColor }}
              >
                <span>
                  {outputBlobSize !== undefined
                    ? `Dung lượng: ${formatFileSize(outputBlobSize)}`
                    : ''}
                </span>
                {elapsedMs !== undefined && (
                  <span>Hoàn thành sau {(elapsedMs / 1000).toFixed(1)}s</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div
        onClick={(e) => {
          if (!interactive) return;
          e.stopPropagation();
          onSelectElement?.(null);
          onSelectBlock?.('footer');
        }}
        style={{ backgroundColor: config.cardBgColor }}
        className={`relative z-[10] px-4 sm:px-5 py-3 pb-safe border-t border-white/10 flex flex-wrap items-center justify-end gap-2 ${
          interactive && selectedElementId === null && selectedBlockId === 'footer'
            ? 'ring-1 ring-inset ring-[#D4A359]/70 cursor-pointer'
            : interactive
            ? 'hover:bg-white/[0.02] cursor-pointer'
            : ''
        }`}
      >
        {isRunning ? (
          <button
            type="button"
            onClick={(e) => {
              if (interactive) {
                e.stopPropagation();
                onSelectElement?.(null);
                onSelectBlock?.('footer');
                return;
              }
              onCancel?.();
            }}
            className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs font-semibold text-red-200 cursor-pointer whitespace-nowrap"
          >
            {config.cancelButtonLabel || 'Hủy xuất video'}
          </button>
        ) : (
          <>
            {status === 'idle' && (onStartExport || previewMode) && (
              <button
                type="button"
                onClick={(e) => {
                  if (interactive) {
                    e.stopPropagation();
                    onSelectElement?.(null);
                    onSelectBlock?.('footer');
                    return;
                  }
                  onStartExport?.();
                }}
                style={{ backgroundColor: config.accentColor }}
                className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>
                  {config.startButtonLabel || 'Xuất MP4'}
                  {config.startButtonShowResolution && selectedResolution
                    ? ` (${selectedResolution.toUpperCase()})`
                    : ''}
                </span>
              </button>
            )}

            {(status === 'error' || status === 'cancelled') &&
              recommendedLowerResolution &&
              onRetryWithResolution && (
                <button
                  type="button"
                  onClick={() => onRetryWithResolution(recommendedLowerResolution)}
                  style={{ backgroundColor: config.accentColor }}
                  className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Thử xuất lại ở {recommendedLowerResolution.toUpperCase()}</span>
                </button>
              )}

            {(status === 'error' || status === 'cancelled') && onRetry && (
              <button
                type="button"
                onClick={onRetry}
                style={
                  recommendedLowerResolution
                    ? { color: config.textColor }
                    : { backgroundColor: config.accentColor }
                }
                className={`min-h-[42px] px-4 py-2 rounded-xl text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  recommendedLowerResolution
                    ? 'bg-white/10 hover:bg-white/15 font-semibold'
                    : 'font-bold text-[#0B0C0E]'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{config.retryButtonLabel || 'Thử xuất lại'}</span>
              </button>
            )}

            {status === 'done' && onDownloadAgain && !previewMode && (
              <button
                type="button"
                onClick={onDownloadAgain}
                style={{ backgroundColor: config.accentColor }}
                className="min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Tải lại MP4</span>
              </button>
            )}

            {status === 'done' && (onStartExport || previewMode) && selectedResolution && (
              <button
                type="button"
                onClick={(e) => {
                  if (interactive) {
                    e.stopPropagation();
                    onSelectElement?.(null);
                    onSelectBlock?.('footer');
                    return;
                  }
                  onStartExport?.();
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>
                  {config.reExportButtonLabel || 'Xuất lại'} ({selectedResolution.toUpperCase()})
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={(e) => {
                if (interactive) {
                  e.stopPropagation();
                  onSelectElement?.(null);
                  onSelectBlock?.('footer');
                  return;
                }
                onClose();
              }}
              style={{ color: config.textColor }}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {isSetupScreen
                ? config.setupCloseButtonLabel || config.closeButtonLabel || 'Đóng'
                : config.closeButtonLabel || 'Đóng'}
            </button>
          </>
        )}
      </div>

      {/* Foreground Free-Form Layer Plane (floats freely at any (x%, y%) over the dialog) */}
      {renderCustomLayerPlane(frontElements, 25)}
    </div>
  );
};
