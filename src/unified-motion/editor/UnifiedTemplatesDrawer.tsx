import React, { useEffect, useMemo, useState } from 'react';
import { Expand, Search, Star, Upload } from 'lucide-react';
import { ALL_MOTION_TITLE_CATEGORIES } from '../../motion-title-studio/catalog/catalogIndex';
import { MotionTitleAspectRatio } from '../../motion-title-studio/types';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
  toggleFavoriteTemplateId,
} from '../universalRepository';
import { UniversalMotionTemplate, UniversalTemplateDomain } from '../universalTypes';
import { LiveUniversalPreviewCanvas } from './UnifiedTemplateBrowserModal';

interface UnifiedTemplatesDrawerProps {
  domainFilter: UniversalTemplateDomain | 'all';
  aspectRatio: MotionTitleAspectRatio;
  selectedTemplateId?: string;
  isAdmin?: boolean;
  onSelectTemplate: (template: UniversalMotionTemplate) => void;
  onOpenFullBrowser: () => void;
  onTriggerImport?: () => void;
}

export const UnifiedTemplatesDrawer: React.FC<UnifiedTemplatesDrawerProps> = ({
  domainFilter,
  aspectRatio,
  selectedTemplateId,
  isAdmin = false,
  onSelectTemplate,
  onOpenFullBrowser,
  onTriggerImport,
}) => {
  const [templates, setTemplates] = useState<UniversalMotionTemplate[]>(() =>
    listAllUniversalTemplates(domainFilter !== 'motion_title', isAdmin)
  );
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);

  useEffect(() => {
    setTemplates(listAllUniversalTemplates(domainFilter !== 'motion_title', isAdmin));
    const unsub = subscribeUniversalMotionRepo(() => {
      setTemplates(listAllUniversalTemplates(domainFilter !== 'motion_title', isAdmin));
    });
    return unsub;
  }, [domainFilter, isAdmin]);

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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return scopedTemplates.filter((t) => {
      if (favoritesOnly && !t.metadata.isFavorite) return false;
      if (categoryFilter !== 'all' && String(t.metadata.category) !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.metadata.name.toLowerCase().includes(q) ||
        t.metadata.subCategory.toLowerCase().includes(q) ||
        t.metadata.description.toLowerCase().includes(q)
      );
    });
  }, [scopedTemplates, favoritesOnly, categoryFilter, search]);

  return (
    <div className="h-full flex flex-col min-h-0 text-xs">
      {/* Compact Search & Filter Bar */}
      <div className="p-2.5 space-y-2 border-b border-white/[0.06] shrink-0">
        <div className="flex items-center gap-1.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-2 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mẫu..."
              className="w-full h-8 pl-7 pr-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#F5F5F7] placeholder-[#64748B] focus:outline-none focus:border-[#D4A359]"
            />
          </div>
          <button
            type="button"
            onClick={() => setFavoritesOnly((v) => !v)}
            title="Chỉ xem mẫu yêu thích"
            className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 ${
              favoritesOnly
                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-white'
            }`}
          >
            <Star className={`w-3.5 h-3.5 ${favoritesOnly ? 'fill-current' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="flex-1 min-w-0 h-7 px-2 rounded-md bg-[#0B0C0E] border border-white/10 text-[11px] text-[#E5E7EB] focus:outline-none focus:border-[#D4A359]"
          >
            <option value="all">Tất cả nhóm ({scopedTemplates.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {categoryLabelMap.get(c) ?? c}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onOpenFullBrowser}
            title="Mở thư viện mẫu kích thước lớn"
            className="h-7 px-2 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[10.5px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Expand className="w-3 h-3 text-[#D4A359]" />
            <span>Mở rộng</span>
          </button>

          {onTriggerImport && (
            <button
              type="button"
              onClick={onTriggerImport}
              title="Nhập tệp .json hoặc .motionpack"
              className="w-7 h-7 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
            >
              <Upload className="w-3 h-3 text-[#D4A359]" />
            </button>
          )}
        </div>
      </div>

      {/* Live Template Cards */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2.5 space-y-2">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-[11px] text-[#94A3B8]">
            Không có mẫu phù hợp.
          </div>
        ) : (
          filtered.map((tpl) => {
            const isSelected = tpl.metadata.id === selectedTemplateId;
            const isUnpublished =
              tpl.metadata.status !== 'published' && tpl.metadata.status !== 'approved';
            return (
              <div
                key={tpl.metadata.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectTemplate(tpl)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectTemplate(tpl);
                  }
                }}
                className={`group rounded-lg overflow-hidden border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#D4A359]/12 border-[#D4A359]'
                    : 'bg-[#191C23] border-white/[0.08] hover:border-white/25'
                }`}
              >
                <div className="relative aspect-video bg-[#08090C] overflow-hidden">
                  <LiveUniversalPreviewCanvas template={tpl} aspectRatio={aspectRatio} />
                  {isAdmin && isUnpublished && (
                    <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded bg-amber-500/85 text-[#08090C] text-[9px] font-bold uppercase">
                      {tpl.metadata.status}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleFavoriteTemplateId(tpl.metadata.id);
                    }}
                    title="Yêu thích"
                    className="absolute top-1.5 right-1.5 w-6 h-6 rounded bg-black/65 hover:bg-black/85 flex items-center justify-center text-[#E2E8F0] cursor-pointer"
                  >
                    <Star
                      className={`w-3 h-3 ${
                        tpl.metadata.isFavorite ? 'text-[#D4A359] fill-current' : ''
                      }`}
                    />
                  </button>
                </div>
                <div className="px-2.5 py-2 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div
                      className={`text-[11.5px] font-semibold truncate ${
                        isSelected ? 'text-[#E8C587]' : 'text-[#F5F5F7] group-hover:text-white'
                      }`}
                    >
                      {tpl.metadata.name}
                    </div>
                    <div className="text-[10px] text-[#94A3B8] truncate tabular-nums">
                      {tpl.metadata.subCategory} · {tpl.composition.durationSec.toFixed(1)}s
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
