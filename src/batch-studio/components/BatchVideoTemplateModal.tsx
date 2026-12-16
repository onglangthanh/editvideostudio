import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bookmark,
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Lock,
  Shield,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import { generateId, roundTime } from '../../utils/timecode';
import {
  duplicateBatchVideoTemplateAsPersonal,
  saveBatchVideoTemplateToDb,
} from '../batchStorage';
import type {
  BatchVideoItem,
  BatchVideoTemplate,
  BatchVideoTemplateMode,
  ProductionPlanSnapshot,
} from '../types';

// ---------- 1. Save Video as Template Modal ----------

interface SaveVideoTemplateModalProps {
  sourceVideo: BatchVideoItem;
  isAdmin: boolean;
  createdBy: string;
  onClose: () => void;
  onSaved: (tpl: BatchVideoTemplate) => void;
}

export const SaveVideoTemplateModal: React.FC<SaveVideoTemplateModalProps> = ({
  sourceVideo,
  isAdmin,
  createdBy,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState(`${sourceVideo.name} · Mẫu`);
  const [description, setDescription] = useState('');
  const [templateMode, setTemplateMode] =
    useState<BatchVideoTemplateMode>('flexible');
  const [ownership, setOwnership] = useState<'personal' | 'admin'>('personal');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    const cleanName = name.trim();
    if (!cleanName) {
      setError('Hãy nhập tên cho Mẫu Video.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const now = Date.now();
      const tpl: BatchVideoTemplate = {
        id: generateId('bvt'),
        name: cleanName,
        description: description.trim() || undefined,
        templateMode,
        ownership: isAdmin ? ownership : 'personal',
        createdBy,
        createdAt: now,
        updatedAt: now,
        aspectRatio: sourceVideo.aspectRatio,
        exportResolution: sourceVideo.exportResolution,
        fps: sourceVideo.fps,
        profileId: sourceVideo.profileId,
        profileName: sourceVideo.profileName,
        profilePattern: sourceVideo.profilePattern,
        muteOriginalAudio: sourceVideo.muteOriginalAudio,
        sceneSlotDurations: sourceVideo.scenes.map((s) => roundTime(s.duration)),
        fixedSceneRefs:
          templateMode === 'fixed'
            ? sourceVideo.scenes.map((s) => ({
                order: s.order,
                sourceAssetId: s.sourceAssetId,
                sourceName: s.sourceName,
                sourceOrigin: s.sourceOrigin,
                footageGroup: s.footageGroup,
                inPoint: s.inPoint,
                outPoint: s.outPoint,
                duration: s.duration,
                speed: s.speed,
                loop: s.loop,
                transitionIn: s.transitionIn,
                transitionDuration: s.transitionDuration,
              }))
            : undefined,
        intro: JSON.parse(JSON.stringify(sourceVideo.intro)),
        outro: JSON.parse(JSON.stringify(sourceVideo.outro)),
        title: JSON.parse(JSON.stringify(sourceVideo.title)),
        overlays: JSON.parse(JSON.stringify(sourceVideo.overlays)),
        voice: JSON.parse(JSON.stringify(sourceVideo.voice)),
        music: JSON.parse(JSON.stringify(sourceVideo.music)),
        lut: JSON.parse(JSON.stringify(sourceVideo.lut)),
        endingTransition: sourceVideo.endingTransition,
        endingDurationSec: sourceVideo.endingDurationSec,
      };
      await saveBatchVideoTemplateToDb(tpl, isAdmin);
      onSaved(tpl);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể lưu Mẫu Video.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl bg-[#13161E] border border-white/[0.12] p-4 space-y-3.5 shadow-2xl text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-2.5">
          <div className="flex items-center gap-2">
            <Bookmark className="w-4 h-4 text-[#D4A359]" />
            <span className="text-sm font-semibold text-white">
              Lưu thành Mẫu Video ({sourceVideo.code})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2.5">
          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">
              Tên Mẫu Video
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-400 mb-1">
              Mô tả ngắn (tuỳ chọn)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ví dụ: Review sản phẩm 25s + LUT Warm + Outro Drive"
              className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <div>
            <div className="text-[11px] text-zinc-400 mb-1.5">
              Chế độ tái sử dụng Mẫu
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setTemplateMode('flexible')}
                className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                  templateMode === 'flexible'
                    ? 'bg-[#D4A359]/15 border-[#D4A359]/60 text-white'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-300'
                }`}
              >
                <div className="font-semibold text-[11.5px] text-[#E4B872]">
                  Mẫu linh hoạt (Flexible)
                </div>
                <div className="text-[10.5px] text-zinc-400 mt-0.5 leading-snug">
                  Giữ cấu trúc số cảnh, nhịp cắt, Intro/Outro, Title, Overlay, Nhạc, LUT; giữ hoặc thay footage mới khi áp vào video khác.
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTemplateMode('fixed')}
                className={`p-2.5 rounded-lg border text-left cursor-pointer transition-colors ${
                  templateMode === 'fixed'
                    ? 'bg-[#D4A359]/15 border-[#D4A359]/60 text-white'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-300'
                }`}
              >
                <div className="font-semibold text-[11.5px] text-sky-300">
                  Mẫu cố định (Fixed)
                </div>
                <div className="text-[10.5px] text-zinc-400 mt-0.5 leading-snug">
                  Giữ nguyên cả danh sách footage nguồn, điểm In/Out, tốc độ từng cảnh và toàn bộ đồ họa, âm thanh.
                </div>
              </button>
            </div>
          </div>

          {isAdmin && (
            <div className="flex items-center gap-2 pt-1">
              <span className="text-[11px] text-zinc-400">Phân loại lưu:</span>
              <button
                type="button"
                onClick={() => setOwnership('personal')}
                className={`h-7 px-2.5 rounded-md border text-[11px] cursor-pointer ${
                  ownership === 'personal'
                    ? 'bg-[#1E222D] border-[#D4A359] text-white'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-400'
                }`}
              >
                Mẫu cá nhân
              </button>
              <button
                type="button"
                onClick={() => setOwnership('admin')}
                className={`h-7 px-2.5 rounded-md border text-[11px] inline-flex items-center gap-1 cursor-pointer ${
                  ownership === 'admin'
                    ? 'bg-sky-500/20 border-sky-400/60 text-sky-200'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-400'
                }`}
              >
                <Shield className="w-3 h-3" />
                <span>Mẫu Admin dùng chung (Khóa sửa)</span>
              </button>
            </div>
          )}

          <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06] text-[10.5px] text-zinc-300 flex flex-wrap gap-1.5">
            <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">
              {sourceVideo.scenes.length} cảnh ({sourceVideo.aspectRatio})
            </span>
            {sourceVideo.intro.enabled && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">
                Intro: {sourceVideo.intro.label}
              </span>
            )}
            {sourceVideo.title.enabled && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">
                Title: {sourceVideo.title.templateName}
              </span>
            )}
            {sourceVideo.overlays.some((o) => o.enabled) && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">
                {sourceVideo.overlays.filter((o) => o.enabled).length} Overlay
              </span>
            )}
            {sourceVideo.voice.enabled && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">Voice</span>
            )}
            {sourceVideo.music.enabled && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">
                Nhạc: {sourceVideo.music.label}
              </span>
            )}
            {sourceVideo.lut.enabled && (
              <span className="px-1.5 py-0.5 rounded bg-white/[0.05]">
                LUT: {sourceVideo.lut.label}
              </span>
            )}
          </div>

          {error && (
            <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px]">
              {error}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="h-8 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-50 text-black font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu...' : 'Lưu Mẫu Video'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};

// ---------- 2. Video Template Library & Apply Modal ----------

interface VideoTemplateLibraryModalProps {
  templates: BatchVideoTemplate[];
  targetVideo: BatchVideoItem | null;
  bulkTargetCount: number;
  isAdmin: boolean;
  createdBy: string;
  onApplyToTargetVideo: (tpl: BatchVideoTemplate, videoId: string) => void;
  onApplyBulk: (tpl: BatchVideoTemplate, scope: 'selected' | 'all') => void;
  onDeleteTemplate: (id: string) => Promise<void>;
  onDuplicatedTemplate: (tpl: BatchVideoTemplate) => void;
  onClose: () => void;
}

export const VideoTemplateLibraryModal: React.FC<VideoTemplateLibraryModalProps> = ({
  templates,
  targetVideo,
  bulkTargetCount,
  isAdmin,
  createdBy,
  onApplyToTargetVideo,
  onApplyBulk,
  onDeleteTemplate,
  onDuplicatedTemplate,
  onClose,
}) => {
  const [filterMode, setFilterMode] = useState<'all' | 'fixed' | 'flexible'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  const visibleTemplates = useMemo(() => {
    return templates.filter((t) =>
      filterMode === 'all' ? true : t.templateMode === filterMode
    );
  }, [templates, filterMode]);

  const handleDuplicate = async (tpl: BatchVideoTemplate) => {
    setBusyId(tpl.id);
    setErrMsg(null);
    try {
      const cloned = await duplicateBatchVideoTemplateAsPersonal(tpl, createdBy);
      onDuplicatedTemplate(cloned);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Không thể nhân bản mẫu.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (tpl: BatchVideoTemplate) => {
    setBusyId(tpl.id);
    setErrMsg(null);
    try {
      await onDeleteTemplate(tpl.id);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : 'Không thể xóa mẫu.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-[#13161E] border border-white/[0.12] p-4 shadow-2xl text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 shrink-0">
          <div>
            <div className="text-sm font-semibold text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#D4A359]" />
              <span>Thư viện Mẫu Video Batch</span>
            </div>
            <div className="text-[11px] text-zinc-400 mt-0.5">
              {targetVideo
                ? `Đang chọn áp dụng cho ${targetVideo.code} (${targetVideo.name})`
                : bulkTargetCount > 0
                ? `Có ${bulkTargetCount} video đang được tích chọn để áp dụng hàng loạt`
                : 'Chọn mẫu cố định hoặc linh hoạt để áp dụng cho video hiện tại hoặc toàn Batch.'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-1.5 py-2.5 shrink-0">
          {(['all', 'flexible', 'fixed'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setFilterMode(m)}
              className={`h-7 px-2.5 rounded-md border text-[11px] cursor-pointer ${
                filterMode === m
                  ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#F5DFB0] font-medium'
                  : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-400 hover:text-white'
              }`}
            >
              {m === 'all'
                ? `Tất cả (${templates.length})`
                : m === 'flexible'
                ? 'Mẫu linh hoạt'
                : 'Mẫu cố định'}
            </button>
          ))}
        </div>

        {errMsg && (
          <div className="mb-2 p-2 rounded-lg bg-rose-500/15 border border-rose-500/35 text-rose-200 text-[11px] shrink-0">
            {errMsg}
          </div>
        )}

        <div className="flex-1 overflow-y-auto space-y-2 pr-1">
          {visibleTemplates.length === 0 ? (
            <div className="py-12 text-center text-zinc-400 text-xs">
              Chưa có Mẫu Video nào được lưu. Mở chỉnh sửa bất kỳ video nào và nhấn{' '}
              <strong className="text-[#E4B872]">Lưu thành Mẫu</strong> để tạo mẫu tái sử dụng.
            </div>
          ) : (
            visibleTemplates.map((tpl) => {
              const isLockedAdmin = tpl.ownership === 'admin' && !isAdmin;
              const sumDur = tpl.sceneSlotDurations.reduce((s, d) => s + d, 0);
              return (
                <div
                  key={tpl.id}
                  className="p-3 rounded-xl bg-[#0B0C0E] border border-white/[0.08] space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-semibold text-xs text-white">
                          {tpl.name}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] border ${
                            tpl.templateMode === 'fixed'
                              ? 'bg-sky-500/15 border-sky-400/35 text-sky-200'
                              : 'bg-amber-500/15 border-amber-400/35 text-amber-200'
                          }`}
                        >
                          {tpl.templateMode === 'fixed'
                            ? 'Mẫu cố định'
                            : 'Mẫu linh hoạt'}
                        </span>
                        {tpl.ownership === 'admin' ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] bg-purple-500/15 border border-purple-400/35 text-purple-200">
                            <Lock className="w-2.5 h-2.5" />
                            <span>Mẫu Admin</span>
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] bg-white/[0.06] text-zinc-300">
                            Cá nhân
                          </span>
                        )}
                      </div>
                      {tpl.description && (
                        <div className="text-[11px] text-zinc-400 mt-0.5">
                          {tpl.description}
                        </div>
                      )}
                      <div className="flex flex-wrap gap-1.5 mt-1.5 text-[10px] text-zinc-400">
                        <span>
                          {tpl.sceneSlotDurations.length} cảnh (~{sumDur.toFixed(1)}s)
                        </span>
                        <span>· {tpl.aspectRatio}</span>
                        {tpl.intro.enabled && <span>· Intro</span>}
                        {tpl.title.enabled && <span>· Title</span>}
                        {tpl.overlays.some((o) => o.enabled) && (
                          <span>
                            · {tpl.overlays.filter((o) => o.enabled).length} Overlay
                          </span>
                        )}
                        {tpl.voice.enabled && <span>· Voice</span>}
                        {tpl.music.enabled && <span>· Nhạc</span>}
                        {tpl.lut.enabled && <span>· LUT {tpl.lut.label}</span>}
                        {tpl.outro.enabled && <span>· Outro</span>}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {targetVideo && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyToTargetVideo(tpl, targetVideo.id);
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded-md bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Wand2 className="w-3 h-3" />
                          <span>Áp cho {targetVideo.code}</span>
                        </button>
                      )}

                      {bulkTargetCount > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyBulk(tpl, 'selected');
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded-md bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/40 text-sky-100 font-medium text-[11px] cursor-pointer"
                        >
                          Áp {bulkTargetCount} video chọn
                        </button>
                      )}

                      {!targetVideo && (
                        <button
                          type="button"
                          onClick={() => {
                            onApplyBulk(tpl, 'all');
                            onClose();
                          }}
                          className="h-7 px-2.5 rounded-md bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-zinc-100 text-[11px] cursor-pointer"
                        >
                          Áp toàn Batch
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={busyId === tpl.id}
                        onClick={() => void handleDuplicate(tpl)}
                        title="Nhân bản thành mẫu cá nhân để chỉnh sửa"
                        className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-zinc-200 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Nhân bản</span>
                      </button>

                      {!isLockedAdmin && (
                        <button
                          type="button"
                          disabled={busyId === tpl.id}
                          onClick={() => void handleDelete(tpl)}
                          title="Xóa mẫu này"
                          className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-rose-500/20 border border-white/[0.08] text-zinc-400 hover:text-rose-200 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};

// ---------- 3. Finish & Validation Gate Modal ----------

interface FinishValidationModalProps {
  snapshot: ProductionPlanSnapshot;
  onJumpToVideo: (videoId: string) => void;
  onConfirmProceedToPlan: () => void;
  onClose: () => void;
}

export const FinishValidationModal: React.FC<FinishValidationModalProps> = ({
  snapshot,
  onJumpToVideo,
  onConfirmProceedToPlan,
  onClose,
}) => {
  const hasErrors = snapshot.errorCount > 0;

  return (
    <div
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-2xl bg-[#13161E] border border-white/[0.12] p-4 shadow-2xl text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-3 shrink-0">
          <div className="flex items-center gap-2">
            {hasErrors ? (
              <AlertCircle className="w-5 h-5 text-rose-400" />
            ) : snapshot.warningCount > 0 ? (
              <AlertTriangle className="w-5 h-5 text-amber-400" />
            ) : (
              <CheckCircle2 className="w-5 h-5 text-emerald-400" />
            )}
            <div>
              <div className="text-sm font-semibold text-white">
                {hasErrors
                  ? 'Phát hiện lỗi tài nguyên trước khi lập Kế hoạch sản xuất'
                  : 'Kiểm tra hoàn tất biên tập Batch'}
              </div>
              <div className="text-[11px] text-zinc-400">
                {snapshot.totalVideos} video · Tổng {snapshot.totalDurationSec.toFixed(1)}s ·{' '}
                {snapshot.errorCount} lỗi · {snapshot.warningCount} cảnh báo
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-3 space-y-2 pr-1">
          {snapshot.issues.length === 0 ? (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-200 text-xs">
              Tất cả {snapshot.totalVideos} video đều đầy đủ tài nguyên (cảnh quay, Intro, Outro, Overlay, Voice, Nhạc nền, LUT) và sẵn sàng lập Kế hoạch sản xuất.
            </div>
          ) : (
            snapshot.issues.map((iss) => (
              <div
                key={iss.id}
                className={`p-2.5 rounded-lg border flex items-center justify-between gap-2 ${
                  iss.severity === 'error'
                    ? 'bg-rose-500/10 border-rose-500/35 text-rose-200'
                    : iss.severity === 'warning'
                    ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-zinc-300'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-medium">{iss.message}</div>
                  {iss.actionHint && (
                    <div className="text-[10.5px] opacity-80 mt-0.5">
                      Gợi ý: {iss.actionHint}
                    </div>
                  )}
                </div>
                {iss.videoId && (
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToVideo(iss.videoId!);
                      onClose();
                    }}
                    className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[11px] text-white shrink-0 cursor-pointer"
                  >
                    Mở {iss.videoCode}
                  </button>
                )}
              </div>
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/[0.08] shrink-0">
          <div className="text-[11px] text-zinc-400">
            {hasErrors
              ? 'Hãy sửa hoặc xóa các video báo đỏ (Error) trước khi chuyển sang Kế hoạch sản xuất.'
              : 'Có thể chuyển ngay sang màn hình Kế hoạch sản xuất để rà soát và xác nhận Render.'}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-xs cursor-pointer"
            >
              Quay lại sửa
            </button>
            <button
              type="button"
              disabled={hasErrors || snapshot.totalVideos === 0}
              onClick={onConfirmProceedToPlan}
              className="h-8 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 disabled:cursor-not-allowed text-black font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <span>Mở Kế hoạch sản xuất</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
