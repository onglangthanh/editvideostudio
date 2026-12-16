import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ALargeSmall,
  AlignCenter,
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignLeft,
  AlignRight,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDown,
  ArrowDownToLine,
  ArrowLeft,
  ArrowUp,
  ArrowUpToLine,
  Ban,
  Bold,
  CaseUpper,
  Circle,
  CircleDashed,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Film,
  Frame,
  Image as ImageIcon,
  Layers,
  Lock,
  Minus,
  Monitor,
  MousePointerClick,
  PaintBucket,
  Palette,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scaling,
  Shapes,
  Smartphone,
  Sparkles,
  Square,
  Squircle,
  Tablet,
  Timer,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  SplashHandleMode,
  StartupSplashOverlay,
  renderSplashVectorIcon,
} from '../components/StartupSplashOverlay';
import { LowerThirdIconId } from '../types/studio';
import {
  BrandAssetItem,
  DEFAULT_STARTUP_SPLASH_CONFIG,
  SplashDesignElement,
  SplashDeviceMode,
  SplashElementKind,
  SplashElementTransform,
  SplashShapeStyle,
  StartupSplashConfig,
  StartupSplashMediaKind,
  buildSplashElementsFromLegacy,
  normalizeStartupSplashConfig,
  resolveSplashElementsForDevice,
} from '../types/template';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { clamp, generateId } from '../utils/timecode';
import { VisualFontPicker } from './VisualFontPicker';
import {
  LOWER_THIRD_ICON_CATEGORIES,
  LOWER_THIRD_ICON_OPTIONS,
  LowerThirdIconCategory,
} from './lowerThirdPresets';

interface StartupSplashDesignerPanelProps {
  config: StartupSplashConfig;
  brandAssets: BrandAssetItem[];
  onSaveConfig: (next: StartupSplashConfig) => Promise<void>;
  onSaveBrandAsset: (asset: BrandAssetItem) => Promise<void>;
  onCloseStudio?: () => void;
  embeddedInSetting?: boolean;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

type RightTab = 'design' | 'settings';
type QuickPresetId = 'hero_center' | 'glass_card' | 'editorial_left' | 'blank';
type QuickAddTray = 'none' | 'images' | 'icons' | 'presets';
type CtxPopoverId =
  | 'text_size'
  | 'text_color'
  | 'bg_color'
  | 'border_style'
  | 'corner_radius'
  | 'opacity'
  | 'icon_color'
  | 'icon_size'
  | 'rotate';

interface DragSession {
  elementId: string;
  mode: SplashHandleMode;
  startClientX: number;
  startClientY: number;
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  origFontSize: number;
  stageRect: DOMRect;
  snapshotBefore: StartupSplashConfig;
  didMutate: boolean;
}

const QUICK_BRAND_COLORS = [
  '#F5F5F7',
  '#D4A359',
  '#E8C587',
  '#0B0C0E',
  '#14161B',
  '#1E293B',
  '#38BDF8',
  '#34D399',
  '#F87171',
];

const SPLASH_DEVICE_RATIOS: Record<SplashDeviceMode, { ratio: number; label: string }> = {
  desktop: { ratio: 16 / 9, label: 'Desktop 16:9' },
  tablet: { ratio: 4 / 3, label: 'Tablet 4:3' },
  mobile: { ratio: 9 / 16, label: 'Mobile 9:16' },
};

const DEVICE_TRANSFORM_KEYS = new Set<keyof SplashElementTransform>([
  'x',
  'y',
  'widthPct',
  'heightPct',
  'fontSize',
  'rotation',
  'visible',
  'textAlign',
]);

function cloneConfig(cfg: StartupSplashConfig): StartupSplashConfig {
  const cloneOv = cfg.deviceOverrides
    ? {
        tablet: cfg.deviceOverrides.tablet
          ? Object.fromEntries(
              Object.entries(cfg.deviceOverrides.tablet).map(([k, v]) => [k, { ...v }])
            )
          : undefined,
        mobile: cfg.deviceOverrides.mobile
          ? Object.fromEntries(
              Object.entries(cfg.deviceOverrides.mobile).map(([k, v]) => [k, { ...v }])
            )
          : undefined,
      }
    : undefined;
  return {
    ...cfg,
    elements: (cfg.elements ?? []).map((el) => ({ ...el })),
    deviceOverrides: cloneOv,
  };
}

function createPresetElements(
  presetId: QuickPresetId,
  cfg: StartupSplashConfig
): SplashDesignElement[] {
  if (presetId === 'blank') return [];
  if (presetId === 'glass_card') {
    return buildSplashElementsFromLegacy({
      ...cfg,
      layoutMode: 'center_card',
      textAlign: 'center',
    });
  }
  if (presetId === 'editorial_left') {
    return buildSplashElementsFromLegacy({
      ...cfg,
      layoutMode: 'fullscreen_overlay',
      textAlign: 'left',
    });
  }
  return buildSplashElementsFromLegacy({
    ...cfg,
    layoutMode: 'fullscreen_overlay',
    textAlign: 'center',
  });
}

function getElementKindLabel(kind: SplashElementKind): string {
  switch (kind) {
    case 'text':
      return 'Chữ / Tiêu đề';
    case 'image':
      return 'Image';
    case 'icon':
      return 'Biểu tượng';
    case 'shape':
      return 'Thẻ / Khối nền';
    case 'progress':
      return 'Thanh đếm ngược';
    case 'skip_button':
      return 'Nút vào';
    default:
      return 'Đối tượng';
  }
}

export const StartupSplashDesignerPanel: React.FC<StartupSplashDesignerPanelProps> = ({
  config,
  brandAssets,
  onSaveConfig,
  onSaveBrandAsset,
  onCloseStudio,
  embeddedInSetting = false,
  onNotify,
}) => {
  const [draft, setDraft] = useState<StartupSplashConfig>(() =>
    normalizeStartupSplashConfig(config)
  );
  const [selectedId, setSelectedId] = useState<string | null>(() => {
    const initial = normalizeStartupSplashConfig(config).elements ?? [];
    return initial.find((e) => e.kind === 'text')?.id ?? initial[0]?.id ?? null;
  });
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showCanvasHandles, setShowCanvasHandles] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>('design');
  const [previewDevice, setPreviewDevice] = useState<SplashDeviceMode>('desktop');
  const [quickAddTray, setQuickAddTray] = useState<QuickAddTray>('none');
  const [iconCategory, setIconCategory] = useState<LowerThirdIconCategory>('all');
  const [ctxPopover, setCtxPopover] = useState<{ id: CtxPopoverId; left: number } | null>(null);
  const [iconPopoverLeft, setIconPopoverLeft] = useState<number | null>(null);

