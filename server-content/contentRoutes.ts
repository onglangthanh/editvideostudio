import crypto from 'crypto';
import express, { type Request, type Response } from 'express';
import {
  type ArticlePlatformTarget,
  type BookKnowledgeProfile,
  type BridgedLocalKnowledgeSnippet,
  type ContentArticleRecord,
  type ContentDomainId,
  type ContentPlanChannel,
  type ContentPlanRecord,
  type ContentPlanWorkflowStatus,
  type ContentRdDashboardState,
  type ContentTopicProfile,
  type EditableKnowledgeRule,
  isBookKnowledgeCategory,
  type KnowledgeCategoryId,
  type KnowledgeSynthesisStore,
  type PublicationRecord,
  type ResearchDepthLevel,
  type ResearchScopeMode,
  type TopicVersionRecord,
} from '../src/content-rd/types.ts';
import {
  adaptArticleFormatsOnServer,
  analyzeKnowledgeCategoryOnServer,
  detectTopicDuplication,
  generateArticleFromTopicOnServer,
  getKnowledgeAnalyzeProgress,
  getKnowledgeOcrProgress,
  getTopicResearchBatchProgress,
  pauseBackgroundAnalyzeCategory,
  pauseBackgroundOcr,
  pauseTopicResearchBatchOnServer,
  refineArticleOnServer,
  researchTopicsOnServer,
  resumeTopicResearchBatchOnServer,
  startBackgroundAnalyzeCategory,
  startBackgroundOcrQueue,
  startTopicResearchBatchOnServer,
} from './contentAiEngine.ts';
import {
  appendAuditLog,
  loadContentRdState,
  saveContentRdState,
  updateGeminiQuotaLimits,
} from './contentStore.ts';
import {
  connectCategoryDriveFolder,
  disconnectCategoryDriveFolder,
  getCategorySyncProgress,
  requestPauseCategoryTask,
  scanAndClassifyCategoryDriveFolder,
  startBackgroundScanCategory,
  startBackgroundSyncCategory,
  syncCategoryDriveFolder,
} from './driveSyncService.ts';
import { searchKnowledgeLibraryOnServer } from './ragRetriever.ts';

const VALID_CATEGORIES = new Set<KnowledgeCategoryId>([
  'marketing_books',
  'management_books',
  'psychology_books',
  'industry_knowledge',
  'writing_style',
  'benchmark_articles',
]);

function parseCategory(raw: unknown): KnowledgeCategoryId | null {
  if (typeof raw === 'string' && VALID_CATEGORIES.has(raw as KnowledgeCategoryId)) {
    return raw as KnowledgeCategoryId;
  }
  return null;
}

function sendError(res: Response, err: unknown, fallback: string) {
  const msg = err instanceof Error ? err.message : fallback;
  const lower = msg.toLowerCase();
  const status =
    lower.includes('gemini_api_key') || lower.includes('google_drive_api_key')
      ? 503
      : lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('ngưỡng an toàn')
        ? 429
        : 400;
  res.status(status).json({ error: msg });
}

function computeIsoWeekLabel(dateStr: string): { weekLabel: string; monthLabel: string } {
  const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  const year = validDate.getFullYear();
  const month = String(validDate.getMonth() + 1).padStart(2, '0');
  const startOfYear = new Date(year, 0, 1);
  const days = Math.floor((validDate.getTime() - startOfYear.getTime()) / (24 * 60 * 60 * 1000));
  const weekNum = Math.max(1, Math.ceil((days + startOfYear.getDay() + 1) / 7));
  return {
    weekLabel: `${year}-W${String(weekNum).padStart(2, '0')}`,
    monthLabel: `${year}-${month}`,
  };
}

