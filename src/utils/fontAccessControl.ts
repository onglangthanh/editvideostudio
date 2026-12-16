import {
  AudienceScope,
  BrandAssetItem,
  CustomTitleAnimationPreset,
  DEFAULT_RHYTHM_PROFILES,
  DEFAULT_TITLE_TEMPLATE_ACCESS,
  FontAccessRule,
  FontAudienceScope,
  ResourceAccessRule,
  RhythmProfileItem,
  TitleTemplateAccessConfig,
} from '../types/template';

export const FONT_SCOPE_META: Record<
  FontAudienceScope,
  {
    label: string;
    shortLabel: string;
    description: string;
    toneClass: string;
  }
> = {
  all: {
    label: 'Mọi người',
    shortLabel: 'Mọi người',
    description: 'Tất cả người dùng (Khách, Thành viên, Pro, Admin) đều sử dụng được.',
    toneClass: 'text-emerald-300',
  },
  pro: {
    label: 'Nhóm Pro',
    shortLabel: 'Nhóm Pro',
    description: 'Chỉ mở cho người dùng khi đã được Admin cấp quyền sử dụng gói Pro.',
    toneClass: 'text-[#E8C587]',
  },
  custom_users: {
    label: 'Chỉ định tài khoản',
    shortLabel: 'Chỉ định',
    description: 'Chỉ các tài khoản được Admin tick chọn cụ thể mới sử dụng được.',
    toneClass: 'text-sky-300',
  },
  admin_only: {
    label: 'Chỉ Admin',
    shortLabel: 'Chỉ Admin',
    description: 'Ẩn/khóa đối với người dùng thường; chỉ Admin thiết kế mới sử dụng được.',
    toneClass: 'text-red-300',
  },
};

export const RESOURCE_SCOPE_META = FONT_SCOPE_META;

function parseScope(raw: unknown, fallback: AudienceScope = 'all'): AudienceScope {
  if (raw === 'pro' || raw === 'custom_users' || raw === 'admin_only' || raw === 'all') {
    return raw;
  }
  return fallback;
}

function normalizeRulesRecord(
  rawRules?: Record<string, ResourceAccessRule> | null
): Record<string, ResourceAccessRule> {
  if (!rawRules || typeof rawRules !== 'object') return {};
  const normalized: Record<string, ResourceAccessRule> = {};
  for (const [key, rule] of Object.entries(rawRules)) {
    const cleanKey = key.trim();
    if (!cleanKey || !rule || typeof rule !== 'object') continue;
    const scope = parseScope(rule.scope, 'all');
    const usernames = Array.isArray(rule.allowedUsernames)
      ? Array.from(
          new Set(
            rule.allowedUsernames
              .map((u) => String(u).trim().toLowerCase())
              .filter(Boolean)
          )
        )
      : [];
    normalized[cleanKey] = {
      scope,
      allowedUsernames: scope === 'custom_users' ? usernames : undefined,
      updatedAt: rule.updatedAt,
    };
  }
  return normalized;
}

function normalizeCustomTitleAnimations(
  rawList?: unknown
): CustomTitleAnimationPreset[] {
  if (!Array.isArray(rawList)) return [];
  const out: CustomTitleAnimationPreset[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<CustomTitleAnimationPreset>;
    const id = String(raw.id || '').trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = String(raw.label || 'Custom Effect').trim() || 'Custom Effect';
    out.push({
      id,
      label,
      shortLabel: String(raw.shortLabel || label).trim() || label,
      description: String(raw.description || 'Hiệu ứng chữ tùy chỉnh bởi Admin.').trim(),
      category: raw.category,
      editorKind: raw.editorKind === 'code' ? 'code' : raw.visualConfig ? 'visual' : 'code',
      visualConfig:
        raw.visualConfig && typeof raw.visualConfig === 'object' ? { ...raw.visualConfig } : undefined,
      codeMode: raw.codeMode === 'keyframes' ? 'keyframes' : 'script',
      code: typeof raw.code === 'string' ? raw.code : '',
      entranceDuration:
        typeof raw.entranceDuration === 'number' && Number.isFinite(raw.entranceDuration)
          ? Math.max(0, Math.min(5, raw.entranceDuration))
          : 0.75,
      holdDuration:
        typeof raw.holdDuration === 'number' && Number.isFinite(raw.holdDuration)
          ? Math.max(0.2, Math.min(10, raw.holdDuration))
          : 1.6,
      exitDuration:
        typeof raw.exitDuration === 'number' && Number.isFinite(raw.exitDuration)
          ? Math.max(0, Math.min(5, raw.exitDuration))
          : 0.45,
      enabled: raw.enabled !== false,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    });
  }
  return out;
}

