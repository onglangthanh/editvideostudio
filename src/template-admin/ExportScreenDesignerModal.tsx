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
  ArrowUp,
  ArrowUpToLine,
  Ban,
  Bold,
  CaseUpper,
  CheckCircle2,
  Circle,
  CircleDashed,
  Copy,
  Eye,
  EyeOff,
  Film,
  Frame,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  MessageSquare,
  Minus,
  Monitor,
  MousePointerClick,
  PaintBucket,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Save,
  Scaling,
  Shapes,
  Sliders,
  Smartphone,
  Sparkles,
  Square,
  Squircle,
  Tablet,
  Trash2,
  Type,
  Undo2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import {
  SplashHandleMode,
  renderSplashVectorIcon,
} from '../components/StartupSplashOverlay';
import {
  ExportScreenBody,
  ExportScreenBlockSelection,
} from '../export/ExportScreenBody';
import { ResolutionCapabilityInfo } from '../render-engine/mediaEncoder';
import {
  EXPORT_RESOLUTION_SPECS,
  ExportResolutionPreset,
} from '../render-engine/types';
import { LowerThirdIconId } from '../types/studio';
import {
  BrandAssetItem,
  DEFAULT_EXPORT_SCREEN_CONFIG,
  ExportScreenBlockId,
  ExportScreenConfig,
  ExportScreenSubView,
  ExportSetupBlockId,
  SplashDesignElement,
  SplashDeviceMode,
  SplashElementKind,
  SplashElementTransform,
  SplashShapeStyle,
  normalizeExportScreenConfig,
  resolveExportCustomElementsForDevice,
} from '../types/template';
import { createMediaAssetFromFile } from '../utils/mediaProbe';
import { clamp, generateId } from '../utils/timecode';
import { VisualFontPicker } from './VisualFontPicker';
import {
  LOWER_THIRD_ICON_CATEGORIES,
  LOWER_THIRD_ICON_OPTIONS,
  LowerThirdIconCategory,
} from './lowerThirdPresets';

interface ExportScreenDesignerPanelProps {
  initialConfig: ExportScreenConfig;
  brandAssets: BrandAssetItem[];
  onSaveConfig: (config: ExportScreenConfig) => Promise<void>;
  onSaveBrandAsset?: (asset: BrandAssetItem) => Promise<void>;
  onNotify?: (kind: 'ok' | 'err', text: string) => void;
}

type RightTab = 'design' | 'theme';
type QuickAddTray = 'none' | 'images' | 'icons' | 'visibility';
type CtxPopoverId =
  | 'colors'
  | 'brand_asset'
  | 'progress_opts'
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
  snapshotBefore: ExportScreenConfig;
  didMutate: boolean;
}

type DragPayloadItem =
  | { kind: 'text' }
  | { kind: 'shape'; shapeStyle: SplashShapeStyle }
  | { kind: 'icon'; iconId: LowerThirdIconId; label: string }
  | { kind: 'brand_asset'; assetId: string; name: string };

const DRAG_DATA_MIME = 'application/x-export-design-item';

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

const BLOCK_LABELS: Record<
  ExportSetupBlockId,
  { title: string; desc: string }
> = {
  resolution_selector: {
    title: 'Khối chọn độ phân giải',
    desc: 'Thẻ 720p · 1080p · 4K, mô tả & huy hiệu chuẩn',
  },
  waiting_visual: {
    title: 'Khối màn hình chờ',
    desc: 'Logo thương hiệu, vòng xoay hoặc banner chờ',
  },
  progress_bar: {
    title: 'Thanh tiến trình & %',
    desc: 'Thanh % tiến độ, trạng thái & thời gian thực',
  },
  waiting_hint: {
    title: 'Dòng nhắc nhở',
    desc: 'Thông điệp hướng dẫn người dùng',
  },
};

const THEME_PRESETS: Array<{
  id: string;
  label: string;
  colors: Pick<
    ExportScreenConfig,
    'modalBgColor' | 'cardBgColor' | 'accentColor' | 'textColor' | 'mutedTextColor'
  >;
}> = [
  {
    id: 'gold',
    label: 'Vàng gỗ Thiện Linh',
    colors: {
      modalBgColor: '#14161B',
      cardBgColor: '#111317',
      accentColor: '#D4A359',
      textColor: '#F5F5F7',
      mutedTextColor: '#9CA3AF',
    },
  },
  {
    id: 'slate',
    label: 'Xanh công nghiệp',
    colors: {
      modalBgColor: '#0F172A',
      cardBgColor: '#1E293B',
      accentColor: '#38BDF8',
      textColor: '#F8FAFC',
      mutedTextColor: '#94A3B8',
    },
  },
  {
    id: 'emerald',
    label: 'Xanh ngọc tối giản',
    colors: {
      modalBgColor: '#111615',
      cardBgColor: '#18201E',
      accentColor: '#34D399',
      textColor: '#ECFDF5',
      mutedTextColor: '#9CA3AF',
    },
  },
  {
    id: 'light',
    label: 'Sáng thanh lịch',
    colors: {
      modalBgColor: '#F8FAFC',
      cardBgColor: '#FFFFFF',
      accentColor: '#B45309',
      textColor: '#0F172A',
      mutedTextColor: '#475569',
    },
  },
];

const DEVICE_FRAME_SPECS: Record<
  SplashDeviceMode,
  {
    label: string;
    baseWidth: number;
    frameClass: string;
    modalWrapClass: string;
    ratioHint: string;
  }
> = {
  desktop: {
    label: 'Desktop 16:9',
    baseWidth: 700,
    frameClass:
      'w-full min-h-[340px] rounded-xl border border-white/15 bg-[#050608] p-3 sm:p-4 flex flex-col items-center justify-center shadow-2xl shrink-0',
    modalWrapClass: 'w-full max-w-[490px]',
    ratioHint: 'Desktop 16:9',
  },
  tablet: {
    label: 'Tablet 4:3',
    baseWidth: 520,
    frameClass:
      'w-full min-h-[360px] rounded-2xl border-2 border-white/15 bg-[#050608] p-3 sm:p-4 flex flex-col items-center justify-center shadow-2xl shrink-0',
    modalWrapClass: 'w-full max-w-[430px]',
    ratioHint: 'Tablet 4:3',
  },
  mobile: {
    label: 'Mobile 9:16',
    baseWidth: 340,
    frameClass:
      'w-full min-h-[450px] rounded-[26px] border-2 border-white/20 bg-[#050608] pt-5 px-2 pb-2 flex flex-col justify-end shadow-2xl shrink-0',
    modalWrapClass: 'w-full',
    ratioHint: 'Mobile 9:16',
  },
};

function cloneExportConfig(cfg: ExportScreenConfig): ExportScreenConfig {
  const cloneOv = cfg.customDeviceOverrides
    ? {
        tablet: cfg.customDeviceOverrides.tablet
          ? Object.fromEntries(
              Object.entries(cfg.customDeviceOverrides.tablet).map(([k, v]) => [
                k,
                { ...v },
              ])
            )
          : undefined,
        mobile: cfg.customDeviceOverrides.mobile
          ? Object.fromEntries(
              Object.entries(cfg.customDeviceOverrides.mobile).map(([k, v]) => [
                k,
                { ...v },
              ])
            )
          : undefined,
      }
    : undefined;
  return {
    ...cfg,
    blockOrder: [...cfg.blockOrder],
    customElements: (cfg.customElements ?? []).map((el) => ({ ...el })),
    customDeviceOverrides: cloneOv,
  };
}

function getCustomElementKindLabel(kind: SplashElementKind): string {
  switch (kind) {
    case 'text':
      return 'Chữ';
    case 'image':
      return 'Image';
    case 'icon':
      return 'Biểu tượng';
    case 'shape':
      return 'Thẻ / Khối';
    default:
      return 'Đối tượng';
  }
}

