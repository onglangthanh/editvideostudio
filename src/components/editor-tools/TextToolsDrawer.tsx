import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Captions,
  Check,
  Crown,
  Lock,
  Plus,
  Search,
  Sparkles,
  Type,
} from 'lucide-react';
import { cloneLowerThirdConfig } from '../../template-admin/lowerThirdPresets';
import {
  repoGetTitleTemplateAccessConfig,
  repoListTitleTemplates,
} from '../../template-studio/templateRepository';
import {
  BrandKitConfig,
  BrandTitleTemplate,
  TextClip,
  TextPresetId,
} from '../../types/studio';
import {
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
} from '../../types/template';
import { subscribeBrandFonts } from '../../utils/brandFontRegistry';
import {
  renderTextClipToCanvas,
  subscribeLowerThirdImageLoad,
} from '../../utils/canvasOverlayRenderer';
import {
  cloneTextShadow,
  cloneTextStrokes,
} from '../../utils/textEffectRenderer';
import { roundTime } from '../../utils/timecode';

interface TextToolsDrawerProps {
  brandKit: BrandKitConfig;
  selectedTextClip: TextClip | null;
  playheadTime: number;
  onInsertTextClip: (preset: Partial<TextClip> & { presetId?: TextPresetId }) => void;
  onUpdateTextClip: (
    clipId: string,
    patch: Partial<TextClip>,
    recordHistory?: boolean
  ) => void;
  onAddBrandTextPreset: (tpl: BrandTitleTemplate) => void;
  onOpenAutoCaptions: () => void;
  onOpenMotionTitleStudio?: () => void;
  onOpenProperties?: () => void;
  onNotify?: (msg: string) => void;
}

const MiniTitleCardCanvas: React.FC<{ tpl: TitleDesignTemplate }> = ({ tpl }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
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
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#161922');
    grad.addColorStop(1, '#0B0C0E');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    const tc = tpl.textConfig;
    const previewClip: TextClip = {
      id: `drawer_prev_${tpl.id}`,
      trackId: 'track_text',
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
      width={480}
      height={160}
      className="w-full h-16 object-contain rounded-lg bg-[#0B0C0E] border border-white/[0.06]"
    />
  );
};

