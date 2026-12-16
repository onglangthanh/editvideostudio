import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Crown,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  Type,
  Unlock,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  BrandAssetItem,
  FontAccessRule,
  FontAudienceScope,
  TitleTemplateAccessConfig,
} from '../types/template';
import {
  StudioAccountPublic,
  repoListAccountsForAdmin,
} from '../template-studio/templateRepository';
import {
  DEFAULT_STUDIO_FONTS,
  detectFontFormat,
  deriveFontFamilyName,
  getRegisteredBrandFontFamilies,
  registerBrandFontAsset,
  subscribeBrandFonts,
  verifyAndRegisterBrandFont,
} from '../utils/brandFontRegistry';
import {
  FONT_SCOPE_META,
  getEffectiveFontRule,
  normalizeTitleTemplateAccessConfig,
} from '../utils/fontAccessControl';

interface FontAccessManagerProps {
  brandAssets: BrandAssetItem[];
  accessConfig: TitleTemplateAccessConfig;
  onUpdateAccessConfig: (next: Partial<TitleTemplateAccessConfig>) => Promise<void>;
  onUploadFontAsset?: (asset: BrandAssetItem) => Promise<void>;
  onNotify?: (kind: 'ok' | 'err', text: string) => void;
}

interface ManagedFontEntry {
  family: string;
  source: 'asset' | 'system';
  formatLabel: string;
  assetName?: string;
}

const FONT_STYLE_HINTS: Record<string, string> = {
  'Be Vietnam Pro': 'Hiện đại · Tiếng Việt',
  'Plus Jakarta Sans': 'Hình học · Doanh nghiệp',
  Montserrat: 'Tiêu đề mạnh mẽ',
  Roboto: 'Phổ thông · Rõ nét',
  Inter: 'Tối giản · Sắc nét',
  Oswald: 'Nén cao · Nổi bật',
  'Playfair Display': 'Có chân · Sang trọng',
  Lora: 'Có chân · Thanh lịch',
  'Dancing Script': 'Viết tay · Mềm mại',
  'JetBrains Mono': 'Đơn cách · Kỹ thuật',
};

const SCOPE_OPTIONS: Array<{
  id: FontAudienceScope;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
  activeClass: string;
}> = [
  {
    id: 'all',
    label: 'Mọi người',
    Icon: Unlock,
    activeClass: 'bg-emerald-500/18 border-emerald-400/55 text-emerald-200',
  },
  {
    id: 'pro',
    label: 'Nhóm Pro',
    Icon: Crown,
    activeClass: 'bg-[#D4A359]/22 border-[#D4A359]/70 text-[#E8C587]',
  },
  {
    id: 'custom_users',
    label: 'Chỉ định',
    Icon: Users,
    activeClass: 'bg-sky-500/18 border-sky-400/55 text-sky-200',
  },
  {
    id: 'admin_only',
    label: 'Chỉ Admin',
    Icon: Lock,
    activeClass: 'bg-red-500/18 border-red-400/55 text-red-200',
  },
];

