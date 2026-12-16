import { CaptionWord, TextClip } from '../types/studio';
import { drawStyledTextRun } from '../utils/textEffectRenderer';

export interface SubtitleBoxMetrics {
  boxX: number;
  boxY: number;
  boxW: number;
  boxH: number;
}

type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function drawRoundedRect(
  ctx: Canvas2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const safeW = Math.max(0, w);
  const safeH = Math.max(0, h);
  const radius = Math.max(0, Math.min(r, safeW / 2, safeH / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + safeW, y, x + safeW, y + safeH, radius);
  ctx.arcTo(x + safeW, y + safeH, x, y + safeH, radius);
  ctx.arcTo(x, y + safeH, x, y, radius);
  ctx.arcTo(x, y, x + safeW, y, radius);
  ctx.closePath();
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = (hex || '').replace('#', '').trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(11, 12, 14, ${alpha})`;
}

/**
 * Resolves which word index is active at `currentTimeSec` using exact aligned timestamps.
 */
function findActiveWordIndex(
  words: CaptionWord[],
  currentTimeSec: number
): number {
  if (words.length === 0) return -1;

  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const isLast = i === words.length - 1;
    if (
      currentTimeSec >= w.start - 0.015 &&
      (isLast ? currentTimeSec <= w.end + 0.04 : currentTimeSec < w.end)
    ) {
      return i;
    }
  }

  // If between two tightly spaced words (< 0.14s pause), keep the previous word active in word/karaoke mode
  for (let i = 0; i < words.length - 1; i++) {
    const curr = words[i];
    const next = words[i + 1];
    if (
      currentTimeSec >= curr.end &&
      currentTimeSec < next.start &&
      next.start - curr.end <= 0.14
    ) {
      return i;
    }
  }

  return -1;
}

interface LayoutWordToken {
  wordIndex: number;
  text: string;
  width: number;
  spaceWidth: number;
}

interface WrappedWordLine {
  tokens: LayoutWordToken[];
  totalWidth: number;
}

function wrapTokensIntoLines(
  ctx: Canvas2D,
  tokens: Array<{ wordIndex: number; text: string }>,
  maxContentWidth: number
): WrappedWordLine[] {
  const spaceW = ctx.measureText(' ').width;
  const lines: WrappedWordLine[] = [];
  let currentTokens: LayoutWordToken[] = [];
  let currentWidth = 0;

  for (const tok of tokens) {
    const w = ctx.measureText(tok.text).width;
    const neededSpace = currentTokens.length > 0 ? spaceW : 0;
    if (
      currentTokens.length > 0 &&
      currentWidth + neededSpace + w > maxContentWidth
    ) {
      lines.push({ tokens: currentTokens, totalWidth: currentWidth });
      currentTokens = [
        { wordIndex: tok.wordIndex, text: tok.text, width: w, spaceWidth: spaceW },
      ];
      currentWidth = w;
    } else {
      currentTokens.push({
        wordIndex: tok.wordIndex,
        text: tok.text,
        width: w,
        spaceWidth: spaceW,
      });
      currentWidth += neededSpace + w;
    }
  }

  if (currentTokens.length > 0) {
    lines.push({ tokens: currentTokens, totalWidth: currentWidth });
  }

  return lines;
}

function wrapRawLines(
  ctx: Canvas2D,
  text: string,
  maxContentWidth: number
): string[] {
  const paragraphs = (text || ' ').split('\n');
  const lines: string[] = [];
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width <= maxContentWidth || !current) {
        current = test;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.length > 0 ? lines : [' '];
}

/**
 * Pure Canvas 2D renderer for AI Auto Captions supporting:
 * 1. Sentence Mode
 * 2. Word-by-Word Mode
 * 3. Karaoke Highlight Mode (color + optional highlight box + scale)
 * Works identically in browser PreviewCanvas and OffscreenCanvas exportWorker.
 */
export function renderSubtitleClipToCanvas(
  ctx: Canvas2D,
  clip: TextClip,
  canvasW: number,
  canvasH: number,
  effectiveOpacity = 1,
  currentTimeSec?: number
): SubtitleBoxMetrics {
  const caption = clip.captionData;
  if (!caption) {
    return { boxX: 0, boxY: 0, boxW: 0, boxH: 0 };
  }

  const timeSec =
    typeof currentTimeSec === 'number' && Number.isFinite(currentTimeSec)
      ? currentTimeSec
      : clip.startTime + Math.min(0.2, clip.duration * 0.25);

  const scaleFactor = canvasH / 1080;
  const fontSizePx = Math.max(12, Math.round(clip.fontSize * scaleFactor));
  const lineHeightMult = Math.max(1.1, Math.min(2.0, caption.lineHeight ?? 1.38));
  const lineHeightPx = Math.round(fontSizePx * lineHeightMult);
  const padX = Math.round(fontSizePx * 0.55);
  const padY = Math.round(fontSizePx * 0.34);

  // Entry animation curves over first 0.18s
  const localT = Math.max(0, timeSec - clip.startTime);
  const animType = caption.animation ?? 'none';
  let animAlpha = 1;
  let animScale = 1;
  let animOffsetY = 0;

  if (animType === 'fade') {
    animAlpha = Math.min(1, localT / 0.16);
  } else if (animType === 'pop') {
    const p = Math.min(1, localT / 0.16);
    const easeOutBack = 1 + 2.1 * Math.pow(p - 1, 3) + 1.1 * Math.pow(p - 1, 2);
    animScale = 0.84 + 0.16 * easeOutBack;
    animAlpha = Math.min(1, p * 1.4);
  } else if (animType === 'slide_up') {
    const p = Math.min(1, localT / 0.18);
    const easeOut = 1 - Math.pow(1 - p, 3);
    animOffsetY = (1 - easeOut) * Math.round(24 * scaleFactor);
    animAlpha = Math.min(1, p * 1.3);
  }

  const maxBoxWidth = Math.max(100, canvasW * (clip.maxWidthPercent / 100));
  const words = caption.words ?? [];
  const activeWordIdx = findActiveWordIndex(words, timeSec);

  const resolvedStrokes = clip.strokes ?? caption.strokes;
  const resolvedShadow = clip.textShadow ?? caption.textShadow;
  const subtitleFont = `${clip.fontWeight} ${fontSizePx}px "${clip.fontFamily || 'Be Vietnam Pro'}", "Be Vietnam Pro", sans-serif`;

  ctx.save();
  ctx.font = subtitleFont;
  ctx.textBaseline = 'middle';

  // MODE 2: WORD-BY-WORD
  if (caption.displayMode === 'word' && words.length > 0) {
    const targetWord =
      activeWordIdx >= 0
        ? words[activeWordIdx]
        : words.find((w) => timeSec < w.start) ?? words[words.length - 1];

    // Only render when playback is near/at an active word, or show first word when paused at start
    const isSpeakingWord = activeWordIdx >= 0;
    const displayWord = isSpeakingWord ? targetWord : words[0];
    if (!displayWord) {
      ctx.restore();
      return { boxX: 0, boxY: 0, boxW: 0, boxH: 0 };
    }

    const wordAlpha = isSpeakingWord ? 1 : 0.45;
    const textW = ctx.measureText(displayWord.text).width;
    const boxW = Math.min(maxBoxWidth, Math.ceil(textW + padX * 2));
    const boxH = Math.ceil(lineHeightPx + padY * 2);

    const centerX = (clip.x / 100) * canvasW;
    const centerY = (clip.y / 100) * canvasH + animOffsetY;
    const boxX = Math.round(centerX - boxW / 2);
    const boxY = Math.round(centerY - boxH / 2);

    const highlightScale = isSpeakingWord
      ? Math.max(1, Math.min(1.35, caption.highlightScale ?? 1.1))
      : 1;
    const totalScale = animScale * highlightScale;
    const rotRad = ((clip.rotation ?? 0) * Math.PI) / 180;

    ctx.globalAlpha = Math.max(
      0,
      Math.min(1, clip.opacity * effectiveOpacity * animAlpha * wordAlpha)
    );

    if (Math.abs(rotRad) > 0.001 || Math.abs(totalScale - 1) > 0.002) {
      ctx.translate(centerX, centerY);
      if (Math.abs(rotRad) > 0.001) ctx.rotate(rotRad);
      if (Math.abs(totalScale - 1) > 0.002) ctx.scale(totalScale, totalScale);
      ctx.translate(-centerX, -centerY);
    }

    if (clip.backgroundOpacity > 0.01) {
      ctx.fillStyle = hexToRgba(clip.backgroundColor || '#0B0C0E', clip.backgroundOpacity);
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(12 * scaleFactor));
      ctx.fill();
    }

    drawStyledTextRun(ctx, {
      text: displayWord.text,
      x: centerX,
      y: centerY,
      align: 'center',
      baseline: 'middle',
      font: subtitleFont,
      fillColor: isSpeakingWord
        ? caption.highlightColor || '#D4A359'
        : clip.color || '#F5F5F7',
      scaleFactor,
      strokes: resolvedStrokes,
      textShadow: resolvedShadow,
      defaultShadowWhenUnset: true,
    });
    ctx.restore();

    return { boxX, boxY, boxW, boxH };
  }

  // MODE 3: KARAOKE HIGHLIGHT MODE (or Sentence fallback if no words)
  if (caption.displayMode === 'karaoke' && words.length > 0) {
    const tokens = words.map((w, idx) => ({ wordIndex: idx, text: w.text }));
    const wrappedLines = wrapTokensIntoLines(ctx, tokens, Math.max(60, maxBoxWidth - padX * 2));
    const measuredMaxW = wrappedLines.reduce((m, l) => Math.max(m, l.totalWidth), 0);

    const boxW = Math.min(maxBoxWidth, Math.ceil(measuredMaxW + padX * 2));
    const boxH = Math.ceil(wrappedLines.length * lineHeightPx + padY * 2);

    const centerX = (clip.x / 100) * canvasW;
    const centerY = (clip.y / 100) * canvasH + animOffsetY;
    const boxX = Math.round(centerX - boxW / 2);
    const boxY = Math.round(centerY - boxH / 2);
    const rotRad = ((clip.rotation ?? 0) * Math.PI) / 180;

    ctx.globalAlpha = Math.max(
      0,
      Math.min(1, clip.opacity * effectiveOpacity * animAlpha)
    );

    if (Math.abs(rotRad) > 0.001 || Math.abs(animScale - 1) > 0.002) {
      ctx.translate(centerX, centerY);
      if (Math.abs(rotRad) > 0.001) ctx.rotate(rotRad);
      if (Math.abs(animScale - 1) > 0.002) ctx.scale(animScale, animScale);
      ctx.translate(-centerX, -centerY);
    }

    if (clip.backgroundOpacity > 0.01) {
      ctx.fillStyle = hexToRgba(clip.backgroundColor || '#0B0C0E', clip.backgroundOpacity);
      drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(12 * scaleFactor));
      ctx.fill();
    }

    const hScale = Math.max(1, Math.min(1.35, caption.highlightScale ?? 1.12));
    const hColor = caption.highlightColor || '#D4A359';
    const hBgColor = caption.highlightBgColor || '';

    wrappedLines.forEach((line, lineIdx) => {
      const lineCenterY = boxY + padY + lineIdx * lineHeightPx + lineHeightPx / 2;
      let cursorX = boxX + padX;
      if (clip.textAlign === 'center') {
        cursorX = boxX + (boxW - line.totalWidth) / 2;
      } else if (clip.textAlign === 'right') {
        cursorX = boxX + boxW - padX - line.totalWidth;
      }

      line.tokens.forEach((tok, tokPos) => {
        if (tokPos > 0) {
          cursorX += tok.spaceWidth;
        }
        const isActive = tok.wordIndex === activeWordIdx;
        const tokCenterX = cursorX + tok.width / 2;

        ctx.save();
        if (isActive) {
          if (hBgColor) {
            const bgPadX = Math.round(fontSizePx * 0.16);
            const bgPadY = Math.round(fontSizePx * 0.1);
            ctx.fillStyle = hexToRgba(hBgColor, 0.9);
            drawRoundedRect(
              ctx,
              cursorX - bgPadX,
              lineCenterY - fontSizePx * 0.56 - bgPadY,
              tok.width + bgPadX * 2,
              fontSizePx * 1.12 + bgPadY * 2,
              Math.round(6 * scaleFactor)
            );
            ctx.fill();
          }
          if (Math.abs(hScale - 1) > 0.01) {
            ctx.translate(tokCenterX, lineCenterY);
            ctx.scale(hScale, hScale);
            ctx.translate(-tokCenterX, -lineCenterY);
          }
        }

        drawStyledTextRun(ctx, {
          text: tok.text,
          x: tokCenterX,
          y: lineCenterY,
          align: 'center',
          baseline: 'middle',
          font: subtitleFont,
          fillColor: isActive ? hColor : clip.color || '#F5F5F7',
          scaleFactor,
          strokes: resolvedStrokes,
          textShadow: resolvedShadow,
          defaultShadowWhenUnset: true,
        });
        ctx.restore();

        cursorX += tok.width;
      });
    });

    ctx.restore();
    return { boxX, boxY, boxW, boxH };
  }

  // MODE 1: SENTENCE MODE
  const lines = wrapRawLines(ctx, clip.text || ' ', Math.max(60, maxBoxWidth - padX * 2));
  let measuredMaxLineW = 0;
  for (const l of lines) {
    const w = ctx.measureText(l).width;
    if (w > measuredMaxLineW) measuredMaxLineW = w;
  }

  const boxW = Math.min(maxBoxWidth, Math.ceil(measuredMaxLineW + padX * 2));
  const boxH = Math.ceil(lines.length * lineHeightPx + padY * 2);
  const centerX = (clip.x / 100) * canvasW;
  const centerY = (clip.y / 100) * canvasH + animOffsetY;
  const boxX = Math.round(centerX - boxW / 2);
  const boxY = Math.round(centerY - boxH / 2);
  const rotRad = ((clip.rotation ?? 0) * Math.PI) / 180;

  ctx.globalAlpha = Math.max(0, Math.min(1, clip.opacity * effectiveOpacity * animAlpha));
  if (Math.abs(rotRad) > 0.001 || Math.abs(animScale - 1) > 0.002) {
    ctx.translate(centerX, centerY);
    if (Math.abs(rotRad) > 0.001) ctx.rotate(rotRad);
    if (Math.abs(animScale - 1) > 0.002) ctx.scale(animScale, animScale);
    ctx.translate(-centerX, -centerY);
  }

  if (clip.backgroundOpacity > 0.01) {
    ctx.fillStyle = hexToRgba(clip.backgroundColor || '#0B0C0E', clip.backgroundOpacity);
    drawRoundedRect(ctx, boxX, boxY, boxW, boxH, Math.round(12 * scaleFactor));
    ctx.fill();
  }

  let anchorX = boxX + boxW / 2;
  if (clip.textAlign === 'left') anchorX = boxX + padX;
  else if (clip.textAlign === 'right') anchorX = boxX + boxW - padX;

  lines.forEach((line, idx) => {
    const lineCenterY = boxY + padY + idx * lineHeightPx + lineHeightPx / 2;
    drawStyledTextRun(ctx, {
      text: line,
      x: anchorX,
      y: lineCenterY,
      align: clip.textAlign,
      baseline: 'middle',
      font: subtitleFont,
      fillColor: clip.color || '#F5F5F7',
      scaleFactor,
      strokes: resolvedStrokes,
      textShadow: resolvedShadow,
      defaultShadowWhenUnset: true,
    });
  });

  ctx.restore();
  return { boxX, boxY, boxW, boxH };
}
