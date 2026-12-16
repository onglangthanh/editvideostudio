import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Crown,
  Loader2,
  Palette,
  RotateCcw,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { parseCubeLutFile } from '../color-engine/cubeLutParser';
import {
  DEFAULT_COLOR_GRADING_LUT_IDS,
  SIMPLE_LUT_PRESETS_META,
  getBuiltInLutAssets,
  renderLutThumbnailDataUrl,
  resolveColorGradingItems,
} from '../color-engine/lutPresets';
import { ColorAdjustments, LutReference } from '../types/studio';
import {
  AudienceScope,
  CubeLutAsset,
  DEFAULT_COLOR_ADJUSTMENTS,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  ResourceAccessRule,
  TitleTemplateAccessConfig,
} from '../types/template';
import {
  StudioAccountPublic,
  repoListAccountsForAdmin,
} from '../template-studio/templateRepository';
import {
  RESOURCE_SCOPE_META,
  getEffectiveLutRule,
  normalizeTitleTemplateAccessConfig,
} from '../utils/fontAccessControl';
import { AUDIENCE_SCOPE_OPTIONS, AudienceRuleEditor } from './AudienceRuleEditor';

interface ColorLutManagerPanelProps {
  luts: CubeLutAsset[];
  globalAdjustments?: ColorAdjustments;
  globalLut?: LutReference;
  hasActiveTemplate?: boolean;
  accessConfig?: TitleTemplateAccessConfig;
  onUploadLut: (lut: CubeLutAsset) => Promise<void>;
  onDeleteLut: (lutId: string) => Promise<void>;
  onChangeGlobalColor?: (adj: ColorAdjustments, lut?: LutReference) => void;
  onUpdateAccessConfig?: (next: Partial<TitleTemplateAccessConfig>) => Promise<void>;
  onNotify?: (kind: 'ok' | 'err', text: string) => void;
}

