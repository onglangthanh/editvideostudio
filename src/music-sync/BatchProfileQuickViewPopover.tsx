import React, { useEffect } from 'react';
import {
  Check,
  ExternalLink,
  Film,
  FolderOpen,
  Layers,
  Power,
  RotateCcw,
  Sparkles,
  Type,
  X,
} from 'lucide-react';
import type { TitleDesignTemplate } from '../types/template';
import type {
  BatchIntroOutroOption,
  BatchOverlayOption,
  BatchPerVideoOverlayOverride,
  BatchPerVideoSlotOverride,
  BatchPerVideoTitleOverride,
  BatchPlanItem,
  BatchResolvedSourceTag,
} from './batchRhythmEngine';

export type QuickViewSlotKind = 'intro' | 'outro' | 'title' | 'overlay';

interface BatchProfileQuickViewPopoverProps {
  kind: QuickViewSlotKind;
  item: BatchPlanItem;
  isRunningBatch: boolean;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  titleTemplates: TitleDesignTemplate[];
  overlayPool: BatchOverlayOption[];
  onClose: () => void;
  onOpenProfileVariants?: () => void;
  updateVideoSlotOverride: (
    kind: 'intro' | 'outro',
    itemIndex: number,
    patch: BatchPerVideoSlotOverride | null
  ) => void;
  updateVideoTitleOverride: (
    itemIndex: number,
    patch: BatchPerVideoTitleOverride | null
  ) => void;
  updateVideoOverlayOverride: (
    itemIndex: number,
    patch: BatchPerVideoOverlayOverride | null
  ) => void;
}

const SOURCE_TAG_META: Record<
  BatchResolvedSourceTag,
  { label: string; className: string }
> = {
  master: {
    label: 'Theo Master Profile',
    className: 'bg-[#D4A359]/12 border-[#D4A359]/35 text-[#F5DFB0]',
  },
  variant: {
    label: 'Theo Variant riêng',
    className: 'bg-sky-500/12 border-sky-400/35 text-sky-200',
  },
  custom: {
    label: 'Tùy chỉnh riêng video',
    className: 'bg-emerald-500/12 border-emerald-400/35 text-emerald-200',
  },
  none: {
    label: 'Đang tắt trong Profile',
    className: 'bg-white/[0.04] border-white/[0.1] text-zinc-400',
  },
};

function formatPickMode(mode?: string): string {
  if (mode === 'auto_no_repeat') return 'Xoay vòng tự động';
  if (mode === 'random_cycle') return 'Xoay vòng ngẫu nhiên';
  if (mode === 'manual' || mode === 'single') return 'Chỉ định cố định';
  if (mode === 'per_video') return 'Theo từng video';
  if (mode === 'none') return 'Tắt';
  return mode || 'Mặc định';
}

function formatTitleStartMode(mode: string, offsetSec: number): string {
  if (mode === 'after_intro') {
    return offsetSec > 0 ? `Sau Intro +${offsetSec.toFixed(1)}s` : 'Ngay sau Intro';
  }
  return `Từ giây ${offsetSec.toFixed(1)}s`;
}

