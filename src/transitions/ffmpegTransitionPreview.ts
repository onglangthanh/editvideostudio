import { getFFmpegInstance } from '../video-engine/ffmpegClient';
import { normalizeTransitionId, TRANSITION_SEED_MAP } from './transitionCatalog';
import {
  applyLocalFfmpegProbeResult,
  getLiveTransitionRegistry,
  markTransitionPreviewResultLocal,
} from './transitionClient';

export type FFmpegJobKind = 'export' | 'preview' | 'probe';

let activeJobKind: FFmpegJobKind | null = null;
let jobQueueTail: Promise<void> = Promise.resolve();

export function isMainExportBusy(): boolean {
  return activeJobKind === 'export';
}

export function getCurrentFFmpegJobKind(): FFmpegJobKind | null {
  return activeJobKind;
}

/**
 * Coordinates access to the singleton FFmpeg.wasm instance so preview renders and probes
 * never overlap with or starve a main MP4 export.
 */
export async function acquireFFmpegJobLock<T>(
  kind: FFmpegJobKind,
  task: () => Promise<T>
): Promise<T> {
  if (kind !== 'export' && activeJobKind === 'export') {
    throw new Error(
      'FFmpeg đang xử lý xuất video chính. Vui lòng đợi quá trình xuất hoàn tất trước khi xem trước hiệu ứng.'
    );
  }

  let release!: () => void;
  const myGate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const previousGate = jobQueueTail;
  jobQueueTail = previousGate.then(() => myGate, () => myGate);

  await previousGate;
  if (kind !== 'export' && activeJobKind === 'export') {
    release();
    throw new Error('FFmpeg đang bận xuất video chính.');
  }

  activeJobKind = kind;
  try {
    return await task();
  } finally {
    if (activeJobKind === kind) {
      activeJobKind = null;
    }
    release();
  }
}

let inFlightProbe: Promise<{ supportedXfadeNames: string[]; rawLogLineCount: number }> | null = null;

/**
 * Inspects live FFmpeg.wasm filter capabilities via `ffmpeg -hide_banner -h filter=xfade`.
 * Returns exact transition identifiers supported by the loaded FFmpeg.wasm core.
 */
export async function probeFFmpegSupportedTransitions(): Promise<{
  supportedXfadeNames: string[];
  rawLogLineCount: number;
}> {
  if (inFlightProbe) return inFlightProbe;

  inFlightProbe = acquireFFmpegJobLock('probe', async () => {
    const ffmpeg = await getFFmpegInstance();
    const logs: string[] = [];
    const onLog = ({ message }: { message: string }) => {
      logs.push(message);
    };

    ffmpeg.on('log', onLog);
    try {
      await ffmpeg.exec(['-hide_banner', '-h', 'filter=xfade']);
    } catch {
      // Some FFmpeg builds exit cleanly or non-zero on -h filter=xfade; log buffer still holds filter options
    } finally {
      ffmpeg.off('log', onLog);
    }

    const parsed = parseXfadeHelpOutput(logs);
    applyLocalFfmpegProbeResult(parsed, 'ffmpeg-core.wasm');
    return {
      supportedXfadeNames: parsed,
      rawLogLineCount: logs.length,
    };
  });

  try {
    return await inFlightProbe;
  } finally {
    inFlightProbe = null;
  }
}

export function parseXfadeHelpOutput(lines: string[]): string[] {
  const found = new Set<string>();
  let inTransitionOptionBlock = false;

  for (const rawLine of lines) {
    const line = rawLine.replace(/\r/g, '');
    if (/\btransition\s+<int>/i.test(line) || /set transition/i.test(line)) {
      inTransitionOptionBlock = true;
      continue;
    }
    if (inTransitionOptionBlock) {
      // Exit block when the next top-level AVOption starts (e.g., "  duration  <duration>")
      if (/^\s{1,2}[a-z][a-z0-9_]*\s+<[^>]+>/i.test(line)) {
        inTransitionOptionBlock = false;
        continue;
      }
      const match = line.match(/^\s{3,}([a-z][a-z0-9_]{1,24})\s+(-?\d+)\s+\.\./i);
      if (match?.[1]) {
        const token = match[1].toLowerCase();
        if (token !== 'custom') {
          found.add(token);
        }
      }
    }
  }

  // Fallback token scan restricted to lines containing FFmpeg option flags (`..FV`) if formatting varies
  if (found.size === 0) {
    for (const rawLine of lines) {
      const m = rawLine.match(/^\s+([a-z][a-z0-9_]{1,24})\s+\d+\s+\.\.FV/i);
      if (m?.[1] && m[1].toLowerCase() !== 'custom') {
        found.add(m[1].toLowerCase());
      }
    }
  }

  return Array.from(found);
}

// Lazy, bounded LRU preview cache keyed by `effectId|duration|intensity`
interface PreviewCacheEntry {
  key: string;
  blobUrl: string;
  createdAt: number;
}

