import type { SuperKnowledgeDoc } from '../super-editor/types';
import type {
  ArticlePlatformTarget,
  BridgedLocalKnowledgeSnippet,
  ContentArticleRecord,
  ContentDomainId,
  ContentPlanChannel,
  ContentPlanRecord,
  ContentRdDashboardState,
  ContentTopicProfile,
  DriveCategoryConnection,
  DriveCategoryScanStats,
  GeminiUsageStats,
  KnowledgeCategoryId,
  KnowledgeSearchHit,
  PublicationRecord,
  ResearchBatchRecord,
  ResearchDepthLevel,
  ResearchScopeMode,
} from './types';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Yêu cầu máy chủ thất bại (HTTP ${res.status}).`);
  }
  return data;
}

export function toBridgedLocalKnowledge(
  docs: SuperKnowledgeDoc[]
): BridgedLocalKnowledgeSnippet[] {
  return docs.map((d) => ({
    id: d.id,
    title: d.title,
    summary: d.summary,
    keyFacts: Array.isArray(d.keyFacts) ? d.keyFacts : [],
    keywords: Array.isArray(d.keywords) ? d.keywords : [],
    toneNotes: d.toneNotes || '',
    isWritingStyleGuide: Boolean(d.isWritingStyleGuide),
  }));
}

export async function fetchContentRdState(): Promise<ContentRdDashboardState> {
  const data = await requestJson<{ ok: boolean; state: ContentRdDashboardState }>(
    '/api/content-rd/state'
  );
  return data.state;
}

export async function connectCategoryDriveOnServer(
  categoryId: KnowledgeCategoryId,
  folderInput: string
): Promise<{ connection: DriveCategoryConnection; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/drive/connect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categoryId, folderInput }),
  });
}

export async function disconnectCategoryDriveOnServer(
  categoryId: KnowledgeCategoryId
): Promise<{ state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/drive/disconnect', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categoryId }),
  });
}

export interface CategoryScanReport {
  categoryId: KnowledgeCategoryId;
  connection: DriveCategoryConnection;
  stats: DriveCategoryScanStats;
  paused: boolean;
  inspectedCount: number;
  summary: string;
}

export interface CategorySyncReport {
  categoryId: KnowledgeCategoryId;
  connection: DriveCategoryConnection;
  added: number;
  updated: number;
  unchanged: number;
  removed: number;
  errors: number;
  scanUnreadableCount: number;
  paused?: boolean;
  summary: string;
}

export interface CategorySyncProgress {
  active: boolean;
  phase: 'scanning' | 'syncing' | 'saving' | 'done' | 'error';
  current: number;
  total: number;
  currentFileName?: string;
  message: string;
  startedAt: number;
}

export async function fetchCategorySyncProgress(
  categoryId: KnowledgeCategoryId
): Promise<CategorySyncProgress | null> {
  try {
    const data = await requestJson<{ ok: boolean; progress: CategorySyncProgress | null }>(
      `/api/content-rd/drive/sync-progress/${encodeURIComponent(categoryId)}`
    );
    return data.progress || null;
  } catch {
    return null;
  }
}

export interface BackgroundJobStartResponse {
  ok: boolean;
  started: boolean;
  alreadyRunning: boolean;
  progress: CategorySyncProgress;
}

export async function startScanCategoryDriveOnServer(
  categoryId: KnowledgeCategoryId,
  options?: { forceFull?: boolean; maxInspect?: number }
): Promise<BackgroundJobStartResponse> {
  return requestJson('/api/content-rd/drive/scan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      categoryId,
      forceFull: Boolean(options?.forceFull),
      maxInspect: options?.maxInspect,
      background: true,
    }),
  });
}

export async function pauseCategoryDriveTaskOnServer(
  categoryId: KnowledgeCategoryId
): Promise<{ ok: boolean }> {
  return requestJson('/api/content-rd/drive/pause', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categoryId }),
  });
}

export async function startSyncCategoryDriveOnServer(
  categoryId: KnowledgeCategoryId,
  forceFull = false
): Promise<BackgroundJobStartResponse> {
  return requestJson('/api/content-rd/drive/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categoryId, forceFull, background: true }),
  });
}

export async function analyzeKnowledgeCategoryOnClient(
  categoryId: KnowledgeCategoryId,
  options?: { fileId?: string; batchSize?: number; onlyUnanalyzed?: boolean }
): Promise<{
  message: string;
  analyzedCount: number;
  remainingCount: number;
  state: ContentRdDashboardState;
}> {
  return requestJson('/api/content-rd/knowledge/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      categoryId,
      fileId: options?.fileId,
      batchSize: options?.batchSize,
      onlyUnanalyzed: options?.onlyUnanalyzed,
    }),
  });
}

export interface KnowledgeAnalyzeProgress {
  active: boolean;
  phase: 'analyzing' | 'done' | 'paused' | 'error';
  current: number;
  total: number;
  analyzedCount: number;
  remainingCount: number;
  currentFileName?: string;
  message: string;
  startedAt: number;
}

export async function startBackgroundAnalyzeOnServer(
  categoryId: KnowledgeCategoryId,
  options?: { fileId?: string; batchSize?: number; onlyUnanalyzed?: boolean }
): Promise<{ ok: boolean; started: boolean; alreadyRunning: boolean; progress: KnowledgeAnalyzeProgress }> {
  return requestJson('/api/content-rd/knowledge/analyze-batch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      categoryId,
      fileId: options?.fileId,
      batchSize: options?.batchSize,
      onlyUnanalyzed: options?.onlyUnanalyzed,
    }),
  });
}

export async function fetchAnalyzeProgressOnServer(
  categoryId: KnowledgeCategoryId
): Promise<KnowledgeAnalyzeProgress | null> {
  try {
    const res = await requestJson<{ ok: boolean; progress: KnowledgeAnalyzeProgress | null }>(
      `/api/content-rd/knowledge/analyze-progress/${encodeURIComponent(categoryId)}`
    );
    return res.progress || null;
  } catch {
    return null;
  }
}

export async function pauseAnalyzeOnServer(categoryId: KnowledgeCategoryId): Promise<{ ok: boolean }> {
  return requestJson('/api/content-rd/knowledge/analyze-pause', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categoryId }),
  });
}

export interface KnowledgeOcrProgress {
  active: boolean;
  phase: 'running' | 'done' | 'paused' | 'error';
  current: number;
  total: number;
  succeeded: number;
  failed: number;
  currentFileName?: string;
  message: string;
  startedAt: number;
}

export async function startOcrQueueOnServer(
  categoryId: KnowledgeCategoryId,
  options?: { fileId?: string; maxFiles?: number }
): Promise<{ ok: boolean; started: boolean; alreadyRunning: boolean; progress: KnowledgeOcrProgress }> {
  return requestJson('/api/content-rd/knowledge/ocr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      categoryId,
      fileId: options?.fileId,
      maxFiles: options?.maxFiles,
    }),
  });
}

export async function fetchOcrProgressOnServer(
  categoryId: KnowledgeCategoryId
): Promise<KnowledgeOcrProgress | null> {
  try {
    const res = await requestJson<{ ok: boolean; progress: KnowledgeOcrProgress | null }>(
      `/api/content-rd/knowledge/ocr-progress/${encodeURIComponent(categoryId)}`
    );
    return res.progress || null;
  } catch {
    return null;
  }
}

export async function pauseOcrOnServer(categoryId: KnowledgeCategoryId): Promise<{ ok: boolean }> {
  return requestJson('/api/content-rd/knowledge/ocr-pause', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ categoryId }),
  });
}

export async function saveKnowledgeSynthesisOnServer(params: {
  categoryId: KnowledgeCategoryId;
  payload: unknown;
  markConfirmed?: boolean;
}): Promise<{ state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/knowledge/synthesis', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function searchKnowledgeLibraryOnClient(params: {
  query: string;
  categoryId?: KnowledgeCategoryId | 'all';
  limit?: number;
}): Promise<KnowledgeSearchHit[]> {
  const qs = new URLSearchParams({
    q: params.query,
    categoryId: params.categoryId || 'all',
    limit: String(params.limit || 35),
  });
  const res = await requestJson<{ ok: boolean; hits: KnowledgeSearchHit[] }>(
    `/api/content-rd/knowledge/search?${qs.toString()}`
  );
  return res.hits || [];
}

export async function researchTopicsOnClient(params: {
  mode: 'auto' | 'guided';
  domain: ContentDomainId;
  depth: ResearchDepthLevel;
  count: number;
  targetCategoryId?: KnowledgeCategoryId;
  userHint?: string;
  includeIndustryContext?: boolean;
  brandContext?: {
    brandName?: string;
    industry?: string;
    writingStyle?: string;
  };
  bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
  regenerateFromTopicId?: string;
}): Promise<{
  topics: ContentTopicProfile[];
  missingWarnings: string[];
  state: ContentRdDashboardState;
}> {
  return requestJson('/api/content-rd/topics/research', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function startResearchBatchOnServer(params: {
  scopeMode: ResearchScopeMode;
  targetCategoryId?: KnowledgeCategoryId;
  sourceTopicId?: string;
  domain: ContentDomainId;
  depth: ResearchDepthLevel;
  targetCount: number;
  chunkSize?: number;
  userHint?: string;
  includeIndustryContext?: boolean;
  brandContext?: {
    brandName?: string;
    industry?: string;
    writingStyle?: string;
  };
  bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
}): Promise<{ ok: boolean; batch: ResearchBatchRecord; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/batches/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function fetchResearchBatchProgress(
  batchId: string
): Promise<{
  ok: boolean;
  batch: ResearchBatchRecord | null;
  activeInMemory: boolean;
  warnings: string[];
}> {
  return requestJson(`/api/content-rd/batches/${encodeURIComponent(batchId)}/progress`);
}

export async function pauseResearchBatchOnServer(
  batchId: string
): Promise<{ ok: boolean; batch: ResearchBatchRecord; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/batches/${encodeURIComponent(batchId)}/pause`, {
    method: 'POST',
  });
}

