export type KnowledgeCategoryId =
  | 'marketing_books'
  | 'management_books'
  | 'psychology_books'
  | 'industry_knowledge'
  | 'writing_style'
  | 'benchmark_articles';

export function isBookKnowledgeCategory(id: KnowledgeCategoryId): boolean {
  return (
    id === 'marketing_books' ||
    id === 'management_books' ||
    id === 'psychology_books'
  );
}

export interface KnowledgeCategoryMeta {
  id: KnowledgeCategoryId;
  orderNumber: number;
  title: string;
  subtitle: string;
  badge?: string;
  roleDescription: string;
  mandatoryForResearch: boolean;
}

export const KNOWLEDGE_CATEGORIES: KnowledgeCategoryMeta[] = [
  {
    id: 'marketing_books',
    orderNumber: 1,
    title: 'Sách Marketing và chiến lược thương hiệu',
    subtitle: 'Tư duy định vị, giá trị, cạnh tranh & thương hiệu',
    badge: 'TRI THỨC CỐT LÕI',
    roleDescription:
      'Xây dựng khung tư duy Marketing, mô hình chiến lược, định vị thương hiệu và lý thuyết nền tảng.',
    mandatoryForResearch: true,
  },
  {
    id: 'management_books',
    orderNumber: 2,
    title: 'Sách quản trị, kinh doanh và tổ chức',
    subtitle: 'Vận hành, lãnh đạo, ra quyết định & hệ thống',
    badge: 'TRI THỨC QUẢN TRỊ',
    roleDescription:
      'Khai thác nguyên lý quản trị doanh nghiệp, năng lực tổ chức, chuỗi giá trị và quan hệ đối tác.',
    mandatoryForResearch: false,
  },
  {
    id: 'psychology_books',
    orderNumber: 3,
    title: 'Tâm lý học, hành vi khách hàng và giao tiếp',
    subtitle: 'Nhận thức, niềm tin, thuyết phục & ra quyết định',
    badge: 'TRI THỨC HÀNH VI',
    roleDescription:
      'Phân tích động cơ, rào cản tâm lý, sai lệch nhận thức và cơ chế tạo niềm tin trong giao tiếp.',
    mandatoryForResearch: false,
  },
  {
    id: 'industry_knowledge',
    orderNumber: 4,
    title: 'Kiến thức ngành và doanh nghiệp',
    subtitle: 'Vật liệu, quy trình sản xuất, thông số & thực tế B2B',
    roleDescription:
      'Đảm bảo độ chính xác khi bài viết đề cập đến doanh nghiệp, sản phẩm hoặc bối cảnh ngành.',
    mandatoryForResearch: false,
  },
  {
    id: 'writing_style',
    orderNumber: 5,
    title: 'Văn phong ưa thích',
    subtitle: 'Giọng văn, nhịp điệu, cách lập luận & điều cần tránh',
    roleDescription:
      'Hình thành bộ quy tắc diễn đạt, dẫn dắt và chống sáo rỗng; không trích làm kiến thức ngành.',
    mandatoryForResearch: true,
  },
  {
    id: 'benchmark_articles',
    orderNumber: 6,
    title: 'Bài viết chuẩn mực',
    subtitle: 'Kỹ thuật mở bài, triển khai, phản biện & kết bài',
    roleDescription:
      'Học cấu trúc lập luận và kết hợp lý thuyết với thực tiễn mà không sao chép câu chữ.',
    mandatoryForResearch: true,
  },
];

export type ContentDomainId =
  | 'auto'
  | 'marketing_strategy'
  | 'brand_positioning'
  | 'business_management'
  | 'business_strategy'
  | 'b2b_marketing'
  | 'customer_behavior'
  | 'partner_relations'
  | 'competition_value'
  | 'trust_communication'
  | 'people_leadership'
  | 'business_mindset';