function addDaysIso(baseDateStr: string, offsetDays: number): string {
  const d = baseDateStr ? new Date(`${baseDateStr}T00:00:00`) : new Date();
  const validDate = Number.isNaN(d.getTime()) ? new Date() : d;
  if (offsetDays) {
    validDate.setDate(validDate.getDate() + offsetDays);
  }
  const y = validDate.getFullYear();
  const m = String(validDate.getMonth() + 1).padStart(2, '0');
  const day = String(validDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function registerContentRdRoutes(app: express.Express): void {
  const jsonParser = express.json({ limit: '4mb' });
  const mergeParser = express.json({ limit: '16mb' });

  app.get('/api/content-rd/state', (_req: Request, res: Response) => {
    const state = loadContentRdState();
    res.json({ ok: true, state });
  });

  app.post('/api/content-rd/state/merge', mergeParser, (req: Request, res: Response) => {
    try {
      const incoming = (req.body || {}) as Partial<ContentRdDashboardState>;
      const current = loadContentRdState();

      const mergeById = <T extends { id: string }>(local: T[], remote?: T[]): T[] => {
        if (!Array.isArray(remote)) return local;
        const map = new Map<string, T>();
        for (const item of local) {
          if (item?.id) map.set(item.id, item);
        }
        for (const item of remote) {
          if (item?.id) map.set(item.id, item);
        }
        return Array.from(map.values());
      };

      const mergeRules = (
        local: EditableKnowledgeRule[],
        remote?: EditableKnowledgeRule[]
      ): EditableKnowledgeRule[] =>
        Array.isArray(remote) ? mergeById(local || [], remote) : local || [];

      const nextConnections = { ...current.connections };
      if (incoming.connections) {
        for (const catKey of VALID_CATEGORIES) {
          const incConn = incoming.connections[catKey];
          const curConn = nextConnections[catKey];
          if (!incConn) continue;
          if (
            curConn.status === 'disconnected' ||
            (incConn.status === 'connected' &&
              (incConn.lastSyncedAt || 0) >= (curConn.lastSyncedAt || 0))
          ) {
            nextConnections[catKey] = { ...curConn, ...incConn };
          }
        }
      }

      const incomingSynth = incoming.synthesis;
      const mergedSynthesis: KnowledgeSynthesisStore = {
        bookProfiles: {
          ...(current.synthesis.bookProfiles || {}),
          ...(incomingSynth?.bookProfiles || {}),
        },
        writingStyle: {
          voiceToneRules: mergeRules(
            current.synthesis.writingStyle.voiceToneRules,
            incomingSynth?.writingStyle?.voiceToneRules
          ),
          argumentationRules: mergeRules(
            current.synthesis.writingStyle.argumentationRules,
            incomingSynth?.writingStyle?.argumentationRules
          ),
          storytellingRules: mergeRules(
            current.synthesis.writingStyle.storytellingRules,
            incomingSynth?.writingStyle?.storytellingRules
          ),
          rhythmRules: mergeRules(
            current.synthesis.writingStyle.rhythmRules,
            incomingSynth?.writingStyle?.rhythmRules
          ),
          exampleRules: mergeRules(
            current.synthesis.writingStyle.exampleRules,
            incomingSynth?.writingStyle?.exampleRules
          ),
          transitionAndClosingRules: mergeRules(
            current.synthesis.writingStyle.transitionAndClosingRules,
            incomingSynth?.writingStyle?.transitionAndClosingRules
          ),
          antiPatternsToAvoid: mergeRules(
            current.synthesis.writingStyle.antiPatternsToAvoid,
            incomingSynth?.writingStyle?.antiPatternsToAvoid
          ),
          updatedAt: Math.max(
            current.synthesis.writingStyle.updatedAt || 0,
            incomingSynth?.writingStyle?.updatedAt || 0
          ),
        },
        benchmarkArticles: {
          openingTechniques: mergeRules(
            current.synthesis.benchmarkArticles.openingTechniques,
            incomingSynth?.benchmarkArticles?.openingTechniques
          ),
          argumentDevelopment: mergeRules(
            current.synthesis.benchmarkArticles.argumentDevelopment,
            incomingSynth?.benchmarkArticles?.argumentDevelopment
          ),
          exampleIntegration: mergeRules(
            current.synthesis.benchmarkArticles.exampleIntegration,
            incomingSynth?.benchmarkArticles?.exampleIntegration
          ),
          counterArgumentStyle: mergeRules(
            current.synthesis.benchmarkArticles.counterArgumentStyle,
            incomingSynth?.benchmarkArticles?.counterArgumentStyle
          ),
          paragraphTransitions: mergeRules(
            current.synthesis.benchmarkArticles.paragraphTransitions,
            incomingSynth?.benchmarkArticles?.paragraphTransitions
          ),
          closingTechniques: mergeRules(
            current.synthesis.benchmarkArticles.closingTechniques,
            incomingSynth?.benchmarkArticles?.closingTechniques
          ),
          depthAndTheoryPractice: mergeRules(
            current.synthesis.benchmarkArticles.depthAndTheoryPractice,
            incomingSynth?.benchmarkArticles?.depthAndTheoryPractice
          ),
          updatedAt: Math.max(
            current.synthesis.benchmarkArticles.updatedAt || 0,
            incomingSynth?.benchmarkArticles?.updatedAt || 0
          ),
        },
        industryKnowledge: {
          verifiedFacts: mergeRules(
            current.synthesis.industryKnowledge.verifiedFacts,
            incomingSynth?.industryKnowledge?.verifiedFacts
          ),
          technicalTerms: mergeRules(
            current.synthesis.industryKnowledge.technicalTerms,
            incomingSynth?.industryKnowledge?.technicalTerms
          ),
          specifications: mergeRules(
            current.synthesis.industryKnowledge.specifications,
            incomingSynth?.industryKnowledge?.specifications
          ),
          applicableConditions: mergeRules(
            current.synthesis.industryKnowledge.applicableConditions,
            incomingSynth?.industryKnowledge?.applicableConditions
          ),
          updatedAt: Math.max(
            current.synthesis.industryKnowledge.updatedAt || 0,
            incomingSynth?.industryKnowledge?.updatedAt || 0
          ),
        },
      };

      let merged = {
        ...current,
        globalKnowledgeVersion: Math.max(
          current.globalKnowledgeVersion || 1,
          incoming.globalKnowledgeVersion || 1
        ),
        connections: nextConnections,
        files: mergeById(current.files, incoming.files),
        synthesis: mergedSynthesis,
        researchBatches: mergeById(current.researchBatches, incoming.researchBatches),
        topics: mergeById(current.topics, incoming.topics),
        topicVersions: mergeById(current.topicVersions, incoming.topicVersions),
        contentPlans: mergeById(current.contentPlans, incoming.contentPlans),
        articles: mergeById(current.articles, incoming.articles),
        publicationRecords: mergeById(current.publicationRecords, incoming.publicationRecords),
      };

      merged = appendAuditLog(
        merged,
        'cloud_restore',
        `Hợp nhất dữ liệu khôi phục từ Firestore (${merged.topics.length} chủ đề, ${merged.articles.length} bài viết).`
      );
      saveContentRdState(merged);
      res.json({ ok: true, state: merged });
    } catch (err) {
      sendError(res, err, 'Không thể hợp nhất dữ liệu khôi phục lên máy chủ.');
    }
  });

  // 1. Google Drive 6-Category Connections & Scanning / Syncing
  app.post('/api/content-rd/drive/connect', jsonParser, async (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      const folderInput = String(req.body?.folderInput || '').trim();
      if (!categoryId || !folderInput) {
        res.status(400).json({ error: 'Thiếu danh mục hoặc đường dẫn thư mục Google Drive.' });
        return;
      }
      const connection = await connectCategoryDriveFolder(categoryId, folderInput);
      res.json({ ok: true, connection, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Không thể kết nối thư mục Google Drive.');
    }
  });

  app.post('/api/content-rd/drive/disconnect', jsonParser, (req: Request, res: Response) => {
    const categoryId = parseCategory(req.body?.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    disconnectCategoryDriveFolder(categoryId);
    res.json({ ok: true, state: loadContentRdState() });
  });

  app.get('/api/content-rd/drive/sync-progress/:categoryId', (req: Request, res: Response) => {
    const categoryId = parseCategory(req.params.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    res.json({ ok: true, progress: getCategorySyncProgress(categoryId) });
  });

  app.post('/api/content-rd/drive/scan', jsonParser, async (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      const forceFull = Boolean(req.body?.forceFull);
      const background = Boolean(req.body?.background);
      const maxInspect =
        typeof req.body?.maxInspect === 'number' ? req.body.maxInspect : undefined;
      if (!categoryId) {
        res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
        return;
      }
      if (background) {
        const bg = startBackgroundScanCategory(categoryId, { forceFull, maxInspect });
        res.status(202).json({ ok: true, ...bg });
        return;
      }
      const report = await scanAndClassifyCategoryDriveFolder(categoryId, {
        forceFull,
        maxInspect,
      });
      res.json({ ok: true, report, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Quét và phân loại tài liệu Google Drive thất bại.');
    }
  });

  app.post('/api/content-rd/drive/pause', jsonParser, (req: Request, res: Response) => {
    const categoryId = parseCategory(req.body?.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    requestPauseCategoryTask(categoryId);
    res.json({ ok: true });
  });

  app.post('/api/content-rd/drive/sync', jsonParser, async (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      const forceFull = Boolean(req.body?.forceFull);
      const background = Boolean(req.body?.background);
      if (!categoryId) {
        res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
        return;
      }
      if (background) {
        const bg = startBackgroundSyncCategory(categoryId, forceFull);
        res.status(202).json({ ok: true, ...bg });
        return;
      }
      const report = await syncCategoryDriveFolder(categoryId, forceFull);
      res.json({ ok: true, report, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Đồng bộ tài liệu từ Google Drive thất bại.');
    }
  });

  // 2. Knowledge Library Analysis, Synthesis & Global Search (Lớp 2)
  app.post('/api/content-rd/knowledge/analyze', jsonParser, async (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : undefined;
      const batchSize = typeof req.body?.batchSize === 'number' ? req.body.batchSize : 5;
      const onlyUnanalyzed = req.body?.onlyUnanalyzed !== false;
      if (!categoryId) {
        res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
        return;
      }
      const result = await analyzeKnowledgeCategoryOnServer({
        categoryId,
        fileId,
        batchSize,
        onlyUnanalyzed,
      });
      res.json({
        ok: true,
        message: result.message,
        analyzedCount: result.analyzedCount,
        remainingCount: result.remainingCount,
        state: loadContentRdState(),
      });
    } catch (err) {
      sendError(res, err, 'Phân tích tri thức thất bại.');
    }
  });

  app.post('/api/content-rd/knowledge/analyze-batch', jsonParser, (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : undefined;
      const batchSize =
        typeof req.body?.batchSize === 'number' ? req.body.batchSize : 10;
      const onlyUnanalyzed = req.body?.onlyUnanalyzed !== false;
      if (!categoryId) {
        res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
        return;
      }
      const result = startBackgroundAnalyzeCategory(categoryId, {
        fileId,
        batchSize,
        onlyUnanalyzed,
      });
      res.status(202).json({ ok: true, ...result });
    } catch (err) {
      sendError(res, err, 'Không thể khởi chạy phân tích hàng loạt.');
    }
  });

  app.get('/api/content-rd/knowledge/analyze-progress/:categoryId', (req: Request, res: Response) => {
    const categoryId = parseCategory(req.params.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    res.json({ ok: true, progress: getKnowledgeAnalyzeProgress(categoryId) });
  });

  app.post('/api/content-rd/knowledge/analyze-pause', jsonParser, (req: Request, res: Response) => {
    const categoryId = parseCategory(req.body?.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    pauseBackgroundAnalyzeCategory(categoryId);
    res.json({ ok: true });
  });

  // 2b. On-Demand OCR Queue for Scanned PDFs
  app.post('/api/content-rd/knowledge/ocr', jsonParser, (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      const fileId = typeof req.body?.fileId === 'string' ? req.body.fileId : undefined;
      const maxFiles = typeof req.body?.maxFiles === 'number' ? req.body.maxFiles : 3;
      if (!categoryId) {
        res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
        return;
      }
      const result = startBackgroundOcrQueue({ categoryId, fileId, maxFiles });
      res.status(202).json({ ok: true, ...result });
    } catch (err) {
      sendError(res, err, 'Không thể khởi chạy hàng đợi OCR.');
    }
  });

  app.get('/api/content-rd/knowledge/ocr-progress/:categoryId', (req: Request, res: Response) => {
    const categoryId = parseCategory(req.params.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    res.json({ ok: true, progress: getKnowledgeOcrProgress(categoryId) });
  });

  app.post('/api/content-rd/knowledge/ocr-pause', jsonParser, (req: Request, res: Response) => {
    const categoryId = parseCategory(req.body?.categoryId);
    if (!categoryId) {
      res.status(400).json({ error: 'Danh mục tri thức không hợp lệ.' });
      return;
    }
    pauseBackgroundOcr(categoryId);
    res.json({ ok: true });
  });

  app.put('/api/content-rd/knowledge/synthesis', jsonParser, (req: Request, res: Response) => {
    try {
      const categoryId = parseCategory(req.body?.categoryId);
      if (!categoryId) {
        res.status(400).json({ error: 'Danh mục không hợp lệ.' });
        return;
      }
      let state = loadContentRdState();
      const now = Date.now();
      const payload = req.body?.payload;

      const nextSynthesis: KnowledgeSynthesisStore = { ...state.synthesis };
      if (isBookKnowledgeCategory(categoryId) && payload?.fileId && payload?.profile) {
        const bp = payload.profile as BookKnowledgeProfile;
        nextSynthesis.bookProfiles = {
          ...nextSynthesis.bookProfiles,
          [payload.fileId]: { ...bp, categoryId, updatedAt: now },
        };
      } else if (categoryId === 'writing_style' && payload) {
        nextSynthesis.writingStyle = { ...payload, updatedAt: now };
      } else if (categoryId === 'benchmark_articles' && payload) {
        nextSynthesis.benchmarkArticles = { ...payload, updatedAt: now };
      } else if (categoryId === 'industry_knowledge' && payload) {
        nextSynthesis.industryKnowledge = { ...payload, updatedAt: now };
      }

      const confirmed = Boolean(req.body?.markConfirmed);
      state = {
        ...state,
        synthesis: nextSynthesis,
        connections: {
          ...state.connections,
          [categoryId]: {
            ...state.connections[categoryId],
            analysisStatus: confirmed ? 'confirmed' : 'analyzed',
            knowledgeVersion: state.connections[categoryId].knowledgeVersion + 1,
          },
        },
        globalKnowledgeVersion: state.globalKnowledgeVersion + 1,
      };
      state = appendAuditLog(
        state,
        'knowledge_confirm',
        `Cập nhật / xác nhận tri thức danh mục ${categoryId}${confirmed ? ' (Đã chốt xác nhận)' : ''}.`
      );
      saveContentRdState(state);
      res.json({ ok: true, state });
    } catch (err) {
      sendError(res, err, 'Không thể lưu quy tắc tri thức.');
    }
  });

  app.get('/api/content-rd/knowledge/search', (req: Request, res: Response) => {
    const q = String(req.query?.q || '').trim();
    const rawCat = String(req.query?.categoryId || 'all');
    const categoryId =
      rawCat === 'all' ? 'all' : parseCategory(rawCat) || 'all';
    const limit = Number(req.query?.limit) || 35;
    if (!q) {
      res.json({ ok: true, hits: [] });
      return;
    }
    const hits = searchKnowledgeLibraryOnServer({ query: q, categoryId, limit });
    res.json({ ok: true, hits });
  });

  // 3. Topic Research & Topic Bank + Topic Versions (Lớp 3)
  app.post('/api/content-rd/topics/research', jsonParser, async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        mode?: 'auto' | 'guided';
        domain?: ContentDomainId;
        depth?: ResearchDepthLevel;
        count?: number;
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
      };

      const result = await researchTopicsOnServer({
        mode: body.mode === 'guided' ? 'guided' : 'auto',
        domain: body.domain || 'auto',
        depth: body.depth || 'analytical',
        count: Number(body.count) || 5,
        targetCategoryId: body.targetCategoryId ? parseCategory(body.targetCategoryId) || undefined : undefined,
        userHint: body.userHint,
        includeIndustryContext: body.includeIndustryContext,
        brandContext: body.brandContext,
        bridgedLocalDocs: body.bridgedLocalDocs,
        regenerateFromTopicId: body.regenerateFromTopicId,
      });

      res.json({ ok: true, ...result, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Không thể nghiên cứu đề xuất chủ đề.');
    }
  });

  // 3b. Multi-Chunk Batch Topic Research Orchestrator (50/100/200/300)
  app.post('/api/content-rd/batches/start', jsonParser, (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        scopeMode?: ResearchScopeMode;
        targetCategoryId?: KnowledgeCategoryId;
        sourceTopicId?: string;
        domain?: ContentDomainId;
        depth?: ResearchDepthLevel;
        targetCount?: number;
        chunkSize?: number;
        userHint?: string;
        includeIndustryContext?: boolean;
        brandContext?: {
          brandName?: string;
          industry?: string;
          writingStyle?: string;
        };
        bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
      };

      const validScopes = new Set<ResearchScopeMode>([
        'entire_library',
        'category',
        'specific_problem',
        'expand_topic',
        'missing_angles',
      ]);
      const scopeMode: ResearchScopeMode =
        body.scopeMode && validScopes.has(body.scopeMode) ? body.scopeMode : 'entire_library';

      const started = startTopicResearchBatchOnServer({
        scopeMode,
        targetCategoryId: body.targetCategoryId
          ? parseCategory(body.targetCategoryId) || undefined
          : undefined,
        sourceTopicId: body.sourceTopicId,
        domain: body.domain || 'auto',
        depth: body.depth || 'analytical',
        targetCount: Number(body.targetCount) || 100,
        chunkSize: Number(body.chunkSize) || 20,
        userHint: body.userHint,
        includeIndustryContext: body.includeIndustryContext,
        brandContext: body.brandContext,
        bridgedLocalDocs: body.bridgedLocalDocs,
      });

      res.status(202).json({ ok: true, ...started });
    } catch (err) {
      sendError(res, err, 'Không thể khởi chạy đợt nghiên cứu chủ đề theo lô.');
    }
  });

  app.get('/api/content-rd/batches/:batchId/progress', (req: Request, res: Response) => {
    const batchId = String(req.params.batchId || '');
    const info = getTopicResearchBatchProgress(batchId);
    if (!info.batch) {
      res.status(404).json({ error: 'Không tìm thấy đợt nghiên cứu.' });
      return;
    }
    res.json({ ok: true, ...info });
  });

  app.post('/api/content-rd/batches/:batchId/pause', (req: Request, res: Response) => {
    try {
      const batchId = String(req.params.batchId || '');
      const result = pauseTopicResearchBatchOnServer(batchId);
      res.json({ ok: true, ...result });
    } catch (err) {
      sendError(res, err, 'Không thể tạm dừng đợt nghiên cứu.');
    }
  });

  app.post('/api/content-rd/batches/:batchId/resume', jsonParser, (req: Request, res: Response) => {
    try {
      const batchId = String(req.params.batchId || '');
      const result = resumeTopicResearchBatchOnServer(batchId, {
        brandContext: req.body?.brandContext,
        bridgedLocalDocs: Array.isArray(req.body?.bridgedLocalDocs)
          ? req.body.bridgedLocalDocs
          : undefined,
      });
      res.status(202).json({ ok: true, ...result });
    } catch (err) {
      sendError(res, err, 'Không thể tiếp tục đợt nghiên cứu.');
    }
  });

  app.delete('/api/content-rd/batches/:batchId', (req: Request, res: Response) => {
    const batchId = String(req.params.batchId || '');
    let state = loadContentRdState();
    const exists = state.researchBatches.some((b) => b.id === batchId);
    if (!exists) {
      res.status(404).json({ error: 'Không tìm thấy đợt nghiên cứu.' });
      return;
    }
    state = {
      ...state,
      researchBatches: state.researchBatches.filter((b) => b.id !== batchId),
    };
    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  app.put('/api/content-rd/topics/:topicId', jsonParser, (req: Request, res: Response) => {
    const topicId = String(req.params.topicId || '');
    const patch = (req.body || {}) as Partial<ContentTopicProfile> & { changeSummary?: string };
    let state = loadContentRdState();
    const target = state.topics.find((t) => t.id === topicId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy chủ đề.' });
      return;
    }

    const now = Date.now();
    const contentEdited =
      (patch.title !== undefined && patch.title !== target.title) ||
      (patch.domain !== undefined && patch.domain !== target.domain) ||
      (patch.coreQuestion !== undefined && patch.coreQuestion !== target.coreQuestion) ||
      (patch.coreProblem !== undefined && patch.coreProblem !== target.coreProblem) ||
      (patch.centralThesis !== undefined && patch.centralThesis !== target.centralThesis) ||
      (patch.angle !== undefined && patch.angle !== target.angle) ||
      (patch.developmentOutline !== undefined &&
        JSON.stringify(patch.developmentOutline) !== JSON.stringify(target.developmentOutline)) ||
      (patch.supportingArguments !== undefined &&
        JSON.stringify(patch.supportingArguments) !==
          JSON.stringify(target.supportingArguments || []));

    let nextVersions = state.topicVersions;
    let nextVersionNum = target.version || 1;
    if (contentEdited) {
      const snapshot: TopicVersionRecord = {
        id: `tver_${crypto.randomUUID().slice(0, 8)}`,
        topicId: target.id,
        version: nextVersionNum,
        title: target.title,
        domain: target.domain,
        coreProblem: target.coreProblem,
        coreQuestion: target.coreQuestion,
        centralThesis: target.centralThesis,
        angle: target.angle,
        supportingArguments: target.supportingArguments,
        examplesOrScenarios: target.examplesOrScenarios,
        developmentOutline: target.developmentOutline,
        targetAudience: target.targetAudience,
        communicationGoal: target.communicationGoal,
        brandRelevance: target.brandRelevance,
        articlePotential: target.articlePotential,
        editorialNotes: target.editorialNotes,
        changeSummary: patch.changeSummary || `Lưu phiên bản v${nextVersionNum} trước khi chỉnh sửa`,
        createdAt: now,
      };
      nextVersions = [snapshot, ...nextVersions].slice(0, 500);
      nextVersionNum += 1;
    }

    const updated: ContentTopicProfile = {
      ...target,
      ...patch,
      id: target.id,
      version: nextVersionNum,
      updatedAt: now,
    };
    updated.duplicateWarning = detectTopicDuplication(updated, state.topics, target.id);
    updated.duplicationLevel = updated.duplicateWarning
      ? updated.duplicateWarning.similarityScore >= 70
        ? 'high'
        : updated.duplicateWarning.similarityScore >= 50
          ? 'medium'
          : 'low'
      : 'none';

    state = {
      ...state,
      topics: state.topics.map((t) => (t.id === topicId ? updated : t)),
      topicVersions: nextVersions,
    };
    if (patch.status && patch.status !== target.status) {
      state = appendAuditLog(
        state,
        'topic_status',
        `Đổi trạng thái chủ đề "${updated.title}" -> ${patch.status}.`
      );
    }
    saveContentRdState(state);
    res.json({ ok: true, topic: updated, state });
  });

  app.post('/api/content-rd/topics/:topicId/clone-angle', jsonParser, (req: Request, res: Response) => {
    const topicId = String(req.params.topicId || '');
    let state = loadContentRdState();
    const source = state.topics.find((t) => t.id === topicId);
    if (!source) {
      res.status(404).json({ error: 'Không tìm thấy chủ đề gốc để nhân bản.' });
      return;
    }
    const now = Date.now();
    const newAngle = String(req.body?.angle || '').trim() || `Góc tiếp cận bổ sung: ${source.angle}`;
    const newTitle = String(req.body?.title || '').trim() || `${source.title} (Nhánh góc nhìn mới)`;

    const cloned: ContentTopicProfile = {
      ...source,
      id: `topic_${crypto.randomUUID().slice(0, 10)}`,
      title: newTitle,
      angle: newAngle,
      status: 'proposed',
      usageStatus: 'unused',
      version: 1,
      parentTopicId: source.id,
      editorialNotes: `Tách nhánh từ chủ đề "${source.title}".`,
      createdAt: now,
      updatedAt: now,
    };
    cloned.duplicateWarning = detectTopicDuplication(cloned, state.topics);

    state = {
      ...state,
      topics: [cloned, ...state.topics],
    };
    state = appendAuditLog(
      state,
      'topic_clone',
      `Tách nhánh góc tiếp cận mới "${cloned.title}" từ "${source.title}".`
    );
    saveContentRdState(state);
    res.json({ ok: true, topic: cloned, state });
  });

  app.post('/api/content-rd/topics/bulk', jsonParser, (req: Request, res: Response) => {
    const topicIds = Array.isArray(req.body?.topicIds) ? (req.body.topicIds as string[]) : [];
    const action = String(req.body?.action || '');
    if (topicIds.length === 0) {
      res.status(400).json({ error: 'Chưa chọn chủ đề nào.' });
      return;
    }
    const validStatus = new Set(['approved', 'archived', 'rejected', 'proposed', 'delete']);
    if (!validStatus.has(action)) {
      res.status(400).json({ error: 'Thao tác hàng loạt không hợp lệ.' });
      return;
    }
    const idSet = new Set(topicIds);
    const now = Date.now();
    let state = loadContentRdState();
    if (action === 'delete') {
      const removedCount = state.topics.filter((t) => idSet.has(t.id)).length;
      state = {
        ...state,
        topics: state.topics.filter((t) => !idSet.has(t.id)),
      };
      state = appendAuditLog(
        state,
        'topic_bulk_delete',
        `Xóa hàng loạt ${removedCount} chủ đề khỏi Ngân hàng.`
      );
    } else {
      state = {
        ...state,
        topics: state.topics.map((t) =>
          idSet.has(t.id)
            ? { ...t, status: action as ContentTopicProfile['status'], updatedAt: now }
            : t
        ),
      };
      state = appendAuditLog(
        state,
        'topic_bulk',
        `Cập nhật hàng loạt ${idSet.size} chủ đề sang trạng thái ${action}.`
      );
    }
    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  app.delete('/api/content-rd/topics/:topicId', (req: Request, res: Response) => {
    const topicId = String(req.params.topicId || '');
    let state = loadContentRdState();
    const target = state.topics.find((t) => t.id === topicId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy chủ đề.' });
      return;
    }
    state = {
      ...state,
      topics: state.topics.filter((t) => t.id !== topicId),
    };
    state = appendAuditLog(state, 'topic_delete', `Xóa chủ đề "${target.title}".`);
    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  // 4. Content Plans (Lớp 4 - Tách biệt với Ngân hàng chủ đề)
  app.post('/api/content-rd/plans', jsonParser, (req: Request, res: Response) => {
    const topicIds = Array.isArray(req.body?.topicIds) ? (req.body.topicIds as string[]) : [];
    const plannedDate =
      String(req.body?.plannedDate || '').trim() ||
      new Date().toISOString().slice(0, 10);
    const targetChannel = (req.body?.targetChannel || 'fanpage') as ContentPlanChannel;
    const assignee = String(req.body?.assignee || 'Biên tập viên').trim();
    const notes = String(req.body?.notes || '').trim();
    const staggerDays = Math.min(30, Math.max(0, Number(req.body?.staggerDays) || 0));

    if (topicIds.length === 0) {
      res.status(400).json({ error: 'Hãy chọn ít nhất 1 chủ đề từ Ngân hàng để đưa vào kế hoạch.' });
      return;
    }

    let state = loadContentRdState();
    const now = Date.now();
    const createdPlans: ContentPlanRecord[] = [];

    for (let idx = 0; idx < topicIds.length; idx += 1) {
      const tid = topicIds[idx];
      const topic = state.topics.find((t) => t.id === tid);
      if (!topic) continue;

      const itemDate = addDaysIso(plannedDate, idx * staggerDays);
      const { weekLabel, monthLabel } = computeIsoWeekLabel(itemDate);

      const existingPlan = state.contentPlans.find(
        (p) => p.topicId === tid && p.workflowStatus !== 'archived'
      );
      const existingPub = state.publicationRecords.find(
        (pub) => pub.topicId === tid && pub.status === 'published'
      );
      const duplicateWarning = existingPub
        ? `Chủ đề này đã từng xuất bản (${new Date(existingPub.publishedAt).toLocaleDateString('vi-VN')} · ${existingPub.channel}).`
        : existingPlan
          ? `Chủ đề này đã có trong kế hoạch (${existingPlan.plannedDate} · ${existingPlan.targetChannel}).`
          : undefined;

      createdPlans.push({
        id: `plan_${crypto.randomUUID().slice(0, 10)}`,
        topicId: topic.id,
        topicTitle: topic.title,
        categoryGroup: topic.categoryGroup || 'marketing_books',
        weekLabel,
        monthLabel,
        plannedDate: itemDate,
        targetChannel,
        assignee,
        workflowStatus: 'planned',
        duplicateWarning,
        notes: notes || undefined,
        createdAt: now,
        updatedAt: now,
      });
    }

    if (createdPlans.length === 0) {
      res.status(404).json({ error: 'Không tìm thấy chủ đề hợp lệ.' });
      return;
    }

    const plannedTopicIds = new Set(createdPlans.map((p) => p.topicId));
    state = {
      ...state,
      contentPlans: [...createdPlans, ...state.contentPlans],
      topics: state.topics.map((t) =>
        plannedTopicIds.has(t.id)
          ? {
              ...t,
              usageStatus: t.usageStatus === 'unused' ? 'planned' : t.usageStatus,
              updatedAt: now,
            }
          : t
      ),
    };
    state = appendAuditLog(
      state,
      'plan_create',
      `Đưa ${createdPlans.length} chủ đề vào Kế hoạch nội dung (bắt đầu ${plannedDate}${staggerDays > 0 ? `, giãn cách +${staggerDays} ngày/chủ đề` : ''}, ${targetChannel}).`
    );
    saveContentRdState(state);
    res.json({ ok: true, plans: createdPlans, state });
  });

  app.post('/api/content-rd/plans/bulk', jsonParser, (req: Request, res: Response) => {
    const planIds = Array.isArray(req.body?.planIds) ? (req.body.planIds as string[]) : [];
    const action = String(req.body?.action || '');
    const targetChannel = req.body?.targetChannel as ContentPlanChannel | undefined;
    const plannedDate = req.body?.plannedDate ? String(req.body.plannedDate).trim() : undefined;
    const assignee = req.body?.assignee !== undefined ? String(req.body.assignee).trim() : undefined;

    if (planIds.length === 0) {
      res.status(400).json({ error: 'Chưa chọn dòng kế hoạch nào.' });
      return;
    }

    const validStatuses = new Set<string>([
      'proposed',
      'approved',
      'planned',
      'writing',
      'reviewing',
      'ready',
      'published',
      'archived',
    ]);
    if (action !== 'delete' && action !== 'update' && !validStatuses.has(action)) {
      res.status(400).json({ error: 'Thao tác hàng loạt trên kế hoạch không hợp lệ.' });
      return;
    }

    const idSet = new Set(planIds);
    const now = Date.now();
    let state = loadContentRdState();

    if (action === 'delete') {
      const removedCount = state.contentPlans.filter((p) => idSet.has(p.id)).length;
      state = {
        ...state,
        contentPlans: state.contentPlans.filter((p) => !idSet.has(p.id)),
      };
      state = appendAuditLog(
        state,
        'plan_bulk_delete',
        `Xóa hàng loạt ${removedCount} dòng khỏi Kế hoạch nội dung.`
      );
    } else {
      const nextStatus = validStatuses.has(action)
        ? (action as ContentPlanWorkflowStatus)
        : undefined;
      const updatedTopicUsageMap = new Map<string, ContentTopicProfile['usageStatus']>();

      const nextPlans = state.contentPlans.map((p) => {
        if (!idSet.has(p.id)) return p;
        const nextDate = plannedDate || p.plannedDate;
        const { weekLabel, monthLabel } = computeIsoWeekLabel(nextDate);
        const resolvedStatus = nextStatus || p.workflowStatus;
        if (resolvedStatus === 'published') {
          updatedTopicUsageMap.set(p.topicId, 'published');
        } else if (
          resolvedStatus === 'writing' ||
          resolvedStatus === 'reviewing' ||
          resolvedStatus === 'ready'
        ) {
          updatedTopicUsageMap.set(p.topicId, 'drafted');
        }
        return {
          ...p,
          workflowStatus: resolvedStatus,
          targetChannel: targetChannel || p.targetChannel,
          plannedDate: nextDate,
          weekLabel,
          monthLabel,
          assignee: assignee !== undefined && assignee ? assignee : p.assignee,
          updatedAt: now,
        };
      });

      state = {
        ...state,
        contentPlans: nextPlans,
        topics:
          updatedTopicUsageMap.size > 0
            ? state.topics.map((t) => {
                const nextUsage = updatedTopicUsageMap.get(t.id);
                return nextUsage ? { ...t, usageStatus: nextUsage, updatedAt: now } : t;
              })
            : state.topics,
      };
      state = appendAuditLog(
        state,
        'plan_bulk_update',
        `Cập nhật hàng loạt ${idSet.size} dòng kế hoạch (${nextStatus || 'thuộc tính'}).`
      );
    }

    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  app.put('/api/content-rd/plans/:planId', jsonParser, (req: Request, res: Response) => {
    const planId = String(req.params.planId || '');
    const patch = (req.body || {}) as Partial<ContentPlanRecord>;
    let state = loadContentRdState();
    const target = state.contentPlans.find((p) => p.id === planId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy dòng kế hoạch.' });
      return;
    }

    const nextDate = patch.plannedDate ?? target.plannedDate;
    const { weekLabel, monthLabel } = computeIsoWeekLabel(nextDate);
    const updated: ContentPlanRecord = {
      ...target,
      ...patch,
      id: target.id,
      plannedDate: nextDate,
      weekLabel,
      monthLabel,
      updatedAt: Date.now(),
    };

    const nextTopicUsage =
      updated.workflowStatus === 'published'
        ? 'published'
        : updated.workflowStatus === 'writing' || updated.workflowStatus === 'reviewing' || updated.workflowStatus === 'ready'
          ? 'drafted'
          : undefined;

    state = {
      ...state,
      contentPlans: state.contentPlans.map((p) => (p.id === planId ? updated : p)),
      topics: nextTopicUsage
        ? state.topics.map((t) =>
            t.id === updated.topicId ? { ...t, usageStatus: nextTopicUsage } : t
          )
        : state.topics,
    };
    saveContentRdState(state);
    res.json({ ok: true, plan: updated, state });
  });

  app.delete('/api/content-rd/plans/:planId', (req: Request, res: Response) => {
    const planId = String(req.params.planId || '');
    let state = loadContentRdState();
    const target = state.contentPlans.find((p) => p.id === planId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy dòng kế hoạch.' });
      return;
    }
    state = {
      ...state,
      contentPlans: state.contentPlans.filter((p) => p.id !== planId),
    };
    state = appendAuditLog(state, 'plan_delete', `Xóa kế hoạch "${target.topicTitle}".`);
    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  // 5. Article Generation, Refinement & Publication Records (Lớp 4)
  app.post('/api/content-rd/articles/generate', jsonParser, async (req: Request, res: Response) => {
    try {
      const body = (req.body || {}) as {
        topicId?: string;
        contentPlanId?: string;
        targetPlatforms?: ArticlePlatformTarget[];
        includeIndustryFacts?: boolean;
        customInstruction?: string;
        brandContext?: {
          brandName?: string;
          industry?: string;
          writingStyle?: string;
        };
        bridgedLocalDocs?: BridgedLocalKnowledgeSnippet[];
      };
      if (!body.topicId) {
        res.status(400).json({ error: 'Thiếu mã chủ đề để viết bài.' });
        return;
      }
      const article = await generateArticleFromTopicOnServer({
        topicId: body.topicId,
        contentPlanId: body.contentPlanId,
        targetPlatforms: Array.isArray(body.targetPlatforms) ? body.targetPlatforms : [],
        includeIndustryFacts: body.includeIndustryFacts,
        customInstruction: body.customInstruction,
        brandContext: body.brandContext,
        bridgedLocalDocs: body.bridgedLocalDocs,
      });
      res.json({ ok: true, article, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Không thể phát triển bài viết.');
    }
  });

  app.post('/api/content-rd/articles/:articleId/refine', jsonParser, async (req: Request, res: Response) => {
    try {
      const articleId = String(req.params.articleId || '');
      const target = (req.body?.target || 'master') as 'master' | ArticlePlatformTarget;
      const instruction = String(req.body?.instruction || '').trim();
      if (!instruction) {
        res.status(400).json({ error: 'Hãy nhập hướng dẫn chỉnh sửa cho AI.' });
        return;
      }
      const article = await refineArticleOnServer({ articleId, target, instruction });
      res.json({ ok: true, article, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Biên tập lại bài viết thất bại.');
    }
  });

  app.post('/api/content-rd/articles/:articleId/adapt', jsonParser, async (req: Request, res: Response) => {
    try {
      const articleId = String(req.params.articleId || '');
      const targetPlatforms = Array.isArray(req.body?.targetPlatforms)
        ? (req.body.targetPlatforms as ArticlePlatformTarget[])
        : [];
      const customInstruction = req.body?.customInstruction
        ? String(req.body.customInstruction)
        : undefined;
      if (targetPlatforms.length === 0) {
        res.status(400).json({ error: 'Hãy chọn ít nhất 1 định dạng cần chuyển thể.' });
        return;
      }
      const article = await adaptArticleFormatsOnServer({
        articleId,
        targetPlatforms,
        customInstruction,
      });
      res.json({ ok: true, article, state: loadContentRdState() });
    } catch (err) {
      sendError(res, err, 'Chuyển thể định dạng bài viết thất bại.');
    }
  });

  app.put('/api/content-rd/articles/:articleId', jsonParser, (req: Request, res: Response) => {
    const articleId = String(req.params.articleId || '');
    const patch = (req.body || {}) as Partial<ContentArticleRecord> & { revisionNote?: string };
    let state = loadContentRdState();
    const existing = state.articles.find((a) => a.id === articleId);
    if (!existing) {
      res.status(404).json({ error: 'Không tìm thấy bài viết.' });
      return;
    }
    const now = Date.now();
    const contentChanged =
      (patch.masterContent !== undefined && patch.masterContent !== existing.masterContent) ||
      (patch.masterTitle !== undefined && patch.masterTitle !== existing.masterTitle) ||
      (patch.masterSubtitle !== undefined && patch.masterSubtitle !== existing.masterSubtitle);

    const nextRevisions = contentChanged
      ? [
          {
            id: `rev_${crypto.randomUUID().slice(0, 8)}`,
            at: now,
            summary: patch.revisionNote || 'Chỉnh sửa thủ công',
            masterTitle: patch.masterTitle ?? existing.masterTitle,
            masterSubtitle: patch.masterSubtitle ?? existing.masterSubtitle,
            masterContent: patch.masterContent ?? existing.masterContent,
          },
          ...existing.revisions,
        ].slice(0, 20)
      : existing.revisions;

    const updated: ContentArticleRecord = {
      ...existing,
      ...patch,
      id: existing.id,
      revisions: nextRevisions,
      publishedAt:
        patch.status === 'published' && !existing.publishedAt ? now : existing.publishedAt,
      updatedAt: now,
    };

    const nextPlanStatus: ContentPlanWorkflowStatus | undefined =
      updated.status === 'published'
        ? 'published'
        : updated.status === 'approved'
          ? 'ready'
          : updated.status === 'reviewing'
            ? 'reviewing'
            : undefined;

    state = {
      ...state,
      articles: state.articles.map((a) => (a.id === articleId ? updated : a)),
      topics:
        updated.status === 'published'
          ? state.topics.map((t) =>
              t.id === updated.topicId ? { ...t, usageStatus: 'published' } : t
            )
          : state.topics,
      contentPlans:
        nextPlanStatus && updated.contentPlanId
          ? state.contentPlans.map((p) =>
              p.id === updated.contentPlanId
                ? { ...p, workflowStatus: nextPlanStatus, updatedAt: now }
                : p
            )
          : state.contentPlans,
    };
    saveContentRdState(state);
    res.json({ ok: true, article: updated, state });
  });

  app.delete('/api/content-rd/articles/:articleId', (req: Request, res: Response) => {
    const articleId = String(req.params.articleId || '');
    let state = loadContentRdState();
    const target = state.articles.find((a) => a.id === articleId);
    if (!target) {
      res.status(404).json({ error: 'Không tìm thấy bài viết.' });
      return;
    }
    state = {
      ...state,
      articles: state.articles.filter((a) => a.id !== articleId),
    };
    state = appendAuditLog(state, 'article_delete', `Xóa bài viết "${target.masterTitle}".`);
    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  app.post('/api/content-rd/publications', jsonParser, (req: Request, res: Response) => {
    const body = (req.body || {}) as Partial<PublicationRecord>;
    if (!body.articleId || !body.topicId || !body.channel) {
      res.status(400).json({ error: 'Thiếu thông tin bài viết hoặc kênh xuất bản.' });
      return;
    }
    let state = loadContentRdState();
    const now = Date.now();
    const rec: PublicationRecord = {
      id: `pub_${crypto.randomUUID().slice(0, 10)}`,
      articleId: body.articleId,
      planId: body.planId,
      topicId: body.topicId,
      channel: body.channel,
      versionNumber: body.versionNumber || 1,
      publishedTitle: body.publishedTitle || 'Bài viết đã xuất bản',
      publishedUrl: body.publishedUrl,
      scheduledAt: body.scheduledAt,
      publishedAt: body.publishedAt || now,
      status: body.status || 'published',
      notes: body.notes,
      createdAt: now,
    };

    state = {
      ...state,
      publicationRecords: [rec, ...state.publicationRecords],
      topics: state.topics.map((t) =>
        t.id === rec.topicId && rec.status === 'published'
          ? { ...t, usageStatus: 'published', updatedAt: now }
          : t
      ),
      contentPlans: rec.planId
        ? state.contentPlans.map((p) =>
            p.id === rec.planId && rec.status === 'published'
              ? { ...p, workflowStatus: 'published', updatedAt: now }
              : p
          )
        : state.contentPlans,
    };
    state = appendAuditLog(
      state,
      'publication_record',
      `Ghi nhận ${rec.status === 'published' ? 'xuất bản' : 'lên lịch'} "${rec.publishedTitle}" lên ${rec.channel}.`
    );
    saveContentRdState(state);
    res.json({ ok: true, publication: rec, state });
  });

  app.delete('/api/content-rd/publications/:pubId', (req: Request, res: Response) => {
    const pubId = String(req.params.pubId || '');
    let state = loadContentRdState();
    state = {
      ...state,
      publicationRecords: state.publicationRecords.filter((p) => p.id !== pubId),
    };
    saveContentRdState(state);
    res.json({ ok: true, state });
  });

  // 6. Gemini Usage & Quota Limits Control
  app.put('/api/content-rd/usage/limits', jsonParser, (req: Request, res: Response) => {
    const dailyCallLimit =
      typeof req.body?.dailyCallLimit === 'number' ? req.body.dailyCallLimit : undefined;
    const dailyTokenLimit =
      typeof req.body?.dailyTokenLimit === 'number' ? req.body.dailyTokenLimit : undefined;
    const usageStats = updateGeminiQuotaLimits({ dailyCallLimit, dailyTokenLimit });
    res.json({ ok: true, usageStats, state: loadContentRdState() });
  });
}
