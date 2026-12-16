import React, { useState } from 'react';
import {
  AlertTriangle,
  Eye,
  Film,
  Loader2,
  RefreshCw,
  Shuffle,
  Sliders,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  BatchPerVideoLutOverride,
  BatchPerVideoMetaOverride,
  BatchPerVideoMusicOverride,
  BatchPerVideoOverlayOverride,
  BatchPerVideoSlotOverride,
} from '../music-sync/batchRhythmEngine';
import { getLiveTransitionRegistry } from '../transitions/transitionClient';
import { RhythmProfileItem } from '../types/template';
import {
  SuperAssetGroup,
  SuperAssetRecord,
  SuperCompositionPlanItem,
} from './types';

export interface SuperPerVideoOverridePatch {
  meta?: BatchPerVideoMetaOverride | null;
  intro?: BatchPerVideoSlotOverride | null;
  outro?: BatchPerVideoSlotOverride | null;
  music?: BatchPerVideoMusicOverride | null;
  overlay?: BatchPerVideoOverlayOverride | null;
  lut?: BatchPerVideoLutOverride | null;
}

interface SuperBatchPlanDockProps {
  plans: SuperCompositionPlanItem[];
  activePlan: SuperCompositionPlanItem | null;
  totalTargetVideos: number;
  assets: SuperAssetRecord[];
  assetsByGroup: Record<SuperAssetGroup, SuperAssetRecord[]>;
  rhythmProfiles: RhythmProfileItem[];
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  demoLoadingId: string | null;
  editingSlotKey: string | null;
  setEditingSlotKey: React.Dispatch<React.SetStateAction<string | null>>;
  planSeed: number;
  onSelectPlanId: (planId: string) => void;
  onGeneratePlans: (seed?: number) => void;
  onShufflePlans: () => void;
  onPreviewPlan: (plan: SuperCompositionPlanItem) => void;
  onUpdatePlanTitleText: (
    planId: string,
    patch: { titleLine1?: string; titleLine2?: string }
  ) => void;
  onSwapSlotAsset: (planId: string, slotIndex: number, assetId: string) => void;
  onRemovePlan: (planIndex0: number) => void;
  onUpdateVideoOverrides: (
    planIndex0: number,
    patch: SuperPerVideoOverridePatch
  ) => void;
  onGoToExportStep: () => void;
}

const GROUP_BAR_CLASSES: Record<SuperAssetGroup, string> = {
  brand: 'bg-[#D4A359]/30 border-[#D4A359]/45 text-[#F6DFB0]',
  broll: 'bg-sky-500/25 border-sky-400/35 text-sky-100',
  product: 'bg-emerald-500/25 border-emerald-400/35 text-emerald-100',
  production: 'bg-purple-500/25 border-purple-400/35 text-purple-100',
};

