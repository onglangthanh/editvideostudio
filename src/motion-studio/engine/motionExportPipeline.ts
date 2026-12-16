import {
  ManagedAudioEncoder,
  ManagedVideoEncoder,
  probeAudioEncoderConfig,
  probeBestSupportedExportFps,
  probeVideoEncoderConfig,
} from '../../render-engine/mediaEncoder';
import { Mp4StreamMuxer } from '../../render-engine/mp4Muxer';
import {
  checkOpfsWritableSupport,
  createOpfsExportTarget,
  deleteOpfsExportFile,
  OpfsExportWriteTarget,
  readOpfsExportFile,
} from '../../render-engine/opfsStorage';
import { acquireFFmpegJobLock } from '../../transitions/ffmpegTransitionPreview';
import { getFFmpegInstance, terminateFFmpegInstance } from '../../video-engine/ffmpegClient';
import { LoadedMotionAssets, loadMotionAssetsForRender } from '../motionAssetAdapter';
import {
  MOTION_ASPECT_SPECS,
  MotionExportProgress,
  MotionTemplateDefinition,
  MotionUserInputs,
} from '../types';
import { MotionCompositionRenderer } from './motionCompositionRenderer';

export interface MotionExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  durationSec: number;
  pipelineUsed: 'webcodecs' | 'ffmpeg';
}

function buildSafeFileName(template: MotionTemplateDefinition, ratio: string): string {
  const slug = template.name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const ratioTag = ratio.replace(':', 'x');
  return `motion_${template.code.toLowerCase()}_${slug || 'video'}_${ratioTag}.mp4`;
}

