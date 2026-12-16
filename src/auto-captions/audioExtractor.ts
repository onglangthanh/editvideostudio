import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import {
  AudioClip,
  MediaAsset,
  ProjectState,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import { getProjectDuration } from '../utils/timecode';
import {
  TARGET_SAMPLE_RATE,
  downmixChannelsToMono,
  resampleMonoTo16kHz,
  validateAndNormalizeAudio16k,
} from './audioPreprocessor';
import { AutoCaptionError } from './types';

export type AudioSourceTarget =
  | { kind: 'timeline' }
  | { kind: 'clip'; clipId: string };

export interface ExtractedAudioResult {
  samples16k: Float32Array;
  durationSec: number;
  sourceLabel: string;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new AutoCaptionError('cancelled', 'Đã hủy trích xuất âm thanh.');
  }
}

/**
 * Decodes a single Blob into mono 16kHz Float32Array using Web Audio API
 * with Mediabunny AudioSampleSink fallback for containers Web Audio cannot decode.
 */
async function decodeBlobToMono16k(
  blob: Blob,
  signal?: AbortSignal
): Promise<Float32Array | null> {
  throwIfAborted(signal);

  // Primary: native browser AudioContext.decodeAudioData
  const AudioCtx =
    typeof AudioContext !== 'undefined'
      ? AudioContext
      : (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (AudioCtx) {
    const ctx = new AudioCtx();
    try {
      const ab = await blob.arrayBuffer();
      throwIfAborted(signal);
      const audioBuf = await ctx.decodeAudioData(ab);
      throwIfAborted(signal);
      const channels: Float32Array[] = [];
      for (let c = 0; c < audioBuf.numberOfChannels; c++) {
        channels.push(audioBuf.getChannelData(c));
      }
      const mono = downmixChannelsToMono(channels);
      return await resampleMonoTo16kHz(mono, audioBuf.sampleRate);
    } catch (err) {
      if (err instanceof AutoCaptionError) throw err;
      // Fall through to Mediabunny decoder
    } finally {
      try {
        await ctx.close();
      } catch {
        // ignore
      }
    }
  }

  // Fallback: Mediabunny streaming AudioSampleSink
  let input: Input | null = null;
  try {
    input = new Input({ formats: ALL_FORMATS, source: new BlobSource(blob) });
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) return null;
    const canDecode = await audioTrack.canDecode();
    if (!canDecode) return null;

    const sink = new AudioSampleSink(audioTrack);
    const chunks: Float32Array[] = [];
    let totalSamples = 0;
    let detectedRate = 48000;

    const iterator = sink.samples();
    try {
      while (true) {
        const step = await iterator.next();
        if (step.done) break;
        const sample = step.value;
        try {
          throwIfAborted(signal);
          detectedRate = sample.sampleRate || detectedRate;
          const frames = sample.numberOfFrames;
          const channels = sample.numberOfChannels;
          if (frames > 0 && channels > 0) {
            const monoChunk = new Float32Array(frames);
            const temp = new Float32Array(frames);
            for (let c = 0; c < channels; c++) {
              sample.copyTo(temp, { planeIndex: c, format: 'f32-planar' });
              for (let i = 0; i < frames; i++) {
                monoChunk[i] += temp[i] / channels;
              }
            }
            chunks.push(monoChunk);
            totalSamples += frames;
          }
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

    if (totalSamples === 0) return null;
    const joined = new Float32Array(totalSamples);
    let offset = 0;
    for (const ch of chunks) {
      joined.set(ch, offset);
      offset += ch.length;
    }
    return await resampleMonoTo16kHz(joined, detectedRate);
  } catch (err) {
    if (err instanceof AutoCaptionError) throw err;
    return null;
  } finally {
    try {
      input?.dispose();
    } catch {
      // ignore
    }
  }
}

interface AudioContribution {
  mediaId: string;
  startTime: number;
  duration: number;
  inPoint: number;
  outPoint: number;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  speed: number;
  loop: boolean;
}

function collectContributions(
  project: ProjectState,
  target: AudioSourceTarget
): { contributions: AudioContribution[]; totalDuration: number; label: string } {
  const hiddenTrackIds = new Set(
    project.tracks.filter((t) => t.visible === false).map((t) => t.id)
  );
  const mutedTrackIds = new Set(
    project.tracks.filter((t) => t.muted).map((t) => t.id)
  );

  const toContribution = (c: TimelineClip): AudioContribution | null => {
    if (c.type === 'video') {
      const vc = c as VideoClip;
      if (!vc.mediaId || vc.muted || vc.volume <= 0.001) return null;
      return {
        mediaId: vc.mediaId,
        startTime: vc.startTime,
        duration: vc.duration,
        inPoint: vc.inPoint,
        outPoint: vc.outPoint,
        gain: vc.volume,
        fadeIn: vc.fadeIn,
        fadeOut: vc.fadeOut,
        speed: Math.max(0.25, Math.min(4, vc.speed ?? 1)),
        loop: Boolean(vc.loop),
      };
    }
    if (c.type === 'audio') {
      const ac = c as AudioClip;
      if (!ac.mediaId || ac.muted || ac.volume * (ac.gain ?? 1) <= 0.001) return null;
      return {
        mediaId: ac.mediaId,
        startTime: ac.startTime,
        duration: ac.duration,
        inPoint: ac.inPoint,
        outPoint: ac.outPoint,
        gain: ac.volume * (ac.gain ?? 1),
        fadeIn: ac.fadeIn,
        fadeOut: ac.fadeOut,
        speed: 1,
        loop: Boolean(ac.loop),
      };
    }
    return null;
  };

  if (target.kind === 'clip') {
    const clip = project.clips.find((c) => c.id === target.clipId);
    if (!clip) {
      throw new AutoCaptionError('empty_audio', 'Không tìm thấy clip đã chọn trên Timeline.');
    }
    const contrib = toContribution(clip);
    if (!contrib) {
      throw new AutoCaptionError(
        'empty_audio',
        'Clip đang chọn không có âm thanh hoặc đang bị tắt tiếng.'
      );
    }
    return {
      contributions: [contrib],
      totalDuration: Math.max(0.2, clip.startTime + clip.duration),
      label: clip.name,
    };
  }

  const contributions: AudioContribution[] = [];
  for (const c of project.clips) {
    if (hiddenTrackIds.has(c.trackId) || mutedTrackIds.has(c.trackId)) continue;
    const item = toContribution(c);
    if (item) contributions.push(item);
  }

  return {
    contributions,
    totalDuration: Math.max(0.2, getProjectDuration(project.clips)),
    label: 'Toàn bộ âm thanh Timeline',
  };
}

/**
 * Extracts and mixes timeline (or single clip) audio directly into 16kHz Mono Float32Array
 * completely on-device inside the browser.
 */
export async function extractAudio16kFromProject(
  project: ProjectState,
  target: AudioSourceTarget,
  onProgress?: (percent: number | null, detail: string) => void,
  signal?: AbortSignal
): Promise<ExtractedAudioResult> {
  throwIfAborted(signal);
  const { contributions, totalDuration, label } = collectContributions(project, target);

  if (contributions.length === 0) {
    throw new AutoCaptionError(
      'empty_audio',
      'Timeline chưa có video/audio nào đang bật âm thanh để nhận diện phụ đề.'
    );
  }

  const mediaMap = new Map<string, MediaAsset>(project.media.map((m) => [m.id, m]));
  const totalOutSamples = Math.max(1, Math.ceil(totalDuration * TARGET_SAMPLE_RATE));
  const mixed = new Float32Array(totalOutSamples);

  const uniqueMediaIds = Array.from(new Set(contributions.map((c) => c.mediaId)));
  const decodedCache = new Map<string, Float32Array>();

  for (let i = 0; i < uniqueMediaIds.length; i++) {
    throwIfAborted(signal);
    const mediaId = uniqueMediaIds[i];
    const asset = mediaMap.get(mediaId);
    if (!asset?.blob || asset.type === 'image') continue;
    if (asset.hasAudio === false) continue;

    onProgress?.(
      Math.round((i / uniqueMediaIds.length) * 85),
      `Đang giải mã âm thanh: ${asset.name}`
    );

    const mono16k = await decodeBlobToMono16k(asset.blob, signal);
    if (mono16k && mono16k.length > 0) {
      decodedCache.set(mediaId, mono16k);
    }
  }

  throwIfAborted(signal);
  if (decodedCache.size === 0) {
    throw new AutoCaptionError(
      'empty_audio',
      'Các tệp video/audio trong dự án không có track âm thanh hợp lệ.'
    );
  }

  onProgress?.(90, 'Đang trộn và chuẩn hóa 16kHz Mono Float32...');

  for (const contrib of contributions) {
    const src = decodedCache.get(contrib.mediaId);
    if (!src || src.length === 0) continue;

    const dstStart = Math.max(0, Math.round(contrib.startTime * TARGET_SAMPLE_RATE));
    const dstCount = Math.max(0, Math.round(contrib.duration * TARGET_SAMPLE_RATE));
    const srcInSample = Math.max(0, Math.round(contrib.inPoint * TARGET_SAMPLE_RATE));
    const srcSpanSamples = Math.max(
      1,
      Math.round(Math.max(0.1, contrib.outPoint - contrib.inPoint) * TARGET_SAMPLE_RATE)
    );
    const fadeInSamples = Math.max(0, Math.round(contrib.fadeIn * TARGET_SAMPLE_RATE));
    const fadeOutSamples = Math.max(0, Math.round(contrib.fadeOut * TARGET_SAMPLE_RATE));

    for (let i = 0; i < dstCount; i++) {
      const dstIdx = dstStart + i;
      if (dstIdx >= mixed.length) break;

      const srcOffset = Math.floor(i * contrib.speed);
      const srcIdx = contrib.loop
        ? srcInSample + (srcOffset % srcSpanSamples)
        : srcInSample + srcOffset;

      if (srcIdx < 0 || srcIdx >= src.length) continue;

      let env = contrib.gain;
      if (fadeInSamples > 0 && i < fadeInSamples) {
        env *= i / fadeInSamples;
      }
      if (fadeOutSamples > 0 && i > dstCount - fadeOutSamples) {
        env *= Math.max(0, (dstCount - i) / fadeOutSamples);
      }
      mixed[dstIdx] += src[srcIdx] * env;
    }
  }

  decodedCache.clear();
  throwIfAborted(signal);

  const { normalized } = validateAndNormalizeAudio16k(mixed);
  onProgress?.(100, 'Đã chuẩn hóa âm thanh 16kHz Mono Float32.');

  return {
    samples16k: normalized,
    durationSec: normalized.length / TARGET_SAMPLE_RATE,
    sourceLabel: label,
  };
}
