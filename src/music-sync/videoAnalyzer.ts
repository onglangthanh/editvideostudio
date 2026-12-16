import { ALL_FORMATS, BlobSource, Input, VideoSampleSink } from 'mediabunny';
import { MediaAsset } from '../types/studio';
import { getCachedVideoAnalysis, saveCachedVideoAnalysis } from './cacheStorage';
import {
  MUSIC_SYNC_ALGORITHM_VERSION,
  MUSIC_SYNC_ANALYSIS_VERSION,
  SmartTrimCandidate,
  SourceVideoAnalysis,
  VideoSegmentRange,
  VideoWindowSample,
  buildAssetFingerprint,
} from './types';
import {
  detectDeviceCapabilityProfile,
  probeVideoCodecPlayability,
  resolveAssetBlob,
} from './videoCodecProbe';

const SAMPLE_WIDTH = 96;
const SAMPLE_HEIGHT = 54;

export interface AnalyzeVideosBatchOptions {
  signal?: AbortSignal;
  bypassCache?: boolean;
  onProgress?: (
    completedCount: number,
    totalCount: number,
    currentVideoName: string
  ) => void;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Đã hủy phân tích video.', 'AbortError');
  }
}

interface FrameMetrics {
  timestamp: number;
  meanLuma: number;
  brightnessScore: number;
  visualVariation: number;
  sharpnessScore: number;
  motionScore: number;
  isBlack: boolean;
  isFreeze: boolean;
  isFlash: boolean;
  isHighShake: boolean;
  lumaBuffer: Float32Array;
}

function createSamplingCanvas(): {
  canvas: OffscreenCanvas | HTMLCanvasElement;
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
} {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(SAMPLE_WIDTH, SAMPLE_HEIGHT);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_WIDTH;
  canvas.height = SAMPLE_HEIGHT;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Không thể khởi tạo Canvas 2D để phân tích khung hình video.');
  }
  return { canvas, ctx };
}

