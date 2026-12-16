import { fetchFile } from '@ffmpeg/util';
import { MediaAsset } from '../types/studio';
import { getFFmpegInstance } from '../video-engine/ffmpegClient';
import { formatDurationMMSS } from './smartMusicTrim';

export interface TrimmedAudioExportResult {
  blob: Blob;
  filename: string;
  codec: string;
  bitrateKbps: number | null;
  durationSec: number;
}

interface ProbedAudioMetadata {
  codec: string;
  sampleRate: number;
  channels: number;
  bitrateKbps: number | null;
}

const STANDARD_MP3_BITRATES = [64, 80, 96, 112, 128, 160, 192, 224, 256, 320];

function snapStandardLossyBitrate(kbps: number, codec: string): number {
  const clamped = Math.max(64, Math.min(512, Math.round(kbps)));
  if (codec === 'mp3' || codec === 'libmp3lame') {
    for (const std of STANDARD_MP3_BITRATES) {
      if (Math.abs(clamped - std) <= std * 0.06) {
        return std;
      }
    }
    return Math.min(320, clamped);
  }
  return clamped;
}

function getFileExtension(name: string, mimeType: string): string {
  const match = name.match(/\.([a-zA-Z0-9]{2,5})$/);
  if (match?.[1]) {
    return match[1].toLowerCase();
  }
  const mime = (mimeType || '').toLowerCase();
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('flac')) return 'flac';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('opus')) return 'opus';
  if (mime.includes('aac')) return 'aac';
  if (mime.includes('mp4') || mime.includes('m4a')) return 'm4a';
  if (mime.includes('webm')) return 'webm';
  return 'mp3';
}

function sanitizeBaseName(name: string): string {
  const noExt = name.replace(/\.[^/.]+$/, '');
  const cleaned = noExt
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, '_');
  return cleaned || 'audio_clip';
}

function formatTimeTag(seconds: number): string {
  return formatDurationMMSS(seconds).replace(':', 'm') + 's';
}

function parseChannels(layout: string): number {
  const lower = (layout || '').toLowerCase();
  if (lower.includes('mono') || lower.includes('1 channels')) return 1;
  if (lower.includes('stereo') || lower.includes('2 channels')) return 2;
  if (lower.includes('5.1')) return 6;
  if (lower.includes('7.1')) return 8;
  const numMatch = lower.match(/(\d+)\s*channels?/);
  if (numMatch?.[1]) {
    return Math.max(1, Math.min(8, Number(numMatch[1])));
  }
  return 2;
}

function parseAudioProbeLogs(
  logs: string[],
  fallbackExt: string,
  fileSizeBytes: number,
  durationSec: number,
  isVideoSource: boolean
): ProbedAudioMetadata {
  let codec = fallbackExt;
  let sampleRate = 44100;
  let channels = 2;
  let bitrateKbps: number | null = null;

  for (const line of logs) {
    const streamMatch = line.match(
      /Stream\s+#\d+:\d+[^:]*:\s*Audio:\s*([a-zA-Z0-9_]+)(?:[^,\n]*)?,\s*(\d+)\s*Hz,\s*([^,\n]+)(?:,\s*[^,\n]+)?(?:,\s*(\d+)\s*kb\/s)?/i
    );
    if (streamMatch) {
      codec = streamMatch[1].toLowerCase();
      sampleRate = Math.max(8000, Math.min(192000, Number(streamMatch[2]) || 44100));
      channels = parseChannels(streamMatch[3]);
      if (streamMatch[4]) {
        bitrateKbps = Number(streamMatch[4]) || null;
      }
      break;
    }
  }

  if (!bitrateKbps) {
    for (const line of logs) {
      const containerMatch = line.match(/Duration:\s*[^,]+,\s*(?:start:[^,]+,\s*)?bitrate:\s*(\d+)\s*kb\/s/i);
      if (containerMatch?.[1]) {
        const parsed = Number(containerMatch[1]);
        if (parsed > 0 && !isVideoSource) {
          bitrateKbps = parsed;
        }
        break;
      }
    }
  }

  if (!bitrateKbps && !isVideoSource && fileSizeBytes > 0 && durationSec > 0.5) {
    const estimated = Math.round((fileSizeBytes * 8) / (durationSec * 1000));
    if (estimated >= 32 && estimated <= 4000) {
      bitrateKbps = estimated;
    }
  }

  return { codec, sampleRate, channels, bitrateKbps };
}

