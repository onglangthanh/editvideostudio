import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Compass,
  Layers,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { SuperBrandVoiceConfig, SuperKnowledgeDoc } from '../super-editor/types';
import {
  deleteResearchBatchOnServer,
  fetchContentRdState,
  fetchResearchBatchProgress,
  pauseResearchBatchOnServer,
  researchTopicsOnClient,
  resumeResearchBatchOnServer,
  startResearchBatchOnServer,
  toBridgedLocalKnowledge,
} from './contentApiClient';
import {
  CONTENT_DOMAINS,
  ContentDomainId,
  ContentRdDashboardState,
  ContentTopicProfile,
  KNOWLEDGE_CATEGORIES,
  KnowledgeCategoryId,
  ResearchBatchRecord,
  ResearchDepthLevel,
  ResearchScopeMode,
  ResearchTargetCountPreset,
} from './types';

interface TopicResearchPanelProps {
  state: ContentRdDashboardState;
  knowledgeDocs: SuperKnowledgeDoc[];
  brandVoice: SuperBrandVoiceConfig;
  onStateChange: (next: ContentRdDashboardState) => void;
  onOpenTopicInBank: (topic: ContentTopicProfile) => void;
  onSwitchToBank: () => void;
  onWriteArticleFromTopic: (topic: ContentTopicProfile) => void;
  onNotify?: (msg: string) => void;
}

const TARGET_PRESETS: ResearchTargetCountPreset[] = [50, 100, 200, 300];

const SCOPE_OPTIONS: Array<{ id: ResearchScopeMode; label: string; desc: string }> = [
  {
    id: 'entire_library',
    label: 'Nghiên cứu toàn bộ thư viện',
    desc: 'Tổng hợp chéo cả 6 nhóm tri thức, xoay vòng các hồ sơ sách, văn phong và bài chuẩn qua từng chặng.',
  },
  {
    id: 'category',
    label: 'Nghiên cứu một nhóm kiến thức',
    desc: 'Tập trung sâu vào một nhóm sách hoặc nguồn tri thức cụ thể.',
  },
  {
    id: 'specific_problem',
    label: 'Nghiên cứu một vấn đề cụ thể',
    desc: 'Đi thẳng vào câu hỏi/bài toán doanh nghiệp hoặc định hướng riêng.',
  },
  {
    id: 'expand_topic',
    label: 'Mở rộng từ chủ đề đã có',
    desc: 'Phát triển các nhánh góc nhìn mới từ một chủ đề sẵn có trong Ngân hàng.',
  },
  {
    id: 'missing_angles',
    label: 'Tìm góc nhìn còn thiếu trong ngân hàng',
    desc: 'Đối chiếu Ngân hàng chủ đề hiện tại để phát hiện khoảng trống chưa khai thác.',
  },
];

const DEPTH_OPTIONS: Array<{ id: ResearchDepthLevel; label: string }> = [
  { id: 'overview', label: 'Tổng quan sắc bén' },
  { id: 'analytical', label: 'Phân tích chuyên sâu' },
  { id: 'deep_essay', label: 'Tiểu luận tư duy dài' },
];

const HINT_SUGGESTIONS = [
  'Marketing B2B',
  'Xây dựng thương hiệu',
  'Chiến lược cạnh tranh',
  'Tâm lý khách hàng',
  'Quản trị doanh nghiệp',
  'Quan hệ nhà cung cấp',
  'Giá trị và giá bán',
  'Năng lực tổ chức',
  'Marketing cá nhân',
  'Quản trị nội dung & truyền thông',
];

function formatScopeLabel(scope: ResearchScopeMode): string {
  return SCOPE_OPTIONS.find((s) => s.id === scope)?.label || scope;
}

function formatBatchStatus(status: ResearchBatchRecord['status']): {
  label: string;
  tone: string;
} {
  switch (status) {
    case 'running':
      return { label: 'Đang chạy', tone: 'text-sky-300' };
    case 'paused':
      return { label: 'Tạm dừng', tone: 'text-amber-300' };
    case 'completed':
      return { label: 'Hoàn tất', tone: 'text-emerald-300' };
    case 'error':
      return { label: 'Tạm ngưng / Lỗi', tone: 'text-red-300' };
    default:
      return { label: 'Chờ', tone: 'text-[#9CA3AF]' };
  }
}

