import {
  ALL_FORMATS,
  AudioSample,
  AudioSampleSink,
  BlobSource,
  Input,
  InputAudioTrack,
  InputVideoTrack,
  VideoSample,
  VideoSampleSink,
} from 'mediabunny';
import {
  BlendedVideoSample,
  PlannedAudioSegment,
  PlannedVideoSegment,
  SerializedMediaSource,
} from './types';
import { computeSlowMotionBlendAlpha } from '../utils/videoSpeedMath';

export class WebCodecsUnsupportedSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebCodecsUnsupportedSourceError';
  }
}

export interface OpenedMediaResources {
  input: Input;
  videoTrack: InputVideoTrack | null;
  audioTrack: InputAudioTrack | null;
  imageBitmap: ImageBitmap | null;
}

/**
 * Sequentially verifies that each USED media source can be decoded by WebCodecs,
 * opening ONE input at a time and immediately disposing it so 4K projects with
 * dozens of clips never allocate concurrent demuxers at startup.
 */
export async function verifyMediaSourcesSequential(
  sources: SerializedMediaSource[],
  neededVideoMediaIds: Set<string>,
  neededAudioMediaIds: Set<string>,
  shouldAbort?: () => boolean
): Promise<void> {
  for (const src of sources) {
    if (shouldAbort?.()) return;

    if (src.type === 'image') {
      let bitmap: ImageBitmap | null = null;
      try {
        bitmap = await createImageBitmap(src.blob);
      } catch {
        throw new WebCodecsUnsupportedSourceError(
          `Không thể giải mã tệp ảnh "${src.name}".`
        );
      } finally {
        try {
          bitmap?.close();
        } catch {
          // ignore
        }
      }
      continue;
    }

    const input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(src.blob),
    });

    try {
      if (neededVideoMediaIds.has(src.id)) {
        const videoTrack = await input.getPrimaryVideoTrack();
        if (!videoTrack) {
          throw new WebCodecsUnsupportedSourceError(
            `Không tìm thấy luồng video trong tệp "${src.name}".`
          );
        }
        const canDecodeVideo = await videoTrack.canDecode();
        if (!canDecodeVideo) {
          throw new WebCodecsUnsupportedSourceError(
            `Trình duyệt không hỗ trợ giải mã phần cứng/WebCodecs cho định dạng video "${src.name}".`
          );
        }
      }

      if (neededAudioMediaIds.has(src.id)) {
        const audioTrack = await input.getPrimaryAudioTrack();
        if (audioTrack) {
          const canDecodeAudio = await audioTrack.canDecode();
          if (!canDecodeAudio) {
            throw new WebCodecsUnsupportedSourceError(
              `Trình duyệt không hỗ trợ giải mã WebCodecs cho luồng âm thanh "${src.name}".`
            );
          }
        } else if (src.type === 'audio') {
          throw new WebCodecsUnsupportedSourceError(
            `Không tìm thấy luồng âm thanh trong tệp "${src.name}".`
          );
        }
      }
    } finally {
      try {
        input.dispose();
      } catch {
        // ignore
      }
    }
  }
}

interface PoolEntry {
  mediaId: string;
  resources: OpenedMediaResources;
  pins: number;
  lastUsedSeq: number;
  hasVideoTrack: boolean;
  hasAudioTrack: boolean;
}

/**
 * Bounded LRU pool of opened Mediabunny Inputs so only `maxOpenInputs`
 * (e.g. 2 for 4K / low-RAM, 3 otherwise) source containers remain open at once.
 */
export class BoundedMediaPool {
  private readonly sourceMap = new Map<string, SerializedMediaSource>();
  private readonly entries = new Map<string, PoolEntry>();
  private accessSeq = 0;

  constructor(
    sources: SerializedMediaSource[],
    private readonly neededVideoIds: Set<string>,
    private readonly neededAudioIds: Set<string>,
    private readonly maxOpenInputs: number = 2
  ) {
    for (const s of sources) {
      this.sourceMap.set(s.id, s);
    }
  }

