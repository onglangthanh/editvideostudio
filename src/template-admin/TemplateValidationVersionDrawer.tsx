import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  GitCompare,
  Globe,
  History,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import { SIMPLE_LUT_PRESETS_META } from '../color-engine/lutPresets';
import { TemplateValidationReport } from '../template-studio/templateValidator';
import { TitleAnimationPresetId } from '../types/studio';
import {
  ClipPermissionLevel,
  CubeLutAsset,
  TemplatePublishingConfig,
  TemplateSimpleEditorConfig,
  TemplateStatus,
  TemplateVersionSnapshot,
  TemplateVisibility,
  TitleDesignTemplate,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
  resolveComponentPermission,
} from '../types/template';
import { getAvailableTitleAnimationPresets } from '../utils/titleAnimationEngine';
import {
  BulkTemplateLockAction,
  TemplateLockQuickMenu,
} from './TemplateLockQuickMenu';

interface TemplateValidationVersionDrawerProps {
  template: VideoTemplateDefinition;
  validation: TemplateValidationReport;
  versions: TemplateVersionSnapshot[];
  luts?: CubeLutAsset[];
  titleTemplates?: TitleDesignTemplate[];
  onSelectComponent: (id: string) => void;
  onChangeStatusAndPublishing: (
    status: TemplateStatus,
    publishing: TemplatePublishingConfig
  ) => void;
  onChangeSimpleEditorConfig?: (next: TemplateSimpleEditorConfig) => void;
  onSaveVersionSnapshot: (note: string) => Promise<void>;
  onRestoreVersion: (snap: TemplateVersionSnapshot) => Promise<void>;
  onPublishTemplate: () => Promise<void>;
  onBulkLockAction?: (action: BulkTemplateLockAction) => void;
  onChangeComponentPermission?: (
    compId: string,
    permission: ClipPermissionLevel
  ) => void;
  onOpenTitleEffectsManager?: () => void;
}

export const TemplateValidationVersionDrawer: React.FC<
  TemplateValidationVersionDrawerProps
