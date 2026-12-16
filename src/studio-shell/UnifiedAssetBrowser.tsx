import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Cloud,
  Eye,
  Film,
  FolderKanban,
  Image as ImageIcon,
  Layers,
  Music,
  Palette,
  Pause,
  Play,
  Plus,
  Search,
  Shapes,
  Sparkles,
  Square,
  Type,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { renderLutThumbnailDataUrl } from '../color-engine/lutPresets';
import {
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../music-sync/batchRhythmEngine';
import { formatDurationMMSS } from '../music-sync/smartMusicTrim';
import { MiniTitleTemplateCanvas } from '../template-studio/simple-editor/MiniTitleTemplateCanvas';
import { AspectRatio, MediaAsset } from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  TitleDesignTemplate,
} from '../types/template';
import { LiveUniversalPreviewCanvas } from '../unified-motion/editor/UnifiedTemplateBrowserModal';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import { SHAPE_PRESETS, ShapePresetTemplate } from '../utils/shapeGenerator';
import { StudioDragAssetPayload } from './CanvasCenterStage';
import { aspectRatioToMotionRatio } from './clipBuilderHelpers';

export type AssetBrowserTabId =
  | 'project'
  | 'media'
  | 'title'
  | 'motion'
  | 'mov'
  | 'logo'
  | 'music'
  | 'lut'
  | 'fx';

export interface UnifiedMediaBrowserItem {
  id: string;
  name: string;
  type: 'video' | 'image';
  duration: number;
  thumbnailUrl?: string;
  groupLabel?: string;
  selected?: boolean;
  subtitle?: string;
}

export interface BackgroundPresetItem {
  id: string;
  label: string;
  color: string;
  accent?: string;
}

export const STUDIO_BACKGROUND_PRESETS: BackgroundPresetItem[] = [
  { id: 'bg_obsidian', label: 'Đen Obsidian', color: '#0B0C0E' },
  { id: 'bg_charcoal', label: 'Xám Studio', color: '#1A1D26' },
  { id: 'bg_navy', label: 'Xanh Navy', color: '#0F1B33' },
  { id: 'bg_warm_wood', label: 'Nâu Gỗ Ấm', color: '#2B1F16', accent: '#D4A359' },
  { id: 'bg_gold_cream', label: 'Kem Thương Hiệu', color: '#F2EBE0', accent: '#B88940' },
  { id: 'bg_white', label: 'Trắng Sạch', color: '#FFFFFF' },
];

interface UnifiedAssetBrowserProps {
  activeTab: AssetBrowserTabId;
  onChangeTab: (tab: AssetBrowserTabId) => void;
  aspectRatio: AspectRatio;
  /** Custom content inside "Project" tab */
  projectTabContent?: React.ReactNode;
  /** Media Library / Footage items */
  mediaItems?: UnifiedMediaBrowserItem[];
  mediaGroupOptions?: Array<{ id: string; label: string }>;
  activeMediaGroup?: string;
  onChangeMediaGroup?: (group: string) => void;
  onSelectOrAddMedia?: (item: UnifiedMediaBrowserItem) => void;
  onUploadMedia?: () => void;
  /** Canonical Title Templates */
  titleTemplates: TitleDesignTemplate[];
  activeTitleTemplateId?: string;
  onAddTitleTemplate?: (tpl: TitleDesignTemplate) => void;
  /** Canonical Motion Title Templates (falls back to unified repo subscription) */
  onAddMotionTemplate?: (tpl: UniversalMotionTemplate) => void;
  /** Canonical MOV / Overlay Library */
  overlayPool: BatchOverlayOption[];
  activeOverlayChoiceId?: string;
  onAddOverlayOption?: (opt: BatchOverlayOption) => void;
  onUploadOverlay?: () => void;
  onOpenOverlayDrive?: () => void;
  /** Canonical Logo & Brand Assets */
  brandLogos: BrandLogoAsset[];
  brandAssets?: BrandAssetItem[];
  onAddLogo?: (logo: BrandLogoAsset) => void;
  onAddBrandAsset?: (item: BrandAssetItem) => void;
  /** Canonical Music Library */
  musicPool: BatchMusicOption[];
  activeMusicChoiceId?: string;
  onSelectMusicOption?: (opt: BatchMusicOption) => void;
  onUploadMusic?: () => void;
  onOpenMusicDrive?: () => void;
  /** Canonical LUT / Color Presets */
  lutPool: BatchLutOption[];
  activeLutChoiceId?: string;
  onSelectLutOption?: (opt: BatchLutOption) => void;
  onUploadLut?: () => void;
  onOpenLutDrive?: () => void;
  /** Shapes, Backgrounds, Transitions */
  onAddShape?: (preset: ShapePresetTemplate) => void;
  onAddBackground?: (bg: BackgroundPresetItem) => void;
  transitionContent?: React.ReactNode;
  /** Optional raw MediaAsset lookup for quick preview */
  sampleThumbImg?: HTMLImageElement | null;
  hiddenTabs?: AssetBrowserTabId[];
}

