import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, Check, Layers, Shuffle, SlidersHorizontal, X } from 'lucide-react';
import type { EditingProfile, SupportedProfileAspectRatio } from '../profile-system/types';
import { AspectRatio } from '../types/studio';
import { evaluateSuperBatchFeasibility } from './superPlannerEngine';
import { SuperAssetRecord, SuperEditorBatchConfig } from './types';

export type QuickProfilePickMode = 'random_all' | 'random_selected' | 'round_robin_selected';

export interface QuickSetupConfirmPayload {
  videoCount: number;
  profileMode: 'auto' | 'manual';
  editingProfilePickMode: QuickProfilePickMode;
  selectedEditingProfileIds: string[];
  runtimeAspectRatioOverrides: Partial<Record<AspectRatio, boolean>>;
  aspectRatio: AspectRatio;
}

interface ProCutQuickSetupModalProps {
  isOpen: boolean;
  config: SuperEditorBatchConfig;
  assets: SuperAssetRecord[];
  editingProfiles: EditingProfile[];
  onClose: () => void;
  onConfirm: (payload: QuickSetupConfirmPayload) => void;
}

const ASPECT_RATIO_CHOICES: Array<{
  ratio: SupportedProfileAspectRatio;
  title: string;
  subtitle: string;
}> = [
  { ratio: '9:16', title: '9:16 Dọc', subtitle: 'TikTok · Reels · Shorts' },
  { ratio: '16:9', title: '16:9 Ngang', subtitle: 'YouTube · Màn hình ngang' },
  { ratio: '4:5', title: '4:5 Feed', subtitle: 'Facebook · Instagram Feed' },
];

const PICK_MODE_CHOICES: Array<{
  id: QuickProfilePickMode;
  label: string;
  description: string;
  isDefault?: boolean;
}> = [
  {
    id: 'random_all',
    label: 'Ngẫu nhiên không lặp lại trong kho',
    description: 'Tự động bốc ngẫu nhiên các Profile đang bật trong kho cho từng video, không lặp lại khi kho còn mẫu.',
    isDefault: true,
  },
  {
    id: 'random_selected',
    label: 'Ngẫu nhiên theo nhóm tự chọn',
    description: 'Chọn danh sách Profile muốn dùng bên dưới, hệ thống phối ngẫu nhiên không lặp lại trong nhóm đó.',
  },
  {
    id: 'round_robin_selected',
    label: 'Xoay vòng theo thứ tự',
    description: 'Áp dụng tuần tự từng Profile đã chọn theo đúng thứ tự từ trên xuống.',
  },
];

function renderRatioGlyph(ratio: SupportedProfileAspectRatio) {
  if (ratio === '9:16') {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="7" y="3" width="10" height="18" rx="2" />
      </svg>
    );
  }
  if (ratio === '16:9') {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        <rect x="3" y="6.5" width="18" height="11" rx="2" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="6" y="4" width="12" height="15" rx="2" />
    </svg>
  );
}

