import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  ImagePlus,
  Layers,
  LocateFixed,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { LiveUniversalPreviewCanvas } from '../../unified-motion/editor/UnifiedTemplateBrowserModal';
import { getMergedAvailableFonts } from '../../utils/brandFontRegistry';
import { SlotImageFitMode } from '../../unified-motion/motionSlotTypes';
import {
  fileToBatchImageSlotUpload,
  getOverlayEditablePermissions,
  hasMissingRequiredImageSlots,
  isTemplateAspectRatioSupported,
  mapVideoAspectToMotionPreset,
  resetMotionTemplateInstance,
} from '../motionOverlayInstance';
import type {
  BatchInsertPlacement,
  BatchMotionAspectOverrideMode,
  BatchMotionDisplayMode,
  BatchOverlayLayerItem,
  BatchVideoItem,
} from '../types';

export interface BatchLibraryImageOption {
  id: string;
  label: string;
  src: string;
  kind: 'media' | 'brand';
}

interface BatchMotionOverlayCardProps {
  ov: BatchOverlayLayerItem;
  index: number;
  totalCount: number;
  video: BatchVideoItem;
  libraryImages: BatchLibraryImageOption[];
  isSelected: boolean;
  overlappingWithLabels: string[];
  onSelect: () => void;
  onUpdateOverlay: (patch: Partial<BatchOverlayLayerItem>) => void;
  onDuplicate: () => void;
  onMoveOrder: (dir: -1 | 1) => void;
  onRemove: () => void;
  onReplaceOverlay?: () => void;
  onSeekToTime?: (timeSec: number) => void;
}

