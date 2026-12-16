import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Film,
  Image as ImageIcon,
  Layers,
  Minus,
  Plus,
  Search,
  Sparkles,
  Type,
  Upload,
  X,
} from 'lucide-react';
import { buildEditableTitleClipFromTemplate } from '../studio-shell/clipBuilderHelpers';
import { AspectRatio } from '../types/studio';
import { TitleDesignTemplate } from '../types/template';
import { LiveUniversalPreviewCanvas } from '../unified-motion/editor/UnifiedTemplateBrowserModal';
import { aspectRatioToMotionRatio } from '../studio-shell/clipBuilderHelpers';
import { renderTextClipToCanvas } from '../utils/canvasOverlayRenderer';
import type {
  MixerOptionItem,
  MixerOverlayCategoryKey,
} from './BatchResourceMixerPanel';
import type {
  ResourceDistributionMode,
  WeightedResourceQuotaItem,
} from './batchResourceMixer';

interface MixerOverlayVisualSelectorProps {
  options: MixerOptionItem[];
  mode: ResourceDistributionMode;
  aspectRatio?: AspectRatio;
  manualChoiceId: string;
  poolChoiceIds: string[];
  weightedItems: WeightedResourceQuotaItem[];
  batchCount: number;
  onSelectManual: (choiceId: string) => void;
  onTogglePoolChoice: (choiceId: string) => void;
  onSetPoolChoiceIds: (nextIds: string[]) => void;
  onAddOrIncrementWeighted: (item: MixerOptionItem) => void;
  onAdjustWeightedCount: (choiceId: string, delta: number) => void;
  onUploadVideoOverlayFiles?: (files: FileList) => void;
  onUploadImageOverlayFiles?: (files: FileList) => void;
}

const OVERLAY_SLIDE_GROUPS: Array<{
  key: MixerOverlayCategoryKey;
  title: string;
  subtitle: string;
  icon: React.ReactNode;
}> = [
  {
    key: 'title_animation',
    title: 'Title Animation',
    subtitle: 'Tiêu đề chữ động & Lower Third',
    icon: <Type className="w-4 h-4 text-[#D4A359]" />,
  },
  {
    key: 'motion_graphic',
    title: 'Motion Graphic',
    subtitle: 'Đồ họa chuyển động nhiều layer',
    icon: <Sparkles className="w-4 h-4 text-[#D4A359]" />,
  },
  {
    key: 'video_overlay',
    title: 'Video Overlay',
    subtitle: 'Video hiệu ứng & .MOV từ Drive / Kho',
    icon: <Film className="w-4 h-4 text-[#D4A359]" />,
  },
  {
    key: 'image_overlay',
    title: 'Image Overlay',
    subtitle: 'Khung hình & đồ họa PNG/SVG từ Drive / Kho',
    icon: <ImageIcon className="w-4 h-4 text-[#D4A359]" />,
  },
];

/**
 * Animated Canvas2D preview for classic TitleDesignTemplate items.
 * Runs continuous subtle motion only when scrolled into view inside an expanded slide tab.
 */