  private disposeEntry(entry: PoolEntry): void {
    try {
      entry.resources.imageBitmap?.close();
    } catch {
      // ignore
    }
    try {
      entry.resources.input.dispose();
    } catch {
      // ignore
    }
  }

  private evictIfNeeded(excludeId?: string): void {
    while (this.entries.size >= this.maxOpenInputs) {
      let victim: PoolEntry | null = null;
      for (const entry of this.entries.values()) {
        if (entry.mediaId === excludeId) continue;
        if (entry.pins > 0) continue;
        if (!victim || entry.lastUsedSeq < victim.lastUsedSeq) {
          victim = entry;
        }
      }
      if (!victim) break;
      this.entries.delete(victim.mediaId);
      this.disposeEntry(victim);
    }
  }

  async acquire(
    mediaId: string,
    role: 'video' | 'audio'
  ): Promise<OpenedMediaResources | null> {
    const existing = this.entries.get(mediaId);
    if (existing) {
      const needsVideo = role === 'video' && !existing.hasVideoTrack && this.neededVideoIds.has(mediaId);
      const needsAudio = role === 'audio' && !existing.hasAudioTrack && this.neededAudioIds.has(mediaId);
      if (!needsVideo && !needsAudio) {
        existing.pins++;
        existing.lastUsedSeq = ++this.accessSeq;
        return existing.resources;
      }
      // Need an additional track on an already-open Input
      if (needsVideo && existing.resources.input) {
        existing.resources.videoTrack = await existing.resources.input.getPrimaryVideoTrack();
        existing.hasVideoTrack = true;
      }
      if (needsAudio && existing.resources.input) {
        existing.resources.audioTrack = await existing.resources.input.getPrimaryAudioTrack();
        existing.hasAudioTrack = true;
      }
      existing.pins++;
      existing.lastUsedSeq = ++this.accessSeq;
      return existing.resources;
    }

    const src = this.sourceMap.get(mediaId);
    if (!src) return null;

    this.evictIfNeeded(mediaId);

    if (src.type === 'image') {
      const bitmap = await createImageBitmap(src.blob);
      const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(src.blob) });
      const res: OpenedMediaResources = {
        input,
        videoTrack: null,
        audioTrack: null,
        imageBitmap: bitmap,
      };
      this.entries.set(mediaId, {
        mediaId,
        resources: res,
        pins: 1,
        lastUsedSeq: ++this.accessSeq,
        hasVideoTrack: false,
        hasAudioTrack: false,
      });
      return res;
    }

    const input = new Input({
      formats: ALL_FORMATS,
      source: new BlobSource(src.blob),
    });

    try {
      let videoTrack: InputVideoTrack | null = null;
      let audioTrack: InputAudioTrack | null = null;
      let hasVideoTrack = false;
      let hasAudioTrack = false;

      if (role === 'video' || this.neededVideoIds.has(src.id)) {
        videoTrack = await input.getPrimaryVideoTrack();
        hasVideoTrack = true;
      }
      if (role === 'audio' || this.neededAudioIds.has(src.id)) {
        audioTrack = await input.getPrimaryAudioTrack();
        hasAudioTrack = true;
      }

      const res: OpenedMediaResources = {
        input,
        videoTrack,
        audioTrack,
        imageBitmap: null,
      };

      this.entries.set(mediaId, {
        mediaId,
        resources: res,
        pins: 1,
        lastUsedSeq: ++this.accessSeq,
        hasVideoTrack,
        hasAudioTrack,
      });

      return res;
    } catch (err) {
      try {
        input.dispose();
      } catch {
        // ignore
      }
      throw err;
    }
  }

  release(mediaId: string): void {
    const entry = this.entries.get(mediaId);
    if (!entry) return;
    entry.pins = Math.max(0, entry.pins - 1);
    entry.lastUsedSeq = ++this.accessSeq;
  }

  /**
   * Disposes entries that are only used for video (not audio) before starting audio mixing pass.
   */
  evictVideoOnlyEntries(): void {
    for (const [id, entry] of this.entries.entries()) {
      if (entry.pins === 0 && !this.neededAudioIds.has(id)) {
        this.entries.delete(id);
        this.disposeEntry(entry);
      }
    }
  }

  releaseAll(): void {
    for (const entry of this.entries.values()) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
  }
}