  const [stageViewportSize, setStageViewportSize] = useState<{ w: number; h: number }>({
    w: 960,
    h: 540,
  });
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });
  const [isTestingOverlay, setIsTestingOverlay] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadingBgMedia, setUploadingBgMedia] = useState(false);
  const [uploadingElementImg, setUploadingElementImg] = useState(false);

  const [undoStack, setUndoStack] = useState<StartupSplashConfig[]>([]);
  const [redoStack, setRedoStack] = useState<StartupSplashConfig[]>([]);

  const bgMediaInputRef = useRef<HTMLInputElement>(null);
  const elementImgInputRef = useRef<HTMLInputElement>(null);
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const stageElRef = useRef<HTMLDivElement | null>(null);
  const ctxToolbarRef = useRef<HTMLDivElement | null>(null);
  const tier2ToolbarRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const previewDeviceRef = useRef(previewDevice);
  previewDeviceRef.current = previewDevice;
  const contentBarUndoIdRef = useRef<string | null>(null);

  const elements = useMemo(
    () => resolveSplashElementsForDevice(draft, previewDevice),
    [draft, previewDevice]
  );
  const selectedElement = useMemo(
    () => elements.find((el) => el.id === selectedId) ?? null,
    [elements, selectedId]
  );

  const imageAssets = useMemo(
    () => brandAssets.filter((a) => a.mediaType === 'image'),
    [brandAssets]
  );
  const videoAssets = useMemo(
    () => brandAssets.filter((a) => a.mediaType === 'video'),
    [brandAssets]
  );
  const filteredBgAssets = useMemo(() => {
    if (draft.mediaKind === 'image') return imageAssets;
    if (draft.mediaKind === 'video') return videoAssets;
    return [];
  }, [draft.mediaKind, imageAssets, videoAssets]);

  const filteredBrandIcons = useMemo(() => {
    if (iconCategory === 'all') return LOWER_THIRD_ICON_OPTIONS;
    return LOWER_THIRD_ICON_OPTIONS.filter((opt) => opt.category === iconCategory);
  }, [iconCategory]);

  // Measure center stage container to fit exact 16:9 / 4:3 / 9:16 frames without aspect distortion
  useEffect(() => {
    const el = stageViewportRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setStageViewportSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fittedStageBox = useMemo(() => {
    const padX = 28;
    const padY = 28;
    const availW = Math.max(200, stageViewportSize.w - padX);
    const availH = Math.max(200, stageViewportSize.h - padY);
    const targetRatio = SPLASH_DEVICE_RATIOS[previewDevice].ratio;
    let w = availW;
    let h = w / targetRatio;
    if (h > availH) {
      h = availH;
      w = h * targetRatio;
    }
    return {
      width: Math.max(160, Math.floor(w)),
      height: Math.max(160, Math.floor(h)),
    };
  }, [stageViewportSize.w, stageViewportSize.h, previewDevice]);

  // Close popovers on outside click / Escape / selection change
  useEffect(() => {
    setCtxPopover(null);
    contentBarUndoIdRef.current = null;
  }, [selectedId]);

  useEffect(() => {
    if (!ctxPopover && iconPopoverLeft === null) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      const inTier1 = Boolean(ctxToolbarRef.current && ctxToolbarRef.current.contains(target));
      const inTier2 = Boolean(tier2ToolbarRef.current && tier2ToolbarRef.current.contains(target));
      if (!inTier1 && !inTier2) {
        setCtxPopover(null);
        setIconPopoverLeft(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxPopover(null);
        setIconPopoverLeft(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [ctxPopover, iconPopoverLeft]);

  const toggleCtxPopover = useCallback(
    (id: CtxPopoverId, e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setIconPopoverLeft(null);
      if (ctxPopover?.id === id) {
        setCtxPopover(null);
        return;
      }
      const isTier2 = id === 'rotate';
      const barRect = (isTier2 ? tier2ToolbarRef.current : ctxToolbarRef.current)?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const rawLeft = barRect ? btnRect.left - barRect.left : 12;
      const maxLeft = barRect ? Math.max(8, barRect.width - 248) : 320;
      setCtxPopover({ id, left: Math.round(clamp(rawLeft, 8, maxLeft)) });
    },
    [ctxPopover]
  );

  const toggleThemedIconPopover = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setCtxPopover(null);
      if (iconPopoverLeft !== null) {
        setIconPopoverLeft(null);
        return;
      }
      const barRect = tier2ToolbarRef.current?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const rawLeft = barRect ? btnRect.left - barRect.left : 12;
      const maxLeft = barRect ? Math.max(8, barRect.width - 332) : 280;
      setIconPopoverLeft(Math.round(clamp(rawLeft, 8, maxLeft)));
    },
    [iconPopoverLeft]
  );

  const switchPreviewDevice = useCallback((nextDevice: SplashDeviceMode) => {
    dragRef.current = null;
    setEditingId(null);
    setSnapGuides({ x: false, y: false });
    setPreviewDevice(nextDevice);
  }, []);

  const pushHistory = useCallback((snapshot?: StartupSplashConfig) => {
    const snap = cloneConfig(snapshot ?? draftRef.current);
    setUndoStack((prev) => [...prev.slice(-39), snap]);
    setRedoStack([]);
  }, []);

  const updateDraftWithHistory = useCallback(
    (updater: (prev: StartupSplashConfig) => StartupSplashConfig) => {
      pushHistory(draftRef.current);
      setDraft((prev) => updater(prev));
    },
    [pushHistory]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-39), cloneConfig(draftRef.current)]);
      setDraft(cloneConfig(last));
      setEditingId(null);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-39), cloneConfig(draftRef.current)]);
      setDraft(cloneConfig(next));
      setEditingId(null);
      return prev.slice(0, -1);
    });
  }, []);

  const updateElement = useCallback(
    (
      id: string,
      patch: Partial<SplashDesignElement>,
      recordHistory = true
    ) => {
      if (recordHistory) pushHistory(draftRef.current);
      const activeDev = previewDeviceRef.current;

      setDraft((prev) => {
        if (activeDev === 'desktop') {
          return {
            ...prev,
            elements: (prev.elements ?? []).map((el) =>
              el.id === id ? { ...el, ...patch } : el
            ),
          };
        }

        const transformPatch: SplashElementTransform = {};
        const basePatch: Partial<SplashDesignElement> = {};
        for (const [k, v] of Object.entries(patch)) {
          if (DEVICE_TRANSFORM_KEYS.has(k as keyof SplashElementTransform)) {
            (transformPatch as Record<string, unknown>)[k] = v;
          } else {
            (basePatch as Record<string, unknown>)[k] = v;
          }
        }

        const nextElements =
          Object.keys(basePatch).length > 0
            ? (prev.elements ?? []).map((el) =>
                el.id === id ? { ...el, ...basePatch } : el
              )
            : prev.elements;

        let nextOverrides = prev.deviceOverrides;
        if (Object.keys(transformPatch).length > 0) {
          const prevDevMap = prev.deviceOverrides?.[activeDev] ?? {};
          nextOverrides = {
            ...(prev.deviceOverrides ?? {}),
            [activeDev]: {
              ...prevDevMap,
              [id]: {
                ...(prevDevMap[id] ?? {}),
                ...transformPatch,
              },
            },
          };
        }

        return {
          ...prev,
          elements: nextElements,
          deviceOverrides: nextOverrides,
        };
      });
    },
    [pushHistory]
  );

  const deleteElement = useCallback(
    (id: string) => {
      pushHistory(draftRef.current);
      setDraft((prev) => {
        const nextList = (prev.elements ?? []).filter((el) => el.id !== id);
        let nextOverrides = prev.deviceOverrides;
        if (nextOverrides) {
          const copyOv = { ...nextOverrides };
          (['tablet', 'mobile'] as const).forEach((dev) => {
            if (copyOv[dev]?.[id]) {
              const devMap = { ...copyOv[dev] };
              delete devMap[id];
              copyOv[dev] = devMap;
            }
          });
          nextOverrides = copyOv;
        }
        return { ...prev, elements: nextList, deviceOverrides: nextOverrides };
      });
      if (selectedId === id) {
        const remaining = elements.filter((el) => el.id !== id);
        setSelectedId(remaining[remaining.length - 1]?.id ?? null);
      }
      if (editingId === id) setEditingId(null);
    },
    [pushHistory, selectedId, elements, editingId]
  );

  const duplicateElement = useCallback(
    (id: string) => {
      const target = elements.find((el) => el.id === id);
      if (!target) return;
      const copy: SplashDesignElement = {
        ...target,
        id: generateId('splash_el'),
        name: `${target.name} (Bản sao)`,
        locked: false,
        x: clamp(target.x + 3, 4, 96),
        y: clamp(target.y + 3, 4, 96),
      };
      updateDraftWithHistory((prev) => ({
        ...prev,
        elements: [...(prev.elements ?? []), copy],
      }));
      setSelectedId(copy.id);
      setRightTab('design');
    },
    [elements, updateDraftWithHistory]
  );

  const reorderElement = useCallback(
    (id: string, direction: 'up' | 'down' | 'front' | 'back') => {
      const list = [...elements];
      const idx = list.findIndex((el) => el.id === id);
      if (idx === -1) return;
      if (direction === 'up' && idx < list.length - 1) {
        [list[idx], list[idx + 1]] = [list[idx + 1], list[idx]];
      } else if (direction === 'down' && idx > 0) {
        [list[idx], list[idx - 1]] = [list[idx - 1], list[idx]];
      } else if (direction === 'front' && idx < list.length - 1) {
        const [item] = list.splice(idx, 1);
        list.push(item);
      } else if (direction === 'back' && idx > 0) {
        const [item] = list.splice(idx, 1);
        list.unshift(item);
      } else {
        return;
      }
      updateDraftWithHistory((prev) => ({ ...prev, elements: list }));
    },
    [elements, updateDraftWithHistory]
  );

  const scaleSelectedObject = useCallback(
    (deltaSign: -1 | 1) => {
      if (!selectedElement || selectedElement.locked) return;
      const factor = deltaSign > 0 ? 1.1 : 0.9;
      const patch: Partial<SplashDesignElement> = {
        widthPct: clamp(Math.round(selectedElement.widthPct * factor * 10) / 10, 3, 100),
      };
      if (selectedElement.heightPct !== undefined) {
        patch.heightPct = clamp(
          Math.round(selectedElement.heightPct * factor * 10) / 10,
          0.5,
          100
        );
      }
      if (
        selectedElement.kind === 'text' ||
        selectedElement.kind === 'icon' ||
        selectedElement.kind === 'progress' ||
        selectedElement.kind === 'skip_button'
      ) {
        const curSize = selectedElement.fontSize ?? (selectedElement.kind === 'icon' ? 42 : 28);
        const scaled = Math.round(curSize * factor);
        patch.fontSize = clamp(
          scaled === curSize ? curSize + deltaSign * 2 : scaled,
          10,
          130
        );
      }
      updateElement(selectedElement.id, patch, true);
    },
    [selectedElement, updateElement]
  );

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Y / Delete / Arrow nudge
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput || editingId || isTestingOverlay) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        const sel = elements.find((el) => el.id === selectedId);
        if (sel && !sel.locked) {
          e.preventDefault();
          deleteElement(selectedId);
        }
      } else if (
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        selectedId
      ) {
        const sel = elements.find((el) => el.id === selectedId);
        if (!sel || sel.locked) return;
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        updateElement(
          selectedId,
          {
            x: clamp(Math.round((sel.x + dx) * 10) / 10, 0, 100),
            y: clamp(Math.round((sel.y + dy) * 10) / 10, 0, 100),
          },
          true
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editingId,
    isTestingOverlay,
    selectedId,
    elements,
    handleUndo,
    handleRedo,
    deleteElement,
    updateElement,
  ]);

  // Direct Canvas Pointer Dragging (Move / Resize / Rotate)
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const session = dragRef.current;
      if (!session) return;
      const { stageRect, mode } = session;
      if (stageRect.width <= 0 || stageRect.height <= 0) return;

      const dxPct = ((e.clientX - session.startClientX) / stageRect.width) * 100;
      const dyPct = ((e.clientY - session.startClientY) / stageRect.height) * 100;
      if (Math.abs(dxPct) > 0.1 || Math.abs(dyPct) > 0.1) {
        session.didMutate = true;
      }

      if (mode === 'move') {
        let nextX = clamp(Math.round((session.origX + dxPct) * 10) / 10, 2, 98);
        let nextY = clamp(Math.round((session.origY + dyPct) * 10) / 10, 2, 98);
        let sx = false;
        let sy = false;
        if (!e.shiftKey) {
          if (Math.abs(nextX - 50) <= 1.5) {
            nextX = 50;
            sx = true;
          }
          if (Math.abs(nextY - 50) <= 1.5) {
            nextY = 50;
            sy = true;
          }
        }
        setSnapGuides({ x: sx, y: sy });
        updateElement(session.elementId, { x: nextX, y: nextY }, false);
        return;
      }

      if (mode === 'rotate') {
        const cx = stageRect.left + (session.origX / 100) * stageRect.width;
        const cy = stageRect.top + (session.origY / 100) * stageRect.height;
        let deg = Math.round(
          (Math.atan2(e.clientX - cx, -(e.clientY - cy)) * 180) / Math.PI
        );
        if (!e.shiftKey) {
          for (const snapDeg of [0, 45, 90, 135, 180, -45, -90, -135, -180]) {
            if (Math.abs(deg - snapDeg) <= 4) {
              deg = snapDeg;
              break;
            }
          }
        }
        updateElement(session.elementId, { rotation: deg }, false);
        return;
      }

      const signX =
        mode === 'resize_e' || mode === 'resize_ne' || mode === 'resize_se'
          ? 1
          : mode === 'resize_w' || mode === 'resize_nw' || mode === 'resize_sw'
          ? -1
          : 0;
      const signY =
        mode === 'resize_se' || mode === 'resize_sw'
          ? 1
          : mode === 'resize_ne' || mode === 'resize_nw'
          ? -1
          : 0;

      const nextW = clamp(
        Math.round((session.origW + signX * dxPct) * 10) / 10,
        3,
        100
      );
      const nextX = clamp(
        Math.round((session.origX + (nextW - session.origW) * signX * 0.5) * 10) / 10,
        0,
        100
      );

      const patch: Partial<SplashDesignElement> = {
        widthPct: nextW,
        x: nextX,
      };

      const targetEl = resolveSplashElementsForDevice(
        draftRef.current,
        previewDeviceRef.current
      ).find((item) => item.id === session.elementId);

      if (
        signY !== 0 &&
        targetEl &&
        (targetEl.kind === 'shape' ||
          targetEl.kind === 'image' ||
          targetEl.kind === 'icon') &&
        targetEl.heightPct !== undefined
      ) {
        const nextH = clamp(
          Math.round((session.origH + signY * dyPct) * 10) / 10,
          0.5,
          100
        );
        const nextY = clamp(
          Math.round((session.origY + (nextH - session.origH) * signY * 0.5) * 10) / 10,
          0,
          100
        );
        patch.heightPct = nextH;
        patch.y = nextY;
      } else if (
        signY !== 0 &&
        targetEl &&
        (targetEl.kind === 'text' || targetEl.kind === 'icon')
      ) {
        const scaleRatio = nextW / Math.max(4, session.origW);
        patch.fontSize = clamp(
          Math.round(session.origFontSize * scaleRatio),
          10,
          130
        );
      }

      updateElement(session.elementId, patch, false);
    };

    const finishDrag = () => {
      const session = dragRef.current;
      if (!session) return;
      if (session.didMutate) {
        pushHistory(session.snapshotBefore);
      }
      dragRef.current = null;
      setSnapGuides({ x: false, y: false });
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [pushHistory, updateElement]);

  const handleElementPointerDown = useCallback(
    (
      element: SplashDesignElement,
      mode: SplashHandleMode,
      e: React.PointerEvent
    ) => {
      setSelectedId(element.id);
      setShowCanvasHandles(true);
      setQuickAddTray('none');
      setRightTab('design');
      if (element.locked) return;
      const stageEl = stageElRef.current;
      if (!stageEl) return;
      dragRef.current = {
        elementId: element.id,
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: element.x,
        origY: element.y,
        origW: element.widthPct,
        origH: element.heightPct ?? 18,
        origFontSize: element.fontSize ?? 28,
        stageRect: stageEl.getBoundingClientRect(),
        snapshotBefore: cloneConfig(draftRef.current),
        didMutate: false,
      };
    },
    []
  );

  const addElement = (
    kind: SplashElementKind,
    options?: {
      shapeStyle?: SplashShapeStyle;
      name?: string;
      brandAssetId?: string;
      imageDataUrl?: string;
      iconId?: LowerThirdIconId;
    }
  ) => {
    const offset = ((elements.length % 4) - 1.5) * 2.5;
    const baseId = generateId('splash_el');
    let nextEl: SplashDesignElement;

    if (kind === 'text') {
      nextEl = {
        id: baseId,
        kind: 'text',
        name: options?.name || `Văn bản ${elements.length + 1}`,
        visible: true,
        x: 50,
        y: clamp(46 + offset, 12, 88),
        widthPct: 52,
        opacity: 1,
        text: 'Tiêu đề mới',
        fontFamily: 'Outfit',
        fontSize: 34,
        fontWeight: '700',
        textAlign: 'center',
        lineHeight: 1.2,
        color: draft.textColor || '#F5F5F7',
        bgOpacity: 0,
        shadow: true,
      };
    } else if (kind === 'image') {
      nextEl = {
        id: baseId,
        kind: 'image',
        name: options?.name || 'Image',
        visible: true,
        x: 50,
        y: clamp(32 + offset, 12, 86),
        widthPct: 24,
        heightPct: 24,
        opacity: 1,
        brandAssetId: options?.brandAssetId ?? imageAssets[0]?.id,
        imageDataUrl: options?.imageDataUrl,
        objectFit: 'contain',
        borderRadius: 12,
      };
    } else if (kind === 'shape') {
      const style = options?.shapeStyle || 'glass_card';
      const isLine = style === 'line';
      const isCircle = style === 'circle';
      const isGlass = style === 'glass_card';
      nextEl = {
        id: baseId,
        kind: 'shape',
        name:
          options?.name ||
          (isLine
            ? 'Thanh màu'
            : isCircle
            ? 'Hình tròn'
            : isGlass
            ? 'Thẻ nền'
            : 'Khối nền màu'),
        visible: true,
        x: 50,
        y: 50,
        widthPct: isLine ? 14 : isCircle ? 16 : 56,
        heightPct: isLine ? 0.9 : isCircle ? 26 : 44,
        opacity: 1,
        shapeStyle: style,
        bgColor: isLine ? draft.accentColor : draft.cardBgColor,
        bgOpacity: isLine ? 1 : isGlass ? 0.72 : 0.88,
        borderColor: '#FFFFFF',
        borderWidth: isGlass ? 1 : 0,
        borderRadius: isCircle ? 999 : isGlass ? 20 : 14,
        blurPx: isGlass ? 14 : 0,
        shadow: isGlass,
      };
    } else if (kind === 'icon') {
      nextEl = {
        id: baseId,
        kind: 'icon',
        name: 'Biểu tượng',
        visible: true,
        x: 50,
        y: 26,
        widthPct: 8,
        heightPct: 12,
        opacity: 1,
        iconId: options?.iconId || 'award',
        fontSize: 42,
        color: draft.accentColor || '#D4A359',
        bgColor: draft.cardBgColor || '#14161B',
        bgOpacity: 0.7,
        borderColor: draft.accentColor || '#D4A359',
        borderWidth: 1,
        borderRadius: 16,
      };
    } else if (kind === 'progress') {
      nextEl = {
        id: baseId,
        kind: 'progress',
        name: 'Thanh đếm ngược',
        visible: true,
        x: 50,
        y: 78,
        widthPct: 44,
        opacity: 1,
        text: 'Đang chuẩn bị không gian làm việc...',
        fontFamily: 'Be Vietnam Pro',
        fontSize: 13,
        fontWeight: '500',
        color: draft.textColor || '#F5F5F7',
        bgColor: draft.accentColor || '#D4A359',
        bgOpacity: 0.25,
      };
    } else {
      nextEl = {
        id: baseId,
        kind: 'skip_button',
        name: 'Nút vào ứng dụng',
        visible: true,
        x: 50,
        y: 88,
        widthPct: 24,
        opacity: 1,
        text: 'Vào màn hình chính',
        fontFamily: 'Be Vietnam Pro',
        fontSize: 13,
        fontWeight: '600',
        color: draft.textColor || '#F5F5F7',
        bgColor: '#1B1E25',
        bgOpacity: 0.85,
        borderColor: '#FFFFFF',
        borderWidth: 1,
        borderRadius: 12,
        paddingX: 18,
        paddingY: 10,
      };
    }

    updateDraftWithHistory((prev) => ({
      ...prev,
      elements:
        kind === 'shape' && options?.shapeStyle !== 'line'
          ? [nextEl, ...(prev.elements ?? [])]
          : [...(prev.elements ?? []), nextEl],
    }));
    setShowCanvasHandles(false);
    setSelectedId(nextEl.id);
    setRightTab('design');
    setQuickAddTray('none');
  };

  const handleSelectIconQuick = (iconId: LowerThirdIconId) => {
    if (selectedElement && selectedElement.kind === 'icon') {
      updateElement(selectedElement.id, { iconId });
    } else {
      addElement('icon', { iconId });
    }
    setIconPopoverLeft(null);
    setQuickAddTray('none');
  };

  const handleUploadElementImage = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onNotify('err', 'Vui lòng chọn tệp hình ảnh (PNG, JPG, WebP, SVG).');
      return;
    }
    setUploadingElementImg(true);
    try {
      const probed = await createMediaAssetFromFile(file, true);
      const now = Date.now();
      const asset: BrandAssetItem = {
        id: generateId('ba_splash_el'),
        name: file.name.replace(/\.[^.]+$/, '') || 'Image',
        category: 'company_logo',
        folderId: 'folder_logo',
        mimeType: probed.mimeType || 'image/png',
        mediaType: 'image',
        width: probed.width || 512,
        height: probed.height || 512,
        size: probed.size,
        blob: probed.blob ?? file,
        objectUrl: probed.objectUrl,
        tags: ['splash', 'graphic'],
        createdAt: now,
        updatedAt: now,
      };
      await onSaveBrandAsset(asset);
      if (selectedElement && selectedElement.kind === 'image') {
        updateElement(selectedElement.id, {
          brandAssetId: asset.id,
          name: asset.name,
        });
      } else {
        addElement('image', { name: asset.name, brandAssetId: asset.id });
      }
      setQuickAddTray('none');
      onNotify('ok', `Đã thêm ảnh "${asset.name}" lên màn hình khởi động.`);
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Không thể đọc tệp ảnh.'
      );
    } finally {
      setUploadingElementImg(false);
    }
  };

  const handleUploadBgMedia = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const isVideo = file.type.startsWith('video/');
    const isImage = file.type.startsWith('image/');
    if (!isVideo && !isImage) {
      onNotify(
        'err',
        'Vui lòng chọn tệp hình ảnh (PNG/JPG/WebP) hoặc video (MP4/WebM).'
      );
      return;
    }

    setUploadingBgMedia(true);
    try {
      const probed = await createMediaAssetFromFile(file, true);
      const now = Date.now();
      const asset: BrandAssetItem = {
        id: generateId('ba_splash'),
        name: file.name.replace(/\.[^.]+$/, '') || 'Splash Background',
        category: isVideo ? 'intro_video' : 'background_media',
        folderId: isVideo ? 'folder_intro' : 'folder_picture',
        mimeType: probed.mimeType || (isVideo ? 'video/mp4' : 'image/png'),
        mediaType: isVideo ? 'video' : 'image',
        width: probed.width || 1920,
        height: probed.height || 1080,
        duration: isVideo ? probed.duration : undefined,
        size: probed.size,
        blob: probed.blob ?? file,
        objectUrl: probed.objectUrl,
        tags: ['splash', 'startup'],
        createdAt: now,
        updatedAt: now,
      };
      await onSaveBrandAsset(asset);
      updateDraftWithHistory((prev) => ({
        ...prev,
        mediaKind: isVideo ? 'video' : 'image',
        mediaFit: 'cover',
        mediaBrandAssetId: asset.id,
      }));
      onNotify('ok', `Đã gắn nền "${asset.name}" cho màn hình khởi động.`);
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Không thể đọc tệp ảnh/video đã chọn.'
      );
    } finally {
      setUploadingBgMedia(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const normalized = normalizeStartupSplashConfig(draft);
      setDraft(normalized);
      await onSaveConfig(normalized);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    const fresh = normalizeStartupSplashConfig(DEFAULT_STARTUP_SPLASH_CONFIG);
    updateDraftWithHistory(() => fresh);
    setSelectedId(fresh.elements?.[0]?.id ?? null);
    onNotify('ok', 'Đã khôi phục thiết kế mặc định (nhấn Lưu để áp dụng).');
  };

  const setBgMediaKind = (kind: StartupSplashMediaKind) => {
    updateDraftWithHistory((prev) => {
      if (kind === 'none') {
        return { ...prev, mediaKind: 'none' };
      }
      const list = kind === 'image' ? imageAssets : videoAssets;
      const currentValid = list.some((a) => a.id === prev.mediaBrandAssetId);
      return {
        ...prev,
        mediaKind: kind,
        mediaBrandAssetId: currentValid ? prev.mediaBrandAssetId : list[0]?.id,
      };
    });
  };

  const applyPreset = (presetId: QuickPresetId) => {
    const nextEls = createPresetElements(presetId, draft);
    updateDraftWithHistory((prev) => ({
      ...prev,
      elements: nextEls,
      deviceOverrides: undefined,
    }));
    setShowCanvasHandles(false);
    setSelectedId(nextEls.find((e) => e.kind === 'text')?.id ?? nextEls[0]?.id ?? null);
    setQuickAddTray('none');
  };

  const frontToBackElements = useMemo(() => [...elements].reverse(), [elements]);
  const selectedOrderIdx = selectedElement
    ? elements.findIndex((el) => el.id === selectedElement.id)
    : -1;
  const canMoveUp = selectedOrderIdx >= 0 && selectedOrderIdx < elements.length - 1;
  const canMoveDown = selectedOrderIdx > 0;

  const isTextLikeSelected =
    selectedElement?.kind === 'text' ||
    selectedElement?.kind === 'progress' ||
    selectedElement?.kind === 'skip_button';

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden select-none">
      <input
        ref={bgMediaInputRef}
        type="file"
        accept={
          draft.mediaKind === 'video'
            ? 'video/*'
            : draft.mediaKind === 'image'
            ? 'image/*'
            : 'image/*,video/*'
        }
        onChange={handleUploadBgMedia}
        className="hidden"
      />
      <input
        ref={elementImgInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadElementImage}
        className="hidden"
      />

      {isTestingOverlay && (
        <StartupSplashOverlay
          key={`test_${previewDevice}`}
          config={normalizeStartupSplashConfig(draft)}
          brandAssets={brandAssets}
          deviceMode={previewDevice}
          isTestPreview
          onComplete={() => setIsTestingOverlay(false)}
        />
      )}

      {/* TOP STUDIO ACTION BAR */}
      <div className="px-3 sm:px-4 py-1.5 border-b border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          {!embeddedInSetting && onCloseStudio && (
            <button
              type="button"
              onClick={onCloseStudio}
              className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Về Timeline</span>
            </button>
          )}
          <span className="text-xs sm:text-sm font-display font-bold text-[#F5F5F7] truncate">
            Thiết kế Màn hình Mở đầu
          </span>
          <span className="hidden sm:inline text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
            · {draft.enabled ? `Bật (${draft.durationSec}s)` : 'Đang tắt'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0 flex-wrap">
          <div className="flex items-center gap-1">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-30 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
              className="min-w-[34px] min-h-[34px] rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-30 border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsTestingOverlay(true)}
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/15 text-xs font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>Xem thử</span>
          </button>

          <button
            type="button"
            onClick={handleReset}
            title="Khôi phục mặc định"
            className="min-h-[34px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#D1D5DB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Mặc định</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="min-h-[34px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu...' : 'Lưu thiết kế'}</span>
          </button>
        </div>
      </div>

      {/* MAIN 2-SIDE SPLIT WORKSPACE (MATCHES DESIGN TITLE STUDIO) */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* LEFT SIDE: CONTEXTUAL LAYER BAR + ALIGN/SCREEN PREVIEW BAR + CANVAS + QUICK ADD */}
        <section className="h-[46dvh] min-h-[260px] md:h-auto md:flex-1 min-w-0 min-h-0 flex flex-col bg-[#08090B] overflow-hidden relative">
          {/* TIER 1: CONTEXT-AWARE LAYER PROPERTIES BAR */}
          <div
            ref={ctxToolbarRef}
            className="relative z-30 border-b border-white/10 bg-[#12141A] shrink-0"
          >
            <div className="px-3 py-1.5 flex items-center gap-1.5 overflow-x-auto no-scrollbar min-h-[42px]">
              <div className="flex items-center gap-1.5 shrink-0 pr-1.5 border-r border-white/10">
                {selectedElement?.kind === 'image' ? (
                  <ImageIcon className="w-3.5 h-3.5 text-[#D4A359]" />
                ) : selectedElement?.kind === 'icon' ? (
                  <Shapes className="w-3.5 h-3.5 text-[#D4A359]" />
                ) : selectedElement?.kind === 'shape' ? (
                  <Square className="w-3.5 h-3.5 text-emerald-300" />
                ) : selectedElement?.kind === 'progress' ? (
                  <Timer className="w-3.5 h-3.5 text-[#D4A359]" />
                ) : selectedElement?.kind === 'skip_button' ? (
                  <MousePointerClick className="w-3.5 h-3.5 text-[#D4A359]" />
                ) : (
                  <Type className="w-3.5 h-3.5 text-[#D4A359]" />
                )}
                <span className="text-[11px] font-semibold text-[#E8C587] whitespace-nowrap max-w-[140px] truncate">
                  {selectedElement
                    ? selectedElement.name || getElementKindLabel(selectedElement.kind)
                    : 'Chưa chọn lớp'}
                </span>
              </div>

              {selectedElement ? (
                <>
                  {/* TEXT / PROGRESS / BUTTON FONT · SIZE · COLOR · WEIGHT · ALIGN */}
                  {isTextLikeSelected && (
                    <>
                      <div className="w-[142px] shrink-0" title="Chọn Font chữ">
                        <VisualFontPicker
                          compact
                          value={selectedElement.fontFamily || 'Be Vietnam Pro'}
                          sampleText={selectedElement.text}
                          brandAssets={brandAssets}
                          isAdmin
                          onChange={(fontFamily) =>
                            updateElement(selectedElement.id, { fontFamily })
                          }
                          onUploadFontAsset={onSaveBrandAsset}
                        />
                      </div>

                      <div className="flex items-center rounded-lg bg-[#161920] border border-white/10 shrink-0">
                        <button
                          type="button"
                          title="Giảm cỡ chữ"
                          aria-label="Giảm cỡ chữ"
                          onClick={() =>
                            updateElement(selectedElement.id, {
                              fontSize: clamp((selectedElement.fontSize ?? 28) - 2, 10, 130),
                            })
                          }
                          className="w-7 h-7 rounded-l-lg hover:bg-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Cỡ chữ"
                          aria-label="Cỡ chữ"
                          onClick={(e) => toggleCtxPopover('text_size', e)}
                          className={`h-7 px-1.5 flex items-center gap-1 text-[11px] font-mono-tabular cursor-pointer transition-colors ${
                            ctxPopover?.id === 'text_size'
                              ? 'bg-[#D4A359]/20 text-[#E8C587]'
                              : 'text-[#F5F5F7] hover:bg-white/10'
                          }`}
                        >
                          <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span>{selectedElement.fontSize ?? 28}</span>
                        </button>
                        <button
                          type="button"
                          title="Tăng cỡ chữ"
                          aria-label="Tăng cỡ chữ"
                          onClick={() =>
                            updateElement(selectedElement.id, {
                              fontSize: clamp((selectedElement.fontSize ?? 28) + 2, 10, 130),
                            })
                          }
                          className="w-7 h-7 rounded-r-lg hover:bg-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        title="Màu chữ"
                        aria-label="Màu chữ"
                        onClick={(e) => toggleCtxPopover('text_color', e)}
                        className={`w-8 h-8 rounded-lg border flex flex-col items-center justify-center gap-0.5 cursor-pointer shrink-0 transition-colors ${
                          ctxPopover?.id === 'text_color'
                            ? 'bg-[#D4A359]/20 border-[#D4A359]'
                            : 'bg-[#161920] hover:bg-[#1E222B] border-white/10'
                        }`}
                      >
                        <span className="text-[11px] font-bold leading-none text-[#F5F5F7]">A</span>
                        <span
                          className="w-4 h-1 rounded-full border border-white/20"
                          style={{ backgroundColor: selectedElement.color || '#F5F5F7' }}
                        />
                      </button>

                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                        <button
                          type="button"
                          title="Đậm (Bold)"
                          aria-label="Đậm"
                          onClick={() =>
                            updateElement(selectedElement.id, {
                              fontWeight:
                                selectedElement.fontWeight === '700' ||
                                selectedElement.fontWeight === '800'
                                  ? '500'
                                  : '700',
                            })
                          }
                          className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                            selectedElement.fontWeight === '700' ||
                            selectedElement.fontWeight === '800'
                              ? 'bg-[#D4A359]/25 text-[#E8C587]'
                              : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <Bold className="w-3.5 h-3.5" />
                        </button>
                        {selectedElement.kind === 'text' && (
                          <>
                            <button
                              type="button"
                              title="Chữ in hoa"
                              aria-label="Chữ in hoa"
                              onClick={() =>
                                updateElement(selectedElement.id, {
                                  uppercase: !selectedElement.uppercase,
                                })
                              }
                              className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                                selectedElement.uppercase
                                  ? 'bg-[#D4A359]/25 text-[#E8C587]'
                                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                              }`}
                            >
                              <CaseUpper className="w-3.5 h-3.5" />
                            </button>
                            <div className="h-4 w-px bg-white/10 mx-0.5" />
                            {(
                              [
                                { val: 'left', Icon: AlignLeft, title: 'Căn trái chữ' },
                                { val: 'center', Icon: AlignCenter, title: 'Căn giữa chữ' },
                                { val: 'right', Icon: AlignRight, title: 'Căn phải chữ' },
                              ] as const
                            ).map(({ val, Icon, title }) => (
                              <button
                                key={val}
                                type="button"
                                title={title}
                                aria-label={title}
                                onClick={() =>
                                  updateElement(selectedElement.id, { textAlign: val })
                                }
                                className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                                  (selectedElement.textAlign || 'center') === val
                                    ? 'bg-[#D4A359]/25 text-[#E8C587]'
                                    : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </button>
                            ))}
                          </>
                        )}
                      </div>
                    </>
                  )}

                  {/* ICON CONTEXTUAL TOOLS */}
                  {selectedElement.kind === 'icon' && (
                    <>
                      <button
                        type="button"
                        title="Màu biểu tượng"
                        aria-label="Màu biểu tượng"
                        onClick={(e) => toggleCtxPopover('icon_color', e)}
                        className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 transition-colors ${
                          ctxPopover?.id === 'icon_color'
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                        }`}
                      >
                        <Palette className="w-3.5 h-3.5" />
                        <span
                          className="absolute bottom-1 right-1 w-2 h-2 rounded-full border border-[#0B0C0E]"
                          style={{ backgroundColor: selectedElement.color || '#D4A359' }}
                        />
                      </button>
                      <button
                        type="button"
                        title="Cỡ biểu tượng"
                        aria-label="Cỡ biểu tượng"
                        onClick={(e) => toggleCtxPopover('icon_size', e)}
                        className={`h-8 px-2 rounded-lg border flex items-center gap-1 text-[11px] font-mono-tabular cursor-pointer shrink-0 transition-colors ${
                          ctxPopover?.id === 'icon_size'
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                        }`}
                      >
                        <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>{selectedElement.fontSize ?? 42}px</span>
                      </button>
                    </>
                  )}

                  {/* IMAGE CONTEXTUAL TOOLS */}
                  {selectedElement.kind === 'image' && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => elementImgInputRef.current?.click()}
                        disabled={uploadingElementImg}
                        title="Thay ảnh mới"
                        className="h-8 px-2.5 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingElementImg ? 'Đang tải...' : 'Đổi ảnh'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          updateElement(selectedElement.id, {
                            objectFit: selectedElement.objectFit === 'cover' ? 'contain' : 'cover',
                          })
                        }
                        title="Chuyển chế độ vừa khung (Contain / Cover)"
                        className="h-8 px-2 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[11px] text-[#E5E7EB] cursor-pointer whitespace-nowrap"
                      >
                        {selectedElement.objectFit === 'cover' ? 'Phủ khung' : 'Giữ tỷ lệ'}
                      </button>
                    </div>
                  )}

                  {/* SHAPE STYLE CHIPS */}
                  {selectedElement.kind === 'shape' && (
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                      {(
                        [
                          { id: 'glass_card', label: 'Kính mờ' },
                          { id: 'rounded', label: 'Bo góc' },
                          { id: 'rect', label: 'Vuông' },
                          { id: 'circle', label: 'Tròn' },
                          { id: 'line', label: 'Thanh' },
                        ] as Array<{ id: SplashShapeStyle; label: string }>
                      ).map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() =>
                            updateElement(selectedElement.id, { shapeStyle: st.id })
                          }
                          className={`h-7 px-2 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                            selectedElement.shapeStyle === st.id
                              ? 'bg-[#D4A359]/25 text-[#E8C587] font-semibold'
                              : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* UNIVERSAL 4 ICON-ONLY STYLE TRIGGERS: BG · BORDER · RADIUS · OPACITY */}
                  <div
                    className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0"
                    role="group"
                    aria-label="Tùy chỉnh nhanh màu nền, màu viền, bo góc và Opacity"
                  >
                    <button
                      type="button"
                      title={
                        selectedElement.kind === 'progress'
                          ? 'Màu thanh đếm ngược'
                          : 'Chọn nhanh màu nền'
                      }
                      aria-label="Màu nền"
                      onClick={(e) => toggleCtxPopover('bg_color', e)}
                      className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                        ctxPopover?.id === 'bg_color'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      <PaintBucket className="w-3.5 h-3.5" />
                      <span
                        className="absolute bottom-1 right-1 w-2 h-2 rounded-full border border-white/40"
                        style={{
                          backgroundColor:
                            (selectedElement.bgOpacity ?? 0) > 0.01 ||
                            selectedElement.kind === 'progress'
                              ? selectedElement.bgColor || draft.accentColor
                              : 'transparent',
                        }}
                      />
                    </button>

                    {selectedElement.kind !== 'progress' && (
                      <>
                        <button
                          type="button"
                          title="Màu viền & độ dày viền"
                          aria-label="Màu viền"
                          onClick={(e) => toggleCtxPopover('border_style', e)}
                          className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            ctxPopover?.id === 'border_style'
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                          }`}
                        >
                          <Frame className="w-3.5 h-3.5" />
                          <span
                            className="absolute bottom-1 right-1 w-2 h-2 rounded-full border-2"
                            style={{
                              borderColor:
                                (selectedElement.borderWidth ?? 0) > 0
                                  ? selectedElement.borderColor || '#D4A359'
                                  : '#6B7280',
                              backgroundColor: '#0B0C0E',
                            }}
                          />
                        </button>

                        <button
                          type="button"
                          title={`Bo góc (${selectedElement.borderRadius ?? 12}px)`}
                          aria-label="Bo góc"
                          onClick={(e) => toggleCtxPopover('corner_radius', e)}
                          className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                            ctxPopover?.id === 'corner_radius'
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                          }`}
                        >
                          <Squircle className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      title={`Độ rõ Opacity (${Math.round(selectedElement.opacity * 100)}%)`}
                      aria-label="Độ rõ Opacity"
                      onClick={(e) => toggleCtxPopover('opacity', e)}
                      className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                        ctxPopover?.id === 'opacity'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB] hover:text-white'
                      }`}
                    >
                      <CircleDashed
                        className="w-3.5 h-3.5"
                        style={{ opacity: Math.max(0.35, selectedElement.opacity) }}
                      />
                    </button>
                  </div>
                </>
              ) : (
                <span className="text-[11px] text-[#9CA3AF] truncate">
                  Nhấp vào đối tượng trên khung hoặc chọn một lớp ở bảng Layer bên phải để tùy chỉnh nhanh.
                </span>
              )}
            </div>

            {/* TIER 1 POPOVERS */}
            {ctxPopover && selectedElement && ctxPopover.id !== 'rotate' && (
              <div
                style={{ left: `${ctxPopover.left}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full mt-1.5 z-50 w-[236px] rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2"
              >
                {ctxPopover.id === 'text_size' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {selectedElement.fontSize ?? 28}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={120}
                      step={1}
                      value={selectedElement.fontSize ?? 28}
                      onChange={(e) =>
                        updateElement(
                          selectedElement.id,
                          { fontSize: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {[16, 28, 42, 64].map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          onClick={() => updateElement(selectedElement.id, { fontSize: sz })}
                          className={`py-1 rounded border text-[10.5px] font-mono-tabular cursor-pointer ${
                            selectedElement.fontSize === sz
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB]'
                          }`}
                        >
                          {sz}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'text_color' && (
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {QUICK_BRAND_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          title={hex}
                          onClick={() => updateElement(selectedElement.id, { color: hex })}
                          style={{ backgroundColor: hex }}
                          className={`w-5 h-5 rounded-md border cursor-pointer ${
                            (selectedElement.color || '#F5F5F7').toLowerCase() === hex.toLowerCase()
                              ? 'border-white ring-1 ring-[#D4A359]'
                              : 'border-white/25'
                          }`}
                        />
                      ))}
                    </div>
                    <input
                      type="color"
                      value={selectedElement.color || '#F5F5F7'}
                      onChange={(e) =>
                        updateElement(selectedElement.id, { color: e.target.value }, false)
                      }
                      className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                    />
                  </div>
                )}

                {ctxPopover.id === 'icon_color' && (
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {QUICK_BRAND_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => updateElement(selectedElement.id, { color: hex })}
                          style={{ backgroundColor: hex }}
                          className="w-5 h-5 rounded-md border border-white/25 cursor-pointer"
                        />
                      ))}
                    </div>
                    <input
                      type="color"
                      value={selectedElement.color || '#D4A359'}
                      onChange={(e) =>
                        updateElement(selectedElement.id, { color: e.target.value }, false)
                      }
                      className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                    />
                  </div>
                )}

                {ctxPopover.id === 'icon_size' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {selectedElement.fontSize ?? 42}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={16}
                      max={110}
                      value={selectedElement.fontSize ?? 42}
                      onChange={(e) =>
                        updateElement(
                          selectedElement.id,
                          { fontSize: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </>
                )}

                {ctxPopover.id === 'bg_color' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {selectedElement.kind !== 'progress' && (
                          <button
                            type="button"
                            title="Không nền"
                            onClick={() =>
                              updateElement(selectedElement.id, { bgOpacity: 0 })
                            }
                            className={`w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer ${
                              (selectedElement.bgOpacity ?? 0) <= 0.01
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#0B0C0E] border-white/25 text-[#9CA3AF]'
                            }`}
                          >
                            <Ban className="w-3 h-3" />
                          </button>
                        )}
                        {QUICK_BRAND_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              updateElement(selectedElement.id, {
                                bgColor: hex,
                                bgOpacity:
                                  (selectedElement.bgOpacity ?? 0) <= 0.02
                                    ? 0.85
                                    : selectedElement.bgOpacity,
                              })
                            }
                            style={{ backgroundColor: hex }}
                            className="w-5 h-5 rounded-md border border-white/25 cursor-pointer"
                          />
                        ))}
                      </div>
                      <input
                        type="color"
                        value={selectedElement.bgColor || '#14161B'}
                        onChange={(e) =>
                          updateElement(
                            selectedElement.id,
                            {
                              bgColor: e.target.value,
                              bgOpacity:
                                (selectedElement.bgOpacity ?? 0) <= 0.02
                                  ? 0.85
                                  : selectedElement.bgOpacity,
                            },
                            false
                          )
                        }
                        className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                      />
                    </div>
                    {selectedElement.kind !== 'progress' && (
                      <div className="pt-1 border-t border-white/10 space-y-1">
                        <div className="flex items-center justify-between text-[10.5px] font-mono-tabular">
                          <span className="text-[#9CA3AF]">Độ mờ nền</span>
                          <span className="text-[#D4A359] font-semibold">
                            {Math.round((selectedElement.bgOpacity ?? 0) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={selectedElement.bgOpacity ?? 0}
                          onChange={(e) =>
                            updateElement(
                              selectedElement.id,
                              { bgOpacity: parseFloat(e.target.value) },
                              false
                            )
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    )}
                  </div>
                )}

                {ctxPopover.id === 'border_style' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-1.5">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          title="Tắt viền"
                          onClick={() =>
                            updateElement(selectedElement.id, { borderWidth: 0 })
                          }
                          className={`w-5 h-5 rounded-md border flex items-center justify-center cursor-pointer ${
                            (selectedElement.borderWidth ?? 0) === 0
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#0B0C0E] border-white/25 text-[#9CA3AF]'
                          }`}
                        >
                          <Ban className="w-3 h-3" />
                        </button>
                        {QUICK_BRAND_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              updateElement(selectedElement.id, {
                                borderColor: hex,
                                borderWidth:
                                  (selectedElement.borderWidth ?? 0) === 0
                                    ? 2
                                    : selectedElement.borderWidth,
                              })
                            }
                            style={{ backgroundColor: hex }}
                            className="w-5 h-5 rounded-md border border-white/25 cursor-pointer"
                          />
                        ))}
                      </div>
                      <input
                        type="color"
                        value={selectedElement.borderColor || '#FFFFFF'}
                        onChange={(e) =>
                          updateElement(
                            selectedElement.id,
                            {
                              borderColor: e.target.value,
                              borderWidth:
                                (selectedElement.borderWidth ?? 0) === 0
                                  ? 2
                                  : selectedElement.borderWidth,
                            },
                            false
                          )
                        }
                        className="w-7 h-6 bg-transparent border-0 cursor-pointer shrink-0"
                      />
                    </div>
                    <div className="space-y-1 pt-1 border-t border-white/10">
                      <div className="flex items-center justify-between text-[10.5px] font-mono-tabular">
                        <Frame className="w-3 h-3 text-[#D4A359]" />
                        <span className="text-[#D4A359] font-semibold">
                          {selectedElement.borderWidth ?? 0}px
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={8}
                        step={1}
                        value={selectedElement.borderWidth ?? 0}
                        onChange={(e) =>
                          updateElement(
                            selectedElement.id,
                            { borderWidth: Number(e.target.value) },
                            false
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>
                )}

                {ctxPopover.id === 'corner_radius' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <Squircle className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {selectedElement.borderRadius ?? 12}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={64}
                      step={1}
                      value={selectedElement.borderRadius ?? 12}
                      onChange={(e) =>
                        updateElement(
                          selectedElement.id,
                          { borderRadius: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                    <div className="grid grid-cols-4 gap-1">
                      {[0, 12, 24, 48].map((rVal) => (
                        <button
                          key={rVal}
                          type="button"
                          onClick={() =>
                            updateElement(selectedElement.id, { borderRadius: rVal })
                          }
                          className={`py-1 rounded border text-[10.5px] font-mono-tabular cursor-pointer ${
                            (selectedElement.borderRadius ?? 12) === rVal
                              ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB]'
                          }`}
                        >
                          {rVal}
                        </button>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'opacity' && (
                  <>
                    <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                      <CircleDashed className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-[#D4A359] font-semibold">
                        {Math.round(selectedElement.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={100}
                      step={5}
                      value={Math.round(selectedElement.opacity * 100)}
                      onChange={(e) =>
                        updateElement(
                          selectedElement.id,
                          { opacity: Number(e.target.value) / 100 },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </>
                )}
              </div>
            )}
          </div>

          {/* TIER 2: ALIGNMENT, SCALE, ROTATE, THEMED ICON PICKER + 3 SCREEN PREVIEW BUTTONS */}
          <div
            ref={tier2ToolbarRef}
            className="relative z-20 border-b border-white/10 bg-[#101216] shrink-0"
          >
            <div className="px-3 py-1 flex items-center justify-between gap-2 overflow-x-auto no-scrollbar min-h-[38px]">
              <div className="flex items-center gap-1.5 shrink-0">
                {/* 6-Way Canvas Alignment */}
                <div
                  className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10"
                  role="group"
                  aria-label="Căn vị trí đối tượng"
                >
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => selectedElement && updateElement(selectedElement.id, { x: 18 })}
                    title="Đặt sang trái"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <AlignStartVertical className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => selectedElement && updateElement(selectedElement.id, { x: 50 })}
                    title="Căn giữa ngang"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <AlignCenterVertical className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => selectedElement && updateElement(selectedElement.id, { x: 82 })}
                    title="Đặt sang phải"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <AlignEndVertical className="w-3.5 h-3.5" />
                  </button>

                  <div className="h-4 w-px bg-white/10 mx-0.5" />

                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => selectedElement && updateElement(selectedElement.id, { y: 18 })}
                    title="Đặt lên trên"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <AlignStartHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => selectedElement && updateElement(selectedElement.id, { y: 50 })}
                    title="Căn giữa dọc"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <AlignCenterHorizontal className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => selectedElement && updateElement(selectedElement.id, { y: 82 })}
                    title="Đặt xuống dưới"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <AlignEndHorizontal className="w-3.5 h-3.5" />
                  </button>
                </div>

                {selectedElement && (
                  <button
                    type="button"
                    onClick={() => duplicateElement(selectedElement.id)}
                    title="Nhân bản đối tượng"
                    className="w-8 h-8 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                )}

                {/* Scale (- / +) */}
                <div
                  className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0"
                  role="group"
                  aria-label="Phóng to / Thu nhỏ"
                >
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => scaleSelectedObject(-1)}
                    title="Thu nhỏ"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="px-0.5 text-[#D4A359] flex items-center justify-center">
                    <Scaling className="w-3.5 h-3.5" />
                  </span>
                  <button
                    type="button"
                    disabled={!selectedElement || selectedElement.locked}
                    onClick={() => scaleSelectedObject(1)}
                    title="Phóng to"
                    className="w-7 h-7 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                {/* Icon-only Rotate */}
                <button
                  type="button"
                  disabled={!selectedElement || selectedElement.locked}
                  onClick={(e) => toggleCtxPopover('rotate', e)}
                  title={`Xoay đối tượng (${Math.round(selectedElement?.rotation ?? 0)}°)`}
                  aria-label="Xoay đối tượng"
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 disabled:opacity-30 ${
                    ctxPopover?.id === 'rotate' || Math.abs(selectedElement?.rotation ?? 0) > 0
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                  }`}
                >
                  <RotateCw className="w-3.5 h-3.5" />
                </button>

                {/* Icon-only Themed Brand Icon Picker */}
                <button
                  type="button"
                  onClick={toggleThemedIconPopover}
                  title="Chèn Icon theo chủ đề (Office, Home, Business, Brand)"
                  aria-label="Chèn Icon theo chủ đề"
                  className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 ${
                    iconPopoverLeft !== null
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                      : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                  }`}
                >
                  <Shapes className="w-3.5 h-3.5" />
                </button>

                {previewDevice !== 'desktop' &&
                  Boolean(draft.deviceOverrides?.[previewDevice]) && (
                    <button
                      type="button"
                      onClick={() => {
                        updateDraftWithHistory((prev) => {
                          const nextOv = { ...(prev.deviceOverrides ?? {}) };
                          delete nextOv[previewDevice];
                          return {
                            ...prev,
                            deviceOverrides:
                              Object.keys(nextOv).length > 0 ? nextOv : undefined,
                          };
                        });
                      }}
                      title="Đặt lại bố cục thiết bị này về mặc định"
                      className="min-h-[28px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10.5px] text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Đặt lại {previewDevice === 'mobile' ? '9:16' : '4:3'}</span>
                    </button>
                  )}

                {selectedElement && (
                  <button
                    type="button"
                    disabled={selectedElement.locked}
                    onClick={() => deleteElement(selectedElement.id)}
                    title="Xóa đối tượng (Delete)"
                    className="w-8 h-8 rounded-lg bg-red-500/15 hover:bg-red-500/25 disabled:opacity-30 border border-red-500/20 text-red-300 flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* RIGHT SIDE OF TIER 2: 3 SCREEN-SIZE PREVIEW BUTTONS */}
              <div
                className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0"
                role="group"
                aria-label="Xem trước trên 3 kích thước màn hình"
              >
                <button
                  type="button"
                  onClick={() => switchPreviewDevice('desktop')}
                  title="Xem giao diện Desktop 16:9"
                  className={`min-h-[26px] px-2 rounded text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    previewDevice === 'desktop'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Monitor className="w-3 h-3" />
                  <span>Desktop</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchPreviewDevice('tablet')}
                  title="Xem giao diện Tablet 4:3"
                  className={`min-h-[26px] px-2 rounded text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    previewDevice === 'tablet'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Tablet className="w-3 h-3" />
                  <span>Tablet</span>
                </button>
                <button
                  type="button"
                  onClick={() => switchPreviewDevice('mobile')}
                  title="Xem giao diện Mobile 9:16"
                  className={`min-h-[26px] px-2 rounded text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                    previewDevice === 'mobile'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Smartphone className="w-3 h-3" />
                  <span>Mobile</span>
                </button>
              </div>
            </div>

            {/* Rotate Popover */}
            {ctxPopover?.id === 'rotate' && selectedElement && (
              <div
                style={{ left: `${ctxPopover.left}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full mt-1.5 z-50 w-[236px] rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between text-[11px] font-mono-tabular">
                  <RotateCw className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span className="text-[#D4A359] font-semibold">
                    {Math.round(selectedElement.rotation ?? 0)}°
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={Math.round(selectedElement.rotation ?? 0)}
                  onChange={(e) =>
                    updateElement(
                      selectedElement.id,
                      { rotation: Number(e.target.value) },
                      false
                    )
                  }
                  className="studio-slider w-full"
                />
                <div className="grid grid-cols-5 gap-1">
                  {[-90, -15, 0, 15, 90].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() =>
                        updateElement(selectedElement.id, { rotation: deg })
                      }
                      className={`py-1 rounded border text-[10px] font-mono-tabular cursor-pointer ${
                        Math.round(selectedElement.rotation ?? 0) === deg
                          ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                          : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      {deg}°
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Themed Icon Picker Popover */}
            {iconPopoverLeft !== null && (
              <div
                style={{ left: `${iconPopoverLeft}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full mt-1.5 z-50 w-[324px] rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                    <Shapes className="w-3.5 h-3.5 text-[#D4A359]" />
                    Chèn Icon theo chủ đề
                  </span>
                  <button
                    type="button"
                    onClick={() => setIconPopoverLeft(null)}
                    className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setIconCategory(cat.id)}
                      className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                        iconCategory === cat.id
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-6 gap-1.5 max-h-[200px] overflow-y-auto pr-0.5">
                  {filteredBrandIcons.map((opt) => {
                    const isActive =
                      selectedElement?.kind === 'icon' &&
                      selectedElement.iconId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectIconQuick(opt.id)}
                        title={opt.label}
                        className={`min-h-[38px] rounded-lg border flex items-center justify-center cursor-pointer ${
                          isActive
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#0B0C0E] hover:bg-[#1B1E25] border-white/10 text-[#D1D5DB]'
                        }`}
                      >
                        {renderSplashVectorIcon(opt.id, 'w-4 h-4')}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* TIER 3: INLINE TEXT CONTENT BAR (WHEN TEXT / PROGRESS / BUTTON LAYER SELECTED) */}
          {isTextLikeSelected && selectedElement && (
            <div className="px-3 py-1.5 border-b border-white/10 bg-[#0F1116] flex items-center gap-2 shrink-0">
              <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
              <div className="flex-1 min-w-0 relative flex items-center">
                <textarea
                  rows={(selectedElement.text || '').includes('\n') ? 2 : 1}
                  value={selectedElement.text || ''}
                  onChange={(e) => {
                    const shouldRecord = contentBarUndoIdRef.current !== selectedElement.id;
                    if (shouldRecord) contentBarUndoIdRef.current = selectedElement.id;
                    updateElement(
                      selectedElement.id,
                      { text: e.target.value },
                      shouldRecord
                    );
                  }}
                  onBlur={() => {
                    contentBarUndoIdRef.current = null;
                  }}
                  placeholder="Nhập nội dung chữ trực tiếp..."
                  aria-label="Nội dung chữ của lớp đang chọn"
                  className="w-full min-h-[30px] px-2.5 py-1 pr-7 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7] select-text resize-none leading-snug"
                />
                {(selectedElement.text || '').length > 0 && (
                  <button
                    type="button"
                    title="Xóa nhanh nội dung"
                    onClick={() => {
                      contentBarUndoIdRef.current = null;
                      updateElement(selectedElement.id, { text: '' }, true);
                    }}
                    className="absolute right-1.5 w-5 h-5 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CENTER ARTBOARD STAGE */}
          <div
            ref={stageViewportRef}
            onPointerDown={(e) => {
              if (e.target === stageViewportRef.current) {
                setShowCanvasHandles(false);
                setSelectedId(null);
                setEditingId(null);
                setQuickAddTray('none');
              }
            }}
            className="flex-1 min-h-0 flex items-center justify-center p-3 overflow-hidden relative"
          >
            <div
              key={previewDevice}
              style={{
                width: `${fittedStageBox.width}px`,
                height: `${fittedStageBox.height}px`,
              }}
              className="relative rounded-xl overflow-hidden border border-white/20 shadow-2xl shrink-0"
            >
              <StartupSplashOverlay
                key={previewDevice}
                config={draft}
                brandAssets={brandAssets}
                deviceMode={previewDevice}
                embedded
                interactive
                showSelectionHandles={showCanvasHandles}
                selectedElementId={selectedId}
                editingElementId={editingId}
                snapGuides={snapGuides}
                onSelectElement={(id) => {
                  setSelectedId(id);
                  setShowCanvasHandles(Boolean(id));
                  if (id) setRightTab('design');
                  else setEditingId(null);
                }}
                onStartInlineEdit={(id) => setEditingId(id)}
                onCommitInlineEdit={(id, nextText) => {
                  updateElement(id, { text: nextText }, true);
                  setEditingId(null);
                }}
                onCancelInlineEdit={() => setEditingId(null)}
                onElementPointerDown={handleElementPointerDown}
                onStageRef={(el) => {
                  stageElRef.current = el;
                }}
                onComplete={() => {}}
              />
            </div>

            {/* POPOVER TRAY FOR QUICK ADD */}
            {quickAddTray !== 'none' && (
              <div className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-auto sm:w-[440px] max-w-[calc(100%-24px)] z-50 rounded-xl bg-[#14161B]/95 backdrop-blur-md border border-white/15 shadow-2xl p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#E8C587]">
                    {quickAddTray === 'icons'
                      ? 'Chọn Biểu tượng chèn vào Màn hình Mở đầu'
                      : quickAddTray === 'images'
                      ? 'Chèn Image vào thiết kế'
                      : 'Chọn Bố cục dựng nhanh'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setQuickAddTray('none')}
                    className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {quickAddTray === 'icons' && (
                  <div className="space-y-2">
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setIconCategory(cat.id)}
                          className={`min-h-[26px] px-2.5 rounded-md text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                            iconCategory === cat.id
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-6 gap-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                      {filteredBrandIcons.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectIconQuick(opt.id)}
                          title={opt.label}
                          className="min-h-[38px] rounded-lg border bg-[#0B0C0E] hover:bg-[#1B1E25] border-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          {renderSplashVectorIcon(opt.id, 'w-4 h-4')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {quickAddTray === 'images' && (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={uploadingElementImg}
                      onClick={() => elementImgInputRef.current?.click()}
                      className="w-full min-h-[36px] px-3 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-xs font-semibold text-[#E8C587] flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>
                        {uploadingElementImg
                          ? 'Đang tải ảnh...'
                          : 'Tải ảnh từ máy tính (PNG, JPG, WebP, SVG)'}
                      </span>
                    </button>

                    <div className="grid grid-cols-4 gap-1.5 max-h-[180px] overflow-y-auto pr-0.5">
                      {imageAssets.map((asset) => (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() =>
                            addElement('image', {
                              name: asset.name,
                              brandAssetId: asset.id,
                            })
                          }
                          title={asset.name}
                          className="aspect-square rounded-lg border border-white/10 hover:border-[#D4A359] p-1 bg-[#0B0C0E] flex items-center justify-center overflow-hidden cursor-pointer"
                        >
                          <img
                            src={asset.objectUrl}
                            alt={asset.name}
                            className="w-full h-full object-contain pointer-events-none"
                          />
                        </button>
                      ))}
                      {imageAssets.length === 0 && (
                        <div className="col-span-4 py-4 text-center text-[11px] text-[#9CA3AF] rounded-lg border border-dashed border-white/10">
                          Chưa có ảnh trong Kho Assets. Bấm nút tải ảnh phía trên để thêm mới.
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {quickAddTray === 'presets' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'hero_center', label: 'Hero Giữa' },
                        { id: 'glass_card', label: 'Thẻ Nổi' },
                        { id: 'editorial_left', label: 'Lề Trái' },
                        { id: 'blank', label: 'Trang Trắng' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset.id)}
                        className="min-h-[38px] px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[11px] font-medium text-[#E5E7EB] text-left cursor-pointer"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* BOTTOM QUICK-ADD OBJECTS BAR */}
          <div className="px-3 py-2 border-t border-white/10 bg-[#101216] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => addElement('text')}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm chữ</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((prev) => (prev === 'images' ? 'none' : 'images'))
                }
                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'images'
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#F5F5F7]'
                }`}
              >
                <ImageIcon
                  className={`w-3.5 h-3.5 ${
                    quickAddTray === 'images' ? 'text-[#0B0C0E]' : 'text-[#D4A359]'
                  }`}
                />
                <span>Image</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((prev) => (prev === 'icons' ? 'none' : 'icons'))
                }
                className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'icons'
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#F5F5F7]'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Biểu tượng</span>
              </button>

              <button
                type="button"
                onClick={() => addElement('shape', { shapeStyle: 'glass_card' })}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3.5 h-3.5 text-emerald-300" />
                <span>Thẻ nền</span>
              </button>

              <button
                type="button"
                onClick={() => addElement('shape', { shapeStyle: 'line' })}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Minus className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Thanh màu</span>
              </button>

              <button
                type="button"
                onClick={() => addElement('shape', { shapeStyle: 'circle' })}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Circle className="w-3.5 h-3.5 text-amber-300" />
                <span>Hình tròn</span>
              </button>

              <button
                type="button"
                onClick={() => addElement('progress')}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Timer className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Đếm ngược</span>
              </button>

              <button
                type="button"
                onClick={() => addElement('skip_button')}
                className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <MousePointerClick className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Nút vào</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                setQuickAddTray((prev) => (prev === 'presets' ? 'none' : 'presets'))
              }
              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                quickAddTray === 'presets'
                  ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                  : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/15 text-[#E8C587]'
              }`}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Bố cục mẫu</span>
            </button>
          </div>
        </section>

        {/* RIGHT SIDE: LAYER STACK + PROPERTIES / BACKGROUND & TIMING */}
        <aside className="flex-1 md:flex-initial w-full md:w-[390px] lg:w-[440px] xl:w-[475px] min-h-0 shrink-0 bg-[#14161B] border-t md:border-t-0 md:border-l border-white/10 flex flex-col overflow-hidden">
          <div className="grid grid-cols-2 border-b border-white/10 shrink-0 bg-[#111317]">
            <button
              type="button"
              onClick={() => setRightTab('design')}
              className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                rightTab === 'design'
                  ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Layer &amp; Thuộc tính</span>
            </button>
            <button
              type="button"
              onClick={() => setRightTab('settings')}
              className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                rightTab === 'settings'
                  ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Nền &amp; Thời gian</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {rightTab === 'design' ? (
              <div className="flex flex-col divide-y divide-white/10">
                {/* 1. VISUAL LAYER STACK */}
                <div className="p-3 space-y-2 bg-[#12141A]">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Layers className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                      <span className="text-xs font-display font-bold text-[#F5F5F7] whitespace-nowrap">
                        Layer
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                        · {elements.length} lớp
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10">
                        <button
                          type="button"
                          disabled={!selectedElement || !canMoveUp}
                          onClick={() =>
                            selectedElement && reorderElement(selectedElement.id, 'front')
                          }
                          title="Đưa lên lớp trên cùng"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUpToLine className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!selectedElement || !canMoveUp}
                          onClick={() =>
                            selectedElement && reorderElement(selectedElement.id, 'up')
                          }
                          title="Đưa lên 1 lớp"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!selectedElement || !canMoveDown}
                          onClick={() =>
                            selectedElement && reorderElement(selectedElement.id, 'down')
                          }
                          title="Đưa xuống 1 lớp"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!selectedElement || !canMoveDown}
                          onClick={() =>
                            selectedElement && reorderElement(selectedElement.id, 'back')
                          }
                          title="Đưa xuống lớp dưới cùng"
                          className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDownToLine className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <button
                        type="button"
                        onClick={() => addElement('text')}
                        className="min-h-[26px] px-2 rounded-md bg-[#D4A359]/18 hover:bg-[#D4A359]/28 border border-[#D4A359]/45 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Thêm lớp</span>
                      </button>
                    </div>
                  </div>

                  {elements.length === 0 ? (
                    <div className="p-3 rounded-lg bg-[#0B0C0E] border border-dashed border-white/10 text-center text-[11px] text-[#9CA3AF]">
                      Chưa có lớp nào. Dùng thanh thêm đối tượng bên dưới khung xem trước.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-[210px] overflow-y-auto pr-0.5">
                      {frontToBackElements.map((el) => {
                        const active = el.id === selectedId;
                        return (
                          <div
                            key={el.id}
                            onClick={() => {
                              setShowCanvasHandles(false);
                              setSelectedId(el.id);
                            }}
                            className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                              active
                                ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                            } ${!el.visible ? 'opacity-55' : ''}`}
                          >
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateElement(el.id, { visible: !el.visible });
                              }}
                              title={el.visible ? 'Ẩn lớp' : 'Hiện lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {el.visible ? (
                                <Eye className="w-3.5 h-3.5" />
                              ) : (
                                <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                updateElement(el.id, { locked: !el.locked });
                              }}
                              title={el.locked ? 'Mở khóa lớp' : 'Khóa lớp'}
                              className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
                            >
                              {el.locked ? (
                                <Lock className="w-3 h-3 text-amber-400" />
                              ) : (
                                <Unlock className="w-3 h-3 opacity-50" />
                              )}
                            </button>

                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] font-semibold truncate">
                                {el.text ? el.text : el.name}
                              </div>
                              <div className="text-[10px] text-[#9CA3AF] font-mono-tabular truncate">
                                {getElementKindLabel(el.kind)} · {Math.round(el.x)}%,{Math.round(el.y)}%
                              </div>
                            </div>

                            <button
                              type="button"
                              disabled={el.locked}
                              onClick={(e) => {
                                e.stopPropagation();
                                deleteElement(el.id);
                              }}
                              title="Xóa lớp"
                              className="p-1 rounded hover:bg-red-500/20 disabled:opacity-30 text-red-300 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* 2. SELECTED ELEMENT PROPERTIES */}
                <div className="p-3.5 space-y-3.5">
                  {selectedElement ? (
                    <>
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={selectedElement.name}
                          onChange={(e) =>
                            updateElement(selectedElement.id, { name: e.target.value })
                          }
                          aria-label="Tên lớp"
                          className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-semibold text-[#F5F5F7]"
                        />
                        <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF] shrink-0">
                          {getElementKindLabel(selectedElement.kind)}
                        </span>
                      </div>

                      {isTextLikeSelected && (
                        <div className="space-y-2.5 pt-2 border-t border-white/10">
                          {selectedElement.kind === 'text' && (
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                                  <span>Giãn chữ</span>
                                  <span className="font-mono-tabular text-[#D4A359]">
                                    {selectedElement.letterSpacing ?? 0}px
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={-2}
                                  max={14}
                                  step={0.5}
                                  value={selectedElement.letterSpacing ?? 0}
                                  onChange={(e) =>
                                    updateElement(selectedElement.id, {
                                      letterSpacing: parseFloat(e.target.value),
                                    })
                                  }
                                  className="studio-slider w-full"
                                />
                              </div>
                              <div>
                                <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                                  <span>Giãn dòng</span>
                                  <span className="font-mono-tabular text-[#D4A359]">
                                    {(selectedElement.lineHeight ?? 1.25).toFixed(2)}
                                  </span>
                                </div>
                                <input
                                  type="range"
                                  min={0.9}
                                  max={2.2}
                                  step={0.05}
                                  value={selectedElement.lineHeight ?? 1.25}
                                  onChange={(e) =>
                                    updateElement(selectedElement.id, {
                                      lineHeight: parseFloat(e.target.value),
                                    })
                                  }
                                  className="studio-slider w-full"
                                />
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={selectedElement.fontWeight || '600'}
                              onChange={(e) =>
                                updateElement(selectedElement.id, {
                                  fontWeight: e.target.value as SplashDesignElement['fontWeight'],
                                })
                              }
                              className="min-h-[34px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                            >
                              <option value="400">Thường (400)</option>
                              <option value="500">Vừa (500)</option>
                              <option value="600">Hơi đậm (600)</option>
                              <option value="700">Đậm (700)</option>
                              <option value="800">Rất đậm (800)</option>
                            </select>

                            <button
                              type="button"
                              onClick={() =>
                                updateElement(selectedElement.id, {
                                  shadow: !selectedElement.shadow,
                                })
                              }
                              className={`min-h-[34px] px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                                selectedElement.shadow
                                  ? 'bg-[#D4A359]/15 border-[#D4A359]/60 text-[#F5F5F7]'
                                  : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              Đổ bóng: {selectedElement.shadow ? 'Bật' : 'Tắt'}
                            </button>
                          </div>
                        </div>
                      )}

                      {selectedElement.kind === 'image' && (
                        <div className="space-y-2.5 pt-2 border-t border-white/10">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-[#9CA3AF]">
                              Nguồn ảnh ({imageAssets.length} trong Kho Assets)
                            </span>
                            <button
                              type="button"
                              onClick={() => elementImgInputRef.current?.click()}
                              className="min-h-[28px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer"
                            >
                              <Upload className="w-3 h-3" />
                              <span>Tải mới</span>
                            </button>
                          </div>

                          <select
                            value={selectedElement.brandAssetId || ''}
                            onChange={(e) =>
                              updateElement(selectedElement.id, {
                                brandAssetId: e.target.value || undefined,
                              })
                            }
                            className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                          >
                            <option value="">-- Chọn ảnh từ Assets --</option>
                            {imageAssets.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.name} ({a.width}×{a.height})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}

                      {selectedElement.kind !== 'progress' && (
                        <div className="space-y-2 pt-2 border-t border-white/10">
                          <div className="flex items-center justify-between text-[11px] text-[#9CA3AF]">
                            <span>Hiệu ứng kính mờ (Blur)</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {selectedElement.blurPx ?? 0}px
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={24}
                            value={selectedElement.blurPx ?? 0}
                            onChange={(e) =>
                              updateElement(selectedElement.id, {
                                blurPx: parseInt(e.target.value, 10),
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </div>
                      )}

                      {/* Position & Size Numeric Fine-Tune */}
                      <div className="space-y-2 pt-2 border-t border-white/10">
                        <div className="text-[11px] font-semibold text-[#E5E7EB]">
                          Vị trí &amp; Kích thước (%)
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">X (%)</span>
                            <input
                              type="number"
                              step={0.5}
                              min={0}
                              max={100}
                              value={selectedElement.x}
                              onChange={(e) =>
                                updateElement(selectedElement.id, {
                                  x: clamp(parseFloat(e.target.value) || 0, 0, 100),
                                })
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Y (%)</span>
                            <input
                              type="number"
                              step={0.5}
                              min={0}
                              max={100}
                              value={selectedElement.y}
                              onChange={(e) =>
                                updateElement(selectedElement.id, {
                                  y: clamp(parseFloat(e.target.value) || 0, 0, 100),
                                })
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                            <span className="text-[#9CA3AF]">Rộng (%)</span>
                            <input
                              type="number"
                              step={1}
                              min={2}
                              max={100}
                              value={selectedElement.widthPct}
                              onChange={(e) =>
                                updateElement(selectedElement.id, {
                                  widthPct: clamp(parseFloat(e.target.value) || 10, 2, 100),
                                })
                              }
                              className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                            />
                          </label>
                          {(selectedElement.kind === 'shape' ||
                            selectedElement.kind === 'image' ||
                            selectedElement.kind === 'icon') && (
                            <label className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px]">
                              <span className="text-[#9CA3AF]">Cao (%)</span>
                              <input
                                type="number"
                                step={1}
                                min={0.5}
                                max={100}
                                value={selectedElement.heightPct ?? 18}
                                onChange={(e) =>
                                  updateElement(selectedElement.id, {
                                    heightPct: clamp(parseFloat(e.target.value) || 10, 0.5, 100),
                                  })
                                }
                                className="w-14 bg-transparent text-right font-mono-tabular text-[#F5F5F7] focus:outline-none"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="p-4 rounded-xl bg-[#0B0C0E] border border-white/10 text-center space-y-2">
                      <p className="text-xs font-medium text-[#E5E7EB]">
                        Chưa chọn lớp nào
                      </p>
                      <p className="text-[11px] text-[#9CA3AF]">
                        Chọn một lớp trong danh sách phía trên hoặc nhấp trực tiếp trên màn hình xem trước.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* TAB 2: BACKGROUND MEDIA & TIMING */
              <div className="p-3.5 space-y-4">
                <div className="space-y-3 pb-4 border-b border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-display font-bold text-[#F5F5F7]">
                        Hiển thị lúc mở ứng dụng
                      </div>
                      <div className="text-[11px] text-[#9CA3AF]">
                        Xuất hiện trước khi vào màn hình chính
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateDraftWithHistory((p) => ({
                          ...p,
                          enabled: !p.enabled,
                        }))
                      }
                      className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap ${
                        draft.enabled
                          ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                          : 'bg-[#1B1E25] border-white/15 text-[#9CA3AF]'
                      }`}
                    >
                      {draft.enabled ? 'Đang bật' : 'Đang tắt'}
                    </button>
                  </div>

                  <div className="space-y-2 pt-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#E5E7EB] font-medium">
                        Thời gian xuất hiện
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={15}
                          step={0.5}
                          value={draft.durationSec}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value);
                            if (Number.isFinite(val)) {
                              setDraft((p) => ({
                                ...p,
                                durationSec: Math.min(15, Math.max(1, val)),
                              }));
                            }
                          }}
                          className="w-16 min-h-[30px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs font-mono-tabular text-[#D4A359] text-right"
                        />
                        <span className="text-xs text-[#9CA3AF]">giây</span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={15}
                      step={0.5}
                      value={draft.durationSec}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          durationSec: parseFloat(e.target.value),
                        }))
                      }
                      className="studio-slider w-full"
                    />
                    <div className="flex items-center gap-1.5">
                      {[2, 3.5, 5, 8, 10].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => setDraft((p) => ({ ...p, durationSec: sec }))}
                          className={`flex-1 min-h-[28px] rounded-lg text-[11px] font-mono-tabular font-medium cursor-pointer border ${
                            Math.abs(draft.durationSec - sec) < 0.05
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pb-4 border-b border-white/10">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-display font-bold text-[#F5F5F7]">
                      Ảnh hoặc Video nền toàn khung
                    </span>
                    <button
                      type="button"
                      disabled={uploadingBgMedia}
                      onClick={() => bgMediaInputRef.current?.click()}
                      className="min-h-[30px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{uploadingBgMedia ? 'Đang tải...' : 'Tải lên'}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#0B0C0E] border border-white/10">
                    {(
                      [
                        { id: 'none', label: 'Màu trơn', icon: null },
                        { id: 'image', label: 'Ảnh nền', icon: ImageIcon },
                        { id: 'video', label: 'Video nền', icon: Film },
                      ] as const
                    ).map((opt) => {
                      const Icon = opt.icon;
                      const active = draft.mediaKind === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setBgMediaKind(opt.id)}
                          className={`min-h-[32px] px-2 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer ${
                            active
                              ? 'bg-[#D4A359] text-[#0B0C0E]'
                              : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {Icon && <Icon className="w-3 h-3" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {draft.mediaKind !== 'none' && (
                    <div className="space-y-2.5">
                      <select
                        value={draft.mediaBrandAssetId || ''}
                        onChange={(e) =>
                          updateDraftWithHistory((p) => ({
                            ...p,
                            mediaBrandAssetId: e.target.value || undefined,
                          }))
                        }
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      >
                        <option value="">
                          -- Chọn {draft.mediaKind === 'video' ? 'video' : 'hình ảnh'} --
                        </option>
                        {filteredBgAssets.map((asset) => (
                          <option key={asset.id} value={asset.id}>
                            {asset.name} ({asset.width}×{asset.height})
                          </option>
                        ))}
                      </select>

                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={draft.mediaFit}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              mediaFit: e.target.value === 'contain' ? 'contain' : 'cover',
                            }))
                          }
                          className="min-h-[34px] px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                        >
                          <option value="cover">Phủ kín (Cover)</option>
                          <option value="contain">Giữ tỷ lệ</option>
                        </select>
                        <div>
                          <div className="flex items-center justify-between text-[10px] text-[#9CA3AF]">
                            <span>Độ sáng nền</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {Math.round(draft.mediaOpacity * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.05}
                            value={draft.mediaOpacity}
                            onChange={(e) =>
                              setDraft((p) => ({
                                ...p,
                                mediaOpacity: parseFloat(e.target.value),
                              }))
                            }
                            className="studio-slider w-full mt-1"
                          />
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                          <span>Lớp phủ tối (tăng độ nổi chữ)</span>
                          <span className="font-mono-tabular text-[#D4A359]">
                            {Math.round((draft.scrimOpacity ?? 0.55) * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={0.95}
                          step={0.05}
                          value={draft.scrimOpacity ?? 0.55}
                          onChange={(e) =>
                            setDraft((p) => ({
                              ...p,
                              scrimOpacity: parseFloat(e.target.value),
                            }))
                          }
                          className="studio-slider w-full"
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2.5">
                  <div className="text-xs font-display font-bold text-[#F5F5F7]">
                    Màu nền Canvas
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                      <input
                        type="color"
                        value={draft.bgColor}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, bgColor: e.target.value }))
                        }
                        className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="text-[10px] text-[#9CA3AF]">Màu đầu</span>
                    </label>
                    <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                      <input
                        type="color"
                        value={draft.bgColorEnd || draft.bgColor}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, bgColorEnd: e.target.value }))
                        }
                        className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="text-[10px] text-[#9CA3AF]">Gradient cuối</span>
                    </label>
                    <label className="flex flex-col items-center gap-1 p-1.5 rounded-lg bg-[#0B0C0E] border border-white/10 cursor-pointer">
                      <input
                        type="color"
                        value={draft.accentColor}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, accentColor: e.target.value }))
                        }
                        className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                      />
                      <span className="text-[10px] text-[#9CA3AF]">Màu nhấn</span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
