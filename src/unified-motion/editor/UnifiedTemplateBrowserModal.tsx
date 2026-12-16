import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Copy,
  Download,
  FileJson,
  Package,
  Pencil,
  Play,
  Search,
  Star,
  Upload,
  X,
} from 'lucide-react';
import { AutoPreviewCanvas } from '../../motion-studio/components/AutoPreviewCanvas';
import { autoPreviewScheduler } from '../../motion-studio/engine/autoPreviewScheduler';
import { ALL_MOTION_TITLE_CATEGORIES } from '../../motion-title-studio/catalog/catalogIndex';
import { renderMotionTitleAtTime } from '../../motion-title-studio/engine/motionTitleRenderer';
import { resolveTargetCanvasDimensions } from '../../motion-title-studio/engine/responsiveLayoutEngine';
import { MotionTitleAspectRatio } from '../../motion-title-studio/types';
import {
  exportMotionPackBlob,
  exportUniversalTemplateJsonBlob,
  triggerBlobDownload,
} from '../motionPackCodec';
import { universalToMotionGraphic, universalToMotionTitle } from '../universalAdapter';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
  toggleFavoriteTemplateId,
} from '../universalRepository';
import { UniversalMotionTemplate, UniversalTemplateDomain } from '../universalTypes';

interface UnifiedTemplateBrowserModalProps {
  isOpen: boolean;
  domainFilter: UniversalTemplateDomain | 'all';
  aspectRatio: MotionTitleAspectRatio;
  selectedTemplateId?: string;
  isAdmin: boolean;
  onClose: () => void;
  onUseTemplate: (template: UniversalMotionTemplate) => void;
  onCustomizeTemplate: (template: UniversalMotionTemplate) => void;
  onDuplicateTemplate?: (template: UniversalMotionTemplate) => void;
  onImportFileSelected: (file: File) => void;
}

interface TitlePreviewSlot {
  canvas: HTMLCanvasElement;
  draw: (tSec: number) => void;
  durationSec: number;
  offsetSec: number;
  inView: boolean;
  lastRenderedAt: number;
}

class UniversalTitlePreviewScheduler {
  private slots = new Map<HTMLCanvasElement, TitlePreviewSlot>();
  private observer: IntersectionObserver | null = null;
  private rafId: number | null = null;
  private cursor = 0;

  private ensureObserver(): IntersectionObserver | null {
    if (typeof window === 'undefined' || typeof IntersectionObserver === 'undefined') {
      return null;
    }
    if (!this.observer) {
      this.observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const canvas = entry.target as HTMLCanvasElement;
            const slot = this.slots.get(canvas);
            if (!slot) continue;
            const wasInView = slot.inView;
            slot.inView = entry.isIntersecting;
            if (slot.inView && !wasInView) {
              if (slot.lastRenderedAt === 0) {
                try {
                  const t = ((performance.now() / 1000) + slot.offsetSec) % Math.max(1, slot.durationSec);
                  slot.draw(t);
                  slot.lastRenderedAt = performance.now();
                } catch {
                  // ignore individual draw error
                }
              }
              this.ensureLoop();
            }
          }
        },
        { rootMargin: '120px 0px' }
      );
    }
    return this.observer;
  }

  private ensureLoop(): void {
    if (this.rafId !== null || autoPreviewScheduler.isPaused()) return;
    const hasActive = Array.from(this.slots.values()).some((s) => s.inView);
    if (!hasActive) return;

    const tick = (now: number) => {
      this.rafId = null;
      if (autoPreviewScheduler.isPaused()) return;

      const active = Array.from(this.slots.values()).filter((s) => s.inView);
      if (active.length === 0) return;

      const maxPerTick = Math.min(active.length, 3);
      let rendered = 0;
      const total = active.length;

      for (let step = 0; step < total && rendered < maxPerTick; step += 1) {
        const idx = (this.cursor + step) % total;
        const slot = active[idx];
        if (now - slot.lastRenderedAt >= 58) {
          try {
            const t = ((now / 1000) + slot.offsetSec) % Math.max(1, slot.durationSec);
            slot.draw(t);
          } catch {
            // ignore individual card draw errors
          }
          slot.lastRenderedAt = now;
          rendered += 1;
        }
      }

      this.cursor = (this.cursor + 1) % Math.max(1, total);
      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  register(
    canvas: HTMLCanvasElement,
    draw: (tSec: number) => void,
    durationSec: number,
    offsetSec: number
  ): () => void {
    this.unregister(canvas);

    const slot: TitlePreviewSlot = {
      canvas,
      draw,
      durationSec,
      offsetSec,
      inView: false,
      lastRenderedAt: 0,
    };

    this.slots.set(canvas, slot);
    const obs = this.ensureObserver();
    if (obs) {
      obs.observe(canvas);
    } else {
      slot.inView = true;
      try {
        draw(Math.min(durationSec * 0.45, 2));
      } catch {
        // ignore
      }
      this.ensureLoop();
    }

    return () => this.unregister(canvas);
  }

  unregister(canvas: HTMLCanvasElement): void {
    const existing = this.slots.get(canvas);
    if (!existing) return;
    this.observer?.unobserve(canvas);
    this.slots.delete(canvas);
  }

  syncPauseState(paused: boolean): void {
    if (paused) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    } else {
      this.ensureLoop();
    }
  }
}

