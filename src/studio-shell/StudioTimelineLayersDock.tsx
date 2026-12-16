import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Film,
  Layers,
  Lock,
  Music,
  Palette,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  Unlock,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { MediaAsset, TimelineClip, TimelineTrack } from '../types/studio';
import { formatTimecode, roundTime } from '../utils/timecode';
import { StudioDragAssetPayload } from './CanvasCenterStage';
import { getClipCategoryLabel } from './clipBuilderHelpers';

export interface DockExtraTab {
  id: string;
  label: string;
  badge?: string | number;
  content: React.ReactNode;
}

interface StudioTimelineLayersDockProps {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  selectedClipIds: string[];
  playheadTime: number;
  totalDuration: number;
  onSeek: (timeSec: number) => void;
  onSelectClip: (clipId: string) => void;
  onUpdateClip: (clipId: string, patch: Partial<TimelineClip>, recordHistory?: boolean) => void;
  onDuplicateClip?: (clipId: string) => void;
  onDeleteClip?: (clipId: string) => void;
  onMoveClipOrder?: (clipId: string, dir: 'up' | 'down') => void;
  onToggleTrackVisible?: (trackId: string) => void;
  onToggleTrackMute?: (trackId: string) => void;
  onToggleTrackLocked?: (trackId: string) => void;
  onDropAssetAtTime?: (payload: StudioDragAssetPayload, startTime: number) => void;
  extraTabs?: DockExtraTab[];
  activeDockTab?: string;
  onChangeDockTab?: (tabId: string) => void;
}

const TRACK_DISPLAY_ORDER: Array<{
  id: string;
  fallbackLabel: string;
  colorClass: string;
}> = [
  { id: 'track_text', fallbackLabel: 'Title / Motion', colorClass: 'bg-amber-500/20 border-amber-400/50 text-amber-100' },
  { id: 'track_overlay_fx', fallbackLabel: 'MOV / Overlay', colorClass: 'bg-purple-500/20 border-purple-400/50 text-purple-100' },
  { id: 'track_overlay', fallbackLabel: 'Logo / Hình khối', colorClass: 'bg-sky-500/20 border-sky-400/50 text-sky-100' },
  { id: 'track_effects', fallbackLabel: 'LUT / Hiệu ứng', colorClass: 'bg-pink-500/20 border-pink-400/50 text-pink-100' },
  { id: 'track_video', fallbackLabel: 'Video / Intro / Outro', colorClass: 'bg-[#D4A359]/20 border-[#D4A359]/55 text-[#F5DFB0]' },
  { id: 'track_subtitle', fallbackLabel: 'Phụ đề', colorClass: 'bg-indigo-500/20 border-indigo-400/50 text-indigo-100' },
  { id: 'track_audio', fallbackLabel: 'Nhạc nền', colorClass: 'bg-emerald-500/20 border-emerald-400/50 text-emerald-100' },
  { id: 'track_sound', fallbackLabel: 'Âm thanh FX', colorClass: 'bg-teal-500/20 border-teal-400/50 text-teal-100' },
];

function getTrackIcon(trackId: string) {
  if (trackId === 'track_text' || trackId === 'track_subtitle') return <Type className="w-3 h-3 text-amber-300" />;
  if (trackId === 'track_overlay_fx') return <Sparkles className="w-3 h-3 text-purple-300" />;
  if (trackId === 'track_overlay') return <Shapes className="w-3 h-3 text-sky-300" />;
  if (trackId === 'track_effects') return <Palette className="w-3 h-3 text-pink-300" />;
  if (trackId === 'track_audio' || trackId === 'track_sound') return <Music className="w-3 h-3 text-emerald-300" />;
  return <Film className="w-3 h-3 text-[#E4B872]" />;
}

