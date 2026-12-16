import { FFmpeg, FFFSType } from '@ffmpeg/ffmpeg';
import { fetchFile } from '@ffmpeg/util';
import {
  cubeLutToCubeText,
  duotoneToCubeText,
} from '../color-engine/adjustmentProcessor';
import {
  ActiveLutPayload,
  combineColorAdjustments,
  cubeLutToPayload,
} from '../color-engine/colorProcessor';
import { getBuiltInLutAssets } from '../color-engine/lutPresets';
import { listCubeLutsFromDb } from '../project-manager/indexedDbStorage';
import {
  ExportErrorCode,
  ExportPipelineError,
  ExportResolutionPreset,
} from '../render-engine/types';
import {
  AdjustmentClip,
  AudioClip,
  DuotoneConfig,
  MediaAsset,
  OverlayClip,
  ProjectState,
  TextClip,
  VideoClip,
} from '../types/studio';
import {
  hasActiveTextClipAnimation,
  renderAnimatedTextClipFramesForFFmpeg,
  renderOverlayToNormalizedPngBlob,
  renderTextClipToCroppedPngBlob,
} from '../utils/canvasOverlayRenderer';
import { formatFileSize, getProjectDuration, roundTime } from '../utils/timecode';
import { buildFFmpegVideoTransformFilters } from '../utils/videoFrameMath';
import { probeVfsFileHasAudio } from './ffmpegClient';
import { normalizeTransitionId } from '../transitions/transitionCatalog';
import { getLiveTransitionRegistry } from '../transitions/transitionClient';
import {
  clampTransitionDurationForCut,
  resolveClipTransitionSafely,
} from '../transitions/transitionPlanner';

export interface ExportQualityOptions {
  width: number;
  height: number;
  resolutionPreset: ExportResolutionPreset;
  fps: number;
  crf: number;
}

export interface SequentialFFmpegResult {
  outputBytes: Uint8Array;
  exportWidth: number;
  exportHeight: number;
  usedWorkerFs: boolean;
}

const WORKERFS_MOUNT_POINT = '/work';

function getExtension(name: string, fallback: string): string {
  const ext = name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '');
  return ext || fallback;
}

function toFFmpegColor(hex?: string): string {
  if (!hex) return '0x000000';
  return '0x' + hex.replace('#', '').slice(0, 6);
}

function toEvenDimension(val: number): number {
  const rounded = Math.max(16, Math.round(val));
  return rounded % 2 === 0 ? rounded : rounded - 1;
}

function buildFFmpegAtempoChain(speed: number): string {
  const s = Math.max(0.25, Math.min(4, speed));
  if (Math.abs(s - 1) <= 0.01) return '';
  const filters: string[] = [];
  let remaining = s;
  while (remaining < 0.5) {
    filters.push('atempo=0.5');
    remaining /= 0.5;
  }
  while (remaining > 2.0) {
    filters.push('atempo=2.0');
    remaining /= 2.0;
  }
  if (Math.abs(remaining - 1) > 0.005) {
    filters.push(`atempo=${remaining.toFixed(4)}`);
  }
  return filters.length > 0 ? `,${filters.join(',')}` : '';
}

function recommendLowerRes(res: ExportResolutionPreset): ExportResolutionPreset | undefined {
  if (res === '4k') return '1080p';
  if (res === '1080p') return '720p';
  return undefined;
}

function mapFFmpegFailure(
  exitCode: number,
  recentLogs: string[],
  resolutionPreset: ExportResolutionPreset,
  contextLabel: string
): ExportPipelineError {
  const tail = recentLogs.slice(-6).join(' | ');
  const lower = tail.toLowerCase();

  if (
    lower.includes('out of memory') ||
    lower.includes('cannot enlarge memory') ||
    lower.includes('allocation failed') ||
    lower.includes('oom')
  ) {
    return new ExportPipelineError(
      'WASM_MEMORY_FAILED',
      `FFmpeg.wasm thiếu bộ nhớ khi ${contextLabel} ở ${resolutionPreset.toUpperCase()}. Hãy chọn độ phân giải thấp hơn (720p/1080p) hoặc đóng bớt tab khác.`,
      {
        recommendedResolution: recommendLowerRes(resolutionPreset),
        causeDetail: tail,
      }
    );
  }

  if (
    lower.includes('invalid data found') ||
    lower.includes('could not find codec') ||
    lower.includes('unsupported')
  ) {
    return new ExportPipelineError(
      'DECODER_ERROR',
      `FFmpeg không giải mã được một đoạn nguồn (${contextLabel}). ${tail}`,
      {
        recommendedResolution: recommendLowerRes(resolutionPreset),
        causeDetail: tail,
      }
    );
  }

  return new ExportPipelineError(
    'ENCODER_ERROR',
    `FFmpeg kết thúc với mã lỗi ${exitCode} khi ${contextLabel}. ${tail || 'Vui lòng thử lại hoặc giảm độ phân giải.'}`,
    {
      recommendedResolution: recommendLowerRes(resolutionPreset),
      causeDetail: tail,
    }
  );
}

interface VideoSegmentSpec {
  kind: 'clip' | 'gap';
  startTime: number;
  duration: number;
  clip?: VideoClip;
  asset?: MediaAsset;
}

async function safeDeleteFiles(ffmpeg: FFmpeg, paths: string[]): Promise<void> {
  for (const p of paths) {
    try {
      await ffmpeg.deleteFile(p);
    } catch {
      // ignore missing/already-deleted
    }
  }
}

/**
 * Memory-bounded, sequential FFmpeg.wasm export pipeline:
 * 1. Filters strictly to media actually used by visible/audible timeline clips.
 * 2. Mounts ONLY used blobs via zero-copy Emscripten WORKERFS at `/work` (never copies 4K files into WASM MEMFS).
 *    Falls back to 1-source-at-a-time MEMFS loading only if WORKERFS mounting fails.
 * 3. Decodes and scales ONE segment at a time (`seg_0.mp4`, `seg_1.mp4`, ...) using `-ss`/`-t` fast seeking,
 *    so multiple 4K inputs are NEVER held open simultaneously in WASM RAM.
 * 4. Concatenates encoded segments via `concat` demuxer with `-c:v copy` whenever possible,
 *    keeping final compositing / audio mixing lightweight.
 * 5. Cleans up temp files and unmounts `/work` unconditionally in `finally`.
 */
