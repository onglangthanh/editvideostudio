export type VoiceStatus = 'testing' | 'approved' | 'archived';

export type VoiceProvider = 'google_gemini';

export type VoiceSourceType = 'prebuilt' | 'custom';

export interface VoicePronunciationRule {
  id: string;
  term: string;
  spokenForm: string;
  note?: string;
}

export interface VoicePronunciationConfig {
  glossary: VoicePronunciationRule[];
}

export interface VoiceSupportedParams {
  speakingRate: number; // 0.5 - 2.0 (informational / prompt guidance if provider lacks native float)
  pitch: number; // -10 to +10
  volumeGainDb: number; // -6 to +6
  allowStyleOverride: boolean;
  supportsVoiceDesign: boolean;
  supportsMultiSpeaker: boolean;
}

export interface VoiceConfigVersionSnapshot {
  version: number;
  modelId: string;
  voiceId: string;
  language: string;
  approvedStylePrompt: string;
  pronunciationConfig: VoicePronunciationConfig;
  supportedParams: VoiceSupportedParams;
  updatedAt: number;
  updatedBy: string;
  note?: string;
}

export interface VoiceLibraryEntry {
  voiceLibraryId: string; // Immutable internal ID; never changes on rename
  displayName: string; // Admin-editable display name (never used for API dispatch)
  description: string;
  provider: VoiceProvider;
  voiceSourceType: VoiceSourceType;
  providerResourceId?: string; // Exact provider resource ID for custom voices; never auto-deleted on archive
  modelId: string; // Exact API model ID (e.g. 'gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts')
  voiceId: string; // Exact API voice ID (e.g. 'Charon', 'Kore', 'Puck', 'Fenrir', 'Zephyr')
  language: string; // e.g. 'vi-VN', 'en-US', 'multi'
  supportedParams: VoiceSupportedParams;
  approvedStylePrompt: string;
  pronunciationConfig: VoicePronunciationConfig;
  configVersion: number;
  configVersions: VoiceConfigVersionSnapshot[];
  status: VoiceStatus;
  isAvailable: boolean;
  unavailableReason?: string;
  sampleAudioUrl?: string;
  sampleText?: string;
  sampleDurationSec?: number;
  sampleGeneratedAt?: number;
  createdAt: number;
  approvedAt?: number;
  updatedAt: number;
  archivedAt?: number;
  createdBy: string;
  updatedBy: string;
  approvedBy?: string;
}

export interface ProjectVoiceDefaultRecord {
  projectId: string;
  projectName: string;
  voiceLibraryId: string;
  updatedAt: number;
  updatedBy: string;
}

export interface VoiceDefaultsConfig {
  globalDefaultVoiceLibraryId: string | null;
  projectDefaults: Record<string, ProjectVoiceDefaultRecord>;
  updatedAt: number;
  updatedBy: string;
}

export interface VoiceSceneSegmentRef {
  sceneIndex?: number;
  label?: string;
  text: string;
  startSec?: number;
  endSec?: number;
}

export interface VoiceConfigurationSnapshot {
  snapshotId: string;
  projectId: string;
  projectName: string;
  planId?: string;
  contentRef?: string;
  voiceLibraryId: string;
  voiceDisplayNameAtCreation: string;
  provider: VoiceProvider;
  voiceSourceType: VoiceSourceType;
  providerResourceId?: string;
  modelId: string;
  voiceId: string;
  configVersion: number;
  approvedStylePromptUsed: string;
  customStyleNoteUsed?: string;
  pronunciationConfigUsed: VoicePronunciationConfig;
  paramsUsed: {
    speakingRate: number;
    pitch: number;
    volumeGainDb: number;
  };
  inputText: string;
  preparedText: string;
  sceneSegments?: VoiceSceneSegmentRef[];
  createdAt: number;
  createdBy: string;
  result: {
    status: 'success' | 'error';
    format: 'wav';
    sampleRateHz?: number;
    durationSec?: number;
    sizeBytes?: number;
    audioUrl?: string;
    errorMessage?: string;
  };
}

export type VoiceAuditAction =
  | 'create'
  | 'test_tts'
  | 'update'
  | 'approve'
  | 'suspend'
  | 'archive'
  | 'restore'
  | 'set_global_default'
  | 'clear_global_default'
  | 'set_project_default'
  | 'clear_project_default'
  | 'generate_sample';

export interface VoiceAuditLogEntry {
  id: string;
  timestamp: number;
  actorId: string;
  actorUsername: string;
  actorName: string;
  action: VoiceAuditAction;
  voiceLibraryId?: string;
  projectId?: string;
  summary: string;
  details?: Record<string, unknown>;
}

export interface TtsCapabilityModelStatus {
  modelId: string;
  label: string;
  available: boolean;
  description: string;
  errorMessage?: string;
}

export interface TtsCapabilitiesReport {
  geminiConfigured: boolean;
  checkedAt: number;
  models: TtsCapabilityModelStatus[];
  prebuiltVoices: Array<{
    voiceId: string;
    label: string;
    hint: string;
  }>;
  supportsCustomVoices: boolean;
  customVoiceNote: string;
}

export interface PreparedTtsTextResult {
  preparedText: string;
  changeNotes: string[];
  hardWordsSuggestions: Array<{
    term: string;
    suggestedReading: string;
    reason: string;
  }>;
}

export interface ResolvedVoiceSelection {
  voice: VoiceLibraryEntry | null;
  source: 'explicit' | 'project_default' | 'global_default' | 'none';
  unavailableReason?: string;
  blockedVoiceId?: string;
}

