import { getBackendAuthHeaders } from '../template-studio/templateRepository';
import type {
  PreparedTtsTextResult,
  TtsCapabilitiesReport,
  VoiceAuditLogEntry,
  VoiceConfigurationSnapshot,
  VoiceDefaultsConfig,
  VoiceLibraryEntry,
  VoicePronunciationConfig,
  VoiceSceneSegmentRef,
  VoiceStatus,
  VoiceSupportedParams,
} from './types';

export interface DefaultConflictPayload {
  code: 'DEFAULT_VOICE_CONFLICT';
  message: string;
  isGlobalDefault: boolean;
  affectedProjects: Array<{
    projectId: string;
    projectName: string;
    voiceLibraryId: string;
    updatedAt: number;
    updatedBy: string;
  }>;
}

export class VoiceApiError extends Error {
  status: number;
  code?: string;
  conflict?: DefaultConflictPayload;

  constructor(
    message: string,
    status = 500,
    code?: string,
    conflict?: DefaultConflictPayload
  ) {
    super(message);
    this.name = 'VoiceApiError';
    this.status = status;
    this.code = code;
    this.conflict = conflict;
  }
}

async function parseApiJson<T>(res: Response, fallbackError: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (data.code === 'DEFAULT_VOICE_CONFLICT') {
      throw new VoiceApiError(
        String(data.message || fallbackError),
        res.status,
        'DEFAULT_VOICE_CONFLICT',
        data as unknown as DefaultConflictPayload
      );
    }
    throw new VoiceApiError(
      String(data.error || data.message || fallbackError),
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }
  return data as T;
}

export interface ApprovedVoiceLibraryResponse {
  ok: boolean;
  voices: VoiceLibraryEntry[];
  defaults: VoiceDefaultsConfig;
  defaultDiagnostics: {
    globalDefaultStatus: VoiceStatus | null;
    globalDefaultAvailable: boolean | null;
    projectDefaultStatus: VoiceStatus | null;
    projectDefaultAvailable: boolean | null;
  };
}

export async function fetchApprovedVoiceLibrary(
  projectId?: string
): Promise<ApprovedVoiceLibraryResponse> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const res = await fetch(`/api/voice-library${qs}`, {
    method: 'GET',
    credentials: 'include',
    headers: getBackendAuthHeaders(),
  });
  return parseApiJson<ApprovedVoiceLibraryResponse>(
    res,
    'Không thể tải danh sách giọng đọc đã phê duyệt.'
  );
}

export interface AdminVoiceLibraryResponse {
  ok: boolean;
  voices: VoiceLibraryEntry[];
  defaults: VoiceDefaultsConfig;
  auditLogs: VoiceAuditLogEntry[];
}

export async function fetchAdminVoiceLibrary(): Promise<AdminVoiceLibraryResponse> {
  const res = await fetch('/api/voice-library/admin', {
    method: 'GET',
    credentials: 'include',
    headers: getBackendAuthHeaders(),
  });
  return parseApiJson<AdminVoiceLibraryResponse>(
    res,
    'Không thể tải Voice Library quản trị.'
  );
}

export async function fetchTtsCapabilities(): Promise<TtsCapabilitiesReport> {
  const res = await fetch('/api/tts/capabilities', {
    method: 'GET',
    credentials: 'include',
    headers: getBackendAuthHeaders(),
  });
  return parseApiJson<TtsCapabilitiesReport>(
    res,
    'Không thể kiểm tra năng lực Gemini TTS.'
  );
}

export async function createVoiceEntry(payload: {
  displayName: string;
  description?: string;
  provider?: 'google_gemini';
  voiceSourceType?: 'prebuilt' | 'custom';
  providerResourceId?: string;
  modelId: string;
  voiceId: string;
  language?: string;
  approvedStylePrompt?: string;
  pronunciationConfig?: VoicePronunciationConfig;
  supportedParams?: Partial<VoiceSupportedParams>;
  approveImmediately?: boolean;
}): Promise<VoiceLibraryEntry> {
  const res = await fetch('/api/voice-library', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ ok: boolean; voice: VoiceLibraryEntry }>(
    res,
    'Không thể tạo bản ghi giọng đọc mới.'
  );
  return data.voice;
}

export async function updateVoiceEntry(
  voiceLibraryId: string,
  patch: Partial<{
    displayName: string;
    description: string;
    modelId: string;
    voiceId: string;
    voiceSourceType: 'prebuilt' | 'custom';
    providerResourceId: string;
    language: string;
    approvedStylePrompt: string;
    pronunciationConfig: VoicePronunciationConfig;
    supportedParams: Partial<VoiceSupportedParams>;
    isAvailable: boolean;
    unavailableReason: string;
    versionNote: string;
  }>
): Promise<VoiceLibraryEntry> {
  const res = await fetch(`/api/voice-library/${encodeURIComponent(voiceLibraryId)}`, {
    method: 'PATCH',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(patch),
  });
  const data = await parseApiJson<{ ok: boolean; voice: VoiceLibraryEntry }>(
    res,
    'Không thể cập nhật cấu hình giọng.'
  );
  return data.voice;
}

