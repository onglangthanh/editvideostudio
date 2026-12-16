import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  Cpu,
  Download,
  FileText,
  Layers,
  Link2,
  Loader2,
  Merge,
  Play,
  RotateCcw,
  Sparkles,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { TextEffectsEditor } from '../components/TextEffectsEditor';
import { VisualFontPicker } from '../template-admin/VisualFontPicker';
import {
  BrandKitConfig,
  CaptionWord,
  ProjectState,
  SubtitleAnimation,
  SubtitleDisplayMode,
  TextClip,
  TimelineClip,
} from '../types/studio';
import { subscribeBrandFonts } from '../utils/brandFontRegistry';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { formatFileSize, formatTimecode, generateId, roundTime } from '../utils/timecode';
import { AudioSourceTarget } from './audioExtractor';
import { aiCaptionModelManager } from './aiModelManager';
import { renderSubtitleClipToCanvas } from './karaokeRenderer';
import {
  downloadSubtitleFile,
  exportSubtitlesToAss,
  exportSubtitlesToJson,
  exportSubtitlesToSrt,
  exportSubtitlesToVtt,
} from './subtitleExporter';
import {
  groupWordsInSegment,
  joinWordsToText,
  subtitleSegmentsToTimelineClips,
  timelineClipsToSubtitleSegments,
} from './subtitleGenerator';
import {
  AutoCaptionError,
  CAPTION_LANGUAGES,
  DEFAULT_SUBTITLE_STYLE,
  ExecutionBackend,
  STAGE_LABELS,
  STAGE_LABELS_VI,
  SubtitleSegment,
  SubtitleStyleConfig,
  TranscriptionProgressUpdate,
  TranscriptionStage,
  WHISPER_MODELS,
  WhisperModelPreset,
} from './types';

interface AutoCaptionsModalProps {
  isOpen: boolean;
  project: ProjectState;
  brandKit: BrandKitConfig;
  selectedClipIds: string[];
  onClose: () => void;
  onApplySubtitlesToTimeline: (clips: TextClip[], replaceExisting: boolean) => void;
  onSeekAndPlayPreview: (startSec: number, endSec: number) => void;
}

