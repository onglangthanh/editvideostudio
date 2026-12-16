import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clapperboard,
  Cloud,
  Factory,
  Film,
  FolderOpen,
  FolderUp,
  Loader2,
  Package,
  Plus,
  Scissors,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  DriveFolderSummary,
  downloadPublicDriveFileBlob,
  getPublicDriveServerStatus,
  listMediaFilesInPublicDriveFolder,
  listPublicDriveFolders,
  resolvePublicDriveFolder,
} from '../cloud-sync/googleDriveSync';
import { getCleanVideoIntervals } from '../music-sync/syncPlanner';
import { analyzeVideoAssetsBatch } from '../music-sync/videoAnalyzer';
import { loadGoogleDriveConfigFromDb } from '../project-manager/indexedDbStorage';
import { MediaAsset } from '../types/studio';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { generateId, roundTime } from '../utils/timecode';
import { summarizeSuperAssetPools, superAssetToMediaAsset } from './superPlannerEngine';
import {
  SUPER_ASSET_GROUPS,
  SuperAssetGroup,
  SuperAssetRecord,
  SuperMarkedRange,
} from './types';

interface SuperAssetLibraryPanelProps {
  assets: SuperAssetRecord[];
  projectVideoAssets: MediaAsset[];
  onSaveAsset: (asset: SuperAssetRecord) => Promise<void>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  onOpenQuickSetup?: () => void;
  onNotify?: (msg: string) => void;
}

const GROUP_ACCENTS: Record<SuperAssetGroup, string> = {
  brand: 'text-[#E4B872] border-[#D4A359]/40 bg-[#D4A359]/10',
  broll: 'text-sky-300 border-sky-400/35 bg-sky-500/10',
  product: 'text-emerald-300 border-emerald-400/35 bg-emerald-500/10',
  production: 'text-violet-300 border-violet-400/35 bg-violet-500/10',
};

function formatDurationLabel(sec: number): string {
  const s = Math.max(0, sec);
  const mins = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return mins > 0 ? `${mins}:${rem}` : `${s.toFixed(1)}s`;
}

