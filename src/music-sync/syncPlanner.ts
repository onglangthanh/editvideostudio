import {
  AspectRatio,
  AudioClip,
  MediaAsset,
  ProjectState,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import {
  CutAnchorType,
  EditingStyle,
  GeneratedMusicSyncSequence,
  MusicAnalysisResult,
  MusicSyncConfig,
  MusicSyncScene,
  MusicTrimRegion,
  SmartTrimCandidate,
  SourceVideoAnalysis,
} from './types';
import { sliceMusicAnalysisToTrim } from './smartMusicTrim';

export interface ResolvedShotBounds {
  minShot: number;
  maxShot: number;
  targetAvgShot: number;
}

export interface SyncFeasibilityReport {
  feasible: boolean;
  errors: string[];
  warnings: string[];
  validVideoIds: string[];
  invalidVideoErrors: Array<{ assetId: string; name: string; reason: string }>;
  bounds: ResolvedShotBounds;
}

export interface RhythmParseResult {
  valid: boolean;
  rawDurations: number[];
  effectiveDurations: number[];
  rawSum: number;
  effectiveTotal: number;
  lastSceneDelta: number;
  errors: string[];
  warnings: string[];
  normalizedPattern: string;
}

export interface RhythmPreCheckReport {
  feasible: boolean;
  parsed: RhythmParseResult;
  targetTotalDuration: number;
  selectedVideoCount: number;
  usableVideoCount: number;
  totalPoolDuration: number;
  maxSingleInterval: number;
  loopingSceneCount: number;
  reusedPool: boolean;
  invalidVideos: Array<{ assetId: string; name: string; reason: string }>;
  errors: string[];
  warnings: string[];
}

export function parseRhythmDurationSequence(
  rawInput: string,
  targetTotalDurationSec?: number
): RhythmParseResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  const trimmed = (rawInput || '').trim();

  if (!trimmed) {
    return {
      valid: false,
      rawDurations: [],
      effectiveDurations: [],
      rawSum: 0,
      effectiveTotal: 0,
      lastSceneDelta: 0,
      errors: ['Hãy nhập chuỗi thời lượng phân cảnh (ví dụ: 1-1-0.5-3-4-2).'],
      warnings: [],
      normalizedPattern: '',
    };
  }

  const rawTokens = trimmed.split('-');
  const rawDurations: number[] = [];

  for (let i = 0; i < rawTokens.length; i++) {
    const tokenRaw = rawTokens[i].trim().replace(',', '.');
    if (!tokenRaw) {
      errors.push(
        `Cảnh #${i + 1} đang bị trống (tránh hai dấu "-" liên tiếp hoặc dấu "-" ở đầu/cuối).`
      );
      continue;
    }
    if (!/^\d+(?:\.\d+)?$/.test(tokenRaw)) {
      errors.push(
        `Giá trị "${rawTokens[i].trim()}" ở cảnh #${i + 1} không hợp lệ. Chỉ nhập số dương (ví dụ: 0.5, 1, 2.5) ngăn cách bằng "-".`
      );
      continue;
    }
    const val = Number(tokenRaw);
    if (!Number.isFinite(val) || val < 0.2) {
      errors.push(
        `Thời lượng cảnh #${i + 1} (${tokenRaw}s) phải tối thiểu từ 0.2 giây trở lên.`
      );
      continue;
    }
    if (val > 600) {
      errors.push(`Thời lượng cảnh #${i + 1} (${val}s) không được vượt quá 600 giây.`);
      continue;
    }
    rawDurations.push(Number(val.toFixed(3)));
  }

  if (rawDurations.length > 120) {
    errors.push(`Chuỗi có ${rawDurations.length} cảnh (tối đa 120 cảnh mỗi lần dựng).`);
  }

  if (errors.length > 0 || rawDurations.length === 0) {
    return {
      valid: false,
      rawDurations,
      effectiveDurations: rawDurations,
      rawSum: Number(rawDurations.reduce((a, b) => a + b, 0).toFixed(3)),
      effectiveTotal: 0,
      lastSceneDelta: 0,
      errors,
      warnings,
      normalizedPattern: rawDurations.join('-'),
    };
  }

  const rawSum = Number(rawDurations.reduce((a, b) => a + b, 0).toFixed(3));
  const effectiveDurations = [...rawDurations];
  let effectiveTotal = rawSum;
  let lastSceneDelta = 0;

  if (
    typeof targetTotalDurationSec === 'number' &&
    Number.isFinite(targetTotalDurationSec) &&
    targetTotalDurationSec > 0
  ) {
    const cleanTarget = Number(targetTotalDurationSec.toFixed(3));
    if (cleanTarget > rawSum + 0.005) {
      lastSceneDelta = Number((cleanTarget - rawSum).toFixed(3));
      const lastIdx = effectiveDurations.length - 1;
      effectiveDurations[lastIdx] = Number((effectiveDurations[lastIdx] + lastSceneDelta).toFixed(3));
      effectiveTotal = cleanTarget;
      warnings.push(
        `Tổng chuỗi (${rawSum}s) nhỏ hơn tổng thời lượng (${cleanTarget}s): cảnh cuối tự động tăng thêm +${lastSceneDelta}s (thành ${effectiveDurations[lastIdx]}s).`
      );
    } else if (cleanTarget < rawSum - 0.005) {
      effectiveTotal = rawSum;
      warnings.push(
        `Tổng chuỗi (${rawSum}s) đang lớn hơn mục tiêu đã nhập (${cleanTarget}s) — giữ nguyên đủ ${rawDurations.length} cảnh với tổng ${rawSum}s.`
      );
    }
  }

  return {
    valid: true,
    rawDurations,
    effectiveDurations,
    rawSum,
    effectiveTotal,
    lastSceneDelta,
    errors: [],
    warnings,
    normalizedPattern: effectiveDurations.join('-'),
  };
}

export function validateRhythmFeasibility(
  config: MusicSyncConfig,
  selectedVideos: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  fps = 30
): RhythmPreCheckReport {
  const parsed = parseRhythmDurationSequence(
    config.rhythmSequenceInput || '',
    config.rhythmTotalDuration
  );
  const errors: string[] = [...parsed.errors];
  const warnings: string[] = [...parsed.warnings];
  const invalidVideos: Array<{ assetId: string; name: string; reason: string }> = [];
  const usableList: Array<{ id: string; name: string; usable: number; maxSingle: number }> = [];

  const seen = new Set<string>();
  for (const vid of selectedVideos) {
    if (seen.has(vid.id)) continue;
    seen.add(vid.id);
    const va = videoAnalyses[vid.id];
    if (va && !va.canDecode) {
      invalidVideos.push({
        assetId: vid.id,
        name: vid.name,
        reason: va.decodeError || 'Video bị lỗi hoặc codec không hỗ trợ.',
      });
      continue;
    }
    const usable = va
      ? getTotalUsableVideoDuration(va)
      : Math.max(0, Number(vid.duration) || 0);
    const maxSingle = va
      ? getMaxUsableVideoDuration(va)
      : Math.max(0, Number(vid.duration) || 0);
    usableList.push({
      id: vid.id,
      name: vid.name,
      usable: Number(usable.toFixed(2)),
      maxSingle: Number(maxSingle.toFixed(2)),
    });
  }

  const totalPoolDuration = Number(
    usableList.reduce((s, v) => s + v.usable, 0).toFixed(2)
  );
  const maxSingleInterval = Number(
    usableList.reduce((mx, v) => Math.max(mx, v.maxSingle), 0).toFixed(2)
  );

  if (usableList.length < 1) {
    errors.push('Cần chọn ít nhất 1 video nguồn hợp lệ để phân phối vào chuỗi phân cảnh.');
  }

  if (config.selectionMode === 'manual') {
    if (invalidVideos.length > 0) {
      errors.push(
        `Chế độ dùng hết video đang chọn có ${invalidVideos.length} video bị lỗi không giải mã được. Hãy bỏ chọn hoặc thay thế.`
      );
    }
    if (usableList.length > 30) {
      errors.push(`Tối đa 30 video nguồn (đang chọn ${usableList.length} video).`);
    }
  }

  const frameTol = 1 / Math.max(1, fps);
  let loopingSceneCount = 0;
  let reusedPool = false;

  if (parsed.valid && usableList.length >= 1) {
    if (maxSingleInterval > 0) {
      loopingSceneCount = parsed.effectiveDurations.filter(
        (d) => d > maxSingleInterval - frameTol
      ).length;
    }
    if (loopingSceneCount > 0) {
      warnings.push(
        `Có ${loopingSceneCount} cảnh dài hơn video nguồn dài nhất (${maxSingleInterval.toFixed(
          1
        )}s) — hệ thống sẽ tự động lặp mượt (Auto-Loop) để đủ thời lượng.`
      );
    }
    if (totalPoolDuration < parsed.effectiveTotal - frameTol) {
      reusedPool = true;
      if (loopingSceneCount === 0) {
        warnings.push(
          `Tổng nguồn sạch (${totalPoolDuration.toFixed(
            1
          )}s) nhỏ hơn tổng chuỗi (${parsed.effectiveTotal.toFixed(
            1
          )}s) — một số đoạn video sẽ được sử dụng lại thông minh không liền kề.`
        );
      }
    }
  }

  return {
    feasible: errors.length === 0,
    parsed,
    targetTotalDuration: parsed.valid ? parsed.effectiveTotal : Math.max(0, config.rhythmTotalDuration || 0),
    selectedVideoCount: selectedVideos.length,
    usableVideoCount: usableList.length,
    totalPoolDuration,
    maxSingleInterval,
    loopingSceneCount,
    reusedPool,
    invalidVideos,
    errors,
    warnings,
  };
}

interface CutCandidate {
  frame: number;
  time: number;
  weight: number;
  cutType: CutAnchorType;
}

export function snapTimeToFrame(timeSec: number, fps: number): number {
  const safeFps = Math.max(1, fps);
  return Number((Math.round(timeSec * safeFps) / safeFps).toFixed(6));
}

export function timeToFrameIndex(timeSec: number, fps: number): number {
  return Math.max(0, Math.round(timeSec * Math.max(1, fps)));
}

export function frameIndexToTime(frameIdx: number, fps: number): number {
  return Number((frameIdx / Math.max(1, fps)).toFixed(6));
}

export interface CleanInterval {
  start: number;
  end: number;
}

export function getCleanVideoIntervals(analysis: SourceVideoAnalysis): CleanInterval[] {
  if (!analysis.canDecode || analysis.duration <= 0) return [];
  const eofMargin =
    analysis.duration > 1.2 ? 0.08 : analysis.duration > 0.5 ? 0.04 : 0.015;
  const maxSafeEnd = Number(
    Math.max(Math.min(0.1, analysis.duration), analysis.duration - eofMargin).toFixed(3)
  );

  if (!analysis.sampleWindows || analysis.sampleWindows.length === 0) {
    return [{ start: 0, end: maxSafeEnd }];
  }

  const intervals: CleanInterval[] = [];
  let curStart: number | null = null;
  let curEnd = 0;
  let followedBlack = false;

  for (const w of analysis.sampleWindows) {
    // Strictly exclude black/blank frames from usable intervals
    if (!w.isBlack) {
      if (curStart === null) {
        curStart = followedBlack ? w.start + 0.08 : w.start;
      }
      curEnd = Math.max(curEnd, w.end);
      followedBlack = false;
    } else {
      const clampedEnd = Math.min(maxSafeEnd, curEnd);
      if (curStart !== null && clampedEnd - curStart >= 0.25) {
        intervals.push({
          start: Number(Math.max(0, curStart).toFixed(3)),
          end: Number(clampedEnd.toFixed(3)),
        });
      }
      curStart = null;
      followedBlack = true;
    }
  }
  const finalClampedEnd = Math.min(maxSafeEnd, curEnd);
  if (curStart !== null && finalClampedEnd - curStart >= 0.25) {
    intervals.push({
      start: Number(Math.max(0, curStart).toFixed(3)),
      end: Number(finalClampedEnd.toFixed(3)),
    });
  }

  if (intervals.length === 0 && analysis.blackSegments.length === 0) {
    const safeHead = maxSafeEnd > 1.2 ? 0.08 : 0;
    return [{ start: safeHead, end: maxSafeEnd }];
  }
  return intervals;
}

export function getMaxUsableVideoDuration(analysis: SourceVideoAnalysis): number {
  const intervals = getCleanVideoIntervals(analysis);
  if (intervals.length === 0) return 0;
  let best = 0;
  for (const iv of intervals) {
    best = Math.max(best, iv.end - iv.start);
  }
  return Number(best.toFixed(3));
}

export function getTotalUsableVideoDuration(analysis: SourceVideoAnalysis): number {
  const intervals = getCleanVideoIntervals(analysis);
  const sum = intervals.reduce((acc, iv) => acc + Math.max(0, iv.end - iv.start), 0);
  return Number(sum.toFixed(3));
}

