import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getServerDataRootDir } from '../server-voice/serverStorage.ts';
import type {
  ContentArticleRecord,
  ContentAuditLogEntry,
  ContentPlanRecord,
  ContentRdDashboardState,
  ContentTopicProfile,
  DriveCategoryConnection,
  GeminiUsageStats,
  KnowledgeCategoryId,
  KnowledgeChunkRecord,
  KnowledgeFileRecord,
  KnowledgeSynthesisStore,
  PublicationRecord,
  ResearchBatchRecord,
  TopicVersionRecord,
} from '../src/content-rd/types.ts';

const DATA_DIR = path.resolve(getServerDataRootDir(), 'content-rd');
const LEGACY_STATE_FILE = path.resolve(DATA_DIR, 'state.json');
const ENTITIES_DIR = path.resolve(DATA_DIR, 'entities');
const CHUNKS_DIR = path.resolve(DATA_DIR, 'chunks');

const ENTITY_FILES = {
  connections: path.resolve(ENTITIES_DIR, 'connections.json'),
  documents: path.resolve(ENTITIES_DIR, 'documents.json'),
  profiles: path.resolve(ENTITIES_DIR, 'profiles.json'),
  researchBatches: path.resolve(ENTITIES_DIR, 'research-batches.json'),
  topicBank: path.resolve(ENTITIES_DIR, 'topic-bank.json'),
  topicVersions: path.resolve(ENTITIES_DIR, 'topic-versions.json'),
  contentPlans: path.resolve(ENTITIES_DIR, 'content-plans.json'),
  articles: path.resolve(ENTITIES_DIR, 'articles.json'),
  publications: path.resolve(ENTITIES_DIR, 'publications.json'),
  usageStats: path.resolve(ENTITIES_DIR, 'usage-stats.json'),
  meta: path.resolve(ENTITIES_DIR, 'meta.json'),
} as const;

let sessionCallsCounter = 0;

function ensureDirs(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(ENTITIES_DIR)) {
    fs.mkdirSync(ENTITIES_DIR, { recursive: true });
  }
  if (!fs.existsSync(CHUNKS_DIR)) {
    fs.mkdirSync(CHUNKS_DIR, { recursive: true });
  }
}

function atomicWriteJson(filePath: string, payload: unknown, compact = false): void {
  ensureDirs();
  const serialized = compact ? JSON.stringify(payload) : JSON.stringify(payload, null, 2);
  const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf8');
    fs.renameSync(tmpPath, filePath);
  } catch {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    fs.writeFileSync(filePath, serialized, 'utf8');
  }
}

function readJsonSafe<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getTodayDateKey(): string {
  return new Date().toISOString().slice(0, 10);
}

export function createEmptyUsageStats(): GeminiUsageStats {
  return {
    totalCalls: 0,
    sessionCalls: sessionCallsCounter,
    dailyDate: getTodayDateKey(),
    dailyCalls: 0,
    dailyInputTokens: 0,
    dailyOutputTokens: 0,
    dailyTotalTokens: 0,
    dailyCallLimit: 250,
    dailyTokenLimit: 1_500_000,
    lastModel: 'gemini-4-hydrogen',
    updatedAt: Date.now(),
  };
}

function createEmptyConnection(categoryId: KnowledgeCategoryId): DriveCategoryConnection {
  return {
    categoryId,
    folderId: '',
    folderName: '',
    folderUrl: '',
    status: 'disconnected',
    lastSyncedAt: null,
    lastAnalyzedAt: null,
    analysisStatus: 'idle',
    totalFiles: 0,
    processedSuccessCount: 0,
    errorCount: 0,
    removedCount: 0,
    knowledgeVersion: 0,
  };
}

export function createEmptyConnections(): Record<KnowledgeCategoryId, DriveCategoryConnection> {
  return {
    marketing_books: createEmptyConnection('marketing_books'),
    management_books: createEmptyConnection('management_books'),
    psychology_books: createEmptyConnection('psychology_books'),
    industry_knowledge: createEmptyConnection('industry_knowledge'),
    writing_style: createEmptyConnection('writing_style'),
    benchmark_articles: createEmptyConnection('benchmark_articles'),
  };
}

