import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  ExportedProjectJson,
  deleteProjectFromDb,
  listProjectsFromDb,
  loadProjectFromDb,
} from '../project-manager/indexedDbStorage';
import { StudioSessionInfo } from '../template-studio/templateRepository';
import { ProjectState, StoredProjectSummary } from '../types/studio';
import { formatTimecode } from '../utils/timecode';

interface StartHubViewProps {
  session: StudioSessionInfo;
  onStartNewEdit: () => void;
  onOpenSavedProject: (project: ProjectState) => void;
  onOpenTemplates: () => void;
  onOpenMusicSync: () => void;
  onOpenLogin: () => void;
}

type HubStep = 'menu' | 'open_project';

/** Apple SF-Symbol-inspired hierarchical glyphs */
const NewEditGlyph: React.FC = () => (
  <svg
    width="42"
    height="42"
    viewBox="0 0 42 42"
    fill="none"
    aria-hidden="true"
    className="shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
  >
    <rect
      x="5"
      y="9"
      width="32"
      height="24"
      rx="7"
      fill="url(#appleNewEditBg)"
    />
    <rect
      x="5.5"
      y="9.5"
      width="31"
      height="23"
      rx="6.5"
      stroke="white"
      strokeOpacity="0.18"
    />
    <path
      d="M17.5 16.4C17.5 15.55 18.42 15.02 19.15 15.46L26.85 20.06C27.55 20.48 27.55 21.52 26.85 21.94L19.15 26.54C18.42 26.98 17.5 26.45 17.5 25.6V16.4Z"
      fill="#F5F5F7"
    />
    <defs>
      <linearGradient id="appleNewEditBg" x1="21" y1="9" x2="21" y2="33" gradientUnits="userSpaceOnUse">
        <stop stopColor="#E4B872" stopOpacity="0.32" />
        <stop offset="1" stopColor="#D4A359" stopOpacity="0.14" />
      </linearGradient>
    </defs>
  </svg>
);

const OpenProjectGlyph: React.FC = () => (
  <svg
    width="42"
    height="42"
    viewBox="0 0 42 42"
    fill="none"
    aria-hidden="true"
    className="shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
  >
    <path
      d="M6 12.5C6 9.74 8.24 7.5 11 7.5H16.2C17.25 7.5 18.25 7.98 18.91 8.8L20.5 10.8H31C33.76 10.8 36 13.04 36 15.8V29.5C36 32.26 33.76 34.5 31 34.5H11C8.24 34.5 6 32.26 6 29.5V12.5Z"
      fill="white"
      fillOpacity="0.14"
    />
    <rect
      x="6"
      y="14"
      width="30"
      height="20.5"
      rx="6"
      fill="url(#appleFolderFront)"
    />
    <rect
      x="6.5"
      y="14.5"
      width="29"
      height="19.5"
      rx="5.5"
      stroke="white"
      strokeOpacity="0.2"
    />
    <rect x="13" y="22" width="16" height="2.2" rx="1.1" fill="#F5F5F7" fillOpacity="0.9" />
    <defs>
      <linearGradient id="appleFolderFront" x1="21" y1="14" x2="21" y2="34.5" gradientUnits="userSpaceOnUse">
        <stop stopColor="#FFFFFF" stopOpacity="0.24" />
        <stop offset="1" stopColor="#FFFFFF" stopOpacity="0.09" />
      </linearGradient>
    </defs>
  </svg>
);

const TemplateGlyph: React.FC = () => (
  <svg
    width="42"
    height="42"
    viewBox="0 0 42 42"
    fill="none"
    aria-hidden="true"
    className="shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
  >
    <rect
      x="11"
      y="7"
      width="20"
      height="14"
      rx="4"
      fill="white"
      fillOpacity="0.14"
    />
    <rect
      x="8.5"
      y="12"
      width="25"
      height="16"
      rx="5"
      fill="white"
      fillOpacity="0.22"
    />
    <rect
      x="6"
      y="17.5"
      width="30"
      height="17"
      rx="6"
      fill="url(#appleTemplateFront)"
    />
    <rect
      x="6.5"
      y="18"
      width="29"
      height="16"
      rx="5.5"
      stroke="white"
      strokeOpacity="0.24"
    />
    <circle cx="14.5" cy="26" r="2.2" fill="#F5F5F7" />
    <rect x="19.5" y="24.9" width="10" height="2.2" rx="1.1" fill="#F5F5F7" fillOpacity="0.88" />
    <defs>
      <linearGradient id="appleTemplateFront" x1="21" y1="17.5" x2="21" y2="34.5" gradientUnits="userSpaceOnUse">
        <stop stopColor="#E4B872" stopOpacity="0.34" />
        <stop offset="1" stopColor="#D4A359" stopOpacity="0.16" />
      </linearGradient>
    </defs>
  </svg>
);

