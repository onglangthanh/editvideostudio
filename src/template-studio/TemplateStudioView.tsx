import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Award,
  BookOpen,
  ChevronRight,
  Copy,
  Edit3,
  Film,
  FolderPlus,
  Layers,
  Package,
  Play,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { AudioPlaybackEngine } from '../audio-engine/AudioPlaybackEngine';
import { PreviewCanvas } from '../preview/PreviewCanvas';
import {
  listBrandLogosFromDb,
  listCustomTemplatesFromDb,
  loadSharedIntroOutroFromDb,
} from '../project-manager/indexedDbStorage';
import {
  CinematicScriptTemplate,
  SCRIPT_FORMATS,
  SCRIPT_THEMES,
  ScriptAspectRatio,
  ScriptTheme,
} from '../types/scriptLibrary';
import { AudioClip, MediaAsset, ProjectState } from '../types/studio';
import {
  BrandAssetItem,
  BrandLogoAsset,
  CubeLutAsset,
  IntroOutroPreset,
  SharedIntroOutroConfig,
  TEMPLATE_CATEGORIES,
  TemplateSlotAssignment,
  TemplateUsageDraft,
  VideoTemplateDefinition,
  normalizeTemplateDefinition,
} from '../types/template';
import { generateId, getProjectDuration, roundTime } from '../utils/timecode';
import { BUILT_IN_TEMPLATES } from './builtInTemplates';
import { CreateTemplateModal } from './CreateTemplateModal';
import { GuidedShootingModal } from './GuidedShootingModal';
import { QuickAutoCustomTemplateLivePreview, QuickAutoScriptLivePreview } from './QuickAutoPreviewCard';
import { ScriptStoryboardView } from './ScriptStoryboardView';
import {
  ALL_CINEMATIC_SCRIPTS,
  getScriptsByThemeAndFormat,
  scriptTemplateToVideoTemplate,
} from './scripts/scriptLibrary';
import { DEFAULT_SHARED_INTRO_OUTRO } from './sharedIntroOutroDefaults';
import {
  clearActiveTemplateDraftFromDb,
  loadActiveTemplateDraftFromDb,
  savePersistedAdminTemplateId,
} from './templateDraftPersistence';
import {
  createInitialTemplateDraft,
  getTemplateEditableTexts,
  getTemplateReplaceableSlots,
  instantiateProjectFromTemplate,
} from './templateEngine';
import {
  StudioSessionInfo,
  canRoleViewTemplate,
  getStudioSessionInfo,
  repoDeletePersonalTemplate,
  repoListBrandAssets,
  repoListCubeLuts,
  repoListIntroOutroPresets,
  repoSavePersonalTemplate,
  subscribeStudioSession,
} from './templateRepository';
import { TemplateReplacerWorkspace } from './TemplateReplacerWorkspace';

interface TemplateStudioViewProps {
  currentProject: ProjectState;
  initialTemplate?: VideoTemplateDefinition | null;
  onClearInitialTemplate?: () => void;
  onOpenProjectInTimeline: (project: ProjectState) => Promise<void>;
  onExportCompiledProject: (project: ProjectState) => void;
  onSwitchToEditor: () => void;
  onSwitchToAdmin?: () => void;
  onBack?: () => void;
  backLabel?: string;
  onBackToHome?: () => void;
}

const THEME_ICONS: Record<ScriptTheme, React.ReactNode> = {
  brand: <Award className="w-5 h-5 shrink-0" />,
  product: <Package className="w-5 h-5 shrink-0" />,
  people: <Users className="w-5 h-5 shrink-0" />,
};

const FORMAT_RESOLUTION_LABELS: Record<ScriptAspectRatio, string> = {
  '9:16': '1080 × 1920 px',
  '4:5': '1080 × 1350 px',
  '1:1': '1080 × 1080 px',
  '16:9': '1920 × 1080 px',
};

const FORMAT_ICONS: Record<ScriptAspectRatio, React.ReactNode> = {
  '9:16': (
    <svg
      viewBox="0 0 24 24"
      className="w-6 h-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      aria-hidden="true"
    >
      <rect x="7" y="3" width="10" height="18" rx="2" />
    </svg>
  ),
  '4:5': (
    <svg
      viewBox="0 0 24 24"
      className="w-6 h-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      aria-hidden="true"
    >
      <rect x="6" y="4" width="12" height="15" rx="2" />
    </svg>
  ),
  '1:1': (
    <svg
      viewBox="0 0 24 24"
      className="w-6 h-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      aria-hidden="true"
    >
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  ),
  '16:9': (
    <svg
      viewBox="0 0 24 24"
      className="w-6 h-6 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      aria-hidden="true"
    >
      <rect x="3" y="6.5" width="18" height="11" rx="2" />
    </svg>
  ),
};

type QuickAutoStep = 'theme' | 'format' | 'templates';

