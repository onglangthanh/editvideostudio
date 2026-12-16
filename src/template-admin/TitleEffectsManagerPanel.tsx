import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Code2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  Lock,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Shield,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Unlock,
  Users,
} from 'lucide-react';
import {
  TitleAnimationCategory,
  TitleAnimationConfig,
  TitleAnimationEasing,
  TitleCursorStyle,
  TitleMaskMode,
  TitleTrimPathMode,
} from '../types/studio';
import {
  AudienceScope,
  CustomTitleAnimationPreset,
  ResourceAccessRule,
  TitleAnimationCodeMode,
  TitleAnimationVisualOverride,
  TitleTemplateAccessConfig,
} from '../types/template';
import {
  StudioAccountPublic,
  repoListAccountsForAdmin,
} from '../template-studio/templateRepository';
import {
  ANIMATION_CODE_SNIPPETS,
  evaluateSafeAnimationCode,
  validateSafeAnimationCode,
} from '../utils/safeAnimationCode';
import {
  RESOURCE_SCOPE_META,
  getEffectiveTitleAnimationRule,
  normalizeTitleTemplateAccessConfig,
} from '../utils/fontAccessControl';
import { generateId } from '../utils/timecode';
import {
  TITLE_ANIMATION_CATEGORIES,
  TITLE_ANIMATION_PRESETS,
  TitleAnimationPresetInfo,
  getAllManagedTitleAnimationPresets,
  getBuiltInEquivalentScript,
  getDeletedBuiltInTitleAnimationPresets,
} from '../utils/titleAnimationEngine';
import {
  LiveTitleEffectPreview,
  getAnimationPreviewDuration,
} from '../template-studio/simple-editor/LiveTitleEffectPreview';
import { AudienceRuleEditor } from './AudienceRuleEditor';

interface TitleEffectsManagerPanelProps {
  accessConfig: TitleTemplateAccessConfig;
  onUpdateAccessConfig: (next: Partial<TitleTemplateAccessConfig>) => Promise<void>;
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

type InspectorTab = 'params' | 'permissions' | 'code';

interface EffectEditorDraft {
  id: string;
  isCustom: boolean;
  isNew: boolean;
  label: string;
  shortLabel: string;
  description: string;
  category: TitleAnimationCategory;
  enabled: boolean;
  editorKind: 'visual' | 'code';
  config: TitleAnimationConfig;
  codeMode: TitleAnimationCodeMode;
  code: string;
  createdAt: number;
}

const DEFAULT_SCRIPT_TEMPLATE = `// Biến vào: t (giây), dur, p (0..1), inP (vào 0..1), outP (ra 0..1)
// Thuộc tính ra: opacity, scale, offsetX, offsetY, rotate, skewX, blur, spacing, reveal, clip, glow
s = spring(inP)
opacity = min(1, easeOut(inP) * 1.4) * (1 - outP)
scale = 0.78 + 0.22 * s
offsetY = (1 - easeOut(inP)) * 0.035
glow = max(0, 1 - abs(inP - 0.6) * 2.2) * 0.65`;

const EASING_OPTIONS: Array<{ id: TitleAnimationEasing; label: string }> = [
  { id: 'ease_out_cubic', label: 'Ease Out Cubic (Mượt chuẩn)' },
  { id: 'ease_out_quart', label: 'Ease Out Quart (Phanh êm)' },
  { id: 'ease_out_expo', label: 'Ease Out Expo (Nhanh dứt)' },
  { id: 'ease_out_back', label: 'Ease Out Back (Vượt nhẹ AE)' },
  { id: 'spring', label: 'Spring (Lò xo đàn hồi)' },
  { id: 'ease_in_out_cubic', label: 'Ease In-Out (Đối xứng)' },
  { id: 'ease_in_cubic', label: 'Ease In (Tăng tốc)' },
  { id: 'linear', label: 'Linear (Đều tuyệt đối)' },
];

const MASK_OPTIONS: Array<{ id: TitleMaskMode; label: string }> = [
  { id: 'none', label: 'Không dùng Mask' },
  { id: 'inset_up', label: 'Mask Trượt lên (Baseline)' },
  { id: 'inset_down', label: 'Mask Trượt xuống' },
  { id: 'wipe_right', label: 'Mask Quét Trái → Phải' },
  { id: 'wipe_left', label: 'Mask Quét Phải → Trái' },
  { id: 'split_h', label: 'Mask Mở rèm ngang (Center)' },
  { id: 'split_v', label: 'Mask Mở rèm dọc' },
  { id: 'diagonal', label: 'Mask Quét chéo Broadcast' },
  { id: 'iris', label: 'Mask Vòng tròn Iris' },
];

const CURSOR_OPTIONS: Array<{ id: TitleCursorStyle; label: string }> = [
  { id: 'none', label: 'Không con trỏ' },
  { id: 'bar', label: 'Thanh đứng |' },
  { id: 'block', label: 'Khối vuông ▌' },
  { id: 'underscore', label: 'Gạch chân _' },
];

const TRIM_OPTIONS: Array<{ id: TitleTrimPathMode; label: string }> = [
  { id: 'none', label: 'Không dùng Trim Path' },
  { id: 'underline', label: 'Gạch chân chạy nét' },
  { id: 'box', label: 'Viền khung khép kín (Box)' },
  { id: 'brackets', label: 'Ngoặc hai đầu [ Text ]' },
  { id: 'top_bottom', label: 'Hai thanh đối xứng Trên/Dưới' },
];

const CATEGORY_LABELS: Record<TitleAnimationCategory, string> = {
  mask: 'Mask',
  popup: 'Popup',
  typewriter: 'Máy chữ',
  trimpath: 'Trim Path',
  motion: 'Chuyển động',
  fade: 'Mờ dần',
  custom: 'Tùy chỉnh',
};

function draftFromPreset(preset: TitleAnimationPresetInfo): EffectEditorDraft {
  return {
    id: preset.id,
    isCustom: Boolean(preset.isCustom),
    isNew: false,
    label: preset.label,
    shortLabel: preset.shortLabel,
    description: preset.description,
    category: preset.category,
    enabled: preset.enabled !== false,
    editorKind: preset.editorKind === 'code' ? 'code' : 'visual',
    config: {
      ...preset.defaultConfig,
      preset: preset.id,
    },
    codeMode: preset.codeMode ?? 'script',
    code: preset.code ?? getBuiltInEquivalentScript(preset.id),
    createdAt: Date.now(),
  };
}

interface NumberSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (val: number) => void;
}