function normalizeRhythmProfiles(rawList?: unknown): RhythmProfileItem[] {
  if (rawList === undefined) {
    return DEFAULT_RHYTHM_PROFILES.map((p) => ({ ...p }));
  }
  if (!Array.isArray(rawList)) {
    return DEFAULT_RHYTHM_PROFILES.map((p) => ({ ...p }));
  }
  const out: RhythmProfileItem[] = [];
  const seen = new Set<string>();
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Partial<RhythmProfileItem>;
    const id = String(raw.id || '').trim();
    const pattern = String(raw.pattern || '').trim();
    if (!id || !pattern || seen.has(id)) continue;
    seen.add(id);
    const totalDur = Number(raw.totalDuration);
    const cleanTotal =
      Number.isFinite(totalDur) && totalDur >= 0.2
        ? Math.min(600, Number(totalDur.toFixed(2)))
        : 15;
    out.push({
      id,
      name: String(raw.name || 'Profile nhịp').trim() || 'Profile nhịp',
      pattern,
      totalDuration: cleanTotal,
      description:
        typeof raw.description === 'string' && raw.description.trim()
          ? raw.description.trim()
          : undefined,
      createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : Date.now(),
      updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : Date.now(),
    });
  }
  const hasAnyV2Default = out.some((p) => p.id.startsWith('rhythm_prof_v2_'));
  if (!hasAnyV2Default && out.length > 0) {
    for (const def of DEFAULT_RHYTHM_PROFILES) {
      if (def.id.startsWith('rhythm_prof_v2_') && !seen.has(def.id)) {
        seen.add(def.id);
        out.push({ ...def });
      }
    }
  }
  return out;
}

