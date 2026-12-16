import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Film,
  Layers,
  Loader2,
  X,
} from 'lucide-react';
import { evaluateSafeAreaWarnings } from './adaptiveComposition';
import {
  formatAspectRatioInfo,
  resolveConfiguredDimensions,
  sanitizeCanvasSide,
  validateCanvasResolution,
} from './canvasSizing';
import {
  exportGallery3DVideo,
  GalleryAlphaExportCapabilities,
  probeGalleryAlphaExportCapabilities,
} from './galleryExportPipeline';
import {
  GALLERY_3D_ASPECT_SPECS,
  Gallery3DAspectRatio,
  Gallery3DBackgroundMode,
  Gallery3DCanvasMode,
  Gallery3DConfig,
  Gallery3DExportFormat,
  Gallery3DExportProgress,
  Gallery3DExportResult,
  Gallery3DTemplateDefinition,
  Gallery3DUploadedPhoto,
} from './types';

function triggerGalleryAutoDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

interface Gallery3DExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: Gallery3DTemplateDefinition;
  photos: Gallery3DUploadedPhoto[];
  usingDemoPhotos: boolean;
  config: Gallery3DConfig;
  onUpdateConfig?: (patch: Partial<Gallery3DConfig>) => void;
  onChangeAspectRatio?: (ratio: Gallery3DAspectRatio) => void;
  audioBlob: Blob | null;
  audioName: string | null;
}

