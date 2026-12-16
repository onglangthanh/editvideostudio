import {
  BufferTarget,
  EncodedAudioPacketSource,
  EncodedPacket,
  EncodedVideoPacketSource,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  StreamTargetChunk,
} from 'mediabunny';

export type Mp4MuxerTargetConfig =
  | {
      kind: 'opfs';
      writable: WritableStream<StreamTargetChunk>;
      maxVideoPackets: number;
      maxAudioPackets: number;
    }
  | {
      kind: 'buffer';
    };

/**
 * MP4 Muxer powered by Mediabunny:
 * - When streaming to OPFS, uses StreamTarget + fastStart: 'reserve' so 4K/long exports
 *   never buffer all encoded packets in Worker RAM while still producing Fast Start MP4s.
 * - Falls back to BufferTarget + fastStart: 'in-memory' when OPFS is unavailable.
 */
export class Mp4StreamMuxer {
  private readonly target: StreamTarget | BufferTarget;
  private readonly bufferTarget: BufferTarget | null;
  private readonly targetKind: 'opfs' | 'buffer';
  private readonly output: Output;
  private readonly videoSource: EncodedVideoPacketSource;
  private readonly audioSource: EncodedAudioPacketSource | null;
  private writeQueue: Promise<void> = Promise.resolve();
  private muxError: Error | null = null;
  private started = false;
  private finalized = false;

  constructor(
    fps: number,
    includeAudio: boolean,
    targetConfig: Mp4MuxerTargetConfig = { kind: 'buffer' }
  ) {
    this.targetKind = targetConfig.kind;
    if (targetConfig.kind === 'opfs') {
      this.bufferTarget = null;
      this.target = new StreamTarget(targetConfig.writable, {
        chunked: true,
        chunkSize: 4 * 1024 * 1024,
      });
      this.output = new Output({
        format: new Mp4OutputFormat({ fastStart: 'reserve' }),
        target: this.target,
      });
      this.videoSource = new EncodedVideoPacketSource('avc');
      this.output.addVideoTrack(this.videoSource, {
        frameRate: fps,
        maximumPacketCount: Math.max(60, targetConfig.maxVideoPackets),
      });
      if (includeAudio) {
        this.audioSource = new EncodedAudioPacketSource('aac');
        this.output.addAudioTrack(this.audioSource, {
          maximumPacketCount: Math.max(120, targetConfig.maxAudioPackets),
        });
      } else {
        this.audioSource = null;
      }
    } else {
      this.bufferTarget = new BufferTarget();
      this.target = this.bufferTarget;
      this.output = new Output({
        format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
        target: this.target,
      });
      this.videoSource = new EncodedVideoPacketSource('avc');
      this.output.addVideoTrack(this.videoSource, {
        frameRate: fps,
      });
      if (includeAudio) {
        this.audioSource = new EncodedAudioPacketSource('aac');
        this.output.addAudioTrack(this.audioSource);
      } else {
        this.audioSource = null;
      }
    }
  }

  get storageMode(): 'opfs' | 'memory' {
    return this.targetKind === 'opfs' ? 'opfs' : 'memory';
  }

  async start(): Promise<void> {
    if (this.started) return;
    await this.output.start();
    this.started = true;
  }

  enqueueVideoChunk(chunk: EncodedVideoChunk, meta?: EncodedVideoChunkMetadata): void {
    const packet = EncodedPacket.fromEncodedChunk(chunk);
    this.writeQueue = this.writeQueue.then(async () => {
      if (this.muxError) return;
      try {
        await this.videoSource.add(packet, meta);
      } catch (err) {
        this.muxError = err instanceof Error ? err : new Error(String(err));
      }
    });
  }

  enqueueAudioChunk(chunk: EncodedAudioChunk, meta?: EncodedAudioChunkMetadata): void {
    if (!this.audioSource) return;
    const packet = EncodedPacket.fromEncodedChunk(chunk);
    this.writeQueue = this.writeQueue.then(async () => {
      if (this.muxError) return;
      try {
        await this.audioSource!.add(packet, meta);
      } catch (err) {
        this.muxError = err instanceof Error ? err : new Error(String(err));
      }
    });
  }

  checkError(): void {
    if (this.muxError) throw this.muxError;
  }

  async waitForWrites(): Promise<void> {
    await this.writeQueue;
    this.checkError();
  }

  async finalize(): Promise<ArrayBuffer | null> {
    await this.waitForWrites();
    try {
      this.videoSource.close();
    } catch {
      // ignore
    }
    try {
      this.audioSource?.close();
    } catch {
      // ignore
    }
    await this.output.finalize();
    this.finalized = true;

    if (this.targetKind === 'opfs') {
      return null;
    }

    const buffer = this.bufferTarget?.buffer ?? null;
    if (!buffer || buffer.byteLength < 512) {
      throw new Error('Tệp MP4 đóng gói không hợp lệ hoặc bị rỗng.');
    }
    return buffer;
  }

  async cancel(): Promise<void> {
    if (this.finalized || !this.started) return;
    try {
      await this.output.cancel();
    } catch {
      // ignore
    }
  }
}
