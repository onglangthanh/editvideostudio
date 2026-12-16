import { FFmpeg } from '@ffmpeg/ffmpeg';
import { toBlobURL } from '@ffmpeg/util';

let ffmpegInstance: FFmpeg | null = null;
let loadPromise: Promise<FFmpeg> | null = null;
let cachedCoreURL: string | null = null;
let cachedWasmURL: string | null = null;

export async function getFFmpegInstance(
  onLog?: (message: string) => void
): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) {
    return ffmpegInstance;
  }

  if (loadPromise) {
    return loadPromise;
  }

  loadPromise = (async () => {
    const ffmpeg = new FFmpeg();
    if (onLog) {
      ffmpeg.on('log', ({ message }) => onLog(message));
    }

    if (!cachedCoreURL) {
      cachedCoreURL = await toBlobURL('/ffmpeg/ffmpeg-core.js', 'text/javascript');
    }
    if (!cachedWasmURL) {
      cachedWasmURL = await toBlobURL('/ffmpeg/ffmpeg-core.wasm', 'application/wasm');
    }

    await ffmpeg.load({
      coreURL: cachedCoreURL,
      wasmURL: cachedWasmURL,
    });

    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    ffmpegInstance = null;
    throw err;
  }
}

export function terminateFFmpegInstance(): void {
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // ignore
    }
  }
  ffmpegInstance = null;
  loadPromise = null;
}

export async function probeVfsFileHasAudio(
  ffmpeg: FFmpeg,
  vfsFileName: string
): Promise<boolean> {
  const logs: string[] = [];
  const handler = ({ message }: { message: string }) => {
    logs.push(message);
  };
  ffmpeg.on('log', handler);
  try {
    await ffmpeg.exec(['-hide_banner', '-i', vfsFileName]);
  } catch {
    // Expected non-zero exit when no output file specified
  } finally {
    ffmpeg.off('log', handler);
  }
  return logs.some((line) => /Stream #\d+:\d+.*Audio:/i.test(line));
}