const TitleTemplateLivePreview: React.FC<{
  template: TitleDesignTemplate;
  aspectRatio: AspectRatio;
}> = ({ template, aspectRatio }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [inView, setInView] = useState(true);
  const [hovered, setHovered] = useState(false);

  const previewClip = useMemo(() => {
    const clip = buildEditableTitleClipFromTemplate(template, 0, aspectRatio);
    // Center in preview frame for clearer thumbnail inspection on desktop
    return {
      ...clip,
      duration: Math.max(2.6, template.duration || 4),
      y: clip.lowerThird ? Math.min(74, Math.max(46, clip.y)) : 52,
    };
  }, [template, aspectRatio]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries[0]) setInView(entries[0].isIntersecting);
      },
      { rootMargin: '100px' }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const w = 384;
    const h = 216;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const totalDur = Math.max(2.6, previewClip.duration || 4);
    const drawFrame = (tSec: number) => {
      ctx.clearRect(0, 0, w, h);
      const bobY = Math.sin((tSec / totalDur) * Math.PI * 2) * 2.2;
      const pulseScale = 1 + Math.sin((tSec / totalDur) * Math.PI * 2) * 0.015;
      ctx.save();
      ctx.translate(w * 0.5, h * 0.5 + bobY);
      ctx.scale(pulseScale, pulseScale);
      ctx.translate(-w * 0.5, -h * 0.5);
      renderTextClipToCanvas(ctx, previewClip, w, h, 1, tSec);
      ctx.restore();
    };

    const reducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (!inView || (reducedMotion && !hovered)) {
      drawFrame(totalDur * 0.45);
      return;
    }

    let raf = 0;
    const startMs = performance.now();
    let lastDraw = 0;
    const interval = hovered ? 33 : 48;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - lastDraw < interval) return;
      lastDraw = now;
      const elapsed = ((now - startMs) / 1000) % totalDur;
      drawFrame(elapsed);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [previewClip, inView, hovered]);

  return (
    <canvas
      ref={canvasRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className="w-full h-full object-contain block"
    />
  );
};

/**
 * Viewport-gated looping <video> preview for Video Overlays (.mp4/.mov/.webm).
 */
const VideoOverlayLivePreview: React.FC<{
  src: string;
  label: string;
}> = ({ src, label }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const obs = new IntersectionObserver(
      (entries) => {
        const visible = entries[0]?.isIntersecting ?? false;
        if (visible) {
          void el.play().catch(() => {});
        } else {
          el.pause();
        }
      },
      { rootMargin: '120px' }
    );
    obs.observe(el);
    return () => {
      obs.disconnect();
      el.pause();
    };
  }, [src]);

  if (!src || hasError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#9CA3AF] px-2 text-center">
        <Film className="w-6 h-6 text-[#D4A359]/80" />
        <span className="text-[10px] line-clamp-2">{label}</span>
      </div>
    );
  }

  return (
    <video
      ref={videoRef}
      src={src}
      muted
      loop
      playsInline
      preload="metadata"
      onError={() => setHasError(true)}
      className="w-full h-full object-contain block"
    />
  );
};

/**
 * Subtle animated preview for Image Overlays (.png/.webp/.svg/.jpg).
 */
const ImageOverlayLivePreview: React.FC<{
  src: string;
  label: string;
}> = ({ src, label }) => {
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [src]);

  if (!src || hasError) {
    return (
      <div className="w-full h-full flex flex-col items-center justify-center gap-1 text-[#9CA3AF] px-2 text-center">
        <ImageIcon className="w-6 h-6 text-[#D4A359]/80" />
        <span className="text-[10px] line-clamp-2">{label}</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={label}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setHasError(true)}
      className="w-full h-full object-contain p-1.5 mixer-image-motion select-none"
    />
  );
};

