import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileJson,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { getMergedAvailableFonts, subscribeBrandFonts } from '../../utils/brandFontRegistry';
import {
  ALL_MOTION_TITLE_CATEGORIES,
  cloneMotionTitleTemplate,
  createMotionTitlePayloadFromTemplate,
} from '../catalog/catalogIndex';
import { resolveEffectiveLayerTimings } from '../engine/animationEvaluator';
import {
  createBlankMotionTitleTemplate,
  deleteMotionTitleTemplate,
  duplicateMotionTitleTemplate,
  exportMotionTitleTemplatesJson,
  getAllMotionTitleTemplates,
  importMotionTitleTemplatesJson,
  resetBuiltInMotionTitleTemplate,
  saveMotionTitleTemplate,
  subscribeMotionTitleRepository,
} from '../motionTitleRepository';
import {
  ALL_DESIGN_LANGUAGES,
  ALL_QUALITY_TIERS,
  CANONICAL_TECHNIQUES,
  MotionTitleLibraryManager,
} from './MotionTitleLibraryManager';
import { runTemplateQualityReview } from '../engine/templateQualityReview';
import { auditTemplateSimilarity } from '../engine/templateSimilarityAudit';
import {
  MotionCompositionLayout,
  MotionDesignLanguage,
  MotionDirection,
  MotionEasingType,
  MotionEditableField,
  MotionEditableFieldType,
  MotionHoldEffect,
  MotionKeyframeProperty,
  MotionLockableGroup,
  MotionMaskMode,
  MotionQualityTier,
  MotionShapePreset,
  MotionTechnique,
  MotionTemplateStatus,
  MotionTitleAspectRatio,
  MotionTitleCategory,
  MotionTitleLayer,
  MotionTitleLayerType,
  MotionTitleTemplate,
} from '../types';
import { MotionTitlePlayerCanvas } from '../components/MotionTitlePlayerCanvas';

const LAYER_TYPES: Array<{ id: MotionTitleLayerType; label: string }> = [
  { id: 'text', label: 'Chữ (Text)' },
  { id: 'rect', label: 'Hình chữ nhật' },
  { id: 'circle', label: 'Hình tròn / Elip' },
  { id: 'line', label: 'Đường kẻ (Line)' },
  { id: 'shape', label: 'Hình học (Shape)' },
  { id: 'svg_path', label: 'SVG Path' },
  { id: 'logo', label: 'Logo thương hiệu' },
  { id: 'image', label: 'Hình ảnh' },
  { id: 'decorative', label: 'Trang trí (Decorative)' },
];

const EASING_OPTIONS: MotionEasingType[] = [
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'cubicBezier',
  'backIn',
  'backOut',
  'backInOut',
  'elasticIn',
  'elasticOut',
  'elasticInOut',
];

const TECHNIQUE_OPTIONS: MotionTechnique[] = [
  ...CANONICAL_TECHNIQUES,
  'slide_reveal',
  'wipe',
  'stagger_type',
  'line_draw',
  'cinematic_fade',
];

const LAYOUT_OPTIONS: MotionCompositionLayout[] = [
  'Horizontal',
  'Vertical',
  'Diagonal',
  'Centered',
  'Asymmetric',
  'Split Screen',
  'Framed',
  'Full Screen',
  'Floating',
  'Stacked',
];

const DIRECTION_OPTIONS: MotionDirection[] = [
  'left',
  'right',
  'top',
  'bottom',
  'center',
  'radial',
  'diagonal',
  'none',
];

const STATUS_OPTIONS: Array<{ id: MotionTemplateStatus; label: string }> = [
  { id: 'draft', label: 'Bản nháp (Draft)' },
  { id: 'testing', label: 'Thử nghiệm (Testing)' },
  { id: 'in_review', label: 'Chờ duyệt (In Review)' },
  { id: 'approved', label: 'Đã duyệt (Approved)' },
  { id: 'published', label: 'Đang phát hành (Published)' },
  { id: 'archived', label: 'Lưu trữ (Archived)' },
];

const MASK_OPTIONS: MotionMaskMode[] = [
  'none',
  'wipe_left',
  'wipe_right',
  'wipe_up',
  'wipe_down',
  'center_split_h',
  'center_split_v',
  'radial_iris',
  'radial_wipe',
  'box_reveal',
];

const HOLD_EFFECTS: MotionHoldEffect[] = [
  'none',
  'float',
  'pulse',
  'parallax_drift',
  'light_sweep',
  'orbit',
];

const SHAPE_PRESETS: MotionShapePreset[] = [
  'polygon',
  'diamond',
  'hexagon',
  'star',
  'chevron',
  'corner_brackets',
  'grid_dots',
  'ticks',
  'slash_bars',
  'pill_badge',
  'arrow_icon',
  'ring_ticks',
];

const LOCK_LABELS: Array<{ key: MotionLockableGroup; label: string }> = [
  { key: 'fontFamily', label: 'Khóa Font chữ' },
  { key: 'colors', label: 'Khóa Màu sắc' },
  { key: 'position', label: 'Khóa Vị trí X/Y' },
  { key: 'size', label: 'Khóa Kích thước' },
  { key: 'animation', label: 'Khóa Chuyển động' },
  { key: 'duration', label: 'Khóa Thời lượng' },
  { key: 'background', label: 'Khóa Nền Canvas' },
];

type InspectorTab = 'layout' | 'typography' | 'animation' | 'governance';
type AdminWorkspaceView = 'library' | 'legacy_audit' | 'designer';

