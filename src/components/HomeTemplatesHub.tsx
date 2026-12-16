import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronRight,
  ChevronUp,
  FolderOpen,
  Layers,
  LayoutGrid,
  LogIn,
  Minimize2,
  Music,
  PlusSquare,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Video,
} from 'lucide-react';
import {
  ExportedProjectJson,
  deleteProjectFromDb,
  listCustomTemplatesFromDb,
  listProjectsFromDb,
  loadProjectFromDb,
} from '../project-manager/indexedDbStorage';
import { BUILT_IN_TEMPLATES } from '../template-studio/builtInTemplates';
import {
  QuickAutoCustomTemplateLivePreview,
  QuickAutoScriptLivePreview,
} from '../template-studio/QuickAutoPreviewCard';
import {
  ALL_CINEMATIC_SCRIPTS,
  scriptTemplateToVideoTemplate,
} from '../template-studio/scripts/scriptLibrary';
import {
  StudioSessionInfo,
  isScriptEligibleForHome,
  isTemplateEligibleForHome,
  repoGetTitleTemplateAccessConfig,
} from '../template-studio/templateRepository';
import {
  CinematicScriptTemplate,
  SCRIPT_THEMES,
} from '../types/scriptLibrary';
import { AspectRatio, ProjectState, StoredProjectSummary } from '../types/studio';
import {
  TEMPLATE_CATEGORIES,
  TitleTemplateAccessConfig,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
} from '../types/template';
import { formatTimecode } from '../utils/timecode';

type HomeFooterTab = 'templates' | 'create';
type AspectRatioFilter = 'all' | AspectRatio;

export type HomeFeedItem =
  | {
      kind: 'script';
      id: string;
      name: string;
      aspectRatio: AspectRatio;
      durationSec: number;
      themeLabel: string;
      script: CinematicScriptTemplate;
    }
  | {
      kind: 'video_template';
      id: string;
      name: string;
      aspectRatio: AspectRatio;
      durationSec: number;
      themeLabel: string;
      template: VideoTemplateDefinition;
    };

interface HomeTemplatesHubProps {
  session: StudioSessionInfo;
  activeTab: HomeFooterTab;
  onChangeTab: (tab: HomeFooterTab) => void;
  onSelectTemplateForEdit: (template: VideoTemplateDefinition) => void;
  onStartNewEdit: () => void;
  onOpenSavedProject: (project: ProjectState) => void;
  onOpenQuickAutoWizard: () => void;
  onOpenMusicSync: () => void;
  onOpenSuperEditor?: () => void;
  onOpenMotionStudio?: () => void;
  onOpenMotionTitleStudio?: () => void;
  onOpenPhotoGallery3D?: () => void;
  onOpenLogin: () => void;
  onOpenAdmin?: () => void;
}

/** Fisher-Yates unbiased shuffle */
function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    let j = 0;
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint32Array(1);
      crypto.getRandomValues(buf);
      j = buf[0] % (i + 1);
    } else {
      j = Math.floor(Math.random() * (i + 1));
    }
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function getScriptThemeLabel(script: CinematicScriptTemplate): string {
  return SCRIPT_THEMES.find((t) => t.id === script.theme)?.label || 'Thương hiệu';
}

function getTemplateCategoryLabel(tpl: VideoTemplateDefinition): string {
  return TEMPLATE_CATEGORIES.find((c) => c.id === tpl.category)?.label || 'Mẫu dựng sẵn';
}

