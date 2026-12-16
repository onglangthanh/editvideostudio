import React, { useMemo, useRef, useState } from 'react';
import {
  Award,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Film,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  ListTree,
  Lock,
  Maximize2,
  Minimize2,
  Music,
  Plus,
  Scan,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Type,
  Unlock,
  Upload,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ExtendedTrackKind } from '../types/studio';
import {
  ClipPermissionLevel,
  RhythmConfig,
  TemplateComponent,
  TemplateComponentKind,
  TemplateTrackDefinition,
  resolveComponentPermission,
} from '../types/template';
import { snapTimeToBeatMarkers } from '../template-studio/rhythmEngine';
import { formatTimecode, roundTime } from '../utils/timecode';
import { TemplateBlueprintView } from './TemplateBlueprintView';
import {
  BulkTemplateLockAction,
  FloatingLockMenuPortal,
  TemplateLockQuickMenu,
  computeFloatingMenuPosition,
  getUnlockedPermissionForComponent,
} from './TemplateLockQuickMenu';
import { getTrackImportSpec } from './trackImportHelper';

export type AdminTimelineViewMode = 'overview' | 'detail' | 'blueprint';

interface AdminMultiTrackTimelineProps {
  tracks: TemplateTrackDefinition[];
  components: TemplateComponent[];
  selectedId: string | null;
  playheadTime: number;
  totalDuration: number;
  zoom: number;
  rhythmConfig: RhythmConfig;
  onSetZoom: (z: number) => void;
  onSetPlayheadTime: (t: number) => void;
  onSelectComponent: (id: string | null) => void;
  onInspectComponent?: (id: string) => void;
  onQuickChangePermission?: (compId: string, nextPerm: ClipPermissionLevel) => void;
  onBulkLockAction?: (action: BulkTemplateLockAction) => void;
  onMoveComponent: (id: string, newStartTime: number) => void;
  onResizeComponent: (id: string, newDuration: number) => void;
  onSplitAtPlayhead: () => void;
  onDuplicateSelected: () => void;
  onDeleteSelected: () => void;
  onAddComponent: (
    kind: TemplateComponentKind,
    presetTarget?: 'logo' | 'overlay' | 'sound' | 'music' | 'title_template' | 'subtitle'
  ) => void;
  onToggleTrackFlag: (trackId: string, field: 'locked' | 'visible' | 'muted') => void;
  onImportFileToTrack?: (track: TemplateTrackDefinition, file: File) => void;
  onAddTrack: (kind: ExtendedTrackKind) => void;
  onRemoveTrack: (trackId: string) => void;
  timelineExpanded?: boolean;
  onToggleExpandTimeline?: () => void;
}

function getTrackShortLabel(track: TemplateTrackDefinition): string {
  if (track.id === 'track_subtitle') return 'Phụ đề';
  if (track.id === 'track_text') return 'Tiêu đề';
  if (track.id === 'track_overlay') return 'Logo';
  if (track.id === 'track_overlay_fx') return 'Overlay';
  if (track.id === 'track_video') return 'Video';
  if (track.id === 'track_sound') return 'Sound';
  if (track.id === 'track_audio') return 'Music';
  switch (track.kind) {
    case 'effects':
      return 'Adjustment';
    case 'text':
      return track.label || 'Tiêu đề';
    case 'overlay':
      return track.label || 'Overlay';
    case 'video':
    case 'image':
      return track.label || 'Video';
    case 'audio':
      return track.label || 'Sound';
    case 'music':
      return track.label || 'Music';
    default:
      return track.label;
  }
}

function getTimelineClipLabel(
  comp: TemplateComponent,
  track: TemplateTrackDefinition | undefined,
  videoOrderMap: Map<string, number>
): string {
  if (comp.trackId === 'track_subtitle') {
    return comp.name || 'Phụ đề';
  }
  if (comp.kind === 'text' || track?.kind === 'text' || comp.trackId === 'track_text') {
    if (comp.textConfig?.textRole === 'brand_info' || comp.textConfig?.lowerThird) {
      return comp.name || 'Mẫu Title';
    }
    return comp.name || 'Văn bản';
  }
  if (
    comp.kind === 'video_slot' ||
    comp.kind === 'image_slot' ||
    comp.kind === 'intro' ||
    comp.kind === 'outro' ||
    track?.kind === 'video' ||
    track?.kind === 'image'
  ) {
    return `Video ${videoOrderMap.get(comp.id) ?? 1}`;
  }
  if (comp.trackId === 'track_overlay' || comp.overlayConfig?.isBrandLogo) {
    return 'PNG';
  }
  if (comp.trackId === 'track_overlay_fx' || comp.kind === 'overlay' || track?.kind === 'overlay') {
    return 'MOV';
  }
  if (comp.trackId === 'track_sound' || comp.audioConfig?.audioRole === 'sfx') {
    const hasFile = Boolean(
      comp.brandAssetId ||
        comp.mediaAssetId ||
        comp.audioConfig?.brandAssetId ||
        comp.audioConfig?.mediaId
    );
    return hasFile ? 'SFX' : 'Sound';
  }
  if (
    comp.trackId === 'track_audio' ||
    comp.kind === 'audio' ||
    track?.kind === 'music' ||
    track?.kind === 'audio'
  ) {
    return 'Mp3/Wav';
  }
  if (comp.kind === 'effect' || track?.kind === 'effects') {
    const parts: string[] = [];
    if ((comp.gaussianBlur ?? 0) > 0) parts.push(`Blur ${Math.round(comp.gaussianBlur!)}px`);
    if (comp.lut?.enabled && comp.lut.lutId) parts.push('LUT');
    if (comp.effect && comp.effect.preset !== 'none') parts.push(comp.effect.preset);
    return parts.length > 0 ? `Adjustment · ${parts.join(' + ')}` : comp.name || 'Adjustment';
  }
  return comp.name;
}

