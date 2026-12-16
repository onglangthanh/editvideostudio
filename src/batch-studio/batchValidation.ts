import {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../music-sync/batchRhythmEngine';
import { EXPORT_RESOLUTION_SPECS } from '../render-engine/types';
import type { MediaAsset } from '../types/studio';
import type { CubeLutAsset } from '../types/template';
import { generateId, roundTime } from '../utils/timecode';
import { computeBatchVideoDurations } from './batchCompiler';
import { sanitizeOutputBasename } from './batchStorage';
import {
  hasMissingRequiredImageSlots,
  isTemplateAspectRatioSupported,
} from './motionOverlayInstance';
import type {
  BatchProjectRoom,
  BatchResourceStatus,
  BatchValidationIssue,
  BatchVideoEditStatus,
  BatchVideoItem,
  ProductionPlanSnapshot,
  ProductionPlanVideoBreakdown,
} from './types';

function estimateVideoBytes(durationSec: number, resolution: BatchVideoItem['exportResolution']): number {
  const spec = EXPORT_RESOLUTION_SPECS[resolution] ?? EXPORT_RESOLUTION_SPECS['1080p'];
  const bytesPerSec = (spec.videoBitrate + spec.audioBitrate) / 8;
  return Math.round(Math.max(1, durationSec) * bytesPerSec);
}

export interface ValidationPools {
  mediaById: Map<string, MediaAsset>;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  allLuts: CubeLutAsset[];
}

export function validateBatchVideoItem(
  video: BatchVideoItem,
  pools: ValidationPools
): {
  issues: BatchValidationIssue[];
  resourceStatus: BatchResourceStatus;
  suggestedEditStatus: BatchVideoEditStatus;
  durations: ReturnType<typeof computeBatchVideoDurations>;
} {
  const issues: BatchValidationIssue[] = [];
  const durations = computeBatchVideoDurations(video);
  const { mediaById, introPool, outroPool, musicPool, overlayPool, lutPool, allLuts } = pools;

  const pushIssue = (
    severity: BatchValidationIssue['severity'],
    category: BatchValidationIssue['category'],
    message: string,
    actionHint?: string
  ) => {
    issues.push({
      id: generateId('iss'),
      videoId: video.id,
      videoCode: video.code,
      videoName: video.name,
      severity,
      category,
      message,
      actionHint,
    });
  };

  if (video.scenes.length === 0) {
    pushIssue(
      'error',
      'video',
      `${video.code}: Không có cảnh Main Video nào.`,
      'Thêm hoặc khôi phục ít nhất 1 cảnh trong Main Video.'
    );
  }

  for (let i = 0; i < video.scenes.length; i++) {
    const sc = video.scenes[i];
    const asset = sc.sourceAssetId ? mediaById.get(sc.sourceAssetId) : undefined;
    if (!asset) {
      pushIssue(
        'error',
        'video',
        `${video.code} · Cảnh #${i + 1}: Thiếu video nguồn "${sc.sourceName}".`,
        'Thay thế cảnh bằng footage có sẵn từ máy hoặc thư viện.'
      );
      continue;
    }

    if (sc.duration < 0.2) {
      pushIssue(
        'error',
        'duration',
        `${video.code} · Cảnh #${i + 1}: Thời lượng (${sc.duration.toFixed(2)}s) quá ngắn (tối thiểu 0.2s).`
      );
    }
    if (sc.inPoint < 0 || sc.outPoint <= sc.inPoint) {
      pushIssue(
        'error',
        'video',
        `${video.code} · Cảnh #${i + 1}: Mốc Trim In/Out không hợp lệ (${sc.inPoint.toFixed(1)}s → ${sc.outPoint.toFixed(1)}s).`
      );
    }
    const maxMediaDur = Math.max(0.2, asset.duration || sc.sourceTotalDuration || sc.outPoint);
    if (asset.type === 'video' && sc.outPoint > maxMediaDur + 0.15) {
      pushIssue(
        'warning',
        'video',
        `${video.code} · Cảnh #${i + 1}: Mốc Out (${sc.outPoint.toFixed(1)}s) vượt độ dài file gốc (${maxMediaDur.toFixed(1)}s).`
      );
    }
    if (sc.shortFootageWarning) {
      pushIssue(
        'warning',
        'video',
        `${video.code} · Cảnh #${i + 1}: ${sc.shortFootageWarning}`,
        'Chấp nhận tự lặp/cắt ngắn hoặc chọn clip dài hơn.'
      );
    }
  }

  if (video.intro.enabled) {
    if (video.intro.mode === 'local') {
      if (!video.intro.localAssetId || !mediaById.has(video.intro.localAssetId)) {
        pushIssue('error', 'intro_outro', `${video.code}: Intro local bị thiếu hoặc chưa tải.`);
      }
    } else if (
      video.intro.mode !== 'creative' &&
      !video.intro.choiceId.startsWith('tpl_')
    ) {
      const hasOpt = introPool.some((o) => o.choiceId === video.intro.choiceId);
      if (!hasOpt) {
        pushIssue(
          'error',
          'intro_outro',
          `${video.code}: Không tìm thấy Intro "${video.intro.label}" trong kho hoặc Drive.`
        );
      }
    }
  }

  if (video.outro.enabled) {
    if (video.outro.sourceScope === 'local') {
      if (!video.outro.localAssetId || !mediaById.has(video.outro.localAssetId)) {
        pushIssue('error', 'intro_outro', `${video.code}: Outro local bị thiếu hoặc chưa tải.`);
      }
    } else {
      const hasOpt = outroPool.some((o) => o.choiceId === video.outro.choiceId);
      if (!hasOpt) {
        pushIssue(
          'error',
          'intro_outro',
          `${video.code}: Không tìm thấy Outro "${video.outro.label}".`
        );
      }
    }
  }

  for (const ov of video.overlays) {
    if (!ov.enabled) continue;

    if (ov.templateInstance) {
      const snap = ov.templateInstance.templateSnapshot;
      if (!snap || !snap.metadata?.id) {
        pushIssue(
          'error',
          'overlay',
          `${video.code}: Lớp Motion Asset "${ov.label}" thiếu snapshot cấu trúc template.`,
          'Áp dụng lại template từ Kho Motion Assets.'
        );
        continue;
      }

      const missingSlots = hasMissingRequiredImageSlots(ov);
      if (missingSlots.length > 0) {
        pushIssue(
          'error',
          'overlay',
          `${video.code}: "${ov.label}" thiếu ${missingSlots.length} ảnh bắt buộc (${missingSlots.join(', ')}).`,
          'Mở tab Overlay / Motion Assets của video để tải ảnh vào từng vùng ảnh bắt buộc.'
        );
      }

      const ratioCheck = isTemplateAspectRatioSupported(snap, video.aspectRatio);
      if (!ratioCheck.supported && (!ov.aspectOverrideMode || ov.aspectOverrideMode === 'auto')) {
        pushIssue(
          'warning',
          'overlay',
          `${video.code}: Template "${ov.label}" chưa tối ưu sẵn cho tỷ lệ ${video.aspectRatio} (đang hiển thị theo ${ratioCheck.mappedRatio}).`,
          'Chọn chế độ thích ứng tỷ lệ (Crop/Fit) hoặc đổi template hỗ trợ đúng tỷ lệ.'
        );
      }

      if (ov.displayMode === 'insert') {
        if (
          ov.insertPlacement === 'after_scene_index' &&
          (ov.insertSceneIndex ?? 1) > video.scenes.length &&
          video.scenes.length > 0
        ) {
          pushIssue(
            'warning',
            'overlay',
            `${video.code}: Đoạn chèn "${ov.label}" đặt sau Cảnh #${ov.insertSceneIndex} vượt quá số cảnh hiện có (${video.scenes.length}).`
          );
        }
      } else if (ov.startTime + ov.durationSec > durations.totalDuration + 0.15) {
        pushIssue(
          'warning',
          'overlay',
          `${video.code}: Lớp "${ov.label}" kết thúc vượt quá tổng thời lượng video (${durations.totalDuration.toFixed(1)}s).`
        );
      }
      continue;
    }

    if (ov.choiceId.startsWith('tpl_')) continue;
    const existsInMedia = Boolean(ov.mediaId && mediaById.has(ov.mediaId));
    const existsInPool = overlayPool.some((o) => o.choiceId === ov.choiceId);
    if (!existsInMedia && !existsInPool) {
      pushIssue(
        'error',
        'overlay',
        `${video.code}: Lớp "${ov.label}" bị thiếu file nguồn.`,
        'Xóa lớp này khỏi video hoặc chọn mẫu khác.'
      );
    }
  }

  if (video.voice.enabled) {
    if (!video.voice.mediaId || !mediaById.has(video.voice.mediaId)) {
      pushIssue(
        'error',
        'voice',
        `${video.code}: File Voice "${video.voice.assetName || ''}" chưa sẵn sàng hoặc đã bị gỡ.`
      );
    }
  }

  if (video.music.enabled) {
    const existsInMedia = Boolean(video.music.mediaId && mediaById.has(video.music.mediaId));
    const existsInPool = musicPool.some((m) => m.choiceId === video.music.choiceId);
    if (!existsInMedia && !existsInPool) {
      pushIssue(
        'error',
        'audio',
        `${video.code}: Nhạc nền "${video.music.label}" bị thiếu nguồn.`
      );
    } else if (video.music.assetDurationSec > 0 && video.music.assetDurationSec < durations.rawTotalDuration - 0.1) {
      const policyLabel =
        video.music.shortPolicy === 'loop'
          ? 'Lặp lại nhạc'
          : video.music.shortPolicy === 'cut_video'
          ? 'Cắt video theo nhạc'
          : 'Kết thúc nhạc trước';
      pushIssue(
        'warning',
        'audio',
        `${video.code}: Nhạc nền (${video.music.assetDurationSec.toFixed(1)}s) ngắn hơn video (${durations.rawTotalDuration.toFixed(1)}s). Đang chọn: ${policyLabel}.`
      );
    }
  } else {
    pushIssue('info', 'audio', `${video.code}: Không gắn nhạc nền.`);
  }

  if (video.lut.enabled) {
    const hasLut =
      lutPool.some((l) => l.choiceId === video.lut.choiceId) ||
      allLuts.some((l) => l.id === video.lut.lutId);
    if (!hasLut) {
      pushIssue('warning', 'lut', `${video.code}: Không tìm thấy file LUT "${video.lut.label}", sẽ giữ màu gốc.`);
    }
  }

  if (durations.totalDuration < 1.5) {
    pushIssue('warning', 'duration', `${video.code}: Tổng thời lượng khá ngắn (${durations.totalDuration.toFixed(1)}s).`);
  }

  const hasError = issues.some((x) => x.severity === 'error');
  const hasWarning = issues.some((x) => x.severity === 'warning');

  const resourceStatus: BatchResourceStatus = hasError
    ? 'missing'
    : hasWarning
    ? 'warning'
    : 'ok';

  const suggestedEditStatus: BatchVideoEditStatus = hasError
    ? 'error'
    : hasWarning && video.editStatus !== 'unedited'
    ? 'warning'
    : video.isCompletedMarked
    ? 'ready'
    : video.editStatus;

  return {
    issues,
    resourceStatus,
    suggestedEditStatus,
    durations,
  };
}

export function buildProductionPlanSnapshot(
  room: BatchProjectRoom,
  pools: ValidationPools
): ProductionPlanSnapshot {
  const allIssues: BatchValidationIssue[] = [];
  const breakdowns: ProductionPlanVideoBreakdown[] = [];
  const seenNames = new Map<string, number>();

  const ratioCounts = new Map<string, number>();
  const resCounts = new Map<string, number>();

  let totalDurationSec = 0;
  let estimatedTotalSizeBytes = 0;

  for (const video of room.videos) {
    const res = validateBatchVideoItem(video, pools);
    const vErrors = res.issues.filter((i) => i.severity === 'error').length;
    const vWarnings = res.issues.filter((i) => i.severity === 'warning').length;

    allIssues.push(...res.issues);

    const safeBase = sanitizeOutputBasename(video.name || video.code, `Video_${String(video.index).padStart(3, '0')}`);
    const seenCount = seenNames.get(safeBase.toLowerCase()) ?? 0;
    seenNames.set(safeBase.toLowerCase(), seenCount + 1);
    const resolvedFilename =
      seenCount === 0 ? `${safeBase}.mp4` : `${safeBase}_${seenCount}.mp4`;

    if (seenCount > 0) {
      allIssues.push({
        id: generateId('iss'),
        videoId: video.id,
        videoCode: video.code,
        videoName: video.name,
        severity: 'info',
        category: 'naming',
        message: `${video.code}: Tên file "${safeBase}.mp4" trùng lặp, hệ thống tự động đổi thành "${resolvedFilename}" khi xuất.`,
      });
    }

    const estBytes = estimateVideoBytes(res.durations.totalDuration, video.exportResolution);
    totalDurationSec = roundTime(totalDurationSec + res.durations.totalDuration);
    estimatedTotalSizeBytes += estBytes;

    ratioCounts.set(video.aspectRatio, (ratioCounts.get(video.aspectRatio) ?? 0) + 1);
    resCounts.set(video.exportResolution, (resCounts.get(video.exportResolution) ?? 0) + 1);

    const activeOverlays = video.overlays.filter((o) => o.enabled);

    breakdowns.push({
      videoId: video.id,
      code: video.code,
      name: video.name,
      outputFilename: resolvedFilename,
      aspectRatio: video.aspectRatio,
      exportResolution: video.exportResolution,
      fps: video.fps || 30,
      totalDurationSec: res.durations.totalDuration,
      introDurationSec: res.durations.introDuration,
      bodyDurationSec: res.durations.bodyDuration,
      outroDurationSec: res.durations.outroDuration,
      sceneCount: video.scenes.length,
      lutLabel: video.lut.enabled ? video.lut.label : 'Màu gốc',
      lutIntensity: video.lut.enabled ? Math.round((video.lut.intensity ?? 0.75) * 100) : 0,
      introLabel: video.intro.enabled ? `${video.intro.label} (${res.durations.introDuration.toFixed(1)}s)` : 'Không dùng',
      outroLabel: video.outro.enabled
        ? `${video.outro.label} (${res.durations.outroDuration.toFixed(1)}s)${
            video.outro.mode === 'locked_random' ? ' [Khóa Random]' : ''
          }`
        : 'Không dùng',
      titleLabel: video.title.enabled
        ? `${video.title.line1 || video.title.templateName}`
        : 'Không dùng',
      overlaySummary:
        activeOverlays.length > 0
          ? `${activeOverlays.length} lớp (${activeOverlays.map((o) => o.label).join(', ')})`
          : 'Không dùng',
      voiceSummary: video.voice.enabled
        ? `${video.voice.assetName || 'Voice'} (${Math.round((video.voice.volume ?? 1) * 100)}%)`
        : 'Không dùng',
      musicSummary: video.music.enabled
        ? `${video.music.label} (${Math.round((video.music.volume ?? 0.85) * 100)}%)`
        : 'Không dùng',
      estimatedSizeBytes: estBytes,
      status: res.suggestedEditStatus,
      resourceStatus: res.resourceStatus,
      errorCount: vErrors,
      warningCount: vWarnings,
    });
  }

  const aspectRatioSummary = Array.from(ratioCounts.entries())
    .map(([r, c]) => `${r} (${c})`)
    .join(', ');
  const resolutionSummary = Array.from(resCounts.entries())
    .map(([r, c]) => `${r.toUpperCase()} (${c})`)
    .join(', ');

  return {
    snapshotId: generateId('plan_snap'),
    batchProjectId: room.id,
    batchName: room.name,
    createdAt: Date.now(),
    totalVideos: room.videos.length,
    totalDurationSec,
    aspectRatioSummary: aspectRatioSummary || room.defaultAspectRatio,
    resolutionSummary: resolutionSummary || room.defaultResolution.toUpperCase(),
    estimatedTotalSizeBytes,
    errorCount: allIssues.filter((i) => i.severity === 'error').length,
    warningCount: allIssues.filter((i) => i.severity === 'warning').length,
    infoCount: allIssues.filter((i) => i.severity === 'info').length,
    issues: allIssues,
    videoBreakdowns: breakdowns,
    videos: JSON.parse(JSON.stringify(room.videos)) as BatchVideoItem[],
  };
}
