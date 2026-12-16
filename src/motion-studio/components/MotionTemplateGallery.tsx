import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Clock,
  Images,
  Layers,
  Maximize2,
  Pause,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { autoPreviewScheduler } from '../engine/autoPreviewScheduler';
import { getMotionTemplatePreviewThumbnail } from '../motionTemplateRepository';
import {
  MOTION_GROUP_META,
  MotionAspectRatio,
  MotionTemplateDefinition,
  MotionTemplateGroup,
  MotionUserInputs,
} from '../types';
import { AutoPreviewCanvas } from './AutoPreviewCanvas';
import { MotionPreviewPlayer } from './MotionPreviewPlayer';

interface MotionTemplateGalleryProps {
  templates: MotionTemplateDefinition[];
  selectedTemplateId?: string | null;
  onSelectTemplate: (
    template: MotionTemplateDefinition,
    preferredRatio?: MotionAspectRatio
  ) => void;
}

function buildDemoInputs(
  tpl: MotionTemplateDefinition,
  ratio: MotionAspectRatio
): MotionUserInputs {
  const textValues: Record<string, string> = {};
  for (const field of tpl.textFields) {
    textValues[field.id] = field.defaultValue;
  }
  return {
    aspectRatio: ratio,
    photos: [],
    textValues,
    useLogo: false,
    useAudio: false,
  };
}

