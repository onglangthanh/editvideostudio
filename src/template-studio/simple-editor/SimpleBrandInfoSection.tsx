import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Crown,
  Eye,
  ImagePlus,
  Loader2,
  Lock,
  Pencil,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-react';
import { MediaAsset, TitleAnimationPresetId } from '../../types/studio';
import {
  BrandLogoAsset,
  TemplateBrandInfoDraft,
  TitleDesignTemplate,
  TitleTemplateAccessConfig,
} from '../../types/template';
import { createMediaAssetFromFile } from '../../utils/mediaProbe';
import { formatTimecode, roundTime } from '../../utils/timecode';
import { TitleAnimationPicker } from '../../components/TitleAnimationPicker';
import { MiniTitleTemplateCanvas } from './MiniTitleTemplateCanvas';

interface SimpleBrandInfoSectionProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  brandInfo: TemplateBrandInfoDraft;
  logos: BrandLogoAsset[];
  uploadedLogoAsset?: MediaAsset;
  titleTemplates: TitleDesignTemplate[];
  accessConfig: TitleTemplateAccessConfig;
  allowedMarkTemplateIds?: string[];
  isLogoLockedByAdmin?: boolean;
  isTrackTextLockedByAdmin?: boolean;
  totalDuration: number;
  onChangeBrandInfo: (next: TemplateBrandInfoDraft) => void;
  onAddUploadedLogo: (asset: MediaAsset) => void;
  onFocusMarkOnCanvas?: (seekTime?: number) => void;
  onSeekToTime?: (seekTime: number) => void;
}