const MAX_PREVIEW_CACHE = 10;
const previewCache = new Map<string, PreviewCacheEntry>();

export function clearTransitionPreviewCache(): void {
  for (const entry of previewCache.values()) {
    try {
      URL.revokeObjectURL(entry.blobUrl);
    } catch {
      // ignore
    }
  }
  previewCache.clear();
}

function getPreviewCacheKey(effectId: string, durationSec: number, intensity: number): string {
  const dur = Math.round(durationSec * 20) / 20;
  const inten = Math.round(intensity * 10) / 10;
  return `${effectId}|${dur.toFixed(2)}|${inten.toFixed(1)}`;
}

function storeInPreviewCache(key: string, blobUrl: string): void {
  if (previewCache.has(key)) {
    const prev = previewCache.get(key)!;
    if (prev.blobUrl !== blobUrl) {
      try {
        URL.revokeObjectURL(prev.blobUrl);
      } catch {
        // ignore
      }
    }
    previewCache.delete(key);
  }
  previewCache.set(key, { key, blobUrl, createdAt: Date.now() });

  while (previewCache.size > MAX_PREVIEW_CACHE) {
    const oldestKey = previewCache.keys().next().value;
    if (!oldestKey) break;
    const evicted = previewCache.get(oldestKey);
    previewCache.delete(oldestKey);
    if (evicted) {
      try {
        URL.revokeObjectURL(evicted.blobUrl);
      } catch {
        // ignore
      }
    }
  }
}

let cachedSceneABytes: Uint8Array | null = null;
let cachedSceneBBytes: Uint8Array | null = null;

async function generateSampleCardPng(variant: 'A' | 'B'): Promise<Uint8Array> {
  const w = 320;
  const h = 180;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Không khởi tạo được Canvas tạo mẫu xem trước.');
  }

  const grad = ctx.createLinearGradient(0, 0, w, h);
  if (variant === 'A') {
    grad.addColorStop(0, '#2A1D12');
    grad.addColorStop(0.55, '#6F4B1E');
    grad.addColorStop(1, '#D4A359');
  } else {
    grad.addColorStop(0, '#0F1C24');
    grad.addColorStop(0.55, '#194A5A');
    grad.addColorStop(1, '#34A8B8');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Clean architectural grid lines so spatial transitions (wipe, slide, slice, pixelize) read clearly
  ctx.strokeStyle = variant === 'A' ? 'rgba(255,245,220,0.16)' : 'rgba(210,248,255,0.16)';
  ctx.lineWidth = 1;
  for (let x = 32; x < w; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let y = 30; y < h; y += 30) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Geometric focal emblem
  ctx.fillStyle = variant === 'A' ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.12)';
  if (variant === 'A') {
    ctx.beginPath();
    ctx.arc(w * 0.78, h * 0.45, 42, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.fillRect(w * 0.65, h * 0.22, 76, 76);
  }

  // Labels
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.fillText(variant === 'A' ? 'CẢNH 01' : 'CẢNH 02', 24, 78);

  ctx.fillStyle = 'rgba(255,255,255,0.82)';
  ctx.font = '600 13px system-ui, sans-serif';
  ctx.fillText(
    variant === 'A' ? 'Thiện Linh Studio · Clip trước' : 'Thiện Linh Studio · Clip tiếp theo',
    24,
    106
  );

  ctx.fillStyle = variant === 'A' ? '#FDE68A' : '#A5F3FC';
  ctx.fillRect(24, 124, 96, 4);

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) {
    throw new Error('Không tạo được khung ảnh mẫu xem trước.');
  }
  return new Uint8Array(await blob.arrayBuffer());
}

async function getSampleClipPngBytes(): Promise<{ sceneA: Uint8Array; sceneB: Uint8Array }> {
  if (!cachedSceneABytes) {
    cachedSceneABytes = await generateSampleCardPng('A');
  }
  if (!cachedSceneBBytes) {
    cachedSceneBBytes = await generateSampleCardPng('B');
  }
  return { sceneA: cachedSceneABytes, sceneB: cachedSceneBBytes };
}

export interface RenderTransitionPreviewOptions {
  transitionId: string;
  durationSec?: number;
  intensity?: number;
  allowAdminPreview?: boolean;
}