export const CONTENT_DOMAINS: Array<{ id: ContentDomainId; label: string }> = [
  { id: 'auto', label: 'Tự do toàn thư viện (AI chủ động)' },
  { id: 'marketing_strategy', label: 'Marketing & Chiến lược Marketing' },
  { id: 'brand_positioning', label: 'Thương hiệu & Định vị' },
  { id: 'business_management', label: 'Quản trị doanh nghiệp' },
  { id: 'business_strategy', label: 'Chiến lược kinh doanh' },
  { id: 'b2b_marketing', label: 'Marketing B2B' },
  { id: 'customer_behavior', label: 'Hành vi khách hàng & Tâm lý' },
  { id: 'partner_relations', label: 'Quan hệ khách hàng & Nhà cung cấp' },
  { id: 'competition_value', label: 'Chiến lược cạnh tranh & Giá trị - Giá bán' },
  { id: 'trust_communication', label: 'Truyền thông & Marketing cá nhân' },
  { id: 'people_leadership', label: 'Năng lực tổ chức, Con người & Lãnh đạo' },
  { id: 'business_mindset', label: 'Quản trị nội dung & Quan sát thị trường' },
];

export type ResearchDepthLevel = 'overview' | 'analytical' | 'deep_essay';

export type DriveConnectionStatus = 'disconnected' | 'connected' | 'syncing' | 'error';

export type CategoryAnalysisStatus =
  | 'idle'
  | 'analyzing'
  | 'analyzed'
  | 'confirmed'
  | 'error';

export interface DriveCategoryScanStats {
  totalRemote: number;
  textPdfCount: number;
  scannedPdfCount: number;
  corruptedCount: number;
  duplicateCount: number;
  otherSupportedCount: number;
  unsupportedCount: number;
  newCount: number;
  modifiedCount: number;
  unchangedCount: number;
  removedCount: number;
  needReprocessCount: number;
}

export interface DriveCategoryConnection {
  categoryId: KnowledgeCategoryId;
  folderId: string;
  folderName: string;
  folderUrl: string;
  status: DriveConnectionStatus;
  lastSyncedAt: number | null;
  lastScannedAt?: number | null;
  lastAnalyzedAt: number | null;
  analysisStatus: CategoryAnalysisStatus;
  totalFiles: number;
  processedSuccessCount: number;
  errorCount: number;
  removedCount: number;
  lastError?: string;
  knowledgeVersion: number;
  scanStats?: DriveCategoryScanStats;
}

export type KnowledgeDocumentFormat = 'pdf' | 'docx' | 'txt' | 'gdoc' | 'unsupported';

export type KnowledgePdfKind =
  | 'text_pdf'
  | 'scanned_pdf'
  | 'corrupted_pdf'
  | 'duplicate_pdf'
  | 'non_pdf';

export type KnowledgeOcrStatus =
  | 'not_needed'
  | 'pending'
  | 'queued'
  | 'running'
  | 'success'
  | 'low_quality'
  | 'failed'
  | 'paused';

export type KnowledgeFileProcessingStatus =
  | 'pending'
  | 'processed'
  | 'scan_unreadable'
  | 'unsupported'
  | 'error'
  | 'removed';

/** Lớp 2 – Thực thể 1: KnowledgeDocuments */
export interface KnowledgeFileRecord {
  id: string;
  driveFileId: string;
  folderId: string;
  folderPath?: string;
  categoryId: KnowledgeCategoryId;
  name: string;
  mimeType: string;
  format: KnowledgeDocumentFormat;
  pdfKind?: KnowledgePdfKind;
  md5Checksum?: string;
  duplicateOfFileId?: string;
  duplicateOfName?: string;
  docVersion?: number;
  needReprocess?: boolean;
  ocrStatus?: KnowledgeOcrStatus;
  ocrPriority?: 'high' | 'normal' | 'low';
  textSampleChars?: number;
  sizeBytes: number;
  modifiedTime: string;
  contentHash: string;
  bookTitle?: string;
  author?: string;
  pageCount?: number;
  chapterHeadings?: string[];
  chunkCount: number;
  charCount: number;
  processingStatus: KnowledgeFileProcessingStatus;
  processingError?: string;
  analysisStatus: 'idle' | 'analyzed' | 'confirmed' | 'error';
  analysisError?: string;
  lastSyncedAt: number;
  lastCheckedAt?: number;
  analyzedAt?: number;
  webViewLink?: string;
  isRemovedFromDrive?: boolean;
  removedAt?: number;
}

export interface KnowledgeChunkRecord {
  id: string;
  fileId: string;
  categoryId: KnowledgeCategoryId;
  docTitle: string;
  author?: string;
  chapter?: string;
  pageStart?: number;
  pageEnd?: number;
  chunkIndex: number;
  text: string;
}

