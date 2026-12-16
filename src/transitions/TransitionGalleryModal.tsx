import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Heart,
  Loader2,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  TRANSITION_CATEGORIES,
  normalizeTransitionId,
} from './transitionCatalog';
import {
  fetchPublicTransitionGovernance,
  getLiveAvailableTransitions,
  getLiveTransitionRegistry,
  getTransitionGovernanceSnapshot,
  subscribeTransitionGovernance,
  toggleTransitionFavorite,
} from './transitionClient';
import {
  probeFFmpegSupportedTransitions,
  renderTransitionPreviewVideo,
} from './ffmpegTransitionPreview';
import { TransitionMotifThumb } from './TransitionMotifThumb';
import type { TransitionCategoryId, TransitionRegistryItem } from './types';

interface TransitionGalleryModalProps {
  open: boolean;
  mode: 'single' | 'multi';
  title?: string;
  selectedIds: string[];
  onConfirm: (nextSelectedIds: string[]) => void;
  onClose: () => void;
}

export const TransitionGalleryModal: React.FC<TransitionGalleryModalProps> = ({
  open,
  mode,
  title,
  selectedIds,
  onConfirm,
  onClose,
}) => {
  const [registryVersion, setRegistryVersion] = useState(0);
  const [probing, setProbing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryTab, setCategoryTab] = useState<'all' | 'favorites' | TransitionCategoryId>('all');
  const [draftSelected, setDraftSelected] = useState<string[]>([]);

  // Active preview pane state
  const [previewItem, setPreviewItem] = useState<TransitionRegistryItem | null>(null);
  const [previewDurationSec, setPreviewDurationSec] = useState(0.5);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewVideoUrl, setPreviewVideoUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const previewSeqRef = useRef(0);
  const wasOpenRef = useRef(false);

  useEffect(() => {
    const unsub = subscribeTransitionGovernance(() => {
      setRegistryVersion((v) => v + 1);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (!justOpened) return;

    setDraftSelected(
      Array.from(new Set(selectedIds.map((id) => normalizeTransitionId(id)))).filter(Boolean)
    );
    setPreviewItem(null);
    setPreviewVideoUrl(null);
    setPreviewError(null);

    let cancelled = false;
    void (async () => {
      const gov = await fetchPublicTransitionGovernance(true);
      if (cancelled) return;
      if (!gov.ffmpegProbeSummary) {
        setProbing(true);
        try {
          await probeFFmpegSupportedTransitions();
        } catch {
          // Leave unverified items hidden rather than pretending support
        } finally {
          if (!cancelled) setProbing(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, selectedIds]);

  const fullRegistry = useMemo(() => {
    void registryVersion;
    return getLiveTransitionRegistry();
  }, [registryVersion]);

  const availableItems = useMemo(() => {
    void registryVersion;
    return getLiveAvailableTransitions();
  }, [registryVersion]);

  const unavailableLegacySelection = useMemo(() => {
    const availSet = new Set(availableItems.map((i) => i.id));
    return draftSelected
      .filter((id) => !availSet.has(id))
      .map((id) => fullRegistry.find((r) => r.id === id)?.nameVi || id);
  }, [availableItems, draftSelected, fullRegistry]);

  const availableCategories = useMemo(() => {
    const present = new Set(availableItems.map((i) => i.categoryId));
    return TRANSITION_CATEGORIES.filter((c) => present.has(c.id));
  }, [availableItems]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return availableItems.filter((item) => {
      if (categoryTab === 'favorites' && !item.favorite) return false;
      if (
        categoryTab !== 'all' &&
        categoryTab !== 'favorites' &&
        item.categoryId !== categoryTab
      ) {
        return false;
      }
      if (q) {
        const hay = `${item.nameVi} ${item.nameEn} ${item.id} ${item.categoryLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [availableItems, categoryTab, searchQuery]);

  const triggerPreview = async (item: TransitionRegistryItem, durSec: number) => {
    const seq = ++previewSeqRef.current;
    setPreviewItem(item);
    setPreviewDurationSec(durSec);
    setPreviewLoading(true);
    setPreviewError(null);
    setPreviewVideoUrl(null);
    try {
      const res = await renderTransitionPreviewVideo({
        transitionId: item.id,
        durationSec: durSec,
      });
      if (previewSeqRef.current !== seq) return;
      setPreviewVideoUrl(res.blobUrl);
    } catch (err) {
      if (previewSeqRef.current !== seq) return;
      setPreviewError(err instanceof Error ? err.message : 'Không dựng được Preview.');
    } finally {
      if (previewSeqRef.current === seq) {
        setPreviewLoading(false);
      }
    }
  };

  const handleToggleSelect = (item: TransitionRegistryItem) => {
    if (mode === 'single') {
      setDraftSelected([item.id]);
      return;
    }
    setDraftSelected((prev) => {
      if (prev.includes(item.id)) {
        const next = prev.filter((x) => x !== item.id);
        return next.length > 0 ? next : ['hard_cut'];
      }
      return [...prev, item.id];
    });
  };

  const confirmSelectionIds = (ids: string[]) => {
    const availSet = new Set(availableItems.map((i) => i.id));
    const filteredValid = ids
      .map((id) => normalizeTransitionId(id))
      .filter((id) => availSet.has(id));
    onConfirm(filteredValid.length > 0 ? filteredValid : ['hard_cut']);
    onClose();
  };

  if (!open) return null;

  const govSummary = getTransitionGovernanceSnapshot().ffmpegProbeSummary;

  const modalNode = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title || 'Thư viện hiệu ứng chuyển cảnh'}
      onClick={onClose}
      className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[88vh] max-h-[820px] rounded-2xl border border-white/15 bg-[#0F1115] text-[#F5F5F7] flex flex-col overflow-hidden shadow-2xl"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 border-b border-white/10 bg-[#14161B] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D4A359] shrink-0" />
              <h2 className="text-sm sm:text-base font-bold truncate">
                {title || 'Transition Gallery · Thư viện hiệu ứng chuyển cảnh'}
              </h2>
            </div>
            <p className="text-[11px] text-[#9CA3AF] mt-0.5">
              Hiển thị {availableItems.length} hiệu ứng đã xác nhận FFmpeg.wasm và được Admin cấp phép
              {govSummary ? ` · Kiểm tra lúc ${new Date(govSummary.probedAt).toLocaleTimeString('vi-VN')}` : ''}
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng Transition Gallery"
            className="p-1.5 rounded-lg hover:bg-white/10 text-[#9CA3AF] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search & Category Tabs */}
        <div className="px-4 py-2.5 border-b border-white/10 bg-[#111318] space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 justify-between">
            <div className="relative min-w-[220px] max-w-sm flex-1">
              <Search className="w-3.5 h-3.5 text-[#9CA3AF] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm hiệu ứng theo tên tiếng Việt, tiếng Anh..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-[#181B22] border border-white/12 text-xs text-[#F5F5F7] placeholder:text-[#6B7280] focus:outline-none focus:border-[#D4A359]"
              />
            </div>

            {probing && (
              <div className="flex items-center gap-1.5 text-[11px] text-[#E8C587]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Đang kiểm tra filter hỗ trợ trên FFmpeg.wasm...</span>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setCategoryTab('all')}
              className={`min-h-[28px] px-2.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap cursor-pointer ${
                categoryTab === 'all'
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'bg-[#181B22] text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              Tất cả ({availableItems.length})
            </button>
            <button
              type="button"
              onClick={() => setCategoryTab('favorites')}
              className={`min-h-[28px] px-2.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap flex items-center gap-1 cursor-pointer ${
                categoryTab === 'favorites'
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'bg-[#181B22] text-[#9CA3AF] hover:text-[#F5F5F7]'
              }`}
            >
              <Heart className="w-3 h-3" />
              <span>Yêu thích</span>
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryTab(cat.id)}
                className={`min-h-[28px] px-2.5 rounded-lg text-[11.5px] font-medium whitespace-nowrap cursor-pointer ${
                  categoryTab === cat.id
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'bg-[#181B22] text-[#9CA3AF] hover:text-[#F5F5F7]'
                }`}
              >
                {cat.shortLabel}
              </button>
            ))}
          </div>
        </div>

        {/* Notice if current selection includes legacy/disabled effects */}
        {unavailableLegacySelection.length > 0 && (
          <div className="px-4 py-2 bg-amber-500/12 border-b border-amber-500/25 flex items-center gap-2 text-xs text-amber-200 shrink-0">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              Các hiệu ứng từng chọn trước đây ({unavailableLegacySelection.join(', ')}) hiện không khả dụng hoặc đã tắt bởi Admin. Bạn có thể chọn hiệu ứng thay thế bên dưới.
            </span>
          </div>
        )}

        {/* Body Split: Gallery Cards + On-demand FFmpeg Preview Drawer */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {filteredItems.map((item) => {
                const isSelected = draftSelected.includes(item.id);
                const isPreviewing = previewItem?.id === item.id;
                return (
                  <div
                    key={item.id}
                    onClick={() => handleToggleSelect(item)}
                    onDoubleClick={() => {
                      if (mode === 'single') {
                        confirmSelectionIds([item.id]);
                      }
                    }}
                    className={`rounded-xl border p-3 flex flex-col gap-2.5 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-[#D4A359]/12 border-[#D4A359]/60'
                        : 'bg-[#14161B] border-white/10 hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <TransitionMotifThumb effectId={item.id} />

                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-1">
                          <h3 className="text-xs font-bold text-[#F5F5F7] leading-snug truncate">
                            {item.nameVi}
                          </h3>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleTransitionFavorite(item.id);
                            }}
                            title={item.favorite ? 'Bỏ yêu thích' : 'Yêu thích'}
                            className={`p-0.5 rounded cursor-pointer shrink-0 ${
                              item.favorite
                                ? 'text-rose-400'
                                : 'text-[#6B7280] hover:text-rose-300'
                            }`}
                          >
                            <Heart
                              className="w-3.5 h-3.5"
                              fill={item.favorite ? 'currentColor' : 'none'}
                            />
                          </button>
                        </div>

                        <div className="text-[11px] text-[#9CA3AF] truncate">
                          {item.nameEn} · {item.categoryLabel}
                        </div>

                        <div className="text-[11px] font-mono-tabular text-[#D4A359]/90 mt-0.5">
                          {item.id === 'hard_cut'
                            ? '0.00s · Mặc định an toàn'
                            : `${item.defaultDurationSec.toFixed(2)}s`}
                          {item.isRecommended ? ' · Khuyến nghị' : ''}
                        </div>
                      </div>
                    </div>

                    <p className="text-[11px] text-[#9CA3AF] line-clamp-2 leading-relaxed">
                      {item.descriptionVi}
                    </p>

                    <div className="mt-auto pt-1 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void triggerPreview(
                            item,
                            item.id === 'hard_cut' ? 0 : item.defaultDurationSec
                          );
                        }}
                        className={`min-h-[30px] px-2.5 rounded-lg border text-[11.5px] font-medium flex items-center gap-1 cursor-pointer ${
                          isPreviewing
                            ? 'bg-[#252A36] border-[#D4A359]/50 text-[#E8C587]'
                            : 'bg-[#1A1D24] hover:bg-[#232732] border-white/12 text-[#E5E7EB]'
                        }`}
                      >
                        <Play className="w-3 h-3 text-[#D4A359]" />
                        <span>Preview</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (mode === 'single') {
                            confirmSelectionIds([item.id]);
                          } else {
                            handleToggleSelect(item);
                          }
                        }}
                        className={`min-h-[30px] px-3 rounded-lg text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer ${
                          isSelected
                            ? 'bg-[#D4A359] text-[#0B0C0E]'
                            : 'bg-[#1D212B] hover:bg-[#272D3B] text-[#F5F5F7] border border-white/12'
                        }`}
                      >
                        {isSelected && <Check className="w-3.5 h-3.5" />}
                        <span>{isSelected ? 'Đã chọn' : 'Chọn'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              {filteredItems.length === 0 && (
                <div className="col-span-full py-12 text-center text-xs text-[#9CA3AF]">
                  {probing
                    ? 'Đang xác minh hiệu ứng tương thích FFmpeg.wasm...'
                    : 'Không có hiệu ứng khả dụng khớp tìm kiếm hiện tại.'}
                </div>
              )}
            </div>
          </div>

          {/* Side FFmpeg Preview Panel (Only renders when user explicitly requests Preview) */}
          {previewItem && (
            <aside className="w-72 sm:w-80 border-l border-white/10 bg-[#121419] p-3.5 flex flex-col gap-3 shrink-0 overflow-y-auto">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#D4A359]">
                    Xem trước hiệu ứng
                  </div>
                  <h3 className="text-sm font-bold truncate">{previewItem.nameVi}</h3>
                  <div className="text-[11px] text-[#9CA3AF] truncate">
                    {previewItem.nameEn} · {previewItem.categoryLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewItem(null);
                    setPreviewVideoUrl(null);
                    setPreviewError(null);
                  }}
                  className="p-1 rounded hover:bg-white/10 text-[#9CA3AF] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="aspect-video rounded-xl bg-black border border-white/12 overflow-hidden flex items-center justify-center">
                {previewLoading ? (
                  <div className="flex flex-col items-center gap-2 text-xs text-[#D1D5DB] p-3 text-center">
                    <Loader2 className="w-5 h-5 animate-spin text-[#D4A359]" />
                    <span>Đang tạo Preview FFmpeg.wasm (320×180)...</span>
                  </div>
                ) : previewError ? (
                  <div className="p-3 text-center text-xs text-red-300 space-y-1">
                    <AlertTriangle className="w-5 h-5 text-red-400 mx-auto" />
                    <p>{previewError}</p>
                  </div>
                ) : previewVideoUrl ? (
                  <video
                    key={previewVideoUrl}
                    src={previewVideoUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    className="w-full h-full object-contain"
                  />
                ) : null}
              </div>

              {previewItem.id !== 'hard_cut' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#9CA3AF]">Thời lượng xem trước:</span>
                    <span className="font-mono-tabular font-semibold text-[#E8C587]">
                      {previewDurationSec.toFixed(2)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.2}
                    max={1.8}
                    step={0.05}
                    value={previewDurationSec}
                    onChange={(e) => setPreviewDurationSec(Number(e.target.value))}
                    className="w-full accent-[#D4A359] cursor-pointer"
                  />
                  <button
                    type="button"
                    disabled={previewLoading}
                    onClick={() => void triggerPreview(previewItem, previewDurationSec)}
                    className="w-full min-h-[32px] rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] text-[#0B0C0E] text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Play className="w-3.5 h-3.5" />
                    <span>Cập nhật Preview</span>
                  </button>
                </div>
              )}

              <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                {previewItem.descriptionVi}
              </p>

              <button
                type="button"
                onClick={() => {
                  if (mode === 'single') {
                    confirmSelectionIds([previewItem.id]);
                  } else {
                    handleToggleSelect(previewItem);
                  }
                }}
                className="mt-auto min-h-[34px] rounded-lg bg-[#232732] hover:bg-[#2E3444] border border-white/15 text-xs font-semibold text-[#F5F5F7] cursor-pointer"
              >
                {mode === 'single'
                  ? 'Chọn hiệu ứng này'
                  : draftSelected.includes(previewItem.id)
                    ? 'Bỏ chọn hiệu ứng này'
                    : 'Chọn hiệu ứng này'}
              </button>
            </aside>
          )}
        </div>

        {/* Footer Confirm Bar */}
        <div className="px-4 py-3 border-t border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[#9CA3AF] min-w-0 truncate">
            {mode === 'single' ? (
              <span>
                Đang chọn:{' '}
                <strong className="text-[#F5F5F7]">
                  {fullRegistry.find((r) => r.id === draftSelected[0])?.nameVi ||
                    draftSelected[0] ||
                    'Hard Cut'}
                </strong>
              </span>
            ) : (
              <span>
                Đã chọn <strong className="text-[#E8C587] font-mono-tabular">{draftSelected.length}</strong> hiệu ứng chuyển cảnh
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[34px] px-3 rounded-lg bg-[#1C2029] hover:bg-[#252A36] border border-white/12 text-xs font-medium text-[#D1D5DB] cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              onClick={() => confirmSelectionIds(draftSelected)}
              className="min-h-[34px] px-4 rounded-lg bg-[#D4A359] hover:bg-[#DFB16B] text-[#0B0C0E] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Áp dụng lựa chọn</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined'
    ? createPortal(modalNode, document.body)
    : modalNode;
};
