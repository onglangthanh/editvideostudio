import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileAudio,
  History,
  Loader2,
  Mic,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Square,
  Star,
  Volume2,
  Wand2,
} from 'lucide-react';
import { SUPER_PLATFORMS, type SuperCompositionPlanItem, type SuperMessageItem, type SuperPlatformId, type SuperPlatformPost } from '../super-editor/types';
import {
  getStudioSessionInfo,
  subscribeStudioSession,
} from '../template-studio/templateRepository';
import {
  estimateReadingDurationSec,
  resolveActiveVoiceSelection,
  type PreparedTtsTextResult,
  type VoiceConfigurationSnapshot,
  type VoiceDefaultsConfig,
  type VoiceLibraryEntry,
  type VoiceStatus,
} from './types';
import {
  fetchApprovedVoiceLibrary,
  fetchTtsSnapshots,
  generateTtsAudioOnServer,
  prepareTtsTextOnServer,
  setProjectDefaultVoiceOnServer,
} from './voiceApiClient';

export interface SuperTtsPrefillSource {
  planId?: string;
  contentRef?: string;
  title?: string;
  text: string;
  requestedAt: number;
}

interface SuperTtsWorkspacePanelProps {
  projectId: string;
  projectName: string;
  brandName: string;
  plans: SuperCompositionPlanItem[];
  messages?: SuperMessageItem[];
  postsByPlanId: Record<string, SuperPlatformPost[]>;
  prefillSource?: SuperTtsPrefillSource | null;
  onNotify?: (msg: string) => void;
}

type ExtractScope = 'body_cta' | 'full_post' | 'hook_only' | 'message_core';

function buildTextFromPost(post: SuperPlatformPost, scope: ExtractScope): string {
  if (scope === 'hook_only') {
    return post.hook.trim();
  }
  if (scope === 'body_cta') {
    return [post.hook, post.description, post.cta]
      .map((s) => (s || '').trim())
      .filter(Boolean)
      .join('\n\n');
  }
  return [post.title, post.hook, post.description, post.cta]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join('\n\n');
}

