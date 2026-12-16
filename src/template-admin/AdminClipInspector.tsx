import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  AlignCenter,
  AlignLeft,
  AlignRight,
  Check,
  Clock,
  Download,
  Lock,
  Minus,
  Plus,
  Sliders,
  Sparkles,
  Upload,
} from 'lucide-react';
import {
  AudioRole,
  ColorAdjustments,
  TemplateEffectType,
  TransitionType,
} from '../types/studio';
import {
  BrandAssetItem,
  ClipPermissionLevel,
  CubeLutAsset,
  DEFAULT_COLOR_ADJUSTMENTS,
  RhythmConfig,
  RippleBehavior,
  TemplateComponent,
  TemplateTrackDefinition,
  TitleDesignTemplate,
  TitleTemplateTier,
  resolveComponentPermission,
} from '../types/template';
import { TextEffectsEditor } from '../components/TextEffectsEditor';
import { TitleAnimationPicker } from '../components/TitleAnimationPicker';
import {
  DurationChangeOptions,
  inspectDurationChangeImpact,
} from '../template-studio/rhythmEngine';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import {
  cloneTextShadow,
  cloneTextStrokes,
} from '../utils/textEffectRenderer';
import { getTitleAnimationPresetConfig } from '../utils/titleAnimationEngine';
import { generateId, roundTime } from '../utils/timecode';
import { cloneLowerThirdConfig } from './lowerThirdPresets';
import { normalizeTransitionId } from '../transitions/transitionCatalog';
import { getLiveTransitionRegistry } from '../transitions/transitionClient';
import { VisualFontPicker } from './VisualFontPicker';
import { parseCubeLutText } from '../color-engine/cubeLutParser';
import { saveCubeLutToDb } from '../project-manager/indexedDbStorage';

interface AdminClipInspectorProps {
  component: TemplateComponent | null;
  allComponents: TemplateComponent[];
  tracks?: TemplateTrackDefinition[];
  totalDuration: number;
  rhythmConfig: RhythmConfig;
  sourceDuration?: number;
  brandAssets: BrandAssetItem[];
  luts: CubeLutAsset[];
  titleTemplates?: TitleDesignTemplate[];
  onChangeComponent: (updated: TemplateComponent) => void;
  onChangeDurationWithRhythm: (
    compId: string,
    newDuration: number,
    options?: DurationChangeOptions
  ) => void;
  onChangeRhythm?: (next: RhythmConfig) => void;
  onOpenTitleDesign?: () => void;
  onExportTextTemplate?: (tpl: TitleDesignTemplate) => Promise<void>;
  onUploadLut?: (lut: CubeLutAsset) => Promise<void>;
}

function formatReadableDuration(sec: number): string {
  const safe = Math.max(0, sec);
  const mins = Math.floor(safe / 60);
  const rem = safe - mins * 60;
  return `${String(mins).padStart(2, '0')}:${rem.toFixed(1).padStart(4, '0')}`;
}

type InspectorTab = 'content' | 'timing' | 'visual' | 'audio' | 'permissions';

const EFFECTS: Array<{ id: TemplateEffectType; label: string }> = [
  { id: 'none', label: 'Không hiệu ứng' },
  { id: 'zoom_in', label: 'Zoom In mượt' },
  { id: 'zoom_out', label: 'Zoom Out mượt' },
  { id: 'pan_left', label: 'Pan Trái' },
  { id: 'pan_right', label: 'Pan Phải' },
  { id: 'blur_in', label: 'Blur In đầu đoạn' },
  { id: 'blur_out', label: 'Blur Out cuối đoạn' },
  { id: 'vignette', label: 'Viền tối Vignette' },
  { id: 'pulse', label: 'Nhịp sáng nhẹ (Pulse)' },
];

const PERMISSIONS: Array<{ id: ClipPermissionLevel; label: string; desc: string }> = [
  { id: 'locked', label: 'LOCKED (Khóa cứng)', desc: 'Người dùng chỉ xem, không thể sửa hoặc thay' },
  { id: 'replaceable', label: 'REPLACEABLE (Cho thay thế)', desc: 'Thay video/ảnh theo quy tắc min/max & tỷ lệ' },
  { id: 'editable', label: 'EDITABLE (Cho chỉnh sửa)', desc: 'Sửa chữ, màu hoặc âm lượng trong giới hạn' },
  { id: 'optional', label: 'OPTIONAL (Bật/Tắt)', desc: 'Người dùng có thể bật hoặc ẩn lớp này' },
  { id: 'admin_only', label: 'ADMIN ONLY (Chỉ Admin)', desc: 'Chỉ hiển thị và chỉnh sửa trong chế độ Admin' },
];