export const BatchProfileQuickViewPopover: React.FC<BatchProfileQuickViewPopoverProps> = ({
  kind,
  item,
  isRunningBatch,
  introPool,
  outroPool,
  titleTemplates,
  overlayPool,
  onClose,
  onOpenProfileVariants,
  updateVideoSlotOverride,
  updateVideoTitleOverride,
  updateVideoOverlayOverride,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const introMeta = item.introResolvedMeta;
  const outroMeta = item.outroResolvedMeta;
  const titleMeta = item.titleResolvedMeta;
  const overlayMeta = item.overlayResolvedMeta;

  const sourceTag: BatchResolvedSourceTag =
    kind === 'intro'
      ? introMeta?.sourceTag ?? (item.introHasOverride ? 'custom' : item.introOption ? 'master' : 'none')
      : kind === 'outro'
      ? outroMeta?.sourceTag ?? (item.outroHasOverride ? 'custom' : item.outroOption ? 'master' : 'none')
      : kind === 'title'
      ? titleMeta?.sourceTag ?? (item.titleHasOverride ? 'custom' : item.titleEnabledResolved ? 'master' : 'none')
      : overlayMeta?.sourceTag ?? (item.overlayHasOverride ? 'custom' : item.overlayEnabledResolved ? 'master' : 'none');

  const tagInfo = SOURCE_TAG_META[sourceTag];

  const headerTitle =
    kind === 'intro'
      ? 'INTRO · Đầu video'
      : kind === 'outro'
      ? 'OUTRO · Cuối video'
      : kind === 'title'
      ? 'TITLE · Tiêu đề chữ'
      : 'OVERLAY · Lớp phủ (.MOV / Template)';

  const HeaderIcon =
    kind === 'intro'
      ? Film
      : kind === 'outro'
      ? Film
      : kind === 'title'
      ? Type
      : Sparkles;

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        className="w-full max-w-[460px] rounded-xl bg-[#13161E] border border-white/[0.12] shadow-2xl overflow-hidden text-xs text-zinc-200"
      >
        {/* Top Bar */}
        <div className="px-4 py-3 bg-[#171B25] border-b border-white/[0.08] flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white text-[13px]">
                <HeaderIcon className="w-4 h-4 text-[#D4A359]" />
                <span>{headerTitle}</span>
              </span>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-medium ${tagInfo.className}`}>
                {tagInfo.label}
              </span>
            </div>
            <div className="text-[11px] text-zinc-400 truncate font-mono-tabular">
              Video #{String(item.index).padStart(2, '0')}
              {item.variantName ? ` · Variant ${item.variantName}` : ''}
              {item.aspectRatio ? ` (${item.aspectRatio})` : ''}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng xem nhanh"
            className="w-7 h-7 rounded-lg bg-white/[0.05] hover:bg-white/[0.12] text-zinc-400 hover:text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 space-y-3 max-h-[68vh] overflow-y-auto">
          {/* INTRO QUICK VIEW */}
          {kind === 'intro' && (
            <>
              <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">Nội dung áp dụng</span>
                  <span
                    className={`font-semibold text-[11.5px] ${
                      introMeta?.enabled ? 'text-zinc-100' : 'text-zinc-500'
                    }`}
                  >
                    {introMeta?.enabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                </div>

                <div className="text-[13px] font-semibold text-[#F5DFB0] break-words">
                  {introMeta?.label || item.introOption?.label || 'Không dùng Intro'}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.06] text-[11px]">
                  <div>
                    <div className="text-zinc-500 text-[10px]">Chế độ nguồn</div>
                    <div className="text-zinc-200 font-medium mt-0.5">
                      {introMeta?.sourceMode === 'title_template'
                        ? 'Title Template sáng tạo'
                        : introMeta?.sourceMode === 'motion_title'
                        ? 'Motion Title 2D/3D'
                        : introMeta?.sourceMode === 'hybrid'
                        ? 'Kết hợp Media + Chữ'
                        : introMeta?.sourceScope === 'drive_folder'
                        ? 'Google Drive'
                        : 'Video / Brand Kit'}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Thời lượng Intro</div>
                    <div className="text-zinc-200 font-mono-tabular font-semibold mt-0.5">
                      {item.introDuration > 0 ? `${item.introDuration.toFixed(1)}s` : '0.0s'}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Cách chọn</div>
                    <div className="text-zinc-200 mt-0.5">
                      {formatPickMode(introMeta?.pickMode)}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Logo &amp; Chuyển cảnh</div>
                    <div className="text-zinc-200 mt-0.5">
                      {introMeta?.showLogo === false ? 'Ẩn logo' : 'Có logo'} ·{' '}
                      {introMeta?.transitionType && introMeta.transitionType !== 'none'
                        ? introMeta.transitionType
                        : 'Cắt thẳng'}
                    </div>
                  </div>
                </div>

                {introMeta?.sourceScope === 'drive_folder' && (
                  <div className="px-2.5 py-1.5 rounded bg-sky-500/10 border border-sky-400/25 flex items-center gap-1.5 text-[11px] text-sky-200">
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Thư mục Drive: {introMeta.driveFolderName || 'Đã liên kết'}
                      {introMeta.drivePending ? ' (Đang nạp file...)' : ''}
                    </span>
                  </div>
                )}

                {(introMeta?.kickerText || introMeta?.headlineText || introMeta?.subText) && (
                  <div className="p-2.5 rounded bg-[#141720] border border-white/[0.06] space-y-1">
                    <div className="text-[10px] text-zinc-500 uppercase tracking-wider">
                      Nội dung chữ trong Intro
                    </div>
                    {introMeta.kickerText && (
                      <div className="text-[10.5px] text-[#E4B872] font-medium">
                        {introMeta.kickerText}
                      </div>
                    )}
                    {introMeta.headlineText && (
                      <div className="text-[12px] text-white font-semibold">
                        {introMeta.headlineText}
                      </div>
                    )}
                    {introMeta.subText && (
                      <div className="text-[11px] text-zinc-400">{introMeta.subText}</div>
                    )}
                  </div>
                )}
              </div>

              {/* Per-video Quick Override Controls */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400 font-medium">
                    Điều chỉnh nhanh cho Video #{String(item.index).padStart(2, '0')}
                  </span>
                  {item.introHasOverride && (
                    <button
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => updateVideoSlotOverride('intro', item.index, null)}
                      className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Khôi phục theo Profile</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() =>
                      updateVideoSlotOverride('intro', item.index, {
                        enabled: !(introMeta?.enabled ?? Boolean(item.introOption)),
                      })
                    }
                    className={`h-8 px-3 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      introMeta?.enabled
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{introMeta?.enabled ? 'Đang bật' : 'Đang tắt'}</span>
                  </button>

                  {introPool.length > 0 && (
                    <select
                      disabled={isRunningBatch}
                      value={item.introOption?.choiceId ?? ''}
                      onChange={(e) =>
                        updateVideoSlotOverride('intro', item.index, {
                          enabled: true,
                          choiceId: e.target.value,
                        })
                      }
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-100"
                    >
                      {!item.introOption && (
                        <option value="">-- Đổi sang file Intro khác --</option>
                      )}
                      {introPool.map((opt) => (
                        <option key={opt.choiceId} value={opt.choiceId}>
                          {opt.label} ({opt.duration.toFixed(1)}s)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </>
          )}

          {/* OUTRO QUICK VIEW */}
          {kind === 'outro' && (
            <>
              <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">Nội dung áp dụng</span>
                  <span
                    className={`font-semibold text-[11.5px] ${
                      outroMeta?.enabled ? 'text-zinc-100' : 'text-zinc-500'
                    }`}
                  >
                    {outroMeta?.enabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                </div>

                <div className="text-[13px] font-semibold text-[#F5DFB0] break-words">
                  {outroMeta?.label || item.outroOption?.label || 'Không dùng Outro'}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.06] text-[11px]">
                  <div>
                    <div className="text-zinc-500 text-[10px]">Kho nguồn Outro</div>
                    <div className="text-zinc-200 font-medium mt-0.5">
                      {outroMeta?.sourceScope === 'drive_folder'
                        ? 'Google Drive'
                        : 'Kho Brand / Mặc định'}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Thời lượng Outro</div>
                    <div className="text-zinc-200 font-mono-tabular font-semibold mt-0.5">
                      {item.outroDuration > 0 ? `${item.outroDuration.toFixed(1)}s` : '0.0s'}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Cách chọn</div>
                    <div className="text-zinc-200 mt-0.5">
                      {formatPickMode(outroMeta?.pickMode)}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Hiệu ứng kết &amp; Logo</div>
                    <div className="text-zinc-200 mt-0.5">
                      {outroMeta?.endingEffect && outroMeta.endingEffect !== 'none'
                        ? outroMeta.endingEffect
                        : 'Không'}{' '}
                      · {outroMeta?.showLogo === false ? 'Ẩn logo' : 'Có logo'}
                    </div>
                  </div>
                </div>

                {outroMeta?.sourceScope === 'drive_folder' && (
                  <div className="px-2.5 py-1.5 rounded bg-sky-500/10 border border-sky-400/25 flex items-center gap-1.5 text-[11px] text-sky-200">
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Drive Location:{' '}
                      {outroMeta.driveFolderPath ||
                        outroMeta.driveFolderName ||
                        'Đã liên kết'}
                      {outroMeta.drivePending ? ' (Đang nạp file...)' : ''}
                    </span>
                  </div>
                )}

                {(outroMeta?.headlineText || outroMeta?.ctaText) && (
                  <div className="p-2.5 rounded bg-[#141720] border border-white/[0.06] space-y-1">
                    <div className="text-[10px] text-zinc-500 uppercase tracking-wider">
                      Thông điệp cuối video
                    </div>
                    {outroMeta.headlineText && (
                      <div className="text-[12px] text-white font-semibold">
                        {outroMeta.headlineText}
                      </div>
                    )}
                    {outroMeta.ctaText && (
                      <div className="text-[11px] text-[#E4B872]">{outroMeta.ctaText}</div>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400 font-medium">
                    Điều chỉnh nhanh cho Video #{String(item.index).padStart(2, '0')}
                  </span>
                  {item.outroHasOverride && (
                    <button
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => updateVideoSlotOverride('outro', item.index, null)}
                      className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Khôi phục theo Profile</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() =>
                      updateVideoSlotOverride('outro', item.index, {
                        enabled: !(outroMeta?.enabled ?? Boolean(item.outroOption)),
                      })
                    }
                    className={`h-8 px-3 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      outroMeta?.enabled
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{outroMeta?.enabled ? 'Đang bật' : 'Đang tắt'}</span>
                  </button>

                  {outroPool.length > 0 && (
                    <select
                      disabled={isRunningBatch}
                      value={item.outroOption?.choiceId ?? ''}
                      onChange={(e) =>
                        updateVideoSlotOverride('outro', item.index, {
                          enabled: true,
                          choiceId: e.target.value,
                        })
                      }
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-100"
                    >
                      {!item.outroOption && (
                        <option value="">-- Đổi sang file Outro khác --</option>
                      )}
                      {outroPool.map((opt) => (
                        <option key={opt.choiceId} value={opt.choiceId}>
                          {opt.label} ({opt.duration.toFixed(1)}s)
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </>
          )}

          {/* TITLE QUICK VIEW */}
          {kind === 'title' && (
            <>
              <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">
                    Mẫu: <strong className="text-zinc-100">{titleMeta?.templateName || item.titleTemplateName}</strong>
                  </span>
                  <span
                    className={`font-semibold text-[11.5px] ${
                      item.titleEnabledResolved ? 'text-emerald-300' : 'text-zinc-500'
                    }`}
                  >
                    {item.titleEnabledResolved ? 'Đang bật' : 'Đang tắt'}
                  </span>
                </div>

                {/* Live Text Box */}
                <div className="p-2.5 rounded-md bg-[#161922] border border-white/[0.08] space-y-1">
                  <div className="text-[12.5px] font-bold text-white leading-snug break-words">
                    {item.titleLine1 || <span className="text-zinc-500 italic">(Trống dòng 1)</span>}
                  </div>
                  {item.titleLine2 && (
                    <div className="text-[11px] text-[#E4B872] leading-snug break-words">
                      {item.titleLine2}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/[0.06] text-[11px]">
                  <div>
                    <div className="text-zinc-500 text-[10px]">Thời điểm hiển thị</div>
                    <div className="text-zinc-200 font-mono-tabular mt-0.5">
                      {item.titleEnabledResolved && item.titleStartTime !== null
                        ? `${item.titleStartTime.toFixed(1)}s → ${(
                            item.titleStartTime + item.titleDuration
                          ).toFixed(1)}s (${item.titleDuration.toFixed(1)}s)`
                        : formatTitleStartMode(item.titleStartMode, item.titleOffsetSec)}
                    </div>
                  </div>
                  <div>
                    <div className="text-zinc-500 text-[10px]">Tọa độ &amp; Tỷ lệ</div>
                    <div className="text-zinc-200 font-mono-tabular mt-0.5">
                      X {item.titleX}% · Y {item.titleY}% · Scale {titleMeta?.scale ?? item.titleScale ?? 100}%
                    </div>
                  </div>
                </div>
              </div>

              {/* Quick inline edit for Title */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400 font-medium">
                    Sửa nhanh Title cho Video #{String(item.index).padStart(2, '0')}
                  </span>
                  {item.titleHasOverride && (
                    <button
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => updateVideoTitleOverride(item.index, null)}
                      className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Khôi phục theo Profile</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() =>
                      updateVideoTitleOverride(item.index, {
                        enabled: !item.titleEnabledResolved,
                      })
                    }
                    className={`h-8 px-3 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      item.titleEnabledResolved
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>{item.titleEnabledResolved ? 'Đang bật' : 'Đang tắt'}</span>
                  </button>

                  {titleTemplates.length > 0 && (
                    <select
                      disabled={isRunningBatch}
                      value={item.titleTemplateId || titleTemplates[0]?.id || ''}
                      onChange={(e) =>
                        updateVideoTitleOverride(item.index, {
                          enabled: true,
                          templateId: e.target.value,
                        })
                      }
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-100"
                    >
                      {titleTemplates.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <input
                  type="text"
                  disabled={isRunningBatch}
                  value={item.titleLine1}
                  onChange={(e) =>
                    updateVideoTitleOverride(item.index, {
                      enabled: true,
                      line1: e.target.value,
                    })
                  }
                  placeholder="Dòng 1 tiêu đề chính..."
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11.5px] text-white"
                />
                <input
                  type="text"
                  disabled={isRunningBatch}
                  value={item.titleLine2}
                  onChange={(e) =>
                    updateVideoTitleOverride(item.index, {
                      enabled: true,
                      line2: e.target.value,
                    })
                  }
                  placeholder="Dòng 2 phụ đề..."
                  className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-200"
                />
              </div>
            </>
          )}

          {/* OVERLAY QUICK VIEW */}
          {kind === 'overlay' && (
            <>
              <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400">
                    Tổng số lớp:{' '}
                    <strong className="font-mono-tabular text-zinc-100">
                      {overlayMeta?.itemCount ?? 0} lớp
                    </strong>
                  </span>
                  <span
                    className={`font-semibold text-[11.5px] ${
                      overlayMeta?.enabled ? 'text-emerald-300' : 'text-zinc-500'
                    }`}
                  >
                    {overlayMeta?.enabled ? 'Đang bật' : 'Đang tắt'}
                  </span>
                </div>

                {overlayMeta?.sourceScope === 'drive_folder' && (
                  <div className="px-2.5 py-1.5 rounded bg-sky-500/10 border border-sky-400/25 flex items-center gap-1.5 text-[11px] text-sky-200">
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Nguồn Drive: {overlayMeta.driveFolderName || 'Đã liên kết'}
                    </span>
                  </div>
                )}

                {overlayMeta && overlayMeta.items.length > 0 ? (
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-0.5">
                    {overlayMeta.items.map((layer, idx) => (
                      <div
                        key={layer.id || `${layer.choiceId}_${idx}`}
                        className="p-2 rounded bg-[#141720] border border-white/[0.06] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-zinc-100 truncate">
                            #{idx + 1} · {layer.label}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.06] text-[9.5px] text-[#E4B872] shrink-0">
                            {layer.isTemplate ? 'Template' : '.MOV / Media'}
                            {layer.categoryTag ? ` · ${layer.categoryTag}` : ''}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] font-mono-tabular text-zinc-400">
                          <span>
                            {layer.startTime.toFixed(1)}s → {layer.endTime.toFixed(1)}s ({layer.duration.toFixed(1)}s)
                          </span>
                          <span>
                            X {layer.x}% · Y {layer.y}% · Scale {layer.scale}% · Alpha {Math.round(layer.opacity * 100)}%
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="py-3 text-center text-zinc-500 text-[11px]">
                    Chưa có lớp Overlay nào đang kích hoạt cho video này.
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-zinc-400 font-medium">
                    Điều chỉnh nhanh cho Video #{String(item.index).padStart(2, '0')}
                  </span>
                  {item.overlayHasOverride && (
                    <button
                      type="button"
                      disabled={isRunningBatch}
                      onClick={() => updateVideoOverlayOverride(item.index, null)}
                      className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Khôi phục theo Profile</span>
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isRunningBatch}
                    onClick={() =>
                      updateVideoOverlayOverride(item.index, {
                        enabled: !(overlayMeta?.enabled ?? item.overlayEnabledResolved),
                      })
                    }
                    className={`h-8 px-3 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      overlayMeta?.enabled ?? item.overlayEnabledResolved
                        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
                        : 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    <span>
                      {overlayMeta?.enabled ?? item.overlayEnabledResolved ? 'Đang bật' : 'Đang tắt'}
                    </span>
                  </button>

                  {overlayPool.length > 0 && (
                    <select
                      disabled={isRunningBatch}
                      value={
                        overlayMeta?.items[0]?.choiceId ??
                        item.overlayOption?.choiceId ??
                        ''
                      }
                      onChange={(e) =>
                        updateVideoOverlayOverride(item.index, {
                          enabled: true,
                          choiceId: e.target.value,
                        })
                      }
                      className="flex-1 h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-100"
                    >
                      <option value="">-- Đổi lớp Overlay chính --</option>
                      {overlayPool.map((ov) => (
                        <option key={ov.choiceId} value={ov.choiceId}>
                          {ov.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-4 py-2.5 bg-[#10131A] border-t border-white/[0.08] flex items-center justify-between gap-2">
          {onOpenProfileVariants ? (
            <button
              type="button"
              disabled={isRunningBatch}
              onClick={() => {
                onClose();
                onOpenProfileVariants();
              }}
              className="h-8 px-3 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[#F5DFB0] font-medium text-[11px] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Chỉnh trong Profile &amp; Variants</span>
              <ExternalLink className="w-3 h-3 opacity-75" />
            </button>
          ) : (
            <span className="text-[10.5px] text-zinc-500">Dữ liệu đồng bộ theo Profile</span>
          )}

          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>Xong</span>
          </button>
        </div>
      </div>
    </div>
  );
};
