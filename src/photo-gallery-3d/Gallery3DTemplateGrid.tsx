import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Eye, ImagePlus, Play, Sparkles, X } from 'lucide-react';
import {
  ALL_CATALOG_GROUPS,
  ALL_GALLERY_TEMPLATES,
} from './galleryCatalog';
import { Gallery3DPreviewPlayer } from './Gallery3DPreviewPlayer';
import {
  galleryPreviewScheduler,
  THUMB_H,
  THUMB_W,
} from './galleryPreviewScheduler';
import {
  AnyGalleryTemplateId,
  GalleryCatalogGroupId,
  Gallery3DTemplateDefinition,
  Gallery3DUploadedPhoto,
} from './types';

interface TemplateThumbCanvasProps {
  template: Gallery3DTemplateDefinition;
  phaseIndex: number;
}

const TemplateThumbCanvas: React.FC<TemplateThumbCanvasProps> = ({
  template,
  phaseIndex,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const unregister = galleryPreviewScheduler.register(canvas, template, phaseIndex);
    return () => {
      unregister();
    };
  }, [template, phaseIndex]);

  return (
    <canvas
      ref={canvasRef}
      width={THUMB_W}
      height={THUMB_H}
      className="w-full h-full block object-cover bg-[#07090E]"
    />
  );
};

interface Gallery3DTemplateGridProps {
  selectedTemplateId: AnyGalleryTemplateId | null;
  uploadedPhotoCount: number;
  effectivePhotos: Gallery3DUploadedPhoto[];
  onSelectTemplate: (template: Gallery3DTemplateDefinition) => void;
  onUploadPhotosClick: () => void;
}

