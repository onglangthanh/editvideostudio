import {
  CaptionWord,
  SubtitleAnimation,
  SubtitleDisplayMode,
  TextAlignment,
  TextShadowConfig,
  TextStrokeLayer,
} from '../types/studio';

export type WhisperModelPreset = 'fast' | 'balanced' | 'high';

export interface WhisperModelInfo {
  preset: WhisperModelPreset;
  modelId: string;
  label: string;
  shortLabel: string;
  description: string;
  approxSizeMb: number;
  recommendedFor: string;
}

export const WHISPER_MODELS: Record<WhisperModelPreset, WhisperModelInfo> = {
  fast: {
    preset: 'fast',
    modelId: 'onnx-community/whisper-tiny_timestamped',
    label: 'Nhanh (Whisper Tiny Multilingual)',
    shortLabel: 'Fast · Tiny',
    description: 'Tải nhanh (~85 MB), phù hợp nháp nhanh hoặc thiết bị cấu hình nhẹ.',
    approxSizeMb: 85,
    recommendedFor: 'Video ngắn, thiết bị di động',
  },
  balanced: {
    preset: 'balanced',
    modelId: 'onnx-community/whisper-base_timestamped',
    label: 'Cân bằng (Whisper Base Multilingual)',
    shortLabel: 'Balanced · Base',
    description: 'Cân bằng tốc độ và độ chính xác dấu tiếng Việt (~145 MB).',
    approxSizeMb: 145,
    recommendedFor: 'Khuyên dùng cho hầu hết video',
  },
  high: {
    preset: 'high',
    modelId: 'onnx-community/whisper-small_timestamped',
    label: 'Chất lượng cao (Whisper Small Multilingual)',
    shortLabel: 'High · Small',
    description: 'Nhận diện tiếng Việt có dấu và câu dài chính xác nhất (~290 MB).',
    approxSizeMb: 290,
    recommendedFor: 'Video chuyên nghiệp, nhiều thuật ngữ',
  },
};

export interface CaptionLanguageOption {
  code: string;
  whisperName?: string;
  label: string;
}

export const CAPTION_LANGUAGES: CaptionLanguageOption[] = [
  { code: 'auto', label: 'Tự động nhận diện (Auto Detect)' },
  { code: 'vi', whisperName: 'vietnamese', label: 'Tiếng Việt (Vietnamese)' },
  { code: 'en', whisperName: 'english', label: 'Tiếng Anh (English)' },
  { code: 'zh', whisperName: 'chinese', label: 'Tiếng Trung (Chinese)' },
  { code: 'ja', whisperName: 'japanese', label: 'Tiếng Nhật (Japanese)' },
  { code: 'ko', whisperName: 'korean', label: 'Tiếng Hàn (Korean)' },
  { code: 'th', whisperName: 'thai', label: 'Tiếng Thái (Thai)' },
  { code: 'fr', whisperName: 'french', label: 'Tiếng Pháp (French)' },
  { code: 'de', whisperName: 'german', label: 'Tiếng Đức (German)' },
  { code: 'es', whisperName: 'spanish', label: 'Tiếng Tây Ban Nha (Spanish)' },
];

export type TranscriptionStage =
  | 'idle'
  | 'downloading_model'
  | 'loading_model'
  | 'extracting_audio'
  | 'transcribing'
  | 'aligning'
  | 'generating'
  | 'completed'
  | 'cancelled'
  | 'error';

export const STAGE_LABELS: Record<TranscriptionStage, string> = {
  idle: 'Sẵn sàng',
  downloading_model: 'Downloading AI Model',
  loading_model: 'Loading AI Model',
  extracting_audio: 'Extracting Audio',
  transcribing: 'Transcribing Audio',
  aligning: 'Aligning Words',
  generating: 'Generating Subtitles',
  completed: 'Completed',
  cancelled: 'Cancelled',
  error: 'Error',
};

export const STAGE_LABELS_VI: Record<TranscriptionStage, string> = {
  idle: 'Sẵn sàng nhận diện giọng nói',
  downloading_model: 'Đang tải mô hình AI Whisper...',
  loading_model: 'Đang nạp mô hình AI vào bộ nhớ...',
  extracting_audio: 'Đang trích xuất & chuẩn hóa âm thanh 16kHz...',
  transcribing: 'Đang nhận diện giọng nói trên trình duyệt...',
  aligning: 'Đang căn chỉnh mốc thời gian từng từ...',
  generating: 'Đang tạo các đoạn phụ đề...',
  completed: 'Hoàn tất tạo phụ đề!',
  cancelled: 'Đã hủy quá trình nhận diện.',
  error: 'Không thể hoàn thành nhận diện.',
};

