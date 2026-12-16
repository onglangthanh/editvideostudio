import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BarChart3,
  CalendarPlus,
  Check,
  ChevronLeft,
  ChevronRight,
  CopyPlus,
  Edit3,
  Eye,
  FilePlus2,
  GitBranch,
  Layers,
  Loader2,
  RotateCcw,
  Search,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import {
  bulkUpdateTopicsOnServer,
  cloneTopicAngleOnServer,
  createContentPlansOnServer,
  deleteTopicOnServer,
  updateTopicOnServer,
} from './contentApiClient';
import {
  CONTENT_PLAN_CHANNELS,
  ContentPlanChannel,
  ContentRdDashboardState,
  ContentTopicProfile,
  KNOWLEDGE_CATEGORIES,
  KnowledgeCategoryId,
  TopicLevelScale,
  TopicStatus,
  TopicUsageStatus,
  TopicVersionRecord,
} from './types';

interface TopicBankPanelProps {
  state: ContentRdDashboardState;
  initialFocusTopic?: ContentTopicProfile | null;
  onClearInitialFocus?: () => void;
  onStateChange: (next: ContentRdDashboardState) => void;
  onWriteArticleFromTopic: (topic: ContentTopicProfile) => void;
  onSwitchToPlans: () => void;
  onNotify?: (msg: string) => void;
}

type TopicSortBy = 'newest' | 'priority' | 'videoPotential' | 'title';
type PageSizeOption = 25 | 50 | 100 | 'all';

function formatStatusLabel(status: TopicStatus): { label: string; tone: string } {
  switch (status) {
    case 'approved':
      return { label: 'Đã duyệt', tone: 'text-emerald-300' };
    case 'in_article':
      return { label: 'Đang viết bài', tone: 'text-[#E4B872]' };
    case 'rejected':
      return { label: 'Loại bỏ', tone: 'text-red-300' };
    case 'archived':
      return { label: 'Lưu trữ', tone: 'text-[#9CA3AF]' };
    default:
      return { label: 'Đề xuất mới', tone: 'text-sky-300' };
  }
}

function formatUsageLabel(usage: TopicUsageStatus | undefined): { label: string; tone: string } {
  switch (usage) {
    case 'published':
      return { label: 'Đã đăng', tone: 'text-emerald-300' };
    case 'drafted':
      return { label: 'Đã có bài', tone: 'text-[#E4B872]' };
    case 'planned':
      return { label: 'Trong kế hoạch', tone: 'text-sky-300' };
    default:
      return { label: 'Chưa dùng', tone: 'text-[#9CA3AF]' };
  }
}

function formatScaleLabel(scale: TopicLevelScale | undefined): string {
  if (scale === 'high') return 'Cao';
  if (scale === 'low') return 'Thấp';
  return 'Trung bình';
}

function scaleRank(scale: TopicLevelScale | undefined): number {
  if (scale === 'high') return 3;
  if (scale === 'medium' || !scale) return 2;
  return 1;
}