function buildEligibleHomePool(
  customRaw: VideoTemplateDefinition[],
  accessConfig: TitleTemplateAccessConfig,
  session: StudioSessionInfo
): HomeFeedItem[] {
  const dedup = new Map<string, HomeFeedItem>();
  const homeOverrides = accessConfig.homeTemplateOverrides;

  // Custom templates take priority over built-ins if sharing an ID
  for (const rawTpl of customRaw) {
    const tpl = normalizeTemplateDefinition(rawTpl);
    if (!isTemplateEligibleForHome(tpl, session.role, session.username, homeOverrides)) {
      dedup.set(tpl.id, null as unknown as HomeFeedItem); // block fallback of same ID
      continue;
    }
    dedup.set(tpl.id, {
      kind: 'video_template',
      id: tpl.id,
      name: tpl.name,
      aspectRatio: tpl.aspectRatio,
      durationSec: Math.max(1, Math.round(tpl.totalDuration)),
      themeLabel: getTemplateCategoryLabel(tpl),
      template: tpl,
    });
  }

  for (const rawBuiltIn of BUILT_IN_TEMPLATES) {
    const tpl = normalizeTemplateDefinition(rawBuiltIn);
    if (dedup.has(tpl.id)) continue;
    if (!isTemplateEligibleForHome(tpl, session.role, session.username, homeOverrides)) {
      continue;
    }
    dedup.set(tpl.id, {
      kind: 'video_template',
      id: tpl.id,
      name: tpl.name,
      aspectRatio: tpl.aspectRatio,
      durationSec: Math.max(1, Math.round(tpl.totalDuration)),
      themeLabel: getTemplateCategoryLabel(tpl),
      template: tpl,
    });
  }

  for (const script of ALL_CINEMATIC_SCRIPTS) {
    if (dedup.has(script.id)) continue;
    if (!isScriptEligibleForHome(script, homeOverrides)) {
      continue;
    }
    dedup.set(script.id, {
      kind: 'script',
      id: script.id,
      name: script.name,
      aspectRatio: script.aspectRatio,
      durationSec: Math.round(script.totalDuration),
      themeLabel: getScriptThemeLabel(script),
      script,
    });
  }

  return shuffleArray(Array.from(dedup.values()).filter(Boolean));
}

const RATIO_FILTERS: Array<{
  id: AspectRatioFilter;
  label: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'all',
    label: 'Tất cả',
    icon: <LayoutGrid className="w-3.5 h-3.5 shrink-0" />,
  },
  {
    id: '9:16',
    label: '9:16',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="w-3.5 h-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <rect x="7" y="3" width="10" height="18" rx="2" />
      </svg>
    ),
  },
  {
    id: '4:5',
    label: '4:5',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="w-3.5 h-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <rect x="6" y="4" width="12" height="15" rx="2" />
      </svg>
    ),
  },
  {
    id: '1:1',
    label: '1:1',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="w-3.5 h-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <rect x="5" y="5" width="14" height="14" rx="2" />
      </svg>
    ),
  },
  {
    id: '16:9',
    label: '16:9',
    icon: (
      <svg
        viewBox="0 0 24 24"
        className="w-3.5 h-3.5 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        aria-hidden="true"
      >
        <rect x="3" y="6.5" width="18" height="11" rx="2" />
      </svg>
    ),
  },
];