export type AutoCaptionErrorCode =
  | 'empty_audio'
  | 'network'
  | 'webgpu'
  | 'wasm'
  | 'oom'
  | 'cancelled'
  | 'unknown';

export class AutoCaptionError extends Error {
  constructor(
    public readonly code: AutoCaptionErrorCode,
    message: string
  ) {
    super(message);
    this.name = 'AutoCaptionError';
  }
}

export interface SubtitleSegment {
  id: string;
  text: string;
  start: number;
  end: number;
  words: CaptionWord[];
  language?: string;
  confidence: number | null;
  hasMissingWordTimestamps?: boolean;
}

export interface SubtitleStyleConfig {
  displayMode: SubtitleDisplayMode;
  fontFamily: string;
  fontSize: number; // relative to 1080p height
  fontWeight: '400' | '500' | '600' | '700' | '800';
  color: string;
  highlightColor: string;
  highlightBgColor: string;
  highlightScale: number; // 1.0..1.35
  backgroundColor: string;
  backgroundOpacity: number; // 0..1
  lineHeight: number; // 1.15..1.9
  animation: SubtitleAnimation;
  x: number; // 0..100
  y: number; // 0..100
  maxWidthPercent: number; // 20..95
  textAlign: TextAlignment;
  fadeIn: number;
  fadeOut: number;
  strokes: TextStrokeLayer[];
  textShadow: TextShadowConfig;
}

export const DEFAULT_SUBTITLE_STYLE: SubtitleStyleConfig = {
  displayMode: 'karaoke',
  fontFamily: 'Be Vietnam Pro',
  fontSize: 44,
  fontWeight: '700',
  color: '#F5F5F7',
  highlightColor: '#D4A359',
  highlightBgColor: '',
  highlightScale: 1.12,
  backgroundColor: '#0B0C0E',
  backgroundOpacity: 0.72,
  lineHeight: 1.38,
  animation: 'pop',
  x: 50,
  y: 84,
  maxWidthPercent: 86,
  textAlign: 'center',
  fadeIn: 0.08,
  fadeOut: 0.08,
  strokes: [],
  textShadow: {
    enabled: true,
    color: '#000000',
    opacity: 0.65,
    blur: 6,
    offsetX: 0,
    offsetY: 2,
  },
};

export interface AudioChunkSlice {
  chunkIndex: number;
  totalChunks: number;
  startTimeSec: number;
  endTimeSec: number;
  samples: Float32Array;
}

export interface WhisperRawWordChunk {
  text: string;
  timestamp: [number | null, number | null] | null;
  confidence?: number | null;
}

export interface ChunkTranscriptionResult {
  chunkIndex: number;
  startTimeSec: number;
  endTimeSec: number;
  text: string;
  words: WhisperRawWordChunk[];
  detectedLanguage?: string;
}

export type ExecutionBackend = 'webgpu' | 'wasm';

export interface TranscriptionProgressUpdate {
  stage: TranscriptionStage;
  stageLabel: string;
  /** Exact percent 0..100 when measurable, or null when processing indeterminately */
  percent: number | null;
  backend?: ExecutionBackend;
  detailText?: string;
  downloadedBytes?: number;
  totalBytes?: number;
  chunkIndex?: number;
  totalChunks?: number;
}

export interface WorkerTranscribePayload {
  type: 'transcribe';
  runId: string;
  modelPreset: WhisperModelPreset;
  languageCode: string;
  chunks: Array<{
    chunkIndex: number;
    totalChunks: number;
    startTimeSec: number;
    endTimeSec: number;
    samples: Float32Array;
  }>;
}

export interface WorkerCancelPayload {
  type: 'cancel';
  runId?: string;
}

export interface WorkerDisposePayload {
  type: 'dispose';
}

export type TranscriptionWorkerInbound =
  | WorkerTranscribePayload
  | WorkerCancelPayload
  | WorkerDisposePayload;

export type TranscriptionWorkerOutbound =
  | {
      type: 'progress';
      runId: string;
      update: TranscriptionProgressUpdate;
    }
  | {
      type: 'backend_fallback';
      runId: string;
      from: ExecutionBackend;
      to: ExecutionBackend;
      reason: string;
    }
  | {
      type: 'completed';
      runId: string;
      backend: ExecutionBackend;
      modelId: string;
      detectedLanguage?: string;
      chunkResults: ChunkTranscriptionResult[];
    }
  | {
      type: 'cancelled';
      runId: string;
    }
  | {
      type: 'disposed';
    }
  | {
      type: 'error';
      runId: string;
      code: AutoCaptionErrorCode;
      message: string;
    };