export async function runSequentialFFmpegExport(
  ffmpeg: FFmpeg,
  project: ProjectState,
  options: ExportQualityOptions,
  callbacks: {
    isCancelled: () => boolean;
    onStage: (label: string, percent: number, etaSeconds?: number) => void;
    recentLogs: string[];
  }
): Promise<SequentialFFmpegResult> {
  const W = toEvenDimension(options.width);
  const H = toEvenDimension(options.height);
  const fps = options.fps || 30;
  const totalDuration = Math.max(0.5, getProjectDuration(project.clips));
  const startedAt = performance.now();

  const tempFilesToDelete: string[] = [];
  let workerFsMounted = false;

  const hiddenVisualTrackIds = new Set(
    project.tracks.filter((t) => t.visible === false).map((t) => t.id)
  );
  const trackRankMap = new Map<string, number>();
  project.tracks.forEach((t, idx) => trackRankMap.set(t.id, idx));

  const videoClips = project.clips
    .filter((c): c is VideoClip => c.type === 'video' && !hiddenVisualTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime);

  const overlayClips = project.clips
    .filter((c): c is OverlayClip => c.type === 'overlay' && !hiddenVisualTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime);

  const textClips = project.clips
    .filter((c): c is TextClip => c.type === 'text' && !hiddenVisualTrackIds.has(c.trackId))
    .sort((a, b) => a.startTime - b.startTime);

  const adjustmentClips = project.clips
    .filter(
      (c): c is AdjustmentClip =>
        c.type === 'adjustment' && !hiddenVisualTrackIds.has(c.trackId)
    )
    .sort((a, b) => {
      const ra = trackRankMap.get(a.trackId) ?? 0;
      const rb = trackRankMap.get(b.trackId) ?? 0;
      if (ra !== rb) return rb - ra;
      return a.startTime - b.startTime;
    });

  const hiddenOrMutedTrackIds = new Set(
    project.tracks
      .filter((t) => t.visible === false || t.muted)
      .map((t) => t.id)
  );
  const videoTrackMuted = project.tracks.some((t) => t.type === 'video' && t.muted);

  const audioClips = project.clips
    .filter(
      (c): c is AudioClip =>
        c.type === 'audio' &&
        !hiddenOrMutedTrackIds.has(c.trackId) &&
        !c.muted &&
        c.volume * (c.gain ?? 1) > 0.001
    )
    .sort((a, b) => a.startTime - b.startTime);

  const mediaMap = new Map(project.media.map((m) => [m.id, m]));

  // 1. Identify ONLY used media sources from active timeline clips
  const usedMediaIds = new Set<string>();
  for (const vc of videoClips) if (vc.mediaId) usedMediaIds.add(vc.mediaId);
  for (const ac of audioClips) if (ac.mediaId) usedMediaIds.add(ac.mediaId);
  for (const oc of overlayClips) {
    if (!oc.mediaId) continue;
    const asset = mediaMap.get(oc.mediaId);
    if (asset?.type === 'video') usedMediaIds.add(oc.mediaId);
  }

  const usedAssets: Array<{
    asset: MediaAsset;
    mountFileName: string;
    vfsPath: string;
    hasAudio: boolean;
  }> = [];
  const assetEntryById = new Map<string, (typeof usedAssets)[number]>();

  let fileCounter = 0;
  for (const mediaId of usedMediaIds) {
    const asset = mediaMap.get(mediaId);
    if (!asset || !asset.blob) {
      throw new ExportPipelineError(
        'DECODER_ERROR',
        `Thiếu dữ liệu tệp nguồn "${asset?.name || mediaId}". Vui lòng nhập lại tệp vào Media Library.`
      );
    }
    const ext = getExtension(asset.name, asset.type === 'audio' ? 'mp3' : 'mp4');
    const mountFileName = `src_${fileCounter++}.${ext}`;
    const entry = {
      asset,
      mountFileName,
      vfsPath: `${WORKERFS_MOUNT_POINT}/${mountFileName}`,
      hasAudio: asset.type === 'audio' || asset.hasAudio !== false,
    };
    usedAssets.push(entry);
    assetEntryById.set(mediaId, entry);
  }

  try {
    // 2. Mount ONLY used blobs with WORKERFS (0 bytes RAM copied into MEMFS)
    callbacks.onStage('Đang gắn kết luồng tệp nguồn (WORKERFS)...', 12);
    if (usedAssets.length > 0) {
      try {
        try {
          await ffmpeg.createDir(WORKERFS_MOUNT_POINT);
        } catch {
          // Directory may already exist on reused instance
        }
        const ok = await ffmpeg.mount(
          FFFSType.WORKERFS,
          {
            blobs: usedAssets.map((u) => ({
              name: u.mountFileName,
              data: u.asset.blob!,
            })),
          },
          WORKERFS_MOUNT_POINT
        );
        workerFsMounted = Boolean(ok);
      } catch {
        workerFsMounted = false;
      }
    } else {
      workerFsMounted = true;
    }

    // Helper for 1-file-at-a-time MEMFS fallback when WORKERFS isn't available
    const singleFileMemfsCache = new Map<string, string>();
    const acquireInputPath = async (mediaId: string): Promise<string> => {
      const entry = assetEntryById.get(mediaId);
      if (!entry) {
        throw new ExportPipelineError('DECODER_ERROR', `Không tìm thấy nguồn media ${mediaId}.`);
      }
      if (workerFsMounted) {
        return entry.vfsPath;
      }
      // Single-file MEMFS fallback: ensure <= 650MB single file safety
      const existingMemPath = singleFileMemfsCache.get(mediaId);
      if (existingMemPath) return existingMemPath;

      if (entry.asset.size > 650 * 1024 * 1024) {
        throw new ExportPipelineError(
          'INPUT_EXCEEDS_LIMIT',
          `Trình duyệt hiện tại không hỗ trợ WORKERFS để đọc trực tiếp tệp lớn "${entry.asset.name}" (${formatFileSize(
            entry.asset.size
          )}). Vui lòng dùng Chrome/Edge/Safari mới nhất hoặc cắt nhỏ tệp.`,
          { recommendedResolution: recommendLowerRes(options.resolutionPreset) }
        );
      }
      // Evict previous single MEMFS file first so at most 1 source file sits in MEMFS
      for (const [, prevPath] of singleFileMemfsCache.entries()) {
        await safeDeleteFiles(ffmpeg, [prevPath]);
      }
      singleFileMemfsCache.clear();
      const memPath = `mem_${entry.mountFileName}`;
      await ffmpeg.writeFile(memPath, await fetchFile(entry.asset.blob!));
      singleFileMemfsCache.set(mediaId, memPath);
      tempFilesToDelete.push(memPath);
      return memPath;
    };

    const releaseMemfsFallbackIfUnused = async (mediaId: string) => {
      if (workerFsMounted) return;
      const memPath = singleFileMemfsCache.get(mediaId);
      if (memPath) {
        await safeDeleteFiles(ffmpeg, [memPath]);
        singleFileMemfsCache.delete(mediaId);
      }
    };

    // 3. Build contiguous video segment list
    const segments: VideoSegmentSpec[] = [];
    let cursor = 0;
    const minFrameDur = 1 / Math.max(1, fps);
    for (const vc of videoClips) {
      if (vc.startTime > cursor + 0.04) {
        const gapEnd = roundTime(vc.startTime);
        segments.push({
          kind: 'gap',
          startTime: roundTime(cursor),
          duration: roundTime(gapEnd - cursor),
        });
        cursor = gapEnd;
      }
      const effectiveStart = roundTime(cursor);
      const effectiveEnd = roundTime(
        Math.max(effectiveStart + minFrameDur, vc.startTime + vc.duration)
      );
      segments.push({
        kind: 'clip',
        startTime: effectiveStart,
        duration: roundTime(effectiveEnd - effectiveStart),
        clip: vc,
        asset: vc.mediaId ? mediaMap.get(vc.mediaId) : undefined,
      });
      cursor = effectiveEnd;
    }
    if (cursor < totalDuration - 0.04) {
      segments.push({
        kind: 'gap',
        startTime: roundTime(cursor),
        duration: roundTime(totalDuration - cursor),
      });
    }
    if (segments.length === 0) {
      segments.push({ kind: 'gap', startTime: 0, duration: totalDuration });
    }

    // Pre-load LUTs if referenced globally, per-clip, or in adjustments
    const lutPayloadMap = new Map<string, ActiveLutPayload>();
    const lutVfsCache = new Map<string, string>();
    const hasAnyLut =
      Boolean(project.globalColor?.lut?.enabled && project.globalColor.lut.lutId) ||
      videoClips.some((vc) => Boolean(vc.lut?.enabled && vc.lut.lutId)) ||
      adjustmentClips.some((ac) => Boolean(ac.lut?.enabled && ac.lut.lutId));
    if (hasAnyLut) {
      for (const builtIn of getBuiltInLutAssets()) {
        lutPayloadMap.set(builtIn.id, cubeLutToPayload(builtIn));
      }
      const storedLuts = await listCubeLutsFromDb().catch(() => []);
      for (const item of storedLuts) {
        lutPayloadMap.set(item.id, cubeLutToPayload(item));
      }
    }

    const ensureLutVfsFile = async (
      lutId: string,
      intensity: number
    ): Promise<string | null> => {
      const payload = lutPayloadMap.get(lutId);
      const effIntensity = Math.max(0, Math.min(1, intensity));
      if (!payload || effIntensity <= 0.005) return null;
      const key = `${lutId}_${effIntensity.toFixed(3)}`;
      const existing = lutVfsCache.get(key);
      if (existing) return existing;
      const vfsLutName = `lut_${lutVfsCache.size}.cube`;
      const cubeText = cubeLutToCubeText(payload, effIntensity);
      await ffmpeg.writeFile(vfsLutName, new TextEncoder().encode(cubeText));
      tempFilesToDelete.push(vfsLutName);
      lutVfsCache.set(key, vfsLutName);
      return vfsLutName;
    };

    const ensureDuotoneVfsFile = async (
      duotone: DuotoneConfig | undefined,
      intensityScale = 1
    ): Promise<string | null> => {
      if (!duotone?.enabled) return null;
      const effIntensity = Math.max(0, Math.min(1, (duotone.intensity ?? 0.8) * intensityScale));
      if (effIntensity <= 0.005) return null;
      const key = `duo_${duotone.shadowColor}_${duotone.highlightColor}_${effIntensity.toFixed(3)}`;
      const existing = lutVfsCache.get(key);
      if (existing) return existing;
      const vfsLutName = `duo_${lutVfsCache.size}.cube`;
      const cubeText = duotoneToCubeText({ ...duotone, intensity: effIntensity });
      await ffmpeg.writeFile(vfsLutName, new TextEncoder().encode(cubeText));
      tempFilesToDelete.push(vfsLutName);
      lutVfsCache.set(key, vfsLutName);
      return vfsLutName;
    };

    // Merge voice intervals for BGM automatic ducking
    const rawVoiceIntervals: Array<{ start: number; end: number }> = [];
    for (const vc of videoClips) {
      if (!videoTrackMuted && !vc.muted && vc.volume > 0.001 && vc.mediaId) {
        rawVoiceIntervals.push({ start: vc.startTime, end: vc.startTime + vc.duration });
      }
    }
    for (const ac of audioClips) {
      if (ac.audioRole && ac.audioRole !== 'bgm') {
        rawVoiceIntervals.push({ start: ac.startTime, end: ac.startTime + ac.duration });
      }
    }
    rawVoiceIntervals.sort((a, b) => a.start - b.start);
    const mergedVoiceIntervals: Array<{ start: number; end: number }> = [];
    for (const iv of rawVoiceIntervals) {
      const last = mergedVoiceIntervals[mergedVoiceIntervals.length - 1];
      if (!last || iv.start > last.end + 0.05) {
        mergedVoiceIntervals.push({ ...iv });
      } else {
        last.end = Math.max(last.end, iv.end);
      }
    }

    const buildDuckingFilterSuffix = (ac: AudioClip): string => {
      if (!ac.duckingEnabled || (ac.audioRole ?? 'bgm') !== 'bgm') return '';
      if (mergedVoiceIntervals.length === 0) return '';
      const duckAmt = Math.max(0, Math.min(0.9, ac.duckingAmount ?? 0.55));
      const duckGain = Math.max(0.05, Math.min(1, 1 - duckAmt));
      const cond = mergedVoiceIntervals
        .map((iv) => `between(t,${iv.start.toFixed(3)},${iv.end.toFixed(3)})`)
        .join('+');
      return `,volume='if(gt(${cond},0),${duckGain.toFixed(3)},1)':eval=frame`;
    };

    // 4. Sequentially transcode ONE segment at a time at target W x H (4K -> 1080p/720p downscale per clip)
    // Use intermediate .mov (H.264 + pcm_s16le) so concat demuxer has 0 AAC encoder priming drift between cuts.
    const segFiles: string[] = [];
    const totalSegments = segments.length;

    for (let i = 0; i < totalSegments; i++) {
      if (callbacks.isCancelled()) {
        throw new ExportPipelineError('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
      }

      const seg = segments[i];
      const segFile = `seg_${i}.mov`;
      tempFilesToDelete.push(segFile);
      segFiles.push(segFile);

      const d = seg.duration.toFixed(3);
      const pctBase = 16 + Math.round((i / totalSegments) * 58);
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const doneRatio = i / Math.max(1, totalSegments);
      const eta =
        doneRatio > 0.08
          ? Math.max(1, Math.round((elapsedSec / doneRatio) * (1 - doneRatio)))
          : undefined;
      callbacks.onStage(
        `Đang xử lý đoạn ${i + 1}/${totalSegments} (${W}×${H})...`,
        pctBase,
        eta
      );

      let segArgs: string[];

      if (seg.kind === 'gap' || (seg.clip && !seg.clip.mediaId)) {
        const colorHex = toFFmpegColor(seg.clip?.backgroundColor);
        let vChain = `color=c=${colorHex}:s=${W}x${H}:r=${fps}:d=${d},format=yuv420p,setsar=1`;
        if (seg.clip && seg.clip.fadeIn > 0.02) {
          vChain += `,fade=t=in:st=0:d=${Math.min(seg.clip.fadeIn, seg.duration / 2).toFixed(3)}`;
        }
        if (seg.clip && seg.clip.fadeOut > 0.02) {
          const fOut = Math.min(seg.clip.fadeOut, seg.duration / 2);
          vChain += `,fade=t=out:st=${Math.max(0, seg.duration - fOut).toFixed(3)}:d=${fOut.toFixed(
            3
          )}`;
        }
        const solidOutNorm = normalizeTransitionId(seg.clip?.transitionOut);
        if (
          seg.clip &&
          (solidOutNorm === 'fade' || solidOutNorm === 'fadeblack' || solidOutNorm === 'fadewhite') &&
          (seg.clip.transitionOutDuration ?? 0.45) > 0.05
        ) {
          const outDur = Math.min(seg.duration * 0.45, seg.clip.transitionOutDuration ?? 0.45);
          const outColor = solidOutNorm === 'fadewhite' ? ':color=white' : '';
          vChain += `,fade=t=out:st=${Math.max(0, seg.duration - outDur).toFixed(3)}:d=${outDur.toFixed(
            3
          )}${outColor}`;
        }
        segArgs = [
          '-f',
          'lavfi',
          '-i',
          vChain,
          '-f',
          'lavfi',
          '-i',
          `anullsrc=channel_layout=stereo:sample_rate=44100:d=${d}`,
          '-t',
          d,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          String(options.crf),
          '-pix_fmt',
          'yuv420p',
          '-r',
          String(fps),
          '-g',
          String(fps),
          '-video_track_timescale',
          '90000',
          '-c:a',
          'pcm_s16le',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-y',
          segFile,
        ];
      } else {
        const vc = seg.clip!;
        const asset = seg.asset!;
        const inputPath = await acquireInputPath(vc.mediaId!);

        // Probe real audio stream presence if needed and unknown
        let hasAudioStream = asset.hasAudio !== false && asset.type === 'video';
        if (hasAudioStream && !videoTrackMuted && !vc.muted && vc.volume > 0.001) {
          hasAudioStream = await probeVfsFileHasAudio(ffmpeg, inputPath);
        } else {
          hasAudioStream = false;
        }

        const clipSpeed =
          asset.type === 'image' ? 1 : Math.max(0.25, Math.min(4, vc.speed ?? 1));
        const srcNeeded =
          asset.type === 'image' ? seg.duration : roundTime(seg.duration * clipSpeed);

        const inputFlags: string[] = [];
        if (asset.type === 'image') {
          inputFlags.push('-loop', '1', '-framerate', String(fps), '-t', (seg.duration + 0.15).toFixed(3));
        } else {
          const srcSpan = Math.max(0.1, vc.outPoint - vc.inPoint);
          if (vc.loop && srcNeeded > srcSpan + 0.05) {
            inputFlags.push('-stream_loop', '-1');
          }
          if (vc.inPoint > 0.02) {
            inputFlags.push('-ss', vc.inPoint.toFixed(3));
          }
        }
        // Do NOT place -t before -i on video sources; let output -t + filter trim bound exact frame count without starving B-frames
        inputFlags.push('-i', inputPath);

        const srcW = asset.width ?? vc.sourceWidth;
        const srcH = asset.height ?? vc.sourceHeight;
        const scaleStep = buildFFmpegVideoTransformFilters(vc, srcW, srcH, W, H);
        const ptsExpr =
          Math.abs(clipSpeed - 1) > 0.01
            ? `${(1 / clipSpeed).toFixed(4)}*(PTS-STARTPTS)`
            : 'PTS-STARTPTS';
        const fpsFilter = `fps=${fps}:round=near`;

        let vChain = `[0:v]setpts=${ptsExpr},${fpsFilter},trim=0:${d},setpts=PTS-STARTPTS${scaleStep},setsar=1,format=yuv420p`;

        // Color adjustments & 3D LUT (clip LUT overrides global LUT; never applied twice)
        const combinedAdj = combineColorAdjustments(
          project.globalColor?.adjustments,
          vc.colorAdjustments
        );
        if (
          Math.abs(combinedAdj.exposure) > 0.01 ||
          Math.abs(combinedAdj.contrast) > 0.01 ||
          Math.abs(combinedAdj.saturation) > 0.01 ||
          Math.abs(combinedAdj.gamma - 1) > 0.01
        ) {
          const brightness = Math.max(-1, Math.min(1, combinedAdj.exposure * 0.25));
          const contrast = Math.max(0.05, Math.min(3, 1 + combinedAdj.contrast * 0.85));
          const saturation = Math.max(0, Math.min(3, 1 + combinedAdj.saturation));
          const gamma = Math.max(0.1, Math.min(10, combinedAdj.gamma));
          vChain += `,eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(
            3
          )}:saturation=${saturation.toFixed(3)}:gamma=${gamma.toFixed(3)}`;
        }

        const effectiveLutRef =
          vc.lut?.enabled && vc.lut.lutId
            ? vc.lut
            : project.globalColor?.lut?.enabled && project.globalColor.lut.lutId
            ? project.globalColor.lut
            : undefined;
        if (effectiveLutRef) {
          const lutVfsName = await ensureLutVfsFile(
            effectiveLutRef.lutId,
            effectiveLutRef.intensity ?? 1
          );
          if (lutVfsName) {
            vChain += `,lut3d=file='${lutVfsName}':interp=trilinear`;
          }
        }
        if (combinedAdj.duotone?.enabled) {
          const duoVfsName = await ensureDuotoneVfsFile(combinedAdj.duotone, 1);
          if (duoVfsName) {
            vChain += `,lut3d=file='${duoVfsName}':interp=trilinear`;
          }
        }

        if (vc.fadeIn > 0.02) {
          vChain += `,fade=t=in:st=0:d=${Math.min(vc.fadeIn, seg.duration / 2).toFixed(3)}`;
        }
        if (vc.fadeOut > 0.02) {
          const fOut = Math.min(vc.fadeOut, seg.duration / 2);
          vChain += `,fade=t=out:st=${Math.max(0, seg.duration - fOut).toFixed(3)}:d=${fOut.toFixed(
            3
          )}`;
        }
        const clipOutNorm = normalizeTransitionId(vc.transitionOut);
        if (
          (clipOutNorm === 'fade' || clipOutNorm === 'fadeblack' || clipOutNorm === 'fadewhite') &&
          (vc.transitionOutDuration ?? 0.45) > 0.05
        ) {
          const outDur = Math.min(seg.duration * 0.45, vc.transitionOutDuration ?? 0.45);
          const outColor = clipOutNorm === 'fadewhite' ? ':color=white' : '';
          vChain += `,fade=t=out:st=${Math.max(0, seg.duration - outDur).toFixed(3)}:d=${outDur.toFixed(
            3
          )}${outColor}`;
        }
        vChain += '[vout]';

        const filterParts: string[] = [vChain];
        if (hasAudioStream) {
          const volFilter = Math.abs(vc.volume - 1) > 0.01 ? `,volume=${vc.volume.toFixed(2)}` : '';
          const tempoFilter = buildFFmpegAtempoChain(clipSpeed);
          filterParts.push(
            `[0:a]asetpts=PTS-STARTPTS${tempoFilter},atrim=0:${d},asetpts=PTS-STARTPTS,apad=whole_dur=${d},atrim=0:${d},aformat=sample_fmts=s16:sample_rates=44100:channel_layouts=stereo${volFilter}[aout]`
          );
          segArgs = [...inputFlags, '-filter_complex', filterParts.join(';')];
        } else {
          segArgs = [
            ...inputFlags,
            '-f',
            'lavfi',
            '-i',
            `anullsrc=channel_layout=stereo:sample_rate=44100:d=${d}`,
            '-filter_complex',
            `${vChain};[1:a]atrim=0:${d},asetpts=PTS-STARTPTS[aout]`,
          ];
        }

        segArgs.push(
          '-map',
          '[vout]',
          '-map',
          '[aout]',
          '-t',
          d,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'fastdecode',
          '-crf',
          String(options.crf),
          '-pix_fmt',
          'yuv420p',
          '-r',
          String(fps),
          '-g',
          String(fps),
          '-video_track_timescale',
          '90000',
          '-c:a',
          'pcm_s16le',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-y',
          segFile
        );
      }

      const exitCode = await ffmpeg.exec(segArgs);
      if (seg.clip?.mediaId) {
        await releaseMemfsFallbackIfUnused(seg.clip.mediaId);
      }
      if (callbacks.isCancelled()) {
        throw new ExportPipelineError('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
      }
      if (exitCode !== 0) {
        throw mapFFmpegFailure(
          exitCode,
          callbacks.recentLogs,
          options.resolutionPreset,
          `xử lý đoạn ${i + 1}`
        );
      }
    }

    // 5. Concatenate segments cleanly
    callbacks.onStage('Đang ghép nối các phân đoạn video...', 78);

    const liveRegistry = getLiveTransitionRegistry();
    const resolvedCutSpecs = segments.map((seg, idx) => {
      if (idx === 0 || seg.kind !== 'clip' || !seg.clip) return null;
      const prevSeg = segments[idx - 1];
      if (!prevSeg || prevSeg.kind === 'gap') return null;
      const safe = resolveClipTransitionSafely(
        {
          transitionIn: normalizeTransitionId(seg.clip.transitionIn) as VideoClip['transitionIn'],
          transitionDuration: seg.clip.transitionDuration,
        },
        liveRegistry
      );
      if (!safe.allowed || safe.resolvedId === 'hard_cut' || safe.ffmpegIdentifier === 'concat') {
        return null;
      }
      const td = clampTransitionDurationForCut(safe.durationSec, prevSeg.duration, seg.duration);
      if (td < 0.1) return null;
      return {
        transitionId: safe.resolvedId,
        ffmpegIdentifier: safe.ffmpegIdentifier,
        durationSec: td,
      };
    });

    const hasXfadeTransitions = resolvedCutSpecs.some(Boolean);
    const hasVisualPostWork =
      overlayClips.length > 0 || textClips.length > 0 || adjustmentClips.length > 0;
    const outputFileName = 'thien_linh_export.mp4';
    tempFilesToDelete.push(outputFileName);

    let baseVideoFile = 'vbase_concat.mov';
    tempFilesToDelete.push(baseVideoFile);

    const runHardCutConcat = async () => {
      if (segFiles.length === 1) {
        baseVideoFile = segFiles[0];
        return;
      }
      const concatList = segFiles.map((f) => `file '${f}'`).join('\n');
      await ffmpeg.writeFile('concat.txt', concatList);
      tempFilesToDelete.push('concat.txt');

      const concatCode = await ffmpeg.exec([
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        'concat.txt',
        '-c',
        'copy',
        '-y',
        baseVideoFile,
      ]);
      if (concatCode !== 0) {
        throw mapFFmpegFailure(
          concatCode,
          callbacks.recentLogs,
          options.resolutionPreset,
          'ghép nối phân đoạn'
        );
      }
      await safeDeleteFiles(ffmpeg, [...segFiles, 'concat.txt']);
    };

    if (!hasXfadeTransitions) {
      await runHardCutConcat();
    } else {
      // Unified FFmpeg xfade transition path over already-normalized seg_i.mov files
      const xfadeArgs: string[] = [];
      for (const sf of segFiles) {
        xfadeArgs.push('-i', sf);
      }
      const dFilterParts: string[] = [];
      for (let i = 0; i < segments.length; i++) {
        dFilterParts.push(
          `[${i}:v]settb=1/${fps},fps=${fps},setsar=1,format=yuv420p[vn_${i}]`
        );
      }

      let currentV = 'vn_0';
      let currentA = '0:a';
      let accDur = segments[0].duration;

      for (let i = 1; i < segments.length; i++) {
        const seg = segments[i];
        const cutSpec = resolvedCutSpecs[i];

        if (cutSpec) {
          const td = cutSpec.durationSec;
          const padLabel = `vpad_${i}`;
          const outVRaw = `vxraw_${i}`;
          const outV = `vx_${i}`;
          const outA = `ax_${i}`;
          dFilterParts.push(
            `[${currentV}]tpad=stop_mode=clone:stop_duration=${td.toFixed(3)}[${padLabel}]`
          );
          dFilterParts.push(
            `[${padLabel}][vn_${i}]xfade=transition=${cutSpec.ffmpegIdentifier}:duration=${td.toFixed(
              3
            )}:offset=${accDur.toFixed(3)}[${outVRaw}]`
          );
          dFilterParts.push(`[${outVRaw}]settb=1/${fps}[${outV}]`);
          dFilterParts.push(`[${currentA}][${i}:a]concat=n=2:v=0:a=1[${outA}]`);
          currentV = outV;
          currentA = outA;
          accDur = roundTime(accDur + seg.duration);
          continue;
        }

        const outVRaw = `vcraw_${i}`;
        const outV = `vc_${i}`;
        const outA = `ac_${i}`;
        dFilterParts.push(
          `[${currentV}][${currentA}][vn_${i}][${i}:a]concat=n=2:v=1:a=1[${outVRaw}][${outA}]`
        );
        dFilterParts.push(`[${outVRaw}]settb=1/${fps}[${outV}]`);
        currentV = outV;
        currentA = outA;
        accDur = roundTime(accDur + seg.duration);
      }

      let xfadeSucceeded = false;
      try {
        const dCode = await ffmpeg.exec([
          ...xfadeArgs,
          '-filter_complex',
          dFilterParts.join(';'),
          '-map',
          `[${currentV}]`,
          '-map',
          `[${currentA}]`,
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-crf',
          String(options.crf),
          '-pix_fmt',
          'yuv420p',
          '-r',
          String(fps),
          '-g',
          String(fps),
          '-video_track_timescale',
          '90000',
          '-c:a',
          'pcm_s16le',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-y',
          baseVideoFile,
        ]);
        if (dCode === 0) {
          xfadeSucceeded = true;
          await safeDeleteFiles(ffmpeg, segFiles);
        } else {
          callbacks.recentLogs.push(
            `[TransitionFallback] xfade trả mã lỗi ${dCode}, tự động chuyển về Hard Cut để bảo toàn xuất video.`
          );
        }
      } catch (xfadeErr) {
        if (callbacks.isCancelled()) {
          throw new ExportPipelineError('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
        }
        callbacks.recentLogs.push(
          `[TransitionFallback] xfade gặp lỗi (${xfadeErr instanceof Error ? xfadeErr.message : String(xfadeErr)}), tự động chuyển về Hard Cut.`
        );
      }

      if (!xfadeSucceeded) {
        if (callbacks.isCancelled()) {
          throw new ExportPipelineError('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
        }
        await safeDeleteFiles(ffmpeg, [baseVideoFile]);
        callbacks.onStage('Hiệu ứng xfade không khả dụng — đang ghép an toàn bằng Hard Cut...', 80);
        await runHardCutConcat();
      }
    }

    if (callbacks.isCancelled()) {
      throw new ExportPipelineError('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
    }

    // 6. Fast finalization vs audio mix / visual overlay pass
    if (!hasVisualPostWork && audioClips.length === 0) {
      // Copy video stream untouched and encode single continuous AAC stream with faststart!
      callbacks.onStage('Đang tối ưu MP4 phát nhanh (faststart)...', 92);
      const fastCode = await ffmpeg.exec([
        '-i',
        baseVideoFile,
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-ar',
        '44100',
        '-movflags',
        '+faststart',
        '-t',
        totalDuration.toFixed(3),
        '-y',
        outputFileName,
      ]);
      if (fastCode !== 0) {
        throw mapFFmpegFailure(
          fastCode,
          callbacks.recentLogs,
          options.resolutionPreset,
          'đóng gói MP4'
        );
      }
    } else if (!hasVisualPostWork && audioClips.length > 0) {
      // Common Music Sync path: copy video stream untouched (-c:v copy) and mix audio!
      callbacks.onStage('Đang trộn nhạc nền với luồng video...', 88);
      const finalInputArgs: string[] = ['-i', baseVideoFile];
      const audioSpecs: Array<{ clip: AudioClip; inputIdx: number }> = [];
      let nextIdx = 1;

      for (const ac of audioClips) {
        if (!ac.mediaId) continue;
        const asset = mediaMap.get(ac.mediaId);
        if (!asset) continue;
        const inputPath = await acquireInputPath(ac.mediaId);
        const srcSpan = Math.max(
          0.1,
          (ac.outPoint || asset.duration || ac.duration) - (ac.inPoint || 0)
        );
        if (ac.loop && ac.duration > srcSpan + 0.05) {
          finalInputArgs.push('-stream_loop', '-1');
        }
        if (ac.inPoint > 0.02) {
          finalInputArgs.push('-ss', ac.inPoint.toFixed(3));
        }
        finalInputArgs.push('-t', ac.duration.toFixed(3), '-i', inputPath);
        audioSpecs.push({ clip: ac, inputIdx: nextIdx++ });
      }

      const audioFilters: string[] = [];
      const mixLabels: string[] = ['[0:a]'];
      for (let i = 0; i < audioSpecs.length; i++) {
        const { clip: ac, inputIdx } = audioSpecs[i];
        const dur = Math.max(0.1, ac.duration);
        const label = `amusc_${i}`;
        const effectiveVol = Math.max(0, Math.min(4, ac.volume * (ac.gain ?? 1)));
        const volFilter =
          Math.abs(effectiveVol - 1) > 0.01 ? `,volume=${effectiveVol.toFixed(2)}` : '';
        let aChain = `[${inputIdx}:a]asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${volFilter}`;
        const safeFadeIn = Math.min(ac.fadeIn, dur);
        const safeFadeOut = Math.min(ac.fadeOut, Math.max(0, dur - safeFadeIn));
        if (safeFadeIn > 0.02) aChain += `,afade=t=in:st=0:d=${safeFadeIn.toFixed(3)}`;
        if (safeFadeOut > 0.02) {
          aChain += `,afade=t=out:st=${Math.max(0, dur - safeFadeOut).toFixed(
            3
          )}:d=${safeFadeOut.toFixed(3)}`;
        }
        if (ac.startTime > 0.02) {
          const delayMs = Math.round(ac.startTime * 1000);
          aChain += `,adelay=${delayMs}|${delayMs}`;
        }
        aChain += buildDuckingFilterSuffix(ac);
        audioFilters.push(`${aChain}[${label}]`);
        mixLabels.push(`[${label}]`);
      }

      audioFilters.push(
        `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0[afinal]`
      );

      const mixCode = await ffmpeg.exec([
        ...finalInputArgs,
        '-filter_complex',
        audioFilters.join(';'),
        '-map',
        '0:v',
        '-map',
        '[afinal]',
        '-c:v',
        'copy',
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-ar',
        '44100',
        '-movflags',
        '+faststart',
        '-t',
        totalDuration.toFixed(3),
        '-y',
        outputFileName,
      ]);
      if (mixCode !== 0) {
        throw mapFFmpegFailure(
          mixCode,
          callbacks.recentLogs,
          options.resolutionPreset,
          'trộn âm thanh & đóng gói MP4'
        );
      }
    } else {
      // Full compositing pass over already-concatenated baseVideoFile (at most 1 base video + overlays/text/audio)
      callbacks.onStage('Đang ghép chữ, logo & hiệu ứng lên video...', 86);
      const finalInputs: string[] = ['-i', baseVideoFile];
      let nextIdx = 1;
      const filterParts: string[] = [];
      let currentVideoLabel = '0:v';

      const audioSpecs: Array<{ clip: AudioClip; inputIdx: number }> = [];
      for (const ac of audioClips) {
        if (!ac.mediaId) continue;
        const asset = mediaMap.get(ac.mediaId);
        if (!asset) continue;
        const inputPath = await acquireInputPath(ac.mediaId);
        const srcSpan = Math.max(
          0.1,
          (ac.outPoint || asset.duration || ac.duration) - (ac.inPoint || 0)
        );
        if (ac.loop && ac.duration > srcSpan + 0.05) {
          finalInputs.push('-stream_loop', '-1');
        }
        if (ac.inPoint > 0.02) {
          finalInputs.push('-ss', ac.inPoint.toFixed(3));
        }
        finalInputs.push('-t', ac.duration.toFixed(3), '-i', inputPath);
        audioSpecs.push({ clip: ac, inputIdx: nextIdx++ });
      }

      const overlayInputs: Array<{
        clip: OverlayClip;
        inputIdx: number;
        xExpr: string | number;
        yExpr: string | number;
        hasFade: boolean;
        isVideo?: boolean;
        targetW?: number;
      }> = [];

      for (let i = 0; i < overlayClips.length; i++) {
        const oc = overlayClips[i];
        const asset = oc.mediaId ? mediaMap.get(oc.mediaId) : undefined;
        if (!asset?.blob) continue;
        const hasFade = oc.fadeIn > 0.02 || oc.fadeOut > 0.02;

        if (asset.type === 'video') {
          const inputPath = await acquireInputPath(asset.id);
          const durSec = Math.max(0.1, oc.duration);
          const srcSpan = Math.max(0.1, (oc.outPoint || asset.duration || durSec) - (oc.inPoint || 0));
          if (durSec > srcSpan + 0.05) finalInputs.push('-stream_loop', '-1');
          if (oc.inPoint > 0.02) finalInputs.push('-ss', oc.inPoint.toFixed(3));
          finalInputs.push('-t', durSec.toFixed(3), '-i', inputPath);
          const targetW = toEvenDimension((oc.scale / 100) * W);
          const centerX = Math.round((oc.x / 100) * W);
          const centerY = Math.round((oc.y / 100) * H);
          overlayInputs.push({
            clip: oc,
            inputIdx: nextIdx++,
            xExpr: `${centerX}-w/2`,
            yExpr: `${centerY}-h/2`,
            hasFade,
            isVideo: true,
            targetW,
          });
          continue;
        }

        const normalized = await renderOverlayToNormalizedPngBlob(asset.blob, oc, W, H);
        const vfsName = `ov_${i}.png`;
        await ffmpeg.writeFile(vfsName, await fetchFile(normalized.blob));
        tempFilesToDelete.push(vfsName);
        if (hasFade) {
          finalInputs.push(
            '-loop',
            '1',
            '-framerate',
            String(fps),
            '-t',
            Math.max(0.1, oc.duration).toFixed(3),
            '-i',
            vfsName
          );
        } else {
          finalInputs.push('-i', vfsName);
        }
        overlayInputs.push({
          clip: oc,
          inputIdx: nextIdx++,
          xExpr: normalized.x,
          yExpr: normalized.y,
          hasFade,
        });
      }

      const textInputs: Array<{
        clip: TextClip;
        inputIdx: number;
        x: number;
        y: number;
        hasFade: boolean;
        isAnimatedSequence?: boolean;
        startTime: number;
        endTime: number;
      }> = [];
      let textCounter = 0;

      for (const tc of textClips) {
        const clipStart = Math.max(0, tc.startTime);
        const clipEnd = Math.max(clipStart + 0.1, tc.startTime + tc.duration);
        const isAnimated = hasActiveTextClipAnimation(tc);

        if (isAnimated) {
          const seqId = textCounter++;
          const seqResult = await renderAnimatedTextClipFramesForFFmpeg(tc, W, H, fps);
          for (let fi = 0; fi < seqResult.frames.length; fi++) {
            const frameName = `anim_txt_${seqId}_${String(fi).padStart(5, '0')}.png`;
            await ffmpeg.writeFile(frameName, await fetchFile(seqResult.frames[fi]));
            tempFilesToDelete.push(frameName);
          }
          finalInputs.push(
            '-framerate',
            String(fps),
            '-i',
            `anim_txt_${seqId}_%05d.png`
          );
          textInputs.push({
            clip: tc,
            inputIdx: nextIdx++,
            x: seqResult.x,
            y: seqResult.y,
            hasFade: false,
            isAnimatedSequence: true,
            startTime: clipStart,
            endTime: clipEnd,
          });
          continue;
        }

        const cropped = await renderTextClipToCroppedPngBlob(tc, W, H);
        const vfsName = `txt_${textCounter++}.png`;
        await ffmpeg.writeFile(vfsName, await fetchFile(cropped.blob));
        tempFilesToDelete.push(vfsName);

        const hasFade = tc.fadeIn > 0.02 || tc.fadeOut > 0.02;
        if (hasFade) {
          finalInputs.push(
            '-loop',
            '1',
            '-framerate',
            String(fps),
            '-t',
            Math.max(0.1, tc.duration).toFixed(3),
            '-i',
            vfsName
          );
        } else {
          finalInputs.push('-i', vfsName);
        }
        textInputs.push({
          clip: tc,
          inputIdx: nextIdx++,
          x: cropped.x,
          y: cropped.y,
          hasFade,
          startTime: clipStart,
          endTime: clipEnd,
        });
      }

      // Overlays
      for (let i = 0; i < overlayInputs.length; i++) {
        const ov = overlayInputs[i];
        const startNum = Math.max(0, ov.clip.startTime);
        const endNum = Math.max(startNum + 0.1, ov.clip.startTime + ov.clip.duration);
        const start = startNum.toFixed(3);
        const end = endNum.toFixed(3);
        const dur = Math.max(0.1, ov.clip.duration);
        const nextV = `v_ov_${i}`;

        if (ov.isVideo || ov.hasFade) {
          const ovPrep = `ovprep_${i}`;
          const fIn = Math.min(ov.clip.fadeIn, dur / 2);
          const fOut = Math.min(ov.clip.fadeOut, dur / 2);
          let chain = ov.isVideo
            ? `[${ov.inputIdx}:v]fps=${fps},scale=${ov.targetW ?? W}:-2:flags=fast_bilinear,format=rgba`
            : `[${ov.inputIdx}:v]format=rgba`;
          if (fIn > 0.02) chain += `,fade=t=in:st=0:d=${fIn.toFixed(3)}:alpha=1`;
          if (fOut > 0.02) {
            chain += `,fade=t=out:st=${Math.max(0, dur - fOut).toFixed(3)}:d=${fOut.toFixed(
              3
            )}:alpha=1`;
          }
          if (startNum > 0.01) chain += `,setpts=PTS+${start}/TB`;
          chain += `[${ovPrep}]`;
          filterParts.push(chain);
          filterParts.push(
            `[${currentVideoLabel}][${ovPrep}]overlay=x=${ov.xExpr}:y=${ov.yExpr}:enable='between(t,${start},${end})':eof_action=pass:format=yuv420[${nextV}]`
          );
        } else {
          filterParts.push(
            `[${currentVideoLabel}][${ov.inputIdx}:v]overlay=x=${ov.xExpr}:y=${ov.yExpr}:enable='between(t,${start},${end})':format=yuv420[${nextV}]`
          );
        }
        currentVideoLabel = nextV;
      }

      // Adjustment LUTs & filters (reuse lutPayloadMap & ensureLutVfsFile above)

      const appendAdj = async (layers: AdjustmentClip[], prefix: string) => {
        const refScale = Math.min(W, H) / 1080;
        for (let i = 0; i < layers.length; i++) {
          const ac = layers[i];
          const strength = Math.max(0, Math.min(1, ac.opacity ?? 1));
          if (strength <= 0.002) continue;
          const startNum = Math.max(0, ac.startTime);
          const endNum = Math.max(startNum + 0.05, ac.startTime + ac.duration);
          const enableExpr = `between(t,${startNum.toFixed(3)},${endNum.toFixed(3)})`;

          if ((ac.gaussianBlur ?? 0) > 0.05) {
            const sigma = Math.max(0.1, ac.gaussianBlur * strength * refScale);
            const nextV = `${prefix}_blur_${i}`;
            filterParts.push(
              `[${currentVideoLabel}]gblur=sigma=${sigma.toFixed(2)}:steps=2:enable='${enableExpr}'[${nextV}]`
            );
            currentVideoLabel = nextV;
          }
          if (ac.colorAdjustments) {
            const adj = ac.colorAdjustments;
            if (
              Math.abs(adj.exposure) > 0.01 ||
              Math.abs(adj.contrast) > 0.01 ||
              Math.abs(adj.saturation) > 0.01 ||
              Math.abs(adj.gamma - 1) > 0.01
            ) {
              const brightness = Math.max(-1, Math.min(1, adj.exposure * 0.25 * strength));
              const contrast = Math.max(0.05, Math.min(3, 1 + adj.contrast * 0.85 * strength));
              const saturation = Math.max(0, Math.min(3, 1 + adj.saturation * strength));
              const gamma = Math.max(0.1, Math.min(10, 1 + (adj.gamma - 1) * strength));
              const nextV = `${prefix}_eq_${i}`;
              filterParts.push(
                `[${currentVideoLabel}]eq=brightness=${brightness.toFixed(
                  3
                )}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(
                  3
                )}:gamma=${gamma.toFixed(3)}:enable='${enableExpr}'[${nextV}]`
              );
              currentVideoLabel = nextV;
            }
          }
          if (ac.lut?.enabled && ac.lut.lutId) {
            const effIntensity = Math.max(0, Math.min(1, (ac.lut.intensity ?? 1) * strength));
            const vfsLutName = await ensureLutVfsFile(ac.lut.lutId, effIntensity);
            if (vfsLutName) {
              const nextV = `${prefix}_lut_${i}`;
              filterParts.push(
                `[${currentVideoLabel}]lut3d=file='${vfsLutName}':interp=trilinear:enable='${enableExpr}'[${nextV}]`
              );
              currentVideoLabel = nextV;
            }
          }
          if (ac.colorAdjustments?.duotone?.enabled) {
            const duoVfsName = await ensureDuotoneVfsFile(ac.colorAdjustments.duotone, strength);
            if (duoVfsName) {
              const nextV = `${prefix}_duo_${i}`;
              filterParts.push(
                `[${currentVideoLabel}]lut3d=file='${duoVfsName}':interp=trilinear:enable='${enableExpr}'[${nextV}]`
              );
              currentVideoLabel = nextV;
            }
          }
        }
      };

      await appendAdj(adjustmentClips.filter((ac) => ac.affectText === false), 'adjpre');

      for (let i = 0; i < textInputs.length; i++) {
        const tx = textInputs[i];
        const startNum = Math.max(0, tx.startTime);
        const endNum = Math.max(startNum + 0.04, tx.endTime);
        const start = startNum.toFixed(3);
        const end = endNum.toFixed(3);
        const dur = Math.max(0.1, endNum - startNum);
        const nextV = `v_txt_${i}`;
        if (tx.isAnimatedSequence) {
          const txPrep = `txanim_${i}`;
          let chain = `[${tx.inputIdx}:v]format=rgba`;
          if (startNum > 0.01) chain += `,setpts=PTS+${start}/TB`;
          chain += `[${txPrep}]`;
          filterParts.push(chain);
          filterParts.push(
            `[${currentVideoLabel}][${txPrep}]overlay=x=${tx.x}:y=${tx.y}:enable='between(t,${start},${end})':eof_action=pass:format=yuv420[${nextV}]`
          );
        } else if (tx.hasFade) {
          const fIn = Math.min(tx.clip.fadeIn, dur / 2);
          const fOut = Math.min(tx.clip.fadeOut, dur / 2);
          const txPrep = `txprep_${i}`;
          let chain = `[${tx.inputIdx}:v]format=rgba`;
          if (fIn > 0.02) chain += `,fade=t=in:st=0:d=${fIn.toFixed(3)}:alpha=1`;
          if (fOut > 0.02) {
            chain += `,fade=t=out:st=${Math.max(0, dur - fOut).toFixed(3)}:d=${fOut.toFixed(
              3
            )}:alpha=1`;
          }
          if (startNum > 0.01) chain += `,setpts=PTS+${start}/TB`;
          chain += `[${txPrep}]`;
          filterParts.push(chain);
          filterParts.push(
            `[${currentVideoLabel}][${txPrep}]overlay=x=${tx.x}:y=${tx.y}:enable='between(t,${start},${end})':eof_action=pass:format=yuv420[${nextV}]`
          );
        } else {
          filterParts.push(
            `[${currentVideoLabel}][${tx.inputIdx}:v]overlay=x=${tx.x}:y=${tx.y}:enable='between(t,${start},${end})':format=yuv420[${nextV}]`
          );
        }
        currentVideoLabel = nextV;
      }

      await appendAdj(adjustmentClips.filter((ac) => ac.affectText !== false), 'adjpost');
      filterParts.push(`[${currentVideoLabel}]format=yuv420p[vfinal]`);

      // Audio mix
      const mixLabels = ['[0:a]'];
      for (let i = 0; i < audioSpecs.length; i++) {
        const { clip: ac, inputIdx } = audioSpecs[i];
        const dur = Math.max(0.1, ac.duration);
        const label = `amusc_${i}`;
        const effectiveVol = Math.max(0, Math.min(4, ac.volume * (ac.gain ?? 1)));
        const volFilter =
          Math.abs(effectiveVol - 1) > 0.01 ? `,volume=${effectiveVol.toFixed(2)}` : '';
        let aChain = `[${inputIdx}:a]asetpts=PTS-STARTPTS,aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo${volFilter}`;
        const safeFadeIn = Math.min(ac.fadeIn, dur);
        const safeFadeOut = Math.min(ac.fadeOut, Math.max(0, dur - safeFadeIn));
        if (safeFadeIn > 0.02) aChain += `,afade=t=in:st=0:d=${safeFadeIn.toFixed(3)}`;
        if (safeFadeOut > 0.02) {
          aChain += `,afade=t=out:st=${Math.max(0, dur - safeFadeOut).toFixed(
            3
          )}:d=${safeFadeOut.toFixed(3)}`;
        }
        if (ac.startTime > 0.02) {
          const delayMs = Math.round(ac.startTime * 1000);
          aChain += `,adelay=${delayMs}|${delayMs}`;
        }
        aChain += buildDuckingFilterSuffix(ac);
        filterParts.push(`${aChain}[${label}]`);
        mixLabels.push(`[${label}]`);
      }
      if (mixLabels.length > 1) {
        filterParts.push(
          `${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=0:normalize=0[afinal]`
        );
      } else {
        filterParts.push('[0:a]anull[afinal]');
      }

      const finalCode = await ffmpeg.exec([
        ...finalInputs,
        '-filter_complex',
        filterParts.join(';'),
        '-map',
        '[vfinal]',
        '-map',
        '[afinal]',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-tune',
        'fastdecode',
        '-crf',
        String(options.crf),
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(fps),
        '-c:a',
        'aac',
        '-b:a',
        '160k',
        '-ar',
        '44100',
        '-movflags',
        '+faststart',
        '-t',
        totalDuration.toFixed(3),
        '-y',
        outputFileName,
      ]);

      if (finalCode !== 0) {
        throw mapFFmpegFailure(
          finalCode,
          callbacks.recentLogs,
          options.resolutionPreset,
          'ghép chữ & hiệu ứng hoàn chỉnh'
        );
      }
    }

    if (callbacks.isCancelled()) {
      throw new ExportPipelineError('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
    }

    callbacks.onStage('Đang hoàn thiện tệp MP4...', 97);
    const rawData = await ffmpeg.readFile(outputFileName);
    const uint8 =
      typeof rawData === 'string'
        ? new TextEncoder().encode(rawData)
        : new Uint8Array(rawData);

    if (uint8.byteLength < 1024) {
      throw new ExportPipelineError(
        'ENCODER_ERROR',
        'Tệp MP4 xuất ra không hợp lệ hoặc bị rỗng.'
      );
    }

    return {
      outputBytes: uint8,
      exportWidth: W,
      exportHeight: H,
      usedWorkerFs: workerFsMounted,
    };
  } finally {
    if (!callbacks.isCancelled()) {
      await safeDeleteFiles(ffmpeg, tempFilesToDelete);
      if (workerFsMounted && usedAssets.length > 0) {
        try {
          await ffmpeg.unmount(WORKERFS_MOUNT_POINT);
        } catch {
          // ignore
        }
      }
    }
  }
}

export type { ExportErrorCode };