export interface EditableKnowledgeRule {
  id: string;
  text: string;
  confirmed: boolean;
  sourceDocTitle?: string;
  sourceFileId?: string;
  sourcePageRange?: string;
}

/** Lớp 2 – Thực thể 2: KnowledgeProfiles */
export interface BookKnowledgeProfile {
  fileId: string;
  categoryId?: KnowledgeCategoryId;
  bookTitle: string;
  author: string;
  schoolsOfThought?: string[];
  mainThemes: string[];
  keyChapters: Array<{ title: string; summary: string }>;
  conceptsAndModels: string[];
  coreArguments: string[];
  conceptRelations: string[];
  practicalApplications: string[];
  potentialArticleTopics: string[];
  sourceUrl?: string;
  confirmed: boolean;
  updatedAt: number;
}

export interface WritingStyleSynthesis {
  voiceToneRules: EditableKnowledgeRule[];
  argumentationRules: EditableKnowledgeRule[];
  storytellingRules: EditableKnowledgeRule[];
  rhythmRules: EditableKnowledgeRule[];
  exampleRules: EditableKnowledgeRule[];
  transitionAndClosingRules: EditableKnowledgeRule[];
  antiPatternsToAvoid: EditableKnowledgeRule[];
  updatedAt: number;
}

export interface BenchmarkArticleSynthesis {
  openingTechniques: EditableKnowledgeRule[];
  argumentDevelopment: EditableKnowledgeRule[];
  exampleIntegration: EditableKnowledgeRule[];
  counterArgumentStyle: EditableKnowledgeRule[];
  paragraphTransitions: EditableKnowledgeRule[];
  closingTechniques: EditableKnowledgeRule[];
  depthAndTheoryPractice: EditableKnowledgeRule[];
  updatedAt: number;
}

export interface IndustryKnowledgeSynthesis {
  verifiedFacts: EditableKnowledgeRule[];
  technicalTerms: EditableKnowledgeRule[];
  specifications: EditableKnowledgeRule[];
  applicableConditions: EditableKnowledgeRule[];
  updatedAt: number;
}

export interface KnowledgeSynthesisStore {
  bookProfiles: Record<string, BookKnowledgeProfile>;
  writingStyle: WritingStyleSynthesis;
  benchmarkArticles: BenchmarkArticleSynthesis;
  industryKnowledge: IndustryKnowledgeSynthesis;
}

export interface SourceKnowledgeCitation {
  excerpt: string;
  docTitle: string;
  author?: string;
  chapter?: string;
  pageRange?: string;
  categoryId: KnowledgeCategoryId;
  fileId?: string;
}

export interface ThreeWayKnowledgeBasis {
  sourceKnowledge: SourceKnowledgeCitation[];
  aiInferences: string[];
  verifiedCompanyFacts: string[];
}

export type TopicStatus =
  | 'proposed'
  | 'approved'
  | 'rejected'
  | 'archived'
  | 'in_article';

export type TopicUsageStatus = 'unused' | 'planned' | 'drafted' | 'published';

export type TopicLevelScale = 'high' | 'medium' | 'low';

export type TopicDuplicationLevel = 'none' | 'low' | 'medium' | 'high';

export type ResearchScopeMode =
  | 'entire_library'
  | 'category'
  | 'specific_problem'
  | 'expand_topic'
  | 'missing_angles';

export type ResearchTargetCountPreset = 50 | 100 | 200 | 300;

/** Lớp 3 – Thực thể 3: ResearchBatches */
export interface ResearchBatchRecord {
  id: string;
  scopeMode: ResearchScopeMode;
  targetCategoryId?: KnowledgeCategoryId;
  sourceTopicId?: string;
  domain: ContentDomainId;
  depth: ResearchDepthLevel;
  targetCount: number;
  chunkSize: number;
  currentChunkIndex: number;
  totalChunks: number;
  completedCount: number;
  generatedRawCount: number;
  dedupRejectedCount: number;
  savedTopicIds: string[];
  status: 'idle' | 'running' | 'paused' | 'completed' | 'error';
  userHint?: string;
  includeIndustryContext?: boolean;
  apiCallsUsed: number;
  tokensUsed: number;
  errorMessage?: string;
  createdAt: number;
  updatedAt: number;
}

export interface TopicDuplicateWarning {
  matchedTopicId: string;
  matchedTitle: string;
  similarityScore: number;
  reason: string;
}

