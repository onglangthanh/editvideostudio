import React, { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Music,
  Palette,
  ShieldCheck,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import {
  BrandLogoAsset,
  SharedIntroOutroConfig,
} from '../types/template';
import { generateId } from '../utils/timecode';

interface BrandAssetManagerPanelProps {
  logos: BrandLogoAsset[];
  sharedConfig: SharedIntroOutroConfig;
  onAddLogo: (logo: BrandLogoAsset) => Promise<void>;
  onSetDefaultLogo: (logoId: string) => Promise<void>;
  onDeleteLogo: (logoId: string) => Promise<void>;
  onUpdateSharedConfig: (next: SharedIntroOutroConfig) => Promise<void>;
}

async function readImageDimensions(blob: Blob): Promise<{ width: number; height: number }> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth || 400, height: img.naturalHeight || 200 });
      img.onerror = () => reject(new Error('Không thể đọc ảnh logo.'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const BrandAssetManagerPanel: React.FC<BrandAssetManagerPanelProps> = ({
  logos,
  sharedConfig,
  onAddLogo,
  onSetDefaultLogo,
  onDeleteLogo,
  onUpdateSharedConfig,
}) => {
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice(null), 2600);
  };

  const handleUploadLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    try {
      const dims = await readImageDimensions(file);
      const objectUrl = URL.createObjectURL(file);
      const logo: BrandLogoAsset = {
        id: generateId('logo'),
        name: file.name,
        mimeType: file.type || 'image/png',
        width: dims.width,
        height: dims.height,
        size: file.size,
        blob: file,
        objectUrl,
        isDefault: logos.length === 0,
        createdAt: Date.now(),
      };
      await onAddLogo(logo);
      if (!sharedConfig.selectedLogoId || logos.length === 0) {
        await onUpdateSharedConfig({ ...sharedConfig, selectedLogoId: logo.id });
      }
      showNotice(`Đã lưu logo "${file.name}" vào kho tài nguyên thương hiệu.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Không thể tải tệp logo PNG.');
    } finally {
      setBusy(false);
    }
  };

  const activeDefaultLogo =
    logos.find((l) => l.id === sharedConfig.selectedLogoId) ||
    logos.find((l) => l.isDefault) ||
    logos[0];

  return (
    <div className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
      {notice && (
        <div className="px-4 py-2.5 rounded-xl bg-[#D4A359]/15 border border-[#D4A359]/40 text-xs text-[#E8C587] flex items-center gap-2">
          <Check className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Brand Logo Repository */}
        <section className="lg:col-span-6 rounded-2xl bg-[#14161B] border border-white/10 p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-sm font-display font-bold text-[#F5F5F7]">
                Kho Logo Thương hiệu (Brand Asset Manager)
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Tải logo PNG nền trong suốt một lần để tái sử dụng cho Intro, Outro và Watermark trên mọi Template.
              </p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() => logoInputRef.current?.click()}
              className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <ImagePlus className="w-4 h-4" />
              <span>Tải logo PNG</span>
            </button>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/png,image/webp,image/svg+xml"
              onChange={handleUploadLogo}
              className="hidden"
            />
          </div>

          {logos.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/15 bg-[#111317] p-6 text-center space-y-2.5">
              <ImagePlus className="w-8 h-8 text-[#D4A359]/80 mx-auto" />
              <div className="text-xs font-semibold text-[#F5F5F7]">
                Chưa có tệp logo thực tế nào được lưu
              </div>
              <p className="text-[11px] text-[#9CA3AF] max-w-sm mx-auto leading-relaxed">
                Hệ thống không tự tạo logo giả. Hãy tải lên logo PNG nền trong suốt của Thiện Linh Plywood để chèn vào Intro, Outro và góc video.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {logos.map((logo) => {
                const isSelected = activeDefaultLogo?.id === logo.id;
                return (
                  <div
                    key={logo.id}
                    className={`rounded-xl border p-3 flex flex-col gap-2.5 transition-colors ${
                      isSelected
                        ? 'bg-[#D4A359]/10 border-[#D4A359]'
                        : 'bg-[#111317] border-white/10'
                    }`}
                  >
                    <div className="h-20 rounded-lg bg-[linear-gradient(45deg,#181A20_25%,transparent_25%),linear-gradient(-45deg,#181A20_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#181A20_75%),linear-gradient(-45deg,transparent_75%,#181A20_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] flex items-center justify-center p-2 overflow-hidden">
                      <img
                        src={logo.objectUrl}
                        alt={logo.name}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>

                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                        {logo.name}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] font-mono-tabular mt-0.5">
                        {logo.width}×{logo.height} · {(logo.size / 1024).toFixed(0)} KB
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await onSetDefaultLogo(logo.id);
                          await onUpdateSharedConfig({
                            ...sharedConfig,
                            selectedLogoId: logo.id,
                          });
                          showNotice(`Đã chọn "${logo.name}" làm logo mặc định.`);
                        }}
                        className={`flex-1 min-h-[34px] px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                          isSelected
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#1B1E25] hover:bg-[#252A34] text-[#E5E7EB]'
                        }`}
                      >
                        <Star className="w-3.5 h-3.5" />
                        <span>{isSelected ? 'Đang dùng mặc định' : 'Đặt mặc định'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteLogo(logo.id)}
                        title="Xóa logo"
                        className="min-h-[34px] min-w-[34px] rounded-lg bg-[#1B1E25] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Watermark Default Position & Size */}
          <div className="pt-3 border-t border-white/10 space-y-3">
            <div className="text-xs font-semibold text-[#F5F5F7]">
              Vị trí & Kích thước Logo Watermark mặc định
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[
                { label: 'Trên-Trái', x: 14, y: 11 },
                { label: 'Trên-Phải', x: 86, y: 11 },
                { label: 'Dưới-Trái', x: 14, y: 88 },
                { label: 'Dưới-Phải', x: 86, y: 88 },
              ].map((preset) => {
                const active =
                  Math.abs(sharedConfig.watermarkDefaultX - preset.x) < 2 &&
                  Math.abs(sharedConfig.watermarkDefaultY - preset.y) < 2;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      onUpdateSharedConfig({
                        ...sharedConfig,
                        watermarkDefaultX: preset.x,
                        watermarkDefaultY: preset.y,
                      })
                    }
                    className={`min-h-[36px] px-2 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      active
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#111317] border-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                  <span>Kích thước logo</span>
                  <span className="font-mono-tabular">
                    {sharedConfig.watermarkDefaultScale}%
                  </span>
                </div>
                <input
                  type="range"
                  min={8}
                  max={36}
                  value={sharedConfig.watermarkDefaultScale}
                  onChange={(e) =>
                    onUpdateSharedConfig({
                      ...sharedConfig,
                      watermarkDefaultScale: Number(e.target.value),
                    })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                  <span>Độ rõ (Watermark)</span>
                  <span className="font-mono-tabular">
                    {Math.round(sharedConfig.watermarkDefaultOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1}
                  step={0.05}
                  value={sharedConfig.watermarkDefaultOpacity}
                  onChange={(e) =>
                    onUpdateSharedConfig({
                      ...sharedConfig,
                      watermarkDefaultOpacity: parseFloat(e.target.value),
                    })
                  }
                  className="studio-slider w-full"
                />
              </label>
            </div>
          </div>
        </section>

        {/* Right: Shared Intro / Outro Admin Settings */}
        <section className="lg:col-span-6 rounded-2xl bg-[#14161B] border border-white/10 p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-display font-bold text-[#F5F5F7] flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#D4A359]" />
                <span>Cấu hình Intro & Outro Dùng Chung</span>
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                Quản trị viên chỉnh một lần để tự động đồng bộ thông tin thương hiệu cho tất cả các mẫu video.
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0" />
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-[11px] text-[#9CA3AF] block mb-1">Tên doanh nghiệp</span>
              <input
                type="text"
                value={sharedConfig.companyName}
                onChange={(e) =>
                  onUpdateSharedConfig({ ...sharedConfig, companyName: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              />
            </label>

            <label className="block">
              <span className="text-[11px] text-[#9CA3AF] block mb-1">Thông điệp Intro</span>
              <input
                type="text"
                value={sharedConfig.tagline}
                onChange={(e) =>
                  onUpdateSharedConfig({ ...sharedConfig, tagline: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              />
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block">
                <span className="text-[11px] text-[#9CA3AF] block mb-1">Website (Outro)</span>
                <input
                  type="text"
                  value={sharedConfig.website}
                  onChange={(e) =>
                    onUpdateSharedConfig({ ...sharedConfig, website: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                />
              </label>

              <label className="block">
                <span className="text-[11px] text-[#9CA3AF] block mb-1">Hotline (Outro)</span>
                <input
                  type="text"
                  value={sharedConfig.hotline}
                  onChange={(e) =>
                    onUpdateSharedConfig({ ...sharedConfig, hotline: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                  <span>Thời lượng Intro (3–5s)</span>
                  <span className="font-mono-tabular">{sharedConfig.introDuration.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min={3}
                  max={5}
                  step={0.5}
                  value={sharedConfig.introDuration}
                  onChange={(e) =>
                    onUpdateSharedConfig({
                      ...sharedConfig,
                      introDuration: parseFloat(e.target.value),
                    })
                  }
                  className="studio-slider w-full"
                />
              </label>

              <label className="block">
                <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                  <span>Thời lượng Outro (4–6s)</span>
                  <span className="font-mono-tabular">{sharedConfig.outroDuration.toFixed(1)}s</span>
                </div>
                <input
                  type="range"
                  min={4}
                  max={6}
                  step={0.5}
                  value={sharedConfig.outroDuration}
                  onChange={(e) =>
                    onUpdateSharedConfig({
                      ...sharedConfig,
                      outroDuration: parseFloat(e.target.value),
                    })
                  }
                  className="studio-slider w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3 pt-1">
              <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs">
                <span className="text-[#9CA3AF] flex items-center gap-1.5">
                  <Palette className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Nền Intro/Outro</span>
                </span>
                <input
                  type="color"
                  value={sharedConfig.backgroundColor}
                  onChange={(e) =>
                    onUpdateSharedConfig({
                      ...sharedConfig,
                      backgroundColor: e.target.value,
                    })
                  }
                  className="w-7 h-7 rounded bg-transparent border-0 cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs">
                <span className="text-[#9CA3AF]">Màu nhấn vàng gỗ</span>
                <input
                  type="color"
                  value={sharedConfig.accentColor}
                  onChange={(e) =>
                    onUpdateSharedConfig({
                      ...sharedConfig,
                      accentColor: e.target.value,
                    })
                  }
                  className="w-7 h-7 rounded bg-transparent border-0 cursor-pointer"
                />
              </label>
            </div>

            <div className="rounded-xl bg-[#111317] border border-white/8 p-3 text-[11px] text-[#9CA3AF] flex items-center gap-2">
              <Music className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Nhạc nền mặc định Thiện Linh được tích hợp sẵn cho mọi Template và có thể thay bằng tệp MP3/WAV riêng trong từng mẫu.
              </span>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
