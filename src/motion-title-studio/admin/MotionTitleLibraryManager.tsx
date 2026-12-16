import React, { useMemo, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileCheck2,
  Filter,
  Search,
  ShieldAlert,
  Star,
  X,
} from 'lucide-react';
import {
  ALL_MOTION_TITLE_CATEGORIES,
  MOTION_TITLE_CATEGORIES,
} from '../catalog/catalogIndex';
import { summarizeLegacyAudit } from '../catalog/legacyAuditInventory';
import { MotionTitleThumbnailCard } from '../components/MotionTitleThumbnailCard';
import { runTemplateQualityReview, TemplateQualityReviewReport } from '../engine/templateQualityReview';
import { auditTemplateSimilarity, TemplateSimilarityAuditResult } from '../engine/templateSimilarityAudit';
import {
  bulkUpdateMotionTitleStatus,
  duplicateMotionTitleTemplate,
  exportMotionTitleTemplatesJson,
  setMotionTitleStatus,
  toggleMotionTitleFavorite,
} from '../motionTitleRepository';
import {
  MotionDesignLanguage,
  MotionLegacyDisposition,
  MotionQualityTier,
  MotionTechnique,
  MotionTemplateStatus,
  MotionTitleAspectRatio,
  MotionTitleCategory,
  MotionTitleTemplate,
} from '../types';

export const ALL_DESIGN_LANGUAGES: MotionDesignLanguage[] = [
  'Corporate',
  'Broadcast',
  'Editorial',
  'Cinematic',
  'Minimal',
  'Luxury',
  'Technology',
  'Brutalist',
  'Sport',
  'Swiss Graphic Design',
  'Modern Typography',
  'Geometric',
  'Experimental',
];

export const ALL_QUALITY_TIERS: MotionQualityTier[] = [
  'Essential',
  'Professional',
  'Advanced',
  'Signature',
];

export const CANONICAL_TECHNIQUES: MotionTechnique[] = [
  'trim_path',
  'stroke_reveal',
  'mask_reveal',
  'linear_wipe',
  'radial_wipe',
  'stagger',
  'kinetic_typography',
  'tracking',
  'split_panel',
  'geometric_assembly',
  'geometric_collapse',
  'scale_overshoot',
  'rotation_reveal',
  'parallax',
  'light_sweep',
  'blur_reveal',
  'directional_motion',
  'path_motion',
  'shape_morph',
  'char_by_char',
  'typewriter',
  'split_text',
  'word_stagger',
  'line_reveal',
  'crop_reveal',
  'pop',
  'elastic',
];

const STATUS_LABELS: Record<MotionTemplateStatus, string> = {
  draft: 'Bản nháp',
  testing: 'Thử nghiệm',
  in_review: 'Chờ duyệt',
  approved: 'Đã duyệt',
  published: 'Đang phát hành',
  archived: 'Lưu trữ',
};

const DISPOSITION_LABELS: Record<MotionLegacyDisposition, string> = {
  keep: 'Giữ nguyên',
  upgrade: 'Nâng cấp',
  redesign: 'Thiết kế lại',
  remove: 'Loại bỏ',
};

interface MotionTitleLibraryManagerProps {
  templates: MotionTitleTemplate[];
  mode: 'library' | 'legacy_audit';
  onEditInDesigner: (template: MotionTitleTemplate) => void;
  onNotify: (message: string, isError?: boolean) => void;
}

