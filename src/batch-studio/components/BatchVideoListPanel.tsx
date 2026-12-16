import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BookmarkPlus,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Film,
  Layers,
  Mic,
  Music,
  Palette,
  Pencil,
  Play,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Type,
  Wand2,
} from 'lucide-react';
import type {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../../music-sync/batchRhythmEngine';
import type { MediaAsset } from '../../types/studio';
import type {
  BrandLogoAsset,
  CubeLutAsset,
  SharedIntroOutroConfig,
  TitleDesignTemplate,
} from '../../types/template';
import { computeBatchVideoDurations } from '../batchCompiler';
import { validateBatchVideoItem, ValidationPools } from '../batchValidation';
import type {
  BatchVideoEditStatus,
  BatchVideoItem,
  FootageGroupTag,
} from '../types';
import { BatchVideoInlineEditor } from './BatchVideoInlineEditor';

interface BatchVideoListPanelProps {
  videos: BatchVideoItem[];
  expandedVideoId: string | null;
  onToggleExpandVideo: (videoId: string) => void;
  selectedBulkVideoIds: string[];
  onToggleBulkSelectVideo: (videoId: string) => void;
  onSelectAllBulkVideos: (selectAll: boolean) => void;
  onOpenBulkApplyTemplate: () => void;
  onAddBlankVideo: () => void;
  onDuplicateVideo: (videoId: string) => void;
  onDeleteVideo: (videoId: string) => void;
  onChangeVideo: (
    videoId: string,
    updater: (prev: BatchVideoItem) => BatchVideoItem,
    options?: { recordUndo?: boolean }
  ) => void;
  onSaveAsTemplate: (video: BatchVideoItem) => void;
  onOpenApplyTemplateForVideo: (video: BatchVideoItem) => void;
  mediaById: Map<string, MediaAsset>;
  sourceVideos: MediaAsset[];
  audioAssets: MediaAsset[];
  footageGroupMap: Record<string, FootageGroupTag>;
  onSetFootageGroup: (assetId: string, group: FootageGroupTag) => void;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allLuts: CubeLutAsset[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  onTriggerUploadForSlot: (
    kind: 'footage_replace' | 'intro' | 'outro' | 'overlay' | 'voice' | 'music' | 'lut',
    extraSceneId?: string,
    replaceOverlayId?: string
  ) => void;
  onOpenDriveForSlot: (
    kind: 'footage_replace' | 'intro' | 'outro' | 'overlay' | 'voice' | 'music' | 'lut',
    extraSceneId?: string,
    replaceOverlayId?: string
  ) => void;
}

const EDIT_STATUS_META: Record<
  BatchVideoEditStatus,
  { label: string; cls: string }
> = {
  unedited: {
    label: 'Chưa chỉnh sửa',
    cls: 'bg-zinc-800/80 text-zinc-300 border-white/10',
  },
  editing: {
    label: 'Đang chỉnh sửa',
    cls: 'bg-sky-500/15 text-sky-200 border-sky-400/35',
  },
  edited: {
    label: 'Đã chỉnh sửa',
    cls: 'bg-indigo-500/15 text-indigo-200 border-indigo-400/35',
  },
  ready: {
    label: 'Đã hoàn tất',
    cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
  },
  warning: {
    label: 'Có cảnh báo',
    cls: 'bg-amber-500/15 text-amber-200 border-amber-400/35',
  },
  error: {
    label: 'Thiếu tài nguyên',
    cls: 'bg-rose-500/15 text-rose-200 border-rose-400/35',
  },
};

export const BatchVideoListPanel: React.FC<BatchVideoListPanelProps> = ({
  videos,
  expandedVideoId,
  onToggleExpandVideo,
  selectedBulkVideoIds,
  onToggleBulkSelectVideo,
  onSelectAllBulkVideos,
  onOpenBulkApplyTemplate,
  onAddBlankVideo,
  onDuplicateVideo,
  onDeleteVideo,
  onChangeVideo,
  onSaveAsTemplate,
  onOpenApplyTemplateForVideo,
  mediaById,
  sourceVideos,
  audioAssets,
  footageGroupMap,
  onSetFootageGroup,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  allLuts,
  sharedConfig,
  brandLogos,
  titleTemplates,
  onTriggerUploadForSlot,
  onOpenDriveForSlot,
}) => {
  const [searchText, setSearchText] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | BatchVideoEditStatus>('all');
  const [renamingVideoId, setRenamingVideoId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const pools: ValidationPools = useMemo(
    () => ({
      mediaById,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      allLuts,
    }),
    [mediaById, introPool, outroPool, musicPool, overlayPool, lutPool, allLuts]
  );

  const computedRows = useMemo(() => {
    return videos.map((video) => {
      const validation = validateBatchVideoItem(video, pools);
      const durations = computeBatchVideoDurations(video);
      const effectiveEditStatus: BatchVideoEditStatus =
        validation.resourceStatus === 'missing'
          ? 'error'
          : validation.resourceStatus === 'warning' && !video.isCompletedMarked
          ? 'warning'
          : video.isCompletedMarked
          ? 'ready'
          : expandedVideoId === video.id
          ? 'editing'
          : video.editStatus;

      const thumbUrl =
        video.thumbnailUrl ||
        video.scenes
          .map((s) => mediaById.get(s.sourceAssetId)?.thumbnailUrl)
          .find(Boolean);

      return {
        video,
        validation,
        durations,
        effectiveEditStatus,
        thumbUrl,
      };
    });
  }, [videos, pools, expandedVideoId, mediaById]);

  const filteredRows = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return computedRows.filter((row) => {
      if (statusFilter !== 'all' && row.effectiveEditStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.video.code.toLowerCase().includes(q) ||
        row.video.name.toLowerCase().includes(q) ||
        row.video.profileName.toLowerCase().includes(q)
      );
    });
  }, [computedRows, searchText, statusFilter]);

  const allSelected =
    filteredRows.length > 0 &&
    filteredRows.every((r) => selectedBulkVideoIds.includes(r.video.id));

  const statusCounts = useMemo(() => {
    const counts = {
      total: computedRows.length,
      ready: 0,
      warning: 0,
      error: 0,
    };
    for (const r of computedRows) {
      if (r.effectiveEditStatus === 'ready') counts.ready++;
      if (r.validation.resourceStatus === 'warning') counts.warning++;
      if (r.validation.resourceStatus === 'missing') counts.error++;
    }
    return counts;
  }, [computedRows]);

  return (
    <div className="flex flex-col flex-1 min-h-0 bg-[#0B0C0E]">
      {/* Filter & Batch Action Bar */}
      <div className="px-4 py-2.5 bg-[#101218] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-300 cursor-pointer select-none pr-2 border-r border-white/[0.08]">
            <input
              type="checkbox"
              checked={allSelected}
              onChange={(e) => onSelectAllBulkVideos(e.target.checked)}
              className="accent-[#D4A359] rounded cursor-pointer"
            />
            <span>Chọn tất cả</span>
          </label>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
              placeholder="Tìm mã Video, tên, profile..."
              className="h-7 pl-8 pr-2.5 rounded-md bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-200 w-52 focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | BatchVideoEditStatus)
            }
            className="h-7 px-2 rounded-md bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-200 focus:outline-none focus:border-[#D4A359]"
          >
            <option value="all">Tất cả trạng thái ({statusCounts.total})</option>
            <option value="unedited">Chưa chỉnh sửa</option>
            <option value="editing">Đang chỉnh sửa</option>
            <option value="edited">Đã chỉnh sửa</option>
            <option value="ready">Đã hoàn tất ({statusCounts.ready})</option>
            <option value="warning">Có cảnh báo ({statusCounts.warning})</option>
            <option value="error">Thiếu tài nguyên ({statusCounts.error})</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          {selectedBulkVideoIds.length > 0 && (
            <button
              type="button"
              onClick={onOpenBulkApplyTemplate}
              className="h-7 px-2.5 rounded-md bg-[#D4A359]/18 hover:bg-[#D4A359]/30 border border-[#D4A359]/50 text-[11px] font-medium text-[#F5DFB0] inline-flex items-center gap-1 cursor-pointer"
            >
              <Wand2 className="w-3.5 h-3.5" />
              <span>Áp mẫu cho {selectedBulkVideoIds.length} video</span>
            </button>
          )}

          <button
            type="button"
            onClick={onAddBlankVideo}
            className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-400" />
            <span>Thêm Video mới</span>
          </button>
        </div>
      </div>

      {/* Vertical List of Independent Batch Videos */}
      <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-2.5">
        {videos.length === 0 ? (
          <div className="max-w-xl mx-auto my-12 p-6 rounded-2xl bg-[#13161E] border border-white/[0.08] text-center space-y-3">
            <Film className="w-10 h-10 text-[#D4A359] mx-auto opacity-85" />
            <div className="text-sm font-semibold text-white">
              Chưa có Video nào trong danh sách Batch
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Nhấn nút <strong className="text-[#E4B872]">Tạo Batch / Pro Cut</strong> ở thanh công cụ phía trên để sinh hàng loạt video theo Profile cắt nhịp &amp; 4 nhóm footage, hoặc thêm thủ công từng video để bắt đầu hậu kỳ.
            </p>
            <div className="flex items-center justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={onAddBlankVideo}
                className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-black text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tạo Video 001 thủ công</span>
              </button>
            </div>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-12 text-center text-xs text-zinc-400">
            Không tìm thấy video phù hợp với bộ lọc hiện tại.
          </div>
        ) : (
          filteredRows.map(
            ({ video, validation, durations, effectiveEditStatus, thumbUrl }) => {
              const isExpanded = expandedVideoId === video.id;
              const isChecked = selectedBulkVideoIds.includes(video.id);
              const editMeta = EDIT_STATUS_META[effectiveEditStatus];
              const resStatus = validation.resourceStatus;
              const activeOverlayCount = video.overlays.filter(
                (o) => o.enabled
              ).length;

              return (
                <div
                  key={video.id}
                  className={`rounded-xl border transition-colors overflow-hidden ${
                    isExpanded
                      ? 'bg-[#12151D] border-[#D4A359]/55 shadow-lg shadow-black/40'
                      : 'bg-[#13161E] border-white/[0.08] hover:border-white/[0.18]'
                  }`}
                >
                  {/* Video Summary Row (click anywhere to expand/collapse editor) */}
                  <div
                    onClick={() => {
                      if (renamingVideoId === video.id) return;
                      onToggleExpandVideo(video.id);
                    }}
                    className="p-2.5 sm:p-3 flex flex-wrap lg:flex-nowrap items-center gap-3 cursor-pointer hover:bg-white/[0.02] transition-colors"
                  >
                    {/* Bulk checkbox & Code & Thumbnail */}
                    <div className="flex items-center gap-2.5 shrink-0">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => onToggleBulkSelectVideo(video.id)}
                        aria-label={`Chọn ${video.code}`}
                        className="accent-[#D4A359] rounded cursor-pointer"
                      />

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleExpandVideo(video.id);
                        }}
                        className="relative w-14 h-9 rounded-md overflow-hidden bg-black border border-white/[0.1] shrink-0 group cursor-pointer"
                        title="Mở trình biên tập bên dưới"
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={video.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-zinc-600">
                            <Film className="w-4 h-4" />
                          </div>
                        )}
                        <span className="absolute inset-0 bg-black/35 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                          <Play className="w-3.5 h-3.5 text-white fill-current" />
                        </span>
                      </button>

                      <div className="min-w-[82px]">
                        <div className="text-[11px] font-mono-tabular font-semibold text-[#E4B872]">
                          {video.code}
                        </div>
                        <div className="text-[10px] font-mono-tabular text-zinc-400">
                          {durations.totalDuration.toFixed(1)}s · {video.aspectRatio}
                        </div>
                      </div>
                    </div>

                    {/* Editable Video Name & Profile & Track Badges */}
                    <div className="flex-1 min-w-[200px]">
                      <div className="flex items-center gap-1.5">
                        {renamingVideoId === video.id ? (
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onBlur={() => {
                              const clean = renameDraft.trim();
                              if (clean && clean !== video.name) {
                                onChangeVideo(video.id, (prev) => ({
                                  ...prev,
                                  name: clean,
                                  editStatus:
                                    prev.editStatus === 'unedited'
                                      ? 'edited'
                                      : prev.editStatus,
                                  updatedAt: Date.now(),
                                }));
                              }
                              setRenamingVideoId(null);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                (e.target as HTMLInputElement).blur();
                              }
                              if (e.key === 'Escape') {
                                setRenamingVideoId(null);
                              }
                            }}
                            className="h-6 px-2 rounded bg-[#0B0C0E] border border-[#D4A359] text-xs font-medium text-white w-56 focus:outline-none"
                          />
                        ) : (
                          <>
                            <span
                              onDoubleClick={(e) => {
                                e.stopPropagation();
                                setRenameDraft(video.name);
                                setRenamingVideoId(video.id);
                              }}
                              title="Nhấn để mở chỉnh sửa · Nháy đúp để đổi tên"
                              className="text-xs font-semibold text-[#F5F5F7] truncate max-w-[240px] text-left"
                            >
                              {video.name}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setRenameDraft(video.name);
                                setRenamingVideoId(video.id);
                              }}
                              title="Đổi tên video"
                              className="w-5 h-5 rounded hover:bg-white/[0.08] text-zinc-400 hover:text-[#E4B872] flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <Pencil className="w-3 h-3" />
                            </button>
                          </>
                        )}

                        {video.appliedTemplateName && (
                          <span className="hidden sm:inline-flex items-center px-1.5 py-0.5 rounded bg-purple-500/15 border border-purple-400/30 text-[10px] text-purple-200 truncate max-w-[130px]">
                            Mẫu: {video.appliedTemplateName}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 mt-1 text-[10.5px] text-zinc-400">
                        <span className="px-1.5 py-0.5 rounded bg-[#0B0C0E] border border-white/[0.06] text-zinc-300">
                          {video.profileName} ({video.scenes.length} cảnh)
                        </span>
                        {video.intro.enabled && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-300">
                            Intro {video.intro.durationSec.toFixed(1)}s
                          </span>
                        )}
                        {video.title.enabled && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-300">
                            <Type className="w-2.5 h-2.5 text-[#E4B872]" />
                            <span>{video.title.line1 || video.title.templateName}</span>
                          </span>
                        )}
                        {activeOverlayCount > 0 && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-300">
                            <Sparkles className="w-2.5 h-2.5 text-sky-300" />
                            <span>{activeOverlayCount} OVL</span>
                          </span>
                        )}
                        {video.voice.enabled && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/[0.04] text-emerald-300">
                            <Mic className="w-2.5 h-2.5" />
                            <span>Voice</span>
                          </span>
                        )}
                        {video.music.enabled && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-300">
                            <Music className="w-2.5 h-2.5 text-amber-300" />
                            <span>Nhạc</span>
                          </span>
                        )}
                        {video.lut.enabled && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-300">
                            <Palette className="w-2.5 h-2.5 text-purple-300" />
                            <span>{video.lut.label}</span>
                          </span>
                        )}
                        {video.outro.enabled && (
                          <span className="px-1.5 py-0.5 rounded bg-white/[0.04] text-zinc-300">
                            Outro {video.outro.durationSec.toFixed(1)}s
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Two Status Badges: Edit Status & Resource Status */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span
                        className={`h-6 px-2 rounded-md border text-[10.5px] font-medium inline-flex items-center gap-1 ${editMeta.cls}`}
                      >
                        {effectiveEditStatus === 'ready' && (
                          <CheckCircle2 className="w-3 h-3" />
                        )}
                        <span>{editMeta.label}</span>
                      </span>

                      <span
                        className={`h-6 px-2 rounded-md border text-[10.5px] font-medium inline-flex items-center gap-1 ${
                          resStatus === 'ok'
                            ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30'
                            : resStatus === 'warning'
                            ? 'bg-amber-500/10 text-amber-200 border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-200 border-rose-500/40'
                        }`}
                        title={
                          validation.issues[0]?.message || 'Tài nguyên sẵn sàng'
                        }
                      >
                        {resStatus === 'ok' ? (
                          <>
                            <Check className="w-3 h-3" />
                            <span>Đủ tài nguyên</span>
                          </>
                        ) : resStatus === 'warning' ? (
                          <>
                            <AlertTriangle className="w-3 h-3" />
                            <span>
                              {
                                validation.issues.filter(
                                  (i) => i.severity === 'warning'
                                ).length
                              }{' '}
                              cảnh báo
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-3 h-3" />
                            <span>
                              {
                                validation.issues.filter(
                                  (i) => i.severity === 'error'
                                ).length
                              }{' '}
                              lỗi tài nguyên
                            </span>
                          </>
                        )}
                      </span>
                    </div>

                    {/* Row Actions */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex items-center gap-1 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => onToggleExpandVideo(video.id)}
                        title="Xem trước & Chỉnh sửa video"
                        className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Play className="w-3 h-3 text-[#E4B872]" />
                        <span className="hidden xl:inline">Preview</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onOpenApplyTemplateForVideo(video)}
                        title="Áp dụng Mẫu Video"
                        className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Layers className="w-3 h-3 text-sky-300" />
                        <span className="hidden 2xl:inline">Áp mẫu</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onSaveAsTemplate(video)}
                        title="Lưu cấu trúc video này thành Mẫu"
                        className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-zinc-300 hover:text-[#E4B872] flex items-center justify-center cursor-pointer"
                      >
                        <BookmarkPlus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDuplicateVideo(video.id)}
                        title="Nhân bản thành video mới"
                        className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-zinc-300 hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onDeleteVideo(video.id)}
                        title="Xóa video khỏi danh sách Batch"
                        className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] hover:border-rose-500/40 text-zinc-400 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => onToggleExpandVideo(video.id)}
                        className={`h-7 px-2.5 rounded-md border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors ${
                          isExpanded
                            ? 'bg-[#D4A359] text-black border-[#D4A359]'
                            : 'bg-[#1B1E28] hover:bg-[#252A38] text-zinc-100 border-white/[0.12]'
                        }`}
                      >
                        <span>{isExpanded ? 'Thu gọn' : 'Chỉnh sửa'}</span>
                        {isExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Inline Issues Hint if missing resources */}
                  {!isExpanded && validation.issues.some((i) => i.severity !== 'info') && (
                    <div className="px-3 pb-2.5 flex flex-wrap gap-1.5">
                      {validation.issues
                        .filter((i) => i.severity !== 'info')
                        .slice(0, 3)
                        .map((iss) => (
                          <span
                            key={iss.id}
                            className={`text-[10.5px] px-2 py-0.5 rounded border ${
                              iss.severity === 'error'
                                ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                                : 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                            }`}
                          >
                            {iss.message}
                          </span>
                        ))}
                    </div>
                  )}

                  {/* Inline Multi-track Video Editor directly underneath the expanded row */}
                  {isExpanded && (
                    <BatchVideoInlineEditor
                      video={video}
                      mediaById={mediaById}
                      sourceVideos={sourceVideos}
                      audioAssets={audioAssets}
                      footageGroupMap={footageGroupMap}
                      onSetFootageGroup={onSetFootageGroup}
                      introPool={introPool}
                      outroPool={outroPool}
                      musicPool={musicPool}
                      overlayPool={overlayPool}
                      lutPool={lutPool}
                      allLuts={allLuts}
                      sharedConfig={sharedConfig}
                      brandLogos={brandLogos}
                      titleTemplates={titleTemplates}
                      onChangeVideo={(updater, options) => onChangeVideo(video.id, updater, options)}
                      onSaveAsTemplate={onSaveAsTemplate}
                      onOpenApplyTemplate={onOpenApplyTemplateForVideo}
                      onCollapse={() => onToggleExpandVideo(video.id)}
                      onTriggerUploadForSlot={onTriggerUploadForSlot}
                      onOpenDriveForSlot={onOpenDriveForSlot}
                    />
                  )}
                </div>
              );
            }
          )
        )}
      </div>
    </div>
  );
};