export const AutoCaptionsModal: React.FC<AutoCaptionsModalProps> = ({
  isOpen,
  project,
  brandKit,
  selectedClipIds,
  onClose,
  onApplySubtitlesToTimeline,
  onSeekAndPlayPreview,
}) => {
  const [sourceSelection, setSourceSelection] = useState<string>('timeline');
  const [languageCode, setLanguageCode] = useState<string>('vi');
  const [modelPreset, setModelPreset] = useState<WhisperModelPreset>('balanced');
  const [cachedPresets, setCachedPresets] = useState<Record<WhisperModelPreset, boolean>>({
    fast: false,
    balanced: false,
    high: false,
  });
  const [hwInfo, setHwInfo] = useState<{
    webgpuAvailable: boolean;
    deviceMemoryGb: number | null;
  } | null>(null);

  const [isRunning, setIsRunning] = useState(false);
  const [progress, setProgress] = useState<TranscriptionProgressUpdate>({
    stage: 'idle',
    stageLabel: STAGE_LABELS_VI.idle,
    percent: null,
  });
  const [activeBackend, setActiveBackend] = useState<ExecutionBackend | null>(null);
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [segments, setSegments] = useState<SubtitleSegment[]>([]);
  const [style, setStyle] = useState<SubtitleStyleConfig>(DEFAULT_SUBTITLE_STYLE);
  const [replaceExisting, setReplaceExisting] = useState(true);
  const [expandedWordSegId, setExpandedWordSegId] = useState<string | null>(null);
  const [checkedSegmentIds, setCheckedSegmentIds] = useState<string[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileSection, setMobileSection] = useState<'setup' | 'editor' | 'style'>('setup');
  const [showModelSettings, setShowModelSettings] = useState(false);
  const [modelInMemory, setModelInMemory] = useState<WhisperModelPreset | null>(null);
  const [fontTick, setFontTick] = useState(0);
  const previewStopTimerRef = useRef<number | null>(null);
  const stylePreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => subscribeBrandFonts(() => setFontTick((n) => n + 1)), []);

  const audioCapableClips = useMemo(
    () =>
      project.clips.filter((c): c is TimelineClip => {
        if (!c.mediaId) return false;
        if (c.type === 'video') return !c.muted && c.volume > 0.001;
        if (c.type === 'audio') return !c.muted && c.volume * (c.gain ?? 1) > 0.001;
        return false;
      }),
    [project.clips]
  );

  // Sync hardware capabilities, cache status & existing timeline subtitles on open
  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    (async () => {
      const [caps, fastC, balC, highC] = await Promise.all([
        aiCaptionModelManager.checkHardwareCapabilities(),
        aiCaptionModelManager.isModelCached('fast'),
        aiCaptionModelManager.isModelCached('balanced'),
        aiCaptionModelManager.isModelCached('high'),
      ]);
      if (!active) return;
      setHwInfo({
        webgpuAvailable: caps.webgpuAvailable,
        deviceMemoryGb: caps.deviceMemoryGb,
      });
      setCachedPresets({ fast: fastC, balanced: balC, high: highC });
      setModelInMemory(aiCaptionModelManager.getLoadedPreset());
    })();

    // If timeline already has subtitle clips and we don't have unsaved draft segments, load them for editing
    const existing = timelineClipsToSubtitleSegments(project.clips);
    if (existing.segments.length > 0 && segments.length === 0) {
      setSegments(existing.segments);
      setStyle((prev) => ({ ...prev, ...existing.style }));
      setMobileSection('editor');
    }

    // Default to currently selected audio-capable clip if explicitly selected
    const selectedAudioClip = audioCapableClips.find((c) => selectedClipIds.includes(c.id));
    if (selectedAudioClip && selectedClipIds.length === 1) {
      setSourceSelection(selectedAudioClip.id);
    } else {
      setSourceSelection('timeline');
    }

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (previewStopTimerRef.current !== null) {
        window.clearTimeout(previewStopTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const canvas = stylePreviewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Subtle dark studio backdrop
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#1B202C');
    grad.addColorStop(1, '#0F1117');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let gx = 48; gx < w; gx += 48) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 48; gy < h; gy += 48) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    const firstSeg = segments[0];
    const fallbackWords: CaptionWord[] = [
      { id: 'pv1', text: 'Xin', start: 0, end: 0.35, confidence: 1 },
      { id: 'pv2', text: 'chào', start: 0.35, end: 0.75, confidence: 1 },
      { id: 'pv3', text: 'Thiện', start: 0.75, end: 1.15, confidence: 1 },
      { id: 'pv4', text: 'Linh', start: 1.15, end: 1.55, confidence: 1 },
      { id: 'pv5', text: 'Studio', start: 1.55, end: 2.0, confidence: 1 },
    ];
    const sampleWords =
      firstSeg && firstSeg.words.length > 0
        ? firstSeg.words.slice(0, 8)
        : fallbackWords;
    const sampleStart = sampleWords[0]?.start ?? 0;
    const sampleEnd = Math.max(
      sampleStart + 1.5,
      sampleWords[sampleWords.length - 1]?.end ?? 2.0
    );
    const activeWord = sampleWords[Math.min(1, sampleWords.length - 1)];
    const sampleTime = activeWord
      ? (activeWord.start + activeWord.end) / 2
      : sampleStart + 0.4;

    const previewClip: TextClip = {
      id: 'sub_preview',
      trackId: 'track_subtitle',
      type: 'text',
      name: 'Preview',
      startTime: sampleStart,
      duration: Math.max(0.5, sampleEnd - sampleStart),
      inPoint: 0,
      outPoint: Math.max(0.5, sampleEnd - sampleStart),
      text: firstSeg?.text?.trim() || 'Xin chào Thiện Linh Studio',
      presetId: 'subtitle',
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      color: style.color,
      textAlign: style.textAlign,
      x: style.x,
      y: style.y,
      maxWidthPercent: style.maxWidthPercent,
      backgroundColor: style.backgroundColor,
      backgroundOpacity: style.backgroundOpacity,
      opacity: 1,
      fadeIn: 0,
      fadeOut: 0,
      strokes: style.strokes,
      textShadow: style.textShadow,
      captionData: {
        displayMode: style.displayMode,
        words: sampleWords,
        highlightColor: style.highlightColor,
        highlightBgColor: style.highlightBgColor || undefined,
        highlightScale: style.highlightScale,
        lineHeight: style.lineHeight,
        animation: 'none',
        strokes: style.strokes,
        textShadow: style.textShadow,
      },
    };

    renderSubtitleClipToCanvas(ctx, previewClip, w, h, 1, sampleTime);
  }, [isOpen, style, segments, mobileSection, fontTick]);

  const missingTimestampCount = useMemo(
    () =>
      segments.reduce(
        (acc, seg) =>
          acc + seg.words.filter((w) => Boolean(w.timestampMissing)).length,
        0
      ),
    [segments]
  );

  const filteredSegments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return segments;
    return segments.filter((s) => s.text.toLowerCase().includes(q));
  }, [segments, searchQuery]);

  if (!isOpen) return null;

  const refreshCacheStatus = async () => {
    const [fastC, balC, highC] = await Promise.all([
      aiCaptionModelManager.isModelCached('fast'),
      aiCaptionModelManager.isModelCached('balanced'),
      aiCaptionModelManager.isModelCached('high'),
    ]);
    setCachedPresets({ fast: fastC, balanced: balC, high: highC });
  };

  const handleStartTranscription = async () => {
    if (isRunning) return;
    setIsRunning(true);
    setErrorMsg(null);
    setFallbackNotice(null);
    setCheckedSegmentIds([]);
    setExpandedWordSegId(null);

    const target: AudioSourceTarget =
      sourceSelection === 'timeline'
        ? { kind: 'timeline' }
        : { kind: 'clip', clipId: sourceSelection };

    try {
      const result = await aiCaptionModelManager.runTranscription({
        project,
        sourceTarget: target,
        modelPreset,
        languageCode,
        onProgress: (upd) => {
          setProgress(upd);
          if (upd.backend) setActiveBackend(upd.backend);
        },
        onBackendFallback: (from, to, reason) => {
          setActiveBackend(to);
          setFallbackNotice(
            `Không thể dùng ${from.toUpperCase()} (${reason}). Đã tự động chuyển sang ${to.toUpperCase()}.`
          );
        },
      });

      setSegments(result.segments);
      setActiveBackend(result.backend);
      setModelInMemory(aiCaptionModelManager.getLoadedPreset());
      setMobileSection('editor');
      void refreshCacheStatus();
    } catch (err) {
      if (err instanceof AutoCaptionError && err.code === 'cancelled') {
        setProgress({
          stage: 'cancelled',
          stageLabel: STAGE_LABELS_VI.cancelled,
          percent: null,
        });
      } else {
        const msg =
          err instanceof Error
            ? err.message
            : 'Không thể nhận diện giọng nói từ video/audio.';
        setErrorMsg(msg);
        setProgress({
          stage: 'error',
          stageLabel: STAGE_LABELS_VI.error,
          percent: null,
        });
      }
    } finally {
      setIsRunning(false);
    }
  };

  const handleCancelTranscription = () => {
    aiCaptionModelManager.cancelCurrentRun();
  };

  const handleDisposeModel = async () => {
    await aiCaptionModelManager.disposeModel();
    setModelInMemory(null);
  };

  const handleSegmentTextChange = (segId: string, nextText: string) => {
    setSegments((prev) =>
      prev.map((seg) => {
        if (seg.id !== segId) return seg;
        // Update words proportionally only in number of tokens if user edits text manually;
        // if token count matches, remap texts directly keeping exact Whisper timestamps!
        const newTokens = nextText.trim().split(/\s+/).filter(Boolean);
        let nextWords = seg.words;
        if (newTokens.length === seg.words.length && seg.words.length > 0) {
          nextWords = seg.words.map((w, idx) => ({ ...w, text: newTokens[idx] }));
        } else if (newTokens.length > 0 && seg.words.length > 0) {
          const updated: CaptionWord[] = [];
          for (let i = 0; i < newTokens.length; i++) {
            const orig = seg.words[Math.min(i, seg.words.length - 1)];
            const isOverflow = i >= seg.words.length;
            updated.push({
              id: isOverflow ? generateId('cw') : orig.id,
              text: newTokens[i],
              start: orig.start,
              end: orig.end,
              confidence: isOverflow ? null : orig.confidence,
              timestampMissing: isOverflow ? true : orig.timestampMissing,
            });
          }
          nextWords = updated;
        }
        return {
          ...seg,
          text: nextText,
          words: nextWords,
          hasMissingWordTimestamps: nextWords.some((w) => Boolean(w.timestampMissing)),
        };
      })
    );
  };

  const handleSegmentTimeChange = (
    segId: string,
    field: 'start' | 'end',
    val: number
  ) => {
    const safeVal = Math.max(0, roundTime(Number.isFinite(val) ? val : 0));
    setSegments((prev) =>
      prev.map((seg) => {
        if (seg.id !== segId) return seg;
        const nextStart =
          field === 'start' ? Math.min(safeVal, roundTime(seg.end - 0.15)) : seg.start;
        const nextEnd =
          field === 'end' ? Math.max(safeVal, roundTime(seg.start + 0.15)) : seg.end;
        return {
          ...seg,
          start: nextStart,
          end: nextEnd,
        };
      })
    );
  };

  const handleWordEdit = (
    segId: string,
    wordId: string,
    patch: Partial<CaptionWord>
  ) => {
    setSegments((prev) =>
      prev.map((seg) => {
        if (seg.id !== segId) return seg;
        const nextWords = seg.words.map((w) => {
          if (w.id !== wordId) return w;
          const updated = { ...w, ...patch };
          if (patch.start !== undefined || patch.end !== undefined) {
            updated.timestampMissing = false;
          }
          return updated;
        });
        return {
          ...seg,
          words: nextWords,
          text: joinWordsToText(nextWords),
          hasMissingWordTimestamps: nextWords.some((w) => Boolean(w.timestampMissing)),
        };
      })
    );
  };

  const handleGroupWithNextWord = (segId: string, wordIdx: number) => {
    setSegments((prev) =>
      prev.map((seg) =>
        seg.id === segId ? groupWordsInSegment(seg, wordIdx, wordIdx + 1) : seg
      )
    );
  };

  const handleDeleteSegment = (segId: string) => {
    setSegments((prev) => prev.filter((s) => s.id !== segId));
    setCheckedSegmentIds((prev) => prev.filter((id) => id !== segId));
  };

  const handleMergeWithNext = (segId: string) => {
    setSegments((prev) => {
      const idx = prev.findIndex((s) => s.id === segId);
      if (idx === -1 || idx >= prev.length - 1) return prev;
      const a = prev[idx];
      const b = prev[idx + 1];
      const combinedWords = [...a.words, ...b.words];
      const merged: SubtitleSegment = {
        ...a,
        text:
          combinedWords.length > 0
            ? joinWordsToText(combinedWords)
            : `${a.text.trim()} ${b.text.trim()}`.trim(),
        start: Math.min(a.start, b.start),
        end: Math.max(a.end, b.end),
        words: combinedWords,
        hasMissingWordTimestamps: combinedWords.some((w) => Boolean(w.timestampMissing)),
      };
      return [...prev.slice(0, idx), merged, ...prev.slice(idx + 2)];
    });
  };

  const handleMergeCheckedSegments = () => {
    if (checkedSegmentIds.length < 2) return;
    setSegments((prev) => {
      const selected = prev
        .filter((s) => checkedSegmentIds.includes(s.id))
        .sort((a, b) => a.start - b.start);
      if (selected.length < 2) return prev;

      const combinedWords = selected.flatMap((s) => s.words);
      const merged: SubtitleSegment = {
        id: selected[0].id,
        text:
          combinedWords.length > 0
            ? joinWordsToText(combinedWords)
            : selected.map((s) => s.text.trim()).join(' '),
        start: selected[0].start,
        end: Math.max(...selected.map((s) => s.end)),
        words: combinedWords,
        language: selected[0].language,
        confidence: selected[0].confidence,
        hasMissingWordTimestamps: combinedWords.some((w) => Boolean(w.timestampMissing)),
      };

      const remaining = prev.filter((s) => !checkedSegmentIds.includes(s.id));
      return [...remaining, merged].sort((a, b) => a.start - b.start);
    });
    setCheckedSegmentIds([]);
  };

  const handlePlaySegmentPreview = (seg: SubtitleSegment) => {
    onSeekAndPlayPreview(seg.start, seg.end);
  };

  const handleApplyToTimeline = () => {
    if (segments.length === 0) return;
    const timelineClips = subtitleSegmentsToTimelineClips(segments, style);
    onApplySubtitlesToTimeline(timelineClips, replaceExisting);
    onClose();
  };

  const handleExportSubtitle = (format: 'srt' | 'vtt' | 'ass' | 'json') => {
    if (segments.length === 0) return;
    const base =
      (project.name || 'phu_de').replace(/[^\w\u00C0-\u1EF9-]+/g, '_') + '_captions';
    if (format === 'srt') {
      downloadSubtitleFile(exportSubtitlesToSrt(segments), `${base}.srt`, 'text/plain');
    } else if (format === 'vtt') {
      downloadSubtitleFile(exportSubtitlesToVtt(segments), `${base}.vtt`, 'text/vtt');
    } else if (format === 'ass') {
      downloadSubtitleFile(
        exportSubtitlesToAss(segments, style, project.resolution),
        `${base}.ass`,
        'text/plain'
      );
    } else {
      downloadSubtitleFile(
        exportSubtitlesToJson(segments, style),
        `${base}.json`,
        'application/json'
      );
    }
  };

  const stageOrder: TranscriptionStage[] = [
    'downloading_model',
    'loading_model',
    'extracting_audio',
    'transcribing',
    'aligning',
    'generating',
    'completed',
  ];
  const currentStageIdx = stageOrder.indexOf(progress.stage);

  return (
    <div className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:h-[90vh] sm:max-w-6xl bg-[#111317] sm:rounded-2xl border border-white/12 shadow-2xl flex flex-col overflow-hidden">
        {/* Top Modal Header */}
        <div className="px-4 py-3 bg-[#14161B] border-b border-white/10 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/35 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#D4A359]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-[#F5F5F7] truncate">
                AI Auto Captions — Phụ đề tự động trên trình duyệt
              </h2>
              <div className="flex items-center gap-3 text-[11px] text-[#9CA3AF] truncate">
                <span className="flex items-center gap-1">
                  <Cpu className="w-3 h-3 text-[#D4A359]" />
                  {activeBackend
                    ? `Đang dùng: ${activeBackend.toUpperCase()}`
                    : hwInfo?.webgpuAvailable
                    ? 'WebGPU sẵn sàng (ưu tiên GPU)'
                    : 'WASM Fallback sẵn sàng'}
                </span>
                {hwInfo?.deviceMemoryGb && (
                  <span className="hidden sm:inline font-mono-tabular">
                    RAM thiết bị: ~{hwInfo.deviceMemoryGb} GB
                  </span>
                )}
                <span className="hidden md:inline">
                  Whisper Multilingual · 100% Client-side
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {modelInMemory && !isRunning && (
              <button
                type="button"
                onClick={handleDisposeModel}
                title="Giải phóng mô hình Whisper khỏi RAM/VRAM"
                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <RotateCcw className="w-3 h-3 text-[#D4A359]" />
                <span className="hidden sm:inline">Giải phóng RAM AI</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Đóng AI Auto Captions"
              className="w-9 h-9 rounded-lg bg-[#1B1E25] hover:bg-white/10 border border-white/10 flex items-center justify-center text-[#9CA3AF] hover:text-[#F5F5F7] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mobile Section Switcher */}
        <div className="grid grid-cols-3 lg:hidden border-b border-white/10 bg-[#14161B] shrink-0">
          {(
            [
              { id: 'setup', label: '1. Nhận diện' },
              { id: 'editor', label: `2. Phụ đề (${segments.length})` },
              { id: 'style', label: '3. Kiểu & Xuất' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMobileSection(tab.id)}
              className={`py-2.5 text-xs font-semibold border-b-2 cursor-pointer ${
                mobileSection === tab.id
                  ? 'border-[#D4A359] text-[#F5F5F7] bg-[#181B22]'
                  : 'border-transparent text-[#9CA3AF]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Main Body: Responsive 3-pane Workbench */}
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          {/* LEFT PANE: Configuration & Transcription Status (4 cols) */}
          <div
            className={`lg:col-span-4 border-r border-white/10 bg-[#14161B] flex flex-col min-h-0 overflow-y-auto p-4 space-y-4 ${
              mobileSection === 'setup' ? 'flex-1' : 'hidden lg:flex'
            }`}
          >
            {/* Audio Source */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#9CA3AF] flex items-center gap-1.5">
                <Volume2 className="w-3.5 h-3.5 text-[#D4A359]" />
                <span>Nguồn âm thanh cần tạo phụ đề</span>
              </label>
              <select
                disabled={isRunning}
                value={sourceSelection}
                onChange={(e) => setSourceSelection(e.target.value)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0D0E12] border border-white/12 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359] disabled:opacity-50"
              >
                <option value="timeline">
                  Toàn bộ Timeline đang bật tiếng ({audioCapableClips.length} clip)
                </option>
                {audioCapableClips.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.type === 'video' ? '[Video]' : '[Audio]'} {c.name} (
                    {formatTimecode(c.startTime, false)} –{' '}
                    {formatTimecode(c.startTime + c.duration, false)})
                  </option>
                ))}
              </select>
            </div>

            {/* Language Selector */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-[#9CA3AF] block">
                Ngôn ngữ giọng nói (Language)
              </label>
              <select
                disabled={isRunning}
                value={languageCode}
                onChange={(e) => setLanguageCode(e.target.value)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-[#0D0E12] border border-white/12 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359] disabled:opacity-50"
              >
                {CAPTION_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Collapsible AI Model & Device Options (Progressive Disclosure) */}
            <div className="rounded-xl border border-white/10 bg-[#0D0E12] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowModelSettings((v) => !v)}
                className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-white/[0.03] transition-colors cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-[#E5E7EB]">
                    Tùy chọn mô hình &amp; thiết bị
                  </div>
                  <div className="text-[10px] text-[#9CA3AF] truncate">
                    {WHISPER_MODELS[modelPreset].label} ·{' '}
                    {cachedPresets[modelPreset] ? 'Đã lưu sẵn' : `~${WHISPER_MODELS[modelPreset].approxSizeMb} MB`}
                  </div>
                </div>
                {showModelSettings ? (
                  <ChevronUp className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#9CA3AF] shrink-0" />
                )}
              </button>

              {showModelSettings && (
                <div className="p-2.5 pt-2 border-t border-white/8 space-y-2">
                  <div className="space-y-1.5">
                    {(['fast', 'balanced', 'high'] as WhisperModelPreset[]).map((preset) => {
                      const info = WHISPER_MODELS[preset];
                      const isCached = cachedPresets[preset];
                      const selected = modelPreset === preset;
                      return (
                        <button
                          key={preset}
                          type="button"
                          disabled={isRunning}
                          onClick={() => setModelPreset(preset)}
                          className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer disabled:opacity-60 ${
                            selected
                              ? 'bg-[#D4A359]/12 border-[#D4A359] text-[#F5F5F7]'
                              : 'bg-[#14161B] border-white/10 text-[#D1D5DB] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">{info.label}</span>
                            <span className="text-[10px] font-mono-tabular text-[#D4A359] shrink-0">
                              ~{info.approxSizeMb} MB
                            </span>
                          </div>
                          <p className="text-[11px] text-[#9CA3AF] mt-0.5 leading-snug">
                            {info.description}
                          </p>
                          <div className="mt-1 flex items-center justify-between text-[10px]">
                            <span className="text-[#9CA3AF]">{info.recommendedFor}</span>
                            <span
                              className={
                                isCached ? 'text-emerald-400 font-medium' : 'text-[#9CA3AF]'
                              }
                            >
                              {isCached ? 'Đã lưu cache trên máy' : 'Tải lần đầu & cache'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  {modelInMemory && !isRunning && (
                    <button
                      type="button"
                      onClick={handleDisposeModel}
                      className="w-full min-h-[34px] px-2.5 py-1.5 rounded-lg bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[11px] font-medium text-[#E5E7EB] flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3 text-[#D4A359]" />
                      <span>Giải phóng bộ nhớ AI</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Start / Cancel Controls */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isRunning || audioCapableClips.length === 0}
                onClick={handleStartTranscription}
                className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-2 cursor-pointer transition-colors"
              >
                {isRunning ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>
                  {isRunning ? 'Đang nhận diện...' : 'Start Transcription'}
                </span>
              </button>

              {isRunning && (
                <button
                  type="button"
                  onClick={handleCancelTranscription}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/25 border border-red-400/40 text-xs font-semibold text-red-200 cursor-pointer whitespace-nowrap"
                >
                  Cancel
                </button>
              )}
            </div>

            {/* Real Processing Status Panel */}
            {(isRunning || progress.stage !== 'idle') && (
              <div className="p-3 rounded-xl bg-[#0D0E12] border border-white/10 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-[#D4A359]">
                      {STAGE_LABELS[progress.stage]}
                    </div>
                    <div className="text-xs font-medium text-[#F5F5F7] truncate">
                      {progress.stageLabel}
                    </div>
                  </div>
                  <div className="text-xs font-mono-tabular font-semibold text-[#F5F5F7] shrink-0">
                    {progress.percent !== null
                      ? `${progress.percent}%`
                      : isRunning
                      ? 'Processing...'
                      : ''}
                  </div>
                </div>

                {/* Honest Progress Bar (determinate vs indeterminate processing) */}
                <div className="h-2 rounded-full bg-[#1B1E25] overflow-hidden">
                  {progress.percent !== null ? (
                    <div
                      style={{ width: `${Math.max(2, progress.percent)}%` }}
                      className={`h-full transition-all duration-200 ${
                        progress.stage === 'completed'
                          ? 'bg-emerald-400'
                          : 'bg-[#D4A359]'
                      }`}
                    />
                  ) : isRunning ? (
                    <div className="h-full w-1/3 bg-[#D4A359] animate-pulse rounded-full" />
                  ) : progress.stage === 'completed' ? (
                    <div className="h-full w-full bg-emerald-400" />
                  ) : null}
                </div>

                {(progress.detailText || progress.totalBytes) && (
                  <div className="flex items-center justify-between gap-2 text-[10px] text-[#9CA3AF]">
                    <span className="truncate">{progress.detailText}</span>
                    {progress.downloadedBytes !== undefined &&
                      progress.totalBytes !== undefined && (
                        <span className="font-mono-tabular shrink-0">
                          {formatFileSize(progress.downloadedBytes)} /{' '}
                          {formatFileSize(progress.totalBytes)}
                        </span>
                      )}
                  </div>
                )}

                {/* Stage Checklist */}
                <div className="grid grid-cols-2 gap-x-2 gap-y-1 pt-1 border-t border-white/8 text-[10px]">
                  {stageOrder.map((st, idx) => {
                    const isDone =
                      progress.stage === 'completed' ||
                      (currentStageIdx > idx && currentStageIdx !== -1);
                    const isActive = progress.stage === st && isRunning;
                    return (
                      <div
                        key={st}
                        className={`flex items-center gap-1 truncate ${
                          isDone
                            ? 'text-emerald-400'
                            : isActive
                            ? 'text-[#E8C587] font-semibold'
                            : 'text-[#6B7280]'
                        }`}
                      >
                        {isDone ? (
                          <Check className="w-3 h-3 shrink-0" />
                        ) : isActive ? (
                          <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        ) : (
                          <span className="w-3 text-center shrink-0">·</span>
                        )}
                        <span className="truncate">{STAGE_LABELS[st]}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {fallbackNotice && (
              <div className="p-2.5 rounded-xl bg-amber-500/12 border border-amber-400/35 text-[11px] text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-300" />
                <span>{fallbackNotice}</span>
              </div>
            )}

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/40 text-xs text-red-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-300" />
                <div className="space-y-1">
                  <div className="font-semibold">Không thể tạo phụ đề</div>
                  <div className="text-[11px] leading-relaxed">{errorMsg}</div>
                </div>
              </div>
            )}
          </div>

          {/* CENTER PANE: Editable Subtitle Segments & Word Timestamps (5 cols) */}
          <div
            className={`lg:col-span-5 border-r border-white/10 bg-[#0D0E12] flex flex-col min-h-0 overflow-hidden ${
              mobileSection === 'editor' ? 'flex-1' : 'hidden lg:flex'
            }`}
          >
            {/* Editor Toolbar */}
            <div className="px-3.5 py-2.5 border-b border-white/10 bg-[#14161B] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <FileText className="w-4 h-4 text-[#D4A359] shrink-0" />
                <span className="text-xs font-semibold text-[#F5F5F7]">
                  Danh sách phụ đề ({segments.length})
                </span>
                {missingTimestampCount > 0 && (
                  <span
                    title="Một số từ có timestamp không đầy đủ từ mô hình AI — mở Chi tiết từ để kiểm tra."
                    className="text-[10px] font-medium text-amber-300 flex items-center gap-1"
                  >
                    <AlertTriangle className="w-3 h-3" />
                    {missingTimestampCount} từ thiếu mốc
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {segments.length > 0 && (
                  <input
                    type="search"
                    placeholder="Tìm nội dung..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-32 sm:w-40 px-2.5 py-1 rounded-lg bg-[#0D0E12] border border-white/10 text-[11px] text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                  />
                )}
                {checkedSegmentIds.length >= 2 && (
                  <button
                    type="button"
                    onClick={handleMergeCheckedSegments}
                    className="px-2.5 py-1 rounded-lg bg-[#D4A359]/20 hover:bg-[#D4A359]/30 border border-[#D4A359]/50 text-[11px] font-semibold text-[#E8C587] flex items-center gap-1 cursor-pointer whitespace-nowrap"
                  >
                    <Merge className="w-3 h-3" />
                    <span>Gộp ({checkedSegmentIds.length})</span>
                  </button>
                )}
              </div>
            </div>

            {/* Segment Cards List */}
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
              {segments.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center p-6 text-[#9CA3AF] space-y-2">
                  <Sparkles className="w-8 h-8 text-[#D4A359]/45" />
                  <div className="text-xs font-semibold text-[#E5E7EB]">
                    Chưa có phụ đề nào
                  </div>
                  <p className="text-[11px] max-w-xs leading-relaxed">
                    Chọn ngôn ngữ và nhấn <strong>Start Transcription</strong> để AI Whisper
                    trích xuất âm thanh và tạo phụ đề đồng bộ từng từ ngay trên trình duyệt.
                  </p>
                </div>
              ) : (
                filteredSegments.map((seg, idx) => {
                  const isExpanded = expandedWordSegId === seg.id;
                  const isChecked = checkedSegmentIds.includes(seg.id);
                  const realIndex = segments.findIndex((s) => s.id === seg.id);

                  return (
                    <div
                      key={seg.id}
                      className={`rounded-xl border p-2.5 space-y-2 transition-colors ${
                        isChecked
                          ? 'bg-[#1A1D24] border-[#D4A359]/60'
                          : 'bg-[#14161B] border-white/10'
                      }`}
                    >
                      {/* Top row: index + timestamps + actions */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setCheckedSegmentIds((p) => [...p, seg.id]);
                              } else {
                                setCheckedSegmentIds((p) =>
                                  p.filter((id) => id !== seg.id)
                                );
                              }
                            }}
                            aria-label={`Chọn đoạn ${realIndex + 1}`}
                            className="accent-[#D4A359] cursor-pointer"
                          />
                          <span className="text-[11px] font-mono-tabular font-bold text-[#D4A359]">
                            #{realIndex + 1}
                          </span>
                          <input
                            type="number"
                            step={0.05}
                            min={0}
                            value={seg.start}
                            onChange={(e) =>
                              handleSegmentTimeChange(
                                seg.id,
                                'start',
                                Number(e.target.value)
                              )
                            }
                            aria-label="Thời gian bắt đầu"
                            className="w-16 px-1.5 py-0.5 rounded bg-[#0D0E12] border border-white/10 text-[11px] font-mono-tabular text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                          />
                          <span className="text-[10px] text-[#9CA3AF]">→</span>
                          <input
                            type="number"
                            step={0.05}
                            min={0.1}
                            value={seg.end}
                            onChange={(e) =>
                              handleSegmentTimeChange(
                                seg.id,
                                'end',
                                Number(e.target.value)
                              )
                            }
                            aria-label="Thời gian kết thúc"
                            className="w-16 px-1.5 py-0.5 rounded bg-[#0D0E12] border border-white/10 text-[11px] font-mono-tabular text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                          />
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePlaySegmentPreview(seg)}
                            title="Phát thử đoạn phụ đề này trên trình xem"
                            className="p-1.5 rounded-lg bg-[#1E222B] hover:bg-[#D4A359]/20 text-[#D4A359] cursor-pointer"
                          >
                            <Play className="w-3 h-3" />
                          </button>
                          {idx < filteredSegments.length - 1 && !searchQuery && (
                            <button
                              type="button"
                              onClick={() => handleMergeWithNext(seg.id)}
                              title="Gộp với đoạn tiếp theo"
                              className="p-1.5 rounded-lg bg-[#1E222B] hover:bg-[#282D38] text-[#E5E7EB] cursor-pointer"
                            >
                              <Merge className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleDeleteSegment(seg.id)}
                            title="Xóa đoạn phụ đề"
                            className="p-1.5 rounded-lg bg-[#1E222B] hover:bg-red-500/20 text-red-300 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Editable Text */}
                      <textarea
                        rows={2}
                        value={seg.text}
                        onChange={(e) =>
                          handleSegmentTextChange(seg.id, e.target.value)
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 text-xs text-[#F5F5F7] focus:outline-none focus:border-[#D4A359] resize-none"
                      />

                      {/* Expand Word Alignment Table */}
                      <div className="flex items-center justify-between text-[11px]">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedWordSegId(isExpanded ? null : seg.id)
                          }
                          className="text-[#9CA3AF] hover:text-[#D4A359] flex items-center gap-1 cursor-pointer"
                        >
                          {isExpanded ? (
                            <ChevronUp className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronDown className="w-3.5 h-3.5" />
                          )}
                          <span>
                            Từ & timestamp ({seg.words.length})
                            {seg.hasMissingWordTimestamps
                              ? ' · có từ cần kiểm tra'
                              : ''}
                          </span>
                        </button>
                        {seg.confidence !== null && (
                          <span className="text-[10px] font-mono-tabular text-[#9CA3AF]">
                            Độ tin cậy: {Math.round(seg.confidence * 100)}%
                          </span>
                        )}
                      </div>

                      {isExpanded && (
                        <div className="pt-2 border-t border-white/8 space-y-1.5 max-h-56 overflow-y-auto pr-1">
                          {seg.words.length === 0 ? (
                            <div className="text-[11px] text-[#9CA3AF]">
                              Không có dữ liệu từ cho đoạn này.
                            </div>
                          ) : (
                            seg.words.map((w, wIdx) => (
                              <div
                                key={w.id}
                                className={`grid grid-cols-12 items-center gap-1.5 p-1 rounded-lg text-[11px] ${
                                  w.timestampMissing
                                    ? 'bg-amber-500/10 border border-amber-400/30'
                                    : 'bg-[#0D0E12]'
                                }`}
                              >
                                <input
                                  type="text"
                                  value={w.text}
                                  onChange={(e) =>
                                    handleWordEdit(seg.id, w.id, {
                                      text: e.target.value,
                                    })
                                  }
                                  className="col-span-5 px-2 py-1 rounded bg-[#181B22] border border-white/10 text-[#F5F5F7] focus:outline-none focus:border-[#D4A359]"
                                />
                                <input
                                  type="number"
                                  step={0.02}
                                  min={0}
                                  value={w.start}
                                  onChange={(e) =>
                                    handleWordEdit(seg.id, w.id, {
                                      start: roundTime(Number(e.target.value) || 0),
                                    })
                                  }
                                  className="col-span-3 px-1.5 py-1 rounded bg-[#181B22] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                                />
                                <input
                                  type="number"
                                  step={0.02}
                                  min={0}
                                  value={w.end}
                                  onChange={(e) =>
                                    handleWordEdit(seg.id, w.id, {
                                      end: roundTime(Number(e.target.value) || 0),
                                    })
                                  }
                                  className="col-span-3 px-1.5 py-1 rounded bg-[#181B22] border border-white/10 font-mono-tabular text-[#F5F5F7]"
                                />
                                <div className="col-span-1 flex justify-end">
                                  {wIdx < seg.words.length - 1 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleGroupWithNextWord(seg.id, wIdx)
                                      }
                                      title="Nhóm với từ liền sau (ví dụ ghép từ tiếng Việt)"
                                      className="p-1 rounded hover:bg-[#D4A359]/20 text-[#D4A359] cursor-pointer"
                                    >
                                      <Link2 className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </div>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* RIGHT PANE: Display Mode & Style Controls (3 cols) */}
          <div
            className={`lg:col-span-3 bg-[#14161B] flex flex-col min-h-0 overflow-y-auto p-4 space-y-4 ${
              mobileSection === 'style' ? 'flex-1' : 'hidden lg:flex'
            }`}
          >
            {/* Live WYSIWYG Subtitle Canvas Preview */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-semibold text-[#9CA3AF]">
                <span>Xem trước kiểu phụ đề</span>
                <span className="font-mono-tabular text-[10px] text-[#D4A359]">16:9</span>
              </div>
              <div className="w-full aspect-video rounded-xl overflow-hidden border border-white/12 bg-[#0B0C0E]">
                <canvas
                  ref={stylePreviewCanvasRef}
                  width={960}
                  height={540}
                  className="w-full h-full object-contain block"
                />
              </div>
            </div>

            {/* 3 Subtitle Display Modes */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold text-[#9CA3AF]">
                Chế độ hiển thị phụ đề
              </div>
              <div className="space-y-1.5">
                {(
                  [
                    {
                      id: 'sentence',
                      title: 'Sentence Mode',
                      desc: 'Hiển thị cả câu theo từng đoạn lời thoại.',
                    },
                    {
                      id: 'word',
                      title: 'Word-by-Word Mode',
                      desc: 'Hiển thị từng từ/cụm từ khớp đúng thời điểm đọc.',
                    },
                    {
                      id: 'karaoke',
                      title: 'Karaoke Highlight Mode',
                      desc: 'Hiển thị cả câu và tô màu/phóng nhẹ từ đang đọc.',
                    },
                  ] as Array<{
                    id: SubtitleDisplayMode;
                    title: string;
                    desc: string;
                  }>
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() =>
                      setStyle((prev) => ({ ...prev, displayMode: mode.id }))
                    }
                    className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer ${
                      style.displayMode === mode.id
                        ? 'bg-[#D4A359]/15 border-[#D4A359] text-[#F5F5F7]'
                        : 'bg-[#0D0E12] border-white/10 text-[#D1D5DB] hover:border-white/25'
                    }`}
                  >
                    <div className="text-xs font-semibold">{mode.title}</div>
                    <div className="text-[11px] text-[#9CA3AF] mt-0.5">
                      {mode.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Typography & Colors */}
            <div className="space-y-3 pt-2 border-t border-white/10">
              <div className="grid grid-cols-2 gap-2">
                <div className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">
                    Phông chữ
                  </span>
                  <VisualFontPicker
                    compact
                    value={style.fontFamily}
                    sampleText={segments[0]?.text || 'Phụ đề tiếng Việt rõ nét'}
                    extraFonts={brandKit.fonts}
                    onChange={(nextFont) =>
                      setStyle((p) => ({ ...p, fontFamily: nextFont }))
                    }
                  />
                </div>

                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">
                    Cỡ chữ (px)
                  </span>
                  <input
                    type="number"
                    min={18}
                    max={110}
                    value={style.fontSize}
                    onChange={(e) =>
                      setStyle((p) => ({
                        ...p,
                        fontSize: Math.max(
                          18,
                          Math.min(110, Number(e.target.value) || 44)
                        ),
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 font-mono-tabular text-xs text-[#F5F5F7]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 text-[11px] text-[#D1D5DB]">
                  <span>Màu chữ</span>
                  <input
                    type="color"
                    value={style.color}
                    onChange={(e) =>
                      setStyle((p) => ({ ...p, color: e.target.value }))
                    }
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 text-[11px] text-[#D1D5DB]">
                  <span>Highlight</span>
                  <input
                    type="color"
                    value={style.highlightColor}
                    onChange={(e) =>
                      setStyle((p) => ({ ...p, highlightColor: e.target.value }))
                    }
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                </label>
              </div>

              {style.displayMode === 'karaoke' && (
                <div className="space-y-2">
                  <label className="block">
                    <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                      <span>Phóng từ đang đọc</span>
                      <span className="font-mono-tabular">
                        {style.highlightScale.toFixed(2)}x
                      </span>
                    </div>
                    <input
                      type="range"
                      min={1}
                      max={1.35}
                      step={0.02}
                      value={style.highlightScale}
                      onChange={(e) =>
                        setStyle((p) => ({
                          ...p,
                          highlightScale: parseFloat(e.target.value),
                        }))
                      }
                      className="studio-slider w-full"
                    />
                  </label>

                  <div className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 text-[11px] text-[#D1D5DB]">
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(style.highlightBgColor)}
                        onChange={(e) =>
                          setStyle((p) => ({
                            ...p,
                            highlightBgColor: e.target.checked ? '#1B1E25' : '',
                          }))
                        }
                        className="accent-[#D4A359]"
                      />
                      <span>Nền từ highlight</span>
                    </label>
                    {style.highlightBgColor && (
                      <input
                        type="color"
                        value={style.highlightBgColor}
                        onChange={(e) =>
                          setStyle((p) => ({
                            ...p,
                            highlightBgColor: e.target.value,
                          }))
                        }
                        className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                      />
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <label className="flex items-center justify-between px-2.5 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 text-[11px] text-[#D1D5DB]">
                  <span>Màu nền</span>
                  <input
                    type="color"
                    value={style.backgroundColor}
                    onChange={(e) =>
                      setStyle((p) => ({ ...p, backgroundColor: e.target.value }))
                    }
                    className="w-6 h-6 bg-transparent border-0 cursor-pointer"
                  />
                </label>

                <label className="block">
                  <span className="text-[11px] text-[#9CA3AF] block mb-1">
                    Hiệu ứng
                  </span>
                  <select
                    value={style.animation}
                    onChange={(e) =>
                      setStyle((p) => ({
                        ...p,
                        animation: e.target.value as SubtitleAnimation,
                      }))
                    }
                    className="w-full px-2 py-1.5 rounded-lg bg-[#0D0E12] border border-white/10 text-xs text-[#F5F5F7]"
                  >
                    <option value="none">Không</option>
                    <option value="fade">Fade nhẹ</option>
                    <option value="pop">Pop nảy</option>
                    <option value="slide_up">Trượt lên</option>
                  </select>
                </label>
              </div>

              <label className="block">
                <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                  <span>Độ đậm nền phụ đề</span>
                  <span className="font-mono-tabular">
                    {Math.round(style.backgroundOpacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={style.backgroundOpacity}
                  onChange={(e) =>
                    setStyle((p) => ({
                      ...p,
                      backgroundOpacity: parseFloat(e.target.value),
                    }))
                  }
                  className="studio-slider w-full"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                    <span>Vị trí Y (%)</span>
                    <span className="font-mono-tabular">{style.y}%</span>
                  </div>
                  <input
                    type="range"
                    min={10}
                    max={92}
                    step={1}
                    value={style.y}
                    onChange={(e) =>
                      setStyle((p) => ({ ...p, y: Number(e.target.value) }))
                    }
                    className="studio-slider w-full"
                  />
                </label>

                <label className="block">
                  <div className="flex justify-between text-[11px] text-[#9CA3AF] mb-1">
                    <span>Giãn dòng</span>
                    <span className="font-mono-tabular">
                      {style.lineHeight.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.15}
                    max={1.85}
                    step={0.05}
                    value={style.lineHeight}
                    onChange={(e) =>
                      setStyle((p) => ({
                        ...p,
                        lineHeight: parseFloat(e.target.value),
                      }))
                    }
                    className="studio-slider w-full"
                  />
                </label>
              </div>

              {/* Drop Shadow */}
              <div className="pt-2 border-t border-white/10">
                <TextEffectsEditor
                  compact
                  brandColors={brandKit.colors}
                  title="Đổ bóng chữ (Drop Shadow)"
                  strokes={style.strokes}
                  textShadow={style.textShadow}
                  onChange={({ strokes, textShadow }) =>
                    setStyle((p) => ({
                      ...p,
                      strokes: cloneTextStrokes(strokes) ?? [],
                      textShadow:
                        cloneTextShadow(textShadow) ?? DEFAULT_SUBTITLE_STYLE.textShadow,
                    }))
                  }
                />
              </div>

              {/* Export Subtitle Files */}
              <div className="pt-2 border-t border-white/10 space-y-2">
                <div className="text-[11px] font-semibold text-[#9CA3AF] flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Xuất tệp phụ đề</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['srt', 'vtt', 'ass', 'json'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={segments.length === 0}
                      onClick={() => handleExportSubtitle(fmt)}
                      className="min-h-[34px] rounded-lg bg-[#0D0E12] hover:bg-[#1E222B] disabled:opacity-40 border border-white/12 text-[11px] font-mono-tabular font-semibold uppercase text-[#E5E7EB] cursor-pointer"
                    >
                      .{fmt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="px-4 py-3 bg-[#14161B] border-t border-white/10 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <label className="flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
            <input
              type="checkbox"
              checked={replaceExisting}
              onChange={(e) => setReplaceExisting(e.target.checked)}
              className="accent-[#D4A359]"
            />
            <span>Thay thế phụ đề AI hiện có trên Track Phụ đề</span>
          </label>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-medium text-[#E5E7EB] cursor-pointer"
            >
              Đóng
            </button>
            <button
              type="button"
              disabled={segments.length === 0}
              onClick={handleApplyToTimeline}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-[#0B0C0E] flex items-center gap-1.5 cursor-pointer"
            >
              <Layers className="w-4 h-4" />
              <span>Đưa phụ đề lên Timeline ({segments.length} đoạn)</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
