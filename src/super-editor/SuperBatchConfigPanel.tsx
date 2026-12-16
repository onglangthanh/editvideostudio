import React, { useEffect, useMemo, useState } from 'react';
import { subscribeMotionTemplates } from '../motion-studio/motionTemplateRepository';
import { subscribeMotionTitleRepository } from '../motion-title-studio/motionTitleRepository';
import {
  listAllUniversalTemplates,
  subscribeUniversalMotionRepo,
} from '../unified-motion/universalRepository';
import { UniversalMotionTemplate } from '../unified-motion/universalTypes';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Edit3,
  FileUp,
  FolderOpen,
  Layers,
  Loader2,
  Music,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Shuffle,
  Sliders,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { renderLutThumbnailDataUrl } from '../color-engine/lutPresets';
import {
  BatchIntroOutroOption,
  BatchLutApplyScope,
  BatchLutMode,
  BatchLutOption,
  BatchMusicEndMode,
  BatchMusicOption,
  BatchMusicStartAnchor,
  BatchMusicTimelineMode,
  BatchOverlayEndMode,
  BatchOverlayMode,
  BatchOverlayOption,
  BatchOverlayTimingMode,
  BatchSlotPickMode,
  BatchSlotSourceScope,
  BatchTitleContentItem,
  BatchTitleMode,
  BatchTitleStartMode,
  isBatchStandardProfile,
} from '../music-sync/batchRhythmEngine';
import {
  parseRhythmDurationSequence,
  type RhythmParseResult,
} from '../music-sync/syncPlanner';
import { getEnabledAspectRatiosForProfile } from '../profile-system/profileEngine';
import type {
  EditingProfile,
  SupportedProfileAspectRatio,
} from '../profile-system/types';
import { ExportResolutionPreset } from '../render-engine/types';
import { MiniTitleTemplateCanvas } from '../template-studio/simple-editor/MiniTitleTemplateCanvas';
import { TransitionSettingsEditor } from '../transitions/TransitionSettingsEditor';
import type { TransitionProfileSettings } from '../transitions/types';
import {
  AspectRatio,
  MediaAsset,
  OverlayBlendMode,
  TitleAnimationPresetId,
} from '../types/studio';
import { CubeLutAsset, RhythmProfileItem, TitleDesignTemplate } from '../types/template';
import { generateId } from '../utils/timecode';
import { TITLE_ANIMATION_PRESETS } from '../utils/titleAnimationEngine';
import {
  SUPER_ALLOCATION_PRESETS,
  SUPER_ASSET_GROUPS,
  SuperAllocationPresetId,
  SuperBatchFeasibilityReport,
  SuperCompositionPlanItem,
  SuperEditorBatchConfig,
} from './types';

export type SuperPackagingSubTab =
  | 'intro'
  | 'outro'
  | 'music'
  | 'title'
  | 'overlay'
  | 'lut'
  | 'transition';
export type SuperDriveSlotKey = 'intro' | 'outro' | 'music' | 'overlay' | 'lut';

const OVERLAY_BLEND_MODES: Array<{ value: OverlayBlendMode; label: string }> = [
  { value: 'source-over', label: 'Mặc định (Alpha)' },
  { value: 'screen', label: 'Screen (Lọc nền đen)' },
  { value: 'lighten', label: 'Lighten (Sáng nhẹ)' },
  { value: 'overlay', label: 'Overlay (Tương phản)' },
  { value: 'soft-light', label: 'Soft Light' },
];

interface SuperBatchConfigPanelProps {
  config: SuperEditorBatchConfig;
  onChangeConfig: React.Dispatch<React.SetStateAction<SuperEditorBatchConfig>>;
  totalTargetVideos: number;
  feasibility: SuperBatchFeasibilityReport;
  plans: SuperCompositionPlanItem[];
  planErrors: string[];
  planSeed: number;
  setPlanSeed: React.Dispatch<React.SetStateAction<number>>;
  isAdminLoggedIn: boolean;
  rhythmProfiles: RhythmProfileItem[];
  mergedRhythmProfiles: RhythmProfileItem[];
  editingProfiles: EditingProfile[];
  customOverrideIdSet: Set<string>;
  standardProfileCount: number;
  candidateProfileCount: number;
  onOpenProfileStudio?: () => void;
  rhythmEditorOpen: boolean;
  setRhythmEditorOpen: React.Dispatch<React.SetStateAction<boolean>>;
  rhythmEditTargetId: string | null;
  rhythmDraftName: string;
  setRhythmDraftName: React.Dispatch<React.SetStateAction<string>>;
  rhythmDraftPattern: string;
  setRhythmDraftPattern: React.Dispatch<React.SetStateAction<string>>;
  rhythmDraftTotalDuration: number;
  setRhythmDraftTotalDuration: React.Dispatch<React.SetStateAction<number>>;
  rhythmSavingAdmin: boolean;
  parsedRhythmDraft: RhythmParseResult;
  handleOpenRhythmEditor: (prof?: RhythmProfileItem, createNew?: boolean) => void;
  handleRhythmSceneValueChange: (sceneIdx: number, nextSec: number) => void;
  handleAddRhythmScene: () => void;
  handleRemoveRhythmScene: (sceneIdx: number) => void;
  handleApplyInlineRhythm: (alsoSaveToAdmin?: boolean) => Promise<void>;
  handleResetCustomRhythmProfile: (profileId: string) => void;
  toggleManualProfile: (profId: string) => void;
  assetTab: SuperPackagingSubTab;
  setAssetTab: React.Dispatch<React.SetStateAction<SuperPackagingSubTab>>;
  introPool: BatchIntroOutroOption[];
  outroPool: BatchIntroOutroOption[];
  musicPool: BatchMusicOption[];
  overlayPool: BatchOverlayOption[];
  lutPool: BatchLutOption[];
  titleTemplates: TitleDesignTemplate[];
  primarySampleThumbUrl?: string;
  uploadingSlotKind: SuperDriveSlotKey | null;
  driveSlotLoading: { slot: SuperDriveSlotKey; label: string } | null;
  driveFolderAssets: {
    intro: MediaAsset[];
    outro: MediaAsset[];
    music: MediaAsset[];
    overlay: MediaAsset[];
  };
  driveFolderLuts: CubeLutAsset[];
  effectiveTransitionPreview: TransitionProfileSettings;
  onTriggerUploadIntro: () => void;
  onTriggerUploadOutro: () => void;
  onTriggerUploadMusic: () => void;
  onTriggerUploadOverlay: () => void;
  onTriggerUploadLut: () => void;
  onOpenDriveFolderPicker: (slot: SuperDriveSlotKey) => void;
  onReloadDriveFolder: (slot: SuperDriveSlotKey, id: string, name: string) => void;
  onOpenUniversalBrowser: () => void;
  onSaveTransitionsToProfile: (toAdmin: boolean) => Promise<void>;
  onDownloadSuperConfigJson: () => void;
  onTriggerImportSuperConfigJson: () => void;
  onGeneratePlans: (seed?: number, overrideConfig?: SuperEditorBatchConfig) => void;
  onGoToExportStep: () => void;
  onGoToMixerStep?: () => void;
  onNotify?: (msg: string) => void;
}

