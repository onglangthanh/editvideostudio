import { getBackendAuthHeaders } from '../template-studio/templateRepository';
import {
  ALL_CANONICAL_TRANSITION_IDS,
  buildTransitionRegistry,
  createDefaultGovernanceConfig,
  getUserAvailableTransitions,
} from './transitionCatalog';
import type {
  TransitionAdminGovernanceConfig,
  TransitionAuditLogEntry,
  TransitionRegistryItem,
} from './types';

const FAVORITES_STORAGE_KEY = 'thienlinh_transition_favorites_v1';
const LOCAL_PROBE_STORAGE_KEY = 'thienlinh_ffmpeg_xfade_probe_v1';

interface LocalProbeCache {
  probedAt: number;
  coreVersionHint: string;
  supportedXfadeNames: string[];
}

function loadFavoritesFromStorage(): Set<string> {
  try {
    const raw = localStorage.getItem(FAVORITES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((x) => String(x || '')));
    }
  } catch {
    // ignore storage errors
  }
  return new Set();
}

function saveFavoritesToStorage(favs: Set<string>): void {
  try {
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(Array.from(favs)));
  } catch {
    // ignore
  }
}

function loadLocalProbeCache(): LocalProbeCache | null {
  try {
    const raw = localStorage.getItem(LOCAL_PROBE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalProbeCache>;
    if (Array.isArray(parsed.supportedXfadeNames)) {
      return {
        probedAt: Number(parsed.probedAt) || Date.now(),
        coreVersionHint: String(parsed.coreVersionHint || 'ffmpeg.wasm'),
        supportedXfadeNames: parsed.supportedXfadeNames.map((s) => String(s || '')),
      };
    }
  } catch {
    // ignore
  }
  return null;
}

function saveLocalProbeCache(cache: LocalProbeCache): void {
  try {
    localStorage.setItem(LOCAL_PROBE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // ignore
  }
}

let cachedGovernance: TransitionAdminGovernanceConfig = createDefaultGovernanceConfig();
let hasLoadedFromServer = false;
let localProbeCache: LocalProbeCache | null =
  typeof window !== 'undefined' ? loadLocalProbeCache() : null;
let favoriteIds: Set<string> =
  typeof window !== 'undefined' ? loadFavoritesFromStorage() : new Set();

const listeners = new Set<() => void>();

function notifyListeners(): void {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore subscriber errors
    }
  }
}

function mergeLocalProbeIntoGovernance(
  gov: TransitionAdminGovernanceConfig
): TransitionAdminGovernanceConfig {
  // Server-probed summary takes precedence; fall back to local browser probe if server hasn't been probed yet.
  const effectiveProbe = gov.ffmpegProbeSummary || (localProbeCache
    ? {
        probedAt: localProbeCache.probedAt,
        coreVersionHint: localProbeCache.coreVersionHint,
        supportedXfadeCount: localProbeCache.supportedXfadeNames.length,
        supportedXfadeNames: localProbeCache.supportedXfadeNames,
      }
    : undefined);

  if (!effectiveProbe) return gov;
  const supportedSet = new Set(effectiveProbe.supportedXfadeNames);
  const nextItems: TransitionAdminGovernanceConfig['items'] = {};
  for (const [id, item] of Object.entries(gov.items || {})) {
    const nextCompat =
      id === 'hard_cut'
        ? 'supported'
        : gov.ffmpegProbeSummary
          ? item.ffmpegSupported
          : supportedSet.has(id)
            ? 'supported'
            : 'unsupported';
    nextItems[id] = {
      ...item,
      ffmpegSupported: nextCompat,
    };
  }
  return {
    ...gov,
    ffmpegProbeSummary: effectiveProbe,
    items: nextItems,
  };
}

