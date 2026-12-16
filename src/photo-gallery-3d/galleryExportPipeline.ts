import {
  ManagedAudioEncoder,
  ManagedVideoEncoder,
  probeAudioEncoderConfig,
  probeBestSupportedExportFps,
  probeVideoEncoderConfig,
} from '../render-engine/mediaEncoder';
import { Mp4StreamMuxer } from '../render-engine/mp4Muxer';
import {
  checkOpfsWritableSupport,
  createOpfsExportTarget,
  deleteOpfsExportFile,
  OpfsExportWriteTarget,
  readOpfsExportFile,
} from '../render-engine/opfsStorage';
import { acquireFFmpegJobLock } from '../transitions/ffmpegTransitionPreview';
import { buildZipStoreArchive, ZipStoreEntryInput } from '../utils/zipStore';
import { getFFmpegInstance, terminateFFmpegInstance } from '../video-engine/ffmpegClient';
import { formatAspectRatioInfo, resolveConfiguredDimensions, validateCanvasResolution } from './canvasSizing';
import { createGalleryRenderEngine } from './engineFactory';
import {
  Gallery3DConfig,
  Gallery3DExportFormat,
  Gallery3DExportProgress,
  Gallery3DExportResult,
  Gallery3DTemplateDefinition,
  Gallery3DUploadedPhoto,
  IGalleryRenderEngine,
} from './types';

export interface GalleryAlphaExportCapabilities {
  webmAlphaSupported: boolean;
  pngSequenceSupported: true;
  encoderName?: 'libvpx-vp9' | 'libvpx';
  audioEncoder?: 'libopus' | 'libvorbis';
  detail: string;
}

let cachedAlphaCapabilities: GalleryAlphaExportCapabilities | null = null;

/**
 * Probes runtime FFmpeg core `-encoders` to determine whether true WebM Alpha
 * (`libvpx-vp9` / `libvpx` with `yuva420p`) is supported in this environment.
 * Never fakes transparency with opaque MP4.
 */
export async function probeGalleryAlphaExportCapabilities(
  forceProbeFfmpeg = false
): Promise<GalleryAlphaExportCapabilities> {
  if (cachedAlphaCapabilities && !forceProbeFfmpeg) {
    return cachedAlphaCapabilities;
  }

  try {
    const probed = await acquireFFmpegJobLock('probe', async () => {
      const logs: string[] = [];
      const ffmpeg = await getFFmpegInstance((msg) => logs.push(msg));
      const handler = ({ message }: { message: string }) => logs.push(message);
      ffmpeg.on('log', handler);
      try {
        await ffmpeg.exec(['-hide_banner', '-encoders']);
      } catch {
        // ignore non-zero status on info query
      } finally {
        ffmpeg.off('log', handler);
      }

      const joined = logs.join('\n');
      const audioEncoder: 'libopus' | 'libvorbis' | undefined = /\blibopus\b/i.test(joined)
        ? 'libopus'
        : /\blibvorbis\b/i.test(joined)
        ? 'libvorbis'
        : undefined;

      if (/\blibvpx-vp9\b/i.test(joined)) {
        return {
          webmAlphaSupported: true,
          pngSequenceSupported: true as const,
          encoderName: 'libvpx-vp9' as const,
          audioEncoder,
          detail: 'FFmpeg hỗ trợ xuất WebM Alpha (VP9 · yuva420p).',
        };
      }
      if (/\blibvpx\b/i.test(joined)) {
        return {
          webmAlphaSupported: true,
          pngSequenceSupported: true as const,
          encoderName: 'libvpx' as const,
          audioEncoder,
          detail: 'FFmpeg hỗ trợ xuất WebM Alpha (VP8 · yuva420p).',
        };
      }
      return {
        webmAlphaSupported: false,
        pngSequenceSupported: true as const,
        audioEncoder,
        detail:
          'FFmpeg core hiện tại chưa có bộ mã hóa libvpx/libvpx-vp9 Alpha. Hãy chọn PNG Sequence (.zip RGBA) để giữ nền trong suốt 100%.',
      };
    });

    cachedAlphaCapabilities = probed;
    return probed;
  } catch {
    return {
      webmAlphaSupported: false,
      pngSequenceSupported: true,
      detail:
        'Không thể kiểm tra codec WebM Alpha từ FFmpeg. Hãy dùng PNG Sequence (.zip RGBA) cho nền trong suốt.',
    };
  }
}

