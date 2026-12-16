import React from 'react';
import { Palette, RotateCcw } from 'lucide-react';
import { ColorAdjustments, DuotoneConfig } from '../../types/studio';
import { DEFAULT_COLOR_ADJUSTMENTS } from '../../types/template';
import { DUOTONE_PRESETS, createDefaultDuotone } from '../../utils/shapeGenerator';

interface ColorAndDuotoneEditorProps {
  title?: string;
  colorAdjustments?: ColorAdjustments;
  disabled?: boolean;
  onChange: (next: ColorAdjustments, recordHistory: boolean) => void;
  onReset?: () => void;
}

const COLOR_SLIDERS: Array<{
  key: keyof Pick<
    ColorAdjustments,
    'exposure' | 'contrast' | 'saturation' | 'temperature' | 'highlights' | 'shadows'
  >;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
  { key: 'exposure', label: 'Độ sáng (Exposure)', min: -1.5, max: 1.5, step: 0.05 },
  { key: 'contrast', label: 'Tương phản', min: -0.8, max: 0.8, step: 0.05 },
  { key: 'saturation', label: 'Độ bão hòa màu', min: -1, max: 1, step: 0.05 },
  { key: 'temperature', label: 'Nhiệt màu (Warm/Cool)', min: -1, max: 1, step: 0.05 },
  { key: 'highlights', label: 'Vùng sáng (Highlights)', min: -1, max: 1, step: 0.05 },
  { key: 'shadows', label: 'Vùng tối (Shadows)', min: -1, max: 1, step: 0.05 },
];

export const ColorAndDuotoneEditor: React.FC<ColorAndDuotoneEditorProps> = ({
  title = 'Màu sắc & Duotone',
  colorAdjustments,
  disabled = false,
  onChange,
  onReset,
}) => {
  const adj: ColorAdjustments = {
    ...DEFAULT_COLOR_ADJUSTMENTS,
    ...(colorAdjustments ?? {}),
  };
  const duotone: DuotoneConfig = adj.duotone ?? {
    enabled: false,
    shadowColor: '#17110C',
    highlightColor: '#E5B267',
    intensity: 0.78,
    presetId: 'amber_wood',
  };

  const updateDuotone = (patch: Partial<DuotoneConfig>, recordHistory: boolean) => {
    onChange(
      {
        ...adj,
        duotone: {
          ...duotone,
          ...patch,
        },
      },
      recordHistory
    );
  };

  return (
    <div className="p-3 rounded-xl bg-[#111317] border border-white/10 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[#D4A359] flex items-center gap-1.5">
          <Palette className="w-3.5 h-3.5" />
          <span>{title}</span>
        </span>
        {onReset && (
          <button
            type="button"
            disabled={disabled}
            onClick={onReset}
            title="Đặt lại toàn bộ chỉnh màu"
            className="text-[10.5px] text-[#9CA3AF] hover:text-[#E8C587] flex items-center gap-1 cursor-pointer disabled:opacity-40"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Đặt lại</span>
          </button>
        )}
      </div>

      {/* Duotone 2-Tone Block */}
      <div className="p-2.5 rounded-lg bg-[#161920] border border-white/[0.07] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold text-[#F5F5F7]">
            Duotone (2 tông màu)
          </span>
          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              disabled={disabled}
              checked={Boolean(duotone.enabled)}
              onChange={(e) => updateDuotone({ enabled: e.target.checked }, true)}
              className="accent-[#D4A359]"
            />
            <span>Bật</span>
          </label>
        </div>

        {/* Preset Swatches */}
        <div className="grid grid-cols-3 gap-1">
          {DUOTONE_PRESETS.map((preset) => {
            const active = duotone.enabled && duotone.presetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                disabled={disabled}
                onClick={() => updateDuotone(createDefaultDuotone(preset), true)}
                title={preset.label}
                className={`rounded-md border p-1 text-left transition-colors cursor-pointer disabled:opacity-40 ${
                  active
                    ? 'border-[#D4A359] bg-[#D4A359]/15'
                    : 'border-white/[0.08] bg-[#111317] hover:border-white/25'
                }`}
              >
                <div
                  className="h-3.5 w-full rounded-sm mb-1"
                  style={{
                    background: `linear-gradient(90deg, ${preset.shadowColor}, ${preset.highlightColor})`,
                  }}
                />
                <div className="text-[9.5px] text-[#D1D5DB] truncate leading-none">
                  {preset.label}
                </div>
              </button>
            );
          })}
        </div>

        {duotone.enabled && (
          <>
            <div
              className="h-2.5 w-full rounded-full border border-white/10"
              style={{
                background: `linear-gradient(90deg, ${duotone.shadowColor} 0%, ${duotone.highlightColor} 100%)`,
              }}
            />

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#111317] border border-white/[0.08] cursor-pointer">
                <input
                  type="color"
                  disabled={disabled}
                  value={duotone.shadowColor}
                  onChange={(e) =>
                    updateDuotone(
                      { shadowColor: e.target.value, presetId: undefined },
                      true
                    )
                  }
                  className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                />
                <span className="text-[10.5px] text-[#D1D5DB] truncate">Màu tối</span>
              </label>

              <label className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#111317] border border-white/[0.08] cursor-pointer">
                <input
                  type="color"
                  disabled={disabled}
                  value={duotone.highlightColor}
                  onChange={(e) =>
                    updateDuotone(
                      { highlightColor: e.target.value, presetId: undefined },
                      true
                    )
                  }
                  className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                />
                <span className="text-[10.5px] text-[#D1D5DB] truncate">Màu sáng</span>
              </label>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[10.5px] text-[#9CA3AF]">
                <span>Cường độ Duotone</span>
                <span className="font-mono-tabular text-[#E8C587]">
                  {Math.round(duotone.intensity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                disabled={disabled}
                value={duotone.intensity}
                onChange={(e) =>
                  updateDuotone({ intensity: parseFloat(e.target.value) }, false)
                }
                onPointerUp={(e) =>
                  updateDuotone(
                    { intensity: parseFloat((e.target as HTMLInputElement).value) },
                    true
                  )
                }
                className="studio-slider w-full"
              />
            </label>
          </>
        )}
      </div>

      {/* Color Grading Sliders */}
      <div className="grid grid-cols-2 gap-2">
        {COLOR_SLIDERS.map((s) => (
          <label key={s.key} className="block space-y-0.5">
            <div className="flex justify-between text-[10px] text-[#9CA3AF] font-mono-tabular">
              <span className="truncate pr-1">{s.label}</span>
              <span>{adj[s.key].toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={s.min}
              max={s.max}
              step={s.step}
              disabled={disabled}
              value={adj[s.key]}
              onChange={(e) =>
                onChange(
                  { ...adj, [s.key]: parseFloat(e.target.value) },
                  false
                )
              }
              onPointerUp={(e) =>
                onChange(
                  {
                    ...adj,
                    [s.key]: parseFloat((e.target as HTMLInputElement).value),
                  },
                  true
                )
              }
              className="studio-slider w-full"
            />
          </label>
        ))}
      </div>
    </div>
  );
};
