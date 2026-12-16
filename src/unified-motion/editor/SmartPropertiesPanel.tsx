import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Group,
  ImagePlus,
  Lock,
  Palette,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react';
import {
  LayerCustomizationRule,
  MotionEasingType,
  MotionFontClassification,
  MotionHoldEffect,
  MotionMaskMode,
  MotionShapePreset,
  MotionTechnique,
  MotionTemplateStatus,
  MotionTexturePreset,
  MotionTitleAspectRatio,
  MotionTitleCategory,
  OpeningTitleRhythm,
} from '../../motion-title-studio/types';
import {
  CURATED_OPENING_FONTS,
  FONT_CLASSIFICATION_LABELS,
  FONT_PAIRING_PRESETS,
} from '../../motion-title-studio/engine/fontLibrary';
import { ALL_MOTION_TITLE_CATEGORIES } from '../../motion-title-studio/catalog/catalogIndex';
import { getMergedAvailableFonts } from '../../utils/brandFontRegistry';
import {
  BatchDisplayMode,
  SlotImageFitMode,
  UniversalEditablePropertiesConfig,
  UniversalLayerRecord,
  UniversalMotionTemplate,
} from '../universalTypes';
import { DEFAULT_EDITABLE_PROPERTIES } from '../motionSlotTypes';
import {
  alignSelectedLayers,
  distributeSelectedLayers,
  getLayerCenterAndSize,
  patchLayerTransformForAspect,
} from './layerOperations';

interface SmartPropertiesPanelProps {
  template: UniversalMotionTemplate;
  aspectRatio: MotionTitleAspectRatio;
  selectedLayerIds: string[];
  isAdmin: boolean;
  userValues: Record<string, string>;
  userColors: Record<string, string>;
  userLogos: Record<string, string>;
  selectedVariantId?: string;
  onChangeUserField: (key: string, value: string, kind: 'text' | 'color' | 'logo') => void;
  onChangeVariant: (variantId: string) => void;
  onResetUserFields: () => void;
  onTransientUpdateTemplate: (
    updater: (prev: UniversalMotionTemplate) => UniversalMotionTemplate
  ) => void;
  onCommitTemplate: (
    updater: (prev: UniversalMotionTemplate) => UniversalMotionTemplate
  ) => void;
  onFinalizeTransient: () => void;
  onGroupSelected: () => void;
  onUngroupSelected: () => void;
  /** Optional photo count / slot summary for motion_graphic templates */
  motionGraphicPhotosSlot?: React.ReactNode;
  focusSection?: 'default' | 'color' | 'animation';
  focusTrigger?: number;
}

const EASINGS: MotionEasingType[] = [
  'linear',
  'easeIn',
  'easeOut',
  'easeInOut',
  'cubicBezier',
  'backOut',
  'backInOut',
  'elasticOut',
];

const TECHNIQUES: Array<{ id: MotionTechnique; label: string }> = [
  { id: 'directional_motion', label: 'Directional Slide' },
  { id: 'stagger', label: 'Stagger Typography' },
  { id: 'char_by_char', label: 'Char by Char' },
  { id: 'typewriter', label: 'Typewriter (Máy chữ)' },
  { id: 'split_text', label: 'Split Text (Tách dòng)' },
  { id: 'word_stagger', label: 'Word Stagger (Từng từ)' },
  { id: 'line_reveal', label: 'Line Reveal (Mở từng dòng)' },
  { id: 'crop_reveal', label: 'Crop Reveal (Cắt khung)' },
  { id: 'pop', label: 'Pop Impact' },
  { id: 'elastic', label: 'Elastic Spring' },
  { id: 'kinetic_typography', label: 'Kinetic Type' },
  { id: 'tracking', label: 'Tracking Expand' },
  { id: 'trim_path', label: 'Trim Path' },
  { id: 'stroke_reveal', label: 'Stroke Reveal' },
  { id: 'mask_reveal', label: 'Mask Reveal' },
  { id: 'linear_wipe', label: 'Linear Wipe' },
  { id: 'radial_wipe', label: 'Radial Wipe' },
  { id: 'scale_overshoot', label: 'Scale & Overshoot' },
  { id: 'rotation_reveal', label: 'Rotation Reveal' },
  { id: 'geometric_assembly', label: 'Geometric Assembly' },
  { id: 'shape_morph', label: 'Shape Morph' },
  { id: 'light_sweep', label: 'Light Sweep' },
  { id: 'blur_reveal', label: 'Blur Reveal' },
  { id: 'split_panel', label: 'Split Panel' },
  { id: 'parallax', label: 'Parallax' },
  { id: 'path_motion', label: 'Arc Path Motion' },
];

const TEXTURE_PRESETS: Array<{ id: MotionTexturePreset; label: string }> = [
  { id: 'film_grain', label: 'Film Grain (Nhiễu phim)' },
  { id: 'paper_matte', label: 'Paper Matte (Giấy mỹ thuật)' },
  { id: 'halftone', label: 'Halftone (Chấm báo in)' },
  { id: 'dot_grid', label: 'Dot Grid (Lưới chấm)' },
  { id: 'scanlines', label: 'Scanlines (Quét VHS)' },
  { id: 'canvas_weave', label: 'Canvas Weave (Vải bố)' },
];

const RHYTHM_OPTIONS: Array<{ id: OpeningTitleRhythm; label: string }> = [
  { id: 'slow', label: 'Chậm lắng (Slow)' },
  { id: 'rhythmic', label: 'Nhịp điệu (Rhythmic)' },
  { id: 'impact', label: 'Ấn tượng mạnh (Impact)' },
  { id: 'experimental', label: 'Thể nghiệm (Experimental)' },
];

const ADMIN_STATUS_OPTIONS: Array<{ id: MotionTemplateStatus; label: string }> = [
  { id: 'draft', label: 'Nháp (Draft)' },
  { id: 'testing', label: 'Thử nghiệm (Testing)' },
  { id: 'in_review', label: 'Chờ duyệt (In Review)' },
  { id: 'published', label: 'Xuất bản (Published)' },
  { id: 'approved', label: 'Đã duyệt (Approved)' },
  { id: 'archived', label: 'Lưu trữ (Archived)' },
];

const MASK_MODES: Array<{ id: MotionMaskMode; label: string }> = [
  { id: 'none', label: 'Không mask' },
  { id: 'wipe_left', label: 'Wipe Trái → Phải' },
  { id: 'wipe_right', label: 'Wipe Phải → Trái' },
  { id: 'wipe_up', label: 'Wipe Dưới → Lên' },
  { id: 'wipe_down', label: 'Wipe Trên → Xuống' },
  { id: 'center_split_h', label: 'Mở giữa ngang' },
  { id: 'center_split_v', label: 'Mở giữa dọc' },
  { id: 'radial_iris', label: 'Radial Iris' },
  { id: 'box_reveal', label: 'Box Reveal' },
];

const HOLD_EFFECTS: Array<{ id: MotionHoldEffect; label: string }> = [
  { id: 'none', label: 'Tĩnh (None)' },
  { id: 'float', label: 'Lơ lửng nhẹ (Float)' },
  { id: 'pulse', label: 'Nhịp đập (Pulse)' },
  { id: 'parallax_drift', label: 'Trôi Parallax' },
  { id: 'orbit', label: 'Xoay liên tục (Orbit)' },
];