export function normalizeTitleTemplateAccessConfig(
  raw?: Partial<TitleTemplateAccessConfig> | null
): TitleTemplateAccessConfig {
  const rawOverrides =
    raw?.titleAnimationOverrides && typeof raw.titleAnimationOverrides === 'object'
      ? raw.titleAnimationOverrides
      : {};
  const cleanOverrides: TitleTemplateAccessConfig['titleAnimationOverrides'] = {};
  for (const [k, v] of Object.entries(rawOverrides)) {
    const cleanKey = k.trim();
    if (!cleanKey || !v || typeof v !== 'object') continue;
    cleanOverrides[cleanKey] = {
      ...v,
      config: v.config && typeof v.config === 'object' ? { ...v.config } : {},
    };
  }

  return {
    userHasProAccess: Boolean(raw?.userHasProAccess),
    fontAccessRules: normalizeRulesRecord(raw?.fontAccessRules),
    defaultFontScope: parseScope(
      raw?.defaultFontScope,
      DEFAULT_TITLE_TEMPLATE_ACCESS.defaultFontScope ?? 'all'
    ),
    lutAccessRules: normalizeRulesRecord(raw?.lutAccessRules),
    defaultLutScope: parseScope(
      raw?.defaultLutScope,
      DEFAULT_TITLE_TEMPLATE_ACCESS.defaultLutScope ?? 'all'
    ),
    assetAccessRules: normalizeRulesRecord(raw?.assetAccessRules),
    defaultAssetScope: parseScope(
      raw?.defaultAssetScope,
      DEFAULT_TITLE_TEMPLATE_ACCESS.defaultAssetScope ?? 'all'
    ),
    titleAnimationAccessRules: normalizeRulesRecord(raw?.titleAnimationAccessRules),
    defaultTitleAnimationScope: parseScope(
      raw?.defaultTitleAnimationScope,
      DEFAULT_TITLE_TEMPLATE_ACCESS.defaultTitleAnimationScope ?? 'all'
    ),
    simpleColorGradingLutIds: Array.isArray(raw?.simpleColorGradingLutIds)
      ? Array.from(
          new Set(
            raw.simpleColorGradingLutIds
              .map((id) => String(id).trim())
              .filter(Boolean)
          )
        ).slice(0, 9)
      : undefined,
    customTitleAnimations: normalizeCustomTitleAnimations(raw?.customTitleAnimations),
    titleAnimationOverrides: cleanOverrides,
    disabledTitleAnimationIds: Array.isArray(raw?.disabledTitleAnimationIds)
      ? Array.from(
          new Set(
            raw.disabledTitleAnimationIds
              .map((id) => String(id).trim())
              .filter(Boolean)
          )
        )
      : [],
    deletedTitleAnimationIds: Array.isArray(raw?.deletedTitleAnimationIds)
      ? Array.from(
          new Set(
            raw.deletedTitleAnimationIds
              .map((id) => String(id).trim())
              .filter(Boolean)
          )
        )
      : [],
    rhythmProfiles: normalizeRhythmProfiles(raw?.rhythmProfiles),
    homeTemplateOverrides: (() => {
      const rawMap =
        raw?.homeTemplateOverrides && typeof raw.homeTemplateOverrides === 'object'
          ? raw.homeTemplateOverrides
          : {};
      const out: Record<string, boolean> = {};
      for (const [k, v] of Object.entries(rawMap)) {
        const cleanKey = String(k).trim();
        if (cleanKey && typeof v === 'boolean') {
          out[cleanKey] = v;
        }
      }
      return out;
    })(),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

function findRuleInMap(
  key: string,
  rules: Record<string, ResourceAccessRule>,
  caseInsensitive = false
): ResourceAccessRule | undefined {
  const target = key.trim();
  if (!target) return undefined;
  if (rules[target]) return rules[target];
  if (caseInsensitive) {
    const lower = target.toLowerCase();
    for (const [k, v] of Object.entries(rules)) {
      if (k.toLowerCase() === lower) return v;
    }
  }
  return undefined;
}

export function getEffectiveFontRule(
  fontFamily: string,
  config?: TitleTemplateAccessConfig | null
): FontAccessRule {
  const normalized = normalizeTitleTemplateAccessConfig(config);
  const found = findRuleInMap(fontFamily, normalized.fontAccessRules ?? {}, true);
  if (found) return found;
  return {
    scope: normalized.defaultFontScope ?? 'all',
  };
}

export function getEffectiveLutRule(
  lutId: string,
  config?: TitleTemplateAccessConfig | null
): ResourceAccessRule {
  const normalized = normalizeTitleTemplateAccessConfig(config);
  const found = findRuleInMap(lutId, normalized.lutAccessRules ?? {}, false);
  if (found) return found;
  return {
    scope: normalized.defaultLutScope ?? 'all',
  };
}

export function getEffectiveBrandAssetRule(
  asset: Pick<BrandAssetItem, 'id' | 'mediaType' | 'fontFamily' | 'name'>,
  config?: TitleTemplateAccessConfig | null
): ResourceAccessRule {
  const normalized = normalizeTitleTemplateAccessConfig(config);
  if (asset.mediaType === 'font') {
    const fontKey = (asset.fontFamily || asset.name.replace(/\.[^.]+$/, '')).trim();
    const byFont = findRuleInMap(fontKey, normalized.fontAccessRules ?? {}, true);
    if (byFont) return byFont;
    const byAsset = findRuleInMap(asset.id, normalized.assetAccessRules ?? {}, false);
    if (byAsset) return byAsset;
    return { scope: normalized.defaultFontScope ?? 'all' };
  }
  const found = findRuleInMap(asset.id, normalized.assetAccessRules ?? {}, false);
  if (found) return found;
  return {
    scope: normalized.defaultAssetScope ?? 'all',
  };
}

export interface FontPermissionCheckResult {
  allowed: boolean;
  rule: FontAccessRule;
  reason?: string;
}

export type ResourcePermissionCheckResult = FontPermissionCheckResult;

function evaluateRuleAgainstSession(
  rule: ResourceAccessRule,
  normalizedCfg: TitleTemplateAccessConfig,
  session: { isAdmin?: boolean; username?: string },
  resourceNoun: string
): ResourcePermissionCheckResult {
  if (session.isAdmin) {
    return { allowed: true, rule };
  }

  if (rule.scope === 'all') {
    return { allowed: true, rule };
  }

  if (rule.scope === 'pro') {
    if (normalizedCfg.userHasProAccess) {
      return { allowed: true, rule };
    }
    return {
      allowed: false,
      rule,
      reason: `${resourceNoun} thuộc nhóm Pro — chưa được Admin bật quyền Pro`,
    };
  }

  if (rule.scope === 'custom_users') {
    const cleanUser = (session.username || '').trim().toLowerCase();
    const allowList = rule.allowedUsernames ?? [];
    if (cleanUser && allowList.includes(cleanUser)) {
      return { allowed: true, rule };
    }
    return {
      allowed: false,
      rule,
      reason: cleanUser
        ? `Tài khoản "${cleanUser}" chưa được Admin cấp quyền dùng ${resourceNoun.toLowerCase()} này`
        : `Cần đăng nhập tài khoản được Admin chỉ định`,
    };
  }

  return {
    allowed: false,
    rule,
    reason: `${resourceNoun} chỉ dành riêng cho Quản trị viên (Admin)`,
  };
}

export function evaluateFontAccess(
  fontFamily: string,
  config: TitleTemplateAccessConfig | null | undefined,
  session: { isAdmin?: boolean; username?: string }
): FontPermissionCheckResult {
  const normalizedCfg = normalizeTitleTemplateAccessConfig(config);
  const rule = getEffectiveFontRule(fontFamily, normalizedCfg);
  return evaluateRuleAgainstSession(rule, normalizedCfg, session, 'Font');
}

export function evaluateLutAccess(
  lutId: string,
  config: TitleTemplateAccessConfig | null | undefined,
  session: { isAdmin?: boolean; username?: string }
): ResourcePermissionCheckResult {
  const normalizedCfg = normalizeTitleTemplateAccessConfig(config);
  const rule = getEffectiveLutRule(lutId, normalizedCfg);
  return evaluateRuleAgainstSession(rule, normalizedCfg, session, 'LUT màu');
}

export function evaluateBrandAssetAccess(
  asset: Pick<BrandAssetItem, 'id' | 'mediaType' | 'fontFamily' | 'name'>,
  config: TitleTemplateAccessConfig | null | undefined,
  session: { isAdmin?: boolean; username?: string }
): ResourcePermissionCheckResult {
  const normalizedCfg = normalizeTitleTemplateAccessConfig(config);
  const rule = getEffectiveBrandAssetRule(asset, normalizedCfg);
  return evaluateRuleAgainstSession(
    rule,
    normalizedCfg,
    session,
    asset.mediaType === 'font' ? 'Font' : 'Tài nguyên'
  );
}

export function getEffectiveTitleAnimationRule(
  presetId: string,
  config?: TitleTemplateAccessConfig | null
): ResourceAccessRule {
  const normalized = normalizeTitleTemplateAccessConfig(config);
  const found = findRuleInMap(presetId, normalized.titleAnimationAccessRules ?? {}, false);
  if (found) return found;
  return {
    scope: normalized.defaultTitleAnimationScope ?? 'all',
  };
}

export function evaluateTitleAnimationAccess(
  presetId: string,
  config: TitleTemplateAccessConfig | null | undefined,
  session: { isAdmin?: boolean; username?: string }
): ResourcePermissionCheckResult {
  if (!presetId || presetId === 'none') {
    return { allowed: true, rule: { scope: 'all' } };
  }
  const normalizedCfg = normalizeTitleTemplateAccessConfig(config);
  const rule = getEffectiveTitleAnimationRule(presetId, normalizedCfg);
  return evaluateRuleAgainstSession(rule, normalizedCfg, session, 'Hiệu ứng chữ');
}
