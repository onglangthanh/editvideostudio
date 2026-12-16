import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  FlaskConical,
  History,
  Loader2,
  PauseCircle,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  Star,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  GEMINI_PREBUILT_VOICES,
  GEMINI_TTS_MODELS,
  VOICE_LANGUAGE_OPTIONS,
  type TtsCapabilitiesReport,
  type VoiceAuditLogEntry,
  type VoiceDefaultsConfig,
  type VoiceLibraryEntry,
  type VoicePronunciationRule,
  type VoiceStatus,
} from './types';
import {
  DefaultConflictPayload,
  VoiceApiError,
  approveVoiceEntry,
  archiveVoiceEntry,
  createVoiceEntry,
  fetchAdminVoiceLibrary,
  fetchTtsCapabilities,
  restoreVoiceEntry,
  setGlobalDefaultVoiceOnServer,
  suspendVoiceEntry,
  testAdminTtsOnServer,
  updateVoiceEntry,
} from './voiceApiClient';

interface AdminVoiceLibraryPanelProps {
  onNotify?: (kind: 'ok' | 'err', text: string) => void;
}

interface SandboxTestTake {
  id: string;
  label: string;
  modelId: string;
  voiceId: string;
  audioUrl: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
}

const DEFAULT_TEST_SCRIPT =
  'Thiện Linh Plywood xin kính chào quý đối tác và anh em thi công. Sản phẩm ván ép phủ phim 18 mi-li-mét được kiểm định độ bền ép thủy lực và keo chịu ẩm theo tiêu chuẩn nhà máy.';

function statusMeta(status: VoiceStatus): {
  label: string;
  badgeClass: string;
} {
  if (status === 'approved') {
    return {
      label: 'Đã phê duyệt',
      badgeClass: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
    };
  }
  if (status === 'archived') {
    return {
      label: 'Đã lưu trữ',
      badgeClass: 'bg-zinc-500/15 border-zinc-500/35 text-zinc-300',
    };
  }
  return {
    label: 'Thử nghiệm',
    badgeClass: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
  };
}

function formatDateTime(ts?: number): string {
  if (!ts) return '—';
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour12: false,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(ts);
  }
}

