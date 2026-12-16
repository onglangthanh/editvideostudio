import React, { useState } from 'react';
import { Award, Check, Loader2, Shapes } from 'lucide-react';
import { BrandKitPanel } from '../../brand-kit/BrandKitPanel';
import {
  BrandKitConfig,
  BrandTitleTemplate,
  MediaAsset,
  ShapeGraphicConfig,
  TimelineClip,
} from '../../types/studio';
import {
  SHAPE_PRESETS,
  ShapePresetTemplate,
  createShapeMediaAsset,
} from '../../utils/shapeGenerator';

interface ShapesToolsDrawerProps {
  brandKit: BrandKitConfig;
  onUpdateBrandKit: (next: BrandKitConfig) => void;
  media: MediaAsset[];
  clips: TimelineClip[];
  playheadTime: number;
  onAddMediaAssets: (assets: MediaAsset[]) => void;
  onApplyTemplateClips: (newClips: TimelineClip[], extraMedia?: MediaAsset[]) => void;
  onAddTextPreset: (preset: BrandTitleTemplate) => void;
  onInsertShape: (
    asset: MediaAsset,
    config: ShapeGraphicConfig,
    options?: { label?: string; scale?: number }
  ) => void;
  onOpenProperties?: () => void;
}

function renderShapePreviewSvg(preset: ShapePresetTemplate, fill: string, stroke: string) {
  const effectiveFill = preset.kind === 'frame' ? 'transparent' : fill;
  if (preset.kind === 'circle') {
    return (
      <svg viewBox="0 0 64 40" className="w-12 h-8">
        <circle
          cx="32"
          cy="20"
          r="14"
          fill={effectiveFill}
          stroke={stroke}
          strokeWidth={preset.config.strokeWidth > 0 ? 2.5 : 0}
        />
      </svg>
    );
  }
  if (preset.kind === 'line') {
    return (
      <svg viewBox="0 0 64 40" className="w-12 h-8">
        <rect x="6" y="17" width="52" height="6" rx="3" fill={effectiveFill} />
      </svg>
    );
  }
  if (preset.kind === 'pill') {
    return (
      <svg viewBox="0 0 64 40" className="w-12 h-8">
        <rect
          x="8"
          y="10"
          width="48"
          height="20"
          rx="10"
          fill={effectiveFill}
          stroke={preset.config.strokeWidth > 0 ? stroke : 'none'}
          strokeWidth="2"
        />
      </svg>
    );
  }
  if (preset.kind === 'badge') {
    return (
      <svg viewBox="0 0 64 40" className="w-12 h-8">
        <polygon
          points="8,10 56,10 49,20 56,30 8,30"
          fill={effectiveFill}
          stroke={stroke}
          strokeWidth="2"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 40" className="w-12 h-8">
      <rect
        x="10"
        y="8"
        width="44"
        height="24"
        rx={preset.kind === 'frame' ? 5 : 4}
        fill={effectiveFill}
        stroke={stroke}
        strokeWidth="2.5"
      />
    </svg>
  );
}

export const ShapesToolsDrawer: React.FC<ShapesToolsDrawerProps> = ({
  brandKit,
  onUpdateBrandKit,
  media,
  clips,
  playheadTime,
  onAddMediaAssets,
  onApplyTemplateClips,
  onAddTextPreset,
  onInsertShape,
  onOpenProperties,
}) => {
  const [subTab, setSubTab] = useState<'shapes' | 'brand'>('shapes');
  const [customFill, setCustomFill] = useState('#D4A359');
  const [customStroke, setCustomStroke] = useState('#F5F5F7');
  const [useCustomColors, setUseCustomColors] = useState(false);
  const [creatingKind, setCreatingKind] = useState<string | null>(null);
  const [justAddedKind, setJustAddedKind] = useState<string | null>(null);

  const handleInsertPreset = async (preset: ShapePresetTemplate) => {
    setCreatingKind(preset.kind);
    try {
      const config: ShapeGraphicConfig = useCustomColors
        ? {
            ...preset.config,
            fillColor: preset.kind === 'frame' ? '#000000' : customFill,
            strokeColor: customStroke,
            strokeWidth:
              preset.kind === 'line'
                ? preset.config.strokeWidth
                : Math.max(3, preset.config.strokeWidth),
          }
        : { ...preset.config };

      const asset = await createShapeMediaAsset(preset.label, config);
      onInsertShape(asset, config, {
        label: preset.label,
        scale: preset.defaultScale,
      });
      setJustAddedKind(preset.kind);
      window.setTimeout(() => setJustAddedKind(null), 1200);
      onOpenProperties?.();
    } finally {
      setCreatingKind(null);
    }
  };

  return (
    <div className="h-full flex flex-col bg-[#14161B] text-[#F5F5F7]">
      {/* Sub-tabs: Hình khối | Brand Kit */}
      <div className="grid grid-cols-2 border-b border-white/[0.08] shrink-0">
        <button
          type="button"
          onClick={() => setSubTab('shapes')}
          className={`py-2 text-[11.5px] font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            subTab === 'shapes'
              ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
              : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
          }`}
        >
          <Shapes className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Hình khối</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('brand')}
          className={`py-2 text-[11.5px] font-semibold flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
            subTab === 'brand'
              ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
              : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
          }`}
        >
          <Award className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Brand Kit</span>
        </button>
      </div>

      {subTab === 'brand' ? (
        <div className="flex-1 min-h-0 overflow-hidden">
          <BrandKitPanel
            brandKit={brandKit}
            onUpdateBrandKit={onUpdateBrandKit}
            media={media}
            clips={clips}
            playheadTime={playheadTime}
            onAddMediaAssets={onAddMediaAssets}
            onApplyTemplateClips={onApplyTemplateClips}
            onAddTextPreset={onAddTextPreset}
          />
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          <div className="rounded-lg bg-[#191C23] border border-white/[0.07] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-[#E5E7EB]">
                Màu hình khối khi chèn
              </span>
              <label className="inline-flex items-center gap-1.5 text-[10.5px] text-[#9CA3AF] cursor-pointer">
                <input
                  type="checkbox"
                  checked={useCustomColors}
                  onChange={(e) => setUseCustomColors(e.target.checked)}
                  className="accent-[#D4A359]"
                />
                <span>Tùy chỉnh</span>
              </label>
            </div>
            {useCustomColors && (
              <div className="grid grid-cols-2 gap-2 pt-0.5">
                <label className="flex items-center gap-2 rounded-md bg-[#111317] border border-white/[0.08] px-2 py-1 cursor-pointer">
                  <input
                    type="color"
                    value={customFill}
                    onChange={(e) => setCustomFill(e.target.value)}
                    className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                  />
                  <span className="text-[10.5px] text-[#D1D5DB]">Màu nền</span>
                </label>
                <label className="flex items-center gap-2 rounded-md bg-[#111317] border border-white/[0.08] px-2 py-1 cursor-pointer">
                  <input
                    type="color"
                    value={customStroke}
                    onChange={(e) => setCustomStroke(e.target.value)}
                    className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                  />
                  <span className="text-[10.5px] text-[#D1D5DB]">Màu viền</span>
                </label>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            {SHAPE_PRESETS.map((preset) => {
              const fill = useCustomColors ? customFill : preset.config.fillColor;
              const stroke = useCustomColors ? customStroke : preset.config.strokeColor;
              const busy = creatingKind === preset.kind;
              const added = justAddedKind === preset.kind;
              return (
                <button
                  key={preset.kind}
                  type="button"
                  disabled={busy}
                  onClick={() => handleInsertPreset(preset)}
                  className="rounded-xl bg-[#191C23] hover:bg-[#222630] border border-white/[0.08] hover:border-[#D4A359]/60 p-2.5 flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                >
                  <div className="w-full h-10 rounded-lg bg-[#0E1014] flex items-center justify-center">
                    {busy ? (
                      <Loader2 className="w-4 h-4 text-[#D4A359] animate-spin" />
                    ) : added ? (
                      <Check className="w-4 h-4 text-[#34D399]" />
                    ) : (
                      renderShapePreviewSvg(preset, fill, stroke)
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-[#E5E7EB] text-center leading-tight">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          <p className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
            Nhấn để chèn hình khối vào vị trí Playhead. Sau khi chèn, bạn có thể đổi màu nền, độ dày viền, bo góc, độ mờ và chế độ hòa trộn ở bảng Thuộc tính bên phải.
          </p>
        </div>
      )}
    </div>
  );
};