export function getRecommendedSceneCount(
  targetMusicDuration: number,
  editingStyle: EditingStyle,
  videoCount: number
): number {
  const dur = Math.max(3, targetMusicDuration || 30);
  let targetAvg = 2.0;
  switch (editingStyle) {
    case 'dynamic':
      targetAvg = 1.65;
      break;
    case 'social_media':
      targetAvg = 1.9;
      break;
    case 'cinematic':
      targetAvg = 2.65;
      break;
    case 'minimal':
      targetAvg = 3.2;
      break;
  }
  const byPace = Math.round(dur / targetAvg);
  const floorByVideos = Math.max(5, videoCount > 0 ? Math.max(videoCount, 6) : 6);
  const maxByMusic = Math.max(5, Math.min(60, Math.floor(dur / 0.5)));
  return Math.max(5, Math.min(maxByMusic, Math.max(floorByVideos, byPace)));
}

export function computeHybridShotBounds(
  config: MusicSyncConfig,
  music: MusicAnalysisResult
): ResolvedShotBounds {
  const totalDur = Math.max(0.5, music.duration);
  const sceneCount = Math.max(5, Math.min(60, Math.round(config.sceneCount)));
  const avgShot = totalDur / sceneCount;

  if (config.shotDurationMode === 'custom') {
    return {
      minShot: Number(config.minShotDuration.toFixed(2)),
      maxShot: Number(config.maxShotDuration.toFixed(2)),
      targetAvgShot: Number(avgShot.toFixed(2)),
    };
  }

  // Allow natural short cuts (0.5-2s) interleaved with medium/long shots (3-6.5s) across all styles
  let absMinFloor = 0.5;
  let absMaxCeil = 6.5;

  switch (config.editingStyle) {
    case 'dynamic':
      absMinFloor = 0.5;
      absMaxCeil = 4.8;
      break;
    case 'social_media':
      absMinFloor = 0.55;
      absMaxCeil = 5.5;
      break;
    case 'cinematic':
      absMinFloor = 0.75;
      absMaxCeil = 7.5;
      break;
    case 'minimal':
      absMinFloor = 0.9;
      absMaxCeil = 8.5;
      break;
  }

  // Keep minShot genuinely short so beats & quick cuts stay possible even when avgShot is larger
  const minShot =
    avgShot >= absMinFloor
      ? Number(Math.max(absMinFloor, Math.min(absMinFloor * 1.45, avgShot * 0.5)).toFixed(2))
      : absMinFloor;

  const maxShot =
    avgShot > absMaxCeil
      ? absMaxCeil
      : Number(Math.min(absMaxCeil, Math.max(minShot + 1.8, avgShot * 2.15)).toFixed(2));

  return {
    minShot,
    maxShot: Number(Math.max(minShot + 0.5, maxShot).toFixed(2)),
    targetAvgShot: Number(avgShot.toFixed(2)),
  };
}

export function validateSyncFeasibility(
  config: MusicSyncConfig,
  music: MusicAnalysisResult | null,
  sourceAssets: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  fps: number
): SyncFeasibilityReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const validVideoIds: string[] = [];
  const invalidVideoErrors: Array<{ assetId: string; name: string; reason: string }> = [];

  if (!music || music.duration <= 0.5) {
    errors.push('Chưa có tệp nhạc nền hợp lệ để đồng bộ.');
    return {
      feasible: false,
      errors,
      warnings,
      validVideoIds,
      invalidVideoErrors,
      bounds: { minShot: 0.8, maxShot: 5.0, targetAvgShot: 2.0 },
    };
  }

  if (music.warnings.length > 0) {
    warnings.push(...music.warnings);
  }

  const assetMap = new Map(sourceAssets.map((a) => [a.id, a]));
  const seenSourceIds = new Set<string>();

  for (const id of config.selectedSourceIds) {
    if (seenSourceIds.has(id)) continue;
    seenSourceIds.add(id);
    const asset = assetMap.get(id);
    const analysis = videoAnalyses[id];
    if (!asset) {
      invalidVideoErrors.push({
        assetId: id,
        name: id,
        reason: 'Video không tồn tại trong thư viện dự án.',
      });
      continue;
    }
    if (!analysis) {
      invalidVideoErrors.push({
        assetId: id,
        name: asset.name,
        reason: 'Video chưa được phân tích.',
      });
      continue;
    }
    if (!analysis.canDecode) {
      invalidVideoErrors.push({
        assetId: id,
        name: asset.name,
        reason: analysis.decodeError || 'Video bị lỗi hoặc codec không hỗ trợ giải mã.',
      });
      continue;
    }
    validVideoIds.push(id);
  }

  const sceneCount = Math.round(config.sceneCount);
  if (sceneCount < 5 || sceneCount > 60) {
    errors.push(`Số lượng cảnh (${sceneCount}) phải nằm trong khoảng từ 5 đến 60.`);
  }

  if (validVideoIds.length < 1) {
    errors.push(
      `Cần tối thiểu 1 video nguồn hợp lệ (hiện có ${validVideoIds.length} video hợp lệ${
        invalidVideoErrors.length > 0 ? `, ${invalidVideoErrors.length} video lỗi bị loại` : ''
      }).`
    );
  } else if (validVideoIds.length < 3) {
    warnings.push(
      `Đang dùng ${validVideoIds.length} video nguồn — hệ thống sẽ cắt thành nhiều đoạn không trùng khung hình. Thêm nhiều video hơn sẽ tăng độ đa dạng góc quay.`
    );
  }

  if (config.selectionMode === 'manual') {
    if (invalidVideoErrors.length > 0) {
      errors.push(
        `Chế độ Thủ công không thể tiếp tục vì có ${invalidVideoErrors.length} video lỗi không giải mã được. Vui lòng bỏ chọn hoặc thay thế các video lỗi.`
      );
    }
    if (validVideoIds.length > 30) {
      errors.push(
        `Mỗi lần dựng tối đa 30 video nguồn (bạn đang chọn ${validVideoIds.length} video).`
      );
    }
  }

  const bounds = computeHybridShotBounds(config, music);
  const frameAlignedTotal = snapTimeToFrame(music.duration, fps);

  if (config.shotDurationMode === 'custom') {
    if (bounds.minShot < 0.25) {
      errors.push('Thời lượng cảnh tối thiểu phải từ 0.25 giây trở lên.');
    }
    if (bounds.maxShot < bounds.minShot + 0.1) {
      errors.push('Thời lượng cảnh tối đa phải lớn hơn tối thiểu ít nhất 0.1 giây.');
    }
  }

  const minPossibleTotal = sceneCount * bounds.minShot;
  const maxPossibleTotal = sceneCount * bounds.maxShot;
  const frameTol = 1 / Math.max(1, fps);

  if (minPossibleTotal > frameAlignedTotal + frameTol) {
    const maxFitScenes = Math.max(5, Math.floor(frameAlignedTotal / bounds.minShot));
    errors.push(
      `Không khả thi: ${sceneCount} cảnh × tối thiểu ${bounds.minShot.toFixed(
        2
      )}s = ${minPossibleTotal.toFixed(2)}s, vượt quá thời lượng nhạc (${frameAlignedTotal.toFixed(
        2
      )}s). Hãy giảm xuống tối đa ${maxFitScenes} cảnh hoặc giảm thời lượng cảnh tối thiểu.`
    );
  }

  if (maxPossibleTotal < frameAlignedTotal - frameTol) {
    const minScenesNeeded = Math.min(60, Math.ceil(frameAlignedTotal / bounds.maxShot));
    errors.push(
      `Không khả thi: ${sceneCount} cảnh × tối đa ${bounds.maxShot.toFixed(
        2
      )}s = ${maxPossibleTotal.toFixed(2)}s, không đủ lấp đầy thời lượng nhạc (${frameAlignedTotal.toFixed(
        2
      )}s). Hãy tăng lên tối thiểu ${minScenesNeeded} cảnh.`
    );
  }

  // Total usable non-overlapping clean duration check across all selected valid videos
  if (errors.length === 0 && validVideoIds.length > 0) {
    const totalCleanCap = validVideoIds.reduce(
      (sum, id) => sum + getTotalUsableVideoDuration(videoAnalyses[id]),
      0
    );
    const maxSingleInterval = validVideoIds.reduce(
      (mx, id) => Math.max(mx, getMaxUsableVideoDuration(videoAnalyses[id])),
      0
    );
    const hasFittingVideo = maxSingleInterval >= bounds.minShot - frameTol;
    if (!hasFittingVideo) {
      errors.push(
        `Không có video nguồn nào dài tối thiểu ${bounds.minShot.toFixed(
          2
        )}s để cắt một cảnh hoàn chỉnh.`
      );
    } else if (totalCleanCap < frameAlignedTotal - frameTol) {
      const missingSec = Math.max(0.1, frameAlignedTotal - totalCleanCap);
      errors.push(
        `Tổng thời lượng sạch khả dụng của các video (${totalCleanCap.toFixed(
          1
        )}s) đang thiếu ${missingSec.toFixed(1)}s so với đoạn nhạc (${frameAlignedTotal.toFixed(
          1
        )}s) khi cắt không lặp khung hình.`
      );
    } else if (sceneCount * maxSingleInterval < frameAlignedTotal - frameTol) {
      const minScenesForShortClips = Math.min(
        60,
        Math.ceil(frameAlignedTotal / Math.max(0.25, maxSingleInterval))
      );
      errors.push(
        `Video nguồn dài nhất chỉ có ${maxSingleInterval.toFixed(
          1
        )}s sạch liên tục nên ${sceneCount} cảnh không thể phủ hết ${frameAlignedTotal.toFixed(
          1
        )}s nhạc. Hãy tăng lên tối thiểu ${minScenesForShortClips} cảnh.`
      );
    }
  }

  return {
    feasible: errors.length === 0,
    errors,
    warnings,
    validVideoIds,
    invalidVideoErrors,
    bounds,
  };
}

export interface PreCheckFeasibilityReport {
  feasible: boolean;
  hasMusic: boolean;
  targetMusicDuration: number;
  selectedVideoCount: number;
  usableVideoCount: number;
  totalPoolDuration: number;
  effectiveCapacityDuration: number;
  bounds: ResolvedShotBounds;
  shortfallSec: number;
  recommendedExtraVideoCount: number;
  recommendedExtraVideoMinDur: number;
  recommendedSceneCount: number | null;
  shortVideos: Array<{ assetId: string; name: string; duration: number; minRequired: number }>;
  invalidVideos: Array<{ assetId: string; name: string; reason: string }>;
  errors: string[];
  warnings: string[];
}

