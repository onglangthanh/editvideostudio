import React, { useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Film,
  Layers,
  Play,
  Plus,
  Redo2,
  Save,
  Settings2,
  Sparkles,
  Undo2,
} from 'lucide-react';
import type { BatchProjectStatus, BatchWorkflowStage } from '../types';

interface BatchTopToolbarProps {
  projectName: string;
  onChangeProjectName: (name: string) => void;
  videoCount: number;
  readyCount: number;
  errorCount: number;
  warningCount: number;
  status: BatchProjectStatus;
  workflowStage: BatchWorkflowStage;
  saveStatus: 'saved' | 'saving' | 'unsaved';
  lastSavedAt: number | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBack?: () => void;
  backLabel?: string;
  modeSlot?: React.ReactNode;
  onPreviewActive: () => void;
  onSaveProject: () => void | Promise<void>;
  onFinishToPlan: () => void;
  onOpenTemplateLibrary: () => void;
  onToggleProCutDrawer?: () => void;
  proCutDrawerOpen?: boolean;
  onOpenProfileVariants?: () => void;
  onAddBlankVideo?: () => void;
  onNavigateStage?: (stage: BatchWorkflowStage) => void;
  hasApprovedSnapshot?: boolean;
}

const BATCH_STATUS_LABEL: Record<BatchProjectStatus, { text: string; cls: string }> = {
  editing: {
    text: 'Đang biên tập',
    cls: 'bg-zinc-800/90 text-zinc-200 border-white/10',
  },
  ready_for_plan: {
    text: 'Sẵn sàng lập kế hoạch',
    cls: 'bg-sky-500/15 text-sky-200 border-sky-400/35',
  },
  plan_approved: {
    text: 'Đã duyệt kế hoạch',
    cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35',
  },
  rendering: {
    text: 'Đang Render',
    cls: 'bg-[#D4A359]/20 text-[#F5DFB0] border-[#D4A359]/50',
  },
  completed: {
    text: 'Hoàn tất',
    cls: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/45',
  },
  partially_completed: {
    text: 'Hoàn tất một phần',
    cls: 'bg-amber-500/20 text-amber-200 border-amber-400/45',
  },
  failed: {
    text: 'Thất bại',
    cls: 'bg-rose-500/20 text-rose-200 border-rose-400/45',
  },
};

