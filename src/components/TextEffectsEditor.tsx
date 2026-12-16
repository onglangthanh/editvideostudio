import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Droplets,
  Layers,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BrandKitColor,
  TextShadowConfig,
  TextStrokeLayer,
} from '../types/studio';
import {
  DEFAULT_TEXT_SHADOW,
  TEXT_EFFECT_PRESETS,
  cloneTextShadow,
  cloneTextStrokes,
  createDefaultStrokeLayer,
} from '../utils/textEffectRenderer';

interface TextEffectsEditorProps {
  strokes?: TextStrokeLayer[];
  textShadow?: TextShadowConfig;
  brandColors?: BrandKitColor[];
  disabled?: boolean;
  compact?: boolean;
  allowMultiLayerStroke?: boolean;
  title?: string;
  onChange: (next: {
    strokes: TextStrokeLayer[];
    textShadow: TextShadowConfig;
  }) => void;
}

export const TextEffectsEditor: React.FC<TextEffectsEditorProps> = ({
  strokes = [],
  textShadow,
  brandColors,
  disabled = false,
  compact = false,
  allowMultiLayerStroke = false,
  title,
  onChange,
}) => {
  const resolvedTitle =
    title ??
    (allowMultiLayerStroke
      ? 'Viền chữ (Stroke) & Đổ bóng'
      : 'Đổ bóng chữ (Drop Shadow)');
  const resolvedShadow: TextShadowConfig = textShadow ?? DEFAULT_TEXT_SHADOW;

  const emit = (
    nextStrokes: TextStrokeLayer[],
    nextShadow: TextShadowConfig
  ) => {
    onChange({
      strokes: nextStrokes.map((s) => ({ ...s })),
      textShadow: { ...nextShadow },
    });
  };

  const handleAddStroke = () => {
    if (!allowMultiLayerStroke || disabled || strokes.length >= 4) return;
    const nextLayer = createDefaultStrokeLayer(strokes.length);
    emit([...strokes, nextLayer], resolvedShadow);
  };

  const handleUpdateStroke = (
    id: string,
    patch: Partial<TextStrokeLayer>
  ) => {
    if (!allowMultiLayerStroke || disabled) return;
    emit(
      strokes.map((s) => (s.id === id ? { ...s, ...patch } : s)),
      resolvedShadow
    );
  };

  const handleRemoveStroke = (id: string) => {
    if (!allowMultiLayerStroke || disabled) return;
    emit(
      strokes.filter((s) => s.id !== id),
      resolvedShadow
    );
  };

  const handleMoveStroke = (index: number, dir: -1 | 1) => {
    if (!allowMultiLayerStroke || disabled) return;
    const targetIdx = index + dir;
    if (targetIdx < 0 || targetIdx >= strokes.length) return;
    const copy = strokes.map((s) => ({ ...s }));
    const tmp = copy[index];
    copy[index] = copy[targetIdx];
    copy[targetIdx] = tmp;
    emit(copy, resolvedShadow);
  };

  const handleUpdateShadow = (patch: Partial<TextShadowConfig>) => {
    if (disabled) return;
    emit(strokes, { ...resolvedShadow, ...patch });
  };

  const applyPreset = (presetId: string) => {
    if (!allowMultiLayerStroke || disabled) return;
    const found = TEXT_EFFECT_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    const clonedStrokes = (cloneTextStrokes(found.strokes) ?? []).map((s, idx) => ({
      ...s,
      id: `stk_${Date.now().toString(36)}_${idx}`,
    }));
    const clonedShadow = cloneTextShadow(found.textShadow) ?? DEFAULT_TEXT_SHADOW;
    emit(clonedStrokes, clonedShadow);
  };

  const padBox = compact ? 'p-2.5 space-y-2.5' : 'p-3 space-y-3';
  const cardBg = compact ? 'bg-[#0B0C0E]' : 'bg-[#0D0E12]';

  return (
    <div className={`rounded-xl border border-white/10 ${cardBg} ${padBox}`}>
      {/* Header + Presets (Presets & Multi-Layer Stroke are Admin-only) */}
      {allowMultiLayerStroke ? (
        <>
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E8C587]">
                <Sparkles className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                <span>{resolvedTitle}</span>
              </div>
              {strokes.length > 0 && (
                <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                  {strokes.filter((s) => s.enabled).length}/{strokes.length} lớp viền
                </span>
              )}
            </div>

            <div className="flex items-center gap-1 flex-wrap">
              {TEXT_EFFECT_PRESETS.map((pre) => (
                <button
                  key={pre.id}
                  type="button"
                  disabled={disabled}
                  title={pre.description}
                  onClick={() => applyPreset(pre.id)}
                  className="px-2 py-1 rounded-md bg-[#181B22] hover:bg-[#222631] border border-white/10 text-[10px] font-medium text-[#E5E7EB] cursor-pointer disabled:opacity-45 whitespace-nowrap"
                >
                  {pre.label}
                </button>
              ))}
            </div>
          </div>

          {/* Multi-Layer Strokes */}
          <div className="pt-2 border-t border-white/8 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-[#D1D5DB] flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Viền chữ nhiều lớp (Stroke)</span>
              </span>
              <button
                type="button"
                disabled={disabled || strokes.length >= 4}
                onClick={handleAddStroke}
                className="px-2 py-1 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[10.5px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer disabled:opacity-40 whitespace-nowrap"
              >
                <Plus className="w-3 h-3" />
                <span>Thêm lớp viền</span>
              </button>
            </div>

        {strokes.length === 0 ? (
          <div className="px-2.5 py-2 rounded-lg bg-[#14161B] border border-dashed border-white/10 text-[10.5px] text-[#9CA3AF]">
            Chưa có lớp viền nào. Nhấn <strong>Thêm lớp viền</strong> hoặc chọn mẫu nhanh phía trên.
          </div>
        ) : (
          <div className="space-y-2">
            {strokes.map((layer, idx) => (
              <div
                key={layer.id}
                className={`p-2 rounded-lg border space-y-2 transition-colors ${
                  layer.enabled
                    ? 'bg-[#14161B] border-white/12'
                    : 'bg-[#14161B]/60 border-white/6 opacity-65'
                }`}
              >
                {/* Layer Header */}
                <div className="flex items-center justify-between gap-1.5">
                  <label className="flex items-center gap-1.5 cursor-pointer min-w-0">
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={layer.enabled}
                      onChange={(e) =>
                        handleUpdateStroke(layer.id, { enabled: e.target.checked })
                      }
                      className="accent-[#D4A359] cursor-pointer"
                    />
                    <span className="text-[10.5px] font-semibold text-[#F5F5F7] truncate">
                      Lớp #{idx + 1}{' '}
                      <span className="text-[#9CA3AF] font-normal">
                        ({idx === 0 ? 'Trong cùng' : idx === strokes.length - 1 ? 'Ngoài cùng' : 'Giữa'})
                      </span>
                    </span>
                  </label>

                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="color"
                      disabled={disabled || !layer.enabled}
                      value={layer.color}
                      onChange={(e) =>
                        handleUpdateStroke(layer.id, { color: e.target.value })
                      }
                      title="Màu viền"
                      className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                    />
                    {strokes.length > 1 && (
                      <>
                        <button
                          type="button"
                          disabled={disabled || idx === 0}
                          onClick={() => handleMoveStroke(idx, -1)}
                          title="Đưa vào trong"
                          className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={disabled || idx === strokes.length - 1}
                          onClick={() => handleMoveStroke(idx, 1)}
                          title="Đưa ra ngoài"
                          className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] disabled:opacity-30 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleRemoveStroke(layer.id)}
                      title="Xóa lớp viền"
                      className="p-1 rounded hover:bg-red-500/20 text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {/* Quick Brand Colors if provided */}
                {brandColors && brandColors.length > 0 && layer.enabled && (
                  <div className="flex items-center gap-1 flex-wrap">
                    {brandColors.slice(0, 5).map((bc) => (
                      <button
                        key={bc.id}
                        type="button"
                        disabled={disabled}
                        onClick={() =>
                          handleUpdateStroke(layer.id, { color: bc.hex })
                        }
                        title={bc.name}
                        style={{ backgroundColor: bc.hex }}
                        className={`w-4 h-4 rounded border cursor-pointer ${
                          layer.color.toLowerCase() === bc.hex.toLowerCase()
                            ? 'ring-1 ring-[#D4A359] border-white'
                            : 'border-white/25'
                        }`}
                      />
                    ))}
                  </div>
                )}

                {/* Width, Gap, Opacity */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                      <span>Độ dày</span>
                      <span className="font-mono-tabular text-[#F5F5F7]">
                        {layer.width}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={30}
                      step={0.5}
                      disabled={disabled || !layer.enabled}
                      value={layer.width}
                      onChange={(e) =>
                        handleUpdateStroke(layer.id, {
                          width: parseFloat(e.target.value),
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>

                  <label className="block">
                    <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                      <span>Khoảng cách</span>
                      <span className="font-mono-tabular text-[#F5F5F7]">
                        {layer.gap ?? 0}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={0.5}
                      disabled={disabled || !layer.enabled}
                      value={layer.gap ?? 0}
                      onChange={(e) =>
                        handleUpdateStroke(layer.id, {
                          gap: parseFloat(e.target.value),
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                <label className="block">
                  <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                    <span>Độ đậm viền</span>
                    <span className="font-mono-tabular text-[#F5F5F7]">
                      {Math.round((layer.opacity ?? 1) * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    disabled={disabled || !layer.enabled}
                    value={layer.opacity ?? 1}
                    onChange={(e) =>
                      handleUpdateStroke(layer.id, {
                        opacity: parseFloat(e.target.value),
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            ))}
          </div>
        )}
      </div>
        </>
      ) : null}

      {/* Drop Shadow */}
      <div className={`${allowMultiLayerStroke ? 'pt-2 border-t border-white/8 ' : ''}space-y-2`}>
        <div className="flex items-center justify-between gap-2">
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              disabled={disabled}
              checked={resolvedShadow.enabled}
              onChange={(e) =>
                handleUpdateShadow({ enabled: e.target.checked })
              }
              className="accent-[#D4A359] cursor-pointer"
            />
            <Droplets className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Đổ bóng chữ (Drop Shadow)</span>
          </label>

          {resolvedShadow.enabled && (
            <input
              type="color"
              disabled={disabled}
              value={resolvedShadow.color}
              onChange={(e) => handleUpdateShadow({ color: e.target.value })}
              title="Màu bóng"
              className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
            />
          )}
        </div>

        {resolvedShadow.enabled && (
          <div className="p-2 rounded-lg bg-[#14161B] border border-white/10 space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                  <span>Độ đậm bóng</span>
                  <span className="font-mono-tabular text-[#F5F5F7]">
                    {Math.round(resolvedShadow.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={1}
                  step={0.05}
                  disabled={disabled}
                  value={resolvedShadow.opacity}
                  onChange={(e) =>
                    handleUpdateShadow({ opacity: parseFloat(e.target.value) })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                  <span>Độ nhòe (Blur)</span>
                  <span className="font-mono-tabular text-[#F5F5F7]">
                    {resolvedShadow.blur}px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={36}
                  step={1}
                  disabled={disabled}
                  value={resolvedShadow.blur}
                  onChange={(e) =>
                    handleUpdateShadow({ blur: Number(e.target.value) })
                  }
                  className="studio-slider w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                  <span>Lệch ngang X</span>
                  <span className="font-mono-tabular text-[#F5F5F7]">
                    {resolvedShadow.offsetX > 0 ? `+${resolvedShadow.offsetX}` : resolvedShadow.offsetX}px
                  </span>
                </div>
                <input
                  type="range"
                  min={-24}
                  max={24}
                  step={1}
                  disabled={disabled}
                  value={resolvedShadow.offsetX}
                  onChange={(e) =>
                    handleUpdateShadow({ offsetX: Number(e.target.value) })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                  <span>Lệch dọc Y</span>
                  <span className="font-mono-tabular text-[#F5F5F7]">
                    {resolvedShadow.offsetY > 0 ? `+${resolvedShadow.offsetY}` : resolvedShadow.offsetY}px
                  </span>
                </div>
                <input
                  type="range"
                  min={-24}
                  max={24}
                  step={1}
                  disabled={disabled}
                  value={resolvedShadow.offsetY}
                  onChange={(e) =>
                    handleUpdateShadow({ offsetY: Number(e.target.value) })
                  }
                  className="studio-slider w-full"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