function formatDateTime(ts: number): string {
  try {
    return new Date(ts).toLocaleString('vi-VN', {
      hour12: false,
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export const SuperTtsWorkspacePanel: React.FC<SuperTtsWorkspacePanelProps> = ({
  projectId,
  projectName,
  brandName,
  plans,
  messages = [],
  postsByPlanId,
  prefillSource,
  onNotify,
}) => {
  const [isAuthenticated, setIsAuthenticated] = useState(
    () => getStudioSessionInfo().isAuthenticated
  );

  // Voice Library & defaults state (strictly approved voices only)
  const [loadingVoices, setLoadingVoices] = useState(true);
  const [voicesError, setVoicesError] = useState<string | null>(null);
  const [approvedVoices, setApprovedVoices] = useState<VoiceLibraryEntry[]>([]);
  const [defaults, setDefaults] = useState<VoiceDefaultsConfig>({
    globalDefaultVoiceLibraryId: null,
    projectDefaults: {},
    updatedAt: 0,
    updatedBy: '',
  });
  const [defaultDiagnostics, setDefaultDiagnostics] = useState<{
    globalDefaultStatus: VoiceStatus | null;
    globalDefaultAvailable: boolean | null;
    projectDefaultStatus: VoiceStatus | null;
    projectDefaultAvailable: boolean | null;
  } | null>(null);
  const [explicitVoiceId, setExplicitVoiceId] = useState<string | null>(null);
  const [savingProjectDefault, setSavingProjectDefault] = useState(false);

  // Content source & isolated narration text state (never mutates original content)
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [selectedPlatform, setSelectedPlatform] = useState<SuperPlatformId>('facebook');
  const [extractScope, setExtractScope] = useState<ExtractScope>('body_cta');
  const [contentRefLabel, setContentRefLabel] = useState<string>('custom');
  const [narrationText, setNarrationText] = useState<string>('');
  const [paragraphLines, setParagraphLines] = useState<string[]>([]);

  // Text preparation state
  const [preparingText, setPreparingText] = useState(false);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [preparedDraft, setPreparedDraft] = useState<PreparedTtsTextResult | null>(null);
  const [preparedEditableText, setPreparedEditableText] = useState<string>('');
  const [preparedConfirmed, setPreparedConfirmed] = useState<boolean>(false);

  // Allowed user voice settings (no modelId/voiceId edits)
  const [speakingRate, setSpeakingRate] = useState<number>(1.0);
  const [customStyleNote, setCustomStyleNote] = useState<string>('');

  // Synthesis & Audio playback state
  const [generatingAudio, setGeneratingAudio] = useState(false);
  const [generateError, setGenerateError] = useState<string | null>(null);
  const [currentSnapshot, setCurrentSnapshot] =
    useState<VoiceConfigurationSnapshot | null>(null);
  const [snapshots, setSnapshots] = useState<VoiceConfigurationSnapshot[]>([]);
  const [isPlayingMain, setIsPlayingMain] = useState(false);
  const [playingSampleUrl, setPlayingSampleUrl] = useState<string | null>(null);
  const mainAudioRef = useRef<HTMLAudioElement | null>(null);
  const sampleAudioRef = useRef<HTMLAudioElement | null>(null);
  const lastAppliedPrefillRef = useRef<number>(0);

  useEffect(() => {
    const unsub = subscribeStudioSession((info) => {
      setIsAuthenticated(info.isAuthenticated);
    });
    return () => unsub();
  }, []);

  const loadVoiceData = useCallback(async () => {
    setLoadingVoices(true);
    setVoicesError(null);
    try {
      const [libRes, snapList] = await Promise.all([
        fetchApprovedVoiceLibrary(projectId),
        fetchTtsSnapshots(projectId).catch(() => [] as VoiceConfigurationSnapshot[]),
      ]);
      setApprovedVoices(libRes.voices);
      setDefaults(libRes.defaults);
      setDefaultDiagnostics(libRes.defaultDiagnostics);
      setSnapshots(snapList);
      if (snapList.length > 0) {
        const latestSuccess = snapList.find((s) => s.result.status === 'success');
        if (latestSuccess) setCurrentSnapshot((prev) => prev ?? latestSuccess);
      }
    } catch (err) {
      setVoicesError(
        err instanceof Error ? err.message : 'Không thể tải danh sách giọng đọc.'
      );
    } finally {
      setLoadingVoices(false);
    }
  }, [projectId]);

  useEffect(() => {
    void loadVoiceData();
    return () => {
      mainAudioRef.current?.pause();
      sampleAudioRef.current?.pause();
    };
  }, [loadVoiceData]);

  // Apply explicit prefill sent from 5A ("Tạo giọng đọc" button)
  useEffect(() => {
    if (!prefillSource || prefillSource.requestedAt === lastAppliedPrefillRef.current) {
      return;
    }
    lastAppliedPrefillRef.current = prefillSource.requestedAt;
    if (prefillSource.planId) setSelectedPlanId(prefillSource.planId);
    setContentRefLabel(prefillSource.contentRef || prefillSource.title || 'content_export');
    setNarrationText(prefillSource.text);
    setParagraphLines(
      prefillSource.text
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
    );
    setPreparedDraft(null);
    setPreparedConfirmed(false);
    setPreparedEditableText('');
  }, [prefillSource]);

  // Auto-populate from first available plan/post if narrationText is still empty on initial load
  useEffect(() => {
    if (narrationText.trim() || prefillSource) return;
    const firstPlan = plans[0];
    if (firstPlan) {
      setSelectedPlanId(firstPlan.planId);
      const posts = postsByPlanId[firstPlan.planId] || [];
      const firstPost = posts[0];
      if (firstPost) {
        setSelectedPlatform(firstPost.platform);
        const text = buildTextFromPost(firstPost, 'body_cta');
        setNarrationText(text);
        setContentRefLabel(`${firstPlan.outputName} · ${firstPost.platform}`);
        setParagraphLines(
          text
            .split(/\n{2,}/)
            .map((p) => p.trim())
            .filter(Boolean)
        );
        return;
      }
      const planFallback = [
        firstPlan.titleLine1 || firstPlan.messageTitle,
        firstPlan.titleLine2 || firstPlan.coreMessage,
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim();
      if (planFallback) {
        setNarrationText(planFallback);
        setContentRefLabel(`${firstPlan.outputName} · Tiêu đề`);
        return;
      }
    }
    if (messages[0]?.coreMessage) {
      setNarrationText(messages[0].coreMessage);
      setContentRefLabel(`Thông điệp: ${messages[0].title}`);
    }
  }, [plans, postsByPlanId, messages, narrationText, prefillSource]);

  // Resolve active voice with strict priority (Explicit -> Project Default -> Global Default -> None)
  const resolvedVoice = useMemo(
    () =>
      resolveActiveVoiceSelection({
        explicitVoiceLibraryId: explicitVoiceId,
        projectId,
        approvedVoices,
        defaults,
      }),
    [explicitVoiceId, projectId, approvedVoices, defaults]
  );

  // Sync default speaking rate when active voice changes (without regenerating audio!)
  useEffect(() => {
    if (resolvedVoice.voice) {
      setSpeakingRate(resolvedVoice.voice.supportedParams.speakingRate ?? 1.0);
    }
  }, [resolvedVoice.voice?.voiceLibraryId]);

  const effectiveVoice = resolvedVoice.voice;
  const projectDefaultVoiceId = defaults.projectDefaults[projectId]?.voiceLibraryId ?? null;
  const globalDefaultVoiceId = defaults.globalDefaultVoiceLibraryId;

  const diagnosticAlert = useMemo(() => {
    if (resolvedVoice.unavailableReason) return resolvedVoice.unavailableReason;
    if (
      !explicitVoiceId &&
      projectDefaultVoiceId &&
      defaultDiagnostics?.projectDefaultStatus &&
      defaultDiagnostics.projectDefaultStatus !== 'approved'
    ) {
      return `Giọng mặc định riêng của dự án (${projectDefaultVoiceId}) hiện không còn ở trạng thái Đã phê duyệt. Hệ thống không tự động đổi sang giọng khác — vui lòng chọn giọng mới bên dưới.`;
    }
    if (
      !explicitVoiceId &&
      !projectDefaultVoiceId &&
      globalDefaultVoiceId &&
      defaultDiagnostics?.globalDefaultStatus &&
      defaultDiagnostics.globalDefaultStatus !== 'approved'
    ) {
      return `Giọng mặc định chung (${globalDefaultVoiceId}) hiện không còn ở trạng thái Đã phê duyệt. Vui lòng chọn một giọng đọc khả dụng.`;
    }
    return null;
  }, [
    resolvedVoice.unavailableReason,
    explicitVoiceId,
    projectDefaultVoiceId,
    globalDefaultVoiceId,
    defaultDiagnostics,
  ]);

  const activeTextForSpeech = preparedConfirmed
    ? preparedEditableText.trim()
    : narrationText.trim();

  const charCount = activeTextForSpeech.length;
  const wordCount = activeTextForSpeech
    ? activeTextForSpeech.split(/\s+/).filter(Boolean).length
    : 0;
  const estimatedDurationSec = estimateReadingDurationSec(activeTextForSpeech);

  const handleLoadFromSelectedSource = (
    planIdVal: string,
    platformVal: SuperPlatformId,
    scopeVal: ExtractScope
  ) => {
    const plan = plans.find((p) => p.planId === planIdVal);
    if (!plan) return;
    if (scopeVal === 'message_core') {
      const text = `${plan.messageTitle}\n\n${plan.coreMessage}`.trim();
      setNarrationText(text);
      setContentRefLabel(`${plan.outputName} · Thông điệp`);
      setParagraphLines(
        text
          .split(/\n{2,}/)
          .map((p) => p.trim())
          .filter(Boolean)
      );
      setPreparedDraft(null);
      setPreparedConfirmed(false);
      return;
    }
    const posts = postsByPlanId[plan.planId] || [];
    const post = posts.find((p) => p.platform === platformVal) ?? posts[0];
    if (!post) {
      const fallback = `${plan.messageTitle}\n\n${plan.coreMessage}`.trim();
      setNarrationText(fallback);
      setContentRefLabel(`${plan.outputName} · Thông điệp`);
      setParagraphLines([fallback]);
      setPreparedDraft(null);
      setPreparedConfirmed(false);
      return;
    }
    const text = buildTextFromPost(post, scopeVal);
    setNarrationText(text);
    setContentRefLabel(`${plan.outputName} · ${post.platform}`);
    setParagraphLines(
      text
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter(Boolean)
    );
    setPreparedDraft(null);
    setPreparedConfirmed(false);
  };

  const handlePrepareText = async () => {
    if (!narrationText.trim()) {
      setPrepareError('Vui lòng nhập hoặc chọn văn bản trước khi chuẩn bị.');
      return;
    }
    setPreparingText(true);
    setPrepareError(null);
    try {
      const result = await prepareTtsTextOnServer({
        rawText: narrationText,
        brandName,
        language: effectiveVoice?.language || 'vi-VN',
        voiceLibraryId: effectiveVoice?.voiceLibraryId,
      });
      setPreparedDraft(result);
      setPreparedEditableText(result.preparedText);
      setPreparedConfirmed(false);
      onNotify?.('Đã chuẩn bị văn bản đọc — hãy xem lại và xác nhận trước khi tạo âm thanh.');
    } catch (err) {
      setPrepareError(
        err instanceof Error ? err.message : 'Không thể chuẩn bị văn bản đọc.'
      );
    } finally {
      setPreparingText(false);
    }
  };

  const handleToggleProjectDefault = async (voiceLibraryId: string | null) => {
    if (!isAuthenticated) {
      onNotify?.(
        'Vui lòng đăng nhập tài khoản để lưu giọng mặc định riêng cho dự án này.'
      );
      return;
    }
    setSavingProjectDefault(true);
    try {
      const nextDefaults = await setProjectDefaultVoiceOnServer({
        projectId,
        projectName,
        voiceLibraryId,
      });
      setDefaults(nextDefaults);
      onNotify?.(
        voiceLibraryId
          ? 'Đã đặt giọng mặc định riêng cho dự án này (không ảnh hưởng các dự án khác).'
          : 'Đã gỡ mặc định riêng của dự án — quay lại dùng mặc định chung.'
      );
    } catch (err) {
      onNotify?.(
        err instanceof Error
          ? err.message
          : 'Không thể cập nhật mặc định riêng của dự án.'
      );
    } finally {
      setSavingProjectDefault(false);
    }
  };

  const handleGenerateAudio = async () => {
    if (!effectiveVoice) {
      setGenerateError('Vui lòng chọn một giọng đọc đã được phê duyệt từ Voice Library.');
      return;
    }
    if (!activeTextForSpeech) {
      setGenerateError('Văn bản đầu vào đang trống.');
      return;
    }
    setGeneratingAudio(true);
    setGenerateError(null);

    const activePlan = plans.find((p) => p.planId === selectedPlanId);
    const sceneSegments = activePlan
      ? activePlan.scenes.map((s) => ({
          sceneIndex: s.slotIndex,
          label: `[${s.resolvedGroup.toUpperCase()}] ${s.assetName}`,
          text: activePlan.coreMessage,
          endSec: s.durationSec,
        }))
      : undefined;

    try {
      const snap = await generateTtsAudioOnServer({
        voiceLibraryId: effectiveVoice.voiceLibraryId,
        projectId,
        projectName,
        planId: selectedPlanId || undefined,
        contentRef: contentRefLabel || undefined,
        inputText: narrationText.trim(),
        preparedText: activeTextForSpeech,
        customStyleNote: effectiveVoice.supportedParams.allowStyleOverride
          ? customStyleNote.trim()
          : undefined,
        speakingRate,
        sceneSegments,
      });
      setCurrentSnapshot(snap);
      setSnapshots((prev) => [snap, ...prev]);
      onNotify?.(
        `Đã tạo file âm thanh (${snap.result.durationSec ?? 0}s · ${effectiveVoice.displayName}).`
      );
    } catch (err) {
      setGenerateError(
        err instanceof Error ? err.message : 'Không thể tạo âm thanh từ văn bản.'
      );
      await loadVoiceData();
    } finally {
      setGeneratingAudio(false);
    }
  };

  const toggleMainPlayback = () => {
    const audioEl = mainAudioRef.current;
    if (!audioEl || !currentSnapshot?.result.audioUrl) return;
    if (isPlayingMain) {
      audioEl.pause();
      setIsPlayingMain(false);
    } else {
      sampleAudioRef.current?.pause();
      setPlayingSampleUrl(null);
      void audioEl.play().then(
        () => setIsPlayingMain(true),
        () => setIsPlayingMain(false)
      );
    }
  };

  const replayMainPlayback = () => {
    const audioEl = mainAudioRef.current;
    if (!audioEl || !currentSnapshot?.result.audioUrl) return;
    sampleAudioRef.current?.pause();
    setPlayingSampleUrl(null);
    audioEl.currentTime = 0;
    void audioEl.play().then(
      () => setIsPlayingMain(true),
      () => setIsPlayingMain(false)
    );
  };

  const toggleSamplePreview = (url: string) => {
    if (playingSampleUrl === url && sampleAudioRef.current) {
      sampleAudioRef.current.pause();
      setPlayingSampleUrl(null);
      return;
    }
    if (!sampleAudioRef.current) {
      sampleAudioRef.current = new Audio();
      sampleAudioRef.current.onended = () => setPlayingSampleUrl(null);
      sampleAudioRef.current.onerror = () => setPlayingSampleUrl(null);
    }
    mainAudioRef.current?.pause();
    setIsPlayingMain(false);
    sampleAudioRef.current.pause();
    sampleAudioRef.current.src = url;
    setPlayingSampleUrl(url);
    void sampleAudioRef.current.play().catch(() => setPlayingSampleUrl(null));
  };

  const handleDownloadWav = (snap: VoiceConfigurationSnapshot) => {
    if (!snap.result.audioUrl) return;
    const baseName = `${snap.projectName || 'SuperEditor'}_${snap.voiceDisplayNameAtCreation}_${snap.snapshotId}`
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .slice(0, 64);
    const sep = snap.result.audioUrl.includes('?') ? '&' : '?';
    const url = `${snap.result.audioUrl}${sep}download=1&name=${encodeURIComponent(`${baseName}.wav`)}`;
    const a = document.createElement('a');
    a.href = url;
    a.download = `${baseName}.wav`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-[#F5F5F7] flex items-center gap-2">
            <Mic className="w-4 h-4 text-[#E4B872]" />
            <span>4. Tạo Giọng Đọc (Text-to-Speech)</span>
          </h2>
          <p className="text-[11.5px] text-[#9CA3AF] mt-0.5">
            Chuẩn hóa văn bản đọc, chọn giọng đã phê duyệt từ Voice Library, nghe thử và tải file âm thanh WAV chất lượng cao (không làm thay đổi nội dung bài viết gốc).
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadVoiceData()}
          className="h-8 px-3 rounded-lg bg-[#0B0C0E] hover:bg-white/[0.06] border border-white/[0.1] text-xs font-medium text-[#D1D5DB] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingVoices ? 'animate-spin' : ''}`} />
          <span>Làm mới danh sách giọng</span>
        </button>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Left 7 Cols: Input Text + Prepare Script + Output Player */}
        <div className="lg:col-span-7 space-y-4">
          {/* 1. Source Picker & Input Text */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#F5F5F7]">
                1. Văn bản đầu vào (Lấy từ Super Editor hoặc nhập mới)
              </div>
              <div className="text-[11px] font-mono-tabular text-[#E4B872]">
                {charCount} ký tự · {wordCount} từ · ~{estimatedDurationSec}s đọc
              </div>
            </div>

            {plans.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.07] text-xs">
                <select
                  value={selectedPlanId}
                  onChange={(e) => {
                    setSelectedPlanId(e.target.value);
                    handleLoadFromSelectedSource(
                      e.target.value,
                      selectedPlatform,
                      extractScope
                    );
                  }}
                  aria-label="Chọn Video / Kế hoạch"
                  className="sm:col-span-2 h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-white"
                >
                  <option value="">-- Chọn video trong kế hoạch --</option>
                  {plans.map((p) => (
                    <option key={p.planId} value={p.planId}>
                      #{p.index} {p.outputName} · {p.messageTitle}
                    </option>
                  ))}
                </select>

                <select
                  value={selectedPlatform}
                  onChange={(e) => {
                    const plat = e.target.value as SuperPlatformId;
                    setSelectedPlatform(plat);
                    if (selectedPlanId) {
                      handleLoadFromSelectedSource(selectedPlanId, plat, extractScope);
                    }
                  }}
                  aria-label="Chọn nền tảng bài viết"
                  className="h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-white"
                >
                  {SUPER_PLATFORMS.map((sp) => (
                    <option key={sp.id} value={sp.id}>
                      {sp.label}
                    </option>
                  ))}
                </select>

                <select
                  value={extractScope}
                  onChange={(e) => {
                    const scope = e.target.value as ExtractScope;
                    setExtractScope(scope);
                    if (selectedPlanId) {
                      handleLoadFromSelectedSource(
                        selectedPlanId,
                        selectedPlatform,
                        scope
                      );
                    }
                  }}
                  aria-label="Phạm vi trích xuất"
                  className="h-8 px-2.5 rounded-lg bg-[#13161C] border border-white/[0.1] text-white"
                >
                  <option value="body_cta">Hook + Thân bài + CTA</option>
                  <option value="full_post">Toàn bài (gồm Tiêu đề)</option>
                  <option value="hook_only">Chỉ Câu Hook mở đầu</option>
                  <option value="message_core">Thông điệp cốt lõi</option>
                </select>
              </div>
            )}

            {paragraphLines.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-[#9CA3AF]">Chọn nhanh 1 đoạn:</span>
                {paragraphLines.slice(0, 6).map((para, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setNarrationText(para);
                      setPreparedDraft(null);
                      setPreparedConfirmed(false);
                    }}
                    className="h-6 px-2 rounded bg-[#0B0C0E] hover:bg-white/[0.08] border border-white/[0.08] text-[10.5px] text-[#D1D5DB] cursor-pointer"
                  >
                    Đoạn {idx + 1} ({para.slice(0, 18)}...)
                  </button>
                ))}
              </div>
            )}

            <textarea
              rows={7}
              value={narrationText}
              onChange={(e) => {
                setNarrationText(e.target.value);
                if (preparedConfirmed) {
                  setPreparedConfirmed(false);
                }
              }}
              placeholder="Dán hoặc chỉnh sửa lời đọc tại đây (chỉnh sửa ở đây KHÔNG làm thay đổi bài đăng gốc trong mục Xuất Video)..."
              className="w-full p-3 rounded-xl bg-[#0B0C0E] border border-white/[0.1] text-xs text-[#F5F5F7] leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] text-[#9CA3AF]">
                Nguồn: <strong className="text-[#D1D5DB]">{contentRefLabel}</strong> · An toàn: không ghi đè bài viết gốc.
              </span>

              <button
                type="button"
                disabled={preparingText || !narrationText.trim()}
                onClick={() => void handlePrepareText()}
                className="h-9 px-3.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                {preparingText ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#E4B872]" />
                ) : (
                  <Wand2 className="w-3.5 h-3.5 text-[#E4B872]" />
                )}
                <span>Chuẩn bị văn bản đọc</span>
              </button>
            </div>

            {prepareError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/35 text-xs text-red-200">
                {prepareError}
              </div>
            )}
          </section>

          {/* 2. Prepared Text Review & Confirmation */}
          {preparedDraft && (
            <section className="rounded-xl bg-[#13161C] border border-[#D4A359]/45 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-[#E4B872] flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4" />
                  <span>2. Kiểm tra & Xác nhận Văn bản đã chuẩn bị để đọc</span>
                </div>
                {preparedConfirmed ? (
                  <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10.5px] font-semibold text-emerald-300">
                    Đã xác nhận dùng bản này để đọc
                  </span>
                ) : (
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-[10.5px] font-semibold text-amber-200">
                    Chờ bạn kiểm tra & xác nhận
                  </span>
                )}
              </div>

              <textarea
                rows={6}
                value={preparedEditableText}
                onChange={(e) => {
                  setPreparedEditableText(e.target.value);
                  setPreparedConfirmed(false);
                }}
                className="w-full p-3 rounded-xl bg-[#0B0C0E] border border-white/[0.12] text-xs text-white leading-relaxed"
              />

              {preparedDraft.changeNotes.length > 0 && (
                <div className="rounded-lg bg-[#0B0C0E] border border-white/[0.06] p-2.5 text-[11px] space-y-1">
                  <div className="font-semibold text-[#D1D5DB]">Các điểm đã xử lý nhịp & phát âm:</div>
                  <ul className="list-disc pl-4 text-[#9CA3AF] space-y-0.5">
                    {preparedDraft.changeNotes.map((note, idx) => (
                      <li key={idx}>{note}</li>
                    ))}
                  </ul>
                </div>
              )}

              {preparedDraft.hardWordsSuggestions.length > 0 && (
                <div className="rounded-lg bg-[#0B0C0E] border border-white/[0.06] p-2.5 text-[11px] space-y-1">
                  <div className="font-semibold text-[#D1D5DB]">Gợi ý đọc từ khó / thuật ngữ:</div>
                  <div className="flex flex-wrap gap-1.5">
                    {preparedDraft.hardWordsSuggestions.map((item, idx) => (
                      <span
                        key={idx}
                        title={item.reason}
                        className="px-2 py-1 rounded bg-[#13161C] border border-white/[0.08] text-[#D1D5DB]"
                      >
                        <strong className="text-[#E4B872]">{item.term}</strong> → {item.suggestedReading}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPreparedDraft(null);
                    setPreparedConfirmed(false);
                  }}
                  className="h-8 px-3 rounded-lg bg-white/[0.07] text-xs text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Giữ nguyên văn bản gốc</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPreparedConfirmed(true)}
                  className="h-8 px-3.5 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Xác nhận sử dụng văn bản đã chuẩn bị</span>
                </button>
              </div>
            </section>
          )}

          {/* 3. Generate Audio & Playback Result */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#F5F5F7]">
                  5. Tạo âm thanh, Nghe thử & Tải file
                </div>
                <div className="text-[11px] text-[#9CA3AF]">
                  {effectiveVoice
                    ? `Giọng đang chọn: ${effectiveVoice.displayName} (${effectiveVoice.language})`
                    : 'Chưa có giọng đọc hợp lệ được chọn.'}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {currentSnapshot && effectiveVoice && (
                  <button
                    type="button"
                    disabled={generatingAudio}
                    onClick={() => void handleGenerateAudio()}
                    className="h-9 px-3 rounded-lg bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.12] disabled:opacity-45 text-xs font-semibold text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#E4B872]" />
                    <span>Tạo lại</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={generatingAudio || !effectiveVoice || !activeTextForSpeech}
                  onClick={() => void handleGenerateAudio()}
                  className="h-9 px-4 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] disabled:opacity-45 text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {generatingAudio ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Volume2 className="w-3.5 h-3.5" />
                  )}
                  <span>{generatingAudio ? 'Đang tạo giọng đọc...' : 'Tạo âm thanh'}</span>
                </button>
              </div>
            </div>

            {generateError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{generateError}</span>
              </div>
            )}

            {currentSnapshot && currentSnapshot.result.status === 'success' && currentSnapshot.result.audioUrl && (
              <div className="p-3.5 rounded-xl bg-[#0B0C0E] border border-emerald-500/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileAudio className="w-4 h-4 text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="font-bold text-white truncate">
                        {currentSnapshot.voiceDisplayNameAtCreation} · v{currentSnapshot.configVersion}
                      </div>
                      <div className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                        {currentSnapshot.result.durationSec ?? 0}s ·{' '}
                        {currentSnapshot.result.sampleRateHz ?? 24000}Hz WAV ·{' '}
                        {Math.round((currentSnapshot.result.sizeBytes ?? 0) / 1024)} KB
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={toggleMainPlayback}
                      className="h-8 px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {isPlayingMain ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      <span>{isPlayingMain ? 'Tạm dừng' : 'Nghe thử'}</span>
                    </button>

                    <button
                      type="button"
                      onClick={replayMainPlayback}
                      className="h-8 px-2.5 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] text-xs text-[#D1D5DB] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Nghe lại</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDownloadWav(currentSnapshot)}
                      className="h-8 px-3 rounded-lg bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Tải WAV</span>
                    </button>
                  </div>
                </div>

                <audio
                  ref={mainAudioRef}
                  controls
                  src={currentSnapshot.result.audioUrl}
                  onPlay={() => setIsPlayingMain(true)}
                  onPause={() => setIsPlayingMain(false)}
                  onEnded={() => setIsPlayingMain(false)}
                  className="w-full h-9"
                />
              </div>
            )}
          </section>
        </div>

        {/* Right 5 Cols: Approved Voice Picker + Allowed User Params + History Snapshots */}
        <div className="lg:col-span-5 space-y-4">
          {/* 3. Approved Voice Selector */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="text-xs font-bold text-[#F5F5F7]">
                3. Chọn giọng đọc (Voice Library Đã phê duyệt)
              </div>
              <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                {approvedVoices.length} giọng
              </span>
            </div>

            {diagnosticAlert && (
              <div className="p-2.5 rounded-lg bg-amber-500/15 border border-amber-500/40 text-xs text-amber-200 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{diagnosticAlert}</span>
              </div>
            )}

            {voicesError && (
              <div className="p-2.5 rounded-lg bg-red-500/15 border border-red-500/35 text-xs text-red-200">
                {voicesError}
              </div>
            )}

            {loadingVoices ? (
              <div className="py-8 flex items-center justify-center gap-2 text-xs text-[#9CA3AF]">
                <Loader2 className="w-4 h-4 animate-spin text-[#E4B872]" />
                <span>Đang tải các giọng đã phê duyệt...</span>
              </div>
            ) : approvedVoices.length === 0 ? (
              <div className="p-4 rounded-lg bg-[#0B0C0E] border border-white/[0.07] text-xs text-[#9CA3AF] text-center">
                Chưa có giọng đọc nào ở trạng thái Đã phê duyệt. Vui lòng liên hệ Quản trị viên phê duyệt giọng trong Voice Library.
              </div>
            ) : (
              <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
                {approvedVoices.map((voice) => {
                  const isSelected = effectiveVoice?.voiceLibraryId === voice.voiceLibraryId;
                  const isProjDef = projectDefaultVoiceId === voice.voiceLibraryId;
                  const isGlobDef = globalDefaultVoiceId === voice.voiceLibraryId;
                  const samplePlaying =
                    Boolean(voice.sampleAudioUrl) &&
                    playingSampleUrl === voice.sampleAudioUrl;

                  return (
                    <div
                      key={voice.voiceLibraryId}
                      onClick={() => setExplicitVoiceId(voice.voiceLibraryId)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setExplicitVoiceId(voice.voiceLibraryId);
                        }
                      }}
                      className={`p-3 rounded-xl border cursor-pointer transition-colors space-y-1.5 ${
                        isSelected
                          ? 'bg-[#1A1F29] border-[#D4A359]/80'
                          : 'bg-[#0B0C0E] border-white/[0.07] hover:border-white/[0.16]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-[#F5F5F7]">
                              {voice.displayName}
                            </span>
                            {isProjDef && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-semibold text-emerald-300">
                                Mặc định dự án
                              </span>
                            )}
                            {isGlobDef && (
                              <span className="px-1.5 py-0.5 rounded bg-[#D4A359]/20 border border-[#D4A359]/50 text-[10px] font-semibold text-[#E4B872]">
                                Mặc định chung
                              </span>
                            )}
                          </div>
                          <div className="text-[10.5px] text-[#9CA3AF]">
                            Ngôn ngữ: {voice.language}
                          </div>
                        </div>

                        {voice.sampleAudioUrl && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleSamplePreview(voice.sampleAudioUrl!);
                            }}
                            className="h-7 px-2.5 rounded bg-white/[0.07] hover:bg-white/[0.14] text-[10.5px] font-medium text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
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

                      <p className="text-[11px] text-[#9CA3AF] leading-snug">
                        {voice.description}
                      </p>

                      {voice.approvedStylePrompt && (
                        <div className="text-[10.5px] text-[#D1D5DB] italic line-clamp-2">
                          Phong cách: "{voice.approvedStylePrompt}"
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Project-Specific Default Action */}
            {effectiveVoice && (
              <div className="pt-2 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2 text-xs">
                {projectDefaultVoiceId === effectiveVoice.voiceLibraryId ? (
                  <button
                    type="button"
                    disabled={savingProjectDefault}
                    onClick={() => void handleToggleProjectDefault(null)}
                    className="h-8 px-3 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-[11px] font-semibold text-emerald-300 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                    <span>Bỏ mặc định riêng của dự án này</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={savingProjectDefault}
                    onClick={() =>
                      void handleToggleProjectDefault(effectiveVoice.voiceLibraryId)
                    }
                    className="h-8 px-3 rounded-lg bg-white/[0.07] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-[#E5E7EB] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Star className="w-3.5 h-3.5 text-[#E4B872]" />
                    <span>Đặt làm mặc định riêng cho dự án này</span>
                  </button>
                )}

                {!isAuthenticated && (
                  <span className="text-[10.5px] text-[#9CA3AF]">
                    Cần đăng nhập để lưu mặc định riêng cho dự án.
                  </span>
                )}
              </div>
            )}
          </section>

          {/* 4. Allowed Voice Adjustments */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-3 text-xs">
            <div className="text-xs font-bold text-[#F5F5F7]">
              4. Thiết lập giọng đọc được phép điều chỉnh
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-semibold text-[#D1D5DB]">Tốc độ đọc</span>
                <span className="font-mono-tabular text-[#E4B872]">
                  {speakingRate.toFixed(2)}x
                </span>
              </div>
              <input
                type="range"
                min={0.75}
                max={1.35}
                step={0.05}
                value={speakingRate}
                onChange={(e) => setSpeakingRate(parseFloat(e.target.value))}
                className="w-full accent-[#D4A359]"
              />
            </div>

            {effectiveVoice?.supportedParams.allowStyleOverride ? (
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-[#D1D5DB]">
                  Ghi chú sắc thái đọc bổ sung (tùy chọn)
                </span>
                <input
                  type="text"
                  value={customStyleNote}
                  onChange={(e) => setCustomStyleNote(e.target.value)}
                  placeholder="VD: Nhấn mạnh phần thông số kỹ thuật và CTA..."
                  className="w-full h-9 px-3 rounded-lg bg-[#0B0C0E] border border-white/[0.1] text-white"
                />
              </label>
            ) : (
              <div className="text-[11px] text-[#9CA3AF]">
                Giọng đọc này sử dụng chỉ dẫn phong cách cố định đã được Admin khóa.
              </div>
            )}
          </section>

          {/* Snapshots History */}
          <section className="rounded-xl bg-[#13161C] border border-white/[0.08] p-4 space-y-2.5">
            <div className="text-xs font-bold text-[#F5F5F7] flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <History className="w-3.5 h-3.5 text-[#E4B872]" />
                <span>Lịch sử bản thu & Voice Snapshot ({snapshots.length})</span>
              </span>
            </div>

            {snapshots.length === 0 ? (
              <div className="py-6 text-center text-[11px] text-[#9CA3AF]">
                Chưa có file âm thanh nào được tạo trong dự án này.
              </div>
            ) : (
              <div className="space-y-2 max-h-[260px] overflow-y-auto pr-1">
                {snapshots.map((snap) => (
                  <div
                    key={snap.snapshotId}
                    className="p-2.5 rounded-lg bg-[#0B0C0E] border border-white/[0.07] text-[11px] space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white truncate">
                        {snap.voiceDisplayNameAtCreation} (v{snap.configVersion})
                      </span>
                      <span className="text-[10px] font-mono-tabular text-[#9CA3AF] shrink-0">
                        {formatDateTime(snap.createdAt)}
                      </span>
                    </div>
                    <div className="font-mono-tabular text-[10px] text-[#9CA3AF] truncate">
                      {snap.voiceLibraryId} · {snap.modelId} · {snap.voiceId}
                    </div>
                    <p className="text-[#D1D5DB] line-clamp-1">{snap.preparedText}</p>
                    {snap.result.status === 'success' && snap.result.audioUrl ? (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="font-mono-tabular text-emerald-300">
                          {snap.result.durationSec ?? 0}s WAV
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCurrentSnapshot(snap)}
                            className="h-6 px-2 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[10.5px] text-white cursor-pointer"
                          >
                            Mở nghe
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownloadWav(snap)}
                            className="h-6 px-2 rounded bg-[#D4A359]/20 hover:bg-[#D4A359]/30 text-[10.5px] text-[#E4B872] cursor-pointer"
                          >
                            Tải về
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="text-red-300">{snap.result.errorMessage}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