export async function openMediaResources(
  sources: SerializedMediaSource[],
  neededVideoMediaIds: Set<string>,
  neededAudioMediaIds: Set<string>
): Promise<Map<string, OpenedMediaResources>> {
  const map = new Map<string, OpenedMediaResources>();

  try {
    for (const src of sources) {
      if (src.type === 'image') {
        const bitmap = await createImageBitmap(src.blob);
        map.set(src.id, {
          input: new Input({ formats: ALL_FORMATS, source: new BlobSource(src.blob) }),
          videoTrack: null,
          audioTrack: null,
          imageBitmap: bitmap,
        });
        continue;
      }

      const input = new Input({
        formats: ALL_FORMATS,
        source: new BlobSource(src.blob),
      });

      let videoTrack: InputVideoTrack | null = null;
      let audioTrack: InputAudioTrack | null = null;

      if (neededVideoMediaIds.has(src.id)) {
        videoTrack = await input.getPrimaryVideoTrack();
        if (!videoTrack) {
          throw new WebCodecsUnsupportedSourceError(
            `Không tìm thấy luồng video trong tệp "${src.name}".`
          );
        }
        const canDecodeVideo = await videoTrack.canDecode();
        if (!canDecodeVideo) {
          throw new WebCodecsUnsupportedSourceError(
            `Trình duyệt không hỗ trợ giải mã phần cứng/WebCodecs cho định dạng video "${src.name}".`
          );
        }
      }

      if (neededAudioMediaIds.has(src.id)) {
        audioTrack = await input.getPrimaryAudioTrack();
        if (audioTrack) {
          const canDecodeAudio = await audioTrack.canDecode();
          if (!canDecodeAudio) {
            throw new WebCodecsUnsupportedSourceError(
              `Trình duyệt không hỗ trợ giải mã WebCodecs cho luồng âm thanh "${src.name}".`
            );
          }
        } else if (src.type === 'audio') {
          throw new WebCodecsUnsupportedSourceError(
            `Không tìm thấy luồng âm thanh trong tệp "${src.name}".`
          );
        }
      }

      map.set(src.id, {
        input,
        videoTrack,
        audioTrack,
        imageBitmap: null,
      });
    }
    return map;
  } catch (err) {
    closeMediaResources(map);
    throw err;
  }
}

export function closeMediaResources(map: Map<string, OpenedMediaResources>): void {
  for (const res of map.values()) {
    try {
      res.imageBitmap?.close();
    } catch {
      // ignore
    }
    try {
      res.input.dispose();
    } catch {
      // ignore
    }
  }
  map.clear();
}

export class SequentialVideoSegmentReader {
  private sink: VideoSampleSink | null = null;
  private iterator: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private currentSample: VideoSample | null = null;
  private nextSample: VideoSample | null = null;
  private trackDuration: number | null = null;
  private exhausted = false;
  private closed = false;

  constructor(
    private readonly videoTrack: InputVideoTrack,
    private readonly segment: PlannedVideoSegment
  ) {}

  private closeBufferedSamples(): void {
    if (this.currentSample) {
      try {
        this.currentSample.close();
      } catch {
        // ignore
      }
      this.currentSample = null;
    }
    if (this.nextSample) {
      try {
        this.nextSample.close();
      } catch {
        // ignore
      }
      this.nextSample = null;
    }
  }

