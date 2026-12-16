import { MotionTextStyle } from '../types';

export type Canvas2DLikeContext =
  | CanvasRenderingContext2D
  | OffscreenCanvasRenderingContext2D;

const graphemeSegmenter: Intl.Segmenter | null =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter('vi', { granularity: 'grapheme' })
    : null;

export function normalizeVietnameseText(raw: string): string {
  return (raw ?? '').normalize('NFC');
}

export function splitGraphemes(text: string): string[] {
  const nfc = normalizeVietnameseText(text);
  if (!nfc) return [];
  if (graphemeSegmenter) {
    return Array.from(graphemeSegmenter.segment(nfc), (s) => s.segment);
  }
  return Array.from(nfc);
}

export function clampTextMaxChars(text: string, maxChars?: number): string {
  const nfc = normalizeVietnameseText(text);
  if (!maxChars || maxChars <= 0) return nfc;
  const graphemes = splitGraphemes(nfc);
  if (graphemes.length <= maxChars) return nfc;
  return graphemes.slice(0, maxChars).join('');
}

export function applyTextTransform(
  text: string,
  transform?: MotionTextStyle['textTransform']
): string {
  const nfc = normalizeVietnameseText(text);
  if (transform === 'uppercase') return nfc.toLocaleUpperCase('vi-VN');
  if (transform === 'lowercase') return nfc.toLocaleLowerCase('vi-VN');
  return nfc;
}