function buildSafeFileName(
  template: Gallery3DTemplateDefinition,
  width: number,
  height: number,
  format: Gallery3DExportFormat,
  transparent: boolean
): string {
  const slug = template.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const dimTag = `${width}x${height}`;
  const alphaTag = transparent ? '_alpha' : '';
  const ext =
    format === 'png_sequence' ? '_png_sequence.zip' : format === 'webm_alpha' ? '.webm' : '.mp4';
  return `gallery_${template.code.toLowerCase()}_${slug || 'video'}_${dimTag}${alphaTag}${ext}`;
}

function computeAdaptiveVideoBitrate(
  width: number,
  height: number,
  resolutionTier: '720p' | '1080p'
): number {
  const pixels = Math.max(120 * 120, width * height);
  const fullHdPixels = 1920 * 1080;
  const base = resolutionTier === '1080p' ? 16_000_000 : 9_000_000;
  const scaled = Math.round(base * Math.pow(pixels / fullHdPixels, 0.85));
  return Math.max(4_500_000, Math.min(28_000_000, scaled));
}

async function decodeAndPrepareAudioPcm(
  audioBlob: Blob,
  durationSec: number,
  sampleRate: number,
  volume = 0.78
): Promise<{ left: Float32Array; right: Float32Array }> {
  const arrayBuf = await audioBlob.arrayBuffer();
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tempCtx = new AudioCtx();
  let decoded: AudioBuffer;
  try {
    decoded = await tempCtx.decodeAudioData(arrayBuf);
  } finally {
    await tempCtx.close().catch(() => {});
  }

  const totalSamples = Math.max(1, Math.round(durationSec * sampleRate));
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  const offline = new OfflineCtx(2, totalSamples, sampleRate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.loop = true;

  const gain = offline.createGain();
  const safeVol = Math.max(0.05, Math.min(1, volume));
  gain.gain.setValueAtTime(0, 0);
  gain.gain.linearRampToValueAtTime(safeVol, Math.min(durationSec * 0.25, 0.6));
  if (durationSec > 1.4) {
    gain.gain.setValueAtTime(safeVol, Math.max(0, durationSec - 1.0));
    gain.gain.linearRampToValueAtTime(0, durationSec);
  }

  src.connect(gain);
  gain.connect(offline.destination);
  src.start(0);
  src.stop(durationSec);

  const rendered = await offline.startRendering();
  const left = rendered.getChannelData(0);
  const right = rendered.numberOfChannels > 1 ? rendered.getChannelData(1) : left;
  return { left, right };
}

async function canvasToBlobAsync(
  canvas: HTMLCanvasElement,
  mime: 'image/png' | 'image/jpeg',
  quality?: number
): Promise<Blob> {
  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Không tạo được dữ liệu khung hình từ Canvas.'))),
      mime,
      quality
    );
  });
}