export function createEmptySynthesis(): KnowledgeSynthesisStore {
  return {
    bookProfiles: {},
    writingStyle: {
      voiceToneRules: [],
      argumentationRules: [],
      storytellingRules: [],
      rhythmRules: [],
      exampleRules: [],
      transitionAndClosingRules: [],
      antiPatternsToAvoid: [],
      updatedAt: 0,
    },
    benchmarkArticles: {
      openingTechniques: [],
      argumentDevelopment: [],
      exampleIntegration: [],
      counterArgumentStyle: [],
      paragraphTransitions: [],
      closingTechniques: [],
      depthAndTheoryPractice: [],
      updatedAt: 0,
    },
    industryKnowledge: {
      verifiedFacts: [],
      technicalTerms: [],
      specifications: [],
      applicableConditions: [],
      updatedAt: 0,
    },
  };
}

export function createEmptyDashboardState(): ContentRdDashboardState {
  return {
    connections: createEmptyConnections(),
    files: [],
    synthesis: createEmptySynthesis(),
    researchBatches: [],
    topics: [],
    topicVersions: [],
    contentPlans: [],
    articles: [],
    publicationRecords: [],
    usageStats: createEmptyUsageStats(),
    auditLogs: [],
    globalKnowledgeVersion: 1,
  };
}

function normalizeConnections(
  raw?: Partial<Record<KnowledgeCategoryId, Partial<DriveCategoryConnection>>>
): Record<KnowledgeCategoryId, DriveCategoryConnection> {
  const defaults = createEmptyConnections();
  return {
    marketing_books: { ...defaults.marketing_books, ...(raw?.marketing_books || {}) },
    management_books: { ...defaults.management_books, ...(raw?.management_books || {}) },
    psychology_books: { ...defaults.psychology_books, ...(raw?.psychology_books || {}) },
    industry_knowledge: { ...defaults.industry_knowledge, ...(raw?.industry_knowledge || {}) },
    writing_style: { ...defaults.writing_style, ...(raw?.writing_style || {}) },
    benchmark_articles: { ...defaults.benchmark_articles, ...(raw?.benchmark_articles || {}) },
  };
}

function normalizeSynthesis(raw?: Partial<KnowledgeSynthesisStore>): KnowledgeSynthesisStore {
  const defaults = createEmptySynthesis();
  return {
    bookProfiles: raw?.bookProfiles || {},
    writingStyle: { ...defaults.writingStyle, ...(raw?.writingStyle || {}) },
    benchmarkArticles: { ...defaults.benchmarkArticles, ...(raw?.benchmarkArticles || {}) },
    industryKnowledge: { ...defaults.industryKnowledge, ...(raw?.industryKnowledge || {}) },
  };
}

function normalizeUsageStats(raw?: Partial<GeminiUsageStats>): GeminiUsageStats {
  const defaults = createEmptyUsageStats();
  const today = getTodayDateKey();
  const merged: GeminiUsageStats = {
    ...defaults,
    ...(raw || {}),
    sessionCalls: sessionCallsCounter,
  };
  if (merged.dailyDate !== today) {
    merged.dailyDate = today;
    merged.dailyCalls = 0;
    merged.dailyInputTokens = 0;
    merged.dailyOutputTokens = 0;
    merged.dailyTotalTokens = 0;
  }
  return merged;
}

function normalizeTopic(t: ContentTopicProfile): ContentTopicProfile {
  return {
    ...t,
    categoryGroup: t.categoryGroup || 'marketing_books',
    coreQuestion: t.coreQuestion || '',
    supportingArguments: Array.isArray(t.supportingArguments) ? t.supportingArguments : [],
    examplesOrScenarios: Array.isArray(t.examplesOrScenarios) ? t.examplesOrScenarios : [],
    targetAudience: t.targetAudience || 'Chủ doanh nghiệp, quản lý & khách hàng B2B',
    communicationGoal: t.communicationGoal || 'Xây dựng tư duy & niềm tin chuyên môn',
    depthLevel: t.depthLevel || 'analytical',
    videoPotential: t.videoPotential || 'medium',
    priority: t.priority || 'medium',
    usageStatus:
      t.usageStatus ||
      (t.status === 'in_article' ? 'drafted' : 'unused'),
    duplicationLevel:
      t.duplicationLevel ||
      (t.duplicateWarning
        ? t.duplicateWarning.similarityScore >= 70
          ? 'high'
          : t.duplicateWarning.similarityScore >= 50
            ? 'medium'
            : 'low'
        : 'none'),
    version: typeof t.version === 'number' && t.version >= 1 ? t.version : 1,
  };
}

