import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Edit3,
  Loader2,
  MessageSquareText,
  Plus,
  Sparkles,
  Square,
  Trash2,
  Wand2,
} from 'lucide-react';
import { generateId } from '../utils/timecode';
import { retrieveRelevantKnowledgeForMessage } from './knowledgeRetrieval';
import { suggestMessagesFromKnowledgeOnServer } from './superApiClient';
import {
  SUPER_ALLOCATION_PRESETS,
  SUPER_MESSAGE_GOALS,
  SuperAllocationPresetId,
  SuperBrandVoiceConfig,
  SuperKnowledgeDoc,
  SuperMessageGoal,
  SuperMessageItem,
} from './types';

interface SuperMessageLibraryPanelProps {
  messages: SuperMessageItem[];
  knowledgeDocs: SuperKnowledgeDoc[];
  brandVoice: SuperBrandVoiceConfig;
  onSaveMessage: (msg: SuperMessageItem) => Promise<void>;
  onDeleteMessage: (id: string) => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const SuperMessageLibraryPanel: React.FC<SuperMessageLibraryPanelProps> = ({
  messages,
  knowledgeDocs,
  brandVoice,
  onSaveMessage,
  onDeleteMessage,
  onNotify,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [coreMessage, setCoreMessage] = useState('');
  const [goal, setGoal] = useState<SuperMessageGoal>('sales');
  const [targetAudience, setTargetAudience] = useState('Chủ thầu xây dựng & xưởng nội thất');
  const [cta, setCta] = useState(
    brandVoice.ctaTemplates[0] || 'Liên hệ nhận mẫu & báo giá trực tiếp từ xưởng.'
  );
  const [titleLine1, setTitleLine1] = useState('');
  const [titleLine2, setTitleLine2] = useState('');
  const [tagsStr, setTagsStr] = useState('');
  const [preferredArcPreset, setPreferredArcPreset] =
    useState<SuperAllocationPresetId>('balanced_showcase');
  const [linkedKnowledgeIds, setLinkedKnowledgeIds] = useState<string[]>([]);

  // AI Draft Generator
  const [aiGoal, setAiGoal] = useState<SuperMessageGoal>('sales');
  const [aiAudience, setAiAudience] = useState('Nhà thầu thi công & khách B2B');
  const [aiCount, setAiCount] = useState<number>(3);
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const selectedBatchCount = useMemo(
    () => messages.filter((m) => m.selectedForBatch).length,
    [messages]
  );

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCoreMessage('');
    setGoal('sales');
    setTargetAudience('Chủ thầu xây dựng & xưởng nội thất');
    setCta(brandVoice.ctaTemplates[0] || 'Liên hệ nhận mẫu & báo giá trực tiếp từ xưởng.');
    setTitleLine1('');
    setTitleLine2('');
    setTagsStr('');
    setPreferredArcPreset('balanced_showcase');
    setLinkedKnowledgeIds([]);
  };

  const loadForEdit = (msg: SuperMessageItem) => {
    setEditingId(msg.id);
    setTitle(msg.title);
    setCoreMessage(msg.coreMessage);
    setGoal(msg.goal);
    setTargetAudience(msg.targetAudience);
    setCta(msg.cta);
    setTitleLine1(msg.titleLine1);
    setTitleLine2(msg.titleLine2);
    setTagsStr(msg.tags.join(', '));
    setPreferredArcPreset(msg.preferredArcPreset);
    setLinkedKnowledgeIds(msg.linkedKnowledgeIds || []);
  };

  const handleSaveManual = async () => {
    if (!title.trim() || !coreMessage.trim()) {
      onNotify?.('Hãy nhập Tên thông điệp và Nội dung cốt lõi.');
      return;
    }
    const existing = editingId ? messages.find((m) => m.id === editingId) : null;
    const now = Date.now();
    const record: SuperMessageItem = {
      id: existing?.id || generateId('smsg'),
      title: title.trim(),
      coreMessage: coreMessage.trim(),
      goal,
      targetAudience: targetAudience.trim() || 'Khách hàng B2B / Công trình',
      cta: cta.trim(),
      titleLine1: titleLine1.trim() || title.trim(),
      titleLine2: titleLine2.trim() || cta.trim(),
      tags: tagsStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      preferredArcPreset,
      linkedKnowledgeIds,
      selectedForBatch: existing ? existing.selectedForBatch : true,
      createdAt: existing?.createdAt || now,
      updatedAt: now,
    };
    await onSaveMessage(record);
    resetForm();
    onNotify?.(existing ? 'Đã cập nhật thông điệp.' : 'Đã thêm thông điệp mới.');
  };

  const handleToggleSelectAll = async (selectAll: boolean) => {
    for (const m of messages) {
      if (m.selectedForBatch !== selectAll) {
        await onSaveMessage({ ...m, selectedForBatch: selectAll, updatedAt: Date.now() });
      }
    }
  };

  const handleGenerateAiMessages = async () => {
    setAiGenerating(true);
    setAiError(null);
    try {
      const relevant = retrieveRelevantKnowledgeForMessage(
        {
          title: `${aiGoal} ${aiAudience}`,
          coreMessage: aiAudience,
          targetAudience: aiAudience,
          tags: [],
          linkedKnowledgeIds: [],
        },
        knowledgeDocs,
        10
      );
      const snippets = (relevant.matchedDocs.length > 0
        ? relevant.matchedDocs
        : knowledgeDocs.slice(0, 4)
      ).map((d) => ({
        id: d.id,
        title: d.title,
        summary: d.summary,
        keyFacts: d.keyFacts.slice(0, 6),
      }));

      const generated = await suggestMessagesFromKnowledgeOnServer({
        goal: aiGoal,
        audienceHint: aiAudience.trim() || 'Khách hàng mục tiêu',
        count: Math.max(1, Math.min(8, aiCount)),
        brandVoice,
        knowledgeSnippets: snippets,
      });

      const validArcs = new Set<SuperAllocationPresetId>(
        SUPER_ALLOCATION_PRESETS.map((p) => p.id)
      );
      const docIds = snippets.map((s) => s.id);
      const now = Date.now();
      for (let i = 0; i < generated.length; i++) {
        const g = generated[i];
        const arc = validArcs.has(g.preferredArcPreset as SuperAllocationPresetId)
          ? (g.preferredArcPreset as SuperAllocationPresetId)
          : 'balanced_showcase';
        await onSaveMessage({
          id: generateId('smsg'),
          title: g.title,
          coreMessage: g.coreMessage,
          goal: aiGoal,
          targetAudience: g.targetAudience,
          cta: g.cta,
          titleLine1: g.titleLine1 || g.title,
          titleLine2: g.titleLine2 || g.cta,
          tags: Array.isArray(g.tags) ? g.tags : [],
          preferredArcPreset: arc,
          linkedKnowledgeIds: docIds,
          selectedForBatch: true,
          createdAt: now + i,
          updatedAt: now + i,
        });
      }
      onNotify?.(`Đã tạo & chọn sẵn ${generated.length} thông điệp từ Tri thức.`);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Lỗi khi gợi ý thông điệp AI.');
    } finally {
      setAiGenerating(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
      {/* Left: Message Editor + AI Generator */}
      <div className="xl:col-span-5 space-y-4">
        {/* AI Suggest from Knowledge */}
        <section className="rounded-xl bg-[#13161C] border border-[#D4A359]/30 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[#E4B872] flex items-center gap-1.5">
              <Wand2 className="w-4 h-4" />
              <span>Gợi ý Thông điệp từ Kho Tri thức (AI)</span>
            </h2>
            <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
              {knowledgeDocs.length} tài liệu
            </span>
          </div>

          {aiError && (
            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              {aiError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
            <select
              value={aiGoal}
              onChange={(e) => setAiGoal(e.target.value as SuperMessageGoal)}
              className="sm:col-span-5 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              {SUPER_MESSAGE_GOALS.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={aiAudience}
              onChange={(e) => setAiAudience(e.target.value)}
              placeholder="Khách hàng mục tiêu..."
              className="sm:col-span-5 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            />
            <input
              type="number"
              min={1}
              max={8}
              value={aiCount}
              onChange={(e) => setAiCount(Math.max(1, Math.min(8, Number(e.target.value) || 3)))}
              title="Số thông điệp cần tạo"
              className="sm:col-span-2 h-9 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] font-mono-tabular text-white"
            />
          </div>

          <button
            type="button"
            disabled={aiGenerating}
            onClick={() => void handleGenerateAiMessages()}
            className="w-full h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            {aiGenerating ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {aiGenerating ? 'Đang viết thông điệp chuẩn...' : `Tạo ${aiCount} thông điệp AI`}
            </span>
          </button>
        </section>

        {/* Manual Form */}
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
            <h3 className="text-sm font-bold text-[#F5F5F7]">
              {editingId ? 'Chỉnh sửa Thông điệp' : 'Tạo Thông điệp Thủ công'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                Tạo mới
              </button>
            )}
          </div>

          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">
              Tên ngắn / Tiêu đề chiến dịch *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="vd: Ván phủ phim 18mm tái sử dụng 10+ lần"
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">
              Thông điệp cốt lõi (Nội dung truyền tải) *
            </label>
            <textarea
              rows={3}
              value={coreMessage}
              onChange={(e) => setCoreMessage(e.target.value)}
              placeholder="Mô tả lợi ích chính, số liệu kiểm chứng để AI viết caption & khớp video..."
              className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Mục tiêu</label>
              <select
                value={goal}
                onChange={(e) => setGoal(e.target.value as SuperMessageGoal)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                {SUPER_MESSAGE_GOALS.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Cấu trúc 4 nhóm ưu tiên</label>
              <select
                value={preferredArcPreset}
                onChange={(e) =>
                  setPreferredArcPreset(e.target.value as SuperAllocationPresetId)
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              >
                {SUPER_ALLOCATION_PRESETS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Chữ trên video - Dòng 1
              </label>
              <input
                type="text"
                value={titleLine1}
                onChange={(e) => setTitleLine1(e.target.value)}
                placeholder="VÁN PHỦ PHIM 18MM"
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Chữ trên video - Dòng 2
              </label>
              <input
                type="text"
                value={titleLine2}
                onChange={(e) => setTitleLine2(e.target.value)}
                placeholder="ÉP NHIỆT CHUẨN XƯỞNG"
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Khách hàng mục tiêu</label>
              <input
                type="text"
                value={targetAudience}
                onChange={(e) => setTargetAudience(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Kêu gọi hành động (CTA)</label>
              <input
                type="text"
                value={cta}
                onChange={(e) => setCta(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] text-[#9CA3AF] mb-1">
              Từ khóa liên kết Tri thức (cách nhau dấu phẩy)
            </label>
            <input
              type="text"
              value={tagsStr}
              onChange={(e) => setTagsStr(e.target.value)}
              placeholder="vd: phu_phim, 18mm, chong_am"
              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
            />
          </div>

          {knowledgeDocs.length > 0 && (
            <div className="pt-1">
              <div className="text-[11px] text-[#9CA3AF] mb-1">
                Gắn tài liệu tri thức trực tiếp (không bắt buộc):
              </div>
              <div className="flex flex-wrap gap-1.5">
                {knowledgeDocs.map((doc) => {
                  const checked = linkedKnowledgeIds.includes(doc.id);
                  return (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() =>
                        setLinkedKnowledgeIds((prev) =>
                          checked ? prev.filter((id) => id !== doc.id) : [...prev, doc.id]
                        )
                      }
                      className={`h-7 px-2 rounded-md border text-[11px] cursor-pointer transition-colors ${
                        checked
                          ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                          : 'bg-[#0B0C0E] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                      }`}
                    >
                      {doc.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleSaveManual()}
            className="w-full h-9 px-3.5 rounded-lg bg-white/[0.1] hover:bg-white/[0.16] text-xs font-semibold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Plus className="w-3.5 h-3.5 text-[#E4B872]" />
            <span>{editingId ? 'Lưu cập nhật thông điệp' : 'Thêm vào Thư viện Thông điệp'}</span>
          </button>
        </section>
      </div>

      {/* Right: Message List with Batch Selection */}
      <div className="xl:col-span-7 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
          <div>
            <h2 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
              <MessageSquareText className="w-4 h-4 text-[#E4B872]" />
              <span>Danh sách Thông điệp Sản xuất ({messages.length})</span>
            </h2>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5">
              Mỗi thông điệp được tích chọn sẽ sinh ra 1 video trong Kế hoạch dựng hàng loạt. Đang chọn{' '}
              <span className="text-[#E4B872] font-mono-tabular font-semibold">
                {selectedBatchCount}
              </span>{' '}
              thông điệp.
            </p>
          </div>
          {messages.length > 0 && (
            <div className="flex items-center gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => void handleToggleSelectAll(true)}
                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#D1D5DB] cursor-pointer"
              >
                Chọn tất cả
              </button>
              <button
                type="button"
                onClick={() => void handleToggleSelectAll(false)}
                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-[#9CA3AF] cursor-pointer"
              >
                Bỏ chọn
              </button>
            </div>
          )}
        </div>

        {messages.length === 0 ? (
          <div className="py-12 text-center space-y-2">
            <MessageSquareText className="w-8 h-8 text-[#D4A359]/60 mx-auto" />
            <div className="text-sm font-semibold text-[#F5F5F7]">
              Chưa có thông điệp nào
            </div>
            <p className="text-xs text-[#9CA3AF] max-w-md mx-auto">
              Hãy dùng nút "Tạo thông điệp AI" từ Tri thức hoặc nhập thủ công ở cột bên trái để bắt đầu chiến dịch video.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[680px] overflow-y-auto pr-1">
            {messages.map((msg) => {
              const goalLabel =
                SUPER_MESSAGE_GOALS.find((g) => g.id === msg.goal)?.label || msg.goal;
              return (
                <div
                  key={msg.id}
                  className={`p-3 rounded-xl border transition-colors ${
                    msg.selectedForBatch
                      ? 'bg-[#171B24] border-[#D4A359]/50'
                      : 'bg-[#0B0C0E] border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    <button
                      type="button"
                      onClick={() =>
                        void onSaveMessage({
                          ...msg,
                          selectedForBatch: !msg.selectedForBatch,
                          updatedAt: Date.now(),
                        })
                      }
                      aria-label={
                        msg.selectedForBatch
                          ? `Bỏ chọn ${msg.title}`
                          : `Chọn ${msg.title} vào batch`
                      }
                      className="mt-0.5 text-[#E4B872] cursor-pointer shrink-0"
                    >
                      {msg.selectedForBatch ? (
                        <CheckSquare className="w-4 h-4" />
                      ) : (
                        <Square className="w-4 h-4 text-[#6B7280]" />
                      )}
                    </button>

                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-xs font-bold text-[#F5F5F7] truncate">
                          {msg.title}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => loadForEdit(msg)}
                            className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[11px] text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            <span>Sửa</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteMessage(msg.id)}
                            aria-label={`Xóa ${msg.title}`}
                            className="h-7 px-2 rounded bg-white/[0.05] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-[#D1D5DB] leading-relaxed">
                        {msg.coreMessage}
                      </p>

                      <div className="text-[11px] text-[#9CA3AF] flex flex-wrap items-center gap-x-2 gap-y-0.5 pt-1">
                        <span className="text-[#E4B872]">{goalLabel}</span>
                        <span>·</span>
                        <span>Title: {msg.titleLine1 || msg.title}</span>
                        {msg.cta && (
                          <>
                            <span>·</span>
                            <span className="truncate max-w-[260px]">CTA: {msg.cta}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
