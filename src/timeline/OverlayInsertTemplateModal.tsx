import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Crown,
  FolderOpen,
  Layers,
  Lock,
  Plus,
  Search,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import { ALL_MOTION_TITLE_CATEGORIES } from '../motion-title-studio/catalog/catalogIndex';
import {
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
  OpeningTitleRhythm,
} from '../motion-title-studio/types';
import { cloneLowerThirdConfig } from '../template-admin/lowerThirdPresets';
import {
  repoGetTitleTemplateAccessConfig,
  repoListTitleTemplates,
} from '../template-studio/templateRepository';
import { AspectRatio, TextClip, TextPresetId } from '../types/studio';
import {
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
} from '../types/template';
import { LiveUniversalPreviewCanvas } from '../unified-motion/editor/UnifiedTemplateBrowserModal';
import { universalToMotionTitle } from '../unified-motion/universalAdapter';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import {
  renderTextClipToCanvas,
  subscribeLowerThirdImageLoad,
} from '../utils/canvasOverlayRenderer';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { formatTimecode, roundTime } from '../utils/timecode';

interface OverlayInsertTemplateModalProps {
  isOpen: boolean;
  playheadTime: number;
  aspectRatio: AspectRatio;
  onClose: () => void;
  onInsertTitleTemplate?: (
    preset: Partial<TextClip> & { presetId?: TextPresetId }
  ) => void;
  onInsertMotionTitleTemplate?: (payload: MotionTitleClipPayload) => void;
  onSelectTitleTemplateRecord?: (tpl: TitleDesignTemplate) => void;
  onSelectUniversalMotionTemplate?: (tpl: UniversalMotionTemplate) => void;
  subtitleText?: string;
  onOpenBrandAssetsOverlay?: () => void;
  onNotify?: (msg: string) => void;
}

const TitleTemplatePreviewThumb: React.FC<{ tpl: TitleDesignTemplate }> = ({ tpl }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const u1 = subscribeLowerThirdImageLoad(() => setTick((v) => v + 1));
    const u2 = subscribeBrandFonts(() => setTick((v) => v + 1));
    return () => {
      u1();
      u2();
    };
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#181B24');
    grad.addColorStop(1, '#0C0E13');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const tc = tpl.textConfig;
    const previewClip: TextClip = {
      id: `ov_title_prev_${tpl.id}`,
      trackId: 'track_overlay_fx',
      type: 'text',
      name: tpl.name,
      startTime: 0,
      duration: tpl.duration ?? 4.5,
      inPoint: 0,
      outPoint: tpl.duration ?? 4.5,
      presetId: 'custom',
      text: tc.lowerThird ? tc.lowerThird.lines.map((l) => l.text).join('\n') : tc.text,
      fontFamily: tc.fontFamily,
      fontSize: tc.fontSize,
      fontWeight: tc.fontWeight,
      color: tc.color,
      textAlign: 'center',
      x: 50,
      y: 50,
      maxWidthPercent: 92,
      backgroundColor: tc.backgroundColor,
      backgroundOpacity: tc.backgroundOpacity,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      strokes: tc.strokes,
      textShadow: tc.textShadow,
      lowerThird: tc.lowerThird,
    };
    renderTextClipToCanvas(ctx, previewClip, W, H, 1);
  }, [tpl, tick]);

  return (
    <canvas
      ref={canvasRef}
      width={640}
      height={220}
      className="w-full h-24 object-contain rounded-lg bg-[#0B0C0E] border border-white/[0.06]"
    />
  );
};

