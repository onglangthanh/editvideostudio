import React, { useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FileText,
  Globe,
  Loader2,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { generateId } from '../utils/timecode';
import {
  SuperEditorServerStatus,
  fileToBase64,
  ingestKnowledgeSourceOnServer,
} from './superApiClient';
import {
  SuperBrandVoiceConfig,
  SuperKnowledgeDoc,
  SuperKnowledgeSourceType,
} from './types';

interface SuperKnowledgePanelProps {
  docs: SuperKnowledgeDoc[];
  brandVoice: SuperBrandVoiceConfig;
  serverStatus: SuperEditorServerStatus | null;
  onSaveDoc: (doc: SuperKnowledgeDoc) => Promise<void>;
  onDeleteDoc: (id: string) => Promise<void>;
  onSaveBrandVoice: (voice: SuperBrandVoiceConfig) => Promise<void>;
  onNotify?: (msg: string) => void;
}

export const SuperKnowledgePanel: React.FC<SuperKnowledgePanelProps> = ({
  docs,
  brandVoice,
  serverStatus,
  onSaveDoc,
  onDeleteDoc,
  onSaveBrandVoice,
  onNotify,
}) => {
  const docFileInputRef = useRef<HTMLInputElement>(null);

  const [voiceDraft, setVoiceDraft] = useState<SuperBrandVoiceConfig>(brandVoice);
  const [toneKeywordsStr, setToneKeywordsStr] = useState(brandVoice.toneKeywords.join(', '));
  const [vocabStr, setVocabStr] = useState(brandVoice.preferredVocabulary.join(', '));
  const [forbiddenStr, setForbiddenStr] = useState(brandVoice.forbiddenClaims.join('\n'));
  const [ctaStr, setCtaStr] = useState(brandVoice.ctaTemplates.join('\n'));
  const [savingVoice, setSavingVoice] = useState(false);

  // Ingest state
  const [ingestMode, setIngestMode] = useState<'file' | 'url' | 'manual'>('file');
  const [titleDraft, setTitleDraft] = useState('');
  const [urlDraft, setUrlDraft] = useState('');
  const [manualTextDraft, setManualTextDraft] = useState('');
  const [isStyleGuideDraft, setIsStyleGuideDraft] = useState(false);
  const [ingesting, setIngesting] = useState(false);
  const [ingestError, setIngestError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const handleSaveVoice = async () => {
    setSavingVoice(true);
    try {
      const next: SuperBrandVoiceConfig = {
        ...voiceDraft,
        toneKeywords: toneKeywordsStr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        preferredVocabulary: vocabStr
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        forbiddenClaims: forbiddenStr
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        ctaTemplates: ctaStr
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        updatedAt: Date.now(),
      };
      await onSaveBrandVoice(next);
      onNotify?.('Đã lưu quy chuẩn Văn phong Thương hiệu (Brand Voice).');
    } finally {
      setSavingVoice(false);
    }
  };

  const commitKnowledgeResult = async (params: {
    sourceType: SuperKnowledgeSourceType;
    sourceName: string;
    sourceUrl?: string;
    isWritingStyleGuide: boolean;
    res: Awaited<ReturnType<typeof ingestKnowledgeSourceOnServer>>;
  }) => {
    const now = Date.now();
    const doc: SuperKnowledgeDoc = {
      id: generateId('skd'),
      title: params.res.title,
      sourceType: params.sourceType,
      sourceName: params.sourceName,
      sourceUrl: params.sourceUrl,
      summary: params.res.summary,
      keyFacts: params.res.keyFacts,
      keywords: params.res.keywords,
      toneNotes: params.res.toneNotes,
      rawExcerpt: params.res.rawExcerpt,
      isWritingStyleGuide: params.isWritingStyleGuide,
      createdAt: now,
      updatedAt: now,
    };
    await onSaveDoc(doc);
    onNotify?.(`Đã phân tích & lưu tài liệu "${doc.title}" (${doc.keyFacts.length} luận điểm).`);
  };

  const handleUploadDocFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    let mode: 'text' | 'docx' | 'pdf' = 'text';
    let sourceType: SuperKnowledgeSourceType = 'txt';

    if (lower.endsWith('.pdf')) {
      mode = 'pdf';
      sourceType = 'pdf';
    } else if (lower.endsWith('.docx')) {
      mode = 'docx';
      sourceType = 'docx';
    } else if (lower.endsWith('.txt') || lower.endsWith('.md') || lower.endsWith('.csv')) {
      mode = 'text';
      sourceType = 'txt';
    } else {
      setIngestError('Chỉ hỗ trợ tệp TXT, MD, CSV, DOCX hoặc PDF.');
      return;
    }

    setIngesting(true);
    setIngestError(null);
    try {
      const payload =
        mode === 'text'
          ? {
              mode,
              title: titleDraft.trim() || undefined,
              fileName: file.name,
              rawText: await file.text(),
              isWritingStyleGuide: isStyleGuideDraft,
            }
          : {
              mode,
              title: titleDraft.trim() || undefined,
              fileName: file.name,
              contentBase64: await fileToBase64(file),
              isWritingStyleGuide: isStyleGuideDraft,
            };

      const res = await ingestKnowledgeSourceOnServer(payload);
      await commitKnowledgeResult({
        sourceType,
        sourceName: file.name,
        isWritingStyleGuide: isStyleGuideDraft,
        res,
      });
      setTitleDraft('');
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Không thể đọc tệp tài liệu.');
    } finally {
      setIngesting(false);
    }
  };

  const handleIngestUrl = async () => {
    const url = urlDraft.trim();
    if (!url) return;
    setIngesting(true);
    setIngestError(null);
    try {
      const res = await ingestKnowledgeSourceOnServer({
        mode: 'url',
        url,
        title: titleDraft.trim() || undefined,
        isWritingStyleGuide: isStyleGuideDraft,
      });
      await commitKnowledgeResult({
        sourceType: 'url',
        sourceName: url,
        sourceUrl: res.sourceUrl || url,
        isWritingStyleGuide: isStyleGuideDraft,
        res,
      });
      setUrlDraft('');
      setTitleDraft('');
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Không thể tải & đọc URL.');
    } finally {
      setIngesting(false);
    }
  };

  const handleIngestManual = async () => {
    const rawText = manualTextDraft.trim();
    if (!rawText) return;
    setIngesting(true);
    setIngestError(null);
    try {
      const res = await ingestKnowledgeSourceOnServer({
        mode: 'text',
        title: titleDraft.trim() || undefined,
        rawText,
        isWritingStyleGuide: isStyleGuideDraft,
      });
      await commitKnowledgeResult({
        sourceType: 'manual',
        sourceName: 'Nhập trực tiếp',
        isWritingStyleGuide: isStyleGuideDraft,
        res,
      });
      setManualTextDraft('');
      setTitleDraft('');
    } catch (err) {
      setIngestError(err instanceof Error ? err.message : 'Không thể xử lý nội dung.');
    } finally {
      setIngesting(false);
    }
  };

  const filteredDocs = docs.filter((d) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      d.title.toLowerCase().includes(q) ||
      d.summary.toLowerCase().includes(q) ||
      d.keyFacts.some((f) => f.toLowerCase().includes(q)) ||
      d.keywords.some((k) => k.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-4">
      {serverStatus && !serverStatus.geminiConfigured && (
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            Chưa cấu hình <span className="font-mono font-semibold">GEMINI_API_KEY</span> trong{' '}
            <span className="font-semibold">Settings &gt; Secrets</span> của ứng dụng. Cần biến này ở máy chủ để đọc tài liệu PDF/DOCX/URL và viết nội dung AI.
          </div>
        </div>
      )}

      <div className="p-3 rounded-xl bg-[#13161C] border border-[#D4A359]/30 flex items-start gap-2.5 text-xs text-[#D1D5DB]">
        <BookOpen className="w-4 h-4 text-[#E4B872] shrink-0 mt-0.5" />
        <div>
          Tài liệu và Văn phong tại đây được đồng bộ liên thông với{' '}
          <span className="text-[#E4B872] font-semibold">3. Trung tâm Nội dung</span> (kết hợp cùng Thư viện Google Drive 4 danh mục Sách Marketing, Văn phong, Bài chuẩn, Kiến thức ngành).
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Knowledge Ingestion + List */}
        <div className="xl:col-span-7 space-y-4">
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-[#E4B872]" />
                  <span>Nạp Tri thức Sản phẩm & Văn phong</span>
                </h2>
                <p className="text-[11px] text-[#9CA3AF] mt-0.5">
                  AI trích xuất thông số thật và quy chuẩn câu chữ, chỉ truy xuất phần liên quan khi tạo thông điệp hoặc bài đăng.
                </p>
              </div>
              <div className="flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] text-xs">
                {(
                  [
                    { id: 'file', label: 'Tệp TXT/DOCX/PDF' },
                    { id: 'url', label: 'Website URL' },
                    { id: 'manual', label: 'Dán văn bản' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      setIngestMode(m.id);
                      setIngestError(null);
                    }}
                    className={`h-7 px-2.5 rounded-md font-medium cursor-pointer whitespace-nowrap transition-colors ${
                      ingestMode === m.id
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                        : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {ingestError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                {ingestError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                placeholder="Tiêu đề tài liệu (không bắt buộc, AI tự đặt nếu trống)"
                className="sm:col-span-8 h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
              />
              <label className="sm:col-span-4 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={isStyleGuideDraft}
                  onChange={(e) => setIsStyleGuideDraft(e.target.checked)}
                  className="accent-[#D4A359]"
                />
                <span>Là tài liệu văn phong</span>
              </label>
            </div>

            {ingestMode === 'file' && (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-[#0B0C0E] border border-dashed border-white/[0.15]">
                <div className="text-xs text-[#9CA3AF]">
                  Hỗ trợ tệp <span className="text-[#F5F5F7]">.txt, .md, .docx, .pdf</span> (tối đa 15MB).
                </div>
                <button
                  type="button"
                  disabled={ingesting}
                  onClick={() => docFileInputRef.current?.click()}
                  className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {ingesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  <span>{ingesting ? 'Đang trích xuất AI...' : 'Chọn file & Phân tích'}</span>
                </button>
                <input
                  ref={docFileInputRef}
                  type="file"
                  accept=".txt,.md,.csv,.docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                  onChange={handleUploadDocFile}
                  className="hidden"
                />
              </div>
            )}

            {ingestMode === 'url' && (
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Globe className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={urlDraft}
                    onChange={(e) => setUrlDraft(e.target.value)}
                    placeholder="https://thienlinh.vn/san-pham/..."
                    className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  />
                </div>
                <button
                  type="button"
                  disabled={ingesting || !urlDraft.trim()}
                  onClick={() => void handleIngestUrl()}
                  className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {ingesting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>Đọc từ URL</span>
                </button>
              </div>
            )}

            {ingestMode === 'manual' && (
              <div className="space-y-2">
                <textarea
                  rows={4}
                  value={manualTextDraft}
                  onChange={(e) => setManualTextDraft(e.target.value)}
                  placeholder="Dán thông số sản phẩm, bảng giá, quy trình kiểm định QC, hoặc bài viết mẫu..."
                  className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white resize-y"
                />
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={ingesting || !manualTextDraft.trim()}
                    onClick={() => void handleIngestManual()}
                    className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {ingesting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    <span>Phân tích & Lưu tri thức</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          {/* Saved Knowledge Cards */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#F5F5F7]">
                Kho Tài liệu Đã Lưu ({docs.length})
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm trong tri thức..."
                  className="h-8 w-52 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                />
              </div>
            </div>

            {filteredDocs.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9CA3AF]">
                Chưa có tài liệu tri thức nào. Hãy tải tệp thông số hoặc URL để AI dùng làm căn cứ viết bài thật.
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                {filteredDocs.map((doc) => (
                  <article
                    key={doc.id}
                    className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#F5F5F7] truncate">
                          {doc.title}
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] font-mono-tabular mt-0.5">
                          {doc.sourceType.toUpperCase()} · {doc.keyFacts.length} luận điểm
                          {doc.isWritingStyleGuide ? ' · Chuẩn văn phong' : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteDoc(doc.id)}
                        aria-label={`Xóa ${doc.title}`}
                        className="p-1 text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-xs text-[#D1D5DB] leading-relaxed">{doc.summary}</p>
                    {doc.keyFacts.length > 0 && (
                      <ul className="space-y-1 pt-1 border-t border-white/[0.06]">
                        {doc.keyFacts.slice(0, 5).map((f, idx) => (
                          <li
                            key={idx}
                            className="text-[11px] text-[#9CA3AF] flex items-start gap-1.5"
                          >
                            <CheckCircle2 className="w-3 h-3 text-[#E4B872] shrink-0 mt-0.5" />
                            <span>{f}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right: Persistent Brand Voice */}
        <aside className="xl:col-span-5 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
            <div>
              <h2 className="text-sm font-bold text-[#E4B872]">
                Chuẩn Văn Phong Thương Hiệu
              </h2>
              <p className="text-[11px] text-[#9CA3AF]">
                Áp dụng xuyên suốt cho gợi ý thông điệp & bài đăng đa nền tảng.
              </p>
            </div>
            <button
              type="button"
              disabled={savingVoice}
              onClick={() => void handleSaveVoice()}
              className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingVoice ? 'Đang lưu...' : 'Lưu văn phong'}</span>
            </button>
          </div>

          <div className="space-y-2.5 text-xs">
            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Tên thương hiệu</label>
              <input
                type="text"
                value={voiceDraft.brandName}
                onChange={(e) =>
                  setVoiceDraft((p) => ({ ...p, brandName: e.target.value }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Lĩnh vực hoạt động</label>
              <input
                type="text"
                value={voiceDraft.industry}
                onChange={(e) =>
                  setVoiceDraft((p) => ({ ...p, industry: e.target.value }))
                }
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">Phong cách viết</label>
              <textarea
                rows={3}
                value={voiceDraft.writingStyle}
                onChange={(e) =>
                  setVoiceDraft((p) => ({ ...p, writingStyle: e.target.value }))
                }
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Từ khóa giọng điệu (cách nhau dấu phẩy)
              </label>
              <input
                type="text"
                value={toneKeywordsStr}
                onChange={(e) => setToneKeywordsStr(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Thuật ngữ ưu tiên (cách nhau dấu phẩy)
              </label>
              <input
                type="text"
                value={vocabStr}
                onChange={(e) => setVocabStr(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Giới hạn / Điều cấm kỵ (mỗi dòng 1 quy tắc)
              </label>
              <textarea
                rows={3}
                value={forbiddenStr}
                onChange={(e) => setForbiddenStr(e.target.value)}
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>

            <div>
              <label className="block text-[11px] text-[#9CA3AF] mb-1">
                Mẫu CTA chuẩn (mỗi dòng 1 mẫu)
              </label>
              <textarea
                rows={2}
                value={ctaStr}
                onChange={(e) => setCtaStr(e.target.value)}
                className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
};
