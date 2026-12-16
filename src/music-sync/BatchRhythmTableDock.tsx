import React, { useMemo, useState } from 'react';
import {
  Archive,
  ChevronRight,
  Download,
  Film,
  Layers,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Type,
} from 'lucide-react';
import {
  BatchIntroOutroOption,
  BatchLutApplyScope,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
  BatchPerVideoLutOverride,
  BatchPerVideoMusicOverride,
  BatchPerVideoOverlayOverride,
  BatchPerVideoSlotOverride,
  BatchPerVideoTitleOverride,
  BatchPlanItem,
  BatchRenderRowStatus,
  BatchRenderedOutput,
  BatchResolvedSourceTag,
  BatchRhythmConfig,
} from './batchRhythmEngine';
import { TitleDesignTemplate } from '../types/template';
import { ZipBuildResult } from '../utils/zipStore';
import {
  BatchProfileQuickViewPopover,
  QuickViewSlotKind,
} from './BatchProfileQuickViewPopover';

function formatBytesLocal(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function shortSourceTagLabel(tag?: BatchResolvedSourceTag): string {
  if (tag === 'variant') return 'Variant';
  if (tag === 'master') return 'Profile';
  if (tag === 'custom') return 'Riêng';
  return 'Tắt';
}

interface BatchRhythmTableDockProps {
  config: BatchRhythmConfig;
  batchPlan: BatchPlanItem[];
  activePlanItem: BatchPlanItem | null;
  selectedPlanItemId: string | null;
  onSelectPlanItemId: (id: string, opts?: { fromControl?: boolean }) => void;
  renderRows: Record<string, BatchRenderRowStatus>;
  isRunningBatch: boolean;
  isBuildingZip: boolean;
  zipResult: ZipBuildResult | null;
  completedOutputs: BatchRenderedOutput[];
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  titleTemplates: TitleDesignTemplate[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  onOpenProfileVariants?: () => void;
  expandedTitleRows: Record<number, boolean>;
  setExpandedTitleRows: React.Dispatch<React.SetStateAction<Record<number, boolean>>>;
  expandedCellKey: string | null;
  setExpandedCellKey: React.Dispatch<React.SetStateAction<string | null>>;
  onShufflePlan: () => void;
  onOpenItemDetailEditor?: (item: BatchPlanItem) => void;
  onRemoveBatchItem?: (item: BatchPlanItem) => void;
  onDownloadSingleOutput: (output: BatchRenderedOutput) => void;
  onDownloadZip: () => void;
  onClearOpfs: () => void;
  updateVideoSlotOverride: (
    kind: 'intro' | 'outro',
    videoIndex: number,
    patch: Partial<BatchPerVideoSlotOverride> | null
  ) => void;
  updateVideoMusicOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoMusicOverride> | null
  ) => void;
  updateVideoTitleOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoTitleOverride> | null
  ) => void;
  updateVideoOverlayOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoOverlayOverride> | null
  ) => void;
  updateVideoLutOverride: (
    videoIndex: number,
    patch: Partial<BatchPerVideoLutOverride> | null
  ) => void;
}