const OverlayPreviewCard: React.FC<{
  item: MixerOptionItem;
  aspectRatio: AspectRatio;
  mode: ResourceDistributionMode;
  isSelected: boolean;
  weightedCount: number;
  onCardClick: () => void;
  onAdjustWeighted?: (delta: number) => void;
}> = ({
  item,
  aspectRatio,
  mode,
  isSelected,
  weightedCount,
  onCardClick,
  onAdjustWeighted,
}) => {
  const motionRatio = aspectRatioToMotionRatio(aspectRatio);
  const durationLabel =
    item.durationSec && Number.isFinite(item.durationSec)
      ? `${item.durationSec.toFixed(1)}s`
      : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onCardClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onCardClick();
        }
      }}
      className={`group relative rounded-xl overflow-hidden border text-left transition-colors cursor-pointer bg-[#14161B] flex flex-col ${
        isSelected
          ? 'border-[#D4A359] bg-[#D4A359]/10'
          : 'border-white/10 hover:border-white/25'
      }`}
    >
      {/* Animated Stage (Desktop-friendly 16:9 size) */}
      <div className="relative aspect-video w-full mixer-checker-stage overflow-hidden border-b border-white/[0.06]">
        {item.universalTemplate ? (
          <div className="w-full h-full relative">
            <LiveUniversalPreviewCanvas
              template={item.universalTemplate}
              aspectRatio={motionRatio}
            />
          </div>
        ) : item.titleTemplate ? (
          <TitleTemplateLivePreview
            template={item.titleTemplate}
            aspectRatio={aspectRatio}
          />
        ) : item.mediaAsset?.type === 'video' ? (
          <VideoOverlayLivePreview
            src={item.mediaAsset.objectUrl}
            label={item.label}
          />
        ) : item.mediaAsset ? (
          <ImageOverlayLivePreview
            src={item.mediaAsset.objectUrl}
            label={item.label}
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-[#9CA3AF]">
            <Layers className="w-6 h-6" />
          </div>
        )}

        {/* Top-right selection check */}
        {isSelected && (
          <div
            className="absolute top-2 right-2 w-6 h-6 rounded-md bg-[#D4A359] text-[#0B0C0E] flex items-center justify-center shadow"
            aria-label="Đã chọn"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.75]" />
          </div>
        )}

        {/* Bottom-right duration readout */}
        {durationLabel && (
          <div className="absolute bottom-1.5 right-1.5 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono-tabular text-[#E5E7EB]">
            {durationLabel}
          </div>
        )}
      </div>

      {/* Card Caption & Inline Controls */}
      <div className="p-2.5 flex-1 flex flex-col justify-between gap-1.5">
        <div className="min-w-0">
          <div
            className={`text-[11.5px] font-semibold leading-snug line-clamp-1 ${
              isSelected ? 'text-[#F5DFB0]' : 'text-[#F5F5F7] group-hover:text-[#E2B874]'
            }`}
            title={item.label}
          >
            {item.label}
          </div>
          <div className="text-[10px] text-[#9CA3AF] truncate mt-0.5 font-mono-tabular">
            {item.sourceTag || 'Overlay'}
            {item.mediaAsset?.width && item.mediaAsset?.height
              ? ` · ${item.mediaAsset.width}×${item.mediaAsset.height}`
              : ''}
          </div>
        </div>

        {mode === 'weighted_distribution' && (
          <div
            className="flex items-center justify-between gap-1.5 pt-1 border-t border-white/[0.06]"
            onClick={(e) => e.stopPropagation()}
          >
            {weightedCount > 0 ? (
              <>
                <span className="text-[10.5px] font-mono-tabular font-semibold text-[#E4B872]">
                  {weightedCount} video
                </span>
                <div className="inline-flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onAdjustWeighted?.(-1)}
                    aria-label="Giảm số video"
                    className="w-6 h-6 rounded bg-[#0B0C0E] hover:bg-white/10 border border-white/15 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAdjustWeighted?.(1)}
                    aria-label="Tăng số video"
                    className="w-6 h-6 rounded bg-[#0B0C0E] hover:bg-white/10 border border-white/15 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>
              </>
            ) : (
              <button
                type="button"
                onClick={onCardClick}
                className="w-full h-6 rounded bg-[#0B0C0E] hover:bg-[#D4A359]/20 border border-white/10 hover:border-[#D4A359]/45 text-[10.5px] font-medium text-[#D1D5DB] hover:text-[#F5DFB0] inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Chọn phân bổ</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export const MixerOverlayVisualSelector: React.FC<MixerOverlayVisualSelectorProps> = ({
  options,
  mode,
  aspectRatio = '16:9',
  manualChoiceId,
  poolChoiceIds,
  weightedItems,
  onSelectManual,
  onTogglePoolChoice,
  onSetPoolChoiceIds,
  onAddOrIncrementWeighted,
  onAdjustWeightedCount,
  onUploadVideoOverlayFiles,
  onUploadImageOverlayFiles,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const videoUploadInputRef = useRef<HTMLInputElement | null>(null);
  const imageUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [expandedMap, setExpandedMap] = useState<Record<MixerOverlayCategoryKey, boolean>>(() => {
    // Open the first tab containing an active selection, or default-open Title Animation
    const selectedId =
      mode === 'manual'
        ? manualChoiceId
        : mode === 'weighted_distribution'
        ? weightedItems[0]?.choiceId
        : poolChoiceIds[0];
    const matched = selectedId ? options.find((o) => o.choiceId === selectedId) : undefined;
    const initialOpen: MixerOverlayCategoryKey = matched?.overlayCategory || 'title_animation';
    return {
      title_animation: initialOpen === 'title_animation',
      motion_graphic: initialOpen === 'motion_graphic',
      video_overlay: initialOpen === 'video_overlay',
      image_overlay: initialOpen === 'image_overlay',
    };
  });

  const groupedOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const map: Record<MixerOverlayCategoryKey, MixerOptionItem[]> = {
      title_animation: [],
      motion_graphic: [],
      video_overlay: [],
      image_overlay: [],
    };
    for (const opt of options) {
      if (q) {
        const hay = `${opt.label} ${opt.sourceTag || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      const cat: MixerOverlayCategoryKey = opt.overlayCategory || 'image_overlay';
      map[cat].push(opt);
    }
    return map;
  }, [options, searchQuery]);

  const weightedCountMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of weightedItems) {
      if (row.choiceId) {
        map.set(row.choiceId, Math.max(0, Math.round(row.count || 0)));
      }
    }
    return map;
  }, [weightedItems]);

  const poolSet = useMemo(() => new Set(poolChoiceIds), [poolChoiceIds]);

  const selectedLabel = useMemo(() => {
    if (mode === 'manual') {
      return options.find((o) => o.choiceId === manualChoiceId)?.label || '';
    }
    return '';
  }, [mode, options, manualChoiceId]);

  const toggleGroup = (key: MixerOverlayCategoryKey) => {
    setExpandedMap((prev) => ({
      ...prev,
      [key]: !prev[key],
    }));
  };

  const anyExpanded = Object.values(expandedMap).some(Boolean);
  const toggleAllGroups = () => {
    const nextState = !anyExpanded;
    setExpandedMap({
      title_animation: nextState,
      motion_graphic: nextState,
      video_overlay: nextState,
      image_overlay: nextState,
    });
  };

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div className="space-y-2.5">
      <input
        ref={videoUploadInputRef}
        type="file"
        accept="video/quicktime,.mov,video/*,.mp4,.webm"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0 && onUploadVideoOverlayFiles) {
            onUploadVideoOverlayFiles(files);
            setExpandedMap((prev) => ({ ...prev, video_overlay: true }));
          }
          e.target.value = '';
        }}
      />
      <input
        ref={imageUploadInputRef}
        type="file"
        accept="image/*,.png,.webp,.svg,.jpg,.jpeg"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          if (files && files.length > 0 && onUploadImageOverlayFiles) {
            onUploadImageOverlayFiles(files);
            setExpandedMap((prev) => ({ ...prev, image_overlay: true }));
          }
          e.target.value = '';
        }}
      />
      {/* Top Toolbar: Search + Current Selection Context + Expand/Collapse All */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-[#101218] border border-white/10">
        <div className="relative flex-1 min-w-[210px] max-w-sm">
          <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm tên Title, Motion, Video hoặc Image Overlay..."
            className="w-full h-8 pl-8 pr-7 rounded-lg bg-[#0B0C0E] border border-white/12 focus:border-[#D4A359] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          {mode === 'manual' ? (
            <span className="text-[#D1D5DB]">
              Đang chọn cố định:{' '}
              <strong className="text-[#E4B872]">
                {selectedLabel || 'Chưa chọn mẫu nào'}
              </strong>
            </span>
          ) : mode === 'weighted_distribution' ? (
            <span className="text-[#9CA3AF]">
              Bấm thẻ preview để chọn (mỗi mẫu 1 video) / bỏ chọn; dùng nút + / - trên thẻ để chỉnh số lượng
            </span>
          ) : (
            <>
              <span className="text-[#9CA3AF]">
                {poolChoiceIds.length > 0 ? (
                  <>
                    Đã chọn <strong className="text-[#E4B872] font-mono-tabular">{poolChoiceIds.length}</strong> /{' '}
                    <span className="font-mono-tabular">{options.length}</span> mẫu vào nhóm trộn
                  </>
                ) : (
                  <>
                    Đang dùng toàn bộ <strong className="text-[#E5E7EB] font-mono-tabular">{options.length}</strong> mẫu (hoặc bấm chọn riêng từng mẫu)
                  </>
                )}
              </span>
              {poolChoiceIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => onSetPoolChoiceIds([])}
                  className="text-[#E4B872] hover:underline font-medium cursor-pointer"
                >
                  Dùng tất cả
                </button>
              )}
            </>
          )}

          <button
            type="button"
            onClick={toggleAllGroups}
            className="h-7 px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] cursor-pointer"
          >
            {anyExpanded ? 'Thu gọn tất cả' : 'Mở rộng tất cả'}
          </button>
        </div>
      </div>

      {/* 4 Slide-Style Expandable Category Tabs */}
      <div className="space-y-2">
        {OVERLAY_SLIDE_GROUPS.map((group) => {
          const items = groupedOptions[group.key];
          const isOpen = isSearching ? items.length > 0 : expandedMap[group.key];
          const selectedInGroupCount = items.reduce((acc, it) => {
            if (mode === 'manual') return acc + (it.choiceId === manualChoiceId ? 1 : 0);
            if (mode === 'weighted_distribution') {
              return acc + ((weightedCountMap.get(it.choiceId) ?? 0) > 0 ? 1 : 0);
            }
            return acc + (poolSet.has(it.choiceId) ? 1 : 0);
          }, 0);
          const selectedInGroupVideos =
            mode === 'weighted_distribution'
              ? items.reduce((acc, it) => acc + (weightedCountMap.get(it.choiceId) ?? 0), 0)
              : selectedInGroupCount;

          const groupIds = items.map((i) => i.choiceId);
          const allGroupSelectedInPool =
            groupIds.length > 0 && groupIds.every((id) => poolSet.has(id));

          return (
            <div
              key={group.key}
              className="rounded-xl border border-white/10 bg-[#101218] overflow-hidden"
            >
              {/* Slide Tab Header */}
              <div className="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggleGroup(group.key)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                >
                  <div className="w-8 h-8 rounded-lg bg-[#14161B] border border-white/10 flex items-center justify-center shrink-0">
                    {group.icon}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs sm:text-[13px] font-bold text-[#F5F5F7]">
                        {group.title}
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        ({items.length} tài nguyên)
                      </span>
                      {selectedInGroupCount > 0 && (
                        <span className="text-[11px] font-mono-tabular font-semibold text-[#E4B872]">
                          {mode === 'weighted_distribution'
                            ? `· Đang chọn ${selectedInGroupCount} mẫu (${selectedInGroupVideos} video)`
                            : `· Đang chọn ${selectedInGroupCount}`}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-[#9CA3AF] truncate">
                      {group.subtitle}
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {group.key === 'video_overlay' && onUploadVideoOverlayFiles && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        videoUploadInputRef.current?.click();
                      }}
                      className="h-7 px-2.5 rounded-md bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/45 text-[10.5px] font-semibold text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Upload Video</span>
                    </button>
                  )}
                  {group.key === 'image_overlay' && onUploadImageOverlayFiles && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        imageUploadInputRef.current?.click();
                      }}
                      className="h-7 px-2.5 rounded-md bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/45 text-[10.5px] font-semibold text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Upload Ảnh</span>
                    </button>
                  )}
                  {mode !== 'manual' && mode !== 'weighted_distribution' && items.length > 0 && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (allGroupSelectedInPool) {
                          const removeSet = new Set(groupIds);
                          onSetPoolChoiceIds(poolChoiceIds.filter((id) => !removeSet.has(id)));
                        } else {
                          const merged = Array.from(new Set([...poolChoiceIds, ...groupIds]));
                          onSetPoolChoiceIds(merged);
                        }
                      }}
                      className="h-7 px-2 rounded-md bg-[#14161B] hover:bg-[#1B1E25] border border-white/10 text-[10.5px] font-medium text-[#D1D5DB] hover:text-[#F5DFB0] cursor-pointer"
                    >
                      {allGroupSelectedInPool ? 'Bỏ chọn nhóm' : 'Chọn cả nhóm'}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={isOpen ? `Thu gọn ${group.title}` : `Mở rộng ${group.title}`}
                    onClick={() => toggleGroup(group.key)}
                    className="p-1 rounded hover:bg-white/10 cursor-pointer"
                  >
                    <ChevronDown
                      className={`w-4 h-4 text-[#9CA3AF] transition-transform duration-200 ${
                        isOpen ? 'rotate-0 text-[#D4A359]' : '-rotate-90'
                      }`}
                    />
                  </button>
                </div>
              </div>

              {/* Smooth Slide Accordion Body */}
              <div
                className={`grid transition-[grid-template-rows] duration-200 ease-out ${
                  isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                }`}
              >
                <div className="overflow-hidden">
                  <div className="p-3 pt-1 border-t border-white/[0.06] bg-[#0B0C0E]/70">
                    {items.length === 0 ? (
                      <div className="py-5 text-center text-xs text-[#9CA3AF] space-y-2.5">
                        <div>
                          {group.key === 'video_overlay'
                            ? 'Chưa có Video Overlay. Admin có thể gắn link thư mục Video Overlay Google Drive trong Cài đặt Drive hoặc tải lên trực tiếp.'
                            : group.key === 'image_overlay'
                            ? 'Chưa có Image Overlay. Admin có thể gắn link thư mục Image Overlay Google Drive trong Cài đặt Drive hoặc tải lên trực tiếp.'
                            : 'Không có mẫu nào khớp trong nhóm này.'}
                        </div>
                        {group.key === 'video_overlay' && onUploadVideoOverlayFiles && (
                          <button
                            type="button"
                            onClick={() => videoUploadInputRef.current?.click()}
                            className="h-7 px-3 rounded-lg bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[11px] font-semibold text-[#F5DFB0] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Tải lên Video Overlay (.MP4/.MOV/.WEBM)</span>
                          </button>
                        )}
                        {group.key === 'image_overlay' && onUploadImageOverlayFiles && (
                          <button
                            type="button"
                            onClick={() => imageUploadInputRef.current?.click()}
                            className="h-7 px-3 rounded-lg bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[11px] font-semibold text-[#F5DFB0] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Upload className="w-3.5 h-3.5" />
                            <span>Tải lên Image Overlay (.PNG/.WEBP/.SVG)</span>
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-2.5 max-h-[520px] overflow-y-auto pr-1 py-1">
                        {items.map((item) => {
                          const wCount = weightedCountMap.get(item.choiceId) ?? 0;
                          const isSelected =
                            mode === 'manual'
                              ? manualChoiceId === item.choiceId
                              : mode === 'weighted_distribution'
                              ? wCount > 0
                              : poolSet.has(item.choiceId);

                          return (
                            <OverlayPreviewCard
                              key={item.choiceId}
                              item={item}
                              aspectRatio={aspectRatio}
                              mode={mode}
                              isSelected={isSelected}
                              weightedCount={wCount}
                              onCardClick={() => {
                                if (mode === 'manual') {
                                  onSelectManual(item.choiceId);
                                } else if (mode === 'weighted_distribution') {
                                  onAddOrIncrementWeighted(item);
                                } else {
                                  onTogglePoolChoice(item.choiceId);
                                }
                              }}
                              onAdjustWeighted={(delta) =>
                                onAdjustWeightedCount(item.choiceId, delta)
                              }
                            />
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