export const OverlayInsertTemplateModal: React.FC<OverlayInsertTemplateModalProps> = ({
  isOpen,
  playheadTime,
  aspectRatio,
  onClose,
  onInsertTitleTemplate,
  onInsertMotionTitleTemplate,
  onSelectTitleTemplateRecord,
  onSelectUniversalMotionTemplate,
  subtitleText,
  onOpenBrandAssetsOverlay,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<'title' | 'motion_title'>('title');
  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>([]);
  const [motionTemplates, setMotionTemplates] = useState<UniversalMotionTemplate[]>([]);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [search, setSearch] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'free' | 'pro'>('all');
  const [motionCategoryFilter, setMotionCategoryFilter] = useState<string>('all');
  const [motionRhythmFilter, setMotionRhythmFilter] = useState<'all' | OpeningTitleRhythm>('all');
  const [loading, setLoading] = useState(false);

  const motionRatio: MotionTitleAspectRatio =
    aspectRatio === '9:16' || aspectRatio === '1:1' ? aspectRatio : '16:9';

  useEffect(() => {
    if (!isOpen) return;
    setSearch('');
    setLoading(true);
    let active = true;

    Promise.all([
      repoListTitleTemplates().catch(() => [] as TitleDesignTemplate[]),
      repoGetTitleTemplateAccessConfig().catch(() => DEFAULT_TITLE_TEMPLATE_ACCESS),
    ])
      .then(([titles, access]) => {
        if (!active) return;
        setTitleTemplates(titles.filter((t) => t.enabled));
        setAccessConfig(access);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    setMotionTemplates(listAllUniversalTemplates(true));
    const unsubMotion = subscribeUniversalMotionRepo(() => {
      setMotionTemplates(listAllUniversalTemplates(true));
    });

    return () => {
      active = false;
      unsubMotion();
    };
  }, [isOpen]);

  const canUseTitleTemplate = (tpl: TitleDesignTemplate) => {
    if (!tpl.enabled) return false;
    if (tpl.tier === 'free') return true;
    return accessConfig.userHasProAccess;
  };

  const filteredTitles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return titleTemplates.filter((t) => {
      if (tierFilter !== 'all' && t.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.textConfig.text.toLowerCase().includes(q) ||
        (t.category || '').toLowerCase().includes(q)
      );
    });
  }, [titleTemplates, search, tierFilter]);

  const motionCategories = useMemo(
    () => Array.from(new Set(motionTemplates.map((t) => String(t.metadata.category)))),
    [motionTemplates]
  );

  const categoryLabelMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const meta of ALL_MOTION_TITLE_CATEGORIES) {
      map.set(meta.id, meta.label);
    }
    return map;
  }, []);

  const filteredMotionTitles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return motionTemplates.filter((t) => {
      if (motionCategoryFilter !== 'all' && String(t.metadata.category) !== motionCategoryFilter) {
        return false;
      }
      if (motionRhythmFilter !== 'all' && t.metadata.rhythmPreset !== motionRhythmFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.metadata.name.toLowerCase().includes(q) ||
        t.metadata.category.toLowerCase().includes(q) ||
        t.metadata.subCategory.toLowerCase().includes(q) ||
        t.metadata.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [motionTemplates, motionCategoryFilter, motionRhythmFilter, search]);

  if (!isOpen) return null;

  const handleInsertTitle = (tpl: TitleDesignTemplate) => {
    if (!canUseTitleTemplate(tpl)) {
      onNotify?.(`Mẫu "${tpl.name}" thuộc gói Pro — chưa được cấp quyền sử dụng.`);
      return;
    }
    const tc = tpl.textConfig;
    const clonedLt = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : undefined;
    const cleanText = clonedLt
      ? clonedLt.lines.map((l) => l.text).join('\n')
      : tc.text;
    const dur = Math.max(1, tpl.duration ?? 4.5);

    if (onSelectTitleTemplateRecord) {
      onSelectTitleTemplateRecord(tpl);
      onClose();
      return;
    }

    onInsertTitleTemplate?.({
      trackId: 'track_overlay_fx',
      name: tpl.name.slice(0, 34),
      presetId: 'custom',
      text: cleanText,
      fontFamily: tc.fontFamily,
      fontSize: tc.fontSize,
      fontWeight: tc.fontWeight,
      color: tc.color,
      backgroundColor: tc.backgroundColor,
      backgroundOpacity: tc.backgroundOpacity,
      textAlign: tc.textAlign,
      x: tc.x,
      y: tc.y,
      maxWidthPercent: tc.maxWidthPercent || 80,
      startTime: roundTime(playheadTime),
      duration: dur,
      strokes: clonedLt ? undefined : cloneTextStrokes(tc.strokes),
      textShadow: clonedLt ? undefined : cloneTextShadow(tc.textShadow),
      lowerThird: clonedLt,
      titleAnimation: tc.titleAnimation ? { ...tc.titleAnimation } : undefined,
    });
    onNotify?.(`Đã chèn mẫu "${tpl.name}" vào track Overlay.`);
    onClose();
  };

  const handleInsertMotionTitle = (tpl: UniversalMotionTemplate) => {
    if (onSelectUniversalMotionTemplate) {
      onSelectUniversalMotionTemplate(tpl);
      onClose();
      return;
    }

    const mtSnapshot = universalToMotionTitle(tpl);
    const userValues: Record<string, string> = {};
    const userColors: Record<string, string> = {};
    const userLogos: Record<string, string> = {};
    for (const field of tpl.editableFields) {
      if (field.type === 'color') userColors[field.key] = field.defaultValue;
      else if (field.type === 'logo' || field.type === 'image') {
        userLogos[field.key] = field.defaultValue;
      } else {
        userValues[field.key] = field.defaultValue;
      }
    }
    const payload: MotionTitleClipPayload = {
      templateId: mtSnapshot.id,
      templateSnapshot: mtSnapshot,
      aspectRatio: tpl.aspectRatios.includes(motionRatio)
        ? motionRatio
        : tpl.canvas.defaultAspectRatio,
      userValues,
      userColors,
      userLogos,
      selectedVariantId:
        tpl.animation.defaultVariantId ?? tpl.composition.allowedAnimationVariants[0]?.id,
    };
    onInsertMotionTitleTemplate?.(payload);
    onNotify?.(`Đã chèn Motion Title "${tpl.metadata.name}" vào track Overlay.`);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[160] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl bg-[#14161B] border border-white/15 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/35 flex items-center justify-center shrink-0 mt-0.5">
              <Sparkles className="w-4 h-4 text-[#D4A359]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#F5F5F7] truncate">
                Insert · Kho mẫu Title, Lower-Third & Motion Title
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5 truncate">
                {subtitleText ||
                  `Chèn trực tiếp lên track Overlay tại Playhead ${formatTimecode(
                    playheadTime,
                    false
                  )}`}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {onOpenBrandAssetsOverlay && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBrandAssetsOverlay();
                }}
                className="min-h-[34px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#D4A359]" />
                <span className="hidden sm:inline">Kho Assets (MOV/MP4/PNG)</span>
                <span className="sm:hidden">Assets</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng"
              className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tabs & Search */}
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#111317] flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#181B22] border border-white/10 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('title')}
              className={`min-h-[30px] px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'title'
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Type className="w-3.5 h-3.5" />
              <span>Mẫu Title / Lower-Third ({titleTemplates.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('motion_title')}
              className={`min-h-[30px] px-3 py-1 rounded-md text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                activeTab === 'motion_title'
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Motion Title ({motionTemplates.length})</span>
            </button>
          </div>

          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                activeTab === 'title'
                  ? 'Tìm mẫu Title, Lower-Third đã xuất bản...'
                  : 'Tìm mẫu Motion Title...'
              }
              className="w-full min-h-[36px] bg-[#181B22] border border-white/10 focus:border-[#D4A359] rounded-lg pl-8 pr-3 text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
            />
          </div>

          {activeTab === 'title' ? (
            <div className="flex items-center gap-1 shrink-0">
              {(['all', 'free', 'pro'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`h-8 px-2.5 rounded-lg text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                    tierFilter === tier
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#181B22] border-white/10 text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {tier === 'all' ? 'Tất cả' : tier === 'free' ? 'Miễn phí' : 'Pro'}
                </button>
              ))}
            </div>
          ) : (
            <div className="flex items-center gap-1.5 shrink-0">
              <select
                value={motionCategoryFilter}
                onChange={(e) => setMotionCategoryFilter(e.target.value)}
                aria-label="Lọc theo chủ đề"
                className="h-8 px-2 rounded-lg bg-[#181B22] border border-white/10 text-[11px] text-white outline-none focus:border-[#D4A359]"
              >
                <option value="all">Tất cả chủ đề</option>
                {motionCategories.map((c) => (
                  <option key={c} value={c}>
                    {categoryLabelMap.get(c) ?? c}
                  </option>
                ))}
              </select>
              <select
                value={motionRhythmFilter}
                onChange={(e) =>
                  setMotionRhythmFilter(e.target.value as 'all' | OpeningTitleRhythm)
                }
                aria-label="Lọc theo nhịp"
                className="h-8 px-2 rounded-lg bg-[#181B22] border border-white/10 text-[11px] text-white outline-none focus:border-[#D4A359]"
              >
                <option value="all">Mọi nhịp</option>
                <option value="slow">Chậm rãi</option>
                <option value="rhythmic">Nhịp điệu</option>
                <option value="impact">Bùng nổ</option>
                <option value="experimental">Thể nghiệm</option>
              </select>
            </div>
          )}
        </div>

        {/* Body Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4">
          {loading && activeTab === 'title' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-32 rounded-xl bg-[#1A1D24] border border-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : activeTab === 'title' ? (
            filteredTitles.length === 0 ? (
              <div className="py-12 text-center text-xs text-[#9CA3AF]">
                Không có mẫu Title hoặc Lower-Third phù hợp trong kho đã xuất bản.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {filteredTitles.map((tpl) => {
                  const allowed = canUseTitleTemplate(tpl);
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleInsertTitle(tpl)}
                      className={`group text-left rounded-xl border p-2.5 transition-colors flex flex-col gap-2 ${
                        allowed
                          ? 'bg-[#181B22] hover:bg-[#1E222B] border-white/10 hover:border-[#D4A359]/60 cursor-pointer'
                          : 'bg-[#14161B] border-white/8 opacity-70 cursor-not-allowed'
                      }`}
                    >
                      <div className="relative">
                        <TitleTemplatePreviewThumb tpl={tpl} />
                        {!allowed ? (
                          <span className="absolute top-2 right-2 px-2 py-0.5 rounded bg-black/75 border border-white/15 text-[10px] font-medium text-[#E8C587] flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Pro
                          </span>
                        ) : tpl.tier === 'pro' ? (
                          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-[#D4A359]/90 text-[10px] font-bold text-[#0B0C0E] flex items-center gap-0.5">
                            <Crown className="w-2.5 h-2.5" /> PRO
                          </span>
                        ) : null}
                      </div>

                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                            {tpl.name}
                          </div>
                          <div className="text-[11px] text-[#9CA3AF] font-mono-tabular">
                            {tpl.textConfig.lowerThird ? 'Lower-Third' : 'Title'} ·{' '}
                            {(tpl.duration ?? 4.5).toFixed(1)}s
                          </div>
                        </div>
                        <span className="min-h-[30px] px-2.5 rounded-lg bg-[#D4A359]/15 group-hover:bg-[#D4A359] border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] group-hover:text-[#0B0C0E] flex items-center gap-1 shrink-0 transition-colors">
                          <Plus className="w-3.5 h-3.5" />
                          <span>Chèn</span>
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : filteredMotionTitles.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#9CA3AF]">
              Không tìm thấy mẫu Motion Title nào phù hợp.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {filteredMotionTitles.map((tpl) => (
                <button
                  key={tpl.metadata.id}
                  type="button"
                  onClick={() => handleInsertMotionTitle(tpl)}
                  className="group text-left rounded-xl border border-white/10 hover:border-[#D4A359]/60 bg-[#181B22] hover:bg-[#1E222B] overflow-hidden transition-colors flex flex-col cursor-pointer"
                >
                  <div className="aspect-video w-full bg-[#0D0E12] relative flex items-center justify-center overflow-hidden border-b border-white/8">
                    <LiveUniversalPreviewCanvas
                      template={tpl}
                      aspectRatio={
                        tpl.aspectRatios.includes(motionRatio)
                          ? motionRatio
                          : tpl.canvas.defaultAspectRatio
                      }
                    />
                  </div>
                  <div className="p-2.5 flex items-center justify-between gap-2 min-w-0">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                        {tpl.metadata.name}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] font-mono-tabular">
                        {tpl.composition.durationSec.toFixed(1)}s · {tpl.metadata.category}
                      </div>
                    </div>
                    <span className="h-7 px-2 rounded-md bg-[#D4A359]/15 group-hover:bg-[#D4A359] border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] group-hover:text-[#0B0C0E] flex items-center gap-1 shrink-0 transition-colors">
                      <Plus className="w-3 h-3" />
                      <span>Chèn</span>
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