export async function approveVoiceEntry(
  voiceLibraryId: string
): Promise<VoiceLibraryEntry> {
  const res = await fetch(
    `/api/voice-library/${encodeURIComponent(voiceLibraryId)}/approve`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({}),
    }
  );
  const data = await parseApiJson<{ ok: boolean; voice: VoiceLibraryEntry }>(
    res,
    'Không thể phê duyệt giọng đọc.'
  );
  return data.voice;
}

export async function suspendVoiceEntry(
  voiceLibraryId: string
): Promise<VoiceLibraryEntry> {
  const res = await fetch(
    `/api/voice-library/${encodeURIComponent(voiceLibraryId)}/suspend`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({}),
    }
  );
  const data = await parseApiJson<{ ok: boolean; voice: VoiceLibraryEntry }>(
    res,
    'Không thể tạm ngừng giọng đọc.'
  );
  return data.voice;
}

export async function archiveVoiceEntry(
  voiceLibraryId: string,
  options?: {
    confirmArchive?: boolean;
    replacementVoiceLibraryId?: string | null;
  }
): Promise<{ voice: VoiceLibraryEntry; defaults: VoiceDefaultsConfig }> {
  const res = await fetch(
    `/api/voice-library/${encodeURIComponent(voiceLibraryId)}/archive`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify(options || {}),
    }
  );
  return parseApiJson<{ ok: boolean; voice: VoiceLibraryEntry; defaults: VoiceDefaultsConfig }>(
    res,
    'Không thể lưu trữ giọng đọc.'
  );
}

export async function restoreVoiceEntry(
  voiceLibraryId: string,
  targetStatus: 'testing' | 'approved'
): Promise<VoiceLibraryEntry> {
  const res = await fetch(
    `/api/voice-library/${encodeURIComponent(voiceLibraryId)}/restore`,
    {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...getBackendAuthHeaders(),
      },
      body: JSON.stringify({ targetStatus }),
    }
  );
  const data = await parseApiJson<{ ok: boolean; voice: VoiceLibraryEntry }>(
    res,
    'Không thể khôi phục giọng đọc.'
  );
  return data.voice;
}

export async function setGlobalDefaultVoiceOnServer(
  voiceLibraryId: string | null
): Promise<VoiceDefaultsConfig> {
  const res = await fetch('/api/voice-library/default/global', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify({ voiceLibraryId }),
  });
  const data = await parseApiJson<{ ok: boolean; defaults: VoiceDefaultsConfig }>(
    res,
    'Không thể đặt giọng mặc định chung.'
  );
  return data.defaults;
}

export async function setProjectDefaultVoiceOnServer(payload: {
  projectId: string;
  projectName: string;
  voiceLibraryId: string | null;
}): Promise<VoiceDefaultsConfig> {
  const res = await fetch('/api/voice-library/default/project', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{ ok: boolean; defaults: VoiceDefaultsConfig }>(
    res,
    'Không thể đặt giọng mặc định cho dự án.'
  );
  return data.defaults;
}

export async function testAdminTtsOnServer(payload: {
  voiceLibraryId?: string;
  modelId?: string;
  voiceId?: string;
  text: string;
  stylePrompt?: string;
  pronunciationConfig?: VoicePronunciationConfig;
  speakingRate?: number;
  saveAsSample?: boolean;
}): Promise<{
  audioUrl: string;
  durationSec: number;
  sampleRateHz: number;
  sizeBytes: number;
  modelId: string;
  voiceId: string;
  voice?: VoiceLibraryEntry;
}> {
  const res = await fetch('/api/tts/admin/test', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson(res, 'Không thể thử nghiệm tạo giọng đọc.');
}

export async function prepareTtsTextOnServer(payload: {
  rawText: string;
  brandName?: string;
  language?: string;
  voiceLibraryId?: string;
}): Promise<PreparedTtsTextResult> {
  const res = await fetch('/api/tts/prepare-text', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  return parseApiJson<PreparedTtsTextResult>(
    res,
    'Không thể chuẩn bị văn bản đọc.'
  );
}

export async function generateTtsAudioOnServer(payload: {
  voiceLibraryId: string;
  projectId: string;
  projectName: string;
  planId?: string;
  contentRef?: string;
  inputText: string;
  preparedText: string;
  customStyleNote?: string;
  speakingRate?: number;
  sceneSegments?: VoiceSceneSegmentRef[];
}): Promise<VoiceConfigurationSnapshot> {
  const res = await fetch('/api/tts/generate', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
      ...getBackendAuthHeaders(),
    },
    body: JSON.stringify(payload),
  });
  const data = await parseApiJson<{
    ok: boolean;
    snapshot: VoiceConfigurationSnapshot;
  }>(res, 'Không thể tạo âm thanh từ văn bản.');
  return data.snapshot;
}

export async function fetchTtsSnapshots(
  projectId?: string
): Promise<VoiceConfigurationSnapshot[]> {
  const qs = projectId ? `?projectId=${encodeURIComponent(projectId)}` : '';
  const res = await fetch(`/api/tts/snapshots${qs}`, {
    method: 'GET',
    credentials: 'include',
    headers: getBackendAuthHeaders(),
  });
  const data = await parseApiJson<{
    ok: boolean;
    snapshots: VoiceConfigurationSnapshot[];
  }>(res, 'Không thể tải lịch sử tạo giọng đọc.');
  return Array.isArray(data.snapshots) ? data.snapshots : [];
}
