import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Copy,
  FilePlus2,
  FileText,
  History,
  Image as ImageIcon,
  Layers,
  Link2,
  Loader2,
  MessageSquarePlus,
  Mic,
  Plus,
  RotateCcw,
  Save,
  Send,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type {
  SuperBrandVoiceConfig,
  SuperCompositionPlanItem,
  SuperKnowledgeDoc,
  SuperMessageItem,
} from '../super-editor/types';
import { generateId } from '../utils/timecode';
import {
  adaptArticleFormatsOnClient,
  createPublicationRecordOnServer,
  deleteArticleOnServer,
  generateArticleFromTopicOnClient,
  refineArticleOnClient,
  toBridgedLocalKnowledge,
  updateArticleOnServer,
} from './contentApiClient';
import {
  ARTICLE_PLATFORM_OPTIONS,
  ArticlePlatformTarget,
  ArticleRevisionSnapshot,
  ArticleWorkflowStatus,
  ContentArticleRecord,
  ContentPlanChannel,
  ContentPlanRecord,
  ContentRdDashboardState,
  ContentTopicProfile,
  PlatformArticleVersion,
} from './types';

interface ArticleEditorWorkspaceProps {
  state: ContentRdDashboardState;
  selectedTopic: ContentTopicProfile | null;
  selectedPlan?: ContentPlanRecord | null;
  selectedArticle: ContentArticleRecord | null;
  knowledgeDocs: SuperKnowledgeDoc[];
  brandVoice: SuperBrandVoiceConfig;
  plans: SuperCompositionPlanItem[];
  onSelectTopic: (topic: ContentTopicProfile | null) => void;
  onSelectArticle: (article: ContentArticleRecord | null) => void;
  onStateChange: (next: ContentRdDashboardState) => void;
  onSaveMessage: (msg: SuperMessageItem) => Promise<void>;
  onOpenTtsWithText?: (payload: {
    planId?: string;
    contentRef?: string;
    title?: string;
    text: string;
  }) => void;
  onBack?: () => void;
  onNotify?: (msg: string) => void;
}

const ALL_PLATFORM_LABELS: Array<{ id: ArticlePlatformTarget; label: string }> = [
  ...ARTICLE_PLATFORM_OPTIONS,
  { id: 'tiktok', label: 'TikTok (Cũ)' },
];

const STATUS_OPTIONS: Array<{ id: ArticleWorkflowStatus; label: string }> = [
  { id: 'draft', label: 'Bản nháp' },
  { id: 'reviewing', label: 'Đang biên tập' },
  { id: 'approved', label: 'Đã duyệt' },
  { id: 'published', label: 'Đã xuất bản' },
  { id: 'archived', label: 'Lưu trữ' },
];

function countWords(text: string): number {
  const clean = (text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).length;
}

function defaultChannelForTab(
  tab: string,
  planChannel?: ContentPlanChannel
): ContentPlanChannel {
  if (tab === 'linkedin') return 'linkedin';
  if (tab === 'facebook_personal') return 'facebook_personal';
  if (tab === 'article_series') return 'article_series';
  if (tab === 'video_script') return 'video_short';
  if (tab === 'fanpage') return 'fanpage';
  return planChannel || 'fanpage';
}

