import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileEdit,
  FilePlus2,
  LayoutList,
  Plus,
  RotateCcw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import {
  bulkUpdateContentPlansOnServer,
  createContentPlansOnServer,
  createPublicationRecordOnServer,
  deleteContentPlanOnServer,
  deletePublicationRecordOnServer,
  updateContentPlanOnServer,
} from './contentApiClient';
import {
  CONTENT_PLAN_CHANNELS,
  CONTENT_PLAN_STATUSES,
  ContentArticleRecord,
  ContentPlanChannel,
  ContentPlanRecord,
  ContentPlanWorkflowStatus,
  ContentRdDashboardState,
  ContentTopicProfile,
  KNOWLEDGE_CATEGORIES,
  KnowledgeCategoryId,
} from './types';

interface ContentPlanPanelProps {
  state: ContentRdDashboardState;
  onStateChange: (next: ContentRdDashboardState) => void;
  onDevelopArticleFromPlan: (
    topic: ContentTopicProfile,
    plan: ContentPlanRecord,
    existingArticle: ContentArticleRecord | null
  ) => void;
  onOpenArticle: (article: ContentArticleRecord) => void;
  onInspectTopic?: (topic: ContentTopicProfile) => void;
  onSwitchToBank: () => void;
  onNotify?: (msg: string) => void;
}

type PlanViewMode = 'table' | 'calendar' | 'publications';

