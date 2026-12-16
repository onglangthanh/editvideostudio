import React, { useMemo } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Cloud,
  Copy,
  Eye,
  EyeOff,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Lock,
  Music,
  PanelBottomClose,
  PanelBottomOpen,
  Shapes,
  Sparkles,
  Trash2,
  Type,
  Unlock,
} from 'lucide-react';
import {
  MediaAsset,
  TimelineClip,
  TimelineTrack,
} from '../../types/studio';
import { formatTimecode } from '../../utils/timecode';

interface LayersDrawerProps {
  tracks: TimelineTrack[];
  clips: TimelineClip[];
  media: MediaAsset[];
  selectedClipIds: string[];
  playheadTime: number;
  isTimelineCollapsed?: boolean;
  onToggleTimelineCollapsed?: () => void;
  onSelectClip: (clipId: string) => void;
  onSeekPlayhead: (time: number) => void;
  onToggleTrackVisible: (trackId: string) => void;
  onToggleClipLock: (clip: TimelineClip) => void;
  onDuplicateClip: (clipId: string) => void;
  onDeleteClip: (clipId: string) => void;
  onMoveClipOrder?: (clip: TimelineClip, dir: 'up' | 'down') => void;
  onOpenOverlayInsert?: () => void;
  onOpenOverlayLocalDevice?: () => void;
  onOpenOverlayDrive?: () => void;
}

const TRACK_Z_ORDER: Record<string, number> = {
  track_text: 0,
  track_subtitle: 1,
  track_overlay: 2,
  track_overlay_fx: 3,
  track_effects: 4,
  track_video: 5,
  track_sound: 6,
  track_audio: 7,
};

function getClipKindIcon(clip: TimelineClip) {
  if (clip.type === 'text') return <Type className="w-3.5 h-3.5 text-[#FBBF24]" />;
  if (clip.type === 'overlay') {
    return clip.shapeConfig ? (
      <Shapes className="w-3.5 h-3.5 text-[#38BDF8]" />
    ) : (
      <ImageIcon className="w-3.5 h-3.5 text-[#38BDF8]" />
    );
  }
  if (clip.type === 'adjustment') {
    return <Sparkles className="w-3.5 h-3.5 text-[#C084FC]" />;
  }
  if (clip.type === 'audio') return <Music className="w-3.5 h-3.5 text-[#34D399]" />;
  return <Film className="w-3.5 h-3.5 text-[#D4A359]" />;
}

