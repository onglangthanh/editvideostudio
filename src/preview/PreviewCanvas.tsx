import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Gauge,
  Grid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Scan,
  SkipBack,
  SkipForward,
  Sliders,
  Undo2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  ActiveLutPayload,
  WebGLColorPipeline,
  combineColorAdjustments,
  cubeLutToPayload,
  hasActiveColorTransform,
} from '../color-engine/colorProcessor';
import {
  AdjustmentBlurScratch,
  RenderableAdjustmentLayer,
  applyAdjustmentLayersToCanvas,
} from '../color-engine/adjustmentProcessor';
import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import {
  listCubeLutsFromDb,
  subscribeCubeLutsChange,
} from '../project-manager/indexedDbStorage';
import {
  AdjustmentClip,
  AspectRatio,
  LowerThirdConfig,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  TimelineClip,
  TimelineTrack,
  VideoClip,
} from '../types/studio';
import { CubeLutAsset } from '../types/template';
import {
  computeClipFadeAlpha,
  getOverlayRect,
  hasActiveTextClipAnimation,
  renderTextClipToCanvas,
  scaleLowerThirdConfig,
  subscribeLowerThirdImageLoad,
} from '../utils/canvasOverlayRenderer';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import { clamp, formatTimecode, roundTime } from '../utils/timecode';
import {
  computeVideoDrawMetrics,
  isVideoPanAllowed,
  resolveVideoSourceDimensions,
} from '../utils/videoFrameMath';
import { computeSlowMotionBlendAlpha } from '../utils/videoSpeedMath';
import { WebGLOpticalFlowInterpolator } from '../render-engine/opticalFlowInterpolator';
import { syncCaptionWordsWithText } from '../auto-captions/subtitleGenerator';
import { cloneLowerThirdConfig } from '../template-admin/lowerThirdPresets';
import {
  renderCanvasTransition,
  renderEndingTransitionOverlay,
} from '../transitions/canvasTransitionRenderer';
import { normalizeTransitionId } from '../transitions/transitionCatalog';

interface PreviewCanvasProps {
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
  canUndo?: boolean;
  canRedo?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onSetPlayheadTime: (time: number) => void;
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
  onOpenTextProperties?: (clip: TextClip) => void;
  onDoubleClickClip?: (clip: TimelineClip) => boolean | void;
  compactMobile?: boolean;
  hideHeader?: boolean;
  ultraCompactBar?: boolean;
  allowDragLocked?: boolean;
  lockAspectRatio?: boolean;
  hideTopRatioControls?: boolean;
  disableCanvasTransform?: boolean;
  previewFullOpen?: boolean;
  onPreviewFullChange?: (open: boolean) => void;
  onExportFromPreview?: () => void;
  onEmptyAddMedia?: () => void;
  canvasZoom?: 'fit' | number;
  onChangeCanvasZoom?: (zoom: 'fit' | number) => void;
  showSafeArea?: boolean;
  onToggleSafeArea?: () => void;
  showCenterGuides?: boolean;
  onToggleCenterGuides?: () => void;
  showAlignmentGrid?: boolean;
  onToggleAlignmentGrid?: () => void;
  showEditorCanvasControls?: boolean;
  mobileEditorControls?: {
    canSlowMo: boolean;
    isSlowMoActive: boolean;
    slowMoTitle: string;
    onToggleSlowMo: () => void;
    canFade: boolean;
    fadeInActive: boolean;
    fadeInTitle: string;
    onCycleFadeIn: () => void;
    fadeOutActive: boolean;
    fadeOutTitle: string;
    onCycleFadeOut: () => void;
    isPreviewCompact: boolean;
    onTogglePreviewCompact: () => void;
  };
}

interface CanvasHitBox {
  id: string;
  kind: 'text' | 'overlay';
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
  coreCx: number;
  coreCy: number;
  coreW: number;
  coreH: number;
  coreRotation: number;
  locked: boolean;
}

type HandleDragMode =
  | 'resize_nw'
  | 'resize_ne'
  | 'resize_sw'
  | 'resize_se'
  | 'resize_w'
  | 'resize_e'
  | 'rotate';

function normalizePreviewDeg(deg: number): number {
  let d = (((deg + 180) % 360) + 360) % 360 - 180;
  if (d === -180) d = 180;
  return Math.round(d);
}

function snapPreviewDeg(deg: number, shiftHeld: boolean): number {
  const norm = normalizePreviewDeg(deg);
  if (shiftHeld) return norm;
  for (const s of [0, 45, 90, 135, 180, -45, -90, -135, -180]) {
    if (Math.abs(norm - s) <= 4) return s === -180 ? 180 : s;
  }
  return norm;
}

function rotateDelta2D(dx: number, dy: number, deg: number): { x: number; y: number } {
  const rad = (deg * Math.PI) / 180;
  if (Math.abs(rad) < 0.0005) return { x: dx, y: dy };
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return { x: dx * c - dy * s, y: dx * s + dy * c };
}

function getPreviewDimensions(ratio: AspectRatio): { width: number; height: number } {
  switch (ratio) {
    case '9:16':
      return { width: 810, height: 1440 };
    case '4:5':
      return { width: 864, height: 1080 };
    case '1:1':
      return { width: 1080, height: 1080 };
    case '16:9':
    default:
      return { width: 1440, height: 810 };
  }
}