export const StudioTimelineLayersDock: React.FC<StudioTimelineLayersDockProps> = ({
  tracks,
  clips,
  media,
  selectedClipIds,
  playheadTime,
  totalDuration,
  onSeek,
  onSelectClip,
  onUpdateClip,
  onDuplicateClip,
  onDeleteClip,
  onMoveClipOrder,
  onToggleTrackVisible,
  onToggleTrackMute,
  onToggleTrackLocked,
  onDropAssetAtTime,
  extraTabs = [],
  activeDockTab,
  onChangeDockTab,
}) => {
  const [internalTab, setInternalTab] = useState<string>('timeline');
  const currentTab = activeDockTab ?? internalTab;
  const setTab = (id: string) => {
    if (onChangeDockTab) onChangeDockTab(id);
    else setInternalTab(id);
  };

  const [zoom, setZoom] = useState<1 | 1.5 | 2.5>(1);
  const [viewMode, setViewMode] = useState<'tracks' | 'layers'>('tracks');
  const [renamingClipId, setRenamingClipId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const trackAreaRef = useRef<HTMLDivElement | null>(null);
  const scrubbingRef = useRef(false);
  const safeTotal = Math.max(1, totalDuration);

  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const mediaMap = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);

  const orderedTrackRows = useMemo(() => {
    const usedIds = new Set(clips.map((c) => c.trackId));
    const result: Array<{
      id: string;
      label: string;
      colorClass: string;
      track?: TimelineTrack;
      clips: TimelineClip[];
    }> = [];

    for (const def of TRACK_DISPLAY_ORDER) {
      const rowClips = clips
        .filter((c) => c.trackId === def.id)
        .sort((a, b) => a.startTime - b.startTime);
      const t = trackMap.get(def.id);
      if (
        rowClips.length > 0 ||
        def.id === 'track_video' ||
        def.id === 'track_text' ||
        def.id === 'track_overlay_fx' ||
        def.id === 'track_audio'
      ) {
        result.push({
          id: def.id,
          label: t?.label || def.fallbackLabel,
          colorClass: def.colorClass,
          track: t,
          clips: rowClips,
        });
      }
      usedIds.delete(def.id);
    }

    for (const extraId of usedIds) {
      const t = trackMap.get(extraId);
      result.push({
        id: extraId,
        label: t?.label || extraId,
        colorClass: 'bg-white/10 border-white/25 text-zinc-100',
        track: t,
        clips: clips.filter((c) => c.trackId === extraId).sort((a, b) => a.startTime - b.startTime),
      });
    }

    return result;
  }, [clips, trackMap]);

  const sortedLayersList = useMemo(() => {
    const orderIdx = new Map(TRACK_DISPLAY_ORDER.map((t, i) => [t.id, i]));
    return [...clips].sort((a, b) => {
      const ia = orderIdx.get(a.trackId) ?? 99;
      const ib = orderIdx.get(b.trackId) ?? 99;
      if (ia !== ib) return ia - ib;
      return a.startTime - b.startTime;
    });
  }, [clips]);

  const selectedClip = useMemo(
    () => clips.find((c) => selectedClipIds.includes(c.id)) ?? null,
    [clips, selectedClipIds]
  );

  const timeTicks = useMemo(() => {
    const step = safeTotal > 60 ? 10 : safeTotal > 25 ? 5 : 2;
    const list: number[] = [];
    for (let t = 0; t <= safeTotal + 0.01; t += step) {
      list.push(Math.min(safeTotal, Number(t.toFixed(1))));
    }
    return list;
  }, [safeTotal]);

  const clientXToTime = (clientX: number): number => {
    const el = trackAreaRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return roundTime(ratio * safeTotal);
  };

  const handleClipDragStart = (
    e: React.PointerEvent<HTMLDivElement>,
    clip: TimelineClip,
    mode: 'move' | 'trim_start' | 'trim_end'
  ) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    if (clip.locked) return;
    const trackEl = trackAreaRef.current;
    if (!trackEl) return;

    const startX = e.clientX;
    const rectW = Math.max(120, trackEl.getBoundingClientRect().width);
    const origStart = clip.startTime;
    const origDur = clip.duration;
    let changed = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (Math.abs(dx) < 2) return;
      changed = true;
      const deltaSec = (dx / rectW) * safeTotal;

      if (mode === 'move') {
        const nextStart = roundTime(Math.max(0, origStart + deltaSec));
        onUpdateClip(clip.id, { startTime: nextStart }, false);
      } else if (mode === 'trim_start') {
        const maxDelta = origDur - 0.3;
        const clampedDelta = Math.max(-origStart, Math.min(maxDelta, deltaSec));
        const nextStart = roundTime(origStart + clampedDelta);
        const nextDur = roundTime(origDur - clampedDelta);
        onUpdateClip(clip.id, { startTime: nextStart, duration: nextDur }, false);
      } else {
        const nextDur = roundTime(Math.max(0.3, origDur + deltaSec));
        onUpdateClip(clip.id, { duration: nextDur, outPoint: roundTime((clip.inPoint || 0) + nextDur) }, false);
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (changed) {
        onUpdateClip(clip.id, {}, true);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const handleTimelineDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!onDropAssetAtTime) return;
    const raw = e.dataTransfer.getData('application/x-studio-asset');
    if (!raw) return;
    e.preventDefault();
    try {
      const parsed = JSON.parse(raw) as StudioDragAssetPayload;
      if (parsed && parsed.kind && parsed.id) {
        onDropAssetAtTime(parsed, clientXToTime(e.clientX));
      }
    } catch {
      // ignore
    }
  };

  const playheadPercent = Math.max(0, Math.min(100, (playheadTime / safeTotal) * 100));

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#101218] text-[#F5F5F7] overflow-hidden">
      {/* Dock Header */}
      <div className="h-8 px-2.5 pr-9 border-b border-white/[0.08] bg-[#13161E] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={() => setTab('timeline')}
            className={`h-6 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
              currentTab === 'timeline'
                ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            <Layers className="w-3 h-3" />
            <span>Timeline &amp; Lớp</span>
            <span className="font-mono-tabular text-[10px] opacity-80">{clips.length}</span>
          </button>

          {extraTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`h-6 px-2.5 rounded text-[11px] font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${
                currentTab === t.id
                  ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                  : 'text-[#9CA3AF] hover:text-white hover:bg-white/[0.05]'
              }`}
            >
              <span>{t.label}</span>
              {t.badge !== undefined && (
                <span className="font-mono-tabular text-[10px] opacity-80">{t.badge}</span>
              )}
            </button>
          ))}
        </div>

        {currentTab === 'timeline' && (
          <div className="flex items-center gap-1.5 shrink-0">
            {selectedClip && (
              <div className="hidden sm:flex items-center gap-0.5 pr-1.5 border-r border-white/[0.08]">
                {onMoveClipOrder && (
                  <>
                    <button
                      type="button"
                      onClick={() => onMoveClipOrder(selectedClip.id, 'up')}
                      title="Đưa lớp lên trước"
                      className="w-6 h-6 rounded hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ArrowUp className="w-3 h-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onMoveClipOrder(selectedClip.id, 'down')}
                      title="Đưa lớp xuống sau"
                      className="w-6 h-6 rounded hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                    >
                      <ArrowDown className="w-3 h-3" />
                    </button>
                  </>
                )}
                {onDuplicateClip && (
                  <button
                    type="button"
                    onClick={() => onDuplicateClip(selectedClip.id)}
                    title="Nhân đôi lớp đang chọn"
                    className="w-6 h-6 rounded hover:bg-white/[0.1] text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                )}
                {onDeleteClip && (
                  <button
                    type="button"
                    onClick={() => onDeleteClip(selectedClip.id)}
                    title="Xóa lớp đang chọn"
                    className="w-6 h-6 rounded hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            )}

            <div className="flex items-center p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
              <button
                type="button"
                onClick={() => setViewMode('tracks')}
                className={`h-5 px-2 rounded text-[10px] font-medium cursor-pointer ${
                  viewMode === 'tracks' ? 'bg-white/[0.14] text-white' : 'text-[#9CA3AF]'
                }`}
              >
                Track
              </button>
              <button
                type="button"
                onClick={() => setViewMode('layers')}
                className={`h-5 px-2 rounded text-[10px] font-medium cursor-pointer ${
                  viewMode === 'layers' ? 'bg-white/[0.14] text-white' : 'text-[#9CA3AF]'
                }`}
              >
                Danh sách Lớp
              </button>
            </div>

            {viewMode === 'tracks' && (
              <div className="hidden md:flex items-center gap-0.5">
                {([1, 1.5, 2.5] as const).map((z) => (
                  <button
                    key={z}
                    type="button"
                    onClick={() => setZoom(z)}
                    className={`h-5 px-1.5 rounded text-[10px] font-mono-tabular cursor-pointer ${
                      zoom === z
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                        : 'bg-white/[0.05] text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {z === 1 ? 'Fit' : `${z}x`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Dock Content */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {currentTab !== 'timeline' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-2.5">
            {extraTabs.find((t) => t.id === currentTab)?.content}
          </div>
        ) : viewMode === 'layers' ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
            {sortedLayersList.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#9CA3AF]">
                Chưa có lớp nào trong dự án. Hãy thêm Video, Title, Motion Title, MOV hoặc Logo từ bảng bên trái.
              </div>
            ) : (
              sortedLayersList.map((clip) => {
                const isSelected = selectedClipIds.includes(clip.id);
                const isRenaming = renamingClipId === clip.id;
                const asset = clip.mediaId ? mediaMap.get(clip.mediaId) : undefined;
                const displayName =
                  clip.type === 'text'
                    ? clip.name || clip.text.replace(/\s+/g, ' ').trim()
                    : clip.name || asset?.name || 'Lớp';
                return (
                  <div
                    key={clip.id}
                    onClick={() => {
                      onSelectClip(clip.id);
                      onSeek(roundTime(clip.startTime + Math.min(0.15, clip.duration * 0.25)));
                    }}
                    className={`px-2.5 py-1.5 rounded-md border flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#D4A359]/14 border-[#D4A359]/70'
                        : 'bg-[#14171F] hover:bg-[#191D28] border-white/[0.07]'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      {getTrackIcon(clip.trackId)}
                      {isRenaming ? (
                        <div
                          className="flex items-center gap-1 flex-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            autoFocus
                            value={renameDraft}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (renameDraft.trim()) {
                                  onUpdateClip(clip.id, { name: renameDraft.trim() }, true);
                                }
                                setRenamingClipId(null);
                              }
                              if (e.key === 'Escape') setRenamingClipId(null);
                            }}
                            className="h-6 px-2 rounded bg-[#0B0C0E] border border-[#D4A359]/60 text-xs text-white flex-1"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              if (renameDraft.trim()) {
                                onUpdateClip(clip.id, { name: renameDraft.trim() }, true);
                              }
                              setRenamingClipId(null);
                            }}
                            className="w-6 h-6 rounded bg-[#D4A359] text-[#0B0C0E] flex items-center justify-center cursor-pointer"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-medium text-white truncate">
                            {displayName}
                          </div>
                          <div className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            {getClipCategoryLabel(clip)} · {formatTimecode(clip.startTime)} →{' '}
                            {formatTimecode(clip.startTime + clip.duration)} ({clip.duration.toFixed(1)}s)
                          </div>
                        </div>
                      )}
                    </div>

                    <div
                      className="flex items-center gap-0.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRenameDraft(displayName);
                          setRenamingClipId(clip.id);
                        }}
                        title="Đổi tên lớp"
                        className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                      >
                        <Edit3 className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onUpdateClip(clip.id, { locked: !clip.locked }, true)}
                        title={clip.locked ? 'Mở khóa' : 'Khóa lớp'}
                        className={`w-6 h-6 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer ${
                          clip.locked ? 'text-[#E4B872]' : 'text-[#9CA3AF] hover:text-white'
                        }`}
                      >
                        {clip.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                      </button>
                      {onDuplicateClip && (
                        <button
                          type="button"
                          onClick={() => onDuplicateClip(clip.id)}
                          title="Nhân đôi"
                          className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                        </button>
                      )}
                      {onDeleteClip && (
                        <button
                          type="button"
                          onClick={() => onDeleteClip(clip.id)}
                          title="Xóa lớp"
                          className="w-6 h-6 rounded hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-400 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        ) : (
          /* MULTI-TRACK TIMELINE VIEW */
          <div
            className="flex-1 min-h-0 flex overflow-hidden"
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes('application/x-studio-asset')) {
                e.preventDefault();
              }
            }}
            onDrop={handleTimelineDrop}
          >
            {/* Left Fixed Track Headers */}
            <div className="w-36 sm:w-44 shrink-0 border-r border-white/[0.08] bg-[#0D0F14] flex flex-col overflow-y-auto no-scrollbar">
              <div className="h-6 border-b border-white/[0.06] px-2 flex items-center text-[10px] font-mono-tabular text-[#9CA3AF] shrink-0">
                Track ({orderedTrackRows.length})
              </div>
              {orderedTrackRows.map((row) => {
                const isVisible = row.track?.visible !== false;
                const isMuted = row.track?.muted === true;
                const isLocked = row.track?.locked === true;
                return (
                  <div
                    key={row.id}
                    className="h-9 px-2 border-b border-white/[0.05] flex items-center justify-between gap-1 shrink-0"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {getTrackIcon(row.id)}
                      <span className="text-[10.5px] font-medium text-[#D1D5DB] truncate">
                        {row.label}
                      </span>
                    </div>
                    <div className="flex items-center gap-0.5 shrink-0">
                      {onToggleTrackVisible && row.id !== 'track_audio' && (
                        <button
                          type="button"
                          onClick={() => onToggleTrackVisible(row.id)}
                          title={isVisible ? 'Ẩn track' : 'Hiện track'}
                          className={`w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer ${
                            isVisible ? 'text-[#9CA3AF]' : 'text-rose-400'
                          }`}
                        >
                          {isVisible ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5" />}
                        </button>
                      )}
                      {onToggleTrackMute && (row.id === 'track_audio' || row.id === 'track_video' || row.id === 'track_sound') && (
                        <button
                          type="button"
                          onClick={() => onToggleTrackMute(row.id)}
                          title={isMuted ? 'Bật tiếng track' : 'Tắt tiếng track'}
                          className={`w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer ${
                            isMuted ? 'text-rose-400' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {isMuted ? <VolumeX className="w-2.5 h-2.5" /> : <Volume2 className="w-2.5 h-2.5" />}
                        </button>
                      )}
                      {onToggleTrackLocked && (
                        <button
                          type="button"
                          onClick={() => onToggleTrackLocked(row.id)}
                          title={isLocked ? 'Mở khóa track' : 'Khóa track'}
                          className={`w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer ${
                            isLocked ? 'text-[#E4B872]' : 'text-[#9CA3AF]'
                          }`}
                        >
                          {isLocked ? <Lock className="w-2.5 h-2.5" /> : <Unlock className="w-2.5 h-2.5" />}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Right Scrollable Track Grid */}
            <div className="flex-1 min-w-0 overflow-x-auto overflow-y-auto select-none">
              <div
                ref={trackAreaRef}
                style={{ width: `${zoom * 100}%`, minWidth: zoom > 1 ? `${zoom * 680}px` : '100%' }}
                className="relative min-h-full"
              >
                {/* Ruler */}
                <div
                  className="sticky top-0 z-20 h-6 border-b border-white/[0.08] bg-[#12141B] cursor-pointer"
                  onPointerDown={(e) => {
                    scrubbingRef.current = true;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onSeek(clientXToTime(e.clientX));
                  }}
                  onPointerMove={(e) => {
                    if (scrubbingRef.current) onSeek(clientXToTime(e.clientX));
                  }}
                  onPointerUp={() => {
                    scrubbingRef.current = false;
                  }}
                >
                  {timeTicks.map((t) => (
                    <div
                      key={t}
                      style={{ left: `${(t / safeTotal) * 100}%` }}
                      className="absolute top-0 bottom-0 flex items-center pl-1 border-l border-white/[0.14] text-[9.5px] font-mono-tabular text-[#9CA3AF] pointer-events-none"
                    >
                      {formatTimecode(t)}
                    </div>
                  ))}
                </div>

                {/* Track Rows */}
                {orderedTrackRows.map((row) => (
                  <div
                    key={row.id}
                    className="relative h-9 border-b border-white/[0.05] bg-[#0B0C0E]"
                  >
                    {row.clips.map((clip) => {
                      const leftPct = Math.max(0, Math.min(99, (clip.startTime / safeTotal) * 100));
                      const widthPct = Math.max(1.5, Math.min(100 - leftPct, (clip.duration / safeTotal) * 100));
                      const isSelected = selectedClipIds.includes(clip.id);
                      const label =
                        clip.type === 'text'
                          ? clip.name || clip.text.replace(/\s+/g, ' ').trim()
                          : clip.name;
                      return (
                        <div
                          key={clip.id}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          onPointerDown={(e) => handleClipDragStart(e, clip, 'move')}
                          title={`${label} (${clip.startTime.toFixed(1)}s – ${(clip.startTime + clip.duration).toFixed(1)}s)`}
                          className={`absolute top-1 bottom-1 rounded border px-1.5 flex items-center justify-between gap-1 overflow-hidden cursor-grab active:cursor-grabbing group ${
                            row.colorClass
                          } ${isSelected ? 'ring-2 ring-[#E4B872] z-10' : ''}`}
                        >
                          {/* Trim Start Handle */}
                          <div
                            onPointerDown={(e) => handleClipDragStart(e, clip, 'trim_start')}
                            className="w-1.5 h-full -ml-1.5 cursor-ew-resize hover:bg-white/40 shrink-0"
                          />
                          <span className="text-[10px] font-medium truncate flex-1 pointer-events-none">
                            {label}
                          </span>
                          <span className="text-[9px] font-mono-tabular opacity-75 shrink-0 pointer-events-none">
                            {clip.duration.toFixed(1)}s
                          </span>
                          {/* Trim End Handle */}
                          <div
                            onPointerDown={(e) => handleClipDragStart(e, clip, 'trim_end')}
                            className="w-1.5 h-full -mr-1.5 cursor-ew-resize hover:bg-white/40 shrink-0"
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}

                {/* Playhead Line */}
                <div
                  style={{ left: `${playheadPercent}%` }}
                  className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_6px_rgba(255,255,255,0.8)] z-30"
                />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