export const TemplateStudioView: React.FC<TemplateStudioViewProps> = ({
  currentProject,
  initialTemplate = null,
  onClearInitialTemplate,
  onOpenProjectInTimeline,
  onExportCompiledProject,
  onSwitchToEditor,
  onSwitchToAdmin,
  onBack,
  backLabel,
  onBackToHome,
}) => {
  const [studioSession, setStudioSession] = useState<StudioSessionInfo>(() =>
    getStudioSessionInfo()
  );
  const [rawCustomTemplates, setRawCustomTemplates] = useState<VideoTemplateDefinition[]>([]);
  const [logos, setLogos] = useState<BrandLogoAsset[]>([]);
  const [brandAssets, setBrandAssets] = useState<BrandAssetItem[]>([]);
  const [presets, setPresets] = useState<IntroOutroPreset[]>([]);
  const [luts, setLuts] = useState<CubeLutAsset[]>([]);
  const [sharedConfig, setSharedConfig] = useState<SharedIntroOutroConfig>(
    DEFAULT_SHARED_INTRO_OUTRO
  );

  // Sequential Quick Auto flow state: 1. Theme -> 2. Aspect Ratio -> 3. Template Cards
  const [libraryMode, setLibraryMode] = useState<'scripts' | 'custom'>('scripts');
  const [wizardStep, setWizardStep] = useState<QuickAutoStep>('theme');
  const [selectedTheme, setSelectedTheme] = useState<ScriptTheme>('brand');
  const [selectedFormat, setSelectedFormat] = useState<ScriptAspectRatio>('9:16');
  const [selectedScript, setSelectedScript] = useState<CinematicScriptTemplate | null>(null);
  const [guidedShootingScript, setGuidedShootingScript] =
    useState<CinematicScriptTemplate | null>(null);

  const [activeTemplate, setActiveTemplate] = useState<VideoTemplateDefinition | null>(
    () => initialTemplate ?? null
  );
  const activeTemplateRef = useRef<VideoTemplateDefinition | null>(activeTemplate);
  activeTemplateRef.current = activeTemplate;
  const userSelectedTemplateRef = useRef<boolean>(Boolean(initialTemplate));

  useEffect(() => {
    if (initialTemplate) {
      userSelectedTemplateRef.current = true;
      setRestoredDraftSession(null);
      setActiveTemplate(initialTemplate);
    }
  }, [initialTemplate]);
  const [restoredDraftSession, setRestoredDraftSession] = useState<{
    templateId: string;
    projectName: string;
    draft: TemplateUsageDraft;
    uploadedMedia: MediaAsset[];
  } | null>(null);
  const [confirmDeleteTemplateId, setConfirmDeleteTemplateId] = useState<string | null>(null);
  const [customTemplateError, setCustomTemplateError] = useState<string | null>(null);
  const [previewTemplate, setPreviewTemplate] = useState<VideoTemplateDefinition | null>(null);
  const [previewPlayhead, setPreviewPlayhead] = useState(0);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);

  useEffect(() => {
    setStudioSession(getStudioSessionInfo());
    return subscribeStudioSession((next) => setStudioSession(next));
  }, []);

  const customTemplates = useMemo(
    () =>
      rawCustomTemplates.filter((t) =>
        canRoleViewTemplate(t, studioSession.role, studioSession.username)
      ),
    [rawCustomTemplates, studioSession.role, studioSession.username]
  );

  // Precompute all 45 converted VideoTemplateDefinitions for draft restoration compatibility
  const allScriptVideoTemplates = useMemo(
    () => ALL_CINEMATIC_SCRIPTS.map(scriptTemplateToVideoTemplate),
    []
  );

  // Load independent Template Studio stores from IndexedDB + restore any unfinished replacer draft
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [savedTemplates, savedLogos, savedConfig, ba, pr, lt, savedDraft] =
          await Promise.all([
            listCustomTemplatesFromDb(),
            listBrandLogosFromDb(),
            loadSharedIntroOutroFromDb(),
            repoListBrandAssets(),
            repoListIntroOutroPresets(),
            repoListCubeLuts(),
            loadActiveTemplateDraftFromDb().catch(() => null),
          ]);
        if (!active) return;
        const normalizedCustom = savedTemplates.map(normalizeTemplateDefinition);
        setRawCustomTemplates(normalizedCustom);
        const visibleCustom = normalizedCustom.filter((t) =>
          canRoleViewTemplate(t, studioSession.role, studioSession.username)
        );
        setLogos(savedLogos);
        setBrandAssets(ba);
        setPresets(pr);
        setLuts(lt);
        if (savedConfig) {
          setSharedConfig(savedConfig);
        }

        if (savedDraft) {
          if (userSelectedTemplateRef.current || activeTemplateRef.current) {
            return;
          }
          const allAvailable = [
            ...visibleCustom,
            ...allScriptVideoTemplates,
            ...BUILT_IN_TEMPLATES.map(normalizeTemplateDefinition),
          ];
          const matched = allAvailable.find((t) => t.id === savedDraft.templateId);
          if (matched) {
            let reconciledDraft = savedDraft.draft;
            if ((matched.updatedAt ?? 0) > (savedDraft.templateUpdatedAt ?? 0)) {
              const updatedSlots = getTemplateReplaceableSlots(matched);
              const nextAssignments = { ...savedDraft.draft.assignments };
              for (const slot of updatedSlots) {
                const prevAssign = nextAssignments[slot.id];
                const minD = slot.replaceableRules?.minDuration ?? 0.5;
                const maxD = slot.replaceableRules?.maxDuration ?? Math.max(60, slot.duration);
                const speed = Math.max(0.25, Math.min(4, slot.speed ?? 1));
                if (!prevAssign || !prevAssign.mediaAssetId) {
                  nextAssignments[slot.id] = {
                    slotId: slot.id,
                    customDuration: slot.duration,
                    trimStart: slot.inPoint ?? 0,
                    trimEnd:
                      slot.outPoint ?? roundTime((slot.inPoint ?? 0) + slot.duration * speed),
                    fit: 'cover',
                    useOriginalAudio: false,
                    shortBehavior: prevAssign?.shortBehavior || 'loop',
                  };
                } else {
                  const baseDur = prevAssign.customDuration ?? slot.duration;
                  nextAssignments[slot.id] = {
                    ...prevAssign,
                    fit: prevAssign.fit || 'cover',
                    customDuration: Math.max(minD, Math.min(maxD, baseDur)),
                    useOriginalAudio: prevAssign.useOriginalAudio ?? false,
                  };
                }
              }
              reconciledDraft = {
                ...savedDraft.draft,
                aspectRatio: matched.aspectRatio,
                assignments: nextAssignments,
              };
            }
            if (!active || userSelectedTemplateRef.current || activeTemplateRef.current) {
              return;
            }
            setRestoredDraftSession({
              templateId: savedDraft.templateId,
              projectName: savedDraft.projectName,
              draft: reconciledDraft,
              uploadedMedia: savedDraft.uploadedMedia,
            });
            setActiveTemplate(matched);
          }
        }
      } catch {
        // Keep defaults cleanly if IndexedDB empty
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Step 3: Exact 5 scripts for chosen Theme + Format
  const fiveScripts = useMemo(
    () => getScriptsByThemeAndFormat(selectedTheme, selectedFormat),
    [selectedTheme, selectedFormat]
  );

  const matchingCustomTemplates = useMemo(
    () => customTemplates.filter((t) => t.aspectRatio === selectedFormat),
    [customTemplates, selectedFormat]
  );

  // Lightweight live preview project for custom templates modal
  const previewModalProject = useMemo(() => {
    if (!previewTemplate) return null;
    const draft = createInitialTemplateDraft(previewTemplate, sharedConfig, logos);
    return instantiateProjectFromTemplate({
      template: previewTemplate,
      draft,
      mediaPool: [],
      logos,
      brandAssets,
      introOutroPresets: presets,
      sharedConfig,
      projectName: previewTemplate.name,
    });
  }, [previewTemplate, sharedConfig, logos, brandAssets, presets]);

  const previewModalDuration = useMemo(
    () => (previewModalProject ? getProjectDuration(previewModalProject.clips) : 0),
    [previewModalProject]
  );

  const previewModalAudioClips = useMemo(
    () =>
      previewModalProject
        ? previewModalProject.clips.filter((c): c is AudioClip => c.type === 'audio')
        : [],
    [previewModalProject]
  );

  const handleSaveNewTemplate = async (tpl: VideoTemplateDefinition) => {
    setCustomTemplateError(null);
    const saved = await repoSavePersonalTemplate(tpl);
    setRawCustomTemplates((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
    setLibraryMode('custom');
  };

  const handleDuplicateCustomTemplate = async (tpl: VideoTemplateDefinition) => {
    setCustomTemplateError(null);
    try {
      const now = Date.now();
      const copy = normalizeTemplateDefinition({
        ...tpl,
        id: generateId('tpl_copy'),
        templateCode: tpl.templateCode ? `${tpl.templateCode}-COPY` : undefined,
        name: `${tpl.name} (Bản sao)`,
        isBuiltIn: false,
        status: 'published',
        version: 1,
        createdBy: undefined,
        createdAt: now,
        updatedAt: now,
      });
      const saved = await repoSavePersonalTemplate(copy);
      setRawCustomTemplates((prev) => [saved, ...prev.filter((item) => item.id !== saved.id)]);
    } catch (err) {
      setCustomTemplateError(
        err instanceof Error ? err.message : 'Không thể nhân bản mẫu này.'
      );
    }
  };

  const handleDeleteCustomTemplate = async (templateId: string) => {
    setCustomTemplateError(null);
    try {
      await repoDeletePersonalTemplate(templateId);
      setRawCustomTemplates((prev) => prev.filter((t) => t.id !== templateId));
      setConfirmDeleteTemplateId(null);
    } catch (err) {
      setConfirmDeleteTemplateId(null);
      setCustomTemplateError(
        err instanceof Error ? err.message : 'Không thể xóa mẫu này.'
      );
    }
  };

  const openTemplateInWorkspace = (tpl: VideoTemplateDefinition) => {
    userSelectedTemplateRef.current = true;
    setPreviewPlaying(false);
    setPreviewTemplate(null);
    setRestoredDraftSession(null);
    setActiveTemplate(tpl);
  };

  const handleUseScriptTemplate = (script: CinematicScriptTemplate) => {
    userSelectedTemplateRef.current = true;
    const converted = scriptTemplateToVideoTemplate(script);
    setSelectedScript(null);
    setGuidedShootingScript(null);
    openTemplateInWorkspace(converted);
  };

  const handleCompleteGuidedShooting = (
    script: CinematicScriptTemplate,
    capturedBySceneNumber: Record<number, MediaAsset>
  ) => {
    const converted = scriptTemplateToVideoTemplate(script);
    const baseDraft = createInitialTemplateDraft(converted, sharedConfig, logos);
    const uploadedMedia = Object.values(capturedBySceneNumber);
    const nextAssignments: Record<string, TemplateSlotAssignment> = {
      ...baseDraft.assignments,
    };

    const slots = getTemplateReplaceableSlots(converted);
    slots.forEach((slot) => {
      const sceneNum = slot.slotOrder ?? 0;
      const asset = capturedBySceneNumber[sceneNum];
      if (!asset) return;
      const prev = nextAssignments[slot.id];
      const speed = Math.max(0.25, Math.min(4, slot.speed ?? 1));
      const desiredTrimEnd = roundTime(
        Math.min(asset.duration || slot.duration * speed, slot.duration * speed)
      );
      nextAssignments[slot.id] = {
        ...prev,
        slotId: slot.id,
        mediaAssetId: asset.id,
        trimStart: 0,
        trimEnd: Math.max(0.5, desiredTrimEnd),
        customDuration: prev?.customDuration ?? slot.duration,
        fit: 'cover',
        shortBehavior:
          asset.type === 'video' && asset.duration < slot.duration * speed
            ? 'loop'
            : prev?.shortBehavior || 'loop',
      };
    });

    userSelectedTemplateRef.current = true;
    setGuidedShootingScript(null);
    setSelectedScript(null);
    setRestoredDraftSession({
      templateId: converted.id,
      projectName: script.name,
      draft: {
        ...baseDraft,
        assignments: nextAssignments,
      },
      uploadedMedia,
    });
    setActiveTemplate(converted);
  };

  // Active Replace-Slot Workspace
  if (activeTemplate) {
    const isRestoredMatch =
      restoredDraftSession && restoredDraftSession.templateId === activeTemplate.id;
    const initialDraft = isRestoredMatch
      ? restoredDraftSession.draft
      : createInitialTemplateDraft(activeTemplate, sharedConfig, logos);
    return (
      <TemplateReplacerWorkspace
        key={activeTemplate.id}
        template={activeTemplate}
        logos={logos}
        brandAssets={brandAssets}
        introOutroPresets={presets}
        luts={luts}
        sharedConfig={sharedConfig}
        initialDraft={initialDraft}
        initialUploadedMedia={isRestoredMatch ? restoredDraftSession.uploadedMedia : undefined}
        initialProjectName={isRestoredMatch ? restoredDraftSession.projectName : undefined}
        onBackToLibrary={() => {
          setRestoredDraftSession(null);
          setActiveTemplate(null);
          clearActiveTemplateDraftFromDb().catch(() => {});
          if (initialTemplate) {
            onClearInitialTemplate?.();
            if (onBack) {
              onBack();
            } else {
              onBackToHome?.();
            }
          }
        }}
        onOpenInTimelineEditor={onOpenProjectInTimeline}
        onExportCompiledProject={onExportCompiledProject}
      />
    );
  }

  // Step 4: Storyboard / Shot List Detail View
  if (selectedScript) {
    return (
      <>
        <ScriptStoryboardView
          script={selectedScript}
          onUseTemplate={handleUseScriptTemplate}
          onStartGuidedShooting={(sc) => setGuidedShootingScript(sc)}
          onBackToLibrary={() => setSelectedScript(null)}
        />

        {guidedShootingScript && (
          <GuidedShootingModal
            script={guidedShootingScript}
            onClose={() => setGuidedShootingScript(null)}
            onCompleteWithCapturedMedia={handleCompleteGuidedShooting}
          />
        )}
      </>
    );
  }

  const activeThemeObj = SCRIPT_THEMES.find((t) => t.id === selectedTheme);
  const activeFormatObj = SCRIPT_FORMATS.find((f) => f.id === selectedFormat);

  const handleHeaderBack = () => {
    if (libraryMode === 'custom') {
      setLibraryMode('scripts');
      return;
    }
    if (wizardStep === 'templates') {
      setWizardStep('format');
      return;
    }
    if (wizardStep === 'format') {
      setWizardStep('theme');
      return;
    }
    if (onBack) {
      onBack();
    } else if (onBackToHome) {
      onBackToHome();
    } else {
      onSwitchToEditor();
    }
  };

  const rootBackButtonText =
    libraryMode === 'scripts' && wizardStep === 'theme' && backLabel
      ? backLabel
      : 'Trở lại';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0B0C0E] overflow-hidden">
      {/* Sub-Header Bar with Contextual Back ("Trở lại") + Breadcrumbs */}
      <div className="px-3 sm:px-6 py-2.5 sm:py-3 border-b border-white/10 bg-[#111317] flex flex-wrap items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-wrap">
          <button
            type="button"
            onClick={handleHeaderBack}
            className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
            <span>{rootBackButtonText}</span>
          </button>

          {libraryMode === 'scripts' ? (
            <div className="flex items-center gap-1.5 text-xs min-w-0 flex-wrap">
              <button
                type="button"
                onClick={() => setWizardStep('theme')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  wizardStep === 'theme'
                    ? 'bg-[#D4A359]/20 text-[#D4A359] border border-[#D4A359]/40'
                    : 'text-[#9CA3AF] hover:text-[#F5F5F7]'
                }`}
              >
                1. Chủ đề
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-white/25 shrink-0" />
              <button
                type="button"
                disabled={wizardStep === 'theme'}
                onClick={() => setWizardStep('format')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  wizardStep === 'format'
                    ? 'bg-[#D4A359]/20 text-[#D4A359] border border-[#D4A359]/40 cursor-pointer'
                    : wizardStep === 'templates'
                    ? 'text-[#E5E7EB] hover:text-white cursor-pointer'
                    : 'text-[#6B7280] cursor-not-allowed'
                }`}
              >
                2. Tỷ lệ khung{wizardStep !== 'theme' && activeThemeObj ? ` (${activeThemeObj.label})` : ''}
              </button>
              <ChevronRight className="w-3.5 h-3.5 text-white/25 shrink-0" />
              <span
                className={`px-2.5 py-1 rounded-lg font-medium whitespace-nowrap ${
                  wizardStep === 'templates'
                    ? 'bg-[#D4A359]/20 text-[#D4A359] border border-[#D4A359]/40'
                    : 'text-[#6B7280]'
                }`}
              >
                3. Chọn mẫu{wizardStep === 'templates' ? ` (${selectedFormat})` : ''}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs font-semibold text-[#D4A359]">
              <Layers className="w-3.5 h-3.5" />
              <span>Mẫu tự tạo ({customTemplates.length})</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {customTemplates.length > 0 && (
            <button
              type="button"
              onClick={() =>
                setLibraryMode((m) => (m === 'custom' ? 'scripts' : 'custom'))
              }
              className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer transition-colors ${
                libraryMode === 'custom'
                  ? 'bg-[#D4A359] border-[#D4A359] text-[#0B0C0E]'
                  : 'bg-[#191C23] border-white/10 text-[#E5E7EB] hover:border-[#D4A359]/45'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Mẫu tự tạo ({customTemplates.length})</span>
            </button>
          )}

          {onSwitchToAdmin && studioSession.isAdmin && (
            <button
              type="button"
              onClick={onSwitchToAdmin}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-xs font-semibold text-[#E5E7EB] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#D4A359]" />
              <span className="hidden sm:inline">Admin Control Center</span>
              <span className="sm:hidden">Admin</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            disabled={currentProject.clips.length === 0}
            title={
              currentProject.clips.length === 0
                ? 'Hãy dựng ít nhất 1 clip trên Timeline rồi tạo Template từ dự án hiện tại'
                : 'Lưu dự án đang dựng thành Template tái sử dụng'
            }
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] disabled:opacity-40 disabled:cursor-not-allowed border border-[#D4A359]/40 text-xs font-semibold text-[#E8C587] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#D4A359]" />
            <span className="hidden md:inline">Tạo Template từ dự án hiện tại</span>
            <span className="md:hidden">Tạo mẫu</span>
          </button>
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="max-w-7xl mx-auto p-4 sm:p-6 space-y-6">
          {libraryMode === 'scripts' ? (
            <>
              {/* STAGE 1: 3 THEME CHOICES */}
              {wizardStep === 'theme' && (
                <section className="max-w-4xl mx-auto py-2 sm:py-6 space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#D4A359]">
                        Quick Auto · Bước 1 / 3
                      </div>
                      <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F5F5F7]">
                        Chọn chủ đề video bạn muốn dựng
                      </h1>
                      <p className="text-xs sm:text-sm text-[#9CA3AF]">
                        Chọn 1 trong 3 chủ đề để chuyển sang bước chọn tỷ lệ khung hình chuẩn.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleHeaderBack}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#161920] hover:bg-[#1E222C] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>{rootBackButtonText}</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {SCRIPT_THEMES.map((theme, idx) => (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => {
                          setSelectedTheme(theme.id);
                          setWizardStep('format');
                        }}
                        className="group rounded-2xl bg-[#14161B] hover:bg-[#191D24] border border-white/10 hover:border-[#D4A359]/60 p-5 text-left transition-all cursor-pointer flex flex-col justify-between gap-5 min-h-[190px] shadow-[0_12px_32px_rgba(0,0,0,0.4)] hover:-translate-y-0.5"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="w-11 h-11 rounded-xl bg-[#D4A359]/15 border border-[#D4A359]/35 text-[#D4A359] flex items-center justify-center group-hover:bg-[#D4A359] group-hover:text-[#0B0C0E] transition-colors">
                              {THEME_ICONS[theme.id]}
                            </span>
                            <span className="text-[11px] font-mono-tabular text-[#9CA3AF]">
                              0{idx + 1} · {theme.enLabel}
                            </span>
                          </div>

                          <div>
                            <h2 className="text-base sm:text-lg font-display font-bold text-[#F5F5F7]">
                              {theme.label}
                            </h2>
                            <p className="text-xs text-[#9CA3AF] mt-1 leading-relaxed">
                              {theme.shortDesc}
                            </p>
                          </div>
                        </div>

                        <div className="pt-3 border-t border-white/8 flex items-center justify-between text-xs font-semibold text-[#D4A359]">
                          <span>20 mẫu (4 tỷ lệ khung)</span>
                          <span className="flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                            <span>Chọn chủ đề</span>
                            <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* STAGE 2: 4 ASPECT RATIO CHOICES (9:16, 4:5, 1:1, 16:9) */}
              {wizardStep === 'format' && (
                <section className="max-w-5xl mx-auto py-2 sm:py-6 space-y-6">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div className="space-y-1">
                      <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#D4A359]">
                        Quick Auto · Bước 2 / 3 · Chủ đề: {activeThemeObj?.label}
                      </div>
                      <h1 className="text-xl sm:text-2xl font-display font-bold text-[#F5F5F7]">
                        Chọn định dạng tỷ lệ khung hình
                      </h1>
                      <p className="text-xs sm:text-sm text-[#9CA3AF]">
                        Chọn tỷ lệ phù hợp với nền tảng đăng tải để mở danh sách mẫu xem trước tự động.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setWizardStep('theme')}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-[#161920] hover:bg-[#1E222C] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                      <span>Trở lại chọn chủ đề</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {SCRIPT_FORMATS.map((fmt) => (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => {
                          setSelectedFormat(fmt.id);
                          setWizardStep('templates');
                        }}
                        className="group rounded-2xl bg-[#14161B] hover:bg-[#191D24] border border-white/10 hover:border-[#D4A359]/60 p-5 text-left transition-all cursor-pointer flex flex-col justify-between gap-4 min-h-[210px] hover:-translate-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="px-2.5 py-1 rounded-lg bg-[#D4A359]/15 border border-[#D4A359]/35 text-xs font-mono-tabular font-bold text-[#D4A359]">
                            {fmt.ratioText}
                          </span>
                          <span className="text-[10.5px] font-mono-tabular text-[#9CA3AF]">
                            {FORMAT_RESOLUTION_LABELS[fmt.id]}
                          </span>
                        </div>

                        {/* Visual Aspect Box Diagram */}
                        <div className="flex-1 flex items-center justify-center py-2">
                          <div className="w-14 h-14 rounded-xl bg-[#0B0C0E] border border-white/10 flex items-center justify-center text-[#E5E7EB] group-hover:text-[#D4A359] group-hover:border-[#D4A359]/45 transition-colors">
                            {FORMAT_ICONS[fmt.id]}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <h2 className="text-base font-display font-bold text-[#F5F5F7]">
                              {fmt.label}
                            </h2>
                            <ArrowRight className="w-4 h-4 text-[#D4A359] opacity-80 group-hover:translate-x-0.5 transition-transform" />
                          </div>
                          <p className="text-[11px] text-[#9CA3AF]">{fmt.platforms}</p>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              )}

              {/* STAGE 3: TEMPLATE CARDS WITH ZERO-CLICK FAST AUTO-PLAYING PREVIEWS */}
              {wizardStep === 'templates' && (
                <div className="space-y-4 pb-6">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
                    <div className="space-y-0.5">
                      <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[#D4A359]">
                        Quick Auto · Bước 3 / 3 · Xem trước tự động không cần bấm
                      </div>
                      <h2 className="text-base sm:text-lg font-display font-bold text-[#F5F5F7]">
                        {activeThemeObj?.label} · Khung {activeFormatObj?.label} ({selectedFormat})
                      </h2>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setWizardStep('format')}
                        className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#161920] hover:bg-[#1E222C] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                        <span>Trở lại chọn tỷ lệ</span>
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {fiveScripts.map((script) => (
                      <article
                        key={script.id}
                        className="rounded-2xl bg-[#14161B] border border-white/10 hover:border-[#D4A359]/50 transition-colors overflow-hidden flex flex-col"
                      >
                        {/* Header info above live auto-preview */}
                        <div className="p-4 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-mono-tabular text-[#D4A359]">
                            <span>
                              {script.code} · {script.editingStyle}
                            </span>
                            <span className="text-[#E5E7EB]">
                              {script.totalDuration}s · {script.sceneCount} cảnh
                            </span>
                          </div>

                          <h3 className="text-sm sm:text-base font-display font-bold text-[#F5F5F7] leading-snug">
                            {script.name}
                          </h3>

                          <p className="text-xs text-[#9CA3AF] leading-relaxed line-clamp-2">
                            {script.concept}
                          </p>
                        </div>

                        {/* Zero-click Lightweight Auto-Playing Animated Preview */}
                        <QuickAutoScriptLivePreview script={script} />

                        {/* Card Footer CTAs: Instant Use + Detailed Script */}
                        <div className="p-3.5 sm:p-4 flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleUseScriptTemplate(script)}
                            className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>DÙNG MẪU NGAY</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setSelectedScript(script)}
                            className="min-h-[42px] px-3 py-2 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <BookOpen className="w-3.5 h-3.5 text-[#D4A359]" />
                            <span>Kịch bản</span>
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>

                  {/* Optional Matching Custom Templates for Selected Aspect Ratio */}
                  {matchingCustomTemplates.length > 0 && (
                    <div className="pt-4 border-t border-white/10 space-y-3">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-display font-bold text-[#E8C587]">
                          Mẫu tự tạo khớp khung {selectedFormat} ({matchingCustomTemplates.length})
                        </h3>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                        {matchingCustomTemplates.map((tpl) => {
                          const slotCount = getTemplateReplaceableSlots(tpl).length;
                          const textCount = getTemplateEditableTexts(tpl).length;
                          return (
                            <article
                              key={tpl.id}
                              className="rounded-2xl bg-[#14161B] border border-white/10 hover:border-[#D4A359]/45 transition-colors overflow-hidden flex flex-col"
                            >
                              <div className="p-3.5 space-y-1">
                                <div className="text-[11px] text-[#D4A359] font-mono-tabular">
                                  {tpl.aspectRatio} · {Math.round(tpl.totalDuration)}s · Thay{' '}
                                  {slotCount} đoạn
                                  {textCount > 0 ? ` · ${textCount} chữ` : ''}
                                </div>
                                <h4 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                                  {tpl.name}
                                </h4>
                              </div>
                              <QuickAutoCustomTemplateLivePreview
                                template={tpl}
                                onOpenFullPreview={() => {
                                  setPreviewPlayhead(0);
                                  setPreviewPlaying(true);
                                  setPreviewTemplate(tpl);
                                }}
                              />
                              <div className="p-3.5 flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openTemplateInWorkspace(tpl)}
                                  className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] cursor-pointer"
                                >
                                  Sử dụng mẫu
                                </button>
                              </div>
                            </article>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          ) : (
            /* Custom Saved Templates (Admin/User Created) */
            <div className="space-y-4 pb-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-display font-bold text-[#F5F5F7]">
                  Mẫu tự tạo ({customTemplates.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setLibraryMode('scripts')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[#161920] hover:bg-[#1E222C] border border-white/12 text-xs font-semibold text-[#F5F5F7] flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-[#D4A359]" />
                  <span>Trở lại Quick Auto</span>
                </button>
              </div>

              {customTemplateError && (
                <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/35 text-xs text-red-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{customTemplateError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCustomTemplateError(null)}
                    className="text-red-200 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {customTemplates.length === 0 ? (
                <div className="rounded-2xl bg-[#14161B] border border-white/10 p-10 text-center space-y-2">
                  <Film className="w-8 h-8 text-[#D4A359]/70 mx-auto" />
                  <div className="text-sm font-semibold text-[#F5F5F7]">
                    Chưa có mẫu tự tạo nào
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {customTemplates.map((tpl) => {
                    const slotCount = getTemplateReplaceableSlots(tpl).length;
                    const textCount = getTemplateEditableTexts(tpl).length;
                    const catLabel =
                      TEMPLATE_CATEGORIES.find((c) => c.id === tpl.category)?.label ||
                      'Mẫu video';

                    return (
                      <article
                        key={tpl.id}
                        className="rounded-2xl bg-[#14161B] border border-white/10 hover:border-[#D4A359]/45 transition-colors overflow-hidden flex flex-col"
                      >
                        <div className="p-3.5 sm:p-4 space-y-1.5 flex-1">
                          <div className="text-[11px] text-[#D4A359] font-medium font-mono-tabular">
                            {catLabel} · {tpl.aspectRatio} · {Math.round(tpl.totalDuration)}s ·{' '}
                            {tpl.status === 'draft' ? 'Bản nháp' : 'Mẫu tự tạo'}
                          </div>
                          <h3 className="text-sm font-display font-bold text-[#F5F5F7] leading-snug">
                            {tpl.name}
                          </h3>
                          <div className="text-[11px] text-[#9CA3AF] font-mono-tabular pt-0.5">
                            Cần thay {slotCount} đoạn
                            {textCount > 0 ? ` · Sửa ${textCount} nội dung chữ` : ''}
                          </div>
                        </div>

                        <QuickAutoCustomTemplateLivePreview
                          template={tpl}
                          onOpenFullPreview={() => {
                            setPreviewPlayhead(0);
                            setPreviewPlaying(true);
                            setPreviewTemplate(tpl);
                          }}
                        />

                        <div className="p-3.5 sm:p-4 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openTemplateInWorkspace(tpl)}
                            className="flex-1 min-w-[130px] min-h-[44px] px-3 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                          >
                            <span>Sử dụng mẫu</span>
                          </button>

                          {onSwitchToAdmin && studioSession.isAdmin && (
                            <button
                              type="button"
                              onClick={() => {
                                savePersistedAdminTemplateId(tpl.id);
                                onSwitchToAdmin();
                              }}
                              title="Mở mẫu này trong Admin Control Center để sửa cấu trúc"
                              aria-label="Sửa cấu trúc mẫu"
                              className="min-h-[44px] px-2.5 rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#E8C587] text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>Sửa</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => void handleDuplicateCustomTemplate(tpl)}
                            title="Nhân bản mẫu"
                            aria-label="Nhân bản mẫu"
                            className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1B1E25] hover:bg-[#252A34] border border-white/10 text-[#9CA3AF] hover:text-[#F5F5F7] flex items-center justify-center cursor-pointer"
                          >
                            <Copy className="w-4 h-4" />
                          </button>

                          {confirmDeleteTemplateId === tpl.id ? (
                            <div className="w-full sm:w-auto flex items-center justify-end gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => void handleDeleteCustomTemplate(tpl.id)}
                                className="min-h-[44px] px-3 rounded-xl bg-red-500 hover:bg-red-600 text-[11px] font-bold text-white cursor-pointer whitespace-nowrap"
                              >
                                Xác nhận xóa
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteTemplateId(null)}
                                className="min-h-[44px] px-3 rounded-xl bg-[#1B1E25] border border-white/10 text-[11px] text-[#9CA3AF] cursor-pointer whitespace-nowrap"
                              >
                                Hủy
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteTemplateId(tpl.id)}
                              title="Xóa mẫu đã lưu"
                              aria-label="Xóa mẫu đã lưu"
                              className="min-h-[44px] min-w-[44px] rounded-xl bg-[#1B1E25] hover:bg-red-500/20 border border-white/10 text-[#9CA3AF] hover:text-red-300 flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Quick Lightweight Preview Modal (Custom templates) */}
      {previewTemplate && previewModalProject && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <div className="w-full max-w-4xl bg-[#14161B] border border-white/12 rounded-2xl overflow-hidden flex flex-col max-h-[92vh]">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-sm font-display font-bold text-[#F5F5F7] truncate">
                  Xem trước: {previewTemplate.name}
                </h3>
                <div className="text-[11px] text-[#9CA3AF] font-mono-tabular">
                  {previewTemplate.aspectRatio} · {Math.round(previewModalDuration)}s ·{' '}
                  {getTemplateReplaceableSlots(previewTemplate).length} phân đoạn thay thế
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPreviewPlaying(false);
                  setPreviewTemplate(null);
                }}
                aria-label="Đóng xem trước"
                className="min-w-[36px] min-h-[36px] rounded-lg hover:bg-white/10 text-[#9CA3AF] flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <AudioPlaybackEngine
              audioClips={previewModalAudioClips}
              media={previewModalProject.media}
              tracks={previewModalProject.tracks}
              playheadTime={previewPlayhead}
              isPlaying={previewPlaying}
            />

            <div className="h-[52vh] min-h-[280px] bg-[#0B0C0E]">
              <PreviewCanvas
                clips={previewModalProject.clips}
                media={previewModalProject.media}
                tracks={previewModalProject.tracks}
                globalColor={previewModalProject.globalColor}
                luts={luts}
                aspectRatio={previewModalProject.aspectRatio}
                playheadTime={previewPlayhead}
                totalDuration={previewModalDuration}
                isPlaying={previewPlaying}
                selectedClipIds={[]}
                onSetPlayheadTime={setPreviewPlayhead}
                onSetIsPlaying={setPreviewPlaying}
                onSetAspectRatio={() => {}}
                onSelectClip={() => {}}
                onUpdateClipPosition={() => {}}
                lockAspectRatio
                disableCanvasTransform
              />
            </div>

            <div className="px-4 py-3 border-t border-white/10 bg-[#111317] flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => openTemplateInWorkspace(previewTemplate)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#D4A359] hover:bg-[#E2B874] text-xs font-bold text-[#0B0C0E] cursor-pointer"
              >
                Sử dụng mẫu này
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin: Create or Update Template From Current Project Modal */}
      <CreateTemplateModal
        isOpen={isCreateModalOpen}
        currentProject={currentProject}
        existingTemplate={
          currentProject.sourceTemplateId
            ? customTemplates.find((t) => t.id === currentProject.sourceTemplateId) ?? null
            : null
        }
        onClose={() => setIsCreateModalOpen(false)}
        onSaveTemplate={handleSaveNewTemplate}
      />
    </div>
  );
};
