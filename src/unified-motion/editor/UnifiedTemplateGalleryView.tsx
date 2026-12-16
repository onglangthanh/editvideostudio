import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Copy,
  FileJson,
  LayoutGrid,
  Maximize2,
  Package,
  Pencil,
  Play,
  Search,
  Shield,
  Sparkles,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { autoPreviewScheduler } from '../../motion-studio/engine/autoPreviewScheduler';
import { ALL_MOTION_TITLE_CATEGORIES } from '../../motion-title-studio/catalog/catalogIndex';
import { MotionTitleAspectRatio, OpeningTitleRhythm } from '../../motion-title-studio/types';
import {
  exportMotionPackBlob,
  exportUniversalTemplateJsonBlob,
  triggerBlobDownload,
} from '../motionPackCodec';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
  toggleFavoriteTemplateId,
} from '../universalRepository';
import { UniversalMotionTemplate, UniversalTemplateDomain } from '../universalTypes';
import { LiveUniversalPreviewCanvas } from './UnifiedTemplateBrowserModal';

interface UnifiedTemplateGalleryViewProps {
  domain: UniversalTemplateDomain;
  aspectRatio: MotionTitleAspectRatio;
  selectedTemplateId?: string;
  isAdmin: boolean;
  onSelectTemplateAndEdit: (
    template: UniversalMotionTemplate,
    preferredRatio?: MotionTitleAspectRatio
  ) => void;
  onDuplicateTemplate: (template: UniversalMotionTemplate) => void;
  onImportFileSelected: (file: File) => void;
  onEnterCurrentEditor: () => void;
  onBackToEditor?: () => void;
  backLabel?: string;
  onOpenLegacyAdminModal?: () => void;
  legacyAdminLabel?: string;
  onChangeAspectRatio: (ratio: MotionTitleAspectRatio) => void;
}

const ASPECT_OPTIONS: Array<{ id: MotionTitleAspectRatio; label: string }> = [
  { id: '16:9', label: '16:9 Ngang' },
  { id: '9:16', label: '9:16 Dọc' },
  { id: '1:1', label: '1:1 Vuông' },
  { id: 'custom', label: 'Custom' },
];

const RHYTHM_LABELS: Record<OpeningTitleRhythm, string> = {
  slow: 'Chậm rãi',
  rhythmic: 'Nhịp điệu',
  impact: 'Bùng nổ',
  experimental: 'Thể nghiệm',
};

