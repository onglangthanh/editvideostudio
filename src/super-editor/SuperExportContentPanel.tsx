import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  Edit3,
  Eye,
  FileJson,
  FileSpreadsheet,
  FileText,
  Film,
  Loader2,
  Mic,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Square,
} from 'lucide-react';
import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../music-sync/batchRhythmEngine';
import { MusicAnalysisResult } from '../music-sync/types';
import {
  ExportCancelledError,
  ExportController,
} from '../render-engine/exportManager';
import {
  deleteOpfsExportFile,
  readOpfsExportFile,
} from '../render-engine/opfsStorage';
import { BrandLogoAsset, SharedIntroOutroConfig, TitleDesignTemplate } from '../types/template';
import { buildZipStoreArchive, computeBlobCrc32 } from '../utils/zipStore';
import {
  buildMultiPlatformCsvBundle,
  buildMultiPlatformJsonBundle,
  buildMultiPlatformTextBundle,
  buildSingleVideoPostsText,
  formatSinglePlatformPostCopy,
} from './exportPackageBuilder';
import { retrieveRelevantKnowledgeForMessage } from './knowledgeRetrieval';
import { generateMultiPlatformPostsOnServer } from './superApiClient';
import { compileSuperCompositionToProject } from './superCompositionCompiler';
import {
  DEFAULT_SUPER_CONTENT_OPTIONS,
  SUPER_CONTENT_ANGLES,
  SUPER_CONTENT_LENGTHS,
  SUPER_CONTENT_TONES,
  SUPER_PLATFORMS,
  SuperAssetRecord,
  SuperBrandVoiceConfig,
  SuperCompositionPlanItem,
  SuperContentAngle,
  SuperContentOptions,
  SuperContentToneDepth,
  SuperEditorBatchConfig,
  SuperEmojiLevel,
  SuperKnowledgeDoc,
  SuperMessageItem,
  SuperPlanRenderStatus,
  SuperPlatformId,
  SuperPlatformPost,
  SuperPostReviewStatus,
} from './types';

interface SuperExportContentPanelProps {
  config: SuperEditorBatchConfig;
  onChangeConfig: React.Dispatch<React.SetStateAction<SuperEditorBatchConfig>>;
  plans: SuperCompositionPlanItem[];
  messages?: SuperMessageItem[];
  assets: SuperAssetRecord[];
  knowledgeDocs?: SuperKnowledgeDoc[];
  brandVoice: SuperBrandVoiceConfig;
  postsByPlanId: Record<string, SuperPlatformPost[]>;
  onChangePostsByPlanId: React.Dispatch<
    React.SetStateAction<Record<string, SuperPlatformPost[]>>
  >;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  sharedConfig: SharedIntroOutroConfig;
  brandLogos: BrandLogoAsset[];
  titleTemplates: TitleDesignTemplate[];
  musicAnalysisCache: Map<string, MusicAnalysisResult>;
  onOpenTtsWithText?: (payload: {
    planId?: string;
    contentRef?: string;
    title?: string;
    text: string;
  }) => void;
  onNotify?: (msg: string) => void;
}

