import React, { useRef, useState } from 'react';
import {
  Award,
  Check,
  Film,
  ImagePlus,
  LayoutTemplate,
  Sparkles,
  Type,
} from 'lucide-react';
import {
  BrandKitConfig,
  BrandTitleTemplate,
  MediaAsset,
  OverlayClip,
  TextClip,
  TimelineClip,
} from '../types/studio';
import {
  buildIntroClips,
  buildOutroClips,
  ensureBrandLogoMedia,
} from './brandKitDefaults';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { generateId, getProjectDuration, roundTime } from '../utils/timecode';

interface BrandKitPanelProps {
  brandKit: BrandKitConfig;
  onUpdateBrandKit: (next: BrandKitConfig) => void;
  media: MediaAsset[];
  clips: TimelineClip[];
  playheadTime: number;
  onAddMediaAssets: (assets: MediaAsset[]) => void;
  onApplyTemplateClips: (newClips: TimelineClip[], extraMedia?: MediaAsset[]) => void;
  onAddTextPreset: (preset: BrandTitleTemplate) => void;
  onShiftAllClipsBy?: (deltaSeconds: number, prefixClips: TimelineClip[], extraMedia?: MediaAsset[]) => void;
}

export const BrandKitPanel: React.FC<BrandKitPanelProps> = ({
  brandKit,
  onUpdateBrandKit,
  media,
  clips,
  playheadTime,
  onAddMediaAssets,
  onApplyTemplateClips,
  onAddTextPreset,
}) => {
  const logoInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [copiedHex, setCopiedHex] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const activeLogo = media.find((m) => m.id === brandKit.logoMediaId) ||
    media.find((m) => m.isBrandAsset && m.type === 'image');

  const showToast = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2600);
  };

  const handleUploadBrandLogo = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    try {
      const asset = await createMediaAssetFromFile(file, true);
      onAddMediaAssets([asset]);
      onUpdateBrandKit({ ...brandKit, logoMediaId: asset.id });
      showToast('Đã cập nhật logo thương hiệu Thiện Linh.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể tải logo.');
    } finally {
      setBusy(false);
    }
  };

  const handleInsertWatermark = async (fullDuration: boolean) => {
    setBusy(true);
    try {
      const logoAsset = await ensureBrandLogoMedia(media, brandKit.logoMediaId);
      const extra = media.some((m) => m.id === logoAsset.id) ? [] : [logoAsset];
      if (!brandKit.logoMediaId) {
        onUpdateBrandKit({ ...brandKit, logoMediaId: logoAsset.id });
      }
      const projDur = getProjectDuration(clips);
      const start = fullDuration ? 0 : roundTime(playheadTime);
      const dur = fullDuration ? Math.max(5, projDur || 10) : 5;

      const overlay: OverlayClip = {
        id: generateId('oclip'),
        trackId: 'track_overlay',
        type: 'overlay',
        name: 'Logo Thiện Linh',
        mediaId: logoAsset.id,
        startTime: start,
        duration: dur,
        inPoint: 0,
        outPoint: dur,
        x: 84,
        y: 11,
        scale: 22,
        opacity: 0.92,
        fadeIn: 0.25,
        fadeOut: 0.25,
        keepFullDuration: fullDuration,
      };
      onApplyTemplateClips([overlay], extra);
      showToast(fullDuration ? 'Đã chèn logo xuyên suốt video.' : 'Đã chèn logo tại Playhead.');
    } finally {
      setBusy(false);
    }
  };

  const handleInsertIntro = async () => {
    setBusy(true);
    try {
      const logoAsset = await ensureBrandLogoMedia(media, brandKit.logoMediaId);
      const extra = media.some((m) => m.id === logoAsset.id) ? [] : [logoAsset];
      const videoEnd = clips
        .filter((c) => c.type === 'video')
        .reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);

      // Insert at 0 if empty, else append at video end or let user reposition
      const startAt = videoEnd === 0 ? 0 : roundTime(videoEnd);
      const introClips = buildIntroClips(brandKit, logoAsset, startAt);
      onApplyTemplateClips(introClips, extra);
      showToast('Đã chèn mẫu Intro Thiện Linh vào Timeline.');
    } finally {
      setBusy(false);
    }
  };

  const handleInsertOutro = async () => {
    setBusy(true);
    try {
      const logoAsset = await ensureBrandLogoMedia(media, brandKit.logoMediaId);
      const extra = media.some((m) => m.id === logoAsset.id) ? [] : [logoAsset];
      const videoEnd = clips
        .filter((c) => c.type === 'video')
        .reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
      const outroClips = buildOutroClips(brandKit, logoAsset, roundTime(videoEnd));
      onApplyTemplateClips(outroClips, extra);
      showToast('Đã chèn mẫu Outro thông tin công ty vào cuối video.');
    } finally {
      setBusy(false);
    }
  };

  const handleApplyProductShowcaseTemplate = async () => {
    setBusy(true);
    try {
      const logoAsset = await ensureBrandLogoMedia(media, brandKit.logoMediaId);
      const extra = media.some((m) => m.id === logoAsset.id) ? [] : [logoAsset];
      const videoClips = clips.filter((c) => c.type === 'video');
      const hasVideo = videoClips.length > 0;
      const startBase = hasVideo
        ? videoClips.reduce((m, c) => Math.max(m, c.startTime + c.duration), 0)
        : 0;

      const intro = buildIntroClips(brandKit, logoAsset, hasVideo ? 0 : 0);
      // If user already has video, attach product info card + outro cleanly without overlapping existing video
      if (hasVideo) {
        const firstVideoStart = Math.min(...videoClips.map((v) => v.startTime));
        const infoText: TextClip = {
          id: generateId('tclip'),
          trackId: 'track_text',
          type: 'text',
          name: 'Thông số sản phẩm',
          startTime: roundTime(firstVideoStart + 0.5),
          duration: Math.max(3, Math.min(5, startBase - firstVideoStart)),
          inPoint: 0,
          outPoint: 4,
          text: 'Ván ép phủ phim Thiện Linh · Keo E0 · Độ ẩm < 12%',
          presetId: 'product_info',
          fontFamily: 'Be Vietnam Pro',
          fontSize: 34,
          fontWeight: '600',
          color: '#F5F5F7',
          textAlign: 'center',
          x: 50,
          y: 83,
          maxWidthPercent: 84,
          backgroundColor: '#0B0C0E',
          backgroundOpacity: 0,
          opacity: 1,
          fadeIn: 0,
          fadeOut: 0.3,
        };
        const watermark: OverlayClip = {
          id: generateId('oclip'),
          trackId: 'track_overlay',
          type: 'overlay',
          name: 'Logo góc phải',
          mediaId: logoAsset.id,
          startTime: roundTime(firstVideoStart),
          duration: Math.max(3, roundTime(startBase - firstVideoStart)),
          inPoint: 0,
          outPoint: Math.max(3, roundTime(startBase - firstVideoStart)),
          x: 85,
          y: 11,
          scale: 20,
          opacity: 0.92,
          fadeIn: 0.25,
          fadeOut: 0.25,
        };
        const outro = buildOutroClips(brandKit, logoAsset, roundTime(startBase));
        onApplyTemplateClips([watermark, infoText, ...outro], extra);
        showToast('Đã áp dụng bộ lớp Giới thiệu sản phẩm + Outro cho video hiện tại.');
      } else {
        const outro = buildOutroClips(brandKit, logoAsset, 3.0);
        onApplyTemplateClips([...intro, ...outro], extra);
        showToast('Đã tạo khung Intro & Outro mẫu. Hãy thêm video sản phẩm vào giữa.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col h-full overflow-y-auto px-3.5 py-3 space-y-5 text-sm">
      {feedback && (
        <div className="px-3 py-2 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/40 text-[#E8C587] text-xs flex items-center gap-2">
          <Check className="w-3.5 h-3.5 shrink-0" />
          <span>{feedback}</span>
        </div>
      )}

      {/* Company Logo Section */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold text-[#9CA3AF] tracking-wide">
            Logo Thiện Linh Plywood
          </h3>
          <button
            type="button"
            onClick={() => logoInputRef.current?.click()}
            disabled={busy}
            className="text-xs text-[#D4A359] hover:text-[#E2B874] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <ImagePlus className="w-3.5 h-3.5" />
            Thay logo PNG
          </button>
          <input
            ref={logoInputRef}
            type="file"
            accept="image/png,image/webp,image/svg+xml,image/jpeg"
            onChange={handleUploadBrandLogo}
            className="hidden"
          />
        </div>

        <div className="rounded-xl border border-white/10 bg-[#111317] p-3 flex flex-col gap-3">
          <div className="h-16 rounded-lg bg-[linear-gradient(45deg,#181A20_25%,transparent_25%),linear-gradient(-45deg,#181A20_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#181A20_75%),linear-gradient(-45deg,transparent_75%,#181A20_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] flex items-center justify-center p-2 overflow-hidden">
            {activeLogo?.objectUrl ? (
              <img
                src={activeLogo.objectUrl}
                alt="Logo Thiện Linh"
                className="max-h-full max-w-full object-contain"
              />
            ) : (
              <div className="flex items-center gap-2 text-xs text-[#D4A359] font-semibold">
                <Award className="w-4 h-4" />
                <span>Logo Thiện Linh mặc định (PNG sẵn sàng)</span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => handleInsertWatermark(false)}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#232730] hover:bg-[#2C313D] text-xs font-medium text-[#F5F5F7] transition-colors cursor-pointer whitespace-nowrap"
            >
              Chèn tại Playhead
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => handleInsertWatermark(true)}
              className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/35 text-xs font-medium text-[#E8C587] transition-colors cursor-pointer whitespace-nowrap"
            >
              Xuyên suốt video
            </button>
          </div>
        </div>
      </section>

      {/* Brand Templates */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-[#9CA3AF] tracking-wide">
          Mẫu dựng video nhanh
        </h3>
        <div className="space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleApplyProductShowcaseTemplate}
            className="w-full text-left p-3 rounded-xl border border-[#D4A359]/30 bg-[#D4A359]/10 hover:bg-[#D4A359]/15 transition-colors cursor-pointer group"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[#E8C587] flex items-center gap-1.5">
                <LayoutTemplate className="w-3.5 h-3.5" />
                Mẫu giới thiệu sản phẩm
              </span>
              <span className="text-[11px] text-[#D4A359]">Áp dụng</span>
            </div>
            <p className="text-[11px] text-[#9CA3AF] mt-1 leading-relaxed">
              Chèn Logo góc, thông số ván ép và Outro thông tin công ty Thiện Linh.
            </p>
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleInsertIntro}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-white/10 bg-[#1B1E25] hover:bg-[#232730] text-xs font-medium text-[#F5F5F7] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 text-[#D4A359]" />
              Chèn Intro
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleInsertOutro}
              className="min-h-[40px] px-3 py-2 rounded-xl border border-white/10 bg-[#1B1E25] hover:bg-[#232730] text-xs font-medium text-[#F5F5F7] flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
              Chèn Outro
            </button>
          </div>
        </div>
      </section>

      {/* Title Presets */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold text-[#9CA3AF] tracking-wide">
          Mẫu chữ chuẩn Thiện Linh
        </h3>
        <div className="space-y-1.5">
          {brandKit.titleTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => onAddTextPreset(tpl)}
              className="w-full text-left px-3 py-2.5 rounded-lg border border-white/8 bg-[#14161B] hover:border-[#D4A359]/45 hover:bg-[#1B1E25] transition-colors cursor-pointer flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-[#F5F5F7] flex items-center gap-1.5">
                  <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                  <span className="truncate">{tpl.label}</span>
                </div>
                <div className="text-[11px] text-[#9CA3AF] truncate mt-0.5">
                  {tpl.sampleText.replace(/\n/g, ' · ')}
                </div>
              </div>
              <span className="text-[11px] text-[#D4A359] shrink-0 font-medium">+ Chèn</span>
            </button>
          ))}
        </div>
      </section>

      {/* Brand Colors & Contact Info */}
      <section className="space-y-2.5 pb-4">
        <h3 className="text-xs font-semibold text-[#9CA3AF] tracking-wide">
          Bảng màu & Thông tin công ty
        </h3>
        <div className="flex flex-wrap gap-2">
          {brandKit.colors.map((c) => (
            <button
              key={c.id}
              type="button"
              title={`${c.name} (${c.hex}) - Nhấn để sao chép`}
              onClick={() => {
                navigator.clipboard?.writeText(c.hex);
                setCopiedHex(c.hex);
                window.setTimeout(() => setCopiedHex(null), 1200);
              }}
              className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#14161B] border border-white/10 hover:border-white/25 text-[11px] cursor-pointer"
            >
              <span
                className="w-3.5 h-3.5 rounded-sm border border-white/20 shrink-0"
                style={{ backgroundColor: c.hex }}
              />
              <span className="font-mono-tabular text-[#E5E7EB]">
                {copiedHex === c.hex ? 'Đã chép' : c.hex}
              </span>
            </button>
          ))}
        </div>

        <div className="space-y-2 pt-1">
          <label className="block">
            <span className="text-[11px] text-[#9CA3AF] block mb-1">Hotline công ty</span>
            <input
              type="text"
              value={brandKit.hotline}
              onChange={(e) => onUpdateBrandKit({ ...brandKit, hotline: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
            />
          </label>
          <label className="block">
            <span className="text-[11px] text-[#9CA3AF] block mb-1">Website</span>
            <input
              type="text"
              value={brandKit.website}
              onChange={(e) => onUpdateBrandKit({ ...brandKit, website: e.target.value })}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
            />
          </label>
        </div>
      </section>
    </div>
  );
};