const titlePreviewScheduler = new UniversalTitlePreviewScheduler();

export const LiveUniversalPreviewCanvas: React.FC<{
  template: UniversalMotionTemplate;
  aspectRatio: MotionTitleAspectRatio;
  enlarged?: boolean;
}> = ({ template, aspectRatio, enlarged = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [schedulerPaused, setSchedulerPaused] = useState(() =>
    !enlarged && autoPreviewScheduler.isPaused()
  );
  const [fontTick, setFontTick] = useState(0);

  useEffect(() => {
    if (enlarged) {
      setSchedulerPaused(false);
      return;
    }
    setSchedulerPaused(autoPreviewScheduler.isPaused());
    return autoPreviewScheduler.subscribePause((paused) => {
      setSchedulerPaused(paused);
      titlePreviewScheduler.syncPauseState(paused);
    });
  }, [enlarged]);

  const mtTemplate = useMemo(() => universalToMotionTitle(template), [template]);
  const mgTemplate = useMemo(
    () => (template.kind === 'motion_graphic' ? universalToMotionGraphic(template) : null),
    [template]
  );

  useEffect(() => {
    if (typeof document === 'undefined' || !document.fonts?.ready) return;
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) setFontTick((n) => n + 1);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (mgTemplate && !enlarged) return; // Handled by AutoPreviewCanvas
    const canvas = canvasRef.current;
    if (!canvas) return;
    const resolvedDims = resolveTargetCanvasDimensions(
      aspectRatio,
      template.canvas.dimensions.custom ?? template.canvas.customDimensions,
      mtTemplate.canvasDimensions
    );
    const maxSide = enlarged ? 960 : 400;
    const scale = maxSide / Math.max(1, resolvedDims.width, resolvedDims.height);
    const w = Math.max(120, Math.round(resolvedDims.width * scale));
    const h = Math.max(120, Math.round(resolvedDims.height * scale));
    const dpr = enlarged
      ? Math.min(2, Math.max(1.25, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1))
      : 1;
    const physicalW = Math.round(w * dpr);
    const physicalH = Math.round(h * dpr);
    if (canvas.width !== physicalW || canvas.height !== physicalH) {
      canvas.width = physicalW;
      canvas.height = physicalH;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const payload = {
      templateId: mtTemplate.id,
      templateSnapshot: mtTemplate,
      aspectRatio,
      customDimensions:
        aspectRatio === 'custom'
          ? { width: resolvedDims.width, height: resolvedDims.height }
          : undefined,
      userValues: {},
      userColors: {},
      userLogos: {},
    };

    const draw = (tSec: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = enlarged ? 'high' : 'medium';
      ctx.clearRect(0, 0, w, h);
      if (mtTemplate.background.mode === 'transparent') {
        ctx.fillStyle = '#0B0D13';
        ctx.fillRect(0, 0, w, h);
      }
      renderMotionTitleAtTime(ctx, payload, w, h, tSec);
    };

    if (!enlarged) {
      if (schedulerPaused) {
        draw(Math.min(mtTemplate.duration * 0.45, 2));
        return;
      }
      const offset = ((template.preview.seed || 1) % 7) * 0.35;
      return titlePreviewScheduler.register(canvas, draw, mtTemplate.duration, offset);
    }

    let raf = 0;
    const start = performance.now();
    let lastDraw = 0;
    const interval = 30;
    const offset = ((template.preview.seed || 1) % 7) * 0.35;

    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - lastDraw < interval) return;
      lastDraw = now;
      const t = ((now - start) / 1000 + offset) % Math.max(1, mtTemplate.duration);
      draw(t);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [mtTemplate, mgTemplate, aspectRatio, schedulerPaused, enlarged, template.preview.seed, fontTick]);

  if (mgTemplate && !enlarged) {
    const mgRatio = aspectRatio === '9:16' || aspectRatio === '1:1' ? aspectRatio : '16:9';
    return (
      <div className="relative w-full h-full overflow-hidden">
        <AutoPreviewCanvas
          template={mgTemplate}
          ratio={mgRatio}
          className="w-full h-full object-cover"
        />
      </div>
    );
  }

  return <canvas ref={canvasRef} className="w-full h-full object-contain block" />;
};

export const UnifiedTemplateBrowserModal: React.FC<UnifiedTemplateBrowserModalProps> = ({
  isOpen,
  domainFilter,
  aspectRatio,
  selectedTemplateId,
  isAdmin,
  onClose,
  onUseTemplate,
  onCustomizeTemplate,
  onDuplicateTemplate,
  onImportFileSelected,
}) => {
  const [templates, setTemplates] = useState<UniversalMotionTemplate[]>(() =>
    listAllUniversalTemplates(domainFilter !== 'motion_title', isAdmin)
  );
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [styleFilter, setStyleFilter] = useState('all');
  const [rhythmFilter, setRhythmFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [detailTemplate, setDetailTemplate] = useState<UniversalMotionTemplate | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setTemplates(listAllUniversalTemplates(domainFilter !== 'motion_title', isAdmin));
    const unsub = subscribeUniversalMotionRepo(() => {
      setTemplates(listAllUniversalTemplates(domainFilter !== 'motion_title', isAdmin));
    });
    return unsub;
  }, [isOpen, domainFilter, isAdmin]);

  useEffect(() => {
    if (!isOpen) return;
    autoPreviewScheduler.setPaused(Boolean(detailTemplate));
    return () => autoPreviewScheduler.setPaused(false);
  }, [isOpen, detailTemplate]);

  const scopedTemplates = useMemo(() => {
    if (domainFilter === 'all') return templates;
    return templates.filter((t) => t.kind === domainFilter);
  }, [templates, domainFilter]);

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
      if (categoryFilter !== 'all' && String(t.metadata.category) !== categoryFilter) return false;
      if (rhythmFilter !== 'all' && t.metadata.rhythmPreset !== rhythmFilter) return false;
      if (
        styleFilter !== 'all' &&
        (t.metadata.designLanguage || t.metadata.subCategory) !== styleFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.metadata.name.toLowerCase().includes(q) ||
        t.metadata.subCategory.toLowerCase().includes(q) ||
        t.metadata.description.toLowerCase().includes(q)
      );
    });
  }, [scopedTemplates, favoritesOnly, categoryFilter, styleFilter, rhythmFilter, search]);

  if (!isOpen) return null;

  const handleExportJson = (t: UniversalMotionTemplate) => {
    const blob = exportUniversalTemplateJsonBlob(t);
    triggerBlobDownload(blob, `${t.metadata.code || t.metadata.id}.utemplate.json`);
  };

  const handleExportPack = async (t: UniversalMotionTemplate) => {
    const blob = await exportMotionPackBlob(t);
    triggerBlobDownload(blob, `${t.metadata.code || t.metadata.id}.motionpack`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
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

      <div className="w-full max-w-6xl h-[90vh] rounded-2xl bg-[#0F1116] border border-white/12 shadow-2xl flex flex-col overflow-hidden text-xs">
        {/* Top Browser Bar */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#13161D] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-white">
              Thư viện Mẫu Chuyển Động
            </h2>
            <p className="text-[11px] text-[#94A3B8] tabular-nums">
              {filtered.length} / {scopedTemplates.length} mẫu · Xem trước trực tiếp · Tương thích Universal v2.0
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="min-h-[36px] px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-white font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 text-[#D4A359]" /> Nhập .json / .motionpack
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-lg bg-white/5 hover:bg-white/12 flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Strip */}
        <div className="px-4 py-2.5 border-b border-white/[0.08] bg-[#111318] flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên mẫu, phong cách, nhóm..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#08090C] border border-white/10 text-white placeholder-[#64748B] focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-white"
          >
            <option value="all">Tất cả nhóm</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {categoryLabelMap.get(c) ?? c}
              </option>
            ))}
          </select>

          <select
            value={rhythmFilter}
            onChange={(e) => setRhythmFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-white"
          >
            <option value="all">Tất cả nhịp</option>
            <option value="slow">Chậm rãi (Slow)</option>
            <option value="rhythmic">Có nhịp điệu (Rhythmic)</option>
            <option value="impact">Bùng nổ (Impact)</option>
            <option value="experimental">Thể nghiệm (Experimental)</option>
          </select>

          <select
            value={styleFilter}
            onChange={(e) => setStyleFilter(e.target.value)}
            className="h-9 px-2.5 rounded-lg bg-[#08090C] border border-white/10 text-white"
          >
            <option value="all">Tất cả phong cách</option>
            {styles.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setFavoritesOnly((f) => !f)}
            className={`h-9 px-3 rounded-lg border flex items-center gap-1.5 font-medium cursor-pointer whitespace-nowrap ${
              favoritesOnly
                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E4B872]'
                : 'bg-[#08090C] border-white/10 text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} /> Yêu thích
          </button>
        </div>

        {/* Main Body: Grid + Optional Enlarged Detail Preview */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-4">
            {filtered.length === 0 ? (
              <div className="h-60 flex flex-col items-center justify-center text-[#94A3B8]">
                Không tìm thấy mẫu phù hợp với bộ lọc hiện tại.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3.5">
                {filtered.map((tpl) => {
                  const isCurrent = tpl.metadata.id === selectedTemplateId;
                  const isPreviewing = detailTemplate?.metadata.id === tpl.metadata.id;
                  return (
                    <div
                      key={tpl.metadata.id}
                      onClick={() => setDetailTemplate(tpl)}
                      className={`group rounded-xl overflow-hidden border bg-[#13161E] transition-colors cursor-pointer ${
                        isPreviewing || isCurrent
                          ? 'border-[#D4A359]'
                          : 'border-white/10 hover:border-white/25'
                      }`}
                    >
                      <div className="relative aspect-video bg-[#08090C] overflow-hidden">
                        <LiveUniversalPreviewCanvas template={tpl} aspectRatio={aspectRatio} />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFavoriteTemplateId(tpl.metadata.id);
                          }}
                          title="Đánh dấu yêu thích"
                          className="absolute top-2 right-2 w-7 h-7 rounded-md bg-black/65 hover:bg-black/85 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              tpl.metadata.isFavorite ? 'text-[#D4A359] fill-current' : ''
                            }`}
                          />
                        </button>
                      </div>

                      <div className="p-3 space-y-1">
                        <div className="font-semibold text-white truncate group-hover:text-[#E4B872] transition-colors">
                          {tpl.metadata.name}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] truncate tabular-nums">
                          {tpl.metadata.subCategory} · {tpl.metadata.designLanguage ?? 'Studio'} ·{' '}
                          {tpl.composition.durationSec.toFixed(1)}s
                        </div>
                        <div className="text-[10.5px] text-[#64748B] truncate font-mono tabular-nums">
                          {tpl.aspectRatios.join(' / ')} · {tpl.layers.length} layers
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Enlarged Preview & Actions Inspector */}
          {detailTemplate && (
            <div className="w-full sm:w-[360px] lg:w-[400px] border-l border-white/10 bg-[#12151C] flex flex-col shrink-0 overflow-y-auto">
              <div className="p-4 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#D4A359]">Xem trước chi tiết</span>
                  <button
                    type="button"
                    onClick={() => setDetailTemplate(null)}
                    className="w-7 h-7 rounded bg-white/5 hover:bg-white/10 flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="aspect-video rounded-xl overflow-hidden border border-white/12 bg-[#08090C]">
                  <LiveUniversalPreviewCanvas
                    template={detailTemplate}
                    aspectRatio={aspectRatio}
                    enlarged
                  />
                </div>

                <div className="space-y-1">
                  <h3 className="text-base font-bold text-white">{detailTemplate.metadata.name}</h3>
                  <div className="text-[11px] text-[#94A3B8] tabular-nums">
                    {detailTemplate.metadata.category} · {detailTemplate.metadata.subCategory} ·{' '}
                    {detailTemplate.composition.durationSec.toFixed(1)}s ·{' '}
                    {detailTemplate.aspectRatios.join(' / ')}
                  </div>
                  {detailTemplate.metadata.description && (
                    <p className="text-[11.5px] text-[#CBD5E1] pt-1 leading-relaxed">
                      {detailTemplate.metadata.description}
                    </p>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      onUseTemplate(detailTemplate);
                      onClose();
                    }}
                    className="w-full min-h-[42px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Play className="w-4 h-4 fill-current" /> Sử dụng mẫu này
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onCustomizeTemplate(detailTemplate);
                      onClose();
                    }}
                    className="w-full min-h-[40px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-white font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#D4A359]" /> Tùy chỉnh trên Canvas
                  </button>

                  {onDuplicateTemplate && (isAdmin || detailTemplate.kind === 'motion_title') && (
                    <button
                      type="button"
                      onClick={() => {
                        onDuplicateTemplate(detailTemplate);
                        onClose();
                      }}
                      className="w-full min-h-[38px] px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] text-[#E2E8F0] font-medium flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" /> Nhân bản để chỉnh sửa riêng
                    </button>
                  )}
                </div>

                <div className="pt-2 border-t border-white/10 space-y-1.5">
                  <div className="text-[11px] font-semibold text-[#94A3B8]">
                    Xuất Template dùng chung
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => handleExportJson(detailTemplate)}
                      className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-white/10 border border-white/10 text-[#E2E8F0] font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <FileJson className="w-3.5 h-3.5 text-[#D4A359]" /> JSON
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportPack(detailTemplate)}
                      className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-white/10 border border-white/10 text-[#E2E8F0] font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Package className="w-3.5 h-3.5 text-emerald-400" /> .motionpack
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
