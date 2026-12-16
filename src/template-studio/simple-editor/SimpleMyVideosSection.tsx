import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Film,
  Loader2,
  RefreshCw,
  Scissors,
  Upload,
  XCircle,
} from 'lucide-react';
import { MediaAsset } from '../../types/studio';
import { TemplateComponent, TemplateSlotAssignment } from '../../types/template';
import { roundTime } from '../../utils/timecode';

interface SimpleMyVideosSectionProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  slots: TemplateComponent[];
  assignments: Record<string, TemplateSlotAssignment>;
  uploadedMedia: MediaAsset[];
  templateFps?: number;
  batchNotice?: string | null;
  slotWarnings: Record<string, string>;
  slotErrors: Record<string, string>;
  loadingSlotId: string | null;
  batchLoading: boolean;
  onBatchUpload: () => void;
  onReplaceSlot: (slot: TemplateComponent) => void;
  onOpenRefineSlot: (slot: TemplateComponent) => void;
  onFocusSlot: (slot: TemplateComponent) => void;
}

export const SimpleMyVideosSection: React.FC<SimpleMyVideosSectionProps> = ({
  isOpen,
  onToggleOpen,
  slots,
  assignments,
  uploadedMedia,
  batchNotice,
  slotErrors,
  loadingSlotId,
  batchLoading,
  onBatchUpload,
  onReplaceSlot,
  onOpenRefineSlot,
  onFocusSlot,
}) => {
  const replacedCount = slots.filter((s) => Boolean(assignments[s.id]?.mediaAssetId)).length;

  return (
    <div className="rounded-2xl bg-[#1C2541] border border-[#3A506B]/75 overflow-hidden transition-colors shadow-sm">
      <div
        onClick={onToggleOpen}
        role="button"
        tabIndex={0}
        aria-expanded={isOpen}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggleOpen();
          }
        }}
        className="w-full px-5 py-4 flex flex-col gap-2.5 text-left hover:bg-[#232F52] transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0B132B] border border-[#3A506B]/60 text-[#5BC0BE] flex items-center justify-center shrink-0">
              <Film className="w-[17px] h-[17px]" />
            </span>
            <div className="min-w-0">
              <span className="block text-[15px] font-['Be_Vietnam_Pro',sans-serif] font-bold text-[#F1F5F9] truncate">
                Tải lên
              </span>
              <span className="block text-[12.5px] text-[#9FB3C8] truncate">
                Và điều chỉnh từng cảnh nếu cần
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[12.5px] font-mono-tabular font-semibold text-[#5BC0BE] bg-[#0B132B]/75 border border-[#3A506B]/70 px-2 py-0.5 rounded-md">
              {replacedCount}/{slots.length}
            </span>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-semibold border transition-colors ${
                isOpen
                  ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                  : 'bg-[#0B132B]/75 text-[#5BC0BE] border-[#3A506B]'
              }`}
            >
              <span>{isOpen ? 'Thu gọn' : 'Chi tiết'}</span>
              {isOpen ? (
                <ChevronUp className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              )}
            </span>
          </div>
        </div>

        {!isOpen && (
          <div className="pt-0.5">
            <button
              type="button"
              disabled={batchLoading}
              onClick={(e) => {
                e.stopPropagation();
                onBatchUpload();
              }}
              className="w-full min-h-[42px] px-4 rounded-xl bg-[#0B132B]/75 hover:bg-[#131E3D] border border-[#3A506B] text-[13.5px] font-semibold text-[#F1F5F9] flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
            >
              {batchLoading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#5BC0BE]" />
              ) : (
                <Upload className="w-4 h-4 text-[#5BC0BE]" />
              )}
              <span>{batchLoading ? 'Đang tải video...' : 'Upload / Replace videos'}</span>
            </button>
          </div>
        )}
      </div>

      {isOpen && (
        <div className="px-5 pb-5 pt-3 border-t border-[#3A506B]/55 bg-[#141D36] space-y-3">
          <button
            type="button"
            disabled={batchLoading}
            onClick={onBatchUpload}
            className="w-full min-h-[44px] px-4 rounded-xl bg-[#5BC0BE] hover:bg-[#70D0CE] text-[#0B132B] text-[13.5px] font-bold flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-60"
          >
            {batchLoading ? (
              <Loader2 className="w-4 h-4 animate-spin text-[#0B132B]" />
            ) : (
              <Upload className="w-4 h-4 text-[#0B132B]" />
            )}
            <span>{batchLoading ? 'Đang kiểm tra video...' : 'Upload / Replace videos'}</span>
          </button>

          {batchNotice && (
            <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-400/35 text-[12.5px] text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-400" />
              <span>{batchNotice}</span>
            </div>
          )}

          <div className="space-y-2">
            {slots.map((slot, idx) => {
              const assignment = assignments[slot.id];
              const asset = assignment?.mediaAssetId
                ? uploadedMedia.find((m) => m.id === assignment.mediaAssetId)
                : undefined;
              const isLoading = loadingSlotId === slot.id;
              const err = slotErrors[slot.id];

              const speed = Math.max(0.25, Math.min(4, assignment?.speed ?? slot.speed ?? 1));
              const effDur = roundTime(assignment?.customDuration ?? slot.duration);
              const requiredSourceSpan = roundTime(effDur * speed);
              const trimStart = assignment?.trimStart ?? 0;
              const trimEnd = assignment?.trimEnd ?? requiredSourceSpan;
              const sourceSpan =
                asset?.type === 'video'
                  ? roundTime(
                      Math.max(
                        0.1,
                        Math.min(asset.duration, trimEnd) - Math.min(trimStart, asset.duration)
                      )
                    )
                  : effDur;
              const isDurationShort =
                asset?.type === 'video' &&
                asset.duration < requiredSourceSpan - 0.08 &&
                sourceSpan < requiredSourceSpan - 0.08;

              const displayThumbUrl = assignment?.thumbnailUrl || asset?.thumbnailUrl;
              const cropInset = assignment?.crop?.top ?? 0;
              const thumbScaleStyle =
                cropInset > 0.005 ? { transform: `scale(${1 + cropInset * 2.2})` } : undefined;

              return (
                <div
                  key={slot.id}
                  onClick={() => onFocusSlot(slot)}
                  className={`p-3 rounded-xl border transition-colors cursor-pointer ${
                    err || isDurationShort
                      ? 'bg-red-950/40 border-red-400/50'
                      : asset
                      ? 'bg-[#1C2541] border-[#3A506B]/80 hover:border-[#5BC0BE]/70'
                      : 'bg-[#0B132B]/55 border-dashed border-[#3A506B] hover:border-[#5BC0BE]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    {/* Always display first frame (or confirmed segment start frame) thumbnail */}
                    <div className="w-24 h-14 rounded-lg bg-[#0B132B] overflow-hidden shrink-0 flex items-center justify-center relative border border-[#3A506B]/60">
                      {displayThumbUrl ? (
                        <img
                          src={displayThumbUrl}
                          alt={`Video ${idx + 1}`}
                          style={thumbScaleStyle}
                          className="w-full h-full object-cover"
                        />
                      ) : asset?.type === 'video' && asset.objectUrl ? (
                        <video
                          src={`${asset.objectUrl}#t=${Math.max(0.01, trimStart)}`}
                          muted
                          playsInline
                          preload="metadata"
                          style={thumbScaleStyle}
                          className="w-full h-full object-cover pointer-events-none"
                        />
                      ) : asset?.type === 'image' && asset.objectUrl ? (
                        <img
                          src={asset.objectUrl}
                          alt={`Ảnh ${idx + 1}`}
                          style={thumbScaleStyle}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="text-[12px] font-mono-tabular font-semibold text-[#9FB3C8]">
                          #{idx + 1}
                        </span>
                      )}

                      {isLoading && (
                        <div className="absolute inset-0 bg-[#0B132B]/75 flex items-center justify-center">
                          <Loader2 className="w-4 h-4 text-[#5BC0BE] animate-spin" />
                        </div>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13px] font-mono-tabular font-semibold text-[#F1F5F9]">
                          {slot.duration.toFixed(1)}s
                        </span>
                        {!isLoading && asset && !err && !isDurationShort && (
                          <CheckCircle2
                            aria-label="Đủ thời lượng"
                            className="w-4 h-4 text-[#5BC0BE] shrink-0"
                          />
                        )}
                        {!isLoading && (err || isDurationShort) && (
                          <XCircle
                            aria-label="Thiếu thời lượng"
                            className="w-4 h-4 text-red-400 shrink-0"
                          />
                        )}
                      </div>

                      <div className="text-[12px] text-[#9FB3C8] truncate mt-0.5">
                        {asset ? (
                          asset.type === 'video' ? (
                            <span>
                              Video {asset.duration.toFixed(1)}s
                              {speed < 0.99 ? ` · Slow-mo ${speed}x` : ''}
                            </span>
                          ) : (
                            <span>Ảnh tĩnh</span>
                          )
                        ) : (
                          <span>Chưa chọn video</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={isLoading || batchLoading}
                        title="Thay thế video"
                        aria-label="Thay thế video"
                        onClick={(e) => {
                          e.stopPropagation();
                          onReplaceSlot(slot);
                        }}
                        className="w-9 h-9 rounded-xl bg-[#0B132B] hover:bg-[#3A506B] border border-[#3A506B] text-[#E2E8F0] flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
                      >
                        <RefreshCw className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        disabled={isLoading || batchLoading}
                        title="Tinh chỉnh"
                        aria-label="Tinh chỉnh"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenRefineSlot(slot);
                        }}
                        className="w-9 h-9 rounded-xl bg-[#3A506B] hover:bg-[#5BC0BE] text-[#5BC0BE] hover:text-[#0B132B] flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-50 transition-colors"
                      >
                        <Scissors className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
