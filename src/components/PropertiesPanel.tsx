import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Clock,
  Crosshair,
  Lock,
  Plus,
  Scan,
  Shapes,
  Sliders,
  Sparkles,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  AdjustmentClip,
  AspectRatio,
  AudioClip,
  BrandKitConfig,
  CaptionClipPayload,
  ColorAdjustments,
  LowerThirdLine,
  MediaAsset,
  OverlayBlendMode,
  OverlayClip,
  ProjectState,
  ShapeGraphicConfig,
  SlowMotionMode,
  SlowMotionQualityReport,
  SubtitleAnimation,
  SubtitleDisplayMode,
  TextClip,
  TimelineClip,
  TransitionType,
  VideoClip,
} from '../types/studio';
import { TransitionGalleryModal } from '../transitions/TransitionGalleryModal';
import { normalizeTransitionId } from '../transitions/transitionCatalog';
import {
  getLiveAvailableTransitions,
  getLiveTransitionRegistry,
} from '../transitions/transitionClient';
import {
  CubeLutAsset,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleTemplateAccessConfig,
} from '../types/template';
import {
  createBuiltInWarmWoodLut,
  parseCubeLutText,
} from '../color-engine/cubeLutParser';
import {
  listCubeLutsFromDb,
  saveCubeLutToDb,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import {
  RESOURCE_SCOPE_META,
  evaluateLutAccess,
} from '../utils/fontAccessControl';
import { syncCaptionWordsWithText } from '../auto-captions/subtitleGenerator';
import { scaleLowerThirdConfig } from '../utils/canvasOverlayRenderer';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { clamp, formatTimecode, roundTime } from '../utils/timecode';
import {
  computeVideoDrawMetrics,
  getReferenceDimensionsForAspectRatio,
  isVideoPanAllowed,
  resolveVideoSourceDimensions,
} from '../utils/videoFrameMath';
import {
  calculateSlowMotionDuration,
  clampVideoSpeed,
  computeDynamicSlowMotionTargetFps,
  normalizeSourceFps,
} from '../utils/videoSpeedMath';
import { analyzeClipSlowMotionFeasibility } from '../render-engine/opticalFlowInterpolator';
import { TextEffectsEditor } from './TextEffectsEditor';
import { TitleAnimationPicker } from './TitleAnimationPicker';
import { ColorAndDuotoneEditor } from './editor-tools/ColorAndDuotoneEditor';
import type { PropertiesFocusSection } from './editor-tools/LeftToolPanel';
import { VisualFontPicker } from '../template-admin/VisualFontPicker';
import { MotionTitleUserEditor } from '../motion-title-studio/components/MotionTitleUserEditor';
import { MotionTitleAspectRatio } from '../motion-title-studio/types';
import { CompatibilityReportModal } from '../unified-motion/editor/CompatibilityReportModal';
import { UnifiedTemplateBrowserModal } from '../unified-motion/editor/UnifiedTemplateBrowserModal';
import {
  ImportedTemplatePackageResult,
  parseImportedUniversalTemplateFile,
} from '../unified-motion/motionPackCodec';
import { universalToMotionTitle } from '../unified-motion/universalAdapter';
import { saveImportedUniversalTemplate } from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';

interface PropertiesPanelProps {
  selectedClip: TimelineClip | null;
  selectedCount: number;
  media: MediaAsset[];
  totalDuration: number;
  brandKit: BrandKitConfig;
  aspectRatio?: AspectRatio;
  playheadTime?: number;
  onSeekPlayhead?: (time: number) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onSetVideoSpeed?: (
    clipId: string,
    speed: number,
    options?: { slowMotionMode?: SlowMotionMode; preserveMode?: boolean }
  ) => void;
  onReorderVideoClip: (clipId: string, direction: 'left' | 'right') => void;
  onReorderLayerClip?: (clipId: string, direction: 'forward' | 'backward') => void;
  onOpenAutoCaptions?: () => void;
  onOpenMotionTitleStudio?: () => void;
  onApplySubtitleStyleToAll?: (
    textPatch: Partial<TextClip>,
    captionPatch?: Partial<Omit<CaptionClipPayload, 'words'>>
  ) => void;
  clipCount?: number;
  globalColor?: ProjectState['globalColor'];
  onUpdateGlobalColor?: (next: ProjectState['globalColor']) => void;
  onSetAspectRatio?: (ratio: AspectRatio) => void;
  showSafeArea?: boolean;
  onToggleSafeArea?: () => void;
  showCenterGuides?: boolean;
  onToggleCenterGuides?: () => void;
  onUpdateShapeOverlay?: (
    clipId: string,
    config: ShapeGraphicConfig,
    recordHistory?: boolean
  ) => Promise<void> | void;
  onAddQuickText?: () => void;
  onAddAdjustmentLayer?: () => void;
  focusSection?: PropertiesFocusSection;
  focusTrigger?: number;
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = ({
  selectedClip,
  selectedCount,
  media,
  totalDuration,
  brandKit,
  aspectRatio = '16:9',
  playheadTime,
  onSeekPlayhead,
  onUpdateClip: rawOnUpdateClip,
  onSetVideoSpeed,
  onReorderLayerClip,
  onOpenAutoCaptions,
  onOpenMotionTitleStudio,
  onApplySubtitleStyleToAll,
  clipCount = 0,
  globalColor,
  onUpdateGlobalColor,
  onSetAspectRatio,
  showSafeArea = false,
  onToggleSafeArea,
  showCenterGuides = false,
  onToggleCenterGuides,
  onUpdateShapeOverlay,
  onAddQuickText,
  onAddAdjustmentLayer,
  focusSection = 'default',
  focusTrigger = 0,
}) => {
  const [selectedLtLineIdx, setSelectedLtLineIdx] = useState(0);
  const [availableLuts, setAvailableLuts] = useState<CubeLutAsset[]>(() => [
    createBuiltInWarmWoodLut(),
  ]);
  const [lutUploadNotice, setLutUploadNotice] = useState<string | null>(null);
  const [lutPermissionNotice, setLutPermissionNotice] = useState<string | null>(null);
  const [accessConfig, setAccessConfig] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [sessionInfo, setSessionInfo] = useState(() => getStudioSessionInfo());
  const [inspectorMode, setInspectorMode] = useState<'basic' | 'advanced'>('basic');
  const [transitionGalleryOpen, setTransitionGalleryOpen] = useState(false);
  const [slowCheckBusyClipId, setSlowCheckBusyClipId] = useState<string | null>(null);
  const slowCheckAbortRef = useRef<AbortController | null>(null);
  const lutFileInputRef = useRef<HTMLInputElement>(null);
  const textEditSessionRecordedRef = useRef<boolean>(false);
  const [motionBrowserClipId, setMotionBrowserClipId] = useState<string | null>(null);
  const [motionImportReport, setMotionImportReport] = useState<{
    clipId: string;
    result: ImportedTemplatePackageResult;
  } | null>(null);
  const motionImportInputRef = useRef<HTMLInputElement>(null);
  const motionImportTargetIdRef = useRef<string | null>(null);
  const colorSectionRef = useRef<HTMLDivElement>(null);
  const effectsSectionRef = useRef<HTMLDivElement>(null);
  const animationSectionRef = useRef<HTMLDivElement>(null);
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
  }, []);
  useEffect(() => {
    let active = true;
    const refreshLuts = () => {
      listCubeLutsFromDb()
        .then((items) => {
          if (!active) return;
          const warm = createBuiltInWarmWoodLut();
          setAvailableLuts([warm, ...items.filter((i) => i.id !== warm.id)]);
        })
        .catch(() => {});
    };
    refreshLuts();
    const unsub = subscribeCubeLutsChange(refreshLuts);
    return () => {
      active = false;
      unsub();
    };
  }, []);
  useEffect(() => {
    setSelectedLtLineIdx(0);
    setLutUploadNotice(null);
    setLutPermissionNotice(null);
    textEditSessionRecordedRef.current = false;
    slowCheckAbortRef.current?.abort();
    setSlowCheckBusyClipId(null);
    return () => {
      slowCheckAbortRef.current?.abort();
    };
  }, [selectedClip?.id]);

  useEffect(() => {
    if (!focusSection || focusSection === 'default') return;
    const targetRef =
      focusSection === 'color'
        ? colorSectionRef
        : focusSection === 'effects'
        ? effectsSectionRef
        : animationSectionRef;
    const timer = window.setTimeout(() => {
      targetRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [focusSection, focusTrigger, selectedClip?.id]);

  if (!selectedClip) {
    const ratioLabel =
      aspectRatio === '16:9'
        ? '1920 × 1080 px'
        : aspectRatio === '9:16'
        ? '1080 × 1920 px'
        : aspectRatio === '4:5'
        ? '1080 × 1350 px'
        : '1080 × 1080 px';

    return (
      <div className="h-full overflow-y-auto p-3.5 space-y-3.5 text-xs">
        <div className="pb-2 border-b border-white/[0.08]">
          <div className="text-[11px] font-medium text-[#D4A359]">
            Thuộc tính Canvas &amp; Dự án
          </div>
          <div className="text-sm font-semibold text-[#F5F5F7] mt-0.5">
            Thiết lập tổng thể
          </div>
          <div className="text-[10.5px] text-[#9CA3AF] mt-1 font-mono-tabular">
            {ratioLabel} · {formatTimecode(totalDuration, false)} · {clipCount} lớp
          </div>
        </div>

        {/* Aspect Ratio Selector */}
        {onSetAspectRatio && (
          <section className="space-y-2">
            <h4 className="text-[11px] font-semibold text-[#9CA3AF]">
              Tỷ lệ khung hình (Aspect Ratio)
            </h4>
            <div className="grid grid-cols-4 gap-1.5">
              {(['16:9', '9:16', '4:5', '1:1'] as AspectRatio[]).map((ratio) => (
                <button
                  key={ratio}
                  type="button"
                  onClick={() => onSetAspectRatio(ratio)}
                  className={`min-h-[32px] rounded-lg border text-[11px] font-mono-tabular font-semibold transition-colors cursor-pointer ${
                    aspectRatio === ratio
                      ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                      : 'bg-[#111317] hover:bg-[#1B1E25] border-white/10 text-[#D1D5DB]'
                  }`}
                >
                  {ratio}
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Safe Area & Guides */}
        {(onToggleSafeArea || onToggleCenterGuides) && (
          <section className="space-y-2 pt-2 border-t border-white/[0.06]">
            <h4 className="text-[11px] font-semibold text-[#9CA3AF]">
              Lưới &amp; Căn chỉnh Canvas
            </h4>
            <div className="grid grid-cols-2 gap-1.5">
              {onToggleSafeArea && (
                <button
                  type="button"
                  onClick={onToggleSafeArea}
                  aria-pressed={showSafeArea}
                  className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    showSafeArea
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#111317] hover:bg-[#1B1E25] border-white/10 text-[#D1D5DB]'
                  }`}
                >
                  <Scan className="w-3.5 h-3.5" />
                  <span>Safe Area</span>
                </button>
              )}
              {onToggleCenterGuides && (
                <button
                  type="button"
                  onClick={onToggleCenterGuides}
                  aria-pressed={showCenterGuides}
                  className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                    showCenterGuides
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#111317] hover:bg-[#1B1E25] border-white/10 text-[#D1D5DB]'
                  }`}
                >
                  <Crosshair className="w-3.5 h-3.5" />
                  <span>Center Guides</span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Quick Create Buttons */}
        {(onAddQuickText || onAddAdjustmentLayer) && (
          <section className="space-y-2 pt-2 border-t border-white/[0.06]">
            <h4 className="text-[11px] font-semibold text-[#9CA3AF]">Thêm nhanh lớp mới</h4>
            <div className="grid grid-cols-2 gap-1.5">
              {onAddQuickText && (
                <button
                  type="button"
                  onClick={onAddQuickText}
                  className="min-h-[34px] px-2 rounded-lg bg-[#191C23] hover:bg-[#232732] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Thêm Chữ</span>
                </button>
              )}
              {onAddAdjustmentLayer && (
                <button
                  type="button"
                  onClick={onAddAdjustmentLayer}
                  className="min-h-[34px] px-2 rounded-lg bg-[#191C23] hover:bg-[#232732] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center justify-center gap-1 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#C084FC]" />
                  <span>Adjustment</span>
                </button>
              )}
            </div>
          </section>
        )}

        {/* Global Color & Duotone */}
        {onUpdateGlobalColor && (
          <div ref={colorSectionRef} className="pt-2 border-t border-white/[0.06]">
            <ColorAndDuotoneEditor
              title="Màu tổng thể & Duotone"
              colorAdjustments={globalColor?.adjustments}
              onChange={(nextAdj) =>
                onUpdateGlobalColor({
                  ...(globalColor ?? { adjustments: { ...DEFAULT_COLOR_ADJUSTMENTS } }),
                  adjustments: nextAdj,
                })
              }
              onReset={() =>
                onUpdateGlobalColor({
                  ...(globalColor ?? { adjustments: { ...DEFAULT_COLOR_ADJUSTMENTS } }),
                  adjustments: { ...DEFAULT_COLOR_ADJUSTMENTS },
                })
              }
            />
          </div>
        )}

        <p className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
          Nhấp vào bất kỳ Video, Chữ, Hình khối hoặc Logo trên Canvas hoặc Timeline để chỉnh thông số chi tiết cho lớp đó.
        </p>
      </div>
    );
  }

  const isClipVisibleAtPlayhead =
    playheadTime === undefined ||
    (playheadTime >= selectedClip.startTime - 0.001 &&
      playheadTime < selectedClip.startTime + selectedClip.duration - 0.001);

  const ensureVisibleOnScreen = (
    startSec = selectedClip.startTime,
    durSec = selectedClip.duration
  ) => {
    if (!onSeekPlayhead || playheadTime === undefined) return;
    if (playheadTime < startSec - 0.001 || playheadTime >= startSec + durSec - 0.001) {
      onSeekPlayhead(
        roundTime(startSec + Math.min(0.25, Math.max(0.05, durSec * 0.35)))
      );
    }
  };

  const onUpdateClip = (
    clipId: string,
    patch: Partial<TimelineClip>,
    recordHistory = true
  ) => {
    rawOnUpdateClip(clipId, patch, recordHistory);
    if (
      selectedClip.type === 'text' ||
      selectedClip.type === 'overlay' ||
      selectedClip.type === 'adjustment'
    ) {
      const nextStart =
        patch.startTime !== undefined ? patch.startTime : selectedClip.startTime;
      const nextDur =
        patch.duration !== undefined ? patch.duration : selectedClip.duration;
      ensureVisibleOnScreen(nextStart, nextDur);
    }
  };

  const asset = media.find((m) => m.id === selectedClip.mediaId);
  const isAdvanced = inspectorMode === 'advanced';

  return (
    <div className="h-full overflow-y-auto p-3.5 space-y-4 text-xs">
      {/* Header */}
      <div className="pb-2.5 border-b border-white/8 space-y-2.5">
        <div>
          <div className="text-[11px] text-[#D4A359] font-medium">
            {selectedCount > 1
              ? `Đang chọn ${selectedCount} lớp (đang chỉnh lớp đầu)`
              : selectedClip.type === 'video'
              ? 'Thuộc tính Video'
              : selectedClip.type === 'overlay'
              ? selectedClip.trackId === 'track_overlay'
                ? 'Thuộc tính Logo'
                : 'Thuộc tính Overlay'
              : selectedClip.type === 'text'
              ? (selectedClip as TextClip).motionTitle
                ? 'Thuộc tính Motion Title'
                : (selectedClip as TextClip).captionData
                ? 'Thuộc tính Phụ đề AI'
                : 'Thuộc tính Tiêu đề'
              : selectedClip.type === 'adjustment'
              ? 'Thuộc tính Adjustment Layer'
              : selectedClip.trackId === 'track_sound'
              ? 'Thuộc tính Sound'
              : 'Thuộc tính Music'}
          </div>
          <div className="text-sm font-semibold text-[#F5F5F7] truncate mt-0.5">
            {selectedClip.name}
          </div>
        </div>

        {(selectedClip.type === 'text' ||
          selectedClip.type === 'overlay' ||
          selectedClip.type === 'adjustment') &&
          playheadTime !== undefined &&
          onSeekPlayhead && (
            <div>
              {isClipVisibleAtPlayhead ? (
                <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/12 border border-emerald-400/25 text-[10px] text-emerald-300">
                  <Sliders className="w-3 h-3 shrink-0 text-emerald-400" />
                  <span>Đang đồng bộ trực tiếp trên màn hình xem trước</span>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => ensureVisibleOnScreen()}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-semibold text-[#E8C587] text-left flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span>Đưa khung hình tới lớp này ({formatTimecode(selectedClip.startTime, false)})</span>
                  <span className="text-[10px] text-[#D4A359] shrink-0">Xem ngay</span>
                </button>
              )}
            </div>
          )}

        <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#0E1015] border border-white/10">
          <button
            type="button"
            onClick={() => setInspectorMode('basic')}
            className={`min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
              !isAdvanced
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
            }`}
          >
            Cơ bản
          </button>
          <button
            type="button"
            onClick={() => setInspectorMode('advanced')}
            className={`min-h-[30px] px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors cursor-pointer ${
              isAdvanced
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
            }`}
          >
            Nâng cao
          </button>
        </div>
      </div>

      {selectedClip.locked && (
        <div className="p-3 rounded-xl bg-[#D4A359]/12 border border-[#D4A359]/35 space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E8C587]">
            <Lock className="w-3.5 h-3.5 shrink-0" />
            <span>Thành phần khóa theo Mẫu (Template Lock)</span>
          </div>
          <p className="text-[11px] text-[#D1D5DB] leading-relaxed">
            Lớp này đang được khóa để giữ đúng nhận diện Thiện Linh Plywood (vị trí, thời lượng và hiệu ứng).
          </p>
          <button
            type="button"
            onClick={() => onUpdateClip(selectedClip.id, { locked: false }, true)}
            className="w-full min-h-[34px] px-3 py-1.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Unlock className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Mở khóa để chỉnh tay</span>
          </button>
        </div>
      )}

      {/* Common Timing Controls (Advanced) */}
      {isAdvanced && (selectedClip.type === 'video' || selectedClip.type === 'audio') && asset && (
        <section className="space-y-2.5">
          <h4 className="text-[11px] font-semibold text-[#9CA3AF]">Thời gian trên Timeline</h4>
          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="block">
              <span className="text-[11px] text-[#9CA3AF] block mb-1">Điểm In (nguồn)</span>
              <input
                type="number"
                min={0}
                max={Math.max(0, roundTime(selectedClip.outPoint - 0.25))}
                step={0.1}
                value={roundTime(selectedClip.inPoint)}
                onChange={(e) => {
                  const clipSpeed =
                    selectedClip.type === 'video'
                      ? clampVideoSpeed((selectedClip as VideoClip).speed)
                      : 1;
                  const nextIn = Math.max(
                    0,
                    Math.min(selectedClip.outPoint - 0.25, Number(e.target.value) || 0)
                  );
                  const nextDur = roundTime(
                    Math.max(0.25, (selectedClip.outPoint - nextIn) / clipSpeed)
                  );
                  onUpdateClip(
                    selectedClip.id,
                    { inPoint: roundTime(nextIn), duration: nextDur },
                    true
                  );
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              />
            </label>
            <div className="flex flex-col justify-end pb-1.5 text-[11px] text-[#9CA3AF] font-mono-tabular">
              Gốc: {formatTimecode(asset.duration, false)}
            </div>
          </div>
        </section>
      )}

      {/* VIDEO CLIP PROPERTIES */}
      {selectedClip.type === 'video' && (
        <>
          <section className="space-y-2.5 pt-2 border-t border-white/8">
            <h4 className="text-[11px] font-semibold text-[#9CA3AF]">Khung hình</h4>

            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: 'cover', label: 'Lấp đầy (Fill)' },
                  { id: 'contain', label: 'Vừa khung' },
                  { id: 'fit_width', label: 'Fit bề ngang' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onUpdateClip(
                      selectedClip.id,
                      {
                        fit: opt.id,
                        x: 50,
                        y: 50,
                        scale: 1,
                        widthPercent: 100,
                        heightPercent: 100,
                      },
                      true
                    )
                  }
                  className={`min-h-[38px] py-1.5 px-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                    ((selectedClip as VideoClip).fit || 'cover') === opt.id
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#111317] border-white/10 text-[#9CA3AF]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {(() => {
              const vc = selectedClip as VideoClip;
              const refDims = getReferenceDimensionsForAspectRatio(aspectRatio);
              const { srcW, srcH } = resolveVideoSourceDimensions(
                vc,
                asset?.width ?? 0,
                asset?.height ?? 0
              );
              const metrics = computeVideoDrawMetrics(
                vc,
                srcW,
                srcH,
                refDims.width,
                refDims.height
              );
              const panAllowed = isVideoPanAllowed(metrics.bounds);
              const currentZoomPct = Math.round(
                vc.widthPercent ?? (vc.scale !== undefined ? vc.scale * 100 : 100)
              );
              const isCentered =
                Math.abs((vc.x ?? 50) - 50) < 0.25 &&
                Math.abs((vc.y ?? 50) - 50) < 0.25 &&
                Math.abs(currentZoomPct - 100) < 1;

              return (
                <div className="p-2.5 rounded-xl bg-[#111317] border border-white/8 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-[#E5E7EB]">
                      Căn khung & Lấy nét video
                    </span>
                    <button
                      type="button"
                      disabled={isCentered}
                      onClick={() =>
                        onUpdateClip(
                          vc.id,
                          {
                            x: 50,
                            y: 50,
                            scale: 1,
                            widthPercent: 100,
                            heightPercent: 100,
                          },
                          true
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[10.5px] font-semibold text-[#E8C587] cursor-pointer whitespace-nowrap"
                    >
                      Đặt lại vị trí
                    </button>
                  </div>

                  {isAdvanced ? (
                    <>
                      <label className="block">
                        <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                          <span>Thu phóng khung hình (Zoom)</span>
                          <span className="font-mono-tabular text-[#E8C587]">{currentZoomPct}%</span>
                        </div>
                        <input
                          type="range"
                          min={100}
                          max={250}
                          step={2}
                          value={clamp(currentZoomPct, 100, 250)}
                          onChange={(e) => {
                            const pct = Number(e.target.value);
                            onUpdateClip(
                              vc.id,
                              {
                                scale: Math.round((pct / 100) * 100) / 100,
                                widthPercent: pct,
                                heightPercent: pct,
                              },
                              true
                            );
                          }}
                          className="studio-slider w-full"
                        />
                      </label>

                      {panAllowed.canPanX && (
                        <label className="block">
                          <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Kéo ngang (Trái / Phải)</span>
                            <span className="font-mono-tabular">
                              {metrics.clampedX.toFixed(0)}% ({metrics.bounds.minX.toFixed(0)}%..
                              {metrics.bounds.maxX.toFixed(0)}%)
                            </span>
                          </div>
                          <input
                            type="range"
                            min={metrics.bounds.minX}
                            max={metrics.bounds.maxX}
                            step={0.5}
                            value={metrics.clampedX}
                            onChange={(e) =>
                              onUpdateClip(vc.id, { x: parseFloat(e.target.value) }, true)
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                      )}

                      {panAllowed.canPanY && (
                        <label className="block">
                          <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Kéo dọc (Trên / Dưới)</span>
                            <span className="font-mono-tabular">
                              {metrics.clampedY.toFixed(0)}% ({metrics.bounds.minY.toFixed(0)}%..
                              {metrics.bounds.maxY.toFixed(0)}%)
                            </span>
                          </div>
                          <input
                            type="range"
                            min={metrics.bounds.minY}
                            max={metrics.bounds.maxY}
                            step={0.5}
                            value={metrics.clampedY}
                            onChange={(e) =>
                              onUpdateClip(vc.id, { y: parseFloat(e.target.value) }, true)
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                      )}

                      <div className="text-[10px] text-[#9CA3AF] leading-relaxed">
                        {panAllowed.canPanX || panAllowed.canPanY
                          ? 'Mẹo: Bạn có thể chạm và kéo trực tiếp video trên màn hình Preview để căn khung hình trong vùng an toàn.'
                          : 'Video đã vừa khít khung hình. Tăng Zoom nếu muốn dịch chuyển vùng hiển thị.'}
                      </div>
                    </>
                  ) : (
                    <div className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
                      Kéo trực tiếp video trên màn hình xem trước để căn lại khung, hoặc mở <span className="text-[#E8C587]">Nâng cao</span> để chỉnh Zoom chi tiết.
                    </div>
                  )}
                </div>
              );
            })()}
          </section>

          {(!asset || asset.type === 'video') && (() => {
            const vc = selectedClip as VideoClip;
            const currentSpeed = clampVideoSpeed(vc.speed);
            const isSlowMo50 = Math.abs(currentSpeed - 0.5) < 0.02;
            const isSlowMo25 = Math.abs(currentSpeed - 0.25) < 0.02;
            const isSlowActive = currentSpeed < 0.98;
            const slowMode: SlowMotionMode = vc.slowMotionMode ?? 'optical_flow';
            const srcFps = normalizeSourceFps(asset?.fps);
            const targetFps50 = computeDynamicSlowMotionTargetFps(srcFps, 0.5, slowMode);
            const targetFps25 = computeDynamicSlowMotionTargetFps(srcFps, 0.25, slowMode);
            const activeTargetFps = computeDynamicSlowMotionTargetFps(srcFps, currentSpeed, slowMode);
            const qualityReport: SlowMotionQualityReport | undefined = vc.slowMotionQuality;
            const isCheckingQuality = slowCheckBusyClipId === vc.id;

            const runQualityProbe = (targetSpeed: number, targetMode: SlowMotionMode) => {
              if (!asset?.blob || targetMode !== 'optical_flow' || targetSpeed >= 0.98) return;
              slowCheckAbortRef.current?.abort();
              const ac = new AbortController();
              slowCheckAbortRef.current = ac;
              setSlowCheckBusyClipId(vc.id);
              void analyzeClipSlowMotionFeasibility({
                blob: asset.blob,
                sourceFps: asset.fps,
                isVfr: asset.isVfr,
                inPoint: vc.inPoint,
                outPoint: vc.outPoint,
                speed: targetSpeed,
                signal: ac.signal,
              })
                .then((report) => {
                  if (ac.signal.aborted) return;
                  onUpdateClip(vc.id, { slowMotionQuality: report }, false);
                })
                .catch(() => {})
                .finally(() => {
                  if (!ac.signal.aborted) {
                    setSlowCheckBusyClipId((curr) => (curr === vc.id ? null : curr));
                  }
                });
            };

            const applySpeed = (
              nextSpeed: number,
              modeOverride?: SlowMotionMode,
              triggerProbe = false
            ) => {
              if (vc.locked) return;
              const resolvedMode: SlowMotionMode | undefined =
                nextSpeed >= 0.98
                  ? undefined
                  : modeOverride ?? vc.slowMotionMode ?? 'optical_flow';

              if (onSetVideoSpeed) {
                onSetVideoSpeed(vc.id, nextSpeed, {
                  slowMotionMode: resolvedMode,
                  preserveMode: !modeOverride,
                });
              } else {
                const boundedMax =
                  asset && asset.type === 'video' && !vc.loop ? asset.duration : undefined;
                const calc = calculateSlowMotionDuration(vc, nextSpeed, boundedMax);
                onUpdateClip(
                  vc.id,
                  {
                    speed: calc.speed,
                    duration: calc.duration,
                    outPoint: calc.outPoint,
                    slowMotionMode: resolvedMode,
                  },
                  true
                );
              }
              if (triggerProbe && resolvedMode === 'optical_flow' && nextSpeed < 0.98) {
                runQualityProbe(nextSpeed, resolvedMode);
              }
            };

            const switchSlowMode = (nextMode: SlowMotionMode) => {
              if (vc.locked) return;
              onUpdateClip(vc.id, { slowMotionMode: nextMode }, true);
              if (nextMode === 'optical_flow' && isSlowActive) {
                runQualityProbe(currentSpeed, nextMode);
              }
            };

            const hasQualityWarning = Boolean(
              qualityReport &&
                (qualityReport.recommendedMode === 'standard' ||
                  qualityReport.ghostingRisk === 'high' ||
                  qualityReport.distortionRisk === 'high' ||
                  qualityReport.isVfr ||
                  qualityReport.sceneCutsDetected > 0)
            );

            return (
              <section className="space-y-2.5 pt-2 border-t border-white/8">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-[11px] font-semibold text-[#9CA3AF] flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Slow Motion &amp; Tốc độ phát</span>
                  </h4>
                  <span className="text-[10.5px] font-mono-tabular px-1.5 py-0.5 rounded bg-[#1B1E25] border border-white/10 text-[#E8C587]">
                    {currentSpeed}x · {formatTimecode(vc.duration, false)}
                  </span>
                </div>

                {/* Primary 50% Slow Motion toggle (kept compatible & clear) */}
                <button
                  type="button"
                  disabled={vc.locked}
                  onClick={() => applySpeed(isSlowMo50 ? 1 : 0.5, slowMode, !isSlowMo50)}
                  className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 ${
                    isSlowMo50
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#111317] hover:bg-[#1B1E25] border-white/12 text-[#F5F5F7]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">
                      Slow Motion 50% (0.5x · Mượt)
                    </div>
                    <div className="text-[10px] text-[#9CA3AF]">
                      {srcFps} FPS gốc → {targetFps50} FPS · Tạo khung trung gian GPU
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                      isSlowMo50
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-[#1B1E25] text-[#D1D5DB] border border-white/10'
                    }`}
                  >
                    {isSlowMo50 ? 'Đang bật' : 'Bật 50%'}
                  </span>
                </button>

                {/* Dedicated Smart Slow Motion 25% mode card */}
                <button
                  type="button"
                  disabled={vc.locked}
                  onClick={() => applySpeed(isSlowMo25 ? 1 : 0.25, slowMode, !isSlowMo25)}
                  className={`w-full min-h-[40px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer disabled:opacity-45 ${
                    isSlowMo25
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#111317] hover:bg-[#1B1E25] border-white/12 text-[#F5F5F7]'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">
                      Siêu chậm 25% (0.25x · 4× khung hình)
                    </div>
                    <div className="text-[10px] text-[#9CA3AF]">
                      {srcFps} FPS gốc → {targetFps25} FPS (tự thương lượng theo phần cứng)
                    </div>
                  </div>
                  <span
                    className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold ${
                      isSlowMo25
                        ? 'bg-[#D4A359] text-[#0B0C0E]'
                        : 'bg-[#1B1E25] text-[#D1D5DB] border border-white/10'
                    }`}
                  >
                    {isSlowMo25 ? 'Đang bật' : 'Bật 25%'}
                  </span>
                </button>

                {/* Optical Flow vs Standard mode & Quality Gate when Slow Motion is active */}
                {isSlowActive && (
                  <div className="p-2.5 rounded-xl bg-[#111317] border border-white/10 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10.5px] font-semibold text-[#D1D5DB]">
                        Chế độ xử lý chuyển động
                      </span>
                      <span className="text-[10px] font-mono-tabular text-[#E8C587]">
                        {srcFps}→{activeTargetFps} FPS
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={vc.locked}
                        onClick={() => switchSlowMode('optical_flow')}
                        className={`min-h-[34px] px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          slowMode === 'optical_flow'
                            ? 'bg-[#D4A359]/22 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#171A21] border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        Optical Flow mượt
                      </button>
                      <button
                        type="button"
                        disabled={vc.locked}
                        onClick={() => switchSlowMode('standard')}
                        className={`min-h-[34px] px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors cursor-pointer ${
                          slowMode === 'standard'
                            ? 'bg-white/12 border-white/35 text-white'
                            : 'bg-[#171A21] border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        Slow-Mo thường
                      </button>
                    </div>

                    {slowMode === 'optical_flow' && (
                      <div className="space-y-1.5 pt-1 border-t border-white/8">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] text-[#9CA3AF]">
                            {isCheckingQuality
                              ? 'Đang phân tích chuyển động...'
                              : qualityReport
                              ? `Độ ổn định nội suy: ${Math.round(qualityReport.qualityScore * 100)}%`
                              : 'Nội suy bù chuyển động GPU trên thiết bị'}
                          </span>
                          <button
                            type="button"
                            disabled={isCheckingQuality || !asset?.blob}
                            onClick={() => runQualityProbe(currentSpeed, slowMode)}
                            className="px-2 py-0.5 rounded border border-white/15 bg-[#1B1E25] hover:bg-[#252A34] text-[10px] text-[#E5E7EB] cursor-pointer disabled:opacity-45"
                          >
                            {isCheckingQuality ? 'Đang quét...' : 'Kiểm tra chất lượng'}
                          </button>
                        </div>

                        {hasQualityWarning && qualityReport && (
                          <div className="p-2 rounded-lg bg-amber-500/12 border border-amber-400/35 space-y-1.5">
                            <p className="text-[10.5px] text-amber-200 leading-relaxed">
                              {qualityReport.warningMessage ||
                                'Cảnh này có chuyển động phức tạp dễ xuất hiện bóng mờ.'}
                            </p>
                            <button
                              type="button"
                              disabled={vc.locked}
                              onClick={() => switchSlowMode('standard')}
                              className="w-full min-h-[30px] px-2.5 py-1 rounded-md bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/40 text-[10.5px] font-semibold text-amber-100 cursor-pointer"
                            >
                              Chuyển về Slow Motion thường
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className={`grid ${isAdvanced ? 'grid-cols-6' : 'grid-cols-4'} gap-1`}>
                  {(isAdvanced ? [0.25, 0.5, 0.75, 1, 1.5, 2] : [0.5, 1, 1.5, 2]).map((sp) => {
                    const active = Math.abs(currentSpeed - sp) < 0.02;
                    return (
                      <button
                        key={sp}
                        type="button"
                        disabled={vc.locked}
                        onClick={() => applySpeed(sp, slowMode, sp < 0.98)}
                        className={`min-h-[34px] rounded-lg border text-[11px] font-mono-tabular font-semibold transition-colors cursor-pointer disabled:opacity-45 ${
                          active
                            ? 'bg-[#D4A359]/25 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#111317] hover:bg-[#1B1E25] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        {sp}x
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })()}

          <section className="space-y-2.5 pt-2 border-t border-white/8">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-[11px] font-semibold text-[#9CA3AF]">Chuyển cảnh đầu clip</h4>
              <button
                type="button"
                onClick={() => setTransitionGalleryOpen(true)}
                className="text-[11px] font-semibold text-[#D4A359] hover:text-[#E8C587] cursor-pointer"
              >
                Mở Gallery...
              </button>
            </div>
            {(() => {
              const vc = selectedClip as VideoClip;
              const normId = normalizeTransitionId(vc.transitionIn);
              const regItem = getLiveTransitionRegistry().find((r) => r.id === normId);
              const isAvail =
                normId === 'hard_cut' ||
                getLiveAvailableTransitions().some((a) => a.id === normId);
              return (
                <>
                  {!isAvail && normId !== 'hard_cut' && (
                    <div className="p-2 rounded-lg bg-amber-500/12 border border-amber-500/35 text-[10.5px] text-amber-200">
                      Hiệu ứng &quot;{regItem?.nameVi || vc.transitionIn}&quot; hiện đã tắt hoặc không hỗ trợ FFmpeg — khi xuất sẽ tự chuyển về Hard Cut.
                    </div>
                  )}
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'none', label: 'Hard Cut' },
                        { id: 'fade', label: 'Fade' },
                        { id: 'dissolve', label: 'Dissolve' },
                      ] as { id: TransitionType; label: string }[]
                    ).map((tr) => (
                      <button
                        key={tr.id}
                        type="button"
                        onClick={() =>
                          onUpdateClip(selectedClip.id, { transitionIn: tr.id }, true)
                        }
                        className={`py-1.5 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          normalizeTransitionId(vc.transitionIn) ===
                          normalizeTransitionId(tr.id)
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#111317] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        {tr.label}
                      </button>
                    ))}
                  </div>
                  {regItem &&
                    normId !== 'hard_cut' &&
                    normId !== 'fade' &&
                    normId !== 'dissolve' && (
                      <div className="text-[11px] text-[#E8C587]">
                        Đang dùng: <strong>{regItem.nameVi}</strong> ({regItem.nameEn})
                      </div>
                    )}
                </>
              );
            })()}
            {isAdvanced &&
              normalizeTransitionId((selectedClip as VideoClip).transitionIn) !== 'hard_cut' && (
                <label className="block">
                  <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                    <span>Thời gian chuyển cảnh</span>
                    <span className="font-mono-tabular">
                      {(selectedClip as VideoClip).transitionDuration.toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.5}
                    step={0.1}
                    value={(selectedClip as VideoClip).transitionDuration}
                    onChange={(e) =>
                      onUpdateClip(
                        selectedClip.id,
                        { transitionDuration: parseFloat(e.target.value) },
                        true
                      )
                    }
                    className="studio-slider w-full"
                  />
                </label>
              )}
            <TransitionGalleryModal
              open={transitionGalleryOpen}
              mode="single"
              title="Chọn chuyển cảnh đầu clip"
              selectedIds={[normalizeTransitionId((selectedClip as VideoClip).transitionIn)]}
              onConfirm={(ids) => {
                const picked = ids[0] || 'hard_cut';
                const found = getLiveTransitionRegistry().find((r) => r.id === picked);
                onUpdateClip(
                  selectedClip.id,
                  {
                    transitionIn: picked as TransitionType,
                    transitionDuration:
                      picked === 'hard_cut'
                        ? 0
                        : found?.defaultDurationSec ??
                          ((selectedClip as VideoClip).transitionDuration || 0.45),
                  },
                  true
                );
              }}
              onClose={() => setTransitionGalleryOpen(false)}
            />
          </section>

          <section className="space-y-2.5 pt-2 border-t border-white/8">
            <div className="flex items-center justify-between">
              <h4 className="text-[11px] font-semibold text-[#9CA3AF]">Âm thanh gốc của Video</h4>
              <button
                type="button"
                onClick={() =>
                  onUpdateClip(
                    selectedClip.id,
                    { muted: !(selectedClip as VideoClip).muted },
                    true
                  )
                }
                className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 cursor-pointer ${
                  (selectedClip as VideoClip).muted
                    ? 'bg-red-500/20 text-red-300'
                    : 'bg-[#1B1E25] text-[#E5E7EB]'
                }`}
              >
                {(selectedClip as VideoClip).muted ? (
                  <>
                    <VolumeX className="w-3.5 h-3.5" />
                    <span>Đã tắt tiếng</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Đang bật</span>
                  </>
                )}
              </button>
            </div>
            <label className="block">
              <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                <span>Âm lượng</span>
                <span className="font-mono-tabular">
                  {Math.round((selectedClip as VideoClip).volume * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={1.5}
                step={0.05}
                value={(selectedClip as VideoClip).volume}
                onChange={(e) =>
                  onUpdateClip(
                    selectedClip.id,
                    { volume: parseFloat(e.target.value), muted: parseFloat(e.target.value) === 0 },
                    true
                  )
                }
                className="studio-slider w-full"
              />
            </label>
          </section>

          {/* Video Clip Color & Duotone */}
          <div ref={colorSectionRef} className="pt-2 border-t border-white/8">
            <ColorAndDuotoneEditor
              title="Màu Video & Duotone"
              colorAdjustments={(selectedClip as VideoClip).colorAdjustments}
              disabled={selectedClip.locked}
              onChange={(nextAdj, record) =>
                onUpdateClip(
                  selectedClip.id,
                  { colorAdjustments: nextAdj },
                  record
                )
              }
              onReset={() =>
                onUpdateClip(
                  selectedClip.id,
                  { colorAdjustments: { ...DEFAULT_COLOR_ADJUSTMENTS } },
                  true
                )
              }
            />
          </div>
        </>
      )}

      {/* OVERLAY / LOGO PROPERTIES */}
      {selectedClip.type === 'overlay' && (
        <section className="space-y-3 pt-2 border-t border-white/8">
          {isAdvanced && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-[#9CA3AF] block">Layer trên Timeline</span>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'track_overlay', label: 'Logo' },
                  { id: 'track_overlay_fx', label: 'Overlay' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={selectedClip.locked}
                    onClick={() => onUpdateClip(selectedClip.id, { trackId: opt.id }, true)}
                    className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                      selectedClip.trackId === opt.id
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#111317] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-semibold text-[#9CA3AF]">
              {selectedClip.trackId === 'track_overlay' ? 'Vị trí & Kích thước Logo' : 'Vị trí & Kích thước Overlay'}
            </h4>
            {totalDuration > 0 && (
              <button
                type="button"
                onClick={() =>
                  onUpdateClip(
                    selectedClip.id,
                    { startTime: 0, duration: roundTime(totalDuration), outPoint: roundTime(totalDuration) },
                    true
                  )
                }
                className="text-[11px] text-[#D4A359] hover:underline cursor-pointer"
              >
                Giữ xuyên suốt
              </button>
            )}
          </div>

          <div className="grid grid-cols-5 gap-1">
            {[
              { label: 'Trên-T', x: 14, y: 12 },
              { label: 'Trên-P', x: 86, y: 12 },
              { label: 'Giữa', x: 50, y: 50 },
              { label: 'Dưới-T', x: 14, y: 88 },
              { label: 'Dưới-P', x: 86, y: 88 },
            ].map((pos) => (
              <button
                key={pos.label}
                type="button"
                onClick={() => onUpdateClip(selectedClip.id, { x: pos.x, y: pos.y }, true)}
                className="py-1.5 rounded bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10px] text-[#E5E7EB] cursor-pointer"
              >
                {pos.label}
              </button>
            ))}
          </div>

          {isAdvanced && (
            <>
              <div className="grid grid-cols-3 gap-1.5">
                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">X (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={selectedClip.locked}
                    value={Math.round((selectedClip as OverlayClip).x)}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, { x: clamp(Number(e.target.value) || 0, 0, 100) }, true)
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">Y (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={selectedClip.locked}
                    value={Math.round((selectedClip as OverlayClip).y)}
                    onChange={(e) =>
                      onUpdateClip(selectedClip.id, { y: clamp(Number(e.target.value) || 0, 0, 100) }, true)
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">Xoay (°)</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    disabled={selectedClip.locked}
                    value={Math.round((selectedClip as OverlayClip).rotation ?? 0)}
                    onChange={(e) =>
                      onUpdateClip(
                        selectedClip.id,
                        { rotation: clamp(Number(e.target.value) || 0, -180, 180) },
                        true
                      )
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                  />
                </label>
              </div>

              {onReorderLayerClip && (
                <div className="space-y-1">
                  <span className="text-[11px] text-[#9CA3AF] block">Thứ tự lớp</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={selectedClip.locked}
                      onClick={() => onReorderLayerClip(selectedClip.id, 'forward')}
                      className="min-h-[32px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <ArrowUp className="w-3 h-3 text-[#D4A359]" />
                      <span>Đưa lên trước</span>
                    </button>
                    <button
                      type="button"
                      disabled={selectedClip.locked}
                      onClick={() => onReorderLayerClip(selectedClip.id, 'backward')}
                      className="min-h-[32px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                    >
                      <ArrowDown className="w-3 h-3 text-[#9CA3AF]" />
                      <span>Đưa ra sau</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}

          <label className="block">
            <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
              <span>Kích thước (% chiều rộng)</span>
              <span className="font-mono-tabular">{Math.round((selectedClip as OverlayClip).scale)}%</span>
            </div>
            <input
              type="range"
              min={6}
              max={90}
              value={(selectedClip as OverlayClip).scale}
              onChange={(e) =>
                onUpdateClip(selectedClip.id, { scale: Number(e.target.value) }, true)
              }
              className="studio-slider w-full"
            />
          </label>

          <label className="block">
            <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
              <span>Độ rõ (Opacity)</span>
              <span className="font-mono-tabular">
                {Math.round((selectedClip as OverlayClip).opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={(selectedClip as OverlayClip).opacity}
              onChange={(e) =>
                onUpdateClip(selectedClip.id, { opacity: parseFloat(e.target.value) }, true)
              }
              className="studio-slider w-full"
            />
          </label>

          {/* Blend Mode */}
          <label className="block space-y-1">
            <span className="text-[11px] text-[#9CA3AF]">Chế độ hòa trộn (Blend Mode)</span>
            <select
              disabled={selectedClip.locked}
              value={(selectedClip as OverlayClip).blendMode ?? 'source-over'}
              onChange={(e) =>
                onUpdateClip(
                  selectedClip.id,
                  { blendMode: e.target.value as OverlayBlendMode },
                  true
                )
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-[11px] text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
            >
              <option value="source-over">Bình thường (Normal)</option>
              <option value="screen">Sáng (Screen)</option>
              <option value="lighten">Làm sáng (Lighten)</option>
              <option value="multiply">Nhân tối (Multiply)</option>
              <option value="overlay">Tương phản (Overlay)</option>
              <option value="soft-light">Ánh sáng dịu (Soft Light)</option>
            </select>
          </label>

          {/* Vector Shape Styling (Fill, Stroke, Radius) */}
          {(selectedClip as OverlayClip).shapeConfig && (() => {
            const sc = (selectedClip as OverlayClip).shapeConfig!;
            const applyShapePatch = (patch: Partial<ShapeGraphicConfig>, record = true) => {
              const next: ShapeGraphicConfig = { ...sc, ...patch };
              if (onUpdateShapeOverlay) {
                void onUpdateShapeOverlay(selectedClip.id, next, record);
              } else {
                onUpdateClip(selectedClip.id, { shapeConfig: next }, record);
              }
            };
            return (
              <div className="p-2.5 rounded-xl bg-[#111317] border border-[#D4A359]/30 space-y-2.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E8C587]">
                  <Shapes className="w-3.5 h-3.5" />
                  <span>Kiểu dáng Hình khối</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#181B22] border border-white/10 cursor-pointer">
                    <input
                      type="color"
                      disabled={selectedClip.locked}
                      value={sc.fillColor}
                      onChange={(e) => applyShapePatch({ fillColor: e.target.value }, true)}
                      className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                    />
                    <span className="text-[10.5px] text-[#D1D5DB]">Màu nền</span>
                  </label>
                  <label className="flex items-center gap-1.5 px-2 py-1 rounded-md bg-[#181B22] border border-white/10 cursor-pointer">
                    <input
                      type="color"
                      disabled={selectedClip.locked}
                      value={sc.strokeColor}
                      onChange={(e) => applyShapePatch({ strokeColor: e.target.value }, true)}
                      className="w-5 h-5 rounded border-0 bg-transparent cursor-pointer"
                    />
                    <span className="text-[10.5px] text-[#D1D5DB]">Màu viền</span>
                  </label>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between text-[10.5px] text-[#9CA3AF]">
                    <span>Độ đục nền (Fill Opacity)</span>
                    <span className="font-mono-tabular">{Math.round(sc.fillOpacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    disabled={selectedClip.locked}
                    value={sc.fillOpacity}
                    onChange={(e) =>
                      applyShapePatch({ fillOpacity: parseFloat(e.target.value) }, true)
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[10px] text-[#9CA3AF]">
                      <span>Độ dày viền</span>
                      <span className="font-mono-tabular">{sc.strokeWidth}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={24}
                      step={1}
                      disabled={selectedClip.locked}
                      value={sc.strokeWidth}
                      onChange={(e) =>
                        applyShapePatch({ strokeWidth: Number(e.target.value) }, true)
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[10px] text-[#9CA3AF]">
                      <span>Bo góc</span>
                      <span className="font-mono-tabular">{sc.borderRadius}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={120}
                      step={2}
                      disabled={selectedClip.locked}
                      value={sc.borderRadius}
                      onChange={(e) =>
                        applyShapePatch({ borderRadius: Number(e.target.value) }, true)
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>
              </div>
            );
          })()}
        </section>
      )}

      {/* TEXT CLIP PROPERTIES */}
      {selectedClip.type === 'text' && (() => {
        const tc = selectedClip as TextClip;
        const lt = tc.lowerThird;
        const safeIdx = lt && lt.lines.length > 0 ? Math.min(selectedLtLineIdx, lt.lines.length - 1) : 0;
        const activeLine = lt?.lines[safeIdx];

        const updateLtLine = (idx: number, linePatch: Partial<LowerThirdLine>, record = true) => {
          if (!lt) return;
          const nextLines = lt.lines.map((l, i) => (i === idx ? { ...l, ...linePatch } : l));
          onUpdateClip(
            tc.id,
            {
              text: nextLines.map((l) => l.text).join('\n'),
              lowerThird: { ...lt, lines: nextLines },
            },
            record
          );
        };

        const scaleCluster = (factor: number) => {
          if (!lt) return;
          const scaledLt = scaleLowerThirdConfig(lt, factor);
          onUpdateClip(
            tc.id,
            {
              lowerThird: scaledLt,
              fontSize: Math.round(clamp((tc.fontSize || 36) * factor, 14, 140)),
              maxWidthPercent: Math.round(clamp((tc.maxWidthPercent ?? 82) * factor, 20, 96)),
            },
            true
          );
        };

        return (
          <section className="space-y-3 pt-2 border-t border-white/8">
            {tc.motionTitle ? (
              <div className="space-y-3">
                <MotionTitleUserEditor
                  payload={tc.motionTitle}
                  compact
                  hideAspectSelector
                  onChange={(nextPayload) => {
                    const firstText =
                      Object.values(nextPayload.userValues || {}).find(
                        (v) => v && v.trim().length > 0
                      ) || nextPayload.templateSnapshot.name;
                    onUpdateClip(
                      tc.id,
                      {
                        name: nextPayload.templateSnapshot.name,
                        text: firstText,
                        motionTitle: nextPayload,
                      },
                      true
                    );
                  }}
                />

                {(!tc.motionTitle.templateSnapshot.adminLockedFields?.duration ||
                  sessionInfo.isAdmin) && (
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                      <span>Thời lượng Motion (s)</span>
                      <span className="font-mono-tabular text-[#E8C587]">
                        {tc.duration.toFixed(1)}s
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={20}
                      step={0.1}
                      disabled={tc.locked}
                      value={tc.duration}
                      onChange={(e) => {
                        const d = Math.max(0.5, Number(e.target.value) || tc.duration);
                        onUpdateClip(tc.id, { duration: d, outPoint: d }, true);
                      }}
                      className="w-full accent-[#D4A359]"
                    />
                  </label>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={tc.locked}
                    onClick={() => setMotionBrowserClipId(tc.id)}
                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-40 text-[11px] font-bold text-[#08090C] transition-colors cursor-pointer"
                  >
                    Đổi mẫu Motion
                  </button>
                  <button
                    type="button"
                    disabled={tc.locked}
                    onClick={() => {
                      motionImportTargetIdRef.current = tc.id;
                      motionImportInputRef.current?.click();
                    }}
                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-[#262B36] disabled:opacity-40 border border-white/15 text-[11px] font-semibold text-white transition-colors cursor-pointer"
                  >
                    Nhập .json / pack
                  </button>
                </div>

                {onOpenMotionTitleStudio && (
                  <button
                    type="button"
                    onClick={onOpenMotionTitleStudio}
                    className="w-full min-h-[34px] px-3 py-1.5 rounded-lg bg-[#1E222B] hover:bg-[#262B36] border border-[#D4A359]/35 text-[11px] font-semibold text-[#E8C587] transition-colors cursor-pointer"
                  >
                    Mở trong Unified Motion Studio
                  </button>
                )}
              </div>
            ) : lt && activeLine ? (
              <>
                {/* Per-line Editor for Title Cluster */}
                <div className="space-y-2.5 p-2.5 rounded-xl bg-[#111317] border border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#D4A359]">
                      Nội dung &amp; Kiểu từng dòng ({lt.lines.length})
                    </span>
                    {isAdvanced && (
                      <div className="flex items-center gap-1">
                        {lt.lines.length < 5 && (
                          <button
                            type="button"
                            disabled={tc.locked}
                            onClick={() => {
                              const nextLine: LowerThirdLine = {
                                ...activeLine,
                                id: `lt_line_${Date.now().toString(36)}`,
                                text: `Dòng ${lt.lines.length + 1}`,
                                fontSize: Math.max(16, Math.round(activeLine.fontSize * 0.85)),
                                strokes: undefined,
                                textShadow: undefined,
                                titleAnimation: undefined,
                              };
                              const nextLines = [...lt.lines, nextLine];
                              onUpdateClip(
                                tc.id,
                                {
                                  text: nextLines.map((l) => l.text).join('\n'),
                                  lowerThird: { ...lt, lines: nextLines },
                                },
                                true
                              );
                              setSelectedLtLineIdx(nextLines.length - 1);
                            }}
                            className="px-1.5 py-0.5 rounded bg-[#D4A359]/15 border border-[#D4A359]/40 text-[10px] font-semibold text-[#E8C587] cursor-pointer disabled:opacity-40"
                          >
                            + Dòng
                          </button>
                        )}
                        {lt.lines.length > 1 && (
                          <button
                            type="button"
                            disabled={tc.locked}
                            onClick={() => {
                              const nextLines = lt.lines.filter((_, i) => i !== safeIdx);
                              onUpdateClip(
                                tc.id,
                                {
                                  text: nextLines.map((l) => l.text).join('\n'),
                                  lowerThird: { ...lt, lines: nextLines },
                                },
                                true
                              );
                              setSelectedLtLineIdx(Math.max(0, safeIdx - 1));
                            }}
                            className="px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-[10px] text-red-300 cursor-pointer disabled:opacity-40"
                          >
                            Xóa
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1">
                    {lt.lines.map((ln, idx) => (
                      <button
                        key={ln.id}
                        type="button"
                        onClick={() => setSelectedLtLineIdx(idx)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-semibold cursor-pointer ${
                          safeIdx === idx
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#0B0C0E] border border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                        }`}
                      >
                        Dòng {idx + 1}
                      </button>
                    ))}
                  </div>

                  <input
                    type="text"
                    disabled={tc.locked}
                    value={activeLine.text}
                    onFocus={() => {
                      textEditSessionRecordedRef.current = false;
                      ensureVisibleOnScreen();
                    }}
                    onChange={(e) => {
                      const shouldRecord = !textEditSessionRecordedRef.current;
                      textEditSessionRecordedRef.current = true;
                      updateLtLine(safeIdx, { text: e.target.value }, shouldRecord);
                    }}
                    onBlur={() => {
                      textEditSessionRecordedRef.current = false;
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B0C0E] border border-white/12 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359] disabled:opacity-50"
                  />

                  <div className="grid grid-cols-2 gap-2">
                    <div className="block">
                      <span className="text-[10px] text-[#9CA3AF] block mb-0.5">Phông chữ</span>
                      <VisualFontPicker
                        compact
                        disabled={tc.locked}
                        value={activeLine.fontFamily}
                        sampleText={activeLine.text}
                        extraFonts={brandKit.fonts}
                        onChange={(nextFont) => updateLtLine(safeIdx, { fontFamily: nextFont })}
                      />
                    </div>
                    <label className="block">
                      <span className="text-[10px] text-[#9CA3AF] block mb-0.5">Cỡ chữ (px)</span>
                      <input
                        type="number"
                        min={12}
                        max={140}
                        disabled={tc.locked}
                        value={activeLine.fontSize}
                        onChange={(e) =>
                          updateLtLine(safeIdx, {
                            fontSize: clamp(Number(e.target.value) || 28, 12, 140),
                          })
                        }
                        className="w-full px-2 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 font-mono-tabular text-[11px] text-[#F5F5F7]"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    {isAdvanced ? (
                      <div className="flex items-center gap-1">
                        <select
                          disabled={tc.locked}
                          value={activeLine.fontWeight}
                          onChange={(e) =>
                            updateLtLine(safeIdx, {
                              fontWeight: e.target.value as LowerThirdLine['fontWeight'],
                            })
                          }
                          className="px-2 py-1 rounded-lg bg-[#0B0C0E] border border-white/10 text-[10px] text-[#E5E7EB]"
                        >
                          <option value="400">Regular</option>
                          <option value="500">Medium</option>
                          <option value="600">SemiBold</option>
                          <option value="700">Bold</option>
                          <option value="800">ExtraBold</option>
                        </select>
                        <button
                          type="button"
                          disabled={tc.locked}
                          onClick={() => updateLtLine(safeIdx, { uppercase: !activeLine.uppercase })}
                          title="Viết hoa toàn bộ"
                          className={`px-2 py-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                            activeLine.uppercase
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                          }`}
                        >
                          AA
                        </button>
                        <button
                          type="button"
                          disabled={tc.locked}
                          onClick={() => updateLtLine(safeIdx, { italic: !activeLine.italic })}
                          title="In nghiêng"
                          className={`px-2 py-1 rounded-lg border text-[10px] italic font-serif cursor-pointer ${
                            activeLine.italic
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                          }`}
                        >
                          I
                        </button>
                      </div>
                    ) : (
                      <span className="text-[10.5px] text-[#9CA3AF]">Màu chữ dòng {safeIdx + 1}</span>
                    )}
                    <label className="flex items-center gap-1.5 text-[10px] text-[#9CA3AF]">
                      <span>Màu</span>
                      <input
                        type="color"
                        disabled={tc.locked}
                        value={activeLine.color}
                        onChange={(e) => updateLtLine(safeIdx, { color: e.target.value })}
                        className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                      />
                    </label>
                  </div>

                  {isAdvanced && (
                    <>
                      <div className="flex items-center gap-2">
                        <label className="flex-1 block">
                          <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                            <span>Nền riêng dòng</span>
                            <span className="font-mono-tabular">
                              {Math.round((activeLine.lineBackgroundOpacity ?? 0) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            disabled={tc.locked}
                            value={activeLine.lineBackgroundOpacity ?? 0}
                            onChange={(e) =>
                              updateLtLine(safeIdx, {
                                lineBackgroundOpacity: parseFloat(e.target.value),
                                lineBackgroundColor: activeLine.lineBackgroundColor || lt.backgroundColor,
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </label>
                        <input
                          type="color"
                          disabled={tc.locked}
                          value={activeLine.lineBackgroundColor || lt.backgroundColor}
                          onChange={(e) =>
                            updateLtLine(safeIdx, { lineBackgroundColor: e.target.value })
                          }
                          title="Màu nền riêng dòng"
                          className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer mt-3"
                        />
                      </div>

                      <TextEffectsEditor
                        compact
                        disabled={tc.locked}
                        title={`Đổ bóng & Viền chữ · Dòng ${safeIdx + 1}`}
                        strokes={activeLine.strokes}
                        textShadow={activeLine.textShadow}
                        brandColors={brandKit.colors}
                        onChange={({ strokes, textShadow }) =>
                          updateLtLine(safeIdx, {
                            strokes: cloneTextStrokes(strokes),
                            textShadow: cloneTextShadow(textShadow),
                          })
                        }
                      />

                      <div className="pt-2 border-t border-white/10">
                        <TitleAnimationPicker
                          title={`Hiệu ứng chữ riêng · Dòng ${safeIdx + 1}`}
                          theme="dark"
                          allowNone
                          columns={2}
                          pageSize={6}
                          showTimingControls
                          disabled={tc.locked}
                          value={activeLine.titleAnimation?.preset ?? 'none'}
                          animationConfig={activeLine.titleAnimation}
                          previewText={activeLine.text}
                          onChangePreset={(preset) => {
                            if (preset === 'none') {
                              updateLtLine(safeIdx, { titleAnimation: undefined });
                            } else {
                              updateLtLine(safeIdx, {
                                titleAnimation: getTitleAnimationPresetConfig(preset),
                              });
                            }
                          }}
                          onChangeTiming={(timingPatch) => {
                            const current = activeLine.titleAnimation;
                            if (!current || current.preset === 'none') return;
                            updateLtLine(safeIdx, {
                              titleAnimation: { ...current, ...timingPatch },
                            });
                          }}
                        />
                      </div>
                    </>
                  )}
                </div>

                {/* Card, Accent Bar & Media Icon Controls (Advanced) */}
                {isAdvanced && (
                <div className="space-y-2 p-2.5 rounded-xl bg-[#111317] border border-white/10">
                  <div className="text-[11px] font-semibold text-[#9CA3AF]">
                    Khung nền, Thanh nhấn &amp; Biểu tượng
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <label className="flex items-center gap-1 text-[10px] text-[#9CA3AF]">
                        <span>Nền thẻ</span>
                        <input
                          type="color"
                          disabled={tc.locked}
                          value={lt.backgroundColor}
                          onChange={(e) =>
                            onUpdateClip(
                              tc.id,
                              {
                                backgroundColor: e.target.value,
                                lowerThird: { ...lt, backgroundColor: e.target.value },
                              },
                              true
                            )
                          }
                          className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                        />
                      </label>
                      <button
                        type="button"
                        disabled={tc.locked}
                        onClick={() =>
                          onUpdateClip(
                            tc.id,
                            {
                              lowerThird: {
                                ...lt,
                                accentBar: { ...lt.accentBar, enabled: !lt.accentBar.enabled },
                              },
                            },
                            true
                          )
                        }
                        className={`px-2 py-1 rounded border text-[10px] cursor-pointer ${
                          lt.accentBar.enabled
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        Thanh nhấn
                      </button>
                      {lt.accentBar.enabled && (
                        <input
                          type="color"
                          disabled={tc.locked}
                          value={lt.accentBar.color}
                          onChange={(e) =>
                            onUpdateClip(
                              tc.id,
                              {
                                lowerThird: {
                                  ...lt,
                                  accentBar: { ...lt.accentBar, color: e.target.value },
                                },
                              },
                              true
                            )
                          }
                          className="w-6 h-6 rounded bg-transparent border-0 cursor-pointer"
                        />
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                        <span>Độ mờ nền</span>
                        <span className="font-mono-tabular">
                          {Math.round(lt.backgroundOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={tc.locked}
                        value={lt.backgroundOpacity}
                        onChange={(e) => {
                          const op = parseFloat(e.target.value);
                          onUpdateClip(
                            tc.id,
                            {
                              backgroundOpacity: op,
                              lowerThird: { ...lt, backgroundOpacity: op },
                            },
                            true
                          );
                        }}
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                        <span>Bo góc</span>
                        <span className="font-mono-tabular">{lt.borderRadius}px</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        disabled={tc.locked}
                        value={lt.borderRadius}
                        onChange={(e) =>
                          onUpdateClip(
                            tc.id,
                            {
                              lowerThird: { ...lt, borderRadius: Number(e.target.value) },
                            },
                            true
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  </div>

                  {lt.media.kind !== 'none' && (
                    <label className="block">
                      <div className="flex justify-between text-[10px] text-[#9CA3AF] mb-0.5">
                        <span>Cỡ Icon / PNG đi kèm</span>
                        <span className="font-mono-tabular">{Math.round(lt.media.size)}px</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={180}
                        disabled={tc.locked}
                        value={lt.media.size}
                        onChange={(e) =>
                          onUpdateClip(
                            tc.id,
                            {
                              lowerThird: {
                                ...lt,
                                media: { ...lt.media, size: Number(e.target.value) },
                              },
                            },
                            true
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  )}
                </div>
                )}
              </>
            ) : (
              <>
                <label className="block">
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-[11px] text-[#9CA3AF]">Nội dung chữ</span>
                    <span className="text-[10px] text-[#6B7280]">
                      Nhấp đúp trên Video để sửa nhanh
                    </span>
                  </div>
                  <textarea
                    rows={3}
                    disabled={tc.locked}
                    value={tc.text}
                    onFocus={() => {
                      textEditSessionRecordedRef.current = false;
                      ensureVisibleOnScreen();
                    }}
                    onChange={(e) => {
                      const nextText = e.target.value;
                      const shouldRecord = !textEditSessionRecordedRef.current;
                      textEditSessionRecordedRef.current = true;
                      onUpdateClip(
                        tc.id,
                        {
                          text: nextText,
                          ...(tc.captionData
                            ? {
                                captionData: syncCaptionWordsWithText(
                                  tc.captionData,
                                  nextText,
                                  tc.startTime,
                                  tc.duration
                                ),
                              }
                            : {}),
                        },
                        shouldRecord
                      );
                    }}
                    onBlur={() => {
                      textEditSessionRecordedRef.current = false;
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359] disabled:opacity-50"
                  />
                </label>

                <div className="pt-2 border-t border-white/10 space-y-2.5">
                  <div className="text-[11px] font-semibold text-[#D4A359]">
                    Thuộc tính chữ (Font · Size · Độ đậm · Stroke)
                  </div>

                  <div className={isAdvanced ? 'grid grid-cols-2 gap-2' : 'space-y-2'}>
                    <div className="block">
                      <span className="text-[11px] text-[#9CA3AF] block mb-1">Phông chữ</span>
                      <VisualFontPicker
                        compact
                        disabled={tc.locked}
                        value={tc.fontFamily}
                        sampleText={tc.text}
                        extraFonts={brandKit.fonts}
                        onChange={(nextFont) => onUpdateClip(tc.id, { fontFamily: nextFont }, true)}
                      />
                    </div>

                    {isAdvanced && (
                      <label className="block">
                        <span className="text-[11px] text-[#9CA3AF] block mb-1">Độ đậm</span>
                        <select
                          disabled={tc.locked}
                          value={tc.fontWeight || '700'}
                          onChange={(e) =>
                            onUpdateClip(
                              tc.id,
                              { fontWeight: e.target.value as '400' | '500' | '600' | '700' | '800' },
                              true
                            )
                          }
                          className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-[#111317] border border-white/10 text-xs text-[#F5F5F7] disabled:opacity-50"
                        >
                          <option value="400">Thường (400)</option>
                          <option value="500">Vừa (500)</option>
                          <option value="600">Hơi đậm (600)</option>
                          <option value="700">Đậm (700)</option>
                          <option value="800">Rất đậm (800)</option>
                        </select>
                      </label>
                    )}
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                      <span>Cỡ chữ</span>
                      <div className="flex items-center gap-1">
                        <input
                          type="number"
                          min={18}
                          max={120}
                          disabled={tc.locked}
                          value={tc.fontSize}
                          onChange={(e) =>
                            onUpdateClip(
                              tc.id,
                              { fontSize: Math.max(18, Math.min(120, Number(e.target.value) || 36)) },
                              true
                            )
                          }
                          className="w-12 px-1.5 py-0.5 rounded bg-[#111317] border border-white/10 text-right font-mono-tabular text-[11px] text-[#D4A359] disabled:opacity-50"
                        />
                        <span className="text-[10px]">px</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={18}
                      max={120}
                      step={1}
                      disabled={tc.locked}
                      value={tc.fontSize}
                      onChange={(e) =>
                        onUpdateClip(tc.id, { fontSize: Number(e.target.value) }, true)
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1">
                    {(
                      [
                        { id: 'left', icon: AlignLeft },
                        { id: 'center', icon: AlignCenter },
                        { id: 'right', icon: AlignRight },
                      ] as const
                    ).map(({ id, icon: Icon }) => (
                      <button
                        key={id}
                        type="button"
                        disabled={tc.locked}
                        onClick={() => onUpdateClip(tc.id, { textAlign: id }, true)}
                        className={`p-2 rounded-lg border cursor-pointer disabled:opacity-40 ${
                          tc.textAlign === id
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#D4A359]'
                            : 'bg-[#111317] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                      <span>Chữ</span>
                      <input
                        type="color"
                        disabled={tc.locked}
                        value={tc.color}
                        onChange={(e) => onUpdateClip(tc.id, { color: e.target.value }, true)}
                        className="w-7 h-7 rounded bg-transparent border-0 cursor-pointer disabled:opacity-40"
                      />
                    </label>
                    {isAdvanced && (
                      <label className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
                        <span>Nền</span>
                        <input
                          type="color"
                          disabled={tc.locked}
                          value={tc.backgroundColor}
                          onChange={(e) =>
                            onUpdateClip(tc.id, { backgroundColor: e.target.value }, true)
                          }
                          className="w-7 h-7 rounded bg-transparent border-0 cursor-pointer disabled:opacity-40"
                        />
                      </label>
                    )}
                  </div>
                </div>

                {isAdvanced && (
                  <>
                    <label className="block">
                      <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                        <span>Độ đậm nền mờ sau chữ</span>
                        <span className="font-mono-tabular">
                          {Math.round(tc.backgroundOpacity * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        disabled={tc.locked}
                        value={tc.backgroundOpacity}
                        onChange={(e) =>
                          onUpdateClip(
                            tc.id,
                            { backgroundOpacity: parseFloat(e.target.value) },
                            true
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </label>

                    <TextEffectsEditor
                      compact
                      disabled={tc.locked}
                      strokes={tc.strokes ?? tc.captionData?.strokes}
                      textShadow={tc.textShadow ?? tc.captionData?.textShadow}
                      brandColors={brandKit.colors}
                      onChange={({ strokes, textShadow }) => {
                        const nextStrokes = cloneTextStrokes(strokes);
                        const nextShadow = cloneTextShadow(textShadow);
                        onUpdateClip(
                          tc.id,
                          {
                            strokes: nextStrokes,
                            textShadow: nextShadow,
                            ...(tc.captionData
                              ? {
                                  captionData: {
                                    ...tc.captionData,
                                    strokes: nextStrokes,
                                    textShadow: nextShadow,
                                  },
                                }
                              : {}),
                          },
                          true
                        );
                      }}
                    />
                  </>
                )}
              </>
            )}

            {!(selectedClip as TextClip).captionData && (
              <div ref={animationSectionRef} className="pt-3 border-t border-white/10">
                <TitleAnimationPicker
                  title={lt ? 'Hiệu ứng Animation chung cả cụm' : 'Hiệu ứng Animation Tiêu đề'}
                  theme="dark"
                  allowNone
                  columns={2}
                  pageSize={6}
                  showTimingControls
                  disabled={tc.locked}
                  value={tc.titleAnimation?.preset ?? 'none'}
                  animationConfig={tc.titleAnimation}
                  previewText={tc.text}
                  onChangePreset={(preset) => {
                    if (preset === 'none') {
                      onUpdateClip(
                        tc.id,
                        {
                          titleAnimation: {
                            preset: 'none',
                            startOffsetSec: 0,
                            entranceDuration: 0,
                            holdDuration: 0,
                            exitDuration: 0,
                            easing: 'linear',
                            baseOpacity: 1,
                          },
                        },
                        true
                      );
                    } else {
                      onUpdateClip(
                        tc.id,
                        {
                          fadeIn: 0,
                          fadeOut: 0,
                          titleAnimation: getTitleAnimationPresetConfig(preset),
                        },
                        true
                      );
                    }
                  }}
                  onChangeTiming={(timingPatch) => {
                    const current =
                      tc.titleAnimation ??
                      getTitleAnimationPresetConfig('fade_in_out');
                    onUpdateClip(
                      tc.id,
                      {
                        titleAnimation: {
                          ...current,
                          ...timingPatch,
                        },
                      },
                      true
                    );
                  }}
                />
              </div>
            )}

            {isAdvanced && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">Fade In (giây)</span>
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={tc.fadeIn}
                    onChange={(e) =>
                      onUpdateClip(tc.id, { fadeIn: Number(e.target.value) || 0 }, true)
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                  />
                </label>
                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">Fade Out (giây)</span>
                  <input
                    type="number"
                    min={0}
                    max={2}
                    step={0.1}
                    value={tc.fadeOut}
                    onChange={(e) =>
                      onUpdateClip(tc.id, { fadeOut: Number(e.target.value) || 0 }, true)
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                  />
                </label>
              </div>
            )}

          {(selectedClip as TextClip).captionData && (
            <div className="pt-3 border-t border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#D4A359] flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Cấu hình Phụ đề AI</span>
                </span>
                {onOpenAutoCaptions && (
                  <button
                    type="button"
                    onClick={onOpenAutoCaptions}
                    className="text-[11px] text-[#E8C587] hover:underline cursor-pointer"
                  >
                    Sửa chi tiết từ
                  </button>
                )}
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    { id: 'sentence', label: 'Cả câu' },
                    { id: 'word', label: 'Từng từ' },
                    { id: 'karaoke', label: 'Karaoke' },
                  ] as Array<{ id: SubtitleDisplayMode; label: string }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() =>
                      onUpdateClip(
                        selectedClip.id,
                        {
                          captionData: {
                            ...(selectedClip as TextClip).captionData!,
                            displayMode: mode.id,
                          },
                        },
                        true
                      )
                    }
                    className={`py-1.5 px-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      (selectedClip as TextClip).captionData!.displayMode === mode.id
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#111317] border-white/10 text-[#9CA3AF]'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {isAdvanced && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-[11px] text-[#9CA3AF]">
                      <span>Highlight</span>
                      <input
                        type="color"
                        value={(selectedClip as TextClip).captionData!.highlightColor}
                        onChange={(e) =>
                          onUpdateClip(
                            selectedClip.id,
                            {
                              captionData: {
                                ...(selectedClip as TextClip).captionData!,
                                highlightColor: e.target.value,
                              },
                            },
                            true
                          )
                        }
                        className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                      />
                    </label>

                    <label className="block">
                      <select
                        value={(selectedClip as TextClip).captionData!.animation ?? 'none'}
                        onChange={(e) =>
                          onUpdateClip(
                            selectedClip.id,
                            {
                              captionData: {
                                ...(selectedClip as TextClip).captionData!,
                                animation: e.target.value as SubtitleAnimation,
                              },
                            },
                            true
                          )
                        }
                        className="w-full h-full px-2 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-xs text-[#F5F5F7]"
                      >
                        <option value="none">Hiệu ứng: Không</option>
                        <option value="fade">Hiệu ứng: Fade</option>
                        <option value="pop">Hiệu ứng: Pop</option>
                        <option value="slide_up">Hiệu ứng: Trượt lên</option>
                      </select>
                    </label>
                  </div>

                  <label className="block">
                    <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                      <span>Phóng to từ đang đọc</span>
                      <span className="font-mono-tabular">
                        {((selectedClip as TextClip).captionData!.highlightScale ?? 1.12).toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={1.35}
                      step={0.02}
                      value={(selectedClip as TextClip).captionData!.highlightScale ?? 1.12}
                      onChange={(e) =>
                        onUpdateClip(
                          selectedClip.id,
                          {
                            captionData: {
                              ...(selectedClip as TextClip).captionData!,
                              highlightScale: parseFloat(e.target.value),
                            },
                          },
                          true
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </>
              )}

              {onApplySubtitleStyleToAll && (
                <button
                  type="button"
                  onClick={() => {
                    const sc = selectedClip as TextClip;
                    const cap = sc.captionData!;
                    onApplySubtitleStyleToAll(
                      {
                        fontFamily: sc.fontFamily,
                        fontSize: sc.fontSize,
                        fontWeight: sc.fontWeight,
                        color: sc.color,
                        textAlign: sc.textAlign,
                        x: sc.x,
                        y: sc.y,
                        maxWidthPercent: sc.maxWidthPercent,
                        backgroundColor: sc.backgroundColor,
                        backgroundOpacity: sc.backgroundOpacity,
                        opacity: sc.opacity,
                        fadeIn: sc.fadeIn,
                        fadeOut: sc.fadeOut,
                        strokes: cloneTextStrokes(sc.strokes ?? cap.strokes),
                        textShadow: cloneTextShadow(sc.textShadow ?? cap.textShadow),
                      },
                      {
                        displayMode: cap.displayMode,
                        highlightColor: cap.highlightColor,
                        highlightBgColor: cap.highlightBgColor,
                        highlightScale: cap.highlightScale,
                        lineHeight: cap.lineHeight,
                        animation: cap.animation,
                        strokes: cloneTextStrokes(sc.strokes ?? cap.strokes),
                        textShadow: cloneTextShadow(sc.textShadow ?? cap.textShadow),
                      }
                    );
                  }}
                  className="w-full min-h-[34px] px-3 py-1.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-semibold text-[#E8C587] cursor-pointer"
                >
                  Áp dụng kiểu cho tất cả phụ đề
                </button>
              )}
            </div>
          )}

            {/* Position, Width, Rotation & Cluster Scale */}
            <div className="space-y-2 p-2.5 rounded-xl bg-[#111317] border border-white/10">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[11px] font-semibold text-[#D4A359]">
                  {lt ? 'Vị trí & Tỷ lệ cụm Title' : 'Vị trí & Khung chữ'}
                </h4>
                {totalDuration > 0 && (
                  <button
                    type="button"
                    disabled={tc.locked}
                    onClick={() =>
                      onUpdateClip(
                        tc.id,
                        { startTime: 0, duration: roundTime(totalDuration), outPoint: roundTime(totalDuration) },
                        true
                      )
                    }
                    className="text-[11px] text-[#D4A359] hover:underline cursor-pointer disabled:opacity-40"
                  >
                    Giữ xuyên suốt
                  </button>
                )}
              </div>

              {/* After Effects–style Align Strip */}
              <div className="flex items-center gap-0.5 p-1 rounded-lg bg-[#0B0C0E] border border-white/10">
                {(
                  [
                    {
                      id: 'align-left',
                      title: 'Căn trái (X: 18%)',
                      active: Math.abs(tc.x - 18) <= 6,
                      onClick: () => onUpdateClip(tc.id, { x: 18 }, true),
                      svg: (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="currentColor">
                          <rect x="1.5" y="1.5" width="1.2" height="13" rx="0.5" opacity="0.75" />
                          <rect x="4" y="3" width="9.5" height="3.8" rx="0.8" />
                          <rect x="4" y="9.2" width="6" height="3.8" rx="0.8" />
                        </svg>
                      ),
                    },
                    {
                      id: 'align-center-x',
                      title: 'Căn giữa ngang (X: 50%)',
                      active: Math.abs(tc.x - 50) <= 6,
                      onClick: () => onUpdateClip(tc.id, { x: 50 }, true),
                      svg: (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="currentColor">
                          <rect x="7.4" y="1.5" width="1.2" height="13" rx="0.5" opacity="0.6" />
                          <rect x="2.5" y="3" width="11" height="3.8" rx="0.8" />
                          <rect x="4.5" y="9.2" width="7" height="3.8" rx="0.8" />
                        </svg>
                      ),
                    },
                    {
                      id: 'align-right',
                      title: 'Căn phải (X: 82%)',
                      active: Math.abs(tc.x - 82) <= 6,
                      onClick: () => onUpdateClip(tc.id, { x: 82 }, true),
                      svg: (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="currentColor">
                          <rect x="13.3" y="1.5" width="1.2" height="13" rx="0.5" opacity="0.75" />
                          <rect x="2.5" y="3" width="9.5" height="3.8" rx="0.8" />
                          <rect x="6" y="9.2" width="6" height="3.8" rx="0.8" />
                        </svg>
                      ),
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={tc.locked}
                    title={item.title}
                    aria-label={item.title}
                    onClick={item.onClick}
                    className={`flex-1 h-7 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                      item.active
                        ? 'bg-[#D4A359]/25 text-[#E8C587] border border-[#D4A359]/60'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    {item.svg}
                  </button>
                ))}

                <div className="w-px h-4 bg-white/10 mx-0.5 shrink-0" />

                {(
                  [
                    {
                      id: 'align-top',
                      title: 'Căn trên (Y: 16%)',
                      active: Math.abs(tc.y - 16) <= 6,
                      onClick: () => onUpdateClip(tc.id, { y: 16 }, true),
                      svg: (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="currentColor">
                          <rect x="1.5" y="1.5" width="13" height="1.2" rx="0.5" opacity="0.75" />
                          <rect x="3" y="4" width="3.8" height="9.5" rx="0.8" />
                          <rect x="9.2" y="4" width="3.8" height="6" rx="0.8" />
                        </svg>
                      ),
                    },
                    {
                      id: 'align-center-y',
                      title: 'Căn giữa dọc (Y: 50%)',
                      active: Math.abs(tc.y - 50) <= 6,
                      onClick: () => onUpdateClip(tc.id, { y: 50 }, true),
                      svg: (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="currentColor">
                          <rect x="1.5" y="7.4" width="13" height="1.2" rx="0.5" opacity="0.6" />
                          <rect x="3" y="2.5" width="3.8" height="11" rx="0.8" />
                          <rect x="9.2" y="4.5" width="3.8" height="7" rx="0.8" />
                        </svg>
                      ),
                    },
                    {
                      id: 'align-bottom',
                      title: 'Căn dưới (Y: 84%)',
                      active: Math.abs(tc.y - 84) <= 6,
                      onClick: () => onUpdateClip(tc.id, { y: 84 }, true),
                      svg: (
                        <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="currentColor">
                          <rect x="1.5" y="13.3" width="13" height="1.2" rx="0.5" opacity="0.75" />
                          <rect x="3" y="2.5" width="3.8" height="9.5" rx="0.8" />
                          <rect x="9.2" y="6" width="3.8" height="6" rx="0.8" />
                        </svg>
                      ),
                    },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    disabled={tc.locked}
                    title={item.title}
                    aria-label={item.title}
                    onClick={item.onClick}
                    className={`flex-1 h-7 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                      item.active
                        ? 'bg-[#D4A359]/25 text-[#E8C587] border border-[#D4A359]/60'
                        : 'text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/5 border border-transparent'
                    }`}
                  >
                    {item.svg}
                  </button>
                ))}

                <div className="w-px h-4 bg-white/10 mx-0.5 shrink-0" />

                <button
                  type="button"
                  disabled={tc.locked}
                  title="Căn giữa khung hình (50%, 50%)"
                  aria-label="Căn giữa khung hình (50%, 50%)"
                  onClick={() => onUpdateClip(tc.id, { x: 50, y: 50 }, true)}
                  className={`flex-1 h-7 rounded flex items-center justify-center transition-colors cursor-pointer disabled:opacity-40 ${
                    Math.abs(tc.x - 50) <= 6 && Math.abs(tc.y - 50) <= 6
                      ? 'bg-[#D4A359]/25 text-[#E8C587] border border-[#D4A359]/60'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/5 border border-transparent'
                  }`}
                >
                  <svg viewBox="0 0 16 16" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="1.3">
                    <rect x="2" y="2.5" width="12" height="11" rx="1.4" opacity="0.65" />
                    <path d="M8 5.2v5.6M5.2 8h5.6" strokeLinecap="round" />
                  </svg>
                </button>
              </div>

              {isAdvanced && (
                <>
                  {/* Compact Inline Transform Strip (X, Y, Rotate, Max Width %) */}
                  <div className="grid grid-cols-4 gap-1">
                    <label
                      title="Vị trí ngang X (%)"
                      className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#0B0C0E] border border-white/10 focus-within:border-[#D4A359]"
                    >
                      <span className="text-[10px] font-medium text-[#9CA3AF] shrink-0">X</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={tc.locked}
                        value={Math.round(tc.x)}
                        onChange={(e) =>
                          onUpdateClip(tc.id, { x: clamp(Number(e.target.value) || 0, 0, 100) }, true)
                        }
                        className="w-full min-w-0 bg-transparent text-right font-mono-tabular text-[11px] text-[#F5F5F7] focus:outline-none disabled:opacity-50"
                      />
                    </label>
                    <label
                      title="Vị trí dọc Y (%)"
                      className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#0B0C0E] border border-white/10 focus-within:border-[#D4A359]"
                    >
                      <span className="text-[10px] font-medium text-[#9CA3AF] shrink-0">Y</span>
                      <input
                        type="number"
                        min={0}
                        max={100}
                        disabled={tc.locked}
                        value={Math.round(tc.y)}
                        onChange={(e) =>
                          onUpdateClip(tc.id, { y: clamp(Number(e.target.value) || 0, 0, 100) }, true)
                        }
                        className="w-full min-w-0 bg-transparent text-right font-mono-tabular text-[11px] text-[#F5F5F7] focus:outline-none disabled:opacity-50"
                      />
                    </label>
                    <label
                      title="Xoay (°)"
                      className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#0B0C0E] border border-white/10 focus-within:border-[#D4A359]"
                    >
                      <span className="text-[10px] font-medium text-[#9CA3AF] shrink-0">°</span>
                      <input
                        type="number"
                        min={-180}
                        max={180}
                        disabled={tc.locked}
                        value={Math.round(tc.rotation ?? 0)}
                        onChange={(e) =>
                          onUpdateClip(tc.id, { rotation: clamp(Number(e.target.value) || 0, -180, 180) }, true)
                        }
                        className="w-full min-w-0 bg-transparent text-right font-mono-tabular text-[11px] text-[#F5F5F7] focus:outline-none disabled:opacity-50"
                      />
                    </label>
                    <label
                      title="Độ rộng khung tối đa (%)"
                      className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#0B0C0E] border border-white/10 focus-within:border-[#D4A359]"
                    >
                      <span className="text-[10px] font-medium text-[#9CA3AF] shrink-0">W%</span>
                      <input
                        type="number"
                        min={22}
                        max={96}
                        disabled={tc.locked}
                        value={Math.round(tc.maxWidthPercent ?? 82)}
                        onChange={(e) =>
                          onUpdateClip(
                            tc.id,
                            { maxWidthPercent: clamp(Number(e.target.value) || 82, 22, 96) },
                            true
                          )
                        }
                        className="w-full min-w-0 bg-transparent text-right font-mono-tabular text-[11px] text-[#F5F5F7] focus:outline-none disabled:opacity-50"
                      />
                    </label>
                  </div>

                  {lt && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/8">
                      <span className="text-[10px] text-[#9CA3AF]">Phóng / thu toàn cụm</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={tc.locked}
                          onClick={() => scaleCluster(0.9)}
                          className="px-2.5 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-mono-tabular text-[#E5E7EB] cursor-pointer disabled:opacity-40"
                        >
                          -10%
                        </button>
                        <button
                          type="button"
                          disabled={tc.locked}
                          onClick={() => scaleCluster(1.1)}
                          className="px-2.5 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-mono-tabular text-[#E5E7EB] cursor-pointer disabled:opacity-40"
                        >
                          +10%
                        </button>
                      </div>
                    </div>
                  )}

                  {onReorderLayerClip && (
                    <div className="space-y-1 pt-1 border-t border-white/8">
                      <span className="text-[10px] text-[#9CA3AF] block">Thứ tự lớp</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          disabled={tc.locked}
                          onClick={() => onReorderLayerClip(tc.id, 'forward')}
                          className="min-h-[30px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <ArrowUp className="w-3 h-3 text-[#D4A359]" />
                          <span>Đưa lên trước</span>
                        </button>
                        <button
                          type="button"
                          disabled={tc.locked}
                          onClick={() => onReorderLayerClip(tc.id, 'backward')}
                          className="min-h-[30px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                        >
                          <ArrowDown className="w-3 h-3 text-[#9CA3AF]" />
                          <span>Đưa ra sau</span>
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </section>
        );
      })()}

      {/* AUDIO CLIP PROPERTIES */}
      {selectedClip.type === 'audio' && (
        <section className="space-y-3 pt-2 border-t border-white/8">
          {isAdvanced && (
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-[#9CA3AF] block">Layer trên Timeline</span>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'track_sound', label: 'Sound', role: 'sfx' as const },
                  { id: 'track_audio', label: 'Music', role: 'bgm' as const },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={selectedClip.locked}
                    onClick={() =>
                      onUpdateClip(
                        selectedClip.id,
                        { trackId: opt.id, audioRole: opt.role },
                        true
                      )
                    }
                    className={`py-1.5 rounded-lg border text-xs font-medium cursor-pointer disabled:opacity-50 ${
                      selectedClip.trackId === opt.id
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#111317] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex items-center justify-between">
            <h4 className="text-[11px] font-semibold text-[#9CA3AF]">
              {selectedClip.trackId === 'track_sound' ? 'Điều chỉnh Sound / SFX' : 'Điều chỉnh Music nền'}
            </h4>
            <button
              type="button"
              onClick={() =>
                onUpdateClip(
                  selectedClip.id,
                  { muted: !(selectedClip as AudioClip).muted },
                  true
                )
              }
              className={`px-2 py-1 rounded-md text-[11px] flex items-center gap-1 cursor-pointer ${
                (selectedClip as AudioClip).muted
                  ? 'bg-red-500/20 text-red-300'
                  : 'bg-[#1B1E25] text-[#E5E7EB]'
              }`}
            >
              {(selectedClip as AudioClip).muted ? 'Đang tắt' : 'Đang bật'}
            </button>
          </div>

          <label className="block">
            <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
              <span>{selectedClip.trackId === 'track_sound' ? 'Âm lượng Sound' : 'Âm lượng Music'}</span>
              <span className="font-mono-tabular">
                {Math.round((selectedClip as AudioClip).volume * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={2}
              step={0.05}
              value={(selectedClip as AudioClip).volume}
              onChange={(e) =>
                onUpdateClip(selectedClip.id, { volume: parseFloat(e.target.value) }, true)
              }
              className="studio-slider w-full"
            />
          </label>

          {isAdvanced && (
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="text-[11px] text-[#9CA3AF] block mb-1">Fade In (giây)</span>
                <input
                  type="number"
                  min={0}
                  max={roundTime(selectedClip.duration)}
                  step={0.1}
                  value={(selectedClip as AudioClip).fadeIn}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, { fadeIn: Number(e.target.value) || 0 }, true)
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                />
              </label>
              <label className="block">
                <span className="text-[11px] text-[#9CA3AF] block mb-1">Fade Out (giây)</span>
                <input
                  type="number"
                  min={0}
                  max={roundTime(selectedClip.duration)}
                  step={0.1}
                  value={(selectedClip as AudioClip).fadeOut}
                  onChange={(e) =>
                    onUpdateClip(selectedClip.id, { fadeOut: Number(e.target.value) || 0 }, true)
                  }
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                />
              </label>
            </div>
          )}
        </section>
      )}

      {/* ADJUSTMENT LAYER PROPERTIES (Premiere Pro style: Gaussian Blur, LUT, Color) */}
      {selectedClip.type === 'adjustment' && (() => {
        const ac = selectedClip as AdjustmentClip;
        const adj: ColorAdjustments = ac.colorAdjustments ?? {
          ...DEFAULT_COLOR_ADJUSTMENTS,
        };
        const currentBlur = Math.max(0, Math.min(40, ac.gaussianBlur ?? 0));
        const currentOpacity = Math.max(0, Math.min(1, ac.opacity ?? 1));
        const currentLut = ac.lut;

        const handleUploadCubeFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try {
            const text = await file.text();
            const parsed = parseCubeLutText(text, file.name, file.size);
            await saveCubeLutToDb(parsed);
            onUpdateClip(
              ac.id,
              {
                lut: {
                  lutId: parsed.id,
                  enabled: true,
                  intensity: currentLut?.intensity ?? 0.85,
                },
              },
              true
            );
            setLutUploadNotice(`Đã nạp LUT "${parsed.title}" (${parsed.size}³).`);
          } catch (err) {
            setLutUploadNotice(
              err instanceof Error ? err.message : 'Không đọc được tệp .cube.'
            );
          }
        };

        return (
          <section className="space-y-3.5 pt-2 border-t border-white/8">
            <input
              ref={lutFileInputRef}
              type="file"
              accept=".cube"
              onChange={handleUploadCubeFile}
              className="hidden"
            />

            {isAdvanced && (
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Tên Adjustment Layer</span>
                <input
                  type="text"
                  disabled={ac.locked}
                  value={ac.name}
                  onChange={(e) => onUpdateClip(ac.id, { name: e.target.value }, true)}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                />
              </label>
            )}

            {/* Gaussian Blur */}
            <div ref={effectsSectionRef} className="p-3 rounded-xl bg-[#111317] border border-violet-400/25 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-violet-200 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                  Gaussian Blur
                </span>
                <span className="font-mono-tabular text-[11px] text-[#E8C587]">
                  {currentBlur.toFixed(1)} px
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={40}
                step={0.5}
                disabled={ac.locked}
                value={currentBlur}
                onChange={(e) =>
                  onUpdateClip(ac.id, { gaussianBlur: parseFloat(e.target.value) }, false)
                }
                onPointerUp={(e) =>
                  onUpdateClip(
                    ac.id,
                    { gaussianBlur: parseFloat((e.target as HTMLInputElement).value) },
                    true
                  )
                }
                className="studio-slider w-full"
              />
              <div className="grid grid-cols-5 gap-1">
                {[0, 4, 10, 20, 32].map((px) => (
                  <button
                    key={px}
                    type="button"
                    disabled={ac.locked}
                    onClick={() => onUpdateClip(ac.id, { gaussianBlur: px }, true)}
                    className={`py-1 rounded-md border text-[10.5px] font-mono-tabular cursor-pointer ${
                      Math.abs(currentBlur - px) < 0.3
                        ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                        : 'bg-[#181B22] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {px}px
                  </button>
                ))}
              </div>
            </div>

            {/* 3D Cube LUT */}
            {(() => {
              const evaluatedLuts = availableLuts.map((l) => ({
                lut: l,
                access: evaluateLutAccess(l.id, accessConfig, sessionInfo),
              }));
              const firstAllowedLut =
                evaluatedLuts.find((x) => x.access.allowed)?.lut ?? null;
              const lockedLutCount = evaluatedLuts.filter((x) => !x.access.allowed).length;

              return (
                <div className="p-3 rounded-xl bg-[#111317] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#D4A359]">
                      Áp dụng LUT màu (.cube)
                    </span>
                    <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        disabled={ac.locked}
                        checked={Boolean(currentLut?.enabled)}
                        onChange={(e) => {
                          const targetLutId =
                            currentLut?.lutId || firstAllowedLut?.id || '';
                          if (e.target.checked && targetLutId) {
                            const check = evaluateLutAccess(
                              targetLutId,
                              accessConfig,
                              sessionInfo
                            );
                            if (!check.allowed && currentLut?.lutId !== targetLutId) {
                              setLutPermissionNotice(
                                check.reason || 'LUT này chưa được mở cho tài khoản của bạn.'
                              );
                              return;
                            }
                          }
                          setLutPermissionNotice(null);
                          onUpdateClip(
                            ac.id,
                            {
                              lut: {
                                lutId: targetLutId,
                                enabled: e.target.checked,
                                intensity: currentLut?.intensity ?? 0.85,
                              },
                            },
                            true
                          );
                        }}
                      />
                      <span>Bật LUT</span>
                    </label>
                  </div>

                  <select
                    disabled={ac.locked}
                    value={currentLut?.lutId ?? ''}
                    onChange={(e) => {
                      const chosenId = e.target.value;
                      if (chosenId) {
                        const check = evaluateLutAccess(
                          chosenId,
                          accessConfig,
                          sessionInfo
                        );
                        if (!check.allowed && currentLut?.lutId !== chosenId) {
                          setLutPermissionNotice(
                            check.reason || 'LUT này chưa được mở cho tài khoản của bạn.'
                          );
                          return;
                        }
                      }
                      setLutPermissionNotice(null);
                      onUpdateClip(
                        ac.id,
                        {
                          lut: {
                            lutId: chosenId,
                            enabled: Boolean(chosenId),
                            intensity: currentLut?.intensity ?? 0.85,
                          },
                        },
                        true
                      );
                    }}
                    className="w-full px-2.5 py-2 rounded-lg bg-[#181B22] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="">-- Không áp dụng LUT --</option>
                    {evaluatedLuts.map(({ lut: l, access }) => {
                      const isLocked = !access.allowed && currentLut?.lutId !== l.id;
                      const scopeText = RESOURCE_SCOPE_META[access.rule.scope].shortLabel;
                      return (
                        <option key={l.id} value={l.id} disabled={isLocked}>
                          {isLocked ? `[Khóa · ${scopeText}] ` : ''}
                          {l.title} ({l.size}×{l.size}×{l.size})
                        </option>
                      );
                    })}
                  </select>

                  {lockedLutCount > 0 && (
                    <div className="flex items-center gap-1.5 text-[10.5px] text-[#9CA3AF]">
                      <Lock className="w-3 h-3 text-[#D4A359] shrink-0" />
                      <span>
                        {lockedLutCount} LUT đang giới hạn theo phân quyền Admin.
                      </span>
                    </div>
                  )}

                  {lutPermissionNotice && (
                    <div className="text-[10.5px] text-amber-300">{lutPermissionNotice}</div>
                  )}

                  {isAdvanced && (
                    <>
                      <label className="block space-y-1">
                        <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                          <span>Cường độ LUT</span>
                          <span className="font-mono-tabular">
                            {Math.round((currentLut?.intensity ?? 0.85) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.02}
                          disabled={ac.locked || !currentLut?.lutId}
                          value={currentLut?.intensity ?? 0.85}
                          onChange={(e) =>
                            onUpdateClip(
                              ac.id,
                              {
                                lut: {
                                  lutId: currentLut?.lutId || firstAllowedLut?.id || '',
                                  enabled: true,
                                  intensity: parseFloat(e.target.value),
                                },
                              },
                              false
                            )
                          }
                          onPointerUp={(e) =>
                            onUpdateClip(
                              ac.id,
                              {
                                lut: {
                                  lutId: currentLut?.lutId || firstAllowedLut?.id || '',
                                  enabled: true,
                                  intensity: parseFloat((e.target as HTMLInputElement).value),
                                },
                              },
                              true
                            )
                          }
                          className="studio-slider w-full disabled:opacity-40"
                        />
                      </label>

                      <button
                        type="button"
                        disabled={ac.locked}
                        onClick={() => lutFileInputRef.current?.click()}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Tải tệp LUT (.cube)</span>
                      </button>

                      {lutUploadNotice && (
                        <div className="text-[10.5px] text-emerald-300">{lutUploadNotice}</div>
                      )}
                    </>
                  )}
                </div>
              );
            })()}

            {/* Opacity / Strength & Scope */}
            <div className="p-3 rounded-xl bg-[#111317] border border-white/10 space-y-2.5">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                  <span>Độ mạnh tổng thể (Strength)</span>
                  <span className="font-mono-tabular">{Math.round(currentOpacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.02}
                  disabled={ac.locked}
                  value={currentOpacity}
                  onChange={(e) =>
                    onUpdateClip(ac.id, { opacity: parseFloat(e.target.value) }, false)
                  }
                  onPointerUp={(e) =>
                    onUpdateClip(
                      ac.id,
                      { opacity: parseFloat((e.target as HTMLInputElement).value) },
                      true
                    )
                  }
                  className="studio-slider w-full"
                />
              </label>

              {isAdvanced && (
                <label className="flex items-center justify-between gap-2 pt-1 cursor-pointer">
                  <span className="text-[11px] text-[#D1D5DB]">
                    Áp dụng cả lên lớp Chữ / Phụ đề
                  </span>
                  <input
                    type="checkbox"
                    disabled={ac.locked}
                    checked={ac.affectText !== false}
                    onChange={(e) =>
                      onUpdateClip(ac.id, { affectText: e.target.checked }, true)
                    }
                  />
                </label>
              )}
            </div>

            {/* Color Grading & Duotone (available in both Basic & Advanced) */}
            <div ref={colorSectionRef}>
              <ColorAndDuotoneEditor
                title="Chỉnh màu & Duotone"
                colorAdjustments={adj}
                disabled={ac.locked}
                onChange={(nextAdj, record) =>
                  onUpdateClip(ac.id, { colorAdjustments: nextAdj }, record)
                }
                onReset={() =>
                  onUpdateClip(
                    ac.id,
                    { colorAdjustments: { ...DEFAULT_COLOR_ADJUSTMENTS } },
                    true
                  )
                }
              />
            </div>

            {isAdvanced && (
              <>

                {/* Fade In / Fade Out */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="block">
                    <span className="text-[11px] text-[#9CA3AF] block mb-1">Fade In (giây)</span>
                    <input
                      type="number"
                      min={0}
                      max={roundTime(ac.duration)}
                      step={0.1}
                      disabled={ac.locked}
                      value={ac.fadeIn}
                      onChange={(e) =>
                        onUpdateClip(ac.id, { fadeIn: Number(e.target.value) || 0 }, true)
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] text-[#9CA3AF] block mb-1">Fade Out (giây)</span>
                    <input
                      type="number"
                      min={0}
                      max={roundTime(ac.duration)}
                      step={0.1}
                      disabled={ac.locked}
                      value={ac.fadeOut}
                      onChange={(e) =>
                        onUpdateClip(ac.id, { fadeOut: Number(e.target.value) || 0 }, true)
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#111317] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                    />
                  </label>
                </div>
              </>
            )}
          </section>
        );
      })()}

      <input
        ref={motionImportInputRef}
        type="file"
        accept=".json,.motionpack,.zip"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          const targetId = motionImportTargetIdRef.current ?? selectedClip.id;
          if (f) {
            void parseImportedUniversalTemplateFile(f, 'video_editor').then((res) =>
              setMotionImportReport({ clipId: targetId, result: res })
            );
          }
          e.target.value = '';
        }}
      />

      <UnifiedTemplateBrowserModal
        isOpen={motionBrowserClipId !== null}
        domainFilter="motion_title"
        aspectRatio={
          (aspectRatio === '9:16'
            ? '9:16'
            : aspectRatio === '1:1'
              ? '1:1'
              : '16:9') as MotionTitleAspectRatio
        }
        selectedTemplateId={
          selectedClip.type === 'text' ? selectedClip.motionTitle?.templateId : undefined
        }
        isAdmin={sessionInfo.isAdmin}
        onClose={() => setMotionBrowserClipId(null)}
        onUseTemplate={(tpl: UniversalMotionTemplate) => {
          const targetId = motionBrowserClipId ?? selectedClip.id;
          const mt = universalToMotionTitle(tpl);
          const ratio: MotionTitleAspectRatio =
            aspectRatio === '9:16' ? '9:16' : aspectRatio === '1:1' ? '1:1' : '16:9';
          const userValues: Record<string, string> = {};
          const userColors: Record<string, string> = {};
          const userLogos: Record<string, string> = {};
          for (const field of mt.userEditableFields) {
            if (field.type === 'color') userColors[field.key] = field.defaultValue;
            else if (field.type === 'logo' || field.type === 'image')
              userLogos[field.key] = field.defaultValue;
            else userValues[field.key] = field.defaultValue;
          }
          rawOnUpdateClip(
            targetId,
            {
              name: mt.name,
              duration: mt.duration,
              outPoint: mt.duration,
              motionTitle: {
                templateId: mt.id,
                templateSnapshot: mt,
                aspectRatio: ratio,
                userValues,
                userColors,
                userLogos,
                selectedVariantId: tpl.animation.defaultVariantId,
              },
            },
            true
          );
          setMotionBrowserClipId(null);
        }}
        onCustomizeTemplate={(tpl: UniversalMotionTemplate) => {
          const targetId = motionBrowserClipId ?? selectedClip.id;
          const mt = universalToMotionTitle(tpl);
          const ratio: MotionTitleAspectRatio =
            aspectRatio === '9:16' ? '9:16' : aspectRatio === '1:1' ? '1:1' : '16:9';
          rawOnUpdateClip(
            targetId,
            {
              name: mt.name,
              duration: mt.duration,
              outPoint: mt.duration,
              motionTitle: {
                templateId: mt.id,
                templateSnapshot: mt,
                aspectRatio: ratio,
                userValues: {},
                userColors: {},
                userLogos: {},
                selectedVariantId: tpl.animation.defaultVariantId,
              },
            },
            true
          );
          setMotionBrowserClipId(null);
        }}
        onImportFileSelected={(file) => {
          const targetId = motionBrowserClipId ?? selectedClip.id;
          void parseImportedUniversalTemplateFile(file, 'video_editor').then((res) =>
            setMotionImportReport({ clipId: targetId, result: res })
          );
        }}
      />

      <CompatibilityReportModal
        result={motionImportReport?.result ?? null}
        onClose={() => setMotionImportReport(null)}
        onConfirmImport={(importedTpl) => {
          saveImportedUniversalTemplate(importedTpl);
          const targetId = motionImportReport?.clipId ?? selectedClip.id;
          const mt = universalToMotionTitle(importedTpl);
          const ratio: MotionTitleAspectRatio =
            aspectRatio === '9:16' ? '9:16' : aspectRatio === '1:1' ? '1:1' : '16:9';
          rawOnUpdateClip(
            targetId,
            {
              name: mt.name,
              duration: mt.duration,
              outPoint: mt.duration,
              motionTitle: {
                templateId: mt.id,
                templateSnapshot: mt,
                aspectRatio: ratio,
                userValues: {},
                userColors: {},
                userLogos: {},
                selectedVariantId: importedTpl.animation.defaultVariantId,
              },
            },
            true
          );
          setMotionImportReport(null);
          setMotionBrowserClipId(null);
        }}
      />
    </div>
  );
};
