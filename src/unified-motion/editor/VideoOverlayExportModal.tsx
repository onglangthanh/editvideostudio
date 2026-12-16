import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Film, Layers, Loader2, X } from 'lucide-react';
import { MotionUserInputs } from '../../motion-studio/types';
import { MotionTitleAspectRatio } from '../../motion-title-studio/types';
import { triggerBlobDownload } from '../motionPackCodec';
import { UniversalMotionTemplate } from '../universalTypes';
import {
  exportUniversalVideoOverlay,
  OverlayExportCapabilities,
  OverlayExportFormat,
  OverlayExportProgress,
  OverlayExportResolution,
  OverlayExportResult,
  probeOverlayExportCapabilities,
} from '../videoOverlayExporter';

interface VideoOverlayExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  template: UniversalMotionTemplate;
  aspectRatio: MotionTitleAspectRatio;
  customDimensions?: { width: number; height: number };
  userValues: Record<string, string>;
  userColors: Record<string, string>;
  userLogos: Record<string, string>;
  selectedVariantId?: string;
  motionGraphicInputs?: MotionUserInputs;
}

export const VideoOverlayExportModal: React.FC<VideoOverlayExportModalProps> = ({
  isOpen,
  onClose,
  template,
  aspectRatio,
  customDimensions,
  userValues,
  userColors,
  userLogos,
  selectedVariantId,
  motionGraphicInputs,
}) => {
  const [format, setFormat] = useState<OverlayExportFormat>('mp4');
  const [resolution, setResolution] = useState<OverlayExportResolution>('1080p');
  const [exportRatio, setExportRatio] = useState<MotionTitleAspectRatio>(aspectRatio);
  const [transparentBg, setTransparentBg] = useState<boolean>(
    template.composition.background.mode === 'transparent'
  );
  const [caps, setCaps] = useState<OverlayExportCapabilities | null>(null);
  const [probing, setProbing] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<OverlayExportProgress | null>(null);
  const [result, setResult] = useState<OverlayExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!isOpen) {
      abortRef.current?.abort();
      abortRef.current = null;
      setExporting(false);
      setResult(null);
      setError(null);
      setProgress(null);
      return;
    }
    setExportRatio(aspectRatio);
    setResult(null);
    setError(null);
    setProgress(null);
    setTransparentBg(template.composition.background.mode === 'transparent');
    setProbing(true);
    void probeOverlayExportCapabilities(true)
      .then((c) => setCaps(c))
      .finally(() => setProbing(false));
  }, [isOpen, aspectRatio, template.metadata.id, template.composition.background.mode]);

  // Clear previous export result if user changes ratio, format, resolution, or transparency inside modal
  useEffect(() => {
    if (!isOpen || exporting) return;
    setResult(null);
    setError(null);
    setProgress(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    exportRatio,
    format,
    resolution,
    transparentBg,
    userValues,
    userColors,
    userLogos,
    selectedVariantId,
    motionGraphicInputs,
  ]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const handleStart = async () => {
    setExporting(true);
    setError(null);
    setResult(null);
    setProgress(null);
    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const res = await exportUniversalVideoOverlay({
        template,
        aspectRatio: exportRatio,
        customDimensions,
        format,
        resolution,
        transparentBackground: format === 'mp4' ? false : transparentBg,
        userValues,
        userColors,
        userLogos,
        selectedVariantId,
        motionGraphicInputs,
        signal: ac.signal,
        onProgress: (p) => setProgress(p),
      });
      if (ac.signal.aborted) return;
      setResult(res);
      triggerBlobDownload(res.blob, res.fileName);
    } catch (err) {
      if (ac.signal.aborted) {
        setError('Đã hủy quá trình xuất.');
      } else {
        setError(err instanceof Error ? err.message : 'Lỗi xuất Video Overlay.');
      }
    } finally {
      setExporting(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-[#111318] border border-white/12 shadow-2xl overflow-hidden text-xs">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">Xuất Video / Overlay</h3>
            <p className="text-[11px] text-[#94A3B8] truncate">
              {template.metadata.name} · {template.composition.durationSec.toFixed(1)}s
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={onClose}
            className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 disabled:opacity-40 flex items-center justify-center text-[#9CA3AF] hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          {/* Format Selection */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-[#9CA3AF]">
              Định dạng xuất
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => setFormat('mp4')}
                className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                  format === 'mp4'
                    ? 'border-[#D4A359] bg-[#D4A359]/12'
                    : 'border-white/10 bg-[#0B0C0E] hover:border-white/25'
                }`}
              >
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Film className="w-3.5 h-3.5 text-[#D4A359]" /> MP4 (H.264)
                </div>
                <div className="text-[10.5px] text-[#94A3B8] mt-1">
                  Tương thích mọi nền tảng
                </div>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  setFormat('png_sequence');
                  setTransparentBg(true);
                }}
                className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors ${
                  format === 'png_sequence'
                    ? 'border-[#D4A359] bg-[#D4A359]/12'
                    : 'border-white/10 bg-[#0B0C0E] hover:border-white/25'
                }`}
              >
                <div className="font-semibold text-white flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5 text-emerald-400" /> PNG Sequence
                </div>
                <div className="text-[10.5px] text-[#94A3B8] mt-1">
                  Chuỗi ảnh RGBA nền trong suốt (.zip)
                </div>
              </button>

              <button
                type="button"
                disabled={exporting || probing || !caps?.webmAlpha.supported}
                onClick={() => {
                  setFormat('webm_alpha');
                  setTransparentBg(true);
                }}
                title={caps?.webmAlpha.reason || 'Đang kiểm tra hỗ trợ codec WebM Alpha'}
                className={`p-2.5 rounded-xl border text-left transition-colors ${
                  !caps?.webmAlpha.supported
                    ? 'border-white/5 bg-[#0B0C0E]/50 opacity-50 cursor-not-allowed'
                    : format === 'webm_alpha'
                      ? 'border-[#D4A359] bg-[#D4A359]/12 cursor-pointer'
                      : 'border-white/10 bg-[#0B0C0E] hover:border-white/25 cursor-pointer'
                }`}
              >
                <div className="font-semibold text-white">WebM Alpha</div>
                <div className="text-[10.5px] text-[#94A3B8] mt-1">
                  {probing
                    ? 'Đang kiểm tra codec...'
                    : caps?.webmAlpha.supported
                      ? `Hỗ trợ (${caps.webmAlpha.encoderName})`
                      : 'Không hỗ trợ trên engine này'}
                </div>
              </button>
            </div>

            {caps && !caps.webmAlpha.supported && (
              <p className="text-[10.5px] text-[#94A3B8] pt-0.5">
                {caps.webmAlpha.reason}
              </p>
            )}
          </div>

          {/* Aspect Ratio & Resolution */}
          <div className="grid grid-cols-2 gap-3">
            <label className="space-y-1">
              <span className="text-[11px] text-[#9CA3AF]">Tỷ lệ khung hình</span>
              <select
                disabled={exporting}
                value={exportRatio}
                onChange={(e) => setExportRatio(e.target.value as MotionTitleAspectRatio)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white"
              >
                <option value="16:9">16:9 Ngang</option>
                <option value="9:16">9:16 Dọc</option>
                <option value="1:1">1:1 Vuông</option>
                {customDimensions && (
                  <option value="custom">
                    Custom ({customDimensions.width}×{customDimensions.height})
                  </option>
                )}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[11px] text-[#9CA3AF]">Độ phân giải</span>
              <select
                disabled={exporting}
                value={resolution}
                onChange={(e) => setResolution(e.target.value as OverlayExportResolution)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white"
              >
                <option value="1080p">1080p Full HD</option>
                <option value="720p">720p HD</option>
              </select>
            </label>
          </div>

          {format !== 'mp4' && (
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
              <span className="text-[#E2E8F0]">Xuất kênh Alpha trong suốt (Transparent Background)</span>
              <input
                type="checkbox"
                checked={transparentBg}
                onChange={(e) => setTransparentBg(e.target.checked)}
                className="accent-[#D4A359] w-4 h-4"
              />
            </label>
          )}

          {/* Progress */}
          {progress && exporting && (
            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-[#E2E8F0] flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4A359]" />
                  {progress.message}
                </span>
                <span className="font-mono tabular-nums text-[#E4B872]">
                  {progress.percent}%
                </span>
              </div>
              <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                <div
                  style={{ width: `${progress.percent}%` }}
                  className="h-full bg-[#D4A359] transition-all"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-950/35 border border-rose-500/40 text-rose-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {result && (
            <div className="p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/40 text-emerald-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <div className="min-w-0">
                  <div className="font-semibold truncate">{result.fileName}</div>
                  <div className="text-[10.5px] opacity-80 tabular-nums">
                    Đã tự động tải về · {result.width}×{result.height} · {(result.blob.size / (1024 * 1024)).toFixed(2)} MB
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => triggerBlobDownload(result.blob, result.fileName)}
                className="min-h-[36px] px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0B0C0E] font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Tải lại
              </button>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-white/10 bg-[#0B0C0E] flex items-center justify-end gap-2">
          {exporting ? (
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="min-h-[36px] px-4 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold cursor-pointer"
            >
              Hủy xuất
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[36px] px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] text-[#E2E8F0] font-medium cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                onClick={handleStart}
                className="min-h-[36px] px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Bắt đầu xuất
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
