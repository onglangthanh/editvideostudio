import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  Sparkles,
} from 'lucide-react';
import {
  DecodedWaveformData,
  getCachedAudioBuffer,
  getCachedWaveformData,
  getOrDecodeAudioBuffer,
  getOrDecodeAudioWaveform,
} from '../audio-engine/waveformExtractor';
import { MediaAsset } from '../types/studio';
import {
  exportTrimmedAudioAsset,
  triggerBlobDownload,
} from './audioTrimExport';
import {
  evaluateDurationFeasibility,
  findSmartMusicTrimCandidates,
  formatDurationMMSS,
} from './smartMusicTrim';
import {
  MusicAnalysisResult,
  MusicDurationPreset,
  MusicTrimRegion,
} from './types';

interface MusicTrimPreviewPanelProps {
  musicAsset: MediaAsset;
  musicAnalysis: MusicAnalysisResult;
  trimRegion: MusicTrimRegion | null;
  selectedPreset: MusicDurationPreset;
  customTargetSec: number;
  externalStopSignal?: number;
  onChangePreset: (preset: MusicDurationPreset) => void;
  onChangeCustomDuration: (sec: number) => void;
  onManualTrimChange: (startSec: number, endSec: number) => void;
  onSelectCandidate?: (region: MusicTrimRegion) => void;
  onResetToSmartTrim: () => void;
  onAuditionPlayChange?: (playing: boolean) => void;
  compact?: boolean;
}

const PRESET_OPTIONS: Array<{
  id: MusicDurationPreset;
  label: string;
  compactLabel: string;
  hint: string;
}> = [
  { id: '30s', label: '30 giây', compactLabel: '30s', hint: '25–35s' },
  { id: '45s', label: '45 giây', compactLabel: '45s', hint: '40–50s' },
  { id: '60s', label: '60 giây', compactLabel: '60s', hint: '55–65s' },
  { id: '90s', label: '90 giây', compactLabel: '90s', hint: '85–95s' },
  { id: 'custom', label: 'Tùy chỉnh', compactLabel: 'Tùy chỉnh', hint: '±5s' },
  { id: 'full', label: 'Toàn bộ', compactLabel: 'Toàn bộ', hint: 'Gốc' },
];

const ANCHOR_LABELS: Record<string, string> = {
  phrase_start: 'Đầu câu nhạc (Phrase)',
  phrase_end: 'Cuối câu nhạc (Phrase)',
  bar: 'Đầu nhịp (Bar)',
  strong_beat: 'Strong Beat',
  energy_rise: 'Chuyển năng lượng tăng',
  energy_resolve: 'Hạ năng lượng tự nhiên',
  track_end: 'Kết thúc bài nhạc',
  adaptive: 'Thích ứng',
};

