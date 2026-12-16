import React, { useEffect, useState } from 'react';
import { AlertTriangle, Check, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { TemplateEffectType, TitleAnimationPresetId, TransitionType } from '../types/studio';
import { BrandAssetItem, IntroOutroPreset } from '../types/template';
import { TitleAnimationPicker } from '../components/TitleAnimationPicker';
import { generateId } from '../utils/timecode';

interface IntroOutroBuilderModalProps {
  isOpen: boolean;
  presets: IntroOutroPreset[];
  brandAssets: BrandAssetItem[];
  activeIntroPresetId?: string;
  activeOutroPresetId?: string;
  onClose: () => void;
  onSavePreset: (preset: IntroOutroPreset) => Promise<void>;
  onDeletePreset: (id: string) => Promise<void>;
  onApplyPresetToTemplate: (preset: IntroOutroPreset) => void;
}

function createEmptyPreset(kind: 'intro' | 'outro'): IntroOutroPreset {
  return {
    id: generateId(`iop_${kind}`),
    kind,
    name: kind === 'intro' ? 'Intro Chuẩn Thiện Linh' : 'Outro Liên hệ Thiện Linh',
    version: 1,
    duration: kind === 'intro' ? 3.5 : 4.5,
    backgroundColor: '#0E1014',
    accentColor: '#D4A359',
    headline: 'THIỆN LINH PLYWOOD',
    subtitle:
      kind === 'intro'
        ? 'Ván ép công nghiệp chuẩn mực · Bền vững cùng công trình'
        : 'Website: thienlinhplywood.vn',
    extraInfo: kind === 'intro' ? '' : 'Hotline: 0913 084 289',
    audioVolume: 0.65,
    transition: kind === 'intro' ? 'fade' : 'dissolve',
    transitionDuration: 0.5,
    effect: 'zoom_in',
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
}

export const IntroOutroBuilderModal: React.FC<IntroOutroBuilderModalProps> = ({
  isOpen,
  presets,
  brandAssets,
  activeIntroPresetId,
  activeOutroPresetId,
  onClose,
  onSavePreset,
  onDeletePreset,
  onApplyPresetToTemplate,
}) => {
  const [editing, setEditing] = useState<IntroOutroPreset>(() => createEmptyPreset('intro'));
  const [confirmSharedUpdate, setConfirmSharedUpdate] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const found =
      presets.find((p) => p.id === activeIntroPresetId || p.id === activeOutroPresetId) ??
      presets[0];
    if (found) setEditing({ ...found });
    else setEditing(createEmptyPreset('intro'));
    setConfirmSharedUpdate(false);
  }, [isOpen, presets, activeIntroPresetId, activeOutroPresetId]);

  if (!isOpen) return null;

  const isExisting = presets.some((p) => p.id === editing.id);

  const handleSave = async () => {
    if (isExisting && !confirmSharedUpdate) {
      setConfirmSharedUpdate(true);
      return;
    }
    setSaving(true);
    try {
      const next: IntroOutroPreset = {
        ...editing,
        version: isExisting ? editing.version + 1 : 1,
        updatedAt: Date.now(),
      };
      await onSavePreset(next);
      setEditing(next);
      setConfirmSharedUpdate(false);
    } finally {
      setSaving(false);
    }
  };

  const logoAsset = brandAssets.find((a) => a.id === editing.logoBrandAssetId);
  const bgAsset = brandAssets.find((a) => a.id === editing.backgroundBrandAssetId);

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4">
      <div className="w-full max-w-4xl bg-[#14161B] border-t sm:border border-white/12 rounded-t-2xl sm:rounded-2xl overflow-hidden flex flex-col max-h-[92dvh] pb-safe">
        <div className="px-4 sm:px-5 py-3 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-display font-bold text-[#F5F5F7] flex items-center gap-2 truncate">
              <Sparkles className="w-4 h-4 text-[#D4A359] shrink-0" />
              <span className="truncate">Intro & Outro Builder</span>
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              Thiết kế bộ Intro / Outro chuẩn dùng chung cho nhiều template
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
          {/* Left Preset List */}
          <div className="w-full md:w-64 max-h-36 md:max-h-none border-b md:border-b-0 md:border-r border-white/10 bg-[#111317] p-3 space-y-2.5 overflow-y-auto shrink-0">
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setConfirmSharedUpdate(false);
                  setEditing(createEmptyPreset('intro'));
                }}
                className="min-h-[34px] px-2 py-1 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/40 text-[11px] font-semibold text-[#E8C587] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Intro mới</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmSharedUpdate(false);
                  setEditing(createEmptyPreset('outro'));
                }}
                className="min-h-[34px] px-2 py-1 rounded-lg bg-[#1B1E25] border border-white/10 text-[11px] font-semibold text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Outro mới</span>
              </button>
            </div>

            <div className="space-y-1.5">
              {presets.map((p) => (
                <div
                  key={p.id}
                  onClick={() => {
                    setConfirmSharedUpdate(false);
                    setEditing({ ...p });
                  }}
                  className={`p-2.5 rounded-xl border cursor-pointer transition-colors flex items-center justify-between gap-2 ${
                    editing.id === p.id
                      ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                      : 'bg-[#14161B] border-white/8 text-[#9CA3AF] hover:border-white/20'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{p.name}</div>
                    <div className="text-[10px] font-mono-tabular">
                      {p.kind.toUpperCase()} · {p.duration}s · v{p.version}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void onDeletePreset(p.id);
                    }}
                    className="p-1 rounded hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Right Editor + Visual Preview */}
          <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4 text-xs">
            {/* Visual Composition Preview */}
            <div
              className="aspect-video max-h-48 w-full rounded-xl border border-white/15 relative overflow-hidden flex flex-col items-center justify-center p-4 text-center"
              style={{ backgroundColor: editing.backgroundColor }}
            >
              {bgAsset && bgAsset.mediaType === 'image' && (
                <img
                  src={bgAsset.objectUrl}
                  alt="bg"
                  className="absolute inset-0 w-full h-full object-cover opacity-50"
                />
              )}
              <div className="relative z-10 flex flex-col items-center gap-2 max-w-md">
                {logoAsset && (
                  <img
                    src={logoAsset.objectUrl}
                    alt="logo"
                    className="h-12 object-contain"
                  />
                )}
                <div
                  className="text-base font-display font-bold"
                  style={{ color: editing.accentColor }}
                >
                  {editing.headline}
                </div>
                <div className="text-xs text-[#F5F5F7]">{editing.subtitle}</div>
                {editing.extraInfo && (
                  <div className="text-[11px] font-mono-tabular text-[#D1D5DB]">
                    {editing.extraInfo}
                  </div>
                )}
              </div>
              <div className="absolute bottom-2 right-3 text-[10px] font-mono-tabular text-white/70">
                {editing.kind.toUpperCase()} · {editing.duration}s · v{editing.version}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Tên Preset</span>
                <input
                  type="text"
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">Loại</span>
                  <select
                    value={editing.kind}
                    onChange={(e) =>
                      setEditing({ ...editing, kind: e.target.value as 'intro' | 'outro' })
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="intro">Intro</option>
                    <option value="outro">Outro</option>
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">Thời lượng (s)</span>
                  <input
                    type="number"
                    step={0.5}
                    min={1.5}
                    max={15}
                    value={editing.duration}
                    onChange={(e) =>
                      setEditing({
                        ...editing,
                        duration: Math.max(1.5, Number(e.target.value) || 3.5),
                      })
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                  />
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Logo từ Brand Assets</span>
                <select
                  value={editing.logoBrandAssetId ?? ''}
                  onChange={(e) =>
                    setEditing({ ...editing, logoBrandAssetId: e.target.value || undefined })
                  }
                  className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                >
                  <option value="">-- Dùng Logo mặc định --</option>
                  {brandAssets
                    .filter((a) => a.mediaType === 'image')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Nền Video / Ảnh từ Brand Assets</span>
                <select
                  value={editing.backgroundBrandAssetId ?? ''}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      backgroundBrandAssetId: e.target.value || undefined,
                    })
                  }
                  className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                >
                  <option value="">-- Nền màu đơn sắc --</option>
                  {brandAssets
                    .filter((a) => a.mediaType === 'image' || a.mediaType === 'video')
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.mediaType})
                      </option>
                    ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Tiêu đề chính</span>
                <input
                  type="text"
                  value={editing.headline}
                  onChange={(e) => setEditing({ ...editing, headline: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Dòng phụ / Website</span>
                <input
                  type="text"
                  value={editing.subtitle}
                  onChange={(e) => setEditing({ ...editing, subtitle: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Thông tin thêm (Hotline)</span>
                <input
                  type="text"
                  value={editing.extraInfo}
                  onChange={(e) => setEditing({ ...editing, extraInfo: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <label className="block space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Màu nền</span>
                <input
                  type="color"
                  value={editing.backgroundColor}
                  onChange={(e) =>
                    setEditing({ ...editing, backgroundColor: e.target.value })
                  }
                  className="w-full h-8 rounded bg-[#0B0C0E] border border-white/10 cursor-pointer"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Màu nhấn</span>
                <input
                  type="color"
                  value={editing.accentColor}
                  onChange={(e) =>
                    setEditing({ ...editing, accentColor: e.target.value })
                  }
                  className="w-full h-8 rounded bg-[#0B0C0E] border border-white/10 cursor-pointer"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Transition</span>
                <select
                  value={editing.transition}
                  onChange={(e) =>
                    setEditing({ ...editing, transition: e.target.value as TransitionType })
                  }
                  className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                >
                  <option value="fade">Fade</option>
                  <option value="dissolve">Dissolve</option>
                  <option value="wipe_left">Wipe Left</option>
                  <option value="zoom_in">Zoom In</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Hiệu ứng</span>
                <select
                  value={editing.effect}
                  onChange={(e) =>
                    setEditing({
                      ...editing,
                      effect: e.target.value as TemplateEffectType,
                    })
                  }
                  className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                >
                  <option value="none">Không</option>
                  <option value="zoom_in">Zoom In</option>
                  <option value="zoom_out">Zoom Out</option>
                  <option value="vignette">Vignette</option>
                </select>
              </label>
            </div>

            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10">
              <TitleAnimationPicker
                title={`Hiệu ứng chữ ${editing.kind === 'intro' ? 'Intro' : 'Outro'}`}
                theme="dark"
                allowNone
                columns={3}
                pageSize={6}
                value={(editing.titleAnimationPreset ?? 'none') as TitleAnimationPresetId}
                previewText={editing.headline || editing.subtitle || 'THIỆN LINH'}
                onChangePreset={(preset) =>
                  setEditing({
                    ...editing,
                    titleAnimationPreset: preset === 'none' ? undefined : preset,
                  })
                }
              />
            </div>

            {confirmSharedUpdate && (
              <div className="p-3 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  Cập nhật Preset dùng chung sẽ tăng phiên bản lên v{editing.version + 1} (không làm hỏng các template đã xuất bản dùng phiên bản cũ). Nhấn &ldquo;Xác nhận lưu v{editing.version + 1}&rdquo; để tiếp tục.
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3 border-t border-white/10 bg-[#111317] flex flex-wrap items-center justify-end gap-2">
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/40 text-xs font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>
              {confirmSharedUpdate
                ? `Xác nhận lưu v${editing.version + 1}`
                : isExisting
                ? 'Cập nhật Preset'
                : 'Lưu Preset mới'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onApplyPresetToTemplate(editing);
              onClose();
            }}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] cursor-pointer"
          >
            Áp dụng vào Template hiện tại
          </button>
        </div>
      </div>
    </div>
  );
};
