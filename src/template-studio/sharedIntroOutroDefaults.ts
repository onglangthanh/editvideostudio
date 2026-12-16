import {
  MediaAsset,
  OverlayClip,
  TextClip,
  TimelineClip,
  VideoClip,
} from '../types/studio';
import {
  BrandLogoAsset,
  SharedIntroOutroConfig,
} from '../types/template';
import { generateId, roundTime } from '../utils/timecode';

export const DEFAULT_SHARED_INTRO_OUTRO: SharedIntroOutroConfig = {
  companyName: 'THIỆN LINH PLYWOOD',
  tagline: 'Ván ép công nghiệp chuẩn mực · Bền vững cùng công trình',
  website: 'thienlinhplywood.vn',
  hotline: '0913 084 289',
  introDuration: 3.5,
  outroDuration: 4.5,
  introTransition: 'fade',
  outroTransition: 'dissolve',
  backgroundColor: '#0E1014',
  accentColor: '#D4A359',
  watermarkDefaultX: 86,
  watermarkDefaultY: 11,
  watermarkDefaultScale: 18,
  watermarkDefaultOpacity: 0.9,
};

export function brandLogoToMediaAsset(logo: BrandLogoAsset): MediaAsset {
  return {
    id: `brandlogo_${logo.id}`,
    name: logo.name,
    type: 'image',
    mimeType: logo.mimeType || 'image/png',
    size: logo.size,
    duration: 5,
    width: logo.width,
    height: logo.height,
    thumbnailUrl: logo.objectUrl,
    objectUrl: logo.objectUrl,
    blob: logo.blob,
    createdAt: logo.createdAt,
    isBrandAsset: true,
  };
}

const ambientMusicAssetCache = new Map<number, MediaAsset>();

/**
 * Generates a gentle, clean stereo ambient WAV background track for templates
 * when the admin has not uploaded a custom MP3/WAV track yet.
 * Cached by duration so live template edits (e.g. typing text) never re-synthesize WAV audio.
 */
export function createTemplateAmbientMusicAsset(durationSec: number): MediaAsset {
  const safeDur = Math.max(8, Math.min(90, Math.ceil(durationSec)));
  const cached = ambientMusicAssetCache.get(safeDur);
  if (cached) {
    return cached;
  }

  const sampleRate = 22050;
  const numChannels = 2;
  const numSamples = safeDur * sampleRate;
  const bytesPerSample = 2;
  const dataSize = numSamples * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Warm D-major / A-major corporate progression (subtle ambient pad)
  const chords = [
    [146.83, 220.0, 293.66, 369.99], // Dmaj7 warmth
    [196.0, 246.94, 293.66, 369.99], // Gmaj7
    [110.0, 164.81, 220.0, 277.18], // A major
    [146.83, 220.0, 293.66, 440.0], // D sus/resolve
  ];

  let offset = 44;
  const chordLen = 4.0;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / chordLen) % chords.length;
    const notes = chords[chordIdx];
    const chordPhase = (t % chordLen) / chordLen;
    const padEnv = Math.sin(Math.PI * Math.min(1, chordPhase * 1.15)) * 0.45 + 0.55;

    let sampleVal = 0;
    for (let n = 0; n < notes.length; n++) {
      const freq = notes[n];
      sampleVal += Math.sin(2 * Math.PI * freq * t + n * 0.4) * (0.28 / notes.length);
    }

    // Subtle rhythmic pulse every 0.5s
    const beatPulse = 0.85 + 0.15 * Math.sin(2 * Math.PI * 2 * t);
    // Smooth fade in/out
    const edgeFade =
      t < 1.2 ? t / 1.2 : t > safeDur - 1.5 ? Math.max(0, (safeDur - t) / 1.5) : 1;

    const finalAmp = sampleVal * padEnv * beatPulse * edgeFade * 0.28;
    const int16L = Math.max(-32767, Math.min(32767, Math.round(finalAmp * 32767)));
    const int16R = Math.max(
      -32767,
      Math.min(32767, Math.round((finalAmp * 0.96 + Math.sin(2 * Math.PI * 0.5 * t) * 0.01) * 32767))
    );
    view.setInt16(offset, int16L, true);
    view.setInt16(offset + 2, int16R, true);
    offset += 4;
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  const objectUrl = URL.createObjectURL(blob);

  const asset: MediaAsset = {
    id: 'media_tpl_ambient_music',
    name: 'Nhạc nền Doanh nghiệp Thiện Linh (Mặc định)',
    type: 'audio',
    mimeType: 'audio/wav',
    size: blob.size,
    duration: safeDur,
    waveformPeaks: Array.from({ length: 48 }, (_, idx) => 0.35 + ((idx * 5) % 9) * 0.05),
    objectUrl,
    blob,
    createdAt: Date.now(),
    isBrandAsset: true,
  };
  ambientMusicAssetCache.set(safeDur, asset);
  return asset;
}