export const ExportScreenDesignerPanel: React.FC<ExportScreenDesignerPanelProps> = ({
  initialConfig,
  brandAssets,
  onSaveConfig,
  onSaveBrandAsset,
  onNotify,
}) => {
  const [draft, setDraft] = useState<ExportScreenConfig>(() =>
    normalizeExportScreenConfig(initialConfig)
  );
  const [activeScreen, setActiveScreen] = useState<ExportScreenSubView>('setup');
  const [selectedBlock, setSelectedBlock] =
    useState<ExportScreenBlockSelection>('resolution_selector');
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
  const [editingElementId, setEditingElementId] = useState<string | null>(null);
  const [showCanvasHandles, setShowCanvasHandles] = useState(false);

  const [rightTab, setRightTab] = useState<RightTab>('design');
  const [previewDevice, setPreviewDevice] = useState<SplashDeviceMode>('desktop');
  const [previewResolution, setPreviewResolution] =
    useState<ExportResolutionPreset>('1080p');
  const [previewState, setPreviewState] = useState<'encoding' | 'done'>('encoding');
  const [previewPercent, setPreviewPercent] = useState<number>(64);
  const [quickAddTray, setQuickAddTray] = useState<QuickAddTray>('none');
  const [iconCategory, setIconCategory] = useState<LowerThirdIconCategory>('all');
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [dropHighlight, setDropHighlight] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });
  const [ctxPopover, setCtxPopover] = useState<{
    id: CtxPopoverId;
    left: number;
  } | null>(null);
  const [iconPopoverLeft, setIconPopoverLeft] = useState<number | null>(null);
  const [stageZoom, setStageZoom] = useState<'fit' | number>('fit');
  const [stageViewportSize, setStageViewportSize] = useState<{
    width: number;
    height: number;
  }>({ width: 760, height: 520 });
  const [naturalFrameSize, setNaturalFrameSize] = useState<{
    width: number;
    height: number;
  }>({ width: 700, height: 540 });

  const [undoStack, setUndoStack] = useState<ExportScreenConfig[]>([]);
  const [redoStack, setRedoStack] = useState<ExportScreenConfig[]>([]);

  const stageElRef = useRef<HTMLDivElement | null>(null);
  const stageViewportRef = useRef<HTMLDivElement | null>(null);
  const frameMeasureRef = useRef<HTMLDivElement | null>(null);
  const ctxToolbarRef = useRef<HTMLDivElement | null>(null);
  const elementImgInputRef = useRef<HTMLInputElement | null>(null);
  const dragRef = useRef<DragSession | null>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const previewDeviceRef = useRef(previewDevice);
  previewDeviceRef.current = previewDevice;
  const activeScreenRef = useRef(activeScreen);
  activeScreenRef.current = activeScreen;
  const contentBarUndoKeyRef = useRef<string | null>(null);

  useEffect(() => {
    setDraft(normalizeExportScreenConfig(initialConfig));
    setUndoStack([]);
    setRedoStack([]);
  }, [initialConfig]);

  const customElements = useMemo(
    () => resolveExportCustomElementsForDevice(draft, previewDevice),
    [draft, previewDevice]
  );

  const selectedElement = useMemo(
    () => customElements.find((el) => el.id === selectedElementId) ?? null,
    [customElements, selectedElementId]
  );

  const imageAssets = useMemo(
    () => brandAssets.filter((a) => a.mediaType === 'image'),
    [brandAssets]
  );

  const selectedBrandAsset = useMemo(
    () => imageAssets.find((a) => a.id === draft.waitingBrandAssetId),
    [imageAssets, draft.waitingBrandAssetId]
  );

  const selectedSetupBrandAsset = useMemo(
    () => imageAssets.find((a) => a.id === draft.setupBrandAssetId),
    [imageAssets, draft.setupBrandAssetId]
  );

  const previewResolutionCaps = useMemo<
    Record<ExportResolutionPreset, ResolutionCapabilityInfo>
  >(
    () => ({
      '720p': {
        resolution: '720p',
        width: 1280,
        height: 720,
        webcodecsSupported: true,
        hardwareAccelerated: true,
        ffmpegSupported: true,
        recommended: draft.resolutionRecommendedPreset === '720p',
      },
      '1080p': {
        resolution: '1080p',
        width: 1920,
        height: 1080,
        webcodecsSupported: true,
        hardwareAccelerated: true,
        ffmpegSupported: true,
        recommended: draft.resolutionRecommendedPreset === '1080p',
      },
      '4k': {
        resolution: '4k',
        width: 3840,
        height: 2160,
        webcodecsSupported: true,
        hardwareAccelerated: true,
        ffmpegSupported: true,
        recommended: draft.resolutionRecommendedPreset === '4k',
        note: 'Xuất 4K qua chế độ tương thích sẽ chậm hơn.',
      },
    }),
    [draft.resolutionRecommendedPreset]
  );

  const filteredBrandIcons = useMemo(() => {
    if (iconCategory === 'all') return LOWER_THIRD_ICON_OPTIONS;
    return LOWER_THIRD_ICON_OPTIONS.filter((opt) => opt.category === iconCategory);
  }, [iconCategory]);

  useEffect(() => {
    setCtxPopover(null);
    setIconPopoverLeft(null);
    contentBarUndoKeyRef.current = null;
  }, [selectedBlock, selectedElementId]);

  useEffect(() => {
    const viewportEl = stageViewportRef.current;
    const frameEl = frameMeasureRef.current;
    if (!viewportEl && !frameEl) return;

    const updateSizes = () => {
      if (viewportEl) {
        const vw = viewportEl.clientWidth;
        const vh = viewportEl.clientHeight;
        if (vw > 0 && vh > 0) {
          setStageViewportSize((prev) =>
            prev.width === vw && prev.height === vh ? prev : { width: vw, height: vh }
          );
        }
      }
      if (frameEl) {
        const fw = frameEl.offsetWidth;
        const fh = frameEl.offsetHeight;
        if (fw > 0 && fh > 0) {
          setNaturalFrameSize((prev) =>
            prev.width === fw && prev.height === fh ? prev : { width: fw, height: fh }
          );
        }
      }
    };

    updateSizes();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateSizes);
    if (viewportEl) ro.observe(viewportEl);
    if (frameEl) ro.observe(frameEl);
    return () => ro.disconnect();
  }, [previewDevice, activeScreen, previewState]);

  useEffect(() => {
    if (!ctxPopover && iconPopoverLeft === null) return;
    const onOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      const inToolbar = Boolean(
        ctxToolbarRef.current && ctxToolbarRef.current.contains(target)
      );
      if (!inToolbar) {
        setCtxPopover(null);
        setIconPopoverLeft(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCtxPopover(null);
        setIconPopoverLeft(null);
      }
    };
    document.addEventListener('pointerdown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('pointerdown', onOutside);
      window.removeEventListener('keydown', onEsc);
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
      const barRect = ctxToolbarRef.current?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const rawLeft = barRect ? btnRect.left - barRect.left : 12;
      const maxLeft = barRect ? Math.max(8, barRect.width - 268) : 320;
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
      const barRect = ctxToolbarRef.current?.getBoundingClientRect();
      const btnRect = e.currentTarget.getBoundingClientRect();
      const rawLeft = barRect ? btnRect.left - barRect.left : 12;
      const maxLeft = barRect ? Math.max(8, barRect.width - 332) : 280;
      setIconPopoverLeft(Math.round(clamp(rawLeft, 8, maxLeft)));
    },
    [iconPopoverLeft]
  );

  const pushHistory = useCallback((snapshot?: ExportScreenConfig) => {
    const snap = cloneExportConfig(snapshot ?? draftRef.current);
    setUndoStack((prev) => [...prev.slice(-39), snap]);
    setRedoStack([]);
  }, []);

  const updateDraftWithHistory = useCallback(
    (updater: (prev: ExportScreenConfig) => ExportScreenConfig) => {
      pushHistory(draftRef.current);
      setDraft((prev) => updater(prev));
    },
    [pushHistory]
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r.slice(-39), cloneExportConfig(draftRef.current)]);
      setDraft(cloneExportConfig(last));
      setEditingElementId(null);
      return prev.slice(0, -1);
    });
  }, []);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u.slice(-39), cloneExportConfig(draftRef.current)]);
      setDraft(cloneExportConfig(next));
      setEditingElementId(null);
      return prev.slice(0, -1);
    });
  }, []);

  const updateCustomElement = useCallback(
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
            customElements: (prev.customElements ?? []).map((el) =>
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
            ? (prev.customElements ?? []).map((el) =>
                el.id === id ? { ...el, ...basePatch } : el
              )
            : prev.customElements;

        let nextOverrides = prev.customDeviceOverrides;
        if (Object.keys(transformPatch).length > 0) {
          const prevDevMap = prev.customDeviceOverrides?.[activeDev] ?? {};
          nextOverrides = {
            ...(prev.customDeviceOverrides ?? {}),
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
          customElements: nextElements,
          customDeviceOverrides: nextOverrides,
        };
      });
    },
    [pushHistory]
  );

  const insertCustomElement = useCallback(
    (el: SplashDesignElement) => {
      const scopedEl: SplashDesignElement = {
        ...el,
        exportScreenScope: el.exportScreenScope ?? activeScreenRef.current,
      };
      updateDraftWithHistory((prev) => ({
        ...prev,
        customElements: [...(prev.customElements ?? []), scopedEl],
      }));
      setSelectedElementId(scopedEl.id);
      setShowCanvasHandles(true);
      setRightTab('design');
    },
    [updateDraftWithHistory]
  );

  const deleteCustomElement = useCallback(
    (id: string) => {
      pushHistory(draftRef.current);
      setDraft((prev) => {
        const nextList = (prev.customElements ?? []).filter((el) => el.id !== id);
        let nextOv = prev.customDeviceOverrides;
        if (nextOv) {
          const copyOv = { ...nextOv };
          (['tablet', 'mobile'] as const).forEach((dev) => {
            if (copyOv[dev]?.[id]) {
              const devMap = { ...copyOv[dev] };
              delete devMap[id];
              copyOv[dev] = devMap;
            }
          });
          nextOv = copyOv;
        }
        return {
          ...prev,
          customElements: nextList,
          customDeviceOverrides: nextOv,
        };
      });
      if (selectedElementId === id) {
        const remaining = customElements.filter((el) => el.id !== id);
        setSelectedElementId(remaining[remaining.length - 1]?.id ?? null);
      }
      if (editingElementId === id) setEditingElementId(null);
    },
    [pushHistory, selectedElementId, customElements, editingElementId]
  );

  const duplicateCustomElement = useCallback(
    (id: string) => {
      const target = customElements.find((el) => el.id === id);
      if (!target) return;
      const copy: SplashDesignElement = {
        ...target,
        id: generateId('exp_el'),
        name: `${target.name} (Bản sao)`,
        locked: false,
        x: clamp(target.x + 4, 5, 95),
        y: clamp(target.y + 4, 5, 95),
      };
      insertCustomElement(copy);
    },
    [customElements, insertCustomElement]
  );

  const reorderCustomElement = useCallback(
    (id: string, direction: 'up' | 'down' | 'front' | 'back') => {
      const list = [...(draft.customElements ?? [])];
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
      updateDraftWithHistory((prev) => ({ ...prev, customElements: list }));
    },
    [draft.customElements, updateDraftWithHistory]
  );

  const scaleSelectedElement = useCallback(
    (deltaSign: -1 | 1) => {
      if (!selectedElement || selectedElement.locked) return;
      const factor = deltaSign > 0 ? 1.1 : 0.9;
      const patch: Partial<SplashDesignElement> = {
        widthPct: clamp(
          Math.round(selectedElement.widthPct * factor * 10) / 10,
          4,
          100
        ),
      };
      if (selectedElement.heightPct !== undefined) {
        patch.heightPct = clamp(
          Math.round(selectedElement.heightPct * factor * 10) / 10,
          1,
          100
        );
      }
      if (selectedElement.kind === 'text' || selectedElement.kind === 'icon') {
        const curSize =
          selectedElement.fontSize ?? (selectedElement.kind === 'icon' ? 32 : 16);
        const scaled = Math.round(curSize * factor);
        patch.fontSize = clamp(
          scaled === curSize ? curSize + deltaSign * 2 : scaled,
          10,
          120
        );
      }
      updateCustomElement(selectedElement.id, patch, true);
    },
    [selectedElement, updateCustomElement]
  );

  // Quick-add element factories at specific (x, y) or staggered default coordinates
  const addTextElementAt = useCallback(
    (x?: number, y?: number) => {
      const idx = (draftRef.current.customElements ?? []).length;
      const offset = (idx % 4) * 5;
      insertCustomElement({
        id: generateId('exp_txt'),
        kind: 'text',
        name: `Chữ ${idx + 1}`,
        visible: true,
        x: x !== undefined ? clamp(Math.round(x * 10) / 10, 6, 94) : 50,
        y: y !== undefined ? clamp(Math.round(y * 10) / 10, 6, 94) : clamp(22 + offset, 10, 88),
        widthPct: 56,
        opacity: 1,
        text: 'Thiện Linh Video Studio',
        fontFamily: 'Be Vietnam Pro',
        fontSize: 16,
        fontWeight: '700',
        textAlign: 'center',
        color: draftRef.current.accentColor || '#D4A359',
        bgColor: '#14161B',
        bgOpacity: 0,
        borderColor: '#FFFFFF',
        borderWidth: 0,
        borderRadius: 8,
        shadow: true,
        layerPlacement: 'front',
      });
    },
    [insertCustomElement]
  );

  const addShapeElementAt = useCallback(
    (style: SplashShapeStyle, x?: number, y?: number) => {
      const idx = (draftRef.current.customElements ?? []).length;
      const isLine = style === 'line';
      const isCircle = style === 'circle';
      insertCustomElement({
        id: generateId('exp_shp'),
        kind: 'shape',
        name: isLine
          ? `Thanh màu ${idx + 1}`
          : isCircle
          ? `Hình tròn ${idx + 1}`
          : `Thẻ nền ${idx + 1}`,
        visible: true,
        x: x !== undefined ? clamp(Math.round(x * 10) / 10, 5, 95) : 50,
        y: y !== undefined ? clamp(Math.round(y * 10) / 10, 5, 95) : isLine ? 15 : 50,
        widthPct: isLine ? 28 : isCircle ? 18 : 42,
        heightPct: isLine ? 1.4 : isCircle ? 22 : 24,
        opacity: 1,
        shapeStyle: style,
        bgColor: isLine ? draftRef.current.accentColor || '#D4A359' : '#1B1E25',
        bgOpacity: isLine ? 1 : 0.85,
        borderColor: draftRef.current.accentColor || '#D4A359',
        borderWidth: isLine ? 0 : 1,
        borderRadius: isCircle ? 999 : isLine ? 99 : 14,
        blurPx: style === 'glass_card' ? 10 : 0,
        shadow: !isLine,
        layerPlacement: style === 'glass_card' || style === 'rounded' ? 'behind' : 'front',
      });
    },
    [insertCustomElement]
  );

  const addIconElementAt = useCallback(
    (iconId: LowerThirdIconId, label?: string, x?: number, y?: number) => {
      const idx = (draftRef.current.customElements ?? []).length;
      insertCustomElement({
        id: generateId('exp_ico'),
        kind: 'icon',
        name: label || `Icon ${idx + 1}`,
        visible: true,
        x: x !== undefined ? clamp(Math.round(x * 10) / 10, 5, 95) : 82,
        y: y !== undefined ? clamp(Math.round(y * 10) / 10, 5, 95) : clamp(22 + (idx % 4) * 6, 10, 88),
        widthPct: 12,
        heightPct: 14,
        opacity: 1,
        iconId,
        fontSize: 30,
        color: draftRef.current.accentColor || '#D4A359',
        bgColor: '#0B0C0E',
        bgOpacity: 0.72,
        borderColor: draftRef.current.accentColor || '#D4A359',
        borderWidth: 1,
        borderRadius: 12,
        layerPlacement: 'front',
      });
    },
    [insertCustomElement]
  );

  const addAssetImageElementAt = useCallback(
    (asset: BrandAssetItem, x?: number, y?: number) => {
      insertCustomElement({
        id: generateId('exp_img'),
        kind: 'image',
        name: asset.name,
        visible: true,
        x: x !== undefined ? clamp(Math.round(x * 10) / 10, 5, 95) : 50,
        y: y !== undefined ? clamp(Math.round(y * 10) / 10, 5, 95) : 32,
        widthPct: 28,
        heightPct: 24,
        opacity: 1,
        brandAssetId: asset.id,
        objectFit: 'contain',
        borderRadius: 10,
        borderColor: '#FFFFFF',
        borderWidth: 0,
        bgColor: '#0B0C0E',
        bgOpacity: 0,
        layerPlacement: 'front',
      });
    },
    [insertCustomElement]
  );

  const handleImageFileInsert = useCallback(
    async (file: File, dropX?: number, dropY?: number, replaceSelectedId?: string) => {
      if (!file.type.startsWith('image/')) {
        onNotify?.('err', 'Chỉ hỗ trợ chèn tệp ảnh (PNG, JPG, WebP, SVG).');
        return;
      }
      setUploadingImage(true);
      try {
        let savedAsset: BrandAssetItem | null = null;
        if (onSaveBrandAsset) {
          const probed = await createMediaAssetFromFile(file, true);
          const now = Date.now();
          const item: BrandAssetItem = {
            id: generateId('ba_export_el'),
            name: file.name.replace(/\.[^.]+$/, '') || 'Ảnh màn hình xuất',
            category: 'company_logo',
            folderId: 'folder_logo',
            mimeType: probed.mimeType || 'image/png',
            mediaType: 'image',
            width: probed.width || 512,
            height: probed.height || 512,
            size: probed.size,
            blob: probed.blob ?? file,
            objectUrl: probed.objectUrl,
            tags: ['export', 'graphic'],
            createdAt: now,
            updatedAt: now,
          };
          await onSaveBrandAsset(item);
          savedAsset = item;
        }

        if (savedAsset) {
          if (replaceSelectedId) {
            updateCustomElement(replaceSelectedId, {
              brandAssetId: savedAsset.id,
              imageDataUrl: undefined,
              name: savedAsset.name,
            });
          } else {
            addAssetImageElementAt(savedAsset, dropX, dropY);
          }
          onNotify?.('ok', `Đã chèn ảnh "${savedAsset.name}".`);
        } else {
          const reader = new FileReader();
          const dataUrl = await new Promise<string>((resolve, reject) => {
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Không đọc được ảnh'));
            reader.readAsDataURL(file);
          });
          if (replaceSelectedId) {
            updateCustomElement(replaceSelectedId, {
              brandAssetId: undefined,
              imageDataUrl: dataUrl,
              name: file.name,
            });
          } else {
            insertCustomElement({
              id: generateId('exp_img'),
              kind: 'image',
              name: file.name.replace(/\.[^.]+$/, '') || 'Ảnh tải lên',
              visible: true,
              x: dropX !== undefined ? clamp(Math.round(dropX * 10) / 10, 5, 95) : 50,
              y: dropY !== undefined ? clamp(Math.round(dropY * 10) / 10, 5, 95) : 32,
              widthPct: 28,
              heightPct: 24,
              opacity: 1,
              imageDataUrl: dataUrl,
              objectFit: 'contain',
              borderRadius: 10,
              borderColor: '#FFFFFF',
              borderWidth: 0,
              layerPlacement: 'front',
            });
          }
        }
      } catch (err) {
        onNotify?.(
          'err',
          err instanceof Error ? err.message : 'Không thể chèn ảnh.'
        );
      } finally {
        setUploadingImage(false);
      }
    },
    [onSaveBrandAsset, updateCustomElement, addAssetImageElementAt, insertCustomElement, onNotify]
  );

  // Drag & Drop handlers on the Export Screen stage
  const handleStageDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    const hasFiles = e.dataTransfer.types.includes('Files');
    const hasCustomItem = e.dataTransfer.types.includes(DRAG_DATA_MIME);
    if (!hasFiles && !hasCustomItem) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setDropHighlight(true);
  }, []);

  const handleStageDragLeave = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    if (e.currentTarget.contains(e.relatedTarget as Node)) return;
    setDropHighlight(false);
  }, []);

  const handleStageDrop = useCallback(
    async (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setDropHighlight(false);
      const rect = e.currentTarget.getBoundingClientRect();
      const dropX =
        rect.width > 0 ? ((e.clientX - rect.left) / rect.width) * 100 : 50;
      const dropY =
        rect.height > 0 ? ((e.clientY - rect.top) / rect.height) * 100 : 50;

      const rawPayload = e.dataTransfer.getData(DRAG_DATA_MIME);
      if (rawPayload) {
        try {
          const item = JSON.parse(rawPayload) as DragPayloadItem;
          if (item.kind === 'text') {
            addTextElementAt(dropX, dropY);
            return;
          }
          if (item.kind === 'shape') {
            addShapeElementAt(item.shapeStyle, dropX, dropY);
            return;
          }
          if (item.kind === 'icon') {
            addIconElementAt(item.iconId, item.label, dropX, dropY);
            return;
          }
          if (item.kind === 'brand_asset') {
            const asset = imageAssets.find((a) => a.id === item.assetId);
            if (asset) {
              addAssetImageElementAt(asset, dropX, dropY);
              return;
            }
          }
        } catch {
          // ignore invalid JSON payload
        }
      }

      const file = e.dataTransfer.files?.[0];
      if (file) {
        await handleImageFileInsert(file, dropX, dropY);
      }
    },
    [
      addTextElementAt,
      addShapeElementAt,
      addIconElementAt,
      addAssetImageElementAt,
      imageAssets,
      handleImageFileInsert,
    ]
  );

  // Interactive Pointer Drag / Resize / Rotate for custom elements on stage
  const handleElementPointerDown = useCallback(
    (el: SplashDesignElement, mode: SplashHandleMode, e: React.PointerEvent) => {
      setShowCanvasHandles(true);
      setSelectedElementId(el.id);
      if (el.locked) return;
      const stageRect = stageElRef.current?.getBoundingClientRect();
      if (!stageRect || stageRect.width === 0 || stageRect.height === 0) return;

      dragRef.current = {
        elementId: el.id,
        mode,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: el.x,
        origY: el.y,
        origW: el.widthPct,
        origH: el.heightPct ?? 18,
        origFontSize: el.fontSize ?? (el.kind === 'icon' ? 32 : 16),
        stageRect,
        snapshotBefore: cloneExportConfig(draftRef.current),
        didMutate: false,
      };
    },
    []
  );

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const session = dragRef.current;
      if (!session) return;
      const { stageRect, mode } = session;
      const dxPct = ((e.clientX - session.startClientX) / stageRect.width) * 100;
      const dyPct = ((e.clientY - session.startClientY) / stageRect.height) * 100;
      if (Math.abs(dxPct) > 0.1 || Math.abs(dyPct) > 0.1) {
        session.didMutate = true;
      }

      if (mode === 'move') {
        let nextX = clamp(session.origX + dxPct, 3, 97);
        let nextY = clamp(session.origY + dyPct, 3, 97);
        let snapX = false;
        let snapY = false;
        if (Math.abs(nextX - 50) < 2) {
          nextX = 50;
          snapX = true;
        }
        if (Math.abs(nextY - 50) < 2) {
          nextY = 50;
          snapY = true;
        }
        setSnapGuides({ x: snapX, y: snapY });
        updateCustomElement(
          session.elementId,
          {
            x: Math.round(nextX * 10) / 10,
            y: Math.round(nextY * 10) / 10,
          },
          false
        );
        return;
      }

      if (mode === 'rotate') {
        const cx = stageRect.left + (session.origX / 100) * stageRect.width;
        const cy = stageRect.top + (session.origY / 100) * stageRect.height;
        const rad = Math.atan2(e.clientY - cy, e.clientX - cx);
        let deg = Math.round((rad * 180) / Math.PI + 90);
        if (deg > 180) deg -= 360;
        if (deg < -180) deg += 360;
        if (Math.abs(deg) <= 3) deg = 0;
        updateCustomElement(session.elementId, { rotation: deg }, false);
        return;
      }

      const targetEl = resolveExportCustomElementsForDevice(
        draftRef.current,
        previewDeviceRef.current
      ).find((x) => x.id === session.elementId);
      if (!targetEl) return;

      const patch: Partial<SplashDesignElement> = {};
      if (mode === 'resize_e') {
        patch.widthPct = Math.round(clamp(session.origW + dxPct * 2, 5, 100) * 10) / 10;
      } else if (mode === 'resize_w') {
        patch.widthPct = Math.round(clamp(session.origW - dxPct * 2, 5, 100) * 10) / 10;
      } else {
        const signX = mode === 'resize_ne' || mode === 'resize_se' ? 1 : -1;
        const signY = mode === 'resize_sw' || mode === 'resize_se' ? 1 : -1;
        const nextW = clamp(session.origW + signX * dxPct * 2, 5, 100);
        const nextH = clamp(session.origH + signY * dyPct * 2, 2, 100);
        patch.widthPct = Math.round(nextW * 10) / 10;
        if (
          targetEl.kind === 'shape' ||
          targetEl.kind === 'image' ||
          targetEl.kind === 'icon'
        ) {
          patch.heightPct = Math.round(nextH * 10) / 10;
        }
        if (targetEl.kind === 'text' || targetEl.kind === 'icon') {
          const ratio = nextW / Math.max(4, session.origW);
          patch.fontSize = Math.round(clamp(session.origFontSize * ratio, 10, 120));
        }
      }
      updateCustomElement(session.elementId, patch, false);
    };

    const onPointerUp = () => {
      const session = dragRef.current;
      if (!session) return;
      dragRef.current = null;
      setSnapGuides({ x: false, y: false });
      if (session.didMutate) {
        pushHistory(session.snapshotBefore);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [pushHistory, updateCustomElement]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput || editingElementId) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        selectedElementId
      ) {
        const sel = customElements.find((el) => el.id === selectedElementId);
        if (sel && !sel.locked) {
          e.preventDefault();
          deleteCustomElement(selectedElementId);
        }
      } else if (
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown') &&
        selectedElementId
      ) {
        const sel = customElements.find((el) => el.id === selectedElementId);
        if (!sel || sel.locked) return;
        e.preventDefault();
        const step = e.shiftKey ? 2 : 0.5;
        const dx =
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy =
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        updateCustomElement(
          sel.id,
          {
            x: Math.round(clamp(sel.x + dx, 3, 97) * 10) / 10,
            y: Math.round(clamp(sel.y + dy, 3, 97) * 10) / 10,
          },
          true
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    editingElementId,
    selectedElementId,
    customElements,
    handleUndo,
    handleRedo,
    deleteCustomElement,
    updateCustomElement,
  ]);

  const switchActiveScreen = useCallback(
    (nextScreen: ExportScreenSubView) => {
      setActiveScreen(nextScreen);
      setCtxPopover(null);
      setIconPopoverLeft(null);
      if (nextScreen === 'exporting' && selectedBlock === 'resolution_selector') {
        setSelectedBlock('waiting_visual');
      } else if (nextScreen === 'setup' && selectedBlock !== 'header' && selectedBlock !== 'footer') {
        // Keep current block if valid in setup
      }
      if (selectedElementId) {
        const el = customElements.find((item) => item.id === selectedElementId);
        const scope = el?.exportScreenScope ?? 'both';
        if (scope !== 'both' && scope !== nextScreen) {
          setSelectedElementId(null);
        }
      }
    },
    [selectedBlock, selectedElementId, customElements]
  );

  const moveBlock = (index: number, delta: -1 | 1) => {
    if (activeScreen === 'setup') {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= draft.setupBlockOrder.length) return;
      const copy = [...draft.setupBlockOrder];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      updateDraftWithHistory((prev) => ({ ...prev, setupBlockOrder: copy }));
      return;
    }
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= draft.blockOrder.length) return;
    const copy = [...draft.blockOrder];
    const [moved] = copy.splice(index, 1);
    copy.splice(nextIdx, 0, moved);
    updateDraftWithHistory((prev) => ({ ...prev, blockOrder: copy }));
  };

  const activeBlockOrder: ExportSetupBlockId[] =
    activeScreen === 'setup' ? draft.setupBlockOrder : draft.blockOrder;

  const selectedOrderIndex =
    selectedElement === null &&
    selectedBlock !== 'header' &&
    selectedBlock !== 'footer'
      ? activeBlockOrder.indexOf(selectedBlock)
      : -1;

  const setProgressQuickPosition = (pos: 'top' | 'middle' | 'bottom') => {
    if (activeScreen === 'setup') {
      const others = draft.setupBlockOrder.filter((id) => id !== 'progress_bar');
      const next: ExportSetupBlockId[] =
        pos === 'top'
          ? ['progress_bar', ...others]
          : pos === 'bottom'
          ? [...others, 'progress_bar']
          : [others[0], 'progress_bar', ...others.slice(1)];
      updateDraftWithHistory((prev) => ({ ...prev, setupBlockOrder: next }));
      return;
    }
    const order: ExportScreenBlockId[] =
      pos === 'top'
        ? ['progress_bar', 'waiting_visual', 'waiting_hint']
        : pos === 'middle'
        ? ['waiting_visual', 'progress_bar', 'waiting_hint']
        : ['waiting_visual', 'waiting_hint', 'progress_bar'];
    updateDraftWithHistory((prev) => ({ ...prev, blockOrder: order }));
  };

  const progressIndex = activeBlockOrder.indexOf('progress_bar');
  const progressQuickPos: 'top' | 'middle' | 'bottom' =
    progressIndex === 0
      ? 'top'
      : progressIndex === activeBlockOrder.length - 1
      ? 'bottom'
      : 'middle';

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveConfig(normalizeExportScreenConfig(draft));
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    updateDraftWithHistory(() => ({
      ...DEFAULT_EXPORT_SCREEN_CONFIG,
      customElements: [],
    }));
    setSelectedElementId(null);
    onNotify?.('ok', 'Đã khôi phục mặc định (nhấn Lưu để áp dụng).');
  };

  const hasDeviceOverride = useMemo(() => {
    if (!selectedElement || previewDevice === 'desktop') return false;
    return Boolean(draft.customDeviceOverrides?.[previewDevice]?.[selectedElement.id]);
  }, [selectedElement, previewDevice, draft.customDeviceOverrides]);

  const resetSelectedDeviceOverride = useCallback(() => {
    if (!selectedElement || previewDevice === 'desktop') return;
    updateDraftWithHistory((prev) => {
      const devMap = { ...(prev.customDeviceOverrides?.[previewDevice] ?? {}) };
      delete devMap[selectedElement.id];
      return {
        ...prev,
        customDeviceOverrides: {
          ...(prev.customDeviceOverrides ?? {}),
          [previewDevice]: devMap,
        },
      };
    });
  }, [selectedElement, previewDevice, updateDraftWithHistory]);

  const selectedBlockTitle =
    selectedBlock === 'header'
      ? activeScreen === 'setup'
        ? 'Tiêu đề · Màn 1'
        : 'Tiêu đề · Màn 2'
      : selectedBlock === 'footer'
      ? activeScreen === 'setup'
        ? 'Nút Xuất & Đóng · Màn 1'
        : 'Nút bấm & Hoàn tất · Màn 2'
      : BLOCK_LABELS[selectedBlock].title;

  const deviceSpec = DEVICE_FRAME_SPECS[previewDevice];

  const showProgressSlider =
    activeScreen === 'exporting' && previewState === 'encoding';
  const stagePadX = 24;
  const stagePadY = showProgressSlider ? 56 : 24;
  const availStageW = Math.max(220, stageViewportSize.width - stagePadX);
  const availStageH = Math.max(180, stageViewportSize.height - stagePadY);
  const rawFitScale = Math.min(
    1,
    availStageW / Math.max(1, naturalFrameSize.width),
    availStageH / Math.max(1, naturalFrameSize.height)
  );
  const fitScale = Math.max(0.35, Math.min(1, Math.round(rawFitScale * 1000) / 1000));
  const effectiveScale = stageZoom === 'fit' ? fitScale : stageZoom;
  const scaledFrameW = Math.round(naturalFrameSize.width * effectiveScale);
  const scaledFrameH = Math.round(naturalFrameSize.height * effectiveScale);

  const makeDragStart =
    (payload: DragPayloadItem) => (e: React.DragEvent<HTMLElement>) => {
      e.dataTransfer.setData(DRAG_DATA_MIME, JSON.stringify(payload));
      e.dataTransfer.effectAllowed = 'copy';
    };

  return (
    <div className="flex-1 min-h-0 h-full w-full flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden select-none">
      {/* Hidden input for uploading image directly into custom element */}
      <input
        ref={elementImgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            const replaceId =
              selectedElement?.kind === 'image' ? selectedElement.id : undefined;
            void handleImageFileInsert(f, undefined, undefined, replaceId);
          }
        }}
      />

      {/* TOP STUDIO ACTION BAR */}
      <div className="px-2.5 sm:px-3.5 py-1 border-b border-white/10 bg-[#111317] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
        <div className="flex items-center gap-2 min-w-0 shrink-0">
          <span className="text-xs font-display font-bold text-[#F5F5F7] hidden xl:inline whitespace-nowrap">
            Thiết kế Màn hình Xuất
          </span>

          {/* 2-SCREEN SWITCHER: SCREEN 1 (CHỌN ĐỘ PHÂN GIẢI) & SCREEN 2 (ĐANG XUẤT) */}
          <div
            role="tablist"
            aria-label="Chọn màn hình trong bước xuất video để chỉnh sửa"
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/12 shrink-0"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeScreen === 'setup'}
              onClick={() => switchActiveScreen('setup')}
              className={`min-h-[26px] px-2 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                activeScreen === 'setup'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              1. Chọn độ phân giải
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeScreen === 'exporting'}
              onClick={() => switchActiveScreen('exporting')}
              className={`min-h-[26px] px-2 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                activeScreen === 'exporting'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              2. Đang xuất video
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Preview Simulation State Toggle (Moved up from Tier 2) */}
          {activeScreen === 'setup' ? (
            <div
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10 shrink-0"
              title="Thử chọn độ phân giải trên Màn 1"
            >
              {(['720p', '1080p', '4k'] as const).map((resKey) => (
                <button
                  key={resKey}
                  type="button"
                  onClick={() => setPreviewResolution(resKey)}
                  className={`min-h-[26px] px-1.5 rounded text-[10.5px] font-mono-tabular font-semibold cursor-pointer whitespace-nowrap ${
                    previewResolution === resKey
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {resKey.toUpperCase()}
                </button>
              ))}
            </div>
          ) : (
            <div
              className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10 shrink-0"
              title="Chuyển trạng thái Màn 2"
            >
              <button
                type="button"
                title={`Đang xuất (${previewPercent}%)`}
                onClick={() => {
                  setPreviewState('encoding');
                  if (previewPercent >= 100) setPreviewPercent(64);
                }}
                className={`min-h-[26px] px-2 rounded text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  previewState === 'encoding'
                    ? 'bg-[#D4A359] text-[#0B0C0E]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Loader2 className="w-3 h-3" />
                <span>{previewPercent}%</span>
              </button>
              <button
                type="button"
                title="Xem trạng thái Hoàn tất"
                onClick={() => {
                  setPreviewState('done');
                  setPreviewPercent(100);
                }}
                className={`min-h-[26px] px-2 rounded text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  previewState === 'done'
                    ? 'bg-emerald-500 text-[#0B0C0E]'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>Xong</span>
              </button>
            </div>
          )}

          {/* 3 SCREEN-SIZE PREVIEW ICON-ONLY BUTTONS (Moved up from Tier 2) */}
          <div
            className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10 shrink-0"
            role="group"
            aria-label="Xem trước trên 3 kích thước màn hình"
          >
            <button
              type="button"
              onClick={() => setPreviewDevice('desktop')}
              title="Xem giao diện Desktop 16:9"
              aria-label="Desktop 16:9"
              className={`w-7 h-[26px] rounded flex items-center justify-center cursor-pointer ${
                previewDevice === 'desktop'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              <Monitor className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('tablet')}
              title="Xem giao diện Tablet 4:3"
              aria-label="Tablet 4:3"
              className={`w-7 h-[26px] rounded flex items-center justify-center cursor-pointer ${
                previewDevice === 'tablet'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              <Tablet className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPreviewDevice('mobile')}
              title="Xem giao diện Mobile 9:16"
              aria-label="Mobile 9:16"
              className={`w-7 h-[26px] rounded flex items-center justify-center cursor-pointer ${
                previewDevice === 'mobile'
                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                  : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-0.5 pl-1 border-l border-white/10">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Hoàn tác (Ctrl+Z)"
              aria-label="Hoàn tác"
              className="w-7 h-7 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Làm lại (Ctrl+Y)"
              aria-label="Làm lại"
              className="w-7 h-7 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleReset}
              title="Khôi phục mặc định"
              aria-label="Khôi phục mặc định"
              className="w-7 h-7 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            title="Lưu thiết kế"
            className="h-7 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-[11px] font-bold text-[#0B0C0E] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Đang lưu...' : 'Lưu'}</span>
          </button>
        </div>
      </div>

      {/* MAIN 2-SIDE SPLIT WORKSPACE */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* LEFT SIDE: UNIFIED TOP TOOLBAR + INLINE CONTENT + FULL STAGE + BOTTOM QUICK-ADD BAR */}
        <section className="h-[56dvh] min-h-[320px] md:h-auto md:flex-1 min-w-0 min-h-0 flex flex-col bg-[#08090B] overflow-hidden relative">
          {/* UNIFIED TOP BAR: CONTEXT-AWARE LAYER PROPERTIES + ARRANGE / ALIGN / SCALE / ROTATE */}
          <div
            ref={ctxToolbarRef}
            className="relative z-30 border-b border-white/10 bg-[#12141A] shrink-0"
          >
            <div className="px-2.5 py-1 flex items-center gap-1 overflow-x-auto no-scrollbar min-h-[38px]">
              {selectedElement ? (
                <>
                  {/* Selected Custom Element Indicator */}
                  <div className="flex items-center gap-1.5 shrink-0 pr-1.5 border-r border-white/10">
                    {selectedElement.kind === 'text' ? (
                      <Type className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : selectedElement.kind === 'image' ? (
                      <ImageIcon className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : selectedElement.kind === 'icon' ? (
                      <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : (
                      <Shapes className="w-3.5 h-3.5 text-[#D4A359]" />
                    )}
                    <span className="text-[11px] font-semibold text-[#E8C587] max-w-[110px] truncate">
                      {selectedElement.name}
                    </span>
                  </div>

                  {/* TEXT CONTROLS */}
                  {selectedElement.kind === 'text' && (
                    <>
                      <div className="w-[155px] shrink-0">
                        <VisualFontPicker
                          compact
                          value={selectedElement.fontFamily || 'Be Vietnam Pro'}
                          sampleText={selectedElement.text || 'Thiện Linh'}
                          brandAssets={brandAssets}
                          onChange={(fontFamily) =>
                            updateCustomElement(selectedElement.id, { fontFamily })
                          }
                        />
                      </div>

                      <div className="flex items-center rounded-lg bg-[#161920] border border-white/10 overflow-hidden shrink-0">
                        <button
                          type="button"
                          title="Giảm cỡ chữ"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              fontSize: clamp(
                                (selectedElement.fontSize ?? 16) - 2,
                                10,
                                120
                              ),
                            })
                          }
                          className="w-7 h-8 hover:bg-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <Minus className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          title="Chỉnh cỡ chữ"
                          onClick={(e) => toggleCtxPopover('text_size', e)}
                          className="px-2 h-8 text-[11px] font-mono-tabular font-semibold text-[#F5F5F7] hover:bg-white/10 flex items-center gap-1 cursor-pointer"
                        >
                          <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span>{selectedElement.fontSize ?? 16}</span>
                        </button>
                        <button
                          type="button"
                          title="Tăng cỡ chữ"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              fontSize: clamp(
                                (selectedElement.fontSize ?? 16) + 2,
                                10,
                                120
                              ),
                            })
                          }
                          className="w-7 h-8 hover:bg-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                        </button>
                      </div>

                      <button
                        type="button"
                        title="Màu chữ"
                        onClick={(e) => toggleCtxPopover('text_color', e)}
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 ${
                          ctxPopover?.id === 'text_color'
                            ? 'bg-[#D4A359]/20 border-[#D4A359]'
                            : 'bg-[#161920] hover:bg-[#1E222B] border-white/10'
                        }`}
                      >
                        <span
                          className="w-4 h-4 rounded border border-white/30"
                          style={{
                            backgroundColor: selectedElement.color || '#F5F5F7',
                          }}
                        />
                      </button>

                      <button
                        type="button"
                        title="In đậm"
                        onClick={() =>
                          updateCustomElement(selectedElement.id, {
                            fontWeight:
                              selectedElement.fontWeight === '700' ||
                              selectedElement.fontWeight === '800'
                                ? '400'
                                : '700',
                          })
                        }
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 ${
                          selectedElement.fontWeight === '700' ||
                          selectedElement.fontWeight === '800'
                            ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        <Bold className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        title="Chữ in hoa"
                        onClick={() =>
                          updateCustomElement(selectedElement.id, {
                            uppercase: !selectedElement.uppercase,
                          })
                        }
                        className={`w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer shrink-0 ${
                          selectedElement.uppercase
                            ? 'bg-[#D4A359]/25 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        <CaseUpper className="w-3.5 h-3.5" />
                      </button>

                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                        {(
                          [
                            { id: 'left', Icon: AlignLeft },
                            { id: 'center', Icon: AlignCenter },
                            { id: 'right', Icon: AlignRight },
                          ] as const
                        ).map(({ id, Icon }) => (
                          <button
                            key={id}
                            type="button"
                            onClick={() =>
                              updateCustomElement(selectedElement.id, {
                                textAlign: id,
                              })
                            }
                            className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
                              (selectedElement.textAlign || 'center') === id
                                ? 'bg-[#D4A359]/25 text-[#E8C587]'
                                : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>
                    </>
                  )}

                  {/* IMAGE CONTROLS */}
                  {selectedElement.kind === 'image' && (
                    <>
                      <button
                        type="button"
                        disabled={uploadingImage}
                        onClick={() => elementImgInputRef.current?.click()}
                        className="h-8 px-2.5 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>{uploadingImage ? 'Đang tải...' : 'Đổi ảnh'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          updateCustomElement(selectedElement.id, {
                            objectFit:
                              selectedElement.objectFit === 'cover'
                                ? 'contain'
                                : 'cover',
                          })
                        }
                        className="h-8 px-2.5 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[11px] font-medium text-[#E5E7EB] cursor-pointer shrink-0 whitespace-nowrap"
                      >
                        {selectedElement.objectFit === 'cover'
                          ? 'Lấp đầy (Cover)'
                          : 'Vừa khung (Contain)'}
                      </button>
                    </>
                  )}

                  {/* ICON CONTROLS */}
                  {selectedElement.kind === 'icon' && (
                    <>
                      <button
                        type="button"
                        title="Màu biểu tượng"
                        onClick={(e) => toggleCtxPopover('icon_color', e)}
                        className="h-8 px-2 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 flex items-center gap-1.5 cursor-pointer shrink-0"
                      >
                        <span
                          className="w-4 h-4 rounded border border-white/30"
                          style={{
                            backgroundColor: selectedElement.color || '#D4A359',
                          }}
                        />
                        <span className="text-[11px] text-[#E5E7EB]">Màu</span>
                      </button>

                      <button
                        type="button"
                        title="Kích thước biểu tượng"
                        onClick={(e) => toggleCtxPopover('icon_size', e)}
                        className="h-8 px-2 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[11px] font-mono-tabular text-[#E5E7EB] flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <ALargeSmall className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>{selectedElement.fontSize ?? 32}px</span>
                      </button>
                    </>
                  )}

                  {/* SHAPE CONTROLS */}
                  {selectedElement.kind === 'shape' && (
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                      {(
                        [
                          { id: 'rounded', label: 'Bo góc' },
                          { id: 'glass_card', label: 'Kính mờ' },
                          { id: 'rect', label: 'Vuông' },
                          { id: 'circle', label: 'Tròn' },
                          { id: 'line', label: 'Thanh' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              shapeStyle: opt.id,
                            })
                          }
                          className={`h-7 px-2 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                            (selectedElement.shapeStyle || 'rounded') === opt.id
                              ? 'bg-[#D4A359]/25 text-[#E8C587] font-semibold'
                              : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* UNIVERSAL ICON-ONLY CONTROLS: Bg Color, Border, Radius, Opacity + Layer Plane */}
                  <div className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0">
                    <button
                      type="button"
                      title="Màu nền đối tượng"
                      aria-label="Màu nền"
                      onClick={(e) => toggleCtxPopover('bg_color', e)}
                      className={`relative w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
                        ctxPopover?.id === 'bg_color'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <PaintBucket className="w-3.5 h-3.5" />
                      <span
                        className="absolute bottom-0.5 right-0.5 w-2 h-2 rounded-full border border-white/40"
                        style={{
                          backgroundColor:
                            (selectedElement.bgOpacity ?? 0) > 0
                              ? selectedElement.bgColor || '#14161B'
                              : 'transparent',
                        }}
                      />
                    </button>

                    <button
                      type="button"
                      title="Viền"
                      aria-label="Viền"
                      onClick={(e) => toggleCtxPopover('border_style', e)}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
                        ctxPopover?.id === 'border_style'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <Frame className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      title="Bo góc"
                      aria-label="Bo góc"
                      onClick={(e) => toggleCtxPopover('corner_radius', e)}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
                        ctxPopover?.id === 'corner_radius'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <Squircle className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      title="Độ mờ (Opacity)"
                      aria-label="Opacity"
                      onClick={(e) => toggleCtxPopover('opacity', e)}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
                        ctxPopover?.id === 'opacity'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <CircleDashed className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      title={
                        selectedElement.layerPlacement === 'behind'
                          ? 'Đang nằm sau các khối xuất · Nhấn để đưa lên trước'
                          : 'Đang nổi phía trước · Nhấn để đưa ra sau làm nền'
                      }
                      onClick={() =>
                        updateCustomElement(selectedElement.id, {
                          layerPlacement:
                            selectedElement.layerPlacement === 'behind'
                              ? 'front'
                              : 'behind',
                        })
                      }
                      className={`h-7 px-1.5 rounded-lg border text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                        selectedElement.layerPlacement === 'behind'
                          ? 'bg-[#161920] border-white/15 text-[#9CA3AF] hover:text-white'
                          : 'bg-[#D4A359]/18 border-[#D4A359]/50 text-[#E8C587]'
                      }`}
                    >
                      {selectedElement.layerPlacement === 'behind'
                        ? 'Nền sau'
                        : 'Nổi'}
                    </button>

                    {/* Screen Scope Selector (Both / Screen 1 / Screen 2) */}
                    <div
                      className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0"
                      title="Chọn màn hình hiển thị lớp này"
                    >
                      {(
                        [
                          { id: 'both', label: '2 màn' },
                          { id: 'setup', label: 'M1' },
                          { id: 'exporting', label: 'M2' },
                        ] as const
                      ).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              exportScreenScope: sc.id,
                            })
                          }
                          className={`h-6 px-1.5 rounded text-[10.5px] font-medium cursor-pointer whitespace-nowrap ${
                            (selectedElement.exportScreenScope ?? 'both') === sc.id
                              ? 'bg-[#D4A359]/25 text-[#E8C587] font-semibold'
                              : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* MOVED UP FROM TIER 2: ICON-ONLY 6-WAY ALIGNMENT + SCALE + ROTATE + DUPLICATE + DELETE */}
                  <div className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0">
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10">
                      {(
                        [
                          { title: 'Sát trái', patch: { x: 16 }, Icon: AlignStartVertical },
                          { title: 'Giữa ngang', patch: { x: 50 }, Icon: AlignCenterVertical },
                          { title: 'Sát phải', patch: { x: 84 }, Icon: AlignEndVertical },
                          { title: 'Sát trên', patch: { y: 16 }, Icon: AlignStartHorizontal },
                          { title: 'Giữa dọc', patch: { y: 50 }, Icon: AlignCenterHorizontal },
                          { title: 'Sát dưới', patch: { y: 84 }, Icon: AlignEndHorizontal },
                        ] as const
                      ).map((btn) => {
                        const Icon = btn.Icon;
                        return (
                          <button
                            key={btn.title}
                            type="button"
                            disabled={selectedElement.locked}
                            title={btn.title}
                            aria-label={btn.title}
                            onClick={() =>
                              updateCustomElement(selectedElement.id, btn.patch)
                            }
                            className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10">
                      <button
                        type="button"
                        disabled={selectedElement.locked}
                        title="Thu nhỏ đối tượng (-10%)"
                        aria-label="Thu nhỏ"
                        onClick={() => scaleSelectedElement(-1)}
                        className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <Scaling className="w-3 h-3 text-[#D4A359] mx-0.5" />
                      <button
                        type="button"
                        disabled={selectedElement.locked}
                        title="Phóng to đối tượng (+10%)"
                        aria-label="Phóng to"
                        onClick={() => scaleSelectedElement(1)}
                        className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={selectedElement.locked}
                      title="Xoay đối tượng"
                      aria-label="Xoay"
                      onClick={(e) => toggleCtxPopover('rotate', e)}
                      className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer disabled:opacity-30 ${
                        ctxPopover?.id === 'rotate'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>

                    {selectedElement.kind === 'icon' && (
                      <button
                        type="button"
                        title="Đổi biểu tượng"
                        aria-label="Đổi biểu tượng"
                        onClick={toggleThemedIconPopover}
                        className={`w-7 h-7 rounded-lg border flex items-center justify-center cursor-pointer ${
                          iconPopoverLeft !== null
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D4A359]'
                        }`}
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      title="Nhân bản đối tượng"
                      aria-label="Nhân bản"
                      onClick={() => duplicateCustomElement(selectedElement.id)}
                      className="w-7 h-7 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={selectedElement.locked}
                      title="Xóa đối tượng"
                      aria-label="Xóa"
                      onClick={() => deleteCustomElement(selectedElement.id)}
                      className="w-7 h-7 rounded-lg bg-[#161920] hover:bg-red-500/20 disabled:opacity-30 border border-white/10 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>

                    {hasDeviceOverride && (
                      <button
                        type="button"
                        onClick={resetSelectedDeviceOverride}
                        title="Khôi phục vị trí theo Desktop"
                        className="h-7 px-2 rounded-lg bg-[#161920] hover:bg-[#1E222B] border border-white/10 text-[10px] text-[#E8C587] cursor-pointer whitespace-nowrap"
                      >
                        Desktop
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {/* STRUCTURED EXPORT BLOCK CONTEXTUAL BAR (WITH ORDER & ALIGNMENT MOVED UP) */}
                  <div className="flex items-center gap-1.5 shrink-0 pr-1.5 border-r border-white/10">
                    {selectedBlock === 'resolution_selector' ? (
                      <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : selectedBlock === 'header' ? (
                      <Type className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : selectedBlock === 'waiting_visual' ? (
                      <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : selectedBlock === 'progress_bar' ? (
                      <Loader2 className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : selectedBlock === 'waiting_hint' ? (
                      <MessageSquare className="w-3.5 h-3.5 text-[#D4A359]" />
                    ) : (
                      <MousePointerClick className="w-3.5 h-3.5 text-[#D4A359]" />
                    )}
                    <span className="text-[11px] font-semibold text-[#E8C587] whitespace-nowrap">
                      {selectedBlockTitle}
                    </span>
                  </div>

                  {/* Block Order Arrows + Text Alignment (Moved up from Tier 2, icon-only) */}
                  <div className="flex items-center gap-1 pr-1.5 border-r border-white/10 shrink-0">
                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10">
                      <button
                        type="button"
                        disabled={selectedOrderIndex <= 0}
                        onClick={() =>
                          selectedOrderIndex > 0 && moveBlock(selectedOrderIndex, -1)
                        }
                        title="Đưa khối lên trên"
                        aria-label="Đưa khối lên"
                        className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={
                          selectedOrderIndex === -1 ||
                          selectedOrderIndex >= activeBlockOrder.length - 1
                        }
                        onClick={() =>
                          selectedOrderIndex !== -1 &&
                          selectedOrderIndex < activeBlockOrder.length - 1 &&
                          moveBlock(selectedOrderIndex, 1)
                        }
                        title="Đưa khối xuống dưới"
                        aria-label="Đưa khối xuống"
                        className="w-6 h-6 rounded hover:bg-white/10 disabled:opacity-30 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10">
                      {(
                        [
                          { id: 'left', Icon: AlignLeft, title: 'Căn trái' },
                          { id: 'center', Icon: AlignCenter, title: 'Căn giữa' },
                          { id: 'right', Icon: AlignRight, title: 'Căn phải' },
                        ] as const
                      ).map(({ id, Icon, title }) => (
                        <button
                          key={id}
                          type="button"
                          title={title}
                          aria-label={title}
                          onClick={() => setDraft((p) => ({ ...p, textAlign: id }))}
                          className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                            draft.textAlign === id
                              ? 'bg-[#D4A359]/25 text-[#E8C587]'
                              : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                          }`}
                        >
                          <Icon className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedBlock === 'resolution_selector' && (
                    <>
                      <div
                        className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0"
                        title="Bố cục thẻ độ phân giải"
                      >
                        {(
                          [
                            { id: 'grid3', label: 'Bố cục 3 cột', Icon: LayoutGrid },
                            { id: 'list', label: 'Bố cục danh sách', Icon: List },
                          ] as const
                        ).map(({ id, label, Icon }) => (
                          <button
                            key={id}
                            type="button"
                            title={label}
                            aria-label={label}
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                resolutionCardStyle: id,
                              }))
                            }
                            className={`w-6 h-6 rounded flex items-center justify-center cursor-pointer ${
                              draft.resolutionCardStyle === id
                                ? 'bg-[#D4A359]/25 text-[#E8C587]'
                                : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                        {(['720p', '1080p', '4k'] as const).map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            title={`Đặt ${preset.toUpperCase()} làm mức khuyên dùng`}
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                resolutionRecommendedPreset: preset,
                              }))
                            }
                            className={`h-6 px-1.5 rounded text-[10.5px] font-mono-tabular cursor-pointer whitespace-nowrap ${
                              draft.resolutionRecommendedPreset === preset
                                ? 'bg-[#D4A359]/25 text-[#E8C587] font-semibold'
                                : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                            }`}
                          >
                            ★{preset.toUpperCase()}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        title="Ẩn/Hiện kích thước px"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            resolutionShowDimensions: !p.resolutionShowDimensions,
                          }))
                        }
                        className={`h-7 px-1.5 rounded-lg border text-[10.5px] font-mono-tabular cursor-pointer shrink-0 whitespace-nowrap ${
                          draft.resolutionShowDimensions
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        px
                      </button>

                      <button
                        type="button"
                        title="Ẩn/Hiện mô tả chất lượng"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            resolutionShowDescriptions: !p.resolutionShowDescriptions,
                          }))
                        }
                        className={`h-7 px-1.5 rounded-lg border text-[10.5px] cursor-pointer shrink-0 whitespace-nowrap ${
                          draft.resolutionShowDescriptions
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        Mô tả
                      </button>

                      <button
                        type="button"
                        title="Ẩn/Hiện ghi chú hiệu năng 4K"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            resolutionShowCapabilityNote: !p.resolutionShowCapabilityNote,
                          }))
                        }
                        className={`h-7 px-1.5 rounded-lg border text-[10.5px] cursor-pointer shrink-0 whitespace-nowrap ${
                          draft.resolutionShowCapabilityNote
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        Note 4K
                      </button>
                    </>
                  )}

                  {selectedBlock === 'waiting_visual' && (
                    <>
                      {activeScreen === 'setup' && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              setupShowVisualBlock: !p.setupShowVisualBlock,
                            }))
                          }
                          className={`h-8 px-2 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                            draft.setupShowVisualBlock
                              ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                              : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                          }`}
                        >
                          {draft.setupShowVisualBlock ? 'Đang hiện' : 'Đang ẩn'}
                        </button>
                      )}

                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                        {(
                          [
                            { id: 'minimal', label: 'Ẩn' },
                            { id: 'spinner', label: 'Vòng xoay' },
                            { id: 'pulse_logo', label: 'Logo' },
                            { id: 'banner', label: 'Banner' },
                          ] as const
                        ).map((opt) => {
                          const currentMode =
                            activeScreen === 'setup'
                              ? draft.setupVisualMode
                              : draft.waitingVisualMode;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() =>
                                setDraft((p) =>
                                  activeScreen === 'setup'
                                    ? { ...p, setupVisualMode: opt.id }
                                    : { ...p, waitingVisualMode: opt.id }
                                )
                              }
                              className={`h-7 px-2 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                                currentMode === opt.id
                                  ? 'bg-[#D4A359]/25 text-[#E8C587] font-semibold'
                                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {((activeScreen === 'setup'
                        ? draft.setupVisualMode
                        : draft.waitingVisualMode) === 'pulse_logo' ||
                        (activeScreen === 'setup'
                          ? draft.setupVisualMode
                          : draft.waitingVisualMode) === 'banner') && (
                        <button
                          type="button"
                          onClick={(e) => toggleCtxPopover('brand_asset', e)}
                          title="Chọn Logo / Ảnh từ Kho Assets"
                          className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
                            ctxPopover?.id === 'brand_asset'
                              ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                              : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#E5E7EB]'
                          }`}
                        >
                          <ImageIcon className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span className="max-w-[110px] truncate">
                            {(activeScreen === 'setup'
                              ? selectedSetupBrandAsset?.name
                              : selectedBrandAsset?.name) || 'Chọn Logo/Ảnh'}
                          </span>
                        </button>
                      )}
                    </>
                  )}

                  {selectedBlock === 'progress_bar' && (
                    <>
                      {activeScreen === 'setup' && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              setupShowProgressPreview: !p.setupShowProgressPreview,
                            }))
                          }
                          className={`h-8 px-2 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                            draft.setupShowProgressPreview
                              ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                              : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                          }`}
                        >
                          {draft.setupShowProgressPreview ? 'Đang hiện' : 'Đang ẩn'}
                        </button>
                      )}

                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[#161920] border border-white/10 shrink-0">
                        {(
                          [
                            { id: 'bar', label: 'Thẳng' },
                            { id: 'pill', label: 'Bo tròn' },
                            { id: 'segmented', label: '12 ô' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setDraft((p) => ({ ...p, progressStyle: opt.id }))
                            }
                            className={`h-7 px-2 rounded text-[11px] font-medium cursor-pointer whitespace-nowrap ${
                              draft.progressStyle === opt.id
                                ? 'bg-[#D4A359]/25 text-[#E8C587] font-semibold'
                                : 'text-[#9CA3AF] hover:text-white hover:bg-white/10'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>

                      <button
                        type="button"
                        onClick={(e) => toggleCtxPopover('progress_opts', e)}
                        title="Độ dày & vị trí thanh tiến trình"
                        className={`h-8 px-2 rounded-lg border text-[11px] font-medium flex items-center gap-1 cursor-pointer shrink-0 ${
                          ctxPopover?.id === 'progress_opts'
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                        }`}
                      >
                        <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Độ dày</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            showPercentBadge: !p.showPercentBadge,
                          }))
                        }
                        className={`h-8 px-2 rounded-lg border text-[11px] font-mono-tabular cursor-pointer shrink-0 ${
                          draft.showPercentBadge
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        %
                      </button>

                      {activeScreen === 'exporting' && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({
                              ...p,
                              showElapsedAndEta: !p.showElapsedAndEta,
                            }))
                          }
                          className={`h-8 px-2 rounded-lg border text-[11px] font-mono-tabular cursor-pointer shrink-0 ${
                            draft.showElapsedAndEta
                              ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                              : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                          }`}
                        >
                          ETA
                        </button>
                      )}
                    </>
                  )}

                  {selectedBlock === 'header' && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? {
                                ...p,
                                setupShowMetadataSummary: !p.setupShowMetadataSummary,
                              }
                            : { ...p, showMetadataSummary: !p.showMetadataSummary }
                        )
                      }
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                        (activeScreen === 'setup'
                          ? draft.setupShowMetadataSummary
                          : draft.showMetadataSummary)
                          ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                          : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                      }`}
                    >
                      Phụ đề thông số:{' '}
                      {(activeScreen === 'setup'
                        ? draft.setupShowMetadataSummary
                        : draft.showMetadataSummary)
                        ? 'Hiện'
                        : 'Ẩn'}
                    </button>
                  )}

                  {selectedBlock === 'waiting_hint' && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? { ...p, setupShowHint: !p.setupShowHint }
                            : { ...p, showWaitingHint: !p.showWaitingHint }
                        )
                      }
                      className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                        (activeScreen === 'setup'
                          ? draft.setupShowHint
                          : draft.showWaitingHint)
                          ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                          : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                      }`}
                    >
                      Hiển thị dòng nhắc:{' '}
                      {(activeScreen === 'setup'
                        ? draft.setupShowHint
                        : draft.showWaitingHint)
                        ? 'Bật'
                        : 'Tắt'}
                    </button>
                  )}

                  {selectedBlock === 'footer' &&
                    (activeScreen === 'setup' ? (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            startButtonShowResolution: !p.startButtonShowResolution,
                          }))
                        }
                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                          draft.startButtonShowResolution
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        Kèm độ phân giải trên nút:{' '}
                        {draft.startButtonShowResolution ? 'Bật' : 'Tắt'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({
                            ...p,
                            showCompletedPreview: !p.showCompletedPreview,
                          }))
                        }
                        className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium cursor-pointer shrink-0 whitespace-nowrap ${
                          draft.showCompletedPreview
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                            : 'bg-[#161920] border-white/10 text-[#9CA3AF]'
                        }`}
                      >
                        Khung xem lại MP4:{' '}
                        {draft.showCompletedPreview ? 'Bật' : 'Tắt'}
                      </button>
                    ))}

                  {/* Quick Theme / Palette Trigger */}
                  <div className="flex items-center gap-1 pl-1.5 border-l border-white/10 shrink-0">
                    <button
                      type="button"
                      title="Chỉnh màu hộp thoại, thẻ chờ & màu nhấn"
                      aria-label="Màu sắc"
                      onClick={(e) => toggleCtxPopover('colors', e)}
                      className={`relative w-8 h-8 rounded-lg border flex items-center justify-center cursor-pointer transition-colors ${
                        ctxPopover?.id === 'colors'
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#161920] hover:bg-[#1E222B] border-white/10 text-[#D1D5DB]'
                      }`}
                    >
                      <PaintBucket className="w-3.5 h-3.5" />
                      <span
                        className="absolute bottom-1 right-1 w-2 h-2 rounded-full border border-white/40"
                        style={{ backgroundColor: draft.accentColor }}
                      />
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* UNIFIED TOOLBAR POPOVERS */}
            {ctxPopover && (
              <div
                style={{ left: `${ctxPopover.left}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full mt-1.5 z-50 w-[264px] rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2.5"
              >
                {ctxPopover.id === 'colors' && (
                  <>
                    <div className="text-[11px] font-semibold text-[#E5E7EB]">
                      Bảng màu nhanh
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {THEME_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() =>
                            setDraft((p) => ({ ...p, ...preset.colors }))
                          }
                          className="min-h-[30px] px-2 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 flex items-center justify-between gap-1 text-[10.5px] text-[#E5E7EB] cursor-pointer"
                        >
                          <span className="truncate">{preset.label}</span>
                          <span
                            className="w-3 h-3 rounded-full border border-white/25 shrink-0"
                            style={{ backgroundColor: preset.colors.accentColor }}
                          />
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-white/10">
                      {(
                        [
                          { key: 'modalBgColor', label: 'Nền hộp' },
                          { key: 'cardBgColor', label: 'Nền thẻ' },
                          { key: 'accentColor', label: 'Màu nhấn' },
                          { key: 'textColor', label: 'Chữ chính' },
                        ] as const
                      ).map((c) => (
                        <label
                          key={c.key}
                          className="px-2 py-1 rounded bg-[#0B0C0E] border border-white/10 flex items-center justify-between text-[10.5px] cursor-pointer"
                        >
                          <span className="text-[#9CA3AF]">{c.label}</span>
                          <input
                            type="color"
                            value={draft[c.key]}
                            onChange={(e) =>
                              setDraft((p) => ({ ...p, [c.key]: e.target.value }))
                            }
                            className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                          />
                        </label>
                      ))}
                    </div>
                  </>
                )}

                {ctxPopover.id === 'brand_asset' && (
                  <div className="space-y-2">
                    <div className="text-[11px] font-semibold text-[#E5E7EB]">
                      Logo / Ảnh từ Kho Assets ({activeScreen === 'setup' ? 'Màn 1' : 'Màn 2'})
                    </div>
                    <div className="grid grid-cols-3 gap-1.5 max-h-[180px] overflow-y-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setDraft((p) =>
                            activeScreen === 'setup'
                              ? { ...p, setupBrandAssetId: undefined }
                              : { ...p, waitingBrandAssetId: undefined }
                          );
                          setCtxPopover(null);
                        }}
                        className={`p-2 rounded-lg border text-[10.5px] cursor-pointer ${
                          !(activeScreen === 'setup'
                            ? draft.setupBrandAssetId
                            : draft.waitingBrandAssetId)
                            ? 'border-[#D4A359] bg-[#D4A359]/15 text-[#E8C587]'
                            : 'border-white/10 bg-[#0B0C0E] text-[#9CA3AF]'
                        }`}
                      >
                        Mặc định
                      </button>
                      {imageAssets.map((asset) => {
                        const isPicked =
                          (activeScreen === 'setup'
                            ? draft.setupBrandAssetId
                            : draft.waitingBrandAssetId) === asset.id;
                        return (
                          <button
                            key={asset.id}
                            type="button"
                            onClick={() => {
                              setDraft((p) =>
                                activeScreen === 'setup'
                                  ? { ...p, setupBrandAssetId: asset.id }
                                  : { ...p, waitingBrandAssetId: asset.id }
                              );
                              setCtxPopover(null);
                            }}
                            title={asset.name}
                            className={`aspect-square rounded-lg border p-1 bg-[#0B0C0E] flex items-center justify-center overflow-hidden cursor-pointer ${
                              isPicked
                                ? 'border-[#D4A359] ring-1 ring-[#D4A359]'
                                : 'border-white/10 hover:border-white/30'
                            }`}
                        >
                          <img
                            src={asset.objectUrl}
                            alt={asset.name}
                            className="w-full h-full object-contain"
                          />
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {ctxPopover.id === 'progress_opts' && (
                  <div className="space-y-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Độ dày thanh tiến trình
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'sm', label: 'Mảnh' },
                            { id: 'md', label: 'Vừa' },
                            { id: 'lg', label: 'Dày' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              setDraft((p) => ({
                                ...p,
                                progressThickness: opt.id,
                              }))
                            }
                            className={`py-1 rounded border text-[10.5px] cursor-pointer ${
                              draft.progressThickness === opt.id
                                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1 pt-1.5 border-t border-white/10">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Vị trí thanh tiến trình
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'top', label: 'Trên' },
                            { id: 'middle', label: 'Giữa' },
                            { id: 'bottom', label: 'Dưới' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setProgressQuickPosition(opt.id)}
                            className={`py-1 rounded border text-[10.5px] cursor-pointer ${
                              progressQuickPos === opt.id
                                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-bold'
                                : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}

                {selectedElement && ctxPopover.id === 'text_size' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Cỡ chữ</span>
                      <span className="font-mono-tabular text-[#D4A359] font-semibold">
                        {selectedElement.fontSize ?? 16}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={80}
                      value={selectedElement.fontSize ?? 16}
                      onChange={(e) =>
                        updateCustomElement(
                          selectedElement.id,
                          { fontSize: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                )}

                {selectedElement &&
                  (ctxPopover.id === 'text_color' ||
                    ctxPopover.id === 'icon_color') && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-[#9CA3AF]">
                          {ctxPopover.id === 'icon_color'
                            ? 'Màu biểu tượng'
                            : 'Màu chữ'}
                        </span>
                        <input
                          type="color"
                          value={selectedElement.color || '#F5F5F7'}
                          onChange={(e) =>
                            updateCustomElement(
                              selectedElement.id,
                              { color: e.target.value },
                              false
                            )
                          }
                          className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_BRAND_COLORS.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            onClick={() =>
                              updateCustomElement(selectedElement.id, {
                                color: hex,
                              })
                            }
                            style={{ backgroundColor: hex }}
                            className={`w-6 h-6 rounded border cursor-pointer ${
                              selectedElement.color === hex
                                ? 'border-[#D4A359] ring-1 ring-[#D4A359]'
                                : 'border-white/25'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                {selectedElement && ctxPopover.id === 'icon_size' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Cỡ biểu tượng</span>
                      <span className="font-mono-tabular text-[#D4A359] font-semibold">
                        {selectedElement.fontSize ?? 32}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={14}
                      max={96}
                      value={selectedElement.fontSize ?? 32}
                      onChange={(e) =>
                        updateCustomElement(
                          selectedElement.id,
                          { fontSize: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                )}

                {selectedElement && ctxPopover.id === 'bg_color' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Màu nền</span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              bgOpacity: 0,
                            })
                          }
                          className="px-1.5 py-0.5 rounded bg-[#0B0C0E] border border-white/10 text-[10px] text-[#9CA3AF] hover:text-white cursor-pointer flex items-center gap-1"
                        >
                          <Ban className="w-2.5 h-2.5" />
                          <span>Trong suốt</span>
                        </button>
                        <input
                          type="color"
                          value={selectedElement.bgColor || '#14161B'}
                          onChange={(e) =>
                            updateCustomElement(
                              selectedElement.id,
                              {
                                bgColor: e.target.value,
                                bgOpacity:
                                  (selectedElement.bgOpacity ?? 0) === 0
                                    ? 0.85
                                    : selectedElement.bgOpacity,
                              },
                              false
                            )
                          }
                          className="w-7 h-5 bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {QUICK_BRAND_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              bgColor: hex,
                              bgOpacity:
                                (selectedElement.bgOpacity ?? 0) === 0
                                  ? 0.85
                                  : selectedElement.bgOpacity,
                            })
                          }
                          style={{ backgroundColor: hex }}
                          className="w-6 h-6 rounded border border-white/25 cursor-pointer"
                        />
                      ))}
                    </div>
                    <div className="pt-1 border-t border-white/10 space-y-1">
                      <div className="flex justify-between text-[10.5px] text-[#9CA3AF]">
                        <span>Độ đậm nền</span>
                        <span className="font-mono-tabular text-[#D4A359]">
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
                          updateCustomElement(
                            selectedElement.id,
                            { bgOpacity: Number(e.target.value) },
                            false
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </div>
                  </div>
                )}

                {selectedElement && ctxPopover.id === 'border_style' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Độ dày viền</span>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono-tabular text-[#D4A359]">
                          {selectedElement.borderWidth ?? 0}px
                        </span>
                        <input
                          type="color"
                          value={selectedElement.borderColor || '#FFFFFF'}
                          onChange={(e) =>
                            updateCustomElement(
                              selectedElement.id,
                              { borderColor: e.target.value },
                              false
                            )
                          }
                          className="w-6 h-5 bg-transparent border-0 cursor-pointer"
                        />
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={8}
                      value={selectedElement.borderWidth ?? 0}
                      onChange={(e) =>
                        updateCustomElement(
                          selectedElement.id,
                          { borderWidth: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                )}

                {selectedElement && ctxPopover.id === 'corner_radius' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Bo góc</span>
                      <span className="font-mono-tabular text-[#D4A359]">
                        {selectedElement.borderRadius ?? 12}px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={99}
                      value={Math.min(99, selectedElement.borderRadius ?? 12)}
                      onChange={(e) =>
                        updateCustomElement(
                          selectedElement.id,
                          { borderRadius: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                )}

                {selectedElement && ctxPopover.id === 'opacity' && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Độ mờ đối tượng</span>
                      <span className="font-mono-tabular text-[#D4A359]">
                        {Math.round(selectedElement.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={selectedElement.opacity}
                      onChange={(e) =>
                        updateCustomElement(
                          selectedElement.id,
                          { opacity: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                  </div>
                )}

                {selectedElement && ctxPopover.id === 'rotate' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-[#9CA3AF]">Góc xoay</span>
                      <span className="font-mono-tabular text-[#D4A359] font-semibold">
                        {selectedElement.rotation ?? 0}°
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-180}
                      max={180}
                      value={selectedElement.rotation ?? 0}
                      onChange={(e) =>
                        updateCustomElement(
                          selectedElement.id,
                          { rotation: Number(e.target.value) },
                          false
                        )
                      }
                      className="studio-slider w-full"
                    />
                    <div className="flex items-center gap-1">
                      {[-45, 0, 45, 90].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() =>
                            updateCustomElement(selectedElement.id, {
                              rotation: deg,
                            })
                          }
                          className="flex-1 py-1 rounded bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 text-[10px] font-mono-tabular text-[#D1D5DB] cursor-pointer"
                        >
                          {deg}°
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {iconPopoverLeft !== null && selectedElement?.kind === 'icon' && (
              <div
                style={{ left: `${iconPopoverLeft}px` }}
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-full mt-1.5 z-50 w-[320px] rounded-xl bg-[#161920]/98 backdrop-blur-md border border-white/15 shadow-2xl p-2.5 space-y-2"
              >
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setIconCategory(cat.id)}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-semibold cursor-pointer whitespace-nowrap ${
                        iconCategory === cat.id
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-6 gap-1.5 max-h-[180px] overflow-y-auto">
                  {filteredBrandIcons.map((ico) => (
                    <button
                      key={ico.id}
                      type="button"
                      title={ico.label}
                      onClick={() => {
                        updateCustomElement(selectedElement.id, {
                          iconId: ico.id,
                          name: ico.label,
                        });
                        setIconPopoverLeft(null);
                      }}
                      className={`aspect-square rounded-lg border flex items-center justify-center cursor-pointer ${
                        selectedElement.iconId === ico.id
                          ? 'border-[#D4A359] bg-[#D4A359]/20 text-[#E8C587]'
                          : 'border-white/10 bg-[#0B0C0E] text-[#D1D5DB] hover:border-white/30'
                      }`}
                    >
                      {renderSplashVectorIcon(ico.id, 'w-4 h-4')}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* TIER 2: INLINE CONTENT EDITOR BAR (FOR CUSTOM TEXT OR STRUCTURED BLOCKS) */}
          <div className="px-2.5 py-1 border-b border-white/10 bg-[#0F1116] flex items-center gap-2 shrink-0">
            <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
            {selectedElement ? (
              selectedElement.kind === 'text' ? (
                <div className="flex-1 min-w-0 relative flex items-center">
                  <input
                    type="text"
                    value={selectedElement.text ?? ''}
                    onChange={(e) => {
                      const key = `el:${selectedElement.id}`;
                      const shouldRecord = contentBarUndoKeyRef.current !== key;
                      if (shouldRecord) contentBarUndoKeyRef.current = key;
                      updateCustomElement(
                        selectedElement.id,
                        { text: e.target.value },
                        shouldRecord
                      );
                    }}
                    placeholder="Nhập nội dung chữ trực tiếp..."
                    className="w-full min-h-[30px] px-2.5 pr-7 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs font-medium text-[#F5F5F7]"
                  />
                  {(selectedElement.text ?? '').length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        updateCustomElement(selectedElement.id, { text: '' })
                      }
                      className="absolute right-1.5 w-5 h-5 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </div>
              ) : (
                <div className="flex-1 min-w-0 flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                  <span className="truncate">
                    Đang chọn <strong className="text-[#E5E7EB]">{selectedElement.name}</strong> · Kéo trực tiếp trên bảng để đặt vào vị trí bất kỳ
                  </span>
                  <span className="font-mono-tabular text-[#D4A359] shrink-0">
                    X {Math.round(selectedElement.x)}% · Y {Math.round(selectedElement.y)}%
                  </span>
                </div>
              )
            ) : (
              <>
                {selectedBlock === 'resolution_selector' && (
                  <div className="flex-1 min-w-0 flex items-center gap-2">
                    <input
                      type="text"
                      value={draft.resolutionSectionTitle}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          resolutionSectionTitle: e.target.value,
                        }))
                      }
                      placeholder="Tiêu đề khối chọn độ phân giải..."
                      className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs font-semibold text-[#F5F5F7]"
                    />
                    <input
                      type="text"
                      value={draft.resolutionRecommendedBadgeText}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          resolutionRecommendedBadgeText: e.target.value,
                        }))
                      }
                      placeholder="Nhãn chuẩn (VD: Chuẩn)..."
                      className="hidden sm:block w-40 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#E8C587]"
                    />
                  </div>
                )}

                {selectedBlock === 'header' && (
                  <div className="flex-1 min-w-0 flex items-center gap-2">
                    <input
                      type="text"
                      value={
                        activeScreen === 'setup'
                          ? draft.setupHeaderTitle
                          : draft.headerTitle
                      }
                      onChange={(e) =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? { ...p, setupHeaderTitle: e.target.value }
                            : { ...p, headerTitle: e.target.value }
                        )
                      }
                      placeholder={
                        activeScreen === 'setup'
                          ? 'Tiêu đề Màn 1 (Chọn độ phân giải)...'
                          : 'Tiêu đề Màn 2 (Đang xuất)...'
                      }
                      className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs font-semibold text-[#F5F5F7]"
                    />
                    <input
                      type="text"
                      value={
                        activeScreen === 'setup'
                          ? draft.setupHeaderSubtitle
                          : draft.headerSubtitle
                      }
                      onChange={(e) =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? { ...p, setupHeaderSubtitle: e.target.value }
                            : { ...p, headerSubtitle: e.target.value }
                        )
                      }
                      placeholder="Phụ đề ({quality} · {resolution} · {duration})..."
                      className="hidden sm:block flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#D1D5DB]"
                    />
                  </div>
                )}

                {selectedBlock === 'waiting_visual' && (
                  <div className="flex-1 min-w-0 flex items-center gap-2">
                    <input
                      type="text"
                      value={
                        activeScreen === 'setup'
                          ? draft.setupVisualTitle
                          : draft.waitingBannerHeadline
                      }
                      onChange={(e) =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? { ...p, setupVisualTitle: e.target.value }
                            : { ...p, waitingBannerHeadline: e.target.value }
                        )
                      }
                      placeholder={
                        activeScreen === 'setup'
                          ? 'Tiêu đề thẻ thương hiệu Màn 1...'
                          : 'Tiêu đề khối chờ Màn 2...'
                      }
                      className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs font-semibold text-[#F5F5F7]"
                    />
                    <input
                      type="text"
                      value={
                        activeScreen === 'setup'
                          ? draft.setupVisualSubline
                          : draft.waitingBannerSubline
                      }
                      onChange={(e) =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? { ...p, setupVisualSubline: e.target.value }
                            : { ...p, waitingBannerSubline: e.target.value }
                        )
                      }
                      placeholder="Mô tả phụ..."
                      className="hidden sm:block flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#D1D5DB]"
                    />
                  </div>
                )}

                {selectedBlock === 'progress_bar' &&
                  (activeScreen === 'setup' ? (
                    <div className="flex-1 min-w-0 relative flex items-center">
                      <input
                        type="text"
                        value={draft.setupIdleStageText}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            setupIdleStageText: e.target.value,
                          }))
                        }
                        placeholder="Trạng thái chờ trên Màn 1 (VD: Chọn độ phân giải mong muốn...)"
                        className="w-full min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                      />
                    </div>
                  ) : (
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <input
                        type="text"
                        value={draft.encodingText}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            encodingText: e.target.value,
                          }))
                        }
                        placeholder="Text khi đang xuất (để trống để hiện trạng thái mặc định)..."
                        className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                      />
                      <input
                        type="text"
                        value={draft.doneText}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, doneText: e.target.value }))
                        }
                        placeholder="Text khi xuất xong..."
                        className="hidden sm:block w-52 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-emerald-300"
                      />
                    </div>
                  ))}

                {selectedBlock === 'waiting_hint' && (
                  <div className="flex-1 min-w-0 relative flex items-center">
                    <input
                      type="text"
                      value={
                        activeScreen === 'setup'
                          ? draft.setupHintText
                          : draft.waitingHintText
                      }
                      onChange={(e) =>
                        setDraft((p) =>
                          activeScreen === 'setup'
                            ? { ...p, setupHintText: e.target.value }
                            : { ...p, waitingHintText: e.target.value }
                        )
                      }
                      placeholder={
                        activeScreen === 'setup'
                          ? 'Nhập dòng gợi ý cho Màn 1 (Chọn độ phân giải)...'
                          : 'Nhập dòng nhắc nhở cho Màn 2 (Đang xuất)...'
                      }
                      className="w-full min-h-[30px] px-2.5 pr-7 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                    />
                    {(activeScreen === 'setup'
                      ? draft.setupHintText
                      : draft.waitingHintText
                    ).length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((p) =>
                            activeScreen === 'setup'
                              ? { ...p, setupHintText: '' }
                              : { ...p, waitingHintText: '' }
                          )
                        }
                        className="absolute right-1.5 w-5 h-5 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {selectedBlock === 'footer' &&
                  (activeScreen === 'setup' ? (
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <input
                        type="text"
                        value={draft.startButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            startButtonLabel: e.target.value,
                          }))
                        }
                        placeholder="Nhãn nút Xuất MP4..."
                        className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs font-semibold text-[#E8C587]"
                      />
                      <input
                        type="text"
                        value={draft.setupCloseButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            setupCloseButtonLabel: e.target.value,
                          }))
                        }
                        placeholder="Nhãn nút Đóng Màn 1..."
                        className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                      />
                    </div>
                  ) : (
                    <div className="flex-1 min-w-0 flex items-center gap-2">
                      <input
                        type="text"
                        value={draft.cancelButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            cancelButtonLabel: e.target.value,
                          }))
                        }
                        placeholder="Nhãn nút Hủy..."
                        className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                      />
                      <input
                        type="text"
                        value={draft.closeButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            closeButtonLabel: e.target.value,
                          }))
                        }
                        placeholder="Nhãn nút Đóng..."
                        className="flex-1 min-w-0 min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/15 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
                      />
                    </div>
                  ))}
              </>
            )}
          </div>

          {/* CENTER INTERACTIVE DEVICE STAGE (AUTO-FIT + UNCLIPPED FULL SCROLL) */}
          <div
            ref={stageViewportRef}
            className="flex-1 min-h-0 overflow-auto p-2 sm:p-3 flex flex-col"
          >
            <div className="my-auto mx-auto shrink-0 flex flex-col items-center gap-2">
              <div
                style={{
                  width: `${scaledFrameW}px`,
                  height: `${scaledFrameH}px`,
                }}
                className="relative shrink-0"
              >
                <div
                  ref={frameMeasureRef}
                  style={{
                    width: `${deviceSpec.baseWidth}px`,
                    transform: `scale(${effectiveScale})`,
                    transformOrigin: 'top left',
                  }}
                  className={`absolute top-0 left-0 ${deviceSpec.frameClass}`}
                >
                  <div className={deviceSpec.modalWrapClass}>
                    <ExportScreenBody
                      config={draft}
                      brandImageUrl={selectedBrandAsset?.objectUrl}
                      setupBrandImageUrl={selectedSetupBrandAsset?.objectUrl}
                      brandAssets={brandAssets}
                      qualityLabel={EXPORT_RESOLUTION_SPECS[previewResolution].label}
                      resolutionText={`${previewResolutionCaps[previewResolution].width}×${previewResolutionCaps[previewResolution].height}`}
                      durationText="00:24"
                      status={activeScreen === 'setup' ? 'idle' : previewState}
                      percent={
                        activeScreen === 'setup'
                          ? 0
                          : previewState === 'done'
                          ? 100
                          : previewPercent
                      }
                      engineStageLabel={
                        activeScreen === 'setup'
                          ? draft.setupIdleStageText
                          : previewState === 'done'
                          ? draft.doneText
                          : 'Đang mã hóa khung hình...'
                      }
                      elapsedSec={12.4}
                      etaText={
                        activeScreen === 'setup' || previewState === 'done'
                          ? ''
                          : 'Còn ~7s'
                      }
                      outputBlobSize={14_800_000}
                      elapsedMs={18_600}
                      selectedResolution={previewResolution}
                      resolutionCapabilities={previewResolutionCaps}
                      onChangeResolution={(res) => setPreviewResolution(res)}
                      onClose={() => {}}
                      onCancel={() => {}}
                      previewMode
                      deviceMode={previewDevice}
                      interactive
                      showSelectionHandles={showCanvasHandles}
                      selectedBlockId={selectedBlock}
                      selectedElementId={selectedElementId}
                      editingElementId={editingElementId}
                      snapGuides={snapGuides}
                      dropHighlight={dropHighlight}
                      onSelectBlock={(blk) => {
                        setSelectedBlock(blk);
                        setSelectedElementId(null);
                        setShowCanvasHandles(false);
                        setRightTab('design');
                      }}
                      onSelectElement={(id) => {
                        setSelectedElementId(id);
                        if (id) {
                          setShowCanvasHandles(true);
                          setRightTab('design');
                        }
                      }}
                      onStartInlineEdit={(id) => setEditingElementId(id)}
                      onCommitInlineEdit={(id, nextText) => {
                        updateCustomElement(id, { text: nextText });
                        setEditingElementId(null);
                      }}
                      onCancelInlineEdit={() => setEditingElementId(null)}
                      onElementPointerDown={handleElementPointerDown}
                      onStageRef={(el) => {
                        stageElRef.current = el;
                      }}
                      onStageDragOver={handleStageDragOver}
                      onStageDragLeave={handleStageDragLeave}
                      onStageDrop={(e) => void handleStageDrop(e)}
                    />
                  </div>
                </div>
              </div>

              {showProgressSlider && (
                <div className="w-full max-w-[440px] shrink-0 px-3 py-1 rounded-xl bg-[#111317] border border-white/10 flex items-center gap-2.5 text-[11px] text-[#9CA3AF]">
                  <span className="whitespace-nowrap">Thử tiến trình:</span>
                  <input
                    type="range"
                    min={5}
                    max={99}
                    value={previewPercent}
                    onChange={(e) => setPreviewPercent(Number(e.target.value))}
                    className="studio-slider flex-1"
                  />
                  <span className="font-mono-tabular text-[#D4A359] font-semibold w-9 text-right">
                    {previewPercent}%
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* EXPANDABLE QUICK-ADD TRAYS (IMAGE / ICON / VISIBILITY) */}
          {quickAddTray === 'images' && (
            <div className="px-3 py-2.5 border-t border-white/10 bg-[#12141A] space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[#E8C587]">
                  Kéo thả ảnh vào bảng xuất hoặc nhấn để chèn
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={uploadingImage}
                    onClick={() => elementImgInputRef.current?.click()}
                    className="min-h-[28px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-bold text-[#0B0C0E] flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>{uploadingImage ? 'Đang tải...' : 'Tải ảnh lên'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickAddTray('none')}
                    className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              {imageAssets.length === 0 ? (
                <div className="text-[11px] text-[#9CA3AF] py-1">
                  Chưa có ảnh trong Kho Assets. Nhấn &quot;Tải ảnh lên&quot; hoặc kéo file ảnh từ máy tính thả trực tiếp vào bảng Xuất Video.
                </div>
              ) : (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {imageAssets.map((asset) => (
                    <button
                      key={asset.id}
                      type="button"
                      draggable
                      onDragStart={makeDragStart({
                        kind: 'brand_asset',
                        assetId: asset.id,
                        name: asset.name,
                      })}
                      onClick={() => addAssetImageElementAt(asset)}
                      title={`Kéo vào bảng hoặc nhấn để chèn "${asset.name}"`}
                      className="w-14 h-14 rounded-lg border border-white/15 hover:border-[#D4A359] bg-[#0B0C0E] p-1 shrink-0 overflow-hidden cursor-grab active:cursor-grabbing flex flex-col items-center justify-center"
                    >
                      <img
                        src={asset.objectUrl}
                        alt={asset.name}
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {quickAddTray === 'icons' && (
            <div className="px-3 py-2.5 border-t border-white/10 bg-[#12141A] space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                  {LOWER_THIRD_ICON_CATEGORIES.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setIconCategory(cat.id)}
                      className={`px-2 py-1 rounded-md text-[10.5px] font-semibold cursor-pointer whitespace-nowrap ${
                        iconCategory === cat.id
                          ? 'bg-[#D4A359] text-[#0B0C0E]'
                          : 'bg-[#0B0C0E] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setQuickAddTray('none')}
                  className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                {filteredBrandIcons.map((ico) => (
                  <button
                    key={ico.id}
                    type="button"
                    draggable
                    onDragStart={makeDragStart({
                      kind: 'icon',
                      iconId: ico.id,
                      label: ico.label,
                    })}
                    onClick={() => addIconElementAt(ico.id, ico.label)}
                    title={`Kéo vào bảng hoặc nhấn để chèn ${ico.label}`}
                    className="w-10 h-10 rounded-lg border border-white/12 hover:border-[#D4A359] bg-[#0B0C0E] text-[#E8C587] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing"
                  >
                    {renderSplashVectorIcon(ico.id, 'w-4 h-4')}
                  </button>
                ))}
              </div>
            </div>
          )}

          {quickAddTray === 'visibility' && (
            <div className="px-3 py-2 border-t border-white/10 bg-[#12141A] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {(activeScreen === 'setup'
                  ? ([
                      { key: 'setupShowMetadataSummary', label: 'Thông số' },
                      { key: 'resolutionShowDimensions', label: 'Kích thước px' },
                      { key: 'resolutionShowDescriptions', label: 'Mô tả thẻ' },
                      { key: 'resolutionShowCapabilityNote', label: 'Ghi chú 4K' },
                      { key: 'setupShowVisualBlock', label: 'Khối thương hiệu' },
                      { key: 'setupShowProgressPreview', label: 'Thanh chờ 0%' },
                      { key: 'setupShowHint', label: 'Dòng gợi ý' },
                      { key: 'startButtonShowResolution', label: 'Nút kèm độ phân giải' },
                    ] as const)
                  : ([
                      { key: 'showMetadataSummary', label: 'Thông số' },
                      { key: 'showPercentBadge', label: 'Phần trăm %' },
                      { key: 'showElapsedAndEta', label: 'ETA' },
                      { key: 'showWaitingHint', label: 'Nhắc nhở' },
                      { key: 'showCompletedPreview', label: 'Xem lại MP4' },
                    ] as const)
                ).map((item) => {
                  const active = draft[item.key];
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() =>
                        setDraft((p) => ({ ...p, [item.key]: !p[item.key] }))
                      }
                      className={`min-h-[28px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                          : 'bg-[#1B1E25] border-white/10 text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {active ? (
                        <Eye className="w-3 h-3" />
                      ) : (
                        <EyeOff className="w-3 h-3" />
                      )}
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => setQuickAddTray('none')}
                className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* BOTTOM QUICK-ADD BAR (DRAG OR CLICK TO INSERT ANYWHERE) */}
          <div className="px-2.5 py-1 border-t border-white/10 bg-[#101216] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                draggable
                onDragStart={makeDragStart({ kind: 'text' })}
                onClick={() => addTextElementAt()}
                title="Nhấn hoặc kéo thả vào bảng để chèn chữ"
                className="min-h-[26px] px-2 rounded-md bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10.5px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Type className="w-3 h-3 text-[#D4A359]" />
                <span>Chèn chữ</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((t) => (t === 'images' ? 'none' : 'images'))
                }
                title="Mở kho ảnh & tải ảnh để kéo thả vào bảng"
                className={`min-h-[26px] px-2 rounded-md border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'images'
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#E5E7EB]'
                }`}
              >
                <ImageIcon
                  className={`w-3 h-3 ${
                    quickAddTray === 'images' ? 'text-[#0B0C0E]' : 'text-[#D4A359]'
                  }`}
                />
                <span>Image</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((t) => (t === 'icons' ? 'none' : 'icons'))
                }
                title="Chèn biểu tượng Office / Home / Business"
                className={`min-h-[26px] px-2 rounded-md border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'icons'
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#E5E7EB]'
                }`}
              >
                <Sparkles
                  className={`w-3 h-3 ${
                    quickAddTray === 'icons' ? 'text-[#0B0C0E]' : 'text-[#D4A359]'
                  }`}
                />
                <span>Biểu tượng</span>
              </button>

              <button
                type="button"
                draggable
                onDragStart={makeDragStart({
                  kind: 'shape',
                  shapeStyle: 'rounded',
                })}
                onClick={() => addShapeElementAt('rounded')}
                className="min-h-[26px] px-2 rounded-md bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10.5px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Square className="w-3 h-3 text-[#D4A359]" />
                <span>Thẻ nền</span>
              </button>

              <button
                type="button"
                draggable
                onDragStart={makeDragStart({ kind: 'shape', shapeStyle: 'line' })}
                onClick={() => addShapeElementAt('line')}
                className="min-h-[26px] px-2 rounded-md bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10.5px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Minus className="w-3 h-3 text-[#D4A359]" />
                <span>Thanh màu</span>
              </button>

              <button
                type="button"
                draggable
                onDragStart={makeDragStart({
                  kind: 'shape',
                  shapeStyle: 'circle',
                })}
                onClick={() => addShapeElementAt('circle')}
                className="min-h-[26px] px-2 rounded-md bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10.5px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Circle className="w-3 h-3 text-[#D4A359]" />
                <span>Hình tròn</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setQuickAddTray((t) =>
                    t === 'visibility' ? 'none' : 'visibility'
                  )
                }
                className={`min-h-[26px] px-2 rounded-md border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  quickAddTray === 'visibility'
                    ? 'bg-[#D4A359]/25 border-[#D4A359] text-[#E8C587]'
                    : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#9CA3AF]'
                }`}
              >
                <Eye className="w-3 h-3" />
                <span>Ẩn/Hiện mục</span>
              </button>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div
                className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0B0C0E] border border-white/10"
                role="group"
                aria-label="Thu phóng khung xem trước"
              >
                <button
                  type="button"
                  onClick={() =>
                    setStageZoom(
                      Math.round(clamp(effectiveScale - 0.1, 0.4, 1.25) * 100) / 100
                    )
                  }
                  title="Thu nhỏ khung xem"
                  className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => setStageZoom('fit')}
                  title="Tự động thu vừa khung nhìn"
                  className={`h-6 px-1.5 rounded text-[10px] font-semibold cursor-pointer whitespace-nowrap ${
                    stageZoom === 'fit'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#D1D5DB] hover:bg-white/10'
                  }`}
                >
                  Vừa
                </button>
                <button
                  type="button"
                  onClick={() => setStageZoom(1)}
                  title="Xem đúng kích thước thật 100% (kéo cuộn lên xuống)"
                  className={`h-6 px-1.5 rounded text-[10px] font-mono-tabular font-semibold cursor-pointer whitespace-nowrap ${
                    stageZoom === 1
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : stageZoom !== 'fit'
                      ? 'bg-white/15 text-[#E8C587]'
                      : 'text-[#9CA3AF] hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {stageZoom === 'fit'
                    ? `${Math.round(fitScale * 100)}% · 100%`
                    : `${Math.round(effectiveScale * 100)}%`}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setStageZoom(
                      Math.round(clamp(effectiveScale + 0.1, 0.4, 1.25) * 100) / 100
                    )
                  }
                  title="Phóng to khung xem"
                  className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <span className="text-[10.5px] font-mono-tabular text-[#D4A359] shrink-0 hidden sm:inline">
                {deviceSpec.ratioHint}
              </span>
            </div>
          </div>
        </section>

        {/* RIGHT SIDE: LAYER STACK + PROPERTIES / COLOR & COPY */}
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
              onClick={() => setRightTab('theme')}
              className={`py-2.5 text-xs font-semibold flex items-center justify-center gap-1.5 border-b-2 cursor-pointer transition-colors whitespace-nowrap ${
                rightTab === 'theme'
                  ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
              }`}
            >
              <Palette className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Màu sắc &amp; Nội dung</span>
            </button>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto">
            {rightTab === 'design' ? (
              <div className="flex flex-col divide-y divide-white/10">
                {/* 1. CUSTOM FREE-FORM LAYER STACK */}
                <div className="p-3 space-y-2 bg-[#12141A]">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span className="text-xs font-display font-bold text-[#F5F5F7]">
                        Layer tự do (Kéo thả)
                      </span>
                      <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        · {customElements.length}
                      </span>
                    </div>
                    <span className="text-[10px] text-[#9CA3AF]">
                      {activeScreen === 'setup' ? 'Đang sửa Màn 1' : 'Đang sửa Màn 2'}
                    </span>
                  </div>

                  {customElements.length === 0 ? (
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-dashed border-white/12 text-[11px] text-[#9CA3AF] leading-relaxed">
                      Chưa có lớp tự do nào. Kéo thả ảnh từ máy tính hoặc chọn <strong className="text-[#E5E7EB]">Chèn chữ · Image · Biểu tượng</strong> ở thanh dưới để đặt vào bất kỳ vị trí nào trên bảng xuất.
                    </div>
                  ) : (
                    <div className="space-y-1 max-h-[210px] overflow-y-auto pr-0.5">
                      {[...customElements].reverse().map((el) => {
                        const isSel = selectedElementId === el.id;
                        const scope = el.exportScreenScope ?? 'both';
                        const scopeLabel =
                          scope === 'setup'
                            ? 'Màn 1'
                            : scope === 'exporting'
                            ? 'Màn 2'
                            : 'Cả 2 màn';
                        const visibleOnCurrent =
                          scope === 'both' || scope === activeScreen;
                        return (
                          <div
                            key={el.id}
                            onClick={() => {
                              if (scope === 'setup' || scope === 'exporting') {
                                if (scope !== activeScreen) {
                                  switchActiveScreen(scope);
                                }
                              }
                              setSelectedElementId(el.id);
                              setShowCanvasHandles(false);
                            }}
                            className={`px-2 py-1.5 rounded-lg border flex items-center gap-1.5 cursor-pointer transition-colors ${
                              isSel
                                ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                                : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                            } ${!el.visible || !visibleOnCurrent ? 'opacity-55' : ''}`}
                          >
                            {el.kind === 'text' ? (
                              <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                            ) : el.kind === 'image' ? (
                              <ImageIcon className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                            ) : el.kind === 'icon' ? (
                              <Sparkles className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                            ) : (
                              <Shapes className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                            )}

                            <div className="flex-1 min-w-0">
                              <div className="text-[11px] font-semibold truncate">
                                {el.name}
                              </div>
                              <div className="text-[10px] text-[#9CA3AF] truncate">
                                {getCustomElementKindLabel(el.kind)} ·{' '}
                                {el.layerPlacement === 'behind'
                                  ? 'Nền sau'
                                  : 'Nổi trước'}{' '}
                                ·{' '}
                                <span
                                  className={
                                    scope === 'both'
                                      ? 'text-[#D1D5DB]'
                                      : 'text-[#E8C587]'
                                  }
                                >
                                  {scopeLabel}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-0.5 shrink-0">
                              <button
                                type="button"
                                title="Lên trên cùng"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  reorderCustomElement(el.id, 'front');
                                }}
                                className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowUpToLine className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Lên 1 lớp"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  reorderCustomElement(el.id, 'up');
                                }}
                                className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Xuống 1 lớp"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  reorderCustomElement(el.id, 'down');
                                }}
                                className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title="Xuống dưới cùng"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  reorderCustomElement(el.id, 'back');
                                }}
                                className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                <ArrowDownToLine className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                title={el.visible ? 'Ẩn' : 'Hiện'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateCustomElement(el.id, {
                                    visible: !el.visible,
                                  });
                                }}
                                className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                {el.visible ? (
                                  <Eye className="w-3 h-3" />
                                ) : (
                                  <EyeOff className="w-3 h-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                title={el.locked ? 'Mở khóa' : 'Khóa vị trí'}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  updateCustomElement(el.id, {
                                    locked: !el.locked,
                                  });
                                }}
                                className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
                              >
                                {el.locked ? (
                                  <Lock className="w-3 h-3 text-[#D4A359]" />
                                ) : (
                                  <Unlock className="w-3 h-3" />
                                )}
                              </button>
                              <button
                                type="button"
                                title="Xóa lớp"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  deleteCustomElement(el.id);
                                }}
                                className="p-1 rounded hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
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

                {/* 2. STRUCTURED EXPORT BLOCKS STACK */}
                <div className="p-3 space-y-2 bg-[#12141A]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-display font-bold text-[#F5F5F7]">
                      {activeScreen === 'setup'
                        ? 'Khối Màn 1: Chọn độ phân giải'
                        : 'Khối Màn 2: Đang xuất video'}
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                      {activeBlockOrder.length + 2} khối
                    </span>
                  </div>

                  <div className="space-y-1">
                    {/* Header Block */}
                    <div
                      onClick={() => {
                        setSelectedBlock('header');
                        setSelectedElementId(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                        selectedElementId === null && selectedBlock === 'header'
                          ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                      }`}
                    >
                      <Type className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] font-semibold truncate">
                          {(activeScreen === 'setup'
                            ? draft.setupHeaderTitle
                            : draft.headerTitle) || 'Tiêu đề hộp thoại'}
                        </div>
                        <div className="text-[10px] text-[#9CA3AF] truncate">
                          {activeScreen === 'setup'
                            ? 'Tiêu đề & Thông số chuẩn bị xuất'
                            : 'Tiêu đề & Thông số lúc đang xuất'}
                        </div>
                      </div>
                    </div>

                    {activeBlockOrder.map((blockId, index) => {
                      const meta = BLOCK_LABELS[blockId];
                      const active =
                        selectedElementId === null && selectedBlock === blockId;
                      const isHidden =
                        activeScreen === 'setup'
                          ? (blockId === 'waiting_visual' &&
                              (!draft.setupShowVisualBlock ||
                                draft.setupVisualMode === 'minimal')) ||
                            (blockId === 'progress_bar' &&
                              !draft.setupShowProgressPreview) ||
                            (blockId === 'waiting_hint' && !draft.setupShowHint)
                          : (blockId === 'waiting_visual' &&
                              draft.waitingVisualMode === 'minimal') ||
                            (blockId === 'waiting_hint' &&
                              !draft.showWaitingHint);

                      return (
                        <div
                          key={blockId}
                          onClick={() => {
                            setSelectedBlock(blockId);
                            setSelectedElementId(null);
                          }}
                          className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                              : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                          } ${isHidden ? 'opacity-55' : ''}`}
                        >
                          {blockId === 'resolution_selector' ? (
                            <Sliders className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                          ) : blockId === 'waiting_visual' ? (
                            <Sparkles className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                          ) : blockId === 'progress_bar' ? (
                            <Loader2 className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                          ) : (
                            <MessageSquare className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                          )}
                          <div className="flex-1 min-w-0">
                            <div className="text-[11px] font-semibold truncate">
                              {index + 1}. {meta.title}
                            </div>
                            <div className="text-[10px] text-[#9CA3AF] truncate">
                              {isHidden ? 'Đang ẩn · ' : ''}
                              {meta.desc}
                            </div>
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            <button
                              type="button"
                              disabled={index === 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveBlock(index, -1);
                              }}
                              title="Đưa lên"
                              className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={index === activeBlockOrder.length - 1}
                              onClick={(e) => {
                                e.stopPropagation();
                                moveBlock(index, 1);
                              }}
                              title="Đưa xuống"
                              className="p-1 rounded hover:bg-white/10 disabled:opacity-25 text-[#9CA3AF] hover:text-white cursor-pointer"
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      );
                    })}

                    {/* Footer Block */}
                    <div
                      onClick={() => {
                        setSelectedBlock('footer');
                        setSelectedElementId(null);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border flex items-center gap-2 cursor-pointer transition-colors ${
                        selectedElementId === null && selectedBlock === 'footer'
                          ? 'bg-[#D4A359]/14 border-[#D4A359] text-[#F5F5F7]'
                          : 'bg-[#0B0C0E] border-white/10 text-[#D1D5DB] hover:border-white/25'
                      }`}
                    >
                      <Film className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                      <div className="flex-1 min-w-0">
                        <div className="text-[11px] font-semibold truncate">
                          {activeScreen === 'setup'
                            ? 'Nút Bắt đầu xuất & Đóng'
                            : 'Nút thao tác & Xem lại MP4'}
                        </div>
                        <div className="text-[10px] text-[#9CA3AF] truncate">
                          {activeScreen === 'setup'
                            ? `${draft.startButtonLabel} · ${draft.setupCloseButtonLabel}`
                            : `${draft.cancelButtonLabel} · ${draft.reExportButtonLabel} · ${draft.closeButtonLabel}`}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* 3. CONTEXTUAL PROPERTIES FOR SELECTED CUSTOM ELEMENT OR STRUCTURED BLOCK */}
                <div className="p-3.5 space-y-3.5">
                  {selectedElement ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-display font-bold text-[#F5F5F7]">
                          Thuộc tính lớp tự do
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#D4A359]">
                          {Math.round(selectedElement.x)}% ·{' '}
                          {Math.round(selectedElement.y)}%
                        </span>
                      </div>

                      <div className="space-y-1">
                        <span className="text-[11px] text-[#9CA3AF] block">
                          Hiển thị ở màn hình
                        </span>
                        <div className="grid grid-cols-3 gap-1">
                          {(
                            [
                              { id: 'both', label: 'Cả 2 màn' },
                              { id: 'setup', label: 'Màn 1' },
                              { id: 'exporting', label: 'Màn 2' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                updateCustomElement(selectedElement.id, {
                                  exportScreenScope: opt.id,
                                });
                                if (
                                  (opt.id === 'setup' || opt.id === 'exporting') &&
                                  opt.id !== activeScreen
                                ) {
                                  switchActiveScreen(opt.id);
                                }
                              }}
                              className={`min-h-[30px] rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                (selectedElement.exportScreenScope ?? 'both') ===
                                opt.id
                                  ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                  : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1">
                          <span className="text-[11px] text-[#9CA3AF]">
                            Tên lớp
                          </span>
                          <input
                            type="text"
                            value={selectedElement.name}
                            onChange={(e) =>
                              updateCustomElement(
                                selectedElement.id,
                                { name: e.target.value },
                                false
                              )
                            }
                            className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                          />
                        </label>

                        <div className="space-y-1">
                          <span className="text-[11px] text-[#9CA3AF] block">
                            Vị trí lớp
                          </span>
                          <div className="grid grid-cols-2 gap-1">
                            {(
                              [
                                { id: 'front', label: 'Nổi trước' },
                                { id: 'behind', label: 'Nền sau' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() =>
                                  updateCustomElement(selectedElement.id, {
                                    layerPlacement: opt.id,
                                  })
                                }
                                className={`min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                  (selectedElement.layerPlacement ?? 'front') ===
                                  opt.id
                                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                    : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <label className="block space-y-1">
                          <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                            <span>Rộng (%)</span>
                            <span className="font-mono-tabular text-[#D4A359]">
                              {Math.round(selectedElement.widthPct)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={4}
                            max={100}
                            value={selectedElement.widthPct}
                            onChange={(e) =>
                              updateCustomElement(
                                selectedElement.id,
                                { widthPct: Number(e.target.value) },
                                false
                              )
                            }
                            className="studio-slider w-full"
                          />
                        </label>

                        {selectedElement.heightPct !== undefined && (
                          <label className="block space-y-1">
                            <div className="flex justify-between text-[11px] text-[#9CA3AF]">
                              <span>Cao (%)</span>
                              <span className="font-mono-tabular text-[#D4A359]">
                                {Math.round(selectedElement.heightPct)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={1}
                              max={100}
                              value={selectedElement.heightPct}
                              onChange={(e) =>
                                updateCustomElement(
                                  selectedElement.id,
                                  { heightPct: Number(e.target.value) },
                                  false
                                )
                              }
                              className="studio-slider w-full"
                            />
                          </label>
                        )}
                      </div>

                      {selectedElement.kind === 'image' && (
                        <div className="space-y-2 pt-2 border-t border-white/10">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[#E5E7EB]">
                              Chọn ảnh từ Kho Assets
                            </span>
                            <button
                              type="button"
                              onClick={() => elementImgInputRef.current?.click()}
                              className="px-2 py-1 rounded bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10.5px] text-[#E8C587] cursor-pointer"
                            >
                              + Tải ảnh mới
                            </button>
                          </div>
                          {imageAssets.length > 0 && (
                            <div className="grid grid-cols-4 gap-1.5 max-h-[120px] overflow-y-auto">
                              {imageAssets.map((asset) => (
                                <button
                                  key={asset.id}
                                  type="button"
                                  onClick={() =>
                                    updateCustomElement(selectedElement.id, {
                                      brandAssetId: asset.id,
                                      imageDataUrl: undefined,
                                      name: asset.name,
                                    })
                                  }
                                  className={`aspect-square rounded-lg border p-1 bg-[#0B0C0E] flex items-center justify-center overflow-hidden cursor-pointer ${
                                    selectedElement.brandAssetId === asset.id
                                      ? 'border-[#D4A359] ring-1 ring-[#D4A359]'
                                      : 'border-white/10 hover:border-white/30'
                                  }`}
                                >
                                  <img
                                    src={asset.objectUrl}
                                    alt={asset.name}
                                    className="w-full h-full object-contain"
                                  />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {selectedBlock === 'resolution_selector' && (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-display font-bold text-[#F5F5F7]">
                              Bộ chọn Độ phân giải (Màn 1)
                            </span>
                            <span className="text-[10.5px] font-mono-tabular text-[#D4A359]">
                              720p · 1080p · 4K
                            </span>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] text-[#9CA3AF]">
                              Tiêu đề mục chọn độ phân giải
                            </span>
                            <input
                              type="text"
                              value={draft.resolutionSectionTitle}
                              onChange={(e) =>
                                setDraft((p) => ({
                                  ...p,
                                  resolutionSectionTitle: e.target.value,
                                }))
                              }
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                            />
                          </label>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <span className="text-[11px] text-[#9CA3AF] block">
                                Bố cục thẻ chọn
                              </span>
                              <div className="grid grid-cols-2 gap-1">
                                {(
                                  [
                                    { id: 'grid3', label: '3 cột' },
                                    { id: 'list', label: 'Danh sách' },
                                  ] as const
                                ).map((opt) => (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() =>
                                      setDraft((p) => ({
                                        ...p,
                                        resolutionCardStyle: opt.id,
                                      }))
                                    }
                                    className={`min-h-[32px] rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                      draft.resolutionCardStyle === opt.id
                                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                        : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-1">
                              <span className="text-[11px] text-[#9CA3AF] block">
                                Gắn nhãn Đề xuất
                              </span>
                              <div className="grid grid-cols-3 gap-1">
                                {(['720p', '1080p', '4k'] as const).map(
                                  (preset) => (
                                    <button
                                      key={preset}
                                      type="button"
                                      onClick={() =>
                                        setDraft((p) => ({
                                          ...p,
                                          resolutionRecommendedPreset: preset,
                                        }))
                                      }
                                      className={`min-h-[32px] rounded-lg border text-[10.5px] font-semibold cursor-pointer ${
                                        draft.resolutionRecommendedPreset ===
                                        preset
                                          ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                                          : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                      }`}
                                    >
                                      {preset.toUpperCase()}
                                    </button>
                                  )
                                )}
                              </div>
                            </div>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] text-[#9CA3AF]">
                              Chữ trên huy hiệu đề xuất
                            </span>
                            <input
                              type="text"
                              value={draft.resolutionRecommendedBadgeText}
                              onChange={(e) =>
                                setDraft((p) => ({
                                  ...p,
                                  resolutionRecommendedBadgeText:
                                    e.target.value,
                                }))
                              }
                              className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                            />
                          </label>

                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                {
                                  key: 'resolutionShowDimensions',
                                  label: 'Hiện px',
                                },
                                {
                                  key: 'resolutionShowDescriptions',
                                  label: 'Hiện mô tả',
                                },
                                {
                                  key: 'resolutionShowCapabilityNote',
                                  label: 'Ghi chú 4K',
                                },
                              ] as const
                            ).map((tog) => {
                              const on = draft[tog.key];
                              return (
                                <button
                                  key={tog.key}
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      [tog.key]: !p[tog.key],
                                    }))
                                  }
                                  className={`min-h-[30px] px-2 rounded-lg border text-[10.5px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                                    on
                                      ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {on ? (
                                    <Eye className="w-3 h-3" />
                                  ) : (
                                    <EyeOff className="w-3 h-3" />
                                  )}
                                  <span>{tog.label}</span>
                                </button>
                              );
                            })}
                          </div>

                          <div className="space-y-2 pt-2 border-t border-white/10">
                            <div className="text-[11px] font-semibold text-[#E5E7EB]">
                              Nhãn &amp; Mô tả từng mức chất lượng
                            </div>

                            <div className="p-2 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-1.5">
                              <div className="text-[10.5px] font-mono-tabular text-[#D4A359]">
                                Mức 1 · 720p HD
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  value={draft.resolution720Label}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      resolution720Label: e.target.value,
                                    }))
                                  }
                                  placeholder="Nhãn 720p..."
                                  className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/10 text-[11px] text-[#F5F5F7]"
                                />
                                <input
                                  type="text"
                                  value={draft.resolution720Desc}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      resolution720Desc: e.target.value,
                                    }))
                                  }
                                  placeholder="Mô tả 720p..."
                                  className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/10 text-[11px] text-[#F5F5F7]"
                                />
                              </div>
                            </div>

                            <div className="p-2 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-1.5">
                              <div className="text-[10.5px] font-mono-tabular text-[#D4A359]">
                                Mức 2 · 1080p Full HD
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  value={draft.resolution1080Label}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      resolution1080Label: e.target.value,
                                    }))
                                  }
                                  placeholder="Nhãn 1080p..."
                                  className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/10 text-[11px] text-[#F5F5F7]"
                                />
                                <input
                                  type="text"
                                  value={draft.resolution1080Desc}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      resolution1080Desc: e.target.value,
                                    }))
                                  }
                                  placeholder="Mô tả 1080p..."
                                  className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/10 text-[11px] text-[#F5F5F7]"
                                />
                              </div>
                            </div>

                            <div className="p-2 rounded-lg bg-[#0B0C0E] border border-white/10 space-y-1.5">
                              <div className="text-[10.5px] font-mono-tabular text-[#D4A359]">
                                Mức 3 · 4K Ultra HD
                              </div>
                              <div className="grid grid-cols-2 gap-1.5">
                                <input
                                  type="text"
                                  value={draft.resolution4kLabel}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      resolution4kLabel: e.target.value,
                                    }))
                                  }
                                  placeholder="Nhãn 4K..."
                                  className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/10 text-[11px] text-[#F5F5F7]"
                                />
                                <input
                                  type="text"
                                  value={draft.resolution4kDesc}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      resolution4kDesc: e.target.value,
                                    }))
                                  }
                                  placeholder="Mô tả 4K..."
                                  className="min-h-[30px] px-2 rounded bg-[#14161B] border border-white/10 text-[11px] text-[#F5F5F7]"
                                />
                              </div>
                            </div>
                          </div>
                        </div>
                      )}

                      {selectedBlock === 'waiting_visual' && (
                        <>
                          {activeScreen === 'setup' ? (
                            <div className="space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-display font-bold text-[#F5F5F7]">
                                  Khối thương hiệu (Màn 1)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      setupShowVisualBlock:
                                        !p.setupShowVisualBlock,
                                    }))
                                  }
                                  className={`min-h-[26px] px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                                    draft.setupShowVisualBlock
                                      ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {draft.setupShowVisualBlock ? (
                                    <Eye className="w-3 h-3" />
                                  ) : (
                                    <EyeOff className="w-3 h-3" />
                                  )}
                                  <span>
                                    {draft.setupShowVisualBlock
                                      ? 'Đang hiện'
                                      : 'Đang ẩn'}
                                  </span>
                                </button>
                              </div>

                              <div className="space-y-1.5">
                                <div className="text-[11px] font-semibold text-[#E5E7EB]">
                                  Kiểu hiển thị thẻ Màn 1
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  {(
                                    [
                                      {
                                        id: 'minimal',
                                        label: 'Tối giản (Ẩn khối)',
                                      },
                                      {
                                        id: 'spinner',
                                        label: 'Biểu tượng & Thông điệp',
                                      },
                                      {
                                        id: 'pulse_logo',
                                        label: 'Thẻ Logo Thương hiệu',
                                      },
                                      {
                                        id: 'banner',
                                        label: 'Banner Ảnh Thương hiệu',
                                      },
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        setDraft((p) => ({
                                          ...p,
                                          setupShowVisualBlock:
                                            opt.id !== 'minimal',
                                          setupVisualMode: opt.id,
                                        }))
                                      }
                                      className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold text-left cursor-pointer ${
                                        draft.setupVisualMode === opt.id
                                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                          : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-2">
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Tiêu đề thẻ chuẩn bị
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.setupVisualTitle}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        setupVisualTitle: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Dòng mô tả phụ trên thẻ
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.setupVisualSubline}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        setupVisualSubline: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                              </div>

                              {(draft.setupVisualMode === 'pulse_logo' ||
                                draft.setupVisualMode === 'banner') && (
                                <div className="space-y-1.5 pt-2 border-t border-white/10">
                                  <div className="text-[11px] font-semibold text-[#E5E7EB]">
                                    Logo / Ảnh Màn 1 từ Kho Assets
                                  </div>
                                  {imageAssets.length === 0 ? (
                                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#9CA3AF]">
                                      Chưa có ảnh/logo nào trong Kho Assets.
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-1.5 max-h-[160px] overflow-y-auto pr-0.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDraft((p) => ({
                                            ...p,
                                            setupBrandAssetId: undefined,
                                          }))
                                        }
                                        className={`p-2 rounded-lg border text-[11px] text-center cursor-pointer ${
                                          !draft.setupBrandAssetId
                                            ? 'border-[#D4A359] bg-[#D4A359]/15 text-[#E8C587]'
                                            : 'border-white/10 bg-[#0B0C0E] text-[#9CA3AF]'
                                        }`}
                                      >
                                        Biểu tượng mặc định
                                      </button>
                                      {imageAssets.map((asset) => {
                                        const selected =
                                          draft.setupBrandAssetId === asset.id;
                                        return (
                                          <button
                                            key={asset.id}
                                            type="button"
                                            onClick={() =>
                                              setDraft((p) => ({
                                                ...p,
                                                setupBrandAssetId: asset.id,
                                              }))
                                            }
                                            className={`p-1.5 rounded-lg border flex items-center gap-2 cursor-pointer min-w-0 ${
                                              selected
                                                ? 'border-[#D4A359] bg-[#D4A359]/15 text-[#F5F5F7]'
                                                : 'border-white/10 bg-[#0B0C0E] text-[#9CA3AF]'
                                            }`}
                                          >
                                            <img
                                              src={asset.objectUrl}
                                              alt={asset.name}
                                              className="w-6 h-6 rounded object-contain bg-black/40 shrink-0"
                                            />
                                            <span className="text-[10.5px] truncate">
                                              {asset.name}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="space-y-3">
                              <div className="space-y-1.5">
                                <div className="text-[11px] font-semibold text-[#E5E7EB]">
                                  Kiểu hiển thị màn hình chờ (Màn 2)
                                </div>
                                <div className="grid grid-cols-2 gap-1.5">
                                  {(
                                    [
                                      {
                                        id: 'minimal',
                                        label: 'Tối giản (Ẩn khối chờ)',
                                      },
                                      {
                                        id: 'spinner',
                                        label: 'Vòng xoay & Tiêu đề',
                                      },
                                      {
                                        id: 'pulse_logo',
                                        label: 'Thẻ Logo Thương hiệu',
                                      },
                                      {
                                        id: 'banner',
                                        label: 'Banner Ảnh Thương hiệu',
                                      },
                                    ] as const
                                  ).map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() =>
                                        setDraft((p) => ({
                                          ...p,
                                          waitingVisualMode: opt.id,
                                        }))
                                      }
                                      className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold text-left cursor-pointer ${
                                        draft.waitingVisualMode === opt.id
                                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                          : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              <div className="space-y-2">
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Tiêu đề màn hình chờ
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.waitingTitle}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        waitingTitle: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Dòng tiêu đề chính thẻ thương hiệu
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.waitingBannerHeadline}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        waitingBannerHeadline: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Dòng phụ thẻ thương hiệu
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.waitingBannerSubline}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        waitingBannerSubline: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                              </div>

                              {(draft.waitingVisualMode === 'pulse_logo' ||
                                draft.waitingVisualMode === 'banner') && (
                                <div className="space-y-1.5 pt-2 border-t border-white/10">
                                  <div className="text-[11px] font-semibold text-[#E5E7EB]">
                                    Logo / Ảnh từ Kho Brand Assets
                                  </div>
                                  {imageAssets.length === 0 ? (
                                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#9CA3AF]">
                                      Chưa có ảnh/logo nào trong Kho Assets.
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-1.5 max-h-[160px] overflow-y-auto pr-0.5">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDraft((p) => ({
                                            ...p,
                                            waitingBrandAssetId: undefined,
                                          }))
                                        }
                                        className={`p-2 rounded-lg border text-[11px] text-center cursor-pointer ${
                                          !draft.waitingBrandAssetId
                                            ? 'border-[#D4A359] bg-[#D4A359]/15 text-[#E8C587]'
                                            : 'border-white/10 bg-[#0B0C0E] text-[#9CA3AF]'
                                        }`}
                                      >
                                        Biểu tượng mặc định
                                      </button>
                                      {imageAssets.map((asset) => {
                                        const selected =
                                          draft.waitingBrandAssetId ===
                                          asset.id;
                                        return (
                                          <button
                                            key={asset.id}
                                            type="button"
                                            onClick={() =>
                                              setDraft((p) => ({
                                                ...p,
                                                waitingBrandAssetId: asset.id,
                                              }))
                                            }
                                            className={`p-1.5 rounded-lg border flex items-center gap-2 cursor-pointer min-w-0 ${
                                              selected
                                                ? 'border-[#D4A359] bg-[#D4A359]/15 text-[#F5F5F7]'
                                                : 'border-white/10 bg-[#0B0C0E] text-[#9CA3AF]'
                                            }`}
                                          >
                                            <img
                                              src={asset.objectUrl}
                                              alt={asset.name}
                                              className="w-6 h-6 rounded object-contain bg-black/40 shrink-0"
                                            />
                                            <span className="text-[10.5px] truncate">
                                              {asset.name}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}

                      {selectedBlock === 'progress_bar' && (
                        <div className="space-y-3">
                          {activeScreen === 'setup' ? (
                            <div className="space-y-2.5 pb-2 border-b border-white/10">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-display font-bold text-[#F5F5F7]">
                                  Thanh trạng thái chờ (Màn 1)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      setupShowProgressPreview:
                                        !p.setupShowProgressPreview,
                                    }))
                                  }
                                  className={`min-h-[26px] px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                                    draft.setupShowProgressPreview
                                      ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {draft.setupShowProgressPreview ? (
                                    <Eye className="w-3 h-3" />
                                  ) : (
                                    <EyeOff className="w-3 h-3" />
                                  )}
                                  <span>
                                    {draft.setupShowProgressPreview
                                      ? 'Đang hiện'
                                      : 'Đang ẩn'}
                                  </span>
                                </button>
                              </div>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Dòng trạng thái trước khi bấm Xuất
                                </span>
                                <input
                                  type="text"
                                  value={draft.setupIdleStageText}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      setupIdleStageText: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                />
                              </label>
                            </div>
                          ) : (
                            <div className="space-y-2 pb-2 border-b border-white/10">
                              <div className="grid grid-cols-2 gap-1.5">
                                {(
                                  [
                                    {
                                      key: 'showPercentBadge',
                                      label: 'Hiện số %',
                                    },
                                    {
                                      key: 'showElapsedAndEta',
                                      label: 'Hiện ETA',
                                    },
                                  ] as const
                                ).map((tog) => {
                                  const on = draft[tog.key];
                                  return (
                                    <button
                                      key={tog.key}
                                      type="button"
                                      onClick={() =>
                                        setDraft((p) => ({
                                          ...p,
                                          [tog.key]: !p[tog.key],
                                        }))
                                      }
                                      className={`min-h-[30px] px-2 rounded-lg border text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer ${
                                        on
                                          ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                          : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                      }`}
                                    >
                                      {on ? (
                                        <Eye className="w-3 h-3" />
                                      ) : (
                                        <EyeOff className="w-3 h-3" />
                                      )}
                                      <span>{tog.label}</span>
                                    </button>
                                  );
                                })}
                              </div>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Nhãn lúc đang mã hóa
                                </span>
                                <input
                                  type="text"
                                  value={draft.encodingText}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      encodingText: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                />
                              </label>
                            </div>
                          )}

                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-[#E5E7EB]">
                              Vị trí thanh tiến trình
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  { id: 'top', label: 'Trên cùng' },
                                  { id: 'middle', label: 'Ở giữa' },
                                  { id: 'bottom', label: 'Dưới cùng' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setProgressQuickPosition(opt.id)}
                                  className={`min-h-[34px] rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                    progressQuickPos === opt.id
                                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-[#E5E7EB]">
                              Kiểu &amp; Độ dày thanh tiến trình
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  { id: 'bar', label: 'Thanh thẳng' },
                                  { id: 'pill', label: 'Bo tròn' },
                                  { id: 'segmented', label: '12 ô chia' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      progressStyle: opt.id,
                                    }))
                                  }
                                  className={`min-h-[34px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                                    draft.progressStyle === opt.id
                                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-3 gap-1.5">
                              {(
                                [
                                  { id: 'sm', label: 'Mảnh' },
                                  { id: 'md', label: 'Vừa' },
                                  { id: 'lg', label: 'Dày' },
                                ] as const
                              ).map((opt) => (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      progressThickness: opt.id,
                                    }))
                                  }
                                  className={`min-h-[32px] rounded-lg border text-[11px] font-medium cursor-pointer ${
                                    draft.progressThickness === opt.id
                                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359] font-semibold'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              ))}
                            </div>
                          </div>
                        </div>
                      )}

                      {selectedBlock === 'header' && (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-display font-bold text-[#F5F5F7]">
                              {activeScreen === 'setup'
                                ? 'Đầu hộp thoại (Màn 1)'
                                : 'Đầu hộp thoại (Màn 2)'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((p) =>
                                  activeScreen === 'setup'
                                    ? {
                                        ...p,
                                        setupShowMetadataSummary:
                                          !p.setupShowMetadataSummary,
                                      }
                                    : {
                                        ...p,
                                        showMetadataSummary:
                                          !p.showMetadataSummary,
                                      }
                                )
                              }
                              className={`min-h-[26px] px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                                (activeScreen === 'setup'
                                  ? draft.setupShowMetadataSummary
                                  : draft.showMetadataSummary)
                                  ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                  : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              {(activeScreen === 'setup'
                                ? draft.setupShowMetadataSummary
                                : draft.showMetadataSummary) ? (
                                <Eye className="w-3 h-3" />
                              ) : (
                                <EyeOff className="w-3 h-3" />
                              )}
                              <span>Dòng thông số</span>
                            </button>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-[11px] text-[#9CA3AF]">
                              Tiêu đề chính
                            </span>
                            <input
                              type="text"
                              value={
                                activeScreen === 'setup'
                                  ? draft.setupHeaderTitle
                                  : draft.headerTitle
                              }
                              onChange={(e) =>
                                setDraft((p) =>
                                  activeScreen === 'setup'
                                    ? { ...p, setupHeaderTitle: e.target.value }
                                    : { ...p, headerTitle: e.target.value }
                                )
                              }
                              className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                            />
                          </label>

                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-[#9CA3AF]">
                              Chèn nhanh biến động:
                            </span>
                            <div className="flex items-center gap-1">
                              {(
                                ['{quality}', '{resolution}', '{duration}'] as const
                              ).map((token) => (
                                <button
                                  key={token}
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) =>
                                      activeScreen === 'setup'
                                        ? {
                                            ...p,
                                            setupHeaderSubtitle:
                                              `${p.setupHeaderSubtitle} ${token}`.trim(),
                                          }
                                        : {
                                            ...p,
                                            headerSubtitle:
                                              `${p.headerSubtitle} ${token}`.trim(),
                                          }
                                    )
                                  }
                                  className="px-1.5 py-0.5 rounded bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[10px] font-mono-tabular text-[#D4A359] cursor-pointer"
                                >
                                  +{token}
                                </button>
                              ))}
                            </div>
                          </div>
                          <input
                            type="text"
                            value={
                              activeScreen === 'setup'
                                ? draft.setupHeaderSubtitle
                                : draft.headerSubtitle
                            }
                            onChange={(e) =>
                              setDraft((p) =>
                                activeScreen === 'setup'
                                  ? { ...p, setupHeaderSubtitle: e.target.value }
                                  : { ...p, headerSubtitle: e.target.value }
                              )
                            }
                            className="w-full min-h-[36px] px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                          />
                        </div>
                      )}

                      {selectedBlock === 'waiting_hint' && (
                        <div className="space-y-2.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-display font-bold text-[#F5F5F7]">
                              {activeScreen === 'setup'
                                ? 'Dòng gợi ý (Màn 1)'
                                : 'Dòng nhắc nhở (Màn 2)'}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDraft((p) =>
                                  activeScreen === 'setup'
                                    ? { ...p, setupShowHint: !p.setupShowHint }
                                    : {
                                        ...p,
                                        showWaitingHint: !p.showWaitingHint,
                                      }
                                )
                              }
                              className={`min-h-[26px] px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                                (activeScreen === 'setup'
                                  ? draft.setupShowHint
                                  : draft.showWaitingHint)
                                  ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                  : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              {(activeScreen === 'setup'
                                ? draft.setupShowHint
                                : draft.showWaitingHint) ? (
                                <Eye className="w-3 h-3" />
                              ) : (
                                <EyeOff className="w-3 h-3" />
                              )}
                              <span>
                                {(activeScreen === 'setup'
                                  ? draft.setupShowHint
                                  : draft.showWaitingHint)
                                  ? 'Đang hiện'
                                  : 'Đang ẩn'}
                              </span>
                            </button>
                          </div>
                          <textarea
                            rows={3}
                            value={
                              activeScreen === 'setup'
                                ? draft.setupHintText
                                : draft.waitingHintText
                            }
                            onChange={(e) =>
                              setDraft((p) =>
                                activeScreen === 'setup'
                                  ? { ...p, setupHintText: e.target.value }
                                  : { ...p, waitingHintText: e.target.value }
                              )
                            }
                            className="w-full px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                          />
                        </div>
                      )}

                      {selectedBlock === 'footer' && (
                        <div className="space-y-2.5">
                          {activeScreen === 'setup' ? (
                            <>
                              <div className="text-xs font-display font-bold text-[#F5F5F7]">
                                Nút thao tác (Màn 1)
                              </div>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Nhãn nút Bắt đầu xuất MP4
                                </span>
                                <input
                                  type="text"
                                  value={draft.startButtonLabel}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      startButtonLabel: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                />
                              </label>
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((p) => ({
                                    ...p,
                                    startButtonShowResolution:
                                      !p.startButtonShowResolution,
                                  }))
                                }
                                className={`w-full min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center justify-between cursor-pointer ${
                                  draft.startButtonShowResolution
                                    ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                    : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                }`}
                              >
                                <span>Kèm độ phân giải trong nút (VD: 1080p)</span>
                                {draft.startButtonShowResolution ? (
                                  <Eye className="w-3.5 h-3.5" />
                                ) : (
                                  <EyeOff className="w-3.5 h-3.5" />
                                )}
                              </button>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Nhãn nút Đóng (Màn 1)
                                </span>
                                <input
                                  type="text"
                                  value={draft.setupCloseButtonLabel}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      setupCloseButtonLabel: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                />
                              </label>
                            </>
                          ) : (
                            <>
                              <div className="text-xs font-display font-bold text-[#F5F5F7]">
                                Nút &amp; Trạng thái hoàn tất (Màn 2)
                              </div>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Text thông báo khi xuất xong &amp; tự tải về
                                </span>
                                <input
                                  type="text"
                                  value={draft.doneText}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      doneText: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-emerald-300"
                                />
                              </label>
                              <label className="block space-y-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Text lúc bắt đầu khởi tạo
                                </span>
                                <input
                                  type="text"
                                  value={draft.preparingText}
                                  onChange={(e) =>
                                    setDraft((p) => ({
                                      ...p,
                                      preparingText: e.target.value,
                                    }))
                                  }
                                  className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                />
                              </label>
                              <div className="grid grid-cols-2 gap-2">
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Nút Hủy xuất
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.cancelButtonLabel}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        cancelButtonLabel: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Nút Xuất lại
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.reExportButtonLabel}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        reExportButtonLabel: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Nút Thử lại (lỗi)
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.retryButtonLabel}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        retryButtonLabel: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Nút Đóng (Xong)
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.closeButtonLabel}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        closeButtonLabel: e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                              </div>
                              <div className="flex items-center justify-between gap-2 pt-1">
                                <span className="text-[11px] text-[#9CA3AF]">
                                  Khung xem lại MP4 khi xong
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((p) => ({
                                      ...p,
                                      showCompletedPreview:
                                        !p.showCompletedPreview,
                                    }))
                                  }
                                  className={`min-h-[26px] px-2 rounded-lg border text-[10.5px] font-medium flex items-center gap-1 cursor-pointer ${
                                    draft.showCompletedPreview
                                      ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF]'
                                  }`}
                                >
                                  {draft.showCompletedPreview ? (
                                    <Eye className="w-3 h-3" />
                                  ) : (
                                    <EyeOff className="w-3 h-3" />
                                  )}
                                  <span>
                                    {draft.showCompletedPreview ? 'Hiện' : 'Ẩn'}
                                  </span>
                                </button>
                              </div>
                              {draft.showCompletedPreview && (
                                <label className="block space-y-1">
                                  <span className="text-[11px] text-[#9CA3AF]">
                                    Nhãn khung xem thử mẫu
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.donePreviewPlaceholderLabel}
                                    onChange={(e) =>
                                      setDraft((p) => ({
                                        ...p,
                                        donePreviewPlaceholderLabel:
                                          e.target.value,
                                      }))
                                    }
                                    className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                                  />
                                </label>
                              )}
                            </>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            ) : (
              /* TAB 2: COLOR THEME & ALL TEXT LABELS FOR BOTH SCREENS */
              <div className="p-3.5 space-y-4">
                <div className="space-y-2">
                  <div className="text-xs font-display font-bold text-[#F5F5F7]">
                    Bảng màu nhanh (Áp dụng cả 2 màn)
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {THEME_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          setDraft((p) => ({ ...p, ...preset.colors }))
                        }
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/10 flex items-center justify-between gap-2 text-[11px] text-[#E5E7EB] cursor-pointer"
                      >
                        <span className="truncate">{preset.label}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          <span
                            style={{
                              backgroundColor: preset.colors.modalBgColor,
                            }}
                            className="w-3 h-3 rounded-full border border-white/25"
                          />
                          <span
                            style={{
                              backgroundColor: preset.colors.accentColor,
                            }}
                            className="w-3 h-3 rounded-full border border-white/25"
                          />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                  {(
                    [
                      { key: 'modalBgColor', label: 'Nền hộp thoại' },
                      { key: 'cardBgColor', label: 'Nền thẻ chờ' },
                      { key: 'accentColor', label: 'Màu nhấn & %' },
                      { key: 'textColor', label: 'Chữ chính' },
                      { key: 'mutedTextColor', label: 'Chữ phụ' },
                    ] as const
                  ).map((c) => (
                    <label
                      key={c.key}
                      className="p-2 rounded-lg bg-[#0B0C0E] border border-white/10 flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span className="text-[11px] text-[#D1D5DB] truncate">
                        {c.label}
                      </span>
                      <input
                        type="color"
                        value={draft[c.key]}
                        onChange={(e) =>
                          setDraft((p) => ({ ...p, [c.key]: e.target.value }))
                        }
                        className="w-7 h-5 bg-transparent border-0 cursor-pointer shrink-0"
                      />
                    </label>
                  ))}
                </div>

                {/* SCREEN 1 TEXTS */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-display font-bold text-[#E8C587]">
                      1. Màn hình Chọn độ phân giải
                    </div>
                    {activeScreen !== 'setup' && (
                      <button
                        type="button"
                        onClick={() => switchActiveScreen('setup')}
                        className="text-[10.5px] text-[#D4A359] hover:underline cursor-pointer"
                      >
                        Xem Màn 1
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Tiêu đề Màn 1
                      </span>
                      <input
                        type="text"
                        value={draft.setupHeaderTitle}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            setupHeaderTitle: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Tiêu đề chọn độ phân giải
                      </span>
                      <input
                        type="text"
                        value={draft.resolutionSectionTitle}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            resolutionSectionTitle: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Phụ đề đầu Màn 1
                    </span>
                    <input
                      type="text"
                      value={draft.setupHeaderSubtitle}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          setupHeaderSubtitle: e.target.value,
                        }))
                      }
                      className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Huy hiệu đề xuất
                      </span>
                      <input
                        type="text"
                        value={draft.resolutionRecommendedBadgeText}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            resolutionRecommendedBadgeText: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Trạng thái chờ 0%
                      </span>
                      <input
                        type="text"
                        value={draft.setupIdleStageText}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            setupIdleStageText: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Dòng gợi ý Màn 1
                    </span>
                    <input
                      type="text"
                      value={draft.setupHintText}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          setupHintText: e.target.value,
                        }))
                      }
                      className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Nút Bắt đầu xuất
                      </span>
                      <input
                        type="text"
                        value={draft.startButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            startButtonLabel: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Nút Đóng Màn 1
                      </span>
                      <input
                        type="text"
                        value={draft.setupCloseButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            setupCloseButtonLabel: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                  </div>
                </div>

                {/* SCREEN 2 TEXTS */}
                <div className="space-y-2.5 pt-3 border-t border-white/10">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-display font-bold text-[#E8C587]">
                      2. Màn hình Đang xuất &amp; Hoàn tất
                    </div>
                    {activeScreen !== 'exporting' && (
                      <button
                        type="button"
                        onClick={() => switchActiveScreen('exporting')}
                        className="text-[10.5px] text-[#D4A359] hover:underline cursor-pointer"
                      >
                        Xem Màn 2
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Tiêu đề Màn 2
                      </span>
                      <input
                        type="text"
                        value={draft.headerTitle}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            headerTitle: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Tiêu đề màn chờ
                      </span>
                      <input
                        type="text"
                        value={draft.waitingTitle}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            waitingTitle: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Phụ đề đầu Màn 2
                    </span>
                    <input
                      type="text"
                      value={draft.headerSubtitle}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          headerSubtitle: e.target.value,
                        }))
                      }
                      className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Text khởi tạo
                      </span>
                      <input
                        type="text"
                        value={draft.preparingText}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            preparingText: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Text đang mã hóa
                      </span>
                      <input
                        type="text"
                        value={draft.encodingText}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            encodingText: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Text khi xuất xong
                    </span>
                    <input
                      type="text"
                      value={draft.doneText}
                      onChange={(e) =>
                        setDraft((p) => ({ ...p, doneText: e.target.value }))
                      }
                      className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-emerald-300"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Nhắc nhở lúc đang xuất
                    </span>
                    <input
                      type="text"
                      value={draft.waitingHintText}
                      onChange={(e) =>
                        setDraft((p) => ({
                          ...p,
                          waitingHintText: e.target.value,
                        }))
                      }
                      className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                    />
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Nút Hủy
                      </span>
                      <input
                        type="text"
                        value={draft.cancelButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            cancelButtonLabel: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Nút Xuất lại
                      </span>
                      <input
                        type="text"
                        value={draft.reExportButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            reExportButtonLabel: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Nút Thử lại
                      </span>
                      <input
                        type="text"
                        value={draft.retryButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            retryButtonLabel: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">
                        Nút Đóng
                      </span>
                      <input
                        type="text"
                        value={draft.closeButtonLabel}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            closeButtonLabel: e.target.value,
                          }))
                        }
                        className="w-full min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7]"
                      />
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