function computeFrameMetrics(
  imageData: ImageData,
  timestamp: number,
  prevLuma: Float32Array | null,
  prevMeanLuma: number | null,
  dtSec: number
): FrameMetrics {
  const data = imageData.data;
  const pixelCount = SAMPLE_WIDTH * SAMPLE_HEIGHT;
  const luma = new Float32Array(pixelCount);

  let sumLuma = 0;
  for (let i = 0, p = 0; i < pixelCount; i++, p += 4) {
    const y = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
    luma[i] = y;
    sumLuma += y;
  }

  const meanLuma = sumLuma / pixelCount;
  let varianceSum = 0;
  let spatialEdgeSum = 0;
  let laplacianSum = 0;
  let motionDiffSum = 0;

  for (let row = 0; row < SAMPLE_HEIGHT; row++) {
    const rowOffset = row * SAMPLE_WIDTH;
    for (let col = 0; col < SAMPLE_WIDTH; col++) {
      const idx = rowOffset + col;
      const y = luma[idx];
      const diffMean = y - meanLuma;
      varianceSum += diffMean * diffMean;

      if (col + 1 < SAMPLE_WIDTH) {
        spatialEdgeSum += Math.abs(y - luma[idx + 1]);
      }
      if (row + 1 < SAMPLE_HEIGHT) {
        spatialEdgeSum += Math.abs(y - luma[idx + SAMPLE_WIDTH]);
      }
      if (col > 0 && col + 1 < SAMPLE_WIDTH && row > 0 && row + 1 < SAMPLE_HEIGHT) {
        const lap = Math.abs(
          4 * y -
            luma[idx - 1] -
            luma[idx + 1] -
            luma[idx - SAMPLE_WIDTH] -
            luma[idx + SAMPLE_WIDTH]
        );
        laplacianSum += lap;
      }
      if (prevLuma) {
        motionDiffSum += Math.abs(y - prevLuma[idx]);
      }
    }
  }

  const lumaStd = Math.sqrt(varianceSum / pixelCount);
  const edgeMean = spatialEdgeSum / (pixelCount * 2);
  const interiorPixels = Math.max(1, (SAMPLE_WIDTH - 2) * (SAMPLE_HEIGHT - 2));
  const lapMean = laplacianSum / interiorPixels;
  // Sharpness balances high-frequency Laplacian detail against global contrast so flat/motion-blurred frames score lower
  const sharpnessScore = Math.max(
    0,
    Math.min(1, lapMean * 4.2 + (edgeMean / Math.max(0.03, lumaStd + 0.04)) * 0.28)
  );
  const visualVariation = Math.min(1, lumaStd * 2.8 + edgeMean * 4.5);

  // Exposure score peaks around mid-tone luminance (0.22 .. 0.78)
  let brightnessScore: number;
  if (meanLuma < 0.08) {
    brightnessScore = Math.max(0.05, (meanLuma / 0.08) * 0.35);
  } else if (meanLuma > 0.92) {
    brightnessScore = Math.max(0.15, ((1 - meanLuma) / 0.08) * 0.45);
  } else {
    const distFromIdeal = Math.abs(meanLuma - 0.46) / 0.46;
    brightnessScore = Math.max(0.35, Math.min(1, 1 - distFromIdeal * 0.45));
  }

  const isBlank = lumaStd < 0.008 && visualVariation < 0.025;
  const isBlack = (meanLuma < 0.06 && lumaStd < 0.04) || isBlank;

  const lumaJump = prevMeanLuma !== null ? Math.abs(meanLuma - prevMeanLuma) : 0;
  const isFlash =
    prevMeanLuma !== null &&
    (lumaJump >= 0.24 ||
      (lumaJump >= 0.17 && (meanLuma > 0.88 || meanLuma < 0.08)));

  let rawMad = 0;
  let isFreeze = false;
  let isHighShake = false;
  let motionScore = 0.28;
  if (prevLuma) {
    rawMad = motionDiffSum / pixelCount;
    const normRate = dtSec > 0.05 ? rawMad / Math.min(1.5, Math.max(0.25, dtSec)) : rawMad;
    motionScore = Math.max(0, Math.min(1, normRate * 5.2));
    isFreeze = rawMad < 0.0055;
    // Detect chaotic whip-pan / excessive camera shake especially when accompanied by motion blur
    isHighShake = normRate > 0.165 || (normRate > 0.125 && sharpnessScore < 0.34);
  } else {
    // First sample has no temporal diff; estimate baseline from texture
    motionScore = Math.max(0.12, Math.min(0.6, visualVariation * 0.65));
  }

  return {
    timestamp,
    meanLuma,
    brightnessScore,
    visualVariation,
    sharpnessScore,
    motionScore,
    isBlack,
    isFreeze,
    isFlash,
    isHighShake,
    lumaBuffer: luma,
  };
}

function buildSampleTimestamps(
  duration: number,
  density: 'full' | 'adaptive_low'
): number[] {
  const safeDur = Math.max(0.25, duration - 0.06);
  const targetCount =
    density === 'adaptive_low'
      ? Math.max(10, Math.min(20, Math.round(safeDur * 1.6)))
      : Math.max(14, Math.min(44, Math.round(safeDur * 2.4)));

  const set = new Set<number>();
  // Dense edge anchors catch blank shutter/EOF frames at start & end of phone clips
  set.add(0.02);
  if (safeDur > 0.2) set.add(0.08);
  if (safeDur > 0.4) set.add(Math.min(safeDur, 0.18));
  if (safeDur > 0.8) {
    set.add(Math.max(0.05, Number((safeDur - 0.18).toFixed(3))));
    set.add(Math.max(0.05, Number((safeDur - 0.08).toFixed(3))));
  }
  set.add(Number(safeDur.toFixed(3)));

  for (let i = 0; i < targetCount; i++) {
    const t = (i / Math.max(1, targetCount - 1)) * safeDur;
    set.add(Number(t.toFixed(3)));
  }

  return Array.from(set).sort((a, b) => a - b);
}