function drawFittedClipWithCropAndEffects(
  ctx: CanvasRenderingContext2D,
  source: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | OffscreenCanvas,
  srcW: number,
  srcH: number,
  destW: number,
  destH: number,
  clip: VideoClip,
  localTimeSec: number,
  alpha = 1
) {
  if (srcW <= 0 || srcH <= 0 || alpha <= 0.001) return;

  const metrics = computeVideoDrawMetrics(clip, srcW, srcH, destW, destH);
  const { sx, sy, sw, sh } = metrics;
  let drawW = metrics.drawW;
  let drawH = metrics.drawH;

  let extraOffsetX = 0;
  let extraOffsetY = 0;
  let blurPx = 0;
  let pulseAlpha = 1;
  const eff =
    clip.effectConfig ??
    (clip.effectPreset && clip.effectPreset !== 'none'
      ? { preset: clip.effectPreset, intensity: 0.65, speed: 1 }
      : undefined);

  if (eff && eff.preset !== 'none') {
    const p = clamp(localTimeSec / Math.max(0.2, clip.duration), 0, 1);
    const inten = clamp(eff.intensity ?? 0.6, 0, 1);
    const spd = Math.max(0.2, eff.speed ?? 1);
    if (eff.preset === 'zoom_in') {
      const z = 1 + 0.18 * inten * p;
      drawW *= z;
      drawH *= z;
    } else if (eff.preset === 'zoom_out') {
      const z = 1 + 0.18 * inten * (1 - p);
      drawW *= z;
      drawH *= z;
    } else if (eff.preset === 'pan_left') {
      const z = 1 + 0.14 * inten;
      drawW *= z;
      drawH *= z;
      extraOffsetX = (0.5 - p) * destW * 0.12 * inten;
    } else if (eff.preset === 'pan_right') {
      const z = 1 + 0.14 * inten;
      drawW *= z;
      drawH *= z;
      extraOffsetX = (p - 0.5) * destW * 0.12 * inten;
    } else if (eff.preset === 'blur_in') {
      blurPx = (1 - Math.min(1, p * 2.2)) * 12 * inten;
    } else if (eff.preset === 'blur_out') {
      blurPx = Math.max(0, (p - 0.55) / 0.45) * 12 * inten;
    } else if (eff.preset === 'pulse') {
      pulseAlpha = 0.85 + 0.15 * Math.sin(localTimeSec * Math.PI * 2 * spd);
    }
  }

  const centerX = metrics.centerX + extraOffsetX;
  const centerY = metrics.centerY + extraOffsetY;
  const rotRad = ((clip.rotation ?? 0) * Math.PI) / 180;

  ctx.save();
  ctx.globalAlpha = clamp(alpha * (clip.opacity ?? 1) * pulseAlpha, 0, 1);
  if (blurPx > 0.25 && 'filter' in ctx) {
    ctx.filter = `blur(${blurPx.toFixed(1)}px)`;
  }
  ctx.translate(centerX, centerY);
  if (Math.abs(rotRad) > 0.001) {
    ctx.rotate(rotRad);
  }
  ctx.drawImage(source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  if (eff?.preset === 'vignette') {
    const inten = clamp(eff.intensity ?? 0.6, 0, 1);
    const grad = ctx.createRadialGradient(
      destW / 2,
      destH / 2,
      Math.min(destW, destH) * 0.28,
      destW / 2,
      destH / 2,
      Math.max(destW, destH) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${(0.75 * inten).toFixed(2)})`);
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, destW, destH);
    ctx.restore();
  }
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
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
  canUndo = false,
  canRedo = false,
  onUndo,
  onRedo,
  onSetPlayheadTime,
  onSetIsPlaying,
  onSetAspectRatio,
  onSelectClip,
  onUpdateClipPosition,
  onUpdateClipPatch,
  onOpenClipEditor,
  onOpenTextProperties,
  onDoubleClickClip,
  compactMobile = false,
  hideHeader = false,
  ultraCompactBar = false,
  allowDragLocked = false,
  lockAspectRatio = false,
  hideTopRatioControls = false,
  disableCanvasTransform = false,
  previewFullOpen,
  onPreviewFullChange,
  onExportFromPreview,
  onEmptyAddMedia,
  canvasZoom,
  onChangeCanvasZoom,
  showSafeArea,
  onToggleSafeArea,
  showCenterGuides,
  onToggleCenterGuides,
  showAlignmentGrid,
  onToggleAlignmentGrid,
  showEditorCanvasControls = false,
  mobileEditorControls,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const stageWrapperRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const baseBufferCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticBaseCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const staticBaseKeyRef = useRef<string>('');
  const videoFrameEpochRef = useRef<number>(0);
  const lastBaseLayerRef = useRef<{ clipId: string; canvas: HTMLCanvasElement } | null>(null);
  const lastVideoFrameRef = useRef<Map<string, { canvas: HTMLCanvasElement; srcTime: number }>>(new Map());
  const slowPrevFrameRef = useRef<Map<string, { canvas: HTMLCanvasElement; ts: number }>>(new Map());
  const slowCurrFrameRef = useRef<Map<string, { canvas: HTMLCanvasElement; ts: number }>>(new Map());
  const lastOverlayFrameRef = useRef<Map<string, { canvas: HTMLCanvasElement; srcTime: number }>>(new Map());
  const scrubFrameCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const clipAssetUrlRef = useRef<Map<string, string>>(new Map());
  const pendingSeekRef = useRef<Map<string, number>>(new Map());
  const seekStartTimeRef = useRef<Map<string, number>>(new Map());
  const seekGenRef = useRef<Map<string, number>>(new Map());
  const rvfcHandleRef = useRef<Map<string, number>>(new Map());
  const livePlayheadRef = useRef<number>(playheadTime);
  const lastTickReportedTimeRef = useRef<number>(playheadTime);
  const externalSeekFlagRef = useRef<boolean>(false);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const colorPipelineRef = useRef<WebGLColorPipeline | null>(null);
  const previewFlowInterpolatorRef = useRef<WebGLOpticalFlowInterpolator | null>(null);
  const adjustmentBlurScratchRef = useRef<AdjustmentBlurScratch>({ padCanvas: null });
  const videoElementsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const overlayVideoElementsRef = useRef<Map<string, HTMLVideoElement>>(new Map());
  const imageCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const textHitBoxesRef = useRef<CanvasHitBox[]>([]);
  const overlayHitBoxesRef = useRef<CanvasHitBox[]>([]);
  const hoveredClipIdRef = useRef<string | null>(null);
  const liveOverridesRef = useRef<
    Map<string, { patch: Partial<TimelineClip>; committed?: boolean }>
  >(new Map());
  const snapGuidesRef = useRef<{
    v: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }>;
    h: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }>;
  }>({ v: [], h: [] });
  const redrawRafRef = useRef<number>(0);
  const selectionBoxElRef = useRef<HTMLDivElement | null>(null);
  const handleBadgeElRef = useRef<HTMLDivElement | null>(null);
  const inlineInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const inlineSessionRecordedRef = useRef<boolean>(false);
  const prevVideoClipsRef = useRef<VideoClip[]>([]);
  const prevVideoClipsSigRef = useRef<string>('');
  const prevOverlayClipsRef = useRef<OverlayClip[]>([]);
  const prevOverlayClipsSigRef = useRef<string>('');
  const prevTextClipsRef = useRef<TextClip[]>([]);
  const prevTextClipsSigRef = useRef<string>('');
  const prevAdjustmentClipsRef = useRef<AdjustmentClip[]>([]);
  const prevAdjustmentClipsSigRef = useRef<string>('');
  const prevVisualMediaRef = useRef<MediaAsset[]>([]);
  const prevVisualMediaSigRef = useRef<string>('');
  const [hoveredClipId, setHoveredClipId] = useState<string | null>(null);
  const [isDraggingCanvasClip, setIsDraggingCanvasClip] = useState(false);
  const [selectedDomBox, setSelectedDomBox] = useState<CanvasHitBox | null>(null);
  const [inlineEditClipId, setInlineEditClipId] = useState<string | null>(null);
  const [internalPreviewFull, setInternalPreviewFull] = useState(false);
  const [stageBox, setStageBox] = useState<{ w: number; h: number } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [loadedDbLuts, setLoadedDbLuts] = useState<CubeLutAsset[]>([]);
  const [videoPanHint, setVideoPanHint] = useState<string | null>(null);
  const videoPanHintElRef = useRef<HTMLDivElement | null>(null);
  const [internalCanvasZoom, setInternalCanvasZoom] = useState<'fit' | number>('fit');
  const [internalSafeArea, setInternalSafeArea] = useState(false);
  const [internalCenterGuides, setInternalCenterGuides] = useState(false);
  const [internalAlignmentGrid, setInternalAlignmentGrid] = useState(false);
  const [stagePan, setStagePan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [isSpacePanningMode, setIsSpacePanningMode] = useState(false);
  const [isPanningStage, setIsPanningStage] = useState(false);
  const stagePanDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const effectiveZoom = canvasZoom ?? internalCanvasZoom;
  const effectiveZoomMult = effectiveZoom === 'fit' ? 1 : clamp(effectiveZoom, 0.5, 2.5);
  const setEffectiveZoom = useCallback(
    (next: 'fit' | number) => {
      const normalized = next === 'fit' ? 'fit' : Math.round(clamp(next, 0.5, 2) * 100) / 100;
      if (onChangeCanvasZoom) {
        onChangeCanvasZoom(normalized);
      } else {
        setInternalCanvasZoom(normalized);
      }
      if (normalized === 'fit' || normalized <= 1) {
        setStagePan({ x: 0, y: 0 });
      }
    },
    [onChangeCanvasZoom]
  );

  const effectiveShowSafeArea = showSafeArea ?? internalSafeArea;
  const handleToggleSafeArea = useCallback(() => {
    if (onToggleSafeArea) onToggleSafeArea();
    else setInternalSafeArea((v) => !v);
  }, [onToggleSafeArea]);

  const effectiveShowCenterGuides = showCenterGuides ?? internalCenterGuides;
  const handleToggleCenterGuides = useCallback(() => {
    if (onToggleCenterGuides) onToggleCenterGuides();
    else setInternalCenterGuides((v) => !v);
  }, [onToggleCenterGuides]);

  const effectiveShowAlignmentGrid = showAlignmentGrid ?? internalAlignmentGrid;
  const handleToggleAlignmentGrid = useCallback(() => {
    if (onToggleAlignmentGrid) onToggleAlignmentGrid();
    else setInternalAlignmentGrid((v) => !v);
  }, [onToggleAlignmentGrid]);

  const scheduleRedraw = useCallback(() => {
    if (redrawRafRef.current) return;
    redrawRafRef.current = requestAnimationFrame(() => {
      redrawRafRef.current = 0;
      drawCompositeFrameRef.current();
    });
  }, []);

  const isPreviewFull = previewFullOpen ?? internalPreviewFull;
  const setPreviewFull = useCallback(
    (next: boolean) => {
      if (onPreviewFullChange) {
        onPreviewFullChange(next);
      } else {
        setInternalPreviewFull(next);
      }
    },
    [onPreviewFullChange]
  );

  const captureFrameToCanvas = useCallback(
    (
      existing: HTMLCanvasElement | undefined,
      vidEl: HTMLVideoElement,
      maxWidth: number
    ): HTMLCanvasElement | null => {
      if (vidEl.readyState < 2 || vidEl.videoWidth <= 0 || vidEl.videoHeight <= 0) {
        return null;
      }
      const scale = Math.min(1, maxWidth / vidEl.videoWidth);
      const targetW = Math.max(2, Math.round(vidEl.videoWidth * scale));
      const targetH = Math.max(2, Math.round(vidEl.videoHeight * scale));
      const target = existing ?? document.createElement('canvas');
      if (target.width !== targetW || target.height !== targetH) {
        target.width = targetW;
        target.height = targetH;
      }
      const c = target.getContext('2d');
      if (!c) return null;
      try {
        c.drawImage(vidEl, 0, 0, targetW, targetH);
        return target;
      } catch {
        return null;
      }
    },
    []
  );

  const recordClipFrame = useCallback(
    (
      clipId: string,
      vidEl: HTMLVideoElement,
      srcTimeSec: number,
      isOverlay = false,
      captureScrubBucket = true
    ) => {
      if (vidEl.seeking || vidEl.readyState < 2 || vidEl.videoWidth <= 0) return;
      const targetMap = isOverlay ? lastOverlayFrameRef.current : lastVideoFrameRef.current;
      const maxHoldW = isOverlay ? 720 : 960;
      const prevEntry = targetMap.get(clipId);
      const updated = captureFrameToCanvas(prevEntry?.canvas, vidEl, maxHoldW);
      if (updated) {
        targetMap.set(clipId, { canvas: updated, srcTime: srcTimeSec });
      }

      if (!isOverlay && captureScrubBucket) {
        const bucket = Math.round(srcTimeSec * 12);
        const key = `${clipId}|${bucket}`;
        const existingBucket = scrubFrameCacheRef.current.get(key);
        const bucketCanvas = captureFrameToCanvas(existingBucket, vidEl, 512);
        if (bucketCanvas) {
          // Refresh LRU order
          if (scrubFrameCacheRef.current.has(key)) {
            scrubFrameCacheRef.current.delete(key);
          }
          scrubFrameCacheRef.current.set(key, bucketCanvas);
          if (scrubFrameCacheRef.current.size > 96) {
            const oldestKey = scrubFrameCacheRef.current.keys().next().value;
            if (oldestKey) scrubFrameCacheRef.current.delete(oldestKey);
          }
        }
      }
    },
    [captureFrameToCanvas]
  );

  const armVideoFrameCallback = useCallback(
    (seekKey: string, clipId: string, vidEl: HTMLVideoElement, isOverlay: boolean) => {
      const rvfcVid = vidEl as HTMLVideoElement & {
        requestVideoFrameCallback?: (
          cb: (now: number, metadata: { mediaTime: number }) => void
        ) => number;
        cancelVideoFrameCallback?: (handle: number) => void;
      };
      if (typeof rvfcVid.requestVideoFrameCallback !== 'function') return;
      const prevHandle = rvfcHandleRef.current.get(seekKey);
      if (prevHandle !== undefined && typeof rvfcVid.cancelVideoFrameCallback === 'function') {
        try {
          rvfcVid.cancelVideoFrameCallback(prevHandle);
        } catch {
          // ignore
        }
      }
      const genAtArm = seekGenRef.current.get(seekKey) ?? 0;
      const handle = rvfcVid.requestVideoFrameCallback((_now, metadata) => {
        if (rvfcHandleRef.current.get(seekKey) === handle) {
          rvfcHandleRef.current.delete(seekKey);
        }
        if ((seekGenRef.current.get(seekKey) ?? 0) !== genAtArm) return;
        if (pendingSeekRef.current.has(seekKey) || vidEl.seeking) return;
        if (vidEl.readyState >= 2 && vidEl.videoWidth > 0) {
          const ts =
            typeof metadata?.mediaTime === 'number' && Number.isFinite(metadata.mediaTime)
              ? metadata.mediaTime
              : vidEl.currentTime;
          recordClipFrame(clipId, vidEl, ts, isOverlay);
          videoFrameEpochRef.current += 1;
          scheduleRedraw();
        }
      });
      rvfcHandleRef.current.set(seekKey, handle);
    },
    [recordClipFrame, scheduleRedraw]
  );

  const getScrubBucketFrame = useCallback(
    (clipId: string, srcTimeSec: number): HTMLCanvasElement | null => {
      const targetBucket = Math.round(srcTimeSec * 12);
      for (const offset of [0, -1, 1, -2, 2]) {
        const hit = scrubFrameCacheRef.current.get(`${clipId}|${targetBucket + offset}`);
        if (hit && hit.width > 0 && hit.height > 0) return hit;
      }
      return null;
    },
    []
  );

  const scheduleVideoSeek = useCallback(
    (seekKey: string, el: HTMLVideoElement, targetTime: number, thresholdSec = 0.025) => {
      const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 3600;
      const clampedTarget = clamp(targetTime, 0, Math.max(0, maxDur - 0.01));
      if (Math.abs(el.currentTime - clampedTarget) <= thresholdSec && !el.seeking) {
        pendingSeekRef.current.delete(seekKey);
        return;
      }
      const now = performance.now();
      const startedAt = seekStartTimeRef.current.get(seekKey) ?? 0;
      const seekTimedOut = el.seeking && now - startedAt > 900;

      if (!el.seeking || seekTimedOut) {
        pendingSeekRef.current.delete(seekKey);
        seekStartTimeRef.current.set(seekKey, now);
        seekGenRef.current.set(seekKey, (seekGenRef.current.get(seekKey) ?? 0) + 1);
        try {
          el.currentTime = clampedTarget;
        } catch {
          // ignore
        }
      } else {
        // Keep the in-flight decode alive and queue only the latest target position
        pendingSeekRef.current.set(seekKey, clampedTarget);
      }
    },
    []
  );

  // Load LUTs automatically if not provided via prop (and refresh when user uploads/deletes .cube)
  useEffect(() => {
    if (luts) return;
    let active = true;
    const refresh = () => {
      listCubeLutsFromDb()
        .then((items) => {
          if (active) setLoadedDbLuts(items);
        })
        .catch(() => {});
    };
    refresh();
    const unsub = subscribeCubeLutsChange(refresh);
    return () => {
      active = false;
      unsub();
    };
  }, [luts]);

  useEffect(() => {
    const lastFrames = lastVideoFrameRef.current;
    const slowPrevFrames = slowPrevFrameRef.current;
    const slowCurrFrames = slowCurrFrameRef.current;
    const lastOvFrames = lastOverlayFrameRef.current;
    const scrubCache = scrubFrameCacheRef.current;
    const pendingSeeks = pendingSeekRef.current;
    const seekStarts = seekStartTimeRef.current;
    const seekGens = seekGenRef.current;
    const rvfcHandles = rvfcHandleRef.current;
    const overrides = liveOverridesRef.current;
    const adjScratch = adjustmentBlurScratchRef.current;
    return () => {
      if (redrawRafRef.current) {
        cancelAnimationFrame(redrawRafRef.current);
        redrawRafRef.current = 0;
      }
      colorPipelineRef.current?.dispose();
      colorPipelineRef.current = null;
      previewFlowInterpolatorRef.current?.dispose();
      previewFlowInterpolatorRef.current = null;
      adjScratch.padCanvas = null;
      lastBaseLayerRef.current = null;
      staticBaseCanvasRef.current = null;
      staticBaseKeyRef.current = '';
      lastFrames.clear();
      slowPrevFrames.clear();
      slowCurrFrames.clear();
      lastOvFrames.clear();
      scrubCache.clear();
      pendingSeeks.clear();
      seekStarts.clear();
      seekGens.clear();
      rvfcHandles.clear();
      overrides.clear();
    };
  }, []);

  useEffect(() => {
    const unsubImg = subscribeLowerThirdImageLoad(() => scheduleRedraw());
    const unsubFonts = subscribeBrandFonts(() => scheduleRedraw());
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (active) scheduleRedraw();
      });
    }
    return () => {
      active = false;
      unsubImg();
      unsubFonts();
    };
  }, [scheduleRedraw]);

  const lutMap = useMemo(() => {
    const map = new Map<string, ActiveLutPayload>();
    for (const builtIn of getBuiltInLutAssets()) {
      map.set(builtIn.id, cubeLutToPayload(builtIn));
    }
    const list = luts ?? loadedDbLuts;
    for (const item of list) {
      map.set(item.id, cubeLutToPayload(item));
    }
    return map;
  }, [luts, loadedDbLuts]);

  // Dragging overlay/text OR panning video directly on canvas
  const dragRef = useRef<{
    clipId: string;
    kind: 'object' | 'video';
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    lastX: number;
    lastY: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    halfWPct: number;
    halfHPct: number;
    hasDragged: boolean;
    snapTargetsX: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }>;
    snapTargetsY: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }>;
  } | null>(null);

  const canvasDims = useMemo(() => getPreviewDimensions(aspectRatio), [aspectRatio]);

  const hiddenTrackIds = useMemo(
    () => new Set((tracks ?? []).filter((t) => t.visible === false).map((t) => t.id)),
    [tracks]
  );

  const trackRankMap = useMemo(() => {
    const map = new Map<string, number>();
    if (tracks && tracks.length > 0) {
      tracks.forEach((t, idx) => map.set(t.id, idx));
    } else {
      map.set('track_subtitle', 0);
      map.set('track_text', 1);
      map.set('track_overlay', 2);
      map.set('track_overlay_fx', 3);
      map.set('track_video', 4);
      map.set('track_sound', 5);
      map.set('track_audio', 6);
    }
    return map;
  }, [tracks]);

  const videoClips = useMemo(() => {
    const next = clips
      .filter((c): c is VideoClip => c.type === 'video' && !hiddenTrackIds.has(c.trackId))
      .sort((a, b) => a.startTime - b.startTime);
    const sig = JSON.stringify(
      next.map((vc) => [
        vc.id,
        vc.mediaId,
        vc.startTime,
        vc.duration,
        vc.inPoint,
        vc.outPoint,
        vc.speed,
        vc.loop,
        vc.volume,
        vc.muted,
        vc.fit,
        vc.x,
        vc.y,
        vc.scale,
        vc.widthPercent,
        vc.heightPercent,
        vc.sourceWidth,
        vc.sourceHeight,
        vc.rotation,
        vc.opacity,
        vc.fadeIn,
        vc.fadeOut,
        vc.transitionIn,
        vc.transitionDuration,
        vc.transitionOut,
        vc.transitionOutDuration,
        vc.backgroundColor,
        vc.crop,
        vc.effectPreset,
        vc.effectConfig,
        vc.colorAdjustments,
        vc.lut,
      ])
    );
    if (sig === prevVideoClipsSigRef.current) {
      return prevVideoClipsRef.current;
    }
    prevVideoClipsSigRef.current = sig;
    prevVideoClipsRef.current = next;
    return next;
  }, [clips, hiddenTrackIds]);

  const overlayClips = useMemo(() => {
    const next = clips
      .filter((c): c is OverlayClip => c.type === 'overlay' && !hiddenTrackIds.has(c.trackId))
      .sort((a, b) => {
        const ra = trackRankMap.get(a.trackId) ?? 2;
        const rb = trackRankMap.get(b.trackId) ?? 2;
        // Higher rank (closer to Video, e.g. Overlay=2) renders first, lower rank (Logo=1) renders on top
        return rb - ra;
      });
    const sig = JSON.stringify(
      next.map((oc) => [
        oc.id,
        oc.trackId,
        oc.mediaId,
        oc.startTime,
        oc.duration,
        oc.inPoint,
        oc.outPoint,
        oc.x,
        oc.y,
        oc.scale,
        oc.rotation,
        oc.opacity,
        oc.blendMode,
        oc.fadeIn,
        oc.fadeOut,
      ])
    );
    if (sig === prevOverlayClipsSigRef.current) {
      return prevOverlayClipsRef.current;
    }
    prevOverlayClipsSigRef.current = sig;
    prevOverlayClipsRef.current = next;
    return next;
  }, [clips, hiddenTrackIds, trackRankMap]);

  // Stabilize only the media entries referenced by video/overlay clips so editing text
  // (or regenerating audio in templates) never triggers <video> seek or image cache scans.
  const visualMedia = useMemo(() => {
    const neededIds = new Set<string>();
    for (const vc of videoClips) {
      if (vc.mediaId) neededIds.add(vc.mediaId);
    }
    for (const oc of overlayClips) {
      if (oc.mediaId) neededIds.add(oc.mediaId);
    }
    const next = media.filter((m) => neededIds.has(m.id));
    const sig = JSON.stringify(next.map((m) => [m.id, m.type, m.objectUrl, m.duration]));
    if (sig === prevVisualMediaSigRef.current) {
      return prevVisualMediaRef.current;
    }
    prevVisualMediaSigRef.current = sig;
    prevVisualMediaRef.current = next;
    return next;
  }, [media, videoClips, overlayClips]);

  const textClips = useMemo(() => {
    const next = clips
      .filter((c): c is TextClip => c.type === 'text' && !hiddenTrackIds.has(c.trackId))
      .sort((a, b) => {
        const ra = trackRankMap.get(a.trackId) ?? 1;
        const rb = trackRankMap.get(b.trackId) ?? 1;
        return rb - ra;
      });
    const sig = JSON.stringify(next);
    if (sig === prevTextClipsSigRef.current) {
      return prevTextClipsRef.current;
    }
    prevTextClipsSigRef.current = sig;
    prevTextClipsRef.current = next;
    return next;
  }, [clips, hiddenTrackIds, trackRankMap]);

  const adjustmentClips = useMemo(() => {
    const next = clips
      .filter(
        (c): c is AdjustmentClip =>
          c.type === 'adjustment' && !hiddenTrackIds.has(c.trackId)
      )
      .sort((a, b) => {
        const ra = trackRankMap.get(a.trackId) ?? 0;
        const rb = trackRankMap.get(b.trackId) ?? 0;
        if (ra !== rb) return rb - ra;
        return a.startTime - b.startTime;
      });
    const sig = JSON.stringify(next);
    if (sig === prevAdjustmentClipsSigRef.current) {
      return prevAdjustmentClipsRef.current;
    }
    prevAdjustmentClipsSigRef.current = sig;
    prevAdjustmentClipsRef.current = next;
    return next;
  }, [clips, hiddenTrackIds, trackRankMap]);

  // Clear committed transient overrides once fresh React clips arrive
  useEffect(() => {
    if (dragRef.current || handleDragRef.current) return;
    let removed = false;
    for (const [id, entry] of liveOverridesRef.current.entries()) {
      if (entry.committed) {
        liveOverridesRef.current.delete(id);
        removed = true;
      }
    }
    if (removed) {
      scheduleRedraw();
    }
  }, [clips, scheduleRedraw]);

  useEffect(() => {
    const activeIds = new Set([...videoClips.map((c) => c.id), ...overlayClips.map((c) => c.id)]);
    for (const key of Array.from(lastVideoFrameRef.current.keys())) {
      if (!activeIds.has(key)) {
        lastVideoFrameRef.current.delete(key);
        slowPrevFrameRef.current.delete(key);
        slowCurrFrameRef.current.delete(key);
      }
    }
    for (const key of Array.from(lastOverlayFrameRef.current.keys())) {
      if (!activeIds.has(key)) lastOverlayFrameRef.current.delete(key);
    }
    for (const key of Array.from(scrubFrameCacheRef.current.keys())) {
      const clipId = key.split('|')[0];
      if (!activeIds.has(clipId)) scrubFrameCacheRef.current.delete(key);
    }
    for (const clip of [...videoClips, ...overlayClips]) {
      const url = visualMedia.find((m) => m.id === clip.mediaId)?.objectUrl ?? '';
      const prevUrl = clipAssetUrlRef.current.get(clip.id);
      if (prevUrl !== undefined && prevUrl !== url) {
        lastVideoFrameRef.current.delete(clip.id);
        slowPrevFrameRef.current.delete(clip.id);
        slowCurrFrameRef.current.delete(clip.id);
        lastOverlayFrameRef.current.delete(clip.id);
        for (const k of Array.from(scrubFrameCacheRef.current.keys())) {
          if (k.startsWith(`${clip.id}|`)) scrubFrameCacheRef.current.delete(k);
        }
      }
      clipAssetUrlRef.current.set(clip.id, url);
    }
  }, [videoClips, overlayClips, visualMedia]);

  useEffect(() => {
    for (const oc of overlayClips) {
      const asset = visualMedia.find((m) => m.id === oc.mediaId);
      if (!asset?.objectUrl || asset.type === 'video') continue;
      const cached = imageCacheRef.current.get(asset.id);
      if (!cached || cached.src !== asset.objectUrl) {
        const img = new Image();
        img.src = asset.objectUrl;
        img.onload = () => {
          videoFrameEpochRef.current += 1;
          scheduleRedraw();
        };
        imageCacheRef.current.set(asset.id, img);
      }
    }
    for (const vc of videoClips) {
      const asset = visualMedia.find((m) => m.id === vc.mediaId);
      if (!asset?.objectUrl || asset.type !== 'image') continue;
      const cached = imageCacheRef.current.get(asset.id);
      if (!cached || cached.src !== asset.objectUrl) {
        const img = new Image();
        img.src = asset.objectUrl;
        img.onload = () => {
          videoFrameEpochRef.current += 1;
          scheduleRedraw();
        };
        imageCacheRef.current.set(asset.id, img);
      }
    }
  }, [overlayClips, videoClips, visualMedia, scheduleRedraw]);

  const drawCompositeFrame = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const currentPlayhead = livePlayheadRef.current;
    const { width: W, height: H } = canvasDims;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, W, H);
    textHitBoxesRef.current = [];
    overlayHitBoxesRef.current = [];

    let activeVideoIndex = videoClips.findIndex(
      (vc) => currentPlayhead >= vc.startTime && currentPlayhead < vc.startTime + vc.duration
    );
    if (activeVideoIndex === -1 && videoClips.length > 0) {
      activeVideoIndex = videoClips.findIndex((vc, idx) => {
        const end = vc.startTime + vc.duration;
        const next = videoClips[idx + 1];
        const prev = idx > 0 ? videoClips[idx - 1] : null;
        const contiguousWithNext = next ? Math.abs(next.startTime - end) <= 0.03 : false;
        const contiguousWithPrev = prev
          ? Math.abs(vc.startTime - (prev.startTime + prev.duration)) <= 0.03
          : false;
        return (
          (contiguousWithPrev &&
            currentPlayhead >= vc.startTime - 0.02 &&
            currentPlayhead < end) ||
          (contiguousWithNext &&
            currentPlayhead >= vc.startTime &&
            currentPlayhead <= end + 0.02)
        );
      });
    }

    let baseFrameDrawn = false;

    const drawSingleVideoRaw = (
      targetCtx: CanvasRenderingContext2D,
      clip: VideoClip,
      alpha: number,
      localClipTime: number
    ): boolean => {
      if (clip.backgroundColor && !clip.mediaId) {
        targetCtx.save();
        targetCtx.globalAlpha = clamp(alpha * (clip.opacity ?? 1), 0, 1);
        targetCtx.fillStyle = clip.backgroundColor;
        targetCtx.fillRect(0, 0, W, H);
        targetCtx.restore();
        return true;
      }
      const asset = visualMedia.find((m) => m.id === clip.mediaId);
      if (asset?.type === 'image') {
        const img = imageCacheRef.current.get(asset.id);
        if (img && img.complete && img.naturalWidth > 0) {
          drawFittedClipWithCropAndEffects(
            targetCtx,
            img,
            img.naturalWidth,
            img.naturalHeight,
            W,
            H,
            clip,
            localClipTime,
            alpha
          );
          return true;
        }
        return false;
      }
      const vidEl = videoElementsRef.current.get(clip.id);
      const speed = clamp(clip.speed ?? 1, 0.25, 4);
      const srcSpan = Math.max(0.1, clip.outPoint - clip.inPoint);
      const desiredSrcTime = clip.loop
        ? clip.inPoint + ((Math.max(0, localClipTime) * speed) % srcSpan)
        : Math.max(0, clip.inPoint + Math.max(0, localClipTime) * speed);

      const cachedEntry = lastVideoFrameRef.current.get(clip.id);
      if (vidEl && !vidEl.seeking && vidEl.readyState >= 2 && vidEl.videoWidth > 0) {
        if (
          !cachedEntry ||
          Math.abs(cachedEntry.srcTime - vidEl.currentTime) > (isPlaying ? 1.5 : 0.04)
        ) {
          recordClipFrame(clip.id, vidEl, vidEl.currentTime, false, !isPlaying);
        }

        // Smooth frame-blended interpolation during active slow-motion playback (optical_flow only)
        const clipSlowMode = clip.slowMotionMode ?? 'optical_flow';
        if (isPlaying && speed < 0.98 && clipSlowMode !== 'standard') {
          const vidTs = vidEl.currentTime;
          const prevEntry = slowPrevFrameRef.current.get(clip.id);
          const currEntry = slowCurrFrameRef.current.get(clip.id);

          if (!currEntry || vidTs < currEntry.ts - 0.15) {
            const c = captureFrameToCanvas(currEntry?.canvas, vidEl, 960);
            if (c) {
              slowCurrFrameRef.current.set(clip.id, { canvas: c, ts: vidTs });
            }
            slowPrevFrameRef.current.delete(clip.id);
          } else if (vidTs > currEntry.ts + 0.008) {
            const nextPrevCanvas = captureFrameToCanvas(prevEntry?.canvas, vidEl, 960);
            if (nextPrevCanvas) {
              // Swap references so old curr becomes prev without reallocating
              const recycledPrevCanvas = prevEntry?.canvas;
              slowPrevFrameRef.current.set(clip.id, { canvas: currEntry.canvas, ts: currEntry.ts });
              const cCtx = nextPrevCanvas.getContext('2d');
              if (recycledPrevCanvas && recycledPrevCanvas === nextPrevCanvas && cCtx) {
                // nextPrevCanvas now holds fresh current frame
              }
              slowCurrFrameRef.current.set(clip.id, { canvas: nextPrevCanvas, ts: vidTs });
            }
          }

          const updatedPrev = slowPrevFrameRef.current.get(clip.id);
          const updatedCurr = slowCurrFrameRef.current.get(clip.id);
          if (
            updatedPrev &&
            updatedCurr &&
            updatedCurr.ts > updatedPrev.ts + 0.005 &&
            updatedCurr.ts - updatedPrev.ts <= 0.22
          ) {
            const pairSpan = Math.min(0.08, Math.max(0.008, updatedCurr.ts - updatedPrev.ts));
            const blendAlpha = computeSlowMotionBlendAlpha(
              updatedCurr.ts,
              updatedCurr.ts + pairSpan,
              desiredSrcTime
            );
            const flowW = updatedCurr.canvas.width;
            const flowH = updatedCurr.canvas.height;
            let drawSource: HTMLCanvasElement | OffscreenCanvas =
              blendAlpha >= 0.5 ? updatedCurr.canvas : updatedPrev.canvas;

            if (
              blendAlpha > 0.015 &&
              blendAlpha < 0.985 &&
              WebGLOpticalFlowInterpolator.isSupported()
            ) {
              if (!previewFlowInterpolatorRef.current) {
                previewFlowInterpolatorRef.current = new WebGLOpticalFlowInterpolator();
              }
              const pairKey = `${clip.id}_${updatedPrev.ts.toFixed(4)}_${updatedCurr.ts.toFixed(4)}_${flowW}x${flowH}`;
              const diag = previewFlowInterpolatorRef.current.prepareSourcePair(
                pairKey,
                updatedPrev.canvas,
                updatedCurr.canvas,
                flowW,
                flowH
              );
              if (
                diag &&
                !diag.isSceneCut &&
                diag.qualityScore >= 0.22 &&
                diag.warpError <= 0.24
              ) {
                const warped = previewFlowInterpolatorRef.current.interpolateToCanvas(
                  blendAlpha,
                  flowW,
                  flowH
                );
                if (warped) {
                  drawSource = warped;
                }
              }
            }

            drawFittedClipWithCropAndEffects(
              targetCtx,
              drawSource,
              drawSource.width,
              drawSource.height,
              W,
              H,
              clip,
              localClipTime,
              alpha
            );
            return true;
          }
        }

        drawFittedClipWithCropAndEffects(
          targetCtx,
          vidEl,
          vidEl.videoWidth,
          vidEl.videoHeight,
          W,
          H,
          clip,
          localClipTime,
          alpha
        );
        return true;
      }

      // While seeking (or just after a hard cut), prefer exact bucket or same-clip cached frame in valid range
      const bucketHit = getScrubBucketFrame(clip.id, desiredSrcTime);
      const validCachedFrame =
        cachedEntry &&
        cachedEntry.canvas.width > 0 &&
        cachedEntry.canvas.height > 0 &&
        (isPlaying
          ? cachedEntry.srcTime >= clip.inPoint - 0.15 && cachedEntry.srcTime <= clip.outPoint + 0.25
          : Math.abs(cachedEntry.srcTime - desiredSrcTime) <= Math.max(0.75, srcSpan))
          ? cachedEntry.canvas
          : null;
      const fallbackFrame = bucketHit ?? validCachedFrame;
      if (fallbackFrame && fallbackFrame.width > 0 && fallbackFrame.height > 0) {
        drawFittedClipWithCropAndEffects(
          targetCtx,
          fallbackFrame,
          fallbackFrame.width,
          fallbackFrame.height,
          W,
          H,
          clip,
          localClipTime,
          alpha
        );
        return true;
      }

      if (vidEl && !vidEl.seeking && vidEl.readyState >= 2 && vidEl.videoWidth > 0) {
        drawFittedClipWithCropAndEffects(
          targetCtx,
          vidEl,
          vidEl.videoWidth,
          vidEl.videoHeight,
          W,
          H,
          clip,
          localClipTime,
          alpha
        );
        return true;
      }
      return false;
    };

    const drawSingleVideoWithColor = (
      targetCtx: CanvasRenderingContext2D,
      clip: VideoClip,
      alpha: number,
      localClipTime: number
    ) => {
      const combinedAdj = combineColorAdjustments(globalColor?.adjustments, clip.colorAdjustments);
      const activeLutRef =
        clip.lut?.enabled && clip.lut.lutId
          ? clip.lut
          : globalColor?.lut?.enabled && globalColor.lut.lutId
          ? globalColor.lut
          : undefined;
      const activeLut = activeLutRef ? lutMap.get(activeLutRef.lutId) ?? null : null;
      const lutIntensity = activeLutRef?.intensity ?? 0;

      const needsColorPass =
        hasActiveColorTransform(combinedAdj, activeLutRef) &&
        (activeLut !== null || hasActiveColorTransform(combinedAdj));

      if (!needsColorPass) {
        if (drawSingleVideoRaw(targetCtx, clip, alpha, localClipTime)) {
          baseFrameDrawn = true;
        }
        return;
      }

      if (!baseBufferCanvasRef.current) {
        baseBufferCanvasRef.current = document.createElement('canvas');
      }
      const buf = baseBufferCanvasRef.current;
      if (buf.width !== W || buf.height !== H) {
        buf.width = W;
        buf.height = H;
      }
      const bCtx = buf.getContext('2d');
      if (!bCtx) {
        if (drawSingleVideoRaw(targetCtx, clip, alpha, localClipTime)) {
          baseFrameDrawn = true;
        }
        return;
      }

      bCtx.fillStyle = '#000000';
      bCtx.fillRect(0, 0, W, H);
      const ok = drawSingleVideoRaw(bCtx, clip, 1, localClipTime);
      if (!ok) return;
      baseFrameDrawn = true;

      if (!colorPipelineRef.current) {
        colorPipelineRef.current = new WebGLColorPipeline();
      }
      const graded = colorPipelineRef.current.processCanvas(
        buf,
        W,
        H,
        combinedAdj,
        activeLut,
        lutIntensity
      );
      targetCtx.save();
      targetCtx.globalAlpha = clamp(alpha, 0, 1);
      targetCtx.drawImage(graded as CanvasImageSource, 0, 0, W, H);
      targetCtx.restore();
    };

    const rawActiveVc = activeVideoIndex !== -1 ? videoClips[activeVideoIndex] : null;
    const activeVcOv = rawActiveVc
      ? (liveOverridesRef.current.get(rawActiveVc.id)?.patch as Partial<VideoClip> | undefined)
      : undefined;
    const activeVc = rawActiveVc ? (activeVcOv ? { ...rawActiveVc, ...activeVcOv } : rawActiveVc) : null;
    const activePrevVc = activeVideoIndex > 0 ? videoClips[activeVideoIndex - 1] : null;
    const baseCacheKey = !isPlaying
      ? JSON.stringify({
          W,
          H,
          t: currentPlayhead,
          e: videoFrameEpochRef.current,
          g: globalColor ?? null,
          v: activeVc
            ? [
                activeVc.id,
                activeVc.mediaId,
                activeVc.startTime,
                activeVc.duration,
                activeVc.inPoint,
                activeVc.outPoint,
                activeVc.speed,
                activeVc.loop,
                activeVc.fit,
                activeVc.x,
                activeVc.y,
                activeVc.scale,
                activeVc.widthPercent,
                activeVc.heightPercent,
                activeVc.sourceWidth,
                activeVc.sourceHeight,
                activeVc.rotation,
                activeVc.opacity,
                activeVc.fadeIn,
                activeVc.fadeOut,
                activeVc.transitionIn,
                activeVc.transitionDuration,
                activeVc.transitionOut,
                activeVc.transitionOutDuration,
                activeVc.backgroundColor,
                activeVc.crop,
                activeVc.effectPreset,
                activeVc.effectConfig,
                activeVc.colorAdjustments,
                activeVc.lut,
              ]
            : null,
          p: activePrevVc
            ? [
                activePrevVc.id,
                activePrevVc.mediaId,
                activePrevVc.startTime,
                activePrevVc.duration,
                activePrevVc.colorAdjustments,
                activePrevVc.lut,
              ]
            : null,
        })
      : '';

    if (
      !isPlaying &&
      baseCacheKey &&
      staticBaseKeyRef.current === baseCacheKey &&
      staticBaseCanvasRef.current &&
      staticBaseCanvasRef.current.width === W &&
      staticBaseCanvasRef.current.height === H
    ) {
      ctx.drawImage(staticBaseCanvasRef.current, 0, 0, W, H);
    } else {
      if (activeVideoIndex !== -1 && activeVc) {
        const vc = activeVc;
        const prevVc = activeVideoIndex > 0 ? videoClips[activeVideoIndex - 1] : null;
        const localT = Math.max(0, currentPlayhead - vc.startTime);

        const normTransitionIn = normalizeTransitionId(vc.transitionIn);
        const isTransitionActive =
          prevVc &&
          normTransitionIn !== 'hard_cut' &&
          Math.abs(prevVc.startTime + prevVc.duration - vc.startTime) < 0.08 &&
          vc.transitionDuration > 0.04 &&
          localT < vc.transitionDuration;

        const fadeAlpha = computeClipFadeAlpha(
          vc.startTime,
          vc.duration,
          vc.fadeIn,
          vc.fadeOut,
          currentPlayhead
        );

        let endingOverlayProgress = 0;
        const normOut = normalizeTransitionId(vc.transitionOut);
        if (
          normOut !== 'hard_cut' &&
          (vc.transitionOutDuration ?? 0.4) > 0.05
        ) {
          const outDur = Math.min(vc.duration * 0.45, vc.transitionOutDuration ?? 0.4);
          if (localT > vc.duration - outDur) {
            endingOverlayProgress = clamp(1 - (vc.duration - localT) / outDur, 0, 1);
          }
        }

        if (isTransitionActive && prevVc) {
          const progress = clamp(localT / Math.max(0.05, vc.transitionDuration), 0, 1);
          renderCanvasTransition({
            ctx,
            width: W,
            height: H,
            transitionId: normTransitionIn,
            progress,
            drawPrev: (targetCtx, alpha) => {
              drawSingleVideoWithColor(
                targetCtx as CanvasRenderingContext2D,
                prevVc,
                alpha * fadeAlpha,
                prevVc.duration
              );
            },
            drawCurr: (targetCtx, alpha) => {
              drawSingleVideoWithColor(
                targetCtx as CanvasRenderingContext2D,
                vc,
                alpha * fadeAlpha,
                localT
              );
            },
          });
        } else {
          drawSingleVideoWithColor(ctx, vc, fadeAlpha, localT);
        }

        if (endingOverlayProgress > 0.002) {
          renderEndingTransitionOverlay({
            ctx,
            width: W,
            height: H,
            endingType: vc.transitionOut,
            progress: endingOverlayProgress,
          });
        }

        if (baseFrameDrawn) {
          if (!isPlaying || lastBaseLayerRef.current?.clipId !== vc.id) {
            const prevHold = lastBaseLayerRef.current;
            const holdCanvas = prevHold?.canvas ?? document.createElement('canvas');
            if (holdCanvas.width !== W || holdCanvas.height !== H) {
              holdCanvas.width = W;
              holdCanvas.height = H;
            }
            const hCtx = holdCanvas.getContext('2d');
            hCtx?.drawImage(canvas, 0, 0, W, H);
            lastBaseLayerRef.current = { clipId: vc.id, canvas: holdCanvas };
          }

          if (!isPlaying && baseCacheKey) {
            if (!staticBaseCanvasRef.current) {
              staticBaseCanvasRef.current = document.createElement('canvas');
            }
            const sb = staticBaseCanvasRef.current;
            if (sb.width !== W || sb.height !== H) {
              sb.width = W;
              sb.height = H;
            }
            const sbCtx = sb.getContext('2d');
            sbCtx?.drawImage(canvas, 0, 0, W, H);
            staticBaseKeyRef.current = baseCacheKey;
          }
        } else if (
          lastBaseLayerRef.current &&
          lastBaseLayerRef.current.canvas.width > 0 &&
          (lastBaseLayerRef.current.clipId === vc.id ||
            (isPlaying &&
              prevVc !== null &&
              lastBaseLayerRef.current.clipId === prevVc.id &&
              Math.abs(prevVc.startTime + prevVc.duration - vc.startTime) <= 0.08))
        ) {
          // Hold valid frame while clip finishes seeking/decoding so contiguous cuts never flash black
          ctx.drawImage(lastBaseLayerRef.current.canvas, 0, 0, W, H);
          staticBaseKeyRef.current = '';
        } else {
          staticBaseKeyRef.current = '';
        }
      } else {
        lastBaseLayerRef.current = null;
        staticBaseKeyRef.current = '';
      }
    }

    // 2. Overlay Track (Logos, PNG Images & MOV/Video Overlays)
    for (const rawOc of overlayClips) {
      const ovEntry = liveOverridesRef.current.get(rawOc.id);
      const oc = ovEntry
        ? ({ ...rawOc, ...(ovEntry.patch as Partial<OverlayClip>) } as OverlayClip)
        : rawOc;
      if (currentPlayhead < oc.startTime || currentPlayhead >= oc.startTime + oc.duration) continue;
      const asset = visualMedia.find((m) => m.id === oc.mediaId);
      if (!asset) continue;

      let sourceEl: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement | null = null;
      let natW = 0;
      let natH = 0;

      if (asset.type === 'video') {
        const vid = overlayVideoElementsRef.current.get(oc.id);
        const cachedOv = lastOverlayFrameRef.current.get(oc.id);
        if (vid && !vid.seeking && vid.readyState >= 2 && vid.videoWidth > 0) {
          if (!cachedOv || Math.abs(cachedOv.srcTime - vid.currentTime) > (isPlaying ? 1.5 : 0.04)) {
            recordClipFrame(oc.id, vid, vid.currentTime, true, !isPlaying);
          }
          sourceEl = vid;
          natW = vid.videoWidth;
          natH = vid.videoHeight;
        } else {
          if (cachedOv && cachedOv.canvas.width > 0 && cachedOv.canvas.height > 0) {
            sourceEl = cachedOv.canvas;
            natW = cachedOv.canvas.width;
            natH = cachedOv.canvas.height;
          } else if (vid && !vid.seeking && vid.readyState >= 2 && vid.videoWidth > 0) {
            sourceEl = vid;
            natW = vid.videoWidth;
            natH = vid.videoHeight;
          } else {
            continue;
          }
        }
      } else {
        const img = imageCacheRef.current.get(asset.id);
        if (!img || !img.complete || img.naturalWidth === 0) continue;
        sourceEl = img;
        natW = img.naturalWidth;
        natH = img.naturalHeight;
      }

      const fadeAlpha = computeClipFadeAlpha(
        oc.startTime,
        oc.duration,
        oc.fadeIn,
        oc.fadeOut,
        currentPlayhead
      );
      const rect = getOverlayRect(oc, natW, natH, W, H);
      const rotRad = ((oc.rotation ?? 0) * Math.PI) / 180;

      ctx.save();
      ctx.globalAlpha = clamp(oc.opacity * fadeAlpha, 0, 1);
      if (oc.blendMode && oc.blendMode !== 'source-over') {
        ctx.globalCompositeOperation = oc.blendMode;
      }
      if (Math.abs(rotRad) > 0.001) {
        const cx = rect.x + rect.w / 2;
        const cy = rect.y + rect.h / 2;
        ctx.translate(cx, cy);
        ctx.rotate(rotRad);
        ctx.drawImage(sourceEl, -rect.w / 2, -rect.h / 2, rect.w, rect.h);
      } else {
        ctx.drawImage(sourceEl, rect.x, rect.y, rect.w, rect.h);
      }
      ctx.restore();

      overlayHitBoxesRef.current.push({
        id: oc.id,
        kind: 'overlay',
        boxX: rect.x,
        boxY: rect.y,
        boxW: rect.w,
        boxH: rect.h,
        coreCx: rect.x + rect.w / 2,
        coreCy: rect.y + rect.h / 2,
        coreW: rect.w,
        coreH: rect.h,
        coreRotation: oc.rotation ?? 0,
        locked: Boolean(oc.locked),
      });

      const isSelected = selectedClipIds.includes(oc.id);
      const isHovered = hoveredClipIdRef.current === oc.id && (allowDragLocked || !oc.locked);
      if ((isSelected && !onUpdateClipPatch) || (isHovered && !isSelected && !dragRef.current && !handleDragRef.current)) {
        ctx.save();
        ctx.strokeStyle = isSelected ? '#D4A359' : 'rgba(212, 163, 89, 0.58)';
        ctx.lineWidth = isSelected ? 2 : 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(rect.x - 3, rect.y - 3, rect.w + 6, rect.h + 6);
        ctx.restore();
      }
    }

    const activeAdjustments: RenderableAdjustmentLayer[] = adjustmentClips
      .map((rawAc) => {
        const ovEntry = liveOverridesRef.current.get(rawAc.id);
        const ac = ovEntry
          ? ({ ...rawAc, ...(ovEntry.patch as Partial<AdjustmentClip>) } as AdjustmentClip)
          : rawAc;
        return {
          id: ac.id,
          startTime: ac.startTime,
          endTime: ac.startTime + ac.duration,
          duration: ac.duration,
          opacity: ac.opacity ?? 1,
          fadeIn: ac.fadeIn ?? 0,
          fadeOut: ac.fadeOut ?? 0,
          gaussianBlur: ac.gaussianBlur ?? 0,
          colorAdjustments: ac.colorAdjustments,
          lut: ac.lut,
          effectConfig:
            ac.effectConfig ??
            (ac.effectPreset && ac.effectPreset !== 'none'
              ? { preset: ac.effectPreset, intensity: 0.65, speed: 1 }
              : undefined),
          affectText: ac.affectText,
        };
      })
      .filter((a) => currentPlayhead >= a.startTime && currentPlayhead < a.endTime);

    const preTextAdjustments = activeAdjustments.filter((a) => a.affectText === false);
    const postTextAdjustments = activeAdjustments.filter((a) => a.affectText !== false);

    if (activeAdjustments.length > 0 && !colorPipelineRef.current) {
      colorPipelineRef.current = new WebGLColorPipeline();
    }

    if (preTextAdjustments.length > 0 && colorPipelineRef.current) {
      applyAdjustmentLayersToCanvas(
        canvas,
        ctx,
        W,
        H,
        currentPlayhead,
        preTextAdjustments,
        colorPipelineRef.current,
        lutMap,
        adjustmentBlurScratchRef.current
      );
    }

    // 3. Text Track (Vietnamese Titles & Captions)
    for (const rawTc of textClips) {
      const tcEntry = liveOverridesRef.current.get(rawTc.id);
      const tc = tcEntry
        ? ({ ...rawTc, ...(tcEntry.patch as Partial<TextClip>) } as TextClip)
        : rawTc;
      if (currentPlayhead < tc.startTime || currentPlayhead >= tc.startTime + tc.duration) continue;
      const hasTitleAnim = hasActiveTextClipAnimation(tc);
      const fadeAlpha = hasTitleAnim
        ? 1
        : computeClipFadeAlpha(
            tc.startTime,
            tc.duration,
            tc.fadeIn,
            tc.fadeOut,
            currentPlayhead
          );
      const metrics = renderTextClipToCanvas(ctx, tc, W, H, fadeAlpha, currentPlayhead);
      textHitBoxesRef.current.push({
        id: tc.id,
        kind: 'text',
        boxX: metrics.boxX,
        boxY: metrics.boxY,
        boxW: metrics.boxW,
        boxH: metrics.boxH,
        coreCx: metrics.coreCx ?? metrics.boxX + metrics.boxW / 2,
        coreCy: metrics.coreCy ?? metrics.boxY + metrics.boxH / 2,
        coreW: metrics.coreW ?? metrics.boxW,
        coreH: metrics.coreH ?? metrics.boxH,
        coreRotation: metrics.coreRotation ?? tc.rotation ?? 0,
        locked: Boolean(tc.locked),
      });

      const isSelected = selectedClipIds.includes(tc.id);
      const isHovered = hoveredClipIdRef.current === tc.id && (allowDragLocked || !tc.locked);
      const isDraggingThis = Boolean(dragRef.current?.hasDragged && dragRef.current?.clipId === tc.id);

      if ((isSelected && !onUpdateClipPatch) || (isHovered && !isSelected && !dragRef.current && !handleDragRef.current)) {
        const bx = metrics.boxX - 4;
        const by = metrics.boxY - 4;
        const bw = metrics.boxW + 8;
        const bh = metrics.boxH + 8;
        ctx.save();
        ctx.strokeStyle = isSelected ? '#D4A359' : 'rgba(212, 163, 89, 0.62)';
        ctx.lineWidth = isSelected ? 2 : 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(bx, by, bw, bh);
        ctx.setLineDash([]);

        if (isSelected && !onUpdateClipPatch) {
          const hs = 6;
          ctx.fillStyle = '#D4A359';
          ctx.fillRect(bx - hs / 2, by - hs / 2, hs, hs);
          ctx.fillRect(bx + bw - hs / 2, by - hs / 2, hs, hs);
          ctx.fillRect(bx - hs / 2, by + bh - hs / 2, hs, hs);
          ctx.fillRect(bx + bw - hs / 2, by + bh - hs / 2, hs, hs);
        }

        if (isHovered && !tc.locked && !isSelected && !isDraggingThis) {
          const hintLabel = 'Kéo di chuyển · Nhấn đúp sửa nội dung';
          ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
          const tw = ctx.measureText(hintLabel).width + 12;
          const badgeX = clamp(bx, 6, W - tw - 6);
          const badgeY = by >= 24 ? by - 22 : by + bh + 4;
          ctx.fillStyle = 'rgba(11, 12, 14, 0.85)';
          ctx.fillRect(badgeX, badgeY, tw, 18);
          ctx.fillStyle = '#E8C587';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(hintLabel, badgeX + 6, badgeY + 9);
        }
        ctx.restore();
      }
    }

    if (postTextAdjustments.length > 0 && colorPipelineRef.current) {
      applyAdjustmentLayersToCanvas(
        canvas,
        ctx,
        W,
        H,
        currentPlayhead,
        postTextAdjustments,
        colorPipelineRef.current,
        lutMap,
        adjustmentBlurScratchRef.current
      );
    }

    // Sync DOM manipulation box directly during active drag (zero React re-renders!) or via state when idle
    const isActiveTransform = Boolean(dragRef.current?.hasDragged || handleDragRef.current);
    if (!isPlaying && selectedClipIds.length > 0) {
      const selId = selectedClipIds[0];
      const nextDom =
        textHitBoxesRef.current.find((h) => h.id === selId) ??
        overlayHitBoxesRef.current.find((h) => h.id === selId) ??
        null;

      if (isActiveTransform && nextDom && selectionBoxElRef.current) {
        const el = selectionBoxElRef.current;
        el.style.left = `${(nextDom.coreCx / W) * 100}%`;
        el.style.top = `${(nextDom.coreCy / H) * 100}%`;
        el.style.width = `${(nextDom.coreW / W) * 100}%`;
        el.style.height = `${(nextDom.coreH / H) * 100}%`;
        el.style.transform = `translate(-50%, -50%) rotate(${nextDom.coreRotation}deg)`;
      } else if (inlineEditClipId !== selId) {
        setSelectedDomBox((prev) => {
          if (!prev && !nextDom) return prev;
          if (
            prev &&
            nextDom &&
            prev.id === nextDom.id &&
            prev.kind === nextDom.kind &&
            prev.locked === nextDom.locked &&
            Math.abs(prev.coreCx - nextDom.coreCx) < 0.4 &&
            Math.abs(prev.coreCy - nextDom.coreCy) < 0.4 &&
            Math.abs(prev.coreW - nextDom.coreW) < 0.4 &&
            Math.abs(prev.coreH - nextDom.coreH) < 0.4 &&
            Math.abs(prev.coreRotation - nextDom.coreRotation) < 0.2
          ) {
            return prev;
          }
          if (
            selectionBoxElRef.current &&
            prev &&
            nextDom &&
            prev.id === nextDom.id &&
            prev.kind === nextDom.kind &&
            prev.locked === nextDom.locked &&
            Math.abs(prev.coreCy - nextDom.coreCy) < 4 &&
            Math.abs(prev.coreH - nextDom.coreH) < 4
          ) {
            const el = selectionBoxElRef.current;
            el.style.left = `${(nextDom.coreCx / W) * 100}%`;
            el.style.top = `${(nextDom.coreCy / H) * 100}%`;
            el.style.width = `${(nextDom.coreW / W) * 100}%`;
            el.style.height = `${(nextDom.coreH / H) * 100}%`;
            el.style.transform = `translate(-50%, -50%) rotate(${nextDom.coreRotation}deg)`;
            return prev;
          }
          return nextDom;
        });
      }
    } else {
      setSelectedDomBox((prev) => (prev ? null : prev));
    }

    // 4. Smart Multi-Object & Center Alignment Snap Guides during Dragging
    if (dragRef.current?.hasDragged && (snapGuidesRef.current.v.length > 0 || snapGuidesRef.current.h.length > 0)) {
      ctx.save();
      ctx.lineWidth = 1.25;
      ctx.setLineDash([5, 4]);
      for (const g of snapGuidesRef.current.v) {
        ctx.strokeStyle =
          g.kind === 'center'
            ? 'rgba(212, 163, 89, 0.92)'
            : g.kind === 'object'
            ? 'rgba(56, 189, 248, 0.88)'
            : 'rgba(212, 163, 89, 0.48)';
        const xPx = Math.round((g.pct / 100) * W) + 0.5;
        ctx.beginPath();
        ctx.moveTo(xPx, 0);
        ctx.lineTo(xPx, H);
        ctx.stroke();
      }
      for (const g of snapGuidesRef.current.h) {
        ctx.strokeStyle =
          g.kind === 'center'
            ? 'rgba(212, 163, 89, 0.92)'
            : g.kind === 'object'
            ? 'rgba(56, 189, 248, 0.88)'
            : 'rgba(212, 163, 89, 0.48)';
        const yPx = Math.round((g.pct / 100) * H) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, yPx);
        ctx.lineTo(W, yPx);
        ctx.stroke();
      }
      ctx.restore();
    }
  }, [
    canvasDims,
    videoClips,
    overlayClips,
    textClips,
    adjustmentClips,
    visualMedia,
    isPlaying,
    selectedClipIds,
    inlineEditClipId,
    allowDragLocked,
    onUpdateClipPatch,
    globalColor,
    lutMap,
    captureFrameToCanvas,
    recordClipFrame,
    getScrubBucketFrame,
  ]);

  const drawCompositeFrameRef = useRef(drawCompositeFrame);
  drawCompositeFrameRef.current = drawCompositeFrame;

  // Keep livePlayheadRef aligned with external seeks / pause jumps without 1-frame stale closure
  if (!isPlaying || Math.abs(playheadTime - livePlayheadRef.current) > 0.25) {
    if (isPlaying && Math.abs(playheadTime - lastTickReportedTimeRef.current) > 0.08) {
      externalSeekFlagRef.current = true;
    }
    livePlayheadRef.current = playheadTime;
  }

  const syncVideoElementsAtTime = useCallback(
    (targetTime: number, playing: boolean) => {
      for (const vc of videoClips) {
        const el = videoElementsRef.current.get(vc.id);
        if (!el) continue;

        const isActive =
          targetTime >= vc.startTime && targetTime < vc.startTime + vc.duration;

        el.muted = vc.muted || vc.volume <= 0.001;
        el.volume = clamp(vc.volume, 0, 1);
        const speed = clamp(vc.speed ?? 1, 0.25, 4);
        if (Math.abs(el.playbackRate - speed) > 0.01) {
          el.playbackRate = speed;
        }
        if ('preservesPitch' in el && !el.preservesPitch) {
          el.preservesPitch = true;
        }

        if (!isActive) {
          if (!el.paused) el.pause();
          const distToStart = vc.startTime - targetTime;
          const distSinceEnd = targetTime - (vc.startTime + vc.duration);
          if (distSinceEnd >= 0 && distSinceEnd <= 0.65) {
            // Keep immediately-ended clip paused near its out-frame for cross-transitions
            if (
              !el.seeking &&
              el.readyState >= 2 &&
              el.videoWidth > 0 &&
              !lastVideoFrameRef.current.has(vc.id)
            ) {
              recordClipFrame(vc.id, el, el.currentTime, false, true);
            }
            pendingSeekRef.current.delete(vc.id);
          } else if (distToStart > 0 && distToStart <= 6.5) {
            if (!el.seeking && el.readyState >= 1 && Math.abs(el.currentTime - vc.inPoint) > 0.04) {
              scheduleVideoSeek(vc.id, el, vc.inPoint, 0.03);
            } else if (
              !el.seeking &&
              el.readyState >= 2 &&
              el.videoWidth > 0 &&
              Math.abs(el.currentTime - vc.inPoint) <= 0.12 &&
              !lastVideoFrameRef.current.has(vc.id)
            ) {
              recordClipFrame(vc.id, el, el.currentTime, false, true);
            }
          } else {
            pendingSeekRef.current.delete(vc.id);
          }
          continue;
        }

        const localElapsed = Math.max(0, targetTime - vc.startTime) * speed;
        const srcSpan = Math.max(0.1, vc.outPoint - vc.inPoint);
        const desiredSrcTime = vc.loop
          ? vc.inPoint + (localElapsed % srcSpan)
          : Math.max(0, vc.inPoint + localElapsed);

        if (playing) {
          const activeDriftThreshold =
            speed < 0.98 ? Math.max(0.7, 0.58 / speed) : 0.58;
          if (!el.seeking && Math.abs(el.currentTime - desiredSrcTime) > activeDriftThreshold) {
            scheduleVideoSeek(vc.id, el, desiredSrcTime, 0.12);
          }
          if (el.paused) {
            el.play().catch(() => {});
          }
        } else {
          if (!el.paused) el.pause();
          scheduleVideoSeek(vc.id, el, desiredSrcTime, 0.02);
        }
      }

      for (const oc of overlayClips) {
        const el = overlayVideoElementsRef.current.get(oc.id);
        if (!el) continue;
        const asset = visualMedia.find((m) => m.id === oc.mediaId);

        const isActive =
          targetTime >= oc.startTime && targetTime < oc.startTime + oc.duration;

        el.muted = true;
        const seekKey = `ov_${oc.id}`;
        if (!isActive) {
          if (!el.paused) el.pause();
          pendingSeekRef.current.delete(seekKey);
          continue;
        }

        const localElapsed = Math.max(0, targetTime - oc.startTime);
        const fallbackDur = asset?.duration || oc.duration;
        const srcSpan = Math.max(0.1, (oc.outPoint || fallbackDur) - oc.inPoint);
        const shouldLoop = oc.duration > srcSpan + 0.05;
        const desiredSrcTime = shouldLoop
          ? oc.inPoint + (localElapsed % srcSpan)
          : Math.max(0, Math.min(fallbackDur, oc.inPoint + localElapsed));

        if (playing) {
          if (!el.seeking && Math.abs(el.currentTime - desiredSrcTime) > 0.28) {
            scheduleVideoSeek(seekKey, el, desiredSrcTime, 0.15);
          }
          if (el.paused) {
            el.play().catch(() => {});
          }
        } else {
          if (!el.paused) el.pause();
          scheduleVideoSeek(seekKey, el, desiredSrcTime, 0.02);
        }
      }
    },
    [videoClips, overlayClips, visualMedia, scheduleVideoSeek, recordClipFrame]
  );

  const syncVideoElementsRef = useRef(syncVideoElementsAtTime);
  syncVideoElementsRef.current = syncVideoElementsAtTime;

  // Sync HTML5 video elements & canvas when paused or when an external seek occurs
  useEffect(() => {
    const isSelfTick =
      isPlaying && Math.abs(playheadTime - lastTickReportedTimeRef.current) < 0.005;
    if (isSelfTick) return;
    livePlayheadRef.current = playheadTime;
    syncVideoElementsAtTime(playheadTime, isPlaying);
    scheduleRedraw();
  }, [playheadTime, isPlaying, syncVideoElementsAtTime, scheduleRedraw]);

  // Redraw composite frame via coalesced RAF when visual props change
  useEffect(() => {
    scheduleRedraw();
  }, [drawCompositeFrame, scheduleRedraw]);

  // Playback RAF Loop (runs canvas + media sync at native 60fps, throttles React UI playhead emissions to ~20fps)
  useEffect(() => {
    if (!isPlaying) return;

    let rafId = 0;
    let lastTs = performance.now();
    let lastUiEmitTs = lastTs;
    let currentClock = livePlayheadRef.current;
    lastTickReportedTimeRef.current = roundTime(currentClock);
    externalSeekFlagRef.current = false;

    const tick = (now: number) => {
      if (externalSeekFlagRef.current) {
        currentClock = livePlayheadRef.current;
        externalSeekFlagRef.current = false;
      }
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      currentClock += dt;

      if (totalDuration > 0 && currentClock >= totalDuration) {
        livePlayheadRef.current = totalDuration;
        lastTickReportedTimeRef.current = totalDuration;
        onSetPlayheadTime(totalDuration);
        onSetIsPlaying(false);
        return;
      }

      livePlayheadRef.current = currentClock;
      syncVideoElementsRef.current(currentClock, true);
      drawCompositeFrameRef.current();

      if (now - lastUiEmitTs >= 48) {
        lastUiEmitTs = now;
        const rounded = roundTime(currentClock);
        lastTickReportedTimeRef.current = rounded;
        onSetPlayheadTime(rounded);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, totalDuration]);

  const setHandleBadgeText = useCallback((label: string | null) => {
    const el = handleBadgeElRef.current;
    if (!el) return;
    if (label) {
      el.textContent = label;
      el.style.display = 'block';
    } else {
      el.style.display = 'none';
    }
  }, []);

  const findHitsAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return [];
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      const px = ((clientX - rect.left) / rect.width) * canvasDims.width;
      const py = ((clientY - rect.top) / rect.height) * canvasDims.height;
      const pad = 10;

      const pointInsideHit = (hit: CanvasHitBox) => {
        const deg = hit.coreRotation || 0;
        if (Math.abs(deg) > 0.05 && hit.coreW > 0 && hit.coreH > 0) {
          const local = rotateDelta2D(px - hit.coreCx, py - hit.coreCy, -deg);
          return (
            Math.abs(local.x) <= hit.coreW / 2 + pad &&
            Math.abs(local.y) <= hit.coreH / 2 + pad
          );
        }
        return (
          px >= hit.boxX - pad &&
          px <= hit.boxX + hit.boxW + pad &&
          py >= hit.boxY - pad &&
          py <= hit.boxY + hit.boxH + pad
        );
      };

      const hits: Array<
        | { kind: 'text'; clip: TextClip; box: CanvasHitBox; locked: boolean }
        | { kind: 'overlay'; clip: OverlayClip; box: CanvasHitBox; locked: boolean }
      > = [];

      const textHits = textHitBoxesRef.current;
      for (let i = textHits.length - 1; i >= 0; i--) {
        const hit = textHits[i];
        if (!pointInsideHit(hit)) continue;
        const base = textClips.find((t) => t.id === hit.id);
        if (base) {
          const ov = liveOverridesRef.current.get(base.id)?.patch as Partial<TextClip> | undefined;
          hits.push({
            kind: 'text',
            clip: ov ? { ...base, ...ov } : base,
            box: hit,
            locked: hit.locked,
          });
        }
      }

      const ovHits = overlayHitBoxesRef.current;
      for (let i = ovHits.length - 1; i >= 0; i--) {
        const hit = ovHits[i];
        if (!pointInsideHit(hit)) continue;
        const base = overlayClips.find((o) => o.id === hit.id);
        if (base) {
          const ov = liveOverridesRef.current.get(base.id)?.patch as Partial<OverlayClip> | undefined;
          hits.push({
            kind: 'overlay',
            clip: ov ? { ...base, ...ov } : base,
            box: hit,
            locked: hit.locked,
          });
        }
      }
      return hits;
    },
    [canvasDims.width, canvasDims.height, textClips, overlayClips]
  );

  const pickHitForInteraction = useCallback(
    (clientX: number, clientY: number, cycleFromSelected = false) => {
      const hits = findHitsAtClientPoint(clientX, clientY);
      if (hits.length === 0) return null;
      if (cycleFromSelected && hits.length > 1) {
        const curIdx = hits.findIndex((h) => h.clip.id === selectedClipIds[0]);
        if (curIdx !== -1) {
          return hits[(curIdx + 1) % hits.length];
        }
      }
      if (!allowDragLocked) {
        const unlocked = hits.find((h) => !h.locked);
        if (unlocked) return unlocked;
      }
      return hits[0];
    },
    [findHitsAtClientPoint, selectedClipIds, allowDragLocked]
  );

  const setVideoPanBadgeText = useCallback((label: string | null) => {
    const el = videoPanHintElRef.current;
    if (el) {
      if (label) {
        el.textContent = label;
        el.style.display = 'block';
      } else {
        el.style.display = 'none';
      }
    }
    if (!label) {
      setVideoPanHint(null);
    }
  }, []);

  const getActiveVideoPanSessionInfo = useCallback(
    (vc: VideoClip) => {
      const asset = visualMedia.find((m) => m.id === vc.mediaId);
      const vidEl = videoElementsRef.current.get(vc.id);
      const imgEl = asset?.type === 'image' ? imageCacheRef.current.get(asset.id) : undefined;
      const { srcW, srcH } = resolveVideoSourceDimensions(
        vc,
        vidEl?.videoWidth || imgEl?.naturalWidth || asset?.width || canvasDims.width,
        vidEl?.videoHeight || imgEl?.naturalHeight || asset?.height || canvasDims.height
      );
      const metrics = computeVideoDrawMetrics(
        vc,
        srcW,
        srcH,
        canvasDims.width,
        canvasDims.height
      );
      const panAllowed = isVideoPanAllowed(metrics.bounds);
      return { metrics, panAllowed };
    },
    [visualMedia, canvasDims.width, canvasDims.height]
  );

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (inlineEditClipId) {
      setInlineEditClipId(null);
    }
    if (isSpacePanningMode || e.button === 1) {
      e.preventDefault();
      stagePanDragRef.current = {
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPanX: stagePan.x,
        origPanY: stagePan.y,
      };
      setIsPanningStage(true);
      return;
    }
    if (disableCanvasTransform) return;
    const hit = pickHitForInteraction(e.clientX, e.clientY, e.altKey);
    if (!hit) {
      if (hoveredClipIdRef.current) {
        hoveredClipIdRef.current = null;
        setHoveredClipId(null);
      }
      setSelectedDomBox((prev) => (prev ? null : prev));

      // Check active video clip at playhead for selection & bounded viewport pan
      const activeVc = videoClips.find(
        (vc) => playheadTime >= vc.startTime && playheadTime < vc.startTime + vc.duration
      );
      if (activeVc && (activeVc.mediaId || activeVc.backgroundColor)) {
        onSelectClip(activeVc.id);
        if (!activeVc.locked || allowDragLocked) {
          const ov = liveOverridesRef.current.get(activeVc.id)?.patch as
            | Partial<VideoClip>
            | undefined;
          const effVc = ov ? { ...activeVc, ...ov } : activeVc;
          const { metrics, panAllowed } = getActiveVideoPanSessionInfo(effVc);
          if (panAllowed.canPanX || panAllowed.canPanY) {
            canvas.setPointerCapture(e.pointerId);
            snapGuidesRef.current = { v: [], h: [] };
            dragRef.current = {
              clipId: activeVc.id,
              kind: 'video',
              startClientX: e.clientX,
              startClientY: e.clientY,
              origX: metrics.clampedX,
              origY: metrics.clampedY,
              lastX: metrics.clampedX,
              lastY: metrics.clampedY,
              minX: metrics.bounds.minX,
              maxX: metrics.bounds.maxX,
              minY: metrics.bounds.minY,
              maxY: metrics.bounds.maxY,
              halfWPct: 50,
              halfHPct: 50,
              hasDragged: false,
              snapTargetsX: [{ pct: 50, kind: 'center' }],
              snapTargetsY: [{ pct: 50, kind: 'center' }],
            };
          }
        }
        scheduleRedraw();
        return;
      }

      if (selectedClipIds.length > 0) {
        onSelectClip('');
      }
      scheduleRedraw();
      return;
    }

    onSelectClip(hit.clip.id);
    if (hit.locked && !allowDragLocked) {
      return;
    }

    // Collect smart snap targets (canvas center, safe margins, grid lines, and other visible objects) once per drag start
    const snapTargetsX: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }> = [
      { pct: 50, kind: 'center' },
      { pct: 8, kind: 'edge' },
      { pct: 92, kind: 'edge' },
    ];
    const snapTargetsY: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }> = [
      { pct: 50, kind: 'center' },
      { pct: 10, kind: 'edge' },
      { pct: 90, kind: 'edge' },
    ];
    if (effectiveShowAlignmentGrid) {
      for (const pct of [10, 20, 30, 33.3, 40, 60, 66.7, 70, 80, 90]) {
        snapTargetsX.push({ pct, kind: 'edge' });
        snapTargetsY.push({ pct, kind: 'edge' });
      }
    }
    const allSiblingBoxes = [...textHitBoxesRef.current, ...overlayHitBoxesRef.current];
    for (const box of allSiblingBoxes) {
      if (box.id === hit.clip.id) continue;
      const cxPct = (box.coreCx / canvasDims.width) * 100;
      const cyPct = (box.coreCy / canvasDims.height) * 100;
      const hwPct = (box.coreW / 2 / canvasDims.width) * 100;
      const hhPct = (box.coreH / 2 / canvasDims.height) * 100;
      snapTargetsX.push(
        { pct: cxPct, kind: 'object' },
        { pct: cxPct - hwPct, kind: 'object' },
        { pct: cxPct + hwPct, kind: 'object' }
      );
      snapTargetsY.push(
        { pct: cyPct, kind: 'object' },
        { pct: cyPct - hhPct, kind: 'object' },
        { pct: cyPct + hhPct, kind: 'object' }
      );
    }

    canvas.setPointerCapture(e.pointerId);
    snapGuidesRef.current = { v: [], h: [] };
    dragRef.current = {
      clipId: hit.clip.id,
      kind: 'object',
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: hit.clip.x,
      origY: hit.clip.y,
      lastX: hit.clip.x,
      lastY: hit.clip.y,
      minX: 1,
      maxX: 99,
      minY: 1,
      maxY: 99,
      halfWPct: ((hit.box.coreW || hit.box.boxW) / 2 / canvasDims.width) * 100,
      halfHPct: ((hit.box.coreH || hit.box.boxH) / 2 / canvasDims.height) * 100,
      hasDragged: false,
      snapTargetsX,
      snapTargetsY,
    };
  };

  const handleCanvasDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const hit = pickHitForInteraction(e.clientX, e.clientY, false);
    if (!hit) return;
    if (onDoubleClickClip) {
      const handled = onDoubleClickClip(hit.clip);
      if (handled !== false) {
        onSelectClip(hit.clip.id);
        onSetIsPlaying(false);
        return;
      }
    }
    if (!onUpdateClipPatch) return;
    if (hit.kind !== 'text') return;
    onSelectClip(hit.clip.id);
    if (hit.locked && !allowDragLocked) return;
    onSetIsPlaying(false);
    setInlineEditClipId(hit.clip.id);
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (!drag) {
      if (handleDragRef.current || disableCanvasTransform) return;
      const hit = pickHitForInteraction(e.clientX, e.clientY, false);
      const nextHover = hit && (!hit.locked || allowDragLocked) ? hit.clip.id : null;
      if (hoveredClipIdRef.current !== nextHover) {
        hoveredClipIdRef.current = nextHover;
        setHoveredClipId(nextHover);
        scheduleRedraw();
      }
      return;
    }

    if (!drag.hasDragged) {
      if (Math.hypot(e.clientX - drag.startClientX, e.clientY - drag.startClientY) < 3) {
        return;
      }
      drag.hasDragged = true;
      setIsDraggingCanvasClip(true);
    }

    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;

    if (drag.kind === 'video') {
      let nextX = Math.round(clamp(drag.origX + dxPct, drag.minX, drag.maxX) * 10) / 10;
      let nextY = Math.round(clamp(drag.origY + dyPct, drag.minY, drag.maxY) * 10) / 10;
      const guidesV: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }> = [];
      const guidesH: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }> = [];

      if (!e.shiftKey) {
        if (drag.maxX - drag.minX > 0.5 && Math.abs(nextX - 50) <= 1.2) {
          nextX = 50;
          guidesV.push({ pct: 50, kind: 'center' });
        }
        if (drag.maxY - drag.minY > 0.5 && Math.abs(nextY - 50) <= 1.2) {
          nextY = 50;
          guidesH.push({ pct: 50, kind: 'center' });
        }
      }

      snapGuidesRef.current = { v: guidesV, h: guidesH };
      drag.lastX = nextX;
      drag.lastY = nextY;
      liveOverridesRef.current.set(drag.clipId, { patch: { x: nextX, y: nextY } });
      const hitEdgeX =
        drag.maxX - drag.minX > 0.5 &&
        (Math.abs(nextX - drag.minX) < 0.25 || Math.abs(nextX - drag.maxX) < 0.25);
      const hitEdgeY =
        drag.maxY - drag.minY > 0.5 &&
        (Math.abs(nextY - drag.minY) < 0.25 || Math.abs(nextY - drag.maxY) < 0.25);
      const edgeSuffix = hitEdgeX || hitEdgeY ? ' · Biên khung' : '';
      setVideoPanBadgeText(`Khung video · X ${nextX.toFixed(0)}% · Y ${nextY.toFixed(0)}%${edgeSuffix}`);
      scheduleRedraw();
      return;
    }

    let nextX = Math.round(clamp(drag.origX + dxPct, 1, 99) * 10) / 10;
    let nextY = Math.round(clamp(drag.origY + dyPct, 1, 99) * 10) / 10;

    const guidesV: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }> = [];
    const guidesH: Array<{ pct: number; kind: 'center' | 'edge' | 'object' }> = [];
    if (!e.shiftKey) {
      const snapThreshold = 1.25;
      // Snap X (center, left edge, right edge)
      let bestDx = snapThreshold;
      let bestSnappedX = nextX;
      let bestGuideV: { pct: number; kind: 'center' | 'edge' | 'object' } | null = null;
      for (const t of drag.snapTargetsX) {
        for (const offset of [0, -drag.halfWPct, drag.halfWPct]) {
          const candidateCenter = t.pct - offset;
          const dist = Math.abs(nextX - candidateCenter);
          const priorityBias = t.kind === 'center' ? -0.15 : 0;
          if (dist + priorityBias < bestDx) {
            bestDx = dist + priorityBias;
            bestSnappedX = Math.round(clamp(candidateCenter, 1, 99) * 10) / 10;
            bestGuideV = t;
          }
        }
      }
      if (bestGuideV) {
        nextX = bestSnappedX;
        guidesV.push(bestGuideV);
      }

      // Snap Y (center, top edge, bottom edge)
      let bestDy = snapThreshold;
      let bestSnappedY = nextY;
      let bestGuideH: { pct: number; kind: 'center' | 'edge' | 'object' } | null = null;
      for (const t of drag.snapTargetsY) {
        for (const offset of [0, -drag.halfHPct, drag.halfHPct]) {
          const candidateCenter = t.pct - offset;
          const dist = Math.abs(nextY - candidateCenter);
          const priorityBias = t.kind === 'center' ? -0.15 : 0;
          if (dist + priorityBias < bestDy) {
            bestDy = dist + priorityBias;
            bestSnappedY = Math.round(clamp(candidateCenter, 1, 99) * 10) / 10;
            bestGuideH = t;
          }
        }
      }
      if (bestGuideH) {
        nextY = bestSnappedY;
        guidesH.push(bestGuideH);
      }
    }

    snapGuidesRef.current = { v: guidesV, h: guidesH };
    drag.lastX = nextX;
    drag.lastY = nextY;
    liveOverridesRef.current.set(drag.clipId, { patch: { x: nextX, y: nextY } });
    setHandleBadgeText(`X ${nextX.toFixed(0)}% · Y ${nextY.toFixed(0)}%`);
    scheduleRedraw();
  };

  const finishCanvasDrag = (e: React.PointerEvent<HTMLCanvasElement>, commitHistory: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    const didMove = drag.hasDragged && (drag.lastX !== drag.origX || drag.lastY !== drag.origY);
    dragRef.current = null;
    snapGuidesRef.current = { v: [], h: [] };
    setHandleBadgeText(null);
    setVideoPanBadgeText(null);
    setIsDraggingCanvasClip(false);
    try {
      canvasRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }

    if (didMove && commitHistory) {
      liveOverridesRef.current.set(drag.clipId, {
        patch: { x: drag.lastX, y: drag.lastY },
        committed: true,
      });
      onUpdateClipPosition(drag.clipId, drag.lastX, drag.lastY, true);
    } else {
      liveOverridesRef.current.delete(drag.clipId);
    }
    scheduleRedraw();
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finishCanvasDrag(e, true);
  };

  const handleCanvasPointerCancel = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finishCanvasDrag(e, false);
  };

  const handleCanvasPointerLeave = () => {
    if (dragRef.current) return;
    if (hoveredClipIdRef.current !== null) {
      hoveredClipIdRef.current = null;
      setHoveredClipId(null);
      scheduleRedraw();
    }
  };

  // Interactive DOM Corner Scale / Edge Width / Top Rotation Handle Dragging
  const handleDragRef = useRef<{
    clipId: string;
    kind: 'text' | 'overlay';
    mode: HandleDragMode;
    startClientX: number;
    startClientY: number;
    startAngleDeg: number;
    centerLogicalX: number;
    centerLogicalY: number;
    origBoxW: number;
    origBoxH: number;
    stageRect: DOMRect;
    origTextClip?: TextClip;
    origOverlayClip?: OverlayClip;
    lastPatch: Partial<TimelineClip> | null;
  } | null>(null);

  const onUpdateClipPatchRef = useRef(onUpdateClipPatch);
  onUpdateClipPatchRef.current = onUpdateClipPatch;

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const sess = handleDragRef.current;
      const patchFn = onUpdateClipPatchRef.current;
      if (!sess || !patchFn) return;
      const rect = sess.stageRect;
      if (rect.width <= 0 || rect.height <= 0) return;

      const dxLogical = ((e.clientX - sess.startClientX) / rect.width) * canvasDims.width;
      const dyLogical = ((e.clientY - sess.startClientY) / rect.height) * canvasDims.height;

      if (sess.mode === 'rotate') {
        const lx = ((e.clientX - rect.left) / rect.width) * canvasDims.width;
        const ly = ((e.clientY - rect.top) / rect.height) * canvasDims.height;
        const curAngle =
          (Math.atan2(lx - sess.centerLogicalX, -(ly - sess.centerLogicalY)) * 180) / Math.PI;
        const delta = curAngle - sess.startAngleDeg;
        const origRot =
          sess.kind === 'text'
            ? sess.origTextClip?.rotation ?? 0
            : sess.origOverlayClip?.rotation ?? 0;
        const nextRot = snapPreviewDeg(origRot + delta, e.shiftKey);
        const patch: Partial<TimelineClip> = { rotation: nextRot };
        sess.lastPatch = patch;
        liveOverridesRef.current.set(sess.clipId, { patch });
        setHandleBadgeText(`Xoay ${nextRot}°`);
        scheduleRedraw();
        return;
      }

      const origRot =
        sess.kind === 'text'
          ? sess.origTextClip?.rotation ?? 0
          : sess.origOverlayClip?.rotation ?? 0;
      const localDelta = rotateDelta2D(dxLogical, dyLogical, -origRot);
      const signX =
        sess.mode === 'resize_e' || sess.mode === 'resize_ne' || sess.mode === 'resize_se'
          ? 1
          : -1;
      const signY =
        sess.mode === 'resize_se' || sess.mode === 'resize_sw'
          ? 1
          : sess.mode === 'resize_ne' || sess.mode === 'resize_nw'
          ? -1
          : 0;

      const isEdgeW = sess.mode === 'resize_w' || sess.mode === 'resize_e';
      const effDx = localDelta.x * signX;
      const effDy = localDelta.y * signY;
      const factorW = clamp((sess.origBoxW + effDx * 2) / Math.max(20, sess.origBoxW), 0.35, 2.8);
      const factorH =
        signY !== 0
          ? clamp((sess.origBoxH + effDy * 2) / Math.max(20, sess.origBoxH), 0.35, 2.8)
          : factorW;
      const uniformFactor = isEdgeW ? factorW : (factorW + factorH) / 2;

      if (sess.kind === 'overlay' && sess.origOverlayClip) {
        const nextScale = clamp(Math.round(sess.origOverlayClip.scale * uniformFactor), 4, 95);
        const patch: Partial<OverlayClip> = { scale: nextScale };
        sess.lastPatch = patch;
        liveOverridesRef.current.set(sess.clipId, { patch });
        setHandleBadgeText(`Cỡ ${nextScale}%`);
        scheduleRedraw();
      } else if (sess.kind === 'text' && sess.origTextClip) {
        const orig = sess.origTextClip;
        if (orig.motionTitle) {
          const baseScale =
            typeof orig.scale === 'number' && Number.isFinite(orig.scale) ? orig.scale : 100;
          const nextScale = clamp(Math.round(baseScale * uniformFactor), 15, 220);
          const patch: Partial<TextClip> = { scale: nextScale };
          sess.lastPatch = patch;
          liveOverridesRef.current.set(sess.clipId, { patch });
          setHandleBadgeText(`Cỡ ${nextScale}%`);
          scheduleRedraw();
        } else if (isEdgeW) {
          const dxPct = ((effDx * 2) / canvasDims.width) * 100;
          const nextMaxW = clamp(Math.round(orig.maxWidthPercent + dxPct), 20, 96);
          const patch: Partial<TextClip> = { maxWidthPercent: nextMaxW };
          sess.lastPatch = patch;
          liveOverridesRef.current.set(sess.clipId, { patch });
          setHandleBadgeText(`Rộng ${nextMaxW}%`);
          scheduleRedraw();
        } else if (orig.lowerThird) {
          const scaledLt = scaleLowerThirdConfig(orig.lowerThird, uniformFactor);
          const nextMaxW = clamp(
            Math.round(orig.maxWidthPercent * (0.35 + 0.65 * uniformFactor)),
            22,
            96
          );
          const nextFs = clamp(Math.round(orig.fontSize * uniformFactor), 14, 120);
          const patch: Partial<TextClip> = {
            lowerThird: scaledLt,
            maxWidthPercent: nextMaxW,
            fontSize: nextFs,
          };
          sess.lastPatch = patch;
          liveOverridesRef.current.set(sess.clipId, { patch });
          setHandleBadgeText(`Tỷ lệ ${Math.round(uniformFactor * 100)}%`);
          scheduleRedraw();
        } else {
          const nextFs = clamp(Math.round(orig.fontSize * uniformFactor), 16, 140);
          const nextMaxW = clamp(
            Math.round(orig.maxWidthPercent * (0.4 + 0.6 * uniformFactor)),
            24,
            96
          );
          const patch: Partial<TextClip> = {
            fontSize: nextFs,
            maxWidthPercent: nextMaxW,
          };
          sess.lastPatch = patch;
          liveOverridesRef.current.set(sess.clipId, { patch });
          setHandleBadgeText(`Cỡ ${nextFs}px`);
          scheduleRedraw();
        }
      }
    };

    const onUp = (commitHistory: boolean) => {
      const sess = handleDragRef.current;
      const patchFn = onUpdateClipPatchRef.current;
      if (!sess) return;
      handleDragRef.current = null;
      setHandleBadgeText(null);
      setIsDraggingCanvasClip(false);
      if (commitHistory && patchFn && sess.lastPatch) {
        liveOverridesRef.current.set(sess.clipId, {
          patch: sess.lastPatch,
          committed: true,
        });
        patchFn(sess.clipId, sess.lastPatch, true);
      } else {
        liveOverridesRef.current.delete(sess.clipId);
      }
      scheduleRedraw();
    };

    const onPointerUp = () => onUp(true);
    const onPointerCancel = () => onUp(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [canvasDims.width, canvasDims.height, scheduleRedraw, setHandleBadgeText]);

  const startHandleDrag = (
    box: CanvasHitBox,
    mode: HandleDragMode,
    e: React.PointerEvent
  ) => {
    if (!onUpdateClipPatch) return;
    if (box.locked && !allowDragLocked) return;
    e.stopPropagation();
    e.preventDefault();
    const wrapper = stageWrapperRef.current;
    if (!wrapper) return;
    const stageRect = wrapper.getBoundingClientRect();
    const lx = ((e.clientX - stageRect.left) / Math.max(1, stageRect.width)) * canvasDims.width;
    const ly = ((e.clientY - stageRect.top) / Math.max(1, stageRect.height)) * canvasDims.height;
    const startAngleDeg =
      (Math.atan2(lx - box.coreCx, -(ly - box.coreCy)) * 180) / Math.PI;

    const rawClip = clips.find((c) => c.id === box.id);
    if (!rawClip) return;
    const pendingOv = liveOverridesRef.current.get(box.id)?.patch;
    const origClip = pendingOv ? ({ ...rawClip, ...pendingOv } as TimelineClip) : rawClip;

    setIsDraggingCanvasClip(true);
    handleDragRef.current = {
      clipId: box.id,
      kind: box.kind,
      mode,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startAngleDeg,
      centerLogicalX: box.coreCx,
      centerLogicalY: box.coreCy,
      origBoxW: Math.max(20, box.coreW),
      origBoxH: Math.max(20, box.coreH),
      stageRect,
      origTextClip:
        origClip.type === 'text'
          ? {
              ...origClip,
              lowerThird: origClip.lowerThird
                ? cloneLowerThirdConfig(origClip.lowerThird)
                : undefined,
            }
          : undefined,
      origOverlayClip: origClip.type === 'overlay' ? { ...origClip } : undefined,
      lastPatch: null,
    };
  };

  const inlineEditClip = useMemo(
    () =>
      inlineEditClipId
        ? textClips.find((t) => t.id === inlineEditClipId && (!t.locked || allowDragLocked)) ??
          null
        : null,
    [inlineEditClipId, textClips, allowDragLocked]
  );

  useEffect(() => {
    if (inlineEditClipId && !inlineEditClip) {
      setInlineEditClipId(null);
    }
  }, [inlineEditClipId, inlineEditClip]);

  useEffect(() => {
    inlineSessionRecordedRef.current = false;
    if (!inlineEditClipId) return;
    const frame = requestAnimationFrame(() => {
      const el = inlineInputRef.current;
      if (!el) return;
      el.focus();
      try {
        const len = el.value.length;
        el.setSelectionRange(len, len);
      } catch {
        // ignore if input type doesn't support selection range
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [inlineEditClipId]);

  const updateInlineLowerThirdLine = (lineId: string, nextVal: string) => {
    if (!inlineEditClip?.lowerThird || !onUpdateClipPatch) return;
    const lt: LowerThirdConfig = inlineEditClip.lowerThird;
    const nextLines = lt.lines.map((l) => (l.id === lineId ? { ...l, text: nextVal } : l));
    const shouldRecord = !inlineSessionRecordedRef.current;
    inlineSessionRecordedRef.current = true;
    onUpdateClipPatch(
      inlineEditClip.id,
      {
        text: nextLines.map((l) => l.text).join('\n'),
        lowerThird: { ...lt, lines: nextLines },
      } as Partial<TextClip>,
      shouldRecord
    );
  };

  const updateInlinePlainText = (nextVal: string) => {
    if (!inlineEditClip || !onUpdateClipPatch) return;
    const shouldRecord = !inlineSessionRecordedRef.current;
    inlineSessionRecordedRef.current = true;
    const patch: Partial<TextClip> = {
      text: nextVal,
      ...(inlineEditClip.captionData
        ? {
            captionData: syncCaptionWordsWithText(
              inlineEditClip.captionData,
              nextVal,
              inlineEditClip.startTime,
              inlineEditClip.duration
            ),
          }
        : {}),
    };
    onUpdateClipPatch(inlineEditClip.id, patch, shouldRecord);
  };

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Reset stage pan when returning to fit zoom
  useEffect(() => {
    if (effectiveZoom === 'fit' || effectiveZoomMult <= 1) {
      setStagePan({ x: 0, y: 0 });
    }
  }, [effectiveZoom, effectiveZoomMult]);

  // Global Space-hold pan & pointer pan listeners when dragging stage
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (effectiveZoomMult > 1) {
        setIsSpacePanningMode(true);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePanningMode(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [effectiveZoomMult]);

  useEffect(() => {
    if (!isPanningStage) return;
    const onMove = (e: PointerEvent) => {
      const drag = stagePanDragRef.current;
      if (!drag) return;
      const dx = e.clientX - drag.startClientX;
      const dy = e.clientY - drag.startClientY;
      setStagePan({
        x: clamp(drag.origPanX + dx, -420, 420),
        y: clamp(drag.origPanY + dy, -420, 420),
      });
    };
    const onUp = () => {
      stagePanDragRef.current = null;
      setIsPanningStage(false);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [isPanningStage]);

  // Measure available stage size so both normal view and Preview Full maximize canvas size without overflow
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const pad = isPreviewFull ? 16 : compactMobile ? 8 : 24;
      const availW = Math.max(120, el.clientWidth - pad);
      const availH = Math.max(90, el.clientHeight - pad);
      const scale = Math.min(availW / canvasDims.width, availH / canvasDims.height);
      const w = Math.max(100, Math.floor(canvasDims.width * scale));
      const h = Math.max(80, Math.floor(canvasDims.height * scale));
      setStageBox((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
    };
    measure();
    const raf = requestAnimationFrame(measure);
    const settleTimer = window.setTimeout(measure, 230);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
      ro.disconnect();
    };
  }, [canvasDims.width, canvasDims.height, isPreviewFull, compactMobile]);

  // Keyboard shortcuts while Preview Full is open (Esc to exit, Space to play/pause, Arrows to seek)
  useEffect(() => {
    if (!isPreviewFull) return;
    const onKey = (e: KeyboardEvent) => {
      if (!containerRef.current || containerRef.current.getClientRects().length === 0) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (document.fullscreenElement) {
          document.exitFullscreen().catch(() => {});
        }
        setPreviewFull(false);
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (totalDuration > 0) {
          if (!isPlaying && playheadTime >= totalDuration - 0.05) {
            onSetPlayheadTime(0);
          }
          onSetIsPlaying(!isPlaying);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSetIsPlaying(false);
        onSetPlayheadTime(Math.max(0, roundTime(playheadTime - 2)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSetIsPlaying(false);
        onSetPlayheadTime(Math.min(totalDuration, roundTime(playheadTime + 2)));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    isPreviewFull,
    setPreviewFull,
    isPlaying,
    playheadTime,
    totalDuration,
    onSetIsPlaying,
    onSetPlayheadTime,
  ]);

  const toggleNativeFullscreen = async () => {
    try {
      if (!document.fullscreenElement && containerRef.current) {
        await containerRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if blocked by iframe sandbox
    }
  };

  const handleTogglePlay = () => {
    if (totalDuration <= 0) return;
    if (!isPlaying && playheadTime >= totalDuration - 0.05) {
      onSetPlayheadTime(0);
    }
    onSetIsPlaying(!isPlaying);
  };

  const clipJumpPoints = useMemo(() => {
    const pts = new Set<number>([0]);
    for (const vc of videoClips) {
      pts.add(roundTime(vc.startTime));
    }
    if (pts.size <= 1) {
      for (const c of clips) {
        pts.add(roundTime(c.startTime));
      }
    }
    if (totalDuration > 0) {
      pts.add(roundTime(totalDuration));
    }
    return Array.from(pts).sort((a, b) => a - b);
  }, [videoClips, clips, totalDuration]);

  const handlePrevClip = () => {
    onSetIsPlaying(false);
    const eps = 0.06;
    for (let i = clipJumpPoints.length - 1; i >= 0; i--) {
      if (clipJumpPoints[i] < playheadTime - eps) {
        onSetPlayheadTime(clipJumpPoints[i]);
        return;
      }
    }
    onSetPlayheadTime(0);
  };

  const handleNextClip = () => {
    onSetIsPlaying(false);
    const eps = 0.06;
    for (let i = 0; i < clipJumpPoints.length; i++) {
      if (clipJumpPoints[i] > playheadTime + eps) {
        onSetPlayheadTime(clipJumpPoints[i]);
        return;
      }
    }
    onSetPlayheadTime(totalDuration);
  };

  return (
    <div
      ref={containerRef}
      role={isPreviewFull ? 'dialog' : undefined}
      aria-label={isPreviewFull ? 'Preview Full — Kiểm tra video toàn màn hình' : undefined}
      className={
        isPreviewFull
          ? 'fixed inset-0 z-[150] flex flex-col bg-[#060709] select-none overflow-hidden'
          : 'flex flex-col h-full w-full bg-[#0B0C0E] select-none overflow-hidden'
      }
    >
      <div className="hidden" aria-hidden="true">
        {(() => {
          const activeIdx = videoClips.findIndex(
            (c) => playheadTime >= c.startTime && playheadTime < c.startTime + c.duration
          );
          return videoClips.map((vc, idx) => {
            const asset = visualMedia.find((m) => m.id === vc.mediaId);
            if (!asset?.objectUrl) return null;
            const nearByIdx =
              activeIdx !== -1
                ? idx >= activeIdx - 1 && idx <= activeIdx + 8
                : Math.abs(vc.startTime - playheadTime) <= 12;
            const midByIdx =
              activeIdx !== -1
                ? idx >= activeIdx - 2 && idx <= activeIdx + 12
                : Math.abs(vc.startTime - playheadTime) <= 24;
            const preloadMode: 'auto' | 'metadata' | 'none' = nearByIdx
              ? 'auto'
              : midByIdx || videoClips.length <= 16
              ? 'metadata'
              : 'none';
            return (
              <video
                key={vc.id}
                ref={(node) => {
                  if (node) videoElementsRef.current.set(vc.id, node);
                  else videoElementsRef.current.delete(vc.id);
                }}
                src={asset.objectUrl}
                playsInline
                preload={preloadMode}
                onLoadedData={(e) => {
                  const vid = e.currentTarget;
                  const tNow = livePlayheadRef.current;
                  const isClipActive = tNow >= vc.startTime && tNow < vc.startTime + vc.duration;
                  const isUpcoming = vc.startTime - tNow >= -0.05 && vc.startTime - tNow <= 7.0;
                  const speed = clamp(vc.speed ?? 1, 0.25, 4);
                  const expectedSrc = isClipActive
                    ? Math.max(0, vc.inPoint + Math.max(0, tNow - vc.startTime) * speed)
                    : vc.inPoint;
                  if (
                    (isClipActive || isUpcoming) &&
                    Math.abs(vid.currentTime - expectedSrc) > 0.06
                  ) {
                    scheduleVideoSeek(vc.id, vid, expectedSrc, 0.03);
                    return;
                  }
                  if (
                    !vid.seeking &&
                    vid.readyState >= 2 &&
                    vid.videoWidth > 0 &&
                    Math.abs(vid.currentTime - expectedSrc) <= 0.15
                  ) {
                    recordClipFrame(vc.id, vid, vid.currentTime, false, true);
                    videoFrameEpochRef.current += 1;
                    scheduleRedraw();
                  }
                }}
                onCanPlay={(e) => {
                  const vid = e.currentTarget;
                  const tNow = livePlayheadRef.current;
                  const isClipActive = tNow >= vc.startTime && tNow < vc.startTime + vc.duration;
                  const isUpcoming = vc.startTime - tNow >= -0.05 && vc.startTime - tNow <= 7.0;
                  if (
                    (isClipActive || isUpcoming) &&
                    !vid.seeking &&
                    vid.readyState >= 2 &&
                    vid.videoWidth > 0 &&
                    !lastVideoFrameRef.current.has(vc.id)
                  ) {
                    recordClipFrame(vc.id, vid, vid.currentTime, false, true);
                    videoFrameEpochRef.current += 1;
                    scheduleRedraw();
                  }
                }}
                onSeeked={(e) => {
                  const vid = e.currentTarget;
                  seekStartTimeRef.current.delete(vc.id);
                  const queued = pendingSeekRef.current.get(vc.id);
                  if (queued !== undefined) {
                    pendingSeekRef.current.delete(vc.id);
                    if (Math.abs(vid.currentTime - queued) > 0.02) {
                      seekStartTimeRef.current.set(vc.id, performance.now());
                      seekGenRef.current.set(vc.id, (seekGenRef.current.get(vc.id) ?? 0) + 1);
                      try {
                        vid.currentTime = queued;
                      } catch {
                        // ignore
                      }
                      return;
                    }
                  }
                  if (!vid.seeking && vid.readyState >= 2 && vid.videoWidth > 0) {
                    recordClipFrame(vc.id, vid, vid.currentTime, false, true);
                    armVideoFrameCallback(vc.id, vc.id, vid, false);
                  }
                  videoFrameEpochRef.current += 1;
                  scheduleRedraw();
                }}
              />
            );
          });
        })()}
        {overlayClips.map((oc) => {
          const asset = visualMedia.find((m) => m.id === oc.mediaId);
          if (!asset?.objectUrl || asset.type !== 'video') return null;
          const seekKey = `ov_${oc.id}`;
          const nearOv =
            playheadTime >= oc.startTime - 2.5 && playheadTime <= oc.startTime + oc.duration + 1;
          return (
            <video
              key={seekKey}
              ref={(node) => {
                if (node) overlayVideoElementsRef.current.set(oc.id, node);
                else overlayVideoElementsRef.current.delete(oc.id);
              }}
              src={asset.objectUrl}
              muted
              playsInline
              preload={nearOv || overlayClips.length <= 6 ? 'auto' : 'metadata'}
              onLoadedData={(e) => {
                const vid = e.currentTarget;
                const expectedSrc = oc.inPoint || 0;
                if (Math.abs(vid.currentTime - expectedSrc) > 0.12) {
                  scheduleVideoSeek(seekKey, vid, expectedSrc, 0.03);
                  return;
                }
                if (!vid.seeking && vid.readyState >= 2 && vid.videoWidth > 0) {
                  recordClipFrame(oc.id, vid, vid.currentTime, true);
                  videoFrameEpochRef.current += 1;
                  scheduleRedraw();
                }
              }}
              onSeeked={(e) => {
                const vid = e.currentTarget;
                seekStartTimeRef.current.delete(seekKey);
                const queued = pendingSeekRef.current.get(seekKey);
                if (queued !== undefined) {
                  pendingSeekRef.current.delete(seekKey);
                  if (Math.abs(vid.currentTime - queued) > 0.02) {
                    seekStartTimeRef.current.set(seekKey, performance.now());
                    seekGenRef.current.set(seekKey, (seekGenRef.current.get(seekKey) ?? 0) + 1);
                    try {
                      vid.currentTime = queued;
                    } catch {
                      // ignore
                    }
                    return;
                  }
                }
                if (!vid.seeking && vid.readyState >= 2 && vid.videoWidth > 0) {
                  recordClipFrame(oc.id, vid, vid.currentTime, true);
                  armVideoFrameCallback(seekKey, oc.id, vid, true);
                }
                videoFrameEpochRef.current += 1;
                scheduleRedraw();
              }}
            />
          );
        })}
      </div>

      {isPreviewFull ? (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-5 py-2 border-b border-white/10 bg-[#111317] shrink-0">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 flex-wrap">
            <span className="text-xs sm:text-sm font-display font-bold text-[#F5F5F7] whitespace-nowrap">
              Khung nhìn mở rộng
            </span>
            {lockAspectRatio || hideTopRatioControls ? (
              <span className="text-[11px] font-mono-tabular font-semibold text-[#D4A359] whitespace-nowrap">
                {aspectRatio === '9:16'
                  ? 'Khung Dọc 9:16'
                  : aspectRatio === '4:5'
                  ? 'Khung Feed 4:5'
                  : aspectRatio === '1:1'
                  ? 'Khung Vuông 1:1'
                  : 'Khung Ngang 16:9'}
              </span>
            ) : (
              <div className="flex items-center gap-1">
                {(['16:9', '9:16', '4:5', '1:1'] as AspectRatio[]).map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => onSetAspectRatio(ratio)}
                    className={`min-h-[32px] px-2.5 rounded-md text-[11px] font-mono-tabular font-medium cursor-pointer transition-colors whitespace-nowrap ${
                      aspectRatio === ratio
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                        : 'bg-[#1B1E25] text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    {ratio}
                  </button>
                ))}
              </div>
            )}
            <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
              {aspectRatio === '16:9'
                ? '1920×1080'
                : aspectRatio === '9:16'
                ? '1080×1920'
                : aspectRatio === '4:5'
                ? '1080×1350'
                : '1080×1080'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={toggleNativeFullscreen}
              title={isFullscreen ? 'Thoát toàn màn hình trình duyệt' : 'Mở toàn màn hình trình duyệt'}
              className="hidden sm:flex min-w-[36px] min-h-[36px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs text-[#D1D5DB] items-center justify-center gap-1.5 cursor-pointer"
            >
              {isFullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            </button>

            {onExportFromPreview && (
              <button
                type="button"
                disabled={clips.length === 0}
                onClick={() => {
                  onSetIsPlaying(false);
                  if (document.fullscreenElement) {
                    document.exitFullscreen().catch(() => {});
                  }
                  setPreviewFull(false);
                  onExportFromPreview();
                }}
                className="min-h-[36px] px-3 sm:px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 text-xs font-bold text-[#0B0C0E] cursor-pointer whitespace-nowrap"
              >
                Xuất Video MP4
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                if (document.fullscreenElement) {
                  document.exitFullscreen().catch(() => {});
                }
                setPreviewFull(false);
              }}
              className="min-h-[36px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Minimize2 className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Thu gọn</span>
            </button>
          </div>
        </div>
      ) : (
        !hideHeader && (
          <div
            className={`flex items-center justify-between gap-1.5 border-b border-white/8 bg-[#111317] shrink-0 ${
              compactMobile ? 'px-2 py-1' : 'px-3 py-1.5'
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 overflow-x-auto no-scrollbar">
              {lockAspectRatio ? (
                <span className="text-[11px] font-mono-tabular font-medium text-[#9CA3AF] whitespace-nowrap">
                  {aspectRatio === '9:16'
                    ? 'Khung Dọc 9:16'
                    : aspectRatio === '4:5'
                    ? 'Khung Feed 4:5'
                    : aspectRatio === '1:1'
                    ? 'Khung Vuông 1:1'
                    : 'Khung Ngang 16:9'}
                </span>
              ) : onEmptyAddMedia ? (
                <>
                  <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                    {(
                      [
                        {
                          ratio: '9:16',
                          label: 'Dọc',
                          icon: (
                            <svg
                              viewBox="0 0 24 24"
                              className={`${compactMobile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} shrink-0`}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.9"
                              aria-hidden="true"
                            >
                              <rect x="7" y="3" width="10" height="18" rx="2" />
                            </svg>
                          ),
                        },
                        {
                          ratio: '4:5',
                          label: 'Feed',
                          icon: (
                            <svg
                              viewBox="0 0 24 24"
                              className={`${compactMobile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} shrink-0`}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.9"
                              aria-hidden="true"
                            >
                              <rect x="6" y="4" width="12" height="16" rx="2" />
                            </svg>
                          ),
                        },
                        {
                          ratio: '1:1',
                          label: 'Vuông',
                          icon: (
                            <svg
                              viewBox="0 0 24 24"
                              className={`${compactMobile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} shrink-0`}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.9"
                              aria-hidden="true"
                            >
                              <rect x="5" y="5" width="14" height="14" rx="2" />
                            </svg>
                          ),
                        },
                        {
                          ratio: '16:9',
                          label: 'Ngang',
                          icon: (
                            <svg
                              viewBox="0 0 24 24"
                              className={`${compactMobile ? 'w-2.5 h-2.5' : 'w-3.5 h-3.5'} shrink-0`}
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.9"
                              aria-hidden="true"
                            >
                              <rect x="3" y="6.5" width="18" height="11" rx="2" />
                            </svg>
                          ),
                        },
                      ] as const
                    ).map((item) => {
                      const active = aspectRatio === item.ratio;
                      return (
                        <button
                          key={item.ratio}
                          type="button"
                          onClick={() => onSetAspectRatio(item.ratio)}
                          aria-pressed={active}
                          className={`${
                            compactMobile
                              ? 'min-h-[28px] px-1.5 py-0.5 text-[9.5px] gap-0.5'
                              : 'min-h-[32px] px-2 py-1 text-[11px] gap-1'
                          } rounded-md border flex items-center justify-center font-semibold leading-none whitespace-nowrap transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F5F5F7]'
                              : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                          }`}
                        >
                          <span className={active ? 'text-[#D4A359]' : 'text-[#9CA3AF]'}>
                            {item.icon}
                          </span>
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <span className="text-[10px] sm:text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap shrink-0">
                    {aspectRatio === '16:9'
                      ? '1920×1080'
                      : aspectRatio === '9:16'
                      ? '1080×1920'
                      : aspectRatio === '4:5'
                      ? '1080×1350'
                      : '1080×1080'}
                  </span>
                </>
              ) : hideTopRatioControls ? null : (
                <>
                  <span className="text-[11px] text-[#9CA3AF] hidden sm:inline mr-1">Tỷ lệ khung:</span>
                  {(['16:9', '9:16', '4:5', '1:1'] as AspectRatio[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => onSetAspectRatio(ratio)}
                      className={`${
                        compactMobile ? 'min-h-[30px] px-2 text-[10.5px]' : 'min-h-[34px] px-2.5 text-[11px]'
                      } py-0.5 rounded-lg font-mono-tabular font-medium transition-colors cursor-pointer whitespace-nowrap ${
                        aspectRatio === ratio
                          ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                          : 'bg-[#1B1E25] text-[#9CA3AF] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </>
              )}
            </div>

            <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
              {showEditorCanvasControls && (
                <>
                  <button
                    type="button"
                    onClick={handleToggleSafeArea}
                    aria-pressed={effectiveShowSafeArea}
                    title="Vùng an toàn (Safe Area 90% / 80%)"
                    className={`min-h-[28px] px-1.5 py-0.5 rounded-md border text-[10.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      effectiveShowSafeArea
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <Scan className="w-3 h-3" />
                    <span className="hidden lg:inline">Safe Area</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleCenterGuides}
                    aria-pressed={effectiveShowCenterGuides}
                    title="Đường căn giữa (Center Guides)"
                    className={`min-h-[28px] px-1.5 py-0.5 rounded-md border text-[10.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      effectiveShowCenterGuides
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <Crosshair className="w-3 h-3" />
                    <span className="hidden xl:inline">Guides</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleAlignmentGrid}
                    aria-pressed={effectiveShowAlignmentGrid}
                    title="Lưới căn chỉnh overlay (Grid)"
                    className={`min-h-[28px] px-1.5 py-0.5 rounded-md border text-[10.5px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                      effectiveShowAlignmentGrid
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                        : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                    }`}
                  >
                    <Grid className="w-3 h-3" />
                    <span className="hidden xl:inline">Grid</span>
                  </button>

                  <div className="hidden sm:flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-[#1B1E25] border border-white/10">
                    <button
                      type="button"
                      onClick={() => setEffectiveZoom(Math.max(0.5, effectiveZoomMult - 0.25))}
                      disabled={effectiveZoomMult <= 0.5}
                      title="Thu nhỏ Canvas"
                      className="w-5 h-5 rounded hover:bg-white/10 disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ZoomOut className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEffectiveZoom('fit')}
                      title="Khớp vừa màn hình (Fit)"
                      className="min-w-[34px] h-5 px-1 rounded hover:bg-white/10 text-[10px] font-mono-tabular text-[#E5E7EB] cursor-pointer"
                    >
                      {effectiveZoom === 'fit' ? 'Fit' : `${Math.round(effectiveZoomMult * 100)}%`}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEffectiveZoom(Math.min(2, effectiveZoomMult + 0.25))}
                      disabled={effectiveZoomMult >= 2}
                      title="Phóng to Canvas"
                      className="w-5 h-5 rounded hover:bg-white/10 disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ZoomIn className="w-3 h-3" />
                    </button>
                    {effectiveZoom !== 'fit' && (
                      <button
                        type="button"
                        onClick={() => setEffectiveZoom('fit')}
                        title="Về Fit"
                        className="w-5 h-5 rounded hover:bg-white/10 text-[#D4A359] flex items-center justify-center cursor-pointer"
                      >
                        <RotateCcw className="w-2.5 h-2.5" />
                      </button>
                    )}
                  </div>
                </>
              )}

              {(!onEmptyAddMedia || lockAspectRatio) && (
                <span className="text-[10px] sm:text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                  {aspectRatio === '16:9'
                    ? '1920×1080'
                    : aspectRatio === '9:16'
                    ? '1080×1920'
                    : aspectRatio === '4:5'
                    ? '1080×1350'
                    : '1080×1080'}
                </span>
              )}
              <button
                type="button"
                onClick={() => setPreviewFull(true)}
                title="Mở rộng khu vực Preview (ẩn timeline & thanh công cụ)"
                className={`${
                  compactMobile ? 'min-h-[28px] px-2 text-[10px]' : 'min-h-[30px] px-2.5 text-[11px]'
                } py-0.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 font-semibold text-[#E8C587] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap`}
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>Mở rộng</span>
              </button>
            </div>
          </div>
        )
      )}

      <div
        ref={stageRef}
        onWheel={(e) => {
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            const delta = e.deltaY < 0 ? 0.1 : -0.1;
            setEffectiveZoom(effectiveZoomMult + delta);
          }
        }}
        onPointerDown={(e) => {
          if (inlineEditClipId) {
            setInlineEditClipId(null);
          }
          if (
            (e.target === stageRef.current && effectiveZoomMult > 1) ||
            isSpacePanningMode ||
            e.button === 1
          ) {
            stagePanDragRef.current = {
              startClientX: e.clientX,
              startClientY: e.clientY,
              origPanX: stagePan.x,
              origPanY: stagePan.y,
            };
            setIsPanningStage(true);
            return;
          }
          if (e.target === stageRef.current) {
            if (hoveredClipIdRef.current) {
              hoveredClipIdRef.current = null;
              setHoveredClipId(null);
            }
            setSelectedDomBox((prev) => (prev ? null : prev));
            if (selectedClipIds.length > 0) {
              onSelectClip('');
            }
          }
        }}
        className={`studio-canvas-stage flex-1 min-h-0 flex items-center justify-center ${
          isPreviewFull
            ? 'p-2 sm:p-4 bg-[#0B0D12]'
            : compactMobile
            ? 'p-1 bg-[#101218]'
            : 'p-2 sm:p-4 bg-[#101218]'
        } relative overflow-hidden ${isSpacePanningMode ? 'cursor-grab' : ''} ${
          isPanningStage ? 'cursor-grabbing' : ''
        }`}
      >
        <div
          ref={stageWrapperRef}
          className="relative shrink-0 flex items-center justify-center shadow-[0_14px_40px_rgba(0,0,0,0.85)] border-[1.5px] border-[#D4A359]/45 bg-black"
          style={
            stageBox
              ? {
                  width: Math.round(stageBox.w * effectiveZoomMult),
                  height: Math.round(stageBox.h * effectiveZoomMult),
                  transform:
                    stagePan.x !== 0 || stagePan.y !== 0
                      ? `translate3d(${stagePan.x}px, ${stagePan.y}px, 0)`
                      : undefined,
                }
              : {
                  aspectRatio: `${canvasDims.width} / ${canvasDims.height}`,
                  height: aspectRatio === '9:16' || aspectRatio === '4:5' ? '100%' : 'auto',
                  width: aspectRatio === '9:16' || aspectRatio === '4:5' ? 'auto' : '100%',
                  maxHeight: '100%',
                  maxWidth: '100%',
                }
          }
        >
          <canvas
            ref={canvasRef}
            width={canvasDims.width}
            height={canvasDims.height}
            onPointerDown={handleCanvasPointerDown}
            onDoubleClick={handleCanvasDoubleClick}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerCancel}
            onPointerLeave={handleCanvasPointerLeave}
            className={`w-full h-full object-contain touch-none ${
              isPanningStage
                ? 'cursor-grabbing'
                : isSpacePanningMode
                ? 'cursor-grab'
                : isDraggingCanvasClip
                ? 'cursor-grabbing'
                : hoveredClipId
                ? 'cursor-grab'
                : 'cursor-default'
            }`}
          />

          {/* Non-blocking Safe Area Overlay (90% Action Safe & 80% Title Safe) */}
          {effectiveShowSafeArea && (
            <div className="pointer-events-none absolute inset-0 z-20">
              <div className="absolute inset-[5%] border border-dashed border-white/30">
                <span className="absolute top-0.5 left-1 text-[9px] font-mono-tabular text-white/45">
                  Action 90%
                </span>
              </div>
              <div className="absolute inset-[10%] border border-dashed border-[#D4A359]/55">
                <span className="absolute top-0.5 left-1 text-[9px] font-mono-tabular text-[#D4A359]/75">
                  Title 80%
                </span>
              </div>
            </div>
          )}

          {/* Non-blocking Alignment Grid Overlay (10% grid + Rule-of-Thirds + Center Axes) */}
          {effectiveShowAlignmentGrid && (
            <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
              {[10, 20, 30, 40, 60, 70, 80, 90].map((pct) => (
                <React.Fragment key={`grid_${pct}`}>
                  <div
                    className="absolute top-0 bottom-0 w-px bg-white/[0.12]"
                    style={{ left: `${pct}%` }}
                  />
                  <div
                    className="absolute left-0 right-0 h-px bg-white/[0.12]"
                    style={{ top: `${pct}%` }}
                  />
                </React.Fragment>
              ))}
              {[33.333, 66.667].map((pct, idx) => (
                <React.Fragment key={`third_${idx}`}>
                  <div
                    className="absolute top-0 bottom-0 border-l border-dashed border-[#D4A359]/50"
                    style={{ left: `${pct}%` }}
                  />
                  <div
                    className="absolute left-0 right-0 border-t border-dashed border-[#D4A359]/50"
                    style={{ top: `${pct}%` }}
                  />
                </React.Fragment>
              ))}
              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-px bg-[#D4A359]/70" />
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-[#D4A359]/70" />
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2.5 h-2.5 rounded-full border border-[#D4A359]/85 bg-[#D4A359]/15" />
              <span className="absolute top-0.5 left-[33.333%] -translate-x-1/2 px-1 rounded bg-black/55 text-[8.5px] font-mono-tabular text-[#E8C587]">
                1/3
              </span>
              <span className="absolute top-0.5 left-1/2 -translate-x-1/2 px-1 rounded bg-black/55 text-[8.5px] font-mono-tabular text-[#E8C587]">
                50%
              </span>
              <span className="absolute top-0.5 left-[66.667%] -translate-x-1/2 px-1 rounded bg-black/55 text-[8.5px] font-mono-tabular text-[#E8C587]">
                2/3
              </span>
            </div>
          )}

          {/* Non-blocking Center Guides Overlay */}
          {effectiveShowCenterGuides && (
            <div className="pointer-events-none absolute inset-0 z-20">
              <div className="absolute top-0 bottom-0 left-1/2 -translate-x-1/2 w-px bg-[#D4A359]/45" />
              <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-px bg-[#D4A359]/45" />
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-3 h-3 rounded-full border border-[#D4A359]/70" />
            </div>
          )}

          {/* Live Video Panning Bounds Indicator */}
          <div
            ref={videoPanHintElRef}
            style={{ display: videoPanHint ? 'block' : 'none' }}
            className="pointer-events-none absolute top-2 left-1/2 -translate-x-1/2 z-30 px-2.5 py-1 rounded-md bg-[#0B0C0E]/90 border border-[#D4A359]/75 text-[10.5px] font-mono-tabular font-semibold text-[#FDE68A] whitespace-nowrap shadow-lg"
          />

          {/* Interactive DOM Selection Box + Corner Scale / Width / Rotation Handles */}
          {!isPlaying &&
            selectedDomBox &&
            onUpdateClipPatch &&
            (allowDragLocked || !selectedDomBox.locked) &&
            inlineEditClipId !== selectedDomBox.id && (
              <div
                ref={selectionBoxElRef}
                style={{
                  position: 'absolute',
                  left: `${(selectedDomBox.coreCx / canvasDims.width) * 100}%`,
                  top: `${(selectedDomBox.coreCy / canvasDims.height) * 100}%`,
                  width: `${(selectedDomBox.coreW / canvasDims.width) * 100}%`,
                  height: `${(selectedDomBox.coreH / canvasDims.height) * 100}%`,
                  transform: `translate(-50%, -50%) rotate(${selectedDomBox.coreRotation}deg)`,
                  zIndex: 25,
                }}
                className="pointer-events-none"
              >
                <div className="pointer-events-none absolute -inset-1 border-[1.5px] border-[#D4A359] rounded-sm shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" />

                {/* Top Rotation Knob (expanded 36px touch hit target) */}
                <button
                  type="button"
                  title="Xoay đối tượng (giữ Shift để xoay tự do)"
                  onPointerDown={(e) => startHandleDrag(selectedDomBox, 'rotate', e)}
                  className="pointer-events-auto absolute -top-9 left-1/2 -translate-x-1/2 w-9 h-9 flex items-center justify-center cursor-grab active:cursor-grabbing"
                >
                  <span className="w-5.5 h-5.5 rounded-full bg-[#14161B] border border-[#D4A359] text-[#D4A359] flex items-center justify-center shadow-md">
                    <RotateCw className="w-2.5 h-2.5" />
                  </span>
                </button>
                <div className="pointer-events-none absolute -top-2.5 left-1/2 -translate-x-1/2 w-px h-2 bg-[#D4A359]" />

                {/* Live Position / Scale / Rotation Badge (mutated directly at 120fps during drag) */}
                <div
                  ref={handleBadgeElRef}
                  style={{ display: 'none' }}
                  className="pointer-events-none absolute -top-14 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded bg-[#0B0C0E]/90 border border-[#D4A359]/70 text-[10px] font-mono-tabular font-semibold text-[#F5F5F7] whitespace-nowrap shadow"
                />

                {/* Left & Right Width Edge Handles for Text Clips (expanded touch hit area) */}
                {selectedDomBox.kind === 'text' && (
                  <>
                    <div
                      onPointerDown={(e) => startHandleDrag(selectedDomBox, 'resize_w', e)}
                      title="Kéo để chỉnh chiều rộng khung chữ"
                      className="pointer-events-auto absolute top-1/2 -left-4 -translate-y-1/2 w-7 h-9 flex items-center justify-center cursor-ew-resize"
                    >
                      <span className="w-2.5 h-5 rounded-sm bg-[#F5F5F7] border border-[#D4A359] shadow" />
                    </div>
                    <div
                      onPointerDown={(e) => startHandleDrag(selectedDomBox, 'resize_e', e)}
                      title="Kéo để chỉnh chiều rộng khung chữ"
                      className="pointer-events-auto absolute top-1/2 -right-4 -translate-y-1/2 w-7 h-9 flex items-center justify-center cursor-ew-resize"
                    >
                      <span className="w-2.5 h-5 rounded-sm bg-[#F5F5F7] border border-[#D4A359] shadow" />
                    </div>
                  </>
                )}

                {/* 4 Corner Uniform Scale Handles (36px touch hit area around 12px gold handle) */}
                {(
                  [
                    { mode: 'resize_nw', pos: '-top-4 -left-4 cursor-nwse-resize' },
                    { mode: 'resize_ne', pos: '-top-4 -right-4 cursor-nesw-resize' },
                    { mode: 'resize_sw', pos: '-bottom-4 -left-4 cursor-nesw-resize' },
                    { mode: 'resize_se', pos: '-bottom-4 -right-4 cursor-nwse-resize' },
                  ] as const
                ).map((h) => (
                  <div
                    key={h.mode}
                    onPointerDown={(e) => startHandleDrag(selectedDomBox, h.mode, e)}
                    title="Kéo góc để phóng to / thu nhỏ cụm"
                    className={`pointer-events-auto absolute w-8 h-8 flex items-center justify-center ${h.pos}`}
                  >
                    <span className="w-3.5 h-3.5 rounded-sm bg-[#D4A359] border border-[#0B0C0E] shadow" />
                  </div>
                ))}
              </div>
            )}

        </div>

        {/* Empty State Overlay */}
        {clips.length === 0 && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center text-center px-3 sm:px-6 pointer-events-none">
            <div className="text-xs sm:text-sm font-display font-bold text-[#F5F5F7]">
              Chưa có nội dung trên khung hình
            </div>
          </div>
        )}

        {/* Inline Double-Click Title Cluster / Text Editor inside stageRef so it never clips on 9:16 or covers active text */}
        {!isPlaying && inlineEditClip && onUpdateClipPatch && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute left-1/2 -translate-x-1/2 z-40 w-[min(360px,calc(100%-20px))] max-h-[calc(100%-16px)] overflow-y-auto select-text cursor-auto rounded-xl bg-[#111317]/95 backdrop-blur-md border border-[#D4A359] shadow-2xl p-2.5 space-y-2 ${
              inlineEditClip.y > 52 ? 'top-2.5' : 'bottom-2.5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="block text-[11px] font-semibold text-[#E8C587] truncate">
                  {inlineEditClip.lowerThird
                    ? `Sửa nội dung Title (${inlineEditClip.lowerThird.lines.length} dòng)`
                    : inlineEditClip.captionData
                    ? 'Sửa nội dung phụ đề'
                    : 'Sửa nội dung chữ'}
                </span>
                <span className="block text-[9.5px] text-[#9CA3AF] truncate">
                  {inlineEditClip.lowerThird
                    ? 'Enter để xong · Font, Size, Stroke chỉnh ở Bảng thuộc tính'
                    : 'Enter: Xong · Shift+Enter: Xuống dòng'}
                </span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {(onOpenTextProperties || onOpenClipEditor) && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = inlineEditClip;
                      setInlineEditClipId(null);
                      (onOpenTextProperties ?? onOpenClipEditor)?.(target);
                    }}
                    className="px-2 py-0.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[10px] font-bold text-[#0B0C0E] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Sliders className="w-2.5 h-2.5" />
                    <span>Font · Size · Stroke</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInlineEditClipId(null)}
                  className="w-5 h-5 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>

            {inlineEditClip.lowerThird ? (
              <div className="space-y-1.5 max-h-[140px] overflow-y-auto pr-0.5">
                {inlineEditClip.lowerThird.lines.map((line, idx) => (
                  <input
                    key={line.id}
                    ref={
                      idx === 0
                        ? (el) => {
                            inlineInputRef.current = el;
                          }
                        : undefined
                    }
                    type="text"
                    value={line.text}
                    placeholder={`Dòng ${idx + 1}...`}
                    onChange={(e) => updateInlineLowerThirdLine(line.id, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === 'Escape') {
                        e.preventDefault();
                        setInlineEditClipId(null);
                      }
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/12 focus:border-[#D4A359] text-xs text-[#F5F5F7] select-text focus:outline-none"
                  />
                ))}
              </div>
            ) : (
              <textarea
                ref={(el) => {
                  inlineInputRef.current = el;
                }}
                rows={2}
                value={inlineEditClip.text}
                onChange={(e) => updateInlinePlainText(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Escape') {
                    e.preventDefault();
                    setInlineEditClipId(null);
                  }
                }}
                className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/12 focus:border-[#D4A359] text-xs text-[#F5F5F7] select-text focus:outline-none resize-none"
              />
            )}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInlineEditClipId(null)}
                className="px-2.5 py-1 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-bold text-[#0B0C0E] flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3 h-3" />
                <span>Xong</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {ultraCompactBar && !isPreviewFull ? (
        <div className="border-t border-white/8 bg-[#111317] px-2.5 py-1.5 shrink-0 flex items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => {
              onSetIsPlaying(false);
              onSetPlayheadTime(0);
            }}
            title="Về đầu (Home)"
            aria-label="Về đầu"
            className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <SkipBack className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleTogglePlay}
            disabled={totalDuration <= 0}
            title={isPlaying ? 'Tạm dừng (Space)' : 'Phát (Space)'}
            aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
            className="min-w-[34px] min-h-[34px] rounded-full bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0C0E] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            {isPlaying ? (
              <Pause className="w-4 h-4 fill-current" />
            ) : (
              <Play className="w-4 h-4 fill-current ml-0.5" />
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              onSetIsPlaying(false);
              onSetPlayheadTime(totalDuration);
            }}
            title="Đến cuối"
            aria-label="Đến cuối"
            className="hidden sm:flex min-w-[32px] min-h-[32px] rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <SkipForward className="w-3.5 h-3.5" />
          </button>

          <span className="text-[11px] font-mono-tabular text-[#D4A359] shrink-0">
            {formatTimecode(playheadTime)}
          </span>

          <input
            type="range"
            min={0}
            max={Math.max(0.1, totalDuration)}
            step={0.02}
            value={Math.min(playheadTime, Math.max(0.1, totalDuration))}
            onChange={(e) => {
              if (isPlaying) onSetIsPlaying(false);
              onSetPlayheadTime(parseFloat(e.target.value));
            }}
            aria-label="Thanh thời gian xem trước"
            className="studio-slider flex-1 min-w-0 cursor-pointer"
          />

          <span className="text-[11px] font-mono-tabular text-[#9CA3AF] shrink-0">
            {formatTimecode(totalDuration)}
          </span>

          {hideHeader && (
            <button
              type="button"
              onClick={() => setPreviewFull(true)}
              title="Mở Preview Full để xem video kích thước lớn"
              aria-label="Preview Full"
              className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <Maximize2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Preview Full</span>
            </button>
          )}
        </div>
      ) : (
        <div
          className={`border-t border-white/8 bg-[#111317] ${
            isPreviewFull
              ? 'px-3 sm:px-5 py-2.5 pb-safe space-y-1.5'
              : compactMobile
              ? 'px-2 py-1 space-y-1'
              : 'px-3 sm:px-5 py-2 space-y-1.5'
          } shrink-0`}
        >
          {/* Scrubber & Tabular Timecode */}
          <div className="flex items-center gap-2">
            <span className="text-[11px] sm:text-xs font-mono-tabular text-[#D4A359] w-12 sm:w-14 shrink-0">
              {formatTimecode(playheadTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(0.1, totalDuration)}
              step={0.02}
              value={Math.min(playheadTime, Math.max(0.1, totalDuration))}
              onChange={(e) => {
                if (isPlaying) onSetIsPlaying(false);
                onSetPlayheadTime(parseFloat(e.target.value));
              }}
              aria-label="Thanh thời gian xem trước"
              className="studio-slider flex-1 cursor-pointer"
            />
            <span className="text-[11px] sm:text-xs font-mono-tabular text-[#9CA3AF] w-12 sm:w-14 text-right shrink-0">
              {formatTimecode(totalDuration)}
            </span>
          </div>

          {/* Ergonomic Playback Controls */}
          {mobileEditorControls && !isPreviewFull ? (
            <div className="flex items-center justify-between gap-1">
              {/* Left Group: Compact Prev Clip · Play/Pause · Next Clip */}
              <div className="flex items-center gap-0.5 shrink-0">
                <button
                  type="button"
                  disabled={totalDuration <= 0}
                  onClick={handlePrevClip}
                  title="Clip trước"
                  aria-label="Clip trước"
                  className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-white/10 disabled:opacity-30 text-[#E5E7EB] hover:text-[#F5F5F7] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <SkipBack className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={totalDuration <= 0}
                  title={isPlaying ? 'Tạm dừng' : 'Phát'}
                  aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                  className="min-w-[34px] min-h-[30px] px-2.5 rounded-full bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0C0E] flex items-center justify-center transition-colors cursor-pointer shadow-md"
                >
                  {isPlaying ? (
                    <Pause className="w-3.5 h-3.5 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 fill-current ml-[1px]" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={totalDuration <= 0}
                  onClick={handleNextClip}
                  title="Clip tiếp theo"
                  aria-label="Clip tiếp theo"
                  className="min-w-[34px] min-h-[34px] rounded-lg hover:bg-white/10 disabled:opacity-30 text-[#E5E7EB] hover:text-[#F5F5F7] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {/* Right Group: Icon-only Clip Effect & Layer Space Controls */}
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={!mobileEditorControls.canSlowMo}
                  onClick={mobileEditorControls.onToggleSlowMo}
                  title={mobileEditorControls.slowMoTitle}
                  aria-label="Slow Motion 50%"
                  aria-pressed={mobileEditorControls.isSlowMoActive}
                  className={`min-w-[34px] min-h-[34px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                    mobileEditorControls.isSlowMoActive
                      ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#E8C587]'
                      : 'bg-[#1A1D24] hover:bg-[#232732] border-white/10 text-[#E5E7EB]'
                  }`}
                >
                  <Gauge className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  disabled={!mobileEditorControls.canFade}
                  onClick={mobileEditorControls.onCycleFadeIn}
                  title={mobileEditorControls.fadeInTitle}
                  aria-label="Fade In"
                  aria-pressed={mobileEditorControls.fadeInActive}
                  className={`min-w-[34px] min-h-[34px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                    mobileEditorControls.fadeInActive
                      ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#E8C587]'
                      : 'bg-[#1A1D24] hover:bg-[#232732] border-white/10 text-[#E5E7EB]'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-4 h-4"
                    aria-hidden="true"
                  >
                    <path d="M3 19h18" />
                    <path
                      d="M3 19C9 19 14 11 21 5v14H3Z"
                      fill="currentColor"
                      fillOpacity={0.22}
                      stroke="none"
                    />
                    <path d="M3 19C9 19 14 11 21 5" />
                    <path d="M21 5v14" />
                  </svg>
                </button>

                <button
                  type="button"
                  disabled={!mobileEditorControls.canFade}
                  onClick={mobileEditorControls.onCycleFadeOut}
                  title={mobileEditorControls.fadeOutTitle}
                  aria-label="Fade Out"
                  aria-pressed={mobileEditorControls.fadeOutActive}
                  className={`min-w-[34px] min-h-[34px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed ${
                    mobileEditorControls.fadeOutActive
                      ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#E8C587]'
                      : 'bg-[#1A1D24] hover:bg-[#232732] border-white/10 text-[#E5E7EB]'
                  }`}
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="w-4 h-4"
                    aria-hidden="true"
                  >
                    <path d="M3 19h18" />
                    <path
                      d="M3 5c7 6 12 14 18 14H3V5Z"
                      fill="currentColor"
                      fillOpacity={0.22}
                      stroke="none"
                    />
                    <path d="M3 5c7 6 12 14 18 14" />
                    <path d="M3 5v14" />
                  </svg>
                </button>

                <button
                  type="button"
                  onClick={mobileEditorControls.onTogglePreviewCompact}
                  title={
                    mobileEditorControls.isPreviewCompact
                      ? 'Mở rộng khung xem trước'
                      : 'Thu gọn khung xem trước để mở rộng Layer'
                  }
                  aria-label={
                    mobileEditorControls.isPreviewCompact
                      ? 'Mở rộng khung xem trước'
                      : 'Thu gọn khung xem trước'
                  }
                  aria-pressed={mobileEditorControls.isPreviewCompact}
                  className={`min-w-[34px] min-h-[34px] rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                    mobileEditorControls.isPreviewCompact
                      ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#E8C587]'
                      : 'bg-[#1A1D24] hover:bg-[#232732] border-white/10 text-[#D4A359]'
                  }`}
                >
                  {mobileEditorControls.isPreviewCompact ? (
                    <ChevronDown className="w-4 h-4" />
                  ) : (
                    <ChevronUp className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-1 sm:gap-2">
              {/* Left Group: Undo (Mobile & Full Preview) */}
              <div className="flex items-center gap-1 shrink-0 min-w-[36px]">
                {onUndo && (
                  <button
                    type="button"
                    disabled={!canUndo}
                    onClick={onUndo}
                    title="Hoàn tác (Undo)"
                    aria-label="Hoàn tác"
                    className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 disabled:opacity-30 text-[#E5E7EB] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <Undo2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Center Group: Previous Clip · Play/Pause · Next Clip */}
              <div className="flex items-center justify-center gap-1 sm:gap-2">
                <button
                  type="button"
                  disabled={totalDuration <= 0}
                  onClick={handlePrevClip}
                  title="Clip trước (Previous Clip)"
                  aria-label="Clip trước"
                  className="min-w-[44px] min-h-[40px] px-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30 text-[#E5E7EB] hover:text-[#F5F5F7] flex items-center justify-center gap-0.5 transition-colors cursor-pointer"
                >
                  <SkipBack className="w-4 h-4" />
                  <span className="hidden sm:inline text-[10px] font-medium">Clip</span>
                </button>

                <button
                  type="button"
                  onClick={handleTogglePlay}
                  disabled={totalDuration <= 0}
                  title={isPlaying ? 'Tạm dừng (Space)' : 'Phát (Space)'}
                  aria-label={isPlaying ? 'Tạm dừng' : 'Phát'}
                  className="min-w-[28px] min-h-[26px] px-2.5 rounded-full bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-[#0B0C0E] flex items-center justify-center transition-colors cursor-pointer shadow-md"
                >
                  {isPlaying ? (
                    <Pause className="w-3 h-3 fill-current" />
                  ) : (
                    <Play className="w-3 h-3 fill-current ml-[1px]" />
                  )}
                </button>

                <button
                  type="button"
                  disabled={totalDuration <= 0}
                  onClick={handleNextClip}
                  title="Clip tiếp theo (Next Clip)"
                  aria-label="Clip tiếp theo"
                  className="min-w-[44px] min-h-[40px] px-1.5 rounded-lg hover:bg-white/10 disabled:opacity-30 text-[#E5E7EB] hover:text-[#F5F5F7] flex items-center justify-center gap-0.5 transition-colors cursor-pointer"
                >
                  <span className="hidden sm:inline text-[10px] font-medium">Clip</span>
                  <SkipForward className="w-4 h-4" />
                </button>
              </div>

              {/* Right Group: Symmetrical Spacer */}
              <div className="flex items-center justify-end shrink-0 min-w-[36px]">
                {!isPreviewFull && !hideHeader && !compactMobile && (
                  <span className="text-[10px] font-mono-tabular text-[#6B7280] hidden md:inline">
                    Clip
                  </span>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
