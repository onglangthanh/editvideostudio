import {
  AspectRatio,
  CaptionClipPayload,
  CaptionWord,
  TextClip,
  TimelineClip,
} from '../types/studio';
import { generateId, roundTime } from '../utils/timecode';
import {
  DEFAULT_SUBTITLE_STYLE,
  SubtitleSegment,
  SubtitleStyleConfig,
} from './types';

const SENTENCE_END_REGEX = /[.?!…]+["'”’)]*$/;
const CLAUSE_PAUSE_REGEX = /[,;:]+["'”’)]*$/;

/**
 * Joins words into natural text while preserving punctuation spacing.
 */
export function joinWordsToText(words: CaptionWord[]): string {
  return words
    .map((w) => w.text.trim())
    .filter(Boolean)
    .join(' ')
    .replace(/\s+([.,!?;:…])/g, '$1')
    .trim();
}

/**
 * Groups aligned CaptionWords into readable subtitle segments based on:
 * - Natural speech pauses (> 0.65s)
 * - Sentence-ending punctuation
 * - Aspect-ratio aware character and word budgets
 */
export function generateSubtitleSegmentsFromWords(
  words: CaptionWord[],
  aspectRatio: AspectRatio,
  detectedLanguage?: string
): SubtitleSegment[] {
  if (words.length === 0) return [];

  const maxChars = aspectRatio === '9:16' ? 32 : aspectRatio === '1:1' ? 40 : 54;
  const maxWords = aspectRatio === '9:16' ? 8 : aspectRatio === '1:1' ? 10 : 14;
  const maxDurationSec = 5.2;
  const pauseSplitSec = 0.65;

  const segments: SubtitleSegment[] = [];
  let bucket: CaptionWord[] = [];

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const start = roundTime(Math.max(0, bucket[0].start));
    const lastWord = bucket[bucket.length - 1];
    const end = roundTime(Math.max(start + 0.25, lastWord.end));
    const confValues = bucket
      .map((w) => w.confidence)
      .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
    const avgConfidence =
      confValues.length > 0
        ? confValues.reduce((s, v) => s + v, 0) / confValues.length
        : null;

    segments.push({
      id: generateId('sub'),
      text: joinWordsToText(bucket),
      start,
      end,
      words: bucket.map((w) => ({ ...w })),
      language: detectedLanguage,
      confidence: avgConfidence,
      hasMissingWordTimestamps: bucket.some((w) => Boolean(w.timestampMissing)),
    });
    bucket = [];
  };

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    if (bucket.length > 0) {
      const prev = bucket[bucket.length - 1];
      const gap = word.start - prev.end;
      const currentTextLen = joinWordsToText(bucket).length + word.text.length + 1;
      const currentDur = word.end - bucket[0].start;

      if (gap >= pauseSplitSec) {
        flushBucket();
      } else if (SENTENCE_END_REGEX.test(prev.text)) {
        flushBucket();
      } else if (
        CLAUSE_PAUSE_REGEX.test(prev.text) &&
        (bucket.length >= Math.floor(maxWords * 0.6) || currentTextLen > maxChars * 0.72)
      ) {
        flushBucket();
      } else if (
        bucket.length >= maxWords ||
        currentTextLen > maxChars ||
        currentDur > maxDurationSec
      ) {
        flushBucket();
      }
    }
    bucket.push(word);
  }

  flushBucket();

  // Ensure segments never overlap chronologically
  for (let i = 1; i < segments.length; i++) {
    if (segments[i].start < segments[i - 1].end) {
      const mid = roundTime((segments[i - 1].end + segments[i].start) / 2);
      if (mid > segments[i - 1].start + 0.15 && segments[i].end - mid >= 0.15) {
        segments[i - 1].end = mid;
        segments[i].start = mid;
      } else {
        segments[i].start = segments[i - 1].end;
        if (segments[i].end <= segments[i].start) {
          segments[i].end = roundTime(segments[i].start + 0.25);
        }
      }
    }
  }

  return segments;
}