/** Lớp 3 – Thực thể 4: TopicBank (Đầy đủ 18 trường chuẩn hóa) */
export interface ContentTopicProfile {
  id: string;
  title: string;
  categoryGroup?: KnowledgeCategoryId;
  domain: string;
  coreProblem: string;
  coreQuestion?: string;
  angle: string;
  centralThesis: string;
  supportingArguments?: string[];
  examplesOrScenarios?: string[];
  knowledgeBasis: ThreeWayKnowledgeBasis;
  developmentOutline: string[];
  targetAudience?: string;
  communicationGoal?: string;
  brandRelevance: string;
  articlePotential: string;
  depthLevel?: ResearchDepthLevel;
  videoPotential?: TopicLevelScale;
  priority?: TopicLevelScale;
  missingDataWarnings: string[];
  status: TopicStatus;
  usageStatus?: TopicUsageStatus;
  duplicationLevel?: TopicDuplicationLevel;
  editorialNotes?: string;
  batchId?: string;
  version?: number;
  parentTopicId?: string;
  researchMode: 'auto' | 'guided';
  userHint?: string;
  knowledgeVersionSnapshot: number;
  duplicateWarning?: TopicDuplicateWarning;
  createdAt: number;
  updatedAt: number;
}

/** Lớp 3 – Thực thể 5: TopicVersions */
export interface TopicVersionRecord {
  id: string;
  topicId: string;
  version: number;
  title: string;
  domain?: string;
  coreProblem: string;
  coreQuestion?: string;
  centralThesis: string;
  angle: string;
  supportingArguments?: string[];
  examplesOrScenarios?: string[];
  developmentOutline: string[];
  targetAudience?: string;
  communicationGoal?: string;
  brandRelevance?: string;
  articlePotential?: string;
  editorialNotes?: string;
  changeSummary: string;
  createdAt: number;
}

export type ContentPlanChannel =
  | 'facebook_personal'
  | 'fanpage'
  | 'linkedin'
  | 'video_short'
  | 'article_series';

export const CONTENT_PLAN_CHANNELS: Array<{ id: ContentPlanChannel; label: string }> = [
  { id: 'facebook_personal', label: 'Facebook cá nhân' },
  { id: 'fanpage', label: 'Fanpage doanh nghiệp' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'video_short', label: 'Kịch bản Video' },
  { id: 'article_series', label: 'Chuỗi bài viết' },
];

export type ContentPlanWorkflowStatus =
  | 'proposed'
  | 'approved'
  | 'planned'
  | 'writing'
  | 'reviewing'
  | 'ready'
  | 'published'
  | 'archived';

export const CONTENT_PLAN_STATUSES: Array<{
  id: ContentPlanWorkflowStatus;
  label: string;
  tone: string;
}> = [
  { id: 'proposed', label: 'Đề xuất mới', tone: 'text-sky-300' },
  { id: 'approved', label: 'Đã duyệt', tone: 'text-emerald-300' },
  { id: 'planned', label: 'Đưa vào kế hoạch', tone: 'text-[#E4B872]' },
  { id: 'writing', label: 'Đang viết', tone: 'text-indigo-300' },
  { id: 'reviewing', label: 'Đang biên tập', tone: 'text-amber-300' },
  { id: 'ready', label: 'Sẵn sàng đăng', tone: 'text-teal-300' },
  { id: 'published', label: 'Đã xuất bản', tone: 'text-emerald-400' },
  { id: 'archived', label: 'Lưu trữ', tone: 'text-[#9CA3AF]' },
];

/** Lớp 4 – Thực thể 6: ContentPlans */
export interface ContentPlanRecord {
  id: string;
  topicId: string;
  topicTitle: string;
  categoryGroup: KnowledgeCategoryId;
  weekLabel: string;
  monthLabel: string;
  plannedDate: string; // YYYY-MM-DD
  targetChannel: ContentPlanChannel;
  assignee: string;
  workflowStatus: ContentPlanWorkflowStatus;
  linkedArticleId?: string;
  duplicateWarning?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
}

export type ArticlePlatformTarget =
  | 'facebook_personal'
  | 'fanpage'
  | 'linkedin'
  | 'video_script'
  | 'short_caption'
  | 'article_series'
  | 'tiktok';

