import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignHorizontalDistributeCenter,
  AlignLeft,
  AlignRight,
  AlignVerticalDistributeCenter,
  Crosshair,
  Grid,
  Hand,
  ImagePlus,
  Lock,
  Magnet,
  Maximize2,
  Minimize2,
  MousePointer,
  Palette,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MotionCompositionRenderer } from '../../motion-studio/engine/motionCompositionRenderer';
import {
  LoadedMotionAssets,
  loadMotionAssetsForRender,
} from '../../motion-studio/motionAssetAdapter';
import { MotionUserInputs } from '../../motion-studio/types';
import { resolveTargetCanvasDimensions } from '../../motion-title-studio/engine/responsiveLayoutEngine';
import { renderMotionTitleAtTime } from '../../motion-title-studio/engine/motionTitleRenderer';
import {
  MotionTitleAspectRatio,
  MotionTitleClipPayload,
  MotionTitlePresetAspectRatio,
} from '../../motion-title-studio/types';
import { universalToMotionGraphic, universalToMotionTitle } from '../universalAdapter';
import { UniversalLayerRecord, UniversalMotionTemplate } from '../universalTypes';
import { subscribeBrandFonts } from '../../utils/brandFontRegistry';
import {
  alignSelectedLayers,
  distributeSelectedLayers,
  getLayerCenterAndSize,
  LayerAlignmentKind,
  patchLayerTransformForAspect,
} from './layerOperations';
import {
  BACKDROP_COLOR_SWATCHES,
  BACKDROP_QUICK_PRESETS,
  CanvasBackdropPreset,
  CanvasPreviewBackdropState,
  getBackdropLayerStyle,
  getEffectiveBackdropPreset,
  loadSavedPreviewBackdrop,
  savePreviewBackdrop,
} from './canvasPreviewBackdrop';

interface InteractiveMotionCanvasProps {
  template: UniversalMotionTemplate;
  aspectRatio: MotionTitleAspectRatio;
  customDimensions?: { width: number; height: number };
  currentTimeSec: number;
  isPlaying: boolean;
  onTogglePlay?: () => void;
  onChangeTime?: (t: number) => void;
  selectedLayerIds: string[];
  onSelectLayers: (ids: string[]) => void;
  userValues: Record<string, string>;
  userColors: Record<string, string>;
  userLogos: Record<string, string>;
  selectedVariantId?: string;
  motionGraphicInputs?: MotionUserInputs;
  isAdmin: boolean;
  showSafeArea: boolean;
  onToggleSafeArea: () => void;
  showCenterGuides?: boolean;
  onToggleCenterGuides?: () => void;
  canvasZoom?: 'fit' | number;
  onChangeCanvasZoom?: (z: 'fit' | number) => void;
  isPreviewFull?: boolean;
  onTogglePreviewFull?: () => void;
  compactMobile?: boolean;
  onTransientUpdateLayers: (
    updater: (layers: UniversalLayerRecord[]) => UniversalLayerRecord[]
  ) => void;
  onCommitLayers: (
    updater: (layers: UniversalLayerRecord[]) => UniversalLayerRecord[]
  ) => void;
  onFinalizeTransform: () => void;
  onNotify?: (msg: string) => void;
  previewBackdrop?: CanvasPreviewBackdropState;
  onChangePreviewBackdrop?: (next: CanvasPreviewBackdropState) => void;
}

type InteractionMode =
  | { kind: 'idle' }
  | {
      kind: 'drag';
      startX: number;
      startY: number;
      initialBoxes: Record<string, { x: number; y: number }>;
    }
  | {
      kind: 'resize';
      handle: string;
      layerId: string;
      startX: number;
      startY: number;
      initBox: { x: number; y: number; width: number; height: number };
    }
  | {
      kind: 'rotate';
      layerId: string;
      centerX: number;
      centerY: number;
      startAngleRad: number;
      initRotation: number;
    }
  | {
      kind: 'marquee';
      startX: number;
      startY: number;
      curX: number;
      curY: number;
    }
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      initPanX: number;
      initPanY: number;
    };

interface SmartGuideLine {
  axis: 'x' | 'y';
  posPct: number;
}

const PRESET_ASPECT_DIMENSIONS: Record<MotionTitlePresetAspectRatio, { w: number; h: number }> = {
  '16:9': { w: 1280, h: 720 },
  '9:16': { w: 720, h: 1280 },
  '1:1': { w: 1080, h: 1080 },
};

const RESIZE_HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