const MusicSyncGlyph: React.FC = () => (
  <svg
    width="42"
    height="42"
    viewBox="0 0 42 42"
    fill="none"
    aria-hidden="true"
    className="shrink-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-105"
  >
    <rect
      x="5"
      y="9"
      width="32"
      height="24"
      rx="7"
      fill="url(#appleMusicSyncBg)"
    />
    <rect
      x="5.5"
      y="9.5"
      width="31"
      height="23"
      rx="6.5"
      stroke="white"
      strokeOpacity="0.22"
    />
    <rect x="12.5" y="18.5" width="2.6" height="6" rx="1.3" fill="#F5F5F7" />
    <rect x="17.2" y="14.5" width="2.6" height="14" rx="1.3" fill="#E4B872" />
    <rect x="21.9" y="16.5" width="2.6" height="10" rx="1.3" fill="#F5F5F7" />
    <rect x="26.6" y="13.5" width="2.6" height="16" rx="1.3" fill="#E4B872" />
    <defs>
      <linearGradient id="appleMusicSyncBg" x1="21" y1="9" x2="21" y2="33" gradientUnits="userSpaceOnUse">
        <stop stopColor="#E4B872" stopOpacity="0.34" />
        <stop offset="1" stopColor="#D4A359" stopOpacity="0.14" />
      </linearGradient>
    </defs>
  </svg>
);