export const UnifiedTemplateGalleryView: React.FC<UnifiedTemplateGalleryViewProps> = ({
  domain,
  aspectRatio,
  selectedTemplateId,
  isAdmin,
  onSelectTemplateAndEdit,
  onDuplicateTemplate,
  onImportFileSelected,
  onEnterCurrentEditor,
  onBackToEditor,
  backLabel = 'Quay lại',
  onOpenLegacyAdminModal,
  legacyAdminLabel = 'Quản trị Catalog',
  onChangeAspectRatio,
}) => {
  const [templates, setTemplates] = useState<UniversalMotionTemplate[]>(() =>
    listAllUniversalTemplates(domain !== 'motion_title', isAdmin)
  );
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [styleFilter, setStyleFilter] = useState('all');
  const [rhythmFilter, setRhythmFilter] = useState<'all' | OpeningTitleRhythm>('all');
  const [durationFilter, setDurationFilter] = useState<'all' | 'short' | 'medium' | 'long'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [previewTemplate, setPreviewTemplate] = useState<UniversalMotionTemplate | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTemplates(listAllUniversalTemplates(domain !== 'motion_title', isAdmin));
    const unsub = subscribeUniversalMotionRepo(() => {
      setTemplates(listAllUniversalTemplates(domain !== 'motion_title', isAdmin));
    });
    return unsub;
  }, [domain, isAdmin]);

  useEffect(() => {
    autoPreviewScheduler.setPaused(Boolean(previewTemplate));
    return () => autoPreviewScheduler.setPaused(false);
  }, [previewTemplate]);

  useEffect(() => {
    if (!previewTemplate) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPreviewTemplate(null);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [previewTemplate]);

  const scopedTemplates = useMemo(
    () => templates.filter((t) => t.kind === domain),
    [templates, domain]
  );

  const categories = useMemo(
    () => Array.from(new Set(scopedTemplates.map((t) => String(t.metadata.category)))),
    [scopedTemplates]
  );

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const meta of ALL_MOTION_TITLE_CATEGORIES) {
      map.set(meta.id, meta.label);
    }
    return map;
  }, []);

  const styles = useMemo(
    () =>
      Array.from(
        new Set(
          scopedTemplates
            .map((t) => t.metadata.designLanguage || t.metadata.subCategory)
            .filter(Boolean)
        )
      ),
    [scopedTemplates]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedTemplates.filter((t) => {
      if (favoritesOnly && !t.metadata.isFavorite) return false;
      if (categoryFilter !== 'all' && String(t.metadata.category) !== categoryFilter) {
        return false;
      }
      if (rhythmFilter !== 'all' && t.metadata.rhythmPreset !== rhythmFilter) {
        return false;
      }
      if (durationFilter !== 'all') {
        const dur = t.composition.durationSec;
        if (durationFilter === 'short' && dur > 3.5) return false;
        if (durationFilter === 'medium' && (dur <= 3.5 || dur > 5)) return false;
        if (durationFilter === 'long' && dur <= 5) return false;
      }
      if (
        styleFilter !== 'all' &&
        (t.metadata.designLanguage || t.metadata.subCategory) !== styleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.metadata.name.toLowerCase().includes(q) ||
        t.metadata.code.toLowerCase().includes(q) ||
        t.metadata.subCategory.toLowerCase().includes(q) ||
        t.metadata.description.toLowerCase().includes(q)
      );
    });
  }, [
    scopedTemplates,
    favoritesOnly,
    categoryFilter,
    styleFilter,
    rhythmFilter,
    durationFilter,
    search,
  ]);

  const isMotionGraphic = domain === 'motion_graphic';
  const headerTitle = isMotionGraphic
    ? 'Kho Mẫu Motion Graphics Studio'
    : 'Kho Mẫu Motion Title Studio';
  const headerSubtitle = isMotionGraphic
    ? 'Chọn mẫu trình chiếu 2D / 3D hoặc đồ họa chuyển động để tùy biến ảnh, chữ, logo và xuất video'
    : 'Chọn mẫu tiêu đề chuyển động, Lower-Third hoặc Badge để sửa chữ trực tiếp trên Canvas và chèn vào Timeline';

  const handleExportJson = (t: UniversalMotionTemplate) => {
    const blob = exportUniversalTemplateJsonBlob(t);
    triggerBlobDownload(blob, `${t.metadata.code || t.metadata.id}.utemplate.json`);
  };

  const handleExportPack = async (t: UniversalMotionTemplate) => {
    const blob = await exportMotionPackBlob(t);
    triggerBlobDownload(blob, `${t.metadata.code || t.metadata.id}.motionpack`);
  };

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden select-none">
      <input
        ref={importInputRef}
        type="file"
        accept=".json,.utemplate.json,.motionpack,.zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) onImportFileSelected(f);
        }}
      />

      {/* Top Gallery Header */}
      <header className="px-4 sm:px-6 py-3.5 border-b border-white/[0.08] bg-[#111318] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          {onBackToEditor && (
            <button
              type="button"
              onClick={onBackToEditor}
              title={`Quay lại ${backLabel}`}
              className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="hidden sm:inline">{backLabel}</span>
            </button>
          )}
          <div className="w-9 h-9 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/40 flex items-center justify-center shrink-0">
            <LayoutGrid className="w-4 h-4 text-[#D4A359]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm sm:text-base font-bold text-white truncate">
                {headerTitle}
              </h1>
              <span className="text-[11px] font-mono tabular-nums text-[#D4A359] shrink-0">
                ({filtered.length}/{scopedTemplates.length})
              </span>
            </div>
            <p className="text-[11px] text-[#94A3B8] truncate hidden sm:block">
              {headerSubtitle}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
            <span className="hidden md:inline">Nhập .json / .motionpack</span>
            <span className="md:hidden">Nhập mẫu</span>
          </button>

          {isAdmin && onOpenLegacyAdminModal && (
            <button
              type="button"
              onClick={onOpenLegacyAdminModal}
              className="h-9 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#E4B872] hidden lg:flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Shield className="w-3.5 h-3.5" />
              <span>{legacyAdminLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onEnterCurrentEditor}
            className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Mở trình chỉnh sửa</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </header>

      {/* Filter & Search Bar */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-white/[0.08] bg-[#101217] flex flex-wrap items-center gap-2.5 shrink-0">
        <div className="relative flex-1 min-w-[200px] max-w-md">
          <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên mẫu, mã mẫu, phong cách..."
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#08090C] border border-white/10 focus:border-[#D4A359] text-xs text-white placeholder-[#64748B] focus:outline-none"
          />
        </div>

        {/* Aspect Ratio Filter / Preview Target */}
        <div className="flex items-center p-0.5 rounded-lg bg-[#08090C] border border-white/10 shrink-0">
          {ASPECT_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChangeAspectRatio(opt.id)}
              className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                aspectRatio === opt.id
                  ? 'bg-[#D4A359] text-[#08090C] font-bold'
                  : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Lọc theo chủ đề"
          className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-xs text-white focus:border-[#D4A359] focus:outline-none"
        >
          <option value="all">Tất cả chủ đề ({scopedTemplates.length})</option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {categoryLabelMap.get(c) ?? c}
            </option>
          ))}
        </select>

        {!isMotionGraphic && (
          <>
            <select
              value={rhythmFilter}
              onChange={(e) => setRhythmFilter(e.target.value as 'all' | OpeningTitleRhythm)}
              aria-label="Lọc theo nhịp chuyển động"
              className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-xs text-white focus:border-[#D4A359] focus:outline-none"
            >
              <option value="all">Tất cả nhịp</option>
              <option value="slow">Chậm rãi</option>
              <option value="rhythmic">Nhịp điệu</option>
              <option value="impact">Bùng nổ</option>
              <option value="experimental">Thể nghiệm</option>
            </select>

            <select
              value={durationFilter}
              onChange={(e) =>
                setDurationFilter(e.target.value as 'all' | 'short' | 'medium' | 'long')
              }
              aria-label="Lọc theo thời lượng"
              className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-xs text-white focus:border-[#D4A359] focus:outline-none"
            >
              <option value="all">Mọi thời lượng</option>
              <option value="short">Ngắn (≤ 3.5s)</option>
              <option value="medium">Vừa (3.5s – 5s)</option>
              <option value="long">Dài (&gt; 5s)</option>
            </select>
          </>
        )}

        {styles.length > 1 && (
          <select
            value={styleFilter}
            onChange={(e) => setStyleFilter(e.target.value)}
            aria-label="Lọc theo phong cách"
            className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-xs text-white focus:border-[#D4A359] focus:outline-none"
          >
            <option value="all">Tất cả phong cách</option>
            {styles.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => setFavoritesOnly((f) => !f)}
          className={`h-9 px-3 rounded-lg border text-xs font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
            favoritesOnly
              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E4B872]'
              : 'bg-[#08090C] border-white/10 text-[#9CA3AF] hover:text-white'
          }`}
        >
          <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
          <span>Yêu thích</span>
        </button>
      </div>

      {/* Responsive Template Grid */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {filtered.length === 0 ? (
          <div className="h-72 flex flex-col items-center justify-center text-center gap-2 text-[#94A3B8]">
            <LayoutGrid className="w-8 h-8 text-white/20" />
            <div className="text-sm font-medium text-white">Không tìm thấy mẫu phù hợp</div>
            <p className="text-xs max-w-sm">
              Thử xóa bộ lọc tìm kiếm hoặc nhập gói mẫu .utemplate.json / .motionpack từ máy.
            </p>
            {(search ||
              categoryFilter !== 'all' ||
              styleFilter !== 'all' ||
              rhythmFilter !== 'all' ||
              durationFilter !== 'all' ||
              favoritesOnly) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('all');
                  setStyleFilter('all');
                  setRhythmFilter('all');
                  setDurationFilter('all');
                  setFavoritesOnly(false);
                }}
                className="mt-2 h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-white cursor-pointer"
              >
                Đặt lại bộ lọc
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-w-[1600px] mx-auto">
            {filtered.map((tpl) => {
              const isActive = tpl.metadata.id === selectedTemplateId;
              const effectiveRatio: MotionTitleAspectRatio =
                aspectRatio === 'custom'
                  ? 'custom'
                  : tpl.aspectRatios.includes(aspectRatio)
                  ? aspectRatio
                  : tpl.canvas.defaultAspectRatio;
              const isUnpublished =
                tpl.metadata.status !== 'published' && tpl.metadata.status !== 'approved';
              return (
                <article
                  key={tpl.metadata.id}
                  onClick={() => onSelectTemplateAndEdit(tpl, effectiveRatio)}
                  className={`group rounded-xl overflow-hidden border bg-[#13161D] flex flex-col transition-colors cursor-pointer ${
                    isActive
                      ? 'border-[#D4A359] ring-1 ring-[#D4A359]/40'
                      : 'border-white/[0.08] hover:border-[#D4A359]/60'
                  }`}
                >
                  {/* Live Crisp Preview Stage */}
                  <div className="relative aspect-video bg-[#08090C] overflow-hidden border-b border-white/[0.06]">
                    <LiveUniversalPreviewCanvas template={tpl} aspectRatio={effectiveRatio} />

                    <div className="absolute top-2 left-2 flex items-center gap-1">
                      <span className="px-2 py-0.5 rounded bg-black/75 border border-white/10 text-[10px] font-mono tabular-nums text-[#E2E8F0]">
                        {tpl.metadata.subCategory || tpl.metadata.category}
                      </span>
                      {tpl.metadata.rhythmPreset && (
                        <span className="px-1.5 py-0.5 rounded bg-[#D4A359]/20 border border-[#D4A359]/35 text-[9.5px] font-medium text-[#E8C587]">
                          {RHYTHM_LABELS[tpl.metadata.rhythmPreset]}
                        </span>
                      )}
                      {isAdmin && isUnpublished && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/85 text-[#08090C] text-[9.5px] font-bold uppercase">
                          {tpl.metadata.status}
                        </span>
                      )}
                    </div>

                    <div className="absolute top-2 right-2 flex items-center gap-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewTemplate(tpl);
                        }}
                        title="Phóng to xem trước"
                        className="w-7 h-7 rounded-md bg-black/70 hover:bg-black/90 border border-white/10 flex items-center justify-center text-[#E2E8F0] hover:text-white cursor-pointer"
                      >
                        <Maximize2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFavoriteTemplateId(tpl.metadata.id);
                        }}
                        title="Đánh dấu yêu thích"
                        className="w-7 h-7 rounded-md bg-black/70 hover:bg-black/90 border border-white/10 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            tpl.metadata.isFavorite ? 'text-[#D4A359] fill-current' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {/* Card Details & Actions */}
                  <div className="p-3.5 flex-1 flex flex-col justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-[13px] font-semibold text-white truncate group-hover:text-[#E8C587] transition-colors">
                          {tpl.metadata.name}
                        </h3>
                        <span className="text-[10.5px] font-mono tabular-nums text-[#94A3B8] shrink-0">
                          {tpl.composition.durationSec.toFixed(1)}s
                        </span>
                      </div>
                      {tpl.metadata.description && (
                        <p className="text-[11px] text-[#94A3B8] line-clamp-2 leading-relaxed">
                          {tpl.metadata.description}
                        </p>
                      )}
                      <div className="text-[10.5px] font-mono tabular-nums text-[#64748B] truncate pt-0.5">
                        {tpl.aspectRatios.join(' · ')} · {tpl.layers.length} layers
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-2 border-t border-white/[0.06]">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectTemplateAndEdit(tpl, effectiveRatio);
                        }}
                        className="flex-1 h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Dùng & Chỉnh sửa</span>
                      </button>
                      {(isAdmin || tpl.kind === 'motion_title') && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onDuplicateTemplate(tpl);
                          }}
                          title="Nhân bản mẫu này"
                          className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[#CBD5E1] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Quick Enlarged Lightbox Preview */}
      {previewTemplate && (
        <div
          onClick={() => setPreviewTemplate(null)}
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl rounded-2xl bg-[#12151C] border border-white/15 shadow-2xl overflow-hidden flex flex-col"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-white truncate">
                  {previewTemplate.metadata.name}
                </h3>
                <p className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                  {previewTemplate.metadata.category} · {previewTemplate.metadata.subCategory} ·{' '}
                  {previewTemplate.composition.durationSec.toFixed(1)}s
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTemplate(null)}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/12 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 bg-[#08090C] flex items-center justify-center">
              <div className="w-full aspect-video rounded-xl overflow-hidden border border-white/10 bg-[#0B0D13]">
                <LiveUniversalPreviewCanvas
                  template={previewTemplate}
                  aspectRatio={
                    previewTemplate.aspectRatios.includes(aspectRatio)
                      ? aspectRatio
                      : previewTemplate.canvas.defaultAspectRatio
                  }
                  enlarged
                />
              </div>
            </div>

            <div className="px-4 py-3 border-t border-white/10 bg-[#13161D] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleExportJson(previewTemplate)}
                  className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileJson className="w-3.5 h-3.5 text-[#D4A359]" /> JSON
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportPack(previewTemplate)}
                  className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Package className="w-3.5 h-3.5 text-emerald-400" /> .motionpack
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  const chosen = previewTemplate;
                  const targetRatio = chosen.aspectRatios.includes(aspectRatio)
                    ? aspectRatio
                    : chosen.canvas.defaultAspectRatio;
                  setPreviewTemplate(null);
                  onSelectTemplateAndEdit(chosen, targetRatio);
                }}
                className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Sử dụng & Chỉnh sửa mẫu này</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
