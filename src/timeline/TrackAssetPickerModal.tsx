import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Cloud,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Lock,
  Music,
  Pause,
  Play,
  Plus,
  Search,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { MediaAsset } from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleTemplateAccessConfig,
  resolveBrandAssetFolderId,
} from '../types/template';
import {
  listBrandAssetsFromDb,
  listBrandLogosFromDb,
  subscribeBrandAssetsChange,
} from '../project-manager/indexedDbStorage';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import {
  RESOURCE_SCOPE_META,
  ResourcePermissionCheckResult,
  evaluateBrandAssetAccess,
} from '../utils/fontAccessControl';
import { brandAssetToMediaAsset } from '../template-studio/templateEngine';
import { brandLogoToMediaAsset } from '../template-studio/sharedIntroOutroDefaults';
import { formatFileSize, formatTimecode } from '../utils/timecode';

export type AssetBackedTrackId =
  | 'track_overlay'
  | 'track_overlay_fx'
  | 'track_sound'
  | 'track_audio';

interface TrackAssetPickerModalProps {
  isOpen: boolean;
  targetTrackId: AssetBackedTrackId | null;
  playheadTime: number;
  replacingClipName?: string | null;
  onClose: () => void;
  onSelectMediaAsset: (asset: MediaAsset, targetTrackId: AssetBackedTrackId) => void;
  onOpenAssetsManager?: () => void;
  onOpenOverlayInsert?: () => void;
  onOpenOverlayLocalDevice?: () => void;
  onOpenOverlayDrive?: () => void;
}

interface ResolvedAssetCandidate {
  key: string;
  name: string;
  folderId: string;
  categoryLabel: string;
  mediaType: 'image' | 'video' | 'audio';
  extension: string;
  size: number;
  duration?: number;
  width?: number;
  height?: number;
  objectUrl: string;
  isPrimaryMatch: boolean;
  access: ResourcePermissionCheckResult;
  toMediaAsset: () => MediaAsset;
}

const TRACK_CONFIG: Record<
  AssetBackedTrackId,
  {
    title: string;
    subtitle: string;
    primaryTabLabel: string;
    allTabLabel: string;
    emptyTitle: string;
    emptyHint: string;
  }
> = {
  track_overlay: {
    title: 'Chọn PNG / Logo từ Assets ứng dụng',
    subtitle: 'Chèn vào track Logo tại vị trí Playhead',
    primaryTabLabel: 'Logo & PNG',
    allTabLabel: 'Tất cả hình ảnh Assets',
    emptyTitle: 'Chưa có tệp PNG / Logo nào trong kho Assets',
    emptyHint:
      'Hãy tải logo PNG/SVG vào Kho Brand Assets (mục Quản trị Template) hoặc Brand Kit để sử dụng trực tiếp trên track Logo.',
  },
  track_overlay_fx: {
    title: 'Chọn Overlay (MP4, MOV, PNG, JPG & Mẫu Title)',
    subtitle: 'Chèn video MP4/MOV, ảnh JPG/PNG hoặc mẫu Title/Motion vào track Overlay',
    primaryTabLabel: 'Overlay (MP4/MOV/PNG/JPG)',
    allTabLabel: 'Tất cả Video / Ảnh Assets',
    emptyTitle: 'Chưa có tệp Overlay trong kho Assets',
    emptyHint:
      'Bạn có thể dùng Insert (Kho mẫu Title), Open (Lấy từ máy) hoặc G-Drive (Google Drive) ngay bên trên.',
  },
  track_sound: {
    title: 'Chọn hiệu ứng âm thanh (SFX) từ Assets',
    subtitle: 'Chèn hiệu ứng âm thanh ngắn vào track Sound tại Playhead',
    primaryTabLabel: 'SFX (Sound)',
    allTabLabel: 'Tất cả âm thanh Assets',
    emptyTitle: 'Chưa có tệp SFX nào trong thư mục Sound',
    emptyHint:
      'Hãy tải tệp âm thanh hiệu ứng (.mp3, .wav) vào thư mục Sound của Kho Brand Assets.',
  },
  track_audio: {
    title: 'Chọn nhạc nền (MP3) từ Assets ứng dụng',
    subtitle: 'Chèn nhạc nền MP3 / WAV vào track Music',
    primaryTabLabel: 'Nhạc nền MP3',
    allTabLabel: 'Tất cả âm thanh Assets',
    emptyTitle: 'Chưa có bản nhạc MP3 nào trong thư mục Music',
    emptyHint:
      'Hãy tải nhạc nền MP3/WAV vào thư mục Music của Kho Brand Assets để dùng cho các dự án.',
  },
};