const TAB_ITEMS: Array<{
  id: AssetBrowserTabId;
  label: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'project', label: 'Dự án', title: 'Dự án & Cấu hình nhanh', icon: FolderKanban },
  { id: 'media', label: 'Media', title: 'Kho Video & Hình ảnh nguồn', icon: Film },
  { id: 'title', label: 'Title', title: 'Mẫu Title & Lower-Third', icon: Type },
  { id: 'motion', label: 'Motion', title: 'Mẫu Motion Title động', icon: Sparkles },
  { id: 'mov', label: 'MOV', title: 'Thư viện MOV & Overlay', icon: Layers },
  { id: 'logo', label: 'Logo', title: 'Logo & Tài sản thương hiệu', icon: Award },
  { id: 'music', label: 'Nhạc', title: 'Thư viện Nhạc nền', icon: Music },
  { id: 'lut', label: 'LUT', title: 'LUT màu & Preset', icon: Palette },
  { id: 'fx', label: 'Hiệu ứng', title: 'Hình khối, Nền & Chuyển cảnh', icon: Shapes },
];

function setDragPayload(e: React.DragEvent, payload: StudioDragAssetPayload) {
  e.dataTransfer.setData('application/x-studio-asset', JSON.stringify(payload));
  e.dataTransfer.effectAllowed = 'copy';
}