export function evaluatePreCheckFeasibility(
  config: MusicSyncConfig,
  targetMusicDuration: number,
  beatIntervalSec: number,
  selectedVideos: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  fps = 30
): PreCheckFeasibilityReport {
  const errors: string[] = [];
  const warnings: string[] = [];
  const invalidVideos: Array<{ assetId: string; name: string; reason: string }> = [];
  const usableList: Array<{ id: string; name: string; usable: number }> = [];

  const seen = new Set<string>();
  for (const vid of selectedVideos) {
    if (seen.has(vid.id)) continue;
    seen.add(vid.id);
    const va = videoAnalyses[vid.id];
    if (va && !va.canDecode) {
      invalidVideos.push({
        assetId: vid.id,
        name: vid.name,
        reason: va.decodeError || 'Video bị lỗi hoặc codec không hỗ trợ.',
      });
      continue;
    }
    const usable = va
      ? getTotalUsableVideoDuration(va)
      : Math.max(0, Number(vid.duration) || 0);
    usableList.push({
      id: vid.id,
      name: vid.name,
      usable: Number(usable.toFixed(2)),
    });
  }

  const totalPoolDuration = Number(
    usableList.reduce((s, v) => s + v.usable, 0).toFixed(2)
  );
  const safeMusicDur = Math.max(0, Number(targetMusicDuration) || 0);
  const hasMusic = safeMusicDur > 0.5;
  const mockMusic: MusicAnalysisResult = {
    musicAssetId: config.musicAssetId || '',
    fingerprint: '',
    duration: hasMusic ? safeMusicDur : 30,
    bpm: Math.round(60 / Math.max(0.3, beatIntervalSec || 0.5)),
    beatIntervalSec: beatIntervalSec || 0.5,
    beatTimestamps: [],
    strongBeats: [],
    barPositions: [],
    phraseBoundaries: [],
    energyCurve: [],
    energyHopSec: 0.25,
    highEnergyRegions: [],
    lowEnergyRegions: [],
    tempoChanges: [],
    confidence: 1,
    usedFallbackGrid: false,
    warnings: [],
    algorithmVersion: '',
    analysisVersion: 2,
    createdAt: 0,
  };

  const bounds = computeHybridShotBounds(config, mockMusic);
  const sceneCount = Math.round(config.sceneCount);
  const frameTol = 1 / Math.max(1, fps);
  const frameAlignedTotal = snapTimeToFrame(hasMusic ? safeMusicDur : 30, fps);

  if (!hasMusic) {
    errors.push('Chưa có tệp nhạc nền hoặc chưa xác định được thời lượng đoạn nhạc.');
  }

  if (usableList.length < 1) {
    const minEach = hasMusic ? Math.max(bounds.minShot, 4.0) : 4.0;
    errors.push(
      `Chưa có video nguồn hợp lệ. Hãy tải lên ít nhất 1 video (gợi ý 3–10 video, tổng thời lượng ≥ ${
        hasMusic ? frameAlignedTotal.toFixed(1) : minEach.toFixed(1)
      }s).`
    );
  }

  if (config.selectionMode === 'manual') {
    if (invalidVideos.length > 0) {
      errors.push(
        `Có ${invalidVideos.length} video không giải mã được ở chế độ Manual. Hãy bỏ chọn hoặc thay thế.`
      );
    }
    if (usableList.length > 30) {
      errors.push(`Tối đa 30 video nguồn (đang chọn ${usableList.length} video).`);
    }
  }

  // With multi-cut disjoint slicing, every video contributes its total clean duration without frame reuse
  const effectiveCapacityDuration = totalPoolDuration;

  const shortVideos = usableList
    .filter((v) => v.usable < bounds.minShot - frameTol)
    .map((v) => ({
      assetId: v.id,
      name: v.name,
      duration: v.usable,
      minRequired: bounds.minShot,
    }));

  let shortfallSec = 0;
  let recommendedExtraVideoCount = 0;
  let recommendedExtraVideoMinDur = 0;

  if (hasMusic) {
    const minPossibleTotal = sceneCount * bounds.minShot;
    const maxPossibleTotal = sceneCount * bounds.maxShot;

    if (minPossibleTotal > frameAlignedTotal + frameTol) {
      const maxFitScenes = Math.max(5, Math.floor(frameAlignedTotal / bounds.minShot));
      errors.push(
        `${sceneCount} cảnh × tối thiểu ${bounds.minShot.toFixed(
          2
        )}s = ${minPossibleTotal.toFixed(2)}s, vượt quá đoạn nhạc ${frameAlignedTotal.toFixed(
          2
        )}s. Hãy giảm xuống tối đa ${maxFitScenes} cảnh hoặc chọn đoạn nhạc dài hơn.`
      );
    } else if (maxPossibleTotal < frameAlignedTotal - frameTol) {
      shortfallSec = Number((frameAlignedTotal - maxPossibleTotal).toFixed(2));
      const minScenesNeeded = Math.min(60, Math.ceil(frameAlignedTotal / bounds.maxShot));
      errors.push(
        `${sceneCount} cảnh × tối đa ${bounds.maxShot.toFixed(
          2
        )}s = ${maxPossibleTotal.toFixed(2)}s, thiếu ${shortfallSec.toFixed(
          1
        )}s so với đoạn nhạc ${frameAlignedTotal.toFixed(
          1
        )}s. Hãy tăng lên tối thiểu ${minScenesNeeded} cảnh để đan xen nhiều đoạn cắt linh hoạt hơn.`
      );
    }

    if (usableList.length >= 1 && effectiveCapacityDuration < frameAlignedTotal - frameTol) {
      shortfallSec = Number((frameAlignedTotal - effectiveCapacityDuration).toFixed(2));
      const extraNeeded = Math.max(1, Math.ceil(shortfallSec / 5));
      const minDurEachExtra = Number(Math.max(bounds.minShot, shortfallSec / extraNeeded).toFixed(1));
      recommendedExtraVideoCount = extraNeeded;
      recommendedExtraVideoMinDur = minDurEachExtra;

      errors.push(
        `Tổng thời lượng video (${effectiveCapacityDuration.toFixed(
          1
        )}s) đang thiếu ${shortfallSec.toFixed(1)}s so với đoạn nhạc ${frameAlignedTotal.toFixed(
          1
        )}s (do không lặp lại khung hình). Cần bổ sung thêm video tổng thời lượng tối thiểu ${shortfallSec.toFixed(
          1
        )}s (ví dụ ${extraNeeded} video, mỗi video ≥ ${minDurEachExtra.toFixed(1)}s).`
      );
    } else if (usableList.length >= 1 && shortVideos.length === usableList.length) {
      errors.push(
        `Tất cả video hiện có đều ngắn hơn mức tối thiểu ${bounds.minShot.toFixed(
          1
        )}s/cảnh.`
      );
    } else if (usableList.length >= 1) {
      const maxSingleUsable = usableList.reduce((mx, v) => {
        const va = videoAnalyses[v.id];
        const singleMax = va ? getMaxUsableVideoDuration(va) : v.usable;
        return Math.max(mx, singleMax);
      }, 0);
      if (sceneCount * maxSingleUsable < frameAlignedTotal - frameTol) {
        const minScenesForShortClips = Math.min(
          60,
          Math.ceil(frameAlignedTotal / Math.max(0.25, maxSingleUsable))
        );
        errors.push(
          `Video nguồn dài nhất chỉ có ${maxSingleUsable.toFixed(
            1
          )}s nên ${sceneCount} cảnh không thể phủ hết ${frameAlignedTotal.toFixed(
            1
          )}s nhạc. Hãy tăng lên tối thiểu ${minScenesForShortClips} cảnh để chia nhỏ hợp lý hơn.`
        );
      }
    }
  }

  let recommendedSceneCount: number | null = null;
  if (hasMusic && usableList.length >= 1) {
    const rec = getRecommendedSceneCount(frameAlignedTotal, config.editingStyle, usableList.length);
    if (errors.length > 0) {
      const maxSingleUsable = usableList.reduce((mx, v) => {
        const va = videoAnalyses[v.id];
        const singleMax = va ? getMaxUsableVideoDuration(va) : v.usable;
        return Math.max(mx, singleMax);
      }, 0);
      const effectiveMaxShotForFit = Math.max(bounds.minShot, Math.min(bounds.maxShot, maxSingleUsable || bounds.maxShot));
      const minC = Math.max(5, Math.ceil(frameAlignedTotal / effectiveMaxShotForFit));
      const maxC = Math.min(60, Math.floor(frameAlignedTotal / bounds.minShot));
      if (minC <= maxC) {
        recommendedSceneCount = Math.max(minC, Math.min(maxC, rec));
      }
    }
  }

  if (usableList.length > 0 && errors.length === 0) {
    if (shortVideos.length > 0) {
      warnings.push(
        `${shortVideos.length} video quá ngắn (< ${bounds.minShot.toFixed(
          1
        )}s) sẽ được bỏ qua để nhường chỗ cho các cảnh cắt sạch từ video dài hơn.`
      );
    }
    const safetyHeadroom = effectiveCapacityDuration - frameAlignedTotal;
    if (safetyHeadroom < 1.5 && Object.keys(videoAnalyses).length < selectedVideos.length) {
      warnings.push(
        `Tổng thời lượng video sát ngưỡng nhạc (dư ${Math.max(0, safetyHeadroom).toFixed(
          1
        )}s). Nếu có đoạn đen đầu/cuối, hãy bổ sung thêm 1 video dự phòng.`
      );
    }
  }

  return {
    feasible: errors.length === 0,
    hasMusic,
    targetMusicDuration: safeMusicDur,
    selectedVideoCount: selectedVideos.length,
    usableVideoCount: usableList.length,
    totalPoolDuration,
    effectiveCapacityDuration,
    bounds,
    shortfallSec,
    recommendedExtraVideoCount,
    recommendedExtraVideoMinDur,
    recommendedSceneCount,
    shortVideos,
    invalidVideos,
    errors,
    warnings,
  };
}

function getEnergyAtTime(music: MusicAnalysisResult, timeSec: number): number {
  if (!music.energyCurve || music.energyCurve.length === 0) return 0.5;
  const idx = Math.max(
    0,
    Math.min(
      music.energyCurve.length - 1,
      Math.round(timeSec / Math.max(0.05, music.energyHopSec || 0.25))
    )
  );
  return music.energyCurve[idx] ?? 0.5;
}

function getAverageEnergyInInterval(
  music: MusicAnalysisResult,
  startSec: number,
  endSec: number
): number {
  if (!music.energyCurve || music.energyCurve.length === 0) return 0.5;
  const hop = Math.max(0.05, music.energyHopSec || 0.25);
  const i0 = Math.max(0, Math.floor(startSec / hop));
  const i1 = Math.min(music.energyCurve.length - 1, Math.ceil(endSec / hop));
  let sum = 0;
  let cnt = 0;
  for (let i = i0; i <= i1; i++) {
    sum += music.energyCurve[i] ?? 0.5;
    cnt++;
  }
  return cnt > 0 ? sum / cnt : 0.5;
}

function buildCutCandidates(
  music: MusicAnalysisResult,
  totalFrames: number,
  fps: number,
  config: MusicSyncConfig,
  minFrames: number,
  maxFrames: number
): CutCandidate[] {
  const byFrame = new Map<number, CutCandidate>();

  const register = (time: number, weight: number, cutType: CutAnchorType) => {
    const f = timeToFrameIndex(time, fps);
    if (f <= 0 || f >= totalFrames) return;
    const prev = byFrame.get(f);
    if (!prev || weight > prev.weight) {
      byFrame.set(f, {
        frame: f,
        time: frameIndexToTime(f, fps),
        weight,
        cutType,
      });
    }
  };

  // Musical priority hierarchy
  const strongBonus = config.strongBeatPriority ? 1.0 : 0.72;
  for (const t of music.barPositions) {
    register(t, 1.0 * strongBonus, 'bar');
  }
  for (const t of music.strongBeats) {
    register(t, 0.82 * strongBonus, 'strong_beat');
  }
  for (const reg of music.highEnergyRegions) {
    register(reg.start, 0.74, 'energy_peak');
    register(reg.end, 0.6, 'energy_peak');
  }
  for (const tc of music.tempoChanges) {
    register(tc.time, 0.68, 'adaptive');
  }
  for (const t of music.beatTimestamps) {
    // Deliberately lower weight than strong beats & bars so we don't cut every beat
    register(t, config.strongBeatPriority ? 0.32 : 0.55, 'beat');
  }

  // Ensure connectivity between minFrames..maxFrames by inserting sparse adaptive points in large gaps
  const existingFrames = [0, ...Array.from(byFrame.keys()).sort((a, b) => a - b), totalFrames];
  const stepGap = Math.max(minFrames, Math.round((minFrames + maxFrames) * 0.45));
  for (let i = 0; i < existingFrames.length - 1; i++) {
    const a = existingFrames[i];
    const b = existingFrames[i + 1];
    if (b - a > Math.max(minFrames, Math.round(maxFrames * 0.75))) {
      for (let f = a + stepGap; f < b - Math.round(minFrames * 0.4); f += stepGap) {
        register(frameIndexToTime(f, fps), 0.14, 'adaptive');
      }
    }
  }

  const list = Array.from(byFrame.values()).sort((a, b) => a.frame - b.frame);

  // Deduplicate too-dense candidates (within 0.22s) keeping highest weight
  const minGapFrames = Math.max(2, Math.round(0.22 * fps));
  const filtered: CutCandidate[] = [];
  for (const cand of list) {
    const last = filtered[filtered.length - 1];
    if (last && cand.frame - last.frame < minGapFrames) {
      if (cand.weight > last.weight) {
        filtered[filtered.length - 1] = cand;
      }
    } else {
      filtered.push(cand);
    }
  }

  return [
    { frame: 0, time: 0, weight: 1.0, cutType: 'bar' },
    ...filtered,
    {
      frame: totalFrames,
      time: frameIndexToTime(totalFrames, fps),
      weight: 1.0,
      cutType: 'end_boundary',
    },
  ];
}