async function sampleFramesWithWebCodecs(
  blob: Blob,
  timestamps: number[],
  maxDuration: number,
  signal?: AbortSignal
): Promise<FrameMetrics[]> {
  const { ctx } = createSamplingCanvas();
  const input = new Input({
    formats: ALL_FORMATS,
    source: new BlobSource(blob),
  });

  const metrics: FrameMetrics[] = [];
  let prevLuma: Float32Array | null = null;
  let prevMeanLuma: number | null = null;
  let prevTs = 0;

  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) {
      throw new Error('Không tìm thấy luồng video.');
    }
    const sink = new VideoSampleSink(track, {
      hardwareAcceleration: 'prefer-hardware',
    });

    const iterator = sink.samplesAtTimestamps(timestamps);
    let idx = 0;
    try {
      while (true) {
        const step = await iterator.next();
        if (step.done) break;
        const sample = step.value;
        try {
          throwIfAborted(signal);
          const nominalTs = timestamps[Math.min(idx, timestamps.length - 1)] ?? 0;
          idx++;
          if (!sample) continue;
          const actualTs =
            typeof sample.timestamp === 'number' &&
            Number.isFinite(sample.timestamp) &&
            sample.timestamp >= 0
              ? Math.min(maxDuration, sample.timestamp)
              : nominalTs;
          ctx.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
          sample.draw(
            ctx as CanvasRenderingContext2D,
            0,
            0,
            SAMPLE_WIDTH,
            SAMPLE_HEIGHT
          );
          const img = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
          const m = computeFrameMetrics(
            img,
            actualTs,
            prevLuma,
            prevMeanLuma,
            prevLuma ? Math.max(0.05, actualTs - prevTs) : 0.5
          );
          prevLuma = m.lumaBuffer;
          prevMeanLuma = m.meanLuma;
          prevTs = actualTs;
          metrics.push(m);
        } finally {
          try {
            sample?.close();
          } catch {
            // ignore
          }
        }
      }
    } finally {
      await iterator.return().catch(() => {});
    }
  } finally {
    try {
      input.dispose();
    } catch {
      // ignore
    }
  }

  metrics.sort((a, b) => a.timestamp - b.timestamp);
  return metrics;
}

async function sampleFramesWithHtmlVideo(
  blob: Blob,
  timestamps: number[],
  signal?: AbortSignal
): Promise<FrameMetrics[]> {
  const { ctx } = createSamplingCanvas();
  const video = document.createElement('video');
  const url = URL.createObjectURL(blob);
  video.preload = 'auto';
  video.muted = true;
  video.playsInline = true;

  const metrics: FrameMetrics[] = [];
  let prevLuma: Float32Array | null = null;
  let prevMeanLuma: number | null = null;
  let prevTs = 0;

  try {
    await new Promise<void>((resolve, reject) => {
      const onAbort = () => reject(new DOMException('Đã hủy.', 'AbortError'));
      if (signal?.aborted) {
        onAbort();
        return;
      }
      signal?.addEventListener('abort', onAbort, { once: true });
      video.onloadeddata = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      video.onerror = () => {
        signal?.removeEventListener('abort', onAbort);
        reject(new Error('Không thể giải mã khung hình video bằng HTMLVideoElement.'));
      };
      video.src = url;
    });

    for (const ts of timestamps) {
      throwIfAborted(signal);
      await new Promise<void>((resolve) => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(timer);
          video.onseeked = null;
          resolve();
        };
        const timer = window.setTimeout(finish, 900);
        video.onseeked = finish;
        video.currentTime = Math.min(
          Math.max(0, ts),
          Math.max(0.05, (video.duration || ts) - 0.03)
        );
      });

      ctx.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      ctx.drawImage(video, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const img = ctx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      const actualTs = Number.isFinite(video.currentTime) ? video.currentTime : ts;
      const m = computeFrameMetrics(
        img,
        actualTs,
        prevLuma,
        prevMeanLuma,
        prevLuma ? Math.max(0.05, actualTs - prevTs) : 0.5
      );
      prevLuma = m.lumaBuffer;
      prevMeanLuma = m.meanLuma;
      prevTs = actualTs;
      metrics.push(m);
    }
  } finally {
    video.onloadeddata = null;
    video.onerror = null;
    video.onseeked = null;
    video.src = '';
    URL.revokeObjectURL(url);
  }

  return metrics;
}

