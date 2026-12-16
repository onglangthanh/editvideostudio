import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArrowLeft,
  CheckCircle2,
  Download,
  FolderCheck,
  FolderOpen,
  Loader2,
  Play,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import type {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../../music-sync/batchRhythmEngine';
import {
  ExportCancelledError,
  ExportController,
} from '../../render-engine/exportManager';
import {
  deleteOpfsExportFile,
  readOpfsExportFile,
} from '../../render-engine/opfsStorage';
import type { MediaAsset } from '../../types/studio';
import type {
  BrandLogoAsset,
  CubeLutAsset,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../../types/template';
import { buildZipStoreArchive, computeBlobCrc32 } from '../../utils/zipStore';
import { compileBatchVideoToProject, computeBatchVideoDurations } from '../batchCompiler';
import {
  getDirectoryPickerSupport,
  pickRenderOutputDirectory,
  sanitizeOutputBasename,
  writeBlobToDirectoryWithCollisionSafeName,
} from '../batchStorage';
import type {
  BatchProjectStatus,
  ProductionPlanSnapshot,
  RenderQueueVideoJob,
} from '../types';

interface BatchRenderExportViewProps {
  snapshot: ProductionPlanSnapshot;
  mediaById: Map<string, MediaAsset>;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allLuts: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  onBatchStatusChange: (status: BatchProjectStatus) => void;
  onBackToPlan: () => void;
  onBackToEditingRoom: () => void;
  onNotify?: (msg: string) => void;
}

function formatBytesHuman(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '—';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const BatchRenderExportView: React.FC<BatchRenderExportViewProps> = ({
  snapshot,
  mediaById,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  allLuts,
  sharedConfig,
  brandLogos,
  titleTemplates,
  onBatchStatusChange,
  onBackToPlan,
  onBackToEditingRoom,
  onNotify,
}) => {
  const [outputDirHandle, setOutputDirHandle] =
    useState<FileSystemDirectoryHandle | null>(null);
  const [dirErrorNotice, setDirErrorNotice] = useState<string | null>(null);
  const [autoDownloadWithoutFolder, setAutoDownloadWithoutFolder] =
    useState<boolean>(false);

  const [jobs, setJobs] = useState<RenderQueueVideoJob[]>(() =>
    snapshot.videos.map((v, idx) => {
      const br = snapshot.videoBreakdowns[idx];
      const dur = br?.totalDurationSec ?? computeBatchVideoDurations(v).totalDuration;
      return {
        videoId: v.id,
        index: v.index,
        code: v.code,
        outputFilename: br?.outputFilename || `Video_${String(v.index).padStart(3, '0')}.mp4`,
        status: 'pending',
        progressPercent: 0,
        stageLabel: 'Chờ trong hàng đợi',
        durationSec: dur,
      };
    })
  );

  const [isRunning, setIsRunning] = useState(false);
  const [isBuildingZip, setIsBuildingZip] = useState(false);
  const [zipLabel, setZipLabel] = useState('');

  const controllerRef = useRef<ExportController | null>(null);
  const cancelFlagRef = useRef(false);
  const memoryBlobMapRef = useRef<Map<string, Blob>>(new Map());
  const opfsFilesRef = useRef<Set<string>>(new Set());

  const pickerSupport = useMemo(() => getDirectoryPickerSupport(), []);
  const [pickerBlockedAtRuntime, setPickerBlockedAtRuntime] = useState(false);
  const folderPickerAvailable = pickerSupport.supported && !pickerBlockedAtRuntime;

  useEffect(() => {
    const opfsSet = opfsFilesRef.current;
    const memMap = memoryBlobMapRef.current;
    return () => {
      cancelFlagRef.current = true;
      controllerRef.current?.cancel();
      for (const f of opfsSet) {
        void deleteOpfsExportFile(f);
      }
      opfsSet.clear();
      memMap.clear();
    };
  }, []);

  const summary = useMemo(() => {
    let done = 0;
    let err = 0;
    let pending = 0;
    let rendering = 0;
    let cancelled = 0;
    let totalBytes = 0;
    for (const j of jobs) {
      if (j.status === 'done') {
        done++;
        totalBytes += j.sizeBytes || 0;
      } else if (j.status === 'error') {
        err++;
      } else if (j.status === 'rendering') {
        rendering++;
      } else if (j.status === 'cancelled') {
        cancelled++;
      } else {
        pending++;
      }
    }
    return {
      total: jobs.length,
      done,
      err,
      pending,
      rendering,
      cancelled,
      totalBytes,
    };
  }, [jobs]);

  const syncBatchStatusFromJobs = (nextJobs: RenderQueueVideoJob[]) => {
    const total = nextJobs.length;
    const doneCount = nextJobs.filter((j) => j.status === 'done').length;
    const errCount = nextJobs.filter(
      (j) => j.status === 'error' || j.status === 'cancelled'
    ).length;

    if (doneCount === total && total > 0) {
      onBatchStatusChange('completed');
    } else if (doneCount > 0 && errCount > 0) {
      onBatchStatusChange('partially_completed');
    } else if (errCount > 0 && doneCount === 0) {
      onBatchStatusChange('failed');
    }
  };

  const handleChooseOutputFolder = async () => {
    setDirErrorNotice(null);
    const res = await pickRenderOutputDirectory();
    if (res.handle) {
      setOutputDirHandle(res.handle);
      onNotify?.(`Đã chọn thư mục xuất file: "${res.handle.name}"`);
    } else if (res.fallbackToDirectMode) {
      setPickerBlockedAtRuntime(true);
      setAutoDownloadWithoutFolder(true);
      onNotify?.(
        res.error ||
          'Đã chuyển sang chế độ lưu / tải xuống trực tiếp hoặc đóng gói ZIP.'
      );
    } else if (res.error) {
      setDirErrorNotice(res.error);
    }
  };

  const getVideoBlobByJob = async (job: RenderQueueVideoJob): Promise<Blob | null> => {
    if (job.opfsFileName) {
      try {
        return await readOpfsExportFile(job.opfsFileName);
      } catch {
        // Fallback to memory map
      }
    }
    return memoryBlobMapRef.current.get(job.videoId) ?? null;
  };

  const executeJobIds = async (targetVideoIds: string[]) => {
    if (isRunning || targetVideoIds.length === 0) return;

    cancelFlagRef.current = false;
    setIsRunning(true);
    onBatchStatusChange('rendering');

    let latestJobs: RenderQueueVideoJob[] = jobs.map((j) =>
      targetVideoIds.includes(j.videoId)
        ? {
            ...j,
            status: 'pending',
            progressPercent: 0,
            stageLabel: 'Đang chuẩn bị Render...',
            errorMessage: undefined,
          }
        : j
    );
    setJobs(latestJobs);

    const updateJob = (
      videoId: string,
      patch: Partial<RenderQueueVideoJob>
    ) => {
      latestJobs = latestJobs.map((j) =>
        j.videoId === videoId ? { ...j, ...patch } : j
      );
      setJobs(latestJobs);
    };

    for (const videoId of targetVideoIds) {
      if (cancelFlagRef.current) {
        updateJob(videoId, {
          status: 'cancelled',
          stageLabel: 'Đã dừng bởi người dùng',
        });
        continue;
      }

      const vIdx = snapshot.videos.findIndex((v) => v.id === videoId);
      const video = vIdx >= 0 ? snapshot.videos[vIdx] : undefined;
      const job = latestJobs.find((j) => j.videoId === videoId);
      if (!video || !job) continue;

      updateJob(videoId, {
        status: 'rendering',
        progressPercent: 2,
        stageLabel: 'Đang biên dịch timeline độc lập...',
        startedAt: Date.now(),
        errorMessage: undefined,
      });

      const controller = new ExportController();
      controllerRef.current = controller;

      try {
        const compiled = compileBatchVideoToProject({
          video,
          mediaById,
          introPool,
          outroPool,
          musicPool,
          overlayPool,
          lutPool,
          allLuts,
          sharedConfig,
          brandLogos,
          titleTemplates,
        });

        const baseName = sanitizeOutputBasename(job.outputFilename, job.code);
        const result = await controller.exportProject(
          compiled.project,
          video.exportResolution,
          {
            onStage: (label, pct) => {
              updateJob(videoId, {
                stageLabel: label,
                progressPercent: Math.max(2, Math.min(96, Math.round(pct))),
              });
            },
          },
          {
            explicitFilename: baseName,
            retainOpfsFile: true,
            jobIdPrefix: `batch_${video.index}`,
          }
        );

        if (cancelFlagRef.current) {
          if (result.opfsFileName) {
            void deleteOpfsExportFile(result.opfsFileName);
          }
          updateJob(videoId, {
            status: 'cancelled',
            stageLabel: 'Đã dừng bởi người dùng',
          });
          continue;
        }

        updateJob(videoId, {
          progressPercent: 97,
          stageLabel: 'Đang tính checksum & lưu file...',
        });

        const crc32 = await computeBlobCrc32(result.blob).catch(() => undefined);

        if (result.opfsFileName) {
          opfsFilesRef.current.add(result.opfsFileName);
        } else {
          memoryBlobMapRef.current.set(videoId, result.blob);
        }

        let savedDestination: RenderQueueVideoJob['savedDestination'] = 'opfs_zip';
        let savedFileName = job.outputFilename;

        if (outputDirHandle) {
          try {
            savedFileName = await writeBlobToDirectoryWithCollisionSafeName(
              outputDirHandle,
              job.outputFilename,
              result.blob
            );
            savedDestination = 'directory';
          } catch (dirErr) {
            setDirErrorNotice(
              dirErr instanceof Error
                ? `Không thể ghi trực tiếp vào thư mục (${dirErr.message}). File vẫn được giữ an toàn để tải về / đóng gói ZIP.`
                : 'Không thể ghi vào thư mục đã chọn.'
            );
            if (autoDownloadWithoutFolder) {
              triggerDownloadBlob(result.blob, job.outputFilename);
              savedDestination = 'download';
            }
          }
        } else if (autoDownloadWithoutFolder) {
          triggerDownloadBlob(result.blob, job.outputFilename);
          savedDestination = 'download';
        }

        updateJob(videoId, {
          status: 'done',
          progressPercent: 100,
          stageLabel:
            savedDestination === 'directory'
              ? `Đã lưu vào thư mục: ${savedFileName}`
              : savedDestination === 'download'
              ? 'Hoàn tất & đã tải xuống'
              : 'Hoàn tất (sẵn sàng tải / ZIP)',
          sizeBytes: result.blob.size,
          crc32,
          opfsFileName: result.opfsFileName,
          savedDestination,
          savedFileName,
          finishedAt: Date.now(),
        });
      } catch (err) {
        if (err instanceof ExportCancelledError || cancelFlagRef.current) {
          updateJob(videoId, {
            status: 'cancelled',
            stageLabel: 'Đã hủy ngang',
          });
        } else {
          updateJob(videoId, {
            status: 'error',
            stageLabel: 'Render thất bại',
            errorMessage:
              err instanceof Error ? err.message : 'Lỗi không xác định khi Render.',
            finishedAt: Date.now(),
          });
        }
      } finally {
        controllerRef.current = null;
      }
    }

    setIsRunning(false);
    syncBatchStatusFromJobs(latestJobs);
  };

  const handleStartAllPending = () => {
    const ids = jobs
      .filter((j) => j.status === 'pending' || j.status === 'cancelled')
      .map((j) => j.videoId);
    if (ids.length === 0) {
      onNotify?.('Không còn video nào chờ Render.');
      return;
    }
    void executeJobIds(ids);
  };

  const handleRetryFailedOnly = () => {
    const ids = jobs
      .filter((j) => j.status === 'error' || j.status === 'cancelled')
      .map((j) => j.videoId);
    if (ids.length === 0) return;
    void executeJobIds(ids);
  };

  const handleRetrySingle = (videoId: string) => {
    void executeJobIds([videoId]);
  };

  const handleStopRender = () => {
    cancelFlagRef.current = true;
    controllerRef.current?.cancel();
    onNotify?.('Đang dừng hàng đợi Render...');
  };

  const handleDownloadSingleFile = async (job: RenderQueueVideoJob) => {
    const blob = await getVideoBlobByJob(job);
    if (!blob) {
      onNotify?.(`File "${job.outputFilename}" không còn trong bộ nhớ đệm. Hãy Render lại video này.`);
      return;
    }
    triggerDownloadBlob(blob, job.savedFileName || job.outputFilename);
  };

  const handleDownloadZipArchive = async () => {
    const succeeded = jobs.filter((j) => j.status === 'done');
    if (succeeded.length === 0 || isBuildingZip) return;

    setIsBuildingZip(true);
    setZipLabel('Đang gom các file MP4...');
    try {
      const entries: Array<{ filename: string; blob: Blob; crc32?: number }> = [];
      for (const job of succeeded) {
        const blob = await getVideoBlobByJob(job);
        if (!blob) continue;
        entries.push({
          filename: job.savedFileName || job.outputFilename,
          blob,
          crc32: job.crc32,
        });
      }
      if (entries.length === 0) {
        onNotify?.('Không tìm thấy dữ liệu MP4 để đóng gói ZIP.');
        return;
      }
      const res = await buildZipStoreArchive(entries, (done, total, curName) => {
        setZipLabel(`Đóng gói ${done}/${total}: ${curName}`);
      });
      const cleanBatch = sanitizeOutputBasename(snapshot.batchName, 'Batch_Output');
      triggerDownloadBlob(res.blob, `${cleanBatch}_${entries.length}videos.zip`);
      onNotify?.(`Đã tải gói ZIP gồm ${entries.length} video hoàn tất.`);
    } catch (err) {
      onNotify?.(
        err instanceof Error ? err.message : 'Lỗi khi tạo tệp ZIP.'
      );
    } finally {
      setIsBuildingZip(false);
      setZipLabel('');
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#0B0C0E]">
      {/* Header Control Bar */}
      <div className="px-4 py-3 bg-[#101218] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <div className="text-sm font-semibold text-white flex items-center gap-2">
            <span>Render &amp; Xuất File Hàng Loạt</span>
            <span className="px-2 py-0.5 rounded bg-[#181B24] border border-white/[0.08] text-[11px] font-mono-tabular text-[#E4B872]">
              {summary.done}/{summary.total} hoàn tất
            </span>
          </div>
          <div className="text-[11px] text-zinc-400 mt-0.5">
            Render tuần tự trực tiếp từ Kế hoạch sản xuất đã duyệt ({snapshot.batchName}).
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isRunning}
            onClick={onBackToPlan}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-45 border border-white/[0.1] text-xs text-zinc-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Kế hoạch sản xuất</span>
          </button>

          <button
            type="button"
            disabled={isRunning}
            onClick={onBackToEditingRoom}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-45 border border-white/[0.1] text-xs text-zinc-200 cursor-pointer"
          >
            Về Phòng biên tập
          </button>

          {isRunning ? (
            <button
              type="button"
              onClick={handleStopRender}
              className="h-8 px-4 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Dừng Render</span>
            </button>
          ) : (
            <>
              {(summary.err > 0 || summary.cancelled > 0) && (
                <button
                  type="button"
                  onClick={handleRetryFailedOnly}
                  className="h-8 px-3.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry {summary.err + summary.cancelled} video lỗi</span>
                </button>
              )}

              {summary.pending > 0 && (
                <button
                  type="button"
                  onClick={handleStartAllPending}
                  className="h-8 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Bắt đầu Render ({summary.pending} video)</span>
                </button>
              )}

              {summary.done > 0 && (
                <button
                  type="button"
                  disabled={isBuildingZip}
                  onClick={() => void handleDownloadZipArchive()}
                  className="h-8 px-3.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-100 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isBuildingZip ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Archive className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isBuildingZip
                      ? zipLabel || 'Đang nén ZIP...'
                      : `Tải ZIP (${summary.done} video)`}
                  </span>
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Main Workspace */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* Destination Folder Picker & Export Strategy Card */}
        <div className="p-3.5 rounded-xl bg-[#13161E] border border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-white flex items-center gap-2">
              {outputDirHandle ? (
                <FolderCheck className="w-4 h-4 text-emerald-400" />
              ) : (
                <FolderOpen className="w-4 h-4 text-[#E4B872]" />
              )}
              <span>
                {folderPickerAvailable ? 'Thư mục xuất file:' : 'Chế độ lưu xuất file:'}{' '}
                {outputDirHandle ? (
                  <span className="text-emerald-300">{outputDirHandle.name}</span>
                ) : folderPickerAvailable ? (
                  <span className="text-zinc-400 font-normal">
                    Chưa chọn (lưu tạm OPFS để tải lẻ hoặc tải gói ZIP)
                  </span>
                ) : (
                  <span className="text-[#E4B872] font-medium">
                    Lưu tạm trình duyệt &amp; Tải trực tiếp / ZIP
                  </span>
                )}
              </span>
            </div>
            <div className="text-[11px] text-zinc-400">
              {folderPickerAvailable
                ? 'Hỗ trợ ghi trực tiếp từng file .mp4 vào thư mục máy tính với tên không trùng lặp.'
                : pickerSupport.reason === 'cross_origin_iframe' || pickerBlockedAtRuntime
                ? 'Đang chạy trong khung nhúng (iframe) nên trình duyệt không cho phép mở bộ chọn thư mục cục bộ. Video sau khi Render sẽ được giữ an toàn để tải từng file .mp4, tự động tải xuống hoặc tải gói ZIP.'
                : pickerSupport.message ||
                  'Trình duyệt hiện tại không hỗ trợ API chọn thư mục trực tiếp — dùng tải trực tiếp hoặc tải gói ZIP.'}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer mr-2">
              <input
                type="checkbox"
                checked={autoDownloadWithoutFolder}
                onChange={(e) => setAutoDownloadWithoutFolder(e.target.checked)}
                className="accent-[#D4A359] rounded cursor-pointer"
              />
              <span>Tự động tải xuống khi xong mỗi video</span>
            </label>

            {folderPickerAvailable && (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => void handleChooseOutputFolder()}
                className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-45 border border-white/[0.1] text-xs font-medium text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>{outputDirHandle ? 'Đổi thư mục xuất' : 'Chọn thư mục xuất (.mp4)'}</span>
              </button>
            )}

            {outputDirHandle && (
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setOutputDirHandle(null)}
                className="h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.1] text-xs text-zinc-400 hover:text-white cursor-pointer"
              >
                Bỏ chọn
              </button>
            )}
          </div>
        </div>

        {dirErrorNotice && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{dirErrorNotice}</span>
          </div>
        )}

        {/* Result Report Banner when batch finishes */}
        {!isRunning && summary.pending === 0 && summary.total > 0 && (
          <div
            className={`p-3.5 rounded-xl border flex flex-wrap items-center justify-between gap-3 ${
              summary.done === summary.total
                ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-100'
                : summary.done > 0
                ? 'bg-amber-500/10 border-amber-500/35 text-amber-100'
                : 'bg-rose-500/10 border-rose-500/35 text-rose-100'
            }`}
          >
            <div className="flex items-center gap-2.5 text-xs">
              {summary.done === summary.total ? (
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
              ) : (
                <AlertCircle className="w-5 h-5 text-amber-400 shrink-0" />
              )}
              <div>
                <div className="font-semibold">
                  {summary.done === summary.total
                    ? `Hoàn tất xuất toàn bộ ${summary.total} video!`
                    : summary.done > 0
                    ? `Hoàn tất một phần: ${summary.done}/${summary.total} video thành công (${summary.err + summary.cancelled} chưa xong).`
                    : `Chưa có video nào hoàn tất (${summary.err} lỗi).`}
                </div>
                <div className="text-[11px] opacity-85 mt-0.5">
                  Tổng dung lượng đã render: {formatBytesHuman(summary.totalBytes)}
                  {outputDirHandle
                    ? ` · Thư mục đích: ${outputDirHandle.name}`
                    : ''}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Per-Video Render Queue Rows */}
        <div className="space-y-2">
          {jobs.map((job) => (
            <div
              key={job.videoId}
              className={`p-3 rounded-xl border transition-colors ${
                job.status === 'rendering'
                  ? 'bg-[#161A24] border-[#D4A359]/60'
                  : job.status === 'done'
                  ? 'bg-[#12161E] border-emerald-500/30'
                  : job.status === 'error'
                  ? 'bg-[#181216] border-rose-500/40'
                  : 'bg-[#13161E] border-white/[0.08]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="px-2 py-0.5 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-[11px] font-semibold text-[#E4B872]">
                    {job.code}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-white truncate">
                      {job.savedFileName || job.outputFilename}
                    </div>
                    <div className="text-[11px] text-zinc-400 flex items-center gap-2 mt-0.5">
                      <span>{job.durationSec.toFixed(1)}s</span>
                      <span>· {job.stageLabel}</span>
                      {job.sizeBytes ? (
                        <span className="font-mono-tabular text-zinc-300">
                          · {formatBytesHuman(job.sizeBytes)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {job.status === 'rendering' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-mono-tabular text-[#E4B872]">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>{job.progressPercent}%</span>
                    </span>
                  )}

                  {job.status === 'done' && (
                    <>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Hoàn tất</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDownloadSingleFile(job)}
                        className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.1] text-[11px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3 h-3 text-[#E4B872]" />
                        <span>Tải .mp4</span>
                      </button>
                    </>
                  )}

                  {(job.status === 'error' || job.status === 'cancelled') && (
                    <>
                      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300">
                        <XCircle className="w-3.5 h-3.5" />
                        <span>{job.status === 'error' ? 'Lỗi' : 'Đã hủy'}</span>
                      </span>
                      <button
                        type="button"
                        disabled={isRunning}
                        onClick={() => handleRetrySingle(job.videoId)}
                        className="h-7 px-2.5 rounded-md bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-45 border border-amber-400/50 text-[11px] font-medium text-amber-100 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Thử lại</span>
                      </button>
                    </>
                  )}

                  {job.status === 'pending' && (
                    <span className="text-[11px] text-zinc-400">Đang chờ</span>
                  )}
                </div>
              </div>

              {(job.status === 'rendering' || job.progressPercent > 0) && (
                <div className="mt-2 h-1.5 w-full rounded-full bg-[#0B0C0E] overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      job.status === 'done'
                        ? 'bg-emerald-400'
                        : job.status === 'error'
                        ? 'bg-rose-500'
                        : 'bg-[#D4A359]'
                    }`}
                    style={{ width: `${job.progressPercent}%` }}
                  />
                </div>
              )}

              {job.errorMessage && (
                <div className="mt-1.5 text-[11px] text-rose-300">
                  Chi tiết lỗi: {job.errorMessage}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
