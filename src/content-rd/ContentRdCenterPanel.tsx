import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BookOpen,
  Calendar,
  Cloud,
  CloudDownload,
  CloudUpload,
  Compass,
  Film,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  fetchCloudSummaryCountsFromFirestore,
  restoreContentRdFromFirestore,
  syncContentRdStateToFirestore,
} from '../firebase/contentFirestoreSync';
import {
  signInWithGoogleForContentSync,
  signOutFromContentSync,
  subscribeFirebaseAuthUser,
  testFirestoreConnection,
} from '../firebase/firebaseClient';
import { SuperMessageLibraryPanel } from '../super-editor/SuperMessageLibraryPanel';
import type {
  SuperBrandVoiceConfig,
  SuperCompositionPlanItem,
  SuperKnowledgeDoc,
  SuperMessageItem,
} from '../super-editor/types';
import { ArticleEditorWorkspace } from './ArticleEditorWorkspace';
import { ContentPlanPanel } from './ContentPlanPanel';
import { KnowledgeLibrarySection } from './KnowledgeLibrarySection';
import { TopicBankPanel } from './TopicBankPanel';
import { TopicResearchPanel } from './TopicResearchPanel';
import {
  fetchContentRdState,
  mergeRestoredStateOnServer,
  updateGeminiQuotaLimitsOnServer,
} from './contentApiClient';
import type {
  ContentArticleRecord,
  ContentPlanRecord,
  ContentRdDashboardState,
  ContentTopicProfile,
} from './types';

type MainTabId = 'knowledge' | 'research' | 'bank' | 'plans';
type OverlayView = 'none' | 'editor' | 'video_messages';

interface ContentRdCenterPanelProps {
  messages: SuperMessageItem[];
  knowledgeDocs: SuperKnowledgeDoc[];
  brandVoice: SuperBrandVoiceConfig;
  plans: SuperCompositionPlanItem[];
  defaultDriveRootId?: string | null;
  onSaveMessage: (msg: SuperMessageItem) => Promise<void>;
  onDeleteMessage: (id: string) => Promise<void>;
  onOpenTtsWithText?: (payload: {
    planId?: string;
    contentRef?: string;
    title?: string;
    text: string;
  }) => void;
  onNotify?: (msg: string) => void;
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(n || 0));
}

