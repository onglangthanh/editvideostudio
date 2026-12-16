import { supportsWebCodecsWorkerExport } from '../render-engine/exportManager';
import { checkOpfsWritableSupport } from '../render-engine/opfsStorage';
import {
  EXPORT_RESOLUTION_SPECS,
  ExportErrorCode,
  ExportResolutionPreset,
} from '../render-engine/types';
import { MediaAsset, TimelineClip } from '../types/studio';
import { formatFileSize, getProjectDuration } from './timecode';

export interface MemoryCheckResult {
  ok: boolean;
  level: 'normal' | 'warning' | 'blocked';
  errorCode?: ExportErrorCode;
  recommendedResolution?: ExportResolutionPreset;
  message?: string;
  deviceMemoryGB?: number;
  estimatedRequiredMB: number;
  usedSourceCount?: number;
  usedSourceBytes?: number;
  totalLibraryBytes?: number;
  totalFrames?: number;
  streamingPipeline?: boolean;
}

export function getDeviceMemoryGB(): number | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & { deviceMemory?: number };
  return typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined;
}

/**
 * Importing media creates lightweight zero-copy Blob/ObjectURL references.
 * Large 4K source videos are supported directly; only warn on very low-RAM devices.
 */
export function checkImportMemorySafety(
  file: File,
  existingMedia: MediaAsset[]
): MemoryCheckResult {
  const deviceMemoryGB = getDeviceMemoryGB();
  const existingBytes = existingMedia.reduce((acc, m) => acc + m.size, 0);
  const totalBytes = existingBytes + file.size;
  const fileMB = Math.round(file.size / (1024 * 1024));

  if (deviceMemoryGB !== undefined && deviceMemoryGB <= 2 && file.size > 1500 * 1024 * 1024) {
    return {
      ok: true,
      level: 'warning',
      deviceMemoryGB,
      estimatedRequiredMB: fileMB,
      message: `Tệp "${file.name}" (${formatFileSize(
        file.size
      )}) khá nặng so với RAM thiết bị (~${deviceMemoryGB} GB). Khi xuất video nên chọn độ phân giải 720p hoặc 1080p.`,
    };
  }

  return {
    ok: true,
    level: 'normal',
    deviceMemoryGB,
    estimatedRequiredMB: Math.round(totalBytes / (1024 * 1024)),
  };
}

/**
 * Evaluates export feasibility based strictly on:
 * - Only media sources actually used by active timeline clips (never unused Media Library items)
 * - Active output resolution, frame count, and buffer headroom
 * - Streaming capability (WebCodecs BlobSource + OPFS / Sequential WORKERFS FFmpeg)
 * Does NOT blindly block when total 4K source size exceeds 900 MB.
 */
