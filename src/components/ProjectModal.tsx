import React, { useEffect, useRef, useState } from 'react';
import {
  FileJson,
  FolderPlus,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  ProjectState,
  StoredProjectSummary,
} from '../types/studio';
import {
  buildProjectJsonExport,
  deleteProjectFromDb,
  ExportedProjectJson,
  listProjectsFromDb,
  loadProjectFromDb,
} from '../project-manager/indexedDbStorage';
import { createEmptyProject } from '../hooks/useProjectStore';
import { formatTimecode } from '../utils/timecode';

interface ProjectModalProps {
  isOpen: boolean;
  currentProject: ProjectState;
  onClose: () => void;
  onLoadProject: (project: ProjectState) => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  isOpen,
  currentProject,
  onClose,
  onLoadProject,
}) => {
  const [projects, setProjects] = useState<StoredProjectSummary[]>([]);
  const [newName, setNewName] = useState('Video Giới Thiệu Thiện Linh');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  const refreshList = async () => {
    setLoading(true);
    try {
      const list = await listProjectsFromDb();
      setProjects(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      setMessage(null);
      refreshList();
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleCreateNew = () => {
    const clean = newName.trim() || 'Dự án Thiện Linh Mới';
    const created = createEmptyProject(clean);
    onLoadProject(created);
    onClose();
  };

  const handleOpenSaved = async (id: string) => {
    setLoading(true);
    try {
      const loaded = await loadProjectFromDb(id);
      if (loaded) {
        onLoadProject(loaded);
        onClose();
      } else {
        setMessage('Không tìm thấy dữ liệu dự án trong bộ nhớ trình duyệt.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteSaved = async (id: string) => {
    await deleteProjectFromDb(id);
    setConfirmDeleteId(null);
    await refreshList();
  };

  const handleExportJson = () => {
    const manifest = buildProjectJsonExport(currentProject);
    const blob = new Blob([JSON.stringify(manifest, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentProject.name.replace(/[^\w\u00C0-\u1EF9-]+/g, '_')}.tlvs.json`;
    a.click();
    URL.revokeObjectURL(url);
    setMessage('Đã xuất tệp JSON dự án kèm hướng dẫn quản lý file nguồn.');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportedProjectJson;
      if (!parsed?.project?.clips || !parsed?.project?.tracks) {
        throw new Error('Tệp JSON không đúng định dạng Thiện Linh Video Studio.');
      }

      // Attempt to rehydrate any matching media already stored in IndexedDB on this device
      const existingLoaded = await loadProjectFromDb(parsed.project.id);
      if (existingLoaded) {
        onLoadProject(existingLoaded);
        onClose();
        return;
      }

      // Otherwise load structure cleanly and warn if source media needs re-import
      const restored: ProjectState = {
        ...parsed.project,
        media: parsed.project.media.map((m) => ({
          ...m,
          objectUrl: '',
        })),
      };
      onLoadProject(restored);
      setMessage(
        'Đã khôi phục cấu trúc Timeline từ JSON. Nếu mở trên thiết bị mới, vui lòng thêm lại các tệp nguồn vào Media Library.'
      );
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Không thể đọc tệp JSON.');
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl rounded-2xl bg-[#14161B] border border-white/12 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <h2 className="text-base font-display font-bold text-[#F5F5F7]">
              Quản lý Dự án (IndexedDB)
            </h2>
            <p className="text-xs text-[#9CA3AF] mt-0.5">
              Dự án được lưu tự động trực tiếp trên trình duyệt của thiết bị này.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {message && (
            <div className="p-3 rounded-xl bg-[#D4A359]/15 border border-[#D4A359]/35 text-xs text-[#E8C587]">
              {message}
            </div>
          )}

          {/* Create New */}
          <div className="p-3.5 rounded-xl bg-[#111317] border border-white/10 space-y-2.5">
            <div className="text-xs font-semibold text-[#E5E7EB]">Tạo dự án mới</div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Nhập tên dự án..."
                className="flex-1 px-3 py-2 rounded-lg bg-[#1B1E25] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              />
              <button
                type="button"
                onClick={handleCreateNew}
                className="px-4 py-2 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Tạo dự án mới</span>
              </button>
            </div>
          </div>

          {/* JSON Import / Export */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="px-3.5 py-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#242934] border border-white/10 text-xs font-medium text-[#F5F5F7] flex items-center justify-center gap-2 cursor-pointer"
            >
              <FileJson className="w-4 h-4 text-[#D4A359]" />
              <span>Xuất dự án JSON (hiện tại)</span>
            </button>

            <button
              type="button"
              onClick={() => jsonInputRef.current?.click()}
              className="px-3.5 py-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#242934] border border-white/10 text-xs font-medium text-[#F5F5F7] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4 text-[#D4A359]" />
              <span>Nhập tệp JSON dự án</span>
            </button>
            <input
              ref={jsonInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJson}
              className="hidden"
            />
          </div>

          {/* Saved Projects List */}
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#9CA3AF]">
              Dự án đã lưu trên thiết bị ({projects.length})
            </div>

            {loading ? (
              <div className="text-xs text-[#9CA3AF] py-6 text-center">Đang tải danh sách...</div>
            ) : projects.length === 0 ? (
              <div className="text-xs text-[#9CA3AF] py-6 text-center border border-dashed border-white/10 rounded-xl">
                Chưa có dự án nào được lưu trong IndexedDB.
              </div>
            ) : (
              <div className="space-y-2">
                {projects.map((p) => (
                  <div
                    key={p.id}
                    className={`p-3 rounded-xl border flex items-center justify-between gap-3 ${
                      p.id === currentProject.id
                        ? 'bg-[#D4A359]/10 border-[#D4A359]/45'
                        : 'bg-[#111317] border-white/10'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                        {p.name}
                        {p.id === currentProject.id && (
                          <span className="ml-2 text-[10px] text-[#D4A359]">(Đang mở)</span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] font-mono-tabular mt-0.5 flex flex-wrap gap-x-2">
                        <span>{p.aspectRatio}</span>
                        <span>·</span>
                        <span>{formatTimecode(p.duration, false)}</span>
                        <span>·</span>
                        <span>{p.clipCount} lớp</span>
                        <span>·</span>
                        <span>{new Date(p.updatedAt).toLocaleString('vi-VN')}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.id !== currentProject.id && (
                        <button
                          type="button"
                          onClick={() => handleOpenSaved(p.id)}
                          className="min-h-[40px] px-3.5 py-1.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-semibold text-[#0B0C0E] cursor-pointer whitespace-nowrap"
                        >
                          Mở
                        </button>
                      )}
                      {confirmDeleteId === p.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteSaved(p.id)}
                            className="min-h-[40px] px-2.5 rounded-lg bg-red-500 hover:bg-red-600 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                          >
                            Xác nhận xóa
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-2 rounded-lg bg-[#1B1E25] border border-white/10 text-[11px] text-[#9CA3AF] cursor-pointer"
                          >
                            Hủy
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          title="Xóa dự án này"
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="min-w-[40px] min-h-[40px] rounded-lg hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
