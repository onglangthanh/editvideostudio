import { DEFAULT_SUBTITLE_STYLE, SubtitleSegment, SubtitleStyleConfig } from './types';

function formatSrtTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(Math.min(999, ms)).padStart(3, '0')}`;
}

function formatVttTimestamp(sec: number): string {
  return formatSrtTimestamp(sec).replace(',', '.');
}

function formatAssTimestamp(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = Math.floor(safe % 60);
  const cs = Math.min(99, Math.round((safe - Math.floor(safe)) * 100));
  return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hexToAssColor(hex: string, alpha01 = 1): string {
  const clean = (hex || '#FFFFFF').replace('#', '').trim();
  const full =
    clean.length === 3
      ? `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`
      : clean.padEnd(6, 'F').slice(0, 6);
  const r = full.slice(0, 2).toUpperCase();
  const g = full.slice(2, 4).toUpperCase();
  const b = full.slice(4, 6).toUpperCase();
  // ASS alpha is inverted: 00 = opaque, FF = transparent
  const aByte = Math.max(0, Math.min(255, Math.round((1 - alpha01) * 255)))
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `&H${aByte}${b}${g}${r}`;
}

export function exportSubtitlesToSrt(segments: SubtitleSegment[]): string {
  return segments
    .map(
      (seg, idx) =>
        `${idx + 1}\n${formatSrtTimestamp(seg.start)} --> ${formatSrtTimestamp(seg.end)}\n${seg.text.trim()}`
    )
    .join('\n\n')
    .concat('\n');
}

export function exportSubtitlesToVtt(segments: SubtitleSegment[]): string {
  const body = segments
    .map(
      (seg) =>
        `${formatVttTimestamp(seg.start)} --> ${formatVttTimestamp(seg.end)}\n${seg.text.trim()}`
    )
    .join('\n\n');
  return `WEBVTT\n\n${body}\n`;
}

export function exportSubtitlesToAss(
  segments: SubtitleSegment[],
  style: SubtitleStyleConfig = DEFAULT_SUBTITLE_STYLE,
  resolution: { width: number; height: number } = { width: 1920, height: 1080 }
): string {
  const primaryCol = hexToAssColor(style.highlightColor || '#D4A359', 1);
  const secondaryCol = hexToAssColor(style.color || '#F5F5F7', 1);
  const backCol = hexToAssColor(style.backgroundColor || '#0B0C0E', style.backgroundOpacity);
  const alignment = style.textAlign === 'left' ? 1 : style.textAlign === 'right' ? 3 : 2;
  const marginV = Math.max(20, Math.round(((100 - style.y) / 100) * resolution.height));

  const enabledStrokes = (style.strokes ?? []).filter((s) => s.enabled && s.width > 0);
  const outerStroke =
    enabledStrokes.length > 0 ? enabledStrokes[enabledStrokes.length - 1] : null;
  const totalStrokeWidth = enabledStrokes.reduce(
    (acc, s) => acc + Math.max(0, s.width) + Math.max(0, s.gap ?? 0),
    0
  );
  const outlineCol = outerStroke
    ? hexToAssColor(outerStroke.color || '#000000', outerStroke.opacity ?? 1)
    : '&H00000000';
  const hasBoxBg = style.backgroundOpacity > 0.05 && !outerStroke;
  const borderStyle = hasBoxBg ? 3 : 1;
  const outlineSize = outerStroke
    ? Math.max(1, Math.round(totalStrokeWidth))
    : hasBoxBg
    ? 2
    : 0;
  const shadowSize = style.textShadow?.enabled
    ? Math.max(
        1,
        Math.round(
          Math.max(
            Math.abs(style.textShadow.offsetX),
            Math.abs(style.textShadow.offsetY),
            style.textShadow.blur * 0.25
          )
        )
      )
    : 0;

  const header = `[Script Info]
Title: Thien Linh Auto Captions
ScriptType: v4.00+
PlayResX: ${resolution.width}
PlayResY: ${resolution.height}
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,${style.fontFamily || 'Be Vietnam Pro'},${Math.round(style.fontSize)},${primaryCol},${secondaryCol},${outlineCol},${backCol},${Number(style.fontWeight) >= 600 ? -1 : 0},0,0,0,100,100,0,0,${borderStyle},${outlineSize},${shadowSize},${alignment},40,40,${marginV},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text`;

  const lines = segments.map((seg) => {
    const startStr = formatAssTimestamp(seg.start);
    const endStr = formatAssTimestamp(seg.end);
    let dialogueText = seg.text.replace(/\n/g, '\\N');

    if (style.displayMode === 'karaoke' && seg.words.length > 0) {
      dialogueText = seg.words
        .map((w) => {
          const durCs = Math.max(1, Math.round((w.end - w.start) * 100));
          return `{\\kf${durCs}}${w.text}`;
        })
        .join(' ');
    }

    return `Dialogue: 0,${startStr},${endStr},Default,,0,0,0,,${dialogueText}`;
  });

  return `${header}\n${lines.join('\n')}\n`;
}

export function exportSubtitlesToJson(
  segments: SubtitleSegment[],
  style: SubtitleStyleConfig = DEFAULT_SUBTITLE_STYLE
): string {
  const payload = {
    version: 1,
    displayMode: style.displayMode,
    language: segments[0]?.language ?? 'auto',
    segments: segments.map((seg) => ({
      id: seg.id,
      text: seg.text,
      start: seg.start,
      end: seg.end,
      confidence: seg.confidence,
      words: seg.words.map((w) => ({
        id: w.id,
        text: w.text,
        start: w.start,
        end: w.end,
        confidence: w.confidence,
        ...(w.timestampMissing ? { timestampMissing: true } : {}),
      })),
    })),
  };
  return JSON.stringify(payload, null, 2);
}

export function downloadSubtitleFile(
  content: string,
  filename: string,
  mimeType: string
): void {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