  private async closeIterator(): Promise<void> {
    const it = this.iterator;
    this.iterator = null;
    if (it) {
      try {
        await it.return();
      } catch {
        // ignore
      }
    }
  }

  async init(): Promise<void> {
    if (this.closed) return;
    try {
      await this.closeIterator();
      this.closeBufferedSamples();

      if (this.trackDuration === null) {
        const dur = await this.videoTrack.computeDuration().catch(() => null);
        if (this.closed) return;
        this.trackDuration =
          typeof dur === 'number' && Number.isFinite(dur) && dur > 0 ? dur : null;
      }

      if (!this.sink) {
        this.sink = new VideoSampleSink(this.videoTrack, {
          hardwareAcceleration: 'prefer-hardware',
        });
      }

      const speed = Math.max(0.25, Math.min(4, this.segment.speed ?? 1));
      const maxSafeStart =
        this.trackDuration !== null ? Math.max(0, this.trackDuration - 0.06) : undefined;
      const rawStartTs = Math.max(0, this.segment.inPoint - 0.05);
      const startTs =
        maxSafeStart !== undefined ? Math.min(rawStartTs, maxSafeStart) : rawStartTs;

      const rawEndTs = this.segment.loop
        ? this.segment.inPoint + this.segment.sourceSpan + 0.2
        : this.segment.inPoint + this.segment.duration * speed + 0.35;
      const endTs =
        this.trackDuration !== null
          ? Math.min(this.trackDuration + 0.05, Math.max(startTs + 0.1, rawEndTs))
          : rawEndTs;

      this.exhausted = false;
      this.iterator = this.sink.samples(startTs, endTs);

      await this.advanceSample();
      await this.advanceSample();
      if (this.closed) return;

      // Fallback to direct getSample if samples(startTs, endTs) yielded zero frames near EOF or GOP edges
      if (!this.currentSample && !this.nextSample && this.sink) {
        const clampedReq =
          maxSafeStart !== undefined
            ? Math.min(Math.max(0, this.segment.inPoint), maxSafeStart)
            : Math.max(0, this.segment.inPoint);
        const candidates = [clampedReq];
        if (clampedReq > 0.2) candidates.push(Math.max(0, clampedReq - 0.15));
        if (clampedReq > 0.6) candidates.push(Math.max(0, clampedReq - 0.45));
        if (maxSafeStart !== undefined && Math.abs(maxSafeStart - clampedReq) > 0.05) {
          candidates.push(maxSafeStart);
        }
        if (clampedReq > 0.01) candidates.push(0);

        let fallback: VideoSample | null = null;
        for (const candTs of candidates) {
          fallback = await this.sink.getSample(candTs).catch(() => null);
          if (this.closed) {
            try {
              fallback?.close();
            } catch {
              // ignore
            }
            return;
          }
          if (fallback) break;
        }
        if (fallback) {
          this.currentSample = fallback;
        }
      }
    } catch (err) {
      await this.close();
      const msg = err instanceof Error ? err.message : String(err);
      throw new WebCodecsUnsupportedSourceError(
        `Lỗi giải mã đoạn video (${this.segment.id}): ${msg}`
      );
    }
  }

  async restartFromInPoint(): Promise<void> {
    if (this.closed) return;
    await this.closeIterator();
    this.closeBufferedSamples();
    this.exhausted = false;
    await this.init();
  }

