import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Grid2x2,
  Percent,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  createDefaultTransitionProfileSettings,
  normalizeTransitionId,
  sanitizeEndingTransition,
} from './transitionCatalog';
import {
  fetchPublicTransitionGovernance,
  getLiveAvailableTransitions,
  getLiveTransitionRegistry,
  getTransitionGovernanceSnapshot,
  subscribeTransitionGovernance,
} from './transitionClient';
import {
  inspectTransitionProfileIssues,
  normalizeTransitionWeights,
} from './transitionPlanner';
import { probeFFmpegSupportedTransitions } from './ffmpegTransitionPreview';
import { TransitionGalleryModal } from './TransitionGalleryModal';
import type {
  EndingTransitionId,
  TransitionFrequencyMode,
  TransitionProfileSettings,
  TransitionSelectionMode,
} from './types';

interface TransitionSettingsEditorProps {
  value?: TransitionProfileSettings | null;
  onChange: (next: TransitionProfileSettings) => void;
  title?: string;
  subtitle?: string;
  compact?: boolean;
  headerActions?: React.ReactNode;
}

const ENDING_OPTIONS: Array<{ id: EndingTransitionId; label: string }> = [
  { id: 'none', label: 'Không dùng (Cắt kết thúc)' },
  { id: 'fade', label: 'Fade nhẹ cuối video' },
  { id: 'fadeblack', label: 'Mờ dần về đen (Fade Black)' },
  { id: 'fadewhite', label: 'Lóe sáng về trắng (Fade White)' },
];