function resolveOutputEncodeSpec(
  meta: ProbedAudioMetadata,
  inputExt: string
): {
  outExt: string;
  outMime: string;
  codecLabel: string;
  targetBitrateKbps: number | null;
  encodeArgs: string[];
} {
  const codec = meta.codec.toLowerCase();

  // Lossless PCM / WAV
  if (codec.startsWith('pcm_') || inputExt === 'wav') {
    const pcmCodec = codec === 'pcm_s24le' ? 'pcm_s24le' : 'pcm_s16le';
    return {
      outExt: 'wav',
      outMime: 'audio/wav',
      codecLabel: pcmCodec.toUpperCase(),
      targetBitrateKbps: meta.bitrateKbps ?? Math.round((meta.sampleRate * meta.channels * 16) / 1000),
      encodeArgs: ['-c:a', pcmCodec, '-ar', String(meta.sampleRate), '-ac', String(meta.channels)],
    };
  }

  // Lossless FLAC
  if (codec === 'flac' || inputExt === 'flac') {
    return {
      outExt: 'flac',
      outMime: 'audio/flac',
      codecLabel: 'FLAC',
      targetBitrateKbps: meta.bitrateKbps,
      encodeArgs: ['-c:a', 'flac', '-ar', String(meta.sampleRate), '-ac', String(meta.channels)],
    };
  }

  // MP3
  if (codec === 'mp3' || codec === 'mp3float' || inputExt === 'mp3') {
    const kbps = snapStandardLossyBitrate(meta.bitrateKbps ?? 320, 'mp3');
    return {
      outExt: 'mp3',
      outMime: 'audio/mpeg',
      codecLabel: `MP3 ${kbps} kbps`,
      targetBitrateKbps: kbps,
      encodeArgs: [
        '-c:a',
        'libmp3lame',
        '-b:a',
        `${kbps}k`,
        '-ar',
        String(meta.sampleRate),
        '-ac',
        String(meta.channels),
        '-id3v2_version',
        '3',
      ],
    };
  }

  // OGG Vorbis
  if (codec === 'vorbis' || inputExt === 'ogg') {
    const kbps = snapStandardLossyBitrate(meta.bitrateKbps ?? 192, 'vorbis');
    return {
      outExt: 'ogg',
      outMime: 'audio/ogg',
      codecLabel: `OGG ${kbps} kbps`,
      targetBitrateKbps: kbps,
      encodeArgs: [
        '-c:a',
        'libvorbis',
        '-b:a',
        `${kbps}k`,
        '-ar',
        String(meta.sampleRate),
        '-ac',
        String(meta.channels),
      ],
    };
  }

  // Opus
  if (codec === 'opus' || inputExt === 'opus') {
    const kbps = snapStandardLossyBitrate(meta.bitrateKbps ?? 160, 'opus');
    return {
      outExt: 'ogg',
      outMime: 'audio/ogg',
      codecLabel: `Opus ${kbps} kbps`,
      targetBitrateKbps: kbps,
      encodeArgs: ['-c:a', 'libopus', '-b:a', `${kbps}k`, '-ar', '48000', '-ac', String(meta.channels)],
    };
  }

  // Raw ADTS AAC
  if (inputExt === 'aac' && codec === 'aac') {
    const kbps = snapStandardLossyBitrate(meta.bitrateKbps ?? 256, 'aac');
    return {
      outExt: 'aac',
      outMime: 'audio/aac',
      codecLabel: `AAC ${kbps} kbps`,
      targetBitrateKbps: kbps,
      encodeArgs: ['-c:a', 'aac', '-b:a', `${kbps}k`, '-ar', String(meta.sampleRate), '-ac', String(meta.channels)],
    };
  }

  // M4A / AAC / Video-extracted audio / generic container fallback
  const kbps = snapStandardLossyBitrate(meta.bitrateKbps ?? 256, 'aac');
  return {
    outExt: 'm4a',
    outMime: 'audio/mp4',
    codecLabel: `AAC ${kbps} kbps`,
    targetBitrateKbps: kbps,
    encodeArgs: [
      '-c:a',
      'aac',
      '-b:a',
      `${kbps}k`,
      '-ar',
      String(meta.sampleRate),
      '-ac',
      String(meta.channels),
      '-movflags',
      '+faststart',
    ],
  };
}

let trimQueue: Promise<unknown> = Promise.resolve();