export const SuperAssetLibraryPanel: React.FC<SuperAssetLibraryPanelProps> = ({
  assets,
  projectVideoAssets,
  onSaveAsset,
  onDeleteAsset,
  onOpenQuickSetup,
  onNotify,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const pendingUploadGroupRef = useRef<SuperAssetGroup | null>(null);

  const [activeGroup, setActiveGroup] = useState<SuperAssetGroup | 'all'>('brand');
  const [uploadTargetGroup, setUploadTargetGroup] = useState<SuperAssetGroup>('brand');
  const [searchQuery, setSearchQuery] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisLabel, setAnalysisLabel] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);

  // Marked highlight range drafts
  const [rangeStartDraft, setRangeStartDraft] = useState<string>('0');
  const [rangeEndDraft, setRangeEndDraft] = useState<string>('4');
  const [rangeLabelDraft, setRangeLabelDraft] = useState<string>('Cảnh nổi bật');
  const [tagsDraft, setTagsDraft] = useState<string>('');
  const [noteDraft, setNoteDraft] = useState<string>('');

  // Project media import drawer & Drive modal
  const [showProjectMediaPicker, setShowProjectMediaPicker] = useState(false);
  const [showDriveModal, setShowDriveModal] = useState(false);
  const [driveServerReady, setDriveServerReady] = useState(false);
  const [defaultDriveRootId, setDefaultDriveRootId] = useState<string | null>(null);
  const [driveFolders, setDriveFolders] = useState<DriveFolderSummary[]>([]);
  const [driveFolderStack, setDriveFolderStack] = useState<Array<{ id: string; name: string }>>([]);
  const [driveFolderUrl, setDriveFolderUrl] = useState('');
  const [driveLoading, setDriveLoading] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    Promise.all([
      getPublicDriveServerStatus().catch(() => ({ hasApiKey: false, defaultFolderId: null })),
      loadGoogleDriveConfigFromDb().catch(() => null),
    ]).then(([srv, cfg]) => {
      if (!active) return;
      setDriveServerReady(srv.hasApiKey);
      setDefaultDriveRootId(cfg?.rootFolderId || cfg?.publicFolderInput || srv.defaultFolderId || null);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (activeGroup !== 'all') {
      setUploadTargetGroup(activeGroup);
    }
  }, [activeGroup]);

  const poolSummary = useMemo(() => summarizeSuperAssetPools(assets), [assets]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((a) => {
      if (activeGroup !== 'all' && a.group !== activeGroup) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.note.toLowerCase().includes(q) ||
        a.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [assets, activeGroup, searchQuery]);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId]
  );

  useEffect(() => {
    if (!selectedAsset) return;
    setTagsDraft(selectedAsset.tags.join(', '));
    setNoteDraft(selectedAsset.note || '');
    setRangeStartDraft('0');
    setRangeEndDraft(String(Math.min(Math.max(1, roundTime(selectedAsset.duration)), 4)));
    setRangeLabelDraft('Đoạn chính');
  }, [selectedAsset?.id]);

  const unanalyzedCount = useMemo(
    () => assets.filter((a) => !a.analysis).length,
    [assets]
  );

  const isCandidateVideoFile = (file: File): boolean => {
    if (!file.name || file.name.startsWith('.')) return false;
    if (file.type && file.type.startsWith('video/')) return true;
    return /\.(mp4|mov|webm|m4v|mkv|avi|3gp|ts)$/i.test(file.name);
  };

  const importLocalVideoFiles = async (rawFiles: File[], isFolder: boolean) => {
    const candidates = (isFolder ? rawFiles.filter(isCandidateVideoFile) : rawFiles).sort((a, b) => {
      const pa = (a as File & { webkitRelativePath?: string }).webkitRelativePath || a.name;
      const pb = (b as File & { webkitRelativePath?: string }).webkitRelativePath || b.name;
      return pa.localeCompare(pb, 'vi', { numeric: true });
    });

    const targetGroup =
      pendingUploadGroupRef.current ?? (activeGroup === 'all' ? uploadTargetGroup : activeGroup);
    pendingUploadGroupRef.current = null;

    if (candidates.length === 0) {
      onNotify?.(
        isFolder
          ? 'Thư mục đã chọn không chứa tệp video hợp lệ (.mp4, .mov, .webm...).'
          : 'Không có tệp video hợp lệ được chọn.'
      );
      return;
    }

    setIsUploading(true);
    setUploadProgress({ done: 0, total: candidates.length });
    let addedCount = 0;
    const failedNames: string[] = [];
    let rootFolderName = '';

    try {
      for (let i = 0; i < candidates.length; i++) {
        const file = candidates[i];
        setUploadProgress({ done: i + 1, total: candidates.length });
        try {
          const media = await createMediaAssetFromFile(file, true);
          if (media.type !== 'video') {
            failedNames.push(file.name);
            continue;
          }

          const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || '';
          const folderParts = relPath
            ? relPath.split('/').slice(0, -1).map((p) => p.trim()).filter(Boolean)
            : [];
          if (isFolder && folderParts.length > 0 && !rootFolderName) {
            rootFolderName = folderParts[0];
          }
          const folderTags = Array.from(new Set(folderParts));

          const now = Date.now();
          const rec: SuperAssetRecord = {
            id: generateId('sa'),
            group: targetGroup,
            name: media.name,
            mimeType: media.mimeType || 'video/mp4',
            size: media.size,
            duration: media.duration,
            width: media.width,
            height: media.height,
            fps: media.fps,
            isVfr: media.isVfr,
            hasAudio: media.hasAudio,
            thumbnailUrl: media.thumbnailUrl,
            objectUrl: media.objectUrl,
            blob: media.blob || file,
            tags: folderTags,
            note: isFolder && folderParts.length > 0 ? `Thư mục: ${folderParts.join('/')}` : '',
            markedRanges: [],
            sourceOrigin: 'local',
            createdAt: now,
            updatedAt: now,
          };
          await onSaveAsset(rec);
          addedCount += 1;
        } catch {
          failedNames.push(file.name);
        }
      }

      if (addedCount > 0) {
        const groupLabel =
          SUPER_ASSET_GROUPS.find((g) => g.id === targetGroup)?.label || targetGroup;
        onNotify?.(
          isFolder && rootFolderName
            ? `Đã thêm ${addedCount} video từ thư mục "${rootFolderName}" vào nhóm ${groupLabel}.`
            : `Đã thêm ${addedCount} video vào nhóm ${groupLabel}.`
        );
      }
      if (failedNames.length > 0) {
        onNotify?.(`Bỏ qua ${failedNames.length} tệp không phải video hợp lệ hoặc bị lỗi.`);
      }
    } finally {
      setIsUploading(false);
      setUploadProgress(null);
    }
  };

  const handleUploadLocalFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    await importLocalVideoFiles(files, false);
  };

  const handleUploadLocalFolder = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    await importLocalVideoFiles(files, true);
  };

  const handleImportFromProjectMedia = async (m: MediaAsset, group: SuperAssetGroup) => {
    const now = Date.now();
    const rec: SuperAssetRecord = {
      id: generateId('sa'),
      group,
      name: m.name,
      mimeType: m.mimeType || 'video/mp4',
      size: m.size,
      duration: m.duration,
      width: m.width,
      height: m.height,
      fps: m.fps,
      isVfr: m.isVfr,
      hasAudio: m.hasAudio,
      thumbnailUrl: m.thumbnailUrl,
      objectUrl: m.blob ? URL.createObjectURL(m.blob) : m.objectUrl,
      blob: m.blob,
      tags: ['project_import'],
      note: '',
      markedRanges: [],
      sourceOrigin: 'project_media',
      createdAt: now,
      updatedAt: now,
    };
    await onSaveAsset(rec);
    onNotify?.(`Đã đưa "${m.name}" vào nhóm ${group.toUpperCase()}.`);
  };

  const handleRunAnalyze = async (onlyMissing: boolean) => {
    const targets = onlyMissing ? assets.filter((a) => !a.analysis) : assets;
    if (targets.length === 0) {
      onNotify?.('Tất cả video trong kho Super Editor đã được kiểm tra khung hình sạch.');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisLabel(`Đang kiểm tra 0/${targets.length} video...`);
    try {
      const mediaList = targets.map(superAssetToMediaAsset);
      const map = await analyzeVideoAssetsBatch(mediaList, {
        onProgress: (done, total, name) => {
          setAnalysisLabel(`Đang kiểm tra ${done}/${total}: ${name}`);
        },
      });
      for (const item of targets) {
        const result = map[item.id];
        if (result) {
          await onSaveAsset({
            ...item,
            analysis: result,
            updatedAt: Date.now(),
          });
        }
      }
      onNotify?.(`Đã kiểm tra xong ${targets.length} video (lọc khung hình mờ/tối/đứng).`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Lỗi khi phân tích chất lượng video.');
    } finally {
      setIsAnalyzing(false);
      setAnalysisLabel('');
    }
  };

  const handleMoveGroup = async (asset: SuperAssetRecord, nextGroup: SuperAssetGroup) => {
    if (asset.group === nextGroup) return;
    await onSaveAsset({
      ...asset,
      group: nextGroup,
      updatedAt: Date.now(),
    });
  };

  const handleSaveAssetMeta = async () => {
    if (!selectedAsset) return;
    const tags = tagsDraft
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await onSaveAsset({
      ...selectedAsset,
      tags,
      note: noteDraft.trim(),
      updatedAt: Date.now(),
    });
    onNotify?.('Đã lưu nhãn & ghi chú cho video.');
  };

  const handleAddMarkedRange = async () => {
    if (!selectedAsset) return;
    const maxDur = Math.max(0.5, selectedAsset.duration || 30);
    const startSec = roundTime(Math.max(0, Math.min(maxDur - 0.2, Number(rangeStartDraft) || 0)));
    const endSec = roundTime(
      Math.max(startSec + 0.2, Math.min(maxDur, Number(rangeEndDraft) || startSec + 2))
    );
    const nextRange: SuperMarkedRange = {
      id: generateId('mr'),
      startSec,
      endSec,
      label: rangeLabelDraft.trim() || 'Đoạn đẹp',
    };
    await onSaveAsset({
      ...selectedAsset,
      markedRanges: [...(selectedAsset.markedRanges || []), nextRange],
      updatedAt: Date.now(),
    });
  };

  const handleRemoveMarkedRange = async (rangeId: string) => {
    if (!selectedAsset) return;
    await onSaveAsset({
      ...selectedAsset,
      markedRanges: (selectedAsset.markedRanges || []).filter((r) => r.id !== rangeId),
      updatedAt: Date.now(),
    });
  };

  const loadDriveSubfolders = async (parentId?: string) => {
    const pid = parentId || defaultDriveRootId;
    if (!pid) {
      setDriveFolders([]);
      return;
    }
    setDriveLoading(true);
    setDriveError(null);
    try {
      const list = await listPublicDriveFolders({ parentId: pid });
      setDriveFolders(list);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Không thể đọc thư mục Drive.');
    } finally {
      setDriveLoading(false);
    }
  };

  const handleImportDriveFolder = async (folder: DriveFolderSummary) => {
    const targetGroup = activeGroup === 'all' ? uploadTargetGroup : activeGroup;
    setDriveLoading(true);
    setDriveError(null);
    try {
      const entries = await listMediaFilesInPublicDriveFolder(folder.id, 'all');
      const videoEntries = entries.filter((f) => {
        const lower = f.name.toLowerCase();
        return (
          f.mimeType.startsWith('video/') ||
          lower.endsWith('.mp4') ||
          lower.endsWith('.mov') ||
          lower.endsWith('.webm')
        );
      });
      if (videoEntries.length === 0) {
        throw new Error(`Thư mục "${folder.name}" không chứa tệp video (.mp4/.mov/.webm).`);
      }

      let imported = 0;
      for (const entry of videoEntries) {
        const blob = await downloadPublicDriveFileBlob(entry.id, undefined, entry.size);
        const file = new File([blob], entry.name, {
          type: entry.mimeType || blob.type || 'video/mp4',
        });
        const media = await createMediaAssetFromFile(file, true);
        if (media.type !== 'video') continue;
        const now = Date.now();
        await onSaveAsset({
          id: generateId('sa_drv'),
          group: targetGroup,
          name: media.name,
          mimeType: media.mimeType || 'video/mp4',
          size: media.size,
          duration: media.duration,
          width: media.width,
          height: media.height,
          fps: media.fps,
          isVfr: media.isVfr,
          hasAudio: media.hasAudio,
          thumbnailUrl: media.thumbnailUrl,
          objectUrl: media.objectUrl,
          blob: media.blob || file,
          tags: [folder.name],
          note: `Nhập từ Google Drive: ${folder.name}`,
          markedRanges: [],
          sourceOrigin: 'drive',
          driveFileId: entry.id,
          createdAt: now,
          updatedAt: now,
        });
        imported += 1;
      }
      setShowDriveModal(false);
      onNotify?.(`Đã nạp ${imported} video từ Drive vào nhóm ${targetGroup.toUpperCase()}.`);
    } catch (err) {
      setDriveError(err instanceof Error ? err.message : 'Lỗi tải video từ Drive.');
    } finally {
      setDriveLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 4-Group Pool Overview Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {SUPER_ASSET_GROUPS.map((g) => {
          const stat = poolSummary.byGroup[g.id];
          const isActive = activeGroup === g.id;
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveGroup(isActive ? 'all' : g.id)}
              className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                isActive
                  ? 'bg-[#171B24] border-[#D4A359]/65'
                  : 'bg-[#13161C] border-white/[0.08] hover:border-white/[0.18]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold tracking-wide text-[#F5F5F7]">
                  {g.label}
                </span>
                <span className="font-mono-tabular text-xs font-semibold text-[#E4B872]">
                  {stat.count} clip
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#9CA3AF] line-clamp-2 leading-snug">
                {g.description}
              </p>
              <div className="mt-2 pt-2 border-t border-white/[0.06] flex items-center justify-between font-mono-tabular text-[11px] text-[#9CA3AF]">
                <span>Khả dụng {stat.usableDurationSec.toFixed(1)}s</span>
                <span>
                  {stat.analyzedCount}/{stat.count} đã quét
                </span>
              </div>
            </button>
          );
        })}
      </section>

      {/* Main Toolbar */}
      <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="video/*"
              multiple
              onChange={handleUploadLocalFiles}
              className="hidden"
            />

            <button
              type="button"
              disabled={isUploading}
              onClick={() => folderInputRef.current?.click()}
              title="Chọn cả thư mục trên máy tính để nạp toàn bộ video bên trong (gồm cả thư mục con)"
              className="h-9 px-3 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/45 disabled:opacity-50 text-xs font-semibold text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {isUploading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <FolderUp className="w-3.5 h-3.5" />
              )}
              <span>Tải cả thư mục</span>
            </button>
            <input
              ref={folderInputRef}
              type="file"
              multiple
              {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
              onChange={handleUploadLocalFolder}
              className="hidden"
            />

            {projectVideoAssets.length > 0 && (
              <button
                type="button"
                onClick={() => setShowProjectMediaPicker((v) => !v)}
                className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <FolderOpen className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>Lấy từ Dự án ({projectVideoAssets.length})</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setDriveError(null);
                setDriveFolderStack([]);
                setShowDriveModal(true);
                if (defaultDriveRootId) {
                  void loadDriveSubfolders(defaultDriveRootId);
                }
              }}
              className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-xs font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              <Cloud className="w-3.5 h-3.5 text-[#E4B872]" />
              <span>Nhập từ Drive</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tên clip, tag, ghi chú..."
                className="h-9 w-48 sm:w-56 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]/50"
              />
            </div>

            <button
              type="button"
              disabled={isAnalyzing || assets.length === 0}
              onClick={() => void handleRunAnalyze(unanalyzedCount > 0)}
              className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] disabled:opacity-45 text-xs font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {isAnalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872]" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-[#E4B872]" />
              )}
              <span>
                {isAnalyzing
                  ? analysisLabel || 'Đang quét...'
                  : unanalyzedCount > 0
                  ? `Quét khung sạch (${unanalyzedCount})`
                  : 'Quét lại tất cả'}
              </span>
            </button>

            {onOpenQuickSetup && (
              <button
                type="button"
                disabled={assets.length === 0 || isUploading}
                onClick={onOpenQuickSetup}
                className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors"
              >
                <span>Next</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/[0.06] text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveGroup('all')}
              className={`h-8 px-3 rounded-lg font-medium cursor-pointer transition-colors ${
                activeGroup === 'all'
                  ? 'bg-white/[0.14] text-white'
                  : 'text-[#9CA3AF] hover:text-white bg-white/[0.03]'
              }`}
            >
              Tất cả ({assets.length})
            </button>
            {SUPER_ASSET_GROUPS.map((g) => {
              const count = poolSummary.byGroup[g.id].count;
              const isActive = activeGroup === g.id;
              const GroupIcon =
                g.id === 'brand'
                  ? Building2
                  : g.id === 'broll'
                  ? Clapperboard
                  : g.id === 'product'
                  ? Package
                  : Factory;
              return (
                <button
                  key={g.id}
                  type="button"
                  disabled={isUploading}
                  aria-label={`${g.label} (${count})`}
                  onClick={() => {
                    pendingUploadGroupRef.current = g.id;
                    setActiveGroup(g.id);
                    setUploadTargetGroup(g.id);
                    fileInputRef.current?.click();
                  }}
                  className={`relative w-[68px] h-[68px] rounded-xl border flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors shrink-0 disabled:opacity-50 ${
                    isActive
                      ? 'bg-[#D4A359]/18 border-[#D4A359]/70 text-[#F5DFB0]'
                      : 'bg-[#0B0C0E] border-white/[0.1] text-[#D1D5DB] hover:border-[#D4A359]/45 hover:text-white'
                  }`}
                >
                  <span
                    className={`absolute top-1 right-1.5 font-mono-tabular text-[10px] font-bold leading-none ${
                      count > 0 ? 'text-[#E4B872]' : 'text-[#6B7280]'
                    }`}
                  >
                    {count}
                  </span>
                  <GroupIcon className="w-5 h-5 shrink-0" />
                  <span className="text-[9.5px] font-bold tracking-tight leading-none">
                    {g.label}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="text-[11px] text-[#9CA3AF] font-mono-tabular">
            {isUploading && uploadProgress
              ? `Đang nạp ${uploadProgress.done}/${uploadProgress.total}... · `
              : ''}
            Hiển thị {filteredAssets.length}/{assets.length} video
          </div>
        </div>

        {/* Project Media Quick Import Drawer */}
        {showProjectMediaPicker && projectVideoAssets.length > 0 && (
          <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#E4B872]">
                Chép nhanh video từ tab Biên tập hiện tại vào kho 4 nhóm
              </span>
              <button
                type="button"
                onClick={() => setShowProjectMediaPicker(false)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-52 overflow-y-auto pr-1">
              {projectVideoAssets.map((m) => (
                <div
                  key={m.id}
                  className="p-2 rounded-lg bg-[#13161C] border border-white/[0.08] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs text-[#F5F5F7] truncate">{m.name}</div>
                    <div className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                      {formatDurationLabel(m.duration)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {SUPER_ASSET_GROUPS.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => void handleImportFromProjectMedia(m, g.id)}
                        className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-[#D4A359] hover:text-[#0B0C0E] text-[10px] font-semibold text-[#D1D5DB] cursor-pointer transition-colors"
                        title={`Thêm vào ${g.label}`}
                      >
                        +{g.shortLabel}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Asset Grid + Detail Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Video Cards List */}
        <div
          className={`${
            selectedAsset ? 'xl:col-span-7' : 'xl:col-span-12'
          } space-y-2.5`}
        >
          {filteredAssets.length === 0 ? (
            <div className="rounded-xl bg-[#13161C] border border-white/[0.08] p-10 text-center space-y-2">
              <Film className="w-8 h-8 text-[#D4A359]/70 mx-auto" />
              <div className="text-sm font-semibold text-[#F5F5F7]">
                {assets.length === 0
                  ? 'Kho 4 nhóm chưa có video nào'
                  : 'Không tìm thấy video phù hợp'}
              </div>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Hãy tải video thực tế vào đúng nhóm BRAND, B-ROLL, PRODUCT hoặc PRODUCTION để AI lập kế hoạch phân bổ cảnh chuẩn xác.
              </p>
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                selectedAsset ? 'lg:grid-cols-2' : 'lg:grid-cols-3 xl:grid-cols-4'
              } gap-2.5`}
            >
              {filteredAssets.map((item) => {
                const isSelected = selectedAsset?.id === item.id;
                const cleanCount = item.analysis ? getCleanVideoIntervals(item.analysis).length : 0;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedAssetId(item.id)}
                    className={`rounded-xl bg-[#13161C] border overflow-hidden cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-[#D4A359]'
                        : 'border-white/[0.08] hover:border-white/[0.2]'
                    }`}
                  >
                    <div className="relative h-32 bg-[#0B0C0E] flex items-center justify-center overflow-hidden">
                      {item.thumbnailUrl ? (
                        <img
                          src={item.thumbnailUrl}
                          alt={item.name}
                          className="w-full h-full object-cover"
                        />
                      ) : item.objectUrl ? (
                        <video
                          src={item.objectUrl}
                          muted
                          preload="metadata"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <Film className="w-7 h-7 text-[#6B7280]" />
                      )}

                      <span
                        className={`absolute top-2 left-2 px-2 py-0.5 rounded border text-[10px] font-bold ${
                          GROUP_ACCENTS[item.group]
                        }`}
                      >
                        {item.group.toUpperCase()}
                      </span>

                      <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 font-mono-tabular text-[10px] text-[#F5F5F7]">
                        {formatDurationLabel(item.duration)}
                      </span>
                    </div>

                    <div className="p-2.5 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                            {item.name}
                          </div>
                          <div className="mt-0.5 text-[11px] font-mono-tabular text-[#9CA3AF]">
                            {item.width || 1080}×{item.height || 1920}
                            {item.analysis ? ` · ${cleanCount} đoạn sạch` : ' · Chưa quét'}
                            {item.markedRanges.length > 0
                              ? ` · ${item.markedRanges.length} mốc đánh dấu`
                              : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (selectedAssetId === item.id) setSelectedAssetId(null);
                            void onDeleteAsset(item.id);
                          }}
                          aria-label={`Xóa ${item.name}`}
                          className="p-1 text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div
                        className="flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <select
                          value={item.group}
                          onChange={(e) =>
                            void handleMoveGroup(item, e.target.value as SuperAssetGroup)
                          }
                          aria-label={`Đổi nhóm cho ${item.name}`}
                          className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-[11px] text-[#D1D5DB]"
                        >
                          {SUPER_ASSET_GROUPS.map((g) => (
                            <option key={g.id} value={g.id}>
                              Nhóm: {g.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Detail / Highlight Range Inspector */}
        {selectedAsset && (
          <aside className="xl:col-span-5 rounded-xl bg-[#13161C] border border-white/[0.1] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#E4B872]">
                  Chi tiết video & Đánh dấu đoạn nổi bật
                </div>
                <div className="text-sm font-bold text-[#F5F5F7] truncate">
                  {selectedAsset.name}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedAssetId(null)}
                className="p-1.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {selectedAsset.objectUrl && (
              <video
                src={selectedAsset.objectUrl}
                controls
                playsInline
                className="w-full max-h-56 rounded-lg bg-black object-contain"
              />
            )}

            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">
                  Phân loại nhóm
                </label>
                <select
                  value={selectedAsset.group}
                  onChange={(e) =>
                    void handleMoveGroup(selectedAsset, e.target.value as SuperAssetGroup)
                  }
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                >
                  {SUPER_ASSET_GROUPS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">
                  Trạng thái kiểm tra
                </label>
                <div className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-center gap-1.5 text-xs text-[#D1D5DB] font-mono-tabular">
                  {selectedAsset.analysis ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>
                        {getCleanVideoIntervals(selectedAsset.analysis).length} đoạn sạch
                      </span>
                    </>
                  ) : (
                    <span className="text-[#9CA3AF]">Chưa quét chất lượng</span>
                  )}
                </div>
              </div>
            </div>

            {/* Metadata tags & note */}
            <div className="space-y-2">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">
                  Thẻ mô tả cảnh (cách nhau bằng dấu phẩy)
                </label>
                <input
                  type="text"
                  value={tagsDraft}
                  onChange={(e) => setTagsDraft(e.target.value)}
                  placeholder="vd: can_canh, may_ep, phu_phim"
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Ghi chú cảnh</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Ghi chú góc quay hoặc lưu ý sử dụng..."
                    className="flex-1 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveAssetMeta()}
                    className="h-9 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs font-semibold text-white cursor-pointer shrink-0"
                  >
                    Lưu thẻ
                  </button>
                </div>
              </div>
            </div>

            {/* Marked Highlight Ranges */}
            <div className="pt-3 border-t border-white/[0.08] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                  <Scissors className="w-3.5 h-3.5 text-[#E4B872]" />
                  <span>Đoạn nổi bật ưu tiên lấy trước</span>
                </span>
                <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                  Tổng {formatDurationLabel(selectedAsset.duration)}
                </span>
              </div>

              <div className="grid grid-cols-12 gap-1.5">
                <input
                  type="number"
                  min={0}
                  step={0.5}
                  value={rangeStartDraft}
                  onChange={(e) => setRangeStartDraft(e.target.value)}
                  placeholder="Từ (s)"
                  title="Bắt đầu (giây)"
                  className="col-span-3 h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
                <input
                  type="number"
                  min={0.5}
                  step={0.5}
                  value={rangeEndDraft}
                  onChange={(e) => setRangeEndDraft(e.target.value)}
                  placeholder="Đến (s)"
                  title="Kết thúc (giây)"
                  className="col-span-3 h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
                />
                <input
                  type="text"
                  value={rangeLabelDraft}
                  onChange={(e) => setRangeLabelDraft(e.target.value)}
                  placeholder="Nhãn đoạn..."
                  className="col-span-4 h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => void handleAddMarkedRange()}
                  className="col-span-2 h-8 rounded bg-[#D4A359] hover:bg-[#E2B874] text-xs font-semibold text-[#0B0C0E] inline-flex items-center justify-center cursor-pointer"
                  title="Thêm đoạn ưu tiên"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>

              {selectedAsset.markedRanges.length > 0 ? (
                <div className="space-y-1.5">
                  {selectedAsset.markedRanges.map((mr) => (
                    <div
                      key={mr.id}
                      className="px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between text-xs"
                    >
                      <div className="min-w-0 truncate">
                        <span className="font-mono-tabular text-[#E4B872]">
                          {mr.startSec.toFixed(1)}s → {mr.endSec.toFixed(1)}s
                        </span>
                        <span className="mx-1.5 text-[#6B7280]">·</span>
                        <span className="text-[#E5E7EB]">{mr.label}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRemoveMarkedRange(mr.id)}
                        className="p-1 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-[#9CA3AF]">
                  Chưa đánh dấu đoạn ưu tiên. Nếu để trống, bộ lập kế hoạch sẽ tự chọn đoạn khung hình sạch nhất.
                </p>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Google Drive Modal */}
      {showDriveModal && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setShowDriveModal(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-[#13161C] border border-white/[0.12] p-4 space-y-3 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 font-semibold text-sm text-white">
                <Cloud className="w-4 h-4 text-[#E4B872]" />
                <span>
                  Nhập video Drive vào nhóm{' '}
                  {(activeGroup === 'all' ? uploadTargetGroup : activeGroup).toUpperCase()}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowDriveModal(false)}
                className="p-1 text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!driveServerReady && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px]">
                Chưa cấu hình GOOGLE_DRIVE_API_KEY trong Secrets của ứng dụng.
              </div>
            )}
            {driveError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-200 text-[11px]">
                {driveError}
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={driveFolderUrl}
                onChange={(e) => setDriveFolderUrl(e.target.value)}
                placeholder="Dán link hoặc ID thư mục Google Drive công khai..."
                className="flex-1 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
              />
              <button
                type="button"
                disabled={!driveServerReady || !driveFolderUrl.trim() || driveLoading}
                onClick={async () => {
                  setDriveLoading(true);
                  setDriveError(null);
                  try {
                    const folder = await resolvePublicDriveFolder(driveFolderUrl);
                    await handleImportDriveFolder(folder);
                  } catch (err) {
                    setDriveError(
                      err instanceof Error ? err.message : 'Không mở được thư mục Drive này.'
                    );
                    setDriveLoading(false);
                  }
                }}
                className="h-9 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-semibold text-[#0B0C0E] cursor-pointer shrink-0"
              >
                Tải từ link
              </button>
            </div>

            {defaultDriveRootId && (
              <div className="space-y-2">
                {driveFolderStack.length > 0 && (
                  <div className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                    <button
                      type="button"
                      onClick={() => {
                        setDriveFolderStack([]);
                        void loadDriveSubfolders(defaultDriveRootId);
                      }}
                      className="text-[#E4B872] hover:underline cursor-pointer"
                    >
                      Thư mục gốc
                    </button>
                    {driveFolderStack.map((b, i) => (
                      <React.Fragment key={b.id}>
                        <span>/</span>
                        <button
                          type="button"
                          onClick={() => {
                            const next = driveFolderStack.slice(0, i + 1);
                            setDriveFolderStack(next);
                            void loadDriveSubfolders(b.id);
                          }}
                          className="text-white hover:text-[#E4B872] cursor-pointer"
                        >
                          {b.name}
                        </button>
                      </React.Fragment>
                    ))}
                  </div>
                )}

                <div className="max-h-60 overflow-y-auto space-y-1.5 pr-1">
                  {driveLoading ? (
                    <div className="py-6 flex items-center justify-center gap-2 text-[#9CA3AF]">
                      <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
                      <span>Đang tải thư mục Drive...</span>
                    </div>
                  ) : driveFolders.length === 0 ? (
                    <div className="py-5 text-center text-[#9CA3AF]">
                      Không có thư mục con. Hãy dán link thư mục Drive công khai ở trên.
                    </div>
                  ) : (
                    driveFolders.map((folder) => (
                      <div
                        key={folder.id}
                        className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setDriveFolderStack((prev) => [
                              ...prev,
                              { id: folder.id, name: folder.name },
                            ]);
                            void loadDriveSubfolders(folder.id);
                          }}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer hover:text-[#E4B872]"
                        >
                          <FolderOpen className="w-4 h-4 text-[#E4B872] shrink-0" />
                          <span className="truncate font-medium">{folder.name}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleImportDriveFolder(folder)}
                          className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-semibold text-[11px] cursor-pointer shrink-0"
                        >
                          Nạp folder
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