export async function renderTransitionPreviewVideo(
  options: RenderTransitionPreviewOptions
): Promise<{ blobUrl: string; cached: boolean; durationSec: number }> {
  const normId = normalizeTransitionId(options.transitionId);
  const seed = TRANSITION_SEED_MAP.get(normId);
  if (!seed) {
    throw new Error(`Hiệu ứng "${options.transitionId}" không hợp lệ.`);
  }

  const registry = getLiveTransitionRegistry();
  const regItem = registry.find((r) => r.id === normId);
  if (!regItem) {
    throw new Error(`Không tìm thấy cấu hình hiệu ứng "${normId}".`);
  }

  if (!options.allowAdminPreview && !regItem.adminEnabled && normId !== 'hard_cut') {
    throw new Error(`Hiệu ứng "${regItem.nameVi}" chưa được Admin bật cho người dùng.`);
  }

  if (normId !== 'hard_cut' && regItem.ffmpegSupported === 'unsupported') {
    throw new Error(
      `Hiệu ứng "${regItem.nameVi}" (${regItem.ffmpegIdentifier}) chưa được hỗ trợ trên bản FFmpeg.wasm hiện tại.`
    );
  }

  const durationSec =
    normId === 'hard_cut'
      ? 0
      : Math.max(0.2, Math.min(2.0, options.durationSec ?? regItem.defaultDurationSec ?? 0.5));
  const intensity = Math.max(0, Math.min(1, options.intensity ?? 0.7));

  const cacheKey = getPreviewCacheKey(normId, durationSec, intensity);
  const hit = previewCache.get(cacheKey);
  if (hit) {
    return { blobUrl: hit.blobUrl, cached: true, durationSec };
  }

  return acquireFFmpegJobLock('preview', async () => {
    const ffmpeg = await getFFmpegInstance();
    const { sceneA, sceneB } = await getSampleClipPngBytes();

    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const fileA = `tprev_a_${suffix}.png`;
    const fileB = `tprev_b_${suffix}.png`;
    const fileOut = `tprev_out_${suffix}.mp4`;

    const ffmpegLogs: string[] = [];
    const logListener = ({ message }: { message: string }) => {
      ffmpegLogs.push(message);
    };
    ffmpeg.on('log', logListener);

    try {
      await ffmpeg.writeFile(fileA, sceneA);
      await ffmpeg.writeFile(fileB, sceneB);

      let exitCode = 0;
      if (normId === 'hard_cut') {
        exitCode = await ffmpeg.exec([
          '-y',
          '-loop',
          '1',
          '-t',
          '1.0',
          '-i',
          fileA,
          '-loop',
          '1',
          '-t',
          '1.0',
          '-i',
          fileB,
          '-filter_complex',
          '[0:v]scale=320:180,fps=24,format=yuv420p,setsar=1[v0];[1:v]scale=320:180,fps=24,format=yuv420p,setsar=1[v1];[v0][v1]concat=n=2:v=1:a=0[outv]',
          '-map',
          '[outv]',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '28',
          '-pix_fmt',
          'yuv420p',
          fileOut,
        ]);
      } else {
        const clipDur = Math.max(1.15, Number((durationSec + 0.75).toFixed(3)));
        const offset = Math.max(0.25, Number((clipDur - durationSec).toFixed(3)));
        const td = Number(durationSec.toFixed(3));
        exitCode = await ffmpeg.exec([
          '-y',
          '-loop',
          '1',
          '-t',
          String(clipDur),
          '-i',
          fileA,
          '-loop',
          '1',
          '-t',
          String(clipDur),
          '-i',
          fileB,
          '-filter_complex',
          `[0:v]scale=320:180,fps=24,format=yuv420p,setsar=1,settb=1/24[v0];[1:v]scale=320:180,fps=24,format=yuv420p,setsar=1,settb=1/24[v1];[v0][v1]xfade=transition=${seed.ffmpegIdentifier}:duration=${td}:offset=${offset}[outv]`,
          '-map',
          '[outv]',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          '28',
          '-pix_fmt',
          'yuv420p',
          fileOut,
        ]);
      }

      if (exitCode !== 0) {
        const tail = ffmpegLogs.slice(-6).join(' | ');
        throw new Error(`FFmpeg trả về mã ${exitCode}: ${tail || 'Không dựng được Preview xfade.'}`);
      }

      const rawBytes = await ffmpeg.readFile(fileOut);
      if (!(rawBytes instanceof Uint8Array) || rawBytes.byteLength === 0) {
        throw new Error('Video xem trước trống hoặc bị lỗi đóng gói MP4.');
      }

      const copyBytes = new Uint8Array(rawBytes.byteLength);
      copyBytes.set(rawBytes);
      const blob = new Blob([copyBytes], { type: 'video/mp4' });
      const blobUrl = URL.createObjectURL(blob);
      storeInPreviewCache(cacheKey, blobUrl);
      markTransitionPreviewResultLocal(normId, 'ok');
      return { blobUrl, cached: false, durationSec };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi tạo video Preview FFmpeg.';
      markTransitionPreviewResultLocal(normId, 'failed', msg);
      throw err instanceof Error ? err : new Error(msg);
    } finally {
      ffmpeg.off('log', logListener);
      for (const tempFile of [fileA, fileB, fileOut]) {
        try {
          await ffmpeg.deleteFile(tempFile);
        } catch {
          // ignore cleanup failure
        }
      }
    }
  });
}