> = ({
  template,
  validation,
  versions,
  luts = [],
  titleTemplates = [],
  onSelectComponent,
  onChangeStatusAndPublishing,
  onChangeSimpleEditorConfig,
  onSaveVersionSnapshot,
  onRestoreVersion,
  onPublishTemplate,
  onBulkLockAction,
  onChangeComponentPermission,
  onOpenTitleEffectsManager,
}) => {
  const [versionNote, setVersionNote] = useState('');
  const [compareVersionId, setCompareVersionId] = useState<string>('');
  const [savingVersion, setSavingVersion] = useState(false);

  const normalizedTemplate = useMemo(
    () => normalizeTemplateDefinition(template),
    [template]
  );

  const simpleCfg = normalizedTemplate.simpleEditorConfig!;

  const publishing = template.publishing ?? {
    visibility: 'public' as TemplateVisibility,
    authorizedUsers: [],
    allowDuplicateAsDraft: true,
    allowTimelineEdit: true,
    allowAspectRatioSwitch: true,
    allowExport: true,
  };

  const compareTarget = useMemo(
    () => versions.find((v) => v.id === compareVersionId) ?? null,
    [versions, compareVersionId]
  );

  const lockedLayerCount = useMemo(() => {
    const lockedTrackIds = new Set(
      (template.tracks ?? []).filter((t) => t.locked).map((t) => t.id)
    );
    return template.components.filter((c) => {
      const p = resolveComponentPermission(c);
      return p === 'locked' || p === 'admin_only' || lockedTrackIds.has(c.trackId);
    }).length;
  }, [template.components, template.tracks]);

  const enabledTitleTemplates = useMemo(
    () => titleTemplates.filter((t) => t.enabled),
    [titleTemplates]
  );

  const updateSimple = (partial: Partial<TemplateSimpleEditorConfig>) => {
    if (!onChangeSimpleEditorConfig) return;
    onChangeSimpleEditorConfig({
      ...simpleCfg,
      ...partial,
    });
  };

  const handleSaveSnapshot = async () => {
    setSavingVersion(true);
    try {
      await onSaveVersionSnapshot(
        versionNote.trim() || `Lưu bản kiểm tra v${(template.version ?? 1) + 1}`
      );
      setVersionNote('');
    } finally {
      setSavingVersion(false);
    }
  };

  return (
    <div className="p-3.5 space-y-4 overflow-y-auto h-full text-xs">
      {/* Pre-Publish Validation */}
      <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2">
        <div className="flex items-center justify-between">
          <span className="font-display font-bold text-[#F5F5F7]">
            Kiểm tra trước xuất bản (Validation)
          </span>
          {validation.validForPublish ? (
            <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Sẵn sàng
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-red-400 flex items-center gap-1">
              <AlertCircle className="w-3.5 h-3.5" />
              {validation.errors.length} lỗi chặn
            </span>
          )}
        </div>

        {validation.errors.map((err) => (
          <button
            key={err.id}
            type="button"
            onClick={() => err.componentId && onSelectComponent(err.componentId)}
            className="w-full text-left p-2 rounded-lg bg-red-500/15 border border-red-500/35 text-[11px] text-red-200 flex items-start gap-2 cursor-pointer"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{err.message}</span>
          </button>
        ))}

        {validation.warnings.map((w) => (
          <button
            key={w.id}
            type="button"
            onClick={() => w.componentId && onSelectComponent(w.componentId)}
            className="w-full text-left p-2 rounded-lg bg-amber-500/12 border border-amber-500/30 text-[11px] text-amber-200 flex items-start gap-2 cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{w.message}</span>
          </button>
        ))}

        {validation.errors.length === 0 && validation.warnings.length === 0 && (
          <div className="text-[11px] text-[#9CA3AF]">
            Tất cả 11 hạng mục kiểm tra cấu trúc, tài nguyên, LUT, âm thanh và phân quyền đều hợp lệ.
          </div>
        )}
      </div>

      {/* Publishing & Access Controls */}
      <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
              <span className="truncate">Xuất bản & Phân quyền hiển thị</span>
            </div>
            <div className="text-[11px] font-mono-tabular text-[#9CA3AF] mt-0.5">
              {lockedLayerCount}/{template.components.length} lớp đang khóa · Timeline:{' '}
              {publishing.allowTimelineEdit ? 'Mở' : 'Khóa'}
            </div>
          </div>

          <TemplateLockQuickMenu
            allComponents={template.components}
            onBulkLockAction={onBulkLockAction}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[10px] text-[#9CA3AF]">Trạng thái</span>
            <select
              value={template.status ?? 'draft'}
              onChange={(e) =>
                onChangeStatusAndPublishing(
                  e.target.value as TemplateStatus,
                  publishing
                )
              }
              className="w-full px-2 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
            >
              <option value="draft">Draft (Bản nháp)</option>
              <option value="published">Published (Đã xuất bản)</option>
              <option value="archived">Archived (Lưu trữ)</option>
            </select>
          </label>

          <label className="block space-y-1">
            <span className="text-[10px] text-[#9CA3AF]">Phạm vi sử dụng</span>
            <select
              value={publishing.visibility}
              onChange={(e) =>
                onChangeStatusAndPublishing(template.status ?? 'draft', {
                  ...publishing,
                  visibility: e.target.value as TemplateVisibility,
                })
              }
              className="w-full px-2 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
            >
              <option value="public">Công khai toàn bộ nhân sự</option>
              <option value="authorized">Nhân sự được cấp quyền</option>
              <option value="admin_only">Chỉ Admin thấy</option>
            </select>
          </label>
        </div>

        {publishing.visibility === 'authorized' && (
          <label className="block space-y-1">
            <span className="text-[10px] text-[#9CA3AF]">
              Danh sách mã nhân sự được phép (phân cách dấu phẩy)
            </span>
            <input
              type="text"
              value={publishing.authorizedUsers.join(', ')}
              onChange={(e) =>
                onChangeStatusAndPublishing(template.status ?? 'draft', {
                  ...publishing,
                  authorizedUsers: e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
              placeholder="VD: media01, marketing, thienlinh_b2b"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
            />
          </label>
        )}

        <div className="grid grid-cols-2 gap-1.5 text-[11px]">
          <label className="col-span-2 flex items-center justify-between gap-2 p-2 rounded-lg bg-[#14161B] border border-white/10 cursor-pointer">
            <span className="font-medium text-[#F5F5F7]">
              Hiển thị trên Màn hình chính (Home)
            </span>
            <input
              type="checkbox"
              checked={publishing.isHomeFeatured !== false}
              onChange={(e) =>
                onChangeStatusAndPublishing(template.status ?? 'draft', {
                  ...publishing,
                  isHomeFeatured: e.target.checked,
                })
              }
            />
          </label>
          {(template.status !== 'published' || publishing.visibility === 'admin_only') && (
            <div className="col-span-2 px-2 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/25 text-[10.5px] text-amber-200">
              {template.status !== 'published'
                ? 'Mẫu đang ở trạng thái Bản nháp/Lưu trữ nên chưa xuất hiện trên Home.'
                : 'Phạm vi "Chỉ Admin thấy" không hiển thị trên Home công khai.'}
            </div>
          )}
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={publishing.allowTimelineEdit}
              onChange={(e) =>
                onChangeStatusAndPublishing(template.status ?? 'draft', {
                  ...publishing,
                  allowTimelineEdit: e.target.checked,
                })
              }
            />
            <span>Cho mở Timeline Editor</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={publishing.allowAspectRatioSwitch}
              onChange={(e) =>
                onChangeStatusAndPublishing(template.status ?? 'draft', {
                  ...publishing,
                  allowAspectRatioSwitch: e.target.checked,
                })
              }
            />
            <span>Cho đổi tỷ lệ 16:9 / 9:16</span>
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input
              type="checkbox"
              checked={publishing.allowExport}
              onChange={(e) =>
                onChangeStatusAndPublishing(template.status ?? 'draft', {
                  ...publishing,
                  allowExport: e.target.checked,
                })
              }
            />
            <span>Cho phép xuất MP4</span>
          </label>
        </div>

        <button
          type="button"
          disabled={!validation.validForPublish}
          onClick={() => void onPublishTemplate()}
          className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#0B0C0E] cursor-pointer"
        >
          {validation.validForPublish
            ? `Xuất bản Template (v${template.version ?? 1})`
            : 'Sửa lỗi Validation trước khi xuất bản'}
        </button>
      </div>

      {/* Per-Template User Simple Editor Permissions */}
      {onChangeSimpleEditorConfig && (
        <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
          <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
            <SlidersHorizontal className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Quyền Bảng Người dùng (Simple Mode)</span>
          </div>
          <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
            Quyết định những khu vực người dùng được phép tùy chỉnh khi mở mẫu này. Các layer đã Khóa trên Timeline luôn được bảo toàn.
          </p>

          <div className="space-y-1.5 text-[11px]">
            <label className="flex items-center justify-between gap-2 p-2 rounded-lg bg-[#14161B] border border-white/8 cursor-pointer">
              <span>Thay thế Video / Ảnh Slots</span>
              <input
                type="checkbox"
                checked={simpleCfg.allowVideoReplace}
                onChange={(e) => updateSimple({ allowVideoReplace: e.target.checked })}
              />
            </label>

            <div className="p-2 rounded-lg bg-[#14161B] border border-white/8 space-y-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Chỉnh Color Grading (Tông màu)</span>
                <input
                  type="checkbox"
                  checked={simpleCfg.allowColorLook}
                  onChange={(e) => updateSimple({ allowColorLook: e.target.checked })}
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[10px] text-[#9CA3AF]">Màu / LUT mặc định của mẫu</span>
                <select
                  value={simpleCfg.defaultLutId ?? 'lut_preset_original'}
                  onChange={(e) => updateSimple({ defaultLutId: e.target.value })}
                  className="w-full min-h-[34px] px-2 py-1 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#F5F5F7]"
                >
                  {SIMPLE_LUT_PRESETS_META.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  {luts.map((l) => (
                    <option key={l.id} value={l.id}>
                      [LUT] {l.title}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="p-2 rounded-lg bg-[#14161B] border border-white/8 space-y-1.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Sửa Tiêu đề &amp; Vị trí chữ</span>
                <input
                  type="checkbox"
                  checked={simpleCfg.allowTitleCustomization}
                  onChange={(e) =>
                    updateSimple({ allowTitleCustomization: e.target.checked })
                  }
                />
              </label>
              {simpleCfg.allowTitleCustomization && (
                <div className="space-y-2 pl-3 pt-1 border-t border-white/6">
                  <label className="flex items-center justify-between gap-2 text-[#D1D5DB] cursor-pointer">
                    <span>Cho phép sửa Tiêu đề phụ</span>
                    <input
                      type="checkbox"
                      checked={simpleCfg.allowSecondaryTitle}
                      onChange={(e) =>
                        updateSimple({ allowSecondaryTitle: e.target.checked })
                      }
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[10px] text-[#9CA3AF]">
                      Hiệu ứng chữ mặc định
                    </span>
                    <select
                      value={simpleCfg.defaultTitleAnimationPreset ?? 'fade_in_out'}
                      onChange={(e) =>
                        updateSimple({
                          defaultTitleAnimationPreset: e.target.value as TitleAnimationPresetId,
                        })
                      }
                      className="w-full min-h-[32px] px-2 py-1 rounded-lg bg-[#0B0C0E] border border-white/10 text-[11px] text-[#F5F5F7]"
                    >
                      {getAvailableTitleAnimationPresets().map((fx) => (
                        <option key={fx.id} value={fx.id}>
                          {fx.label}
                          {fx.isCustom ? ' [Code]' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                  {onOpenTitleEffectsManager && (
                    <button
                      type="button"
                      onClick={onOpenTitleEffectsManager}
                      className="w-full min-h-[30px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-[#191C23] border border-[#D4A359]/35 text-[10.5px] font-semibold text-[#D4A359] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Quản lý &amp; Tạo hiệu ứng chữ (Code)</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="p-2 rounded-lg bg-[#14161B] border border-white/8 space-y-1.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Đổi Nhạc nền (Background Music)</span>
                <input
                  type="checkbox"
                  checked={simpleCfg.allowMusicCustomization}
                  onChange={(e) =>
                    updateSimple({ allowMusicCustomization: e.target.checked })
                  }
                />
              </label>
              {simpleCfg.allowMusicCustomization && (
                <label className="flex items-center justify-between gap-2 pl-3 pt-1 border-t border-white/6 text-[#D1D5DB] cursor-pointer">
                  <span>Cho bật/tắt Tự giảm nhạc (Ducking)</span>
                  <input
                    type="checkbox"
                    checked={simpleCfg.allowDuckingConfig}
                    onChange={(e) =>
                      updateSimple({ allowDuckingConfig: e.target.checked })
                    }
                  />
                </label>
              )}
            </div>

            <div className="p-2 rounded-lg bg-[#14161B] border border-white/8 space-y-2">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Khu vực Mark (Title mẫu &amp; Logo)</span>
                <input
                  type="checkbox"
                  checked={simpleCfg.allowBrandInfo}
                  onChange={(e) => updateSimple({ allowBrandInfo: e.target.checked })}
                />
              </label>

              {simpleCfg.allowBrandInfo && enabledTitleTemplates.length > 0 && (
                <div className="pt-1.5 border-t border-white/6 space-y-1.5">
                  <div className="flex items-center justify-between gap-1 text-[10px] text-[#9CA3AF]">
                    <span>
                      Giới hạn Mẫu Title cho Mark (
                      {simpleCfg.allowedMarkTemplateIds
                        ? `${simpleCfg.allowedMarkTemplateIds.length} đã chọn`
                        : 'Mặc định theo kho'}
                      )
                    </span>
                    {simpleCfg.allowedMarkTemplateIds && (
                      <button
                        type="button"
                        onClick={() =>
                          updateSimple({ allowedMarkTemplateIds: undefined })
                        }
                        className="text-[#D4A359] hover:underline cursor-pointer"
                      >
                        Mặc định
                      </button>
                    )}
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 pr-1">
                    {enabledTitleTemplates.map((tpl) => {
                      const activeIds = simpleCfg.allowedMarkTemplateIds;
                      const isChecked = activeIds
                        ? activeIds.includes(tpl.id)
                        : true;
                      return (
                        <label
                          key={tpl.id}
                          className="flex items-center justify-between gap-2 text-[10.5px] text-[#E5E7EB] cursor-pointer"
                        >
                          <span className="truncate">{tpl.name}</span>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              const base =
                                activeIds ??
                                enabledTitleTemplates.map((t) => t.id);
                              const nextIds = e.target.checked
                                ? Array.from(new Set([...base, tpl.id])).slice(0, 5)
                                : base.filter((id) => id !== tpl.id);
                              updateSimple({ allowedMarkTemplateIds: nextIds });
                            }}
                          />
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="p-2 rounded-lg bg-[#14161B] border border-white/8 space-y-1.5">
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span>Hiện thẻ "Thành phần đã khóa"</span>
                <input
                  type="checkbox"
                  checked={simpleCfg.hasLockedVoiceOrSubtitles !== false}
                  onChange={(e) =>
                    updateSimple({ hasLockedVoiceOrSubtitles: e.target.checked })
                  }
                />
              </label>
              <label className="flex items-center justify-between gap-2 pl-3 pt-1 border-t border-white/6 text-[#D1D5DB] cursor-pointer">
                <span>Cho người dùng ẩn/hiện Phụ đề</span>
                <input
                  type="checkbox"
                  checked={Boolean(simpleCfg.allowSubtitleVisibilityToggle)}
                  onChange={(e) =>
                    updateSimple({
                      allowSubtitleVisibilityToggle: e.target.checked,
                    })
                  }
                />
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Per-Layer Component Permissions */}
      {onChangeComponentPermission && (
        <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="font-display font-bold text-[#F5F5F7]">
              Phân quyền từng Layer ({template.components.length})
            </div>
            <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
              Chọn để nhảy tới Timeline
            </span>
          </div>

          {template.components.length === 0 ? (
            <div className="text-[11px] text-[#9CA3AF] py-1">
              Chưa có layer nào trên Timeline. Hãy thêm video, chữ hoặc âm thanh tại tab Timeline &amp; Layer.
            </div>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto pr-0.5">
              {template.components.map((comp) => {
                const perm = resolveComponentPermission(comp);
                const kindLabel =
                  comp.kind === 'video_slot'
                    ? 'Video'
                    : comp.kind === 'image_slot'
                      ? 'Ảnh'
                      : comp.kind === 'text'
                        ? 'Chữ'
                        : comp.kind === 'overlay'
                          ? 'Overlay'
                          : comp.kind === 'audio'
                            ? 'Âm thanh'
                            : comp.kind === 'effect'
                              ? 'Hiệu ứng'
                              : comp.kind === 'intro'
                                ? 'Intro'
                                : 'Outro';
                return (
                  <div
                    key={comp.id}
                    className="p-2 rounded-lg bg-[#14161B] border border-white/8 flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectComponent(comp.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer group"
                      title="Chọn layer này trên Timeline & Layer"
                    >
                      <div className="text-[11px] font-semibold text-[#F5F5F7] group-hover:text-[#D4A359] truncate">
                        {comp.name}
                      </div>
                      <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                        {kindLabel} · {comp.startTime.toFixed(1)}s–
                        {(comp.startTime + comp.duration).toFixed(1)}s
                      </div>
                    </button>
                    <select
                      value={perm}
                      aria-label={`Phân quyền ${comp.name}`}
                      onChange={(e) =>
                        onChangeComponentPermission(
                          comp.id,
                          e.target.value as ClipPermissionLevel
                        )
                      }
                      className="min-h-[30px] px-2 py-1 rounded-lg bg-[#0B0C0E] border border-white/12 text-[10.5px] font-medium text-[#E5E7EB] shrink-0"
                    >
                      <option value="locked">Khóa cứng</option>
                      <option value="replaceable">Cho thay thế</option>
                      <option value="editable">Cho sửa chữ/âm</option>
                      <option value="optional">Tùy chọn</option>
                      <option value="admin_only">Chỉ Admin</option>
                    </select>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Version History & Diff Compare */}
      <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/10 space-y-2.5">
        <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
          <History className="w-3.5 h-3.5 text-[#D4A359]" />
          <span>Quản lý Phiên bản ({versions.length})</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <input
            type="text"
            value={versionNote}
            onChange={(e) => setVersionNote(e.target.value)}
            placeholder="Ghi chú phiên bản (VD: Thêm LUT WarmWood)"
            className="min-h-[42px] sm:min-h-[36px] flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-[#14161B] border border-white/10 text-[#F5F5F7]"
          />
          <button
            type="button"
            disabled={savingVersion}
            onClick={() => void handleSaveSnapshot()}
            className="min-h-[42px] sm:min-h-[36px] px-3 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-[#D4A359]/40 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Lưu bản</span>
          </button>
        </div>

        {versions.length > 0 && (
          <div className="space-y-1.5 max-h-44 overflow-y-auto">
            {versions.map((v) => (
              <div
                key={v.id}
                className="p-2 rounded-lg bg-[#14161B] border border-white/8 flex items-center justify-between gap-2"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#F5F5F7] truncate">
                    v{v.version} · {v.note}
                  </div>
                  <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                    {new Date(v.createdAt).toLocaleString('vi-VN')} · {v.createdBy}
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      setCompareVersionId((prev) => (prev === v.id ? '' : v.id))
                    }
                    title="So sánh với bản hiện tại"
                    className={`p-1.5 rounded hover:bg-white/10 cursor-pointer ${
                      compareVersionId === v.id ? 'text-[#D4A359]' : 'text-[#9CA3AF]'
                    }`}
                  >
                    <GitCompare className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void onRestoreVersion(v)}
                    title="Khôi phục phiên bản này"
                    className="p-1.5 rounded hover:bg-white/10 text-[#E5E7EB] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {compareTarget && (
          <div className="p-2.5 rounded-lg bg-[#14161B] border border-[#D4A359]/40 space-y-1 text-[11px] font-mono-tabular">
            <div className="font-sans font-semibold text-[#D4A359]">
              So sánh v{compareTarget.version} vs Bản đang sửa
            </div>
            <div>
              Layers: {compareTarget.snapshot.components.length} →{' '}
              {template.components.length}
            </div>
            <div>
              Thời lượng: {compareTarget.snapshot.totalDuration}s →{' '}
              {template.totalDuration}s
            </div>
            <div>
              BPM: {compareTarget.snapshot.rhythmConfig?.bpm ?? 120} →{' '}
              {template.rhythmConfig?.bpm ?? 120}
            </div>
            <div>
              LUT: {compareTarget.snapshot.globalColor?.lut?.lutId || 'Không'} →{' '}
              {template.globalColor?.lut?.lutId || 'Không'}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