export function buildSharedIntroTimelineClips(options: {
  config: SharedIntroOutroConfig;
  logoMedia?: MediaAsset;
  startAt: number;
  durationOverride?: number;
  titleOverride?: string;
  aspectRatio: '16:9' | '9:16' | '4:5' | '1:1';
  locked?: boolean;
  idPrefix?: string;
}): TimelineClip[] {
  const {
    config,
    logoMedia,
    startAt,
    durationOverride,
    titleOverride,
    aspectRatio,
    locked = true,
    idPrefix,
  } = options;
  const makeId = (suffix: string) => (idPrefix ? `${idPrefix}_${suffix}` : generateId(suffix));
  const duration = roundTime(Math.max(0.5, Math.min(60, durationOverride ?? config.introDuration)));
  const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
  const leadDelay = roundTime(Math.min(0.15, duration * 0.15));
  const logoDur = roundTime(Math.max(0.35, duration - leadDelay));
  const tagDelay = roundTime(Math.min(0.45, duration * 0.25));
  const tagDur = roundTime(Math.max(0.3, duration - tagDelay - Math.min(0.1, duration * 0.08)));

  const clips: TimelineClip[] = [];

  const bgClip: VideoClip = {
    id: makeId('intro_bg'),
    trackId: 'track_video',
    type: 'video',
    name: 'Intro Thiện Linh',
    startTime: roundTime(startAt),
    duration,
    inPoint: 0,
    outPoint: duration,
    volume: 0,
    muted: true,
    fit: 'cover',
    transitionIn: 'none',
    transitionDuration: Math.min(0.4, duration * 0.3),
    fadeIn: Math.min(0.35, duration * 0.25),
    fadeOut: Math.min(0.25, duration * 0.2),
    backgroundColor: config.backgroundColor || '#0E1014',
    locked,
  };
  clips.push(bgClip);

  if (logoMedia) {
    const logoClip: OverlayClip = {
      id: makeId('intro_logo'),
      trackId: 'track_overlay',
      type: 'overlay',
      name: 'Logo Intro',
      mediaId: logoMedia.id,
      startTime: roundTime(startAt + leadDelay),
      duration: logoDur,
      inPoint: 0,
      outPoint: logoDur,
      x: 50,
      y: isVertical ? 38 : 36,
      scale: isVertical ? 56 : 36,
      opacity: 1,
      fadeIn: Math.min(0.45, logoDur * 0.3),
      fadeOut: Math.min(0.3, logoDur * 0.25),
      locked,
    };
    clips.push(logoClip);
  } else {
    const companyHeading: TextClip = {
      id: makeId('intro_brand_txt'),
      trackId: 'track_text',
      type: 'text',
      name: 'Tên doanh nghiệp Intro',
      startTime: roundTime(startAt + leadDelay),
      duration: logoDur,
      inPoint: 0,
      outPoint: logoDur,
      text: config.companyName,
      presetId: 'main_title',
      fontFamily: 'Plus Jakarta Sans',
      fontSize: isVertical ? 50 : 60,
      fontWeight: '700',
      color: '#F5F5F7',
      textAlign: 'center',
      x: 50,
      y: isVertical ? 40 : 38,
      maxWidthPercent: 86,
      backgroundColor: '#0B0C0E',
      backgroundOpacity: 0,
      opacity: 1,
      fadeIn: Math.min(0.45, logoDur * 0.3),
      fadeOut: Math.min(0.3, logoDur * 0.25),
      locked,
    };
    clips.push(companyHeading);
  }

  const taglineText: TextClip = {
    id: makeId('intro_sub'),
    trackId: 'track_text',
    type: 'text',
    name: 'Tiêu đề Intro',
    startTime: roundTime(startAt + tagDelay),
    duration: tagDur,
    inPoint: 0,
    outPoint: tagDur,
    text: titleOverride || config.tagline,
    presetId: 'subtitle',
    fontFamily: 'Be Vietnam Pro',
    fontSize: isVertical ? 34 : 36,
    fontWeight: '600',
    color: config.accentColor || '#D4A359',
    textAlign: 'center',
    x: 50,
    y: isVertical ? 56 : logoMedia ? 64 : 56,
    maxWidthPercent: isVertical ? 88 : 80,
    backgroundColor: '#0B0C0E',
    backgroundOpacity: 0,
    opacity: 1,
    fadeIn: Math.min(0.45, tagDur * 0.3),
    fadeOut: Math.min(0.3, tagDur * 0.25),
    locked,
  };
  clips.push(taglineText);

  return clips;
}