/**
 * Converts SubtitleSegment[] to real timeline TextClip[] placed on track_subtitle.
 */
export function subtitleSegmentsToTimelineClips(
  segments: SubtitleSegment[],
  style: SubtitleStyleConfig
): TextClip[] {
  return segments.map((seg, idx) => {
    const startTime = roundTime(Math.max(0, seg.start));
    const duration = roundTime(Math.max(0.25, seg.end - seg.start));
    const normalizedWords: CaptionWord[] = seg.words.map((w) => ({
      ...w,
      start: roundTime(Math.max(startTime, w.start)),
      end: roundTime(Math.max(startTime + 0.05, Math.min(startTime + duration, w.end))),
    }));

    return {
      id: generateId('subclip'),
      trackId: 'track_subtitle',
      type: 'text',
      name: `Phụ đề #${idx + 1}`,
      startTime,
      duration,
      inPoint: 0,
      outPoint: duration,
      text: seg.text,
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
      fadeIn: style.fadeIn,
      fadeOut: style.fadeOut,
      strokes: style.strokes?.map((s) => ({ ...s })),
      textShadow: style.textShadow ? { ...style.textShadow } : undefined,
      captionData: {
        displayMode: style.displayMode,
        words: normalizedWords,
        highlightColor: style.highlightColor,
        highlightBgColor: style.highlightBgColor || undefined,
        highlightScale: style.highlightScale,
        lineHeight: style.lineHeight,
        animation: style.animation,
        language: seg.language,
        strokes: style.strokes?.map((s) => ({ ...s })),
        textShadow: style.textShadow ? { ...style.textShadow } : undefined,
      },
    };
  });
}

/**
 * Extracts editable SubtitleSegments from existing timeline subtitle clips.
 */
export function timelineClipsToSubtitleSegments(
  clips: TimelineClip[]
): { segments: SubtitleSegment[]; style: Partial<SubtitleStyleConfig> } {
  const subClips = clips
    .filter((c): c is TextClip => c.type === 'text' && Boolean(c.captionData))
    .sort((a, b) => a.startTime - b.startTime);

  if (subClips.length === 0) {
    return { segments: [], style: {} };
  }

  const first = subClips[0];
  const style: Partial<SubtitleStyleConfig> = {
    displayMode: first.captionData?.displayMode ?? DEFAULT_SUBTITLE_STYLE.displayMode,
    fontFamily: first.fontFamily,
    fontSize: first.fontSize,
    fontWeight: first.fontWeight,
    color: first.color,
    highlightColor:
      first.captionData?.highlightColor ?? DEFAULT_SUBTITLE_STYLE.highlightColor,
    highlightBgColor: first.captionData?.highlightBgColor ?? '',
    highlightScale:
      first.captionData?.highlightScale ?? DEFAULT_SUBTITLE_STYLE.highlightScale,
    backgroundColor: first.backgroundColor,
    backgroundOpacity: first.backgroundOpacity,
    lineHeight: first.captionData?.lineHeight ?? DEFAULT_SUBTITLE_STYLE.lineHeight,
    animation: first.captionData?.animation ?? DEFAULT_SUBTITLE_STYLE.animation,
    x: first.x,
    y: first.y,
    maxWidthPercent: first.maxWidthPercent,
    textAlign: first.textAlign,
    fadeIn: first.fadeIn,
    fadeOut: first.fadeOut,
    strokes: (first.strokes ?? first.captionData?.strokes ?? []).map((s) => ({ ...s })),
    textShadow:
      first.textShadow ?? first.captionData?.textShadow
        ? { ...(first.textShadow ?? first.captionData?.textShadow)! }
        : { ...DEFAULT_SUBTITLE_STYLE.textShadow },
  };

  const segments: SubtitleSegment[] = subClips.map((c) => {
    const words = (c.captionData?.words ?? []).map((w) => ({ ...w }));
    const confValues = words
      .map((w) => w.confidence)
      .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    return {
      id: c.id,
      text: c.text,
      start: roundTime(c.startTime),
      end: roundTime(c.startTime + c.duration),
      words,
      language: c.captionData?.language,
      confidence:
        confValues.length > 0
          ? confValues.reduce((s, v) => s + v, 0) / confValues.length
          : null,
      hasMissingWordTimestamps: words.some((w) => Boolean(w.timestampMissing)),
    };
  });

  return { segments, style };
}

