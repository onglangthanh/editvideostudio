import { ProjectState } from '../types/studio';
import { resolveProjectExportFps } from '../utils/videoSpeedMath';
import {
  getFFmpegInstance,
  terminateFFmpegInstance,
} from '../video-engine/ffmpegClient';
import {
  ExportQualityOptions,
  runSequentialFFmpegExport,
} from '../video-engine/ffmpegCommandBuilder';
import { acquireFFmpegJobLock } from '../transitions/ffmpegTransitionPreview';
import { probeBestSupportedExportFps } from './mediaEncoder';
import {
  cleanupStaleOpfsExports,
  deleteOpfsExportFile,
  readOpfsExportFile,
  writeBlobToOpfsFile,
} from './opfsStorage';
import {
  buildTimelineRenderPlan,
  resolveExportDimensions,
} from './timelineManager';
import {
  AccelerationMode,
  EXPORT_PRESETS,
  EXPORT_RESOLUTION_SPECS,
  ExportMode,
  ExportPipelineError,
  ExportResolutionPreset,
  RenderTelemetry,
  resolutionFromExportMode,
  WorkerInboundMessage,
  WorkerOutboundMessage,
} from './types';

export interface ExportRunCallbacks {
  onStage?: (label: string, percent: number, etaSeconds?: number) => void;
  onConfig?: (info: {
    engine: 'webcodecs' | 'ffmpeg';
    accelerationMode: AccelerationMode;
    accelerationLabel: string;
    activeConfigSummary: string;
  }) => void;
}

export interface ExportRunOptions {
  /** Keep OPFS temp file and offload FFmpeg fallback blobs to OPFS (used by Batch ZIP mode) */
  retainOpfsFile?: boolean;
  /** Optional prefix for the OPFS job ID */
  jobIdPrefix?: string;
  /** Optional exact filename (without appending extra resolution/ratio suffixes) */
  explicitFilename?: string;
}

export interface ExportRunResult {
  blob: Blob;
  filename: string;
  telemetry: RenderTelemetry;
  opfsFileName?: string;
  cleanup?: () => Promise<void>;
}

export class ExportCancelledError extends ExportPipelineError {
  constructor() {
    super('EXPORT_CANCELLED', 'Đã hủy quá trình xuất video.');
    this.name = 'ExportCancelledError';
  }
}

export function supportsWebCodecsWorkerExport(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined'
  );
}

export function buildExportFilename(
  project: ProjectState,
  modeOrResolution: ExportMode | ExportResolutionPreset
): string {
  const safeBase = (project.name.trim() || 'Thien_Linh_Video').replace(
    /[^\w\u00C0-\u1EF9-]+/g,
    '_'
  );
  const ratioTag = project.aspectRatio.replace(':', 'x');
  const resTag = resolutionFromExportMode(modeOrResolution);
  return `${safeBase}_${resTag}_${ratioTag}.mp4`;
}

export class ExportController {
  private worker: Worker | null = null;
  private cancelled = false;
  private ffmpegActive = false;

  get isCancelled(): boolean {
    return this.cancelled;
  }