export const StartHubView: React.FC<StartHubViewProps> = ({
  session,
  onStartNewEdit,
  onOpenSavedProject,
  onOpenTemplates,
  onOpenMusicSync,
  onOpenLogin,
}) => {
  const [hubStep, setHubStep] = useState<HubStep>('menu');
  const [projects, setProjects] = useState<StoredProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState<boolean>(true);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const loadProjects = async () => {
    setLoadingProjects(true);
    try {
      const savedList = await listProjectsFromDb();
      setProjects(savedList);
    } catch {
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  };

  useEffect(() => {
    if (hubStep === 'open_project') {
      void loadProjects();
    }
  }, [hubStep]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, searchQuery]);

  const handleOpenProjectById = async (projectId: string) => {
    setStatusMessage(null);
    setOpeningId(projectId);
    try {
      const loaded = await loadProjectFromDb(projectId);
      if (loaded) {
        onOpenSavedProject(loaded);
      } else {
        setStatusMessage('Không tìm thấy dữ liệu dự án trong bộ nhớ trình duyệt.');
      }
    } catch {
      setStatusMessage('Không thể mở dự án này. Vui lòng thử lại.');
    } finally {
      setOpeningId(null);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await deleteProjectFromDb(projectId);
      setConfirmDeleteId(null);
      await loadProjects();
    } catch {
      setStatusMessage('Không thể xóa dự án khỏi bộ nhớ trình duyệt.');
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMessage(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportedProjectJson;
      if (!parsed?.project?.clips || !parsed?.project?.tracks) {
        throw new Error('Tệp JSON không đúng định dạng Thiện Linh Video Studio.');
      }

      const existingLoaded = await loadProjectFromDb(parsed.project.id);
      if (existingLoaded) {
        onOpenSavedProject(existingLoaded);
        return;
      }

      const restored: ProjectState = {
        ...parsed.project,
        media: parsed.project.media.map((m) => ({
          ...m,
          objectUrl: '',
        })),
      };
      onOpenSavedProject(restored);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Không thể đọc tệp JSON dự án.'
      );
    }
  };

  return (
    <div
      className="font-apple flex-1 min-h-0 flex flex-col bg-[#08080A] text-[#F5F5F7] overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(ellipse 72% 48% at 50% 0%, rgba(255,255,255,0.045), transparent 72%)',
      }}
    >
      {/* Apple-style Minimal Single-Row Header (Zero Icons) */}
      <header className="h-13 px-5 sm:px-8 border-b border-white/[0.06] flex items-center justify-between gap-4 shrink-0">
        <span className="text-[14px] font-medium tracking-[-0.015em] text-[#F5F5F7]/90 whitespace-nowrap">
          Thiện Linh Studio
        </span>

        <button
          type="button"
          onClick={onOpenLogin}
          className="min-h-[32px] px-3.5 py-1 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[12px] font-medium text-[#F5F5F7]/90 transition-all duration-150 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#D4A359]"
        >
          {session.isAuthenticated
            ? `${session.operatorName}${session.isAdmin ? ' · Admin' : ''}`
            : 'Login'}
        </button>
      </header>

      {/* Main Content */}
      <main className="flex-1 min-h-0 overflow-y-auto">
        <div
          className={`${
            hubStep === 'menu' ? 'max-w-[740px]' : 'max-w-3xl'
          } mx-auto px-5 sm:px-8 py-8 min-h-full flex flex-col justify-center`}
        >
          {hubStep === 'menu' ? (
            <section aria-labelledby="start-hub-heading" className="space-y-8">
              <h1
                id="start-hub-heading"
                className="text-[26px] sm:text-[32px] font-semibold tracking-[-0.03em] text-[#F5F5F7] text-center text-balance"
              >
                Chọn chế độ làm việc
              </h1>

              {/* Apple-Inspired Frosted Squircle Launcher */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5 sm:gap-4">
                <button
                  type="button"
                  onClick={onStartNewEdit}
                  className="group min-h-[78px] sm:min-h-[148px] px-5 py-4 sm:py-7 rounded-[22px] bg-[#1C1C1E]/75 hover:bg-[#242428]/90 active:scale-[0.975] backdrop-blur-2xl border border-white/[0.09] hover:border-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_18px_40px_-16px_rgba(0,0,0,0.75)] flex flex-row sm:flex-col items-center justify-start sm:justify-center gap-4 sm:gap-3.5 text-left sm:text-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D4A359]"
                >
                  <NewEditGlyph />
                  <span className="text-[15px] sm:text-[15.5px] font-medium tracking-[-0.015em] text-[#F5F5F7] whitespace-nowrap">
                    Biên tập mới
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStatusMessage(null);
                    setSearchQuery('');
                    setConfirmDeleteId(null);
                    setHubStep('open_project');
                  }}
                  className="group min-h-[78px] sm:min-h-[148px] px-5 py-4 sm:py-7 rounded-[22px] bg-[#1C1C1E]/75 hover:bg-[#242428]/90 active:scale-[0.975] backdrop-blur-2xl border border-white/[0.09] hover:border-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_18px_40px_-16px_rgba(0,0,0,0.75)] flex flex-row sm:flex-col items-center justify-start sm:justify-center gap-4 sm:gap-3.5 text-left sm:text-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D4A359]"
                >
                  <OpenProjectGlyph />
                  <span className="text-[15px] sm:text-[15.5px] font-medium tracking-[-0.015em] text-[#F5F5F7] whitespace-nowrap">
                    Mở dự án cũ
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onOpenTemplates}
                  className="group min-h-[78px] sm:min-h-[148px] px-5 py-4 sm:py-7 rounded-[22px] bg-[#1C1C1E]/75 hover:bg-[#242428]/90 active:scale-[0.975] backdrop-blur-2xl border border-white/[0.09] hover:border-white/[0.2] shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_18px_40px_-16px_rgba(0,0,0,0.75)] flex flex-row sm:flex-col items-center justify-start sm:justify-center gap-4 sm:gap-3.5 text-left sm:text-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D4A359]"
                >
                  <TemplateGlyph />
                  <span className="text-[15px] sm:text-[15.5px] font-medium tracking-[-0.015em] text-[#F5F5F7] whitespace-nowrap">
                    Quick Auto
                  </span>
                </button>

                <button
                  type="button"
                  onClick={onOpenMusicSync}
                  className="group min-h-[78px] sm:min-h-[148px] px-5 py-4 sm:py-7 rounded-[22px] bg-[#1C1C1E]/75 hover:bg-[#242428]/90 active:scale-[0.975] backdrop-blur-2xl border border-[#D4A359]/25 hover:border-[#D4A359]/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_18px_40px_-16px_rgba(0,0,0,0.75)] flex flex-row sm:flex-col items-center justify-start sm:justify-center gap-4 sm:gap-3.5 text-left sm:text-center transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] sm:hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#D4A359]"
                >
                  <MusicSyncGlyph />
                  <span className="text-[15px] sm:text-[15.5px] font-medium tracking-[-0.015em] text-[#E4B872] whitespace-nowrap">
                    Pro Cut
                  </span>
                </button>
              </div>
            </section>
          ) : (
            /* Detailed View for Choice 2: Mở dự án cũ */
            <section aria-labelledby="saved-projects-heading" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setHubStep('menu')}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.09] text-[13px] font-medium text-[#F5F5F7] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.8} />
                    <span>Quay lại</span>
                  </button>
                  <h1
                    id="saved-projects-heading"
                    className="text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#F5F5F7] truncate"
                  >
                    Mở dự án cũ
                  </h1>
                </div>

                <button
                  type="button"
                  onClick={() => jsonInputRef.current?.click()}
                  className="min-h-[38px] px-4 py-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.09] text-[13px] font-medium text-[#F5F5F7] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Upload className="w-3.5 h-3.5 text-[#E4B872]" strokeWidth={1.8} />
                  <span>Nhập JSON</span>
                </button>
                <input
                  ref={jsonInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportJson}
                  className="hidden"
                />
              </div>

              {statusMessage && (
                <div className="p-3.5 rounded-2xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-200">
                  {statusMessage}
                </div>
              )}

              {/* Search Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2" strokeWidth={1.75} />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm dự án..."
                    className="w-full min-h-[40px] pl-10 pr-4 py-2 rounded-full bg-[#1C1C1E]/85 border border-white/[0.09] text-[13px] text-[#F5F5F7] placeholder:text-[#8E8E93] focus:outline-none focus:border-white/25"
                  />
                </div>
                <div className="text-xs text-[#8E8E93] font-mono-tabular">
                  {filteredProjects.length} / {projects.length} dự án
                </div>
              </div>

              {/* Saved Projects List */}
              {loadingProjects ? (
                <div className="space-y-2.5">
                  {[1, 2, 3].map((idx) => (
                    <div
                      key={idx}
                      className="h-[68px] rounded-[18px] bg-[#1C1C1E]/60 border border-white/[0.06] animate-pulse"
                    />
                  ))}
                </div>
              ) : filteredProjects.length === 0 ? (
                <div className="rounded-[22px] bg-[#1C1C1E]/75 border border-white/[0.08] p-8 sm:p-10 text-center space-y-4">
                  <div className="flex justify-center">
                    <OpenProjectGlyph />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold tracking-[-0.015em] text-[#F5F5F7]">
                      {projects.length === 0
                        ? 'Chưa có dự án nào được lưu'
                        : 'Không tìm thấy dự án phù hợp'}
                    </h2>
                    <p className="text-[13px] text-[#8E8E93]">
                      {projects.length === 0
                        ? 'Hãy bắt đầu biên tập mới hoặc nhập từ tệp JSON.'
                        : 'Thử từ khóa tìm kiếm khác.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    <button
                      type="button"
                      onClick={onStartNewEdit}
                      className="min-h-[38px] px-5 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-white text-[13px] font-semibold text-[#0B0C0E] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Biên tập mới
                    </button>
                    <button
                      type="button"
                      onClick={onOpenTemplates}
                      className="min-h-[38px] px-5 py-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.13] border border-white/[0.1] text-[13px] font-medium text-[#F5F5F7] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      Quick Auto
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredProjects.map((p) => (
                    <div
                      key={p.id}
                      className="rounded-[18px] bg-[#1C1C1E]/75 hover:bg-[#242428]/85 border border-white/[0.08] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="text-[14px] font-semibold tracking-[-0.01em] text-[#F5F5F7] truncate">
                          {p.name}
                        </div>
                        <div className="text-xs text-[#8E8E93] font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{p.aspectRatio}</span>
                          <span aria-hidden="true">·</span>
                          <span>{formatTimecode(p.duration, false)}</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.clipCount} lớp</span>
                          <span aria-hidden="true">·</span>
                          <span>{new Date(p.updatedAt).toLocaleString('vi-VN')}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={openingId === p.id}
                          onClick={() => handleOpenProjectById(p.id)}
                          className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#F5F5F7] hover:bg-white disabled:opacity-50 text-[13px] font-semibold text-[#0B0C0E] transition-colors cursor-pointer whitespace-nowrap"
                        >
                          {openingId === p.id ? 'Đang mở...' : 'Mở dự án'}
                        </button>

                        {confirmDeleteId === p.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteProject(p.id)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-red-500 hover:bg-red-600 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                            >
                              Xóa
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[38px] px-3.5 py-1.5 rounded-full bg-white/[0.08] text-xs text-[#E5E7EB] cursor-pointer whitespace-nowrap"
                            >
                              Hủy
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(p.id)}
                            aria-label={`Xóa dự án ${p.name}`}
                            title="Xóa dự án này"
                            className="min-w-[38px] min-h-[38px] rounded-full bg-white/[0.05] hover:bg-red-500/20 border border-white/[0.08] text-[#8E8E93] hover:text-red-300 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" strokeWidth={1.75} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      </main>
    </div>
  );
};
