import { CaptionWord } from '../types/studio';
import { generateId, roundTime } from '../utils/timecode';
import { ChunkTranscriptionResult, WhisperRawWordChunk } from './types';

function normalizeWordForCompare(str: string): string {
  return str
    .toLowerCase()
    .replace(/[.,!?;:'"“”‘’()[\]{}…—–-]+/g, '')
    .trim();
}

/**
 * Parses Whisper's `return_timestamps: "word"` output chunks for a single audio window.
 * Preserves original recognized word text and exact Whisper timestamps.
 * Never fabricates uniform timestamps if Whisper omits or outputs invalid timestamps—
 * instead flags them with `timestampMissing: true` for review/manual editing.
 */
export function parseWhisperChunkWords(
  rawChunks: WhisperRawWordChunk[],
  chunkStartSec: number,
  chunkEndSec: number
): CaptionWord[] {
  const words: CaptionWord[] = [];
  let prevValidEnd = chunkStartSec;

  for (let i = 0; i < rawChunks.length; i++) {
    const item = rawChunks[i];
    const rawText = (item.text ?? '').replace(/\s+/g, ' ').trim();
    if (!rawText) continue;

    // Whisper occasionally emits special tokens like <|...|>
    if (/^<\|.*\|>$/.test(rawText)) continue;

    const ts = item.timestamp;
    const rawStart = Array.isArray(ts) ? ts[0] : null;
    const rawEnd = Array.isArray(ts) ? ts[1] : null;

    const hasValidStart =
      typeof rawStart === 'number' && Number.isFinite(rawStart) && rawStart >= 0;
    const hasValidEnd =
      typeof rawEnd === 'number' && Number.isFinite(rawEnd) && rawEnd >= 0;

    let absStart: number;
    let absEnd: number;
    let timestampMissing = false;

    if (hasValidStart && hasValidEnd) {
      absStart = roundTime(chunkStartSec + rawStart);
      absEnd = roundTime(chunkStartSec + rawEnd);
      if (absEnd < absStart) {
        absEnd = roundTime(absStart + 0.08);
        timestampMissing = true;
      } else if (absEnd === absStart) {
        absEnd = roundTime(absStart + 0.08);
      }
      prevValidEnd = absEnd;
    } else if (hasValidStart && !hasValidEnd) {
      absStart = roundTime(chunkStartSec + rawStart);
      absEnd = roundTime(Math.min(chunkEndSec, absStart + 0.25));
      timestampMissing = true;
      prevValidEnd = absEnd;
    } else {
      timestampMissing = true;
      absStart = roundTime(prevValidEnd);
      absEnd = roundTime(Math.min(chunkEndSec, absStart + 0.25));
      prevValidEnd = absEnd;
    }

    words.push({
      id: generateId('cw'),
      text: rawText,
      start: absStart,
      end: absEnd,
      confidence:
        typeof item.confidence === 'number' && Number.isFinite(item.confidence)
          ? item.confidence
          : null,
      timestampMissing: timestampMissing || undefined,
    });
  }

  return words;
}

/**
 * Merges consecutive overlapping chunk transcriptions cleanly without duplicate words,
 * content loss, out-of-order timestamps, or lost punctuation.
 */
export function mergeOverlappingChunkWords(
  chunkResults: ChunkTranscriptionResult[]
): CaptionWord[] {
  if (chunkResults.length === 0) return [];

  const sortedChunks = [...chunkResults].sort((a, b) => a.chunkIndex - b.chunkIndex);
  let merged = parseWhisperChunkWords(
    sortedChunks[0].words,
    sortedChunks[0].startTimeSec,
    sortedChunks[0].endTimeSec
  );

  for (let cIdx = 1; cIdx < sortedChunks.length; cIdx++) {
    const prevChunk = sortedChunks[cIdx - 1];
    const currChunk = sortedChunks[cIdx];
    const currWords = parseWhisperChunkWords(
      currChunk.words,
      currChunk.startTimeSec,
      currChunk.endTimeSec
    );

    if (currWords.length === 0) continue;
    if (merged.length === 0) {
      merged = currWords;
      continue;
    }

    const overlapStart = currChunk.startTimeSec;
    const overlapEnd = prevChunk.endTimeSec;
    const overlapMid = (overlapStart + overlapEnd) / 2;

    // 1. Try fuzzy token sequence alignment inside the overlap zone
    const prevTailIndices: number[] = [];
    for (let i = Math.max(0, merged.length - 28); i < merged.length; i++) {
      if (merged[i].end >= overlapStart - 0.8) {
        prevTailIndices.push(i);
      }
    }

    const currHeadLimit = Math.min(currWords.length, 28);
    let bestMatchLen = 0;
    let bestPrevCutIdx = -1; // cut merged BEFORE this index
    let bestCurrStartIdx = 0; // resume currWords FROM this index

    for (let pPos = 0; pPos < prevTailIndices.length; pPos++) {
      const mIdx = prevTailIndices[pPos];
      const maxProbe = Math.min(prevTailIndices.length - pPos, currHeadLimit);

      for (let cPos = 0; cPos < currHeadLimit; cPos++) {
        // Require words to be reasonably close in time (< 2.5s drift)
        if (Math.abs(merged[mIdx].start - currWords[cPos].start) > 2.5) continue;

        let matchLen = 0;
        while (
          matchLen < maxProbe &&
          cPos + matchLen < currWords.length &&
          normalizeWordForCompare(merged[mIdx + matchLen].text) !== '' &&
          normalizeWordForCompare(merged[mIdx + matchLen].text) ===
            normalizeWordForCompare(currWords[cPos + matchLen].text)
        ) {
          matchLen++;
        }

        if (matchLen >= 2 && matchLen > bestMatchLen) {
          bestMatchLen = matchLen;
          // Prefer keeping merged up to the middle of the matched sequence,
          // so we preserve trailing punctuation of earlier words & leading clarity of later chunk
          const splitOffset = Math.floor(matchLen / 2);
          bestPrevCutIdx = mIdx + splitOffset;
          bestCurrStartIdx = cPos + splitOffset;
        }
      }
    }

    if (bestMatchLen >= 2 && bestPrevCutIdx !== -1) {
      merged = [
        ...merged.slice(0, bestPrevCutIdx),
        ...currWords.slice(bestCurrStartIdx),
      ];
    } else {
      // 2. Fallback to overlap midpoint cut if no >=2-word fuzzy match was found
      const cutPrev = merged.filter((w) => (w.start + w.end) / 2 <= overlapMid);
      const keepCurr = currWords.filter((w) => (w.start + w.end) / 2 > overlapMid);

      // Deduplicate boundary single word if identical right across midpoint
      const lastPrev = cutPrev[cutPrev.length - 1];
      const firstCurr = keepCurr[0];
      if (
        lastPrev &&
        firstCurr &&
        normalizeWordForCompare(lastPrev.text) === normalizeWordForCompare(firstCurr.text) &&
        Math.abs(lastPrev.start - firstCurr.start) < 1.2
      ) {
        keepCurr.shift();
      }
      merged = [...cutPrev, ...keepCurr];
    }
  }

  // Ensure monotonic chronological ordering without distorting valid durations
  const ordered: CaptionWord[] = [];
  for (const w of merged) {
    const prev = ordered[ordered.length - 1];
    if (prev && w.start < prev.start) {
      ordered.push({
        ...w,
        start: prev.end,
        end: roundTime(Math.max(prev.end + 0.06, w.end)),
        timestampMissing: true,
      });
    } else {
      ordered.push(w);
    }
  }

  return ordered;
}
