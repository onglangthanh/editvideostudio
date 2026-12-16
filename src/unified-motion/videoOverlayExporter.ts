import { exportMotionStudioVideo } from '../motion-studio/engine/motionExportPipeline';
import {
  MOTION_ASPECT_SPECS,
  MotionTemplateDefinition,
  MotionUserInputs,
} from '../motion-studio/types';
import {
  preloadMotionTitlePayloadAssets,
  renderMotionTitleAtTime,
} from '../motion-title-studio/engine/motionTitleRenderer';
import { clampCustomDimensions } from '../motion-title-studio/engine/responsiveLayoutEngine';
import { MotionTitleAspectRatio, MotionTitleClipPayload } from '../motion-title-studio/types';
import {
  ManagedVideoEncoder,
  probeVideoEncoderConfig,
} from '../render-engine/mediaEncoder';
import { Mp4StreamMuxer } from '../render-engine/mp4Muxer';
import { acquireFFmpegJobLock } from '../transitions/ffmpegTransitionPreview';
import { getFFmpegInstance, terminateFFmpegInstance } from '../video-engine/ffmpegClient';
import { buildZipArchive, ZipEntryInput } from './motionPackCodec';
import { universalToMotionGraphic, universalToMotionTitle } from './universalAdapter';
import { UniversalMotionTemplate } from './universalTypes';

export type OverlayExportFormat = 'mp4' | 'png_sequence' | 'webm_alpha';
export type OverlayExportResolution = '720p' | '1080p';

export interface OverlayExportCapabilities {
  mp4: { supported: boolean; reason?: string };
  pngSequence: { supported: boolean; reason?: string };
  webmAlpha: {
    supported: boolean;
    encoderName?: 'libvpx-vp9' | 'libvpx';
    reason: string;
  };
}

export interface OverlayExportProgress {
  stage: 'preparing' | 'rendering' | 'encoding' | 'packaging' | 'done' | 'error';
  percent: number;
  currentFrame: number;
  totalFrames: number;
  message: string;
}

export interface OverlayExportResult {
  format: OverlayExportFormat;
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  durationSec: number;
  transparent: boolean;
}

let cachedWebmAlphaProbe: OverlayExportCapabilities['webmAlpha'] | null = null;

/**
 * Probes real runtime WebM Alpha capability from the bundled FFmpeg core
 * (WebCodecs + Mp4StreamMuxer only produces MP4; true transparent WebM requires
 * libvpx / libvpx-vp9 with yuva420p support). Never falsely claims support.
 */
export async function probeOverlayExportCapabilities(
  forceProbeFfmpeg = false
): Promise<OverlayExportCapabilities> {
  let webmAlpha: OverlayExportCapabilities['webmAlpha'] = cachedWebmAlphaProbe ?? {
    supported: false,
    reason:
      'Cần kiểm tra bộ mã hóa VP8/VP9 Alpha trong FFmpeg core trước khi bật WebM trong suốt.',
  };

  if (forceProbeFfmpeg || !cachedWebmAlphaProbe) {
    try {
      webmAlpha = await acquireFFmpegJobLock('probe', async () => {
        const logs: string[] = [];
        const ffmpeg = await getFFmpegInstance((msg) => logs.push(msg));
        const handler = ({ message }: { message: string }) => logs.push(message);
        ffmpeg.on('log', handler);
        try {
          await ffmpeg.exec(['-hide_banner', '-encoders']);
        } catch {
          // ignore
        } finally {
          ffmpeg.off('log', handler);
        }
        const joined = logs.join('\n');
        let probed: OverlayExportCapabilities['webmAlpha'];
        if (/\blibvpx-vp9\b/i.test(joined)) {
          probed = {
            supported: true,
            encoderName: 'libvpx-vp9',
            reason: 'FFmpeg core hỗ trợ VP9 Alpha (yuva420p).',
          };
        } else if (/\blibvpx\b/i.test(joined)) {
          probed = {
            supported: true,
            encoderName: 'libvpx',
            reason: 'FFmpeg core hỗ trợ VP8 Alpha (yuva420p).',
          };
        } else {
          probed = {
            supported: false,
            reason:
              'Engine FFmpeg hiện tại không tích hợp encoder libvpx/libvpx-vp9 Alpha. Hãy dùng PNG Sequence (.zip RGBA) để giữ nền trong suốt 100%.',
          };
        }
        cachedWebmAlphaProbe = probed;
        return probed;
      });
    } catch {
      webmAlpha = {
        supported: false,
        reason:
          'Không thể nạp FFmpeg core để kiểm tra codec WebM Alpha. Dùng PNG Sequence (.zip RGBA) cho nền trong suốt.',
      };
    }
  }

  return {
    mp4: { supported: true },
    pngSequence: { supported: true },
    webmAlpha,
  };
}