export const ArticleEditorWorkspace: React.FC<ArticleEditorWorkspaceProps> = ({
  state,
  selectedTopic,
  selectedPlan,
  selectedArticle,
  knowledgeDocs,
  brandVoice,
  plans,
  onSelectTopic,
  onSelectArticle,
  onStateChange,
  onSaveMessage,
  onOpenTtsWithText,
  onBack,
  onNotify,
}) => {
  const [targetPlatforms, setTargetPlatforms] = useState<ArticlePlatformTarget[]>([
    'facebook_personal',
    'fanpage',
    'linkedin',
  ]);
  const [includeIndustryFacts, setIncludeIndustryFacts] = useState(false);
  const [customInstruction, setCustomInstruction] = useState('');
  const [generating, setGenerating] = useState(false);
  const [adapting, setAdapting] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);

  const [activeSubTab, setActiveSubTab] = useState<
    'master' | ArticlePlatformTarget | 'visual_brief' | 'revisions'
  >('master');
  const [titleDraft, setTitleDraft] = useState('');
  const [subtitleDraft, setSubtitleDraft] = useState('');
  const [contentDraft, setContentDraft] = useState('');
  const [statusDraft, setStatusDraft] = useState<ArticleWorkflowStatus>('draft');
  const [linkedPlanIdDraft, setLinkedPlanIdDraft] = useState<string>('');
  const [platformDrafts, setPlatformDrafts] = useState<
    Partial<Record<ArticlePlatformTarget, PlatformArticleVersion>>
  >({});
  const [saving, setSaving] = useState(false);
  const [confirmDeleteArticle, setConfirmDeleteArticle] = useState(false);

  const [refineInstruction, setRefineInstruction] = useState('');
  const [refining, setRefining] = useState(false);

  const [expandedRevisionId, setExpandedRevisionId] = useState<string | null>(null);
  const [restoringRevId, setRestoringRevId] = useState<string | null>(null);

  // Publication Modal
  const [pubModalOpen, setPubModalOpen] = useState(false);
  const [pubChannel, setPubChannel] = useState<ContentPlanChannel>('fanpage');
  const [pubUrl, setPubUrl] = useState('');
  const [pubNotes, setPubNotes] = useState('');
  const [loggingPub, setLoggingPub] = useState(false);

  useEffect(() => {
    setConfirmDeleteArticle(false);
    setExpandedRevisionId(null);
    if (!selectedArticle) return;
    setTitleDraft(selectedArticle.masterTitle);
    setSubtitleDraft(selectedArticle.masterSubtitle || '');
    setContentDraft(selectedArticle.masterContent);
    setStatusDraft(selectedArticle.status);
    setLinkedPlanIdDraft(selectedArticle.linkedPlanId || '');
    setPlatformDrafts(selectedArticle.platformVersions || {});
  }, [selectedArticle]);

  const activeTopic = useMemo(() => {
    if (selectedArticle) {
      return (
        state.topics.find((t) => t.id === selectedArticle.topicId) || selectedTopic
      );
    }
    return selectedTopic;
  }, [selectedArticle, selectedTopic, state.topics]);

  const missingCoreFormats = useMemo(() => {
    if (!selectedArticle) return ARTICLE_PLATFORM_OPTIONS.map((p) => p.id);
    return ARTICLE_PLATFORM_OPTIONS.map((p) => p.id).filter(
      (id) => !platformDrafts[id]
    );
  }, [selectedArticle, platformDrafts]);

  const masterWordCount = useMemo(() => countWords(contentDraft), [contentDraft]);
  const masterReadMinutes = Math.max(1, Math.round(masterWordCount / 220));

  const togglePlatform = (p: ArticlePlatformTarget) => {
    setTargetPlatforms((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  const toggleAll6Formats = () => {
    const allIds = ARTICLE_PLATFORM_OPTIONS.map((p) => p.id);
    const allSelected = allIds.every((id) => targetPlatforms.includes(id));
    setTargetPlatforms(allSelected ? ['facebook_personal'] : allIds);
  };

  const handleGenerateArticle = async () => {
    const topicToUse = activeTopic || state.topics[0];
    if (!topicToUse) {
      setGenError('Hãy chọn một Chủ đề từ Ngân hàng trước khi viết bài.');
      return;
    }
    setGenerating(true);
    setGenError(null);
    try {
      const res = await generateArticleFromTopicOnClient({
        topicId: topicToUse.id,
        contentPlanId: selectedPlan?.id,
        targetPlatforms,
        includeIndustryFacts,
        customInstruction: customInstruction.trim() || undefined,
        brandContext: {
          brandName: brandVoice.brandName,
          industry: brandVoice.industry,
          writingStyle: brandVoice.writingStyle,
        },
        bridgedLocalDocs: toBridgedLocalKnowledge(knowledgeDocs),
      });
      onStateChange(res.state);
      onSelectArticle(res.article);
      setActiveSubTab('master');
      onNotify?.(`Đã biên soạn bài viết "${res.article.masterTitle}".`);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Viết bài thất bại.');
    } finally {
      setGenerating(false);
    }
  };

  const handleAdaptFormats = async (platformsToGenerate: ArticlePlatformTarget[]) => {
    if (!selectedArticle || platformsToGenerate.length === 0) return;
    setAdapting(true);
    setGenError(null);
    try {
      // Save manual master edits first if modified so adaptation uses latest text
      if (
        titleDraft !== selectedArticle.masterTitle ||
        subtitleDraft !== (selectedArticle.masterSubtitle || '') ||
        contentDraft !== selectedArticle.masterContent
      ) {
        await updateArticleOnServer(selectedArticle.id, {
          masterTitle: titleDraft,
          masterSubtitle: subtitleDraft,
          masterContent: contentDraft,
          platformVersions: platformDrafts,
          revisionNote: 'Tự động lưu trước khi chuyển thể định dạng',
        });
      }
      const res = await adaptArticleFormatsOnClient({
        articleId: selectedArticle.id,
        targetPlatforms: platformsToGenerate,
        customInstruction: customInstruction.trim() || undefined,
      });
      onStateChange(res.state);
      onSelectArticle(res.article);
      if (platformsToGenerate.length === 1) {
        setActiveSubTab(platformsToGenerate[0]);
      }
      onNotify?.(
        `Đã chuyển thể thêm ${platformsToGenerate.length} định dạng từ Bài viết Gốc.`
      );
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Chuyển thể định dạng thất bại.');
    } finally {
      setAdapting(false);
    }
  };

  const handleSaveManual = async () => {
    if (!selectedArticle) return;
    setSaving(true);
    try {
      const res = await updateArticleOnServer(selectedArticle.id, {
        masterTitle: titleDraft,
        masterSubtitle: subtitleDraft,
        masterContent: contentDraft,
        status: statusDraft,
        linkedPlanId: linkedPlanIdDraft || undefined,
        platformVersions: platformDrafts,
        revisionNote: 'Cập nhật thủ công trong trình biên tập',
      });
      onStateChange(res.state);
      onSelectArticle(res.article);
      onNotify?.('Đã lưu bài viết & các phiên bản kênh.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Lưu bài viết thất bại.');
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreRevision = async (rev: ArticleRevisionSnapshot) => {
    if (!selectedArticle) return;
    setRestoringRevId(rev.id);
    try {
      const res = await updateArticleOnServer(selectedArticle.id, {
        masterTitle: rev.masterTitle,
        masterSubtitle: rev.masterSubtitle ?? subtitleDraft,
        masterContent: rev.masterContent,
        revisionNote: `Khôi phục từ phiên bản: ${rev.summary}`,
      });
      onStateChange(res.state);
      onSelectArticle(res.article);
      setActiveSubTab('master');
      onNotify?.(`Đã khôi phục nội dung từ "${rev.summary}".`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Khôi phục phiên bản thất bại.');
    } finally {
      setRestoringRevId(null);
    }
  };

  const handleDeleteCurrentArticle = async () => {
    if (!selectedArticle) return;
    try {
      const res = await deleteArticleOnServer(selectedArticle.id);
      onStateChange(res.state);
      onSelectArticle(res.state.articles[0] || null);
      setConfirmDeleteArticle(false);
      onNotify?.('Đã xóa bài viết.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Xóa bài viết thất bại.');
    }
  };

  const handleRefineWithAi = async () => {
    if (!selectedArticle || !refineInstruction.trim()) return;
    const isPlatformTab = ALL_PLATFORM_LABELS.some((p) => p.id === activeSubTab);
    const refineTarget: 'master' | ArticlePlatformTarget = isPlatformTab
      ? (activeSubTab as ArticlePlatformTarget)
      : 'master';

    setRefining(true);
    setGenError(null);
    try {
      const res = await refineArticleOnClient({
        articleId: selectedArticle.id,
        target: refineTarget,
        instruction: refineInstruction.trim(),
      });
      onStateChange(res.state);
      onSelectArticle(res.article);
      setRefineInstruction('');
      onNotify?.('AI đã biên tập & cập nhật phiên bản mới.');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Biên tập AI thất bại.');
    } finally {
      setRefining(false);
    }
  };

  const updatePlatformField = (
    plat: ArticlePlatformTarget,
    patch: Partial<PlatformArticleVersion>
  ) => {
    setPlatformDrafts((prev) => {
      const current = prev[plat];
      if (!current) return prev;
      return {
        ...prev,
        [plat]: {
          ...current,
          ...patch,
          updatedAt: Date.now(),
        },
      };
    });
  };

  const handleConvertToVideoMessage = async () => {
    if (!selectedArticle) return;
    const now = Date.now();
    const msgId = selectedArticle.linkedMessageId || generateId('smsg');
    const videoVer = platformDrafts.video_script;
    const summaryExcerpt =
      videoVer?.body?.slice(0, 320) ||
      selectedArticle.centralThesis ||
      selectedArticle.masterContent.slice(0, 260).replace(/\n+/g, ' ');

    const newMsg: SuperMessageItem = {
      id: msgId,
      title: videoVer?.headline || selectedArticle.masterTitle,
      coreMessage: summaryExcerpt,
      goal: 'brand',
      targetAudience: activeTopic?.targetAudience || 'Khách hàng & Đối tác doanh nghiệp',
      cta: videoVer?.cta || brandVoice.ctaTemplates[0] || '',
      titleLine1: (videoVer?.headline || selectedArticle.masterTitle)
        .slice(0, 42)
        .toUpperCase(),
      titleLine2: (videoVer?.hook || selectedArticle.masterSubtitle || selectedArticle.domain).slice(
        0,
        48
      ),
      tags: ['content_rd', selectedArticle.domain],
      preferredArcPreset: 'brand_story',
      linkedKnowledgeIds: [],
      selectedForBatch: true,
      createdAt: now,
      updatedAt: now,
    };

    await onSaveMessage(newMsg);
    const res = await updateArticleOnServer(selectedArticle.id, {
      linkedMessageId: msgId,
    });
    onStateChange(res.state);
    onSelectArticle(res.article);
    onNotify?.('Đã tạo Thông điệp Video & chọn sẵn vào Batch Planner.');
  };

  const handleOpenPublicationModal = () => {
    setPubChannel(defaultChannelForTab(activeSubTab, selectedPlan?.targetChannel));
    setPubUrl('');
    setPubNotes('');
    setPubModalOpen(true);
  };

  const handleConfirmPublication = async () => {
    if (!selectedArticle) return;
    setLoggingPub(true);
    try {
      const res = await createPublicationRecordOnServer({
        articleId: selectedArticle.id,
        planId: selectedArticle.contentPlanId || selectedPlan?.id,
        topicId: selectedArticle.topicId,
        channel: pubChannel,
        versionNumber: selectedArticle.revisions.length + 1,
        publishedTitle: titleDraft || selectedArticle.masterTitle,
        publishedUrl: pubUrl.trim() || undefined,
        notes: pubNotes.trim() || undefined,
        status: 'published',
      });
      onStateChange(res.state);
      setPubModalOpen(false);
      onNotify?.('Đã ghi nhận xuất bản vào Nhật ký Xuất bản (Tab D).');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Ghi nhận xuất bản thất bại.');
    } finally {
      setLoggingPub(false);
    }
  };

  const handleCopyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.(`Đã sao chép ${label}.`);
    } catch {
      onNotify?.('Trình duyệt chặn thao tác sao chép tự động.');
    }
  };

  const articlePublications = useMemo(() => {
    if (!selectedArticle) return [];
    return state.publicationRecords.filter((p) => p.articleId === selectedArticle.id);
  }, [selectedArticle, state.publicationRecords]);

  return (
    <div className="space-y-3">
      {/* Top Bar: Back + Article Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="h-8 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] hover:border-white/25 text-xs text-[#D1D5DB] hover:text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Quay lại Kế hoạch / Ngân hàng</span>
            </button>
          )}

          {state.articles.length > 0 && (
            <select
              value={selectedArticle?.id || ''}
              onChange={(e) => {
                const found = state.articles.find((a) => a.id === e.target.value) || null;
                onSelectArticle(found);
                setActiveSubTab('master');
              }}
              aria-label="Chuyển bài viết đang biên tập"
              className="h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-[#F5F5F7] max-w-[300px]"
            >
              <option value="">+ Tạo bài viết mới...</option>
              {state.articles.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.masterTitle} ({Object.keys(a.platformVersions || {}).length}/6 kênh)
                </option>
              ))}
            </select>
          )}
        </div>

        {selectedPlan && (
          <div className="text-[11px] font-mono-tabular text-[#E4B872]">
            Đang viết cho Kế hoạch: {selectedPlan.plannedDate} · {selectedPlan.targetChannel}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Rail */}
        <aside className="xl:col-span-4 space-y-3">
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3 text-xs">
            <div className="pb-2 border-b border-white/[0.08]">
              <h3 className="text-sm font-bold text-[#E4B872] flex items-center gap-1.5">
                <Wand2 className="w-4 h-4" />
                <span>Phát triển Bài viết từ Chủ đề</span>
              </h3>
              <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                Sinh bài viết gốc & chuyển thể 6 định dạng theo văn phong ưa thích (không tạo ảnh AI).
              </p>
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Chủ đề nguồn</label>
              <select
                value={activeTopic?.id || ''}
                onChange={(e) => {
                  const found = state.topics.find((t) => t.id === e.target.value) || null;
                  onSelectTopic(found);
                }}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                <option value="">-- Chọn hồ sơ chủ đề --</option>
                {state.topics.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title}
                  </option>
                ))}
              </select>
            </div>

            {activeTopic && (
              <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06] space-y-1 text-[11px]">
                <div className="text-[#E4B872] font-semibold">
                  {activeTopic.coreQuestion || activeTopic.coreProblem}
                </div>
                <div className="text-[#D1D5DB]">{activeTopic.centralThesis}</div>
                {activeTopic.supportingArguments && activeTopic.supportingArguments.length > 0 && (
                  <div className="text-[#9CA3AF] pt-1">
                    Luận cứ chính: {activeTopic.supportingArguments.slice(0, 2).join(' · ')}
                  </div>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] text-[#9CA3AF]">
                  Định dạng chuyển thể (6 định dạng)
                </label>
                <button
                  type="button"
                  onClick={toggleAll6Formats}
                  className="text-[11px] text-[#E4B872] hover:underline cursor-pointer"
                >
                  {ARTICLE_PLATFORM_OPTIONS.every((p) => targetPlatforms.includes(p.id))
                    ? 'Chỉ chọn 1 kênh'
                    : 'Chọn tất cả 6'}
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-1 gap-1">
                {ARTICLE_PLATFORM_OPTIONS.map((pm) => (
                  <label
                    key={pm.id}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/[0.07] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={targetPlatforms.includes(pm.id)}
                      onChange={() => togglePlatform(pm.id)}
                      className="accent-[#D4A359]"
                    />
                    <span className="text-[11.5px] text-[#D1D5DB]">{pm.label}</span>
                  </label>
                ))}
              </div>
            </div>

            <label className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#0B0C0E] border border-white/[0.07] cursor-pointer">
              <input
                type="checkbox"
                checked={includeIndustryFacts}
                onChange={(e) => setIncludeIndustryFacts(e.target.checked)}
                className="accent-[#D4A359]"
              />
              <span className="text-[11px] text-[#D1D5DB]">
                Lồng ghép dữ kiện Kiến thức ngành (Nhóm 4)
              </span>
            </label>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Chỉ dẫn biên tập riêng (không bắt buộc)
              </label>
              <textarea
                rows={2}
                value={customInstruction}
                onChange={(e) => setCustomInstruction(e.target.value)}
                placeholder="Ví dụ: Đi sâu vào chi phí ẩn khi chọn sai nhà cung cấp dài hạn..."
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            {genError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                {genError}
              </div>
            )}

            <button
              type="button"
              disabled={generating || !activeTopic}
              onClick={() => void handleGenerateArticle()}
              className="w-full h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {generating ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{generating ? 'Đang viết bài từ RAG...' : 'Viết Bài Gốc mới từ Chủ đề'}</span>
            </button>
          </section>

          {selectedArticle && (
            <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3 text-[11.5px]">
              <h4 className="text-xs font-bold text-[#F5F5F7]">
                Căn cứ Tri thức & Quy tắc đã áp dụng
              </h4>

              {selectedArticle.missingCategoryWarnings.length > 0 && (
                <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200 space-y-0.5">
                  {selectedArticle.missingCategoryWarnings.map((w, idx) => (
                    <div key={idx} className="flex items-start gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-1.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-300">
                  Trích dẫn nguồn ({selectedArticle.referencesUsed.sourceKnowledge.length})
                </div>
                {selectedArticle.referencesUsed.sourceKnowledge.map((c, idx) => (
                  <div
                    key={idx}
                    className="p-2 rounded-lg bg-[#0B0C0E] border border-white/[0.06] space-y-0.5"
                  >
                    <div className="text-[11px] font-medium text-[#E4B872]">
                      {c.docTitle}
                      {c.author ? ` · ${c.author}` : ''}
                      {c.chapter ? ` · ${c.chapter}` : ''}
                      {c.pageRange ? ` · ${c.pageRange}` : ''}
                    </div>
                    <div className="text-[#D1D5DB]">{c.excerpt}</div>
                  </div>
                ))}
              </div>

              {selectedArticle.referencesUsed.verifiedCompanyFacts.length > 0 && (
                <div className="pt-2 border-t border-white/[0.06]">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-emerald-300 mb-1">
                    Dữ kiện Ngành / Doanh nghiệp đã dùng
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#D1D5DB]">
                    {selectedArticle.referencesUsed.verifiedCompanyFacts.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedArticle.appliedStyleRules.length > 0 && (
                <div className="pt-2 border-t border-white/[0.06]">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#9CA3AF] mb-1">
                    Quy tắc văn phong áp dụng ({selectedArticle.appliedStyleRules.length})
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#D1D5DB]">
                    {selectedArticle.appliedStyleRules.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {selectedArticle.appliedBenchmarkPatterns.length > 0 && (
                <div className="pt-2 border-t border-white/[0.06]">
                  <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#9CA3AF] mb-1">
                    Cấu trúc Bài viết Chuẩn mực ({selectedArticle.appliedBenchmarkPatterns.length})
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[#D1D5DB]">
                    {selectedArticle.appliedBenchmarkPatterns.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </aside>

        {/* Main Editor Workspace */}
        <div className="xl:col-span-8 space-y-3">
          {!selectedArticle ? (
            <div className="rounded-xl bg-[#13161C] border border-white/[0.08] py-16 px-6 text-center space-y-2.5">
              <FileText className="w-9 h-9 text-[#D4A359]/60 mx-auto" />
              <div className="text-sm font-bold text-[#F5F5F7]">
                Chưa chọn bài viết nào để biên tập
              </div>
              <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
                Chọn Chủ đề ở cột trái rồi bấm "Viết Bài Gốc mới từ Chủ đề", hoặc mở lại bài viết đã lưu dưới đây.
              </p>
              {state.articles.length > 0 && (
                <div className="pt-2 flex flex-wrap justify-center gap-2">
                  {state.articles.slice(0, 8).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => onSelectArticle(a)}
                      className="h-8 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] hover:border-[#D4A359]/60 text-xs text-[#E5E7EB] cursor-pointer truncate max-w-xs"
                    >
                      {a.masterTitle}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-white/[0.08]">
                <div className="min-w-0">
                  <div className="text-[11px] text-[#9CA3AF] font-mono-tabular">
                    {selectedArticle.domain} · Tri thức v{selectedArticle.knowledgeVersionSnapshot} ·{' '}
                    {selectedArticle.revisions.length} phiên bản · {masterWordCount} từ (~{masterReadMinutes} phút đọc)
                    {articlePublications.length > 0 ? ` · ${articlePublications.length} lượt đã đăng` : ''}
                  </div>
                  <h3 className="text-sm font-bold text-[#F5F5F7] truncate">
                    Biên tập Bài viết & 6 Định dạng Đa kênh
                  </h3>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {missingCoreFormats.length > 0 && (
                    <button
                      type="button"
                      disabled={adapting}
                      onClick={() => void handleAdaptFormats(missingCoreFormats)}
                      className="h-8 px-3 rounded-lg bg-[#1C212B] border border-[#D4A359]/40 hover:border-[#D4A359] disabled:opacity-50 text-xs text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      {adapting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Layers className="w-3.5 h-3.5" />
                      )}
                      <span>Sinh thêm {missingCoreFormats.length} định dạng thiếu</span>
                    </button>
                  )}

                  <select
                    value={statusDraft}
                    onChange={(e) => setStatusDraft(e.target.value as ArticleWorkflowStatus)}
                    className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  >
                    {STATUS_OPTIONS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSaveManual()}
                    className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{saving ? 'Đang lưu...' : 'Lưu bài viết'}</span>
                  </button>
                </div>
              </div>

              {/* Sub-Tabs (Always show Master + 6 Core Formats + Revisions) */}
              <div className="flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-white/[0.06] pb-2">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('master')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 ${
                    activeSubTab === 'master'
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#0B0C0E] text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  Bài viết Gốc
                </button>

                {ALL_PLATFORM_LABELS.map((pm) => {
                  const hasVer = Boolean(platformDrafts[pm.id]);
                  if (pm.id === 'tiktok' && !hasVer) return null;
                  const active = activeSubTab === pm.id;
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => setActiveSubTab(pm.id)}
                      className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                          : hasVer
                            ? 'bg-[#0B0C0E] text-[#F5F5F7] hover:text-white border border-white/[0.08]'
                            : 'bg-[#0B0C0E]/50 text-[#6B7280] hover:text-[#D1D5DB]'
                      }`}
                    >
                      {!hasVer && <Plus className="w-3 h-3 opacity-70" />}
                      <span>{pm.label}</span>
                    </button>
                  );
                })}

                {selectedArticle.visualBrief && (
                  <button
                    type="button"
                    onClick={() => setActiveSubTab('visual_brief')}
                    className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                      activeSubTab === 'visual_brief'
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                        : 'bg-[#0B0C0E] text-[#D1D5DB] hover:text-white'
                    }`}
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>Visual Brief (Cũ)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveSubTab('revisions')}
                  className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                    activeSubTab === 'revisions'
                      ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                      : 'bg-[#0B0C0E] text-[#D1D5DB] hover:text-white'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Lịch sử ({selectedArticle.revisions.length})</span>
                </button>
              </div>

              {/* Body */}
              {activeSubTab === 'master' ? (
                <div className="space-y-3 text-xs">
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Tiêu đề bài viết</label>
                    <input
                      type="text"
                      value={titleDraft}
                      onChange={(e) => setTitleDraft(e.target.value)}
                      className="w-full h-10 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-sm font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#9CA3AF] mb-1">Sapo / Dẫn nhập</label>
                    <input
                      type="text"
                      value={subtitleDraft}
                      onChange={(e) => setSubtitleDraft(e.target.value)}
                      className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] text-[#9CA3AF] font-mono-tabular">
                        Nội dung bài viết ({masterWordCount} từ · {contentDraft.length} ký tự)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopyText(
                            `${titleDraft}\n\n${subtitleDraft}\n\n${contentDraft}`,
                            'toàn bộ bài viết'
                          )
                        }
                        className="text-[11px] text-[#E4B872] hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Copy className="w-3 h-3" />
                        <span>Sao chép bài viết</span>
                      </button>
                    </div>
                    <textarea
                      rows={16}
                      value={contentDraft}
                      onChange={(e) => setContentDraft(e.target.value)}
                      className="w-full p-3.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[13px] leading-relaxed text-[#F5F5F7] resize-y"
                    />
                  </div>
                </div>
              ) : activeSubTab === 'visual_brief' && selectedArticle.visualBrief ? (
                <div className="p-4 rounded-xl bg-[#0B0C0E] border border-white/[0.08] space-y-2 text-xs">
                  <div className="text-[11px] text-[#9CA3AF]">
                    Dữ liệu Visual Brief cũ (Module không tạo ảnh bằng AI).
                  </div>
                  <div className="font-bold text-[#F5F5F7]">
                    {selectedArticle.visualBrief.headline}
                  </div>
                  <div className="text-[#D1D5DB]">{selectedArticle.visualBrief.visualConcept}</div>
                </div>
              ) : activeSubTab === 'revisions' ? (
                <div className="space-y-2 max-h-[440px] overflow-y-auto pr-1">
                  {selectedArticle.revisions.map((rev, idx) => {
                    const expanded = expandedRevisionId === rev.id;
                    return (
                      <div
                        key={rev.id}
                        className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-1.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#E4B872]">
                            #{selectedArticle.revisions.length - idx} · {rev.summary}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                              {new Date(rev.at).toLocaleString('vi-VN')}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRevisionId(expanded ? null : rev.id)
                              }
                              className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#D1D5DB] cursor-pointer"
                            >
                              {expanded ? 'Thu gọn' : 'Xem toàn văn'}
                            </button>
                            <button
                              type="button"
                              disabled={restoringRevId === rev.id}
                              onClick={() => void handleRestoreRevision(rev)}
                              className="h-6 px-2 rounded bg-white/[0.08] hover:bg-[#D4A359] hover:text-[#0B0C0E] text-[11px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                            >
                              {restoringRevId === rev.id ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <RotateCcw className="w-3 h-3" />
                              )}
                              <span>Khôi phục bản này</span>
                            </button>
                          </div>
                        </div>
                        <div className="text-[#F5F5F7] font-medium">{rev.masterTitle}</div>
                        <div
                          className={`text-[11.5px] text-[#9CA3AF] whitespace-pre-wrap ${
                            expanded ? '' : 'line-clamp-2'
                          }`}
                        >
                          {rev.masterContent}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                (() => {
                  const targetPlat = activeSubTab as ArticlePlatformTarget;
                  const platLabel =
                    ALL_PLATFORM_LABELS.find((p) => p.id === targetPlat)?.label || targetPlat;
                  const ver = platformDrafts[targetPlat];
                  if (!ver) {
                    return (
                      <div className="p-8 rounded-xl bg-[#0B0C0E] border border-white/[0.08] text-center space-y-3 text-xs">
                        <FilePlus2 className="w-8 h-8 text-[#D4A359]/60 mx-auto" />
                        <div className="text-sm font-semibold text-[#F5F5F7]">
                          Chưa có phiên bản cho định dạng "{platLabel}"
                        </div>
                        <p className="text-[#9CA3AF] max-w-md mx-auto">
                          Chuyển thể trực tiếp từ Bài viết Gốc hiện tại sang định dạng {platLabel}, giữ nguyên luận điểm trung tâm và văn phong đã chọn.
                        </p>
                        <button
                          type="button"
                          disabled={adapting}
                          onClick={() => void handleAdaptFormats([targetPlat])}
                          className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {adapting ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>
                            {adapting
                              ? `Đang chuyển thể sang ${platLabel}...`
                              : `Chuyển thể sang ${platLabel} bằng AI`}
                          </span>
                        </button>
                      </div>
                    );
                  }
                  const platWords = countWords(ver.body);
                  return (
                    <div className="p-3.5 rounded-xl bg-[#0B0C0E] border border-white/[0.08] space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-bold text-[#E4B872] flex items-center gap-2">
                          <span>{platLabel}</span>
                          <span className="text-[11px] font-normal font-mono-tabular text-[#9CA3AF]">
                            {platWords} từ · {ver.body.length} ký tự
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={adapting}
                            onClick={() => void handleAdaptFormats([targetPlat])}
                            className="h-7 px-2.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                          >
                            {adapting ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <RotateCcw className="w-3 h-3" />
                            )}
                            <span>Tạo lại bản này</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(
                                `${ver.headline}\n\n${ver.hook}\n\n${ver.body}${ver.cta ? `\n\n${ver.cta}` : ''}${ver.hashtags && ver.hashtags.length ? `\n\n${ver.hashtags.join(' ')}` : ''}`,
                                `nội dung ${platLabel}`
                              )
                            }
                            className="h-7 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.12] text-[11px] text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Sao chép</span>
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#9CA3AF] mb-1">
                          Tiêu đề / Headline ({platLabel})
                        </label>
                        <input
                          type="text"
                          value={ver.headline}
                          onChange={(e) =>
                            updatePlatformField(targetPlat, { headline: e.target.value })
                          }
                          className="w-full h-9 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] font-bold text-[#F5F5F7]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#9CA3AF] mb-1">
                          Mở đầu / Hook thu hút
                        </label>
                        <input
                          type="text"
                          value={ver.hook}
                          onChange={(e) =>
                            updatePlatformField(targetPlat, { hook: e.target.value })
                          }
                          className="w-full h-9 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-[#E5E7EB]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#9CA3AF] mb-1">
                          Nội dung chính ({platLabel})
                        </label>
                        <textarea
                          rows={12}
                          value={ver.body}
                          onChange={(e) =>
                            updatePlatformField(targetPlat, { body: e.target.value })
                          }
                          className="w-full p-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-[12.5px] leading-relaxed text-[#F5F5F7] resize-y"
                        />
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[11px] text-[#9CA3AF] mb-1">
                            Lời kêu gọi / Câu chốt (CTA)
                          </label>
                          <input
                            type="text"
                            value={ver.cta || ''}
                            onChange={(e) =>
                              updatePlatformField(targetPlat, { cta: e.target.value })
                            }
                            className="w-full h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-[#E4B872]"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] text-[#9CA3AF] mb-1">
                            Hashtags (cách nhau bằng dấu cách hoặc phẩy)
                          </label>
                          <input
                            type="text"
                            value={(ver.hashtags || []).join(' ')}
                            onChange={(e) =>
                              updatePlatformField(targetPlat, {
                                hashtags: e.target.value
                                  .split(/[\s,]+/)
                                  .map((h) => h.trim())
                                  .filter(Boolean),
                              })
                            }
                            className="w-full h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-[#9CA3AF]"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })()
              )}

              {/* AI Refine Bar */}
              {activeSubTab !== 'visual_brief' &&
                activeSubTab !== 'revisions' &&
                (activeSubTab === 'master' || Boolean(platformDrafts[activeSubTab as ArticlePlatformTarget])) && (
                  <div className="p-3 rounded-xl bg-[#0B0C0E] border border-white/[0.08] flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={refineInstruction}
                      onChange={(e) => setRefineInstruction(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          void handleRefineWithAi();
                        }
                      }}
                      placeholder={`Yêu cầu AI biên tập lại ${activeSubTab === 'master' ? 'Bài viết Gốc' : ALL_PLATFORM_LABELS.find((p) => p.id === activeSubTab)?.label || ''} (vd: Mở bài sắc bén hơn, rút gọn đoạn 3)...`}
                      className="flex-1 h-9 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={refining || !refineInstruction.trim()}
                      onClick={() => void handleRefineWithAi()}
                      className="h-9 px-3.5 rounded-lg bg-[#1C212B] border border-[#D4A359]/40 hover:border-[#D4A359] disabled:opacity-45 text-xs font-medium text-[#E4B872] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {refining ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      <span>{refining ? 'Đang biên tập...' : 'AI Biên tập'}</span>
                    </button>
                  </div>
                )}

              {/* Cross-Module, Publication & Delete Bar */}
              <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleOpenPublicationModal}
                    className="h-8 px-3 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Ghi nhận xuất bản</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleConvertToVideoMessage()}
                    className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <MessageSquarePlus className="w-3.5 h-3.5 text-[#E4B872]" />
                    <span>
                      {selectedArticle.linkedMessageId
                        ? 'Cập nhật Thông điệp Video'
                        : 'Chuyển sang Batch Video'}
                    </span>
                  </button>

                  {onOpenTtsWithText && (
                    <button
                      type="button"
                      onClick={() => {
                        const scriptBody =
                          activeSubTab === 'video_script' && platformDrafts.video_script?.body
                            ? platformDrafts.video_script.body
                            : contentDraft || selectedArticle.masterContent;
                        onOpenTtsWithText({
                          planId: linkedPlanIdDraft || undefined,
                          contentRef: `article_${selectedArticle.id}`,
                          title: titleDraft || selectedArticle.masterTitle,
                          text: scriptBody,
                        });
                      }}
                      className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Mic className="w-3.5 h-3.5 text-[#E4B872]" />
                      <span>
                        {activeSubTab === 'video_script' && platformDrafts.video_script
                          ? 'Gửi Kịch bản sang TTS'
                          : 'Gửi sang TTS'}
                      </span>
                    </button>
                  )}

                  {!confirmDeleteArticle ? (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteArticle(true)}
                      className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Xóa bài</span>
                    </button>
                  ) : (
                    <div className="inline-flex items-center gap-2 h-8 px-2.5 rounded-lg bg-red-500/20 border border-red-500/40">
                      <span className="text-[11px] text-red-200">Xác nhận xóa?</span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCurrentArticle()}
                        className="text-[11px] font-semibold text-red-200 hover:text-white underline cursor-pointer"
                      >
                        Xóa ngay
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteArticle(false)}
                        className="text-[11px] text-[#9CA3AF] hover:text-white cursor-pointer"
                      >
                        Hủy
                      </button>
                    </div>
                  )}
                </div>

                {plans.length > 0 && (
                  <div className="flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5 text-[#9CA3AF]" />
                    <select
                      value={linkedPlanIdDraft}
                      onChange={(e) => setLinkedPlanIdDraft(e.target.value)}
                      aria-label="Gắn với Video trong Kế hoạch"
                      className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white max-w-[220px]"
                    >
                      <option value="">Không gắn kế hoạch Video</option>
                      {plans.map((p) => (
                        <option key={p.planId} value={p.planId}>
                          Gắn Video: {p.outputName}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Publication Record Modal */}
      {pubModalOpen && selectedArticle && (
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
                onClick={() => setPubModalOpen(false)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06] text-[#F5F5F7] font-semibold">
              {titleDraft || selectedArticle.masterTitle}
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Kênh đã đăng</label>
              <select
                value={pubChannel}
                onChange={(e) => setPubChannel(e.target.value as ContentPlanChannel)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                <option value="facebook_personal">Facebook cá nhân</option>
                <option value="fanpage">Fanpage doanh nghiệp</option>
                <option value="linkedin">LinkedIn</option>
                <option value="video_short">Kịch bản Video</option>
                <option value="article_series">Chuỗi bài viết</option>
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
                placeholder="Ghi chú phản hồi độc giả hoặc hiệu suất bài viết..."
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPubModalOpen(false)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={loggingPub}
                onClick={() => void handleConfirmPublication()}
                className="h-8 px-4 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {loggingPub && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Lưu lịch sử xuất bản</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