async function exportViaWebCodecs(
  template: Gallery3DTemplateDefinition,
  config: Gallery3DConfig,
  engine: IGalleryRenderEngine,
  audioBlob: Blob | null,
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  onProgress: (p: Gallery3DExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob | null> {
  const videoCfg = await probeVideoEncoderConfig(width, height, fps, bitrate);
  if (!videoCfg) return null;

  const hasAudio = Boolean(audioBlob);
  const audioCfg = hasAudio ? await probeAudioEncoderConfig(160_000) : null;
  const includeAudio = Boolean(hasAudio && audioCfg);

  const durationSec = Math.max(6, Math.min(60, config.totalDurationSec));
  const totalFrames = Math.max(1, Math.round(durationSec * videoCfg.fps));

  const opfsInfo = checkOpfsWritableSupport();
  let opfsTarget: OpfsExportWriteTarget | null = null;
  let opfsFileName: string | null = null;

  let muxerTarget: ConstructorParameters<typeof Mp4StreamMuxer>[2] = { kind: 'buffer' };
  if (opfsInfo.available) {
    try {
      const created = await createOpfsExportTarget(`g3d_${template.code}`);
      opfsTarget = created;
      opfsFileName = created.fileName;
      muxerTarget = {
        kind: 'opfs',
        writable: created.writable,
        maxVideoPackets: totalFrames + 60,
        maxAudioPackets: Math.ceil((durationSec * 48000) / 1024) + 120,
      };
    } catch {
      opfsTarget = null;
      opfsFileName = null;
      muxerTarget = { kind: 'buffer' };
    }
  }

  const muxer = new Mp4StreamMuxer(videoCfg.fps, includeAudio, muxerTarget);
  let videoEncoder: ManagedVideoEncoder | null = null;
  let audioEncoder: ManagedAudioEncoder | null = null;

  const engineCanvas = engine.domElement;
  if (!engineCanvas) return null;

  try {
    await muxer.start();
    videoEncoder = new ManagedVideoEncoder(
      videoCfg,
      (chunk, meta) => muxer.enqueueVideoChunk(chunk, meta),
      4
    );

    if (includeAudio && audioCfg && audioBlob) {
      audioEncoder = new ManagedAudioEncoder(
        audioCfg,
        (chunk, meta) => muxer.enqueueAudioChunk(chunk, meta),
        8
      );
      onProgress({
        stage: 'preparing',
        percent: 8,
        currentFrame: 0,
        totalFrames,
        message: 'Đang chuẩn bị nhạc nền...',
      });

      const pcm = await decodeAndPrepareAudioPcm(
        audioBlob,
        durationSec,
        audioCfg.sampleRate
      );
      const chunkSamples = 1024;
      for (let offset = 0; offset < pcm.left.length; offset += chunkSamples) {
        if (signal?.aborted) throw new Error('Đã hủy xuất video.');
        const count = Math.min(chunkSamples, pcm.left.length - offset);
        const planar = new Float32Array(count * 2);
        planar.set(pcm.left.subarray(offset, offset + count), 0);
        planar.set(pcm.right.subarray(offset, offset + count), count);

        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: audioCfg.sampleRate,
          numberOfFrames: count,
          numberOfChannels: 2,
          timestamp: Math.round((offset / audioCfg.sampleRate) * 1_000_000),
          data: planar,
        });
        await audioEncoder.waitForQueueCapacity(() => Boolean(signal?.aborted));
        audioEncoder.encode(audioData);
        audioData.close();
      }
      await audioEncoder.flush();
    }

    const frameDurationUs = Math.round(1_000_000 / videoCfg.fps);
    const keyInterval = Math.max(15, videoCfg.fps * 2);

    for (let i = 0; i < totalFrames; i += 1) {
      if (signal?.aborted) throw new Error('Đã hủy xuất video.');
      const timeSec = i / videoCfg.fps;

      await engine.prepareFrameForExport(timeSec);
      engine.renderAtTime(timeSec, false);

      const frame = new VideoFrame(engineCanvas, {
        timestamp: Math.round(timeSec * 1_000_000),
        duration: frameDurationUs,
      });

      try {
        await videoEncoder.waitForQueueCapacity(() => Boolean(signal?.aborted));
        videoEncoder.encode(frame, i % keyInterval === 0);
      } finally {
        frame.close();
      }

      if (i % 5 === 0 || i === totalFrames - 1) {
        const pct = Math.min(90, Math.round(12 + ((i + 1) / totalFrames) * 78));
        onProgress({
          stage: 'rendering',
          percent: pct,
          currentFrame: i + 1,
          totalFrames,
          message: `Đang kết xuất khung hình ${i + 1}/${totalFrames} (${width}×${height})...`,
        });
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    onProgress({
      stage: 'muxing',
      percent: 94,
      currentFrame: totalFrames,
      totalFrames,
      message: 'Đang đóng gói tệp MP4...',
    });

    await videoEncoder.flush();
    const memBuffer = await muxer.finalize();

    if (opfsTarget && opfsFileName) {
      const diskFile = await readOpfsExportFile(opfsFileName);
      const copyBuf = await diskFile.arrayBuffer();
      await deleteOpfsExportFile(opfsFileName).catch(() => {});
      return new Blob([copyBuf], { type: 'video/mp4' });
    }

    if (memBuffer) {
      return new Blob([memBuffer], { type: 'video/mp4' });
    }
    return null;
  } catch (err) {
    await muxer.cancel().catch(() => {});
    if (opfsTarget) {
      await opfsTarget.abortAndDelete().catch(() => {});
    }
    throw err;
  } finally {
    videoEncoder?.close();
    audioEncoder?.close();
  }
}

async function exportViaFFmpegMp4Fallback(
  config: Gallery3DConfig,
  engine: IGalleryRenderEngine,
  audioBlob: Blob | null,
  fps: number,
  onProgress: (p: Gallery3DExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  return acquireFFmpegJobLock('export', async () => {
    const ffmpeg = await getFFmpegInstance();
    const durationSec = Math.max(6, Math.min(60, config.totalDurationSec));
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const engineCanvas = engine.domElement;
    if (!engineCanvas) {
      throw new Error('Không tìm thấy canvas WebGL để xuất video.');
    }

    const writtenFiles: string[] = [];
    const jobTag = `g3d_${Date.now().toString(36)}`;
    const outFile = `${jobTag}_out.mp4`;
    let audioVfsName: string | null = null;

    try {
      for (let i = 0; i < totalFrames; i += 1) {
        if (signal?.aborted) throw new Error('Đã hủy xuất video.');
        const timeSec = i / fps;
        await engine.prepareFrameForExport(timeSec);
        engine.renderAtTime(timeSec, false);

        const blob = await canvasToBlobAsync(engineCanvas, 'image/jpeg', 0.98);
        const buf = new Uint8Array(await blob.arrayBuffer());
        const fName = `${jobTag}_f_${String(i).padStart(5, '0')}.jpg`;
        await ffmpeg.writeFile(fName, buf);
        writtenFiles.push(fName);

        if (i % 4 === 0 || i === totalFrames - 1) {
          onProgress({
            stage: 'rendering',
            percent: Math.min(70, Math.round(10 + ((i + 1) / totalFrames) * 60)),
            currentFrame: i + 1,
            totalFrames,
            message: `Đang chuẩn bị khung hình ${i + 1}/${totalFrames}...`,
          });
        }
      }

      const args: string[] = ['-y', '-framerate', String(fps), '-i', `${jobTag}_f_%05d.jpg`];

      if (audioBlob) {
        audioVfsName = `${jobTag}_bgm.bin`;
        await ffmpeg.writeFile(audioVfsName, new Uint8Array(await audioBlob.arrayBuffer()));
        writtenFiles.push(audioVfsName);
        args.push('-stream_loop', '-1', '-i', audioVfsName);
      }

      args.push(
        '-t',
        durationSec.toFixed(2),
        '-c:v',
        'libx264',
        '-preset',
        'veryfast',
        '-crf',
        '16',
        '-pix_fmt',
        'yuv420p',
        '-r',
        String(fps)
      );

      if (audioVfsName) {
        args.push('-c:a', 'aac', '-b:a', '128k', '-ar', '44100', '-shortest');
      }

      args.push('-movflags', '+faststart', outFile);
      writtenFiles.push(outFile);

      onProgress({
        stage: 'encoding',
        percent: 82,
        currentFrame: totalFrames,
        totalFrames,
        message: 'Đang mã hóa video MP4 bằng FFmpeg...',
      });

      const exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg trả về mã lỗi ${exitCode} khi xuất MP4.`);
      }

      const rawOut = (await ffmpeg.readFile(outFile)) as Uint8Array;
      const copyOut = new Uint8Array(rawOut.byteLength);
      copyOut.set(rawOut);
      return new Blob([copyOut], { type: 'video/mp4' });
    } finally {
      for (const f of writtenFiles) {
        await ffmpeg.deleteFile(f).catch(() => {});
      }
      terminateFFmpegInstance();
    }
  });
}

async function exportPngSequenceZip(
  template: Gallery3DTemplateDefinition,
  config: Gallery3DConfig,
  engine: IGalleryRenderEngine,
  width: number,
  height: number,
  fps: number,
  onProgress: (p: Gallery3DExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  const durationSec = Math.max(6, Math.min(60, config.totalDurationSec));
  const totalFrames = Math.max(1, Math.round(durationSec * fps));
  const engineCanvas = engine.domElement;
  if (!engineCanvas) {
    throw new Error('Không tìm thấy canvas để kết xuất PNG Sequence.');
  }

  const entries: ZipStoreEntryInput[] = [];
  for (let i = 0; i < totalFrames; i += 1) {
    if (signal?.aborted) throw new Error('Đã hủy xuất PNG Sequence.');
    const timeSec = i / fps;
    await engine.prepareFrameForExport(timeSec);
    engine.renderAtTime(timeSec, false);

    const pngBlob = await canvasToBlobAsync(engineCanvas, 'image/png');
    entries.push({
      filename: `frame_${String(i + 1).padStart(5, '0')}.png`,
      blob: pngBlob,
    });

    if (i % 4 === 0 || i === totalFrames - 1) {
      onProgress({
        stage: 'rendering',
        percent: Math.min(88, Math.round(8 + ((i + 1) / totalFrames) * 80)),
        currentFrame: i + 1,
        totalFrames,
        message: `Đang kết xuất frame RGBA ${i + 1}/${totalFrames} (${width}×${height})...`,
      });
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  const ratioInfo = formatAspectRatioInfo(width, height);
  const manifest = {
    templateCode: template.code,
    templateName: template.name,
    width,
    height,
    aspectRatio: ratioInfo.simplifiedText,
    layoutGroup: ratioInfo.layoutGroup,
    fps,
    totalFrames,
    durationSec,
    backgroundMode: config.backgroundMode,
    transparent: config.backgroundMode === 'transparent',
    overlayZoneMode: config.overlayZoneMode,
  };
  entries.push({
    filename: 'sequence_manifest.json',
    blob: new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }),
  });

  onProgress({
    stage: 'muxing',
    percent: 94,
    currentFrame: totalFrames,
    totalFrames,
    message: `Đang đóng gói ${totalFrames} frame PNG RGBA vào tệp .zip...`,
  });

  const zipResult = await buildZipStoreArchive(entries);
  return zipResult.blob;
}

async function exportWebmAlpha(
  config: Gallery3DConfig,
  engine: IGalleryRenderEngine,
  audioBlob: Blob | null,
  width: number,
  height: number,
  fps: number,
  caps: GalleryAlphaExportCapabilities,
  onProgress: (p: Gallery3DExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  if (!caps.webmAlphaSupported || !caps.encoderName) {
    throw new Error(caps.detail);
  }
  const encoderName = caps.encoderName;

  return acquireFFmpegJobLock('export', async () => {
    const ffmpeg = await getFFmpegInstance();
    const durationSec = Math.max(6, Math.min(60, config.totalDurationSec));
    const totalFrames = Math.max(1, Math.round(durationSec * fps));
    const engineCanvas = engine.domElement;
    if (!engineCanvas) {
      throw new Error('Không tìm thấy canvas để kết xuất WebM Alpha.');
    }

    const writtenFiles: string[] = [];
    const jobTag = `g3d_alpha_${Date.now().toString(36)}`;
    const outFile = `${jobTag}_out.webm`;
    let audioVfsName: string | null = null;

    try {
      for (let i = 0; i < totalFrames; i += 1) {
        if (signal?.aborted) throw new Error('Đã hủy xuất WebM Alpha.');
        const timeSec = i / fps;
        await engine.prepareFrameForExport(timeSec);
        engine.renderAtTime(timeSec, false);

        const pngBlob = await canvasToBlobAsync(engineCanvas, 'image/png');
        const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
        const fName = `${jobTag}_f_${String(i).padStart(5, '0')}.png`;
        await ffmpeg.writeFile(fName, pngBytes);
        writtenFiles.push(fName);

        if (i % 4 === 0 || i === totalFrames - 1) {
          onProgress({
            stage: 'rendering',
            percent: Math.min(68, Math.round(8 + ((i + 1) / totalFrames) * 60)),
            currentFrame: i + 1,
            totalFrames,
            message: `Đang kết xuất frame PNG Alpha ${i + 1}/${totalFrames} (${width}×${height})...`,
          });
        }
      }

      const args: string[] = ['-y', '-framerate', String(fps), '-i', `${jobTag}_f_%05d.png`];
      if (audioBlob && caps.audioEncoder) {
        audioVfsName = `${jobTag}_bgm.bin`;
        await ffmpeg.writeFile(audioVfsName, new Uint8Array(await audioBlob.arrayBuffer()));
        writtenFiles.push(audioVfsName);
        args.push('-stream_loop', '-1', '-i', audioVfsName);
      }

      const bitrateMbps = Math.max(
        3,
        Math.min(12, Math.round(((width * height) / (1920 * 1080)) * 6))
      );

      args.push(
        '-t',
        durationSec.toFixed(2),
        '-c:v',
        encoderName,
        '-pix_fmt',
        'yuva420p',
        '-auto-alt-ref',
        '0',
        '-b:v',
        `${bitrateMbps}M`
      );

      if (audioVfsName && caps.audioEncoder) {
        args.push('-c:a', caps.audioEncoder, '-b:a', '128k', '-shortest');
      }

      args.push(outFile);
      writtenFiles.push(outFile);

      onProgress({
        stage: 'encoding',
        percent: 78,
        currentFrame: totalFrames,
        totalFrames,
        message: `Đang mã hóa WebM Alpha (${caps.encoderName} · yuva420p)...`,
      });

      const exitCode = await ffmpeg.exec(args);
      if (exitCode !== 0) {
        throw new Error(`FFmpeg trả về mã lỗi ${exitCode} khi xuất WebM Alpha.`);
      }

      const rawOut = (await ffmpeg.readFile(outFile)) as Uint8Array;
      const copyOut = new Uint8Array(rawOut.byteLength);
      copyOut.set(rawOut);
      return new Blob([copyOut], { type: 'video/webm' });
    } finally {
      for (const f of writtenFiles) {
        await ffmpeg.deleteFile(f).catch(() => {});
      }
      terminateFFmpegInstance();
    }
  });
}

export async function exportGallery3DVideo(options: {
  template: Gallery3DTemplateDefinition;
  photos: Gallery3DUploadedPhoto[];
  config: Gallery3DConfig;
  audioBlob: Blob | null;
  resolution: '720p' | '1080p';
  format?: Gallery3DExportFormat;
  onProgress: (progress: Gallery3DExportProgress) => void;
  signal?: AbortSignal;
}): Promise<Gallery3DExportResult> {
  const {
    template,
    photos,
    config,
    audioBlob,
    resolution,
    format = config.backgroundMode === 'transparent' ? 'png_sequence' : 'mp4',
    onProgress,
    signal,
  } = options;

  if (photos.length === 0) {
    throw new Error('Vui lòng tải lên ít nhất 1 ảnh trước khi xuất video.');
  }

  const isTransparent = config.backgroundMode === 'transparent';
  if (isTransparent && format === 'mp4') {
    throw new Error(
      'Định dạng MP4 (H.264) không hỗ trợ kênh nền trong suốt (Alpha). Hãy chọn PNG Sequence (.zip RGBA) hoặc WebM Alpha.'
    );
  }

  const resolvedDims = resolveConfiguredDimensions(config, resolution);
  const validation = validateCanvasResolution(resolvedDims.width, resolvedDims.height, format);
  if (!validation.valid) {
    throw new Error(validation.blockingError || 'Kích thước canvas không hợp lệ.');
  }

  const exportWidth =
    format === 'mp4' ? validation.recommendedEvenWidth : resolvedDims.width;
  const exportHeight =
    format === 'mp4' ? validation.recommendedEvenHeight : resolvedDims.height;

  const durationSec = Math.max(6, Math.min(60, config.totalDurationSec));
  const requestedFps = 30;
  const bitrate = computeAdaptiveVideoBitrate(exportWidth, exportHeight, resolution);

  onProgress({
    stage: 'preparing',
    percent: 4,
    currentFrame: 0,
    totalFrames: Math.round(durationSec * requestedFps),
    message: `Đang dựng cảnh thích ứng ${exportWidth}×${exportHeight} (${formatAspectRatioInfo(exportWidth, exportHeight).simplifiedText})...`,
  });

  const engine = createGalleryRenderEngine(template.id);
  try {
    const prepared = await engine.prepare(
      template.id,
      photos,
      config,
      exportWidth,
      exportHeight,
      {
        highResTextures: resolution === '1080p' || Math.max(exportWidth, exportHeight) >= 1400,
        pixelRatioOverride: 1,
        forExport: true,
      }
    );

    if (!prepared) {
      throw new Error('Không thể khởi tạo WebGL 3D để kết xuất khung hình.');
    }

    if (format === 'png_sequence') {
      const zipBlob = await exportPngSequenceZip(
        template,
        config,
        engine,
        exportWidth,
        exportHeight,
        requestedFps,
        onProgress,
        signal
      );
      onProgress({
        stage: 'done',
        percent: 100,
        currentFrame: Math.round(durationSec * requestedFps),
        totalFrames: Math.round(durationSec * requestedFps),
        message: 'Đã hoàn tất xuất chuỗi ảnh PNG RGBA (.zip)!',
      });
      return {
        blob: zipBlob,
        fileName: buildSafeFileName(template, exportWidth, exportHeight, 'png_sequence', isTransparent),
        width: exportWidth,
        height: exportHeight,
        durationSec,
        fps: requestedFps,
        format: 'png_sequence',
        transparent: isTransparent,
        pipelineUsed: 'png_zip',
      };
    }

    if (format === 'webm_alpha') {
      const caps = await probeGalleryAlphaExportCapabilities(true);
      const webmBlob = await exportWebmAlpha(
        config,
        engine,
        audioBlob,
        exportWidth,
        exportHeight,
        requestedFps,
        caps,
        onProgress,
        signal
      );
      onProgress({
        stage: 'done',
        percent: 100,
        currentFrame: Math.round(durationSec * requestedFps),
        totalFrames: Math.round(durationSec * requestedFps),
        message: 'Đã hoàn tất xuất WebM Alpha kênh trong suốt!',
      });
      return {
        blob: webmBlob,
        fileName: buildSafeFileName(template, exportWidth, exportHeight, 'webm_alpha', isTransparent),
        width: exportWidth,
        height: exportHeight,
        durationSec,
        fps: requestedFps,
        format: 'webm_alpha',
        transparent: isTransparent,
        pipelineUsed: 'ffmpeg',
      };
    }

    // Standard MP4 H.264 export (WebCodecs first, FFmpeg fallback)
    const fpsRes = await probeBestSupportedExportFps(
      exportWidth,
      exportHeight,
      requestedFps,
      bitrate
    );
    const targetFps = Math.max(30, fpsRes.negotiatedFps);

    const webCodecsBlob = await exportViaWebCodecs(
      template,
      config,
      engine,
      audioBlob,
      exportWidth,
      exportHeight,
      targetFps,
      bitrate,
      onProgress,
      signal
    ).catch((err) => {
      if (signal?.aborted) throw err;
      return null;
    });

    if (webCodecsBlob && webCodecsBlob.size > 512) {
      onProgress({
        stage: 'done',
        percent: 100,
        currentFrame: Math.round(durationSec * targetFps),
        totalFrames: Math.round(durationSec * targetFps),
        message: 'Đã hoàn tất xuất MP4 chuẩn.',
      });
      return {
        blob: webCodecsBlob,
        fileName: buildSafeFileName(template, exportWidth, exportHeight, 'mp4', false),
        width: exportWidth,
        height: exportHeight,
        durationSec,
        fps: targetFps,
        format: 'mp4',
        transparent: false,
        pipelineUsed: 'webcodecs',
      };
    }

    const ffmpegBlob = await exportViaFFmpegMp4Fallback(
      config,
      engine,
      audioBlob,
      30,
      onProgress,
      signal
    );

    onProgress({
      stage: 'done',
      percent: 100,
      currentFrame: Math.round(durationSec * 30),
      totalFrames: Math.round(durationSec * 30),
      message: 'Đã hoàn tất xuất MP4 qua FFmpeg.',
    });

    return {
      blob: ffmpegBlob,
      fileName: buildSafeFileName(template, exportWidth, exportHeight, 'mp4', false),
      width: exportWidth,
      height: exportHeight,
      durationSec,
      fps: 30,
      format: 'mp4',
      transparent: false,
      pipelineUsed: 'ffmpeg',
    };
  } finally {
    engine.dispose();
  }
}