function getFileExt(name: string): string {
  const parts = name.split('.');
  if (parts.length < 2) return '';
  return (parts.pop() || '').toUpperCase();
}

export const TrackAssetPickerModal: React.FC<TrackAssetPickerModalProps> = ({
  isOpen,
  targetTrackId,
  playheadTime,
  replacingClipName = null,
  onClose,
  onSelectMediaAsset,
  onOpenAssetsManager,
  onOpenOverlayInsert,
  onOpenOverlayLocalDevice,
  onOpenOverlayDrive,
}) => {
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [brandLogos, setBrandLogos] = useState<BrandLogoAsset[]>([]);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [sessionInfo, setSessionInfo] = useState(() => getStudioSessionInfo());
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [scopeTab, setScopeTab] = useState<'primary' | 'all'>('primary');
  const [previewPlayingKey, setPreviewPlayingKey] = useState<string | null>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setSessionInfo(getStudioSessionInfo());
    return subscribeStudioSession((next) => setSessionInfo(next));
  }, []);

  useEffect(() => {
    let active = true;
    repoGetTitleTemplateAccessConfig()
      .then((cfg) => {
        if (active) setAccessConfig(cfg);
      })
      .catch(() => {});
    const unsub = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active) setAccessConfig(cfg);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [isOpen]);

  const stopAudioPreview = () => {
    if (audioPreviewRef.current) {
      audioPreviewRef.current.pause();
      audioPreviewRef.current.src = '';
    }
    setPreviewPlayingKey(null);
  };

  useEffect(() => {
    if (!isOpen || !targetTrackId) {
      stopAudioPreview();
      return;
    }
    setSearch('');
    setPermissionNotice(null);
    setScopeTab('primary');
    setIsLoading(true);
    let active = true;

    const loadAssets = () => {
      Promise.all([
        listBrandAssetsFromDb().catch(() => [] as BrandAssetItem[]),
        targetTrackId === 'track_overlay'
          ? listBrandLogosFromDb().catch(() => [] as BrandLogoAsset[])
          : Promise.resolve([] as BrandLogoAsset[]),
      ])
        .then(([assets, logos]) => {
          if (!active) return;
          setBrandAssets(assets);
          setBrandLogos(logos);
        })
        .finally(() => {
          if (active) setIsLoading(false);
        });
    };

    loadAssets();
    const unsubAssets = subscribeBrandAssetsChange(loadAssets);

    return () => {
      active = false;
      unsubAssets();
      stopAudioPreview();
    };
  }, [isOpen, targetTrackId]);

  const candidates = useMemo((): ResolvedAssetCandidate[] => {
    if (!targetTrackId) return [];
    const list: ResolvedAssetCandidate[] = [];

    if (targetTrackId === 'track_overlay') {
      for (const logo of brandLogos) {
        list.push({
          key: `logo_${logo.id}`,
          name: logo.name,
          folderId: 'folder_logo',
          categoryLabel: 'Logo thương hiệu',
          mediaType: 'image',
          extension: getFileExt(logo.name) || 'PNG',
          size: logo.size,
          width: logo.width,
          height: logo.height,
          objectUrl: logo.objectUrl,
          isPrimaryMatch: true,
          access: { allowed: true, rule: { scope: 'all' } },
          toMediaAsset: () => brandLogoToMediaAsset(logo),
        });
      }
    }

    for (const item of brandAssets) {
      if (item.mediaType === 'font') continue;
      const folderId = resolveBrandAssetFolderId(item);
      const ext = getFileExt(item.name);
      const access = evaluateBrandAssetAccess(item, accessConfig, sessionInfo);

      if (targetTrackId === 'track_overlay') {
        if (item.mediaType !== 'image') continue;
        const isPrimary =
          folderId === 'folder_logo' ||
          item.category === 'company_logo' ||
          item.category === 'light_dark_logo' ||
          item.category === 'watermark' ||
          item.category === 'svg_vector';
        list.push({
          key: `ba_${item.id}`,
          name: item.name,
          folderId,
          categoryLabel: isPrimary ? 'Logo / PNG' : 'Hình ảnh Assets',
          mediaType: 'image',
          extension: ext || 'PNG',
          size: item.size,
          width: item.width,
          height: item.height,
          objectUrl: item.objectUrl,
          isPrimaryMatch: isPrimary,
          access,
          toMediaAsset: () => brandAssetToMediaAsset(item),
        });
      } else if (targetTrackId === 'track_overlay_fx') {
        if (item.mediaType !== 'video' && item.mediaType !== 'image') continue;
        const isMovOrOverlay =
          folderId === 'folder_graphic' ||
          folderId === 'folder_picture' ||
          item.category === 'overlay_frame' ||
          item.category === 'background_media' ||
          ext === 'MOV' ||
          ext === 'MP4' ||
          ext === 'PNG' ||
          ext === 'JPG' ||
          ext === 'JPEG' ||
          (item.mediaType === 'video' &&
            folderId !== 'folder_intro' &&
            folderId !== 'folder_outro');
        list.push({
          key: `ba_${item.id}`,
          name: item.name,
          folderId,
          categoryLabel:
            item.mediaType === 'video' ? 'MP4 / MOV Overlay' : 'Ảnh Overlay (PNG/JPG)',
          mediaType: item.mediaType,
          extension: ext || (item.mediaType === 'video' ? 'MP4' : 'PNG'),
          size: item.size,
          duration: item.duration,
          width: item.width,
          height: item.height,
          objectUrl: item.objectUrl,
          isPrimaryMatch: isMovOrOverlay,
          access,
          toMediaAsset: () => brandAssetToMediaAsset(item),
        });
      } else if (targetTrackId === 'track_sound') {
        if (item.mediaType !== 'audio') continue;
        const isSfx = folderId === 'folder_sound' || item.category === 'sound_sfx';
        list.push({
          key: `ba_${item.id}`,
          name: item.name,
          folderId,
          categoryLabel: isSfx ? 'SFX · Hiệu ứng âm thanh' : 'Âm thanh Assets',
          mediaType: 'audio',
          extension: ext || 'MP3',
          size: item.size,
          duration: item.duration,
          objectUrl: item.objectUrl,
          isPrimaryMatch: isSfx,
          access,
          toMediaAsset: () => brandAssetToMediaAsset(item),
        });
      } else if (targetTrackId === 'track_audio') {
        if (item.mediaType !== 'audio') continue;
        const isMusic = folderId === 'folder_music' || item.category === 'music_bgm';
        list.push({
          key: `ba_${item.id}`,
          name: item.name,
          folderId,
          categoryLabel: isMusic ? 'MP3 · Nhạc nền' : 'Âm thanh Assets',
          mediaType: 'audio',
          extension: ext || 'MP3',
          size: item.size,
          duration: item.duration,
          objectUrl: item.objectUrl,
          isPrimaryMatch: isMusic,
          access,
          toMediaAsset: () => brandAssetToMediaAsset(item),
        });
      }
    }

    if (!sessionInfo.isAdmin) {
      list.sort((a, b) => Number(b.access.allowed) - Number(a.access.allowed));
    }

    return list;
  }, [targetTrackId, brandAssets, brandLogos, accessConfig, sessionInfo]);

  const primaryCount = useMemo(
    () => candidates.filter((c) => c.isPrimaryMatch).length,
    [candidates]
  );

  const visibleCandidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates.filter((item) => {
      if (scopeTab === 'primary' && !item.isPrimaryMatch) return false;
      if (q && !item.name.toLowerCase().includes(q) && !item.categoryLabel.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [candidates, scopeTab, search]);

  if (!isOpen || !targetTrackId) return null;

  const meta = TRACK_CONFIG[targetTrackId];

  const handleToggleAudioPreview = (item: ResolvedAssetCandidate, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item.access.allowed) {
      setPermissionNotice(
        item.access.reason || 'Tệp này đang bị giới hạn quyền sử dụng.'
      );
      return;
    }
    if (!audioPreviewRef.current) {
      audioPreviewRef.current = new Audio();
      audioPreviewRef.current.onended = () => setPreviewPlayingKey(null);
    }
    const audio = audioPreviewRef.current;
    if (previewPlayingKey === item.key) {
      audio.pause();
      setPreviewPlayingKey(null);
      return;
    }
    audio.src = item.objectUrl;
    audio.currentTime = 0;
    audio.play().catch(() => {});
    setPreviewPlayingKey(item.key);
  };

  const handlePick = (item: ResolvedAssetCandidate) => {
    if (!item.access.allowed) {
      setPermissionNotice(
        item.access.reason || 'Tài nguyên này đang giới hạn quyền sử dụng.'
      );
      return;
    }
    setPermissionNotice(null);
    stopAudioPreview();
    const mediaAsset = item.toMediaAsset();
    onSelectMediaAsset(mediaAsset, targetTrackId);
    onClose();
  };

  const renderTrackBadgeIcon = () => {
    switch (targetTrackId) {
      case 'track_overlay':
        return <Award className="w-4 h-4 text-[#D4A359]" />;
      case 'track_overlay_fx':
        return <Layers className="w-4 h-4 text-amber-300" />;
      case 'track_sound':
        return <Volume2 className="w-4 h-4 text-teal-300" />;
      case 'track_audio':
        return <Music className="w-4 h-4 text-emerald-300" />;
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={() => {
        stopAudioPreview();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-[#14161B] border border-white/15 rounded-t-2xl sm:rounded-2xl shadow-2xl flex flex-col max-h-[88vh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#1E222B] border border-white/10 flex items-center justify-center shrink-0 mt-0.5">
              {renderTrackBadgeIcon()}
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-[#F5F5F7] truncate">
                {replacingClipName
                  ? `Thay thế "${replacingClipName}"`
                  : meta.title}
              </h3>
              <p className="text-xs text-[#9CA3AF] mt-0.5 truncate">
                {replacingClipName
                  ? `Chọn ${meta.primaryTabLabel} mới từ thư viện Assets để thay thế trực tiếp`
                  : `${meta.subtitle} · Playhead ${formatTimecode(playheadTime, false)}`}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              stopAudioPreview();
              onClose();
            }}
            aria-label="Đóng"
            className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Overlay Quick Sources (Insert / Open / G-Drive) */}
        {targetTrackId === 'track_overlay_fx' &&
          !replacingClipName &&
          (onOpenOverlayInsert || onOpenOverlayLocalDevice || onOpenOverlayDrive) && (
            <div className="px-4 py-2 border-b border-white/10 bg-[#101217] flex flex-wrap items-center gap-2 shrink-0">
              {onOpenOverlayInsert && (
                <button
                  type="button"
                  onClick={() => {
                    stopAudioPreview();
                    onClose();
                    onOpenOverlayInsert();
                  }}
                  className="h-8 px-2.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-xs font-semibold text-[#F4DDA8] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <LayoutTemplate className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Insert (Mẫu Title / Lower-Third)</span>
                </button>
              )}
              {onOpenOverlayLocalDevice && (
                <button
                  type="button"
                  onClick={() => {
                    stopAudioPreview();
                    onClose();
                    onOpenOverlayLocalDevice();
                  }}
                  className="h-8 px-2.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-xs font-semibold text-sky-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-300" />
                  <span>Open (Từ máy)</span>
                </button>
              )}
              {onOpenOverlayDrive && (
                <button
                  type="button"
                  onClick={() => {
                    stopAudioPreview();
                    onClose();
                    onOpenOverlayDrive();
                  }}
                  className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-xs font-semibold text-emerald-200 flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Cloud className="w-3.5 h-3.5 text-emerald-300" />
                  <span>G-Drive</span>
                </button>
              )}
            </div>
          )}

        {/* Search & Filter Bar */}
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#111317] flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên tệp trong Assets ứng dụng..."
              className="w-full min-h-[38px] bg-[#181B22] border border-white/10 focus:border-[#D4A359] rounded-lg pl-8 pr-3 text-xs text-[#F5F5F7] placeholder:text-[#6B7280] outline-none"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-[#181B22] border border-white/10 rounded-lg shrink-0">
            <button
              type="button"
              onClick={() => setScopeTab('primary')}
              className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                scopeTab === 'primary'
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              {meta.primaryTabLabel} ({primaryCount})
            </button>
            <button
              type="button"
              onClick={() => setScopeTab('all')}
              className={`min-h-[30px] px-2.5 py-1 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                scopeTab === 'all'
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              {meta.allTabLabel} ({candidates.length})
            </button>
          </div>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-3">
          {permissionNotice && (
            <div className="px-3 py-2 rounded-xl bg-amber-500/15 border border-amber-400/35 text-xs text-amber-200 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 shrink-0" />
              <span>{permissionNotice}</span>
            </div>
          )}
          {isLoading ? (
            <div className="space-y-2.5">
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-16 rounded-xl bg-[#1A1D24] border border-white/5 animate-pulse"
                />
              ))}
            </div>
          ) : visibleCandidates.length === 0 ? (
            <div className="py-10 px-4 text-center flex flex-col items-center justify-center">
              <div className="w-12 h-12 rounded-xl bg-[#1B1E25] border border-white/10 flex items-center justify-center mb-3">
                <FolderOpen className="w-5 h-5 text-[#D4A359]" />
              </div>
              <p className="text-sm font-semibold text-[#F5F5F7]">
                {search.trim()
                  ? 'Không tìm thấy tệp phù hợp trong Assets'
                  : meta.emptyTitle}
              </p>
              <p className="text-xs text-[#9CA3AF] mt-1.5 max-w-md leading-relaxed">
                {meta.emptyHint}
              </p>
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {scopeTab === 'primary' && candidates.length > primaryCount && (
                  <button
                    type="button"
                    onClick={() => setScopeTab('all')}
                    className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#1E222B] hover:bg-[#282D38] border border-white/10 text-xs font-medium text-[#F5F5F7] cursor-pointer whitespace-nowrap"
                  >
                    Xem tất cả trong Assets ({candidates.length})
                  </button>
                )}
                {onOpenAssetsManager && (
                  <button
                    type="button"
                    onClick={() => {
                      stopAudioPreview();
                      onClose();
                      onOpenAssetsManager();
                    }}
                    className="min-h-[38px] px-3.5 py-2 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-semibold text-[#0B0C0E] cursor-pointer whitespace-nowrap"
                  >
                    Mở Kho Brand Assets để tải lên
                  </button>
                )}
              </div>
            </div>
          ) : targetTrackId === 'track_sound' || targetTrackId === 'track_audio' ? (
            <div className="space-y-2">
              {visibleCandidates.map((item) => {
                const isAudioPlaying = previewPlayingKey === item.key;
                const locked = !item.access.allowed;
                const scopeLabel = RESOURCE_SCOPE_META[item.access.rule.scope].shortLabel;
                return (
                  <div
                    key={item.key}
                    onClick={() => handlePick(item)}
                    className={`group flex items-center justify-between gap-3 p-2.5 rounded-xl border transition-colors ${
                      locked
                        ? 'bg-[#14161B] border-white/8 opacity-65 cursor-not-allowed'
                        : 'bg-[#181B22] hover:bg-[#1E222B] border-white/10 hover:border-[#D4A359]/50 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={(e) => handleToggleAudioPreview(item, e)}
                        title={
                          locked
                            ? item.access.reason
                            : isAudioPlaying
                            ? 'Dừng nghe thử'
                            : 'Nghe thử'
                        }
                        aria-label={isAudioPlaying ? 'Dừng nghe thử' : 'Nghe thử'}
                        className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                          locked
                            ? 'bg-[#111317] border border-white/10 text-[#6B7280]'
                            : isAudioPlaying
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#111317] border border-white/10 text-[#D4A359] hover:bg-[#252A34]'
                        }`}
                      >
                        {locked ? (
                          <Lock className="w-4 h-4" />
                        ) : isAudioPlaying ? (
                          <Pause className="w-4 h-4 fill-current" />
                        ) : (
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        )}
                      </button>

                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] mt-0.5 flex items-center gap-1.5 font-mono-tabular truncate">
                          <span>{item.extension}</span>
                          {typeof item.duration === 'number' && item.duration > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{item.duration.toFixed(1)}s</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{formatFileSize(item.size)}</span>
                          {locked && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className={RESOURCE_SCOPE_META[item.access.rule.scope].toneClass}>
                                {scopeLabel}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {locked ? (
                      <span className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-xs font-medium text-[#9CA3AF] flex items-center gap-1 shrink-0 whitespace-nowrap">
                        <Lock className="w-3.5 h-3.5" />
                        <span>Đã khóa</span>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePick(item);
                        }}
                        className="min-h-[36px] px-3 py-1.5 rounded-lg bg-[#D4A359]/15 group-hover:bg-[#D4A359] border border-[#D4A359]/35 text-xs font-semibold text-[#E8C587] group-hover:text-[#0B0C0E] flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{replacingClipName ? 'Thay thế' : 'Chèn'}</span>
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {visibleCandidates.map((item) => {
                const locked = !item.access.allowed;
                const scopeLabel = RESOURCE_SCOPE_META[item.access.rule.scope].shortLabel;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handlePick(item)}
                    className={`group text-left rounded-xl border overflow-hidden transition-colors flex flex-col ${
                      locked
                        ? 'bg-[#14161B] border-white/8 opacity-65 cursor-not-allowed'
                        : 'bg-[#181B22] hover:bg-[#1E222B] border-white/10 hover:border-[#D4A359]/60 cursor-pointer'
                    }`}
                  >
                    <div className="aspect-video w-full bg-[#0D0E12] relative flex items-center justify-center overflow-hidden border-b border-white/8">
                      {item.mediaType === 'video' ? (
                        <video
                          src={item.objectUrl}
                          muted
                          playsInline
                          loop
                          autoPlay={!locked}
                          className="w-full h-full object-contain"
                        />
                      ) : item.objectUrl ? (
                        <img
                          src={item.objectUrl}
                          alt={item.name}
                          className="w-full h-full object-contain p-2"
                        />
                      ) : (
                        <ImageIcon className="w-6 h-6 text-[#6B7280]" />
                      )}

                      {locked ? (
                        <div className="absolute inset-0 bg-black/55 flex items-center justify-center">
                          <span className="px-2.5 py-1 rounded-lg bg-[#14161B] border border-white/15 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1 shadow">
                            <Lock className="w-3 h-3 text-[#D4A359]" />
                            <span>{scopeLabel}</span>
                          </span>
                        </div>
                      ) : (
                        <div className="absolute inset-0 bg-black/45 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                          <span className="px-2.5 py-1 rounded-lg bg-[#D4A359] text-[11px] font-semibold text-[#0B0C0E] flex items-center gap-1 shadow">
                            <Check className="w-3 h-3" />
                            <span>{replacingClipName ? 'Chọn thay thế' : 'Chèn vào Track'}</span>
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-2.5 min-w-0">
                      <div className="text-xs font-semibold text-[#F5F5F7] truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] mt-0.5 flex items-center gap-1.5 font-mono-tabular truncate">
                        <span>{item.extension}</span>
                        {item.width && item.height ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>
                              {item.width}×{item.height}
                            </span>
                          </>
                        ) : item.duration ? (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{item.duration.toFixed(1)}s</span>
                          </>
                        ) : null}
                        {locked && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className={RESOURCE_SCOPE_META[item.access.rule.scope].toneClass}>
                              {scopeLabel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 border-t border-white/10 bg-[#111317] flex items-center justify-between gap-3 text-[11px] text-[#9CA3AF] shrink-0">
          <div className="flex items-center gap-1.5 min-w-0 truncate">
            <Film className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
            <span className="truncate">
              Nguồn: Thư viện Assets ứng dụng (chỉ lớp Video mới lấy từ thiết bị)
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              stopAudioPreview();
              onClose();
            }}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-[#1E222B] hover:bg-[#282D38] text-xs text-[#E5E7EB] cursor-pointer shrink-0"
          >
            Đóng
          </button>
        </div>
      </div>
    </div>
  );
};