export const MotionTemplateGallery: React.FC<MotionTemplateGalleryProps> = ({
  templates,
  selectedTemplateId,
  onSelectTemplate,
}) => {
  const [activeGroup, setActiveGroup] = useState<'all' | MotionTemplateGroup>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [autoPlayEnabled, setAutoPlayEnabled] = useState(true);
  const [quickPreviewId, setQuickPreviewId] = useState<string | null>(null);
  const [previewRatio, setPreviewRatio] = useState<MotionAspectRatio>('9:16');

  // Pause background card animations when the enlarged lightbox is open so full preview runs at full 60fps
  useEffect(() => {
    autoPreviewScheduler.setPaused(!autoPlayEnabled || Boolean(quickPreviewId));
    return () => {
      autoPreviewScheduler.setPaused(false);
    };
  }, [autoPlayEnabled, quickPreviewId]);

  const groupCounts = useMemo(() => {
    const counts: Record<MotionTemplateGroup, number> = {
      carousel: 0,
      motion_graphics: 0,
      '3d_motion': 0,
      mixed_presentation: 0,
    };
    for (const t of templates) {
      counts[t.group] = (counts[t.group] || 0) + 1;
    }
    return counts;
  }, [templates]);

  const visibleTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (activeGroup !== 'all' && t.group !== activeGroup) return false;
      if (!q) return true;
      return (
        t.code.toLowerCase().includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q)
      );
    });
  }, [templates, activeGroup, searchQuery]);

  const quickPreviewIndex = useMemo(() => {
    if (!quickPreviewId) return -1;
    return visibleTemplates.findIndex((t) => t.id === quickPreviewId);
  }, [visibleTemplates, quickPreviewId]);

  const quickPreviewTemplate =
    quickPreviewIndex >= 0 ? visibleTemplates[quickPreviewIndex] : null;

  const openQuickPreview = (tpl: MotionTemplateDefinition) => {
    setQuickPreviewId(tpl.id);
    setPreviewRatio(tpl.defaultAspectRatio);
  };

  const stepQuickPreview = (delta: number) => {
    if (visibleTemplates.length === 0 || quickPreviewIndex < 0) return;
    const nextIdx =
      (quickPreviewIndex + delta + visibleTemplates.length) % visibleTemplates.length;
    const nextTpl = visibleTemplates[nextIdx];
    setQuickPreviewId(nextTpl.id);
    setPreviewRatio((prev) =>
      nextTpl.supportedAspectRatios.includes(prev) ? prev : nextTpl.defaultAspectRatio
    );
  };

  useEffect(() => {
    if (!quickPreviewTemplate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setQuickPreviewId(null);
      } else if (e.key === 'ArrowLeft') {
        stepQuickPreview(-1);
      } else if (e.key === 'ArrowRight') {
        stepQuickPreview(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const quickPreviewInputs = useMemo(() => {
    if (!quickPreviewTemplate) return null;
    return buildDemoInputs(quickPreviewTemplate, previewRatio);
  }, [quickPreviewTemplate, previewRatio]);

  return (
    <div className="space-y-4">
      {/* Filter, Search & Auto-Preview Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
          <button
            type="button"
            onClick={() => setActiveGroup('all')}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              activeGroup === 'all'
                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                : 'bg-[#14161B] border-white/10 text-[#D1D5DB] hover:border-white/25'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Tất cả ({templates.length})</span>
          </button>

          {MOTION_GROUP_META.map((grp) => {
            const isSelected = activeGroup === grp.id;
            return (
              <button
                key={grp.id}
                type="button"
                onClick={() => setActiveGroup(grp.id)}
                className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isSelected
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                    : 'bg-[#14161B] border-white/10 text-[#D1D5DB] hover:border-white/25'
                }`}
              >
                <span>{grp.label}</span>
                <span
                  className={`text-[11px] font-mono-tabular ${
                    isSelected ? 'text-[#0B0C0E]/80' : 'text-[#9CA3AF]'
                  }`}
                >
                  ({groupCounts[grp.id] || 0})
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {templates.length > 4 && (
            <div className="relative flex-1 sm:w-56">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên mẫu hoặc mã..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-xl bg-[#14161B] border border-white/10 text-xs text-[#F5F5F7] placeholder:text-[#6B7280] focus:border-[#D4A359] focus:outline-none"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() => setAutoPlayEnabled((v) => !v)}
            className={`min-h-[40px] px-3 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              autoPlayEnabled
                ? 'bg-[#14161B] border-[#D4A359]/45 text-[#E8C587]'
                : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
            }`}
          >
            {autoPlayEnabled ? (
              <>
                <Pause className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Tự động chạy</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>Đang tạm dừng</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Active group subtitle */}
      <p className="text-xs text-[#9CA3AF]">
        {activeGroup !== 'all'
          ? MOTION_GROUP_META.find((g) => g.id === activeGroup)?.subtitle
          : 'Các mẫu tự động chạy xem trước trực tiếp — chạm "Chọn mẫu" để bắt đầu hoặc "Phóng to" để thử tỷ lệ khác.'}
      </p>

      {/* Template Grid */}
      {visibleTemplates.length === 0 ? (
        <div className="rounded-2xl bg-[#14161B] border border-white/10 p-8 text-center space-y-2">
          <Layers className="w-8 h-8 text-[#D4A359]/70 mx-auto" />
          <div className="text-sm font-semibold text-[#F5F5F7]">
            {searchQuery.trim()
              ? 'Không tìm thấy mẫu phù hợp'
              : 'Nhóm này chưa có mẫu được phát hành'}
          </div>
          <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
            {searchQuery.trim()
              ? 'Thử xóa từ khóa tìm kiếm hoặc chuyển sang nhóm khác.'
              : 'Quản trị viên có thể hoàn thiện và bật thêm mẫu mới trong mục Admin → Motion Studio.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
          {visibleTemplates.map((tpl, idx) => {
            const thumb = getMotionTemplatePreviewThumbnail(tpl);
            const isSelected = selectedTemplateId === tpl.id;
            const groupLabel =
              MOTION_GROUP_META.find((g) => g.id === tpl.group)?.label || tpl.group;
            return (
              <div
                key={tpl.id}
                className={`group rounded-2xl overflow-hidden border transition-all flex flex-col bg-[#14161B] hover:bg-[#191D25] ${
                  isSelected
                    ? 'border-[#D4A359] ring-1 ring-[#D4A359]/50 shadow-[0_8px_28px_rgba(212,163,89,0.2)]'
                    : 'border-white/10 hover:border-[#D4A359]/55'
                }`}
              >
                {/* Auto-Playing Live Thumbnail Box */}
                <div className="relative aspect-video w-full bg-[#090A0D] overflow-hidden">
                  <img
                    src={thumb}
                    alt={tpl.name}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />

                  <AutoPreviewCanvas
                    template={tpl}
                    index={idx}
                    ratio="16:9"
                    enabled={autoPlayEnabled && !quickPreviewId}
                  />

                  {/* Subtle bottom scrim */}
                  <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/80 via-black/35 to-transparent pointer-events-none" />

                  <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#F5F5F7] pointer-events-none">
                    <span className="text-[#E8C587] font-semibold truncate">
                      {tpl.code} · {groupLabel}
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      <Clock className="w-3 h-3 text-[#D4A359]" />
                      {tpl.durationSec}s
                    </span>
                  </div>

                  {/* Quick Expand button on corner */}
                  <button
                    type="button"
                    onClick={() => openQuickPreview(tpl)}
                    aria-label={`Phóng to xem trước mẫu ${tpl.name}`}
                    className="absolute top-2 right-2 w-8 h-8 rounded-lg bg-black/65 hover:bg-[#D4A359] border border-white/20 hover:border-[#D4A359] text-[#F5F5F7] hover:text-[#0B0C0E] flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Card Copy & Explicit Actions */}
                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <h3 className="text-sm font-bold text-[#F5F5F7] leading-snug">
                      {tpl.name}
                    </h3>
                    <p className="text-xs text-[#9CA3AF] line-clamp-2 leading-relaxed">
                      {tpl.description}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#9CA3AF]">
                      <span className="flex items-center gap-1 text-[#D1D5DB]">
                        <Images className="w-3.5 h-3.5 text-[#D4A359]" />
                        {tpl.photoSlots.minCount}–{tpl.photoSlots.maxCount} ảnh
                      </span>
                      <span>{tpl.supportedAspectRatios.join(' · ')}</span>
                    </div>

                    <div className="pt-2 border-t border-white/[0.06] grid grid-cols-5 gap-2">
                      <button
                        type="button"
                        onClick={() => openQuickPreview(tpl)}
                        className="col-span-2 min-h-[40px] px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center justify-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <Maximize2 className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Phóng to</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSelectTemplate(tpl)}
                        className="col-span-3 min-h-[40px] px-2.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                      >
                        <span>Chọn mẫu</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Enlarged Interactive Quick Preview Lightbox */}
      {quickPreviewTemplate && quickPreviewInputs && (
        <div
          className="fixed inset-0 z-[95] bg-black/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-5"
          onClick={() => setQuickPreviewId(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[94vh] overflow-y-auto rounded-2xl bg-[#111318] border border-white/15 p-3.5 sm:p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-[11px] font-mono-tabular text-[#D4A359] flex items-center gap-2">
                  <span>{quickPreviewTemplate.code}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {MOTION_GROUP_META.find((g) => g.id === quickPreviewTemplate.group)
                      ?.label || quickPreviewTemplate.group}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {quickPreviewIndex + 1} / {visibleTemplates.length}
                  </span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-[#F5F5F7] truncate">
                  {quickPreviewTemplate.name}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {visibleTemplates.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => stepQuickPreview(-1)}
                      aria-label="Mẫu trước"
                      className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                      <span className="hidden sm:inline whitespace-nowrap">Trước</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => stepQuickPreview(1)}
                      aria-label="Mẫu tiếp theo"
                      className="min-h-[40px] min-w-[40px] px-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <span className="hidden sm:inline whitespace-nowrap">Tiếp</span>
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setQuickPreviewId(null)}
                  aria-label="Đóng xem thử"
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-white/[0.06] hover:bg-white/[0.14] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#9CA3AF]">
                  Đổi tỷ lệ khung hình để xem trước bố cục:
                </span>
                <div className="flex items-center gap-1.5 bg-[#0B0C0E] p-1 rounded-xl border border-white/10">
                  {quickPreviewTemplate.supportedAspectRatios.map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setPreviewRatio(r)}
                      className={`min-h-[34px] px-3 rounded-lg text-xs font-mono-tabular font-bold whitespace-nowrap cursor-pointer transition-colors ${
                        previewRatio === r
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      {r === '9:16'
                        ? '9:16 Dọc'
                        : r === '16:9'
                        ? '16:9 Ngang'
                        : '1:1 Vuông'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-[#090A0D] border border-white/10 p-3 sm:p-4">
                <MotionPreviewPlayer
                  key={`${quickPreviewTemplate.id}_${previewRatio}`}
                  template={quickPreviewTemplate}
                  inputs={quickPreviewInputs}
                  allowSampleFallback={true}
                  compact={true}
                  maxPhotoSidePx={640}
                />
              </div>
            </div>

            <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <p className="text-xs text-[#D1D5DB] leading-relaxed">
                  {quickPreviewTemplate.description}
                </p>
                <div className="text-[11px] font-mono-tabular text-[#9CA3AF] flex flex-wrap items-center gap-2">
                  <span>
                    Ảnh: {quickPreviewTemplate.photoSlots.minCount}–
                    {quickPreviewTemplate.photoSlots.maxCount} tấm (đề xuất{' '}
                    {quickPreviewTemplate.photoSlots.recommendedCount})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Thời lượng: {quickPreviewTemplate.durationSec}s</span>
                  <span aria-hidden="true">·</span>
                  <span>Dùng ảnh demo minh họa</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const chosen = quickPreviewTemplate;
                  const chosenRatio = previewRatio;
                  setQuickPreviewId(null);
                  onSelectTemplate(chosen, chosenRatio);
                }}
                className="min-h-[46px] px-5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-sm font-bold text-[#0B0C0E] flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <span>Chọn mẫu này</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
