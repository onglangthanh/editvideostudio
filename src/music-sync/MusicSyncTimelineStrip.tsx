import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckSquare, Repeat, Square, Volume2, VolumeX } from 'lucide-react';
import {
  DecodedWaveformData,
  getCachedWaveformData,
  getOrDecodeAudioWaveform,
} from '../audio-engine/waveformExtractor';
import { MediaAsset } from '../types/studio';
import { formatTimecode } from '../utils/timecode';
import { sliceMusicAnalysisToTrim } from './smartMusicTrim';
import {
  CutAnchorType,
  GeneratedMusicSyncSequence,
  MusicAnalysisResult,
  MusicSyncScene,
} from './types';

interface MusicSyncTimelineStripProps {
  sequence: GeneratedMusicSyncSequence;
  musicAnalysis: MusicAnalysisResult | null;
  musicAsset?: MediaAsset;
  mediaMap: Map<string, MediaAsset>;
  playheadTime: number;
  activeSceneId: string | null;
  selectedForRegenIds: Set<string>;
  onSeek: (timeSec: number) => void;
  onSelectScene: (sceneId: string) => void;
  onToggleSceneForRegen: (sceneId: string) => void;
}

const CUT_LABEL_MAP: Record<CutAnchorType, string> = {
  bar: 'Đầu nhịp (Bar)',
  strong_beat: 'Strong Beat',
  energy_peak: 'Đỉnh năng lượng',
  beat: 'Beat',
  adaptive: 'Thích ứng',
  rhythm_slot: 'Chuỗi nhịp',
  end_boundary: 'Kết thúc',
};