export const MotionTitleAdminDesigner: React.FC = () => {
  const [adminView, setAdminView] = useState<AdminWorkspaceView>('library');
  const [templates, setTemplates] = useState<MotionTitleTemplate[]>(() =>
    getAllMotionTitleTemplates(true)
  );
  const [categoryFilter, setCategoryFilter] = useState<MotionTitleCategory | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [draft, setDraft] = useState<MotionTitleTemplate>(() =>
    cloneMotionTitleTemplate(templates[0] ?? createBlankMotionTitleTemplate('lower_thirds'))
  );
  const [selectedLayerId, setSelectedLayerId] = useState<string | null>(
    () => draft.layers[0]?.id ?? null
  );
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('layout');
  const [aspectRatio, setAspectRatio] = useState<MotionTitleAspectRatio>('16:9');
  const [currentTimeSec, setCurrentTimeSec] = useState(1.2);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showSafeArea, setShowSafeArea] = useState(true);
  const [allowSimilarityOverride, setAllowSimilarityOverride] = useState(false);
  const [availableFonts, setAvailableFonts] = useState<string[]>(() =>
    getMergedAvailableFonts()
  );
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDirty, setIsDirty] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const logoUploadRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const unsubRepo = subscribeMotionTitleRepository(() => {
      setTemplates(getAllMotionTitleTemplates(true));
    });
    const unsubFonts = subscribeBrandFonts(() => {
      setAvailableFonts(getMergedAvailableFonts());
    });
    return () => {
      unsubRepo();
      unsubFonts();
    };
  }, []);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return templates.filter((t) => {
      if (categoryFilter !== 'all' && t.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        t.name.toLowerCase().includes(q) ||
        t.subCategory.toLowerCase().includes(q) ||
        t.id.toLowerCase().includes(q)
      );
    });
  }, [templates, categoryFilter, searchQuery]);

  const selectedLayer = useMemo(
    () => draft.layers.find((l) => l.id === selectedLayerId) ?? draft.layers[0] ?? null,
    [draft.layers, selectedLayerId]
  );

  const previewPayload = useMemo(
    () => createMotionTitlePayloadFromTemplate(draft, aspectRatio),
    [draft, aspectRatio]
  );

  const showToast = (msg: string, isError = false) => {
    if (isError) {
      setErrorMessage(msg);
      setStatusMessage(null);
    } else {
      setStatusMessage(msg);
      setErrorMessage(null);
    }
    setTimeout(() => {
      setStatusMessage(null);
      setErrorMessage(null);
    }, 3500);
  };

  const selectTemplate = (tpl: MotionTitleTemplate) => {
    const cloned = cloneMotionTitleTemplate(tpl);
    setDraft(cloned);
    setSelectedLayerId(cloned.layers[0]?.id ?? null);
    setCurrentTimeSec(Math.min(1.2, cloned.duration * 0.4));
    setIsPlaying(false);
    setIsDirty(false);
  };

  const mutateDraft = (updater: (prev: MotionTitleTemplate) => MotionTitleTemplate) => {
    setDraft((prev) => updater(cloneMotionTitleTemplate(prev)));
    setIsDirty(true);
  };

  const updateSelectedLayer = (updater: (layer: MotionTitleLayer) => MotionTitleLayer) => {
    if (!selectedLayer) return;
    mutateDraft((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === selectedLayer.id ? updater(l) : l)),
    }));
  };

  const draftQaReport = useMemo(() => runTemplateQualityReview(draft), [draft]);
  const draftSimilarity = useMemo(
    () => auditTemplateSimilarity(draft, templates),
    [draft, templates]
  );

  const handleSave = async () => {
    try {
      const saved = await saveMotionTitleTemplate(draft, 'Cập nhật trong Admin Designer', {
        allowSimilarityOverride,
      });
      setDraft(cloneMotionTitleTemplate(saved));
      setIsDirty(false);
      showToast(`Đã lưu "${saved.name}" (v${saved.version})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Lỗi khi lưu template', true);
    }
  };

  const handleCreateBlank = () => {
    const targetCat: MotionTitleCategory =
      categoryFilter === 'all' ? 'lower_thirds' : categoryFilter;
    const blank = createBlankMotionTitleTemplate(targetCat);
    setDraft(blank);
    setSelectedLayerId(blank.layers[0]?.id ?? null);
    setAdminView('designer');
    setIsDirty(true);
    showToast('Đã khởi tạo mẫu mới — nhấn Lưu để ghi nhận');
  };

  const handleDuplicate = async () => {
    try {
      const copy = await duplicateMotionTitleTemplate(draft);
      selectTemplate(copy);
      showToast(`Đã nhân bản "${copy.name}"`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể nhân bản', true);
    }
  };

  const handleDeleteOrReset = async () => {
    try {
      if (draft.isBuiltIn) {
        const restored = await resetBuiltInMotionTitleTemplate(draft.id);
        if (restored) {
          selectTemplate(restored);
          showToast('Đã khôi phục mẫu gốc mặc định');
        }
      } else {
        await deleteMotionTitleTemplate(draft.id);
        const remaining = getAllMotionTitleTemplates(true);
        if (remaining[0]) selectTemplate(remaining[0]);
        showToast('Đã xóa mẫu tùy chỉnh');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Không thể xóa mẫu', true);
    }
  };

  const handleExportJson = () => {
    const json = exportMotionTitleTemplatesJson([draft]);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${draft.id}.motion-title.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJsonFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = await importMotionTitleTemplatesJson(text);
      if (imported[0]) {
        selectTemplate(imported[0]);
      }
      showToast(`Đã nhập thành công ${imported.length} mẫu JSON`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'JSON không hợp lệ', true);
    }
  };

  const handleAddLayer = (type: MotionTitleLayerType) => {
    const id = `layer-${Date.now().toString(36)}`;
    const maxZ = draft.layers.reduce((m, l) => Math.max(m, l.zIndex), 0);
    const baseLayer: MotionTitleLayer = {
      id,
      name: `Layer ${type}`,
      type,
      zIndex: maxZ + 1,
      visible: true,
      locked: false,
      position: { x: 50, y: 50 },
      size:
        type === 'line'
          ? { width: 32, height: 0.6 }
          : type === 'logo' || type === 'image'
            ? { width: 12, height: 21 }
            : type === 'text'
              ? { width: 48, height: 10 }
              : { width: 24, height: 18 },
      anchorPoint: { x: 0.5, y: 0.5 },
      style: {
        fill: type === 'line' ? 'transparent' : type === 'text' ? '#FFFFFF' : '#D4A359',
        strokeColor: type === 'line' || type === 'svg_path' ? '#D4A359' : undefined,
        strokeWidth: type === 'line' || type === 'svg_path' ? 3 : 0,
        borderRadius: type === 'rect' ? 8 : 0,
        pathData: type === 'svg_path' ? 'M 10 50 Q 50 10 90 50' : undefined,
        shapePreset: type === 'shape' ? 'hexagon' : type === 'decorative' ? 'grid_dots' : undefined,
      },
      textStyle:
        type === 'text'
          ? {
              text: 'Chữ mới',
              fontFamily: 'Be Vietnam Pro',
              fontWeight: '700',
              fontSize: 40,
              lineHeight: 1.2,
              letterSpacingPx: 0.5,
              textAlign: 'center',
              maxChars: 48,
              autoFit: true,
            }
          : undefined,
      animation: {
        delaySec: 0.15,
        inDuration: 0.5,
        holdDuration: 0,
        autoHold: true,
        outDuration: 0.38,
        inEasing: 'easeOut',
        outEasing: 'easeIn',
        technique: 'slide_reveal',
        fromY: 4,
        fromOpacity: 0,
        toOpacity: 0,
      },
    };
    mutateDraft((prev) => ({ ...prev, layers: [...prev.layers, baseLayer] }));
    setSelectedLayerId(id);
  };

  const handleDuplicateLayer = (layer: MotionTitleLayer) => {
    const copy = JSON.parse(JSON.stringify(layer)) as MotionTitleLayer;
    copy.id = `layer-${Date.now().toString(36)}`;
    copy.name = `${layer.name} (Copy)`;
    copy.zIndex = draft.layers.reduce((m, l) => Math.max(m, l.zIndex), 0) + 1;
    copy.position = { x: Math.min(95, layer.position.x + 2), y: Math.min(95, layer.position.y + 2) };
    mutateDraft((prev) => ({ ...prev, layers: [...prev.layers, copy] }));
    setSelectedLayerId(copy.id);
  };

  const handleMoveLayerZ = (layerId: string, dir: -1 | 1) => {
    const sorted = [...draft.layers].sort((a, b) => a.zIndex - b.zIndex);
    const idx = sorted.findIndex((l) => l.id === layerId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sorted.length) return;
    const swapped = [...sorted];
    const tmp = swapped[idx];
    swapped[idx] = swapped[targetIdx];
    swapped[targetIdx] = tmp;
    const reindexed = swapped.map((l, i) => ({ ...l, zIndex: i + 1 }));
    mutateDraft((prev) => ({ ...prev, layers: reindexed }));
  };

  const handleLayerLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      updateSelectedLayer((l) => ({
        ...l,
        style: { ...l.style, imageSrc: dataUrl },
      }));
    };
    reader.readAsDataURL(file);
  };

  const addUserEditableField = () => {
    const key = `field_${Date.now().toString(36).slice(-4)}`;
    const nextField: MotionEditableField = {
      key,
      label: 'Trường nội dung mới',
      type: 'text',
      maxLength: 40,
      defaultValue: 'Nội dung mẫu',
    };
    mutateDraft((prev) => ({
      ...prev,
      userEditableFields: [...prev.userEditableFields, nextField],
    }));
  };

  const sortedLayersDesc = useMemo(
    () => [...draft.layers].sort((a, b) => b.zIndex - a.zIndex),
    [draft.layers]
  );

  // Read/write geometry for active aspectRatio (base for 16:9, aspectOverrides for 9:16 & 1:1)
  const getLayerGeom = (l: MotionTitleLayer) => {
    if (aspectRatio === '16:9') {
      return {
        x: l.position.x,
        y: l.position.y,
        width: l.size.width,
        height: l.size.height,
        fontSizeScale: 1,
      };
    }
    const ov = l.aspectOverrides?.[aspectRatio];
    return {
      x: ov?.x ?? l.position.x,
      y: ov?.y ?? l.position.y,
      width: ov?.width ?? l.size.width,
      height: ov?.height ?? l.size.height,
      fontSizeScale: ov?.fontSizeScale ?? 1,
    };
  };

  const setLayerGeom = (patch: { x?: number; y?: number; width?: number; height?: number; fontSizeScale?: number }) => {
    updateSelectedLayer((l) => {
      if (aspectRatio === '16:9') {
        return {
          ...l,
          position: {
            x: patch.x ?? l.position.x,
            y: patch.y ?? l.position.y,
          },
          size: {
            width: patch.width ?? l.size.width,
            height: patch.height ?? l.size.height,
          },
        };
      }
      const prevOv = l.aspectOverrides?.[aspectRatio] ?? {};
      return {
        ...l,
        aspectOverrides: {
          ...l.aspectOverrides,
          [aspectRatio]: {
            ...prevOv,
            ...patch,
          },
        },
      };
    });
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-[#0B0C0E] text-[#F1F5F9]">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-white/10 bg-[#111318]">
        <div className="flex flex-wrap items-center gap-3 min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <Shield className="w-4 h-4 text-[#D4A359] shrink-0" />
            <span className="text-sm font-bold text-white whitespace-nowrap">
              Admin Motion Title Studio
            </span>
          </div>

          <div className="flex items-center rounded-lg bg-[#181B22] border border-white/10 p-0.5">
            {(
              [
                { id: 'library', label: `Quản lý Thư viện (${templates.length})` },
                { id: 'legacy_audit', label: 'Kiểm toán 60 mẫu cũ' },
                { id: 'designer', label: 'Thiết kế Layer' },
              ] as Array<{ id: AdminWorkspaceView; label: string }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAdminView(tab.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                  adminView === tab.id
                    ? 'bg-[#D4A359] text-[#08090C]'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {adminView === 'designer' && (
            <span className="text-xs text-[#94A3B8] font-mono tabular-nums truncate">
              · {draft.name} (v{draft.version}){isDirty ? ' *' : ''}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {statusMessage && (
            <span className="text-xs text-emerald-400 flex items-center gap-1">
              <Check className="w-3.5 h-3.5" /> {statusMessage}
            </span>
          )}
          {errorMessage && (
            <span className="text-xs text-rose-400">{errorMessage}</span>
          )}

          <button
            type="button"
            onClick={handleCreateBlank}
            className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" /> Tạo mới
          </button>

          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
          >
            <FileJson className="w-3.5 h-3.5" /> Nhập JSON
          </button>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportJsonFile}
            className="hidden"
          />

          {adminView === 'designer' && (
            <>
              <button
                type="button"
                onClick={handleDuplicate}
                className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" /> Nhân bản
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="px-2.5 py-1.5 rounded-md bg-white/5 hover:bg-white/10 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" /> Xuất JSON
              </button>

              <button
                type="button"
                onClick={handleDeleteOrReset}
                className="px-2.5 py-1.5 rounded-md bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 text-xs font-medium flex items-center gap-1.5 whitespace-nowrap"
              >
                {draft.isBuiltIn ? (
                  <>
                    <RotateCcw className="w-3.5 h-3.5" /> Khôi phục gốc
                  </>
                ) : (
                  <>
                    <Trash2 className="w-3.5 h-3.5" /> Xóa mẫu
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleSave}
                className="px-3.5 py-1.5 rounded-md bg-[#D4A359] hover:bg-[#E4B872] text-[#08090C] text-xs font-bold flex items-center gap-1.5 whitespace-nowrap"
              >
                <Save className="w-3.5 h-3.5" /> Lưu Template
              </button>
            </>
          )}
        </div>
      </div>

      {adminView !== 'designer' ? (
        <div className="flex-1 min-h-0">
          <MotionTitleLibraryManager
            templates={templates}
            mode={adminView === 'legacy_audit' ? 'legacy_audit' : 'library'}
            onEditInDesigner={(tpl) => {
              selectTemplate(tpl);
              setAdminView('designer');
            }}
            onNotify={showToast}
          />
        </div>
      ) : (
      /* Main 3-Column Studio Grid */
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)_360px] overflow-hidden">
        {/* LEFT SIDEBAR: Template Catalog & Layers */}
        <div className="border-r border-white/10 bg-[#101216] flex flex-col min-h-0 overflow-hidden">
          <div className="p-3 border-b border-white/10 space-y-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên mẫu hoặc phong cách..."
              className="w-full px-2.5 py-1.5 rounded bg-[#181B22] border border-white/10 text-xs text-white placeholder-[#64748B] focus:outline-none focus:border-[#D4A359]"
            />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as MotionTitleCategory | 'all')}
              className="w-full px-2 py-1.5 rounded bg-[#181B22] border border-white/10 text-xs text-white"
            >
              <option value="all">Tất cả chủ đề & nhóm ({templates.length})</option>
              {ALL_MOTION_TITLE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/5">
            {filteredTemplates.map((tpl) => {
              const active = tpl.id === draft.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => selectTemplate(tpl)}
                  className={`w-full text-left px-3 py-2 transition-colors ${
                    active ? 'bg-[#D4A359]/15 ring-1 ring-inset ring-[#D4A359]/40' : 'hover:bg-white/5'
                  }`}
                >
                  <div className="text-xs font-semibold text-white truncate">{tpl.name}</div>
                  <div className="text-[10px] text-[#94A3B8] truncate font-mono tabular-nums">
                    {tpl.designLanguage ?? tpl.subCategory} · {tpl.layers.length} layers · {tpl.duration}s
                  </div>
                </button>
              );
            })}
          </div>

          {/* Layer Stack */}
          <div className="border-t border-white/10 bg-[#0D0F13] flex flex-col max-h-[45%]">
            <div className="px-3 py-2 border-b border-white/10 flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#94A3B8]">
                Layers ({draft.layers.length})
              </span>
              <select
                value=""
                onChange={(e) => {
                  const val = e.target.value as MotionTitleLayerType;
                  if (val) handleAddLayer(val);
                }}
                className="px-2 py-1 rounded bg-[#1B1E26] border border-white/10 text-[11px] text-[#E4B872]"
              >
                <option value="">+ Thêm Layer</option>
                {LAYER_TYPES.map((lt) => (
                  <option key={lt.id} value={lt.id}>
                    + {lt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="overflow-y-auto p-1.5 space-y-1">
              {sortedLayersDesc.map((layer) => {
                const isSel = layer.id === selectedLayer?.id;
                return (
                  <div
                    key={layer.id}
                    onClick={() => setSelectedLayerId(layer.id)}
                    className={`flex items-center gap-1.5 px-2 py-1.5 rounded cursor-pointer text-xs ${
                      isSel
                        ? 'bg-[#D4A359]/20 border border-[#D4A359]/50 text-white'
                        : 'bg-[#15181E] hover:bg-[#1A1E26] text-[#CBD5E1]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        mutateDraft((prev) => ({
                          ...prev,
                          layers: prev.layers.map((l) =>
                            l.id === layer.id ? { ...l, visible: !l.visible } : l
                          ),
                        }));
                      }}
                      className="text-[#94A3B8] hover:text-white"
                      title="Ẩn/Hiện layer"
                    >
                      {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                    </button>

                    <div className="flex-1 min-w-0">
                      <div className="truncate font-medium">{layer.name}</div>
                      <div className="text-[10px] text-[#64748B] uppercase">{layer.type}</div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveLayerZ(layer.id, 1);
                      }}
                      className="p-0.5 text-[#94A3B8] hover:text-white"
                      title="Đưa lên trên"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleMoveLayerZ(layer.id, -1);
                      }}
                      className="p-0.5 text-[#94A3B8] hover:text-white"
                      title="Đưa xuống dưới"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDuplicateLayer(layer);
                      }}
                      className="p-0.5 text-[#94A3B8] hover:text-white"
                      title="Nhân bản layer"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (draft.layers.length <= 1) return;
                        mutateDraft((prev) => ({
                          ...prev,
                          layers: prev.layers.filter((l) => l.id !== layer.id),
                        }));
                      }}
                      className="p-0.5 text-rose-400 hover:text-rose-300"
                      title="Xóa layer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* CENTER: Live Canvas Preview + Layer Timeline Gantt */}
        <div className="flex flex-col min-h-0 overflow-y-auto p-4 gap-4 bg-[#0B0C0E]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#94A3B8]">
              {draft.subCategory} · {draft.designConcept}
            </span>
            <label className="flex items-center gap-1.5 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={showSafeArea}
                onChange={(e) => setShowSafeArea(e.target.checked)}
                className="accent-[#D4A359]"
              />
              Hiển thị Safe Area (5%)
            </label>
          </div>

          <MotionTitlePlayerCanvas
            payload={previewPayload}
            currentTimeSec={currentTimeSec}
            isPlaying={isPlaying}
            onTimeChange={setCurrentTimeSec}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            showSafeArea={showSafeArea}
            selectedLayerId={selectedLayer?.id ?? null}
            onAspectRatioChange={setAspectRatio}
          />

          {/* Per-Layer Multi-Track Animation Timeline */}
          <div className="rounded-xl bg-[#12141A] border border-white/10 p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Timeline Layer (IN · HOLD · OUT)</span>
              <span className="text-[#94A3B8] font-mono tabular-nums">
                Tổng thời lượng: {draft.duration.toFixed(1)}s
              </span>
            </div>

            <div className="space-y-1.5">
              {sortedLayersDesc.map((layer) => {
                const { delaySec, inDuration, holdDuration, outDuration } =
                  resolveEffectiveLayerTimings(layer.animation, draft.duration);
                const total = Math.max(0.5, draft.duration);
                const leftPct = Math.min(100, (delaySec / total) * 100);
                const inPct = Math.min(100 - leftPct, (inDuration / total) * 100);
                const holdPct = Math.min(100 - leftPct - inPct, (holdDuration / total) * 100);
                const outPct = Math.min(100 - leftPct - inPct - holdPct, (outDuration / total) * 100);
                const playheadPct = Math.min(100, (currentTimeSec / total) * 100);
                const isSel = layer.id === selectedLayer?.id;

                return (
                  <div
                    key={layer.id}
                    onClick={() => setSelectedLayerId(layer.id)}
                    className={`flex items-center gap-2 cursor-pointer rounded px-2 py-1 ${
                      isSel ? 'bg-white/10' : 'hover:bg-white/5'
                    }`}
                  >
                    <span className="w-32 truncate text-[11px] text-[#CBD5E1]">
                      {layer.name}
                    </span>
                    <div className="relative flex-1 h-4 bg-[#090B0E] rounded overflow-hidden border border-white/5">
                      <div
                        className="absolute top-0 bottom-0 bg-sky-500/75"
                        style={{ left: `${leftPct}%`, width: `${inPct}%` }}
                        title={`IN: ${inDuration.toFixed(2)}s`}
                      />
                      <div
                        className="absolute top-0 bottom-0 bg-emerald-500/55"
                        style={{ left: `${leftPct + inPct}%`, width: `${holdPct}%` }}
                        title={`HOLD: ${holdDuration.toFixed(2)}s`}
                      />
                      <div
                        className="absolute top-0 bottom-0 bg-amber-500/75"
                        style={{ left: `${leftPct + inPct + holdPct}%`, width: `${outPct}%` }}
                        title={`OUT: ${outDuration.toFixed(2)}s`}
                      />
                      <div
                        className="absolute top-0 bottom-0 w-0.5 bg-white pointer-events-none"
                        style={{ left: `${playheadPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT INSPECTOR: Layer Geometry, Typography, Animation & Lock Governance */}
        <div className="border-l border-white/10 bg-[#101216] flex flex-col min-h-0 overflow-hidden">
          <div className="grid grid-cols-4 border-b border-white/10 bg-[#14171D]">
            {(
              [
                { id: 'layout', label: 'Layer' },
                { id: 'typography', label: 'Chữ' },
                { id: 'animation', label: 'Motion' },
                { id: 'governance', label: 'Khóa' },
              ] as Array<{ id: InspectorTab; label: string }>
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setInspectorTab(t.id)}
                className={`py-2.5 text-xs font-semibold transition-colors ${
                  inspectorTab === t.id
                    ? 'text-[#E4B872] border-b-2 border-[#D4A359] bg-white/5'
                    : 'text-[#94A3B8] hover:text-white'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-4 text-xs">
            {/* TAB 1: LAYER LAYOUT & STYLE */}
            {inspectorTab === 'layout' && selectedLayer && (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-white">
                    {selectedLayer.name} ({aspectRatio})
                  </span>
                  <label className="flex items-center gap-1 text-[11px] text-[#94A3B8]">
                    <input
                      type="checkbox"
                      checked={selectedLayer.locked}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({ ...l, locked: e.target.checked }))
                      }
                      className="accent-[#D4A359]"
                    />
                    Khóa layer
                  </label>
                </div>

                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Tên Layer</label>
                  <input
                    type="text"
                    value={selectedLayer.name}
                    onChange={(e) =>
                      updateSelectedLayer((l) => ({ ...l, name: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 rounded bg-[#181B22] border border-white/10 text-white"
                  />
                </div>

                {(() => {
                  const g = getLayerGeom(selectedLayer);
                  return (
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Vị trí X (%)</label>
                        <input
                          type="number"
                          step={0.5}
                          value={Number(g.x.toFixed(1))}
                          onChange={(e) => setLayerGeom({ x: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Vị trí Y (%)</label>
                        <input
                          type="number"
                          step={0.5}
                          value={Number(g.y.toFixed(1))}
                          onChange={(e) => setLayerGeom({ y: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Rộng (%)</label>
                        <input
                          type="number"
                          step={0.5}
                          min={0.2}
                          max={100}
                          value={Number(g.width.toFixed(1))}
                          onChange={(e) => setLayerGeom({ width: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Cao (%)</label>
                        <input
                          type="number"
                          step={0.5}
                          min={0.2}
                          max={100}
                          value={Number(g.height.toFixed(1))}
                          onChange={(e) => setLayerGeom({ height: Number(e.target.value) })}
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  );
                })()}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Xoay (deg)</label>
                    <input
                      type="number"
                      value={selectedLayer.rotation ?? 0}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({ ...l, rotation: Number(e.target.value) }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Độ mờ Opacity</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      max={1}
                      value={selectedLayer.style.opacity ?? 1}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, opacity: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* Colors & Stroke */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Màu nền / Fill</label>
                    <input
                      type="text"
                      value={selectedLayer.style.fill ?? ''}
                      placeholder="#FFFFFF hoặc transparent"
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, fill: e.target.value },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Màu viền Stroke</label>
                    <input
                      type="text"
                      value={selectedLayer.style.strokeColor ?? ''}
                      placeholder="#D4A359"
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, strokeColor: e.target.value },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Độ dày viền (px)</label>
                    <input
                      type="number"
                      step={0.5}
                      min={0}
                      value={selectedLayer.style.strokeWidth ?? 0}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, strokeWidth: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Bo góc (px)</label>
                    <input
                      type="number"
                      min={0}
                      value={selectedLayer.style.borderRadius ?? 0}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, borderRadius: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                </div>

                {/* Shape / SVG Path / Logo upload */}
                {(selectedLayer.type === 'shape' || selectedLayer.type === 'decorative') && (
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Shape Preset</label>
                    <select
                      value={selectedLayer.style.shapePreset ?? 'hexagon'}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, shapePreset: e.target.value as MotionShapePreset },
                        }))
                      }
                      className="w-full px-2 py-1.5 rounded bg-[#181B22] border border-white/10 text-white"
                    >
                      {SHAPE_PRESETS.map((sp) => (
                        <option key={sp} value={sp}>
                          {sp}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {selectedLayer.type === 'svg_path' && (
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      SVG Path Data (viewBox 0..100)
                    </label>
                    <textarea
                      rows={3}
                      value={selectedLayer.style.pathData ?? ''}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, pathData: e.target.value },
                        }))
                      }
                      className="w-full px-2 py-1.5 rounded bg-[#181B22] border border-white/10 text-white font-mono text-[11px]"
                    />
                  </div>
                )}

                {(selectedLayer.type === 'logo' || selectedLayer.type === 'image') && (
                  <div className="space-y-2 p-2.5 rounded bg-[#161920] border border-white/10">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">Logo / Ảnh mặc định</span>
                      <button
                        type="button"
                        onClick={() => logoUploadRef.current?.click()}
                        className="px-2 py-1 rounded bg-[#D4A359] text-[#08090C] font-semibold flex items-center gap-1"
                      >
                        <Upload className="w-3 h-3" /> Tải lên
                      </button>
                      <input
                        ref={logoUploadRef}
                        type="file"
                        accept="image/*"
                        onChange={handleLayerLogoUpload}
                        className="hidden"
                      />
                    </div>
                    {selectedLayer.style.imageSrc && (
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            style: { ...l.style, imageSrc: undefined },
                          }))
                        }
                        className="text-[11px] text-rose-400 hover:underline"
                      >
                        Xóa ảnh mặc định (dùng biểu tượng vector)
                      </button>
                    )}
                  </div>
                )}

                {/* User Editable Key Mapping */}
                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Gắn Field Màu User
                    </label>
                    <input
                      type="text"
                      value={selectedLayer.style.colorFieldKey ?? ''}
                      placeholder="VD: accentColor"
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          style: { ...l.style, colorFieldKey: e.target.value || undefined },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">
                      Light Sweep
                    </label>
                    <label className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#181B22] border border-white/10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedLayer.style.lightSweep?.enabled)}
                        onChange={(e) =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            style: {
                              ...l.style,
                              lightSweep: {
                                enabled: e.target.checked,
                                color: l.style.lightSweep?.color ?? '#FFFFFF',
                                widthPct: l.style.lightSweep?.widthPct ?? 28,
                                opacity: l.style.lightSweep?.opacity ?? 0.65,
                              },
                            },
                          }))
                        }
                        className="accent-[#D4A359]"
                      />
                      <span>Ánh sáng quét</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 2: TYPOGRAPHY */}
            {inspectorTab === 'typography' && (
              <div className="space-y-3">
                {selectedLayer?.type !== 'text' || !selectedLayer.textStyle ? (
                  <p className="text-[#94A3B8]">
                    Chọn một layer loại <strong>Chữ (Text)</strong> để chỉnh sửa typography và tiếng Việt.
                  </p>
                ) : (
                  <>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Nội dung mặc định
                      </label>
                      <textarea
                        rows={2}
                        value={selectedLayer.textStyle.text}
                        onChange={(e) =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            textStyle: l.textStyle ? { ...l.textStyle, text: e.target.value } : undefined,
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded bg-[#181B22] border border-white/10 text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">
                        Font chữ (Hệ thống & Brand Font)
                      </label>
                      <select
                        value={selectedLayer.textStyle.fontFamily}
                        onChange={(e) =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            textStyle: l.textStyle
                              ? { ...l.textStyle, fontFamily: e.target.value }
                              : undefined,
                          }))
                        }
                        className="w-full px-2 py-1.5 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {availableFonts.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Cỡ chữ (@1080p)</label>
                        <input
                          type="number"
                          min={10}
                          max={240}
                          value={selectedLayer.textStyle.fontSize}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? { ...l.textStyle, fontSize: Number(e.target.value) }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Độ đậm</label>
                        <select
                          value={selectedLayer.textStyle.fontWeight}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? {
                                    ...l.textStyle,
                                    fontWeight: e.target.value as '400' | '500' | '600' | '700' | '800' | '900',
                                  }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                        >
                          {(['400', '500', '600', '700', '800', '900'] as const).map((w) => (
                            <option key={w} value={w}>
                              {w}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Giãn chữ (px)</label>
                        <input
                          type="number"
                          step={0.5}
                          value={selectedLayer.textStyle.letterSpacingPx}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? { ...l.textStyle, letterSpacingPx: Number(e.target.value) }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Căn lề</label>
                        <select
                          value={selectedLayer.textStyle.textAlign}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? { ...l.textStyle, textAlign: e.target.value as 'left' | 'center' | 'right' }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                        >
                          <option value="left">Trái</option>
                          <option value="center">Giữa</option>
                          <option value="right">Phải</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Giới hạn ký tự</label>
                        <input
                          type="number"
                          min={0}
                          value={selectedLayer.textStyle.maxChars ?? 0}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? { ...l.textStyle, maxChars: Number(e.target.value) || undefined }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Key Field Người Dùng</label>
                        <input
                          type="text"
                          value={selectedLayer.textStyle.fieldKey ?? ''}
                          placeholder="VD: primaryText"
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? { ...l.textStyle, fieldKey: e.target.value || undefined }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10">
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Stagger chữ</label>
                        <select
                          value={selectedLayer.textStyle.staggerMode ?? 'none'}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? {
                                    ...l.textStyle,
                                    staggerMode: e.target.value as 'none' | 'char' | 'word' | 'line',
                                  }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                        >
                          <option value="none">Không stagger</option>
                          <option value="char">Từng ký tự</option>
                          <option value="word">Từng từ</option>
                          <option value="line">Từng dòng</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#94A3B8] mb-1">Độ trễ bước (s)</label>
                        <input
                          type="number"
                          step={0.01}
                          min={0}
                          value={selectedLayer.textStyle.staggerStepSec ?? 0.04}
                          onChange={(e) =>
                            updateSelectedLayer((l) => ({
                              ...l,
                              textStyle: l.textStyle
                                ? { ...l.textStyle, staggerStepSec: Number(e.target.value) }
                                : undefined,
                            }))
                          }
                          className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TAB 3: ANIMATION & KEYFRAMES */}
            {inspectorTab === 'animation' && selectedLayer && (
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] text-[#94A3B8] mb-1">Kỹ thuật chính</label>
                  <select
                    value={selectedLayer.animation.technique}
                    onChange={(e) =>
                      updateSelectedLayer((l) => ({
                        ...l,
                        animation: { ...l.animation, technique: e.target.value as MotionTechnique },
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded bg-[#181B22] border border-white/10 text-white"
                  >
                    {TECHNIQUE_OPTIONS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Delay (s)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0}
                      value={selectedLayer.animation.delaySec}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, delaySec: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Thời gian IN (s)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      value={selectedLayer.animation.inDuration}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, inDuration: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Thời gian OUT (s)</label>
                    <input
                      type="number"
                      step={0.05}
                      min={0.05}
                      value={selectedLayer.animation.outDuration}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, outDuration: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Hold tự động</label>
                    <label className="flex items-center gap-1.5 px-2 py-1 rounded bg-[#181B22] border border-white/10 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(selectedLayer.animation.autoHold)}
                        onChange={(e) =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            animation: { ...l.animation, autoHold: e.target.checked },
                          }))
                        }
                        className="accent-[#D4A359]"
                      />
                      <span>Auto Hold</span>
                    </label>
                  </div>
                </div>

                {!selectedLayer.animation.autoHold && (
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Hold Duration (s)</label>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      value={selectedLayer.animation.holdDuration}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, holdDuration: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Easing IN</label>
                    <select
                      value={selectedLayer.animation.inEasing}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, inEasing: e.target.value as MotionEasingType },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                    >
                      {EASING_OPTIONS.map((ea) => (
                        <option key={ea} value={ea}>
                          {ea}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Easing OUT</label>
                    <select
                      value={selectedLayer.animation.outEasing}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, outEasing: e.target.value as MotionEasingType },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                    >
                      {EASING_OPTIONS.map((ea) => (
                        <option key={ea} value={ea}>
                          {ea}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Mặt nạ Mask Mode</label>
                    <select
                      value={selectedLayer.animation.maskMode ?? 'none'}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, maskMode: e.target.value as MotionMaskMode },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                    >
                      {MASK_OPTIONS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#94A3B8] mb-1">Chuyển động HOLD</label>
                    <select
                      value={selectedLayer.animation.holdMotion ?? 'none'}
                      onChange={(e) =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: { ...l.animation, holdMotion: e.target.value as MotionHoldEffect },
                        }))
                      }
                      className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                    >
                      {HOLD_EFFECTS.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* IN Start Deltas */}
                <div className="p-2.5 rounded bg-[#161920] border border-white/10 space-y-2">
                  <div className="font-semibold text-white text-[11px]">Điểm xuất phát pha IN</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <div>
                      <label className="block text-[10px] text-[#94A3B8]">fromX (%)</label>
                      <input
                        type="number"
                        value={selectedLayer.animation.fromX ?? 0}
                        onChange={(e) =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            animation: { ...l.animation, fromX: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-1.5 py-1 rounded bg-[#101216] border border-white/10 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8]">fromY (%)</label>
                      <input
                        type="number"
                        value={selectedLayer.animation.fromY ?? 0}
                        onChange={(e) =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            animation: { ...l.animation, fromY: Number(e.target.value) },
                          }))
                        }
                        className="w-full px-1.5 py-1 rounded bg-[#101216] border border-white/10 text-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-[#94A3B8]">fromScale</label>
                      <input
                        type="number"
                        step={0.1}
                        value={selectedLayer.animation.fromScaleX ?? 1}
                        onChange={(e) => {
                          const v = Number(e.target.value);
                          updateSelectedLayer((l) => ({
                            ...l,
                            animation: { ...l.animation, fromScaleX: v, fromScaleY: v },
                          }));
                        }}
                        className="w-full px-1.5 py-1 rounded bg-[#101216] border border-white/10 text-white font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Explicit Keyframes Editor */}
                <div className="p-2.5 rounded bg-[#161920] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-white text-[11px]">
                      Keyframes nâng cao ({selectedLayer.animation.keyframes?.length ?? 0})
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedLayer((l) => ({
                          ...l,
                          animation: {
                            ...l.animation,
                            keyframes: [
                              ...(l.animation.keyframes ?? []),
                              { timeSec: Number(currentTimeSec.toFixed(2)), property: 'opacity', value: 1 },
                            ],
                          },
                        }))
                      }
                      className="px-2 py-0.5 rounded bg-[#D4A359]/20 text-[#E4B872] text-[11px]"
                    >
                      + Keyframe tại {currentTimeSec.toFixed(2)}s
                    </button>
                  </div>
                  {(selectedLayer.animation.keyframes ?? []).map((kf, idx) => (
                    <div key={idx} className="grid grid-cols-[62px_1fr_54px_20px] gap-1 items-center">
                      <input
                        type="number"
                        step={0.05}
                        value={kf.timeSec}
                        onChange={(e) =>
                          updateSelectedLayer((l) => {
                            const list = [...(l.animation.keyframes ?? [])];
                            list[idx] = { ...kf, timeSec: Number(e.target.value) };
                            return { ...l, animation: { ...l.animation, keyframes: list } };
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-[#101216] border border-white/10 text-[11px] font-mono"
                      />
                      <select
                        value={kf.property}
                        onChange={(e) =>
                          updateSelectedLayer((l) => {
                            const list = [...(l.animation.keyframes ?? [])];
                            list[idx] = { ...kf, property: e.target.value as MotionKeyframeProperty };
                            return { ...l, animation: { ...l.animation, keyframes: list } };
                          })
                        }
                        className="px-1 py-0.5 rounded bg-[#101216] border border-white/10 text-[11px]"
                      >
                        {(
                          ['x', 'y', 'scaleX', 'scaleY', 'rotation', 'opacity', 'blur', 'tracking', 'trimEnd', 'maskProgress'] as MotionKeyframeProperty[]
                        ).map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step={0.1}
                        value={kf.value}
                        onChange={(e) =>
                          updateSelectedLayer((l) => {
                            const list = [...(l.animation.keyframes ?? [])];
                            list[idx] = { ...kf, value: Number(e.target.value) };
                            return { ...l, animation: { ...l.animation, keyframes: list } };
                          })
                        }
                        className="px-1.5 py-0.5 rounded bg-[#101216] border border-white/10 text-[11px] font-mono"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedLayer((l) => ({
                            ...l,
                            animation: {
                              ...l.animation,
                              keyframes: (l.animation.keyframes ?? []).filter((_, i) => i !== idx),
                            },
                          }))
                        }
                        className="text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: LOCKS, DESIGN METADATA, QA & USER EDITABLE FIELDS GOVERNANCE */}
            {inspectorTab === 'governance' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <label className="block text-[11px] text-[#94A3B8]">Tên Template</label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => mutateDraft((p) => ({ ...p, name: e.target.value }))}
                    className="w-full px-2.5 py-1.5 rounded bg-[#181B22] border border-white/10 text-white"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Nhóm</label>
                      <select
                        value={draft.category}
                        onChange={(e) =>
                          mutateDraft((p) => ({ ...p, category: e.target.value as MotionTitleCategory }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {ALL_MOTION_TITLE_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.shortLabel}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Trạng thái duyệt</label>
                      <select
                        value={draft.status}
                        onChange={(e) =>
                          mutateDraft((p) => ({ ...p, status: e.target.value as MotionTemplateStatus }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {STATUS_OPTIONS.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Ngôn ngữ thiết kế</label>
                      <select
                        value={draft.designLanguage ?? 'Editorial'}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            designLanguage: e.target.value as MotionDesignLanguage,
                          }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {ALL_DESIGN_LANGUAGES.map((dl) => (
                          <option key={dl} value={dl}>
                            {dl}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Bố cục Composition</label>
                      <select
                        value={draft.layoutType ?? 'Centered'}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            layoutType: e.target.value as MotionCompositionLayout,
                          }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {LAYOUT_OPTIONS.map((lo) => (
                          <option key={lo} value={lo}>
                            {lo}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Cấp độ Quality</label>
                      <select
                        value={draft.qualityTier ?? 'Professional'}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            qualityTier: e.target.value as MotionQualityTier,
                          }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {ALL_QUALITY_TIERS.map((qt) => (
                          <option key={qt} value={qt}>
                            {qt}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Thời lượng (s)</label>
                      <input
                        type="number"
                        step={0.5}
                        min={1.5}
                        max={30}
                        value={draft.duration}
                        onChange={(e) =>
                          mutateDraft((p) => ({ ...p, duration: Math.max(1.5, Number(e.target.value)) }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-mono tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Hướng vào</label>
                      <select
                        value={draft.entryDirection ?? 'none'}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            entryDirection: e.target.value as MotionDirection,
                          }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {DIRECTION_OPTIONS.map((dir) => (
                          <option key={dir} value={dir}>
                            {dir}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#94A3B8] mb-1">Hướng ra</label>
                      <select
                        value={draft.exitDirection ?? 'none'}
                        onChange={(e) =>
                          mutateDraft((p) => ({
                            ...p,
                            exitDirection: e.target.value as MotionDirection,
                          }))
                        }
                        className="w-full px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white"
                      >
                        {DIRECTION_OPTIONS.map((dir) => (
                          <option key={dir} value={dir}>
                            {dir}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                {/* Live Similarity Audit & 10-Point QA Gate */}
                <div className="p-2.5 rounded-lg bg-[#151820] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">Kiểm tra Trùng lặp & QA</span>
                    <span className="font-mono tabular-nums text-[11px] text-[#E4B872]">
                      QA {draftQaReport.passedCount}/10 · Trùng {draftSimilarity.maxScore}%
                    </span>
                  </div>
                  {draftSimilarity.matches[0] && (
                    <div className="text-[11px] text-[#94A3B8]">
                      Gần nhất: <span className="text-white">{draftSimilarity.matches[0].templateName}</span>{' '}
                      ({draftSimilarity.matches[0].score}%)
                    </div>
                  )}
                  <label className="flex items-center gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowSimilarityOverride}
                      onChange={(e) => setAllowSimilarityOverride(e.target.checked)}
                      className="accent-[#D4A359]"
                    />
                    Cho phép lưu kể cả khi trùng cấu trúc (tạo biến thể có chủ đích)
                  </label>
                </div>

                {/* Lock / Unlock Controls */}
                <div className="p-2.5 rounded-lg bg-[#151820] border border-white/10 space-y-2">
                  <div className="font-bold text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
                    Quyền Khóa / Mở Khóa Thuộc Tính
                  </div>
                  <div className="space-y-1.5">
                    {LOCK_LABELS.map(({ key, label }) => {
                      const locked = Boolean(draft.adminLockedFields[key]);
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() =>
                            mutateDraft((p) => ({
                              ...p,
                              adminLockedFields: {
                                ...p.adminLockedFields,
                                [key]: !locked,
                              },
                            }))
                          }
                          className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded border text-left ${
                            locked
                              ? 'bg-amber-500/10 border-amber-500/30 text-amber-200'
                              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                          }`}
                        >
                          <span>{label}</span>
                          <span className="flex items-center gap-1 text-[11px] font-semibold">
                            {locked ? (
                              <>
                                <Lock className="w-3 h-3" /> Đã khóa
                              </>
                            ) : (
                              <>
                                <Unlock className="w-3 h-3" /> Cho phép đổi
                              </>
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* User Editable Fields Declaration */}
                <div className="p-2.5 rounded-lg bg-[#151820] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-white">
                      Trường Hiển Thị Cho Người Dùng ({draft.userEditableFields.length})
                    </span>
                    <button
                      type="button"
                      onClick={addUserEditableField}
                      className="px-2 py-1 rounded bg-[#D4A359] text-[#08090C] font-semibold text-[11px]"
                    >
                      + Thêm trường
                    </button>
                  </div>

                  {draft.userEditableFields.map((field, idx) => (
                    <div
                      key={field.key + idx}
                      className="p-2 rounded bg-[#0E1015] border border-white/10 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-1">
                        <input
                          type="text"
                          value={field.label}
                          onChange={(e) =>
                            mutateDraft((p) => {
                              const next = [...p.userEditableFields];
                              next[idx] = { ...field, label: e.target.value };
                              return { ...p, userEditableFields: next };
                            })
                          }
                          className="flex-1 px-2 py-1 rounded bg-[#181B22] border border-white/10 text-white font-semibold"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            mutateDraft((p) => ({
                              ...p,
                              userEditableFields: p.userEditableFields.filter((_, i) => i !== idx),
                            }))
                          }
                          className="p-1 text-rose-400 hover:text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="text"
                          value={field.key}
                          onChange={(e) =>
                            mutateDraft((p) => {
                              const next = [...p.userEditableFields];
                              next[idx] = { ...field, key: e.target.value };
                              return { ...p, userEditableFields: next };
                            })
                          }
                          title="Field Key"
                          className="px-1.5 py-1 rounded bg-[#181B22] border border-white/10 text-[11px] font-mono text-[#CBD5E1]"
                        />
                        <select
                          value={field.type}
                          onChange={(e) =>
                            mutateDraft((p) => {
                              const next = [...p.userEditableFields];
                              next[idx] = { ...field, type: e.target.value as MotionEditableFieldType };
                              return { ...p, userEditableFields: next };
                            })
                          }
                          className="px-1.5 py-1 rounded bg-[#181B22] border border-white/10 text-[11px]"
                        >
                          <option value="text">Text 1 dòng</option>
                          <option value="textarea">Đoạn văn</option>
                          <option value="color">Màu sắc</option>
                          <option value="logo">Logo</option>
                          <option value="image">Ảnh</option>
                        </select>
                        <input
                          type="number"
                          value={field.maxLength ?? 40}
                          onChange={(e) =>
                            mutateDraft((p) => {
                              const next = [...p.userEditableFields];
                              next[idx] = { ...field, maxLength: Number(e.target.value) || undefined };
                              return { ...p, userEditableFields: next };
                            })
                          }
                          title="Max chars"
                          className="px-1.5 py-1 rounded bg-[#181B22] border border-white/10 text-[11px] font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
};
