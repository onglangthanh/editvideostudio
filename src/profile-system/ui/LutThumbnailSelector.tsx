import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Upload } from 'lucide-react';
import { parseCubeLutFile } from '../../color-engine/cubeLutParser';
import {
  SIMPLE_LUT_PRESETS_META,
  isIdentityLutId,
  renderLutThumbnailDataUrl,
} from '../../color-engine/lutPresets';
import type { BatchLutOption } from '../../music-sync/batchRhythmEngine';
import { saveCubeLutToDb } from '../../project-manager/indexedDbStorage';
import type { MediaAsset } from '../../types/studio';
import type { CubeLutAsset } from '../../types/template';

export interface ColorLutGroupConfig {
  enabled: boolean;
  pickMode: 'single' | 'random_cycle';
  sourceScope: 'library' | 'drive_folder';
  choiceId: string;
  allowedLutChoiceIds: string[];
  applyScope: 'body_only' | 'all_video' | 'custom_window';
  intensity: number;
  customStartSec: number;
  customEndMode: 'to_end' | 'before_outro' | 'duration';
  customEndSec: number;
  adjustments: {
    exposure: number;
    contrast: number;
    saturation: number;
    temperature: number;
  };
  duotone?: import('../../types/studio').DuotoneConfig;
}

interface LutThumbnailSelectorProps {
  lutPool: BatchLutOption[];
  colorLut: ColorLutGroupConfig;
  sourceVideos?: MediaAsset[];
  disabled?: boolean;
  onSelectChoice: (choiceId: string) => void;
  onToggleAllowedChoice?: (choiceId: string) => void;
  onUploadedCustomLut?: (lut: CubeLutAsset) => void;
  onNotify?: (kind: 'ok' | 'err', text: string) => void;
}

export const LutThumbnailSelector: React.FC<LutThumbnailSelectorProps> = ({
  lutPool,
  colorLut,
  sourceVideos = [],
  disabled = false,
  onSelectChoice,
  onToggleAllowedChoice,
  onUploadedCustomLut,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [sampleImage, setSampleImage] = useState<HTMLImageElement | null>(null);
  const [uploading, setUploading] = useState(false);

  const rawThumbUrl = useMemo(() => {
    const withThumb = sourceVideos.find(
      (v) => v.thumbnailUrl && !v.thumbnailUrl.startsWith('data:image/svg')
    );
    return withThumb?.thumbnailUrl;
  }, [sourceVideos]);

  useEffect(() => {
    if (!rawThumbUrl) {
      setSampleImage(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setSampleImage(img);
    };
    img.onerror = () => {
      if (active) setSampleImage(null);
    };
    img.src = rawThumbUrl;
    return () => {
      active = false;
    };
  }, [rawThumbUrl]);

  const metaMap = useMemo(
    () => new Map(SIMPLE_LUT_PRESETS_META.map((m) => [m.id, m])),
    []
  );

  const isRandomMode = colorLut.pickMode === 'random_cycle';

  const handleUploadCube = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploading(true);
    try {
      const parsed = await parseCubeLutFile(file);
      await saveCubeLutToDb(parsed);
      onUploadedCustomLut?.(parsed);
      onSelectChoice(`lut:${parsed.id}`);
      onNotify?.('ok', `Đã nạp LUT "${parsed.title || parsed.name}".`);
    } catch (err) {
      onNotify?.(
        'err',
        err instanceof Error ? err.message : 'Không thể đọc tệp .cube LUT.'
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="space-y-2">
      <input
        ref={fileInputRef}
        type="file"
        accept=".cube"
        className="hidden"
        onChange={(e) => void handleUploadCube(e)}
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[11px] font-medium text-[#D1D5DB]">
          {isRandomMode
            ? `Chọn nhóm LUT được phép dùng (${colorLut.allowedLutChoiceIds.length} đã chọn)`
            : 'Bảng chọn màu LUT trực quan'}
        </div>
        <button
          type="button"
          disabled={disabled || uploading}
          onClick={() => fileInputRef.current?.click()}
          className="min-h-[28px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
        >
          {uploading ? (
            <Loader2 className="w-3 h-3 animate-spin text-[#D4A359]" />
          ) : (
            <Upload className="w-3 h-3 text-[#D4A359]" />
          )}
          <span>Nạp .cube LUT</span>
        </button>
      </div>

      <div className="grid grid-cols-3 sm:grid-cols-4 lg:grid-cols-5 gap-2">
        {lutPool.map((opt) => {
          const isPrimary = colorLut.choiceId === opt.choiceId;
          const isInPool = colorLut.allowedLutChoiceIds.includes(opt.choiceId);
          const isActive = isRandomMode ? isInPool || isPrimary : isPrimary;
          const meta = metaMap.get(opt.lut.id);

          const thumbUrl = renderLutThumbnailDataUrl(
            opt.lut,
            rawThumbUrl,
            sampleImage,
            isActive ? colorLut.intensity || 0.75 : 1,
            {
              width: 240,
              height: 150,
              adjustments: {
                exposure: colorLut.adjustments.exposure || 0,
                contrast: colorLut.adjustments.contrast || 0,
                saturation: colorLut.adjustments.saturation || 0,
                temperature: colorLut.adjustments.temperature || 0,
              },
            }
          );

          const displayLabel =
            meta?.shortLabel || opt.lut.title || opt.label.replace(/\s*\(.*?\)\s*$/, '');

          return (
            <button
              key={opt.choiceId}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (isRandomMode && onToggleAllowedChoice) {
                  onToggleAllowedChoice(opt.choiceId);
                } else {
                  onSelectChoice(opt.choiceId);
                }
              }}
              title={meta?.description || opt.label}
              className={`group flex flex-col gap-1 text-left rounded-xl p-1 border transition-colors cursor-pointer disabled:opacity-50 ${
                isActive
                  ? 'bg-[#D4A359]/15 border-[#D4A359]'
                  : 'bg-[#0B0C0E] border-white/10 hover:border-white/30'
              }`}
            >
              <div className="relative w-full aspect-[16/10] rounded-lg overflow-hidden bg-[#14161B]">
                {thumbUrl ? (
                  <img
                    src={thumbUrl}
                    alt={displayLabel}
                    className="w-full h-full object-cover"
                    loading="lazy"
                  />
                ) : (
                  <div
                    className="w-full h-full"
                    style={{
                      background: meta?.swatchColors
                        ? `linear-gradient(135deg, ${meta.swatchColors[0]}, ${meta.swatchColors[1]}, ${meta.swatchColors[2]})`
                        : '#1A1E26',
                    }}
                  />
                )}

                {isActive && (
                  <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#D4A359] text-[#0B0C0E] flex items-center justify-center shadow">
                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                  </span>
                )}

                {isPrimary && isRandomMode && (
                  <span className="absolute bottom-1 left-1 px-1 py-0.5 rounded bg-black/75 text-[9px] font-semibold text-[#F5DFB0]">
                    Chính
                  </span>
                )}

                {isIdentityLutId(opt.lut.id) && (
                  <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/70 text-[9px] text-[#D1D5DB]">
                    Gốc
                  </span>
                )}
              </div>

              <div className="px-0.5 flex items-center justify-between gap-1 min-w-0">
                <span
                  className={`text-[11px] truncate ${
                    isActive
                      ? 'font-bold text-[#F5DFB0]'
                      : 'font-medium text-[#D1D5DB]'
                  }`}
                >
                  {displayLabel}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