export const MusicSyncTimelineStrip: React.FC<MusicSyncTimelineStripProps> = ({
  sequence,
  musicAnalysis,
  musicAsset,
  mediaMap,
  playheadTime,
  activeSceneId,
  selectedForRegenIds,
  onSeek,
  onSelectScene,
  onToggleSceneForRegen,
}) => {
  const [zoom, setZoom] = useState<1 | 1.5 | 2.5>(1);
  const [waveform, setWaveform] = useState<DecodedWaveformData | null>(() =>
    getCachedWaveformData(musicAsset)
  );
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const trackAreaRef = useRef<HTMLDivElement>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement>(null);
  const draggingRef = useRef(false);

  useEffect(() => {
    let active = true;
    if (!musicAsset) {
      setWaveform(null);
      return;
    }
    const cached = getCachedWaveformData(musicAsset);
    if (cached) {
      setWaveform(cached);
      return;
    }
    void getOrDecodeAudioWaveform(musicAsset).then((data) => {
      if (active && data) setWaveform(data);
    });
    return () => {
      active = false;
    };
  }, [musicAsset]);

  const totalDur = Math.max(0.5, sequence.totalDuration);
  const musicTrimStart = Math.max(0, sequence.musicStart ?? 0);
  const musicTrimEnd =
    sequence.musicEnd ?? Math.min(musicAnalysis?.duration ?? totalDur, musicTrimStart + sequence.musicDuration);

  const effectiveMusicAnalysis = useMemo(() => {
    if (!musicAnalysis) return null;
    if (
      musicTrimStart > 0.02 ||
      musicAnalysis.duration - musicTrimEnd > 0.1
    ) {
      return sliceMusicAnalysisToTrim(musicAnalysis, {
        originalDuration: musicAnalysis.duration,
        targetPreset: 'custom',
        targetDuration: sequence.musicDuration,
        musicStart: musicTrimStart,
        musicEnd: musicTrimEnd,
        selectedDuration: sequence.musicDuration,
        autoRecommendedStart: musicTrimStart,
        autoRecommendedEnd: musicTrimEnd,
        qualityScore: 1,
        startAnchorType: 'adaptive',
        endAnchorType: 'adaptive',
        isManualOverride: false,
        warnings: [],
      });
    }
    return musicAnalysis;
  }, [musicAnalysis, musicTrimStart, musicTrimEnd, sequence.musicDuration]);

  const trackWidthPercent = zoom * 100;

  const isRhythmMode = sequence.pacingMode === 'rhythm_sequence';
  const showWaveformBand = Boolean(musicAsset || effectiveMusicAnalysis);
  const canvasHeight = showWaveformBand ? 72 : 36;

  // Draw waveform + energy regions + beats + strong beats + bars + cut points
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    const container = trackAreaRef.current;
    if (!canvas || !container) return;

    const width = Math.max(320, Math.round(container.clientWidth));
    const height = canvasHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background
    ctx.fillStyle = '#0D0F13';
    ctx.fillRect(0, 0, width, height);

    // High energy regions subtle shading
    if (effectiveMusicAnalysis) {
      ctx.fillStyle = 'rgba(212, 163, 89, 0.08)';
      for (const reg of effectiveMusicAnalysis.highEnergyRegions) {
        const x0 = (reg.start / totalDur) * width;
        const x1 = (Math.min(totalDur, reg.end) / totalDur) * width;
        if (x1 > x0) {
          ctx.fillRect(x0, 0, x1 - x0, height);
        }
      }
    }

    // Center baseline
    const midY = height / 2 + 4;
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Waveform bars (mapped cleanly from musicTrimStart .. musicTrimStart + totalDur)
    if (waveform && waveform.rmsPeaks.length > 0) {
      const barCount = Math.max(40, Math.floor(width / 3));
      const barW = Math.max(1.5, (width / barCount) * 0.65);
      const samplesTotal = waveform.rmsPeaks.length;
      const wavDur = Math.max(0.5, waveform.duration || totalDur);

      for (let i = 0; i < barCount; i++) {
        const x = (i / barCount) * width;
        const timeAt = (i / barCount) * totalDur;
        const sourceAudioTime = musicTrimStart + timeAt;
        if (sourceAudioTime > musicTrimEnd + 0.03 || sourceAudioTime > wavDur + 0.03) {
          continue;
        }
        const sampleIdx = Math.min(
          samplesTotal - 1,
          Math.max(0, Math.floor((sourceAudioTime / wavDur) * samplesTotal))
        );
        const rms = waveform.rmsPeaks[sampleIdx] ?? 0;
        const peak = Math.max(
          Math.abs(waveform.maxPeaks[sampleIdx] ?? 0),
          Math.abs(waveform.minPeaks[sampleIdx] ?? 0)
        );
        const amp = Math.max(0.06, Math.min(1, rms * 1.45 + peak * 0.35));
        const h = amp * (height - 24);
        ctx.fillStyle =
          timeAt <= playheadTime
            ? 'rgba(212, 163, 89, 0.85)'
            : 'rgba(116, 168, 212, 0.52)';
        ctx.fillRect(x, midY - h / 2, barW, h);
      }
    } else if (effectiveMusicAnalysis && effectiveMusicAnalysis.energyCurve.length > 0) {
      const n = effectiveMusicAnalysis.energyCurve.length;
      const barW = Math.max(2, (width / n) * 0.72);
      for (let i = 0; i < n; i++) {
        const x = (i / n) * width;
        const e = effectiveMusicAnalysis.energyCurve[i] ?? 0.3;
        const h = Math.max(4, e * (height - 26));
        ctx.fillStyle = 'rgba(116, 168, 212, 0.45)';
        ctx.fillRect(x, midY - h / 2, barW, h);
      }
    }

    // Beat markers
    if (effectiveMusicAnalysis) {
      const strongSet = new Set(
        effectiveMusicAnalysis.strongBeats.map((b) => Math.round(b * 20))
      );
      const barSet = new Set(
        effectiveMusicAnalysis.barPositions.map((b) => Math.round(b * 20))
      );

      for (const b of effectiveMusicAnalysis.beatTimestamps) {
        if (b > totalDur) continue;
        const x = (b / totalDur) * width;
        const key = Math.round(b * 20);
        const isBar = barSet.has(key);
        const isStrong = strongSet.has(key);

        if (isBar) {
          ctx.strokeStyle = 'rgba(228, 184, 114, 0.9)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.lineTo(x, 16);
          ctx.stroke();
          // Bar diamond
          ctx.fillStyle = '#E4B872';
          ctx.beginPath();
          ctx.arc(x, 6, 2.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (isStrong) {
          ctx.strokeStyle = 'rgba(228, 184, 114, 0.55)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, 2);
          ctx.lineTo(x, 13);
          ctx.stroke();
        } else {
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(x, 4);
          ctx.lineTo(x, 10);
          ctx.stroke();
        }
      }
    }

    // Cut points from generated scenes
    for (let i = 1; i < sequence.scenes.length; i++) {
      const cutTime = sequence.scenes[i].timelineIn;
      const x = (cutTime / totalDur) * width;
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Playhead line
    const phX = Math.max(0, Math.min(width, (playheadTime / totalDur) * width));
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(phX, 0);
    ctx.lineTo(phX, height);
    ctx.stroke();
  }, [waveform, effectiveMusicAnalysis, sequence, totalDur, playheadTime, zoom, musicTrimStart, musicTrimEnd, canvasHeight]);

  const seekFromClientX = (clientX: number) => {
    const el = trackAreaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(Number((ratio * totalDur).toFixed(3)));
  };

  const timeTicks = useMemo(() => {
    const step = totalDur > 45 ? 5 : totalDur > 20 ? 3 : 2;
    const ticks: number[] = [];
    for (let t = 0; t <= totalDur + 0.01; t += step) {
      ticks.push(Math.min(totalDur, Number(t.toFixed(1))));
    }
    return ticks;
  }, [totalDur]);

  const playheadPercent = Math.max(0, Math.min(100, (playheadTime / totalDur) * 100));

  return (
    <div className="bg-[#121418] border border-white/10 rounded-xl overflow-hidden">
      {/* Legend & Zoom Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/8 bg-[#16191F]">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
          {effectiveMusicAnalysis && !isRhythmMode && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#E4B872]" />
                Strong Beat / Bar
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-white/40" />
                Beat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 bg-[#D4A359]/25 border border-[#D4A359]/40 rounded-xs" />
                Năng lượng cao
              </span>
            </>
          )}
          {isRhythmMode && (
            <span className="inline-flex items-center gap-1.5 text-[#E4B872]">
              Pro Cut · {sequence.scenes.length} phân cảnh
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-0.5 bg-sky-400" />
            Điểm cắt cảnh
          </span>
        </div>

        <div className="flex items-center gap-1">
          {([1, 1.5, 2.5] as const).map((z) => (
            <button
              key={z}
              type="button"
              onClick={() => setZoom(z)}
              className={`px-2.5 py-1 rounded text-[11px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                zoom === z
                  ? 'bg-[#D4A359] text-black'
                  : 'bg-white/5 text-zinc-300 hover:bg-white/10'
              }`}
            >
              {z === 1 ? 'Vừa khung' : `${z}x`}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Horizontal Sequence Strip + Waveform */}
      <div ref={scrollContainerRef} className="overflow-x-auto select-none">
        <div
          ref={trackAreaRef}
          style={{ width: `${trackWidthPercent}%`, minWidth: zoom > 1 ? `${zoom * 640}px` : '100%' }}
          className="relative"
        >
          {/* Ruler */}
          <div
            className="relative h-6 border-b border-white/8 bg-[#101216] cursor-pointer"
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) seekFromClientX(e.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
          >
            {timeTicks.map((t) => (
              <div
                key={t}
                style={{ left: `${(t / totalDur) * 100}%` }}
                className="absolute top-0 bottom-0 flex items-center pl-1 border-l border-white/15 text-[10px] font-mono-tabular text-zinc-400 pointer-events-none"
              >
                {formatTimecode(t)}
              </div>
            ))}
          </div>

          {/* Scenes Row */}
          <div className="relative flex h-24 border-b border-white/8 bg-[#0E1014]">
            {sequence.scenes.map((scene: MusicSyncScene, idx: number) => {
              const widthPct = (scene.duration / totalDur) * 100;
              const asset = mediaMap.get(scene.sourceAssetId);
              const isSelected = activeSceneId === scene.sceneId;
              const isPlayheadInside =
                playheadTime >= scene.timelineIn && playheadTime < scene.timelineOut;
              const isRegenChecked = selectedForRegenIds.has(scene.sceneId);

              return (
                <div
                  key={scene.sceneId}
                  style={{ width: `${widthPct}%` }}
                  onClick={() => {
                    onSelectScene(scene.sceneId);
                    onSeek(scene.timelineIn);
                  }}
                  className={`relative h-full border-r border-sky-400/50 overflow-hidden cursor-pointer transition-colors group ${
                    isSelected
                      ? 'ring-2 ring-inset ring-[#E4B872] bg-[#1F1C14]'
                      : isPlayheadInside
                      ? 'bg-[#171A21]'
                      : 'bg-[#13161C] hover:bg-[#191D26]'
                  }`}
                >
                  {asset?.thumbnailUrl && (
                    <img
                      src={asset.thumbnailUrl}
                      alt={asset.name}
                      className="absolute inset-0 w-full h-full object-cover opacity-30 group-hover:opacity-40 pointer-events-none"
                    />
                  )}

                  <div className="relative z-10 h-full p-1.5 flex flex-col justify-between bg-gradient-to-b from-black/65 via-black/30 to-black/75">
                    <div className="flex items-start justify-between gap-1">
                      <span className="text-[11px] font-semibold text-white font-mono-tabular leading-none">
                        #{idx + 1}
                      </span>
                      <div className="flex items-center gap-1">
                        {scene.speed !== undefined && Math.abs(scene.speed - 1) >= 0.02 && (
                          <span
                            title={`Tốc độ ${scene.speed}x`}
                            className={`px-1 py-0.5 rounded text-[9px] font-mono-tabular font-semibold leading-none ${
                              scene.speed < 1
                                ? 'bg-sky-500/25 text-sky-200'
                                : 'bg-amber-500/25 text-amber-200'
                            }`}
                          >
                            {scene.speed}x
                          </span>
                        )}
                        {scene.loop && (
                          <span title="Cảnh tự động lặp lại (Auto-Loop)">
                            <Repeat className="w-3 h-3 text-[#E4B872]" />
                          </span>
                        )}
                        {scene.muteOriginalAudio ? (
                          <VolumeX className="w-3 h-3 text-zinc-400" />
                        ) : (
                          <Volume2 className="w-3 h-3 text-emerald-400" />
                        )}
                        <button
                          type="button"
                          title="Chọn cảnh để tạo lại nhóm (Regenerate Selected)"
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleSceneForRegen(scene.sceneId);
                          }}
                          className="p-0.5 text-zinc-300 hover:text-[#E4B872]"
                        >
                          {isRegenChecked ? (
                            <CheckSquare className="w-3.5 h-3.5 text-[#E4B872]" />
                          ) : (
                            <Square className="w-3.5 h-3.5 opacity-60 group-hover:opacity-100" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-zinc-100 truncate">
                        {asset ? asset.name : 'Thiếu video'}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono-tabular text-zinc-300">
                        <span>{scene.duration.toFixed(2)}s</span>
                        <span className="truncate text-[#E4B872]/90">
                          {scene.manuallyEdited ? 'Thủ công' : scene.trimRegionLabel}
                        </span>
                      </div>
                      <div className="text-[9px] text-zinc-400 truncate">
                        In {scene.sourceIn.toFixed(1)}s • {CUT_LABEL_MAP[scene.cutType]}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Playhead Overlay Across Scenes */}
            <div
              style={{ left: `${playheadPercent}%` }}
              className="absolute top-0 bottom-0 w-0.5 bg-white shadow-[0_0_8px_rgba(255,255,255,0.85)] pointer-events-none z-20"
            />
          </div>

          {/* Music Waveform + Beats + Cuts Canvas */}
          <div
            className="relative cursor-pointer"
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (draggingRef.current) seekFromClientX(e.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
          >
            <canvas
              ref={waveformCanvasRef}
              style={{ height: `${canvasHeight}px` }}
              className="block w-full"
            />
          </div>
        </div>
      </div>
    </div>
  );
};
