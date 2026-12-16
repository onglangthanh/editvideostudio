import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ChevronRight,
  Folder,
  FolderOpen,
  FolderSearch,
  Link2,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { extractDriveFolderIdFromInput } from '../cloud-sync/googleDriveAuth';
import {
  DriveFolderSummary,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
} from '../cloud-sync/googleDriveSync';
import type { KnowledgeCategoryMeta } from './types';

interface DriveFolderPickerModalProps {
  isOpen: boolean;
  category: KnowledgeCategoryMeta | null;
  currentFolderUrl?: string;
  defaultDriveRootId?: string | null;
  onClose: () => void;
  onSelectFolder: (folderInput: string) => Promise<void>;
}

export const DriveFolderPickerModal: React.FC<DriveFolderPickerModalProps> = ({
  isOpen,
  category,
  currentFolderUrl,
  defaultDriveRootId,
  onClose,
  onSelectFolder,
}) => {
  const [folderInput, setFolderInput] = useState(currentFolderUrl || '');
  const [searchQuery, setSearchQuery] = useState('');
  const [breadcrumbs, setBreadcrumbs] = useState<Array<{ id: string; name: string }>>([]);
  const [folders, setFolders] = useState<DriveFolderSummary[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadSubfolders = useCallback(
    async (parentId?: string, search?: string) => {
      if (!parentId) {
        setFolders([]);
        return;
      }
      setLoadingFolders(true);
      setErrorMsg(null);
      try {
        const list = await listPublicDriveFolders({
          parentId,
          search: search?.trim() || undefined,
        });
        setFolders(list);
      } catch (err) {
        setFolders([]);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Không đọc được danh sách thư mục Google Drive.'
        );
      } finally {
        setLoadingFolders(false);
      }
    },
    []
  );

  const browseFromInput = useCallback(
    async (rawInput: string, fallbackName = 'Thư mục Drive') => {
      const folderId = extractDriveFolderIdFromInput(rawInput);
      if (!folderId) {
        setErrorMsg(
          'Link hoặc Folder ID Google Drive chưa hợp lệ. Hãy dán link dạng drive.google.com/drive/folders/... hoặc ID thư mục.'
        );
        return;
      }
      setLoadingFolders(true);
      setErrorMsg(null);
      try {
        const info = await resolvePublicDriveFolder(folderId);
        setBreadcrumbs([{ id: info.id, name: info.name || fallbackName }]);
        setFolderInput(info.webViewLink || `https://drive.google.com/drive/folders/${info.id}`);
        const list = await listPublicDriveFolders({
          parentId: info.id,
          search: searchQuery.trim() || undefined,
        });
        setFolders(list);
      } catch (err) {
        setFolders([]);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Không truy cập được thư mục Google Drive này.'
        );
      } finally {
        setLoadingFolders(false);
      }
    },
    [searchQuery]
  );

  useEffect(() => {
    if (!isOpen) return;
    setFolderInput(currentFolderUrl || '');
    setSearchQuery('');
    setErrorMsg(null);
    const currentId = currentFolderUrl ? extractDriveFolderIdFromInput(currentFolderUrl) : '';
    if (currentId) {
      void browseFromInput(currentId, 'Thư mục đang kết nối');
    } else if (defaultDriveRootId) {
      setBreadcrumbs([{ id: defaultDriveRootId, name: 'Kho Drive Studio (Mặc định)' }]);
      void loadSubfolders(defaultDriveRootId);
    } else {
      setBreadcrumbs([]);
      setFolders([]);
    }
  }, [isOpen, currentFolderUrl, defaultDriveRootId, loadSubfolders, browseFromInput]);

  if (!isOpen || !category) return null;

  const currentParentId =
    breadcrumbs.length > 0 ? breadcrumbs[breadcrumbs.length - 1].id : undefined;

  const handleOpenSubfolder = (fld: DriveFolderSummary) => {
    setBreadcrumbs((prev) => [...prev, { id: fld.id, name: fld.name }]);
    setFolderInput(fld.webViewLink || `https://drive.google.com/drive/folders/${fld.id}`);
    void loadSubfolders(fld.id, searchQuery);
  };

  const handleBreadcrumbClick = (index: number) => {
    const next = breadcrumbs.slice(0, index + 1);
    setBreadcrumbs(next);
    const target = next[next.length - 1];
    if (target) {
      setFolderInput(`https://drive.google.com/drive/folders/${target.id}`);
      void loadSubfolders(target.id, searchQuery);
    }
  };

  const handleConfirm = async (targetInput?: string) => {
    const finalInput = (targetInput ?? folderInput).trim();
    if (!finalInput) {
      setErrorMsg('Hãy chọn một thư mục hoặc dán link / ID thư mục Google Drive.');
      return;
    }
    setConnecting(true);
    setErrorMsg(null);
    try {
      await onSelectFolder(finalInput);
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể kết nối thư mục Google Drive.'
      );
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-label={`Chọn thư mục Google Drive cho ${category.title}`}
    >
      <div className="w-full max-w-2xl rounded-xl bg-[#13161C] border border-white/[0.1] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#E4B872]">
              Kết nối Google Drive · {category.title}
            </div>
            <h3 className="text-sm font-bold text-[#F5F5F7] truncate mt-0.5">
              Chọn thư mục nguồn cho danh mục này
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/[0.06] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 overflow-y-auto flex-1">
          {/* Direct Paste Link or ID */}
          <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3.5 space-y-2.5">
            <label className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
              <Link2 className="w-3.5 h-3.5 text-[#E4B872]" />
              <span>Dán đường dẫn hoặc Folder ID Google Drive (chia sẻ chế độ Người xem)</span>
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={folderInput}
                onChange={(e) => setFolderInput(e.target.value)}
                placeholder="https://drive.google.com/drive/folders/... hoặc Folder ID"
                className="flex-1 h-9 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white placeholder:text-[#6B7280]"
              />
              <button
                type="button"
                disabled={loadingFolders || !folderInput.trim()}
                onClick={() => void browseFromInput(folderInput)}
                className="h-9 px-3 rounded-lg bg-[#151821] border border-white/[0.12] hover:border-[#D4A359]/50 disabled:opacity-50 text-xs font-medium text-[#E5E7EB] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <FolderSearch className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>Duyệt thư mục con</span>
              </button>
              <button
                type="button"
                disabled={connecting || !folderInput.trim()}
                onClick={() => void handleConfirm()}
                className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : null}
                <span>{connecting ? 'Đang kết nối...' : 'Kết nối thư mục này'}</span>
              </button>
            </div>
            <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
              Khi đồng bộ, hệ thống tự động quét đệ quy toàn bộ tệp PDF, DOCX, TXT/MD, Google Docs trong cả thư mục gốc lẫn mọi thư mục con bên trong (hỗ trợ cả lối tắt thư mục). Không chỉnh sửa hay xóa file gốc trên Drive.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Folder Browser (works from pasted URL or Admin Default Root) */}
          <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>Duyệt thư mục con trong đường dẫn Drive</span>
              </div>
              <div className="flex items-center gap-1.5">
                <div className="relative">
                  <Search className="w-3 h-3 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && currentParentId) {
                        void loadSubfolders(currentParentId, searchQuery);
                      }
                    }}
                    placeholder="Lọc tên thư mục..."
                    className="h-8 w-40 sm:w-48 pl-7 pr-2 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (currentParentId) {
                      void loadSubfolders(currentParentId, searchQuery);
                    } else if (folderInput.trim()) {
                      void browseFromInput(folderInput);
                    }
                  }}
                  disabled={loadingFolders || (!currentParentId && !folderInput.trim())}
                  className="h-8 px-2.5 rounded-lg bg-[#151821] border border-white/[0.08] hover:border-white/20 disabled:opacity-45 text-xs text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingFolders ? 'animate-spin' : ''}`} />
                  <span>Tải lại</span>
                </button>
              </div>
            </div>

            {breadcrumbs.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 text-[11px] text-[#9CA3AF]">
                {breadcrumbs.map((b, idx) => (
                  <React.Fragment key={b.id}>
                    {idx > 0 && <ChevronRight className="w-3 h-3 text-[#6B7280]" />}
                    <button
                      type="button"
                      onClick={() => handleBreadcrumbClick(idx)}
                      className={`hover:text-white cursor-pointer ${
                        idx === breadcrumbs.length - 1 ? 'text-[#E4B872] font-semibold' : ''
                      }`}
                    >
                      {b.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>
            )}

            {loadingFolders ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
                <span>Đang duyệt thư mục Google Drive...</span>
              </div>
            ) : !currentParentId ? (
              <div className="py-6 text-center text-xs text-[#9CA3AF]">
                Hãy dán link thư mục Google Drive vào ô phía trên rồi bấm &ldquo;Duyệt thư mục con&rdquo; để mở cây thư mục, hoặc bấm &ldquo;Kết nối thư mục này&rdquo; để đồng bộ toàn bộ cây thư mục.
              </div>
            ) : folders.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#9CA3AF]">
                Thư mục này không có thư mục con nào. Bạn có thể bấm &ldquo;Kết nối thư mục này&rdquo; để đồng bộ trực tiếp tài liệu bên trong.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] max-h-56 overflow-y-auto rounded-lg border border-white/[0.06] bg-[#13161C]">
                {folders.map((fld) => (
                  <div
                    key={fld.id}
                    className="px-3 py-2 flex items-center justify-between gap-2 hover:bg-white/[0.03]"
                  >
                    <button
                      type="button"
                      onClick={() => handleOpenSubfolder(fld)}
                      className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer group"
                      title="Mở xem thư mục con bên trong"
                    >
                      <Folder className="w-4 h-4 text-[#E4B872] shrink-0" />
                      <span className="text-xs text-[#F5F5F7] group-hover:text-[#E4B872] truncate">
                        {fld.name}
                      </span>
                      <ChevronRight className="w-3.5 h-3.5 text-[#6B7280] group-hover:text-[#E4B872] shrink-0" />
                    </button>
                    <button
                      type="button"
                      disabled={connecting}
                      onClick={() => void handleConfirm(fld.id)}
                      className="h-7 px-2.5 rounded-md bg-white/[0.07] hover:bg-[#D4A359] hover:text-[#0B0C0E] text-[11px] font-medium text-[#E5E7EB] cursor-pointer whitespace-nowrap shrink-0 transition-colors"
                    >
                      Chọn thư mục này
                    </button>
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