export const ColorLutManagerPanel: React.FC<ColorLutManagerPanelProps> = ({
  luts,
  globalAdjustments = DEFAULT_COLOR_ADJUSTMENTS,
  globalLut,
  hasActiveTemplate = true,
  accessConfig = DEFAULT_TITLE_TEMPLATE_ACCESS,
  onUploadLut,
  onDeleteLut,
  onChangeGlobalColor,
  onUpdateAccessConfig,
  onNotify,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<'all_scopes' | AudienceScope>('all_scopes');
  const [expandedLutId, setExpandedLutId] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [accounts, setAccounts] = useState<StudioAccountPublic[]>([]);

  const normalizedConfig = useMemo(
    () => normalizeTitleTemplateAccessConfig(accessConfig),
    [accessConfig]
  );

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

  const stats = useMemo(() => {
    let allCount = 0;
    let proCount = 0;
    let customCount = 0;
    let adminOnlyCount = 0;
    for (const lut of luts) {
      const rule = getEffectiveLutRule(lut.id, normalizedConfig);
      if (rule.scope === 'all') allCount++;
      else if (rule.scope === 'pro') proCount++;
      else if (rule.scope === 'custom_users') customCount++;
      else adminOnlyCount++;
    }
    return {
      total: luts.length,
      allCount,
      proCount,
      customCount,
      adminOnlyCount,
    };
  }, [luts, normalizedConfig]);

  const builtInLuts = useMemo(() => getBuiltInLutAssets(), []);
  const allSelectableLuts = useMemo(() => {
    const map = new Map<string, CubeLutAsset>();
    const metaMap = new Map(SIMPLE_LUT_PRESETS_META.map((m) => [m.id, m]));
    for (const b of builtInLuts) {
      const meta = metaMap.get(b.id);
      map.set(b.id, meta ? { ...b, title: meta.label } : b);
    }
    for (const c of luts) {
      map.set(c.id, c);
    }
    return Array.from(map.values());
  }, [builtInLuts, luts]);

  const active9Items = useMemo(
    () => resolveColorGradingItems(normalizedConfig.simpleColorGradingLutIds, luts),
    [normalizedConfig.simpleColorGradingLutIds, luts]
  );
  const active9Ids = useMemo(
    () => active9Items.map((item) => item.lut.id),
    [active9Items]
  );

  const commitSimpleColorGradingIds = async (nextIds: string[]) => {
    if (!onUpdateAccessConfig) return;
    setSavingKey('__color_grading_9__');
    try {
      await onUpdateAccessConfig({
        simpleColorGradingLutIds: nextIds.slice(0, 9),
      });
    } finally {
      setSavingKey((prev) => (prev === '__color_grading_9__' ? null : prev));
    }
  };

  const handleAssignSlotAtIndex = (slotIdx: number, nextLutId: string) => {
    const next = [...active9Ids];
    const existingIdx = next.indexOf(nextLutId);
    if (existingIdx !== -1 && existingIdx !== slotIdx) {
      // Swap positions if already present in another slot
      const prevAtTarget = next[slotIdx];
      next[slotIdx] = nextLutId;
      next[existingIdx] = prevAtTarget;
    } else {
      next[slotIdx] = nextLutId;
    }
    void commitSimpleColorGradingIds(next);
  };

  const handleMoveSlot = (slotIdx: number, dir: -1 | 1) => {
    const targetIdx = slotIdx + dir;
    if (targetIdx < 0 || targetIdx >= active9Ids.length) return;
    const next = [...active9Ids];
    const tmp = next[slotIdx];
    next[slotIdx] = next[targetIdx];
    next[targetIdx] = tmp;
    void commitSimpleColorGradingIds(next);
  };

  const handleToggleQuickIncludeIn9 = (lutId: string) => {
    const existingIdx = active9Ids.indexOf(lutId);
    if (existingIdx !== -1) {
      if (active9Ids.length <= 1) return;
      const remaining = active9Ids.filter((id) => id !== lutId);
      const fallback = DEFAULT_COLOR_GRADING_LUT_IDS.find((id) => !remaining.includes(id));
      if (fallback) remaining.push(fallback);
      void commitSimpleColorGradingIds(remaining);
      return;
    }
    // Replace the last slot (index 8) when adding a custom LUT into the 9-color grid
    const next = [...active9Ids];
    if (next.length >= 9) {
      next[8] = lutId;
    } else {
      next.push(lutId);
    }
    void commitSimpleColorGradingIds(next);
  };

  const filteredLuts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return luts.filter((lut) => {
      const rule = getEffectiveLutRule(lut.id, normalizedConfig);
      if (scopeFilter !== 'all_scopes' && rule.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        lut.title.toLowerCase().includes(q) ||
        lut.name.toLowerCase().includes(q) ||
        `${lut.size}x${lut.size}`.includes(q)
      );
    });
  }, [luts, normalizedConfig, query, scopeFilter]);

  const commitLutRule = async (lutId: string, nextRule: ResourceAccessRule) => {
    if (!onUpdateAccessConfig) return;
    setSavingKey(lutId);
    try {
      const nextRules = { ...(normalizedConfig.lutAccessRules ?? {}) };
      nextRules[lutId] = {
        ...nextRule,
        updatedAt: Date.now(),
      };
      await onUpdateAccessConfig({ lutAccessRules: nextRules });
    } finally {
      setSavingKey((prev) => (prev === lutId ? null : prev));
    }
  };

  const handleBulkAssignFiltered = async (scope: AudienceScope) => {
    if (!onUpdateAccessConfig || filteredLuts.length === 0) return;
    setSavingKey('__bulk__');
    try {
      const nextRules = { ...(normalizedConfig.lutAccessRules ?? {}) };
      const now = Date.now();
      for (const lut of filteredLuts) {
        const prevRule = getEffectiveLutRule(lut.id, normalizedConfig);
        nextRules[lut.id] = {
          scope,
          allowedUsernames:
            scope === 'custom_users' ? prevRule.allowedUsernames ?? [] : undefined,
          updatedAt: now,
        };
      }
      await onUpdateAccessConfig({ lutAccessRules: nextRules });
      onNotify?.(
        'ok',
        `Đã chuyển ${filteredLuts.length} LUT sang quyền "${RESOURCE_SCOPE_META[scope].label}".`
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    setErrorMsg(null);
    setLoading(true);
    try {
      for (const f of files) {
        const parsed = await parseCubeLutFile(f);
        await onUploadLut(parsed);
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Không thể phân tích tệp .cube vừa chọn.'
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden text-xs">
      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".cube"
        onChange={handleFilesSelected}
        className="hidden"
      />

      {/* Top Policy & Summary Header */}
      <div className="px-4 py-3 border-b border-white/10 bg-[#111317] shrink-0">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#D4A359] shrink-0" />
              <h3 className="text-sm font-display font-bold text-[#F5F5F7]">
                Kho Màu & Phân quyền 3D Cube LUT (.cube)
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF] font-mono-tabular">
              <span>{stats.total} tổng LUT</span>
              <span aria-hidden="true">·</span>
              <span className="text-emerald-300">{stats.allCount} mọi người</span>
              <span aria-hidden="true">·</span>
              <span className="text-[#E8C587]">{stats.proCount} nhóm Pro</span>
              <span aria-hidden="true">·</span>
              <span className="text-sky-300">{stats.customCount} chỉ định</span>
              <span aria-hidden="true">·</span>
              <span className="text-red-300">{stats.adminOnlyCount} chỉ Admin</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onUpdateAccessConfig && (
              <>
                <button
                  type="button"
                  onClick={() =>
                    void onUpdateAccessConfig({
                      userHasProAccess: !normalizedConfig.userHasProAccess,
                    })
                  }
                  className={`min-h-[34px] px-3 rounded-lg border text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                    normalizedConfig.userHasProAccess
                      ? 'bg-emerald-500/18 border-emerald-400/50 text-emerald-200'
                      : 'bg-[#181B22] border-white/12 text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                  title="Bật hoặc tắt quyền dùng tài nguyên nhóm Pro (Title, Font, LUT, Assets) cho người dùng"
                >
                  <Crown className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>
                    {normalizedConfig.userHasProAccess
                      ? 'Nhóm Pro: Đang mở cho người dùng'
                      : 'Nhóm Pro: Đang khóa'}
                  </span>
                </button>

                <label className="min-h-[34px] px-2.5 rounded-lg bg-[#181B22] border border-white/12 flex items-center gap-2 text-xs">
                  <span className="text-[#9CA3AF] whitespace-nowrap">Mặc định LUT mới:</span>
                  <select
                    value={normalizedConfig.defaultLutScope ?? 'all'}
                    onChange={(e) =>
                      void onUpdateAccessConfig({
                        defaultLutScope: e.target.value as AudienceScope,
                      })
                    }
                    className="bg-transparent text-xs font-semibold text-[#E8C587] focus:outline-none cursor-pointer"
                  >
                    <option value="all" className="bg-[#14161B]">
                      Mọi người
                    </option>
                    <option value="pro" className="bg-[#14161B]">
                      Nhóm Pro
                    </option>
                    <option value="admin_only" className="bg-[#14161B]">
                      Chỉ Admin
                    </option>
                  </select>
                </label>
              </>
            )}

            <button
              type="button"
              disabled={loading}
              onClick={() => inputRef.current?.click()}
              className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              {loading ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Upload className="w-3.5 h-3.5" />
              )}
              <span>{loading ? 'Đang nạp...' : 'Tải lên .cube'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter & Bulk Strip */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-[#14161B] shrink-0">
        <div className="max-w-6xl mx-auto space-y-2">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Tìm tên LUT hoặc tệp .cube..."
                className="w-full min-h-[34px] pl-9 pr-3 rounded-lg bg-[#0B0C0E] border border-white/10 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
              />
            </div>

            <select
              value={scopeFilter}
              onChange={(e) =>
                setScopeFilter(e.target.value as 'all_scopes' | AudienceScope)
              }
              aria-label="Lọc LUT theo nhóm quyền"
              className="min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#E5E7EB]"
            >
              <option value="all_scopes">Mọi mức quyền</option>
              <option value="all">Chỉ Mọi người</option>
              <option value="pro">Chỉ Nhóm Pro</option>
              <option value="custom_users">Chỉ Chỉ định tài khoản</option>
              <option value="admin_only">Chỉ Admin</option>
            </select>
          </div>

          {onUpdateAccessConfig && filteredLuts.length > 0 && (
            <div className="pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <span className="text-[#9CA3AF] font-mono-tabular">
                Đang hiển thị {filteredLuts.length} LUT · Gán nhanh hàng loạt:
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { id: 'all', label: 'Mở cho Mọi người' },
                    { id: 'pro', label: 'Chuyển sang Nhóm Pro' },
                    { id: 'admin_only', label: 'Giới hạn Chỉ Admin' },
                  ] as const
                ).map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    disabled={savingKey === '__bulk__'}
                    onClick={() => void handleBulkAssignFiltered(act.id)}
                    className="min-h-[28px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-white/12 text-[11px] font-medium text-[#D1D5DB] hover:text-[#F5F5F7] cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    {act.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Scrollable Body: 9-Color Grading Matrix + LUT Permission Matrix + Optional Template Color Grading */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        <div className="max-w-6xl mx-auto space-y-4">
          {onUpdateAccessConfig && (
            <section className="rounded-2xl bg-[#14161B] border border-[#D4A359]/30 p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#D4A359] shrink-0" />
                    <h4 className="text-sm font-display font-bold text-[#F5F5F7]">
                      Cài đặt 9 màu Color Grading (3×3) hiển thị cho người dùng
                    </h4>
                    {savingKey === '__color_grading_9__' && (
                      <Loader2 className="w-3.5 h-3.5 text-[#D4A359] animate-spin" />
                    )}
                  </div>
                  <p className="text-[11px] text-[#9CA3AF]">
                    Quy định chính xác 9 hiệu ứng màu sẽ xuất hiện trong mục Color Grading (lưới 3×3) khi người dùng chỉnh sửa mẫu.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void commitSimpleColorGradingIds([...DEFAULT_COLOR_GRADING_LUT_IDS])}
                  className="min-h-[32px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer self-start sm:self-auto shrink-0"
                >
                  <RotateCcw className="w-3 h-3 text-[#D4A359]" />
                  <span>Khôi phục 9 màu mặc định</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {active9Items.map((item, idx) => {
                  const previewThumb = renderLutThumbnailDataUrl(item.lut);
                  return (
                    <div
                      key={`${item.lut.id}_${idx}`}
                      className="p-2.5 rounded-xl bg-[#0B0C0E] border border-white/10 flex flex-col gap-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-mono-tabular font-bold text-[#D4A359]">
                          Ô #{idx + 1}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleMoveSlot(idx, -1)}
                            title="Di chuyển lên trước"
                            aria-label={`Di chuyển ô ${idx + 1} lên trước`}
                            className="w-6 h-6 rounded-md bg-[#181B22] hover:bg-[#232732] disabled:opacity-35 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                          >
                            <ArrowLeft className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === active9Items.length - 1}
                            onClick={() => handleMoveSlot(idx, 1)}
                            title="Di chuyển ra sau"
                            aria-label={`Di chuyển ô ${idx + 1} ra sau`}
                            className="w-6 h-6 rounded-md bg-[#181B22] hover:bg-[#232732] disabled:opacity-35 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
                          >
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-2.5">
                        <div className="w-16 h-10 rounded-lg overflow-hidden border border-white/15 shrink-0 bg-[#1B1E25]">
                          {previewThumb && (
                            <img
                              src={previewThumb}
                              alt={item.label}
                              className="w-full h-full object-cover"
                            />
                          )}
                        </div>
                        <select
                          value={item.lut.id}
                          onChange={(e) => handleAssignSlotAtIndex(idx, e.target.value)}
                          aria-label={`Chọn màu cho ô ${idx + 1}`}
                          className="flex-1 min-w-0 min-h-[34px] px-2 rounded-lg bg-[#14161B] border border-white/12 text-[11.5px] font-semibold text-[#F5F5F7] focus:border-[#D4A359] focus:outline-none cursor-pointer"
                        >
                          {allSelectableLuts.map((opt) => (
                            <option key={opt.id} value={opt.id} className="bg-[#14161B]">
                              {opt.title || opt.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left / Main: 3D Cube LUT Library + 4-Way Permission Controls */}
          <div className="xl:col-span-8 space-y-2.5">
            {errorMsg && (
              <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-500/35 text-red-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {filteredLuts.length === 0 ? (
              <div className="p-10 rounded-xl border border-dashed border-white/15 bg-[#14161B] text-center space-y-2">
                <p className="text-sm font-semibold text-[#F5F5F7]">
                  Không có LUT màu nào khớp bộ lọc hiện tại
                </p>
                <p className="text-xs text-[#9CA3AF]">
                  Thử xóa từ khóa tìm kiếm hoặc tải thêm tệp .cube mới lên kho LUT.
                </p>
              </div>
            ) : (
              filteredLuts.map((lut) => {
                const isBuiltInSample = lut.id === 'lut_thien_linh_warm_wood';
                const rule = getEffectiveLutRule(lut.id, normalizedConfig);
                const allowedUsers = rule.allowedUsernames ?? [];
                const isCustomExpanded =
                  rule.scope === 'custom_users' && expandedLutId === lut.id;
                const isApplied = Boolean(
                  globalLut?.enabled && globalLut?.lutId === lut.id
                );

                return (
                  <div
                    key={lut.id}
                    className="rounded-xl border border-white/10 bg-[#14161B] hover:border-white/20 transition-colors overflow-hidden"
                  >
                    <div className="px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      {/* Left: LUT Meta */}
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Palette className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                          <span className="text-xs font-bold text-[#F5F5F7] truncate">
                            {lut.title}
                          </span>
                          {isApplied && (
                            <span className="text-[10.5px] font-semibold text-emerald-300 shrink-0">
                              · Đang dùng trên mẫu
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF] font-mono-tabular">
                          <span>
                            {lut.size}×{lut.size}×{lut.size} · {lut.name}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className={RESOURCE_SCOPE_META[rule.scope].toneClass}>
                            {rule.scope === 'custom_users'
                              ? `${allowedUsers.length} tài khoản được phép`
                              : RESOURCE_SCOPE_META[rule.scope].label}
                          </span>
                        </div>
                      </div>

                      {/* Right: 4-Way Permission Switcher + Apply / Delete */}
                      <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                        {savingKey === lut.id && (
                          <Loader2 className="w-3.5 h-3.5 text-[#D4A359] animate-spin mr-1" />
                        )}

                        {onUpdateAccessConfig && (
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#0B0C0E] border border-white/10">
                            {AUDIENCE_SCOPE_OPTIONS.map((opt) => {
                              const Icon = opt.Icon;
                              const active = rule.scope === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => {
                                    if (opt.id === 'custom_users') {
                                      setExpandedLutId(lut.id);
                                      void commitLutRule(lut.id, {
                                        scope: 'custom_users',
                                        allowedUsernames: rule.allowedUsernames ?? [],
                                      });
                                    } else {
                                      if (expandedLutId === lut.id) {
                                        setExpandedLutId(null);
                                      }
                                      void commitLutRule(lut.id, { scope: opt.id });
                                    }
                                  }}
                                  title={RESOURCE_SCOPE_META[opt.id].description}
                                  className={`min-h-[30px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                                    active
                                      ? opt.activeClass
                                      : 'border-transparent text-[#9CA3AF] hover:text-[#F5F5F7] hover:bg-white/[0.04]'
                                  }`}
                                >
                                  <Icon className="w-3 h-3 shrink-0" />
                                  <span>{opt.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {onUpdateAccessConfig && rule.scope === 'custom_users' && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedLutId((prev) =>
                                prev === lut.id ? null : lut.id
                              )
                            }
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-sky-400/35 text-[11px] font-semibold text-sky-200 cursor-pointer whitespace-nowrap"
                          >
                            {isCustomExpanded ? 'Thu gọn' : `Chọn người (${allowedUsers.length})`}
                          </button>
                        )}

                        {onUpdateAccessConfig && (
                          <button
                            type="button"
                            onClick={() => handleToggleQuickIncludeIn9(lut.id)}
                            className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                              active9Ids.includes(lut.id)
                                ? 'bg-[#D4A359]/20 border-[#D4A359] text-[#E8C587]'
                                : 'bg-[#0B0C0E] hover:bg-[#1B1E25] border-white/12 text-[#D1D5DB]'
                            }`}
                          >
                            {active9Ids.includes(lut.id)
                              ? `Color Grading #${active9Ids.indexOf(lut.id) + 1}`
                              : '+ Đưa vào 9 màu'}
                          </button>
                        )}

                        {hasActiveTemplate && onChangeGlobalColor && (
                          <button
                            type="button"
                            onClick={() =>
                              onChangeGlobalColor(globalAdjustments, {
                                lutId: lut.id,
                                enabled: true,
                                intensity: globalLut?.intensity ?? 0.85,
                              })
                            }
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#D4A359]/20 border border-white/10 text-[11px] font-semibold text-[#E8C587] cursor-pointer whitespace-nowrap"
                          >
                            Áp dụng mẫu
                          </button>
                        )}

                        {!isBuiltInSample && (
                          <button
                            type="button"
                            onClick={() => void onDeleteLut(lut.id)}
                            className="min-w-[32px] min-h-[32px] rounded-lg hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                            title="Xóa LUT"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {onUpdateAccessConfig &&
                      isCustomExpanded &&
                      rule.scope === 'custom_users' && (
                        <div className="px-3.5 py-2.5 border-t border-white/10 bg-[#0E1015]">
                          <AudienceRuleEditor
                            rule={rule}
                            resourceLabel={lut.title}
                            accounts={accounts}
                            saving={savingKey === lut.id}
                            onChangeRule={(nextRule) => commitLutRule(lut.id, nextRule)}
                          />
                        </div>
                      )}
                  </div>
                );
              })
            )}
          </div>

          {/* Right: Global Template LUT & 8-Slider Grading */}
          <div className="xl:col-span-4 space-y-3">
            {!hasActiveTemplate || !onChangeGlobalColor ? (
              <div className="p-4 rounded-xl bg-[#14161B] border border-white/10 space-y-2 text-[#9CA3AF]">
                <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
                  <Palette className="w-4 h-4 text-[#D4A359]" />
                  <span>Chỉnh màu riêng cho Mẫu Template</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Hiện chưa có mẫu nào đang mở ở tab Timeline & Layer. Bạn vẫn có thể tải lên, quản lý và phân quyền tất cả LUT màu (.cube) ở cột bên trái.
                </p>
              </div>
            ) : (
              <>
                <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="font-display font-bold text-[#F5F5F7] flex items-center gap-1.5">
                      <Palette className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>3D Cube LUT cho Mẫu đang mở</span>
                    </div>
                    <label className="flex items-center gap-1.5 cursor-pointer text-[11px]">
                      <input
                        type="checkbox"
                        checked={Boolean(globalLut?.enabled)}
                        onChange={(e) =>
                          onChangeGlobalColor(globalAdjustments, {
                            lutId: globalLut?.lutId || luts[0]?.id || '',
                            enabled: e.target.checked,
                            intensity: globalLut?.intensity ?? 0.85,
                          })
                        }
                      />
                      <span>Kích hoạt</span>
                    </label>
                  </div>

                  <select
                    value={globalLut?.lutId ?? ''}
                    onChange={(e) =>
                      onChangeGlobalColor(globalAdjustments, {
                        lutId: e.target.value,
                        enabled: Boolean(e.target.value),
                        intensity: globalLut?.intensity ?? 0.85,
                      })
                    }
                    className="w-full px-2.5 py-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-[#F5F5F7]"
                  >
                    <option value="">-- Không áp dụng LUT toàn cục --</option>
                    {luts.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.title} · {l.size}×{l.size}×{l.size}
                      </option>
                    ))}
                  </select>

                  {globalLut?.lutId && (
                    <label className="block space-y-1">
                      <div className="flex justify-between text-[11px] text-[#9CA3AF] font-mono-tabular">
                        <span>Cường độ LUT</span>
                        <span>{Math.round((globalLut.intensity ?? 0.85) * 100)}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={1}
                        step={0.02}
                        value={globalLut.intensity ?? 0.85}
                        onChange={(e) =>
                          onChangeGlobalColor(globalAdjustments, {
                            ...globalLut,
                            intensity: Number(e.target.value),
                          })
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  )}
                </div>

                <div className="p-3.5 rounded-xl bg-[#14161B] border border-white/10 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[#F5F5F7]">
                      Chỉnh màu tổng thể Template
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeGlobalColor({ ...DEFAULT_COLOR_ADJUSTMENTS }, globalLut)
                      }
                      className="text-[11px] text-[#D4A359] hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Đặt lại</span>
                    </button>
                  </div>

                  {(
                    [
                      { key: 'exposure', label: 'Exposure (Phơi sáng)', min: -1.5, max: 1.5, step: 0.05 },
                      { key: 'contrast', label: 'Contrast (Tương phản)', min: -0.8, max: 0.8, step: 0.05 },
                      { key: 'saturation', label: 'Saturation (Bão hòa)', min: -1, max: 1, step: 0.05 },
                      { key: 'temperature', label: 'Temperature (Nhiệt màu)', min: -1, max: 1, step: 0.05 },
                      { key: 'tint', label: 'Tint (Ám sắc)', min: -1, max: 1, step: 0.05 },
                      { key: 'highlights', label: 'Highlights (Vùng sáng)', min: -1, max: 1, step: 0.05 },
                      { key: 'shadows', label: 'Shadows (Vùng tối)', min: -1, max: 1, step: 0.05 },
                      { key: 'gamma', label: 'Gamma', min: 0.4, max: 2.2, step: 0.05 },
                    ] as const
                  ).map((s) => (
                    <label key={s.key} className="block space-y-0.5">
                      <div className="flex justify-between text-[10px] text-[#9CA3AF] font-mono-tabular">
                        <span>{s.label}</span>
                        <span>{globalAdjustments[s.key].toFixed(2)}</span>
                      </div>
                      <input
                        type="range"
                        min={s.min}
                        max={s.max}
                        step={s.step}
                        value={globalAdjustments[s.key]}
                        onChange={(e) =>
                          onChangeGlobalColor(
                            { ...globalAdjustments, [s.key]: Number(e.target.value) },
                            globalLut
                          )
                        }
                        className="studio-slider w-full"
                      />
                    </label>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        </div>
      </div>
    </div>
  );
};
