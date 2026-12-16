import React, { useState } from 'react';
import {
  ArrowLeft,
  Download,
  Home,
  LogIn,
  Maximize2,
  Minimize2,
  Redo2,
  RotateCcw,
  Undo2,
  UserCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { StudioSessionInfo } from '../template-studio/templateRepository';
import { WorkspaceViewMode } from '../types/template';

interface TopToolbarProps {
  workspaceMode: WorkspaceViewMode;
  onChangeWorkspaceMode: (mode: WorkspaceViewMode) => void;
  isAdmin?: boolean;
  session?: StudioSessionInfo;
  projectName: string;
  onChangeProjectName: (name: string) => void;
  onBackToHome?: () => void;
  onBack?: () => void;
  backLabel?: string;
  onOpenProjectManager: () => void;
  onSaveProject: () => Promise<void>;
  onOpenExport?: () => void;
  canExport?: boolean;
  onOpenLogin?: () => void;
  isSaving: boolean;
  lastSavedAt: number | null;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  canvasZoom?: 'fit' | number;
  onChangeCanvasZoom?: (zoom: 'fit' | number) => void;
  isPreviewFull?: boolean;
  onTogglePreviewFull?: () => void;
}

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

export const TopToolbar: React.FC<TopToolbarProps> = ({
  workspaceMode,
  onChangeWorkspaceMode,
  isAdmin = false,
  session,
  projectName,
  onChangeProjectName,
  onBackToHome,
  onBack,
  backLabel,
  onOpenProjectManager,
  onSaveProject,
  onOpenExport,
  canExport = false,
  onOpenLogin,
  isSaving,
  lastSavedAt,
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  canvasZoom = 'fit',
  onChangeCanvasZoom,
  isPreviewFull = false,
  onTogglePreviewFull,
}) => {
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState(projectName);
  const [justSaved, setJustSaved] = useState(false);

  const commitName = () => {
    setEditingName(false);
    const trimmed = draftName.trim();
    if (trimmed && trimmed !== projectName) {
      onChangeProjectName(trimmed);
    } else {
      setDraftName(projectName);
    }
  };

  const handleManualSave = async () => {
    await onSaveProject();
    setJustSaved(true);
    window.setTimeout(() => setJustSaved(false), 1800);
  };

  const zoomNumeric = canvasZoom === 'fit' ? 1 : canvasZoom;
  const stepZoom = (dir: -1 | 1) => {
    if (!onChangeCanvasZoom) return;
    if (dir > 0) {
      const next = ZOOM_STEPS.find((z) => z > zoomNumeric + 0.02) ?? 2;
      onChangeCanvasZoom(next);
    } else {
      const prev = [...ZOOM_STEPS].reverse().find((z) => z < zoomNumeric - 0.02) ?? 0.5;
      onChangeCanvasZoom(prev);
    }
  };

  return (
    <header className="font-apple h-12 px-2.5 sm:px-4 bg-[#0D0D10]/95 border-b border-white/[0.08] flex items-center justify-between gap-2 sm:gap-3 shrink-0 z-30">
      {/* Zone 1: Home button + Editable Project Title + Compact Mode Switcher on <xl */}
      <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
        {onBackToHome && (
          <button
            type="button"
            onClick={onBackToHome}
            title="Quay về màn hình chính"
            aria-label="Màn hình chính"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#AEAEB2] hover:text-[#F5F5F7] transition-colors cursor-pointer shrink-0"
          >
            <Home className="w-4 h-4" />
          </button>
        )}
        {onBack && workspaceMode === 'editor' && (
          <button
            type="button"
            onClick={onBack}
            title={`Quay lại ${backLabel || 'trước'}`}
            className="inline-flex items-center gap-1 h-8 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11px] font-medium text-[#D1D5DB] hover:text-white transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
            <span className="hidden sm:inline">{backLabel || 'Quay lại'}</span>
          </button>
        )}
        {editingName ? (
          <input
            type="text"
            autoFocus
            value={draftName}
            onChange={(e) => setDraftName(e.target.value)}
            onBlur={commitName}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commitName();
              if (e.key === 'Escape') {
                setDraftName(projectName);
                setEditingName(false);
              }
            }}
            className="px-2.5 py-1 rounded-lg bg-[#1C1C1E] border border-white/25 text-xs sm:text-[13px] text-[#F5F5F7] focus:outline-none w-28 sm:w-44"
          />
        ) : (
          <button
            type="button"
            onClick={() => {
              setDraftName(projectName);
              setEditingName(true);
            }}
            title="Nhấn để đổi tên dự án"
            className="font-['Be_Vietnam_Pro',sans-serif] text-xs sm:text-[13px] font-medium tracking-[-0.01em] text-[#F5F5F7]/90 hover:text-white truncate max-w-[110px] sm:max-w-[170px] text-left cursor-pointer whitespace-nowrap"
          >
            {projectName}
          </button>
        )}

        {(workspaceMode === 'editor' ||
          workspaceMode === 'motion_assets' ||
          workspaceMode === 'motion_studio' ||
          workspaceMode === 'motion_title' ||
          workspaceMode === 'photo_gallery_3d') && (
          <select
            aria-label="Chuyển module Studio"
            value={
              workspaceMode === 'motion_studio' || workspaceMode === 'motion_title'
                ? 'motion_assets'
                : workspaceMode
            }
            onChange={(e) => onChangeWorkspaceMode(e.target.value as WorkspaceViewMode)}
            className="inline-flex xl:hidden h-7 px-2 rounded-md bg-white/[0.06] border border-white/[0.1] text-[11px] font-medium text-[#D1D5DB] focus:outline-none cursor-pointer"
          >
            <option value="editor" className="bg-[#14161B]">Biên tập</option>
            <option value="templates" className="bg-[#14161B]">Quick Auto</option>
            <option value="super_editor" className="bg-[#14161B]">Pro Cut</option>
            <option value="motion_assets" className="bg-[#14161B]">Motion Assets</option>
            <option value="photo_gallery_3d" className="bg-[#14161B]">3D Gallery</option>
            {isAdmin && <option value="admin" className="bg-[#14161B]">Admin</option>}
          </select>
        )}
      </div>

      {/* Zone 2: Clean Rectangular Studio Mode Switcher */}
      <nav
        aria-label="Chế độ làm việc"
        className={`${
          workspaceMode === 'editor' ||
          workspaceMode === 'motion_assets' ||
          workspaceMode === 'motion_studio' ||
          workspaceMode === 'motion_title' ||
          workspaceMode === 'photo_gallery_3d'
            ? 'hidden xl:flex'
            : 'flex'
        } items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08] overflow-x-auto no-scrollbar max-w-full min-w-0`}
      >
        <button
          type="button"
          onClick={() => onChangeWorkspaceMode('editor')}
          className={`min-h-[30px] px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            workspaceMode === 'editor'
              ? 'bg-white/[0.14] text-[#F5F5F7]'
              : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
          }`}
        >
          Biên tập
        </button>
        <button
          type="button"
          onClick={() => onChangeWorkspaceMode('templates')}
          className={`min-h-[30px] px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            workspaceMode === 'templates'
              ? 'bg-white/[0.14] text-[#F5F5F7]'
              : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
          }`}
        >
          Quick Auto
        </button>
        <button
          type="button"
          onClick={() => onChangeWorkspaceMode('super_editor')}
          className={`min-h-[30px] px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            workspaceMode === 'super_editor' || workspaceMode === 'music_sync'
              ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
              : 'text-[#E4B872]/85 hover:text-[#E4B872]'
          }`}
        >
          Pro Cut
        </button>
        <button
          type="button"
          onClick={() => onChangeWorkspaceMode('motion_assets')}
          className={`min-h-[30px] px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            workspaceMode === 'motion_assets' ||
            workspaceMode === 'motion_studio' ||
            workspaceMode === 'motion_title'
              ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
              : 'text-[#E4B872]/85 hover:text-[#E4B872]'
          }`}
        >
          Motion Assets
        </button>
        <button
          type="button"
          onClick={() => onChangeWorkspaceMode('photo_gallery_3d')}
          className={`min-h-[30px] px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
            workspaceMode === 'photo_gallery_3d'
              ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
              : 'text-[#E4B872]/85 hover:text-[#E4B872]'
          }`}
        >
          3D Gallery
        </button>
        {isAdmin && (
          <button
            type="button"
            onClick={() => onChangeWorkspaceMode('admin')}
            className={`min-h-[30px] px-2 sm:px-2.5 py-1 rounded-md text-[11.5px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              workspaceMode === 'admin'
                ? 'bg-[#E4B872] text-[#0B0C0E] font-semibold'
                : 'text-[#E4B872]/90 hover:text-[#E4B872]'
            }`}
          >
            Admin
          </button>
        )}
      </nav>

      {/* Zone 3: Editor Controls (Undo/Redo, Zoom, Preview) + Project Actions & Export CTA */}
      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
        {workspaceMode === 'editor' && (onUndo || onRedo) && (
          <div className="flex items-center gap-0.5 pr-1 border-r border-white/[0.08]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={onUndo}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed text-[#D1D5DB] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={onRedo}
              title="Làm lại (Ctrl+Shift+Z)"
              aria-label="Làm lại"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed text-[#D1D5DB] hover:text-white flex items-center justify-center transition-colors cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {workspaceMode === 'editor' && onChangeCanvasZoom && (
          <div className="hidden md:flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              disabled={zoomNumeric <= 0.5}
              title="Thu nhỏ Canvas"
              aria-label="Thu nhỏ Canvas"
              className="w-6 h-6 rounded hover:bg-white/[0.08] disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onChangeCanvasZoom('fit')}
              title="Đặt lại vừa khung (Fit)"
              className="min-w-[40px] h-6 px-1 rounded hover:bg-white/[0.08] text-[11px] font-mono-tabular text-[#E5E7EB] flex items-center justify-center gap-0.5 cursor-pointer whitespace-nowrap"
            >
              {canvasZoom === 'fit' ? 'Fit' : `${Math.round(canvasZoom * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={zoomNumeric >= 2}
              title="Phóng to Canvas"
              aria-label="Phóng to Canvas"
              className="w-6 h-6 rounded hover:bg-white/[0.08] disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            {canvasZoom !== 'fit' && (
              <button
                type="button"
                onClick={() => onChangeCanvasZoom('fit')}
                title="Khớp màn hình"
                aria-label="Khớp màn hình"
                className="w-6 h-6 rounded hover:bg-white/[0.08] text-[#D4A359] flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>
        )}

        {workspaceMode === 'editor' && onTogglePreviewFull && (
          <button
            type="button"
            onClick={onTogglePreviewFull}
            title={isPreviewFull ? 'Thu gọn Preview' : 'Xem Preview toàn khung'}
            className={`hidden sm:inline-flex min-h-[30px] px-2 py-1 rounded-lg text-[11px] font-medium border items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              isPreviewFull
                ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#D1D5DB] hover:text-white'
            }`}
          >
            {isPreviewFull ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden lg:inline">Preview</span>
          </button>
        )}

        <button
          type="button"
          onClick={onOpenProjectManager}
          className="font-['Be_Vietnam_Pro',sans-serif] min-h-[30px] px-2 py-1 rounded-lg text-[11.5px] font-medium text-[#AEAEB2] hover:text-[#F5F5F7] hover:bg-white/[0.06] transition-colors cursor-pointer whitespace-nowrap shrink-0"
        >
          Dự án
        </button>

        {workspaceMode === 'editor' && (
          <button
            type="button"
            onClick={handleManualSave}
            disabled={isSaving}
            title={
              lastSavedAt
                ? `Đã lưu lúc ${new Date(lastSavedAt).toLocaleTimeString('vi-VN')}`
                : 'Lưu dự án'
            }
            className="min-h-[30px] px-2 sm:px-2.5 py-1 rounded-lg text-[11.5px] font-medium text-[#F5F5F7] bg-white/[0.07] hover:bg-white/[0.13] transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            {isSaving ? 'Đang lưu...' : justSaved ? 'Đã lưu' : 'Lưu'}
          </button>
        )}

        {onOpenExport && workspaceMode === 'editor' && (
          <button
            type="button"
            disabled={!canExport}
            onClick={onOpenExport}
            className="inline-flex min-h-[30px] px-2.5 sm:px-3 py-1 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-[11.5px] font-semibold text-[#0B0C0E] items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="sm:hidden">Xuất</span>
            <span className="hidden sm:inline">Xuất MP4</span>
          </button>
        )}

        {onOpenLogin && (
          <button
            type="button"
            onClick={onOpenLogin}
            title={session?.isAuthenticated ? session.operatorName : 'Đăng nhập'}
            className={`${
              workspaceMode === 'editor' ? 'hidden 2xl:inline-flex' : 'hidden lg:inline-flex'
            } min-h-[30px] px-2.5 py-1 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-[#D1D5DB] hover:text-white items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0`}
          >
            {session?.isAuthenticated ? (
              <UserCheck className="w-3.5 h-3.5 text-[#E4B872]" />
            ) : (
              <LogIn className="w-3.5 h-3.5" />
            )}
            <span className="max-w-[90px] truncate">
              {session?.isAuthenticated
                ? session.isAdmin
                  ? 'Admin'
                  : session.operatorName
                : 'Tài khoản'}
            </span>
          </button>
        )}
      </div>
    </header>
  );
};
