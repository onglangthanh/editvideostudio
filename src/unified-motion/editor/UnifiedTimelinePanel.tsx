import React, { useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Diamond,
  Pause,
  Play,
  Plus,
  Repeat,
  Sliders,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { resolveEffectiveLayerTimings } from '../../motion-title-studio/engine/animationEvaluator';
import {
  MotionEasingType,
  MotionKeyframeProperty,
} from '../../motion-title-studio/types';
import { UniversalLayerRecord, UniversalMotionTemplate } from '../universalTypes';

interface UnifiedTimelinePanelProps {
  template: UniversalMotionTemplate;
  currentTimeSec: number;
  isPlaying: boolean;
  loopEnabled: boolean;
  selectedLayerIds: string[];
  selectedVariantId?: string;
  onChangeTime: (t: number) => void;
  onTogglePlay: () => void;
  onToggleLoop: () => void;
  onSelectLayers: (ids: string[]) => void;
  onChangeVariant: (variantId: string) => void;
  onTransientUpdateTemplate: (
    updater: (prev: UniversalMotionTemplate) => UniversalMotionTemplate
  ) => void;
  onCommitTemplate: (
    updater: (prev: UniversalMotionTemplate) => UniversalMotionTemplate
  ) => void;
  onFinalizeTransient: () => void;
}

const KEYFRAME_PROPERTIES: Array<{ id: MotionKeyframeProperty; label: string }> = [
  { id: 'x', label: 'X Delta (%)' },
  { id: 'y', label: 'Y Delta (%)' },
  { id: 'scaleX', label: 'Scale X' },
  { id: 'scaleY', label: 'Scale Y' },
  { id: 'rotation', label: 'Rotation (°)' },
  { id: 'opacity', label: 'Opacity (0..1)' },
  { id: 'blur', label: 'Blur (px)' },
  { id: 'tracking', label: 'Tracking (px)' },
  { id: 'trimEnd', label: 'Trim End (0..1)' },
  { id: 'maskProgress', label: 'Mask (0..1)' },
];

const CURVE_PRESETS: Array<{ label: string; easing: MotionEasingType; bezier: [number, number, number, number] }> = [
  { label: 'Smooth Out', easing: 'cubicBezier', bezier: [0.16, 1, 0.3, 1] },
  { label: 'Snappy', easing: 'cubicBezier', bezier: [0.22, 1, 0.36, 1] },
  { label: 'Dramatic In/Out', easing: 'cubicBezier', bezier: [0.76, 0, 0.24, 1] },
  { label: 'Linear', easing: 'linear', bezier: [0, 0, 1, 1] },
];

export const UnifiedTimelinePanel: React.FC<UnifiedTimelinePanelProps> = ({
  template,
  currentTimeSec,
  isPlaying,
  loopEnabled,
  selectedLayerIds,
  selectedVariantId,
  onChangeTime,
  onTogglePlay,
  onToggleLoop,
  onSelectLayers,
  onChangeVariant,
  onTransientUpdateTemplate,
  onCommitTemplate,
  onFinalizeTransient,
}) => {
  const [timelineMode, setTimelineMode] = useState<'simple' | 'advanced'>('simple');
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [staggerStep, setStaggerStep] = useState<number>(0.1);
  const [kfProperty, setKfProperty] = useState<MotionKeyframeProperty>('opacity');
  const [kfValue, setKfValue] = useState<number>(1);

  const rulerRef = useRef<HTMLDivElement | null>(null);
  const isScrubbingRef = useRef(false);
  const trackDragRef = useRef<{
    layerId: string;
    startX: number;
    origDelay: number;
    trackWidth: number;
  } | null>(null);

  const duration = Math.max(0.5, template.composition.durationSec || 4);
  const fps = template.composition.fps || 30;
  const activeVariant = template.composition.allowedAnimationVariants.find(
    (v) => v.id === selectedVariantId
  );
  const speed = activeVariant?.speedMultiplier ?? 1;

  const primaryLayer = useMemo(() => {
    if (selectedLayerIds.length > 0) {
      return template.layers.find((l) => l.id === selectedLayerIds[0]) ?? template.layers[0] ?? null;
    }
    return template.layers[0] ?? null;
  }, [template.layers, selectedLayerIds]);

  const scrubAtClientX = (clientX: number) => {
    const el = rulerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onChangeTime(Number((ratio * duration).toFixed(3)));
  };

  const updateLayerTiming = (
    layerId: string,
    patch: Partial<UniversalLayerRecord['animation']>,
    transient = false
  ) => {
    const fn = transient ? onTransientUpdateTemplate : onCommitTemplate;
    fn((prev) => ({
      ...prev,
      layers: prev.layers.map((l) =>
        l.id === layerId ? { ...l, animation: { ...l.animation, ...patch } } : l
      ),
    }));
  };

  const applyBatchStagger = () => {
    onCommitTemplate((prev) => {
      const sorted = [...prev.layers].sort((a, b) => a.zIndex - b.zIndex);
      const idxMap = new Map(sorted.map((l, i) => [l.id, i]));
      return {
        ...prev,
        layers: prev.layers.map((l) => {
          if (l.type === 'group') return l;
          const idx = idxMap.get(l.id) ?? 0;
          return {
            ...l,
            animation: {
              ...l.animation,
              delaySec: Number(Math.min(duration * 0.6, idx * staggerStep).toFixed(2)),
            },
          };
        }),
      };
    });
  };

  const addKeyframeAtPlayhead = () => {
    if (!primaryLayer) return;
    const localT = Math.max(0, Number((currentTimeSec - primaryLayer.animation.delaySec).toFixed(3)));
    onCommitTemplate((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== primaryLayer.id) return l;
        const existing = l.animation.keyframes ?? [];
        const filtered = existing.filter(
          (k) => !(k.property === kfProperty && Math.abs(k.timeSec - localT) < 0.04)
        );
        return {
          ...l,
          animation: {
            ...l.animation,
            keyframes: [
              ...filtered,
              {
                timeSec: localT,
                property: kfProperty,
                value: kfValue,
                easing: l.animation.inEasing,
                bezier: l.animation.inBezier,
              },
            ].sort((a, b) => a.timeSec - b.timeSec),
          },
        };
      }),
    }));
  };

  const removeKeyframe = (layerId: string, idx: number) => {
    onCommitTemplate((prev) => ({
      ...prev,
      layers: prev.layers.map((l) => {
        if (l.id !== layerId || !l.animation.keyframes) return l;
        return {
          ...l,
          animation: {
            ...l.animation,
            keyframes: l.animation.keyframes.filter((_, i) => i !== idx),
          },
        };
      }),
    }));
  };

  const playheadPct = Math.max(0, Math.min(100, (currentTimeSec / duration) * 100));

  // SVG cubic bezier preview points for active layer
  const activeBezier = primaryLayer?.animation.inBezier ?? [0.22, 1, 0.36, 1];
  const svgCurvePath = `M 6 44 C ${6 + activeBezier[0] * 68} ${44 - activeBezier[1] * 38}, ${6 + activeBezier[2] * 68} ${44 - activeBezier[3] * 38}, 74 6`;

  return (
    <div className="h-full min-h-0 bg-[#0F1116] flex flex-col text-xs select-none overflow-hidden">
      {/* Transport & Mode Switch Bar */}
      <div className="h-10 px-3 border-b border-white/[0.07] flex items-center justify-between gap-2 overflow-x-auto no-scrollbar shrink-0">
        {/* Left: Transport */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onChangeTime(Math.max(0, Number((currentTimeSec - 1 / fps).toFixed(3))))}
            title="Lùi 1 frame"
            className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#CBD5E1] cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            className="h-7 px-2.5 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Tạm dừng' : 'Phát'}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              onChangeTime(Math.min(duration, Number((currentTimeSec + 1 / fps).toFixed(3))))
            }
            title="Tiến 1 frame"
            className="w-7 h-7 rounded bg-white/[0.06] hover:bg-white/[0.12] flex items-center justify-center text-[#CBD5E1] cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onToggleLoop}
            title="Lặp lại xem trước"
            className={`w-7 h-7 rounded flex items-center justify-center cursor-pointer ${
              loopEnabled
                ? 'bg-[#D4A359]/20 text-[#E4B872]'
                : 'bg-white/[0.05] text-[#64748B] hover:text-white'
            }`}
          >
            <Repeat className="w-3.5 h-3.5" />
          </button>

          <span className="ml-1 font-mono tabular-nums text-[11px] text-[#E2E8F0] whitespace-nowrap">
            {currentTimeSec.toFixed(2)}s / {duration.toFixed(1)}s
          </span>
        </div>

        {/* Center: Simple | Advanced Mode Switcher */}
        <div className="flex items-center p-0.5 rounded-lg bg-[#08090C] border border-white/10 shrink-0">
          <button
            type="button"
            onClick={() => setTimelineMode('simple')}
            className={`h-7 px-3 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              timelineMode === 'simple'
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Simple Timeline
          </button>
          <button
            type="button"
            onClick={() => setTimelineMode('advanced')}
            className={`h-7 px-3 rounded-md text-[11px] font-semibold cursor-pointer whitespace-nowrap transition-colors ${
              timelineMode === 'advanced'
                ? 'bg-[#D4A359] text-[#0B0C0E]'
                : 'text-[#94A3B8] hover:text-white'
            }`}
          >
            Advanced Timeline
          </button>
        </div>

        {/* Right: Playback Speed Variants & Timeline Zoom */}
        <div className="flex items-center gap-1.5 shrink-0">
          {template.composition.allowedAnimationVariants.length > 0 && (
            <select
              value={selectedVariantId ?? template.composition.allowedAnimationVariants[0].id}
              onChange={(e) => onChangeVariant(e.target.value)}
              title="Tốc độ phát"
              className="h-7 px-2 rounded bg-[#08090C] border border-white/10 text-[11px] text-[#E2E8F0]"
            >
              {template.composition.allowedAnimationVariants.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label} ({v.speedMultiplier}x)
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setTimelineZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
            className="w-7 h-7 rounded bg-white/[0.05] hover:bg-white/[0.1] flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <span className="text-[10.5px] font-mono tabular-nums text-[#94A3B8] w-7 text-center">
            {timelineZoom}x
          </span>
          <button
            type="button"
            onClick={() => setTimelineZoom((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
            className="w-7 h-7 rounded bg-white/[0.05] hover:bg-white/[0.1] flex items-center justify-center text-[#94A3B8] hover:text-white cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* SIMPLE TIMELINE MODE: Playhead Scrubber + In / Hold / Out / Duration / Delay */}
      {timelineMode === 'simple' && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3">
          {/* Interactive Scrubber Ruler */}
          <div
            ref={rulerRef}
            onPointerDown={(e) => {
              isScrubbingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              scrubAtClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (isScrubbingRef.current) scrubAtClientX(e.clientX);
            }}
            onPointerUp={(e) => {
              isScrubbingRef.current = false;
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
            }}
            className="relative h-7 rounded-lg bg-[#08090C] border border-white/10 cursor-ew-resize overflow-hidden"
          >
            {/* Visual Phase Breakdown for selected layer */}
            {primaryLayer && (() => {
              const t = resolveEffectiveLayerTimings(primaryLayer.animation, duration, speed);
              const dPct = (t.delaySec / duration) * 100;
              const iPct = (t.inDuration / duration) * 100;
              const hPct = (t.holdDuration / duration) * 100;
              const oPct = (t.outDuration / duration) * 100;
              return (
                <div className="absolute inset-y-1 left-0 right-0 flex pointer-events-none">
                  <div style={{ width: `${dPct}%` }} />
                  <div
                    style={{ width: `${iPct}%` }}
                    className="bg-emerald-500/35 border-l border-emerald-400/60 flex items-center justify-center text-[9px] font-semibold text-emerald-200 truncate"
                  >
                    IN
                  </div>
                  <div
                    style={{ width: `${hPct}%` }}
                    className="bg-[#D4A359]/25 flex items-center justify-center text-[9px] font-semibold text-[#E8C587] truncate"
                  >
                    HOLD
                  </div>
                  <div
                    style={{ width: `${oPct}%` }}
                    className="bg-sky-500/35 border-r border-sky-400/60 flex items-center justify-center text-[9px] font-semibold text-sky-200 truncate"
                  >
                    OUT
                  </div>
                </div>
              );
            })()}
            {/* Playhead */}
            <div
              style={{ left: `${playheadPct}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_#D4A359] pointer-events-none"
            />
          </div>

          {/* Direct In / Hold / Out / Duration / Delay Controls */}
          {primaryLayer && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
              <label className="space-y-1">
                <span className="text-[10.5px] text-[#94A3B8]">Delay (s)</span>
                <input
                  type="number"
                  min={0}
                  max={duration}
                  step={0.05}
                  value={primaryLayer.animation.delaySec}
                  onChange={(e) =>
                    updateLayerTiming(primaryLayer.id, {
                      delaySec: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-8 px-2 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10.5px] text-emerald-300">Vào (In s)</span>
                <input
                  type="number"
                  min={0.05}
                  max={5}
                  step={0.05}
                  value={primaryLayer.animation.inDuration}
                  onChange={(e) =>
                    updateLayerTiming(primaryLayer.id, {
                      inDuration: Math.max(0.05, Number(e.target.value) || 0.3),
                    })
                  }
                  className="w-full h-8 px-2 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[10.5px] text-[#E4B872]">Giữ (Hold s)</span>
                  <label className="flex items-center gap-1 text-[10px] text-[#94A3B8] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(primaryLayer.animation.autoHold)}
                      onChange={(e) =>
                        updateLayerTiming(primaryLayer.id, { autoHold: e.target.checked })
                      }
                      className="accent-[#D4A359]"
                    />
                    Auto
                  </label>
                </div>
                <input
                  type="number"
                  min={0}
                  max={25}
                  step={0.1}
                  disabled={Boolean(primaryLayer.animation.autoHold)}
                  value={primaryLayer.animation.holdDuration}
                  onChange={(e) =>
                    updateLayerTiming(primaryLayer.id, {
                      holdDuration: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full h-8 px-2 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-white disabled:opacity-45"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10.5px] text-sky-300">Ra (Out s)</span>
                <input
                  type="number"
                  min={0.05}
                  max={5}
                  step={0.05}
                  value={primaryLayer.animation.outDuration}
                  onChange={(e) =>
                    updateLayerTiming(primaryLayer.id, {
                      outDuration: Math.max(0.05, Number(e.target.value) || 0.3),
                    })
                  }
                  className="w-full h-8 px-2 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-white"
                />
              </label>

              <label className="space-y-1">
                <span className="text-[10.5px] text-[#94A3B8]">Tổng mẫu (s)</span>
                <input
                  type="number"
                  min={1}
                  max={30}
                  step={0.5}
                  value={duration}
                  onChange={(e) =>
                    onCommitTemplate((prev) => ({
                      ...prev,
                      composition: {
                        ...prev.composition,
                        durationSec: Math.max(1, Number(e.target.value) || 4),
                      },
                    }))
                  }
                  className="w-full h-8 px-2 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-white"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {/* ADVANCED TIMELINE MODE: Multi-Layer Tracks + Keyframes + Stagger + Curve Editor */}
      {timelineMode === 'advanced' && (
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left: Multi-layer Tracks + Keyframe Diamonds */}
          <div className="flex-1 min-w-0 flex flex-col border-b lg:border-b-0 lg:border-r border-white/[0.08] overflow-hidden">
            {/* Ruler */}
            <div className="flex items-center border-b border-white/[0.06] bg-[#0B0C0E] shrink-0">
              <div className="w-36 sm:w-44 px-2.5 py-1.5 text-[10.5px] font-semibold text-[#94A3B8] border-r border-white/[0.06] shrink-0">
                Layer Tracks
              </div>
              <div
                ref={rulerRef}
                onPointerDown={(e) => {
                  isScrubbingRef.current = true;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  scrubAtClientX(e.clientX);
                }}
                onPointerMove={(e) => {
                  if (isScrubbingRef.current) scrubAtClientX(e.clientX);
                }}
                onPointerUp={(e) => {
                  isScrubbingRef.current = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }}
                className="flex-1 h-7 relative cursor-ew-resize overflow-x-auto no-scrollbar"
              >
                <div style={{ width: `${timelineZoom * 100}%` }} className="h-full relative">
                  {Array.from({ length: Math.ceil(duration) + 1 }).map((_, sec) => (
                    <div
                      key={sec}
                      style={{ left: `${(sec / duration) * 100}%` }}
                      className="absolute top-0 bottom-0 border-l border-white/10 pl-1 text-[9px] font-mono tabular-nums text-[#64748B] flex items-center"
                    >
                      {sec}s
                    </div>
                  ))}
                  <div
                    style={{ left: `${playheadPct}%` }}
                    className="absolute top-0 bottom-0 w-0.5 bg-[#D4A359] z-20 pointer-events-none"
                  />
                </div>
              </div>
            </div>

            {/* Track Rows */}
            <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-white/[0.04]">
              {[...template.layers]
                .sort((a, b) => b.zIndex - a.zIndex)
                .map((layer) => {
                  const isSel = selectedLayerIds.includes(layer.id);
                  const t = resolveEffectiveLayerTimings(layer.animation, duration, speed);
                  const leftPct = Math.min(96, (t.delaySec / duration) * 100);
                  const inPct = (t.inDuration / duration) * 100;
                  const holdPct = (t.holdDuration / duration) * 100;
                  const outPct = (t.outDuration / duration) * 100;
                  const totalPct = Math.max(2, inPct + holdPct + outPct);

                  return (
                    <div
                      key={layer.id}
                      onClick={() => onSelectLayers([layer.id])}
                      className={`flex items-center h-8 cursor-pointer ${
                        isSel ? 'bg-[#D4A359]/10' : 'hover:bg-white/[0.02]'
                      }`}
                    >
                      <div className="w-36 sm:w-44 px-2.5 truncate text-[11px] text-[#E2E8F0] border-r border-white/[0.06] shrink-0">
                        {layer.name}
                      </div>
                      <div className="flex-1 h-full relative overflow-hidden">
                        <div style={{ width: `${timelineZoom * 100}%` }} className="h-full relative">
                          {/* Track Bar (horizontally draggable to shift delaySec) */}
                          <div
                            style={{ left: `${leftPct}%`, width: `${totalPct}%` }}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectLayers([layer.id]);
                              const trackParent = e.currentTarget.parentElement;
                              const trackWidth = trackParent ? trackParent.getBoundingClientRect().width : 400;
                              trackDragRef.current = {
                                layerId: layer.id,
                                startX: e.clientX,
                                origDelay: layer.animation.delaySec,
                                trackWidth: Math.max(100, trackWidth),
                              };
                              e.currentTarget.setPointerCapture(e.pointerId);
                            }}
                            onPointerMove={(e) => {
                              const drag = trackDragRef.current;
                              if (!drag || drag.layerId !== layer.id) return;
                              const dx = e.clientX - drag.startX;
                              const deltaSec = (dx / drag.trackWidth) * duration;
                              const nextDelay = Math.max(
                                0,
                                Math.min(duration - 0.3, Number((drag.origDelay + deltaSec).toFixed(2)))
                              );
                              updateLayerTiming(layer.id, { delaySec: nextDelay }, true);
                            }}
                            onPointerUp={(e) => {
                              if (trackDragRef.current?.layerId === layer.id) {
                                trackDragRef.current = null;
                                onFinalizeTransient();
                              }
                              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                                e.currentTarget.releasePointerCapture(e.pointerId);
                              }
                            }}
                            title="Kéo ngang để dời Delay xuất hiện"
                            className="absolute top-1.5 bottom-1.5 rounded flex overflow-hidden border border-white/15 cursor-grab active:cursor-grabbing"
                          >
                            <div
                              style={{ width: `${(inPct / totalPct) * 100}%` }}
                              className="bg-emerald-500/45"
                              title={`In: ${t.inDuration.toFixed(2)}s`}
                            />
                            <div
                              style={{ width: `${(holdPct / totalPct) * 100}%` }}
                              className="bg-[#D4A359]/35"
                              title={`Hold: ${t.holdDuration.toFixed(2)}s`}
                            />
                            <div
                              style={{ width: `${(outPct / totalPct) * 100}%` }}
                              className="bg-sky-500/45"
                              title={`Out: ${t.outDuration.toFixed(2)}s`}
                            />
                          </div>

                          {/* Keyframe Diamonds */}
                          {(layer.animation.keyframes ?? []).map((kf, kIdx) => {
                            const absTime = t.delaySec + kf.timeSec;
                            const kPct = Math.max(0, Math.min(100, (absTime / duration) * 100));
                            return (
                              <button
                                key={`${kf.property}_${kIdx}`}
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onChangeTime(Math.min(duration, absTime));
                                }}
                                onDoubleClick={(e) => {
                                  e.stopPropagation();
                                  removeKeyframe(layer.id, kIdx);
                                }}
                                title={`${kf.property}=${kf.value} @ ${absTime.toFixed(2)}s (Nhấn đúp để xóa)`}
                                style={{ left: `${kPct}%` }}
                                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 text-[#E8C587] hover:text-white z-10 cursor-pointer"
                              >
                                <Diamond className="w-3 h-3 fill-current" />
                              </button>
                            );
                          })}

                          {/* Playhead line */}
                          <div
                            style={{ left: `${playheadPct}%` }}
                            className="absolute top-0 bottom-0 w-px bg-[#D4A359]/75 pointer-events-none"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>

          {/* Right: Keyframes + Stagger + Easing Curve Inspector */}
          <div className="w-full lg:w-[340px] p-2.5 space-y-2.5 overflow-y-auto bg-[#12151C] shrink-0">
            {/* Stagger Batch Control */}
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.06]">
              <span className="text-[11px] font-semibold text-[#CBD5E1] flex items-center gap-1">
                <Sliders className="w-3 h-3 text-[#D4A359]" /> Stagger & Overlap
              </span>
              <div className="flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={staggerStep}
                  onChange={(e) => setStaggerStep(Math.max(0, Number(e.target.value) || 0))}
                  className="w-14 h-6 px-1.5 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-[11px] text-white"
                />
                <button
                  type="button"
                  onClick={applyBatchStagger}
                  className="h-6 px-2 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[10.5px] font-medium text-white cursor-pointer whitespace-nowrap"
                >
                  Áp stagger
                </button>
              </div>
            </div>

            {/* Keyframe Adder for primary layer */}
            {primaryLayer && (
              <div className="space-y-1.5">
                <div className="text-[10.5px] text-[#94A3B8]">
                  Keyframe cho <strong className="text-white">{primaryLayer.name}</strong> @{' '}
                  <span className="font-mono tabular-nums">{currentTimeSec.toFixed(2)}s</span>
                </div>
                <div className="flex items-center gap-1">
                  <select
                    value={kfProperty}
                    onChange={(e) => setKfProperty(e.target.value as MotionKeyframeProperty)}
                    className="flex-1 h-7 px-1.5 rounded bg-[#08090C] border border-white/12 text-[11px] text-white"
                  >
                    {KEYFRAME_PROPERTIES.map((kp) => (
                      <option key={kp.id} value={kp.id}>
                        {kp.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    step={0.1}
                    value={kfValue}
                    onChange={(e) => setKfValue(Number(e.target.value) || 0)}
                    className="w-16 h-7 px-1.5 rounded bg-[#08090C] border border-white/12 font-mono tabular-nums text-[11px] text-white"
                  />
                  <button
                    type="button"
                    onClick={addKeyframeAtPlayhead}
                    className="h-7 px-2 rounded bg-[#D4A359] hover:bg-[#E4B872] text-[#0B0C0E] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Plus className="w-3 h-3" /> KF
                  </button>
                </div>

                {(primaryLayer.animation.keyframes ?? []).length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {primaryLayer.animation.keyframes!.map((kf, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => removeKeyframe(primaryLayer.id, idx)}
                        className="px-1.5 py-0.5 rounded bg-[#08090C] border border-white/10 text-[10px] font-mono tabular-nums text-[#CBD5E1] hover:border-rose-400 hover:text-rose-300 flex items-center gap-1 cursor-pointer"
                      >
                        <span>
                          {kf.property}:{kf.value}@{kf.timeSec.toFixed(1)}s
                        </span>
                        <Trash2 className="w-2.5 h-2.5" />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Animation Curve Visualizer + Quick Bezier Presets */}
            {primaryLayer && (
              <div className="flex items-center gap-2.5 pt-1.5 border-t border-white/[0.06]">
                <svg
                  width={80}
                  height={50}
                  viewBox="0 0 80 50"
                  className="rounded bg-[#08090C] border border-white/10 shrink-0"
                >
                  <line x1={6} y1={44} x2={74} y2={6} stroke="rgba(255,255,255,0.12)" strokeDasharray="2 2" />
                  <path d={svgCurvePath} fill="none" stroke="#D4A359" strokeWidth={2} />
                </svg>
                <div className="flex-1 grid grid-cols-2 gap-1">
                  {CURVE_PRESETS.map((cp) => (
                    <button
                      key={cp.label}
                      type="button"
                      onClick={() =>
                        updateLayerTiming(primaryLayer.id, {
                          inEasing: cp.easing,
                          inBezier: cp.bezier,
                        })
                      }
                      className="h-6 px-1.5 rounded bg-[#08090C] border border-white/10 hover:border-[#D4A359] text-[10px] text-[#CBD5E1] truncate cursor-pointer"
                    >
                      {cp.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
