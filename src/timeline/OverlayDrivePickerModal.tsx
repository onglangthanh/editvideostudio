import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Cloud,
  Download,
  Film,
  Folder,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { extractDriveFolderIdFromInput } from '../cloud-sync/googleDriveAuth';
import {
  DriveFolderSummary,
  downloadPublicDriveFileBlob,
  getPublicDriveServerStatus,
  listMediaFilesInPublicDriveFolder,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
} from '../cloud-sync/googleDriveSync';
import { loadGoogleDriveConfigFromDb } from '../project-manager/indexedDbStorage';
import { MediaAsset } from '../types/studio';
import { DriveRemoteFileEntry } from '../types/template';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { formatFileSize, formatTimecode } from '../utils/timecode';

interface OverlayDrivePickerModalProps {
  isOpen: boolean;
  playheadTime: number;
  onClose: () => void;
  onImportAssetsToOverlay: (assets: MediaAsset[]) => void;
  onNotify?: (msg: string) => void;
  subtitleText?: string;
  confirmLabel?: string;
  notifyTextPrefix?: string;
}

const OVERLAY_FILE_EXT_RE = /\.(mp4|mov|webm|m4v|mkv|avi|png|jpg|jpeg|webp|gif|svg)$/i;

function isOverlayDriveFile(file: DriveRemoteFileEntry): boolean {
  const mime = (file.mimeType || '').toLowerCase();
  const name = (file.name || '').toLowerCase();
  return mime.startsWith('video/') || mime.startsWith('image/') || OVERLAY_FILE_EXT_RE.test(name);
}

function getFileExtension(name: string): string {
  const parts = name.split('.');
  return parts.length > 1 ? (parts.pop() || '').toUpperCase() : 'FILE';
}

function isVideoEntry(entry: DriveRemoteFileEntry): boolean {
  const mime = (entry.mimeType || '').toLowerCase();
  const name = (entry.name || '').toLowerCase();
  return mime.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv|avi)$/i.test(name);
}