function deriveSegmentsAndTrimCandidates(
  metrics: FrameMetrics[],
  duration: number
): {
  sampleWindows: VideoWindowSample[];
  blackSegments: VideoSegmentRange[];
  freezeSegments: VideoSegmentRange[];
  flashSegments: VideoSegmentRange[];
  motionScore: number;
  brightnessScore: number;
  visualVariationScore: number;
  sharpnessScore: number;
  smartTrimCandidates: SmartTrimCandidate[];
} {
  if (metrics.length === 0) {
    return {
      sampleWindows: [],
      blackSegments: [],
      freezeSegments: [],
      flashSegments: [],
      motionScore: 0.4,
      brightnessScore: 0.65,
      visualVariationScore: 0.45,
      sharpnessScore: 0.55,
      smartTrimCandidates: [
        {
          region: 'start',
          inPoint: 0,
          maxOutPoint: duration,
          usableDuration: duration,
          motionScore: 0.4,
          brightnessScore: 0.65,
          visualVariation: 0.45,
          score: 0.5,
        },
      ],
    };
  }

  const sampleWindows: VideoWindowSample[] = [];
  for (let i = 0; i < metrics.length; i++) {
    const curr = metrics[i];
    const start = i === 0 ? 0 : (metrics[i - 1].timestamp + curr.timestamp) / 2;
    const end =
      i === metrics.length - 1
        ? duration
        : (curr.timestamp + metrics[i + 1].timestamp) / 2;

    const motionFit = curr.isHighShake
      ? Math.max(0.15, curr.motionScore * 0.45)
      : curr.motionScore;

    let qualityScore = curr.isBlack
      ? 0.02
      : curr.isFlash
      ? 0.08
      : curr.isFreeze
      ? 0.18
      : Math.max(
          0.1,
          Math.min(
            1,
            motionFit * 0.25 +
              curr.brightnessScore * 0.25 +
              curr.visualVariation * 0.22 +
              curr.sharpnessScore * 0.28
          )
        );
    if (curr.isHighShake && !curr.isBlack) {
      qualityScore = Math.min(qualityScore, 0.34);
    }

    sampleWindows.push({
      start: Number(start.toFixed(3)),
      end: Number(Math.max(start + 0.05, end).toFixed(3)),
      motionScore: Number(curr.motionScore.toFixed(3)),
      brightnessScore: Number(curr.brightnessScore.toFixed(3)),
      meanLuma: Number(curr.meanLuma.toFixed(3)),
      visualVariation: Number(curr.visualVariation.toFixed(3)),
      sharpnessScore: Number(curr.sharpnessScore.toFixed(3)),
      isBlack: curr.isBlack,
      isFreeze: curr.isFreeze,
      isFlash: curr.isFlash,
      isHighShake: curr.isHighShake,
      qualityScore: Number(qualityScore.toFixed(3)),
    });
  }

  // Merge black, freeze, and flash segments
  const blackSegments: VideoSegmentRange[] = [];
  const freezeSegments: VideoSegmentRange[] = [];
  const flashSegments: VideoSegmentRange[] = [];
  for (const w of sampleWindows) {
    if (w.isBlack) {
      const last = blackSegments[blackSegments.length - 1];
      if (last && Math.abs(last.end - w.start) < 0.08) {
        last.end = w.end;
      } else {
        blackSegments.push({ start: w.start, end: w.end });
      }
    }
    if (w.isFreeze) {
      const last = freezeSegments[freezeSegments.length - 1];
      if (last && Math.abs(last.end - w.start) < 0.08) {
        last.end = w.end;
      } else {
        freezeSegments.push({ start: w.start, end: w.end });
      }
    }
    if (w.isFlash) {
      const last = flashSegments[flashSegments.length - 1];
      if (last && Math.abs(last.end - w.start) < 0.08) {
        last.end = w.end;
      } else {
        flashSegments.push({ start: w.start, end: w.end });
      }
    }
  }

  let motionSum = 0;
  let brightSum = 0;
  let varSum = 0;
  let sharpSum = 0;
  for (const w of sampleWindows) {
    motionSum += w.motionScore;
    brightSum += w.brightnessScore;
    varSum += w.visualVariation;
    sharpSum += w.sharpnessScore ?? 0.5;
  }
  const n = sampleWindows.length;
  const motionScore = Number((motionSum / n).toFixed(3));
  const brightnessScore = Number((brightSum / n).toFixed(3));
  const visualVariationScore = Number((varSum / n).toFixed(3));
  const sharpnessScore = Number((sharpSum / n).toFixed(3));

  // Find clean non-black boundary
  const findMaxCleanOut = (fromTime: number): number => {
    for (const w of sampleWindows) {
      if (w.end <= fromTime + 0.05) continue;
      if (w.isBlack && w.start > fromTime + 0.35) {
        return Math.max(fromTime + 0.35, w.start);
      }
    }
    return duration;
  };

  const buildCandidateFromAnchor = (
    region: SmartTrimCandidate['region'],
    targetStart: number,
    targetEnd: number
  ): SmartTrimCandidate => {
    const slice = sampleWindows.filter(
      (w) => w.end > targetStart && w.start < targetEnd
    );
    const pool = slice.length > 0 ? slice : sampleWindows;

    // Pick best window in target slice avoiding black, flash, freeze, and shake blur
    let bestWin = pool[0];
    let bestRank = -1;
    for (const w of pool) {
      const penalty =
        (w.isBlack ? -0.9 : 0) +
        (w.isFlash ? -0.45 : 0) +
        (w.isFreeze ? -0.35 : 0) +
        (w.isHighShake ? -0.25 : 0);
      const rank = w.qualityScore + penalty;
      if (rank > bestRank) {
        bestRank = rank;
        bestWin = w;
      }
    }

    // For 'start', try to start at earliest non-black frame in start slice
    let inPoint = bestWin.start;
    if (region === 'start') {
      const firstClean = pool.find((w) => !w.isBlack && !w.isFreeze) ?? pool.find((w) => !w.isBlack) ?? pool[0];
      inPoint = firstClean.start;
    } else if (region === 'middle') {
      const cleanPool = pool.filter((w) => !w.isBlack);
      const midWin = cleanPool[Math.floor(cleanPool.length / 2)] ?? bestWin;
      inPoint = Math.min(midWin.start, bestWin.start);
    }

    inPoint = Math.max(0, Math.min(duration - 0.3, inPoint));
    const maxOutPoint = Math.max(inPoint + 0.3, findMaxCleanOut(inPoint));

    const covered = sampleWindows.filter(
      (w) => w.end > inPoint && w.start < maxOutPoint
    );
    const avgMotion =
      covered.reduce((s, w) => s + w.motionScore, 0) / Math.max(1, covered.length);
    const avgBright =
      covered.reduce((s, w) => s + w.brightnessScore, 0) / Math.max(1, covered.length);
    const avgVar =
      covered.reduce((s, w) => s + w.visualVariation, 0) / Math.max(1, covered.length);

    return {
      region,
      inPoint: Number(inPoint.toFixed(3)),
      maxOutPoint: Number(maxOutPoint.toFixed(3)),
      usableDuration: Number((maxOutPoint - inPoint).toFixed(3)),
      motionScore: Number(avgMotion.toFixed(3)),
      brightnessScore: Number(avgBright.toFixed(3)),
      visualVariation: Number(avgVar.toFixed(3)),
      score: Number(
        (
          bestWin.qualityScore * 0.55 +
          avgMotion * 0.25 +
          avgBright * 0.2
        ).toFixed(3)
      ),
    };
  };

  const candidates: SmartTrimCandidate[] = [
    buildCandidateFromAnchor('start', 0, Math.max(0.8, duration * 0.35)),
    buildCandidateFromAnchor('middle', duration * 0.25, duration * 0.72),
    buildCandidateFromAnchor('end', duration * 0.58, duration),
    buildCandidateFromAnchor('highlight', 0, duration),
  ];

  // Ensure no candidate returns an invalid zero-duration window
  return {
    sampleWindows,
    blackSegments,
    freezeSegments,
    flashSegments,
    motionScore,
    brightnessScore,
    visualVariationScore,
    sharpnessScore,
    smartTrimCandidates: candidates,
  };
}

