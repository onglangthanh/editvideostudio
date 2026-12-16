import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Cloud,
  Film,
  Layers,
  Mic,
  Music,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Upload,
  Wand2,
} from 'lucide-react';
import type { MigratedBatchResourcePreset } from '../profile-system/types';
import type { AspectRatio, MediaAsset } from '../types/studio';
import type { TitleDesignTemplate } from '../types/template';
import type { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import {
  ALL_MIXER_SLOT_KEYS,
  CORE_MIXER_DISTRIBUTION_MODES,
  MIXER_NONE_CHOICE_ID,
  MIXER_SLOT_LABELS,
  RESOURCE_DISTRIBUTION_MODE_LABELS,
  applyBulkAssignmentToVideos,
  buildLockedAssignmentsMap,
  isMultiLayerMixerSlot,
  normalizeBatchResourceMixerConfig,
  rerollSingleSlotAssignments,
  type BatchResourceMixerConfig,
  type MixerLockedAssignmentsMap,
  type MixerMultiLockedAssignmentsMap,
  type MixerResourcePools,
  type MixerResourceSlotKey,
  type MixerSlotDistributionConfig,
  type MultiLayerMixerSlotKey,
  type ResourceDistributionMode,
} from './batchResourceMixer';
import { MixerOverlayVisualSelector } from './MixerOverlayVisualSelector';
import type { SuperCompositionPlanItem } from './types';

export type MixerOverlayCategoryKey =
  | 'title_animation'
  | 'motion_graphic'
  | 'video_overlay'
  | 'image_overlay';

export interface MixerOptionItem {
  choiceId: string;
  label: string;
  sourceTag?: string;
  overlayCategory?: MixerOverlayCategoryKey;
  mediaAsset?: MediaAsset;
  titleTemplate?: TitleDesignTemplate;
  universalTemplate?: UniversalMotionTemplate;
  durationSec?: number;
}

interface BatchResourceMixerPanelProps {
  mixer: BatchResourceMixerConfig;
  lockedAssignments?: MixerLockedAssignmentsMap;
  multiAssignments?: MixerMultiLockedAssignmentsMap;
  plans: SuperCompositionPlanItem[];
  batchCount: number;
  seed: number;
  aspectRatio?: AspectRatio;
  introOptions: MixerOptionItem[];
  outroOptions: MixerOptionItem[];
  lutOptions: MixerOptionItem[];
  musicOptions: MixerOptionItem[];
  titleOptions: MixerOptionItem[];
  motionTitleOptions: MixerOptionItem[];
  overlayOptions: MixerOptionItem[];
  voiceOptions: MixerOptionItem[];
  migratedPresets?: MigratedBatchResourcePreset[];
  onChangeMixer: (next: BatchResourceMixerConfig) => void;
  onChangeLockedAssignments: (
    next: MixerLockedAssignmentsMap,
    nextMulti?: MixerMultiLockedAssignmentsMap
  ) => void;
  onAdvanceSeed?: () => number;
  onApplyMigratedPreset?: (preset: MigratedBatchResourcePreset) => void;
  onOpenDriveForSlot?: (slot: MixerResourceSlotKey) => void;
  onTriggerUploadForSlot?: (slot: MixerResourceSlotKey) => void;
  onUploadOverlayFiles?: (kind: 'video' | 'image', files: FileList) => void;
  onBackToProfileStep?: () => void;
  onConfirmToEditingRoom?: () => void;
}

const SLOT_META: Array<{
  key: MixerResourceSlotKey;
  shortLabel: string;
  label: string;
  icon: React.ReactNode;
}> = [
  { key: 'intro', shortLabel: 'Intro', label: 'Intro', icon: <Film className="w-3.5 h-3.5 text-[#D4A359]" /> },
  { key: 'outro', shortLabel: 'Outro', label: 'Outro', icon: <Film className="w-3.5 h-3.5 text-[#E4B872]" /> },
  { key: 'lut', shortLabel: 'LUT', label: 'LUT Màu', icon: <Palette className="w-3.5 h-3.5 text-amber-400" /> },
  { key: 'music', shortLabel: 'Music', label: 'Nhạc nền (Music)', icon: <Music className="w-3.5 h-3.5 text-emerald-400" /> },
  { key: 'title', shortLabel: 'Title', label: 'Title', icon: <Type className="w-3.5 h-3.5 text-sky-400" /> },
  { key: 'motionTitle', shortLabel: 'Motion Assets', label: 'Motion Assets (Title Animation + Motion Graphic)', icon: <Wand2 className="w-3.5 h-3.5 text-cyan-400" /> },
  { key: 'overlay', shortLabel: 'Overlay', label: 'Overlay', icon: <Layers className="w-3.5 h-3.5 text-violet-400" /> },
  { key: 'voice', shortLabel: 'Voice', label: 'Voice (Giọng đọc)', icon: <Mic className="w-3.5 h-3.5 text-rose-400" /> },
];

export const BatchResourceMixerPanel: React.FC<BatchResourceMixerPanelProps> = ({
  mixer: rawMixer,
  lockedAssignments,
  multiAssignments: rawMultiAssignments,
  plans,
  batchCount,
  seed,
  aspectRatio = '16:9',
  introOptions,
  outroOptions,
  lutOptions,
  musicOptions,
  titleOptions,
  motionTitleOptions,
  overlayOptions,
  voiceOptions,
  migratedPresets = [],
  onChangeMixer,
  onChangeLockedAssignments,
  onAdvanceSeed,
  onApplyMigratedPreset,
  onOpenDriveForSlot,
  onTriggerUploadForSlot,
  onUploadOverlayFiles,
  onBackToProfileStep,
  onConfirmToEditingRoom,
}) => {
  const mixer = useMemo(() => normalizeBatchResourceMixerConfig(rawMixer), [rawMixer]);
  const [activeSlot, setActiveSlot] = useState<MixerResourceSlotKey>('overlay');
  const [selectedVideoIndices, setSelectedVideoIndices] = useState<number[]>([]);
  const [bulkSlot, setBulkSlot] = useState<MixerResourceSlotKey>('overlay');
  const [bulkChoiceId, setBulkChoiceId] = useState<string>('');
  const [pendingConfirmAction, setPendingConfirmAction] = useState<
    null | { kind: 'slot'; slot: MixerResourceSlotKey } | { kind: 'all' }
  >(null);

  const optionsBySlot: Record<MixerResourceSlotKey, MixerOptionItem[]> = useMemo(
    () => ({
      intro: introOptions,
      outro: outroOptions,
      lut: lutOptions,
      music: musicOptions,
      title: titleOptions,
      motionTitle: motionTitleOptions,
      overlay: overlayOptions,
      voice: voiceOptions,
    }),
    [
      introOptions,
      outroOptions,
      lutOptions,
      musicOptions,
      titleOptions,
      motionTitleOptions,
      overlayOptions,
      voiceOptions,
    ]
  );

  const pools: MixerResourcePools = useMemo(
    () => ({
      introIds: introOptions.map((o) => o.choiceId),
      outroIds: outroOptions.map((o) => o.choiceId),
      lutIds: lutOptions.map((o) => o.choiceId),
      musicIds: musicOptions.map((o) => o.choiceId),
      titleIds: titleOptions.map((o) => o.choiceId),
      motionTitleIds: motionTitleOptions.map((o) => o.choiceId),
      overlayIds: overlayOptions.map((o) => o.choiceId),
      voiceIds: voiceOptions.map((o) => o.choiceId),
    }),
    [
      introOptions,
      outroOptions,
      lutOptions,
      musicOptions,
      titleOptions,
      motionTitleOptions,
      overlayOptions,
      voiceOptions,
    ]
  );

  const effectiveCount = Math.max(1, batchCount);

  const evaluation = useMemo(
    () =>
      buildLockedAssignmentsMap({
        mixer,
        pools,
        batchCount: effectiveCount,
        seed,
        existingLocked: lockedAssignments,
        existingMultiLocked: rawMultiAssignments,
        preserveExisting: true,
      }),
    [mixer, pools, effectiveCount, seed, lockedAssignments, rawMultiAssignments]
  );

  // Initialize or resize concrete lockedAssignments cleanly whenever batchCount changes
  useEffect(() => {
    if (effectiveCount <= 0) return;
    const currentCount = lockedAssignments ? Object.keys(lockedAssignments).length : 0;
    if (!lockedAssignments || currentCount !== effectiveCount) {
      onChangeLockedAssignments(evaluation.lockedAssignments, evaluation.multiAssignments);
    }
  }, [
    lockedAssignments,
    effectiveCount,
    evaluation.lockedAssignments,
    evaluation.multiAssignments,
    onChangeLockedAssignments,
  ]);

  // Prune invalid selected row checkboxes if video count shrunk
  useEffect(() => {
    setSelectedVideoIndices((prev) => prev.filter((idx) => idx >= 0 && idx < effectiveCount));
  }, [effectiveCount]);

  const activeAssignments = lockedAssignments ?? evaluation.lockedAssignments;
  const activeMultiAssignments = rawMultiAssignments ?? evaluation.multiAssignments;
  const slotCfg = mixer[activeSlot];
  const slotOptions = optionsBySlot[activeSlot];
  const activeIsMultiLayer = isMultiLayerMixerSlot(activeSlot);

  const recomputeSingleSlot = (nextMixer: BatchResourceMixerConfig, targetSlot: MixerResourceSlotKey, nextSeed = seed) => {
    const res = rerollSingleSlotAssignments({
      mixer: nextMixer,
      slot: targetSlot,
      pools,
      batchCount: effectiveCount,
      seed: nextSeed,
      currentLocked: activeAssignments,
      currentMultiLocked: activeMultiAssignments,
    });
    onChangeLockedAssignments(res.lockedAssignments, res.multiAssignments);
  };

  const updateSlot = (
    updater: (prev: MixerSlotDistributionConfig) => MixerSlotDistributionConfig,
    autoUpdateLockedForSlot = true
  ) => {
    const nextMixer: BatchResourceMixerConfig = {
      ...mixer,
      [activeSlot]: updater(mixer[activeSlot]),
    };
    onChangeMixer(nextMixer);
    if (autoUpdateLockedForSlot) {
      recomputeSingleSlot(nextMixer, activeSlot, seed);
    }
  };

  const totalWeightedAssigned = slotCfg.weightedItems.reduce(
    (s, it) => s + Math.max(0, Math.round(it.count || 0)),
    0
  );
  const activeMismatch = evaluation.mismatches.find((m) => m.slot === activeSlot);

  const handleDistributeWeightedEvenly = () => {
    if (slotCfg.weightedItems.length === 0) return;
    const n = slotCfg.weightedItems.length;
    const base = Math.floor(effectiveCount / n);
    const rem = effectiveCount % n;
    updateSlot((prev) => ({
      ...prev,
      weightedItems: prev.weightedItems
        .map((it, idx) => ({
          ...it,
          count: base + (idx < rem ? 1 : 0),
        }))
        .filter((it) => it.count > 0),
    }));
  };

  const optionLabelMapBySlot = useMemo(() => {
    const map = {} as Record<MixerResourceSlotKey, Map<string, string>>;
    for (const s of ALL_MIXER_SLOT_KEYS) {
      map[s] = new Map(optionsBySlot[s].map((o) => [o.choiceId, o.label]));
    }
    return map;
  }, [optionsBySlot]);

  const handleConfirmReroll = () => {
    if (!pendingConfirmAction) return;
    const nextSeed = onAdvanceSeed ? onAdvanceSeed() : seed + 1;
    if (pendingConfirmAction.kind === 'slot') {
      recomputeSingleSlot(mixer, pendingConfirmAction.slot, nextSeed);
    } else {
      const fresh = buildLockedAssignmentsMap({
        mixer,
        pools,
        batchCount: effectiveCount,
        seed: nextSeed,
        preserveExisting: false,
      });
      onChangeLockedAssignments(fresh.lockedAssignments, fresh.multiAssignments);
    }
    setPendingConfirmAction(null);
  };

  const handleCellOverride = (videoIdx: number, slot: MixerResourceSlotKey, nextChoiceId: string) => {
    const nextLocked: MixerLockedAssignmentsMap = {
      ...activeAssignments,
      [videoIdx]: {
        ...(activeAssignments[videoIdx] ?? {}),
        [slot]: nextChoiceId,
      },
    };
    if (isMultiLayerMixerSlot(slot)) {
      const nextMulti: MixerMultiLockedAssignmentsMap = {
        ...activeMultiAssignments,
        [videoIdx]: {
          ...(activeMultiAssignments[videoIdx] ?? {}),
          [slot]: nextChoiceId ? [nextChoiceId] : [],
        },
      };
      onChangeLockedAssignments(nextLocked, nextMulti);
      return;
    }
    onChangeLockedAssignments(nextLocked, activeMultiAssignments);
  };

  const handleMultiCellLayerChange = (
    videoIdx: number,
    slot: MultiLayerMixerSlotKey,
    layerIdx: number,
    nextChoiceId: string
  ) => {
    const current = [...(activeMultiAssignments[videoIdx]?.[slot] ?? [])];
    if (!nextChoiceId) {
      current.splice(layerIdx, 1);
    } else if (layerIdx >= current.length) {
      current.push(nextChoiceId);
    } else {
      current[layerIdx] = nextChoiceId;
    }
    const cleaned = current.filter(Boolean);
    const nextMulti: MixerMultiLockedAssignmentsMap = {
      ...activeMultiAssignments,
      [videoIdx]: {
        ...(activeMultiAssignments[videoIdx] ?? {}),
        [slot]: cleaned,
      },
    };
    const nextLocked: MixerLockedAssignmentsMap = {
      ...activeAssignments,
      [videoIdx]: {
        ...(activeAssignments[videoIdx] ?? {}),
        [slot]: cleaned[0] || '',
      },
    };
    onChangeLockedAssignments(nextLocked, nextMulti);
  };

  const handleAddLayerToCell = (videoIdx: number, slot: MultiLayerMixerSlotKey) => {
    const firstChoice = optionsBySlot[slot][0]?.choiceId;
    if (!firstChoice) return;
    const current = [...(activeMultiAssignments[videoIdx]?.[slot] ?? [])];
    const nextChoice =
      optionsBySlot[slot].find((o) => !current.includes(o.choiceId))?.choiceId ?? firstChoice;
    const nextList = [...current, nextChoice];
    const nextMulti: MixerMultiLockedAssignmentsMap = {
      ...activeMultiAssignments,
      [videoIdx]: {
        ...(activeMultiAssignments[videoIdx] ?? {}),
        [slot]: nextList,
      },
    };
    const nextLocked: MixerLockedAssignmentsMap = {
      ...activeAssignments,
      [videoIdx]: {
        ...(activeAssignments[videoIdx] ?? {}),
        [slot]: nextList[0] || '',
      },
    };
    onChangeLockedAssignments(nextLocked, nextMulti);
  };

  const handleToggleAllRows = () => {
    if (selectedVideoIndices.length === effectiveCount) {
      setSelectedVideoIndices([]);
    } else {
      setSelectedVideoIndices(Array.from({ length: effectiveCount }, (_, i) => i));
    }
  };

  const handleApplyBulk = () => {
    if (selectedVideoIndices.length === 0) return;
    const nextLocked = applyBulkAssignmentToVideos({
      currentLocked: activeAssignments,
      videoIndices: selectedVideoIndices,
      slot: bulkSlot,
      choiceId: bulkChoiceId,
    });
    let nextMulti = activeMultiAssignments;
    if (isMultiLayerMixerSlot(bulkSlot)) {
      nextMulti = { ...activeMultiAssignments };
      for (const idx of selectedVideoIndices) {
        nextMulti[idx] = {
          ...(nextMulti[idx] ?? {}),
          [bulkSlot]: bulkChoiceId ? [bulkChoiceId] : [],
        };
      }
    }
    // Ensure target slot is marked enabled if assigning non-empty
    if (bulkChoiceId && !mixer[bulkSlot].enabled) {
      onChangeMixer({
        ...mixer,
        [bulkSlot]: { ...mixer[bulkSlot], enabled: true },
      });
    }
    onChangeLockedAssignments(nextLocked, nextMulti);
  };

  const enabledSlots = ALL_MIXER_SLOT_KEYS.filter((k) => mixer[k].enabled);

  return (
    <div className="space-y-4">
      {/* Top Header Banner */}
      <div className="rounded-xl bg-[#101218] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D4A359]" />
              <span>Bước 3 · Batch Resource Mixer (Phân phối Tài nguyên trình bày)</span>
            </div>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Chọn &amp; phân bổ 8 nhóm tài nguyên độc lập cho {effectiveCount} video chính vừa tạo từ Profile. Kết quả được khóa cứng trước khi vào Phòng Biên Tập Batch.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {migratedPresets.length > 0 && onApplyMigratedPreset && (
              <select
                defaultValue=""
                onChange={(e) => {
                  const found = migratedPresets.find((p) => p.id === e.target.value);
                  if (found) onApplyMigratedPreset(found);
                  e.target.value = '';
                }}
                className="h-8 px-2.5 rounded-lg bg-[#14161B] border border-[#D4A359]/40 text-xs text-[#E4B872]"
              >
                <option value="">Nạp gói tài nguyên cũ...</option>
                {migratedPresets.map((p) => (
                  <option key={p.id} value={p.id} className="bg-[#14161B]">
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setPendingConfirmAction({ kind: 'all' })}
              className="h-8 px-3 rounded-lg bg-[#1A1D24] hover:bg-[#232732] border border-white/15 text-xs text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Chạy lại toàn bộ Mixer</span>
            </button>
          </div>
        </div>

        {/* Inline Re-run Confirmation Warning */}
        {pendingConfirmAction && (
          <div className="p-3 rounded-lg bg-amber-950/35 border border-amber-500/45 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-amber-200">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                {pendingConfirmAction.kind === 'all'
                  ? 'Cảnh báo: Chạy lại toàn bộ Mixer sẽ ghi đè mọi tùy chỉnh phân bổ thủ công hiện tại trong bảng!'
                  : `Cảnh báo: Chạy lại nhóm ${MIXER_SLOT_LABELS[pendingConfirmAction.slot]} sẽ ghi đè cột ${MIXER_SLOT_LABELS[pendingConfirmAction.slot]} trong bảng hiện tại!`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPendingConfirmAction(null)}
                className="h-7 px-2.5 rounded bg-white/10 hover:bg-white/15 text-zinc-200 cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={handleConfirmReroll}
                className="h-7 px-3 rounded bg-amber-500 hover:bg-amber-400 text-black font-semibold cursor-pointer"
              >
                Xác nhận ghi đè
              </button>
            </div>
          </div>
        )}

        {/* Blocking Mismatches & Resource Warnings */}
        {(evaluation.mismatches.length > 0 || evaluation.warnings.length > 0) && (
          <div
            className={`p-3 rounded-lg border text-xs space-y-1.5 ${
              evaluation.mismatches.length > 0
                ? 'bg-red-950/30 border-red-500/45 text-red-200'
                : 'bg-amber-950/25 border-amber-500/35 text-amber-200'
            }`}
          >
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {evaluation.mismatches.length > 0
                  ? 'Cần xử lý phần chênh lệch Manual Distribution trước khi xác nhận'
                  : 'Cảnh báo kiểm tra tài nguyên'}
              </span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              {evaluation.warnings.map((w, idx) => (
                <li key={idx}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 8 Independent Resource Channels */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-1.5">
          {SLOT_META.map((s) => {
            const isCurrent = activeSlot === s.key;
            const isEnabled = mixer[s.key].enabled;
            const hasMismatch = evaluation.mismatches.some((m) => m.slot === s.key);
            const poolLen = optionsBySlot[s.key].length;
            return (
              <div
                key={s.key}
                onClick={() => setActiveSlot(s.key)}
                className={`p-2 rounded-lg border cursor-pointer transition-colors ${
                  isCurrent
                    ? 'bg-[#D4A359]/18 border-[#D4A359]'
                    : hasMismatch
                    ? 'bg-red-950/25 border-red-500/45'
                    : isEnabled
                    ? 'bg-[#14161B] border-white/15 hover:border-white/30'
                    : 'bg-[#0B0C0E] border-white/8 opacity-75 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-1 mb-1">
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-white truncate">
                    {s.icon}
                    <span className="truncate">{s.shortLabel}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={isEnabled}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const nextMixer: BatchResourceMixerConfig = {
                        ...mixer,
                        [s.key]: { ...mixer[s.key], enabled: e.target.checked },
                      };
                      onChangeMixer(nextMixer);
                      recomputeSingleSlot(nextMixer, s.key, seed);
                    }}
                    className="accent-[#D4A359] w-3.5 h-3.5 shrink-0 cursor-pointer"
                    title={`Bật/tắt kênh ${s.label}`}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] text-[#9CA3AF]">
                  <span>{poolLen} mẫu</span>
                  <span className={isEnabled ? 'text-emerald-400 font-medium' : 'text-zinc-500'}>
                    {isEnabled ? 'Đang bật' : 'Tắt'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Active Channel Configuration */}
        <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
              <input
                type="checkbox"
                checked={slotCfg.enabled}
                onChange={(e) =>
                  updateSlot((prev) => ({ ...prev, enabled: e.target.checked }))
                }
                className="accent-[#D4A359] w-4 h-4"
              />
              <span>
                Bật kênh {SLOT_META.find((m) => m.key === activeSlot)?.label} ({slotOptions.length} tài nguyên khả dụng)
              </span>
            </label>

            <div className="flex flex-wrap items-center gap-1.5">
              {onOpenDriveForSlot &&
                (['intro', 'outro', 'lut', 'music', 'overlay'] as MixerResourceSlotKey[]).includes(
                  activeSlot
                ) && (
                  <button
                    type="button"
                    onClick={() => onOpenDriveForSlot(activeSlot)}
                    className="h-7 px-2.5 rounded bg-[#14161B] hover:bg-white/10 border border-white/15 text-[11px] text-sky-300 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Cloud className="w-3 h-3" />
                    <span>Drive</span>
                  </button>
                )}
              {onTriggerUploadForSlot &&
                (['intro', 'outro', 'lut', 'music', 'overlay', 'voice'] as MixerResourceSlotKey[]).includes(
                  activeSlot
                ) && (
                  <button
                    type="button"
                    onClick={() => onTriggerUploadForSlot(activeSlot)}
                    className="h-7 px-2.5 rounded bg-[#14161B] hover:bg-white/10 border border-white/15 text-[11px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Tải lên</span>
                  </button>
                )}
              {slotCfg.enabled && (
                <button
                  type="button"
                  onClick={() => setPendingConfirmAction({ kind: 'slot', slot: activeSlot })}
                  className="h-7 px-2.5 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Chạy lại nhóm này</span>
                </button>
              )}
            </div>
          </div>

          {slotCfg.enabled && (
            <>
              {/* Distribution Method Selector */}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-1.5">
                {CORE_MIXER_DISTRIBUTION_MODES.map((m) => {
                  const selected = slotCfg.mode === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => updateSlot((prev) => ({ ...prev, mode: m }))}
                      className={`p-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#F5DFB0]'
                          : 'bg-[#14161B] border-white/10 text-zinc-300 hover:border-white/25'
                      }`}
                    >
                      <div className="text-[11px] font-semibold">
                        {RESOURCE_DISTRIBUTION_MODE_LABELS[m].label}
                      </div>
                      <div className="text-[10px] text-[#9CA3AF] mt-0.5 line-clamp-2">
                        {RESOURCE_DISTRIBUTION_MODE_LABELS[m].description}
                      </div>
                    </button>
                  );
                })}
              </div>

              {slotOptions.length === 0 && activeSlot !== 'overlay' ? (
                <div className="p-3 rounded-lg bg-[#14161B] border border-dashed border-white/15 text-xs text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Kênh {MIXER_SLOT_LABELS[activeSlot]} đang bật nhưng chưa có tài nguyên trong thư viện / Drive / Upload.{' '}
                    {activeSlot === 'voice'
                      ? 'Hãy tải lên file giọng đọc (MP3/WAV) hoặc thêm vào Kho Âm thanh.'
                      : 'Hãy thêm tài nguyên từ Kho Studio, Google Drive hoặc Tải lên.'}
                  </span>
                </div>
              ) : activeSlot === 'overlay' ? (
                <div className="space-y-3">
                  {slotCfg.mode === 'weighted_distribution' && (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 flex-wrap">
                          {activeIsMultiLayer ? (
                            <span className="font-mono-tabular font-semibold text-emerald-400">
                              Đã chọn: {totalWeightedAssigned} lớp · Chia vào {effectiveCount} video
                              {totalWeightedAssigned > 0 &&
                                ` (~${(totalWeightedAssigned / effectiveCount).toFixed(1)} lớp/video · 1 video có thể chứa nhiều lớp)`}
                            </span>
                          ) : (
                            <>
                              <span
                                className={`font-mono-tabular font-semibold ${
                                  totalWeightedAssigned === effectiveCount
                                    ? 'text-emerald-400'
                                    : 'text-red-400'
                                }`}
                              >
                                Đã phân bổ: {totalWeightedAssigned} / {effectiveCount} video
                              </span>
                              {activeMismatch && (
                                <span className="text-[11px] text-red-300">
                                  ({activeMismatch.delta < 0
                                    ? `Còn thiếu ${Math.abs(activeMismatch.delta)} video`
                                    : `Đang dư ${activeMismatch.delta} video`})
                                </span>
                              )}
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slotCfg.shuffleWeightedOrder !== false}
                              onChange={(e) =>
                                updateSlot((prev) => ({
                                  ...prev,
                                  shuffleWeightedOrder: e.target.checked,
                                }))
                              }
                              className="accent-[#D4A359] w-3.5 h-3.5"
                            />
                            <span>Trộn xen kẽ hạn chế trùng liên tiếp</span>
                          </label>
                          {slotCfg.weightedItems.length > 0 &&
                            totalWeightedAssigned !== effectiveCount && (
                              <button
                                type="button"
                                onClick={handleDistributeWeightedEvenly}
                                className="h-7 px-2.5 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[11px] font-semibold text-[#F5DFB0] cursor-pointer"
                              >
                                {activeIsMultiLayer
                                  ? `Đưa về 1 lớp/video (${effectiveCount})`
                                  : `Chia đều (${effectiveCount} video)`}
                              </button>
                            )}
                          {!slotCfg.weightedItems.some((w) => w.choiceId === MIXER_NONE_CHOICE_ID) && (
                            <button
                              type="button"
                              onClick={() => {
                                const remaining = Math.max(0, effectiveCount - totalWeightedAssigned);
                                updateSlot((prev) => ({
                                  ...prev,
                                  weightedItems: [
                                    ...prev.weightedItems,
                                    {
                                      choiceId: MIXER_NONE_CHOICE_ID,
                                      label: 'Không dùng (None)',
                                      count: remaining > 0 ? remaining : 1,
                                    },
                                  ],
                                }));
                              }}
                              className="h-7 px-2.5 rounded bg-[#14161B] hover:bg-white/10 border border-white/15 text-[11px] text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Thêm Không dùng (None)</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {slotCfg.weightedItems.length > 0 && (
                        <div className="space-y-1.5 max-h-44 overflow-y-auto p-2 rounded-lg bg-[#101218] border border-white/10">
                          {slotCfg.weightedItems.map((row, rIdx) => (
                            <div
                              key={`${row.choiceId}_${rIdx}`}
                              className="flex items-center gap-2"
                            >
                              <select
                                value={row.choiceId}
                                onChange={(e) => {
                                  const nextId = e.target.value;
                                  const opt = slotOptions.find((o) => o.choiceId === nextId);
                                  const nextLabel =
                                    nextId === MIXER_NONE_CHOICE_ID
                                      ? 'Không dùng (None)'
                                      : opt?.label;
                                  updateSlot((prev) => ({
                                    ...prev,
                                    weightedItems: prev.weightedItems.map((it, idx) =>
                                      idx === rIdx
                                        ? { ...it, choiceId: nextId, label: nextLabel }
                                        : it
                                    ),
                                  }));
                                }}
                                className="flex-1 min-w-0 h-8 px-2 rounded bg-[#14161B] border border-white/12 text-xs text-white"
                              >
                                <option value={MIXER_NONE_CHOICE_ID} className="bg-[#14161B]">
                                  Không dùng (None)
                                </option>
                                {slotOptions.map((opt) => (
                                  <option key={opt.choiceId} value={opt.choiceId} className="bg-[#14161B]">
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <input
                                type="number"
                                min={0}
                                max={60}
                                value={row.count}
                                onChange={(e) => {
                                  const v = Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0)));
                                  updateSlot((prev) => ({
                                    ...prev,
                                    weightedItems: prev.weightedItems.map((it, idx) =>
                                      idx === rIdx ? { ...it, count: v } : it
                                    ),
                                  }));
                                }}
                                className="w-20 h-8 px-2 rounded bg-[#14161B] border border-white/12 text-xs font-mono-tabular text-white text-center"
                              />
                              <span className="text-[11px] text-[#9CA3AF] shrink-0">video</span>
                              <button
                                type="button"
                                onClick={() =>
                                  updateSlot((prev) => ({
                                    ...prev,
                                    weightedItems: prev.weightedItems.filter((_, idx) => idx !== rIdx),
                                  }))
                                }
                                className="h-8 px-2 rounded bg-[#14161B] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  <MixerOverlayVisualSelector
                    options={slotOptions}
                    mode={slotCfg.mode}
                    aspectRatio={aspectRatio}
                    manualChoiceId={slotCfg.manualChoiceId}
                    poolChoiceIds={slotCfg.poolChoiceIds}
                    weightedItems={slotCfg.weightedItems}
                    batchCount={effectiveCount}
                    onSelectManual={(choiceId) =>
                      updateSlot((prev) => ({
                        ...prev,
                        manualChoiceId: prev.manualChoiceId === choiceId ? '' : choiceId,
                      }))
                    }
                    onTogglePoolChoice={(choiceId) =>
                      updateSlot((prev) => {
                        const exists = prev.poolChoiceIds.includes(choiceId);
                        return {
                          ...prev,
                          poolChoiceIds: exists
                            ? prev.poolChoiceIds.filter((id) => id !== choiceId)
                            : [...prev.poolChoiceIds, choiceId],
                        };
                      })
                    }
                    onSetPoolChoiceIds={(nextIds) =>
                      updateSlot((prev) => ({ ...prev, poolChoiceIds: nextIds }))
                    }
                    onAddOrIncrementWeighted={(item) => {
                      updateSlot((prev) => {
                        const existingIdx = prev.weightedItems.findIndex(
                          (w) => w.choiceId === item.choiceId
                        );
                        if (
                          existingIdx >= 0 &&
                          Math.round(prev.weightedItems[existingIdx].count || 0) > 0
                        ) {
                          return {
                            ...prev,
                            weightedItems: prev.weightedItems.filter(
                              (_, idx) => idx !== existingIdx
                            ),
                          };
                        }
                        const cleanedItems =
                          existingIdx >= 0
                            ? prev.weightedItems.filter((_, idx) => idx !== existingIdx)
                            : prev.weightedItems;
                        return {
                          ...prev,
                          weightedItems: [
                            ...cleanedItems,
                            {
                              choiceId: item.choiceId,
                              label: item.label,
                              count: 1,
                            },
                          ],
                        };
                      });
                    }}
                    onAdjustWeightedCount={(choiceId, delta) => {
                      updateSlot((prev) => {
                        const nextItems = prev.weightedItems
                          .map((it) =>
                            it.choiceId === choiceId
                              ? { ...it, count: Math.max(0, Math.min(60, (it.count || 0) + delta)) }
                              : it
                          )
                          .filter((it) => it.count > 0);
                        return {
                          ...prev,
                          weightedItems: nextItems,
                        };
                      });
                    }}
                    onUploadVideoOverlayFiles={
                      onUploadOverlayFiles
                        ? (files) => onUploadOverlayFiles('video', files)
                        : undefined
                    }
                    onUploadImageOverlayFiles={
                      onUploadOverlayFiles
                        ? (files) => onUploadOverlayFiles('image', files)
                        : undefined
                    }
                  />
                </div>
              ) : slotCfg.mode === 'manual' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={slotCfg.manualChoiceId}
                    onChange={(e) =>
                      updateSlot((prev) => ({ ...prev, manualChoiceId: e.target.value }))
                    }
                    className="flex-1 min-w-[220px] h-8 px-2.5 rounded bg-[#14161B] border border-white/12 text-xs text-white"
                  >
                    <option value="">-- Chọn 1 tài nguyên cố định cho toàn Batch --</option>
                    {slotOptions.map((opt) => (
                      <option key={opt.choiceId} value={opt.choiceId} className="bg-[#14161B]">
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  {activeIsMultiLayer && (
                    <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] bg-[#14161B] border border-white/12 rounded px-2.5 h-8">
                      <span>Số lớp / video:</span>
                      <input
                        type="number"
                        min={1}
                        max={8}
                        value={Math.max(1, Math.min(8, slotCfg.layersPerVideo || 1))}
                        onChange={(e) => {
                          const v = Math.max(1, Math.min(8, Math.round(Number(e.target.value) || 1)));
                          updateSlot((prev) => ({ ...prev, layersPerVideo: v }));
                        }}
                        className="w-12 bg-transparent text-center font-mono-tabular font-semibold text-[#E4B872] outline-none"
                      />
                    </label>
                  )}
                </div>
              ) : slotCfg.mode === 'weighted_distribution' ? (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 flex-wrap">
                      {activeIsMultiLayer ? (
                        <span className="font-mono-tabular font-semibold text-emerald-400">
                          Đã chọn: {totalWeightedAssigned} lớp · Chia vào {effectiveCount} video
                          {totalWeightedAssigned > 0 &&
                            ` (~${(totalWeightedAssigned / effectiveCount).toFixed(1)} lớp/video · 1 video có thể chứa nhiều lớp)`}
                        </span>
                      ) : (
                        <>
                          <span
                            className={`font-mono-tabular font-semibold ${
                              totalWeightedAssigned === effectiveCount
                                ? 'text-emerald-400'
                                : 'text-red-400'
                            }`}
                          >
                            Đã phân bổ: {totalWeightedAssigned} / {effectiveCount} video
                          </span>
                          {activeMismatch && (
                            <span className="text-[11px] text-red-300">
                              ({activeMismatch.delta < 0
                                ? `Còn thiếu ${Math.abs(activeMismatch.delta)} video`
                                : `Đang dư ${activeMismatch.delta} video`})
                            </span>
                          )}
                        </>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={slotCfg.shuffleWeightedOrder !== false}
                          onChange={(e) =>
                            updateSlot((prev) => ({
                              ...prev,
                              shuffleWeightedOrder: e.target.checked,
                            }))
                          }
                          className="accent-[#D4A359] w-3.5 h-3.5"
                        />
                        <span>Trộn xen kẽ hạn chế trùng liên tiếp</span>
                      </label>
                      {slotCfg.weightedItems.length > 0 && totalWeightedAssigned !== effectiveCount && (
                        <button
                          type="button"
                          onClick={handleDistributeWeightedEvenly}
                          className="h-7 px-2.5 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[11px] font-semibold text-[#F5DFB0] cursor-pointer"
                        >
                          Chia đều ({effectiveCount} video)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const used = new Set(slotCfg.weightedItems.map((w) => w.choiceId));
                          const nextOpt =
                            slotOptions.find((o) => !used.has(o.choiceId)) ?? slotOptions[0];
                          if (!nextOpt) return;
                          const remaining = Math.max(0, effectiveCount - totalWeightedAssigned);
                          updateSlot((prev) => ({
                            ...prev,
                            weightedItems: [
                              ...prev.weightedItems,
                              {
                                choiceId: nextOpt.choiceId,
                                label: nextOpt.label,
                                count: remaining > 0 ? remaining : 1,
                              },
                            ],
                          }));
                        }}
                        className="h-7 px-2.5 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[11px] text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Thêm dòng phân bổ</span>
                      </button>
                      {!slotCfg.weightedItems.some((w) => w.choiceId === MIXER_NONE_CHOICE_ID) && (
                        <button
                          type="button"
                          onClick={() => {
                            const remaining = Math.max(0, effectiveCount - totalWeightedAssigned);
                            updateSlot((prev) => ({
                              ...prev,
                              weightedItems: [
                                ...prev.weightedItems,
                                {
                                  choiceId: MIXER_NONE_CHOICE_ID,
                                  label: 'Không dùng (None)',
                                  count: remaining > 0 ? remaining : 1,
                                },
                              ],
                            }));
                          }}
                          className="h-7 px-2.5 rounded bg-[#14161B] hover:bg-white/10 border border-white/15 text-[11px] text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Thêm Không dùng (None)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {slotCfg.weightedItems.length === 0 ? (
                    <div className="p-2.5 rounded bg-[#14161B] border border-dashed border-white/15 text-[11px] text-zinc-400">
                      Chưa có dòng phân bổ nào. Bấm <strong>Thêm dòng phân bổ</strong> để chia chính xác số lượng video dùng từng tài nguyên (tổng phải bằng {effectiveCount} video).
                    </div>
                  ) : (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto">
                      {slotCfg.weightedItems.map((row, rIdx) => (
                        <div
                          key={`${row.choiceId}_${rIdx}`}
                          className="flex items-center gap-2"
                        >
                          <select
                            value={row.choiceId}
                            onChange={(e) => {
                              const nextId = e.target.value;
                              const opt = slotOptions.find((o) => o.choiceId === nextId);
                              const nextLabel =
                                nextId === MIXER_NONE_CHOICE_ID
                                  ? 'Không dùng (None)'
                                  : opt?.label;
                              updateSlot((prev) => ({
                                ...prev,
                                weightedItems: prev.weightedItems.map((it, idx) =>
                                  idx === rIdx
                                    ? { ...it, choiceId: nextId, label: nextLabel }
                                    : it
                                ),
                              }));
                            }}
                            className="flex-1 min-w-0 h-8 px-2 rounded bg-[#14161B] border border-white/12 text-xs text-white"
                          >
                            <option value={MIXER_NONE_CHOICE_ID} className="bg-[#14161B]">
                              Không dùng (None)
                            </option>
                            {slotOptions.map((opt) => (
                              <option key={opt.choiceId} value={opt.choiceId} className="bg-[#14161B]">
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <input
                            type="number"
                            min={0}
                            max={60}
                            value={row.count}
                            onChange={(e) => {
                              const v = Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0)));
                              updateSlot((prev) => ({
                                ...prev,
                                weightedItems: prev.weightedItems.map((it, idx) =>
                                  idx === rIdx ? { ...it, count: v } : it
                                ),
                              }));
                            }}
                            className="w-20 h-8 px-2 rounded bg-[#14161B] border border-white/12 text-xs font-mono-tabular text-white text-center"
                          />
                          <span className="text-[11px] text-[#9CA3AF] shrink-0">video</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateSlot((prev) => ({
                                ...prev,
                                weightedItems: prev.weightedItems.filter((_, idx) => idx !== rIdx),
                              }))
                            }
                            className="h-8 px-2 rounded bg-[#14161B] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                    <span>
                      Chọn các tài nguyên được phép tham gia trộn (để trống = chọn tất cả {slotOptions.length} mẫu):
                    </span>
                    <div className="flex items-center gap-2">
                      {activeIsMultiLayer && (
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] bg-[#14161B] border border-white/12 rounded px-2 h-6">
                          <span>Số lớp / video:</span>
                          <input
                            type="number"
                            min={1}
                            max={8}
                            value={Math.max(1, Math.min(8, slotCfg.layersPerVideo || 1))}
                            onChange={(e) => {
                              const v = Math.max(1, Math.min(8, Math.round(Number(e.target.value) || 1)));
                              updateSlot((prev) => ({ ...prev, layersPerVideo: v }));
                            }}
                            className="w-10 bg-transparent text-center font-mono-tabular font-semibold text-[#E4B872] outline-none"
                          />
                        </label>
                      )}
                      {slotCfg.poolChoiceIds.length > 0 && (
                        <button
                          type="button"
                          onClick={() => updateSlot((prev) => ({ ...prev, poolChoiceIds: [] }))}
                          className="text-[#E4B872] hover:underline cursor-pointer"
                        >
                          Dùng tất cả
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto">
                    {slotOptions.map((opt) => {
                      const checked = slotCfg.poolChoiceIds.includes(opt.choiceId);
                      return (
                        <button
                          key={opt.choiceId}
                          type="button"
                          onClick={() =>
                            updateSlot((prev) => ({
                              ...prev,
                              poolChoiceIds: checked
                                ? prev.poolChoiceIds.filter((id) => id !== opt.choiceId)
                                : [...prev.poolChoiceIds, opt.choiceId],
                            }))
                          }
                          className={`h-7 px-2.5 rounded border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
                            checked
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F5DFB0]'
                              : 'bg-[#14161B] border-white/10 text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          {checked && <Check className="w-3 h-3 text-[#D4A359]" />}
                          <span className="truncate max-w-[200px]">{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* BẢNG PHÂN PHỐI (Interactive Per-Video Distribution Matrix) */}
      <div className="rounded-xl bg-[#101218] border border-white/10 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">
              Bảng phân phối tài nguyên từng video ({effectiveCount} video)
            </h3>
            <p className="text-[11px] text-[#9CA3AF]">
              Xem và chỉnh sửa trực tiếp từng ô trên từng video hoặc tick chọn nhiều video để gán hàng loạt. Dữ liệu được giữ nguyên khi tải lại trang hoặc sang Phòng Biên Tập Batch.
            </p>
          </div>

          {/* Bulk Apply Bar when checkboxes are checked */}
          {selectedVideoIndices.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-[#D4A359]/12 border border-[#D4A359]/40">
              <span className="text-[11px] font-semibold text-[#F5DFB0]">
                Đang chọn {selectedVideoIndices.length} video:
              </span>
              <select
                value={bulkSlot}
                onChange={(e) => {
                  setBulkSlot(e.target.value as MixerResourceSlotKey);
                  setBulkChoiceId('');
                }}
                className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/15 text-[11px] text-white"
              >
                {ALL_MIXER_SLOT_KEYS.map((s) => (
                  <option key={s} value={s} className="bg-[#0B0C0E]">
                    {MIXER_SLOT_LABELS[s]}
                  </option>
                ))}
              </select>
              <select
                value={bulkChoiceId}
                onChange={(e) => setBulkChoiceId(e.target.value)}
                className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/15 text-[11px] text-white max-w-[200px]"
              >
                <option value="">-- Không dùng / Tắt kênh --</option>
                {optionsBySlot[bulkSlot].map((o) => (
                  <option key={o.choiceId} value={o.choiceId} className="bg-[#0B0C0E]">
                    {o.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handleApplyBulk}
                className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-black text-[11px] font-semibold cursor-pointer"
              >
                Áp dụng hàng loạt
              </button>
              <button
                type="button"
                onClick={() => setSelectedVideoIndices([])}
                className="h-7 px-2 rounded bg-white/10 text-[11px] text-zinc-200 cursor-pointer"
              >
                Bỏ chọn
              </button>
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#0B0C0E]">
          <table className="w-full text-left border-collapse text-[11px]">
            <thead>
              <tr className="border-b border-white/10 bg-[#14161B] text-zinc-300">
                <th className="p-2 w-8 text-center">
                  <input
                    type="checkbox"
                    checked={
                      effectiveCount > 0 && selectedVideoIndices.length === effectiveCount
                    }
                    onChange={handleToggleAllRows}
                    className="accent-[#D4A359] w-3.5 h-3.5 cursor-pointer"
                    title="Chọn tất cả video"
                  />
                </th>
                <th className="p-2 min-w-[140px]">Video</th>
                {ALL_MIXER_SLOT_KEYS.map((slot) => (
                  <th
                    key={slot}
                    className={`p-2 min-w-[130px] ${
                      mixer[slot].enabled ? 'text-white' : 'text-zinc-500'
                    }`}
                  >
                    <div className="flex items-center gap-1">
                      <span>{MIXER_SLOT_LABELS[slot]}</span>
                      {!mixer[slot].enabled && (
                        <span className="text-[9.5px] text-zinc-500">(Tắt)</span>
                      )}
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {Array.from({ length: effectiveCount }, (_, vIdx) => {
                const plan = plans[vIdx];
                const row = activeAssignments[vIdx] ?? {};
                const checked = selectedVideoIndices.includes(vIdx);
                return (
                  <tr
                    key={plan?.planId || vIdx}
                    className={`hover:bg-white/[0.025] ${
                      checked ? 'bg-[#D4A359]/10' : ''
                    }`}
                  >
                    <td className="p-2 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedVideoIndices((p) =>
                              p.includes(vIdx) ? p : [...p, vIdx]
                            );
                          } else {
                            setSelectedVideoIndices((p) => p.filter((x) => x !== vIdx));
                          }
                        }}
                        className="accent-[#D4A359] w-3.5 h-3.5 cursor-pointer"
                      />
                    </td>
                    <td className="p-2">
                      <div className="font-semibold text-white truncate max-w-[170px]">
                        #{String(vIdx + 1).padStart(2, '0')} · {plan?.outputName || `Video ${vIdx + 1}`}
                      </div>
                      {plan && (
                        <div className="text-[10px] text-zinc-400 truncate max-w-[170px]">
                          {plan.aspectRatio} · {plan.editingProfileName || plan.profile.name} · {plan.bodyDuration}s
                        </div>
                      )}
                    </td>
                    {ALL_MIXER_SLOT_KEYS.map((slot) => {
                      const val = row[slot] || '';
                      const opts = optionsBySlot[slot];
                      const isSlotEnabled = mixer[slot].enabled;

                      if (isMultiLayerMixerSlot(slot)) {
                        const layers =
                          activeMultiAssignments[vIdx]?.[slot] ?? (val ? [val] : []);
                        const displayLayers = layers.length > 0 ? layers : [''];
                        return (
                          <td key={slot} className="p-1.5 align-top">
                            <div className="space-y-1">
                              {displayLayers.map((layerVal, lIdx) => {
                                const isMissing =
                                  Boolean(layerVal) &&
                                  opts.length > 0 &&
                                  !optionLabelMapBySlot[slot].has(layerVal);
                                return (
                                  <div key={`${slot}_${lIdx}`} className="flex items-center gap-1">
                                    <select
                                      disabled={!isSlotEnabled && !layerVal}
                                      value={layerVal}
                                      onChange={(e) =>
                                        handleMultiCellLayerChange(
                                          vIdx,
                                          slot,
                                          lIdx,
                                          e.target.value
                                        )
                                      }
                                      className={`w-full min-w-[110px] h-7 px-1.5 rounded border text-[10.5px] ${
                                        isMissing
                                          ? 'bg-red-950/50 border-red-500/60 text-red-200'
                                          : !isSlotEnabled
                                          ? 'bg-[#0B0C0E] border-white/5 text-zinc-600'
                                          : !layerVal
                                          ? 'bg-[#14161B] border-white/10 text-zinc-400'
                                          : 'bg-[#14161B] border-white/12 text-zinc-100'
                                      }`}
                                    >
                                      <option value="">-- Trống --</option>
                                      {isMissing && (
                                        <option value={layerVal}>[Thiếu] {layerVal}</option>
                                      )}
                                      {opts.map((o) => (
                                        <option key={o.choiceId} value={o.choiceId} className="bg-[#14161B]">
                                          {o.label}
                                        </option>
                                      ))}
                                    </select>
                                    {layers.length > 1 && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          handleMultiCellLayerChange(vIdx, slot, lIdx, '')
                                        }
                                        title="Xóa lớp này"
                                        className="w-6 h-7 rounded bg-[#14161B] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 text-[10px] flex items-center justify-center shrink-0 cursor-pointer"
                                      >
                                        ×
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                              {isSlotEnabled && opts.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() => handleAddLayerToCell(vIdx, slot)}
                                  className="h-5 px-1.5 rounded bg-white/[0.04] hover:bg-[#D4A359]/20 border border-white/10 text-[9.5px] text-[#E4B872] inline-flex items-center gap-0.5 cursor-pointer"
                                >
                                  <Plus className="w-2.5 h-2.5" />
                                  <span>Thêm lớp</span>
                                </button>
                              )}
                            </div>
                          </td>
                        );
                      }

                      const isMissingInPool =
                        Boolean(val) && opts.length > 0 && !optionLabelMapBySlot[slot].has(val);
                      return (
                        <td key={slot} className="p-1.5 align-top">
                          <select
                            disabled={!isSlotEnabled && !val}
                            value={val}
                            onChange={(e) => handleCellOverride(vIdx, slot, e.target.value)}
                            className={`w-full h-7 px-1.5 rounded border text-[10.5px] ${
                              isMissingInPool
                                ? 'bg-red-950/50 border-red-500/60 text-red-200'
                                : !isSlotEnabled
                                ? 'bg-[#0B0C0E] border-white/5 text-zinc-600'
                                : !val
                                ? 'bg-[#14161B] border-amber-500/35 text-amber-200'
                                : 'bg-[#14161B] border-white/12 text-zinc-100'
                            }`}
                          >
                            <option value="">-- Trống --</option>
                            {isMissingInPool && (
                              <option value={val}>[Thiếu] {val}</option>
                            )}
                            {opts.map((o) => (
                              <option key={o.choiceId} value={o.choiceId} className="bg-[#14161B]">
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-white/10">
          <div className="flex items-center gap-2 text-xs">
            {evaluation.hasBlockingErrors ? (
              <span className="inline-flex items-center gap-1.5 text-red-300 font-medium">
                <AlertTriangle className="w-4 h-4 text-red-400" />
                <span>
                  Vui lòng xử lý lỗi phân bổ số lượng ({evaluation.mismatches.map((m) => m.slotLabel).join(', ')}) trước khi xác nhận.
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-300 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                <span>
                  Đã sẵn sàng khóa {effectiveCount} video với {enabledSlots.length}/8 kênh tài nguyên đang bật.
                </span>
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onBackToProfileStep && (
              <button
                type="button"
                onClick={onBackToProfileStep}
                className="h-9 px-3.5 rounded-lg bg-[#1A1D24] hover:bg-[#232732] border border-white/15 text-xs font-medium text-zinc-200 cursor-pointer"
              >
                Quay lại Kho Video 4 Nhóm
              </button>
            )}
            {onConfirmToEditingRoom && (
              <button
                type="button"
                disabled={evaluation.hasBlockingErrors || effectiveCount === 0}
                onClick={onConfirmToEditingRoom}
                className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0C0E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <span>Xác nhận &amp; Sang Phòng Biên Tập Batch</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