  private async advanceSample(): Promise<void> {
    if (this.closed) {
      this.closeBufferedSamples();
      return;
    }

    // Never discard an already-valid currentSample when exhausted with no nextSample left
    if (this.exhausted && this.nextSample === null && this.currentSample !== null) {
      return;
    }

    if (this.nextSample !== null) {
      if (this.currentSample) {
        try {
          this.currentSample.close();
        } catch {
          // ignore
        }
      }
      this.currentSample = this.nextSample;
      this.nextSample = null;
    }

    if (!this.iterator || this.exhausted) return;

    const iter = this.iterator;
    try {
      const res = await iter.next();
      if (this.closed || this.iterator !== iter) {
        if (!res.done && res.value) {
          try {
            res.value.close();
          } catch {
            // ignore
          }
        }
        return;
      }
      if (res.done) {
        this.exhausted = true;
        this.nextSample = null;
        await this.closeIterator();
      } else if (this.currentSample === null) {
        this.currentSample = res.value;
      } else {
        this.nextSample = res.value;
      }
    } catch (err) {
      this.exhausted = true;
      await this.closeIterator();
      const msg = err instanceof Error ? err.message : String(err);
      throw new WebCodecsUnsupportedSourceError(
        `Lỗi đọc khung hình video (${this.segment.id}): ${msg}`
      );
    }
  }

  private clampRequestedTime(sourceTimeSec: number): number {
    if (this.trackDuration === null) return Math.max(0, sourceTimeSec);
    return Math.max(0, Math.min(sourceTimeSec, Math.max(0, this.trackDuration - 0.02)));
  }

  async getSampleAt(sourceTimeSec: number): Promise<VideoSample | null> {
    if (this.closed) return null;
    const reqTs = this.clampRequestedTime(sourceTimeSec);
    while (
      !this.closed &&
      this.nextSample !== null &&
      this.nextSample.timestamp <= reqTs + 0.0003
    ) {
      await this.advanceSample();
    }
    if (this.closed) return null;
    if (!this.currentSample && !this.nextSample && this.sink) {
      const fallback = await this.sink.getSample(reqTs).catch(() => null);
      if (this.closed || this.currentSample) {
        try {
          fallback?.close();
        } catch {
          // ignore
        }
        if (this.closed) return null;
      } else {
        this.currentSample = fallback;
      }
    }
    return this.currentSample ?? this.nextSample;
  }

  async getBlendedSamplesAt(sourceTimeSec: number): Promise<BlendedVideoSample> {
    if (this.closed) {
      return { primary: null, secondary: null, blendAlpha: 0 };
    }
    const reqTs = this.clampRequestedTime(sourceTimeSec);
    while (
      !this.closed &&
      this.nextSample !== null &&
      this.nextSample.timestamp <= reqTs + 0.0003
    ) {
      await this.advanceSample();
    }
    if (this.closed) {
      return { primary: null, secondary: null, blendAlpha: 0 };
    }
    if (!this.currentSample && !this.nextSample && this.sink) {
      const fallback = await this.sink.getSample(reqTs).catch(() => null);
      if (this.closed || this.currentSample) {
        try {
          fallback?.close();
        } catch {
          // ignore
        }
        if (this.closed) {
          return { primary: null, secondary: null, blendAlpha: 0 };
        }
      } else {
        this.currentSample = fallback;
      }
    }
    const primary = this.currentSample ?? this.nextSample;
    const speed = Math.max(0.25, Math.min(4, this.segment.speed ?? 1));
    const mode = this.segment.slowMotionMode ?? 'optical_flow';

    if (
      speed < 0.98 &&
      this.currentSample !== null &&
      this.nextSample !== null &&
      this.nextSample.timestamp > this.currentSample.timestamp + 0.002
    ) {
      const blendAlpha = computeSlowMotionBlendAlpha(
        this.currentSample.timestamp,
        this.nextSample.timestamp,
        reqTs
      );

      // Standard Slow Motion: crisp frame duplication (nearest sample), zero ghost cross-blend
      if (mode === 'standard') {
        const nearest = blendAlpha >= 0.5 ? this.nextSample : this.currentSample;
        return {
          primary: nearest,
          secondary: null,
          blendAlpha: 0,
          mode,
          sourceFps: this.segment.sourceFps,
        };
      }

      // Skip interpolation if timestamp lands cleanly on either source frame (e.g. 60fps source at 0.5x in 30fps export)
      if (blendAlpha <= 0.015) {
        return {
          primary: this.currentSample,
          secondary: null,
          blendAlpha: 0,
          mode,
          sourceFps: this.segment.sourceFps,
        };
      }
      if (blendAlpha >= 0.985) {
        return {
          primary: this.nextSample,
          secondary: null,
          blendAlpha: 0,
          mode,
          sourceFps: this.segment.sourceFps,
        };
      }

      return {
        primary: this.currentSample,
        secondary: this.nextSample,
        blendAlpha,
        mode,
        sourceFps: this.segment.sourceFps,
      };
    }
    return {
      primary,
      secondary: null,
      blendAlpha: 0,
      mode,
      sourceFps: this.segment.sourceFps,
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.closeBufferedSamples();
    await this.closeIterator();
    this.sink = null;
  }
}

interface ActiveAudioStreamState {
  segment: PlannedAudioSegment;
  mediaId: string;
  iterator: AsyncGenerator<AudioSample, void, unknown>;
  bufferedSample: AudioSample | null;
  bufferedF32: Float32Array | null;
  exhausted: boolean;
}

interface ExpandedAudioSlice extends PlannedAudioSegment {
  outerStartTime: number;
  outerDuration: number;
}

/**
 * Windowed streaming audio mixer with gain, loop, auto-ducking, and BoundedMediaPool support.
 */
export class StreamingAudioTrackMixer {
  private readonly activeStreams = new Map<string, ActiveAudioStreamState>();
  private readonly sortedSegments: ExpandedAudioSlice[];
  private readonly foregroundWindows: Array<{ start: number; end: number }>;
  private nextSegmentIndex = 0;