export const OverlayDrivePickerModal: React.FC<OverlayDrivePickerModalProps> = ({
  isOpen,
  playheadTime,
  onClose,
  onImportAssetsToOverlay,
  onNotify,
  subtitleText,
  confirmLabel,
  notifyTextPrefix,
}) => {
  const [breadcrumbs, setBreadcrumbs] = useState<Array<{ id: string; name: string }>>([]);
  const [folders, setFolders] = useState<DriveFolderSummary[]>([]);
  const [files, setFiles] = useState<DriveRemoteFileEntry[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [folderInput, setFolderInput] = useState('');
  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'video' | 'image'>('all');
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    current: number;
    total: number;
    fileName: string;
    pct: number;
  } | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hasServerKey, setHasServerKey] = useState<boolean>(true);

  const loadFolderContents = useCallback(async (folderId: string) => {
    setLoading(true);
    setErrorMsg(null);
    setSelectedIds(new Set());
    try {
      const [subFolders, rawFiles] = await Promise.all([
        listPublicDriveFolders({ parentId: folderId }),
        listMediaFilesInPublicDriveFolder(folderId, 'overlay'),
      ]);
      setFolders(subFolders);
      setFiles(rawFiles.filter(isOverlayDriveFile));
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không thể tải danh sách tệp từ Google Drive.'
      );
      setFolders([]);
      setFiles([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setSearch('');
    setKindFilter('all');
    setErrorMsg(null);
    setLoading(true);

    (async () => {
      try {
        const [status, savedCfg] = await Promise.all([
          getPublicDriveServerStatus(),
          loadGoogleDriveConfigFromDb().catch(() => null),
        ]);
        if (!active) return;
        setHasServerKey(status.hasApiKey);
        if (!status.hasApiKey) {
          setErrorMsg(
            'Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng.'
          );
          setLoading(false);
          return;
        }
        const savedRaw = savedCfg?.publicFolderInput || savedCfg?.rootFolderId || '';
        const rootId =
          (savedRaw ? extractDriveFolderIdFromInput(savedRaw) || savedRaw : '') ||
          status.defaultFolderId ||
          '';
        const rootName = savedCfg?.rootFolderName || 'Google Drive Kho chung';
        if (!rootId) {
          setBreadcrumbs([]);
          setFolders([]);
          setFiles([]);
          setLoading(false);
          return;
        }
        setBreadcrumbs([{ id: rootId, name: rootName }]);
        await loadFolderContents(rootId);
      } catch (err) {
        if (!active) return;
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'Không thể kết nối tới Google Drive.'
        );
        setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isOpen, loadFolderContents]);

  const handleOpenFolderInput = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = folderInput.trim();
    if (!trimmed) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const resolvedId = extractDriveFolderIdFromInput(trimmed) || trimmed;
      const summary = await resolvePublicDriveFolder(resolvedId);
      setBreadcrumbs([{ id: summary.id, name: summary.name || 'Thư mục Drive' }]);
      setFolderInput('');
      await loadFolderContents(summary.id);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không mở được link hoặc ID thư mục Google Drive.'
      );
      setLoading(false);
    }
  };

  const handleNavigateSubfolder = async (folder: DriveFolderSummary) => {
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
    await loadFolderContents(folder.id);
  };

  const handleNavigateBreadcrumb = async (index: number) => {
    const target = breadcrumbs[index];
    if (!target) return;
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
    await loadFolderContents(target.id);
  };

  const visibleFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (kindFilter === 'video' && !isVideoEntry(f)) return false;
      if (kindFilter === 'image' && isVideoEntry(f)) return false;
      if (q && !f.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, search, kindFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const importEntries = async (entries: DriveRemoteFileEntry[]) => {
    if (entries.length === 0 || importing) return;
    setImporting(true);
    setErrorMsg(null);
    const loaded: MediaAsset[] = [];

    try {
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        setDownloadProgress({
          current: i + 1,
          total: entries.length,
          fileName: entry.name,
          pct: 0,
        });
        const blob = await downloadPublicDriveFileBlob(
          entry.id,
          (received, total) => {
            const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 50;
            setDownloadProgress({
              current: i + 1,
              total: entries.length,
              fileName: entry.name,
              pct,
            });
          },
          entry.size
        );
        const fallbackType = isVideoEntry(entry) ? 'video/mp4' : 'image/png';
        const file = new File([blob], entry.name, {
          type: entry.mimeType || blob.type || fallbackType,
        });
        const asset = await createMediaAssetFromFile(file, true);
        if (asset.type === 'video' || asset.type === 'image') {
          loaded.push(asset);
        }
      }

      if (loaded.length > 0) {
        onImportAssetsToOverlay(loaded);
        onNotify?.(
          notifyTextPrefix
            ? `${notifyTextPrefix} ${loaded.length} tệp từ Google Drive.`
            : `Đã lấy ${loaded.length} tệp từ Google Drive vào track Overlay.`
        );
        onClose();
      } else {
        setErrorMsg('Các tệp đã chọn không phải định dạng Video/Ảnh hợp lệ.');
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Tải tệp từ Google Drive thất bại.'
      );
    } finally {
      setImporting(false);
      setDownloadProgress(null);
    }
  };

  if (!isOpen) return null;

  const currentFolder = breadcrumbs[breadcrumbs.length - 1] ?? null;

  return (
    <div
      className="fixed inset-0 z-[160] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        if (!importing) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-3xl bg-[#14161B] border border-white/15 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[90vh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center shrink-0 mt-0.5">
              <Cloud className="w-4 h-4 text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#F5F5F7] truncate">
                G-Drive · Lấy Overlay từ Google Drive
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5 truncate">
                {subtitleText ||
                  `Hỗ trợ MP4, MOV, WebM, PNG, JPG, SVG · Chèn tại Playhead ${formatTimecode(
                    playheadTime,
                    false
                  )}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={importing}
            onClick={onClose}
            aria-label="Đóng"
            className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-white/10 disabled:opacity-40 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Folder Input & Filters */}
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#111317] space-y-2 shrink-0">
          <form onSubmit={handleOpenFolderInput} className="flex items-center gap-2">
            <input
              type="text"
              value={folderInput}
              onChange={(e) => setFolderInput(e.target.value)}
              placeholder="Dán link thư mục hoặc Folder ID Google Drive công khai..."
              className="flex-1 min-w-0 h-9 px-3 rounded-lg bg-[#181B22] border border-white/10 focus:border-[#D4A359] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
            />
            <button
              type="submit"
              disabled={loading || importing || !folderInput.trim()}
              className="h-9 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] disabled:opacity-40 border border-white/10 text-xs font-medium text-white cursor-pointer whitespace-nowrap"
            >
              Mở thư mục
            </button>
            {currentFolder && (
              <button
                type="button"
                disabled={loading || importing}
                onClick={() => void loadFolderContents(currentFolder.id)}
                title="Tải lại thư mục hiện tại"
                className="w-9 h-9 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            )}
          </form>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar text-xs min-w-0">
              {breadcrumbs.length === 0 ? (
                <span className="text-[#9CA3AF]">Chưa chọn thư mục Drive</span>
              ) : (
                breadcrumbs.map((b, idx) => (
                  <React.Fragment key={`${b.id}_${idx}`}>
                    {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-[#6B7280] shrink-0" />}
                    <button
                      type="button"
                      onClick={() => void handleNavigateBreadcrumb(idx)}
                      className={`px-2 py-1 rounded hover:bg-white/[0.08] truncate max-w-[160px] cursor-pointer ${
                        idx === breadcrumbs.length - 1
                          ? 'text-[#E8C587] font-semibold'
                          : 'text-[#9CA3AF]'
                      }`}
                    >
                      {b.name}
                    </button>
                  </React.Fragment>
                ))
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative">
                <Search className="w-3 h-3 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Lọc tên tệp..."
                  className="w-36 sm:w-44 h-8 bg-[#181B22] border border-white/10 focus:border-[#D4A359] rounded-lg pl-7 pr-2.5 text-[11px] text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
                />
              </div>
              {(['all', 'video', 'image'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setKindFilter(k)}
                  className={`h-8 px-2 rounded-lg text-[11px] font-medium border cursor-pointer whitespace-nowrap ${
                    kindFilter === k
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#181B22] border-white/10 text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {k === 'all' ? 'Tất cả' : k === 'video' ? 'MP4/MOV' : 'PNG/JPG'}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-400/35 text-xs text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <p>{errorMsg}</p>
                {!hasServerKey && (
                  <p className="text-[11px] text-rose-200/80 mt-1">
                    Bạn vẫn có thể dùng nút Open để lấy file từ máy hoặc Insert để dùng kho mẫu có sẵn.
                  </p>
                )}
              </div>
            </div>
          )}

          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-[#9CA3AF]">
              <Loader2 className="w-6 h-6 text-[#D4A359] animate-spin" />
              <span>Đang đọc danh sách thư mục và tệp trên Google Drive...</span>
            </div>
          ) : (
            <>
              {folders.length > 0 && (
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Thư mục con ({folders.length})
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                    {folders.map((folder) => (
                      <button
                        key={folder.id}
                        type="button"
                        onClick={() => void handleNavigateSubfolder(folder)}
                        className="p-2.5 rounded-xl bg-[#181B22] hover:bg-[#1E222B] border border-white/10 hover:border-[#D4A359]/50 flex items-center gap-2 text-left cursor-pointer transition-colors"
                      >
                        <Folder className="w-4 h-4 text-[#D4A359] shrink-0" />
                        <span className="text-xs font-medium text-[#F5F5F7] truncate">
                          {folder.name}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Tệp Video & Ảnh Overlay ({visibleFiles.length})
                </div>
                {visibleFiles.length === 0 ? (
                  <div className="py-10 text-center text-xs text-[#9CA3AF] rounded-xl border border-dashed border-white/10 bg-[#101217]">
                    {currentFolder
                      ? 'Thư mục này chưa có tệp MP4, MOV, PNG hoặc JPG phù hợp.'
                      : 'Hãy dán link hoặc Folder ID Google Drive công khai ở trên để duyệt tệp.'}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {visibleFiles.map((entry) => {
                      const checked = selectedIds.has(entry.id);
                      const isVid = isVideoEntry(entry);
                      const ext = getFileExtension(entry.name);
                      return (
                        <div
                          key={entry.id}
                          onClick={() => toggleSelect(entry.id)}
                          className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                            checked
                              ? 'bg-[#D4A359]/12 border-[#D4A359]/60'
                              : 'bg-[#181B22] hover:bg-[#1E222B] border-white/10'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0 flex-1">
                            <span
                              className={`w-5 h-5 rounded border flex items-center justify-center shrink-0 ${
                                checked
                                  ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                                  : 'bg-[#0D0E12] border-white/20 text-transparent'
                              }`}
                            >
                              <Check className="w-3 h-3" />
                            </span>
                            <div className="w-8 h-8 rounded-lg bg-[#0D0E12] border border-white/10 flex items-center justify-center shrink-0">
                              {isVid ? (
                                <Film className="w-4 h-4 text-amber-300" />
                              ) : (
                                <ImageIcon className="w-4 h-4 text-sky-300" />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-medium text-[#F5F5F7] truncate">
                                {entry.name}
                              </div>
                              <div className="text-[11px] text-[#9CA3AF] font-mono-tabular flex items-center gap-1.5">
                                <span>{ext}</span>
                                <span>·</span>
                                <span>{formatFileSize(entry.size)}</span>
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            disabled={importing}
                            onClick={(e) => {
                              e.stopPropagation();
                              void importEntries([entry]);
                            }}
                            className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-400 border border-emerald-400/35 text-xs font-semibold text-emerald-200 hover:text-[#0B0C0E] flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>Lấy ngay</span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex items-center justify-between gap-3 shrink-0">
          {downloadProgress ? (
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[#E8C587]">
                <span className="truncate">
                  Đang tải ({downloadProgress.current}/{downloadProgress.total}):{' '}
                  {downloadProgress.fileName}
                </span>
                <span className="font-mono-tabular shrink-0">{downloadProgress.pct}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                <div
                  className="h-full bg-[#D4A359] transition-all"
                  style={{ width: `${downloadProgress.pct}%` }}
                />
              </div>
            </div>
          ) : (
            <span className="text-xs text-[#9CA3AF]">
              Đã chọn <strong className="text-[#F5F5F7]">{selectedIds.size}</strong> tệp
            </span>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={importing}
              onClick={onClose}
              className="h-9 px-3 rounded-lg bg-[#1E222B] hover:bg-[#282D38] text-xs text-[#E5E7EB] cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={importing || selectedIds.size === 0}
              onClick={() => {
                const chosen = files.filter((f) => selectedIds.has(f.id));
                void importEntries(chosen);
              }}
              className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {importing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>
                {confirmLabel || 'Chèn vào Overlay'} ({selectedIds.size})
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
