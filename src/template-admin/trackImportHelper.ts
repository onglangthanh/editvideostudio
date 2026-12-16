import { TemplateTrackDefinition } from '../types/template';

export interface TrackImportSpec {
  accept: string;
  formatLabel: string;
  errorMessage: string;
  validate: (file: File) => boolean;
}

export function getTrackImportSpec(track: TemplateTrackDefinition): TrackImportSpec {
  if (track.id === 'track_overlay') {
    return {
      accept: '.png,image/png',
      formatLabel: 'PNG (.png)',
      errorMessage: 'Lớp Logo chỉ hỗ trợ tệp định dạng PNG (.png).',
      validate: (file) => {
        const lower = file.name.toLowerCase();
        return lower.endsWith('.png') || file.type === 'image/png';
      },
    };
  }

  if (track.id === 'track_overlay_fx' || track.kind === 'overlay') {
    return {
      accept: '.mov,video/quicktime',
      formatLabel: 'MOV (.mov)',
      errorMessage: 'Lớp Overlay chỉ hỗ trợ tệp định dạng MOV (.mov).',
      validate: (file) => {
        const lower = file.name.toLowerCase();
        return lower.endsWith('.mov') || file.type === 'video/quicktime';
      },
    };
  }

  if (track.id === 'track_sound' || track.kind === 'audio') {
    return {
      accept: '.mp3,.wav,.ogg,.m4a,.aac,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/aac',
      formatLabel: 'SFX (MP3, WAV, M4A, OGG, AAC)',
      errorMessage: 'Lớp Sound chỉ hỗ trợ tệp âm thanh (MP3, WAV, M4A, OGG, AAC).',
      validate: (file) => {
        const lower = file.name.toLowerCase();
        return (
          /\.(mp3|wav|ogg|m4a|aac)$/i.test(lower) ||
          file.type.startsWith('audio/')
        );
      },
    };
  }

  if (track.id === 'track_audio' || track.kind === 'music') {
    return {
      accept: '.mp3,.wav,audio/mpeg,audio/wav,audio/x-wav',
      formatLabel: 'MP3 / WAV (.mp3, .wav)',
      errorMessage: 'Lớp Music chỉ hỗ trợ tệp định dạng MP3 hoặc WAV (.mp3, .wav).',
      validate: (file) => {
        const lower = file.name.toLowerCase();
        return (
          /\.(mp3|wav)$/i.test(lower) ||
          file.type === 'audio/mpeg' ||
          file.type === 'audio/wav' ||
          file.type === 'audio/x-wav'
        );
      },
    };
  }

  if (track.kind === 'text' || track.id === 'track_text') {
    return {
      accept: '.txt,.ttf,.otf,.woff,.woff2',
      formatLabel: 'Văn bản (.txt) hoặc Font (.ttf, .otf, .woff, .woff2)',
      errorMessage:
        'Lớp Tiêu đề chỉ hỗ trợ tệp văn bản (.txt) hoặc font chữ (.ttf, .otf, .woff, .woff2).',
      validate: (file) => /\.(txt|ttf|otf|woff|woff2)$/i.test(file.name.toLowerCase()),
    };
  }

  if (track.kind === 'effects' || track.id === 'track_effects') {
    return {
      accept: '.cube',
      formatLabel: '3D LUT (.cube)',
      errorMessage: 'Lớp Hiệu ứng chỉ hỗ trợ tệp LUT màu định dạng .cube.',
      validate: (file) => file.name.toLowerCase().endsWith('.cube'),
    };
  }

  return {
    accept: '.mp4,.mov,.webm,.m4v,.png,.jpg,.jpeg,.webp,video/*,image/*',
    formatLabel: 'Video / Ảnh (MP4, MOV, WebM, PNG, JPG, WebP)',
    errorMessage:
      'Lớp Video chỉ hỗ trợ tệp Video (MP4, MOV, WebM) hoặc Ảnh (PNG, JPG, WebP).',
    validate: (file) => {
      const lower = file.name.toLowerCase();
      return (
        file.type.startsWith('video/') ||
        file.type.startsWith('image/') ||
        /\.(mp4|mov|webm|m4v|png|jpg|jpeg|webp)$/i.test(lower)
      );
    },
  };
}