function getTrackColorClasses(
  kind: ExtendedTrackKind,
  isSelected: boolean,
  isLocked: boolean,
  trackId?: string
): string {
  if (isLocked) {
    return isSelected
      ? 'bg-[#EAB308]/55 border-[#FEF08A] text-[#FEFCE8] ring-1 ring-white/90'
      : 'bg-[#CA8A04]/45 border-[#FACC15]/85 text-[#FEF08A] hover:border-[#FEF08A]';
  }
  const selectedRing = isSelected ? 'ring-2 ring-white/90 border-white shadow-sm' : '';
  if (trackId === 'track_overlay_fx') {
    return `bg-[#2B1E2E] border-purple-400/45 text-purple-100 hover:border-purple-300/75 ${selectedRing}`;
  }
  if (trackId === 'track_sound') {
    return `bg-[#122A2F] border-teal-500/50 text-teal-100 hover:border-teal-400/70 ${selectedRing}`;
  }
  switch (kind) {
    case 'video':
    case 'image':
      return `bg-[#1D2532] border-[#334155] text-[#E5E7EB] hover:border-sky-400/60 ${selectedRing}`;
    case 'text':
      return `bg-[#1C2836] border-[#2D4764] text-[#E0F2FE] hover:border-sky-400/60 ${selectedRing}`;
    case 'overlay':
      return `bg-[#1F2735] border-[#3B4C66] text-[#E2E8F0] hover:border-sky-400/60 ${selectedRing}`;
    case 'audio':
    case 'music':
      return `bg-[#172822] border-[#264F3F] text-[#D1FAE5] hover:border-emerald-400/60 ${selectedRing}`;
    case 'effects':
    default:
      return `bg-[#251E32] border-[#443563] text-[#EDE9FE] hover:border-violet-400/60 ${selectedRing}`;
  }
}

function getOverviewBlockColor(
  kind: ExtendedTrackKind,
  isSelected: boolean,
  isLocked: boolean,
  trackId?: string
): string {
  if (isLocked) {
    return isSelected
      ? 'bg-[#EAB308] border-white text-[#0B0C0E] ring-1 ring-white'
      : 'bg-[#CA8A04]/85 border-[#FDE047] text-[#FEFCE8]';
  }
  const selectedRing = isSelected ? 'ring-2 ring-white border-white' : '';
  if (trackId === 'track_overlay_fx') {
    return `bg-[#462943] border-purple-400/50 text-purple-100 ${selectedRing}`;
  }
  if (trackId === 'track_sound') {
    return `bg-[#153D43] border-teal-400/50 text-teal-100 ${selectedRing}`;
  }
  switch (kind) {
    case 'video':
    case 'image':
      return `bg-[#253247] border-[#475569] text-[#F5F5F7] ${selectedRing}`;
    case 'text':
      return `bg-[#1E3A5F] border-sky-400/50 text-sky-100 ${selectedRing}`;
    case 'overlay':
      return `bg-[#273549] border-sky-400/50 text-slate-100 ${selectedRing}`;
    case 'audio':
    case 'music':
      return `bg-[#183C2E] border-emerald-500/50 text-emerald-100 ${selectedRing}`;
    default:
      return `bg-[#31254A] border-violet-400/50 text-violet-100 ${selectedRing}`;
  }
}

