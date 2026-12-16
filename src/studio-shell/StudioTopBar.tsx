import React, { useState } from 'react';
import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  Download,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Redo2,
  RotateCcw,
  Save,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';

interface StudioTopBarProps {
  title: string;
  onChangeTitle?: (nextTitle: string) => void;
  saveStatus?: 'saved' | 'unsaved' | 'saving';
  saveStatusText?: string;
  onBack?: () => void;
  backLabel?: string;
  modeSlot?: React.ReactNode;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canvasZoom: 'fit' | number;
  onChangeCanvasZoom: (zoom: 'fit' | number) => void;
  isPlaying?: boolean;
  onTogglePlay?: () => void;
  isPreviewFull?: boolean;
  onTogglePreviewFull?: () => void;
  onSave?: () => void | Promise<void>;
  saveLabel?: string;
  isAdmin?: boolean;
  onPublishTemplate?: () => void;
  publishLabel?: string;
  onExport?: () => void;
  exportLabel?: string;
  exportDisabled?: boolean;
  extraRightSlot?: React.ReactNode;
}

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const StudioTopBar: React.FC<StudioTopBarProps> = ({
  title,
  onChangeTitle,
  saveStatus = 'saved',
  saveStatusText,
  onBack,
  backLabel = 'Timeline',
  modeSlot,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  canvasZoom,
  onChangeCanvasZoom,
  isPlaying = false,
  onTogglePlay,
  isPreviewFull = false,
  onTogglePreviewFull,
  onSave,
  saveLabel = 'Lưu',
  isAdmin = false,
  onPublishTemplate,
  publishLabel = 'Lưu thành mẫu',
  onExport,
  exportLabel = 'Xuất MP4',
  exportDisabled = false,
  extraRightSlot,
}) => {
  const [editingTitle, setEditingTitle] = useState(false);
  const [draftTitle, setDraftTitle] = useState(title);
  const [justSaved, setJustSaved] = useState(false);

  const zoomNumeric = canvasZoom === 'fit' ? 1 : canvasZoom;

  const stepZoom = (dir: -1 | 1) => {
    if (dir > 0) {
      const next = ZOOM_STEPS.find((z) => z > zoomNumeric + 0.02) ?? 2;
      onChangeCanvasZoom(next);
    } else {
      const prev = [...ZOOM_STEPS].reverse().find((z) => z < zoomNumeric - 0.02) ?? 0.5;
      onChangeCanvasZoom(prev);
    }
  };

  const commitTitle = () => {
    setEditingTitle(false);
    const trimmed = draftTitle.trim();
    if (trimmed && trimmed !== title && onChangeTitle) {
      onChangeTitle(trimmed);
    } else {
      setDraftTitle(title);
    }
  };

  const handleSaveClick = async () => {
    if (!onSave) return;
    await onSave();
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1600);
  };

  const resolvedStatusLabel =
    saveStatusText ||
    (saveStatus === 'saving'
      ? 'Đang lưu...'
      : saveStatus === 'unsaved'
      ? 'Chưa lưu'
      : 'Đã lưu');

  return (
    <div className="h-11 px-2.5 sm:px-3.5 bg-[#101218] border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0 select-none">
      {/* Left: Back + Editable Project/Template Title + Save status + Mode switcher */}
      <div className="flex items-center gap-2 min-w-0">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            title={`Quay lại ${backLabel}`}
            className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.11] border border-white/[0.08] text-[11px] font-medium text-[#D1D5DB] hover:text-white inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{backLabel}</span>
          </button>
        )}

        <div className="flex items-center gap-2 min-w-0">
          {editingTitle && onChangeTitle ? (
            <input
              type="text"
              autoFocus
              value={draftTitle}
              onChange={(e) => setDraftTitle(e.target.value)}
              onBlur={commitTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') commitTitle();
                if (e.key === 'Escape') {
                  setDraftTitle(title);
                  setEditingTitle(false);
                }
              }}
              className="h-7 px-2 rounded bg-[#0B0C0E] border border-[#D4A359]/70 text-xs font-semibold text-white focus:outline-none w-36 sm:w-48"
            />
          ) : (
            <button
              type="button"
              onClick={() => {
                if (!onChangeTitle) return;
                setDraftTitle(title);
                setEditingTitle(true);
              }}
              title={onChangeTitle ? 'Nhấn để đổi tên dự án / mẫu' : title}
              className={`text-xs font-semibold text-[#F5F5F7] truncate max-w-[140px] sm:max-w-[200px] text-left whitespace-nowrap ${
                onChangeTitle ? 'hover:text-[#E4B872] cursor-pointer' : 'cursor-default'
              }`}
            >
              {title}
            </button>
          )}

          <span
            className="hidden md:inline-flex items-center gap-1 text-[10.5px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap shrink-0"
            title="Trạng thái lưu hiện tại"
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                saveStatus === 'saving'
                  ? 'bg-[#E4B872] animate-pulse'
                  : saveStatus === 'unsaved'
                  ? 'bg-amber-400'
                  : 'bg-emerald-400'
              }`}
            />
            <span>{resolvedStatusLabel}</span>
          </span>
        </div>

        {modeSlot && <div className="hidden lg:flex items-center pl-2 border-l border-white/[0.08]">{modeSlot}</div>}
      </div>

      {/* Right: Undo/Redo + Zoom + Preview + Save + Publish + Export */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {modeSlot && <div className="flex lg:hidden items-center">{modeSlot}</div>}

        {(onUndo || onRedo) && (
          <div className="flex items-center gap-0.5 pr-1 border-r border-white/[0.08]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              className="w-7 h-7 rounded-md hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed text-[#D1D5DB] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
              className="w-7 h-7 rounded-md hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed text-[#D1D5DB] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Zoom Controls */}
        <div className="hidden md:flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => stepZoom(-1)}
            disabled={zoomNumeric <= 0.5}
            title="Thu nhỏ Canvas"
            className="w-6 h-6 rounded hover:bg-white/[0.08] disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <ZoomOut className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={() => onChangeCanvasZoom('fit')}
            title="Khớp màn hình (Fit to screen)"
            className="min-w-[38px] h-6 px-1 rounded hover:bg-white/[0.08] text-[10.5px] font-mono-tabular text-[#E5E7EB] flex items-center justify-center cursor-pointer whitespace-nowrap"
          >
            {canvasZoom === 'fit' ? 'Fit' : `${Math.round(canvasZoom * 100)}%`}
          </button>
          <button
            type="button"
            onClick={() => stepZoom(1)}
            disabled={zoomNumeric >= 2}
            title="Phóng to Canvas"
            className="w-6 h-6 rounded hover:bg-white/[0.08] disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <ZoomIn className="w-3 h-3" />
          </button>
          {canvasZoom !== 'fit' && (
            <button
              type="button"
              onClick={() => onChangeCanvasZoom('fit')}
              title="Đặt lại vừa khung"
              className="w-6 h-6 rounded hover:bg-white/[0.08] text-[#E4B872] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Preview Play / Fullscreen */}
        {onTogglePlay && (
          <button
            type="button"
            onClick={onTogglePlay}
            title={isPlaying ? 'Tạm dừng Preview (Space)' : 'Phát Preview (Space)'}
            className={`h-7 px-2 rounded-md border text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              isPlaying
                ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#E5E7EB]'
            }`}
          >
            {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span className="hidden xl:inline">{isPlaying ? 'Tạm dừng' : 'Preview'}</span>
          </button>
        )}

        {onTogglePreviewFull && (
          <button
            type="button"
            onClick={onTogglePreviewFull}
            title={isPreviewFull ? 'Thoát toàn khung Preview' : 'Xem Preview toàn khung'}
            className={`hidden sm:inline-flex w-7 h-7 rounded-md border items-center justify-center cursor-pointer ${
              isPreviewFull
                ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#D1D5DB] hover:text-white'
            }`}
          >
            {isPreviewFull ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        {extraRightSlot}

        {/* Save */}
        {onSave && (
          <button
            type="button"
            onClick={handleSaveClick}
            title="Lưu cấu hình / bản nháp hiện tại"
            className="h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.09] text-[11px] font-medium text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {justSaved ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" />
            ) : (
              <Save className="w-3.5 h-3.5 text-[#E4B872]" />
            )}
            <span>{justSaved ? 'Đã lưu' : saveLabel}</span>
          </button>
        )}

        {/* Admin Save/Publish as Template */}
        {isAdmin && onPublishTemplate && (
          <button
            type="button"
            onClick={onPublishTemplate}
            title="Xuất bản / Lưu thành mẫu dùng chung (chỉ Admin)"
            className="hidden sm:inline-flex h-7 px-2.5 rounded-md bg-white/[0.06] hover:bg-[#D4A359]/18 border border-white/[0.1] hover:border-[#D4A359]/50 text-[11px] font-medium text-[#E4B872] items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <BookmarkPlus className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">{publishLabel}</span>
          </button>
        )}

        {/* Export CTA */}
        {onExport && (
          <button
            type="button"
            disabled={exportDisabled}
            onClick={onExport}
            title={exportLabel}
            className="h-7 px-2.5 sm:px-3 rounded-md bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 disabled:cursor-not-allowed text-[11px] font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{exportLabel}</span>
          </button>
        )}
      </div>
    </div>
  );
};