function formatMMSSd(seconds: number): string {
  const safe = Math.max(0, seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe - mins * 60;
  const whole = Math.floor(secs);
  const tenths = Math.floor((secs - whole) * 10);
  return `${String(mins).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

export const MusicTrimPreviewPanel: React.FC<MusicTrimPreviewPanelProps> = ({
  musicAsset,
  musicAnalysis,
  trimRegion,
  selectedPreset,
  customTargetSec,
  externalStopSignal = 0,
  onChangePreset,
  onChangeCustomDuration,
  onManualTrimChange,
  onSelectCandidate,
  onResetToSmartTrim,
  onAuditionPlayChange,
  compact = false,
}) => {
  const [waveform, setWaveform] = useState<DecodedWaveformData | null>(() =>
    getCachedWaveformData(musicAsset)
  );
  const [containerWidth, setContainerWidth] = useState(640);
  const [isAuditionPlaying, setIsAuditionPlaying] = useState(false);
  const [auditionLoading, setAuditionLoading] = useState(false);
  const [auditionError, setAuditionError] = useState<string | null>(null);
  const [isDownloadingAudio, setIsDownloadingAudio] = useState(false);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const [auditionTime, setAuditionTime] = useState<number>(
    trimRegion?.musicStart ?? 0
  );
  const downloadTimerRef = useRef<number | null>(null);

  const canvasWrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const webAudioCtxRef = useRef<AudioContext | null>(null);
  const webAudioSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const webAudioPlaybackRef = useRef<{
    ctxStartTime: number;
    offsetStart: number;
    endTime: number;
  } | null>(null);
  const dragStateRef = useRef<{
    mode: 'start' | 'end' | 'window' | 'seek';
    startX: number;
    origStart: number;
    origEnd: number;
  } | null>(null);

  const origDur = Math.max(1, musicAnalysis.duration || musicAsset.duration || 1);
  const activeStart = trimRegion?.musicStart ?? 0;
  const activeEnd = trimRegion?.musicEnd ?? origDur;

  const feasibility = useMemo(
    () => evaluateDurationFeasibility(origDur, selectedPreset, customTargetSec),
    [origDur, selectedPreset, customTargetSec]
  );

  const trimCandidates = useMemo(
    () => findSmartMusicTrimCandidates(musicAnalysis, selectedPreset, customTargetSec),
    [musicAnalysis, selectedPreset, customTargetSec]
  );

  const activeCandidateIdx = useMemo(() => {
    if (!trimRegion || trimCandidates.length === 0) return -1;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < trimCandidates.length; i++) {
      const c = trimCandidates[i];
      const diff =
        Math.abs(c.musicStart - trimRegion.musicStart) +
        Math.abs(c.musicEnd - trimRegion.musicEnd);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    return bestDiff < 0.5 ? bestIdx : -1;
  }, [trimCandidates, trimRegion]);

  const stepTrimCandidate = (delta: -1 | 1) => {
    if (trimCandidates.length === 0) return;
    stopAllAuditionPlayback(true);
    let nextIdx: number;
    if (activeCandidateIdx >= 0) {
      nextIdx = (activeCandidateIdx + delta + trimCandidates.length) % trimCandidates.length;
    } else {
      nextIdx = delta > 0 ? 0 : trimCandidates.length - 1;
    }
    const chosen = trimCandidates[nextIdx];
    if (!chosen) return;
    setAuditionTime(chosen.musicStart);
    if (onSelectCandidate) {
      onSelectCandidate(chosen);
    } else {
      onManualTrimChange(chosen.musicStart, chosen.musicEnd);
    }
  };

  // Decode waveform + AudioBuffer for full track (cached in memory for instant audition)
  useEffect(() => {
    let active = true;
    const cached = getCachedWaveformData(musicAsset);
    if (cached) {
      setWaveform(cached);
    } else {
      void getOrDecodeAudioWaveform(musicAsset).then((data) => {
        if (active && data) setWaveform(data);
      });
    }
    if (!getCachedAudioBuffer(musicAsset)) {
      void getOrDecodeAudioBuffer(musicAsset);
    }
    return () => {
      active = false;
    };
  }, [musicAsset]);

  // Measure canvas wrapper width responsively
  useEffect(() => {
    const el = canvasWrapRef.current;
    if (!el) return;
    const update = () => setContainerWidth(Math.max(220, Math.round(el.clientWidth)));
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(update);
      ro.observe(el);
      return () => ro.disconnect();
    }
    return undefined;
  }, []);

  const seekTargetRef = useRef<number>(trimRegion?.musicStart ?? 0);
  const resetPlayheadOnNextTrimRef = useRef<boolean>(false);
  const prevPresetRef = useRef<MusicDurationPreset>(selectedPreset);
  const onAuditionPlayChangeRef = useRef(onAuditionPlayChange);
  onAuditionPlayChangeRef.current = onAuditionPlayChange;

  const [audioSourceUrl, setAudioSourceUrl] = useState<string | null>(
    () => musicAsset.objectUrl || null
  );

  // Manage fallback object URL in useEffect so React StrictMode double-mount never leaves a revoked URL
  useEffect(() => {
    if (musicAsset.blob && musicAsset.blob.size > 0) {
      const url = URL.createObjectURL(musicAsset.blob);
      setAudioSourceUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    }
    setAudioSourceUrl(musicAsset.objectUrl || null);
    return undefined;
  }, [musicAsset.id, musicAsset.blob, musicAsset.objectUrl]);

  const stopAllAuditionPlayback = React.useCallback((notify = true) => {
    if (webAudioSourceRef.current) {
      try {
        webAudioSourceRef.current.onended = null;
        webAudioSourceRef.current.stop();
        webAudioSourceRef.current.disconnect();
      } catch {
        // ignore
      }
      webAudioSourceRef.current = null;
    }
    webAudioPlaybackRef.current = null;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
    }
    setIsAuditionPlaying(false);
    if (notify) onAuditionPlayChangeRef.current?.(false);
  }, []);

  // Keep audition playhead at segment start on preset/trim selection, or clamped to [activeStart, activeEnd]
  useEffect(() => {
    const presetChanged = prevPresetRef.current !== selectedPreset;
    prevPresetRef.current = selectedPreset;

    if (resetPlayheadOnNextTrimRef.current || presetChanged) {
      resetPlayheadOnNextTrimRef.current = false;
      seekTargetRef.current = activeStart;
      setAuditionTime(activeStart);
      if (audioRef.current) {
        try {
          audioRef.current.currentTime = activeStart;
        } catch {
          // ignore if audio not ready yet
        }
      }
      return;
    }

    setAuditionTime((prev) => {
      if (prev < activeStart - 0.05 || prev > activeEnd + 0.05) {
        seekTargetRef.current = activeStart;
        return activeStart;
      }
      return prev;
    });
  }, [activeStart, activeEnd, selectedPreset, customTargetSec]);

  const handleSelectPreset = (preset: MusicDurationPreset) => {
    stopAllAuditionPlayback(true);
    resetPlayheadOnNextTrimRef.current = true;
    seekTargetRef.current = activeStart;
    setAuditionTime(activeStart);
    if (audioRef.current) {
      try {
        audioRef.current.currentTime = activeStart;
      } catch {
        // ignore if audio not ready yet
      }
    }
    onChangePreset(preset);
  };

  // Stop audition when external main preview starts playing
  useEffect(() => {
    if (externalStopSignal > 0) {
      stopAllAuditionPlayback(false);
    }
  }, [externalStopSignal, stopAllAuditionPlayback]);

  // Stop playback only when switching audio asset or unmounting
  useEffect(() => {
    return () => {
      stopAllAuditionPlayback(false);
    };
  }, [musicAsset.id, stopAllAuditionPlayback]);

  useEffect(() => {
    return () => {
      if (webAudioCtxRef.current) {
        webAudioCtxRef.current.close().catch(() => {});
        webAudioCtxRef.current = null;
      }
    };
  }, []);

  // Real-time audition monitor stopping strictly at activeEnd
  useEffect(() => {
    if (!isAuditionPlaying) return;
    let rafId = 0;
    const tick = () => {
      const wa = webAudioPlaybackRef.current;
      const ctx = webAudioCtxRef.current;
      if (wa && ctx) {
        const cur = wa.offsetStart + Math.max(0, ctx.currentTime - wa.ctxStartTime);
        if (cur >= wa.endTime - 0.015) {
          stopAllAuditionPlayback(true);
          setAuditionTime(activeStart);
          return;
        }
        setAuditionTime(cur);
        rafId = requestAnimationFrame(tick);
        return;
      }

      const el = audioRef.current;
      if (!el) return;
      const cur = el.currentTime;
      if (cur >= activeEnd - 0.02 || el.ended) {
        stopAllAuditionPlayback(true);
        setAuditionTime(activeStart);
        return;
      }
      setAuditionTime(cur);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isAuditionPlaying, activeStart, activeEnd, stopAllAuditionPlayback]);

  const startAuditionAt = async (startOffset: number) => {
    if (!trimRegion) return;
    setAuditionError(null);
    stopAllAuditionPlayback(false);

    const safeStart = Math.max(activeStart, Math.min(activeEnd - 0.05, startOffset));
    const remaining = Math.max(0.05, activeEnd - safeStart);
    setAuditionTime(safeStart);

    // 1. Primary path: Sample-accurate Web Audio API AudioBufferSourceNode
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

    if (AudioCtx) {
      try {
        if (!webAudioCtxRef.current || webAudioCtxRef.current.state === 'closed') {
          webAudioCtxRef.current = new AudioCtx();
        }
        const ctx = webAudioCtxRef.current;
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }

        let buf = getCachedAudioBuffer(musicAsset);
        if (!buf) {
          setAuditionLoading(true);
          buf = await getOrDecodeAudioBuffer(musicAsset);
          setAuditionLoading(false);
        }

        if (buf && safeStart < buf.duration - 0.02) {
          if (ctx.state !== 'running') {
            await ctx.resume();
          }
          const playDur = Math.min(remaining, Math.max(0.05, buf.duration - safeStart));
          const source = ctx.createBufferSource();
          source.buffer = buf;
          source.connect(ctx.destination);
          source.onended = () => {
            if (webAudioSourceRef.current === source) {
              webAudioSourceRef.current = null;
              webAudioPlaybackRef.current = null;
              setIsAuditionPlaying(false);
              setAuditionTime(activeStart);
              onAuditionPlayChangeRef.current?.(false);
            }
          };
          webAudioSourceRef.current = source;
          webAudioPlaybackRef.current = {
            ctxStartTime: ctx.currentTime,
            offsetStart: safeStart,
            endTime: safeStart + playDur,
          };
          source.start(0, safeStart, playDur);
          setIsAuditionPlaying(true);
          onAuditionPlayChangeRef.current?.(true);
          return;
        }
      } catch {
        setAuditionLoading(false);
        // Fall through to HTMLAudioElement fallback
      }
    }

    // 2. Fallback path: HTMLAudioElement (wait for metadata readiness before seeking)
    const el = audioRef.current;
    if (!el || !audioSourceUrl) {
      setAuditionError(
        'Không tìm thấy dữ liệu tệp nhạc trong bộ nhớ để nghe thử. Hãy tải lại file nhạc.'
      );
      return;
    }

    try {
      if (el.readyState < 1) {
        await new Promise<void>((resolve, reject) => {
          const onMeta = () => {
            cleanup();
            resolve();
          };
          const onErr = () => {
            cleanup();
            reject(new Error('Không thể tải metadata âm thanh.'));
          };
          const cleanup = () => {
            el.removeEventListener('loadedmetadata', onMeta);
            el.removeEventListener('canplay', onMeta);
            el.removeEventListener('error', onErr);
          };
          el.addEventListener('loadedmetadata', onMeta, { once: true });
          el.addEventListener('canplay', onMeta, { once: true });
          el.addEventListener('error', onErr, { once: true });
          el.load();
        });
      }
      el.currentTime = safeStart;
      await el.play();
      setIsAuditionPlaying(true);
      onAuditionPlayChangeRef.current?.(true);
    } catch (err) {
      setIsAuditionPlaying(false);
      onAuditionPlayChangeRef.current?.(false);
      setAuditionError(
        err instanceof Error
          ? `Không thể phát đoạn nhạc: ${err.message}`
          : 'Trình duyệt chặn phát âm thanh hoặc định dạng audio không khả dụng.'
      );
    }
  };

  const toggleAuditionPlay = async () => {
    if (!trimRegion) return;
    if (isAuditionPlaying) {
      stopAllAuditionPlayback(true);
      return;
    }
    const startFrom =
      auditionTime >= activeStart && auditionTime < activeEnd - 0.08
        ? auditionTime
        : activeStart;
    await startAuditionAt(startFrom);
  };

  const replayAuditionFromStart = async () => {
    if (!trimRegion) return;
    await startAuditionAt(activeStart);
  };

  useEffect(() => {
    return () => {
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
    };
  }, []);

  const handleDownloadTrimmedAudio = async () => {
    if (!trimRegion || isDownloadingAudio) return;
    setAuditionError(null);
    setDownloadNotice(null);
    setIsDownloadingAudio(true);
    try {
      const result = await exportTrimmedAudioAsset(
        musicAsset,
        trimRegion.musicStart,
        trimRegion.musicEnd,
        origDur
      );
      triggerBlobDownload(result.blob, result.filename);
      setDownloadNotice(`Đã tải xuống đoạn nhạc ${formatMMSSd(trimRegion.musicStart)} – ${formatMMSSd(trimRegion.musicEnd)} (${result.codec})`);
      if (downloadTimerRef.current !== null) {
        window.clearTimeout(downloadTimerRef.current);
      }
      downloadTimerRef.current = window.setTimeout(() => {
        setDownloadNotice(null);
      }, 4500);
    } catch (err) {
      setAuditionError(
        err instanceof Error
          ? `Không thể tải đoạn nhạc đã cắt: ${err.message}`
          : 'Không thể cắt và tải đoạn âm thanh.'
      );
    } finally {
      setIsDownloadingAudio(false);
    }
  };

  // Draw full-track waveform + trim overlay + beats + phrases + playhead
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const width = containerWidth;
    const height = compact ? 92 : 112;
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    ctx.fillStyle = '#0B0D11';
    ctx.fillRect(0, 0, width, height);

    const headerBand = 22;
    const waveTop = headerBand + 4;
    const waveHeight = height - waveTop - 6;
    const midY = waveTop + waveHeight / 2;

    const xStart = (activeStart / origDur) * width;
    const xEnd = (activeEnd / origDur) * width;

    // Subtle high energy shading across full song
    ctx.fillStyle = 'rgba(212, 163, 89, 0.06)';
    for (const reg of musicAnalysis.highEnergyRegions) {
      const rx0 = (reg.start / origDur) * width;
      const rx1 = (Math.min(origDur, reg.end) / origDur) * width;
      if (rx1 > rx0) {
        ctx.fillRect(rx0, waveTop, rx1 - rx0, waveHeight);
      }
    }

    // Selected window background highlight
    if (trimRegion) {
      ctx.fillStyle = 'rgba(212, 163, 89, 0.14)';
      ctx.fillRect(xStart, 0, Math.max(2, xEnd - xStart), height);
    }

    // Center line
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(width, midY);
    ctx.stroke();

    // Waveform bars
    if (waveform && waveform.rmsPeaks.length > 0) {
      const barCount = Math.max(60, Math.floor(width / 3));
      const barW = Math.max(1.5, (width / barCount) * 0.68);
      const samplesTotal = waveform.rmsPeaks.length;
      const wavDur = Math.max(0.5, waveform.duration || origDur);

      for (let i = 0; i < barCount; i++) {
        const x = (i / barCount) * width;
        const t = (i / barCount) * origDur;
        const sampleIdx = Math.min(
          samplesTotal - 1,
          Math.max(0, Math.floor((t / wavDur) * samplesTotal))
        );
        const rms = waveform.rmsPeaks[sampleIdx] ?? 0;
        const peak = Math.max(
          Math.abs(waveform.maxPeaks[sampleIdx] ?? 0),
          Math.abs(waveform.minPeaks[sampleIdx] ?? 0)
        );
        const amp = Math.max(0.06, Math.min(1, rms * 1.45 + peak * 0.35));
        const h = amp * waveHeight;
        const inside = trimRegion && t >= activeStart && t <= activeEnd;
        ctx.fillStyle = inside
          ? t <= auditionTime
            ? '#E4B872'
            : 'rgba(228, 184, 114, 0.72)'
          : 'rgba(138, 148, 166, 0.28)';
        ctx.fillRect(x, midY - h / 2, barW, h);
      }
    } else if (musicAnalysis.energyCurve.length > 0) {
      const n = musicAnalysis.energyCurve.length;
      const barW = Math.max(1.5, (width / n) * 0.72);
      for (let i = 0; i < n; i++) {
        const x = (i / n) * width;
        const t = (i / n) * origDur;
        const e = musicAnalysis.energyCurve[i] ?? 0.3;
        const h = Math.max(4, e * waveHeight);
        const inside = trimRegion && t >= activeStart && t <= activeEnd;
        ctx.fillStyle = inside
          ? 'rgba(228, 184, 114, 0.75)'
          : 'rgba(138, 148, 166, 0.25)';
        ctx.fillRect(x, midY - h / 2, barW, h);
      }
    }

    // Beat & Strong Beat & Phrase markers across full track
    const strongSet = new Set(musicAnalysis.strongBeats.map((b) => Math.round(b * 20)));
    const phraseSet = new Set((musicAnalysis.phraseBoundaries || []).map((p) => Math.round(p * 10)));

    for (const b of musicAnalysis.beatTimestamps) {
      const x = (b / origDur) * width;
      const isStrong = strongSet.has(Math.round(b * 20));
      if (isStrong) {
        ctx.strokeStyle = 'rgba(228, 184, 114, 0.52)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, headerBand);
        ctx.lineTo(x, headerBand + 10);
        ctx.stroke();
      } else if (width / Math.max(1, musicAnalysis.beatTimestamps.length) > 3) {
        ctx.strokeStyle = 'rgba(255,255,255,0.16)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, headerBand);
        ctx.lineTo(x, headerBand + 5);
        ctx.stroke();
      }
    }

    for (const pb of musicAnalysis.phraseBoundaries || []) {
      const key = Math.round(pb * 10);
      if (!phraseSet.has(key)) continue;
      const x = (pb / origDur) * width;
      ctx.fillStyle = '#38BDF8';
      ctx.beginPath();
      ctx.arc(x, headerBand + 4, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Dim unselected outer regions
    if (trimRegion) {
      ctx.fillStyle = 'rgba(7, 8, 11, 0.62)';
      if (xStart > 0) ctx.fillRect(0, 0, xStart, height);
      if (xEnd < width) ctx.fillRect(xEnd, 0, width - xEnd, height);

      // Draggable top selection bar (slide window)
      ctx.fillStyle = 'rgba(212, 163, 89, 0.28)';
      ctx.fillRect(xStart, 0, Math.max(2, xEnd - xStart), headerBand);
      ctx.strokeStyle = '#E4B872';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(xStart + 0.75, 0.75, Math.max(1, xEnd - xStart - 1.5), height - 1.5);

      // Header text inside selection bar
      const selWidth = xEnd - xStart;
      if (selWidth >= 88) {
        ctx.fillStyle = '#F5DFB0';
        ctx.font = '600 10px ui-monospace, SFMono-Regular, Menlo, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(
          `${formatMMSSd(activeStart)} – ${formatMMSSd(activeEnd)} (${trimRegion.selectedDuration.toFixed(1)}s)`,
          xStart + selWidth / 2,
          14
        );
        ctx.textAlign = 'left';
      }

      // Start & End handles
      const drawHandle = (hx: number, alignRight: boolean) => {
        ctx.fillStyle = '#E4B872';
        ctx.fillRect(hx - 2, 0, 4, height);
        ctx.fillStyle = '#111318';
        ctx.fillRect(alignRight ? hx - 9 : hx - 3, height / 2 - 12, 12, 24);
        ctx.strokeStyle = '#E4B872';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(alignRight ? hx - 9 : hx - 3, height / 2 - 12, 12, 24);
      };
      drawHandle(xStart, false);
      drawHandle(xEnd, true);
    }

    // Audition Playhead
    const phX = Math.max(0, Math.min(width, (auditionTime / origDur) * width));
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(phX, 0);
    ctx.lineTo(phX, height);
    ctx.stroke();
  }, [
    containerWidth,
    compact,
    waveform,
    musicAnalysis,
    trimRegion,
    activeStart,
    activeEnd,
    origDur,
    auditionTime,
  ]);

  const timeFromClientX = (clientX: number): number => {
    const el = canvasWrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    return ratio * origDur;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!trimRegion) return;
    const el = canvasWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const xStart = (activeStart / origDur) * rect.width;
    const xEnd = (activeEnd / origDur) * rect.width;

    let mode: 'start' | 'end' | 'window' | 'seek' = 'seek';
    if (Math.abs(localX - xStart) <= 14) {
      mode = 'start';
    } else if (Math.abs(localX - xEnd) <= 14) {
      mode = 'end';
    } else if (localX > xStart && localX < xEnd && localY <= 24) {
      mode = 'window';
    }

    dragStateRef.current = {
      mode,
      startX: e.clientX,
      origStart: activeStart,
      origEnd: activeEnd,
    };
    e.currentTarget.setPointerCapture(e.pointerId);

    if (mode === 'seek') {
      const t = timeFromClientX(e.clientX);
      const clampedT = Math.max(activeStart, Math.min(activeEnd - 0.05, t));
      seekTargetRef.current = clampedT;
      setAuditionTime(clampedT);
      if (isAuditionPlaying) {
        void startAuditionAt(clampedT);
      } else if (audioRef.current) {
        audioRef.current.currentTime = clampedT;
      }
    } else if (isAuditionPlaying) {
      stopAllAuditionPlayback(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    const el = canvasWrapRef.current;
    if (!drag || !el || !trimRegion) return;
    const rect = el.getBoundingClientRect();
    const dt = ((e.clientX - drag.startX) / Math.max(1, rect.width)) * origDur;

    if (drag.mode === 'start') {
      const nextStart = Math.max(0, Math.min(drag.origEnd - 4, drag.origStart + dt));
      onManualTrimChange(Number(nextStart.toFixed(2)), drag.origEnd);
    } else if (drag.mode === 'end') {
      const nextEnd = Math.min(origDur, Math.max(drag.origStart + 4, drag.origEnd + dt));
      onManualTrimChange(drag.origStart, Number(nextEnd.toFixed(2)));
    } else if (drag.mode === 'window') {
      const span = drag.origEnd - drag.origStart;
      const nextStart = Math.max(0, Math.min(origDur - span, drag.origStart + dt));
      const nextEnd = Math.min(origDur, nextStart + span);
      onManualTrimChange(Number(nextStart.toFixed(2)), Number(nextEnd.toFixed(2)));
    } else if (drag.mode === 'seek') {
      const t = timeFromClientX(e.clientX);
      const clampedT = Math.max(activeStart, Math.min(activeEnd - 0.05, t));
      seekTargetRef.current = clampedT;
      setAuditionTime(clampedT);
      if (audioRef.current && !webAudioPlaybackRef.current) {
        audioRef.current.currentTime = clampedT;
      }
    }
  };

  const handlePointerUp = () => {
    const drag = dragStateRef.current;
    dragStateRef.current = null;
    if (drag?.mode === 'seek' && isAuditionPlaying) {
      void startAuditionAt(seekTargetRef.current);
    }
  };

  return (
    <div
      className={`rounded-xl bg-[#12141A] border border-white/10 ${
        compact ? 'p-3 space-y-3' : 'p-3.5 sm:p-4 space-y-3.5'
      }`}
    >
      {/* Hidden fallback audio element */}
      {audioSourceUrl && (
        <audio ref={audioRef} src={audioSourceUrl} preload="auto" className="hidden" />
      )}

      {/* Header + Key Duration Distinction */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#E4B872]" />
            <h3 className="text-xs sm:text-sm font-semibold text-white">
              Smart Music Duration & Smart Music Trim
            </h3>
          </div>
          <p className="text-[11px] text-zinc-400">
            Nhạc gốc:{' '}
            <span className="font-mono-tabular text-zinc-100 font-semibold">
              {formatDurationMMSS(origDur)}
            </span>{' '}
            ({origDur.toFixed(2)}s) · {musicAnalysis.bpm} BPM · Độ tin cậy beat{' '}
            <span className="font-mono-tabular text-emerald-400">
              {Math.round(musicAnalysis.confidence * 100)}%
            </span>
          </p>
        </div>

        {trimRegion && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-tabular">
            <span className="text-zinc-400">
              Mục tiêu:{' '}
              <strong className="text-zinc-200">
                {selectedPreset === 'full' ? 'Toàn bộ' : formatDurationMMSS(trimRegion.targetDuration)}
              </strong>
            </span>
            <span className="text-zinc-400">
              Đã chọn:{' '}
              <strong className="text-[#E4B872]">
                {formatDurationMMSS(trimRegion.selectedDuration)} ({trimRegion.selectedDuration.toFixed(2)}s)
              </strong>
            </span>
          </div>
        )}
      </div>

      {/* Target Duration Presets + Custom */}
      <div className="space-y-2">
        <div className="grid grid-cols-6 gap-1">
          {PRESET_OPTIONS.map((opt) => {
            const active = selectedPreset === opt.id;
            const check = evaluateDurationFeasibility(origDur, opt.id, customTargetSec);
            const tooShort = !check.feasible && opt.id !== 'custom' && opt.id !== 'full';

            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectPreset(opt.id)}
                title={`${opt.label} (${opt.hint})`}
                className={`min-h-[42px] min-w-0 px-0.5 sm:px-1 py-1.5 rounded-lg border text-center transition-colors ${
                  active
                    ? tooShort
                      ? 'bg-red-950/40 border-red-400 text-red-200'
                      : 'bg-[#D4A359] border-[#E4B872] text-black font-semibold'
                    : tooShort
                    ? 'bg-white/[0.02] border-white/8 text-zinc-500 hover:border-red-400/50'
                    : 'bg-[#171A21] border-white/10 text-zinc-200 hover:border-white/25'
                }`}
              >
                <div
                  className={`${
                    compact ? 'text-[10px]' : 'text-[11px] sm:text-xs'
                  } leading-tight whitespace-nowrap truncate`}
                >
                  {compact ? opt.compactLabel : opt.label}
                </div>
                <div
                  className={`text-[9px] font-mono-tabular whitespace-nowrap ${
                    active ? (tooShort ? 'text-red-300' : 'text-black/75') : 'text-zinc-400'
                  }`}
                >
                  {opt.hint}
                </div>
              </button>
            );
          })}
        </div>

        {selectedPreset === 'custom' && (
          <div className="flex flex-wrap items-center gap-3 p-2.5 rounded-lg bg-[#161920] border border-white/10">
            <label className="text-xs text-zinc-300 flex items-center gap-2">
              <span>Thời lượng mong muốn (giây):</span>
              <input
                type="number"
                min={5}
                max={Math.max(300, Math.ceil(origDur))}
                step={1}
                value={customTargetSec}
                onChange={(e) => {
                  const val = Math.max(5, Math.min(600, Number(e.target.value) || 5));
                  stopAllAuditionPlayback(true);
                  resetPlayheadOnNextTrimRef.current = true;
                  onChangeCustomDuration(val);
                }}
                className="w-20 min-h-[38px] px-2.5 rounded bg-black/50 border border-white/15 font-mono-tabular text-xs text-white focus:outline-none focus:border-[#D4A359]"
              />
            </label>
            <span className="text-[11px] text-zinc-400">
              Hệ thống ưu tiên chọn đoạn {Math.max(4, customTargetSec - 5)}s–{customTargetSec + 5}s có câu nhạc & kết thúc tự nhiên nhất.
            </span>
          </div>
        )}
      </div>

      {/* Feasibility Error + Suggested Feasible Presets (never silently overrides user choice) */}
      {!feasibility.feasible && (
        <div className="p-3 rounded-lg bg-red-950/35 border border-red-500/40 text-xs text-red-200 space-y-2">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <span>{feasibility.reason}</span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 pl-6">
            <span className="text-[11px] text-red-200/80 mr-1">Đề xuất khả thi:</span>
            {feasibility.suggestedPresets.map((sp) => (
              <button
                key={sp.preset}
                type="button"
                onClick={() => handleSelectPreset(sp.preset)}
                className="px-2.5 py-1 rounded bg-white/10 hover:bg-[#D4A359] hover:text-black text-[11px] text-zinc-100 font-medium transition-colors"
              >
                {sp.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Full-track Interactive Waveform & Controls */}
      {feasibility.feasible && trimRegion && (
        <div className="space-y-3">
          {/* Position & Quality Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-300 bg-[#0D0F14] px-3 py-2 rounded-lg border border-white/8">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-tabular">
              <span>
                Bắt đầu:{' '}
                <strong className="text-white">{formatMMSSd(trimRegion.musicStart)}</strong>{' '}
                <span className="text-zinc-500">({trimRegion.musicStart.toFixed(2)}s)</span>
              </span>
              <span>
                Kết thúc:{' '}
                <strong className="text-white">{formatMMSSd(trimRegion.musicEnd)}</strong>{' '}
                <span className="text-zinc-500">({trimRegion.musicEnd.toFixed(2)}s)</span>
              </span>
            </div>

            <div className="flex items-center gap-2 text-[11px]">
              <Sparkles className="w-3.5 h-3.5 text-[#E4B872]" />
              <span className="text-zinc-300">
                {trimRegion.isManualOverride
                  ? 'Đang chỉnh tay'
                  : `Smart Trim (${Math.round(trimRegion.qualityScore * 100)}%)`}
                {' · '}
                <span className="text-[#E4B872]">
                  {ANCHOR_LABELS[trimRegion.startAnchorType] || trimRegion.startAnchorType} →{' '}
                  {ANCHOR_LABELS[trimRegion.endAnchorType] || trimRegion.endAnchorType}
                </span>
              </span>
            </div>
          </div>

          {/* Interactive Waveform Canvas */}
          <div className="space-y-1">
            <div
              ref={canvasWrapRef}
              className="relative w-full rounded-lg overflow-hidden border border-white/12 select-none touch-none"
            >
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                className="block w-full cursor-pointer"
              />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono-tabular text-zinc-500">
              <span>00:00</span>
              <span className="text-zinc-400">
                Kéo thanh vàng trên đỉnh để trượt vùng chọn · Kéo 2 mép để đổi Start / End · Chấm xanh: Phrase
              </span>
              <span>{formatDurationMMSS(origDur)}</span>
            </div>
          </div>

          {/* Audition Transport + Numeric Start/End Fine-Tuning + Reset */}
          <div
            className={
              compact
                ? 'flex flex-col gap-2.5'
                : 'grid grid-cols-1 xl:grid-cols-12 gap-2.5 items-center'
            }
          >
            {/* Transport Buttons */}
            <div
              className={`${
                compact ? '' : 'xl:col-span-5 '
              }flex flex-wrap items-center gap-1.5`}
            >
              <button
                type="button"
                disabled={auditionLoading}
                onClick={toggleAuditionPlay}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] disabled:opacity-60 text-black text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                {auditionLoading ? (
                  <>Đang tải âm thanh...</>
                ) : isAuditionPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" /> Tạm dừng
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" /> Nghe đoạn đã chọn
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={auditionLoading || isDownloadingAudio || !trimRegion}
                onClick={handleDownloadTrimmedAudio}
                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/18 border border-white/15 disabled:opacity-60 text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                title="Cắt và tải về đúng đoạn nhạc đang chọn với chất lượng bitrate gốc"
              >
                {isDownloadingAudio ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872]" /> Đang cắt...
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5 text-[#E4B872]" /> Download
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={auditionLoading}
                onClick={replayAuditionFromStart}
                className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-white/6 hover:bg-white/12 disabled:opacity-60 text-zinc-200 text-xs inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Nghe lại
              </button>

              {trimCandidates.length > 1 && (
                <div className="inline-flex items-center rounded-lg bg-[#161920] border border-white/12 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => stepTrimCandidate(-1)}
                    className="min-h-[40px] px-2 text-zinc-200 hover:bg-white/10 transition-colors inline-flex items-center"
                    title="Đoạn nhạc hợp lý trước đó"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => stepTrimCandidate(1)}
                    className="min-h-[40px] px-2 text-xs font-medium text-[#E4B872] hover:bg-white/10 transition-colors inline-flex items-center gap-1 whitespace-nowrap"
                    title="Chuyển tuần tự sang đoạn hợp lý tiếp theo trong bài"
                  >
                    <span>
                      Đoạn {activeCandidateIdx >= 0 ? activeCandidateIdx + 1 : 1}/
                      {trimCandidates.length}
                    </span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {trimRegion.isManualOverride && (
                <button
                  type="button"
                  onClick={() => {
                    stopAllAuditionPlayback(true);
                    resetPlayheadOnNextTrimRef.current = true;
                    seekTargetRef.current = activeStart;
                    setAuditionTime(activeStart);
                    onResetToSmartTrim();
                  }}
                  className="min-h-[40px] px-2.5 py-1.5 rounded-lg bg-[#D4A359]/12 hover:bg-[#D4A359]/22 border border-[#D4A359]/40 text-[#E4B872] text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Reset Smart Trim
                </button>
              )}
            </div>

            {/* Numeric Start / End Adjustments */}
            <div
              className={`${
                compact ? 'gap-1.5' : 'xl:col-span-7 gap-2'
              } grid grid-cols-2`}
            >
              <div
                className={`flex items-center justify-between gap-1 rounded-lg bg-[#161920] border border-white/10 ${
                  compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'
                }`}
              >
                <span className="text-[10px] sm:text-[11px] text-zinc-400 shrink-0">
                  {compact ? 'Start' : 'Start (s)'}
                </span>
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onManualTrimChange(
                        Math.max(0, Number((trimRegion.musicStart - 0.25).toFixed(2))),
                        trimRegion.musicEnd
                      )
                    }
                    className={`${
                      compact ? 'w-6 h-6' : 'w-7 h-7'
                    } rounded bg-white/6 hover:bg-white/15 text-xs font-mono-tabular`}
                  >
                    -
                  </button>
                  <input
                    type="number"
                    step={0.1}
                    min={0}
                    max={Math.max(0, Number((trimRegion.musicEnd - 4).toFixed(2)))}
                    value={Number(trimRegion.musicStart.toFixed(2))}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        onManualTrimChange(val, trimRegion.musicEnd);
                      }
                    }}
                    className={`${
                      compact ? 'w-12' : 'w-16'
                    } text-center bg-black/40 border border-white/12 rounded py-1 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onManualTrimChange(
                        Math.min(
                          trimRegion.musicEnd - 4,
                          Number((trimRegion.musicStart + 0.25).toFixed(2))
                        ),
                        trimRegion.musicEnd
                      )
                    }
                    className={`${
                      compact ? 'w-6 h-6' : 'w-7 h-7'
                    } rounded bg-white/6 hover:bg-white/15 text-xs font-mono-tabular`}
                  >
                    +
                  </button>
                </div>
              </div>

              <div
                className={`flex items-center justify-between gap-1 rounded-lg bg-[#161920] border border-white/10 ${
                  compact ? 'px-2 py-1.5' : 'px-2.5 py-1.5'
                }`}
              >
                <span className="text-[10px] sm:text-[11px] text-zinc-400 shrink-0">
                  {compact ? 'End' : 'End (s)'}
                </span>
                <div className="flex items-center gap-0.5 sm:gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onManualTrimChange(
                        trimRegion.musicStart,
                        Math.max(
                          trimRegion.musicStart + 4,
                          Number((trimRegion.musicEnd - 0.25).toFixed(2))
                        )
                      )
                    }
                    className={`${
                      compact ? 'w-6 h-6' : 'w-7 h-7'
                    } rounded bg-white/6 hover:bg-white/15 text-xs font-mono-tabular`}
                  >
                    -
                  </button>
                  <input
                    type="number"
                    step={0.1}
                    min={Number((trimRegion.musicStart + 4).toFixed(2))}
                    max={Number(origDur.toFixed(2))}
                    value={Number(trimRegion.musicEnd.toFixed(2))}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        onManualTrimChange(trimRegion.musicStart, val);
                      }
                    }}
                    className={`${
                      compact ? 'w-12' : 'w-16'
                    } text-center bg-black/40 border border-white/12 rounded py-1 text-xs font-mono-tabular text-white focus:outline-none focus:border-[#D4A359]`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onManualTrimChange(
                        trimRegion.musicStart,
                        Math.min(
                          origDur,
                          Number((trimRegion.musicEnd + 0.25).toFixed(2))
                        )
                      )
                    }
                    className={`${
                      compact ? 'w-6 h-6' : 'w-7 h-7'
                    } rounded bg-white/6 hover:bg-white/15 text-xs font-mono-tabular`}
                  >
                    +
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Download Success Notice */}
          {downloadNotice && (
            <div className="p-2.5 rounded-lg bg-emerald-950/35 border border-emerald-500/40 text-[11px] text-emerald-200 flex items-start gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
              <span>{downloadNotice}</span>
            </div>
          )}

          {/* Audition Error Notice */}
          {auditionError && (
            <div className="p-2.5 rounded-lg bg-red-950/35 border border-red-500/40 text-[11px] text-red-200 flex items-start gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
              <span>{auditionError}</span>
            </div>
          )}

          {/* Warnings from Smart Trim or Manual Trim Validation */}
          {trimRegion.warnings.length > 0 && (
            <div className="p-2.5 rounded-lg bg-amber-950/30 border border-amber-500/35 text-[11px] text-amber-200 space-y-1">
              {trimRegion.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