export const InteractiveMotionCanvas: React.FC<InteractiveMotionCanvasProps> = ({
  template,
  aspectRatio,
  customDimensions,
  currentTimeSec,
  isPlaying,
  onTogglePlay,
  onChangeTime,
  selectedLayerIds,
  onSelectLayers,
  userValues,
  userColors,
  userLogos,
  selectedVariantId,
  motionGraphicInputs,
  isAdmin,
  showSafeArea,
  onToggleSafeArea,
  showCenterGuides = false,
  onToggleCenterGuides,
  canvasZoom: controlledZoom,
  onChangeCanvasZoom,
  isPreviewFull = false,
  onTogglePreviewFull,
  compactMobile = false,
  onTransientUpdateLayers,
  onCommitLayers,
  onFinalizeTransform,
  onNotify,
  previewBackdrop: controlledBackdrop,
  onChangePreviewBackdrop,
}) => {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fullCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const mgRendererRef = useRef<MotionCompositionRenderer | null>(null);
  const mgAssetsRef = useRef<LoadedMotionAssets | null>(null);
  const [mgReadyKey, setMgReadyKey] = useState('');

  const [tool, setTool] = useState<'select' | 'pan'>('select');
  const [internalZoom, setInternalZoom] = useState<'fit' | number>('fit');
  const activeZoomSetting = controlledZoom ?? internalZoom;
  const setZoomSetting = useCallback(
    (next: 'fit' | number) => {
      if (onChangeCanvasZoom) onChangeCanvasZoom(next);
      else setInternalZoom(next);
    },
    [onChangeCanvasZoom]
  );
  const zoom = activeZoomSetting === 'fit' ? 1 : activeZoomSetting;

  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [internalBackdrop, setInternalBackdrop] = useState<CanvasPreviewBackdropState>(() => {
    const saved = loadSavedPreviewBackdrop();
    if (template.composition.background.mode !== 'transparent') {
      return { ...saved, preset: 'template' };
    }
    return saved.preset === 'template' ? { ...saved, preset: 'dark' } : saved;
  });
  const activeBackdrop = controlledBackdrop ?? internalBackdrop;
  const updatePreviewBackdrop = useCallback(
    (next: CanvasPreviewBackdropState, persistPreference = true) => {
      if (persistPreference && next.preset !== 'template') {
        savePreviewBackdrop(next);
      }
      if (onChangePreviewBackdrop) {
        onChangePreviewBackdrop(next);
      } else {
        setInternalBackdrop(next);
      }
    },
    [onChangePreviewBackdrop]
  );

  const [isBackdropMenuOpen, setIsBackdropMenuOpen] = useState(false);
  const [backdropPopoverPos, setBackdropPopoverPos] = useState<{ top: number; left: number }>({
    top: 44,
    left: 16,
  });
  const backdropBtnRef = useRef<HTMLButtonElement | null>(null);
  const backdropPopoverRef = useRef<HTMLDivElement | null>(null);
  const backdropImgInputRef = useRef<HTMLInputElement | null>(null);

  const [guides, setGuides] = useState<SmartGuideLine[]>([]);
  const [spacePressed, setSpacePressed] = useState(false);

  // Direct inline text editor
  const [editingTextLayerId, setEditingTextLayerId] = useState<string | null>(null);
  const [editingTextDraft, setEditingTextDraft] = useState('');

  const [stageDims, setStageDims] = useState<{ w: number; h: number }>({ w: 640, h: 360 });
  const interactionRef = useRef<InteractionMode>({ kind: 'idle' });
  const [marqueeRect, setMarqueeRect] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  const [fontTick, setFontTick] = useState(0);
  useEffect(() => {
    const unsub = subscribeBrandFonts(() => setFontTick((t) => t + 1));
    let active = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (active) setFontTick((t) => t + 1);
      });
    }
    return () => {
      active = false;
      unsub();
    };
  }, []);

  const renderDims = useMemo(() => {
    if (aspectRatio !== 'custom') {
      return PRESET_ASPECT_DIMENSIONS[aspectRatio] ?? PRESET_ASPECT_DIMENSIONS['16:9'];
    }
    const resolved = resolveTargetCanvasDimensions(
      'custom',
      customDimensions,
      template.canvas.dimensions
    );
    const maxSide = Math.max(resolved.width, resolved.height);
    if (maxSide > 1440) {
      const s = 1440 / maxSide;
      return { w: Math.round(resolved.width * s), h: Math.round(resolved.height * s) };
    }
    return { w: resolved.width, h: resolved.height };
  }, [aspectRatio, customDimensions, template.canvas.dimensions]);
  const canvasDpr = useMemo(
    () =>
      Math.min(
        2,
        Math.max(1.5, typeof window !== 'undefined' ? window.devicePixelRatio || 1.5 : 1.5)
      ),
    []
  );
  const totalDuration = Math.max(0.5, template.composition.durationSec || 4);

  // Compute responsive Fit-to-viewport stage size
  const computeFitStage = useCallback(() => {
    const vp = viewportRef.current;
    if (!vp) return;
    const padX = compactMobile ? 16 : 40;
    const padY = compactMobile ? 16 : 40;
    const availW = Math.max(160, vp.clientWidth - padX);
    const availH = Math.max(120, vp.clientHeight - padY);
    const targetRatio = renderDims.w / renderDims.h;

    let w = availW;
    let h = w / targetRatio;
    if (h > availH) {
      h = availH;
      w = h * targetRatio;
    }
    setStageDims({ w: Math.round(w), h: Math.round(h) });
  }, [renderDims.w, renderDims.h, compactMobile]);

  useEffect(() => {
    computeFitStage();
    const vp = viewportRef.current;
    if (!vp || typeof ResizeObserver === 'undefined') return;
    const obs = new ResizeObserver(() => computeFitStage());
    obs.observe(vp);
    return () => obs.disconnect();
  }, [computeFitStage]);

  const templateBgMode = template.composition.background.mode;
  const hasTemplateOwnBg = templateBgMode !== 'transparent';
  const effectiveBackdropPreset = getEffectiveBackdropPreset(activeBackdrop, templateBgMode);
  const backdropLayerStyle = useMemo(
    () => getBackdropLayerStyle(activeBackdrop, templateBgMode),
    [activeBackdrop, templateBgMode]
  );

  // Sync default preview backdrop when switching between transparent and solid/gradient templates
  const lastTemplateIdRef = useRef<string>(template.metadata.id);
  const lastTemplateBgModeRef = useRef<string>(templateBgMode);
  useEffect(() => {
    const idChanged = lastTemplateIdRef.current !== template.metadata.id;
    const modeChanged = lastTemplateBgModeRef.current !== templateBgMode;
    lastTemplateIdRef.current = template.metadata.id;
    lastTemplateBgModeRef.current = templateBgMode;

    if (!idChanged && !modeChanged) return;

    if (templateBgMode !== 'transparent') {
      updatePreviewBackdrop({ ...activeBackdrop, preset: 'template' }, false);
    } else if (activeBackdrop.preset === 'template') {
      const saved = loadSavedPreviewBackdrop();
      updatePreviewBackdrop(
        {
          ...activeBackdrop,
          preset: saved.preset === 'template' ? 'dark' : saved.preset,
        },
        false
      );
    }
  }, [template.metadata.id, templateBgMode, activeBackdrop, updatePreviewBackdrop]);

  // Close backdrop popover on outside pointerdown or ESC
  useEffect(() => {
    if (!isBackdropMenuOpen) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        backdropPopoverRef.current?.contains(target) ||
        backdropBtnRef.current?.contains(target)
      ) {
        return;
      }
      setIsBackdropMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsBackdropMenuOpen(false);
    };
    window.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [isBackdropMenuOpen]);

  // Spacebar temporary Pan tool
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT')) {
        return;
      }
      if (e.code === 'Space' && !e.repeat) {
        setSpacePressed(true);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') setSpacePressed(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  // Prepare Motion Graphic 2D/3D stage renderer if user uploaded photos
  const hasPhotoStage =
    template.kind === 'motion_graphic' &&
    Boolean(motionGraphicInputs && motionGraphicInputs.photos.length > 0);

  useEffect(() => {
    if (!hasPhotoStage || !motionGraphicInputs) {
      mgRendererRef.current?.dispose();
      mgRendererRef.current = null;
      mgAssetsRef.current?.dispose();
      mgAssetsRef.current = null;
      setMgReadyKey('');
      return;
    }

    let cancelled = false;
    const mgTpl = universalToMotionGraphic(template);
    const renderer = new MotionCompositionRenderer();
    const mgAspectRatio =
      aspectRatio === '9:16' || aspectRatio === '1:1' ? aspectRatio : '16:9';

    void (async () => {
      const assets = await loadMotionAssetsForRender(
        { ...motionGraphicInputs, aspectRatio: mgAspectRatio },
        {
          maxPhotoSidePx: 960,
          fallbackPhotoCount: template.composition.photoSlots?.recommendedCount ?? 5,
          accentColor:
            template.composition.sceneConfig?.background.accentColor ?? '#D4A359',
        }
      );
      if (cancelled) {
        assets.dispose();
        return;
      }
      await renderer.prepare(
        mgTpl,
        { ...motionGraphicInputs, aspectRatio: mgAspectRatio },
        assets,
        Math.round(renderDims.w * canvasDpr),
        Math.round(renderDims.h * canvasDpr)
      );
      if (cancelled) {
        renderer.dispose();
        assets.dispose();
        return;
      }
      mgRendererRef.current?.dispose();
      mgAssetsRef.current?.dispose();
      mgRendererRef.current = renderer;
      mgAssetsRef.current = assets;
      setMgReadyKey(`${template.metadata.id}:${aspectRatio}:${motionGraphicInputs.photos.length}:${Date.now()}`);
    })();

    return () => {
      cancelled = true;
    };
  }, [
    hasPhotoStage,
    template.metadata.id,
    template.composition.sceneConfig,
    aspectRatio,
    motionGraphicInputs?.photos.length,
    renderDims.w,
    renderDims.h,
    canvasDpr,
  ]);

  const mtPayload: MotionTitleClipPayload = useMemo(() => {
    const mt = universalToMotionTitle(template);
    return {
      templateId: mt.id,
      templateSnapshot: mt,
      aspectRatio,
      customDimensions: aspectRatio === 'custom' ? customDimensions : undefined,
      userValues,
      userColors,
      userLogos,
      selectedVariantId,
    };
  }, [template, aspectRatio, customDimensions, userValues, userColors, userLogos, selectedVariantId]);

  // Deterministic frame rendering (main stage + optional fullscreen preview)
  useEffect(() => {
    const targets = [canvasRef.current, isPreviewFull ? fullCanvasRef.current : null].filter(
      Boolean
    ) as HTMLCanvasElement[];
    const backingW = Math.round(renderDims.w * canvasDpr);
    const backingH = Math.round(renderDims.h * canvasDpr);

    for (const canvas of targets) {
      if (canvas.width !== backingW || canvas.height !== backingH) {
        canvas.width = backingW;
        canvas.height = backingH;
      }
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, backingW, backingH);

      if (hasPhotoStage && mgRendererRef.current) {
        mgRendererRef.current.renderFrame(canvas, currentTimeSec);
        ctx.save();
        ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        renderMotionTitleAtTime(ctx, mtPayload, renderDims.w, renderDims.h, currentTimeSec, {
          forceTransparentBg: true,
          showSafeArea: canvas === canvasRef.current ? showSafeArea : false,
          selectedLayerId: null,
        });
        ctx.restore();
        continue;
      }

      ctx.save();
      ctx.setTransform(canvasDpr, 0, 0, canvasDpr, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      renderMotionTitleAtTime(ctx, mtPayload, renderDims.w, renderDims.h, currentTimeSec, {
        forceTransparentBg: effectiveBackdropPreset !== 'template',
        showSafeArea: canvas === canvasRef.current ? showSafeArea : false,
        selectedLayerId: null,
      });
      ctx.restore();
    }
  }, [
    mtPayload,
    currentTimeSec,
    renderDims.w,
    renderDims.h,
    canvasDpr,
    fontTick,
    showSafeArea,
    effectiveBackdropPreset,
    hasPhotoStage,
    mgReadyKey,
    isPreviewFull,
  ]);

  // ESC closes fullscreen preview
  useEffect(() => {
    if (!isPreviewFull || !onTogglePreviewFull) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onTogglePreviewFull();
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isPreviewFull, onTogglePreviewFull]);

  const canModifyPosition = isAdmin || !template.lockedProperties?.position;
  const canModifySize = isAdmin || !template.lockedProperties?.size;

  const isLayerUserLocked = useCallback(
    (layer: UniversalLayerRecord) => {
      if (isAdmin) return false;
      const rule = layer.customizationRule;
      return Boolean(layer.locked || rule?.locked || rule?.editable === false);
    },
    [isAdmin]
  );

  const canRepositionLayer = useCallback(
    (layer: UniversalLayerRecord) => {
      if (isAdmin) return !layer.locked;
      if (isLayerUserLocked(layer) || !canModifyPosition) return false;
      return layer.customizationRule?.allowReposition !== false;
    },
    [isAdmin, isLayerUserLocked, canModifyPosition]
  );

  const canResizeLayer = useCallback(
    (layer: UniversalLayerRecord) => {
      if (isAdmin) return !layer.locked;
      if (isLayerUserLocked(layer) || !canModifySize) return false;
      return layer.customizationRule?.allowResize !== false;
    },
    [isAdmin, isLayerUserLocked, canModifySize]
  );

  const selectedSet = useMemo(() => new Set(selectedLayerIds), [selectedLayerIds]);
  const primarySelectedLayer = useMemo(
    () =>
      selectedLayerIds.length === 1
        ? template.layers.find((l) => l.id === selectedLayerIds[0]) ?? null
        : null,
    [template.layers, selectedLayerIds]
  );

  // Snap coordinate helper against canvas center + safe margins + sibling layers
  const computeSnap = useCallback(
    (
      rawX: number,
      rawY: number,
      movingIds: Set<string>
    ): { x: number; y: number; lines: SmartGuideLine[] } => {
      if (!snapEnabled) return { x: rawX, y: rawY, lines: [] };
      const threshold = 1.25;
      const lines: SmartGuideLine[] = [];

      const candidatesX = [50, 5, 95];
      const candidatesY = [50, 5, 95];
      for (const l of template.layers) {
        if (movingIds.has(l.id) || !l.visible) continue;
        const b = getLayerCenterAndSize(l, aspectRatio);
        candidatesX.push(b.x);
        candidatesY.push(b.y);
      }

      let bestX = rawX;
      let bestDistX = threshold;
      let snappedXPos: number | null = null;
      for (const cx of candidatesX) {
        const d = Math.abs(rawX - cx);
        if (d < bestDistX) {
          bestDistX = d;
          bestX = cx;
          snappedXPos = cx;
        }
      }
      if (snappedXPos !== null) lines.push({ axis: 'x', posPct: snappedXPos });

      let bestY = rawY;
      let bestDistY = threshold;
      let snappedYPos: number | null = null;
      for (const cy of candidatesY) {
        const d = Math.abs(rawY - cy);
        if (d < bestDistY) {
          bestDistY = d;
          bestY = cy;
          snappedYPos = cy;
        }
      }
      if (snappedYPos !== null) lines.push({ axis: 'y', posPct: snappedYPos });

      return { x: bestX, y: bestY, lines };
    },
    [snapEnabled, template.layers, aspectRatio]
  );

  const clientToStagePct = useCallback(
    (clientX: number, clientY: number) => {
      const stage = canvasRef.current;
      if (!stage) return { xPct: 50, yPct: 50 };
      const rect = stage.getBoundingClientRect();
      const xPct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
      const yPct = ((clientY - rect.top) / Math.max(1, rect.height)) * 100;
      return { xPct, yPct };
    },
    []
  );

  const handleViewportPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editingTextLayerId) return;
    if (tool === 'pan' || spacePressed || e.button === 1) {
      interactionRef.current = {
        kind: 'pan',
        startClientX: e.clientX,
        startClientY: e.clientY,
        initPanX: pan.x,
        initPanY: pan.y,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    // Marquee selection when clicking empty backdrop
    const { xPct, yPct } = clientToStagePct(e.clientX, e.clientY);
    onSelectLayers([]);
    interactionRef.current = {
      kind: 'marquee',
      startX: xPct,
      startY: yPct,
      curX: xPct,
      curY: yPct,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleLayerPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: UniversalLayerRecord
  ) => {
    e.stopPropagation();
    if (tool === 'pan' || spacePressed || e.button === 1) {
      handleViewportPointerDown(e);
      return;
    }
    if (editingTextLayerId === layer.id) return;

    let nextSelected: string[];
    if (e.shiftKey) {
      nextSelected = selectedSet.has(layer.id)
        ? selectedLayerIds.filter((id) => id !== layer.id)
        : [...selectedLayerIds, layer.id];
    } else if (!selectedSet.has(layer.id)) {
      nextSelected = [layer.id];
    } else {
      nextSelected = selectedLayerIds;
    }
    onSelectLayers(nextSelected);

    if (!canRepositionLayer(layer)) {
      onNotify?.('Layer hoặc vị trí đang được Admin khóa — không thể kéo.');
      return;
    }

    const initialBoxes: Record<string, { x: number; y: number }> = {};
    for (const id of nextSelected) {
      const target = template.layers.find((l) => l.id === id);
      if (target && canRepositionLayer(target)) {
        const b = getLayerCenterAndSize(target, aspectRatio);
        initialBoxes[id] = { x: b.x, y: b.y };
        // Also include group children if a group is dragged
        if (target.type === 'group') {
          for (const child of template.layers) {
            if (child.groupId === target.id && canRepositionLayer(child)) {
              const cb = getLayerCenterAndSize(child, aspectRatio);
              initialBoxes[child.id] = { x: cb.x, y: cb.y };
            }
          }
        }
      }
    }

    const { xPct, yPct } = clientToStagePct(e.clientX, e.clientY);
    interactionRef.current = {
      kind: 'drag',
      startX: xPct,
      startY: yPct,
      initialBoxes,
    };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const handleResizePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: UniversalLayerRecord,
    handle: string
  ) => {
    e.stopPropagation();
    if (!canResizeLayer(layer)) {
      onNotify?.('Kích thước layer đang được khóa.');
      return;
    }
    const { xPct, yPct } = clientToStagePct(e.clientX, e.clientY);
    const box = getLayerCenterAndSize(layer, aspectRatio);
    interactionRef.current = {
      kind: 'resize',
      handle,
      layerId: layer.id,
      startX: xPct,
      startY: yPct,
      initBox: { ...box },
    };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const handleRotatePointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    layer: UniversalLayerRecord
  ) => {
    e.stopPropagation();
    if (!canRepositionLayer(layer)) return;
    const stage = canvasRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const box = getLayerCenterAndSize(layer, aspectRatio);
    const cx = rect.left + (box.x / 100) * rect.width;
    const cy = rect.top + (box.y / 100) * rect.height;
    interactionRef.current = {
      kind: 'rotate',
      layerId: layer.id,
      centerX: cx,
      centerY: cy,
      startAngleRad: Math.atan2(e.clientY - cy, e.clientX - cx),
      initRotation: layer.properties.rotation || 0,
    };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const handleViewportPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode = interactionRef.current;
    if (mode.kind === 'idle') return;

    if (mode.kind === 'pan') {
      setPan({
        x: mode.initPanX + (e.clientX - mode.startClientX),
        y: mode.initPanY + (e.clientY - mode.startClientY),
      });
      return;
    }

    const { xPct, yPct } = clientToStagePct(e.clientX, e.clientY);

    if (mode.kind === 'marquee') {
      mode.curX = xPct;
      mode.curY = yPct;
      const x = Math.min(mode.startX, xPct);
      const y = Math.min(mode.startY, yPct);
      const w = Math.abs(xPct - mode.startX);
      const h = Math.abs(yPct - mode.startY);
      setMarqueeRect({ x, y, w, h });
      return;
    }

    if (mode.kind === 'drag') {
      const dx = xPct - mode.startX;
      const dy = yPct - mode.startY;
      const ids = Object.keys(mode.initialBoxes);
      if (ids.length === 0) return;

      const leadId = ids[0];
      const leadInit = mode.initialBoxes[leadId];
      const snapRes = computeSnap(leadInit.x + dx, leadInit.y + dy, new Set(ids));
      const snappedDx = snapRes.x - leadInit.x;
      const snappedDy = snapRes.y - leadInit.y;
      setGuides(snapRes.lines);

      onTransientUpdateLayers((layers) =>
        layers.map((l) => {
          const init = mode.initialBoxes[l.id];
          if (!init) return l;
          return patchLayerTransformForAspect(l, aspectRatio, {
            x: Number(Math.max(0, Math.min(100, init.x + snappedDx)).toFixed(2)),
            y: Number(Math.max(0, Math.min(100, init.y + snappedDy)).toFixed(2)),
          });
        })
      );
      return;
    }

    if (mode.kind === 'resize') {
      const dx = xPct - mode.startX;
      const dy = yPct - mode.startY;
      const { initBox, handle, layerId } = mode;
      let left = initBox.x - initBox.width * 0.5;
      let right = initBox.x + initBox.width * 0.5;
      let top = initBox.y - initBox.height * 0.5;
      let bottom = initBox.y + initBox.height * 0.5;

      if (handle.includes('w')) left = Math.min(right - 1.5, left + dx);
      if (handle.includes('e')) right = Math.max(left + 1.5, right + dx);
      if (handle.includes('n')) top = Math.min(bottom - 1, top + dy);
      if (handle.includes('s')) bottom = Math.max(top + 1, bottom + dy);

      const nw = Number(Math.max(1.5, Math.min(100, right - left)).toFixed(2));
      const nh = Number(Math.max(1, Math.min(100, bottom - top)).toFixed(2));
      const nx = Number(((left + right) * 0.5).toFixed(2));
      const ny = Number(((top + bottom) * 0.5).toFixed(2));

      onTransientUpdateLayers((layers) =>
        layers.map((l) =>
          l.id === layerId
            ? patchLayerTransformForAspect(l, aspectRatio, { x: nx, y: ny, width: nw, height: nh })
            : l
        )
      );
      return;
    }

    if (mode.kind === 'rotate') {
      const curAngle = Math.atan2(e.clientY - mode.centerY, e.clientX - mode.centerX);
      let deg = mode.initRotation + ((curAngle - mode.startAngleRad) * 180) / Math.PI;
      if (e.shiftKey) deg = Math.round(deg / 15) * 15;
      deg = Math.round(deg * 10) / 10;
      onTransientUpdateLayers((layers) =>
        layers.map((l) =>
          l.id === mode.layerId ? patchLayerTransformForAspect(l, aspectRatio, { rotation: deg }) : l
        )
      );
    }
  };

  const handleViewportPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const mode = interactionRef.current;
    interactionRef.current = { kind: 'idle' };
    setGuides([]);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (mode.kind === 'marquee') {
      const x1 = Math.min(mode.startX, mode.curX);
      const x2 = Math.max(mode.startX, mode.curX);
      const y1 = Math.min(mode.startY, mode.curY);
      const y2 = Math.max(mode.startY, mode.curY);
      setMarqueeRect(null);
      if (x2 - x1 > 1.2 || y2 - y1 > 1.2) {
        const hitIds = template.layers
          .filter((l) => {
            if (!l.visible || l.type === 'group') return false;
            const b = getLayerCenterAndSize(l, aspectRatio);
            const lx1 = b.x - b.width * 0.5;
            const lx2 = b.x + b.width * 0.5;
            const ly1 = b.y - b.height * 0.5;
            const ly2 = b.y + b.height * 0.5;
            return lx1 <= x2 && lx2 >= x1 && ly1 <= y2 && ly2 >= y1;
          })
          .map((l) => l.id);
        onSelectLayers(hitIds);
      }
      return;
    }

    if (mode.kind === 'drag' || mode.kind === 'resize' || mode.kind === 'rotate') {
      onFinalizeTransform();
    }
  };

  const handleStartDirectTextEdit = (layer: UniversalLayerRecord) => {
    if (layer.type !== 'text') return;
    if (isLayerUserLocked(layer) || (!isAdmin && layer.customizationRule?.allowTextEdit === false)) {
      onNotify?.('Nội dung layer chữ này đang được Admin khóa.');
      return;
    }
    const key = layer.properties.textStyle?.fieldKey;
    const initial = (key ? userValues[key] : undefined) ?? layer.properties.textStyle?.text ?? '';
    setEditingTextLayerId(layer.id);
    setEditingTextDraft(initial);
  };

  const handleCommitDirectTextEdit = () => {
    if (!editingTextLayerId) return;
    const targetId = editingTextLayerId;
    const nextText = editingTextDraft;
    setEditingTextLayerId(null);
    onCommitLayers((layers) =>
      layers.map((l) =>
        l.id === targetId && l.properties.textStyle
          ? {
              ...l,
              properties: {
                ...l.properties,
                textStyle: {
                  ...l.properties.textStyle,
                  text: nextText,
                },
              },
            }
          : l
      )
    );
  };

  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const delta = e.deltaY > 0 ? -0.1 : 0.1;
      const next = Math.max(0.5, Math.min(2, Number((zoom + delta).toFixed(2))));
      setZoomSetting(next);
    }
  };

  const handleAlign = (kind: LayerAlignmentKind) => {
    if (!canModifyPosition || selectedLayerIds.length === 0) return;
    onCommitLayers((layers) => alignSelectedLayers(layers, selectedLayerIds, kind, aspectRatio));
  };

  const handleDistribute = (axis: 'horizontal' | 'vertical') => {
    if (!canModifyPosition || selectedLayerIds.length < 3) return;
    onCommitLayers((layers) => distributeSelectedLayers(layers, selectedLayerIds, axis, aspectRatio));
  };

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col bg-[#101218] relative overflow-hidden select-none">
      {/* Compact Canvas Sub-Bar matching Photoshop Editor PreviewCanvas */}
      <div className="h-9 px-2.5 sm:px-3 border-b border-white/[0.06] bg-[#101217] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          {!compactMobile && (
            <>
              <button
                type="button"
                onClick={() => setTool('select')}
                title="Chọn & Di chuyển (V)"
                className={`h-7 px-2 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  tool === 'select' && !spacePressed
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <MousePointer className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Chọn</span>
              </button>
              <button
                type="button"
                onClick={() => setTool('pan')}
                title="Di chuyển vùng nhìn (Giữ Space)"
                className={`h-7 px-2 rounded-md text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  tool === 'pan' || spacePressed
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.06]'
                }`}
              >
                <Hand className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Pan</span>
              </button>
              <div className="w-px h-4 bg-white/10 mx-0.5" />
            </>
          )}

          {compactMobile && onTogglePlay && (
            <button
              type="button"
              onClick={onTogglePlay}
              className="h-7 px-2.5 rounded-md bg-[#D4A359] text-[#0B0C0E] text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span className="font-mono tabular-nums">{currentTimeSec.toFixed(1)}s</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            title="Bật/Tắt Smart Guides & Snapping"
            className={`h-7 px-2 rounded-md text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              snapEnabled
                ? 'bg-white/[0.1] text-[#E4B872]'
                : 'text-[#64748B] hover:text-white'
            }`}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Snap</span>
          </button>

          <button
            type="button"
            onClick={onToggleSafeArea}
            title="Khung an toàn (Safe Area)"
            className={`h-7 px-2 rounded-md text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              showSafeArea
                ? 'bg-white/[0.1] text-[#E4B872]'
                : 'text-[#64748B] hover:text-white'
            }`}
          >
            <Grid className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Safe Area</span>
          </button>

          {onToggleCenterGuides && (
            <button
              type="button"
              onClick={onToggleCenterGuides}
              title="Đường căn tâm (Center Guides)"
              className={`h-7 px-2 rounded-md text-[11px] flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                showCenterGuides
                  ? 'bg-white/[0.1] text-[#E4B872]'
                  : 'text-[#64748B] hover:text-white'
              }`}
            >
              <Crosshair className="w-3.5 h-3.5" />
              <span className="hidden xl:inline">Tâm</span>
            </button>
          )}

          <div className="w-px h-4 bg-white/10 mx-0.5 shrink-0" />

          {/* Preview Canvas Backdrop Switcher (Preview-only, never affects exports) */}
          <div className="hidden xl:flex items-center gap-0.5 p-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] shrink-0">
            {hasTemplateOwnBg && (
              <button
                type="button"
                onClick={() =>
                  updatePreviewBackdrop({ ...activeBackdrop, preset: 'template' }, false)
                }
                title="Hiển thị nền gốc của Template"
                className={`h-6 px-2 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                  effectiveBackdropPreset === 'template'
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                Theo mẫu
              </button>
            )}
            {BACKDROP_QUICK_PRESETS.map((p) => {
              const active = effectiveBackdropPreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => updatePreviewBackdrop({ ...activeBackdrop, preset: p.id })}
                  title={p.title}
                  className={`h-6 px-2 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap transition-colors ${
                    active
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <button
            ref={backdropBtnRef}
            type="button"
            onClick={() => {
              if (!isBackdropMenuOpen && backdropBtnRef.current) {
                const rect = backdropBtnRef.current.getBoundingClientRect();
                const popW = 264;
                const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.left));
                const top = Math.min(window.innerHeight - 310, rect.bottom + 6);
                setBackdropPopoverPos({ top, left });
              }
              setIsBackdropMenuOpen((v) => !v);
            }}
            title="Tùy chỉnh nền Canvas xem trước (Không ảnh hưởng file xuất trong suốt)"
            className={`h-7 px-2 rounded-md text-[11px] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 border ${
              isBackdropMenuOpen ||
              effectiveBackdropPreset === 'custom_color' ||
              effectiveBackdropPreset === 'custom_image'
                ? 'bg-[#D4A359]/18 border-[#D4A359]/55 text-[#F4DDA8]'
                : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.08] text-[#CBD5E1] hover:text-white'
            }`}
          >
            <span
              className="w-3 h-3 rounded-sm border border-white/25 shrink-0"
              style={backdropLayerStyle}
            />
            <span className="xl:hidden">Nền</span>
            <Palette className="w-3 h-3 hidden xl:inline text-[#D4A359]" />
          </button>

          <input
            ref={backdropImgInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              const reader = new FileReader();
              reader.onload = () => {
                const dataUrl = typeof reader.result === 'string' ? reader.result : '';
                if (!dataUrl) return;
                updatePreviewBackdrop(
                  {
                    ...activeBackdrop,
                    preset: 'custom_image',
                    customImageUrl: dataUrl,
                  },
                  false
                );
                setIsBackdropMenuOpen(false);
              };
              reader.readAsDataURL(file);
            }}
          />
        </div>

        {/* Alignment & Distribution Actions */}
        {!compactMobile && selectedLayerIds.length > 0 && canModifyPosition && (
          <div className="flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07] shrink-0">
            <button
              type="button"
              onClick={() => handleAlign('left')}
              title="Căn trái"
              className="w-6 h-6 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleAlign('center')}
              title="Căn giữa ngang"
              className="w-6 h-6 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleAlign('right')}
              title="Căn phải"
              className="w-6 h-6 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => handleAlign('middle')}
              title="Căn giữa dọc"
              className="w-6 h-6 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/10 cursor-pointer text-[10px] font-mono"
            >
              ⇕
            </button>
            {selectedLayerIds.length >= 3 && (
              <>
                <div className="w-px h-3.5 bg-white/10 mx-0.5" />
                <button
                  type="button"
                  onClick={() => handleDistribute('horizontal')}
                  title="Phân bố đều ngang"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#E4B872] hover:bg-white/10 cursor-pointer"
                >
                  <AlignHorizontalDistributeCenter className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => handleDistribute('vertical')}
                  title="Phân bố đều dọc"
                  className="w-6 h-6 rounded flex items-center justify-center text-[#E4B872] hover:bg-white/10 cursor-pointer"
                >
                  <AlignVerticalDistributeCenter className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        )}

        {/* Zoom & Fullscreen Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {!compactMobile && (
            <div className="flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.07]">
              <button
                type="button"
                onClick={() =>
                  setZoomSetting(Math.max(0.5, Number((zoom - 0.15).toFixed(2))))
                }
                title="Thu nhỏ Canvas"
                className="w-6 h-6 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <ZoomOut className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setZoomSetting('fit');
                  setPan({ x: 0, y: 0 });
                  computeFitStage();
                }}
                title="Vừa khung nhìn (Fit)"
                className="min-w-[38px] h-6 px-1 rounded hover:bg-white/[0.08] text-[11px] font-mono tabular-nums text-[#E5E7EB] flex items-center justify-center cursor-pointer"
              >
                {activeZoomSetting === 'fit' ? 'Fit' : `${Math.round(zoom * 100)}%`}
              </button>
              <button
                type="button"
                onClick={() =>
                  setZoomSetting(Math.min(2, Number((zoom + 0.15).toFixed(2))))
                }
                title="Phóng to Canvas"
                className="w-6 h-6 rounded flex items-center justify-center text-[#9CA3AF] hover:text-white hover:bg-white/[0.08] cursor-pointer"
              >
                <ZoomIn className="w-3 h-3" />
              </button>
              {(activeZoomSetting !== 'fit' || pan.x !== 0 || pan.y !== 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setZoomSetting('fit');
                    setPan({ x: 0, y: 0 });
                    computeFitStage();
                  }}
                  title="Đặt lại khung nhìn"
                  className="w-6 h-6 rounded hover:bg-white/[0.08] text-[#D4A359] flex items-center justify-center cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
              )}
            </div>
          )}

          {onTogglePreviewFull && (
            <button
              type="button"
              onClick={onTogglePreviewFull}
              title={isPreviewFull ? 'Thu gọn Preview' : 'Xem Preview toàn màn hình'}
              className="h-7 px-2 rounded-md text-[11px] font-medium text-[#D1D5DB] hover:text-white bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              {isPreviewFull ? (
                <Minimize2 className="w-3.5 h-3.5 text-[#D4A359]" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5 text-[#D4A359]" />
              )}
              <span className="hidden sm:inline">Preview</span>
            </button>
          )}
        </div>
      </div>

      {/* Central Interactive Stage Viewport */}
      <div
        ref={viewportRef}
        onPointerDown={handleViewportPointerDown}
        onPointerMove={handleViewportPointerMove}
        onPointerUp={handleViewportPointerUp}
        onWheel={handleWheelZoom}
        className={`flex-1 min-h-0 flex items-center justify-center overflow-hidden relative bg-[#101218] ${
          tool === 'pan' || spacePressed ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'
        }`}
      >
        <div
          style={{
            width: stageDims.w,
            height: stageDims.h,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
          }}
          className="relative shadow-2xl shadow-black/80 ring-1 ring-white/15 bg-[#0D1016] shrink-0 overflow-hidden"
        >
          {/* Preview-only Canvas Backdrop (Never exported into PNG/Video/Templates) */}
          <div
            className="absolute inset-0 pointer-events-none transition-colors duration-150"
            style={backdropLayerStyle}
          />

          {/* Deterministic Render Canvas */}
          <canvas ref={canvasRef} className="relative z-10 w-full h-full block pointer-events-none" />

          {/* Optional Center Guides Crosshair */}
          {showCenterGuides && (
            <div className="absolute inset-0 pointer-events-none z-20">
              <div className="absolute left-1/2 top-0 bottom-0 w-px border-l border-dashed border-[#D4A359]/55" />
              <div className="absolute top-1/2 left-0 right-0 h-px border-t border-dashed border-[#D4A359]/55" />
            </div>
          )}

          {/* Smart Guides */}
          {guides.map((g, idx) =>
            g.axis === 'x' ? (
              <div
                key={`gx_${idx}`}
                style={{ left: `${g.posPct}%` }}
                className="absolute top-0 bottom-0 w-px bg-[#D4A359] pointer-events-none z-30"
              />
            ) : (
              <div
                key={`gy_${idx}`}
                style={{ top: `${g.posPct}%` }}
                className="absolute left-0 right-0 h-px bg-[#D4A359] pointer-events-none z-30"
              />
            )
          )}

          {/* Interactive Layer Hitboxes, Selection Bounding Boxes, Resize & Rotate Handles */}
          {!isPlaying &&
            template.layers.map((layer) => {
              if (!layer.visible) return null;
              const box = getLayerCenterAndSize(layer, aspectRatio);
              const isSelected = selectedSet.has(layer.id);
              const isPrimary = primarySelectedLayer?.id === layer.id;
              const lockedForUser = isLayerUserLocked(layer) || layer.locked;
              const allowMoveHandle = canRepositionLayer(layer);
              const allowSizeHandle = canResizeLayer(layer);

              return (
                <div
                  key={layer.id}
                  onPointerDown={(e) => handleLayerPointerDown(e, layer)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    handleStartDirectTextEdit(layer);
                  }}
                  style={{
                    left: `${box.x}%`,
                    top: `${box.y}%`,
                    width: `${Math.max(2.5, box.width)}%`,
                    height: `${Math.max(2.5, box.height)}%`,
                    transform: `translate(-50%, -50%) rotate(${layer.properties.rotation || 0}deg)`,
                    zIndex: layer.zIndex + 10,
                  }}
                  className={`group/box absolute ${
                    isSelected
                      ? lockedForUser
                        ? 'ring-1 ring-amber-400/70'
                        : 'ring-1.5 ring-[#D4A359] bg-[#D4A359]/[0.03]'
                      : 'hover:ring-1 hover:ring-white/35'
                  } ${tool === 'pan' || spacePressed ? 'pointer-events-none' : allowMoveHandle ? 'cursor-move' : 'cursor-pointer'}`}
                >
                  {/* Direct Text Editing textarea inline */}
                  {editingTextLayerId === layer.id && (
                    <textarea
                      autoFocus
                      value={editingTextDraft}
                      onChange={(e) => setEditingTextDraft(e.target.value)}
                      onBlur={handleCommitDirectTextEdit}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setEditingTextLayerId(null);
                        } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey || !e.shiftKey)) {
                          e.preventDefault();
                          handleCommitDirectTextEdit();
                        }
                      }}
                      className="w-full h-full resize-none bg-[#0B0C0E]/92 text-white text-center text-xs p-1.5 rounded border border-[#D4A359] focus:outline-none z-40"
                    />
                  )}

                  {/* Lock indicator */}
                  {isSelected && lockedForUser && (
                    <div className="absolute -top-5 left-0 px-1.5 py-0.5 rounded bg-[#14161B] border border-white/15 text-[10px] text-amber-300 flex items-center gap-1 whitespace-nowrap">
                      <Lock className="w-2.5 h-2.5" /> Khóa
                    </div>
                  )}

                  {/* 8 Resize Handles & Rotate Handle (shown for single unlocked selection) */}
                  {isPrimary && !lockedForUser && !editingTextLayerId && (
                    <>
                      {allowMoveHandle && (
                        <div
                          onPointerDown={(e) => handleRotatePointerDown(e, layer)}
                          title={`Xoay (${Math.round(layer.properties.rotation || 0)}°)`}
                          className="absolute -top-6 left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#D4A359] border border-[#0B0C0E] shadow cursor-grab flex items-center justify-center"
                        >
                          <div className="w-1 h-1 rounded-full bg-[#0B0C0E]" />
                        </div>
                      )}
                      {allowSizeHandle &&
                        RESIZE_HANDLES.map((h) => {
                          const posCls =
                            h === 'nw'
                              ? '-top-1.5 -left-1.5 cursor-nwse-resize'
                              : h === 'n'
                                ? '-top-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'
                                : h === 'ne'
                                  ? '-top-1.5 -right-1.5 cursor-nesw-resize'
                                  : h === 'e'
                                    ? 'top-1/2 -translate-y-1/2 -right-1.5 cursor-ew-resize'
                                    : h === 'se'
                                      ? '-bottom-1.5 -right-1.5 cursor-nwse-resize'
                                      : h === 's'
                                        ? '-bottom-1.5 left-1/2 -translate-x-1/2 cursor-ns-resize'
                                        : h === 'sw'
                                          ? '-bottom-1.5 -left-1.5 cursor-nesw-resize'
                                          : 'top-1/2 -translate-y-1/2 -left-1.5 cursor-ew-resize';
                          return (
                            <div
                              key={h}
                              onPointerDown={(e) => handleResizePointerDown(e, layer, h)}
                              className={`absolute w-2.5 h-2.5 rounded-[2px] bg-white border border-[#0B0C0E] shadow ${posCls}`}
                            />
                          );
                        })}
                    </>
                  )}
                </div>
              );
            })}

          {/* Marquee Selection Box */}
          {marqueeRect && (
            <div
              style={{
                left: `${marqueeRect.x}%`,
                top: `${marqueeRect.y}%`,
                width: `${marqueeRect.w}%`,
                height: `${marqueeRect.h}%`,
              }}
              className="absolute border border-[#D4A359] bg-[#D4A359]/10 pointer-events-none z-40"
            />
          )}
        </div>

        {/* Subtle bottom-left helper hint when text layer selected */}
        {!compactMobile && primarySelectedLayer?.type === 'text' && !isPlaying && (
          <div className="absolute bottom-2.5 left-3 px-2 py-1 rounded bg-[#14161B]/90 border border-white/10 text-[10px] text-[#94A3B8] pointer-events-none">
            Nhấn đúp lên khung chữ để sửa trực tiếp · Giữ Shift để chọn nhiều layer
          </div>
        )}
      </div>

      {/* Floating Canvas Preview Backdrop Popover (Fixed positioning avoids overflow clipping) */}
      {isBackdropMenuOpen && (
        <div
          ref={backdropPopoverRef}
          style={{ top: backdropPopoverPos.top, left: backdropPopoverPos.left }}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-[264px] rounded-xl bg-[#161922]/98 backdrop-blur-md border border-white/15 shadow-2xl p-3 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#F5F5F7] flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-[#D4A359]" />
              Nền Canvas xem trước
            </span>
            <button
              type="button"
              onClick={() => setIsBackdropMenuOpen(false)}
              aria-label="Đóng tùy chỉnh nền"
              className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {hasTemplateOwnBg && (
              <button
                type="button"
                onClick={() =>
                  updatePreviewBackdrop({ ...activeBackdrop, preset: 'template' }, false)
                }
                className={`col-span-2 h-8 px-2.5 rounded-lg border text-left flex items-center gap-2 cursor-pointer ${
                  effectiveBackdropPreset === 'template'
                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F4DDA8] font-semibold'
                    : 'bg-[#0B0C0E] border-white/10 text-[#CBD5E1] hover:border-white/25'
                }`}
              >
                <span className="w-3.5 h-3.5 rounded-sm bg-gradient-to-br from-[#D4A359] to-[#1E293B] border border-white/20 shrink-0" />
                <span>Nền gốc của mẫu</span>
              </button>
            )}
            {BACKDROP_QUICK_PRESETS.map((p) => {
              const active = effectiveBackdropPreset === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => updatePreviewBackdrop({ ...activeBackdrop, preset: p.id })}
                  className={`h-8 px-2.5 rounded-lg border text-left flex items-center gap-2 cursor-pointer ${
                    active
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F4DDA8] font-semibold'
                      : 'bg-[#0B0C0E] border-white/10 text-[#CBD5E1] hover:border-white/25'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded-sm border border-white/25 shrink-0 ${p.swatchClass}`}
                    style={
                      p.id === 'checker'
                        ? {
                            backgroundImage:
                              'linear-gradient(45deg, #334155 25%, transparent 25%), linear-gradient(-45deg, #334155 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #334155 75%), linear-gradient(-45deg, transparent 75%, #334155 75%)',
                            backgroundSize: '8px 8px',
                            backgroundPosition: '0 0, 0 4px, 4px -4px, -4px 0px',
                          }
                        : undefined
                    }
                  />
                  <span>{p.label}</span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[#9CA3AF]">Màu tùy chỉnh</span>
              <span className="text-[10px] font-mono text-[#94A3B8]">
                {activeBackdrop.customColor.toUpperCase()}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {BACKDROP_COLOR_SWATCHES.map((sw) => {
                const isSel =
                  effectiveBackdropPreset === 'custom_color' &&
                  activeBackdrop.customColor.toLowerCase() === sw.color.toLowerCase();
                return (
                  <button
                    key={sw.color}
                    type="button"
                    title={sw.label}
                    onClick={() =>
                      updatePreviewBackdrop({
                        ...activeBackdrop,
                        preset: 'custom_color',
                        customColor: sw.color,
                      })
                    }
                    style={{ backgroundColor: sw.color }}
                    className={`w-5 h-5 rounded-md border cursor-pointer transition-transform ${
                      isSel
                        ? 'border-[#D4A359] scale-110 ring-1 ring-[#D4A359]'
                        : 'border-white/25 hover:scale-105'
                    }`}
                  />
                );
              })}
              <label
                title="Chọn màu bất kỳ"
                className="w-6 h-5 rounded-md border border-white/20 bg-[#0B0C0E] flex items-center justify-center cursor-pointer overflow-hidden"
              >
                <input
                  type="color"
                  value={activeBackdrop.customColor}
                  onChange={(e) =>
                    updatePreviewBackdrop({
                      ...activeBackdrop,
                      preset: 'custom_color',
                      customColor: e.target.value,
                    })
                  }
                  className="w-8 h-8 -m-1 bg-transparent border-0 cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-white/10">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => backdropImgInputRef.current?.click()}
                className="flex-1 h-8 px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/12 text-[11px] text-[#E2E8F0] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImagePlus className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>{activeBackdrop.customImageUrl ? 'Đổi ảnh nền thử' : 'Thử với ảnh nền'}</span>
              </button>
              {activeBackdrop.customImageUrl && (
                <button
                  type="button"
                  title="Xóa ảnh nền thử"
                  onClick={() =>
                    updatePreviewBackdrop({
                      ...activeBackdrop,
                      preset: 'dark',
                      customImageUrl: undefined,
                    })
                  }
                  className="w-8 h-8 rounded-lg bg-white/5 hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <p className="text-[10.5px] leading-snug text-[#94A3B8]">
              Chỉ hiển thị để dễ nhìn chữ & hiệu ứng khi chỉnh sửa — không ảnh hưởng file xuất PNG, Video trong suốt hay Template.
            </p>
          </div>
        </div>
      )}

      {/* Fullscreen Preview Overlay matching Editor PreviewCanvas */}
      {isPreviewFull && onTogglePreviewFull && (
        <div className="fixed inset-0 z-50 bg-[#08090C]/95 backdrop-blur-sm flex flex-col">
          <div className="h-12 px-4 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div className="text-xs sm:text-sm font-semibold text-[#F5F5F7] truncate">
              {template.metadata.name} ·{' '}
              {aspectRatio === 'custom' && customDimensions
                ? `${customDimensions.width}×${customDimensions.height}`
                : aspectRatio}
            </div>
            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded-lg bg-white/[0.05] border border-white/10">
                {hasTemplateOwnBg && (
                  <button
                    type="button"
                    onClick={() =>
                      updatePreviewBackdrop({ ...activeBackdrop, preset: 'template' }, false)
                    }
                    className={`h-7 px-2 rounded text-[11px] font-medium cursor-pointer ${
                      effectiveBackdropPreset === 'template'
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    Theo mẫu
                  </button>
                )}
                {BACKDROP_QUICK_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => updatePreviewBackdrop({ ...activeBackdrop, preset: p.id })}
                    className={`h-7 px-2 rounded text-[11px] font-medium cursor-pointer ${
                      effectiveBackdropPreset === p.id
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={onTogglePreviewFull}
                className="h-8 px-3 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" /> Thoát Preview (ESC)
              </button>
            </div>
          </div>
          <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8">
            <div
              style={{ aspectRatio: `${renderDims.w} / ${renderDims.h}` }}
              className="max-w-full max-h-full h-full flex items-center justify-center relative ring-1 ring-white/15 bg-[#0D1016] shadow-2xl overflow-hidden"
            >
              <div
                className="absolute inset-0 pointer-events-none"
                style={backdropLayerStyle}
              />
              <canvas ref={fullCanvasRef} className="relative z-10 w-full h-full object-contain block" />
            </div>
          </div>
          <div className="h-14 px-4 sm:px-8 border-t border-white/10 bg-[#101217] flex items-center gap-3 shrink-0">
            {onTogglePlay && (
              <button
                type="button"
                onClick={onTogglePlay}
                className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                <span>{isPlaying ? 'Tạm dừng' : 'Phát'}</span>
              </button>
            )}
            <input
              type="range"
              min={0}
              max={totalDuration}
              step={0.02}
              value={Math.min(totalDuration, currentTimeSec)}
              onChange={(e) => onChangeTime?.(Number(e.target.value))}
              className="flex-1 accent-[#D4A359] cursor-pointer"
            />
            <span className="text-xs font-mono tabular-nums text-[#E2E8F0] whitespace-nowrap">
              {currentTimeSec.toFixed(2)}s / {totalDuration.toFixed(1)}s
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