const BatchRhythmTableDockInner: React.FC<BatchRhythmTableDockProps> = ({
  config,
  batchPlan,
  activePlanItem,
  onSelectPlanItemId,
  renderRows,
  isRunningBatch,
  isBuildingZip,
  zipResult,
  completedOutputs,
  introPool,
  outroPool,
  musicPool,
  titleTemplates,
  overlayPool,
  lutPool,
  onOpenProfileVariants,
  expandedCellKey,
  setExpandedCellKey,
  onShufflePlan,
  onOpenItemDetailEditor,
  onRemoveBatchItem,
  onDownloadSingleOutput,
  onDownloadZip,
  onClearOpfs,
  updateVideoSlotOverride,
  updateVideoMusicOverride,
  updateVideoTitleOverride,
  updateVideoOverlayOverride,
  updateVideoLutOverride,
}) => {
  const [quickViewTarget, setQuickViewTarget] = useState<{
    kind: QuickViewSlotKind;
    itemIndex: number;
  } | null>(null);

  const quickViewItem = useMemo(() => {
    if (!quickViewTarget) return null;
    return (
      batchPlan.find((p) => p.index === quickViewTarget.itemIndex) ??
      activePlanItem ??
      null
    );
  }, [quickViewTarget, batchPlan, activePlanItem]);
  const handleCellClick = (e: React.MouseEvent<HTMLTableCellElement>, item: BatchPlanItem) => {
    const target = e.target as HTMLElement | null;
    const fromControl = Boolean(target?.closest('button,input,select,textarea,a'));
    onSelectPlanItemId(item.itemId, { fromControl });
    e.stopPropagation();
  };

  const handleRowDoubleClick = (e: React.MouseEvent<HTMLTableRowElement>, item: BatchPlanItem) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button,input,select,textarea,a')) return;
    onSelectPlanItemId(item.itemId);
    onOpenItemDetailEditor?.(item);
  };

  return (
    <div className="w-full space-y-2.5 text-xs">
      {/* Compact Structural Blueprint + 4 Profile Quick-View Buttons */}
      {activePlanItem && (
        <div className="p-2.5 rounded-lg bg-[#13161E] border border-white/[0.08] space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <span className="font-semibold text-white truncate">
                #{activePlanItem.index} · {activePlanItem.outputName} · {activePlanItem.profile.profile.name}
              </span>
              <span className="font-mono-tabular text-[11px] text-[#E4B872] shrink-0">
                {activePlanItem.totalDuration.toFixed(1)}s · {activePlanItem.profile.sceneCount} cảnh
              </span>
              <span className="hidden xl:inline text-[10.5px] text-zinc-400">
                · Bấm từng nút bên dưới để xem nhanh theo Profile
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenItemDetailEditor && (
                <button
                  type="button"
                  disabled={isRunningBatch}
                  onClick={() => onOpenItemDetailEditor(activePlanItem)}
                  title="Mở bảng chỉnh sửa chi tiết cho video đang chọn"
                  className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-[11px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3 h-3 text-[#E4B872]" />
                  <span>Chỉnh chi tiết #{activePlanItem.index}</span>
                </button>
              )}
              <button
                type="button"
                disabled={isRunningBatch}
                onClick={onShufflePlan}
                title="Xáo trộn phối hợp"
                className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                <span>Xáo trộn</span>
              </button>
              {completedOutputs.length > 0 && !isRunningBatch && (
                <>
                  <button
                    type="button"
                    disabled={isBuildingZip}
                    onClick={onDownloadZip}
                    className="h-7 px-2.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-emerald-200 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Archive className="w-3 h-3" />
                    <span>
                      {zipResult
                        ? `ZIP (${zipResult.entryCount})`
                        : `Đóng gói ZIP (${completedOutputs.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={onClearOpfs}
                    title="Xóa file tạm OPFS"
                    className="h-7 px-2 rounded bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-zinc-300 hover:text-rose-200 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex items-stretch h-7 rounded overflow-hidden divide-x divide-white/[0.08] bg-[#0B0C0E] font-mono-tabular text-[10.5px]">
            {activePlanItem.introDuration > 0 && (
              <div
                style={{
                  width: `${Math.max(8, (activePlanItem.introDuration / activePlanItem.totalDuration) * 100)}%`,
                }}
                className="bg-sky-500/15 px-2 flex items-center justify-between gap-1 min-w-0"
              >
                <span className="text-sky-200 truncate">In</span>
                <span className="text-sky-300/80">{activePlanItem.introDuration.toFixed(1)}s</span>
              </div>
            )}
            <div
              style={{
                width: `${Math.max(30, (activePlanItem.bodyDuration / activePlanItem.totalDuration) * 100)}%`,
              }}
              className="bg-[#D4A359]/14 px-2 flex items-center justify-between gap-2 min-w-0"
            >
              <span className="text-[#F5DFB0] truncate">
                Thân ({activePlanItem.profile.sceneCount} cảnh)
                {activePlanItem.titleEnabledResolved && activePlanItem.titleLine1
                  ? ` · ${activePlanItem.titleLine1}`
                  : ''}
              </span>
              <span className="text-[#E4B872] shrink-0">{activePlanItem.bodyDuration.toFixed(1)}s</span>
            </div>
            {activePlanItem.outroDuration > 0 && (
              <div
                style={{
                  width: `${Math.max(8, (activePlanItem.outroDuration / activePlanItem.totalDuration) * 100)}%`,
                }}
                className="bg-emerald-500/15 px-2 flex items-center justify-between gap-1 min-w-0"
              >
                <span className="text-emerald-200 truncate">Out</span>
                <span className="text-emerald-300/80">{activePlanItem.outroDuration.toFixed(1)}s</span>
              </div>
            )}
          </div>

          {/* 4 Separated Interactive Profile Quick-View Buttons: INTRO · OUTRO · Title · Overlay */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
            {/* Button 1: INTRO */}
            <button
              type="button"
              onClick={() =>
                setQuickViewTarget({ kind: 'intro', itemIndex: activePlanItem.index })
              }
              title="Bấm để xem nhanh cấu hình INTRO từ Profile"
              className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                activePlanItem.introResolvedMeta?.enabled
                  ? 'bg-[#0B0C0E] hover:bg-white/[0.06] border-sky-400/25 hover:border-sky-400/50'
                  : 'bg-[#0B0C0E]/65 hover:bg-white/[0.04] border-white/[0.08]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider">
                  <Film className="w-3 h-3 text-sky-300 shrink-0" />
                  <span className="font-bold text-sky-200">INTRO</span>
                  <span className="text-zinc-500">·</span>
                  <span className="text-[#E4B872] truncate">
                    {shortSourceTagLabel(activePlanItem.introResolvedMeta?.sourceTag)}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-zinc-100 truncate mt-0.5">
                  {activePlanItem.introResolvedMeta?.enabled
                    ? activePlanItem.introResolvedMeta.label
                    : 'Đang tắt Intro'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0 font-mono-tabular text-[10.5px] text-zinc-400">
                <span>
                  {activePlanItem.introDuration > 0
                    ? `${activePlanItem.introDuration.toFixed(1)}s`
                    : '0s'}
                </span>
                <ChevronRight className="w-3 h-3 text-zinc-500" />
              </div>
            </button>

            {/* Button 2: OUTRO */}
            <button
              type="button"
              onClick={() =>
                setQuickViewTarget({ kind: 'outro', itemIndex: activePlanItem.index })
              }
              title="Bấm để xem nhanh cấu hình OUTRO từ Profile"
              className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                activePlanItem.outroResolvedMeta?.enabled
                  ? 'bg-[#0B0C0E] hover:bg-white/[0.06] border-emerald-400/25 hover:border-emerald-400/50'
                  : 'bg-[#0B0C0E]/65 hover:bg-white/[0.04] border-white/[0.08]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider">
                  <Film className="w-3 h-3 text-emerald-300 shrink-0" />
                  <span className="font-bold text-emerald-200">OUTRO</span>
                  <span className="text-zinc-500">·</span>
                  <span className="text-[#E4B872] truncate">
                    {shortSourceTagLabel(activePlanItem.outroResolvedMeta?.sourceTag)}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-zinc-100 truncate mt-0.5">
                  {activePlanItem.outroResolvedMeta?.enabled
                    ? activePlanItem.outroResolvedMeta.label
                    : 'Đang tắt Outro'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0 font-mono-tabular text-[10.5px] text-zinc-400">
                <span>
                  {activePlanItem.outroDuration > 0
                    ? `${activePlanItem.outroDuration.toFixed(1)}s`
                    : '0s'}
                </span>
                <ChevronRight className="w-3 h-3 text-zinc-500" />
              </div>
            </button>

            {/* Button 3: TITLE */}
            <button
              type="button"
              onClick={() =>
                setQuickViewTarget({ kind: 'title', itemIndex: activePlanItem.index })
              }
              title="Bấm để xem nhanh nội dung Title từ Profile"
              className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                activePlanItem.titleEnabledResolved
                  ? 'bg-[#0B0C0E] hover:bg-white/[0.06] border-[#D4A359]/30 hover:border-[#D4A359]/55'
                  : 'bg-[#0B0C0E]/65 hover:bg-white/[0.04] border-white/[0.08]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider">
                  <Type className="w-3 h-3 text-[#E4B872] shrink-0" />
                  <span className="font-bold text-[#F5DFB0]">Title</span>
                  <span className="text-zinc-500">·</span>
                  <span className="text-[#E4B872] truncate">
                    {shortSourceTagLabel(activePlanItem.titleResolvedMeta?.sourceTag)}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-zinc-100 truncate mt-0.5">
                  {activePlanItem.titleEnabledResolved
                    ? activePlanItem.titleLine1 ||
                      activePlanItem.titleResolvedMeta?.templateName ||
                      activePlanItem.titleTemplateName
                    : 'Đang tắt Title'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0 font-mono-tabular text-[10.5px] text-zinc-400">
                <span>
                  {activePlanItem.titleEnabledResolved && activePlanItem.titleDuration > 0
                    ? `${activePlanItem.titleDuration.toFixed(1)}s`
                    : '0s'}
                </span>
                <ChevronRight className="w-3 h-3 text-zinc-500" />
              </div>
            </button>

            {/* Button 4: OVERLAY */}
            <button
              type="button"
              onClick={() =>
                setQuickViewTarget({ kind: 'overlay', itemIndex: activePlanItem.index })
              }
              title="Bấm để xem nhanh danh sách Overlay từ Profile"
              className={`px-2.5 py-1.5 rounded-md border text-left transition-colors cursor-pointer flex items-center justify-between gap-2 min-w-0 ${
                activePlanItem.overlayEnabledResolved
                  ? 'bg-[#0B0C0E] hover:bg-white/[0.06] border-amber-400/25 hover:border-amber-400/50'
                  : 'bg-[#0B0C0E]/65 hover:bg-white/[0.04] border-white/[0.08]'
              }`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-[9.5px] uppercase tracking-wider">
                  <Sparkles className="w-3 h-3 text-amber-300 shrink-0" />
                  <span className="font-bold text-amber-200">Overlay</span>
                  <span className="text-zinc-500">·</span>
                  <span className="text-[#E4B872] truncate">
                    {shortSourceTagLabel(activePlanItem.overlayResolvedMeta?.sourceTag)}
                  </span>
                </div>
                <div className="text-[11px] font-medium text-zinc-100 truncate mt-0.5">
                  {activePlanItem.overlayEnabledResolved
                    ? activePlanItem.overlayResolvedMeta?.summaryLabel ||
                      activePlanItem.overlayOption?.label ||
                      'Overlay đang bật'
                    : 'Đang tắt Overlay'}
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0 font-mono-tabular text-[10.5px] text-zinc-400">
                <span>
                  {activePlanItem.overlayEnabledResolved
                    ? `${activePlanItem.overlayResolvedMeta?.itemCount ?? 1} lớp`
                    : '0 lớp'}
                </span>
                <ChevronRight className="w-3 h-3 text-zinc-500" />
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Multi-Video Interactive Table — separated INTRO, OUTRO, Title, Overlay */}
      {batchPlan.length === 0 ? (
        <div className="p-6 text-center text-xs text-zinc-400 rounded-lg border border-dashed border-white/[0.08]">
          Danh sách Batch đang trống. Hãy tăng số lượng video hoặc chọn ít nhất 1 Profile nhịp cắt để tạo danh sách Batch.
        </div>
      ) : (
        <div className="w-full rounded-lg border border-white/[0.08] bg-[#13161E] overflow-x-auto lg:overflow-x-visible">
          <table className="w-full table-fixed text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-white/[0.08] bg-[#0E1015] text-[10px] uppercase tracking-wider text-zinc-400 font-medium">
                <th className="py-2 px-2 w-9">#</th>
                <th className="py-2 px-2 w-[13%]">Video &amp; Profile</th>
                <th className="py-2 px-2 w-[11%]">INTRO</th>
                <th className="py-2 px-2 w-[11%]">OUTRO</th>
                <th className="py-2 px-2 w-[12%]">Nhạc nền</th>
                <th className="py-2 px-2 w-[13%]">Title</th>
                <th className="py-2 px-2 w-[12%]">Overlay</th>
                <th className="py-2 px-2 w-[10%]">LUT màu</th>
                <th className="py-2 px-2 w-[11%] text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {batchPlan.map((item) => {
                const row = renderRows[item.itemId];
                const isSelectedRow = activePlanItem?.itemId === item.itemId;
                const musicKey = `${item.index}_music`;
                const lutKey = `${item.index}_lut`;
                const hasCustomEdits = Boolean(
                  item.metaHasOverride ||
                    item.introHasOverride ||
                    item.outroHasOverride ||
                    item.musicHasOverride ||
                    item.titleHasOverride ||
                    item.overlayHasOverride ||
                    item.lutHasOverride
                );

                return (
                  <tr
                    key={item.itemId}
                    onClick={() => onSelectPlanItemId(item.itemId)}
                    onDoubleClick={(e) => handleRowDoubleClick(e, item)}
                    title="Nháy đúp chuột để mở bảng chỉnh sửa chi tiết cho video này"
                    className={`align-top transition-colors cursor-pointer ${
                      isSelectedRow
                        ? 'bg-[#D4A359]/[0.08]'
                        : 'hover:bg-white/[0.025]'
                    }`}
                  >
                    <td className="py-2 px-2 font-mono-tabular text-zinc-400 font-semibold">
                      <div className="flex items-center gap-1">
                        <span>{item.index}</span>
                        {hasCustomEdits && (
                          <span
                            title="Video này đã có chỉnh sửa riêng"
                            className="w-1.5 h-1.5 rounded-full bg-[#D4A359] shrink-0"
                          />
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-2 min-w-0">
                      <div className="font-medium text-zinc-100 truncate">
                        {item.outputName}
                      </div>
                      <div className="text-[10px] text-zinc-400 truncate mt-0.5">
                        <span className="text-[#E4B872]">
                          {item.profile.profile.name}
                        </span>{' '}
                        · <span className="font-mono-tabular">{item.profile.sceneCount}c ({item.profile.totalDuration}s)</span>
                      </div>
                    </td>

                    {/* INTRO (separated button + quick view) */}
                    <td
                      className="py-2 px-2 min-w-0"
                      onClick={(e) => handleCellClick(e, item)}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setQuickViewTarget({ kind: 'intro', itemIndex: item.index })
                        }
                        title="Bấm xem nhanh INTRO theo Profile"
                        className={`w-full px-2 py-1 rounded border text-left cursor-pointer transition-colors min-w-0 ${
                          item.introResolvedMeta?.enabled
                            ? 'bg-[#0B0C0E]/85 hover:bg-white/[0.07] border-sky-400/20 hover:border-sky-400/45'
                            : 'bg-[#0B0C0E]/45 hover:bg-white/[0.05] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono-tabular">
                          <span className="font-semibold text-sky-300">
                            {shortSourceTagLabel(item.introResolvedMeta?.sourceTag)}
                          </span>
                          <span className="text-zinc-400">
                            {item.introDuration > 0 ? `${item.introDuration.toFixed(1)}s` : '0s'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-zinc-100 truncate mt-0.5">
                          {item.introResolvedMeta?.enabled
                            ? item.introResolvedMeta.label
                            : 'Tắt Intro'}
                        </div>
                      </button>
                    </td>

                    {/* OUTRO (separated button + quick view) */}
                    <td
                      className="py-2 px-2 min-w-0"
                      onClick={(e) => handleCellClick(e, item)}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setQuickViewTarget({ kind: 'outro', itemIndex: item.index })
                        }
                        title="Bấm xem nhanh OUTRO theo Profile"
                        className={`w-full px-2 py-1 rounded border text-left cursor-pointer transition-colors min-w-0 ${
                          item.outroResolvedMeta?.enabled
                            ? 'bg-[#0B0C0E]/85 hover:bg-white/[0.07] border-emerald-400/20 hover:border-emerald-400/45'
                            : 'bg-[#0B0C0E]/45 hover:bg-white/[0.05] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono-tabular">
                          <span className="font-semibold text-emerald-300">
                            {shortSourceTagLabel(item.outroResolvedMeta?.sourceTag)}
                          </span>
                          <span className="text-zinc-400">
                            {item.outroDuration > 0 ? `${item.outroDuration.toFixed(1)}s` : '0s'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-zinc-100 truncate mt-0.5">
                          {item.outroResolvedMeta?.enabled
                            ? item.outroResolvedMeta.label
                            : 'Tắt Outro'}
                        </div>
                      </button>
                    </td>

                    {/* MUSIC */}
                    <td
                      className="py-2 px-2 min-w-0"
                      onClick={(e) => handleCellClick(e, item)}
                    >
                      <div className="flex items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0 flex-1 text-[10.5px]">
                          {item.musicOption ? (
                            <>
                              <div className="text-zinc-200 truncate">{item.musicOption.label}</div>
                              <div className="font-mono-tabular text-[9.5px] text-zinc-400">
                                {item.musicTimelineStart.toFixed(1)}→{item.musicTimelineEnd.toFixed(1)}s · {Math.round(item.musicVolumeResolved * 100)}%
                              </div>
                            </>
                          ) : (
                            <span className="text-zinc-500">Không nhạc</span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={isRunningBatch || musicPool.length === 0}
                            onClick={() => updateVideoMusicOverride(item.index, { enabled: !item.musicOption })}
                            className={`h-5 px-1.5 rounded text-[10px] cursor-pointer ${
                              item.musicOption ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/[0.05] text-zinc-500'
                            }`}
                          >
                            {item.musicOption ? 'Bật' : 'Tắt'}
                          </button>
                          <button
                            type="button"
                            disabled={isRunningBatch}
                            onClick={() => setExpandedCellKey((cur) => (cur === musicKey ? null : musicKey))}
                            className={`h-5 px-1.5 rounded text-[10px] cursor-pointer ${
                              expandedCellKey === musicKey ? 'bg-[#D4A359]/20 text-[#E4B872]' : 'bg-white/[0.05] text-zinc-400'
                            }`}
                          >
                            Sửa
                          </button>
                        </div>
                      </div>

                      {expandedCellKey === musicKey && (
                        <div className="mt-1.5 p-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] space-y-1">
                          {musicPool.length > 0 && (
                            <select
                              disabled={isRunningBatch || !item.musicOption}
                              value={item.musicOption?.choiceId || ''}
                              onChange={(e) => updateVideoMusicOverride(item.index, { enabled: true, choiceId: e.target.value })}
                              className="w-full h-6 px-1 rounded bg-[#14171F] border border-white/[0.1] text-[10px] text-zinc-100"
                            >
                              {musicPool.map((m) => (
                                <option key={m.choiceId} value={m.choiceId}>{m.label}</option>
                              ))}
                            </select>
                          )}
                          <select
                            disabled={isRunningBatch || !item.musicOption}
                            value={item.musicTimelineMode}
                            onChange={(e) => updateVideoMusicOverride(item.index, { timelineMode: e.target.value as BatchRhythmConfig['musicTimelineMode'] })}
                            className="w-full h-6 px-1 rounded bg-[#14171F] border border-white/[0.1] text-[10px] text-zinc-200"
                          >
                            <option value="full_video">Toàn bài</option>
                            <option value="body_only">Chỉ phần thân</option>
                            <option value="custom">Tùy chỉnh</option>
                          </select>
                          <div className="flex items-center gap-1">
                            <span className="text-[9.5px] text-zinc-400">Vol</span>
                            <input
                              type="range"
                              min={0.1}
                              max={1}
                              step={0.05}
                              value={item.musicVolumeResolved}
                              onChange={(e) => updateVideoMusicOverride(item.index, { volume: Number(e.target.value) })}
                              className="flex-1 accent-[#D4A359]"
                            />
                            <span className="font-mono-tabular text-[9.5px] text-[#E4B872]">
                              {Math.round(item.musicVolumeResolved * 100)}%
                            </span>
                          </div>
                        </div>
                      )}
                    </td>

                    {/* TITLE (clickable button opening Quick-View + fast toggle) */}
                    <td
                      className="py-2 px-2 min-w-0"
                      onClick={(e) => handleCellClick(e, item)}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setQuickViewTarget({ kind: 'title', itemIndex: item.index })
                        }
                        title="Bấm xem nhanh & chỉnh Title theo Profile"
                        className={`w-full px-2 py-1 rounded border text-left cursor-pointer transition-colors min-w-0 ${
                          item.titleEnabledResolved
                            ? 'bg-[#0B0C0E]/85 hover:bg-white/[0.07] border-[#D4A359]/25 hover:border-[#D4A359]/50'
                            : 'bg-[#0B0C0E]/45 hover:bg-white/[0.05] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono-tabular">
                          <span className="font-semibold text-[#E4B872] truncate">
                            {shortSourceTagLabel(item.titleResolvedMeta?.sourceTag)}
                          </span>
                          <span className="text-zinc-400 shrink-0">
                            {item.titleEnabledResolved && item.titleDuration > 0
                              ? `${item.titleDuration.toFixed(1)}s`
                              : 'Tắt'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-zinc-100 truncate mt-0.5">
                          {item.titleEnabledResolved
                            ? item.titleLine1 ||
                              item.titleResolvedMeta?.templateName ||
                              item.titleTemplateName
                            : 'Tắt Title'}
                        </div>
                      </button>
                    </td>

                    {/* OVERLAY (clickable button opening Quick-View — supports Template + MOV) */}
                    <td
                      className="py-2 px-2 min-w-0"
                      onClick={(e) => handleCellClick(e, item)}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setQuickViewTarget({ kind: 'overlay', itemIndex: item.index })
                        }
                        title="Bấm xem nhanh danh sách Overlay theo Profile"
                        className={`w-full px-2 py-1 rounded border text-left cursor-pointer transition-colors min-w-0 ${
                          item.overlayEnabledResolved
                            ? 'bg-[#0B0C0E]/85 hover:bg-white/[0.07] border-amber-400/25 hover:border-amber-400/50'
                            : 'bg-[#0B0C0E]/45 hover:bg-white/[0.05] border-white/[0.07]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono-tabular">
                          <span className="font-semibold text-amber-300 truncate">
                            {shortSourceTagLabel(item.overlayResolvedMeta?.sourceTag)}
                          </span>
                          <span className="text-zinc-400 shrink-0">
                            {item.overlayEnabledResolved
                              ? `${item.overlayResolvedMeta?.itemCount ?? 1} lớp`
                              : 'Tắt'}
                          </span>
                        </div>
                        <div className="text-[10.5px] text-zinc-100 truncate mt-0.5">
                          {item.overlayEnabledResolved
                            ? item.overlayResolvedMeta?.summaryLabel ||
                              item.overlayOption?.label ||
                              'Overlay bật'
                            : 'Tắt Overlay'}
                        </div>
                      </button>
                    </td>

                    {/* LUT */}
                    <td
                      className="py-2 px-2 min-w-0"
                      onClick={(e) => handleCellClick(e, item)}
                    >
                      <div className="flex items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0 flex-1 text-[10.5px]">
                          {item.lutEnabledResolved && item.lutOption ? (
                            <>
                              <div className="text-zinc-200 truncate">{item.lutOption.label}</div>
                              <div className="font-mono-tabular text-[9.5px] text-zinc-400">
                                {Math.round(item.lutIntensity * 100)}% · {item.lutApplyScope === 'all_video' ? 'Toàn vid' : item.lutApplyScope === 'body_only' ? 'Thân' : 'Tùy chỉnh'}
                              </div>
                            </>
                          ) : (
                            <span className="text-zinc-500">Tắt LUT</span>
                          )}
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            disabled={isRunningBatch || lutPool.length === 0}
                            onClick={() => updateVideoLutOverride(item.index, { enabled: !item.lutEnabledResolved })}
                            className={`h-5 px-1.5 rounded text-[10px] cursor-pointer ${
                              item.lutEnabledResolved ? 'bg-emerald-500/15 text-emerald-300' : 'bg-white/[0.05] text-zinc-500'
                            }`}
                          >
                            {item.lutEnabledResolved ? 'Bật' : 'Tắt'}
                          </button>
                          {config.lutMode !== 'per_video' && (
                            <button
                              type="button"
                              disabled={isRunningBatch || lutPool.length === 0}
                              onClick={() => setExpandedCellKey((cur) => (cur === lutKey ? null : lutKey))}
                              className={`h-5 px-1.5 rounded text-[10px] cursor-pointer ${
                                expandedCellKey === lutKey ? 'bg-[#D4A359]/20 text-[#E4B872]' : 'bg-white/[0.05] text-zinc-400'
                              }`}
                            >
                              Sửa
                            </button>
                          )}
                        </div>
                      </div>

                      {(config.lutMode === 'per_video' || expandedCellKey === lutKey) && lutPool.length > 0 && (
                        <div className="mt-1.5 p-1.5 rounded bg-[#0B0C0E] border border-white/[0.1] space-y-1">
                          <select
                            disabled={isRunningBatch || !item.lutEnabledResolved}
                            value={item.lutOption?.choiceId || ''}
                            onChange={(e) => updateVideoLutOverride(item.index, { enabled: true, choiceId: e.target.value })}
                            className="w-full h-6 px-1 rounded bg-[#14171F] border border-white/[0.1] text-[10px] text-zinc-100"
                          >
                            {lutPool.map((l) => (
                              <option key={l.choiceId} value={l.choiceId}>{l.label}</option>
                            ))}
                          </select>
                          <select
                            disabled={isRunningBatch || !item.lutEnabledResolved}
                            value={item.lutApplyScope}
                            onChange={(e) => updateVideoLutOverride(item.index, { applyScope: e.target.value as BatchLutApplyScope })}
                            className="w-full h-6 px-1 rounded bg-[#14171F] border border-white/[0.1] text-[10px] text-zinc-200"
                          >
                            <option value="body_only">Chỉ thân</option>
                            <option value="all_video">Toàn video</option>
                            <option value="custom_window">Tùy chỉnh</option>
                          </select>
                        </div>
                      )}
                    </td>

                    {/* ACTION */}
                    <td
                      className="py-2 px-2 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {row?.state === 'rendering' ? (
                        <span className="font-mono-tabular text-[10.5px] text-[#E4B872] font-semibold">
                          {row.progressPercent}%
                        </span>
                      ) : row?.state === 'done' && row.output ? (
                        <div className="inline-flex items-center gap-1">
                          <span className="font-mono-tabular text-[10px] text-emerald-300">
                            {formatBytesLocal(row.output.sizeBytes)}
                          </span>
                          <button
                            type="button"
                            onClick={() => onDownloadSingleOutput(row.output!)}
                            className="h-6 px-2 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-[10px] font-medium inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Download className="w-2.5 h-2.5" />
                            <span>Tải</span>
                          </button>
                          {onRemoveBatchItem && (
                            <button
                              type="button"
                              disabled={isRunningBatch}
                              onClick={() => onRemoveBatchItem(item)}
                              title="Xóa video này khỏi danh sách Batch"
                              className="w-6 h-6 rounded bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] disabled:opacity-40 text-zinc-400 hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      ) : row?.state === 'error' ? (
                        <div className="inline-flex items-center gap-1">
                          <span title={row.errorMessage} className="text-[10px] text-red-400">
                            Lỗi
                          </span>
                          {onRemoveBatchItem && (
                            <button
                              type="button"
                              disabled={isRunningBatch}
                              onClick={() => onRemoveBatchItem(item)}
                              title="Xóa video này khỏi danh sách Batch"
                              className="w-6 h-6 rounded bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] disabled:opacity-40 text-zinc-400 hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="inline-flex items-center gap-1">
                          <span className="font-mono-tabular text-[10.5px] text-zinc-400 mr-0.5">
                            {item.totalDuration.toFixed(1)}s
                          </span>
                          {onOpenItemDetailEditor && (
                            <button
                              type="button"
                              disabled={isRunningBatch}
                              onClick={() => {
                                onSelectPlanItemId(item.itemId);
                                onOpenItemDetailEditor(item);
                              }}
                              title="Chỉnh sửa chi tiết video này (hoặc nháy đúp vào dòng)"
                              className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] disabled:opacity-40 text-zinc-100 text-[10px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <SlidersHorizontal className="w-2.5 h-2.5 text-[#E4B872]" />
                              <span>Chi tiết</span>
                            </button>
                          )}
                          {onRemoveBatchItem && (
                            <button
                              type="button"
                              disabled={isRunningBatch}
                              onClick={() => onRemoveBatchItem(item)}
                              title="Xóa video này khỏi danh sách Batch"
                              className="w-6 h-6 rounded bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] disabled:opacity-40 text-zinc-400 hover:text-rose-300 inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Quick-View Popover for INTRO, OUTRO, Title, and Overlay */}
      {quickViewTarget && quickViewItem && (
        <BatchProfileQuickViewPopover
          kind={quickViewTarget.kind}
          item={quickViewItem}
          isRunningBatch={isRunningBatch}
          introPool={introPool}
          outroPool={outroPool}
          titleTemplates={titleTemplates}
          overlayPool={overlayPool}
          onClose={() => setQuickViewTarget(null)}
          onOpenProfileVariants={onOpenProfileVariants}
          updateVideoSlotOverride={updateVideoSlotOverride}
          updateVideoTitleOverride={updateVideoTitleOverride}
          updateVideoOverlayOverride={updateVideoOverlayOverride}
        />
      )}
    </div>
  );
};

export const BatchRhythmTableDock = React.memo(BatchRhythmTableDockInner);
