import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Crop,
  Film,
  Gauge,
  Image as ImageIcon,
  Minus,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AspectRatio, MediaAsset } from '../types/studio';
import { TemplateComponent, TemplateSlotAssignment } from '../types/template';
import { captureVideoElementThumbnail } from '../utils/mediaProbe';
import { roundTime } from '../utils/timecode';

interface FootageReplaceSheetProps {
  isOpen: boolean;
  slot: TemplateComponent | null;
  assignment: TemplateSlotAssignment | undefined;
  assignedAsset: MediaAsset | undefined;
  extraAssets: MediaAsset[];
  templateAspectRatio: AspectRatio;
  templateFps?: number;
  rhythmAllowsDuration: boolean;
  slotWarning?: string;
  onClose: () => void;
  onConfirm?: (capturedThumb?: string) => void;
  onPickVideo: () => void;
  onPickImage: () => void;
  onPickExtraMedia: () => void;
  onRemoveExtraMedia: (index: number) => void;
  onUpdateAssignment: (updater: (prev: TemplateSlotAssignment) => TemplateSlotAssignment) => void;
  onUpdateDuration: (nextDuration: number) => void;
  onClearSlot: () => void;
}

const SLOW_MO_PRESETS: Array<{ speed: number; label: string; sub: string }> = [
  { speed: 1, label: '1.0x', sub: 'Chuẩn' },
  { speed: 0.75, label: '0.75x', sub: 'Chậm nhẹ' },
  { speed: 0.5, label: '0.5x', sub: 'Slow-mo' },
  { speed: 0.25, label: '0.25x', sub: 'Siêu chậm' },
];