export const AdminMultiTrackTimeline: React.FC<AdminMultiTrackTimelineProps> = ({
  tracks,
  components,
  selectedId,
  playheadTime,
  totalDuration,
  zoom,
  rhythmConfig,
  onSetZoom,
  onSetPlayheadTime,
  onSelectComponent,
  onInspectComponent,
  onQuickChangePermission,
  onBulkLockAction,
  onMoveComponent,
  onResizeComponent,
  onSplitAtPlayhead,
  onDuplicateSelected,
  onDeleteSelected,
  onAddComponent,
  onToggleTrackFlag,
  onImportFileToTrack,
  onAddTrack,
  onRemoveTrack,
  timelineExpanded = false,
  onToggleExpandTimeline,
}) => {
  const [viewMode, setViewMode] = useState<AdminTimelineViewMode>('detail');
  const [expandedMobileTrackId, setExpandedMobileTrackId] = useState<string | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [floatingClipId, setFloatingClipId] = useState<string | null>(null);
  const [floatingClipPos, setFloatingClipPos] = useState<{
    top: number;
    left: number;
    placement: 'above' | 'below';
  }>({ top: 0, left: 0, placement: 'above' });

  const selectedComponent = useMemo(
    () => components.find((c) => c.id === selectedId) ?? null,
    [components, selectedId]
  );

  const floatingClipComponent = useMemo(
    () =>
      floatingClipId && floatingClipId === selectedId
        ? components.find((c) => c.id === floatingClipId) ?? null
        : null,
    [components, floatingClipId, selectedId]
  );

  const videoOrderMap = useMemo(() => {
    const videoTrackIds = new Set(
      tracks.filter((t) => t.kind === 'video' || t.kind === 'image').map((t) => t.id)
    );
    const ordered = components
      .filter(
        (c) =>
          c.kind === 'video_slot' ||
          c.kind === 'image_slot' ||
          c.kind === 'intro' ||
          c.kind === 'outro' ||
          videoTrackIds.has(c.trackId)
      )
      .sort((a, b) => a.startTime - b.startTime || a.layerOrder - b.layerOrder);
    const map = new Map<string, number>();
    ordered.forEach((c, i) => map.set(c.id, i + 1));
    return map;
  }, [components, tracks]);

  const headerScrollRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const trackImportInputRef = useRef<HTMLInputElement>(null);
  const pendingImportTrackRef = useRef<TemplateTrackDefinition | null>(null);
  const floatingAnchorElRef = useRef<HTMLElement | null>(null);
  const floatingMenuRef = useRef<HTMLDivElement>(null);
  const clipDragMovedRef = useRef(false);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  const triggerTrackImport = (track: TemplateTrackDefinition) => {
    if (!onImportFileToTrack) return;
    pendingImportTrackRef.current = track;
    const spec = getTrackImportSpec(track);
    const input = trackImportInputRef.current;
    if (!input) return;
    input.accept = spec.accept;
    input.value = '';
    input.click();
  };
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    compId: string;
    startX: number;
    origStart: number;
    origDur: number;
  } | null>(null);

  const sortedTracks = useMemo(
    () => [...tracks].sort((a, b) => b.order - a.order),
    [tracks]
  );

  const timelineSeconds = Math.max(12, Math.ceil(totalDuration + 2));
  const trackWidthPx = Math.max(320, Math.round(timelineSeconds * zoom));

  const handleFitZoom = () => {
    const availW = scrollRef.current?.clientWidth || 720;
    const fitted = Math.floor(Math.max(10, Math.min(90, (availW - 20) / timelineSeconds)));
    onSetZoom(fitted);
  };

  const rulerTicks = useMemo(() => {
    const step = zoom >= 64 ? 1 : zoom >= 34 ? 2 : 5;
    const ticks: number[] = [];
    for (let t = 0; t <= timelineSeconds; t += step) {
      ticks.push(t);
    }
    return ticks;
  }, [timelineSeconds, zoom]);

  const rulerScrubbingRef = useRef(false);

  const handleRulerPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    rulerScrubbingRef.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left);
    const t = roundTime(x / zoom);
    onSetPlayheadTime(t);
  };

  const handleRulerPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rulerScrubbingRef.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, e.clientX - rect.left);
    const t = roundTime(x / zoom);
    onSetPlayheadTime(t);
  };

  const handleRulerPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!rulerScrubbingRef.current) return;
    rulerScrubbingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleClipPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    comp: TemplateComponent,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();

    // Touch conflict prevention: first tap selects without trapping horizontal scroll;
    // drag moves only if already selected (or when grabbing the dedicated resize handle).
    if (e.pointerType === 'touch' && mode === 'move' && selectedId !== comp.id) {
      onSelectComponent(comp.id);
      return;
    }

    onSelectComponent(comp.id);
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragStateRef.current = {
      mode,
      compId: comp.id,
      startX: e.clientX,
      origStart: comp.startTime,
      origDur: comp.duration,
    };
    clipDragMovedRef.current = false;
  };

  const handleClipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    if (Math.abs(e.clientX - drag.startX) > 4) {
      clipDragMovedRef.current = true;
      setFloatingClipId(null);
    }
    const dxSec = (e.clientX - drag.startX) / zoom;
    if (drag.mode === 'move') {
      let nextStart = Math.max(0, roundTime(drag.origStart + dxSec));
      if (rhythmConfig.beatSyncEnabled && rhythmConfig.beatMarkers.length > 0) {
        const snapped = snapTimeToBeatMarkers(nextStart, rhythmConfig.beatMarkers, 0.2);
        if (snapped.didSnap) nextStart = snapped.snappedTime;
      }
      onMoveComponent(drag.compId, nextStart);
    } else {
      let nextDur = Math.max(0.4, roundTime(drag.origDur + dxSec));
      if (rhythmConfig.beatSyncEnabled && rhythmConfig.beatMarkers.length > 0) {
        const endTarget = drag.origStart + nextDur;
        const snapped = snapTimeToBeatMarkers(endTarget, rhythmConfig.beatMarkers, 0.2);
        if (snapped.didSnap && snapped.snappedTime > drag.origStart + 0.4) {
          nextDur = roundTime(snapped.snappedTime - drag.origStart);
        }
      }
      onResizeComponent(drag.compId, nextDur);
    }
  };

  const handleClipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current) return;
    dragStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const openFloatingMenuAboveElement = (compId: string, el: HTMLElement) => {
    floatingAnchorElRef.current = el;
    const rect = el.getBoundingClientRect();
    setFloatingClipPos(computeFloatingMenuPosition(rect, 92, 48));
    setFloatingClipId(compId);
  };

  React.useEffect(() => {
    if (!floatingClipId) return;
    const syncPosition = () => {
      const el = floatingAnchorElRef.current;
      if (!el || !el.isConnected) {
        setFloatingClipId(null);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        setFloatingClipId(null);
        return;
      }
      setFloatingClipPos(computeFloatingMenuPosition(rect, 92, 48));
    };
    window.addEventListener('resize', syncPosition);
    window.addEventListener('scroll', syncPosition, true);
    return () => {
      window.removeEventListener('resize', syncPosition);
      window.removeEventListener('scroll', syncPosition, true);
    };
  }, [floatingClipId]);

  // Two-finger pinch-to-zoom on Android touch screens
  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartRef.current = { dist: Math.hypot(dx, dy), zoom };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchStartRef.current.dist > 10) {
        const scale = dist / pinchStartRef.current.dist;
        const nextZoom = Math.round(
          Math.max(10, Math.min(120, pinchStartRef.current.zoom * scale))
        );
        onSetZoom(nextZoom);
      }
    }
  };

  const handleTouchEnd = () => {
    if (pinchStartRef.current) {
      pinchStartRef.current = null;
    }
  };

  return (
    <div className="flex flex-col h-full bg-[#111317] border-t border-white/10 select-none overflow-hidden relative">
      <input
        ref={trackImportInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          const targetTrack = pendingImportTrackRef.current;
          pendingImportTrackRef.current = null;
          if (file && targetTrack && onImportFileToTrack) {
            onImportFileToTrack(targetTrack, file);
          }
        }}
      />
      {/* Compact Single-Row Timeline Toolbar */}
      <div className="px-2 sm:px-3 py-1 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-1.5 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {/* 3-Mode View Switcher */}
          <div className="flex items-center p-0.5 rounded-lg bg-[#0B0C0E] border border-white/10 shrink-0">
            {(
              [
                { id: 'overview', label: 'Tổng quan', icon: LayoutGrid },
                { id: 'detail', label: 'Chi tiết', icon: Layers },
                { id: 'blueprint', label: 'Blueprint', icon: ListTree },
              ] as const
            ).map((mode) => {
              const Icon = mode.icon;
              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => {
                    setFloatingClipId(null);
                    setViewMode(mode.id);
                  }}
                  className={`min-h-[36px] sm:min-h-[32px] px-2 sm:px-2.5 py-1 rounded-md text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                    viewMode === mode.id
                      ? 'bg-[#D4A359] text-[#0B0C0E]'
                      : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          {/* Add Layer Popover Trigger */}
          <div className="relative shrink-0">
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              className={`min-h-[36px] sm:min-h-[32px] px-2.5 py-1 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap transition-colors ${
                addMenuOpen
                  ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                  : 'bg-[#1B1E25] hover:bg-[#252A34] border-[#D4A359]/35 text-[#E8C587]'
              }`}
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>Thêm lớp</span>
              <ChevronDown className="w-3 h-3 shrink-0" />
            </button>

            {addMenuOpen && (
              <>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setAddMenuOpen(false)}
                />
                <div className="absolute left-0 top-full mt-1.5 z-50 w-60 rounded-xl bg-[#181B22] border border-white/12 shadow-2xl p-1.5 space-y-0.5">
                  {(
                    [
                      { kind: 'video_slot', label: '+ Video Slot (Thay thế)', icon: Film, iconCls: 'text-[#D4A359]' },
                      { kind: 'image_slot', label: '+ Ảnh Slot (Thay thế)', icon: ImageIcon, iconCls: 'text-emerald-300' },
                      { kind: 'text', label: '+ Tiêu đề (Text)', icon: Type, iconCls: 'text-sky-300' },
                      { kind: 'text', presetTarget: 'title_template', label: '+ Mẫu Title / Mark', icon: Award, iconCls: 'text-[#D4A359]' },
                      { kind: 'text', presetTarget: 'subtitle', label: '+ Phụ đề (Subtitle)', icon: Type, iconCls: 'text-amber-300' },
                      { kind: 'overlay', presetTarget: 'logo', label: '+ Logo thương hiệu', icon: Award, iconCls: 'text-[#D4A359]' },
                      { kind: 'overlay', presetTarget: 'overlay', label: '+ Lớp Overlay', icon: Layers, iconCls: 'text-amber-300' },
                      { kind: 'audio', presetTarget: 'sound', label: '+ Âm thanh (Sound)', icon: Volume2, iconCls: 'text-teal-300' },
                      { kind: 'audio', presetTarget: 'music', label: '+ Nhạc nền (Music)', icon: Music, iconCls: 'text-emerald-300' },
                      { kind: 'effect', label: '+ Adjustment Layer (Blur / LUT)', icon: Sparkles, iconCls: 'text-violet-300' },
                    ] as Array<{
                      kind: TemplateComponentKind;
                      presetTarget?: 'logo' | 'overlay' | 'sound' | 'music' | 'title_template' | 'subtitle';
                      label: string;
                      icon: React.ComponentType<{ className?: string }>;
                      iconCls: string;
                    }>
                  ).map((item) => {
                    const ItemIcon = item.icon;
                    return (
                      <button
                        key={`${item.kind}_${item.presetTarget ?? 'default'}`}
                        type="button"
                        onClick={() => {
                          onAddComponent(item.kind, item.presetTarget);
                          setAddMenuOpen(false);
                        }}
                        className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg hover:bg-white/10 text-left text-[11px] font-medium text-[#E5E7EB] flex items-center gap-2 cursor-pointer whitespace-nowrap"
                      >
                        <ItemIcon className={`w-3.5 h-3.5 shrink-0 ${item.iconCls}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Selected Clip Actions + Zoom + Expand */}
        <div className="flex items-center gap-1 overflow-x-auto ml-auto">
          {selectedId && onInspectComponent && (
            <button
              type="button"
              onClick={() => onInspectComponent(selectedId)}
              className="lg:hidden min-h-[36px] px-2.5 py-1 rounded-lg bg-[#D4A359]/20 border border-[#D4A359]/50 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Sửa lớp</span>
            </button>
          )}

          <TemplateLockQuickMenu
            component={selectedComponent}
            allComponents={components}
            onChangePermission={onQuickChangePermission}
            onBulkLockAction={onBulkLockAction}
          />

          <button
            type="button"
            disabled={!selectedId}
            onClick={onSplitAtPlayhead}
            title="Cắt layer tại vị trí đầu đọc"
            aria-label="Cắt layer tại Playhead"
            className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Scissors className="w-3.5 h-3.5" />
            <span className="hidden xl:inline">Cắt</span>
          </button>
          <button
            type="button"
            disabled={!selectedId}
            onClick={onDuplicateSelected}
            title="Nhân bản layer"
            aria-label="Nhân bản layer"
            className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-35 border border-white/10 text-[11px] text-[#E5E7EB] flex items-center justify-center cursor-pointer shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={!selectedId}
            onClick={onDeleteSelected}
            title="Xóa layer đang chọn"
            aria-label="Xóa layer đang chọn"
            className="min-h-[36px] min-w-[36px] sm:min-h-[32px] sm:min-w-[32px] px-2 py-1 rounded-lg bg-[#1B1E25] hover:bg-red-500/20 disabled:opacity-35 border border-white/10 text-[11px] text-[#E5E7EB] hover:text-red-300 flex items-center justify-center cursor-pointer shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>

          {viewMode === 'detail' && (
            <div className="flex items-center gap-0.5 border-l border-white/10 pl-1.5 ml-0.5 shrink-0">
              <button
                type="button"
                onClick={handleFitZoom}
                title="Thu vừa toàn bộ Timeline vào màn hình"
                aria-label="Vừa khung timeline"
                className="min-h-[36px] sm:min-h-[32px] px-2 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] text-[#D1D5DB] hover:text-[#F5F5F7] flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Scan className="w-3.5 h-3.5 text-[#D4A359]" />
                <span className="hidden sm:inline">Vừa khung</span>
              </button>
              <button
                type="button"
                onClick={() => onSetZoom(Math.max(10, zoom - 8))}
                className="hidden sm:flex min-w-[28px] min-h-[28px] items-center justify-center text-[#9CA3AF] hover:text-[#F5F5F7] cursor-pointer"
                aria-label="Thu nhỏ timeline"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <input
                type="range"
                min={10}
                max={120}
                value={zoom}
                onChange={(e) => onSetZoom(Number(e.target.value))}
                className="hidden md:block studio-slider w-14"
                aria-label="Phóng to timeline"
              />
              <button
                type="button"
                onClick={() => onSetZoom(Math.min(120, zoom + 8))}
                className="hidden sm:flex min-w-[28px] min-h-[28px] items-center justify-center text-[#9CA3AF] hover:text-[#F5F5F7] cursor-pointer"
                aria-label="Phóng to timeline"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {onToggleExpandTimeline && (
            <button
              type="button"
              onClick={onToggleExpandTimeline}
              title={
                timelineExpanded
                  ? 'Hiện lại khung Xem trước video'
                  : 'Mở rộng toàn bộ không gian Timeline / Tổng quan'
              }
              aria-label={timelineExpanded ? 'Thu gọn Timeline' : 'Mở rộng Timeline'}
              className={`min-h-[36px] sm:min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                timelineExpanded
                  ? 'bg-[#D4A359] text-[#0B0C0E] border-[#D4A359]'
                  : 'bg-[#1B1E25] hover:bg-[#252A34] border-white/10 text-[#E5E7EB]'
              }`}
            >
              {timelineExpanded ? (
                <>
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Hiện Preview</span>
                </>
              ) : (
                <>
                  <Maximize2 className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span className="hidden sm:inline">Mở rộng</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Mode 3: Template Blueprint */}
      {viewMode === 'blueprint' && (
        <div className="flex-1 min-h-0 overflow-hidden">
          <TemplateBlueprintView
            components={components}
            selectedId={selectedId}
            playheadTime={playheadTime}
            onSelectAndInspect={(compId, startTime) => {
              onSetPlayheadTime(roundTime(startTime));
              onSelectComponent(compId);
              onInspectComponent?.(compId);
            }}
            onQuickChangePermission={onQuickChangePermission}
          />
        </div>
      )}

      {/* Mode 1: Overview Timeline (Fit-to-screen bird's-eye structure map) */}
      {viewMode === 'overview' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-3 bg-[#0B0C0E] space-y-2">
          <div className="flex items-center justify-between gap-2 text-[11px] text-[#9CA3AF]">
            <span>
              Toàn cảnh cấu trúc · {sortedTracks.length} track · {components.length} lớp ·{' '}
              <span className="font-mono-tabular text-[#E5E7EB]">
                {formatTimecode(totalDuration, false)}
              </span>
            </span>
            <span className="hidden sm:inline">Chạm khối để nhảy playhead & sửa</span>
          </div>

          {/* Clickable Full-Width Overview Scrubber with Proportional Time Ruler */}
          <div
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const labelOffset = 72;
              const usableW = Math.max(1, rect.width - labelOffset);
              const ratio = Math.max(
                0,
                Math.min(1, (e.clientX - rect.left - labelOffset) / usableW)
              );
              onSetPlayheadTime(roundTime(ratio * Math.max(1, totalDuration)));
            }}
            className="relative rounded-xl border border-white/10 bg-[#14161B] p-2 space-y-1.5 cursor-pointer"
          >
            {/* Overview Time Axis */}
            <div className="flex items-center gap-2 pb-1 border-b border-white/8 text-[10px] font-mono-tabular text-[#9CA3AF]">
              <span className="w-16 sm:w-24 shrink-0">TRACK</span>
              <div className="flex-1 flex items-center justify-between">
                <span>0s</span>
                <span>{(totalDuration * 0.25).toFixed(1)}s</span>
                <span>{(totalDuration * 0.5).toFixed(1)}s</span>
                <span>{(totalDuration * 0.75).toFixed(1)}s</span>
                <span>{totalDuration.toFixed(1)}s</span>
              </div>
            </div>

            {sortedTracks.map((tr) => {
              const laneComps = components
                .filter(
                  (c) =>
                    c.trackId === tr.id ||
                    (tr.id === 'track_audio' &&
                      !tracks.some((t) => t.id === c.trackId) &&
                      c.kind === 'audio')
                )
                .sort((a, b) => a.startTime - b.startTime);
              const safeTotal = Math.max(1, totalDuration);

              return (
                <div key={tr.id} className="flex items-center gap-2">
                  <span className="w-16 sm:w-24 text-[10px] font-medium text-[#9CA3AF] truncate shrink-0">
                    {getTrackShortLabel(tr)}
                  </span>
                  <div className="flex-1 h-8 rounded-md bg-[#0B0C0E] border border-white/5 relative overflow-hidden">
                    {laneComps.map((comp) => {
                      const leftPct = (comp.startTime / safeTotal) * 100;
                      const widthPct = Math.max(3, (comp.duration / safeTotal) * 100);
                      const isSel = selectedId === comp.id;
                      const perm = resolveComponentPermission(comp);
                      const isLocked = perm === 'locked' || perm === 'admin_only' || tr.locked;
                      const displayLabel = getTimelineClipLabel(comp, tr, videoOrderMap);
                      return (
                        <button
                          key={comp.id}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectComponent(comp.id);
                            onSetPlayheadTime(roundTime(comp.startTime));
                            if (onQuickChangePermission) {
                              openFloatingMenuAboveElement(comp.id, e.currentTarget);
                            }
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setFloatingClipId(null);
                            onInspectComponent?.(comp.id);
                          }}
                          style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                          title={`${displayLabel} (${comp.startTime.toFixed(1)}s – ${(comp.startTime + comp.duration).toFixed(1)}s)`}
                          className={`absolute top-0.5 bottom-0.5 rounded border px-1.5 text-[10px] font-medium truncate text-left cursor-pointer flex items-center justify-between gap-1 ${getOverviewBlockColor(
                            tr.kind,
                            isSel,
                            isLocked,
                            tr.id
                          )}`}
                        >
                          {widthPct >= 10 ? (
                            <>
                              <span className="truncate">{displayLabel}</span>
                              {widthPct >= 18 && (
                                <span className="font-mono-tabular text-[9px] opacity-80 shrink-0">
                                  {comp.duration.toFixed(1)}s
                                </span>
                              )}
                            </>
                          ) : (
                            <span className="font-mono-tabular text-[9px] truncate">
                              {comp.duration.toFixed(0)}s
                            </span>
                          )}
                        </button>
                      );
                    })}

                    {/* Playhead indicator */}
                    <div
                      style={{
                        left: `${Math.min(100, (playheadTime / safeTotal) * 100)}%`,
                      }}
                      className="absolute top-0 bottom-0 w-0.5 bg-[#D4A359] pointer-events-none"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Mode 2: Detailed Multi-Track Timeline */}
      {viewMode === 'detail' && (
        <div className="flex-1 min-h-0 flex overflow-hidden">
          {/* Left Track Header Column (Compact on mobile so lanes get >75% width) */}
          <div
            ref={headerScrollRef}
            onScroll={(e) => {
              if (scrollRef.current && Math.abs(scrollRef.current.scrollTop - e.currentTarget.scrollTop) > 1) {
                scrollRef.current.scrollTop = e.currentTarget.scrollTop;
              }
            }}
            className="w-[104px] sm:w-44 md:w-48 shrink-0 border-r border-white/10 bg-[#14161B] flex flex-col overflow-y-auto"
          >
            <div className="h-6 border-b border-white/10 px-1.5 sm:px-2 flex items-center justify-between text-[10px] font-mono-tabular text-[#9CA3AF] shrink-0 sticky top-0 z-10 bg-[#14161B]">
              <span className="truncate">TRACKS</span>
              <button
                type="button"
                onClick={() => onAddTrack('overlay')}
                title="Thêm Track lớp phủ mới"
                className="text-[#D4A359] hover:text-[#E8C587] flex items-center gap-0.5 cursor-pointer shrink-0"
              >
                <Plus className="w-3 h-3" />
                <span className="hidden sm:inline">Track</span>
              </button>
            </div>

            {sortedTracks.map((tr) => {
              const isCore = [
                'track_effects',
                'track_text',
                'track_overlay',
                'track_overlay_fx',
                'track_video',
                'track_sound',
                'track_audio',
              ].includes(tr.id);
              const isMobileExpanded = expandedMobileTrackId === tr.id;
              const importSpec = getTrackImportSpec(tr);
              return (
                <div
                  key={tr.id}
                  className="min-h-10 border-b border-white/8 px-1.5 sm:px-2 py-0.5 flex flex-col justify-center shrink-0"
                >
                  <div className="flex items-center justify-between gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedMobileTrackId((prev) => (prev === tr.id ? null : tr.id))
                      }
                      className="sm:pointer-events-none text-left min-w-0 flex-1 cursor-pointer sm:cursor-default py-1"
                      title={tr.label}
                    >
                      <span className="sm:hidden text-[10px] font-medium text-[#E5E7EB] truncate block">
                        {getTrackShortLabel(tr)}
                      </span>
                      <span className="hidden sm:block text-[11px] font-medium text-[#E5E7EB] truncate">
                        {tr.label}
                      </span>
                    </button>

                    {/* Desktop/tablet inline track flags + Import icon */}
                    <div className="hidden sm:flex items-center gap-0.5 shrink-0">
                      {onImportFileToTrack && (
                        <button
                          type="button"
                          onClick={() => triggerTrackImport(tr)}
                          title={`Import ${importSpec.formatLabel}`}
                          aria-label={`Import tệp vào ${tr.label}`}
                          className="p-1 rounded hover:bg-[#D4A359]/20 text-[#D4A359] hover:text-[#FDE68A] cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onToggleTrackFlag(tr.id, 'visible')}
                        title={tr.visible ? 'Ẩn track' : 'Hiện track'}
                        className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                          tr.visible ? 'text-[#9CA3AF]' : 'text-red-400'
                        }`}
                      >
                        {tr.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleTrackFlag(tr.id, 'muted')}
                        title={tr.muted ? 'Bật tiếng track' : 'Tắt tiếng track'}
                        className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                          tr.muted ? 'text-amber-400' : 'text-[#9CA3AF]'
                        }`}
                      >
                        {tr.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onToggleTrackFlag(tr.id, 'locked')}
                        title={tr.locked ? 'Mở khóa track' : 'Khóa track'}
                        className={`p-1 rounded hover:bg-white/10 cursor-pointer ${
                          tr.locked ? 'text-[#D4A359]' : 'text-[#9CA3AF]'
                        }`}
                      >
                        {tr.locked ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
                      </button>
                      {!isCore && (
                        <button
                          type="button"
                          onClick={() => onRemoveTrack(tr.id)}
                          title="Xóa track tùy biến"
                          className="p-1 rounded hover:bg-red-500/20 text-[#9CA3AF] hover:text-red-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>

                    {/* Mobile Import icon + compact status dot */}
                    <div className="flex sm:hidden items-center gap-1 shrink-0">
                      {onImportFileToTrack && (
                        <button
                          type="button"
                          onClick={() => triggerTrackImport(tr)}
                          title={`Import ${importSpec.formatLabel}`}
                          aria-label={`Import tệp vào ${getTrackShortLabel(tr)}`}
                          className="w-6 h-6 rounded bg-[#1B1E25] border border-[#D4A359]/35 text-[#D4A359] flex items-center justify-center cursor-pointer"
                        >
                          <Upload className="w-3 h-3" />
                        </button>
                      )}
                      {tr.muted && <VolumeX className="w-3 h-3 text-amber-400" />}
                      {tr.locked && <Lock className="w-3 h-3 text-[#D4A359]" />}
                      {!tr.visible && <EyeOff className="w-3 h-3 text-red-400" />}
                    </div>
                  </div>

                  {/* Mobile expandable quick flags */}
                  {isMobileExpanded && (
                    <div className="flex sm:hidden items-center gap-1 pt-1">
                      <button
                        type="button"
                        aria-label={tr.visible ? 'Ẩn track' : 'Hiện track'}
                        onClick={() => onToggleTrackFlag(tr.id, 'visible')}
                        className="min-w-[24px] min-h-[26px] px-1 rounded bg-[#0B0C0E] text-[#9CA3AF] flex items-center justify-center"
                      >
                        {tr.visible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3 text-red-400" />}
                      </button>
                      <button
                        type="button"
                        aria-label={tr.muted ? 'Bật tiếng track' : 'Tắt tiếng track'}
                        onClick={() => onToggleTrackFlag(tr.id, 'muted')}
                        className="min-w-[24px] min-h-[26px] px-1 rounded bg-[#0B0C0E] text-[#9CA3AF] flex items-center justify-center"
                      >
                        {tr.muted ? <VolumeX className="w-3 h-3 text-amber-400" /> : <Volume2 className="w-3 h-3" />}
                      </button>
                      <button
                        type="button"
                        aria-label={tr.locked ? 'Mở khóa track' : 'Khóa track'}
                        onClick={() => onToggleTrackFlag(tr.id, 'locked')}
                        className="min-w-[24px] min-h-[26px] px-1 rounded bg-[#0B0C0E] text-[#9CA3AF] flex items-center justify-center"
                      >
                        {tr.locked ? <Lock className="w-3 h-3 text-[#D4A359]" /> : <Unlock className="w-3 h-3" />}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right Scrollable Timeline Canvas (with Pinch-to-Zoom) */}
          <div
            ref={scrollRef}
            onScroll={(e) => {
              if (headerScrollRef.current && Math.abs(headerScrollRef.current.scrollTop - e.currentTarget.scrollTop) > 1) {
                headerScrollRef.current.scrollTop = e.currentTarget.scrollTop;
              }
            }}
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
            className="flex-1 min-w-0 overflow-auto relative bg-[#0B0C0E]"
            onClick={() => onSelectComponent(null)}
          >
            <div style={{ width: `${trackWidthPx}px` }} className="relative min-h-full">
              {/* Time Ruler */}
              <div
                onPointerDown={handleRulerPointerDown}
                onPointerMove={handleRulerPointerMove}
                onPointerUp={handleRulerPointerUp}
                onPointerCancel={handleRulerPointerUp}
                className="h-6 border-b border-white/10 bg-[#14161B] relative cursor-pointer sticky top-0 z-20 touch-none"
              >
                {rulerTicks.map((t) => (
                  <div
                    key={t}
                    style={{ left: `${t * zoom}px` }}
                    className="absolute top-0 bottom-0 border-l border-white/15 pl-1 flex items-center"
                  >
                    <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                      {formatTimecode(t, false)}
                    </span>
                  </div>
                ))}

                {/* Beat Markers on Ruler */}
                {rhythmConfig.beatMarkers.map((bm, i) => (
                  <div
                    key={i}
                    style={{ left: `${bm * zoom}px` }}
                    title={`Beat ${bm.toFixed(2)}s`}
                    className="absolute bottom-0 w-0.5 h-2 bg-emerald-400/75 pointer-events-none"
                  />
                ))}
              </div>

              {/* Track Lanes */}
              {sortedTracks.map((tr) => {
                const laneComps = components
                  .filter((c) => {
                    if (c.trackId === tr.id) return true;
                    if (
                      tr.id === 'track_audio' &&
                      !tracks.some((t) => t.id === c.trackId) &&
                      c.kind === 'audio'
                    ) {
                      return true;
                    }
                    return false;
                  })
                  .sort((a, b) => a.startTime - b.startTime);

                return (
                  <div
                    key={tr.id}
                    className={`h-10 border-b border-white/8 relative ${
                      tr.visible ? '' : 'opacity-40'
                    } ${tr.locked ? 'bg-amber-500/[0.04]' : ''}`}
                  >
                    {rhythmConfig.beatSyncEnabled &&
                      rhythmConfig.beatMarkers.map((bm, i) => (
                        <div
                          key={i}
                          style={{ left: `${bm * zoom}px` }}
                          className="absolute top-0 bottom-0 border-l border-emerald-500/15 pointer-events-none"
                        />
                      ))}

                    {laneComps.map((comp) => {
                      const leftPx = comp.startTime * zoom;
                      const widthPx = Math.max(30, comp.duration * zoom);
                      const isSel = selectedId === comp.id;
                      const perm = resolveComponentPermission(comp);
                      const isLocked = perm === 'locked' || perm === 'admin_only' || tr.locked;
                      const displayLabel = getTimelineClipLabel(comp, tr, videoOrderMap);

                      return (
                        <div
                          key={comp.id}
                          style={{ left: `${leftPx}px`, width: `${widthPx}px` }}
                          onPointerDown={(e) => {
                            if (!tr.locked) handleClipPointerDown(e, comp, 'move');
                          }}
                          onPointerMove={handleClipPointerMove}
                          onPointerUp={handleClipPointerUp}
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectComponent(comp.id);
                            if (!clipDragMovedRef.current && onQuickChangePermission) {
                              openFloatingMenuAboveElement(comp.id, e.currentTarget);
                            }
                            clipDragMovedRef.current = false;
                          }}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            setFloatingClipId(null);
                            onSelectComponent(comp.id);
                            onInspectComponent?.(comp.id);
                          }}
                          className={`absolute top-1 bottom-1 rounded-lg border px-1.5 ${
                            tr.locked ? 'pr-1.5' : 'pr-5'
                          } flex flex-col justify-center overflow-hidden transition-colors ${
                            isSel ? 'touch-none cursor-grab active:cursor-grabbing' : 'cursor-pointer'
                          } ${getTrackColorClasses(tr.kind, isSel, isLocked, tr.id)}`}
                        >
                          {widthPx < 48 ? (
                            <div className="text-[10px] font-medium text-center truncate leading-none flex items-center justify-center gap-0.5">
                              {isLocked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                              <span className="truncate">{displayLabel}</span>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center justify-between gap-1 text-[11px] font-semibold leading-none min-w-0">
                                <span className="flex items-center gap-1 min-w-0">
                                  {isLocked && <Lock className="w-2.5 h-2.5 shrink-0 opacity-90" />}
                                  <span className="truncate">{displayLabel}</span>
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-1 text-[9px] font-mono-tabular opacity-85 mt-1 min-w-0">
                                <span className="whitespace-nowrap shrink-0">
                                  {comp.duration.toFixed(1)}s
                                </span>
                              </div>
                            </>
                          )}

                          {/* Touch-friendly Right-edge Resize Handle */}
                          {!tr.locked && (
                            <div
                              onPointerDown={(e) => handleClipPointerDown(e, comp, 'resize')}
                              onPointerMove={handleClipPointerMove}
                              onPointerUp={handleClipPointerUp}
                              title="Kéo để chỉnh thời lượng"
                              className={`touch-none absolute top-0 right-0 bottom-0 ${
                                widthPx < 48 ? 'w-3' : 'w-4 sm:w-3'
                              } cursor-ew-resize flex items-center justify-center ${
                                isSel ? 'bg-[#D4A359]/45' : 'hover:bg-[#D4A359]/50'
                              }`}
                            >
                              <div className="w-0.5 h-4 rounded-full bg-white/60" />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}

              {/* Playhead Needle */}
              <div
                style={{ left: `${playheadTime * zoom}px` }}
                className="absolute top-0 bottom-0 w-0.5 bg-[#D4A359] pointer-events-none z-30"
              >
                <div className="w-2.5 h-2.5 bg-[#D4A359] -translate-x-1 rotate-45" />
              </div>
            </div>
          </div>
        </div>
      )}

      {floatingClipComponent && onQuickChangePermission && (
        <FloatingLockMenuPortal
          isOpen
          isLockedState={
            resolveComponentPermission(floatingClipComponent) === 'locked' ||
            resolveComponentPermission(floatingClipComponent) === 'admin_only'
          }
          isUnlockedState={
            resolveComponentPermission(floatingClipComponent) !== 'locked' &&
            resolveComponentPermission(floatingClipComponent) !== 'admin_only'
          }
          pos={floatingClipPos}
          menuRef={floatingMenuRef}
          nonBlockingBackdrop
          onSelectLock={(e) => {
            e.stopPropagation();
            onQuickChangePermission(floatingClipComponent.id, 'locked');
            setFloatingClipId(null);
          }}
          onSelectUnlock={(e) => {
            e.stopPropagation();
            onQuickChangePermission(
              floatingClipComponent.id,
              getUnlockedPermissionForComponent(floatingClipComponent)
            );
            setFloatingClipId(null);
          }}
          onClose={() => setFloatingClipId(null)}
        />
      )}
    </div>
  );
};
