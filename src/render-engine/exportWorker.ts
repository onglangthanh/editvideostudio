/// <reference lib="webworker" />

import { SlowMotionMode } from '../types/studio';
import { hydrateWorkerMotionTitleImages } from '../motion-title-studio/engine/motionTitleRenderer';
import { FrameRenderer } from './frameRenderer';
import {
  BoundedMediaPool,
  SequentialVideoSegmentReader,
  StreamingAudioTrackMixer,
  verifyMediaSourcesSequential,
  WebCodecsUnsupportedSourceError,
} from './mediaDecoder';
import {
  ManagedAudioEncoder,
  ManagedVideoEncoder,
  probeAudioEncoderConfig,
  probeVideoEncoderConfig,
} from './mediaEncoder';
import { Mp4StreamMuxer } from './mp4Muxer';
import {
  checkAvailableStorageBytes,
  checkOpfsWritableSupport,
  createOpfsExportTarget,
  OpfsExportWriteTarget,
} from './opfsStorage';
import {
  ExportErrorCode,
  ExportResolutionPreset,
  PlannedVideoOverlayLayer,
  PlannedVideoSegment,
  WorkerInboundMessage,
  WorkerOutboundMessage,
  WorkerStartMessage,
} from './types';

let isCancelled = false;

function post(msg: WorkerOutboundMessage, transfer?: Transferable[]): void {
  if (transfer && transfer.length > 0) {
    self.postMessage(msg, transfer);
  } else {
    self.postMessage(msg);
  }
}

function getRecommendedLowerResolution(
  current: ExportResolutionPreset
): ExportResolutionPreset | undefined {
  if (current === '4k') return '1080p';
  if (current === '1080p') return '720p';
  return undefined;
}

function classifyWorkerError(
  err: unknown,
  currentRes: ExportResolutionPreset
): {
  code: ExportErrorCode;
  message: string;
  recommendedResolution?: ExportResolutionPreset;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('quota') || lower.includes('storage') || lower.includes('disk')) {
    return {
      code: 'INSUFFICIENT_STORAGE',
      message: `Không đủ dung lượng trống trên trình duyệt/thiết bị để lưu tệp video ${currentRes}. Hãy giải phóng bộ nhớ hoặc thử xuất ở độ phân giải thấp hơn.`,
      recommendedResolution: getRecommendedLowerResolution(currentRes),
    };
  }
  if (
    lower.includes('out of memory') ||
    lower.includes('allocation failed') ||
    lower.includes('oom') ||
    lower.includes('memory')
  ) {
    return {
      code: 'WASM_MEMORY_FAILED',
      message: `Thiết bị thiếu bộ nhớ RAM khi xử lý ${currentRes}. Hãy đóng bớt tab khác hoặc chọn độ phân giải thấp hơn.`,
      recommendedResolution: getRecommendedLowerResolution(currentRes),
    };
  }
  if (lower.includes('videoencoder') || lower.includes('encode')) {
    return {
      code: 'ENCODER_ERROR',
      message: `Lỗi bộ mã hóa video khi xuất ${currentRes}: ${raw}`,
      recommendedResolution: getRecommendedLowerResolution(currentRes),
    };
  }
  if (lower.includes('videodecoder') || lower.includes('decode')) {
    return {
      code: 'DECODER_ERROR',
      message: `Lỗi giải mã tệp nguồn: ${raw}`,
      recommendedResolution: getRecommendedLowerResolution(currentRes),
    };
  }
  return {
    code: 'UNKNOWN_ERROR',
    message: raw || 'Lỗi không xác định trong quá trình xuất video.',
    recommendedResolution: getRecommendedLowerResolution(currentRes),
  };
}

