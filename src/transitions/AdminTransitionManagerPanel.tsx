import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Cpu,
  History,
  Loader2,
  Play,
  RotateCcw,
  Save,
  Search,
  Star,
  X,
} from 'lucide-react';
import {
  TRANSITION_CATEGORIES,
  buildTransitionRegistry,
  getTransitionRuntimeState,
} from './transitionCatalog';
import {
  bulkToggleTransitionsApi,
  fetchAdminTransitionGovernance,
  resetAdminTransitionsApi,
  saveAdminTransitionConfigApi,
  saveFfmpegCompatibilityApi,
} from './transitionClient';
import {
  probeFFmpegSupportedTransitions,
  renderTransitionPreviewVideo,
} from './ffmpegTransitionPreview';
import { TransitionMotifThumb } from './TransitionMotifThumb';
import type {
  TransitionAdminGovernanceConfig,
  TransitionAuditLogEntry,
  TransitionCategoryId,
  TransitionRegistryItem,
} from './types';

interface AdminTransitionManagerPanelProps {
  onNotify: (kind: 'ok' | 'err', text: string) => void;
}

type SupportFilterMode = 'all' | 'enabled' | 'disabled' | 'supported' | 'unsupported' | 'recommended';

export const AdminTransitionManagerPanel: React.FC<AdminTransitionManagerPanelProps> = ({
  onNotify,
}) => {
  const [governance, setGovernance] = useState<TransitionAdminGovernanceConfig | null>(null);
  const [auditLogs, setAuditLogs] = useState<TransitionAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [probing, setProbing] = useState(false);

  // Filters & Multi-select
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TransitionCategoryId>('all');
  const [statusFilter, setStatusFilter] = useState<SupportFilterMode>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  // Audit Drawer
  const [showAuditModal, setShowAuditModal] = useState(false);

  // Preview Drawer State (Admin can preview even disabled effects!)
  const [previewTarget, setPreviewTarget] = useState<TransitionRegistryItem | null>(null);
  const [previewDurationSec, setPreviewDurationSec] = useState(0.5);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewReqSeqRef = useRef(0);

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminTransitionGovernance();
      setGovernance(data.config);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error ? err.message : 'Không tải được cấu hình Transition Manager.'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAdminData();
  }, [loadAdminData]);

  const registry = useMemo(
    () => buildTransitionRegistry(governance),
    [governance]
  );

  const stats = useMemo(() => {
    const total = registry.length;
    const enabled = registry.filter((r) => r.adminEnabled).length;
    const supported = registry.filter((r) => r.ffmpegSupported === 'supported').length;
    const unsupported = registry.filter((r) => r.ffmpegSupported === 'unsupported').length;
    const unknown = registry.filter((r) => r.ffmpegSupported === 'unknown').length;
    return { total, enabled, supported, unsupported, unknown };
  }, [registry]);

  const filteredRegistry = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return registry.filter((item) => {
      if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) return false;
      if (statusFilter === 'enabled' && !item.adminEnabled) return false;
      if (statusFilter === 'disabled' && item.adminEnabled) return false;
      if (statusFilter === 'supported' && item.ffmpegSupported !== 'supported') return false;
      if (statusFilter === 'unsupported' && item.ffmpegSupported !== 'unsupported') return false;
      if (statusFilter === 'recommended' && !item.isRecommended) return false;
      if (q) {
        const hay = `${item.nameVi} ${item.nameEn} ${item.id} ${item.ffmpegIdentifier} ${item.categoryLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [registry, searchQuery, categoryFilter, statusFilter]);

  const persistGovernance = useCallback(
    async (
      nextConfig: TransitionAdminGovernanceConfig,
      auditSummary: string,
      successMsg?: string
    ) => {
      setSaving(true);
      try {
        const saved = await saveAdminTransitionConfigApi({
          ...nextConfig,
          auditSummary,
        });
        setGovernance(saved);
        if (successMsg) onNotify('ok', successMsg);
        // Refresh audit list silently
        fetchAdminTransitionGovernance()
          .then((d) => setAuditLogs(d.auditLogs))
          .catch(() => {});
      } catch (err) {
        onNotify('err', err instanceof Error ? err.message : 'Lỗi lưu cấu hình.');
      } finally {
        setSaving(false);
      }
    },
    [onNotify]
  );

  const handleToggleOne = async (item: TransitionRegistryItem) => {
    if (!governance || item.id === 'hard_cut') return;
    const nextEnabled = !item.adminEnabled;
    const nextGov: TransitionAdminGovernanceConfig = {
      ...governance,
      items: {
        ...governance.items,
        [item.id]: {
          ...governance.items[item.id],
          id: item.id,
          adminEnabled: nextEnabled,
          sortOrder: item.sortOrder,
          isRecommended: item.isRecommended,
          defaultDurationSec: item.defaultDurationSec,
        },
      },
    };
    if (!nextEnabled && nextGov.defaultTransitionId === item.id) {
      nextGov.defaultTransitionId = 'hard_cut';
    }
    setGovernance(nextGov);
    await persistGovernance(
      nextGov,
      `${nextEnabled ? 'Bật' : 'Tắt'} hiệu ứng "${item.nameEn}" (${item.id}).`
    );
  };

  const handleToggleRecommended = async (item: TransitionRegistryItem) => {
    if (!governance) return;
    const nextRec = !item.isRecommended;
    const nextGov: TransitionAdminGovernanceConfig = {
      ...governance,
      items: {
        ...governance.items,
        [item.id]: {
          ...governance.items[item.id],
          id: item.id,
          adminEnabled: item.adminEnabled,
          sortOrder: item.sortOrder,
          isRecommended: nextRec,
          defaultDurationSec: item.defaultDurationSec,
        },
      },
    };
    setGovernance(nextGov);
    await persistGovernance(
      nextGov,
      `${nextRec ? 'Đánh dấu' : 'Bỏ'} khuyến nghị cho "${item.nameEn}".`
    );
  };

  const handleDurationChange = (item: TransitionRegistryItem, rawVal: string) => {
    if (!governance || item.id === 'hard_cut') return;
    const num = Math.max(0.15, Math.min(2.5, Number(rawVal) || 0.45));
    setGovernance({
      ...governance,
      items: {
        ...governance.items,
        [item.id]: {
          ...governance.items[item.id],
          id: item.id,
          adminEnabled: item.adminEnabled,
          sortOrder: item.sortOrder,
          isRecommended: item.isRecommended,
          defaultDurationSec: Number(num.toFixed(2)),
        },
      },
    });
  };

  const handleMoveOrder = async (item: TransitionRegistryItem, delta: -1 | 1) => {
    if (!governance) return;
    const ordered = [...registry];
    const idx = ordered.findIndex((r) => r.id === item.id);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;
    const [moved] = ordered.splice(idx, 1);
    ordered.splice(targetIdx, 0, moved);

    const nextItems = { ...governance.items };
    ordered.forEach((entry, newIdx) => {
      nextItems[entry.id] = {
        ...nextItems[entry.id],
        id: entry.id,
        adminEnabled: entry.adminEnabled,
        isRecommended: entry.isRecommended,
        defaultDurationSec: entry.defaultDurationSec,
        sortOrder: newIdx + 1,
      };
    });
    const nextGov = { ...governance, items: nextItems };
    setGovernance(nextGov);
    await persistGovernance(nextGov, `Đổi thứ tự hiển thị hiệu ứng "${item.nameEn}".`);
  };

  const handleBulkToggle = async (enabled: boolean) => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setSaving(true);
    try {
      const updated = await bulkToggleTransitionsApi(ids, enabled);
      setGovernance(updated);
      setSelectedIds(new Set());
      onNotify(
        'ok',
        `Đã ${enabled ? 'bật' : 'tắt'} ${ids.length} hiệu ứng chuyển cảnh.`
      );
      fetchAdminTransitionGovernance()
        .then((d) => setAuditLogs(d.auditLogs))
        .catch(() => {});
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Lỗi thao tác hàng loạt.');
    } finally {
      setSaving(false);
    }
  };

  const handleProbeFfmpeg = async () => {
    setProbing(true);
    try {
      const res = await probeFFmpegSupportedTransitions();
      const saved = await saveFfmpegCompatibilityApi(
        res.supportedXfadeNames,
        'ffmpeg-core.wasm (live probe)'
      );
      setGovernance(saved);
      onNotify(
        'ok',
        `Đã đối chiếu FFmpeg.wasm: xác nhận ${res.supportedXfadeNames.length} hiệu ứng xfade hỗ trợ thực tế.`
      );
      fetchAdminTransitionGovernance()
        .then((d) => setAuditLogs(d.auditLogs))
        .catch(() => {});
    } catch (err) {
      onNotify(
        'err',
        err instanceof Error
          ? err.message
          : 'Không thể kiểm tra bộ lọc FFmpeg.wasm.'
      );
    } finally {
      setProbing(false);
    }
  };

  const handleResetDefaults = async () => {
    setSaving(true);
    try {
      const updated = await resetAdminTransitionsApi();
      setGovernance(updated);
      setSelectedIds(new Set());
      onNotify('ok', 'Đã khôi phục toàn bộ cấu hình Transition Manager về mặc định.');
      fetchAdminTransitionGovernance()
        .then((d) => setAuditLogs(d.auditLogs))
        .catch(() => {});
    } catch (err) {
      onNotify('err', err instanceof Error ? err.message : 'Không thể khôi phục mặc định.');
    } finally {
      setSaving(false);
    }
  };

  const triggerPreviewRender = async (
    item: TransitionRegistryItem,
    durSec: number
  ) => {
    const seq = ++previewReqSeqRef.current;
    setPreviewTarget(item);
    setPreviewDurationSec(durSec);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewVideoUrl(null);

    try {
      const res = await renderTransitionPreviewVideo({
        transitionId: item.id,
        durationSec: durSec,
        allowAdminPreview: true,
      });
      if (previewReqSeqRef.current !== seq) return;
      setPreviewVideoUrl(res.blobUrl);
    } catch (err) {
      if (previewReqSeqRef.current !== seq) return;
      setPreviewError(
        err instanceof Error ? err.message : 'Không dựng được Preview FFmpeg.'
      );
    } finally {
      if (previewReqSeqRef.current === seq) {
        setPreviewLoading(false);
      }
    }
  };

  const allFilteredSelected =
    filteredRegistry.length > 0 &&
    filteredRegistry.every((r) => selectedIds.has(r.id));

  const toggleSelectAllFiltered = () => {
    const next = new Set(selectedIds);
    if (allFilteredSelected) {
      for (const r of filteredRegistry) next.delete(r.id);
    } else {
      for (const r of filteredRegistry) next.add(r.id);
    }
    setSelectedIds(next);
  };

  if (loading && !governance) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2 text-sm text-[#9CA3AF]">
        <Loader2 className="w-4 h-4 animate-spin text-[#D4A359]" />
        <span>Đang tải thư viện Transition Manager...</span>
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] text-[#F5F5F7] overflow-hidden">
      {/* Header & Operational Summary */}
      <div className="px-4 py-3 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5 flex-wrap">
            <h2 className="text-sm font-bold text-[#F5F5F7]">
              Transition Manager · Quản trị hiệu ứng chuyển cảnh
            </h2>
            <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
              {stats.enabled}/{stats.total} đang bật · {stats.supported} FFmpeg hỗ trợ ·{' '}
              {stats.unsupported} không hỗ trợ
            </span>
          </div>
          <p className="text-[11.5px] text-[#9CA3AF] mt-0.5">
            Chỉ hiệu ứng đã được xác nhận hỗ trợ FFmpeg và bật quyền mới hiển thị cho người dùng thông thường.
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={handleProbeFfmpeg}
            disabled={probing}
            className="min-h-[34px] px-3 rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] disabled:opacity-60 text-[#0B0C0E] text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {probing ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Cpu className="w-3.5 h-3.5" />
            )}
            <span>
              {probing ? 'Đang kiểm tra FFmpeg...' : 'Kiểm tra tương thích FFmpeg'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowAuditModal(true)}
            className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <History className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>Nhật ký ({auditLogs.length})</span>
          </button>

          <button
            type="button"
            onClick={handleResetDefaults}
            disabled={saving}
            className="min-h-[34px] px-3 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Khôi phục mặc định</span>
          </button>
        </div>
      </div>

      {/* Warning banner when FFmpeg compatibility has never been probed */}
      {!governance?.ffmpegProbeSummary && (
        <div className="px-4 py-2 bg-amber-500/12 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs text-amber-200 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Bản FFmpeg.wasm hiện tại chưa được đối chiếu bộ lọc xfade thực tế. Hãy bấm{' '}
              <strong className="text-amber-100">Kiểm tra tương thích FFmpeg</strong> để xác nhận hiệu ứng nào hoạt động trước khi cấp phép.
            </span>
          </div>
          <button
            type="button"
            onClick={handleProbeFfmpeg}
            disabled={probing}
            className="px-2.5 py-1 rounded bg-amber-400/20 hover:bg-amber-400/30 text-amber-100 font-semibold whitespace-nowrap cursor-pointer shrink-0"
          >
            Kiểm tra ngay
          </button>
        </div>
      )}

      {/* Global Default & Bulk Action Strip */}
      {governance && (
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#101217] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-xs text-[#D1D5DB]">
              <span className="text-[#9CA3AF] whitespace-nowrap">Mặc định toàn hệ thống:</span>
              <select
                value={governance.defaultTransitionId}
                onChange={(e) => {
                  const nextGov = { ...governance, defaultTransitionId: e.target.value };
                  setGovernance(nextGov);
                }}
                className="bg-[#181B22] border border-white/15 rounded-lg px-2.5 py-1.5 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              >
                {registry
                  .filter((r) => r.adminEnabled && r.ffmpegSupported !== 'unsupported')
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nameVi} ({r.ffmpegIdentifier})
                    </option>
                  ))}
              </select>
            </label>

            <label className="flex items-center gap-2 text-xs text-[#D1D5DB]">
              <span className="text-[#9CA3AF] whitespace-nowrap">Thời lượng mặc định:</span>
              <input
                type="number"
                step={0.05}
                min={0.15}
                max={2.5}
                value={governance.defaultDurationSec}
                onChange={(e) => {
                  const v = Math.max(0.15, Math.min(2.5, Number(e.target.value) || 0.45));
                  setGovernance({ ...governance, defaultDurationSec: Number(v.toFixed(2)) });
                }}
                className="w-20 bg-[#181B22] border border-white/15 rounded-lg px-2 py-1.5 text-xs font-mono-tabular text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
              />
              <span className="text-[#9CA3AF]">giây</span>
            </label>

            <button
              type="button"
              disabled={saving}
              onClick={() =>
                persistGovernance(
                  governance,
                  `Lưu cấu hình mặc định (${governance.defaultTransitionId}, ${governance.defaultDurationSec}s) & thời lượng.`,
                  'Đã lưu cấu hình Transition Manager.'
                )
              }
              className="min-h-[30px] px-2.5 rounded-lg bg-[#232732] hover:bg-[#2F3544] border border-white/15 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
            >
              {saving ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4A359]" />
              ) : (
                <Save className="w-3.5 h-3.5 text-[#D4A359]" />
              )}
              <span>Lưu thay đổi</span>
            </button>
          </div>

          {governance.ffmpegProbeSummary && (
            <div className="text-[11px] text-emerald-300/90 flex items-center gap-1.5 font-mono-tabular">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>
                FFmpeg xác nhận {governance.ffmpegProbeSummary.supportedXfadeCount} xfade ·{' '}
                {new Date(governance.ffmpegProbeSummary.probedAt).toLocaleTimeString('vi-VN')}
              </span>
            </div>
          )}
        </div>
      )}

      {/* Search, Filter & Batch Selection Bar */}
      <div className="px-4 py-2.5 border-b border-white/10 bg-[#0E1014] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
          <div className="relative min-w-[200px] max-w-[280px] flex-1">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tên hiệu ứng hoặc filter FFmpeg..."
              className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#161920] border border-white/12 text-xs text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | TransitionCategoryId)}
            className="bg-[#161920] border border-white/12 rounded-lg px-2.5 py-1.5 text-xs text-[#E5E7EB] focus:outline-none focus:border-[#D4A359]"
          >
            <option value="all">Tất cả nhóm ({registry.length})</option>
            {TRANSITION_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as SupportFilterMode)}
            className="bg-[#161920] border border-white/12 rounded-lg px-2.5 py-1.5 text-xs text-[#E5E7EB] focus:outline-none focus:border-[#D4A359]"
          >
            <option value="all">Mọi trạng thái</option>
            <option value="enabled">Đang bật cho User</option>
            <option value="disabled">Đang tắt bởi Admin</option>
            <option value="supported">FFmpeg hỗ trợ</option>
            <option value="unsupported">FFmpeg không hỗ trợ</option>
            <option value="recommended">Khuyến nghị</option>
          </select>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={toggleSelectAllFiltered}
            className="px-2.5 py-1.5 rounded-lg bg-[#181B22] hover:bg-[#222732] border border-white/12 text-xs text-[#D1D5DB] cursor-pointer whitespace-nowrap"
          >
            {allFilteredSelected ? 'Bỏ chọn đang lọc' : `Chọn tất cả (${filteredRegistry.length})`}
          </button>

          {selectedIds.size > 0 && (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleBulkToggle(true)}
                className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/35 text-xs font-semibold text-emerald-200 cursor-pointer whitespace-nowrap"
              >
                Bật {selectedIds.size} mục
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => handleBulkToggle(false)}
                className="px-2.5 py-1.5 rounded-lg bg-red-500/18 hover:bg-red-500/28 border border-red-500/35 text-xs font-semibold text-red-200 cursor-pointer whitespace-nowrap"
              >
                Tắt {selectedIds.size} mục
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Content Split: Catalog List + Optional Preview Drawer */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
          <div className="rounded-xl border border-white/10 bg-[#13151A] overflow-hidden">
            <div className="divide-y divide-white/[0.07]">
              {filteredRegistry.map((item, idx) => {
                const state = getTransitionRuntimeState(item);
                const checked = selectedIds.has(item.id);
                const isHardCut = item.id === 'hard_cut';

                return (
                  <div
                    key={item.id}
                    className={`px-3 py-2.5 flex flex-wrap md:flex-nowrap items-center gap-3 transition-colors ${
                      item.adminEnabled ? 'hover:bg-white/[0.025]' : 'bg-black/25 hover:bg-white/[0.02]'
                    }`}
                  >
                    {/* Checkbox + Sort Order */}
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isHardCut}
                        onChange={() => {
                          const next = new Set(selectedIds);
                          if (next.has(item.id)) next.delete(item.id);
                          else next.add(item.id);
                          setSelectedIds(next);
                        }}
                        aria-label={`Chọn ${item.nameVi}`}
                        className="w-4 h-4 accent-[#D4A359] cursor-pointer disabled:opacity-40"
                      />

                      <div className="flex flex-col items-center">
                        <button
                          type="button"
                          onClick={() => handleMoveOrder(item, -1)}
                          disabled={idx === 0 || categoryFilter !== 'all' || Boolean(searchQuery)}
                          title="Đưa lên"
                          className="p-0.5 text-[#6B7280] hover:text-[#F5F5F7] disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <span className="text-[10px] font-mono-tabular text-[#6B7280]">
                          {item.sortOrder}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleMoveOrder(item, 1)}
                          disabled={
                            idx === filteredRegistry.length - 1 ||
                            categoryFilter !== 'all' ||
                            Boolean(searchQuery)
                          }
                          title="Đưa xuống"
                          className="p-0.5 text-[#6B7280] hover:text-[#F5F5F7] disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Visual Motif Thumb */}
                    <TransitionMotifThumb
                      effectId={item.id}
                      compact
                      disabled={state === 'unsupported' || !item.adminEnabled}
                    />

                    {/* Identity & Description */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#F5F5F7]">
                          {item.nameVi}
                        </span>
                        <span className="text-[11px] text-[#9CA3AF]">
                          · {item.nameEn}
                        </span>
                        <code className="text-[10.5px] font-mono text-[#D4A359]/90">
                          {item.ffmpegIdentifier}
                        </code>
                        {item.isDefault && (
                          <span className="text-[10.5px] font-semibold text-[#E8C587]">
                            · Mặc định
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] mt-0.5 truncate">
                        {item.categoryLabel} · {item.descriptionVi}
                      </div>
                    </div>

                    {/* Compatibility State (Typography-first) */}
                    <div className="w-40 shrink-0 text-[11px]">
                      {item.ffmpegSupported === 'supported' ? (
                        <span className="text-emerald-400 font-medium">
                          ● Hỗ trợ FFmpeg
                        </span>
                      ) : item.ffmpegSupported === 'unsupported' ? (
                        <span className="text-red-400 font-medium">
                          ✕ Không hỗ trợ bản hiện tại
                        </span>
                      ) : (
                        <span className="text-amber-300 font-medium">
                          ○ Chưa xác nhận FFmpeg
                        </span>
                      )}
                      {item.previewStatus === 'failed' && (
                        <div className="text-[10px] text-red-400 truncate" title={item.previewError}>
                          Lỗi Preview
                        </div>
                      )}
                    </div>

                    {/* Default Duration Input */}
                    <div className="flex items-center gap-1 shrink-0">
                      <input
                        type="number"
                        step={0.05}
                        min={0.15}
                        max={2.5}
                        disabled={isHardCut}
                        value={isHardCut ? 0 : item.defaultDurationSec}
                        onChange={(e) => handleDurationChange(item, e.target.value)}
                        aria-label={`Thời lượng mặc định ${item.nameVi}`}
                        className="w-16 bg-[#0B0C0E] border border-white/12 rounded-md px-2 py-1 text-xs font-mono-tabular text-[#E5E7EB] disabled:opacity-40 focus:outline-none focus:border-[#D4A359]"
                      />
                      <span className="text-[11px] text-[#6B7280]">s</span>
                    </div>

                    {/* Controls: Recommended, Preview, Enable/Disable */}
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleRecommended(item)}
                        title={item.isRecommended ? 'Bỏ khuyến nghị' : 'Đánh dấu khuyến nghị'}
                        className={`p-1.5 rounded-lg border transition-colors cursor-pointer ${
                          item.isRecommended
                            ? 'bg-[#D4A359]/18 border-[#D4A359]/45 text-[#E8C587]'
                            : 'bg-[#181B22] border-white/10 text-[#6B7280] hover:text-[#D1D5DB]'
                        }`}
                      >
                        <Star
                          className="w-3.5 h-3.5"
                          fill={item.isRecommended ? 'currentColor' : 'none'}
                        />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          void triggerPreviewRender(
                            item,
                            item.id === 'hard_cut' ? 0 : item.defaultDurationSec
                          )
                        }
                        className="min-h-[30px] px-2.5 rounded-lg bg-[#1A1D24] hover:bg-[#252A36] border border-white/12 text-[11.5px] font-medium text-[#E5E7EB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Play className="w-3 h-3 text-[#D4A359]" />
                        <span>Preview</span>
                      </button>

                      <button
                        type="button"
                        disabled={isHardCut || saving}
                        onClick={() => handleToggleOne(item)}
                        aria-pressed={item.adminEnabled}
                        className={`min-w-[82px] min-h-[30px] px-2.5 rounded-lg text-[11.5px] font-semibold border transition-colors cursor-pointer whitespace-nowrap disabled:opacity-50 ${
                          item.adminEnabled
                            ? 'bg-emerald-500/16 border-emerald-500/40 text-emerald-200 hover:bg-emerald-500/24'
                            : 'bg-white/[0.04] border-white/12 text-[#9CA3AF] hover:text-[#E5E7EB]'
                        }`}
                      >
                        {isHardCut ? 'Luôn bật' : item.adminEnabled ? 'Đang bật' : 'Đang tắt'}
                      </button>
                    </div>
                  </div>
                );
              })}

              {filteredRegistry.length === 0 && (
                <div className="py-12 text-center text-xs text-[#9CA3AF]">
                  Không có hiệu ứng nào khớp bộ lọc hiện tại.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Side Preview Drawer inside Admin Manager */}
        {previewTarget && (
          <aside className="w-80 sm:w-96 border-l border-white/10 bg-[#121419] p-4 flex flex-col gap-3 shrink-0 overflow-y-auto">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#D4A359]">
                  Admin Preview (FFmpeg.wasm)
                </div>
                <h3 className="text-sm font-bold text-[#F5F5F7] truncate">
                  {previewTarget.nameVi}
                </h3>
                <div className="text-[11px] text-[#9CA3AF] font-mono">
                  {previewTarget.nameEn} · {previewTarget.ffmpegIdentifier}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewTarget(null);
                  setPreviewVideoUrl(null);
                  setPreviewError(null);
                }}
                className="p-1.5 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="aspect-video rounded-xl bg-black border border-white/12 overflow-hidden flex items-center justify-center">
              {previewLoading ? (
                <div className="flex flex-col items-center gap-2 text-xs text-[#D1D5DB]">
                  <Loader2 className="w-6 h-6 animate-spin text-[#D4A359]" />
                  <span>Đang ghép clip mẫu bằng FFmpeg...</span>
                </div>
              ) : previewError ? (
                <div className="p-3 text-center text-xs text-red-300 space-y-1.5">
                  <AlertTriangle className="w-5 h-5 text-red-400 mx-auto" />
                  <p>{previewError}</p>
                </div>
              ) : previewVideoUrl ? (
                <video
                  key={previewVideoUrl}
                  src={previewVideoUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className="w-full h-full object-contain"
                />
              ) : null}
            </div>

            {previewTarget.id !== 'hard_cut' && (
              <div className="space-y-2 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#9CA3AF]">Thời lượng test:</span>
                  <span className="font-mono-tabular font-semibold text-[#E8C587]">
                    {previewDurationSec.toFixed(2)}s
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.8}
                  step={0.05}
                  value={previewDurationSec}
                  onChange={(e) => setPreviewDurationSec(Number(e.target.value))}
                  className="w-full accent-[#D4A359] cursor-pointer"
                />
                <button
                  type="button"
                  disabled={previewLoading}
                  onClick={() => void triggerPreviewRender(previewTarget, previewDurationSec)}
                  className="w-full min-h-[34px] rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] text-[#0B0C0E] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Dựng lại Preview</span>
                </button>
              </div>
            )}

            <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
              {previewTarget.descriptionVi} Preview chạy trực tiếp bằng FFmpeg.wasm trên 2 cảnh mẫu 320×180 và được cache tạm theo cặp (hiệu ứng, thời lượng).
            </p>
          </aside>
        )}
      </div>

      {/* Audit Log Modal */}
      {showAuditModal && (
        <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[80vh] rounded-2xl border border-white/12 bg-[#14161B] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <History className="w-4 h-4 text-[#D4A359]" />
                <h3 className="text-sm font-bold text-[#F5F5F7]">
                  Nhật ký chỉnh sửa Transition Manager
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="p-1 rounded-lg hover:bg-white/10 text-[#9CA3AF] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 divide-y divide-white/[0.07]">
              {auditLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#9CA3AF]">
                  Chưa có thao tác chỉnh sửa nào được ghi nhận.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div key={log.id} className="py-2.5 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#F5F5F7]">{log.summary}</div>
                      <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                        {log.actorName} ({log.actorRole}) · {log.action}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono-tabular text-[#6B7280] shrink-0">
                      {new Date(log.at).toLocaleString('vi-VN')}
                    </span>
                  </div>
                ))
              )}
            </div>
            <div className="px-4 py-2.5 border-t border-white/10 flex justify-end">
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="px-3 py-1.5 rounded-lg bg-[#232732] hover:bg-[#2F3544] text-xs font-medium text-[#F5F5F7] flex items-center gap-1 cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Đóng</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