export const AdminClipInspector: React.FC<AdminClipInspectorProps> = ({
  component,
  allComponents,
  tracks = [],
  totalDuration,
  rhythmConfig,
  sourceDuration,
  brandAssets,
  luts,
  titleTemplates = [],
  onChangeComponent,
  onChangeDurationWithRhythm,
  onChangeRhythm,
  onOpenTitleDesign,
  onExportTextTemplate,
  onUploadLut,
}) => {
  const [tab, setTab] = useState<InspectorTab>('content');
  const [selectedLineIdx, setSelectedLineIdx] = useState<number>(0);
  const [, setFontTick] = useState<number>(0);
  const [draftDurationStr, setDraftDurationStr] = useState<string>('');
  const [draftStartStr, setDraftStartStr] = useState<string>('');
  const [localValidationErr, setLocalValidationErr] = useState<string | null>(null);
  const [exportTextName, setExportTextName] = useState<string>('');
  const [exportTextTier, setExportTextTier] = useState<TitleTemplateTier>('free');
  const [exportingText, setExportingText] = useState<boolean>(false);
  const [exportTextNotice, setExportTextNotice] = useState<string | null>(null);
  const [lutUploadErr, setLutUploadErr] = useState<string | null>(null);
  const lutFileInputRef = useRef<HTMLInputElement>(null);

  const handleLutFilePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !component) return;
    setLutUploadErr(null);
    try {
      const text = await file.text();
      const lut = parseCubeLutText(text, file.name, file.size);
      if (onUploadLut) {
        await onUploadLut(lut);
      } else {
        await saveCubeLutToDb(lut);
      }
      onChangeComponent({
        ...component,
        lut: {
          lutId: lut.id,
          enabled: true,
          intensity: component.lut?.intensity ?? 0.85,
        },
      });
    } catch (err) {
      setLutUploadErr(
        err instanceof Error ? err.message : 'Không đọc được tệp LUT .cube'
      );
    }
  };

  useEffect(() => {
    return subscribeBrandFonts(() => setFontTick((v) => v + 1));
  }, []);

  useEffect(() => {
    setSelectedLineIdx(0);
    setExportTextNotice(null);
    if (component?.kind === 'text') {
      setExportTextName(
        component.name ||
          component.textConfig?.text?.split('\n')[0]?.slice(0, 32) ||
          'Mẫu Text'
      );
    } else {
      setExportTextName('');
    }
  }, [component?.id, component?.kind, component?.name, component?.textConfig?.text]);

  useEffect(() => {
    if (!component) return;
    setDraftDurationStr(String(roundTime(component.duration)));
    setDraftStartStr(String(roundTime(component.startTime)));
    setLocalValidationErr(null);
  }, [component?.id, component?.duration, component?.startTime]);

  const parsedDraftDuration = useMemo(() => {
    const val = parseFloat(draftDurationStr);
    return Number.isFinite(val) ? roundTime(val) : NaN;
  }, [draftDurationStr]);

  const predictedImpact = useMemo(() => {
    if (!component) return null;
    const targetVal = Number.isFinite(parsedDraftDuration) && parsedDraftDuration >= 0.3
      ? parsedDraftDuration
      : component.duration;
    return inspectDurationChangeImpact(allComponents, component.id, targetVal, rhythmConfig, {
      sourceDuration,
    });
  }, [allComponents, component, parsedDraftDuration, rhythmConfig, sourceDuration]);

  if (!component) {
    return (
      <div className="p-4 text-xs text-[#9CA3AF] leading-relaxed">
        Chạm vào một layer trên Timeline (hoặc chọn trong tab Blueprint) để chỉnh sửa Nội dung, Thời gian, Hình ảnh/LUT, Âm thanh và Phân quyền 5 cấp.
      </div>
    );
  }

  const perm = resolveComponentPermission(component);
  const patch = (partial: Partial<TemplateComponent>) => {
    onChangeComponent({ ...component, ...partial });
  };

  const setPermission = (nextPerm: ClipPermissionLevel) => {
    const isLocked = nextPerm === 'locked' || nextPerm === 'admin_only';
    const isReplaceable =
      nextPerm === 'replaceable' || (nextPerm === 'editable' && component.kind === 'text');
    patch({
      permission: nextPerm,
      locked: isLocked,
      replaceable: isReplaceable,
      replaceableRules:
        nextPerm === 'replaceable'
          ? component.replaceableRules ?? {
              allowedMedia: component.kind === 'image_slot' ? 'image' : 'both',
              minDuration: 0.5,
              maxDuration: Math.max(15, component.duration * 3),
              requiredAspectRatio: 'any',
              allowCrop: true,
              allowTrim: true,
              allowOriginalAudio: Boolean(component.allowOriginalAudio),
              allowMultiFootage: false,
            }
          : component.replaceableRules,
      editableRules:
        nextPerm === 'editable'
          ? component.editableRules ?? {
              allowTextEdit: component.kind === 'text',
              maxTextLength: 140,
              allowColorChange: true,
              allowTransform: component.kind === 'text',
              allowAudioVolume: component.kind === 'audio',
              allowAudioReplace: component.kind === 'audio',
            }
          : component.editableRules,
    });
  };

  const transform = component.transform ?? {
    x: component.overlayConfig?.x ?? component.textConfig?.x ?? 50,
    y: component.overlayConfig?.y ?? component.textConfig?.y ?? 50,
    widthPercent: component.overlayConfig?.scale ?? 100,
    heightPercent: 100,
    rotation: component.overlayConfig?.rotation ?? component.textConfig?.rotation ?? 0,
    opacity: component.overlayConfig?.opacity ?? component.textConfig?.opacity ?? 1,
  };

  const crop = component.crop ?? { top: 0, right: 0, bottom: 0, left: 0 };
  const colorAdj: ColorAdjustments = component.colorAdjustments ?? {
    ...DEFAULT_COLOR_ADJUSTMENTS,
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Touch-friendly Horizontal Scrollable Functional Tabs */}
      <div className="px-2.5 py-2 border-b border-white/10 flex items-center gap-1.5 overflow-x-auto shrink-0 bg-[#111317]">
        {(
          [
            { id: 'content', label: 'Nội dung' },
            { id: 'timing', label: 'Thời gian' },
            { id: 'visual', label: 'Hình ảnh & LUT' },
            { id: 'audio', label: 'Âm thanh' },
            { id: 'permissions', label: 'Quyền' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`min-h-[44px] px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              tab === t.id
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'bg-[#191C23] text-[#9CA3AF] hover:text-[#F5F5F7]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3.5 pb-6 space-y-3.5 text-xs">
        {/* TAB 1: NỘI DUNG */}
        {tab === 'content' && (
          <div className="space-y-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-[#9CA3AF]">Tên hiển thị Layer</span>
              <input
                type="text"
                value={component.name}
                onFocus={(e) => e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })}
                onChange={(e) => patch({ name: e.target.value })}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
              />
            </label>

            {(component.kind === 'video_slot' ||
              component.kind === 'image_slot' ||
              component.kind === 'intro' ||
              component.kind === 'outro') && (
              <>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">
                    Hướng dẫn cho người dùng khi thay đoạn này
                  </span>
                  <input
                    type="text"
                    value={component.slotHint ?? ''}
                    onChange={(e) => patch({ slotHint: e.target.value })}
                    placeholder="VD: Quay ngang 16:9 cảnh dây chuyền ép ván..."
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">
                    Tài nguyên Brand mặc định (tùy chọn)
                  </span>
                  <select
                    value={component.brandAssetId ?? ''}
                    onChange={(e) =>
                      patch({
                        brandAssetId: e.target.value || undefined,
                        ...(e.target.value ? { fit: 'cover' as const } : {}),
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="">-- Khung chờ thay thế / Màu nền --</option>
                    {brandAssets
                      .filter((a) => a.mediaType === 'image' || a.mediaType === 'video')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.category})
                        </option>
                      ))}
                  </select>
                </label>
              </>
            )}

            {component.kind === 'effect' && (
              <div className="space-y-3 pt-2 border-t border-white/10">
                <input
                  ref={lutFileInputRef}
                  type="file"
                  accept=".cube"
                  onChange={handleLutFilePick}
                  className="hidden"
                />

                <div className="p-3 rounded-xl bg-[#151320] border border-violet-400/25 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-violet-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-violet-300" />
                      <span>Adjustment Layer (Premiere Pro)</span>
                    </span>
                    <span className="text-[10px] font-mono-tabular text-violet-300/80">
                      Blur + LUT
                    </span>
                  </div>
                  <p className="text-[10.5px] text-[#9CA3AF] leading-relaxed">
                    Áp dụng Gaussian Blur, Color LUT (.cube) và chỉnh màu lên toàn bộ các lớp video/hình ảnh nằm phía dưới trong đoạn thời gian này.
                  </p>
                </div>

                {/* Gaussian Blur */}
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-[#D4A359]">
                      Gaussian Blur
                    </span>
                    <span className="text-[11px] font-mono-tabular text-[#F5F5F7]">
                      {Math.round(component.gaussianBlur ?? 0)} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={40}
                    step={0.5}
                    value={component.gaussianBlur ?? 0}
                    onChange={(e) =>
                      patch({ gaussianBlur: Number(e.target.value) })
                    }
                    className="studio-slider w-full"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {[0, 4, 10, 20, 32].map((presetPx) => {
                      const active = Math.abs((component.gaussianBlur ?? 0) - presetPx) < 0.5;
                      return (
                        <button
                          key={presetPx}
                          type="button"
                          onClick={() => patch({ gaussianBlur: presetPx })}
                          className={`min-h-[28px] px-2 rounded-lg text-[10.5px] font-mono-tabular border cursor-pointer transition-colors ${
                            active
                              ? 'bg-violet-500/25 border-violet-400 text-violet-100'
                              : 'bg-[#14161B] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                          }`}
                        >
                          {presetPx === 0 ? 'Tắt (0)' : `${presetPx}px`}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3D Cube LUT */}
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#D4A359]">
                      Color LUT (.cube)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => lutFileInputRef.current?.click()}
                        className="min-h-[26px] px-2 py-0.5 rounded-lg bg-[#191C23] hover:bg-[#232732] border border-white/10 text-[10.5px] text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
                      >
                        <Upload className="w-3 h-3 text-[#D4A359]" />
                        <span>Nạp .cube</span>
                      </button>
                      <label className="flex items-center gap-1 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={Boolean(component.lut?.enabled)}
                          onChange={(e) =>
                            patch({
                              lut: {
                                lutId: component.lut?.lutId || luts[0]?.id || '',
                                enabled: e.target.checked,
                                intensity: component.lut?.intensity ?? 0.85,
                              },
                            })
                          }
                        />
                        <span>Bật</span>
                      </label>
                    </div>
                  </div>
                  <select
                    value={component.lut?.lutId ?? ''}
                    onChange={(e) =>
                      patch({
                        lut: {
                          lutId: e.target.value,
                          enabled: Boolean(e.target.value),
                          intensity: component.lut?.intensity ?? 0.85,
                        },
                      })
                    }
                    className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="">-- Không áp dụng LUT --</option>
                    {luts.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} ({l.size}×{l.size}×{l.size})
                      </option>
                    ))}
                  </select>
                  {component.lut?.lutId && (
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[10.5px] text-[#9CA3AF] font-mono-tabular">
                        <span>Cường độ LUT</span>
                        <span>{Math.round((component.lut?.intensity ?? 0.85) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={component.lut?.intensity ?? 0.85}
                        onChange={(e) =>
                          patch({
                            lut: {
                              lutId: component.lut?.lutId ?? '',
                              enabled: component.lut?.enabled ?? true,
                              intensity: Number(e.target.value),
                            },
                          })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  )}
                  {lutUploadErr && (
                    <div className="text-[10.5px] text-red-400">{lutUploadErr}</div>
                  )}
                </div>

                {/* Master Strength & affectText */}
                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                  <label className="block space-y-1">
                    <div className="flex justify-between text-[11px] text-[#9CA3AF] font-mono-tabular">
                      <span>Độ mạnh tổng (Opacity)</span>
                      <span className="text-[#F5F5F7]">
                        {Math.round(transform.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={transform.opacity}
                      onChange={(e) =>
                        patch({
                          transform: { ...transform, opacity: Number(e.target.value) },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>

                  <label className="flex items-start gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={component.affectText !== false}
                      onChange={(e) => patch({ affectText: e.target.checked })}
                      className="mt-0.5"
                    />
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-medium text-[#E5E7EB]">
                        Áp dụng lên cả lớp Chữ / Tiêu đề
                      </div>
                      <div className="text-[10px] text-[#9CA3AF]">
                        Bật: phủ toàn bộ khung hình (chuẩn Premiere). Tắt: chỉ làm mờ / đổi màu Video & Overlay phía dưới chữ.
                      </div>
                    </div>
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setTab('visual')}
                  className="w-full min-h-[38px] px-3 rounded-xl bg-[#191C23] hover:bg-[#232732] border border-white/10 text-[11px] font-semibold text-[#E8C587] flex items-center justify-between cursor-pointer"
                >
                  <span>Chỉnh ánh sáng, cân màu & Vignette chi tiết</span>
                  <span>→</span>
                </button>
              </div>
            )}

            {component.kind === 'text' && component.textConfig && (() => {
              const tc = component.textConfig;
              const lt = tc.lowerThird;
              const safeIdx = lt ? Math.min(selectedLineIdx, Math.max(0, lt.lines.length - 1)) : 0;
              const activeLine = lt?.lines[safeIdx];
              const updateLtLine = (
                lineIndex: number,
                linePatch: Partial<NonNullable<typeof lt>['lines'][number]>
              ) => {
                if (!lt) return;
                const nextLines = lt.lines.map((l, i) =>
                  i === lineIndex ? { ...l, ...linePatch } : l
                );
                patch({
                  textConfig: {
                    ...tc,
                    ...(lineIndex === 0 && linePatch.fontFamily !== undefined
                      ? { fontFamily: linePatch.fontFamily }
                      : {}),
                    ...(lineIndex === 0 && linePatch.fontSize !== undefined
                      ? { fontSize: linePatch.fontSize }
                      : {}),
                    ...(lineIndex === 0 && linePatch.fontWeight !== undefined
                      ? { fontWeight: linePatch.fontWeight }
                      : {}),
                    ...(lineIndex === 0 && linePatch.color !== undefined
                      ? { color: linePatch.color }
                      : {}),
                    text: nextLines.map((l) => l.text).join('\n'),
                    lowerThird: { ...lt, lines: nextLines },
                  },
                });
              };

              return (
                <div className="space-y-3 pt-2 border-t border-white/10">
                  {/* Track & Role Assignment (Main Title / Secondary / Mark / Locked Subtitle) */}
                  <div className="p-2.5 rounded-xl bg-[#0D0E12] border border-white/10 space-y-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] text-[#9CA3AF]">Vị trí Track trên Timeline</span>
                      <div className="grid grid-cols-2 gap-1.5">
                        {[
                          { id: 'track_text', label: 'Tiêu đề / Mẫu Title' },
                          { id: 'track_subtitle', label: 'Phụ đề (Subtitle)' },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              patch({
                                trackId: opt.id,
                                ...(opt.id === 'track_subtitle'
                                  ? {
                                      permission: 'locked',
                                      locked: true,
                                      replaceable: false,
                                      textConfig: {
                                        ...tc,
                                        textRole: undefined,
                                      },
                                    }
                                  : {}),
                              })
                            }
                            className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              component.trackId === opt.id
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#14161B] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {component.trackId !== 'track_subtitle' && (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[#9CA3AF]">
                          Vai trò chữ (Liên kết Bảng Người dùng)
                        </span>
                        <select
                          value={tc.textRole ?? ''}
                          onChange={(e) =>
                            patch({
                              textConfig: {
                                ...tc,
                                textRole: (e.target.value || undefined) as
                                  | 'main_title'
                                  | 'secondary_title'
                                  | 'brand_info'
                                  | undefined,
                              },
                            })
                          }
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-xs text-[#F5F5F7]"
                        >
                          <option value="">Chữ tự do / Chú thích cảnh</option>
                          <option value="main_title">Tiêu đề chính (Main Title)</option>
                          <option value="secondary_title">Tiêu đề phụ (Secondary Title)</option>
                          <option value="brand_info">Mẫu Title / Mark thương hiệu</option>
                        </select>
                      </label>
                    )}

                    {titleTemplates.length > 0 && component.trackId !== 'track_subtitle' && (
                      <label className="block space-y-1">
                        <span className="text-[11px] text-[#9CA3AF]">
                          Áp dụng nhanh từ Kho Mẫu Title (Mark)
                        </span>
                        <select
                          value=""
                          onChange={(e) => {
                            const picked = titleTemplates.find((t) => t.id === e.target.value);
                            if (!picked) return;
                            const ptc = picked.textConfig;
                            patch({
                              name: picked.name,
                              textConfig: {
                                ...tc,
                                ...ptc,
                                textRole:
                                  tc.textRole === 'main_title' || tc.textRole === 'secondary_title'
                                    ? tc.textRole
                                    : 'brand_info',
                                strokes: cloneTextStrokes(ptc.strokes),
                                textShadow: cloneTextShadow(ptc.textShadow),
                                lowerThird: ptc.lowerThird
                                  ? cloneLowerThirdConfig(ptc.lowerThird)
                                  : undefined,
                                titleAnimation: ptc.titleAnimation
                                  ? { ...ptc.titleAnimation }
                                  : tc.titleAnimation,
                              },
                            });
                          }}
                          className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-xs text-[#E8C587]"
                        >
                          <option value="">-- Chọn Mẫu Title để áp style vào lớp này --</option>
                          {titleTemplates.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name} ({t.tier === 'pro' ? 'PRO' : 'Free'})
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>

                  {onOpenTitleDesign && (
                    <button
                      type="button"
                      onClick={onOpenTitleDesign}
                      className="w-full min-h-[40px] px-3 rounded-xl bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/45 text-xs font-semibold text-[#E8C587] flex items-center justify-between gap-2 cursor-pointer"
                    >
                      <span>Mở Title Design (Lower-Third · PNG · Icon)</span>
                      <span className="text-[10px] font-mono-tabular text-[#D4A359]">
                        {lt?.lines.length ?? 1} dòng →
                      </span>
                    </button>
                  )}

                  {/* CONTENT SECTION */}
                  <label className="block space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] text-[#9CA3AF]">Nội dung chữ</span>
                      <span className="text-[10px] text-[#6B7280]">
                        Nhấp đúp trên Canvas để sửa trực tiếp
                      </span>
                    </div>
                    <textarea
                      rows={lt ? Math.max(2, Math.min(4, lt.lines.length)) : 3}
                      value={tc.text}
                      onChange={(e) => {
                        const val = e.target.value;
                        const valLines = val.split('\n');
                        patch({
                          textConfig: {
                            ...tc,
                            text: val,
                            lowerThird: lt
                              ? {
                                  ...lt,
                                  lines: lt.lines.map((l, i) => ({
                                    ...l,
                                    text: valLines[i] !== undefined ? valLines[i] : l.text,
                                  })),
                                }
                              : undefined,
                          },
                        });
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 focus:border-[#D4A359] focus:outline-none text-[#F5F5F7]"
                    />
                  </label>

                  {/* DEDICATED TYPOGRAPHY PROPERTIES PANEL */}
                  <div className="p-2.5 rounded-xl bg-[#0D0E12] border border-white/10 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-display font-bold text-[#E8C587] flex items-center gap-1.5">
                        <Sliders className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Thuộc tính chữ (Font · Size · Stroke)</span>
                      </span>
                    </div>

                    {lt && activeLine ? (
                      <>
                        {/* Line Selector for Multi-Line Title */}
                        <div className="flex flex-wrap items-center gap-1">
                          {lt.lines.map((ln, idx) => (
                            <button
                              key={ln.id}
                              type="button"
                              onClick={() => setSelectedLineIdx(idx)}
                              className={`min-h-[28px] px-2.5 rounded-lg text-[10.5px] font-semibold cursor-pointer transition-colors ${
                                idx === safeIdx
                                  ? 'bg-[#D4A359] text-[#0B0C0E]'
                                  : 'bg-[#181B22] text-[#D1D5DB] hover:bg-[#232732]'
                              }`}
                            >
                              Dòng {idx + 1}
                            </button>
                          ))}
                        </div>

                        <div className="space-y-1">
                          <span className="text-[11px] text-[#9CA3AF]">
                            Font chữ · Dòng {safeIdx + 1}
                          </span>
                          <VisualFontPicker
                            value={activeLine.fontFamily}
                            sampleText={activeLine.text}
                            brandAssets={brandAssets}
                            isAdmin
                            onChange={(fontFamily) => updateLtLine(safeIdx, { fontFamily })}
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Cỡ chữ</span>
                              <div className="flex items-center gap-0.5">
                                <input
                                  type="number"
                                  min={14}
                                  max={120}
                                  value={activeLine.fontSize}
                                  onFocus={(e) =>
                                    e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                                  }
                                  onChange={(e) =>
                                    updateLtLine(safeIdx, {
                                      fontSize: Math.max(14, Math.min(120, Number(e.target.value) || 28)),
                                    })
                                  }
                                  className="w-11 px-1 py-0.5 rounded bg-[#14161B] border border-white/10 text-right font-mono-tabular text-[11px] text-[#D4A359] focus:outline-none focus:border-[#D4A359]"
                                />
                                <span className="text-[10px] text-[#9CA3AF]">px</span>
                              </div>
                            </div>
                            <input
                              type="range"
                              min={14}
                              max={120}
                              step={1}
                              value={activeLine.fontSize}
                              onChange={(e) =>
                                updateLtLine(safeIdx, { fontSize: Number(e.target.value) })
                              }
                              className="studio-slider w-full"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">
                              Độ đậm
                            </label>
                            <select
                              value={activeLine.fontWeight}
                              onChange={(e) =>
                                updateLtLine(safeIdx, {
                                  fontWeight: e.target.value as typeof activeLine.fontWeight,
                                })
                              }
                              className="w-full min-h-[34px] px-2 rounded-lg bg-[#14161B] border border-white/10 text-xs text-[#F5F5F7]"
                            >
                              <option value="400">Thường (400)</option>
                              <option value="500">Vừa (500)</option>
                              <option value="600">Hơi đậm (600)</option>
                              <option value="700">Đậm (700)</option>
                              <option value="800">Rất đậm (800)</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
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
                              onClick={() =>
                                patch({
                                  textConfig: { ...tc, textAlign: id },
                                })
                              }
                              className={`flex-1 min-h-[32px] rounded-lg border flex items-center justify-center cursor-pointer ${
                                tc.textAlign === id
                                  ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                  : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
                              }`}
                            >
                              <Icon className="w-3.5 h-3.5" />
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => updateLtLine(safeIdx, { uppercase: !activeLine.uppercase })}
                            className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                              activeLine.uppercase
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            AA
                          </button>
                          <button
                            type="button"
                            onClick={() => updateLtLine(safeIdx, { italic: !activeLine.italic })}
                            className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] italic font-semibold cursor-pointer ${
                              activeLine.italic
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            I
                          </button>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 cursor-pointer">
                            <span className="text-[11px] text-[#9CA3AF]">Màu chữ</span>
                            <input
                              type="color"
                              value={activeLine.color}
                              onChange={(e) => updateLtLine(safeIdx, { color: e.target.value })}
                              className="w-7 h-5 rounded bg-transparent border-0 cursor-pointer"
                            />
                          </label>
                          <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 cursor-pointer">
                            <span className="text-[11px] text-[#9CA3AF]">Nền thẻ</span>
                            <input
                              type="color"
                              value={lt.backgroundColor}
                              onChange={(e) =>
                                patch({
                                  textConfig: {
                                    ...tc,
                                    backgroundColor: e.target.value,
                                    lowerThird: { ...lt, backgroundColor: e.target.value },
                                  },
                                })
                              }
                              className="w-7 h-5 rounded bg-transparent border-0 cursor-pointer"
                            />
                          </label>
                        </div>

                        <TextEffectsEditor
                          compact
                          allowMultiLayerStroke
                          title={`Viền chữ (Stroke) & Bóng · Dòng ${safeIdx + 1}`}
                          strokes={activeLine.strokes}
                          textShadow={activeLine.textShadow}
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
                            value={activeLine.titleAnimation?.preset ?? 'none'}
                            animationConfig={activeLine.titleAnimation}
                            previewText={activeLine.text}
                            onChangePreset={(preset) =>
                              updateLtLine(safeIdx, {
                                titleAnimation:
                                  preset === 'none'
                                    ? undefined
                                    : getTitleAnimationPresetConfig(preset),
                              })
                            }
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
                    ) : (
                      <>
                        <div className="space-y-1">
                          <span className="text-[11px] text-[#9CA3AF]">
                            Phông chữ (bao gồm Font tải lên)
                          </span>
                          <VisualFontPicker
                            value={tc.fontFamily}
                            sampleText={tc.text}
                            brandAssets={brandAssets}
                            isAdmin
                            onChange={(fontFamily) =>
                              patch({
                                textConfig: { ...tc, fontFamily },
                              })
                            }
                          />
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <div className="flex items-center justify-between text-[11px] text-[#9CA3AF] mb-1">
                              <span>Cỡ chữ</span>
                              <div className="flex items-center gap-0.5">
                                <input
                                  type="number"
                                  min={16}
                                  max={120}
                                  value={tc.fontSize}
                                  onFocus={(e) =>
                                    e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                                  }
                                  onChange={(e) =>
                                    patch({
                                      textConfig: {
                                        ...tc,
                                        fontSize: Math.max(16, Math.min(120, Number(e.target.value) || 34)),
                                      },
                                    })
                                  }
                                  className="w-11 px-1 py-0.5 rounded bg-[#14161B] border border-white/10 text-right font-mono-tabular text-[11px] text-[#D4A359] focus:outline-none focus:border-[#D4A359]"
                                />
                                <span className="text-[10px] text-[#9CA3AF]">px</span>
                              </div>
                            </div>
                            <input
                              type="range"
                              min={16}
                              max={120}
                              step={1}
                              value={tc.fontSize}
                              onChange={(e) =>
                                patch({
                                  textConfig: { ...tc, fontSize: Number(e.target.value) },
                                })
                              }
                              className="studio-slider w-full"
                            />
                          </div>

                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">
                              Độ đậm
                            </label>
                            <select
                              value={tc.fontWeight || '700'}
                              onChange={(e) =>
                                patch({
                                  textConfig: {
                                    ...tc,
                                    fontWeight: e.target.value as NonNullable<typeof tc.fontWeight>,
                                  },
                                })
                              }
                              className="w-full min-h-[34px] px-2 rounded-lg bg-[#14161B] border border-white/10 text-xs text-[#F5F5F7]"
                            >
                              <option value="400">Thường (400)</option>
                              <option value="500">Vừa (500)</option>
                              <option value="600">Hơi đậm (600)</option>
                              <option value="700">Đậm (700)</option>
                              <option value="800">Rất đậm (800)</option>
                            </select>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1 flex-1">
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
                                onClick={() =>
                                  patch({
                                    textConfig: { ...tc, textAlign: id },
                                  })
                                }
                                className={`flex-1 min-h-[32px] rounded-lg border flex items-center justify-center cursor-pointer ${
                                  tc.textAlign === id
                                    ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                    : 'bg-[#14161B] border-white/10 text-[#9CA3AF]'
                                }`}
                              >
                                <Icon className="w-3.5 h-3.5" />
                              </button>
                            ))}
                          </div>
                          <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 cursor-pointer">
                            <span className="text-[11px] text-[#9CA3AF]">Màu</span>
                            <input
                              type="color"
                              value={tc.color}
                              onChange={(e) =>
                                patch({
                                  textConfig: { ...tc, color: e.target.value },
                                })
                              }
                              className="w-6 h-5 rounded bg-transparent border-0 cursor-pointer"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 cursor-pointer">
                            <span className="text-[11px] text-[#9CA3AF]">Nền</span>
                            <input
                              type="color"
                              value={tc.backgroundColor}
                              onChange={(e) =>
                                patch({
                                  textConfig: { ...tc, backgroundColor: e.target.value },
                                })
                              }
                              className="w-6 h-5 rounded bg-transparent border-0 cursor-pointer"
                            />
                          </label>
                        </div>

                        <label className="block">
                          <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                            <span>Độ mờ nền hộp</span>
                            <span className="font-mono-tabular">
                              {Math.round((tc.backgroundOpacity ?? 0) * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={1}
                            step={0.05}
                            value={tc.backgroundOpacity ?? 0}
                            onChange={(e) =>
                              patch({
                                textConfig: { ...tc, backgroundOpacity: parseFloat(e.target.value) },
                              })
                            }
                            className="studio-slider w-full"
                          />
                        </label>

                        <TextEffectsEditor
                          compact
                          allowMultiLayerStroke
                          title="Viền chữ (Stroke) & Đổ bóng"
                          strokes={tc.strokes}
                          textShadow={tc.textShadow}
                          onChange={({ strokes, textShadow }) => {
                            const nextStrokes = cloneTextStrokes(strokes);
                            const nextShadow = cloneTextShadow(textShadow);
                            patch({
                              textConfig: {
                                ...tc,
                                strokes: nextStrokes,
                                textShadow: nextShadow,
                              },
                            });
                          }}
                        />
                      </>
                    )}
                  </div>

                  {component.trackId !== 'track_subtitle' && (
                    <div className="p-2.5 rounded-xl bg-[#0D0E12] border border-white/10">
                      <TitleAnimationPicker
                        title={lt ? 'Hiệu ứng Animation chung cả cụm' : 'Hiệu ứng Animation Tiêu đề'}
                        theme="dark"
                        allowNone
                        columns={2}
                        pageSize={6}
                        showTimingControls
                        value={tc.titleAnimation?.preset ?? 'none'}
                        animationConfig={tc.titleAnimation}
                        previewText={tc.text}
                        onChangePreset={(preset) => {
                          const nextAnim =
                            preset === 'none'
                              ? { preset: 'none' as const, startOffsetSec: 0, entranceDuration: 0, holdDuration: 0, exitDuration: 0, easing: 'linear' as const, baseOpacity: 1 }
                              : getTitleAnimationPresetConfig(preset);
                          patch({
                            fadeIn: preset === 'none' ? component.fadeIn : 0,
                            fadeOut: preset === 'none' ? component.fadeOut : 0,
                            textConfig: {
                              ...tc,
                              titleAnimation: nextAnim,
                            },
                          });
                        }}
                        onChangeTiming={(timingPatch) => {
                          const current =
                            tc.titleAnimation ??
                            getTitleAnimationPresetConfig('fade_in_out');
                          patch({
                            textConfig: {
                              ...tc,
                              titleAnimation: {
                                ...current,
                                ...timingPatch,
                              },
                            },
                          });
                        }}
                      />
                    </div>
                  )}

                  {/* Admin Export Text Template */}
                  <div className="p-2.5 rounded-xl bg-[#0D0E12] border border-[#D4A359]/30 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-display font-bold text-[#E8C587] flex items-center gap-1.5">
                        <Download className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Xuất mẫu Text (lưu Stroke &amp; Style)</span>
                      </span>
                    </div>

                    <input
                      type="text"
                      value={exportTextName}
                      onChange={(e) => setExportTextName(e.target.value)}
                      placeholder="Tên mẫu Text..."
                      className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#14161B] border border-white/10 text-xs text-[#F5F5F7] focus:border-[#D4A359] focus:outline-none"
                    />

                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#14161B] border border-white/10">
                      {(
                        [
                          { id: 'free', label: 'Gói Free' },
                          { id: 'pro', label: 'Gói Pro' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setExportTextTier(opt.id)}
                          className={`min-h-[28px] rounded-md text-[11px] font-bold cursor-pointer ${
                            exportTextTier === opt.id
                              ? opt.id === 'pro'
                                ? 'bg-[#D4A359] text-[#0B0C0E]'
                                : 'bg-emerald-500/25 text-emerald-200 border border-emerald-400/40'
                              : 'text-[#9CA3AF]'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      {onExportTextTemplate && (
                        <button
                          type="button"
                          disabled={exportingText}
                          onClick={async () => {
                            const cleanName =
                              exportTextName.trim() ||
                              tc.text.split('\n')[0]?.slice(0, 32) ||
                              'Mẫu Text Mới';
                            setExportingText(true);
                            setExportTextNotice(null);
                            try {
                              const now = Date.now();
                              const tpl: TitleDesignTemplate = {
                                id: generateId('ttpl'),
                                name: cleanName,
                                category: lt ? 'lower_third' : 'title',
                                description: `${lt ? `${lt.lines.length} dòng` : 'Chữ đơn'}${
                                  (tc.strokes?.length ?? 0) > 0 ||
                                  lt?.lines.some((l) => (l.strokes?.length ?? 0) > 0)
                                    ? ' · Có Viền Stroke'
                                    : ''
                                }`,
                                tier: exportTextTier,
                                enabled: true,
                                duration: Math.max(1, Number(component.duration) || 4),
                                textConfig: {
                                  ...tc,
                                  strokes: cloneTextStrokes(tc.strokes),
                                  textShadow: cloneTextShadow(tc.textShadow),
                                  lowerThird: lt ? cloneLowerThirdConfig(lt) : undefined,
                                  titleAnimation:
                                    tc.titleAnimation && tc.titleAnimation.preset !== 'none'
                                      ? { ...tc.titleAnimation }
                                      : undefined,
                                },
                                createdAt: now,
                                updatedAt: now,
                              };
                              await onExportTextTemplate(tpl);
                              setExportTextNotice(`Đã lưu "${cleanName}" vào kho Mẫu Text.`);
                            } finally {
                              setExportingText(false);
                            }
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Lưu kho mẫu</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          const cleanName =
                            exportTextName.trim() ||
                            tc.text.split('\n')[0]?.slice(0, 32) ||
                            'mau-text';
                          const now = Date.now();
                          const tpl: TitleDesignTemplate = {
                            id: generateId('ttpl'),
                            name: cleanName,
                            category: lt ? 'lower_third' : 'title',
                            description: lt ? `${lt.lines.length} dòng` : 'Chữ đơn',
                            tier: exportTextTier,
                            enabled: true,
                            duration: Math.max(1, Number(component.duration) || 4),
                            textConfig: {
                              ...tc,
                              strokes: cloneTextStrokes(tc.strokes),
                              textShadow: cloneTextShadow(tc.textShadow),
                              lowerThird: lt ? cloneLowerThirdConfig(lt) : undefined,
                              titleAnimation:
                                tc.titleAnimation && tc.titleAnimation.preset !== 'none'
                                  ? { ...tc.titleAnimation }
                                  : undefined,
                            },
                            createdAt: now,
                            updatedAt: now,
                          };
                          const blob = new Blob([JSON.stringify(tpl, null, 2)], {
                            type: 'application/json',
                          });
                          const url = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = url;
                          a.download = `${cleanName
                            .toLowerCase()
                            .replace(/[^a-z0-9-_]+/gi, '-')
                            .replace(/^-|-$/g, '') || 'text-template'}.json`;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          URL.revokeObjectURL(url);
                          setExportTextNotice(`Đã tải file "${a.download}".`);
                        }}
                        className={`${
                          onExportTextTemplate ? '' : 'col-span-2 '
                        }min-h-[34px] px-2.5 rounded-lg bg-[#181B22] hover:bg-[#232834] border border-white/12 text-[11px] font-semibold text-[#F5F5F7] flex items-center justify-center gap-1 cursor-pointer`}
                      >
                        <Download className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Xuất .json</span>
                      </button>
                    </div>

                    {exportTextNotice && (
                      <div className="text-[10.5px] text-emerald-300 font-medium">
                        {exportTextNotice}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {component.kind === 'overlay' && component.overlayConfig && (
              <div className="space-y-3 pt-2 border-t border-white/10">
                <div className="space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">Layer trên Timeline</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'track_overlay', label: 'Logo', isLogo: true },
                      { id: 'track_overlay_fx', label: 'Overlay', isLogo: false },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          patch({
                            trackId: opt.id,
                            layerOrder: opt.isLogo ? 3 : 2,
                            overlayConfig: {
                              ...component.overlayConfig!,
                              isBrandLogo: opt.isLogo,
                            },
                          })
                        }
                        className={`min-h-[36px] rounded-xl border text-xs font-medium cursor-pointer ${
                          component.trackId === opt.id
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="flex items-center gap-2.5 min-h-[40px] px-3 rounded-xl bg-[#0B0C0E] border border-white/10 text-xs text-[#E5E7EB] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(component.overlayConfig.isBrandLogo)}
                    onChange={(e) =>
                      patch({
                        overlayConfig: {
                          ...component.overlayConfig!,
                          isBrandLogo: e.target.checked,
                        },
                      })
                    }
                  />
                  <span>Sử dụng Logo thương hiệu mặc định</span>
                </label>

                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">Chọn từ Kho Brand Assets</span>
                  <select
                    value={component.overlayConfig.brandAssetId ?? ''}
                    onChange={(e) =>
                      patch({
                        overlayConfig: {
                          ...component.overlayConfig!,
                          brandAssetId: e.target.value || undefined,
                        },
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="">-- Tự động theo Logo mặc định --</option>
                    {brandAssets
                      .filter((a) => a.mediaType === 'image')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({a.width}×{a.height})
                        </option>
                      ))}
                  </select>
                </label>
              </div>
            )}

            {component.kind === 'audio' && component.audioConfig && (
              <div className="space-y-2.5 pt-2 border-t border-white/10">
                <div className="space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">Layer trên Timeline</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {[
                      { id: 'track_sound', label: 'Sound', role: 'sfx' as AudioRole },
                      { id: 'track_audio', label: 'Music', role: 'bgm' as AudioRole },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          patch({
                            trackId: opt.id,
                            audioConfig: {
                              ...component.audioConfig!,
                              audioRole: opt.role,
                            },
                          })
                        }
                        className={`min-h-[36px] rounded-xl border text-xs font-medium cursor-pointer ${
                          component.trackId === opt.id
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">
                    Chọn Music / Sound từ Kho Brand Assets
                  </span>
                  <select
                    value={component.audioConfig.brandAssetId ?? ''}
                    onChange={(e) =>
                      patch({
                        brandAssetId: e.target.value || undefined,
                        audioConfig: {
                          ...component.audioConfig!,
                          brandAssetId: e.target.value || undefined,
                          useAmbientPreset: !e.target.value,
                        },
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="">-- Nhạc nền mặc định Thiện Linh --</option>
                    {brandAssets
                      .filter((a) => a.mediaType === 'audio')
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ({(a.duration ?? 0).toFixed(1)}s)
                        </option>
                      ))}
                  </select>
                </label>

                <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 text-[11px] text-[#9CA3AF] leading-relaxed">
                  Đây là layer âm thanh ({component.audioConfig.audioRole || 'bgm'}). Chuyển sang tab{' '}
                  <strong className="text-[#D4A359]">Âm thanh</strong> để chỉnh âm lượng, gain, fade in/out và tự giảm nhạc (ducking).
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: THỜI LƯỢNG CLIP & RHYTHM */}
        {tab === 'timing' && (() => {
          const minD = roundTime(Math.max(0.3, component.minDuration ?? 0.3));
          const maxD = roundTime(Math.max(minD + 1, component.maxDuration ?? 60));
          const sliderMax = roundTime(
            Math.max(
              maxD,
              component.duration + 10,
              Number.isFinite(parsedDraftDuration) ? parsedDraftDuration : 0,
              30
            )
          );
          const speed = Math.max(0.25, component.speed ?? 1);
          const inPt = Math.max(0, component.inPoint ?? 0);
          const outPt = roundTime(component.outPoint ?? inPt + component.duration * speed);
          const effectiveBehavior: RippleBehavior =
            rhythmConfig.timingMode === 'fixed' && rhythmConfig.rippleBehavior === 'disallow'
              ? 'disallow'
              : rhythmConfig.rippleBehavior;

          const commitDraftDuration = (ignoreMinMax = false) => {
            const val = parseFloat(draftDurationStr);
            if (!Number.isFinite(val) || val < 0.3) {
              setLocalValidationErr('Vui lòng nhập thời lượng hợp lệ (tối thiểu 0.3 giây).');
              setDraftDurationStr(String(roundTime(component.duration)));
              return;
            }
            setLocalValidationErr(null);
            onChangeDurationWithRhythm(component.id, roundTime(val), {
              sourceDuration,
              ignoreMinMax,
            });
          };

          const commitDraftStart = () => {
            const val = parseFloat(draftStartStr);
            if (!Number.isFinite(val) || val < 0) {
              setDraftStartStr(String(roundTime(component.startTime)));
              return;
            }
            patch({ startTime: Math.max(0, roundTime(val)) });
          };

          const hasPendingDiff =
            Number.isFinite(parsedDraftDuration) &&
            Math.abs(parsedDraftDuration - component.duration) >= 0.05;

          const activeImpact = predictedImpact;
          const totalAfter = activeImpact ? activeImpact.newTotalDuration : totalDuration;
          const totalDelta = roundTime(totalAfter - totalDuration);

          return (
            <div className="space-y-3.5">
              {/* Dedicated Clip Duration Panel */}
              <div className="p-3.5 rounded-2xl bg-[#0B0C0E] border border-[#D4A359]/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-display font-bold text-[#F5F5F7]">
                    <Clock className="w-4 h-4 text-[#D4A359]" />
                    <span>THỜI LƯỢNG CLIP</span>
                  </div>
                  <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                    {sourceDuration
                      ? `Nguồn: ${sourceDuration.toFixed(1)}s`
                      : component.kind === 'video_slot' || component.kind === 'image_slot'
                      ? 'Khung chờ / Tự do'
                      : 'Tự do (Canvas)'}
                  </span>
                </div>

                {/* Current vs Predicted Total Duration Metrics */}
                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2.5 rounded-xl bg-[#14161B] border border-white/8">
                    <div className="text-[10px] text-[#9CA3AF]">Thời lượng hiện tại</div>
                    <div className="text-sm font-mono-tabular font-bold text-[#D4A359] mt-0.5">
                      {component.duration.toFixed(1)}s
                    </div>
                    <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                      {formatReadableDuration(component.duration)}
                    </div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[#14161B] border border-white/8">
                    <div className="text-[10px] text-[#9CA3AF]">Tổng template sau đổi</div>
                    <div className="text-sm font-mono-tabular font-bold text-[#F5F5F7] mt-0.5 flex items-center gap-1.5">
                      <span>{totalAfter.toFixed(1)}s</span>
                      {Math.abs(totalDelta) >= 0.05 && (
                        <span
                          className={`text-[11px] ${
                            totalDelta > 0 ? 'text-emerald-300' : 'text-amber-300'
                          }`}
                        >
                          ({totalDelta > 0 ? '+' : ''}
                          {totalDelta.toFixed(1)}s)
                        </span>
                      )}
                    </div>
                    <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                      {formatReadableDuration(totalAfter)}
                    </div>
                  </div>
                </div>

                {/* Stepper Buttons + Buffered Numeric Seconds Input */}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={effectiveBehavior === 'disallow'}
                    onClick={() => {
                      setLocalValidationErr(null);
                      const nextVal = Math.max(0.3, roundTime(component.duration - 0.5));
                      setDraftDurationStr(String(nextVal));
                      onChangeDurationWithRhythm(component.id, nextVal, { sourceDuration });
                    }}
                    className="min-w-[64px] min-h-[44px] px-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 font-mono-tabular text-xs font-semibold text-[#F5F5F7] flex items-center justify-center gap-1 cursor-pointer shrink-0"
                  >
                    <Minus className="w-3.5 h-3.5" />
                    <span>0.5s</span>
                  </button>

                  <div className="flex-1 min-w-0 relative">
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      disabled={effectiveBehavior === 'disallow'}
                      value={draftDurationStr}
                      aria-label="Thời lượng clip (giây)"
                      onFocus={(e) =>
                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })
                      }
                      onChange={(e) => {
                        setLocalValidationErr(null);
                        setDraftDurationStr(e.target.value);
                      }}
                      onBlur={() => {
                        if (hasPendingDiff) commitDraftDuration(false);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          commitDraftDuration(false);
                        }
                      }}
                      className="w-full min-h-[44px] px-3 pr-7 rounded-xl bg-[#14161B] border border-white/15 focus:border-[#D4A359] focus:outline-none font-mono-tabular text-sm font-bold text-center text-[#F5F5F7] disabled:opacity-45"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] font-mono-tabular text-[#9CA3AF] pointer-events-none">
                      s
                    </span>
                  </div>

                  <button
                    type="button"
                    disabled={effectiveBehavior === 'disallow'}
                    onClick={() => {
                      setLocalValidationErr(null);
                      const nextVal = roundTime(component.duration + 0.5);
                      setDraftDurationStr(String(nextVal));
                      onChangeDurationWithRhythm(component.id, nextVal, { sourceDuration });
                    }}
                    className="min-w-[64px] min-h-[44px] px-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 border border-white/10 font-mono-tabular text-xs font-semibold text-[#F5F5F7] flex items-center justify-center gap-1 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>0.5s</span>
                  </button>
                </div>

                {/* Interactive Range Slider */}
                <div className="space-y-1">
                  <input
                    type="range"
                    min={minD}
                    max={sliderMax}
                    step={0.1}
                    disabled={effectiveBehavior === 'disallow'}
                    value={
                      Number.isFinite(parsedDraftDuration)
                        ? Math.max(minD, Math.min(sliderMax, parsedDraftDuration))
                        : component.duration
                    }
                    aria-label="Thanh trượt thời lượng clip"
                    onChange={(e) => {
                      const val = roundTime(parseFloat(e.target.value));
                      setLocalValidationErr(null);
                      setDraftDurationStr(String(val));
                      onChangeDurationWithRhythm(component.id, val, { sourceDuration });
                    }}
                    className="studio-slider w-full disabled:opacity-45"
                  />
                  <div className="flex justify-between text-[10px] font-mono-tabular text-[#9CA3AF]">
                    <span>Min {minD.toFixed(1)}s</span>
                    <span>Slider Max {sliderMax.toFixed(1)}s</span>
                  </div>
                </div>

                {/* Explicit Apply Button when typing in numeric field + Quick Match Source */}
                {(hasPendingDiff || (sourceDuration && Math.abs(sourceDuration - component.duration) > 0.15)) && (
                  <div className="flex flex-wrap items-center gap-2">
                    {hasPendingDiff && (
                      <button
                        type="button"
                        onClick={() => commitDraftDuration(false)}
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Check className="w-4 h-4 stroke-[2.5]" />
                        <span>Áp dụng {parsedDraftDuration.toFixed(1)}s</span>
                      </button>
                    )}
                    {sourceDuration && Math.abs(sourceDuration - component.duration) > 0.15 && (
                      <button
                        type="button"
                        onClick={() => {
                          const matchVal = roundTime(Math.max(0.3, (sourceDuration - inPt) / speed));
                          setDraftDurationStr(String(matchVal));
                          onChangeDurationWithRhythm(component.id, matchVal, {
                            sourceDuration,
                            ignoreMinMax: true,
                          });
                        }}
                        className="min-h-[44px] px-3 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-semibold text-[#E8C587] cursor-pointer whitespace-nowrap"
                      >
                        Khớp tệp gốc ({sourceDuration.toFixed(1)}s)
                      </button>
                    )}
                  </div>
                )}

                {/* Validation Errors & Disallow One-Tap Unlock */}
                {(localValidationErr || activeImpact?.error) && (
                  <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-[11px] text-red-200 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{localValidationErr || activeImpact?.error}</span>
                    </div>
                    {effectiveBehavior === 'disallow' && onChangeRhythm && (
                      <button
                        type="button"
                        onClick={() =>
                          onChangeRhythm({
                            ...rhythmConfig,
                            timingMode: 'flexible',
                            rippleBehavior: 'shift',
                          })
                        }
                        className="w-full min-h-[40px] px-3 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-bold cursor-pointer"
                      >
                        Chuyển sang Đẩy đoạn sau (Shift) để chỉnh
                      </button>
                    )}
                  </div>
                )}

                {/* Min/Max/Overlap Warning + One-Tap Expand */}
                {activeImpact?.warning && !activeImpact.error && (
                  <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-500/35 text-[11px] text-amber-200 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{activeImpact.warning}</span>
                    </div>
                    {activeImpact.clampedByMinMax && Number.isFinite(parsedDraftDuration) && (
                      <button
                        type="button"
                        onClick={() => commitDraftDuration(true)}
                        className="w-full min-h-[40px] px-3 rounded-lg bg-amber-400/20 border border-amber-400/50 text-amber-100 font-semibold cursor-pointer"
                      >
                        Mở rộng giới hạn Min/Max & Áp dụng {parsedDraftDuration.toFixed(1)}s
                      </button>
                    )}
                  </div>
                )}

                {/* Live Impact Summary when duration changes */}
                {activeImpact && Math.abs(activeImpact.delta) >= 0.05 && !activeImpact.error && (
                  <div className="p-2.5 rounded-xl bg-[#14161B] border border-white/10 text-[11px] text-[#D1D5DB] leading-relaxed space-y-1">
                    {activeImpact.behavior === 'shift' && (
                      <div>
                        <strong className="text-[#D4A359]">Tác động (Shift):</strong>{' '}
                        {activeImpact.shiftedCount > 0
                          ? `Sẽ đẩy ${activeImpact.shiftedCount} layer phía sau (${
                              activeImpact.delta > 0 ? '+' : ''
                            }${activeImpact.delta.toFixed(1)}s)`
                          : 'Không có layer phía sau cần đẩy'}
                        {activeImpact.syncedSpanNames.length > 0
                          ? ` và tự đồng bộ ${activeImpact.syncedSpanNames.join(', ')}.`
                          : '.'}
                      </div>
                    )}
                    {activeImpact.behavior === 'stretch' && (
                      <div>
                        <strong className="text-sky-300">Tác động (Stretch):</strong> Co giãn{' '}
                        {activeImpact.stretchedCount} đoạn sau cùng track để giữ tổng{' '}
                        {activeImpact.newTotalDuration.toFixed(1)}s.
                      </div>
                    )}
                    {activeImpact.behavior === 'keep' && (
                      <div>
                        <strong className="text-amber-300">Tác động (Keep):</strong> Giữ nguyên vị trí các đoạn khác
                        {activeImpact.overlappingCount > 0
                          ? ` (chồng lấn ${activeImpact.overlappingCount} đoạn).`
                          : '.'}
                      </div>
                    )}
                  </div>
                )}

                {/* Layout Behavior Selector directly in Clip Timing Inspector */}
                {onChangeRhythm && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <div className="text-[11px] text-[#9CA3AF] font-medium">
                      Hành vi bố cục khi đổi thời lượng
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'shift', label: 'Đẩy sau (Shift)', desc: 'Nối tiếp mượt' },
                          { id: 'keep', label: 'Giữ chỗ (Keep)', desc: 'Có thể overlap' },
                          { id: 'stretch', label: 'Co giãn (Stretch)', desc: 'Giữ tổng thời gian' },
                          { id: 'disallow', label: 'Khóa cứng', desc: 'Chặn thay đổi' },
                        ] as const
                      ).map((opt) => {
                        const isSelected = effectiveBehavior === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() =>
                              onChangeRhythm({
                                ...rhythmConfig,
                                timingMode: opt.id === 'disallow' ? 'fixed' : 'flexible',
                                rippleBehavior: opt.id,
                              })
                            }
                            className={`min-h-[44px] px-2.5 py-1.5 rounded-xl border text-left transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#F5F5F7]'
                                : 'bg-[#14161B] border-white/10 text-[#9CA3AF] hover:text-[#E5E7EB]'
                            }`}
                          >
                            <div className="text-[11px] font-semibold flex items-center gap-1">
                              {opt.id === 'disallow' && <Lock className="w-3 h-3" />}
                              <span>{opt.label}</span>
                            </div>
                            <div className="text-[10px] opacity-75">{opt.desc}</div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Start Time Stepper */}
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[#9CA3AF]">Điểm bắt đầu trên Timeline</span>
                  <span className="font-mono-tabular font-semibold text-[#F5F5F7]">
                    {component.startTime.toFixed(1)}s → {(component.startTime + component.duration).toFixed(1)}s
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const nextStart = Math.max(0, roundTime(component.startTime - 0.5));
                      setDraftStartStr(String(nextStart));
                      patch({ startTime: nextStart });
                    }}
                    className="min-w-[58px] min-h-[44px] px-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 font-mono-tabular text-xs text-[#F5F5F7] flex items-center justify-center gap-0.5 cursor-pointer"
                  >
                    <Minus className="w-3 h-3" />
                    <span>0.5s</span>
                  </button>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    value={draftStartStr}
                    onFocus={(e) =>
                      e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })
                    }
                    onChange={(e) => setDraftStartStr(e.target.value)}
                    onBlur={commitDraftStart}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDraftStart();
                      }
                    }}
                    className="flex-1 min-h-[44px] px-3 rounded-xl bg-[#14161B] border border-white/10 font-mono-tabular text-center text-[#F5F5F7]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const nextStart = roundTime(component.startTime + 0.5);
                      setDraftStartStr(String(nextStart));
                      patch({ startTime: nextStart });
                    }}
                    className="min-w-[58px] min-h-[44px] px-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 font-mono-tabular text-xs text-[#F5F5F7] flex items-center justify-center gap-0.5 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>0.5s</span>
                  </button>
                </div>
              </div>

              {/* In/Out Trim Points & Min/Max Limits (2-col responsive for mobile clarity) */}
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                <div className="text-[11px] font-semibold text-[#D4A359]">
                  Điểm cắt nguồn (In/Out) &amp; Giới hạn
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">In Point (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0}
                      max={sourceDuration ? Math.max(0, roundTime(sourceDuration - 0.3)) : undefined}
                      value={inPt}
                      onFocus={(e) =>
                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      }
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        if (!Number.isFinite(raw)) return;
                        const clampedIn = Math.max(
                          0,
                          sourceDuration ? Math.min(raw, roundTime(sourceDuration - 0.3)) : raw
                        );
                        patch({
                          inPoint: roundTime(clampedIn),
                          outPoint: roundTime(clampedIn + component.duration * speed),
                        });
                      }}
                      className="w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-[#14161B] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Out Point (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={roundTime(inPt + 0.3)}
                      max={sourceDuration ?? undefined}
                      value={outPt}
                      onFocus={(e) =>
                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      }
                      onChange={(e) => {
                        const raw = parseFloat(e.target.value);
                        if (!Number.isFinite(raw)) return;
                        const boundedOut = sourceDuration
                          ? Math.min(sourceDuration, Math.max(inPt + 0.3, raw))
                          : Math.max(inPt + 0.3, raw);
                        const nextDur = roundTime(Math.max(0.3, (boundedOut - inPt) / speed));
                        patch({ outPoint: roundTime(boundedOut) });
                        onChangeDurationWithRhythm(component.id, nextDur, { sourceDuration });
                      }}
                      className="w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-[#14161B] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Min cho phép (s)</span>
                    <input
                      type="number"
                      step={0.1}
                      min={0.3}
                      value={component.minDuration ?? 0.5}
                      onFocus={(e) =>
                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      }
                      onChange={(e) => {
                        const nextMin = Math.max(0.3, roundTime(Number(e.target.value) || 0.5));
                        const curMax = component.maxDuration ?? 60;
                        patch({
                          minDuration: nextMin,
                          maxDuration: Math.max(nextMin, curMax),
                        });
                      }}
                      className="w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-[#14161B] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Max cho phép (s)</span>
                    <input
                      type="number"
                      step={0.5}
                      min={0.5}
                      value={component.maxDuration ?? 60}
                      onFocus={(e) =>
                        e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                      }
                      onChange={(e) => {
                        const nextMax = Math.max(
                          component.minDuration ?? 0.5,
                          roundTime(Number(e.target.value) || 60)
                        );
                        patch({ maxDuration: nextMax });
                      }}
                      className="w-full min-h-[44px] px-2.5 py-1 rounded-xl bg-[#14161B] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                    />
                  </label>
                </div>

                {(component.kind === 'video_slot' ||
                  component.kind === 'image_slot' ||
                  component.kind === 'intro' ||
                  component.kind === 'outro') && (() => {
                  const isSlowMo50 = Math.abs(speed - 0.5) < 0.02;
                  const applyTemplateSpeed = (rawSpeed: number) => {
                    const nextSpeed = Math.max(0.25, Math.min(4, rawSpeed));
                    const srcSpan = Math.max(
                      0.1,
                      outPt > inPt + 0.05 ? outPt - inPt : component.duration * speed
                    );
                    const nextDuration = roundTime(Math.max(0.3, srcSpan / nextSpeed));
                    const nextOut = roundTime(inPt + srcSpan);
                    patch({
                      speed: nextSpeed,
                      outPoint: nextOut,
                    });
                    onChangeDurationWithRhythm(component.id, nextDuration, {
                      sourceDuration,
                      ignoreMinMax: true,
                    });
                  };
                  return (
                    <div className="space-y-2 pt-1.5 border-t border-white/8">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] text-[#9CA3AF] font-medium">
                          Slow Motion &amp; Tốc độ phát
                        </span>
                        <span className="text-[10px] font-mono-tabular text-[#E8C587]">
                          {speed}x · {component.duration.toFixed(1)}s
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => applyTemplateSpeed(isSlowMo50 ? 1 : 0.5)}
                        className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-left flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                          isSlowMo50
                            ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                            : 'bg-[#14161B] hover:bg-[#1B1E25] border-white/10 text-[#F5F5F7]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold">
                            Slow Motion 50% (0.5x · Mượt)
                          </div>
                          <div className="text-[10px] text-[#9CA3AF]">
                            Làm chậm 50% và kéo dài nhịp slot tự động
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
                      <div className="grid grid-cols-6 gap-1">
                        {[0.25, 0.5, 0.75, 1, 1.5, 2].map((sp) => (
                          <button
                            key={sp}
                            type="button"
                            onClick={() => applyTemplateSpeed(sp)}
                            className={`min-h-[34px] rounded-lg border text-[11px] font-mono-tabular font-semibold cursor-pointer ${
                              Math.abs(speed - sp) < 0.02
                                ? 'bg-[#D4A359]/25 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#14161B] hover:bg-[#1B1E25] border-white/10 text-[#9CA3AF]'
                            }`}
                          >
                            {sp}x
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}
              </div>
            </div>
          );
        })()}

        {/* TAB 3: HÌNH ẢNH, VỊ TRÍ, HIỆU ỨNG & MÀU LUT */}
        {tab === 'visual' && (
          <div className="space-y-4">
            {(component.kind === 'video_slot' ||
              component.kind === 'image_slot' ||
              component.kind === 'intro' ||
              component.kind === 'outro') && (
              <label className="block space-y-1">
                <span className="text-[11px] text-[#9CA3AF]">Cách khớp khung hình (Fit)</span>
                <select
                  value={component.fit ?? 'cover'}
                  onChange={(e) =>
                    patch({ fit: e.target.value as 'cover' | 'contain' | 'fit_width' })
                  }
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                >
                  <option value="cover">Cover (Lấp đầy khung hình)</option>
                  <option value="fit_width">Fit bề ngang (100% chiều rộng)</option>
                  <option value="contain">Contain (Hiện đủ toàn ảnh/video)</option>
                </select>
              </label>
            )}

            {/* Gaussian Blur & Scope for Adjustment Layer */}
            {component.kind === 'effect' && (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-violet-400/25 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-violet-200">
                    Gaussian Blur (Adjustment Layer)
                  </span>
                  <span className="text-[11px] font-mono-tabular text-[#F5F5F7]">
                    {Math.round(component.gaussianBlur ?? 0)} px
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={0.5}
                  value={component.gaussianBlur ?? 0}
                  onChange={(e) => patch({ gaussianBlur: Number(e.target.value) })}
                  className="studio-slider w-full"
                />
                <label className="flex items-center gap-2 text-[11px] text-[#E5E7EB] cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={component.affectText !== false}
                    onChange={(e) => patch({ affectText: e.target.checked })}
                  />
                  <span>Áp dụng hiệu ứng lên cả lớp Chữ / Tiêu đề</span>
                </label>
              </div>
            )}

            {/* Transform Sliders */}
            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-3">
              <div className="text-[11px] font-semibold text-[#D4A359]">
                {component.kind === 'effect'
                  ? 'Độ mạnh tổng (Opacity)'
                  : 'Vị trí, Kích thước & Độ mờ'}
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {component.kind !== 'effect' && (
                  <>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">Vị trí X ({transform.x}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={0.5}
                        value={transform.x}
                        onChange={(e) => {
                          const x = Number(e.target.value);
                          patch({
                            transform: { ...transform, x },
                            textConfig: component.textConfig ? { ...component.textConfig, x } : undefined,
                            overlayConfig: component.overlayConfig
                              ? { ...component.overlayConfig, x }
                              : undefined,
                          });
                        }}
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">Vị trí Y ({transform.y}%)</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={0.5}
                        value={transform.y}
                        onChange={(e) => {
                          const y = Number(e.target.value);
                          patch({
                            transform: { ...transform, y },
                            textConfig: component.textConfig ? { ...component.textConfig, y } : undefined,
                            overlayConfig: component.overlayConfig
                              ? { ...component.overlayConfig, y }
                              : undefined,
                          });
                        }}
                        className="studio-slider w-full"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">
                        Rộng / Scale ({transform.widthPercent}%)
                      </span>
                      <input
                        type="range"
                        min={5}
                        max={160}
                        step={1}
                        value={transform.widthPercent}
                        onChange={(e) => {
                          const widthPercent = Number(e.target.value);
                          patch({
                            transform: { ...transform, widthPercent },
                            overlayConfig: component.overlayConfig
                              ? { ...component.overlayConfig, scale: widthPercent }
                              : undefined,
                          });
                        }}
                        className="studio-slider w-full"
                      />
                    </label>
                  </>
                )}
                <label className={`block space-y-1 ${component.kind === 'effect' ? 'col-span-2' : ''}`}>
                  <span className="text-[10px] text-[#9CA3AF]">
                    Độ mờ ({Math.round(transform.opacity * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.02}
                    value={transform.opacity}
                    onChange={(e) => {
                      const opacity = Number(e.target.value);
                      patch({
                        transform: { ...transform, opacity },
                        overlayConfig: component.overlayConfig
                          ? { ...component.overlayConfig, opacity }
                          : undefined,
                        textConfig: component.textConfig
                          ? { ...component.textConfig, opacity }
                          : undefined,
                      });
                    }}
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            </div>

            {/* Crop Controls */}
            {component.kind !== 'effect' && (
            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
              <div className="text-[11px] font-semibold text-[#D4A359]">Cắt khung (Crop %)</div>
              <div className="grid grid-cols-2 gap-2.5">
                {(['top', 'bottom', 'left', 'right'] as const).map((edge) => (
                  <label key={edge} className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF] capitalize">
                      {edge}: {Math.round(crop[edge] * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={0.42}
                      step={0.01}
                      value={crop[edge]}
                      onChange={(e) =>
                        patch({
                          crop: { ...crop, [edge]: Number(e.target.value) },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                ))}
              </div>
            </div>
            )}

            {/* Transition & Motion Effects */}
            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
              <div className="text-[11px] font-semibold text-[#D4A359]">
                Chuyển cảnh & Hiệu ứng chuyển động
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(() => {
                  const registry = getLiveTransitionRegistry();
                  const optionsList = registry.map((item) => ({
                    id: item.id as TransitionType,
                    label: `${item.nameVi}${item.ffmpegSupported === 'unsupported' ? ' (Chưa hỗ trợ FFmpeg)' : !item.adminEnabled ? ' (Đang tắt)' : ''}`,
                  }));
                  const normIn = normalizeTransitionId(component.transitionIn);
                  const normOut = normalizeTransitionId(component.transitionOut ?? 'none');
                  const endingOptions = optionsList.filter((o) =>
                    ['hard_cut', 'fade', 'fadeblack', 'fadewhite'].includes(o.id)
                  );
                  return (
                    <>
                      <label className="block space-y-1">
                        <span className="text-[10px] text-[#9CA3AF]">Transition Vào</span>
                        <select
                          value={normIn}
                          onChange={(e) =>
                            patch({ transitionIn: e.target.value as TransitionType })
                          }
                          className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                        >
                          {optionsList.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block space-y-1">
                        <span className="text-[10px] text-[#9CA3AF]">Transition Ra</span>
                        <select
                          value={normOut}
                          onChange={(e) =>
                            patch({
                              transitionOut: (e.target.value === 'hard_cut'
                                ? 'none'
                                : e.target.value) as TransitionType,
                            })
                          }
                          className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                        >
                          {endingOptions.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  );
                })()}
              </div>

              <label className="block space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Hiệu ứng Clip</span>
                <select
                  value={component.effect?.preset ?? 'none'}
                  onChange={(e) =>
                    patch({
                      effect: {
                        preset: e.target.value as TemplateEffectType,
                        intensity: component.effect?.intensity ?? 0.65,
                        speed: component.effect?.speed ?? 1,
                      },
                    })
                  }
                  className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                >
                  {EFFECTS.map((ef) => (
                    <option key={ef.id} value={ef.id}>
                      {ef.label}
                    </option>
                  ))}
                </select>
              </label>

              {component.effect && component.effect.preset !== 'none' && (
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">
                      Cường độ ({Math.round(component.effect.intensity * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0.1}
                      max={1}
                      step={0.05}
                      value={component.effect.intensity}
                      onChange={(e) =>
                        patch({
                          effect: {
                            ...component.effect!,
                            intensity: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">
                      Tốc độ ({(component.effect.speed ?? 1).toFixed(1)}x)
                    </span>
                    <input
                      type="range"
                      min={0.3}
                      max={2.5}
                      step={0.1}
                      value={component.effect.speed ?? 1}
                      onChange={(e) =>
                        patch({
                          effect: {
                            ...component.effect!,
                            speed: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>
              )}
            </div>

            {/* 3D Cube LUT & Color Grading */}
            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-[#D4A359]">
                  3D Cube LUT & Chỉnh màu Layer
                </span>
                <label className="flex items-center gap-1.5 text-[11px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(component.lut?.enabled)}
                    onChange={(e) =>
                      patch({
                        lut: {
                          lutId: component.lut?.lutId || luts[0]?.id || '',
                          enabled: e.target.checked,
                          intensity: component.lut?.intensity ?? 0.8,
                        },
                      })
                    }
                  />
                  <span>Bật LUT</span>
                </label>
              </div>
              <select
                value={component.lut?.lutId ?? ''}
                onChange={(e) =>
                  patch({
                    lut: {
                      lutId: e.target.value,
                      enabled: Boolean(e.target.value),
                      intensity: component.lut?.intensity ?? 0.8,
                    },
                  })
                }
                className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
              >
                <option value="">-- Theo màu mặc định / LUT toàn cục --</option>
                {luts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.title} ({l.size}×{l.size}×{l.size})
                  </option>
                ))}
              </select>

              {component.lut?.lutId && (
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[#9CA3AF] font-mono-tabular">
                    <span>Cường độ LUT</span>
                    <span>{Math.round((component.lut?.intensity ?? 0.85) * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={component.lut?.intensity ?? 0.85}
                    onChange={(e) =>
                      patch({
                        lut: {
                          lutId: component.lut?.lutId ?? '',
                          enabled: component.lut?.enabled ?? true,
                          intensity: Number(e.target.value),
                        },
                      })
                    }
                    className="studio-slider w-full"
                  />
                </label>
              )}

              <div className="flex items-center justify-between pt-1">
                <span className="text-[11px] text-[#9CA3AF]">Cân chỉnh ánh sáng / màu</span>
                <button
                  type="button"
                  onClick={() => patch({ colorAdjustments: { ...DEFAULT_COLOR_ADJUSTMENTS } })}
                  className="text-[11px] text-[#D4A359] hover:underline cursor-pointer"
                >
                  Đặt lại màu
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { key: 'exposure', label: 'Exposure', min: -1.5, max: 1.5, step: 0.05 },
                    { key: 'contrast', label: 'Contrast', min: -0.8, max: 0.8, step: 0.05 },
                    { key: 'saturation', label: 'Saturation', min: -1, max: 1, step: 0.05 },
                    { key: 'temperature', label: 'Nhiệt màu', min: -1, max: 1, step: 0.05 },
                  ] as const
                ).map((s) => (
                  <label key={s.key} className="block space-y-0.5">
                    <div className="flex justify-between text-[10px] text-[#9CA3AF] font-mono-tabular">
                      <span>{s.label}</span>
                      <span>{colorAdj[s.key].toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={s.min}
                      max={s.max}
                      step={s.step}
                      value={colorAdj[s.key]}
                      onChange={(e) =>
                        patch({
                          colorAdjustments: {
                            ...colorAdj,
                            [s.key]: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: ÂM THANH & FADE */}
        {tab === 'audio' && (
          <div className="space-y-3">
            <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
              <div className="text-[11px] font-semibold text-[#D4A359]">
                Fade In / Fade Out của Layer
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">
                    Fade In ({component.fadeIn}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={component.fadeIn}
                    onChange={(e) => patch({ fadeIn: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">
                    Fade Out ({component.fadeOut}s)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={component.fadeOut}
                    onChange={(e) => patch({ fadeOut: Number(e.target.value) })}
                    className="studio-slider w-full"
                  />
                </label>
              </div>
            </div>

            {(component.kind === 'video_slot' || component.kind === 'intro' || component.kind === 'outro') && (
              <label className="flex items-center justify-between gap-2 min-h-[44px] px-3 py-2 rounded-xl bg-[#0B0C0E] border border-white/10 cursor-pointer">
                <span className="text-xs text-[#E5E7EB]">
                  Cho phép giữ âm thanh gốc của video thay thế
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(
                    component.replaceableRules?.allowOriginalAudio ?? component.allowOriginalAudio
                  )}
                  onChange={(e) =>
                    patch({
                      allowOriginalAudio: e.target.checked,
                      replaceableRules: component.replaceableRules
                        ? { ...component.replaceableRules, allowOriginalAudio: e.target.checked }
                        : undefined,
                    })
                  }
                />
              </label>
            )}

            {component.kind === 'audio' && component.audioConfig ? (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-3">
                <label className="block space-y-1">
                  <span className="text-[11px] text-[#9CA3AF]">Vai trò âm thanh</span>
                  <select
                    value={component.audioConfig.audioRole ?? 'bgm'}
                    onChange={(e) =>
                      patch({
                        audioConfig: {
                          ...component.audioConfig!,
                          audioRole: e.target.value as AudioRole,
                        },
                      })
                    }
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="bgm">Nhạc nền (BGM)</option>
                    <option value="intro_sfx">Intro Audio / SFX</option>
                    <option value="outro_sfx">Outro Audio / SFX</option>
                    <option value="transition_sfx">Transition SFX</option>
                    <option value="sfx">Hiệu ứng SFX</option>
                    <option value="voice">Lời bình / Thoại</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Âm lượng ({Math.round(component.audioConfig.volume * 100)}%)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={component.audioConfig.volume}
                      onChange={(e) =>
                        patch({
                          audioConfig: {
                            ...component.audioConfig!,
                            volume: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#9CA3AF]">
                      Gain ({(component.audioConfig.gain ?? 1).toFixed(2)}x)
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={2.2}
                      step={0.05}
                      value={component.audioConfig.gain ?? 1}
                      onChange={(e) =>
                        patch({
                          audioConfig: {
                            ...component.audioConfig!,
                            gain: Number(e.target.value),
                          },
                        })
                      }
                      className="studio-slider w-full"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap gap-3 text-xs pt-1">
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(component.audioConfig.loop)}
                      onChange={(e) =>
                        patch({
                          audioConfig: { ...component.audioConfig!, loop: e.target.checked },
                        })
                      }
                    />
                    <span>Lặp lại (Loop)</span>
                  </label>
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(component.audioConfig.duckingEnabled)}
                      onChange={(e) =>
                        patch({
                          audioConfig: {
                            ...component.audioConfig!,
                            duckingEnabled: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>Tự giảm nhạc (Ducking)</span>
                  </label>
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={component.audioConfig.muted}
                      onChange={(e) =>
                        patch({
                          audioConfig: { ...component.audioConfig!, muted: e.target.checked },
                        })
                      }
                    />
                    <span>Tắt tiếng</span>
                  </label>
                </div>
              </div>
            ) : (
              <div className="text-[11px] text-[#9CA3AF]">
                Mẹo: Để thêm hoặc phân tích nhịp beat nhạc nền, mở bảng <strong className="text-[#D4A359]">Nhạc & Beat</strong> trên thanh công cụ Admin.
              </div>
            )}
          </div>
        )}

        {/* TAB 5: QUYỀN CHỈNH SỬA (5-LEVEL RBAC) */}
        {tab === 'permissions' && (
          <div className="space-y-3">
            {tracks.find((t) => t.id === component.trackId)?.locked && (
              <div className="p-2.5 rounded-xl bg-amber-500/15 border border-amber-400/40 text-[11px] text-amber-200 flex items-start gap-2">
                <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                <span>
                  Track chứa layer này đang bị khóa trên Timeline. Mọi chỉnh sửa từ người dùng sẽ bị vô hiệu hóa cho đến khi bạn mở khóa Track.
                </span>
              </div>
            )}

            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[#D4A359]">
                Cấp độ phân quyền Layer (5 cấp)
              </div>
              {PERMISSIONS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setPermission(p.id)}
                  className={`w-full min-h-[48px] text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                    perm === p.id
                      ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                      : 'bg-[#0B0C0E] border-white/10 text-[#9CA3AF] hover:border-white/25'
                  }`}
                >
                  <div className="text-xs font-semibold">{p.label}</div>
                  <div className="text-[11px] opacity-80 mt-0.5">{p.desc}</div>
                </button>
              ))}
            </div>

            {perm === 'replaceable' && component.replaceableRules && (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
                <div className="text-[11px] font-semibold text-emerald-300">
                  Quy tắc Slot Thay thế
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Loại tệp cho phép</span>
                    <select
                      value={component.replaceableRules.allowedMedia}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            allowedMedia: e.target.value as 'video' | 'image' | 'both',
                          },
                        })
                      }
                      className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                    >
                      <option value="both">Video & Hình ảnh</option>
                      <option value="video">Chỉ Video</option>
                      <option value="image">Chỉ Hình ảnh</option>
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Tỷ lệ yêu cầu</span>
                    <select
                      value={component.replaceableRules.requiredAspectRatio ?? 'any'}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            requiredAspectRatio: e.target.value as 'any' | '16:9' | '9:16' | '4:5' | '1:1',
                          },
                        })
                      }
                      className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
                    >
                      <option value="any">Bất kỳ</option>
                      <option value="16:9">16:9 Ngang</option>
                      <option value="9:16">9:16 Dọc</option>
                      <option value="4:5">4:5 Feed</option>
                      <option value="1:1">1:1 Vuông</option>
                    </select>
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Độ dài tối thiểu (s)</span>
                    <input
                      type="number"
                      step={0.5}
                      min={0.5}
                      value={component.replaceableRules.minDuration}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            minDuration: Math.max(0.5, Number(e.target.value) || 0.5),
                          },
                        })
                      }
                      className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 font-mono-tabular"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">Độ dài tối đa (s)</span>
                    <input
                      type="number"
                      step={0.5}
                      min={1}
                      value={component.replaceableRules.maxDuration}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            maxDuration: Math.max(1, Number(e.target.value) || 10),
                          },
                        })
                      }
                      className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 font-mono-tabular"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px] pt-1">
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={component.replaceableRules.allowTrim}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            allowTrim: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>Cho cắt đoạn (Trim)</span>
                  </label>
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={component.replaceableRules.allowCrop}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            allowCrop: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>Cho chỉnh khung/crop</span>
                  </label>
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={component.replaceableRules.allowOriginalAudio}
                      onChange={(e) =>
                        patch({
                          allowOriginalAudio: e.target.checked,
                          replaceableRules: {
                            ...component.replaceableRules!,
                            allowOriginalAudio: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>Cho giữ tiếng gốc</span>
                  </label>
                  <label className="flex items-center gap-2 min-h-[36px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={component.replaceableRules.allowMultiFootage}
                      onChange={(e) =>
                        patch({
                          replaceableRules: {
                            ...component.replaceableRules!,
                            allowMultiFootage: e.target.checked,
                          },
                        })
                      }
                    />
                    <span>Cho ghép nhiều footage</span>
                  </label>
                </div>
              </div>
            )}

            {perm === 'editable' && (
              <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5 text-[11px]">
                <div className="font-semibold text-sky-300">Giới hạn quyền Editable</div>
                {component.kind === 'text' && (
                  <>
                    <label className="flex items-center gap-2 min-h-[34px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={component.editableRules?.allowTextEdit !== false}
                        onChange={(e) =>
                          patch({
                            editableRules: {
                              ...component.editableRules,
                              allowTextEdit: e.target.checked,
                            },
                          })
                        }
                      />
                      <span>Cho phép người dùng sửa nội dung chữ</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[34px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={component.editableRules?.allowTransform !== false}
                        onChange={(e) =>
                          patch({
                            editableRules: {
                              ...component.editableRules,
                              allowTransform: e.target.checked,
                            },
                          })
                        }
                      />
                      <span>Cho phép kéo vị trí & đổi cỡ trên video</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[34px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={component.editableRules?.allowColorChange !== false}
                        onChange={(e) =>
                          patch({
                            editableRules: {
                              ...component.editableRules,
                              allowColorChange: e.target.checked,
                            },
                          })
                        }
                      />
                      <span>Cho phép đổi màu sắc</span>
                    </label>
                    <label className="block space-y-1">
                      <span className="text-[10px] text-[#9CA3AF]">Số ký tự tối đa</span>
                      <input
                        type="number"
                        min={10}
                        max={500}
                        value={component.editableRules?.maxTextLength ?? 140}
                        onChange={(e) =>
                          patch({
                            editableRules: {
                              ...component.editableRules,
                              maxTextLength: Math.max(10, Number(e.target.value) || 140),
                            },
                          })
                        }
                        className="w-full min-h-[38px] px-2 py-1 rounded-lg bg-[#14161B] border border-white/10 font-mono-tabular"
                      />
                    </label>
                  </>
                )}
                {component.kind === 'audio' && (
                  <>
                    <label className="flex items-center gap-2 min-h-[34px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={component.editableRules?.allowAudioVolume !== false}
                        onChange={(e) =>
                          patch({
                            editableRules: {
                              ...component.editableRules,
                              allowAudioVolume: e.target.checked,
                            },
                          })
                        }
                      />
                      <span>Cho phép người dùng chỉnh âm lượng</span>
                    </label>
                    <label className="flex items-center gap-2 min-h-[34px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={component.editableRules?.allowAudioReplace !== false}
                        onChange={(e) =>
                          patch({
                            editableRules: {
                              ...component.editableRules,
                              allowAudioReplace: e.target.checked,
                            },
                          })
                        }
                      />
                      <span>Cho phép người dùng thay file nhạc khác</span>
                    </label>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