export const MotionTitleLibraryManager: React.FC<MotionTitleLibraryManagerProps> = ({
  templates,
  mode,
  onEditInDesigner,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MotionTitleCategory | 'all'>('all');
  const [languageFilter, setLanguageFilter] = useState<MotionDesignLanguage | 'all'>('all');
  const [techniqueFilter, setTechniqueFilter] = useState<MotionTechnique | 'all'>('all');
  const [tierFilter, setTierFilter] = useState<MotionQualityTier | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<MotionTemplateStatus | 'all'>('all');
  const [aspectFilter, setAspectFilter] = useState<MotionTitleAspectRatio | 'all'>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [dispositionFilter, setDispositionFilter] = useState<MotionLegacyDisposition | 'all'>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [inspectedTemplate, setInspectedTemplate] = useState<MotionTitleTemplate | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const previewAspect: MotionTitleAspectRatio = aspectFilter === 'all' ? '16:9' : aspectFilter;

  const categoryProgress = useMemo(() => {
    return ALL_MOTION_TITLE_CATEGORIES.map((cat) => {
      const items = templates.filter((t) => t.category === cat.id);
      const approved = items.filter((t) => t.status === 'approved' || t.status === 'published').length;
      const inReview = items.filter((t) => t.status === 'in_review').length;
      const draft = items.filter((t) => t.status === 'draft').length;
      return {
        ...cat,
        total: items.length,
        approved,
        inReview,
        draft,
      };
    });
  }, [templates]);

  const legacySummary = useMemo(() => summarizeLegacyAudit(templates), [templates]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (mode === 'legacy_audit') {
        if (!t.legacyDisposition) return false;
        if (dispositionFilter !== 'all' && t.legacyDisposition !== dispositionFilter) return false;
      }
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (languageFilter !== 'all' && t.designLanguage !== languageFilter) return false;
      if (tierFilter !== 'all' && t.qualityTier !== tierFilter) return false;
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (aspectFilter !== 'all' && !t.supportedAspectRatios.includes(aspectFilter)) return false;
      if (favoritesOnly && !t.isFavorite) return false;
      if (
        techniqueFilter !== 'all' &&
        !t.layers.some((l) => l.animation.technique === techniqueFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q) ||
        t.subCategory.toLowerCase().includes(q) ||
        (t.designLanguage ?? '').toLowerCase().includes(q) ||
        (t.layoutType ?? '').toLowerCase().includes(q) ||
        t.designConcept.toLowerCase().includes(q)
      );
    });
  }, [
    templates,
    mode,
    dispositionFilter,
    categoryFilter,
    languageFilter,
    tierFilter,
    statusFilter,
    aspectFilter,
    favoritesOnly,
    techniqueFilter,
    searchQuery,
  ]);

  const inspectedAudit: {
    qa: TemplateQualityReviewReport;
    similarity: TemplateSimilarityAuditResult;
  } | null = useMemo(() => {
    if (!inspectedTemplate) return null;
    return {
      qa: runTemplateQualityReview(inspectedTemplate),
      similarity: auditTemplateSimilarity(inspectedTemplate, templates),
    };
  }, [inspectedTemplate, templates]);

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleBulkStatus = async (status: MotionTemplateStatus) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setBusyAction(true);
    try {
      const updated = await bulkUpdateMotionTitleStatus(ids, status);
      setSelectedIds(new Set());
      onNotify(`Đã chuyển ${updated} mẫu sang trạng thái "${STATUS_LABELS[status]}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi cập nhật hàng loạt', true);
    } finally {
      setBusyAction(false);
    }
  };

  const handleBulkExport = () => {
    const targets =
      selectedIds.size > 0
        ? templates.filter((t) => selectedIds.has(t.id))
        : filteredTemplates;
    if (targets.length === 0) return;
    const json = exportMotionTitleTemplatesJson(targets);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `motion-title-batch-${targets.length}.json`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify(`Đã xuất ${targets.length} mẫu ra tệp JSON.`);
  };

  const handleQuickStatus = async (tpl: MotionTitleTemplate, status: MotionTemplateStatus) => {
    try {
      await setMotionTitleStatus(tpl.id, status);
      onNotify(`"${tpl.name}" -> ${STATUS_LABELS[status]}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Không thể đổi trạng thái', true);
    }
  };

  const handleQuickDuplicate = async (tpl: MotionTitleTemplate) => {
    try {
      const copy = await duplicateMotionTitleTemplate(tpl);
      onNotify(`Đã nhân bản thành bản nháp "${copy.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lỗi nhân bản mẫu', true);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0B0C0E] text-[#F1F5F9]">
      {/* Roadmap & Audit Summary Strip */}
      <div className="p-4 border-b border-white/10 bg-[#101218] space-y-3 shrink-0">
        {mode === 'library' ? (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
            {categoryProgress.map((cat) => {
              const active = categoryFilter === cat.id;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() =>
                    setCategoryFilter((prev) => (prev === cat.id ? 'all' : cat.id))
                  }
                  className={`text-left p-2.5 rounded-lg border transition-colors ${
                    active
                      ? 'bg-[#D4A359]/15 border-[#D4A359] text-white'
                      : 'bg-[#151821] border-white/10 hover:border-white/25 text-[#CBD5E1]'
                  }`}
                >
                  <div className="text-[11px] font-semibold truncate">{cat.shortLabel}</div>
                  <div className="mt-1 flex items-baseline justify-between gap-1 font-mono tabular-nums">
                    <span className="text-sm font-bold text-white">
                      {cat.approved}/{cat.targetCount}
                    </span>
                    {cat.inReview > 0 && (
                      <span className="text-[10px] text-amber-300">
                        +{cat.inReview} chờ duyệt
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {(
              [
                { key: 'all', label: 'Tổng 60 mẫu gốc', count: legacySummary.totalAudited, tone: 'text-white' },
                { key: 'keep', label: 'Giữ nguyên', count: legacySummary.keep, tone: 'text-emerald-400' },
                { key: 'upgrade', label: 'Nâng cấp', count: legacySummary.upgrade, tone: 'text-sky-400' },
                { key: 'redesign', label: 'Thiết kế lại', count: legacySummary.redesign, tone: 'text-amber-300' },
                { key: 'remove', label: 'Đề xuất loại bỏ', count: legacySummary.remove, tone: 'text-rose-400' },
              ] as Array<{ key: MotionLegacyDisposition | 'all'; label: string; count: number; tone: string }>
            ).map((bucket) => {
              const active = dispositionFilter === bucket.key;
              return (
                <button
                  key={bucket.key}
                  type="button"
                  onClick={() => setDispositionFilter(bucket.key)}
                  className={`p-2.5 rounded-lg border text-left transition-colors ${
                    active
                      ? 'bg-[#D4A359]/15 border-[#D4A359]'
                      : 'bg-[#151821] border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="text-[11px] text-[#94A3B8]">{bucket.label}</div>
                  <div className={`text-lg font-bold font-mono tabular-nums ${bucket.tone}`}>
                    {bucket.count}
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {/* Filter Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên, mã ID, Design Language, Layout..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as MotionTitleCategory | 'all')}
            className="px-2.5 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white"
          >
            <option value="all">Tất cả chủ đề & nhóm</option>
            {ALL_MOTION_TITLE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value as MotionDesignLanguage | 'all')}
            className="px-2.5 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white"
          >
            <option value="all">Ngôn ngữ thiết kế (13)</option>
            {ALL_DESIGN_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>
                {lang}
              </option>
            ))}
          </select>

          <select
            value={techniqueFilter}
            onChange={(e) => setTechniqueFilter(e.target.value as MotionTechnique | 'all')}
            className="px-2.5 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white"
          >
            <option value="all">Kỹ thuật chuyển động</option>
            {CANONICAL_TECHNIQUES.map((tech) => (
              <option key={tech} value={tech}>
                {tech}
              </option>
            ))}
          </select>

          <select
            value={tierFilter}
            onChange={(e) => setTierFilter(e.target.value as MotionQualityTier | 'all')}
            className="px-2.5 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white"
          >
            <option value="all">Cấp độ (4)</option>
            {ALL_QUALITY_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                {tier}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as MotionTemplateStatus | 'all')}
            className="px-2.5 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="published">Đang phát hành (Published)</option>
            <option value="approved">Đã duyệt (Approved)</option>
            <option value="testing">Thử nghiệm (Testing)</option>
            <option value="in_review">Chờ duyệt (In Review)</option>
            <option value="draft">Bản nháp (Draft)</option>
            <option value="archived">Lưu trữ (Archived)</option>
          </select>

          <select
            value={aspectFilter}
            onChange={(e) => setAspectFilter(e.target.value as MotionTitleAspectRatio | 'all')}
            className="px-2.5 py-1.5 rounded-lg bg-[#161922] border border-white/10 text-xs text-white"
          >
            <option value="all">Tỷ lệ (16:9 / 9:16 / 1:1 / Custom)</option>
            <option value="16:9">16:9 Ngang</option>
            <option value="9:16">9:16 Dọc</option>
            <option value="1:1">1:1 Vuông</option>
            <option value="custom">Custom (W×H)</option>
          </select>

          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium flex items-center gap-1.5 whitespace-nowrap ${
              favoritesOnly
                ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                : 'bg-[#161922] border-white/10 text-[#CBD5E1] hover:text-white'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-amber-400 text-amber-400' : ''}`} />
            Yêu thích
          </button>
        </div>

        {/* Bulk Governance Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs">
          <div className="flex items-center gap-2 text-[#94A3B8]">
            <Filter className="w-3.5 h-3.5" />
            <span className="font-mono tabular-nums">
              Hiển thị {filteredTemplates.length} / {templates.length} mẫu
            </span>
            {selectedIds.size > 0 && (
              <span className="text-[#E4B872] font-semibold font-mono tabular-nums">
                · Đã chọn {selectedIds.size}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                setSelectedIds(
                  selectedIds.size === filteredTemplates.length && filteredTemplates.length > 0
                    ? new Set()
                    : new Set(filteredTemplates.map((t) => t.id))
                )
              }
              className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-xs text-[#CBD5E1] whitespace-nowrap"
            >
              {selectedIds.size === filteredTemplates.length && filteredTemplates.length > 0
                ? 'Bỏ chọn hết'
                : 'Chọn đang hiển thị'}
            </button>

            {selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleBulkStatus('approved')}
                  className="px-2.5 py-1 rounded bg-emerald-600/80 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1 whitespace-nowrap"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Duyệt phát hành ({selectedIds.size})
                </button>
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => handleBulkStatus('archived')}
                  className="px-2.5 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 font-medium flex items-center gap-1 whitespace-nowrap"
                >
                  <Archive className="w-3.5 h-3.5" /> Lưu trữ
                </button>
              </>
            )}

            <button
              type="button"
              onClick={handleBulkExport}
              className="px-2.5 py-1 rounded bg-white/5 hover:bg-white/10 text-[#CBD5E1] flex items-center gap-1 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" /> Xuất JSON ({selectedIds.size > 0 ? selectedIds.size : filteredTemplates.length})
            </button>
          </div>
        </div>
      </div>

      {/* Main Content: Grid + Optional QA/Similarity Inspector */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {filteredTemplates.length === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-[#64748B]">
              Không có mẫu nào khớp tiêu chí lọc hiện tại.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-4">
              {filteredTemplates.map((tpl) => {
                const isSelected = selectedIds.has(tpl.id);
                const statusColor =
                  tpl.status === 'approved' || tpl.status === 'published'
                    ? 'text-emerald-400'
                    : tpl.status === 'in_review'
                      ? 'text-amber-300'
                      : tpl.status === 'archived'
                        ? 'text-rose-400'
                        : 'text-slate-400';

                return (
                  <div
                    key={tpl.id}
                    className={`rounded-xl border bg-[#12141A] flex flex-col overflow-hidden transition-colors ${
                      isSelected
                        ? 'border-[#D4A359] ring-1 ring-[#D4A359]/40'
                        : 'border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="p-2 flex items-center justify-between gap-2 border-b border-white/5 bg-[#151821]">
                      <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectId(tpl.id)}
                          className="accent-[#D4A359]"
                        />
                        <span className={`font-semibold ${statusColor}`}>
                          {STATUS_LABELS[tpl.status]}
                        </span>
                      </label>

                      <div className="flex items-center gap-1">
                        {tpl.batchTag && (
                          <span className="text-[10px] font-mono text-amber-300">
                            {tpl.batchTag}
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => void toggleMotionTitleFavorite(tpl.id)}
                          className="p-1 text-[#94A3B8] hover:text-amber-300"
                          title="Đánh dấu yêu thích"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              tpl.isFavorite ? 'fill-amber-400 text-amber-400' : ''
                            }`}
                          />
                        </button>
                      </div>
                    </div>

                    <div className="p-2 pb-0">
                      <MotionTitleThumbnailCard
                        template={tpl}
                        aspectRatio={previewAspect}
                        selected={inspectedTemplate?.id === tpl.id}
                        onSelect={(t) => setInspectedTemplate(t)}
                      />
                    </div>

                    {/* Metadata line + Legacy disposition note */}
                    <div className="px-3 pt-2 pb-2 space-y-1.5 text-[11px] flex-1">
                      <div className="text-[#CBD5E1] truncate">
                        {tpl.designLanguage ?? tpl.subCategory} · {tpl.layoutType ?? 'Centered'} ·{' '}
                        {tpl.qualityTier ?? 'Professional'}
                      </div>
                      {tpl.legacyDisposition && (
                        <div className="text-[11px] text-[#94A3B8] leading-snug">
                          <span className="font-semibold text-[#E4B872]">
                            {DISPOSITION_LABELS[tpl.legacyDisposition]}:
                          </span>{' '}
                          {tpl.legacyAuditNote}
                        </div>
                      )}
                    </div>

                    {/* Card Quick Actions */}
                    <div className="px-2.5 pb-2.5 pt-1.5 border-t border-white/5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onEditInDesigner(tpl)}
                        className="flex-1 px-2 py-1 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] text-[11px] font-bold flex items-center justify-center gap-1 whitespace-nowrap"
                      >
                        <Edit3 className="w-3 h-3" /> Sửa Layer
                      </button>

                      <button
                        type="button"
                        onClick={() => setInspectedTemplate(tpl)}
                        className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[11px] text-[#CBD5E1] flex items-center gap-1 whitespace-nowrap"
                        title="Kiểm tra 10 tiêu chí QA & Trùng lặp"
                      >
                        <FileCheck2 className="w-3 h-3" /> QA
                      </button>

                      <button
                        type="button"
                        onClick={() => void handleQuickDuplicate(tpl)}
                        className="p-1 rounded bg-white/5 hover:bg-white/10 text-[#CBD5E1]"
                        title="Nhân bản"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      {tpl.status !== 'approved' && tpl.status !== 'published' ? (
                        <button
                          type="button"
                          onClick={() => void handleQuickStatus(tpl, 'approved')}
                          className="px-2 py-1 rounded bg-emerald-600/25 hover:bg-emerald-600/40 text-emerald-300 text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap"
                        >
                          <Check className="w-3 h-3" /> Duyệt
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleQuickStatus(tpl, 'archived')}
                          className="p-1 rounded bg-white/5 hover:bg-rose-500/20 text-[#94A3B8] hover:text-rose-300"
                          title="Lưu trữ (ẩn khỏi User Library)"
                        >
                          <Archive className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Slide-in Panel: 10-Point QA & Similarity Audit */}
        {inspectedTemplate && inspectedAudit && (
          <aside className="w-full max-w-[380px] border-l border-white/10 bg-[#101218] flex flex-col min-h-0 overflow-hidden shrink-0">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-xs font-bold text-white truncate">
                  Kiểm định QA & Trùng lặp
                </div>
                <div className="text-[11px] text-[#94A3B8] truncate">
                  {inspectedTemplate.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInspectedTemplate(null)}
                className="p-1 rounded hover:bg-white/10 text-[#94A3B8] hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
              {/* Similarity Audit Block */}
              <div className="p-3 rounded-lg bg-[#151822] border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4 text-[#D4A359]" />
                    Template Similarity Audit
                  </span>
                  <span
                    className={`font-mono tabular-nums font-bold ${
                      inspectedAudit.similarity.verdict === 'duplicate'
                        ? 'text-rose-400'
                        : inspectedAudit.similarity.verdict === 'review'
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    Tối đa {inspectedAudit.similarity.maxScore}%
                  </span>
                </div>
                <div className="space-y-1.5">
                  {inspectedAudit.similarity.matches.slice(0, 3).map((m) => (
                    <div
                      key={m.templateId}
                      className="p-2 rounded bg-[#0E1016] border border-white/5 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-medium text-white truncate">{m.templateName}</span>
                        <span className="font-mono tabular-nums text-[#CBD5E1]">{m.score}%</span>
                      </div>
                      {m.reasons.length > 0 && (
                        <div className="text-[10px] text-[#94A3B8] truncate">
                          {m.reasons.join(' · ')}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* 10 Quality Checks Block */}
              <div className="p-3 rounded-lg bg-[#151822] border border-white/10 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">Đánh giá chất lượng (10 tiêu chí)</span>
                  <span className="font-mono tabular-nums font-bold text-emerald-400">
                    {inspectedAudit.qa.passedCount}/{inspectedAudit.qa.totalChecks} đạt
                  </span>
                </div>
                <div className="space-y-1.5">
                  {inspectedAudit.qa.checks.map((chk) => (
                    <div
                      key={chk.id}
                      className="p-2 rounded bg-[#0E1016] border border-white/5 space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-white">{chk.label}</span>
                        <span
                          className={`text-[10px] font-bold ${
                            chk.severity === 'pass'
                              ? 'text-emerald-400'
                              : chk.severity === 'warning'
                                ? 'text-amber-300'
                                : 'text-rose-400'
                          }`}
                        >
                          {chk.severity === 'pass'
                            ? 'ĐẠT'
                            : chk.severity === 'warning'
                              ? 'LƯU Ý'
                              : 'CHƯA ĐẠT'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[#94A3B8] leading-snug">{chk.detail}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => onEditInDesigner(inspectedTemplate)}
                  className="flex-1 py-2 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] font-bold"
                >
                  Mở trong Layer Designer
                </button>
                {inspectedTemplate.status !== 'approved' && (
                  <button
                    type="button"
                    onClick={() => void handleQuickStatus(inspectedTemplate, 'approved')}
                    className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold"
                  >
                    Duyệt mẫu
                  </button>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