export const HomeTemplatesHub: React.FC<HomeTemplatesHubProps> = ({
  session,
  activeTab,
  onChangeTab,
  onSelectTemplateForEdit,
  onStartNewEdit,
  onOpenSavedProject,
  onOpenQuickAutoWizard,
  onOpenMusicSync,
  onOpenSuperEditor,
  onOpenMotionStudio,
  onOpenMotionTitleStudio,
  onOpenPhotoGallery3D,
  onOpenLogin,
  onOpenAdmin,
}) => {
  const [eligiblePool, setEligiblePool] = useState<HomeFeedItem[]>([]);
  const [featuredId, setFeaturedId] = useState<string | null>(null);
  const [feedReady, setFeedReady] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [ratioFilter, setRatioFilter] = useState<AspectRatioFilter>('all');
  const [dragOffset, setDragOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const gestureRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    pointerId: number | null;
  } | null>(null);

  // Create-New & Saved Projects sub-state
  const [createSubView, setCreateSubView] = useState<'actions' | 'saved_projects'>('actions');
  const [projects, setProjects] = useState<StoredProjectSummary[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const jsonInputRef = useRef<HTMLInputElement>(null);

  // Load approved/featured templates from Admin repository each time Home templates tab or session activates
  useEffect(() => {
    if (activeTab !== 'templates') return;
    let active = true;
    (async () => {
      try {
        const [rawCustom, accessCfg] = await Promise.all([
          listCustomTemplatesFromDb().catch(() => [] as VideoTemplateDefinition[]),
          repoGetTitleTemplateAccessConfig(),
        ]);
        if (!active) return;
        const pool = buildEligibleHomePool(rawCustom, accessCfg, session);
        setEligiblePool(pool);
        setFeaturedId((prevFeaturedId) => {
          if (prevFeaturedId && pool.some((item) => item.id === prevFeaturedId)) {
            return prevFeaturedId;
          }
          return pool[0]?.id ?? null;
        });
      } finally {
        if (active) {
          setFeedReady(true);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [activeTab, session]);

  const orderedPool = useMemo(() => {
    if (eligiblePool.length === 0) return [];
    if (!featuredId) return eligiblePool;
    const featuredIdx = eligiblePool.findIndex((item) => item.id === featuredId);
    if (featuredIdx <= 0) return eligiblePool;
    const featured = eligiblePool[featuredIdx];
    return [featured, ...eligiblePool.slice(0, featuredIdx), ...eligiblePool.slice(featuredIdx + 1)];
  }, [eligiblePool, featuredId]);

  const featuredItem = orderedPool[0] ?? null;

  // Expanded list shows up to 4 real eligible videos, keeping featuredItem first when matching
  const expandedItems = useMemo(() => {
    const base =
      ratioFilter === 'all'
        ? orderedPool
        : orderedPool.filter((item) => item.aspectRatio === ratioFilter);
    return base.slice(0, 4);
  }, [orderedPool, ratioFilter]);

  const expandToFourVideos = useCallback(() => {
    setDragOffset({ x: 0, y: 0 });
    gestureRef.current = null;
    setIsExpanded(true);
  }, []);

  const collapseToFeaturedVideo = useCallback(() => {
    setRatioFilter('all');
    setIsExpanded(false);
  }, []);

  // Touch & Desktop Mouse Drag Swipe Handlers (horizontal swipe OR upward swipe)
  const isInteractiveTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    return Boolean(target.closest('button, a, input, select, textarea'));
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isExpanded) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (isInteractiveTarget(e.target)) return;
    gestureRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      pointerId: e.pointerId,
    };
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = gestureRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    // Provide subtle tactile visual feedback only in valid swipe directions (horizontal or upward)
    const clampedX = Math.max(-44, Math.min(44, dx * 0.28));
    const clampedY = dy < 0 ? Math.max(-44, dy * 0.28) : 0;
    setDragOffset({ x: clampedX, y: clampedY });

    const isHorizontalSwipe = Math.abs(dx) >= 44 && Math.abs(dx) >= Math.abs(dy) * 0.85;
    const isUpwardSwipe = dy <= -44 && Math.abs(dy) >= Math.abs(dx) * 0.85;
    if (isHorizontalSwipe || isUpwardSwipe) {
      expandToFourVideos();
    }
  };

  const handleStagePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = gestureRef.current;
    if (!st || !st.active || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    const isHorizontalSwipe = Math.abs(dx) >= 40 && Math.abs(dx) >= Math.abs(dy) * 0.8;
    const isUpwardSwipe = dy <= -40 && Math.abs(dy) >= Math.abs(dx) * 0.8;
    gestureRef.current = null;
    setDragOffset({ x: 0, y: 0 });
    if (isHorizontalSwipe || isUpwardSwipe) {
      expandToFourVideos();
    }
  };

  const handleChooseItem = (item: HomeFeedItem) => {
    if (item.kind === 'script') {
      const converted = scriptTemplateToVideoTemplate(item.script);
      onSelectTemplateForEdit(converted);
    } else {
      onSelectTemplateForEdit(item.template);
    }
  };

  const renderTemplateCard = (
    item: HomeFeedItem,
    extraClassName: string,
    variant: 'hero' | 'grid'
  ) => (
    <article
      key={item.id}
      className={`${extraClassName} rounded-2xl bg-[#121419] border border-white/10 hover:border-[#D4A359]/60 transition-all overflow-hidden flex flex-col min-h-0 shadow-[0_18px_48px_rgba(0,0,0,0.6)]`}
    >
      {/* Dominant Live Auto-Playing Preview */}
      {item.kind === 'script' ? (
        <QuickAutoScriptLivePreview script={item.script} cleanCardMode />
      ) : (
        <QuickAutoCustomTemplateLivePreview
          template={item.template}
          hideFullPreviewButton
        />
      )}

      {/* Minimal Action Footer */}
      <div
        className={`bg-[#14161C] border-t border-white/8 flex items-center justify-between gap-2 shrink-0 ${
          variant === 'hero' ? 'px-3.5 sm:px-4 py-2.5 sm:py-3' : 'px-2 sm:px-3 py-1.5 sm:py-2'
        }`}
      >
        <div className="min-w-0 flex-1 space-y-0.5">
          <div
            className={`font-semibold text-[#F5F5F7] truncate ${
              variant === 'hero' ? 'text-xs sm:text-sm' : 'text-[11px] sm:text-xs'
            }`}
          >
            {item.name}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] sm:text-[11px] font-mono-tabular text-[#9CA3AF] leading-tight truncate">
            <span className="truncate text-[#E5E7EB]">{item.themeLabel}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#D4A359] font-semibold shrink-0">{item.aspectRatio}</span>
            <span aria-hidden="true">·</span>
            <span className="shrink-0">{item.durationSec}s</span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => handleChooseItem(item)}
          className={`${
            variant === 'hero'
              ? 'min-h-[40px] px-4 text-xs sm:text-sm'
              : 'min-h-[32px] sm:min-h-[36px] px-2.5 sm:px-3 text-[10.5px] sm:text-xs'
          } rounded-xl bg-[#D4A359] hover:bg-[#E2B874] active:scale-[0.97] font-bold text-[#0B0C0E] transition-all cursor-pointer whitespace-nowrap shrink-0`}
        >
          Chọn mẫu này
        </button>
      </div>
    </article>
  );

  const loadProjects = async () => {
    setLoadingProjects(true);
    try {
      const list = await listProjectsFromDb();
      setProjects(list);
    } catch {
      setProjects([]);
    } finally {
      setLoadingProjects(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'create' && createSubView === 'saved_projects') {
      void loadProjects();
    }
  }, [activeTab, createSubView]);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter((p) => p.name.toLowerCase().includes(q));
  }, [projects, searchQuery]);

  const handleOpenProjectById = async (projectId: string) => {
    setStatusMessage(null);
    setOpeningId(projectId);
    try {
      const loaded = await loadProjectFromDb(projectId);
      if (loaded) {
        onOpenSavedProject(loaded);
      } else {
        setStatusMessage('Không tìm thấy dữ liệu dự án trong bộ nhớ trình duyệt.');
      }
    } catch {
      setStatusMessage('Không thể mở dự án này. Vui lòng thử lại.');
    } finally {
      setOpeningId(null);
    }
  };

  const handleDeleteProject = async (projectId: string) => {
    try {
      await deleteProjectFromDb(projectId);
      setConfirmDeleteId(null);
      await loadProjects();
    } catch {
      setStatusMessage('Không thể xóa dự án khỏi bộ nhớ trình duyệt.');
    }
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setStatusMessage(null);

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as ExportedProjectJson;
      if (!parsed?.project?.clips || !parsed?.project?.tracks) {
        throw new Error('Tệp JSON không đúng định dạng Thiện Linh Video Studio.');
      }
      const existingLoaded = await loadProjectFromDb(parsed.project.id);
      if (existingLoaded) {
        onOpenSavedProject(existingLoaded);
        return;
      }
      const restored: ProjectState = {
        ...parsed.project,
        media: parsed.project.media.map((m) => ({
          ...m,
          objectUrl: '',
        })),
      };
      onOpenSavedProject(restored);
    } catch (err) {
      setStatusMessage(
        err instanceof Error ? err.message : 'Không thể đọc tệp JSON dự án.'
      );
    }
  };

  const realExpandedTargetCount = Math.min(4, orderedPool.length);

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#08090C] text-[#F5F5F7] overflow-hidden">
      {activeTab === 'templates' ? (
        <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
          {!feedReady ? (
            <div className="flex-1 min-h-0 flex items-center justify-center p-4 sm:p-8">
              <div className="w-full max-w-md h-full max-h-[540px] rounded-2xl bg-[#121419] border border-white/10 animate-pulse" />
            </div>
          ) : orderedPool.length === 0 ? (
            <div className="flex-1 min-h-0 flex items-center justify-center p-6">
              <div className="max-w-md w-full rounded-2xl bg-[#121419] border border-white/10 p-6 sm:p-8 text-center space-y-3">
                <Video className="w-9 h-9 text-[#D4A359]/80 mx-auto" />
                <h2 className="text-base font-display font-bold text-[#F5F5F7]">
                  Chưa có video mẫu nào được hiển thị trên Màn hình chính
                </h2>
                <p className="text-xs text-[#9CA3AF] leading-relaxed">
                  Admin chưa cấp phép hiển thị video mẫu nào cho Home hoặc các mẫu đang ở trạng thái nháp / khóa.
                </p>
                <button
                  type="button"
                  onClick={() => onChangeTab('create')}
                  className="min-h-[42px] px-4 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] cursor-pointer"
                >
                  Chuyển sang Tạo Mới
                </button>
              </div>
            </div>
          ) : !isExpanded ? (
            /* Initial Minimal View: Single Large Featured Video + Smooth Swipe/Click Expand */
            <div
              onPointerDown={handleStagePointerDown}
              onPointerMove={handleStagePointerMove}
              onPointerUp={handleStagePointerEnd}
              onPointerCancel={handleStagePointerEnd}
              onKeyDown={(e) => {
                if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  expandToFourVideos();
                }
              }}
              tabIndex={0}
              style={{ touchAction: 'none' }}
              className="flex-1 min-h-0 flex flex-col items-center justify-between px-3 sm:px-6 pt-3 sm:pt-5 pb-2.5 sm:pb-4 relative outline-none select-none"
            >
              {/* Single Dominant Video Card */}
              <div
                className="flex-1 min-h-0 w-full max-w-2xl flex items-center justify-center transition-transform duration-200 ease-out will-change-transform"
                style={{
                  transform: `translate3d(${dragOffset.x}px, ${dragOffset.y}px, 0)`,
                }}
              >
                {featuredItem &&
                  renderTemplateCard(featuredItem, 'w-full h-full max-h-[680px]', 'hero')}
              </div>

              {/* Clear Desktop/Touch Expand Controls & Minimal Swipe Cue */}
              {realExpandedTargetCount > 1 && (
                <>
                  <button
                    type="button"
                    onClick={expandToFourVideos}
                    aria-label={`Mở danh sách ${realExpandedTargetCount} mẫu video`}
                    className="hidden md:flex absolute right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-[#141720]/90 hover:bg-[#D4A359] hover:text-[#0B0C0E] border border-white/15 text-[#F5F5F7] items-center justify-center shadow-xl cursor-pointer transition-colors"
                  >
                    <ChevronRight className="w-5 h-5" />
                  </button>

                  <div className="pt-2.5 shrink-0 flex items-center justify-center">
                    <button
                      type="button"
                      onClick={expandToFourVideos}
                      className="min-h-[38px] px-4 py-1.5 rounded-full bg-[#14161D]/90 hover:bg-[#1D212B] border border-white/12 hover:border-[#D4A359]/50 text-xs font-medium text-[#D1D5DB] hover:text-[#F5F5F7] inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <ChevronUp className="w-4 h-4 text-[#D4A359]" />
                      <span>
                        Vuốt ngang / vuốt lên hoặc nhấn để xem {realExpandedTargetCount} mẫu
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            /* Expanded 4-Video List View (Shows Exact Real Count Up to 4) */
            <div className="flex-1 min-h-0 flex flex-col animate-[fadeIn_220ms_ease-out]">
              <header className="px-3 sm:px-6 py-2 border-b border-white/[0.08] bg-[#0D0E12]/95 shrink-0 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={collapseToFeaturedVideo}
                    className="min-h-[36px] px-3 rounded-xl bg-[#151820] hover:bg-[#1D222D] border border-white/12 text-xs font-semibold text-[#F5F5F7] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Minimize2 className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Thu gọn (1 mẫu)</span>
                  </button>
                  <span className="text-xs font-mono-tabular text-[#9CA3AF]">
                    {expandedItems.length} mẫu đề xuất
                  </span>
                </div>

                <div
                  role="group"
                  aria-label="Lọc theo tỷ lệ khung hình"
                  className="flex items-center gap-1.5 overflow-x-auto no-scrollbar max-w-full"
                >
                  {RATIO_FILTERS.map((f) => {
                    const active = ratioFilter === f.id;
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() =>
                          setRatioFilter((curr) =>
                            curr === f.id && f.id !== 'all' ? 'all' : f.id
                          )
                        }
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-mono-tabular font-semibold flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#151820] border-white/10 text-[#D1D5DB] hover:border-[#D4A359]/45 hover:text-[#F5F5F7]'
                        }`}
                      >
                        {f.icon}
                        <span>{f.label}</span>
                      </button>
                    );
                  })}
                </div>
              </header>

              <div className="flex-1 min-h-0 p-2.5 sm:p-5 overflow-y-auto flex items-stretch justify-center">
                {expandedItems.length === 0 ? (
                  <div className="flex-1 flex flex-col items-center justify-center text-center gap-3 p-6">
                    <p className="text-xs sm:text-sm text-[#9CA3AF]">
                      Không có mẫu video hợp lệ nào khớp tỷ lệ {ratioFilter}.
                    </p>
                    <button
                      type="button"
                      onClick={() => setRatioFilter('all')}
                      className="min-h-[38px] px-4 rounded-xl bg-[#D4A359] text-xs font-bold text-[#0B0C0E] cursor-pointer"
                    >
                      Hiển thị tất cả tỷ lệ
                    </button>
                  </div>
                ) : (
                  <div
                    className={`w-full max-w-7xl mx-auto flex-1 min-h-0 grid gap-2.5 sm:gap-4 ${
                      expandedItems.length === 1
                        ? 'grid-cols-1 max-w-xl'
                        : expandedItems.length === 2
                        ? 'grid-cols-1 sm:grid-cols-2 max-w-4xl'
                        : 'grid-cols-2 lg:grid-cols-4'
                    }`}
                  >
                    {expandedItems.map((item) =>
                      renderTemplateCard(item, 'h-full w-full min-h-[220px]', 'grid')
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </main>
      ) : (
        /* Tab: Tạo Mới (Blank Edit, Pro Cut, Quick Auto Wizard, Saved Projects) */
        <main className="flex-1 min-h-0 overflow-y-auto">
          <div className="max-w-3xl mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6">
            {createSubView === 'actions' ? (
              <section className="space-y-6">
                <div className="space-y-1">
                  <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F5F5F7]">
                    Tạo dự án mới
                  </h1>
                  <p className="text-xs sm:text-sm text-[#9CA3AF]">
                    Chọn phương thức dựng video hoặc mở lại dự án đang làm dở.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <button
                    type="button"
                    onClick={onStartNewEdit}
                    className="group p-5 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-white/10 hover:border-[#D4A359]/55 text-left transition-all cursor-pointer flex items-start gap-4"
                  >
                    <span className="w-11 h-11 rounded-xl bg-[#D4A359]/15 border border-[#D4A359]/35 text-[#D4A359] flex items-center justify-center shrink-0">
                      <Video className="w-5 h-5" />
                    </span>
                    <span className="space-y-1">
                      <span className="block text-sm sm:text-base font-bold text-[#F5F5F7]">
                        Biên tập mới
                      </span>
                      <span className="block text-xs text-[#9CA3AF]">
                        Mở Timeline trống để cắt ghép tự do nhiều lớp video, chữ và nhạc.
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenMusicSync}
                    className="group p-5 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-[#D4A359]/25 hover:border-[#D4A359]/65 text-left transition-all cursor-pointer flex items-start gap-4"
                  >
                    <span className="w-11 h-11 rounded-xl bg-[#D4A359]/20 border border-[#D4A359]/45 text-[#E4B872] flex items-center justify-center shrink-0">
                      <Music className="w-5 h-5" />
                    </span>
                    <span className="space-y-1">
                      <span className="block text-sm sm:text-base font-bold text-[#E4B872]">
                        Auto Beat · Pro Cut
                      </span>
                      <span className="block text-xs text-[#9CA3AF]">
                        Tự động cắt ghép khớp nhịp nhạc (Auto Beat) ngay trong Super Editor.
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={onOpenQuickAutoWizard}
                    className="group p-5 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-white/10 hover:border-[#D4A359]/55 text-left transition-all cursor-pointer flex items-start gap-4"
                  >
                    <span className="w-11 h-11 rounded-xl bg-white/[0.08] border border-white/15 text-[#F5F5F7] flex items-center justify-center shrink-0">
                      <Sparkles className="w-5 h-5 text-[#D4A359]" />
                    </span>
                    <span className="space-y-1">
                      <span className="block text-sm sm:text-base font-bold text-[#F5F5F7]">
                        Quick Auto (Theo kịch bản)
                      </span>
                      <span className="block text-xs text-[#9CA3AF]">
                        Chọn theo chủ đề, tỷ lệ khung và xem hướng dẫn quay từng cảnh.
                      </span>
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setStatusMessage(null);
                      setSearchQuery('');
                      setConfirmDeleteId(null);
                      setCreateSubView('saved_projects');
                    }}
                    className="group p-5 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-white/10 hover:border-white/25 text-left transition-all cursor-pointer flex items-start gap-4"
                  >
                    <span className="w-11 h-11 rounded-xl bg-white/[0.08] border border-white/15 text-[#F5F5F7] flex items-center justify-center shrink-0">
                      <FolderOpen className="w-5 h-5" />
                    </span>
                    <span className="space-y-1">
                      <span className="block text-sm sm:text-base font-bold text-[#F5F5F7]">
                        Mở dự án đã lưu
                      </span>
                      <span className="block text-xs text-[#9CA3AF]">
                        Tiếp tục dự án đã lưu trên máy hoặc nhập từ tệp JSON.
                      </span>
                    </span>
                  </button>

                  {onOpenSuperEditor && (
                    <button
                      type="button"
                      onClick={onOpenSuperEditor}
                      className="sm:col-span-2 group p-5 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-[#D4A359]/35 hover:border-[#D4A359]/70 text-left transition-all cursor-pointer flex items-start gap-4"
                    >
                      <span className="w-11 h-11 rounded-xl bg-[#D4A359]/20 border border-[#D4A359]/45 text-[#E4B872] flex items-center justify-center shrink-0">
                        <Sparkles className="w-5 h-5" />
                      </span>
                      <span className="space-y-1">
                        <span className="block text-sm sm:text-base font-bold text-[#E4B872]">
                          Pro Cut · Batch Studio
                        </span>
                        <span className="block text-xs text-[#9CA3AF]">
                          Kho 4 nhóm footage, Profile quy tắc dựng video chính, Batch Resource Mixer 9 nhóm tài nguyên, Phòng biên tập Batch &amp; Content AI đa nền tảng.
                        </span>
                      </span>
                    </button>
                  )}

                  {(onOpenMotionTitleStudio || onOpenMotionStudio) && (
                    <div className="sm:col-span-2 p-5 rounded-2xl bg-[#14161B] border border-[#D4A359]/40 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <span className="w-11 h-11 rounded-xl bg-[#D4A359]/20 border border-[#D4A359]/45 text-[#E4B872] flex items-center justify-center shrink-0">
                          <Layers className="w-5 h-5" />
                        </span>
                        <div className="space-y-1">
                          <div className="text-sm sm:text-base font-bold text-[#E4B872]">
                            Motion Assets · Title Animation &amp; Motion Graphic
                          </div>
                          <div className="text-xs text-[#9CA3AF]">
                            Không gian thiết kế và lưu trữ template chuyển động có cấu trúc: tiêu đề động, lower-third, intro/outro và đồ họa nhiều layer thay ảnh.
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        {onOpenMotionTitleStudio && (
                          <button
                            type="button"
                            onClick={onOpenMotionTitleStudio}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Layers className="w-3.5 h-3.5" />
                            <span>Title Animation</span>
                          </button>
                        )}
                        {onOpenMotionStudio && (
                          <button
                            type="button"
                            onClick={onOpenMotionStudio}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-[#1D222D] hover:bg-[#252B39] border border-[#D4A359]/40 text-[#E4B872] text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>Motion Graphic</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {onOpenPhotoGallery3D && (
                    <button
                      type="button"
                      onClick={onOpenPhotoGallery3D}
                      className="sm:col-span-2 group p-5 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-[#D4A359]/45 hover:border-[#D4A359]/80 text-left transition-all cursor-pointer flex items-start gap-4"
                    >
                      <span className="w-11 h-11 rounded-xl bg-[#D4A359]/20 border border-[#D4A359]/45 text-[#E4B872] flex items-center justify-center shrink-0">
                        <LayoutGrid className="w-5 h-5" />
                      </span>
                      <span className="space-y-1">
                        <span className="block text-sm sm:text-base font-bold text-[#E4B872]">
                          3D & Montage Photo Gallery · 39 Mẫu Trình Diễn Độc Lập
                        </span>
                        <span className="block text-xs text-[#9CA3AF]">
                          Bao gồm 9 mẫu 3D Photo Gallery nguyên bản và 30 mẫu Montage & Editorial Motion thuộc 6 nhóm phong cách, tự động dựng cảnh từ 3–50 ảnh và xuất MP4 1080p.
                        </span>
                      </span>
                    </button>
                  )}
                </div>

                {session.isAdmin && onOpenAdmin && (
                  <button
                    type="button"
                    onClick={onOpenAdmin}
                    className="w-full p-4 rounded-2xl bg-[#14161B] hover:bg-[#1A1E26] border border-[#D4A359]/35 text-left transition-all cursor-pointer flex items-center justify-between gap-3"
                  >
                    <span className="flex items-center gap-3">
                      <ShieldCheck className="w-5 h-5 text-[#D4A359]" />
                      <span>
                        <span className="block text-sm font-bold text-[#E8C587]">
                          Admin Control Center
                        </span>
                        <span className="block text-xs text-[#9CA3AF]">
                          Quản lý mẫu tùy chỉnh, tài nguyên thương hiệu và cấu hình khởi động.
                        </span>
                      </span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-[#D4A359]" />
                  </button>
                )}
              </section>
            ) : (
              /* Saved Projects List */
              <section className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => setCreateSubView('actions')}
                      className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#161920] hover:bg-[#1F2430] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Trở lại</span>
                    </button>
                    <h2 className="text-lg font-display font-bold text-[#F5F5F7]">
                      Mở dự án đã lưu
                    </h2>
                  </div>

                  <button
                    type="button"
                    onClick={() => jsonInputRef.current?.click()}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#161920] hover:bg-[#1F2430] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#D4A359]" />
                    <span>Nhập JSON</span>
                  </button>
                  <input
                    ref={jsonInputRef}
                    type="file"
                    accept=".json,application/json"
                    onChange={handleImportJson}
                    className="hidden"
                  />
                </div>

                {statusMessage && (
                  <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/30 text-xs text-amber-200">
                    {statusMessage}
                  </div>
                )}

                <div className="relative">
                  <Search className="w-4 h-4 text-[#9CA3AF] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm dự án..."
                    className="w-full min-h-[40px] pl-10 pr-4 py-2 rounded-xl bg-[#14161B] border border-white/10 text-xs sm:text-sm text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]/50"
                  />
                </div>

                {loadingProjects ? (
                  <div className="space-y-2.5">
                    {[1, 2, 3].map((i) => (
                      <div
                        key={i}
                        className="h-[66px] rounded-xl bg-[#14161B] border border-white/8 animate-pulse"
                      />
                    ))}
                  </div>
                ) : filteredProjects.length === 0 ? (
                  <div className="rounded-2xl bg-[#14161B] border border-white/10 p-8 text-center space-y-3">
                    <FolderOpen className="w-8 h-8 text-[#D4A359]/70 mx-auto" />
                    <div className="text-sm font-semibold text-[#F5F5F7]">
                      {projects.length === 0
                        ? 'Chưa có dự án nào được lưu'
                        : 'Không tìm thấy dự án phù hợp'}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredProjects.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-xl bg-[#14161B] border border-white/10 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-semibold text-[#F5F5F7] truncate">
                            {p.name}
                          </div>
                          <div className="text-xs text-[#9CA3AF] font-mono-tabular flex flex-wrap items-center gap-x-2">
                            <span>{p.aspectRatio}</span>
                            <span>·</span>
                            <span>{formatTimecode(p.duration, false)}</span>
                            <span>·</span>
                            <span>{p.clipCount} lớp</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={openingId === p.id}
                            onClick={() => handleOpenProjectById(p.id)}
                            className="min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-50 text-xs font-bold text-[#0B0C0E] cursor-pointer"
                          >
                            {openingId === p.id ? 'Đang mở...' : 'Mở dự án'}
                          </button>

                          {confirmDeleteId === p.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleDeleteProject(p.id)}
                                className="min-h-[38px] px-3 rounded-xl bg-red-500 text-xs font-bold text-white cursor-pointer"
                              >
                                Xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[38px] px-3 rounded-xl bg-white/10 text-xs text-[#E5E7EB] cursor-pointer"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(p.id)}
                              aria-label={`Xóa dự án ${p.name}`}
                              className="min-w-[38px] min-h-[38px] rounded-xl bg-white/[0.05] hover:bg-red-500/20 border border-white/10 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        </main>
      )}

      {/* Fixed Bottom Navigation Menu: Mẫu | Tạo Mới | Login */}
      <footer className="shrink-0 pb-safe bg-[#0D0E12]/95 backdrop-blur-2xl border-t border-white/[0.08] z-30">
        <nav
          aria-label="Menu chính"
          className="max-w-lg mx-auto h-14 px-3 grid grid-cols-3 items-center gap-2"
        >
          <button
            type="button"
            onClick={() => onChangeTab('templates')}
            className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === 'templates'
                ? 'text-[#D4A359]'
                : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
            }`}
          >
            <LayoutGrid className="w-[18px] h-[18px]" strokeWidth={1.85} />
            <span>Mẫu</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCreateSubView('actions');
              onChangeTab('create');
            }}
            className={`min-h-[44px] rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              activeTab === 'create'
                ? 'text-[#D4A359]'
                : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
            }`}
          >
            <PlusSquare className="w-[18px] h-[18px]" strokeWidth={1.85} />
            <span>Tạo Mới</span>
          </button>

          <button
            type="button"
            onClick={onOpenLogin}
            className={`min-h-[44px] px-1 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[11px] font-semibold transition-colors cursor-pointer min-w-0 ${
              session.isAuthenticated
                ? session.isAdmin
                  ? 'text-[#E4B872]'
                  : 'text-[#F5F5F7]'
                : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
            }`}
          >
            {session.isAuthenticated ? (
              <UserCheck className="w-[18px] h-[18px] shrink-0" strokeWidth={1.85} />
            ) : (
              <LogIn className="w-[18px] h-[18px] shrink-0" strokeWidth={1.85} />
            )}
            <span className="truncate max-w-full">
              {session.isAuthenticated
                ? session.isAdmin
                  ? 'Admin'
                  : session.operatorName
                : 'Login'}
            </span>
          </button>
        </nav>
      </footer>
    </div>
  );
};
