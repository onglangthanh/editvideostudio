import React, { useEffect, useMemo, useState } from 'react';
import {
  Cloud,
  Copy,
  Film,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Type,
  Upload,
  X,
} from 'lucide-react';
import type { BatchOverlayOption } from '../../music-sync/batchRhythmEngine';
import type { MediaAsset, OverlayBlendMode } from '../../types/studio';
import type { TitleDesignTemplate } from '../../types/template';
import { LiveUniversalPreviewCanvas } from '../../unified-motion/editor/UnifiedTemplateBrowserModal';
import type { UniversalMotionTemplate } from '../../unified-motion/universalTypes';
import { roundTime } from '../../utils/timecode';
import {
  buildOverlayLayerItemFromUniversalTemplate,
  createMotionTemplateInstance,
  mapVideoAspectToMotionPreset,
} from '../motionOverlayInstance';
import type { BatchOverlayLayerItem, BatchVideoItem } from '../types';
import {
  BatchLibraryImageOption,
  BatchMotionOverlayCard,
} from './BatchMotionOverlayCard';

interface BatchOverlayQuickEditModalProps {
  overlay: BatchOverlayLayerItem;
  overlayIndex: number;
  totalCount: number;
  video: BatchVideoItem;
  libraryImages: BatchLibraryImageOption[];
  universalTemplates: UniversalMotionTemplate[];
  mediaById: Map<string, MediaAsset>;
  onUpdateOverlay: (patch: Partial<BatchOverlayLayerItem>) => void;
  onDuplicate: () => void;
  onMoveOrder: (dir: -1 | 1) => void;
  onRemove: () => void;
  onOpenReplace: () => void;
  onSeekToTime?: (timeSec: number) => void;
  onClose: () => void;
}

