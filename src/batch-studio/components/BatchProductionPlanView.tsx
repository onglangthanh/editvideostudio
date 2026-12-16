import React, { useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileCheck2,
  Film,
  Info,
  Loader2,
  Play,
} from 'lucide-react';
import { downloadProductionPlanPng } from '../batchPlanPngRenderer';
import {
  FOOTAGE_GROUP_LABELS,
  ProductionPlanSnapshot,
} from '../types';

interface BatchProductionPlanViewProps {
  snapshot: ProductionPlanSnapshot;
  onBackToEditingRoom: () => void;
  onJumpToVideoInEditor: (videoId: string) => void;
  onConfirmAndStartRender: (approvedSnapshot: ProductionPlanSnapshot) => Promise<void>;
  onNotify?: (msg: string) => void;
}

function formatBytesHuman(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

export const BatchProductionPlanView: React.FC<BatchProductionPlanViewProps> = ({
  snapshot,
  onBackToEditingRoom,
  onJumpToVideoInEditor,
  onConfirmAndStartRender,
  onNotify,
}) => {
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    if (snapshot.videos[0]) init[snapshot.videos[0].id] = true;
    return init;
  });
  const [exportingPng, setExportingPng] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const toggleExpand = (id: string) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleDownloadPng = async () => {
    setExportingPng(true);
    try {
      const pageCount = await downloadProductionPlanPng(snapshot);
      onNotify?.(
        pageCount > 1
          ? `Đã tải ${pageCount} ảnh PNG Kế hoạch sản xuất.`
          : 'Đã tải Production Plan PNG về máy.'
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Không thể tạo ảnh Production Plan.'
      );
    } finally {
      setExportingPng(false);
    }
  };

  const handleConfirm = async () => {
    if (snapshot.errorCount > 0 || snapshot.totalVideos === 0) return;
    setConfirming(true);
    try {
      const approved: ProductionPlanSnapshot = {
        ...JSON.parse(JSON.stringify(snapshot)),
        approvedAt: Date.now(),
      };
      await onConfirmAndStartRender(approved);
    } finally {
      setConfirming(false);
    }
  };

  const blocked = snapshot.errorCount > 0 || snapshot.totalVideos === 0;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0B0C0E]">
      {/* Sub-header Bar */}
      <div className="px-4 py-3 bg-[#101218] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-[#D4A359]" />
            <span>Kế hoạch sản xuất Batch (Production Plan)</span>
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            Rà soát toàn bộ thành phần, tài nguyên, thời lượng và danh sách cảnh của từng video trước khi xác nhận Render.
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onBackToEditingRoom}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại chỉnh sửa</span>
          </button>

          <button
            type="button"
            disabled={exportingPng || snapshot.totalVideos === 0}
            onClick={() => void handleDownloadPng()}
            className="h-8 px-3.5 rounded-lg bg-[#1A1E29] hover:bg-[#232838] border border-white/[0.12] text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            {exportingPng ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872]" />
            ) : (
              <Download className="w-3.5 h-3.5 text-[#E4B872]" />
            )}
            <span>Tải Production Plan (.png)</span>
          </button>

          <button
            type="button"
            disabled={blocked || confirming}
            onClick={() => void handleConfirm()}
            title={
              blocked
                ? 'Hãy xử lý hết lỗi tài nguyên trước khi Render'
                : 'Khóa kế hoạch và chuyển sang hàng đợi Render & Xuất file'
            }
            className="h-8 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 disabled:cursor-not-allowed text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            {confirming ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            <span>Confirm &amp; Start Render</span>
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Top KPI Summary Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-3 rounded-xl bg-[#13161E] border border-white/[0.08]">
            <div className="text-[11px] text-zinc-400">Tổng số Video</div>
            <div className="text-lg font-bold text-[#E4B872] font-mono-tabular mt-1">
              {snapshot.totalVideos} video
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#13161E] border border-white/[0.08]">
            <div className="text-[11px] text-zinc-400">Tổng thời lượng</div>
            <div className="text-lg font-bold text-sky-300 font-mono-tabular mt-1">
              {snapshot.totalDurationSec.toFixed(1)}s
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#13161E] border border-white/[0.08]">
            <div className="text-[11px] text-zinc-400">Tỷ lệ &amp; Phân giải</div>
            <div className="text-sm font-semibold text-white mt-1.5">
              {snapshot.aspectRatioSummary} · {snapshot.resolutionSummary}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#13161E] border border-white/[0.08]">
            <div className="text-[11px] text-zinc-400">Dung lượng ước tính</div>
            <div className="text-lg font-bold text-purple-300 font-mono-tabular mt-1">
              ~{formatBytesHuman(snapshot.estimatedTotalSizeBytes)}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#13161E] border border-white/[0.08]">
            <div className="text-[11px] text-zinc-400">Trạng thái kiểm tra</div>
            <div className="mt-1.5 flex items-center gap-2 text-xs font-semibold">
              {snapshot.errorCount > 0 ? (
                <span className="text-rose-300 inline-flex items-center gap-1">
                  <AlertCircle className="w-4 h-4" />
                  {snapshot.errorCount} lỗi cần sửa
                </span>
              ) : snapshot.warningCount > 0 ? (
                <span className="text-amber-300 inline-flex items-center gap-1">
                  <AlertTriangle className="w-4 h-4" />
                  Đạt · {snapshot.warningCount} cảnh báo
                </span>
              ) : (
                <span className="text-emerald-300 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" />
                  100% Sẵn sàng
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Validation Issues Panel */}
        {snapshot.issues.length > 0 && (
          <div className="p-3.5 rounded-xl bg-[#13161E] border border-white/[0.08] space-y-2">
            <div className="text-xs font-semibold text-white flex items-center justify-between">
              <span>Danh sách kiểm tra tài nguyên &amp; cảnh báo ({snapshot.issues.length})</span>
              <div className="flex items-center gap-2 text-[11px]">
                <span className="text-rose-300">{snapshot.errorCount} Lỗi</span>
                <span className="text-amber-300">{snapshot.warningCount} Cảnh báo</span>
                <span className="text-zinc-400">{snapshot.infoCount} Thông tin</span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
              {snapshot.issues.map((iss) => (
                <div
                  key={iss.id}
                  className={`p-2 rounded-lg border text-[11px] flex items-center justify-between gap-2 ${
                    iss.severity === 'error'
                      ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                      : iss.severity === 'warning'
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                      : 'bg-[#0B0C0E] border-white/[0.06] text-zinc-300'
                  }`}
                >
                  <div className="flex items-start gap-1.5 min-w-0">
                    {iss.severity === 'error' ? (
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-400" />
                    ) : iss.severity === 'warning' ? (
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                    ) : (
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5 text-sky-400" />
                    )}
                    <span className="truncate">{iss.message}</span>
                  </div>
                  {iss.videoId && (
                    <button
                      type="button"
                      onClick={() => onJumpToVideoInEditor(iss.videoId!)}
                      className="px-2 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[10.5px] text-white shrink-0 cursor-pointer"
                    >
                      Sửa {iss.videoCode}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Per-Video Breakdown Cards */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold text-zinc-200 uppercase tracking-wide">
              Chi tiết từng Video ({snapshot.videos.length})
            </h3>
            <div className="flex items-center gap-2 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  const next: Record<string, boolean> = {};
                  for (const v of snapshot.videos) next[v.id] = true;
                  setExpandedIds(next);
                }}
                className="text-[#E4B872] hover:underline cursor-pointer"
              >
                Mở rộng tất cả
              </button>
              <span className="text-zinc-600">|</span>
              <button
                type="button"
                onClick={() => setExpandedIds({})}
                className="text-zinc-400 hover:text-white cursor-pointer"
              >
                Thu gọn tất cả
              </button>
            </div>
          </div>

          {snapshot.videos.map((video, idx) => {
            const br = snapshot.videoBreakdowns[idx];
            const isOpen = Boolean(expandedIds[video.id]);
            return (
              <div
                key={video.id}
                className="rounded-xl bg-[#13161E] border border-white/[0.08] overflow-hidden"
              >
                <div className="p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="px-2 py-1 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-[11px] font-semibold text-[#E4B872]">
                      {br.code}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {br.name}{' '}
                        <span className="text-zinc-400 font-normal font-mono-tabular">
                          → {br.outputFilename}
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-400 flex flex-wrap gap-2 mt-0.5">
                        <span>{br.totalDurationSec.toFixed(1)}s</span>
                        <span>· {br.sceneCount} cảnh</span>
                        <span>· {br.aspectRatio} ({br.exportResolution.toUpperCase()} {br.fps}fps)</span>
                        <span>· ~{formatBytesHuman(br.estimatedSizeBytes)}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {br.errorCount > 0 ? (
                      <span className="px-2 py-0.5 rounded bg-rose-500/15 border border-rose-500/35 text-[10.5px] text-rose-200">
                        {br.errorCount} Lỗi
                      </span>
                    ) : br.warningCount > 0 ? (
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-[10.5px] text-amber-200">
                        {br.warningCount} Cảnh báo
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-[10.5px] text-emerald-200">
                        Sẵn sàng
                      </span>
                    )}

                    <button
                      type="button"
                      onClick={() => onJumpToVideoInEditor(video.id)}
                      className="h-7 px-2.5 rounded bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] text-zinc-200 cursor-pointer"
                    >
                      Chỉnh sửa
                    </button>

                    <button
                      type="button"
                      onClick={() => toggleExpand(video.id)}
                      className="h-7 px-2 rounded bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 inline-flex items-center gap-1 text-[11px] cursor-pointer"
                    >
                      <span>Chi tiết</span>
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="border-t border-white/[0.06] p-3 bg-[#0E1016] space-y-2.5 text-[11px]">
                    {/* Layer Composition Matrix */}
                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-7 gap-2">
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">1. Intro</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.introLabel}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">2. Main Video</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.sceneCount} cảnh ({br.bodyDurationSec.toFixed(1)}s)
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">3. Title</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.titleLabel}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">4. Overlay</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.overlaySummary}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">5. Voice</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.voiceSummary}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">6. Nhạc nền</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.musicSummary}
                        </div>
                      </div>
                      <div className="p-2 rounded-lg bg-[#13161E] border border-white/[0.06]">
                        <div className="text-zinc-400 text-[10px]">7. Outro &amp; LUT</div>
                        <div className="text-zinc-100 font-medium truncate mt-0.5">
                          {br.outroLabel} · {br.lutLabel}
                        </div>
                      </div>
                    </div>

                    {/* Scene Breakdown Table */}
                    <div className="overflow-x-auto rounded-lg border border-white/[0.06]">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#13161E] text-zinc-400 text-[10.5px]">
                            <th className="py-1.5 px-2.5 font-medium">STT</th>
                            <th className="py-1.5 px-2.5 font-medium">Tên Footage</th>
                            <th className="py-1.5 px-2.5 font-medium">Nhóm</th>
                            <th className="py-1.5 px-2.5 font-medium">In → Out</th>
                            <th className="py-1.5 px-2.5 font-medium">Thời lượng</th>
                            <th className="py-1.5 px-2.5 font-medium">Tốc độ / Lặp</th>
                            <th className="py-1.5 px-2.5 font-medium">Chuyển cảnh</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/[0.05]">
                          {video.scenes.map((sc, sIdx) => (
                            <tr key={sc.sceneId} className="hover:bg-white/[0.02]">
                              <td className="py-1.5 px-2.5 font-mono-tabular text-[#E4B872]">
                                #{sIdx + 1}
                              </td>
                              <td className="py-1.5 px-2.5 text-zinc-100 font-medium">
                                <span className="inline-flex items-center gap-1.5">
                                  <Film className="w-3 h-3 text-zinc-400" />
                                  <span>{sc.sourceName}</span>
                                </span>
                              </td>
                              <td className="py-1.5 px-2.5 text-zinc-300">
                                {FOOTAGE_GROUP_LABELS[sc.footageGroup] || 'Chưa phân nhóm'}
                              </td>
                              <td className="py-1.5 px-2.5 font-mono-tabular text-zinc-300">
                                {sc.inPoint.toFixed(1)}s → {sc.outPoint.toFixed(1)}s
                              </td>
                              <td className="py-1.5 px-2.5 font-mono-tabular text-sky-300">
                                {sc.duration.toFixed(2)}s
                              </td>
                              <td className="py-1.5 px-2.5 text-zinc-400">
                                {sc.speed}x {sc.loop ? '· Tự lặp' : ''}
                              </td>
                              <td className="py-1.5 px-2.5 text-zinc-300">
                                {sc.transitionIn === 'none'
                                  ? 'Cắt thẳng'
                                  : `${sc.transitionIn} (${sc.transitionDuration.toFixed(1)}s)`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