function migrateLegacyStateIfNeeded(): void {
  ensureDirs();
  if (fs.existsSync(ENTITY_FILES.meta)) return;

  if (fs.existsSync(LEGACY_STATE_FILE)) {
    const parsed = readJsonSafe<Partial<ContentRdDashboardState>>(LEGACY_STATE_FILE, {});
    const empty = createEmptyDashboardState();
    const migrated: ContentRdDashboardState = {
      connections: normalizeConnections(parsed.connections),
      files: Array.isArray(parsed.files) ? parsed.files : [],
      synthesis: normalizeSynthesis(parsed.synthesis),
      researchBatches: Array.isArray(parsed.researchBatches) ? parsed.researchBatches : [],
      topics: Array.isArray(parsed.topics) ? parsed.topics.map(normalizeTopic) : [],
      topicVersions: Array.isArray(parsed.topicVersions) ? parsed.topicVersions : [],
      contentPlans: Array.isArray(parsed.contentPlans) ? parsed.contentPlans : [],
      articles: Array.isArray(parsed.articles) ? parsed.articles : [],
      publicationRecords: Array.isArray(parsed.publicationRecords)
        ? parsed.publicationRecords
        : [],
      usageStats: normalizeUsageStats(parsed.usageStats),
      auditLogs: Array.isArray(parsed.auditLogs) ? parsed.auditLogs : empty.auditLogs,
      globalKnowledgeVersion:
        typeof parsed.globalKnowledgeVersion === 'number' && parsed.globalKnowledgeVersion >= 1
          ? parsed.globalKnowledgeVersion
          : 1,
    };
    saveContentRdState(migrated);
    return;
  }

  saveContentRdState(createEmptyDashboardState());
}

export function loadContentRdState(): ContentRdDashboardState {
  migrateLegacyStateIfNeeded();
  const defaults = createEmptyDashboardState();

  const connections = normalizeConnections(
    readJsonSafe<Partial<Record<KnowledgeCategoryId, Partial<DriveCategoryConnection>>>>(
      ENTITY_FILES.connections,
      {}
    )
  );
  const files = readJsonSafe<KnowledgeFileRecord[]>(ENTITY_FILES.documents, []);
  const synthesis = normalizeSynthesis(
    readJsonSafe<Partial<KnowledgeSynthesisStore>>(ENTITY_FILES.profiles, {})
  );
  const researchBatches = readJsonSafe<ResearchBatchRecord[]>(
    ENTITY_FILES.researchBatches,
    []
  );
  const rawTopics = readJsonSafe<ContentTopicProfile[]>(ENTITY_FILES.topicBank, []);
  const topicVersions = readJsonSafe<TopicVersionRecord[]>(ENTITY_FILES.topicVersions, []);
  const contentPlans = readJsonSafe<ContentPlanRecord[]>(ENTITY_FILES.contentPlans, []);
  const articles = readJsonSafe<ContentArticleRecord[]>(ENTITY_FILES.articles, []);
  const publicationRecords = readJsonSafe<PublicationRecord[]>(
    ENTITY_FILES.publications,
    []
  );
  const usageStats = normalizeUsageStats(
    readJsonSafe<Partial<GeminiUsageStats>>(ENTITY_FILES.usageStats, {})
  );
  const meta = readJsonSafe<{
    auditLogs?: ContentAuditLogEntry[];
    globalKnowledgeVersion?: number;
  }>(ENTITY_FILES.meta, {});

  return {
    connections,
    files: Array.isArray(files) ? files : [],
    synthesis,
    researchBatches: Array.isArray(researchBatches) ? researchBatches : [],
    topics: Array.isArray(rawTopics) ? rawTopics.map(normalizeTopic) : [],
    topicVersions: Array.isArray(topicVersions) ? topicVersions : [],
    contentPlans: Array.isArray(contentPlans) ? contentPlans : [],
    articles: Array.isArray(articles) ? articles : [],
    publicationRecords: Array.isArray(publicationRecords) ? publicationRecords : [],
    usageStats,
    auditLogs: Array.isArray(meta.auditLogs) ? meta.auditLogs : defaults.auditLogs,
    globalKnowledgeVersion:
      typeof meta.globalKnowledgeVersion === 'number' && meta.globalKnowledgeVersion >= 1
        ? meta.globalKnowledgeVersion
        : 1,
  };
}

