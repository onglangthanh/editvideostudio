import React, { useMemo, useState } from 'react';
import {
  Crosshair,
  Grid,
  Maximize2,
  Pause,
  Play,
  RotateCcw,
  Scan,
  SkipBack,
  SkipForward,
  Sparkles,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../audio-engine/AudioPlaybackEngine';
import { PreviewCanvas } from '../preview/PreviewCanvas';
import {
  AspectRatio,
  AudioClip,
  MediaAsset,
  ProjectState,
  TextClip,
  TimelineClip,
  TimelineTrack,
} from '../types/studio';
import { CubeLutAsset } from '../types/template';
import { formatTimecode } from '../utils/timecode';

export interface StudioDragAssetPayload {
  kind: 'media' | 'title_template' | 'motion_title' | 'mov' | 'logo' | 'shape' | 'music' | 'lut' | 'background';
  id: string;
  label?: string;
}

interface CanvasCenterStageProps {
  clips: TimelineClip[];
  media: MediaAsset[];
  tracks?: TimelineTrack[];
  globalColor?: ProjectState['globalColor'];
  luts?: CubeLutAsset[];
  aspectRatio: AspectRatio;
  playheadTime: number;
  totalDuration: number;
  isPlaying: boolean;
  selectedClipIds: string[];
  canvasZoom: 'fit' | number;
  isPreviewFull: boolean;
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onChangeCanvasZoom: (zoom: 'fit' | number) => void;
  onChangePreviewFull: (open: boolean) => void;
  onSetPlayheadTime: (t: number) => void;
  onSetIsPlaying: (playing: boolean) => void;
  onSetAspectRatio: (ratio: AspectRatio) => void;
  onSelectClip: (clipId: string) => void;
  onUpdateClipPosition: (clipId: string, x: number, y: number, recordHistory: boolean) => void;
  onUpdateClipPatch?: (
    clipId: string,
    patch: Partial<TimelineClip>,
    recordHistory: boolean
  ) => void;
  onOpenClipEditor?: (clip: TextClip) => void;
  onDropAssetPayload?: (payload: StudioDragAssetPayload) => void;
  onPrevScene?: () => void;
  onNextScene?: () => void;
  onEmptyGenerate?: () => void;
  emptyActionLabel?: string;
  emptyHeadline?: string;
  statusBanner?: React.ReactNode;
  extraTransportSlot?: React.ReactNode;
  disableCanvasTransform?: boolean;
}

export const CanvasCenterStage: React.FC<CanvasCenterStageProps> = ({
  clips,
  media,
  tracks,
  globalColor,
  luts,
  aspectRatio,
  playheadTime,
  totalDuration,
  isPlaying,
  selectedClipIds,
  canvasZoom,
  isPreviewFull,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onChangeCanvasZoom,
  onChangePreviewFull,
  onSetPlayheadTime,
  onSetIsPlaying,
  onSetAspectRatio,
  onSelectClip,
  onUpdateClipPosition,
  onUpdateClipPatch,
  onOpenClipEditor,
  onDropAssetPayload,
  onPrevScene,
  onNextScene,
  onEmptyGenerate,
  emptyActionLabel = 'Tạo Preview ngay',
  emptyHeadline = 'Chọn tài nguyên từ thư viện bên trái hoặc kéo trực tiếp vào khung hình',
  statusBanner,
  extraTransportSlot,
  disableCanvasTransform = false,
}) => {
  const [showSafeArea, setShowSafeArea] = useState(true);
  const [showCenterGuides, setShowCenterGuides] = useState(true);
  const [showAlignmentGrid, setShowAlignmentGrid] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const audioClips = useMemo(
    () => clips.filter((c): c is AudioClip => c.type === 'audio'),
    [clips]
  );

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onDropAssetPayload) return;
    if (e.dataTransfer.types.includes('application/x-studio-asset')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (!isDragOver) setIsDragOver(true);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    setIsDragOver(false);
    if (!onDropAssetPayload) return;
    const raw = e.dataTransfer.getData('application/x-studio-asset');
    if (!raw) return;
    e.preventDefault();
    try {
      const parsed = JSON.parse(raw) as StudioDragAssetPayload;
      if (parsed && parsed.kind && parsed.id) {
        onDropAssetPayload(parsed);
      }
    } catch {
      // ignore invalid drag data
    }
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col bg-[#08090C] overflow-hidden relative"
      onDragOver={handleDragOver}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
    >
      {/* Top Canvas Micro-Bar: Aspect Ratio + Guides + Grid + Status */}
      <div className="h-8 px-2.5 border-b border-white/[0.07] bg-[#101218] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1">
          {(['16:9', '9:16', '4:5', '1:1'] as AspectRatio[]).map((ratio) => (
            <button
              key={ratio}
              type="button"
              onClick={() => onSetAspectRatio(ratio)}
              title={`Chuyển tỷ lệ khung hình ${ratio}`}
              className={`h-5 px-1.5 rounded text-[10.5px] font-mono-tabular font-medium cursor-pointer transition-colors ${
                aspectRatio === ratio
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
              }`}
            >
              {ratio}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSafeArea((v) => !v)}
            title="Bật/tắt Vùng an toàn (Safe Area)"
            className={`h-5 px-1.5 rounded text-[10.5px] inline-flex items-center gap-1 cursor-pointer ${
              showSafeArea
                ? 'bg-[#D4A359]/18 text-[#E4B872]'
                : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Scan className="w-3 h-3" />
            <span className="hidden xl:inline">Safe</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCenterGuides((v) => !v)}
            title="Bật/tắt Đường gióng tâm"
            className={`h-5 px-1.5 rounded text-[10.5px] inline-flex items-center gap-1 cursor-pointer ${
              showCenterGuides
                ? 'bg-[#D4A359]/18 text-[#E4B872]'
                : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Crosshair className="w-3 h-3" />
            <span className="hidden xl:inline">Tâm</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAlignmentGrid((v) => !v)}
            title="Bật/tắt Lưới căn chỉnh 3x3"
            className={`h-5 px-1.5 rounded text-[10.5px] inline-flex items-center gap-1 cursor-pointer ${
              showAlignmentGrid
                ? 'bg-[#D4A359]/18 text-[#E4B872]'
                : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
            }`}
          >
            <Grid className="w-3 h-3" />
            <span className="hidden xl:inline">Lưới</span>
          </button>
          <button
            type="button"
            onClick={() => onChangePreviewFull(true)}
            title="Xem toàn màn hình"
            className="w-5 h-5 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
        </div>
      </div>

      {statusBanner && <div className="shrink-0">{statusBanner}</div>}

      {/* Main Preview Canvas Stage */}
      <div className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
        <PreviewCanvas
          clips={clips}
          media={media}
          tracks={tracks}
          globalColor={globalColor}
          luts={luts}
          aspectRatio={aspectRatio}
          playheadTime={playheadTime}
          totalDuration={Math.max(1, totalDuration)}
          isPlaying={isPlaying}
          selectedClipIds={selectedClipIds}
          canUndo={canUndo}
          canRedo={canRedo}
          onUndo={onUndo}
          onRedo={onRedo}
          onSetPlayheadTime={onSetPlayheadTime}
          onSetIsPlaying={onSetIsPlaying}
          onSetAspectRatio={onSetAspectRatio}
          onSelectClip={onSelectClip}
          onUpdateClipPosition={onUpdateClipPosition}
          onUpdateClipPatch={onUpdateClipPatch}
          onOpenClipEditor={onOpenClipEditor}
          onOpenTextProperties={onOpenClipEditor}
          hideHeader
          ultraCompactBar
          hideTopRatioControls
          disableCanvasTransform={disableCanvasTransform}
          canvasZoom={canvasZoom}
          onChangeCanvasZoom={onChangeCanvasZoom}
          previewFullOpen={isPreviewFull}
          onPreviewFullChange={onChangePreviewFull}
          showSafeArea={showSafeArea}
          onToggleSafeArea={() => setShowSafeArea((v) => !v)}
          showCenterGuides={showCenterGuides}
          onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
          showAlignmentGrid={showAlignmentGrid}
          onToggleAlignmentGrid={() => setShowAlignmentGrid((v) => !v)}
        />

        {/* Quick Empty-State Overlay inside true aspect frame when no clips exist */}
        {clips.length === 0 && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="pointer-events-auto max-w-xs rounded-xl bg-[#101218]/90 border border-white/[0.1] p-4 text-center space-y-2.5">
              <p className="text-xs text-[#D1D5DB] leading-relaxed">{emptyHeadline}</p>
              {onEmptyGenerate && (
                <button
                  type="button"
                  onClick={onEmptyGenerate}
                  className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{emptyActionLabel}</span>
                </button>
              )}
            </div>
          </div>
        )}

        {isDragOver && (
          <div className="pointer-events-none absolute inset-2 rounded-xl border-2 border-dashed border-[#E4B872] bg-[#D4A359]/10 flex items-center justify-center z-30">
            <span className="px-3 py-1.5 rounded-lg bg-[#0B0C0E]/90 border border-[#E4B872]/50 text-xs font-semibold text-[#E4B872]">
              Thả vào đây để chèn lên Canvas &amp; Timeline
            </span>
          </div>
        )}
      </div>

      {/* Audio Engine synced to preview */}
      <AudioPlaybackEngine
        audioClips={audioClips}
        media={media}
        playheadTime={playheadTime}
        isPlaying={isPlaying}
      />

      {/* Bottom Canvas Transport Bar */}
      <div className="h-9 px-2.5 border-t border-white/[0.07] bg-[#101218] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              onSetPlayheadTime(0);
              onSetIsPlaying(true);
            }}
            title="Phát lại từ đầu"
            className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[#D1D5DB] hover:text-white flex items-center justify-center cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          {onPrevScene && (
            <button
              type="button"
              onClick={onPrevScene}
              title="Cảnh trước"
              className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[#D1D5DB] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            disabled={clips.length === 0}
            onClick={() => {
              if (!isPlaying && playheadTime >= Math.max(0.1, totalDuration) - 0.05) {
                onSetPlayheadTime(0);
              }
              onSetIsPlaying(!isPlaying);
            }}
            title={isPlaying ? 'Tạm dừng' : 'Phát Preview'}
            className="h-7 px-3 rounded-md bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 text-[#0B0C0E] text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Dừng' : 'Phát'}</span>
          </button>

          {onNextScene && (
            <button
              type="button"
              onClick={onNextScene}
              title="Cảnh sau"
              className="w-7 h-7 rounded-md bg-white/[0.05] hover:bg-white/[0.12] text-[#D1D5DB] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
          )}

          {extraTransportSlot}
        </div>

        <div className="font-mono-tabular text-[11px] text-[#D1D5DB] whitespace-nowrap">
          <span className="text-white font-semibold">{formatTimecode(playheadTime)}</span>
          <span className="text-[#6B7280] mx-1">/</span>
          <span className="text-[#9CA3AF]">{formatTimecode(totalDuration)}</span>
        </div>
      </div>
    </div>
  );
};