export const TopicResearchPanel: React.FC<TopicResearchPanelProps> = ({
  state,
  knowledgeDocs,
  brandVoice,
  onStateChange,
  onOpenTopicInBank,
  onSwitchToBank,
  onWriteArticleFromTopic,
  onNotify,
}) => {
  const [targetPreset, setTargetPreset] = useState<ResearchTargetCountPreset>(100);
  const [chunkSize, setChunkSize] = useState<number>(20);
  const [scopeMode, setScopeMode] = useState<ResearchScopeMode>('entire_library');
  const [targetCategoryId, setTargetCategoryId] =
    useState<KnowledgeCategoryId>('marketing_books');
  const [expandTopicId, setExpandTopicId] = useState<string>('');
  const [domain, setDomain] = useState<ContentDomainId>('auto');
  const [depth, setDepth] = useState<ResearchDepthLevel>('analytical');
  const [includeIndustryContext, setIncludeIndustryContext] = useState<boolean>(false);
  const [userHint, setUserHint] = useState<string>('');

  const [quickRunning, setQuickRunning] = useState(false);
  const [startingBatch, setStartingBatch] = useState(false);
  const [pausingBatch, setPausingBatch] = useState(false);
  const [researchError, setResearchError] = useState<string | null>(null);
  const [missingWarnings, setMissingWarnings] = useState<string[]>([]);
  const [lastBatchTopics, setLastBatchTopics] = useState<ContentTopicProfile[]>([]);

  const [activeBatchId, setActiveBatchId] = useState<string | null>(() => {
    const running = state.researchBatches.find((b) => b.status === 'running');
    return running ? running.id : null;
  });

  const pollTimerRef = useRef<number | null>(null);

  const bookProfilesCount = useMemo(
    () => Object.keys(state.synthesis.bookProfiles || {}).length,
    [state.synthesis.bookProfiles]
  );

  const activeBatch = useMemo(
    () => state.researchBatches.find((b) => b.id === activeBatchId) || null,
    [state.researchBatches, activeBatchId]
  );

  const brandPayload = useMemo(
    () => ({
      brandName: brandVoice.brandName,
      industry: brandVoice.industry,
      writingStyle: brandVoice.writingStyle,
    }),
    [brandVoice]
  );

  // Sync latest topics generated for active batch when state updates
  useEffect(() => {
    if (!activeBatchId) return;
    const b = state.researchBatches.find((x) => x.id === activeBatchId);
    if (!b || b.savedTopicIds.length === 0) return;
    const idSet = new Set(b.savedTopicIds.slice(0, 30));
    const matched = state.topics.filter((t) => idSet.has(t.id));
    if (matched.length > 0) {
      setLastBatchTopics(matched);
    }
  }, [activeBatchId, state.researchBatches, state.topics]);

  useEffect(() => {
    if (!activeBatchId) return;
    const current = state.researchBatches.find((b) => b.id === activeBatchId);
    if (!current || current.status !== 'running') {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
      return;
    }

    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
    }

    let inFlight = false;
    let lastChunkSeen = current.currentChunkIndex;

    pollTimerRef.current = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void fetchResearchBatchProgress(activeBatchId)
        .then(async (prog) => {
          if (!prog.batch) return;
          if (prog.warnings.length > 0) {
            setMissingWarnings(prog.warnings);
          }
          const chunkAdvanced = prog.batch.currentChunkIndex !== lastChunkSeen;
          const terminal = prog.batch.status !== 'running';

          if (chunkAdvanced || terminal || !prog.activeInMemory) {
            lastChunkSeen = prog.batch.currentChunkIndex;
            const latestState = await fetchContentRdState();
            onStateChange(latestState);

            if (prog.batch.status === 'completed') {
              onNotify?.(
                `Hoàn tất đợt nghiên cứu ${prog.batch.completedCount}/${prog.batch.targetCount} chủ đề (lọc trùng ${prog.batch.dedupRejectedCount}).`
              );
              setPausingBatch(false);
            } else if (prog.batch.status === 'paused') {
              onNotify?.(
                `Đã tạm dừng đợt nghiên cứu tại ${prog.batch.completedCount}/${prog.batch.targetCount} chủ đề.`
              );
              setPausingBatch(false);
            } else if (prog.batch.status === 'error' && prog.batch.errorMessage) {
              setResearchError(prog.batch.errorMessage);
              setPausingBatch(false);
            }
          }
        })
        .catch(() => {
          // ignore transient poll error
        })
        .finally(() => {
          inFlight = false;
        });
    }, 1500);

    return () => {
      if (pollTimerRef.current) {
        window.clearInterval(pollTimerRef.current);
        pollTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBatchId, activeBatch?.status]);

  const validateResearchInputs = (): boolean => {
    if (scopeMode === 'specific_problem' && !userHint.trim()) {
      setResearchError('Vui lòng nhập vấn đề cụ thể hoặc chọn từ gợi ý bên dưới.');
      return false;
    }
    if (scopeMode === 'expand_topic' && !expandTopicId) {
      setResearchError('Vui lòng chọn 1 chủ đề nguồn trong Ngân hàng để mở rộng.');
      return false;
    }
    return true;
  };

  const handleStartBatch = async () => {
    if (!validateResearchInputs()) return;
    setStartingBatch(true);
    setResearchError(null);
    setPausingBatch(false);

    try {
      const res = await startResearchBatchOnServer({
        scopeMode,
        targetCategoryId: scopeMode === 'category' ? targetCategoryId : undefined,
        sourceTopicId: scopeMode === 'expand_topic' ? expandTopicId : undefined,
        domain,
        depth,
        targetCount: targetPreset,
        chunkSize,
        userHint: userHint.trim() || undefined,
        includeIndustryContext,
        brandContext: brandPayload,
        bridgedLocalDocs: toBridgedLocalKnowledge(knowledgeDocs),
      });
      onStateChange(res.state);
      setActiveBatchId(res.batch.id);
      onNotify?.(
        `Đã khởi chạy đợt nghiên cứu ${res.batch.targetCount} chủ đề (${res.batch.totalChunks} chặng, ${res.batch.chunkSize}/chặng).`
      );
    } catch (err) {
      setResearchError(
        err instanceof Error ? err.message : 'Không thể khởi chạy đợt nghiên cứu theo lô.'
      );
    } finally {
      setStartingBatch(false);
    }
  };

  const handleQuickSingleRun = async () => {
    if (!validateResearchInputs()) return;
    setQuickRunning(true);
    setResearchError(null);

    try {
      const effectiveMode =
        scopeMode === 'specific_problem' || Boolean(userHint.trim()) ? 'guided' : 'auto';
      const res = await researchTopicsOnClient({
        mode: effectiveMode,
        domain,
        depth,
        count: 10,
        targetCategoryId: scopeMode === 'category' ? targetCategoryId : undefined,
        userHint: userHint.trim() || undefined,
        includeIndustryContext,
        brandContext: brandPayload,
        bridgedLocalDocs: toBridgedLocalKnowledge(knowledgeDocs),
        regenerateFromTopicId: scopeMode === 'expand_topic' ? expandTopicId : undefined,
      });

      onStateChange(res.state);
      setMissingWarnings(res.missingWarnings || []);
      setLastBatchTopics(res.topics);
      onNotify?.(`Đã chạy nhanh & bổ sung ${res.topics.length} chủ đề mới vào Ngân hàng (Tab C).`);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Nghiên cứu nhanh thất bại.');
    } finally {
      setQuickRunning(false);
    }
  };

  const handlePauseBatch = async (batchId: string) => {
    setPausingBatch(true);
    setResearchError(null);
    try {
      const res = await pauseResearchBatchOnServer(batchId);
      onStateChange(res.state);
      onNotify?.('Đang tạm dừng sau khi hoàn tất chặng AI hiện tại...');
    } catch (err) {
      setPausingBatch(false);
      setResearchError(err instanceof Error ? err.message : 'Không thể tạm dừng.');
    }
  };

  const handleResumeBatch = async (batchId: string) => {
    setResearchError(null);
    setPausingBatch(false);
    try {
      const res = await resumeResearchBatchOnServer(batchId, {
        brandContext: brandPayload,
        bridgedLocalDocs: toBridgedLocalKnowledge(knowledgeDocs),
      });
      onStateChange(res.state);
      setActiveBatchId(res.batch.id);
      onNotify?.(
        `Đã tiếp tục đợt nghiên cứu từ ${res.batch.completedCount}/${res.batch.targetCount} chủ đề.`
      );
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Không thể tiếp tục đợt nghiên cứu.');
    }
  };

  const handleDeleteBatch = async (batchId: string) => {
    try {
      const res = await deleteResearchBatchOnServer(batchId);
      onStateChange(res.state);
      if (activeBatchId === batchId) setActiveBatchId(null);
    } catch (err) {
      setResearchError(err instanceof Error ? err.message : 'Không thể xóa nhật ký đợt.');
    }
  };

  const isAnyBatchRunning = activeBatch?.status === 'running';
  const batchProgressPct =
    activeBatch && activeBatch.targetCount > 0
      ? Math.min(100, Math.round((activeBatch.completedCount / activeBatch.targetCount) * 100))
      : 0;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left: Batch Research Console */}
      <aside className="xl:col-span-5 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3.5 text-xs">
        <div className="pb-2.5 border-b border-white/[0.08]">
          <h3 className="text-sm font-bold text-[#E4B872] flex items-center gap-1.5">
            <Compass className="w-4 h-4" />
            <span>Tab B · Động cơ Nghiên cứu theo Đợt (50–300 Chủ đề)</span>
          </h3>
          <p className="text-[11px] text-[#9CA3AF] mt-1 leading-relaxed">
            Khai thác {bookProfilesCount} hồ sơ sách & quy tắc văn phong trong Lớp 2, tự động chia chặng an toàn {chunkSize} chủ đề/lượt, chống trùng lặp chéo và lưu tiến độ từng chặng.
          </p>
        </div>

        {/* Preset Target Selector: 50 / 100 / 200 / 300 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-medium text-[#9CA3AF]">
              Quy mô ngân hàng mục tiêu của đợt
            </label>
            <span className="text-[10.5px] font-mono-tabular text-[#E4B872]">
              {targetPreset} chủ đề (~{Math.ceil(targetPreset / chunkSize)} chặng)
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {TARGET_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTargetPreset(preset)}
                className={`h-8 rounded-lg border font-mono-tabular text-xs font-semibold cursor-pointer transition-colors ${
                  targetPreset === preset
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB] hover:text-white'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        {/* 5 Research Scopes */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-[#9CA3AF]">
            Phạm vi nghiên cứu
          </label>
          <select
            value={scopeMode}
            onChange={(e) => setScopeMode(e.target.value as ResearchScopeMode)}
            className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
          >
            {SCOPE_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
          </select>
          <p className="text-[11px] text-[#9CA3AF]">
            {SCOPE_OPTIONS.find((o) => o.id === scopeMode)?.desc}
          </p>
        </div>

        {scopeMode === 'category' && (
          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Chọn nhóm tri thức trọng tâm
            </label>
            <select
              value={targetCategoryId}
              onChange={(e) => setTargetCategoryId(e.target.value as KnowledgeCategoryId)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              {KNOWLEDGE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.orderNumber}. {c.title}
                </option>
              ))}
            </select>
          </div>
        )}

        {scopeMode === 'expand_topic' && (
          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Chọn chủ đề nguồn cần mở rộng
            </label>
            <select
              value={expandTopicId}
              onChange={(e) => setExpandTopicId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              <option value="">-- Chọn chủ đề trong Ngân hàng --</option>
              {state.topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Trục chủ đề chính
            </label>
            <select
              value={domain}
              onChange={(e) => setDomain(e.target.value as ContentDomainId)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              {CONTENT_DOMAINS.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-[#9CA3AF] mb-1">
              Mức độ chiều sâu
            </label>
            <select
              value={depth}
              onChange={(e) => setDepth(e.target.value as ResearchDepthLevel)}
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              {DEPTH_OPTIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Chunk size per step */}
        <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-[#F5F5F7]">
              Kích thước mỗi chặng AI
            </div>
            <div className="text-[10.5px] text-[#9CA3AF]">
              Tự động xoay vòng hồ sơ sách & lưu checkpoint sau mỗi chặng.
            </div>
          </div>
          <select
            value={chunkSize}
            onChange={(e) => setChunkSize(Number(e.target.value))}
            className="h-8 px-2 rounded bg-[#13161C] border border-white/[0.12] font-mono-tabular text-xs text-[#E4B872] shrink-0"
          >
            <option value={15}>15 / chặng</option>
            <option value={20}>20 / chặng</option>
            <option value={25}>25 / chặng</option>
          </select>
        </div>

        {/* Optional Research Hint + Quick Suggestion Chips */}
        <div className="space-y-1.5">
          <label className="block text-[11px] font-medium text-[#9CA3AF]">
            Hướng nghiên cứu bổ sung (không bắt buộc)
          </label>
          <textarea
            rows={2}
            value={userHint}
            onChange={(e) => setUserHint(e.target.value)}
            placeholder="Ví dụ: Khai thác góc nhìn về chi phí ẩn trong quan hệ B2B hoặc định vị giá trị..."
            className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white resize-y"
          />
          <div className="flex flex-wrap gap-1 pt-0.5">
            {HINT_SUGGESTIONS.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() =>
                  setUserHint((prev) =>
                    prev.includes(chip)
                      ? prev
                      : prev.trim()
                        ? `${prev.trim()}, ${chip}`
                        : chip
                  )
                }
                className="px-2 py-1 rounded bg-[#0B0C0E] border border-white/[0.08] hover:border-[#D4A359]/50 text-[10.5px] text-[#D1D5DB] hover:text-[#E4B872] cursor-pointer"
              >
                + {chip}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-start gap-2 p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] cursor-pointer">
          <input
            type="checkbox"
            checked={includeIndustryContext}
            onChange={(e) => setIncludeIndustryContext(e.target.checked)}
            className="mt-0.5 accent-[#D4A359]"
          />
          <span className="text-[11px] text-[#D1D5DB] leading-relaxed">
            Kết hợp dữ kiện từ nhóm 4 (Kiến thức ngành & doanh nghiệp)
          </span>
        </label>

        {researchError && (
          <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
            {researchError}
          </div>
        )}

        <div className="space-y-2">
          <button
            type="button"
            disabled={startingBatch || quickRunning || isAnyBatchRunning}
            onClick={() => void handleStartBatch()}
            className="w-full h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {startingBatch || isAnyBatchRunning ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {isAnyBatchRunning && activeBatch
                ? `Đang chạy đợt ${activeBatch.completedCount}/${activeBatch.targetCount}...`
                : startingBatch
                  ? 'Đang khởi chạy đợt nghiên cứu...'
                  : `Khởi chạy đợt ${targetPreset} chủ đề`}
            </span>
          </button>

          <button
            type="button"
            disabled={quickRunning || startingBatch || isAnyBatchRunning}
            onClick={() => void handleQuickSingleRun()}
            className="w-full h-8 px-3 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] disabled:opacity-50 text-[11px] font-medium text-[#D1D5DB] inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            {quickRunning && <Loader2 className="w-3 h-3 animate-spin" />}
            <span>{quickRunning ? 'Đang chạy thử 10 chủ đề...' : 'Chạy nhanh 1 lượt thử (10 chủ đề)'}</span>
          </button>
        </div>
      </aside>

      {/* Right: Active Batch Live Runner, Preview & History */}
      <div className="xl:col-span-7 space-y-3">
        {activeBatch && (
          <section className="rounded-xl bg-[#141720] border border-[#D4A359]/35 p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[10.5px] uppercase tracking-wider font-bold text-[#E4B872]">
                  Tiến độ Đợt Nghiên cứu · {formatScopeLabel(activeBatch.scopeMode)}
                </div>
                <div className="text-sm font-bold text-[#F5F5F7] font-mono-tabular">
                  {activeBatch.completedCount} / {activeBatch.targetCount} chủ đề ({batchProgressPct}%)
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                {activeBatch.status === 'running' ? (
                  <button
                    type="button"
                    disabled={pausingBatch}
                    onClick={() => void handlePauseBatch(activeBatch.id)}
                    className="h-8 px-3 rounded-lg bg-[#0B0C0E] border border-amber-500/40 hover:border-amber-400 text-xs font-medium text-amber-300 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Pause className="w-3.5 h-3.5" />
                    <span>{pausingBatch ? 'Đang dừng...' : 'Tạm dừng'}</span>
                  </button>
                ) : activeBatch.completedCount < activeBatch.targetCount ? (
                  <button
                    type="button"
                    onClick={() => void handleResumeBatch(activeBatch.id)}
                    className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Tiếp tục đợt</span>
                  </button>
                ) : null}
              </div>
            </div>

            <div className="w-full h-2 rounded-full bg-[#0B0C0E] overflow-hidden">
              <div
                className={`h-full transition-all duration-300 ${
                  activeBatch.status === 'error'
                    ? 'bg-red-400'
                    : activeBatch.status === 'completed'
                      ? 'bg-emerald-400'
                      : 'bg-[#D4A359]'
                }`}
                style={{ width: `${batchProgressPct}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono-tabular text-[#9CA3AF]">
              <span>
                Chặng: {activeBatch.currentChunkIndex}/{activeBatch.totalChunks}
              </span>
              <span>AI thô: {activeBatch.generatedRawCount}</span>
              <span className="text-amber-300">Loại trùng: {activeBatch.dedupRejectedCount}</span>
              <span>Lượt AI: {activeBatch.apiCallsUsed}</span>
              <span>Tokens: {activeBatch.tokensUsed.toLocaleString('vi-VN')}</span>
              <span className={formatBatchStatus(activeBatch.status).tone}>
                {formatBatchStatus(activeBatch.status).label}
              </span>
            </div>

            {activeBatch.errorMessage && (
              <div className="text-[11px] text-red-300 pt-0.5">{activeBatch.errorMessage}</div>
            )}
          </section>
        )}

        {missingWarnings.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200 space-y-1">
            <div className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Cảnh báo dữ liệu tri thức còn thiếu</span>
            </div>
            <ul className="list-disc pl-5 space-y-0.5 text-[11px]">
              {missingWarnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Latest Batch Output */}
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
            <div>
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Chủ đề mới sinh gần nhất ({lastBatchTopics.length})
              </h3>
              <p className="text-[11px] text-[#9CA3AF]">
                Toàn bộ chủ đề được lưu tách lớp vào Ngân hàng Chủ đề (Tab C) — hiện có{' '}
                <span className="text-[#E4B872] font-mono-tabular font-semibold">
                  {state.topics.length}
                </span>{' '}
                chủ đề.
              </p>
            </div>
            <button
              type="button"
              onClick={onSwitchToBank}
              className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs font-medium text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Mở Ngân hàng Chủ đề ({state.topics.length})</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {lastBatchTopics.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <Compass className="w-8 h-8 text-[#D4A359]/60 mx-auto" />
              <div className="text-sm font-semibold text-[#F5F5F7]">
                Sẵn sàng nghiên cứu Ngân hàng 50–300 chủ đề
              </div>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Chọn quy mô mục tiêu (50 / 100 / 200 / 300) và phạm vi tri thức ở cột trái. Hệ thống sẽ chạy từng chặng an toàn và hỗ trợ Tạm dừng / Tiếp tục bất kỳ lúc nào.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
              {lastBatchTopics.map((topic) => (
                <article
                  key={topic.id}
                  className="p-3.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="text-[11px] text-[#9CA3AF] flex flex-wrap items-center gap-x-2">
                        <span className="text-[#E4B872] font-medium">{topic.domain}</span>
                        {topic.categoryGroup && (
                          <>
                            <span>·</span>
                            <span>
                              {KNOWLEDGE_CATEGORIES.find((c) => c.id === topic.categoryGroup)
                                ?.title || topic.categoryGroup}
                            </span>
                          </>
                        )}
                        {topic.duplicateWarning && (
                          <>
                            <span>·</span>
                            <span className="text-amber-300">
                              Trùng nhẹ ({topic.duplicateWarning.similarityScore}%)
                            </span>
                          </>
                        )}
                      </div>
                      <h4 className="text-xs font-bold text-[#F5F5F7]">{topic.title}</h4>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenTopicInBank(topic)}
                        className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#D1D5DB] cursor-pointer whitespace-nowrap"
                      >
                        Xem 18 trường
                      </button>
                      <button
                        type="button"
                        onClick={() => onWriteArticleFromTopic(topic)}
                        className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-semibold text-[#0B0C0E] cursor-pointer whitespace-nowrap"
                      >
                        Viết bài
                      </button>
                    </div>
                  </div>

                  <p className="text-[11.5px] text-[#D1D5DB] leading-relaxed">
                    <span className="text-[#9CA3AF]">Luận điểm: </span>
                    {topic.centralThesis}
                  </p>
                  <div className="text-[11px] text-[#9CA3AF] flex flex-wrap items-center gap-x-3">
                    <span>Góc tiếp cận: {topic.angle}</span>
                    <span>·</span>
                    <span className="font-mono-tabular">
                      Nguồn trích dẫn: {topic.knowledgeBasis.sourceKnowledge.length}
                    </span>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* ResearchBatches Log Table */}
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-[#F5F5F7]">
              Lịch sử Đợt Nghiên cứu ({state.researchBatches.length})
            </h4>
            <span className="text-[10.5px] text-[#9CA3AF]">
              Theo dõi từng chặng, Pause/Resume & chống trùng lặp
            </span>
          </div>
          {state.researchBatches.length === 0 ? (
            <div className="py-4 text-center text-[11.5px] text-[#9CA3AF]">
              Chưa có đợt nghiên cứu theo lô lớn nào. Chọn 50 / 100 / 200 / 300 và bấm "Khởi chạy đợt" ở cột trái.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11.5px]">
                <thead className="border-b border-white/[0.08] text-[#9CA3AF] text-[10.5px] uppercase">
                  <tr>
                    <th className="py-2 pr-3">Phạm vi</th>
                    <th className="py-2 pr-3">Tiến độ</th>
                    <th className="py-2 pr-3">Loại trùng</th>
                    <th className="py-2 pr-3">Tokens</th>
                    <th className="py-2 pr-3">Trạng thái</th>
                    <th className="py-2 text-right">Điều khiển</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.06]">
                  {state.researchBatches.slice(0, 12).map((b) => {
                    const st = formatBatchStatus(b.status);
                    const canResume = b.status !== 'running' && b.completedCount < b.targetCount;
                    return (
                      <tr
                        key={b.id}
                        className={`h-10 ${activeBatchId === b.id ? 'bg-white/[0.03]' : ''}`}
                      >
                        <td className="py-1.5 pr-3 text-[#F5F5F7]">
                          <div className="truncate max-w-[170px] font-medium">
                            {formatScopeLabel(b.scopeMode)}
                          </div>
                          {b.userHint && (
                            <div className="text-[10px] text-[#9CA3AF] truncate max-w-[170px]">
                              {b.userHint}
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 pr-3 font-mono-tabular text-[#E4B872] whitespace-nowrap">
                          {b.completedCount}/{b.targetCount}
                        </td>
                        <td className="py-1.5 pr-3 font-mono-tabular text-[#9CA3AF]">
                          {b.dedupRejectedCount}
                        </td>
                        <td className="py-1.5 pr-3 font-mono-tabular text-[#9CA3AF]">
                          {(b.tokensUsed || 0).toLocaleString('vi-VN')}
                        </td>
                        <td className={`py-1.5 pr-3 whitespace-nowrap font-medium ${st.tone}`}>
                          {st.label}
                        </td>
                        <td className="py-1.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setActiveBatchId(b.id)}
                              className="h-7 px-2 rounded bg-white/[0.05] hover:bg-white/[0.1] text-[10.5px] text-[#D1D5DB] cursor-pointer"
                            >
                              Xem
                            </button>
                            {b.status === 'running' && (
                              <button
                                type="button"
                                onClick={() => void handlePauseBatch(b.id)}
                                className="h-7 px-2 rounded bg-amber-500/15 hover:bg-amber-500/25 text-[10.5px] text-amber-300 cursor-pointer"
                              >
                                Tạm dừng
                              </button>
                            )}
                            {canResume && (
                              <button
                                type="button"
                                onClick={() => void handleResumeBatch(b.id)}
                                className="h-7 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 text-[10.5px] text-[#E4B872] cursor-pointer"
                              >
                                Tiếp tục
                              </button>
                            )}
                            {b.status !== 'running' && (
                              <button
                                type="button"
                                title="Xóa nhật ký đợt"
                                onClick={() => void handleDeleteBatch(b.id)}
                                className="p-1.5 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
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
      </div>
    </div>
  );
};