type ExportSubTab = 'content' | 'render';
type ReviewFilter = 'all' | SuperPostReviewStatus;
type ArticleViewMode = 'preview' | 'edit';

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export const SuperExportContentPanel: React.FC<SuperExportContentPanelProps> = ({
  config,
  onChangeConfig,
  plans,
  messages = [],
  assets,
  knowledgeDocs = [],
  brandVoice,
  postsByPlanId,
  onChangePostsByPlanId,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  sharedConfig,
  brandLogos,
  titleTemplates,
  musicAnalysisCache,
  onOpenTtsWithText,
  onNotify,
}) => {
  const exportControllerRef = useRef<ExportController | null>(null);
  const cancelRef = useRef(false);
  const opfsFilesRef = useRef<Set<string>>(new Set());
  const fallbackBlobsRef = useRef<Map<string, Blob>>(new Map());
  const copyTimerRef = useRef<number | null>(null);

  const [subTab, setSubTab] = useState<ExportSubTab>('render');
  const [renderStatuses, setRenderStatuses] = useState<
    Record<string, SuperPlanRenderStatus>
  >({});
  const [isRenderingBatch, setIsRenderingBatch] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [zipBuilding, setZipBuilding] = useState(false);

  // Content generation & reviewing state
  const [isGeneratingCopy, setIsGeneratingCopy] = useState(false);
  const [regeneratingPlanId, setRegeneratingPlanId] = useState<string | null>(null);
  const [copyError, setCopyError] = useState<string | null>(null);
  const [activeContentPlanId, setActiveContentPlanId] = useState<string | null>(null);
  const [activePlatformTab, setActivePlatformTab] = useState<SuperPlatformId | null>(null);
  const [articleViewMode, setArticleViewMode] = useState<ArticleViewMode>('preview');
  const [showStrategyControls, setShowStrategyControls] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const contentOptions: SuperContentOptions = useMemo(
    () => ({
      ...DEFAULT_SUPER_CONTENT_OPTIONS,
      ...(config.contentOptions || {}),
    }),
    [config.contentOptions]
  );

  useEffect(() => {
    const opfsSet = opfsFilesRef.current;
    const blobs = fallbackBlobsRef.current;
    return () => {
      cancelRef.current = true;
      exportControllerRef.current?.cancel();
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      for (const name of opfsSet) {
        void deleteOpfsExportFile(name);
      }
      opfsSet.clear();
      blobs.clear();
    };
  }, []);

  // Reset stale rendered files whenever aspect ratio, resolution, or plans change
  const planSig = useMemo(
    () =>
      `${config.aspectRatio}::${config.exportResolution}::${plans
        .map((p) => `${p.planId}:${p.aspectRatio}:${p.exportResolution || ''}`)
        .join(',')}`,
    [config.aspectRatio, config.exportResolution, plans]
  );
  const prevPlanSigRef = useRef(planSig);
  useEffect(() => {
    if (prevPlanSigRef.current === planSig) return;
    prevPlanSigRef.current = planSig;
    if (isRenderingBatch || zipBuilding) return;
    for (const name of opfsFilesRef.current) {
      void deleteOpfsExportFile(name);
    }
    opfsFilesRef.current.clear();
    fallbackBlobsRef.current.clear();
    setRenderStatuses({});
    setBatchError(null);
  }, [planSig, isRenderingBatch, zipBuilding]);

  const updateContentOptions = (patch: Partial<SuperContentOptions>) => {
    onChangeConfig((prev) => ({
      ...prev,
      contentOptions: {
        ...DEFAULT_SUPER_CONTENT_OPTIONS,
        ...(prev.contentOptions || {}),
        ...patch,
      },
    }));
  };

  const selectedContentPlan = useMemo(() => {
    if (plans.length === 0) return null;
    return plans.find((p) => p.planId === activeContentPlanId) ?? plans[0];
  }, [plans, activeContentPlanId]);

  const activePlanPosts = useMemo(() => {
    if (!selectedContentPlan) return [];
    return postsByPlanId[selectedContentPlan.planId] || [];
  }, [selectedContentPlan, postsByPlanId]);

  const activePlatformPost = useMemo(() => {
    if (activePlanPosts.length === 0) return null;
    return (
      activePlanPosts.find((p) => p.platform === activePlatformTab) ?? activePlanPosts[0]
    );
  }, [activePlanPosts, activePlatformTab]);

  // Aggregate review & generation stats
  const contentStats = useMemo(() => {
    let totalPosts = 0;
    let approvedPosts = 0;
    let needsEditPosts = 0;
    let pendingPosts = 0;
    for (const plan of plans) {
      const posts = postsByPlanId[plan.planId] || [];
      for (const p of posts) {
        totalPosts += 1;
        if (p.reviewStatus === 'approved') approvedPosts += 1;
        else if (p.reviewStatus === 'needs_edit') needsEditPosts += 1;
        else pendingPosts += 1;
      }
    }
    return { totalPosts, approvedPosts, needsEditPosts, pendingPosts };
  }, [plans, postsByPlanId]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plans.filter((plan) => {
      const posts = postsByPlanId[plan.planId] || [];
      if (reviewFilter !== 'all') {
        if (posts.length === 0) return false;
        const hasMatch = posts.some((p) => (p.reviewStatus || 'pending') === reviewFilter);
        if (!hasMatch) return false;
      }
      if (!q) return true;
      return (
        plan.outputName.toLowerCase().includes(q) ||
        plan.messageTitle.toLowerCase().includes(q) ||
        plan.coreMessage.toLowerCase().includes(q)
      );
    });
  }, [plans, postsByPlanId, searchQuery, reviewFilter]);

  const completedRenders = useMemo(
    () =>
      plans
        .map((p) => renderStatuses[p.planId])
        .filter((s): s is SuperPlanRenderStatus => Boolean(s && s.state === 'done')),
    [plans, renderStatuses]
  );

  const togglePlatform = (pid: SuperPlatformId) => {
    onChangeConfig((prev) => {
      const exists = prev.selectedPlatforms.includes(pid);
      const next = exists
        ? prev.selectedPlatforms.filter((id) => id !== pid)
        : [...prev.selectedPlatforms, pid];
      return {
        ...prev,
        selectedPlatforms: next.length > 0 ? next : [pid],
      };
    });
  };

  const buildPayloadItemForPlan = (plan: SuperCompositionPlanItem) => {
    const msg = messages.find((m) => m.id === plan.messageId);
    const retrieved = msg
      ? retrieveRelevantKnowledgeForMessage(msg, knowledgeDocs, 8)
      : retrieveRelevantKnowledgeForMessage(
          {
            title: plan.messageTitle,
            coreMessage: plan.coreMessage,
            targetAudience: 'Khách hàng mục tiêu',
            tags: [],
            linkedKnowledgeIds: [],
          },
          knowledgeDocs,
          8
        );
    const scenesSummary = plan.scenes
      .map(
        (s) =>
          `#${s.slotIndex + 1} [${s.resolvedGroup.toUpperCase()}] ${s.assetName} (${s.durationSec.toFixed(1)}s)`
      )
      .join('; ');
    return {
      planId: plan.planId,
      outputName: plan.outputName,
      messageTitle: plan.messageTitle,
      coreMessage: plan.coreMessage,
      messageGoal: plan.messageGoal,
      targetAudience: msg?.targetAudience || 'Khách hàng mục tiêu',
      cta: msg?.cta || brandVoice.ctaTemplates[0] || 'Liên hệ tư vấn ngay.',
      durationSec: plan.totalDuration,
      scenesSummary,
      relevantFacts: retrieved.relevantFacts,
    };
  };

  const handleGenerateMultiPlatformCopy = async (singlePlan?: SuperCompositionPlanItem) => {
    const targetPlans = singlePlan ? [singlePlan] : plans.slice(0, 25);
    if (targetPlans.length === 0) return;

    if (singlePlan) {
      setRegeneratingPlanId(singlePlan.planId);
    } else {
      setIsGeneratingCopy(true);
    }
    setCopyError(null);

    try {
      const payloadItems = targetPlans.map(buildPayloadItemForPlan);
      const results = await generateMultiPlatformPostsOnServer({
        brandVoice,
        platforms: config.selectedPlatforms,
        contentOptions,
        items: payloadItems,
      });

      onChangePostsByPlanId((prev) => {
        const nextMap: Record<string, SuperPlatformPost[]> = { ...prev };
        for (const r of results) {
          nextMap[r.planId] = r.posts.map((post) => ({
            ...post,
            reviewStatus: post.reviewStatus || 'pending',
          }));
        }
        return nextMap;
      });

      if (singlePlan) {
        onNotify?.(`Đã viết lại nội dung đa nền tảng cho Video #${singlePlan.index}.`);
      } else {
        onNotify?.(`Đã viết xong nội dung đa nền tảng cho ${results.length} video.`);
      }
    } catch (err) {
      setCopyError(
        err instanceof Error ? err.message : 'Không thể tạo nội dung đa nền tảng.'
      );
    } finally {
      setIsGeneratingCopy(false);
      setRegeneratingPlanId(null);
    }
  };

  const handleUpdateSinglePost = (
    planId: string,
    platform: SuperPlatformId,
    patch: Partial<SuperPlatformPost>
  ) => {
    onChangePostsByPlanId((prev) => {
      const current = prev[planId] || [];
      return {
        ...prev,
        [planId]: current.map((post) =>
          post.platform === platform ? { ...post, ...patch } : post
        ),
      };
    });
  };

  const handleCopyText = async (key: string, text: string, notifyLabel: string) => {
    try {
      await navigator.clipboard?.writeText(text);
      setCopiedKey(key);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedKey(null);
      }, 1800);
      onNotify?.(notifyLabel);
    } catch {
      onNotify?.('Trình duyệt không cho phép truy cập clipboard tự động.');
    }
  };

  const handleStartBatchRender = async () => {
    if (plans.length === 0 || isRenderingBatch) return;
    cancelRef.current = false;
    setIsRenderingBatch(true);
    setBatchError(null);

    const initMap: Record<string, SuperPlanRenderStatus> = {};
    for (const p of plans) {
      initMap[p.planId] = {
        planId: p.planId,
        state: 'pending',
        progressPercent: 0,
        stageLabel: 'Đang chờ xếp hàng...',
      };
    }
    setRenderStatuses(initMap);

    const renderedDoneList: SuperPlanRenderStatus[] = [];

    for (const plan of plans) {
      if (cancelRef.current) break;

      setRenderStatuses((prev) => ({
        ...prev,
        [plan.planId]: {
          planId: plan.planId,
          state: 'rendering',
          progressPercent: 3,
          stageLabel: 'Đang ghép Intro / 4 nhóm cảnh / Outro / Nhạc / Title...',
        },
      }));

      const controller = new ExportController();
      exportControllerRef.current = controller;

      try {
        const compiled = await compileSuperCompositionToProject({
          plan,
          config,
          assets,
          introPool,
          outroPool,
          musicPool,
          overlayPool,
          lutPool,
          sharedConfig,
          brandLogos,
          titleTemplates,
          musicAnalysisCache,
          fps: 30,
        });

        const res = await controller.exportProject(
          compiled.project,
          plan.exportResolution ?? config.exportResolution,
          {
            onStage: (label, percent) => {
              setRenderStatuses((prev) => ({
                ...prev,
                [plan.planId]: {
                  planId: plan.planId,
                  state: 'rendering',
                  progressPercent: Math.max(4, Math.min(97, Math.round(percent))),
                  stageLabel: label,
                },
              }));
            },
          },
          {
            retainOpfsFile: true,
            jobIdPrefix: 'super',
          }
        );

        const crc32 = await computeBlobCrc32(res.blob);
        if (res.opfsFileName) {
          opfsFilesRef.current.add(res.opfsFileName);
        } else {
          fallbackBlobsRef.current.set(plan.planId, res.blob);
        }

        const doneStatus: SuperPlanRenderStatus = {
          planId: plan.planId,
          state: 'done',
          progressPercent: 100,
          stageLabel: 'Sẵn sàng tải MP4 / Đóng gói ZIP',
          filename: res.filename,
          opfsFileName: res.opfsFileName || '',
          sizeBytes: res.blob.size,
          crc32,
        };
        renderedDoneList.push(doneStatus);

        if (config.autoDownloadEach) {
          triggerDownload(res.blob, res.filename || `${plan.outputName}.mp4`);
        }

        setRenderStatuses((prev) => ({
          ...prev,
          [plan.planId]: doneStatus,
        }));
      } catch (err) {
        if (err instanceof ExportCancelledError || cancelRef.current) {
          setRenderStatuses((prev) => ({
            ...prev,
            [plan.planId]: {
              planId: plan.planId,
              state: 'cancelled',
              progressPercent: 0,
              stageLabel: 'Đã hủy',
            },
          }));
          break;
        }
        const msg = err instanceof Error ? err.message : 'Lỗi xuất MP4.';
        setRenderStatuses((prev) => ({
          ...prev,
          [plan.planId]: {
            planId: plan.planId,
            state: 'error',
            progressPercent: 0,
            stageLabel: 'Lỗi render',
            errorMessage: msg,
          },
        }));
      } finally {
        exportControllerRef.current = null;
        await new Promise((r) => window.setTimeout(r, 140));
      }
    }

    setIsRenderingBatch(false);
    if (!cancelRef.current && renderedDoneList.length > 0) {
      await handleDownloadCombinedZip(renderedDoneList);
    } else if (!cancelRef.current) {
      onNotify?.('Đã hoàn tất tiến trình xuất video hàng loạt Super Editor.');
    }
  };

  const handleStopBatchRender = () => {
    cancelRef.current = true;
    exportControllerRef.current?.cancel();
  };

  const getVideoBlob = async (status: SuperPlanRenderStatus): Promise<Blob> => {
    const fb = fallbackBlobsRef.current.get(status.planId);
    if (fb) return fb;
    if (status.opfsFileName) {
      return readOpfsExportFile(status.opfsFileName);
    }
    throw new Error('Không tìm thấy tệp video đã xuất.');
  };

  const handleDownloadSingleVideo = async (status: SuperPlanRenderStatus) => {
    try {
      const blob = await getVideoBlob(status);
      triggerDownload(blob, status.filename || 'super_video.mp4');
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Không tải được video.');
    }
  };

  const handleDownloadTextBundle = () => {
    const txt = buildMultiPlatformTextBundle(plans, postsByPlanId);
    triggerDownload(
      new Blob([txt], { type: 'text/plain;charset=utf-8' }),
      `${config.batchNamePrefix || 'SuperEditor'}_noi_dung_da_nen_tang.txt`
    );
  };

  const handleDownloadCsvBundle = () => {
    const csv = buildMultiPlatformCsvBundle(plans, postsByPlanId);
    triggerDownload(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `${config.batchNamePrefix || 'SuperEditor'}_bang_content_excel.csv`
    );
  };

  const handleDownloadJsonBundle = () => {
    const json = buildMultiPlatformJsonBundle(plans, postsByPlanId);
    triggerDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `${config.batchNamePrefix || 'SuperEditor'}_ke_hoach_va_bai_dang.json`
    );
  };

  const handleDownloadCombinedZip = async (
    overrideCompleted?: SuperPlanRenderStatus[]
  ) => {
    const targets =
      overrideCompleted && overrideCompleted.length > 0
        ? overrideCompleted
        : completedRenders;
    if (targets.length === 0) return;
    setZipBuilding(true);
    setBatchError(null);
    try {
      const entries: Array<{ filename: string; blob: Blob; crc32: number }> = [];
      for (const st of targets) {
        const blob = await getVideoBlob(st);
        const videoFilename = st.filename || `${st.planId}.mp4`;
        entries.push({
          filename: videoFilename,
          blob,
          crc32: st.crc32 ?? (await computeBlobCrc32(blob)),
        });

        const matchingPlan = plans.find((p) => p.planId === st.planId);
        if (matchingPlan) {
          const capText = buildSingleVideoPostsText(
            matchingPlan,
            postsByPlanId[matchingPlan.planId] || []
          );
          const capBlob = new Blob([capText], { type: 'text/plain;charset=utf-8' });
          const baseName = videoFilename.replace(/\.mp4$/i, '');
          entries.push({
            filename: `captions/${baseName}.txt`,
            blob: capBlob,
            crc32: await computeBlobCrc32(capBlob),
          });
        }
      }

      const txtBlob = new Blob([buildMultiPlatformTextBundle(plans, postsByPlanId)], {
        type: 'text/plain;charset=utf-8',
      });
      entries.push({
        filename: 'noi-dung-dang-bai.txt',
        blob: txtBlob,
        crc32: await computeBlobCrc32(txtBlob),
      });

      const csvBlob = new Blob([buildMultiPlatformCsvBundle(plans, postsByPlanId)], {
        type: 'text/csv;charset=utf-8',
      });
      entries.push({
        filename: 'bang-noi-dung-excel.csv',
        blob: csvBlob,
        crc32: await computeBlobCrc32(csvBlob),
      });

      const jsonBlob = new Blob([buildMultiPlatformJsonBundle(plans, postsByPlanId)], {
        type: 'application/json;charset=utf-8',
      });
      entries.push({
        filename: 'ke-hoach-va-noi-dung.json',
        blob: jsonBlob,
        crc32: await computeBlobCrc32(jsonBlob),
      });

      const zip = await buildZipStoreArchive(entries);
      triggerDownload(
        zip.blob,
        `${config.batchNamePrefix || 'SuperEditor'}_TRON_BO_VIDEO_VA_CONTENT.zip`
      );
      onNotify?.('Đã đóng gói ZIP gồm MP4 + file .TXT / .CSV / .JSON + thư mục captions riêng.');
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Không thể nén tệp ZIP.');
    } finally {
      setZipBuilding(false);
    }
  };

  const activeAngleSpec = useMemo(
    () =>
      SUPER_CONTENT_ANGLES.find((a) => a.id === contentOptions.angle) ??
      SUPER_CONTENT_ANGLES[0],
    [contentOptions.angle]
  );

  const activePostFullText = useMemo(
    () => (activePlatformPost ? formatSinglePlatformPostCopy(activePlatformPost) : ''),
    [activePlatformPost]
  );

  return (
    <div className="space-y-4">
      {/* Sub-navigation between Content Studio & MP4 Batch Render */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[#13161C] border border-white/[0.08] px-3.5 py-2.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubTab('render')}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'render'
                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB] hover:text-white'
            }`}
          >
            <Film className="w-3.5 h-3.5" />
            <span>3A. Xuất MP4 & Đóng Gói ZIP</span>
            <span
              className={`font-mono-tabular text-[11px] ${
                subTab === 'render' ? 'text-[#0B0C0E]/80' : 'text-[#9CA3AF]'
              }`}
            >
              {completedRenders.length}/{plans.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setSubTab('content')}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              subTab === 'content'
                ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                : 'bg-[#0B0C0E] border-white/[0.08] text-[#D1D5DB] hover:text-white'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>3B. Tạo Caption Đa Nền Tảng (Tùy chọn)</span>
            <span
              className={`font-mono-tabular text-[11px] ${
                subTab === 'content' ? 'text-[#0B0C0E]/80' : 'text-[#9CA3AF]'
              }`}
            >
              {contentStats.approvedPosts}/{contentStats.totalPosts}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={plans.length === 0}
            onClick={handleDownloadTextBundle}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] disabled:opacity-45 text-[11.5px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileText className="w-3.5 h-3.5 text-[#E4B872]" />
            <span>Tải .TXT</span>
          </button>

          <button
            type="button"
            disabled={plans.length === 0}
            onClick={handleDownloadCsvBundle}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] disabled:opacity-45 text-[11.5px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-400" />
            <span>Tải .CSV (Excel)</span>
          </button>

          <button
            type="button"
            disabled={plans.length === 0}
            onClick={handleDownloadJsonBundle}
            className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] disabled:opacity-45 text-[11.5px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileJson className="w-3.5 h-3.5 text-[#E4B872]" />
            <span>Tải .JSON</span>
          </button>
        </div>
      </div>

      {subTab === 'content' ? (
        <div className="space-y-4">
          {/* AI Content Strategy Bar */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#E4B872]" />
                  <span>Xưởng Viết & Duyệt Content Đa Nền Tảng (AI)</span>
                </h2>
                <p className="text-[11.5px] text-[#9CA3AF] mt-0.5">
                  Biến hóa góc viết, độ dài và chiều sâu kỹ thuật dựa trên cấu trúc cảnh thực tế và tiêu đề của từng video.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowStrategyControls((prev) => !prev)}
                  className="h-9 px-3 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.08] text-xs font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {showStrategyControls ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>Chiến lược viết</span>
                </button>

                {selectedContentPlan && (
                  <button
                    type="button"
                    disabled={
                      isGeneratingCopy ||
                      regeneratingPlanId === selectedContentPlan.planId
                    }
                    onClick={() => void handleGenerateMultiPlatformCopy(selectedContentPlan)}
                    className="h-9 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.12] disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {regeneratingPlanId === selectedContentPlan.planId ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872]" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-[#E4B872]" />
                    )}
                    <span>Viết lại Video #{selectedContentPlan.index}</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={
                    isGeneratingCopy ||
                    regeneratingPlanId !== null ||
                    plans.length === 0
                  }
                  onClick={() => void handleGenerateMultiPlatformCopy()}
                  className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isGeneratingCopy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {isGeneratingCopy
                      ? 'Đang viết toàn bộ...'
                      : `Viết toàn bộ (${plans.length} video)`}
                  </span>
                </button>
              </div>
            </div>

            {/* Platform chips */}
            <div className="flex flex-wrap items-center gap-1.5 pt-1">
              <span className="text-[11px] font-semibold text-[#9CA3AF] mr-1">
                Nền tảng xuất bản:
              </span>
              {SUPER_PLATFORMS.map((plat) => {
                const active = config.selectedPlatforms.includes(plat.id);
                return (
                  <button
                    key={plat.id}
                    type="button"
                    onClick={() => togglePlatform(plat.id)}
                    title={plat.guidance}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                        : 'bg-[#0B0C0E] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {plat.label}
                  </button>
                );
              })}
            </div>

            {/* Rich Strategy Controls */}
            {showStrategyControls && (
              <div className="pt-3 border-t border-white/[0.08] grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#D1D5DB]">
                    Dạng bài / Góc tiếp cận
                  </label>
                  <select
                    value={contentOptions.angle}
                    onChange={(e) =>
                      updateContentOptions({ angle: e.target.value as SuperContentAngle })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  >
                    {SUPER_CONTENT_ANGLES.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[10.5px] text-[#9CA3AF] leading-snug">
                    {activeAngleSpec.description}
                  </p>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#D1D5DB]">
                    Độ dài bài viết
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {SUPER_CONTENT_LENGTHS.map((len) => {
                      const active = contentOptions.length === len.id;
                      const shortTitle =
                        len.id === 'short'
                          ? 'Ngắn'
                          : len.id === 'medium'
                          ? 'Vừa'
                          : 'Sâu';
                      return (
                        <button
                          key={len.id}
                          type="button"
                          onClick={() => updateContentOptions({ length: len.id })}
                          title={len.label}
                          className={`h-9 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                            active
                              ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                              : 'bg-[#0B0C0E] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                          }`}
                        >
                          <div>{shortTitle}</div>
                          <div className="text-[9.5px] opacity-80 font-mono-tabular">
                            {len.wordHint}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block text-[11px] font-semibold text-[#D1D5DB]">
                    Giọng văn & Chiều sâu
                  </label>
                  <select
                    value={contentOptions.toneDepth}
                    onChange={(e) =>
                      updateContentOptions({
                        toneDepth: e.target.value as SuperContentToneDepth,
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                  >
                    {SUPER_CONTENT_TONES.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2 pt-1">
                    <select
                      value={contentOptions.emojiLevel}
                      onChange={(e) =>
                        updateContentOptions({
                          emojiLevel: e.target.value as SuperEmojiLevel,
                        })
                      }
                      className="flex-1 h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-[#D1D5DB]"
                    >
                      <option value="none">Emoji: Không dùng</option>
                      <option value="minimal">Emoji: Tiết chế</option>
                      <option value="moderate">Emoji: Sinh động</option>
                    </select>

                    <select
                      value={contentOptions.perspective}
                      onChange={(e) =>
                        updateContentOptions({
                          perspective: e.target.value as SuperContentOptions['perspective'],
                        })
                      }
                      className="flex-1 h-8 px-2 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-[#D1D5DB]"
                    >
                      <option value="first_person_factory">Ngôi: Xưởng / Chúng tôi</option>
                      <option value="advisor">Ngôi: Chuyên gia tư vấn</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[11px] font-semibold text-[#D1D5DB]">
                    Tùy chọn trình bày & Ghi chú AI
                  </label>
                  <input
                    type="text"
                    value={contentOptions.customWritingNotes}
                    onChange={(e) =>
                      updateContentOptions({ customWritingNotes: e.target.value })
                    }
                    placeholder="VD: Nhấn mạnh cắt theo quy cách, ưu đãi đơn công trình..."
                    className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white placeholder:text-[#6B7280]"
                  />
                  <label className="flex items-center gap-2 text-[11px] text-[#D1D5DB] cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={contentOptions.includeBulletSpecs}
                      onChange={(e) =>
                        updateContentOptions({ includeBulletSpecs: e.target.checked })
                      }
                      className="accent-[#D4A359]"
                    />
                    <span>Kèm gạch đầu dòng thông số / điểm nhấn</span>
                  </label>
                </div>
              </div>
            )}

            {copyError && (
              <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
                {copyError}
              </div>
            )}
          </section>

          {/* 12-Col Master-Detail Workspace */}
          {plans.length === 0 ? (
            <div className="rounded-xl bg-[#13161C] border border-white/[0.08] py-14 text-center text-xs text-[#9CA3AF]">
              Chưa có video nào trong kế hoạch. Hãy sang tab 2. Lập Kế Hoạch & Pro Cut để tạo danh sách video trước.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
              {/* Left 4 cols: Video List & Approval Progress */}
              <aside className="lg:col-span-4 rounded-xl bg-[#13161C] border border-white/[0.08] p-3.5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#F5F5F7]">
                    Danh sách Video ({filteredPlans.length}/{plans.length})
                  </div>
                  <div className="text-[11px] font-mono-tabular text-emerald-400">
                    Đã duyệt {contentStats.approvedPosts}/{contentStats.totalPosts}
                  </div>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm tên video hoặc thông điệp..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] text-xs text-white placeholder:text-[#6B7280]"
                  />
                </div>

                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      { id: 'all', label: 'Tất cả' },
                      { id: 'pending', label: 'Chờ duyệt' },
                      { id: 'approved', label: 'Đã duyệt' },
                      { id: 'needs_edit', label: 'Cần sửa' },
                    ] as Array<{ id: ReviewFilter; label: string }>
                  ).map((f) => {
                    const active = reviewFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setReviewFilter(f.id)}
                        className={`h-7 rounded-md border text-[10.5px] font-medium cursor-pointer transition-colors ${
                          active
                            ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                            : 'bg-[#0B0C0E] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-1">
                  {filteredPlans.length === 0 ? (
                    <div className="py-8 text-center text-[11px] text-[#9CA3AF]">
                      Không tìm thấy video phù hợp bộ lọc.
                    </div>
                  ) : (
                    filteredPlans.map((plan) => {
                      const isSelected = selectedContentPlan?.planId === plan.planId;
                      const posts = postsByPlanId[plan.planId] || [];
                      const approved = posts.filter((p) => p.reviewStatus === 'approved').length;
                      const needsEdit = posts.filter((p) => p.reviewStatus === 'needs_edit').length;

                      return (
                        <button
                          key={plan.planId}
                          type="button"
                          onClick={() => setActiveContentPlanId(plan.planId)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                            isSelected
                              ? 'bg-[#1A1F29] border-[#D4A359]/70'
                              : 'bg-[#0B0C0E] border-white/[0.06] hover:border-white/[0.15]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#F5F5F7] truncate">
                              #{plan.index} {plan.outputName}
                            </span>
                            <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF] shrink-0">
                              {plan.totalDuration.toFixed(1)}s
                            </span>
                          </div>
                          <div className="text-[11px] text-[#D1D5DB] truncate">
                            {plan.messageTitle}
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[10.5px] font-mono-tabular">
                            {posts.length === 0 ? (
                              <span className="text-[#6B7280]">Chưa tạo bài</span>
                            ) : (
                              <span className="text-[#9CA3AF]">
                                {posts.length} nền tảng
                                {approved > 0 ? ` · ${approved} đã duyệt` : ''}
                                {needsEdit > 0 ? ` · ${needsEdit} cần sửa` : ''}
                              </span>
                            )}
                            <span
                              className={`w-2 h-2 rounded-full shrink-0 ${
                                posts.length === 0
                                  ? 'bg-zinc-600'
                                  : approved === posts.length
                                  ? 'bg-emerald-400'
                                  : needsEdit > 0
                                  ? 'bg-amber-400'
                                  : 'bg-[#D4A359]'
                              }`}
                            />
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              </aside>

              {/* Right 8 cols: Spacious Review, Copy & Edit Workspace */}
              <section className="lg:col-span-8 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3.5">
                {selectedContentPlan && (
                  <>
                    {/* Active Video Header */}
                    <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2 text-sm font-bold text-[#F5F5F7]">
                          <span className="truncate">
                            #{selectedContentPlan.index} {selectedContentPlan.outputName}.mp4
                          </span>
                          <span className="text-xs font-mono-tabular font-normal text-[#9CA3AF] shrink-0">
                            · {selectedContentPlan.totalDuration.toFixed(1)}s ·{' '}
                            {selectedContentPlan.aspectRatio}
                          </span>
                        </div>
                        <div className="text-xs text-[#E4B872] font-medium">
                          {selectedContentPlan.messageTitle}
                        </div>
                        <p className="text-[11.5px] text-[#9CA3AF] line-clamp-2">
                          {selectedContentPlan.coreMessage}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {activePlanPosts.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleCopyText(
                                `all_${selectedContentPlan.planId}`,
                                buildSingleVideoPostsText(selectedContentPlan, activePlanPosts),
                                `Đã chép toàn bộ ${activePlanPosts.length} bài của Video #${selectedContentPlan.index}.`
                              )
                            }
                            className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-[11.5px] font-medium text-white inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            {copiedKey === `all_${selectedContentPlan.planId}` ? (
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                            ) : (
                              <Copy className="w-3.5 h-3.5 text-[#E4B872]" />
                            )}
                            <span>Copy Tất cả nền tảng Video này</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {activePlanPosts.length === 0 ? (
                      <div className="py-16 px-4 rounded-xl bg-[#0B0C0E] border border-white/[0.08] text-center space-y-3">
                        <p className="text-xs text-[#9CA3AF]">
                          Video #{selectedContentPlan.index} chưa có bài đăng AI nào.
                        </p>
                        <button
                          type="button"
                          disabled={
                            isGeneratingCopy ||
                            regeneratingPlanId === selectedContentPlan.planId
                          }
                          onClick={() => void handleGenerateMultiPlatformCopy(selectedContentPlan)}
                          className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {regeneratingPlanId === selectedContentPlan.planId ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="w-3.5 h-3.5" />
                          )}
                          <span>Viết bài cho Video #{selectedContentPlan.index} ngay</span>
                        </button>
                      </div>
                    ) : (
                      <>
                        {/* Platform Sub-Tabs */}
                        <div className="flex flex-wrap items-center gap-1.5">
                          {activePlanPosts.map((post) => {
                            const platLabel =
                              SUPER_PLATFORMS.find((sp) => sp.id === post.platform)?.label ||
                              post.platform;
                            const isActive = activePlatformPost?.platform === post.platform;
                            const dotClass =
                              post.reviewStatus === 'approved'
                                ? 'bg-emerald-400'
                                : post.reviewStatus === 'needs_edit'
                                ? 'bg-amber-400'
                                : 'bg-zinc-500';
                            return (
                              <button
                                key={post.platform}
                                type="button"
                                onClick={() => setActivePlatformTab(post.platform)}
                                className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                                  isActive
                                    ? 'bg-[#1A1F29] border-[#D4A359]/70 text-[#F5F5F7]'
                                    : 'bg-[#0B0C0E] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                                }`}
                              >
                                <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                                <span>{platLabel}</span>
                              </button>
                            );
                          })}
                        </div>

                        {activePlatformPost && (
                          <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-4 space-y-3.5">
                            {/* Article Toolbar: Meta + View Mode + Review Status */}
                            <div className="flex flex-wrap items-center justify-between gap-2.5 pb-3 border-b border-white/[0.08]">
                              <div className="text-xs text-[#D1D5DB] flex flex-wrap items-center gap-1.5">
                                <span className="font-bold text-[#E4B872]">
                                  {SUPER_PLATFORMS.find(
                                    (sp) => sp.id === activePlatformPost.platform
                                  )?.label || activePlatformPost.platform}
                                </span>
                                {activePlatformPost.angleLabel && (
                                  <span className="text-[#9CA3AF]">
                                    · {activePlatformPost.angleLabel}
                                  </span>
                                )}
                                <span className="text-[#9CA3AF] font-mono-tabular">
                                  · {countWords(activePostFullText)} từ ·{' '}
                                  {activePostFullText.length} ký tự
                                </span>
                              </div>

                              <div className="flex flex-wrap items-center gap-2">
                                {/* Preview / Edit Switch */}
                                <div className="inline-flex rounded-lg bg-[#13161C] border border-white/[0.08] p-0.5">
                                  <button
                                    type="button"
                                    onClick={() => setArticleViewMode('preview')}
                                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                                      articleViewMode === 'preview'
                                        ? 'bg-white/[0.12] text-white'
                                        : 'text-[#9CA3AF] hover:text-white'
                                    }`}
                                  >
                                    <Eye className="w-3 h-3" />
                                    <span>Xem bản đăng</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setArticleViewMode('edit')}
                                    className={`h-7 px-2.5 rounded-md text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                                      articleViewMode === 'edit'
                                        ? 'bg-white/[0.12] text-white'
                                        : 'text-[#9CA3AF] hover:text-white'
                                    }`}
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Chỉnh sửa</span>
                                  </button>
                                </div>

                                {/* Review Status Selector */}
                                <div className="inline-flex rounded-lg bg-[#13161C] border border-white/[0.08] p-0.5">
                                  {(
                                    [
                                      {
                                        id: 'pending',
                                        label: 'Chờ duyệt',
                                        activeClass: 'bg-white/[0.12] text-white',
                                      },
                                      {
                                        id: 'approved',
                                        label: 'Đã duyệt',
                                        activeClass:
                                          'bg-emerald-500/25 text-emerald-300',
                                      },
                                      {
                                        id: 'needs_edit',
                                        label: 'Cần sửa',
                                        activeClass: 'bg-amber-500/25 text-amber-300',
                                      },
                                    ] as Array<{
                                      id: SuperPostReviewStatus;
                                      label: string;
                                      activeClass: string;
                                    }>
                                  ).map((st) => {
                                    const currentStatus =
                                      activePlatformPost.reviewStatus || 'pending';
                                    const isActive = currentStatus === st.id;
                                    return (
                                      <button
                                        key={st.id}
                                        type="button"
                                        onClick={() =>
                                          handleUpdateSinglePost(
                                            selectedContentPlan.planId,
                                            activePlatformPost.platform,
                                            { reviewStatus: st.id }
                                          )
                                        }
                                        className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                                          isActive
                                            ? st.activeClass
                                            : 'text-[#9CA3AF] hover:text-white'
                                        }`}
                                      >
                                        {st.label}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            {/* Quick 1-click Copy Strip */}
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    `full_${selectedContentPlan.planId}_${activePlatformPost.platform}`,
                                    activePostFullText,
                                    'Đã chép toàn bộ bài đăng sẵn sàng dán.'
                                  )
                                }
                                className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                {copiedKey ===
                                `full_${selectedContentPlan.planId}_${activePlatformPost.platform}` ? (
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                                <span>Copy Toàn Bài</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    `body_${selectedContentPlan.planId}_${activePlatformPost.platform}`,
                                    activePlatformPost.description,
                                    'Đã chép Thân bài.'
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11.5px] font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                {copiedKey ===
                                `body_${selectedContentPlan.planId}_${activePlatformPost.platform}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>Copy Thân Bài</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    `hook_${selectedContentPlan.planId}_${activePlatformPost.platform}`,
                                    activePlatformPost.hook,
                                    'Đã chép Câu Hook mở đầu.'
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11.5px] font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                {copiedKey ===
                                `hook_${selectedContentPlan.planId}_${activePlatformPost.platform}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>Copy Hook</span>
                              </button>

                              <button
                                type="button"
                                onClick={() =>
                                  void handleCopyText(
                                    `tags_${selectedContentPlan.planId}_${activePlatformPost.platform}`,
                                    activePlatformPost.hashtags.join(' '),
                                    'Đã chép Hashtags.'
                                  )
                                }
                                className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[11.5px] font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                {copiedKey ===
                                `tags_${selectedContentPlan.planId}_${activePlatformPost.platform}` ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                <span>Copy Hashtags</span>
                              </button>

                              {onOpenTtsWithText && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const scriptBody = [
                                      activePlatformPost.hook,
                                      activePlatformPost.description,
                                      activePlatformPost.cta,
                                    ]
                                      .map((s) => (s || '').trim())
                                      .filter(Boolean)
                                      .join('\n\n');
                                    onOpenTtsWithText({
                                      planId: selectedContentPlan.planId,
                                      contentRef: `${selectedContentPlan.outputName} · ${activePlatformPost.platform}`,
                                      title: activePlatformPost.title,
                                      text: scriptBody,
                                    });
                                  }}
                                  className="h-8 px-3 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/45 text-[11.5px] font-semibold text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ml-auto"
                                >
                                  <Mic className="w-3.5 h-3.5" />
                                  <span>Tạo giọng đọc</span>
                                </button>
                              )}
                            </div>

                            {/* Preview vs Edit Content */}
                            {articleViewMode === 'preview' ? (
                              <div className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 sm:p-5 space-y-4">
                                {activePlatformPost.title && (
                                  <div className="space-y-1">
                                    <div className="text-[10.5px] uppercase tracking-wider text-[#9CA3AF] font-semibold">
                                      Tiêu đề
                                    </div>
                                    <h3 className="text-sm font-bold text-[#F5F5F7] leading-snug">
                                      {activePlatformPost.title}
                                    </h3>
                                  </div>
                                )}

                                {activePlatformPost.hook && (
                                  <div className="space-y-1">
                                    <div className="text-[10.5px] uppercase tracking-wider text-[#9CA3AF] font-semibold">
                                      Hook mở đầu (2 giây đầu)
                                    </div>
                                    <p className="text-[13px] font-semibold text-[#E4B872] leading-relaxed whitespace-pre-wrap">
                                      {activePlatformPost.hook}
                                    </p>
                                  </div>
                                )}

                                <div className="space-y-1">
                                  <div className="text-[10.5px] uppercase tracking-wider text-[#9CA3AF] font-semibold">
                                    Nội dung thân bài
                                  </div>
                                  <div className="text-[13px] text-[#E5E7EB] leading-relaxed whitespace-pre-wrap">
                                    {activePlatformPost.description}
                                  </div>
                                </div>

                                {activePlatformPost.cta && (
                                  <div className="pt-2 border-t border-white/[0.06] space-y-1">
                                    <div className="text-[10.5px] uppercase tracking-wider text-[#9CA3AF] font-semibold">
                                      Kêu gọi hành động (CTA)
                                    </div>
                                    <p className="text-[12.5px] font-medium text-emerald-300 whitespace-pre-wrap">
                                      {activePlatformPost.cta}
                                    </p>
                                  </div>
                                )}

                                {activePlatformPost.hashtags.length > 0 && (
                                  <div className="text-xs text-sky-300 leading-relaxed">
                                    {activePlatformPost.hashtags.join(' ')}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-3">
                                <div className="space-y-1">
                                  <label className="block text-[11px] font-semibold text-[#9CA3AF]">
                                    Tiêu đề bài đăng
                                  </label>
                                  <input
                                    type="text"
                                    value={activePlatformPost.title}
                                    onChange={(e) =>
                                      handleUpdateSinglePost(
                                        selectedContentPlan.planId,
                                        activePlatformPost.platform,
                                        { title: e.target.value }
                                      )
                                    }
                                    placeholder="Tiêu đề bài đăng..."
                                    className="w-full h-9 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs font-semibold text-white"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="block text-[11px] font-semibold text-[#9CA3AF]">
                                    Câu Hook mở đầu
                                  </label>
                                  <input
                                    type="text"
                                    value={activePlatformPost.hook}
                                    onChange={(e) =>
                                      handleUpdateSinglePost(
                                        selectedContentPlan.planId,
                                        activePlatformPost.platform,
                                        { hook: e.target.value }
                                      )
                                    }
                                    placeholder="Câu Hook mở đầu..."
                                    className="w-full h-9 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-[#E4B872]"
                                  />
                                </div>

                                <div className="space-y-1">
                                  <label className="block text-[11px] font-semibold text-[#9CA3AF]">
                                    Thân bài chi tiết
                                  </label>
                                  <textarea
                                    rows={9}
                                    value={activePlatformPost.description}
                                    onChange={(e) =>
                                      handleUpdateSinglePost(
                                        selectedContentPlan.planId,
                                        activePlatformPost.platform,
                                        { description: e.target.value }
                                      )
                                    }
                                    className="w-full p-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-[#E5E7EB] leading-relaxed"
                                  />
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  <div className="space-y-1">
                                    <label className="block text-[11px] font-semibold text-[#9CA3AF]">
                                      CTA cuối bài
                                    </label>
                                    <input
                                      type="text"
                                      value={activePlatformPost.cta}
                                      onChange={(e) =>
                                        handleUpdateSinglePost(
                                          selectedContentPlan.planId,
                                          activePlatformPost.platform,
                                          { cta: e.target.value }
                                        )
                                      }
                                      placeholder="CTA cuối bài..."
                                      className="w-full h-9 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-[#D1D5DB]"
                                    />
                                  </div>

                                  <div className="space-y-1">
                                    <label className="block text-[11px] font-semibold text-[#9CA3AF]">
                                      Hashtags (cách nhau bằng dấu cách)
                                    </label>
                                    <input
                                      type="text"
                                      value={activePlatformPost.hashtags.join(' ')}
                                      onChange={(e) =>
                                        handleUpdateSinglePost(
                                          selectedContentPlan.planId,
                                          activePlatformPost.platform,
                                          {
                                            hashtags: e.target.value
                                              .split(/\s+/)
                                              .filter(Boolean),
                                          }
                                        )
                                      }
                                      placeholder="#hashtag1 #hashtag2"
                                      className="w-full h-9 px-3 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-sky-300"
                                    />
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </>
                    )}
                  </>
                )}
              </section>
            </div>
          )}
        </div>
      ) : (
        /* 3A. Batch Render MP4 & Packaging ZIP */
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
            <div>
              <h2 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
                <Film className="w-4 h-4 text-[#E4B872]" />
                <span>Xuất Hàng Loạt MP4 ({plans.length} video)</span>
              </h2>
              <p className="text-[11.5px] text-[#9CA3AF] mt-0.5">
                Render WebCodecs & FFmpeg.wasm + OPFS không nghẽn RAM. Hoàn tất{' '}
                {completedRenders.length}/{plans.length} video.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08] text-[11px] text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={Boolean(config.autoDownloadEach)}
                  onChange={(e) =>
                    onChangeConfig((prev) => ({
                      ...prev,
                      autoDownloadEach: e.target.checked,
                    }))
                  }
                  className="accent-[#D4A359]"
                />
                <span>Tự tải từng MP4</span>
              </label>

              {isRenderingBatch ? (
                <button
                  type="button"
                  onClick={handleStopBatchRender}
                  className="h-9 px-3.5 rounded-lg bg-red-500 hover:bg-red-400 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5" />
                  <span>Dừng xuất</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={plans.length === 0}
                  onClick={() => void handleStartBatchRender()}
                  className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Xuất toàn bộ ({config.exportResolution})</span>
                </button>
              )}

              <button
                type="button"
                disabled={completedRenders.length === 0 || zipBuilding}
                onClick={() => void handleDownloadCombinedZip()}
                className="h-9 px-3.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 disabled:opacity-45 text-xs font-bold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                {zipBuilding ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Archive className="w-3.5 h-3.5" />
                )}
                <span>Tải ZIP Trọn Bộ (MP4 + TXT/CSV/JSON + Captions)</span>
              </button>
            </div>
          </div>

          {batchError && (
            <div className="p-2.5 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200">
              {batchError}
            </div>
          )}

          {plans.length === 0 ? (
            <div className="py-12 text-center text-xs text-[#9CA3AF]">
              Hãy lập kế hoạch ở tab 2. Lập Kế Hoạch & Pro Cut để xuất video hàng loạt.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[580px] overflow-y-auto pr-1">
              {plans.map((plan) => {
                const st = renderStatuses[plan.planId];
                const postCount = (postsByPlanId[plan.planId] || []).length;
                const resLabel = plan.exportResolution ?? config.exportResolution;
                return (
                  <div
                    key={plan.planId}
                    className="p-3.5 rounded-xl bg-[#0B0C0E] border border-white/[0.08] space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#F5F5F7] truncate">
                          #{plan.index} {plan.outputName}.mp4 · {plan.messageTitle}
                        </div>
                        <div className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                          {plan.totalDuration.toFixed(1)}s · {plan.aspectRatio} · {resLabel}
                          {postCount > 0 ? ` · ${postCount} bài viết` : ''}
                          {st ? ` · ${st.stageLabel}` : ' · Sẵn sàng xuất'}
                        </div>
                      </div>

                      {st?.state === 'done' ? (
                        <button
                          type="button"
                          onClick={() => void handleDownloadSingleVideo(st)}
                          className="h-8 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Tải MP4</span>
                        </button>
                      ) : st?.state === 'rendering' ? (
                        <span className="font-mono-tabular text-xs font-semibold text-[#E4B872] shrink-0">
                          {st.progressPercent}%
                        </span>
                      ) : null}
                    </div>

                    {st && (st.state === 'rendering' || st.state === 'done') && (
                      <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                        <div
                          className={`h-full transition-all ${
                            st.state === 'done' ? 'bg-emerald-400' : 'bg-[#D4A359]'
                          }`}
                          style={{ width: `${st.progressPercent}%` }}
                        />
                      </div>
                    )}

                    {st?.state === 'error' && st.errorMessage && (
                      <div className="text-[11px] text-red-300">{st.errorMessage}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
};