export function saveContentRdState(state: ContentRdDashboardState): void {
  ensureDirs();
  const cappedLogs = (state.auditLogs || []).slice(0, 250);
  atomicWriteJson(ENTITY_FILES.connections, normalizeConnections(state.connections));
  atomicWriteJson(ENTITY_FILES.documents, state.files || [], true);
  atomicWriteJson(ENTITY_FILES.profiles, normalizeSynthesis(state.synthesis));
  atomicWriteJson(ENTITY_FILES.researchBatches, state.researchBatches || []);
  atomicWriteJson(ENTITY_FILES.topicBank, (state.topics || []).map(normalizeTopic));
  atomicWriteJson(ENTITY_FILES.topicVersions, state.topicVersions || []);
  atomicWriteJson(ENTITY_FILES.contentPlans, state.contentPlans || []);
  atomicWriteJson(ENTITY_FILES.articles, state.articles || []);
  atomicWriteJson(ENTITY_FILES.publications, state.publicationRecords || []);
  atomicWriteJson(ENTITY_FILES.usageStats, normalizeUsageStats(state.usageStats));
  atomicWriteJson(ENTITY_FILES.meta, {
    auditLogs: cappedLogs,
    globalKnowledgeVersion: state.globalKnowledgeVersion || 1,
  });
}

export function appendAuditLog(
  state: ContentRdDashboardState,
  action: string,
  detail: string
): ContentRdDashboardState {
  const entry: ContentAuditLogEntry = {
    id: `log_${crypto.randomUUID().slice(0, 10)}`,
    at: Date.now(),
    action,
    detail,
  };
  return {
    ...state,
    auditLogs: [entry, ...(state.auditLogs || [])].slice(0, 250),
  };
}

export function assertGeminiQuotaAvailable(): GeminiUsageStats {
  const state = loadContentRdState();
  const stats = normalizeUsageStats(state.usageStats);
  if (stats.dailyCallLimit > 0 && stats.dailyCalls >= stats.dailyCallLimit) {
    throw new Error(
      `Đã chạm ngưỡng an toàn số lượt gọi Gemini hôm nay (${stats.dailyCalls}/${stats.dailyCallLimit} lượt). Hãy tăng giới hạn hoặc đợi sang ngày mới để tránh tốn phí.`
    );
  }
  if (stats.dailyTokenLimit > 0 && stats.dailyTotalTokens >= stats.dailyTokenLimit) {
    throw new Error(
      `Đã chạm ngưỡng an toàn Token Gemini hôm nay (${stats.dailyTotalTokens.toLocaleString('vi-VN')}/${stats.dailyTokenLimit.toLocaleString('vi-VN')} tokens).`
    );
  }
  return stats;
}

export function recordGeminiUsageOnStore(params: {
  model: string;
  inputTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
  error?: string;
}): GeminiUsageStats {
  const state = loadContentRdState();
  const prev = normalizeUsageStats(state.usageStats);
  sessionCallsCounter += 1;

  const inTok = Math.max(0, Number(params.inputTokens) || 0);
  const outTok = Math.max(0, Number(params.outputTokens) || 0);
  const totTok = Math.max(inTok + outTok, Number(params.totalTokens) || 0);

  const next: GeminiUsageStats = {
    ...prev,
    totalCalls: prev.totalCalls + 1,
    sessionCalls: sessionCallsCounter,
    dailyCalls: prev.dailyCalls + 1,
    dailyInputTokens: prev.dailyInputTokens + inTok,
    dailyOutputTokens: prev.dailyOutputTokens + outTok,
    dailyTotalTokens: prev.dailyTotalTokens + totTok,
    lastModel: params.model || prev.lastModel,
    lastError: params.error,
    updatedAt: Date.now(),
  };

  atomicWriteJson(ENTITY_FILES.usageStats, next);
  return next;
}