export const AdminVoiceLibraryPanel: React.FC<AdminVoiceLibraryPanelProps> = ({
  onNotify,
}) => {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [voices, setVoices] = useState<VoiceLibraryEntry[]>([]);
  const [defaults, setDefaults] = useState<VoiceDefaultsConfig>({
    globalDefaultVoiceLibraryId: null,
    projectDefaults: {},
    updatedAt: 0,
    updatedBy: '',
  });
  const [auditLogs, setAuditLogs] = useState<VoiceAuditLogEntry[]>([]);
  const [capabilities, setCapabilities] = useState<TtsCapabilitiesReport | null>(null);
  const [checkingCaps, setCheckingCaps] = useState(false);

  // Filter & selection state
  const [statusFilter, setStatusFilter] = useState<'all' | VoiceStatus>('all');
  const [languageFilter, setLanguageFilter] = useState<string>('all');
  const [providerFilter, setProviderFilter] = useState<string>('all');
  const [modelFilter, setModelFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVoiceId, setSelectedVoiceId] = useState<string | null>(null);
  const [showAuditModal, setShowAuditModal] = useState(false);

  // Detail Editor form state
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editSourceType, setEditSourceType] = useState<'prebuilt' | 'custom'>('prebuilt');
  const [editProviderResourceId, setEditProviderResourceId] = useState('');
  const [editModelId, setEditModelId] = useState('gemini-3.8-flash-lite-tts');
  const [editVoiceId, setEditVoiceId] = useState('Charon');
  const [editLanguage, setEditLanguage] = useState('vi-VN');
  const [editStylePrompt, setEditStylePrompt] = useState('');
  const [editSpeakingRate, setEditSpeakingRate] = useState(1.0);
  const [editAllowOverride, setEditAllowOverride] = useState(true);
  const [editGlossary, setEditGlossary] = useState<VoicePronunciationRule[]>([]);
  const [editVersionNote, setEditVersionNote] = useState('');
  const [savingVoice, setSavingVoice] = useState(false);
  const [statusActionBusy, setStatusActionBusy] = useState(false);

  // New glossary rule quick fields
  const [newRuleTerm, setNewRuleTerm] = useState('');
  const [newRuleSpoken, setNewRuleSpoken] = useState('');
  const [newRuleNote, setNewRuleNote] = useState('');

  // Sandbox Tester
  const [testText, setTestText] = useState(DEFAULT_TEST_SCRIPT);
  const [testingBusy, setTestingBusy] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [sandboxTakes, setSandboxTakes] = useState<SandboxTestTake[]>([]);
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);

  // Create Voice Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createDisplayName, setCreateDisplayName] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createSourceType, setCreateSourceType] = useState<'prebuilt' | 'custom'>('prebuilt');
  const [createProviderResourceId, setCreateProviderResourceId] = useState('');
  const [createModelId, setCreateModelId] = useState('gemini-3.8-flash-lite-tts');
  const [createVoiceId, setCreateVoiceId] = useState('Puck');
  const [createLanguage, setCreateLanguage] = useState('vi-VN');
  const [createStylePrompt, setCreateStylePrompt] = useState('');
  const [createApproveImmediately, setCreateApproveImmediately] = useState(false);
  const [creatingVoice, setCreatingVoice] = useState(false);

  // Archive Confirmation / Conflict Modal
  const [archiveTarget, setArchiveTarget] = useState<VoiceLibraryEntry | null>(null);
  const [archiveConflict, setArchiveConflict] = useState<DefaultConflictPayload | null>(null);
  const [replacementVoiceId, setReplacementVoiceId] = useState<string>('');
  const [archivingBusy, setArchivingBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchAdminVoiceLibrary();
      setVoices(data.voices);
      setDefaults(data.defaults);
      setAuditLogs(data.auditLogs);
      setSelectedVoiceId((prev) => {
        if (prev && data.voices.some((v) => v.voiceLibraryId === prev)) return prev;
        return data.voices[0]?.voiceLibraryId ?? null;
      });
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Không thể tải Voice Library.');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshCapabilities = useCallback(async () => {
    setCheckingCaps(true);
    try {
      const report = await fetchTtsCapabilities();
      setCapabilities(report);
    } catch (err) {
      onNotify?.(
        'err',
        err instanceof Error ? err.message : 'Không thể kiểm tra trạng thái Gemini TTS.'
      );
    } finally {
      setCheckingCaps(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
    void refreshCapabilities();
    return () => {
      if (audioElRef.current) {
        audioElRef.current.pause();
      }
    };
  }, [loadAll, refreshCapabilities]);

  const selectedVoice = useMemo(
    () => voices.find((v) => v.voiceLibraryId === selectedVoiceId) ?? null,
    [voices, selectedVoiceId]
  );

  // Sync editor form whenever selected voice record updates
  useEffect(() => {
    if (!selectedVoice) return;
    setEditDisplayName(selectedVoice.displayName);
    setEditDescription(selectedVoice.description);
    setEditSourceType(selectedVoice.voiceSourceType);
    setEditProviderResourceId(selectedVoice.providerResourceId || '');
    setEditModelId(selectedVoice.modelId);
    setEditVoiceId(selectedVoice.voiceId);
    setEditLanguage(selectedVoice.language);
    setEditStylePrompt(selectedVoice.approvedStylePrompt);
    setEditSpeakingRate(selectedVoice.supportedParams.speakingRate ?? 1.0);
    setEditAllowOverride(selectedVoice.supportedParams.allowStyleOverride ?? true);
    setEditGlossary(selectedVoice.pronunciationConfig?.glossary ?? []);
    setEditVersionNote('');
    setTestError(null);
  }, [selectedVoice]);

  const filteredVoices = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return voices.filter((v) => {
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (languageFilter !== 'all' && v.language !== languageFilter) return false;
      if (providerFilter !== 'all' && v.provider !== providerFilter) return false;
      if (modelFilter !== 'all' && v.modelId !== modelFilter) return false;
      if (!q) return true;
      return (
        v.displayName.toLowerCase().includes(q) ||
        v.voiceId.toLowerCase().includes(q) ||
        v.voiceLibraryId.toLowerCase().includes(q) ||
        v.modelId.toLowerCase().includes(q)
      );
    });
  }, [voices, statusFilter, languageFilter, providerFilter, modelFilter, searchQuery]);

  const statusCounts = useMemo(() => {
    let testing = 0;
    let approved = 0;
    let archived = 0;
    for (const v of voices) {
      if (v.status === 'approved') approved += 1;
      else if (v.status === 'archived') archived += 1;
      else testing += 1;
    }
    return { all: voices.length, testing, approved, archived };
  }, [voices]);

  const approvedReplacementOptions = useMemo(() => {
    if (!archiveTarget) return [];
    return voices.filter(
      (v) =>
        v.voiceLibraryId !== archiveTarget.voiceLibraryId &&
        v.status === 'approved' &&
        v.isAvailable
    );
  }, [voices, archiveTarget]);

  const playOrStopAudioUrl = (url: string) => {
    if (playingUrl === url && audioElRef.current) {
      audioElRef.current.pause();
      setPlayingUrl(null);
      return;
    }
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
      audioElRef.current.onended = () => setPlayingUrl(null);
      audioElRef.current.onerror = () => setPlayingUrl(null);
    }
    audioElRef.current.pause();
    audioElRef.current.src = url;
    setPlayingUrl(url);
    void audioElRef.current.play().catch(() => {
      setPlayingUrl(null);
      onNotify?.('err', 'Không thể phát âm thanh trên trình duyệt.');
    });
  };

  const handleAddGlossaryRule = () => {
    const term = newRuleTerm.trim();
    const spokenForm = newRuleSpoken.trim();
    if (!term || !spokenForm) return;
    setEditGlossary((prev) => [
      ...prev,
      {
        id: `pron_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        term,
        spokenForm,
        note: newRuleNote.trim() || undefined,
      },
    ]);
    setNewRuleTerm('');
    setNewRuleSpoken('');
    setNewRuleNote('');
  };

  const handleSaveSelectedVoice = async () => {
    if (!selectedVoice) return;
    if (!editDisplayName.trim() || !editModelId.trim() || !editVoiceId.trim()) {
      onNotify?.('err', 'Cần nhập đầy đủ Tên hiển thị, Model ID và Voice ID.');
      return;
    }
    setSavingVoice(true);
    try {
      await updateVoiceEntry(selectedVoice.voiceLibraryId, {
        displayName: editDisplayName.trim(),
        description: editDescription.trim(),
        voiceSourceType: editSourceType,
        providerResourceId: editProviderResourceId.trim(),
        modelId: editModelId.trim(),
        voiceId: editVoiceId.trim(),
        language: editLanguage,
        approvedStylePrompt: editStylePrompt.trim(),
        pronunciationConfig: { glossary: editGlossary },
        supportedParams: {
          speakingRate: editSpeakingRate,
          allowStyleOverride: editAllowOverride,
          supportsVoiceDesign: editModelId.trim() === 'gemini-3.8-flash-tts',
        },
        versionNote: editVersionNote.trim() || undefined,
      });
      await loadAll();
      onNotify?.('ok', `Đã lưu cấu hình "${editDisplayName.trim()}".`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Lỗi lưu cấu hình giọng.');
    } finally {
      setSavingVoice(false);
    }
  };

  const handleRunSandboxTest = async (saveAsSample: boolean) => {
    if (!selectedVoice) return;
    const text = testText.trim();
    if (!text) {
      setTestError('Vui lòng nhập văn bản thử nghiệm.');
      return;
    }
    setTestingBusy(true);
    setTestError(null);
    try {
      const res = await testAdminTtsOnServer({
        voiceLibraryId: selectedVoice.voiceLibraryId,
        modelId: editModelId.trim(),
        voiceId: editVoiceId.trim(),
        text,
        stylePrompt: editStylePrompt.trim(),
        pronunciationConfig: { glossary: editGlossary },
        speakingRate: editSpeakingRate,
        saveAsSample,
      });
      const take: SandboxTestTake = {
        id: `take_${Date.now()}`,
        label: saveAsSample
          ? `Mẫu chính thức · ${editDisplayName}`
          : `Test · ${editDisplayName}`,
        modelId: res.modelId,
        voiceId: res.voiceId,
        audioUrl: res.audioUrl,
        durationSec: res.durationSec,
        sizeBytes: res.sizeBytes,
        createdAt: Date.now(),
      };
      setSandboxTakes((prev) => [take, ...prev].slice(0, 8));
      playOrStopAudioUrl(res.audioUrl);
      await loadAll();
      onNotify?.(
        'ok',
        saveAsSample
          ? `Đã tạo và lưu file mẫu chính thức (${res.durationSec}s).`
          : `Đã tạo bản nghe thử (${res.durationSec}s · ${res.modelId} · ${res.voiceId}).`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi gọi Gemini TTS.';
      setTestError(msg);
      onNotify?.('err', msg);
    } finally {
      setTestingBusy(false);
    }
  };

  const handleApproveVoice = async (voice: VoiceLibraryEntry) => {
    setStatusActionBusy(true);
    try {
      await approveVoiceEntry(voice.voiceLibraryId);
      await loadAll();
      onNotify?.('ok', `Đã phê duyệt giọng "${voice.displayName}" để người dùng sử dụng.`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể phê duyệt.');
    } finally {
      setStatusActionBusy(false);
    }
  };

  const handleSuspendVoice = async (voice: VoiceLibraryEntry) => {
    setStatusActionBusy(true);
    try {
      await suspendVoiceEntry(voice.voiceLibraryId);
      await loadAll();
      onNotify?.('ok', `Đã tạm ngừng sử dụng "${voice.displayName}" (chuyển về Thử nghiệm).`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể tạm ngừng.');
    } finally {
      setStatusActionBusy(false);
    }
  };

  const handleSetGlobalDefault = async (voiceLibraryId: string | null) => {
    setStatusActionBusy(true);
    try {
      await setGlobalDefaultVoiceOnServer(voiceLibraryId);
      await loadAll();
      onNotify?.(
        'ok',
        voiceLibraryId
          ? 'Đã cập nhật giọng mặc định chung toàn ứng dụng.'
          : 'Đã gỡ giọng mặc định chung.'
      );
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể cập nhật mặc định chung.');
    } finally {
      setStatusActionBusy(false);
    }
  };

  const handleStartArchive = async (voice: VoiceLibraryEntry) => {
    setStatusActionBusy(true);
    setArchiveConflict(null);
    setReplacementVoiceId('');
    try {
      // First probe archive without confirmArchive to detect global/project default conflicts
      await archiveVoiceEntry(voice.voiceLibraryId, { confirmArchive: false });
      await loadAll();
      onNotify?.('ok', `Đã chuyển "${voice.displayName}" sang trạng thái Đã lưu trữ.`);
    } catch (err) {
      if (err instanceof VoiceApiError && err.code === 'DEFAULT_VOICE_CONFLICT' && err.conflict) {
        setArchiveTarget(voice);
        setArchiveConflict(err.conflict);
      } else {
        onNotify?.('err', err instanceof Error ? err.message : 'Không thể lưu trữ giọng đọc.');
      }
    } finally {
      setStatusActionBusy(false);
    }
  };

  const handleConfirmArchiveWithConflict = async () => {
    if (!archiveTarget) return;
    setArchivingBusy(true);
    try {
      await archiveVoiceEntry(archiveTarget.voiceLibraryId, {
        confirmArchive: true,
        replacementVoiceLibraryId: replacementVoiceId || null,
      });
      setArchiveTarget(null);
      setArchiveConflict(null);
      await loadAll();
      onNotify?.('ok', `Đã lưu trữ "${archiveTarget.displayName}" và cập nhật cấu hình mặc định.`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể hoàn tất lưu trữ.');
    } finally {
      setArchivingBusy(false);
    }
  };

  const handleRestoreVoice = async (
    voice: VoiceLibraryEntry,
    targetStatus: 'testing' | 'approved'
  ) => {
    setStatusActionBusy(true);
    try {
      await restoreVoiceEntry(voice.voiceLibraryId, targetStatus);
      await loadAll();
      onNotify?.(
        'ok',
        `Đã khôi phục "${voice.displayName}" về trạng thái ${
          targetStatus === 'approved' ? 'Đã phê duyệt' : 'Thử nghiệm'
        }.`
      );
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể khôi phục giọng đọc.');
    } finally {
      setStatusActionBusy(false);
    }
  };

  const handleCreateVoiceSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!createDisplayName.trim() || !createModelId.trim() || !createVoiceId.trim()) {
      onNotify?.('err', 'Vui lòng nhập Tên hiển thị, Model ID và Voice ID.');
      return;
    }
    setCreatingVoice(true);
    try {
      const created = await createVoiceEntry({
        displayName: createDisplayName.trim(),
        description: createDescription.trim(),
        provider: 'google_gemini',
        voiceSourceType: createSourceType,
        providerResourceId: createProviderResourceId.trim() || undefined,
        modelId: createModelId.trim(),
        voiceId: createVoiceId.trim(),
        language: createLanguage,
        approvedStylePrompt: createStylePrompt.trim(),
        approveImmediately: createApproveImmediately,
      });
      setCreateOpen(false);
      setCreateDisplayName('');
      setCreateDescription('');
      setCreateProviderResourceId('');
      setCreateStylePrompt('');
      setCreateApproveImmediately(false);
      await loadAll();
      setSelectedVoiceId(created.voiceLibraryId);
      onNotify?.('ok', `Đã tạo bản ghi giọng "${created.displayName}" (${created.voiceLibraryId}).`);
    } catch (err) {
      onNotify?.('err', err instanceof Error ? err.message : 'Không thể tạo bản ghi giọng.');
    } finally {
      setCreatingVoice(false);
    }
  };

  const globalDefaultVoice = voices.find(
    (v) => v.voiceLibraryId === defaults.globalDefaultVoiceLibraryId
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#0B0C0E] p-3 sm:p-5 space-y-4">
      <div className="max-w-7xl mx-auto space-y-4">
        {/* Top Admin Voice Library Header & Capabilities Strip */}
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-[#E4B872]" />
                <span>Voice Library · Quản trị Thư viện Giọng đọc & Mặc định</span>
              </h2>
              <p className="text-[11.5px] text-[#9CA3AF] mt-0.5">
                Thử nghiệm, kiểm định, quản lý phiên bản cấu hình và phê duyệt giọng Gemini TTS trước khi đưa cho người dùng sử dụng.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void refreshCapabilities()}
                disabled={checkingCaps}
                className="h-9 px-3 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingCaps ? 'animate-spin' : ''}`} />
                <span>Kiểm tra Gemini TTS</span>
              </button>

              <button
                type="button"
                onClick={() => setShowAuditModal(true)}
                className="h-9 px-3 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>Nhật ký Admin ({auditLogs.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setCreateOpen(true)}
                className="h-9 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Thêm bản ghi giọng</span>
              </button>
            </div>
          </div>

          {/* Live Capabilities & Global Default Status */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 pt-2 border-t border-white/[0.08] text-xs">
            <div className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.07] space-y-1">
              <div className="text-[11px] font-semibold text-[#9CA3AF] flex items-center justify-between">
                <span>Mặc định chung toàn ứng dụng</span>
                <Star className="w-3.5 h-3.5 text-[#E4B872]" />
              </div>
              {globalDefaultVoice ? (
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-[#F5F5F7] truncate">
                      {globalDefaultVoice.displayName}
                    </div>
                    <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF] truncate">
                      {globalDefaultVoice.voiceLibraryId} · {globalDefaultVoice.voiceId}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={statusActionBusy}
                    onClick={() => void handleSetGlobalDefault(null)}
                    className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10.5px] text-[#D1D5DB] cursor-pointer shrink-0"
                  >
                    Bỏ mặc định
                  </button>
                </div>
              ) : (
                <div className="text-[11px] text-amber-300">
                  Chưa đặt giọng mặc định chung — người dùng sẽ được nhắc chọn giọng đã phê duyệt.
                </div>
              )}
            </div>

            {capabilities?.models.map((m) => (
              <div
                key={m.modelId}
                className="p-3 rounded-lg bg-[#0B0C0E] border border-white/[0.07] space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-tabular text-[11px] font-semibold text-[#F5F5F7] truncate">
                    {m.modelId}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border shrink-0 ${
                      m.available
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-red-500/15 border-red-500/40 text-red-300'
                    }`}
                  >
                    {m.available ? 'Khả dụng' : 'Chưa sẵn sàng'}
                  </span>
                </div>
                <p className="text-[10.5px] text-[#9CA3AF] leading-snug">
                  {m.errorMessage ? m.errorMessage : m.description}
                </p>
              </div>
            ))}
          </div>

          {capabilities && (
            <div className="text-[11px] text-[#9CA3AF] bg-[#0B0C0E]/70 border border-white/[0.05] rounded-lg px-3 py-2 flex items-start gap-2">
              <ShieldCheck className="w-3.5 h-3.5 text-[#E4B872] shrink-0 mt-0.5" />
              <span>{capabilities.customVoiceNote}</span>
            </div>
          )}
        </section>

        {/* Search & Filter Toolbar */}
        <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-3 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#6B7280] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Tìm theo tên hiển thị, Voice ID hoặc Voice Library ID..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white placeholder:text-[#6B7280]"
            />
          </div>

          <div className="flex items-center gap-1 bg-[#0B0C0E] border border-white/[0.08] rounded-lg p-0.5">
            {(
              [
                { id: 'all', label: `Tất cả (${statusCounts.all})` },
                { id: 'testing', label: `Thử nghiệm (${statusCounts.testing})` },
                { id: 'approved', label: `Đã phê duyệt (${statusCounts.approved})` },
                { id: 'archived', label: `Đã lưu trữ (${statusCounts.archived})` },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setStatusFilter(f.id)}
                className={`h-7 px-2.5 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  statusFilter === f.id
                    ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                    : 'text-[#9CA3AF] hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          <select
            value={languageFilter}
            onChange={(e) => setLanguageFilter(e.target.value)}
            aria-label="Lọc ngôn ngữ"
            className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-[#D1D5DB]"
          >
            <option value="all">Ngôn ngữ: Tất cả</option>
            {VOICE_LANGUAGE_OPTIONS.map((l) => (
              <option key={l.id} value={l.id}>
                {l.label}
              </option>
            ))}
          </select>

          <select
            value={providerFilter}
            onChange={(e) => setProviderFilter(e.target.value)}
            aria-label="Lọc nhà cung cấp"
            className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-[#D1D5DB]"
          >
            <option value="all">Nhà cung cấp: Tất cả</option>
            <option value="google_gemini">Google Gemini</option>
          </select>

          <select
            value={modelFilter}
            onChange={(e) => setModelFilter(e.target.value)}
            aria-label="Lọc Model ID"
            className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-[#D1D5DB]"
          >
            <option value="all">Model: Tất cả</option>
            {GEMINI_TTS_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.id}
              </option>
            ))}
          </select>
        </section>

        {loadError && (
          <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-center justify-between gap-2">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="h-7 px-3 rounded bg-red-500/25 text-xs font-semibold text-white cursor-pointer"
            >
              Thử lại
            </button>
          </div>
        )}

        {/* Master-Detail Workspace */}
        {loading ? (
          <div className="py-16 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
            <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
            <span>Đang tải Voice Library...</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            {/* Left 5 cols: Voice List */}
            <aside className="lg:col-span-5 rounded-xl bg-[#13161C] border border-white/[0.08] p-3 space-y-2 max-h-[780px] overflow-y-auto">
              {filteredVoices.length === 0 ? (
                <div className="py-12 text-center text-xs text-[#9CA3AF]">
                  Không tìm thấy bản ghi giọng đọc phù hợp bộ lọc.
                </div>
              ) : (
                filteredVoices.map((voice) => {
                  const active = selectedVoice?.voiceLibraryId === voice.voiceLibraryId;
                  const meta = statusMeta(voice.status);
                  const isGlobal =
                    defaults.globalDefaultVoiceLibraryId === voice.voiceLibraryId;
                  const samplePlaying =
                    Boolean(voice.sampleAudioUrl) && playingUrl === voice.sampleAudioUrl;

                  return (
                    <div
                      key={voice.voiceLibraryId}
                      onClick={() => setSelectedVoiceId(voice.voiceLibraryId)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedVoiceId(voice.voiceLibraryId);
                        }
                      }}
                      className={`p-3 rounded-xl border transition-colors cursor-pointer space-y-1.5 ${
                        active
                          ? 'bg-[#1A1F29] border-[#D4A359]/80'
                          : 'bg-[#0B0C0E] border-white/[0.07] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-[#F5F5F7] truncate">
                              {voice.displayName}
                            </span>
                            {isGlobal && (
                              <span className="px-1.5 py-0.5 rounded bg-[#D4A359]/20 border border-[#D4A359]/50 text-[10px] font-semibold text-[#E4B872]">
                                Mặc định chung
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF] truncate">
                            {voice.voiceLibraryId} · v{voice.configVersion}
                          </div>
                        </div>

                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-semibold shrink-0 ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                      </div>

                      <p className="text-[11px] text-[#9CA3AF] line-clamp-2">
                        {voice.description || 'Chưa có mô tả.'}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-1 text-[10.5px] font-mono-tabular text-[#D1D5DB]">
                        <span className="truncate">
                          {voice.modelId} · Voice: {voice.voiceId} · {voice.language}
                        </span>
                        {voice.sampleAudioUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              playOrStopAudioUrl(voice.sampleAudioUrl!);
                            }}
                            className="h-6 px-2 rounded bg-white/[0.07] hover:bg-white/[0.14] text-[10.5px] font-sans font-medium text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                          >
                            {samplePlaying ? (
                              <Square className="w-2.5 h-2.5 text-[#E4B872]" />
                            ) : (
                              <Play className="w-2.5 h-2.5 text-[#E4B872]" />
                            )}
                            <span>{samplePlaying ? 'Dừng' : 'Nghe mẫu'}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </aside>

            {/* Right 7 cols: Selected Voice Configurator, Lifecycle & Sandbox Tester */}
            <section className="lg:col-span-7 rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-4">
              {!selectedVoice ? (
                <div className="py-16 text-center text-xs text-[#9CA3AF]">
                  Chọn một giọng đọc bên trái để thử nghiệm, cấu hình hoặc phê duyệt.
                </div>
              ) : (
                <>
                  {/* Header + Lifecycle Action Buttons */}
                  <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-white/[0.08]">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-sm font-bold text-[#F5F5F7]">
                          {selectedVoice.displayName}
                        </h3>
                        <span
                          className={`px-2 py-0.5 rounded border text-[10.5px] font-semibold ${
                            statusMeta(selectedVoice.status).badgeClass
                          }`}
                        >
                          {statusMeta(selectedVoice.status).label}
                        </span>
                        <span className="text-[11px] font-mono-tabular text-[#E4B872]">
                          Cấu hình v{selectedVoice.configVersion}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                        Voice Library ID (bất biến):{' '}
                        <strong className="text-[#D1D5DB]">{selectedVoice.voiceLibraryId}</strong>
                      </div>
                      <div className="text-[10.5px] text-[#9CA3AF]">
                        Tạo bởi {selectedVoice.createdBy} ({formatDateTime(selectedVoice.createdAt)}) · Cập nhật: {selectedVoice.updatedBy} ({formatDateTime(selectedVoice.updatedAt)})
                        {selectedVoice.approvedAt
                          ? ` · Phê duyệt: ${selectedVoice.approvedBy} (${formatDateTime(
                              selectedVoice.approvedAt
                            )})`
                          : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {selectedVoice.status === 'testing' && (
                        <>
                          <button
                            type="button"
                            disabled={statusActionBusy}
                            onClick={() => void handleApproveVoice(selectedVoice)}
                            className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Phê duyệt sử dụng</span>
                          </button>
                          <button
                            type="button"
                            disabled={statusActionBusy}
                            onClick={() => void handleStartArchive(selectedVoice)}
                            className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>Lưu trữ</span>
                          </button>
                        </>
                      )}

                      {selectedVoice.status === 'approved' && (
                        <>
                          {defaults.globalDefaultVoiceLibraryId ===
                          selectedVoice.voiceLibraryId ? (
                            <button
                              type="button"
                              disabled={statusActionBusy}
                              onClick={() => void handleSetGlobalDefault(null)}
                              className="h-8 px-3 rounded-lg bg-[#D4A359]/20 border border-[#D4A359]/60 text-xs font-semibold text-[#E4B872] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Star className="w-3.5 h-3.5 fill-current" />
                              <span>Đang là Mặc định chung</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={statusActionBusy}
                              onClick={() =>
                                void handleSetGlobalDefault(selectedVoice.voiceLibraryId)
                              }
                              className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Star className="w-3.5 h-3.5" />
                              <span>Đặt làm mặc định</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={statusActionBusy}
                            onClick={() => void handleSuspendVoice(selectedVoice)}
                            className="h-8 px-2.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-medium text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <PauseCircle className="w-3.5 h-3.5" />
                            <span>Tạm ngừng</span>
                          </button>

                          <button
                            type="button"
                            disabled={statusActionBusy}
                            onClick={() => void handleStartArchive(selectedVoice)}
                            className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            <span>Lưu trữ</span>
                          </button>
                        </>
                      )}

                      {selectedVoice.status === 'archived' && (
                        <>
                          <button
                            type="button"
                            disabled={statusActionBusy}
                            onClick={() => void handleRestoreVoice(selectedVoice, 'approved')}
                            className="h-8 px-3 rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Khôi phục (Đã phê duyệt)</span>
                          </button>
                          <button
                            type="button"
                            disabled={statusActionBusy}
                            onClick={() => void handleRestoreVoice(selectedVoice, 'testing')}
                            className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-xs text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Khôi phục (Thử nghiệm)</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Config Form */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Tên hiển thị (Admin đặt)
                      </span>
                      <input
                        type="text"
                        value={editDisplayName}
                        onChange={(e) => setEditDisplayName(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                      <span className="block text-[10px] text-[#9CA3AF]">
                        Đổi tên hiển thị không làm thay đổi Voice Library ID hoặc Model/Voice ID gọi API.
                      </span>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Ngôn ngữ mục tiêu
                      </span>
                      <select
                        value={editLanguage}
                        onChange={(e) => setEditLanguage(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        {VOICE_LANGUAGE_OPTIONS.map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.label}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="sm:col-span-2 block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Mô tả đặc điểm & mục đích sử dụng
                      </span>
                      <input
                        type="text"
                        value={editDescription}
                        onChange={(e) => setEditDescription(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      />
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Model ID chính xác (API)
                      </span>
                      <select
                        value={editModelId}
                        onChange={(e) => setEditModelId(e.target.value)}
                        className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
                      >
                        {GEMINI_TTS_MODELS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.id}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Voice ID chính xác (API)
                      </span>
                      <div className="flex gap-1.5">
                        <select
                          value={
                            GEMINI_PREBUILT_VOICES.some((pv) => pv.voiceId === editVoiceId)
                              ? editVoiceId
                              : '__custom__'
                          }
                          onChange={(e) => {
                            if (e.target.value !== '__custom__') {
                              setEditVoiceId(e.target.value);
                            }
                          }}
                          className="h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
                        >
                          {GEMINI_PREBUILT_VOICES.map((pv) => (
                            <option key={pv.voiceId} value={pv.voiceId}>
                              {pv.voiceId}
                            </option>
                          ))}
                          <option value="__custom__">Tùy chỉnh</option>
                        </select>
                        <input
                          type="text"
                          value={editVoiceId}
                          onChange={(e) => setEditVoiceId(e.target.value)}
                          placeholder="Voice ID..."
                          className="flex-1 h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
                        />
                      </div>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Loại nguồn giọng
                      </span>
                      <select
                        value={editSourceType}
                        onChange={(e) =>
                          setEditSourceType(e.target.value === 'custom' ? 'custom' : 'prebuilt')
                        }
                        className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        <option value="prebuilt">Prebuilt Voice (Google dựng sẵn)</option>
                        <option value="custom">Custom Voice Resource</option>
                      </select>
                    </label>

                    <label className="block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Provider Resource ID (nếu có)
                      </span>
                      <input
                        type="text"
                        value={editProviderResourceId}
                        onChange={(e) => setEditProviderResourceId(e.target.value)}
                        placeholder="Không tự xóa khi lưu trữ"
                        className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white font-mono-tabular"
                      />
                    </label>

                    <label className="sm:col-span-2 block space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB]">
                        Chỉ dẫn phong cách đọc đã phê duyệt (Style Prompt)
                      </span>
                      <textarea
                        rows={3}
                        value={editStylePrompt}
                        onChange={(e) => setEditStylePrompt(e.target.value)}
                        placeholder="VD: Giọng nam trung niên trầm ấm, chắc chắn, nhấn nhá rõ số liệu..."
                        className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white leading-relaxed"
                      />
                    </label>

                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-[#D1D5DB] flex items-center justify-between">
                        <span>Tốc độ mặc định</span>
                        <span className="font-mono-tabular text-[#E4B872]">
                          {editSpeakingRate.toFixed(2)}x
                        </span>
                      </span>
                      <input
                        type="range"
                        min={0.75}
                        max={1.35}
                        step={0.05}
                        value={editSpeakingRate}
                        onChange={(e) => setEditSpeakingRate(parseFloat(e.target.value))}
                        className="w-full accent-[#D4A359]"
                      />
                    </div>

                    <label className="flex items-center gap-2 pt-4 text-[11.5px] text-[#D1D5DB] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={editAllowOverride}
                        onChange={(e) => setEditAllowOverride(e.target.checked)}
                        className="accent-[#D4A359]"
                      />
                      <span>Cho phép người dùng ghi chú phong cách phụ & tốc độ đọc</span>
                    </label>
                  </div>

                  {/* Pronunciation Dictionary */}
                  <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3 space-y-2.5">
                    <div className="text-xs font-semibold text-[#F5F5F7]">
                      Từ điển phát âm riêng ({editGlossary.length} quy tắc)
                    </div>
                    {editGlossary.length > 0 && (
                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {editGlossary.map((rule) => (
                          <div
                            key={rule.id}
                            className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#13161C] border border-white/[0.06] text-[11.5px]"
                          >
                            <div className="min-w-0 truncate">
                              <strong className="text-[#E4B872]">{rule.term}</strong>
                              <span className="text-[#9CA3AF]"> → </span>
                              <span className="text-white">{rule.spokenForm}</span>
                              {rule.note && (
                                <span className="text-[#9CA3AF]"> ({rule.note})</span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setEditGlossary((prev) => prev.filter((r) => r.id !== rule.id))
                              }
                              aria-label="Xóa quy tắc phát âm"
                              className="text-[#9CA3AF] hover:text-red-300 cursor-pointer shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="grid grid-cols-1 sm:grid-cols-4 gap-1.5">
                      <input
                        type="text"
                        value={newRuleTerm}
                        onChange={(e) => setNewRuleTerm(e.target.value)}
                        placeholder="Từ viết (VD: QC)"
                        className="h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white"
                      />
                      <input
                        type="text"
                        value={newRuleSpoken}
                        onChange={(e) => setNewRuleSpoken(e.target.value)}
                        placeholder="Cách đọc (VD: kiu-xi)"
                        className="h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white"
                      />
                      <input
                        type="text"
                        value={newRuleNote}
                        onChange={(e) => setNewRuleNote(e.target.value)}
                        placeholder="Ghi chú (tuỳ chọn)"
                        className="h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={handleAddGlossaryRule}
                        className="h-8 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-xs font-semibold text-white cursor-pointer"
                      >
                        + Thêm từ điển
                      </button>
                    </div>
                  </div>

                  {/* Save Configuration Row */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <input
                      type="text"
                      value={editVersionNote}
                      onChange={(e) => setEditVersionNote(e.target.value)}
                      placeholder={
                        selectedVoice.status === 'approved'
                          ? 'Ghi chú phiên bản mới (khi sửa thông số sẽ tự tăng version)...'
                          : 'Ghi chú cập nhật...'
                      }
                      className="flex-1 min-w-[200px] h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-xs text-white"
                    />
                    <button
                      type="button"
                      disabled={savingVoice}
                      onClick={() => void handleSaveSelectedVoice()}
                      className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {savingVoice ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      <span>Lưu cấu hình giọng</span>
                    </button>
                  </div>

                  {/* Sandbox Test & Compare Section */}
                  <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-bold text-[#F5F5F7] flex items-center gap-1.5">
                        <FlaskConical className="w-4 h-4 text-[#E4B872]" />
                        <span>Phòng Thử Nghiệm Giọng Đọc & So Sánh Mẫu (Admin Sandbox)</span>
                      </div>
                      {selectedVoice.sampleAudioUrl && (
                        <button
                          type="button"
                          onClick={() => playOrStopAudioUrl(selectedVoice.sampleAudioUrl!)}
                          className="h-7 px-2.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1 cursor-pointer"
                        >
                          {playingUrl === selectedVoice.sampleAudioUrl ? (
                            <Square className="w-3 h-3" />
                          ) : (
                            <Play className="w-3 h-3" />
                          )}
                          <span>Nghe mẫu chính thức ({selectedVoice.sampleDurationSec ?? 0}s)</span>
                        </button>
                      )}
                    </div>

                    <textarea
                      rows={3}
                      value={testText}
                      onChange={(e) => setTestText(e.target.value)}
                      placeholder="Nhập đoạn văn bản để thử nghiệm giọng này..."
                      className="w-full p-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-xs text-white"
                    />

                    {testError && (
                      <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/35 text-xs text-red-200">
                        {testError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={testingBusy}
                        onClick={() => void handleRunSandboxTest(false)}
                        className="h-9 px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {testingBusy ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872]" />
                        ) : (
                          <Play className="w-3.5 h-3.5 text-[#E4B872]" />
                        )}
                        <span>Tạo bản nghe thử</span>
                      </button>

                      <button
                        type="button"
                        disabled={testingBusy}
                        onClick={() => void handleRunSandboxTest(true)}
                        className="h-9 px-3.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 disabled:opacity-45 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Tạo & Lưu làm file mẫu chính thức</span>
                      </button>
                    </div>

                    {sandboxTakes.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
                        <div className="text-[11px] font-semibold text-[#9CA3AF]">
                          Các bản test gần đây (nghe & so sánh trực tiếp):
                        </div>
                        {sandboxTakes.map((take) => (
                          <div
                            key={take.id}
                            className="p-2 rounded-lg bg-[#13161C] border border-white/[0.06] flex flex-wrap items-center justify-between gap-2 text-[11px]"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">{take.label}</div>
                              <div className="font-mono-tabular text-[#9CA3AF]">
                                {take.modelId} · {take.voiceId} · {take.durationSec}s
                              </div>
                            </div>
                            <audio
                              controls
                              preload="none"
                              src={take.audioUrl}
                              className="h-8 max-w-[260px]"
                            />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Config Version History */}
                  <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3 space-y-2">
                    <div className="text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5">
                      <Clock className="w-3.5 h-3.5 text-[#E4B872]" />
                      <span>Lịch sử phiên bản cấu hình ({selectedVoice.configVersions.length})</span>
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {selectedVoice.configVersions.map((ver) => (
                        <div
                          key={ver.version}
                          className="p-2 rounded-lg bg-[#13161C] border border-white/[0.05] text-[11px] space-y-0.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono-tabular font-semibold text-[#E4B872]">
                              v{ver.version} · {ver.modelId} · {ver.voiceId}
                            </span>
                            <span className="text-[#9CA3AF]">
                              {ver.updatedBy} · {formatDateTime(ver.updatedAt)}
                            </span>
                          </div>
                          {ver.note && <div className="text-[#D1D5DB]">{ver.note}</div>}
                        </div>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </section>
          </div>
        )}
      </div>

      {/* Create Voice Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setCreateOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreateVoiceSubmit}
            className="w-full max-w-lg rounded-2xl bg-[#14161B] border border-white/15 p-5 space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-[#F5F5F7]">
                Thêm bản ghi giọng đọc mới vào Voice Library
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">Tên hiển thị *</span>
                <input
                  type="text"
                  required
                  value={createDisplayName}
                  onChange={(e) => setCreateDisplayName(e.target.value)}
                  placeholder="VD: Nam đọc tin công trình 02"
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white"
                />
              </label>

              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">Mô tả giọng đọc</span>
                <input
                  type="text"
                  value={createDescription}
                  onChange={(e) => setCreateDescription(e.target.value)}
                  placeholder="Đặc điểm, tông giọng, loại video phù hợp..."
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">Model ID *</span>
                <select
                  value={createModelId}
                  onChange={(e) => setCreateModelId(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white font-mono-tabular"
                >
                  {GEMINI_TTS_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.id}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">Voice ID (API) *</span>
                <div className="flex gap-1.5">
                  <select
                    value={
                      GEMINI_PREBUILT_VOICES.some((p) => p.voiceId === createVoiceId)
                        ? createVoiceId
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value !== '__custom__') setCreateVoiceId(e.target.value);
                    }}
                    className="h-9 px-2 rounded-lg bg-[#0B0C0E] border border-white/10 text-white font-mono-tabular"
                  >
                    {GEMINI_PREBUILT_VOICES.map((p) => (
                      <option key={p.voiceId} value={p.voiceId}>
                        {p.voiceId}
                      </option>
                    ))}
                    <option value="__custom__">Tùy chỉnh</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={createVoiceId}
                    onChange={(e) => setCreateVoiceId(e.target.value)}
                    className="flex-1 h-9 px-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-white font-mono-tabular"
                  />
                </div>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">Ngôn ngữ</span>
                <select
                  value={createLanguage}
                  onChange={(e) => setCreateLanguage(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white"
                >
                  {VOICE_LANGUAGE_OPTIONS.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">Nguồn giọng</span>
                <select
                  value={createSourceType}
                  onChange={(e) =>
                    setCreateSourceType(e.target.value === 'custom' ? 'custom' : 'prebuilt')
                  }
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white"
                >
                  <option value="prebuilt">Prebuilt Voice</option>
                  <option value="custom">Custom Voice Resource</option>
                </select>
              </label>

              {createSourceType === 'custom' && (
                <label className="sm:col-span-2 block space-y-1">
                  <span className="text-[11px] font-semibold text-[#D1D5DB]">
                    Provider Resource ID
                  </span>
                  <input
                    type="text"
                    value={createProviderResourceId}
                    onChange={(e) => setCreateProviderResourceId(e.target.value)}
                    placeholder="projects/.../voices/..."
                    className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white font-mono-tabular"
                  />
                </label>
              )}

              <label className="sm:col-span-2 block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">
                  Chỉ dẫn phong cách đọc (Style Prompt)
                </span>
                <textarea
                  rows={2}
                  value={createStylePrompt}
                  onChange={(e) => setCreateStylePrompt(e.target.value)}
                  placeholder="Mô tả phong cách đọc, nhịp độ, sắc thái..."
                  className="w-full p-2.5 rounded-lg bg-[#0B0C0E] border border-white/10 text-white"
                />
              </label>

              <label className="sm:col-span-2 flex items-center gap-2 text-xs text-[#D1D5DB] cursor-pointer">
                <input
                  type="checkbox"
                  checked={createApproveImmediately}
                  onChange={(e) => setCreateApproveImmediately(e.target.checked)}
                  className="accent-[#D4A359]"
                />
                <span>Phê duyệt ngay (nếu bỏ chọn sẽ tạo ở trạng thái Thử nghiệm để Admin nghe thử trước)</span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                className="h-9 px-3.5 rounded-lg bg-white/[0.07] text-xs text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={creatingVoice}
                className="h-9 px-4 rounded-lg bg-[#D4A359] text-xs font-bold text-[#0B0C0E] cursor-pointer inline-flex items-center gap-1.5"
              >
                {creatingVoice && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Tạo bản ghi</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Archive Default Conflict Modal */}
      {archiveTarget && archiveConflict && (
        <div
          className="fixed inset-0 z-[95] bg-black/75 flex items-center justify-center p-4"
          onClick={() => {
            setArchiveTarget(null);
            setArchiveConflict(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-[#14161B] border border-amber-500/40 p-5 space-y-4"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-[#F5F5F7]">
                  Giọng "{archiveTarget.displayName}" đang được đặt làm mặc định
                </h3>
                <p className="text-xs text-[#D1D5DB] leading-relaxed">
                  Việc lưu trữ không xóa lịch sử âm thanh cũ và có thể khôi phục sau. Tuy nhiên, cấu hình mặc định dưới đây đang trỏ tới giọng này:
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-[#0B0C0E] border border-white/[0.08] p-3 text-xs space-y-1.5">
              {archiveConflict.isGlobalDefault && (
                <div className="text-amber-300 font-medium">
                  • Đang là Giọng mặc định chung toàn ứng dụng
                </div>
              )}
              {archiveConflict.affectedProjects.length > 0 && (
                <div>
                  <div className="text-amber-300 font-medium">
                    • Đang là mặc định riêng của {archiveConflict.affectedProjects.length} dự án:
                  </div>
                  <ul className="pl-4 mt-1 text-[#9CA3AF] space-y-0.5">
                    {archiveConflict.affectedProjects.map((p) => (
                      <li key={p.projectId}>
                        {p.projectName} ({p.projectId})
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <label className="block space-y-1 text-xs">
              <span className="text-[11px] font-semibold text-[#D1D5DB]">
                Chọn giọng thay thế cho cấu hình mặc định bị ảnh hưởng (tuỳ chọn)
              </span>
              <select
                value={replacementVoiceId}
                onChange={(e) => setReplacementVoiceId(e.target.value)}
                className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/10 text-white"
              >
                <option value="">
                  Không thay thế tự động (gỡ mặc định — người dùng tự chọn lại)
                </option>
                {approvedReplacementOptions.map((v) => (
                  <option key={v.voiceLibraryId} value={v.voiceLibraryId}>
                    {v.displayName} ({v.modelId} · {v.voiceId})
                  </option>
                ))}
              </select>
            </label>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setArchiveTarget(null);
                  setArchiveConflict(null);
                }}
                className="h-9 px-3.5 rounded-lg bg-white/[0.07] text-xs text-[#D1D5DB] cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={archivingBusy}
                onClick={() => void handleConfirmArchiveWithConflict()}
                className="h-9 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
              >
                {archivingBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Xác nhận lưu trữ</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Audit Log Modal */}
      {showAuditModal && (
        <div
          className="fixed inset-0 z-[90] bg-black/75 flex items-center justify-center p-4"
          onClick={() => setShowAuditModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[80vh] rounded-2xl bg-[#14161B] border border-white/15 flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
                <History className="w-4 h-4 text-[#E4B872]" />
                <span>Nhật ký thao tác quản trị Voice Library</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="w-7 h-7 rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {auditLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-[#9CA3AF]">
                  Chưa có nhật ký thao tác nào.
                </div>
              ) : (
                auditLogs.map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.06] text-xs space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#E4B872]">
                        {log.actorName} (@{log.actorUsername}) · {log.action}
                      </span>
                      <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                        {formatDateTime(log.timestamp)}
                      </span>
                    </div>
                    <div className="text-[#D1D5DB]">{log.summary}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