const SHAPE_PRESETS: MotionShapePreset[] = [
  'hexagon',
  'diamond',
  'polygon',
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

const SVG_PATH_PRESETS: Array<{ label: string; d: string }> = [
  { label: 'Đường cong Arc', d: 'M 8 78 Q 50 10 92 78' },
  { label: 'Sóng Wave', d: 'M 5 50 C 25 15, 45 85, 65 50 S 85 20, 95 50' },
  { label: 'Khung góc L', d: 'M 8 42 L 8 8 L 42 8 M 58 92 L 92 92 L 92 58' },
  { label: 'Mũi tên kỹ thuật', d: 'M 10 50 L 82 50 M 64 28 L 86 50 L 64 72' },
];

export const SmartPropertiesPanel: React.FC<SmartPropertiesPanelProps> = ({
  template,
  aspectRatio,
  selectedLayerIds,
  isAdmin,
  userValues,
  userColors,
  userLogos,
  selectedVariantId,
  onChangeUserField,
  onChangeVariant,
  onResetUserFields,
  onTransientUpdateTemplate,
  onCommitTemplate,
  onFinalizeTransient,
  onGroupSelected,
  onUngroupSelected,
  motionGraphicPhotosSlot,
  focusSection = 'default',
  focusTrigger = 0,
}) => {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [ruleEditorOpen, setRuleEditorOpen] = useState(false);
  const [newAllowedColor, setNewAllowedColor] = useState('#D4A359');
  const [newPresetLabel, setNewPresetLabel] = useState('');
  const [newPresetValue, setNewPresetValue] = useState('');
  const imageUploadRef = useRef<HTMLInputElement | null>(null);
  const activeUploadTargetRef = useRef<{ layerId?: string; fieldKey?: string; isBgImage?: boolean }>({});
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const colorSectionRef = useRef<HTMLDivElement | null>(null);
  const animationSectionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!focusTrigger || focusSection === 'default') return;
    const target =
      focusSection === 'color' ? colorSectionRef.current : animationSectionRef.current;
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [focusSection, focusTrigger]);

  const availableFonts = useMemo(() => getMergedAvailableFonts(), []);
  const curatedFontSet = useMemo(
    () => new Set(CURATED_OPENING_FONTS.map((f) => f.family)),
    []
  );
  const fontGroups = useMemo(() => {
    const order: MotionFontClassification[] = [
      'Serif',
      'Sans Serif',
      'Condensed',
      'Display',
      'Editorial',
      'Geometric',
      'Handwritten',
      'Decorative',
    ];
    return order.map((cls) => ({
      cls,
      label: FONT_CLASSIFICATION_LABELS[cls],
      fonts: CURATED_OPENING_FONTS.filter((f) => f.classification === cls),
    }));
  }, []);
  const extraAvailableFonts = useMemo(
    () => availableFonts.filter((f) => !curatedFontSet.has(f)),
    [availableFonts, curatedFontSet]
  );

  const selectedLayers = useMemo(
    () => template.layers.filter((l) => selectedLayerIds.includes(l.id)),
    [template.layers, selectedLayerIds]
  );

  const primaryLayer = selectedLayers.length === 1 ? selectedLayers[0] : null;
  const isMulti = selectedLayers.length > 1;

  const updateLayer = (
    layerId: string,
    updater: (layer: UniversalLayerRecord) => UniversalLayerRecord,
    transient = false
  ) => {
    const fn = transient ? onTransientUpdateTemplate : onCommitTemplate;
    fn((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => (l.id === layerId ? updater(l) : l)),
    }));
  };

  const handleUploadImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const target = activeUploadTargetRef.current;
      if (target.isBgImage) {
        onCommitTemplate((prev) => ({
          ...prev,
          composition: {
            ...prev.composition,
            background: {
              ...prev.composition.background,
              mode: 'image',
              imageSrc: dataUrl,
            },
          },
        }));
        return;
      }
      if (target.fieldKey) {
        onChangeUserField(target.fieldKey, dataUrl, 'logo');
      }
      if (target.layerId) {
        updateLayer(target.layerId, (l) => ({
          ...l,
          properties: {
            ...l.properties,
            style: { ...l.properties.style, imageSrc: dataUrl },
          },
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const renderNumberAndSlider = (
    label: string,
    value: number,
    min: number,
    max: number,
    step: number,
    unit: string,
    onChangeVal: (val: number, transient: boolean) => void
  ) => (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[#9CA3AF]">{label}</span>
        <div className="flex items-center gap-1">
          <input
            type="number"
            min={min}
            max={max}
            step={step}
            value={Number.isFinite(value) ? Number(value.toFixed(2)) : 0}
            onChange={(e) => onChangeVal(Number(e.target.value) || 0, false)}
            className="w-16 h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-right text-[11px] font-mono tabular-nums text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
          />
          {unit && <span className="text-[10px] text-[#64748B] w-4">{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChangeVal(Number(e.target.value), true)}
        onPointerUp={onFinalizeTransient}
        className="w-full accent-[#D4A359] h-1.5 bg-[#0B0C0E] rounded-lg cursor-pointer"
      />
    </div>
  );

  // 1. MULTI-SELECT VIEW
  if (isMulti) {
    return (
      <div className="h-full overflow-y-auto p-3.5 space-y-4 text-xs">
        <div className="pb-2.5 border-b border-white/10">
          <div className="text-[11px] text-[#D4A359] font-semibold">Đang chọn nhiều đối tượng</div>
          <div className="text-sm font-bold text-white mt-0.5 tabular-nums">
            {selectedLayers.length} layers
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onGroupSelected}
            className="min-h-[36px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Group className="w-3.5 h-3.5" /> Nhóm lại
          </button>
          <button
            type="button"
            onClick={onUngroupSelected}
            className="min-h-[36px] px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-white font-medium flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Ungroup className="w-3.5 h-3.5" /> Tách nhóm
          </button>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-[#9CA3AF]">Căn chỉnh nhanh</div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { id: 'left', label: 'Trái' },
                { id: 'center', label: 'Giữa X' },
                { id: 'right', label: 'Phải' },
                { id: 'top', label: 'Trên' },
                { id: 'middle', label: 'Giữa Y' },
                { id: 'bottom', label: 'Dưới' },
              ] as const
            ).map((a) => (
              <button
                key={a.id}
                type="button"
                onClick={() =>
                  onCommitTemplate((prev) => ({
                    ...prev,
                    layers: alignSelectedLayers(prev.layers, selectedLayerIds, a.id, aspectRatio),
                  }))
                }
                className="h-8 rounded bg-[#161922] hover:bg-white/10 border border-white/10 text-[11px] text-[#E2E8F0] cursor-pointer"
              >
                {a.label}
              </button>
            ))}
          </div>
          {selectedLayers.length >= 3 && (
            <div className="grid grid-cols-2 gap-1.5 pt-1">
              <button
                type="button"
                onClick={() =>
                  onCommitTemplate((prev) => ({
                    ...prev,
                    layers: distributeSelectedLayers(
                      prev.layers,
                      selectedLayerIds,
                      'horizontal',
                      aspectRatio
                    ),
                  }))
                }
                className="h-8 rounded bg-[#161922] hover:bg-white/10 border border-[#D4A359]/35 text-[11px] text-[#E4B872] cursor-pointer"
              >
                Phân bố ngang
              </button>
              <button
                type="button"
                onClick={() =>
                  onCommitTemplate((prev) => ({
                    ...prev,
                    layers: distributeSelectedLayers(
                      prev.layers,
                      selectedLayerIds,
                      'vertical',
                      aspectRatio
                    ),
                  }))
                }
                className="h-8 rounded bg-[#161922] hover:bg-white/10 border border-[#D4A359]/35 text-[11px] text-[#E4B872] cursor-pointer"
              >
                Phân bố dọc
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  // 2. NO LAYER SELECTED -> TEMPLATE QUICK EDIT / COMPOSITION INSPECTOR
  if (!primaryLayer) {
    return (
      <div ref={scrollContainerRef} className="h-full overflow-y-auto p-3.5 space-y-4 text-xs">
        <input
          ref={imageUploadRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleUploadImage}
        />

        <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-white/10">
          <div className="min-w-0">
            <div className="text-[11px] text-[#D4A359] font-semibold">
              {template.kind === 'motion_graphic' ? 'Motion Graphic Composition' : 'Motion Title Composition'}
            </div>
            <div className="text-sm font-bold text-white truncate mt-0.5">
              {template.metadata.name}
            </div>
            <div className="text-[11px] text-[#94A3B8] tabular-nums mt-0.5">
              {template.metadata.subCategory} · {template.composition.durationSec.toFixed(1)}s · {template.layers.length} layers
            </div>
          </div>
          <button
            type="button"
            onClick={onResetUserFields}
            title="Khôi phục nội dung mặc định"
            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#CBD5E1] flex items-center gap-1 cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
          </button>
        </div>

        {/* Motion Graphic Photo Slots when applicable */}
        {motionGraphicPhotosSlot}

        {/* User Editable Content & Brand Slots */}
        <div className="space-y-3">
          <div className="text-[11px] font-semibold text-[#CBD5E1] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Nội dung tùy biến nhanh</span>
          </div>

          {template.editableFields.length === 0 ? (
            <div className="text-[11px] text-[#64748B]">
              Chọn trực tiếp một layer trên Canvas để chỉnh thuộc tính chi tiết.
            </div>
          ) : (
            template.editableFields.map((field) => {
              if (field.type === 'color') {
                const locked = !isAdmin && template.lockedProperties?.colors;
                const val = userColors[field.key] ?? field.defaultValue ?? '#D4A359';
                return (
                  <div key={field.key} className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] text-[#9CA3AF]">{field.label}</span>
                      {locked && <Lock className="w-3 h-3 text-[#64748B]" />}
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        disabled={locked}
                        value={val.startsWith('#') && val.length === 7 ? val : '#D4A359'}
                        onChange={(e) => onChangeUserField(field.key, e.target.value, 'color')}
                        className="w-8 h-8 rounded bg-transparent border border-white/15 cursor-pointer disabled:opacity-40"
                      />
                      <input
                        type="text"
                        disabled={locked}
                        value={val}
                        onChange={(e) => onChangeUserField(field.key, e.target.value, 'color')}
                        className="flex-1 h-8 px-2 rounded bg-[#0B0C0E] border border-white/10 text-white font-mono text-[11px]"
                      />
                    </div>
                  </div>
                );
              }

              if (field.type === 'logo' || field.type === 'image') {
                const logoSrc = userLogos[field.key] ?? field.defaultValue ?? '';
                return (
                  <div key={field.key} className="space-y-1.5">
                    <span className="block text-[11px] text-[#9CA3AF]">{field.label}</span>
                    <div className="flex items-center gap-2 p-2 rounded-lg bg-[#0B0C0E] border border-white/10">
                      {logoSrc ? (
                        <img
                          src={logoSrc}
                          alt={field.label}
                          className="w-9 h-9 rounded object-contain bg-black/50"
                        />
                      ) : (
                        <div className="w-9 h-9 rounded bg-white/5 flex items-center justify-center text-[10px] text-[#64748B]">
                          Logo
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          activeUploadTargetRef.current = { fieldKey: field.key, layerId: field.layerId };
                          imageUploadRef.current?.click();
                        }}
                        className="flex-1 h-8 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ImagePlus className="w-3.5 h-3.5" /> Chọn ảnh
                      </button>
                      {logoSrc && (
                        <button
                          type="button"
                          onClick={() => onChangeUserField(field.key, '', 'logo')}
                          className="w-8 h-8 rounded bg-white/5 hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              const curVal = userValues[field.key] ?? field.defaultValue ?? '';
              return (
                <div key={field.key} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#9CA3AF]">{field.label}</span>
                    {field.maxLength ? (
                      <span className="text-[10px] font-mono tabular-nums text-[#64748B]">
                        {curVal.length}/{field.maxLength}
                      </span>
                    ) : null}
                  </div>
                  {field.type === 'textarea' ? (
                    <textarea
                      rows={2}
                      maxLength={field.maxLength}
                      value={curVal}
                      onChange={(e) => onChangeUserField(field.key, e.target.value, 'text')}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white focus:outline-none focus:border-[#D4A359]"
                    />
                  ) : (
                    <input
                      type="text"
                      maxLength={field.maxLength}
                      value={curVal}
                      onChange={(e) => onChangeUserField(field.key, e.target.value, 'text')}
                      className="w-full h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white focus:outline-none focus:border-[#D4A359]"
                    />
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Speed Variants */}
        {template.composition.allowedAnimationVariants.length > 0 && (
          <div ref={animationSectionRef} className="space-y-1.5 pt-2 border-t border-white/10">
            <span className="block text-[11px] font-semibold text-[#9CA3AF]">
              Nhịp chuyển động
            </span>
            <div className="grid grid-cols-3 gap-1.5">
              {template.composition.allowedAnimationVariants.map((v) => {
                const active = (selectedVariantId ?? v.id) === v.id && (selectedVariantId ? selectedVariantId === v.id : v.id === template.composition.allowedAnimationVariants[0].id);
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onChangeVariant(v.id)}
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

        {/* Background & Composition Duration */}
        {(isAdmin ||
          (!template.lockedProperties?.background && template.metadata.allowBackgroundChange !== false) ||
          !template.lockedProperties?.duration) && (
          <div className="space-y-3 pt-2 border-t border-white/10">
            <div className="text-[11px] font-semibold text-[#9CA3AF]">Cấu hình khung & Nền</div>

            {(isAdmin || !template.lockedProperties?.duration) &&
              renderNumberAndSlider(
                'Tổng thời lượng',
                template.composition.durationSec,
                1,
                30,
                0.5,
                's',
                (val, trans) => {
                  const fn = trans ? onTransientUpdateTemplate : onCommitTemplate;
                  fn((prev) => ({
                    ...prev,
                    composition: { ...prev.composition, durationSec: Math.max(1, val) },
                  }));
                }
              )}

            {(isAdmin ||
              (!template.lockedProperties?.background && template.metadata.allowBackgroundChange !== false)) && (
              <div ref={colorSectionRef} className="space-y-2">
                <label className="block text-[11px] text-[#9CA3AF]">Chế độ nền</label>
                <select
                  value={template.composition.background.mode}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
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
                  <option value="texture">Chất liệu (Texture Procedural)</option>
                  <option value="image">Ảnh nền (Image Background)</option>
                  <option value="video">Video nền (Video URL)</option>
                </select>
                {template.composition.background.mode !== 'transparent' && (
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={template.composition.background.color || '#0B0C0E'}
                      onChange={(e) =>
                        onCommitTemplate((prev) => ({
                          ...prev,
                          composition: {
                            ...prev.composition,
                            background: { ...prev.composition.background, color: e.target.value },
                          },
                        }))
                      }
                      className="w-8 h-8 rounded bg-transparent border border-white/15 cursor-pointer"
                    />
                    {template.composition.background.mode !== 'solid' && (
                      <input
                        type="color"
                        value={template.composition.background.secondaryColor || '#1A2030'}
                        onChange={(e) =>
                          onCommitTemplate((prev) => ({
                            ...prev,
                            composition: {
                              ...prev.composition,
                              background: {
                                ...prev.composition.background,
                                secondaryColor: e.target.value,
                              },
                            },
                          }))
                        }
                        className="w-8 h-8 rounded bg-transparent border border-white/15 cursor-pointer"
                      />
                    )}
                    <input
                      type="text"
                      value={template.composition.background.color || '#0B0C0E'}
                      onChange={(e) =>
                        onCommitTemplate((prev) => ({
                          ...prev,
                          composition: {
                            ...prev.composition,
                            background: { ...prev.composition.background, color: e.target.value },
                          },
                        }))
                      }
                      className="flex-1 h-8 px-2 rounded bg-[#0B0C0E] border border-white/10 font-mono text-[11px] text-white"
                    />
                  </div>
                )}

                {/* Texture options */}
                {(template.composition.background.mode === 'texture' ||
                  template.composition.background.mode === 'linear_gradient' ||
                  template.composition.background.mode === 'radial_gradient' ||
                  template.composition.background.mode === 'solid') && (
                  <div className="space-y-2 pt-1">
                    <div className="grid grid-cols-2 gap-2 items-center">
                      <span className="text-[10.5px] text-[#9CA3AF]">Chất liệu phủ (Texture)</span>
                      <select
                        value={template.composition.background.texturePreset ?? 'film_grain'}
                        onChange={(e) =>
                          onCommitTemplate((prev) => ({
                            ...prev,
                            composition: {
                              ...prev.composition,
                              background: {
                                ...prev.composition.background,
                                texturePreset: e.target.value as MotionTexturePreset,
                                textureOpacity: prev.composition.background.textureOpacity ?? 0.22,
                              },
                            },
                          }))
                        }
                        className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[10.5px]"
                      >
                        {TEXTURE_PRESETS.map((tp) => (
                          <option key={tp.id} value={tp.id}>
                            {tp.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    {renderNumberAndSlider(
                      'Cường độ Texture',
                      Math.round((template.composition.background.textureOpacity ?? 0) * 100),
                      0,
                      100,
                      2,
                      '%',
                      (v, trans) => {
                        const fn = trans ? onTransientUpdateTemplate : onCommitTemplate;
                        fn((prev) => ({
                          ...prev,
                          composition: {
                            ...prev.composition,
                            background: {
                              ...prev.composition.background,
                              textureOpacity: Math.max(0, Math.min(1, v / 100)),
                            },
                          },
                        }));
                      }
                    )}
                  </div>
                )}

                {/* Image background controls */}
                {template.composition.background.mode === 'image' && (
                  <div className="space-y-2 pt-1">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          activeUploadTargetRef.current = { isBgImage: true };
                          imageUploadRef.current?.click();
                        }}
                        className="flex-1 h-8 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <ImagePlus className="w-3.5 h-3.5" /> Chọn ảnh nền
                      </button>
                      {template.composition.background.imageSrc && (
                        <button
                          type="button"
                          onClick={() =>
                            onCommitTemplate((prev) => ({
                              ...prev,
                              composition: {
                                ...prev.composition,
                                background: { ...prev.composition.background, imageSrc: undefined },
                              },
                            }))
                          }
                          className="w-8 h-8 rounded bg-white/5 hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    {renderNumberAndSlider(
                      'Làm mờ ảnh nền (Blur)',
                      template.composition.background.imageBlurPx ?? 0,
                      0,
                      24,
                      1,
                      'px',
                      (v, trans) => {
                        const fn = trans ? onTransientUpdateTemplate : onCommitTemplate;
                        fn((prev) => ({
                          ...prev,
                          composition: {
                            ...prev.composition,
                            background: { ...prev.composition.background, imageBlurPx: v },
                          },
                        }));
                      }
                    )}
                    {renderNumberAndSlider(
                      'Lớp phủ tối (Overlay)',
                      Math.round((template.composition.background.overlayOpacity ?? 0.35) * 100),
                      0,
                      90,
                      5,
                      '%',
                      (v, trans) => {
                        const fn = trans ? onTransientUpdateTemplate : onCommitTemplate;
                        fn((prev) => ({
                          ...prev,
                          composition: {
                            ...prev.composition,
                            background: {
                              ...prev.composition.background,
                              overlayColor: prev.composition.background.overlayColor || '#05070B',
                              overlayOpacity: Math.max(0, Math.min(1, v / 100)),
                            },
                          },
                        }));
                      }
                    )}
                  </div>
                )}

                {template.composition.background.mode === 'video' && (
                  <input
                    type="text"
                    placeholder="URL video nền (.mp4/.webm)..."
                    value={template.composition.background.videoSrc || ''}
                    onChange={(e) =>
                      onCommitTemplate((prev) => ({
                        ...prev,
                        composition: {
                          ...prev.composition,
                          background: { ...prev.composition.background, videoSrc: e.target.value },
                        },
                      }))
                    }
                    className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-[11px] text-white"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* ADMIN ONLY: Opening Title Identity, Theme, Font Pairing, Governance & Publishing */}
        {isAdmin && (
          <div className="space-y-3 pt-3 border-t border-[#D4A359]/25">
            <div className="text-[11px] font-bold text-[#D4A359] uppercase tracking-wider">
              Admin · Cấu hình Opening Title & Xuất bản
            </div>

            <label className="block space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Tên mẫu</span>
              <input
                type="text"
                value={template.metadata.name}
                onChange={(e) =>
                  onCommitTemplate((prev) => ({
                    ...prev,
                    metadata: { ...prev.metadata, name: e.target.value },
                  }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Mô tả thiết kế</span>
              <textarea
                rows={2}
                value={template.metadata.description}
                onChange={(e) =>
                  onCommitTemplate((prev) => ({
                    ...prev,
                    metadata: { ...prev.metadata, description: e.target.value },
                  }))
                }
                className="w-full px-2 py-1 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
              />
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">Chủ đề / Nhóm</span>
                <select
                  value={String(template.metadata.category)}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      metadata: {
                        ...prev.metadata,
                        category: e.target.value as MotionTitleCategory,
                      },
                    }))
                  }
                  className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                >
                  {ALL_MOTION_TITLE_CATEGORIES.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.shortLabel}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">Trạng thái xuất bản</span>
                <select
                  value={String(template.metadata.status)}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      metadata: {
                        ...prev.metadata,
                        status: e.target.value as MotionTemplateStatus,
                      },
                    }))
                  }
                  className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                >
                  {ADMIN_STATUS_OPTIONS.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Nhịp Opening (Rhythm)</span>
              <select
                value={template.metadata.rhythmPreset ?? 'rhythmic'}
                onChange={(e) =>
                  onCommitTemplate((prev) => ({
                    ...prev,
                    metadata: {
                      ...prev.metadata,
                      rhythmPreset: e.target.value as OpeningTitleRhythm,
                    },
                  }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
              >
                {RHYTHM_OPTIONS.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>

            {/* 1-Click Font Pairing Presets */}
            <div className="space-y-1.5">
              <span className="text-[10.5px] text-[#9CA3AF] block">
                Áp nhanh Cặp Font Chuẩn Việt (8 cặp)
              </span>
              <div className="grid grid-cols-2 gap-1">
                {FONT_PAIRING_PRESETS.map((pair) => {
                  const active =
                    template.metadata.fontPairing?.primaryFont === pair.primaryFont &&
                    template.metadata.fontPairing?.secondaryFont === pair.secondaryFont;
                  return (
                    <button
                      key={pair.id}
                      type="button"
                      title={pair.description}
                      onClick={() =>
                        onCommitTemplate((prev) => {
                          let firstTextDone = false;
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
                              const isPrimary = !firstTextDone || l.properties.textStyle.fontSize >= 44;
                              if (!firstTextDone) firstTextDone = true;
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
                      className={`px-2 py-1.5 rounded border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#F4DDA8]'
                          : 'bg-[#0B0C0E] border-white/10 text-[#CBD5E1] hover:border-white/25'
                      }`}
                    >
                      <div className="text-[10px] font-semibold truncate">{pair.themeLabel}</div>
                      <div className="text-[9.5px] text-[#94A3B8] truncate">{pair.label}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Governance Capabilities */}
            <div className="space-y-1.5 pt-1">
              <span className="text-[10.5px] text-[#9CA3AF] block">Quyền tùy biến chung cho User</span>
              <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
                <span>Cho phép User nhập tỷ lệ Custom (W×H)</span>
                <input
                  type="checkbox"
                  checked={template.metadata.allowCustomAspectRatio !== false}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      metadata: { ...prev.metadata, allowCustomAspectRatio: e.target.checked },
                    }))
                  }
                  className="accent-[#D4A359]"
                />
              </label>
              <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
                <span>Cho phép User đổi nền (Background)</span>
                <input
                  type="checkbox"
                  checked={template.metadata.allowBackgroundChange !== false}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      metadata: { ...prev.metadata, allowBackgroundChange: e.target.checked },
                      lockedProperties: {
                        ...prev.lockedProperties,
                        background: !e.target.checked,
                      },
                    }))
                  }
                  className="accent-[#D4A359]"
                />
              </label>
              <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
                <span>Khóa Font toàn cục</span>
                <input
                  type="checkbox"
                  checked={Boolean(template.lockedProperties?.fontFamily)}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      lockedProperties: {
                        ...prev.lockedProperties,
                        fontFamily: e.target.checked,
                      },
                    }))
                  }
                  className="accent-[#D4A359]"
                />
              </label>
              <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
                <span>Khóa vị trí X/Y (Layout)</span>
                <input
                  type="checkbox"
                  checked={Boolean(template.lockedProperties?.position)}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      lockedProperties: {
                        ...prev.lockedProperties,
                        position: e.target.checked,
                      },
                    }))
                  }
                  className="accent-[#D4A359]"
                />
              </label>
            </div>

            {/* Slot Structure & Batch Governance */}
            <div className="space-y-2.5 pt-2.5 border-t border-white/10">
              <div className="text-[11px] font-bold text-[#D4A359]">
                Cấu trúc Slot & Phân quyền Batch
              </div>

              <label className="flex items-center justify-between text-[11px] text-[#CBD5E1] cursor-pointer">
                <span>Cho phép dùng trong Batch / Resource Mixer</span>
                <input
                  type="checkbox"
                  checked={template.batchGovernance?.allowInBatch !== false}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      batchGovernance: {
                        version: prev.batchGovernance?.version ?? prev.metadata.version ?? 1,
                        allowInBatch: e.target.checked,
                      },
                    }))
                  }
                  className="accent-[#D4A359]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10px] text-[#9CA3AF]">Chế độ mặc định</span>
                  <select
                    value={template.displayModeConfig?.defaultMode ?? 'overlay'}
                    onChange={(e) => {
                      const nextMode = e.target.value as BatchDisplayMode;
                      onCommitTemplate((prev) => {
                        const prevAllowed = prev.displayModeConfig?.allowedModes ?? ['overlay', 'insert'];
                        const allowed = prevAllowed.includes(nextMode)
                          ? prevAllowed
                          : [...prevAllowed, nextMode];
                        return {
                          ...prev,
                          displayModeConfig: {
                            supportsAlpha: prev.displayModeConfig?.supportsAlpha ?? true,
                            defaultMode: nextMode,
                            allowedModes: allowed,
                          },
                        };
                      });
                    }}
                    className="w-full h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                  >
                    <option value="overlay">Phủ lên video (Overlay)</option>
                    <option value="insert">Chèn thành cảnh (Insert)</option>
                  </select>
                </label>

                <label className="flex items-end pb-1 gap-1.5 text-[11px] text-[#CBD5E1] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={template.displayModeConfig?.supportsAlpha !== false}
                    onChange={(e) =>
                      onCommitTemplate((prev) => ({
                        ...prev,
                        displayModeConfig: {
                          defaultMode: prev.displayModeConfig?.defaultMode ?? 'overlay',
                          allowedModes: prev.displayModeConfig?.allowedModes ?? ['overlay', 'insert'],
                          supportsAlpha: e.target.checked,
                        },
                      }))
                    }
                    className="accent-[#D4A359]"
                  />
                  <span>Hỗ trợ nền trong suốt (Alpha)</span>
                </label>
              </div>

              <div className="flex items-center gap-3 text-[10.5px] text-[#CBD5E1]">
                <span className="text-[#9CA3AF]">Cho phép chế độ:</span>
                {(['overlay', 'insert'] as const).map((m) => {
                  const allowed = template.displayModeConfig?.allowedModes ?? ['overlay', 'insert'];
                  const checked = allowed.includes(m);
                  return (
                    <label key={m} className="flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          onCommitTemplate((prev) => {
                            const cur = prev.displayModeConfig?.allowedModes ?? ['overlay', 'insert'];
                            let next = e.target.checked
                              ? Array.from(new Set([...cur, m]))
                              : cur.filter((x) => x !== m);
                            if (next.length === 0) next = [m];
                            const defMode = next.includes(prev.displayModeConfig?.defaultMode ?? 'overlay')
                              ? (prev.displayModeConfig?.defaultMode ?? next[0])
                              : next[0];
                            return {
                              ...prev,
                              displayModeConfig: {
                                supportsAlpha: prev.displayModeConfig?.supportsAlpha ?? true,
                                defaultMode: defMode,
                                allowedModes: next,
                              },
                            };
                          })
                        }
                        className="accent-[#D4A359]"
                      />
                      <span>{m === 'overlay' ? 'Overlay' : 'Insert'}</span>
                    </label>
                  );
                })}
              </div>

              <div className="space-y-1 pt-1">
                <span className="text-[10.5px] text-[#9CA3AF] block">Quyền chỉnh sửa trong Batch</span>
                <div className="grid grid-cols-2 gap-1 text-[10.5px] text-[#CBD5E1]">
                  {(
                    [
                      ['allowTextEdit', 'Đổi Text'],
                      ['allowImageReplace', 'Thay Ảnh/Logo'],
                      ['allowFontChange', 'Đổi Font'],
                      ['allowTextSizeChange', 'Đổi Cỡ chữ'],
                      ['allowColorChange', 'Đổi Màu'],
                      ['allowImageCrop', 'Crop/Zoom ảnh'],
                      ['allowPositionChange', 'Vị trí X/Y'],
                      ['allowScaleChange', 'Kích thước/Scale'],
                      ['allowOpacityChange', 'Độ mờ Opacity'],
                      ['allowDurationChange', 'Thời lượng'],
                      ['allowSpeedChange', 'Tốc độ Motion'],
                      ['allowLayerReorder', 'Thứ tự Layer'],
                      ['allowAspectRatioOverride', 'Override Tỷ lệ'],
                    ] as Array<[keyof UniversalEditablePropertiesConfig, string]>
                  ).map(([propKey, lbl]) => {
                    const ep = template.editableProperties ?? DEFAULT_EDITABLE_PROPERTIES;
                    return (
                      <label key={propKey} className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ep[propKey] !== false}
                          onChange={(e) =>
                            onCommitTemplate((prev) => ({
                              ...prev,
                              editableProperties: {
                                ...(prev.editableProperties ?? DEFAULT_EDITABLE_PROPERTIES),
                                [propKey]: e.target.checked,
                              },
                            }))
                          }
                          className="accent-[#D4A359]"
                        />
                        <span>{lbl}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              {(template.textSlots?.length ?? 0) > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-white/5">
                  <span className="text-[10.5px] font-semibold text-[#CBD5E1] block">
                    Text Slots ({template.textSlots.length})
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                    {template.textSlots.map((slot) => (
                      <div
                        key={slot.id}
                        className="p-2 rounded bg-[#14161B] border border-white/8 space-y-1.5 text-[10.5px]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={slot.label}
                            onChange={(e) =>
                              onCommitTemplate((prev) => ({
                                ...prev,
                                textSlots: prev.textSlots.map((s) =>
                                  s.id === slot.id ? { ...s, label: e.target.value } : s
                                ),
                              }))
                            }
                            className="flex-1 h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/10 text-white"
                          />
                          <input
                            type="number"
                            min={4}
                            max={500}
                            value={slot.maxLength}
                            title="Số ký tự tối đa"
                            onChange={(e) =>
                              onCommitTemplate((prev) => ({
                                ...prev,
                                textSlots: prev.textSlots.map((s) =>
                                  s.id === slot.id
                                    ? { ...s, maxLength: Math.max(4, Number(e.target.value) || 40) }
                                    : s
                                ),
                              }))
                            }
                            className="w-14 h-6 px-1 rounded bg-[#0B0C0E] border border-white/10 font-mono text-white text-right"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2 text-[10px] text-[#9CA3AF]">
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.editable}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  textSlots: prev.textSlots.map((s) =>
                                    s.id === slot.id ? { ...s, editable: e.target.checked } : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Cho sửa</span>
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.allowFontEdit}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  textSlots: prev.textSlots.map((s) =>
                                    s.id === slot.id ? { ...s, allowFontEdit: e.target.checked } : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Font</span>
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.allowColorEdit}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  textSlots: prev.textSlots.map((s) =>
                                    s.id === slot.id ? { ...s, allowColorEdit: e.target.checked } : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Màu</span>
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.allowSizeEdit}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  textSlots: prev.textSlots.map((s) =>
                                    s.id === slot.id ? { ...s, allowSizeEdit: e.target.checked } : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Cỡ chữ</span>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {(template.imageSlots?.length ?? 0) > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-white/5">
                  <span className="text-[10.5px] font-semibold text-[#CBD5E1] block">
                    Image Slots ({template.imageSlots.length})
                  </span>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-0.5">
                    {template.imageSlots.map((slot) => (
                      <div
                        key={slot.id}
                        className="p-2 rounded bg-[#14161B] border border-white/8 space-y-1.5 text-[10.5px]"
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <input
                            type="text"
                            value={slot.label}
                            onChange={(e) =>
                              onCommitTemplate((prev) => ({
                                ...prev,
                                imageSlots: prev.imageSlots.map((s) =>
                                  s.id === slot.id ? { ...s, label: e.target.value } : s
                                ),
                              }))
                            }
                            className="flex-1 h-6 px-1.5 rounded bg-[#0B0C0E] border border-white/10 text-white"
                          />
                          <select
                            value={slot.fitMode}
                            onChange={(e) =>
                              onCommitTemplate((prev) => ({
                                ...prev,
                                imageSlots: prev.imageSlots.map((s) =>
                                  s.id === slot.id
                                    ? { ...s, fitMode: e.target.value as SlotImageFitMode }
                                    : s
                                ),
                              }))
                            }
                            className="h-6 px-1 rounded bg-[#0B0C0E] border border-white/10 text-white text-[10px]"
                          >
                            <option value="cover">Cover</option>
                            <option value="contain">Contain</option>
                            <option value="fit">Fit</option>
                          </select>
                        </div>
                        <div className="flex flex-wrap gap-2 text-[10px] text-[#9CA3AF]">
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.required}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  imageSlots: prev.imageSlots.map((s) =>
                                    s.id === slot.id ? { ...s, required: e.target.checked } : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Bắt buộc</span>
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.allowUpload}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  imageSlots: prev.imageSlots.map((s) =>
                                    s.id === slot.id ? { ...s, allowUpload: e.target.checked } : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Upload</span>
                          </label>
                          <label className="flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={slot.allowLibraryPick}
                              onChange={(e) =>
                                onCommitTemplate((prev) => ({
                                  ...prev,
                                  imageSlots: prev.imageSlots.map((s) =>
                                    s.id === slot.id
                                      ? { ...s, allowLibraryPick: e.target.checked }
                                      : s
                                  ),
                                }))
                              }
                              className="accent-[#D4A359]"
                            />
                            <span>Thư viện</span>
                          </label>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 3. CONTEXTUAL LAYER INSPECTOR
  const box = getLayerCenterAndSize(primaryLayer, aspectRatio);
  const style = primaryLayer.properties.style;
  const textStyle = primaryLayer.properties.textStyle;
  const anim = primaryLayer.animation;
  const rule = primaryLayer.customizationRule;
  const layerLocked = primaryLayer.locked;
  const ruleBlocked = !isAdmin && (layerLocked || rule?.locked || rule?.editable === false);
  const allowTextEdit = isAdmin || (!ruleBlocked && rule?.allowTextEdit !== false);
  const allowFontEdit =
    isAdmin || (!ruleBlocked && !template.lockedProperties?.fontFamily && rule?.allowFontEdit !== false);
  const allowColorEdit =
    isAdmin || (!ruleBlocked && !template.lockedProperties?.colors && rule?.allowColorEdit !== false);
  const canEditReposition =
    isAdmin || (!ruleBlocked && !template.lockedProperties?.position && rule?.allowReposition !== false);
  const canEditResize =
    isAdmin || (!ruleBlocked && !template.lockedProperties?.size && rule?.allowResize !== false);
  const canEditTransform = canEditReposition || canEditResize;
  const canEditColor = allowColorEdit;
  const canEditFont = allowFontEdit;
  const canEditAnim =
    isAdmin || (!ruleBlocked && !template.lockedProperties?.animation && rule?.allowAnimationPreset !== false);
  const minFs = !isAdmin && rule?.minFontSize ? rule.minFontSize : 12;
  const maxFs = !isAdmin && rule?.maxFontSize ? rule.maxFontSize : 200;
  const restrictedFonts = !isAdmin && rule?.allowedFonts && rule.allowedFonts.length > 0 ? rule.allowedFonts : null;
  const restrictedColors = !isAdmin && rule?.allowedColors && rule.allowedColors.length > 0 ? rule.allowedColors : null;

  return (
    <div ref={scrollContainerRef} className="h-full overflow-y-auto p-3.5 space-y-4 text-xs">
      <input
        ref={imageUploadRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleUploadImage}
      />

      {/* Layer Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
        <div className="min-w-0">
          <div className="text-[11px] text-[#D4A359] font-semibold uppercase tracking-wide">
            {primaryLayer.type}
          </div>
          <input
            type="text"
            disabled={!isAdmin && ruleBlocked}
            value={primaryLayer.name}
            onChange={(e) =>
              updateLayer(primaryLayer.id, (l) => ({ ...l, name: e.target.value }))
            }
            className="w-full bg-transparent text-sm font-bold text-white focus:outline-none focus:border-b focus:border-[#D4A359] mt-0.5 disabled:opacity-60"
          />
        </div>
        {isAdmin && (
          <button
            type="button"
            onClick={() =>
              updateLayer(primaryLayer.id, (l) => ({ ...l, locked: !l.locked }))
            }
            title={layerLocked ? 'Mở khóa layer' : 'Khóa layer'}
            className={`w-8 h-8 rounded-lg flex items-center justify-center cursor-pointer ${
              layerLocked
                ? 'bg-amber-500/20 text-amber-300'
                : 'bg-white/[0.06] text-[#9CA3AF] hover:text-white'
            }`}
          >
            {layerLocked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
          </button>
        )}
      </div>

      {!isAdmin && ruleBlocked && (
        <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-200 flex items-center gap-2">
          <Lock className="w-3.5 h-3.5 shrink-0 text-amber-300" />
          <span>Layer này được Admin khóa bảo vệ cấu trúc và không cho phép chỉnh sửa.</span>
        </div>
      )}

      {/* GROUP CONTROLS */}
      {primaryLayer.type === 'group' && (
        <div className="space-y-2.5">
          <div className="text-[11px] text-[#9CA3AF]">
            Nhóm gồm {(primaryLayer.childrenIds ?? []).length} layer con.
          </div>
          <button
            type="button"
            onClick={onUngroupSelected}
            className="w-full h-8 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Ungroup className="w-3.5 h-3.5" /> Tách nhóm (Ungroup)
          </button>
        </div>
      )}

      {/* TEXT LAYER CONTEXTUAL FIELDS */}
      {primaryLayer.type === 'text' && textStyle && (
        <div className="space-y-3">
          {!isAdmin && rule?.presetOptions && rule.presetOptions.length > 0 && (
            <div className="space-y-1">
              <span className="block text-[11px] font-semibold text-[#D4A359]">
                Gợi ý nội dung nhanh
              </span>
              <div className="flex flex-wrap gap-1">
                {rule.presetOptions.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={!allowTextEdit}
                    onClick={() => {
                      if (textStyle.fieldKey) {
                        onChangeUserField(textStyle.fieldKey, opt.value, 'text');
                      }
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          textStyle: l.properties.textStyle
                            ? { ...l.properties.textStyle, text: opt.value }
                            : undefined,
                        },
                      }));
                    }}
                    className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 hover:border-[#D4A359] text-[10.5px] text-[#E2E8F0] cursor-pointer"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <span className="block text-[11px] font-semibold text-[#9CA3AF]">Nội dung chữ</span>
            <textarea
              rows={2}
              disabled={!allowTextEdit}
              value={
                (textStyle.fieldKey ? userValues[textStyle.fieldKey] : undefined) ??
                textStyle.text
              }
              onChange={(e) => {
                const nextText = e.target.value;
                if (textStyle.fieldKey) {
                  onChangeUserField(textStyle.fieldKey, nextText, 'text');
                }
                updateLayer(primaryLayer.id, (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    textStyle: l.properties.textStyle
                      ? { ...l.properties.textStyle, text: nextText }
                      : undefined,
                  },
                }));
              }}
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/12 text-white focus:outline-none focus:border-[#D4A359] disabled:opacity-45"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <span className="block text-[11px] text-[#9CA3AF]">Font chữ</span>
              <select
                disabled={!canEditFont}
                value={textStyle.fontFamily}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    properties: {
                      ...l.properties,
                      textStyle: l.properties.textStyle
                        ? { ...l.properties.textStyle, fontFamily: e.target.value }
                        : undefined,
                    },
                  }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px] disabled:opacity-45"
              >
                {restrictedFonts ? (
                  restrictedFonts.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))
                ) : (
                  <>
                    {fontGroups.map((grp) => (
                      <optgroup key={grp.cls} label={grp.label}>
                        {grp.fonts.map((f) => (
                          <option key={f.family} value={f.family}>
                            {f.family}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                    {extraAvailableFonts.length > 0 && (
                      <optgroup label="Font thương hiệu khác">
                        {extraAvailableFonts.map((f) => (
                          <option key={f} value={f}>
                            {f}
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </>
                )}
              </select>
            </div>
            <div className="space-y-1">
              <span className="block text-[11px] text-[#9CA3AF]">Độ đậm (Weight)</span>
              <select
                disabled={!canEditFont}
                value={textStyle.fontWeight}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    properties: {
                      ...l.properties,
                      textStyle: l.properties.textStyle
                        ? {
                            ...l.properties.textStyle,
                            fontWeight: e.target.value as NonNullable<
                              UniversalLayerRecord['properties']['textStyle']
                            >['fontWeight'],
                          }
                        : undefined,
                    },
                  }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px] disabled:opacity-45"
              >
                {(['400', '500', '600', '700', '800', '900'] as const).map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {renderNumberAndSlider('Cỡ chữ', textStyle.fontSize, minFs, maxFs, 1, 'px', (v, trans) => {
            const clampedFs = Math.max(minFs, Math.min(maxFs, v));
            updateLayer(
              primaryLayer.id,
              (l) => ({
                ...l,
                properties: {
                  ...l.properties,
                  textStyle: l.properties.textStyle
                    ? { ...l.properties.textStyle, fontSize: clampedFs }
                    : undefined,
                },
              }),
              trans
            );
          })}

          {renderNumberAndSlider(
            'Giãn chữ (Tracking)',
            textStyle.letterSpacingPx,
            -6,
            32,
            0.5,
            'px',
            (v, trans) =>
              updateLayer(
                primaryLayer.id,
                (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    textStyle: l.properties.textStyle
                      ? { ...l.properties.textStyle, letterSpacingPx: v }
                      : undefined,
                  },
                }),
                trans
              )
          )}

          {renderNumberAndSlider('Chiều cao dòng', textStyle.lineHeight, 0.85, 2.2, 0.05, 'x', (v, trans) =>
            updateLayer(
              primaryLayer.id,
              (l) => ({
                ...l,
                properties: {
                  ...l.properties,
                  textStyle: l.properties.textStyle
                    ? { ...l.properties.textStyle, lineHeight: Math.max(0.8, v) }
                    : undefined,
                },
              }),
              trans
            )
          )}

          <div className="space-y-1">
            <span className="block text-[11px] text-[#9CA3AF]">Căn lề chữ</span>
            <div className="grid grid-cols-3 gap-1">
              {(['left', 'center', 'right'] as const).map((al) => (
                <button
                  key={al}
                  type="button"
                  disabled={!allowTextEdit && !isAdmin}
                  onClick={() =>
                    updateLayer(primaryLayer.id, (l) => ({
                      ...l,
                      properties: {
                        ...l.properties,
                        textStyle: l.properties.textStyle
                          ? { ...l.properties.textStyle, textAlign: al }
                          : undefined,
                      },
                    }))
                  }
                  className={`h-7 rounded text-[11px] font-medium cursor-pointer ${
                    textStyle.textAlign === al
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#0B0C0E] border border-white/10 text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  {al === 'left' ? 'Trái' : al === 'center' ? 'Giữa' : 'Phải'}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* LINE & SVG PATH CONTEXTUAL FIELDS */}
      {(primaryLayer.type === 'line' || primaryLayer.type === 'svg_path') && (
        <div className="space-y-3 pt-1">
          {primaryLayer.type === 'svg_path' && (
            <div className="space-y-1.5">
              <span className="block text-[11px] text-[#9CA3AF]">Đường Path (SVG)</span>
              <input
                type="text"
                value={style.pathData || ''}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    properties: {
                      ...l.properties,
                      style: { ...l.properties.style, pathData: e.target.value },
                    },
                  }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono text-[10.5px] text-white"
              />
              <div className="grid grid-cols-2 gap-1">
                {SVG_PATH_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          style: { ...l.properties.style, pathData: p.d },
                        },
                      }))
                    }
                    className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/10 hover:border-[#D4A359] text-[10px] text-[#CBD5E1] truncate cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {renderNumberAndSlider('Độ dày nét', style.strokeWidth ?? 3, 0, 24, 0.5, 'px', (v, trans) =>
            updateLayer(
              primaryLayer.id,
              (l) => ({
                ...l,
                properties: {
                  ...l.properties,
                  style: { ...l.properties.style, strokeWidth: v },
                },
              }),
              trans
            )
          )}

          {renderNumberAndSlider(
            'Trim Path End',
            Math.round((style.trimEnd ?? 1) * 100),
            0,
            100,
            1,
            '%',
            (v, trans) =>
              updateLayer(
                primaryLayer.id,
                (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    style: { ...l.properties.style, trimEnd: v / 100 },
                  },
                }),
                trans
              )
          )}
        </div>
      )}

      {/* IMAGE / LOGO CONTEXTUAL FIELDS */}
      {(primaryLayer.type === 'image' || primaryLayer.type === 'logo') && (
        <div className="space-y-3 pt-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                activeUploadTargetRef.current = {
                  layerId: primaryLayer.id,
                  fieldKey: style.imageFieldKey,
                };
                imageUploadRef.current?.click();
              }}
              className="flex-1 h-8 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ImagePlus className="w-3.5 h-3.5" /> Đổi ảnh / Logo
            </button>
            <select
              value={style.imageFit ?? 'contain'}
              onChange={(e) =>
                updateLayer(primaryLayer.id, (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    style: {
                      ...l.properties.style,
                      imageFit: e.target.value as 'contain' | 'cover',
                    },
                  },
                }))
              }
              className="h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
            >
              <option value="contain">Contain</option>
              <option value="cover">Cover</option>
            </select>
          </div>

          {renderNumberAndSlider(
            'Crop Zoom',
            style.imageCrop?.zoom ?? 1,
            1,
            3,
            0.05,
            'x',
            (v, trans) =>
              updateLayer(
                primaryLayer.id,
                (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    style: {
                      ...l.properties.style,
                      imageCrop: { ...l.properties.style.imageCrop, zoom: v },
                    },
                  },
                }),
                trans
              )
          )}
        </div>
      )}

      {/* COLOR, FILL, STROKE, RADIUS, OPACITY */}
      {primaryLayer.type !== 'group' && (
        <div ref={colorSectionRef} className="space-y-3 pt-2 border-t border-white/10">
          <div className="text-[11px] font-semibold text-[#9CA3AF] flex items-center gap-1.5">
            <Palette className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Màu sắc & Hiển thị</span>
          </div>

          {canEditColor && restrictedColors ? (
            <div className="space-y-1.5">
              <span className="block text-[10.5px] text-[#9CA3AF]">
                Bảng màu được Admin cho phép
              </span>
              <div className="flex flex-wrap gap-1.5">
                {restrictedColors.map((hex) => {
                  const active = (style.fill || '').toLowerCase() === hex.toLowerCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() =>
                        updateLayer(primaryLayer.id, (l) => ({
                          ...l,
                          properties: {
                            ...l.properties,
                            style: { ...l.properties.style, fill: hex },
                          },
                        }))
                      }
                      style={{ backgroundColor: hex }}
                      title={hex}
                      className={`w-7 h-7 rounded border cursor-pointer ${
                        active ? 'border-white ring-2 ring-[#D4A359]' : 'border-white/25'
                      }`}
                    />
                  );
                })}
              </div>
            </div>
          ) : canEditColor ? (
            <div className="grid grid-cols-2 gap-2">
              {primaryLayer.type !== 'line' && (
                <div className="space-y-1">
                  <span className="block text-[10.5px] text-[#9CA3AF]">
                    {primaryLayer.type === 'text' ? 'Màu chữ' : 'Màu nền (Fill)'}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="color"
                      value={
                        (style.fill && style.fill.startsWith('#') && style.fill.length === 7
                          ? style.fill
                          : '#D4A359')
                      }
                      onChange={(e) =>
                        updateLayer(primaryLayer.id, (l) => ({
                          ...l,
                          properties: {
                            ...l.properties,
                            style: { ...l.properties.style, fill: e.target.value },
                          },
                        }))
                      }
                      className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                    />
                    <input
                      type="text"
                      value={style.fill || '#D4A359'}
                      onChange={(e) =>
                        updateLayer(primaryLayer.id, (l) => ({
                          ...l,
                          properties: {
                            ...l.properties,
                            style: { ...l.properties.style, fill: e.target.value },
                          },
                        }))
                      }
                      className="w-full h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/10 font-mono text-[10.5px] text-white"
                    />
                  </div>
                </div>
              )}

              <div className="space-y-1">
                <span className="block text-[10.5px] text-[#9CA3AF]">Viền (Stroke)</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    value={
                      style.strokeColor &&
                      style.strokeColor.startsWith('#') &&
                      style.strokeColor.length === 7
                        ? style.strokeColor
                        : '#FFFFFF'
                    }
                    onChange={(e) =>
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          style: { ...l.properties.style, strokeColor: e.target.value },
                        },
                      }))
                    }
                    className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                  />
                  <input
                    type="number"
                    min={0}
                    max={30}
                    step={0.5}
                    value={style.strokeWidth ?? 0}
                    onChange={(e) =>
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          style: { ...l.properties.style, strokeWidth: Number(e.target.value) || 0 },
                        },
                      }))
                    }
                    className="w-full h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/10 font-mono tabular-nums text-[10.5px] text-white"
                  />
                </div>
              </div>
            </div>
          ) : null}

          {(primaryLayer.type === 'rect' || primaryLayer.type === 'image' || primaryLayer.type === 'logo') &&
            renderNumberAndSlider('Bo góc (Radius)', style.borderRadius ?? 0, 0, 80, 1, 'px', (v, trans) =>
              updateLayer(
                primaryLayer.id,
                (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    style: { ...l.properties.style, borderRadius: v },
                  },
                }),
                trans
              )
            )}

          {renderNumberAndSlider(
            'Độ mờ (Opacity)',
            Math.round((style.opacity ?? 1) * 100),
            0,
            100,
            1,
            '%',
            (v, trans) =>
              updateLayer(
                primaryLayer.id,
                (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    style: { ...l.properties.style, opacity: Math.max(0, Math.min(1, v / 100)) },
                  },
                }),
                trans
              )
          )}
        </div>
      )}

      {/* TRANSFORM (Position, Size, Rotation) */}
      <div className="space-y-2.5 pt-2 border-t border-white/10">
        <div className="text-[11px] font-semibold text-[#9CA3AF] flex items-center gap-1.5">
          <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Vị trí & Kích thước</span>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-[10.5px] text-[#9CA3AF]">X (%)</span>
            <input
              type="number"
              disabled={!canEditReposition}
              step={0.5}
              value={Number(box.x.toFixed(1))}
              onChange={(e) =>
                updateLayer(primaryLayer.id, (l) =>
                  patchLayerTransformForAspect(l, aspectRatio, { x: Number(e.target.value) || 0 })
                )
              }
              className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono tabular-nums text-[11px] text-white disabled:opacity-45"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10.5px] text-[#9CA3AF]">Y (%)</span>
            <input
              type="number"
              disabled={!canEditReposition}
              step={0.5}
              value={Number(box.y.toFixed(1))}
              onChange={(e) =>
                updateLayer(primaryLayer.id, (l) =>
                  patchLayerTransformForAspect(l, aspectRatio, { y: Number(e.target.value) || 0 })
                )
              }
              className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono tabular-nums text-[11px] text-white disabled:opacity-45"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10.5px] text-[#9CA3AF]">Rộng (%)</span>
            <input
              type="number"
              disabled={!canEditResize}
              min={1}
              max={100}
              step={0.5}
              value={Number(box.width.toFixed(1))}
              onChange={(e) =>
                updateLayer(primaryLayer.id, (l) =>
                  patchLayerTransformForAspect(l, aspectRatio, { width: Number(e.target.value) || 5 })
                )
              }
              className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono tabular-nums text-[11px] text-white disabled:opacity-45"
            />
          </label>
          <label className="space-y-1">
            <span className="text-[10.5px] text-[#9CA3AF]">Cao (%)</span>
            <input
              type="number"
              disabled={!canEditResize}
              min={1}
              max={100}
              step={0.5}
              value={Number(box.height.toFixed(1))}
              onChange={(e) =>
                updateLayer(primaryLayer.id, (l) =>
                  patchLayerTransformForAspect(l, aspectRatio, { height: Number(e.target.value) || 5 })
                )
              }
              className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono tabular-nums text-[11px] text-white disabled:opacity-45"
            />
          </label>
        </div>

        {canEditTransform &&
          renderNumberAndSlider('Xoay (Rotation)', primaryLayer.properties.rotation || 0, -180, 180, 1, '°', (v, trans) =>
            updateLayer(
              primaryLayer.id,
              (l) => patchLayerTransformForAspect(l, aspectRatio, { rotation: v }),
              trans
            )
          )}
      </div>

      {/* BASIC ANIMATION SECTION */}
      {canEditAnim && (
        <div ref={animationSectionRef} className="space-y-2.5 pt-2 border-t border-white/10">
          <div className="text-[11px] font-semibold text-[#9CA3AF]">Animation</div>
          <div className="grid grid-cols-2 gap-2">
            <label className="space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Kỹ thuật chính</span>
              <select
                value={anim.technique}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    animation: { ...l.animation, technique: e.target.value as MotionTechnique },
                  }))
                }
                className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
              >
                {TECHNIQUES.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Chuyển động giữ</span>
              <select
                value={anim.holdMotion ?? 'none'}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    animation: { ...l.animation, holdMotion: e.target.value as MotionHoldEffect },
                  }))
                }
                className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
              >
                {HOLD_EFFECTS.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
      )}

      {/* COLLAPSED ADVANCED SETTINGS ACCORDION */}
      <div className="pt-2 border-t border-white/10">
        <button
          type="button"
          onClick={() => setAdvancedOpen((o) => !o)}
          className="w-full py-1.5 flex items-center justify-between text-[11px] font-semibold text-[#CBD5E1] hover:text-white cursor-pointer"
        >
          <span>Cài đặt nâng cao (Mask, Shadow, Gradient, Easing)</span>
          {advancedOpen ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#D4A359]" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#9CA3AF]" />
          )}
        </button>

        {advancedOpen && (
          <div className="mt-2.5 space-y-3 pt-2 border-t border-white/5">
            {(primaryLayer.type === 'shape' || primaryLayer.type === 'decorative') && (
              <label className="block space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">Hình dạng Shape</span>
                <select
                  value={style.shapePreset ?? 'hexagon'}
                  onChange={(e) =>
                    updateLayer(primaryLayer.id, (l) => ({
                      ...l,
                      properties: {
                        ...l.properties,
                        style: {
                          ...l.properties.style,
                          shapePreset: e.target.value as MotionShapePreset,
                        },
                      },
                    }))
                  }
                  className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                >
                  {SHAPE_PRESETS.map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <label className="block space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Mask Reveal Mode</span>
              <select
                value={anim.maskMode ?? 'none'}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    animation: { ...l.animation, maskMode: e.target.value as MotionMaskMode },
                  }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
              >
                {MASK_MODES.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">In Easing</span>
                <select
                  value={anim.inEasing}
                  onChange={(e) =>
                    updateLayer(primaryLayer.id, (l) => ({
                      ...l,
                      animation: { ...l.animation, inEasing: e.target.value as MotionEasingType },
                    }))
                  }
                  className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                >
                  {EASINGS.map((es) => (
                    <option key={es} value={es}>
                      {es}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">Out Easing</span>
                <select
                  value={anim.outEasing}
                  onChange={(e) =>
                    updateLayer(primaryLayer.id, (l) => ({
                      ...l,
                      animation: { ...l.animation, outEasing: e.target.value as MotionEasingType },
                    }))
                  }
                  className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                >
                  {EASINGS.map((es) => (
                    <option key={es} value={es}>
                      {es}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {primaryLayer.type === 'text' && textStyle && (
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[#9CA3AF]">Stagger chữ</span>
                  <select
                    value={textStyle.staggerMode ?? 'none'}
                    onChange={(e) =>
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          textStyle: l.properties.textStyle
                            ? {
                                ...l.properties.textStyle,
                                staggerMode: e.target.value as 'none' | 'char' | 'word' | 'line',
                              }
                            : undefined,
                        },
                      }))
                    }
                    className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                  >
                    <option value="none">Không stagger</option>
                    <option value="char">Từng ký tự</option>
                    <option value="word">Từng từ</option>
                    <option value="line">Từng dòng</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[10.5px] text-[#9CA3AF]">Biến đổi chữ</span>
                  <select
                    value={textStyle.textTransform ?? 'none'}
                    onChange={(e) =>
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          textStyle: l.properties.textStyle
                            ? {
                                ...l.properties.textStyle,
                                textTransform: e.target.value as 'none' | 'uppercase' | 'lowercase',
                              }
                            : undefined,
                        },
                      }))
                    }
                    className="w-full h-8 px-1.5 rounded bg-[#0B0C0E] border border-white/12 text-white text-[11px]"
                  >
                    <option value="none">Giữ nguyên</option>
                    <option value="uppercase">IN HOA</option>
                    <option value="lowercase">chữ thường</option>
                  </select>
                </label>
              </div>
            )}

            <label className="flex items-center justify-between gap-2 py-1 cursor-pointer">
              <span className="text-[11px] text-[#CBD5E1]">Hiệu ứng Light Sweep lướt sáng</span>
              <input
                type="checkbox"
                checked={Boolean(style.lightSweep?.enabled)}
                onChange={(e) =>
                  updateLayer(primaryLayer.id, (l) => ({
                    ...l,
                    properties: {
                      ...l.properties,
                      style: {
                        ...l.properties.style,
                        lightSweep: {
                          ...(l.properties.style.lightSweep ?? {
                            angleDeg: 28,
                            widthPct: 26,
                            opacity: 0.45,
                            color: '#FFFFFF',
                          }),
                          enabled: e.target.checked,
                        },
                      },
                    },
                  }))
                }
                className="accent-[#D4A359] w-4 h-4"
              />
            </label>

            {renderNumberAndSlider('Đổ bóng Layer (Shadow Blur)', style.shadowBlur ?? 0, 0, 40, 1, 'px', (v, trans) =>
              updateLayer(
                primaryLayer.id,
                (l) => ({
                  ...l,
                  properties: {
                    ...l.properties,
                    style: {
                      ...l.properties.style,
                      shadowBlur: v,
                      shadowColor: l.properties.style.shadowColor || 'rgba(0,0,0,0.6)',
                    },
                  },
                }),
                trans
              )
            )}

            {primaryLayer.type === 'text' && textStyle && (
              <div className="space-y-2 pt-2 border-t border-white/5">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] font-semibold text-[#CBD5E1]">
                    Text Shadow (Đổ bóng chữ)
                  </span>
                  <input
                    type="color"
                    value={
                      textStyle.textShadow?.color?.startsWith('#') &&
                      textStyle.textShadow.color.length === 7
                        ? textStyle.textShadow.color
                        : '#000000'
                    }
                    onChange={(e) =>
                      updateLayer(primaryLayer.id, (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          textStyle: l.properties.textStyle
                            ? {
                                ...l.properties.textStyle,
                                textShadow: {
                                  blur: l.properties.textStyle.textShadow?.blur ?? 12,
                                  offsetX: l.properties.textStyle.textShadow?.offsetX ?? 0,
                                  offsetY: l.properties.textStyle.textShadow?.offsetY ?? 4,
                                  color: e.target.value,
                                },
                              }
                            : undefined,
                        },
                      }))
                    }
                    className="w-6 h-6 rounded bg-transparent border border-white/15 cursor-pointer"
                  />
                </div>
                {renderNumberAndSlider(
                  'Text Shadow Blur',
                  textStyle.textShadow?.blur ?? 0,
                  0,
                  40,
                  1,
                  'px',
                  (v, trans) =>
                    updateLayer(
                      primaryLayer.id,
                      (l) => ({
                        ...l,
                        properties: {
                          ...l.properties,
                          textStyle: l.properties.textStyle
                            ? {
                                ...l.properties.textStyle,
                                textShadow: {
                                  color:
                                    l.properties.textStyle.textShadow?.color ?? 'rgba(0,0,0,0.75)',
                                  offsetX: l.properties.textStyle.textShadow?.offsetX ?? 0,
                                  offsetY: l.properties.textStyle.textShadow?.offsetY ?? 4,
                                  blur: v,
                                },
                              }
                            : undefined,
                        },
                      }),
                      trans
                    )
                )}
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Shadow X (px)</span>
                    <input
                      type="number"
                      step={1}
                      value={textStyle.textShadow?.offsetX ?? 0}
                      onChange={(e) =>
                        updateLayer(primaryLayer.id, (l) => ({
                          ...l,
                          properties: {
                            ...l.properties,
                            textStyle: l.properties.textStyle
                              ? {
                                  ...l.properties.textStyle,
                                  textShadow: {
                                    color:
                                      l.properties.textStyle.textShadow?.color ?? 'rgba(0,0,0,0.75)',
                                    blur: l.properties.textStyle.textShadow?.blur ?? 10,
                                    offsetY: l.properties.textStyle.textShadow?.offsetY ?? 4,
                                    offsetX: Number(e.target.value) || 0,
                                  },
                                }
                              : undefined,
                          },
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono tabular-nums text-[11px] text-white"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Shadow Y (px)</span>
                    <input
                      type="number"
                      step={1}
                      value={textStyle.textShadow?.offsetY ?? 4}
                      onChange={(e) =>
                        updateLayer(primaryLayer.id, (l) => ({
                          ...l,
                          properties: {
                            ...l.properties,
                            textStyle: l.properties.textStyle
                              ? {
                                  ...l.properties.textStyle,
                                  textShadow: {
                                    color:
                                      l.properties.textStyle.textShadow?.color ?? 'rgba(0,0,0,0.75)',
                                    blur: l.properties.textStyle.textShadow?.blur ?? 10,
                                    offsetX: l.properties.textStyle.textShadow?.offsetX ?? 0,
                                    offsetY: Number(e.target.value) || 0,
                                  },
                                }
                              : undefined,
                          },
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/12 font-mono tabular-nums text-[11px] text-white"
                    />
                  </label>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ADMIN ONLY: PER-LAYER CUSTOMIZATION RULE GOVERNANCE */}
      {isAdmin && (
        <div className="pt-2 border-t border-[#D4A359]/25">
          <button
            type="button"
            onClick={() => setRuleEditorOpen((o) => !o)}
            className="w-full py-1.5 flex items-center justify-between text-[11px] font-bold text-[#D4A359] cursor-pointer"
          >
            <span>Quy tắc tùy biến User (Layer Rule)</span>
            {ruleEditorOpen ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5" />
            )}
          </button>

          {ruleEditorOpen && (() => {
            const curRule: LayerCustomizationRule = rule ?? {
              editable: true,
              locked: false,
              allowTextEdit: primaryLayer.type === 'text',
              allowColorEdit: true,
              allowFontEdit: true,
              allowReposition: false,
              allowResize: false,
              allowHide: true,
              allowAnimationPreset: false,
            };
            const patchRule = (patch: Partial<LayerCustomizationRule>) =>
              updateLayer(primaryLayer.id, (l) => ({
                ...l,
                customizationRule: {
                  ...curRule,
                  ...patch,
                },
              }));
            return (
              <div className="mt-2 space-y-2.5 p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10">
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex items-center justify-between text-[10.5px] text-[#E2E8F0] cursor-pointer">
                    <span>Cho phép sửa</span>
                    <input
                      type="checkbox"
                      checked={curRule.editable}
                      onChange={(e) => patchRule({ editable: e.target.checked })}
                      className="accent-[#D4A359]"
                    />
                  </label>
                  <label className="flex items-center justify-between text-[10.5px] text-amber-300 cursor-pointer">
                    <span>Khóa Layer (Rule)</span>
                    <input
                      type="checkbox"
                      checked={curRule.locked}
                      onChange={(e) => patchRule({ locked: e.target.checked })}
                      className="accent-amber-400"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/5 text-[10.5px] text-[#CBD5E1]">
                  {(
                    [
                      ['allowTextEdit', 'Sửa chữ'],
                      ['allowFontEdit', 'Đổi Font'],
                      ['allowColorEdit', 'Đổi màu'],
                      ['allowReposition', 'Kéo X/Y'],
                      ['allowResize', 'Đổi kích thước'],
                      ['allowHide', 'Ẩn/Hiện'],
                      ['allowAnimationPreset', 'Đổi Motion'],
                    ] as const
                  ).map(([k, lbl]) => (
                    <label key={k} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={curRule[k] !== false}
                        onChange={(e) => patchRule({ [k]: e.target.checked })}
                        className="accent-[#D4A359]"
                      />
                      <span>{lbl}</span>
                    </label>
                  ))}
                </div>

                {primaryLayer.type === 'text' && (
                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/5">
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-[#9CA3AF]">Min Font (px)</span>
                      <input
                        type="number"
                        min={10}
                        max={200}
                        value={curRule.minFontSize ?? 18}
                        onChange={(e) => patchRule({ minFontSize: Number(e.target.value) || 18 })}
                        className="w-full h-7 px-1.5 rounded bg-[#14161B] border border-white/10 font-mono text-[11px] text-white"
                      />
                    </label>
                    <label className="space-y-0.5">
                      <span className="text-[10px] text-[#9CA3AF]">Max Font (px)</span>
                      <input
                        type="number"
                        min={14}
                        max={240}
                        value={curRule.maxFontSize ?? 140}
                        onChange={(e) => patchRule({ maxFontSize: Number(e.target.value) || 140 })}
                        className="w-full h-7 px-1.5 rounded bg-[#14161B] border border-white/10 font-mono text-[11px] text-white"
                      />
                    </label>
                  </div>
                )}

                {/* Speed limits */}
                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[#9CA3AF]">Min Speed (x)</span>
                    <input
                      type="number"
                      min={0.3}
                      max={3}
                      step={0.1}
                      value={curRule.minSpeed ?? 0.7}
                      onChange={(e) => patchRule({ minSpeed: Number(e.target.value) || 0.7 })}
                      className="w-full h-7 px-1.5 rounded bg-[#14161B] border border-white/10 font-mono text-[11px] text-white"
                    />
                  </label>
                  <label className="space-y-0.5">
                    <span className="text-[10px] text-[#9CA3AF]">Max Speed (x)</span>
                    <input
                      type="number"
                      min={0.5}
                      max={3}
                      step={0.1}
                      value={curRule.maxSpeed ?? 1.5}
                      onChange={(e) => patchRule({ maxSpeed: Number(e.target.value) || 1.5 })}
                      className="w-full h-7 px-1.5 rounded bg-[#14161B] border border-white/10 font-mono text-[11px] text-white"
                    />
                  </label>
                </div>

                {/* Allowed Colors */}
                <div className="space-y-1 pt-1 border-t border-white/5">
                  <span className="text-[10px] text-[#9CA3AF] block">
                    Giới hạn bảng màu (trống = tự do)
                  </span>
                  <div className="flex flex-wrap gap-1 items-center">
                    {(curRule.allowedColors ?? []).map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() =>
                          patchRule({
                            allowedColors: (curRule.allowedColors ?? []).filter((c) => c !== hex),
                          })
                        }
                        title={`Xóa màu ${hex}`}
                        style={{ backgroundColor: hex }}
                        className="w-5 h-5 rounded border border-white/30 relative cursor-pointer"
                      />
                    ))}
                    <input
                      type="color"
                      value={newAllowedColor}
                      onChange={(e) => setNewAllowedColor(e.target.value)}
                      className="w-6 h-6 bg-transparent border border-white/15 rounded cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        patchRule({
                          allowedColors: Array.from(
                            new Set([...(curRule.allowedColors ?? []), newAllowedColor])
                          ),
                        })
                      }
                      className="h-6 px-2 rounded bg-white/10 hover:bg-white/15 text-[10px] text-white cursor-pointer"
                    >
                      + Màu
                    </button>
                  </div>
                </div>

                {/* Allowed Fonts for Text */}
                {primaryLayer.type === 'text' && (
                  <div className="space-y-1 pt-1 border-t border-white/5">
                    <span className="text-[10px] text-[#9CA3AF] block">
                      Giới hạn Font cho phép ({curRule.allowedFonts?.length ?? 0} chọn · trống = mọi font)
                    </span>
                    <div className="max-h-24 overflow-y-auto grid grid-cols-2 gap-1">
                      {CURATED_OPENING_FONTS.map((f) => {
                        const checked = (curRule.allowedFonts ?? []).includes(f.family);
                        return (
                          <label
                            key={f.family}
                            className="flex items-center gap-1 text-[10px] text-[#CBD5E1] truncate cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const cur = curRule.allowedFonts ?? [];
                                patchRule({
                                  allowedFonts: e.target.checked
                                    ? Array.from(new Set([...cur, f.family]))
                                    : cur.filter((x) => x !== f.family),
                                });
                              }}
                              className="accent-[#D4A359]"
                            />
                            <span className="truncate">{f.family}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Preset Options for Text */}
                {primaryLayer.type === 'text' && (
                  <div className="space-y-1 pt-1 border-t border-white/5">
                    <span className="text-[10px] text-[#9CA3AF] block">Preset nội dung gợi ý</span>
                    {(curRule.presetOptions ?? []).map((opt) => (
                      <div key={opt.id} className="flex items-center justify-between gap-1 text-[10px] text-[#E2E8F0]">
                        <span className="truncate">{opt.label}: {opt.value}</span>
                        <button
                          type="button"
                          onClick={() =>
                            patchRule({
                              presetOptions: (curRule.presetOptions ?? []).filter((p) => p.id !== opt.id),
                            })
                          }
                          className="text-rose-400 hover:text-rose-300 cursor-pointer"
                        >
                          Xóa
                        </button>
                      </div>
                    ))}
                    <div className="flex gap-1">
                      <input
                        type="text"
                        placeholder="Nhãn..."
                        value={newPresetLabel}
                        onChange={(e) => setNewPresetLabel(e.target.value)}
                        className="w-20 h-6 px-1.5 rounded bg-[#14161B] border border-white/10 text-[10px] text-white"
                      />
                      <input
                        type="text"
                        placeholder="Giá trị chữ..."
                        value={newPresetValue}
                        onChange={(e) => setNewPresetValue(e.target.value)}
                        className="flex-1 h-6 px-1.5 rounded bg-[#14161B] border border-white/10 text-[10px] text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          if (!newPresetLabel.trim() || !newPresetValue.trim()) return;
                          patchRule({
                            presetOptions: [
                              ...(curRule.presetOptions ?? []),
                              {
                                id: `opt_${Date.now().toString(36)}`,
                                label: newPresetLabel.trim(),
                                value: newPresetValue.trim(),
                              },
                            ],
                          });
                          setNewPresetLabel('');
                          setNewPresetValue('');
                        }}
                        className="h-6 px-2 rounded bg-[#D4A359] text-[#0B0C0E] font-bold text-[10px] cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
