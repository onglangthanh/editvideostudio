import {
  type BridgedLocalKnowledgeSnippet,
  KNOWLEDGE_CATEGORIES,
  type KnowledgeCategoryId,
  type KnowledgeChunkRecord,
  type KnowledgeFileRecord,
  type KnowledgeSearchHit,
  type SourceKnowledgeCitation,
} from '../src/content-rd/types.ts';
import { loadCategoryChunks, loadContentRdState } from './contentStore.ts';

function normalizeVi(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function tokenize(input: string): string[] {
  return normalizeVi(input)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
}

export interface RetrievedCategoryContext {
  categoryId: KnowledgeCategoryId;
  hasDocuments: boolean;
  retrievalSucceeded: boolean;
  chunks: Array<KnowledgeChunkRecord & { score: number }>;
  citations: SourceKnowledgeCitation[];
  missingReason?: string;
}

export interface FullRagResearchContext {
  marketingBooks: RetrievedCategoryContext;
  managementBooks: RetrievedCategoryContext;
  psychologyBooks: RetrievedCategoryContext;
  writingStyle: RetrievedCategoryContext;
  benchmarkArticles: RetrievedCategoryContext;
  industryKnowledge: RetrievedCategoryContext;
  missingMandatoryCategories: KnowledgeCategoryId[];
  retrievalWarnings: string[];
  bridgedFacts: string[];
  bridgedStyleNotes: string[];
}

function scoreChunksForQuery(
  chunks: KnowledgeChunkRecord[],
  activeFileIds: Set<string>,
  queryTokens: string[],
  limit: number,
  diversityPerDoc = 3
): Array<KnowledgeChunkRecord & { score: number }> {
  const activeChunks = chunks.filter((c) => activeFileIds.has(c.fileId));
  if (activeChunks.length === 0) return [];

  const querySet = new Set(queryTokens);
  const scored = activeChunks.map((chunk) => {
    const chunkNorm = normalizeVi(`${chunk.docTitle} ${chunk.chapter || ''} ${chunk.text}`);
    let score = 1;
    for (const tok of querySet) {
      if (chunkNorm.includes(tok)) {
        score += 4;
      }
    }
    if (chunk.chapter) score += 0.5;
    if (chunk.text.length > 450) score += 0.5;
    return { ...chunk, score };
  });

  scored.sort((a, b) => b.score - a.score || a.chunkIndex - b.chunkIndex);

  const picked: Array<KnowledgeChunkRecord & { score: number }> = [];
  const docCounts = new Map<string, number>();

  for (const item of scored) {
    const count = docCounts.get(item.fileId) || 0;
    if (count >= diversityPerDoc) continue;
    picked.push(item);
    docCounts.set(item.fileId, count + 1);
    if (picked.length >= limit) break;
  }

  return picked;
}

function toCitation(
  chunk: KnowledgeChunkRecord,
  fileMap: Map<string, KnowledgeFileRecord>
): SourceKnowledgeCitation {
  const file = fileMap.get(chunk.fileId);
  const pageRange =
    chunk.pageStart && chunk.pageEnd
      ? chunk.pageStart === chunk.pageEnd
        ? `Trang ${chunk.pageStart}`
        : `Trang ${chunk.pageStart}-${chunk.pageEnd}`
      : undefined;
  return {
    excerpt: chunk.text.slice(0, 320),
    docTitle: file?.bookTitle || chunk.docTitle,
    author: file?.author || chunk.author,
    chapter: chunk.chapter,
    pageRange,
    categoryId: chunk.categoryId,
    fileId: chunk.fileId,
  };
}

export function retrieveKnowledgeForTask(params: {
  queryText: string;
  includeIndustryKnowledge: boolean;
  targetCategoryId?: KnowledgeCategoryId;
  bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
}): FullRagResearchContext {
  const state = loadContentRdState();
  const activeFiles = state.files.filter(
    (f) => !f.isRemovedFromDrive && f.processingStatus === 'processed'
  );
  const fileMap = new Map(activeFiles.map((f) => [f.id, f]));
  const queryTokens = tokenize(params.queryText);

  const bridged = Array.isArray(params.bridgedLocalDocs) ? params.bridgedLocalDocs : [];
  const bridgedStyleDocs = bridged.filter((b) => b.isWritingStyleGuide);
  const bridgedIndustryDocs = bridged.filter((b) => !b.isWritingStyleGuide);

  const retrieveCat = (
    categoryId: KnowledgeCategoryId,
    limit: number,
    diversityPerDoc: number,
    fallbackBridgedCount = 0
  ): RetrievedCategoryContext => {
    const catFiles = activeFiles.filter((f) => f.categoryId === categoryId);
    const activeIds = new Set(catFiles.map((f) => f.id));
    if (catFiles.length === 0) {
      return {
        categoryId,
        hasDocuments: fallbackBridgedCount > 0,
        retrievalSucceeded: fallbackBridgedCount > 0,
        chunks: [],
        citations: [],
        missingReason:
          fallbackBridgedCount > 0
            ? undefined
            : `Danh mục chưa có tài liệu Drive được đồng bộ và xử lý thành công.`,
      };
    }
    const allChunks = loadCategoryChunks(categoryId);
    const matched = scoreChunksForQuery(
      allChunks,
      activeIds,
      queryTokens,
      limit,
      diversityPerDoc
    );
    return {
      categoryId,
      hasDocuments: true,
      retrievalSucceeded: matched.length > 0,
      chunks: matched,
      citations: matched.map((c) => toCitation(c, fileMap)),
      missingReason:
        matched.length === 0
          ? 'Tài liệu trong danh mục không có đoạn văn bản đủ điều kiện truy xuất.'
          : undefined,
    };
  };

  const marketingBooks = retrieveCat(
    'marketing_books',
    params.targetCategoryId === 'marketing_books' ? 14 : 8,
    3
  );
  const managementBooks = retrieveCat(
    'management_books',
    params.targetCategoryId === 'management_books' ? 14 : 6,
    2
  );
  const psychologyBooks = retrieveCat(
    'psychology_books',
    params.targetCategoryId === 'psychology_books' ? 14 : 6,
    2
  );
  const writingStyle = retrieveCat('writing_style', 6, 3, bridgedStyleDocs.length);
  const benchmarkArticles = retrieveCat('benchmark_articles', 6, 2);
  const industryKnowledge = params.includeIndustryKnowledge
    ? retrieveCat('industry_knowledge', 6, 3, bridgedIndustryDocs.length)
    : {
        categoryId: 'industry_knowledge' as const,
        hasDocuments: activeFiles.some((f) => f.categoryId === 'industry_knowledge'),
        retrievalSucceeded: true,
        chunks: [],
        citations: [],
      };

  const missingMandatoryCategories: KnowledgeCategoryId[] = [];
  const retrievalWarnings: string[] = [];

  const anyBookReady =
    marketingBooks.retrievalSucceeded ||
    managementBooks.retrievalSucceeded ||
    psychologyBooks.retrievalSucceeded;

  if (!anyBookReady) {
    missingMandatoryCategories.push('marketing_books');
    retrievalWarnings.push(
      'Chưa có Sách tri thức (Marketing / Quản trị / Tâm lý) được đồng bộ & trích xuất văn bản — nền tảng lý thuyết đang thiếu.'
    );
  }
  if (!writingStyle.retrievalSucceeded && state.synthesis.writingStyle.voiceToneRules.length === 0) {
    missingMandatoryCategories.push('writing_style');
    retrievalWarnings.push(
      'Chưa có tài liệu Văn phong ưa thích — hệ thống đang dùng cấu hình văn phong mặc định của thương hiệu.'
    );
  }
  if (!benchmarkArticles.retrievalSucceeded) {
    missingMandatoryCategories.push('benchmark_articles');
    retrievalWarnings.push(
      'Chưa có Bài viết chuẩn mực để tham khảo cấu trúc triển khai và phản biện.'
    );
  }

  const bridgedFacts = params.includeIndustryKnowledge
    ? bridgedIndustryDocs
        .slice(0, 4)
        .flatMap((d) => d.keyFacts.slice(0, 4).map((f) => `[${d.title}] ${f}`))
    : [];
  const bridgedStyleNotes = bridgedStyleDocs
    .slice(0, 3)
    .map((d) => `[${d.title}] ${d.toneNotes || d.summary}`);

  return {
    marketingBooks,
    managementBooks,
    psychologyBooks,
    writingStyle,
    benchmarkArticles,
    industryKnowledge,
    missingMandatoryCategories,
    retrievalWarnings,
    bridgedFacts,
    bridgedStyleNotes,
  };
}

export function searchKnowledgeLibraryOnServer(params: {
  query: string;
  categoryId?: KnowledgeCategoryId | 'all';
  limit?: number;
}): KnowledgeSearchHit[] {
  const q = params.query.trim();
  if (!q) return [];
  const limit = Math.max(5, Math.min(80, Number(params.limit) || 35));
  const queryTokens = tokenize(q);
  const queryNorm = normalizeVi(q);
  const state = loadContentRdState();

  const targetCats: KnowledgeCategoryId[] =
    params.categoryId && params.categoryId !== 'all'
      ? [params.categoryId]
      : KNOWLEDGE_CATEGORIES.map((c) => c.id);

  const hits: KnowledgeSearchHit[] = [];
  const fileMap = new Map(state.files.map((f) => [f.id, f]));

  // 1. Search Book Knowledge Profiles
  for (const bp of Object.values(state.synthesis.bookProfiles)) {
    const file = fileMap.get(bp.fileId);
    const catId = bp.categoryId || file?.categoryId || 'marketing_books';
    if (!targetCats.includes(catId)) continue;

    const hay = normalizeVi(
      [
        bp.bookTitle,
        bp.author,
        ...(bp.schoolsOfThought || []),
        ...bp.mainThemes,
        ...bp.conceptsAndModels,
        ...bp.coreArguments,
        ...bp.practicalApplications,
      ].join(' ')
    );

    let score = hay.includes(queryNorm) ? 12 : 0;
    for (const tok of queryTokens) {
      if (hay.includes(tok)) score += 3;
    }
    if (score > 0) {
      const matchedLine =
        [
          ...bp.conceptsAndModels,
          ...bp.coreArguments,
          ...bp.practicalApplications,
          ...bp.mainThemes,
        ].find((line) => queryTokens.some((tok) => normalizeVi(line).includes(tok))) ||
        bp.coreArguments[0] ||
        bp.mainThemes[0] ||
        '';
      hits.push({
        id: `hit_bp_${bp.fileId}`,
        kind: 'book_profile',
        categoryId: catId,
        docTitle: bp.bookTitle,
        author: bp.author,
        fileId: bp.fileId,
        excerpt: matchedLine,
        score,
      });
    }
  }

  // 2. Search Chunks across selected categories
  const activeFiles = state.files.filter(
    (f) => !f.isRemovedFromDrive && f.processingStatus === 'processed'
  );
  for (const catId of targetCats) {
    const catActiveIds = new Set(
      activeFiles.filter((f) => f.categoryId === catId).map((f) => f.id)
    );
    if (catActiveIds.size === 0) continue;
    const chunks = loadCategoryChunks(catId);
    for (const chunk of chunks) {
      if (!catActiveIds.has(chunk.fileId)) continue;
      const chunkNorm = normalizeVi(`${chunk.docTitle} ${chunk.chapter || ''} ${chunk.text}`);
      let score = chunkNorm.includes(queryNorm) ? 10 : 0;
      for (const tok of queryTokens) {
        if (chunkNorm.includes(tok)) score += 2.5;
      }
      if (score >= 5) {
        const file = fileMap.get(chunk.fileId);
        const pageRange =
          chunk.pageStart && chunk.pageEnd
            ? chunk.pageStart === chunk.pageEnd
              ? `Trang ${chunk.pageStart}`
              : `Trang ${chunk.pageStart}-${chunk.pageEnd}`
            : undefined;
        hits.push({
          id: `hit_chunk_${chunk.id}`,
          kind: 'chunk',
          categoryId: catId,
          docTitle: file?.bookTitle || chunk.docTitle,
          author: file?.author || chunk.author,
          chapter: chunk.chapter,
          pageRange,
          fileId: chunk.fileId,
          excerpt: chunk.text.slice(0, 360),
          score,
        });
      }
    }
  }

  hits.sort((a, b) => b.score - a.score);
  return hits.slice(0, limit);
}
