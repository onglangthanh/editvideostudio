import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Eye,
  Film,
  Palette,
  Pipette,
  RotateCcw,
  Save,
  Sparkles,
  Type,
  Wand2,
} from 'lucide-react';
import {
  APP_THEME_PRESETS,
  AppThemeColors,
  AppThemeConfig,
  AppThemeFonts,
  DEFAULT_APP_THEME_CONFIG,
  applyAppThemeToDocument,
  autoAssignPaletteToTheme,
  getContrastRatio,
  normalizeAppThemeConfig,
  normalizeHexColor,
  parseColorPaletteInput,
  pickReadableTextOnColor,
} from '../theme-system/appThemeConfig';
import {
  getMergedAvailableFonts,
  subscribeBrandFonts,
} from '../utils/brandFontRegistry';

interface AdminThemesSettingsPanelProps {
  savedTheme: AppThemeConfig;
  onSaveTheme: (next: AppThemeConfig) => Promise<void>;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

type ColorSlotMeta = {
  key: keyof AppThemeColors;
  label: string;
  hint: string;
  group: 'layout' | 'accent' | 'typography';
};

const COLOR_SLOTS: ColorSlotMeta[] = [
  { key: 'bg', label: 'Nền chính (App Canvas)', hint: 'Nền tổng thể toàn ứng dụng', group: 'layout' },
  { key: 'headerBg', label: 'Thanh Header / Toolbar', hint: 'Thanh điều hướng & công cụ trên cùng', group: 'layout' },
  { key: 'sidebarBg', label: 'Sidebar / Thanh bên', hint: 'Cột điều khiển & danh sách trái/phải', group: 'layout' },
  { key: 'surface', label: 'Thẻ & Card (Surface)', hint: 'Khối nội dung, modal, tab workspace', group: 'layout' },
  { key: 'panel', label: 'Ô nhập & Panel phụ', hint: 'Input, select, khối điều khiển lồng', group: 'layout' },
  { key: 'accent', label: 'Màu nhấn chính (CTA)', hint: 'Nút hành động chính, tab đang chọn', group: 'accent' },
  { key: 'accentHover', label: 'Màu nhấn khi Hover', hint: 'Trạng thái rê chuột trên nút CTA', group: 'accent' },
  { key: 'accentText', label: 'Chữ trên nút CTA', hint: 'Màu chữ tương phản trên nút chính', group: 'accent' },
  { key: 'text', label: 'Chữ chính (Primary Ink)', hint: 'Tiêu đề, nhãn, nội dung chính', group: 'typography' },
  { key: 'muted', label: 'Chữ phụ (Muted Ink)', hint: 'Ghi chú, thời lượng, thông tin phụ', group: 'typography' },
  { key: 'border', label: 'Đường viền (Border)', hint: 'Viền phân tách card & ô nhập', group: 'typography' },
];

export const AdminThemesSettingsPanel: React.FC<AdminThemesSettingsPanelProps> = ({
  savedTheme,
  onSaveTheme,
  onNotify,
}) => {
  const [draft, setDraft] = useState<AppThemeConfig>(() => normalizeAppThemeConfig(savedTheme));
  const [paletteInput, setPaletteInput] = useState<string>(() =>
    (savedTheme.paletteSwatches || DEFAULT_APP_THEME_CONFIG.paletteSwatches).join(', ')
  );
  const [selectedBrushColor, setSelectedBrushColor] = useState<string | null>(null);
  const [livePreviewEnabled, setLivePreviewEnabled] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [availableFonts, setAvailableFonts] = useState<string[]>(() => getMergedAvailableFonts());
  const savedThemeRef = useRef<AppThemeConfig>(savedTheme);
  savedThemeRef.current = savedTheme;

  useEffect(() => {
    setDraft(normalizeAppThemeConfig(savedTheme));
    setPaletteInput((savedTheme.paletteSwatches || []).join(', '));
  }, [savedTheme]);

  useEffect(() => {
    return subscribeBrandFonts(() => {
      setAvailableFonts(getMergedAvailableFonts());
    });
  }, []);

  useEffect(() => {
    if (livePreviewEnabled) {
      applyAppThemeToDocument(draft);
    }
  }, [draft, livePreviewEnabled]);

  useEffect(() => {
    return () => {
      applyAppThemeToDocument(savedThemeRef.current);
    };
  }, []);

  const isDirty = useMemo(
    () => JSON.stringify(draft) !== JSON.stringify(normalizeAppThemeConfig(savedTheme)),
    [draft, savedTheme]
  );

  const parsedInputPreview = useMemo(() => parseColorPaletteInput(paletteInput), [paletteInput]);

  const textBgContrast = useMemo(
    () => getContrastRatio(draft.colors.text, draft.colors.surface),
    [draft.colors.text, draft.colors.surface]
  );
  const mutedBgContrast = useMemo(
    () => getContrastRatio(draft.colors.muted, draft.colors.surface),
    [draft.colors.muted, draft.colors.surface]
  );
  const ctaContrast = useMemo(
    () => getContrastRatio(draft.colors.accentText, draft.colors.accent),
    [draft.colors.accentText, draft.colors.accent]
  );

  const updateColor = (key: keyof AppThemeColors, hexValue: string) => {
    const clean = normalizeHexColor(hexValue, draft.colors[key]);
    setDraft((prev) => {
      const nextColors: AppThemeColors = { ...prev.colors, [key]: clean };
      if (key === 'accent') {
        nextColors.accentText = pickReadableTextOnColor(clean);
      }
      return {
        ...prev,
        id: 'custom',
        name: prev.id === 'custom' ? prev.name : `${prev.name} (Tuỳ chỉnh)`,
        colors: nextColors,
      };
    });
  };

  const updateFont = (key: keyof AppThemeFonts, family: string) => {
    setDraft((prev) => ({
      ...prev,
      id: 'custom',
      fonts: {
        ...prev.fonts,
        [key]: family,
      },
    }));
  };

  const handleApplyPaletteInput = (autoMap: boolean, modeHint?: 'dark' | 'light') => {
    const parsed = parseColorPaletteInput(paletteInput);
    if (parsed.length === 0) {
      onNotify('err', 'Không tìm thấy mã màu hợp lệ (#RRGGBB hoặc link Coolors).');
      return;
    }
    if (autoMap) {
      const mapped = autoAssignPaletteToTheme(parsed, draft, modeHint);
      setDraft({
        ...mapped,
        id: 'custom',
        name: 'Bảng màu nhập tùy chỉnh',
      });
      onNotify('ok', `Đã phân bổ ${parsed.length} màu từ bảng màu vào các thành phần.`);
    } else {
      setDraft((prev) => ({
        ...prev,
        paletteSwatches: parsed,
      }));
      setSelectedBrushColor(parsed[0]);
      onNotify('ok', `Đã nạp ${parsed.length} ô màu. Chọn 1 ô màu rồi bấm vào thành phần để gán.`);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveTheme({
        ...draft,
        updatedAt: Date.now(),
      });
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Không thể lưu cấu hình Themes.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleResetDefault = async () => {
    const def = { ...DEFAULT_APP_THEME_CONFIG, updatedAt: Date.now() };
    setDraft(def);
    setPaletteInput(def.paletteSwatches.join(', '));
    setSelectedBrushColor(null);
    setSaving(true);
    try {
      await onSaveTheme(def);
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Lỗi khôi phục Theme mặc định.');
    } finally {
      setSaving(false);
    }
  };

  const renderContrastPill = (ratio: number) => {
    const ok = ratio >= 4.5;
    const mid = ratio >= 3.0 && ratio < 4.5;
    return (
      <span
        className={`text-[10.5px] font-mono-tabular font-semibold px-1.5 py-0.5 rounded border ${
          ok
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-400'
            : mid
              ? 'bg-amber-500/15 border-amber-500/35 text-amber-300'
              : 'bg-red-500/15 border-red-500/35 text-red-400'
        }`}
      >
        {ratio.toFixed(1)}:1 {ok ? 'AA' : mid ? 'AA-L' : 'Thấp'}
      </span>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden bg-[#0B0C0E] text-[#F5F5F7]">
      {/* Left: Configuration Controls */}
      <div className="flex-1 min-w-0 overflow-y-auto p-3.5 sm:p-5 space-y-5">
        {/* Header Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-white/10">
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-display font-bold tracking-tight flex items-center gap-2">
              <Palette className="w-4.5 h-4.5 text-[#D4A359] shrink-0" />
              <span>Giao diện & Bảng màu App (Themes)</span>
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Tùy biến bảng màu từng thành phần UI và bộ font chữ áp dụng đồng bộ trên toàn bộ ứng dụng.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label className="min-h-[34px] px-2.5 rounded-lg bg-[#14161B] border border-white/10 text-xs font-medium flex items-center gap-2 cursor-pointer select-none whitespace-nowrap">
              <input
                type="checkbox"
                checked={livePreviewEnabled}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setLivePreviewEnabled(checked);
                  if (!checked) {
                    applyAppThemeToDocument(savedTheme);
                  }
                }}
                className="accent-[#D4A359] rounded"
              />
              <Eye className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Xem thử trực tiếp</span>
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleResetDefault()}
              className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Mặc định</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="min-h-[34px] px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Đang lưu...' : isDirty ? 'Lưu & Áp dụng Themes' : 'Đã đồng bộ Themes'}</span>
            </button>
          </div>
        </div>

        {/* Section 1: Theme Presets */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              1. Bộ Theme mẫu nhanh
            </h3>
            <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
              Đang chọn: <strong className="text-[#F5F5F7]">{draft.name}</strong>
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-5 gap-2.5">
            {APP_THEME_PRESETS.map((preset) => {
              const active = draft.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setDraft(normalizeAppThemeConfig(preset));
                    setPaletteInput(preset.paletteSwatches.join(', '));
                    setSelectedBrushColor(null);
                  }}
                  className={`text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#D4A359]/12 border-[#D4A359]'
                      : 'bg-[#14161B] border-white/10 hover:border-white/25'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5 mb-2">
                    <span className="text-xs font-semibold truncate">{preset.name}</span>
                    {active && <Check className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />}
                  </div>
                  <div className="flex items-center gap-1 h-4 rounded-md overflow-hidden border border-white/10">
                    <span className="flex-1 h-full" style={{ backgroundColor: preset.colors.bg }} />
                    <span className="flex-1 h-full" style={{ backgroundColor: preset.colors.surface }} />
                    <span className="flex-1 h-full" style={{ backgroundColor: preset.colors.panel }} />
                    <span className="flex-1 h-full" style={{ backgroundColor: preset.colors.accent }} />
                    <span className="flex-1 h-full" style={{ backgroundColor: preset.colors.text }} />
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Section 2: Palette Input & Interactive Swatch Bar */}
        <section className="p-3.5 sm:p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#D4A359]" />
                <span>2. Nhập Bảng màu (Color Palette Importer)</span>
              </h3>
              <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                Dán danh sách mã Hex (#0B0C0E, #14161B, #D4A359...) hoặc link Coolors.co để trích xuất bảng màu.
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => handleApplyPaletteInput(false)}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Nạp bảng màu ({parsedInputPreview.length})
              </button>
              <button
                type="button"
                onClick={() => handleApplyPaletteInput(true, 'dark')}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Wand2 className="w-3 h-3" />
                <span>Phân bổ Tối</span>
              </button>
              <button
                type="button"
                onClick={() => handleApplyPaletteInput(true, 'light')}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold cursor-pointer whitespace-nowrap"
              >
                <span>Phân bổ Sáng</span>
              </button>
            </div>
          </div>

          <textarea
            value={paletteInput}
            onChange={(e) => setPaletteInput(e.target.value)}
            rows={2}
            placeholder="#0B0C0E, #14161B, #1B1E25, #D4A359, #F5F5F7 hoặc https://coolors.co/0b0c0e-14161b-d4a359-f5f5f7"
            className="w-full px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs font-mono-tabular focus:outline-none focus:border-[#D4A359] resize-y"
          />

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
              <span className="flex items-center gap-1.5">
                <Pipette className="w-3.5 h-3.5 text-[#D4A359]" />
                {selectedBrushColor ? (
                  <span>
                    Cọ màu đang chọn: <strong className="font-mono-tabular text-[#D4A359]">{selectedBrushColor}</strong> — bấm nút &ldquo;Áp vào&rdquo; ở bất kỳ thành phần nào bên dưới.
                  </span>
                ) : (
                  <span>Bấm vào 1 ô màu bên dưới để chọn làm cọ gán nhanh cho từng thành phần:</span>
                )}
              </span>
              {selectedBrushColor && (
                <button
                  type="button"
                  onClick={() => setSelectedBrushColor(null)}
                  className="text-[11px] text-[#D4A359] hover:underline cursor-pointer"
                >
                  Bỏ chọn cọ
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {draft.paletteSwatches.map((hex, idx) => {
                const isBrush = selectedBrushColor === hex;
                return (
                  <button
                    key={`${hex}-${idx}`}
                    type="button"
                    onClick={() => setSelectedBrushColor(isBrush ? null : hex)}
                    className={`group flex items-center gap-1.5 pl-1 pr-2 py-1 rounded-lg border text-[11px] font-mono-tabular cursor-pointer transition-colors ${
                      isBrush
                        ? 'bg-[#D4A359]/18 border-[#D4A359]'
                        : 'bg-[#1B1E25] border-white/10 hover:border-white/25'
                    }`}
                    title={`Chọn màu ${hex}`}
                  >
                    <span
                      className="w-4 h-4 rounded border border-white/20 shrink-0"
                      style={{ backgroundColor: hex }}
                    />
                    <span>{hex}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 3: Per-Component Color Customizer */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
              3. Tùy chỉnh màu cho từng thành phần giao diện
            </h3>
            <div className="flex items-center gap-2 text-[11px]">
              <span className="text-[#9CA3AF]">Chế độ nền:</span>
              <button
                type="button"
                onClick={() => setDraft((p) => ({ ...p, mode: 'dark' }))}
                className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  draft.mode !== 'light'
                    ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                    : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
                }`}
              >
                Tối (Dark)
              </button>
              <button
                type="button"
                onClick={() => setDraft((p) => ({ ...p, mode: 'light' }))}
                className={`px-2 py-0.5 rounded border text-[11px] font-semibold cursor-pointer ${
                  draft.mode === 'light'
                    ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                    : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
                }`}
              >
                Sáng (Light)
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-2.5">
            {COLOR_SLOTS.map((slot) => {
              const val = draft.colors[slot.key];
              return (
                <div
                  key={slot.key}
                  className="p-2.5 rounded-xl bg-[#14161B] border border-white/10 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{slot.label}</div>
                    <div className="text-[10.5px] text-[#9CA3AF] truncate">{slot.hint}</div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {selectedBrushColor && (
                      <button
                        type="button"
                        onClick={() => updateColor(slot.key, selectedBrushColor)}
                        className="px-1.5 py-1 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/35 border border-[#D4A359]/50 text-[10px] font-semibold text-[#D4A359] cursor-pointer whitespace-nowrap"
                        title={`Áp màu ${selectedBrushColor} vào ${slot.label}`}
                      >
                        Áp màu
                      </button>
                    )}
                    <input
                      type="color"
                      value={val}
                      onChange={(e) => updateColor(slot.key, e.target.value)}
                      className="w-7 h-7 rounded cursor-pointer border border-white/15 bg-transparent p-0"
                      aria-label={slot.label}
                    />
                    <input
                      type="text"
                      value={val}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (/^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
                          updateColor(slot.key, raw.trim());
                        } else {
                          setDraft((prev) => ({
                            ...prev,
                            colors: { ...prev.colors, [slot.key]: raw },
                          }));
                        }
                      }}
                      onBlur={(e) => updateColor(slot.key, e.target.value)}
                      className="w-[74px] px-1.5 py-1 rounded bg-[#0B0C0E] border border-white/12 text-[11px] font-mono-tabular uppercase"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 4: UI Component Fonts */}
        <section className="p-3.5 sm:p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <Type className="w-4 h-4 text-[#D4A359]" />
                <span>4. Chọn Font chữ cho các thành phần ứng dụng</span>
              </h3>
              <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                Hỗ trợ toàn bộ Google Fonts tiếng Việt và các Custom Brand Fonts đã nạp trong Assets.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {(
              [
                {
                  key: 'display',
                  label: 'Font Tiêu đề & Heading',
                  desc: 'Tên App, tiêu đề màn hình, card title',
                  sample: 'Thiện Linh Video Studio',
                },
                {
                  key: 'body',
                  label: 'Font Giao diện & Nút bấm',
                  desc: 'Menu, mô tả, nhãn nhập liệu, button',
                  sample: 'Biên tập video đa kênh chuyên nghiệp',
                },
                {
                  key: 'mono',
                  label: 'Font Số liệu & Timecode',
                  desc: 'Thời lượng, tỷ lệ khung hình, mã màu',
                  sample: '00:14:28 · 16:9 · 30fps',
                },
              ] as const
            ).map((item) => {
              const selectedFont = draft.fonts[item.key];
              return (
                <div
                  key={item.key}
                  className="p-3 rounded-xl bg-[#1B1E25] border border-white/10 space-y-2"
                >
                  <div>
                    <div className="text-xs font-semibold">{item.label}</div>
                    <div className="text-[10.5px] text-[#9CA3AF]">{item.desc}</div>
                  </div>
                  <select
                    value={selectedFont}
                    onChange={(e) => updateFont(item.key, e.target.value)}
                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 text-xs focus:outline-none focus:border-[#D4A359]"
                  >
                    {availableFonts.map((fontName) => (
                      <option key={fontName} value={fontName}>
                        {fontName}
                      </option>
                    ))}
                  </select>
                  <div
                    className="px-2.5 py-2 rounded-lg bg-[#0B0C0E]/70 border border-white/8 text-sm truncate"
                    style={{ fontFamily: `'${selectedFont}', sans-serif` }}
                  >
                    {item.sample}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right: Live Miniature App Preview & Contrast Audit */}
      <aside className="w-full lg:w-[370px] xl:w-[410px] border-t lg:border-t-0 lg:border-l border-white/10 bg-[#14161B] p-4 overflow-y-auto shrink-0 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Xem trước Giao diện App
          </h3>
          <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
            {draft.mode === 'light' ? 'Light Mode' : 'Dark Mode'}
          </span>
        </div>

        {/* Miniature UI Preview rendered directly from draft colors & fonts */}
        <div
          className="rounded-xl overflow-hidden border shadow-xl"
          style={{
            backgroundColor: draft.colors.bg,
            borderColor: draft.colors.border,
            color: draft.colors.text,
            fontFamily: `'${draft.fonts.body}', sans-serif`,
          }}
        >
          {/* Mini Header */}
          <div
            className="px-3 py-2 flex items-center justify-between border-b"
            style={{
              backgroundColor: draft.colors.headerBg,
              borderColor: draft.colors.border,
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span
                className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                style={{
                  backgroundColor: draft.colors.accent,
                  color: draft.colors.accentText,
                }}
              >
                <Film className="w-3.5 h-3.5" />
              </span>
              <span
                className="text-xs font-bold truncate"
                style={{ fontFamily: `'${draft.fonts.display}', sans-serif` }}
              >
                Thiện Linh Studio
              </span>
            </div>
            <button
              type="button"
              className="px-2.5 py-1 rounded-md text-[10.5px] font-bold shrink-0"
              style={{
                backgroundColor: draft.colors.accent,
                color: draft.colors.accentText,
              }}
            >
              Xuất MP4
            </button>
          </div>

          {/* Mini Workspace Body */}
          <div className="grid grid-cols-[108px_1fr] min-h-[210px]">
            {/* Mini Sidebar */}
            <div
              className="p-2 border-r space-y-1.5"
              style={{
                backgroundColor: draft.colors.sidebarBg,
                borderColor: draft.colors.border,
              }}
            >
              {['Thư viện', 'Quick Auto', 'Pro Cut', 'Outro Drive'].map((label, i) => (
                <div
                  key={label}
                  className="px-2 py-1.5 rounded-md text-[10.5px] font-medium truncate"
                  style={
                    i === 1
                      ? {
                          backgroundColor: draft.colors.accent,
                          color: draft.colors.accentText,
                          fontWeight: 700,
                        }
                      : {
                          color: draft.colors.muted,
                        }
                  }
                >
                  {label}
                </div>
              ))}
            </div>

            {/* Mini Main Card Area */}
            <div className="p-3 space-y-2.5">
              <div
                className="p-2.5 rounded-lg border space-y-2"
                style={{
                  backgroundColor: draft.colors.surface,
                  borderColor: draft.colors.border,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="text-xs font-bold truncate"
                    style={{ fontFamily: `'${draft.fonts.display}', sans-serif` }}
                  >
                    Output Variant 9:16
                  </span>
                  <span
                    className="text-[10px]"
                    style={{
                      color: draft.colors.accent,
                      fontFamily: `'${draft.fonts.mono}', monospace`,
                    }}
                  >
                    00:24.5
                  </span>
                </div>
                <p
                  className="text-[10.5px] leading-snug"
                  style={{ color: draft.colors.muted }}
                >
                  Mẫu Intro kết hợp Title Template & Outro xoay vòng từ Drive.
                </p>

                <div
                  className="px-2 py-1.5 rounded border text-[10.5px]"
                  style={{
                    backgroundColor: draft.colors.panel,
                    borderColor: draft.colors.border,
                    color: draft.colors.text,
                  }}
                >
                  Ván ép phủ phim Thiện Linh
                </div>

                <div className="flex items-center gap-1.5 pt-0.5">
                  <span
                    className="px-2.5 py-1 rounded text-[10.5px] font-bold"
                    style={{
                      backgroundColor: draft.colors.accent,
                      color: draft.colors.accentText,
                    }}
                  >
                    Tạo bản dựng
                  </span>
                  <span
                    className="px-2 py-1 rounded border text-[10.5px]"
                    style={{
                      backgroundColor: draft.colors.panel,
                      borderColor: draft.colors.border,
                      color: draft.colors.text,
                    }}
                  >
                    Xem trước
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Contrast Audit Table */}
        <div className="p-3 rounded-xl bg-[#1B1E25] border border-white/10 space-y-2">
          <div className="text-xs font-semibold">Kiểm tra độ tương phản (WCAG AA)</div>
          <div className="space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Chữ chính / Nền Card</span>
              {renderContrastPill(textBgContrast)}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Chữ phụ / Nền Card</span>
              {renderContrastPill(mutedBgContrast)}
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#9CA3AF]">Chữ CTA / Màu nhấn</span>
              {renderContrastPill(ctaContrast)}
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
};