export function updateGeminiQuotaLimits(limits: {
  dailyCallLimit?: number;
  dailyTokenLimit?: number;
}): GeminiUsageStats {
  const state = loadContentRdState();
  const prev = normalizeUsageStats(state.usageStats);
  const next: GeminiUsageStats = {
    ...prev,
    dailyCallLimit:
      typeof limits.dailyCallLimit === 'number' && limits.dailyCallLimit >= 10
        ? Math.min(10_000, Math.round(limits.dailyCallLimit))
        : prev.dailyCallLimit,
    dailyTokenLimit:
      typeof limits.dailyTokenLimit === 'number' && limits.dailyTokenLimit >= 50_000
        ? Math.min(50_000_000, Math.round(limits.dailyTokenLimit))
        : prev.dailyTokenLimit,
    updatedAt: Date.now(),
  };
  atomicWriteJson(ENTITY_FILES.usageStats, next);
  return next;
}

function getCategoryChunksPath(categoryId: KnowledgeCategoryId): string {
  const safeId = categoryId.replace(/[^a-z_]/g, '');
  const resolved = path.resolve(CHUNKS_DIR, `${safeId}.json`);
  if (!resolved.startsWith(CHUNKS_DIR + path.sep)) {
    throw new Error('Invalid category chunk path');
  }
  return resolved;
}

export function loadCategoryChunks(categoryId: KnowledgeCategoryId): KnowledgeChunkRecord[] {
  ensureDirs();
  const filePath = getCategoryChunksPath(categoryId);
  if (!fs.existsSync(filePath)) return [];
  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as KnowledgeChunkRecord[]) : [];
  } catch {
    return [];
  }
}

export function saveCategoryChunks(
  categoryId: KnowledgeCategoryId,
  chunks: KnowledgeChunkRecord[]
): void {
  const filePath = getCategoryChunksPath(categoryId);
  atomicWriteJson(filePath, chunks, true);
}

export function batchUpdateCategoryChunks(
  categoryId: KnowledgeCategoryId,
  params: {
    removeFileIds?: Iterable<string>;
    replaceByFileId?: Map<string, KnowledgeChunkRecord[]>;
  }
): void {
  const removeSet = new Set<string>(params.removeFileIds || []);
  const replaceMap = params.replaceByFileId || new Map<string, KnowledgeChunkRecord[]>();
  if (removeSet.size === 0 && replaceMap.size === 0) return;

  const existing = loadCategoryChunks(categoryId);
  const kept = existing.filter((c) => !removeSet.has(c.fileId) && !replaceMap.has(c.fileId));
  const appended: KnowledgeChunkRecord[] = [];
  for (const list of replaceMap.values()) {
    for (const chunk of list) {
      appended.push(chunk);
    }
  }
  if (kept.length === existing.length && appended.length === 0) return;
  saveCategoryChunks(categoryId, [...kept, ...appended]);
}

export function replaceFileChunks(
  categoryId: KnowledgeCategoryId,
  fileId: string,
  newChunks: KnowledgeChunkRecord[]
): void {
  const existing = loadCategoryChunks(categoryId).filter((c) => c.fileId !== fileId);
  saveCategoryChunks(categoryId, [...existing, ...newChunks]);
}

export function removeFileChunks(categoryId: KnowledgeCategoryId, fileId: string): void {
  const existing = loadCategoryChunks(categoryId);
  const filtered = existing.filter((c) => c.fileId !== fileId);
  if (filtered.length !== existing.length) {
    saveCategoryChunks(categoryId, filtered);
  }
}