export const ContentRdCenterPanel: React.FC<ContentRdCenterPanelProps> = ({
  messages,
  knowledgeDocs,
  brandVoice,
  plans,
  defaultDriveRootId,
  onSaveMessage,
  onDeleteMessage,
  onOpenTtsWithText,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<MainTabId>('knowledge');
  const [overlayView, setOverlayView] = useState<OverlayView>('none');
  const [returnTabAfterEditor, setReturnTabAfterEditor] = useState<MainTabId>('bank');

  const [rdState, setRdState] = useState<ContentRdDashboardState | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedTopic, setSelectedTopic] = useState<ContentTopicProfile | null>(null);
  const [selectedPlan, setSelectedPlan] = useState<ContentPlanRecord | null>(null);
  const [selectedArticle, setSelectedArticle] = useState<ContentArticleRecord | null>(null);
  const [bankFocusTopic, setBankFocusTopic] = useState<ContentTopicProfile | null>(null);

  // Firebase Auth & Cloud Sync state
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudSummaryText, setCloudSummaryText] = useState<string | null>(null);

  // Gemini Quota settings modal
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [callLimitDraft, setCallLimitDraft] = useState<number>(120);
  const [tokenLimitDraft, setTokenLimitDraft] = useState<number>(600000);
  const [savingQuota, setSavingQuota] = useState(false);

  useEffect(() => {
    void testFirestoreConnection();
    const unsub = subscribeFirebaseAuthUser((user) => {
      setFbUser(user);
      if (user && user.emailVerified) {
        void fetchCloudSummaryCountsFromFirestore()
          .then((summary) => {
            if (summary && summary.exists) {
              setCloudSummaryText(
                `Cloud: ${summary.topicsCount} chủ đề · ${summary.plansCount} kế hoạch · ${summary.articlesCount} bài`
              );
            }
          })
          .catch(() => {
            // non-blocking summary hint
          });
      } else {
        setCloudSummaryText(null);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const s = await fetchContentRdState();
        if (!active) return;
        setRdState(s);
        setCallLimitDraft(s.usageStats.dailyCallLimit || 120);
        setTokenLimitDraft(s.usageStats.dailyTokenLimit || 600000);
        if (s.topics.length > 0) setSelectedTopic(s.topics[0]);
        if (s.articles.length > 0) setSelectedArticle(s.articles[0]);
        if (s.topics.length > 0) {
          setActiveTab('bank');
        } else if (Object.keys(s.synthesis.bookProfiles || {}).length > 0) {
          setActiveTab('research');
        }
      } catch (err) {
        if (active) {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'Không thể tải dữ liệu Trung tâm Nghiên cứu & Hoạch định Nội dung.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const bookProfilesCount = useMemo(
    () => (rdState ? Object.keys(rdState.synthesis.bookProfiles || {}).length : 0),
    [rdState]
  );

  const handleSignInCloud = async () => {
    setCloudError(null);
    setCloudBusy(true);
    try {
      const user = await signInWithGoogleForContentSync();
      onNotify?.(`Đã kết nối Cloud Sync: ${user.email || user.displayName}`);
    } catch (err) {
      setCloudError(
        err instanceof Error ? err.message : 'Đăng nhập Google Cloud Sync thất bại.'
      );
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSyncToCloud = async () => {
    if (!rdState) return;
    setCloudError(null);
    setCloudBusy(true);
    try {
      const res = await syncContentRdStateToFirestore(rdState);
      setCloudSummaryText(
        `Cloud: ${res.topicsCount} chủ đề · ${res.plansCount} kế hoạch · ${res.articlesCount} bài`
      );
      onNotify?.(
        `Đã đồng bộ ${res.topicsCount} chủ đề, ${res.plansCount} kế hoạch, ${res.articlesCount} bài viết lên Firestore.`
      );
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Đồng bộ Firestore thất bại.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleRestoreFromCloud = async () => {
    if (!rdState) return;
    setCloudError(null);
    setCloudBusy(true);
    try {
      const merged = await restoreContentRdFromFirestore(rdState);
      const persisted = await mergeRestoredStateOnServer(merged);
      setRdState(persisted.state);
      onNotify?.('Đã tải dữ liệu từ Firestore và đồng bộ vào kho lưu trữ phiên làm việc.');
    } catch (err) {
      setCloudError(err instanceof Error ? err.message : 'Khôi phục từ Firestore thất bại.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSaveQuotaLimits = async () => {
    setSavingQuota(true);
    try {
      const res = await updateGeminiQuotaLimitsOnServer({
        dailyCallLimit: callLimitDraft,
        dailyTokenLimit: tokenLimitDraft,
      });
      setRdState(res.state);
      setQuotaModalOpen(false);
      onNotify?.('Đã cập nhật ngưỡng an toàn gọi Gemini hàng ngày.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Không thể cập nhật ngưỡng.');
    } finally {
      setSavingQuota(false);
    }
  };

  if (loading) {
    return (
      <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
        <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
        <span>Đang khởi tạo Trung tâm Nghiên cứu & Hoạch định Nội dung...</span>
      </div>
    );
  }

  if (loadError || !rdState) {
    return (
      <div className="p-6 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-200">
        {loadError || 'Không thể tải dữ liệu Trung tâm Nội dung.'}
      </div>
    );
  }

  const MAIN_TABS: Array<{
    id: MainTabId;
    label: string;
    countText: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'knowledge',
      label: 'A · Thư viện Tri thức',
      countText: `${bookProfilesCount} sách`,
      icon: <BookOpen className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'research',
      label: 'B · Nghiên cứu Chủ đề',
      countText: `${rdState.researchBatches.length} đợt`,
      icon: <Compass className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'bank',
      label: 'C · Ngân hàng Chủ đề',
      countText: `${rdState.topics.length}`,
      icon: <Layers className="w-3.5 h-3.5 shrink-0" />,
    },
    {
      id: 'plans',
      label: 'D · Kế hoạch Nội dung',
      countText: `${rdState.contentPlans.length}`,
      icon: <Calendar className="w-3.5 h-3.5 shrink-0" />,
    },
  ];

  const usage = rdState.usageStats;
  const callPct = Math.min(
    100,
    Math.round((usage.dailyCalls / Math.max(1, usage.dailyCallLimit)) * 100)
  );
  const tokenPct = Math.min(
    100,
    Math.round((usage.dailyTotalTokens / Math.max(1, usage.dailyTokenLimit)) * 100)
  );

  return (
    <div className="space-y-4">
      {/* Header Shell */}
      <header className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#E4B872] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5" />
              <span>CONTENT RESEARCH & PLANNING SYSTEM · 4 DATA LAYERS</span>
            </div>
            <h2 className="text-base font-bold text-[#F5F5F7]">
              Trung tâm Nghiên cứu & Hoạch định Nội dung
            </h2>
            <p className="text-[11.5px] text-[#9CA3AF] font-mono-tabular">
              Lớp 1–2: {rdState.files.filter((f) => !f.isRemovedFromDrive).length} tài liệu /{' '}
              {bookProfilesCount} hồ sơ sách · Lớp 3: {rdState.topics.length} chủ đề · Lớp 4:{' '}
              {rdState.contentPlans.length} kế hoạch / {rdState.articles.length} bài viết
            </p>
          </div>

          {/* Right Controls: Gemini Quota + Cloud Sync + Video Batch Bridge */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Gemini Quota Widget */}
            <button
              type="button"
              onClick={() => {
                setCallLimitDraft(usage.dailyCallLimit);
                setTokenLimitDraft(usage.dailyTokenLimit);
                setQuotaModalOpen(true);
              }}
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] hover:border-[#D4A359]/40 text-[11px] font-mono-tabular text-[#D1D5DB] inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              title="Theo dõi lượng gọi Gemini API & Token trong ngày (Free-first Guard)"
            >
              <Activity
                className={`w-3.5 h-3.5 ${
                  callPct >= 85 || tokenPct >= 85 ? 'text-amber-300' : 'text-emerald-300'
                }`}
              />
              <span>
                Gemini: {usage.dailyCalls}/{usage.dailyCallLimit} lượt ·{' '}
                {formatNumber(usage.dailyTotalTokens)} tok
              </span>
              <SlidersHorizontal className="w-3 h-3 text-[#9CA3AF]" />
            </button>

            {/* Firestore Cloud Sync */}
            {!fbUser ? (
              <button
                type="button"
                disabled={cloudBusy}
                onClick={() => void handleSignInCloud()}
                className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] hover:border-sky-400/50 text-[11px] text-sky-300 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {cloudBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <LogIn className="w-3.5 h-3.5" />
                )}
                <span>Cloud Sync (Google)</span>
              </button>
            ) : (
              <div className="inline-flex items-center rounded-lg bg-[#0B0C0E] border border-white/[0.08] overflow-hidden text-[11px]">
                <span
                  className="px-2.5 text-[#D1D5DB] inline-flex items-center gap-1 border-r border-white/[0.08] max-w-[170px] truncate"
                  title={cloudSummaryText || fbUser.email || ''}
                >
                  <Cloud className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span className="truncate">{fbUser.email || fbUser.displayName}</span>
                </span>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleSyncToCloud()}
                  title="Đẩy dữ liệu 4 lớp lên Firestore"
                  className="h-8 px-2 hover:bg-white/[0.06] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  {cloudBusy ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <CloudUpload className="w-3.5 h-3.5" />
                  )}
                  <span>Lưu Cloud</span>
                </button>
                <button
                  type="button"
                  disabled={cloudBusy}
                  onClick={() => void handleRestoreFromCloud()}
                  title="Khôi phục dữ liệu từ Firestore"
                  className="h-8 px-2 hover:bg-white/[0.06] text-sky-300 inline-flex items-center gap-1 border-l border-white/[0.08] cursor-pointer whitespace-nowrap"
                >
                  <CloudDownload className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => void signOutFromContentSync()}
                  title="Đăng xuất Cloud Sync"
                  className="h-8 px-2 hover:bg-white/[0.06] text-[#9CA3AF] hover:text-white border-l border-white/[0.08] cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Video Batch Bridge */}
            <button
              type="button"
              onClick={() =>
                setOverlayView((prev) =>
                  prev === 'video_messages' ? 'none' : 'video_messages'
                )
              }
              className={`h-8 px-2.5 rounded-lg border text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                overlayView === 'video_messages'
                  ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB] hover:text-white'
              }`}
            >
              <Film className="w-3.5 h-3.5" />
              <span>
                Thông điệp Video ({messages.filter((m) => m.selectedForBatch).length}/
                {messages.length})
              </span>
            </button>
          </div>
        </div>

        {cloudError && (
          <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span className="truncate">{cloudError}</span>
            </div>
            <button
              type="button"
              onClick={() => setCloudError(null)}
              className="text-red-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* 4 Main Tabs Bar */}
        <nav className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pt-1 border-t border-white/[0.06]">
          {MAIN_TABS.map((t) => {
            const active = overlayView === 'none' && activeTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setOverlayView('none');
                  setActiveTab(t.id);
                }}
                className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB] hover:text-white'
                }`}
              >
                {t.icon}
                <span>{t.label}</span>
                <span
                  className={`font-mono-tabular text-[10.5px] ${
                    active ? 'text-[#0B0C0E]/80' : 'text-[#9CA3AF]'
                  }`}
                >
                  {t.countText}
                </span>
              </button>
            );
          })}
        </nav>
      </header>

      {/* Main Content View */}
      {overlayView === 'editor' ? (
        <ArticleEditorWorkspace
          state={rdState}
          selectedTopic={selectedTopic}
          selectedPlan={selectedPlan}
          selectedArticle={selectedArticle}
          knowledgeDocs={knowledgeDocs}
          brandVoice={brandVoice}
          plans={plans}
          onSelectTopic={setSelectedTopic}
          onSelectArticle={setSelectedArticle}
          onStateChange={setRdState}
          onSaveMessage={onSaveMessage}
          onOpenTtsWithText={onOpenTtsWithText}
          onBack={() => {
            setOverlayView('none');
            setActiveTab(returnTabAfterEditor);
          }}
          onNotify={onNotify}
        />
      ) : overlayView === 'video_messages' ? (
        <div className="space-y-2">
          <div className="px-3.5 py-2 rounded-lg bg-[#13161C] border border-white/[0.08] flex items-center justify-between text-xs text-[#9CA3AF]">
            <span>
              Khu vực chuẩn bị <span className="text-[#F5F5F7] font-semibold">Thông điệp Video (Batch)</span> để dựng video ở Tab 4 & Tab 5.
            </span>
            <button
              type="button"
              onClick={() => setOverlayView('none')}
              className="text-[#E4B872] hover:underline cursor-pointer"
            >
              Quay lại Trung tâm Nội dung
            </button>
          </div>
          <SuperMessageLibraryPanel
            messages={messages}
            knowledgeDocs={knowledgeDocs}
            brandVoice={brandVoice}
            onSaveMessage={onSaveMessage}
            onDeleteMessage={onDeleteMessage}
            onNotify={onNotify}
          />
        </div>
      ) : activeTab === 'knowledge' ? (
        <KnowledgeLibrarySection
          state={rdState}
          localDocsCount={knowledgeDocs.length}
          defaultDriveRootId={defaultDriveRootId}
          onStateChange={setRdState}
          onNotify={onNotify}
        />
      ) : activeTab === 'research' ? (
        <TopicResearchPanel
          state={rdState}
          knowledgeDocs={knowledgeDocs}
          brandVoice={brandVoice}
          onStateChange={setRdState}
          onOpenTopicInBank={(topic) => {
            setBankFocusTopic(topic);
            setActiveTab('bank');
          }}
          onSwitchToBank={() => setActiveTab('bank')}
          onWriteArticleFromTopic={(topic) => {
            setSelectedTopic(topic);
            setSelectedPlan(null);
            setSelectedArticle(
              rdState.articles.find((a) => a.topicId === topic.id) || null
            );
            setReturnTabAfterEditor('research');
            setOverlayView('editor');
          }}
          onNotify={onNotify}
        />
      ) : activeTab === 'bank' ? (
        <TopicBankPanel
          state={rdState}
          initialFocusTopic={bankFocusTopic}
          onClearInitialFocus={() => setBankFocusTopic(null)}
          onStateChange={setRdState}
          onWriteArticleFromTopic={(topic) => {
            setSelectedTopic(topic);
            setSelectedPlan(null);
            setSelectedArticle(
              rdState.articles.find((a) => a.topicId === topic.id) || null
            );
            setReturnTabAfterEditor('bank');
            setOverlayView('editor');
          }}
          onSwitchToPlans={() => setActiveTab('plans')}
          onNotify={onNotify}
        />
      ) : (
        <ContentPlanPanel
          state={rdState}
          onStateChange={setRdState}
          onDevelopArticleFromPlan={(topic, plan, existingArticle) => {
            setSelectedTopic(topic);
            setSelectedPlan(plan);
            setSelectedArticle(existingArticle);
            setReturnTabAfterEditor('plans');
            setOverlayView('editor');
          }}
          onOpenArticle={(article) => {
            setSelectedArticle(article);
            const topic =
              rdState.topics.find((t) => t.id === article.topicId) || null;
            setSelectedTopic(topic);
            setSelectedPlan(
              article.contentPlanId
                ? rdState.contentPlans.find((p) => p.id === article.contentPlanId) || null
                : null
            );
            setReturnTabAfterEditor('plans');
            setOverlayView('editor');
          }}
          onInspectTopic={(topic) => {
            setBankFocusTopic(topic);
            setActiveTab('bank');
          }}
          onSwitchToBank={() => setActiveTab('bank')}
          onNotify={onNotify}
        />
      )}

      {/* Gemini Quota Limits Modal */}
      {quotaModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl bg-[#13161C] border border-white/[0.1] p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Kiểm soát Quota & Chi phí Gemini API
              </h3>
              <button
                type="button"
                onClick={() => setQuotaModalOpen(false)}
                className="text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.06] space-y-1 font-mono-tabular">
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Ngày thống kê:</span>
                <span className="text-[#F5F5F7]">{usage.dailyDate}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Số lượt gọi hôm nay:</span>
                <span className="text-[#E4B872]">
                  {usage.dailyCalls} / {usage.dailyCallLimit}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Tổng token hôm nay:</span>
                <span className="text-emerald-300">
                  {formatNumber(usage.dailyTotalTokens)} / {formatNumber(usage.dailyTokenLimit)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#9CA3AF]">Model hiện dùng:</span>
                <span className="text-[#D1D5DB]">{usage.lastModel}</span>
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Giới hạn lượt gọi Gemini mỗi ngày
              </label>
              <input
                type="number"
                min={5}
                max={2000}
                value={callLimitDraft}
                onChange={(e) => setCallLimitDraft(Number(e.target.value) || 120)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Giới hạn tổng Token mỗi ngày
              </label>
              <input
                type="number"
                min={10000}
                max={10000000}
                step={10000}
                value={tokenLimitDraft}
                onChange={(e) => setTokenLimitDraft(Number(e.target.value) || 600000)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setQuotaModalOpen(false)}
                className="h-8 px-3 rounded-lg bg-white/[0.06] text-[#D1D5DB] cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={savingQuota}
                onClick={() => void handleSaveQuotaLimits()}
                className="h-8 px-4 rounded-lg bg-[#D4A359] text-[#0B0C0E] font-semibold cursor-pointer"
              >
                {savingQuota ? 'Đang lưu...' : 'Lưu ngưỡng an toàn'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