/**
 * Shifts all CaptionWords inside a subtitle clip when the clip moves on the timeline.
 */
export function shiftSubtitleClipWords(clip: TextClip, nextStartTime: number): TextClip {
  if (!clip.captionData) return { ...clip, startTime: nextStartTime };
  const delta = roundTime(nextStartTime - clip.startTime);
  if (Math.abs(delta) < 0.0005) {
    return { ...clip, startTime: nextStartTime };
  }
  return {
    ...clip,
    startTime: nextStartTime,
    captionData: {
      ...clip.captionData,
      words: clip.captionData.words.map((w) => ({
        ...w,
        start: roundTime(Math.max(0, w.start + delta)),
        end: roundTime(Math.max(0.05, w.end + delta)),
      })),
    },
  };
}

/**
 * Splits a subtitle TextClip cleanly at timeline time `splitTimeSec`,
 * partitioning `captionData.words` and rebuilding text for both halves.
 */
export function splitSubtitleClipAtTime(
  clip: TextClip,
  splitTimeSec: number,
  secondClipId: string
): [TextClip, TextClip] {
  const firstDuration = roundTime(splitTimeSec - clip.startTime);
  const secondDuration = roundTime(clip.duration - firstDuration);

  if (!clip.captionData) {
    const first: TextClip = {
      ...clip,
      duration: firstDuration,
      outPoint: roundTime(clip.inPoint + firstDuration),
    };
    const second: TextClip = {
      ...clip,
      id: secondClipId,
      startTime: splitTimeSec,
      duration: secondDuration,
      inPoint: roundTime(clip.inPoint + firstDuration),
      outPoint: clip.outPoint,
    };
    return [first, second];
  }

  const leftWords: CaptionWord[] = [];
  const rightWords: CaptionWord[] = [];

  for (const w of clip.captionData.words) {
    const mid = (w.start + w.end) / 2;
    if (mid <= splitTimeSec) {
      leftWords.push({
        ...w,
        end: roundTime(Math.min(splitTimeSec, w.end)),
      });
    } else {
      rightWords.push({
        ...w,
        start: roundTime(Math.max(splitTimeSec, w.start)),
      });
    }
  }

  const first: TextClip = {
    ...clip,
    duration: firstDuration,
    outPoint: roundTime(clip.inPoint + firstDuration),
    text: leftWords.length > 0 ? joinWordsToText(leftWords) : clip.text,
    captionData: {
      ...clip.captionData,
      words: leftWords,
    },
  };

  const second: TextClip = {
    ...clip,
    id: secondClipId,
    name: `${clip.name} (b)`,
    startTime: splitTimeSec,
    duration: secondDuration,
    inPoint: roundTime(clip.inPoint + firstDuration),
    outPoint: clip.outPoint,
    text: rightWords.length > 0 ? joinWordsToText(rightWords) : clip.text,
    captionData: {
      ...clip.captionData,
      words: rightWords,
    },
  };

  return [first, second];
}

/**
 * Merges 2 or more subtitle clips into one contiguous TextClip with combined words & text.
 */
export function mergeSubtitleClipsList(clipsToMerge: TextClip[]): TextClip | null {
  const sorted = [...clipsToMerge]
    .filter((c) => !c.locked && Boolean(c.captionData))
    .sort((a, b) => a.startTime - b.startTime);

  if (sorted.length < 2) return null;

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const startTime = roundTime(first.startTime);
  const endTime = roundTime(Math.max(...sorted.map((c) => c.startTime + c.duration)));
  const duration = roundTime(Math.max(0.25, endTime - startTime));

  const combinedWords: CaptionWord[] = sorted.flatMap((c) =>
    (c.captionData?.words ?? []).map((w) => ({ ...w }))
  );

  const combinedText =
    combinedWords.length > 0
      ? joinWordsToText(combinedWords)
      : sorted
          .map((c) => c.text.trim())
          .filter(Boolean)
          .join(' ');

  return {
    ...first,
    startTime,
    duration,
    inPoint: 0,
    outPoint: duration,
    text: combinedText,
    name: first.name || `Phụ đề (${sorted.length} đoạn)`,
    captionData: {
      ...first.captionData!,
      words: combinedWords,
    },
  };
}