export const Gallery3DExportModal: React.FC<Gallery3DExportModalProps> = ({
  isOpen,
  onClose,
  template,
  photos,
  usingDemoPhotos,
  config,
  onUpdateConfig,
  onChangeAspectRatio,
  audioBlob,
  audioName,
}) => {
  const [resolution, setResolution] = useState<'720p' | '1080p'>('1080p');
  const [exportFormat, setExportFormat] = useState<Gallery3DExportFormat>(
    config.backgroundMode === 'transparent' ? 'png_sequence' : 'mp4'
  );
  const [alphaCaps, setAlphaCaps] = useState<GalleryAlphaExportCapabilities | null>(null);
  const [isProbingAlpha, setIsProbingAlpha] = useState(false);

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<Gallery3DExportProgress | null>(null);
  const [result, setResult] = useState<Gallery3DExportResult | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const resultUrlRef = useRef<string | null>(null);
  resultUrlRef.current = resultUrl;

  const clearExportSessionState = () => {
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setResultUrl(null);
    setResult(null);
    setProgress(null);
    setErrorMsg(null);
  };

  // Probe runtime FFmpeg Alpha codec capability once when modal opens or transparent selected
  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setIsProbingAlpha(true);
    void probeGalleryAlphaExportCapabilities(false)
      .then((caps) => {
        if (!active) return;
        setAlphaCaps(caps);
        setIsProbingAlpha(false);
      })
      .catch(() => {
        if (!active) return;
        setIsProbingAlpha(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  // Keep format strictly valid when toggling Transparent background
  useEffect(() => {
    if (config.backgroundMode === 'transparent' && exportFormat === 'mp4') {
      setExportFormat(alphaCaps?.webmAlphaSupported ? 'webm_alpha' : 'png_sequence');
    }
  }, [config.backgroundMode, exportFormat, alphaCaps?.webmAlphaSupported]);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      setIsExporting(false);
      clearExportSessionState();
      return;
    }
    setErrorMsg(null);
    setProgress(null);
  }, [isOpen]);

  const configSignature = JSON.stringify(config);

  useEffect(() => {
    if (!isOpen || isExporting) return;
    clearExportSessionState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configSignature, template.id, resolution, exportFormat, photos, audioBlob]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (resultUrlRef.current) {
        URL.revokeObjectURL(resultUrlRef.current);
      }
    };
  }, []);

  const dims = useMemo(
    () => resolveConfiguredDimensions(config, resolution),
    [config, resolution]
  );

  const ratioInfo = useMemo(
    () => formatAspectRatioInfo(dims.width, dims.height),
    [dims.width, dims.height]
  );

  const validation = useMemo(
    () => validateCanvasResolution(dims.width, dims.height, exportFormat),
    [dims.width, dims.height, exportFormat]
  );

  const safeAreaWarnings = useMemo(
    () => evaluateSafeAreaWarnings(config, template.id, dims.width, dims.height),
    [config, template.id, dims.width, dims.height]
  );

  if (!isOpen) return null;

  const isTransparent = config.backgroundMode === 'transparent';

  const applyCanvasPresetOrCustom = (
    mode: Gallery3DCanvasMode,
    aspectRatio?: Gallery3DAspectRatio
  ) => {
    if (onUpdateConfig) {
      onUpdateConfig({
        canvasMode: mode,
        ...(aspectRatio ? { aspectRatio } : {}),
      });
    } else if (aspectRatio && onChangeAspectRatio) {
      onChangeAspectRatio(aspectRatio);
    }
  };

  const handleStartExport = async () => {
    if (!validation.valid) {
      setErrorMsg(validation.blockingError || 'Kích thước đầu ra không hợp lệ.');
      return;
    }
    setErrorMsg(null);
    if (resultUrlRef.current) {
      URL.revokeObjectURL(resultUrlRef.current);
      resultUrlRef.current = null;
    }
    setResultUrl(null);
    setResult(null);
    setIsExporting(true);
    setProgress({
      stage: 'preparing',
      percent: 2,
      currentFrame: 0,
      totalFrames: Math.round(config.totalDurationSec * 30),
      message: 'Đang khởi tạo bộ xuất khung hình 3D...',
    });

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await exportGallery3DVideo({
        template,
        photos,
        config,
        audioBlob,
        resolution,
        format: exportFormat,
        onProgress: (p) => setProgress(p),
        signal: controller.signal,
      });

      if (controller.signal.aborted) return;

      const url = URL.createObjectURL(res.blob);
      setResult(res);
      setResultUrl(url);
      triggerGalleryAutoDownload(res.blob, res.fileName);
    } catch (err) {
      if (controller.signal.aborted) {
        setErrorMsg('Đã hủy quá trình xuất video.');
      } else {
        setErrorMsg(
          err instanceof Error ? err.message : 'Lỗi không xác định khi xuất video.'
        );
      }
    } finally {
      setIsExporting(false);
      abortRef.current = null;
    }
  };

  const handleCancelOrClose = () => {
    if (isExporting) {
      abortRef.current?.abort();
      return;
    }
    onClose();
  };

  const handleDownload = () => {
    if (!result) return;
    triggerGalleryAutoDownload(result.blob, result.fileName);
  };

  const activePhotoCount =
    config.photoCountLimit > 0
      ? Math.min(config.photoCountLimit, photos.length)
      : photos.length;

  const formatLabel =
    exportFormat === 'png_sequence'
      ? 'PNG Sequence (.zip RGBA)'
      : exportFormat === 'webm_alpha'
      ? 'WebM Alpha'
      : 'MP4 H.264';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-[#14161B] border border-white/[0.12] shadow-2xl overflow-hidden text-[#F5F5F7] flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <Film className="w-5 h-5 text-[#D4A359]" />
            <div>
              <h3 className="text-sm sm:text-base font-bold">
                Xuất Video & Motion Overlay
              </h3>
              <p className="text-xs text-[#9CA3AF]">
                {template.code} · {template.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleCancelOrClose}
            aria-label="Đóng"
            className="w-8 h-8 rounded-lg hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 overflow-y-auto">
          {usingDemoPhotos && !result && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
              Bạn đang dùng bộ ảnh mẫu Demo. Có thể xuất thử ngay hoặc đóng cửa sổ này để tải ảnh thật của bạn.
            </div>
          )}

          {/* Specs Summary */}
          <div className="rounded-xl bg-[#0D0F14] border border-white/[0.08] p-3.5 text-xs space-y-2">
            <div className="flex items-center justify-between text-[#9CA3AF]">
              <span>Kích thước đầu ra & tỉ lệ</span>
              <span className="font-mono-tabular text-[#F5F5F7] font-semibold">
                {dims.width}×{dims.height} px · {ratioInfo.simplifiedText} ({ratioInfo.layoutGroupLabel})
              </span>
            </div>
            <div className="flex items-center justify-between text-[#9CA3AF]">
              <span>Chế độ nền & bố cục</span>
              <span className="text-[#F5F5F7] font-medium">
                {config.backgroundMode === 'transparent'
                  ? 'Nền trong suốt (Alpha)'
                  : config.backgroundMode === 'solid'
                  ? `Màu đơn (${config.backgroundColor})`
                  : 'Environment 3D'}
              </span>
            </div>
            <div className="flex items-center justify-between text-[#9CA3AF]">
              <span>Thời lượng & số ảnh</span>
              <span className="font-mono-tabular text-[#F5F5F7]">
                {config.totalDurationSec}s · {activePhotoCount} mục · 30fps
              </span>
            </div>
            <div className="flex items-center justify-between text-[#9CA3AF]">
              <span>Nhạc nền</span>
              <span className="text-[#F5F5F7] truncate max-w-[240px]">
                {exportFormat === 'png_sequence'
                  ? 'Không kèm vào chuỗi ảnh PNG'
                  : audioName || 'Không kèm âm thanh'}
              </span>
            </div>
          </div>

          {/* Canvas Size & Mode Switcher */}
          {!isExporting && (onUpdateConfig || onChangeAspectRatio) && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-[#D1D5DB]">
                Kích thước Canvas xuất
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {(['16:9', '9:16', '1:1'] as Gallery3DAspectRatio[]).map((r) => {
                  const active = config.canvasMode === 'preset' && config.aspectRatio === r;
                  const rSpec = GALLERY_3D_ASPECT_SPECS[r];
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => applyCanvasPresetOrCustom('preset', r)}
                      className={`py-2 px-2 rounded-xl border text-center transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold">{r}</div>
                      <div className="text-[10px] opacity-80 truncate">{rSpec.label}</div>
                    </button>
                  );
                })}
                {onUpdateConfig && (
                  <button
                    type="button"
                    onClick={() => applyCanvasPresetOrCustom('custom')}
                    className={`py-2 px-2 rounded-xl border text-center transition-colors cursor-pointer ${
                      config.canvasMode === 'custom'
                        ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#FDE09E]'
                        : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-bold">Tùy biến</div>
                    <div className="text-[10px] opacity-80 truncate">W × H px</div>
                  </button>
                )}
              </div>

              {config.canvasMode === 'custom' && onUpdateConfig && (
                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <div className="space-y-1">
                    <span className="block text-[11px] text-[#9CA3AF]">Chiều rộng (Width px)</span>
                    <input
                      type="number"
                      min={120}
                      max={4096}
                      value={config.customWidth}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onUpdateConfig({ customWidth: sanitizeCanvasSide(val, config.customWidth) });
                        }
                      }}
                      className="w-full h-9 px-3 rounded-xl bg-[#0D0F14] border border-white/[0.12] font-mono-tabular text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="block text-[11px] text-[#9CA3AF]">Chiều cao (Height px)</span>
                    <input
                      type="number"
                      min={120}
                      max={4096}
                      value={config.customHeight}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          onUpdateConfig({ customHeight: sanitizeCanvasSide(val, config.customHeight) });
                        }
                      }}
                      className="w-full h-9 px-3 rounded-xl bg-[#0D0F14] border border-white/[0.12] font-mono-tabular text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Background Mode Switcher */}
          {!isExporting && onUpdateConfig && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#D1D5DB]">
                Chế độ nền khi xuất
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'environment', label: 'Environment 3D', desc: 'Đầy đủ không gian' },
                    { id: 'solid', label: 'Màu đơn sắc', desc: config.backgroundColor },
                    { id: 'transparent', label: 'Trong suốt (Alpha)', desc: 'Chèn lên video khác' },
                  ] as Array<{ id: Gallery3DBackgroundMode; label: string; desc: string }>
                ).map((item) => {
                  const active = config.backgroundMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onUpdateConfig({ backgroundMode: item.id })}
                      className={`py-2 px-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold truncate">{item.label}</div>
                      <div className="text-[10px] opacity-80 truncate">{item.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Output Format Switcher */}
          {!isExporting && !result && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-[#D1D5DB]">
                  Định dạng xuất
                </label>
                {isProbingAlpha && (
                  <span className="text-[10.5px] text-[#9CA3AF] inline-flex items-center gap-1">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    Đang kiểm tra codec WebM Alpha...
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {/* MP4 Option */}
                <button
                  type="button"
                  disabled={isTransparent}
                  onClick={() => setExportFormat('mp4')}
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    isTransparent
                      ? 'opacity-45 cursor-not-allowed bg-white/[0.02] border-white/[0.06] text-[#6B7280]'
                      : exportFormat === 'mp4'
                      ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7] cursor-pointer'
                      : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white cursor-pointer'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>MP4 H.264</span>
                  </div>
                  <div className="text-[10px] mt-0.5 opacity-80">
                    {isTransparent ? 'Không hỗ trợ Alpha' : 'Video dựng chuẩn'}
                  </div>
                </button>

                {/* PNG Sequence RGBA Option */}
                <button
                  type="button"
                  onClick={() => setExportFormat('png_sequence')}
                  className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    exportFormat === 'png_sequence'
                      ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                      : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Archive className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>PNG Sequence</span>
                  </div>
                  <div className="text-[10px] mt-0.5 opacity-80">
                    .zip RGBA chuẩn Alpha 100%
                  </div>
                </button>

                {/* WebM Alpha Option */}
                <button
                  type="button"
                  disabled={!alphaCaps?.webmAlphaSupported}
                  onClick={() => {
                    if (alphaCaps?.webmAlphaSupported) setExportFormat('webm_alpha');
                  }}
                  title={alphaCaps?.detail || ''}
                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                    !alphaCaps?.webmAlphaSupported
                      ? 'opacity-45 cursor-not-allowed bg-white/[0.02] border-white/[0.06] text-[#6B7280]'
                      : exportFormat === 'webm_alpha'
                      ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7] cursor-pointer'
                      : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white cursor-pointer'
                  }`}
                >
                  <div className="text-xs font-bold flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>WebM Alpha</span>
                  </div>
                  <div className="text-[10px] mt-0.5 opacity-80 truncate">
                    {alphaCaps?.webmAlphaSupported
                      ? `${alphaCaps.encoderName} · yuva420p`
                      : 'Codec không khả dụng'}
                  </div>
                </button>
              </div>

              {isTransparent && !alphaCaps?.webmAlphaSupported && alphaCaps?.detail && (
                <div className="text-[11px] text-[#9CA3AF] leading-relaxed">
                  {alphaCaps.detail}
                </div>
              )}
            </div>
          )}

          {/* Resolution Quality Tier (Preset Mode Only) */}
          {!isExporting && !result && config.canvasMode === 'preset' && (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-[#D1D5DB]">
                Chất lượng Preset (Fixed-Timestep 30fps)
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                {(['1080p', '720p'] as const).map((preset) => {
                  const spec =
                    GALLERY_3D_ASPECT_SPECS[config.aspectRatio] ?? GALLERY_3D_ASPECT_SPECS['16:9'];
                  const pDims = preset === '1080p' ? spec.res1080 : spec.res720;
                  const active = resolution === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setResolution(preset)}
                      className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-white/[0.04] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      <div className="text-xs font-bold text-[#F5F5F7]">
                        {preset === '1080p' ? '1080p Full HD' : '720p HD Nhanh'}
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        {pDims.width}×{pDims.height} · 30fps
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Resolution & Safe Area Warnings */}
          {(!validation.valid || validation.warnings.length > 0 || safeAreaWarnings.length > 0) &&
            !result && (
              <div className="space-y-1.5">
                {!validation.valid && validation.blockingError && (
                  <div className="p-2.5 rounded-xl bg-red-500/12 border border-red-500/35 text-xs text-red-200 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                    <span>{validation.blockingError}</span>
                  </div>
                )}
                {validation.warnings.map((w, idx) => (
                  <div
                    key={`val_${idx}`}
                    className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2"
                  >
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>{w}</span>
                  </div>
                ))}
                {safeAreaWarnings
                  .filter((sw) => sw.severity === 'warning')
                  .map((sw) => (
                    <div
                      key={sw.id}
                      className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{sw.message}</span>
                    </div>
                  ))}
              </div>
            )}

          {/* Export Progress */}
          {isExporting && progress && (
            <div className="space-y-2.5 py-2">
              <div className="flex items-center justify-between text-xs">
                <span className="flex items-center gap-2 text-[#E5E7EB]">
                  <Loader2 className="w-4 h-4 text-[#D4A359] animate-spin" />
                  <span>{progress.message}</span>
                </span>
                <span className="font-mono-tabular font-bold text-[#D4A359]">
                  {progress.percent}%
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  className="h-full bg-[#D4A359] transition-all duration-200"
                  style={{ width: `${Math.max(2, progress.percent)}%` }}
                />
              </div>
              <div className="text-[11px] font-mono-tabular text-[#9CA3AF] text-right">
                Khung {progress.currentFrame} / {progress.totalFrames}
              </div>
            </div>
          )}

          {/* Error */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/12 border border-red-500/35 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Done Result */}
          {result && resultUrl && (
            <div className="space-y-3">
              <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2 font-semibold">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span>
                    Đã xuất {result.width}×{result.height} ({result.pipelineUsed.toUpperCase()})
                    {result.transparent ? ' · Alpha' : ''}
                  </span>
                </span>
                <span className="font-mono-tabular text-emerald-300 shrink-0">
                  {(result.blob.size / (1024 * 1024)).toFixed(1)} MB
                </span>
              </div>

              {result.format === 'png_sequence' ? (
                <div className="rounded-xl bg-[#0D0F14] border border-white/[0.08] p-3.5 text-xs text-[#D1D5DB] space-y-1">
                  <div className="font-semibold text-[#F5F5F7]">
                    Gói chuỗi ảnh PNG Sequence ({result.fileName})
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Gồm {Math.round(result.durationSec * result.fps)} khung PNG RGBA độ phân giải{' '}
                    {result.width}×{result.height}px kèm tệp metadata `sequence_manifest.json`. Có thể
                    kéo thẳng vào Premiere, After Effects, DaVinci Resolve hoặc CapCut.
                  </p>
                </div>
              ) : (
                <video
                  src={resultUrl}
                  controls
                  playsInline
                  style={
                    result.transparent
                      ? {
                          backgroundImage:
                            'linear-gradient(45deg, #1b1e26 25%, transparent 25%), linear-gradient(-45deg, #1b1e26 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b1e26 75%), linear-gradient(-45deg, transparent 75%, #1b1e26 75%)',
                          backgroundSize: '16px 16px',
                          backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                          backgroundColor: '#111319',
                        }
                      : undefined
                  }
                  className="w-full max-h-[240px] rounded-xl bg-black border border-white/10"
                />
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-white/[0.08] bg-[#101217] flex items-center justify-end gap-2.5 shrink-0">
          {isExporting ? (
            <button
              type="button"
              onClick={handleCancelOrClose}
              className="min-h-[38px] px-4 rounded-xl bg-red-500/20 hover:bg-red-500/30 border border-red-500/40 text-xs font-semibold text-red-200 cursor-pointer"
            >
              Hủy xuất
            </button>
          ) : result && resultUrl ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-[#D1D5DB] cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handleStartExport}
                className="min-h-[38px] px-4 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-[#F5F5F7] cursor-pointer"
              >
                Xuất lại
              </button>
              <button
                type="button"
                onClick={handleDownload}
                className="min-h-[38px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Tải lại {formatLabel}</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[38px] px-4 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-xs font-semibold text-[#D1D5DB] cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={photos.length === 0 || !validation.valid}
                onClick={handleStartExport}
                className="min-h-[38px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Xuất {formatLabel}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