export function buildCanvasFontString(
  weight: string,
  sizePx: number,
  fontFamily: string
): string {
  const cleanFamily = fontFamily.replace(/["']/g, '').trim() || 'Be Vietnam Pro';
  return `${weight} ${Math.max(1, sizePx).toFixed(2)}px "${cleanFamily}", "Be Vietnam Pro", "Plus Jakarta Sans", sans-serif`;
}

export function measureTextWidthWithTracking(
  ctx: Canvas2DLikeContext,
  text: string,
  letterSpacingPx: number
): number {
  if (!text) return 0;
  const graphemes = splitGraphemes(text);
  if (graphemes.length <= 1 || Math.abs(letterSpacingPx) < 0.05) {
    return ctx.measureText(text).width;
  }
  let total = 0;
  for (let i = 0; i < graphemes.length; i++) {
    total += ctx.measureText(graphemes[i]).width;
    if (i < graphemes.length - 1) total += letterSpacingPx;
  }
  return Math.max(0, total);
}

export function wrapVietnameseLines(
  ctx: Canvas2DLikeContext,
  rawText: string,
  maxWidthPx: number,
  letterSpacingPx: number,
  autoWrap: boolean,
  overflow: 'clip' | 'ellipsis' | 'wrap' = 'wrap'
): string[] {
  const paragraphs = normalizeVietnameseText(rawText).split(/\r?\n/);
  const lines: string[] = [];
  const safeMaxW = Math.max(24, maxWidthPx);

  for (const para of paragraphs) {
    const trimmed = para.trimEnd();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    if (!autoWrap) {
      if (overflow === 'ellipsis' && measureTextWidthWithTracking(ctx, trimmed, letterSpacingPx) > safeMaxW) {
        const glyphs = splitGraphemes(trimmed);
        let acc = '';
        for (const g of glyphs) {
          const next = acc + g;
          if (measureTextWidthWithTracking(ctx, next + '…', letterSpacingPx) > safeMaxW) {
            break;
          }
          acc = next;
        }
        lines.push((acc || glyphs[0] || '') + '…');
      } else {
        lines.push(trimmed);
      }
      continue;
    }

    const words = trimmed.split(/\s+/).filter(Boolean);
    let currentLine = '';

    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      if (measureTextWidthWithTracking(ctx, candidate, letterSpacingPx) <= safeMaxW) {
        currentLine = candidate;
        continue;
      }

      if (currentLine) {
        lines.push(currentLine);
        currentLine = '';
      }

      // Single word longer than safeMaxW -> break by grapheme
      if (measureTextWidthWithTracking(ctx, word, letterSpacingPx) > safeMaxW) {
        const glyphs = splitGraphemes(word);
        let chunk = '';
        for (const g of glyphs) {
          const nextChunk = chunk + g;
          if (
            chunk &&
            measureTextWidthWithTracking(ctx, nextChunk, letterSpacingPx) > safeMaxW
          ) {
            lines.push(chunk);
            chunk = g;
          } else {
            chunk = nextChunk;
          }
        }
        currentLine = chunk;
      } else {
        currentLine = word;
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines.length > 0 ? lines : [''];
}

export interface StaggerGlyphUnit {
  text: string;
  x: number; // relative to line start
  width: number;
  unitIndex: number;
  lineIndex: number;
}

export interface MeasuredTextLayout {
  fontSizePx: number;
  lineHeightPx: number;
  letterSpacingPx: number;
  lines: string[];
  lineWidths: number[];
  totalWidth: number;
  totalHeight: number;
  fontString: string;
  unitsByLine: StaggerGlyphUnit[][];
  totalUnits: number;
}

export function layoutMotionText(
  ctx: Canvas2DLikeContext,
  textStyle: MotionTextStyle,
  overrideText: string | undefined,
  boxWidthPx: number,
  boxHeightPx: number,
  scaleFactor: number,
  fontSizeScale = 1,
  extraTrackingPx = 0
): MeasuredTextLayout {
  const raw = overrideText !== undefined ? overrideText : textStyle.text;
  const clamped = clampTextMaxChars(raw, textStyle.maxChars);
  const transformed = applyTextTransform(clamped, textStyle.textTransform);

  const padX = (textStyle.paddingX ?? 0) * scaleFactor;
  const padY = (textStyle.paddingY ?? 0) * scaleFactor;
  const availW = Math.max(24, boxWidthPx - padX * 2);
  const availH = Math.max(16, boxHeightPx - padY * 2);
  const trackingPx = (textStyle.letterSpacingPx * scaleFactor + extraTrackingPx * scaleFactor);
  const baseFontPx = Math.max(11, textStyle.fontSize * scaleFactor * fontSizeScale);
  const autoWrap = textStyle.autoWrap ?? true;
  const autoFit = textStyle.autoFit ?? true;
  const lineHeightMul = textStyle.lineHeight || 1.2;

  const measureAtFontSize = (sizePx: number) => {
    const fontStr = buildCanvasFontString(textStyle.fontWeight, sizePx, textStyle.fontFamily);
    ctx.font = fontStr;
    const lines = wrapVietnameseLines(
      ctx,
      transformed,
      availW,
      trackingPx,
      autoWrap,
      textStyle.overflow ?? 'wrap'
    );
    const lineWidths = lines.map((line) =>
      measureTextWidthWithTracking(ctx, line, trackingPx)
    );
    const maxLineW = lineWidths.reduce((m, w) => Math.max(m, w), 0);
    const lhPx = sizePx * lineHeightMul;
    const totalH = lines.length * lhPx;
    return { fontStr, lines, lineWidths, maxLineW, lhPx, totalH };
  };

  let chosenSize = baseFontPx;
  let measured = measureAtFontSize(chosenSize);

  if (autoFit && (measured.maxLineW > availW + 1 || measured.totalH > availH + 1)) {
    let lo = Math.max(11, baseFontPx * 0.28);
    let hi = baseFontPx;
    let bestSize = lo;
    let bestMeasured = measureAtFontSize(lo);

    for (let iter = 0; iter < 10; iter++) {
      const mid = (lo + hi) * 0.5;
      const m = measureAtFontSize(mid);
      const fits = m.maxLineW <= availW + 1 && m.totalH <= availH + 1;
      if (fits) {
        bestSize = mid;
        bestMeasured = m;
        lo = mid;
      } else {
        hi = mid;
      }
    }
    chosenSize = bestSize;
    measured = bestMeasured;
  }

  ctx.font = measured.fontStr;
  const staggerMode = textStyle.staggerMode ?? 'none';
  const unitsByLine: StaggerGlyphUnit[][] = [];
  let unitCounter = 0;

  for (let lineIdx = 0; lineIdx < measured.lines.length; lineIdx++) {
    const line = measured.lines[lineIdx];
    const lineUnits: StaggerGlyphUnit[] = [];

    if (staggerMode === 'char') {
      const glyphs = splitGraphemes(line);
      let cursorX = 0;
      for (let gIdx = 0; gIdx < glyphs.length; gIdx++) {
        const g = glyphs[gIdx];
        const gw = ctx.measureText(g).width;
        lineUnits.push({
          text: g,
          x: cursorX,
          width: gw,
          unitIndex: unitCounter++,
          lineIndex: lineIdx,
        });
        cursorX += gw + trackingPx;
      }
    } else if (staggerMode === 'word') {
      const tokens = line.split(/(\s+)/).filter((t) => t.length > 0);
      let cursorX = 0;
      for (const tok of tokens) {
        const tw = measureTextWidthWithTracking(ctx, tok, trackingPx);
        const isSpace = /^\s+$/.test(tok);
        lineUnits.push({
          text: tok,
          x: cursorX,
          width: tw,
          unitIndex: isSpace ? Math.max(0, unitCounter - 1) : unitCounter++,
          lineIndex: lineIdx,
        });
        cursorX += tw + (tokens.length > 1 ? trackingPx : 0);
      }
    } else {
      // 'line' or 'none'
      const lw = measured.lineWidths[lineIdx];
      lineUnits.push({
        text: line,
        x: 0,
        width: lw,
        unitIndex: staggerMode === 'line' ? lineIdx : 0,
        lineIndex: lineIdx,
      });
      if (staggerMode === 'line') {
        unitCounter++;
      }
    }
    unitsByLine.push(lineUnits);
  }

  if (staggerMode === 'none') {
    unitCounter = 1;
  }

  return {
    fontSizePx: chosenSize,
    lineHeightPx: measured.lhPx,
    letterSpacingPx: trackingPx,
    lines: measured.lines,
    lineWidths: measured.lineWidths,
    totalWidth: measured.lineWidths.reduce((m, w) => Math.max(m, w), 0),
    totalHeight: measured.totalH,
    fontString: measured.fontStr,
    unitsByLine,
    totalUnits: Math.max(1, unitCounter),
  };
}
