import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Loader2,
  Palette,
  RotateCcw,
  Upload,
} from 'lucide-react';
import { parseCubeLutFile } from '../../color-engine/cubeLutParser';
import {
  getBuiltInLutAssets,
  isIdentityLutId,
  renderLutThumbnailDataUrl,
  resolveColorGradingItems,
} from '../../color-engine/lutPresets';
import { saveCubeLutToDb } from '../../project-manager/indexedDbStorage';
import { CubeLutAsset } from '../../types/template';

interface SimpleColorLookSectionProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  selectedLutId: string;
  lutIntensity: number;
  defaultLutId: string;
  customLuts: CubeLutAsset[];
  configuredLutIds?: string[];
  previewSampleThumbUrl?: string;
  onSelectLut: (lutId: string) => void;
  onChangeLutIntensity: (intensity: number) => void;
  onResetToDefault: () => void;
  onAddedCustomLut: (lut: CubeLutAsset) => void;
}

export const SimpleColorLookSection: React.FC<SimpleColorLookSectionProps> = ({
  isOpen,
  onToggleOpen,
  selectedLutId,
  lutIntensity,
  defaultLutId,
  customLuts,
  configuredLutIds,
  previewSampleThumbUrl,
  onSelectLut,
  onChangeLutIntensity,
  onResetToDefault,
  onAddedCustomLut,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sampleImage, setSampleImage] = useState<HTMLImageElement | null>(null);

  const effectiveThumbUrl = useMemo(() => {
    if (!previewSampleThumbUrl) return undefined;
    if (previewSampleThumbUrl.startsWith('data:image/svg')) return undefined;
    return previewSampleThumbUrl;
  }, [previewSampleThumbUrl]);

  useEffect(() => {
    if (!effectiveThumbUrl) {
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
    img.src = effectiveThumbUrl;
    return () => {
      active = false;
    };
  }, [effectiveThumbUrl]);

  const builtInLuts = useMemo(() => getBuiltInLutAssets(), []);

  // Exact 9 Color Grading presets regulated by Admin Center (or 9 defaults)
  const gridItems = useMemo(
    () => resolveColorGradingItems(configuredLutIds, customLuts),
    [configuredLutIds, customLuts]
  );

  // Additional user-uploaded .cube LUTs not already shown in the 9-item grid
  const extraUserUploadedLuts = useMemo(() => {
    const builtInIds = new Set(builtInLuts.map((b) => b.id));
    const gridIds = new Set(gridItems.map((g) => g.lut.id));
    return customLuts.filter((l) => !builtInIds.has(l.id) && !gridIds.has(l.id));
  }, [builtInLuts, customLuts, gridItems]);

  const activeLabel = useMemo(() => {
    const inGrid = gridItems.find((item) => item.lut.id === selectedLutId);
    if (inGrid) return inGrid.label;
    const foundCustom = customLuts.find((l) => l.id === selectedLutId);
    if (foundCustom) return foundCustom.title || foundCustom.name;
    return isIdentityLutId(selectedLutId) ? 'Original' : 'Mặc định mẫu';
  }, [customLuts, gridItems, selectedLutId]);

  const activeSummaryText = isIdentityLutId(selectedLutId)
    ? activeLabel
    : `${activeLabel} · ${Math.round(lutIntensity * 100)}%`;

  const handleUploadCube = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setUploading(true);
    try {
      const parsed = await parseCubeLutFile(file);
      await saveCubeLutToDb(parsed);
      onAddedCustomLut(parsed);
      onSelectLut(parsed.id);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'Không thể đọc tệp .cube LUT vừa chọn.'
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="rounded-2xl bg-[#1B3142] border border-[#3A506B]/80 overflow-hidden transition-colors shadow-sm">
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={isOpen}
        className="w-full px-5 py-4 flex flex-col gap-3 text-left hover:bg-[#223C50] transition-colors cursor-pointer"
      >
        <div className="flex items-center justify-between gap-3 w-full">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-lg bg-[#0B132B]/80 border border-[#5BC0BE]/35 text-[#5BC0BE] flex items-center justify-center shrink-0">
              <Palette className="w-[17px] h-[17px]" />
            </span>
            <div className="min-w-0">
              <span className="block text-[15px] font-display font-bold text-[#F1F5F9] truncate">
                Color Grading
              </span>
              <span className="block text-[12.5px] text-[#A3C1D1] truncate">
                {activeSummaryText}
              </span>
            </div>
          </div>

          <span
            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px] font-semibold border transition-colors shrink-0 ${
              isOpen
                ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                : 'bg-[#0B132B]/70 text-[#5BC0BE] border-[#3A506B]'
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

        {!isOpen && (
          <div className="grid grid-cols-3 gap-2 w-full">
            {gridItems.slice(0, 3).map((item) => {
              const isSelected = selectedLutId === item.lut.id;
              const thumbUrl = renderLutThumbnailDataUrl(
                item.lut,
                effectiveThumbUrl,
                sampleImage,
                isSelected ? lutIntensity : 1
              );
              return (
                <div key={item.lut.id} className="flex flex-col items-center gap-1 min-w-0">
                  <div
                    className={`w-full h-11 rounded-lg overflow-hidden border transition-all ${
                      isSelected
                        ? 'border-[#5BC0BE] ring-2 ring-[#5BC0BE]/35'
                        : 'border-[#3A506B]/75'
                    }`}
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={item.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className="w-full h-full"
                        style={{
                          background: item.swatchColors
                            ? `linear-gradient(135deg, ${item.swatchColors[0]}, ${item.swatchColors[1]}, ${item.swatchColors[2]})`
                            : '#0B132B',
                        }}
                      />
                    )}
                  </div>
                  <span
                    className={`text-[12px] truncate max-w-full ${
                      isSelected ? 'font-semibold text-[#5BC0BE]' : 'text-[#A3C1D1]'
                    }`}
                  >
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </button>

      {isOpen && (
        <div className="px-5 pb-5 pt-3 border-t border-[#3A506B]/60 bg-[#142533] space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".cube"
            className="hidden"
            onChange={handleUploadCube}
          />

          {/* 3x3 Visual Color Grading Grid using video thumbnail */}
          <div className="grid grid-cols-3 gap-2.5">
            {gridItems.map((item) => {
              const isSelected = selectedLutId === item.lut.id;
              const thumbUrl = renderLutThumbnailDataUrl(
                item.lut,
                effectiveThumbUrl,
                sampleImage,
                isSelected ? lutIntensity : 1
              );
              return (
                <button
                  key={item.lut.id}
                  type="button"
                  onClick={() => onSelectLut(item.lut.id)}
                  title={item.description}
                  className="flex flex-col items-center gap-1.5 text-center cursor-pointer group"
                >
                  <div
                    className={`relative w-full aspect-[16/10] rounded-xl overflow-hidden border transition-all bg-[#0B132B] ${
                      isSelected
                        ? 'border-[#5BC0BE] ring-2 ring-[#5BC0BE]/40'
                        : 'border-[#3A506B]/80 group-hover:border-[#5BC0BE]/60'
                    }`}
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={item.label}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div
                        className="w-full h-full"
                        style={{
                          background: item.swatchColors
                            ? `linear-gradient(135deg, ${item.swatchColors[0]}, ${item.swatchColors[1]}, ${item.swatchColors[2]})`
                            : '#0B132B',
                        }}
                      />
                    )}
                    {isSelected && (
                      <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-[#5BC0BE] text-[#0B132B] flex items-center justify-center shadow-sm">
                        <Check className="w-3 h-3 stroke-[2.5]" />
                      </div>
                    )}
                  </div>
                  <span
                    className={`text-[12px] leading-tight truncate max-w-full ${
                      isSelected ? 'font-bold text-[#5BC0BE]' : 'font-medium text-[#CBD5E1]'
                    }`}
                  >
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Live Opacity Slider */}
          <div className="p-3.5 rounded-xl bg-[#1C2541] border border-[#3A506B]/75 space-y-2">
            <div className="flex items-center justify-between text-[12.5px]">
              <span className="font-semibold text-[#F1F5F9]">Opacity</span>
              <span className="font-mono-tabular font-bold text-[#5BC0BE]">
                {Math.round(lutIntensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={lutIntensity}
              onChange={(e) => onChangeLutIntensity(parseFloat(e.target.value))}
              aria-label="Opacity"
              className="w-full accent-[#5BC0BE] cursor-pointer"
            />
          </div>

          {extraUserUploadedLuts.length > 0 && (
            <div className="space-y-2">
              <div className="text-[12px] font-semibold text-[#A3C1D1]">
                Tệp .cube đã tải lên
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                {extraUserUploadedLuts.map((lut) => {
                  const isSelected = selectedLutId === lut.id;
                  const thumbUrl = renderLutThumbnailDataUrl(
                    lut,
                    effectiveThumbUrl,
                    sampleImage,
                    isSelected ? lutIntensity : 1
                  );
                  return (
                    <button
                      key={lut.id}
                      type="button"
                      onClick={() => onSelectLut(lut.id)}
                      className="flex flex-col items-center gap-1.5 text-center cursor-pointer group"
                    >
                      <div
                        className={`relative w-full aspect-[16/10] rounded-xl overflow-hidden border transition-all bg-[#0B132B] ${
                          isSelected
                            ? 'border-[#5BC0BE] ring-2 ring-[#5BC0BE]/40'
                            : 'border-[#3A506B]/80 group-hover:border-[#5BC0BE]/60'
                        }`}
                      >
                        <img
                          src={thumbUrl}
                          alt={lut.title}
                          className="w-full h-full object-cover"
                        />
                        {isSelected && (
                          <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-md bg-[#5BC0BE] text-[#0B132B] flex items-center justify-center shadow-sm">
                            <Check className="w-3 h-3 stroke-[2.5]" />
                          </div>
                        )}
                      </div>
                      <span
                        className={`text-[12px] leading-tight truncate max-w-full ${
                          isSelected ? 'font-bold text-[#5BC0BE]' : 'font-medium text-[#CBD5E1]'
                        }`}
                      >
                        {lut.title || lut.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {uploadError && (
            <div className="text-xs text-red-200 bg-red-950/50 border border-red-400/40 rounded-xl px-3 py-2">
              {uploadError}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="min-h-[42px] px-4 rounded-xl bg-[#1C2541] hover:bg-[#27365B] border border-[#3A506B] text-[13px] font-semibold text-[#F1F5F9] flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {uploading ? (
                <Loader2 className="w-4 h-4 animate-spin text-[#5BC0BE]" />
              ) : (
                <Upload className="w-4 h-4 text-[#5BC0BE]" />
              )}
              <span>Tải tệp .cube LUT</span>
            </button>

            <button
              type="button"
              onClick={onResetToDefault}
              disabled={selectedLutId === defaultLutId && Math.abs(lutIntensity - 1) < 0.01}
              className="min-h-[42px] px-3.5 rounded-xl text-[13px] font-medium text-[#A3C1D1] hover:text-white hover:bg-[#1C2541] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Khôi phục mặc định mẫu</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