async function decodeAndPrepareAudioPcm(
  audioBlob: Blob,
  durationSec: number,
  sampleRate: number,
  volume: number,
  fadeInSec: number,
  fadeOutSec: number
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
  gain.gain.setValueAtTime(fadeInSec > 0.05 ? 0 : safeVol, 0);
  if (fadeInSec > 0.05) {
    gain.gain.linearRampToValueAtTime(safeVol, Math.min(durationSec * 0.4, fadeInSec));
  }
  if (fadeOutSec > 0.05 && durationSec > fadeOutSec + 0.2) {
    gain.gain.setValueAtTime(safeVol, Math.max(0, durationSec - fadeOutSec));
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

async function exportViaWebCodecs(
  template: MotionTemplateDefinition,
  inputs: MotionUserInputs,
  assets: LoadedMotionAssets,
  renderer: MotionCompositionRenderer,
  width: number,
  height: number,
  fps: number,
  bitrate: number,
  onProgress: (p: MotionExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob | null> {
  const videoCfg = await probeVideoEncoderConfig(width, height, fps, bitrate);
  if (!videoCfg) return null;

  const hasAudioBlob = Boolean(assets.audioBlob && inputs.useAudio);
  const audioCfg = hasAudioBlob ? await probeAudioEncoderConfig(160_000) : null;
  const includeAudio = Boolean(hasAudioBlob && audioCfg);

  const totalFrames = Math.max(1, Math.round(template.durationSec * videoCfg.fps));
  const opfsInfo = checkOpfsWritableSupport();
  let opfsTarget: OpfsExportWriteTarget | null = null;
  let opfsFileName: string | null = null;

  let muxerTarget: ConstructorParameters<typeof Mp4StreamMuxer>[2] = { kind: 'buffer' };
  if (opfsInfo.available) {
    try {
      const created = await createOpfsExportTarget(`motion_${template.code}`);
      opfsTarget = created;
      opfsFileName = created.fileName;
      muxerTarget = {
        kind: 'opfs',
        writable: created.writable,
        maxVideoPackets: totalFrames + 60,
        maxAudioPackets: Math.ceil((template.durationSec * 48000) / 1024) + 120,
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

  const workCanvas = document.createElement('canvas');
  workCanvas.width = width;
  workCanvas.height = height;

  try {
    await muxer.start();
    videoEncoder = new ManagedVideoEncoder(
      videoCfg,
      (chunk, meta) => muxer.enqueueVideoChunk(chunk, meta),
      4
    );

    if (includeAudio && audioCfg && assets.audioBlob) {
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
        assets.audioBlob,
        template.durationSec,
        audioCfg.sampleRate,
        template.audio.volume,
        template.audio.fadeInSec,
        template.audio.fadeOutSec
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

      renderer.renderFrame(workCanvas, timeSec);
      const timestampUs = Math.round(timeSec * 1_000_000);
      const frame = new VideoFrame(workCanvas, {
        timestamp: timestampUs,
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
          message: `Đang kết xuất khung hình ${i + 1}/${totalFrames}...`,
        });
        // Yield cleanly to keep mobile UI responsive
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
    workCanvas.width = 1;
    workCanvas.height = 1;
  }
}

async function exportViaFFmpegFallback(
  template: MotionTemplateDefinition,
  inputs: MotionUserInputs,
  assets: LoadedMotionAssets,
  renderer: MotionCompositionRenderer,
  width: number,
  height: number,
  fps: number,
  onProgress: (p: MotionExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  return acquireFFmpegJobLock('export', async () => {
    const ffmpeg = await getFFmpegInstance();
    const totalFrames = Math.max(1, Math.round(template.durationSec * fps));
    const workCanvas = document.createElement('canvas');
    workCanvas.width = width;
    workCanvas.height = height;

    const writtenFiles: string[] = [];
    const jobTag = `mot_${Date.now().toString(36)}`;
    const outFile = `${jobTag}_out.mp4`;
    let audioVfsName: string | null = null;

    try {
      for (let i = 0; i < totalFrames; i += 1) {
        if (signal?.aborted) throw new Error('Đã hủy xuất video.');
        const timeSec = i / fps;
        renderer.renderFrame(workCanvas, timeSec);
        const blob = await new Promise<Blob>((resolve, reject) => {
          workCanvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Không tạo được dữ liệu ảnh khung hình.'))),
            'image/jpeg',
            0.9
          );
        });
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

      const args: string[] = [
        '-y',
        '-framerate',
        String(fps),
        '-i',
        `${jobTag}_f_%05d.jpg`,
      ];

      if (assets.audioBlob && inputs.useAudio) {
        audioVfsName = `${jobTag}_bgm.bin`;
        await ffmpeg.writeFile(audioVfsName, new Uint8Array(await assets.audioBlob.arrayBuffer()));
        writtenFiles.push(audioVfsName);
        args.push('-stream_loop', '-1', '-i', audioVfsName);
      }

      args.push(
        '-t',
        template.durationSec.toFixed(2),
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        String(template.exportConfig.crf || 22),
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
        message: 'Đang nén video MP4 bằng FFmpeg...',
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
      workCanvas.width = 1;
      workCanvas.height = 1;
      for (const f of writtenFiles) {
        await ffmpeg.deleteFile(f).catch(() => {});
      }
      // Free WASM memory after fallback job to stay friendly on mobile devices
      terminateFFmpegInstance();
    }
  });
}

export async function exportMotionStudioVideo(options: {
  template: MotionTemplateDefinition;
  inputs: MotionUserInputs;
  resolution?: '720p' | '1080p';
  onProgress: (progress: MotionExportProgress) => void;
  signal?: AbortSignal;
}): Promise<MotionExportResult> {
  const { template, inputs, onProgress, signal } = options;

  if (template.status !== 'active' || !template.enabled) {
    throw new Error('Mẫu này chưa được Admin phát hành để xuất video.');
  }

  if (inputs.photos.length < template.photoSlots.minCount) {
    throw new Error(
      `Mẫu "${template.name}" yêu cầu tối thiểu ${template.photoSlots.minCount} ảnh.`
    );
  }

  const resPreset = options.resolution || template.exportConfig.defaultResolution || '1080p';
  const spec = MOTION_ASPECT_SPECS[inputs.aspectRatio] || MOTION_ASPECT_SPECS['9:16'];
  const dims = resPreset === '720p' ? spec.res720 : spec.res1080;
  const bitrate = Math.round((template.exportConfig.maxBitrateMbps || 8) * 1_000_000);

  onProgress({
    stage: 'preparing',
    percent: 4,
    currentFrame: 0,
    totalFrames: Math.round(template.durationSec * template.fps),
    message: 'Đang nạp ảnh & dựng bộ kết xuất...',
  });

  const assets = await loadMotionAssetsForRender(inputs, {
    maxPhotoSidePx: resPreset === '720p' ? 1280 : 1920,
    fallbackPhotoCount: 0,
    accentColor: template.sceneConfig.background.accentColor,
  });

  const renderer = new MotionCompositionRenderer();
  try {
    if (assets.photos.length === 0) {
      throw new Error('Không đọc được ảnh đầu vào. Vui lòng chọn lại ảnh JPG/PNG.');
    }

    await renderer.prepare(template, inputs, assets, dims.width, dims.height);

    const fpsRes = await probeBestSupportedExportFps(
      dims.width,
      dims.height,
      template.fps,
      bitrate
    );
    const targetFps = fpsRes.negotiatedFps;

    const webCodecsBlob = await exportViaWebCodecs(
      template,
      inputs,
      assets,
      renderer,
      dims.width,
      dims.height,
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
        currentFrame: Math.round(template.durationSec * targetFps),
        totalFrames: Math.round(template.durationSec * targetFps),
        message: 'Hoàn tất xuất video MP4.',
      });
      return {
        blob: webCodecsBlob,
        fileName: buildSafeFileName(template, inputs.aspectRatio),
        width: dims.width,
        height: dims.height,
        durationSec: template.durationSec,
        pipelineUsed: 'webcodecs',
      };
    }

    const ffmpegBlob = await exportViaFFmpegFallback(
      template,
      inputs,
      assets,
      renderer,
      dims.width,
      dims.height,
      Math.min(targetFps, 30),
      onProgress,
      signal
    );

    onProgress({
      stage: 'done',
      percent: 100,
      currentFrame: Math.round(template.durationSec * Math.min(targetFps, 30)),
      totalFrames: Math.round(template.durationSec * Math.min(targetFps, 30)),
      message: 'Hoàn tất xuất video MP4.',
    });

    return {
      blob: ffmpegBlob,
      fileName: buildSafeFileName(template, inputs.aspectRatio),
      width: dims.width,
      height: dims.height,
      durationSec: template.durationSec,
      pipelineUsed: 'ffmpeg',
    };
  } finally {
    renderer.dispose();
    assets.dispose();
  }
}