export const FontAccessManager: React.FC<FontAccessManagerProps> = ({
  brandAssets,
  accessConfig,
  onUpdateAccessConfig,
  onUploadFontAsset,
  onNotify,
}) => {
  const [query, setQuery] = useState('');
  const [samplePhrase, setSamplePhrase] = useState('Thiện Linh Plywood · 2026');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'asset' | 'system'>('all');
  const [scopeFilter, setScopeFilter] = useState<'all_scopes' | FontAudienceScope>('all_scopes');
  const [accounts, setAccounts] = useState<StudioAccountPublic[]>([]);
  const [expandedFont, setExpandedFont] = useState<string | null>(null);
  const [customUsernameDrafts, setCustomUsernameDrafts] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [uploadingFont, setUploadingFont] = useState(false);
  const [, setFontTick] = useState(0);
  const fontInputRef = useRef<HTMLInputElement>(null);

  const normalizedConfig = useMemo(
    () => normalizeTitleTemplateAccessConfig(accessConfig),
    [accessConfig]
  );

  useEffect(() => {
    return subscribeBrandFonts(() => setFontTick((v) => v + 1));
  }, []);

  useEffect(() => {
    const fontItems = brandAssets.filter((a) => a.mediaType === 'font');
    for (const item of fontItems) {
      void registerBrandFontAsset(item);
    }
  }, [brandAssets]);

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

  const memberAccounts = useMemo(
    () => accounts.filter((a) => a.role !== 'admin'),
    [accounts]
  );

  const fontEntries = useMemo<ManagedFontEntry[]>(() => {
    const map = new Map<string, ManagedFontEntry>();
    const fontAssets = brandAssets.filter((a) => a.mediaType === 'font');
    for (const asset of fontAssets) {
      const fam = (asset.fontFamily || deriveFontFamilyName(asset.name)).trim();
      if (!fam || map.has(fam)) continue;
      map.set(fam, {
        family: fam,
        source: 'asset',
        formatLabel: asset.fontFormat || detectFontFormat(asset.name),
        assetName: asset.name,
      });
    }
    for (const regFam of getRegisteredBrandFontFamilies()) {
      const fam = regFam.trim();
      if (!fam || map.has(fam)) continue;
      map.set(fam, {
        family: fam,
        source: 'asset',
        formatLabel: 'Brand Font',
      });
    }
    for (const sys of DEFAULT_STUDIO_FONTS) {
      if (map.has(sys)) continue;
      map.set(sys, {
        family: sys,
        source: 'system',
        formatLabel: FONT_STYLE_HINTS[sys] || 'Hệ thống',
      });
    }
    for (const explicitFam of Object.keys(normalizedConfig.fontAccessRules ?? {})) {
      const fam = explicitFam.trim();
      if (!fam || map.has(fam)) continue;
      map.set(fam, {
        family: fam,
        source: 'asset',
        formatLabel: 'Font đã cấu hình',
      });
    }
    return Array.from(map.values());
  }, [brandAssets, normalizedConfig.fontAccessRules]);

  const stats = useMemo(() => {
    let allCount = 0;
    let proCount = 0;
    let customCount = 0;
    let adminOnlyCount = 0;
    let assetCount = 0;
    for (const entry of fontEntries) {
      if (entry.source === 'asset') assetCount++;
      const rule = getEffectiveFontRule(entry.family, normalizedConfig);
      if (rule.scope === 'all') allCount++;
      else if (rule.scope === 'pro') proCount++;
      else if (rule.scope === 'custom_users') customCount++;
      else adminOnlyCount++;
    }
    return {
      total: fontEntries.length,
      assetCount,
      allCount,
      proCount,
      customCount,
      adminOnlyCount,
    };
  }, [fontEntries, normalizedConfig]);

  const filteredEntries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return fontEntries.filter((entry) => {
      if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false;
      const rule = getEffectiveFontRule(entry.family, normalizedConfig);
      if (scopeFilter !== 'all_scopes' && rule.scope !== scopeFilter) return false;
      if (!q) return true;
      return (
        entry.family.toLowerCase().includes(q) ||
        entry.formatLabel.toLowerCase().includes(q) ||
        (entry.assetName || '').toLowerCase().includes(q)
      );
    });
  }, [fontEntries, normalizedConfig, query, sourceFilter, scopeFilter]);

  const commitFontRule = async (family: string, nextRule: FontAccessRule) => {
    setSavingKey(family);
    try {
      const rulePayload: FontAccessRule = {
        ...nextRule,
        updatedAt: Date.now(),
      };
      const currentRules = { ...(normalizedConfig.fontAccessRules ?? {}) };
      currentRules[family] = rulePayload;

      const currentAssetRules = { ...(normalizedConfig.assetAccessRules ?? {}) };
      const famLower = family.trim().toLowerCase();
      for (const a of brandAssets) {
        if (a.mediaType !== 'font') continue;
        const aFam = (a.fontFamily || deriveFontFamilyName(a.name)).trim().toLowerCase();
        if (aFam === famLower) {
          currentAssetRules[a.id] = rulePayload;
        }
      }

      await onUpdateAccessConfig({
        fontAccessRules: currentRules,
        assetAccessRules: currentAssetRules,
      });
    } finally {
      setSavingKey((prev) => (prev === family ? null : prev));
    }
  };

  const handleSelectScope = async (family: string, scope: FontAudienceScope) => {
    const prevRule = getEffectiveFontRule(family, normalizedConfig);
    if (scope === 'custom_users') {
      setExpandedFont(family);
      const existingUsers = prevRule.allowedUsernames ?? [];
      await commitFontRule(family, {
        scope: 'custom_users',
        allowedUsernames: existingUsers,
      });
      return;
    }
    if (expandedFont === family) {
      setExpandedFont(null);
    }
    await commitFontRule(family, { scope });
  };

  const handleToggleAllowedUser = async (family: string, username: string) => {
    const clean = username.trim().toLowerCase();
    if (!clean) return;
    const prevRule = getEffectiveFontRule(family, normalizedConfig);
    const list = prevRule.allowedUsernames ?? [];
    const nextList = list.includes(clean)
      ? list.filter((u) => u !== clean)
      : [...list, clean];
    await commitFontRule(family, {
      scope: 'custom_users',
      allowedUsernames: nextList,
    });
  };

  const handleAddCustomUsername = async (family: string) => {
    const draft = (customUsernameDrafts[family] || '').trim().toLowerCase();
    if (!draft) return;
    const prevRule = getEffectiveFontRule(family, normalizedConfig);
    const list = prevRule.allowedUsernames ?? [];
    if (!list.includes(draft)) {
      await commitFontRule(family, {
        scope: 'custom_users',
        allowedUsernames: [...list, draft],
      });
    }
    setCustomUsernameDrafts((prev) => ({ ...prev, [family]: '' }));
  };

  const handleBulkAssignFiltered = async (scope: FontAudienceScope) => {
    if (filteredEntries.length === 0) return;
    setSavingKey('__bulk__');
    try {
      const nextRules = { ...(normalizedConfig.fontAccessRules ?? {}) };
      const now = Date.now();
      for (const entry of filteredEntries) {
        const prevRule = getEffectiveFontRule(entry.family, normalizedConfig);
        nextRules[entry.family] = {
          scope,
          allowedUsernames:
            scope === 'custom_users' ? prevRule.allowedUsernames ?? [] : undefined,
          updatedAt: now,
        };
      }
      await onUpdateAccessConfig({ fontAccessRules: nextRules });
      onNotify?.(
        'ok',
        `Đã chuyển ${filteredEntries.length} font sang quyền "${FONT_SCOPE_META[scope].label}".`
      );
    } finally {
      setSavingKey(null);
    }
  };

  const handleUploadNewFonts = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0 || !onUploadFontAsset) return;
    setUploadingFont(true);
    try {
      let okCount = 0;
      for (const file of files) {
        const now = Date.now();
        const family = deriveFontFamilyName(file.name);
        const format = detectFontFormat(file.name);
        const item: BrandAssetItem = {
          id: `ba_font_${now}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          category: 'brand_font',
          folderId: 'folder_font',
          mediaType: 'font',
          mimeType: file.type || 'font/ttf',
          size: file.size,
          width: 0,
          height: 0,
          blob: file,
          objectUrl: URL.createObjectURL(file),
          fontFamily: family,
          fontFormat: format,
          tags: ['font', format.toLowerCase(), family.toLowerCase()],
          createdAt: now,
          updatedAt: now,
        };
        const res = await verifyAndRegisterBrandFont(item);
        if (!res.ok) {
          URL.revokeObjectURL(item.objectUrl);
          onNotify?.('err', res.error || `Không thể nạp font "${file.name}".`);
          continue;
        }
        await onUploadFontAsset(item);
        okCount++;
      }
      if (okCount > 0) {
        onNotify?.('ok', `Đã nạp ${okCount} font mới vào kho & danh sách phân quyền.`);
      }
    } finally {
      setUploadingFont(false);
    }
  };

  const previewText = samplePhrase.trim() || 'Thiện Linh Plywood · 2026';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      <input
        ref={fontInputRef}
        type="file"
        multiple
        accept=".ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2,font/*"
        onChange={handleUploadNewFonts}
        className="hidden"
      />

      {/* Top Policy & Summary Header */}
      <div className="px-4 py-3 border-b border-white/10 bg-[#111317] shrink-0">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-[#D4A359] shrink-0" />
              <h3 className="text-sm font-display font-bold text-[#F5F5F7]">
                Phân quyền sử dụng Font chữ
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF] font-mono-tabular">
              <span>{stats.total} tổng font</span>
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
            {/* Pro Group Switch (Shared with Title Templates & Pro Fonts) */}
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
              title="Bật hoặc tắt quyền dùng mẫu & font thuộc nhóm Pro cho người dùng"
            >
              <Crown className="w-3.5 h-3.5 text-[#D4A359]" />
              <span>
                {normalizedConfig.userHasProAccess
                  ? 'Nhóm Pro: Đang mở cho người dùng'
                  : 'Nhóm Pro: Đang khóa'}
              </span>
            </button>

            {/* Default Policy for Unlisted/New Fonts */}
            <label className="min-h-[34px] px-2.5 rounded-lg bg-[#181B22] border border-white/12 flex items-center gap-2 text-xs">
              <span className="text-[#9CA3AF] whitespace-nowrap">Mặc định font mới:</span>
              <select
                value={normalizedConfig.defaultFontScope ?? 'all'}
                onChange={(e) =>
                  void onUpdateAccessConfig({
                    defaultFontScope: e.target.value as FontAudienceScope,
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

            {onUploadFontAsset && (
              <button
                type="button"
                disabled={uploadingFont}
                onClick={() => fontInputRef.current?.click()}
                className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {uploadingFont ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Upload className="w-3.5 h-3.5" />
                )}
                <span>Tải Font mới</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Filter & Live Specimen Controls */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-[#14161B] shrink-0">
        <div className="max-w-6xl mx-auto flex flex-col lg:flex-row lg:items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm tên font, định dạng hoặc tệp..."
              className="w-full min-h-[34px] pl-9 pr-3 rounded-lg bg-[#0B0C0E] border border-white/10 focus:border-[#D4A359] focus:outline-none text-xs text-[#F5F5F7]"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            <div className="relative w-full sm:w-52">
              <Type className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={samplePhrase}
                onChange={(e) => setSamplePhrase(e.target.value)}
                placeholder="Chữ xem thử..."
                aria-label="Chữ xem thử trực tiếp trên các font"
                className="w-full min-h-[34px] pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 focus:border-[#D4A359] focus:outline-none text-xs text-[#E5E7EB]"
              />
            </div>

            <div className="flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10">
              {(
                [
                  { id: 'all', label: `Tất cả (${fontEntries.length})` },
                  { id: 'asset', label: `Assets (${stats.assetCount})` },
                  {
                    id: 'system',
                    label: `Hệ thống (${fontEntries.length - stats.assetCount})`,
                  },
                ] as const
              ).map((src) => (
                <button
                  key={src.id}
                  type="button"
                  onClick={() => setSourceFilter(src.id)}
                  className={`min-h-[28px] px-2.5 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                    sourceFilter === src.id
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  {src.label}
                </button>
              ))}
            </div>

            <select
              value={scopeFilter}
              onChange={(e) =>
                setScopeFilter(e.target.value as 'all_scopes' | FontAudienceScope)
              }
              aria-label="Lọc theo nhóm quyền"
              className="min-h-[34px] px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-xs text-[#E5E7EB]"
            >
              <option value="all_scopes">Mọi mức quyền</option>
              <option value="all">Chỉ Mọi người</option>
              <option value="pro">Chỉ Nhóm Pro</option>
              <option value="custom_users">Chỉ Chỉ định tài khoản</option>
              <option value="admin_only">Chỉ Admin</option>
            </select>
          </div>
        </div>

        {/* Bulk Quick Assign Strip */}
        {filteredEntries.length > 0 && (
          <div className="max-w-6xl mx-auto mt-2 pt-2 border-t border-white/8 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="text-[#9CA3AF] font-mono-tabular">
              Đang hiển thị {filteredEntries.length} font · Gán nhanh hàng loạt:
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

      {/* Font Matrix List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4">
        <div className="max-w-6xl mx-auto space-y-2">
          {filteredEntries.length === 0 ? (
            <div className="p-10 rounded-xl border border-dashed border-white/15 bg-[#14161B] text-center space-y-2">
              <p className="text-sm font-semibold text-[#F5F5F7]">
                Không có font nào khớp bộ lọc hiện tại
              </p>
              <p className="text-xs text-[#9CA3AF]">
                Thử xóa từ khóa tìm kiếm hoặc chuyển bộ lọc sang Tất cả.
              </p>
            </div>
          ) : (
            filteredEntries.map((entry) => {
              const rule = getEffectiveFontRule(entry.family, normalizedConfig);
              const isCustomExpanded =
                rule.scope === 'custom_users' || expandedFont === entry.family;
              const allowedUsers = rule.allowedUsernames ?? [];
              const isSaving = savingKey === entry.family;
              const allKnownMemberUsernames = Array.from(
                new Set([
                  ...memberAccounts.map((a) => a.username.toLowerCase()),
                  ...allowedUsers,
                ])
              );

              return (
                <div
                  key={entry.family}
                  className="rounded-xl border border-white/10 bg-[#14161B] hover:border-white/20 transition-colors overflow-hidden"
                >
                  <div className="px-3.5 py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    {/* Left: Live Specimen + Font Metadata */}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div
                        className="text-[19px] leading-snug text-[#F5F5F7] truncate"
                        style={{
                          fontFamily: `"${entry.family}", "Be Vietnam Pro", sans-serif`,
                        }}
                      >
                        {previewText}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#9CA3AF]">
                        <span className="font-semibold text-[#F5F5F7]">{entry.family}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {entry.source === 'asset' ? 'Font Admin Assets' : 'Hệ thống'} ·{' '}
                          {entry.formatLabel}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={FONT_SCOPE_META[rule.scope].toneClass}>
                          {rule.scope === 'custom_users'
                            ? `${allowedUsers.length} tài khoản được phép`
                            : FONT_SCOPE_META[rule.scope].label}
                        </span>
                      </div>
                    </div>

                    {/* Right: 4-Way Visual Audience Switcher */}
                    <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                      {isSaving && (
                        <Loader2 className="w-3.5 h-3.5 text-[#D4A359] animate-spin mr-1" />
                      )}
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-xl bg-[#0B0C0E] border border-white/10">
                        {SCOPE_OPTIONS.map((opt) => {
                          const Icon = opt.Icon;
                          const active = rule.scope === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => void handleSelectScope(entry.family, opt.id)}
                              title={FONT_SCOPE_META[opt.id].description}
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

                      {rule.scope === 'custom_users' && (
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedFont((prev) =>
                              prev === entry.family ? null : entry.family
                            )
                          }
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#0B0C0E] hover:bg-[#1B1E25] border border-sky-400/35 text-[11px] font-semibold text-sky-200 cursor-pointer whitespace-nowrap"
                        >
                          {isCustomExpanded ? 'Thu gọn' : `Chọn người (${allowedUsers.length})`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Inline User Allowlist Picker when 'custom_users' is active */}
                  {isCustomExpanded && rule.scope === 'custom_users' && (
                    <div className="px-3.5 py-2.5 border-t border-white/10 bg-[#0E1015] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="text-[#D1D5DB] font-medium">
                          Chọn tài khoản được phép dùng "{entry.family}" (Admin luôn có toàn quyền):
                        </span>
                        <div className="flex items-center gap-2">
                          {memberAccounts.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                void commitFontRule(entry.family, {
                                  scope: 'custom_users',
                                  allowedUsernames: allKnownMemberUsernames,
                                })
                              }
                              className="text-[#D4A359] hover:underline font-semibold cursor-pointer"
                            >
                              Chọn tất cả
                            </button>
                          )}
                          {allowedUsers.length > 0 && (
                            <button
                              type="button"
                              onClick={() =>
                                void commitFontRule(entry.family, {
                                  scope: 'custom_users',
                                  allowedUsernames: [],
                                })
                              }
                              className="text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                            >
                              Bỏ chọn hết
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {allKnownMemberUsernames.map((uname) => {
                          const acc = memberAccounts.find(
                            (a) => a.username.toLowerCase() === uname
                          );
                          const checked = allowedUsers.includes(uname);
                          return (
                            <button
                              key={uname}
                              type="button"
                              onClick={() =>
                                void handleToggleAllowedUser(entry.family, uname)
                              }
                              className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-sky-500/20 border-sky-400/60 text-sky-100'
                                  : 'bg-[#14161B] border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7]'
                              }`}
                            >
                              <span
                                className={`w-3.5 h-3.5 rounded flex items-center justify-center border ${
                                  checked
                                    ? 'bg-sky-400 border-sky-400 text-[#0B0C0E]'
                                    : 'border-white/25'
                                }`}
                              >
                                {checked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                              </span>
                              <span>
                                {acc ? `${acc.displayName} (@${uname})` : `@${uname}`}
                              </span>
                            </button>
                          );
                        })}

                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            void handleAddCustomUsername(entry.family);
                          }}
                          className="flex items-center gap-1"
                        >
                          <input
                            type="text"
                            value={customUsernameDrafts[entry.family] || ''}
                            onChange={(e) =>
                              setCustomUsernameDrafts((prev) => ({
                                ...prev,
                                [entry.family]: e.target.value,
                              }))
                            }
                            placeholder="Thêm @username..."
                            className="min-h-[32px] w-36 px-2.5 rounded-lg bg-[#14161B] border border-white/12 focus:border-sky-400 focus:outline-none text-[11px] text-[#F5F5F7]"
                          />
                          <button
                            type="submit"
                            className="min-h-[32px] px-2.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-[11px] font-semibold text-[#E5E7EB] flex items-center gap-1 cursor-pointer"
                          >
                            <UserPlus className="w-3 h-3" />
                            <span>Thêm</span>
                          </button>
                        </form>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