export const BatchOverlayQuickEditModal: React.FC<BatchOverlayQuickEditModalProps> = ({
  overlay,
  overlayIndex,
  totalCount,
  video,
  libraryImages,
  universalTemplates,
  mediaById,
  onUpdateOverlay,
  onDuplicate,
  onMoveOrder,
  onRemove,
  onOpenReplace,
  onSeekToTime,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const mediaAsset = overlay.mediaId ? mediaById.get(overlay.mediaId) : undefined;
  const thumbUrl = mediaAsset?.thumbnailUrl || (mediaAsset?.type === 'image' ? mediaAsset.objectUrl : '');

  const overlapping = video.overlays
    .filter(
      (other) =>
        other.id !== overlay.id &&
        other.enabled &&
        other.displayMode !== 'insert' &&
        overlay.startTime < other.startTime + other.durationSec &&
        overlay.startTime + overlay.durationSec > other.startTime
    )
    .map((o) => o.label);

  return (
    <div
      className="fixed inset-0 z-[105] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-[#11131A] border border-[#D4A359]/45 shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="px-4 py-3 bg-[#151822] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="relative w-12 h-7 rounded-md overflow-hidden bg-[#080A0F] border border-white/10 shrink-0 flex items-center justify-center">
              {overlay.templateInstance ? (
                <LiveUniversalPreviewCanvas
                  template={overlay.templateInstance.templateSnapshot}
                  aspectRatio={mapVideoAspectToMotionPreset(video.aspectRatio)}
                />
              ) : thumbUrl ? (
                <img src={thumbUrl} alt={overlay.label} className="w-full h-full object-cover" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 text-purple-300" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="px-1.5 py-0.5 rounded bg-purple-500/20 border border-purple-400/35 text-[10px] font-mono font-semibold text-purple-200 shrink-0">
                  L{overlayIndex + 1}
                </span>
                <h3 className="text-sm font-semibold text-white truncate max-w-[260px]">
                  Chỉnh sửa nhanh: {overlay.label}
                </h3>
              </div>
              <p className="text-[10.5px] text-zinc-400">
                {overlay.startTime.toFixed(1)}s → {(overlay.startTime + overlay.durationSec).toFixed(1)}s ({overlay.durationSec.toFixed(1)}s)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenReplace}
              className="h-7 px-2.5 rounded-lg bg-[#D4A359]/18 hover:bg-[#D4A359]/30 border border-[#D4A359]/45 text-[#F5DFB0] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Thay thế overlay khác</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onRemove();
                onClose();
              }}
              className="h-7 px-2.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/35 text-rose-200 text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Xóa</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
              title="Đóng"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-3">
          {overlay.templateInstance ? (
            <BatchMotionOverlayCard
              ov={overlay}
              index={overlayIndex}
              totalCount={totalCount}
              video={video}
              libraryImages={libraryImages}
              isSelected
              overlappingWithLabels={overlapping}
              onSelect={() => {}}
              onUpdateOverlay={onUpdateOverlay}
              onDuplicate={() => {
                onDuplicate();
                onClose();
              }}
              onMoveOrder={onMoveOrder}
              onRemove={() => {
                onRemove();
                onClose();
              }}
              onSeekToTime={onSeekToTime}
            />
          ) : (
            <div className="p-3 rounded-xl bg-[#0B0C10] border border-white/[0.08] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 font-medium text-zinc-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={overlay.enabled}
                    onChange={(e) => onUpdateOverlay({ enabled: e.target.checked })}
                    className="accent-[#D4A359]"
                  />
                  <span>Bật lớp Overlay này</span>
                </label>

                <div className="flex items-center gap-1.5">
                  {overlay.choiceId.startsWith('tpl_motion:') && (
                    <button
                      type="button"
                      onClick={() => {
                        const rawId = overlay.choiceId.slice('tpl_motion:'.length);
                        const uTpl = universalTemplates.find((t) => t.metadata.id === rawId);
                        if (!uTpl) return;
                        onUpdateOverlay({
                          templateInstance: createMotionTemplateInstance(uTpl),
                        });
                      }}
                      className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 text-[#F5DFB0] text-[10.5px] cursor-pointer"
                    >
                      Mở Slot Editor
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onDuplicate();
                      onClose();
                    }}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 text-[10.5px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Nhân bản lớp</span>
                  </button>
                </div>
              </div>

              <label className="space-y-1 block">
                <span className="text-[10.5px] text-zinc-400 block">Tên hiển thị lớp</span>
                <input
                  type="text"
                  value={overlay.label}
                  onChange={(e) => onUpdateOverlay({ label: e.target.value })}
                  className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-white"
                />
              </label>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px]">
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Vào (s)</span>
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={overlay.startTime}
                    onChange={(e) =>
                      onUpdateOverlay({ startTime: Math.max(0, Number(e.target.value) || 0) })
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Dài (s)</span>
                  <input
                    type="number"
                    min={0.3}
                    step={0.2}
                    value={overlay.durationSec}
                    onChange={(e) =>
                      onUpdateOverlay({
                        durationSec: Math.max(0.3, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Tỉ lệ (%)</span>
                  <input
                    type="number"
                    min={10}
                    max={250}
                    value={Math.round(overlay.scale)}
                    onChange={(e) =>
                      onUpdateOverlay({ scale: Math.max(10, Number(e.target.value) || 100) })
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Độ mờ</span>
                  <input
                    type="number"
                    min={0.05}
                    max={1}
                    step={0.05}
                    value={overlay.opacity}
                    onChange={(e) =>
                      onUpdateOverlay({
                        opacity: Math.max(0.05, Math.min(1, Number(e.target.value) || 0.85)),
                      })
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2 text-[10.5px]">
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Vị trí X (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(overlay.x)}
                    onChange={(e) => onUpdateOverlay({ x: Number(e.target.value) || 50 })}
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Vị trí Y (%)</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={Math.round(overlay.y)}
                    onChange={(e) => onUpdateOverlay({ y: Number(e.target.value) || 50 })}
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Xoay (°)</span>
                  <input
                    type="number"
                    min={-180}
                    max={180}
                    value={Math.round(overlay.rotation)}
                    onChange={(e) => onUpdateOverlay({ rotation: Number(e.target.value) || 0 })}
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] font-mono-tabular text-white"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[10.5px]">
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Chế độ hòa trộn</span>
                  <select
                    value={overlay.blendMode}
                    onChange={(e) =>
                      onUpdateOverlay({ blendMode: e.target.value as OverlayBlendMode })
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                  >
                    <option value="source-over">Thường (Normal)</option>
                    <option value="screen">Sáng trong (Screen)</option>
                    <option value="lighten">Lighten</option>
                    <option value="overlay">Overlay</option>
                    <option value="soft-light">Soft Light</option>
                    <option value="multiply">Multiply</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-zinc-400 block">Kết thúc Overlay</span>
                  <select
                    value={overlay.endHandling}
                    onChange={(e) =>
                      onUpdateOverlay({
                        endHandling: e.target.value as BatchOverlayLayerItem['endHandling'],
                      })
                    }
                    className="w-full h-7 px-2 rounded bg-[#141720] border border-white/[0.1] text-zinc-200"
                  >
                    <option value="stop_before_outro">Dừng trước Outro</option>
                    <option value="keep_to_end">Kéo đến hết video</option>
                    <option value="duration">Giữ đúng thời lượng</option>
                  </select>
                </label>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-2.5 bg-[#151822] border-t border-white/[0.08] flex items-center justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-xs cursor-pointer"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};

interface BatchOverlayReplaceModalProps {
  targetOverlay: BatchOverlayLayerItem;
  video: BatchVideoItem;
  universalTemplates: UniversalMotionTemplate[];
  overlayPool: BatchOverlayOption[];
  titleTemplates: TitleDesignTemplate[];
  onReplaceWithOverlayItem: (replacement: BatchOverlayLayerItem) => void;
  onTriggerUploadReplace: () => void;
  onOpenDriveReplace: () => void;
  onClose: () => void;
}

export const BatchOverlayReplaceModal: React.FC<BatchOverlayReplaceModalProps> = ({
  targetOverlay,
  video,
  universalTemplates,
  overlayPool,
  titleTemplates,
  onReplaceWithOverlayItem,
  onTriggerUploadReplace,
  onOpenDriveReplace,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [filterKind, setFilterKind] = useState<
    'all' | 'title_animation' | 'motion_graphic' | 'media' | 'static_title'
  >('all');

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const batchMotionAssets = useMemo(
    () => universalTemplates.filter((t) => t.batchGovernance?.allowInBatch !== false),
    [universalTemplates]
  );

  const q = search.trim().toLowerCase();

  const filteredMotion = useMemo(() => {
    if (filterKind === 'media' || filterKind === 'static_title') return [];
    return batchMotionAssets.filter((t) => {
      if (filterKind === 'title_animation' && t.kind !== 'motion_title') return false;
      if (filterKind === 'motion_graphic' && t.kind !== 'motion_graphic') return false;
      if (!q) return true;
      return t.metadata.name.toLowerCase().includes(q);
    });
  }, [batchMotionAssets, filterKind, q]);

  const filteredMedia = useMemo(() => {
    if (filterKind !== 'all' && filterKind !== 'media') return [];
    return overlayPool.filter((o) => !q || o.label.toLowerCase().includes(q));
  }, [overlayPool, filterKind, q]);

  const filteredStaticTitles = useMemo(() => {
    if (filterKind !== 'all' && filterKind !== 'static_title') return [];
    return titleTemplates.filter((t) => !q || t.name.toLowerCase().includes(q));
  }, [titleTemplates, filterKind, q]);

  const applyMotionReplacement = (tpl: UniversalMotionTemplate) => {
    const built = buildOverlayLayerItemFromUniversalTemplate(tpl, {
      startTime: targetOverlay.startTime,
      maxDurationHint: Math.max(1.5, targetOverlay.durationSec || tpl.composition.durationSec || 4),
      layerOrder: targetOverlay.layerOrder,
      displayModeOverride: 'overlay',
    });
    onReplaceWithOverlayItem({
      ...built,
      id: targetOverlay.id,
      startTime: targetOverlay.startTime,
      layerOrder: targetOverlay.layerOrder,
      x: targetOverlay.x,
      y: targetOverlay.y,
      scale: targetOverlay.scale,
      opacity: targetOverlay.opacity,
      rotation: targetOverlay.rotation,
      enabled: true,
    });
    onClose();
  };

  const applyMediaReplacement = (opt: BatchOverlayOption) => {
    onReplaceWithOverlayItem({
      ...targetOverlay,
      choiceId: opt.choiceId,
      label: opt.label,
      sourceType: opt.sourceType,
      mediaId: opt.mediaAsset.id,
      durationSec: roundTime(Math.max(0.5, targetOverlay.durationSec || opt.duration || 4)),
      displayMode: 'overlay',
      templateInstance: undefined,
      enabled: true,
    });
    onClose();
  };

  const applyStaticTitleReplacement = (tpl: TitleDesignTemplate) => {
    onReplaceWithOverlayItem({
      ...targetOverlay,
      choiceId: `tpl_title:${tpl.id}`,
      label: tpl.name,
      sourceType: 'template',
      mediaId: undefined,
      displayMode: 'overlay',
      templateInstance: undefined,
      enabled: true,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl bg-[#11131A] border border-[#D4A359]/45 shadow-2xl overflow-hidden text-xs"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-4 py-3 bg-[#151822] border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <RefreshCw className="w-4 h-4 text-[#E4B872] shrink-0" />
            <div className="min-w-0">
              <h3 className="text-sm font-semibold text-white truncate">
                Thay thế Overlay: {targetOverlay.label}
              </h3>
              <p className="text-[10.5px] text-zinc-400">
                Chọn mẫu mới có thumbnail bên dưới hoặc tải file MOV/PNG từ máy / Drive
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onClose();
                onTriggerUploadReplace();
              }}
              className="h-7 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-black font-semibold text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Upload className="w-3 h-3" />
              <span>Upload MOV/PNG</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDriveReplace();
              }}
              className="h-7 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.13] border border-white/10 text-zinc-100 text-[11px] inline-flex items-center gap-1 cursor-pointer"
            >
              <Cloud className="w-3 h-3 text-sky-300" />
              <span>Drive</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 rounded-lg hover:bg-white/10 text-zinc-400 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="px-4 py-2.5 bg-[#0E1016] border-b border-white/[0.06] flex flex-wrap items-center gap-2 shrink-0">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm Overlay / Motion Asset..."
              className="w-full h-7 pl-8 pr-2.5 rounded-lg bg-[#141720] border border-white/[0.1] text-white text-[11px]"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1 text-[10.5px]">
            {(
              [
                { id: 'all', label: 'Tất cả' },
                { id: 'title_animation', label: 'Title Animation' },
                { id: 'motion_graphic', label: 'Motion Graphic' },
                { id: 'media', label: 'Media / MOV' },
                { id: 'static_title', label: 'Title Tĩnh' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterKind(f.id)}
                className={`h-7 px-2.5 rounded-lg border cursor-pointer ${
                  filterKind === f.id
                    ? 'bg-[#D4A359] border-[#D4A359] text-black font-semibold'
                    : 'bg-[#141720] border-white/10 text-zinc-300 hover:bg-white/5'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Thumbnail Grid */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
            {filteredMotion.slice(0, 48).map((tpl) => {
              const shortName = tpl.metadata.name
                .replace(/\s*\((Title|Motion Graphic|Motion Title|Overlay)\)\s*$/i, '')
                .trim();
              return (
                <button
                  key={`rep_m_${tpl.metadata.id}`}
                  type="button"
                  title={tpl.metadata.name}
                  onClick={() => applyMotionReplacement(tpl)}
                  className="group rounded-xl bg-[#141720] hover:bg-[#1B2030] border border-white/[0.08] hover:border-[#D4A359]/65 overflow-hidden text-left cursor-pointer transition-colors flex flex-col"
                >
                  <div className="relative aspect-video w-full bg-[#080A0F] overflow-hidden border-b border-white/[0.06]">
                    <LiveUniversalPreviewCanvas
                      template={tpl}
                      aspectRatio={mapVideoAspectToMotionPreset(video.aspectRatio)}
                    />
                    <span
                      className={`absolute top-1 left-1 px-1 py-0.5 rounded text-[8.5px] font-semibold leading-none ${
                        tpl.kind === 'motion_graphic'
                          ? 'bg-sky-500/25 text-sky-200'
                          : 'bg-[#D4A359]/25 text-[#F5DFB0]'
                      }`}
                    >
                      {tpl.kind === 'motion_graphic' ? 'Graphic' : 'Title'}
                    </span>
                    <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[8.5px] font-mono-tabular text-zinc-200 leading-none">
                      {tpl.composition.durationSec.toFixed(1)}s
                    </span>
                  </div>
                  <div className="px-2 py-1.5 min-w-0">
                    <div className="font-medium text-zinc-100 group-hover:text-[#F5DFB0] text-[10.5px] truncate">
                      {shortName}
                    </div>
                  </div>
                </button>
              );
            })}

            {filteredMedia.map((opt) => {
              const thumb =
                opt.mediaAsset.thumbnailUrl ||
                (opt.mediaAsset.type === 'image' ? opt.mediaAsset.objectUrl : '');
              return (
                <button
                  key={`rep_med_${opt.choiceId}`}
                  type="button"
                  title={opt.label}
                  onClick={() => applyMediaReplacement(opt)}
                  className="group rounded-xl bg-[#141720] hover:bg-[#1B2030] border border-white/[0.08] hover:border-[#D4A359]/65 overflow-hidden text-left cursor-pointer transition-colors flex flex-col"
                >
                  <div className="relative aspect-video w-full bg-[#080A0F] overflow-hidden border-b border-white/[0.06] flex items-center justify-center">
                    {thumb ? (
                      <img src={thumb} alt={opt.label} className="w-full h-full object-cover" />
                    ) : opt.mediaAsset.type === 'video' ? (
                      <Film className="w-6 h-6 text-purple-300/70" />
                    ) : (
                      <ImageIcon className="w-6 h-6 text-sky-300/70" />
                    )}
                    <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-purple-500/25 text-purple-200 text-[8.5px] font-semibold leading-none">
                      MOV/PNG
                    </span>
                    <span className="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[8.5px] font-mono-tabular text-zinc-200 leading-none">
                      {opt.duration.toFixed(1)}s
                    </span>
                  </div>
                  <div className="px-2 py-1.5 min-w-0">
                    <div className="font-medium text-zinc-100 group-hover:text-[#F5DFB0] text-[10.5px] truncate">
                      {opt.label}
                    </div>
                  </div>
                </button>
              );
            })}

            {filteredStaticTitles.map((tpl) => (
              <button
                key={`rep_st_${tpl.id}`}
                type="button"
                title={tpl.name}
                onClick={() => applyStaticTitleReplacement(tpl)}
                className="group rounded-xl bg-[#141720] hover:bg-[#1B2030] border border-white/[0.08] hover:border-[#D4A359]/65 overflow-hidden text-left cursor-pointer transition-colors flex flex-col"
              >
                <div className="relative aspect-video w-full bg-[#080A0F] overflow-hidden border-b border-white/[0.06] flex items-center justify-center p-2">
                  <div
                    className="px-2 py-1 rounded text-[10px] font-semibold truncate max-w-full"
                    style={{
                      color: tpl.textConfig.color || '#F5F5F7',
                      backgroundColor: tpl.textConfig.backgroundColor || 'rgba(212,163,89,0.2)',
                      fontFamily: tpl.textConfig.fontFamily,
                    }}
                  >
                    {tpl.textConfig.text.split('\n')[0] || tpl.name}
                  </div>
                  <span className="absolute top-1 left-1 px-1 py-0.5 rounded bg-amber-500/20 text-amber-200 text-[8.5px] font-semibold leading-none inline-flex items-center gap-0.5">
                    <Type className="w-2.5 h-2.5" />
                    <span>Title</span>
                  </span>
                </div>
                <div className="px-2 py-1.5 min-w-0">
                  <div className="font-medium text-zinc-100 group-hover:text-[#F5DFB0] text-[10.5px] truncate">
                    {tpl.name}
                  </div>
                </div>
              </button>
            ))}

            {filteredMotion.length === 0 &&
              filteredMedia.length === 0 &&
              filteredStaticTitles.length === 0 && (
                <div className="col-span-full py-10 text-center text-zinc-500">
                  Không tìm thấy Overlay phù hợp.
                </div>
              )}
          </div>
        </div>
      </div>
    </div>
  );
};
