import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Check,
  CheckCircle2,
  ExternalLink,
  FileSearch,
  FileText,
  Folder,
  FolderCog,
  Loader2,
  Pause,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Unplug,
  X,
} from 'lucide-react';
import {
  CategorySyncProgress,
  KnowledgeAnalyzeProgress,
  KnowledgeOcrProgress,
  analyzeKnowledgeCategoryOnClient,
  connectCategoryDriveOnServer,
  disconnectCategoryDriveOnServer,
  fetchAnalyzeProgressOnServer,
  fetchCategorySyncProgress,
  fetchContentRdState,
  fetchOcrProgressOnServer,
  pauseAnalyzeOnServer,
  pauseCategoryDriveTaskOnServer,
  pauseOcrOnServer,
  saveKnowledgeSynthesisOnServer,
  searchKnowledgeLibraryOnClient,
  startBackgroundAnalyzeOnServer,
  startOcrQueueOnServer,
  startScanCategoryDriveOnServer,
  startSyncCategoryDriveOnServer,
} from './contentApiClient';
import { DriveFolderPickerModal } from './DriveFolderPickerModal';
import {
  BookKnowledgeProfile,
  ContentRdDashboardState,
  EditableKnowledgeRule,
  isBookKnowledgeCategory,
  KNOWLEDGE_CATEGORIES,
  KnowledgeCategoryId,
  KnowledgeCategoryMeta,
  KnowledgeFileRecord,
  KnowledgeSearchHit,
} from './types';

interface KnowledgeLibrarySectionProps {
  state: ContentRdDashboardState;
  localDocsCount: number;
  defaultDriveRootId?: string | null;
  onStateChange: (next: ContentRdDashboardState) => void;
  onNotify?: (msg: string) => void;
}

function formatShortTime(ts: number | null | undefined): string {
  if (!ts) return 'Chưa có';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    });
  } catch {
    return '—';
  }
}

function formatAnalysisLabel(status: string): string {
  switch (status) {
    case 'confirmed':
      return 'Đã xác nhận';
    case 'analyzed':
      return 'Đã phân tích (chờ duyệt)';
    case 'analyzing':
      return 'Đang phân tích';
    case 'error':
      return 'Lỗi phân tích';
    default:
      return 'Chưa phân tích';
  }
}

type DrawerFilterKind =
  | 'all'
  | 'text_pdf'
  | 'scanned_pdf'
  | 'processed'
  | 'duplicate_pdf'
  | 'error_or_removed';

function formatFileKindLabel(f: KnowledgeFileRecord): { label: string; tone: string } {
  if (f.pdfKind === 'text_pdf') {
    return {
      label: 'PDF có chữ',
      tone: 'text-sky-300 border-sky-500/30 bg-sky-500/10',
    };
  }
  if (f.pdfKind === 'scanned_pdf') {
    return {
      label: 'PDF scan',
      tone: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
    };
  }
  if (f.pdfKind === 'duplicate_pdf') {
    return {
      label: 'Bản trùng',
      tone: 'text-[#9CA3AF] border-white/[0.12] bg-white/[0.04]',
    };
  }
  if (f.pdfKind === 'corrupted_pdf') {
    return {
      label: 'PDF lỗi',
      tone: 'text-red-300 border-red-500/30 bg-red-500/10',
    };
  }
  return {
    label: f.format.toUpperCase(),
    tone: 'text-[#D1D5DB] border-white/[0.1] bg-white/[0.04]',
  };
}

function formatFileStatusLabel(f: KnowledgeFileRecord): { text: string; tone: string } {
  if (f.isRemovedFromDrive || f.processingStatus === 'removed') {
    return { text: 'Đã gỡ trên Drive', tone: 'text-[#9CA3AF]' };
  }
  if (f.pdfKind === 'duplicate_pdf') {
    return { text: 'Bản trùng (bỏ qua)', tone: 'text-[#9CA3AF]' };
  }
  switch (f.processingStatus) {
    case 'processed':
      return {
        text: f.analysisStatus === 'analyzed' || f.analysisStatus === 'confirmed'
          ? 'Đã lập hồ sơ'
          : 'Sẵn sàng phân tích',
        tone: f.analysisStatus === 'analyzed' || f.analysisStatus === 'confirmed'
          ? 'text-emerald-300'
          : 'text-sky-300',
      };
    case 'scan_unreadable':
      return { text: 'Hàng đợi OCR (ưu tiên sau)', tone: 'text-amber-300' };
    case 'unsupported':
      return { text: 'Không hỗ trợ', tone: 'text-[#9CA3AF]' };
    case 'error':
      return { text: 'Lỗi đọc tệp', tone: 'text-red-300' };
    default:
      return {
        text: f.pdfKind === 'text_pdf' ? 'Chờ trích xuất' : 'Chờ xử lý',
        tone: 'text-[#D1D5DB]',
      };
  }
}