const NumberSlider: React.FC<NumberSliderProps> = ({
  label,
  value,
  min,
  max,
  step,
  unit = '',
  onChange,
}) => (
  <label className="block space-y-1">
    <div className="flex items-center justify-between gap-2 text-[11px]">
      <span className="text-[#CBD5E1] font-medium truncate">{label}</span>
      <span className="font-mono-tabular text-[#E8C587] shrink-0">
        {Number.isInteger(step) ? value : value.toFixed(step < 0.1 ? 2 : 1)}
        {unit}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className="w-full accent-[#D4A359] cursor-pointer h-1.5 bg-[#1F2430] rounded-lg"
    />
  </label>
);

export const TitleEffectsManagerPanel: React.FC<TitleEffectsManagerPanelProps> = ({
  accessConfig,
  onUpdateAccessConfig,
  onNotify,
}) => {
  const normalizedAccess = useMemo(
    () => normalizeTitleTemplateAccessConfig(accessConfig),
    [accessConfig]
  );

  const customPresets = normalizedAccess.customTitleAnimations ?? [];
  const disabledIds = normalizedAccess.disabledTitleAnimationIds ?? [];
  const deletedIds = normalizedAccess.deletedTitleAnimationIds ?? [];
  const overridesMap = normalizedAccess.titleAnimationOverrides ?? {};

  const allPresets = useMemo(
    () => getAllManagedTitleAnimationPresets(),
    // Recompute whenever synced access config changes
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customPresets, disabledIds, deletedIds, overridesMap]
  );

  const deletedBuiltIns = useMemo(
    () => getDeletedBuiltInTitleAnimationPresets(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deletedIds]
  );

  const [accounts, setAccounts] = useState<StudioAccountPublic[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TitleAnimationCategory>('all');
  const [showDeletedDrawer, setShowDeletedDrawer] = useState(false);

  const [selectedId, setSelectedId] = useState<string>(
    () => allPresets[0]?.id ?? TITLE_ANIMATION_PRESETS[0]?.id ?? 'mask_wipe_up'
  );
  const [activeTab, setActiveTab] = useState<InspectorTab>('params');
  const [sampleText, setSampleText] = useState('THIỆN LINH PLYWOOD');
  const [backdrop, setBackdrop] = useState<'dark' | 'wood' | 'light'>('dark');
  const [isPlaying, setIsPlaying] = useState(true);
  const [scrubSec, setScrubSec] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const [draft, setDraft] = useState<EffectEditorDraft>(() => {
    const first = allPresets[0] ?? TITLE_ANIMATION_PRESETS[0];
    return draftFromPreset(first);
  });

  useEffect(() => {
    let active = true;
    repoListAccountsForAdmin()
      .then((list) => {
        if (active) setAccounts(list);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const selectedPreset = useMemo(
    () => allPresets.find((p) => p.id === selectedId) ?? allPresets[0],
    [allPresets, selectedId]
  );

  // Sync draft when switching selection (unless currently creating a brand new unsaved custom preset)
  useEffect(() => {
    if (draft.isNew) return;
    if (selectedPreset) {
      setDraft(draftFromPreset(selectedPreset));
      setScrubSec(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPreset?.id, selectedPreset?.isBuiltInOverridden, selectedPreset?.enabled]);

  const filteredPresets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allPresets.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.shortLabel.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
      );
    });
  }, [allPresets, categoryFilter, searchQuery]);

  const codeValidation = useMemo(() => {
    if (draft.editorKind !== 'code') return { valid: true as const, statementCount: 0 };
    return validateSafeAnimationCode(draft.code, draft.codeMode);
  }, [draft.editorKind, draft.code, draft.codeMode]);

  const previewConfig: TitleAnimationConfig = useMemo(() => {
    if (draft.editorKind === 'code') {
      return {
        ...draft.config,
        preset: draft.id,
        customCode: draft.code,
        customCodeMode: draft.codeMode,
      };
    }
    return {
      ...draft.config,
      preset: draft.id,
      customCode: undefined,
      customCodeMode: undefined,
      paramOverrideApplied: true,
    };
  }, [draft]);

  const previewDuration = useMemo(
    () => getAnimationPreviewDuration(previewConfig),
    [previewConfig]
  );

  const liveTelemetry = useMemo(() => {
    if (draft.editorKind !== 'code') return null;
    const t = scrubSec !== null ? scrubSec : previewDuration * 0.35;
    const ent = Math.max(0.05, draft.config.entranceDuration ?? 0.7);
    const exit = Math.max(0.05, draft.config.exitDuration ?? 0.4);
    const inP = Math.min(1, Math.max(0, t / ent));
    const outP =
      t > previewDuration - exit
        ? Math.min(1, Math.max(0, (t - (previewDuration - exit)) / exit))
        : 0;
    return evaluateSafeAnimationCode(draft.code, draft.codeMode, {
      t,
      dur: previewDuration,
      p: Math.min(1, t / previewDuration),
      inP,
      outP,
      baseOpacity: 1,
    });
  }, [draft, scrubSec, previewDuration]);

  const patchDraftConfig = (patch: Partial<TitleAnimationConfig>) => {
    setDraft((prev) => ({
      ...prev,
      config: {
        ...prev.config,
        ...patch,
      },
    }));
  };

  const handleSelectPreset = (item: TitleAnimationPresetInfo) => {
    setSelectedId(item.id);
    setDraft(draftFromPreset(item));
    setScrubSec(null);
  };

  const handleCreateVisualNew = () => {
    const newId = generateId('custom_fx');
    setDraft({
      id: newId,
      isCustom: true,
      isNew: true,
      label: 'Hiệu ứng mới Pro',
      shortLabel: 'Hiệu ứng mới',
      description: 'Hiệu ứng chữ cấu hình trực quan trong Admin Center.',
      category: 'custom',
      enabled: true,
      editorKind: 'visual',
      config: {
        preset: newId,
        startOffsetSec: 0,
        entranceDuration: 0.72,
        holdDuration: 1.8,
        exitDuration: 0.45,
        easing: 'ease_out_back',
        baseOpacity: 1,
        startScale: 0.85,
        endScale: 1,
        overshootAmount: 0.14,
        slideDistancePct: 3.5,
        slideDistanceX: 0,
        rotationDeg: 0,
        skewXDeg: 0,
        maxBlurPx: 0,
        maxLetterSpacingPx: 6,
        glowStrength: 0,
        maskMode: 'inset_up',
        maskReverseExit: true,
        useTypewriter: false,
        cursorStyle: 'none',
        cursorBlinkHz: 2.2,
        trimPathMode: 'underline',
        trimPathColor: '#D4A359',
        trimPathWidthPx: 3.5,
        trimPathPaddingPx: 10,
        trimPathRadiusPx: 6,
      },
      codeMode: 'script',
      code: DEFAULT_SCRIPT_TEMPLATE,
      createdAt: Date.now(),
    });
    setActiveTab('params');
    setScrubSec(null);
  };

  const handleDuplicateCurrent = () => {
    const newId = generateId('custom_fx');
    setDraft((prev) => ({
      ...prev,
      id: newId,
      isCustom: true,
      isNew: true,
      label: `${prev.label} (Bản sao)`,
      shortLabel: `${prev.shortLabel}*`.slice(0, 18),
      category: 'custom',
      config: {
        ...prev.config,
        preset: newId,
      },
      createdAt: Date.now(),
    }));
    setActiveTab('params');
    setScrubSec(null);
  };

  const handleSave = async () => {
    const cleanLabel = draft.label.trim();
    if (!cleanLabel) {
      onNotify('err', 'Vui lòng nhập tên hiệu ứng.');
      return;
    }
    if (draft.editorKind === 'code') {
      const check = validateSafeAnimationCode(draft.code, draft.codeMode);
      if (!check.valid) {
        onNotify('err', `Lỗi cú pháp code: ${check.error}`);
        return;
      }
    }

    setSaving(true);
    try {
      const now = Date.now();
      if (draft.isCustom) {
        const cleanCustom: CustomTitleAnimationPreset = {
          id: draft.id,
          label: cleanLabel,
          shortLabel: draft.shortLabel.trim() || cleanLabel.slice(0, 18),
          description:
            draft.description.trim() || 'Hiệu ứng chữ tùy chỉnh bởi Admin.',
          category: draft.category,
          editorKind: draft.editorKind,
          visualConfig:
            draft.editorKind === 'visual'
              ? {
                  ...draft.config,
                  preset: draft.id,
                }
              : undefined,
          codeMode: draft.codeMode,
          code: draft.editorKind === 'code' ? draft.code : '',
          entranceDuration: draft.config.entranceDuration,
          holdDuration: draft.config.holdDuration ?? 1.6,
          exitDuration: draft.config.exitDuration,
          enabled: draft.enabled,
          createdAt: draft.createdAt || now,
          updatedAt: now,
        };
        const exists = customPresets.some((p) => p.id === draft.id);
        const nextList = exists
          ? customPresets.map((p) => (p.id === draft.id ? cleanCustom : p))
          : [cleanCustom, ...customPresets];
        await onUpdateAccessConfig({ customTitleAnimations: nextList });
        setSelectedId(draft.id);
        setDraft((prev) => ({ ...prev, isNew: false }));
        onNotify('ok', `Đã lưu hiệu ứng "${cleanLabel}".`);
      } else {
        // Save visual override on top of built-in preset
        const nextOverrides: Record<string, TitleAnimationVisualOverride> = {
          ...overridesMap,
          [draft.id]: {
            label: cleanLabel,
            shortLabel: draft.shortLabel.trim() || cleanLabel.slice(0, 18),
            description: draft.description.trim(),
            category: draft.category,
            config: {
              ...draft.config,
              preset: draft.id,
            },
            updatedAt: now,
          },
        };
        await onUpdateAccessConfig({ titleAnimationOverrides: nextOverrides });
        onNotify('ok', `Đã cập nhật thông số hiệu ứng "${cleanLabel}".`);
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetBuiltInOverride = async (presetId: string) => {
    if (!overridesMap[presetId]) return;
    setSaving(true);
    try {
      const nextOverrides = { ...overridesMap };
      delete nextOverrides[presetId];
      await onUpdateAccessConfig({ titleAnimationOverrides: nextOverrides });
      const orig = TITLE_ANIMATION_PRESETS.find((p) => p.id === presetId);
      if (orig) {
        setDraft(draftFromPreset({ ...orig, isCustom: false, enabled: !disabledIds.includes(orig.id) }));
      }
      onNotify('ok', 'Đã khôi phục thông số mặc định cho hiệu ứng.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleEnabled = async (item: TitleAnimationPresetInfo) => {
    setSaving(true);
    try {
      if (item.isCustom) {
        const nextList = customPresets.map((p) =>
          p.id === item.id ? { ...p, enabled: !p.enabled, updatedAt: Date.now() } : p
        );
        await onUpdateAccessConfig({ customTitleAnimations: nextList });
      } else {
        const currentlyDisabled = disabledIds.includes(item.id);
        const nextDisabled = currentlyDisabled
          ? disabledIds.filter((id) => id !== item.id)
          : [...disabledIds, item.id];
        await onUpdateAccessConfig({ disabledTitleAnimationIds: nextDisabled });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDeletePreset = async (item: TitleAnimationPresetInfo) => {
    setSaving(true);
    try {
      const nextRules = { ...(normalizedAccess.titleAnimationAccessRules ?? {}) };
      delete nextRules[item.id];

      if (item.isCustom) {
        const nextList = customPresets.filter((p) => p.id !== item.id);
        await onUpdateAccessConfig({
          customTitleAnimations: nextList,
          titleAnimationAccessRules: nextRules,
        });
      } else {
        const nextDeleted = Array.from(new Set([...deletedIds, item.id]));
        const nextOverrides = { ...overridesMap };
        delete nextOverrides[item.id];
        await onUpdateAccessConfig({
          deletedTitleAnimationIds: nextDeleted,
          titleAnimationOverrides: nextOverrides,
          titleAnimationAccessRules: nextRules,
        });
      }

      const remaining = allPresets.filter((p) => p.id !== item.id);
      if (remaining[0]) {
        setSelectedId(remaining[0].id);
        setDraft(draftFromPreset(remaining[0]));
      }
      onNotify('ok', `Đã xóa hiệu ứng "${item.label}".`);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreBuiltIn = async (presetId: string) => {
    setSaving(true);
    try {
      const nextDeleted = deletedIds.filter((id) => id !== presetId);
      await onUpdateAccessConfig({ deletedTitleAnimationIds: nextDeleted });
      onNotify('ok', 'Đã khôi phục hiệu ứng về danh sách.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpdatePermissionRule = async (
    presetId: string,
    nextRule: ResourceAccessRule
  ) => {
    setSaving(true);
    try {
      const nextRules = {
        ...(normalizedAccess.titleAnimationAccessRules ?? {}),
        [presetId]: nextRule,
      };
      await onUpdateAccessConfig({ titleAnimationAccessRules: nextRules });
    } finally {
      setSaving(false);
    }
  };

  const handleChangeDefaultScope = async (scope: AudienceScope) => {
    setSaving(true);
    try {
      await onUpdateAccessConfig({ defaultTitleAnimationScope: scope });
    } finally {
      setSaving(false);
    }
  };

  const handleInsertSnippet = (
    snippetCode: string,
    snippetMode: TitleAnimationCodeMode = 'script'
  ) => {
    setDraft((prev) => ({
      ...prev,
      editorKind: 'code',
      codeMode: snippetMode,
      code: snippetCode,
    }));
  };

  const currentRule: ResourceAccessRule = useMemo(
    () => getEffectiveTitleAnimationRule(draft.id, normalizedAccess),
    [draft.id, normalizedAccess]
  );

  const selectedBuiltInIsOverridden = Boolean(
    !draft.isCustom && overridesMap[draft.id]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Top Toolbar */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-4 h-4 text-[#D4A359] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-[13px] font-bold text-[#F5F5F7] truncate">
              Quản lý &amp; Phân quyền Hiệu ứng Tiêu đề
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              Bảng chỉnh trực quan không cần code · Mask · Popup · Máy chữ + Con trỏ · Trim Path · Phân quyền tài khoản
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <label className="flex items-center gap-1.5 text-[11px] text-[#9CA3AF]">
            <Shield className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
            <span className="whitespace-nowrap">Mặc định:</span>
            <select
              value={normalizedAccess.defaultTitleAnimationScope ?? 'all'}
              onChange={(e) => handleChangeDefaultScope(e.target.value as AudienceScope)}
              className="min-h-[30px] px-2 rounded-lg bg-[#0B0C0E] border border-white/12 text-[11px] text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
            >
              <option value="all">Mọi người</option>
              <option value="pro">Nhóm Pro</option>
              <option value="admin_only">Chỉ Admin</option>
            </select>
          </label>

          {deletedBuiltIns.length > 0 && (
            <button
              type="button"
              onClick={() => setShowDeletedDrawer((v) => !v)}
              className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Undo2 className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>Đã xóa ({deletedBuiltIns.length})</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleCreateVisualNew}
            className="min-h-[32px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E0B36B] text-[#0B0C0E] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tạo hiệu ứng mới</span>
          </button>
        </div>
      </div>

      {/* Restore Deleted Built-in Effects Drawer */}
      {showDeletedDrawer && deletedBuiltIns.length > 0 && (
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#12151D] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <span className="text-[11.5px] text-[#CBD5E1]">
            Hiệu ứng mặc định đã xóa khỏi thư viện:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {deletedBuiltIns.map((d) => (
              <button
                key={d.id}
                type="button"
                disabled={saving}
                onClick={() => void handleRestoreBuiltIn(d.id)}
                className="min-h-[28px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
              >
                <Undo2 className="w-3 h-3 text-[#D4A359]" />
                <span>Khôi phục: {d.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
        {/* LEFT COLUMN: Catalog & Quick Status / Delete */}
        <div className="lg:col-span-5 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-white/10 bg-[#111318] flex flex-col min-h-0">
          <div className="p-3 border-b border-white/10 space-y-2 shrink-0">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm hiệu ứng (Mask, Popup, Con trỏ, Trim...)"
                className="w-full min-h-[34px] pl-8 pr-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] placeholder-[#6B7280] focus:outline-none focus:border-[#D4A359]"
              />
            </div>

            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
              <button
                type="button"
                onClick={() => setCategoryFilter('all')}
                className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap border transition-colors ${
                  categoryFilter === 'all'
                    ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                    : 'bg-[#181B22] text-[#9CA3AF] border-white/10 hover:text-[#F5F5F7]'
                }`}
              >
                Tất cả ({allPresets.length})
              </button>
              {TITLE_ANIMATION_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap border transition-colors ${
                    categoryFilter === cat.id
                      ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                      : 'bg-[#181B22] text-[#9CA3AF] border-white/10 hover:text-[#F5F5F7]'
                  }`}
                >
                  {CATEGORY_LABELS[cat.id]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.06]">
            {filteredPresets.map((item) => {
              const isSelected = !draft.isNew && selectedId === item.id;
              const isDisabled = item.enabled === false;
              const rule = getEffectiveTitleAnimationRule(item.id, normalizedAccess);
              const scopeMeta = RESOURCE_SCOPE_META[rule.scope];

              return (
                <div
                  key={item.id}
                  onClick={() => handleSelectPreset(item)}
                  className={`px-3 py-2 flex items-center gap-2.5 cursor-pointer transition-colors ${
                    isSelected
                      ? 'bg-[#1B202C] border-l-2 border-l-[#D4A359]'
                      : 'hover:bg-white/[0.03]'
                  } ${isDisabled ? 'opacity-55' : ''}`}
                >
                  <div className="w-24 shrink-0">
                    <LiveTitleEffectPreview
                      config={item.defaultConfig}
                      previewText="MẪU CHỮ"
                      size="tile"
                      isSelected={isSelected}
                    />
                  </div>

                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-[12.5px] font-semibold text-[#F5F5F7] truncate">
                        {item.label}
                      </span>
                      {item.isBuiltInOverridden && (
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-[#D4A359] shrink-0"
                          title="Đã chỉnh sửa thông số"
                        />
                      )}
                    </div>
                    <div className="text-[10.5px] text-[#9CA3AF] truncate flex items-center gap-1">
                      <span>{CATEGORY_LABELS[item.category]}</span>
                      <span>·</span>
                      <span className={scopeMeta.toneClass}>
                        {rule.scope === 'custom_users'
                          ? `${rule.allowedUsernames?.length ?? 0} user`
                          : scopeMeta.shortLabel}
                      </span>
                      {item.isCustom && (
                        <>
                          <span>·</span>
                          <span className="text-[#D4A359]">Tự tạo</span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      disabled={saving}
                      title={isDisabled ? 'Bật cho người dùng' : 'Ẩn khỏi người dùng'}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleToggleEnabled(item);
                      }}
                      className="p-1.5 rounded-md hover:bg-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] cursor-pointer"
                    >
                      {isDisabled ? (
                        <EyeOff className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      )}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      title="Xóa hiệu ứng"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeletePreset(item);
                      }}
                      className="p-1.5 rounded-md hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}

            {filteredPresets.length === 0 && (
              <div className="p-6 text-center text-xs text-[#9CA3AF] space-y-2">
                <p>Không tìm thấy hiệu ứng phù hợp.</p>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setCategoryFilter('all');
                  }}
                  className="text-[#D4A359] hover:underline font-semibold cursor-pointer"
                >
                  Xóa bộ lọc
                </button>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: Live Stage + Visual Parameter Inspector / Permissions / Optional Code */}
        <div className="lg:col-span-7 xl:col-span-8 flex flex-col min-h-0 bg-[#0B0C0E] overflow-y-auto">
          <div className="p-4 space-y-4">
            {/* Live Preview Stage */}
            <div className="rounded-xl border border-white/10 bg-[#14161B] p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-xs font-bold text-[#F5F5F7] truncate">
                    {draft.label || 'Hiệu ứng chưa đặt tên'}
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                    · {previewDuration.toFixed(2)}s
                  </span>
                  {draft.isNew && (
                    <span className="text-[11px] font-semibold text-[#D4A359] whitespace-nowrap">
                      · Chưa lưu
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <div className="flex items-center rounded-lg bg-[#0B0C0E] border border-white/10 p-0.5 text-[11px]">
                    {(['dark', 'wood', 'light'] as const).map((bg) => (
                      <button
                        key={bg}
                        type="button"
                        onClick={() => setBackdrop(bg)}
                        className={`px-2 py-0.5 rounded-md cursor-pointer transition-colors ${
                          backdrop === bg
                            ? 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                            : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {bg === 'dark' ? 'Tối' : bg === 'wood' ? 'Gỗ' : 'Sáng'}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setScrubSec(null);
                      setIsPlaying((p) => !p);
                    }}
                    className="min-h-[28px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    {isPlaying && scrubSec === null ? (
                      <>
                        <Pause className="w-3 h-3 text-[#D4A359]" />
                        <span>Tạm dừng</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3 text-[#D4A359]" />
                        <span>Phát</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <LiveTitleEffectPreview
                config={previewConfig}
                previewText={sampleText}
                size="stage"
                backdrop={backdrop}
                paused={!isPlaying || scrubSec !== null}
                overrideTimeSec={scrubSec ?? undefined}
              />

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-center">
                <input
                  type="text"
                  value={sampleText}
                  onChange={(e) => setSampleText(e.target.value)}
                  placeholder="Nhập chữ xem thử..."
                  className="sm:col-span-5 min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                />
                <div className="sm:col-span-7 flex items-center gap-2">
                  <span className="text-[11px] font-mono-tabular text-[#9CA3AF] whitespace-nowrap">
                    {scrubSec !== null ? `${scrubSec.toFixed(2)}s` : 'Auto'}
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={previewDuration}
                    step={0.02}
                    value={scrubSec ?? 0}
                    onChange={(e) => setScrubSec(Number(e.target.value))}
                    className="flex-1 accent-[#D4A359] cursor-pointer h-1.5"
                  />
                  {scrubSec !== null && (
                    <button
                      type="button"
                      onClick={() => {
                        setScrubSec(null);
                        setIsPlaying(true);
                      }}
                      className="text-[11px] text-[#D4A359] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Chạy lại
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Action & Sub-Tab Strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1 border-b border-white/10">
              <div className="flex items-center gap-1 bg-[#14161B] p-1 rounded-xl border border-white/10">
                <button
                  type="button"
                  onClick={() => setActiveTab('params')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    activeTab === 'params'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Cài đặt thông số</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('permissions')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    activeTab === 'permissions'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Shield className="w-3.5 h-3.5" />
                  <span>Phân quyền sử dụng</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('code')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    activeTab === 'code'
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Code2 className="w-3.5 h-3.5" />
                  <span>Code nâng cao</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5 flex-wrap">
                {selectedBuiltInIsOverridden && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleResetBuiltInOverride(draft.id)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Khôi phục gốc</span>
                  </button>
                )}

                {!draft.isNew && (
                  <button
                    type="button"
                    onClick={handleDuplicateCurrent}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Nhân bản</span>
                  </button>
                )}

                {!draft.isNew && selectedPreset && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleDeletePreset(selectedPreset)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-red-500/12 hover:bg-red-500/20 border border-red-500/35 text-[11px] font-semibold text-red-300 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Xóa</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave()}
                  className="min-h-[32px] px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E0B36B] disabled:opacity-50 text-[#0B0C0E] text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Đang lưu...' : 'Lưu cài đặt'}</span>
                </button>
              </div>
            </div>

            {/* TAB 1: NO-CODE VISUAL PARAMETER EDITOR */}
            {activeTab === 'params' && (
              <div className="space-y-4">
                {draft.editorKind === 'code' && (
                  <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                    <span>
                      Hiệu ứng này đang dùng chế độ Code nâng cao. Chuyển sang Bảng thông số trực quan để chỉnh bằng thanh trượt.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({ ...prev, editorKind: 'visual' }))
                      }
                      className="px-2.5 py-1 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-bold text-[11px] cursor-pointer whitespace-nowrap"
                    >
                      Dùng bảng thông số
                    </button>
                  </div>
                )}

                {/* Identity & Timing */}
                <section className="rounded-xl border border-white/10 bg-[#14161B] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
                    <h3 className="text-xs font-bold text-[#F5F5F7] uppercase tracking-wider">
                      1. Định danh, Thời lượng &amp; Đường cong Easing
                    </h3>
                    <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={draft.enabled}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, enabled: e.target.checked }))
                        }
                        className="accent-[#D4A359] rounded"
                      />
                      <span>Hiển thị cho người dùng</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <label className="space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Tên hiệu ứng</span>
                      <input
                        type="text"
                        value={draft.label}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, label: e.target.value }))
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Tên ngắn (Badge)</span>
                      <input
                        type="text"
                        value={draft.shortLabel}
                        onChange={(e) =>
                          setDraft((prev) => ({ ...prev, shortLabel: e.target.value }))
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Nhóm phân loại</span>
                      <select
                        value={draft.category}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            category: e.target.value as TitleAnimationCategory,
                          }))
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      >
                        {TITLE_ANIMATION_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="block space-y-1">
                    <span className="block text-[11px] text-[#9CA3AF]">Mô tả hiển thị</span>
                    <input
                      type="text"
                      value={draft.description}
                      onChange={(e) =>
                        setDraft((prev) => ({ ...prev, description: e.target.value }))
                      }
                      className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                    />
                  </label>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                    <NumberSlider
                      label="Trễ vào (Offset)"
                      value={draft.config.startOffsetSec ?? 0}
                      min={0}
                      max={2}
                      step={0.05}
                      unit="s"
                      onChange={(v) => patchDraftConfig({ startOffsetSec: v })}
                    />
                    <NumberSlider
                      label="Vào (Entrance)"
                      value={draft.config.entranceDuration ?? 0.7}
                      min={0}
                      max={3}
                      step={0.05}
                      unit="s"
                      onChange={(v) => patchDraftConfig({ entranceDuration: v })}
                    />
                    <NumberSlider
                      label="Giữ (Hold)"
                      value={draft.config.holdDuration ?? 1.8}
                      min={0.2}
                      max={6}
                      step={0.1}
                      unit="s"
                      onChange={(v) => patchDraftConfig({ holdDuration: v })}
                    />
                    <NumberSlider
                      label="Thoát (Exit)"
                      value={draft.config.exitDuration ?? 0.45}
                      min={0}
                      max={3}
                      step={0.05}
                      unit="s"
                      onChange={(v) => patchDraftConfig({ exitDuration: v })}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <label className="space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">
                        Đường cong Easing (AE Graph)
                      </span>
                      <select
                        value={draft.config.easing ?? 'ease_out_cubic'}
                        onChange={(e) =>
                          patchDraftConfig({
                            easing: e.target.value as TitleAnimationEasing,
                          })
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      >
                        {EASING_OPTIONS.map((opt) => (
                          <option key={opt.id} value={opt.id}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="pt-1">
                      <NumberSlider
                        label="Độ mờ gốc (Base Opacity)"
                        value={Math.round((draft.config.baseOpacity ?? 1) * 100)}
                        min={10}
                        max={100}
                        step={5}
                        unit="%"
                        onChange={(v) => patchDraftConfig({ baseOpacity: v / 100 })}
                      />
                    </div>
                  </div>
                </section>

                {/* Transform, Scale, Spring Overshoot, Blur, Spacing, Glow */}
                <section className="rounded-xl border border-white/10 bg-[#14161B] p-4 space-y-3">
                  <h3 className="text-xs font-bold text-[#F5F5F7] uppercase tracking-wider border-b border-white/[0.08] pb-2">
                    2. Chuyển động, Popup Overshoot, Độ nét &amp; Phát sáng
                  </h3>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3.5">
                    <NumberSlider
                      label="Tỉ lệ vào (Start Scale)"
                      value={draft.config.startScale ?? 1}
                      min={0.1}
                      max={1.6}
                      step={0.02}
                      unit="x"
                      onChange={(v) => patchDraftConfig({ startScale: v })}
                    />
                    <NumberSlider
                      label="Tỉ lệ đích (End Scale)"
                      value={draft.config.endScale ?? 1}
                      min={0.5}
                      max={1.5}
                      step={0.02}
                      unit="x"
                      onChange={(v) => patchDraftConfig({ endScale: v })}
                    />
                    <NumberSlider
                      label="Độ nảy Popup (Overshoot)"
                      value={draft.config.overshootAmount ?? 0}
                      min={0}
                      max={0.45}
                      step={0.02}
                      onChange={(v) => patchDraftConfig({ overshootAmount: v })}
                    />
                    <NumberSlider
                      label="Trượt ngang X"
                      value={draft.config.slideDistanceX ?? 0}
                      min={-30}
                      max={30}
                      step={0.5}
                      unit="%"
                      onChange={(v) => patchDraftConfig({ slideDistanceX: v })}
                    />
                    <NumberSlider
                      label="Trượt dọc Y"
                      value={draft.config.slideDistancePct ?? 0}
                      min={-30}
                      max={30}
                      step={0.5}
                      unit="%"
                      onChange={(v) => patchDraftConfig({ slideDistancePct: v })}
                    />
                    <NumberSlider
                      label="Xoay nghiêng (Rotation)"
                      value={draft.config.rotationDeg ?? 0}
                      min={-35}
                      max={35}
                      step={1}
                      unit="°"
                      onChange={(v) => patchDraftConfig({ rotationDeg: v })}
                    />
                    <NumberSlider
                      label="Nghiêng động học (Skew)"
                      value={draft.config.skewXDeg ?? 0}
                      min={-30}
                      max={30}
                      step={1}
                      unit="°"
                      onChange={(v) => patchDraftConfig({ skewXDeg: v })}
                    />
                    <NumberSlider
                      label="Mờ ống kính (Blur)"
                      value={draft.config.maxBlurPx ?? 0}
                      min={0}
                      max={32}
                      step={1}
                      unit="px"
                      onChange={(v) => patchDraftConfig({ maxBlurPx: v })}
                    />
                    <NumberSlider
                      label="Giãn chữ (Tracking)"
                      value={draft.config.maxLetterSpacingPx ?? 0}
                      min={-4}
                      max={36}
                      step={1}
                      unit="px"
                      onChange={(v) => patchDraftConfig({ maxLetterSpacingPx: v })}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1 border-t border-white/[0.06]">
                    <NumberSlider
                      label="Cường độ phát sáng (Glow)"
                      value={draft.config.glowStrength ?? 0}
                      min={0}
                      max={1.5}
                      step={0.05}
                      onChange={(v) => patchDraftConfig({ glowStrength: v })}
                    />
                    <label className="flex items-center justify-between gap-2 text-[11px] text-[#CBD5E1]">
                      <span>Màu ánh sáng Glow</span>
                      <div className="flex items-center gap-2">
                        <input
                          type="color"
                          value={draft.config.glowColor || '#5BC0BE'}
                          onChange={(e) => patchDraftConfig({ glowColor: e.target.value })}
                          className="w-8 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                        />
                        <span className="font-mono-tabular text-[11px] text-[#9CA3AF]">
                          {draft.config.glowColor || '#5BC0BE'}
                        </span>
                      </div>
                    </label>
                  </div>
                </section>

                {/* Pro AE Modules: Masking, Typewriter + Cursor, Trim Path */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Masking */}
                  <section className="rounded-xl border border-white/10 bg-[#14161B] p-3.5 space-y-3">
                    <h3 className="text-xs font-bold text-[#F5F5F7] uppercase tracking-wider">
                      3. Mask (Mặt nạ)
                    </h3>
                    <label className="block space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Kiểu mặt nạ</span>
                      <select
                        value={draft.config.maskMode ?? 'none'}
                        onChange={(e) =>
                          patchDraftConfig({ maskMode: e.target.value as TitleMaskMode })
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      >
                        {MASK_OPTIONS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={draft.config.maskReverseExit !== false}
                        onChange={(e) =>
                          patchDraftConfig({ maskReverseExit: e.target.checked })
                        }
                        className="accent-[#D4A359] rounded"
                      />
                      <span>Đóng mặt nạ khi thoát (Reverse Exit)</span>
                    </label>
                  </section>

                  {/* Typewriter & Cursor */}
                  <section className="rounded-xl border border-white/10 bg-[#14161B] p-3.5 space-y-3">
                    <h3 className="text-xs font-bold text-[#F5F5F7] uppercase tracking-wider">
                      4. Máy chữ &amp; Con trỏ
                    </h3>
                    <label className="flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={
                          Boolean(draft.config.useTypewriter) ||
                          draft.id.startsWith('typewriter')
                        }
                        onChange={(e) =>
                          patchDraftConfig({ useTypewriter: e.target.checked })
                        }
                        className="accent-[#D4A359] rounded"
                      />
                      <span>Bật gõ từng ký tự Unicode</span>
                    </label>

                    <label className="block space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Kiểu con trỏ</span>
                      <select
                        value={draft.config.cursorStyle ?? 'none'}
                        onChange={(e) =>
                          patchDraftConfig({
                            cursorStyle: e.target.value as TitleCursorStyle,
                          })
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      >
                        {CURSOR_OPTIONS.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2 items-end">
                      <NumberSlider
                        label="Nháy (Hz)"
                        value={draft.config.cursorBlinkHz ?? 2.2}
                        min={0}
                        max={5}
                        step={0.2}
                        onChange={(v) => patchDraftConfig({ cursorBlinkHz: v })}
                      />
                      <label className="flex items-center justify-between gap-1 text-[11px] text-[#CBD5E1]">
                        <span>Màu</span>
                        <input
                          type="color"
                          value={draft.config.cursorColor || '#5BC0BE'}
                          onChange={(e) =>
                            patchDraftConfig({ cursorColor: e.target.value })
                          }
                          className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                        />
                      </label>
                    </div>
                  </section>

                  {/* Trim Path */}
                  <section className="rounded-xl border border-white/10 bg-[#14161B] p-3.5 space-y-3">
                    <h3 className="text-xs font-bold text-[#F5F5F7] uppercase tracking-wider">
                      5. Trim Path (Vẽ viền)
                    </h3>
                    <label className="block space-y-1">
                      <span className="block text-[11px] text-[#9CA3AF]">Kiểu đường nét</span>
                      <select
                        value={draft.config.trimPathMode ?? 'none'}
                        onChange={(e) =>
                          patchDraftConfig({
                            trimPathMode: e.target.value as TitleTrimPathMode,
                          })
                        }
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                      >
                        {TRIM_OPTIONS.map((tr) => (
                          <option key={tr.id} value={tr.id}>
                            {tr.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-2 gap-2">
                      <NumberSlider
                        label="Dày nét"
                        value={draft.config.trimPathWidthPx ?? 3.5}
                        min={1}
                        max={10}
                        step={0.5}
                        unit="px"
                        onChange={(v) => patchDraftConfig({ trimPathWidthPx: v })}
                      />
                      <NumberSlider
                        label="Đệm khung"
                        value={draft.config.trimPathPaddingPx ?? 10}
                        min={2}
                        max={28}
                        step={1}
                        unit="px"
                        onChange={(v) => patchDraftConfig({ trimPathPaddingPx: v })}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 items-center">
                      <NumberSlider
                        label="Bo góc"
                        value={draft.config.trimPathRadiusPx ?? 6}
                        min={0}
                        max={24}
                        step={1}
                        unit="px"
                        onChange={(v) => patchDraftConfig({ trimPathRadiusPx: v })}
                      />
                      <label className="flex items-center justify-between gap-1 text-[11px] text-[#CBD5E1]">
                        <span>Màu nét</span>
                        <input
                          type="color"
                          value={draft.config.trimPathColor || '#D4A359'}
                          onChange={(e) =>
                            patchDraftConfig({ trimPathColor: e.target.value })
                          }
                          className="w-7 h-7 rounded bg-transparent border border-white/15 cursor-pointer"
                        />
                      </label>
                    </div>
                  </section>
                </div>
              </div>
            )}

            {/* TAB 2: PERMISSIONS (PHÂN QUYỀN SỬ DỤNG) */}
            {activeTab === 'permissions' && (
              <div className="space-y-4">
                <div className="rounded-xl border border-white/10 bg-[#14161B] p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
                    <div>
                      <h3 className="text-xs font-bold text-[#F5F5F7]">
                        Phân quyền sử dụng cho &ldquo;{draft.label}&rdquo;
                      </h3>
                      <p className="text-[11px] text-[#9CA3AF]">
                        Quy định nhóm nhân sự hoặc tài khoản cụ thể nào được phép chọn hiệu ứng này khi dựng video.
                      </p>
                    </div>

                    <button
                      type="button"
                      disabled={saving}
                      onClick={() =>
                        void onUpdateAccessConfig({
                          userHasProAccess: !normalizedAccess.userHasProAccess,
                        })
                      }
                      className={`min-h-[32px] px-3 rounded-lg border text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                        normalizedAccess.userHasProAccess
                          ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E8C587]'
                          : 'bg-[#1B1E25] border-white/12 text-[#9CA3AF] hover:text-[#F5F5F7]'
                      }`}
                    >
                      {normalizedAccess.userHasProAccess ? (
                        <>
                          <Crown className="w-3.5 h-3.5 text-[#D4A359]" />
                          <span>Quyền Pro toàn hệ thống: Đang bật</span>
                        </>
                      ) : (
                        <>
                          <Lock className="w-3.5 h-3.5" />
                          <span>Quyền Pro toàn hệ thống: Đang khóa</span>
                        </>
                      )}
                    </button>
                  </div>

                  {draft.isNew ? (
                    <p className="text-xs text-amber-300">
                      Hãy nhấn &ldquo;Lưu cài đặt&rdquo; để lưu hiệu ứng mới trước khi gắn phân quyền riêng.
                    </p>
                  ) : (
                    <AudienceRuleEditor
                      rule={currentRule}
                      resourceLabel={draft.label}
                      accounts={accounts}
                      saving={saving}
                      onChangeRule={(nextRule) =>
                        handleUpdatePermissionRule(draft.id, nextRule)
                      }
                    />
                  )}
                </div>

                {/* Quick Summary Grid of All Permissions */}
                <div className="rounded-xl border border-white/10 bg-[#14161B] p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold text-[#F5F5F7]">
                      Tổng quan phân quyền hiệu ứng ({allPresets.length})
                    </h4>
                    <span className="text-[11px] text-[#9CA3AF] flex items-center gap-3">
                      <span className="inline-flex items-center gap-1 text-emerald-300">
                        <Unlock className="w-3 h-3" /> Free
                      </span>
                      <span className="inline-flex items-center gap-1 text-[#E8C587]">
                        <Crown className="w-3 h-3" /> Pro
                      </span>
                      <span className="inline-flex items-center gap-1 text-sky-300">
                        <Users className="w-3 h-3" /> Chỉ định
                      </span>
                      <span className="inline-flex items-center gap-1 text-red-300">
                        <Lock className="w-3 h-3" /> Chỉ Admin
                      </span>
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-60 overflow-y-auto pr-1">
                    {allPresets.map((fx) => {
                      const r = getEffectiveTitleAnimationRule(fx.id, normalizedAccess);
                      const meta = RESOURCE_SCOPE_META[r.scope];
                      return (
                        <button
                          key={fx.id}
                          type="button"
                          onClick={() => {
                            handleSelectPreset(fx);
                            setActiveTab('permissions');
                          }}
                          className={`px-2.5 py-2 rounded-lg border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                            fx.id === draft.id
                              ? 'bg-[#1D2432] border-[#D4A359]/60'
                              : 'bg-[#0E1015] border-white/[0.07] hover:border-white/20'
                          }`}
                        >
                          <span className="text-[11.5px] font-medium text-[#F5F5F7] truncate">
                            {fx.label}
                          </span>
                          <span className={`text-[10.5px] font-semibold shrink-0 ${meta.toneClass}`}>
                            {r.scope === 'custom_users'
                              ? `${r.allowedUsernames?.length ?? 0} user`
                              : meta.shortLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* TAB 3: OPTIONAL ADVANCED CODE MODE */}
            {activeTab === 'code' && (
              <div className="rounded-xl border border-white/10 bg-[#14161B] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[#F5F5F7]">
                      Chế độ Code nâng cao (Tùy chọn cho kỹ thuật)
                    </h3>
                    <p className="text-[11px] text-[#9CA3AF]">
                      Dùng công thức Script hoặc CSS @keyframes khi cần lập trình hiệu ứng đặc biệt ngoài bảng chỉnh trực quan.
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          editorKind: 'code',
                          codeMode: 'script',
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        draft.editorKind === 'code' && draft.codeMode === 'script'
                          ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                          : 'bg-[#0B0C0E] text-[#9CA3AF] border-white/10'
                      }`}
                    >
                      Công thức Script
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          editorKind: 'code',
                          codeMode: 'keyframes',
                        }))
                      }
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                        draft.editorKind === 'code' && draft.codeMode === 'keyframes'
                          ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                          : 'bg-[#0B0C0E] text-[#9CA3AF] border-white/10'
                      }`}
                    >
                      CSS @keyframes
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] text-[#9CA3AF]">Mẫu nhanh:</span>
                  {ANIMATION_CODE_SNIPPETS.map((sn) => (
                    <button
                      key={sn.id}
                      type="button"
                      onClick={() => handleInsertSnippet(sn.code, sn.mode)}
                      className="px-2 py-1 rounded-md bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#E5E7EB] cursor-pointer"
                    >
                      {sn.title}
                    </button>
                  ))}
                </div>

                <textarea
                  value={draft.code}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      editorKind: 'code',
                      code: e.target.value,
                    }))
                  }
                  rows={8}
                  spellCheck={false}
                  className="w-full p-3 rounded-xl bg-[#0B0C0E] border border-white/12 font-mono text-xs text-[#E5E7EB] leading-relaxed focus:outline-none focus:border-[#D4A359]"
                />

                {!codeValidation.valid ? (
                  <div className="flex items-center gap-2 text-xs text-red-300">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{codeValidation.error}</span>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                    <span className="inline-flex items-center gap-1 text-emerald-300">
                      <Check className="w-3.5 h-3.5" />
                      Biểu thức hợp lệ
                    </span>
                    {liveTelemetry && (
                      <span className="font-mono-tabular">
                        op={liveTelemetry.opacity.toFixed(2)} · sc={liveTelemetry.scale.toFixed(2)} · y=
                        {liveTelemetry.offsetYFraction.toFixed(3)}
                      </span>
                    )}
                  </div>
                )}

                {!draft.isCustom && draft.editorKind === 'code' && (
                  <p className="text-[11px] text-amber-300">
                    Lưu ý: Hiệu ứng mặc định dùng Bảng thông số để cập nhật. Để lưu bản sửa bằng Code, hãy nhấn &ldquo;Nhân bản&rdquo; thành hiệu ứng riêng.
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