/**
 * Groups consecutive tokens inside a segment into a single compound unit
 * (useful for Vietnamese multi-syllable words like "ván" + "ép" -> "ván ép").
 */
export function groupWordsInSegment(
  segment: SubtitleSegment,
  startWordIdx: number,
  endWordIdx: number
): SubtitleSegment {
  if (
    startWordIdx < 0 ||
    endWordIdx >= segment.words.length ||
    endWordIdx <= startWordIdx
  ) {
    return segment;
  }

  const slice = segment.words.slice(startWordIdx, endWordIdx + 1);
  const confs = slice
    .map((w) => w.confidence)
    .filter((c): c is number => typeof c === 'number' && Number.isFinite(c));
  const mergedWord: CaptionWord = {
    id: generateId('cw'),
    text: joinWordsToText(slice),
    start: slice[0].start,
    end: slice[slice.length - 1].end,
    confidence:
      confs.length > 0 ? confs.reduce((s, v) => s + v, 0) / confs.length : null,
    timestampMissing: slice.some((w) => Boolean(w.timestampMissing)) || undefined,
  };

  const nextWords = [
    ...segment.words.slice(0, startWordIdx),
    mergedWord,
    ...segment.words.slice(endWordIdx + 1),
  ];

  return {
    ...segment,
    words: nextWords,
    text: joinWordsToText(nextWords),
  };
}

/**
 * Re-synchronizes `captionData.words` when a subtitle clip's `text` is edited
 * so Karaoke / Word-by-Word renderers immediately reflect the edited text.
 */
export function syncCaptionWordsWithText(
  captionData: CaptionClipPayload,
  nextText: string,
  clipStartTime: number,
  clipDuration: number
): CaptionClipPayload {
  const tokens = nextText
    .replace(/\r?\n/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  const oldWords = captionData.words ?? [];
  const safeStart = roundTime(Math.max(0, clipStartTime));
  const safeDur = Math.max(0.2, clipDuration);
  const clipEnd = roundTime(safeStart + safeDur);

  if (tokens.length === 0) {
    return {
      ...captionData,
      words: [],
    };
  }

  let nextWords: CaptionWord[];
  if (oldWords.length === tokens.length) {
    nextWords = tokens.map((tok, i) => ({
      ...oldWords[i],
      text: tok,
    }));
  } else {
    const spanStart =
      oldWords.length > 0 ? Math.max(safeStart, oldWords[0].start) : safeStart;
    const spanEnd =
      oldWords.length > 0
        ? Math.max(spanStart + 0.2, Math.min(clipEnd, oldWords[oldWords.length - 1].end))
        : clipEnd;
    const spanDur = Math.max(0.2, spanEnd - spanStart);
    const totalChars = Math.max(1, tokens.reduce((sum, t) => sum + t.length, 0));
    let cursor = spanStart;

    nextWords = tokens.map((tok, idx) => {
      const share = (tok.length / totalChars) * spanDur;
      const wStart = roundTime(cursor);
      const wEnd =
        idx === tokens.length - 1
          ? roundTime(spanEnd)
          : roundTime(Math.min(spanEnd, cursor + Math.max(0.06, share)));
      cursor = wEnd;
      return {
        id: oldWords[idx]?.id ?? generateId('cw'),
        text: tok,
        start: wStart,
        end: Math.max(roundTime(wStart + 0.05), wEnd),
        confidence: oldWords[idx]?.confidence ?? null,
      };
    });
  }

  return {
    ...captionData,
    words: nextWords,
  };
}
