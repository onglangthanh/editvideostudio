import React, { useMemo, useState } from 'react';
import {
  Archive,
  CheckCircle2,
  ExternalLink,
  FileText,
  History,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import {
  deleteArticleOnServer,
  updateArticleOnServer,
} from './contentApiClient';
import {
  ArticlePlatformTarget,
  ArticleWorkflowStatus,
  ContentArticleRecord,
  ContentRdDashboardState,
  ContentTopicProfile,
} from './types';

interface ContentRepositoryPanelProps {
  state: ContentRdDashboardState;
  onStateChange: (next: ContentRdDashboardState) => void;
  onOpenArticle: (article: ContentArticleRecord) => void;
  onReuseTopicWithNewAngle: (topic: ContentTopicProfile) => void;
  onNotify?: (msg: string) => void;
}

function formatStatusLabel(status: ArticleWorkflowStatus): { label: string; cls: string } {
  switch (status) {
    case 'published':
      return { label: 'Đã xuất bản', cls: 'text-emerald-300' };
    case 'approved':
      return { label: 'Đã duyệt', cls: 'text-[#E4B872]' };
    case 'reviewing':
      return { label: 'Đang biên tập', cls: 'text-sky-300' };
    case 'archived':
      return { label: 'Lưu trữ', cls: 'text-[#9CA3AF]' };
    default:
      return { label: 'Bản nháp', cls: 'text-[#D1D5DB]' };
  }
}

export const ContentRepositoryPanel: React.FC<ContentRepositoryPanelProps> = ({
  state,
  onStateChange,
  onOpenArticle,
  onReuseTopicWithNewAngle,
  onNotify,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | ArticleWorkflowStatus>('all');
  const [platformFilter, setPlatformFilter] = useState<'all' | ArticlePlatformTarget>('all');
  const [showAuditLogs, setShowAuditLogs] = useState(false);

  const filteredArticles = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.articles.filter((a) => {
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (platformFilter !== 'all' && !a.platformVersions[platformFilter]) return false;
      if (!q) return true;
      return (
        a.masterTitle.toLowerCase().includes(q) ||
        a.topicTitle.toLowerCase().includes(q) ||
        a.domain.toLowerCase().includes(q) ||
        a.centralThesis.toLowerCase().includes(q)
      );
    });
  }, [state.articles, searchQuery, statusFilter, platformFilter]);

  const handleMarkStatus = async (articleId: string, status: ArticleWorkflowStatus) => {
    try {
      const res = await updateArticleOnServer(articleId, { status });
      onStateChange(res.state);
      onNotify?.(`Đã cập nhật trạng thái bài viết -> ${formatStatusLabel(status).label}.`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Cập nhật thất bại.');
    }
  };

  const handleDeleteArticle = async (articleId: string) => {
    try {
      const res = await deleteArticleOnServer(articleId);
      onStateChange(res.state);
      onNotify?.('Đã xóa bài viết khỏi kho lưu trữ.');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Xóa bài viết thất bại.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
          <div>
            <h3 className="text-sm font-bold text-[#F5F5F7]">
              Kho Lưu trữ Bài viết & Lịch sử Tri thức ({filteredArticles.length})
            </h3>
            <p className="text-[11px] text-[#9CA3AF]">
              Theo dõi trạng thái xuất bản, phiên bản tri thức đã dùng và khai thác lại chủ đề với góc nhìn mới.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm tiêu đề, luận điểm..."
                className="h-8 w-44 sm:w-52 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ArticleWorkflowStatus)}
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="draft">Bản nháp</option>
              <option value="reviewing">Đang biên tập</option>
              <option value="approved">Đã duyệt</option>
              <option value="published">Đã xuất bản</option>
              <option value="archived">Lưu trữ</option>
            </select>

            <select
              value={platformFilter}
              onChange={(e) =>
                setPlatformFilter(e.target.value as 'all' | ArticlePlatformTarget)
              }
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
            >
              <option value="all">Mọi nền tảng</option>
              <option value="facebook_personal">Facebook cá nhân</option>
              <option value="fanpage">Fanpage doanh nghiệp</option>
              <option value="linkedin">LinkedIn</option>
              <option value="video_script">Kịch bản video</option>
              <option value="short_caption">Caption ngắn</option>
              <option value="article_series">Chuỗi bài viết</option>
            </select>

            <button
              type="button"
              onClick={() => setShowAuditLogs((p) => !p)}
              className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] hover:border-white/25 text-xs text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-[#E4B872]" />
              <span>Nhật ký ({state.auditLogs.length})</span>
            </button>
          </div>
        </div>

        {filteredArticles.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <FileText className="w-8 h-8 text-[#D4A359]/60 mx-auto" />
            <div className="text-sm font-semibold text-[#F5F5F7]">
              Kho bài viết đang trống
            </div>
            <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
              Các bài viết được biên soạn từ Tab Nghiên cứu & Biên tập sẽ lưu tại đây để tái sử dụng và theo dõi xuất bản.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredArticles.map((art) => {
              const st = formatStatusLabel(art.status);
              const parentTopic = state.topics.find((t) => t.id === art.topicId);
              const platforms = Object.keys(art.platformVersions || {});
              return (
                <article
                  key={art.id}
                  className="p-3.5 rounded-xl bg-[#0B0C0E] border border-white/[0.08] flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="text-[11px] text-[#9CA3AF] flex flex-wrap items-center gap-x-2">
                      <span className="text-[#E4B872] font-medium">{art.domain}</span>
                      <span>·</span>
                      <span className={`font-medium ${st.cls}`}>{st.label}</span>
                      <span>·</span>
                      <span className="font-mono-tabular">
                        Tri thức v{art.knowledgeVersionSnapshot}
                      </span>
                      {platforms.length > 0 && (
                        <>
                          <span>·</span>
                          <span>Nền tảng: {platforms.join(', ')}</span>
                        </>
                      )}
                      {art.publishedAt && (
                        <>
                          <span>·</span>
                          <span>
                            Xuất bản: {new Date(art.publishedAt).toLocaleDateString('vi-VN')}
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="text-sm font-bold text-[#F5F5F7] truncate">
                      {art.masterTitle}
                    </h4>
                    <p className="text-xs text-[#D1D5DB] line-clamp-2">{art.centralThesis}</p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpenArticle(art)}
                      className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Mở biên tập</span>
                    </button>

                    {art.status !== 'published' && (
                      <button
                        type="button"
                        onClick={() => void handleMarkStatus(art.id, 'published')}
                        className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-xs text-emerald-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Đã xuất bản</span>
                      </button>
                    )}

                    {parentTopic && (
                      <button
                        type="button"
                        onClick={() => onReuseTopicWithNewAngle(parentTopic)}
                        className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#E4B872] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Khai thác góc mới</span>
                      </button>
                    )}

                    {art.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => void handleMarkStatus(art.id, 'archived')}
                        title="Lưu trữ"
                        className="h-8 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void handleDeleteArticle(art.id)}
                      title="Xóa bài viết"
                      className="h-8 px-2 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {showAuditLogs && (
        <div className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-2">
          <div className="text-xs font-bold text-[#F5F5F7]">
            Nhật ký Hoạt động Tri thức & Đồng bộ ({state.auditLogs.length})
          </div>
          <div className="max-h-60 overflow-y-auto divide-y divide-white/[0.06] text-[11.5px]">
            {state.auditLogs.map((log) => (
              <div key={log.id} className="py-1.5 flex items-start justify-between gap-3">
                <span className="text-[#D1D5DB]">{log.detail}</span>
                <span className="text-[#9CA3AF] font-mono-tabular whitespace-nowrap shrink-0">
                  {new Date(log.at).toLocaleString('vi-VN')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
