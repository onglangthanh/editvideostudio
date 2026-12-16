import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  Copy,
  Download,
  FileJson,
  Film,
  FolderKanban,
  FolderOpen,
  Group,
  History,
  Image,
  Layers,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  Package,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Shapes,
  Shield,
  Sliders,
  Sparkles,
  Spline,
  Square,
  Trash2,
  Type,
  Undo2,
  Ungroup,
  Upload,
  Wand2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { MobileDrawer } from '../../components/MobileDrawer';
import { MotionUserInputs } from '../../motion-studio/types';
import { OPENING_TITLE_CATEGORIES } from '../../motion-title-studio/catalog/catalogIndex';
import {
  CURATED_OPENING_FONTS,
  FONT_CLASSIFICATION_LABELS,
  FONT_PAIRING_PRESETS,
  VIETNAMESE_TEST_SENTENCE,
} from '../../motion-title-studio/engine/fontLibrary';
import {
  clampCustomDimensions,
  formatAspectRatioSummary,
} from '../../motion-title-studio/engine/responsiveLayoutEngine';
import {
  createBlankMotionTitleTemplate,
  listMotionTitleVersions,
  rollbackMotionTitleToVersion,
} from '../../motion-title-studio/motionTitleRepository';
import {
  MotionFontClassification,
  MotionHoldEffect,
  MotionShapePreset,
  MotionTechnique,
  MotionTemplateStatus,
  MotionTitleAspectRatio,
  MotionTitleCategory,
  MotionTitleLayerType,
  MotionTitleVersionRecord,
} from '../../motion-title-studio/types';
import { motionTitleToUniversal } from '../universalAdapter';
import {
  exportMotionPackBlob,
  exportUniversalTemplateJsonBlob,
  ImportedTemplatePackageResult,
  parseImportedUniversalTemplateFile,
  triggerBlobDownload,
} from '../motionPackCodec';
import {
  loadEditorWorkingDraft,
  persistUniversalTemplateAsAdmin,
  saveEditorWorkingDraft,
  saveImportedUniversalTemplate,
} from '../universalRepository';
import {
  UniversalLayerRecord,
  UniversalMotionTemplate,
  UniversalTemplateDomain,
} from '../universalTypes';
import { CompatibilityReportModal } from './CompatibilityReportModal';
import { InteractiveMotionCanvas } from './InteractiveMotionCanvas';
import {
  createDefaultUniversalLayer,
  duplicateLayersList,
  groupSelectedLayers,
  makeUniqueLayerId,
  normalizeLayerZOrder,
  syncTemplateDerivedFields,
  ungroupSelectedLayers,
} from './layerOperations';
import { SmartPropertiesPanel } from './SmartPropertiesPanel';
import { UnifiedLayersPanel } from './UnifiedLayersPanel';
import { UnifiedTemplateBrowserModal } from './UnifiedTemplateBrowserModal';
import { UnifiedTemplateGalleryView } from './UnifiedTemplateGalleryView';
import { UnifiedTemplatesDrawer } from './UnifiedTemplatesDrawer';
import { UnifiedTimelinePanel } from './UnifiedTimelinePanel';
import { useMotionEditorHistory } from './useMotionEditorHistory';
import { VideoOverlayExportModal } from './VideoOverlayExportModal';
import {
  BACKDROP_COLOR_SWATCHES,
  BACKDROP_QUICK_PRESETS,
  CanvasPreviewBackdropState,
  getEffectiveBackdropPreset,
  loadSavedPreviewBackdrop,
  savePreviewBackdrop,
} from './canvasPreviewBackdrop';

export type UnifiedApplyPlacement = 'playhead' | 'intro' | 'outro';

interface UnifiedMotionWorkbenchProps {
  domain: UniversalTemplateDomain;
  initialTemplate: UniversalMotionTemplate;
  defaultAspectRatio?: MotionTitleAspectRatio;
  isAdmin: boolean;
  draftScopeKey: string;
  onApplyToTimeline?: (
    template: UniversalMotionTemplate,
    userValues: Record<string, string>,
    userColors: Record<string, string>,
    userLogos: Record<string, string>,
    selectedVariantId: string | undefined,
    aspectRatio: MotionTitleAspectRatio,
    placement: UnifiedApplyPlacement
  ) => void;
  onBackToEditor?: () => void;
  backLabel?: string;
  onOpenLegacyAdminModal?: () => void;
  legacyAdminLabel?: string;
  onNotify?: (msg: string) => void;
  motionGraphicInputs?: MotionUserInputs;
  motionGraphicPhotosSlot?: React.ReactNode;
  onTemplateSelected?: (template: UniversalMotionTemplate) => void;
  initialViewMode?: 'gallery' | 'editor';
  visitKey?: number;
}

type LeftToolId =
  | 'select'
  | 'templates'
  | 'layers'
  | 'text'
  | 'shapes'
  | 'media'
  | 'color'
  | 'animation';

type MobileSheetTab =
  | 'none'
  | 'templates'
  | 'layers'
  | 'text'
  | 'shapes'
  | 'media'
  | 'properties';

const ZOOM_STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2];

const TOOL_RAIL_ITEMS: Array<{
  id: LeftToolId;
  label: string;
  title: string;
  icon: React.FC<{ className?: string }>;
}> = [
  { id: 'select', label: 'Chọn', title: 'Chọn & Di chuyển (V)', icon: MousePointer2 },
  { id: 'templates', label: 'Mẫu', title: 'Thư viện Mẫu (Không che Canvas)', icon: FolderOpen },
  { id: 'layers', label: 'Layers', title: 'Quản lý Layers & Thứ tự', icon: Layers },
  { id: 'text', label: 'Chữ', title: 'Thêm & Sửa Chữ', icon: Type },
  { id: 'shapes', label: 'Hình', title: 'Hình khối, Đường kẻ & SVG', icon: Shapes },
  { id: 'media', label: 'Media', title: 'Ảnh, Logo & Nhạc nền', icon: FolderKanban },
  { id: 'color', label: 'Màu', title: 'Màu sắc & Nền Canvas', icon: Palette },
  { id: 'animation', label: 'Motion', title: 'Hiệu ứng & Nhịp chuyển động', icon: Wand2 },
];

const SHAPE_ADD_ITEMS: Array<{
  type: MotionTitleLayerType;
  label: string;
  icon: React.ReactNode;
}> = [
  { type: 'rect', label: 'Khối chữ nhật', icon: <Square className="w-4 h-4 text-sky-400" /> },
  { type: 'circle', label: 'Hình tròn', icon: <Circle className="w-4 h-4 text-emerald-400" /> },
  { type: 'line', label: 'Đường kẻ', icon: <Minus className="w-4 h-4 text-amber-300" /> },
  { type: 'shape', label: 'Hình học SVG', icon: <Shapes className="w-4 h-4 text-violet-400" /> },
  { type: 'svg_path', label: 'Đường vẽ Path', icon: <Spline className="w-4 h-4 text-cyan-400" /> },
  { type: 'decorative', label: 'Chi tiết trang trí', icon: <Sparkles className="w-4 h-4 text-zinc-300" /> },
];

const QUICK_TECHNIQUES: Array<{ id: MotionTechnique; label: string }> = [
  { id: 'directional_motion', label: 'Slide trượt' },
  { id: 'scale_overshoot', label: 'Phóng bật' },
  { id: 'kinetic_typography', label: 'Kinetic Type' },
  { id: 'typewriter', label: 'Typewriter' },
  { id: 'split_text', label: 'Split Text' },
  { id: 'word_stagger', label: 'Word Stagger' },
  { id: 'line_reveal', label: 'Line Reveal' },
  { id: 'crop_reveal', label: 'Crop Reveal' },
  { id: 'mask_reveal', label: 'Mask Reveal' },
  { id: 'trim_path', label: 'Trim Path' },
  { id: 'pop', label: 'Pop Impact' },
  { id: 'light_sweep', label: 'Light Sweep' },
];

const QUICK_HOLD_EFFECTS: Array<{ id: MotionHoldEffect; label: string }> = [
  { id: 'none', label: 'Tĩnh' },
  { id: 'float', label: 'Lơ lửng' },
  { id: 'pulse', label: 'Nhịp đập' },
  { id: 'parallax_drift', label: 'Parallax' },
];

const GRAPHIC_ELEMENT_PRESETS: Array<{ preset: MotionShapePreset; label: string }> = [
  { preset: 'corner_brackets', label: 'Khung góc (Brackets)' },
  { preset: 'grid_dots', label: 'Lưới chấm (Grid Dots)' },
  { preset: 'ticks', label: 'Vạch chia (Ticks)' },
  { preset: 'slash_bars', label: 'Gạch chéo (Slash)' },
  { preset: 'ring_ticks', label: 'Vòng chia (Ring)' },
  { preset: 'chevron', label: 'Mũi tên (Chevron)' },
];

function buildDefaultUserValues(tpl: UniversalMotionTemplate): {
  userValues: Record<string, string>;
  userColors: Record<string, string>;
  userLogos: Record<string, string>;
  variantId?: string;
} {
  const userValues: Record<string, string> = {};
  const userColors: Record<string, string> = {};
  const userLogos: Record<string, string> = {};
  for (const field of tpl.editableFields) {
    if (field.type === 'color') {
      userColors[field.key] = field.defaultValue;
    } else if (field.type === 'logo' || field.type === 'image') {
      userLogos[field.key] = field.defaultValue;
    } else {
      userValues[field.key] = field.defaultValue;
    }
  }
  const variantId =
    tpl.animation.defaultVariantId ??
    tpl.composition.allowedAnimationVariants[0]?.id;
  return { userValues, userColors, userLogos, variantId };
}

