import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronRight,
  Cloud,
  Folder,
  FolderOpen,
  Link2,
  Loader2,
  RefreshCw,
  Video,
  X,
} from 'lucide-react';
import {
  getPublicDriveServerStatus,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
  type DriveFolderSummary,
} from '../../cloud-sync/googleDriveSync';
import type { AspectRatio, MediaAsset } from '../../types/studio';
import {
  fetchAndCacheDriveOutroFolder,
  inferAspectRatioFromDimensionsOrName,
} from '../driveLocationCache';
import type { OutroDriveCachedItem } from '../types';

interface OutroDriveLocationModalProps {
  isOpen: boolean;
  targetAspectRatio?: AspectRatio;
  currentFolderId?: string;
  currentFolderName?: string;
  onClose: () => void;
  onConfirmLocation: (result: {
    folderId: string;
    folderName: string;
    folderPath: string;
    assets: MediaAsset[];
    cachedItems: OutroDriveCachedItem[];
  }) => void;
}

export const OutroDriveLocationModal: React.FC<OutroDriveLocationModalProps> = ({
  isOpen,
  targetAspectRatio,
  currentFolderId,
  currentFolderName,
  onClose,
  onConfirmLocation,
}) => {
  const [serverReady, setServerReady] = useState<boolean | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<Array<{ id: string; name: string }>>([]);
  const [folders, setFolders] = useState<DriveFolderSummary[]>([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [folderLinkInput, setFolderLinkInput] = useState('');

  const [selectedFolder, setSelectedFolder] = useState<{
    id: string;
    name: string;
    path: string;
  } | null>(null);
  const [previewAssets, setPreviewAssets] = useState<MediaAsset[]>([]);
  const [previewCachedItems, setPreviewCachedItems] = useState<OutroDriveCachedItem[]>([]);

  const loadFolderChildren = async (parentId?: string) => {
    setLoadingFolders(true);
    setErrorMsg(null);
    try {
      const list = await listPublicDriveFolders({ parentId });
      setFolders(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không tải được danh sách thư mục Drive.');
    } finally {
      setLoadingFolders(false);
    }
  };

  const inspectFolderMedia = async (folderId: string, folderName: string, folderPath: string) => {
    setSelectedFolder({ id: folderId, name: folderName, path: folderPath });
    setLoadingFiles(true);
    setErrorMsg(null);
    try {
      const res = await fetchAndCacheDriveOutroFolder(folderId);
      setPreviewAssets(res.assets);
      setPreviewCachedItems(res.cachedItems);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Không đọc được video Outro trong thư mục.');
      setPreviewAssets([]);
      setPreviewCachedItems([]);
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setErrorMsg(null);
    setBreadcrumbs([]);
    setPreviewAssets([]);
    setPreviewCachedItems([]);
    setSelectedFolder(
      currentFolderId
        ? {
            id: currentFolderId,
            name: currentFolderName || 'Thư mục Outro Drive',
            path: currentFolderName || 'Thư mục Outro Drive',
          }
        : null
    );

    void (async () => {
      const st = await getPublicDriveServerStatus().catch(() => ({
        hasApiKey: false,
        defaultFolderId: null,
      }));
      if (!active) return;
      setServerReady(st.hasApiKey);
      if (st.hasApiKey) {
        await loadFolderChildren(undefined);
        if (currentFolderId) {
          await inspectFolderMedia(
            currentFolderId,
            currentFolderName || 'Outro Drive',
            currentFolderName || 'Outro Drive'
          );
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [isOpen, currentFolderId, currentFolderName]);

  if (!isOpen) return null;

  const handleResolveCustomFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = folderLinkInput.trim();
    if (!raw) return;
    setLoadingFolders(true);
    setErrorMsg(null);
    try {
      const resolved = await resolvePublicDriveFolder(raw);
      await inspectFolderMedia(resolved.id, resolved.name, resolved.name);
      await loadFolderChildren(resolved.id);
      setBreadcrumbs([{ id: resolved.id, name: resolved.name }]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Không tìm thấy thư mục Google Drive từ đường dẫn/ID đã nhập.'
      );
    } finally {
      setLoadingFolders(false);
    }
  };

  const handleEnterFolder = async (folder: DriveFolderSummary) => {
    const nextTrail = [...breadcrumbs, { id: folder.id, name: folder.name }];
    setBreadcrumbs(nextTrail);
    const pathStr = nextTrail.map((b) => b.name).join(' / ');
    await Promise.all([
      loadFolderChildren(folder.id),
      inspectFolderMedia(folder.id, folder.name, pathStr),
    ]);
  };

  const handleJumpBreadcrumb = async (idx: number) => {
    if (idx < 0) {
      setBreadcrumbs([]);
      await loadFolderChildren(undefined);
      return;
    }
    const nextTrail = breadcrumbs.slice(0, idx + 1);
    setBreadcrumbs(nextTrail);
    const target = nextTrail[nextTrail.length - 1];
    const pathStr = nextTrail.map((b) => b.name).join(' / ');
    await Promise.all([
      loadFolderChildren(target.id),
      inspectFolderMedia(target.id, target.name, pathStr),
    ]);
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl rounded-2xl bg-[#14161B] border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-[#F5F5F7]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <Cloud className="w-4.5 h-4.5 text-[#D4A359] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-bold truncate">
                Chọn Location thư mục Outro trên Google Drive
              </h3>
              <p className="text-[11px] text-[#9CA3AF] truncate">
                {targetAspectRatio
                  ? `Chỉ định thư mục Drive chứa các video Outro chuẩn khung hình ${targetAspectRatio}`
                  : 'Chọn thư mục Drive chứa video/ảnh Outro để dùng xoay vòng hoặc chỉ định'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-white/10 flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3 overflow-y-auto flex-1 min-h-0">
          {serverReady === false && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                Máy chủ Google Drive công khai chưa cấu hình API key hoặc Service Account. Hãy vào{' '}
                <strong>Admin → G Drive</strong> để kiểm tra kết nối, hoặc dán link thư mục công khai bên dưới.
              </div>
            </div>
          )}

          {/* Direct Paste Folder Link / ID */}
          <form onSubmit={handleResolveCustomFolder} className="flex gap-2">
            <div className="relative flex-1">
              <Link2 className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={folderLinkInput}
                onChange={(e) => setFolderLinkInput(e.target.value)}
                placeholder="Dán link thư mục Google Drive (https://drive.google.com/drive/folders/...) hoặc Folder ID"
                className="w-full min-h-[36px] pl-8 pr-3 rounded-lg bg-[#0B0C0E] border border-white/15 text-xs focus:outline-none focus:border-[#D4A359]"
              />
            </div>
            <button
              type="submit"
              disabled={!folderLinkInput.trim() || loadingFolders}
              className="min-h-[36px] px-3.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/15 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Mở thư mục
            </button>
          </form>

          {errorMsg && (
            <div className="p-2.5 rounded-lg bg-red-500/12 border border-red-500/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Breadcrumbs */}
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs">
            <div className="flex items-center gap-1 flex-wrap min-w-0">
              <button
                type="button"
                onClick={() => void handleJumpBreadcrumb(-1)}
                className="text-[#D4A359] hover:underline font-medium cursor-pointer"
              >
                Google Drive Gốc
              </button>
              {breadcrumbs.map((b, i) => (
                <React.Fragment key={b.id}>
                  <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF] shrink-0" />
                  <button
                    type="button"
                    onClick={() => void handleJumpBreadcrumb(i)}
                    className="hover:underline truncate max-w-[160px] cursor-pointer"
                  >
                    {b.name}
                  </button>
                </React.Fragment>
              ))}
            </div>
            <button
              type="button"
              onClick={() =>
                void loadFolderChildren(breadcrumbs[breadcrumbs.length - 1]?.id)
              }
              className="text-[11px] text-[#9CA3AF] hover:text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Làm mới</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Left: Folder Tree List */}
            <div className="rounded-xl bg-[#0B0C0E] border border-white/10 p-2.5 space-y-1.5 max-h-[290px] overflow-y-auto">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF] px-1">
                Thư mục con ({folders.length})
              </div>
              {loadingFolders ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D4A359]" />
                  <span>Đang tải thư mục...</span>
                </div>
              ) : folders.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#9CA3AF]">
                  Không có thư mục con nào tại cấp này.
                </div>
              ) : (
                folders.map((folder) => {
                  const isSel = selectedFolder?.id === folder.id;
                  return (
                    <div
                      key={folder.id}
                      className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg border text-xs transition-colors ${
                        isSel
                          ? 'bg-[#D4A359]/18 border-[#D4A359]'
                          : 'bg-[#14161B] border-white/8 hover:border-white/25'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          const trailPath = [...breadcrumbs, { id: folder.id, name: folder.name }]
                            .map((b) => b.name)
                            .join(' / ');
                          void inspectFolderMedia(folder.id, folder.name, trailPath);
                        }}
                        className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <Folder className="w-4 h-4 text-[#D4A359] shrink-0" />
                        <span className="truncate font-medium">{folder.name}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleEnterFolder(folder)}
                        className="px-2 py-1 rounded bg-[#1B1E25] hover:bg-[#252A34] text-[10.5px] text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer shrink-0"
                        title="Mở thư mục con bên trong"
                      >
                        <FolderOpen className="w-3 h-3" />
                        <span>Mở</span>
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            {/* Right: Files Preview inside Selected Folder */}
            <div className="rounded-xl bg-[#0B0C0E] border border-white/10 p-2.5 space-y-1.5 max-h-[290px] overflow-y-auto">
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#9CA3AF] truncate">
                  {selectedFolder
                    ? `Video trong "${selectedFolder.name}" (${previewAssets.length})`
                    : 'Chọn 1 thư mục để xem Outro'}
                </span>
              </div>

              {loadingFiles ? (
                <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#D4A359]" />
                  <span>Đang quét danh sách Outro...</span>
                </div>
              ) : !selectedFolder ? (
                <div className="py-8 text-center text-xs text-[#9CA3AF]">
                  Bấm chọn một thư mục Drive ở bên trái hoặc dán link thư mục ở trên.
                </div>
              ) : previewAssets.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#9CA3AF]">
                  Thư mục này chưa có tệp Video/Ảnh Outro nào.
                </div>
              ) : (
                previewAssets.map((asset) => {
                  const ratioHint = inferAspectRatioFromDimensionsOrName(
                    asset.name,
                    asset.width,
                    asset.height
                  );
                  const ratioMatches = targetAspectRatio && ratioHint === targetAspectRatio;
                  return (
                    <div
                      key={asset.id}
                      className="px-2.5 py-2 rounded-lg bg-[#14161B] border border-white/8 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <Video className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                        <span className="truncate">{asset.name}</span>
                      </div>
                      {ratioHint && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-mono-tabular border shrink-0 ${
                            ratioMatches
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-white/5 border-white/12 text-[#9CA3AF]'
                          }`}
                        >
                          {ratioHint}
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs text-[#9CA3AF] truncate">
            {selectedFolder ? (
              <span>
                Location đã chọn:{' '}
                <strong className="text-[#F5F5F7]">{selectedFolder.path}</strong> ({previewAssets.length} tệp)
              </span>
            ) : (
              <span>Chưa chọn Location Drive</span>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={!selectedFolder || loadingFiles}
              onClick={() => {
                if (!selectedFolder) return;
                onConfirmLocation({
                  folderId: selectedFolder.id,
                  folderName: selectedFolder.name,
                  folderPath: selectedFolder.path,
                  assets: previewAssets,
                  cachedItems: previewCachedItems,
                });
                onClose();
              }}
              className="min-h-[34px] px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Áp dụng Location này</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