export const BatchTopToolbar: React.FC<BatchTopToolbarProps> = ({
  projectName,
  onChangeProjectName,
  videoCount,
  readyCount,
  errorCount,
  warningCount,
  status,
  workflowStage,
  saveStatus,
  lastSavedAt,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onBack,
  backLabel = 'Quay lại',
  modeSlot,
  onPreviewActive,
  onSaveProject,
  onFinishToPlan,
  onOpenTemplateLibrary,
  onToggleProCutDrawer,
  proCutDrawerOpen,
  onOpenProfileVariants,
  onAddBlankVideo,
  onNavigateStage,
  hasApprovedSnapshot,
}) => {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const [justSaved, setJustSaved] = useState(false);

  const statusMeta = BATCH_STATUS_LABEL[status] ?? BATCH_STATUS_LABEL.editing;

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) {
      onChangeProjectName(trimmed);
    } else {
      setDraftName(projectName);
    }
  };

  const handleSave = async () => {
    await onSaveProject();
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1600);
  };

  const savedTimeText = lastSavedAt
    ? new Date(lastSavedAt).toLocaleTimeString('vi-VN', {
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';

  return (
    <header className="h-12 px-3 bg-[#101218] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 select-none">
      {/* Left: Back, Mode switcher, Project Title, Counts, Save Status */}
      <div className="flex items-center gap-2 min-w-0">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{backLabel}</span>
          </button>
        )}

        {modeSlot && (
          <div className="hidden md:flex items-center pr-2 border-r border-white/[0.08] shrink-0">
            {modeSlot}
          </div>
        )}

        <div className="flex items-center gap-2 min-w-0">
          {editingTitle ? (
            <input
              type="text"
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setDraftName(projectName);
                  setEditingTitle(false);
                }
              }}
              className="h-7 px-2 rounded bg-[#0B0C0E] border border-[#D4A359] text-xs font-semibold text-white focus:outline-none w-44"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                setDraftName(projectName);
                setEditingTitle(true);
              }}
              title="Nhấn để đổi tên dự án Batch"
              className="text-xs font-semibold text-[#F5F5F7] hover:text-[#E4B872] truncate max-w-[180px] text-left cursor-pointer"
            >
              {projectName || 'Dự án Batch mới'}
            </button>
          )}

          <span className="h-5 px-2 rounded bg-[#181B24] border border-white/[0.08] text-[10.5px] font-mono-tabular text-zinc-300 inline-flex items-center gap-1 shrink-0">
            <Film className="w-3 h-3 text-[#D4A359]" />
            <span>{videoCount} video</span>
            {readyCount > 0 && (
              <span className="text-emerald-400">· {readyCount} xong</span>
            )}
          </span>

          <span
            className={`hidden xl:inline-flex items-center h-5 px-2 rounded border text-[10.5px] font-medium shrink-0 ${statusMeta.cls}`}
          >
            {statusMeta.text}
          </span>

          <span className="hidden lg:inline-flex items-center text-[10.5px] font-mono-tabular text-zinc-400 whitespace-nowrap shrink-0">
            {saveStatus === 'saving'
              ? 'Đang lưu...'
              : saveStatus === 'unsaved'
              ? 'Chưa lưu thay đổi'
              : savedTimeText
              ? `Đã lưu ${savedTimeText}`
              : 'Đã lưu'}
          </span>
        </div>
      </div>

      {/* Center: 3-Stage Stepper */}
      <nav
        aria-label="Quy trình sản xuất Batch"
        className="hidden xl:flex items-center gap-1 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] shrink-0"
      >
        <button
          type="button"
          onClick={() => onNavigateStage?.('editing_room')}
          className={`h-6 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            workflowStage === 'editing_room'
              ? 'bg-[#1E222D] text-[#E4B872] border border-[#D4A359]/40'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <span>1. Phòng biên tập</span>
        </button>
        <button
          type="button"
          onClick={() => onFinishToPlan()}
          className={`h-6 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
            workflowStage === 'production_plan'
              ? 'bg-[#1E222D] text-[#E4B872] border border-[#D4A359]/40'
              : 'text-zinc-400 hover:text-white'
          }`}
        >
          <span>2. Kế hoạch sản xuất</span>
        </button>
        <button
          type="button"
          disabled={!hasApprovedSnapshot && workflowStage !== 'render_export'}
          onClick={() => onNavigateStage?.('render_export')}
          className={`h-6 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1.5 transition-colors ${
            workflowStage === 'render_export'
              ? 'bg-[#1E222D] text-[#E4B872] border border-[#D4A359]/40 cursor-pointer'
              : hasApprovedSnapshot
              ? 'text-zinc-300 hover:text-white cursor-pointer'
              : 'text-zinc-600 cursor-not-allowed'
          }`}
        >
          <span>3. Render &amp; Xuất file</span>
        </button>
      </nav>

      {/* Right: Undo/Redo, Tools, Templates, Preview, Save, Finish */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/[0.08]">
          <button
            type="button"
            disabled={!canUndo || workflowStage !== 'editing_room'}
            onClick={onUndo}
            title="Hoàn tác (Undo)"
            className="w-7 h-7 rounded-md text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
          >
            <Undo2 className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo || workflowStage !== 'editing_room'}
            onClick={onRedo}
            title="Làm lại (Redo)"
            className="w-7 h-7 rounded-md text-zinc-300 hover:text-white hover:bg-white/[0.08] disabled:opacity-35 disabled:cursor-not-allowed flex items-center justify-center cursor-pointer"
          >
            <Redo2 className="w-3.5 h-3.5" />
          </button>
        </div>

        {workflowStage === 'editing_room' && (
          <>
            {onToggleProCutDrawer && (
              <button
                type="button"
                onClick={onToggleProCutDrawer}
                title="Mở bảng tạo Batch / Pro Cut"
                className={`h-7 px-2.5 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  proCutDrawerOpen
                    ? 'bg-[#D4A359]/20 border-[#D4A359]/50 text-[#F5DFB0]'
                    : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-zinc-200'
                }`}
              >
                <Settings2 className="w-3.5 h-3.5 text-[#D4A359]" />
                <span className="hidden lg:inline">Tạo Batch / Pro Cut</span>
              </button>
            )}

            {onOpenProfileVariants && (
              <button
                type="button"
                onClick={onOpenProfileVariants}
                title="Quản lý Profile & Variants"
                className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                <span className="hidden 2xl:inline">Profile</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenTemplateLibrary}
              title="Quản lý & áp dụng Video Template"
              className="h-7 px-2.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Bookmark className="w-3.5 h-3.5 text-[#E4B872]" />
              <span className="hidden sm:inline">Mẫu Video</span>
            </button>

            {onAddBlankVideo && (
              <button
                type="button"
                onClick={onAddBlankVideo}
                title="Thêm video mới vào danh sách Batch"
                className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[11px] font-medium text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span className="hidden 2xl:inline">Thêm video</span>
              </button>
            )}

            <button
              type="button"
              disabled={videoCount === 0}
              onClick={onPreviewActive}
              title="Xem trước video đang chọn"
              className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] disabled:opacity-40 text-[11px] font-medium text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
            >
              <Play className="w-3 h-3 text-[#E4B872] fill-current" />
              <span>Preview</span>
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => void handleSave()}
          className="h-7 px-2.5 rounded-md bg-[#1B1E28] hover:bg-[#252936] border border-white/[0.1] text-[11px] font-medium text-zinc-100 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          {justSaved ? (
            <Check className="w-3.5 h-3.5 text-emerald-400" />
          ) : (
            <Save className="w-3.5 h-3.5 text-zinc-300" />
          )}
          <span>{justSaved ? 'Đã lưu' : 'Save'}</span>
        </button>

        {workflowStage === 'editing_room' && (
          <button
            type="button"
            disabled={videoCount === 0}
            onClick={onFinishToPlan}
            title={
              errorCount > 0
                ? `Còn ${errorCount} lỗi tài nguyên — nhấn để xem bảng kiểm tra & Kế hoạch sản xuất`
                : warningCount > 0
                ? `${warningCount} cảnh báo — nhấn để kiểm tra Kế hoạch sản xuất`
                : 'Hoàn tất biên tập và mở Kế hoạch sản xuất'
            }
            className="h-7 px-3 rounded-md bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-45 text-black text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shadow-sm"
          >
            {errorCount === 0 && readyCount === videoCount && videoCount > 0 ? (
              <CheckCircle2 className="w-3.5 h-3.5" />
            ) : (
              <ClipboardCheck className="w-3.5 h-3.5" />
            )}
            <span>Finish</span>
            {(errorCount > 0 || warningCount > 0) && (
              <span className="px-1 rounded bg-black/20 font-mono-tabular text-[10px]">
                {errorCount > 0 ? `${errorCount}!` : `${warningCount}⚠`}
              </span>
            )}
          </button>
        )}
      </div>
    </header>
  );
};