export const UnifiedMotionWorkbench: React.FC<UnifiedMotionWorkbenchProps> = ({
  domain,
  initialTemplate,
  defaultAspectRatio,
  isAdmin,
  draftScopeKey,
  onApplyToTimeline,
  onBackToEditor,
  backLabel = 'Quay lại',
  onOpenLegacyAdminModal,
  legacyAdminLabel = 'Quản trị Catalog',
  onNotify,
  motionGraphicInputs,
  motionGraphicPhotosSlot,
  onTemplateSelected,
  initialViewMode = 'gallery',
  visitKey,
}) => {
  const [viewMode, setViewMode] = useState<'gallery' | 'editor'>(initialViewMode);
  const lastVisitKeyRef = useRef<number | undefined>(visitKey);
  useEffect(() => {
    if (visitKey !== undefined && visitKey !== lastVisitKeyRef.current) {
      lastVisitKeyRef.current = visitKey;
      setIsPlaying(false);
      setViewMode(initialViewMode);
    }
  }, [visitKey, initialViewMode]);
  const [isDesktop, setIsDesktop] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : true
  );
  const [isTablet, setIsTablet] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(min-width: 768px) and (max-width: 1023px)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    const mqTablet = window.matchMedia('(min-width: 768px) and (max-width: 1023px)');
    const onChange = () => {
      setIsDesktop(mqDesktop.matches);
      setIsTablet(mqTablet.matches);
    };
    onChange();
    if (typeof mqDesktop.addEventListener === 'function') {
      mqDesktop.addEventListener('change', onChange);
      mqTablet.addEventListener('change', onChange);
      return () => {
        mqDesktop.removeEventListener('change', onChange);
        mqTablet.removeEventListener('change', onChange);
      };
    }
    mqDesktop.addListener(onChange);
    mqTablet.addListener(onChange);
    return () => {
      mqDesktop.removeListener(onChange);
      mqTablet.removeListener(onChange);
    };
  }, []);

  const useWorkbenchLayout = isDesktop || isTablet;

  const resolvedInitialTemplate = useMemo(() => {
    const saved = loadEditorWorkingDraft(draftScopeKey);
    if (saved && saved.kind === domain && saved.layers.length > 0) {
      return saved;
    }
    return initialTemplate;
  }, [draftScopeKey, domain, initialTemplate]);

  const {
    template,
    canUndo,
    canRedo,
    clipboard,
    resetHistory,
    commitTemplate,
    setTransientTemplate,
    finalizeTransientCommit,
    undo,
    redo,
    copyLayers,
  } = useMotionEditorHistory(resolvedInitialTemplate);

  const [aspectRatio, setAspectRatio] = useState<MotionTitleAspectRatio>(() => {
    const candidate =
      defaultAspectRatio &&
      resolvedInitialTemplate.aspectRatios.includes(defaultAspectRatio)
        ? defaultAspectRatio
        : resolvedInitialTemplate.canvas.defaultAspectRatio;
    return candidate || '16:9';
  });
  const [customDimensions, setCustomDimensions] = useState<{ width: number; height: number }>(() => {
    const raw =
      resolvedInitialTemplate.canvas.dimensions.custom ??
      resolvedInitialTemplate.canvas.customDimensions ??
      { width: 1920, height: 600 };
    return clampCustomDimensions(raw.width, raw.height);
  });

  const [selectedLayerIds, setSelectedLayerIds] = useState<string[]>(() => {
    const first = resolvedInitialTemplate.layers[0]?.id;
    return first ? [first] : [];
  });

  const initialDefaults = useMemo(
    () => buildDefaultUserValues(resolvedInitialTemplate),
    [resolvedInitialTemplate]
  );
  const [userValues, setUserValues] = useState<Record<string, string>>(
    initialDefaults.userValues
  );
  const [userColors, setUserColors] = useState<Record<string, string>>(
    initialDefaults.userColors
  );
  const [userLogos, setUserLogos] = useState<Record<string, string>>(
    initialDefaults.userLogos
  );
  const [selectedVariantId, setSelectedVariantId] = useState<string | undefined>(
    initialDefaults.variantId
  );

  // Playback & Canvas state
  const [currentTimeSec, setCurrentTimeSec] = useState<number>(0.8);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [loopEnabled, setLoopEnabled] = useState<boolean>(true);
  const [canvasZoom, setCanvasZoom] = useState<'fit' | number>('fit');
  const [isPreviewFull, setIsPreviewFull] = useState<boolean>(false);
  const [showSafeArea, setShowSafeArea] = useState<boolean>(false);
  const [showCenterGuides, setShowCenterGuides] = useState<boolean>(false);
  const [previewBackdrop, setPreviewBackdrop] = useState<CanvasPreviewBackdropState>(() => {
    const saved = loadSavedPreviewBackdrop();
    if (resolvedInitialTemplate.composition.background.mode !== 'transparent') {
      return { ...saved, preset: 'template' };
    }
    return saved.preset === 'template' ? { ...saved, preset: 'dark' } : saved;
  });

  const handleUpdatePreviewBackdrop = useCallback(
    (next: CanvasPreviewBackdropState) => {
      if (next.preset !== 'template') {
        savePreviewBackdrop(next);
      }
      setPreviewBackdrop(next);
    },
    []
  );

  // Photoshop 5-zone Workbench state
  const [activeTool, setActiveTool] = useState<LeftToolId>(() =>
    domain === 'motion_graphic' ? 'media' : 'templates'
  );
  const [isLeftDrawerOpen, setIsLeftDrawerOpen] = useState<boolean>(() => isDesktop);
  const [isRightPropsOpen, setIsRightPropsOpen] = useState<boolean>(true);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState<boolean>(false);
  const [propsFocusSection, setPropsFocusSection] = useState<'default' | 'color' | 'animation'>(
    'default'
  );
  const [propsFocusTrigger, setPropsFocusTrigger] = useState<number>(0);

  // Mobile sheet state (<768px)
  const [mobileSheet, setMobileSheet] = useState<MobileSheetTab>('none');

  // Modals & Dropdowns
  const [isBrowserOpen, setIsBrowserOpen] = useState<boolean>(false);
  const [isExportVideoOpen, setIsExportVideoOpen] = useState<boolean>(false);
  const [isExportMenuOpen, setIsExportMenuOpen] = useState<boolean>(false);
  const [isApplyMenuOpen, setIsApplyMenuOpen] = useState<boolean>(false);
  const [importReportResult, setImportReportResult] =
    useState<ImportedTemplatePackageResult | null>(null);
  const [isSavingAdmin, setIsSavingAdmin] = useState<boolean>(false);
  const [fontBrowserClassFilter, setFontBrowserClassFilter] = useState<
    MotionFontClassification | 'all'
  >('all');
  const [newThemeCategory, setNewThemeCategory] = useState<MotionTitleCategory>('documentary');
  const [isVersionModalOpen, setIsVersionModalOpen] = useState<boolean>(false);
  const [versionHistory, setVersionHistory] = useState<MotionTitleVersionRecord[]>([]);
  const [isLoadingVersions, setIsLoadingVersions] = useState<boolean>(false);

  const importFileRef = useRef<HTMLInputElement | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const applyMenuRef = useRef<HTMLDivElement | null>(null);

  const updateCustomDimensions = useCallback(
    (rawW: number, rawH: number) => {
      const clamped = clampCustomDimensions(rawW, rawH);
      setCustomDimensions(clamped);
      commitTemplate((prev) => ({
        ...prev,
        canvas: {
          ...prev.canvas,
          customDimensions: clamped,
          dimensions: {
            ...prev.canvas.dimensions,
            custom: clamped,
          },
        },
      }));
    },
    [commitTemplate]
  );

  const loadTemplateIntoWorkbench = useCallback(
    (nextTpl: UniversalMotionTemplate, preferredRatio?: MotionTitleAspectRatio) => {
      const cloned = JSON.parse(JSON.stringify(nextTpl)) as UniversalMotionTemplate;
      resetHistory(cloned);
      const defs = buildDefaultUserValues(cloned);
      setUserValues(defs.userValues);
      setUserColors(defs.userColors);
      setUserLogos(defs.userLogos);
      setSelectedVariantId(defs.variantId);
      const targetRatio =
        preferredRatio &&
        (cloned.aspectRatios.includes(preferredRatio) ||
          (preferredRatio === 'custom' && (isAdmin || cloned.metadata.allowCustomAspectRatio !== false)))
          ? preferredRatio
          : cloned.canvas.defaultAspectRatio;
      setAspectRatio(targetRatio);
      const rawCustom =
        cloned.canvas.dimensions.custom ??
        cloned.canvas.customDimensions ??
        { width: 1920, height: 600 };
      setCustomDimensions(clampCustomDimensions(rawCustom.width, rawCustom.height));
      setSelectedLayerIds(cloned.layers[0] ? [cloned.layers[0].id] : []);
      setCurrentTimeSec(0);
      setIsPlaying(true);
      onTemplateSelected?.(cloned);
    },
    [isAdmin, onTemplateSelected, resetHistory]
  );

  // Autosave working draft
  useEffect(() => {
    const timer = window.setTimeout(() => {
      saveEditorWorkingDraft(draftScopeKey, template);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [draftScopeKey, template]);

  // Playback RAF loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();
    const duration = Math.max(0.5, template.composition.durationSec || 4);

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      setCurrentTimeSec((prev) => {
        const next = prev + dt;
        if (next >= duration) {
          if (loopEnabled) {
            return next % duration;
          }
          setIsPlaying(false);
          return duration;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, loopEnabled, template.composition.durationSec]);

  // Close floating dropdowns on outside click
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (
        isExportMenuOpen &&
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setIsExportMenuOpen(false);
      }
      if (
        isApplyMenuOpen &&
        applyMenuRef.current &&
        !applyMenuRef.current.contains(e.target as Node)
      ) {
        setIsApplyMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [isExportMenuOpen, isApplyMenuOpen]);

  const openRightPropertiesFocused = useCallback(
    (focus: 'default' | 'color' | 'animation' = 'default') => {
      setPropsFocusSection(focus);
      setPropsFocusTrigger((n) => n + 1);
      if (useWorkbenchLayout) {
        setIsRightPropsOpen(true);
      } else {
        setMobileSheet('properties');
      }
    },
    [useWorkbenchLayout]
  );

  const handleSelectLeftTool = useCallback(
    (tool: LeftToolId) => {
      if (tool === 'select') {
        setActiveTool('select');
        setIsLeftDrawerOpen(false);
        return;
      }
      if (tool === activeTool && isLeftDrawerOpen) {
        setIsLeftDrawerOpen(false);
        return;
      }
      setActiveTool(tool);
      setIsLeftDrawerOpen(true);
      if (tool === 'color') openRightPropertiesFocused('color');
      else if (tool === 'animation') openRightPropertiesFocused('animation');
    },
    [activeTool, isLeftDrawerOpen, openRightPropertiesFocused]
  );

  // Layer actions
  const handleAddLayer = useCallback(
    (type: MotionTitleLayerType) => {
      const maxZ = template.layers.reduce((m, l) => Math.max(m, l.zIndex), 0);
      const newLayer = createDefaultUniversalLayer(type, maxZ + 1, aspectRatio);
      commitTemplate((prev) => ({
        ...prev,
        layers: normalizeLayerZOrder([...prev.layers, newLayer]),
      }));
      setSelectedLayerIds([newLayer.id]);
      if (useWorkbenchLayout) {
        setIsRightPropsOpen(true);
      } else {
        setMobileSheet('properties');
      }
      onNotify?.(`Đã thêm layer "${newLayer.name}".`);
    },
    [aspectRatio, commitTemplate, onNotify, template.layers, useWorkbenchLayout]
  );

  const handleDuplicateSelected = useCallback(
    (explicitId?: string) => {
      const targetIds = explicitId ? [explicitId] : selectedLayerIds;
      if (targetIds.length === 0) return;
      const newIds: string[] = [];
      commitTemplate((prev) => {
        const res = duplicateLayersList(prev.layers, targetIds);
        newIds.push(...res.duplicatedIds);
        return {
          ...prev,
          layers: res.layers,
        };
      });
      if (newIds.length > 0) {
        setSelectedLayerIds(newIds);
      }
    },
    [commitTemplate, selectedLayerIds]
  );

  const handlePasteLayers = useCallback(() => {
    if (clipboard.length === 0) return;
    const pastedIds: string[] = [];
    commitTemplate((prev) => {
      let maxZ = prev.layers.reduce((m, l) => Math.max(m, l.zIndex), 0);
      const cloned = clipboard.map((item) => {
        const copy = JSON.parse(JSON.stringify(item)) as UniversalLayerRecord;
        maxZ += 1;
        copy.id = makeUniqueLayerId(copy.type);
        copy.name = `${copy.name} (Dán)`;
        copy.zIndex = maxZ;
        copy.groupId = undefined;
        copy.properties.position = {
          x: Math.min(95, copy.properties.position.x + 2),
          y: Math.min(95, copy.properties.position.y + 2),
        };
        pastedIds.push(copy.id);
        return copy;
      });
      return {
        ...prev,
        layers: normalizeLayerZOrder([...prev.layers, ...cloned]),
      };
    });
    if (pastedIds.length > 0) {
      setSelectedLayerIds(pastedIds);
    }
  }, [clipboard, commitTemplate]);

  const handleDeleteSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    const delSet = new Set(selectedLayerIds);
    commitTemplate((prev) => {
      const kept = prev.layers.filter((l) => {
        if (!delSet.has(l.id)) return true;
        return l.locked && !isAdmin;
      });
      return {
        ...prev,
        layers: normalizeLayerZOrder(kept),
      };
    });
    setSelectedLayerIds([]);
  }, [commitTemplate, isAdmin, selectedLayerIds]);

  const handleGroupSelected = useCallback(() => {
    if (selectedLayerIds.length < 2) return;
    let createdGroupId = '';
    commitTemplate((prev) => {
      const res = groupSelectedLayers(prev.layers, selectedLayerIds, aspectRatio);
      createdGroupId = res.groupId ?? '';
      return {
        ...prev,
        layers: normalizeLayerZOrder(res.layers),
      };
    });
    if (createdGroupId) {
      setSelectedLayerIds([createdGroupId]);
    }
  }, [aspectRatio, commitTemplate, selectedLayerIds]);

  const handleUngroupSelected = useCallback(() => {
    if (selectedLayerIds.length === 0) return;
    commitTemplate((prev) => ({
      ...prev,
      layers: ungroupSelectedLayers(prev.layers, selectedLayerIds).layers,
    }));
  }, [commitTemplate, selectedLayerIds]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isPreviewFull) return;
      const activeEl = document.activeElement as HTMLElement | null;
      if (
        activeEl &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable)
      ) {
        return;
      }

      if (e.key.toLowerCase() === 'v' && !e.ctrlKey && !e.metaKey) {
        setActiveTool('select');
        setIsLeftDrawerOpen(false);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        if (selectedLayerIds.length > 0) {
          e.preventDefault();
          const n = copyLayers(selectedLayerIds);
          if (n > 0) onNotify?.(`Đã sao chép ${n} layer.`);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        if (clipboard.length > 0) {
          e.preventDefault();
          handlePasteLayers();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        if (selectedLayerIds.length > 0) {
          e.preventDefault();
          handleDuplicateSelected();
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'g') {
        if (e.shiftKey) {
          e.preventDefault();
          handleUngroupSelected();
        } else if (selectedLayerIds.length >= 2) {
          e.preventDefault();
          handleGroupSelected();
        }
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        if (selectedLayerIds.length > 0) {
          e.preventDefault();
          handleDeleteSelected();
        }
      } else if (
        e.key === 'ArrowLeft' ||
        e.key === 'ArrowRight' ||
        e.key === 'ArrowUp' ||
        e.key === 'ArrowDown'
      ) {
        if (selectedLayerIds.length > 0) {
          e.preventDefault();
          const step = e.shiftKey ? 2 : 0.5;
          const dx = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
          const dy = e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
          const selSet = new Set(selectedLayerIds);
          commitTemplate((prev) => ({
            ...prev,
            layers: prev.layers.map((l) => {
              if (!selSet.has(l.id) || (l.locked && !isAdmin)) return l;
              return {
                ...l,
                properties: {
                  ...l.properties,
                  position: {
                    x: Math.max(
                      -20,
                      Math.min(120, Math.round((l.properties.position.x + dx) * 10) / 10)
                    ),
                    y: Math.max(
                      -20,
                      Math.min(120, Math.round((l.properties.position.y + dy) * 10) / 10)
                    ),
                  },
                },
              };
            }),
          }));
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    clipboard.length,
    commitTemplate,
    copyLayers,
    handleDeleteSelected,
    handleDuplicateSelected,
    handleGroupSelected,
    handlePasteLayers,
    handleUngroupSelected,
    isAdmin,
    isPreviewFull,
    onNotify,
    redo,
    selectedLayerIds,
    undo,
  ]);

  // Template Import / Export
  const handleImportFile = async (file: File) => {
    try {
      const targetModule = domain === 'motion_graphic' ? 'motion_graphic' : 'motion_title';
      const result = await parseImportedUniversalTemplateFile(file, targetModule);
      setImportReportResult(result);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không đọc được tệp template.');
    }
  };

  const handleExportTemplateJson = () => {
    const clean = syncTemplateDerivedFields(template);
    const slug = (clean.metadata.code || clean.metadata.name || 'motion-template')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_');
    const fileName = `${slug}.universal.json`;
    const blob = exportUniversalTemplateJsonBlob(clean);
    triggerBlobDownload(blob, fileName);
    setIsExportMenuOpen(false);
    onNotify?.(`Đã xuất template JSON "${fileName}".`);
  };

  const handleExportMotionPack = async () => {
    const clean = syncTemplateDerivedFields(template);
    const slug = (clean.metadata.code || clean.metadata.name || 'motion-template')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_');
    const fileName = `${slug}.motionpack`;
    const blob = await exportMotionPackBlob(clean);
    triggerBlobDownload(blob, fileName);
    setIsExportMenuOpen(false);
    onNotify?.(`Đã đóng gói "${fileName}".`);
  };

  const handleSaveAsAdmin = async (
    overrideStatus?: MotionTemplateStatus,
    note?: string
  ) => {
    setIsSavingAdmin(true);
    try {
      const targetTpl: UniversalMotionTemplate = overrideStatus
        ? {
            ...template,
            metadata: {
              ...template.metadata,
              status: overrideStatus,
              updatedAt: new Date().toISOString(),
            },
          }
        : template;
      if (overrideStatus) {
        commitTemplate(() => targetTpl);
      }
      await persistUniversalTemplateAsAdmin(
        targetTpl,
        note ??
          (overrideStatus === 'published'
            ? 'Xuất bản Opening Title lên User Library'
            : 'Lưu từ Unified Motion Editor')
      );
      onNotify?.(
        overrideStatus === 'published'
          ? `Đã xuất bản "${targetTpl.metadata.name}" cho User sử dụng.`
          : `Đã lưu mẫu "${targetTpl.metadata.name}" vào hệ thống.`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Lỗi khi lưu template.');
    } finally {
      setIsSavingAdmin(false);
    }
  };

  const handleOpenVersionHistory = async () => {
    setIsVersionModalOpen(true);
    setIsLoadingVersions(true);
    try {
      const versions = await listMotionTitleVersions(template.metadata.id);
      setVersionHistory(versions);
    } finally {
      setIsLoadingVersions(false);
    }
  };

  const handleCreateNewOpeningTemplate = (cat: MotionTitleCategory) => {
    const blank = createBlankMotionTitleTemplate(cat);
    const univ = motionTitleToUniversal(blank);
    loadTemplateIntoWorkbench(univ, aspectRatio);
    setIsRightPropsOpen(true);
    onNotify?.(`Đã tạo mẫu Opening Title mới (${cat}).`);
  };

  const handleResetUserFields = () => {
    const defs = buildDefaultUserValues(template);
    setUserValues(defs.userValues);
    setUserColors(defs.userColors);
    setUserLogos(defs.userLogos);
    setSelectedVariantId(defs.variantId);
  };

  const zoomNumeric = canvasZoom === 'fit' ? 1 : canvasZoom;
  const stepZoom = (dir: -1 | 1) => {
    if (dir > 0) {
      const next = ZOOM_STEPS.find((z) => z > zoomNumeric + 0.02) ?? 2;
      setCanvasZoom(next);
    } else {
      const prev = [...ZOOM_STEPS].reverse().find((z) => z < zoomNumeric - 0.02) ?? 0.5;
      setCanvasZoom(prev);
    }
  };

  const effectiveAspectRatios: MotionTitleAspectRatio[] = useMemo(() => {
    const base: MotionTitleAspectRatio[] = ['16:9', '9:16', '1:1'];
    if (isAdmin || template.metadata.allowCustomAspectRatio !== false) {
      base.push('custom');
    }
    return base;
  }, [isAdmin, template.metadata.allowCustomAspectRatio]);

  const primarySelectedLayer = useMemo(
    () =>
      selectedLayerIds.length === 1
        ? template.layers.find((l) => l.id === selectedLayerIds[0]) ?? null
        : null,
    [template.layers, selectedLayerIds]
  );

  const textEditableFields = useMemo(
    () => template.editableFields.filter((f) => f.type === 'text' || f.type === 'textarea'),
    [template.editableFields]
  );
  const colorEditableFields = useMemo(
    () => template.editableFields.filter((f) => f.type === 'color'),
    [template.editableFields]
  );

  const renderDrawerBody = (tab: Exclude<LeftToolId, 'select'>) => {
    if (tab === 'templates') {
      return (
        <div className="h-full flex flex-col min-h-0">
          {isAdmin && domain === 'motion_title' && (
            <div className="p-2.5 border-b border-white/[0.08] bg-[#101218] space-y-1.5 shrink-0">
              <div className="text-[10.5px] font-semibold text-[#D4A359]">
                Admin · Tạo mẫu Opening Title mới
              </div>
              <div className="flex items-center gap-1.5">
                <select
                  value={newThemeCategory}
                  onChange={(e) => setNewThemeCategory(e.target.value as MotionTitleCategory)}
                  className="flex-1 min-w-0 h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-[11px] text-white"
                >
                  {OPENING_TITLE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.shortLabel}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => handleCreateNewOpeningTemplate(newThemeCategory)}
                  className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] text-[11px] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-3 h-3" /> Tạo mới
                </button>
              </div>
            </div>
          )}
          <div className="flex-1 min-h-0 overflow-hidden">
            <UnifiedTemplatesDrawer
              domainFilter={domain}
              aspectRatio={aspectRatio}
              selectedTemplateId={template.metadata.id}
              isAdmin={isAdmin}
              onSelectTemplate={(tpl) => {
                loadTemplateIntoWorkbench(tpl, aspectRatio);
                if (!useWorkbenchLayout) setMobileSheet('none');
              }}
              onOpenFullBrowser={() => setIsBrowserOpen(true)}
              onTriggerImport={() => importFileRef.current?.click()}
            />
          </div>
        </div>
      );
    }

    if (tab === 'layers') {
      return (
        <UnifiedLayersPanel
          layers={template.layers}
          selectedLayerIds={selectedLayerIds}
          onSelectLayers={setSelectedLayerIds}
          onCommitLayers={(updater) =>
            commitTemplate((prev) => ({
              ...prev,
              layers: normalizeLayerZOrder(updater(prev.layers)),
            }))
          }
          onDuplicateLayer={(id) => handleDuplicateSelected(id)}
          onGroupSelected={handleGroupSelected}
          onUngroupSelected={handleUngroupSelected}
        />
      );
    }

    if (tab === 'text') {
      const canEditFontOnSelected = Boolean(
        primarySelectedLayer?.type === 'text' &&
          (isAdmin ||
            (!primarySelectedLayer.locked &&
              !primarySelectedLayer.customizationRule?.locked &&
              primarySelectedLayer.customizationRule?.editable !== false &&
              !template.lockedProperties?.fontFamily &&
              primarySelectedLayer.customizationRule?.allowFontEdit !== false))
      );
      const restrictedFontsForSelected =
        !isAdmin && primarySelectedLayer?.customizationRule?.allowedFonts?.length
          ? new Set(primarySelectedLayer.customizationRule.allowedFonts)
          : null;
      const fontsShown = CURATED_OPENING_FONTS.filter((f) => {
        if (restrictedFontsForSelected && !restrictedFontsForSelected.has(f.family)) return false;
        if (fontBrowserClassFilter !== 'all' && f.classification !== fontBrowserClassFilter) {
          return false;
        }
        return true;
      });

      return (
        <div className="h-full overflow-y-auto p-3 space-y-3.5 text-xs">
          {(isAdmin || template.layers.length === 0) && (
            <button
              type="button"
              onClick={() => handleAddLayer('text')}
              className="w-full min-h-[38px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-4 h-4" /> Thêm Layer Chữ mới
            </button>
          )}

          {textEditableFields.length > 0 && (
            <div className="space-y-2.5 pt-1">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Nội dung chữ của mẫu
              </div>
              {textEditableFields.map((field) => {
                const curVal = userValues[field.key] ?? field.defaultValue ?? '';
                return (
                  <div key={field.key} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[#CBD5E1]">{field.label}</span>
                      {field.layerId && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedLayerIds([field.layerId!]);
                            openRightPropertiesFocused('default');
                          }}
                          className="text-[10px] text-[#D4A359] hover:underline cursor-pointer"
                        >
                          Chọn lớp
                        </button>
                      )}
                    </div>
                    {field.type === 'textarea' ? (
                      <textarea
                        rows={2}
                        maxLength={field.maxLength}
                        value={curVal}
                        onChange={(e) =>
                          setUserValues((p) => ({ ...p, [field.key]: e.target.value }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white focus:outline-none focus:border-[#D4A359]"
                      />
                    ) : (
                      <input
                        type="text"
                        maxLength={field.maxLength}
                        value={curVal}
                        onChange={(e) =>
                          setUserValues((p) => ({ ...p, [field.key]: e.target.value }))
                        }
                        className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white focus:outline-none focus:border-[#D4A359]"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 26 Curated Vietnamese Font Browser */}
          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#D4A359]">
                26 Font Chuẩn Việt
              </span>
              <span className="text-[10px] text-[#64748B] font-mono tabular-nums">
                {fontsShown.length} fonts
              </span>
            </div>
            <select
              value={fontBrowserClassFilter}
              onChange={(e) =>
                setFontBrowserClassFilter(e.target.value as MotionFontClassification | 'all')
              }
              className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 text-[11px] text-white"
            >
              <option value="all">Tất cả 8 phân loại Font</option>
              {(Object.keys(FONT_CLASSIFICATION_LABELS) as MotionFontClassification[]).map((cls) => (
                <option key={cls} value={cls}>
                  {FONT_CLASSIFICATION_LABELS[cls]}
                </option>
              ))}
            </select>

            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
              {fontsShown.map((f) => {
                const isSelectedFont = primarySelectedLayer?.properties.textStyle?.fontFamily === f.family;
                return (
                  <button
                    key={f.family}
                    type="button"
                    disabled={!canEditFontOnSelected}
                    onClick={() => {
                      if (!primarySelectedLayer) return;
                      commitTemplate((prev) => ({
                        ...prev,
                        layers: prev.layers.map((l) =>
                          l.id === primarySelectedLayer.id && l.properties.textStyle
                            ? {
                                ...l,
                                properties: {
                                  ...l.properties,
                                  textStyle: {
                                    ...l.properties.textStyle,
                                    fontFamily: f.family,
                                  },
                                },
                              }
                            : l
                        ),
                      }));
                    }}
                    className={`w-full p-2 rounded-lg border text-left transition-colors cursor-pointer disabled:opacity-45 ${
                      isSelectedFont
                        ? 'bg-[#D4A359]/15 border-[#D4A359]'
                        : 'bg-[#0B0C0E] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-white">{f.family}</span>
                      <span className="text-[9.5px] text-[#94A3B8]">{f.classification}</span>
                    </div>
                    <div
                      style={{ fontFamily: f.fallbackStack }}
                      className="text-[12px] text-[#E2E8F0] truncate mt-0.5"
                    >
                      {VIETNAMESE_TEST_SENTENCE}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8 Font Pairings */}
          {isAdmin && (
            <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                8 Cặp Font Opening Title
              </div>
              <div className="space-y-1">
                {FONT_PAIRING_PRESETS.map((pair) => (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() =>
                      commitTemplate((prev) => {
                        let firstDone = false;
                        return {
                          ...prev,
                          metadata: {
                            ...prev.metadata,
                            fontPairing: {
                              primaryFont: pair.primaryFont,
                              secondaryFont: pair.secondaryFont,
                              label: pair.label,
                            },
                          },
                          layers: prev.layers.map((l) => {
                            if (l.type !== 'text' || !l.properties.textStyle) return l;
                            const isPrimary = !firstDone || l.properties.textStyle.fontSize >= 44;
                            if (!firstDone) firstDone = true;
                            return {
                              ...l,
                              properties: {
                                ...l.properties,
                                textStyle: {
                                  ...l.properties.textStyle,
                                  fontFamily: isPrimary ? pair.primaryFont : pair.secondaryFont,
                                  fontWeight: isPrimary ? pair.primaryWeight : pair.secondaryWeight,
                                },
                              },
                            };
                          }),
                        };
                      })
                    }
                    className="w-full p-2 rounded-lg bg-[#0B0C0E] border border-white/10 hover:border-[#D4A359] text-left cursor-pointer"
                  >
                    <div className="text-[10.5px] font-semibold text-[#E8C587]">{pair.themeLabel}</div>
                    <div className="text-[10px] text-[#CBD5E1]">{pair.label}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => openRightPropertiesFocused('default')}
            className="w-full h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#F5F5F7] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Mở Font & Kiểu chữ bên phải</span>
          </button>
        </div>
      );
    }

    if (tab === 'shapes') {
      return (
        <div className="h-full overflow-y-auto p-3 space-y-3.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Thêm Hình khối & SVG
            </span>
            <span className="text-[11px] text-[#64748B] tabular-nums">
              {template.layers.length} lớp
            </span>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {SHAPE_ADD_ITEMS.map((item) => (
              <button
                key={item.type}
                type="button"
                onClick={() => handleAddLayer(item.type)}
                className="min-h-[42px] p-2 rounded-lg bg-[#191C23] hover:bg-[#222630] border border-white/[0.08] hover:border-[#D4A359]/45 text-left flex items-center gap-2 transition-colors cursor-pointer"
              >
                {item.icon}
                <span className="text-[11px] font-medium text-[#E2E8F0] truncate">
                  {item.label}
                </span>
              </button>
            ))}
          </div>

          {/* 6 Opening Title Graphic Elements */}
          <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
            <span className="text-[11px] text-[#D4A359] font-semibold block">
              Graphic Elements (Opening)
            </span>
            <div className="grid grid-cols-2 gap-1.5">
              {GRAPHIC_ELEMENT_PRESETS.map((ge) => (
                <button
                  key={ge.preset}
                  type="button"
                  onClick={() => {
                    const maxZ = template.layers.reduce((m, l) => Math.max(m, l.zIndex), 0);
                    const layer = createDefaultUniversalLayer('decorative', maxZ + 1, aspectRatio);
                    layer.name = ge.label;
                    layer.properties.style.shapePreset = ge.preset;
                    commitTemplate((prev) => ({
                      ...prev,
                      layers: normalizeLayerZOrder([...prev.layers, layer]),
                    }));
                    setSelectedLayerIds([layer.id]);
                    if (useWorkbenchLayout) setIsRightPropsOpen(true);
                  }}
                  className="h-8 px-2 rounded-lg bg-[#0B0C0E] hover:bg-[#191C23] border border-white/10 hover:border-[#D4A359]/50 text-[10.5px] text-[#CBD5E1] truncate text-left cursor-pointer"
                >
                  {ge.label}
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2.5 border-t border-white/[0.08] space-y-2">
            <span className="text-[11px] text-[#9CA3AF] block">Thao tác nhanh lớp chọn</span>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                disabled={selectedLayerIds.length === 0}
                onClick={() => {
                  const n = copyLayers(selectedLayerIds);
                  if (n > 0) onNotify?.(`Đã sao chép ${n} layer.`);
                }}
                className="min-h-[34px] px-2 rounded-lg bg-[#191C23] hover:bg-[#222630] disabled:opacity-35 border border-white/[0.08] text-[11px] text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Copy className="w-3.5 h-3.5" /> Sao chép
              </button>
              <button
                type="button"
                disabled={clipboard.length === 0}
                onClick={handlePasteLayers}
                className="min-h-[34px] px-2 rounded-lg bg-[#191C23] hover:bg-[#222630] disabled:opacity-35 border border-white/[0.08] text-[11px] text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Dán ({clipboard.length})
              </button>
              <button
                type="button"
                disabled={selectedLayerIds.length < 2}
                onClick={handleGroupSelected}
                className="min-h-[34px] px-2 rounded-lg bg-[#191C23] hover:bg-[#222630] disabled:opacity-35 border border-white/[0.08] text-[11px] text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Group className="w-3.5 h-3.5" /> Nhóm
              </button>
              <button
                type="button"
                disabled={selectedLayerIds.length === 0}
                onClick={handleUngroupSelected}
                className="min-h-[34px] px-2 rounded-lg bg-[#191C23] hover:bg-[#222630] disabled:opacity-35 border border-white/[0.08] text-[11px] text-[#E2E8F0] flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Ungroup className="w-3.5 h-3.5" /> Tách nhóm
              </button>
            </div>
            <button
              type="button"
              disabled={selectedLayerIds.length === 0}
              onClick={handleDeleteSelected}
              className="w-full min-h-[34px] px-2 rounded-lg bg-rose-950/30 hover:bg-rose-900/45 disabled:opacity-35 border border-rose-500/25 text-[11px] text-rose-300 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Xóa layer đang chọn
            </button>
          </div>
        </div>
      );
    }

    if (tab === 'media') {
      return (
        <div className="h-full overflow-y-auto p-3 space-y-3.5 text-xs">
          {motionGraphicPhotosSlot}

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Thêm Lớp Ảnh & Logo
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => handleAddLayer('logo')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Thêm Logo
              </button>
              <button
                type="button"
                onClick={() => handleAddLayer('image')}
                className="min-h-[38px] px-2.5 rounded-lg bg-[#191C23] hover:bg-[#222630] border border-white/[0.1] text-[#E5E7EB] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Image className="w-3.5 h-3.5 text-pink-400" /> Thêm Ảnh
              </button>
            </div>
          </div>
        </div>
      );
    }

    if (tab === 'color') {
      return (
        <div className="h-full overflow-y-auto p-3 space-y-3.5 text-xs">
          {colorEditableFields.length > 0 && (
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                Bảng màu thương hiệu
              </div>
              {colorEditableFields.map((field) => {
                const locked = !isAdmin && template.lockedProperties?.colors;
                const val = userColors[field.key] ?? field.defaultValue ?? '#D4A359';
                return (
                  <div key={field.key} className="space-y-1">
                    <span className="text-[11px] text-[#CBD5E1] block">{field.label}</span>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={locked}
                        value={val.startsWith('#') && val.length === 7 ? val : '#D4A359'}
                        onChange={(e) =>
                          setUserColors((p) => ({ ...p, [field.key]: e.target.value }))
                        }
                        className="w-8 h-8 rounded bg-transparent border border-white/15 cursor-pointer disabled:opacity-40"
                      />
                      <input
                        type="text"
                        disabled={locked}
                        value={val}
                        onChange={(e) =>
                          setUserColors((p) => ({ ...p, [field.key]: e.target.value }))
                        }
                        className="flex-1 h-8 px-2 rounded bg-[#0B0C0E] border border-white/10 text-white font-mono text-[11px]"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Nền Canvas xem trước (Preview)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {template.composition.background.mode !== 'transparent' && (
                <button
                  type="button"
                  onClick={() =>
                    setPreviewBackdrop((prev) => ({ ...prev, preset: 'template' }))
                  }
                  className={`col-span-2 h-7 px-2 rounded border text-[11px] font-medium cursor-pointer ${
                    getEffectiveBackdropPreset(previewBackdrop, template.composition.background.mode) ===
                    'template'
                      ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F4DDA8] font-semibold'
                      : 'bg-[#0B0C0E] border-white/10 text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  Nền gốc của mẫu
                </button>
              )}
              {BACKDROP_QUICK_PRESETS.map((p) => {
                const eff = getEffectiveBackdropPreset(
                  previewBackdrop,
                  template.composition.background.mode
                );
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      handleUpdatePreviewBackdrop({ ...previewBackdrop, preset: p.id })
                    }
                    className={`h-7 px-2 rounded border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                      eff === p.id
                        ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F4DDA8] font-semibold'
                        : 'bg-[#0B0C0E] border-white/10 text-[#CBD5E1] hover:text-white'
                    }`}
                  >
                    <span className={`w-3 h-3 rounded-sm border border-white/25 shrink-0 ${p.swatchClass}`} />
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              {BACKDROP_COLOR_SWATCHES.slice(0, 6).map((sw) => (
                <button
                  key={sw.color}
                  type="button"
                  title={sw.label}
                  onClick={() =>
                    handleUpdatePreviewBackdrop({
                      ...previewBackdrop,
                      preset: 'custom_color',
                      customColor: sw.color,
                    })
                  }
                  style={{ backgroundColor: sw.color }}
                  className="w-5 h-5 rounded border border-white/25 cursor-pointer hover:scale-105 transition-transform"
                />
              ))}
              <input
                type="color"
                value={previewBackdrop.customColor}
                title="Chọn màu nền xem trước tùy ý"
                onChange={(e) =>
                  handleUpdatePreviewBackdrop({
                    ...previewBackdrop,
                    preset: 'custom_color',
                    customColor: e.target.value,
                  })
                }
                className="w-6 h-5 rounded bg-transparent border border-white/20 cursor-pointer"
              />
            </div>
            <p className="text-[10.5px] text-[#94A3B8] leading-snug">
              Chỉ dùng để dễ nhìn chữ & hiệu ứng khi chỉnh sửa — không ảnh hưởng file xuất trong suốt.
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-white/[0.08]">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Nền thực tế khi xuất (Composition)
            </div>
            <select
              disabled={!isAdmin && template.lockedProperties?.background}
              value={template.composition.background.mode}
              onChange={(e) =>
                commitTemplate((prev) => ({
                  ...prev,
                  composition: {
                    ...prev.composition,
                    background: {
                      ...prev.composition.background,
                      mode: e.target.value as UniversalMotionTemplate['composition']['background']['mode'],
                    },
                  },
                }))
              }
              className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
            >
              <option value="transparent">Trong suốt (Alpha Overlay)</option>
              <option value="solid">Màu đơn sắc (Solid)</option>
              <option value="linear_gradient">Gradient tuyến tính</option>
              <option value="radial_gradient">Radial Glow</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => openRightPropertiesFocused('color')}
            className="w-full h-8 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>Mở chỉnh Màu chi tiết bên phải</span>
          </button>
        </div>
      );
    }

    // animation tab
    return (
      <div className="h-full overflow-y-auto p-3 space-y-3.5 text-xs">
        {template.composition.allowedAnimationVariants.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
              Nhịp chuyển động
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {template.composition.allowedAnimationVariants.map((v, idx) => {
                const active =
                  selectedVariantId === v.id || (!selectedVariantId && idx === 0);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariantId(v.id)}
                    className={`h-8 px-2 rounded text-[11px] font-medium truncate cursor-pointer ${
                      active
                        ? 'bg-[#D4A359]/20 border border-[#D4A359] text-[#E4B872]'
                        : 'bg-[#0B0C0E] border border-white/10 text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {v.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-1.5 pt-2 border-t border-white/[0.08]">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Hiệu ứng nhanh cho Layer chọn
          </div>
          {primarySelectedLayer && !primarySelectedLayer.locked ? (
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                {QUICK_TECHNIQUES.map((t) => {
                  const active = primarySelectedLayer.animation.technique === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        commitTemplate((prev) => ({
                          ...prev,
                          layers: prev.layers.map((l) =>
                            l.id === primarySelectedLayer.id
                              ? { ...l, animation: { ...l.animation, technique: t.id } }
                              : l
                          ),
                        }));
                        openRightPropertiesFocused('animation');
                      }}
                      className={`h-8 px-2 rounded-md border text-[11px] font-medium truncate cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#191C23] hover:bg-[#222630] border-white/[0.08] text-[#D1D5DB]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <div className="text-[10.5px] text-[#9CA3AF] pt-1">Chuyển động giữ (Hold)</div>
              <div className="grid grid-cols-2 gap-1.5">
                {QUICK_HOLD_EFFECTS.map((h) => {
                  const active = (primarySelectedLayer.animation.holdMotion ?? 'none') === h.id;
                  return (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() =>
                        commitTemplate((prev) => ({
                          ...prev,
                          layers: prev.layers.map((l) =>
                            l.id === primarySelectedLayer.id
                              ? { ...l, animation: { ...l.animation, holdMotion: h.id } }
                              : l
                          ),
                        }))
                      }
                      className={`h-7 px-2 rounded border text-[10.5px] cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                          : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {h.label}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-[11px] text-[#94A3B8] leading-relaxed">
              Chọn một layer trên Canvas hoặc Layers để gắn nhanh kỹ thuật animation.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => openRightPropertiesFocused('animation')}
          className="w-full h-8 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[#F5F5F7] text-[11px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
        >
          <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Mở Animation bên phải</span>
        </button>
      </div>
    );
  };

  if (viewMode === 'gallery') {
    return (
      <>
        <UnifiedTemplateGalleryView
          domain={domain}
          aspectRatio={aspectRatio}
          selectedTemplateId={template.metadata.id}
          isAdmin={isAdmin}
          onChangeAspectRatio={(r) => setAspectRatio(r)}
          onSelectTemplateAndEdit={(tpl, preferredRatio) => {
            loadTemplateIntoWorkbench(tpl, preferredRatio ?? aspectRatio);
            setIsRightPropsOpen(true);
            setViewMode('editor');
          }}
          onDuplicateTemplate={(tpl) => {
            const dup: UniversalMotionTemplate = {
              ...JSON.parse(JSON.stringify(tpl)),
              metadata: {
                ...tpl.metadata,
                id: `${tpl.metadata.id}_copy_${Date.now().toString(36)}`,
                name: `${tpl.metadata.name} (Bản sao)`,
                isBuiltIn: false,
                updatedAt: new Date().toISOString(),
              },
            };
            saveImportedUniversalTemplate(dup);
            loadTemplateIntoWorkbench(dup, aspectRatio);
            setIsRightPropsOpen(true);
            setViewMode('editor');
            onNotify?.(`Đã nhân bản "${tpl.metadata.name}".`);
          }}
          onImportFileSelected={(file) => void handleImportFile(file)}
          onEnterCurrentEditor={() => setViewMode('editor')}
          onBackToEditor={onBackToEditor}
          backLabel={backLabel}
          onOpenLegacyAdminModal={onOpenLegacyAdminModal}
          legacyAdminLabel={legacyAdminLabel}
        />

        <CompatibilityReportModal
          result={importReportResult}
          onClose={() => setImportReportResult(null)}
          onConfirmImport={(importedTpl, openForCustomize) => {
            saveImportedUniversalTemplate(importedTpl);
            setImportReportResult(null);
            loadTemplateIntoWorkbench(importedTpl, aspectRatio);
            if (openForCustomize) setIsRightPropsOpen(true);
            setViewMode('editor');
            onNotify?.(`Đã nhập mẫu "${importedTpl.metadata.name}" vào thư viện.`);
          }}
        />
      </>
    );
  }

  return (
    <div className="flex-1 h-full min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden select-none">
      {/* 1. COMPACT WORKBENCH SUB-TOOLBAR */}
      <header className="h-11 px-2.5 sm:px-3.5 border-b border-white/[0.08] bg-[#111318] flex items-center justify-between gap-2 shrink-0 z-30">
        {/* Left: Back + Template Picker + Aspect Ratio */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          {onBackToEditor && (
            <button
              type="button"
              onClick={onBackToEditor}
              title={`Quay lại ${backLabel}`}
              className="min-h-[32px] px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#E2E8F0] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="hidden sm:inline">{backLabel}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setViewMode('gallery');
            }}
            title="Quay lại Kho Mẫu toàn màn hình"
            className="min-h-[32px] px-2.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/35 text-xs font-semibold text-[#F4DDA8] flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Kho Mẫu</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (useWorkbenchLayout) {
                setActiveTool('templates');
                setIsLeftDrawerOpen(true);
              } else {
                setMobileSheet('templates');
              }
            }}
            className="min-h-[32px] px-2.5 rounded-lg bg-[#181B24] hover:bg-[#202430] border border-white/10 text-xs font-medium text-white flex items-center gap-1.5 min-w-0 max-w-[155px] sm:max-w-[220px] cursor-pointer"
            title="Chọn hoặc duyệt Mẫu không che Canvas"
          >
            <FolderOpen className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
            <span className="truncate">{template.metadata.name}</span>
          </button>

          {/* Aspect Ratio Segmented Switch + Custom WxH */}
          <div className="hidden md:flex items-center gap-1.5 shrink-0">
            <div className="flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] shrink-0">
              {effectiveAspectRatios.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setAspectRatio(r)}
                  className={`h-6 px-2 rounded text-[11px] font-mono tabular-nums cursor-pointer whitespace-nowrap ${
                    aspectRatio === r
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                      : 'text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {r === 'custom' ? 'Custom' : r}
                </button>
              ))}
            </div>
            {aspectRatio === 'custom' && (
              <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-[#0B0C0E] border border-[#D4A359]/40">
                <input
                  type="number"
                  min={256}
                  max={4096}
                  step={10}
                  value={customDimensions.width}
                  onChange={(e) =>
                    updateCustomDimensions(Number(e.target.value) || 1920, customDimensions.height)
                  }
                  aria-label="Chiều rộng px"
                  className="w-14 h-6 px-1 rounded bg-[#151821] text-[11px] font-mono tabular-nums text-white text-center focus:outline-none"
                />
                <span className="text-[10px] text-[#64748B]">×</span>
                <input
                  type="number"
                  min={256}
                  max={4096}
                  step={10}
                  value={customDimensions.height}
                  onChange={(e) =>
                    updateCustomDimensions(customDimensions.width, Number(e.target.value) || 600)
                  }
                  aria-label="Chiều cao px"
                  className="w-14 h-6 px-1 rounded bg-[#151821] text-[11px] font-mono tabular-nums text-white text-center focus:outline-none"
                />
                <span className="hidden xl:inline text-[10px] font-mono text-[#D4A359] pl-1">
                  {formatAspectRatioSummary(customDimensions.width, customDimensions.height)}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Center: Undo/Redo, Zoom, Fullscreen Preview */}
        <div className="hidden md:flex items-center gap-1.5 shrink-0">
          <div className="flex items-center gap-0.5 pr-1.5 border-r border-white/[0.08]">
            <button
              type="button"
              disabled={!canUndo}
              onClick={undo}
              title="Hoàn tác (Ctrl+Z)"
              className="w-7 h-7 rounded-md hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={!canRedo}
              onClick={redo}
              title="Làm lại (Ctrl+Y)"
              className="w-7 h-7 rounded-md hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center text-[#D1D5DB] hover:text-white cursor-pointer"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="hidden lg:flex items-center gap-0.5 px-1 py-0.5 rounded-lg bg-white/[0.04] border border-white/[0.08]">
            <button
              type="button"
              onClick={() => stepZoom(-1)}
              disabled={zoomNumeric <= 0.5}
              title="Thu nhỏ Canvas"
              className="w-6 h-6 rounded hover:bg-white/[0.08] disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setCanvasZoom('fit')}
              title="Khớp khung (Fit)"
              className="min-w-[38px] h-6 px-1 rounded hover:bg-white/[0.08] text-[11px] font-mono tabular-nums text-[#E5E7EB] flex items-center justify-center cursor-pointer"
            >
              {canvasZoom === 'fit' ? 'Fit' : `${Math.round(zoomNumeric * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() => stepZoom(1)}
              disabled={zoomNumeric >= 2}
              title="Phóng to Canvas"
              className="w-6 h-6 rounded hover:bg-white/[0.08] disabled:opacity-30 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            {canvasZoom !== 'fit' && (
              <button
                type="button"
                onClick={() => setCanvasZoom('fit')}
                title="Khớp màn hình"
                className="w-6 h-6 rounded hover:bg-white/[0.08] text-[#D4A359] flex items-center justify-center cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setIsPreviewFull((v) => !v)}
            title={isPreviewFull ? 'Thu gọn Preview' : 'Xem Preview toàn màn hình'}
            className={`h-7 px-2 rounded-lg text-[11px] font-medium border flex items-center gap-1 cursor-pointer whitespace-nowrap ${
              isPreviewFull
                ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                : 'bg-white/[0.05] hover:bg-white/[0.1] border-white/[0.08] text-[#D1D5DB] hover:text-white'
            }`}
          >
            {isPreviewFull ? (
              <Minimize2 className="w-3.5 h-3.5" />
            ) : (
              <Maximize2 className="w-3.5 h-3.5" />
            )}
            <span className="hidden xl:inline">Preview</span>
          </button>
        </div>

        {/* Right: Import, Export Template, Export Video, Admin Save, Apply */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            title="Nhập template JSON hoặc .motionpack"
            className="min-h-[32px] px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#E2E8F0] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Nhập</span>
          </button>
          <input
            ref={importFileRef}
            type="file"
            accept=".json,.motionpack,.zip"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImportFile(f);
              e.target.value = '';
            }}
          />

          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setIsExportMenuOpen((v) => !v)}
              title="Xuất Template dùng chung"
              className="min-h-[32px] px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs font-medium text-[#E2E8F0] flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Package className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="hidden lg:inline">Xuất mẫu</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>
            {isExportMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-52 rounded-xl bg-[#161922] border border-white/15 shadow-2xl p-1.5 z-50 text-xs">
                <button
                  type="button"
                  onClick={handleExportTemplateJson}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-white flex items-center gap-2 cursor-pointer"
                >
                  <FileJson className="w-4 h-4 text-sky-400" />
                  <div>
                    <div className="font-medium">Xuất Universal JSON</div>
                    <div className="text-[10px] text-[#94A3B8]">Dùng chung mọi module</div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => void handleExportMotionPack()}
                  className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-white flex items-center gap-2 cursor-pointer"
                >
                  <Package className="w-4 h-4 text-[#D4A359]" />
                  <div>
                    <div className="font-medium">Xuất .motionpack</div>
                    <div className="text-[10px] text-[#94A3B8]">Đóng gói kèm ảnh & preview</div>
                  </div>
                </button>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setIsPlaying(false);
              setIsExportVideoOpen(true);
            }}
            className="min-h-[32px] px-2.5 sm:px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Xuất Video</span>
          </button>

          {isAdmin && (
            <>
              <select
                value={String(template.metadata.status)}
                onChange={(e) =>
                  commitTemplate((prev) => ({
                    ...prev,
                    metadata: {
                      ...prev.metadata,
                      status: e.target.value as MotionTemplateStatus,
                    },
                  }))
                }
                title="Trạng thái Template"
                className="hidden xl:block h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/12 text-[11px] text-[#E2E8F0]"
              >
                <option value="draft">Nháp</option>
                <option value="testing">Testing</option>
                <option value="in_review">Chờ duyệt</option>
                <option value="published">Published</option>
                <option value="approved">Approved</option>
                <option value="archived">Lưu trữ</option>
              </select>

              <button
                type="button"
                disabled={isSavingAdmin}
                onClick={() => void handleSaveAsAdmin()}
                title="Lưu mẫu vào hệ thống (Admin)"
                className="hidden sm:inline-flex min-h-[32px] px-2.5 rounded-lg bg-[#1C202B] hover:bg-[#252A38] border border-[#D4A359]/40 text-xs font-medium text-[#E4B872] items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{isSavingAdmin ? 'Đang lưu...' : 'Lưu'}</span>
              </button>

              <button
                type="button"
                disabled={isSavingAdmin}
                onClick={() => void handleSaveAsAdmin('published')}
                title="Xuất bản mẫu ra Thư viện User"
                className="hidden lg:inline-flex min-h-[32px] px-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-xs font-semibold text-white items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Xuất bản</span>
              </button>

              {domain === 'motion_title' && (
                <button
                  type="button"
                  onClick={() => void handleOpenVersionHistory()}
                  title="Lịch sử phiên bản & Khôi phục"
                  className="hidden xl:inline-flex min-h-[32px] px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#CBD5E1] items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <History className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>v{template.metadata.version}</span>
                </button>
              )}

              {onOpenLegacyAdminModal && (
                <button
                  type="button"
                  onClick={onOpenLegacyAdminModal}
                  title={legacyAdminLabel}
                  className="hidden 2xl:inline-flex min-h-[32px] px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/10 text-xs font-medium text-[#CBD5E1] items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Shield className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>{legacyAdminLabel}</span>
                </button>
              )}
            </>
          )}

          {onApplyToTimeline && (
            <div ref={applyMenuRef} className="relative">
              <div className="flex items-center">
                <button
                  type="button"
                  onClick={() =>
                    onApplyToTimeline(
                      template,
                      userValues,
                      userColors,
                      userLogos,
                      selectedVariantId,
                      aspectRatio,
                      'playhead'
                    )
                  }
                  className="min-h-[32px] px-2.5 sm:px-3 rounded-l-lg bg-[#D4A359] hover:bg-[#E4B872] text-xs font-bold text-[#08090C] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Chèn Timeline</span>
                  <span className="sm:hidden">Chèn</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsApplyMenuOpen((v) => !v)}
                  aria-label="Tùy chọn vị trí chèn"
                  className="min-h-[32px] px-1.5 rounded-r-lg bg-[#C39249] hover:bg-[#D4A359] text-[#08090C] border-l border-[#08090C]/20 cursor-pointer"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>
              {isApplyMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-44 rounded-xl bg-[#161922] border border-white/15 shadow-2xl p-1 z-50 text-xs">
                  <button
                    type="button"
                    onClick={() => {
                      setIsApplyMenuOpen(false);
                      onApplyToTimeline(
                        template,
                        userValues,
                        userColors,
                        userLogos,
                        selectedVariantId,
                        aspectRatio,
                        'intro'
                      );
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-white flex items-center gap-2 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5 text-[#D4A359]" /> Đặt làm Intro đầu
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsApplyMenuOpen(false);
                      onApplyToTimeline(
                        template,
                        userValues,
                        userColors,
                        userLogos,
                        selectedVariantId,
                        aspectRatio,
                        'outro'
                      );
                    }}
                    className="w-full px-2.5 py-2 rounded-lg hover:bg-white/10 text-left text-white flex items-center gap-2 cursor-pointer"
                  >
                    <Film className="w-3.5 h-3.5 text-[#D4A359]" /> Đặt làm Outro cuối
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* MAIN WORKSPACE */}
      {useWorkbenchLayout ? (
        /* DESKTOP (>=1024px) & TABLET (768px-1023px) PHOTOSHOP 5-ZONE WORKBENCH */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 flex overflow-hidden">
            {/* 2. LEFT TOOL RAIL + COLLAPSIBLE DRAWER */}
            <div className="flex h-full shrink-0 z-20">
              <aside
                aria-label="Thanh công cụ Motion"
                className={`${
                  isTablet ? 'w-11' : 'w-[54px]'
                } shrink-0 bg-[#0E1014] border-r border-white/[0.08] flex flex-col items-center py-2 gap-1 overflow-y-auto no-scrollbar`}
              >
                {TOOL_RAIL_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive =
                    item.id === activeTool && (item.id === 'select' || isLeftDrawerOpen);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectLeftTool(item.id)}
                      title={item.title}
                      aria-label={item.title}
                      aria-pressed={isActive}
                      className={`w-[42px] py-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 transition-colors cursor-pointer shrink-0 ${
                        isActive
                          ? 'bg-[#D4A359]/18 text-[#E8C587] border border-[#D4A359]/55'
                          : 'text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/[0.06] border border-transparent'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" />
                      {!isTablet && (
                        <span className="text-[9.5px] font-medium leading-none tracking-tight whitespace-nowrap">
                          {item.label}
                        </span>
                      )}
                    </button>
                  );
                })}
              </aside>

              {isLeftDrawerOpen && activeTool !== 'select' && (
                <aside
                  className={`${
                    isTablet ? 'w-[244px]' : 'w-[268px]'
                  } shrink-0 bg-[#14161B] border-r border-white/[0.09] flex flex-col min-h-0 overflow-hidden`}
                >
                  <div className="h-7 px-2.5 bg-[#101217] border-b border-white/[0.06] flex items-center justify-between shrink-0">
                    <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
                      {TOOL_RAIL_ITEMS.find((t) => t.id === activeTool)?.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsLeftDrawerOpen(false)}
                      title="Thu gọn bảng công cụ bên trái"
                      aria-label="Thu gọn bảng công cụ"
                      className="w-6 h-5 rounded hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden">
                    {renderDrawerBody(activeTool)}
                  </div>
                </aside>
              )}
            </div>

            {/* 3. CENTER INTERACTIVE CANVAS (Never Obscured) */}
            <main className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden bg-[#101218]">
              <InteractiveMotionCanvas
                template={template}
                aspectRatio={aspectRatio}
                customDimensions={customDimensions}
                currentTimeSec={currentTimeSec}
                isPlaying={isPlaying}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onChangeTime={(t) => setCurrentTimeSec(t)}
                selectedLayerIds={selectedLayerIds}
                onSelectLayers={setSelectedLayerIds}
                userValues={userValues}
                userColors={userColors}
                userLogos={userLogos}
                selectedVariantId={selectedVariantId}
                motionGraphicInputs={motionGraphicInputs}
                isAdmin={isAdmin}
                showSafeArea={showSafeArea}
                onToggleSafeArea={() => setShowSafeArea((v) => !v)}
                showCenterGuides={showCenterGuides}
                onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
                canvasZoom={canvasZoom}
                onChangeCanvasZoom={setCanvasZoom}
                isPreviewFull={isPreviewFull}
                onTogglePreviewFull={() => setIsPreviewFull((v) => !v)}
                onTransientUpdateLayers={(updater) =>
                  setTransientTemplate((prev) => ({
                    ...prev,
                    layers: normalizeLayerZOrder(updater(prev.layers)),
                  }))
                }
                onCommitLayers={(updater) =>
                  commitTemplate((prev) => ({
                    ...prev,
                    layers: normalizeLayerZOrder(updater(prev.layers)),
                  }))
                }
                onFinalizeTransform={finalizeTransientCommit}
                onNotify={onNotify}
                previewBackdrop={previewBackdrop}
                onChangePreviewBackdrop={handleUpdatePreviewBackdrop}
              />
            </main>

            {/* 4. RIGHT PROPERTIES PANEL (Docked & Collapsible matching EditorWorkspace) */}
            {isRightPropsOpen ? (
              <aside
                className={`${
                  isTablet ? 'w-[252px]' : 'w-[300px]'
                } shrink-0 border-l border-white/10 bg-[#14161B] flex flex-col overflow-hidden`}
              >
                <div className="px-3 py-2 border-b border-white/10 text-xs font-semibold text-[#F5F5F7] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <Sliders className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                    <span className="truncate">Thuộc tính</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsRightPropsOpen(false)}
                    title="Thu gọn bảng Thuộc tính để mở rộng Canvas"
                    aria-label="Thu gọn bảng Thuộc tính"
                    className="w-6 h-6 rounded-md hover:bg-white/[0.08] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer shrink-0"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden">
                  <SmartPropertiesPanel
                    template={template}
                    aspectRatio={aspectRatio}
                    selectedLayerIds={selectedLayerIds}
                    isAdmin={isAdmin}
                    userValues={userValues}
                    userColors={userColors}
                    userLogos={userLogos}
                    selectedVariantId={selectedVariantId}
                    onChangeUserField={(key, val, kind) => {
                      if (kind === 'color') setUserColors((p) => ({ ...p, [key]: val }));
                      else if (kind === 'logo') setUserLogos((p) => ({ ...p, [key]: val }));
                      else setUserValues((p) => ({ ...p, [key]: val }));
                    }}
                    onChangeVariant={setSelectedVariantId}
                    onResetUserFields={handleResetUserFields}
                    onTransientUpdateTemplate={setTransientTemplate}
                    onCommitTemplate={commitTemplate}
                    onFinalizeTransient={finalizeTransientCommit}
                    onGroupSelected={handleGroupSelected}
                    onUngroupSelected={handleUngroupSelected}
                    focusSection={propsFocusSection}
                    focusTrigger={propsFocusTrigger}
                  />
                </div>
              </aside>
            ) : (
              <aside className="w-9 shrink-0 border-l border-white/10 bg-[#101217] flex flex-col items-center py-2.5 gap-2">
                <button
                  type="button"
                  onClick={() => setIsRightPropsOpen(true)}
                  title="Mở bảng Thuộc tính bên phải"
                  aria-label="Mở bảng Thuộc tính"
                  className="w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-[#D4A359]/20 border border-white/10 hover:border-[#D4A359]/60 text-[#D4A359] flex items-center justify-center cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setIsRightPropsOpen(true)}
                  title="Thuộc tính"
                  className="w-7 py-2 rounded-lg hover:bg-white/[0.06] text-[#9CA3AF] hover:text-[#F5F5F7] flex flex-col items-center gap-1 cursor-pointer"
                >
                  <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                </button>
              </aside>
            )}
          </div>

          {/* 5. BOTTOM TIMELINE WITH COLLAPSE / EXPAND STRIP */}
          <div className="shrink-0 flex flex-col border-t border-white/[0.09] bg-[#101217]">
            <div className="h-6 px-3 flex items-center justify-between gap-2 bg-[#0D0E12] border-b border-white/[0.06] shrink-0">
              <div className="flex items-center gap-2 text-[10.5px] font-medium text-[#9CA3AF] min-w-0">
                <span className="text-[#E5E7EB] font-semibold">Timeline</span>
                <span className="font-mono tabular-nums">
                  {template.layers.length} lớp · {(template.composition.durationSec || 4).toFixed(1)}s
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsTimelineCollapsed((v) => !v)}
                className="h-5 px-2 rounded hover:bg-white/[0.08] text-[10.5px] font-medium text-[#D1D5DB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                {isTimelineCollapsed ? (
                  <>
                    <ChevronUp className="w-3 h-3 text-[#D4A359]" />
                    <span>Mở Timeline</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-3 h-3 text-[#9CA3AF]" />
                    <span>Thu gọn Timeline</span>
                  </>
                )}
              </button>
            </div>

            {!isTimelineCollapsed && (
              <div
                className={`shrink-0 transition-[height] duration-200 ease-out ${
                  isTablet ? 'h-[214px]' : 'h-[236px] xl:h-[268px]'
                }`}
              >
                <UnifiedTimelinePanel
                  template={template}
                  currentTimeSec={currentTimeSec}
                  isPlaying={isPlaying}
                  loopEnabled={loopEnabled}
                  selectedLayerIds={selectedLayerIds}
                  selectedVariantId={selectedVariantId}
                  onChangeTime={(t) => setCurrentTimeSec(t)}
                  onTogglePlay={() => setIsPlaying((p) => !p)}
                  onToggleLoop={() => setLoopEnabled((p) => !p)}
                  onSelectLayers={setSelectedLayerIds}
                  onChangeVariant={setSelectedVariantId}
                  onTransientUpdateTemplate={setTransientTemplate}
                  onCommitTemplate={commitTemplate}
                  onFinalizeTransient={finalizeTransientCommit}
                />
              </div>
            )}
          </div>
        </div>
      ) : (
        /* MOBILE (<768px) WORKSPACE: Top Canvas + Middle Timeline + Clean Bottom Bar + Non-Obscuring Drawer */
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div
            className={`shrink-0 border-b border-white/10 ${
              aspectRatio === '9:16'
                ? 'h-[39dvh] min-h-[200px] max-h-[42dvh]'
                : aspectRatio === '1:1'
                  ? 'h-[35dvh] min-h-[180px] max-h-[38dvh]'
                  : 'h-[30dvh] min-h-[160px] max-h-[34dvh]'
            }`}
          >
            <InteractiveMotionCanvas
              template={template}
              aspectRatio={aspectRatio}
              customDimensions={customDimensions}
              currentTimeSec={currentTimeSec}
              isPlaying={isPlaying}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onChangeTime={(t) => setCurrentTimeSec(t)}
              selectedLayerIds={selectedLayerIds}
              onSelectLayers={setSelectedLayerIds}
              userValues={userValues}
              userColors={userColors}
              userLogos={userLogos}
              selectedVariantId={selectedVariantId}
              motionGraphicInputs={motionGraphicInputs}
              isAdmin={isAdmin}
              showSafeArea={showSafeArea}
              onToggleSafeArea={() => setShowSafeArea((v) => !v)}
              showCenterGuides={showCenterGuides}
              onToggleCenterGuides={() => setShowCenterGuides((v) => !v)}
              canvasZoom={canvasZoom}
              onChangeCanvasZoom={setCanvasZoom}
              isPreviewFull={isPreviewFull}
              onTogglePreviewFull={() => setIsPreviewFull((v) => !v)}
              compactMobile
              onTransientUpdateLayers={(updater) =>
                setTransientTemplate((prev) => ({
                  ...prev,
                  layers: normalizeLayerZOrder(updater(prev.layers)),
                }))
              }
              onCommitLayers={(updater) =>
                commitTemplate((prev) => ({
                  ...prev,
                  layers: normalizeLayerZOrder(updater(prev.layers)),
                }))
              }
              onFinalizeTransform={finalizeTransientCommit}
              onNotify={onNotify}
              previewBackdrop={previewBackdrop}
              onChangePreviewBackdrop={handleUpdatePreviewBackdrop}
            />
          </div>

          <div className="flex-1 min-h-0 overflow-hidden">
            <UnifiedTimelinePanel
              template={template}
              currentTimeSec={currentTimeSec}
              isPlaying={isPlaying}
              loopEnabled={loopEnabled}
              selectedLayerIds={selectedLayerIds}
              selectedVariantId={selectedVariantId}
              onChangeTime={(t) => setCurrentTimeSec(t)}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onToggleLoop={() => setLoopEnabled((p) => !p)}
              onSelectLayers={setSelectedLayerIds}
              onChangeVariant={setSelectedVariantId}
              onTransientUpdateTemplate={setTransientTemplate}
              onCommitTemplate={commitTemplate}
              onFinalizeTransient={finalizeTransientCommit}
            />
          </div>

          {/* Mobile Bottom Action Bar (>=44px hitboxes) */}
          <div className="shrink-0 border-t border-white/[0.08] bg-[#111318] px-1.5 py-1.5 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() =>
                setMobileSheet((s) => (s === 'templates' ? 'none' : 'templates'))
              }
              className={`flex-1 min-h-[44px] rounded-lg text-[10.5px] font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                mobileSheet === 'templates'
                  ? 'bg-[#D4A359] text-[#08090C]'
                  : 'bg-white/[0.06] text-white'
              }`}
            >
              <FolderOpen className="w-4 h-4" />
              <span>Mẫu</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSheet((s) => (s === 'layers' ? 'none' : 'layers'))}
              className={`flex-1 min-h-[44px] rounded-lg text-[10.5px] font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                mobileSheet === 'layers'
                  ? 'bg-[#D4A359] text-[#08090C]'
                  : 'bg-white/[0.06] text-white'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>Layers</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSheet((s) => (s === 'text' ? 'none' : 'text'))}
              className={`flex-1 min-h-[44px] rounded-lg text-[10.5px] font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                mobileSheet === 'text'
                  ? 'bg-[#D4A359] text-[#08090C]'
                  : 'bg-white/[0.06] text-white'
              }`}
            >
              <Type className="w-4 h-4" />
              <span>Chữ</span>
            </button>
            <button
              type="button"
              onClick={() => setMobileSheet((s) => (s === 'shapes' ? 'none' : 'shapes'))}
              className={`flex-1 min-h-[44px] rounded-lg text-[10.5px] font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                mobileSheet === 'shapes'
                  ? 'bg-[#D4A359] text-[#08090C]'
                  : 'bg-white/[0.06] text-white'
              }`}
            >
              <Shapes className="w-4 h-4" />
              <span>Hình</span>
            </button>
            {(domain === 'motion_graphic' || Boolean(motionGraphicPhotosSlot)) && (
              <button
                type="button"
                onClick={() => setMobileSheet((s) => (s === 'media' ? 'none' : 'media'))}
                className={`flex-1 min-h-[44px] rounded-lg text-[10.5px] font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                  mobileSheet === 'media'
                    ? 'bg-[#D4A359] text-[#08090C]'
                    : 'bg-white/[0.06] text-white'
                }`}
              >
                <FolderKanban className="w-4 h-4" />
                <span>Media</span>
              </button>
            )}
            <button
              type="button"
              onClick={() =>
                setMobileSheet((s) => (s === 'properties' ? 'none' : 'properties'))
              }
              className={`flex-1 min-h-[44px] rounded-lg text-[10.5px] font-medium flex flex-col items-center justify-center gap-0.5 cursor-pointer ${
                mobileSheet === 'properties'
                  ? 'bg-[#D4A359] text-[#08090C]'
                  : 'bg-white/[0.06] text-white'
              }`}
            >
              <Sliders className="w-4 h-4" />
              <span>Thuộc tính</span>
            </button>
          </div>

          <MobileDrawer
            isOpen={mobileSheet !== 'none'}
            title={
              mobileSheet === 'templates'
                ? 'Chọn mẫu chuyển động'
                : mobileSheet === 'layers'
                  ? 'Quản lý Layers'
                  : mobileSheet === 'text'
                    ? 'Thêm & Sửa Chữ'
                    : mobileSheet === 'shapes'
                      ? 'Hình khối & SVG'
                      : mobileSheet === 'media'
                        ? 'Ảnh, Logo & Nhạc nền'
                        : 'Thuộc tính thông minh'
            }
            onClose={() => setMobileSheet('none')}
            keepTopPreviewVisible
            collapsible
          >
            {mobileSheet === 'templates' && renderDrawerBody('templates')}
            {mobileSheet === 'layers' && renderDrawerBody('layers')}
            {mobileSheet === 'text' && renderDrawerBody('text')}
            {mobileSheet === 'shapes' && renderDrawerBody('shapes')}
            {mobileSheet === 'media' && renderDrawerBody('media')}
            {mobileSheet === 'properties' && (
              <SmartPropertiesPanel
                template={template}
                aspectRatio={aspectRatio}
                selectedLayerIds={selectedLayerIds}
                isAdmin={isAdmin}
                userValues={userValues}
                userColors={userColors}
                userLogos={userLogos}
                selectedVariantId={selectedVariantId}
                onChangeUserField={(key, val, kind) => {
                  if (kind === 'color') setUserColors((p) => ({ ...p, [key]: val }));
                  else if (kind === 'logo') setUserLogos((p) => ({ ...p, [key]: val }));
                  else setUserValues((p) => ({ ...p, [key]: val }));
                }}
                onChangeVariant={setSelectedVariantId}
                onResetUserFields={handleResetUserFields}
                onTransientUpdateTemplate={setTransientTemplate}
                onCommitTemplate={commitTemplate}
                onFinalizeTransient={finalizeTransientCommit}
                onGroupSelected={handleGroupSelected}
                onUngroupSelected={handleUngroupSelected}
              />
            )}
          </MobileDrawer>
        </div>
      )}

      {/* MODALS */}
      <UnifiedTemplateBrowserModal
        isOpen={isBrowserOpen}
        domainFilter={domain}
        aspectRatio={aspectRatio}
        selectedTemplateId={template.metadata.id}
        isAdmin={isAdmin}
        onClose={() => setIsBrowserOpen(false)}
        onUseTemplate={(tpl) => {
          loadTemplateIntoWorkbench(tpl, aspectRatio);
          setIsBrowserOpen(false);
        }}
        onCustomizeTemplate={(tpl) => {
          loadTemplateIntoWorkbench(tpl, aspectRatio);
          setIsBrowserOpen(false);
          setIsRightPropsOpen(true);
          onNotify?.(`Đã mở "${tpl.metadata.name}" để tùy chỉnh.`);
        }}
        onDuplicateTemplate={(tpl) => {
          const dup: UniversalMotionTemplate = {
            ...JSON.parse(JSON.stringify(tpl)),
            metadata: {
              ...tpl.metadata,
              id: `${tpl.metadata.id}_copy_${Date.now().toString(36)}`,
              name: `${tpl.metadata.name} (Bản sao)`,
              isBuiltIn: false,
              updatedAt: new Date().toISOString(),
            },
          };
          saveImportedUniversalTemplate(dup);
          loadTemplateIntoWorkbench(dup, aspectRatio);
          setIsBrowserOpen(false);
          onNotify?.(`Đã nhân bản "${tpl.metadata.name}".`);
        }}
        onImportFileSelected={(file) => void handleImportFile(file)}
      />

      <CompatibilityReportModal
        result={importReportResult}
        onClose={() => setImportReportResult(null)}
        onConfirmImport={(importedTpl, openForCustomize) => {
          saveImportedUniversalTemplate(importedTpl);
          setImportReportResult(null);
          loadTemplateIntoWorkbench(importedTpl, aspectRatio);
          if (openForCustomize) setIsRightPropsOpen(true);
          onNotify?.(`Đã nhập mẫu "${importedTpl.metadata.name}" vào thư viện.`);
        }}
      />

      <VideoOverlayExportModal
        isOpen={isExportVideoOpen}
        onClose={() => setIsExportVideoOpen(false)}
        template={template}
        aspectRatio={aspectRatio}
        customDimensions={customDimensions}
        userValues={userValues}
        userColors={userColors}
        userLogos={userLogos}
        selectedVariantId={selectedVariantId}
        motionGraphicInputs={motionGraphicInputs}
      />

      {/* Version History & Rollback Modal (Admin) */}
      {isAdmin && isVersionModalOpen && (
        <div
          onClick={() => setIsVersionModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg rounded-2xl bg-[#13161D] border border-white/15 shadow-2xl flex flex-col max-h-[80vh] overflow-hidden text-xs"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#D4A359]" />
                <div>
                  <div className="text-sm font-bold text-white">
                    Lịch sử phiên bản · {template.metadata.name}
                  </div>
                  <div className="text-[11px] text-[#94A3B8]">
                    Phiên bản hiện tại: v{template.metadata.version}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsVersionModalOpen(false)}
                className="w-8 h-8 rounded-lg bg-white/5 hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-2">
              {isLoadingVersions ? (
                <div className="py-10 text-center text-[#94A3B8]">Đang tải lịch sử...</div>
              ) : versionHistory.length === 0 ? (
                <div className="py-10 text-center text-[#94A3B8]">
                  Chưa có bản lưu lịch sử nào trong trình duyệt này. Nhấn &quot;Lưu&quot; để tạo mốc phiên bản mới.
                </div>
              ) : (
                versionHistory.map((ver) => (
                  <div
                    key={ver.id}
                    className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-white">
                        v{ver.version} · {ver.note || 'Cập nhật mẫu'}
                      </div>
                      <div className="text-[10.5px] text-[#94A3B8] font-mono tabular-nums mt-0.5">
                        {ver.savedBy} · {new Date(ver.createdAt).toLocaleString('vi-VN')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        const restored = await rollbackMotionTitleToVersion(
                          template.metadata.id,
                          ver.id
                        );
                        if (restored) {
                          loadTemplateIntoWorkbench(motionTitleToUniversal(restored), aspectRatio);
                          setIsVersionModalOpen(false);
                          onNotify?.(`Đã khôi phục mẫu về phiên bản v${ver.version}.`);
                        }
                      }}
                      className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" /> Khôi phục
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