export const Gallery3DTemplateGrid: React.FC<Gallery3DTemplateGridProps> = ({
  selectedTemplateId,
  uploadedPhotoCount,
  effectivePhotos,
  onSelectTemplate,
  onUploadPhotosClick,
}) => {
  const [groupFilter, setGroupFilter] = useState<'all' | '3d_all' | GalleryCatalogGroupId>(
    'all'
  );
  const [previewModalTemplate, setPreviewModalTemplate] =
    useState<Gallery3DTemplateDefinition | null>(null);

  useEffect(() => {
    if (previewModalTemplate) {
      galleryPreviewScheduler.setPaused(true);
      return () => galleryPreviewScheduler.setPaused(false);
    }
    return undefined;
  }, [previewModalTemplate]);

  const visibleGroups = useMemo(() => {
    if (groupFilter === 'all') {
      // Show the 6 new Montage & Editorial groups plus the 3 preserved 3D Gallery groups
      return [
        ...ALL_CATALOG_GROUPS.filter((g) => g.category === 'montage'),
        ...ALL_CATALOG_GROUPS.filter((g) => g.category === '3d_gallery'),
      ];
    }
    if (groupFilter === '3d_all') {
      return ALL_CATALOG_GROUPS.filter((g) => g.category === '3d_gallery');
    }
    return ALL_CATALOG_GROUPS.filter((g) => g.id === groupFilter);
  }, [groupFilter]);

  const montageGroups = useMemo(
    () => ALL_CATALOG_GROUPS.filter((g) => g.category === 'montage'),
    []
  );

  return (
    <div className="space-y-6">
      {/* Top Intro & Upload Action */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-white/[0.08]">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-medium text-[#D4A359]">
            <Sparkles className="w-3.5 h-3.5" />
            <span>
              Thư viện Trình diễn Ảnh & Video · {ALL_GALLERY_TEMPLATES.length} Mẫu Độc Lập
            </span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold tracking-[-0.015em] text-[#F5F5F7]">
            30 Mẫu Montage & Editorial Motion + 9 Mẫu 3D Photo Gallery
          </h2>
          <p className="text-xs sm:text-sm text-[#9CA3AF] max-w-2xl">
            Mỗi mẫu có bố cục, nhịp dựng và kịch bản chuyển động riêng biệt (3 – 50 ảnh). Tải ảnh
            một lần và đổi qua lại tự do giữa toàn bộ {ALL_GALLERY_TEMPLATES.length} mẫu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onUploadPhotosClick}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] text-xs font-semibold text-[#F5F5F7] inline-flex items-center gap-2 transition-colors cursor-pointer"
          >
            <ImagePlus className="w-4 h-4 text-[#D4A359]" />
            <span>
              {uploadedPhotoCount > 0
                ? `Đã nạp ${uploadedPhotoCount} tệp · Thêm ảnh / video`
                : 'Tải nhiều ảnh & video lên (3–50 tệp)'}
            </span>
          </button>
        </div>
      </div>

      {/* Group Filter Bar */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-white/[0.04] border border-white/[0.08]">
        <button
          type="button"
          onClick={() => setGroupFilter('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            groupFilter === 'all'
              ? 'bg-[#D4A359] text-[#0B0C0E]'
              : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
          }`}
        >
          Tất cả ({ALL_GALLERY_TEMPLATES.length})
        </button>

        {montageGroups.map((g) => {
          const shortName = g.name.split('·')[1]?.trim() ?? g.name;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setGroupFilter(g.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                groupFilter === g.id
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              {g.code}. {shortName}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setGroupFilter('3d_all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
            groupFilter === '3d_all'
              ? 'bg-[#D4A359] text-[#0B0C0E]'
              : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
          }`}
        >
          3D Photo Gallery (9)
        </button>
      </div>

      {/* Group Sections */}
      <div className="space-y-9">
        {visibleGroups.map((group, groupIdx) => {
          const items = ALL_GALLERY_TEMPLATES.filter((t) => t.group === group.id);
          return (
            <section key={group.id} className="space-y-3.5">
              <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-1 border-b border-white/[0.06] pb-2">
                <h3 className="text-sm sm:text-base font-bold text-[#F5F5F7]">
                  {group.name}
                </h3>
                <p className="text-xs text-[#9CA3AF]">{group.subtitle}</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {items.map((tpl, idx) => {
                  const isSelected = selectedTemplateId === tpl.id;
                  const globalIdx = groupIdx * 5 + idx;
                  return (
                    <div
                      key={tpl.id}
                      className={`group rounded-2xl overflow-hidden bg-[#14161B] border transition-all flex flex-col ${
                        isSelected
                          ? 'border-[#D4A359] ring-1 ring-[#D4A359]/50 bg-[#181B22]'
                          : 'border-white/[0.08] hover:border-[#D4A359]/50 hover:bg-[#171A21]'
                      }`}
                    >
                      {/* Live Animated Dedicated Thumbnail */}
                      <div
                        onClick={() => setPreviewModalTemplate(tpl)}
                        className="relative aspect-video w-full overflow-hidden bg-[#07090E] border-b border-white/[0.06] cursor-pointer"
                      >
                        <TemplateThumbCanvas template={tpl} phaseIndex={globalIdx} />

                        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-black/75 via-black/25 to-transparent pointer-events-none" />

                        <div className="absolute top-2.5 left-2.5 text-[11px] font-mono font-semibold text-[#F5F5F7] bg-black/65 px-2 py-0.5 rounded-md border border-white/10">
                          {tpl.code}
                        </div>

                        {isSelected && (
                          <div className="absolute top-2.5 right-2.5 w-6 h-6 rounded-full bg-[#D4A359] text-[#0B0C0E] flex items-center justify-center shadow">
                            <Check className="w-3.5 h-3.5" strokeWidth={2.5} />
                          </div>
                        )}
                      </div>

                      {/* Card Details & Explicit Actions */}
                      <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <h4 className="text-sm sm:text-[15px] font-bold text-[#F5F5F7]">
                              {tpl.name}
                            </h4>
                            <span className="text-[11px] font-mono-tabular text-[#D4A359] shrink-0">
                              {tpl.defaultConfig.totalDurationSec}s
                            </span>
                          </div>
                          <p className="text-xs text-[#9CA3AF] leading-relaxed line-clamp-2">
                            {tpl.description}
                          </p>
                        </div>

                        <div className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2">
                          <span className="text-[11px] text-[#9CA3AF] truncate">
                            {tpl.shortTag} · {tpl.minPhotoCount}–{tpl.maxPhotoCount} ảnh
                          </span>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setPreviewModalTemplate(tpl)}
                              className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-semibold text-[#E5E7EB] inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Eye className="w-3 h-3 text-[#D4A359]" />
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => onSelectTemplate(tpl)}
                              className="h-7 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-bold text-[#0B0C0E] inline-flex items-center gap-1 transition-colors cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Dùng mẫu</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          );
        })}
      </div>

      {/* Live Preview Modal */}
      {previewModalTemplate && (
        <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4">
          <div className="w-full max-w-4xl rounded-2xl bg-[#121419] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm sm:text-base font-bold text-[#F5F5F7] truncate">
                  {previewModalTemplate.code} · {previewModalTemplate.name}
                </h3>
                <p className="text-xs text-[#9CA3AF] truncate">
                  {previewModalTemplate.shortTag} · Đề xuất {previewModalTemplate.recommendedPhotoCount} ảnh ({previewModalTemplate.minPhotoCount}–{previewModalTemplate.maxPhotoCount} ảnh) · {previewModalTemplate.defaultConfig.totalDurationSec}s
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const tpl = previewModalTemplate;
                    setPreviewModalTemplate(null);
                    onSelectTemplate(tpl);
                  }}
                  className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Use Template</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewModalTemplate(null)}
                  aria-label="Đóng xem trước"
                  className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="p-4 overflow-y-auto">
              <Gallery3DPreviewPlayer
                template={previewModalTemplate}
                photos={effectivePhotos}
                config={previewModalTemplate.defaultConfig}
                audioUrl={null}
                audioName={null}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