export const TextToolsDrawer: React.FC<TextToolsDrawerProps> = ({
  brandKit,
  selectedTextClip,
  playheadTime,
  onInsertTextClip,
  onUpdateTextClip,
  onAddBrandTextPreset,
  onOpenAutoCaptions,
  onOpenMotionTitleStudio,
  onOpenProperties,
  onNotify,
}) => {
  const [titleTemplates, setTitleTemplates] = useState<TitleDesignTemplate[]>([]);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'all' | 'free' | 'pro'>('all');
  const [justAppliedId, setJustAppliedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      repoListTitleTemplates().catch(() => [] as TitleDesignTemplate[]),
      repoGetTitleTemplateAccessConfig().catch(() => DEFAULT_TITLE_TEMPLATE_ACCESS),
    ]).then(([list, access]) => {
      if (!active) return;
      setTitleTemplates(list.filter((t) => t.enabled));
      setAccessConfig(access);
    });
    return () => {
      active = false;
    };
  }, []);

  const canApplyToSelected = Boolean(
    selectedTextClip && !selectedTextClip.locked && !selectedTextClip.captionData
  );

  const canUseTemplate = (tpl: TitleDesignTemplate) => {
    if (!tpl.enabled) return false;
    if (tpl.tier === 'free') return true;
    return accessConfig.userHasProAccess;
  };

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return titleTemplates.filter((t) => {
      if (tierFilter !== 'all' && t.tier !== tierFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.textConfig.text.toLowerCase().includes(q)
      );
    });
  }, [titleTemplates, searchQuery, tierFilter]);

  const handleQuickAddPlainText = () => {
    onInsertTextClip({
      name: 'Chữ mới',
      presetId: 'custom',
      text: 'TIÊU ĐỀ NỔI BẬT',
      fontFamily: 'Be Vietnam Pro',
      fontSize: 48,
      fontWeight: '700',
      color: '#F5F5F7',
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0,
      textAlign: 'center',
      x: 50,
      y: 78,
      maxWidthPercent: 84,
      startTime: roundTime(playheadTime),
      duration: 4,
    });
    onOpenProperties?.();
  };

  const handleSelectDesignTemplate = (tpl: TitleDesignTemplate) => {
    if (!canUseTemplate(tpl)) {
      onNotify?.(
        `Mẫu Title Pro "${tpl.name}" chưa được cấp quyền cho tài khoản này.`
      );
      return;
    }

    const tc = tpl.textConfig;
    const clonedLt = tc.lowerThird ? cloneLowerThirdConfig(tc.lowerThird) : undefined;
    const cleanText = clonedLt
      ? clonedLt.lines.map((l) => l.text).join('\n')
      : tc.text;
    const dur = Math.max(1, tpl.duration ?? 4.5);
    const nextStrokes = clonedLt ? undefined : cloneTextStrokes(tc.strokes);
    const nextShadow = clonedLt ? undefined : cloneTextShadow(tc.textShadow);
    const nextAnim = tc.titleAnimation ? { ...tc.titleAnimation } : undefined;

    if (canApplyToSelected && selectedTextClip) {
      onUpdateTextClip(
        selectedTextClip.id,
        {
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
          strokes: nextStrokes,
          textShadow: nextShadow,
          lowerThird: clonedLt,
          titleAnimation: nextAnim,
        },
        true
      );
    } else {
      onInsertTextClip({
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
        strokes: nextStrokes,
        textShadow: nextShadow,
        lowerThird: clonedLt,
        titleAnimation: nextAnim,
      });
    }

    setJustAppliedId(tpl.id);
    window.setTimeout(() => setJustAppliedId(null), 1100);
    onOpenProperties?.();
  };

  return (
    <div className="h-full flex flex-col bg-[#14161B] text-[#F5F5F7]">
      <div className="px-3 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
          <span className="text-xs font-semibold truncate">Chữ & Mẫu Title</span>
        </div>
        <button
          type="button"
          onClick={handleQuickAddPlainText}
          className="h-7 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Thêm chữ</span>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
        {/* Quick Entry Actions */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onOpenAutoCaptions}
            className="h-8 px-2 rounded-lg bg-[#191C23] hover:bg-[#222630] border border-white/[0.08] text-[11px] font-medium text-[#E5E7EB] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Captions className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>AI Phụ đề</span>
          </button>
          {onOpenMotionTitleStudio && (
            <button
              type="button"
              onClick={onOpenMotionTitleStudio}
              className="h-8 px-2 rounded-lg bg-[#D4A359]/12 hover:bg-[#D4A359]/22 border border-[#D4A359]/40 text-[11px] font-semibold text-[#E8C587] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Motion Title</span>
            </button>
          )}
        </div>

        {canApplyToSelected && selectedTextClip && (
          <div className="rounded-lg bg-[#D4A359]/10 border border-[#D4A359]/35 px-2.5 py-1.5 text-[10.5px] text-[#E8C587]">
            Đang chọn: <strong className="text-white">{selectedTextClip.name}</strong> — nhấn mẫu bên dưới để áp dụng trực tiếp.
          </div>
        )}

        {/* Brand Kit Text Presets */}
        {brandKit.titleTemplates.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Mẫu nhanh Brand Kit
            </div>
            <div className="space-y-1">
              {brandKit.titleTemplates.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onAddBrandTextPreset(tpl);
                    onOpenProperties?.();
                  }}
                  className="w-full rounded-lg bg-[#191C23] hover:bg-[#21252F] border border-white/[0.06] hover:border-[#D4A359]/50 px-2.5 py-2 text-left transition-colors cursor-pointer flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-semibold text-[#F5F5F7] truncate">
                      {tpl.label}
                    </div>
                    <div className="text-[10px] text-[#9CA3AF] truncate">
                      {tpl.sampleText}
                    </div>
                  </div>
                  <Plus className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Title Design Library */}
        <div className="space-y-2 pt-1 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Thư viện Title ({filteredTemplates.length})
            </span>
            <div className="flex items-center gap-0.5 rounded-md bg-[#111317] p-0.5 border border-white/[0.08]">
              {(['all', 'free', 'pro'] as const).map((tier) => (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setTierFilter(tier)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-medium cursor-pointer transition-colors ${
                    tierFilter === tier
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {tier === 'all' ? 'Tất cả' : tier.toUpperCase()}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm mẫu Title / Lower Third..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#111317] border border-white/[0.08] focus:border-[#D4A359] text-[11px] text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none"
            />
          </div>

          {filteredTemplates.length === 0 ? (
            <div className="py-6 text-center text-[11px] text-[#9CA3AF]">
              Không tìm thấy mẫu Title phù hợp.
            </div>
          ) : (
            <div className="space-y-2">
              {filteredTemplates.map((tpl) => {
                const allowed = canUseTemplate(tpl);
                const applied = justAppliedId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => handleSelectDesignTemplate(tpl)}
                    className={`w-full rounded-xl border p-2 text-left transition-colors cursor-pointer space-y-1.5 ${
                      allowed
                        ? 'bg-[#191C23] hover:bg-[#21252F] border-white/[0.08] hover:border-[#D4A359]/60'
                        : 'bg-[#171920] border-white/[0.05] opacity-75'
                    }`}
                  >
                    <MiniTitleCardCanvas tpl={tpl} />
                    <div className="flex items-center justify-between gap-1.5 px-0.5">
                      <span className="text-[11px] font-medium text-[#F5F5F7] truncate">
                        {tpl.name}
                      </span>
                      {applied ? (
                        <span className="text-[10px] font-semibold text-[#34D399] flex items-center gap-0.5 shrink-0">
                          <Check className="w-3 h-3" /> Đã áp dụng
                        </span>
                      ) : tpl.tier === 'pro' ? (
                        <span className="text-[10px] font-semibold text-[#E8C587] flex items-center gap-0.5 shrink-0">
                          {allowed ? (
                            <Crown className="w-3 h-3" />
                          ) : (
                            <Lock className="w-3 h-3" />
                          )}
                          PRO
                        </span>
                      ) : (
                        <span className="text-[10px] font-mono-tabular text-[#9CA3AF] shrink-0">
                          {(tpl.duration ?? 4.5).toFixed(1)}s
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