export const TopicBankPanel: React.FC<TopicBankPanelProps> = ({
  state,
  initialFocusTopic,
  onClearInitialFocus,
  onStateChange,
  onWriteArticleFromTopic,
  onSwitchToPlans,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | KnowledgeCategoryId>('all');
  const [domainFilter, setDomainFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | TopicStatus>('all');
  const [usageFilter, setUsageFilter] = useState<'all' | TopicUsageStatus>('all');
  const [priorityFilter, setPriorityFilter] = useState<'all' | TopicLevelScale>('all');
  const [videoFilter, setVideoFilter] = useState<'all' | TopicLevelScale>('all');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [sortBy, setSortBy] = useState<TopicSortBy>('newest');

  const [showCoverageMatrix, setShowCoverageMatrix] = useState(false);
  const [pageSize, setPageSize] = useState<PageSizeOption>(25);
  const [currentPage, setCurrentPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  // Detail & Edit Drawer
  const [detailTopic, setDetailTopic] = useState<ContentTopicProfile | null>(null);
  const [detailTab, setDetailTab] = useState<'dossier' | 'versions' | 'edit'>('dossier');
  const [editDraft, setEditDraft] = useState<ContentTopicProfile | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [restoringVersionId, setRestoringVersionId] = useState<string | null>(null);
  const [confirmSingleDelete, setConfirmSingleDelete] = useState(false);

  // Clone angle modal
  const [cloneSource, setCloneSource] = useState<ContentTopicProfile | null>(null);
  const [cloneTitle, setCloneTitle] = useState('');
  const [cloneAngle, setCloneAngle] = useState('');
  const [cloning, setCloning] = useState(false);

  // Send to Content Plan modal
  const [planModalTopicIds, setPlanModalTopicIds] = useState<string[] | null>(null);
  const [plannedDate, setPlannedDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [staggerDays, setStaggerDays] = useState<number>(2);
  const [targetChannel, setTargetChannel] =
    useState<ContentPlanChannel>('fanpage');
  const [assignee, setAssignee] = useState('Biên tập viên');
  const [planNotes, setPlanNotes] = useState('');
  const [creatingPlan, setCreatingPlan] = useState(false);

  useEffect(() => {
    if (initialFocusTopic) {
      setDetailTopic(initialFocusTopic);
      setEditDraft({ ...initialFocusTopic });
      setDetailTab('dossier');
      setConfirmSingleDelete(false);
      onClearInitialFocus?.();
    }
  }, [initialFocusTopic, onClearInitialFocus]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [
    searchQuery,
    categoryFilter,
    domainFilter,
    statusFilter,
    usageFilter,
    priorityFilter,
    videoFilter,
    onlyDuplicates,
    sortBy,
    pageSize,
  ]);

  const domainCoverage = useMemo(() => {
    const map = new Map<
      string,
      {
        domain: string;
        total: number;
        approved: number;
        unused: number;
        plannedOrDrafted: number;
        published: number;
      }
    >();
    for (const t of state.topics) {
      const dom = (t.domain || 'Chưa phân lĩnh vực').trim();
      const curr = map.get(dom) || {
        domain: dom,
        total: 0,
        approved: 0,
        unused: 0,
        plannedOrDrafted: 0,
        published: 0,
      };
      curr.total += 1;
      if (t.status === 'approved') curr.approved += 1;
      const u = t.usageStatus || 'unused';
      if (u === 'unused') curr.unused += 1;
      else if (u === 'published') curr.published += 1;
      else curr.plannedOrDrafted += 1;
      map.set(dom, curr);
    }
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [state.topics]);

  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = state.topics.filter((t) => {
      if (categoryFilter !== 'all' && t.categoryGroup !== categoryFilter) return false;
      if (domainFilter !== 'all' && (t.domain || 'Chưa phân lĩnh vực').trim() !== domainFilter) {
        return false;
      }
      if (statusFilter !== 'all' && t.status !== statusFilter) return false;
      if (usageFilter !== 'all' && (t.usageStatus || 'unused') !== usageFilter) return false;
      if (priorityFilter !== 'all' && (t.priority || 'medium') !== priorityFilter) return false;
      if (videoFilter !== 'all' && (t.videoPotential || 'medium') !== videoFilter) return false;
      if (onlyDuplicates && !t.duplicateWarning && (!t.duplicationLevel || t.duplicationLevel === 'none')) {
        return false;
      }
      if (!q) return true;
      const inSources = t.knowledgeBasis.sourceKnowledge.some(
        (s) =>
          s.docTitle.toLowerCase().includes(q) ||
          (s.author || '').toLowerCase().includes(q)
      );
      return (
        t.title.toLowerCase().includes(q) ||
        t.domain.toLowerCase().includes(q) ||
        t.coreProblem.toLowerCase().includes(q) ||
        (t.coreQuestion || '').toLowerCase().includes(q) ||
        t.angle.toLowerCase().includes(q) ||
        t.centralThesis.toLowerCase().includes(q) ||
        inSources
      );
    });

    const sorted = [...list];
    if (sortBy === 'priority') {
      sorted.sort((a, b) => {
        const diff = scaleRank(b.priority) - scaleRank(a.priority);
        return diff !== 0 ? diff : b.createdAt - a.createdAt;
      });
    } else if (sortBy === 'videoPotential') {
      sorted.sort((a, b) => {
        const diff = scaleRank(b.videoPotential) - scaleRank(a.videoPotential);
        return diff !== 0 ? diff : b.createdAt - a.createdAt;
      });
    } else if (sortBy === 'title') {
      sorted.sort((a, b) => a.title.localeCompare(b.title, 'vi'));
    } else {
      sorted.sort((a, b) => b.createdAt - a.createdAt);
    }
    return sorted;
  }, [
    state.topics,
    searchQuery,
    categoryFilter,
    domainFilter,
    statusFilter,
    usageFilter,
    priorityFilter,
    videoFilter,
    onlyDuplicates,
    sortBy,
  ]);

  const totalPages = useMemo(() => {
    if (pageSize === 'all') return 1;
    return Math.max(1, Math.ceil(filteredTopics.length / pageSize));
  }, [filteredTopics.length, pageSize]);

  const safePage = Math.min(currentPage, totalPages);

  const pagedTopics = useMemo(() => {
    if (pageSize === 'all') return filteredTopics;
    const start = (safePage - 1) * pageSize;
    return filteredTopics.slice(start, start + pageSize);
  }, [filteredTopics, pageSize, safePage]);

  const hasActiveFilters =
    Boolean(searchQuery.trim()) ||
    categoryFilter !== 'all' ||
    domainFilter !== 'all' ||
    statusFilter !== 'all' ||
    usageFilter !== 'all' ||
    priorityFilter !== 'all' ||
    videoFilter !== 'all' ||
    onlyDuplicates;

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setDomainFilter('all');
    setStatusFilter('all');
    setUsageFilter('all');
    setPriorityFilter('all');
    setVideoFilter('all');
    setOnlyDuplicates(false);
    setSortBy('newest');
  };

  const summaryCounts = useMemo(() => {
    const total = state.topics.length;
    const approved = state.topics.filter((t) => t.status === 'approved').length;
    const unused = state.topics.filter((t) => (t.usageStatus || 'unused') === 'unused').length;
    const duplicated = state.topics.filter((t) => Boolean(t.duplicateWarning)).length;
    return { total, approved, unused, duplicated };
  }, [state.topics]);

  const allVisibleSelected =
    pagedTopics.length > 0 &&
    pagedTopics.every((t) => selectedIds.includes(t.id));

  const toggleSelectAllVisible = () => {
    if (allVisibleSelected) {
      const visibleSet = new Set(pagedTopics.map((t) => t.id));
      setSelectedIds((prev) => prev.filter((id) => !visibleSet.has(id)));
    } else {
      const merged = new Set([...selectedIds, ...pagedTopics.map((t) => t.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const selectAllFiltered = () => {
    setSelectedIds(filteredTopics.map((t) => t.id));
  };

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkAction = async (
    action: 'approved' | 'archived' | 'rejected' | 'proposed' | 'delete'
  ) => {
    if (selectedIds.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkUpdateTopicsOnServer(selectedIds, action);
      onStateChange(res.state);
      const count = selectedIds.length;
      if (action === 'delete' && detailTopic && selectedIds.includes(detailTopic.id)) {
        setDetailTopic(null);
      }
      setSelectedIds([]);
      setConfirmBulkDelete(false);
      onNotify?.(
        action === 'delete'
          ? `Đã xóa ${count} chủ đề khỏi Ngân hàng.`
          : `Đã cập nhật ${count} chủ đề.`
      );
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Thao tác hàng loạt thất bại.');
    } finally {
      setBulkBusy(false);
    }
  };

  const handleQuickStatusChange = async (topicId: string, nextStatus: TopicStatus) => {
    try {
      const res = await updateTopicOnServer(topicId, { status: nextStatus });
      onStateChange(res.state);
      if (detailTopic?.id === topicId) {
        setDetailTopic(res.topic);
        setEditDraft(res.topic);
      }
      onNotify?.(`Đã đổi trạng thái chủ đề sang "${formatStatusLabel(nextStatus).label}".`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Đổi trạng thái thất bại.');
    }
  };

  const handleSaveEdit = async () => {
    if (!editDraft) return;
    setSavingEdit(true);
    try {
      const res = await updateTopicOnServer(editDraft.id, {
        ...editDraft,
        changeSummary: 'Chỉnh sửa hồ sơ 18 trường trong Ngân hàng chủ đề',
      });
      onStateChange(res.state);
      setDetailTopic(res.topic);
      setEditDraft(res.topic);
      setDetailTab('dossier');
      onNotify?.('Đã lưu chỉnh sửa & ghi nhận phiên bản mới.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Lưu chỉnh sửa thất bại.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRestoreVersion = async (ver: TopicVersionRecord) => {
    if (!detailTopic) return;
    setRestoringVersionId(ver.id);
    try {
      const res = await updateTopicOnServer(detailTopic.id, {
        title: ver.title,
        domain: ver.domain ?? detailTopic.domain,
        coreProblem: ver.coreProblem,
        coreQuestion: ver.coreQuestion,
        centralThesis: ver.centralThesis,
        angle: ver.angle,
        supportingArguments: ver.supportingArguments ?? detailTopic.supportingArguments,
        examplesOrScenarios: ver.examplesOrScenarios ?? detailTopic.examplesOrScenarios,
        developmentOutline: ver.developmentOutline,
        targetAudience: ver.targetAudience ?? detailTopic.targetAudience,
        communicationGoal: ver.communicationGoal ?? detailTopic.communicationGoal,
        brandRelevance: ver.brandRelevance ?? detailTopic.brandRelevance,
        articlePotential: ver.articlePotential ?? detailTopic.articlePotential,
        editorialNotes: ver.editorialNotes ?? detailTopic.editorialNotes,
        changeSummary: `Khôi phục từ phiên bản v${ver.version}`,
      });
      onStateChange(res.state);
      setDetailTopic(res.topic);
      setEditDraft(res.topic);
      setDetailTab('dossier');
      onNotify?.(`Đã khôi phục chủ đề về nội dung phiên bản v${ver.version}.`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Khôi phục phiên bản thất bại.');
    } finally {
      setRestoringVersionId(null);
    }
  };

  const handleCloneAngleSubmit = async () => {
    if (!cloneSource) return;
    setCloning(true);
    try {
      const res = await cloneTopicAngleOnServer(cloneSource.id, {
        title: cloneTitle.trim() || undefined,
        angle: cloneAngle.trim() || undefined,
      });
      onStateChange(res.state);
      setCloneSource(null);
      setDetailTopic(res.topic);
      setEditDraft({ ...res.topic });
      setDetailTab('dossier');
      onNotify?.(`Đã tách nhánh góc tiếp cận mới "${res.topic.title}".`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Tách nhánh thất bại.');
    } finally {
      setCloning(false);
    }
  };

  const handleCreatePlansSubmit = async () => {
    if (!planModalTopicIds || planModalTopicIds.length === 0) return;
    setCreatingPlan(true);
    try {
      const res = await createContentPlansOnServer({
        topicIds: planModalTopicIds,
        plannedDate,
        targetChannel,
        assignee,
        notes: planNotes,
        staggerDays: planModalTopicIds.length > 1 ? staggerDays : 0,
      });
      onStateChange(res.state);
      setPlanModalTopicIds(null);
      setSelectedIds([]);
      onNotify?.(`Đã đưa ${res.plans.length} chủ đề vào Kế hoạch nội dung (Tab D).`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Đưa vào kế hoạch thất bại.');
    } finally {
      setCreatingPlan(false);
    }
  };

  const handleDeleteTopic = async (topicId: string) => {
    try {
      const res = await deleteTopicOnServer(topicId);
      onStateChange(res.state);
      if (detailTopic?.id === topicId) setDetailTopic(null);
      setConfirmSingleDelete(false);
      setSelectedIds((prev) => prev.filter((x) => x !== topicId));
      onNotify?.('Đã xóa chủ đề khỏi Ngân hàng.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Xóa chủ đề thất bại.');
    }
  };

  const openTopicDossier = (topic: ContentTopicProfile) => {
    setDetailTopic(topic);
    setEditDraft({ ...topic });
    setDetailTab('dossier');
    setConfirmSingleDelete(false);
  };

  const detailVersions = useMemo(() => {
    if (!detailTopic) return [];
    return state.topicVersions.filter((v) => v.topicId === detailTopic.id);
  }, [detailTopic, state.topicVersions]);

  return (
    <div className="space-y-3">
      {/* KPI & Filter Toolbar */}
      <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
          <div className="min-w-0">
            <h3 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-[#E4B872]" />
              <span>Tab C · Ngân hàng Chủ đề (Lớp 3 · {filteredTopics.length}/{summaryCounts.total})</span>
            </h3>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 font-mono-tabular">
              {summaryCounts.approved} đã duyệt · {summaryCounts.unused} chưa sử dụng ·{' '}
              {domainCoverage.length} lĩnh vực · {summaryCounts.duplicated} cảnh báo gần trùng
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowCoverageMatrix((v) => !v)}
              className={`h-8 px-3 rounded-lg border text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                showCoverageMatrix
                  ? 'bg-[#D4A359]/15 border-[#D4A359]/50 text-[#E4B872] font-medium'
                  : 'bg-[#0B0C0E] border-white/[0.1] hover:border-white/[0.2] text-[#D1D5DB]'
              }`}
            >
              <BarChart3 className="w-3.5 h-3.5" />
              <span>Phủ sóng Lĩnh vực ({domainCoverage.length})</span>
            </button>

            <button
              type="button"
              onClick={onSwitchToPlans}
              className="h-8 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] hover:border-[#D4A359]/50 text-xs text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              <span>Xem Kế hoạch Nội dung ({state.contentPlans.length})</span>
            </button>
          </div>
        </div>

        {/* Collapsible Domain Coverage Matrix */}
        {showCoverageMatrix && (
          <div className="rounded-lg bg-[#0B0C0E] border border-white/[0.08] p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#E4B872]">
                Phân bổ Chủ đề theo Lĩnh vực (bấm vào một dòng để lọc nhanh)
              </span>
              {domainFilter !== 'all' && (
                <button
                  type="button"
                  onClick={() => setDomainFilter('all')}
                  className="text-sky-300 hover:underline cursor-pointer"
                >
                  Hiện mọi lĩnh vực
                </button>
              )}
            </div>
            {domainCoverage.length === 0 ? (
              <div className="text-xs text-[#9CA3AF] py-2">
                Chưa có dữ liệu lĩnh vực.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto">
                {domainCoverage.map((row) => {
                  const active = domainFilter === row.domain;
                  return (
                    <button
                      key={row.domain}
                      type="button"
                      onClick={() =>
                        setDomainFilter((prev) => (prev === row.domain ? 'all' : row.domain))
                      }
                      className={`p-2 rounded border text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#D4A359]/15 border-[#D4A359]/50'
                          : 'bg-[#13161C] border-white/[0.06] hover:border-white/[0.15]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-medium text-[#F5F5F7] truncate">
                          {row.domain}
                        </span>
                        <span className="font-mono-tabular font-semibold text-[#E4B872] shrink-0">
                          {row.total}
                        </span>
                      </div>
                      <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF] mt-0.5">
                        {row.approved} duyệt · {row.unused} chưa dùng · {row.plannedOrDrafted} đang viết · {row.published} đã đăng
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Multi-Filters */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm tiêu đề, luận điểm, câu hỏi trung tâm, tên sách nguồn..."
              className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'all' | KnowledgeCategoryId)
            }
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white max-w-[190px]"
          >
            <option value="all">Mọi nhóm tri thức</option>
            {KNOWLEDGE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.orderNumber}. {c.title}
              </option>
            ))}
          </select>

          <select
            value={domainFilter}
            onChange={(e) => setDomainFilter(e.target.value)}
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white max-w-[190px]"
          >
            <option value="all">Mọi lĩnh vực ({domainCoverage.length})</option>
            {domainCoverage.map((d) => (
              <option key={d.domain} value={d.domain}>
                {d.domain} ({d.total})
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | TopicStatus)}
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
          >
            <option value="all">Tất cả trạng thái</option>
            <option value="proposed">Đề xuất mới</option>
            <option value="approved">Đã duyệt</option>
            <option value="in_article">Đang viết bài</option>
            <option value="archived">Lưu trữ</option>
            <option value="rejected">Loại bỏ</option>
          </select>

          <select
            value={usageFilter}
            onChange={(e) => setUsageFilter(e.target.value as 'all' | TopicUsageStatus)}
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
          >
            <option value="all">Mọi tình trạng dùng</option>
            <option value="unused">Chưa sử dụng</option>
            <option value="planned">Đã lên kế hoạch</option>
            <option value="drafted">Đã có bài viết</option>
            <option value="published">Đã xuất bản</option>
          </select>

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value as 'all' | TopicLevelScale)}
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
          >
            <option value="all">Độ ưu tiên</option>
            <option value="high">Ưu tiên: Cao</option>
            <option value="medium">Ưu tiên: Trung bình</option>
            <option value="low">Ưu tiên: Thấp</option>
          </select>

          <select
            value={videoFilter}
            onChange={(e) => setVideoFilter(e.target.value as 'all' | TopicLevelScale)}
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
          >
            <option value="all">Tiềm năng Video</option>
            <option value="high">Video: Cao</option>
            <option value="medium">Video: Trung bình</option>
            <option value="low">Video: Thấp</option>
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as TopicSortBy)}
            className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[#E4B872]"
          >
            <option value="newest">Sắp xếp: Mới nhất</option>
            <option value="priority">Sắp xếp: Ưu tiên cao</option>
            <option value="videoPotential">Sắp xếp: Tiềm năng Video</option>
            <option value="title">Sắp xếp: Tên A–Z</option>
          </select>

          <label className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] inline-flex items-center gap-1.5 text-[11px] text-[#D1D5DB] cursor-pointer whitespace-nowrap">
            <input
              type="checkbox"
              checked={onlyDuplicates}
              onChange={(e) => setOnlyDuplicates(e.target.checked)}
              className="accent-[#D4A359]"
            />
            <span>Chỉ hiện cảnh báo trùng</span>
          </label>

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

        {/* Bulk Action Bar */}
        {selectedIds.length > 0 && (
          <div className="px-3 py-2 rounded-lg bg-[#D4A359]/10 border border-[#D4A359]/35 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-[#E4B872] font-mono-tabular">
                Đã chọn {selectedIds.length} chủ đề
              </span>
              {selectedIds.length < filteredTopics.length && (
                <button
                  type="button"
                  onClick={selectAllFiltered}
                  className="text-[11px] text-sky-300 hover:underline cursor-pointer"
                >
                  Chọn cả {filteredTopics.length} mục đang lọc
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkAction('approved')}
                className="h-7 px-2.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Duyệt hàng loạt</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => setPlanModalTopicIds([...selectedIds])}
                className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <CalendarPlus className="w-3.5 h-3.5" />
                <span>Đưa vào Kế hoạch</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkAction('archived')}
                className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Lưu trữ</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkAction('rejected')}
                className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-red-500/20 text-[#D1D5DB] hover:text-red-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Loại bỏ</span>
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                onClick={() => void handleBulkAction('proposed')}
                className="h-7 px-2.5 rounded bg-white/[0.08] hover:bg-sky-500/20 text-sky-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Về Đề xuất</span>
              </button>

              {!confirmBulkDelete ? (
                <button
                  type="button"
                  disabled={bulkBusy}
                  onClick={() => setConfirmBulkDelete(true)}
                  className="h-7 px-2.5 rounded bg-red-500/15 hover:bg-red-500/25 text-red-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Xóa ({selectedIds.length})</span>
                </button>
              ) : (
                <div className="inline-flex items-center gap-1 bg-red-500/20 border border-red-500/40 rounded px-2 h-7">
                  <span className="text-[11px] text-red-200">Xác nhận xóa?</span>
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={() => void handleBulkAction('delete')}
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
                  setSelectedIds([]);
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

      {/* High-Density Data Table + Pagination */}
      <section className="rounded-xl bg-[#13161C] border border-white/[0.08] overflow-hidden">
        {filteredTopics.length === 0 ? (
          <div className="py-14 px-6 text-center space-y-2">
            <Layers className="w-8 h-8 text-[#D4A359]/60 mx-auto" />
            <div className="text-sm font-semibold text-[#F5F5F7]">
              Ngân hàng Chủ đề chưa có mục phù hợp
            </div>
            <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
              Chuyển sang Tab B (Nghiên cứu chủ đề) để nghiên cứu đề xuất mới từ Thư viện tri thức, hoặc đặt lại bộ lọc hiện tại.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-1 h-8 px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] text-xs text-[#E4B872] cursor-pointer"
              >
                Đặt lại tất cả bộ lọc
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto max-h-[640px]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="sticky top-0 z-10 bg-[#101218] border-b border-white/[0.08] text-[10.5px] uppercase tracking-wider text-[#9CA3AF]">
                  <tr>
                    <th className="py-2.5 pl-3 pr-2 w-8">
                      <input
                        type="checkbox"
                        aria-label="Chọn tất cả trang này"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAllVisible}
                        className="accent-[#D4A359]"
                      />
                    </th>
                    <th className="py-2.5 px-2.5 min-w-[260px]">Chủ đề & Luận điểm</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Nhóm / Lĩnh vực</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Trạng thái</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Sử dụng</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Ưu tiên / Video</th>
                    <th className="py-2.5 px-2.5 whitespace-nowrap">Nguồn</th>
                    <th className="py-2.5 pl-2.5 pr-3 text-right whitespace-nowrap">Thao tác</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {pagedTopics.map((t) => {
                    const checked = selectedIds.includes(t.id);
                    const st = formatStatusLabel(t.status);
                    const us = formatUsageLabel(t.usageStatus);
                    const catTitle =
                      KNOWLEDGE_CATEGORIES.find((c) => c.id === t.categoryGroup)?.title ||
                      'Tri thức tổng hợp';
                    return (
                      <tr
                        key={t.id}
                        className={`hover:bg-white/[0.03] transition-colors ${
                          checked ? 'bg-[#D4A359]/[0.06]' : ''
                        }`}
                      >
                        <td className="py-2 pl-3 pr-2 align-top">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleSelectOne(t.id)}
                            className="accent-[#D4A359] mt-1"
                          />
                        </td>
                        <td className="py-2 px-2.5 align-top max-w-md">
                          <button
                            type="button"
                            onClick={() => openTopicDossier(t)}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-semibold text-[#F5F5F7] group-hover:text-[#E4B872] leading-snug">
                              {t.title}
                            </div>
                            <div className="text-[11px] text-[#9CA3AF] line-clamp-1 mt-0.5">
                              {t.centralThesis}
                            </div>
                          </button>
                          {t.duplicateWarning && (
                            <div className="mt-1 text-[10.5px] text-amber-300 flex items-center gap-1">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              <span className="truncate">
                                Gần trùng ({t.duplicateWarning.similarityScore}%): {t.duplicateWarning.matchedTitle}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-2.5 align-top max-w-[180px]">
                          <div className="text-[#E4B872] truncate">{t.domain}</div>
                          <div className="text-[10.5px] text-[#9CA3AF] truncate">{catTitle}</div>
                        </td>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap">
                          <select
                            value={t.status}
                            aria-label={`Trạng thái ${t.title}`}
                            onChange={(e) =>
                              void handleQuickStatusChange(t.id, e.target.value as TopicStatus)
                            }
                            className={`h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] font-medium text-[11px] ${st.tone}`}
                          >
                            <option value="proposed">Đề xuất mới</option>
                            <option value="approved">Đã duyệt</option>
                            <option value="in_article">Đang viết bài</option>
                            <option value="archived">Lưu trữ</option>
                            <option value="rejected">Loại bỏ</option>
                          </select>
                        </td>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap">
                          <span className={us.tone}>{us.label}</span>
                        </td>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap font-mono-tabular text-[11px] text-[#D1D5DB]">
                          <div>ƯT: {formatScaleLabel(t.priority)}</div>
                          <div className="text-[#9CA3AF]">
                            Vid: {formatScaleLabel(t.videoPotential)}
                          </div>
                        </td>
                        <td className="py-2 px-2.5 align-top whitespace-nowrap font-mono-tabular text-[11px] text-[#9CA3AF]">
                          {t.knowledgeBasis.sourceKnowledge.length} trích · v{t.version || 1}
                        </td>
                        <td className="py-2 pl-2.5 pr-3 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title="Xem chi tiết 18 trường"
                              onClick={() => openTopicDossier(t)}
                              className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Chi tiết</span>
                            </button>
                            <button
                              type="button"
                              title="Đưa vào Kế hoạch nội dung"
                              onClick={() => setPlanModalTopicIds([t.id])}
                              className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E4B872] cursor-pointer"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Phát triển bài viết"
                              onClick={() => onWriteArticleFromTopic(t)}
                              className="h-7 px-2 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[#0B0C0E] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <FilePlus2 className="w-3.5 h-3.5" />
                              <span>Viết bài</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Pagination Footer */}
            <div className="px-3 py-2 border-t border-white/[0.08] bg-[#101218] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
              <div className="font-mono-tabular">
                Đang hiển thị {pagedTopics.length} / {filteredTopics.length} chủ đề phù hợp
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={String(pageSize)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPageSize(val === 'all' ? 'all' : (Number(val) as PageSizeOption));
                  }}
                  className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-white font-mono-tabular"
                >
                  <option value="25">25 / trang</option>
                  <option value="50">50 / trang</option>
                  <option value="100">100 / trang</option>
                  <option value="all">Hiện tất cả</option>
                </select>

                {pageSize !== 'all' && totalPages > 1 && (
                  <div className="inline-flex items-center gap-1 font-mono-tabular">
                    <button
                      type="button"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      className="h-7 w-7 rounded bg-[#0B0C0E] border border-white/[0.08] disabled:opacity-40 flex items-center justify-center text-white cursor-pointer"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <span className="px-2 text-[#D1D5DB]">
                      Trang {safePage}/{totalPages}
                    </span>
                    <button
                      type="button"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      className="h-7 w-7 rounded bg-[#0B0C0E] border border-white/[0.08] disabled:opacity-40 flex items-center justify-center text-white cursor-pointer"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </section>

      {/* 18-Field Detail / Edit / Version History Drawer Modal */}
      {detailTopic && editDraft && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-end"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl h-full bg-[#13161C] border-l border-white/[0.1] shadow-2xl flex flex-col">
            {/* Drawer Header */}
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[10.5px] font-mono-tabular uppercase tracking-wider text-[#E4B872]">
                  Hồ sơ Chủ đề · {detailTopic.id} · v{detailTopic.version || 1} ·{' '}
                  {formatStatusLabel(detailTopic.status).label}
                </div>
                <h3 className="text-sm font-bold text-[#F5F5F7] mt-0.5 leading-snug">
                  {detailTopic.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailTopic(null)}
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Sub-Tabs */}
            <div className="px-5 py-2 border-b border-white/[0.06] bg-[#101218] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setDetailTab('dossier')}
                  className={`h-7 px-3 rounded text-xs font-medium cursor-pointer ${
                    detailTab === 'dossier'
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#13161C] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  Hồ sơ đầy đủ (18 trường)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditDraft({ ...detailTopic });
                    setDetailTab('edit');
                  }}
                  className={`h-7 px-3 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                    detailTab === 'edit'
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#13161C] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <Edit3 className="w-3 h-3" />
                  <span>Chỉnh sửa</span>
                </button>
                <button
                  type="button"
                  onClick={() => setDetailTab('versions')}
                  className={`h-7 px-3 rounded text-xs font-medium inline-flex items-center gap-1 cursor-pointer ${
                    detailTab === 'versions'
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#13161C] text-[#9CA3AF] hover:text-white'
                  }`}
                >
                  <GitBranch className="w-3 h-3" />
                  <span>Phiên bản ({detailVersions.length})</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <select
                  value={detailTopic.status}
                  onChange={(e) =>
                    void handleQuickStatusChange(detailTopic.id, e.target.value as TopicStatus)
                  }
                  className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-[#E5E7EB]"
                >
                  <option value="proposed">Đề xuất mới</option>
                  <option value="approved">Đã duyệt</option>
                  <option value="in_article">Đang viết bài</option>
                  <option value="archived">Lưu trữ</option>
                  <option value="rejected">Loại bỏ</option>
                </select>
                <button
                  type="button"
                  onClick={() => {
                    setCloneSource(detailTopic);
                    setCloneTitle(`${detailTopic.title} (Góc tiếp cận mới)`);
                    setCloneAngle('');
                  }}
                  className="h-7 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.12] text-[11px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                >
                  <CopyPlus className="w-3 h-3" />
                  <span>Tách góc mới</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPlanModalTopicIds([detailTopic.id])}
                  className="h-7 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.12] text-[11px] text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer"
                >
                  <CalendarPlus className="w-3 h-3 text-[#E4B872]" />
                  <span>Lên kế hoạch</span>
                </button>
                <button
                  type="button"
                  onClick={() => onWriteArticleFromTopic(detailTopic)}
                  className="h-7 px-3 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer"
                >
                  <FilePlus2 className="w-3 h-3" />
                  <span>Phát triển bài viết</span>
                </button>
              </div>
            </div>

            {/* Drawer Body */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
              {detailTab === 'dossier' ? (
                <>
                  {detailTopic.duplicateWarning && (
                    <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 space-y-1">
                      <div className="font-semibold flex items-center justify-between gap-1.5">
                        <span className="flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>
                            Đối chiếu Chống trùng lặp ({detailTopic.duplicateWarning.similarityScore}%)
                          </span>
                        </span>
                        {(() => {
                          const matched = state.topics.find(
                            (x) => x.id === detailTopic.duplicateWarning?.matchedTopicId
                          );
                          if (!matched) return null;
                          return (
                            <button
                              type="button"
                              onClick={() => openTopicDossier(matched)}
                              className="text-[11px] text-[#E4B872] hover:underline cursor-pointer"
                            >
                              Mở chủ đề đối chiếu
                            </button>
                          );
                        })()}
                      </div>
                      <p className="text-[11.5px]">
                        Trùng với: <span className="font-semibold">"{detailTopic.duplicateWarning.matchedTitle}"</span> — {detailTopic.duplicateWarning.reason}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                      <div className="text-[#9CA3AF]">Nhóm / Lĩnh vực</div>
                      <div className="text-[#E4B872] font-medium mt-0.5">
                        {detailTopic.domain}
                      </div>
                      <div className="text-[10.5px] text-[#9CA3AF] truncate">
                        {KNOWLEDGE_CATEGORIES.find((c) => c.id === detailTopic.categoryGroup)
                          ?.title || 'Tổng hợp'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                      <div className="text-[#9CA3AF]">Đối tượng đọc</div>
                      <div className="text-[#F5F5F7] mt-0.5">
                        {detailTopic.targetAudience || 'Chủ doanh nghiệp & Quản lý'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                      <div className="text-[#9CA3AF]">Mục tiêu truyền thông</div>
                      <div className="text-[#F5F5F7] mt-0.5">
                        {detailTopic.communicationGoal || 'Định vị tư duy & Niềm tin'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                      <div className="text-[#9CA3AF]">Chiều sâu / Ưu tiên</div>
                      <div className="font-mono-tabular text-[#F5F5F7] mt-0.5">
                        {detailTopic.depthLevel || 'analytical'} · ƯT {formatScaleLabel(detailTopic.priority)} · Vid {formatScaleLabel(detailTopic.videoPotential)}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                      <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF]">
                        Câu hỏi trung tâm
                      </div>
                      <p className="text-sm font-semibold text-[#E4B872] mt-1">
                        {detailTopic.coreQuestion || detailTopic.coreProblem}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF]">
                          Vấn đề thực tế
                        </div>
                        <p className="text-[#E5E7EB] mt-1 leading-relaxed">
                          {detailTopic.coreProblem}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF]">
                          Góc tiếp cận khác biệt
                        </div>
                        <p className="text-[#E5E7EB] mt-1 leading-relaxed">{detailTopic.angle}</p>
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-[#0B0C0E] border border-[#D4A359]/25">
                      <div className="text-[10.5px] uppercase tracking-wide text-[#E4B872]">
                        Luận điểm cốt lõi
                      </div>
                      <p className="text-[#F5F5F7] mt-1 leading-relaxed">
                        {detailTopic.centralThesis}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF] mb-1">
                          Luận cứ bổ trợ ({detailTopic.supportingArguments?.length || 0})
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-[#D1D5DB]">
                          {(detailTopic.supportingArguments || []).map((arg, idx) => (
                            <li key={idx}>{arg}</li>
                          ))}
                        </ul>
                      </div>
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF] mb-1">
                          Ví dụ / Tình huống minh họa ({detailTopic.examplesOrScenarios?.length || 0})
                        </div>
                        <ul className="list-disc pl-4 space-y-1 text-[#D1D5DB]">
                          {(detailTopic.examplesOrScenarios || []).map((ex, idx) => (
                            <li key={idx}>{ex}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                      <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF] mb-1">
                        Dàn ý đề xuất
                      </div>
                      <ol className="list-decimal pl-4 space-y-1 text-[#D1D5DB]">
                        {detailTopic.developmentOutline.map((o, idx) => (
                          <li key={idx}>{o}</li>
                        ))}
                      </ol>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF]">
                          Liên kết Thương hiệu / Doanh nghiệp
                        </div>
                        <p className="text-[#D1D5DB] mt-1 leading-relaxed">
                          {detailTopic.brandRelevance || 'Chưa bổ sung ghi chú liên kết thương hiệu.'}
                        </p>
                      </div>
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF]">
                          Tiềm năng triển khai bài viết & chuỗi nội dung
                        </div>
                        <p className="text-[#D1D5DB] mt-1 leading-relaxed">
                          {detailTopic.articlePotential || 'Phù hợp triển khai bài phân tích & video ngắn.'}
                        </p>
                      </div>
                    </div>

                    {/* 3-Way Knowledge Citations */}
                    <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06] space-y-2">
                      <div className="text-[10.5px] uppercase tracking-wide text-emerald-300 font-semibold">
                        Nguồn tri thức tham khảo ({detailTopic.knowledgeBasis.sourceKnowledge.length})
                      </div>
                      {detailTopic.knowledgeBasis.sourceKnowledge.map((c, idx) => (
                        <div key={idx} className="p-2 rounded bg-[#13161C] border border-white/[0.05]">
                          <div className="text-[11px] font-medium text-[#E4B872]">
                            {c.docTitle}
                            {c.author ? ` · ${c.author}` : ''}
                            {c.chapter ? ` · ${c.chapter}` : ''}
                            {c.pageRange ? ` · ${c.pageRange}` : ''}
                          </div>
                          <div className="text-[#D1D5DB] mt-0.5">{c.excerpt}</div>
                        </div>
                      ))}
                      {detailTopic.knowledgeBasis.aiInferences.length > 0 && (
                        <div className="pt-1 border-t border-white/[0.06]">
                          <div className="text-[10.5px] text-sky-300 uppercase mb-0.5">
                            Suy luận tổng hợp của AI
                          </div>
                          <ul className="list-disc pl-4 text-[#D1D5DB] space-y-0.5">
                            {detailTopic.knowledgeBasis.aiInferences.map((inf, idx) => (
                              <li key={idx}>{inf}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {detailTopic.knowledgeBasis.verifiedCompanyFacts.length > 0 && (
                        <div className="pt-1 border-t border-white/[0.06]">
                          <div className="text-[10.5px] text-emerald-300 uppercase mb-0.5">
                            Thông tin thực tế đã xác thực từ Ngành & Doanh nghiệp
                          </div>
                          <ul className="list-disc pl-4 text-[#D1D5DB] space-y-0.5">
                            {detailTopic.knowledgeBasis.verifiedCompanyFacts.map((fact, idx) => (
                              <li key={idx}>{fact}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    {detailTopic.editorialNotes && (
                      <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06]">
                        <div className="text-[10.5px] uppercase tracking-wide text-[#9CA3AF]">
                          Ghi chú biên tập
                        </div>
                        <p className="text-[#D1D5DB] mt-1">{detailTopic.editorialNotes}</p>
                      </div>
                    )}
                  </div>
                </>
              ) : detailTab === 'edit' ? (
                <div className="space-y-3">
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Tiêu đề chủ đề</label>
                    <input
                      type="text"
                      value={editDraft.title}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, title: e.target.value } : p))
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Nhóm tri thức</label>
                      <select
                        value={editDraft.categoryGroup || 'marketing_books'}
                        onChange={(e) =>
                          setEditDraft((p) =>
                            p ? { ...p, categoryGroup: e.target.value as KnowledgeCategoryId } : p
                          )
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        {KNOWLEDGE_CATEGORIES.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.orderNumber}. {c.title}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Lĩnh vực (Domain)</label>
                      <input
                        type="text"
                        value={editDraft.domain}
                        onChange={(e) =>
                          setEditDraft((p) => (p ? { ...p, domain: e.target.value } : p))
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Trạng thái duyệt</label>
                      <select
                        value={editDraft.status}
                        onChange={(e) =>
                          setEditDraft((p) =>
                            p ? { ...p, status: e.target.value as TopicStatus } : p
                          )
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="proposed">Đề xuất mới</option>
                        <option value="approved">Đã duyệt</option>
                        <option value="in_article">Đang viết bài</option>
                        <option value="archived">Lưu trữ</option>
                        <option value="rejected">Loại bỏ</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Đối tượng đọc</label>
                      <input
                        type="text"
                        value={editDraft.targetAudience || ''}
                        onChange={(e) =>
                          setEditDraft((p) => (p ? { ...p, targetAudience: e.target.value } : p))
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Mục tiêu truyền thông</label>
                      <input
                        type="text"
                        value={editDraft.communicationGoal || ''}
                        onChange={(e) =>
                          setEditDraft((p) => (p ? { ...p, communicationGoal: e.target.value } : p))
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Câu hỏi trung tâm</label>
                    <input
                      type="text"
                      value={editDraft.coreQuestion || ''}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, coreQuestion: e.target.value } : p))
                      }
                      className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Vấn đề thực tế</label>
                    <textarea
                      rows={2}
                      value={editDraft.coreProblem}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, coreProblem: e.target.value } : p))
                      }
                      className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Góc tiếp cận</label>
                    <textarea
                      rows={2}
                      value={editDraft.angle}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, angle: e.target.value } : p))
                      }
                      className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Luận điểm cốt lõi</label>
                    <textarea
                      rows={2}
                      value={editDraft.centralThesis}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, centralThesis: e.target.value } : p))
                      }
                      className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">
                        Luận cứ bổ trợ (mỗi dòng 1 ý)
                      </label>
                      <textarea
                        rows={3}
                        value={(editDraft.supportingArguments || []).join('\n')}
                        onChange={(e) =>
                          setEditDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  supportingArguments: e.target.value
                                    .split('\n')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                }
                              : p
                          )
                        }
                        className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">
                        Ví dụ / Tình huống minh họa (mỗi dòng 1 ý)
                      </label>
                      <textarea
                        rows={3}
                        value={(editDraft.examplesOrScenarios || []).join('\n')}
                        onChange={(e) =>
                          setEditDraft((p) =>
                            p
                              ? {
                                  ...p,
                                  examplesOrScenarios: e.target.value
                                    .split('\n')
                                    .map((s) => s.trim())
                                    .filter(Boolean),
                                }
                              : p
                          )
                        }
                        className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">
                      Dàn ý đề xuất (mỗi dòng 1 ý)
                    </label>
                    <textarea
                      rows={4}
                      value={editDraft.developmentOutline.join('\n')}
                      onChange={(e) =>
                        setEditDraft((p) =>
                          p
                            ? {
                                ...p,
                                developmentOutline: e.target.value
                                  .split('\n')
                                  .map((s) => s.trim())
                                  .filter(Boolean),
                              }
                            : p
                        )
                      }
                      className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Liên kết thương hiệu</label>
                      <textarea
                        rows={2}
                        value={editDraft.brandRelevance || ''}
                        onChange={(e) =>
                          setEditDraft((p) => (p ? { ...p, brandRelevance: e.target.value } : p))
                        }
                        className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Tiềm năng bài viết</label>
                      <textarea
                        rows={2}
                        value={editDraft.articlePotential || ''}
                        onChange={(e) =>
                          setEditDraft((p) => (p ? { ...p, articlePotential: e.target.value } : p))
                        }
                        className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Tiềm năng Video</label>
                      <select
                        value={editDraft.videoPotential || 'medium'}
                        onChange={(e) =>
                          setEditDraft((p) =>
                            p ? { ...p, videoPotential: e.target.value as TopicLevelScale } : p
                          )
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="high">Cao</option>
                        <option value="medium">Trung bình</option>
                        <option value="low">Thấp</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#9CA3AF] mb-1">Độ ưu tiên</label>
                      <select
                        value={editDraft.priority || 'medium'}
                        onChange={(e) =>
                          setEditDraft((p) =>
                            p ? { ...p, priority: e.target.value as TopicLevelScale } : p
                          )
                        }
                        className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="high">Cao</option>
                        <option value="medium">Trung bình</option>
                        <option value="low">Thấp</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Ghi chú biên tập</label>
                    <textarea
                      rows={2}
                      value={editDraft.editorialNotes || ''}
                      onChange={(e) =>
                        setEditDraft((p) => (p ? { ...p, editorialNotes: e.target.value } : p))
                      }
                      className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-2">
                    {!confirmSingleDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmSingleDelete(true)}
                        className="h-9 px-3 rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-300 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa chủ đề</span>
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-red-500/20 border border-red-500/40">
                        <span className="text-red-200">Xác nhận xóa vĩnh viễn?</span>
                        <button
                          type="button"
                          onClick={() => void handleDeleteTopic(detailTopic.id)}
                          className="font-semibold text-red-200 hover:text-white underline cursor-pointer"
                        >
                          Xóa ngay
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmSingleDelete(false)}
                          className="text-[#9CA3AF] hover:text-white cursor-pointer"
                        >
                          Hủy
                        </button>
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={savingEdit}
                      onClick={() => void handleSaveEdit()}
                      className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] cursor-pointer"
                    >
                      {savingEdit ? 'Đang lưu...' : 'Lưu chỉnh sửa'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {detailVersions.length === 0 ? (
                    <div className="py-10 text-center text-[#9CA3AF]">
                      Chủ đề này chưa có lịch sử chỉnh sửa (đang ở phiên bản v{detailTopic.version || 1}).
                    </div>
                  ) : (
                    detailVersions.map((ver) => (
                      <div
                        key={ver.id}
                        className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-1.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#E4B872] font-mono-tabular">
                            v{ver.version} · {ver.changeSummary}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                              {new Date(ver.createdAt).toLocaleString('vi-VN')}
                            </span>
                            <button
                              type="button"
                              disabled={restoringVersionId === ver.id}
                              onClick={() => void handleRestoreVersion(ver)}
                              className="h-6 px-2 rounded bg-white/[0.08] hover:bg-[#D4A359] hover:text-[#0B0C0E] text-[11px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                            >
                              {restoringVersionId === ver.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3 h-3" />
                              )}
                              <span>Khôi phục bản này</span>
                            </button>
                          </div>
                        </div>
                        <div className="text-[#F5F5F7] font-medium">{ver.title}</div>
                        <div className="text-[#9CA3AF]">{ver.centralThesis}</div>
                        {ver.angle && (
                          <div className="text-[11px] text-[#D1D5DB]">Góc tiếp cận: {ver.angle}</div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Clone Angle Modal */}
      {cloneSource && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg rounded-xl bg-[#13161C] border border-white/[0.1] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Nhân bản với Góc tiếp cận khác
              </h3>
              <button
                type="button"
                onClick={() => setCloneSource(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-[11px] text-[#9CA3AF]">
              Giữ nguyên tri thức nền từ chủ đề gốc "{cloneSource.title}" và tạo một bản ghi độc lập với góc tiếp cận mới.
            </p>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Tiêu đề nhánh mới</label>
              <input
                type="text"
                value={cloneTitle}
                onChange={(e) => setCloneTitle(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Góc tiếp cận mới</label>
              <textarea
                rows={3}
                value={cloneAngle}
                onChange={(e) => setCloneAngle(e.target.value)}
                placeholder="Ví dụ: Tiếp cận từ góc độ giám đốc tài chính thay vì giám đốc marketing..."
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCloneSource(null)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={cloning}
                onClick={() => void handleCloneAngleSubmit()}
                className="h-8 px-4 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {cloning && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Tạo nhánh chủ đề mới</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Send to Content Plan Modal (with optional staggerDays when scheduling multiple) */}
      {planModalTopicIds && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-[#13161C] border border-white/[0.1] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Đưa {planModalTopicIds.length} chủ đề vào Kế hoạch nội dung
              </h3>
              <button
                type="button"
                onClick={() => setPlanModalTopicIds(null)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">
                  {planModalTopicIds.length > 1 ? 'Ngày bắt đầu dự kiến' : 'Ngày dự kiến đăng'}
                </label>
                <input
                  type="date"
                  value={plannedDate}
                  onChange={(e) => setPlannedDate(e.target.value)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
                />
              </div>
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">Kênh triển khai</label>
                <select
                  value={targetChannel}
                  onChange={(e) => setTargetChannel(e.target.value as ContentPlanChannel)}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                >
                  {CONTENT_PLAN_CHANNELS.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {planModalTopicIds.length > 1 && (
              <div>
                <label className="block text-[11px] text-[#9CA3AF] mb-1">
                  Phân bổ lịch đăng cho {planModalTopicIds.length} chủ đề
                </label>
                <select
                  value={staggerDays}
                  onChange={(e) => setStaggerDays(Number(e.target.value))}
                  className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                >
                  <option value={0}>Cùng một ngày ({plannedDate})</option>
                  <option value={1}>Tự động rải đều mỗi ngày 1 bài (+1 ngày)</option>
                  <option value={2}>Tự động rải cách 2 ngày/bài (+2 ngày)</option>
                  <option value={3}>Tự động rải cách 3 ngày/bài (+3 ngày)</option>
                  <option value={7}>Tự động rải mỗi tuần 1 bài (+7 ngày)</option>
                </select>
              </div>
            )}

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Người phụ trách</label>
              <input
                type="text"
                value={assignee}
                onChange={(e) => setAssignee(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Ghi chú kế hoạch</label>
              <textarea
                rows={2}
                value={planNotes}
                onChange={(e) => setPlanNotes(e.target.value)}
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPlanModalTopicIds(null)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={creatingPlan}
                onClick={() => void handleCreatePlansSubmit()}
                className="h-8 px-4 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {creatingPlan && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Xác nhận đưa vào kế hoạch</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