function planBeatOptimalFrameCuts(
  music: MusicAnalysisResult,
  sceneCount: number,
  fps: number,
  bounds: ResolvedShotBounds,
  config: MusicSyncConfig,
  seedVariant: number
): { frameCuts: number[]; cutTypes: CutAnchorType[] } {
  const frameAlignedTotal = snapTimeToFrame(music.duration, fps);
  const totalFrames = timeToFrameIndex(frameAlignedTotal, fps);
  const minFrames = Math.max(1, Math.round(bounds.minShot * fps));
  const maxFrames = Math.max(minFrames, Math.round(bounds.maxShot * fps));
  const avgFrames = totalFrames / sceneCount;

  const candidates = buildCutCandidates(
    music,
    totalFrames,
    fps,
    config,
    minFrames,
    maxFrames
  );
  const M = candidates.length;

  // DP: dp[k][j] = max score using k scenes ending at candidate j
  const NEG_INF = -1e9;
  const dp: Float64Array[] = Array.from({ length: sceneCount + 1 }, () =>
    new Float64Array(M).fill(NEG_INF)
  );
  const parent: Int32Array[] = Array.from({ length: sceneCount + 1 }, () =>
    new Int32Array(M).fill(-1)
  );
  dp[0][0] = 0;

  for (let k = 1; k <= sceneCount; k++) {
    const jStart = k === sceneCount ? M - 1 : k;
    const jEnd = k === sceneCount ? M - 1 : M - 1 - (sceneCount - k);

    for (let j = jStart; j <= jEnd; j++) {
      const endCand = candidates[j];
      let bestScore = NEG_INF;
      let bestPrev = -1;

      for (let i = k - 1; i < j; i++) {
        if (dp[k - 1][i] <= NEG_INF * 0.5) continue;
        const startCand = candidates[i];
        const spanFrames = endCand.frame - startCand.frame;
        if (spanFrames < minFrames || spanFrames > maxFrames) continue;

        // Remaining feasibility pruning
        const remScenes = sceneCount - k;
        const remFrames = totalFrames - endCand.frame;
        if (remScenes === 0 && remFrames !== 0) continue;
        if (
          remScenes > 0 &&
          (remFrames < remScenes * minFrames || remFrames > remScenes * maxFrames)
        ) {
          continue;
        }

        const avgSlotEnergy = getAverageEnergyInInterval(
          music,
          startCand.time,
          endCand.time
        );

        // Contrasting rhythmic pacing: mix short punchy shots (0.5-1.8s) with medium (2-3.5s) & hero holds (4-6.5s)
        const patternPhase = (k + seedVariant) % 4;
        let desiredFrames = avgFrames;
        if (config.adaptiveBeatDistribution) {
          if (config.editingStyle === 'dynamic') {
            desiredFrames =
              avgSlotEnergy > 0.62 || patternPhase === 1
                ? Math.max(minFrames, Math.min(avgFrames * 0.72, 1.35 * fps))
                : patternPhase === 3
                ? Math.min(maxFrames, Math.max(avgFrames * 1.45, 2.8 * fps))
                : avgFrames * 0.95;
          } else if (config.editingStyle === 'social_media') {
            if (k === 1) {
              desiredFrames = Math.max(minFrames, Math.min(avgFrames * 0.75, 1.4 * fps));
            } else if (avgSlotEnergy > 0.58 || patternPhase === 2) {
              desiredFrames = Math.max(minFrames, Math.min(avgFrames * 0.7, 1.6 * fps));
            } else {
              desiredFrames = Math.min(maxFrames, Math.max(avgFrames * 1.35, 3.2 * fps));
            }
          } else if (config.editingStyle === 'cinematic') {
            desiredFrames =
              patternPhase === 1 || avgSlotEnergy > 0.7
                ? Math.max(minFrames, Math.min(avgFrames * 0.65, 1.8 * fps))
                : patternPhase === 0 || avgSlotEnergy < 0.42
                ? Math.min(maxFrames, Math.max(avgFrames * 1.55, 4.4 * fps))
                : avgFrames * 1.05;
          } else {
            desiredFrames =
              patternPhase === 2
                ? Math.max(minFrames, avgFrames * 0.68)
                : avgFrames * 1.25;
          }
        }
        desiredFrames = Math.max(minFrames, Math.min(maxFrames, desiredFrames));

        const durError =
          Math.abs(spanFrames - desiredFrames) / Math.max(1, maxFrames - minFrames);
        const pacingScore = Math.max(0, 1 - durError * 0.68);

        // Reward duration variety vs previous cut so consecutive scenes avoid robotic equal lengths
        const prevStartFrame = i > 0 && parent[k - 1][i] >= 0 ? candidates[parent[k - 1][i]].frame : -1;
        const prevSpan = prevStartFrame >= 0 ? startCand.frame - prevStartFrame : -1;
        const varietyBonus =
          prevSpan > 0
            ? Math.min(0.42, (Math.abs(spanFrames - prevSpan) / Math.max(1, avgFrames)) * 0.35)
            : 0;

        // Penalize robotic exact-average cuts when the cut point isn't a musical bar/strong beat
        const equalDivPenalty =
          Math.abs(spanFrames - avgFrames) <= 2 &&
          endCand.cutType !== 'bar' &&
          endCand.cutType !== 'strong_beat'
            ? -0.35
            : 0;

        // Penalize cutting on every single weak beat when style prefers phrase/bar cuts
        const singleBeatPenalty =
          music.beatIntervalSec > 0 &&
          Math.abs(spanFrames / fps - music.beatIntervalSec) < 0.09 &&
          config.editingStyle !== 'dynamic'
            ? -0.2
            : 0;

        const variantJitter =
          seedVariant > 0
            ? Math.sin((k * 17 + j * 31 + seedVariant * 23) * 1.73) * 0.36
            : 0;

        const candScore =
          endCand.weight * 1.3 +
          pacingScore * 0.65 +
          varietyBonus +
          equalDivPenalty +
          singleBeatPenalty +
          variantJitter;

        const total = dp[k - 1][i] + candScore;
        if (total > bestScore) {
          bestScore = total;
          bestPrev = i;
        }
      }

      dp[k][j] = bestScore;
      parent[k][j] = bestPrev;
    }
  }

  // Reconstruct DP path if valid
  if (dp[sceneCount][M - 1] > NEG_INF * 0.5) {
    const frameCuts = new Array<number>(sceneCount + 1);
    const cutTypes = new Array<CutAnchorType>(sceneCount);
    let currIdx = M - 1;
    for (let k = sceneCount; k >= 1; k--) {
      frameCuts[k] = candidates[currIdx].frame;
      cutTypes[k - 1] = candidates[currIdx].cutType;
      currIdx = parent[k][currIdx];
    }
    frameCuts[0] = 0;
    return { frameCuts, cutTypes };
  }

  // Fallback bounded cut allocation if candidate grid had no exact path (still beat-snapped where possible)
  const frameCuts = [0];
  const cutTypes: CutAnchorType[] = [];
  let cursor = 0;
  for (let k = 1; k < sceneCount; k++) {
    const rem = sceneCount - k;
    const low = Math.max(cursor + minFrames, totalFrames - rem * maxFrames);
    const high = Math.min(cursor + maxFrames, totalFrames - rem * minFrames);
    const ideal = Math.round((k / sceneCount) * totalFrames);
    // Find best musical candidate inside [low, high]
    let bestCand: CutCandidate | null = null;
    for (const c of candidates) {
      if (c.frame >= low && c.frame <= high) {
        const distScore = 1 - Math.abs(c.frame - ideal) / Math.max(1, high - low + 1);
        const s = c.weight + distScore * 0.4;
        if (!bestCand || s > bestCand.weight) {
          bestCand = { ...c, weight: s };
        }
      }
    }
    const chosenFrame = bestCand
      ? bestCand.frame
      : Math.max(low, Math.min(high, ideal));
    frameCuts.push(chosenFrame);
    cutTypes.push(bestCand ? bestCand.cutType : 'adaptive');
    cursor = chosenFrame;
  }
  frameCuts.push(totalFrames);
  cutTypes.push('end_boundary');

  return { frameCuts, cutTypes };
}

// Subtract [usedStart, usedEnd] from free intervals with a 15ms safety margin so zero frames repeat
export function subtractUsedInterval(
  intervals: CleanInterval[],
  usedStart: number,
  usedEnd: number,
  guardSec = 0.015
): CleanInterval[] {
  const cutA = usedStart - guardSec;
  const cutB = usedEnd + guardSec;
  const out: CleanInterval[] = [];
  for (const iv of intervals) {
    if (cutB <= iv.start || cutA >= iv.end) {
      out.push(iv);
      continue;
    }
    if (cutA - iv.start >= 0.25) {
      out.push({
        start: iv.start,
        end: Number(cutA.toFixed(3)),
      });
    }
    if (iv.end - cutB >= 0.25) {
      out.push({
        start: Number(cutB.toFixed(3)),
        end: iv.end,
      });
    }
  }
  return out;
}