  constructor(
    segments: PlannedAudioSegment[],
    private readonly pool: BoundedMediaPool,
    private readonly targetSampleRate: number
  ) {
    this.foregroundWindows = segments
      .filter((s) => s.audioRole !== 'bgm' && s.volume > 0.02)
      .map((s) => ({ start: s.startTime, end: s.endTime }));

    const expanded: ExpandedAudioSlice[] = [];
    for (const seg of segments) {
      if (seg.loop && seg.sourceSpan > 0.1 && seg.duration > seg.sourceSpan + 0.05) {
        let offset = 0;
        let part = 0;
        while (offset < seg.duration - 0.01) {
          const sliceDur = Math.min(seg.sourceSpan, seg.duration - offset);
          expanded.push({
            ...seg,
            id: `${seg.id}_lp${part++}`,
            startTime: seg.startTime + offset,
            endTime: seg.startTime + offset + sliceDur,
            duration: sliceDur,
            outerStartTime: seg.startTime,
            outerDuration: seg.duration,
          });
          offset += sliceDur;
        }
      } else {
        expanded.push({
          ...seg,
          outerStartTime: seg.startTime,
          outerDuration: seg.duration,
        });
      }
    }
    this.sortedSegments = expanded.sort((a, b) => a.startTime - b.startTime);
  }

  private getDuckingMultiplier(seg: PlannedAudioSegment, timelineT: number): number {
    if (!seg.duckingEnabled || seg.audioRole !== 'bgm') return 1;
    const duckAmount = Math.max(0, Math.min(0.9, seg.duckingAmount ?? 0.55));
    const rampSec = 0.25;

    let maxReduction = 0;
    for (const fg of this.foregroundWindows) {
      if (timelineT >= fg.start - rampSec && timelineT <= fg.end + rampSec) {
        if (timelineT < fg.start) {
          const k = (timelineT - (fg.start - rampSec)) / rampSec;
          maxReduction = Math.max(maxReduction, duckAmount * k);
        } else if (timelineT > fg.end) {
          const k = 1 - (timelineT - fg.end) / rampSec;
          maxReduction = Math.max(maxReduction, duckAmount * Math.max(0, k));
        } else {
          maxReduction = Math.max(maxReduction, duckAmount);
        }
      }
    }
    return 1 - maxReduction;
  }