export const ProCutQuickSetupModal: React.FC<ProCutQuickSetupModalProps> = ({
  isOpen,
  config,
  assets,
  editingProfiles,
  onClose,
  onConfirm,
}) => {
  const activeProfiles = useMemo(
    () => editingProfiles.filter((p) => p.active),
    [editingProfiles]
  );

  const [videoCount, setVideoCount] = useState<number>(5);
  const [pickMode, setPickMode] = useState<QuickProfilePickMode>('random_all');
  const [selectedProfileIds, setSelectedProfileIds] = useState<string[]>([]);
  const [selectedRatios, setSelectedRatios] = useState<SupportedProfileAspectRatio[]>(['9:16']);

  useEffect(() => {
    if (!isOpen) return;

    setVideoCount(Math.max(1, Math.min(30, Math.round(config.videoCount || 5))));

    const initialPickMode: QuickProfilePickMode =
      config.editingProfilePickMode ||
      (config.profileMode === 'manual' && (config.selectedEditingProfileIds ?? []).length > 0
        ? 'round_robin_selected'
        : 'random_all');
    setPickMode(initialPickMode);

    const activeIds = new Set(activeProfiles.map((p) => p.id));
    const existingSelected = (config.selectedEditingProfileIds ?? []).filter((id) =>
      activeIds.has(id)
    );
    setSelectedProfileIds(
      existingSelected.length > 0 ? existingSelected : activeProfiles.map((p) => p.id)
    );

    const overrides = config.runtimeAspectRatioOverrides;
    if (overrides) {
      const enabled = (['9:16', '16:9', '4:5'] as SupportedProfileAspectRatio[]).filter((r) =>
        Boolean(overrides[r])
      );
      setSelectedRatios(enabled.length > 0 ? enabled : ['9:16']);
    } else {
      setSelectedRatios(['9:16']);
    }
  }, [
    isOpen,
    config.videoCount,
    config.editingProfilePickMode,
    config.profileMode,
    config.selectedEditingProfileIds,
    config.runtimeAspectRatioOverrides,
    activeProfiles,
  ]);

  const draftConfig = useMemo<SuperEditorBatchConfig>(() => {
    const runtimeAspectRatioOverrides: Partial<Record<AspectRatio, boolean>> = {
      '9:16': selectedRatios.includes('9:16'),
      '16:9': selectedRatios.includes('16:9'),
      '4:5': selectedRatios.includes('4:5'),
      '1:1': false,
    };
    return {
      ...config,
      videoCount,
      profileMode: pickMode === 'random_all' ? 'auto' : 'manual',
      editingProfilePickMode: pickMode,
      selectedEditingProfileIds: selectedProfileIds,
      runtimeAspectRatioOverrides,
      aspectRatio: selectedRatios[0] ?? '9:16',
    };
  }, [config, videoCount, pickMode, selectedProfileIds, selectedRatios]);

  const feasibility = useMemo(
    () =>
      evaluateSuperBatchFeasibility({
        assets,
        editingProfiles,
        config: draftConfig,
        requestedCount: videoCount,
      }),
    [assets, editingProfiles, draftConfig, videoCount]
  );

  if (!isOpen) return null;

  const toggleRatio = (ratio: SupportedProfileAspectRatio) => {
    setSelectedRatios((prev) => {
      if (prev.includes(ratio)) {
        if (prev.length <= 1) return prev;
        return prev.filter((r) => r !== ratio);
      }
      const order: SupportedProfileAspectRatio[] = ['9:16', '16:9', '4:5'];
      return order.filter((r) => r === ratio || prev.includes(r));
    });
  };

  const toggleProfileId = (profileId: string) => {
    setSelectedProfileIds((prev) => {
      if (prev.includes(profileId)) {
        if (prev.length <= 1) return prev;
        return prev.filter((id) => id !== profileId);
      }
      return [...prev, profileId];
    });
  };

  const handleConfirm = () => {
    const safeCount = Math.max(1, Math.min(30, Math.round(videoCount || 1)));
    const safeRatios: SupportedProfileAspectRatio[] =
      selectedRatios.length > 0 ? selectedRatios : ['9:16'];
    const runtimeAspectRatioOverrides: Partial<Record<AspectRatio, boolean>> = {
      '9:16': safeRatios.includes('9:16'),
      '16:9': safeRatios.includes('16:9'),
      '4:5': safeRatios.includes('4:5'),
      '1:1': false,
    };
    const safeSelectedProfiles =
      pickMode === 'random_all'
        ? selectedProfileIds
        : selectedProfileIds.length > 0
        ? selectedProfileIds
        : activeProfiles.slice(0, 1).map((p) => p.id);

    onConfirm({
      videoCount: safeCount,
      profileMode: pickMode === 'random_all' ? 'auto' : 'manual',
      editingProfilePickMode: pickMode,
      selectedEditingProfileIds: safeSelectedProfiles,
      runtimeAspectRatioOverrides,
      aspectRatio: safeRatios.includes('9:16') ? '9:16' : safeRatios[0],
    });
  };

  return (
    <div
      className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pro-cut-quick-setup-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl bg-[#14171F] border border-white/[0.12] shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#D4A359] shrink-0" />
              <h2
                id="pro-cut-quick-setup-title"
                className="text-base font-bold text-[#F5F5F7]"
              >
                Thiết lập nhanh Pro Cut
              </h2>
            </div>
            <p className="text-xs text-[#9CA3AF]">
              Chọn nhanh số lượng video, cách phối Profile và tỷ lệ khung hình trước khi sang Phòng Biên Tập Batch.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng thiết lập nhanh"
            className="w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* 1. Video Count */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#F5F5F7]">
                1. Số lượng video đầu ra
              </span>
              <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                Kho hiện có {feasibility.totalPoolCount} clip · {feasibility.totalPoolSeconds.toFixed(1)}s
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-[#0B0C0E] border border-white/[0.08] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setVideoCount((v) => Math.max(1, v - 1))}
                    aria-label="Giảm số lượng video"
                    className="w-9 h-9 rounded-lg bg-[#161922] hover:bg-white/[0.1] border border-white/[0.1] text-sm font-bold text-[#F5F5F7] cursor-pointer"
                  >
                    −
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={videoCount}
                    onChange={(e) =>
                      setVideoCount(Math.max(1, Math.min(30, Number(e.target.value) || 1)))
                    }
                    aria-label="Số lượng video đầu ra"
                    className="w-16 h-9 text-center rounded-lg bg-[#14171F] border border-[#D4A359]/45 font-mono-tabular text-sm font-bold text-[#E4B872] focus:outline-none focus:border-[#D4A359]"
                  />
                  <button
                    type="button"
                    onClick={() => setVideoCount((v) => Math.min(30, v + 1))}
                    aria-label="Tăng số lượng video"
                    className="w-9 h-9 rounded-lg bg-[#161922] hover:bg-white/[0.1] border border-white/[0.1] text-sm font-bold text-[#F5F5F7] cursor-pointer"
                  >
                    +
                  </button>
                  <span className="ml-1 text-xs text-[#9CA3AF]">video (1–30)</span>
                </div>

                <div className="flex items-center gap-1.5">
                  {[1, 5, 10, 15, 20, 30].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setVideoCount(preset)}
                      className={`h-8 px-2.5 rounded-lg font-mono-tabular text-xs cursor-pointer transition-colors ${
                        videoCount === preset
                          ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                          : 'bg-[#14171F] text-[#D1D5DB] border border-white/[0.08] hover:border-white/[0.2]'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {!feasibility.isFeasible && feasibility.shortageReason && (
                <div className="pt-2 border-t border-white/[0.06] flex items-center justify-between gap-2 text-[11px] text-amber-200">
                  <span>{feasibility.shortageReason}</span>
                  {feasibility.maxCreatableVideos > 0 &&
                    feasibility.maxCreatableVideos < videoCount && (
                      <button
                        type="button"
                        onClick={() => setVideoCount(feasibility.maxCreatableVideos)}
                        className="px-2.5 py-1 rounded-md bg-amber-400 text-[#0B0C0E] font-semibold text-[11px] shrink-0 cursor-pointer whitespace-nowrap"
                      >
                        Đặt {feasibility.maxCreatableVideos} video
                      </button>
                    )}
                </div>
              )}
            </div>
          </section>

          {/* 2. Profile Mixing Mode */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#F5F5F7]">
                2. Cách phối các Profile dựng video
              </span>
              <span className="font-mono-tabular text-[11px] text-[#E4B872]">
                {activeProfiles.length} Profile khả dụng
              </span>
            </div>

            <div className="space-y-2">
              {PICK_MODE_CHOICES.map((opt) => {
                const active = pickMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPickMode(opt.id)}
                    className={`w-full p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-3 ${
                      active
                        ? 'bg-[#191E2A] border-[#D4A359]/70'
                        : 'bg-[#0B0C0E] border-white/[0.08] hover:border-white/[0.18]'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        active
                          ? 'border-[#D4A359] bg-[#D4A359] text-[#0B0C0E]'
                          : 'border-white/25'
                      }`}
                    >
                      {active && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#F5F5F7]">
                          {opt.label}
                        </span>
                        {opt.isDefault && (
                          <span className="text-[11px] text-[#E4B872]">· Mặc định</span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                        {opt.description}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>

            {pickMode !== 'random_all' && activeProfiles.length > 0 && (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/[0.08] space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-medium text-[#D1D5DB] inline-flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Chọn Profile áp dụng ({selectedProfileIds.length}/{activeProfiles.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedProfileIds(activeProfiles.map((p) => p.id))}
                    className="text-[#E4B872] hover:underline cursor-pointer"
                  >
                    Chọn tất cả
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                  {activeProfiles.map((prof) => {
                    const checked = selectedProfileIds.includes(prof.id);
                    const durText =
                      prof.duration.mode === 'fixed'
                        ? `${prof.duration.fixedSec}s`
                        : `${prof.duration.minSec}–${prof.duration.maxSec}s`;
                    return (
                      <button
                        key={prof.id}
                        type="button"
                        onClick={() => toggleProfileId(prof.id)}
                        className={`p-2 rounded-lg border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          checked
                            ? 'bg-[#171B24] border-[#D4A359]/60 text-white'
                            : 'bg-[#12151C] border-white/[0.07] text-[#9CA3AF] hover:border-white/[0.16]'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2 min-w-0">
                          <span
                            className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                                : 'border-white/25'
                            }`}
                          >
                            {checked && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                          </span>
                          <span className="truncate text-[11px] font-medium">{prof.name}</span>
                        </span>
                        <span className="font-mono-tabular text-[10px] text-[#E4B872] shrink-0">
                          {durText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 3. Aspect Ratios */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold text-[#F5F5F7]">
                3. Tỷ lệ khung hình ({selectedRatios.length}/3 đang chọn)
              </span>
              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => setSelectedRatios(['9:16', '16:9', '4:5'])}
                  className="text-[#E4B872] hover:underline cursor-pointer"
                >
                  Chọn cả 3 tỷ lệ
                </button>
                <span className="text-[#4B5563]" aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => setSelectedRatios(['9:16'])}
                  className="text-[#9CA3AF] hover:text-white cursor-pointer"
                >
                  Mặc định 9:16
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {ASPECT_RATIO_CHOICES.map((item) => {
                const active = selectedRatios.includes(item.ratio);
                return (
                  <button
                    key={item.ratio}
                    type="button"
                    onClick={() => toggleRatio(item.ratio)}
                    aria-pressed={active}
                    className={`p-3 rounded-xl border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                      active
                        ? 'bg-[#191E2A] border-[#D4A359] text-[#F5F5F7]'
                        : 'bg-[#0B0C0E] border-white/[0.08] text-[#9CA3AF] hover:border-white/[0.2] hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={active ? 'text-[#D4A359]' : 'text-[#6B7280]'}>
                        {renderRatioGlyph(item.ratio)}
                      </span>
                      <div className="min-w-0">
                        <div className="text-xs font-semibold font-mono-tabular truncate">
                          {item.title}
                        </div>
                        <div className="text-[10.5px] text-[#9CA3AF] truncate">
                          {item.subtitle}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        active
                          ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                          : 'border-white/25'
                      }`}
                    >
                      {active && <Check className="w-2.5 h-2.5" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#101218] flex items-center justify-between gap-3 shrink-0">
          <div className="hidden sm:flex items-center gap-1.5 text-[11px] text-[#9CA3AF] font-mono-tabular">
            <Shuffle className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>
              {videoCount} video · {selectedRatios.join(' / ')}
            </span>
          </div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-[#E5E7EB] cursor-pointer transition-colors"
            >
              Quay lại
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="h-9 px-5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <span>Next</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