  cancel(): void {
    this.cancelled = true;
    if (this.worker) {
      try {
        const msg: WorkerInboundMessage = { type: 'cancel' };
        this.worker.postMessage(msg);
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          this.worker?.terminate();
        } catch {
          // ignore
        }
        this.worker = null;
      }, 120);
    }
    if (this.ffmpegActive) {
      terminateFFmpegInstance();
      this.ffmpegActive = false;
    }
  }

  async exportProject(
    project: ProjectState,
    modeOrResolution: ExportMode | ExportResolutionPreset = '1080p',
    callbacks: ExportRunCallbacks = {},
    options: ExportRunOptions = {}
  ): Promise<ExportRunResult> {
    this.cancelled = false;
    const totalStartAt = performance.now();
    const targetRes = resolutionFromExportMode(modeOrResolution);
    const mode: ExportMode =
      modeOrResolution === 'fast' || modeOrResolution === 'balanced' || modeOrResolution === 'high'
        ? modeOrResolution
        : targetRes === '720p'
        ? 'fast'
        : 'high';
    const rawExplicit = options.explicitFilename?.trim();
    const filename = rawExplicit
      ? (() => {
          const clean = rawExplicit
            .replace(/\.mp4$/i, '')
            .replace(/[^\w\u00C0-\u1EF9-]+/g, '_')
            .replace(/^_+|_+$/g, '');
          return `${clean || 'Video'}.mp4`;
        })()
      : buildExportFilename(project, modeOrResolution);
    const prefix = options.jobIdPrefix ? `${options.jobIdPrefix}_` : '';
    const jobId = `${prefix}${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

    // Best-effort sweep of abandoned temp exports
    void cleanupStaleOpfsExports();

    if (supportsWebCodecsWorkerExport()) {
      callbacks.onStage?.('Đang kiểm tra FPS & chuẩn bị Timeline...', 4);

      const dims = resolveExportDimensions(project.aspectRatio, modeOrResolution);
      const modePreset =
        modeOrResolution === 'fast' ||
        modeOrResolution === 'balanced' ||
        modeOrResolution === 'high'
          ? EXPORT_PRESETS[modeOrResolution]
          : null;
      const resSpec = EXPORT_RESOLUTION_SPECS[targetRes];
      const baseBitrate = modePreset?.videoBitrate ?? resSpec.videoBitrate;

      const hasOpticalSlowMo = project.clips.some(
        (c) =>
          c.type === 'video' &&
          (c.speed ?? 1) < 0.98 &&
          (c.slowMotionMode ?? 'optical_flow') === 'optical_flow'
      );
      const desiredFps = hasOpticalSlowMo
        ? resolveProjectExportFps(project)
        : modePreset?.fps ?? resSpec.fps;

      const fpsNegotiation = await probeBestSupportedExportFps(
        dims.width,
        dims.height,
        desiredFps,
        baseBitrate
      );

      if (this.cancelled) {
        throw new ExportCancelledError();
      }

      const prepared = await buildTimelineRenderPlan(
        project,
        modeOrResolution,
        (label, pct) => {
          if (!this.cancelled) callbacks.onStage?.(label, pct);
        },
        fpsNegotiation.negotiatedFps
      );

      if (this.cancelled) {
        throw new ExportCancelledError();
      }

      const workerAttempt = await this.runInWebCodecsWorker(
        jobId,
        mode,
        targetRes,
        prepared,
        callbacks
      );

      if (this.cancelled) {
        if (workerAttempt.status === 'done' && workerAttempt.opfsFileName) {
          void deleteOpfsExportFile(workerAttempt.opfsFileName);
        }
        throw new ExportCancelledError();
      }

      if (workerAttempt.status === 'done') {
        const mergedSlowSummary =
          workerAttempt.telemetry.slowMotionSummary || fpsNegotiation.downgraded
            ? {
                interpolatedFrames:
                  workerAttempt.telemetry.slowMotionSummary?.interpolatedFrames ?? 0,
                sceneCutsSkipped:
                  workerAttempt.telemetry.slowMotionSummary?.sceneCutsSkipped ?? 0,
                avgQualityScore:
                  workerAttempt.telemetry.slowMotionSummary?.avgQualityScore ?? 1,
                fallbackTriggered:
                  (workerAttempt.telemetry.slowMotionSummary?.fallbackTriggered ?? false) ||
                  fpsNegotiation.downgraded,
                warningReason:
                  fpsNegotiation.reason ??
                  workerAttempt.telemetry.slowMotionSummary?.warningReason,
                requestedFps: desiredFps,
                negotiatedFps: fpsNegotiation.negotiatedFps,
              }
            : undefined;

        const finalTelemetry: RenderTelemetry = {
          ...workerAttempt.telemetry,
          totalMs: Math.round(performance.now() - totalStartAt),
          ...(mergedSlowSummary ? { slowMotionSummary: mergedSlowSummary } : {}),
        };

        if (workerAttempt.opfsFileName) {
          const opfsName = workerAttempt.opfsFileName;
          const file = await readOpfsExportFile(opfsName);
          return {
            blob: file,
            filename,
            telemetry: finalTelemetry,
            opfsFileName: opfsName,
            cleanup: () => deleteOpfsExportFile(opfsName),
          };
        }

        const mp4Blob = new Blob([workerAttempt.mp4Buffer!], { type: 'video/mp4' });
        if (options.retainOpfsFile) {
          const savedName = await writeBlobToOpfsFile(jobId, mp4Blob);
          if (savedName) {
            const file = await readOpfsExportFile(savedName);
            return {
              blob: file,
              filename,
              telemetry: finalTelemetry,
              opfsFileName: savedName,
              cleanup: () => deleteOpfsExportFile(savedName),
            };
          }
        }
        return {
          blob: mp4Blob,
          filename,
          telemetry: finalTelemetry,
        };
      }

      callbacks.onStage?.(
        `${workerAttempt.reason} Đang chuyển sang FFmpeg.wasm WORKERFS tuần tự...`,
        8
      );
    } else {
      callbacks.onStage?.(
        'Trình duyệt không hỗ trợ WebCodecs Worker. Đang chuyển sang FFmpeg.wasm...',
        8
      );
    }

    const fallbackRes = await this.runFFmpegFallback(
      project,
      modeOrResolution,
      filename,
      totalStartAt,
      callbacks
    );

    if (options.retainOpfsFile && !fallbackRes.opfsFileName) {
      const savedName = await writeBlobToOpfsFile(jobId, fallbackRes.blob);
      if (savedName) {
        const file = await readOpfsExportFile(savedName);
        return {
          ...fallbackRes,
          blob: file,
          opfsFileName: savedName,
          cleanup: () => deleteOpfsExportFile(savedName),
        };
      }
    }

    return fallbackRes;
  }

  private runInWebCodecsWorker(
    jobId: string,
    mode: ExportMode,
    resolution: ExportResolutionPreset,
    prepared: Awaited<ReturnType<typeof buildTimelineRenderPlan>>,
    callbacks: ExportRunCallbacks
  ): Promise<
    | {
        status: 'done';
        opfsFileName?: string;
        mp4Buffer?: ArrayBuffer;
        telemetry: RenderTelemetry;
      }
    | { status: 'fallback'; reason: string }
  > {
    return new Promise((resolve, reject) => {
      let settled = false;
      const worker = new Worker(new URL('./exportWorker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker = worker;

      const cleanup = () => {
        try {
          worker.terminate();
        } catch {
          // ignore
        }
        if (this.worker === worker) {
          this.worker = null;
        }
      };

      worker.onmessage = (event: MessageEvent<WorkerOutboundMessage>) => {
        if (settled) return;
        const msg = event.data;

        switch (msg.type) {
          case 'stage':
            callbacks.onStage?.(msg.stageLabel, msg.percent);
            break;
          case 'config':
            callbacks.onConfig?.({
              engine: 'webcodecs',
              accelerationMode: msg.accelerationMode,
              accelerationLabel: msg.accelerationLabel,
              activeConfigSummary: msg.activeConfigSummary,
            });
            break;
          case 'progress':
            callbacks.onStage?.(msg.stageLabel, msg.percent, msg.etaSeconds);
            break;
          case 'done':
            settled = true;
            cleanup();
            resolve({
              status: 'done',
              opfsFileName: msg.opfsFileName,
              mp4Buffer: msg.mp4Buffer,
              telemetry: msg.telemetry,
            });
            break;
          case 'fallback_needed':
            settled = true;
            cleanup();
            resolve({ status: 'fallback', reason: msg.reason });
            break;
          case 'cancelled':
            settled = true;
            cleanup();
            reject(new ExportCancelledError());
            break;
          case 'error':
            settled = true;
            cleanup();
            reject(
              new ExportPipelineError(msg.code, msg.message, {
                recommendedResolution: msg.recommendedResolution,
              })
            );
            break;
        }
      };

      worker.onerror = (ev) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(
          new ExportPipelineError(
            'UNKNOWN_ERROR',
            ev.message || 'Lỗi khởi chạy Web Worker xử lý video WebCodecs.'
          )
        );
      };

      const startMsg: WorkerInboundMessage = {
        type: 'start',
        jobId,
        mode,
        resolution,
        plan: prepared.plan,
        mediaSources: prepared.mediaSources,
      };
      worker.postMessage(startMsg, prepared.transferables);
    });
  }

  private async runFFmpegFallback(
    project: ProjectState,
    modeOrResolution: ExportMode | ExportResolutionPreset,
    filename: string,
    totalStartAt: number,
    callbacks: ExportRunCallbacks
  ): Promise<ExportRunResult> {
    const resPreset = resolutionFromExportMode(modeOrResolution);
    const resSpec = EXPORT_RESOLUTION_SPECS[resPreset];
    const modePreset =
      modeOrResolution === 'fast' || modeOrResolution === 'balanced' || modeOrResolution === 'high'
        ? EXPORT_PRESETS[modeOrResolution]
        : null;

    const dims = resolveExportDimensions(project.aspectRatio, modeOrResolution);
    const hasOpticalSlowMo = project.clips.some(
      (c) =>
        c.type === 'video' &&
        (c.speed ?? 1) < 0.98 &&
        (c.slowMotionMode ?? 'optical_flow') === 'optical_flow'
    );
    const desiredFps = hasOpticalSlowMo
      ? Math.min(60, resolveProjectExportFps(project))
      : modePreset?.fps ?? resSpec.fps;
    const exportOptions: ExportQualityOptions = {
      width: dims.width,
      height: dims.height,
      resolutionPreset: resPreset,
      fps: desiredFps,
      crf: modePreset?.crfFallback ?? resSpec.crfFallback,
    };

    const initStartAt = performance.now();
    this.ffmpegActive = true;
    const recentLogs: string[] = [];

    callbacks.onConfig?.({
      engine: 'ffmpeg',
      accelerationMode: 'ffmpeg-fallback',
      accelerationLabel: 'FFmpeg.wasm · Xử lý tuần tự WORKERFS',
      activeConfigSummary: `${dims.width}×${dims.height} · ${exportOptions.fps}fps · CRF ${exportOptions.crf}`,
    });

    callbacks.onStage?.('Đang tải bộ mã hóa FFmpeg.wasm dự phòng...', 10);

    try {
      return await acquireFFmpegJobLock('export', async () => {
        const ffmpeg = await getFFmpegInstance((msg) => {
          recentLogs.push(msg);
          if (recentLogs.length > 50) recentLogs.shift();
        });

        if (this.cancelled) throw new ExportCancelledError();

        const initMs = Math.round(performance.now() - initStartAt);
        const encodeStartAt = performance.now();

        const seqResult = await runSequentialFFmpegExport(ffmpeg, project, exportOptions, {
          isCancelled: () => this.cancelled,
          onStage: (label, pct, eta) => {
            if (!this.cancelled) callbacks.onStage?.(label, pct, eta);
          },
          recentLogs,
        });

        if (this.cancelled) throw new ExportCancelledError();

        const mp4Blob = new Blob([seqResult.outputBytes.slice().buffer], {
          type: 'video/mp4',
        });
        const encodeMs = Math.round(performance.now() - encodeStartAt);
        const totalMs = Math.round(performance.now() - totalStartAt);

        return {
          blob: mp4Blob,
          filename,
          telemetry: {
            engine: 'ffmpeg',
            accelerationMode: 'ffmpeg-fallback',
            accelerationLabel: seqResult.usedWorkerFs
              ? 'FFmpeg.wasm · WORKERFS tuần tự'
              : 'FFmpeg.wasm · Tuần tự từng đoạn',
            activeConfigSummary: `${seqResult.exportWidth}×${seqResult.exportHeight} · ${exportOptions.fps}fps · libx264`,
            storageMode: 'memory',
            initMs,
            encodeMs,
            totalMs,
          },
        };
      });
    } catch (err) {
      if (this.cancelled || err instanceof ExportCancelledError) {
        throw new ExportCancelledError();
      }
      if (err instanceof ExportPipelineError) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      throw new ExportPipelineError('UNKNOWN_ERROR', msg, {
        recommendedResolution: resPreset === '4k' ? '1080p' : resPreset === '1080p' ? '720p' : undefined,
      });
    } finally {
      this.ffmpegActive = false;
    }
  }
}