const UnifiedAssetBrowserInner: React.FC<UnifiedAssetBrowserProps> = ({
  activeTab,
  onChangeTab,
  aspectRatio,
  projectTabContent,
  mediaItems = [],
  mediaGroupOptions,
  activeMediaGroup = 'all',
  onChangeMediaGroup,
  onSelectOrAddMedia,
  onUploadMedia,
  titleTemplates,
  activeTitleTemplateId,
  onAddTitleTemplate,
  onAddMotionTemplate,
  overlayPool,
  activeOverlayChoiceId,
  onAddOverlayOption,
  onUploadOverlay,
  onOpenOverlayDrive,
  brandLogos,
  brandAssets = [],
  onAddLogo,
  onAddBrandAsset,
  musicPool,
  activeMusicChoiceId,
  onSelectMusicOption,
  onUploadMusic,
  onOpenMusicDrive,
  lutPool,
  activeLutChoiceId,
  onSelectLutOption,
  onUploadLut,
  onOpenLutDrive,
  onAddShape,
  onAddBackground,
  transitionContent,
  sampleThumbImg = null,
  hiddenTabs = [],
}) => {
  const [search, setSearch] = useState('');
  const [titleCategoryFilter, setTitleCategoryFilter] = useState<'all' | string>('all');
  const [motionCategoryFilter, setMotionCategoryFilter] = useState<'all' | string>('all');
  const [movFilter, setMovFilter] = useState<'all' | 'video' | 'image'>('all');
  const [fxSubTab, setFxSubTab] = useState<'shapes' | 'backgrounds' | 'transitions'>('shapes');

  const [universalTemplates, setUniversalTemplates] = useState<UniversalMotionTemplate[]>(() =>
    listAllUniversalTemplates(true)
  );

  // Quick Preview modal state
  const [quickPreviewTitle, setQuickPreviewTitle] = useState<TitleDesignTemplate | null>(null);
  const [quickPreviewMotion, setQuickPreviewMotion] = useState<UniversalMotionTemplate | null>(null);
  const [quickPreviewMov, setQuickPreviewMov] = useState<BatchOverlayOption | null>(null);

  // Music audition audio ref
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingAudioId, setPlayingAudioId] = useState<string | null>(null);

  useEffect(() => {
    setUniversalTemplates(listAllUniversalTemplates(true));
    return subscribeUniversalMotionRepo(() => {
      setUniversalTemplates(listAllUniversalTemplates(true));
    });
  }, []);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, []);

  const toggleAuditionMusic = (opt: BatchMusicOption) => {
    if (playingAudioId === opt.choiceId && audioRef.current) {
      audioRef.current.pause();
      setPlayingAudioId(null);
      return;
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const url = opt.mediaAsset.objectUrl;
    if (!url) return;
    const audio = new Audio(url);
    audio.volume = 0.7;
    audio.onended = () => setPlayingAudioId(null);
    audioRef.current = audio;
    void audio.play().catch(() => setPlayingAudioId(null));
    setPlayingAudioId(opt.choiceId);
  };

  const visibleTabs = useMemo(
    () => TAB_ITEMS.filter((t) => !hiddenTabs.includes(t.id)),
    [hiddenTabs]
  );

  const q = search.trim().toLowerCase();

  const filteredMedia = useMemo(() => {
    return mediaItems.filter((item) => {
      if (activeMediaGroup !== 'all' && item.groupLabel && item.groupLabel !== activeMediaGroup) {
        return false;
      }
      if (!q) return true;
      return item.name.toLowerCase().includes(q) || (item.subtitle || '').toLowerCase().includes(q);
    });
  }, [mediaItems, activeMediaGroup, q]);

  const titleCategories = useMemo(
    () => Array.from(new Set(titleTemplates.filter((t) => t.enabled).map((t) => t.category))),
    [titleTemplates]
  );

  const filteredTitleTemplates = useMemo(() => {
    return titleTemplates.filter((t) => {
      if (!t.enabled) return false;
      if (titleCategoryFilter !== 'all' && t.category !== titleCategoryFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q) ||
        t.textConfig.text.toLowerCase().includes(q)
      );
    });
  }, [titleTemplates, titleCategoryFilter, q]);

  const motionCategories = useMemo(
    () => Array.from(new Set(universalTemplates.map((t) => t.metadata.category))),
    [universalTemplates]
  );

  const filteredMotionTemplates = useMemo(() => {
    return universalTemplates.filter((t) => {
      if (motionCategoryFilter !== 'all' && t.metadata.category !== motionCategoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.metadata.name.toLowerCase().includes(q) ||
        t.metadata.category.toLowerCase().includes(q) ||
        (t.metadata.tags || []).some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [universalTemplates, motionCategoryFilter, q]);

  const filteredOverlays = useMemo(() => {
    return overlayPool.filter((o) => {
      if (movFilter === 'video' && !o.isVideo) return false;
      if (movFilter === 'image' && o.isVideo) return false;
      if (!q) return true;
      return o.label.toLowerCase().includes(q);
    });
  }, [overlayPool, movFilter, q]);

  const filteredLogos = useMemo(() => {
    return brandLogos.filter((l) => !q || l.name.toLowerCase().includes(q));
  }, [brandLogos, q]);

  const filteredBrandAssets = useMemo(() => {
    return brandAssets.filter((b) => !q || b.name.toLowerCase().includes(q));
  }, [brandAssets, q]);

  const filteredMusic = useMemo(() => {
    return musicPool.filter((m) => !q || m.label.toLowerCase().includes(q));
  }, [musicPool, q]);

  const filteredLuts = useMemo(() => {
    return lutPool.filter((l) => !q || l.label.toLowerCase().includes(q));
  }, [lutPool, q]);

  const motionRatio = aspectRatioToMotionRatio(aspectRatio);

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden bg-[#101218]">
      {/* Vertical Compact Icon Rail */}
      <nav
        aria-label="Danh mục thư viện tài nguyên"
        className="w-[54px] shrink-0 border-r border-white/[0.08] bg-[#0D0F14] flex flex-col items-center py-1.5 gap-1 overflow-y-auto no-scrollbar"
      >
        {visibleTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => onChangeTab(t.id)}
              title={t.title}
              className={`w-[46px] py-1.5 px-1 rounded-md flex flex-col items-center justify-center gap-0.5 text-[9.5px] font-medium transition-colors cursor-pointer shrink-0 ${
                active
                  ? 'bg-[#D4A359]/18 text-[#E4B872] border border-[#D4A359]/45'
                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.05] border border-transparent'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate max-w-full leading-tight">{t.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Tab Body */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
        {activeTab !== 'project' && activeTab !== 'fx' && (
          <div className="p-2 border-b border-white/[0.06] shrink-0 space-y-1.5 bg-[#12151D]">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Tìm kiếm trong thư viện..."
                className="w-full h-7 pl-7 pr-6 rounded bg-[#0B0C0E] border border-white/[0.09] text-[11.5px] text-white placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]/60"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-[#6B7280] hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-2">
          {/* 1. PROJECT */}
          {activeTab === 'project' && (
            <div className="space-y-2.5">{projectTabContent}</div>
          )}

          {/* 2. MEDIA LIBRARY / FOOTAGE */}
          {activeTab === 'media' && (
            <>
              <div className="flex items-center justify-between gap-1.5">
                {mediaGroupOptions && onChangeMediaGroup ? (
                  <select
                    value={activeMediaGroup}
                    onChange={(e) => onChangeMediaGroup(e.target.value)}
                    className="flex-1 h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                  >
                    {mediaGroupOptions.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <span className="text-[11px] font-medium text-[#9CA3AF]">
                    {filteredMedia.length} tệp media
                  </span>
                )}
                {onUploadMedia && (
                  <button
                    type="button"
                    onClick={onUploadMedia}
                    title="Tải video / hình ảnh từ máy"
                    className="h-7 px-2 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-medium text-[#E4B872] inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <Upload className="w-3 h-3" />
                    <span>Thêm</span>
                  </button>
                )}
              </div>

              {filteredMedia.length === 0 ? (
                <div className="py-8 text-center text-[11px] text-[#9CA3AF] border border-dashed border-white/[0.08] rounded-lg">
                  Chưa có media phù hợp.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredMedia.map((item) => (
                    <div
                      key={item.id}
                      draggable
                      onDragStart={(e) =>
                        setDragPayload(e, { kind: 'media', id: item.id, label: item.name })
                      }
                      onClick={() => onSelectOrAddMedia?.(item)}
                      className={`p-1.5 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                        item.selected
                          ? 'bg-[#D4A359]/10 border-[#D4A359]/55'
                          : 'bg-[#14171F] border-white/[0.07] hover:border-white/[0.2]'
                      }`}
                    >
                      <div className="w-12 h-8 rounded bg-black/50 overflow-hidden shrink-0 flex items-center justify-center">
                        {item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt={item.name}
                            className="w-full h-full object-cover"
                          />
                        ) : item.type === 'video' ? (
                          <Film className="w-4 h-4 text-[#9CA3AF]" />
                        ) : (
                          <ImageIcon className="w-4 h-4 text-[#9CA3AF]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium text-[#F5F5F7] truncate">
                          {item.name}
                        </div>
                        <div className="text-[10px] font-mono-tabular text-[#9CA3AF] truncate">
                          {item.duration > 0 ? `${item.duration.toFixed(1)}s` : item.type}
                          {item.groupLabel ? ` · ${item.groupLabel.toUpperCase()}` : ''}
                          {item.subtitle ? ` · ${item.subtitle}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectOrAddMedia?.(item);
                        }}
                        title={item.selected ? 'Bỏ chọn / Đã thêm' : 'Thêm vào dự án'}
                        className={`w-6 h-6 rounded flex items-center justify-center shrink-0 cursor-pointer ${
                          item.selected
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'bg-white/[0.07] hover:bg-[#D4A359] text-white hover:text-[#0B0C0E]'
                        }`}
                      >
                        {item.selected ? (
                          <Check className="w-3.5 h-3.5" />
                        ) : (
                          <Plus className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* 3. TITLE TEMPLATES (CANONICAL) */}
          {activeTab === 'title' && (
            <>
              <div className="flex items-center gap-1.5">
                <select
                  value={titleCategoryFilter}
                  onChange={(e) => setTitleCategoryFilter(e.target.value)}
                  className="flex-1 h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                >
                  <option value="all">Tất cả nhóm Title ({titleTemplates.length})</option>
                  {titleCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 gap-2">
                {filteredTitleTemplates.map((tpl) => {
                  const isActive = activeTitleTemplateId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      draggable
                      onDragStart={(e) =>
                        setDragPayload(e, {
                          kind: 'title_template',
                          id: tpl.id,
                          label: tpl.name,
                        })
                      }
                      className={`rounded-lg border p-2 space-y-1.5 transition-colors ${
                        isActive
                          ? 'bg-[#D4A359]/10 border-[#D4A359]/60'
                          : 'bg-[#14171F] border-white/[0.08] hover:border-white/[0.2]'
                      }`}
                    >
                      <MiniTitleTemplateCanvas tpl={tpl} heightClass="h-[62px]" />
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-semibold text-[#F5F5F7] truncate">
                            {tpl.name}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            {tpl.category} · {(tpl.duration ?? 4.5).toFixed(1)}s
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setQuickPreviewTitle(tpl)}
                            title="Xem trước mẫu Title"
                            className="w-6 h-6 rounded bg-white/[0.06] hover:bg-white/[0.14] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onAddTitleTemplate?.(tpl)}
                            title="Thêm vào dự án (giữ nguyên cấu trúc chỉnh sửa)"
                            className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-[10.5px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                            <span>Thêm</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* 4. MOTION TITLE TEMPLATES (CANONICAL REPO) */}
          {activeTab === 'motion' && (
            <>
              <select
                value={motionCategoryFilter}
                onChange={(e) => setMotionCategoryFilter(e.target.value)}
                className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
              >
                <option value="all">
                  Tất cả Motion Title ({universalTemplates.length})
                </option>
                {motionCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-1 gap-2">
                {filteredMotionTemplates.slice(0, 60).map((tpl) => (
                  <div
                    key={tpl.metadata.id}
                    draggable
                    onDragStart={(e) =>
                      setDragPayload(e, {
                        kind: 'motion_title',
                        id: tpl.metadata.id,
                        label: tpl.metadata.name,
                      })
                    }
                    className="rounded-lg border border-white/[0.08] hover:border-white/[0.2] bg-[#14171F] p-2 space-y-1.5"
                  >
                    <div className="h-20 rounded bg-[#0B0C0E] overflow-hidden flex items-center justify-center">
                      <LiveUniversalPreviewCanvas
                        template={tpl}
                        aspectRatio={motionRatio}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-[#F5F5F7] truncate">
                          {tpl.metadata.name}
                        </div>
                        <div className="text-[10px] font-mono-tabular text-[#9CA3AF] truncate">
                          {tpl.metadata.category} · {(tpl.timing.totalDurationSec || tpl.composition.durationSec || 4.5).toFixed(1)}s
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setQuickPreviewMotion(tpl)}
                          title="Xem trước Motion Title"
                          className="w-6 h-6 rounded bg-white/[0.06] hover:bg-white/[0.14] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddMotionTemplate?.(tpl)}
                          title="Thêm Motion Title vào dự án"
                          className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-[10.5px] font-semibold inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Thêm</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {/* 5. MOV / OVERLAY LIBRARY */}
          {activeTab === 'mov' && (
            <>
              <div className="flex items-center gap-1">
                <select
                  value={movFilter}
                  onChange={(e) => setMovFilter(e.target.value as 'all' | 'video' | 'image')}
                  className="flex-1 h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                >
                  <option value="all">Tất cả MOV / Overlay ({overlayPool.length})</option>
                  <option value="video">Video MOV / WebM</option>
                  <option value="image">Ảnh PNG / Alpha</option>
                </select>
                {onUploadOverlay && (
                  <button
                    type="button"
                    onClick={onUploadOverlay}
                    title="Tải MOV / PNG từ máy"
                    className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E4B872] flex items-center justify-center cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                  </button>
                )}
                {onOpenOverlayDrive && (
                  <button
                    type="button"
                    onClick={onOpenOverlayDrive}
                    title="Chọn thư mục Google Drive"
                    className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E4B872] flex items-center justify-center cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {filteredOverlays.length === 0 ? (
                <div className="py-8 text-center text-[11px] text-[#9CA3AF] border border-dashed border-white/[0.08] rounded-lg">
                  Chưa có tệp MOV / Overlay nào.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredOverlays.map((opt) => {
                    const isActive = activeOverlayChoiceId === opt.choiceId;
                    return (
                      <div
                        key={opt.choiceId}
                        draggable
                        onDragStart={(e) =>
                          setDragPayload(e, {
                            kind: 'mov',
                            id: opt.choiceId,
                            label: opt.label,
                          })
                        }
                        className={`p-1.5 rounded-lg border flex items-center gap-2 ${
                          isActive
                            ? 'bg-[#D4A359]/10 border-[#D4A359]/60'
                            : 'bg-[#14171F] border-white/[0.07] hover:border-white/[0.2]'
                        }`}
                      >
                        <div className="w-11 h-8 rounded bg-black/50 overflow-hidden shrink-0 flex items-center justify-center">
                          {opt.mediaAsset.thumbnailUrl ? (
                            <img
                              src={opt.mediaAsset.thumbnailUrl}
                              alt={opt.label}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Layers className="w-4 h-4 text-[#E4B872]" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-medium text-[#F5F5F7] truncate">
                            {opt.label}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            {opt.isVideo ? 'MOV/Video' : 'PNG/Overlay'}
                            {opt.mediaAsset.duration > 0
                              ? ` · ${opt.mediaAsset.duration.toFixed(1)}s`
                              : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setQuickPreviewMov(opt)}
                          title="Xem trước MOV"
                          className="w-6 h-6 rounded bg-white/[0.06] hover:bg-white/[0.14] text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onAddOverlayOption?.(opt)}
                          title="Chèn vào dự án"
                          className="h-6 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-[10.5px] font-semibold inline-flex items-center gap-0.5 cursor-pointer shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Thêm</span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* 6. LOGO & BRAND ASSETS */}
          {activeTab === 'logo' && (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                  Logo thương hiệu ({filteredLogos.length})
                </div>
                {filteredLogos.length === 0 ? (
                  <div className="py-4 text-center text-[11px] text-[#9CA3AF] border border-dashed border-white/[0.08] rounded-lg">
                    Chưa có Logo trong Brand Kit.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {filteredLogos.map((logo) => (
                      <div
                        key={logo.id}
                        draggable
                        onDragStart={(e) =>
                          setDragPayload(e, { kind: 'logo', id: logo.id, label: logo.name })
                        }
                        className="p-2 rounded-lg bg-[#14171F] border border-white/[0.08] hover:border-[#D4A359]/50 space-y-1.5"
                      >
                        <div className="h-12 rounded bg-[#0B0C0E] p-1 flex items-center justify-center">
                          <img
                            src={logo.objectUrl}
                            alt={logo.name}
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <div className="text-[10.5px] font-medium text-white truncate">
                          {logo.name}
                        </div>
                        <button
                          type="button"
                          onClick={() => onAddLogo?.(logo)}
                          className="w-full h-6 rounded bg-[#D4A359]/18 hover:bg-[#D4A359] text-[#E4B872] hover:text-[#0B0C0E] text-[10.5px] font-semibold cursor-pointer transition-colors"
                        >
                          + Chèn Logo
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {filteredBrandAssets.length > 0 && (
                <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                    Tài sản Admin ({filteredBrandAssets.length})
                  </div>
                  <div className="space-y-1">
                    {filteredBrandAssets.map((ba) => (
                      <div
                        key={ba.id}
                        className="p-1.5 rounded-lg bg-[#14171F] border border-white/[0.07] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-[#F5F5F7] truncate">
                            {ba.name}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            {ba.category}
                          </div>
                        </div>
                        {onAddBrandAsset && (
                          <button
                            type="button"
                            onClick={() => onAddBrandAsset(ba)}
                            className="h-6 px-2 rounded bg-white/[0.07] hover:bg-[#D4A359] text-[10.5px] font-medium text-white hover:text-[#0B0C0E] cursor-pointer shrink-0"
                          >
                            Thêm
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 7. MUSIC LIBRARY */}
          {activeTab === 'music' && (
            <>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-medium text-[#9CA3AF]">
                  {filteredMusic.length} bản nhạc
                </span>
                <div className="flex items-center gap-1">
                  {onUploadMusic && (
                    <button
                      type="button"
                      onClick={onUploadMusic}
                      title="Tải nhạc MP3/WAV từ máy"
                      className="h-7 px-2 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-medium text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>Tải nhạc</span>
                    </button>
                  )}
                  {onOpenMusicDrive && (
                    <button
                      type="button"
                      onClick={onOpenMusicDrive}
                      title="Chọn nhạc từ Google Drive"
                      className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E4B872] flex items-center justify-center cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                {filteredMusic.map((opt) => {
                  const isSelected = activeMusicChoiceId === opt.choiceId;
                  const isAuditioning = playingAudioId === opt.choiceId;
                  return (
                    <div
                      key={opt.choiceId}
                      draggable
                      onDragStart={(e) =>
                        setDragPayload(e, {
                          kind: 'music',
                          id: opt.choiceId,
                          label: opt.label,
                        })
                      }
                      className={`p-2 rounded-lg border flex items-center gap-2 ${
                        isSelected
                          ? 'bg-[#D4A359]/12 border-[#D4A359]/60'
                          : 'bg-[#14171F] border-white/[0.07] hover:border-white/[0.2]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => toggleAuditionMusic(opt)}
                        title={isAuditioning ? 'Dừng nghe thử' : 'Nghe thử'}
                        className="w-7 h-7 rounded-md bg-white/[0.06] hover:bg-[#D4A359]/20 text-[#E4B872] flex items-center justify-center cursor-pointer shrink-0"
                      >
                        {isAuditioning ? (
                          <Pause className="w-3.5 h-3.5" />
                        ) : (
                          <Play className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium text-[#F5F5F7] truncate">
                          {opt.label}
                        </div>
                        <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                          {formatDurationMMSS(opt.mediaAsset.duration || 0)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSelectMusicOption?.(opt)}
                        className={`h-6 px-2 rounded text-[10.5px] font-semibold cursor-pointer shrink-0 ${
                          isSelected
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'bg-white/[0.07] hover:bg-[#D4A359] text-white hover:text-[#0B0C0E]'
                        }`}
                      >
                        {isSelected ? 'Đang dùng' : 'Chọn'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          {/* 8. LUT / COLOR PRESETS */}
          {activeTab === 'lut' && (
            <>
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-medium text-[#9CA3AF]">
                  {filteredLuts.length} LUT màu
                </span>
                <div className="flex items-center gap-1">
                  {onUploadLut && (
                    <button
                      type="button"
                      onClick={onUploadLut}
                      title="Tải file .cube"
                      className="h-7 px-2 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-medium text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3" />
                      <span>.CUBE</span>
                    </button>
                  )}
                  {onOpenLutDrive && (
                    <button
                      type="button"
                      onClick={onOpenLutDrive}
                      title="Chọn thư mục LUT Google Drive"
                      className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E4B872] flex items-center justify-center cursor-pointer"
                    >
                      <Cloud className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {filteredLuts.map((opt) => {
                  const isActive = activeLutChoiceId === opt.choiceId;
                  const thumb = renderLutThumbnailDataUrl(opt.lut, undefined, sampleThumbImg || null);
                  return (
                    <button
                      key={opt.choiceId}
                      type="button"
                      draggable
                      onDragStart={(e) =>
                        setDragPayload(e, {
                          kind: 'lut',
                          id: opt.choiceId,
                          label: opt.label,
                        })
                      }
                      onClick={() => onSelectLutOption?.(opt)}
                      className={`p-1.5 rounded-lg border text-left transition-colors cursor-pointer space-y-1 ${
                        isActive
                          ? 'bg-[#D4A359]/15 border-[#D4A359]'
                          : 'bg-[#14171F] border-white/[0.08] hover:border-white/[0.22]'
                      }`}
                    >
                      <div className="h-12 rounded bg-[#0B0C0E] overflow-hidden">
                        <img
                          src={thumb}
                          alt={opt.label}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="text-[10.5px] font-medium text-[#F5F5F7] truncate">
                        {opt.label}
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* 9. SHAPES / BACKGROUNDS / TRANSITIONS */}
          {activeTab === 'fx' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-md bg-[#0B0C0E] border border-white/[0.08]">
                {(
                  [
                    { id: 'shapes', label: 'Hình khối' },
                    { id: 'backgrounds', label: 'Nền' },
                    { id: 'transitions', label: 'Chuyển cảnh' },
                  ] as const
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setFxSubTab(sub.id)}
                    className={`h-6 rounded text-[10.5px] font-medium cursor-pointer ${
                      fxSubTab === sub.id
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {fxSubTab === 'shapes' && (
                <div className="grid grid-cols-2 gap-1.5">
                  {SHAPE_PRESETS.map((preset) => (
                    <button
                      key={preset.kind}
                      type="button"
                      draggable
                      onDragStart={(e) =>
                        setDragPayload(e, {
                          kind: 'shape',
                          id: preset.kind,
                          label: preset.label,
                        })
                      }
                      onClick={() => onAddShape?.(preset)}
                      className="p-2 rounded-lg bg-[#14171F] hover:bg-[#1B1F2A] border border-white/[0.08] hover:border-[#D4A359]/55 flex flex-col items-center gap-1 cursor-pointer"
                    >
                      <Shapes className="w-4 h-4 text-[#E4B872]" />
                      <span className="text-[10.5px] font-medium text-[#E5E7EB] text-center">
                        {preset.label}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {fxSubTab === 'backgrounds' && (
                <div className="grid grid-cols-2 gap-1.5">
                  {STUDIO_BACKGROUND_PRESETS.map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      draggable
                      onDragStart={(e) =>
                        setDragPayload(e, {
                          kind: 'background',
                          id: bg.id,
                          label: bg.label,
                        })
                      }
                      onClick={() => onAddBackground?.(bg)}
                      className="p-1.5 rounded-lg bg-[#14171F] hover:bg-[#1B1F2A] border border-white/[0.08] hover:border-[#D4A359]/55 text-left cursor-pointer space-y-1"
                    >
                      <div
                        className="h-9 rounded border border-white/[0.12] flex items-center justify-end p-1"
                        style={{ backgroundColor: bg.color }}
                      >
                        {bg.accent && (
                          <Square
                            className="w-3 h-3"
                            style={{ color: bg.accent, fill: bg.accent }}
                          />
                        )}
                      </div>
                      <div className="text-[10.5px] font-medium text-[#E5E7EB] truncate">
                        {bg.label}
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {fxSubTab === 'transitions' && (
                <div className="space-y-2">
                  {transitionContent || (
                    <div className="p-3 rounded-lg bg-[#14171F] border border-white/[0.08] text-[11px] text-[#9CA3AF] flex items-center gap-2">
                      <Wand2 className="w-4 h-4 text-[#E4B872] shrink-0" />
                      <span>Chọn cảnh trên Timeline để chỉnh hiệu ứng chuyển cảnh.</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick Preview Modal for Title / Motion Title / MOV */}
      {(quickPreviewTitle || quickPreviewMotion || quickPreviewMov) && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4"
          onClick={() => {
            setQuickPreviewTitle(null);
            setQuickPreviewMotion(null);
            setQuickPreviewMov(null);
          }}
        >
          <div
            className="w-full max-w-md rounded-xl bg-[#13161C] border border-white/[0.12] p-4 space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-white truncate">
                {quickPreviewTitle?.name ||
                  quickPreviewMotion?.metadata.name ||
                  quickPreviewMov?.label}
              </div>
              <button
                type="button"
                onClick={() => {
                  setQuickPreviewTitle(null);
                  setQuickPreviewMotion(null);
                  setQuickPreviewMov(null);
                }}
                className="w-7 h-7 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg bg-[#0B0C0E] border border-white/[0.08] p-2 flex items-center justify-center min-h-[180px]">
              {quickPreviewTitle && (
                <MiniTitleTemplateCanvas tpl={quickPreviewTitle} heightClass="h-[150px]" />
              )}
              {quickPreviewMotion && (
                <div className="w-full h-56 flex items-center justify-center">
                  <LiveUniversalPreviewCanvas
                    template={quickPreviewMotion}
                    aspectRatio={motionRatio}
                    enlarged
                  />
                </div>
              )}
              {quickPreviewMov && (
                quickPreviewMov.isVideo ? (
                  <video
                    src={quickPreviewMov.mediaAsset.objectUrl}
                    controls
                    autoPlay
                    loop
                    muted
                    className="max-h-56 rounded"
                  />
                ) : (
                  <img
                    src={quickPreviewMov.mediaAsset.objectUrl}
                    alt={quickPreviewMov.label}
                    className="max-h-56 object-contain rounded"
                  />
                )
              )}
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setQuickPreviewTitle(null);
                  setQuickPreviewMotion(null);
                  setQuickPreviewMov(null);
                }}
                className="h-8 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-zinc-200 cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={() => {
                  if (quickPreviewTitle) onAddTitleTemplate?.(quickPreviewTitle);
                  if (quickPreviewMotion) onAddMotionTemplate?.(quickPreviewMotion);
                  if (quickPreviewMov) onAddOverlayOption?.(quickPreviewMov);
                  setQuickPreviewTitle(null);
                  setQuickPreviewMotion(null);
                  setQuickPreviewMov(null);
                }}
                className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-xs font-semibold cursor-pointer"
              >
                Thêm vào dự án
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const UnifiedAssetBrowser = React.memo(UnifiedAssetBrowserInner);