export function buildSharedOutroTimelineClips(options: {
  config: SharedIntroOutroConfig;
  logoMedia?: MediaAsset;
  startAt: number;
  durationOverride?: number;
  subtitleOverride?: string;
  aspectRatio: '16:9' | '9:16' | '4:5' | '1:1';
  locked?: boolean;
  idPrefix?: string;
}): TimelineClip[] {
  const {
    config,
    logoMedia,
    startAt,
    durationOverride,
    subtitleOverride,
    aspectRatio,
    locked = true,
    idPrefix,
  } = options;
  const makeId = (suffix: string) => (idPrefix ? `${idPrefix}_${suffix}` : generateId(suffix));
  const duration = roundTime(Math.max(0.5, Math.min(60, durationOverride ?? config.outroDuration)));
  const isVertical = aspectRatio === '9:16' || aspectRatio === '4:5';
  const contactDelay = roundTime(Math.min(0.25, duration * 0.15));
  const contactDur = roundTime(Math.max(0.3, duration - contactDelay - Math.min(0.1, duration * 0.08)));

  const clips: TimelineClip[] = [];

  const bgClip: VideoClip = {
    id: makeId('outro_bg'),
    trackId: 'track_video',
    type: 'video',
    name: 'Outro Thiện Linh',
    startTime: roundTime(startAt),
    duration,
    inPoint: 0,
    outPoint: duration,
    volume: 0,
    muted: true,
    fit: 'cover',
    transitionIn: config.outroTransition || 'dissolve',
    transitionDuration: Math.min(0.5, duration * 0.3),
    fadeIn: 0,
    fadeOut: Math.min(0.45, duration * 0.3),
    backgroundColor: config.backgroundColor || '#0E1014',
    locked,
  };
  clips.push(bgClip);

  if (logoMedia) {
    const logoClip: OverlayClip = {
      id: makeId('outro_logo'),
      trackId: 'track_overlay',
      type: 'overlay',
      name: 'Logo Outro',
      mediaId: logoMedia.id,
      startTime: roundTime(startAt),
      duration,
      inPoint: 0,
      outPoint: duration,
      x: 50,
      y: isVertical ? 32 : 31,
      scale: isVertical ? 54 : 34,
      opacity: 1,
      fadeIn: Math.min(0.45, duration * 0.3),
      fadeOut: Math.min(0.45, duration * 0.3),
      locked,
    };
    clips.push(logoClip);
  }

  const contactText: TextClip = {
    id: makeId('outro_contact'),
    trackId: 'track_text',
    type: 'text',
    name: 'Thông tin liên hệ Outro',
    startTime: roundTime(startAt + contactDelay),
    duration: contactDur,
    inPoint: 0,
    outPoint: contactDur,
    text:
      subtitleOverride ||
      `${config.companyName}\nWebsite: ${config.website}\nHotline: ${config.hotline}`,
    presetId: 'contact_info',
    fontFamily: 'Be Vietnam Pro',
    fontSize: isVertical ? 32 : 34,
    fontWeight: '600',
    color: '#F5F5F7',
    textAlign: 'center',
    x: 50,
    y: logoMedia ? (isVertical ? 58 : 64) : 50,
    maxWidthPercent: isVertical ? 88 : 84,
    backgroundColor: '#1B1E25',
    backgroundOpacity: 0.72,
    opacity: 1,
    fadeIn: Math.min(0.45, contactDur * 0.3),
    fadeOut: Math.min(0.45, contactDur * 0.3),
    locked,
  };
  clips.push(contactText);

  return clips;
}