export const SuperBatchPlanDock: React.FC<SuperBatchPlanDockProps> = ({
  plans,
  activePlan,
  totalTargetVideos,
  assets,
  assetsByGroup,
  rhythmProfiles,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  demoLoadingId,
  editingSlotKey,
  setEditingSlotKey,
  planSeed,
  onSelectPlanId,
  onGeneratePlans,
  onShufflePlans,
  onPreviewPlan,
  onUpdatePlanTitleText,
  onSwapSlotAsset,
  onRemovePlan,
  onUpdateVideoOverrides,
  onGoToExportStep,
}) => {
  const [showOverrideBar, setShowOverrideBar] = useState(false);

  const activeIdx0 = activePlan ? activePlan.index - 1 : -1;

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-[#101218] text-xs">
      {/* Compact Dock Toolbar */}
      <div className="px-3 py-1.5 border-b border-white/[0.06] bg-[#13161E] flex flex-wrap items-center justify-between gap-2 shrink-0 pr-10">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-white whitespace-nowrap">
            Kế hoạch ({plans.length} video)
          </span>
          {activePlan && (
            <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF] truncate">
              #{activePlan.index} {activePlan.outputName} · {activePlan.aspectRatio} ·{' '}
              {activePlan.totalDuration.toFixed(1)}s · {activePlan.profile.name}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onGeneratePlans(planSeed)}
            title="Lập lại kế hoạch dựng theo cấu hình Pro Cut & phân bổ 4 nhóm"
            className="h-6 px-2.5 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[#E4B872] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3 h-3" />
            <span>Lập kế hoạch ({totalTargetVideos}v)</span>
          </button>
          {plans.length > 0 && (
            <>
              <button
                type="button"
                onClick={onShufflePlans}
                title="Đảo ngẫu nhiên tổ hợp cảnh giữa 4 nhóm"
                className="h-6 px-2 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-200 text-[10.5px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Shuffle className="w-3 h-3 text-[#E4B872]" />
                <span>Đảo cảnh</span>
              </button>
              <button
                type="button"
                onClick={onGoToExportStep}
                className="h-6 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-[10.5px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Sang Xuất Video
              </button>
            </>
          )}
        </div>
      </div>

      {/* Proportional Blueprint Strip for Active Plan */}
      {activePlan && (
        <div className="px-3 py-1 border-b border-white/[0.05] bg-[#0D0F14] flex items-center gap-0.5 shrink-0">
          {activePlan.introDuration > 0 && (
            <div
              style={{ flex: Math.max(0.5, activePlan.introDuration) }}
              title={`Intro: ${activePlan.introLabel}`}
              className="h-4 rounded-sm bg-sky-500/30 border border-sky-400/35 flex items-center justify-center text-[9px] text-sky-100 px-1 truncate"
            >
              In
            </div>
          )}
          {activePlan.scenes.map((sc) => (
            <div
              key={`${activePlan.planId}_bp_${sc.slotIndex}`}
              style={{ flex: Math.max(0.3, sc.durationSec) }}
              title={`Cảnh #${sc.slotIndex + 1} [${sc.resolvedGroup.toUpperCase()}]: ${sc.assetName} (${sc.durationSec.toFixed(1)}s)`}
              className={`h-4 rounded-sm border flex items-center justify-center text-[9px] font-mono-tabular px-0.5 truncate ${
                GROUP_BAR_CLASSES[sc.resolvedGroup] || 'bg-white/10 border-white/20 text-zinc-200'
              }`}
            >
              {sc.resolvedGroup.slice(0, 1).toUpperCase()}·{sc.durationSec.toFixed(1)}s
            </div>
          ))}
          {activePlan.outroDuration > 0 && (
            <div
              style={{ flex: Math.max(0.5, activePlan.outroDuration) }}
              title={`Outro: ${activePlan.outroLabel}`}
              className="h-4 rounded-sm bg-rose-500/30 border border-rose-400/35 flex items-center justify-center text-[9px] text-rose-100 px-1 truncate"
            >
              Out
            </div>
          )}
        </div>
      )}

      {/* Main Split Area: Left Plans List | Right Active Plan Scene, Title & Per-Video Override Inspector */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col lg:flex-row">
        {plans.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-2 text-[#9CA3AF]">
            <Film className="w-6 h-6 text-[#D4A359]/60" />
            <div className="text-xs font-medium text-white">Chưa có kế hoạch video</div>
            <p className="text-[11px] max-w-md">
              Hãy đảm bảo đã thêm video vào 4 nhóm ở Tab 1, chọn số lượng video (1–30) hoặc
              Master Profile ở bảng cấu hình bên phải, rồi bấm &quot;Lập kế hoạch&quot;.
            </p>
          </div>
        ) : (
          <>
            {/* Left: Video Plan Rows */}
            <div className="lg:w-[44%] h-full overflow-y-auto border-b lg:border-b-0 lg:border-r border-white/[0.06] divide-y divide-white/[0.04]">
              {plans.map((plan, idx) => {
                const isSelected = activePlan?.planId === plan.planId;
                const loadingThis = demoLoadingId === plan.planId;
                return (
                  <div
                    key={plan.planId}
                    onClick={() => onSelectPlanId(plan.planId)}
                    className={`px-3 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected ? 'bg-[#D4A359]/10' : 'hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-mono-tabular text-[10.5px] text-[#E4B872] font-semibold shrink-0">
                          #{plan.index}
                        </span>
                        <span className="px-1 py-0.2 rounded bg-white/[0.06] font-mono-tabular text-[9.5px] text-zinc-300 shrink-0">
                          {plan.aspectRatio}
                        </span>
                        <span className="text-[11.5px] font-semibold text-white truncate">
                          {plan.outputName}
                        </span>
                        {plan.hasOverrides && (
                          <span
                            title="Video này có chỉnh riêng"
                            className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                          />
                        )}
                      </div>
                      <div className="mt-0.5 text-[10px] font-mono-tabular text-zinc-400 truncate">
                        {plan.totalDuration.toFixed(1)}s · {plan.profile.name} · BR{' '}
                        {plan.groupCounts.brand} / B {plan.groupCounts.broll} / PD{' '}
                        {plan.groupCounts.product} / PR {plan.groupCounts.production}
                      </div>
                      {plan.warnings.length > 0 && (
                        <div className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-300 truncate">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span className="truncate">{plan.warnings[0]}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={loadingThis}
                        onClick={(e) => {
                          e.stopPropagation();
                          onPreviewPlan(plan);
                        }}
                        title="Dựng & phát thử video này trên Canvas"
                        className="h-6 px-2 rounded bg-white/[0.06] hover:bg-[#D4A359]/25 border border-white/[0.1] text-[10.5px] text-zinc-100 hover:text-[#E4B872] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        {loadingThis ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Eye className="w-3 h-3 text-[#E4B872]" />
                        )}
                        <span>Xem Demo</span>
                      </button>
                      {plans.length > 1 && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemovePlan(idx);
                          }}
                          title="Xóa video này khỏi kế hoạch"
                          className="h-6 w-6 rounded bg-white/[0.04] hover:bg-red-500/20 text-zinc-400 hover:text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right: Active Plan Title, Per-Video Pro Cut Override & 4-Group Scene Slot Swapper */}
            {activePlan && (
              <div className="flex-1 h-full overflow-y-auto p-2.5 space-y-2 bg-[#0D0F14]">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="text"
                    value={activePlan.titleLine1}
                    onChange={(e) =>
                      onUpdatePlanTitleText(activePlan.planId, {
                        titleLine1: e.target.value,
                      })
                    }
                    placeholder="Title dòng 1..."
                    className="flex-1 min-w-[140px] h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] text-[11px] text-white focus:outline-none focus:border-[#D4A359]"
                  />
                  <input
                    type="text"
                    value={activePlan.titleLine2}
                    onChange={(e) =>
                      onUpdatePlanTitleText(activePlan.planId, {
                        titleLine2: e.target.value,
                      })
                    }
                    placeholder="Title dòng 2..."
                    className="flex-1 min-w-[140px] h-7 px-2 rounded bg-[#14171F] border border-white/[0.1] text-[11px] text-zinc-300 focus:outline-none focus:border-[#D4A359]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOverrideBar((v) => !v)}
                    className={`h-7 px-2.5 rounded border text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0 ${
                      showOverrideBar || activePlan.hasOverrides
                        ? 'bg-[#D4A359]/18 border-[#D4A359]/50 text-[#E4B872]'
                        : 'bg-[#14171F] border-white/[0.1] text-zinc-300 hover:text-white'
                    }`}
                  >
                    <Sliders className="w-3 h-3" />
                    <span>Chỉnh riêng #{activePlan.index}</span>
                  </button>
                </div>

                {showOverrideBar && activeIdx0 >= 0 && (
                  <div className="p-2 rounded-lg bg-[#14171F] border border-[#D4A359]/35 grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-[10.5px]">
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-zinc-400">Tên file xuất</span>
                      <input
                        type="text"
                        value={activePlan.outputName}
                        onChange={(e) =>
                          onUpdateVideoOverrides(activeIdx0, {
                            meta: { outputName: e.target.value },
                          })
                        }
                        className="w-full h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-zinc-400">Profile cắt nhịp</span>
                      <select
                        value={activePlan.profile.id}
                        onChange={(e) =>
                          onUpdateVideoOverrides(activeIdx0, {
                            meta: { profileId: e.target.value },
                          })
                        }
                        className="w-full h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        {rhythmProfiles.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({p.totalDuration}s)
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-zinc-400">Nhạc nền riêng</span>
                      <select
                        value={activePlan.musicChoiceId || '__none__'}
                        onChange={(e) => {
                          const v = e.target.value;
                          onUpdateVideoOverrides(activeIdx0, {
                            music:
                              v === '__none__'
                                ? { enabled: false }
                                : { enabled: true, choiceId: v },
                          });
                        }}
                        className="w-full h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="__none__">Không dùng nhạc</option>
                        {musicPool.map((m) => (
                          <option key={m.choiceId} value={m.choiceId}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-zinc-400">Intro riêng</span>
                      <select
                        value={activePlan.introChoiceId || '__none__'}
                        onChange={(e) => {
                          const v = e.target.value;
                          onUpdateVideoOverrides(activeIdx0, {
                            intro:
                              v === '__none__'
                                ? { enabled: false }
                                : { enabled: true, choiceId: v },
                          });
                        }}
                        className="w-full h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="__none__">Không dùng Intro</option>
                        {introPool.map((i) => (
                          <option key={i.choiceId} value={i.choiceId}>
                            {i.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-zinc-400">Outro riêng</span>
                      <select
                        value={activePlan.outroChoiceId || '__none__'}
                        onChange={(e) => {
                          const v = e.target.value;
                          onUpdateVideoOverrides(activeIdx0, {
                            outro:
                              v === '__none__'
                                ? { enabled: false }
                                : { enabled: true, choiceId: v },
                          });
                        }}
                        className="w-full h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="__none__">Không dùng Outro</option>
                        {outroPool.map((o) => (
                          <option key={o.choiceId} value={o.choiceId}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[9.5px] text-zinc-400">LUT màu / MOV</span>
                      <div className="grid grid-cols-2 gap-1">
                        <select
                          value={activePlan.lutEnabled ? activePlan.lutChoiceId : '__none__'}
                          onChange={(e) => {
                            const v = e.target.value;
                            onUpdateVideoOverrides(activeIdx0, {
                              lut:
                                v === '__none__'
                                  ? { enabled: false }
                                  : { enabled: true, choiceId: v },
                            });
                          }}
                          className="h-6 px-1 rounded bg-[#0B0C0E] border border-white/[0.1] text-white text-[10px]"
                        >
                          <option value="__none__">Màu gốc</option>
                          {lutPool.map((l) => (
                            <option key={l.choiceId} value={l.choiceId}>
                              {l.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={
                            activePlan.overlayEnabled ? activePlan.overlayChoiceId : '__none__'
                          }
                          onChange={(e) => {
                            const v = e.target.value;
                            onUpdateVideoOverrides(activeIdx0, {
                              overlay:
                                v === '__none__'
                                  ? { enabled: false }
                                  : { enabled: true, choiceId: v },
                            });
                          }}
                          className="h-6 px-1 rounded bg-[#0B0C0E] border border-white/[0.1] text-white text-[10px]"
                        >
                          <option value="__none__">Tắt MOV</option>
                          {overlayPool.map((ov) => (
                            <option key={ov.choiceId} value={ov.choiceId}>
                              {ov.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </label>
                    <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer col-span-2 sm:col-span-3 pt-0.5">
                      <input
                        type="checkbox"
                        checked={Boolean(activePlan.muteOriginalAudioResolved)}
                        onChange={(e) =>
                          onUpdateVideoOverrides(activeIdx0, {
                            meta: { muteOriginalAudio: e.target.checked },
                          })
                        }
                        className="accent-[#D4A359]"
                      />
                      <span>Tắt âm thanh gốc cho riêng video #{activePlan.index}</span>
                    </label>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-1.5">
                  {activePlan.scenes.map((sc) => {
                    const slotKey = `${activePlan.planId}_${sc.slotIndex}`;
                    const isEditing = editingSlotKey === slotKey;
                    const roleLabel =
                      sc.narrativeRole === 'opening'
                        ? 'Mở'
                        : sc.narrativeRole === 'closing'
                        ? 'Kết'
                        : 'Thân';
                    const candidates =
                      assetsByGroup[sc.resolvedGroup].length > 0
                        ? assetsByGroup[sc.resolvedGroup]
                        : assets;
                    const cutT =
                      sc.slotIndex > 0
                        ? activePlan.resolvedTransitions?.find((c) => c.cutIndex === sc.slotIndex)
                        : undefined;
                    const transitionLabel = cutT
                      ? cutT.isHardCut
                        ? 'Hard Cut'
                        : `${
                            getLiveTransitionRegistry().find((r) => r.id === cutT.transitionId)
                              ?.nameVi || cutT.transitionId
                          } (${cutT.durationSec.toFixed(1)}s)`
                      : null;

                    return (
                      <div
                        key={slotKey}
                        className="p-2 rounded-lg bg-[#14171F] border border-white/[0.08] space-y-1 text-[10.5px]"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-mono-tabular text-[#E4B872] font-semibold">
                            #{sc.slotIndex + 1} · {sc.durationSec.toFixed(1)}s · {roleLabel}
                          </span>
                          <button
                            type="button"
                            onClick={() => setEditingSlotKey(isEditing ? null : slotKey)}
                            className="text-zinc-400 hover:text-white inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <RefreshCw className="w-2.5 h-2.5" />
                            <span>Đổi</span>
                          </button>
                        </div>
                        <div className="font-medium text-white truncate">
                          [{sc.resolvedGroup.toUpperCase()}] {sc.assetName}
                        </div>
                        <div className="font-mono-tabular text-[10px] text-zinc-400 truncate">
                          {sc.sourceIn.toFixed(1)}s–{sc.sourceOut.toFixed(1)}s
                          {sc.usedMarkedRangeLabel ? ` · ★ ${sc.usedMarkedRangeLabel}` : ''}
                          {transitionLabel ? ` · ${transitionLabel}` : ''}
                        </div>
                        {isEditing && (
                          <select
                            value={sc.assetId}
                            onChange={(e) =>
                              onSwapSlotAsset(activePlan.planId, sc.slotIndex, e.target.value)
                            }
                            className="w-full h-7 px-1.5 rounded bg-[#0B0C0E] border border-[#D4A359]/50 text-[10.5px] text-white"
                          >
                            {candidates.map((cand) => (
                              <option key={cand.id} value={cand.id}>
                                [{cand.group.toUpperCase()}] {cand.name} ({cand.duration.toFixed(1)}s)
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