export function subscribeTransitionGovernance(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getTransitionGovernanceSnapshot(): TransitionAdminGovernanceConfig {
  return mergeLocalProbeIntoGovernance(cachedGovernance);
}

export function getLiveTransitionRegistry(): TransitionRegistryItem[] {
  return buildTransitionRegistry(getTransitionGovernanceSnapshot(), favoriteIds);
}

export function getLiveAvailableTransitions(): TransitionRegistryItem[] {
  return getUserAvailableTransitions(getLiveTransitionRegistry());
}

export function isTransitionFavorite(effectId: string): boolean {
  return favoriteIds.has(effectId);
}

export function toggleTransitionFavorite(effectId: string): boolean {
  const next = new Set(favoriteIds);
  let nowFav = false;
  if (next.has(effectId)) {
    next.delete(effectId);
    nowFav = false;
  } else {
    next.add(effectId);
    nowFav = true;
  }
  favoriteIds = next;
  saveFavoritesToStorage(next);
  notifyListeners();
  return nowFav;
}

export function applyLocalFfmpegProbeResult(
  supportedXfadeNames: string[],
  coreVersionHint = 'ffmpeg.wasm'
): void {
  const cleanNames = Array.from(new Set(supportedXfadeNames.map((n) => n.trim().toLowerCase()))).filter(Boolean);
  localProbeCache = {
    probedAt: Date.now(),
    coreVersionHint,
    supportedXfadeNames: cleanNames,
  };
  saveLocalProbeCache(localProbeCache);
  notifyListeners();
}

export function markTransitionPreviewResultLocal(
  effectId: string,
  status: 'idle' | 'ok' | 'failed',
  errorMsg?: string
): void {
  const existing = cachedGovernance.items?.[effectId];
  if (!existing) return;
  cachedGovernance = {
    ...cachedGovernance,
    items: {
      ...cachedGovernance.items,
      [effectId]: {
        ...existing,
        previewStatus: status,
        previewError: errorMsg,
      },
    },
  };
  notifyListeners();
}

let inFlightPublicFetch: Promise<TransitionAdminGovernanceConfig> | null = null;

export async function fetchPublicTransitionGovernance(
  forceRefresh = false
): Promise<TransitionAdminGovernanceConfig> {
  if (hasLoadedFromServer && !forceRefresh) {
    return getTransitionGovernanceSnapshot();
  }
  if (inFlightPublicFetch && !forceRefresh) {
    return inFlightPublicFetch;
  }
  inFlightPublicFetch = (async () => {
    try {
      const resp = await fetch('/api/transitions/public', {
        method: 'GET',
        cache: 'no-store',
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as { ok?: boolean; config?: TransitionAdminGovernanceConfig };
      if (data?.config) {
        cachedGovernance = data.config;
        hasLoadedFromServer = true;
        notifyListeners();
      }
    } catch {
      // Keep current cached governance if offline
    } finally {
      inFlightPublicFetch = null;
    }
    return getTransitionGovernanceSnapshot();
  })();
  return inFlightPublicFetch;
}

export async function fetchAdminTransitionGovernance(): Promise<{
  config: TransitionAdminGovernanceConfig;
  auditLogs: TransitionAuditLogEntry[];
}> {
  const resp = await fetch('/api/transitions/admin', {
    method: 'GET',
    headers: {
      ...getBackendAuthHeaders(),
    },
    cache: 'no-store',
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: TransitionAdminGovernanceConfig;
    auditLogs?: TransitionAuditLogEntry[];
    error?: string;
  };
  if (!resp.ok || !data.config) {
    throw new Error(data.error || 'Không thể tải cấu hình Transition Manager (Admin).');
  }
  cachedGovernance = data.config;
  hasLoadedFromServer = true;
  notifyListeners();
  return {
    config: getTransitionGovernanceSnapshot(),
    auditLogs: Array.isArray(data.auditLogs) ? data.auditLogs : [],
  };
}

export async function saveAdminTransitionConfigApi(
  payload: Partial<TransitionAdminGovernanceConfig> & { auditSummary?: string }
): Promise<TransitionAdminGovernanceConfig> {
  const resp = await fetch('/api/transitions/admin/config', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: TransitionAdminGovernanceConfig;
    error?: string;
  };
  if (!resp.ok || !data.config) {
    throw new Error(data.error || 'Không thể lưu cấu hình Transition Manager.');
  }
  cachedGovernance = data.config;
  hasLoadedFromServer = true;
  notifyListeners();
  return getTransitionGovernanceSnapshot();
}

export async function bulkToggleTransitionsApi(
  ids: string[],
  enabled: boolean
): Promise<TransitionAdminGovernanceConfig> {
  const resp = await fetch('/api/transitions/admin/bulk-toggle', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify({ ids, enabled }),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: TransitionAdminGovernanceConfig;
    error?: string;
  };
  if (!resp.ok || !data.config) {
    throw new Error(data.error || 'Không thể bật/tắt hàng loạt hiệu ứng.');
  }
  cachedGovernance = data.config;
  hasLoadedFromServer = true;
  notifyListeners();
  return getTransitionGovernanceSnapshot();
}

export async function saveFfmpegCompatibilityApi(
  supportedXfadeNames: string[],
  coreVersionHint = 'ffmpeg.wasm'
): Promise<TransitionAdminGovernanceConfig> {
  applyLocalFfmpegProbeResult(supportedXfadeNames, coreVersionHint);
  const resp = await fetch('/api/transitions/admin/compatibility', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify({ supportedXfadeNames, coreVersionHint }),
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: TransitionAdminGovernanceConfig;
    error?: string;
  };
  if (!resp.ok || !data.config) {
    throw new Error(data.error || 'Không thể lưu kết quả kiểm tra FFmpeg.');
  }
  cachedGovernance = data.config;
  hasLoadedFromServer = true;
  notifyListeners();
  return getTransitionGovernanceSnapshot();
}

export async function resetAdminTransitionsApi(): Promise<TransitionAdminGovernanceConfig> {
  const resp = await fetch('/api/transitions/admin/reset', {
    method: 'POST',
    headers: {
      ...getBackendAuthHeaders(),
    },
  });
  const data = (await resp.json()) as {
    ok?: boolean;
    config?: TransitionAdminGovernanceConfig;
    error?: string;
  };
  if (!resp.ok || !data.config) {
    throw new Error(data.error || 'Không thể khôi phục mặc định Transition Manager.');
  }
  cachedGovernance = data.config;
  hasLoadedFromServer = true;
  notifyListeners();
  return getTransitionGovernanceSnapshot();
}

export async function validateTransitionSelectionApi(effectIds: string[]): Promise<{
  valid: boolean;
  allowedIds: string[];
  rejectedIds: Array<{ id: string; reason: string }>;
}> {
  const resp = await fetch('/api/transitions/validate-selection', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ effectIds }),
  });
  const data = (await resp.json()) as {
    valid?: boolean;
    allowedIds?: string[];
    rejectedIds?: Array<{ id: string; reason: string }>;
  };
  return {
    valid: Boolean(data.valid),
    allowedIds: Array.isArray(data.allowedIds) ? data.allowedIds : ['hard_cut'],
    rejectedIds: Array.isArray(data.rejectedIds) ? data.rejectedIds : [],
  };
}

export function getAllCanonicalTransitionIds(): string[] {
  return ALL_CANONICAL_TRANSITION_IDS;
}
