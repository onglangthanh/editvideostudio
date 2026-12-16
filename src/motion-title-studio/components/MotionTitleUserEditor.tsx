import React, { useRef } from 'react';
import { Eye, EyeOff, Lock, RotateCcw, Upload, X } from 'lucide-react';
import { buildDefaultUserValues } from '../catalog/catalogIndex';
import { CURATED_OPENING_FONTS } from '../engine/fontLibrary';
import { clampCustomDimensions } from '../engine/responsiveLayoutEngine';
import {
  MotionCanvasBackground,
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
  MotionUserLayerOverride,
} from '../types';

interface MotionTitleUserEditorProps {
  payload: MotionTitleClipPayload;
  onChange: (next: MotionTitleClipPayload) => void;
  /** Optional hiding of aspect selector when controlled externally */
  hideAspectSelector?: boolean;
  compact?: boolean;
}

export const MotionTitleUserEditor: React.FC<MotionTitleUserEditorProps> = ({
  payload,
  onChange,
  hideAspectSelector = false,
  compact = false,
}) => {
  const tpl = payload.templateSnapshot;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeLogoFieldRef = useRef<string>('');

  const aspectOptions: MotionTitleAspectRatio[] =
    tpl.allowCustomAspectRatio !== false || payload.aspectRatio === 'custom'
      ? ['16:9', '9:16', '1:1', 'custom']
      : ['16:9', '9:16', '1:1'];

  const customDims = payload.customDimensions ??
    tpl.customCanvasDimensions ??
    tpl.canvasDimensions.custom ?? { width: 1920, height: 600 };

  const handleResetDefaults = () => {
    const defaults = buildDefaultUserValues(tpl);
    onChange({
      ...payload,
      userValues: defaults.userValues,
      userColors: defaults.userColors,
      userLogos: defaults.userLogos,
      userLayerOverrides: undefined,
      userBackgroundOverride: undefined,
      userSpeedMultiplier: undefined,
      selectedVariantId: tpl.allowedAnimationVariants[0]?.id ?? 'standard',
    });
  };

  const handleLogoFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const fieldKey = activeLogoFieldRef.current;
    if (!file || !fieldKey) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      onChange({
        ...payload,
        userLogos: {
          ...(payload.userLogos ?? {}),
          [fieldKey]: dataUrl,
        },
      });
    };
    reader.readAsDataURL(file);
  };

  const updateLayerOverride = (layerId: string, patch: Partial<MotionUserLayerOverride>) => {
    const prevAll = payload.userLayerOverrides ?? {};
    const prevLayer = prevAll[layerId] ?? {};
    onChange({
      ...payload,
      userLayerOverrides: {
        ...prevAll,
        [layerId]: {
          ...prevLayer,
          ...patch,
        },
      },
    });
  };

  const colorsLocked = Boolean(tpl.adminLockedFields?.colors);
  const animLocked = Boolean(tpl.adminLockedFields?.animation);
  const timingLocked = Boolean(tpl.adminLockedFields?.duration || tpl.adminLockedFields?.animation);
  const fontLocked = Boolean(tpl.adminLockedFields?.fontFamily);
  const sizeLocked = Boolean(tpl.adminLockedFields?.size);
  const bgAllowed = tpl.allowBackgroundChange !== false && !tpl.adminLockedFields?.background;

  const effectiveBg: MotionCanvasBackground = payload.userBackgroundOverride ?? tpl.background;
  const textLayers = tpl.layers.filter((l) => l.type === 'text');
  const speedMultiplier = payload.userSpeedMultiplier ?? 1;

  return (
    <div className={compact ? 'space-y-3 text-xs' : 'space-y-4 text-xs'}>
      {/* Header & Reset */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-bold text-white truncate">{tpl.name}</div>
          <div className="text-[11px] text-[#94A3B8] tabular-nums">
            {tpl.subCategory} · {tpl.duration.toFixed(1)}s
          </div>
        </div>
        <button
          type="button"
          onClick={handleResetDefaults}
          className="px-2 py-1 rounded bg-white/5 hover:bg-white/10 text-[11px] text-[#CBD5E1] flex items-center gap-1 shrink-0 whitespace-nowrap cursor-pointer"
          title="Đặt lại nội dung mặc định"
        >
          <RotateCcw className="w-3 h-3" /> Mặc định
        </button>
      </div>

      {/* Aspect Ratio Selection + Custom Dimensions */}
      {!hideAspectSelector && (
        <div className="space-y-2">
          <label className="block text-[11px] font-semibold text-[#94A3B8]">
            Tỷ lệ khung hình
          </label>
          <div
            className={`grid gap-1.5 ${
              aspectOptions.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
            }`}
          >
            {aspectOptions.map((ar) => {
              const active = payload.aspectRatio === ar;
              return (
                <button
                  key={ar}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...payload,
                      aspectRatio: ar,
                      customDimensions: ar === 'custom' ? customDims : payload.customDimensions,
                    })
                  }
                  className={`py-1.5 rounded font-semibold transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D4A359] text-[#08090C]'
                      : 'bg-[#161920] text-[#CBD5E1] border border-white/10 hover:bg-white/10'
                  }`}
                >
                  {ar === 'custom' ? 'Custom' : ar}
                </button>
              );
            })}
          </div>
          {payload.aspectRatio === 'custom' && (
            <div className="grid grid-cols-2 gap-2 pt-1">
              <label className="space-y-1">
                <span className="text-[10px] text-[#94A3B8]">Rộng (px)</span>
                <input
                  type="number"
                  min={256}
                  max={4096}
                  step={2}
                  value={customDims.width}
                  onChange={(e) => {
                    const next = clampCustomDimensions(
                      Number(e.target.value) || 1920,
                      customDims.height
                    );
                    onChange({ ...payload, customDimensions: next });
                  }}
                  className="w-full h-7 px-2 rounded bg-[#161920] border border-white/10 font-mono tabular-nums text-white"
                />
              </label>
              <label className="space-y-1">
                <span className="text-[10px] text-[#94A3B8]">Cao (px)</span>
                <input
                  type="number"
                  min={256}
                  max={4096}
                  step={2}
                  value={customDims.height}
                  onChange={(e) => {
                    const next = clampCustomDimensions(
                      customDims.width,
                      Number(e.target.value) || 600
                    );
                    onChange({ ...payload, customDimensions: next });
                  }}
                  className="w-full h-7 px-2 rounded bg-[#161920] border border-white/10 font-mono tabular-nums text-white"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* User Editable Fields Declared by Admin */}
      <div className="space-y-3">
        {tpl.userEditableFields.map((field) => {
          if (field.type === 'color') {
            if (colorsLocked) {
              return (
                <div
                  key={field.key}
                  className="flex items-center justify-between px-2.5 py-2 rounded bg-[#151820] border border-white/10 text-[#64748B]"
                >
                  <span>{field.label}</span>
                  <span className="flex items-center gap-1 text-[10px]">
                    <Lock className="w-3 h-3" /> Đã khóa bởi Admin
                  </span>
                </div>
              );
            }
            const curColor = payload.userColors?.[field.key] ?? field.defaultValue ?? '#D4A359';
            return (
              <div key={field.key} className="space-y-1">
                <label className="block text-[11px] font-semibold text-[#CBD5E1]">
                  {field.label}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    value={curColor.startsWith('#') && curColor.length === 7 ? curColor : '#D4A359'}
                    onChange={(e) =>
                      onChange({
                        ...payload,
                        userColors: {
                          ...(payload.userColors ?? {}),
                          [field.key]: e.target.value,
                        },
                      })
                    }
                    className="w-9 h-8 rounded bg-transparent border border-white/15 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={curColor}
                    onChange={(e) =>
                      onChange({
                        ...payload,
                        userColors: {
                          ...(payload.userColors ?? {}),
                          [field.key]: e.target.value,
                        },
                      })
                    }
                    className="flex-1 px-2.5 py-1.5 rounded bg-[#161920] border border-white/10 text-white font-mono"
                  />
                </div>
              </div>
            );
          }

          if (field.type === 'logo' || field.type === 'image') {
            const currentLogo = payload.userLogos?.[field.key] ?? '';
            return (
              <div key={field.key} className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-[#CBD5E1]">
                  {field.label}
                </label>
                <div className="flex items-center gap-2 p-2 rounded-lg bg-[#161920] border border-white/10">
                  {currentLogo ? (
                    <img
                      src={currentLogo}
                      alt={field.label}
                      className="w-10 h-10 rounded object-contain bg-black/40 border border-white/10"
                    />
                  ) : (
                    <div className="w-10 h-10 rounded bg-white/5 border border-white/10 flex items-center justify-center text-[10px] text-[#94A3B8]">
                      Vector
                    </div>
                  )}
                  <div className="flex-1 min-w-0 text-[11px] text-[#94A3B8] truncate">
                    {currentLogo ? 'Đã tải lên logo tùy chỉnh' : 'Đang dùng biểu tượng mặc định'}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      activeLogoFieldRef.current = field.key;
                      fileInputRef.current?.click();
                    }}
                    className="px-2.5 py-1.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] font-semibold flex items-center gap-1 whitespace-nowrap cursor-pointer"
                  >
                    <Upload className="w-3 h-3" /> Chọn ảnh
                  </button>
                  {currentLogo && (
                    <button
                      type="button"
                      onClick={() =>
                        onChange({
                          ...payload,
                          userLogos: { ...(payload.userLogos ?? {}), [field.key]: '' },
                        })
                      }
                      className="p-1.5 rounded bg-white/5 hover:bg-rose-500/20 text-[#94A3B8] hover:text-rose-300 cursor-pointer"
                      title="Xóa ảnh"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          }

          // Text or Textarea
          const curVal = payload.userValues?.[field.key] ?? field.defaultValue ?? '';
          const maxLen = field.maxLength;
          return (
            <div key={field.key} className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-semibold text-[#CBD5E1]">
                  {field.label}
                </label>
                {maxLen ? (
                  <span className="text-[10px] font-mono tabular-nums text-[#64748B]">
                    {curVal.length}/{maxLen}
                  </span>
                ) : null}
              </div>
              {field.type === 'textarea' ? (
                <textarea
                  rows={3}
                  maxLength={maxLen}
                  value={curVal}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    onChange({
                      ...payload,
                      userValues: {
                        ...(payload.userValues ?? {}),
                        [field.key]: e.target.value,
                      },
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#161920] border border-white/10 text-white focus:outline-none focus:border-[#D4A359]"
                />
              ) : (
                <input
                  type="text"
                  maxLength={maxLen}
                  value={curVal}
                  placeholder={field.placeholder}
                  onChange={(e) =>
                    onChange({
                      ...payload,
                      userValues: {
                        ...(payload.userValues ?? {}),
                        [field.key]: e.target.value,
                      },
                    })
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#161920] border border-white/10 text-white focus:outline-none focus:border-[#D4A359]"
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Per-Layer Hybrid Customization (bounded strictly by Admin rules) */}
      {textLayers.some((l) => l.customizationRule && l.customizationRule.editable !== false && !l.customizationRule.locked && !l.locked) && (
        <div className="space-y-2.5 pt-2 border-t border-white/10">
          <div className="text-[11px] font-semibold text-[#94A3B8]">
            Tùy chỉnh lớp chữ (Theo giới hạn Admin)
          </div>
          {textLayers.map((layer) => {
            const rule = layer.customizationRule;
            const ov = payload.userLayerOverrides?.[layer.id];
            const isLocked = layer.locked || rule?.locked || rule?.editable === false;
            if (isLocked) {
              return (
                <div
                  key={layer.id}
                  className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#14161D] border border-white/8 text-[10.5px] text-[#64748B]"
                >
                  <span className="truncate">{layer.name}</span>
                  <span className="flex items-center gap-1 shrink-0">
                    <Lock className="w-3 h-3" /> Khóa
                  </span>
                </div>
              );
            }

            const allowedFonts =
              rule?.allowedFonts && rule.allowedFonts.length > 0
                ? rule.allowedFonts
                : CURATED_OPENING_FONTS.map((f) => f.family);
            const allowedColors = rule?.allowedColors && rule.allowedColors.length > 0 ? rule.allowedColors : null;
            const minFS = rule?.minFontSize ?? 14;
            const maxFS = rule?.maxFontSize ?? 160;
            const currentFont = ov?.fontFamily ?? layer.textStyle?.fontFamily ?? allowedFonts[0];
            const currentSize = ov?.fontSize ?? layer.textStyle?.fontSize ?? 48;
            const currentFill = ov?.fill ?? layer.style.fill ?? '#FFFFFF';
            const isVisible = ov?.visible !== undefined ? ov.visible : layer.visible;

            const canFont = !fontLocked && rule?.allowFontEdit !== false;
            const canColor = !colorsLocked && rule?.allowColorEdit !== false;
            const canSize = !sizeLocked && rule?.allowResize !== false;

            return (
              <div
                key={layer.id}
                className="p-2.5 rounded-lg bg-[#151821] border border-white/10 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#E2E8F0] truncate">{layer.name}</span>
                  {rule?.allowHide && (
                    <button
                      type="button"
                      onClick={() => updateLayerOverride(layer.id, { visible: !isVisible })}
                      className="p-1 rounded bg-white/5 hover:bg-white/10 text-[#CBD5E1] cursor-pointer"
                      title={isVisible ? 'Ẩn lớp này' : 'Hiện lớp này'}
                    >
                      {isVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>
                  )}
                </div>

                {rule?.presetOptions && rule.presetOptions.length > 0 && rule?.allowTextEdit !== false && (
                  <div className="flex flex-wrap gap-1">
                    {rule.presetOptions.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => updateLayerOverride(layer.id, { text: opt.value })}
                        className={`px-2 py-0.5 rounded text-[10px] border cursor-pointer ${
                          (ov?.text ?? layer.textStyle?.text) === opt.value
                            ? 'bg-[#D4A359] text-[#08090C] border-[#D4A359] font-semibold'
                            : 'bg-[#0B0C0E] text-[#CBD5E1] border-white/10 hover:border-white/25'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}

                {canFont && (
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#94A3B8]">Font chữ cho phép</span>
                    <select
                      value={currentFont}
                      onChange={(e) => updateLayerOverride(layer.id, { fontFamily: e.target.value })}
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/10 text-[11px] text-white"
                    >
                      {allowedFonts.map((f) => (
                        <option key={f} value={f}>
                          {f}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {canSize && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[10px] text-[#94A3B8]">
                      <span>Cỡ chữ ({minFS}–{maxFS}px)</span>
                      <span className="font-mono tabular-nums text-white">{Math.round(currentSize)}px</span>
                    </div>
                    <input
                      type="range"
                      min={minFS}
                      max={maxFS}
                      step={1}
                      value={currentSize}
                      onChange={(e) =>
                        updateLayerOverride(layer.id, { fontSize: Number(e.target.value) })
                      }
                      className="w-full accent-[#D4A359] cursor-pointer"
                    />
                  </label>
                )}

                {canColor && (
                  <div className="space-y-1">
                    <span className="text-[10px] text-[#94A3B8]">Màu chữ</span>
                    {allowedColors ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {allowedColors.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateLayerOverride(layer.id, { fill: c })}
                            style={{ backgroundColor: c }}
                            title={c}
                            className={`w-6 h-6 rounded border cursor-pointer ${
                              currentFill.toLowerCase() === c.toLowerCase()
                                ? 'border-[#D4A359] ring-2 ring-[#D4A359]/40'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={
                            currentFill.startsWith('#') && currentFill.length === 7
                              ? currentFill
                              : '#FFFFFF'
                          }
                          onChange={(e) => updateLayerOverride(layer.id, { fill: e.target.value })}
                          className="w-8 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                        />
                        <span className="text-[10.5px] font-mono text-[#CBD5E1]">{currentFill}</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* User Background Override (if permitted by Admin) */}
      {bgAllowed && (
        <div className="space-y-2 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-[#94A3B8]">Nền khung hình</label>
            {payload.userBackgroundOverride && (
              <button
                type="button"
                onClick={() => onChange({ ...payload, userBackgroundOverride: undefined })}
                className="text-[10px] text-[#D4A359] hover:underline cursor-pointer"
              >
                Theo mẫu gốc
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <select
              value={effectiveBg.mode}
              onChange={(e) =>
                onChange({
                  ...payload,
                  userBackgroundOverride: {
                    ...effectiveBg,
                    mode: e.target.value as MotionCanvasBackground['mode'],
                  },
                })
              }
              className="flex-1 h-7 px-2 rounded bg-[#161920] border border-white/10 text-[11px] text-white"
            >
              <option value="transparent">Trong suốt (Overlay)</option>
              <option value="solid">Màu đơn sắc</option>
              <option value="linear_gradient">Gradient</option>
              <option value="radial_gradient">Radial Glow</option>
            </select>
            {effectiveBg.mode !== 'transparent' && (
              <input
                type="color"
                value={effectiveBg.color || '#0D1017'}
                onChange={(e) =>
                  onChange({
                    ...payload,
                    userBackgroundOverride: {
                      ...effectiveBg,
                      color: e.target.value,
                    },
                  })
                }
                className="w-8 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
              />
            )}
          </div>
        </div>
      )}

      {/* Animation Speed Variant & Speed Multiplier */}
      {tpl.allowedAnimationVariants.length > 0 && (
        <div className="space-y-1.5 pt-2 border-t border-white/10">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-[#94A3B8]">
              Biến thể nhịp chuyển động
            </label>
            {animLocked && (
              <span className="text-[10px] text-[#64748B] flex items-center gap-1">
                <Lock className="w-2.5 h-2.5" /> Cấu trúc khóa bởi Admin
              </span>
            )}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {tpl.allowedAnimationVariants.map((variant) => {
              const active = (payload.selectedVariantId ?? 'standard') === variant.id;
              return (
                <button
                  key={variant.id}
                  type="button"
                  onClick={() => onChange({ ...payload, selectedVariantId: variant.id })}
                  className={`px-2 py-1.5 rounded text-[11px] font-medium transition-colors truncate cursor-pointer ${
                    active
                      ? 'bg-[#D4A359]/20 border border-[#D4A359] text-[#E4B872]'
                      : 'bg-[#161920] border border-white/10 text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {variant.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {!timingLocked && (
        <div className="space-y-1 pt-1">
          <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
            <span>Tốc độ chuyển động</span>
            <span className="font-mono tabular-nums text-white">{speedMultiplier.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0.6}
            max={1.8}
            step={0.05}
            value={speedMultiplier}
            onChange={(e) =>
              onChange({ ...payload, userSpeedMultiplier: Number(e.target.value) })
            }
            className="w-full accent-[#D4A359] cursor-pointer"
          />
        </div>
      )}

      {/* Summary of Locked Design Protections */}
      <div className="p-2.5 rounded-lg bg-[#12141A] border border-white/5 text-[11px] text-[#94A3B8] flex items-center gap-2">
        <Lock className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
        <span>
          Bố cục chuẩn, thương hiệu và giới hạn thiết kế của mẫu được bảo vệ theo cấu hình Admin.
        </span>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleLogoFileSelected}
        className="hidden"
      />
    </div>
  );
};