function getAllIntervalsFreeAfterScenes(
  validPoolIds: string[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  scenesToRespect: MusicSyncScene[]
): Record<string, CleanInterval[]> {
  const map: Record<string, CleanInterval[]> = {};
  for (const id of validPoolIds) {
    const va = videoAnalyses[id];
    map[id] = va ? getCleanVideoIntervals(va).map((iv) => ({ ...iv })) : [];
  }
  for (const sc of scenesToRespect) {
    if (!map[sc.sourceAssetId]) continue;
    map[sc.sourceAssetId] = subtractUsedInterval(
      map[sc.sourceAssetId],
      sc.sourceIn,
      sc.sourceOut
    );
  }
  return map;
}

function getMaxIntervalLength(intervals: CleanInterval[]): number {
  let mx = 0;
  for (const iv of intervals) {
    mx = Math.max(mx, iv.end - iv.start);
  }
  return mx;
}

export interface SceneVisualHint {
  meanLuma?: number;
  motionScore?: number;
}

function getSliceVisualSummary(
  analysis: SourceVideoAnalysis,
  inPoint: number,
  outPoint: number
): { meanLuma: number; motionScore: number } {
  const wins = (analysis.sampleWindows || []).filter(
    (w) => w.end > inPoint && w.start < outPoint && !w.isBlack
  );
  if (wins.length === 0) {
    return {
      meanLuma: analysis.brightnessScore * 0.65,
      motionScore: analysis.motionScore,
    };
  }
  const lastWin = wins[wins.length - 1];
  const avgMotion =
    wins.reduce((s, w) => s + w.motionScore, 0) / Math.max(1, wins.length);
  return {
    meanLuma: lastWin.meanLuma,
    motionScore: avgMotion,
  };
}

export function pickBestCleanWindowInIntervals(
  analysis: SourceVideoAnalysis,
  freeIntervals: CleanInterval[],
  slotDuration: number,
  style: EditingStyle,
  sceneIndex: number,
  seedVariant: number,
  excludeSourceIn?: number,
  preferEdgePacking = true,
  prevSceneHint?: SceneVisualHint
): {
  sourceIn: number;
  sourceOut: number;
  trimRegionLabel: MusicSyncScene['trimRegionLabel'];
} | null {
  const safeDur = Math.max(0.1, analysis.duration);
  const clampedSlot = Math.min(slotDuration, safeDur);
  const tol = 0.015;

  const fitting = freeIntervals.filter((iv) => iv.end - iv.start >= clampedSlot - tol);
  if (fitting.length === 0) return null;

  const scoreFullCoveredWindow = (
    inPt: number,
    outPt: number,
    iv: CleanInterval
  ): number => {
    const covered = (analysis.sampleWindows || []).filter(
      (w) => w.end > inPt + 0.01 && w.start < outPt - 0.01
    );
    if (covered.length === 0) return 0.45;

    let sharpSum = 0;
    let brightSum = 0;
    let varSum = 0;
    let motionSum = 0;
    let maxJump = 0;
    let blackCnt = 0;
    let freezeCnt = 0;
    let flashCnt = 0;
    let shakeCnt = 0;

    for (let i = 0; i < covered.length; i++) {
      const w = covered[i];
      sharpSum += w.sharpnessScore ?? 0.55;
      brightSum += w.brightnessScore;
      varSum += w.visualVariation;
      motionSum += w.motionScore;
      if (w.isBlack) blackCnt++;
      if (w.isFreeze) freezeCnt++;
      if (w.isFlash) flashCnt++;
      if (w.isHighShake) shakeCnt++;
      if (i > 0) {
        maxJump = Math.max(maxJump, Math.abs(w.meanLuma - covered[i - 1].meanLuma));
      }
    }

    const n = covered.length;
    const avgSharp = sharpSum / n;
    const avgBright = brightSum / n;
    const avgVar = varSum / n;
    const avgMotion = motionSum / n;

    // Penalize boundary cuts landing right on flash/high-shake/freeze/blur windows
    const entryWin = covered[0];
    const exitWin = covered[covered.length - 1];
    let boundaryPenalty = 0;
    if (entryWin.isFlash || entryWin.isHighShake || entryWin.isFreeze) boundaryPenalty += 0.28;
    if (exitWin.isFlash || exitWin.isHighShake) boundaryPenalty += 0.22;
    if ((entryWin.sharpnessScore ?? 0.55) < 0.24) boundaryPenalty += 0.16;

    // Penalize sudden brightness changes / strobing inside the selected cut
    const stabilityPenalty =
      blackCnt * 2.5 +
      flashCnt * 0.55 +
      (freezeCnt / n) * 0.45 +
      (shakeCnt / n) * 0.35 +
      Math.max(0, maxJump - 0.14) * 1.1;

    const qualityBase =
      style === 'dynamic' || style === 'social_media'
        ? avgMotion * 0.34 + avgSharp * 0.26 + avgVar * 0.22 + avgBright * 0.18
        : avgSharp * 0.32 + avgBright * 0.28 + avgVar * 0.22 + avgMotion * 0.18;

    // Visual continuity with the preceding scene's exit frame
    let continuityBonus = 0;
    if (prevSceneHint) {
      if (typeof prevSceneHint.meanLuma === 'number') {
        const lumaDiff = Math.abs(entryWin.meanLuma - prevSceneHint.meanLuma);
        continuityBonus += Math.max(-0.18, (0.35 - lumaDiff) * 0.42);
      }
      if (typeof prevSceneHint.motionScore === 'number') {
        const motionDiff = Math.abs(entryWin.motionScore - prevSceneHint.motionScore);
        continuityBonus += Math.max(-0.08, (0.4 - motionDiff) * 0.18);
      }
    }

    // Penalize landing right on container 0.00s shutter or raw EOF when spare room exists
    const spareInIv = Math.max(0, iv.end - iv.start - (outPt - inPt));
    let rawBoundaryPenalty = 0;
    if (spareInIv >= 0.32) {
      if (inPt <= 0.08) rawBoundaryPenalty += 0.14;
      if (outPt >= safeDur - 0.12) rawBoundaryPenalty += 0.14;
    }
    const edgeMargin = inPt > iv.start + 0.08 ? 0.05 : 0;

    return (
      qualityBase +
      continuityBonus +
      edgeMargin -
      boundaryPenalty -
      stabilityPenalty -
      rawBoundaryPenalty
    );
  };

  const rawAnchors: Array<{
    inPoint: number;
    label: MusicSyncScene['trimRegionLabel'];
    baseScore: number;
  }> = [];

  for (const iv of fitting) {
    const effLen = iv.end - iv.start;
    const effectiveSlot = Math.min(clampedSlot, effLen);
    const localMaxIn = Math.max(iv.start, iv.end - effectiveSlot);
    const spare = Math.max(0, localMaxIn - iv.start);

    // Helper: light bin-packing bonus so visual quality stays dominant over extreme edges
    const calcPackingBonus = (pt: number) => {
      if (!preferEdgePacking || spare < 0.12) return 0.1;
      const leftRem = pt - iv.start;
      const rightRem = iv.end - (pt + effectiveSlot);
      const maxRem = Math.max(leftRem, rightRem);
      return (maxRem / Math.max(0.1, spare)) * 0.15;
    };

    // 1. Anchors from sampleWindows inside this clean interval
    for (const win of analysis.sampleWindows || []) {
      if (win.isBlack) continue;
      if (win.start < iv.start - 0.05 || win.start > localMaxIn + 0.05) continue;
      const safeEdgePad = spare >= 0.35 && iv.start <= 0.04 ? 0.12 : 0;
      const minIn = Math.min(localMaxIn, iv.start + safeEdgePad);
      const inPt = Number(Math.max(minIn, Math.min(localMaxIn, win.start)).toFixed(3));
      const outPt = Math.min(iv.end, inPt + effectiveSlot);
      const frac = inPt / Math.max(0.1, safeDur);
      const label: MusicSyncScene['trimRegionLabel'] =
        win.motionScore > 0.68 && !win.isHighShake
          ? 'Điểm nhấn'
          : frac < 0.28
          ? 'Đầu'
          : frac < 0.66
          ? 'Giữa'
          : 'Cuối';

      const fullWinScore = scoreFullCoveredWindow(inPt, outPt, iv);
      rawAnchors.push({
        inPoint: inPt,
        label,
        baseScore: fullWinScore + calcPackingBonus(inPt),
      });
    }

    // 2. SmartTrimCandidates falling inside this clean interval
    for (const cand of analysis.smartTrimCandidates || []) {
      if (cand.inPoint < iv.start - 0.05 || cand.inPoint > localMaxIn + 0.05) continue;
      const inPt = Number(Math.max(iv.start, Math.min(localMaxIn, cand.inPoint)).toFixed(3));
      const outPt = Math.min(iv.end, inPt + effectiveSlot);
      const labelMap: Record<SmartTrimCandidate['region'], MusicSyncScene['trimRegionLabel']> = {
        start: 'Đầu',
        middle: 'Giữa',
        end: 'Cuối',
        highlight: 'Điểm nhấn',
      };
      const fullWinScore = scoreFullCoveredWindow(inPt, outPt, iv);
      rawAnchors.push({
        inPoint: inPt,
        label: labelMap[cand.region],
        baseScore: cand.score * 0.35 + fullWinScore * 0.7 + calcPackingBonus(inPt),
      });
    }

    // 3. Clean interior fallback candidates with head/tail shutter clearance
    const insetStart = spare >= 0.35 ? Math.min(localMaxIn, iv.start + 0.14) : iv.start;
    const insetEnd = spare >= 0.35 ? Math.max(insetStart, localMaxIn - 0.12) : localMaxIn;
    const edgePts =
      spare >= 0.2
        ? [insetStart, insetEnd, Number((iv.start + spare * 0.5).toFixed(3))]
        : [iv.start];
    for (const ep of edgePts) {
      const inPt = Number(ep.toFixed(3));
      const outPt = Math.min(iv.end, inPt + effectiveSlot);
      const frac = inPt / Math.max(0.1, safeDur);
      const label: MusicSyncScene['trimRegionLabel'] =
        frac < 0.28 ? 'Đầu' : frac < 0.66 ? 'Giữa' : 'Cuối';
      const fullWinScore = scoreFullCoveredWindow(inPt, outPt, iv);
      rawAnchors.push({
        inPoint: inPt,
        label,
        baseScore: fullWinScore * 0.85 + calcPackingBonus(ep),
      });
    }
  }

  rawAnchors.sort((a, b) => b.baseScore - a.baseScore);
  const uniqueAnchors: typeof rawAnchors = [];
  for (const a of rawAnchors) {
    if (!uniqueAnchors.some((u) => Math.abs(u.inPoint - a.inPoint) < 0.2)) {
      uniqueAnchors.push(a);
    }
  }

  let candidatePool = uniqueAnchors.slice(0, Math.min(6, uniqueAnchors.length));
  if (excludeSourceIn !== undefined && candidatePool.length > 1) {
    const distinct = candidatePool.filter((a) => Math.abs(a.inPoint - excludeSourceIn) >= 0.16);
    if (distinct.length > 0) {
      candidatePool = distinct;
    }
  }

  const pickIdx = seedVariant > 0 ? (seedVariant + sceneIndex) % candidatePool.length : 0;
  const chosen = candidatePool[pickIdx] ?? uniqueAnchors[0];
  const chosenIv =
    fitting.find(
      (iv) => chosen.inPoint >= iv.start - 0.005 && chosen.inPoint <= iv.end + 0.005
    ) ?? fitting[0];

  const actualSlot = Math.min(clampedSlot, chosenIv.end - chosenIv.start);
  const maxStartInIv = Math.max(chosenIv.start, chosenIv.end - actualSlot);
  const sourceIn = Number(Math.max(0, Math.max(chosenIv.start, Math.min(maxStartInIv, chosen.inPoint))).toFixed(3));
  const rawOut = Math.min(chosenIv.end, sourceIn + clampedSlot);
  const sourceOut = Number(Math.max(sourceIn + 0.04, Math.min(safeDur, rawOut)).toFixed(3));

  return {
    sourceIn,
    sourceOut,
    trimRegionLabel: chosen.label,
  };
}

export function pickSmartTrimWindow(
  analysis: SourceVideoAnalysis,
  slotDuration: number,
  style: EditingStyle,
  sceneIndex: number,
  seedVariant: number,
  excludeSourceIn?: number
): {
  sourceIn: number;
  sourceOut: number;
  trimRegionLabel: MusicSyncScene['trimRegionLabel'];
} {
  const intervals = getCleanVideoIntervals(analysis);
  const picked = pickBestCleanWindowInIntervals(
    analysis,
    intervals.length > 0 ? intervals : [{ start: 0, end: Math.max(0.1, analysis.duration) }],
    slotDuration,
    style,
    sceneIndex,
    seedVariant,
    excludeSourceIn,
    false
  );
  if (picked) return picked;

  const clampedSlot = Math.min(slotDuration, Math.max(0.1, analysis.duration));
  return {
    sourceIn: 0,
    sourceOut: Number(clampedSlot.toFixed(3)),
    trimRegionLabel: 'Đầu',
  };
}

function rebalanceCutsForPackableIntervals(
  initialCuts: number[],
  initialCutTypes: CutAnchorType[],
  minFrames: number,
  maxFrames: number,
  slotCapFrames: number[],
  music: MusicAnalysisResult,
  fps: number
): { frameCuts: number[]; cutTypes: CutAnchorType[] } {
  const n = slotCapFrames.length;
  const totalFrames = initialCuts[n];
  const durations = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    durations[i] = initialCuts[i + 1] - initialCuts[i];
  }

  const sceneMaxFrames = slotCapFrames.map((cap) =>
    Math.min(maxFrames, Math.max(minFrames, cap))
  );

  for (let iter = 0; iter < n * 4; iter++) {
    let deficit = 0;
    for (let i = 0; i < n; i++) {
      if (durations[i] > sceneMaxFrames[i]) {
        deficit += durations[i] - sceneMaxFrames[i];
        durations[i] = sceneMaxFrames[i];
      } else if (durations[i] < minFrames) {
        deficit -= minFrames - durations[i];
        durations[i] = minFrames;
      }
    }
    if (deficit === 0) break;

    if (deficit > 0) {
      for (let i = 0; i < n && deficit > 0; i++) {
        const slack = sceneMaxFrames[i] - durations[i];
        if (slack > 0) {
          const take = Math.min(slack, deficit);
          durations[i] += take;
          deficit -= take;
        }
      }
    } else {
      let need = -deficit;
      for (let i = 0; i < n && need > 0; i++) {
        const slack = durations[i] - minFrames;
        if (slack > 0) {
          const give = Math.min(slack, need);
          durations[i] -= give;
          need -= give;
        }
      }
    }
    if (deficit !== 0) break;
  }

  const finalCuts = [0];
  let acc = 0;
  for (let i = 0; i < n; i++) {
    acc += durations[i];
    finalCuts.push(acc);
  }
  finalCuts[n] = totalFrames;

  const beatSet = new Set(
    [...music.barPositions, ...music.strongBeats].map((t) => timeToFrameIndex(t, fps))
  );
  const cutTypes = [...initialCutTypes];
  for (let i = 0; i < n - 1; i++) {
    if (beatSet.has(finalCuts[i + 1])) {
      cutTypes[i] = 'strong_beat';
    }
  }

  return { frameCuts: finalCuts, cutTypes };
}

interface AllocatedSlotSlice {
  sourceAssetId: string;
  sourceIn: number;
  sourceOut: number;
  trimRegionLabel: MusicSyncScene['trimRegionLabel'];
  loop?: boolean;
}