  private async activateSegmentsUpTo(windowEndSec: number): Promise<void> {
    while (
      this.nextSegmentIndex < this.sortedSegments.length &&
      this.sortedSegments[this.nextSegmentIndex].startTime < windowEndSec
    ) {
      const seg = this.sortedSegments[this.nextSegmentIndex++];
      const res = await this.pool.acquire(seg.mediaId, 'audio');
      if (!res?.audioTrack) {
        this.pool.release(seg.mediaId);
        continue;
      }

      let iterator: AsyncGenerator<AudioSample, void, unknown>;
      try {
        const sink = new AudioSampleSink(res.audioTrack);
        const segSpeed = Math.max(0.25, Math.min(4, seg.speed ?? 1));
        const startTs = Math.max(0, seg.inPoint - 0.05);
        const endTs = seg.inPoint + seg.duration * segSpeed + 0.2;
        iterator = sink.samples(startTs, endTs);
      } catch (err) {
        this.pool.release(seg.mediaId);
        throw err;
      }

      this.activeStreams.set(seg.id, {
        segment: seg,
        mediaId: seg.mediaId,
        iterator,
        bufferedSample: null,
        bufferedF32: null,
        exhausted: false,
      });
    }
  }

  private async loadNextAudioSample(state: ActiveAudioStreamState): Promise<boolean> {
    if (state.bufferedSample) {
      try {
        state.bufferedSample.close();
      } catch {
        // ignore
      }
      state.bufferedSample = null;
      state.bufferedF32 = null;
    }

    if (state.exhausted) return false;
    const res = await state.iterator.next();
    if (res.done) {
      state.exhausted = true;
      return false;
    }

    const sample = res.value;
    try {
      const floatCount = sample.allocationSize({ planeIndex: 0, format: 'f32' }) / 4;
      const floatBuf = new Float32Array(floatCount);
      sample.copyTo(floatBuf, { planeIndex: 0, format: 'f32' });

      state.bufferedSample = sample;
      state.bufferedF32 = floatBuf;
      return true;
    } catch (err) {
      try {
        sample.close();
      } catch {
        // ignore
      }
      throw err;
    }
  }