export const SuperBatchConfigPanel: React.FC<SuperBatchConfigPanelProps> = ({
  config,
  onChangeConfig,
  totalTargetVideos,
  feasibility,
  plans,
  planErrors,
  planSeed,
  setPlanSeed,
  isAdminLoggedIn,
  rhythmProfiles,
  mergedRhythmProfiles,
  editingProfiles,
  customOverrideIdSet,
  standardProfileCount,
  candidateProfileCount,
  onOpenProfileStudio,
  rhythmEditorOpen,
  setRhythmEditorOpen,
  rhythmEditTargetId,
  rhythmDraftName,
  setRhythmDraftName,
  rhythmDraftPattern,
  setRhythmDraftPattern,
  rhythmDraftTotalDuration,
  setRhythmDraftTotalDuration,
  rhythmSavingAdmin,
  parsedRhythmDraft,
  handleOpenRhythmEditor,
  handleRhythmSceneValueChange,
  handleAddRhythmScene,
  handleRemoveRhythmScene,
  handleApplyInlineRhythm,
  handleResetCustomRhythmProfile,
  toggleManualProfile,
  assetTab,
  setAssetTab,
  introPool,
  outroPool,
  musicPool,
  overlayPool,
  lutPool,
  titleTemplates,
  primarySampleThumbUrl,
  uploadingSlotKind,
  driveSlotLoading,
  driveFolderAssets,
  driveFolderLuts,
  effectiveTransitionPreview,
  onTriggerUploadIntro,
  onTriggerUploadOutro,
  onTriggerUploadMusic,
  onTriggerUploadOverlay,
  onTriggerUploadLut,
  onOpenDriveFolderPicker,
  onReloadDriveFolder,
  onOpenUniversalBrowser,
  onSaveTransitionsToProfile,
  onDownloadSuperConfigJson,
  onTriggerImportSuperConfigJson,
  onGeneratePlans,
  onGoToExportStep,
  onGoToMixerStep,
  onNotify,
}) => {
  const [openSection, setOpenSection] = useState<'rhythm' | 'groups' | 'pack' | 'plan'>('rhythm');
  const [showBulkTitleImport, setShowBulkTitleImport] = useState(false);
  const [bulkTitleDraft, setBulkTitleDraft] = useState('');

  const [universalTemplates, setUniversalTemplates] = useState<UniversalMotionTemplate[]>(() =>
    listAllUniversalTemplates(true)
  );
  useEffect(() => {
    const refresh = () => setUniversalTemplates(listAllUniversalTemplates(true));
    refresh();
    const u1 = subscribeUniversalMotionRepo(refresh);
    const u2 = subscribeMotionTitleRepository(refresh);
    const u3 = subscribeMotionTemplates(refresh);
    return () => {
      u1();
      u2();
      u3();
    };
  }, []);

  const motionTitleTemplates = useMemo(
    () => universalTemplates.filter((t) => t.kind === 'motion_title'),
    [universalTemplates]
  );
  const motionStudioTemplates = useMemo(
    () => universalTemplates.filter((t) => t.kind === 'motion_graphic'),
    [universalTemplates]
  );

  const handleImportBulkTitleLines = () => {
    const rawLines = bulkTitleDraft
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (rawLines.length === 0) return;
    const imported: BatchTitleContentItem[] = rawLines.map((ln) => {
      const [p1, ...rest] = ln.split('|');
      return {
        id: generateId('tb'),
        line1: (p1 || '').trim(),
        line2: rest.join('|').trim(),
      };
    });
    onChangeConfig((prev) => ({
      ...prev,
      titleEnabled: true,
      titleMode: prev.titleMode === 'single' ? 'random_cycle' : prev.titleMode,
      titleContentBank: [...(prev.titleContentBank || []), ...imported],
    }));
    setBulkTitleDraft('');
    setShowBulkTitleImport(false);
    onNotify?.(`Đã thêm ${imported.length} cặp nội dung Title vào danh sách xoay vòng.`);
  };

  const PACKAGING_TABS: Array<{ id: SuperPackagingSubTab; label: string; active: boolean }> = [
    { id: 'intro', label: 'Intro', active: config.introMode !== 'none' },
    { id: 'outro', label: 'Outro', active: config.outroMode !== 'none' },
    { id: 'music', label: 'Nhạc', active: config.musicMode !== 'none' },
    { id: 'title', label: 'Title', active: config.titleEnabled },
    { id: 'overlay', label: 'MOV', active: config.overlayEnabled },
    { id: 'lut', label: 'LUT', active: config.lutEnabled },
    {
      id: 'transition',
      label: 'Chuyển',
      active:
        effectiveTransitionPreview.mode !== 'none' ||
        effectiveTransitionPreview.endingTransition !== 'none',
    },
  ];

  const SectionHead: React.FC<{
    id: 'rhythm' | 'groups' | 'pack' | 'plan';
    num: string;
    title: string;
    meta?: string;
  }> = ({ id, num, title, meta }) => {
    const open = openSection === id;
    return (
      <button
        type="button"
        onClick={() => setOpenSection(open ? 'pack' : id)}
        className="w-full px-3 py-2 flex items-center justify-between gap-2 bg-[#13161E] hover:bg-[#171B24] border-b border-white/[0.06] cursor-pointer text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-4 h-4 rounded bg-[#D4A359]/20 text-[#E4B872] font-mono-tabular text-[10px] font-bold flex items-center justify-center shrink-0">
            {num}
          </span>
          <span className="text-[11.5px] font-semibold text-white truncate">{title}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {meta && <span className="font-mono-tabular text-[10px] text-[#9CA3AF]">{meta}</span>}
          {open ? (
            <ChevronUp className="w-3.5 h-3.5 text-[#9CA3AF]" />
          ) : (
            <ChevronDown className="w-3.5 h-3.5 text-[#9CA3AF]" />
          )}
        </div>
      </button>
    );
  };

  return (
    <div className="flex flex-col text-xs divide-y divide-white/[0.06]">
      {/* Pro Cut Feasibility & Quick Action Bar */}
      <div className="p-2.5 bg-[#12151D] space-y-2">
        <div
          className={`p-2 rounded-lg border text-[10.5px] space-y-1 ${
            feasibility.isFeasible
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
              : 'bg-amber-500/10 border-amber-500/35 text-amber-200'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold">
              {feasibility.isFeasible
                ? `Sẵn sàng lập kế hoạch ${totalTargetVideos} video`
                : 'Cần điều chỉnh kho hoặc số lượng'}
            </span>
            <span className="font-mono-tabular text-[10px] opacity-90">
              {feasibility.totalPoolCount} clip · {feasibility.totalPoolSeconds.toFixed(0)}s
            </span>
          </div>
          {!feasibility.isFeasible && feasibility.shortageReason && (
            <div className="text-[10px] leading-relaxed opacity-90 flex items-center justify-between gap-2">
              <span className="flex-1">{feasibility.shortageReason}</span>
              {feasibility.maxCreatableVideos > 0 &&
                feasibility.maxCreatableVideos < totalTargetVideos && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig((p) => ({
                        ...p,
                        videoCount: feasibility.maxCreatableVideos,
                      }))
                    }
                    className="px-2 py-0.5 rounded bg-amber-400 text-black font-bold text-[10px] shrink-0 cursor-pointer"
                  >
                    Giảm còn {feasibility.maxCreatableVideos}v
                  </button>
                )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onGeneratePlans(planSeed)}
            className="flex-1 h-8 px-2.5 rounded-lg bg-[#D4A359] hover:bg-[#E4B872] text-[11.5px] font-bold text-[#0B0C0E] inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Tạo Video Chính ({totalTargetVideos}v)</span>
          </button>
          {plans.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const next = planSeed + 1;
                setPlanSeed(next);
                onGeneratePlans(next);
              }}
              title="Đảo cảnh ngẫu nhiên"
              className="h-8 px-2 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5 text-[#E4B872]" />
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-1.5 text-[10.5px]">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={onDownloadSuperConfigJson}
              title="Tải file cấu hình JSON về máy"
              className="h-6 px-2 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3 h-3 text-[#E4B872]" />
              <span>Lưu .json</span>
            </button>
            <button
              type="button"
              onClick={onTriggerImportSuperConfigJson}
              title="Nạp cấu hình từ file JSON"
              className="h-6 px-2 rounded bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.08] text-zinc-300 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <FileUp className="w-3 h-3 text-[#E4B872]" />
              <span>Nạp .json</span>
            </button>
          </div>
          {plans.length > 0 && (
            <button
              type="button"
              onClick={onGoToMixerStep ?? onGoToExportStep}
              className="text-[#E4B872] hover:underline font-semibold cursor-pointer whitespace-nowrap"
            >
              {onGoToMixerStep ? 'Sang Resource Mixer →' : 'Sang Xuất Video →'}
            </button>
          )}
        </div>

        {planErrors.length > 0 && (
          <div className="p-2 rounded bg-amber-500/10 border border-amber-500/35 text-[10.5px] text-amber-200 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            <span>{planErrors[0]}</span>
          </div>
        )}
      </div>

      {/* 1. Target Video Count, Format & EditingProfile Footage Rulebooks */}
      <div>
        <SectionHead
          id="rhythm"
          num="1"
          title="Số lượng & Profile Quy tắc Dựng"
          meta={`${totalTargetVideos}v · ${config.aspectRatio}`}
        />
        {openSection === 'rhythm' && (
          <div className="p-3 space-y-2.5 bg-[#101218]">
            <div className="p-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-200">
                  Số video cần dựng (1–30)
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig((p) => ({
                        ...p,
                        videoCount: Math.max(1, (p.videoCount || 1) - 1),
                      }))
                    }
                    className="w-6 h-6 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 font-bold cursor-pointer"
                  >
                    -
                  </button>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={config.videoCount}
                    onChange={(e) =>
                      onChangeConfig((p) => ({
                        ...p,
                        videoCount: Math.max(1, Math.min(30, Number(e.target.value) || 1)),
                      }))
                    }
                    className="w-11 h-6 text-center rounded bg-[#14171F] border border-white/[0.1] font-mono-tabular text-[#E4B872] font-bold"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig((p) => ({
                        ...p,
                        videoCount: Math.min(30, (p.videoCount || 1) + 1),
                      }))
                    }
                    className="w-6 h-6 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 font-bold cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {[1, 5, 10, 20, 30].map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => onChangeConfig((p) => ({ ...p, videoCount: cnt }))}
                    className={`h-6 rounded font-mono-tabular text-[10px] cursor-pointer ${
                      config.videoCount === cnt
                        ? 'bg-[#D4A359] text-black font-bold'
                        : 'bg-[#14171F] text-zinc-300 hover:bg-white/[0.08]'
                    }`}
                  >
                    {cnt}v
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">Tỷ lệ khung</span>
                <select
                  value={config.aspectRatio}
                  onChange={(e) =>
                    onChangeConfig((p) => ({
                      ...p,
                      aspectRatio: e.target.value as AspectRatio,
                    }))
                  }
                  className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                >
                  <option value="9:16">9:16 Dọc</option>
                  <option value="16:9">16:9 Ngang</option>
                  <option value="1:1">1:1 Vuông</option>
                  <option value="4:5">4:5 Feed</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-[10.5px] text-[#9CA3AF]">Độ phân giải</span>
                <select
                  value={config.exportResolution}
                  onChange={(e) =>
                    onChangeConfig((p) => ({
                      ...p,
                      exportResolution: e.target.value as ExportResolutionPreset,
                    }))
                  }
                  className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                >
                  <option value="720p">720p HD</option>
                  <option value="1080p">1080p Full HD</option>
                  <option value="4k">4K UHD</option>
                </select>
              </label>
            </div>

            <label className="block space-y-1">
              <span className="text-[10.5px] text-[#9CA3AF]">Tiền tố tên file</span>
              <input
                type="text"
                value={config.batchNamePrefix}
                onChange={(e) =>
                  onChangeConfig((p) => ({ ...p, batchNamePrefix: e.target.value }))
                }
                className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
              />
            </label>

            {/* Runtime Aspect Ratio Toggle (overrides Profile ratios for this run only) */}
            <div className="p-2 rounded-lg bg-[#0B0C0E] border border-white/[0.08] space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[10.5px]">
                <span className="text-zinc-300 font-medium">
                  Tỷ lệ khung Batch (tạm thời)
                </span>
                {config.runtimeAspectRatioOverrides && (
                  <button
                    type="button"
                    onClick={() =>
                      onChangeConfig((p) => ({
                        ...p,
                        runtimeAspectRatioOverrides: undefined,
                      }))
                    }
                    className="text-[10px] text-[#E4B872] hover:underline cursor-pointer"
                  >
                    Theo Profile gốc
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(['9:16', '16:9', '4:5'] as SupportedProfileAspectRatio[]).map((ratio) => {
                  const firstSelProf =
                    editingProfiles.find((p) =>
                      (config.selectedEditingProfileIds ?? []).includes(p.id)
                    ) ?? editingProfiles[0];
                  const defaultOn = firstSelProf
                    ? getEnabledAspectRatiosForProfile(firstSelProf).includes(ratio)
                    : ratio === config.aspectRatio;
                  const activeOn =
                    config.runtimeAspectRatioOverrides?.[ratio] !== undefined
                      ? Boolean(config.runtimeAspectRatioOverrides[ratio])
                      : defaultOn;
                  return (
                    <label
                      key={ratio}
                      className={`h-7 px-2 rounded border text-[11px] font-mono-tabular flex items-center justify-between cursor-pointer ${
                        activeOn
                          ? 'bg-[#D4A359]/18 border-[#D4A359] text-[#F5DFB0] font-semibold'
                          : 'bg-[#14171F] border-white/[0.08] text-zinc-400'
                      }`}
                    >
                      <span>{ratio}</span>
                      <input
                        type="checkbox"
                        checked={activeOn}
                        onChange={(e) =>
                          onChangeConfig((p) => ({
                            ...p,
                            runtimeAspectRatioOverrides: {
                              ...(p.runtimeAspectRatioOverrides ?? {}),
                              [ratio]: e.target.checked,
                            },
                            aspectRatio: e.target.checked ? ratio : p.aspectRatio,
                          }))
                        }
                        className="accent-[#D4A359] w-3 h-3"
                      />
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Refactored Profile Engine Rulebook Selector (Footage Pool Only) */}
            {(() => {
              const activeProfiles = editingProfiles.filter((p) => p.active);
              const pickMode =
                config.editingProfilePickMode ||
                (config.profileMode === 'auto'
                  ? 'random_all'
                  : (config.selectedEditingProfileIds ?? []).length > 0
                  ? 'round_robin_selected'
                  : 'random_all');
              const isRandomAll = pickMode === 'random_all';
              const selectedIds = config.selectedEditingProfileIds ?? [];
              const selectedCount = activeProfiles.filter((p) =>
                selectedIds.includes(p.id)
              ).length;

              const handlePickOneRandomFromLibrary = () => {
                if (activeProfiles.length === 0) return;
                const currentSingleId =
                  selectedIds.length === 1 ? selectedIds[0] : '';
                const pool =
                  activeProfiles.length > 1 && currentSingleId
                    ? activeProfiles.filter((p) => p.id !== currentSingleId)
                    : activeProfiles;
                const picked =
                  pool[Math.floor(Math.random() * pool.length)] ?? activeProfiles[0];
                const nextCfg: SuperEditorBatchConfig = {
                  ...config,
                  profileMode: 'manual',
                  editingProfilePickMode: 'round_robin_selected',
                  selectedEditingProfileIds: [picked.id],
                };
                onChangeConfig(nextCfg);
                onNotify?.(`Đã chọn ngẫu nhiên Profile "${picked.name}" từ kho.`);
                const nextSeed = planSeed + 1;
                setPlanSeed(nextSeed);
                onGeneratePlans(nextSeed, nextCfg);
              };

              return (
                <div className="space-y-2 pt-1 border-t border-white/[0.06]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-zinc-200 font-semibold">
                      Profile Quy tắc Dựng ({activeProfiles.length})
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={handlePickOneRandomFromLibrary}
                        disabled={activeProfiles.length === 0}
                        title="Chọn ngẫu nhiên 1 Profile trong kho để áp dụng"
                        className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[10px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer disabled:opacity-40"
                      >
                        <Shuffle className="w-3 h-3 text-[#E4B872]" />
                        <span>Ngẫu nhiên 1 mẫu</span>
                      </button>
                      {onOpenProfileStudio && (
                        <button
                          type="button"
                          onClick={onOpenProfileStudio}
                          className="h-6 px-2 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/40 text-[10.5px] text-[#E4B872] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Layers className="w-3 h-3" />
                          <span>Quản lý</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Primary Mode Switcher: Random Entire Library vs Pick Specific Profiles */}
                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeConfig((p) => ({
                          ...p,
                          profileMode: 'auto',
                          editingProfilePickMode: 'random_all',
                        }))
                      }
                      className={`h-7 rounded text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                        isRandomAll
                          ? 'bg-[#232732] text-[#F5DFB0] font-semibold border border-[#D4A359]/40'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>Ngẫu nhiên cả kho ({activeProfiles.length})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeConfig((p) => {
                          const existing = p.selectedEditingProfileIds ?? [];
                          const fallbackIds =
                            existing.length > 0
                              ? existing
                              : activeProfiles[0]
                              ? [activeProfiles[0].id]
                              : [];
                          return {
                            ...p,
                            profileMode: 'manual',
                            editingProfilePickMode:
                              p.editingProfilePickMode === 'random_selected'
                                ? 'random_selected'
                                : 'round_robin_selected',
                            selectedEditingProfileIds: fallbackIds,
                          };
                        })
                      }
                      className={`h-7 rounded text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                        !isRandomAll
                          ? 'bg-[#232732] text-white font-semibold border border-white/15'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <span>Tự chọn ({selectedCount || activeProfiles.length})</span>
                    </button>
                  </div>

                  {isRandomAll ? (
                    <div className="p-2 rounded-lg bg-[#0B0C0E] border border-[#D4A359]/30 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-[10.5px]">
                        <span className="text-zinc-300">
                          Tự động bốc ngẫu nhiên từ{' '}
                          <strong className="text-[#E4B872]">{activeProfiles.length} Profile</strong>{' '}
                          trong kho cho từng video (tránh lặp liên tiếp).
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const nextSeed = planSeed + 1;
                          const nextCfg: SuperEditorBatchConfig = {
                            ...config,
                            profileMode: 'auto',
                            editingProfilePickMode: 'random_all',
                          };
                          setPlanSeed(nextSeed);
                          onChangeConfig(nextCfg);
                          onGeneratePlans(nextSeed, nextCfg);
                        }}
                        className="w-full h-7 rounded bg-[#D4A359]/15 hover:bg-[#D4A359]/25 border border-[#D4A359]/45 text-[11px] font-medium text-[#F5DFB0] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Shuffle className="w-3 h-3" />
                        <span>Đổi ngẫu nhiên lại danh sách video</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-1 text-[10px]">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onChangeConfig((p) => ({
                                ...p,
                                profileMode: 'manual',
                                editingProfilePickMode: 'random_selected',
                                selectedEditingProfileIds: activeProfiles.map((x) => x.id),
                              }))
                            }
                            className="px-2 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-200 cursor-pointer"
                          >
                            Chọn tất cả
                          </button>
                          {selectedCount >= 2 && (
                            <button
                              type="button"
                              onClick={() =>
                                onChangeConfig((p) => ({
                                  ...p,
                                  editingProfilePickMode:
                                    pickMode === 'random_selected'
                                      ? 'round_robin_selected'
                                      : 'random_selected',
                                }))
                              }
                              className={`px-2 py-0.5 rounded border cursor-pointer ${
                                pickMode === 'random_selected'
                                  ? 'bg-[#D4A359]/18 border-[#D4A359]/50 text-[#F5DFB0]'
                                  : 'bg-white/[0.04] border-white/[0.1] text-zinc-300'
                              }`}
                            >
                              {pickMode === 'random_selected'
                                ? 'Ngẫu nhiên nhóm đã chọn'
                                : 'Xoay vòng theo thứ tự'}
                            </button>
                          )}
                        </div>
                        <span className="text-zinc-500">
                          {selectedCount}/{activeProfiles.length}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="max-h-44 overflow-y-auto space-y-1 pr-0.5">
                    {activeProfiles.map((ep) => {
                      const isSelected = !isRandomAll && selectedIds.includes(ep.id);
                      const durLabel =
                        ep.duration.mode === 'fixed'
                          ? `${ep.duration.fixedSec}s`
                          : `${ep.duration.minSec}–${ep.duration.maxSec}s`;
                      return (
                        <div
                          key={ep.id}
                          onClick={() =>
                            onChangeConfig((prev) => {
                              const prevPick =
                                prev.editingProfilePickMode ||
                                (prev.profileMode === 'auto'
                                  ? 'random_all'
                                  : 'round_robin_selected');
                              if (prevPick === 'random_all') {
                                return {
                                  ...prev,
                                  profileMode: 'manual',
                                  editingProfilePickMode: 'round_robin_selected',
                                  selectedEditingProfileIds: [ep.id],
                                };
                              }
                              const cur = prev.selectedEditingProfileIds ?? [];
                              const exists = cur.includes(ep.id);
                              const next = exists
                                ? cur.length > 1
                                  ? cur.filter((id) => id !== ep.id)
                                  : cur
                                : [...cur, ep.id];
                              return {
                                ...prev,
                                profileMode: 'manual',
                                selectedEditingProfileIds: next,
                              };
                            })
                          }
                          className={`p-2 rounded border cursor-pointer ${
                            isRandomAll
                              ? 'bg-[#0B0C0E] border-white/[0.08] text-zinc-300 hover:border-[#D4A359]/40'
                              : isSelected
                              ? 'bg-[#181C26] border-[#D4A359]/60 text-white'
                              : 'bg-[#0B0C0E] border-white/[0.06] text-zinc-400 hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-semibold truncate inline-flex items-center gap-1.5">
                              {!isRandomAll && (
                                <input
                                  type="checkbox"
                                  readOnly
                                  checked={isSelected}
                                  className="accent-[#D4A359] w-3 h-3 pointer-events-none"
                                />
                              )}
                              <span className="truncate">{ep.name}</span>
                            </span>
                            <span className="font-mono-tabular text-[10px] text-[#E4B872] shrink-0">
                              {durLabel}
                            </span>
                          </div>
                          <div className="text-[9.5px] text-zinc-400 truncate mt-0.5">
                            {(['brand', 'product', 'production', 'broll'] as const)
                              .map((k) => {
                                const r = ep.footageSelection.groups[k];
                                const short =
                                  k === 'brand'
                                    ? 'BR'
                                    : k === 'product'
                                    ? 'PD'
                                    : k === 'production'
                                    ? 'PR'
                                    : 'B-roll';
                                if (!r.enabled) return `${short}: Tắt`;
                                const p =
                                  r.priority === 'high'
                                    ? 'Cao'
                                    : r.priority === 'medium'
                                    ? 'Vừa'
                                    : 'Thấp';
                                return `${short}: ${p}`;
                              })
                              .join(' · ')}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}

            <div className="space-y-1 pt-1 border-t border-white/[0.06] text-[11px] text-zinc-300">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.muteOriginalAudio}
                  onChange={(e) =>
                    onChangeConfig((p) => ({ ...p, muteOriginalAudio: e.target.checked }))
                  }
                  className="accent-[#D4A359]"
                />
                <span>Tắt âm thanh gốc clip thân</span>
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.avoidDuplicateAcrossBatch}
                  onChange={(e) =>
                    onChangeConfig((p) => ({
                      ...p,
                      avoidDuplicateAcrossBatch: e.target.checked,
                    }))
                  }
                  className="accent-[#D4A359]"
                />
                <span>Chống trùng đoạn cắt giữa các video</span>
              </label>
            </div>
          </div>
        )}
      </div>

      {/* 2. 4-Group Narrative Allocation */}
      <div>
        <SectionHead
          id="groups"
          num="2"
          title="Phân bổ 4 Nhóm Video"
          meta={
            SUPER_ALLOCATION_PRESETS.find((p) => p.id === config.allocationPresetId)
              ?.label.split(' ')[0] || ''
          }
        />
        {openSection === 'groups' && (
          <div className="p-3 space-y-2.5 bg-[#101218]">
            <select
              value={config.allocationPresetId}
              onChange={(e) =>
                onChangeConfig((p) => ({
                  ...p,
                  allocationPresetId: e.target.value as SuperAllocationPresetId,
                }))
              }
              className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
            >
              {SUPER_ALLOCATION_PRESETS.map((preset) => (
                <option key={preset.id} value={preset.id}>
                  {preset.label}
                </option>
              ))}
            </select>
            <p className="text-[10.5px] text-[#9CA3AF]">
              {
                SUPER_ALLOCATION_PRESETS.find((p) => p.id === config.allocationPresetId)
                  ?.description
              }
            </p>
            {config.allocationPresetId === 'custom_weights' && (
              <div className="grid grid-cols-2 gap-2">
                {SUPER_ASSET_GROUPS.map((g) => (
                  <div
                    key={g.id}
                    className="p-2 rounded bg-[#0B0C0E] border border-white/[0.08] space-y-1"
                  >
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="font-semibold text-zinc-200">{g.label}</span>
                      <span className="font-mono-tabular text-[#E4B872]">
                        {config.customWeights[g.id]}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={5}
                      value={config.customWeights[g.id]}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onChangeConfig((p) => ({
                          ...p,
                          customWeights: { ...p.customWeights, [g.id]: val },
                        }));
                      }}
                      className="w-full accent-[#D4A359]"
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 3. Deep 7-Tab Packaging */}
      <div>
        <SectionHead
          id="pack"
          num="3"
          title="Đóng gói Chuyên sâu (7 lớp)"
          meta={PACKAGING_TABS.find((t) => t.id === assetTab)?.label}
        />
        {openSection === 'pack' && (
          <div className="p-3 space-y-2.5 bg-[#101218]">
            <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#0B0C0E] border border-white/[0.08]">
              {PACKAGING_TABS.map((t) => {
                const isSelected = assetTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setAssetTab(t.id)}
                    className={`h-6 px-1 rounded text-[10.5px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[#D4A359] text-[#0B0C0E] font-semibold'
                        : t.active
                        ? 'text-[#E4B872] hover:bg-white/[0.04]'
                        : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                  >
                    <span className="truncate">{t.label}</span>
                  </button>
                );
              })}
            </div>

            {/* INTRO / OUTRO */}
            {(assetTab === 'intro' || assetTab === 'outro') && (() => {
              const isIntro = assetTab === 'intro';
              const mode = isIntro ? config.introMode : config.outroMode;
              const choiceId = isIntro ? config.introChoiceId : config.outroChoiceId;
              const pool = isIntro ? introPool : outroPool;
              const scope = isIntro ? config.introSourceScope : config.outroSourceScope;
              const driveId = isIntro ? config.introDriveFolderId : config.outroDriveFolderId;
              const driveName = isIntro
                ? config.introDriveFolderName
                : config.outroDriveFolderName;
              const loadedCount = isIntro
                ? driveFolderAssets.intro.length
                : driveFolderAssets.outro.length;

              return (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-zinc-200">
                      {isIntro ? 'Intro mở đầu' : 'Outro kết thúc'} ({pool.length})
                    </span>
                    <button
                      type="button"
                      disabled={uploadingSlotKind === (isIntro ? 'intro' : 'outro')}
                      onClick={isIntro ? onTriggerUploadIntro : onTriggerUploadOutro}
                      className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Upload className="w-3 h-3 text-[#E4B872]" />
                      <span>Tải lên</span>
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                    {(['library', 'drive_folder'] as BatchSlotSourceScope[]).map((sc) => (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => {
                          onChangeConfig((p) =>
                            isIntro ? { ...p, introSourceScope: sc } : { ...p, outroSourceScope: sc }
                          );
                          if (sc === 'drive_folder' && !driveId) {
                            onOpenDriveFolderPicker(isIntro ? 'intro' : 'outro');
                          }
                        }}
                        className={`h-6 rounded text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                          scope === sc
                            ? 'bg-[#232732] text-white font-semibold'
                            : 'text-zinc-400'
                        }`}
                      >
                        {sc === 'drive_folder' && <Cloud className="w-3 h-3 text-[#E4B872]" />}
                        <span>{sc === 'library' ? 'Kho máy' : 'Drive'}</span>
                      </button>
                    ))}
                  </div>

                  {scope === 'drive_folder' && (
                    <DriveStatusCompact
                      slot={isIntro ? 'intro' : 'outro'}
                      loading={driveSlotLoading}
                      folderName={driveName}
                      folderId={driveId}
                      loadedCount={loadedCount}
                      onPick={() => onOpenDriveFolderPicker(isIntro ? 'intro' : 'outro')}
                      onReload={() =>
                        driveId &&
                        onReloadDriveFolder(isIntro ? 'intro' : 'outro', driveId, driveName || 'Drive')
                      }
                    />
                  )}

                  {isIntro ? (
                    <select
                      value={mode}
                      onChange={(e) =>
                        onChangeConfig((p) => ({
                          ...p,
                          introMode: e.target.value as BatchSlotPickMode,
                        }))
                      }
                      className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                    >
                      <option value="none">Không dùng</option>
                      <option value="auto_no_repeat">Xoay vòng kho ({pool.length})</option>
                      <option value="manual">Chọn 1 mẫu cố định</option>
                    </select>
                  ) : (
                    <div
                      role="group"
                      aria-label="Cơ chế chọn Outro"
                      className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-[#0B0C0E] border border-white/[0.1]"
                    >
                      {(
                        [
                          { id: 'auto_no_repeat', label: 'Xoay vòng' },
                          { id: 'manual', label: 'Chỉ định' },
                          { id: 'none', label: 'Không dùng' },
                        ] as const
                      ).map((btn) => {
                        const active = mode === btn.id;
                        return (
                          <button
                            key={btn.id}
                            type="button"
                            onClick={() =>
                              onChangeConfig((p) => ({
                                ...p,
                                outroMode: btn.id,
                              }))
                            }
                            className={`min-h-[28px] px-1.5 rounded text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                              active
                                ? btn.id === 'none'
                                  ? 'bg-red-500/20 text-red-200 border border-red-400/45'
                                  : 'bg-[#D4A359] text-[#0B0C0E] font-bold'
                                : 'text-zinc-400 hover:text-zinc-100'
                            }`}
                          >
                            {btn.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {mode === 'manual' && (isIntro || pool.length > 0) && (
                    <div className="flex items-center gap-1">
                      <select
                        value={choiceId}
                        onChange={(e) =>
                          onChangeConfig((p) =>
                            isIntro
                              ? { ...p, introChoiceId: e.target.value }
                              : { ...p, outroChoiceId: e.target.value }
                          )
                        }
                        className="flex-1 min-w-0 h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        {pool.length > 0 && (
                          <optgroup label={isIntro ? 'Kho Media / Preset' : 'Kho Outro'}>
                            {pool.map((opt) => (
                              <option key={opt.choiceId} value={opt.choiceId}>
                                {opt.label} ({opt.duration.toFixed(1)}s)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {isIntro && titleTemplates.length > 0 && (
                          <optgroup label="Kho Title mẫu">
                            {titleTemplates.map((t) => (
                              <option key={`tpl_title:${t.id}`} value={`tpl_title:${t.id}`}>
                                {t.name} (Kho Title mẫu)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {isIntro && motionTitleTemplates.length > 0 && (
                          <optgroup label="Motion Title">
                            {motionTitleTemplates.map((m) => (
                              <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                                {m.metadata.name} ({m.timing.totalDurationSec.toFixed(1)}s)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {isIntro && motionStudioTemplates.length > 0 && (
                          <optgroup label="Motion Studio">
                            {motionStudioTemplates.map((m) => (
                              <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                                {m.metadata.name} ({m.timing.totalDurationSec.toFixed(1)}s)
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      {isIntro &&
                        (choiceId.startsWith('tpl_title:') || choiceId.startsWith('tpl_motion:')) && (
                          <button
                            type="button"
                            title="Cập nhật mẫu Intro mới nhất từ kho"
                            onClick={() => {
                              setUniversalTemplates(listAllUniversalTemplates(true));
                              onNotify?.('Đã cập nhật dữ liệu Intro từ kho.');
                            }}
                            className="h-8 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer shrink-0"
                          >
                            <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                          </button>
                        )}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* MUSIC */}
            {assetTab === 'music' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-200 inline-flex items-center gap-1">
                    <Music className="w-3.5 h-3.5 text-[#E4B872]" />
                    <span>Nhạc nền ({musicPool.length})</span>
                  </span>
                  <button
                    type="button"
                    disabled={uploadingSlotKind === 'music'}
                    onClick={onTriggerUploadMusic}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-[#E4B872]" />
                    <span>Tải nhạc</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(['library', 'drive_folder'] as BatchSlotSourceScope[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => {
                        onChangeConfig((p) => ({ ...p, musicSourceScope: sc }));
                        if (sc === 'drive_folder' && !config.musicDriveFolderId) {
                          onOpenDriveFolderPicker('music');
                        }
                      }}
                      className={`h-6 rounded text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                        config.musicSourceScope === sc
                          ? 'bg-[#232732] text-white font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      {sc === 'drive_folder' && <Cloud className="w-3 h-3 text-[#E4B872]" />}
                      <span>{sc === 'library' ? 'Kho nhạc' : 'Drive'}</span>
                    </button>
                  ))}
                </div>

                {config.musicSourceScope === 'drive_folder' && (
                  <DriveStatusCompact
                    slot="music"
                    loading={driveSlotLoading}
                    folderName={config.musicDriveFolderName}
                    folderId={config.musicDriveFolderId}
                    loadedCount={driveFolderAssets.music.length}
                    onPick={() => onOpenDriveFolderPicker('music')}
                    onReload={() =>
                      config.musicDriveFolderId &&
                      onReloadDriveFolder(
                        'music',
                        config.musicDriveFolderId,
                        config.musicDriveFolderName || 'Drive'
                      )
                    }
                  />
                )}

                <select
                  value={config.musicMode}
                  onChange={(e) =>
                    onChangeConfig((p) => ({ ...p, musicMode: e.target.value as BatchSlotPickMode }))
                  }
                  className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                >
                  <option value="none">Không dùng nhạc</option>
                  <option value="auto_no_repeat">Xoay vòng ({musicPool.length})</option>
                  <option value="manual">Chọn 1 bài cố định</option>
                </select>

                {config.musicMode !== 'none' && (
                  <>
                    {config.musicMode === 'manual' && musicPool.length > 0 && (
                      <select
                        value={config.musicChoiceId}
                        onChange={(e) =>
                          onChangeConfig((p) => ({ ...p, musicChoiceId: e.target.value }))
                        }
                        className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        {musicPool.map((m) => (
                          <option key={m.choiceId} value={m.choiceId}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    )}

                    <select
                      value={config.musicTimelineMode}
                      onChange={(e) =>
                        onChangeConfig((p) => ({
                          ...p,
                          musicTimelineMode: e.target.value as BatchMusicTimelineMode,
                        }))
                      }
                      className="w-full h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                    >
                      <option value="full_video">Toàn video (từ 0s)</option>
                      <option value="body_only">Chỉ phần thân</option>
                      <option value="custom">Tùy chỉnh mốc (s)</option>
                    </select>

                    {config.musicTimelineMode === 'custom' && (
                      <div className="grid grid-cols-2 gap-1.5">
                        <select
                          value={config.musicCustomStartAnchor}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              musicCustomStartAnchor: e.target.value as BatchMusicStartAnchor,
                            }))
                          }
                          className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                        >
                          <option value="from_0">Từ 0s</option>
                          <option value="after_intro">Sau Intro</option>
                        </select>
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={config.musicStartSec}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              musicStartSec: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                        />
                        <select
                          value={config.musicEndMode}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              musicEndMode: e.target.value as BatchMusicEndMode,
                            }))
                          }
                          className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                        >
                          <option value="to_end">Hết video</option>
                          <option value="before_outro">Trước Outro</option>
                          <option value="custom_end">Tại giây</option>
                        </select>
                        {config.musicEndMode === 'custom_end' && (
                          <input
                            type="number"
                            min={1}
                            step={0.5}
                            value={config.musicEndSec}
                            onChange={(e) =>
                              onChangeConfig((p) => ({
                                ...p,
                                musicEndSec: Math.max(1, Number(e.target.value) || 10),
                              }))
                            }
                            className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                          />
                        )}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <span className="text-[10.5px] text-zinc-400">Âm lượng</span>
                      <input
                        type="range"
                        min={0.1}
                        max={1}
                        step={0.05}
                        value={config.musicVolume}
                        onChange={(e) =>
                          onChangeConfig((p) => ({ ...p, musicVolume: Number(e.target.value) }))
                        }
                        className="flex-1 accent-[#D4A359]"
                      />
                      <span className="font-mono-tabular text-[10.5px] text-[#E4B872] w-8 text-right">
                        {Math.round(config.musicVolume * 100)}%
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">Fade In (s)</span>
                        <input
                          type="number"
                          min={0}
                          max={5}
                          step={0.1}
                          value={config.musicFadeInSec}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              musicFadeInSec: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">Fade Out (s)</span>
                        <input
                          type="number"
                          min={0}
                          max={5}
                          step={0.1}
                          value={config.musicFadeOutSec}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              musicFadeOutSec: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TITLE & MOTION TITLE */}
            {assetTab === 'title' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 font-semibold text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.titleEnabled}
                      onChange={(e) =>
                        onChangeConfig((p) => ({ ...p, titleEnabled: e.target.checked }))
                      }
                      className="accent-[#D4A359]"
                    />
                    <span>Chèn Title / Motion Title</span>
                  </label>
                  <button
                    type="button"
                    onClick={onOpenUniversalBrowser}
                    className="h-6 px-2 rounded bg-[#D4A359]/15 border border-[#D4A359]/40 text-[#E4B872] text-[10.5px] font-medium inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Kho Motion</span>
                  </button>
                </div>

                {config.universalTitleTemplate && (
                  <div className="p-2 rounded bg-[#0B0C0E] border border-[#D4A359]/40 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[10px] text-[#E4B872] font-semibold">
                        {config.universalTitleTemplate.kind === 'motion_graphic'
                          ? 'Motion Studio đang gắn (trong suốt)'
                          : 'Motion Title đang gắn (trong suốt)'}
                      </div>
                      <div className="text-[11px] text-white truncate">
                        {config.universalTitleTemplate.metadata.name}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        title="Cập nhật phiên bản mới nhất từ kho"
                        onClick={() => {
                          const freshList = listAllUniversalTemplates(true);
                          setUniversalTemplates(freshList);
                          const fresh = freshList.find(
                            (t) => t.metadata.id === config.universalTitleTemplate?.metadata.id
                          );
                          if (fresh) {
                            onChangeConfig((p) => ({ ...p, universalTitleTemplate: fresh }));
                            onNotify?.(`Đã cập nhật mẫu "${fresh.metadata.name}" từ kho.`);
                          }
                        }}
                        className="h-6 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[#E4B872] text-[10px] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RefreshCw className="w-2.5 h-2.5" />
                        <span>Cập nhật</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onChangeConfig((p) => ({ ...p, universalTitleTemplate: null }))
                        }
                        className="text-zinc-400 hover:text-red-300 text-[10.5px] cursor-pointer"
                      >
                        Gỡ
                      </button>
                    </div>
                  </div>
                )}

                {config.titleEnabled && (
                  <div className="flex items-center gap-1">
                    <select
                      value={
                        config.universalTitleTemplate
                          ? `tpl_motion:${config.universalTitleTemplate.metadata.id}`
                          : config.titleTemplateId
                      }
                      onChange={(e) => {
                        const val = e.target.value;
                        if (val.startsWith('tpl_motion:')) {
                          const id = val.slice('tpl_motion:'.length);
                          const found = universalTemplates.find((u) => u.metadata.id === id) ?? null;
                          if (found) {
                            onChangeConfig((p) => ({ ...p, universalTitleTemplate: found }));
                          }
                        } else {
                          onChangeConfig((p) => ({
                            ...p,
                            titleTemplateId: val,
                            universalTitleTemplate: null,
                          }));
                        }
                      }}
                      className="flex-1 min-w-0 h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                    >
                      <optgroup label="Kho Title mẫu">
                        {titleTemplates.map((t) => (
                          <option key={t.id} value={t.id}>{t.name}</option>
                        ))}
                      </optgroup>
                      {motionTitleTemplates.length > 0 && (
                        <optgroup label="Motion Title">
                          {motionTitleTemplates.map((m) => (
                            <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                              {m.metadata.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                      {motionStudioTemplates.length > 0 && (
                        <optgroup label="Motion Studio">
                          {motionStudioTemplates.map((m) => (
                            <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                              {m.metadata.name}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <button
                      type="button"
                      title="Cập nhật danh sách mẫu Title / Motion"
                      onClick={() => {
                        const freshList = listAllUniversalTemplates(true);
                        setUniversalTemplates(freshList);
                        if (config.universalTitleTemplate) {
                          const fresh = freshList.find(
                            (t) => t.metadata.id === config.universalTitleTemplate?.metadata.id
                          );
                          if (fresh) {
                            onChangeConfig((p) => ({ ...p, universalTitleTemplate: fresh }));
                          }
                        }
                        onNotify?.('Đã đồng bộ mẫu Title / Motion mới nhất.');
                      }}
                      className="h-7 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer shrink-0"
                    >
                      <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                    </button>
                  </div>
                )}

                {config.titleEnabled && (
                  <>
                    <div className="grid grid-cols-3 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                      {(['single', 'random_cycle', 'per_video'] as BatchTitleMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeConfig((p) => ({ ...p, titleMode: m }))}
                          className={`h-6 rounded text-[10px] cursor-pointer ${
                            config.titleMode === m
                              ? 'bg-[#232732] text-[#E4B872] font-semibold'
                              : 'text-zinc-400'
                          }`}
                        >
                          {m === 'single'
                            ? '1 Mẫu chung'
                            : m === 'random_cycle'
                            ? 'Xoay vòng'
                            : 'Theo từng video'}
                        </button>
                      ))}
                    </div>

                    {/* Title Line 1 & 2 defaults */}
                    <div className="space-y-1">
                      <input
                        type="text"
                        value={config.titleLine1}
                        onChange={(e) =>
                          onChangeConfig((p) => ({ ...p, titleLine1: e.target.value }))
                        }
                        placeholder="Title dòng 1 mặc định..."
                        className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-white"
                      />
                      <input
                        type="text"
                        value={config.titleLine2}
                        onChange={(e) =>
                          onChangeConfig((p) => ({ ...p, titleLine2: e.target.value }))
                        }
                        placeholder="Title dòng 2 / CTA phụ..."
                        className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-[11px] text-zinc-300"
                      />
                    </div>

                    {/* Pro Cut Title Content Bank + Bulk Import */}
                    <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.08] space-y-1.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[10.5px] font-medium text-zinc-300">
                          Kho Title xoay vòng ({(config.titleContentBank || []).length})
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setShowBulkTitleImport((v) => !v)}
                            className="h-5 px-1.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] text-[#E4B872] cursor-pointer"
                          >
                            {showBulkTitleImport ? 'Đóng' : 'Nhập nhanh'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeConfig((p) => ({
                                ...p,
                                titleContentBank: [
                                  ...(p.titleContentBank || []),
                                  {
                                    id: generateId('tb'),
                                    line1: p.titleLine1 || 'TIÊU ĐỀ MỚI',
                                    line2: p.titleLine2 || '',
                                  },
                                ],
                              }))
                            }
                            className="h-5 px-1.5 rounded bg-[#D4A359]/20 text-[10px] text-[#E4B872] cursor-pointer"
                          >
                            + Thêm
                          </button>
                        </div>
                      </div>

                      {showBulkTitleImport && (
                        <div className="space-y-1 pt-1 border-t border-white/[0.06]">
                          <textarea
                            rows={3}
                            value={bulkTitleDraft}
                            onChange={(e) => setBulkTitleDraft(e.target.value)}
                            placeholder="Mỗi dòng 1 Title: Dòng 1 | Dòng 2"
                            className="w-full p-1.5 rounded bg-[#14171F] border border-white/[0.1] text-[10.5px] text-white"
                          />
                          <button
                            type="button"
                            onClick={handleImportBulkTitleLines}
                            className="w-full h-6 rounded bg-[#D4A359] text-black font-semibold text-[10.5px] cursor-pointer"
                          >
                            Nạp danh sách Title
                          </button>
                        </div>
                      )}

                      {(config.titleContentBank || []).length > 0 && (
                        <div className="max-h-28 overflow-y-auto space-y-1">
                          {config.titleContentBank.map((tb, idx) => (
                            <div
                              key={tb.id}
                              className="flex items-center gap-1 bg-[#14171F] p-1 rounded border border-white/[0.06]"
                            >
                              <span className="font-mono-tabular text-[9.5px] text-zinc-500 w-4 shrink-0">
                                {idx + 1}
                              </span>
                              <input
                                type="text"
                                value={tb.line1}
                                onChange={(e) =>
                                  onChangeConfig((p) => ({
                                    ...p,
                                    titleContentBank: p.titleContentBank.map((x) =>
                                      x.id === tb.id ? { ...x, line1: e.target.value } : x
                                    ),
                                  }))
                                }
                                placeholder="Dòng 1"
                                className="flex-1 min-w-0 h-5 px-1 rounded bg-[#0B0C0E] text-[10px] text-white"
                              />
                              <input
                                type="text"
                                value={tb.line2}
                                onChange={(e) =>
                                  onChangeConfig((p) => ({
                                    ...p,
                                    titleContentBank: p.titleContentBank.map((x) =>
                                      x.id === tb.id ? { ...x, line2: e.target.value } : x
                                    ),
                                  }))
                                }
                                placeholder="Dòng 2"
                                className="flex-1 min-w-0 h-5 px-1 rounded bg-[#0B0C0E] text-[10px] text-zinc-300"
                              />
                              <button
                                type="button"
                                onClick={() =>
                                  onChangeConfig((p) => ({
                                    ...p,
                                    titleContentBank: p.titleContentBank.filter(
                                      (x) => x.id !== tb.id
                                    ),
                                  }))
                                }
                                className="text-zinc-500 hover:text-red-400 cursor-pointer shrink-0"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
                      {titleTemplates.map((tpl) => {
                        const selected = config.titleTemplateId === tpl.id;
                        return (
                          <button
                            key={tpl.id}
                            type="button"
                            onClick={() =>
                              onChangeConfig((p) => ({
                                ...p,
                                titleTemplateId: tpl.id,
                                universalTitleTemplate: null,
                              }))
                            }
                            className={`rounded-lg border p-1 text-left cursor-pointer ${
                              selected && !config.universalTitleTemplate
                                ? 'border-[#D4A359] bg-[#D4A359]/12'
                                : 'border-white/[0.08] bg-[#0B0C0E]'
                            }`}
                          >
                            <div className="aspect-[16/9] rounded overflow-hidden bg-black mb-1">
                              <MiniTitleTemplateCanvas
                                tpl={tpl}
                                heightClass="h-full"
                              />
                            </div>
                            <div className="text-[10px] text-zinc-100 truncate">{tpl.name}</div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={config.titleStartMode}
                        onChange={(e) =>
                          onChangeConfig((p) => ({
                            ...p,
                            titleStartMode: e.target.value as BatchTitleStartMode,
                          }))
                        }
                        className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                      >
                        <option value="after_intro">Sau Intro</option>
                        <option value="absolute">Cố định (s)</option>
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        step={0.5}
                        value={config.titleDurationSec}
                        onChange={(e) =>
                          onChangeConfig((p) => ({
                            ...p,
                            titleDurationSec: Math.max(1, Number(e.target.value) || 3),
                          }))
                        }
                        className="h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">X ({config.titleX}%)</span>
                        <input
                          type="range"
                          min={5}
                          max={95}
                          value={config.titleX}
                          onChange={(e) =>
                            onChangeConfig((p) => ({ ...p, titleX: Number(e.target.value) }))
                          }
                          className="w-full accent-[#D4A359]"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">Y ({config.titleY}%)</span>
                        <input
                          type="range"
                          min={5}
                          max={95}
                          value={config.titleY}
                          onChange={(e) =>
                            onChangeConfig((p) => ({ ...p, titleY: Number(e.target.value) }))
                          }
                          className="w-full accent-[#D4A359]"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">
                          Rộng ({config.titleMaxWidthPercent}%)
                        </span>
                        <input
                          type="range"
                          min={30}
                          max={98}
                          value={config.titleMaxWidthPercent}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              titleMaxWidthPercent: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#D4A359]"
                        />
                      </label>
                    </div>

                    <select
                      value={config.titleAnimationPreset}
                      onChange={(e) =>
                        onChangeConfig((p) => ({
                          ...p,
                          titleAnimationPreset: e.target.value as TitleAnimationPresetId,
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                    >
                      {TITLE_ANIMATION_PRESETS.map((anim) => (
                        <option key={anim.id} value={anim.id}>
                          {anim.label}
                        </option>
                      ))}
                    </select>
                  </>
                )}
              </div>
            )}

            {/* OVERLAY .MOV */}
            {assetTab === 'overlay' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 font-semibold text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.overlayEnabled}
                      onChange={(e) =>
                        onChangeConfig((p) => ({ ...p, overlayEnabled: e.target.checked }))
                      }
                      className="accent-[#D4A359]"
                    />
                    <span>Overlay (.MOV / PNG)</span>
                  </label>
                  <button
                    type="button"
                    disabled={uploadingSlotKind === 'overlay'}
                    onClick={onTriggerUploadOverlay}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-[#E4B872]" />
                    <span>Tải MOV</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(['library', 'drive_folder'] as BatchSlotSourceScope[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => {
                        onChangeConfig((p) => ({ ...p, overlaySourceScope: sc }));
                        if (sc === 'drive_folder' && !config.overlayDriveFolderId) {
                          onOpenDriveFolderPicker('overlay');
                        }
                      }}
                      className={`h-6 rounded text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                        config.overlaySourceScope === sc
                          ? 'bg-[#232732] text-white font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      {sc === 'drive_folder' && <Cloud className="w-3 h-3 text-[#E4B872]" />}
                      <span>{sc === 'library' ? `Kho (${overlayPool.length})` : 'Drive'}</span>
                    </button>
                  ))}
                </div>

                {config.overlaySourceScope === 'drive_folder' && (
                  <DriveStatusCompact
                    slot="overlay"
                    loading={driveSlotLoading}
                    folderName={config.overlayDriveFolderName}
                    folderId={config.overlayDriveFolderId}
                    loadedCount={driveFolderAssets.overlay.length}
                    onPick={() => onOpenDriveFolderPicker('overlay')}
                    onReload={() =>
                      config.overlayDriveFolderId &&
                      onReloadDriveFolder(
                        'overlay',
                        config.overlayDriveFolderId,
                        config.overlayDriveFolderName || 'Drive'
                      )
                    }
                  />
                )}

                {config.overlayEnabled && (
                  <>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                      {(['single', 'random_cycle'] as BatchOverlayMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeConfig((p) => ({ ...p, overlayMode: m }))}
                          className={`h-6 rounded text-[10.5px] cursor-pointer ${
                            config.overlayMode === m
                              ? 'bg-[#232732] text-[#E4B872] font-semibold'
                              : 'text-zinc-400'
                          }`}
                        >
                          {m === 'single' ? '1 MOV chung' : 'Xoay vòng'}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1">
                      <select
                        value={config.overlayChoiceId}
                        onChange={(e) =>
                          onChangeConfig((p) => ({ ...p, overlayChoiceId: e.target.value }))
                        }
                        className="flex-1 min-w-0 h-8 px-2 rounded bg-[#0B0C0E] border border-white/[0.1] text-white"
                      >
                        {overlayPool.length > 0 && (
                          <optgroup label="Overlay Media / Drive (.MOV)">
                            {overlayPool.map((ov) => (
                              <option key={ov.choiceId} value={ov.choiceId}>
                                {ov.label} ({ov.duration.toFixed(1)}s)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {titleTemplates.length > 0 && (
                          <optgroup label="Kho Title mẫu (nền trong suốt)">
                            {titleTemplates.map((t) => (
                              <option key={`tpl_title:${t.id}`} value={`tpl_title:${t.id}`}>
                                {t.name} (Title)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {motionTitleTemplates.length > 0 && (
                          <optgroup label="Motion Title (nền trong suốt)">
                            {motionTitleTemplates.map((m) => (
                              <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                                {m.metadata.name} ({m.timing.totalDurationSec.toFixed(1)}s)
                              </option>
                            ))}
                          </optgroup>
                        )}
                        {motionStudioTemplates.length > 0 && (
                          <optgroup label="Motion Studio (nền trong suốt)">
                            {motionStudioTemplates.map((m) => (
                              <option key={`tpl_motion:${m.metadata.id}`} value={`tpl_motion:${m.metadata.id}`}>
                                {m.metadata.name} ({m.timing.totalDurationSec.toFixed(1)}s)
                              </option>
                            ))}
                          </optgroup>
                        )}
                      </select>
                      <button
                        type="button"
                        title="Cập nhật Overlay mới nhất từ kho"
                        onClick={() => {
                          setUniversalTemplates(listAllUniversalTemplates(true));
                          onNotify?.('Đã đồng bộ Overlay từ kho.');
                        }}
                        className="h-8 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-zinc-200 cursor-pointer shrink-0"
                      >
                        <RefreshCw className="w-3 h-3 text-[#E4B872]" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={config.overlayTimingMode}
                        onChange={(e) =>
                          onChangeConfig((p) => ({
                            ...p,
                            overlayTimingMode: e.target.value as BatchOverlayTimingMode,
                          }))
                        }
                        className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                      >
                        <option value="after_intro">Sau Intro</option>
                        <option value="absolute">Từ 0s</option>
                      </select>
                      <select
                        value={config.overlayRepeatMode}
                        onChange={(e) =>
                          onChangeConfig((p) => ({
                            ...p,
                            overlayRepeatMode: e.target.value as 'once' | 'repeat_every',
                          }))
                        }
                        className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                      >
                        <option value="once">1 Lần</option>
                        <option value="repeat_every">Lặp chu kỳ</option>
                      </select>
                    </div>

                    <select
                      value={config.overlayBlendMode}
                      onChange={(e) =>
                        onChangeConfig((p) => ({
                          ...p,
                          overlayBlendMode: e.target.value as OverlayBlendMode,
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                    >
                      {OVERLAY_BLEND_MODES.map((bm) => (
                        <option key={bm.value} value={bm.value}>
                          {bm.label}
                        </option>
                      ))}
                    </select>

                    {config.overlayEndMode && config.overlayRepeatMode === 'once' && (
                      <select
                        value={config.overlayEndMode}
                        onChange={(e) =>
                          onChangeConfig((p) => ({
                            ...p,
                            overlayEndMode: e.target.value as BatchOverlayEndMode,
                          }))
                        }
                        className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                      >
                        <option value="before_outro">Kết thúc trước Outro</option>
                        <option value="to_end">Hết video</option>
                        <option value="duration">Theo thời lượng (s)</option>
                      </select>
                    )}

                    <div className="grid grid-cols-2 gap-1.5">
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">
                          Cỡ ({config.overlayScale}%)
                        </span>
                        <input
                          type="range"
                          min={10}
                          max={160}
                          value={config.overlayScale}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              overlayScale: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#D4A359]"
                        />
                      </label>
                      <label className="space-y-0.5">
                        <span className="text-[10px] text-zinc-400">
                          Độ mờ ({Math.round(config.overlayOpacity * 100)}%)
                        </span>
                        <input
                          type="range"
                          min={0.05}
                          max={1}
                          step={0.05}
                          value={config.overlayOpacity}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              overlayOpacity: Number(e.target.value),
                            }))
                          }
                          className="w-full accent-[#D4A359]"
                        />
                      </label>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* LUT */}
            {assetTab === 'lut' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-1.5 font-semibold text-zinc-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.lutEnabled}
                      onChange={(e) =>
                        onChangeConfig((p) => ({ ...p, lutEnabled: e.target.checked }))
                      }
                      className="accent-[#D4A359]"
                    />
                    <span className="inline-flex items-center gap-1">
                      <Palette className="w-3.5 h-3.5 text-[#E4B872]" />
                      <span>LUT màu (.cube)</span>
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={uploadingSlotKind === 'lut'}
                    onClick={onTriggerUploadLut}
                    className="h-6 px-2 rounded bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.08] text-[10.5px] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3 text-[#E4B872]" />
                    <span>.cube</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                  {(['library', 'drive_folder'] as BatchSlotSourceScope[]).map((sc) => (
                    <button
                      key={sc}
                      type="button"
                      onClick={() => {
                        onChangeConfig((p) => ({ ...p, lutSourceScope: sc }));
                        if (sc === 'drive_folder' && !config.lutDriveFolderId) {
                          onOpenDriveFolderPicker('lut');
                        }
                      }}
                      className={`h-6 rounded text-[10.5px] inline-flex items-center justify-center gap-1 cursor-pointer ${
                        config.lutSourceScope === sc
                          ? 'bg-[#232732] text-white font-semibold'
                          : 'text-zinc-400'
                      }`}
                    >
                      {sc === 'drive_folder' && <Cloud className="w-3 h-3 text-[#E4B872]" />}
                      <span>{sc === 'library' ? `Kho (${lutPool.length})` : 'Drive'}</span>
                    </button>
                  ))}
                </div>

                {config.lutSourceScope === 'drive_folder' && (
                  <DriveStatusCompact
                    slot="lut"
                    loading={driveSlotLoading}
                    folderName={config.lutDriveFolderName}
                    folderId={config.lutDriveFolderId}
                    loadedCount={driveFolderLuts.length}
                    onPick={() => onOpenDriveFolderPicker('lut')}
                    onReload={() =>
                      config.lutDriveFolderId &&
                      onReloadDriveFolder(
                        'lut',
                        config.lutDriveFolderId,
                        config.lutDriveFolderName || 'Drive'
                      )
                    }
                  />
                )}

                {config.lutEnabled && (
                  <>
                    <div className="grid grid-cols-2 gap-1 p-0.5 rounded bg-[#0B0C0E] border border-white/[0.08]">
                      {(['single', 'random_cycle'] as BatchLutMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeConfig((p) => ({ ...p, lutMode: m }))}
                          className={`h-6 rounded text-[10.5px] cursor-pointer ${
                            config.lutMode === m
                              ? 'bg-[#232732] text-[#E4B872] font-semibold'
                              : 'text-zinc-400'
                          }`}
                        >
                          {m === 'single' ? '1 LUT' : 'Xoay vòng'}
                        </button>
                      ))}
                    </div>

                    <div className="max-h-36 overflow-y-auto grid grid-cols-2 gap-1.5 pr-0.5">
                      {lutPool.map((opt) => {
                        const selected = opt.choiceId === config.lutChoiceId;
                        const thumb = renderLutThumbnailDataUrl(
                          opt.lut,
                          primarySampleThumbUrl,
                          null,
                          0.85
                        );
                        return (
                          <button
                            key={opt.choiceId}
                            type="button"
                            onClick={() =>
                              onChangeConfig((p) => ({ ...p, lutChoiceId: opt.choiceId }))
                            }
                            className={`rounded-lg overflow-hidden border text-left cursor-pointer ${
                              selected
                                ? 'border-[#D4A359] bg-[#D4A359]/12'
                                : 'border-white/[0.08] bg-[#0B0C0E]'
                            }`}
                          >
                            <div className="aspect-[16/9] bg-black overflow-hidden">
                              {thumb && (
                                <img
                                  src={thumb}
                                  alt={opt.label}
                                  className="w-full h-full object-cover"
                                />
                              )}
                            </div>
                            <div className="px-1.5 py-0.5 text-[10px] text-zinc-100 truncate">
                              {opt.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10.5px] text-zinc-400">Cường độ</span>
                      <input
                        type="range"
                        min={0.05}
                        max={1}
                        step={0.05}
                        value={config.lutIntensity}
                        onChange={(e) =>
                          onChangeConfig((p) => ({ ...p, lutIntensity: Number(e.target.value) }))
                        }
                        className="flex-1 accent-[#D4A359]"
                      />
                      <span className="font-mono-tabular text-[10.5px] text-[#E4B872]">
                        {Math.round(config.lutIntensity * 100)}%
                      </span>
                    </div>

                    <select
                      value={config.lutApplyScope}
                      onChange={(e) =>
                        onChangeConfig((p) => ({
                          ...p,
                          lutApplyScope: e.target.value as BatchLutApplyScope,
                        }))
                      }
                      className="w-full h-7 px-2 rounded bg-[#0B0C0E] border border-white/[0.08] text-white"
                    >
                      <option value="body_only">Chỉ phần thân</option>
                      <option value="all_video">Toàn video</option>
                      <option value="custom_window">Tùy chỉnh mốc (s)</option>
                    </select>

                    {config.lutApplyScope === 'custom_window' && (
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step={0.5}
                          value={config.lutStartSec}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              lutStartSec: Math.max(0, Number(e.target.value) || 0),
                            }))
                          }
                          title="Mốc bắt đầu (s)"
                          className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                        />
                        <select
                          value={config.lutEndMode}
                          onChange={(e) =>
                            onChangeConfig((p) => ({
                              ...p,
                              lutEndMode: e.target.value as BatchMusicEndMode,
                            }))
                          }
                          className="h-7 px-1 rounded bg-[#0B0C0E] border border-white/[0.08] text-white text-[10.5px]"
                        >
                          <option value="to_end">Hết video</option>
                          <option value="before_outro">Trước Outro</option>
                          <option value="custom_end">Mốc (s)</option>
                        </select>
                        {config.lutEndMode === 'custom_end' && (
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            value={config.lutEndSec}
                            onChange={(e) =>
                              onChangeConfig((p) => ({
                                ...p,
                                lutEndSec: Math.max(0.5, Number(e.target.value) || 10),
                              }))
                            }
                            className="h-7 px-1.5 rounded bg-[#0B0C0E] border border-white/[0.08] font-mono-tabular text-white"
                          />
                        )}
                      </div>
                    )}

                    {/* Quick Color Fine-Tuning */}
                    <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.08] space-y-1">
                      <div className="flex items-center justify-between text-[10.5px] text-zinc-300">
                        <span className="inline-flex items-center gap-1">
                          <Sliders className="w-3 h-3 text-[#E4B872]" />
                          <span>Chỉnh màu nhanh</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onChangeConfig((p) => ({
                              ...p,
                              lutAdjustments: {
                                exposure: 0,
                                contrast: 0,
                                saturation: 0,
                                temperature: 0,
                              },
                            }))
                          }
                          className="text-[10px] text-zinc-400 hover:text-white cursor-pointer"
                        >
                          Reset
                        </button>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                        {(
                          [
                            ['exposure', 'Phơi sáng', -1, 1, 0.05],
                            ['contrast', 'Tương phản', -50, 50, 2],
                            ['saturation', 'Bão hòa', -50, 50, 2],
                            ['temperature', 'Nhiệt màu', -50, 50, 2],
                          ] as const
                        ).map(([key, label, min, max, step]) => (
                          <label key={key} className="space-y-0.5">
                            <span className="flex justify-between text-zinc-400">
                              <span>{label}</span>
                              <span className="font-mono-tabular text-[#E4B872]">
                                {config.lutAdjustments[key]}
                              </span>
                            </span>
                            <input
                              type="range"
                              min={min}
                              max={max}
                              step={step}
                              value={config.lutAdjustments[key]}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                onChangeConfig((p) => ({
                                  ...p,
                                  lutAdjustments: { ...p.lutAdjustments, [key]: v },
                                }));
                              }}
                              className="w-full accent-[#D4A359]"
                            />
                          </label>
                        ))}
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* TRANSITION */}
            {assetTab === 'transition' && (
              <div className="space-y-2">
                <TransitionSettingsEditor
                  value={effectiveTransitionPreview}
                  onChange={(nextTrans) =>
                    onChangeConfig((p) => ({
                      ...p,
                      transitionSettings: nextTrans,
                      transitionCustomizedInSession: true,
                    }))
                  }
                  compact
                  title="Chuyển cảnh giữa các phân cảnh"
                  headerActions={
                    <div className="flex items-center gap-1 flex-wrap">
                      {config.transitionCustomizedInSession && (
                        <button
                          type="button"
                          onClick={() =>
                            onChangeConfig((p) => ({
                              ...p,
                              transitionCustomizedInSession: false,
                              transitionSettings: undefined,
                            }))
                          }
                          className="h-6 px-2 rounded bg-white/[0.06] border border-white/[0.1] text-[10px] text-zinc-200 cursor-pointer"
                        >
                          Theo Profile
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void onSaveTransitionsToProfile(false)}
                        className="h-6 px-2 rounded bg-[#D4A359]/20 border border-[#D4A359]/45 text-[10px] font-semibold text-[#E4B872] cursor-pointer"
                      >
                        Lưu Profile
                      </button>
                      {isAdminLoggedIn && (
                        <button
                          type="button"
                          onClick={() => void onSaveTransitionsToProfile(true)}
                          className="h-6 px-2 rounded bg-white/[0.08] border border-white/[0.14] text-[10px] text-white cursor-pointer"
                        >
                          Kho Admin
                        </button>
                      )}
                    </div>
                  }
                />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

const DriveStatusCompact: React.FC<{
  slot: SuperDriveSlotKey;
  loading: { slot: SuperDriveSlotKey; label: string } | null;
  folderName?: string;
  folderId?: string;
  loadedCount: number;
  onPick: () => void;
  onReload: () => void;
}> = ({ slot, loading, folderName, folderId, loadedCount, onPick, onReload }) => (
  <div className="p-2 rounded bg-[#0B0C0E] border border-white/[0.08] flex items-center justify-between gap-2 text-[10.5px]">
    {loading?.slot === slot ? (
      <div className="flex items-center gap-1.5 text-[#E4B872] truncate">
        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
        <span className="truncate">{loading.label}</span>
      </div>
    ) : (
      <>
        <div className="min-w-0">
          <div className="text-zinc-200 truncate">{folderName || 'Chưa chọn thư mục'}</div>
          <div className="text-[10px] text-zinc-500 font-mono-tabular">{loadedCount} tệp</div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onPick}
            className="h-6 px-2 rounded bg-white/[0.07] hover:bg-white/[0.14] text-zinc-100 inline-flex items-center gap-1 cursor-pointer"
          >
            <FolderOpen className="w-3 h-3 text-[#E4B872]" />
            <span>Chọn</span>
          </button>
          {folderId && (
            <button
              type="button"
              onClick={onReload}
              title="Tải lại"
              className="h-6 w-6 rounded bg-white/[0.05] hover:bg-white/[0.12] text-zinc-300 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" />
            </button>
          )}
        </div>
      </>
    )}
  </div>
);