export const GEMINI_TTS_MODELS: Array<{
  id: string;
  label: string;
  summary: string;
  supportsVoiceDesign: boolean;
}> = [
  {
    id: 'gemini-3.8-flash-lite-tts',
    label: 'Gemini 3.8 Flash Lite TTS',
    summary: 'Tốc độ cao, tối ưu chi phí, phù hợp thuyết minh & đọc bài viết chuẩn.',
    supportsVoiceDesign: false,
  },
  {
    id: 'gemini-3.8-flash-tts',
    label: 'Gemini 3.8 Flash TTS',
    summary: 'Model flagship hỗ trợ Voice Design, biểu cảm sâu và điều hướng phong cách chi tiết.',
    supportsVoiceDesign: true,
  },
];

export const GEMINI_PREBUILT_VOICES: Array<{
  voiceId: string;
  label: string;
  hint: string;
}> = [
  { voiceId: 'Charon', label: 'Charon', hint: 'Trầm ấm, điềm đạm, phù hợp tin tức & doanh nghiệp' },
  { voiceId: 'Kore', label: 'Kore', hint: 'Nữ rõ nét, cân bằng, phù hợp thuyết minh sản phẩm' },
  { voiceId: 'Puck', label: 'Puck', hint: 'Năng động, sáng, phù hợp video ngắn mạng xã hội' },
  { voiceId: 'Fenrir', label: 'Fenrir', hint: 'Mạnh mẽ, dứt khoát, nhấn mạnh uy tín kỹ thuật' },
  { voiceId: 'Zephyr', label: 'Zephyr', hint: 'Nhẹ nhàng, tự nhiên, thân thiện tư vấn khách hàng' },
];

export const VOICE_LANGUAGE_OPTIONS: Array<{ id: string; label: string }> = [
  { id: 'vi-VN', label: 'Tiếng Việt (vi-VN)' },
  { id: 'en-US', label: 'Tiếng Anh (en-US)' },
  { id: 'multi', label: 'Đa ngôn ngữ (Multi)' },
];

export function estimateReadingDurationSec(text: string): number {
  const words = text
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  if (words === 0) return 0;
  // Average Vietnamese narration pace ~ 2.4 words/sec (~145 wpm)
  return Math.max(1, Math.round((words / 2.4) * 10) / 10);
}

/**
 * Resolves the active voice using strict priority order (Section IV.3):
 * 1. Explicit current selection
 * 2. Project-specific default
 * 3. App-wide global default
 * 4. None (requires user selection; never auto-substitutes archived/missing voices)
 */
export function resolveActiveVoiceSelection(params: {
  explicitVoiceLibraryId: string | null;
  projectId: string;
  approvedVoices: VoiceLibraryEntry[];
  defaults: VoiceDefaultsConfig;
  allKnownVoicesForNotice?: VoiceLibraryEntry[];
}): ResolvedVoiceSelection {
  const {
    explicitVoiceLibraryId,
    projectId,
    approvedVoices,
    defaults,
    allKnownVoicesForNotice = [],
  } = params;

  const approvedById = new Map(approvedVoices.map((v) => [v.voiceLibraryId, v]));
  const knownById = new Map(allKnownVoicesForNotice.map((v) => [v.voiceLibraryId, v]));

  if (explicitVoiceLibraryId) {
    const matched = approvedById.get(explicitVoiceLibraryId);
    if (matched && matched.isAvailable) {
      return { voice: matched, source: 'explicit' };
    }
    const stale = knownById.get(explicitVoiceLibraryId);
    return {
      voice: null,
      source: 'none',
      blockedVoiceId: explicitVoiceLibraryId,
      unavailableReason: stale
        ? `Giọng "${stale.displayName}" (${stale.voiceLibraryId}) hiện ở trạng thái "${
            stale.status === 'archived' ? 'Đã lưu trữ' : 'Chưa phê duyệt'
          }" hoặc không còn khả dụng. Vui lòng chọn giọng đã phê duyệt khác.`
        : `Giọng được chọn (${explicitVoiceLibraryId}) không còn tồn tại hoặc chưa được phê duyệt.`,
    };
  }

  const projectDefault = defaults.projectDefaults[projectId];
  if (projectDefault?.voiceLibraryId) {
    const matched = approvedById.get(projectDefault.voiceLibraryId);
    if (matched && matched.isAvailable) {
      return { voice: matched, source: 'project_default' };
    }
    return {
      voice: null,
      source: 'none',
      blockedVoiceId: projectDefault.voiceLibraryId,
      unavailableReason: `Giọng mặc định riêng của dự án (${projectDefault.voiceLibraryId}) đã bị lưu trữ hoặc không còn khả dụng. Hệ thống không tự thay giọng khác — vui lòng chọn lại giọng đã phê duyệt.`,
    };
  }

  if (defaults.globalDefaultVoiceLibraryId) {
    const matched = approvedById.get(defaults.globalDefaultVoiceLibraryId);
    if (matched && matched.isAvailable) {
      return { voice: matched, source: 'global_default' };
    }
    return {
      voice: null,
      source: 'none',
      blockedVoiceId: defaults.globalDefaultVoiceLibraryId,
      unavailableReason: `Giọng mặc định chung (${defaults.globalDefaultVoiceLibraryId}) không còn ở trạng thái Đã phê duyệt. Vui lòng chọn một giọng đã phê duyệt.`,
    };
  }

  return {
    voice: null,
    source: 'none',
  };
}