function allocateDisjointMultiCutSlices(
  validIds: string[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  music: MusicAnalysisResult | null,
  frameCuts: number[],
  fps: number,
  config: MusicSyncConfig,
  seedVariant: number,
  options?: {
    slotEnergies?: number[];
    allowLoopFallback?: boolean;
  }
): AllocatedSlotSlice[] | null {
  const sceneCount = frameCuts.length - 1;
  const slotDurs = Array.from({ length: sceneCount }, (_, i) =>
    Number(frameIndexToTime(frameCuts[i + 1] - frameCuts[i], fps).toFixed(6))
  );
  const slotEnergies =
    options?.slotEnergies && options.slotEnergies.length === sceneCount
      ? options.slotEnergies
      : Array.from({ length: sceneCount }, (_, i) =>
          music
            ? getAverageEnergyInInterval(
                music,
                frameIndexToTime(frameCuts[i], fps),
                frameIndexToTime(frameCuts[i + 1], fps)
              )
            : 0.5
        );

  // Build prioritized pool ordering
  const rankedPool = [...validIds];
  if (config.selectionMode === 'auto' && config.smartOrder) {
    rankedPool.sort((a, b) => {
      const va = videoAnalyses[a];
      const vb = videoAnalyses[b];
      const sa = va.motionScore * 0.4 + va.visualVariationScore * 0.35 + va.brightnessScore * 0.25;
      const sb = vb.motionScore * 0.4 + vb.visualVariationScore * 0.35 + vb.brightnessScore * 0.25;
      return sb - sa;
    });
  } else if (seedVariant > 0 && rankedPool.length > 1) {
    const shift = seedVariant % rankedPool.length;
    const rotated = [...rankedPool.slice(shift), ...rankedPool.slice(0, shift)];
    rankedPool.splice(0, rankedPool.length, ...rotated);
  }

  const scoreCandidateVideo = (
    vid: string,
    slotIdx: number,
    reqDur: number,
    slotEnergy: number,
    intervalsForSlack: CleanInterval[],
    uses: number,
    prevVid?: string,
    nextVid?: string
  ): number => {
    const va = videoAnalyses[vid];
    let score = 0;

    // 1. Strongly cover every unused video first so all selected clips get featured
    if (uses === 0) {
      score += 18.0;
    } else {
      score -= uses * 3.2;
    }

    // 2. Strongly avoid adjacent scenes sharing the exact same source video when alternatives exist
    if (rankedPool.length >= 2) {
      if (vid === prevVid) score -= 24.0;
      if (vid === nextVid) score -= 24.0;
    }

    // 3. Best-fit interval preservation: favor videos whose tightest fitting interval wastes less slack
    let tightestSlack = 1e9;
    for (const iv of intervalsForSlack) {
      const slack = iv.end - iv.start - reqDur;
      if (slack >= -0.015 && slack < tightestSlack) {
        tightestSlack = slack;
      }
    }
    if (tightestSlack < 1e8) {
      score += Math.max(0, 1.8 - Math.min(tightestSlack, 6) * 0.25);
    }

    // 4. Visual/Sharpness/Energy style matching
    const sharpVal = va.sharpnessScore ?? 0.55;
    if (config.smartOrder) {
      if (slotIdx === 0) {
        score += va.brightnessScore * 1.3 + va.visualVariationScore * 0.9 + sharpVal * 0.9;
      } else {
        const motionMatch = 1 - Math.abs(va.motionScore - slotEnergy);
        score += motionMatch * 1.35 + va.visualVariationScore * 0.55 + sharpVal * 0.65;
      }
    } else {
      const expectedRank = (slotIdx + seedVariant) % rankedPool.length;
      const idx = rankedPool.indexOf(vid);
      if (idx === expectedRank) score += 2.2;
    }

    // 5. Deterministic variant jitter so Regenerate / Shuffle explores different multi-cut patterns
    if (seedVariant > 0) {
      let h = seedVariant * 41 + slotIdx * 23;
      for (let ci = 0; ci < vid.length; ci++) {
        h = (h * 31 + vid.charCodeAt(ci)) % 997;
      }
      score += ((h % 17) - 8) * 0.22;
    }

    return score;
  };

  const tryPack = (
    orderStrategy: 'longest_first' | 'sequential',
    allowFallback: boolean
  ): AllocatedSlotSlice[] | null => {
    const freeByVideo: Record<string, CleanInterval[]> = {};
    const fullCleanByVideo: Record<string, CleanInterval[]> = {};
    const useCountByVideo: Record<string, number> = {};
    for (const id of rankedPool) {
      const cleanIvs = getCleanVideoIntervals(videoAnalyses[id]);
      freeByVideo[id] = cleanIvs.map((iv) => ({ ...iv }));
      fullCleanByVideo[id] = cleanIvs.map((iv) => ({ ...iv }));
      useCountByVideo[id] = 0;
    }

    const slotOrder =
      orderStrategy === 'longest_first'
        ? Array.from({ length: sceneCount }, (_, i) => i).sort((a, b) => slotDurs[b] - slotDurs[a])
        : Array.from({ length: sceneCount }, (_, i) => i);

    const assigned = new Array<AllocatedSlotSlice | null>(sceneCount).fill(null);

    for (const slotIdx of slotOrder) {
      const reqDur = slotDurs[slotIdx];
      const slotEnergy = slotEnergies[slotIdx];
      const prevAssigned = slotIdx > 0 ? assigned[slotIdx - 1] : null;
      const prevVid = prevAssigned?.sourceAssetId;
      const nextVid = slotIdx < sceneCount - 1 ? assigned[slotIdx + 1]?.sourceAssetId : undefined;
      const prevSceneHint = prevAssigned
        ? getSliceVisualSummary(
            videoAnalyses[prevAssigned.sourceAssetId],
            prevAssigned.sourceIn,
            prevAssigned.sourceOut
          )
        : undefined;

      // Priority 1: Unused disjoint clean interval fitting exact duration
      const fittingFree = rankedPool.filter(
        (id) => getMaxIntervalLength(freeByVideo[id]) >= reqDur - 0.015
      );

      if (fittingFree.length > 0) {
        let bestVid = fittingFree[0];
        let bestScore = -1e9;
        for (const vid of fittingFree) {
          const s = scoreCandidateVideo(
            vid,
            slotIdx,
            reqDur,
            slotEnergy,
            freeByVideo[vid],
            useCountByVideo[vid] ?? 0,
            prevVid,
            nextVid
          );
          if (s > bestScore) {
            bestScore = s;
            bestVid = vid;
          }
        }

        const chosenTrim = pickBestCleanWindowInIntervals(
          videoAnalyses[bestVid],
          freeByVideo[bestVid],
          reqDur,
          config.editingStyle,
          slotIdx,
          seedVariant + (useCountByVideo[bestVid] || 0) * 3,
          undefined,
          true,
          prevSceneHint
        );
        if (!chosenTrim) return null;

        freeByVideo[bestVid] = subtractUsedInterval(
          freeByVideo[bestVid],
          chosenTrim.sourceIn,
          chosenTrim.sourceOut
        );
        useCountByVideo[bestVid] = (useCountByVideo[bestVid] || 0) + 1;

        assigned[slotIdx] = {
          sourceAssetId: bestVid,
          sourceIn: chosenTrim.sourceIn,
          sourceOut: chosenTrim.sourceOut,
          trimRegionLabel: chosenTrim.trimRegionLabel,
          loop: false,
        };
        continue;
      }

      if (!allowFallback) {
        return null;
      }

      // Priority 2 (Fallback): Reuse full clean interval across videos when free pool was exhausted
      const fittingFull = rankedPool.filter(
        (id) => getMaxIntervalLength(fullCleanByVideo[id]) >= reqDur - 0.015
      );

      if (fittingFull.length > 0) {
        let bestVid = fittingFull[0];
        let bestScore = -1e9;
        for (const vid of fittingFull) {
          const s = scoreCandidateVideo(
            vid,
            slotIdx,
            reqDur,
            slotEnergy,
            fullCleanByVideo[vid],
            useCountByVideo[vid] ?? 0,
            prevVid,
            nextVid
          );
          if (s > bestScore) {
            bestScore = s;
            bestVid = vid;
          }
        }

        const chosenTrim = pickBestCleanWindowInIntervals(
          videoAnalyses[bestVid],
          fullCleanByVideo[bestVid],
          reqDur,
          config.editingStyle,
          slotIdx,
          seedVariant + (useCountByVideo[bestVid] || 0) * 5 + 1,
          undefined,
          false,
          prevSceneHint
        );
        if (chosenTrim) {
          useCountByVideo[bestVid] = (useCountByVideo[bestVid] || 0) + 1;
          assigned[slotIdx] = {
            sourceAssetId: bestVid,
            sourceIn: chosenTrim.sourceIn,
            sourceOut: chosenTrim.sourceOut,
            trimRegionLabel: chosenTrim.trimRegionLabel,
            loop: false,
          };
          continue;
        }
      }

      // Priority 3 (Rule 3 Auto-Loop): Scene duration exceeds longest clean interval across all videos
      let bestLoopVid: string | null = null;
      let bestLoopIv: CleanInterval | null = null;
      let bestLoopScore = -1e9;

      for (const vid of rankedPool) {
        const ivs = fullCleanByVideo[vid];
        if (!ivs || ivs.length === 0) continue;
        // Prefer longest clean interval (with bonus if starting near 0 so FFmpeg/WebCodecs loop cleanly)
        const sortedIvs = [...ivs].sort((a, b) => {
          const lenDiff = (b.end - b.start) - (a.end - a.start);
          if (Math.abs(lenDiff) > 0.25) return lenDiff;
          return a.start - b.start;
        });
        const iv = sortedIvs[0];
        const span = iv.end - iv.start;
        const baseScore = scoreCandidateVideo(
          vid,
          slotIdx,
          reqDur,
          slotEnergy,
          ivs,
          useCountByVideo[vid] ?? 0,
          prevVid,
          nextVid
        );
        const loopScore = baseScore + Math.min(12, span * 1.4) + (iv.start <= 0.08 ? 0.6 : 0);
        if (loopScore > bestLoopScore) {
          bestLoopScore = loopScore;
          bestLoopVid = vid;
          bestLoopIv = iv;
        }
      }

      if (!bestLoopVid || !bestLoopIv) return null;

      useCountByVideo[bestLoopVid] = (useCountByVideo[bestLoopVid] || 0) + 1;
      assigned[slotIdx] = {
        sourceAssetId: bestLoopVid,
        sourceIn: Number(bestLoopIv.start.toFixed(3)),
        sourceOut: Number(bestLoopIv.end.toFixed(3)),
        trimRegionLabel: 'Tự lặp',
        loop: true,
      };
    }

    return assigned as AllocatedSlotSlice[];
  };

  // Try sequential first (reads natural left-to-right flow), then longest-first bin packing if fragmented
  const cleanPass = tryPack('sequential', false) ?? tryPack('longest_first', false);
  if (cleanPass || !options?.allowLoopFallback) {
    return cleanPass;
  }
  return tryPack('longest_first', true);
}

export function generateMusicSyncSequence(
  config: MusicSyncConfig,
  music: MusicAnalysisResult,
  sourceAssets: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  fps: number,
  options: {
    previewVersion?: number;
    seedVariant?: number;
    musicTrim?: MusicTrimRegion | null;
  } = {}
): GeneratedMusicSyncSequence {
  const { previewVersion = 1, seedVariant = 0, musicTrim = null } = options;
  const activeMusic = musicTrim ? sliceMusicAnalysisToTrim(music, musicTrim) : music;

  const feasibility = validateSyncFeasibility(
    config,
    activeMusic,
    sourceAssets,
    videoAnalyses,
    fps
  );
  if (!feasibility.feasible) {
    throw new Error(feasibility.errors[0] || 'Cấu hình dựng không khả thi.');
  }

  const maxSingleInterval = feasibility.validVideoIds.reduce(
    (mx, id) => Math.max(mx, getMaxUsableVideoDuration(videoAnalyses[id])),
    0
  );
  const rawBounds = feasibility.bounds;
  const effectiveMaxShot = Math.max(
    rawBounds.minShot,
    Math.min(rawBounds.maxShot, Number(maxSingleInterval.toFixed(2)))
  );
  const bounds: ResolvedShotBounds = {
    minShot: rawBounds.minShot,
    maxShot: effectiveMaxShot,
    targetAvgShot: rawBounds.targetAvgShot,
  };

  let planned = planBeatOptimalFrameCuts(
    activeMusic,
    config.sceneCount,
    fps,
    bounds,
    config,
    seedVariant
  );

  let slices = allocateDisjointMultiCutSlices(
    feasibility.validVideoIds,
    videoAnalyses,
    activeMusic,
    planned.frameCuts,
    fps,
    config,
    seedVariant
  );

  // If DP cuts slightly exceeded fragmented clean intervals, shrink longest slot caps iteratively & retry
  if (!slices) {
    const minFrames = Math.max(1, Math.round(bounds.minShot * fps));
    const maxFrames = Math.max(minFrames, Math.round(bounds.maxShot * fps));
    const sortedCaps = feasibility.validVideoIds
      .flatMap((id) =>
        getCleanVideoIntervals(videoAnalyses[id]).map((iv) =>
          Math.floor((iv.end - iv.start) * fps)
        )
      )
      .sort((a, b) => b - a);
    const fallbackCap = sortedCaps[sortedCaps.length - 1] ?? minFrames;
    const slotCapFrames = Array.from({ length: config.sceneCount }, (_, i) =>
      Math.max(minFrames, sortedCaps[i] ?? fallbackCap)
    );
    planned = rebalanceCutsForPackableIntervals(
      planned.frameCuts,
      planned.cutTypes,
      minFrames,
      maxFrames,
      slotCapFrames,
      activeMusic,
      fps
    );
    slices = allocateDisjointMultiCutSlices(
      feasibility.validVideoIds,
      videoAnalyses,
      activeMusic,
      planned.frameCuts,
      fps,
      config,
      seedVariant + 1
    );
  }

  if (!slices) {
    throw new Error(
      'Các video nguồn có nhiều đoạn ngắn hoặc đoạn đen làm phân mảnh thời lượng. Hãy tăng số lượng cảnh hoặc bổ sung thêm 1 video dài hơn.'
    );
  }

  const { frameCuts, cutTypes } = planned;
  const scenes: MusicSyncScene[] = slices.map((sl, i) => {
    const tIn = frameIndexToTime(frameCuts[i], fps);
    const tOut = frameIndexToTime(frameCuts[i + 1], fps);
    const dur = Number((tOut - tIn).toFixed(6));
    const beatRefs = activeMusic.beatTimestamps.filter(
      (b) => b >= tIn - 0.04 && b <= tOut + 0.04
    );
    return {
      sceneId: `ms_scene_${i + 1}_${sl.sourceAssetId.slice(-5)}`,
      sceneOrder: i,
      sourceAssetId: sl.sourceAssetId,
      sourceIn: sl.sourceIn,
      sourceOut: Number(Math.min(sl.sourceOut, sl.sourceIn + dur).toFixed(3)),
      timelineIn: tIn,
      timelineOut: tOut,
      duration: dur,
      beatReferences: beatRefs,
      cutType: cutTypes[i] || 'adaptive',
      muteOriginalAudio: config.muteOriginalAudio,
      trimRegionLabel: sl.trimRegionLabel,
      manuallyEdited: false,
      selectedForRegen: false,
    };
  });

  const frameAlignedTotal = frameIndexToTime(frameCuts[frameCuts.length - 1], fps);

  return {
    sequenceId: `ms_seq_${Date.now().toString(36)}`,
    previewVersion,
    pacingMode: 'music_beat',
    musicAssetId: music.musicAssetId,
    originalMusicDuration: music.duration,
    musicStart: musicTrim ? musicTrim.musicStart : 0,
    musicEnd: musicTrim ? musicTrim.musicEnd : music.duration,
    musicDuration: activeMusic.duration,
    totalDuration: frameAlignedTotal,
    fps,
    aspectRatio: config.aspectRatio,
    editingStyle: config.editingStyle,
    scenes,
    resolvedMinShot: bounds.minShot,
    resolvedMaxShot: bounds.maxShot,
    warnings: feasibility.warnings,
    createdAt: Date.now(),
  };
}

export function generateRhythmSequence(
  config: MusicSyncConfig,
  sourceAssets: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  fps: number,
  options: {
    previewVersion?: number;
    seedVariant?: number;
    optionalMusicAsset?: MediaAsset | null;
  } = {}
): GeneratedMusicSyncSequence {
  const { previewVersion = 1, seedVariant = 0, optionalMusicAsset = null } = options;

  const assetMap = new Map(sourceAssets.map((a) => [a.id, a]));
  const seenIds = new Set<string>();
  const validVideoIds: string[] = [];
  const invalidVideoErrors: Array<{ assetId: string; name: string; reason: string }> = [];

  for (const id of config.selectedSourceIds) {
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const asset = assetMap.get(id);
    const va = videoAnalyses[id];
    if (!asset) {
      invalidVideoErrors.push({
        assetId: id,
        name: id,
        reason: 'Video không tồn tại trong thư viện dự án.',
      });
      continue;
    }
    if (!va || !va.canDecode) {
      invalidVideoErrors.push({
        assetId: id,
        name: asset.name,
        reason: va?.decodeError || 'Video chưa được phân tích hoặc bị lỗi giải mã.',
      });
      continue;
    }
    validVideoIds.push(id);
  }

  const selectedValidAssets = validVideoIds
    .map((id) => assetMap.get(id))
    .filter((a): a is MediaAsset => Boolean(a));
  const check = validateRhythmFeasibility(
    config,
    config.selectionMode === 'manual' ? sourceAssets : selectedValidAssets,
    videoAnalyses,
    fps
  );

  if (!check.feasible) {
    throw new Error(check.errors[0] || 'Cấu hình Rhythm Sequencer không khả thi.');
  }
  if (validVideoIds.length < 1) {
    throw new Error('Không có video nguồn hợp lệ để phân phối vào các phân cảnh.');
  }

  const parsed = check.parsed;
  const frameCuts: number[] = [0];
  const cutTypes: CutAnchorType[] = [];
  let accSec = 0;
  for (let i = 0; i < parsed.effectiveDurations.length; i++) {
    accSec += parsed.effectiveDurations[i];
    const nextFrame = Math.max(
      frameCuts[frameCuts.length - 1] + 1,
      timeToFrameIndex(accSec, fps)
    );
    frameCuts.push(nextFrame);
    cutTypes.push(i === parsed.effectiveDurations.length - 1 ? 'end_boundary' : 'rhythm_slot');
  }

  const slices = allocateDisjointMultiCutSlices(
    validVideoIds,
    videoAnalyses,
    null,
    frameCuts,
    fps,
    config,
    seedVariant,
    { allowLoopFallback: true }
  );

  if (!slices) {
    throw new Error(
      'Không thể phân bổ video sạch vào chuỗi phân cảnh. Vui lòng kiểm tra lại video nguồn.'
    );
  }

  const scenes: MusicSyncScene[] = slices.map((sl, i) => {
    const tIn = frameIndexToTime(frameCuts[i], fps);
    const tOut = frameIndexToTime(frameCuts[i + 1], fps);
    const dur = Number((tOut - tIn).toFixed(6));
    const isLoop = Boolean(sl.loop);
    return {
      sceneId: `rs_scene_${i + 1}_${sl.sourceAssetId.slice(-5)}`,
      sceneOrder: i,
      sourceAssetId: sl.sourceAssetId,
      sourceIn: sl.sourceIn,
      sourceOut: isLoop
        ? sl.sourceOut
        : Number(Math.min(sl.sourceOut, sl.sourceIn + dur).toFixed(3)),
      timelineIn: tIn,
      timelineOut: tOut,
      duration: dur,
      beatReferences: [],
      cutType: cutTypes[i] || 'rhythm_slot',
      muteOriginalAudio: config.muteOriginalAudio,
      loop: isLoop,
      trimRegionLabel: sl.trimRegionLabel,
      manuallyEdited: false,
      selectedForRegen: false,
    };
  });

  const frameAlignedTotal = frameIndexToTime(frameCuts[frameCuts.length - 1], fps);
  const durs = scenes.map((s) => s.duration);
  const minDur = Number(Math.min(...durs).toFixed(2));
  const maxDur = Number(Math.max(...durs).toFixed(2));
  const hasAudio = Boolean(optionalMusicAsset && optionalMusicAsset.duration > 0.1);

  return {
    sequenceId: `rs_seq_${Date.now().toString(36)}`,
    previewVersion,
    pacingMode: 'rhythm_sequence',
    rhythmPattern: parsed.normalizedPattern,
    musicAssetId: hasAudio ? optionalMusicAsset!.id : null,
    originalMusicDuration: hasAudio ? optionalMusicAsset!.duration : undefined,
    musicStart: hasAudio ? 0 : undefined,
    musicEnd: hasAudio
      ? Number(Math.min(optionalMusicAsset!.duration, frameAlignedTotal).toFixed(3))
      : undefined,
    musicDuration: hasAudio ? frameAlignedTotal : 0,
    totalDuration: frameAlignedTotal,
    fps,
    aspectRatio: config.aspectRatio,
    editingStyle: config.editingStyle,
    scenes,
    resolvedMinShot: minDur,
    resolvedMaxShot: maxDur,
    warnings: check.warnings,
    createdAt: Date.now(),
  };
}

export function regenerateSingleScene(
  sequence: GeneratedMusicSyncSequence,
  sceneId: string,
  config: MusicSyncConfig,
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  validPoolIds: string[],
  seedVariant: number
): GeneratedMusicSyncSequence {
  const targetIdx = sequence.scenes.findIndex((s) => s.sceneId === sceneId);
  if (targetIdx === -1) return sequence;

  const targetScene = sequence.scenes[targetIdx];
  const otherScenes = sequence.scenes.filter((s) => s.sceneId !== sceneId);
  const freeByVideo = getAllIntervalsFreeAfterScenes(validPoolIds, videoAnalyses, otherScenes);

  const prevVid = targetIdx > 0 ? sequence.scenes[targetIdx - 1].sourceAssetId : undefined;
  const nextVid =
    targetIdx < sequence.scenes.length - 1
      ? sequence.scenes[targetIdx + 1].sourceAssetId
      : undefined;

  const fittingIds = validPoolIds.filter(
    (id) => getMaxIntervalLength(freeByVideo[id] || []) >= targetScene.duration - 0.015
  );

  // Prioritize: (1) different video from current & neighbors, (2) different video from current, (3) disjoint cut in same video
  const diffNoNeighbor = fittingIds.filter(
    (id) => id !== targetScene.sourceAssetId && id !== prevVid && id !== nextVid
  );
  const diffAny = fittingIds.filter((id) => id !== targetScene.sourceAssetId);

  let nextSourceId: string = targetScene.sourceAssetId;
  let swapPartnerId: string | null = null;
  let targetLoop = false;

  if (diffNoNeighbor.length > 0) {
    nextSourceId = diffNoNeighbor[seedVariant % diffNoNeighbor.length];
  } else if (diffAny.length > 0) {
    nextSourceId = diffAny[seedVariant % diffAny.length];
  }

  let targetTrim = videoAnalyses[nextSourceId]
    ? pickBestCleanWindowInIntervals(
        videoAnalyses[nextSourceId],
        freeByVideo[nextSourceId] || [],
        targetScene.duration,
        sequence.editingStyle,
        targetIdx,
        seedVariant + 1,
        nextSourceId === targetScene.sourceAssetId ? targetScene.sourceIn : undefined,
        true
      )
    : null;

  const sameVideoDidNotShift =
    nextSourceId === targetScene.sourceAssetId &&
    (!targetTrim || Math.abs(targetTrim.sourceIn - targetScene.sourceIn) < 0.16);

  // If no disjoint unused room shifted the scene meaningfully, try swapping with another scene whose intervals swap cleanly
  if (sameVideoDidNotShift || (seedVariant % 2 === 1 && diffAny.length === 0)) {
    const compatibleSwaps = otherScenes.filter((other) => {
      if (other.sourceAssetId === targetScene.sourceAssetId) return false;
      const withoutPair = sequence.scenes.filter(
        (s) => s.sceneId !== sceneId && s.sceneId !== other.sceneId
      );
      const freeWithoutPair = getAllIntervalsFreeAfterScenes(
        validPoolIds,
        videoAnalyses,
        withoutPair
      );
      return (
        getMaxIntervalLength(freeWithoutPair[other.sourceAssetId] || []) >=
          targetScene.duration - 0.015 &&
        getMaxIntervalLength(freeWithoutPair[targetScene.sourceAssetId] || []) >=
          other.duration - 0.015
      );
    });

    if (compatibleSwaps.length > 0) {
      const partner = compatibleSwaps[seedVariant % compatibleSwaps.length];
      swapPartnerId = partner.sceneId;
      nextSourceId = partner.sourceAssetId;
      const withoutPair = sequence.scenes.filter(
        (s) => s.sceneId !== sceneId && s.sceneId !== partner.sceneId
      );
      const freeWithoutPair = getAllIntervalsFreeAfterScenes(
        validPoolIds,
        videoAnalyses,
        withoutPair
      );
      targetTrim = videoAnalyses[nextSourceId]
        ? pickBestCleanWindowInIntervals(
            videoAnalyses[nextSourceId],
            freeWithoutPair[nextSourceId] || [],
            targetScene.duration,
            sequence.editingStyle,
            targetIdx,
            seedVariant + 1,
            undefined,
            true
          )
        : null;
    }
  }

  // Fallback for Rhythm Sequencer when disjoint pool cannot cover (e.g. long scene auto-loop or reused pool)
  if ((!targetTrim || sameVideoDidNotShift) && sequence.pacingMode === 'rhythm_sequence' && validPoolIds.length > 0) {
    const nonCurrentNonAdj = validPoolIds.filter(
      (id) => id !== targetScene.sourceAssetId && id !== prevVid && id !== nextVid
    );
    const nonCurrent = validPoolIds.filter((id) => id !== targetScene.sourceAssetId);
    const candidatePool =
      nonCurrentNonAdj.length > 0
        ? nonCurrentNonAdj
        : nonCurrent.length > 0
        ? nonCurrent
        : validPoolIds;

    const fullFitting = candidatePool.filter((id) => {
      const va = videoAnalyses[id];
      return va && getMaxUsableVideoDuration(va) >= targetScene.duration - 0.015;
    });

    if (fullFitting.length > 0) {
      nextSourceId = fullFitting[seedVariant % fullFitting.length];
      const va = videoAnalyses[nextSourceId];
      targetTrim = va
        ? pickBestCleanWindowInIntervals(
            va,
            getCleanVideoIntervals(va),
            targetScene.duration,
            sequence.editingStyle,
            targetIdx,
            seedVariant + 3,
            nextSourceId === targetScene.sourceAssetId ? targetScene.sourceIn : undefined,
            false
          )
        : null;
      targetLoop = false;
      swapPartnerId = null;
    } else {
      const pickedVid = candidatePool[seedVariant % candidatePool.length];
      const va = videoAnalyses[pickedVid];
      const ivs = va ? getCleanVideoIntervals(va) : [];
      if (ivs.length > 0) {
        const bestIv = [...ivs].sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
        nextSourceId = pickedVid;
        targetTrim = {
          sourceIn: Number(bestIv.start.toFixed(3)),
          sourceOut: Number(bestIv.end.toFixed(3)),
          trimRegionLabel: 'Tự lặp',
        };
        targetLoop = true;
        swapPartnerId = null;
      }
    }
  }

  if (!targetTrim) return sequence;

  const finalScenes = sequence.scenes.map((s, idx) => {
    if (s.sceneId === sceneId) {
      return {
        ...s,
        sourceAssetId: nextSourceId,
        sourceIn: targetTrim!.sourceIn,
        sourceOut: targetTrim!.sourceOut,
        loop: targetLoop,
        trimRegionLabel: targetTrim!.trimRegionLabel,
        manuallyEdited: false,
      };
    }
    if (swapPartnerId && s.sceneId === swapPartnerId) {
      const withoutPair = sequence.scenes.filter(
        (sc) => sc.sceneId !== sceneId && sc.sceneId !== swapPartnerId
      );
      const freeWithoutPair = getAllIntervalsFreeAfterScenes(
        validPoolIds,
        videoAnalyses,
        withoutPair
      );
      const pId = targetScene.sourceAssetId;
      const pVa = videoAnalyses[pId];
      const pTrim = pVa
        ? pickBestCleanWindowInIntervals(
            pVa,
            freeWithoutPair[pId] || [],
            s.duration,
            sequence.editingStyle,
            idx,
            seedVariant + 2,
            undefined,
            true
          )
        : null;
      if (pTrim) {
        return {
          ...s,
          sourceAssetId: pId,
          sourceIn: pTrim.sourceIn,
          sourceOut: pTrim.sourceOut,
          loop: false,
          trimRegionLabel: pTrim.trimRegionLabel,
          manuallyEdited: false,
        };
      }
    }
    return s;
  });

  return {
    ...sequence,
    previewVersion: sequence.previewVersion + 1,
    scenes: finalScenes,
  };
}

export function regenerateSelectedScenes(
  sequence: GeneratedMusicSyncSequence,
  selectedSceneIds: string[],
  config: MusicSyncConfig,
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  validPoolIds: string[],
  seedVariant: number
): GeneratedMusicSyncSequence {
  const selectedSet = new Set(selectedSceneIds);
  if (selectedSet.size === 0 || validPoolIds.length === 0) return sequence;

  const unselectedScenes = sequence.scenes.filter((s) => !selectedSet.has(s.sceneId));
  const freeByVideo = getAllIntervalsFreeAfterScenes(
    validPoolIds,
    videoAnalyses,
    unselectedScenes
  );

  // Assign selected scenes longest-first across remaining free intervals
  const selectedIndices = sequence.scenes
    .map((s, idx) => ({ s, idx }))
    .filter(({ s }) => selectedSet.has(s.sceneId))
    .sort((a, b) => b.s.duration - a.s.duration);

  const updates = new Map<string, AllocatedSlotSlice>();
  const isRhythmMode = sequence.pacingMode === 'rhythm_sequence';

  for (const { s, idx } of selectedIndices) {
    const fittingIds = validPoolIds.filter(
      (id) => getMaxIntervalLength(freeByVideo[id] || []) >= s.duration - 0.015
    );

    if (fittingIds.length > 0) {
      const nonSame = fittingIds.filter((id) => id !== s.sourceAssetId);
      const pool = nonSame.length > 0 ? nonSame : fittingIds;
      const chosenId = pool[(idx + seedVariant + 1) % pool.length];
      const va = videoAnalyses[chosenId];
      if (!va) continue;

      const picked = pickBestCleanWindowInIntervals(
        va,
        freeByVideo[chosenId] || [],
        s.duration,
        sequence.editingStyle,
        idx,
        seedVariant + 2,
        chosenId === s.sourceAssetId ? s.sourceIn : undefined,
        true
      );
      if (!picked) continue;

      freeByVideo[chosenId] = subtractUsedInterval(
        freeByVideo[chosenId],
        picked.sourceIn,
        picked.sourceOut
      );
      updates.set(s.sceneId, {
        sourceAssetId: chosenId,
        sourceIn: picked.sourceIn,
        sourceOut: picked.sourceOut,
        trimRegionLabel: picked.trimRegionLabel,
        loop: false,
      });
      continue;
    }

    if (!isRhythmMode) continue;

    // Fallback for Rhythm Sequencer: reuse pool or auto-loop
    const nonSamePool = validPoolIds.filter((id) => id !== s.sourceAssetId);
    const basePool = nonSamePool.length > 0 ? nonSamePool : validPoolIds;
    const fullFitting = basePool.filter((id) => {
      const va = videoAnalyses[id];
      return va && getMaxUsableVideoDuration(va) >= s.duration - 0.015;
    });

    if (fullFitting.length > 0) {
      const chosenId = fullFitting[(idx + seedVariant + 1) % fullFitting.length];
      const va = videoAnalyses[chosenId];
      if (!va) continue;
      const picked = pickBestCleanWindowInIntervals(
        va,
        getCleanVideoIntervals(va),
        s.duration,
        sequence.editingStyle,
        idx,
        seedVariant + 3,
        chosenId === s.sourceAssetId ? s.sourceIn : undefined,
        false
      );
      if (picked) {
        updates.set(s.sceneId, {
          sourceAssetId: chosenId,
          sourceIn: picked.sourceIn,
          sourceOut: picked.sourceOut,
          trimRegionLabel: picked.trimRegionLabel,
          loop: false,
        });
      }
    } else {
      const chosenId = basePool[(idx + seedVariant + 1) % basePool.length];
      const va = videoAnalyses[chosenId];
      const ivs = va ? getCleanVideoIntervals(va) : [];
      if (ivs.length > 0) {
        const bestIv = [...ivs].sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
        updates.set(s.sceneId, {
          sourceAssetId: chosenId,
          sourceIn: Number(bestIv.start.toFixed(3)),
          sourceOut: Number(bestIv.end.toFixed(3)),
          trimRegionLabel: 'Tự lặp',
          loop: true,
        });
      }
    }
  }

  const nextScenes = sequence.scenes.map((sc) => {
    const upd = updates.get(sc.sceneId);
    if (!upd) return sc;
    return {
      ...sc,
      sourceAssetId: upd.sourceAssetId,
      sourceIn: upd.sourceIn,
      sourceOut: upd.sourceOut,
      loop: Boolean(upd.loop),
      trimRegionLabel: upd.trimRegionLabel,
      manuallyEdited: false,
    };
  });

  return {
    ...sequence,
    previewVersion: sequence.previewVersion + 1,
    scenes: nextScenes,
  };
}

export function shuffleSequenceAgain(
  config: MusicSyncConfig,
  music: MusicAnalysisResult | null,
  sourceAssets: MediaAsset[],
  videoAnalyses: Record<string, SourceVideoAnalysis>,
  fps: number,
  seedVariant: number,
  previousSequence?: GeneratedMusicSyncSequence,
  musicTrim?: MusicTrimRegion | null,
  optionalMusicAsset?: MediaAsset | null
): GeneratedMusicSyncSequence {
  const shuffledIds = [...config.selectedSourceIds];
  for (let i = shuffledIds.length - 1; i > 0; i--) {
    const j = Math.abs((i * 1103515245 + seedVariant * 12345) % (i + 1));
    const tmp = shuffledIds[i];
    shuffledIds[i] = shuffledIds[j];
    shuffledIds[j] = tmp;
  }

  const isRhythm =
    previousSequence?.pacingMode === 'rhythm_sequence' ||
    config.pacingMode === 'rhythm_sequence' ||
    !music;

  const nextSeq = isRhythm
    ? generateRhythmSequence(
        { ...config, selectedSourceIds: shuffledIds },
        sourceAssets,
        videoAnalyses,
        fps,
        {
          previewVersion: (previousSequence?.previewVersion ?? 0) + 1,
          seedVariant: seedVariant + 3,
          optionalMusicAsset: optionalMusicAsset ?? null,
        }
      )
    : generateMusicSyncSequence(
        { ...config, selectedSourceIds: shuffledIds },
        music,
        sourceAssets,
        videoAnalyses,
        fps,
        {
          previewVersion: (previousSequence?.previewVersion ?? 0) + 1,
          seedVariant: seedVariant + 3,
          musicTrim,
        }
      );

  if (previousSequence) {
    nextSeq.scenes = nextSeq.scenes.map((sc, idx) => ({
      ...sc,
      muteOriginalAudio:
        previousSequence.scenes[idx]?.muteOriginalAudio ?? sc.muteOriginalAudio,
    }));
  }

  return nextSeq;
}

export function compileSequenceToTimelineClips(
  sequence: GeneratedMusicSyncSequence,
  project: Pick<ProjectState, 'tracks' | 'aspectRatio' | 'fps'>,
  mediaMap: Map<string, MediaAsset>,
  options: { videoTrackId?: string; audioTrackId?: string } = {}
): {
  clips: TimelineClip[];
  videoTrackId: string;
  audioTrackId: string;
} {
  const videoTrackId =
    options.videoTrackId ||
    project.tracks.find((t) => t.type === 'video')?.id ||
    'track_video';
  const audioTrackId =
    options.audioTrackId ||
    project.tracks.find((t) => t.type === 'audio')?.id ||
    'track_audio';

  const clips: TimelineClip[] = [];

  for (let i = 0; i < sequence.scenes.length; i++) {
    const sc = sequence.scenes[i];
    const asset = mediaMap.get(sc.sourceAssetId);
    const clipDuration = Number((sc.timelineOut - sc.timelineIn).toFixed(6));
    const clipSpeed = Math.max(0.25, Math.min(4, sc.speed ?? 1));
    const sourceSpan = Math.max(0.05, sc.sourceOut - sc.sourceIn);
    const neededSourceSpan = Number((clipDuration * clipSpeed).toFixed(3));
    const isLoopScene = Boolean(sc.loop) || neededSourceSpan > sourceSpan + 0.05;

    const vClip: VideoClip = {
      id: `ms_clip_v_${i + 1}_${Date.now().toString(36)}_${i}`,
      trackId: videoTrackId,
      type: 'video',
      name: asset ? `${i + 1}. ${asset.name}` : `Cảnh ${i + 1}`,
      startTime: Number(sc.timelineIn.toFixed(6)),
      duration: clipDuration,
      inPoint: Number(sc.sourceIn.toFixed(3)),
      outPoint: isLoopScene
        ? Number(sc.sourceOut.toFixed(3))
        : Number(Math.min(sc.sourceOut, sc.sourceIn + neededSourceSpan).toFixed(3)),
      mediaId: sc.sourceAssetId,
      volume: sc.muteOriginalAudio ? 0 : 1,
      muted: sc.muteOriginalAudio,
      fit: 'cover',
      transitionIn: 'none',
      transitionDuration: 0,
      fadeIn: 0,
      fadeOut: 0,
      loop: isLoopScene,
      speed: clipSpeed,
      x: 50,
      y: 50,
      scale: 1,
      widthPercent: 100,
      heightPercent: 100,
      rotation: 0,
      opacity: 1,
      sourceWidth: asset?.width,
      sourceHeight: asset?.height,
      projectAspectRatio: sequence.aspectRatio,
    };
    clips.push(vClip);
  }

  if (sequence.musicAssetId && (sequence.musicDuration ?? 0) > 0.05) {
    const musicAsset = mediaMap.get(sequence.musicAssetId);
    const mStart = Number((sequence.musicStart ?? 0).toFixed(6));
    const exactMusicDuration = Number(sequence.musicDuration.toFixed(6));
    const rawEnd = sequence.musicEnd ?? mStart + exactMusicDuration;
    const maxAudioOut =
      musicAsset && musicAsset.duration > 0.1
        ? Math.min(musicAsset.duration, rawEnd)
        : rawEnd;
    const mEnd = Number(Math.max(mStart + 0.05, maxAudioOut).toFixed(6));
    const shouldLoopAudio =
      Boolean(musicAsset && musicAsset.duration > 0.1) &&
      exactMusicDuration > (mEnd - mStart) + 0.05;

    const aClip: AudioClip = {
      id: `ms_clip_a_${Date.now().toString(36)}`,
      trackId: audioTrackId,
      type: 'audio',
      name: musicAsset
        ? musicAsset.name
        : sequence.pacingMode === 'rhythm_sequence'
        ? 'Nhạc nền Pro Cut'
        : 'Nhạc nền Auto Beat',
      startTime: 0,
      duration: exactMusicDuration,
      inPoint: mStart,
      outPoint: mEnd,
      mediaId: sequence.musicAssetId,
      volume: 1,
      muted: false,
      fadeIn: mStart > 0.15 ? 0.12 : 0,
      fadeOut: 0.25,
      gain: 1,
      loop: shouldLoopAudio,
      audioRole: 'bgm',
    };
    clips.push(aClip);
  }

  return { clips, videoTrackId, audioTrackId };
}