export const TransitionSettingsEditor: React.FC<TransitionSettingsEditorProps> = ({
  value,
  onChange,
  title = 'Transition Settings · Hiệu ứng chuyển cảnh',
  subtitle = 'Chỉ thay đổi cách nối giữa các cảnh, giữ nguyên hoàn toàn Cut Rhythm & thời lượng video.',
  compact = false,
  headerActions,
}) => {
  const [registryVersion, setRegistryVersion] = useState(0);
  const [galleryMode, setGalleryMode] = useState<'single' | 'multi' | null>(null);

  useEffect(() => {
    const unsub = subscribeTransitionGovernance(() => {
      setRegistryVersion((v) => v + 1);
    });
    void (async () => {
      const gov = await fetchPublicTransitionGovernance(false);
      if (!gov.ffmpegProbeSummary) {
        try {
          await probeFFmpegSupportedTransitions();
        } catch {
          // Non-blocking background check
        }
      }
    })();
    return unsub;
  }, []);

  const registry = useMemo(() => {
    void registryVersion;
    return getLiveTransitionRegistry();
  }, [registryVersion]);

  const available = useMemo(() => {
    void registryVersion;
    return getLiveAvailableTransitions();
  }, [registryVersion]);

  const availableSet = useMemo(
    () => new Set(available.map((a) => a.id)),
    [available]
  );

  const settings = useMemo<TransitionProfileSettings>(() => {
    if (value) return value;
    return createDefaultTransitionProfileSettings(getTransitionGovernanceSnapshot());
  }, [value]);

  const issues = useMemo(
    () => inspectTransitionProfileIssues(settings, registry),
    [settings, registry]
  );

  const update = (patch: Partial<TransitionProfileSettings>) => {
    onChange({
      ...settings,
      ...patch,
      fallbackPolicy: 'hard_cut',
    });
  };

  const selectedFixedItem = useMemo(
    () => registry.find((r) => r.id === normalizeTransitionId(settings.fixedEffectId)),
    [registry, settings.fixedEffectId]
  );

  // Weighted random items = unique canonical keys across weights + allowedEffectIds (always allow hard_cut)
  const weightRowIds = useMemo(() => {
    const ids = new Set<string>(['hard_cut']);
    for (const id of settings.allowedEffectIds || []) {
      const norm = normalizeTransitionId(id);
      if (norm) ids.add(norm);
    }
    for (const key of Object.keys(settings.weights || {})) {
      const norm = normalizeTransitionId(key);
      if (norm) ids.add(norm);
    }
    return Array.from(ids);
  }, [settings.allowedEffectIds, settings.weights]);

  const totalWeightPct = useMemo(
    () =>
      weightRowIds.reduce(
        (sum, id) => sum + Math.max(0, Number(settings.weights?.[id]) || 0),
        0
      ),
    [weightRowIds, settings.weights]
  );

  const handleFallbackIssuesToHardCut = () => {
    const blockedSet = new Set(issues.map((i) => normalizeTransitionId(i.effectId)));
    const nextFixed = blockedSet.has(normalizeTransitionId(settings.fixedEffectId))
      ? 'hard_cut'
      : settings.fixedEffectId;
    const nextAllowed = (settings.allowedEffectIds || []).filter(
      (id) => !blockedSet.has(normalizeTransitionId(id))
    );
    const nextWeights: Record<string, number> = { ...(settings.weights || {}) };
    let movedToHardCut = 0;
    for (const badId of blockedSet) {
      if (typeof nextWeights[badId] === 'number' && nextWeights[badId] > 0) {
        movedToHardCut += nextWeights[badId];
        delete nextWeights[badId];
      }
    }
    if (movedToHardCut > 0) {
      nextWeights.hard_cut = (nextWeights.hard_cut || 0) + movedToHardCut;
    }
    const nextEnding = blockedSet.has(settings.endingTransition)
      ? 'none'
      : settings.endingTransition;

    onChange({
      ...settings,
      mode:
        settings.mode === 'fixed' && nextFixed === 'hard_cut'
          ? 'none'
          : settings.mode,
      fixedEffectId: nextFixed,
      allowedEffectIds: nextAllowed.length > 0 ? nextAllowed : ['hard_cut'],
      weights: nextWeights,
      endingTransition: nextEnding,
      fallbackPolicy: 'hard_cut',
    });
  };

  const gallerySelectedIds = useMemo(() => {
    if (galleryMode === 'single') {
      return [normalizeTransitionId(settings.fixedEffectId)];
    }
    return settings.mode === 'weighted_random'
      ? weightRowIds
      : settings.allowedEffectIds || [];
  }, [galleryMode, settings.fixedEffectId, settings.mode, settings.allowedEffectIds, weightRowIds]);

  return (
    <div
      className={`rounded-xl border border-white/10 bg-[#14161B] text-[#F5F5F7] ${
        compact ? 'p-3 space-y-3' : 'p-4 space-y-4'
      }`}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="w-4 h-4 text-[#D4A359] shrink-0" />
            <h3 className="text-xs sm:text-sm font-bold text-[#F5F5F7]">{title}</h3>
          </div>
          {subtitle && (
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 leading-relaxed">{subtitle}</p>
          )}
        </div>
        {headerActions && <div className="shrink-0">{headerActions}</div>}
      </div>

      {/* Warning banner when profile/session contains Admin-disabled or FFmpeg-unsupported effects */}
      {issues.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/12 p-3 space-y-2">
          <div className="flex items-start gap-2 text-xs text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="font-semibold">
                Cấu hình cũ đang chứa {issues.length} hiệu ứng đã bị Admin tắt hoặc không tương thích FFmpeg:
              </p>
              <ul className="list-disc pl-4 text-[11px] text-amber-200/90 space-y-0.5">
                {issues.map((iss) => (
                  <li key={iss.effectId}>{iss.message}</li>
                ))}
              </ul>
              <p className="text-[11px] text-amber-200/80">
                Cấu hình gốc được giữ nguyên để không mất thiết lập. Khi dựng video, các điểm cắt dùng hiệu ứng lỗi sẽ tự chuyển về Hard Cut.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-6">
            <button
              type="button"
              onClick={() =>
                setGalleryMode(settings.mode === 'fixed' ? 'single' : 'multi')
              }
              className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-[11px] font-semibold text-amber-100 cursor-pointer"
            >
              Chọn hiệu ứng thay thế
            </button>
            <button
              type="button"
              onClick={handleFallbackIssuesToHardCut}
              className="px-2.5 py-1 rounded-lg bg-[#1A1D24] hover:bg-[#242934] border border-white/15 text-[11px] font-medium text-[#E5E7EB] cursor-pointer"
            >
              Chuyển mục lỗi về Hard Cut
            </button>
          </div>
        </div>
      )}

      {/* Mode Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
        {(
          [
            { id: 'none', label: 'Không dùng (Hard Cut)', desc: 'Nối thẳng' },
            { id: 'fixed', label: '1 hiệu ứng cố định', desc: 'Đồng nhất' },
            { id: 'random', label: 'Ngẫu nhiên đều', desc: 'Từ danh sách chọn' },
            { id: 'weighted_random', label: 'Ngẫu nhiên theo %', desc: 'Tỉ lệ trọng số' },
          ] as Array<{ id: TransitionSelectionMode; label: string; desc: string }>
        ).map((m) => {
          const active = settings.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => update({ mode: m.id })}
              className={`rounded-lg border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-[#D4A359]/16 border-[#D4A359] text-[#F5F5F7]'
                  : 'bg-[#0F1115] border-white/10 text-[#9CA3AF] hover:border-white/25 hover:text-[#E5E7EB]'
              }`}
            >
              <div className="text-[11.5px] font-semibold leading-tight">{m.label}</div>
              <div className="text-[10.5px] opacity-80 mt-0.5">{m.desc}</div>
            </button>
          );
        })}
      </div>

      {/* Mode-Specific Controls */}
      {settings.mode === 'fixed' && (
        <div className="rounded-lg border border-white/10 bg-[#0F1115] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-xs font-medium text-[#D1D5DB]">
              Hiệu ứng chuyển cảnh áp dụng:
            </label>
            <button
              type="button"
              onClick={() => setGalleryMode('single')}
              className="px-2.5 py-1 rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] text-[#0B0C0E] text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              <span>Mở Transition Gallery</span>
            </button>
          </div>

          <select
            value={normalizeTransitionId(settings.fixedEffectId)}
            onChange={(e) => {
              const id = e.target.value;
              const chosen = registry.find((r) => r.id === id);
              update({
                fixedEffectId: id,
                durationSec:
                  chosen && chosen.id !== 'hard_cut'
                    ? chosen.defaultDurationSec
                    : settings.durationSec,
              });
            }}
            className="w-full bg-[#161920] border border-white/12 rounded-lg px-2.5 py-2 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
          >
            {!availableSet.has(normalizeTransitionId(settings.fixedEffectId)) && (
              <option value={normalizeTransitionId(settings.fixedEffectId)}>
                [Đã tắt / Không hỗ trợ] {selectedFixedItem?.nameVi || settings.fixedEffectId}
              </option>
            )}
            {available.map((item) => (
              <option key={item.id} value={item.id}>
                {item.nameVi} ({item.nameEn}) — {item.categoryLabel}
              </option>
            ))}
          </select>
        </div>
      )}

      {settings.mode === 'random' && (
        <div className="rounded-lg border border-white/10 bg-[#0F1115] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs text-[#D1D5DB]">
              Danh sách hiệu ứng được phép trộn ({settings.allowedEffectIds.length} mục):
            </div>
            <button
              type="button"
              onClick={() => setGalleryMode('multi')}
              className="px-2.5 py-1 rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] text-[#0B0C0E] text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Grid2x2 className="w-3.5 h-3.5" />
              <span>Chọn từ Transition Gallery</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {settings.allowedEffectIds.map((rawId) => {
              const id = normalizeTransitionId(rawId);
              const item = registry.find((r) => r.id === id);
              const isOk = availableSet.has(id);
              return (
                <span
                  key={id}
                  className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[11px] border ${
                    isOk
                      ? 'bg-[#181B22] border-white/12 text-[#E5E7EB]'
                      : 'bg-amber-500/15 border-amber-500/40 text-amber-200'
                  }`}
                >
                  <span>{item?.nameVi || id}</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = settings.allowedEffectIds.filter(
                        (x) => normalizeTransitionId(x) !== id
                      );
                      update({
                        allowedEffectIds: next.length > 0 ? next : ['hard_cut'],
                      });
                    }}
                    className="text-[#9CA3AF] hover:text-white cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              );
            })}
          </div>
        </div>
      )}

      {settings.mode === 'weighted_random' && (
        <div className="rounded-lg border border-white/10 bg-[#0F1115] p-3 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <Percent className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="font-medium text-[#D1D5DB]">Phân bổ xác suất (%)</span>
              <span
                className={`font-mono-tabular font-semibold ${
                  Math.abs(totalWeightPct - 100) <= 1 ? 'text-emerald-400' : 'text-amber-300'
                }`}
              >
                Tổng: {totalWeightPct}%
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const normalized = normalizeTransitionWeights(
                    weightRowIds,
                    settings.weights || {}
                  );
                  update({ weights: normalized });
                }}
                className="px-2 py-1 rounded-lg bg-[#1B1E26] hover:bg-[#252A36] border border-white/12 text-[11px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3 text-[#D4A359]" />
                <span>Chuẩn hóa 100%</span>
              </button>

              <button
                type="button"
                onClick={() => setGalleryMode('multi')}
                className="px-2.5 py-1 rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] text-[#0B0C0E] text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Grid2x2 className="w-3 h-3" />
                <span>Thêm / Bớt hiệu ứng</span>
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            {weightRowIds.map((id) => {
              const item = registry.find((r) => r.id === id);
              const pct = Math.max(0, Number(settings.weights?.[id]) || 0);
              const isOk = availableSet.has(id);
              return (
                <div
                  key={id}
                  className="flex items-center gap-2 bg-[#151820] border border-white/10 rounded-lg px-2.5 py-1.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-[#F5F5F7] truncate">
                      {item?.nameVi || id}
                      {!isOk && (
                        <span className="text-amber-300 text-[10.5px] ml-1.5">
                          (Sẽ chuyển về Hard Cut)
                        </span>
                      )}
                    </div>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={pct}
                    onChange={(e) => {
                      const nextVal = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      update({
                        weights: {
                          ...(settings.weights || {}),
                          [id]: nextVal,
                        },
                      });
                    }}
                    className="w-24 sm:w-32 accent-[#D4A359] cursor-pointer"
                  />
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={pct}
                    onChange={(e) => {
                      const nextVal = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                      update({
                        weights: {
                          ...(settings.weights || {}),
                          [id]: nextVal,
                        },
                      });
                    }}
                    className="w-14 bg-[#0B0C0E] border border-white/12 rounded px-1.5 py-1 text-xs font-mono-tabular text-right text-[#F5F5F7]"
                  />
                  <span className="text-[11px] text-[#9CA3AF]">%</span>
                  {id !== 'hard_cut' && (
                    <button
                      type="button"
                      onClick={() => {
                        const nextAllowed = (settings.allowedEffectIds || []).filter(
                          (x) => normalizeTransitionId(x) !== id
                        );
                        const nextWeights = { ...(settings.weights || {}) };
                        delete nextWeights[id];
                        update({
                          allowedEffectIds: nextAllowed.length > 0 ? nextAllowed : ['hard_cut'],
                          weights: nextWeights,
                        });
                      }}
                      className="p-0.5 text-[#6B7280] hover:text-red-300 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Common Timing, Frequency, Intensity & Ending Settings */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {settings.mode !== 'none' && (
          <>
            <label className="rounded-lg border border-white/10 bg-[#0F1115] p-2.5 space-y-1 block">
              <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                <span>Thời lượng chuyển cảnh</span>
                <span className="font-mono-tabular font-semibold text-[#E8C587]">
                  {settings.durationSec.toFixed(2)}s
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1.8}
                step={0.05}
                value={settings.durationSec}
                onChange={(e) =>
                  update({ durationSec: Number(Number(e.target.value).toFixed(2)) })
                }
                className="w-full accent-[#D4A359] cursor-pointer"
              />
            </label>

            <label className="rounded-lg border border-white/10 bg-[#0F1115] p-2.5 space-y-1 block">
              <span className="text-[11px] text-[#9CA3AF] block">Tần suất áp dụng</span>
              <select
                value={settings.frequency}
                onChange={(e) =>
                  update({ frequency: e.target.value as TransitionFrequencyMode })
                }
                className="w-full bg-[#161920] border border-white/12 rounded px-2 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              >
                <option value="every_cut">Mỗi lần chuyển cảnh</option>
                <option value="every_2">Mỗi 2 cảnh 1 lần</option>
                <option value="every_3">Mỗi 3 cảnh 1 lần</option>
                <option value="random_prob">Theo xác suất ngẫu nhiên</option>
              </select>
            </label>

            {settings.frequency === 'random_prob' && (
              <label className="rounded-lg border border-white/10 bg-[#0F1115] p-2.5 space-y-1 block">
                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                  <span>Xác suất xuất hiện</span>
                  <span className="font-mono-tabular font-semibold text-[#E8C587]">
                    {Math.round((settings.frequencyProbability ?? 0.7) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={settings.frequencyProbability ?? 0.7}
                  onChange={(e) =>
                    update({ frequencyProbability: Number(e.target.value) })
                  }
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </label>
            )}

            {(settings.mode !== 'fixed' || selectedFixedItem?.supportsIntensity) && (
              <label className="rounded-lg border border-white/10 bg-[#0F1115] p-2.5 space-y-1 block">
                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                  <span>Cường độ (Intensity)</span>
                  <span className="font-mono-tabular font-semibold text-[#E8C587]">
                    {Math.round((settings.intensity ?? 0.7) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.1}
                  max={1}
                  step={0.05}
                  value={settings.intensity ?? 0.7}
                  onChange={(e) => update({ intensity: Number(e.target.value) })}
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </label>
            )}
          </>
        )}

        {/* Ending Transition (Always available even when mode === 'none') */}
        <label className="rounded-lg border border-white/10 bg-[#0F1115] p-2.5 space-y-1 block">
          <span className="text-[11px] text-[#9CA3AF] block">Hiệu ứng kết thúc video</span>
          <select
            value={settings.endingTransition}
            onChange={(e) =>
              update({ endingTransition: sanitizeEndingTransition(e.target.value) })
            }
            className="w-full bg-[#161920] border border-white/12 rounded px-2 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
          >
            {ENDING_OPTIONS.filter(
              (opt) => opt.id === 'none' || availableSet.has(opt.id) || settings.endingTransition === opt.id
            ).map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
        </label>

        {settings.endingTransition !== 'none' && (
          <label className="rounded-lg border border-white/10 bg-[#0F1115] p-2.5 space-y-1 block">
            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
              <span>Thời lượng kết thúc</span>
              <span className="font-mono-tabular font-semibold text-[#E8C587]">
                {(settings.endingDurationSec ?? 0.5).toFixed(2)}s
              </span>
            </div>
            <input
              type="range"
              min={0.2}
              max={2.0}
              step={0.05}
              value={settings.endingDurationSec ?? 0.5}
              onChange={(e) =>
                update({ endingDurationSec: Number(Number(e.target.value).toFixed(2)) })
              }
              className="w-full accent-[#D4A359] cursor-pointer"
            />
          </label>
        )}
      </div>

      {/* Transition Gallery Modal Picker */}
      <TransitionGalleryModal
        open={galleryMode !== null}
        mode={galleryMode === 'single' ? 'single' : 'multi'}
        title={
          galleryMode === 'single'
            ? 'Chọn hiệu ứng chuyển cảnh cố định'
            : 'Chọn nhóm hiệu ứng cho chế độ Ngẫu nhiên'
        }
        selectedIds={gallerySelectedIds}
        onConfirm={(nextIds) => {
          if (galleryMode === 'single') {
            const picked = normalizeTransitionId(nextIds[0] || 'hard_cut');
            const found = registry.find((r) => r.id === picked);
            update({
              fixedEffectId: picked,
              mode: picked === 'hard_cut' ? 'none' : 'fixed',
              durationSec:
                found && found.id !== 'hard_cut'
                  ? found.defaultDurationSec
                  : settings.durationSec,
            });
          } else {
            const nextWeights = { ...(settings.weights || {}) };
            for (const id of nextIds) {
              if (typeof nextWeights[id] !== 'number') {
                nextWeights[id] = id === 'hard_cut' ? 50 : 20;
              }
            }
            update({
              allowedEffectIds: nextIds,
              weights:
                settings.mode === 'weighted_random'
                  ? normalizeTransitionWeights(nextIds, nextWeights)
                  : nextWeights,
            });
          }
        }}
        onClose={() => setGalleryMode(null)}
      />
    </div>
  );
};