export function evaluateExportPlanSafety(
  clips: TimelineClip[],
  media: MediaAsset[],
  outputWidth: number,
  outputHeight: number,
  fps = 30,
  resolutionPreset: ExportResolutionPreset = '1080p',
  trackState?: Array<{ id: string; visible?: boolean; muted?: boolean; type: string }>
): MemoryCheckResult {
  const deviceMemoryGB = getDeviceMemoryGB();
  const hiddenTrackIds = new Set(
    (trackState ?? []).filter((t) => t.visible === false).map((t) => t.id)
  );
  const mutedTrackIds = new Set(
    (trackState ?? []).filter((t) => t.muted).map((t) => t.id)
  );

  // Strictly count ONLY media used in active visible/audible timeline clips
  const usedMediaIds = new Set<string>();
  for (const clip of clips) {
    if (hiddenTrackIds.has(clip.trackId)) continue;
    if (clip.type === 'audio' && (mutedTrackIds.has(clip.trackId) || clip.muted || clip.volume * (clip.gain ?? 1) <= 0.001)) {
      continue;
    }
    if (clip.mediaId) {
      usedMediaIds.add(clip.mediaId);
    }
  }

  const usedAssets = media.filter((m) => usedMediaIds.has(m.id));
  const usedSourceBytes = usedAssets.reduce((acc, m) => acc + m.size, 0);
  const totalLibraryBytes = media.reduce((acc, m) => acc + m.size, 0);
  const duration = Math.max(0.5, getProjectDuration(clips));
  const totalFrames = Math.max(1, Math.round(duration * fps));
  const hasWebCodecs = supportsWebCodecsWorkerExport();
  const opfsSupport = checkOpfsWritableSupport();
  const is4k = resolutionPreset === '4k' || Math.max(outputWidth, outputHeight) >= 2560;

  // Streaming pipeline decodes 1 source clip at a time via BlobSource (WebCodecs) or WORKERFS (FFmpeg),
  // so RAM working set depends on frame dimensions + encoder queue rather than sum of input file sizes!
  const singleFrameRGBA_MB = (outputWidth * outputHeight * 4) / (1024 * 1024);
  const frameScratchBufferMB = Math.round(singleFrameRGBA_MB * (is4k ? 5 : 4));
  const estimatedOutputMB = Math.round(
    ((EXPORT_RESOLUTION_SPECS[resolutionPreset].videoBitrate + 192_000) / 8 / (1024 * 1024)) *
      duration
  );
  const estimatedRequiredMB =
    frameScratchBufferMB + (opfsSupport.available ? 120 : 120 + estimatedOutputMB);

  // Guard 1: 4K export on very low-RAM device (<= 2 GB) risks browser tab crash
  if (is4k && deviceMemoryGB !== undefined && deviceMemoryGB <= 2) {
    return {
      ok: false,
      level: 'blocked',
      errorCode: 'WASM_MEMORY_FAILED',
      recommendedResolution: '1080p',
      deviceMemoryGB,
      estimatedRequiredMB,
      usedSourceCount: usedAssets.length,
      usedSourceBytes,
      totalLibraryBytes,
      totalFrames,
      streamingPipeline: hasWebCodecs,
      message: `Thiết bị có RAM hạn chế (~${deviceMemoryGB} GB), không đủ bộ nhớ để kết xuất 4K (${outputWidth}×${outputHeight}). Vui lòng chọn 1080p hoặc 720p.`,
    };
  }

  // Guard 2: Extremely long export without OPFS when output file itself would exceed safe in-memory buffer (> 750MB output MP4)
  if (!opfsSupport.available && estimatedOutputMB > 750) {
    return {
      ok: false,
      level: 'blocked',
      errorCode: 'INSUFFICIENT_STORAGE',
      recommendedResolution: is4k ? '1080p' : '720p',
      deviceMemoryGB,
      estimatedRequiredMB,
      usedSourceCount: usedAssets.length,
      usedSourceBytes,
      totalLibraryBytes,
      totalFrames,
      streamingPipeline: hasWebCodecs,
      message: `Video đầu ra ước tính (~${estimatedOutputMB} MB) quá lớn khi trình duyệt không hỗ trợ ghi luồng OPFS. Hãy rút ngắn thời lượng hoặc chọn độ phân giải thấp hơn.`,
    };
  }

  if (is4k && !hasWebCodecs && deviceMemoryGB !== undefined && deviceMemoryGB < 4) {
    return {
      ok: false,
      level: 'blocked',
      errorCode: 'UNSUPPORTED_CODEC',
      recommendedResolution: '1080p',
      deviceMemoryGB,
      estimatedRequiredMB,
      usedSourceCount: usedAssets.length,
      usedSourceBytes,
      totalLibraryBytes,
      totalFrames,
      streamingPipeline: false,
      message: `Trình duyệt không có tăng tốc phần cứng WebCodecs và RAM thấp (~${deviceMemoryGB} GB). Không thể xuất 4K ổn định; vui lòng chọn 1080p hoặc 720p.`,
    };
  }

  // Helpful informational warning (non-blocking!) for large 4K source sets or 4K exports
  if (is4k) {
    return {
      ok: true,
      level: 'warning',
      deviceMemoryGB,
      estimatedRequiredMB,
      usedSourceCount: usedAssets.length,
      usedSourceBytes,
      totalLibraryBytes,
      totalFrames,
      streamingPipeline: true,
      message: `Đang xuất 4K (${outputWidth}×${outputHeight}) từ ${usedAssets.length} nguồn (${formatFileSize(
        usedSourceBytes
      )}). Hệ thống sẽ giải mã tuần tự từng đoạn để tiết kiệm RAM — vui lòng giữ tab luôn mở.`,
    };
  }

  if (usedSourceBytes > 900 * 1024 * 1024) {
    return {
      ok: true,
      level: 'warning',
      deviceMemoryGB,
      estimatedRequiredMB,
      usedSourceCount: usedAssets.length,
      usedSourceBytes,
      totalLibraryBytes,
      totalFrames,
      streamingPipeline: true,
      message: `Đang xử lý tuần tự ${usedAssets.length} tệp nguồn (${formatFileSize(
        usedSourceBytes
      )}) sang ${outputWidth}×${outputHeight} bằng luồng tiết kiệm bộ nhớ.`,
    };
  }

  return {
    ok: true,
    level: 'normal',
    deviceMemoryGB,
    estimatedRequiredMB,
    usedSourceCount: usedAssets.length,
    usedSourceBytes,
    totalLibraryBytes,
    totalFrames,
    streamingPipeline: true,
  };
}

/**
 * Backwards-compatible alias delegating to streaming-aware evaluateExportPlanSafety.
 */
export function checkExportMemorySafety(
  clips: TimelineClip[],
  media: MediaAsset[],
  outputWidth: number,
  outputHeight: number,
  resolutionPreset: ExportResolutionPreset = '1080p'
): MemoryCheckResult {
  return evaluateExportPlanSafety(
    clips,
    media,
    outputWidth,
    outputHeight,
    30,
    resolutionPreset
  );
}