function resolveDimensions(
  aspectRatio: MotionTitleAspectRatio,
  resolution: OverlayExportResolution,
  customDimensions?: { width: number; height: number }
): { width: number; height: number } {
  if (aspectRatio === 'custom' && customDimensions) {
    const clamped = clampCustomDimensions(customDimensions.width, customDimensions.height);
    if (resolution === '720p') {
      const scale = Math.min(1, 1280 / Math.max(clamped.width, clamped.height));
      const sw = Math.round((clamped.width * scale) / 2) * 2;
      const sh = Math.round((clamped.height * scale) / 2) * 2;
      return { width: Math.max(256, sw), height: Math.max(256, sh) };
    }
    return clamped;
  }
  const spec =
    aspectRatio !== 'custom'
      ? MOTION_ASPECT_SPECS[aspectRatio] ?? MOTION_ASPECT_SPECS['16:9']
      : MOTION_ASPECT_SPECS['16:9'];
  return resolution === '720p' ? spec.res720 : spec.res1080;
}

function safeFileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '') || 'motion_overlay'
  );
}

async function canvasToPngUint8Array(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) throw new Error('Không thể xuất frame PNG từ Canvas.');
  return new Uint8Array(await blob.arrayBuffer());
}

export async function exportUniversalVideoOverlay(options: {
  template: UniversalMotionTemplate;
  aspectRatio: MotionTitleAspectRatio;
  customDimensions?: { width: number; height: number };
  format: OverlayExportFormat;
  resolution: OverlayExportResolution;
  transparentBackground: boolean;
  userValues?: Record<string, string>;
  userColors?: Record<string, string>;
  userLogos?: Record<string, string>;
  selectedVariantId?: string;
  motionGraphicInputs?: MotionUserInputs;
  signal?: AbortSignal;
  onProgress?: (p: OverlayExportProgress) => void;
}): Promise<OverlayExportResult> {
  const {
    template,
    aspectRatio,
    customDimensions,
    format,
    resolution,
    transparentBackground,
    userValues = {},
    userColors = {},
    userLogos = {},
    selectedVariantId,
    motionGraphicInputs,
    signal,
    onProgress,
  } = options;

  const emit = (p: OverlayExportProgress) => onProgress?.(p);
  const { width, height } = resolveDimensions(aspectRatio, resolution, customDimensions);
  const fps = template.composition.fps || 30;
  const durationSec = Math.max(0.5, template.composition.durationSec || 4);
  const slug = safeFileSlug(template.metadata.name);
  const ratioTag =
    aspectRatio === 'custom' ? `${width}x${height}` : aspectRatio.replace(':', 'x');

  // If Motion Graphic composition with photos + standard MP4 export, reuse existing 2D/3D pipeline cleanly!
  if (
    template.kind === 'motion_graphic' &&
    format === 'mp4' &&
    motionGraphicInputs &&
    motionGraphicInputs.photos.length >= (template.composition.photoSlots?.minCount ?? 1)
  ) {
    const mgTpl: MotionTemplateDefinition = universalToMotionGraphic(template);
    const presetRatio = aspectRatio === 'custom' ? '16:9' : aspectRatio;
    const res = await exportMotionStudioVideo({
      template: mgTpl,
      inputs: {
        ...motionGraphicInputs,
        aspectRatio: presetRatio,
        textValues: { ...motionGraphicInputs.textValues, ...userValues },
      },
      resolution,
      signal,
      onProgress: (mp) => {
        emit({
          stage: mp.stage === 'muxing' ? 'packaging' : mp.stage === 'done' ? 'done' : 'rendering',
          percent: mp.percent,
          currentFrame: mp.currentFrame,
          totalFrames: mp.totalFrames,
          message: mp.message,
        });
      },
    });
    return {
      format: 'mp4',
      blob: res.blob,
      fileName: res.fileName,
      width: res.width,
      height: res.height,
      durationSec: res.durationSec,
      transparent: false,
    };
  }

  // Build MotionTitleClipPayload for deterministic frame-accurate rendering
  const mtTemplate = universalToMotionTitle(template);
  const payload: MotionTitleClipPayload = {
    templateId: mtTemplate.id,
    templateSnapshot: mtTemplate,
    aspectRatio,
    customDimensions: aspectRatio === 'custom' ? { width, height } : undefined,
    userValues,
    userColors,
    userLogos,
    selectedVariantId,
  };

  emit({
    stage: 'preparing',
    percent: 4,
    currentFrame: 0,
    totalFrames: Math.round(durationSec * fps),
    message: 'Đang nạp font chữ và tài nguyên đồ họa...',
  });
  await preloadMotionTitlePayloadAssets(payload);

  if (format === 'webm_alpha') {
    const caps = await probeOverlayExportCapabilities(true);
    if (!caps.webmAlpha.supported || !caps.webmAlpha.encoderName) {
      throw new Error(caps.webmAlpha.reason);
    }

    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

    return await acquireFFmpegJobLock('export', async () => {
      const prefix = `webm_${Date.now().toString(36)}`;
      const outName = `${prefix}_out.webm`;
      const createdFiles: string[] = [];

      try {
        const ffmpeg = await getFFmpegInstance();
        for (let i = 0; i < totalFrames; i++) {
          if (signal?.aborted) throw new DOMException('Đã hủy xuất video.', 'AbortError');
          const t = Math.min(durationSec, i / fps);
          ctx.clearRect(0, 0, width, height);
          renderMotionTitleAtTime(ctx, payload, width, height, t, {
            forceTransparentBg: transparentBackground,
          });
          const pngBytes = await canvasToPngUint8Array(canvas);
          const fname = `${prefix}_f_${String(i).padStart(5, '0')}.png`;
          await ffmpeg.writeFile(fname, pngBytes);
          createdFiles.push(fname);
          if (i % 5 === 0 || i === totalFrames - 1) {
            emit({
              stage: 'rendering',
              percent: Math.round(8 + ((i + 1) / totalFrames) * 56),
              currentFrame: i + 1,
              totalFrames,
              message: `Đang render frame RGBA ${i + 1}/${totalFrames}...`,
            });
          }
        }

        emit({
          stage: 'encoding',
          percent: 72,
          currentFrame: totalFrames,
          totalFrames,
          message: `Đang mã hóa WebM Alpha (${caps.webmAlpha.encoderName})...`,
        });

        const exitCode = await ffmpeg.exec([
          '-framerate',
          String(fps),
          '-i',
          `${prefix}_f_%05d.png`,
          '-c:v',
          caps.webmAlpha.encoderName || 'libvpx-vp9',
          '-pix_fmt',
          'yuva420p',
          '-auto-alt-ref',
          '0',
          '-b:v',
          '4M',
          '-y',
          outName,
        ]);
        if (exitCode !== 0) {
          throw new Error('FFmpeg không thể xuất WebM Alpha trên cấu hình này.');
        }
        const outData = (await ffmpeg.readFile(outName)) as Uint8Array;
        const blob = new Blob([new Uint8Array(outData)], { type: 'video/webm' });
        emit({
          stage: 'done',
          percent: 100,
          currentFrame: totalFrames,
          totalFrames,
          message: 'Đã xuất xong WebM Alpha!',
        });
        return {
          format: 'webm_alpha',
          blob,
          fileName: `${slug}_${ratioTag}_alpha.webm`,
          width,
          height,
          durationSec,
          transparent: transparentBackground,
        };
      } finally {
        try {
          const ffmpeg = await getFFmpegInstance();
          for (const f of createdFiles) await ffmpeg.deleteFile(f).catch(() => {});
          await ffmpeg.deleteFile(outName).catch(() => {});
        } catch {
          terminateFFmpegInstance();
        }
      }
    });
  }

  if (format === 'png_sequence') {
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

    const entries: ZipEntryInput[] = [];
    for (let i = 0; i < totalFrames; i++) {
      if (signal?.aborted) throw new DOMException('Đã hủy xuất PNG Sequence.', 'AbortError');
      const t = Math.min(durationSec, i / fps);
      ctx.clearRect(0, 0, width, height);
      renderMotionTitleAtTime(ctx, payload, width, height, t, {
        forceTransparentBg: transparentBackground,
      });
      const pngBytes = await canvasToPngUint8Array(canvas);
      entries.push({
        name: `frames/frame_${String(i + 1).padStart(5, '0')}.png`,
        data: pngBytes,
      });
      if (i % 4 === 0 || i === totalFrames - 1) {
        emit({
          stage: 'rendering',
          percent: Math.round(6 + ((i + 1) / totalFrames) * 82),
          currentFrame: i + 1,
          totalFrames,
          message: `Đang render khung PNG ${i + 1}/${totalFrames}...`,
        });
      }
    }

    const meta = {
      name: template.metadata.name,
      fps,
      width,
      height,
      totalFrames,
      durationSec,
      transparentBackground,
    };
    entries.push({
      name: 'sequence_manifest.json',
      data: new TextEncoder().encode(JSON.stringify(meta, null, 2)),
    });

    emit({
      stage: 'packaging',
      percent: 94,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Đang đóng gói chuỗi PNG thành tệp .zip...',
    });
    const zipBlob = buildZipArchive(entries);
    emit({
      stage: 'done',
      percent: 100,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Đã hoàn tất PNG Sequence (.zip)!',
    });
    return {
      format: 'png_sequence',
      blob: zipBlob,
      fileName: `${slug}_${ratioTag}_png_sequence.zip`,
      width,
      height,
      durationSec,
      transparent: transparentBackground,
    };
  }

  // Standard MP4 H.264 export (WebCodecs first, FFmpeg fallback)
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Không khởi tạo được Canvas 2D.');

  const videoCfg = await probeVideoEncoderConfig(
    width,
    height,
    fps,
    resolution === '720p' ? 5_000_000 : 8_000_000
  );

  if (videoCfg) {
    const muxer = new Mp4StreamMuxer(videoCfg.fps, false, { kind: 'buffer' });
    await muxer.start();
    const encoder = new ManagedVideoEncoder(
      videoCfg,
      (chunk, meta) => muxer.enqueueVideoChunk(chunk, meta),
      4
    );

    const frameDurUs = Math.round(1_000_000 / videoCfg.fps);
    const encTotal = Math.max(1, Math.round(durationSec * videoCfg.fps));
    for (let i = 0; i < encTotal; i++) {
      if (signal?.aborted) {
        encoder.close();
        throw new DOMException('Đã hủy xuất MP4.', 'AbortError');
      }
      const t = Math.min(durationSec, i / videoCfg.fps);
      ctx.fillStyle = '#0B0C0E';
      ctx.fillRect(0, 0, width, height);
      renderMotionTitleAtTime(ctx, payload, width, height, t, {
        forceTransparentBg: false,
      });

      const vf = new VideoFrame(canvas, {
        timestamp: i * frameDurUs,
        duration: frameDurUs,
      });
      try {
        await encoder.encode(vf, i % Math.max(1, videoCfg.fps * 2) === 0);
      } finally {
        vf.close();
      }
      if (i % 5 === 0 || i === encTotal - 1) {
        emit({
          stage: 'encoding',
          percent: Math.round(8 + ((i + 1) / encTotal) * 84),
          currentFrame: i + 1,
          totalFrames: encTotal,
          message: `Đang mã hóa MP4 ${i + 1}/${encTotal}...`,
        });
      }
    }

    await encoder.flush();
    encoder.close();
    const mp4Bytes = await muxer.finalize();
    if (!mp4Bytes) throw new Error('Không thể hoàn tất đóng gói MP4.');
    const blob = new Blob([new Uint8Array(mp4Bytes)], { type: 'video/mp4' });
    emit({
      stage: 'done',
      percent: 100,
      currentFrame: encTotal,
      totalFrames: encTotal,
      message: 'Đã xuất xong MP4!',
    });
    return {
      format: 'mp4',
      blob,
      fileName: `${slug}_${ratioTag}.mp4`,
      width,
      height,
      durationSec,
      transparent: false,
    };
  }

  // FFmpeg libx264 fallback
  return await acquireFFmpegJobLock('export', async () => {
    const prefix = `mt_mp4_${Date.now().toString(36)}`;
    const outName = `${prefix}_out.mp4`;
    const createdFiles: string[] = [];
    try {
      const ffmpeg = await getFFmpegInstance();
      for (let i = 0; i < totalFrames; i++) {
        if (signal?.aborted) throw new DOMException('Đã hủy xuất MP4.', 'AbortError');
        const t = Math.min(durationSec, i / fps);
        ctx.fillStyle = '#0B0C0E';
        ctx.fillRect(0, 0, width, height);
        renderMotionTitleAtTime(ctx, payload, width, height, t, {
          forceTransparentBg: false,
        });
        const pngBytes = await canvasToPngUint8Array(canvas);
        const fname = `${prefix}_${String(i).padStart(5, '0')}.png`;
        await ffmpeg.writeFile(fname, pngBytes);
        createdFiles.push(fname);
        if (i % 6 === 0 || i === totalFrames - 1) {
          emit({
            stage: 'rendering',
            percent: Math.round(6 + ((i + 1) / totalFrames) * 60),
            currentFrame: i + 1,
            totalFrames,
            message: `Đang render frame ${i + 1}/${totalFrames}...`,
          });
        }
      }

      emit({
        stage: 'encoding',
        percent: 74,
        currentFrame: totalFrames,
        totalFrames,
        message: 'Đang ghép MP4 H.264...',
      });
      await ffmpeg.exec([
        '-framerate',
        String(fps),
        '-i',
        `${prefix}_%05d.png`,
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        '-y',
        outName,
      ]);
      const outData = (await ffmpeg.readFile(outName)) as Uint8Array;
      const blob = new Blob([new Uint8Array(outData)], { type: 'video/mp4' });
      emit({
        stage: 'done',
        percent: 100,
        currentFrame: totalFrames,
        totalFrames,
        message: 'Đã xuất xong MP4!',
      });
      return {
        format: 'mp4',
        blob,
        fileName: `${slug}_${ratioTag}.mp4`,
        width,
        height,
        durationSec,
        transparent: false,
      };
    } finally {
      try {
        const ffmpeg = await getFFmpegInstance();
        for (const f of createdFiles) await ffmpeg.deleteFile(f).catch(() => {});
        await ffmpeg.deleteFile(outName).catch(() => {});
      } catch {
        terminateFFmpegInstance();
      }
    }
  });
}