export const FootageReplaceSheet: React.FC<FootageReplaceSheetProps> = ({
  isOpen,
  slot,
  assignment,
  assignedAsset,
  extraAssets,
  templateAspectRatio,
  rhythmAllowsDuration,
  slotWarning,
  onClose,
  onConfirm,
  onPickVideo,
  onPickImage,
  onPickExtraMedia,
  onRemoveExtraMedia,
  onUpdateAssignment,
  onUpdateDuration,
  onClearSlot,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);

  const rules = slot?.replaceableRules;
  const allowVideo = !rules || rules.allowedMedia !== 'image';
  const allowImage = !rules || rules.allowedMedia !== 'video';
  const allowTrim = !rules || rules.allowTrim !== false;
  const allowCrop = !rules || rules.allowCrop !== false;

  const speed = Math.max(0.25, Math.min(4, assignment?.speed ?? slot?.speed ?? 1));
  const isSlowMotion = speed < 0.99;

  const slotBaseDur = slot?.duration ?? 4;
  const minDur = roundTime(Math.max(0.3, Math.min(slotBaseDur, rules?.minDuration ?? 0.5)));
  const maxDur = roundTime(
    Math.min(600, Math.max(minDur + 1, slotBaseDur, rules?.maxDuration ?? 60))
  );
  const effectiveDur = roundTime(
    Math.max(minDur, Math.min(maxDur, assignment?.customDuration ?? slotBaseDur))
  );
  const requiredSourceSpan = roundTime(effectiveDur * speed);
  const trimStart = Math.max(0, assignment?.trimStart ?? 0);
  const rawTrimEnd = assignment?.trimEnd ?? trimStart + requiredSourceSpan;
  const trimEnd =
    assignedAsset?.type === 'video'
      ? Math.min(assignedAsset.duration, Math.max(trimStart + 0.1, rawTrimEnd))
      : requiredSourceSpan;
  const cropInset = assignment?.crop?.top ?? 0;
  const fitMode = assignment?.fit || 'cover';

  const sourceSpan =
    assignedAsset?.type === 'video'
      ? roundTime(Math.max(0.1, Math.min(assignedAsset.duration, trimStart + requiredSourceSpan) - trimStart))
      : effectiveDur;

  const segmentEnd =
    assignedAsset?.type === 'video'
      ? roundTime(Math.min(assignedAsset.duration, trimStart + requiredSourceSpan))
      : effectiveDur;

  const outputDurFromSelection =
    assignedAsset?.type === 'video' ? roundTime(sourceSpan / speed) : effectiveDur;

  const isLonger =
    allowTrim &&
    assignedAsset?.type === 'video' &&
    assignedAsset.duration > requiredSourceSpan + 0.1;

  const isShorter =
    assignedAsset?.type === 'video' &&
    sourceSpan < requiredSourceSpan - 0.08 &&
    extraAssets.length === 0;

  const isDurationSufficient =
    !assignedAsset || assignedAsset.type === 'image' || !isShorter;

  const maxStartOffset =
    assignedAsset?.type === 'video'
      ? Math.max(0, roundTime(assignedAsset.duration - Math.min(assignedAsset.duration, requiredSourceSpan)))
      : 0;

  // Ideal slow-motion speed to stretch the available video duration cleanly to fill effectiveDur
  const availableFromTrimStart =
    assignedAsset?.type === 'video'
      ? Math.max(0.1, roundTime(assignedAsset.duration - trimStart))
      : effectiveDur;
  const idealAutoSlowSpeed =
    assignedAsset?.type === 'video' && availableFromTrimStart < effectiveDur
      ? Math.max(0.25, Math.min(1, Math.floor((availableFromTrimStart / effectiveDur) * 100) / 100))
      : null;

  const matchedSlotDur =
    assignedAsset?.type === 'video'
      ? roundTime(Math.max(minDur, Math.min(maxDur, assignedAsset.duration / speed)))
      : effectiveDur;

  useEffect(() => {
    const vid = videoRef.current;
    if (!vid || !assignedAsset || assignedAsset.type !== 'video') return;
    vid.playbackRate = speed;
    if (!previewPlaying) {
      try {
        vid.pause();
        if (Math.abs(vid.currentTime - trimStart) > 0.04) {
          vid.currentTime = trimStart;
        }
      } catch {
        // ignore seek error while loading
      }
      return;
    }

    const endBound = Math.min(assignedAsset.duration, trimStart + requiredSourceSpan);
    const onTimeUpdate = () => {
      if (vid.currentTime >= endBound) {
        vid.currentTime = trimStart;
      }
    };
    vid.addEventListener('timeupdate', onTimeUpdate);
    vid.play().catch(() => setPreviewPlaying(false));
    return () => {
      vid.removeEventListener('timeupdate', onTimeUpdate);
      vid.pause();
    };
  }, [previewPlaying, trimStart, requiredSourceSpan, speed, assignedAsset]);

  useEffect(() => {
    setPreviewPlaying(false);
  }, [slot?.id, assignedAsset?.id, isOpen]);

  if (!isOpen || !slot) return null;

  const aspectBoxClass =
    templateAspectRatio === '9:16'
      ? 'aspect-[9/16] max-h-[32vh]'
      : templateAspectRatio === '4:5'
      ? 'aspect-[4/5] max-h-[32vh]'
      : templateAspectRatio === '1:1'
      ? 'aspect-square max-h-[30vh]'
      : 'aspect-video max-h-[30vh]';

  const cropScale = 1 + cropInset * 2.2;

  const applySpeedUpdate = (nextSpeedRaw: number) => {
    const nextSpeed = Math.max(0.25, Math.min(2, Math.round(nextSpeedRaw * 100) / 100));
    const nextRequiredSpan = roundTime(effectiveDur * nextSpeed);
    onUpdateAssignment((prev) => {
      const prevStart = prev.trimStart ?? 0;
      const maxStart =
        assignedAsset?.type === 'video'
          ? Math.max(0, roundTime(assignedAsset.duration - Math.min(assignedAsset.duration, nextRequiredSpan)))
          : 0;
      const clampedStart = Math.min(prevStart, maxStart);
      const nextEnd =
        assignedAsset?.type === 'video'
          ? roundTime(Math.min(assignedAsset.duration, clampedStart + nextRequiredSpan))
          : effectiveDur;
      return {
        ...prev,
        speed: nextSpeed,
        trimStart: clampedStart,
        trimEnd: nextEnd,
      };
    });
  };

  const applySegmentStart = (nextStartRaw: number) => {
    if (!assignedAsset || assignedAsset.type !== 'video') return;
    const nextStart = Math.max(0, Math.min(maxStartOffset, roundTime(nextStartRaw)));
    const nextEnd = roundTime(Math.min(assignedAsset.duration, nextStart + requiredSourceSpan));
    onUpdateAssignment((prev) => ({
      ...prev,
      trimStart: nextStart,
      trimEnd: nextEnd,
    }));
    if (videoRef.current && !previewPlaying) {
      try {
        videoRef.current.currentTime = nextStart;
      } catch {
        // ignore
      }
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full sm:max-w-xl max-h-[94dvh] bg-[#14161B] border-t sm:border border-white/15 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Sheet Header */}
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
              Tinh chỉnh đoạn video
            </h3>
            <p className="text-[11px] text-[#9CA3AF] truncate font-mono-tabular">
              Khung {templateAspectRatio} · Chuẩn mẫu {effectiveDur.toFixed(1)}s
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[40px] min-h-[40px] rounded-xl hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
          {/* Live Target-Frame Preview */}
          <div className="rounded-2xl bg-[#0B0C0E] border border-white/10 p-3 flex flex-col items-center gap-2.5">
            <div
              className={`relative w-full ${aspectBoxClass} mx-auto rounded-xl overflow-hidden bg-black border border-white/10 flex items-center justify-center`}
            >
              {assignedAsset ? (
                assignedAsset.type === 'image' ? (
                  <img
                    src={assignedAsset.objectUrl}
                    alt={assignedAsset.name}
                    style={{ transform: `scale(${cropScale})` }}
                    className={`transition-transform ${
                      fitMode === 'fit_width'
                        ? 'w-full h-auto max-w-none shrink-0'
                        : fitMode === 'cover'
                        ? 'w-full h-full object-cover'
                        : 'w-full h-full object-contain'
                    }`}
                  />
                ) : (
                  <video
                    ref={videoRef}
                    src={assignedAsset.objectUrl}
                    playsInline
                    preload="auto"
                    muted={!((rules?.allowOriginalAudio || slot.allowOriginalAudio) && assignment?.useOriginalAudio)}
                    onLoadedMetadata={(e) => {
                      e.currentTarget.playbackRate = speed;
                      try {
                        e.currentTarget.currentTime = trimStart;
                      } catch {
                        // ignore
                      }
                    }}
                    onPlay={(e) => {
                      e.currentTarget.playbackRate = speed;
                    }}
                    style={{ transform: `scale(${cropScale})` }}
                    className={`transition-transform ${
                      fitMode === 'fit_width'
                        ? 'w-full h-auto max-w-none shrink-0'
                        : fitMode === 'cover'
                        ? 'w-full h-full object-cover'
                        : 'w-full h-full object-contain'
                    }`}
                  />
                )
              ) : (
                <div className="text-center px-4 space-y-1.5 text-[#9CA3AF]">
                  <Film className="w-7 h-7 text-[#D4A359]/70 mx-auto" />
                  <div className="text-xs font-medium text-[#E5E7EB]">
                    Chưa có video cho phân đoạn này
                  </div>
                </div>
              )}

              {assignedAsset?.type === 'video' && (
                <button
                  type="button"
                  onClick={() => setPreviewPlaying((p) => !p)}
                  aria-label={previewPlaying ? 'Tạm dừng xem thử' : 'Phát thử đoạn đã cắt'}
                  className="absolute bottom-2 right-2 min-h-[38px] px-3 rounded-xl bg-black/75 border border-white/20 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
                >
                  {previewPlaying ? (
                    <>
                      <Pause className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Tạm dừng</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5 text-[#D4A359] fill-current" />
                      <span>Xem thử đoạn</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {/* Pick / Replace Buttons */}
            <div className="w-full flex flex-wrap items-center gap-2">
              {allowVideo && (
                <button
                  type="button"
                  onClick={onPickVideo}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Film className="w-4 h-4" />
                  <span>{assignedAsset ? 'Đổi video khác' : 'Chọn video'}</span>
                </button>
              )}
              {allowImage && (
                <button
                  type="button"
                  onClick={onPickImage}
                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#F5F5F7] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon className="w-4 h-4 text-sky-300" />
                  <span>{assignedAsset ? 'Đổi ảnh khác' : 'Chọn ảnh'}</span>
                </button>
              )}
            </div>
          </div>

          {/* Friendly Warning Notice if any extra warning */}
          {slotWarning && isDurationSufficient && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{slotWarning}</span>
            </div>
          )}

          {/* Segment Range Picker */}
          {assignedAsset?.type === 'video' && allowTrim && (
            <div className="p-3.5 rounded-2xl bg-[#111317] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-[#F5F5F7]">
                  Chọn phân cảnh
                </span>
                <span className="font-mono-tabular text-[#D4A359]">
                  {trimStart.toFixed(2)}s → {segmentEnd.toFixed(2)}s
                </span>
              </div>

              {isLonger ? (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={trimStart <= 0}
                    onClick={() => applySegmentStart(trimStart - 0.5)}
                    className="min-w-[48px] min-h-[40px] rounded-xl bg-[#1B1E25] disabled:opacity-40 border border-white/10 text-xs font-mono-tabular text-[#E5E7EB] cursor-pointer"
                  >
                    -0.5s
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={maxStartOffset}
                    step={0.05}
                    value={Math.min(trimStart, maxStartOffset)}
                    onChange={(e) => applySegmentStart(parseFloat(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <button
                    type="button"
                    disabled={trimStart >= maxStartOffset}
                    onClick={() => applySegmentStart(trimStart + 0.5)}
                    className="min-w-[48px] min-h-[40px] rounded-xl bg-[#1B1E25] disabled:opacity-40 border border-white/10 text-xs font-mono-tabular text-[#E5E7EB] cursor-pointer"
                  >
                    +0.5s
                  </button>
                </div>
              ) : (
                <div className="text-[11.5px] text-[#9CA3AF]">
                  Đang dùng toàn bộ {assignedAsset.duration.toFixed(2)}s của video gốc.
                </div>
              )}
            </div>
          )}

          {/* Slow-motion Co giãn thời lượng Control */}
          {assignedAsset?.type === 'video' && (
            <div className="p-3.5 rounded-2xl bg-[#111317] border border-white/10 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                  <Gauge className="w-4 h-4 text-[#D4A359]" />
                  <span>Slow-motion (Co giãn thời lượng)</span>
                </span>
                <button
                  type="button"
                  onClick={() => applySpeedUpdate(isSlowMotion ? 1 : 0.5)}
                  className={`min-h-[32px] px-3 rounded-lg border text-[11.5px] font-semibold cursor-pointer transition-colors ${
                    isSlowMotion
                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                      : 'bg-[#1B1E25] text-[#E5E7EB] border-white/15 hover:border-[#D4A359]/60'
                  }`}
                >
                  {isSlowMotion ? `Đang bật (${speed}x)` : 'Bật Slow-motion'}
                </button>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                {SLOW_MO_PRESETS.map((preset) => {
                  const active = Math.abs(speed - preset.speed) < 0.02;
                  return (
                    <button
                      key={preset.speed}
                      type="button"
                      onClick={() => applySpeedUpdate(preset.speed)}
                      className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-center cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                      }`}
                    >
                      <div className="text-xs font-mono-tabular font-bold">{preset.label}</div>
                      <div className="text-[10px] opacity-80">{preset.sub}</div>
                    </button>
                  );
                })}
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                  <span>Tùy chỉnh tốc độ co giãn</span>
                  <span className="font-mono-tabular font-semibold text-[#D4A359]">
                    {speed.toFixed(2)}x ({outputDurFromSelection.toFixed(2)}s)
                  </span>
                </div>
                <input
                  type="range"
                  min={0.25}
                  max={1.5}
                  step={0.05}
                  value={Math.min(1.5, speed)}
                  onChange={(e) => applySpeedUpdate(parseFloat(e.target.value))}
                  className="studio-slider w-full"
                />
              </div>

              {idealAutoSlowSpeed !== null && Math.abs(speed - idealAutoSlowSpeed) > 0.02 && (
                <button
                  type="button"
                  onClick={() => applySpeedUpdate(idealAutoSlowSpeed)}
                  className="w-full min-h-[40px] px-3 rounded-xl bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/50 text-xs font-semibold text-[#E8C587] cursor-pointer"
                >
                  Tự co Slow-motion {idealAutoSlowSpeed}x để khớp vừa đủ {effectiveDur.toFixed(1)}s
                </button>
              )}
            </div>
          )}

          {/* Duration Control */}
          <div className="p-3.5 rounded-2xl bg-[#111317] border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#D4A359]" />
                <span>Thời lượng phát trong video</span>
              </span>
              <span className="font-mono-tabular font-bold text-[#D4A359]">
                {effectiveDur.toFixed(1)}s
              </span>
            </div>

            {rhythmAllowsDuration ? (
              <>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={effectiveDur <= minDur}
                    onClick={() => onUpdateDuration(effectiveDur - 0.5)}
                    className="min-w-[56px] min-h-[40px] px-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-xs font-mono-tabular text-[#F5F5F7] flex items-center justify-center gap-0.5 cursor-pointer shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
                    <span>0.5s</span>
                  </button>

                  <input
                    type="range"
                    min={minDur}
                    max={maxDur}
                    step={0.5}
                    value={effectiveDur}
                    onChange={(e) => onUpdateDuration(parseFloat(e.target.value))}
                    className="studio-slider flex-1"
                  />

                  <button
                    type="button"
                    disabled={effectiveDur >= maxDur}
                    onClick={() => onUpdateDuration(effectiveDur + 0.5)}
                    className="min-w-[56px] min-h-[40px] px-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-xs font-mono-tabular text-[#F5F5F7] flex items-center justify-center gap-0.5 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>0.5s</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {Math.abs(effectiveDur - slot.duration) > 0.05 && (
                    <button
                      type="button"
                      onClick={() => onUpdateDuration(slot.duration)}
                      className="min-h-[34px] px-3 py-1 rounded-xl bg-[#1B1E25] border border-white/10 text-[11px] text-[#E5E7EB] cursor-pointer"
                    >
                      Về mặc định mẫu ({slot.duration}s)
                    </button>
                  )}
                  {assignedAsset?.type === 'video' &&
                    Math.abs(effectiveDur - matchedSlotDur) > 0.15 && (
                      <button
                        type="button"
                        onClick={() => onUpdateDuration(matchedSlotDur)}
                        className="min-h-[34px] px-3 py-1 rounded-xl bg-[#D4A359]/15 border border-[#D4A359]/40 text-[11px] font-semibold text-[#E8C587] cursor-pointer"
                      >
                        Khớp video gốc ({matchedSlotDur.toFixed(1)}s)
                      </button>
                    )}
                </div>
              </>
            ) : (
              <div className="text-[11px] text-[#9CA3AF]">
                Thời lượng đoạn này được khóa cố định theo nhịp độ mẫu.
              </div>
            )}
          </div>

          {/* Assigned Asset Extra Options */}
          {assignedAsset && (
            <div className="space-y-3">
              {/* Shorter Video Fallback Choice */}
              {isShorter && (
                <div className="p-3.5 rounded-2xl bg-[#111317] border border-white/10 space-y-2.5">
                  <div className="text-xs text-[#E5E7EB] flex items-start gap-2">
                    <RefreshCw className="w-4 h-4 shrink-0 mt-0.5 text-[#D4A359]" />
                    <span>
                      Nếu không dùng Slow-motion, bạn muốn xử lý phần thiếu thế nào?
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAssignment((prev) => ({ ...prev, shortBehavior: 'loop' }))
                      }
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        (assignment?.shortBehavior || 'loop') === 'loop'
                          ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                          : 'bg-[#14161B] text-[#E5E7EB] border-white/10'
                      }`}
                    >
                      Tự lặp lại cho đủ
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAssignment((prev) => ({
                          ...prev,
                          shortBehavior: 'keep_shorter',
                        }))
                      }
                      className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                        assignment?.shortBehavior === 'keep_shorter'
                          ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                          : 'bg-[#14161B] text-[#E5E7EB] border-white/10'
                      }`}
                    >
                      Dùng đúng {roundTime(sourceSpan / speed).toFixed(1)}s
                    </button>
                  </div>
                </div>
              )}

              {/* Framing & Crop */}
              <div className="p-3.5 rounded-2xl bg-[#111317] border border-white/10 space-y-3">
                <div className="text-xs font-semibold text-[#F5F5F7]">
                  Cách hiển thị khung hình
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => onUpdateAssignment((prev) => ({ ...prev, fit: 'cover' }))}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                      fitMode === 'cover'
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    Lấp đầy (Cover)
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateAssignment((prev) => ({ ...prev, fit: 'fit_width' }))}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                      fitMode === 'fit_width'
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    Fit bề ngang
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateAssignment((prev) => ({ ...prev, fit: 'contain' }))}
                    className={`min-h-[40px] px-2.5 py-2 rounded-xl border text-xs font-medium cursor-pointer ${
                      fitMode === 'contain'
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    Đủ toàn khung
                  </button>
                </div>

                {allowCrop && (
                  <label className="block space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF] flex items-center gap-1">
                        <Crop className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Zoom nhẹ / Cắt viền</span>
                      </span>
                      <span className="font-mono-tabular text-[#D4A359]">
                        {Math.round(cropInset * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={0.35}
                      step={0.01}
                      value={cropInset}
                      onChange={(e) => {
                        const inset = parseFloat(e.target.value);
                        onUpdateAssignment((prev) => ({
                          ...prev,
                          crop: { top: inset, right: inset, bottom: inset, left: inset },
                        }));
                      }}
                      className="studio-slider w-full"
                    />
                  </label>
                )}

                {assignedAsset.type === 'video' &&
                  (rules?.allowOriginalAudio || slot.allowOriginalAudio) && (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAssignment((prev) => ({
                          ...prev,
                          useOriginalAudio: !prev.useOriginalAudio,
                        }))
                      }
                      aria-pressed={Boolean(assignment?.useOriginalAudio)}
                      className={`w-full min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                        assignment?.useOriginalAudio
                          ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF] hover:text-[#E5E7EB]'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        {assignment?.useOriginalAudio ? (
                          <Volume2 className="w-4 h-4 text-[#D4A359]" />
                        ) : (
                          <VolumeX className="w-4 h-4" />
                        )}
                        <span>Âm thanh gốc của video</span>
                      </span>
                      <span className="font-mono-tabular">
                        {assignment?.useOriginalAudio ? 'Đang bật' : 'Đang tắt'}
                      </span>
                    </button>
                  )}
              </div>

              {/* Multi-footage option */}
              {rules?.allowMultiFootage && (
                <div className="p-3.5 rounded-2xl bg-[#111317] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F5F5F7]">
                      Ghép thêm video/ảnh vào cùng đoạn ({1 + extraAssets.length} mục)
                    </span>
                    <button
                      type="button"
                      onClick={onPickExtraMedia}
                      className="min-h-[38px] px-3 rounded-xl bg-[#1B1E25] border border-[#D4A359]/40 text-xs font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>Thêm clip</span>
                    </button>
                  </div>
                  {extraAssets.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {extraAssets.map((ex, idx) => (
                        <span
                          key={`${ex.id}_${idx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1B1E25] border border-white/10 text-xs text-[#E5E7EB]"
                        >
                          <span className="truncate max-w-[160px]">{ex.name}</span>
                          <button
                            type="button"
                            onClick={() => onRemoveExtraMedia(idx)}
                            className="text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Sticky Sheet Footer */}
        <div className="px-4 py-3 pb-safe border-t border-white/10 bg-[#111317] flex items-center gap-2 shrink-0">
          {assignedAsset && (
            <button
              type="button"
              onClick={onClearSlot}
              className="min-h-[46px] px-3.5 rounded-xl bg-[#1B1E25] hover:bg-red-500/20 border border-white/10 text-xs font-medium text-[#9CA3AF] hover:text-red-300 cursor-pointer whitespace-nowrap"
            >
              Xóa đoạn này
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              let syncThumb: string | undefined;
              const vid = videoRef.current;
              const targetTime = Math.max(0.01, trimStart);
              if (
                assignedAsset?.type === 'video' &&
                vid &&
                !previewPlaying &&
                !vid.seeking &&
                vid.readyState >= 2 &&
                Math.abs(vid.currentTime - targetTime) < 0.15
              ) {
                syncThumb = captureVideoElementThumbnail(vid);
              }
              if (onConfirm) {
                onConfirm(syncThumb);
              } else {
                onClose();
              }
            }}
            className="flex-1 min-h-[46px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-sm font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4 stroke-[2.5]" />
            <span>Xác nhận tinh chỉnh</span>
          </button>
        </div>
      </div>
    </div>
  );
};
