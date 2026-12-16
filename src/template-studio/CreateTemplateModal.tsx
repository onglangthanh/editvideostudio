import React, { useEffect, useMemo, useState } from 'react';
import { Check, Film, FolderPlus, Image as ImageIcon, Lock, Music, Type, X } from 'lucide-react';
import { ProjectState, TimelineClip, VideoClip } from '../types/studio';
import {
  TEMPLATE_CATEGORIES,
  TemplateCategory,
  VideoTemplateDefinition,
} from '../types/template';
import { formatTimecode } from '../utils/timecode';
import {
  buildTemplateFromProject,
  generateThumbnailFromProject,
} from './templateEngine';

interface CreateTemplateModalProps {
  isOpen: boolean;
  currentProject: ProjectState;
  existingTemplate?: VideoTemplateDefinition | null;
  onClose: () => void;
  onSaveTemplate: (template: VideoTemplateDefinition) => Promise<void>;
}

export const CreateTemplateModal: React.FC<CreateTemplateModalProps> = ({
  isOpen,
  currentProject,
  existingTemplate,
  onClose,
  onSaveTemplate,
}) => {
  const [saveMode, setSaveMode] = useState<'update' | 'create_new'>('create_new');
  const [name, setName] = useState('');
  const [category, setCategory] = useState<TemplateCategory>('factory');
  const [description, setDescription] = useState('');
  const [includeLogoWatermark, setIncludeLogoWatermark] = useState(true);
  const [thumbnailDataUrl, setThumbnailDataUrl] = useState('');
  const [replaceableIds, setReplaceableIds] = useState<Set<string>>(new Set());
  const [lockedIds, setLockedIds] = useState<Set<string>>(new Set());
  const [slotLabels, setSlotLabels] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  const sortedClips = useMemo(
    () =>
      [...currentProject.clips].sort(
        (a, b) => a.startTime - b.startTime || a.type.localeCompare(b.type)
      ),
    [currentProject.clips]
  );

  // Initialize smart defaults whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    if (existingTemplate && !existingTemplate.isBuiltIn) {
      setSaveMode('update');
      setName(existingTemplate.name);
      setCategory(existingTemplate.category);
      setDescription(existingTemplate.description);
      setIncludeLogoWatermark(existingTemplate.logoEnabled);
    } else {
      setSaveMode('create_new');
      setName(`Mẫu ${currentProject.name}`);
      setDescription(
        `Mẫu video ${currentProject.aspectRatio} tạo từ dự án "${currentProject.name}".`
      );
    }

    const nextReplaceable = new Set<string>();
    const nextLocked = new Set<string>();
    const nextLabels: Record<string, string> = {};
    let slotIdx = 1;

    sortedClips.forEach((clip) => {
      if (clip.type === 'video') {
        const vc = clip as VideoClip;
        const lower = vc.name.toLowerCase();
        const isSolidIntroOutro =
          !vc.mediaId &&
          Boolean(vc.backgroundColor) &&
          (lower.includes('intro') || lower.includes('outro'));

        if (isSolidIntroOutro) {
          nextLocked.add(clip.id);
        } else {
          nextReplaceable.add(clip.id);
          nextLabels[clip.id] = `Đoạn ${slotIdx++}: ${vc.name}`;
        }
      } else {
        // Lock Logo, Audio, and Text by default (admin can unlock editable text if desired)
        nextLocked.add(clip.id);
        if (clip.type === 'text') {
          nextLabels[clip.id] = clip.name;
        }
      }
    });

    setReplaceableIds(nextReplaceable);
    setLockedIds(nextLocked);
    setSlotLabels(nextLabels);

    let active = true;
    generateThumbnailFromProject(currentProject).then((url) => {
      if (active) setThumbnailDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [isOpen, currentProject, sortedClips, existingTemplate]);

  if (!isOpen) return null;

  const toggleClipMode = (clip: TimelineClip, mode: 'replaceable' | 'locked') => {
    setReplaceableIds((prev) => {
      const next = new Set(prev);
      if (mode === 'replaceable') next.add(clip.id);
      else next.delete(clip.id);
      return next;
    });
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (mode === 'locked') next.add(clip.id);
      else next.delete(clip.id);
      return next;
    });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sortedClips.length === 0) return;

    setSaving(true);
    try {
      const isUpdatingExisting = Boolean(
        saveMode === 'update' && existingTemplate && !existingTemplate.isBuiltIn
      );
      const tpl = buildTemplateFromProject({
        project: currentProject,
        name,
        category,
        description,
        replaceableClipIds: replaceableIds,
        slotLabels,
        lockedClipIds: lockedIds,
        includeLogoWatermark,
        thumbnailDataUrl,
        status: 'published',
        existingTemplateId: isUpdatingExisting ? existingTemplate!.id : undefined,
        existingVersion: isUpdatingExisting ? existingTemplate!.version : undefined,
        existingCreatedAt: isUpdatingExisting ? existingTemplate!.createdAt : undefined,
      });
      await onSaveTemplate(tpl);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const clipTypeIcon = (type: TimelineClip['type']) => {
    switch (type) {
      case 'video':
        return <Film className="w-3.5 h-3.5 text-[#D4A359]" />;
      case 'overlay':
        return <ImageIcon className="w-3.5 h-3.5 text-amber-300" />;
      case 'text':
        return <Type className="w-3.5 h-3.5 text-sky-300" />;
      case 'audio':
        return <Music className="w-3.5 h-3.5 text-emerald-300" />;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
      <form
        onSubmit={handleSave}
        className="w-full max-w-2xl bg-[#14161B] border border-white/12 rounded-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <FolderPlus className="w-4 h-4 text-[#D4A359] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                Tạo Template từ Dự án hiện tại
              </h3>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                Chuyển dự án đã dựng thành mẫu dùng lại mà không cần viết mã JSON
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4">
          {existingTemplate && !existingTemplate.isBuiltIn && (
            <div className="p-3 rounded-xl bg-[#111317] border border-[#D4A359]/35 space-y-2">
              <div className="text-[11px] font-semibold text-[#E8C587]">
                Dự án này đang chỉnh sửa từ mẫu: {existingTemplate.name}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setSaveMode('update')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    saveMode === 'update'
                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                      : 'bg-[#181B22] text-[#D1D5DB] border-white/10'
                  }`}
                >
                  Cập nhật đè vào mẫu đang mở
                </button>
                <button
                  type="button"
                  onClick={() => setSaveMode('create_new')}
                  className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-semibold cursor-pointer ${
                    saveMode === 'create_new'
                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                      : 'bg-[#181B22] text-[#D1D5DB] border-white/10'
                  }`}
                >
                  Lưu thành mẫu mới riêng biệt
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-4 items-start">
            {/* Auto-captured thumbnail */}
            <div className="w-full sm:w-44 aspect-video rounded-xl bg-[#0B0C0E] border border-white/10 overflow-hidden shrink-0">
              {thumbnailDataUrl ? (
                <img
                  src={thumbnailDataUrl}
                  alt="Thumbnail mẫu"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center text-[11px] text-[#9CA3AF]">
                  Đang tạo ảnh bìa...
                </div>
              )}
            </div>

            <div className="flex-1 w-full space-y-3">
              <label className="block">
                <span className="text-[11px] text-[#9CA3AF] block mb-1">Tên mẫu Template</span>
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">Danh mục</span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as TemplateCategory)}
                    className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7]"
                  >
                    {TEMPLATE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="flex items-end pb-1">
                  <label className="flex items-center gap-2 text-xs text-[#E5E7EB] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeLogoWatermark}
                      onChange={(e) => setIncludeLogoWatermark(e.target.checked)}
                      className="accent-[#D4A359] w-4 h-4 rounded"
                    />
                    <span>Bật Logo Watermark mặc định</span>
                  </label>
                </div>
              </div>
            </div>
          </div>

          <label className="block">
            <span className="text-[11px] text-[#9CA3AF] block mb-1">Mô tả ngắn cho nhân sự truyền thông</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 rounded-xl bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
            />
          </label>

          {/* Clip-by-clip Slot & Lock Selection */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-display font-bold text-[#F5F5F7]">
                Đánh dấu các đoạn cho phép thay thế & thành phần khóa ({sortedClips.length} lớp)
              </h4>
              <span className="text-[11px] text-[#D4A359] font-mono-tabular">
                {replaceableIds.size} ô thay thế
              </span>
            </div>

            <div className="space-y-2">
              {sortedClips.map((clip) => {
                const isReplaceable = replaceableIds.has(clip.id);
                const isOverlayOrAudio = clip.type === 'overlay' || clip.type === 'audio';

                return (
                  <div
                    key={clip.id}
                    className={`rounded-xl border p-3 space-y-2 ${
                      isReplaceable
                        ? 'bg-[#111317] border-[#D4A359]/45'
                        : 'bg-[#111317] border-white/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {clipTypeIcon(clip.type)}
                        <span className="text-xs font-medium text-[#F5F5F7] truncate max-w-[230px]">
                          {clip.type === 'text' ? clip.text : clip.name}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF] font-mono-tabular shrink-0">
                          {formatTimecode(clip.startTime, false)} · {clip.duration.toFixed(1)}s
                        </span>
                      </div>

                      {isOverlayOrAudio ? (
                        <span className="text-[11px] text-[#D4A359] flex items-center gap-1 shrink-0">
                          <Lock className="w-3 h-3" />
                          <span>Khóa theo mẫu</span>
                        </span>
                      ) : (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => toggleClipMode(clip, 'replaceable')}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                              isReplaceable
                                ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                                : 'bg-[#181B22] text-[#9CA3AF] border-white/10'
                            }`}
                          >
                            {clip.type === 'text' ? 'Cho phép sửa chữ' : 'Cho phép thay thế'}
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleClipMode(clip, 'locked')}
                            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer ${
                              !isReplaceable
                                ? 'bg-[#1F242D] text-[#E8C587] border-[#D4A359]/40'
                                : 'bg-[#181B22] text-[#9CA3AF] border-white/10'
                            }`}
                          >
                            <Lock className="w-3 h-3" />
                            <span>Khóa cố định</span>
                          </button>
                        </div>
                      )}
                    </div>

                    {isReplaceable && (
                      <label className="block">
                        <span className="text-[10px] text-[#9CA3AF] block mb-1">
                          Tên gợi ý hiển thị khi người dùng thay nội dung:
                        </span>
                        <input
                          type="text"
                          value={slotLabels[clip.id] ?? clip.name}
                          onChange={(e) =>
                            setSlotLabels((prev) => ({ ...prev, [clip.id]: e.target.value }))
                          }
                          placeholder="Ví dụ: Đoạn 1: Toàn cảnh nhà máy"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-[#181B22] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-white/10 bg-[#111317] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] text-xs font-medium text-[#E5E7EB] cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={saving || sortedClips.length === 0}
            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu mẫu...' : 'Lưu thành Template'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