export const ARTICLE_PLATFORM_OPTIONS: Array<{
  id: ArticlePlatformTarget;
  label: string;
}> = [
  { id: 'facebook_personal', label: 'Facebook cá nhân' },
  { id: 'fanpage', label: 'Fanpage doanh nghiệp' },
  { id: 'linkedin', label: 'LinkedIn' },
  { id: 'video_script', label: 'Kịch bản video' },
  { id: 'short_caption', label: 'Caption ngắn' },
  { id: 'article_series', label: 'Chuỗi bài viết' },
];

export interface PlatformArticleVersion {
  platform: ArticlePlatformTarget;
  headline: string;
  hook: string;
  body: string;
  cta?: string;
  hashtags?: string[];
  notes?: string;
  updatedAt: number;
}

export interface ArticleRevisionSnapshot {
  id: string;
  at: number;
  summary: string;
  masterTitle: string;
  masterSubtitle?: string;
  masterContent: string;
}

export interface VisualBriefDraft {
  headline: string;
  subtext: string;
  visualConcept: string;
  aspectRatio: '1:1' | '4:5' | '16:9';
  promptText: string;
}

export type ArticleWorkflowStatus =
  | 'draft'
  | 'reviewing'
  | 'approved'
  | 'published'
  | 'archived';

/** Lớp 4 – Thực thể 7: Articles */
export interface ContentArticleRecord {
  id: string;
  topicId: string;
  topicTitle: string;
  domain: string;
  status: ArticleWorkflowStatus;
  masterTitle: string;
  masterSubtitle: string;
  masterContent: string;
  centralThesis: string;
  referencesUsed: ThreeWayKnowledgeBasis;
  appliedStyleRules: string[];
  appliedBenchmarkPatterns: string[];
  missingCategoryWarnings: string[];
  platformVersions: Partial<Record<ArticlePlatformTarget, PlatformArticleVersion>>;
  visualBrief?: VisualBriefDraft;
  linkedMessageId?: string;
  linkedPlanId?: string;
  contentPlanId?: string;
  knowledgeVersionSnapshot: number;
  revisions: ArticleRevisionSnapshot[];
  publishedNotes?: string;
  publishedAt?: number;
  createdAt: number;
  updatedAt: number;
}

/** Lớp 4 – Thực thể 8: PublicationRecords */
export interface PublicationRecord {
  id: string;
  articleId: string;
  planId?: string;
  topicId: string;
  channel: ContentPlanChannel;
  versionNumber: number;
  publishedTitle: string;
  publishedUrl?: string;
  scheduledAt?: string;
  publishedAt: number;
  status: 'scheduled' | 'published' | 'archived';
  notes?: string;
  createdAt: number;
}

/** Theo dõi chi phí & Quota Gemini (Free-First Guard) */
export interface GeminiUsageStats {
  totalCalls: number;
  sessionCalls: number;
  dailyDate: string; // YYYY-MM-DD
  dailyCalls: number;
  dailyInputTokens: number;
  dailyOutputTokens: number;
  dailyTotalTokens: number;
  dailyCallLimit: number;
  dailyTokenLimit: number;
  lastModel: string;
  lastError?: string;
  updatedAt: number;
}

export interface ContentAuditLogEntry {
  id: string;
  at: number;
  action: string;
  detail: string;
}

export interface KnowledgeSearchHit {
  id: string;
  kind: 'book_profile' | 'rule' | 'chunk';
  categoryId: KnowledgeCategoryId;
  docTitle: string;
  author?: string;
  chapter?: string;
  pageRange?: string;
  fileId?: string;
  excerpt: string;
  score: number;
}

export interface ContentRdDashboardState {
  connections: Record<KnowledgeCategoryId, DriveCategoryConnection>;
  files: KnowledgeFileRecord[];
  synthesis: KnowledgeSynthesisStore;
  researchBatches: ResearchBatchRecord[];
  topics: ContentTopicProfile[];
  topicVersions: TopicVersionRecord[];
  contentPlans: ContentPlanRecord[];
  articles: ContentArticleRecord[];
  publicationRecords: PublicationRecord[];
  usageStats: GeminiUsageStats;
  auditLogs: ContentAuditLogEntry[];
  globalKnowledgeVersion: number;
}

export interface BridgedLocalKnowledgeSnippet {
  id: string;
  title: string;
  summary: string;
  keyFacts: string[];
  keywords: string[];
  toneNotes: string;
  isWritingStyleGuide: boolean;
}
