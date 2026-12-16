import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
  type Firestore,
} from 'firebase/firestore';
import {
  isBookKnowledgeCategory,
  KNOWLEDGE_CATEGORIES,
  type BenchmarkArticleSynthesis,
  type BookKnowledgeProfile,
  type ContentArticleRecord,
  type ContentPlanRecord,
  type ContentRdDashboardState,
  type ContentTopicProfile,
  type DriveCategoryConnection,
  type EditableKnowledgeRule,
  type IndustryKnowledgeSynthesis,
  type KnowledgeCategoryId,
  type KnowledgeFileRecord,
  type PublicationRecord,
  type ResearchBatchRecord,
  type TopicVersionRecord,
  type WritingStyleSynthesis,
} from '../content-rd/types';
import {
  getFirebaseAuth,
  getFirebaseDb,
  handleFirestoreError,
  OperationType,
  testFirestoreConnection,
} from './firebaseClient';

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'item'): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 128);
  return cleaned.length > 0 ? cleaned : `${fallbackPrefix}_default`;
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

interface ExistingDocMeta {
  createdAt?: unknown;
  status?: string;
}

async function fetchExistingMetaMap(
  db: Firestore,
  uid: string,
  subcollection: string
): Promise<Map<string, ExistingDocMeta>> {
  const path = `users/${uid}/${subcollection}`;
  const map = new Map<string, ExistingDocMeta>();
  try {
    const q = query(
      collection(db, 'users', uid, subcollection),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const snap = await getDocs(q);
    snap.forEach((docSnap) => {
      const data = docSnap.data();
      map.set(docSnap.id, {
        createdAt: data.createdAt,
        status: typeof data.status === 'string' ? data.status : undefined,
      });
    });
    return map;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

interface BatchWriteOp {
  path: string;
  data: Record<string, unknown>;
}

async function commitWriteOpsInChunks(
  db: Firestore,
  ops: BatchWriteOp[]
): Promise<void> {
  const CHUNK_LIMIT = 400;
  for (let i = 0; i < ops.length; i += CHUNK_LIMIT) {
    const slice = ops.slice(i, i + CHUNK_LIMIT);
    const batch = writeBatch(db);
    for (const op of slice) {
      const ref = doc(db, op.path);
      batch.set(ref, op.data);
    }
    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, slice[0]?.path || 'batch');
    }
  }
}

export interface FirestoreSyncSummary {
  syncedAt: number;
  docsCount: number;
  profilesCount: number;
  topicsCount: number;
  plansCount: number;
  articlesCount: number;
  publicationsCount: number;
}

export async function syncContentRdStateToFirestore(
  state: ContentRdDashboardState
): Promise<FirestoreSyncSummary> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Cần đăng nhập Google trước khi đồng bộ lên Firestore.');
  }
  if (!user.emailVerified) {
    throw new Error('Tài khoản Google chưa xác minh email (email_verified).');
  }

  await testFirestoreConnection();
  const db = getFirebaseDb();
  const uid = sanitizeFirestoreId(user.uid, 'user');

  // 1. Summary metadata doc
  const summaryPath = `users/${uid}/contentState/summary`;
  try {
    await setDoc(doc(db, summaryPath), {
      ownerId: uid,
      globalKnowledgeVersion: Math.max(1, state.globalKnowledgeVersion || 1),
      connectionsMap: stripUndefinedDeep(state.connections),
      usageStats: stripUndefinedDeep(state.usageStats),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, summaryPath);
  }

  // 2. Read existing doc createdAt timestamps to satisfy `incoming().createdAt == existing().createdAt`
  const [
    existingDocs,
    existingProfiles,
    existingBatches,
    existingTopics,
    existingVersions,
    existingPlans,
    existingArticles,
    existingPubs,
  ] = await Promise.all([
    fetchExistingMetaMap(db, uid, 'knowledgeDocuments'),
    fetchExistingMetaMap(db, uid, 'knowledgeProfiles'),
    fetchExistingMetaMap(db, uid, 'researchBatches'),
    fetchExistingMetaMap(db, uid, 'topicBank'),
    fetchExistingMetaMap(db, uid, 'topicVersions'),
    fetchExistingMetaMap(db, uid, 'contentPlans'),
    fetchExistingMetaMap(db, uid, 'articles'),
    fetchExistingMetaMap(db, uid, 'publicationRecords'),
  ]);

  // 3. Parent collections first
  const parentOps: BatchWriteOp[] = [];

  // KnowledgeDocuments (supports ~500+ PDFs cleanly via chunked batches)
  const filesToSync: KnowledgeFileRecord[] = state.files.slice(0, 600);
  for (const file of filesToSync) {
    const docId = sanitizeFirestoreId(file.id, 'doc');
    const prev = existingDocs.get(docId);
    const record: Record<string, unknown> = {
      id: docId,
      ownerId: uid,
      categoryId: file.categoryId,
      name: (file.name || 'Tài liệu').slice(0, 512),
      processingStatus: (file.processingStatus || 'pending').slice(0, 40),
      analysisStatus: (file.analysisStatus || 'idle').slice(0, 40),
      payload: stripUndefinedDeep(file),
      createdAt: prev?.createdAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (file.pdfKind) record.pdfKind = file.pdfKind.slice(0, 40);
    if (file.ocrStatus) record.ocrStatus = file.ocrStatus.slice(0, 40);
    parentOps.push({
      path: `users/${uid}/knowledgeDocuments/${docId}`,
      data: record,
    });
  }

  // KnowledgeProfiles (Book profiles + 3 rule syntheses)
  let profilesCount = 0;
  const bookProfiles = Object.values(state.synthesis.bookProfiles || {});
  for (const bp of bookProfiles) {
    const profileId = sanitizeFirestoreId(`book_${bp.fileId}`, 'prof');
    const catId: KnowledgeCategoryId =
      bp.categoryId && isBookKnowledgeCategory(bp.categoryId)
        ? bp.categoryId
        : 'marketing_books';
    const prev = existingProfiles.get(profileId);
    parentOps.push({
      path: `users/${uid}/knowledgeProfiles/${profileId}`,
      data: {
        id: profileId,
        ownerId: uid,
        profileType: 'book_profile',
        categoryId: catId,
        title: (bp.bookTitle || 'Hồ sơ sách').slice(0, 512),
        confirmed: Boolean(bp.confirmed),
        payload: stripUndefinedDeep(bp),
        createdAt: prev?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    profilesCount += 1;
  }

  const ruleProfiles: Array<{
    id: string;
    profileType: 'writing_style' | 'benchmark_articles' | 'industry_knowledge';
    categoryId: KnowledgeCategoryId;
    title: string;
    confirmed: boolean;
    payload: unknown;
  }> = [
    {
      id: 'sys_writing_style',
      profileType: 'writing_style',
      categoryId: 'writing_style',
      title: 'Hồ sơ Văn phong ưa thích',
      confirmed: state.connections.writing_style?.analysisStatus === 'confirmed',
      payload: state.synthesis.writingStyle,
    },
    {
      id: 'sys_benchmark_articles',
      profileType: 'benchmark_articles',
      categoryId: 'benchmark_articles',
      title: 'Hồ sơ Bài viết chuẩn mực',
      confirmed: state.connections.benchmark_articles?.analysisStatus === 'confirmed',
      payload: state.synthesis.benchmarkArticles,
    },
    {
      id: 'sys_industry_knowledge',
      profileType: 'industry_knowledge',
      categoryId: 'industry_knowledge',
      title: 'Hồ sơ Kiến thức ngành & Doanh nghiệp',
      confirmed: state.connections.industry_knowledge?.analysisStatus === 'confirmed',
      payload: state.synthesis.industryKnowledge,
    },
  ];

  for (const rp of ruleProfiles) {
    const prev = existingProfiles.get(rp.id);
    parentOps.push({
      path: `users/${uid}/knowledgeProfiles/${rp.id}`,
      data: {
        id: rp.id,
        ownerId: uid,
        profileType: rp.profileType,
        categoryId: rp.categoryId,
        title: rp.title,
        confirmed: rp.confirmed,
        payload: stripUndefinedDeep(rp.payload),
        createdAt: prev?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    profilesCount += 1;
  }

  // ResearchBatches
  for (const batchItem of state.researchBatches.slice(0, 100)) {
    const batchId = sanitizeFirestoreId(batchItem.id, 'batch');
    const prev = existingBatches.get(batchId);
    if (prev?.status === 'completed') {
      continue;
    }
    parentOps.push({
      path: `users/${uid}/researchBatches/${batchId}`,
      data: {
        id: batchId,
        ownerId: uid,
        scopeMode: (batchItem.scopeMode || 'entire_library').slice(0, 64),
        targetCount: Math.max(1, Math.min(500, batchItem.targetCount || 100)),
        completedCount: Math.max(0, batchItem.completedCount || 0),
        status: batchItem.status || 'completed',
        payload: stripUndefinedDeep(batchItem),
        createdAt: prev?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  // TopicBank (supports 300+ topic banks cleanly via chunked batches)
  const validTopicIdSet = new Set<string>();
  for (const topic of state.topics.slice(0, 600)) {
    const topicId = sanitizeFirestoreId(topic.id, 'topic');
    validTopicIdSet.add(topicId);
    const prev = existingTopics.get(topicId);
    const categoryGroup: KnowledgeCategoryId = KNOWLEDGE_CATEGORIES.some(
      (c) => c.id === topic.categoryGroup
    )
      ? (topic.categoryGroup as KnowledgeCategoryId)
      : 'marketing_books';

    parentOps.push({
      path: `users/${uid}/topicBank/${topicId}`,
      data: {
        id: topicId,
        ownerId: uid,
        title: (topic.title || 'Chủ đề chưa đặt tên').slice(0, 512),
        categoryGroup,
        status: topic.status || 'proposed',
        usageStatus: topic.usageStatus || 'unused',
        payload: stripUndefinedDeep(topic),
        createdAt: prev?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  // Articles
  const validArticleIdSet = new Set<string>();
  for (const art of state.articles.slice(0, 300)) {
    const articleId = sanitizeFirestoreId(art.id, 'art');
    const topicId = sanitizeFirestoreId(art.topicId, 'topic');
    validArticleIdSet.add(articleId);
    const prev = existingArticles.get(articleId);
    parentOps.push({
      path: `users/${uid}/articles/${articleId}`,
      data: {
        id: articleId,
        ownerId: uid,
        topicId,
        status: art.status || 'draft',
        masterTitle: (art.masterTitle || 'Bài viết').slice(0, 512),
        payload: stripUndefinedDeep(art),
        createdAt: prev?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
  }

  await commitWriteOpsInChunks(db, parentOps);

  // 4. Child collections (referencing parent TopicBank / Articles via existsAfter in rules)
  const childOps: BatchWriteOp[] = [];

  for (const ver of state.topicVersions.slice(0, 300)) {
    const versionId = sanitizeFirestoreId(ver.id, 'tver');
    const topicId = sanitizeFirestoreId(ver.topicId, 'topic');
    if (existingVersions.has(versionId)) continue; // immutable in firestore.rules
    if (!validTopicIdSet.has(topicId) && !existingTopics.has(topicId)) continue;
    childOps.push({
      path: `users/${uid}/topicVersions/${versionId}`,
      data: {
        id: versionId,
        ownerId: uid,
        topicId,
        version: Math.max(1, ver.version || 1),
        payload: stripUndefinedDeep(ver),
        createdAt: serverTimestamp(),
      },
    });
  }

  let plansCount = 0;
  for (const plan of state.contentPlans.slice(0, 300)) {
    const planId = sanitizeFirestoreId(plan.id, 'plan');
    const topicId = sanitizeFirestoreId(plan.topicId, 'topic');
    if (!validTopicIdSet.has(topicId) && !existingTopics.has(topicId)) continue;
    const prev = existingPlans.get(planId);
    childOps.push({
      path: `users/${uid}/contentPlans/${planId}`,
      data: {
        id: planId,
        ownerId: uid,
        topicId,
        workflowStatus: plan.workflowStatus || 'planned',
        plannedDate: (plan.plannedDate || '').slice(0, 32),
        payload: stripUndefinedDeep(plan),
        createdAt: prev?.createdAt ?? serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    });
    plansCount += 1;
  }

  let publicationsCount = 0;
  for (const pub of state.publicationRecords.slice(0, 300)) {
    const pubId = sanitizeFirestoreId(pub.id, 'pub');
    const articleId = sanitizeFirestoreId(pub.articleId, 'art');
    const topicId = sanitizeFirestoreId(pub.topicId, 'topic');
    if (existingPubs.has(pubId)) continue; // immutable in firestore.rules
    if (!validArticleIdSet.has(articleId) && !existingArticles.has(articleId)) continue;
    childOps.push({
      path: `users/${uid}/publicationRecords/${pubId}`,
      data: {
        id: pubId,
        ownerId: uid,
        articleId,
        topicId,
        channel: (pub.channel || 'fanpage').slice(0, 64),
        status: pub.status || 'published',
        payload: stripUndefinedDeep(pub),
        createdAt: serverTimestamp(),
      },
    });
    publicationsCount += 1;
  }

  await commitWriteOpsInChunks(db, childOps);

  return {
    syncedAt: Date.now(),
    docsCount: filesToSync.length,
    profilesCount,
    topicsCount: validTopicIdSet.size,
    plansCount,
    articlesCount: validArticleIdSet.size,
    publicationsCount,
  };
}

export async function fetchCloudSummaryCountsFromFirestore(): Promise<{
  exists: boolean;
  globalKnowledgeVersion?: number;
  topicsCount: number;
  plansCount: number;
  articlesCount: number;
  profilesCount: number;
} | null> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const db = getFirebaseDb();
  const uid = sanitizeFirestoreId(user.uid, 'user');
  const summaryPath = `users/${uid}/contentState/summary`;

  try {
    const summarySnap = await getDoc(doc(db, summaryPath));
    const [profilesSnap, topicsSnap, plansSnap, articlesSnap] = await Promise.all([
      getDocs(query(collection(db, 'users', uid, 'knowledgeProfiles'), where('ownerId', '==', uid), limit(1000))),
      getDocs(query(collection(db, 'users', uid, 'topicBank'), where('ownerId', '==', uid), limit(1000))),
      getDocs(query(collection(db, 'users', uid, 'contentPlans'), where('ownerId', '==', uid), limit(1000))),
      getDocs(query(collection(db, 'users', uid, 'articles'), where('ownerId', '==', uid), limit(1000))),
    ]);

    return {
      exists: summarySnap.exists(),
      globalKnowledgeVersion: summarySnap.exists()
        ? Number(summarySnap.data().globalKnowledgeVersion || 1)
        : undefined,
      profilesCount: profilesSnap.size,
      topicsCount: topicsSnap.size,
      plansCount: plansSnap.size,
      articlesCount: articlesSnap.size,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, summaryPath);
  }
}

export async function restoreContentRdFromFirestore(
  baseState: ContentRdDashboardState
): Promise<ContentRdDashboardState> {
  const auth = getFirebaseAuth();
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    throw new Error('Cần đăng nhập Google đã xác minh email để khôi phục từ Firestore.');
  }

  const db = getFirebaseDb();
  const uid = sanitizeFirestoreId(user.uid, 'user');

  const pullCollection = async <T>(subcollection: string): Promise<T[]> => {
    const path = `users/${uid}/${subcollection}`;
    try {
      const q = query(
        collection(db, 'users', uid, subcollection),
        where('ownerId', '==', uid),
        limit(1000)
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => d.data().payload as T).filter(Boolean);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, path);
    }
  };

  let nextConnections = { ...baseState.connections };
  let nextGlobalVersion = baseState.globalKnowledgeVersion || 1;
  try {
    const summarySnap = await getDoc(doc(db, `users/${uid}/contentState/summary`));
    if (summarySnap.exists()) {
      const sData = summarySnap.data() as {
        globalKnowledgeVersion?: number;
        connectionsMap?: Partial<Record<KnowledgeCategoryId, DriveCategoryConnection>>;
      };
      if (typeof sData.globalKnowledgeVersion === 'number') {
        nextGlobalVersion = Math.max(nextGlobalVersion, sData.globalKnowledgeVersion);
      }
      if (sData.connectionsMap) {
        const mergedConns = { ...nextConnections };
        for (const cat of KNOWLEDGE_CATEGORIES) {
          const remoteConn = sData.connectionsMap[cat.id];
          const localConn = mergedConns[cat.id];
          if (!remoteConn) continue;
          if (
            localConn.status === 'disconnected' ||
            (remoteConn.status === 'connected' &&
              (remoteConn.lastSyncedAt || 0) >= (localConn.lastSyncedAt || 0))
          ) {
            mergedConns[cat.id] = { ...localConn, ...remoteConn };
          }
        }
        nextConnections = mergedConns;
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}/contentState/summary`);
  }

  const [files, topics, versions, plans, articles, pubs, batches] = await Promise.all([
    pullCollection<KnowledgeFileRecord>('knowledgeDocuments'),
    pullCollection<ContentTopicProfile>('topicBank'),
    pullCollection<TopicVersionRecord>('topicVersions'),
    pullCollection<ContentPlanRecord>('contentPlans'),
    pullCollection<ContentArticleRecord>('articles'),
    pullCollection<PublicationRecord>('publicationRecords'),
    pullCollection<ResearchBatchRecord>('researchBatches'),
  ]);

  const mergeById = <T extends { id: string }>(local: T[], remote: T[]): T[] => {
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

  const nextProfiles = { ...baseState.synthesis.bookProfiles };
  let nextWritingStyle: WritingStyleSynthesis = { ...baseState.synthesis.writingStyle };
  let nextBenchmarkArticles: BenchmarkArticleSynthesis = {
    ...baseState.synthesis.benchmarkArticles,
  };
  let nextIndustryKnowledge: IndustryKnowledgeSynthesis = {
    ...baseState.synthesis.industryKnowledge,
  };

  try {
    const profQ = query(
      collection(db, 'users', uid, 'knowledgeProfiles'),
      where('ownerId', '==', uid),
      limit(1000)
    );
    const profSnap = await getDocs(profQ);
    profSnap.forEach((docSnap) => {
      const d = docSnap.data();
      if (d.profileType === 'book_profile' && d.payload?.fileId) {
        const bp = d.payload as BookKnowledgeProfile;
        nextProfiles[bp.fileId] = bp;
      } else if (d.profileType === 'writing_style' && d.payload) {
        const remote = d.payload as Partial<WritingStyleSynthesis>;
        nextWritingStyle = {
          voiceToneRules: mergeRules(nextWritingStyle.voiceToneRules, remote.voiceToneRules),
          argumentationRules: mergeRules(nextWritingStyle.argumentationRules, remote.argumentationRules),
          storytellingRules: mergeRules(nextWritingStyle.storytellingRules, remote.storytellingRules),
          rhythmRules: mergeRules(nextWritingStyle.rhythmRules, remote.rhythmRules),
          exampleRules: mergeRules(nextWritingStyle.exampleRules, remote.exampleRules),
          transitionAndClosingRules: mergeRules(
            nextWritingStyle.transitionAndClosingRules,
            remote.transitionAndClosingRules
          ),
          antiPatternsToAvoid: mergeRules(
            nextWritingStyle.antiPatternsToAvoid,
            remote.antiPatternsToAvoid
          ),
          updatedAt: Math.max(nextWritingStyle.updatedAt || 0, remote.updatedAt || 0),
        };
      } else if (d.profileType === 'benchmark_articles' && d.payload) {
        const remote = d.payload as Partial<BenchmarkArticleSynthesis>;
        nextBenchmarkArticles = {
          openingTechniques: mergeRules(
            nextBenchmarkArticles.openingTechniques,
            remote.openingTechniques
          ),
          argumentDevelopment: mergeRules(
            nextBenchmarkArticles.argumentDevelopment,
            remote.argumentDevelopment
          ),
          exampleIntegration: mergeRules(
            nextBenchmarkArticles.exampleIntegration,
            remote.exampleIntegration
          ),
          counterArgumentStyle: mergeRules(
            nextBenchmarkArticles.counterArgumentStyle,
            remote.counterArgumentStyle
          ),
          paragraphTransitions: mergeRules(
            nextBenchmarkArticles.paragraphTransitions,
            remote.paragraphTransitions
          ),
          closingTechniques: mergeRules(
            nextBenchmarkArticles.closingTechniques,
            remote.closingTechniques
          ),
          depthAndTheoryPractice: mergeRules(
            nextBenchmarkArticles.depthAndTheoryPractice,
            remote.depthAndTheoryPractice
          ),
          updatedAt: Math.max(nextBenchmarkArticles.updatedAt || 0, remote.updatedAt || 0),
        };
      } else if (d.profileType === 'industry_knowledge' && d.payload) {
        const remote = d.payload as Partial<IndustryKnowledgeSynthesis>;
        nextIndustryKnowledge = {
          verifiedFacts: mergeRules(nextIndustryKnowledge.verifiedFacts, remote.verifiedFacts),
          technicalTerms: mergeRules(nextIndustryKnowledge.technicalTerms, remote.technicalTerms),
          specifications: mergeRules(nextIndustryKnowledge.specifications, remote.specifications),
          applicableConditions: mergeRules(
            nextIndustryKnowledge.applicableConditions,
            remote.applicableConditions
          ),
          updatedAt: Math.max(nextIndustryKnowledge.updatedAt || 0, remote.updatedAt || 0),
        };
      }
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, `users/${uid}/knowledgeProfiles`);
  }

  return {
    ...baseState,
    globalKnowledgeVersion: nextGlobalVersion,
    connections: nextConnections,
    files: mergeById(baseState.files, files),
    synthesis: {
      bookProfiles: nextProfiles,
      writingStyle: nextWritingStyle,
      benchmarkArticles: nextBenchmarkArticles,
      industryKnowledge: nextIndustryKnowledge,
    },
    researchBatches: mergeById(baseState.researchBatches, batches),
    topics: mergeById(baseState.topics, topics),
    topicVersions: mergeById(baseState.topicVersions, versions),
    contentPlans: mergeById(baseState.contentPlans, plans),
    articles: mergeById(baseState.articles, articles),
    publicationRecords: mergeById(baseState.publicationRecords, pubs),
  };
}