export const BatchMotionOverlayCard: React.FC<BatchMotionOverlayCardProps> = ({
  ov,
  index,
  totalCount,
  video,
  libraryImages,
  isSelected,
  overlappingWithLabels,
  onSelect,
  onUpdateOverlay,
  onDuplicate,
  onMoveOrder,
  onRemove,
  onReplaceOverlay,
  onSeekToTime,
}) => {
  const inst = ov.templateInstance!;
  const tpl = inst.templateSnapshot;
  const perms = getOverlayEditablePermissions(ov);
  const allowedModes = tpl.displayModeConfig?.allowedModes ?? ['overlay', 'insert'];
  const currentMode: BatchMotionDisplayMode =
    ov.displayMode || tpl.displayModeConfig?.defaultMode || 'overlay';
  const isInsert = currentMode === 'insert';

  const ratioCheck = isTemplateAspectRatioSupported(tpl, video.aspectRatio);
  const missingSlots = hasMissingRequiredImageSlots(ov);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const [uploadingSlotId, setUploadingSlotId] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<boolean>(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeUploadSlotIdRef = useRef<string | null>(null);
  const availableFonts = getMergedAvailableFonts();

  useEffect(() => {
    if (isSelected) {
      setExpanded(true);
    }
  }, [isSelected]);

  const patchInstance = (
    updater: (prev: NonNullable<BatchOverlayLayerItem['templateInstance']>) => NonNullable<BatchOverlayLayerItem['templateInstance']>
  ) => {
    onUpdateOverlay({
      templateInstance: updater({
        ...inst,
        updatedAt: Date.now(),
      }),
    });
  };

  const handleFileChosen = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const slotId = activeUploadSlotIdRef.current;
    if (!file || !slotId) return;
    const slot = tpl.imageSlots.find((s) => s.id === slotId);
    if (!slot) return;

    setUploadErr(null);
    setUploadingSlotId(slotId);
    try {
      const val = await fileToBatchImageSlotUpload(file, slot);
      patchInstance((prev) => ({
        ...prev,
        imageSlotValues: {
          ...prev.imageSlotValues,
          [slot.id]: val,
        },
      }));
    } catch (err) {
      setUploadErr(err instanceof Error ? err.message : 'Không thể tải ảnh lên.');
    } finally {
      setUploadingSlotId(null);
    }
  };

  return (
    <div
      onClick={onSelect}
      className={`rounded-lg border transition-colors ${
        missingSlots.length > 0 && ov.enabled
          ? 'border-rose-500/60 bg-rose-950/15'
          : isSelected
            ? 'border-[#D4A359] bg-[#131620]'
            : 'border-white/[0.1] bg-[#0B0C10]'
      } p-2.5 space-y-2.5`}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChosen}
      />

      {/* Card Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <input
            type="checkbox"
            checked={ov.enabled}
            onChange={(e) => onUpdateOverlay({ enabled: e.target.checked })}
            onClick={(e) => e.stopPropagation()}
            className="accent-[#D4A359] shrink-0"
          />
          <div className="relative w-10 h-6 rounded overflow-hidden bg-[#07080B] border border-white/10 shrink-0">
            <LiveUniversalPreviewCanvas
              template={tpl}
              aspectRatio={mapVideoAspectToMotionPreset(video.aspectRatio)}
            />
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((v) => !v);
            }}
            className="font-semibold text-zinc-100 truncate text-left hover:text-[#F5DFB0] cursor-pointer max-w-[140px]"
            title={ov.label}
          >
            {ov.label}
          </button>
          <span
            className={`px-1.5 py-0.5 rounded text-[9.5px] font-semibold shrink-0 ${
              inst.assetType === 'motion_graphic'
                ? 'bg-sky-500/15 text-sky-300 border border-sky-400/25'
                : 'bg-[#D4A359]/15 text-[#F5DFB0] border border-[#D4A359]/30'
            }`}
          >
            {inst.assetType === 'motion_graphic' ? 'Motion Graphic' : 'Title Animation'}
          </span>
          <span
            className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono shrink-0 ${
              isInsert
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                : 'bg-purple-500/15 text-purple-300 border border-purple-400/30'
            }`}
          >
            {isInsert ? 'INSERT' : 'OVERLAY'}
          </span>
          <span className="text-[9.5px] font-mono text-zinc-500 shrink-0">
            v{inst.templateVersion}
          </span>
        </div>

        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {onSeekToTime && (
            <button
              type="button"
              onClick={() => onSeekToTime(Math.max(0, ov.startTime + 0.1))}
              title="Nhảy Playhead tới vị trí này"
              className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 cursor-pointer"
            >
              <LocateFixed className="w-3 h-3" />
            </button>
          )}
          {perms.allowLayerReorder && totalCount > 1 && (
            <>
              <button
                type="button"
                disabled={index <= 0}
                onClick={() => onMoveOrder(-1)}
                title="Đưa lên lớp trên"
                className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-30 text-zinc-300 cursor-pointer"
              >
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                disabled={index >= totalCount - 1}
                onClick={() => onMoveOrder(1)}
                title="Đưa xuống lớp dưới"
                className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-30 text-zinc-300 cursor-pointer"
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            </>
          )}
          {onReplaceOverlay && (
            <button
              type="button"
              onClick={onReplaceOverlay}
              title="Thay thế overlay khác"
              className="h-6 px-2 rounded bg-[#D4A359]/18 hover:bg-[#D4A359]/30 border border-[#D4A359]/40 text-[#F5DFB0] text-[10px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Thay thế</span>
            </button>
          )}
          <button
            type="button"
            onClick={onDuplicate}
            title="Nhân bản thành lớp độc lập khác trên video này"
            className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-[10px] inline-flex items-center gap-0.5 cursor-pointer"
          >
            <Copy className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onRemove}
            title="Gỡ khỏi video này (không ảnh hưởng template gốc)"
            className="h-6 px-2 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 text-[10px] inline-flex items-center gap-1 cursor-pointer"
          >
            <Trash2 className="w-3 h-3" />
            <span>Gỡ</span>
          </button>
        </div>
      </div>

      {/* Warnings Bar */}
      {(missingSlots.length > 0 || !ratioCheck.supported || overlappingWithLabels.length > 0 || uploadErr) && (
        <div className="space-y-1 text-[10.5px]">
          {missingSlots.length > 0 && ov.enabled && (
            <div className="px-2 py-1 rounded bg-rose-500/15 border border-rose-500/35 text-rose-200 flex items-center gap-1.5">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-300" />
              <span>
                Thiếu {missingSlots.length} ảnh bắt buộc: <strong>{missingSlots.join(', ')}</strong>
              </span>
            </div>
          )}
          {!ratioCheck.supported && (
            <div className="px-2 py-1 rounded bg-amber-500/15 border border-amber-400/30 text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                Mẫu thiết kế cho {tpl.aspectRatios.join(', ')}, đang chạy trên {video.aspectRatio}
              </span>
              {perms.allowAspectRatioOverride && (
                <select
                  value={ov.aspectOverrideMode || 'auto'}
                  onChange={(e) =>
                    onUpdateOverlay({
                      aspectOverrideMode: e.target.value as BatchMotionAspectOverrideMode,
                    })
                  }
                  onClick={(e) => e.stopPropagation()}
                  className="h-5 px-1 rounded bg-[#0B0C10] border border-amber-400/40 text-amber-100 text-[10px]"
                >
                  <option value="auto">Tự động căn giữa</option>
                  <option value="crop">Crop vừa khung</option>
                  <option value="fit">Fit giữ nguyên tỷ lệ</option>
                </select>
              )}
            </div>
          )}
          {overlappingWithLabels.length > 0 && !isInsert && (
            <div className="px-2 py-1 rounded bg-purple-500/10 border border-purple-400/25 text-purple-200 flex items-center gap-1.5">
              <Layers className="w-3 h-3 shrink-0" />
              <span>
                Hiển thị đồng thời cùng: {overlappingWithLabels.join(', ')} (ưu tiên Layer #{index + 1})
              </span>
            </div>
          )}
          {uploadErr && (
            <div className="px-2 py-1 rounded bg-rose-500/15 border border-rose-500/40 text-rose-200">
              {uploadErr}
            </div>
          )}
        </div>
      )}

      {expanded && (
        <div className="space-y-2.5 pt-1 border-t border-white/[0.06]" onClick={(e) => e.stopPropagation()}>
          {/* Display Mode Switcher + Insert Placement */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10.5px]">
            <div className="space-y-1">
              <span className="text-zinc-400 block">Chế độ hiển thị</span>
              <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#141720] border border-white/[0.08]">
                {(['overlay', 'insert'] as const).map((m) => {
                  const allowed = allowedModes.includes(m) || currentMode === m;
                  const active = currentMode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={!allowed}
                      title={!allowed ? 'Admin không cho phép chế độ này cho template' : undefined}
                      onClick={() =>
                        onUpdateOverlay({
                          displayMode: m,
                          endHandling: m === 'insert' ? 'duration' : 'stop_before_outro',
                        })
                      }
                      className={`h-6 rounded font-medium cursor-pointer transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                        active
                          ? 'bg-[#D4A359] text-black font-semibold'
                          : 'text-zinc-300 hover:bg-white/[0.06]'
                      }`}
                    >
                      {m === 'overlay' ? 'Overlay (Phủ)' : 'Insert (Chèn cảnh)'}
                    </button>
                  );
                })}
              </div>
            </div>

            {isInsert ? (
              <div className="space-y-1">
                <span className="text-emerald-300 block">Vị trí chèn trên Main Video</span>
                <div className="flex gap-1">
                  <select
                    value={ov.insertPlacement || 'after_intro'}
                    onChange={(e) =>
                      onUpdateOverlay({
                        insertPlacement: e.target.value as BatchInsertPlacement,
                      })
                    }
                    className="flex-1 h-7 px-1.5 rounded bg-[#141720] border border-emerald-400/35 text-zinc-100"
                  >
                    <option value="before_intro">Đầu video (Trước Intro)</option>
                    <option value="after_intro">Ngay sau Intro</option>
                    <option value="after_scene_index">Sau Cảnh #...</option>
                    <option value="before_outro">Trước Outro (Cuối thân)</option>
                  </select>
                  {ov.insertPlacement === 'after_scene_index' && (
                    <input
                      type="number"
                      min={1}
                      max={Math.max(1, video.scenes.length)}
                      value={ov.insertSceneIndex ?? 1}
                      onChange={(e) =>
                        onUpdateOverlay({
                          insertSceneIndex: Math.max(1, Number(e.target.value) || 1),
                        })
                      }
                      className="w-12 h-7 px-1 rounded bg-[#141720] border border-emerald-400/35 font-mono text-center text-white"
                    />
                  )}
                </div>
              </div>
            ) : (
              <div className="space-y-1">
                <span className="text-zinc-400 block">Kết thúc Overlay</span>
                <select
                  value={ov.endHandling}
                  onChange={(e) =>
                    onUpdateOverlay({
                      endHandling: e.target.value as BatchOverlayLayerItem['endHandling'],
                    })
                  }
                  className="w-full h-7 px-1.5 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                >
                  <option value="stop_before_outro">Dừng trước Outro</option>
                  <option value="keep_to_end">Kéo đến hết video</option>
                  <option value="duration">Giữ đúng thời lượng</option>
                </select>
              </div>
            )}
          </div>

          {/* Text Slots */}
          {tpl.textSlots.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
              <div className="text-[10.5px] font-semibold text-[#E4B872]">
                Nội dung chữ ({tpl.textSlots.length} vùng)
              </div>
              {tpl.textSlots.map((slot) => {
                const val = inst.textSlotValues[slot.id] ?? {
                  text: slot.defaultText,
                  fontFamily: slot.fontFamily,
                  fontSize: slot.fontSize,
                  color: slot.color,
                };
                const canText = slot.editable && perms.allowTextEdit;
                const canFont = slot.allowFontEdit && perms.allowFontChange;
                const canColor = slot.allowColorEdit && perms.allowColorChange;
                const canSize = slot.allowSizeEdit && perms.allowTextSizeChange;

                return (
                  <div
                    key={slot.id}
                    className="p-2 rounded bg-[#10131C] border border-white/[0.07] space-y-1.5 text-[10.5px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-300 font-medium">{slot.label}</span>
                      <span className="text-[9.5px] font-mono text-zinc-500">
                        {val.text.length}/{slot.maxLength}
                      </span>
                    </div>
                    <input
                      type="text"
                      disabled={!canText}
                      maxLength={slot.maxLength > 0 ? slot.maxLength : undefined}
                      value={val.text}
                      placeholder={slot.defaultText}
                      onChange={(e) => {
                        const txt = e.target.value;
                        patchInstance((prev) => ({
                          ...prev,
                          textSlotValues: {
                            ...prev.textSlotValues,
                            [slot.id]: { ...val, text: txt },
                          },
                        }));
                      }}
                      className="w-full h-7 px-2 rounded bg-[#0B0C10] border border-white/[0.1] text-white disabled:opacity-45"
                    />
                    {(canFont || canColor || canSize) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {canFont && (
                          <select
                            value={val.fontFamily || slot.fontFamily}
                            onChange={(e) =>
                              patchInstance((prev) => ({
                                ...prev,
                                textSlotValues: {
                                  ...prev.textSlotValues,
                                  [slot.id]: { ...val, fontFamily: e.target.value },
                                },
                              }))
                            }
                            className="flex-1 min-w-[110px] h-6 px-1.5 rounded bg-[#0B0C10] border border-white/[0.1] text-[10px] text-zinc-200"
                          >
                            {availableFonts.map((f) => (
                              <option key={f} value={f}>
                                {f}
                              </option>
                            ))}
                          </select>
                        )}
                        {canSize && (
                          <input
                            type="number"
                            min={12}
                            max={200}
                            value={val.fontSize ?? slot.fontSize}
                            title="Cỡ chữ (px @ 1080p)"
                            onChange={(e) =>
                              patchInstance((prev) => ({
                                ...prev,
                                textSlotValues: {
                                  ...prev.textSlotValues,
                                  [slot.id]: {
                                    ...val,
                                    fontSize: Math.max(12, Math.min(200, Number(e.target.value) || slot.fontSize)),
                                  },
                                },
                              }))
                            }
                            className="w-14 h-6 px-1 rounded bg-[#0B0C10] border border-white/[0.1] font-mono text-[10px] text-white text-right"
                          />
                        )}
                        {canColor && (
                          <input
                            type="color"
                            value={
                              (val.color || slot.color).startsWith('#') && (val.color || slot.color).length === 7
                                ? val.color || slot.color
                                : '#FFFFFF'
                            }
                            title="Màu chữ"
                            onChange={(e) =>
                              patchInstance((prev) => ({
                                ...prev,
                                textSlotValues: {
                                  ...prev.textSlotValues,
                                  [slot.id]: { ...val, color: e.target.value },
                                },
                              }))
                            }
                            className="w-7 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Image Slots (EXACT 1:1 count matching template.imageSlots) */}
          {tpl.imageSlots.length > 0 && (
            <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
              <div className="text-[10.5px] font-semibold text-[#E4B872] flex items-center justify-between">
                <span>Vùng ảnh ({tpl.imageSlots.length} slot thiết kế)</span>
                <span className="text-[9.5px] text-zinc-400 font-normal">
                  Tải đúng {tpl.imageSlots.length} ảnh để không bị trống
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {tpl.imageSlots.map((slot) => {
                  const val = inst.imageSlotValues[slot.id] ?? {
                    sourceKind: 'default',
                    dataUrl: slot.defaultSrc,
                    fitMode: slot.fitMode || 'cover',
                    crop: { zoom: 1, panX: 0, panY: 0 },
                  };
                  const previewSrc = val.dataUrl || slot.defaultSrc || '';
                  const missing = slot.required && !previewSrc;
                  const canReplace = slot.editable && perms.allowImageReplace;

                  return (
                    <div
                      key={slot.id}
                      className={`p-2 rounded border space-y-2 text-[10.5px] ${
                        missing
                          ? 'bg-rose-950/20 border-rose-500/45'
                          : 'bg-[#10131C] border-white/[0.07]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className="w-14 h-14 rounded bg-[#07080B] border border-white/10 overflow-hidden shrink-0 flex items-center justify-center">
                          {previewSrc ? (
                            <img
                              src={previewSrc}
                              alt={slot.label}
                              className={`w-full h-full ${
                                val.fitMode === 'contain' ? 'object-contain' : 'object-cover'
                              }`}
                            />
                          ) : (
                            <ImagePlus className="w-5 h-5 text-zinc-600" />
                          )}
                        </div>

                        <div className="flex-1 min-w-0 space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-semibold text-zinc-100 truncate">
                              {slot.label}
                              {slot.required && <span className="text-rose-400 ml-1">*</span>}
                            </span>
                            <span className="text-[9.5px] font-mono text-zinc-400 shrink-0">
                              {slot.aspectRatio}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-1">
                            {canReplace && slot.allowUpload && (
                              <button
                                type="button"
                                disabled={uploadingSlotId === slot.id}
                                onClick={() => {
                                  activeUploadSlotIdRef.current = slot.id;
                                  fileInputRef.current?.click();
                                }}
                                className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[10px] inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Upload className="w-3 h-3" />
                                <span>
                                  {uploadingSlotId === slot.id ? 'Đang tải...' : 'Upload ảnh'}
                                </span>
                              </button>
                            )}

                            {canReplace && slot.allowLibraryPick && libraryImages.length > 0 && (
                              <select
                                value=""
                                onChange={(e) => {
                                  const picked = libraryImages.find((li) => li.id === e.target.value);
                                  e.target.value = '';
                                  if (!picked) return;
                                  patchInstance((prev) => ({
                                    ...prev,
                                    imageSlotValues: {
                                      ...prev.imageSlotValues,
                                      [slot.id]: {
                                        sourceKind: 'library',
                                        mediaId: picked.kind === 'media' ? picked.id : undefined,
                                        brandAssetId: picked.kind === 'brand' ? picked.id : undefined,
                                        dataUrl: picked.src,
                                        fileName: picked.label,
                                        fitMode: val.fitMode || slot.fitMode || 'cover',
                                        crop: val.crop || { zoom: 1, panX: 0, panY: 0 },
                                      },
                                    },
                                  }));
                                }}
                                className="h-6 max-w-[145px] px-1.5 rounded bg-[#0B0C10] border border-white/15 text-[10px] text-zinc-200"
                              >
                                <option value="">Chọn từ Thư viện...</option>
                                {libraryImages.map((li) => (
                                  <option key={li.id} value={li.id}>
                                    {li.label}
                                  </option>
                                ))}
                              </select>
                            )}

                            <select
                              value={val.fitMode || slot.fitMode || 'cover'}
                              onChange={(e) =>
                                patchInstance((prev) => ({
                                  ...prev,
                                  imageSlotValues: {
                                    ...prev.imageSlotValues,
                                    [slot.id]: {
                                      ...val,
                                      fitMode: e.target.value as SlotImageFitMode,
                                    },
                                  },
                                }))
                              }
                              className="h-6 px-1.5 rounded bg-[#0B0C10] border border-white/12 text-[10px] text-zinc-200"
                            >
                              <option value="cover">Fill / Cover</option>
                              <option value="contain">Contain (Đủ ảnh)</option>
                              <option value="fit">Fit cân đối</option>
                            </select>

                            {val.sourceKind !== 'default' && (
                              <button
                                type="button"
                                onClick={() =>
                                  patchInstance((prev) => ({
                                    ...prev,
                                    imageSlotValues: {
                                      ...prev.imageSlotValues,
                                      [slot.id]: {
                                        sourceKind: 'default',
                                        dataUrl: slot.defaultSrc || undefined,
                                        fitMode: slot.fitMode || 'cover',
                                        crop: { zoom: 1, panX: 0, panY: 0 },
                                      },
                                    },
                                  }))
                                }
                                className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-[10px] cursor-pointer"
                              >
                                Xóa
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      {perms.allowImageCrop && previewSrc && (
                        <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/[0.05] text-[9.5px] text-zinc-400">
                          <label className="space-y-0.5">
                            <span>Zoom: {(val.crop?.zoom ?? 1).toFixed(2)}x</span>
                            <input
                              type="range"
                              min={0.8}
                              max={3}
                              step={0.05}
                              value={val.crop?.zoom ?? 1}
                              onChange={(e) =>
                                patchInstance((prev) => ({
                                  ...prev,
                                  imageSlotValues: {
                                    ...prev.imageSlotValues,
                                    [slot.id]: {
                                      ...val,
                                      crop: {
                                        ...(val.crop ?? { zoom: 1, panX: 0, panY: 0 }),
                                        zoom: Number(e.target.value),
                                      },
                                    },
                                  },
                                }))
                              }
                              className="w-full accent-[#D4A359] h-1"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>Dịch X: {Math.round(val.crop?.panX ?? 0)}%</span>
                            <input
                              type="range"
                              min={-50}
                              max={50}
                              step={1}
                              value={val.crop?.panX ?? 0}
                              onChange={(e) =>
                                patchInstance((prev) => ({
                                  ...prev,
                                  imageSlotValues: {
                                    ...prev.imageSlotValues,
                                    [slot.id]: {
                                      ...val,
                                      crop: {
                                        ...(val.crop ?? { zoom: 1, panX: 0, panY: 0 }),
                                        panX: Number(e.target.value),
                                      },
                                    },
                                  },
                                }))
                              }
                              className="w-full accent-[#D4A359] h-1"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span>Dịch Y: {Math.round(val.crop?.panY ?? 0)}%</span>
                            <input
                              type="range"
                              min={-50}
                              max={50}
                              step={1}
                              value={val.crop?.panY ?? 0}
                              onChange={(e) =>
                                patchInstance((prev) => ({
                                  ...prev,
                                  imageSlotValues: {
                                    ...prev.imageSlotValues,
                                    [slot.id]: {
                                      ...val,
                                      crop: {
                                        ...(val.crop ?? { zoom: 1, panX: 0, panY: 0 }),
                                        panY: Number(e.target.value),
                                      },
                                    },
                                  },
                                }))
                              }
                              className="w-full accent-[#D4A359] h-1"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Transform, Timing & Speed */}
          <div className="grid grid-cols-4 gap-1.5 text-[10.5px] pt-1 border-t border-white/[0.06]">
            {!isInsert && (
              <label className="space-y-0.5">
                <span className="text-zinc-400">Vào (s)</span>
                <input
                  type="number"
                  min={0}
                  step={0.1}
                  value={ov.startTime}
                  onChange={(e) =>
                    onUpdateOverlay({ startTime: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                />
              </label>
            )}
            <label className="space-y-0.5">
              <span className="text-zinc-400">Dài (s)</span>
              <input
                type="number"
                disabled={!perms.allowDurationChange}
                min={0.4}
                step={0.2}
                value={ov.durationSec}
                onChange={(e) =>
                  onUpdateOverlay({
                    durationSec: Math.max(0.4, Number(e.target.value) || 1),
                  })
                }
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-zinc-400">Tốc độ (x)</span>
              <input
                type="number"
                disabled={!perms.allowSpeedChange}
                min={0.4}
                max={2.5}
                step={0.1}
                value={inst.speedMultiplier ?? 1}
                onChange={(e) => {
                  const sp = Math.max(0.4, Math.min(2.5, Number(e.target.value) || 1));
                  onUpdateOverlay({
                    speedMultiplier: sp,
                    templateInstance: { ...inst, speedMultiplier: sp, updatedAt: Date.now() },
                  });
                }}
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-zinc-400">Độ mờ</span>
              <input
                type="number"
                disabled={!perms.allowOpacityChange}
                min={0.05}
                max={1}
                step={0.05}
                value={ov.opacity}
                onChange={(e) =>
                  onUpdateOverlay({
                    opacity: Math.max(0.05, Math.min(1, Number(e.target.value) || 1)),
                  })
                }
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
          </div>

          <div className="grid grid-cols-4 gap-1.5 text-[10.5px]">
            <label className="space-y-0.5">
              <span className="text-zinc-400">X (%)</span>
              <input
                type="number"
                disabled={!perms.allowPositionChange}
                min={-50}
                max={150}
                value={Math.round(ov.x)}
                onChange={(e) => onUpdateOverlay({ x: Number(e.target.value) || 50 })}
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-zinc-400">Y (%)</span>
              <input
                type="number"
                disabled={!perms.allowPositionChange}
                min={-50}
                max={150}
                value={Math.round(ov.y)}
                onChange={(e) => onUpdateOverlay({ y: Number(e.target.value) || 50 })}
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-zinc-400">Cỡ (%)</span>
              <input
                type="number"
                disabled={!perms.allowScaleChange}
                min={10}
                max={250}
                value={Math.round(ov.scale)}
                onChange={(e) =>
                  onUpdateOverlay({ scale: Math.max(10, Number(e.target.value) || 100) })
                }
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-zinc-400">Xoay (°)</span>
              <input
                type="number"
                disabled={!perms.allowPositionChange}
                min={-180}
                max={180}
                value={Math.round(ov.rotation)}
                onChange={(e) => onUpdateOverlay({ rotation: Number(e.target.value) || 0 })}
                className="w-full h-6 px-1.5 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white disabled:opacity-45"
              />
            </label>
          </div>

          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() =>
                onUpdateOverlay({
                  templateInstance: resetMotionTemplateInstance(inst),
                })
              }
              className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 text-[10px] inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Đặt lại mặc định mẫu</span>
            </button>
            <span className="text-[10px] text-zinc-500">
              Instance độc lập · {inst.instanceId.slice(-6)}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