async function runWebCodecsExport(payload: WorkerStartMessage): Promise<void> {
  const { plan, mediaSources, jobId } = payload;
  const targetRes = plan.targetResolution;
  const initStartAt = performance.now();

  post({
    type: 'stage',
    stageLabel: `Đang kiểm tra bộ mã hóa ${targetRes.toUpperCase()}...`,
    percent: 8,
  });

  // 1. Probe VideoEncoder at EXACT target resolution (NO silent downgrade!)
  const videoConfig = await probeVideoEncoderConfig(
    plan.width,
    plan.height,
    plan.fps,
    plan.videoBitrate
  );

  if (!videoConfig) {
    post({
      type: 'fallback_needed',
      reason: `Thiết bị không hỗ trợ mã hóa H.264 ${plan.width}×${plan.height} qua WebCodecs.`,
    });
    return;
  }

  // 2. Probe AudioEncoder if timeline has audio
  const audioConfig = plan.hasAnyAudio
    ? await probeAudioEncoderConfig(plan.audioBitrate)
    : null;

  if (plan.hasAnyAudio && !audioConfig) {
    post({
      type: 'fallback_needed',
      reason: 'Trình duyệt không hỗ trợ mã hóa AAC qua WebCodecs AudioEncoder.',
    });
    return;
  }

  if (isCancelled) {
    post({ type: 'cancelled' });
    return;
  }

  // 3. Gather strictly needed video & audio media IDs
  const videoOverlayLayers: PlannedVideoOverlayLayer[] = plan.videoOverlayLayers ?? [];
  const neededVideoIds = new Set<string>();
  for (const seg of plan.videoSegments) {
    if (seg.kind === 'clip' && seg.mediaId && seg.mediaType !== 'image') {
      neededVideoIds.add(seg.mediaId);
    }
  }
  for (const vo of videoOverlayLayers) {
    neededVideoIds.add(vo.mediaId);
  }
  const neededAudioIds = new Set<string>();
  for (const seg of plan.audioSegments) {
    neededAudioIds.add(seg.mediaId);
  }

  let mediaPool: BoundedMediaPool | null = null;
  let frameRenderer: FrameRenderer | null = null;
  let videoEncoder: ManagedVideoEncoder | null = null;
  let audioEncoder: ManagedAudioEncoder | null = null;
  let muxer: Mp4StreamMuxer | null = null;
  let opfsTarget: OpfsExportWriteTarget | null = null;
  let activeReader: SequentialVideoSegmentReader | null = null;
  let activeSegmentMediaId: string | null = null;
  const activeOverlayReaders = new Map<
    string,
    { reader: SequentialVideoSegmentReader; mediaId: string; lastSrcTime: number }
  >();
  let audioMixer: StreamingAudioTrackMixer | null = null;

  try {
    // 4. Verify each USED media source sequentially (1 file at a time, immediate dispose)
    post({
      type: 'stage',
      stageLabel: 'Đang kiểm tra khả năng giải mã từng tệp nguồn...',
      percent: 10,
    });

    await verifyMediaSourcesSequential(
      mediaSources,
      neededVideoIds,
      neededAudioIds,
      () => isCancelled
    );

    if (isCancelled) {
      post({ type: 'cancelled' });
      return;
    }

    // 5. Check storage & initialize OPFS streaming output (with memory buffer fallback)
    const opfsSupport = checkOpfsWritableSupport();
    const quotaCheck = await checkAvailableStorageBytes(plan.estimatedOutputBytes);
    if (!quotaCheck.ok) {
      post({
        type: 'error',
        code: 'INSUFFICIENT_STORAGE',
        message: `Dung lượng lưu trữ khả dụng không đủ cho tệp MP4 ${targetRes.toUpperCase()} ước tính (~${Math.max(
          1,
          Math.round(plan.estimatedOutputBytes / (1024 * 1024))
        )} MB). Hãy dọn bộ nhớ trống hoặc chọn 720p/1080p.`,
        recommendedResolution: getRecommendedLowerResolution(targetRes),
      });
      return;
    }

    let useOpfs = opfsSupport.available;
    if (useOpfs) {
      try {
        opfsTarget = await createOpfsExportTarget(jobId);
        muxer = new Mp4StreamMuxer(videoConfig.fps, audioConfig !== null, {
          kind: 'opfs',
          writable: opfsTarget.writable,
          maxVideoPackets: plan.estimatedVideoPackets,
          maxAudioPackets: plan.estimatedAudioPackets,
        });
      } catch {
        await opfsTarget?.abortAndDelete();
        opfsTarget = null;
        useOpfs = false;
      }
    }

    if (!useOpfs || !muxer) {
      muxer = new Mp4StreamMuxer(videoConfig.fps, audioConfig !== null, {
        kind: 'buffer',
      });
    }

    // 6. Initialize Bounded LRU Media Pool & FrameRenderer
    const nav = self.navigator as Navigator & { deviceMemory?: number };
    const deviceRam = typeof nav?.deviceMemory === 'number' ? nav.deviceMemory : undefined;
    const is4kOrLowRam =
      targetRes === '4k' || (deviceRam !== undefined && deviceRam <= 4);
    const maxOpenInputs = is4kOrLowRam ? 2 : 3;

    mediaPool = new BoundedMediaPool(
      mediaSources,
      neededVideoIds,
      neededAudioIds,
      maxOpenInputs
    );

    if (plan.brandFonts && plan.brandFonts.length > 0 && 'fonts' in self) {
      const workerFonts = (self as unknown as { fonts?: FontFaceSet }).fonts;
      if (workerFonts) {
        for (const bf of plan.brandFonts) {
          try {
            const face = new FontFace(bf.family, bf.buffer);
            const loaded = await face.load();
            workerFonts.add(loaded);
          } catch {
            // ignore font load errors in worker
          }
        }
      }
    }

    if (plan.motionTitleImages && plan.motionTitleImages.length > 0) {
      await hydrateWorkerMotionTitleImages(plan.motionTitleImages);
    }

    frameRenderer = new FrameRenderer(
      videoConfig.width,
      videoConfig.height,
      videoConfig.fps,
      plan.hasAnyTransitions,
      plan.globalColor,
      plan.luts
    );
    await frameRenderer.initOverlays(plan.overlayLayers);

    await muxer.start();

    // Adaptive encoder queue size so 4K buffers never pile up in GPU memory
    const maxEncoderQueue =
      targetRes === '4k' ? 2 : targetRes === '1080p' ? 3 : 4;

    videoEncoder = new ManagedVideoEncoder(
      videoConfig,
      (chunk, meta) => muxer?.enqueueVideoChunk(chunk, meta),
      maxEncoderQueue
    );

    if (audioConfig) {
      audioEncoder = new ManagedAudioEncoder(
        audioConfig,
        (chunk, meta) => muxer?.enqueueAudioChunk(chunk, meta),
        8
      );
    }

    const initMs = Math.round(performance.now() - initStartAt);
    const accelLabel =
      videoConfig.accelerationMode === 'hardware-preferred'
        ? 'WebCodecs · Ưu tiên phần cứng'
        : 'WebCodecs · Bộ mã hóa phần mềm';

    const mbps = (videoConfig.bitrate / 1_000_000).toFixed(1);
    const storageTag = muxer.storageMode === 'opfs' ? 'OPFS Stream' : 'RAM Buffer';
    const activeConfigSummary = `${videoConfig.width}×${videoConfig.height} · ${videoConfig.fps}fps · ${mbps} Mbps · ${storageTag}`;

    post({
      type: 'config',
      accelerationMode: videoConfig.accelerationMode,
      accelerationLabel: accelLabel,
      activeConfigSummary,
      width: videoConfig.width,
      height: videoConfig.height,
      fps: videoConfig.fps,
      bitrate: videoConfig.bitrate,
      initMs,
    });

    // 7. Sequential Video Frame Pipeline (one source clip decoded & released at a time)
    const encodeStartAt = performance.now();
    const fps = videoConfig.fps;
    const totalFrames = Math.max(1, Math.round(plan.totalDuration * fps));
    const keyFrameInterval = fps * 2;
    const videoProgressSpan = audioConfig ? 66 : 80;

    let encodedFrames = 0;
    let nextFrameCursor = 0;

    for (let segIdx = 0; segIdx < plan.videoSegments.length; segIdx++) {
      if (isCancelled) break;
      const seg = plan.videoSegments[segIdx];
      const nextSeg =
        segIdx + 1 < plan.videoSegments.length ? plan.videoSegments[segIdx + 1] : null;

      const startFrame = nextFrameCursor;
      const endFrame =
        segIdx === plan.videoSegments.length - 1
          ? totalFrames
          : Math.min(totalFrames, Math.max(startFrame, Math.round(seg.endTime * fps)));
      nextFrameCursor = endFrame;

      if (endFrame <= startFrame) {
        if (!nextSeg || nextSeg.transitionIn === 'none' || !nextSeg.hasPrevAdjacentClip) {
          frameRenderer.clearTransitionSnapshot();
        }
        continue;
      }

      let imageBitmap: ImageBitmap | null = null;
      if (seg.kind === 'clip' && seg.mediaId) {
        const res = await mediaPool.acquire(seg.mediaId, 'video');
        activeSegmentMediaId = seg.mediaId;
        if (seg.mediaType === 'image') {
          imageBitmap = res?.imageBitmap ?? null;
        } else if (res?.videoTrack) {
          activeReader = new SequentialVideoSegmentReader(res.videoTrack, seg);
          await activeReader.init();
        }
      }

      let lastWrappedSourceTime = -1;
      const speed = Math.max(0.25, Math.min(4, seg.speed ?? 1));

      try {
        for (let frameIdx = startFrame; frameIdx < endFrame; frameIdx++) {
          if (isCancelled) break;

          muxer.checkError();
          await videoEncoder.waitForQueueCapacity(() => isCancelled);
          if (isCancelled) break;

          const timelineTime = frameIdx / fps;
          const localElapsed = Math.max(0, timelineTime - seg.startTime) * speed;
          const span = Math.max(0.1, seg.sourceSpan);
          let sourceTime = seg.loop
            ? seg.inPoint + (localElapsed % span)
            : seg.inPoint + localElapsed;
          if (!seg.loop && seg.outPoint > seg.inPoint + 0.02) {
            sourceTime = Math.min(sourceTime, Math.max(seg.inPoint, seg.outPoint - 0.002));
          }

          if (
            activeReader &&
            seg.loop &&
            lastWrappedSourceTime >= 0 &&
            sourceTime < lastWrappedSourceTime - 0.02
          ) {
            await activeReader.restartFromInPoint();
          }
          lastWrappedSourceTime = sourceTime;

          let videoSample: Awaited<ReturnType<SequentialVideoSegmentReader['getSampleAt']>> = null;
          let slowMotionBlend:
            | {
                secondarySample: Awaited<ReturnType<SequentialVideoSegmentReader['getSampleAt']>>;
                blendAlpha: number;
                mode?: SlowMotionMode;
              }
            | undefined;

          if (activeReader) {
            if (speed < 0.98) {
              const blended = await activeReader.getBlendedSamplesAt(sourceTime);
              videoSample = blended.primary;
              if (blended.secondary && blended.blendAlpha > 0.015) {
                slowMotionBlend = {
                  secondarySample: blended.secondary,
                  blendAlpha: blended.blendAlpha,
                  mode: blended.mode ?? seg.slowMotionMode,
                };
              }
            } else {
              videoSample = await activeReader.getSampleAt(sourceTime);
            }
          }

          const overlaySamples = new Map<
            string,
            Awaited<ReturnType<SequentialVideoSegmentReader['getSampleAt']>>
          >();
          for (const vo of videoOverlayLayers) {
            const isVoActive = timelineTime >= vo.startTime && timelineTime < vo.endTime;
            const existing = activeOverlayReaders.get(vo.id);
            if (!isVoActive) {
              if (existing) {
                await existing.reader.close();
                mediaPool.release(existing.mediaId);
                activeOverlayReaders.delete(vo.id);
              }
              continue;
            }

            let entry = existing;
            if (!entry) {
              const voRes = await mediaPool.acquire(vo.mediaId, 'video');
              if (voRes?.videoTrack) {
                const syntheticSeg: PlannedVideoSegment = {
                  id: `ovseg_${vo.id}`,
                  kind: 'clip',
                  mediaId: vo.mediaId,
                  mediaType: 'video',
                  startTime: vo.startTime,
                  endTime: vo.endTime,
                  duration: vo.duration,
                  inPoint: vo.inPoint,
                  outPoint: vo.inPoint + vo.sourceSpan,
                  sourceSpan: vo.sourceSpan,
                  loop: vo.loop,
                  fit: 'contain',
                  fadeIn: vo.fadeIn,
                  fadeOut: vo.fadeOut,
                  transitionIn: 'none',
                  transitionDuration: 0,
                  hasPrevAdjacentClip: false,
                };
                const reader = new SequentialVideoSegmentReader(voRes.videoTrack, syntheticSeg);
                try {
                  await reader.init();
                  entry = { reader, mediaId: vo.mediaId, lastSrcTime: -1 };
                  activeOverlayReaders.set(vo.id, entry);
                } catch (err) {
                  await reader.close();
                  mediaPool.release(vo.mediaId);
                  throw err;
                }
              } else {
                mediaPool.release(vo.mediaId);
              }
            }

            if (entry) {
              const voElapsed = Math.max(0, timelineTime - vo.startTime);
              const voSpan = Math.max(0.1, vo.sourceSpan);
              const voSrcTime = vo.loop
                ? vo.inPoint + (voElapsed % voSpan)
                : vo.inPoint + voElapsed;
              if (vo.loop && entry.lastSrcTime >= 0 && voSrcTime < entry.lastSrcTime - 0.02) {
                await entry.reader.restartFromInPoint();
              }
              entry.lastSrcTime = voSrcTime;
              overlaySamples.set(vo.id, await entry.reader.getSampleAt(voSrcTime));
            }
          }

          let frame: VideoFrame | null = null;
          try {
            frame = frameRenderer.composeVideoFrame(
              timelineTime,
              seg,
              videoSample,
              imageBitmap,
              videoOverlayLayers,
              overlaySamples,
              plan.subtitleLayers ?? [],
              slowMotionBlend,
              plan.adjustmentLayers ?? [],
              plan.animatedTextLayers ?? []
            );
            const isKeyFrame = frameIdx === 0 || frameIdx % keyFrameInterval === 0;
            videoEncoder.encode(frame, isKeyFrame);
          } finally {
            frame?.close();
          }

          if (
            frameIdx === endFrame - 1 &&
            nextSeg &&
            nextSeg.hasPrevAdjacentClip &&
            nextSeg.transitionIn !== 'none'
          ) {
            frameRenderer.captureTransitionSnapshot(seg, videoSample, imageBitmap);
          }

          encodedFrames++;

          if (
            seg.transitionIn !== 'none' &&
            timelineTime - seg.startTime >= seg.transitionDuration
          ) {
            frameRenderer.clearTransitionSnapshot();
          }

          if (encodedFrames % 8 === 0 || encodedFrames === totalFrames) {
            const ratio = encodedFrames / totalFrames;
            const pct = Math.min(
              12 + videoProgressSpan,
              Math.max(12, Math.round(12 + ratio * videoProgressSpan))
            );
            const elapsedSec = (performance.now() - encodeStartAt) / 1000;
            const totalRatio = audioConfig ? ratio * 0.82 : ratio;
            const etaSeconds =
              totalRatio > 0.03
                ? Math.max(0, Math.round((elapsedSec / totalRatio) * (1 - totalRatio)))
                : 0;

            post({
              type: 'progress',
              percent: pct,
              encodedFrames,
              totalFrames,
              etaSeconds,
              stageLabel: `Đang mã hóa ${targetRes.toUpperCase()}...`,
            });
          }

          if (encodedFrames % 24 === 0) {
            await new Promise<void>((r) => setTimeout(r, 0));
          }
        }
      } finally {
        if (activeReader) {
          await activeReader.close();
          activeReader = null;
        }
        if (activeSegmentMediaId) {
          mediaPool.release(activeSegmentMediaId);
          activeSegmentMediaId = null;
        }
      }

      if (!nextSeg || nextSeg.transitionIn === 'none' || !nextSeg.hasPrevAdjacentClip) {
        frameRenderer.clearTransitionSnapshot();
      }
    }

    // Close any remaining video overlay readers before audio pass
    for (const entry of activeOverlayReaders.values()) {
      await entry.reader.close();
      mediaPool.release(entry.mediaId);
    }
    activeOverlayReaders.clear();

    if (isCancelled) {
      await muxer.cancel();
      await opfsTarget?.abortAndDelete();
      post({ type: 'cancelled' });
      return;
    }

    post({
      type: 'stage',
      stageLabel: 'Đang hoàn tất luồng hình ảnh...',
      percent: audioConfig ? 79 : 93,
    });
    await videoEncoder.flush();
    await muxer.waitForWrites();

    // Free video-only demuxers before starting audio mixing
    mediaPool.evictVideoOnlyEntries();

    // 8. Sequential 1-Second Windowed Audio Mixing & AAC Encoding
    if (audioConfig && audioEncoder) {
      audioMixer = new StreamingAudioTrackMixer(
        plan.audioSegments,
        mediaPool,
        audioConfig.sampleRate
      );

      const sampleRate = audioConfig.sampleRate;
      const totalSamples = Math.max(1, Math.round(plan.totalDuration * sampleRate));
      const windowSamples = sampleRate;
      const chunkFrames = 4096;

      let processedSamples = 0;

      while (processedSamples < totalSamples) {
        if (isCancelled) break;

        const currentWinFrames = Math.min(windowSamples, totalSamples - processedSamples);
        const winStartSec = processedSamples / sampleRate;

        const planarWindow = await audioMixer.mixWindow(winStartSec, currentWinFrames);
        const leftFull = planarWindow.subarray(0, currentWinFrames);
        const rightFull = planarWindow.subarray(currentWinFrames, currentWinFrames * 2);

        let offset = 0;
        while (offset < currentWinFrames) {
          if (isCancelled) break;

          muxer.checkError();
          await audioEncoder.waitForQueueCapacity(() => isCancelled);
          if (isCancelled) break;

          const count = Math.min(chunkFrames, currentWinFrames - offset);
          const chunkBuffer = new Float32Array(count * 2);
          chunkBuffer.set(leftFull.subarray(offset, offset + count), 0);
          chunkBuffer.set(rightFull.subarray(offset, offset + count), count);

          const absSampleIdx = processedSamples + offset;
          const timestampUs = Math.round((absSampleIdx * 1_000_000) / sampleRate);

          let audioData: AudioData | null = null;
          try {
            audioData = new AudioData({
              format: 'f32-planar',
              sampleRate,
              numberOfFrames: count,
              numberOfChannels: 2,
              timestamp: timestampUs,
              data: chunkBuffer,
            });
            audioEncoder.encode(audioData);
          } finally {
            audioData?.close();
          }

          offset += count;
        }

        processedSamples += currentWinFrames;
        const audioRatio = processedSamples / totalSamples;
        const pct = Math.min(94, Math.max(79, Math.round(79 + audioRatio * 15)));
        post({
          type: 'progress',
          percent: pct,
          encodedFrames: totalFrames,
          totalFrames,
          etaSeconds: Math.max(1, Math.round((1 - audioRatio) * 3)),
          stageLabel: `Đang trộn & mã hóa âm thanh AAC (${pct}%)...`,
        });
      }

      await audioMixer.close();
      audioMixer = null;

      if (isCancelled) {
        await muxer.cancel();
        await opfsTarget?.abortAndDelete();
        post({ type: 'cancelled' });
        return;
      }

      await audioEncoder.flush();
      await muxer.waitForWrites();
    }

    if (isCancelled) {
      await muxer.cancel();
      await opfsTarget?.abortAndDelete();
      post({ type: 'cancelled' });
      return;
    }

    // 9. Finalize MP4 Container
    post({
      type: 'stage',
      stageLabel: 'Đang đóng gói tệp MP4 chuẩn phát nhanh...',
      percent: 96,
    });

    const mp4Buffer = await muxer.finalize();
    if (opfsTarget) {
      await opfsTarget.flushAndClose();
    }
    const encodeMs = Math.round(performance.now() - encodeStartAt);
    const totalMs = Math.round(performance.now() - initStartAt);

    const slowMotionSummary = frameRenderer.slowMotionQualityAccumulator.toSummary(
      plan.fps,
      videoConfig.fps
    );

    const telemetry = {
      engine: 'webcodecs' as const,
      accelerationMode: videoConfig.accelerationMode,
      accelerationLabel: accelLabel,
      activeConfigSummary,
      storageMode: muxer.storageMode,
      initMs,
      encodeMs,
      totalMs,
      ...(slowMotionSummary ? { slowMotionSummary } : {}),
    };

    if (muxer.storageMode === 'opfs' && opfsTarget) {
      post({
        type: 'done',
        opfsFileName: opfsTarget.fileName,
        telemetry,
      });
    } else if (mp4Buffer) {
      post(
        {
          type: 'done',
          mp4Buffer,
          telemetry,
        },
        [mp4Buffer]
      );
    } else {
      throw new Error('Không tìm thấy dữ liệu MP4 đầu ra sau khi đóng gói.');
    }
  } catch (err) {
    if (isCancelled) {
      await muxer?.cancel();
      await opfsTarget?.abortAndDelete();
      post({ type: 'cancelled' });
      return;
    }

    await muxer?.cancel();
    await opfsTarget?.abortAndDelete();

    if (err instanceof WebCodecsUnsupportedSourceError) {
      post({
        type: 'fallback_needed',
        reason: err.message,
      });
      return;
    }

    const classified = classifyWorkerError(err, targetRes);
    post({
      type: 'error',
      code: classified.code,
      message: classified.message,
      recommendedResolution: classified.recommendedResolution,
    });
  } finally {
    await activeReader?.close();
    if (activeSegmentMediaId && mediaPool) {
      mediaPool.release(activeSegmentMediaId);
    }
    for (const entry of activeOverlayReaders.values()) {
      await entry.reader.close();
      mediaPool?.release(entry.mediaId);
    }
    activeOverlayReaders.clear();
    await audioMixer?.close();
    videoEncoder?.close();
    audioEncoder?.close();
    frameRenderer?.dispose();
    mediaPool?.releaseAll();
  }
}

self.onmessage = (event: MessageEvent<WorkerInboundMessage>) => {
  const data = event.data;
  if (data.type === 'cancel') {
    isCancelled = true;
    return;
  }
  if (data.type === 'start') {
    isCancelled = false;
    void runWebCodecsExport(data);
  }
};