export const SimpleBrandInfoSection: React.FC<SimpleBrandInfoSectionProps> = ({
  isOpen,
  onToggleOpen,
  brandInfo,
  logos,
  uploadedLogoAsset,
  titleTemplates,
  accessConfig,
  allowedMarkTemplateIds,
  isLogoLockedByAdmin = false,
  isTrackTextLockedByAdmin = false,
  totalDuration,
  onChangeBrandInfo,
  onAddUploadedLogo,
  onFocusMarkOnCanvas,
  onSeekToTime,
}) => {
  const logoInputRef = useRef<HTMLInputElement>(null);
  const rangeTrackRef = useRef<HTMLDivElement>(null);
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [logoError, setLogoError] = useState<string | null>(null);

  // Edit Mark content modal state
  const [editingTpl, setEditingTpl] = useState<TitleDesignTemplate | null>(null);
  const [draftLines, setDraftLines] = useState<string[]>([]);
  const [draftCustomText, setDraftCustomText] = useState<string>('');

  const allowedTemplates = useMemo(() => {
    const whitelist = Array.isArray(allowedMarkTemplateIds)
      ? new Set(allowedMarkTemplateIds)
      : null;
    return titleTemplates
      .filter(
        (tpl) =>
          tpl.enabled &&
          (tpl.tier === 'free' || accessConfig.userHasProAccess) &&
          (!whitelist || whitelist.has(tpl.id))
      )
      .slice(0, 5);
  }, [titleTemplates, accessConfig.userHasProAccess, allowedMarkTemplateIds]);

  const selectedTemplate = useMemo(
    () =>
      brandInfo.selectedMarkTemplateId
        ? titleTemplates.find((t) => t.id === brandInfo.selectedMarkTemplateId) ??
          allowedTemplates.find((t) => t.id === brandInfo.selectedMarkTemplateId)
        : undefined,
    [brandInfo.selectedMarkTemplateId, titleTemplates, allowedTemplates]
  );

  const activePresetLogo = !brandInfo.logoCleared
    ? logos.find((l) => l.id === brandInfo.logoAssetId)
    : undefined;
  const logoPreviewUrl = !brandInfo.logoCleared
    ? uploadedLogoAsset?.objectUrl ||
      uploadedLogoAsset?.thumbnailUrl ||
      activePresetLogo?.objectUrl
    : undefined;

  const safeTotal = Math.max(0.5, roundTime(totalDuration || 1));
  const effStart = roundTime(
    Math.max(0, Math.min(Math.max(0, safeTotal - 0.5), brandInfo.markStartTime ?? 0))
  );
  const maxDurFromStart = Math.max(0.5, roundTime(safeTotal - effStart));
  const effDur = roundTime(
    Math.max(0.5, Math.min(maxDurFromStart, brandInfo.markDuration ?? safeTotal))
  );
  const effEnd = roundTime(Math.min(safeTotal, effStart + effDur));

  const startPct = Math.max(0, Math.min(100, (effStart / safeTotal) * 100));
  const durPct = Math.max(2, Math.min(100 - startPct, (effDur / safeTotal) * 100));

  const latestPropsRef = useRef({
    brandInfo,
    safeTotal,
    onChangeBrandInfo,
    onSeekToTime,
  });
  latestPropsRef.current = {
    brandInfo,
    safeTotal,
    onChangeBrandInfo,
    onSeekToTime,
  };

  const dragSessionRef = useRef<{
    mode: 'start' | 'end' | 'move';
    startClientX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const sess = dragSessionRef.current;
      const trackEl = rangeTrackRef.current;
      if (!sess || !trackEl) return;
      const rect = trackEl.getBoundingClientRect();
      if (rect.width <= 0) return;

      const { brandInfo: curBrand, safeTotal: tot, onChangeBrandInfo: updateFn, onSeekToTime: seekFn } =
        latestPropsRef.current;
      const dt = ((e.clientX - sess.startClientX) / rect.width) * tot;
      const minSpan = Math.min(0.5, tot);

      let nextStart = sess.origStart;
      let nextEnd = sess.origEnd;

      if (sess.mode === 'start') {
        nextStart = roundTime(
          Math.max(0, Math.min(sess.origEnd - minSpan, sess.origStart + dt))
        );
      } else if (sess.mode === 'end') {
        nextEnd = roundTime(
          Math.max(sess.origStart + minSpan, Math.min(tot, sess.origEnd + dt))
        );
      } else {
        const span = Math.max(minSpan, sess.origEnd - sess.origStart);
        nextStart = roundTime(
          Math.max(0, Math.min(tot - span, sess.origStart + dt))
        );
        nextEnd = roundTime(nextStart + span);
      }

      const nextDur = roundTime(Math.max(minSpan, nextEnd - nextStart));
      updateFn({
        ...curBrand,
        markStartTime: nextStart,
        markDuration: nextDur,
      });

      if (seekFn) {
        const previewT =
          sess.mode === 'end'
            ? Math.max(nextStart, roundTime(nextEnd - 0.1))
            : nextStart;
        seekFn(previewT);
      }
    };

    const handlePointerUp = () => {
      dragSessionRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, []);

  const beginRangeDrag = (
    mode: 'start' | 'end' | 'move',
    e: React.PointerEvent
  ) => {
    e.preventDefault();
    e.stopPropagation();
    dragSessionRef.current = {
      mode,
      startClientX: e.clientX,
      origStart: effStart,
      origEnd: effEnd,
    };
  };

  const applyTiming = (nextStart: number, nextDur: number, seekTo?: number) => {
    const s = roundTime(Math.max(0, Math.min(Math.max(0, safeTotal - 0.5), nextStart)));
    const maxD = Math.max(0.5, roundTime(safeTotal - s));
    const d = roundTime(Math.max(0.5, Math.min(maxD, nextDur)));
    onChangeBrandInfo({
      ...brandInfo,
      markStartTime: s,
      markDuration: d,
    });
    if (seekTo !== undefined && onSeekToTime) {
      onSeekToTime(seekTo);
    }
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setLogoError(null);
    setUploadingLogo(true);
    try {
      const asset = await createMediaAssetFromFile(file, false);
      if (asset.type !== 'image') {
        throw new Error('Vui lòng chọn tệp hình ảnh PNG, JPG, WebP hoặc SVG cho logo.');
      }
      onAddUploadedLogo(asset);
      onChangeBrandInfo({
        ...brandInfo,
        logoMediaId: asset.id,
        logoCleared: false,
      });
    } catch (err) {
      setLogoError(
        err instanceof Error ? err.message : 'Không thể đọc tệp logo vừa chọn.'
      );
    } finally {
      setUploadingLogo(false);
    }
  };

  const handleToggleSelectTemplate = (tpl: TitleDesignTemplate) => {
    if (brandInfo.selectedMarkTemplateId === tpl.id) {
      onChangeBrandInfo({
        ...brandInfo,
        selectedMarkTemplateId: undefined,
        markLineTexts: undefined,
        markCustomText: undefined,
        markX: undefined,
        markY: undefined,
        markScale: undefined,
        markMaxWidthPercent: undefined,
        markRotation: undefined,
        markStartTime: undefined,
        markDuration: undefined,
        markAnimationPreset: undefined,
      });
      return;
    }

    const defaultLines = tpl.textConfig.lowerThird?.lines.map((l) => l.text);
    onChangeBrandInfo({
      ...brandInfo,
      displayMode: 'persistent',
      selectedMarkTemplateId: tpl.id,
      markLineTexts: defaultLines,
      markCustomText: tpl.textConfig.lowerThird ? undefined : tpl.textConfig.text,
      markAnimationPreset:
        brandInfo.markAnimationPreset ?? tpl.textConfig.titleAnimation?.preset,
    });
  };

  const handleOpenEditModal = (tpl: TitleDesignTemplate) => {
    const isAlreadySelected = brandInfo.selectedMarkTemplateId === tpl.id;
    const baseLines = tpl.textConfig.lowerThird?.lines.map((l) => l.text) ?? [];

    if (tpl.textConfig.lowerThird) {
      const initialLines =
        isAlreadySelected && Array.isArray(brandInfo.markLineTexts)
          ? baseLines.map((defText, idx) => brandInfo.markLineTexts?.[idx] ?? defText)
          : baseLines;
      setDraftLines(initialLines);
      setDraftCustomText('');
    } else {
      setDraftLines([]);
      setDraftCustomText(
        isAlreadySelected && brandInfo.markCustomText !== undefined
          ? brandInfo.markCustomText
          : tpl.textConfig.text
      );
    }
    setEditingTpl(tpl);
  };

  const handleConfirmEditModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingTpl) return;
    onChangeBrandInfo({
      ...brandInfo,
      displayMode: 'persistent',
      selectedMarkTemplateId: editingTpl.id,
      markLineTexts: editingTpl.textConfig.lowerThird ? [...draftLines] : undefined,
      markCustomText: editingTpl.textConfig.lowerThird ? undefined : draftCustomText,
      markAnimationPreset:
        brandInfo.markAnimationPreset ?? editingTpl.textConfig.titleAnimation?.preset,
    });
    setEditingTpl(null);
  };

  const handleResetModalSampleText = () => {
    if (!editingTpl) return;
    if (editingTpl.textConfig.lowerThird) {
      setDraftLines(editingTpl.textConfig.lowerThird.lines.map((l) => l.text));
    } else {
      setDraftCustomText(editingTpl.textConfig.text);
    }
  };

  const isFullSpan = effStart <= 0.05 && effEnd >= safeTotal - 0.05;

  return (
    <div className="rounded-2xl bg-[#19363E] border border-[#3A506B]/75 overflow-hidden transition-colors shadow-sm">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[#20444E] transition-colors cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-[#0B132B] border border-[#3A506B]/70 text-[#5BC0BE] flex items-center justify-center shrink-0">
            <BadgeCheck className="w-[17px] h-[17px]" />
          </span>
          <div className="min-w-0">
            <span className="block text-[15px] font-display font-bold text-[#F1F5F9] truncate">
              Mark
            </span>
            <span className="block text-[12.5px] text-[#9FB3C8] truncate">
              {selectedTemplate ? selectedTemplate.name : 'Thông tin hiển thị trên video'}
            </span>
          </div>
        </div>

        <span
          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-semibold border transition-colors shrink-0 ${
            isOpen
              ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
              : 'bg-[#0B132B]/70 text-[#D8E2EE] border-[#3A506B] hover:border-[#5BC0BE]/70'
          }`}
        >
          <span>{isOpen ? 'Thu gọn' : 'Chi tiết'}</span>
          {isOpen ? (
            <ChevronUp className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 shrink-0" />
          )}
        </span>
      </button>

      {isOpen && (
        <div className="px-5 pb-5 pt-3 border-t border-[#3A506B]/55 bg-[#122930] space-y-4">
          <input
            ref={logoInputRef}
            type="file"
            accept="image/*,.png,.jpg,.jpeg,.webp,.svg"
            className="hidden"
            onChange={handleUploadLogo}
          />

          {/* Admin-allowed Title Templates for Mark (up to 5) */}
          {!isTrackTextLockedByAdmin ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-semibold text-[#E2E8F0]">
                  Mẫu Mark được cấp phép ({allowedTemplates.length})
                </span>
                {brandInfo.selectedMarkTemplateId && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeBrandInfo({
                        ...brandInfo,
                        selectedMarkTemplateId: undefined,
                        markLineTexts: undefined,
                        markCustomText: undefined,
                        markX: undefined,
                        markY: undefined,
                        markScale: undefined,
                        markMaxWidthPercent: undefined,
                        markRotation: undefined,
                        markStartTime: undefined,
                        markDuration: undefined,
                        markAnimationPreset: undefined,
                      })
                    }
                    className="text-[12px] font-semibold text-[#9FB3C8] hover:text-red-300 cursor-pointer transition-colors"
                  >
                    Bỏ chọn Mark
                  </button>
                )}
              </div>

              {allowedTemplates.length === 0 ? (
                <div className="p-4 rounded-xl bg-[#0B132B]/60 border border-dashed border-[#3A506B] text-center text-[12.5px] text-[#9FB3C8]">
                  Admin chưa mở mẫu Mark nào cho tài khoản hoặc mẫu video này.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {allowedTemplates.map((tpl) => {
                    const isSelected = brandInfo.selectedMarkTemplateId === tpl.id;
                    return (
                      <div
                        key={tpl.id}
                        className={`p-2.5 rounded-xl border transition-colors flex flex-col gap-2 ${
                          isSelected
                            ? 'bg-[#1C2541] border-[#5BC0BE] ring-1 ring-[#5BC0BE]/40'
                            : 'bg-[#0B132B]/65 border-[#3A506B]/80 hover:border-[#5BC0BE]/60'
                        }`}
                      >
                        <MiniTitleTemplateCanvas
                          tpl={tpl}
                          lineTextsOverride={
                            isSelected ? brandInfo.markLineTexts : undefined
                          }
                          customTextOverride={
                            isSelected ? brandInfo.markCustomText : undefined
                          }
                        />

                        <div className="flex items-center justify-between gap-1.5 px-0.5">
                          <span className="text-[12.5px] font-semibold text-[#F1F5F9] truncate">
                            {tpl.name}
                          </span>
                          {tpl.tier === 'pro' && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#5BC0BE]/15 text-[#5BC0BE] border border-[#5BC0BE]/30 text-[10px] font-bold shrink-0">
                              <Crown className="w-2.5 h-2.5" />
                              PRO
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleSelectTemplate(tpl)}
                            className={`min-h-[36px] px-2.5 rounded-lg border text-[12px] font-semibold flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                              isSelected
                                ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                                : 'bg-[#1C2541] text-[#E2E8F0] border-[#3A506B] hover:border-[#5BC0BE]/70'
                            }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5" />}
                            <span>{isSelected ? 'Đang chọn' : 'Chọn mẫu'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEditModal(tpl)}
                            className="min-h-[36px] px-2.5 rounded-lg bg-[#1C2541] hover:bg-[#243254] border border-[#3A506B] hover:border-[#5BC0BE]/70 text-[12px] font-semibold text-[#E2E8F0] flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          >
                            <Pencil className="w-3.5 h-3.5 text-[#5BC0BE]" />
                            <span>Sửa nội dung</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="p-3 rounded-xl bg-[#0B132B]/70 border border-[#3A506B] flex items-center gap-2 text-[12.5px] text-[#9FB3C8]">
              <Lock className="w-4 h-4 shrink-0 text-[#5BC0BE]" />
              <span>Track Chữ / Mark đã được Admin khóa theo mẫu.</span>
            </div>
          )}

          {/* Mark Display Duration Across Total Video Length */}
          {selectedTemplate && !isTrackTextLockedByAdmin && (
            <div className="p-3.5 rounded-xl bg-[#1C2541] border border-[#3A506B]/80 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#F1F5F9]">
                  <Clock className="w-4 h-4 text-[#5BC0BE]" />
                  <span>Thời lượng hiển thị trên video</span>
                </div>
                <span className="text-[12px] font-mono-tabular font-semibold text-[#5BC0BE] bg-[#0B132B] border border-[#3A506B] px-2 py-0.5 rounded-md">
                  {formatTimecode(effStart, false)} – {formatTimecode(effEnd, false)} ·{' '}
                  {effDur.toFixed(1)}s / {safeTotal.toFixed(1)}s
                </span>
              </div>

              {/* Dual-Handle Interactive Timeline Bar */}
              <div className="space-y-1">
                <div
                  ref={rangeTrackRef}
                  className="relative h-9 rounded-xl bg-[#0B132B] border border-[#3A506B] select-none touch-none overflow-hidden"
                >
                  {/* Subtle quarter tick marks */}
                  {[25, 50, 75].map((pct) => (
                    <div
                      key={pct}
                      style={{ left: `${pct}%` }}
                      className="pointer-events-none absolute top-0 bottom-0 w-px bg-[#3A506B]/45"
                    />
                  ))}

                  {/* Draggable Teal Display Window */}
                  <div
                    style={{
                      left: `${startPct}%`,
                      width: `${durPct}%`,
                    }}
                    onPointerDown={(e) => beginRangeDrag('move', e)}
                    title="Kéo để di chuyển khoảng thời gian hiển thị Mark"
                    className="absolute top-1 bottom-1 rounded-lg bg-[#5BC0BE]/25 border border-[#5BC0BE] cursor-grab active:cursor-grabbing flex items-center justify-between"
                  >
                    <div
                      onPointerDown={(e) => beginRangeDrag('start', e)}
                      title="Kéo để chỉnh thời điểm bắt đầu"
                      className="w-3 h-full bg-[#5BC0BE] rounded-l-md cursor-ew-resize flex items-center justify-center shrink-0"
                    >
                      <span className="w-0.5 h-3.5 rounded-full bg-[#0B132B]/80" />
                    </div>

                    <span className="pointer-events-none text-[11px] font-mono-tabular font-bold text-[#E6FFFE] px-1.5 truncate">
                      {effDur.toFixed(1)}s
                    </span>

                    <div
                      onPointerDown={(e) => beginRangeDrag('end', e)}
                      title="Kéo để chỉnh thời điểm kết thúc"
                      className="w-3 h-full bg-[#5BC0BE] rounded-r-md cursor-ew-resize flex items-center justify-center shrink-0"
                    >
                      <span className="w-0.5 h-3.5 rounded-full bg-[#0B132B]/80" />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#9FB3C8] px-0.5">
                  <span>0.0s</span>
                  <span>{(safeTotal / 2).toFixed(1)}s</span>
                  <span>{safeTotal.toFixed(1)}s</span>
                </div>
              </div>

              {/* Numeric Start / Duration / End Inputs */}
              <div className="grid grid-cols-3 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11.5px] font-semibold text-[#9FB3C8]">
                    Bắt đầu (giây)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={Math.max(0, roundTime(safeTotal - 0.5))}
                    step={0.1}
                    value={effStart}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isFinite(val)) return;
                      applyTiming(val, effDur, val);
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0B132B] border border-[#3A506B] text-[13px] font-mono-tabular font-semibold text-[#F1F5F9] focus:outline-none focus:border-[#5BC0BE]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11.5px] font-semibold text-[#9FB3C8]">
                    Thời lượng (giây)
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={maxDurFromStart}
                    step={0.1}
                    value={effDur}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isFinite(val)) return;
                      applyTiming(effStart, val, effStart);
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0B132B] border border-[#3A506B] text-[13px] font-mono-tabular font-semibold text-[#F1F5F9] focus:outline-none focus:border-[#5BC0BE]"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[11.5px] font-semibold text-[#9FB3C8]">
                    Kết thúc (giây)
                  </label>
                  <input
                    type="number"
                    min={Math.min(safeTotal, roundTime(effStart + 0.5))}
                    max={safeTotal}
                    step={0.1}
                    value={effEnd}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (!Number.isFinite(val)) return;
                      const clampedEnd = Math.max(
                        Math.min(safeTotal, effStart + 0.5),
                        Math.min(safeTotal, val)
                      );
                      applyTiming(
                        effStart,
                        roundTime(clampedEnd - effStart),
                        Math.max(effStart, roundTime(clampedEnd - 0.1))
                      );
                    }}
                    className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0B132B] border border-[#3A506B] text-[13px] font-mono-tabular font-semibold text-[#F1F5F9] focus:outline-none focus:border-[#5BC0BE]"
                  />
                </div>
              </div>

              {/* Quick Time Presets + Preview Focus */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => applyTiming(0, safeTotal, 0)}
                    className={`min-h-[32px] px-2.5 rounded-lg border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                      isFullSpan
                        ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                        : 'bg-[#0B132B]/80 text-[#D8E2EE] border-[#3A506B] hover:border-[#5BC0BE]/70'
                    }`}
                  >
                    Toàn video
                  </button>
                  <button
                    type="button"
                    onClick={() => applyTiming(0, Math.min(3, safeTotal), 0.2)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#0B132B]/80 hover:bg-[#14203F] border border-[#3A506B] hover:border-[#5BC0BE]/70 text-[11.5px] font-semibold text-[#D8E2EE] cursor-pointer transition-colors"
                  >
                    3s đầu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = Math.min(4, safeTotal);
                      const s = roundTime(Math.max(0, (safeTotal - d) / 2));
                      applyTiming(s, d, s + 0.2);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#0B132B]/80 hover:bg-[#14203F] border border-[#3A506B] hover:border-[#5BC0BE]/70 text-[11.5px] font-semibold text-[#D8E2EE] cursor-pointer transition-colors"
                  >
                    Giữa video
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = Math.min(3, safeTotal);
                      const s = roundTime(Math.max(0, safeTotal - d));
                      applyTiming(s, d, s + 0.2);
                    }}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#0B132B]/80 hover:bg-[#14203F] border border-[#3A506B] hover:border-[#5BC0BE]/70 text-[11.5px] font-semibold text-[#D8E2EE] cursor-pointer transition-colors"
                  >
                    3s cuối
                  </button>
                </div>

                {onFocusMarkOnCanvas && (
                  <button
                    type="button"
                    onClick={() =>
                      onFocusMarkOnCanvas(effStart + Math.min(0.25, effDur * 0.25))
                    }
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#5BC0BE] hover:bg-[#49B0AE] text-[#0B132B] text-[11.5px] font-bold flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Chọn trên video</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Mark Animation Effect Picker */}
          {selectedTemplate && !isTrackTextLockedByAdmin && (
            <div className="p-3.5 rounded-xl bg-[#1C2541] border border-[#3A506B]/80">
              <TitleAnimationPicker
                title="Hiệu ứng chuyển động Mark"
                theme="navy"
                allowNone
                columns={2}
                pageSize={4}
                value={
                  (brandInfo.markAnimationPreset ??
                    selectedTemplate.textConfig.titleAnimation?.preset ??
                    'none') as TitleAnimationPresetId
                }
                previewText={
                  brandInfo.markLineTexts?.[0] ||
                  brandInfo.markCustomText ||
                  selectedTemplate.textConfig.lowerThird?.lines[0]?.text ||
                  selectedTemplate.textConfig.text ||
                  selectedTemplate.name
                }
                onChangePreset={(preset) =>
                  onChangeBrandInfo({
                    ...brandInfo,
                    markAnimationPreset: preset,
                  })
                }
              />
            </div>
          )}

          {/* Optional Logo Upload */}
          {isLogoLockedByAdmin ? (
            <div className="p-3.5 rounded-xl bg-[#0B132B]/70 border border-[#3A506B] flex items-center gap-2.5 text-[12.5px] text-[#9FB3C8]">
              <Lock className="w-4 h-4 shrink-0 text-[#5BC0BE]" />
              <span>Logo thương hiệu được Admin khóa cố định vị trí và hình ảnh theo mẫu.</span>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-[#1C2541] border border-[#3A506B]/80 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-12 h-12 rounded-xl bg-[#0B132B] border border-[#3A506B] flex items-center justify-center overflow-hidden shrink-0">
                  {logoPreviewUrl ? (
                    <img
                      src={logoPreviewUrl}
                      alt="Logo thương hiệu"
                      className="w-full h-full object-contain p-1"
                    />
                  ) : (
                    <ImagePlus className="w-5 h-5 text-[#5BC0BE]/75" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-semibold text-[#F1F5F9] truncate">
                    Logo thương hiệu (tùy chọn)
                  </div>
                  <div className="text-[12px] text-[#9FB3C8] truncate">
                    {uploadedLogoAsset?.name ||
                      activePresetLogo?.name ||
                      'Chưa chọn logo'}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  disabled={uploadingLogo}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[#0B132B]/80 hover:bg-[#14203F] border border-[#3A506B] hover:border-[#5BC0BE]/70 text-[12.5px] font-semibold text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                >
                  {uploadingLogo ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#5BC0BE]" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[#5BC0BE]" />
                  )}
                  <span>{logoPreviewUrl ? 'Đổi logo' : 'Tải logo lên'}</span>
                </button>

                {logoPreviewUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeBrandInfo({
                        ...brandInfo,
                        logoMediaId: undefined,
                        logoAssetId: undefined,
                        logoCleared: true,
                      })
                    }
                    title="Bỏ logo"
                    aria-label="Bỏ logo"
                    className="min-w-[40px] min-h-[40px] rounded-xl bg-[#0B132B]/80 hover:bg-red-950/60 border border-[#3A506B] text-[#9FB3C8] hover:text-red-300 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {logoError && (
            <div className="text-xs text-red-200 bg-red-950/50 border border-red-400/40 rounded-xl px-3 py-2">
              {logoError}
            </div>
          )}
        </div>
      )}

      {/* Edit Mark Content Modal */}
      {editingTpl && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingTpl(null)}
        >
          <form
            onSubmit={handleConfirmEditModal}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#1C2541] border border-[#3A506B] text-[#F1F5F9] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-5 py-4 border-b border-[#3A506B]/60 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[15px] font-display font-bold text-[#F1F5F9] truncate">
                  Sửa nội dung Mark
                </h3>
                <p className="text-[12px] text-[#9FB3C8] truncate">
                  {editingTpl.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingTpl(null)}
                aria-label="Đóng bảng sửa nội dung Mark"
                className="w-8 h-8 rounded-lg hover:bg-[#0B132B] text-[#9FB3C8] hover:text-[#F1F5F9] flex items-center justify-center cursor-pointer transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              <MiniTitleTemplateCanvas
                tpl={editingTpl}
                lineTextsOverride={
                  editingTpl.textConfig.lowerThird ? draftLines : undefined
                }
                customTextOverride={
                  editingTpl.textConfig.lowerThird ? undefined : draftCustomText
                }
                heightClass="h-[124px]"
              />

              {editingTpl.textConfig.lowerThird ? (
                <div className="space-y-3">
                  {editingTpl.textConfig.lowerThird.lines.map((line, idx) => (
                    <div key={line.id || idx} className="space-y-1">
                      <label className="block text-[12.5px] font-semibold text-[#9FB3C8]">
                        Dòng {idx + 1}
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={draftLines[idx] ?? ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setDraftLines((prev) => {
                            const next = [...prev];
                            next[idx] = val;
                            return next;
                          });
                        }}
                        placeholder={line.text || `Nhập nội dung dòng ${idx + 1}...`}
                        className="w-full min-h-[42px] px-3 rounded-xl bg-[#0B132B] border border-[#3A506B] text-[13.5px] text-[#F1F5F9] placeholder-[#6B829D] focus:outline-none focus:border-[#5BC0BE]"
                      />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="space-y-1">
                  <label className="block text-[12.5px] font-semibold text-[#9FB3C8]">
                    Nội dung hiển thị
                  </label>
                  <textarea
                    rows={3}
                    maxLength={220}
                    value={draftCustomText}
                    onChange={(e) => setDraftCustomText(e.target.value)}
                    placeholder={editingTpl.textConfig.text}
                    className="w-full p-3 rounded-xl bg-[#0B132B] border border-[#3A506B] text-[13.5px] text-[#F1F5F9] placeholder-[#6B829D] focus:outline-none focus:border-[#5BC0BE]"
                  />
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[#3A506B]/60 bg-[#0B132B]/60 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={handleResetModalSampleText}
                className="min-h-[38px] px-3 rounded-xl bg-[#1C2541] hover:bg-[#253256] border border-[#3A506B] text-[12.5px] font-semibold text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#5BC0BE]" />
                <span>Khôi phục chữ mẫu</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingTpl(null)}
                  className="min-h-[38px] px-4 rounded-xl bg-[#1C2541] hover:bg-[#253256] border border-[#3A506B] text-[12.5px] font-semibold text-[#E2E8F0] cursor-pointer transition-colors"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] px-4 rounded-xl bg-[#5BC0BE] hover:bg-[#49B0AE] text-[12.5px] font-bold text-[#0B132B] cursor-pointer transition-colors"
                >
                  Áp dụng Mark
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