export async function resumeResearchBatchOnServer(
  batchId: string,
  runtimeExtras?: {
    brandContext?: {
      brandName?: string;
      industry?: string;
      writingStyle?: string;
    };
    bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
  }
): Promise<{ ok: boolean; batch: ResearchBatchRecord; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/batches/${encodeURIComponent(batchId)}/resume`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(runtimeExtras || {}),
  });
}

export async function deleteResearchBatchOnServer(
  batchId: string
): Promise<{ ok: boolean; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/batches/${encodeURIComponent(batchId)}`, {
    method: 'DELETE',
  });
}

export async function updateTopicOnServer(
  topicId: string,
  patch: Partial<ContentTopicProfile> & { changeSummary?: string }
): Promise<{ topic: ContentTopicProfile; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/topics/${encodeURIComponent(topicId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function cloneTopicAngleOnServer(
  topicId: string,
  payload?: { title?: string; angle?: string }
): Promise<{ topic: ContentTopicProfile; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/topics/${encodeURIComponent(topicId)}/clone-angle`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload || {}),
  });
}

export async function bulkUpdateTopicsOnServer(
  topicIds: string[],
  action: 'approved' | 'archived' | 'rejected' | 'proposed' | 'delete'
): Promise<{ state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/topics/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topicIds, action }),
  });
}

export async function deleteTopicOnServer(
  topicId: string
): Promise<{ state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/topics/${encodeURIComponent(topicId)}`, {
    method: 'DELETE',
  });
}

export async function createContentPlansOnServer(params: {
  topicIds: string[];
  plannedDate: string;
  targetChannel: ContentPlanChannel;
  assignee?: string;
  notes?: string;
  staggerDays?: number;
}): Promise<{ plans: ContentPlanRecord[]; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/plans', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function bulkUpdateContentPlansOnServer(params: {
  planIds: string[];
  action: ContentPlanRecord['workflowStatus'] | 'delete' | 'update';
  targetChannel?: ContentPlanChannel;
  plannedDate?: string;
  assignee?: string;
}): Promise<{ state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/plans/bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function updateContentPlanOnServer(
  planId: string,
  patch: Partial<ContentPlanRecord>
): Promise<{ plan: ContentPlanRecord; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/plans/${encodeURIComponent(planId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function deleteContentPlanOnServer(
  planId: string
): Promise<{ state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/plans/${encodeURIComponent(planId)}`, {
    method: 'DELETE',
  });
}

export async function generateArticleFromTopicOnClient(params: {
  topicId: string;
  contentPlanId?: string;
  targetPlatforms: ArticlePlatformTarget[];
  includeIndustryFacts?: boolean;
  customInstruction?: string;
  brandContext?: {
    brandName?: string;
    industry?: string;
    writingStyle?: string;
  };
  bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
}): Promise<{ article: ContentArticleRecord; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/articles/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
}

export async function refineArticleOnClient(params: {
  articleId: string;
  target: 'master' | ArticlePlatformTarget;
  instruction: string;
}): Promise<{ article: ContentArticleRecord; state: ContentRdDashboardState }> {
  return requestJson(
    `/api/content-rd/articles/${encodeURIComponent(params.articleId)}/refine`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ target: params.target, instruction: params.instruction }),
    }
  );
}

export async function adaptArticleFormatsOnClient(params: {
  articleId: string;
  targetPlatforms: ArticlePlatformTarget[];
  customInstruction?: string;
}): Promise<{ article: ContentArticleRecord; state: ContentRdDashboardState }> {
  return requestJson(
    `/api/content-rd/articles/${encodeURIComponent(params.articleId)}/adapt`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetPlatforms: params.targetPlatforms,
        customInstruction: params.customInstruction,
      }),
    }
  );
}

export async function updateArticleOnServer(
  articleId: string,
  patch: Partial<ContentArticleRecord> & { revisionNote?: string }
): Promise<{ article: ContentArticleRecord; state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/articles/${encodeURIComponent(articleId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
}

export async function deleteArticleOnServer(
  articleId: string
): Promise<{ state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/articles/${encodeURIComponent(articleId)}`, {
    method: 'DELETE',
  });
}

export async function createPublicationRecordOnServer(
  payload: Partial<PublicationRecord>
): Promise<{ publication: PublicationRecord; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/publications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function deletePublicationRecordOnServer(
  pubId: string
): Promise<{ state: ContentRdDashboardState }> {
  return requestJson(`/api/content-rd/publications/${encodeURIComponent(pubId)}`, {
    method: 'DELETE',
  });
}

export async function updateGeminiQuotaLimitsOnServer(limits: {
  dailyCallLimit?: number;
  dailyTokenLimit?: number;
}): Promise<{ usageStats: GeminiUsageStats; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/usage/limits', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(limits),
  });
}

export async function mergeRestoredStateOnServer(
  restoredState: Partial<ContentRdDashboardState>
): Promise<{ ok: boolean; state: ContentRdDashboardState }> {
  return requestJson('/api/content-rd/state/merge', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(restoredState),
  });
}