export const LayersDrawer: React.FC<LayersDrawerProps> = ({
  tracks,
  clips,
  media,
  selectedClipIds,
  playheadTime,
  isTimelineCollapsed = false,
  onToggleTimelineCollapsed,
  onSelectClip,
  onSeekPlayhead,
  onToggleTrackVisible,
  onToggleClipLock,
  onDuplicateClip,
  onDeleteClip,
  onMoveClipOrder,
  onOpenOverlayInsert,
  onOpenOverlayLocalDevice,
  onOpenOverlayDrive,
}) => {
  const trackMap = useMemo(() => new Map(tracks.map((t) => [t.id, t])), [tracks]);
  const mediaMap = useMemo(() => new Map(media.map((m) => [m.id, m])), [media]);

  const orderedClips = useMemo(() => {
    return [...clips].sort((a, b) => {
      const za = TRACK_Z_ORDER[a.trackId] ?? 99;
      const zb = TRACK_Z_ORDER[b.trackId] ?? 99;
      if (za !== zb) return za - zb;
      return a.startTime - b.startTime;
    });
  }, [clips]);

  return (
    <div className="h-full flex flex-col bg-[#14161B] text-[#F5F5F7]">
      <div className="px-3 py-2.5 border-b border-white/[0.08] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
          <span className="text-xs font-semibold truncate">
            Các lớp ({clips.length})
          </span>
        </div>
        {onToggleTimelineCollapsed && (
          <button
            type="button"
            onClick={onToggleTimelineCollapsed}
            title={isTimelineCollapsed ? 'Mở rộng Timeline dưới' : 'Thu gọn Timeline dưới'}
            className="h-7 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-[10.5px] font-medium text-[#D1D5DB] flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {isTimelineCollapsed ? (
              <PanelBottomOpen className="w-3 h-3 text-[#D4A359]" />
            ) : (
              <PanelBottomClose className="w-3 h-3 text-[#9CA3AF]" />
            )}
            <span>{isTimelineCollapsed ? 'Mở Timeline' : 'Thu Timeline'}</span>
          </button>
        )}
      </div>

      {/* Track Visibility Bar */}
      <div className="px-3 py-2 border-b border-white/[0.06] flex flex-wrap gap-1 shrink-0">
        {tracks
          .filter((t) => t.id !== 'track_audio' && t.id !== 'track_sound')
          .map((track) => {
            const visible = track.visible !== false;
            return (
              <button
                key={track.id}
                type="button"
                onClick={() => onToggleTrackVisible(track.id)}
                title={visible ? `Ẩn track ${track.label}` : `Hiện track ${track.label}`}
                className={`h-6 px-2 rounded border text-[10px] font-medium flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap ${
                  visible
                    ? 'bg-white/[0.04] border-white/[0.1] text-[#D1D5DB] hover:text-white'
                    : 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                }`}
              >
                {visible ? <Eye className="w-2.5 h-2.5" /> : <EyeOff className="w-2.5 h-2.5" />}
                <span>{track.label}</span>
              </button>
            );
          })}
      </div>

      {/* Overlay Quick Insert / Open / G-Drive Actions */}
      {(onOpenOverlayInsert || onOpenOverlayLocalDevice || onOpenOverlayDrive) && (
        <div className="px-3 py-2 border-b border-white/[0.06] space-y-1.5 shrink-0">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Thêm lớp Overlay (MP4 · JPG · PNG · MOV · Mẫu Title)
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {onOpenOverlayInsert && (
              <button
                type="button"
                onClick={onOpenOverlayInsert}
                title="Insert: Mở kho mẫu Title, Lower-Third & Motion Title"
                className="h-8 px-1.5 rounded-lg bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[11px] font-semibold text-[#F4DDA8] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <LayoutTemplate className="w-3.5 h-3.5 text-[#D4A359] shrink-0" />
                <span>Insert</span>
              </button>
            )}
            {onOpenOverlayLocalDevice && (
              <button
                type="button"
                onClick={onOpenOverlayLocalDevice}
                title="Open: Lấy MP4, MOV, JPG, PNG trực tiếp từ máy"
                className="h-8 px-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/40 text-[11px] font-semibold text-sky-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <FolderOpen className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span>Open</span>
              </button>
            )}
            {onOpenOverlayDrive && (
              <button
                type="button"
                onClick={onOpenOverlayDrive}
                title="G-Drive: Lấy trực tiếp từ kho Google Drive"
                className="h-8 px-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/40 text-[11px] font-semibold text-emerald-200 flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>G-Drive</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Layer Stack */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1">
        {orderedClips.length === 0 ? (
          <div className="py-10 px-3 text-center text-[11px] text-[#9CA3AF] space-y-1">
            <p className="font-medium text-[#D1D5DB]">Chưa có lớp nào trên Timeline</p>
            <p>Thêm Video, Chữ hoặc Hình khối từ thanh công cụ bên trái.</p>
          </div>
        ) : (
          orderedClips.map((clip) => {
            const track = trackMap.get(clip.trackId);
            const trackHidden = track?.visible === false;
            const isSelected = selectedClipIds.includes(clip.id);
            const isActiveAtPlayhead =
              playheadTime >= clip.startTime - 0.01 &&
              playheadTime < clip.startTime + clip.duration - 0.01;
            const asset = clip.mediaId ? mediaMap.get(clip.mediaId) : undefined;
            const label =
              clip.type === 'text'
                ? clip.text.replace(/\s+/g, ' ').trim() || clip.name
                : clip.name || asset?.name || 'Lớp';

            return (
              <div
                key={clip.id}
                onClick={() => {
                  onSelectClip(clip.id);
                  if (!isActiveAtPlayhead) {
                    onSeekPlayhead(
                      Math.round(
                        (clip.startTime + Math.min(0.2, clip.duration * 0.35)) * 100
                      ) / 100
                    );
                  }
                }}
                className={`group rounded-lg border px-2 py-1.5 flex items-center gap-2 transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#D4A359]/15 border-[#D4A359]/75'
                    : 'bg-[#191C23] hover:bg-[#1F232C] border-white/[0.06]'
                } ${trackHidden ? 'opacity-50' : ''}`}
              >
                <div className="w-6 h-6 rounded bg-black/40 border border-white/[0.06] flex items-center justify-center shrink-0">
                  {getClipKindIcon(clip)}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1.5 min-w-0">
                    {isActiveAtPlayhead && (
                      <span
                        title="Đang hiển thị tại vị trí Playhead"
                        className="w-1.5 h-1.5 rounded-full bg-[#34D399] shrink-0"
                      />
                    )}
                    <span className="text-[11.5px] font-medium text-[#F5F5F7] truncate">
                      {label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono-tabular text-[#9CA3AF]">
                    <span>{track?.label ?? clip.type}</span>
                    <span>·</span>
                    <span>
                      {formatTimecode(clip.startTime)} ({clip.duration.toFixed(1)}s)
                    </span>
                  </div>
                </div>

                <div
                  className="flex items-center gap-0.5 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  {onMoveClipOrder &&
                    (clip.type === 'overlay' || clip.type === 'video') && (
                      <>
                        <button
                          type="button"
                          onClick={() => onMoveClipOrder(clip, 'up')}
                          title="Đưa lên trước"
                          className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveClipOrder(clip, 'down')}
                          title="Đưa xuống dưới"
                          className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </>
                    )}
                  <button
                    type="button"
                    onClick={() => onToggleClipLock(clip)}
                    title={clip.locked ? 'Mở khóa lớp' : 'Khóa lớp'}
                    className={`w-6 h-6 rounded hover:bg-white/10 flex items-center justify-center cursor-pointer ${
                      clip.locked ? 'text-[#D4A359]' : 'text-[#9CA3AF] hover:text-white'
                    }`}
                  >
                    {clip.locked ? (
                      <Lock className="w-3 h-3" />
                    ) : (
                      <Unlock className="w-3 h-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDuplicateClip(clip.id)}
                    title="Nhân đôi lớp"
                    className="w-6 h-6 rounded hover:bg-white/10 text-[#9CA3AF] hover:text-white hidden group-hover:flex items-center justify-center cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteClip(clip.id)}
                    title="Xóa lớp"
                    className="w-6 h-6 rounded hover:bg-rose-500/20 text-[#9CA3AF] hover:text-rose-400 hidden group-hover:flex items-center justify-center cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