export const KnowledgeLibrarySection: React.FC<KnowledgeLibrarySectionProps> = ({
  state,
  localDocsCount,
  defaultDriveRootId,
  onStateChange,
  onNotify,
}) => {
  const [pickerCategory, setPickerCategory] = useState<KnowledgeCategoryMeta | null>(null);
  const [filesDrawerCat, setFilesDrawerCat] = useState<KnowledgeCategoryId | null>(null);
  const [drawerFilter, setDrawerFilter] = useState<DrawerFilterKind>('all');
  const [synthesisModalCat, setSynthesisModalCat] = useState<KnowledgeCategoryId | null>(null);

  const [batchSizeByCat, setBatchSizeByCat] = useState<Record<string, number>>({
    marketing_books: 10,
    management_books: 10,
    psychology_books: 10,
    industry_knowledge: 10,
    writing_style: 10,
    benchmark_articles: 10,
  });
  const [busyByCat, setBusyByCat] = useState<Record<string, string>>({});
  const [pausingByCat, setPausingByCat] = useState<Record<string, boolean>>({});
  const [syncProgressByCat, setSyncProgressByCat] = useState<
    Record<string, CategorySyncProgress | null>
  >({});
  const [analyzeProgressByCat, setAnalyzeProgressByCat] = useState<
    Record<string, KnowledgeAnalyzeProgress | null>
  >({});
  const [ocrProgressByCat, setOcrProgressByCat] = useState<
    Record<string, KnowledgeOcrProgress | null>
  >({});
  const syncPollTimersRef = useRef<Record<string, number>>({});
  const analyzePollTimersRef = useRef<Record<string, number>>({});
  const ocrPollTimersRef = useRef<Record<string, number>>({});
  const [actionError, setActionError] = useState<string | null>(null);

  // Global knowledge search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchCatFilter, setSearchCatFilter] = useState<KnowledgeCategoryId | 'all'>('all');
  const [searching, setSearching] = useState(false);
  const [searchHits, setSearchHits] = useState<KnowledgeSearchHit[] | null>(null);

  useEffect(() => {
    const syncTimers = syncPollTimersRef.current;
    const analyzeTimers = analyzePollTimersRef.current;
    const ocrTimers = ocrPollTimersRef.current;
    return () => {
      Object.values(syncTimers).forEach((id) => window.clearInterval(id));
      Object.values(analyzeTimers).forEach((id) => window.clearInterval(id));
      Object.values(ocrTimers).forEach((id) => window.clearInterval(id));
    };
  }, []);

  // Editable synthesis state for modal
  const [selectedBookFileId, setSelectedBookFileId] = useState<string>('');
  const [bookDraft, setBookDraft] = useState<BookKnowledgeProfile | null>(null);
  const [writingDraft, setWritingDraft] = useState(state.synthesis.writingStyle);
  const [benchmarkDraft, setBenchmarkDraft] = useState(state.synthesis.benchmarkArticles);
  const [industryDraft, setIndustryDraft] = useState(state.synthesis.industryKnowledge);
  const [savingSynthesis, setSavingSynthesis] = useState(false);

  const connectedCount = useMemo(
    () =>
      KNOWLEDGE_CATEGORIES.filter(
        (c) => state.connections[c.id]?.status === 'connected'
      ).length,
    [state.connections]
  );

  const totalBookProfilesCount = useMemo(
    () => Object.keys(state.synthesis.bookProfiles || {}).length,
    [state.synthesis.bookProfiles]
  );

  const globalOverview = useMemo(() => {
    const active = state.files.filter((f) => !f.isRemovedFromDrive);
    const textPdf = active.filter(
      (f) =>
        f.pdfKind === 'text_pdf' ||
        (!f.pdfKind && f.format === 'pdf' && f.processingStatus === 'processed')
    ).length;
    const scannedPdf = active.filter(
      (f) =>
        f.pdfKind === 'scanned_pdf' ||
        (!f.pdfKind && f.processingStatus === 'scan_unreadable')
    ).length;
    const processed = active.filter((f) => f.processingStatus === 'processed').length;
    const needReprocess = active.filter(
      (f) => f.needReprocess || f.processingStatus === 'pending'
    ).length;
    const dupOrError = active.filter(
      (f) =>
        f.pdfKind === 'duplicate_pdf' ||
        f.pdfKind === 'corrupted_pdf' ||
        f.processingStatus === 'error'
    ).length;
    return {
      totalActive: active.length,
      textPdf,
      scannedPdf,
      processed,
      needReprocess,
      dupOrError,
    };
  }, [state.files]);

  const setCatBusy = (catId: KnowledgeCategoryId, label: string | null) => {
    setBusyByCat((prev) => {
      const next = { ...prev };
      if (label) next[catId] = label;
      else delete next[catId];
      return next;
    });
  };

  const stopProgressPolling = (catId: KnowledgeCategoryId) => {
    const timerId = syncPollTimersRef.current[catId];
    if (timerId) {
      window.clearInterval(timerId);
      delete syncPollTimersRef.current[catId];
    }
    setSyncProgressByCat((prev) => {
      const next = { ...prev };
      delete next[catId];
      return next;
    });
    setPausingByCat((prev) => {
      const next = { ...prev };
      delete next[catId];
      return next;
    });
  };

  const watchBackgroundJob = (cat: KnowledgeCategoryMeta, busyLabel: string) => {
    setCatBusy(cat.id, busyLabel);
    const existingTimer = syncPollTimersRef.current[cat.id];
    if (existingTimer) {
      window.clearInterval(existingTimer);
    }

    let inFlight = false;
    syncPollTimersRef.current[cat.id] = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void fetchCategorySyncProgress(cat.id)
        .then(async (prog) => {
          if (!prog) return;
          setSyncProgressByCat((prev) => ({ ...prev, [cat.id]: prog }));
          if (!prog.active || prog.phase === 'done' || prog.phase === 'error') {
            stopProgressPolling(cat.id);
            setCatBusy(cat.id, null);
            try {
              const latestState = await fetchContentRdState();
              onStateChange(latestState);
            } catch {
              // ignore
            }
            if (prog.phase === 'error') {
              setActionError(prog.message || 'Tác vụ Google Drive gặp lỗi.');
            } else if (prog.message) {
              onNotify?.(prog.message);
            }
          }
        })
        .finally(() => {
          inFlight = false;
        });
    }, 550);
  };

  useEffect(() => {
    let cancelled = false;
    void Promise.all(
      KNOWLEDGE_CATEGORIES.map(async (cat) => {
        if (state.connections[cat.id]?.status !== 'connected') return;
        const [syncProg, analyzeProg, ocrProg] = await Promise.all([
          fetchCategorySyncProgress(cat.id),
          fetchAnalyzeProgressOnServer(cat.id),
          fetchOcrProgressOnServer(cat.id),
        ]);
        if (cancelled) return;
        if (syncProg && syncProg.active) {
          setSyncProgressByCat((prev) => ({ ...prev, [cat.id]: syncProg }));
          watchBackgroundJob(
            cat,
            syncProg.message.toLowerCase().includes('phân loại') ? 'Đang quét...' : 'Đang đồng bộ...'
          );
        }
        if (analyzeProg && analyzeProg.active) {
          setAnalyzeProgressByCat((prev) => ({ ...prev, [cat.id]: analyzeProg }));
          watchBackgroundAnalyze(cat);
        }
        if (ocrProg && ocrProg.active) {
          setOcrProgressByCat((prev) => ({ ...prev, [cat.id]: ocrProg }));
          watchBackgroundOcr(cat.id);
        }
      })
    );
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSearchKnowledge = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = searchQuery.trim();
    if (!q) {
      setSearchHits(null);
      return;
    }
    setSearching(true);
    setActionError(null);
    try {
      const hits = await searchKnowledgeLibraryOnClient({
        query: q,
        categoryId: searchCatFilter,
        limit: 30,
      });
      setSearchHits(hits);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Tìm kiếm tri thức thất bại.');
    } finally {
      setSearching(false);
    }
  };

  const handleConnectFolder = async (catId: KnowledgeCategoryId, folderInput: string) => {
    setActionError(null);
    const res = await connectCategoryDriveOnServer(catId, folderInput);
    onStateChange(res.state);
    onNotify?.(`Đã kết nối thư mục "${res.connection.folderName}".`);
  };

  const handleDisconnect = async (cat: KnowledgeCategoryMeta) => {
    setActionError(null);
    setCatBusy(cat.id, 'Đang ngắt...');
    try {
      const res = await disconnectCategoryDriveOnServer(cat.id);
      onStateChange(res.state);
      onNotify?.(`Đã ngắt kết nối Google Drive cho "${cat.title}".`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Ngắt kết nối thất bại.');
    } finally {
      setCatBusy(cat.id, null);
    }
  };

  const handleScan = async (cat: KnowledgeCategoryMeta, forceFull = false) => {
    setActionError(null);
    setCatBusy(cat.id, 'Đang quét...');
    try {
      const res = await startScanCategoryDriveOnServer(cat.id, { forceFull });
      setSyncProgressByCat((prev) => ({ ...prev, [cat.id]: res.progress }));
      watchBackgroundJob(cat, 'Đang quét...');
    } catch (err) {
      stopProgressPolling(cat.id);
      setCatBusy(cat.id, null);
      setActionError(err instanceof Error ? err.message : 'Quét & phân loại Google Drive thất bại.');
    }
  };

  const handlePause = async (cat: KnowledgeCategoryMeta) => {
    setPausingByCat((prev) => ({ ...prev, [cat.id]: true }));
    try {
      await pauseCategoryDriveTaskOnServer(cat.id);
      onNotify?.(`Đang tạm dừng "${cat.title}" tại điểm lưu an toàn gần nhất...`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể gửi yêu cầu tạm dừng.');
      setPausingByCat((prev) => ({ ...prev, [cat.id]: false }));
    }
  };

  const handleSync = async (cat: KnowledgeCategoryMeta, forceFull = false) => {
    setActionError(null);
    setCatBusy(cat.id, 'Đang đồng bộ...');
    try {
      const res = await startSyncCategoryDriveOnServer(cat.id, forceFull);
      setSyncProgressByCat((prev) => ({ ...prev, [cat.id]: res.progress }));
      watchBackgroundJob(cat, 'Đang đồng bộ...');
    } catch (err) {
      stopProgressPolling(cat.id);
      setCatBusy(cat.id, null);
      setActionError(err instanceof Error ? err.message : 'Đồng bộ Google Drive thất bại.');
    }
  };

  const stopAnalyzePolling = (catId: KnowledgeCategoryId) => {
    const timerId = analyzePollTimersRef.current[catId];
    if (timerId) {
      window.clearInterval(timerId);
      delete analyzePollTimersRef.current[catId];
    }
    setAnalyzeProgressByCat((prev) => {
      const next = { ...prev };
      delete next[catId];
      return next;
    });
    setPausingByCat((prev) => ({ ...prev, [catId]: false }));
  };

  const watchBackgroundAnalyze = (cat: KnowledgeCategoryMeta) => {
    setCatBusy(cat.id, 'Đang phân tích...');
    const existing = analyzePollTimersRef.current[cat.id];
    if (existing) window.clearInterval(existing);

    let inFlight = false;
    analyzePollTimersRef.current[cat.id] = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void fetchAnalyzeProgressOnServer(cat.id)
        .then(async (prog) => {
          if (!prog) return;
          setAnalyzeProgressByCat((prev) => ({ ...prev, [cat.id]: prog }));
          if (!prog.active) {
            stopAnalyzePolling(cat.id);
            setCatBusy(cat.id, null);
            try {
              const latest = await fetchContentRdState();
              onStateChange(latest);
            } catch {
              // ignore
            }
            if (prog.phase === 'error') {
              setActionError(prog.message || 'Phân tích tri thức gặp lỗi.');
            } else if (prog.message) {
              onNotify?.(prog.message);
            }
          }
        })
        .finally(() => {
          inFlight = false;
        });
    }, 900);
  };

  const stopOcrPolling = (catId: KnowledgeCategoryId) => {
    const timerId = ocrPollTimersRef.current[catId];
    if (timerId) {
      window.clearInterval(timerId);
      delete ocrPollTimersRef.current[catId];
    }
    setOcrProgressByCat((prev) => {
      const next = { ...prev };
      delete next[catId];
      return next;
    });
    setPausingByCat((prev) => ({ ...prev, [catId]: false }));
  };

  const watchBackgroundOcr = (catId: KnowledgeCategoryId) => {
    const existing = ocrPollTimersRef.current[catId];
    if (existing) window.clearInterval(existing);

    let inFlight = false;
    ocrPollTimersRef.current[catId] = window.setInterval(() => {
      if (inFlight) return;
      inFlight = true;
      void fetchOcrProgressOnServer(catId)
        .then(async (prog) => {
          if (!prog) return;
          setOcrProgressByCat((prev) => ({ ...prev, [catId]: prog }));
          if (!prog.active) {
            stopOcrPolling(catId);
            try {
              const latest = await fetchContentRdState();
              onStateChange(latest);
            } catch {
              // ignore
            }
            if (prog.phase === 'error') {
              setActionError(prog.message || 'OCR PDF scan gặp lỗi.');
            } else if (prog.message) {
              onNotify?.(prog.message);
            }
          }
        })
        .finally(() => {
          inFlight = false;
        });
    }, 900);
  };

  const handleAnalyze = async (cat: KnowledgeCategoryMeta, fileId?: string) => {
    setActionError(null);
    const batchSize = batchSizeByCat[cat.id] ?? 10;

    if (fileId) {
      setCatBusy(cat.id, 'Đang lập hồ sơ...');
      try {
        const res = await analyzeKnowledgeCategoryOnClient(cat.id, {
          fileId,
          batchSize: 1,
          onlyUnanalyzed: false,
        });
        onStateChange(res.state);
        onNotify?.(res.message);
      } catch (err) {
        setActionError(err instanceof Error ? err.message : 'Phân tích tri thức thất bại.');
      } finally {
        setCatBusy(cat.id, null);
      }
      return;
    }

    setCatBusy(cat.id, 'Đang phân tích...');
    try {
      const res = await startBackgroundAnalyzeOnServer(cat.id, {
        batchSize,
        onlyUnanalyzed: true,
      });
      setAnalyzeProgressByCat((prev) => ({ ...prev, [cat.id]: res.progress }));
      watchBackgroundAnalyze(cat);
    } catch (err) {
      stopAnalyzePolling(cat.id);
      setCatBusy(cat.id, null);
      setActionError(err instanceof Error ? err.message : 'Phân tích tri thức thất bại.');
    }
  };

  const handlePauseAnalyze = async (cat: KnowledgeCategoryMeta) => {
    setPausingByCat((prev) => ({ ...prev, [cat.id]: true }));
    try {
      await pauseAnalyzeOnServer(cat.id);
      onNotify?.(`Đang tạm dừng phân tích "${cat.title}" sau cuốn sách hiện tại...`);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể gửi yêu cầu tạm dừng.');
      setPausingByCat((prev) => ({ ...prev, [cat.id]: false }));
    }
  };

  const handleRunOcr = async (catId: KnowledgeCategoryId, fileId?: string, maxFiles = 3) => {
    setActionError(null);
    try {
      const res = await startOcrQueueOnServer(catId, { fileId, maxFiles });
      setOcrProgressByCat((prev) => ({ ...prev, [catId]: res.progress }));
      watchBackgroundOcr(catId);
    } catch (err) {
      stopOcrPolling(catId);
      setActionError(err instanceof Error ? err.message : 'Không thể chạy OCR cho tệp scan.');
    }
  };

  const handlePauseOcr = async (catId: KnowledgeCategoryId) => {
    setPausingByCat((prev) => ({ ...prev, [catId]: true }));
    try {
      await pauseOcrOnServer(catId);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể tạm dừng OCR.');
      setPausingByCat((prev) => ({ ...prev, [catId]: false }));
    }
  };

  const getCategoryBookProfiles = (catId: KnowledgeCategoryId): BookKnowledgeProfile[] => {
    const allProfiles = Object.values(state.synthesis.bookProfiles || {});
    const matched = allProfiles.filter((bp) => {
      if (bp.categoryId) return bp.categoryId === catId;
      const file = state.files.find((f) => f.id === bp.fileId);
      return file ? file.categoryId === catId : catId === 'marketing_books';
    });
    return matched;
  };

  const openSynthesisModal = (catId: KnowledgeCategoryId, preferFileId?: string) => {
    setActionError(null);
    if (isBookKnowledgeCategory(catId)) {
      const catBooks = getCategoryBookProfiles(catId);
      const chosen =
        (preferFileId && catBooks.find((b) => b.fileId === preferFileId)) ||
        catBooks[0] ||
        null;
      setSelectedBookFileId(chosen?.fileId || '');
      setBookDraft(chosen ? { ...chosen } : null);
    } else if (catId === 'writing_style') {
      setWritingDraft({ ...state.synthesis.writingStyle });
    } else if (catId === 'benchmark_articles') {
      setBenchmarkDraft({ ...state.synthesis.benchmarkArticles });
    } else if (catId === 'industry_knowledge') {
      setIndustryDraft({ ...state.synthesis.industryKnowledge });
    }
    setSynthesisModalCat(catId);
  };

  const handleSaveSynthesis = async (markConfirmed: boolean) => {
    if (!synthesisModalCat) return;
    setSavingSynthesis(true);
    setActionError(null);
    try {
      let payload: unknown = null;
      if (isBookKnowledgeCategory(synthesisModalCat) && bookDraft) {
        payload = {
          fileId: bookDraft.fileId,
          profile: {
            ...bookDraft,
            categoryId: synthesisModalCat,
            confirmed: markConfirmed ? true : bookDraft.confirmed,
          },
        };
      } else if (synthesisModalCat === 'writing_style') {
        payload = writingDraft;
      } else if (synthesisModalCat === 'benchmark_articles') {
        payload = benchmarkDraft;
      } else if (synthesisModalCat === 'industry_knowledge') {
        payload = industryDraft;
      }
      if (!payload) return;
      const res = await saveKnowledgeSynthesisOnServer({
        categoryId: synthesisModalCat,
        payload,
        markConfirmed,
      });
      onStateChange(res.state);
      onNotify?.(
        markConfirmed
          ? 'Đã xác nhận & chốt bộ quy tắc tri thức vào phiên bản mới.'
          : 'Đã lưu chỉnh sửa hồ sơ tri thức.'
      );
      setSynthesisModalCat(null);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể lưu quy tắc tri thức.');
    } finally {
      setSavingSynthesis(false);
    }
  };

  const drawerCategoryFiles = useMemo(() => {
    if (!filesDrawerCat) return [];
    return state.files
      .filter((f) => f.categoryId === filesDrawerCat)
      .sort((a, b) => Number(Boolean(a.isRemovedFromDrive)) - Number(Boolean(b.isRemovedFromDrive)));
  }, [filesDrawerCat, state.files]);

  const drawerCounts = useMemo(() => {
    const all = drawerCategoryFiles.length;
    const textPdf = drawerCategoryFiles.filter(
      (f) => !f.isRemovedFromDrive && f.pdfKind === 'text_pdf'
    ).length;
    const scannedPdf = drawerCategoryFiles.filter(
      (f) =>
        !f.isRemovedFromDrive &&
        (f.pdfKind === 'scanned_pdf' || f.processingStatus === 'scan_unreadable')
    ).length;
    const processed = drawerCategoryFiles.filter(
      (f) => !f.isRemovedFromDrive && f.processingStatus === 'processed'
    ).length;
    const duplicate = drawerCategoryFiles.filter(
      (f) => !f.isRemovedFromDrive && f.pdfKind === 'duplicate_pdf'
    ).length;
    const errorOrRemoved = drawerCategoryFiles.filter(
      (f) =>
        f.isRemovedFromDrive ||
        f.pdfKind === 'corrupted_pdf' ||
        f.processingStatus === 'error' ||
        f.processingStatus === 'removed'
    ).length;
    return { all, textPdf, scannedPdf, processed, duplicate, errorOrRemoved };
  }, [drawerCategoryFiles]);

  const drawerFiles = useMemo(() => {
    return drawerCategoryFiles.filter((f) => {
      switch (drawerFilter) {
        case 'text_pdf':
          return !f.isRemovedFromDrive && f.pdfKind === 'text_pdf';
        case 'scanned_pdf':
          return (
            !f.isRemovedFromDrive &&
            (f.pdfKind === 'scanned_pdf' || f.processingStatus === 'scan_unreadable')
          );
        case 'processed':
          return !f.isRemovedFromDrive && f.processingStatus === 'processed';
        case 'duplicate_pdf':
          return !f.isRemovedFromDrive && f.pdfKind === 'duplicate_pdf';
        case 'error_or_removed':
          return (
            f.isRemovedFromDrive ||
            f.pdfKind === 'corrupted_pdf' ||
            f.processingStatus === 'error' ||
            f.processingStatus === 'removed'
          );
        default:
          return true;
      }
    });
  }, [drawerCategoryFiles, drawerFilter]);

  const activePickerCurrentUrl = pickerCategory
    ? state.connections[pickerCategory.id]?.folderUrl || ''
    : '';

  const modalBookProfiles = useMemo(
    () =>
      synthesisModalCat && isBookKnowledgeCategory(synthesisModalCat)
        ? getCategoryBookProfiles(synthesisModalCat)
        : [],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [synthesisModalCat, state.synthesis.bookProfiles, state.files]
  );

  return (
    <div className="space-y-4">
      {/* Header + Global Search */}
      <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/[0.08]">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-[#E4B872] shrink-0" />
              <h2 className="text-sm font-bold text-[#F5F5F7]">
                Tab A · Thư viện Tri thức & Hồ sơ Sách (6 Nhóm Nguồn)
              </h2>
            </div>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5 font-mono-tabular">
              {connectedCount}/6 thư mục Drive · {globalOverview.processed} tệp sẵn sàng ·{' '}
              {totalBookProfilesCount} hồ sơ sách · {localDocsCount} tài liệu nội bộ · Tri thức v
              {state.globalKnowledgeVersion}
            </p>
          </div>
        </div>

        {/* Global Knowledge Search + Citations */}
        <form onSubmit={(e) => void handleSearchKnowledge(e)} className="flex flex-wrap gap-2">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm kiếm khái niệm, mô hình, luận điểm, đoạn trích kèm nguồn gốc trong 6 nhóm tri thức..."
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white focus:border-[#D4A359] outline-none"
            />
          </div>
          <select
            value={searchCatFilter}
            onChange={(e) =>
              setSearchCatFilter(e.target.value as KnowledgeCategoryId | 'all')
            }
            className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
          >
            <option value="all">Cả 6 nhóm tri thức</option>
            {KNOWLEDGE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.orderNumber}. {c.title}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={searching}
            className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            {searching ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Search className="w-3.5 h-3.5" />
            )}
            <span>Tìm tri thức</span>
          </button>
          {searchHits !== null && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSearchHits(null);
              }}
              className="h-9 px-3 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs text-[#D1D5DB] cursor-pointer whitespace-nowrap"
            >
              Đóng kết quả
            </button>
          )}
        </form>

        {/* Search Results with Source Citations */}
        {searchHits !== null && (
          <div className="rounded-lg bg-[#0B0C0E] border border-[#D4A359]/30 p-3 space-y-2">
            <div className="text-[11px] font-semibold text-[#E4B872] flex items-center justify-between">
              <span>
                Kết quả tra cứu nguồn gốc ({searchHits.length} trích xuất)
              </span>
            </div>
            {searchHits.length === 0 ? (
              <div className="py-4 text-center text-xs text-[#9CA3AF]">
                Không tìm thấy khái niệm hoặc trích dẫn khớp với "{searchQuery}".
              </div>
            ) : (
              <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.06]">
                {searchHits.map((hit) => (
                  <div key={hit.id} className="py-2 first:pt-0 last:pb-0 space-y-1 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold text-[#E4B872] flex flex-wrap items-center gap-x-1.5">
                        <span>{hit.docTitle}</span>
                        {hit.author && <span className="text-[#9CA3AF]">· {hit.author}</span>}
                        {hit.chapter && <span className="text-[#9CA3AF]">· {hit.chapter}</span>}
                        {hit.pageRange && (
                          <span className="text-[#9CA3AF] font-mono-tabular">
                            · {hit.pageRange}
                          </span>
                        )}
                      </div>
                      <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                        {KNOWLEDGE_CATEGORIES.find((c) => c.id === hit.categoryId)?.title}
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#D1D5DB] leading-relaxed">{hit.excerpt}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {actionError && (
          <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-200 flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-red-300 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Overview KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
          <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.07]">
            <div className="text-[10px] text-[#9CA3AF]">Tổng tệp Drive</div>
            <div className="text-sm font-bold font-mono-tabular text-[#F5F5F7]">
              {globalOverview.totalActive}
            </div>
          </div>
          <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.07]">
            <div className="text-[10px] text-[#9CA3AF]">PDF có chữ</div>
            <div className="text-sm font-bold font-mono-tabular text-sky-300">
              {globalOverview.textPdf}
            </div>
          </div>
          <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.07]">
            <div className="text-[10px] text-[#9CA3AF]">Hàng đợi OCR (Scan)</div>
            <div className="text-sm font-bold font-mono-tabular text-amber-300">
              {globalOverview.scannedPdf}
            </div>
          </div>
          <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.07]">
            <div className="text-[10px] text-[#9CA3AF]">Đã trích xuất văn bản</div>
            <div className="text-sm font-bold font-mono-tabular text-emerald-300">
              {globalOverview.processed}
            </div>
          </div>
          <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.07]">
            <div className="text-[10px] text-[#9CA3AF]">Hồ sơ sách (Lớp 2)</div>
            <div className="text-sm font-bold font-mono-tabular text-[#E4B872]">
              {totalBookProfilesCount}
            </div>
          </div>
          <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.07]">
            <div className="text-[10px] text-[#9CA3AF]">Trùng / Lỗi</div>
            <div className="text-sm font-bold font-mono-tabular text-red-300">
              {globalOverview.dupOrError}
            </div>
          </div>
        </div>
      </section>

      {/* 6 Category Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {KNOWLEDGE_CATEGORIES.map((cat) => {
          const conn = state.connections[cat.id];
          const isConnected = conn?.status === 'connected';
          const busyText = busyByCat[cat.id];
          const isScanningOrSyncing = Boolean(
            busyText && (busyText.includes('quét') || busyText.includes('đồng bộ'))
          );
          const isPausing = Boolean(pausingByCat[cat.id]);
          const syncProg = syncProgressByCat[cat.id];
          const analyzeProg = analyzeProgressByCat[cat.id];
          const isAnalyzingBg = Boolean(analyzeProg?.active);
          const catFiles = state.files.filter(
            (f) => f.categoryId === cat.id && !f.isRemovedFromDrive
          );
          const catBookCount = isBookKnowledgeCategory(cat.id)
            ? getCategoryBookProfiles(cat.id).length
            : 0;
          const unanalyzedProcessedCount = catFiles.filter(
            (f) =>
              f.processingStatus === 'processed' &&
              f.analysisStatus !== 'analyzed' &&
              f.analysisStatus !== 'confirmed'
          ).length;

          const textPdfCount =
            conn?.scanStats?.textPdfCount ??
            catFiles.filter(
              (f) =>
                f.pdfKind === 'text_pdf' ||
                (!f.pdfKind && f.format === 'pdf' && f.processingStatus === 'processed')
            ).length;
          const scanWarningCount =
            conn?.scanStats?.scannedPdfCount ??
            catFiles.filter(
              (f) => f.pdfKind === 'scanned_pdf' || f.processingStatus === 'scan_unreadable'
            ).length;
          const duplicateCount =
            conn?.scanStats?.duplicateCount ??
            catFiles.filter((f) => f.pdfKind === 'duplicate_pdf').length;
          const corruptedCount =
            conn?.scanStats?.corruptedCount ??
            catFiles.filter(
              (f) => f.pdfKind === 'corrupted_pdf' || f.processingStatus === 'error'
            ).length;

          return (
            <article
              key={cat.id}
              className={`rounded-xl p-4 border flex flex-col justify-between gap-3 ${
                isBookKnowledgeCategory(cat.id)
                  ? 'bg-[#141720] border-[#D4A359]/25'
                  : 'bg-[#13161C] border-white/[0.08]'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold tracking-wider uppercase text-[#E4B872] mb-0.5">
                      Nhóm {cat.orderNumber}
                      {cat.badge ? ` · ${cat.badge}` : ''}
                    </div>
                    <h3 className="text-sm font-bold text-[#F5F5F7] truncate">{cat.title}</h3>
                    <p className="text-[11px] text-[#9CA3AF]">{cat.subtitle}</p>
                  </div>
                  <span
                    className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                      isConnected
                        ? 'text-emerald-300'
                        : conn?.status === 'error'
                          ? 'text-red-300'
                          : 'text-[#9CA3AF]'
                    }`}
                  >
                    {isConnected
                      ? 'Đã kết nối'
                      : conn?.status === 'error'
                        ? 'Lỗi kết nối'
                        : 'Chưa kết nối'}
                  </span>
                </div>

                <p className="text-[11.5px] text-[#D1D5DB] leading-relaxed">
                  {cat.roleDescription}
                </p>

                {/* Connected Folder Info */}
                <div className="px-3 py-2 rounded-lg bg-[#0B0C0E] border border-white/[0.06] flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0">
                    <div className="text-[10px] text-[#9CA3AF]">
                      Thư mục Google Drive (quét đệ quy thư mục con)
                    </div>
                    <div className="text-xs font-medium text-[#F5F5F7] truncate">
                      {isConnected && conn.folderName
                        ? conn.folderName
                        : 'Chưa gắn thư mục Drive'}
                    </div>
                  </div>
                  {isConnected && conn.folderUrl && (
                    <a
                      href={conn.folderUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-[#E4B872] hover:underline inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                    >
                      <span>Mở Drive</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>

                {/* Stats Strip */}
                <div className="grid grid-cols-4 gap-2 text-[11px]">
                  <div className="px-2 py-1.5 rounded bg-[#0B0C0E] border border-white/[0.05]">
                    <div className="text-[10px] text-[#9CA3AF]">Tổng tệp</div>
                    <div className="font-mono-tabular font-semibold text-[#F5F5F7]">
                      {conn?.totalFiles || 0}
                    </div>
                  </div>
                  <div className="px-2 py-1.5 rounded bg-[#0B0C0E] border border-white/[0.05]">
                    <div className="text-[10px] text-[#9CA3AF]">Đã đọc chữ</div>
                    <div className="font-mono-tabular font-semibold text-emerald-300">
                      {conn?.processedSuccessCount || 0}
                    </div>
                  </div>
                  <div className="px-2 py-1.5 rounded bg-[#0B0C0E] border border-white/[0.05]">
                    <div className="text-[10px] text-[#9CA3AF]">
                      {isBookKnowledgeCategory(cat.id) ? 'Hồ sơ sách' : 'Scan / Lỗi'}
                    </div>
                    <div className="font-mono-tabular font-semibold text-[#E4B872]">
                      {isBookKnowledgeCategory(cat.id)
                        ? `${catBookCount}`
                        : `${conn?.errorCount || 0}`}
                    </div>
                  </div>
                  <div className="px-2 py-1.5 rounded bg-[#0B0C0E] border border-white/[0.05]">
                    <div className="text-[10px] text-[#9CA3AF]">Đồng bộ</div>
                    <div className="font-mono-tabular text-[#D1D5DB] truncate">
                      {formatShortTime(conn?.lastSyncedAt)}
                    </div>
                  </div>
                </div>

                {isScanningOrSyncing && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-[#D4A359]/10 border border-[#D4A359]/30 text-[11px] text-[#E4B872] flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span className="truncate">
                        {syncProg?.message || 'Đang quét thư mục Google Drive...'}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={isPausing}
                      onClick={() => void handlePause(cat)}
                      className="h-6 px-2 rounded bg-[#0B0C0E]/80 border border-[#D4A359]/40 hover:bg-[#0B0C0E] text-[10.5px] font-medium text-[#E4B872] inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Pause className="w-3 h-3" />
                      <span>{isPausing ? 'Đang dừng...' : 'Tạm dừng'}</span>
                    </button>
                  </div>
                )}

                {isAnalyzingBg && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-[11px] text-emerald-300 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      <span className="truncate">{analyzeProg?.message}</span>
                    </div>
                    <button
                      type="button"
                      disabled={isPausing}
                      onClick={() => void handlePauseAnalyze(cat)}
                      className="h-6 px-2 rounded bg-[#0B0C0E]/80 border border-emerald-400/40 hover:bg-[#0B0C0E] text-[10.5px] font-medium text-emerald-300 inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <Pause className="w-3 h-3" />
                      <span>{isPausing ? 'Đang dừng...' : 'Tạm dừng'}</span>
                    </button>
                  </div>
                )}

                {(catFiles.length > 0 || conn?.lastScannedAt) && (
                  <div className="text-[11px] text-[#9CA3AF] font-mono-tabular flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="text-sky-300">{textPdfCount} PDF chữ</span>
                    <span>·</span>
                    <span className={scanWarningCount > 0 ? 'text-amber-300' : ''}>
                      {scanWarningCount} PDF scan (hàng đợi OCR)
                    </span>
                    {duplicateCount > 0 && (
                      <>
                        <span>·</span>
                        <span>{duplicateCount} trùng</span>
                      </>
                    )}
                    {corruptedCount > 0 && (
                      <>
                        <span>·</span>
                        <span className="text-red-300">{corruptedCount} lỗi</span>
                      </>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
                  <span>
                    Trạng thái:{' '}
                    <span className="text-[#E4B872] font-medium">
                      {formatAnalysisLabel(conn?.analysisStatus || 'idle')}
                    </span>
                  </span>
                  {isBookKnowledgeCategory(cat.id) && unanalyzedProcessedCount > 0 && (
                    <span className="text-sky-300 font-mono-tabular">
                      Còn {unanalyzedProcessedCount} sách chưa lập hồ sơ
                    </span>
                  )}
                </div>
              </div>

              {/* Action Buttons + Batch Size */}
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/[0.06]">
                <button
                  type="button"
                  disabled={Boolean(busyText)}
                  onClick={() => setPickerCategory(cat)}
                  className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] disabled:opacity-50 text-[11.5px] font-medium text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FolderCog className="w-3.5 h-3.5 text-[#E4B872]" />
                  <span>{isConnected ? 'Đổi thư mục' : 'Chọn thư mục'}</span>
                </button>

                {isConnected && (
                  <>
                    <button
                      type="button"
                      disabled={Boolean(busyText)}
                      onClick={() => void handleScan(cat, false)}
                      className="h-8 px-2.5 rounded-lg bg-[#0B0C0E] border border-sky-400/35 hover:border-sky-400/70 disabled:opacity-50 text-[11.5px] font-medium text-sky-300 inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {busyText?.includes('quét') ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <FileSearch className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {busyText?.includes('quét') && syncProg?.total
                          ? `Quét ${syncProg.current}/${syncProg.total}`
                          : busyText?.includes('quét')
                            ? busyText
                            : 'Quét PDF'}
                      </span>
                    </button>

                    <button
                      type="button"
                      disabled={Boolean(busyText)}
                      onClick={() => void handleSync(cat, false)}
                      className="h-8 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-[11.5px] font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      {busyText?.includes('đồng bộ') ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <RefreshCw className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {busyText?.includes('đồng bộ')
                          ? syncProg?.phase === 'syncing' && syncProg.total > 0
                            ? `Tải ${syncProg.current}/${syncProg.total}`
                            : busyText
                          : 'Đồng bộ'}
                      </span>
                    </button>

                    <div className="inline-flex items-center rounded-lg bg-[#0B0C0E] border border-white/[0.1] overflow-hidden">
                      {isBookKnowledgeCategory(cat.id) && (
                        <select
                          aria-label="Số lượng sách mỗi đợt phân tích"
                          value={batchSizeByCat[cat.id] ?? 10}
                          disabled={Boolean(busyText)}
                          onChange={(e) =>
                            setBatchSizeByCat((prev) => ({
                              ...prev,
                              [cat.id]: Number(e.target.value),
                            }))
                          }
                          className="h-8 pl-2 pr-1 bg-transparent text-[11px] font-mono-tabular text-[#E4B872] border-r border-white/[0.08] outline-none"
                        >
                          <option value={5} className="bg-[#0B0C0E]">5/đợt</option>
                          <option value={10} className="bg-[#0B0C0E]">10/đợt</option>
                          <option value={25} className="bg-[#0B0C0E]">25/đợt</option>
                          <option value={50} className="bg-[#0B0C0E]">50/đợt</option>
                          <option value={0} className="bg-[#0B0C0E]">Toàn bộ</option>
                        </select>
                      )}
                      <button
                        type="button"
                        disabled={Boolean(busyText) || (conn?.processedSuccessCount || 0) === 0}
                        onClick={() => void handleAnalyze(cat)}
                        className="h-8 px-2.5 hover:bg-white/[0.05] disabled:opacity-45 text-[11.5px] font-medium text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        {busyText?.includes('phân tích') || busyText?.includes('hồ sơ') ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="w-3.5 h-3.5" />
                        )}
                        <span>
                          {isAnalyzingBg && analyzeProg
                            ? `Hồ sơ ${analyzeProg.current}/${analyzeProg.total}`
                            : busyText?.includes('phân tích') || busyText?.includes('hồ sơ')
                              ? busyText
                              : 'Phân tích đợt'}
                        </span>
                      </button>
                    </div>
                  </>
                )}

                {(catFiles.length > 0 || (conn?.removedCount || 0) > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      setDrawerFilter('all');
                      setFilesDrawerCat(cat.id);
                    }}
                    className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[11.5px] text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>Tệp ({catFiles.length})</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => openSynthesisModal(cat.id)}
                  className="h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[11.5px] text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{isBookKnowledgeCategory(cat.id) ? `Hồ sơ sách (${catBookCount})` : 'Quy tắc'}</span>
                </button>

                {isConnected && (
                  <button
                    type="button"
                    disabled={Boolean(busyText)}
                    onClick={() => void handleDisconnect(cat)}
                    title="Ngắt kết nối Google Drive khỏi nhóm này"
                    className="h-8 px-2 rounded-lg bg-white/[0.04] hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 inline-flex items-center cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Unplug className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Drive Folder Picker */}
      <DriveFolderPickerModal
        isOpen={Boolean(pickerCategory)}
        category={pickerCategory}
        currentFolderUrl={activePickerCurrentUrl}
        defaultDriveRootId={defaultDriveRootId}
        onClose={() => setPickerCategory(null)}
        onSelectFolder={async (folderInput) => {
          if (!pickerCategory) return;
          await handleConnectFolder(pickerCategory.id, folderInput);
        }}
      />

      {/* Files List Modal */}
      {filesDrawerCat && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-xl bg-[#13161C] border border-white/[0.1] shadow-2xl flex flex-col max-h-[85vh]">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#E4B872] font-semibold">
                  Danh sách Tài liệu ·{' '}
                  {KNOWLEDGE_CATEGORIES.find((c) => c.id === filesDrawerCat)?.title}
                </div>
                <h3 className="text-sm font-bold text-[#F5F5F7]">
                  Trạng thái trích xuất, hàng đợi OCR & phân tích từng sách
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setFilesDrawerCat(null)}
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-4 py-2.5 border-b border-white/[0.06] bg-[#101218] flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: `Tất cả (${drawerCounts.all})` },
                    { id: 'text_pdf', label: `PDF chữ (${drawerCounts.textPdf})` },
                    { id: 'scanned_pdf', label: `Hàng đợi OCR (${drawerCounts.scannedPdf})` },
                    { id: 'processed', label: `Đã trích xuất (${drawerCounts.processed})` },
                    { id: 'duplicate_pdf', label: `Bản trùng (${drawerCounts.duplicate})` },
                    { id: 'error_or_removed', label: `Lỗi / Đã gỡ (${drawerCounts.errorOrRemoved})` },
                  ] as { id: DrawerFilterKind; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setDrawerFilter(tab.id)}
                    className={`h-7 px-2.5 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                      drawerFilter === tab.id
                        ? 'bg-[#D4A359]/20 border-[#D4A359]/60 text-[#E4B872]'
                        : 'bg-[#13161C] border-white/[0.08] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {drawerCounts.scannedPdf > 0 && !ocrProgressByCat[filesDrawerCat]?.active && (
                <button
                  type="button"
                  onClick={() => void handleRunOcr(filesDrawerCat, undefined, 3)}
                  className="h-7 px-2.5 rounded-md bg-[#D4A359] hover:bg-[#E2B874] text-[11px] font-semibold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>OCR hàng đợi (tối đa 3 tệp)</span>
                </button>
              )}
            </div>

            {ocrProgressByCat[filesDrawerCat]?.active && (
              <div className="px-4 py-2 bg-[#D4A359]/10 border-b border-[#D4A359]/30 flex items-center justify-between gap-2 text-xs text-[#E4B872]">
                <div className="flex items-center gap-2 min-w-0">
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                  <span className="truncate">{ocrProgressByCat[filesDrawerCat]?.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handlePauseOcr(filesDrawerCat)}
                  className="h-6 px-2.5 rounded bg-[#0B0C0E] border border-[#D4A359]/40 text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer shrink-0"
                >
                  <Pause className="w-3 h-3" />
                  <span>Tạm dừng OCR</span>
                </button>
              </div>
            )}

            <div className="p-4 overflow-y-auto flex-1 space-y-2">
              {drawerFiles.length === 0 ? (
                <div className="py-10 text-center text-xs text-[#9CA3AF]">
                  Không có tệp nào phù hợp bộ lọc trong nhóm này.
                </div>
              ) : (
                drawerFiles.map((f) => {
                  const st = formatFileStatusLabel(f);
                  const kindLabel = formatFileKindLabel(f);
                  const hasProfile = Boolean(state.synthesis.bookProfiles?.[f.id]);
                  const canRunOcr =
                    !f.isRemovedFromDrive &&
                    f.format === 'pdf' &&
                    (f.pdfKind === 'scanned_pdf' || f.processingStatus === 'scan_unreadable') &&
                    f.ocrStatus !== 'success';
                  return (
                    <div
                      key={f.id}
                      className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold whitespace-nowrap ${kindLabel.tone}`}
                          >
                            {kindLabel.label}
                          </span>
                          <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            v{f.docVersion || 1}
                          </span>
                          <span className="text-xs font-semibold text-[#F5F5F7] truncate">
                            {f.bookTitle || f.name}
                          </span>
                        </div>
                        {f.folderPath && (
                          <div className="text-[10.5px] text-[#E4B872] flex items-center gap-1 truncate">
                            <Folder className="w-3 h-3 shrink-0" />
                            <span className="truncate">{f.folderPath}</span>
                          </div>
                        )}
                        <div className="text-[11px] text-[#9CA3AF] font-mono-tabular flex flex-wrap items-center gap-x-2">
                          <span className="uppercase">{f.format}</span>
                          <span>·</span>
                          <span>{f.chunkCount} phân đoạn</span>
                          {f.pageCount ? (
                            <>
                              <span>·</span>
                              <span>{f.pageCount} trang</span>
                            </>
                          ) : null}
                          {f.author ? (
                            <>
                              <span>·</span>
                              <span>{f.author}</span>
                            </>
                          ) : null}
                        </div>
                        {f.processingError && (
                          <div className="text-[11px] text-amber-300 mt-0.5">
                            Lý do: {f.processingError}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className={`text-[11px] font-medium ${st.tone}`}>{st.text}</span>
                        {canRunOcr && (
                          <button
                            type="button"
                            disabled={Boolean(ocrProgressByCat[filesDrawerCat]?.active)}
                            onClick={() => void handleRunOcr(filesDrawerCat, f.id, 1)}
                            className="h-7 px-2.5 rounded bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-45 text-[11px] font-medium text-amber-200 cursor-pointer whitespace-nowrap"
                          >
                            Chạy OCR (Gemini)
                          </button>
                        )}
                        {isBookKnowledgeCategory(filesDrawerCat) &&
                          !f.isRemovedFromDrive &&
                          f.processingStatus === 'processed' && (
                            <>
                              {hasProfile && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const cat = filesDrawerCat;
                                    setFilesDrawerCat(null);
                                    openSynthesisModal(cat, f.id);
                                  }}
                                  className="h-7 px-2.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-[11px] text-emerald-300 cursor-pointer whitespace-nowrap"
                                >
                                  Xem hồ sơ
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => {
                                  const catMeta = KNOWLEDGE_CATEGORIES.find(
                                    (c) => c.id === filesDrawerCat
                                  );
                                  if (catMeta) void handleAnalyze(catMeta, f.id);
                                }}
                                className="h-7 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.12] text-[11px] text-[#E4B872] cursor-pointer whitespace-nowrap"
                              >
                                {hasProfile ? 'Phân tích lại' : 'Phân tích sách'}
                              </button>
                            </>
                          )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Synthesis Review / Edit / Confirm Modal */}
      {synthesisModalCat && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl rounded-xl bg-[#13161C] border border-white/[0.1] shadow-2xl flex flex-col max-h-[88vh]">
            <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider text-[#E4B872] font-semibold">
                  Hồ sơ Tri thức (Lớp 2) ·{' '}
                  {KNOWLEDGE_CATEGORIES.find((c) => c.id === synthesisModalCat)?.title}
                </div>
                <h3 className="text-sm font-bold text-[#F5F5F7]">
                  Xem lại, chỉnh sửa và xác nhận bản đồ kiến thức
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSynthesisModalCat(null)}
                className="p-1.5 rounded-lg text-[#9CA3AF] hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-4 text-xs">
              {isBookKnowledgeCategory(synthesisModalCat) ? (
                modalBookProfiles.length === 0 ? (
                  <div className="py-10 text-center text-[#9CA3AF]">
                    Chưa có hồ sơ sách nào trong nhóm này. Hãy đồng bộ sách PDF/DOCX rồi bấm "Phân tích đợt".
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="text-[11px] text-[#9CA3AF]">Chọn sách:</label>
                      <select
                        value={selectedBookFileId}
                        onChange={(e) => {
                          const id = e.target.value;
                          setSelectedBookFileId(id);
                          setBookDraft(
                            state.synthesis.bookProfiles[id]
                              ? { ...state.synthesis.bookProfiles[id] }
                              : null
                          );
                        }}
                        className="h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white flex-1"
                      >
                        {modalBookProfiles.map((bp) => (
                          <option key={bp.fileId} value={bp.fileId}>
                            {bp.bookTitle} {bp.confirmed ? '(Đã xác nhận)' : '(Chờ duyệt)'}
                          </option>
                        ))}
                      </select>
                    </div>

                    {bookDraft && (
                      <div className="space-y-3">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">
                              Tên sách
                            </label>
                            <input
                              type="text"
                              value={bookDraft.bookTitle}
                              onChange={(e) =>
                                setBookDraft((p) => (p ? { ...p, bookTitle: e.target.value } : p))
                              }
                              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#9CA3AF] mb-1">
                              Tác giả
                            </label>
                            <input
                              type="text"
                              value={bookDraft.author}
                              onChange={(e) =>
                                setBookDraft((p) => (p ? { ...p, author: e.target.value } : p))
                              }
                              className="w-full h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                            />
                          </div>
                        </div>

                        <StringListEditor
                          label="Trường phái tư duy"
                          items={bookDraft.schoolsOfThought || []}
                          onChange={(items) =>
                            setBookDraft((p) => (p ? { ...p, schoolsOfThought: items } : p))
                          }
                        />
                        <StringListEditor
                          label="Chủ đề chính của sách"
                          items={bookDraft.mainThemes}
                          onChange={(items) =>
                            setBookDraft((p) => (p ? { ...p, mainThemes: items } : p))
                          }
                        />
                        <StringListEditor
                          label="Khái niệm & Mô hình cốt lõi"
                          items={bookDraft.conceptsAndModels}
                          onChange={(items) =>
                            setBookDraft((p) => (p ? { ...p, conceptsAndModels: items } : p))
                          }
                        />
                        <StringListEditor
                          label="Luận điểm quan trọng"
                          items={bookDraft.coreArguments}
                          onChange={(items) =>
                            setBookDraft((p) => (p ? { ...p, coreArguments: items } : p))
                          }
                        />
                        <StringListEditor
                          label="Mối liên hệ khái niệm"
                          items={bookDraft.conceptRelations}
                          onChange={(items) =>
                            setBookDraft((p) => (p ? { ...p, conceptRelations: items } : p))
                          }
                        />
                        <StringListEditor
                          label="Gợi ý vận dụng vào thực tế kinh doanh"
                          items={bookDraft.practicalApplications}
                          onChange={(items) =>
                            setBookDraft((p) => (p ? { ...p, practicalApplications: items } : p))
                          }
                        />
                      </div>
                    )}
                  </div>
                )
              ) : synthesisModalCat === 'writing_style' ? (
                <div className="space-y-3">
                  <RuleGroupEditor
                    title="Giọng văn & Thái độ diễn đạt"
                    rules={writingDraft.voiceToneRules}
                    onChange={(r) => setWritingDraft((p) => ({ ...p, voiceToneRules: r }))}
                  />
                  <RuleGroupEditor
                    title="Cách lập luận & Dẫn dắt"
                    rules={writingDraft.argumentationRules}
                    onChange={(r) => setWritingDraft((p) => ({ ...p, argumentationRules: r }))}
                  />
                  <RuleGroupEditor
                    title="Nhịp điệu câu & Đoạn văn"
                    rules={writingDraft.rhythmRules}
                    onChange={(r) => setWritingDraft((p) => ({ ...p, rhythmRules: r }))}
                  />
                  <RuleGroupEditor
                    title="Những lối viết cần tránh"
                    rules={writingDraft.antiPatternsToAvoid}
                    onChange={(r) => setWritingDraft((p) => ({ ...p, antiPatternsToAvoid: r }))}
                  />
                </div>
              ) : synthesisModalCat === 'benchmark_articles' ? (
                <div className="space-y-3">
                  <RuleGroupEditor
                    title="Kỹ thuật mở bài"
                    rules={benchmarkDraft.openingTechniques}
                    onChange={(r) => setBenchmarkDraft((p) => ({ ...p, openingTechniques: r }))}
                  />
                  <RuleGroupEditor
                    title="Triển khai luận điểm & Ví dụ thực tiễn"
                    rules={benchmarkDraft.argumentDevelopment}
                    onChange={(r) => setBenchmarkDraft((p) => ({ ...p, argumentDevelopment: r }))}
                  />
                  <RuleGroupEditor
                    title="Lập luận phản biện & Kết bài"
                    rules={benchmarkDraft.closingTechniques}
                    onChange={(r) => setBenchmarkDraft((p) => ({ ...p, closingTechniques: r }))}
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <RuleGroupEditor
                    title="Dữ kiện doanh nghiệp & Sản phẩm đã xác thực"
                    rules={industryDraft.verifiedFacts}
                    onChange={(r) => setIndustryDraft((p) => ({ ...p, verifiedFacts: r }))}
                  />
                  <RuleGroupEditor
                    title="Thông số & Điều kiện áp dụng"
                    rules={industryDraft.specifications}
                    onChange={(r) => setIndustryDraft((p) => ({ ...p, specifications: r }))}
                  />
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-white/[0.08] flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSynthesisModalCat(null)}
                className="h-9 px-3.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-xs text-[#D1D5DB] cursor-pointer"
              >
                Đóng
              </button>
              <button
                type="button"
                disabled={savingSynthesis}
                onClick={() => void handleSaveSynthesis(false)}
                className="h-9 px-3.5 rounded-lg bg-[#1C212B] border border-white/[0.12] hover:border-white/25 text-xs font-medium text-white cursor-pointer"
              >
                Lưu chỉnh sửa
              </button>
              <button
                type="button"
                disabled={savingSynthesis}
                onClick={() => void handleSaveSynthesis(true)}
                className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-semibold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Xác nhận quy tắc</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const StringListEditor: React.FC<{
  label: string;
  items: string[];
  onChange: (next: string[]) => void;
}> = ({ label, items, onChange }) => {
  return (
    <div>
      <label className="block text-[11px] text-[#9CA3AF] mb-1">
        {label} (mỗi dòng 1 ý)
      </label>
      <textarea
        rows={3}
        value={items.join('\n')}
        onChange={(e) =>
          onChange(
            e.target.value
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean)
          )
        }
        className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
      />
    </div>
  );
};

const RuleGroupEditor: React.FC<{
  title: string;
  rules: EditableKnowledgeRule[];
  onChange: (next: EditableKnowledgeRule[]) => void;
}> = ({ title, rules, onChange }) => {
  const [newRuleText, setNewRuleText] = useState('');

  const addRule = () => {
    const clean = newRuleText.trim();
    if (!clean) return;
    onChange([
      ...rules,
      { id: `rule_${Date.now()}_${rules.length}`, text: clean, confirmed: true },
    ]);
    setNewRuleText('');
  };

  return (
    <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-2">
      <div className="text-xs font-semibold text-[#E4B872]">{title}</div>
      {rules.length === 0 ? (
        <div className="text-[11px] text-[#9CA3AF]">
          Chưa có quy tắc nào. Có thể thêm thủ công hoặc chạy Phân tích đợt.
        </div>
      ) : (
        <div className="space-y-1.5">
          {rules.map((r, idx) => (
            <div key={r.id} className="flex items-start gap-2">
              <button
                type="button"
                onClick={() =>
                  onChange(
                    rules.map((item, i) =>
                      i === idx ? { ...item, confirmed: !item.confirmed } : item
                    )
                  )
                }
                title={r.confirmed ? 'Đang bật áp dụng' : 'Đang tắt'}
                className={`mt-1.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 cursor-pointer ${
                  r.confirmed
                    ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                    : 'border-white/25 text-transparent'
                }`}
              >
                <Check className="w-3 h-3" />
              </button>
              <input
                type="text"
                value={r.text}
                onChange={(e) =>
                  onChange(
                    rules.map((item, i) =>
                      i === idx ? { ...item, text: e.target.value } : item
                    )
                  )
                }
                className="flex-1 h-8 px-2.5 rounded bg-[#13161C] border border-white/[0.08] text-xs text-white"
              />
              <button
                type="button"
                onClick={() => onChange(rules.filter((_, i) => i !== idx))}
                className="p-1.5 text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex items-center gap-1.5 pt-1">
        <input
          type="text"
          value={newRuleText}
          onChange={(e) => setNewRuleText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addRule();
            }
          }}
          placeholder="Thêm quy tắc thủ công..."
          className="flex-1 h-8 px-2.5 rounded bg-[#13161C] border border-white/[0.08] text-xs text-white"
        />
        <button
          type="button"
          onClick={addRule}
          className="h-8 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.12] text-xs text-white inline-flex items-center gap-1 cursor-pointer shrink-0"
        >
          <Plus className="w-3 h-3" />
          <span>Thêm</span>
        </button>
      </div>
    </div>
  );
};