export async function analyzeSingleVideoAssetForSync(
  asset: MediaAsset,
  options: { signal?: AbortSignal; bypassCache?: boolean } = {}
): Promise<{ analysis: SourceVideoAnalysis; fromCache: boolean }> {
  const { signal, bypassCache = false } = options;
  throwIfAborted(signal);

  const profile = detectDeviceCapabilityProfile();
  const fingerprint = buildAssetFingerprint(asset);

  if (!bypassCache) {
    const cached = await getCachedVideoAnalysis(fingerprint, profile.sampleDensity);
    if (cached) {
      return {
        analysis: { ...cached, sourceAssetId: asset.id },
        fromCache: true,
      };
    }
  }

  throwIfAborted(signal);
  const probe = await probeVideoCodecPlayability(asset, signal);
  throwIfAborted(signal);

  if (!probe.canDecode || probe.duration < 0.25) {
    const failedAnalysis: SourceVideoAnalysis = {
      sourceAssetId: asset.id,
      fingerprint,
      duration: probe.duration || asset.duration || 0,
      fps: probe.fps || 30,
      isVfr: probe.isVfr,
      width: probe.width || asset.width || 0,
      height: probe.height || asset.height || 0,
      canDecode: false,
      decodeError:
        probe.error ||
        `Video "${asset.name}" không hợp lệ hoặc quá ngắn để dựng.`,
      blackSegments: [],
      freezeSegments: [],
      flashSegments: [],
      motionScore: 0,
      brightnessScore: 0,
      visualVariationScore: 0,
      sharpnessScore: 0,
      sampleWindows: [],
      smartTrimCandidates: [],
      analysisQuality: profile.sampleDensity,
      algorithmVersion: MUSIC_SYNC_ALGORITHM_VERSION,
      analysisVersion: MUSIC_SYNC_ANALYSIS_VERSION,
      createdAt: Date.now(),
    };
    return { analysis: failedAnalysis, fromCache: false };
  }

  const blob = await resolveAssetBlob(asset, signal);
  const timestamps = buildSampleTimestamps(probe.duration, profile.sampleDensity);

  let metrics: FrameMetrics[] = [];
  if (probe.useWebCodecs && profile.supportsWebCodecs) {
    try {
      metrics = await sampleFramesWithWebCodecs(blob, timestamps, probe.duration, signal);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      metrics = await sampleFramesWithHtmlVideo(blob, timestamps, signal);
    }
  } else {
    metrics = await sampleFramesWithHtmlVideo(blob, timestamps, signal);
  }

  throwIfAborted(signal);

  const derived = deriveSegmentsAndTrimCandidates(metrics, probe.duration);
  // Release lumaBuffer references immediately for GC
  for (const m of metrics) {
    (m as { lumaBuffer: Float32Array | null }).lumaBuffer = null;
  }

  // Check if entire video is pitch black
  const nonBlackCount = derived.sampleWindows.filter((w) => !w.isBlack).length;
  const isAllBlack = derived.sampleWindows.length >= 4 && nonBlackCount === 0;

  const analysis: SourceVideoAnalysis = {
    sourceAssetId: asset.id,
    fingerprint,
    duration: probe.duration,
    fps: probe.fps || 30,
    isVfr: probe.isVfr,
    width: probe.width,
    height: probe.height,
    canDecode: !isAllBlack,
    decodeError: isAllBlack
      ? `Video "${asset.name}" chỉ chứa khung hình đen hoàn toàn.`
      : undefined,
    blackSegments: derived.blackSegments,
    freezeSegments: derived.freezeSegments,
    flashSegments: derived.flashSegments,
    motionScore: derived.motionScore,
    brightnessScore: derived.brightnessScore,
    visualVariationScore: derived.visualVariationScore,
    sharpnessScore: derived.sharpnessScore,
    sampleWindows: derived.sampleWindows,
    smartTrimCandidates: derived.smartTrimCandidates,
    analysisQuality: profile.sampleDensity,
    algorithmVersion: MUSIC_SYNC_ALGORITHM_VERSION,
    analysisVersion: MUSIC_SYNC_ANALYSIS_VERSION,
    createdAt: Date.now(),
  };

  if (analysis.canDecode) {
    await saveCachedVideoAnalysis(analysis);
  }

  return { analysis, fromCache: false };
}

export async function analyzeVideoAssetsBatch(
  assets: MediaAsset[],
  options: AnalyzeVideosBatchOptions = {}
): Promise<Record<string, SourceVideoAnalysis>> {
  const { signal, bypassCache = false, onProgress } = options;
  const profile = detectDeviceCapabilityProfile();
  const concurrency = Math.max(1, profile.recommendedConcurrency);

  const results: Record<string, SourceVideoAnalysis> = {};
  let completed = 0;
  let nextIdx = 0;

  const workerLoop = async () => {
    while (nextIdx < assets.length) {
      throwIfAborted(signal);
      const myIdx = nextIdx++;
      const asset = assets[myIdx];
      onProgress?.(completed, assets.length, asset.name);
      const { analysis } = await analyzeSingleVideoAssetForSync(asset, {
        signal,
        bypassCache,
      });
      results[asset.id] = analysis;
      completed++;
      onProgress?.(completed, assets.length, asset.name);
    }
  };

  const workers = Array.from(
    { length: Math.min(concurrency, Math.max(1, assets.length)) },
    () => workerLoop()
  );
  await Promise.all(workers);
  return results;
}
