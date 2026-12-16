import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ban, ChevronLeft, ChevronRight, Crown, Lock, Sparkles } from 'lucide-react';
import {
  TitleAnimationCategory,
  TitleAnimationConfig,
  TitleAnimationPresetId,
} from '../types/studio';
import {
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  TitleTemplateAccessConfig,
} from '../types/template';
import {
  getStudioSessionInfo,
  repoGetTitleTemplateAccessConfig,
  subscribeStudioSession,
  subscribeTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import { evaluateTitleAnimationAccess } from '../utils/fontAccessControl';
import {
  TITLE_ANIMATION_CATEGORIES,
  getAvailableTitleAnimationPresets,
  getTitleAnimationPresetConfig,
  subscribeCustomTitleAnimations,
} from '../utils/titleAnimationEngine';
import { LiveTitleEffectPreview } from '../template-studio/simple-editor/LiveTitleEffectPreview';

interface TitleAnimationPickerProps {
  value: TitleAnimationPresetId;
  allowNone?: boolean;
  allowedPresets?: TitleAnimationPresetId[];
  previewText?: string;
  theme?: 'dark' | 'navy';
  columns?: 2 | 3 | 4;
  pageSize?: number;
  animationConfig?: TitleAnimationConfig;
  showTimingControls?: boolean;
  disabled?: boolean;
  title?: string;
  accessConfig?: TitleTemplateAccessConfig;
  isAdmin?: boolean;
  onChangePreset: (preset: TitleAnimationPresetId) => void;
  onChangeTiming?: (patch: Partial<TitleAnimationConfig>) => void;
}

const SHORT_CATEGORY_LABELS: Record<TitleAnimationCategory, string> = {
  mask: 'Mask',
  popup: 'Popup',
  typewriter: 'Máy chữ',
  trimpath: 'Trim Path',
  motion: 'Chuyển động',
  fade: 'Mờ dần',
  custom: 'Tùy chỉnh',
};

export const TitleAnimationPicker: React.FC<TitleAnimationPickerProps> = ({
  value,
  allowNone = false,
  allowedPresets,
  previewText = 'TIÊU ĐỀ MẪU',
  theme = 'dark',
  columns = 2,
  pageSize = 6,
  animationConfig,
  showTimingControls = false,
  disabled = false,
  title = 'Hiệu ứng Animation Tiêu đề',
  accessConfig: propAccessConfig,
  isAdmin: propIsAdmin,
  onChangePreset,
  onChangeTiming,
}) => {
  const [registryTick, setRegistryTick] = useState(0);
  const [loadedAccess, setLoadedAccess] = useState<TitleTemplateAccessConfig>(
    DEFAULT_TITLE_TEMPLATE_ACCESS
  );
  const [sessionInfo, setSessionInfo] = useState(() => getStudioSessionInfo());
  const [categoryFilter, setCategoryFilter] = useState<'all' | TitleAnimationCategory>('all');
  const [permissionNotice, setPermissionNotice] = useState<string | null>(null);

  useEffect(() => {
    return subscribeCustomTitleAnimations(() => setRegistryTick((v) => v + 1));
  }, []);

  useEffect(() => {
    setSessionInfo(getStudioSessionInfo());
    return subscribeStudioSession((next) => setSessionInfo(next));
  }, []);

  useEffect(() => {
    if (propAccessConfig) return;
    let active = true;
    repoGetTitleTemplateAccessConfig()
      .then((cfg) => {
        if (active) setLoadedAccess(cfg);
      })
      .catch(() => {});
    const unsub = subscribeTitleTemplateAccessConfig((cfg) => {
      if (active) setLoadedAccess(cfg);
    });
    return () => {
      active = false;
      unsub();
    };
  }, [propAccessConfig]);

  const effectiveAccessConfig = propAccessConfig ?? loadedAccess;
  const effectiveIsAdmin = propIsAdmin ?? sessionInfo.isAdmin;

  const rawPresets = useMemo(
    () => getAvailableTitleAnimationPresets(allowedPresets),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allowedPresets, registryTick]
  );

  const visibleWithPermissions = useMemo(() => {
    return rawPresets
      .map((preset) => {
        const perm = evaluateTitleAnimationAccess(preset.id, effectiveAccessConfig, {
          isAdmin: effectiveIsAdmin,
          username: sessionInfo.username,
        });
        return { preset, perm };
      })
      .filter(({ perm }) => effectiveIsAdmin || perm.rule.scope !== 'admin_only');
  }, [rawPresets, effectiveAccessConfig, effectiveIsAdmin, sessionInfo.username]);

  const presets = useMemo(() => {
    if (categoryFilter === 'all') return visibleWithPermissions;
    return visibleWithPermissions.filter(({ preset }) => preset.category === categoryFilter);
  }, [visibleWithPermissions, categoryFilter]);

  const availableCategoryIds = useMemo(() => {
    const present = new Set(visibleWithPermissions.map(({ preset }) => preset.category));
    return TITLE_ANIMATION_CATEGORIES.filter((c) => present.has(c.id));
  }, [visibleWithPermissions]);

  const safePageSize = Math.max(2, pageSize);
  const totalPages = Math.max(1, Math.ceil(presets.length / safePageSize));

  const [page, setPage] = useState<number>(() => {
    const idx = presets.findIndex(({ preset }) => preset.id === value);
    return idx >= 0 ? Math.floor(idx / safePageSize) : 0;
  });

  const lastSyncedPresetRef = useRef<TitleAnimationPresetId>(value);
  useEffect(() => {
    if (lastSyncedPresetRef.current !== value) {
      lastSyncedPresetRef.current = value;
      const idx = presets.findIndex(({ preset }) => preset.id === value);
      if (idx >= 0) {
        setPage(Math.floor(idx / safePageSize));
      }
    }
  }, [value, presets, safePageSize]);

  useEffect(() => {
    setPage(0);
  }, [categoryFilter]);

  const safePage = Math.max(0, Math.min(totalPages - 1, page));

  const visiblePresets = useMemo(() => {
    const start = safePage * safePageSize;
    return presets.slice(start, start + safePageSize);
  }, [presets, safePage, safePageSize]);

  const activePresetInfo = useMemo(
    () =>
      value === 'none'
        ? undefined
        : visibleWithPermissions.find(({ preset }) => preset.id === value)?.preset,
    [visibleWithPermissions, value]
  );

  const effectiveTiming = useMemo(() => {
    if (value === 'none') return null;
    const base = getTitleAnimationPresetConfig(value);
    return {
      entranceDuration: animationConfig?.entranceDuration ?? base.entranceDuration,
      holdDuration: animationConfig?.holdDuration ?? base.holdDuration,
      exitDuration: animationConfig?.exitDuration ?? base.exitDuration,
    };
  }, [value, animationConfig]);

  const cleanPreviewText = previewText.split('\n')[0]?.trim() || 'TIÊU ĐỀ MẪU';

  const isNavy = theme === 'navy';
  const gridColsClass =
    columns === 4
      ? 'grid-cols-2 sm:grid-cols-4'
      : columns === 3
      ? 'grid-cols-2 sm:grid-cols-3'
      : 'grid-cols-2';

  const navBtnClass = isNavy
    ? 'min-h-[32px] px-2.5 rounded-xl bg-[#0B132B] hover:bg-[#131E3D] disabled:opacity-40 disabled:cursor-not-allowed border border-[#3A506B] text-[#E2E8F0] text-[12px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors'
    : 'min-h-[30px] px-2 rounded-lg bg-[#14161B] hover:bg-[#1E222B] disabled:opacity-40 disabled:cursor-not-allowed border border-white/10 text-[#E5E7EB] text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors';

  return (
    <div className={`space-y-2.5 ${disabled ? 'opacity-60 pointer-events-none' : ''}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles
            className={`w-3.5 h-3.5 shrink-0 ${isNavy ? 'text-[#5BC0BE]' : 'text-[#D4A359]'}`}
          />
          <span
            className={`text-[12px] sm:text-[13px] font-semibold truncate ${
              isNavy ? 'text-[#E2E8F0]' : 'text-[#F5F5F7]'
            }`}
          >
            {title}
          </span>
          <span
            className={`text-[11px] font-mono-tabular shrink-0 ${
              isNavy ? 'text-[#9FB3C8]' : 'text-[#9CA3AF]'
            }`}
          >
            · Trang {safePage + 1}/{totalPages}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {allowNone && (
            <button
              type="button"
              disabled={disabled}
              onClick={() => {
                setPermissionNotice(null);
                onChangePreset('none');
              }}
              className={`${
                isNavy
                  ? 'min-h-[32px] px-2.5 rounded-xl text-[11.5px]'
                  : 'min-h-[30px] px-2 rounded-lg text-[11px]'
              } border font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                value === 'none'
                  ? isNavy
                    ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                    : 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                  : isNavy
                  ? 'bg-[#0B132B] text-[#B8CAE0] border-[#3A506B] hover:border-[#5BC0BE]/70'
                  : 'bg-[#14161B] text-[#9CA3AF] border-white/10 hover:text-[#F5F5F7]'
              }`}
            >
              <Ban className="w-3 h-3 shrink-0" />
              <span>Không hiệu ứng</span>
            </button>
          )}
          <button
            type="button"
            disabled={disabled || safePage === 0}
            onClick={() => setPage((p) => Math.max(0, p - 1))}
            className={navBtnClass}
          >
            <ChevronLeft
              className={`w-3.5 h-3.5 shrink-0 ${isNavy ? 'text-[#5BC0BE]' : 'text-[#D4A359]'}`}
            />
            <span>Trang trước</span>
          </button>
          <button
            type="button"
            disabled={disabled || safePage >= totalPages - 1}
            onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            className={navBtnClass}
          >
            <span>Trang tiếp</span>
            <ChevronRight
              className={`w-3.5 h-3.5 shrink-0 ${isNavy ? 'text-[#5BC0BE]' : 'text-[#D4A359]'}`}
            />
          </button>
        </div>
      </div>

      {availableCategoryIds.length > 1 && (
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className={`px-2 py-1 rounded-md text-[10.5px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
              categoryFilter === 'all'
                ? isNavy
                  ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                  : 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                : isNavy
                ? 'bg-[#0B132B] text-[#9FB3C8] border-[#3A506B]/70 hover:text-[#E2E8F0]'
                : 'bg-[#14161B] text-[#9CA3AF] border-white/10 hover:text-[#F5F5F7]'
            }`}
          >
            Tất cả
          </button>
          {availableCategoryIds.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategoryFilter(cat.id)}
              className={`px-2 py-1 rounded-md text-[10.5px] font-semibold border whitespace-nowrap cursor-pointer transition-colors ${
                categoryFilter === cat.id
                  ? isNavy
                    ? 'bg-[#5BC0BE] text-[#0B132B] border-[#5BC0BE]'
                    : 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                  : isNavy
                  ? 'bg-[#0B132B] text-[#9FB3C8] border-[#3A506B]/70 hover:text-[#E2E8F0]'
                  : 'bg-[#14161B] text-[#9CA3AF] border-white/10 hover:text-[#F5F5F7]'
              }`}
            >
              {SHORT_CATEGORY_LABELS[cat.id]}
            </button>
          ))}
        </div>
      )}

      <div className={`grid ${gridColsClass} gap-2`}>
        {visiblePresets.map(({ preset: p, perm }) => {
          const isActive = p.id === value;
          const isLocked = !perm.allowed;
          return (
            <button
              key={p.id}
              type="button"
              disabled={disabled}
              onClick={() => {
                if (isLocked) {
                  setPermissionNotice(
                    perm.reason || 'Bạn chưa được Admin cấp quyền dùng hiệu ứng này.'
                  );
                  return;
                }
                setPermissionNotice(null);
                onChangePreset(p.id);
              }}
              title={isLocked ? perm.reason : p.description}
              className={`p-1.5 rounded-xl border text-left transition-all flex flex-col gap-1.5 ${
                isLocked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer'
              } ${
                isActive
                  ? isNavy
                    ? 'bg-[#13293D] border-[#5BC0BE] ring-1 ring-[#5BC0BE]/60'
                    : 'bg-[#D4A359]/15 border-[#D4A359] ring-1 ring-[#D4A359]/50'
                  : isNavy
                  ? 'bg-[#1C2541] border-[#3A506B] hover:border-[#5BC0BE]/70'
                  : 'bg-[#14161B] border-white/10 hover:border-[#D4A359]/50'
              }`}
            >
              <LiveTitleEffectPreview
                config={p.defaultConfig}
                previewText={cleanPreviewText}
                size="tile"
                isSelected={isActive}
              />
              <div className="px-1 flex items-center justify-between gap-1">
                <span
                  className={`text-[11.5px] font-semibold leading-tight truncate ${
                    isActive
                      ? isNavy
                        ? 'text-[#5BC0BE]'
                        : 'text-[#E8C587]'
                      : isNavy
                      ? 'text-[#E2E8F0]'
                      : 'text-[#F5F5F7]'
                  }`}
                >
                  {p.label}
                </span>
                {isLocked ? (
                  <span
                    className={`inline-flex items-center gap-0.5 text-[10px] font-semibold shrink-0 ${
                      perm.rule.scope === 'pro' ? 'text-[#E8C587]' : 'text-amber-300'
                    }`}
                  >
                    {perm.rule.scope === 'pro' ? (
                      <Crown className="w-3 h-3" />
                    ) : (
                      <Lock className="w-3 h-3" />
                    )}
                    <span>{perm.rule.scope === 'pro' ? 'Pro' : 'Khóa'}</span>
                  </span>
                ) : p.isCustom ? (
                  <span
                    className={`text-[10px] font-mono-tabular shrink-0 ${
                      isNavy ? 'text-[#5BC0BE]/85' : 'text-[#D4A359]/90'
                    }`}
                  >
                    Custom
                  </span>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>

      {permissionNotice && (
        <p className="text-[11px] text-amber-300 flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span>{permissionNotice}</span>
        </p>
      )}

      {value === 'none' ? (
        <p className={`text-[11.5px] ${isNavy ? 'text-[#B8CAE0]' : 'text-[#9CA3AF]'}`}>
          Chữ hiển thị tĩnh (chỉ dùng mờ dần Fade In/Out mặc định nếu có).
        </p>
      ) : activePresetInfo ? (
        <p className={`text-[11.5px] ${isNavy ? 'text-[#B8CAE0]' : 'text-[#9CA3AF]'}`}>
          {activePresetInfo.description}
        </p>
      ) : null}

      {showTimingControls && onChangeTiming && effectiveTiming && value !== 'none' && (
        <div
          className={`grid grid-cols-3 gap-2 pt-1 ${
            isNavy ? 'border-t border-[#3A506B]/60' : 'border-t border-white/10'
          }`}
        >
          <label className="space-y-1">
            <span
              className={`block text-[10.5px] font-semibold ${
                isNavy ? 'text-[#B8CAE0]' : 'text-[#9CA3AF]'
              }`}
            >
              Vào (giây)
            </span>
            <input
              type="number"
              min={0}
              max={5}
              step={0.05}
              disabled={disabled}
              value={effectiveTiming.entranceDuration}
              onChange={(e) => {
                const v = Math.max(0, Math.min(5, Number(e.target.value) || 0));
                onChangeTiming({ entranceDuration: v });
              }}
              className={`w-full min-h-[32px] px-2 rounded-lg text-xs font-mono-tabular focus:outline-none ${
                isNavy
                  ? 'bg-[#0B132B] border border-[#3A506B] text-[#F1F5F9] focus:border-[#5BC0BE]'
                  : 'bg-[#0B0C0E] border border-white/10 text-[#F5F5F7] focus:border-[#D4A359]'
              }`}
            />
          </label>
          <label className="space-y-1">
            <span
              className={`block text-[10.5px] font-semibold ${
                isNavy ? 'text-[#B8CAE0]' : 'text-[#9CA3AF]'
              }`}
            >
              Giữ (giây)
            </span>
            <input
              type="number"
              min={0.1}
              max={30}
              step={0.1}
              disabled={disabled}
              value={effectiveTiming.holdDuration}
              onChange={(e) => {
                const v = Math.max(0.1, Math.min(30, Number(e.target.value) || 1));
                onChangeTiming({ holdDuration: v });
              }}
              className={`w-full min-h-[32px] px-2 rounded-lg text-xs font-mono-tabular focus:outline-none ${
                isNavy
                  ? 'bg-[#0B132B] border border-[#3A506B] text-[#F1F5F9] focus:border-[#5BC0BE]'
                  : 'bg-[#0B0C0E] border border-white/10 text-[#F5F5F7] focus:border-[#D4A359]'
              }`}
            />
          </label>
          <label className="space-y-1">
            <span
              className={`block text-[10.5px] font-semibold ${
                isNavy ? 'text-[#B8CAE0]' : 'text-[#9CA3AF]'
              }`}
            >
              Ra (giây)
            </span>
            <input
              type="number"
              min={0}
              max={5}
              step={0.05}
              disabled={disabled}
              value={effectiveTiming.exitDuration}
              onChange={(e) => {
                const v = Math.max(0, Math.min(5, Number(e.target.value) || 0));
                onChangeTiming({ exitDuration: v });
              }}
              className={`w-full min-h-[32px] px-2 rounded-lg text-xs font-mono-tabular focus:outline-none ${
                isNavy
                  ? 'bg-[#0B132B] border border-[#3A506B] text-[#F1F5F9] focus:border-[#5BC0BE]'
                  : 'bg-[#0B0C0E] border border-white/10 text-[#F5F5F7] focus:border-[#D4A359]'
              }`}
            />
          </label>
        </div>
      )}
    </div>
  );
};
