import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Cloud,
  CloudDownload,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Film,
  Folder,
  FolderCheck,
  HelpCircle,
  Image as ImageIcon,
  KeyRound,
  Loader2,
  Music,
  Palette,
  RefreshCw,
  Search,
  Shapes,
  ShieldCheck,
  Sliders,
  Trash2,
  Type,
  Volume2,
} from 'lucide-react';
import {
  DriveSyncProgressEvent,
  PublicDriveApiError,
  PublicDriveSyncResult,
  downloadPublicDriveFileBlob,
  getPublicDriveServerStatus,
  isBatchPresetDriveFile,
  isCubeLutDriveFile,
  isImportableDriveAssetFile,
  listPublicDriveTree,
  resolvePublicDriveFolder,
  syncDedicatedOverlayFoldersFromDrive,
  syncPublicDriveToLocal,
} from '../cloud-sync/googleDriveSync';
import {
  clearAdminDriveApiKeyOnServer,
  extractDriveFolderIdFromInput,
  saveAdminDriveApiKeyOnServer,
  saveAdminDriveOverlayFoldersOnServer,
} from '../cloud-sync/googleDriveAuth';
import {
  listBatchPresetsFromDb,
  subscribeBatchPresetsChange,
} from '../project-manager/indexedDbStorage';
import {
  BatchPresetTemplate,
  BrandAssetFolder,
  BrandAssetFolderIconKey,
  BrandAssetItem,
  CubeLutAsset,
  DriveRemoteFileEntry,
  DriveRemoteFolderEntry,
  GoogleDriveSyncConfig,
  resolveBrandAssetFolderId,
} from '../types/template';
import { formatFileSize } from '../utils/timecode';

interface CloudStoragePanelProps {
  config: GoogleDriveSyncConfig;
  brandAssets: BrandAssetItem[];
  brandAssetFolders: BrandAssetFolder[];
  luts: CubeLutAsset[];
  onCloseStudio?: () => void;
  onSaveConfig: (next: GoogleDriveSyncConfig) => Promise<void>;
  onSyncedFromDrive: (result: PublicDriveSyncResult) => Promise<void> | void;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

function renderBrandFolderIcon(iconKey: BrandAssetFolderIconKey, className = 'w-4 h-4') {
  switch (iconKey) {
    case 'logo':
      return <Award className={className} />;
    case 'intro':
      return <Film className={className} />;
    case 'outro':
      return <Film className={className} />;
    case 'music':
      return <Music className={className} />;
    case 'sound':
      return <Volume2 className={className} />;
    case 'font':
      return <Type className={className} />;
    case 'picture':
      return <ImageIcon className={className} />;
    case 'graphic':
      return <Shapes className={className} />;
    default:
      return <Folder className={className} />;
  }
}

export const CloudStoragePanel: React.FC<CloudStoragePanelProps> = ({
  config,
  brandAssets,
  brandAssetFolders,
  luts,
  onCloseStudio,
  onSaveConfig,
  onSyncedFromDrive,
  onNotify,
}) => {
  const [serverStatus, setServerStatus] = useState<{
    checked: boolean;
    hasApiKey: boolean;
    keySource?: 'admin' | 'env' | 'none';
    maskedKeyHint?: string | null;
    defaultFolderId: string | null;
  }>({
    checked: false,
    hasApiKey: false,
    keySource: 'none',
    maskedKeyHint: null,
    defaultFolderId: null,
  });

  const [apiKeyDraft, setApiKeyDraft] = useState('');
  const [showApiKeyDraft, setShowApiKeyDraft] = useState(false);
  const [savingApiKey, setSavingApiKey] = useState(false);

  const [folderInputDraft, setFolderInputDraft] = useState(
    config.publicFolderInput || config.rootFolderId || ''
  );
  const [videoOverlayFolderDraft, setVideoOverlayFolderDraft] = useState(
    config.videoOverlayFolderInput || config.videoOverlayFolderId || ''
  );
  const [imageOverlayFolderDraft, setImageOverlayFolderDraft] = useState(
    config.imageOverlayFolderInput || config.imageOverlayFolderId || ''
  );
  const [remoteRootInfo, setRemoteRootInfo] = useState<{
    id: string;
    name: string;
    webViewLink?: string;
  } | null>(
    config.rootFolderId
      ? {
          id: config.rootFolderId,
          name: config.rootFolderName || 'Google Drive',
          webViewLink: `https://drive.google.com/drive/folders/${config.rootFolderId}`,
        }
      : null
  );
  const [remoteFolders, setRemoteFolders] = useState<
    Array<DriveRemoteFolderEntry & { fileCount: number }>
  >([]);
  const [remoteFiles, setRemoteFiles] = useState<DriveRemoteFileEntry[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [progress, setProgress] = useState<DriveSyncProgressEvent | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [apiActivationUrl, setApiActivationUrl] = useState<string | null>(null);
  const [remoteSearch, setRemoteSearch] = useState('');
  const [remoteFolderFilterId, setRemoteFolderFilterId] = useState<'all' | 'root' | string>('all');
  const [lastRemoteFetchAt, setLastRemoteFetchAt] = useState<number | null>(null);
  const [mobileSection, setMobileSection] = useState<'sync' | 'files'>('files');
  const [showResourceGuide, setShowResourceGuide] = useState(false);
  const [showSetupGuide, setShowSetupGuide] = useState(false);
  const [batchPresets, setBatchPresets] = useState<BatchPresetTemplate[]>([]);

  const progressBannerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let active = true;
    const refreshPresets = () => {
      void listBatchPresetsFromDb()
        .then((items) => {
          if (active) setBatchPresets(items);
        })
        .catch(() => {});
    };
    refreshPresets();
    const unsub = subscribeBatchPresetsChange(refreshPresets);
    return () => {
      active = false;
      unsub();
    };
  }, []);

  useEffect(() => {
    const preferred = config.publicFolderInput || config.rootFolderId || '';
    if (preferred) {
      setFolderInputDraft((prev) => prev || preferred);
    }
    const vidPref = config.videoOverlayFolderInput || config.videoOverlayFolderId || '';
    if (vidPref) {
      setVideoOverlayFolderDraft((prev) => prev || vidPref);
    }
    const imgPref = config.imageOverlayFolderInput || config.imageOverlayFolderId || '';
    if (imgPref) {
      setImageOverlayFolderDraft((prev) => prev || imgPref);
    }
  }, [
    config.publicFolderInput,
    config.rootFolderId,
    config.videoOverlayFolderInput,
    config.videoOverlayFolderId,
    config.imageOverlayFolderInput,
    config.imageOverlayFolderId,
  ]);