function serializeAudioTrim<T>(task: () => Promise<T>): Promise<T> {
  const run = trimQueue.then(task, task);
  trimQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

export async function exportTrimmedAudioAsset(
  musicAsset: MediaAsset,
  startSec: number,
  endSec: number,
  originalDurationSec: number
): Promise<TrimmedAudioExportResult> {
  return serializeAudioTrim(async () => {
    const safeOrigDur = Math.max(0.5, originalDurationSec || musicAsset.duration || endSec);
    const safeStart = Math.max(0, Math.min(safeOrigDur - 0.1, startSec));
    const safeEnd = Math.max(safeStart + 0.1, Math.min(safeOrigDur, endSec));
    const trimDur = Math.max(0.1, safeEnd - safeStart);

    let sourceBlob = musicAsset.blob;
    if (!sourceBlob || sourceBlob.size === 0) {
      if (!musicAsset.objectUrl) {
        throw new Error('Không tìm thấy dữ liệu âm thanh nguồn để xuất.');
      }
      const resp = await fetch(musicAsset.objectUrl);
      if (!resp.ok) {
        throw new Error('Không thể đọc dữ liệu file nhạc nguồn.');
      }
      sourceBlob = await resp.blob();
    }

    const inputExt = getFileExtension(musicAsset.name, musicAsset.mimeType);
    const isVideoSource = (musicAsset.mimeType || '').toLowerCase().startsWith('video/');
    const baseName = sanitizeBaseName(musicAsset.name);
    const rangeTag = `${formatTimeTag(safeStart)}-${formatTimeTag(safeEnd)}`;

    // Fast path: if the full original audio file is selected, return the exact original file untouched
    if (!isVideoSource && safeStart <= 0.02 && safeEnd >= safeOrigDur - 0.02) {
      const approxKbps =
        sourceBlob.size > 0 && safeOrigDur > 0.5
          ? Math.round((sourceBlob.size * 8) / (safeOrigDur * 1000))
          : null;
      return {
        blob: sourceBlob,
        filename: `${baseName}_${rangeTag}.${inputExt}`,
        codec: inputExt.toUpperCase(),
        bitrateKbps: approxKbps,
        durationSec: safeOrigDur,
      };
    }

    const ffmpeg = await getFFmpegInstance();
    const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const inputVfsName = `trim_in_${uid}.${inputExt}`;
    let outputVfsName = '';

    const probeLogs: string[] = [];
    const logListener = ({ message }: { message: string }) => {
      probeLogs.push(message);
    };

    try {
      await ffmpeg.writeFile(inputVfsName, await fetchFile(sourceBlob));

      ffmpeg.on('log', logListener);
      try {
        await ffmpeg.exec(['-hide_banner', '-i', inputVfsName]);
      } catch {
        // Expected non-zero exit without output path
      } finally {
        ffmpeg.off('log', logListener);
      }

      const meta = parseAudioProbeLogs(
        probeLogs,
        inputExt,
        sourceBlob.size,
        safeOrigDur,
        isVideoSource
      );
      const spec = resolveOutputEncodeSpec(meta, inputExt);
      outputVfsName = `trim_out_${uid}.${spec.outExt}`;

      // Hybrid pre-seek + accurate post-seek trim so VBR MP3 and compressed streams cut cleanly at exact timestamps
      const preSeek = Math.max(0, safeStart - 1.0);
      const postSeek = Math.max(0, safeStart - preSeek);

      const execArgs: string[] = ['-hide_banner'];
      if (preSeek > 0.01) {
        execArgs.push('-ss', preSeek.toFixed(3));
      }
      execArgs.push('-i', inputVfsName);
      if (postSeek > 0.005) {
        execArgs.push('-ss', postSeek.toFixed(3));
      }
      execArgs.push(
        '-t',
        trimDur.toFixed(3),
        '-vn',
        '-map',
        '0:a:0',
        ...spec.encodeArgs,
        '-y',
        outputVfsName
      );

      let exitCode = await ffmpeg.exec(execArgs);

      // Fallback to stream copy or AAC M4A at matched bitrate if preferred encoder fails
      if (exitCode !== 0 && !isVideoSource) {
        const copyArgs: string[] = ['-hide_banner'];
        if (safeStart > 0.01) {
          copyArgs.push('-ss', safeStart.toFixed(3));
        }
        copyArgs.push(
          '-i',
          inputVfsName,
          '-t',
          trimDur.toFixed(3),
          '-vn',
          '-c:a',
          'copy',
          '-y',
          `trim_out_copy_${uid}.${inputExt}`
        );
        const copyCode = await ffmpeg.exec(copyArgs);
        if (copyCode === 0) {
          outputVfsName = `trim_out_copy_${uid}.${inputExt}`;
          exitCode = 0;
        }
      }

      if (exitCode !== 0) {
        throw new Error('Không thể cắt và xuất đoạn âm thanh này bằng FFmpeg.');
      }

      const data = await ffmpeg.readFile(outputVfsName);
      if (!(data instanceof Uint8Array) || data.byteLength === 0) {
        throw new Error('Dữ liệu âm thanh xuất ra bị trống.');
      }

      const bufferCopy = new Uint8Array(data.byteLength);
      bufferCopy.set(data);
      const outBlob = new Blob([bufferCopy.buffer], { type: spec.outMime });
      const actualOutExt = outputVfsName.split('.').pop() || spec.outExt;

      return {
        blob: outBlob,
        filename: `${baseName}_${rangeTag}.${actualOutExt}`,
        codec: spec.codecLabel,
        bitrateKbps: spec.targetBitrateKbps,
        durationSec: trimDur,
      };
    } finally {
      const cleanupPaths = [inputVfsName];
      if (outputVfsName) cleanupPaths.push(outputVfsName);
      cleanupPaths.push(`trim_out_copy_${uid}.${inputExt}`);
      for (const path of cleanupPaths) {
        try {
          await ffmpeg.deleteFile(path);
        } catch {
          // ignore cleanup miss
        }
      }
    }
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