  async mixWindow(windowStartSec: number, frameCount: number): Promise<Float32Array> {
    const windowDuration = frameCount / this.targetSampleRate;
    const windowEndSec = windowStartSec + windowDuration;

    await this.activateSegmentsUpTo(windowEndSec);

    const planarOut = new Float32Array(frameCount * 2);
    const leftOut = planarOut.subarray(0, frameCount);
    const rightOut = planarOut.subarray(frameCount, frameCount * 2);

    const finishedIds: string[] = [];

    for (const [id, state] of this.activeStreams.entries()) {
      const seg = state.segment;
      if (seg.endTime <= windowStartSec) {
        finishedIds.push(id);
        continue;
      }
      if (seg.startTime >= windowEndSec) {
        continue;
      }

      if (!state.bufferedSample && !state.exhausted) {
        await this.loadNextAudioSample(state);
      }

      const overlapStart = Math.max(windowStartSec, seg.startTime);
      const overlapEnd = Math.min(windowEndSec, seg.endTime);
      if (overlapEnd <= overlapStart) continue;

      const segSpeed = Math.max(0.25, Math.min(4, seg.speed ?? 1));
      const srcNeededStart = seg.inPoint + (overlapStart - seg.startTime) * segSpeed;
      const srcNeededEnd = seg.inPoint + (overlapEnd - seg.startTime) * segSpeed;

      while (state.bufferedSample && state.bufferedF32) {
        const s = state.bufferedSample;
        const sStart = s.timestamp;
        const sEnd = s.timestamp + s.duration;

        if (sEnd <= srcNeededStart) {
          await this.loadNextAudioSample(state);
          continue;
        }
        if (sStart >= srcNeededEnd) {
          break;
        }

        const srcData = state.bufferedF32;
        const srcChannels = Math.max(1, s.numberOfChannels);
        const srcRate = Math.max(8000, s.sampleRate);
        const srcFrames = s.numberOfFrames;

        const intersectStartSrc = Math.max(srcNeededStart, sStart);
        const intersectEndSrc = Math.min(srcNeededEnd, sEnd);

        const outStartIdx = Math.max(
          0,
          Math.floor(
            ((intersectStartSrc - seg.inPoint) / segSpeed + seg.startTime - windowStartSec) *
              this.targetSampleRate
          )
        );
        const outEndIdx = Math.min(
          frameCount,
          Math.ceil(
            ((intersectEndSrc - seg.inPoint) / segSpeed + seg.startTime - windowStartSec) *
              this.targetSampleRate
          )
        );

        for (let outIdx = outStartIdx; outIdx < outEndIdx; outIdx++) {
          const timelineT = windowStartSec + outIdx / this.targetSampleRate;
          if (timelineT < seg.startTime || timelineT >= seg.endTime) continue;

          const slice = seg as ExpandedAudioSlice;
          const outerLocalT = timelineT - slice.outerStartTime;
          const sliceLocalT = timelineT - seg.startTime;
          let gain = seg.volume * (seg.gain ?? 1) * this.getDuckingMultiplier(seg, timelineT);
          if (seg.fadeIn > 0.01 && outerLocalT < seg.fadeIn) {
            gain *= Math.max(0, outerLocalT / seg.fadeIn);
          }
          if (seg.fadeOut > 0.01 && outerLocalT > slice.outerDuration - seg.fadeOut) {
            gain *= Math.max(0, (slice.outerDuration - outerLocalT) / seg.fadeOut);
          }
          if (gain <= 0.0001) continue;

          const srcT = seg.inPoint + sliceLocalT * segSpeed;
          const posFloat = (srcT - sStart) * srcRate;
          if (posFloat < 0 || posFloat >= srcFrames) continue;

          const idx0 = Math.min(srcFrames - 1, Math.floor(posFloat));
          const idx1 = Math.min(srcFrames - 1, idx0 + 1);
          const frac = posFloat - idx0;

          const base0 = idx0 * srcChannels;
          const base1 = idx1 * srcChannels;

          const l0 = srcData[base0] ?? 0;
          const l1 = srcData[base1] ?? l0;
          const sampleL = l0 + (l1 - l0) * frac;

          const rCh = srcChannels > 1 ? 1 : 0;
          const r0 = srcData[base0 + rCh] ?? sampleL;
          const r1 = srcData[base1 + rCh] ?? r0;
          const sampleR = r0 + (r1 - r0) * frac;

          leftOut[outIdx] += sampleL * gain;
          rightOut[outIdx] += sampleR * gain;
        }

        if (sEnd <= srcNeededEnd) {
          await this.loadNextAudioSample(state);
        } else {
          break;
        }
      }
    }

    for (const id of finishedIds) {
      const state = this.activeStreams.get(id);
      if (state) {
        await this.closeStreamState(state);
        this.activeStreams.delete(id);
      }
    }

    for (let i = 0; i < planarOut.length; i++) {
      const v = planarOut[i];
      if (v > 0.98 || v < -0.98) {
        planarOut[i] = Math.tanh(v);
      }
    }

    return planarOut;
  }

  private async closeStreamState(state: ActiveAudioStreamState): Promise<void> {
    if (state.bufferedSample) {
      try {
        state.bufferedSample.close();
      } catch {
        // ignore
      }
      state.bufferedSample = null;
      state.bufferedF32 = null;
    }
    try {
      await state.iterator.return();
    } catch {
      // ignore
    }
    this.pool.release(state.mediaId);
  }

  async close(): Promise<void> {
    for (const state of this.activeStreams.values()) {
      await this.closeStreamState(state);
    }
    this.activeStreams.clear();
  }
}