  useEffect(() => {
    let active = true;
    getPublicDriveServerStatus()
      .then((status) => {
        if (!active) return;
        setServerStatus({
          checked: true,
          hasApiKey: status.hasApiKey,
          keySource: status.keySource || (status.hasApiKey ? 'env' : 'none'),
          maskedKeyHint: status.maskedKeyHint ?? null,
          defaultFolderId: status.defaultFolderId,
        });
        if (!folderInputDraft && status.defaultFolderId) {
          setFolderInputDraft(status.defaultFolderId);
        }
        if (!videoOverlayFolderDraft && status.videoOverlayFolderId) {
          setVideoOverlayFolderDraft(status.videoOverlayFolderId);
        }
        if (!imageOverlayFolderDraft && status.imageOverlayFolderId) {
          setImageOverlayFolderDraft(status.imageOverlayFolderId);
        }
      })
      .catch(() => {
        if (active) {
          setServerStatus({
            checked: true,
            hasApiKey: false,
            keySource: 'none',
            maskedKeyHint: null,
            defaultFolderId: null,
          });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const activeFolderId = useMemo(() => {
    const extracted = extractDriveFolderIdFromInput(folderInputDraft);
    return extracted || config.rootFolderId || serverStatus.defaultFolderId || '';
  }, [folderInputDraft, config.rootFolderId, serverStatus.defaultFolderId]);

  const handleSaveAdminApiKey = async () => {
    const trimmed = apiKeyDraft.trim();
    if (!trimmed) {
      setErrorBanner('Hãy dán Google Drive API Key vào ô trước khi lưu.');
      return;
    }
    setSavingApiKey(true);
    setErrorBanner(null);
    setApiActivationUrl(null);
    try {
      const nextStatus = await saveAdminDriveApiKeyOnServer(
        trimmed,
        activeFolderId || undefined
      );
      setApiKeyDraft('');
      setShowApiKeyDraft(false);
      setServerStatus({
        checked: true,
        hasApiKey: nextStatus.hasApiKey,
        keySource: nextStatus.keySource || 'admin',
        maskedKeyHint: nextStatus.maskedKeyHint ?? null,
        defaultFolderId: nextStatus.defaultFolderId,
      });
      onNotify(
        'ok',
        `Đã xác thực và lưu Google Drive API Key (${nextStatus.maskedKeyHint || 'máy chủ'}).`
      );
      if (activeFolderId) {
        void refreshRemoteTree(activeFolderId, nextStatus.hasApiKey);
      }
    } catch (err) {
      const maybeAct =
        typeof err === 'object' && err !== null && 'activationUrl' in err
          ? (err as { activationUrl?: string }).activationUrl
          : undefined;
      if (maybeAct) setApiActivationUrl(maybeAct);
      const msg =
        err instanceof Error ? err.message : 'Không thể xác thực Google Drive API Key.';
      setErrorBanner(msg);
      onNotify('err', msg);
    } finally {
      setSavingApiKey(false);
    }
  };

  const handleClearAdminApiKey = async () => {
    setSavingApiKey(true);
    setErrorBanner(null);
    try {
      const nextStatus = await clearAdminDriveApiKeyOnServer();
      setServerStatus({
        checked: true,
        hasApiKey: nextStatus.hasApiKey,
        keySource: nextStatus.keySource || 'none',
        maskedKeyHint: nextStatus.maskedKeyHint ?? null,
        defaultFolderId: nextStatus.defaultFolderId,
      });
      onNotify('ok', 'Đã gỡ Google Drive API Key đã dán trên Admin Center.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể gỡ API Key.';
      setErrorBanner(msg);
      onNotify('err', msg);
    } finally {
      setSavingApiKey(false);
    }
  };

  const refreshRemoteTree = async (targetFolderId = activeFolderId, forceHasApiKey?: boolean) => {
    const keyReady = forceHasApiKey ?? serverStatus.hasApiKey;
    if (!keyReady || !targetFolderId) return;
    setLoadingFiles(true);
    setErrorBanner(null);
    setApiActivationUrl(null);
    try {
      const tree = await listPublicDriveTree(targetFolderId);
      setRemoteRootInfo({
        id: tree.rootFolder.id,
        name: tree.rootFolder.name,
        webViewLink:
          tree.rootFolder.webViewLink ||
          `https://drive.google.com/drive/folders/${tree.rootFolder.id}`,
      });
      setRemoteFolders(tree.folders);
      setRemoteFiles(tree.files);
      setLastRemoteFetchAt(tree.fetchedAt || Date.now());
      setRemoteFolderFilterId((curr) =>
        curr === 'all' || curr === 'root' || tree.folders.some((f) => f.id === curr)
          ? curr
          : 'all'
      );
    } catch (err) {
      if (err instanceof PublicDriveApiError && err.activationUrl) {
        setApiActivationUrl(err.activationUrl);
      }
      setErrorBanner(
        err instanceof Error ? err.message : 'Không thể tải danh sách tệp từ Google Drive.'
      );
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (serverStatus.checked && serverStatus.hasApiKey && activeFolderId) {
      void refreshRemoteTree(activeFolderId);
    }
  }, [serverStatus.checked, serverStatus.hasApiKey, config.rootFolderId, serverStatus.defaultFolderId]);

  const handleRunSync = async (forceFull = false, overrideInput?: string) => {
    const targetInput = (overrideInput ?? folderInputDraft).trim() || activeFolderId;
    if (!targetInput) {
      setErrorBanner(
        'Vui lòng dán link hoặc ID thư mục Google Drive công khai trước khi đồng bộ.'
      );
      return;
    }

    setBusyAction(true);
    setErrorBanner(null);
    setApiActivationUrl(null);
    setProgress({
      phase: 'connecting',
      direction: 'download',
      current: 0,
      total: 1,
      percent: 5,
      message: 'Đang kết nối tới thư mục Google Drive công khai...',
    });

    try {
      const folderMeta = await resolvePublicDriveFolder(targetInput);
      await onSaveConfig({
        ...config,
        enabled: true,
        publicFolderInput: targetInput,
        rootFolderId: folderMeta.id,
        rootFolderName: folderMeta.name,
      });

      const res = await syncPublicDriveToLocal({
        rootFolderInput: folderMeta.id,
        forceFull,
        silentIfUnconfigured: false,
        onProgress: (ev) => setProgress(ev),
      });

      setRemoteRootInfo({
        id: folderMeta.id,
        name: folderMeta.name,
        webViewLink:
          folderMeta.webViewLink ||
          `https://drive.google.com/drive/folders/${folderMeta.id}`,
      });
      setRemoteFolders(res.remoteFolders);
      setRemoteFiles(res.remoteFiles);
      setLastRemoteFetchAt(res.syncedAt);

      await onSyncedFromDrive(res);
      onNotify('ok', res.message);
      window.setTimeout(() => setProgress(null), 2600);
    } catch (err) {
      setProgress(null);
      if (err instanceof PublicDriveApiError && err.activationUrl) {
        setApiActivationUrl(err.activationUrl);
      }
      const msg =
        err instanceof Error ? err.message : 'Đồng bộ từ Google Drive thất bại.';
      setErrorBanner(msg);
      onNotify('err', msg);
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleAutoSync = async () => {
    const nextEnabled = !config.enabled;
    const updated: GoogleDriveSyncConfig = {
      ...config,
      enabled: nextEnabled,
      autoSyncOnChange: nextEnabled,
    };
    await onSaveConfig(updated);
    onNotify(
      'ok',
      nextEnabled
        ? 'Đã bật tự động đồng bộ tài nguyên từ Google Drive mỗi khi mở ứng dụng.'
        : 'Đã tạm tắt tự động đồng bộ khi mở ứng dụng.'
    );
  };

  const handleSyncDedicatedOverlay = async (
    kind: 'video' | 'image' | 'all',
    forceFull = false
  ) => {
    const videoInput = videoOverlayFolderDraft.trim();
    const imageInput = imageOverlayFolderDraft.trim();
    if (kind === 'video' && !videoInput) {
      setErrorBanner('Vui lòng dán link hoặc Folder ID chứa Video Overlay trên Google Drive.');
      return;
    }
    if (kind === 'image' && !imageInput) {
      setErrorBanner('Vui lòng dán link hoặc Folder ID chứa Image Overlay trên Google Drive.');
      return;
    }
    if (kind === 'all' && !videoInput && !imageInput) {
      setErrorBanner('Vui lòng cấu hình ít nhất 1 thư mục Video Overlay hoặc Image Overlay.');
      return;
    }

    setBusyAction(true);
    setErrorBanner(null);
    setApiActivationUrl(null);
    setProgress({
      phase: 'connecting',
      direction: 'download',
      current: 0,
      total: 1,
      percent: 6,
      message: 'Đang kết nối thư mục Overlay trên Google Drive...',
    });

    try {
      let videoMeta: { id: string; name: string } | null = null;
      let imageMeta: { id: string; name: string } | null = null;

      if ((kind === 'video' || kind === 'all') && videoInput) {
        const meta = await resolvePublicDriveFolder(videoInput);
        videoMeta = { id: meta.id, name: meta.name };
      }
      if ((kind === 'image' || kind === 'all') && imageInput) {
        const meta = await resolvePublicDriveFolder(imageInput);
        imageMeta = { id: meta.id, name: meta.name };
      }

      const nextCfg: GoogleDriveSyncConfig = {
        ...config,
        autoSyncOverlayFolders: config.autoSyncOverlayFolders ?? true,
        ...(videoMeta
          ? {
              videoOverlayFolderInput: videoInput,
              videoOverlayFolderId: videoMeta.id,
              videoOverlayFolderName: videoMeta.name,
            }
          : {}),
        ...(imageMeta
          ? {
              imageOverlayFolderInput: imageInput,
              imageOverlayFolderId: imageMeta.id,
              imageOverlayFolderName: imageMeta.name,
            }
          : {}),
      };
      await onSaveConfig(nextCfg);

      // Persist onto server config so all sessions auto-update from these designated folders
      await saveAdminDriveOverlayFoldersOnServer({
        ...(videoMeta
          ? {
              videoOverlayFolderId: videoMeta.id,
              videoOverlayFolderName: videoMeta.name,
            }
          : {}),
        ...(imageMeta
          ? {
              imageOverlayFolderId: imageMeta.id,
              imageOverlayFolderName: imageMeta.name,
            }
          : {}),
        autoSyncOverlayFolders: nextCfg.autoSyncOverlayFolders !== false,
      }).catch(() => {});

      const res = await syncDedicatedOverlayFoldersFromDrive({
        kind,
        videoFolderInput: videoMeta?.id ?? videoInput,
        imageFolderInput: imageMeta?.id ?? imageInput,
        forceFull,
        silentIfUnconfigured: false,
        onProgress: (ev) => setProgress(ev),
      });

      await onSyncedFromDrive(res);
      onNotify('ok', res.message);
      window.setTimeout(() => setProgress(null), 2600);
    } catch (err) {
      setProgress(null);
      if (err instanceof PublicDriveApiError && err.activationUrl) {
        setApiActivationUrl(err.activationUrl);
      }
      const msg =
        err instanceof Error ? err.message : 'Đồng bộ thư mục Overlay từ Google Drive thất bại.';
      setErrorBanner(msg);
      onNotify('err', msg);
    } finally {
      setBusyAction(false);
    }
  };

  const handleClearDedicatedOverlay = async (kind: 'video' | 'image') => {
    if (kind === 'video') {
      setVideoOverlayFolderDraft('');
      await onSaveConfig({
        ...config,
        videoOverlayFolderInput: '',
        videoOverlayFolderId: '',
        videoOverlayFolderName: '',
        videoOverlayLastSummary: '',
      });
      await saveAdminDriveOverlayFoldersOnServer({
        videoOverlayFolderId: '',
        videoOverlayFolderName: '',
      }).catch(() => {});
      onNotify('ok', 'Đã gỡ liên kết thư mục Video Overlay Google Drive.');
    } else {
      setImageOverlayFolderDraft('');
      await onSaveConfig({
        ...config,
        imageOverlayFolderInput: '',
        imageOverlayFolderId: '',
        imageOverlayFolderName: '',
        imageOverlayLastSummary: '',
      });
      await saveAdminDriveOverlayFoldersOnServer({
        imageOverlayFolderId: '',
        imageOverlayFolderName: '',
      }).catch(() => {});
      onNotify('ok', 'Đã gỡ liên kết thư mục Image Overlay Google Drive.');
    }
  };

  const handleToggleAutoSyncOverlayFolders = async () => {
    const nextVal = config.autoSyncOverlayFolders === false;
    await onSaveConfig({
      ...config,
      autoSyncOverlayFolders: nextVal,
    });
    await saveAdminDriveOverlayFoldersOnServer({
      autoSyncOverlayFolders: nextVal,
    }).catch(() => {});
    onNotify(
      'ok',
      nextVal
        ? 'Đã bật tự động cập nhật Video Overlay & Image Overlay từ Google Drive.'
        : 'Đã tạm tắt tự động cập nhật Video & Image Overlay khi mở ứng dụng.'
    );
  };

  const handleDownloadRemoteFile = async (file: DriveRemoteFileEntry) => {
    setBusyAction(true);
    setErrorBanner(null);
    setProgress({
      phase: 'downloading',
      direction: 'download',
      current: 1,
      total: 1,
      percent: 10,
      currentItemId: file.id,
      currentItemName: file.name,
      fileSize: file.size,
      message: `Đang tải về máy tính: ${file.name}...`,
    });
    try {
      const blob = await downloadPublicDriveFileBlob(
        file.id,
        (loaded, total) => {
          const pct = total > 0 ? Math.min(99, Math.round((loaded / total) * 100)) : 50;
          setProgress({
            phase: 'downloading',
            direction: 'download',
            current: 1,
            total: 1,
            percent: pct,
            filePercent: pct,
            fileSize: file.size || total,
            currentItemId: file.id,
            currentItemName: file.name,
            message: `Đang tải về máy tính: ${file.name} (${pct}%)`,
          });
        },
        file.size
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setProgress(null);
      onNotify('ok', `Đã tải "${file.name}" về máy tính.`);
    } catch (err) {
      setProgress(null);
      const msg = err instanceof Error ? err.message : 'Tải tệp thất bại.';
      setErrorBanner(msg);
      onNotify('err', msg);
    } finally {
      setBusyAction(false);
    }
  };

  const localAssetIdSet = useMemo(
    () => new Set(brandAssets.map((a) => a.id)),
    [brandAssets]
  );
  const localLutIdSet = useMemo(() => new Set(luts.map((l) => l.id)), [luts]);
  const localPresetIdSet = useMemo(
    () => new Set(batchPresets.map((p) => p.id)),
    [batchPresets]
  );

  const folderCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const a of brandAssets) {
      const fid = resolveBrandAssetFolderId(a);
      map[fid] = (map[fid] || 0) + 1;
    }
    return map;
  }, [brandAssets]);

  const syncedDriveAssetsCount = useMemo(
    () =>
      brandAssets.filter(
        (a) =>
          a.id.startsWith('drv_asset_') ||
          a.id.startsWith('drv_vidov_') ||
          a.id.startsWith('drv_imgov_')
      ).length,
    [brandAssets]
  );
  const syncedVideoOverlayCount = useMemo(
    () => brandAssets.filter((a) => a.id.startsWith('drv_vidov_')).length,
    [brandAssets]
  );
  const syncedImageOverlayCount = useMemo(
    () => brandAssets.filter((a) => a.id.startsWith('drv_imgov_')).length,
    [brandAssets]
  );
  const syncedDriveLutsCount = useMemo(
    () => luts.filter((l) => l.id.startsWith('drv_lut_')).length,
    [luts]
  );
  const syncedDrivePresetsCount = useMemo(
    () => batchPresets.filter((p) => p.id.startsWith('drv_preset_')).length,
    [batchPresets]
  );

  const rootDirectFilesCount = useMemo(
    () =>
      remoteRootInfo
        ? remoteFiles.filter((f) => f.folderId === remoteRootInfo.id || !f.folderPath).length
        : 0,
    [remoteFiles, remoteRootInfo]
  );

  const filteredRemoteFiles = useMemo(() => {
    const q = remoteSearch.trim().toLowerCase();
    return remoteFiles.filter((f) => {
      if (remoteFolderFilterId === 'root') {
        if (remoteRootInfo && f.folderId !== remoteRootInfo.id && f.folderPath) {
          return false;
        }
      } else if (remoteFolderFilterId !== 'all') {
        if (f.folderId !== remoteFolderFilterId) return false;
      }
      if (!q) return true;
      return (
        f.name.toLowerCase().includes(q) ||
        (f.folderPath || '').toLowerCase().includes(q)
      );
    });
  }, [remoteFiles, remoteFolderFilterId, remoteRootInfo, remoteSearch]);

  const hasValidFolder = Boolean(activeFolderId);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Header */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {onCloseStudio && (
            <button
              type="button"
              onClick={onCloseStudio}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Quay lại Timeline</span>
            </button>
          )}
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-display font-bold text-[#F5F5F7] flex items-center gap-2">
              <Cloud className="w-4 h-4 text-[#D4A359] shrink-0" />
              <span className="truncate">Kho Tài nguyên Google Drive (Tự động · Chỉ đọc)</span>
            </div>
            <div className="text-[11px] text-[#9CA3AF] truncate">
              Tự động tải Font, Sound, Music, LUTs, .MOV Overlay & Logo từ thư mục Drive công khai — không cần đăng nhập Google
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div
            className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 ${
              serverStatus.hasApiKey && hasValidFolder
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                : serverStatus.hasApiKey
                  ? 'bg-amber-500/12 border-amber-500/35 text-amber-300'
                  : 'bg-red-500/12 border-red-500/35 text-red-300'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                serverStatus.hasApiKey && hasValidFolder
                  ? 'bg-emerald-400'
                  : serverStatus.hasApiKey
                    ? 'bg-amber-400'
                    : 'bg-red-400'
              }`}
            />
            <span>
              {!serverStatus.checked
                ? 'Đang kiểm tra máy chủ...'
                : !serverStatus.hasApiKey
                  ? 'Chưa có GOOGLE_DRIVE_API_KEY'
                  : hasValidFolder
                    ? 'Sẵn sàng tự động đồng bộ'
                    : 'Chưa gắn link thư mục'}
            </span>
          </div>
        </div>
      </div>

      {/* Mobile View Switcher */}
      <div className="lg:hidden px-3 py-2 border-b border-white/10 bg-[#111318] grid grid-cols-2 gap-1.5 shrink-0">
        {(
          [
            { id: 'files', label: `Tệp trên Drive (${remoteFiles.length})` },
            { id: 'sync', label: 'Kết nối & Thư mục' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setMobileSection(tab.id)}
            className={`min-h-[34px] px-2 rounded-lg text-[11px] font-semibold border cursor-pointer ${
              mobileSection === tab.id
                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                : 'bg-[#1B1E25] border-white/10 text-[#D1D5DB]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4 lg:p-5">
        <div className="max-w-7xl mx-auto space-y-3.5">
          {/* Live Progress Banner */}
          {progress && (
            <div
              ref={progressBannerRef}
              className={`p-3 rounded-xl border space-y-2 ${
                progress.phase === 'done'
                  ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200'
                  : 'bg-sky-500/12 border-sky-500/35 text-sky-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  {progress.phase === 'done' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Loader2 className="w-4 h-4 animate-spin text-sky-400 shrink-0" />
                  )}
                  <span className="font-semibold truncate">{progress.message}</span>
                </div>
                <span className="font-mono-tabular font-bold shrink-0">
                  {progress.total > 0 && `${progress.current}/${progress.total} · `}
                  {progress.percent}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-black/45 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-200 ${
                    progress.phase === 'done' ? 'bg-emerald-400' : 'bg-sky-400'
                  }`}
                  style={{ width: `${Math.max(5, Math.min(100, progress.percent))}%` }}
                />
              </div>
            </div>
          )}

          {/* Missing Server API Key Notice */}
          {serverStatus.checked && !serverStatus.hasApiKey && (
            <div className="p-3.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-xs text-amber-100 flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-1 min-w-0 flex-1">
                <div className="flex items-center gap-2 font-bold text-amber-300">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>Chưa cấu hình khóa máy chủ GOOGLE_DRIVE_API_KEY</span>
                </div>
                <p className="text-[11px] leading-relaxed text-amber-100/90">
                  Thêm biến môi trường{' '}
                  <code className="px-1.5 py-0.5 rounded bg-black/40 text-amber-200 font-mono-tabular">
                    GOOGLE_DRIVE_API_KEY
                  </code>{' '}
                  vào mục <strong>Secrets</strong> của ứng dụng để đọc thư mục công khai không cần đăng nhập.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowResourceGuide(true);
                  setShowSetupGuide(true);
                }}
                className="min-h-[30px] px-2.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-[11px] font-semibold text-amber-200 cursor-pointer shrink-0"
              >
                Xem hướng dẫn lấy API Key
              </button>
            </div>
          )}

          {/* Error Banner */}
          {errorBanner && (
            <div className="p-3.5 rounded-xl bg-red-500/14 border border-red-500/35 text-xs text-red-100 space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold text-red-200">Không thể kết nối Google Drive</div>
                  <p className="leading-relaxed">{errorBanner}</p>
                </div>
              </div>
              {apiActivationUrl && (
                <a
                  href={apiActivationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 min-h-[32px] px-3 rounded-lg bg-red-500/25 hover:bg-red-500/35 border border-red-400/40 text-[11px] font-semibold text-white"
                >
                  <span>Mở Google Cloud để bật Drive API</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          )}

          {/* Collapsible Guide & API Key Drawer (Collapsed by default to maximize resource space) */}
          <div className="rounded-xl bg-[#14161B] border border-white/10 overflow-hidden">
            <button
              type="button"
              onClick={() => setShowResourceGuide((v) => !v)}
              aria-expanded={showResourceGuide}
              className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-2 min-w-0">
                <BookOpen className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                <span className="text-xs font-semibold text-[#F5F5F7] truncate">
                  Quy trình quản lý tài nguyên (Chỉ đọc từ Drive) &amp; Hướng dẫn lấy API KEY
                </span>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#0B0C0E] border border-white/10 text-[11px] font-medium text-[#E8C587] shrink-0">
                <span>{showResourceGuide ? 'Thu gọn' : 'Mở hướng dẫn'}</span>
                {showResourceGuide ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </span>
            </button>

            {showResourceGuide && (
              <div className="px-3.5 pb-3.5 pt-2.5 border-t border-white/10 space-y-3 bg-[#101217]">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
                  {[
                    {
                      step: 1,
                      done: true,
                      title: 'Thêm / Xóa / Sắp xếp trực tiếp trên Drive',
                      body: 'Tạo các thư mục con như Font, Music, Sound, LUTs, Graphic (MOV), Intro, Outro, Logo, Picture ngay trên Google Drive của bạn.',
                    },
                    {
                      step: 2,
                      done: hasValidFolder,
                      title: 'Bật chia sẻ công khai ở chế độ Người xem',
                      body: 'Chuột phải thư mục gốc → Chia sẻ → Bất kỳ ai có đường liên kết → Người xem (Viewer), rồi dán link vào ô kết nối.',
                    },
                    {
                      step: 3,
                      done: Boolean(config.lastSyncedAt),
                      title: 'Tự động cập nhật không cần đăng nhập',
                      body: 'Mỗi lần mở ứng dụng, hệ thống tự đối chiếu tệp mới/chỉnh sửa từ Google Drive và nạp sẵn vào trình dựng video.',
                    },
                  ].map((item) => (
                    <div
                      key={item.step}
                      className={`p-2.5 rounded-xl border space-y-1 ${
                        item.done
                          ? 'bg-emerald-500/8 border-emerald-500/25'
                          : 'bg-[#0B0C0E] border-white/8'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-semibold text-[#F5F5F7]">
                        <span
                          className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                            item.done
                              ? 'bg-emerald-500 text-[#0B0C0E]'
                              : 'bg-[#1B1E25] border border-[#D4A359]/40 text-[#D4A359]'
                          }`}
                        >
                          {item.done ? <Check className="w-3 h-3" /> : item.step}
                        </span>
                        <span>{item.title}</span>
                      </div>
                      <p className="text-[#9CA3AF] leading-relaxed pl-7">{item.body}</p>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => setShowSetupGuide((v) => !v)}
                    className="w-full min-h-[32px] px-3 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-semibold text-[#E8C587] flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-1.5">
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>Hướng dẫn lấy GOOGLE_DRIVE_API_KEY (cho Admin)</span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span>{showSetupGuide ? 'Thu gọn' : 'Xem chi tiết'}</span>
                      {showSetupGuide ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  </button>

                  {showSetupGuide && (
                    <ol className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 text-[11px] text-[#D1D5DB] space-y-1.5 list-decimal pl-7 leading-relaxed">
                      <li>
                        Mở <strong>Google Cloud Console</strong> → chọn Project → vào{' '}
                        <em>APIs &amp; Services → Library</em> và bật <strong>Google Drive API</strong>.
                      </li>
                      <li>
                        Vào <em>Credentials → Create Credentials → API key</em> để tạo khóa API.
                      </li>
                      <li>
                        Mở mục <strong>Secrets</strong> của AI Studio, thêm{' '}
                        <code className="text-[#D4A359]">GOOGLE_DRIVE_API_KEY</code> (và tùy chọn{' '}
                        <code className="text-[#D4A359]">GOOGLE_DRIVE_PUBLIC_FOLDER_ID</code> làm thư mục mặc định).
                      </li>
                    </ol>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* LEFT COLUMN: API Key + Public Drive Folder Link & Synced Folder Summary */}
            <div
              className={`lg:col-span-5 space-y-3.5 ${
                mobileSection === 'sync' ? 'block' : 'hidden lg:block'
              }`}
            >
              {/* Google Drive API Key Card */}
              <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5">
                      <KeyRound className="w-4 h-4 text-[#D4A359] shrink-0" />
                      <span>Google Drive API Key (Máy chủ)</span>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5 leading-relaxed">
                      Dán API Key có bật <strong className="text-[#E5E7EB]">Google Drive API</strong> để đọc tài nguyên &amp; thư viện sách ở cả Admin và Super Editor. Khóa được lưu an toàn trên máy chủ.
                    </p>
                  </div>
                  <span
                    className={`text-[10.5px] font-mono-tabular whitespace-nowrap shrink-0 ${
                      serverStatus.hasApiKey ? 'text-emerald-300' : 'text-amber-300'
                    }`}
                  >
                    {serverStatus.hasApiKey
                      ? serverStatus.maskedKeyHint || 'Đã cấu hình'
                      : 'Chưa có key'}
                  </span>
                </div>

                {serverStatus.hasApiKey && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/8 flex items-center justify-between gap-2 text-[11px]">
                    <span className="text-[#D1D5DB] truncate">
                      Nguồn hiện tại:{' '}
                      <strong className="text-[#E4B872]">
                        {serverStatus.keySource === 'admin'
                          ? 'Key Admin vừa lưu'
                          : 'Biến môi trường GOOGLE_DRIVE_API_KEY'}
                      </strong>
                    </span>
                    {serverStatus.keySource === 'admin' && (
                      <button
                        type="button"
                        disabled={savingApiKey}
                        onClick={() => void handleClearAdminApiKey()}
                        title="Gỡ API Key đã dán"
                        className="text-red-300 hover:text-red-200 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Gỡ Key</span>
                      </button>
                    )}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row gap-2">
                  <div className="relative flex-1 min-w-0">
                    <input
                      type={showApiKeyDraft ? 'text' : 'password'}
                      value={apiKeyDraft}
                      onChange={(e) => setApiKeyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && apiKeyDraft.trim() && !savingApiKey) {
                          e.preventDefault();
                          void handleSaveAdminApiKey();
                        }
                      }}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={
                        serverStatus.hasApiKey
                          ? 'Dán API Key mới để thay thế...'
                          : 'Dán Google Drive API Key (AIza...)'
                      }
                      className="w-full min-h-[36px] pl-3 pr-8 rounded-xl bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKeyDraft((v) => !v)}
                      aria-label={showApiKeyDraft ? 'Ẩn API Key' : 'Hiện API Key'}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#9CA3AF] hover:text-white cursor-pointer"
                    >
                      {showApiKeyDraft ? (
                        <EyeOff className="w-3.5 h-3.5" />
                      ) : (
                        <Eye className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={savingApiKey || !apiKeyDraft.trim()}
                    onClick={() => void handleSaveAdminApiKey()}
                    className="min-h-[36px] px-3.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {savingApiKey ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <KeyRound className="w-3.5 h-3.5" />
                    )}
                    <span>{savingApiKey ? 'Đang kiểm tra...' : 'Lưu API Key'}</span>
                  </button>
                </div>
              </div>

              {/* Folder Connection Card */}
              <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5">
                      <FolderCheck className="w-4 h-4 text-[#D4A359]" />
                      <span>Thư mục Tài nguyên Google Drive công khai</span>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5 leading-relaxed">
                      Dán link thư mục Google Drive đã bật chia sẻ{' '}
                      <strong className="text-[#E5E7EB]">
                        &ldquo;Bất kỳ ai có đường liên kết → Người xem&rdquo;
                      </strong>
                      .
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] font-medium text-[#D1D5DB]">
                    Link hoặc Folder ID Google Drive
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={folderInputDraft}
                      onChange={(e) => setFolderInputDraft(e.target.value)}
                      placeholder="https://drive.google.com/drive/folders/1AbCdEf... hoặc nhập Folder ID"
                      className="flex-1 min-w-0 min-h-[36px] px-3 rounded-xl bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyAction || !serverStatus.hasApiKey || !folderInputDraft.trim()}
                      onClick={() => void handleRunSync(false)}
                      className="min-h-[36px] px-3.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {busyAction ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CloudDownload className="w-3.5 h-3.5" />
                      )}
                      <span>Kết nối &amp; Đồng bộ</span>
                    </button>
                  </div>
                </div>

                {/* Auto-Sync Toggle & Action Bar */}
                <div className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/8 space-y-2">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={config.enabled}
                      onChange={() => void handleToggleAutoSync()}
                      className="w-4 h-4 accent-[#D4A359] rounded cursor-pointer"
                    />
                    <div>
                      <div className="text-xs font-semibold text-[#F5F5F7]">
                        Tự động đồng bộ khi mở ứng dụng
                      </div>
                      <div className="text-[10.5px] text-[#9CA3AF]">
                        Chỉ tải tệp mới hoặc vừa sửa trên Drive
                      </div>
                    </div>
                  </label>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/8">
                    <button
                      type="button"
                      disabled={busyAction || !serverStatus.hasApiKey || !activeFolderId}
                      onClick={() => void handleRunSync(false)}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[11px] font-semibold text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className={`w-3 h-3 ${busyAction ? 'animate-spin' : ''}`} />
                      <span>Kiểm tra cập nhật</span>
                    </button>
                    <button
                      type="button"
                      disabled={busyAction || !serverStatus.hasApiKey || !activeFolderId}
                      onClick={() => void handleRunSync(true)}
                      title="Tải lại toàn bộ tài nguyên từ thư mục Drive này"
                      className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[11px] font-semibold text-[#D1D5DB] cursor-pointer"
                    >
                      Tải lại toàn bộ
                    </button>
                    {remoteRootInfo?.webViewLink && (
                      <a
                        href={remoteRootInfo.webViewLink}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#D4A359] inline-flex items-center gap-1"
                      >
                        <span>Mở trên Drive</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Last Sync Summary */}
                <div className="px-2.5 py-2 rounded-lg bg-[#0B0C0E] border border-white/8 flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                  <div className="text-[#D1D5DB] min-w-0 truncate">
                    {config.lastSyncSummary ||
                      'Chưa chạy đồng bộ. Dán link thư mục công khai và bấm "Kết nối & Đồng bộ".'}
                  </div>
                  <span className="font-mono-tabular text-[#9CA3AF] shrink-0">
                    {config.lastSyncedAt
                      ? `Lần cuối: ${new Date(config.lastSyncedAt).toLocaleString('vi-VN')}`
                      : 'Chưa đồng bộ'}
                  </span>
                </div>
              </div>

              {/* Dedicated Overlay Drive Folders Card (Video Overlay + Image Overlay) */}
              <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5">
                      <Film className="w-4 h-4 text-[#D4A359]" />
                      <span>Thư mục Overlay tự động từ Google Drive</span>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF] mt-0.5 leading-relaxed">
                      Chỉ định thư mục Drive riêng cho <strong className="text-[#E5E7EB]">Video Overlay</strong> và{' '}
                      <strong className="text-[#E5E7EB]">Image Overlay</strong>. Ứng dụng tự động cập nhật khi có tệp mới và hiển thị ngay trong Batch Resource Mixer.
                    </p>
                  </div>
                </div>

                {/* Video Overlay Folder */}
                <div className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/8 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                      <Film className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Thư mục Video Overlay (.mp4 / .mov / .webm)</span>
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#E4B872]">
                      {syncedVideoOverlayCount} video
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5">
                    <input
                      type="text"
                      value={videoOverlayFolderDraft}
                      onChange={(e) => setVideoOverlayFolderDraft(e.target.value)}
                      placeholder="Dán link hoặc Folder ID thư mục Video Overlay..."
                      className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg bg-[#14161B] border border-white/12 focus:border-[#D4A359] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyAction || !serverStatus.hasApiKey || !videoOverlayFolderDraft.trim()}
                      onClick={() => void handleSyncDedicatedOverlay('video', false)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-[11px] font-bold text-[#0B0C0E] inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${busyAction ? 'animate-spin' : ''}`} />
                      <span>Đồng bộ Video</span>
                    </button>
                    {(config.videoOverlayFolderId || videoOverlayFolderDraft) && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleClearDedicatedOverlay('video')}
                        title="Gỡ thư mục Video Overlay"
                        className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {config.videoOverlayLastSummary && (
                    <div className="text-[10px] text-[#9CA3AF] flex items-center justify-between gap-2">
                      <span className="truncate">{config.videoOverlayLastSummary}</span>
                      {config.videoOverlayLastSyncedAt && (
                        <span className="font-mono-tabular shrink-0">
                          {new Date(config.videoOverlayLastSyncedAt).toLocaleTimeString('vi-VN')}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Image Overlay Folder */}
                <div className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/8 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                      <ImageIcon className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Thư mục Image Overlay (.png / .webp / .svg)</span>
                    </span>
                    <span className="text-[10.5px] font-mono-tabular text-[#E4B872]">
                      {syncedImageOverlayCount} ảnh
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-1.5">
                    <input
                      type="text"
                      value={imageOverlayFolderDraft}
                      onChange={(e) => setImageOverlayFolderDraft(e.target.value)}
                      placeholder="Dán link hoặc Folder ID thư mục Image Overlay..."
                      className="flex-1 min-w-0 min-h-[34px] px-2.5 rounded-lg bg-[#14161B] border border-white/12 focus:border-[#D4A359] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
                    />
                    <button
                      type="button"
                      disabled={busyAction || !serverStatus.hasApiKey || !imageOverlayFolderDraft.trim()}
                      onClick={() => void handleSyncDedicatedOverlay('image', false)}
                      className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-[11px] font-bold text-[#0B0C0E] inline-flex items-center justify-center gap-1 cursor-pointer shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${busyAction ? 'animate-spin' : ''}`} />
                      <span>Đồng bộ Ảnh</span>
                    </button>
                    {(config.imageOverlayFolderId || imageOverlayFolderDraft) && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => void handleClearDedicatedOverlay('image')}
                        title="Gỡ thư mục Image Overlay"
                        className="min-h-[34px] px-2 rounded-lg bg-[#1B1E25] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  {config.imageOverlayLastSummary && (
                    <div className="text-[10px] text-[#9CA3AF] flex items-center justify-between gap-2">
                      <span className="truncate">{config.imageOverlayLastSummary}</span>
                      {config.imageOverlayLastSyncedAt && (
                        <span className="font-mono-tabular shrink-0">
                          {new Date(config.imageOverlayLastSyncedAt).toLocaleTimeString('vi-VN')}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {/* Auto-Sync Overlay Folders Toggle & Sync All Button */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <label className="flex items-center gap-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={config.autoSyncOverlayFolders !== false}
                      onChange={() => void handleToggleAutoSyncOverlayFolders()}
                      className="w-4 h-4 accent-[#D4A359] rounded cursor-pointer"
                    />
                    <span className="text-[11px] font-medium text-[#D1D5DB]">
                      Tự động cập nhật Overlay từ Drive
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={
                      busyAction ||
                      !serverStatus.hasApiKey ||
                      (!videoOverlayFolderDraft.trim() && !imageOverlayFolderDraft.trim())
                    }
                    onClick={() => void handleSyncDedicatedOverlay('all', false)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[11px] font-semibold text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CloudDownload className="w-3 h-3 text-[#D4A359]" />
                    <span>Đồng bộ cả 2 thư mục</span>
                  </button>
                </div>
              </div>

              {/* Synced Resource Overview by Category */}
              <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span>Kho tài nguyên đã nạp</span>
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#E8C587] shrink-0">
                    {syncedDriveAssetsCount} tài nguyên · {syncedDriveLutsCount} LUTs ·{' '}
                    {syncedDrivePresetsCount} Bộ mẫu
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  {brandAssetFolders.map((folder) => {
                    const count = folderCounts[folder.id] || 0;
                    return (
                      <div
                        key={folder.id}
                        className="px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 flex items-center gap-2"
                      >
                        <div className="w-7 h-7 rounded-lg bg-[#1B1E25] text-[#D4A359] flex items-center justify-center shrink-0">
                          {renderBrandFolderIcon(folder.iconKey, 'w-3.5 h-3.5')}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11.5px] font-semibold text-[#F5F5F7] truncate">
                            {folder.name}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            {count} tệp
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-[#1B1E25] text-[#D4A359] flex items-center justify-center shrink-0">
                      <Palette className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-semibold text-[#F5F5F7] truncate">
                        3D LUTs (.cube)
                      </div>
                      <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                        {luts.length} LUT
                      </div>
                    </div>
                  </div>

                  <div className="px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 flex items-center gap-2">
                    <div className="w-7 h-7 rounded-lg bg-[#1B1E25] text-[#D4A359] flex items-center justify-center shrink-0">
                      <Sliders className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11.5px] font-semibold text-[#F5F5F7] truncate">
                        Bộ mẫu Preset (.json)
                      </div>
                      <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                        {batchPresets.length} mẫu
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: Live Remote Drive File Explorer (Expanded primary focus) */}
            <div
              className={`lg:col-span-7 ${
                mobileSection === 'files' ? 'block' : 'hidden lg:block'
              }`}
            >
              {/* Remote Drive File Browser (Read-Only) */}
              <div className="p-3.5 sm:p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5 min-w-0">
                    <Cloud className="w-4 h-4 text-[#D4A359] shrink-0" />
                    <span className="truncate">
                      Tệp trên Google Drive ({filteredRemoteFiles.length}
                      {remoteFolderFilterId !== 'all' ? `/${remoteFiles.length}` : ''})
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={!serverStatus.hasApiKey || !activeFolderId || loadingFiles || busyAction}
                    onClick={() => void refreshRemoteTree()}
                    className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 text-[11px] text-[#E5E7EB] flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <RefreshCw className={`w-3 h-3 ${loadingFiles ? 'animate-spin' : ''}`} />
                    <span>Quét lại</span>
                  </button>
                </div>

                {lastRemoteFetchAt && remoteRootInfo && (
                  <div className="text-[10.5px] text-[#9CA3AF] flex items-center justify-between gap-2">
                    <span className="truncate">
                      Thư mục: <strong className="text-[#E5E7EB]">{remoteRootInfo.name}</strong>
                    </span>
                    <span className="font-mono-tabular shrink-0">
                      {new Date(lastRemoteFetchAt).toLocaleTimeString('vi-VN')}
                    </span>
                  </div>
                )}

                {remoteFiles.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => setRemoteFolderFilterId('all')}
                        className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border cursor-pointer ${
                          remoteFolderFilterId === 'all'
                            ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                        }`}
                      >
                        Tất cả ({remoteFiles.length})
                      </button>
                      {rootDirectFilesCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setRemoteFolderFilterId('root')}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border cursor-pointer ${
                            remoteFolderFilterId === 'root'
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                          }`}
                        >
                          Thư mục gốc ({rootDirectFilesCount})
                        </button>
                      )}
                      {remoteFolders.map((rf) => (
                        <button
                          key={rf.id}
                          type="button"
                          onClick={() => setRemoteFolderFilterId(rf.id)}
                          className={`px-2 py-1 rounded-lg text-[10.5px] font-semibold border inline-flex items-center gap-1 cursor-pointer ${
                            remoteFolderFilterId === rf.id
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                          }`}
                        >
                          <span>{rf.path || rf.name}</span>
                          <span className="opacity-75 font-mono-tabular">({rf.fileCount})</span>
                        </button>
                      ))}
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={remoteSearch}
                        onChange={(e) => setRemoteSearch(e.target.value)}
                        placeholder="Tìm tên tệp hoặc thư mục..."
                        className="w-full min-h-[34px] pl-8 pr-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </div>
                  </div>
                )}

                {!serverStatus.hasApiKey || !activeFolderId ? (
                  <div className="p-4 rounded-xl bg-[#0B0C0E] border border-white/8 text-[11px] text-[#9CA3AF] text-center">
                    {!serverStatus.hasApiKey
                      ? 'Cần cấu hình GOOGLE_DRIVE_API_KEY trong Secrets để xem tệp từ Google Drive.'
                      : 'Dán link thư mục Google Drive công khai ở cột bên trái để xem danh sách tệp.'}
                  </div>
                ) : loadingFiles ? (
                  <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#D4A359]" />
                    <span>Đang đọc danh sách tệp từ Google Drive...</span>
                  </div>
                ) : filteredRemoteFiles.length === 0 ? (
                  <div className="p-4 rounded-xl bg-[#0B0C0E] border border-white/8 text-[11px] text-[#9CA3AF] text-center">
                    {remoteFiles.length === 0
                      ? 'Thư mục này chưa có tệp tài nguyên nào.'
                      : 'Không tìm thấy tệp khớp với từ khóa.'}
                  </div>
                ) : (
                  <div className="max-h-[480px] overflow-y-auto space-y-1.5 pr-1">
                    {filteredRemoteFiles.map((file) => {
                      const isLut = isCubeLutDriveFile(file);
                      const isPreset = isBatchPresetDriveFile(file);
                      const isSupported =
                        isLut || isPreset || isImportableDriveAssetFile(file);
                      const isSynced = isLut
                        ? localLutIdSet.has(`drv_lut_${file.id}`)
                        : isPreset
                          ? localPresetIdSet.has(`drv_preset_${file.id}`)
                          : localAssetIdSet.has(`drv_asset_${file.id}`);

                      return (
                        <div
                          key={file.id}
                          className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/8 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
                              <span className="text-[11.5px] font-medium text-[#F5F5F7] truncate max-w-[220px] sm:max-w-[340px]">
                                {file.name}
                              </span>
                              {file.folderPath && (
                                <span className="px-1.5 py-0.5 rounded bg-white/8 text-[#D1D5DB] text-[9.5px] font-medium shrink-0">
                                  {file.folderPath}
                                </span>
                              )}
                              {!isSupported ? (
                                <span className="px-1.5 py-0.5 rounded bg-zinc-500/15 text-zinc-400 text-[9.5px] font-semibold shrink-0">
                                  Bỏ qua
                                </span>
                              ) : isSynced ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9.5px] font-semibold shrink-0">
                                  Đã đồng bộ
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[9.5px] font-semibold shrink-0">
                                  Chờ đồng bộ
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                              {formatFileSize(file.size)}
                              {file.modifiedTime
                                ? ` · ${new Date(file.modifiedTime).toLocaleString('vi-VN')}`
                                : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              disabled={busyAction}
                              onClick={() => void handleDownloadRemoteFile(file)}
                              title="Tải tệp này về máy tính"
                              className="min-w-[28px] min-h-[28px] rounded-lg bg-[#1B1E25] hover:bg-sky-500/20 text-[#9CA3AF] hover:text-sky-300 flex items-center justify-center cursor-pointer disabled:opacity-40"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                            {file.webViewLink && (
                              <a
                                href={file.webViewLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Mở tệp trên Google Drive"
                                className="min-w-[28px] min-h-[28px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] text-[#9CA3AF] hover:text-[#D4A359] flex items-center justify-center"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