function shiftMonthString(ym: string, deltaMonths: number): string {
  const [yStr, mStr] = ym.split('-');
  const y = Number(yStr) || new Date().getFullYear();
  const m = (Number(mStr) || new Date().getMonth() + 1) - 1;
  const d = new Date(y, m + deltaMonths, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export const ContentPlanPanel: React.FC<ContentPlanPanelProps> = ({
  state,
  onStateChange,
  onDevelopArticleFromPlan,
  onOpenArticle,
  onInspectTopic,
  onSwitchToBank,
  onNotify,
}) => {
  const [viewMode, setViewMode] = useState<PlanViewMode>('table');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ContentPlanWorkflowStatus>('all');
  const [channelFilter, setChannelFilter] = useState<'all' | ContentPlanChannel>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | KnowledgeCategoryId>('all');
  const [weekFilter, setWeekFilter] = useState<string>('all');
  const [assigneeFilter, setAssigneeFilter] = useState<string>('all');

  // Inline text drafts for assignee & notes
  const [assigneeDrafts, setAssigneeDrafts] = useState<Record<string, string>>({});
  const [notesDrafts, setNotesDrafts] = useState<Record<string, string>>({});

  // Multi-select & bulk operations
  const [selectedPlanIds, setSelectedPlanIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkStatusTarget, setBulkStatusTarget] =
    useState<ContentPlanWorkflowStatus>('ready');
  const [bulkChannelTarget, setBulkChannelTarget] = useState<'' | ContentPlanChannel>('');
  const [bulkDateTarget, setBulkDateTarget] = useState('');
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Calendar month navigation
  const [calendarMonth, setCalendarMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );

  // Quick Add from TopicBank modal
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [pickedTopicId, setPickedTopicId] = useState('');
  const [newPlanDate, setNewPlanDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [newPlanChannel, setNewPlanChannel] =
    useState<ContentPlanChannel>('fanpage');
  const [newPlanAssignee, setNewPlanAssignee] = useState('Biên tập viên');
  const [newPlanNotes, setNewPlanNotes] = useState('');

  // Publication log modal
  const [pubModalArticle, setPubModalArticle] = useState<ContentArticleRecord | null>(null);
  const [pubTargetPlanId, setPubTargetPlanId] = useState<string | undefined>(undefined);
  const [pubChannel, setPubChannel] = useState<ContentPlanChannel>('fanpage');
  const [pubUrl, setPubUrl] = useState('');
  const [pubNotes, setPubNotes] = useState('');

  const weekOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of state.contentPlans) {
      if (p.weekLabel) set.add(p.weekLabel);
    }
    return Array.from(set).sort().reverse();
  }, [state.contentPlans]);

  const assigneeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of state.contentPlans) {
      if (p.assignee?.trim()) set.add(p.assignee.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [state.contentPlans]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...state.contentPlans]
      .filter((p) => {
        if (statusFilter !== 'all' && p.workflowStatus !== statusFilter) return false;
        if (channelFilter !== 'all' && p.targetChannel !== channelFilter) return false;
        if (categoryFilter !== 'all' && p.categoryGroup !== categoryFilter) return false;
        if (weekFilter !== 'all' && p.weekLabel !== weekFilter) return false;
        if (assigneeFilter !== 'all' && p.assignee.trim() !== assigneeFilter) return false;
        if (!q) return true;
        return (
          p.topicTitle.toLowerCase().includes(q) ||
          p.assignee.toLowerCase().includes(q) ||
          p.plannedDate.includes(q) ||
          (p.notes || '').toLowerCase().includes(q) ||
          (p.weekLabel || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.plannedDate.localeCompare(b.plannedDate));
  }, [
    state.contentPlans,
    searchQuery,
    statusFilter,
    channelFilter,
    categoryFilter,
    weekFilter,
    assigneeFilter,
  ]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    statusFilter !== 'all' ||
    channelFilter !== 'all' ||
    categoryFilter !== 'all' ||
    weekFilter !== 'all' ||
    assigneeFilter !== 'all';

  const resetFilters = () => {
    setSearchQuery('');
    setStatusFilter('all');
    setChannelFilter('all');
    setCategoryFilter('all');
    setWeekFilter('all');
    setAssigneeFilter('all');
  };

  const analytics = useMemo(() => {
    const totalPlans = state.contentPlans.length;
    const readyOrPub = state.contentPlans.filter(
      (p) => p.workflowStatus === 'ready' || p.workflowStatus === 'published'
    ).length;
    const unusedTopics = state.topics.filter(
      (t) => (t.usageStatus || 'unused') === 'unused'
    ).length;
    const totalArticles = state.articles.length;
    const totalPublications = state.publicationRecords.length;

    const byChannel = CONTENT_PLAN_CHANNELS.map((ch) => ({
      ...ch,
      count: state.contentPlans.filter((p) => p.targetChannel === ch.id).length,
    }));

    return {
      totalPlans,
      readyOrPub,
      unusedTopics,
      totalArticles,
      totalPublications,
      byChannel,
    };
  }, [state.contentPlans, state.topics, state.articles, state.publicationRecords]);

  // Sort unused topics first inside Quick Add modal dropdown
  const sortedTopicsForAdd = useMemo(() => {
    return [...state.topics].sort((a, b) => {
      const ua = a.usageStatus || 'unused';
      const ub = b.usageStatus || 'unused';
      if (ua === 'unused' && ub !== 'unused') return -1;
      if (ua !== 'unused' && ub === 'unused') return 1;
      return b.createdAt - a.createdAt;
    });
  }, [state.topics]);

  const pickedTopicDuplicateNotice = useMemo(() => {
    if (!pickedTopicId) return null;
    const existingPub = state.publicationRecords.find(
      (pub) => pub.topicId === pickedTopicId && pub.status === 'published'
    );
    if (existingPub) {
      return `Lưu ý: Chủ đề này đã từng xuất bản ngày ${new Date(existingPub.publishedAt).toLocaleDateString('vi-VN')} (${existingPub.channel}).`;
    }
    const existingPlan = state.contentPlans.find(
      (p) => p.topicId === pickedTopicId && p.workflowStatus !== 'archived'
    );
    if (existingPlan) {
      return `Lưu ý: Chủ đề này đang nằm trong kế hoạch ngày ${existingPlan.plannedDate} (${existingPlan.targetChannel}).`;
    }
    return null;
  }, [pickedTopicId, state.contentPlans, state.publicationRecords]);

  const calendarDays = useMemo(() => {
    const [yStr, mStr] = calendarMonth.split('-');
    const year = Number(yStr) || new Date().getFullYear();
    const month = Number(mStr) || new Date().getMonth() + 1;
    const daysInMonth = new Date(year, month, 0).getDate();
    const firstWeekday = (new Date(year, month - 1, 1).getDay() + 6) % 7; // Mon=0

    const byDate = new Map<string, ContentPlanRecord[]>();
    for (const p of filteredPlans) {
      if (!p.plannedDate.startsWith(calendarMonth)) continue;
      const arr = byDate.get(p.plannedDate) || [];
      arr.push(p);
      byDate.set(p.plannedDate, arr);
    }

    const cells: Array<{ date: string | null; dayNum?: number; items: ContentPlanRecord[] }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ date: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const dateStr = `${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      cells.push({ date: dateStr, dayNum: d, items: byDate.get(dateStr) || [] });
    }
    return cells;
  }, [calendarMonth, filteredPlans]);

  const allVisibleSelected =
    filteredPlans.length > 0 &&
    filteredPlans.every((p) => selectedPlanIds.includes(p.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(filteredPlans.map((p) => p.id));
      setSelectedPlanIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedPlanIds, ...filteredPlans.map((p) => p.id)]);
      setSelectedPlanIds(Array.from(merged));
    }
  };

  const toggleSelectOnePlan = (id: string) => {
    setSelectedPlanIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handlePlanPatch = async (planId: string, patch: Partial<ContentPlanRecord>) => {
    try {
      const res = await updateContentPlanOnServer(planId, patch);
      onStateChange(res.state);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Cập nhật kế hoạch thất bại.');
    }
  };

  const commitAssigneeDraft = async (plan: ContentPlanRecord) => {
    const draft = assigneeDrafts[plan.id];
    if (draft === undefined) return;
    const trimmed = draft.trim() || 'Biên tập viên';
    setAssigneeDrafts((prev) => {
      const next = { ...prev };
      delete next[plan.id];
      return next;
    });
    if (trimmed !== plan.assignee) {
      await handlePlanPatch(plan.id, { assignee: trimmed });
    }
  };

  const commitNotesDraft = async (plan: ContentPlanRecord) => {
    const draft = notesDrafts[plan.id];
    if (draft === undefined) return;
    const trimmed = draft.trim();
    setNotesDrafts((prev) => {
      const next = { ...prev };
      delete next[plan.id];
      return next;
    });
    if (trimmed !== (plan.notes || '')) {
      await handlePlanPatch(plan.id, { notes: trimmed });
    }
  };

  const handleBulkUpdatePlans = async (
    action: ContentPlanWorkflowStatus | 'delete' | 'update'
  ) => {
    if (selectedPlanIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateContentPlansOnServer({
        planIds: selectedPlanIds,
        action,
        targetChannel: bulkChannelTarget || undefined,
        plannedDate: bulkDateTarget || undefined,
      });
      onStateChange(res.state);
      const count = selectedPlanIds.length;
      setSelectedPlanIds([]);
      setConfirmBulkDelete(false);
      setBulkChannelTarget('');
      setBulkDateTarget('');
      onNotify?.(
        action === 'delete'
          ? `Đã xóa ${count} dòng khỏi Kế hoạch.`
          : `Đã cập nhật hàng loạt ${count} dòng kế hoạch.`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Cập nhật hàng loạt thất bại.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDeletePlan = async (planId: string) => {
    try {
      const res = await deleteContentPlanOnServer(planId);
      onStateChange(res.state);
      setSelectedPlanIds((prev) => prev.filter((id) => id !== planId));
      onNotify?.('Đã xóa dòng kế hoạch.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Xóa kế hoạch thất bại.');
    }
  };

  const handleQuickAddPlan = async () => {
    if (!pickedTopicId) return;
    try {
      const res = await createContentPlansOnServer({
        topicIds: [pickedTopicId],
        plannedDate: newPlanDate,
        targetChannel: newPlanChannel,
        assignee: newPlanAssignee,
        notes: newPlanNotes.trim() || undefined,
      });
      onStateChange(res.state);
      setIsAddModalOpen(false);
      setPickedTopicId('');
      setNewPlanNotes('');
      onNotify?.('Đã thêm chủ đề vào Kế hoạch nội dung.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Thêm vào kế hoạch thất bại.');
    }
  };

  const openPublicationModal = (
    article: ContentArticleRecord,
    channelHint?: ContentPlanChannel,
    planIdHint?: string
  ) => {
    setPubModalArticle(article);
    setPubTargetPlanId(planIdHint || article.contentPlanId);
    setPubChannel(channelHint || 'fanpage');
    setPubUrl('');
    setPubNotes('');
  };

  const handleCreatePublication = async () => {
    if (!pubModalArticle) return;
    try {
      const res = await createPublicationRecordOnServer({
        articleId: pubModalArticle.id,
        planId: pubTargetPlanId || pubModalArticle.contentPlanId,
        topicId: pubModalArticle.topicId,
        channel: pubChannel,
        versionNumber: pubModalArticle.revisions.length + 1,
        publishedTitle: pubModalArticle.masterTitle,
        publishedUrl: pubUrl.trim() || undefined,
        notes: pubNotes.trim() || undefined,
        status: 'published',
      });
      onStateChange(res.state);
      setPubModalArticle(null);
      setPubTargetPlanId(undefined);
      setPubUrl('');
      setPubNotes('');
      onNotify?.('Đã ghi nhận lịch sử xuất bản.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Ghi nhận xuất bản thất bại.');
    }
  };

  const handleDeletePublication = async (pubId: string) => {
    try {
      const res = await deletePublicationRecordOnServer(pubId);
      onStateChange(res.state);
      onNotify?.('Đã xóa bản ghi xuất bản.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Xóa bản ghi thất bại.');
    }
  };

  return (
    <div className="space-y-3">
      {/* Header + Analytics + View Switcher */}
      <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
          <div>
            <h3 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-1.5">
              <Calendar className="w-4 h-4 text-[#E4B872]" />
              <span>Tab D · Kế hoạch & Sản phẩm Nội dung (Lớp 4)</span>
            </h3>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 font-mono-tabular">
              {analytics.totalPlans} kế hoạch · {analytics.readyOrPub} sẵn sàng/đã đăng ·{' '}
              {analytics.totalArticles} bài viết · {analytics.totalPublications} lượt xuất bản ·{' '}
              {analytics.unusedTopics} chủ đề chưa dùng trong Ngân hàng
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className="inline-flex rounded-lg bg-[#0B0C0E] border border-white/[0.08] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  viewMode === 'table'
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <LayoutList className="w-3.5 h-3.5" />
                <span>Bảng kế hoạch</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('calendar')}
                className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  viewMode === 'calendar'
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>Lịch tháng</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('publications')}
                className={`h-7 px-2.5 rounded-md inline-flex items-center gap-1 cursor-pointer whitespace-nowrap ${
                  viewMode === 'publications'
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                <span>Bài viết & Xuất bản ({analytics.totalArticles})</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsAddModalOpen(true)}
              className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm vào Kế hoạch</span>
            </button>
          </div>
        </div>

        {/* Channel Breakdown Strip (clickable filter) */}
        {viewMode !== 'publications' && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[#9CA3AF]">
            <span className="uppercase tracking-wide text-[10px] text-[#6B7280]">Kênh:</span>
            {analytics.byChannel.map((ch) => {
              const active = channelFilter === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() =>
                    setChannelFilter((prev) => (prev === ch.id ? 'all' : ch.id))
                  }
                  className={`cursor-pointer transition-colors ${
                    active ? 'text-[#E4B872] font-semibold' : 'hover:text-white'
                  }`}
                >
                  {ch.label}: <span className="text-[#F5F5F7]">{ch.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Filters */}
        {viewMode !== 'publications' && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề chủ đề, người phụ trách, ghi chú, ngày..."
                className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | ContentPlanWorkflowStatus)
              }
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              <option value="all">Tất cả 8 trạng thái</option>
              {CONTENT_PLAN_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>

            <select
              value={channelFilter}
              onChange={(e) =>
                setChannelFilter(e.target.value as 'all' | ContentPlanChannel)
              }
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              <option value="all">Mọi kênh đăng</option>
              {CONTENT_PLAN_CHANNELS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>

            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | KnowledgeCategoryId)
              }
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white max-w-[180px]"
            >
              <option value="all">Mọi nhóm tri thức</option>
              {KNOWLEDGE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.orderNumber}. {c.title}
                </option>
              ))}
            </select>

            {weekOptions.length > 0 && (
              <select
                value={weekFilter}
                onChange={(e) => setWeekFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
              >
                <option value="all">Mọi tuần</option>
                {weekOptions.map((wk) => (
                  <option key={wk} value={wk}>
                    {wk}
                  </option>
                ))}
              </select>
            )}

            {assigneeOptions.length > 1 && (
              <select
                value={assigneeFilter}
                onChange={(e) => setAssigneeFilter(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                <option value="all">Mọi phụ trách</option>
                {assigneeOptions.map((as) => (
                  <option key={as} value={as}>
                    {as}
                  </option>
                ))}
              </select>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Đặt lại lọc</span>
              </button>
            )}
          </div>
        )}

        {/* Bulk Plan Action Bar */}
        {viewMode === 'table' && selectedPlanIds.length > 0 && (
          <div className="px-3 py-2 rounded-lg bg-[#D4A359]/10 border border-[#D4A359]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-[#E4B872] font-mono-tabular">
              Đã chọn {selectedPlanIds.length} dòng kế hoạch
            </span>

            <div className="flex flex-wrap items-center gap-1.5">
              <select
                value={bulkStatusTarget}
                onChange={(e) =>
                  setBulkStatusTarget(e.target.value as ContentPlanWorkflowStatus)
                }
                className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.12] text-[11px] text-white"
              >
                {CONTENT_PLAN_STATUSES.map((s) => (
                  <option key={s.id} value={s.id}>
                    Trạng thái: {s.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkUpdatePlans(bulkStatusTarget)}
                className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-semibold cursor-pointer whitespace-nowrap"
              >
                Áp dụng trạng thái
              </button>

              <select
                value={bulkChannelTarget}
                onChange={(e) =>
                  setBulkChannelTarget(e.target.value as '' | ContentPlanChannel)
                }
                className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.12] text-[11px] text-white"
              >
                <option value="">Giữ nguyên kênh</option>
                {CONTENT_PLAN_CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>
                    Đổi kênh: {c.label}
                  </option>
                ))}
              </select>

              <input
                type="date"
                value={bulkDateTarget}
                onChange={(e) => setBulkDateTarget(e.target.value)}
                title="Đổi ngày dự kiến hàng loạt (tùy chọn)"
                className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.12] text-[11px] text-white font-mono-tabular"
              />

              {(bulkChannelTarget || bulkDateTarget) && (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkUpdatePlans('update')}
                  className="h-7 px-2.5 rounded bg-white/[0.1] hover:bg-white/[0.2] text-white font-medium cursor-pointer whitespace-nowrap"
                >
                  Đổi lịch/kênh
                </button>
              )}

              {!confirmBulkDelete ? (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="h-7 px-2.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa ({selectedPlanIds.length})</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1 bg-red-500/20 border border-red-500/40 rounded px-2 h-7">
                  <span className="text-[11px] text-red-200">Xác nhận xóa?</span>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkUpdatePlans('delete')}
                    className="text-[11px] font-semibold text-red-200 hover:text-white underline cursor-pointer"
                  >
                    Xóa ngay
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="text-[11px] text-[#9CA3AF] hover:text-white cursor-pointer ml-1"
                  >
                    Hủy
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setSelectedPlanIds([]);
                  setConfirmBulkDelete(false);
                }}
                className="h-7 px-2 text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                Bỏ chọn
              </button>
            </div>
          </div>
        )}
      </section>

      {/* View Mode Body */}
      {viewMode === 'table' ? (
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] overflow-hidden">
          {filteredPlans.length === 0 ? (
            <div className="py-14 px-6 text-center space-y-2">
              <Calendar className="w-8 h-8 text-[#D4A359]/60 mx-auto" />
              <div className="text-sm font-semibold text-[#F5F5F7]">
                Chưa có mục nào trong Kế hoạch nội dung
              </div>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Chọn chủ đề từ Tab C (Ngân hàng chủ đề) hoặc bấm "Thêm vào Kế hoạch" để lên lịch triển khai theo tuần/tháng.
              </p>
              <div className="flex items-center justify-center gap-2 pt-1">
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="h-8 px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs text-white cursor-pointer"
                  >
                    Đặt lại lọc
                  </button>
                )}
                <button
                  type="button"
                  onClick={onSwitchToBank}
                  className="h-8 px-3.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-[#E4B872] cursor-pointer"
                >
                  Mở Ngân hàng Chủ đề (Tab C)
                </button>
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto max-h-[600px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-[#101218] border-b border-white/[0.08] text-[10.5px] uppercase tracking-wider text-[#9CA3AF]">
                  <tr>
                    <th className="py-2.5 pl-3 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả kế hoạch"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        className="accent-[#D4A359]"
                      />
                    </th>
                    <th className="py-2.5 px-2 whitespace-nowrap">Ngày dự kiến</th>
                    <th className="py-2.5 px-2.5 min-w-[260px]">Chủ đề & Ghi chú</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Kênh đăng</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Phụ trách</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Trạng thái quy trình</th>
                    <th className="py-2.5 pl-2.5 pr-3 text-right whitespace-nowrap">Hành động</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {filteredPlans.map((plan) => {
                    const checked = selectedPlanIds.includes(plan.id);
                    const topic = state.topics.find((t) => t.id === plan.topicId);
                    const linkedArticle =
                      state.articles.find(
                        (a) => a.id === plan.linkedArticleId || a.contentPlanId === plan.id
                      ) ||
                      state.articles.find((a) => a.topicId === plan.topicId) ||
                      null;
                    const assigneeValue =
                      assigneeDrafts[plan.id] !== undefined
                        ? assigneeDrafts[plan.id]
                        : plan.assignee;
                    const notesValue =
                      notesDrafts[plan.id] !== undefined
                        ? notesDrafts[plan.id]
                        : plan.notes || '';
                    return (
                      <tr
                        key={plan.id}
                        className={`hover:bg-white/[0.03] transition-colors ${
                          checked ? 'bg-[#D4A359]/[0.06]' : ''
                        }`}
                      >
                        <td className="py-2 pl-3 pr-2 align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOnePlan(plan.id)}
                            className="accent-[#D4A359] mt-1.5"
                          />
                        </td>
                        <td className="py-2 px-2 whitespace-nowrap align-top">
                          <input
                            type="date"
                            value={plan.plannedDate}
                            onChange={(e) =>
                              void handlePlanPatch(plan.id, { plannedDate: e.target.value })
                            }
                            className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-[11px] text-white"
                          />
                          <div className="text-[10px] font-mono-tabular text-[#9CA3AF] mt-0.5">
                            {plan.weekLabel}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 max-w-md align-top space-y-1">
                          <div>
                            {topic && onInspectTopic ? (
                              <button
                                type="button"
                                onClick={() => onInspectTopic(topic)}
                                className="text-left font-semibold text-[#F5F5F7] hover:text-[#E4B872] leading-snug cursor-pointer"
                                title="Mở hồ sơ 18 trường trong Ngân hàng Chủ đề"
                              >
                                {plan.topicTitle}
                              </button>
                            ) : (
                              <div className="font-semibold text-[#F5F5F7] leading-snug">
                                {plan.topicTitle}
                              </div>
                            )}
                            <div className="text-[10.5px] text-[#9CA3AF]">
                              {KNOWLEDGE_CATEGORIES.find((c) => c.id === plan.categoryGroup)
                                ?.title || plan.categoryGroup}
                            </div>
                          </div>
                          <input
                            type="text"
                            value={notesValue}
                            placeholder="Thêm ghi chú triển khai..."
                            onChange={(e) =>
                              setNotesDrafts((prev) => ({
                                ...prev,
                                [plan.id]: e.target.value,
                              }))
                            }
                            onBlur={() => void commitNotesDraft(plan)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-full h-6 px-2 rounded bg-[#0B0C0E]/70 border border-white/[0.06] focus:border-[#D4A359]/50 text-[11px] text-[#D1D5DB] placeholder-[#6B7280]"
                          />
                          {plan.duplicateWarning && (
                            <div className="text-[10.5px] text-amber-300 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span>{plan.duplicateWarning}</span>
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap align-top">
                          <select
                            value={plan.targetChannel}
                            onChange={(e) =>
                              void handlePlanPatch(plan.id, {
                                targetChannel: e.target.value as ContentPlanChannel,
                              })
                            }
                            className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-[11px] text-[#E5E7EB]"
                          >
                            {CONTENT_PLAN_CHANNELS.map((ch) => (
                              <option key={ch.id} value={ch.id}>
                                {ch.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap align-top">
                          <input
                            type="text"
                            value={assigneeValue}
                            onChange={(e) =>
                              setAssigneeDrafts((prev) => ({
                                ...prev,
                                [plan.id]: e.target.value,
                              }))
                            }
                            onBlur={() => void commitAssigneeDraft(plan)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.currentTarget.blur();
                              }
                            }}
                            className="w-32 h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] focus:border-[#D4A359]/50 text-[11px] text-[#D1D5DB]"
                          />
                        </td>
                        <td className="py-2 px-2.5 whitespace-nowrap align-top">
                          <select
                            value={plan.workflowStatus}
                            onChange={(e) =>
                              void handlePlanPatch(plan.id, {
                                workflowStatus: e.target.value as ContentPlanWorkflowStatus,
                              })
                            }
                            className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-[#E4B872] font-medium"
                          >
                            {CONTENT_PLAN_STATUSES.map((s) => (
                              <option key={s.id} value={s.id}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2 pl-2.5 pr-3 text-right whitespace-nowrap align-top">
                          <div className="inline-flex items-center gap-1.5">
                            {topic && (
                              <button
                                type="button"
                                onClick={() =>
                                  onDevelopArticleFromPlan(topic, plan, linkedArticle)
                                }
                                className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer"
                              >
                                {linkedArticle ? (
                                  <>
                                    <FileEdit className="w-3 h-3" />
                                    <span>Mở bài viết</span>
                                  </>
                                ) : (
                                  <>
                                    <FilePlus2 className="w-3 h-3" />
                                    <span>Phát triển bài viết</span>
                                  </>
                                )}
                              </button>
                            )}
                            {linkedArticle && (
                              <button
                                type="button"
                                title="Ghi nhận xuất bản lên kênh"
                                onClick={() =>
                                  openPublicationModal(linkedArticle, plan.targetChannel, plan.id)
                                }
                                className="h-7 px-2 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                <span>Đăng</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleDeletePlan(plan.id)}
                              title="Xóa khỏi kế hoạch"
                              className="h-7 px-2 rounded bg-white/[0.05] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : viewMode === 'calendar' ? (
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-bold text-[#F5F5F7]">
              Lịch Nội dung theo Tháng
            </div>
            <div className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setCalendarMonth((m) => shiftMonthString(m, -1))}
                title="Tháng trước"
                className="h-8 w-8 rounded-lg bg-[#0B0C0E] border border-white/[0.1] hover:border-[#D4A359]/50 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="month"
                value={calendarMonth}
                onChange={(e) => setCalendarMonth(e.target.value)}
                className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-xs text-white"
              />
              <button
                type="button"
                onClick={() => setCalendarMonth((m) => shiftMonthString(m, 1))}
                title="Tháng sau"
                className="h-8 w-8 rounded-lg bg-[#0B0C0E] border border-white/[0.1] hover:border-[#D4A359]/50 text-[#D1D5DB] flex items-center justify-center cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 gap-1.5 text-[10.5px] font-semibold text-[#9CA3AF] text-center">
            <div>T2</div>
            <div>T3</div>
            <div>T4</div>
            <div>T5</div>
            <div>T6</div>
            <div>T7</div>
            <div>CN</div>
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarDays.map((cell, idx) => (
              <div
                key={idx}
                className={`min-h-[96px] p-1.5 rounded-lg border group ${
                  cell.date
                    ? 'bg-[#0B0C0E] border-white/[0.08]'
                    : 'bg-transparent border-transparent'
                }`}
              >
                {cell.date && (
                  <>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                        {cell.dayNum}
                      </span>
                      <button
                        type="button"
                        title={`Lên lịch vào ngày ${cell.date}`}
                        onClick={() => {
                          setNewPlanDate(cell.date!);
                          setIsAddModalOpen(true);
                        }}
                        className="opacity-0 group-hover:opacity-100 focus:opacity-100 h-4 w-4 rounded hover:bg-[#D4A359]/20 text-[#9CA3AF] hover:text-[#E4B872] flex items-center justify-center cursor-pointer transition-opacity"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                    <div className="space-y-1">
                      {cell.items.map((item) => {
                        const topic = state.topics.find((t) => t.id === item.topicId);
                        const linked =
                          state.articles.find((a) => a.contentPlanId === item.id) ||
                          state.articles.find((a) => a.topicId === item.topicId) ||
                          null;
                        const statusMeta = CONTENT_PLAN_STATUSES.find(
                          (s) => s.id === item.workflowStatus
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              if (topic) onDevelopArticleFromPlan(topic, item, linked);
                            }}
                            className={`w-full text-left p-1 rounded bg-[#13161C] border hover:border-[#D4A359]/60 cursor-pointer ${
                              item.workflowStatus === 'published'
                                ? 'border-emerald-500/35'
                                : item.workflowStatus === 'ready'
                                  ? 'border-teal-500/35'
                                  : 'border-white/[0.08]'
                            }`}
                          >
                            <div className="text-[10px] font-semibold text-[#F5F5F7] line-clamp-2 leading-tight">
                              {item.topicTitle}
                            </div>
                            <div className={`text-[9.5px] mt-0.5 ${statusMeta?.tone || 'text-[#9CA3AF]'}`}>
                              {statusMeta?.label} ·{' '}
                              {CONTENT_PLAN_CHANNELS.find((c) => c.id === item.targetChannel)?.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
          {/* Articles List */}
          <section className="xl:col-span-7 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#F5F5F7]">
              Danh sách Bài viết Đã Phát triển ({state.articles.length})
            </h4>
            {state.articles.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#9CA3AF]">
                Chưa có bài viết nào. Bấm "Phát triển bài viết" từ Bảng kế hoạch hoặc Ngân hàng chủ đề.
              </div>
            ) : (
              <div className="space-y-2">
                {state.articles.map((art) => (
                  <div
                    key={art.id}
                    className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                        <span className="text-[#E4B872]">{art.domain}</span> · {art.status} ·{' '}
                        {Object.keys(art.platformVersions || {}).length} phiên bản kênh
                      </div>
                      <div className="text-xs font-bold text-[#F5F5F7] truncate">
                        {art.masterTitle}
                      </div>
                      <div className="text-[11px] text-[#9CA3AF] line-clamp-1">
                        {art.centralThesis}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenArticle(art)}
                        className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Biên tập</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openPublicationModal(art)}
                        className="h-7 px-2.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>Ghi nhận đăng</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* PublicationRecords Log */}
          <section className="xl:col-span-5 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <h4 className="text-xs font-bold text-[#F5F5F7]">
              Nhật ký Xuất bản ({state.publicationRecords.length})
            </h4>
            {state.publicationRecords.length === 0 ? (
              <div className="py-10 text-center text-xs text-[#9CA3AF]">
                Chưa có bản ghi xuất bản nào. Dùng nút "Ghi nhận đăng" khi bài viết đã phát hành lên kênh.
              </div>
            ) : (
              <div className="space-y-2 max-h-96 overflow-y-auto">
                {state.publicationRecords.map((pub) => (
                  <div
                    key={pub.id}
                    className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-start justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[10.5px] font-mono-tabular text-[#E4B872]">
                        {CONTENT_PLAN_CHANNELS.find((c) => c.id === pub.channel)?.label || pub.channel} ·{' '}
                        {new Date(pub.publishedAt).toLocaleDateString('vi-VN')} · v{pub.versionNumber}
                      </div>
                      <div className="font-semibold text-[#F5F5F7] truncate">
                        {pub.publishedTitle}
                      </div>
                      {pub.notes && (
                        <div className="text-[11px] text-[#9CA3AF] line-clamp-2">{pub.notes}</div>
                      )}
                      {pub.publishedUrl && (
                        <a
                          href={pub.publishedUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-[11px] text-sky-300 hover:underline truncate block"
                        >
                          {pub.publishedUrl}
                        </a>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeletePublication(pub.id)}
                      className="p-1 text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Quick Add Topic to Plan Modal */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-[#13161C] border border-white/[0.1] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Đưa Chủ đề vào Kế hoạch Nội dung
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Chọn chủ đề từ Ngân hàng (Tab C · ưu tiên chưa sử dụng)
              </label>
              <select
                value={pickedTopicId}
                onChange={(e) => setPickedTopicId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                <option value="">-- Chọn chủ đề --</option>
                {sortedTopicsForAdd.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.usageStatus || 'unused'})
                  </option>
                ))}
              </select>
              {pickedTopicDuplicateNotice && (
                <div className="mt-1.5 p-2 rounded bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{pickedTopicDuplicateNotice}</span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Ngày dự kiến</label>
                <input
                  type="date"
                  value={newPlanDate}
                  onChange={(e) => setNewPlanDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Kênh triển khai</label>
                <select
                  value={newPlanChannel}
                  onChange={(e) => setNewPlanChannel(e.target.value as ContentPlanChannel)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                >
                  {CONTENT_PLAN_CHANNELS.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Người phụ trách</label>
              <input
                type="text"
                value={newPlanAssignee}
                onChange={(e) => setNewPlanAssignee(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Ghi chú kế hoạch</label>
              <textarea
                rows={2}
                value={newPlanNotes}
                onChange={(e) => setNewPlanNotes(e.target.value)}
                placeholder="Ghi chú góc nhấn, chiến dịch hoặc mục tiêu tuần..."
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!pickedTopicId}
                onClick={() => void handleQuickAddPlan()}
                className="h-8 px-4 rounded-lg bg-[#D4A359] disabled:opacity-50 text-[#0B0C0E] font-semibold cursor-pointer"
              >
                Xác nhận thêm
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publication Record Modal */}
      {pubModalArticle && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-[#13161C] border border-white/[0.1] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Ghi nhận Xuất bản Bài viết
              </h3>
              <button
                type="button"
                onClick={() => setPubModalArticle(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06] text-[#F5F5F7] font-semibold">
              {pubModalArticle.masterTitle}
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Kênh đã đăng</label>
              <select
                value={pubChannel}
                onChange={(e) => setPubChannel(e.target.value as ContentPlanChannel)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                {CONTENT_PLAN_CHANNELS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Link bài viết đã đăng (không bắt buộc)
              </label>
              <input
                type="url"
                value={pubUrl}
                onChange={(e) => setPubUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Ghi chú kết quả</label>
              <textarea
                rows={2}
                value={pubNotes}
                onChange={(e) => setPubNotes(e.target.value)}
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPubModalArticle(null)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                onClick={() => void handleCreatePublication()}
                className="h-8 px-4 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-semibold cursor-pointer"
              >
                Lưu lịch sử xuất bản
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
