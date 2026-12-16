import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowLeftRight,
  ArrowUp,
  Award,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronRight,
  Crop,
  Download,
  Edit3,
  ImagePlus,
  Layers,
  LayoutGrid,
  Maximize2,
  Music,
  RotateCcw,
  SlidersHorizontal,
  Star,
  Trash2,
  Type,
  Upload,
  Video,
  X,
} from 'lucide-react';
import {
  BrandQuickAssetSummary,
  listSelectableMotionBrandAssets,
} from '../motion-studio/motionAssetAdapter';
import { resolveOverlayZoneBias } from './adaptiveComposition';
import {
  deleteCustomCanvasPreset,
  formatAspectRatioInfo,
  loadCustomCanvasPresets,
  resolveConfiguredDimensions,
  sanitizeCanvasSide,
  saveCustomCanvasPreset,
  updateCustomCanvasPreset,
  validateCanvasResolution,
} from './canvasSizing';
import { hasCustomPhotoFraming } from './framingMath';
import {
  ALL_CATALOG_GROUPS,
  ALL_GALLERY_TEMPLATES,
  getGallery3DTemplateById,
  isMontageTemplateId,
} from './galleryCatalog';
import { galleryPreviewScheduler } from './galleryPreviewScheduler';
import { Gallery3DExportModal } from './Gallery3DExportModal';
import { Gallery3DPreviewPlayer } from './Gallery3DPreviewPlayer';
import { Gallery3DTemplateGrid } from './Gallery3DTemplateGrid';
import { ImageFramingStudioModal } from './ImageFramingStudioModal';
import {
  createDemoGalleryPhotos,
  createUploadedPhotoFromFile,
} from './photoTextureManager';
import {
  AnyGalleryTemplateId,
  GALLERY_3D_ASPECT_SPECS,
  Gallery3DAspectRatio,
  Gallery3DBackgroundMode,
  Gallery3DConfig,
  Gallery3DElementTimingMode,
  Gallery3DLogoFrameStyle,
  Gallery3DOverlayZoneMode,
  Gallery3DPerspectiveMode,
  Gallery3DPhotoFitMode,
  Gallery3DTemplateDefinition,
  Gallery3DTextBackdropStyle,
  Gallery3DUploadedPhoto,
  GalleryCustomCanvasPreset,
} from './types';

interface Gallery3DWorkspaceProps {
  onBack?: () => void;
  backLabel?: string;
  onNotify?: (msg: string) => void;
}

const BG_COLOR_PRESETS = ['#07090E', '#0F131A', '#121016', '#0A1216', '#16110D'];
const LIGHT_COLOR_PRESETS = ['#E8B86D', '#F7E7C6', '#98C7FF', '#7CD4FF', '#F59E0B'];
const TEXT_COLOR_PRESETS = ['#F5F5F7', '#FFFFFF', '#FFE8BD', '#D4A359', '#9AD0FF'];
const FONT_OPTIONS = [
  'Plus Jakarta Sans',
  'Be Vietnam Pro',
  'Montserrat',
  'Playfair Display',
  'Oswald',
  'Lora',
];
const TIMING_OPTIONS: Array<{ id: Gallery3DElementTimingMode; label: string }> = [
  { id: 'always', label: 'Xuyên suốt' },
  { id: 'intro_outro', label: 'Đầu & Cuối' },
  { id: 'intro', label: 'Đoạn mở đầu' },
  { id: 'outro', label: 'Đoạn kết' },
];

export const Gallery3DWorkspace: React.FC<Gallery3DWorkspaceProps> = ({
  onBack,
  backLabel,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<'gallery' | 'studio'>('gallery');
  const [selectedTemplateId, setSelectedTemplateId] =
    useState<AnyGalleryTemplateId>('A1_infinite_tunnel');

  const activeTemplate = useMemo(
    () => getGallery3DTemplateById(selectedTemplateId),
    [selectedTemplateId]
  );
  const isMontage = isMontageTemplateId(selectedTemplateId);

  // Uploaded user photos live at workspace root so switching templates never loses photos
  const [uploadedPhotos, setUploadedPhotos] = useState<Gallery3DUploadedPhoto[]>([]);
  const demoPhotos = useMemo(() => createDemoGalleryPhotos(10), []);
  const effectivePhotos = uploadedPhotos.length > 0 ? uploadedPhotos : demoPhotos;
  const usingDemoPhotos = uploadedPhotos.length === 0;

  const [config, setConfig] = useState<Gallery3DConfig>(() => ({
    ...getGallery3DTemplateById('A1_infinite_tunnel').defaultConfig,
    activeTemplateId: 'A1_infinite_tunnel',
    photoFramings: { base: {}, perTemplate: {} },
  }));

  // Advanced parameters panel MUST be collapsed by default
  const [isAdvancedOpen, setIsAdvancedOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [framingModalState, setFramingModalState] = useState<{
    open: boolean;
    photoId: string | null;
  }>({ open: false, photoId: null });

  // Custom Canvas Size Drafts & Preset Manager
  const [customWidthDraft, setCustomWidthDraft] = useState<string>(() =>
    String(config.customWidth)
  );
  const [customHeightDraft, setCustomHeightDraft] = useState<string>(() =>
    String(config.customHeight)
  );
  const [customPresets, setCustomPresets] = useState<GalleryCustomCanvasPreset[]>(() =>
    loadCustomCanvasPresets()
  );
  const [isAddingPreset, setIsAddingPreset] = useState(false);
  const [newPresetName, setNewPresetName] = useState('');
  const [editingPresetId, setEditingPresetId] = useState<string | null>(null);
  const [editingPresetName, setEditingPresetName] = useState('');
  const [editingPresetW, setEditingPresetW] = useState('');
  const [editingPresetH, setEditingPresetH] = useState('');

  useEffect(() => {
    setCustomWidthDraft(String(config.customWidth));
  }, [config.customWidth]);

  useEffect(() => {
    setCustomHeightDraft(String(config.customHeight));
  }, [config.customHeight]);

  // Optional Audio / BGM
  const [brandAssets, setBrandAssets] = useState<BrandQuickAssetSummary>({
    logos: [],
    audios: [],
  });
  const [selectedBrandAudioId, setSelectedBrandAudioId] = useState<string>('');
  const [customAudioBlob, setCustomAudioBlob] = useState<Blob | null>(null);
  const [customAudioName, setCustomAudioName] = useState<string | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const ownedLogoUrlsRef = useRef<string[]>([]);
  const uploadedPhotosRef = useRef<Gallery3DUploadedPhoto[]>([]);
  uploadedPhotosRef.current = uploadedPhotos;

  // Pause thumbnail loop while user is editing inside the active 3D preview studio
  useEffect(() => {
    galleryPreviewScheduler.setPaused(viewMode === 'studio');
    return () => {
      galleryPreviewScheduler.setPaused(false);
    };
  }, [viewMode]);

  // Load studio brand assets (audios & logos) once
  useEffect(() => {
    let active = true;
    void listSelectableMotionBrandAssets()
      .then((res) => {
        if (!active) return;
        setBrandAssets(res);
        // Auto-apply company brand logo once if user still uses default placeholder
        if (res.logos.length > 0) {
          const primary = res.logos[0];
          if (primary.blob) {
            const url = URL.createObjectURL(primary.blob);
            ownedLogoUrlsRef.current.push(url);
            setConfig((prev) =>
              prev.logoSourceUrl === null && prev.logoBrandAssetId === null
                ? {
                    ...prev,
                    logoSourceUrl: url,
                    logoName: primary.name || 'Logo thương hiệu',
                    logoBrandAssetId: primary.id,
                  }
                : prev
            );
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Revoke object URLs on workspace unmount
  useEffect(() => {
    return () => {
      for (const p of uploadedPhotosRef.current) {
        if (p.objectUrl) URL.revokeObjectURL(p.objectUrl);
      }
      for (const u of ownedLogoUrlsRef.current) {
        URL.revokeObjectURL(u);
      }
      ownedLogoUrlsRef.current = [];
    };
  }, []);

  // Maintain preview URL for selected/uploaded BGM audio
  useEffect(() => {
    if (!customAudioBlob) {
      setAudioUrl(null);
      return;
    }
    const url = URL.createObjectURL(customAudioBlob);
    setAudioUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [customAudioBlob]);

  const handleSelectTemplate = (tpl: Gallery3DTemplateDefinition) => {
    setSelectedTemplateId(tpl.id);
    // Preserve user's canvas sizing, background mode, safe area, overlay zone, fitMode, heroPhotoId, photoFramings, text content, and logo when switching templates
    setConfig((prev) => ({
      ...tpl.defaultConfig,
      activeTemplateId: tpl.id,
      photoFramings: prev.photoFramings ?? { base: {}, perTemplate: {} },
      aspectRatio: prev.aspectRatio,
      canvasMode: prev.canvasMode,
      customWidth: prev.customWidth,
      customHeight: prev.customHeight,
      backgroundMode: prev.backgroundMode,
      safeAreaEnabled: prev.safeAreaEnabled,
      safeAreaMarginPct: prev.safeAreaMarginPct,
      overlayZoneMode: prev.overlayZoneMode,
      fitMode: prev.fitMode,
      heroPhotoId: prev.heroPhotoId,
      textEnabled: prev.textEnabled,
      textTitle: prev.textTitle,
      textSubtitle: prev.textSubtitle,
      logoEnabled: prev.logoEnabled,
      logoSourceUrl: prev.logoSourceUrl,
      logoName: prev.logoName,
      logoBrandAssetId: prev.logoBrandAssetId,
    }));
    setViewMode('studio');
  };

  const handleResetTemplateDefaults = () => {
    setConfig((prev) => ({
      ...activeTemplate.defaultConfig,
      activeTemplateId: activeTemplate.id,
      photoFramings: prev.photoFramings ?? { base: {}, perTemplate: {} },
      aspectRatio: prev.aspectRatio,
      canvasMode: prev.canvasMode,
      customWidth: prev.customWidth,
      customHeight: prev.customHeight,
      backgroundMode: prev.backgroundMode,
      safeAreaEnabled: prev.safeAreaEnabled,
      safeAreaMarginPct: prev.safeAreaMarginPct,
      overlayZoneMode: prev.overlayZoneMode,
      heroPhotoId: prev.heroPhotoId,
      logoSourceUrl: prev.logoSourceUrl,
      logoName: prev.logoName,
      logoBrandAssetId: prev.logoBrandAssetId,
    }));
    onNotify?.(`Đã khôi phục thông số mặc định của mẫu ${activeTemplate.code}.`);
  };

  const handleUploadFiles = async (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const arr = Array.from(files).filter(
      (f) => f.type.startsWith('image/') || f.type.startsWith('video/')
    );
    if (arr.length === 0) {
      onNotify?.('Vui lòng chọn tệp ảnh hoặc video (JPG, PNG, WebP, MP4, MOV...).');
      return;
    }

    const loaded: Gallery3DUploadedPhoto[] = [];
    for (const file of arr) {
      try {
        const photo = await createUploadedPhotoFromFile(file);
        loaded.push(photo);
      } catch {
        // Skip unreadable media file
      }
    }

    if (loaded.length > 0) {
      setUploadedPhotos((prev) => [...prev, ...loaded]);
      onNotify?.(`Đã tải lên ${loaded.length} ảnh / video vào thư viện 3D.`);
    }
  };

  const handleMovePhoto = (index: number, dir: -1 | 1) => {
    setUploadedPhotos((prev) => {
      const target = index + dir;
      if (target < 0 || target >= prev.length) return prev;
      const copy = [...prev];
      const tmp = copy[index];
      copy[index] = copy[target];
      copy[target] = tmp;
      return copy;
    });
  };

  const handleRemovePhoto = (id: string) => {
    setUploadedPhotos((prev) => {
      const target = prev.find((p) => p.id === id);
      if (target?.objectUrl) URL.revokeObjectURL(target.objectUrl);
      return prev.filter((p) => p.id !== id);
    });
    setConfig((prev) => {
      const nextFramings = prev.photoFramings
        ? {
            base: { ...prev.photoFramings.base },
            perTemplate: { ...prev.photoFramings.perTemplate },
          }
        : undefined;
      if (nextFramings) {
        delete nextFramings.base[id];
        for (const tplKey of Object.keys(nextFramings.perTemplate)) {
          const tplMap = { ...nextFramings.perTemplate[tplKey] };
          delete tplMap[id];
          nextFramings.perTemplate[tplKey] = tplMap;
        }
      }
      return {
        ...prev,
        heroPhotoId: prev.heroPhotoId === id ? null : prev.heroPhotoId,
        photoFramings: nextFramings,
      };
    });
  };

  const handleClearAllPhotos = () => {
    for (const p of uploadedPhotos) {
      if (p.objectUrl) URL.revokeObjectURL(p.objectUrl);
    }
    setUploadedPhotos([]);
    setConfig((prev) => ({
      ...prev,
      heroPhotoId: null,
      photoFramings: { base: {}, perTemplate: {} },
    }));
  };

  const handleAudioFileChange = (file: File | undefined) => {
    if (!file) return;
    setSelectedBrandAudioId('');
    setCustomAudioBlob(file);
    setCustomAudioName(file.name);
  };

  const handleBrandAudioSelect = async (assetId: string) => {
    setSelectedBrandAudioId(assetId);
    if (!assetId) {
      setCustomAudioBlob(null);
      setCustomAudioName(null);
      return;
    }
    const found = brandAssets.audios.find((a) => a.id === assetId);
    if (!found || !found.blob) {
      onNotify?.('Nhạc nền chưa có dữ liệu âm thanh khả dụng.');
      return;
    }
    setCustomAudioBlob(found.blob);
    setCustomAudioName(found.name);
  };

  const handleLogoFileChange = (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify?.('Vui lòng chọn tệp hình ảnh Logo (PNG, SVG, WebP, JPG).');
      return;
    }
    const url = URL.createObjectURL(file);
    ownedLogoUrlsRef.current.push(url);
    setConfig((prev) => ({
      ...prev,
      logoEnabled: true,
      logoSourceUrl: url,
      logoName: file.name,
      logoBrandAssetId: null,
    }));
    onNotify?.(`Đã cập nhật Logo 3D: ${file.name}`);
  };

  const handleSelectBrandLogo = (assetId: string) => {
    if (!assetId) {
      setConfig((prev) => ({
        ...prev,
        logoSourceUrl: null,
        logoName: 'Logo mặc định (Thiện Linh)',
        logoBrandAssetId: null,
      }));
      return;
    }
    const found = brandAssets.logos.find((l) => l.id === assetId);
    if (!found || !found.blob) {
      onNotify?.('Logo trong kho chưa có dữ liệu hình ảnh.');
      return;
    }
    const url = URL.createObjectURL(found.blob);
    ownedLogoUrlsRef.current.push(url);
    setConfig((prev) => ({
      ...prev,
      logoEnabled: true,
      logoSourceUrl: url,
      logoName: found.name,
      logoBrandAssetId: found.id,
    }));
  };

  const updateConfig = <K extends keyof Gallery3DConfig>(
    key: K,
    value: Gallery3DConfig[K]
  ) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
  };

  const patchConfig = (patch: Partial<Gallery3DConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  };

  const resolvedOutputDims = useMemo(
    () => resolveConfiguredDimensions(config, '1080p'),
    [config]
  );
  const ratioInfo = useMemo(
    () => formatAspectRatioInfo(resolvedOutputDims.width, resolvedOutputDims.height),
    [resolvedOutputDims.width, resolvedOutputDims.height]
  );
  const canvasValidation = useMemo(
    () =>
      validateCanvasResolution(
        config.canvasMode === 'custom'
          ? Number(customWidthDraft) || config.customWidth
          : resolvedOutputDims.width,
        config.canvasMode === 'custom'
          ? Number(customHeightDraft) || config.customHeight
          : resolvedOutputDims.height,
        config.backgroundMode === 'transparent' ? 'png_sequence' : 'mp4'
      ),
    [
      config.canvasMode,
      config.customWidth,
      config.customHeight,
      config.backgroundMode,
      customWidthDraft,
      customHeightDraft,
      resolvedOutputDims.width,
      resolvedOutputDims.height,
    ]
  );

  const commitCustomDimension = (axis: 'width' | 'height', rawStr: string) => {
    const parsed = Number(rawStr);
    if (!Number.isFinite(parsed)) return;
    const clean = sanitizeCanvasSide(
      parsed,
      axis === 'width' ? config.customWidth : config.customHeight
    );
    if (axis === 'width') {
      setCustomWidthDraft(String(clean));
      patchConfig({ canvasMode: 'custom', customWidth: clean });
    } else {
      setCustomHeightDraft(String(clean));
      patchConfig({ canvasMode: 'custom', customHeight: clean });
    }
  };

  const handleSavePreset = () => {
    const w = sanitizeCanvasSide(Number(customWidthDraft) || config.customWidth, 1920);
    const h = sanitizeCanvasSide(Number(customHeightDraft) || config.customHeight, 600);
    const nextList = saveCustomCanvasPreset(
      newPresetName || `Custom ${w}×${h}`,
      w,
      h
    );
    setCustomPresets(nextList);
    setNewPresetName('');
    setIsAddingPreset(false);
    patchConfig({ canvasMode: 'custom', customWidth: w, customHeight: h });
    onNotify?.(`Đã lưu Preset khung hình ${w}×${h}px.`);
  };

  const handleSaveEditedPreset = (id: string) => {
    const w = sanitizeCanvasSide(Number(editingPresetW), 1920);
    const h = sanitizeCanvasSide(Number(editingPresetH), 600);
    const nextList = updateCustomCanvasPreset(id, {
      name: editingPresetName,
      width: w,
      height: h,
    });
    setCustomPresets(nextList);
    setEditingPresetId(null);
    onNotify?.(`Đã cập nhật Preset (${w}×${h}px).`);
  };

  const handleDeletePreset = (id: string) => {
    const nextList = deleteCustomCanvasPreset(id);
    setCustomPresets(nextList);
    if (editingPresetId === id) setEditingPresetId(null);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        onChange={(e) => {
          void handleUploadFiles(e.target.files);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        onChange={(e) => {
          handleAudioFileChange(e.target.files?.[0]);
          e.target.value = '';
        }}
        className="hidden"
      />
      <input
        ref={logoInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          handleLogoFileChange(e.target.files?.[0]);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* Workspace Subheader */}
      <div className="px-4 sm:px-6 py-3 border-b border-white/[0.08] bg-[#101216] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-xs font-medium text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="hidden sm:inline">{backLabel || 'Quay lại'}</span>
            </button>
          )}

          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm sm:text-base font-bold text-[#F5F5F7] truncate">
              Photo Motion & 3D Gallery
            </span>
            {viewMode === 'studio' && (
              <span className="text-xs text-[#9CA3AF] truncate hidden sm:inline">
                · {activeTemplate.code} {activeTemplate.name}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => setViewMode('gallery')}
              className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'gallery'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{ALL_GALLERY_TEMPLATES.length} Mẫu</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('studio')}
              className={`px-3 py-1 rounded-md text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                viewMode === 'studio'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>Trình diễn & Xuất</span>
            </button>
          </div>

          {viewMode === 'studio' && (
            <>
              <button
                type="button"
                onClick={() =>
                  setFramingModalState({
                    open: true,
                    photoId: effectivePhotos[0]?.id ?? null,
                  })
                }
                className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.14] border border-white/[0.12] text-xs font-semibold text-[#FDE09E] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Crop className="w-3.5 h-3.5 text-[#D4A359]" />
                <span className="hidden sm:inline">Image Framing Studio</span>
              </button>

              <button
                type="button"
                onClick={() => setIsExportOpen(true)}
                className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {config.backgroundMode === 'transparent' || config.canvasMode === 'custom'
                    ? 'Xuất Video / Overlay'
                    : 'Xuất Video MP4'}
                </span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content Area */}
      {viewMode === 'gallery' ? (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-7xl mx-auto">
            <Gallery3DTemplateGrid
              selectedTemplateId={selectedTemplateId}
              uploadedPhotoCount={uploadedPhotos.length}
              effectivePhotos={effectivePhotos}
              onSelectTemplate={handleSelectTemplate}
              onUploadPhotosClick={() => fileInputRef.current?.click()}
            />
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          {/* Left Panel: Photo Upload + Quick Template Switch + Basic + Collapsed Advanced Controls */}
          <aside className="w-full lg:w-[360px] xl:w-[390px] shrink-0 border-b lg:border-b-0 lg:border-r border-white/[0.08] bg-[#101216] lg:overflow-y-auto p-4 space-y-5">
            {/* Quick Template Switcher (Preserves uploaded photos!) */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="g3d-template-select"
                  className="text-xs font-semibold text-[#D1D5DB]"
                >
                  Mẫu trình diễn đang chọn
                </label>
                <button
                  type="button"
                  onClick={() => setViewMode('gallery')}
                  className="text-[11px] font-medium text-[#D4A359] hover:underline cursor-pointer"
                >
                  Xem thư viện {ALL_GALLERY_TEMPLATES.length} mẫu
                </button>
              </div>
              <select
                id="g3d-template-select"
                value={selectedTemplateId}
                onChange={(e) =>
                  handleSelectTemplate(
                    getGallery3DTemplateById(e.target.value as AnyGalleryTemplateId)
                  )
                }
                className="w-full h-9 px-3 rounded-xl bg-[#161920] border border-white/[0.12] text-xs font-semibold text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              >
                {ALL_CATALOG_GROUPS.map((grp) => (
                  <optgroup key={grp.id} label={grp.name} className="bg-[#101216] text-[#D4A359]">
                    {ALL_GALLERY_TEMPLATES.filter((t) => t.group === grp.id).map((t) => (
                      <option key={t.id} value={t.id} className="bg-[#14161B] text-[#F5F5F7]">
                        {t.code} · {t.name} ({t.shortTag})
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                {activeTemplate.description}
              </p>
            </section>

            {/* Photo Upload & List */}
            <section className="space-y-2.5 pt-3 border-t border-white/[0.08]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#D1D5DB]">
                  Ảnh & Video ({uploadedPhotos.length > 0 ? uploadedPhotos.length : '10 mẫu Demo'})
                </span>
                <div className="flex items-center gap-1.5">
                  {uploadedPhotos.length > 0 && (
                    <button
                      type="button"
                      onClick={handleClearAllPhotos}
                      className="text-[11px] text-[#9CA3AF] hover:text-red-300 cursor-pointer px-1.5 py-0.5"
                    >
                      Xóa hết
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-7 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-bold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    <span>Thêm ảnh/video</span>
                  </button>
                </div>
              </div>

              {/* Dropzone */}
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  void handleUploadFiles(e.dataTransfer.files);
                }}
                onClick={() => fileInputRef.current?.click()}
                className="rounded-xl border border-dashed border-white/[0.18] hover:border-[#D4A359]/70 bg-[#14171D] p-3 text-center cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-center gap-2 text-xs text-[#D1D5DB]">
                  <Upload className="w-4 h-4 text-[#D4A359]" />
                  <span>Kéo thả hoặc chọn nhiều ảnh & video (3 – 50 tệp)</span>
                </div>
              </div>

              {usingDemoPhotos ? (
                <div className="rounded-xl bg-[#14171D] border border-white/[0.06] p-2.5 space-y-2">
                  <div className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    Đang trình diễn với 10 ảnh mẫu nhiều tỉ lệ (ngang, dọc, vuông). Tải ảnh hoặc
                    video của bạn lên để thay thế ngay — đổi mẫu sẽ giữ nguyên tệp đã tải.
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setFramingModalState({
                        open: true,
                        photoId: effectivePhotos[0]?.id ?? null,
                      })
                    }
                    className="w-full py-1.5 px-2.5 rounded-lg bg-[#D4A359]/14 hover:bg-[#D4A359]/24 border border-[#D4A359]/40 text-[11px] font-semibold text-[#FDE09E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Mở Image Framing Studio (Căn khung & Focal Point)</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() =>
                      setFramingModalState({
                        open: true,
                        photoId: uploadedPhotos[0]?.id ?? null,
                      })
                    }
                    className="w-full py-1.5 px-2.5 rounded-lg bg-[#D4A359]/14 hover:bg-[#D4A359]/24 border border-[#D4A359]/40 text-[11px] font-semibold text-[#FDE09E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Crop className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Mở Image Framing Studio ({uploadedPhotos.length} tệp)</span>
                  </button>
                  <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                    {uploadedPhotos.map((photo, idx) => {
                      const isHero = config.heroPhotoId === photo.id;
                      const isVideo = photo.mediaType === 'video';
                      const isFramed = hasCustomPhotoFraming(
                        photo.id,
                        config.photoFramings,
                        selectedTemplateId
                      );
                      return (
                        <div
                          key={photo.id}
                          className={`p-2 rounded-xl border flex items-center gap-2.5 ${
                            isHero
                              ? 'bg-[#D4A359]/12 border-[#D4A359]/60'
                              : 'bg-[#151820] border-white/[0.07]'
                          }`}
                        >
                          <div className="relative w-10 h-10 rounded-lg overflow-hidden bg-black shrink-0 flex items-center justify-center">
                            {photo.posterUrl || !isVideo ? (
                              <img
                                src={photo.posterUrl || photo.objectUrl}
                                alt={photo.name}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Video className="w-4 h-4 text-[#D4A359]" />
                            )}
                            {isVideo && (
                              <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/80 text-[9px] font-mono text-[#E8C587] leading-tight">
                                VID
                              </span>
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium text-[#F5F5F7] truncate">
                              {idx + 1}. {photo.name}
                            </div>
                            <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                              {photo.width}×{photo.height} ·{' '}
                              {photo.orientation === 'landscape'
                                ? 'Ngang'
                                : photo.orientation === 'portrait'
                                ? 'Dọc'
                                : 'Vuông'}
                              {isVideo && photo.durationSec
                                ? ` · ${photo.durationSec.toFixed(1)}s`
                                : ''}
                              {isFramed ? ' · Đã căn khung' : ''}
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setFramingModalState({ open: true, photoId: photo.id })
                              }
                              title="Căn khung Crop, Pan, Zoom & Focal Point"
                              className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                                isFramed
                                  ? 'text-[#D4A359] bg-[#D4A359]/15'
                                  : 'text-[#9CA3AF] hover:text-[#D4A359]'
                              }`}
                            >
                              <Crop className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateConfig('heroPhotoId', isHero ? null : photo.id)
                              }
                              title={isHero ? 'Bỏ chọn ảnh chính' : 'Đặt làm ảnh chính (Hero)'}
                              className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                                isHero
                                  ? 'text-[#D4A359]'
                                  : 'text-[#6B7280] hover:text-[#D4A359]'
                              }`}
                            >
                              <Star className={`w-3.5 h-3.5 ${isHero ? 'fill-current' : ''}`} />
                            </button>
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => handleMovePhoto(idx, -1)}
                              title="Đưa lên"
                              className="w-6 h-6 rounded text-[#9CA3AF] hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === uploadedPhotos.length - 1}
                              onClick={() => handleMovePhoto(idx, 1)}
                              title="Đưa xuống"
                              className="w-6 h-6 rounded text-[#9CA3AF] hover:text-white disabled:opacity-25 flex items-center justify-center cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemovePhoto(photo.id)}
                              title="Xóa ảnh"
                              className="w-6 h-6 rounded text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Basic Settings & Custom Canvas */}
            <section className="space-y-3.5 pt-3 border-t border-white/[0.08]">
              <div className="text-xs font-semibold text-[#D1D5DB]">
                Kích thước Canvas & Thiết lập cơ bản
              </div>

              {/* Preset Ratios + Custom Size Mode */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Kích thước đầu ra</span>
                  <span className="font-mono-tabular text-[#D4A359] font-semibold">
                    {resolvedOutputDims.width}×{resolvedOutputDims.height} ({ratioInfo.simplifiedText})
                  </span>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {(['16:9', '9:16', '1:1'] as Gallery3DAspectRatio[]).map((ratio) => {
                    const active = config.canvasMode === 'preset' && config.aspectRatio === ratio;
                    return (
                      <button
                        key={ratio}
                        type="button"
                        onClick={() => patchConfig({ canvasMode: 'preset', aspectRatio: ratio })}
                        className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#161920] border-white/[0.08] text-[#D1D5DB] hover:border-white/25'
                        }`}
                      >
                        {ratio}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => patchConfig({ canvasMode: 'custom' })}
                    className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                      config.canvasMode === 'custom'
                        ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                        : 'bg-[#161920] border-white/[0.08] text-[#D1D5DB] hover:border-white/25'
                    }`}
                  >
                    Tùy biến
                  </button>
                </div>

                {/* Custom Canvas Size Inputs & Preset Manager */}
                {config.canvasMode === 'custom' && (
                  <div className="rounded-xl bg-[#14171E] border border-[#D4A359]/35 p-3 space-y-2.5">
                    <div className="flex items-end gap-1.5">
                      <div className="flex-1 space-y-1">
                        <label
                          htmlFor="g3d-custom-w"
                          className="block text-[10.5px] text-[#9CA3AF]"
                        >
                          Width (px)
                        </label>
                        <input
                          id="g3d-custom-w"
                          type="number"
                          min={120}
                          max={4096}
                          value={customWidthDraft}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setCustomWidthDraft(nextVal);
                            const n = Number(nextVal);
                            if (Number.isFinite(n) && n >= 120 && n <= 4096) {
                              patchConfig({ canvasMode: 'custom', customWidth: Math.round(n) });
                            }
                          }}
                          onBlur={() => commitCustomDimension('width', customWidthDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitCustomDimension('width', customWidthDraft);
                          }}
                          className="w-full h-8 px-2.5 rounded-lg bg-[#0D0F14] border border-white/[0.12] font-mono-tabular text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                        />
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          const curW = config.customWidth;
                          const curH = config.customHeight;
                          setCustomWidthDraft(String(curH));
                          setCustomHeightDraft(String(curW));
                          patchConfig({
                            canvasMode: 'custom',
                            customWidth: curH,
                            customHeight: curW,
                          });
                        }}
                        title="Đổi chiều Ngang ↔ Dọc"
                        className="h-8 w-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] text-[#D1D5DB] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                      </button>

                      <div className="flex-1 space-y-1">
                        <label
                          htmlFor="g3d-custom-h"
                          className="block text-[10.5px] text-[#9CA3AF]"
                        >
                          Height (px)
                        </label>
                        <input
                          id="g3d-custom-h"
                          type="number"
                          min={120}
                          max={4096}
                          value={customHeightDraft}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setCustomHeightDraft(nextVal);
                            const n = Number(nextVal);
                            if (Number.isFinite(n) && n >= 120 && n <= 4096) {
                              patchConfig({ canvasMode: 'custom', customHeight: Math.round(n) });
                            }
                          }}
                          onBlur={() => commitCustomDimension('height', customHeightDraft)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitCustomDimension('height', customHeightDraft);
                          }}
                          className="w-full h-8 px-2.5 rounded-lg bg-[#0D0F14] border border-white/[0.12] font-mono-tabular text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                        />
                      </div>
                    </div>

                    {/* Auto Aspect Ratio & Adaptive Layout Readout */}
                    <div className="rounded-lg bg-[#0D0F14] border border-white/[0.06] px-2.5 py-2 text-[11px] space-y-0.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[#9CA3AF]">Tỉ lệ tự tính:</span>
                        <span className="font-mono-tabular font-semibold text-[#FDE09E]">
                          {ratioInfo.simplifiedText} ({ratioInfo.decimalText})
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#9CA3AF] shrink-0">Nhóm bố cục:</span>
                        <span className="text-[#E5E7EB] font-medium text-right truncate">
                          {ratioInfo.layoutGroupLabel}
                        </span>
                      </div>
                    </div>

                    {/* Resolution Limit & Warnings */}
                    {(!canvasValidation.valid || canvasValidation.warnings.length > 0) && (
                      <div className="space-y-1">
                        {canvasValidation.blockingError && (
                          <div className="rounded-lg bg-red-500/12 border border-red-500/35 px-2.5 py-1.5 text-[10.5px] text-red-200 flex items-start gap-1.5">
                            <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                            <span>{canvasValidation.blockingError}</span>
                          </div>
                        )}
                        {canvasValidation.warnings.map((warn, i) => (
                          <div
                            key={`cwarn_${i}`}
                            className="rounded-lg bg-amber-500/10 border border-amber-500/30 px-2.5 py-1.5 text-[10.5px] text-amber-200 flex items-start gap-1.5"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                            <span>{warn}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Custom Canvas Presets Manager */}
                    <div className="pt-1 border-t border-white/[0.07] space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-[#D1D5DB]">
                          Preset đã lưu ({customPresets.length})
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAddingPreset((v) => !v);
                            setNewPresetName(
                              `Banner ${config.customWidth}×${config.customHeight}`
                            );
                          }}
                          className="text-[11px] font-semibold text-[#D4A359] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <BookmarkPlus className="w-3 h-3" />
                          <span>Lưu kích thước này</span>
                        </button>
                      </div>

                      {isAddingPreset && (
                        <div className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={newPresetName}
                            onChange={(e) => setNewPresetName(e.target.value)}
                            placeholder="Đặt tên Preset..."
                            className="flex-1 h-7 px-2 rounded-lg bg-[#0D0F14] border border-white/[0.14] text-[11px] text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                          />
                          <button
                            type="button"
                            onClick={handleSavePreset}
                            className="h-7 px-2.5 rounded-lg bg-[#D4A359] text-[11px] font-bold text-[#0B0C0E] cursor-pointer"
                          >
                            Lưu
                          </button>
                        </div>
                      )}

                      {customPresets.length > 0 && (
                        <div className="max-h-36 overflow-y-auto space-y-1 pr-0.5">
                          {customPresets.map((preset) => {
                            const isActive =
                              config.customWidth === preset.width &&
                              config.customHeight === preset.height;
                            const isEditing = editingPresetId === preset.id;

                            if (isEditing) {
                              return (
                                <div
                                  key={preset.id}
                                  className="p-2 rounded-lg bg-[#0D0F14] border border-[#D4A359]/50 space-y-1.5"
                                >
                                  <input
                                    type="text"
                                    value={editingPresetName}
                                    onChange={(e) => setEditingPresetName(e.target.value)}
                                    className="w-full h-6 px-2 rounded bg-[#161922] border border-white/[0.12] text-[11px] text-white"
                                  />
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      min={120}
                                      max={4096}
                                      value={editingPresetW}
                                      onChange={(e) => setEditingPresetW(e.target.value)}
                                      className="w-20 h-6 px-1.5 rounded bg-[#161922] border border-white/[0.12] font-mono-tabular text-[11px] text-white"
                                    />
                                    <span className="text-[10px] text-[#9CA3AF]">×</span>
                                    <input
                                      type="number"
                                      min={120}
                                      max={4096}
                                      value={editingPresetH}
                                      onChange={(e) => setEditingPresetH(e.target.value)}
                                      className="w-20 h-6 px-1.5 rounded bg-[#161922] border border-white/[0.12] font-mono-tabular text-[11px] text-white"
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleSaveEditedPreset(preset.id)}
                                      aria-label="Lưu sửa Preset"
                                      className="h-6 px-2 rounded bg-[#D4A359] text-[#0B0C0E] text-[10px] font-bold flex items-center justify-center cursor-pointer ml-auto"
                                    >
                                      <Check className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingPresetId(null)}
                                      aria-label="Hủy sửa"
                                      className="h-6 w-6 rounded bg-white/[0.08] text-[#9CA3AF] flex items-center justify-center cursor-pointer"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            }

                            return (
                              <div
                                key={preset.id}
                                className={`px-2 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                                  isActive
                                    ? 'bg-[#D4A359]/12 border-[#D4A359]/60'
                                    : 'bg-[#0D0F14] border-white/[0.06] hover:border-white/[0.18]'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    setCustomWidthDraft(String(preset.width));
                                    setCustomHeightDraft(String(preset.height));
                                    patchConfig({
                                      canvasMode: 'custom',
                                      customWidth: preset.width,
                                      customHeight: preset.height,
                                    });
                                  }}
                                  className="min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  <div className="text-[11px] font-medium text-[#F5F5F7] truncate">
                                    {preset.name}
                                  </div>
                                  <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                                    {preset.width}×{preset.height} ·{' '}
                                    {formatAspectRatioInfo(preset.width, preset.height).simplifiedText}
                                  </div>
                                </button>
                                <div className="flex items-center gap-0.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingPresetId(preset.id);
                                      setEditingPresetName(preset.name);
                                      setEditingPresetW(String(preset.width));
                                      setEditingPresetH(String(preset.height));
                                    }}
                                    title="Đổi tên / sửa kích thước"
                                    className="w-6 h-6 rounded text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeletePreset(preset.id)}
                                    title="Xóa Preset"
                                    className="w-6 h-6 rounded text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Background Mode & Transparent Overlay */}
              <div className="space-y-1.5">
                <span className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                  <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Chế độ nền (ghép video / banner)</span>
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'environment', label: 'Không gian 3D' },
                      { id: 'solid', label: 'Màu đơn sắc' },
                      { id: 'transparent', label: 'Trong suốt Alpha' },
                    ] as Array<{ id: Gallery3DBackgroundMode; label: string }>
                  ).map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => updateConfig('backgroundMode', bg.id)}
                      className={`py-1.5 px-1.5 rounded-lg border text-[11px] font-medium transition-colors cursor-pointer ${
                        config.backgroundMode === bg.id
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#FDE09E] font-semibold'
                          : 'bg-[#161920] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {bg.label}
                    </button>
                  ))}
                </div>
                {config.backgroundMode === 'transparent' && (
                  <p className="text-[10.5px] text-emerald-300/90 leading-relaxed">
                    Nền được tách trong suốt (Alpha) để chèn lên video khác. Khi xuất hãy chọn PNG Sequence (.zip RGBA) hoặc WebM Alpha.
                  </p>
                )}
              </div>

              {/* Safe Area & Overlay Composition Zone */}
              <div className="rounded-xl bg-[#14171E] border border-white/[0.08] p-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-[#F5F5F7]">
                    <Maximize2 className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Vùng an toàn & Overlay Zone</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.safeAreaEnabled}
                    onClick={() => updateConfig('safeAreaEnabled', !config.safeAreaEnabled)}
                    className={`px-2.5 py-0.5 rounded-md text-[10.5px] font-bold transition-colors cursor-pointer ${
                      config.safeAreaEnabled
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-white/[0.08] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {config.safeAreaEnabled ? 'Hiện khung' : 'Đang ẩn'}
                  </button>
                </div>

                {config.safeAreaEnabled && (
                  <SliderRow
                    label="Lề an toàn (Safe Margin)"
                    valueDisplay={`${config.safeAreaMarginPct}%`}
                    min={2}
                    max={15}
                    step={1}
                    value={config.safeAreaMarginPct}
                    onChange={(v) => updateConfig('safeAreaMarginPct', v)}
                  />
                )}

                <div className="space-y-1">
                  <span className="block text-[10.5px] text-[#9CA3AF]">
                    Vùng ưu tiên khi chèn lên video khác
                  </span>
                  <select
                    value={config.overlayZoneMode}
                    onChange={(e) =>
                      updateConfig('overlayZoneMode', e.target.value as Gallery3DOverlayZoneMode)
                    }
                    className="w-full h-7 px-2 rounded-lg bg-[#0D0F14] border border-white/[0.1] text-[11px] text-[#E5E7EB] focus:outline-none focus:border-[#D4A359]"
                  >
                    {(
                      [
                        'full',
                        'left_focus',
                        'right_focus',
                        'top_band',
                        'bottom_band',
                      ] as Gallery3DOverlayZoneMode[]
                    ).map((zm) => (
                      <option key={zm} value={zm} className="bg-[#14161B]">
                        {resolveOverlayZoneBias(zm).label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Photo Fit Mode */}
              <div className="space-y-1.5">
                <span className="block text-[11px] text-[#9CA3AF]">
                  Chế độ tỉ lệ ảnh (không kéo méo ảnh)
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      { id: 'fit', label: 'Fit (Chuẩn)' },
                      { id: 'fill', label: 'Fill (Đầy)' },
                      { id: 'crop', label: 'Crop (Cân)' },
                    ] as Array<{ id: Gallery3DPhotoFitMode; label: string }>
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() => updateConfig('fitMode', mode.id)}
                      className={`py-1.5 px-2 rounded-lg border text-[11.5px] font-medium transition-colors cursor-pointer ${
                        config.fitMode === mode.id
                          ? 'bg-white/[0.14] border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-[#161920] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Total Duration */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Tổng thời lượng video</span>
                  <span className="font-mono-tabular font-semibold text-[#D4A359]">
                    {config.totalDurationSec} giây
                  </span>
                </div>
                <input
                  type="range"
                  min={6}
                  max={60}
                  step={1}
                  value={config.totalDurationSec}
                  onChange={(e) => updateConfig('totalDurationSec', Number(e.target.value))}
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
              </div>

              {/* Optional Background Music */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA3AF] inline-flex items-center gap-1">
                    <Music className="w-3 h-3 text-[#D4A359]" />
                    <span>Nhạc nền (tùy chọn)</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => audioInputRef.current?.click()}
                    className="text-[#D4A359] hover:underline cursor-pointer"
                  >
                    Tải MP3/WAV
                  </button>
                </div>

                <select
                  value={selectedBrandAudioId}
                  onChange={(e) => void handleBrandAudioSelect(e.target.value)}
                  className="w-full h-8 px-2.5 rounded-lg bg-[#161920] border border-white/[0.1] text-xs text-[#E5E7EB] focus:outline-none"
                >
                  <option value="" className="bg-[#14161B]">
                    {customAudioName && !selectedBrandAudioId
                      ? `Tệp đã chọn: ${customAudioName}`
                      : 'Không dùng nhạc nền'}
                  </option>
                  {brandAssets.audios.map((a) => (
                    <option key={a.id} value={a.id} className="bg-[#14161B]">
                      Kho Studio · {a.name}
                    </option>
                  ))}
                </select>
              </div>
            </section>

            {/* Text 3D & Logo 3D Quick Controls */}
            <section className="space-y-3 pt-3 border-t border-white/[0.08]">
              <div className="text-xs font-semibold text-[#D1D5DB]">
                Text & Logo 3D theo mẫu
              </div>

              {/* Text 3D Card */}
              <div className="rounded-xl bg-[#14171E] border border-white/[0.08] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5F5F7]">
                    <Type className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Tiêu đề 3D (Text)</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.textEnabled}
                    onClick={() => updateConfig('textEnabled', !config.textEnabled)}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      config.textEnabled
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-white/[0.08] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {config.textEnabled ? 'Đang bật' : 'Đã tắt'}
                  </button>
                </div>

                {config.textEnabled && (
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={config.textTitle}
                      onChange={(e) => updateConfig('textTitle', e.target.value)}
                      placeholder="Nhập tiêu đề chính..."
                      className="w-full h-8 px-2.5 rounded-lg bg-[#0D0F14] border border-white/[0.1] text-xs text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]"
                    />
                    <input
                      type="text"
                      value={config.textSubtitle}
                      onChange={(e) => updateConfig('textSubtitle', e.target.value)}
                      placeholder="Nhập phụ đề / mô tả ngắn (tùy chọn)..."
                      className="w-full h-8 px-2.5 rounded-lg bg-[#0D0F14] border border-white/[0.1] text-xs text-[#D1D5DB] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]"
                    />
                  </div>
                )}
              </div>

              {/* Logo 3D Card */}
              <div className="rounded-xl bg-[#14171E] border border-white/[0.08] p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5F5F7]">
                    <Award className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Logo thương hiệu 3D</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={config.logoEnabled}
                    onClick={() => updateConfig('logoEnabled', !config.logoEnabled)}
                    className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                      config.logoEnabled
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-white/[0.08] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {config.logoEnabled ? 'Đang bật' : 'Đã tắt'}
                  </button>
                </div>

                {config.logoEnabled && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-lg bg-[#0B0C0E] border border-white/[0.1] flex items-center justify-center overflow-hidden shrink-0">
                        {config.logoSourceUrl ? (
                          <img
                            src={config.logoSourceUrl}
                            alt={config.logoName}
                            className="w-full h-full object-contain p-1"
                          />
                        ) : (
                          <Award className="w-4 h-4 text-[#D4A359]" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-[11.5px] font-medium text-[#E5E7EB] truncate">
                          {config.logoName}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <button
                            type="button"
                            onClick={() => logoInputRef.current?.click()}
                            className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/50 text-[10.5px] font-semibold text-[#F3D08A] cursor-pointer"
                          >
                            Thay Logo
                          </button>
                          {config.logoSourceUrl && (
                            <button
                              type="button"
                              onClick={() => handleSelectBrandLogo('')}
                              className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              Mặc định
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {brandAssets.logos.length > 0 && (
                      <select
                        value={config.logoBrandAssetId || ''}
                        onChange={(e) => handleSelectBrandLogo(e.target.value)}
                        className="w-full h-7 px-2 rounded-lg bg-[#0D0F14] border border-white/[0.1] text-[11px] text-[#D1D5DB] focus:outline-none"
                      >
                        <option value="" className="bg-[#14161B]">
                          {config.logoSourceUrl && !config.logoBrandAssetId
                            ? `Logo tải lên: ${config.logoName}`
                            : 'Biểu tượng mặc định (Thiện Linh)'}
                        </option>
                        {brandAssets.logos.map((logo) => (
                          <option key={logo.id} value={logo.id} className="bg-[#14161B]">
                            Kho Brand · {logo.name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* Collapsible Advanced Parameters (Collapsed by Default!) */}
            <section className="pt-3 border-t border-white/[0.08]">
              <button
                type="button"
                aria-expanded={isAdvancedOpen}
                onClick={() => setIsAdvancedOpen((v) => !v)}
                className="w-full py-2 px-3 rounded-xl bg-[#161920] hover:bg-[#1B1F28] border border-white/[0.08] flex items-center justify-between text-xs font-semibold text-[#E5E7EB] cursor-pointer transition-colors"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Thông số nâng cao</span>
                </span>
                {isAdvancedOpen ? (
                  <ChevronDown className="w-4 h-4 text-[#9CA3AF]" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-[#9CA3AF]" />
                )}
              </button>

              {isAdvancedOpen && (
                <div className="mt-3 space-y-3.5 p-3 rounded-xl bg-[#0D0F14] border border-white/[0.06]">
                  {/* Photo count limit */}
                  <SliderRow
                    label="Số lượng ảnh trình diễn"
                    valueDisplay={
                      config.photoCountLimit === 0
                        ? `Tất cả (${effectivePhotos.length})`
                        : `${config.photoCountLimit} ảnh`
                    }
                    min={0}
                    max={effectivePhotos.length}
                    step={1}
                    value={config.photoCountLimit}
                    onChange={(v) => updateConfig('photoCountLimit', v)}
                  />

                  <SliderRow
                    label="Tốc độ chuyển động"
                    valueDisplay={`${config.motionSpeed.toFixed(2)}×`}
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={config.motionSpeed}
                    onChange={(v) => updateConfig('motionSpeed', v)}
                  />

                  <SliderRow
                    label="Mật độ ảnh trong cảnh"
                    valueDisplay={`${config.photoDensity.toFixed(2)}×`}
                    min={0.5}
                    max={1.8}
                    step={0.05}
                    value={config.photoDensity}
                    onChange={(v) => updateConfig('photoDensity', v)}
                  />

                  <SliderRow
                    label="Khoảng cách giữa các ảnh"
                    valueDisplay={`${config.photoSpacing.toFixed(2)}×`}
                    min={0.5}
                    max={2.0}
                    step={0.05}
                    value={config.photoSpacing}
                    onChange={(v) => updateConfig('photoSpacing', v)}
                  />

                  <SliderRow
                    label="Kích thước khung ảnh"
                    valueDisplay={`${config.photoScale.toFixed(2)}×`}
                    min={0.6}
                    max={1.6}
                    step={0.05}
                    value={config.photoScale}
                    onChange={(v) => updateConfig('photoScale', v)}
                  />

                  <SliderRow
                    label="Mức chuyển động camera"
                    valueDisplay={`${config.cameraMotionLevel.toFixed(2)}×`}
                    min={0.2}
                    max={1.8}
                    step={0.05}
                    value={config.cameraMotionLevel}
                    onChange={(v) => updateConfig('cameraMotionLevel', v)}
                  />

                  {isMontage && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-3">
                      <div className="text-[11.5px] font-bold text-[#F3D08A]">
                        Nhịp dựng & Hiệu ứng Montage
                      </div>
                      <SliderRow
                        label="Thời gian giữ mỗi ảnh (Hold)"
                        valueDisplay={`${config.holdTimeSec.toFixed(2)}s`}
                        min={0.1}
                        max={3.5}
                        step={0.05}
                        value={config.holdTimeSec}
                        onChange={(v) => updateConfig('holdTimeSec', v)}
                      />
                      <SliderRow
                        label="Thời gian chuyển cảnh (Transition)"
                        valueDisplay={`${config.transitionDurationSec.toFixed(2)}s`}
                        min={0.1}
                        max={2.0}
                        step={0.05}
                        value={config.transitionDurationSec}
                        onChange={(v) => updateConfig('transitionDurationSec', v)}
                      />
                      <SliderRow
                        label="Khoảng nghỉ giữa nhịp (Pause/Rest)"
                        valueDisplay={`${config.restPauseSec.toFixed(2)}s`}
                        min={0}
                        max={1.5}
                        step={0.05}
                        value={config.restPauseSec}
                        onChange={(v) => updateConfig('restPauseSec', v)}
                      />
                      <SliderRow
                        label="Thời điểm ảnh chính (Hero Timing)"
                        valueDisplay={`${Math.round(config.heroTimingRatio * 100)}%`}
                        min={0.1}
                        max={0.95}
                        step={0.05}
                        value={config.heroTimingRatio}
                        onChange={(v) => updateConfig('heroTimingRatio', v)}
                      />
                      <SliderRow
                        label="Cường độ hiệu ứng hình ảnh"
                        valueDisplay={`${config.effectIntensity.toFixed(2)}×`}
                        min={0.2}
                        max={1.6}
                        step={0.05}
                        value={config.effectIntensity}
                        onChange={(v) => updateConfig('effectIntensity', v)}
                      />
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] text-[#9CA3AF]">
                          Nhấn nổi chủ thể tiền cảnh (Depth Emphasis)
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={config.depthSubjectEmphasis}
                          onClick={() =>
                            updateConfig('depthSubjectEmphasis', !config.depthSubjectEmphasis)
                          }
                          className={`px-2.5 py-0.5 rounded-md text-[11px] font-bold transition-colors cursor-pointer ${
                            config.depthSubjectEmphasis
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'bg-white/[0.08] text-[#9CA3AF]'
                          }`}
                        >
                          {config.depthSubjectEmphasis ? 'Bật' : 'Tắt'}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-white/[0.06] space-y-3">
                    {/* Background Color */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9CA3AF]">Màu không gian nền</span>
                      <div className="flex items-center gap-1.5">
                        {BG_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateConfig('backgroundColor', c)}
                            aria-label={`Màu nền ${c}`}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded-md border cursor-pointer ${
                              config.backgroundColor.toLowerCase() === c.toLowerCase()
                                ? 'border-[#D4A359] scale-110'
                                : 'border-white/20'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          value={config.backgroundColor}
                          onChange={(e) => updateConfig('backgroundColor', e.target.value)}
                          className="w-6 h-5 rounded bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                    </div>

                    {/* Light Color */}
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9CA3AF]">Màu ánh sáng chủ đạo</span>
                      <div className="flex items-center gap-1.5">
                        {LIGHT_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateConfig('lightColor', c)}
                            aria-label={`Màu sáng ${c}`}
                            style={{ backgroundColor: c }}
                            className={`w-5 h-5 rounded-md border cursor-pointer ${
                              config.lightColor.toLowerCase() === c.toLowerCase()
                                ? 'border-white scale-110'
                                : 'border-white/20'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          value={config.lightColor}
                          onChange={(e) => updateConfig('lightColor', e.target.value)}
                          className="w-6 h-5 rounded bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                    </div>

                    <SliderRow
                      label="Cường độ ánh sáng"
                      valueDisplay={config.lightIntensity.toFixed(2)}
                      min={0.3}
                      max={2.5}
                      step={0.05}
                      value={config.lightIntensity}
                      onChange={(v) => updateConfig('lightIntensity', v)}
                    />

                    <SliderRow
                      label="Độ sâu không gian 3D"
                      valueDisplay={config.spaceDepth.toFixed(2)}
                      min={0.5}
                      max={2.0}
                      step={0.05}
                      value={config.spaceDepth}
                      onChange={(v) => updateConfig('spaceDepth', v)}
                    />

                    <SliderRow
                      label="Độ mờ hậu cảnh"
                      valueDisplay={config.backgroundBlur.toFixed(2)}
                      min={0}
                      max={1}
                      step={0.05}
                      value={config.backgroundBlur}
                      onChange={(v) => updateConfig('backgroundBlur', v)}
                    />

                    <SliderRow
                      label="Độ phát sáng viền (Glow)"
                      valueDisplay={config.glowLevel.toFixed(2)}
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={config.glowLevel}
                      onChange={(v) => updateConfig('glowLevel', v)}
                    />

                    <SliderRow
                      label="Mật độ hạt ánh sáng"
                      valueDisplay={config.particleDensity.toFixed(2)}
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={config.particleDensity}
                      onChange={(v) => updateConfig('particleDensity', v)}
                    />

                    <SliderRow
                      label="Mức phản chiếu sàn"
                      valueDisplay={config.reflectionLevel.toFixed(2)}
                      min={0}
                      max={1.2}
                      step={0.05}
                      value={config.reflectionLevel}
                      onChange={(v) => updateConfig('reflectionLevel', v)}
                    />
                  </div>

                  {/* Advanced 3D Text Settings */}
                  <div className="pt-3 border-t border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-bold text-[#F3D08A] inline-flex items-center gap-1.5">
                        <Type className="w-3.5 h-3.5" />
                        <span>Tùy chỉnh Text 3D</span>
                      </span>
                      <span className="text-[10.5px] text-[#9CA3AF]">
                        {config.textEnabled ? 'Đang bật' : 'Đang tắt'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'template', label: 'Phối cảnh theo mẫu' },
                          { id: 'camera_follow', label: 'Hướng về Camera' },
                        ] as Array<{ id: Gallery3DPerspectiveMode; label: string }>
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => updateConfig('textPerspectiveMode', m.id)}
                          className={`py-1 px-2 rounded-lg border text-[10.5px] font-medium cursor-pointer ${
                            config.textPerspectiveMode === m.id
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F5F5F7]'
                              : 'bg-[#161920] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <span className="block text-[10.5px] text-[#9CA3AF]">Thời điểm hiển thị</span>
                        <select
                          value={config.textTimingMode}
                          onChange={(e) =>
                            updateConfig(
                              'textTimingMode',
                              e.target.value as Gallery3DElementTimingMode
                            )
                          }
                          className="w-full h-7 px-2 rounded-lg bg-[#161920] border border-white/[0.1] text-[11px] text-[#E5E7EB]"
                        >
                          {TIMING_OPTIONS.map((t) => (
                            <option key={t.id} value={t.id} className="bg-[#14161B]">
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <span className="block text-[10.5px] text-[#9CA3AF]">Kiểu khung chữ</span>
                        <select
                          value={config.textBackdropStyle}
                          onChange={(e) =>
                            updateConfig(
                              'textBackdropStyle',
                              e.target.value as Gallery3DTextBackdropStyle
                            )
                          }
                          className="w-full h-7 px-2 rounded-lg bg-[#161920] border border-white/[0.1] text-[11px] text-[#E5E7EB]"
                        >
                          <option value="glass" className="bg-[#14161B]">Kính mờ 3D</option>
                          <option value="metallic" className="bg-[#14161B]">Bảng kim loại</option>
                          <option value="glow" className="bg-[#14161B]">Phát sáng nổi</option>
                          <option value="minimal" className="bg-[#14161B]">Tối giản</option>
                        </select>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="block text-[10.5px] text-[#9CA3AF]">Phông chữ 3D</span>
                      <select
                        value={config.textFontFamily}
                        onChange={(e) => updateConfig('textFontFamily', e.target.value)}
                        className="w-full h-7 px-2 rounded-lg bg-[#161920] border border-white/[0.1] text-[11px] text-[#E5E7EB]"
                      >
                        {FONT_OPTIONS.map((f) => (
                          <option key={f} value={f} className="bg-[#14161B]">
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9CA3AF]">Màu chữ chính</span>
                      <div className="flex items-center gap-1.5">
                        {TEXT_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateConfig('textColor', c)}
                            style={{ backgroundColor: c }}
                            aria-label={`Màu chữ ${c}`}
                            className={`w-4 h-4 rounded border cursor-pointer ${
                              config.textColor.toLowerCase() === c.toLowerCase()
                                ? 'border-[#D4A359] scale-110'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          value={config.textColor}
                          onChange={(e) => updateConfig('textColor', e.target.value)}
                          className="w-5 h-4 rounded bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9CA3AF]">Màu phụ đề & viền 3D</span>
                      <div className="flex items-center gap-1.5">
                        {LIGHT_COLOR_PRESETS.map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => updateConfig('textAccentColor', c)}
                            style={{ backgroundColor: c }}
                            aria-label={`Màu nhấn ${c}`}
                            className={`w-4 h-4 rounded border cursor-pointer ${
                              config.textAccentColor.toLowerCase() === c.toLowerCase()
                                ? 'border-white scale-110'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                        <input
                          type="color"
                          value={config.textAccentColor}
                          onChange={(e) => updateConfig('textAccentColor', e.target.value)}
                          className="w-5 h-4 rounded bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                    </div>

                    <SliderRow
                      label="Kích thước Text"
                      valueDisplay={`${config.textScale.toFixed(2)}×`}
                      min={0.5}
                      max={1.8}
                      step={0.05}
                      value={config.textScale}
                      onChange={(v) => updateConfig('textScale', v)}
                    />
                    <SliderRow
                      label="Góc nghiêng phối cảnh 3D"
                      valueDisplay={`${config.textTiltDeg > 0 ? '+' : ''}${config.textTiltDeg}°`}
                      min={-45}
                      max={45}
                      step={1}
                      value={config.textTiltDeg}
                      onChange={(v) => updateConfig('textTiltDeg', v)}
                    />
                    <SliderRow
                      label="Vị trí Ngang (X)"
                      valueDisplay={config.textOffsetX.toFixed(2)}
                      min={-3.5}
                      max={3.5}
                      step={0.05}
                      value={config.textOffsetX}
                      onChange={(v) => updateConfig('textOffsetX', v)}
                    />
                    <SliderRow
                      label="Vị trí Cao (Y)"
                      valueDisplay={config.textOffsetY.toFixed(2)}
                      min={-2.5}
                      max={2.5}
                      step={0.05}
                      value={config.textOffsetY}
                      onChange={(v) => updateConfig('textOffsetY', v)}
                    />
                    <SliderRow
                      label="Độ sâu Gần / Xa (Z)"
                      valueDisplay={config.textOffsetZ.toFixed(2)}
                      min={-3.5}
                      max={3.5}
                      step={0.05}
                      value={config.textOffsetZ}
                      onChange={(v) => updateConfig('textOffsetZ', v)}
                    />
                    <SliderRow
                      label="Độ mờ / Trong suốt Text"
                      valueDisplay={`${Math.round(config.textOpacity * 100)}%`}
                      min={0.1}
                      max={1.0}
                      step={0.05}
                      value={config.textOpacity}
                      onChange={(v) => updateConfig('textOpacity', v)}
                    />
                    <SliderRow
                      label="Hào quang Text (Glow)"
                      valueDisplay={config.textGlow.toFixed(2)}
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={config.textGlow}
                      onChange={(v) => updateConfig('textGlow', v)}
                    />
                  </div>

                  {/* Advanced 3D Logo Settings */}
                  <div className="pt-3 border-t border-white/[0.08] space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-bold text-[#F3D08A] inline-flex items-center gap-1.5">
                        <Award className="w-3.5 h-3.5" />
                        <span>Tùy chỉnh Logo 3D</span>
                      </span>
                      <span className="text-[10.5px] text-[#9CA3AF]">
                        {config.logoEnabled ? 'Đang bật' : 'Đang tắt'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'template', label: 'Phối cảnh theo mẫu' },
                          { id: 'camera_follow', label: 'Hướng về Camera' },
                        ] as Array<{ id: Gallery3DPerspectiveMode; label: string }>
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => updateConfig('logoPerspectiveMode', m.id)}
                          className={`py-1 px-2 rounded-lg border text-[10.5px] font-medium cursor-pointer ${
                            config.logoPerspectiveMode === m.id
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F5F5F7]'
                              : 'bg-[#161920] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div className="space-y-1">
                        <span className="block text-[10.5px] text-[#9CA3AF]">Thời điểm hiển thị</span>
                        <select
                          value={config.logoTimingMode}
                          onChange={(e) =>
                            updateConfig(
                              'logoTimingMode',
                              e.target.value as Gallery3DElementTimingMode
                            )
                          }
                          className="w-full h-7 px-2 rounded-lg bg-[#161920] border border-white/[0.1] text-[11px] text-[#E5E7EB]"
                        >
                          {TIMING_OPTIONS.map((t) => (
                            <option key={t.id} value={t.id} className="bg-[#14161B]">
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1">
                        <span className="block text-[10.5px] text-[#9CA3AF]">Khung đế Logo 3D</span>
                        <select
                          value={config.logoFrameStyle}
                          onChange={(e) =>
                            updateConfig(
                              'logoFrameStyle',
                              e.target.value as Gallery3DLogoFrameStyle
                            )
                          }
                          className="w-full h-7 px-2 rounded-lg bg-[#161920] border border-white/[0.1] text-[11px] text-[#E5E7EB]"
                        >
                          <option value="glass_medallion" className="bg-[#14161B]">Huy hiệu kính 3D</option>
                          <option value="gold_plaque" className="bg-[#14161B]">Bảng kim loại</option>
                          <option value="none" className="bg-[#14161B]">Trong suốt (Không khung)</option>
                        </select>
                      </div>
                    </div>

                    <SliderRow
                      label="Kích thước Logo"
                      valueDisplay={`${config.logoScale.toFixed(2)}×`}
                      min={0.4}
                      max={2.0}
                      step={0.05}
                      value={config.logoScale}
                      onChange={(v) => updateConfig('logoScale', v)}
                    />
                    <SliderRow
                      label="Góc nghiêng phối cảnh 3D"
                      valueDisplay={`${config.logoTiltDeg > 0 ? '+' : ''}${config.logoTiltDeg}°`}
                      min={-45}
                      max={45}
                      step={1}
                      value={config.logoTiltDeg}
                      onChange={(v) => updateConfig('logoTiltDeg', v)}
                    />
                    <SliderRow
                      label="Vị trí Ngang (X)"
                      valueDisplay={config.logoOffsetX.toFixed(2)}
                      min={-3.5}
                      max={3.5}
                      step={0.05}
                      value={config.logoOffsetX}
                      onChange={(v) => updateConfig('logoOffsetX', v)}
                    />
                    <SliderRow
                      label="Vị trí Cao (Y)"
                      valueDisplay={config.logoOffsetY.toFixed(2)}
                      min={-2.5}
                      max={2.5}
                      step={0.05}
                      value={config.logoOffsetY}
                      onChange={(v) => updateConfig('logoOffsetY', v)}
                    />
                    <SliderRow
                      label="Độ sâu Gần / Xa (Z)"
                      valueDisplay={config.logoOffsetZ.toFixed(2)}
                      min={-3.5}
                      max={3.5}
                      step={0.05}
                      value={config.logoOffsetZ}
                      onChange={(v) => updateConfig('logoOffsetZ', v)}
                    />
                    <SliderRow
                      label="Độ mờ / Trong suốt Logo"
                      valueDisplay={`${Math.round(config.logoOpacity * 100)}%`}
                      min={0.1}
                      max={1.0}
                      step={0.05}
                      value={config.logoOpacity}
                      onChange={(v) => updateConfig('logoOpacity', v)}
                    />
                    <SliderRow
                      label="Hào quang Logo (Glow)"
                      valueDisplay={config.logoGlow.toFixed(2)}
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={config.logoGlow}
                      onChange={(v) => updateConfig('logoGlow', v)}
                    />
                  </div>

                  <div className="pt-2 border-t border-white/[0.06]">
                    <button
                      type="button"
                      onClick={handleResetTemplateDefaults}
                      className="w-full py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.11] text-[11px] font-medium text-[#D1D5DB] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 text-[#D4A359]" />
                      <span>Khôi phục thông số mặc định của mẫu</span>
                    </button>
                  </div>
                </div>
              )}
            </section>
          </aside>

          {/* Center Stage: Live 3D Preview Player */}
          <main className="flex-1 min-w-0 lg:overflow-y-auto p-4 sm:p-6">
            <div className="max-w-5xl mx-auto space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base sm:text-lg font-bold text-[#F5F5F7]">
                    {activeTemplate.code} · {activeTemplate.name}
                  </h2>
                  <p className="text-xs text-[#9CA3AF]">
                    {activeTemplate.feeling} · {effectivePhotos.length} ảnh đầu vào ·{' '}
                    {resolvedOutputDims.width}×{resolvedOutputDims.height} ({ratioInfo.layoutGroupLabel})
                  </p>
                </div>
              </div>

              <Gallery3DPreviewPlayer
                template={activeTemplate}
                photos={effectivePhotos}
                config={config}
                onUpdateConfig={patchConfig}
                audioUrl={audioUrl}
                audioName={customAudioName}
              />
            </div>
          </main>
        </div>
      )}

      <Gallery3DExportModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        template={activeTemplate}
        photos={effectivePhotos}
        usingDemoPhotos={usingDemoPhotos}
        config={config}
        onUpdateConfig={patchConfig}
        onChangeAspectRatio={(r) => patchConfig({ canvasMode: 'preset', aspectRatio: r })}
        audioBlob={customAudioBlob}
        audioName={customAudioName}
      />

      <ImageFramingStudioModal
        isOpen={framingModalState.open}
        onClose={() => setFramingModalState({ open: false, photoId: null })}
        template={activeTemplate}
        photos={effectivePhotos}
        initialPhotoId={framingModalState.photoId}
        config={config}
        onApplyFramings={(nextFramings, nextAspect, nextCanvasMode) => {
          setConfig((prev) => ({
            ...prev,
            activeTemplateId: activeTemplate.id,
            photoFramings: nextFramings,
            aspectRatio: nextAspect ?? prev.aspectRatio,
            canvasMode: nextCanvasMode ?? prev.canvasMode,
          }));
          onNotify?.('Đã cập nhật cấu hình căn khung & Focal Point vào Gallery.');
        }}
      />
    </div>
  );
};

interface SliderRowProps {
  label: string;
  valueDisplay: string;
  min: number;
  max: number;
  step: number;
  value: number;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  label,
  valueDisplay,
  min,
  max,
  step,
  value,
  onChange,
}) => (
  <div className="space-y-1">
    <div className="flex items-center justify-between text-[11px]">
      <span className="text-[#9CA3AF]">{label}</span>
      <span className="font-mono-tabular text-[#E5E7EB]">{valueDisplay}</span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full accent-[#D4A359] cursor-pointer"
    />
  </div>
);
